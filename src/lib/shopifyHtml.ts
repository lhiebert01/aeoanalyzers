// WO-AEO-SHOPIFY-001: Shopify pages open with tens of kilobytes of theme and app scripts in
// <head>. The page scorer reads the first 15,000 characters, so on a raw Shopify page it saw only
// scripts and reported "no semantic HTML" for every page. This keeps what an answer engine reads
// (markup, text, JSON-LD) and drops executable scripts, styles and inline SVG. Import-free.

export function leanStoreHtml(html: string): string {
  return html
    .replace(/<script\b([^>]*)>[\s\S]*?<\/script>/gi, (m, attrs: string) => (/application\/ld\+json/i.test(attrs) ? m : ''))
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, '')
    .replace(/<link\b[^>]*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    // Theme markup carries long class, srcset and data attributes. Keep tag names, image alt text,
    // link targets, meta content and the JSON-LD type; drop the rest so the content fits in view.
    .replace(/<(?!script\b)([a-z][a-z0-9-]*)\s[^>]*?(\/?)>/gi, (m, tag: string, close: string) => {
      const keep = ['alt', 'href', 'name', 'property', 'content', 'lang']
        .map((a) => m.match(new RegExp(`\\s${a}="([^"]*)"`, 'i')))
        .filter(Boolean).map((x) => ` ${x![0].trim()}`).join('');
      return `<${tag}${keep}${close}>`;
    })
    .replace(/\n\s*\n+/g, '\n');
}

/** Advice from the shared web scorer that does not fit a Shopify store, or names outside studies. */
export function storeRecommendation(text: string): string | null {
  if (/^Optional, and labelled honestly/i.test(text)) return null; // llms.txt note: names outside studies
  if (/\b(News)?Article\b/.test(text) && !/\bProduct\b/.test(text)) return null; // editorial schema on a store
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/ships with the citation sweeps/g, 'is in the Citation check tab');
}

/** Advice that appears on two or more pages belongs to the whole store; show it once. */
export function splitStoreWide(perPage: string[][]): { storeWide: string[]; perPage: string[][] } {
  const count = new Map<string, number>();
  for (const list of perPage) for (const t of new Set(list)) count.set(t, (count.get(t) || 0) + 1);
  const storeWide = [...count.entries()].filter(([, n]) => n >= 2).map(([t]) => t);
  const wide = new Set(storeWide);
  return { storeWide, perPage: perPage.map((list) => list.filter((t) => !wide.has(t))) };
}

/** "Snowboard" -> "snowboards", "Accessory" -> "accessories"; already plural or multi-word plural stays. */
export function pluralNoun(type: string): string {
  const t = type.trim().toLowerCase();
  if (!t || /s$/.test(t)) return t;
  if (/[^aeiou]y$/.test(t)) return t.slice(0, -1) + 'ies';
  if (/(ch|sh|x|z)$/.test(t)) return t + 'es';
  return t + 's';
}
