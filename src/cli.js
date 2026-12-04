#!/usr/bin/env node

/**
 * CLI for the Grounded-or-Not deterministic policy grounding checker.
 *
 * Usage:
 *   node src/cli.js --demo
 *   node src/cli.js --ref <path-or-text> --answer <path-or-text> [--required "fact"] [--auto-required] [--json]
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkGrounding } from './index.js';
import { EXAMPLE_CASES } from '../examples/cases.js';

const VERDICT_BADGE = {
  supported: '[SUPPORTED]',
  unsupported: '[UNSUPPORTED]',
  contradicts: '[CONTRADICTS]',
  off_topic: '[OFF_TOPIC]',
  partial: '[PARTIAL]',
  empty: '[EMPTY]'
};

/**
 * Load string as a file if it resolves to an existing file; otherwise treat as raw text.
 * @param {string} value
 * @returns {string}
 */
function readFileOrText(value) {
  try {
    const resolved = path.resolve(value);
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      return fs.readFileSync(resolved, 'utf8');
    }
  } catch {
    // Fall through and treat input as inline text.
  }
  return value;
}

/**
 * Parse command-line arguments without external dependencies.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const args = {
    demo: false,
    json: false,
    help: false,
    autoRequired: false,
    ref: null,
    answer: null,
    requiredFacts: []
  };

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];

    if (flag === '--help' || flag === '-h') {
      args.help = true;
    } else if (flag === '--demo') {
      args.demo = true;
    } else if (flag === '--json') {
      args.json = true;
    } else if (flag === '--auto-required') {
      args.autoRequired = true;
    } else if (flag === '--ref' || flag === '--ref-file' || flag === '-r') {
      args.ref = argv[++i] ?? null;
    } else if (flag === '--answer' || flag === '--answer-file' || flag === '-a') {
      args.answer = argv[++i] ?? null;
    } else if (flag === '--required' || flag === '-q') {
      const value = argv[++i];
      if (value) {
        args.requiredFacts.push(value);
      }
    } else {
      throw new Error(`Unknown argument: ${flag}`);
    }
  }

  return args;
}

/**
 * Format a single checkGrounding result for human-readable terminal output.
 * @param {ReturnType<typeof checkGrounding>} result
 * @param {{ title?: string, description?: string }} [meta]
 * @returns {string}
 */
export function formatReport(result, meta = {}) {
  const lines = [];

  if (meta.title) {
    lines.push('='.repeat(72));
    lines.push(meta.title);
    if (meta.description) {
      lines.push(meta.description);
    }
    lines.push('-'.repeat(72));
  }

  const badge = VERDICT_BADGE[result.overallVerdict] || `[${result.overallVerdict.toUpperCase()}]`;
  const completenessNote = result.completeness ? ` | Completeness: ${result.completeness.toUpperCase()}` : '';
  lines.push(`Overall Verdict: ${badge}${completenessNote}`);
  lines.push(
    `Counts: supported=${result.counts.supported}, unsupported=${result.counts.unsupported}, ` +
      `contradicts=${result.counts.contradicts}, off_topic=${result.counts.off_topic}`
  );

  lines.push('');
  lines.push('Claims:');
  if (result.claims.length === 0) {
    lines.push('  (no claims found in answer)');
  } else {
    result.claims.forEach((item, idx) => {
      const claimBadge = VERDICT_BADGE[item.verdict] || `[${item.verdict}]`;
      lines.push(`  ${idx + 1}. ${claimBadge} "${item.claim}"`);
      lines.push(`     Reason:   ${item.reason}`);
      if (item.evidence) {
        lines.push(`     Evidence: "${item.evidence}"`);
      }
    });
  }

  if (result.requiredFacts.length > 0) {
    lines.push('');
    lines.push('Required Facts Check:');
    for (const req of result.requiredFacts) {
      const mark = req.covered ? '[COVERED]' : '[MISSING]';
      lines.push(`  - ${mark} ${req.fact} — ${req.reason}`);
    }
  }

  return lines.join('\n');
}

function usageText() {
  return [
    'Grounded or Not — Deterministic Policy Grounding Checker',
    '',
    'Usage:',
    '  npm test                                  Run automated test suite',
    '  npm run demo                              Run all handcrafted example cases',
    '  node src/cli.js --demo [--json]           Run demo cases (human or JSON output)',
    '  node src/cli.js --ref <file|text> --answer <file|text> [options]',
    '',
    'Options:',
    '  -r, --ref <file|text>       Reference policy file path or inline text',
    '  -a, --answer <file|text>    AI answer file path or inline text',
    '  -q, --required <fact>       Required fact that must appear (repeatable)',
    '      --auto-required         Auto-extract policy obligations as required facts',
    '      --json                  Emit structured JSON output',
    '      --demo                  Run built-in example cases',
    '  -h, --help                  Show this help message'
  ].join('\n');
}

/**
 * Execute CLI and return exit code.
 * @param {string[]} argv
 */
export function runCli(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(`Error: ${err.message}\n`);
    console.error(usageText());
    return 1;
  }

  if (args.help) {
    console.log(usageText());
    return 0;
  }

  if (args.demo) {
    const reports = EXAMPLE_CASES.map((example) => {
      const result = checkGrounding(example.reference, example.answer, {
        requiredFacts: example.requiredFacts
      });
      return {
        id: example.id,
        title: example.title,
        description: example.description,
        result
      };
    });

    if (args.json) {
      console.log(JSON.stringify(reports, null, 2));
    } else {
      console.log(
        reports
          .map((entry) => formatReport(entry.result, { title: entry.title, description: entry.description }))
          .join('\n\n')
      );
    }
    return 0;
  }

  if (!args.ref || !args.answer) {
    console.error('Error: Both --ref and --answer are required (or pass --demo).\n');
    console.error(usageText());
    return 1;
  }

  const reference = readFileOrText(args.ref);
  const answer = readFileOrText(args.answer);
  const result = checkGrounding(reference, answer, {
    requiredFacts: args.requiredFacts.length > 0 ? args.requiredFacts : null,
    autoRequiredFacts: args.autoRequired
  });

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatReport(result));
  }

  return 0;
}

// Run when invoked directly from Node CLI.
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = runCli(process.argv.slice(2));
}
