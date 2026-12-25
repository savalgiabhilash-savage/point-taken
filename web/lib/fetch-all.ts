/** Every row of a select, page by page: Supabase returns at most 1,000 rows a request and drops the rest silently.
 *  `page(from, to)` must build a fresh query with a unique order and end in `.range(from, to)`. */
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<{ data: T[]; error: { message: string } | null }> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) return { data: out, error };
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) return { data: out, error: null };
  }
}
