// Colour for a custom fixture difficulty (1 easy … 5 hard). Plain module so server and client pages share it.
export function fdrClass(fdr: number | null): string {
  if (fdr == null) return "bg-muted text-muted-foreground";
  if (fdr < 2) return "bg-emerald-500/20 text-emerald-300";
  if (fdr < 2.75) return "bg-lime-500/20 text-lime-300";
  if (fdr < 3.5) return "bg-amber-500/20 text-amber-300";
  if (fdr < 4.25) return "bg-orange-500/20 text-orange-300";
  return "bg-rose-500/20 text-rose-300";
}
