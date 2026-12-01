// WO-012 A — the other report's figure for page one. A Citation Sweep Report shows the domain's
// latest AEO Score as "Ready to be cited"; an AEO Score report shows the domain's latest sweep as
// "Recommended by engines". Read with the signed-in user's own token (row-level security keeps
// it to their rows). Best-effort: a failed read means "Not yet measured", never a guess.
import { supabaseQuery } from '../supabase';
import { normalizeDomain } from './citationSweep';
import { latestSweepFromRows, type LatestSweepFigure } from './scoreCover';

export async function latestScoreFor(domain: string): Promise<{ score: number } | null> {
  const want = normalizeDomain(domain);
  if (!want) return null;
  const { data, error } = await supabaseQuery('analysis_history', `select=url,score,created_at,is_duel&order=created_at.desc&limit=50`, 8000);
  if (error || !Array.isArray(data)) return null;
  const row = data.find((r: any) => !r.is_duel && normalizeDomain(String(r.url || '')) === want && typeof r.score === 'number');
  return row ? { score: row.score } : null;
}

/** Category recommendation from the stored per-engine summary: the same rules as the scorecard
 *  (errored, cut-off and from-memory answers are not counted). The headline is the latest MAIN-set
 *  sweep; a differentiator-series sweep is the second question set and gets its own line. */
export async function latestSweepFor(domain: string): Promise<LatestSweepFigure | null> {
  const want = normalizeDomain(domain);
  if (!want) return null;
  const { data, error } = await supabaseQuery('citation_sweeps', `select=summary,created_at&domain=ilike.${encodeURIComponent(want)}&order=created_at.desc&limit=20`, 8000);
  if (error || !Array.isArray(data)) return null;
  return latestSweepFromRows(data);
}
