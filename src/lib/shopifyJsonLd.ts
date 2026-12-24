// WO-AEO-SHOPIFY-001 Part B4: Product, Organization and FAQ structured data for a Shopify store.
//
// Grounded output (repo rule): every value is copied from the store's own data, read from the
// Shopify Admin API or from the store's own published page. Nothing is invented: no rating, no
// review count, no condition, no brand the store did not enter, no question the store did not
// publish. A field the store has not filled is left out, never guessed. Import-free.

export interface ShopInfo {
  name: string;
  url: string; // https://primary-domain
  logoUrl?: string | null;
  sameAs?: string[]; // social links the store's own home page already links to
}

export interface ShopifyVariant {
  price: string; // decimal string from the Admin API
  sku?: string | null;
  barcode?: string | null;
  availableForSale?: boolean | null;
}

export interface ShopifyProduct {
  id: string; // gid://shopify/Product/...
  handle: string;
  title: string;
  description?: string | null; // plain text
  vendor?: string | null;
  productType?: string | null;
  onlineStoreUrl?: string | null;
  images: string[];
  currency: string;
  variants: ShopifyVariant[];
}

const clean = (s: string | null | undefined) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** A GTIN is only emitted when the barcode is all digits, 8, 12, 13 or 14 long, with a valid
 *  check digit. Anything else is a store's internal code and is left out. */
export function validGtin(code: string | null | undefined): string | null {
  const c = clean(code);
  if (!/^\d+$/.test(c) || ![8, 12, 13, 14].includes(c.length)) return null;
  const digits = c.split('').map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((a, d, i) => a + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check ? c : null;
}

export function organizationJsonLd(shop: ShopInfo): Record<string, unknown> {
  const url = shop.url.replace(/\/+$/, '');
  const out: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${url}/#organization`,
    name: clean(shop.name),
    url,
  };
  if (shop.logoUrl) out.logo = shop.logoUrl;
  const sameAs = (shop.sameAs || []).filter((s) => /^https:\/\//.test(s));
  if (sameAs.length) out.sameAs = [...new Set(sameAs)];
  return out;
}

export function productJsonLd(p: ShopifyProduct, shop: ShopInfo): Record<string, unknown> | null {
  const base = shop.url.replace(/\/+$/, '');
  const url = p.onlineStoreUrl || `${base}/products/${p.handle}`;
  if (!clean(p.title)) return null;
  const out: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${url}#product`,
    name: clean(p.title),
    url,
  };
  const desc = clean(p.description);
  if (desc) out.description = desc.slice(0, 5000);
  if (p.images.length) out.image = p.images.slice(0, 10);
  if (clean(p.vendor)) out.brand = { '@type': 'Brand', name: clean(p.vendor) };
  const variants = p.variants.filter((v) => clean(v.price) !== '' && Number.isFinite(Number(v.price)));
  if (variants.length === 1) {
    const v = variants[0];
    if (clean(v.sku)) out.sku = clean(v.sku);
    const gtin = validGtin(v.barcode);
    if (gtin) out.gtin = gtin;
  }
  if (variants.length) {
    out.offers = variants.slice(0, 100).map((v) => {
      const o: Record<string, unknown> = { '@type': 'Offer', price: Number(v.price).toFixed(2), priceCurrency: p.currency, url };
      if (v.availableForSale === true) o.availability = 'https://schema.org/InStock';
      else if (v.availableForSale === false) o.availability = 'https://schema.org/OutOfStock';
      if (variants.length > 1 && clean(v.sku)) o.sku = clean(v.sku);
      if (variants.length > 1) { const g = validGtin(v.barcode); if (g) o.gtin = g; }
      return o;
    });
    if (variants.length === 1) out.offers = (out.offers as unknown[])[0];
  }
  out.isPartOf = { '@id': `${base}/#organization` };
  return out;
}

export interface FaqPair { question: string; answer: string }

const stripTags = (h: string) => clean(h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>'));

/** Questions and answers already published on the store's own page: a heading (h2 to h4, or a
 *  <summary>/<dt>) that ends in a question mark, followed by its answer text. Nothing is written
 *  for the store: no questions on the page means no FAQ structured data. */
export function extractFaq(html: string): FaqPair[] {
  const out: FaqPair[] = [];
  const re = /<(h[2-4]|summary|dt)\b[^>]*>([\s\S]*?)<\/\1>([\s\S]*?)(?=<(?:h[2-4]|summary|dt)\b|<\/(?:details|dl|section|main|article)>|$)/gi;
  for (const m of html.matchAll(re)) {
    const q = stripTags(m[2]);
    const a = stripTags(m[3]);
    if (q.endsWith('?') && q.length <= 300 && a.length >= 2) out.push({ question: q, answer: a.slice(0, 2000) });
    if (out.length >= 50) break;
  }
  const seen = new Set<string>();
  return out.filter((p) => !seen.has(p.question.toLowerCase()) && seen.add(p.question.toLowerCase()));
}

export function faqJsonLd(pairs: FaqPair[], pageUrl: string): Record<string, unknown> | null {
  if (!pairs.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': `${pageUrl}#faq`,
    url: pageUrl,
    mainEntity: pairs.map((p) => ({ '@type': 'Question', name: p.question, acceptedAnswer: { '@type': 'Answer', text: p.answer } })),
  };
}

/** The schema.org types a page already publishes in JSON-LD (the theme's own markup, for example),
 *  so the app offers only what is missing and never a second, competing copy. */
export function existingJsonLdTypes(html: string): Set<string> {
  const types = new Set<string>();
  const visit = (n: unknown): void => {
    if (Array.isArray(n)) { n.forEach(visit); return; }
    if (!n || typeof n !== 'object') return;
    const o = n as Record<string, unknown>;
    const t = o['@type'];
    (Array.isArray(t) ? t : [t]).forEach((x) => { if (typeof x === 'string') types.add(x); });
    if (o['@graph']) visit(o['@graph']);
  };
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visit(JSON.parse(m[1])); } catch { /* a broken block is reported by the audit, not here */ }
  }
  return types;
}

/** Social profile links on the store's own home page, for Organization.sameAs. */
export function socialLinks(html: string): string[] {
  const hosts = /^(?:www\.)?(facebook\.com|instagram\.com|x\.com|twitter\.com|linkedin\.com|youtube\.com|tiktok\.com|pinterest\.com|threads\.net)$/i;
  const out = new Set<string>();
  for (const m of html.matchAll(/href=["'](https:\/\/[^"'#?]+)["']/gi)) {
    try {
      const u = new URL(m[1]);
      if (hosts.test(u.hostname) && u.pathname.length > 1 && !/\/(sharer|share|intent)\b/.test(u.pathname)) out.add(u.origin + u.pathname.replace(/\/+$/, ''));
    } catch { /* not a URL */ }
  }
  return [...out].slice(0, 10);
}

/** JSON for a <script type="application/ld+json"> block: <, > and & are written as \u escapes,
 *  which JSON reads as the same characters, so no store value can end the script element. */
export function scriptSafeJson(v: unknown): string {
  return JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
