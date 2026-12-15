'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const { execFileSync } = require('node:child_process');

const workspaceFs = require('../src/workspace-fs');
const { createRefactorRouter } = require('../src/workflow/routes-refactor');
const { createWorktreeRouter } = require('../src/workflow/routes-worktree');
const { WorktreeJail } = require('../src/workflow/worktree-jail');
const { PrStager } = require('../src/workflow/pr-stager');
const { ApprovalGate } = require('../src/approval-gate');

function postJson(app, urlPath, body) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, () => {
      const payload = JSON.stringify(body);
      const req = http.request({
        hostname: '127.0.0.1',
        port: server.address().port,
        path: urlPath,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
      }, (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => {
          server.close();
          try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
          catch { resolve({ status: res.statusCode, body: data }); }
        });
      });
      req.on('error', (err) => { server.close(); reject(err); });
      req.write(payload);
      req.end();
    });
  });
}

test('workspace-fs blocks traversal, symlink escape, and protected zone writes', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zenos-wfs-')));
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zenos-out-')));
  try {
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret', 'utf8');
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'escape-link'));

    assert.throws(() => workspaceFs.readFileSync(path.join(root, '..', path.basename(outside), 'secret.txt'), 'utf8', { roots: [root] }), /outside allowed/);
    assert.throws(() => workspaceFs.readFileSync(path.join(root, 'escape-link'), 'utf8', { roots: [root] }), /outside allowed/);
    assert.throws(() => workspaceFs.writeFileSync(path.join(root, '.env'), 'KEY=1', 'utf8', { roots: [root] }), /protected file/);
    assert.throws(() => workspaceFs.writeFileSync(path.join(root, '.git', 'config'), 'x', 'utf8', { roots: [root] }), /protected zone/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('routes-refactor enforces workspace confinement and command guard', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zenos-ref-')));
  const app = express();
  app.use(express.json());
  app.use('/refactor', createRefactorRouter({ workspaceRoot: root }));
  try {
    const r1 = await postJson(app, '/refactor/analyze', { path: '/etc' });
    assert.strictEqual(r1.status, 403);

    const r2 = await postJson(app, '/refactor/plan', { filePath: '/etc/hosts' });
    assert.strictEqual(r2.status, 403);

    const safeFile = path.join(root, 'demo.js');
    fs.writeFileSync(safeFile, 'function a() {}\nfunction b() {}\n', 'utf8');
    const r3 = await postJson(app, '/refactor/apply', {
      plan: { targetFile: safeFile, newFiles: [], barrelFacade: { relativePath: safeFile, content: '' } },
      testCommand: 'rm -rf /tmp/evil'
    });
    assert.strictEqual(r3.status, 403);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('WorktreeJail rejects traversal IDs and PrStager blocks unapproved promote', async () => {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zenos-wt-sec-')));
  try {
    execFileSync('git', ['init', '-b', 'main'], { cwd: repo });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo });
    execFileSync('git', ['config', 'user.email', 'test@zenos.local'], { cwd: repo });
    fs.writeFileSync(path.join(repo, 'a.js'), 'module.exports = 1;\n', 'utf8');
    execFileSync('git', ['add', '.'], { cwd: repo });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: repo });

    const jail = new WorktreeJail({ workspaceRoot: repo });
    assert.throws(() => jail.removeWorktree('../outside'), /path traversal rejected/);

    const gate = new ApprovalGate();
    const stager = new PrStager({ workspaceRoot: repo, approvalGate: gate });
    const wt = jail.createWorktree({ id: 'sec-wt' });

    const app = express();
    app.use(express.json());
    app.use('/wt', createWorktreeRouter({ workspaceRoot: repo, worktreeJail: jail, prStager: stager, approvalGate: gate }));

    // Promote without staging -> 403
    const p1 = await postJson(app, '/wt/promote', { worktreePath: wt.path, baseBranch: 'main' });
    assert.strictEqual(p1.status, 403);

    // Stage with approved consensus, still missing human approval -> 403
    stager.stagePr({ worktreePath: wt.path, branch: wt.branch, baseBranch: 'main' });
    const p2 = await postJson(app, '/wt/promote', { worktreePath: wt.path, baseBranch: 'main' });
    assert.strictEqual(p2.status, 403);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});
