'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { findGh, isEnabled, parsePr, findOpenPr } = require('../lib/pr');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vwm-pr-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A fake gh: a shell script. It saves its folder and arguments to call.txt.
function fakeGh(dir, body) {
  const file = path.join(dir, 'gh');
  const script = `#!/bin/sh\nprintf '%s\\n' "$(pwd -P)" "$*" "$GH_PROMPT_DISABLED" > "${dir}/call.txt"\n${body}\n`;
  fs.writeFileSync(file, script, { mode: 0o755 });
  return file;
}

const OPEN = { number: 42, state: 'OPEN', url: 'https://github.example.com/o/r/pull/42' };

test('findGh: the first folder on the path that has gh', (t) => {
  const a = tempDir(t);
  const b = tempDir(t);
  const gh = fakeGh(b, '');
  assert.equal(findGh([a, b].join(path.delimiter), []), gh);
});

test('findGh: the extra folders when the path has no gh', (t) => {
  const dir = tempDir(t);
  const gh = fakeGh(dir, '');
  assert.equal(findGh('/nowhere', [dir]), gh);
});

test('findGh: skips a gh that cannot run, and relative folders', (t) => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, 'gh'), '', { mode: 0o644 });
  assert.equal(findGh(dir, []), null);
  assert.equal(findGh(`.${path.delimiter}`, []), null);
  assert.equal(findGh('', []), null);
});

test('isEnabled: off only when the bar says so', () => {
  assert.equal(isEnabled({ pullRequests: false }), false);
  assert.equal(isEnabled({ pullRequests: true }), true);
  assert.equal(isEnabled({}), true);
  assert.equal(isEnabled(null), true);
});

test('parsePr: an open pull request', () => {
  assert.deepEqual(parsePr(JSON.stringify(OPEN)), { number: 42, url: OPEN.url });
});

test('parsePr: closed, merged and bad values give null', () => {
  for (const state of ['CLOSED', 'MERGED']) assert.equal(parsePr(JSON.stringify({ ...OPEN, state })), null);
  assert.equal(parsePr(JSON.stringify({ ...OPEN, url: 'javascript:alert(1)' })), null);
  assert.equal(parsePr(JSON.stringify({ ...OPEN, number: '42' })), null);
  assert.equal(parsePr(JSON.stringify({ ...OPEN, number: 0 })), null);
  assert.equal(parsePr('not json'), null);
  assert.equal(parsePr('null'), null);
});

test('findOpenPr: runs gh pr view in the folder, with prompts off', async (t) => {
  const dir = tempDir(t);
  const repo = tempDir(t);
  const gh = fakeGh(dir, `echo '${JSON.stringify(OPEN)}'`);
  assert.deepEqual(await findOpenPr(gh, repo), { number: 42, url: OPEN.url });
  const [cwd, args, noPrompt] = fs.readFileSync(path.join(dir, 'call.txt'), 'utf8').split('\n');
  assert.equal(cwd, fs.realpathSync(repo));
  assert.equal(args, 'pr view --json number,url,state');
  assert.equal(noPrompt, '1');
});

test('findOpenPr: no pull request for the branch gives null', async (t) => {
  const dir = tempDir(t);
  const gh = fakeGh(dir, `echo 'no pull requests found for branch "main"' >&2; exit 1`);
  assert.equal(await findOpenPr(gh, dir), null);
});

test('findOpenPr: a merged pull request gives null', async (t) => {
  const dir = tempDir(t);
  const gh = fakeGh(dir, `echo '${JSON.stringify({ ...OPEN, state: 'MERGED' })}'`);
  assert.equal(await findOpenPr(gh, dir), null);
});

test('findOpenPr: other gh errors reject with its message', async (t) => {
  const dir = tempDir(t);
  const gh = fakeGh(dir, `echo 'To get started with GitHub CLI, please run:  gh auth login' >&2; exit 4`);
  await assert.rejects(findOpenPr(gh, dir), /gh auth login/);
});
