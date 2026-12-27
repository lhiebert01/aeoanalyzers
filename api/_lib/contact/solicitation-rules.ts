// Solicitation and look-alike sender rules for contact forms.
// WO-PORTFOLIO-CONTACT-FORMS-001. Edit this one file to change labelling.
//
// How it works:
//   Each rule has a weight. Weight 2 means "very specific": it labels a message on its own.
//   Weight 1 means "a hint": a message needs hints adding up to 2 or more.
//   Each rule counts once, however many times it matches.
//   A label never blocks a message. It only adds "[Solicitation]" to the subject.
//
// Patterns are case-insensitive and are written so that the same text works in
// JavaScript and Python. Keep that true when editing: no lookbehind, no named groups.

export type SolicitationRule = {
  id: string;
  label: string;
  weight: 1 | 2;
  pattern: string;
};

export const SOLICITATION_THRESHOLD = 2;

export const SOLICITATION_RULES: SolicitationRule[] = [
  // Very specific: one is enough.
  { id: 'guest_post', label: 'guest post', weight: 2,
    pattern: "\\bguest[\\s-]*(post|posts|posting|article|articles|blog|blogs)\\b|\\bwrite for (your|ur) (site|blog)\\b" },
  { id: 'backlinks', label: 'backlinks', weight: 2,
    pattern: "\\bback[\\s-]?links?\\b|\\bdo[\\s-]?follow\\b" },
  { id: 'link_building', label: 'link building', weight: 2,
    pattern: "\\blink[\\s-]?building\\b|\\blink insertions?\\b|\\bniche edits?\\b" },
  { id: 'sponsored_post', label: 'sponsored or paid placement', weight: 2,
    pattern: "\\bsponsored (post|posts|article|articles|content|feature|features|mention|mentions)\\b|\\bpaid (blog )?(mention|mentions|placement|placements|feature|features|article|articles|post|posts)\\b" },
  { id: 'paid_feature_fee', label: 'fee to be featured', weight: 2,
    pattern: "\\b(editorial|publication|publishing|feature|featuring|listing|placement|inclusion|review) fees?\\b" },
  { id: 'authority_score', label: 'domain or authority score', weight: 2,
    pattern: "\\bdomain (authority|rating)\\b|\\b(da|dr)\\s?\\d{2}\\b|\\bda/dr\\b|\\bmoz (da|score)\\b|\\bahrefs dr\\b" },
  { id: 'merchant_cash_advance', label: 'merchant cash advance', weight: 2,
    pattern: "\\bmerchant cash advances?\\b" },
  { id: 'pr_distribution', label: 'press release distribution', weight: 2,
    pattern: "\\bpress release distribution\\b|\\bdistribute your press releases?\\b" },

  // Hints: need two (or one hint plus anything else).
  { id: 'seo_services', label: 'SEO ranking services', weight: 1,
    pattern: "\\bseo (service|services|package|packages|agency|campaign|campaigns|expert|experts|team)\\b|\\brank(ing)? (on|at) (the )?(first|1st|top) page\\b|\\b(first|top) page of google\\b|\\bimprove your (google )?rankings?\\b" },
  { id: 'business_funding', label: 'business funding', weight: 1,
    pattern: "\\bbusiness funding\\b|\\bworking capital\\b|\\bline of credit\\b|\\bpre[\\s-]?approved\\b|\\bfunding (offer|offers|option|options)\\b|\\bapproval (in|within) \\d+ hours?\\b|\\bfunds? (in|within) \\d+ (hours?|days?)\\b" },
  { id: 'pricing', label: 'price offered', weight: 1,
    pattern: "\\$\\s?\\d|\\b\\d+\\s?(usd|dollars)\\b|\\bper (post|article|link|placement|mention)\\b|\\b(our|the) (packages?|plans?|rates?) (start|starts|begin|begins)\\b|\\b(packages?|plans?) (start|starts) at\\b" },
  { id: 'visibility_service', label: 'traffic or visibility service', weight: 1,
    pattern: "\\b(boost|increase|grow|skyrocket) (your )?(online )?(visibility|traffic|exposure|readership|book sales)\\b|\\bauthor visibility\\b" },
  { id: 'book_feature', label: 'book promotion offer', weight: 1,
    pattern: "\\b(feature|promote|showcase|spotlight) (your|the) (book|title)\\b|\\bbook (promotion|feature|marketing) (package|packages|service|services|campaign|campaigns)\\b" },
  { id: 'content_package', label: 'content package', weight: 1,
    pattern: "\\bcontent (package|packages|plan|plans)\\b|\\bpublish (an )?articles? (about|on|featuring) (you|your)\\b" },
  { id: 'site_list', label: 'list of sites or high-authority sites', weight: 1,
    pattern: "\\bhigh[\\s-]authority (site|sites|website|websites|publication|publications|blogs?)\\b|\\bauthority (tech )?(site|sites|blogs?)\\b|\\bsite list\\b|\\blist of (sites|websites|publications)\\b" },
  { id: 'limited_offer', label: 'limited or special offer', weight: 1,
    pattern: "\\b(limited|exclusive) (spots|slots|offer)\\b|\\bspecial (offer|rate)\\b" },
];

// A company field that holds a whole sentence is a hint (weight 1), never a refusal.
export const COMPANY_SENTENCE_RULE = {
  id: 'company_sentence', label: 'company field holds a sentence', weight: 1 as const,
  minChars: 61, minWords: 8,
};

// Well-known publications and their own email domains.
// "strict" names are ordinary words (Inc, Wired, Entrepreneur): they only match
// when the company field is exactly that name, or that name plus a word like
// "magazine". Other names match anywhere in the company field.
export type Publication = { name: string; aliases: string[]; domains: string[]; strict?: boolean };

export const PUBLICATIONS: Publication[] = [
  { name: 'Forbes', aliases: ['forbes'], domains: ['forbes.com'] },
  { name: 'The New York Times', aliases: ['new york times', 'nytimes', 'ny times', 'nyt'], domains: ['nytimes.com', 'nyt.com'] },
  { name: 'The Wall Street Journal', aliases: ['wall street journal', 'wsj'], domains: ['wsj.com', 'dowjones.com'] },
  { name: 'Bloomberg', aliases: ['bloomberg'], domains: ['bloomberg.com', 'bloomberg.net'] },
  { name: 'Reuters', aliases: ['reuters'], domains: ['reuters.com', 'thomsonreuters.com'] },
  { name: 'TechCrunch', aliases: ['techcrunch'], domains: ['techcrunch.com'] },
  { name: 'Wired', aliases: ['wired'], domains: ['wired.com', 'condenast.com'], strict: true },
  { name: 'The Verge', aliases: ['the verge'], domains: ['theverge.com', 'voxmedia.com'] },
  { name: 'Business Insider', aliases: ['business insider'], domains: ['businessinsider.com', 'insider.com', 'axelspringer.com'] },
  { name: 'Inc.', aliases: ['inc', 'inc.', 'inc magazine', 'inc. magazine', 'inc.com'], domains: ['inc.com', 'mansueto.com'], strict: true },
  { name: 'Fast Company', aliases: ['fast company', 'fastcompany'], domains: ['fastcompany.com', 'mansueto.com'] },
  { name: 'Entrepreneur', aliases: ['entrepreneur', 'entrepreneur magazine', 'entrepreneur.com'], domains: ['entrepreneur.com'], strict: true },
  { name: 'CNBC', aliases: ['cnbc'], domains: ['cnbc.com', 'nbcuni.com'] },
  { name: 'BBC', aliases: ['bbc'], domains: ['bbc.co.uk', 'bbc.com'] },
  { name: 'The Guardian', aliases: ['the guardian', 'guardian news'], domains: ['theguardian.com', 'guardian.co.uk'] },
  { name: 'The Washington Post', aliases: ['washington post'], domains: ['washpost.com', 'washingtonpost.com'] },
  { name: 'Associated Press', aliases: ['associated press', 'ap news', 'apnews'], domains: ['ap.org', 'apnews.com'] },
  { name: 'Axios', aliases: ['axios'], domains: ['axios.com'] },
  { name: 'VentureBeat', aliases: ['venturebeat'], domains: ['venturebeat.com'] },
  { name: 'ZDNET', aliases: ['zdnet'], domains: ['zdnet.com', 'ziffdavis.com'] },
];

// Words that may follow a strict name, e.g. "Wired Magazine".
export const STRICT_SUFFIXES = ['magazine', 'media', 'editorial', 'newsroom', 'staff', 'team', 'council', 'contributors'];

// Tokens that, inside an email domain that is not the publication's own,
// suggest a look-alike sender even if the company field is empty.
// Only distinctive names are used here.
export const LOOKALIKE_DOMAIN_TOKENS: { token: string; publication: string }[] = [
  { token: 'forbes', publication: 'Forbes' },
  { token: 'nytimes', publication: 'The New York Times' },
  { token: 'wsj', publication: 'The Wall Street Journal' },
  { token: 'bloomberg', publication: 'Bloomberg' },
  { token: 'reuters', publication: 'Reuters' },
  { token: 'techcrunch', publication: 'TechCrunch' },
  { token: 'businessinsider', publication: 'Business Insider' },
  { token: 'fastcompany', publication: 'Fast Company' },
  { token: 'cnbc', publication: 'CNBC' },
  { token: 'theguardian', publication: 'The Guardian' },
  { token: 'washingtonpost', publication: 'The Washington Post' },
  { token: 'venturebeat', publication: 'VentureBeat' },
  { token: 'zdnet', publication: 'ZDNET' },
];
