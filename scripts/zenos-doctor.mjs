#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();
const checks = [];

function record(name, ok, detail) {
  checks.push({ name, ok, detail });
  const icon = ok ? '[OK]' : '[FAIL]';
  console.log(`${icon} ${name}: ${detail}`);
}

const nodeMajor = Number(process.versions.node.split('.')[0]);
record('Node.js runtime', nodeMajor >= 20, `v${process.versions.node} (required >=20)`);

record('Root CLAUDE.md', fs.existsSync(path.join(ROOT, 'CLAUDE.md')), 'CLAUDE.md present');
record('CI workflow', fs.existsSync(path.join(ROOT, '.github/workflows/ci.yml')), '.github/workflows/ci.yml present');

// Verify no hardcoded legacy port 4000 in frontend/src or cli
const scanDirs = [path.join(ROOT, 'frontend/src'), path.join(ROOT, 'cli')];
const legacyHits = [];
function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name) || dir.endsWith(path.join('cli', 'bin'))) {
      const text = fs.readFileSync(full, 'utf8');
      if (/(127\.0\.0\.1|localhost):4000|ZENOS_PORT\s*\|\|\s*4000/.test(text)) {
        legacyHits.push(path.relative(ROOT, full));
      }
    }
  }
}
scanDirs.forEach(walk);
record('Port 20129 SSOT', legacyHits.length === 0, legacyHits.length === 0 ? '0 legacy :4000 refs' : `Found in: ${legacyHits.join(', ')}`);

// Check LOC gate
try {
  const out = execSync('node scripts/check-loc.mjs', { cwd: ROOT, encoding: 'utf8' }).trim();
  record('LOC Ceiling (<200)', true, out);
} catch (err) {
  record('LOC Ceiling (<200)', false, (err.stderr || err.message).trim());
}

// Check duplicate AgentKit guard
try {
  const out = execSync('bash scripts/ci/check-no-duplicate-agentkit.sh', { cwd: ROOT, encoding: 'utf8' }).trim();
  record('Thin AgentKit (.claude/)', true, out);
} catch (err) {
  record('Thin AgentKit (.claude/)', false, (err.stdout || err.stderr || err.message).trim().split('\n')[0]);
}

const failures = checks.filter((c) => !c.ok);
if (failures.length > 0) {
  console.error(`\nzenos-doctor: ${failures.length} check(s) failed.`);
  process.exit(1);
}
console.log(`\nzenos-doctor: all ${checks.length} checks passed.`);
