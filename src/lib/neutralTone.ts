// Neutral, constructive wording about the owner's own site (Dec 28 2026 ruling). Deterministic
// backstop after the model writes: it rewrites a short list of harsh phrases and leaves every other
// word, number and the claims-safety guard ("Only if you can substantiate it...") untouched.
// Import-free so both the web app and the Shopify app use it.

const RULES: Array<[RegExp, string]> = [
  [/\bsuffers? from\b/gi, 'has'],
  [/\bsuffering from\b/gi, 'showing'],
  [/\b(?:severely|seriously|badly|woefully|egregiously|drastically)\s+/gi, ''],
  [/\b(?:marketing |promotional )?fluff\b/gi, 'general wording'],
  [/\bfluffy\b/gi, 'general'],
  [/\bfails? (?:miserably|completely)\b/gi, 'does not yet'],
  [/\bterrible\b|\bawful\b|\bdismal\b|\babysmal\b/gi, 'limited'],
  [/\bcritically lacking\b|\bsorely lacking\b|\bseverely lacking\b/gi, 'missing'],
  [/\bvery poor\b|\bextremely poor\b/gi, 'low'],
  [/\bplagued by\b/gi, 'affected by'],
  [/\bcrippl(?:es|ing|ed)\b/gi, 'limits'],
];

export function neutralTone(text: string): string {
  if (typeof text !== 'string' || !text) return text;
  let out = text;
  for (const [re, to] of RULES) out = out.replace(re, (m) => (to && m[0] === m[0].toUpperCase() && m[0] !== m[0].toLowerCase() ? to[0].toUpperCase() + to.slice(1) : to));
  return out.replace(/ {2,}/g, ' ');
}

/** Words the backstop removes; a test fails if any survives. */
export const HARSH = /\bsuffers? from\b|\bseverely\b|\bfluff/i;
