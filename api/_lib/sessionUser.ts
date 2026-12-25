// FLAG 15 (founder ruling, Dec 25 2026): routes that act on a customer's account trust the signed-in
// Supabase session, never an email or user ID sent in the request body.

export interface SessionUser { id: string; email: string }

/** The signed-in user behind the request's Bearer token, checked with Supabase Auth; null if none. */
export async function sessionUser(authorization: unknown): Promise<SessionUser | null> {
  const token = String(authorization || '').replace(/^Bearer\s+/i, '').trim();
  const url = process.env.VITE_SUPABASE_URL, anon = process.env.VITE_SUPABASE_ANON_KEY;
  if (!token || !url || !anon || token === anon) return null;
  try {
    const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const u: any = await r.json();
    return u?.id && u?.email ? { id: String(u.id), email: String(u.email) } : null;
  } catch { return null; }
}

/** The request may act only for the signed-in user: same user ID and same email (case ignored). */
export function sameUser(session: SessionUser | null, userId: unknown, email: unknown): boolean {
  if (!session) return false;
  return typeof userId === 'string' && userId === session.id
    && typeof email === 'string' && email.trim().toLowerCase() === session.email.trim().toLowerCase();
}
