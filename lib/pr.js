'use strict';

// The open pull request of a branch, from the GitHub CLI (gh). gh works with
// github.com and with each GitHub Enterprise host it is logged in to.

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

// A VSCode window that the bar app opens gets the app's short PATH, with no
// Homebrew folders.
const EXTRA_DIRS = ['/opt/homebrew/bin', '/usr/local/bin'];
const TIMEOUT_MS = 20000;

// The path of the gh program, or null when it is not installed. Only full
// paths, so a gh in the current folder never runs.
function findGh(searchPath = process.env.PATH, extraDirs = EXTRA_DIRS) {
  const dirs = String(searchPath || '').split(path.delimiter).concat(extraDirs);
  for (const dir of dirs) {
    if (!path.isAbsolute(dir)) continue;
    const file = path.join(dir, 'gh');
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {
      // Not in this folder.
    }
  }
  return null;
}

// The bar's "Show pull request" setting, from its settings file. On when
// the bar has not written it.
function isEnabled(barSettings) {
  return !(barSettings && barSettings.pullRequests === false);
}

// { number, url } from the JSON of `gh pr view --json number,url,state`.
// Null for a closed or merged pull request, and for a link that is not a
// web page.
function parsePr(text) {
  let pr;
  try {
    pr = JSON.parse(text);
  } catch {
    return null;
  }
  if (!pr || pr.state !== 'OPEN') return null;
  if (!Number.isInteger(pr.number) || pr.number <= 0) return null;
  if (typeof pr.url !== 'string' || !/^https?:\/\//i.test(pr.url)) return null;
  return { number: pr.number, url: pr.url };
}

// The open pull request of the branch checked out in folder, or null. gh
// looks on the repository's GitHub remote, and on a fork when the branch
// is pushed there. Rejects when gh cannot look: not logged in, no GitHub
// remote, or no network.
function findOpenPr(gh, folder) {
  return new Promise((resolve, reject) => {
    execFile(
      gh,
      ['pr', 'view', '--json', 'number,url,state'],
      {
        cwd: folder,
        timeout: TIMEOUT_MS,
        env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' },
      },
      (err, stdout, stderr) => {
        if (!err) return resolve(parsePr(stdout));
        if (/no pull requests found/i.test(String(stderr))) return resolve(null);
        reject(new Error(String(stderr).trim() || err.message));
      },
    );
  });
}

module.exports = { findGh, isEnabled, parsePr, findOpenPr };
