// No promised or predicted outcomes in audit text (founder ruling, Dec 29 2026, both products).
// Audit text says what the page has, what it lacks and what to add. Where a reason is needed it
// reads "so that answer engines can ...", never "will". The scoring prompt asks for this; this is
// the deterministic check on the finished text, so nothing slips through. It touches wording only:
// scores, the four parts and every other field stay as they are.
// Import-free so the web app, the Shopify app and the Shopify server all use it.

/** Any of these reaching the screen is a failure; the test checks the output against it. */
export const OUTCOME_WORDING = new RegExp(
  [
    String.raw`\b(?:will|would)\s+(?:\w+ly\s+)?(?:help|increase|improve|boost|enhance|raise|drive|make|allow|enable|ensure|lead|result|strengthen|maximi[sz]e|optimi[sz]e|position|establish|signal|give|get|attract|rank|appear|provide|deliver|support|aid|benefit|unlock|elevate)\b`,
    String.raw`\bimprov(?:e|es|ed|ing|ement|ements)\b`,
    String.raw`\bboost(?:s|ed|ing)?\b`,
    String.raw`\bguarantee(?:s|d)?\b`,
    String.raw`\bensur(?:e|es|ed|ing)\b`,
    String.raw`\bsource of truth\b`,
    String.raw`\bget (?:cited|recommended|found)\b`,
    String.raw`\bmore likely to be (?:cited|recommended|chosen|selected|surfaced)\b`,
    String.raw`\b(?:likelihood|chances?) of (?:being )?(?:cited|recommended|chosen|selected|citation)\b`,
  ].join('|'),
  'i',
);

const GERUND_TO_VERB: Record<string, string> = {
  adding: 'Add', including: 'Include', providing: 'Provide', implementing: 'Implement', incorporating: 'Incorporate',
  expanding: 'Expand', using: 'Use', creating: 'Create', publishing: 'Publish', placing: 'Place', listing: 'List',
  writing: 'Write', clarifying: 'Clarify', integrating: 'Integrate', defining: 'Define', linking: 'Link',
  embedding: 'Embed', structuring: 'Structure', breaking: 'Break', moving: 'Move', stating: 'State',
  naming: 'Name', describing: 'Describe', answering: 'Answer', converting: 'Convert', marking: 'Mark',
  wrapping: 'Wrap', inserting: 'Insert', exposing: 'Expose', declaring: 'Declare', building: 'Build',
  rewriting: 'Rewrite', splitting: 'Split', putting: 'Put', giving: 'Give', showing: 'Show', making: 'Make',
  populating: 'Populate', filling: 'Fill', replacing: 'Replace', documenting: 'Document', specifying: 'Specify',
  detailing: 'Detail', enriching: 'Enrich', supplementing: 'Supplement', explaining: 'Explain', organizing: 'Organize',
  labeling: 'Label', separating: 'Separate', grouping: 'Group', summarizing: 'Summarize',
};
const GERUNDS = Object.keys(GERUND_TO_VERB).join('|');
const ENGINES = String.raw`(?:AI (?:answer )?engines|AI crawlers|AI systems|AI models|AI assistants|answer engines|search engines|generative engines|crawlers|LLMs|engines|bots)`;
const OUTCOME_VERBS = String.raw`(?:\w+ly\s+)?(?:increase|improve|boost|enhance|strengthen|raise|maximi[sz]e|optimi[sz]e|drive|ensure|establish|position|signal|make|lead to|result in|give|attract|provide|deliver|support|aid|benefit|unlock|elevate)`;
const Q = String.raw`['"\u2018\u2019\u201c\u201d]?`;
const SOT = String.raw`(?:in order )?to (?:become|be|serve as|establish (?:itself|the site|the store|the brand|the page) as)\s+(?:a |an |the )?(?:${Q}[\w-]+${Q}\s+){0,3}?${Q}source of truth${Q}`;

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const endStop = (s: string) => (/[.?:;]$/.test(s) ? s : s + '.');

function rewriteSentence(raw: string): string {
  let s = raw.trim();
  if (!s) return s;
  // "To become a primary Source of Truth for answer engines, the site can ..." -> "The site can ..."
  s = s.replace(new RegExp(String.raw`^${SOT}[^,]*,\s*`, 'i'), '');
  s = s.replace(new RegExp(String.raw`,?\s*${SOT}[^,.;]*`, 'gi'), '');
  // "To improve answer engine visibility, adding X ..." -> "Adding X ..." (the goal clause predicts an outcome)
  s = s.replace(/^(?:in order )?to (?:help )?(?:improve|optimi[sz]e(?: for)?|boost|enhance|increase|maximi[sz]e|strengthen)\b[^,]*,\s*/i, '');
  s = cap(s);
  // "..., but the page would benefit from B." -> ". Add B."; "The page would benefit from B." -> "Add B."
  s = s.replace(/,?\s*but (?:the |this |each )?(?:page|site|store|content|product page|home page|homepage|layout|markup) (?:would|could|will) (?:\w+ly )?benefit from (.+?)[.;]?$/i, (_m, b: string) => `. Add ${b}.`);
  s = s.replace(/^(?:the |this |each )?(?:page|site|store|content|product page|home page|homepage|layout|markup) (?:would|could|will) (?:\w+ly )?benefit from (.+?)[.;]?$/i, (_m, b: string) => `Add ${b}.`);
  // "A is present, but additional B would improve C." -> "A is present. Add B."
  s = s.replace(/,?\s*but (?:adding |additional |more |extra )?(.+?) (?:would|will|could) (?:\w+ly )?(?:help|improve|boost|enhance|increase|strengthen|make|allow|enable|aid|benefit)\b.*$/i, (_m, b: string) => `. Add ${b}.`);
  // A store's own guarantees (warranties) are content, not a promise by us.
  s = s.replace(/\b(no|any|or|and|material|product|quality|written|money-back|satisfaction|lifetime|price) guarantees\b/gi, '$1 warranties').replace(/\b(no|any|a|material|product|quality|written|money-back|satisfaction|lifetime|price) guarantee\b/gi, '$1 warranty');
  // "Adding X will help search engines parse Y." -> "Add X so that answer engines can parse Y."
  s = s.replace(new RegExp(String.raw`^(${GERUNDS})\s+(.+?)\s+will\s+(?:\w+ly\s+)?(?:help|allow|enable|let)\s+(?:the\s+)?(?:${ENGINES}\s+)?(?:to\s+)?(.+?)([.;]?)$`, 'i'),
    (_m, g: string, obj: string, rest: string) => endStop(`${GERUND_TO_VERB[g.toLowerCase()]} ${obj} so that answer engines can ${rest}`));
  // "Adding X will increase Y." -> "Add X."
  s = s.replace(new RegExp(String.raw`^(${GERUNDS})\s+(.+?)\s+will\s+${OUTCOME_VERBS}\b.*$`, 'i'),
    (_m, g: string, obj: string) => endStop(`${GERUND_TO_VERB[g.toLowerCase()]} ${obj}`));
  // "..., which will help engines read Y" -> "..., so that answer engines can read Y"
  s = s.replace(new RegExp(String.raw`,?\s*(?:which|this|that)\s+will\s+(?:\w+ly\s+)?(?:help|allow|enable|let)\s+(?:the\s+)?(?:${ENGINES}\s+)?(?:to\s+)?`, 'gi'), ' so that answer engines can ');
  // "X to improve Y" -> "X for Y";  "to ensure (that) X" -> "so that X"
  s = s.replace(/\b(?:in order )?to (?:help )?(?:improve|boost|enhance|increase|maximi[sz]e|strengthen)\s+/gi, 'for ');
  s = s.replace(/\b(?:in order )?to ensure (?:that )?/gi, 'so that ');
  s = s.replace(/\band ensure (?:that )?/gi, 'and check that ');
  s = s.replace(/^Ensure (?:that )?/i, 'Check that ');
  s = s.replace(/^Improve\b/, 'Revise').replace(/^improve\b/, 'revise');
  s = s.replace(/\bimprovements\b/gi, 'changes').replace(/\bimprovement\b/gi, 'change');
  return s.replace(/\s{2,}/g, ' ').replace(/\s+([,.;])/g, '$1');
}

/** Rewrite predicted outcomes into plain observations. A sentence that still predicts an outcome
 *  after the rewrites is dropped rather than shown. */
export function noOutcomeWording(text: string): string {
  if (typeof text !== 'string' || !text || !OUTCOME_WORDING.test(text)) return text;
  const parts = text.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/);
  const kept = parts.map(rewriteSentence).filter((p) => p && !OUTCOME_WORDING.test(p));
  return kept.join(' ').trim();
}

/** Apply to the audit fields a merchant reads: summary, the Why text of each part, and the
 *  changes to make (recommendations and checklist actions). Empty items are removed. */
export function applyNoOutcomeWording<T extends Record<string, any>>(r: T): T {
  if (!r || typeof r !== 'object') return r;
  const o: any = r;
  if (typeof o.summary === 'string') o.summary = noOutcomeWording(o.summary);
  if (Array.isArray(o.criteria)) for (const c of o.criteria) if (c && typeof c.feedback === 'string') c.feedback = noOutcomeWording(c.feedback);
  if (Array.isArray(o.recommendations)) o.recommendations = o.recommendations.map((x: unknown) => (typeof x === 'string' ? noOutcomeWording(x) : x)).filter((x: unknown) => x !== '');
  if (Array.isArray(o.implementationChecklist)) {
    for (const i of o.implementationChecklist) {
      if (!i || typeof i !== 'object') continue;
      for (const k of ['action', 'why', 'reason', 'impact', 'details']) if (typeof i[k] === 'string') i[k] = noOutcomeWording(i[k]);
    }
    o.implementationChecklist = o.implementationChecklist.filter((i: any) => !i || typeof i.action !== 'string' || i.action !== '');
  }
  return r;
}
