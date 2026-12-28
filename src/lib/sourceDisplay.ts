// How a source address is shown, in the Shopify app and on aeoanalyzers.com (Dec 28 2026).
// Import-free and LLM-free.

/** Gemini wraps each grounded source in a Google redirect. New answers store the real address
 *  (resolved when the answer comes back); answers saved before that still hold the redirect. */
export const isGoogleRedirect = (url: string) => /^https?:\/\/[^/]*vertexaisearch\.cloud\.google\.com\//i.test(String(url || ''));

/** Short, readable text for a source link: the site and path, never the long redirect. */
export function sourceLabel(url: string): string {
  if (isGoogleRedirect(url)) return 'A Google search result (Google hid the address)';
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, '');
    const text = u.hostname.replace(/^www\./, '') + (path && path !== '/' ? path : '');
    return text.length > 90 ? text.slice(0, 87) + '\u2026' : text;
  } catch { return String(url || '').slice(0, 90); }
}

/** At most `max` sources shown, with how many more there are. */
export function firstSources(sources: string[] | undefined, max = 10): { shown: string[]; more: number } {
  const all = sources || [];
  return { shown: all.slice(0, max), more: Math.max(0, all.length - max) };
}

/** A Gemini grounding chunk to the address to store: the redirect's target when it resolves, else the
 *  chunk's title when that is a bare domain, else the redirect itself. */
export function chunkAddress(uri: string, title: string | undefined, resolved: string | null): string {
  if (resolved && /^https?:\/\//i.test(resolved) && !isGoogleRedirect(resolved)) return resolved;
  const t = String(title || '').trim().toLowerCase();
  if (/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(t)) return `https://${t}/`;
  return uri;
}

/** Grok: the sources the answer cites inline (annotations). When it cites none inline, the first
 *  `max` of everything it consulted, so dozens of unrelated pages are never counted. */
export function grokCited(annotated: string[], consulted: string[], max = 10): string[] {
  const a = [...new Set(annotated.filter(Boolean))];
  return a.length ? a : [...new Set(consulted.filter(Boolean))].slice(0, max);
}
