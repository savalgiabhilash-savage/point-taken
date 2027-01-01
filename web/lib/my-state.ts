// One answer to "what do I own right now?" for every screen. FPL keeps transfers private until the deadline, so after
// the user marks moves as done in FPL the synced team (user_team_state) still shows the old squad, bank and free
// transfers. The worker applies the done moves when it plans (optimize._confirmed) and saves them on the plan as
// transfers.confirmed, with the bank and free transfers after them. Every screen reads this helper instead of the
// raw synced team, so squad, bank and free transfers agree everywhere (audit 1 Jan: Experts and the assistant
// still saw Hill, a £2.1m bank and 1 free transfer while My Team showed Mukiele, £2.7m and 0).

type Move = { fpl_id: number };
export type Done = { in?: Move[]; out?: Move[]; bank?: number | null; ft?: number | null } | null | undefined;
export type MyState = { squad: number[]; bank: number | null; ft: number | null; doneIn: number[]; doneOut: number[] };

/** The squad, bank (tenths of £m) and free transfers after the moves done in FPL. `price` (today's price, tenths)
 *  and `sell` (selling prices) are only needed for plans saved before the worker stored the bank itself. */
export function effectiveState(
  raw: { squad: number[]; bank: number | null; ft: number | null },
  done: Done,
  sell: Record<string, number> = {},
  price?: (id: number) => number | undefined,
): MyState {
  const ins = (done?.in ?? []).map((m) => m.fpl_id);
  const outs = (done?.out ?? []).map((m) => m.fpl_id);
  // Only when the synced squad is still the one the moves were made from (FPL's real picks take over at the deadline).
  if (!ins.length || ins.length !== outs.length || !outs.every((id) => raw.squad.includes(id)) || ins.some((id) => raw.squad.includes(id))) {
    return { ...raw, doneIn: [], doneOut: [] };
  }
  const squad = [...raw.squad.filter((id) => !outs.includes(id)), ...ins];
  let bank = raw.bank;
  if (done?.bank != null) bank = done.bank;
  else if (bank != null && price) {
    bank += outs.reduce((a, id) => a + (sell[String(id)] ?? price(id) ?? 0), 0) - ins.reduce((a, id) => a + (price(id) ?? 0), 0);
  }
  const ft = done && "ft" in done && done.ft !== undefined ? done.ft : raw.ft == null ? null : Math.max(0, raw.ft - ins.length);
  return { squad, bank, ft, doneIn: ins, doneOut: outs };
}
