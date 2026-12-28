// Dec 28 2026 (WO-SUBMIT-001 D1): Claude and Gemini are asked once more when an answer comes back
// without a web search; ChatGPT's call requires the search.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { retryUnsearched, type EngineAnswer } from '../../api/_lib/engines';

const ans = (searchInvoked: boolean, costUsd: number, transcript = 'x'): EngineAnswer => ({ transcript, sources: [], costUsd, model: 'm', truncated: false, searchInvoked });

describe('retryUnsearched', () => {
  it('an answer that searched is not asked again', async () => {
    const ask = vi.fn(async () => ans(true, 0.02));
    const a = await retryUnsearched(ask)('q');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(a.searchInvoked).toBe(true);
    expect(a.searchRetried).toBeUndefined();
  });
  it('no search: asked once more; the searched retry is used and both calls are paid for', async () => {
    const ask = vi.fn().mockResolvedValueOnce(ans(false, 0.02, 'from memory')).mockResolvedValueOnce(ans(true, 0.03, 'searched'));
    const a = await retryUnsearched(ask)('q');
    expect(ask).toHaveBeenCalledTimes(2);
    expect([a.transcript, a.searchInvoked, a.searchRetried]).toEqual(['searched', true, true]);
    expect(a.costUsd).toBeCloseTo(0.05);
  });
  it('still no search after the retry: only one retry, the first answer stands, still unsearched', async () => {
    const ask = vi.fn().mockResolvedValueOnce(ans(false, 0.02, 'first')).mockResolvedValueOnce(ans(false, 0.02, 'second'));
    const a = await retryUnsearched(ask)('q');
    expect(ask).toHaveBeenCalledTimes(2);
    expect([a.transcript, a.searchInvoked]).toEqual(['first', false]);
    expect(a.costUsd).toBeCloseTo(0.04);
  });
  it('a cut-off answer is not retried for this', async () => {
    const ask = vi.fn(async () => ({ ...ans(false, 0.02), truncated: true }));
    await retryUnsearched(ask)('q');
    expect(ask).toHaveBeenCalledTimes(1);
  });
});

describe('adapter wiring', () => {
  const src = readFileSync(new URL('../../api/_lib/engines.ts', import.meta.url), 'utf8');
  it('ChatGPT requires the search; Claude and Gemini are wrapped; Perplexity and Grok are not', () => {
    expect(src).toMatch(/tool_choice: \{ type: 'web_search_preview' \}/);
    expect(src).toMatch(/claude: retryUnsearched\(askClaude\)/);
    expect(src).toMatch(/gemini: retryUnsearched\(askGemini\)/);
    expect(src).toMatch(/perplexity: askPerplexity,/);
    expect(src).toMatch(/grok: askGrok,/);
  });
});
