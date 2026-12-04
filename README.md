# Grounded or Not

A small, zero-dependency, deterministic grounding checker for support AI answers.

Given a **reference policy document** and an **AI assistant answer**, it splits the answer into individual claims, returns a verdict and supporting evidence for each claim, and optionally flags required policy facts the answer left out.

Built with Node.js (ESM, Node 20+, zero external packages, no API keys required).

---

## Quick Start

Run the full automated test suite (22 tests across unit, handcrafted cases, edge cases, failure modes, and CLI):

```bash
npm test
```

Run all 6 handcrafted example cases through the CLI:

```bash
npm run demo
```

Check any custom reference document and AI answer (accepts file paths or inline strings):

```bash
node src/cli.js \
  --ref "Customers may return items within 30 days with proof of purchase." \
  --answer "You can return items within 30 days. We also include a \$20 voucher." \
  --required "proof of purchase"
```

Useful flags:

- `--json` for machine-readable output
- `--auto-required` to automatically extract policy obligation sentences (`must`, `unless`, `non-refundable`, `fee`, etc.) as required facts

---

## How It Works

The codebase is intentionally small and modular so every decision is easy to trace.

| File | Responsibility |
| --- | --- |
| `src/text.js` | Normalizes punctuation, splits text into sentence/bullet claims (preserving decimals like `$19.99` and abbreviations like `e.g.`), removes stopwords, and applies a lightweight stemmer that preserves negative prefixes (`non-`, `un-`, `in-`). |
| `src/signals.js` | Extracts typed quantities (`currency`, `percent`, `duration`, including ranges like `5-7 business days` and spelled-out numbers like `thirty days`) and detects polarity conflicts (antonym pairs such as `refundable`/`nonrefundable`, `free` vs. fee/cost, and negation flips). |
| `src/checker.js` | Matches each claim against reference sentences, assigns per-claim and overall verdicts, attaches evidence quotes and human-readable reasons, and checks required policy facts for omissions or contradictions. |
| `src/cli.js` | Zero-dependency CLI supporting `--demo`, `--ref`, `--answer`, `--required`, `--auto-required`, and `--json`. |
| `examples/cases.js` | Six handcrafted support-policy test cases covering every core and stretch scenario. |
| `test/*.test.js` | Automated tests using Node's built-in `node:test` runner. |

### Claim Verdicts

Each sentence/claim in the AI answer receives one of four verdicts:

1. **`supported`**: Aligns with one or more policy sentences above the coverage threshold, with no quantity or polarity conflicts.
2. **`contradicts`**: Matches a policy topic but conflicts on a number/range (e.g., `60 days` vs. `30 days`), an antonym (`refundable` vs. `nonrefundable`), a cost rule (`free` vs. `responsible for return shipping costs`), or a negation flip (`can be exchanged` vs. `cannot be exchanged`).
3. **`unsupported`**: On-domain, but introduces unverified quantities (e.g., a `$20 loyalty credit`) or policy details absent from the reference document.
4. **`off_topic`**: Has no meaningful overlap with the reference document.

### Overall Answer Verdicts and Completeness

**Overall verdict**, evaluated in this order:

1. `contradicts`: any claim contradicts the policy
2. `supported`: all claims are supported
3. `off_topic`: all claims are off-topic
4. `partial`: a mix of supported and unsupported/off-topic claims
5. `unsupported`: no supported claims

**Completeness (stretch):** When `requiredFacts` (or `autoRequiredFacts: true`) is provided, the checker verifies that each required fact is covered and not contradicted, reporting `complete` or `incomplete` alongside `missingRequiredFacts`.

---

## Included Example Cases

All 6 cases live in [`examples/cases.js`](examples/cases.js) and are verified by both `npm run demo` and `npm test`.

| # | Case | Category | Expected Overall | Completeness | What It Tests |
| --- | --- | --- | --- | --- | --- |
| 1 | Supported | Core | `supported` | `complete` | All claims accurately reflect the return policy and required conditions. |
| 2 | Unsupported | Core | `unsupported` | n/a | Hallucinated `$20` loyalty credit, supervisor voucher, and overnight replacement. |
| 3 | Partial (in between) | Core | `partial` | `incomplete` | Two grounded claims followed by a fabricated `$15` VIP voucher, plus omitted shipping costs. |
| 4 | Contradicts | Stretch | `contradicts` | n/a | Flips `30 days` to `60 days`, `non-refundable` to `refundable`, and customer-paid shipping to `always free`. |
| 5 | Off topic | Stretch | `off_topic` | n/a | Unrelated Wi-Fi router and OS update troubleshooting instructions. |
| 6 | Missing required facts | Stretch | `supported` | `incomplete` | Every written claim is true, but 3 key return conditions were left out. |

---

## Programmatic Usage

```js
import { checkGrounding } from './src/index.js';

const result = checkGrounding(referencePolicy, aiAnswer, {
  requiredFacts: ['within 30 days of delivery', 'proof of purchase']
});

console.log(result.overallVerdict);       // 'supported' | 'partial' | 'unsupported' | 'contradicts' | 'off_topic'
console.log(result.completeness);         // 'complete' | 'incomplete' | null
console.log(result.claims);               // Per-claim { claim, verdict, score, evidence, reason }
console.log(result.missingRequiredFacts); // Omitted or contradicted required facts
```

---

## Where This Checker Gets It Wrong

Because the checker relies on deterministic lexical overlap, typed quantity extraction, and surface polarity rules (no embeddings or semantic parser), it has clear failure modes. Some of them are explicitly documented in `test/checker.test.js`.

1. **Synonym / heavy paraphrase blindness.** If the policy says *"Buyers must include the original invoice"* and the answer says *"Keep your receipt when mailing the parcel back"*, surface token overlap is near zero and the checker falsely flags a grounded claim as `unsupported` or `off_topic`.
2. **Unit conversion and arithmetic.** It matches numeric ranges (`6 business days` inside `5-7 business days`), but does not convert units (`4 weeks` vs. `28 days`) or evaluate inequalities (`$35` satisfying `orders under $50`).
3. **Cross-sentence pronoun coreference.** Splitting answers sentence by sentence breaks references like *"They cannot be exchanged either"*, where *"They"* refers to *"Final-sale items"* in the prior sentence.
4. **Compound sentences mixing true and false clauses.** Splitting only on sentence boundaries and semicolons means a sentence like *"Returns are allowed within 30 days, and we also throw in a free mug"* is scored as a single claim rather than decomposed into atomic propositions.
5. **Complex nested negation and conditionals.** Simple exception guards handle straightforward `unless`/`except` rules, but double negatives or multi-clause scope reversals can still confuse surface polarity matching.

---

## One Thing I'd Change

If I were evolving this for a real support team, I would **upgrade the matching core to a two-stage hybrid pipeline**:

- **Stage 1: keep the deterministic layer** for fast, transparent, zero-cost checks on numbers, currencies, durations, percentages, and mandatory policy slot coverage.
- **Stage 2: add a lightweight local NLI (Natural Language Inference) cross-encoder** (e.g., `DeBERTa-v3-small` fine-tuned on MNLI, running locally via ONNX Runtime, so still no paid API calls), paired with atomic claim decomposition and pronoun resolution. Scoring `(reference_sentence, atomic_claim)` as `entailment` / `contradiction` / `neutral` directly fixes paraphrase blindness, nested negation scope, and compound claims, while the deterministic numeric guards remain as an auditable safety net.
