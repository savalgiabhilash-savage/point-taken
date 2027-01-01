// This GW's transfers as the user sees them: the moves they've already made in FPL (worker optimize._confirmed,
// saved on the plan as transfers.confirmed) plus anything the plan still adds. The planner plans from the squad after
// the confirmed moves, so its own week-0 step holds only the extra ones; every screen shows the week through this
// helper so a move already made always reads as this week's transfer, marked done.
type M = { fpl_id: number };
export type Confirmed<T extends M> = { gw: number; in: T[]; out: T[]; hits?: number } | null | undefined;

export function withDone<T extends M, S extends { gw: number; in: T[]; out: T[]; num: number; hits: number }>(
  step: S | null | undefined,
  done: Confirmed<T>,
): (S & { doneIds: number[]; extra: number }) | null {
  if (!step) return null;
  if (!done?.in?.length || done.gw !== step.gw) return { ...step, doneIds: [], extra: step.num };
  return {
    ...step,
    in: [...done.in, ...step.in],
    out: [...done.out, ...step.out],
    num: step.num + done.in.length,
    hits: step.hits + (done.hits ?? 0),
    doneIds: [...done.in, ...done.out].map((m) => m.fpl_id),
    extra: step.num,
  };
}
