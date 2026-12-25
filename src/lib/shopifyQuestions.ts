// Draft buyer questions for the Shopify citation check from the store's own catalog.
// Rule (founder review, Dec 25 2026): a question names the product type together with the store's
// main category, in natural plural form ("Where can I buy snowboard accessories online?"), and is
// never drafted from a single generic word such as "accessories".

export interface CatalogItem { productType?: string | null; category?: string | null }

const GENERIC = new Set([
  'accessory', 'accessories', 'product', 'products', 'item', 'items', 'goods', 'gift', 'gifts',
  'merchandise', 'merch', 'misc', 'miscellaneous', 'other', 'others', 'general', 'default', 'stuff',
  'supplies', 'supply', 'gear', 'collection', 'collections', 'apparel', 'clothing', 'parts', 'part',
  'essentials', 'bundle', 'bundles', 'sale', 'new', 'featured', 'all', 'extras', 'extra', 'add-ons',
  'addons', 'kit', 'kits', 'set', 'sets', 'equipment', 'uncategorized', 'unspecified', 'physical',
]);

const norm = (t?: string | null) => String(t || '').trim().replace(/\s+/g, ' ').toLowerCase();
const isGiftCard = (t: string) => /\bgift ?cards?\b/.test(t);
/** Every word is generic ("accessories", "gift sets"), so the phrase says nothing on its own. */
export const isGeneric = (t: string) => { const w = norm(t).split(/[\s&,/]+/).filter(Boolean); return !w.length || w.every((x) => GENERIC.has(x)); };

function pluralWord(w: string): string {
  if (/(ss|ch|sh|x|z)$/.test(w)) return w + 'es';
  if (/s$/.test(w)) return w;
  if (/[^aeiou]y$/.test(w)) return w.slice(0, -1) + 'ies';
  return w + 's';
}
function singularWord(w: string): string {
  if (/ies$/.test(w)) return w.slice(0, -3) + 'y';
  if (/(ss|ch|sh|x|z)es$/.test(w)) return w.slice(0, -2);
  if (/ss$/.test(w)) return w;
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}
const lastWord = (t: string, f: (w: string) => string) => { const p = norm(t).split(' '); p[p.length - 1] = f(p[p.length - 1]); return p.join(' '); };
/** "snowboard" -> "snowboards"; "snowboard binding" -> "snowboard bindings". */
export const pluralPhrase = (t: string) => lastWord(t, pluralWord);
/** As a modifier: "snowboards" -> "snowboard". */
export const singularPhrase = (t: string) => lastWord(t, singularWord);

/** The store's main category: the most common specific product type, else the most common
 *  specific Shopify taxonomy category. Null when the catalog only has generic labels. */
export function mainCategory(items: CatalogItem[]): string | null {
  const count = (pick: (i: CatalogItem) => string) => {
    const m = new Map<string, number>();
    for (const i of items) { const t = pick(i); if (t && !isGeneric(t) && !isGiftCard(t)) m.set(singularPhrase(t), (m.get(singularPhrase(t)) || 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  };
  return count((i) => norm(i.productType)) || count((i) => norm(i.category));
}

/** Product types other than the main one, most common first, each made specific. */
export function typePhrases(items: CatalogItem[], main: string | null): string[] {
  const m = new Map<string, number>();
  for (const i of items) { const t = norm(i.productType); if (t && !isGiftCard(t)) m.set(t, (m.get(t) || 0) + 1); }
  const out: string[] = [];
  for (const [t] of [...m.entries()].sort((a, b) => b[1] - a[1])) {
    if (main && singularPhrase(t) === main) continue;
    let p: string | null;
    if (isGeneric(t)) p = main && !norm(t).includes(main) ? `${main} ${pluralPhrase(t)}` : null; // never a lone generic word
    else p = pluralPhrase(t);
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

export function draftQuestions(storeName: string, items: CatalogItem[]): { branded: string[]; category: string[] } {
  const main = mainCategory(items);
  const others = typePhrases(items, main);
  const branded = [`What is ${storeName}?`, main ? `Is ${storeName} a good place to buy ${pluralPhrase(main)}?` : `Is ${storeName} a good place to shop?`];
  const category: string[] = [];
  if (main) category.push(`Where can I buy ${pluralPhrase(main)} online?`);
  if (others[0]) category.push(`Where can I buy ${others[0]} online?`);
  if (main) category.push(`What are the best ${main} brands?`);
  else if (others[1]) category.push(`Where can I buy ${others[1]} online?`);
  return { branded, category: category.slice(0, 3) };
}
