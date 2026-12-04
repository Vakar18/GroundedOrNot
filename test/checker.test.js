import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  checkGrounding,
  extractQuantities,
  extractRequiredFacts,
  splitSentences
} from '../src/index.js';
import { EXAMPLE_CASES, SAMPLE_POLICY } from '../examples/cases.js';

describe('splitSentences', () => {
  it('splits sentences while preserving decimals and abbreviations', () => {
    const text =
      'Returns cost $19.99 unless damaged (e.g. cracked screen). Refunds take 5-7 business days! Any questions?';
    const result = splitSentences(text);

    assert.deepEqual(result, [
      'Returns cost $19.99 unless damaged (e.g. cracked screen).',
      'Refunds take 5-7 business days!',
      'Any questions?'
    ]);
  });

  it('splits bulleted markdown lists into clean sentences', () => {
    const text = '- First policy rule.\n- Second policy rule.\n1. Third numbered rule.';
    assert.deepEqual(splitSentences(text), [
      'First policy rule.',
      'Second policy rule.',
      'Third numbered rule.'
    ]);
  });
});

describe('extractQuantities', () => {
  it('parses currency, percentages, duration ranges, and spelled-out numbers', () => {
    const text =
      'A 15% restocking fee ($25 max) applies after thirty days; refunds clear in 5-7 business days.';
    const quantities = extractQuantities(text);

    assert.equal(quantities.length, 4);
    assert.deepEqual(
      quantities.map((q) => ({ kind: q.kind, unit: q.unit, min: q.min, max: q.max })),
      [
        { kind: 'currency', unit: 'usd', min: 25, max: 25 },
        { kind: 'percent', unit: '%', min: 15, max: 15 },
        { kind: 'duration', unit: 'day', min: 30, max: 30 },
        { kind: 'duration', unit: 'day', min: 5, max: 7 }
      ]
    );
  });
});

describe('handcrafted example cases (core + stretches)', () => {
  for (const example of EXAMPLE_CASES) {
    it(`${example.title}`, () => {
      const result = checkGrounding(example.reference, example.answer, {
        requiredFacts: example.requiredFacts
      });

      assert.equal(
        result.overallVerdict,
        example.expectedOverall,
        `Expected overall verdict "${example.expectedOverall}" for case "${example.id}", got "${result.overallVerdict}"`
      );

      assert.deepEqual(
        result.claims.map((c) => c.verdict),
        example.expectedClaimVerdicts,
        `Per-claim verdicts mismatch for case "${example.id}"`
      );

      if (example.expectedCompleteness) {
        assert.equal(result.completeness, example.expectedCompleteness);
      }
    });
  }
});

describe('grounding edge cases and contradiction detection', () => {
  it('accepts a number inside a policy range and flags numbers outside the range', () => {
    const inRange = checkGrounding(
      SAMPLE_POLICY,
      'Approved refunds are issued to the original payment method within 6 business days after we receive the return.'
    );
    assert.equal(inRange.claims[0].verdict, 'supported');

    const outOfRange = checkGrounding(
      SAMPLE_POLICY,
      'Approved refunds are issued to the original payment method within 14 business days after we receive the return.'
    );
    assert.equal(outOfRange.claims[0].verdict, 'contradicts');
    assert.match(outOfRange.claims[0].reason, /Numeric conflict/);
  });

  it('respects conditional exceptions without raising a false polarity contradiction', () => {
    const result = checkGrounding(
      SAMPLE_POLICY,
      'You do not pay return shipping costs if the item arrived damaged.'
    );
    assert.equal(result.claims[0].verdict, 'supported');
  });

  it('flags direct negation reversal on non-exchangeable items', () => {
    const result = checkGrounding(
      SAMPLE_POLICY,
      'Final-sale items and opened digital software can be exchanged.'
    );
    assert.equal(result.overallVerdict, 'contradicts');
    assert.equal(result.claims[0].verdict, 'contradicts');
  });

  it('flags a required fact as missing when the answer contradicts it', () => {
    const result = checkGrounding(
      SAMPLE_POLICY,
      'Final-sale items are refundable for store credit.',
      { requiredFacts: ['Final-sale items are non-refundable'] }
    );
    assert.equal(result.completeness, 'incomplete');
    assert.equal(result.missingRequiredFacts.length, 1);
    assert.match(result.missingRequiredFacts[0].reason, /contradicts/i);
  });

  it('supports auto-extracting obligation sentences as required facts', () => {
    const extracted = extractRequiredFacts(SAMPLE_POLICY);
    assert.ok(extracted.length >= 4);

    const result = checkGrounding(
      SAMPLE_POLICY,
      'Customers may return eligible items within 30 days of delivery for a full refund.',
      { autoRequiredFacts: true }
    );
    assert.equal(result.overallVerdict, 'supported');
    assert.equal(result.completeness, 'incomplete');
    assert.ok(result.missingRequiredFacts.length > 0);
  });

  it('handles empty answers cleanly', () => {
    const result = checkGrounding(SAMPLE_POLICY, '   ', {
      requiredFacts: ['within 30 days of delivery']
    });
    assert.equal(result.overallVerdict, 'empty');
    assert.equal(result.claims.length, 0);
    assert.equal(result.completeness, 'incomplete');
    assert.equal(result.missingRequiredFacts.length, 1);
  });
});

describe('known deterministic limitations (documented failure modes)', () => {
  it('misses pure synonym paraphrases that share almost no surface tokens', () => {
    // Semantically grounded ("invoice" ~= "receipt", "mailing back" ~= "return"),
    // but lexical matching cannot equate synonyms without embeddings or an NLI model.
    const ref = 'Buyers must include the original invoice with returned merchandise.';
    const answer = 'Keep your receipt when mailing the parcel back.';
    const result = checkGrounding(ref, answer);

    assert.notEqual(result.claims[0].verdict, 'supported');
  });

  it('does not perform unit conversion arithmetic (e.g., 4 weeks vs 28 days)', () => {
    const ref = 'Subscriptions may be canceled within 4 weeks of signup.';
    const answer = 'Subscriptions may be canceled within 28 days of signup.';
    const result = checkGrounding(ref, answer);

    assert.equal(result.claims[0].verdict, 'unsupported');
  });
});
