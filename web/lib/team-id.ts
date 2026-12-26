/** The team ID from a pasted FPL link (…/entry/1234567/…), or the number itself. Null for anything else (a name). */
export function teamId(text: string): number | null {
  const m = text.match(/entry\/(\d+)/) ?? text.trim().match(/^(\d+)$/);
  return m && Number(m[1]) > 0 && Number(m[1]) < 2 ** 31 ? Number(m[1]) : null;
}
