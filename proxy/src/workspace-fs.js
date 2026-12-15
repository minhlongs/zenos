'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { validatePath } = require('./path-guard');

const IS_CASE_INSENSITIVE = process.platform === 'darwin' || process.platform === 'win32';
const PROTECTED_WRITE_DIRS = [
  `${path.sep}.git`,
  `${path.sep}.claude${path.sep}hooks`
];
const ENV_FILE_PATTERN = /^\.env(\..+)?$/i;

function getDefaultRoots() {
  const roots = [process.cwd(), os.tmpdir()];
  return [...new Set(roots.map((r) => (fs.existsSync(r) ? fs.realpathSync(r) : path.resolve(r))))];
}

function assertWritableZone(resolvedPath, allowProtected = false) {
  if (allowProtected) return;
  const base = path.basename(resolvedPath);
  if (ENV_FILE_PATTERN.test(base)) {
    throw new Error(`Write denied to protected file: ${base}`);
  }
  const normalized = IS_CASE_INSENSITIVE ? resolvedPath.toLowerCase() : resolvedPath;
  for (const dir of PROTECTED_WRITE_DIRS) {
    const cmp = IS_CASE_INSENSITIVE ? dir.toLowerCase() : dir;
    if (normalized.endsWith(cmp) || normalized.includes(`${cmp}${path.sep}`)) {
      throw new Error(`Write denied to protected zone: ${resolvedPath}`);
    }
  }
}

function resolveSafe(targetPath, opts = {}) {
  const roots = opts.roots && opts.roots.length > 0 ? opts.roots : getDefaultRoots();
  const safe = validatePath(targetPath, roots);
  if (opts.write) assertWritableZone(safe, Boolean(opts.allowProtected));
  return safe;
}

function existsSync(targetPath, opts = {}) {
  try {
    const safe = resolveSafe(targetPath, opts);
    return fs.existsSync(safe);
  } catch {
    return false;
  }
}

function realpathSync(targetPath, opts = {}) {
  const safe = resolveSafe(targetPath, opts);
  return fs.realpathSync(safe);
}

function statSync(targetPath, opts = {}) {
  return fs.statSync(resolveSafe(targetPath, opts));
}

function readFileSync(targetPath, encoding = 'utf8', opts = {}) {
  return fs.readFileSync(resolveSafe(targetPath, opts), encoding);
}

function writeFileSync(targetPath, content, encoding = 'utf8', opts = {}) {
  const safe = resolveSafe(targetPath, { ...opts, write: true });
  return fs.writeFileSync(safe, content, encoding);
}

function renameSync(oldPath, newPath, opts = {}) {
  const safeOld = resolveSafe(oldPath, { ...opts, write: true });
  const safeNew = resolveSafe(newPath, { ...opts, write: true });
  return fs.renameSync(safeOld, safeNew);
}

function copyFileSync(srcPath, destPath, opts = {}) {
  const safeSrc = resolveSafe(srcPath, opts);
  const safeDest = resolveSafe(destPath, { ...opts, write: true });
  return fs.copyFileSync(safeSrc, safeDest);
}

function unlinkSync(targetPath, opts = {}) {
  return fs.unlinkSync(resolveSafe(targetPath, { ...opts, write: true }));
}

function mkdirSync(targetPath, mkdirOpts = { recursive: true }, opts = {}) {
  return fs.mkdirSync(resolveSafe(targetPath, { ...opts, write: true }), mkdirOpts);
}

function readdirSync(targetPath, readdirOpts, opts = {}) {
  return fs.readdirSync(resolveSafe(targetPath, opts), readdirOpts);
}

function rmSync(targetPath, rmOpts, opts = {}) {
  return fs.rmSync(resolveSafe(targetPath, { ...opts, write: true }), rmOpts);
}

function mkdtempSync(prefix, opts = {}) {
  const cleaned = String(prefix || '').replace(/[\\/]+$/, '');
  resolveSafe(cleaned || prefix, { ...opts, write: true });
  return fs.mkdtempSync(prefix);
}

module.exports = {
  resolveSafe,
  existsSync,
  realpathSync,
  statSync,
  readFileSync,
  writeFileSync,
  renameSync,
  copyFileSync,
  unlinkSync,
  mkdirSync,
  readdirSync,
  rmSync,
  mkdtempSync
};
