// WO-AEO-SHOPIFY-001: calls from the embedded app to api/shopify, with a fresh App Bridge session
// token on every request (tokens last one minute).
declare global {
  interface Window { shopify?: { idToken(): Promise<string>; toast?: { show(msg: string, o?: unknown): void } } }
}

export async function idToken(): Promise<string> {
  if (!window.shopify?.idToken) throw new Error('Open AEO Analyzers from your Shopify admin.');
  return window.shopify.idToken();
}

export async function call<T = any>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const send = async () => fetch('/api/shopify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await idToken()}` },
    body: JSON.stringify({ action, ...body }),
  });
  let r = await send();
  if (r.status === 401 && r.headers.get('X-Shopify-Retry-Invalid-Session-Request')) r = await send();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e: any = new Error(j.error || `Request failed (${r.status}).`);
    e.status = r.status;
    throw e;
  }
  return j as T;
}

export function toast(msg: string): void {
  try { window.shopify?.toast?.show(msg); } catch { /* not in admin */ }
}
