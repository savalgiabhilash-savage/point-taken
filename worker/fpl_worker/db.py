"""Supabase writes for the worker.

Uses the service-role key (server-side only — never shipped to the browser). Upserts are
keyed on each table's fpl_id primary key so re-running --refresh is idempotent.
"""

from __future__ import annotations

import os
import time

import httpx
from postgrest.types import ReturnMethod
from supabase import Client, create_client

RETRY_WAITS = (5, 20, 60)  # seconds before each retry of a database call that timed out
RETRY_CODES = {"57014", "40P01", "55P03"}  # statement timeout, deadlock, lock not available


def get_client() -> Client:
    url = os.environ.get("SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise RuntimeError(
            "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set "
            "(see worker/.env.example)"
        )
    client = create_client(url, key)
    _retry_when_busy(client.postgrest.session)
    return client


def _retry_when_busy(session: httpx.Client) -> None:
    """Make every read and write of this client try again when the database is briefly too busy, so one slow moment
    (a refresh rewriting the projections while a plan reads them) doesn't fail a whole run. The codes above mean
    Postgres cancelled and undid the statement, so a repeat is always safe. A dropped connection leaves that unknown:
    then everything but a plain insert or function call, which could run twice, is repeated."""
    send = session.send

    def send_retrying(request: httpx.Request, **kw) -> httpx.Response:
        repeatable = request.method != "POST" or "resolution=" in request.headers.get("prefer", "")
        for wait in (*RETRY_WAITS, None):
            try:
                res = send(request, **kw)
                why = _busy_code(res)
                if why is None or wait is None:
                    return res
            except httpx.TransportError as e:
                if wait is None or not repeatable:
                    raise
                why = e.__class__.__name__
            print(f"  database busy ({why}): retrying in {wait}s")
            time.sleep(wait)

    session.send = send_retrying


def _busy_code(res: httpx.Response) -> str | None:
    if res.is_success:
        return None
    try:
        code = str(res.json().get("code"))
    except (ValueError, AttributeError):
        return None
    return code if code in RETRY_CODES else None


def upsert(
    client: Client,
    table: str,
    rows: list[dict],
    on_conflict: str = "fpl_id",
    chunk_size: int = 500,
) -> int:
    """Upsert rows in chunks; returns the number of rows sent."""
    if not rows:
        return 0
    for start in range(0, len(rows), chunk_size):
        batch = rows[start : start + chunk_size]
        # minimal: without it the database sends every saved row back (~17 MB a refresh for projections).
        client.table(table).upsert(batch, on_conflict=on_conflict, returning=ReturnMethod.minimal).execute()
    return len(rows)


def fetch_all(make_query, *order: str, size: int = 1000) -> list[dict]:
    """Every row of a select, page by page (PostgREST returns at most 1,000 rows a request, silently).
    make_query: a function returning a fresh filtered select; `order` columns must make the order unique, or pages
    can overlap or skip rows."""
    out, frm = [], 0
    while True:
        q = make_query()
        for col in order:
            q = q.order(col)
        batch = q.range(frm, frm + size - 1).execute().data
        out.extend(batch)
        if len(batch) < size:
            return out
        frm += size
