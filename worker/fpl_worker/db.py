"""Supabase writes for the worker.

Uses the service-role key (server-side only — never shipped to the browser). Upserts are
keyed on each table's fpl_id primary key so re-running --refresh is idempotent.
"""

from __future__ import annotations

import os
import time

import httpx
from postgrest.exceptions import APIError
from supabase import Client, create_client

RETRY_WAITS = (5, 20, 60)  # seconds before each retry of a write that timed out
RETRY_CODES = {"57014", "40P01", "55P03"}  # statement timeout, deadlock, lock not available


def get_client() -> Client:
    url = os.environ.get("SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise RuntimeError(
            "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set "
            "(see worker/.env.example)"
        )
    return create_client(url, key)


def _with_retry(write) -> None:
    """Run an idempotent write, trying again when the database is briefly too busy or the connection drops, so one
    slow moment doesn't fail a whole refresh. Any other error is raised at once."""
    for wait in (*RETRY_WAITS, None):
        try:
            write()
            return
        except (APIError, httpx.TransportError) as e:
            if wait is None or (isinstance(e, APIError) and str(e.code) not in RETRY_CODES):
                raise
            print(f"  database busy ({getattr(e, 'code', None) or e.__class__.__name__}): retrying in {wait}s")
            time.sleep(wait)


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
        _with_retry(client.table(table).upsert(batch, on_conflict=on_conflict).execute)
    return len(rows)
