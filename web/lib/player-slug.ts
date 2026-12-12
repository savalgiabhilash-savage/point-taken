// Player page links (/player/<id>-<name>). Plain module: safe in client components.
// Letters accents-stripping doesn't cover (Ødegaard, Groß, Łukasz…).
const SPECIAL: Record<string, string> = { ø: "o", Ø: "o", ß: "ss", æ: "ae", Æ: "ae", ł: "l", Ł: "l", đ: "d", Đ: "d", ı: "i", œ: "oe" };
export const slugify = (name: string) =>
  name.replace(/[øØßæÆłŁđĐıœ]/g, (ch) => SPECIAL[ch]).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "player";
export const playerHref = (id: number, name: string) => `/player/${id}-${slugify(name)}`;
export const idFromSlug = (slug: string) => {
  const n = Number(slug.split("-")[0]);
  return Number.isInteger(n) && n > 0 ? n : null;
};
