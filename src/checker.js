/**
 * Core deterministic claim-level grounding checker.
 *
 * Evaluates each sentence/claim in an AI answer against a reference policy
 * document, returning one of four per-claim verdicts:
 *   - "supported"   : grounded in the reference with no numeric/polarity conflict
 *   - "contradicts" : conflicts with a policy number, negation, or antonym rule
 *   - "unsupported" : on-domain claim adding details/quantities absent from policy
 *   - "off_topic"   : no meaningful overlap with the reference document
 *
 * Optionally checks whether required policy facts were omitted from the answer.
 */

import { extractContentTokens, splitSentences } from './text.js';
import {
  detectPolarityConflict,
  extractQuantities,
  quantitiesConflict,
  quantitiesMatch
} from './signals.js';

const OBLIGATION_HINT_RE = /\b(must|required|requires|only|unless|except|non-?refundable|cannot|can't|responsible|fee|fees|within\s+\d+)\b/i;

/**
 * Deduplicate an array while preserving order.
 * @template T
 * @param {T[]} items
 * @returns {T[]}
 */
function unique(items) {
  return [...new Set(items)];
}

/**
 * Pre-index a sentence with its content tokens and extracted quantities.
 * @param {string} text
 */
function indexSentence(text) {
  const tokens = unique(extractContentTokens(text));
  return {
    text,
    tokens,
    tokenSet: new Set(tokens),
    quantities: extractQuantities(text)
  };
}

/**
 * Round a floating point score to 2 decimal places.
 * @param {number} n
 * @returns {number}
 */
function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Heuristically extract key policy requirement sentences from a reference doc
 * when the caller enables `autoRequiredFacts: true`.
 * @param {string} reference
 * @returns {string[]}
 */
export function extractRequiredFacts(reference) {
  return splitSentences(reference).filter((sentence) => OBLIGATION_HINT_RE.test(sentence));
}

/**
 * Evaluate whether a single required fact is covered by the AI answer.
 * @param {string} fact
 * @param {ReturnType<typeof indexSentence>[]} indexedClaims
 * @param {Set<string>} answerTokenSet
 * @param {import('./signals.js').Quantity[]} answerQuantities
 */
function checkRequiredFact(fact, indexedClaims, answerTokenSet, answerQuantities) {
  const indexedFact = indexSentence(fact);
  if (indexedFact.tokens.length === 0) {
    return { fact, covered: true, matchedClaim: null, reason: 'Empty fact requirement.' };
  }

  let bestClaim = null;
  let bestCoverage = 0;
  let bestShared = [];

  for (const claim of indexedClaims) {
    const shared = indexedFact.tokens.filter((t) => claim.tokenSet.has(t));
    const coverage = shared.length / indexedFact.tokens.length;
    if (coverage > bestCoverage) {
      bestCoverage = coverage;
      bestClaim = claim;
      bestShared = shared;
    }
  }

  const wholeAnswerShared = indexedFact.tokens.filter((t) => answerTokenSet.has(t));
  const wholeAnswerCoverage = wholeAnswerShared.length / indexedFact.tokens.length;

  // Verify every quantity in the required fact appears in the answer (without conflict).
  for (const fq of indexedFact.quantities) {
    const hasMatch = answerQuantities.some((aq) => quantitiesMatch(fq, aq));
    if (!hasMatch) {
      const conflicting = answerQuantities.find((aq) => quantitiesConflict(fq, aq));
      return {
        fact,
        covered: false,
        matchedClaim: bestClaim ? bestClaim.text : null,
        reason: conflicting
          ? `Answer states "${conflicting.raw}" instead of required "${fq.raw}".`
          : `Missing required quantity "${fq.raw}".`
      };
    }
  }

  // Short 1-2 token facts need full lexical coverage; longer facts allow minor phrasing variation.
  const minSingleClaimCoverage = indexedFact.tokens.length <= 2 ? 1.0 : 0.6;
  const minWholeAnswerCoverage = indexedFact.tokens.length <= 2 ? 1.0 : 0.7;

  const lexicallyCovered =
    bestCoverage >= minSingleClaimCoverage || wholeAnswerCoverage >= minWholeAnswerCoverage;

  if (!lexicallyCovered) {
    return {
      fact,
      covered: false,
      matchedClaim: null,
      reason: 'Required policy fact was omitted from the answer.'
    };
  }

  // Ensure the matching claim didn't negate or contradict the required fact.
  if (bestClaim) {
    const polarity = detectPolarityConflict(bestClaim.text, fact, bestShared);
    if (polarity.conflict) {
      return {
        fact,
        covered: false,
        matchedClaim: bestClaim.text,
        reason: `Answer contradicts required fact: ${polarity.reason}`
      };
    }
  }

  return {
    fact,
    covered: true,
    matchedClaim: bestClaim ? bestClaim.text : null,
    reason: 'Covered in answer.'
  };
}

/**
 * Evaluate one claim against all indexed reference sentences.
 * @param {ReturnType<typeof indexSentence>} claim
 * @param {ReturnType<typeof indexSentence>[]} indexedRefs
 * @param {Set<string>} docTokenSet
 * @param {import('./signals.js').Quantity[]} docQuantities
 * @param {{ supportThreshold: number, multiSentenceSupportThreshold: number }} config
 */
function evaluateClaim(claim, indexedRefs, docTokenSet, docQuantities, config) {
  if (claim.tokens.length === 0) {
    return {
      claim: claim.text,
      verdict: 'off_topic',
      score: 0,
      evidence: null,
      reason: 'Claim contains no substantive policy terms.'
    };
  }

  const docShared = claim.tokens.filter((t) => docTokenSet.has(t));
  const docCoverage = docShared.length / claim.tokens.length;

  const ranked = indexedRefs
    .map((ref) => {
      const shared = claim.tokens.filter((t) => ref.tokenSet.has(t));
      const claimCoverage = shared.length / claim.tokens.length;
      const refCoverage = shared.length / Math.max(1, ref.tokens.length);
      const score = 0.7 * claimCoverage + 0.3 * refCoverage;
      return { ref, shared, claimCoverage, refCoverage, score };
    })
    .sort((a, b) => b.score - a.score);

  const best = ranked[0] || null;

  // 1. Off-topic detection: zero overlap (or negligible 1-word overlap in a long unrelated sentence).
  const hasAnyQuantityMatch = claim.quantities.some((cq) =>
    docQuantities.some((rq) => quantitiesMatch(cq, rq))
  );
  if (docShared.length === 0 || (docShared.length === 1 && docCoverage < 0.1 && !hasAnyQuantityMatch)) {
    return {
      claim: claim.text,
      verdict: 'off_topic',
      score: round2(docCoverage),
      evidence: null,
      reason: 'No meaningful overlap with the reference document.'
    };
  }

  // Candidate reference sentences that meaningfully share the claim's topic.
  const topicCandidates = ranked.filter(
    (entry) => entry.shared.length >= 2 || (entry.shared.length >= 1 && entry.claimCoverage >= 0.35)
  );

  // 2. Numeric / quantity contradiction check against on-topic reference sentences.
  for (const cq of claim.quantities) {
    const matchedInCandidates = topicCandidates.some((entry) =>
      entry.ref.quantities.some((rq) => quantitiesMatch(cq, rq))
    );
    if (matchedInCandidates) {
      continue;
    }

    for (const entry of topicCandidates) {
      const conflictQty = entry.ref.quantities.find((rq) => quantitiesConflict(cq, rq));
      if (conflictQty) {
        return {
          claim: claim.text,
          verdict: 'contradicts',
          score: round2(entry.claimCoverage),
          evidence: entry.ref.text,
          reason: `Numeric conflict: answer states "${cq.raw}", while policy states "${conflictQty.raw}".`
        };
      }
    }
  }

  // 3. Polarity / antonym contradiction check against the best-matching policy sentence
  // (plus any near-tied candidate, avoiding weak secondary matches that cause false positives).
  const polarityCandidates = topicCandidates.filter(
    (entry, idx) =>
      entry.shared.length >= 2 &&
      (idx === 0 || (best && entry.score >= best.score - 0.05 && entry.claimCoverage >= 0.4))
  );

  for (const entry of polarityCandidates) {
    const polarity = detectPolarityConflict(claim.text, entry.ref.text, entry.shared);
    if (polarity.conflict) {
      return {
        claim: claim.text,
        verdict: 'contradicts',
        score: round2(entry.claimCoverage),
        evidence: entry.ref.text,
        reason: polarity.reason
      };
    }
  }

  // 4. Unverified quantity guard: claims introducing brand-new numbers/fees/timeframes
  // absent from the reference cannot be marked supported.
  for (const cq of claim.quantities) {
    const existsInDoc = docQuantities.some((rq) => quantitiesMatch(cq, rq));
    if (!existsInDoc) {
      return {
        claim: claim.text,
        verdict: 'unsupported',
        score: round2(best ? best.claimCoverage : docCoverage),
        evidence: best && best.shared.length > 0 ? best.ref.text : null,
        reason: `Introduces unverified quantity "${cq.raw}" not found in the reference document.`
      };
    }
  }

  // 5. Support threshold check (single-sentence match OR multi-sentence synthesis).
  const bestCoverage = best ? best.claimCoverage : 0;
  const minRequiredShared = Math.min(2, claim.tokens.length);
  const singleSentenceSupported =
    best && bestCoverage >= config.supportThreshold && best.shared.length >= minRequiredShared;
  const multiSentenceSupported =
    best &&
    docCoverage >= config.multiSentenceSupportThreshold &&
    bestCoverage >= 0.35 &&
    docShared.length >= minRequiredShared;

  if (singleSentenceSupported || multiSentenceSupported) {
    return {
      claim: claim.text,
      verdict: 'supported',
      score: round2(Math.max(bestCoverage, docCoverage)),
      evidence: best.ref.text,
      reason: 'Grounded in matching policy statement.'
    };
  }

  // 6. Otherwise, the claim is on-domain but introduces unsupported assertions.
  const unmatched = claim.tokens.filter((t) => !docTokenSet.has(t));
  const detailSnippet =
    unmatched.length > 0
      ? ` (unverified terms: ${unmatched.slice(0, 5).map((t) => `"${t}"`).join(', ')})`
      : '';

  return {
    claim: claim.text,
    verdict: 'unsupported',
    score: round2(bestCoverage),
    evidence: best && best.shared.length > 0 ? best.ref.text : null,
    reason: `Adds details not supported by the reference document${detailSnippet}.`
  };
}

/**
 * Check an AI answer against a reference policy document.
 *
 * @param {string} reference - The source policy / reference document.
 * @param {string} answer - The AI assistant's answer to verify.
 * @param {Object} [options]
 * @param {string[]} [options.requiredFacts] - Required policy facts the answer must cover.
 * @param {boolean} [options.autoRequiredFacts=false] - Auto-extract required facts from reference.
 * @param {number} [options.supportThreshold=0.55] - Single-sentence coverage threshold for support.
 * @param {number} [options.multiSentenceSupportThreshold=0.70] - Whole-doc coverage threshold for synthesis.
 */
export function checkGrounding(reference, answer, options = {}) {
  const {
    requiredFacts = null,
    autoRequiredFacts = false,
    supportThreshold = 0.55,
    multiSentenceSupportThreshold = 0.7
  } = options;

  const refSentences = splitSentences(reference);
  const claimSentences = splitSentences(answer);

  const indexedRefs = refSentences.map(indexSentence);
  const indexedClaims = claimSentences.map(indexSentence);

  const docTokenSet = new Set(indexedRefs.flatMap((r) => r.tokens));
  const docQuantities = indexedRefs.flatMap((r) => r.quantities);

  const claims = indexedClaims.map((claim) =>
    evaluateClaim(claim, indexedRefs, docTokenSet, docQuantities, {
      supportThreshold,
      multiSentenceSupportThreshold
    })
  );

  const counts = {
    supported: 0,
    unsupported: 0,
    contradicts: 0,
    off_topic: 0
  };

  for (const item of claims) {
    counts[item.verdict] += 1;
  }

  let overallVerdict = 'empty';
  if (claims.length > 0) {
    if (counts.contradicts > 0) {
      overallVerdict = 'contradicts';
    } else if (counts.supported === claims.length) {
      overallVerdict = 'supported';
    } else if (counts.off_topic === claims.length) {
      overallVerdict = 'off_topic';
    } else if (counts.supported > 0) {
      overallVerdict = 'partial';
    } else {
      overallVerdict = 'unsupported';
    }
  }

  // Stretch: Required-fact omission checks
  const factsToCheck =
    Array.isArray(requiredFacts) && requiredFacts.length > 0
      ? requiredFacts
      : autoRequiredFacts
        ? extractRequiredFacts(reference)
        : [];

  let requiredFactResults = [];
  let missingRequiredFacts = [];
  let completeness = null;

  if (factsToCheck.length > 0) {
    const answerTokenSet = new Set(indexedClaims.flatMap((c) => c.tokens));
    const answerQuantities = indexedClaims.flatMap((c) => c.quantities);

    requiredFactResults = factsToCheck.map((fact) =>
      checkRequiredFact(fact, indexedClaims, answerTokenSet, answerQuantities)
    );
    missingRequiredFacts = requiredFactResults.filter((r) => !r.covered);
    completeness = missingRequiredFacts.length === 0 ? 'complete' : 'incomplete';
  }

  return {
    overallVerdict,
    completeness,
    counts,
    claims,
    requiredFacts: requiredFactResults,
    missingRequiredFacts
  };
}
