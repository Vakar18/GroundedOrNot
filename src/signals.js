/**
 * Deterministic signal extractors for quantities (numbers, durations, currency,
 * percentages) and polarity / antonym conflict detection.
 */

import { normalizeText, tokenize } from './text.js';

const WORD_NUMBERS = new Map([
  ['zero', 0], ['one', 1], ['two', 2], ['three', 3], ['four', 4],
  ['five', 5], ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9],
  ['ten', 10], ['eleven', 11], ['twelve', 12], ['thirteen', 13],
  ['fourteen', 14], ['fifteen', 15], ['sixteen', 16], ['seventeen', 17],
  ['eighteen', 18], ['nineteen', 19], ['twenty', 20], ['thirty', 30],
  ['forty', 40], ['fifty', 50], ['sixty', 60], ['ninety', 90]
]);

const NEGATION_TOKENS = new Set([
  'not', 'no', 'never', 'cannot', "can't", "won't", "don't", "doesn't",
  "isn't", "aren't", "wasn't", "weren't", 'without', 'neither', 'nor',
  'none', 'nonrefundable', 'nonreturnable', 'nontransferable', 'ineligible',
  'excluded', 'prohibited', 'unable', 'denied', 'invalid', 'void'
]);

const EXCEPTION_MARKERS = new Set(['unless', 'except', 'excluding', 'other']);

/**
 * Polar opposite pairs used to detect direct semantic contradictions.
 * Each tuple is [positiveStemOrWord, negativeStemOrWord].
 */
const ANTONYM_PAIRS = [
  ['refundable', 'nonrefundable'],
  ['returnable', 'nonreturnable'],
  ['transferable', 'nontransferable'],
  ['eligible', 'ineligible'],
  ['opened', 'unopened'],
  ['used', 'unused'],
  ['worn', 'unworn'],
  ['included', 'excluded'],
  ['allowed', 'prohibited'],
  ['accepted', 'rejected'],
  ['always', 'never']
];

const FREE_WORDS = new Set(['free', 'complimentary', 'waived', 'waive']);
const COST_WORDS = new Set(['fee', 'fees', 'cost', 'costs', 'charge', 'charges', 'paid', 'responsible']);

/**
 * Replace spelled-out numbers ("thirty days") with digits ("30 days")
 * so quantity regexes catch both forms.
 * @param {string} text
 * @returns {string}
 */
function normalizeNumberWords(text) {
  return text.replace(
    /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|ninety)\b/gi,
    (match) => String(WORD_NUMBERS.get(match.toLowerCase()))
  );
}

/**
 * Normalize unit names into canonical comparison families.
 * Note: "business days" and "days" share the "day" unit family so
 * "2 days" cleanly flags as conflicting with "5-7 business days".
 * @param {string} rawUnit
 * @returns {string}
 */
function normalizeDurationUnit(rawUnit) {
  const unit = rawUnit.toLowerCase();
  if (unit.includes('hour') || unit === 'hr' || unit === 'hrs') return 'hour';
  if (unit.includes('day')) return 'day';
  if (unit.includes('week')) return 'week';
  if (unit.includes('month')) return 'month';
  if (unit.includes('year')) return 'year';
  return unit;
}

/**
 * @typedef {Object} Quantity
 * @property {'currency' | 'percent' | 'duration' | 'number'} kind
 * @property {string | null} unit
 * @property {number} min
 * @property {number} max
 * @property {string} raw
 */

/**
 * Extract structured quantities (currency, percentages, durations, ranges, bare numbers).
 * @param {string} text
 * @returns {Quantity[]}
 */
export function extractQuantities(text) {
  const prepared = normalizeNumberWords(normalizeText(text));
  const quantities = [];
  const consumedSpans = [];

  const overlapsConsumed = (start, end) =>
    consumedSpans.some(([s, e]) => start < e && end > s);

  const record = (match, qty) => {
    const start = match.index;
    const end = start + match[0].length;
    if (overlapsConsumed(start, end)) {
      return;
    }
    consumedSpans.push([start, end]);
    quantities.push(qty);
  };

  // 1. Currency: "$20", "$15.50", "$10-$20", "25 USD", "25 dollars"
  const currencyPrefixRe = /\$(\d+(?:\.\d+)?)(?:\s*(?:-|to)\s*\$?(\d+(?:\.\d+)?))?/gi;
  for (const m of prepared.matchAll(currencyPrefixRe)) {
    const min = Number(m[1]);
    const max = m[2] !== undefined ? Number(m[2]) : min;
    record(m, { kind: 'currency', unit: 'usd', min: Math.min(min, max), max: Math.max(min, max), raw: m[0] });
  }

  const currencySuffixRe = /\b(\d+(?:\.\d+)?)(?:\s*(?:-|to)\s*(\d+(?:\.\d+)?))?\s*(?:usd|dollars?)\b/gi;
  for (const m of prepared.matchAll(currencySuffixRe)) {
    const min = Number(m[1]);
    const max = m[2] !== undefined ? Number(m[2]) : min;
    record(m, { kind: 'currency', unit: 'usd', min: Math.min(min, max), max: Math.max(min, max), raw: m[0] });
  }

  // 2. Percentages: "15%", "10-15%", "15 percent"
  const percentRe = /\b(\d+(?:\.\d+)?)(?:\s*(?:-|to)\s*(\d+(?:\.\d+)?))?\s*(?:%|percent\b)/gi;
  for (const m of prepared.matchAll(percentRe)) {
    const min = Number(m[1]);
    const max = m[2] !== undefined ? Number(m[2]) : min;
    record(m, { kind: 'percent', unit: '%', min: Math.min(min, max), max: Math.max(min, max), raw: m[0] });
  }

  // 3. Durations (including ranges & hyphenated forms like "30-day" or "5-7 business days")
  const durationRe = /\b(\d+(?:\.\d+)?)(?:\s*(?:-|to)\s*(\d+(?:\.\d+)?))?[\s-]+((?:business|working|calendar)\s+)?(hours?|hrs?|days?|weeks?|months?|years?)\b/gi;
  for (const m of prepared.matchAll(durationRe)) {
    const min = Number(m[1]);
    const max = m[2] !== undefined ? Number(m[2]) : min;
    const unit = normalizeDurationUnit(`${m[3] || ''}${m[4]}`);
    record(m, { kind: 'duration', unit, min: Math.min(min, max), max: Math.max(min, max), raw: m[0] });
  }

  // 4. Bare numbers not already captured above
  const numberRe = /\b(\d+(?:\.\d+)?)\b/g;
  for (const m of prepared.matchAll(numberRe)) {
    const val = Number(m[1]);
    record(m, { kind: 'number', unit: null, min: val, max: val, raw: m[0] });
  }

  return quantities;
}

/**
 * Return true if two quantities share the same kind/unit and overlap in value.
 * Example: "6 days" matches "5-7 business days"; "30 days" matches "30-day".
 * @param {Quantity} a
 * @param {Quantity} b
 * @returns {boolean}
 */
export function quantitiesMatch(a, b) {
  if (a.kind !== b.kind || a.unit !== b.unit) {
    return false;
  }
  return a.min <= b.max && b.min <= a.max;
}

/**
 * Return true if two quantities measure the same kind/unit with disjoint values.
 * Example: "60 days" conflicts with "30 days".
 * @param {Quantity} a
 * @param {Quantity} b
 * @returns {boolean}
 */
export function quantitiesConflict(a, b) {
  if (a.kind !== b.kind || a.unit !== b.unit) {
    return false;
  }
  return a.max < b.min || a.min > b.max;
}

/**
 * Extract negation tokens present in a sentence.
 * @param {string} text
 * @returns {string[]}
 */
export function findNegations(text) {
  const tokens = tokenize(text);
  return tokens.filter((t) => NEGATION_TOKENS.has(t));
}

/**
 * Detect whether a claim directly contradicts a reference sentence via
 * antonym pairs, free-vs-paid cost opposition, or negation polarity flip.
 *
 * @param {string} claimText
 * @param {string} refText
 * @param {string[]} sharedTokens
 * @returns {{ conflict: boolean, reason: string | null }}
 */
export function detectPolarityConflict(claimText, refText, sharedTokens) {
  const claimTokens = new Set(tokenize(claimText));
  const refTokens = new Set(tokenize(refText));
  const claimNegations = findNegations(claimText);
  const refNegations = findNegations(refText);

  // 1. Direct antonym pairs (e.g., refundable vs non-refundable, opened vs unopened)
  for (const [pos, neg] of ANTONYM_PAIRS) {
    const claimHasPos = claimTokens.has(pos);
    const claimHasNeg = claimTokens.has(neg);
    const refHasPos = refTokens.has(pos);
    const refHasNeg = refTokens.has(neg);

    if (claimHasPos && !claimHasNeg && refHasNeg && !refHasPos) {
      return {
        conflict: true,
        reason: `Polarity conflict: answer says "${pos}", while policy states "${neg}".`
      };
    }
    if (claimHasNeg && !claimHasPos && refHasPos && !refHasNeg) {
      return {
        conflict: true,
        reason: `Polarity conflict: answer says "${neg}", while policy states "${pos}".`
      };
    }
  }

  // 2. Free/waived vs fee/cost/customer-responsible opposition
  const claimHasFree = [...claimTokens].some((t) => FREE_WORDS.has(t));
  const refHasCost = [...refTokens].some((t) => COST_WORDS.has(t));
  const refHasFree = [...refTokens].some((t) => FREE_WORDS.has(t));
  const claimHasCost = [...claimTokens].some((t) => COST_WORDS.has(t));

  // If the reference has a conditional exception ("unless damaged") and the claim
  // repeats that same condition ("if damaged"), don't flag free-vs-cost as a conflict.
  const refHasException = [...refTokens].some((t) => EXCEPTION_MARKERS.has(t));
  const claimMentionsExceptionContext =
    refHasException &&
    (claimTokens.has('damaged') || claimTokens.has('defective') || claimTokens.has('if') || claimTokens.has('unless')) &&
    !claimTokens.has('always') &&
    !claimTokens.has('all');

  if (claimHasFree && claimNegations.length === 0 && refHasCost && !refHasFree && refNegations.length === 0 && !claimMentionsExceptionContext) {
    return {
      conflict: true,
      reason: 'Cost/fee conflict: answer claims this is free/waived, while policy states a cost or fee applies.'
    };
  }
  if (refHasFree && refNegations.length === 0 && claimHasCost && !claimHasFree && claimNegations.length === 0) {
    return {
      conflict: true,
      reason: 'Cost/fee conflict: answer states a cost or fee applies, while policy states it is free.'
    };
  }

  // 3. Explicit negation flip when both sentences share meaningful subject overlap.
  if (sharedTokens.length >= 2 && !claimMentionsExceptionContext) {
    const claimNegated = claimNegations.length > 0;
    const refNegated = refNegations.length > 0;

    if (claimNegated !== refNegated) {
      return {
        conflict: true,
        reason: refNegated
          ? `Negation conflict: policy contains negative restriction ("${refNegations[0]}"), but answer states it affirmatively.`
          : `Negation conflict: answer introduces negation ("${claimNegations[0]}"), which reverses the affirmative policy statement.`
      };
    }
  }

  return { conflict: false, reason: null };
}
