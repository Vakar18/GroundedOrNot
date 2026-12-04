/**
 * Deterministic text normalization, claim/sentence splitting, tokenization,
 * and lightweight stemming utilities.
 */

export const STOPWORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'also', 'am',
  'an', 'and', 'any', 'are', 'as', 'at', 'be', 'because', 'been', 'before',
  'being', 'below', 'between', 'both', 'but', 'by', 'can', 'could', 'did',
  'do', 'does', 'doing', 'down', 'during', 'each', 'few', 'for', 'from',
  'further', 'get', 'gets', 'go', 'goes', 'had', 'has', 'have', 'having',
  'he', 'her', 'here', 'hers', 'herself', 'him', 'himself', 'his', 'how',
  'i', 'if', 'in', 'into', 'is', 'it', 'its', 'itself', 'just', 'make',
  'may', 'me', 'might', 'more', 'most', 'must', 'my', 'myself', 'of', 'off',
  'on', 'once', 'only', 'or', 'other', 'our', 'ours', 'ourselves', 'out',
  'over', 'own', 'same', 'she', 'should', 'so', 'some', 'such', 'sure',
  'than', 'that', 'the', 'their', 'theirs', 'them', 'themselves', 'then',
  'there', 'these', 'they', 'this', 'those', 'through', 'to', 'too', 'under',
  'until', 'up', 'very', 'was', 'we', 'were', 'what', 'when', 'where',
  'which', 'while', 'who', 'whom', 'why', 'will', 'with', 'within', 'would',
  'you', 'your', 'yours', 'yourself', 'yourselves', 'please', 'note',
  'simply', 'every'
]);

const ABBREVIATIONS = new Set([
  'e.g', 'i.e', 'etc', 'vs', 'mr', 'mrs', 'ms', 'dr', 'prof', 'inc', 'ltd',
  'corp', 'co', 'u.s', 'u.k', 'no', 'approx', 'dept', 'est'
]);

const NEGATIVE_PREFIX_RE = /\b(non|anti|pre|re)-([a-z]+)/gi;

/**
 * Normalize typographic punctuation and whitespace without altering meaning.
 * @param {string} text
 * @returns {string}
 */
export function normalizeText(text) {
  if (!text || typeof text !== 'string') {
    return '';
  }
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00A0/g, ' ')
    .trim();
}

/**
 * Split text into clean sentence/claim units.
 * Respects line breaks, bullet points, decimals ($19.99), and common abbreviations.
 * @param {string} text
 * @returns {string[]}
 */
export function splitSentences(text) {
  const normalized = normalizeText(text);
  if (!normalized) {
    return [];
  }

  const lines = normalized
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*•]+|\d+[.)]|#+)\s+/, '').trim())
    .filter(Boolean);

  const sentences = [];

  for (const line of lines) {
    let buffer = '';
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      buffer += ch;

      if (ch === '.' || ch === '!' || ch === '?' || ch === ';') {
        const next = line[i + 1];
        const prev = line[i - 1];

        // Keep decimal numbers like 19.99 intact.
        if (ch === '.' && /\d/.test(prev || '') && /\d/.test(next || '')) {
          continue;
        }

        // Keep common abbreviations like "e.g." or "U.S." intact.
        if (ch === '.') {
          const wordMatch = buffer.match(/([A-Za-z.]+)\.$/);
          if (wordMatch) {
            const candidate = wordMatch[1].toLowerCase();
            if (ABBREVIATIONS.has(candidate) || candidate.length === 1) {
              continue;
            }
          }
        }

        const isBoundary = !next || /\s/.test(next) || next === '"' || next === ')' || next === ']';
        if (isBoundary) {
          const cleaned = buffer.trim();
          if (cleaned) {
            sentences.push(cleaned);
          }
          buffer = '';
        }
      }
    }

    const trailing = buffer.trim();
    if (trailing) {
      sentences.push(trailing);
    }
  }

  return sentences;
}

/**
 * Lightweight, readable English suffix normalizer.
 * Preserves negative prefixes (non-, un-, in-) so polarity signals remain intact.
 * @param {string} word
 * @returns {string}
 */
export function stemToken(word) {
  let token = word.toLowerCase();

  // Keep short words and pure numbers untouched.
  if (token.length <= 3 || /^\d+$/.test(token)) {
    return token;
  }

  // Canonicalize common spelling variants.
  if (token === 'cancelled' || token === 'canceled' || token === 'cancelling' || token === 'canceling') {
    return 'cancel';
  }
  if (token === 'returned' || token === 'returns' || token === 'returning') {
    return 'return';
  }
  if (token === 'shipping' || token === 'shipped' || token === 'shipments' || token === 'shipment') {
    return 'ship';
  }
  if (token === 'refunds' || token === 'refunded' || token === 'refunding') {
    return 'refund';
  }
  if (token === 'exchanges' || token === 'exchanged' || token === 'exchanging') {
    return 'exchang';
  }
  if (token === 'damaged' || token === 'damages' || token === 'damaging') {
    return 'damag';
  }
  if (token === 'defects' || token === 'defective') {
    return 'defect';
  }
  if (token === 'electronics' || token === 'electronic') {
    return 'electronic';
  }
  if (token === 'eligibility' || token === 'eligible') {
    return 'eligib';
  }
  if (token === 'ineligibility' || token === 'ineligible') {
    return 'ineligib';
  }
  if (token === 'purchases' || token === 'purchased' || token === 'purchasing' || token === 'purchase') {
    return 'purchas';
  }
  if (token === 'delivery' || token === 'delivered' || token === 'deliveries' || token === 'delivering') {
    return 'deliver';
  }
  if (token === 'packages' || token === 'packaging' || token === 'packaged' || token === 'package') {
    return 'packag';
  }
  if (token === 'charges' || token === 'charged' || token === 'charging' || token === 'charge') {
    return 'charg';
  }
  if (token === 'applied' || token === 'applies' || token === 'applying' || token === 'apply') {
    return 'appli';
  }
  if (token === 'issued' || token === 'issues' || token === 'issuing' || token === 'issue') {
    return 'issu';
  }
  if (token === 'received' || token === 'receives' || token === 'receiving' || token === 'receive') {
    return 'receiv';
  }
  if (token === 'expired' || token === 'expires' || token === 'expiring' || token === 'expiration') {
    return 'expir';
  }
  if (token === 'opened' || token === 'opening' || token === 'opens') {
    return 'open';
  }
  if (token === 'unopened') {
    return 'unopen';
  }
  if (token === 'unused' || token === 'unworn') {
    return token;
  }

  // Generic suffix stripping (guarded by minimum stem length).
  if (token.endsWith('ies') && token.length > 5) {
    return `${token.slice(0, -3)}y`;
  }
  if (token.endsWith('ing') && token.length > 6) {
    return token.slice(0, -3);
  }
  if (token.endsWith('ed') && token.length > 5) {
    return token.slice(0, -2);
  }
  if (token.endsWith('es') && token.length > 5 && !token.endsWith('ses')) {
    return token.slice(0, -2);
  }
  if (token.endsWith('s') && token.length > 4 && !token.endsWith('ss') && !token.endsWith('us')) {
    return token.slice(0, -1);
  }

  return token;
}

/**
 * Extract raw lowercase word/number tokens from text.
 * Joins negative hyphenated compounds like "non-refundable" -> "nonrefundable".
 * @param {string} text
 * @returns {string[]}
 */
export function tokenize(text) {
  const normalized = normalizeText(text)
    .toLowerCase()
    .replace(NEGATIVE_PREFIX_RE, '$1$2')
    .replace(/['’]s\b/g, '');

  const matches = normalized.match(/[a-z0-9']+/g);
  return matches ? matches.map((t) => t.replace(/^'+|'+$/g, '')).filter(Boolean) : [];
}

/**
 * Extract stemmed content tokens (excluding stopwords) for lexical matching.
 * @param {string} text
 * @returns {string[]}
 */
export function extractContentTokens(text) {
  const raw = tokenize(text);
  const result = [];
  for (const token of raw) {
    if (STOPWORDS.has(token)) {
      continue;
    }
    const stemmed = stemToken(token);
    if (stemmed && !STOPWORDS.has(stemmed)) {
      result.push(stemmed);
    }
  }
  return result;
}
