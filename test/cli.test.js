import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CLI_PATH = path.resolve('src/cli.js');

function runNodeCli(args) {
  return execFileSync(process.execPath, [CLI_PATH, ...args], {
    encoding: 'utf8'
  });
}

describe('CLI interface', () => {
  it('runs --demo and outputs all handcrafted cases', () => {
    const output = runNodeCli(['--demo']);
    assert.match(output, /1\. Supported \(Core\)/);
    assert.match(output, /2\. Unsupported \/ Hallucinated \(Core\)/);
    assert.match(output, /3\. In Between \/ Partial \(Core\)/);
    assert.match(output, /4\. Contradicts Policy \(Stretch\)/);
    assert.match(output, /5\. Off Topic \(Stretch\)/);
    assert.match(output, /6\. Supported Claims, Missing Required Facts \(Stretch\)/);
  });

  it('supports --demo --json with valid structured output', () => {
    const raw = runNodeCli(['--demo', '--json']);
    const parsed = JSON.parse(raw);

    assert.equal(Array.isArray(parsed), true);
    assert.equal(parsed.length, 6);
    assert.equal(parsed[0].result.overallVerdict, 'supported');
    assert.equal(parsed[3].result.overallVerdict, 'contradicts');
    assert.equal(parsed[4].result.overallVerdict, 'off_topic');
  });

  it('checks inline --ref, --answer, and --required flags in JSON mode', () => {
    const raw = runNodeCli([
      '--ref',
      'Returns are accepted within 30 days with a receipt.',
      '--answer',
      'Returns are accepted within 30 days.',
      '--required',
      'with a receipt',
      '--json'
    ]);
    const parsed = JSON.parse(raw);

    assert.equal(parsed.overallVerdict, 'supported');
    assert.equal(parsed.completeness, 'incomplete');
    assert.equal(parsed.missingRequiredFacts.length, 1);
  });

  it('reads reference and answer from files when file paths are passed', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grounded-or-not-'));
    try {
      const refPath = path.join(tmpDir, 'policy.txt');
      const ansPath = path.join(tmpDir, 'answer.txt');
      fs.writeFileSync(refPath, 'All standard orders ship within 2 business days.', 'utf8');
      fs.writeFileSync(ansPath, 'All standard orders ship within 10 business days.', 'utf8');

      const raw = runNodeCli(['--ref', refPath, '--answer', ansPath, '--json']);
      const parsed = JSON.parse(raw);
      assert.equal(parsed.overallVerdict, 'contradicts');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exits non-zero when required flags are omitted', () => {
    assert.throws(
      () =>
        execFileSync(process.execPath, [CLI_PATH], {
          encoding: 'utf8',
          stdio: 'pipe'
        }),
      (err) => err.status === 1
    );
  });
});
