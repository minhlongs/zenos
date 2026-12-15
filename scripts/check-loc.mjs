#!/usr/bin/env node
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { scanDirectory } = require('../proxy/src/workflow/loc-guard.js');

const ROOT = process.cwd();
const TARGETS = [
  { dir: path.join(ROOT, 'proxy', 'src'), maxLines: 200 },
  { dir: path.join(ROOT, 'frontend', 'src'), maxLines: 200 }
];

let failed = false;
let totalFiles = 0;

for (const { dir, maxLines } of TARGETS) {
  const result = scanDirectory(dir, maxLines);
  totalFiles += result.results.length;
  if (!result.valid) {
    failed = true;
    for (const v of result.violations) {
      const rel = path.relative(ROOT, v.filePath);
      console.error(`LOC violation: ${rel} has ${v.lines} lines (limit < ${maxLines})`);
    }
  }
}

if (failed) {
  process.exit(1);
}

console.log(`LOC check passed: ${totalFiles} files strictly under 200 LOC.`);
