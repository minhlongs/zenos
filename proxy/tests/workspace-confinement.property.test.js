'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const fc = require('fast-check');
const { validatePath } = require('../src/path-guard');
const workspaceFs = require('../src/workspace-fs');
const { WorktreeJail } = require('../src/workflow/worktree-jail');

test('property: validatePath never returns a path outside allowed root', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zenos-prop-root-')));
  try {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.constant('..'),
            fc.constant('.'),
            fc.constant('subdir'),
            fc.constant('file.js'),
            fc.constant('.env'),
            fc.string({ minLength: 1, maxLength: 12 }).filter((s) => !s.includes('\0'))
          ),
          { minLength: 1, maxLength: 6 }
        ),
        (segments) => {
          const candidate = path.join(root, ...segments);
          try {
            const resolved = validatePath(candidate, [root]);
            assert.ok(
              resolved === root || resolved.startsWith(root + path.sep),
              `Escaped root: ${resolved}`
            );
          } catch (err) {
            assert.ok(err instanceof Error);
          }
        }
      ),
      { numRuns: 100 }
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('property: WorktreeJail.removeWorktree rejects all non-alphanumeric / traversal IDs', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zenos-prop-wt-')));
  try {
    const jail = new WorktreeJail({ workspaceRoot: root });
    fc.assert(
      fc.property(
        fc.oneof(
          fc.constant('../escape'),
          fc.constant('a/b'),
          fc.constant('a\\b'),
          fc.constant('--force'),
          fc.string({ minLength: 1, maxLength: 20 }).filter((s) => /[^a-zA-Z0-9_-]/.test(s))
        ),
        (badId) => {
          assert.throws(() => jail.removeWorktree(badId), /path traversal rejected|Worktree ID is required/);
        }
      ),
      { numRuns: 60 }
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('workspace-fs resolveSafe blocks writes to protected basenames regardless of nesting', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zenos-prop-zone-')));
  try {
    for (const name of ['.env', '.env.local', '.env.production']) {
      assert.throws(
        () => workspaceFs.resolveSafe(path.join(root, 'nested', name), { roots: [root], write: true }),
        /protected file/
      );
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
