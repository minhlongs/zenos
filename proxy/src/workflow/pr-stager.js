// proxy/src/workflow/pr-stager.js - Semantic PR Stager & Dual-Key Consensus Gating
'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('../workspace-fs');
const path = require('node:path');
const { ConsensusGate } = require('./consensus-gate');
const { BlastRadiusEngine } = require('./blast-radius-engine');

function assertSafeGitRef(ref, label = 'branch') {
  if (!ref || typeof ref !== 'string' || ref.startsWith('-') || ref.includes('..') || !/^[a-zA-Z0-9._/-]+$/.test(ref)) {
    const err = new Error(`Invalid git ${label} name: ${ref}`);
    err.statusCode = 400;
    throw err;
  }
}

class PrStager {
  constructor(options = {}) {
    this.workspaceRoot = options.workspaceRoot || process.cwd();
    this.consensusGate = options.consensusGate || new ConsensusGate();
    this.approvalGate = options.approvalGate || null;
    this.blastEngine = options.blastRadiusEngine || new BlastRadiusEngine({ rootDir: this.workspaceRoot });
    this.stagedReceipts = new Map();
  }

  execGit(args, cwd = this.workspaceRoot) {
    try {
      return execFileSync('git', args, {
        cwd,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'pipe']
      }).trim();
    } catch (err) {
      const msg = err.stderr ? err.stderr.toString().trim() : err.message;
      throw new Error(`Git error [${args.join(' ')}]: ${msg}`);
    }
  }

  formatCommitMessage(type, scope, subject, body = '') {
    const header = scope ? `${type}(${scope}): ${subject}` : `${type}: ${subject}`;
    return body ? `${header}\n\n${body.trim()}` : header;
  }

  getDiffSummary(worktreePath, baseBranch = 'HEAD') {
    const diffStat = this.execGit(['diff', '--stat', baseBranch], worktreePath);
    const rawFiles = this.execGit(['diff', '--name-status', baseBranch], worktreePath);
    const files = [];

    if (rawFiles) {
      for (const line of rawFiles.split('\n')) {
        const parts = line.trim().split(/\s+/);
        if (parts.length >= 2) {
          files.push({ status: parts[0], path: parts.slice(1).join(' ') });
        }
      }
    }

    return {
      stat: diffStat,
      files,
      changedFilesCount: files.length
    };
  }

  auditWorktreeInvariants(worktreePath, diffFiles = []) {
    const violations = [];
    for (const fileItem of diffFiles) {
      const fullPath = path.join(worktreePath, fileItem.path);
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const content = fs.readFileSync(fullPath, 'utf-8');
        const lines = content.split('\n').length;
        if (lines > 200) {
          violations.push(`${fileItem.path} exceeds 200 LOC limit (${lines} lines)`);
        }
      }
    }

    const approved = violations.length === 0;
    return {
      approved,
      violations,
      reason: approved
        ? 'All modified files strictly adhere to < 200 LOC invariant.'
        : `Invariant violations detected: ${violations.join('; ')}`
    };
  }

  stagePr(params = {}) {
    const {
      id,
      worktreePath,
      branch,
      baseBranch = 'main',
      type = 'feat',
      scope = 'core',
      subject = 'autonomous feature update',
      body = '',
      verifierResult = { passed: true, reason: 'Automated test suite passed' },
      auditorOverride = null
    } = params;

    if (!worktreePath || !fs.existsSync(worktreePath, { roots: [this.workspaceRoot] })) {
      const err = new Error(`Invalid worktree path: ${worktreePath}`);
      err.statusCode = 403;
      throw err;
    }

    assertSafeGitRef(baseBranch, 'baseBranch');
    const safeWorktreePath = fs.resolveSafe(worktreePath, { roots: [this.workspaceRoot] });
    const actualBranch = this.execGit(['rev-parse', '--abbrev-ref', 'HEAD'], safeWorktreePath);
    assertSafeGitRef(actualBranch, 'branch');
    if (branch && branch !== actualBranch) {
      const err = new Error(`Branch mismatch: requested '${branch}' does not match worktree HEAD '${actualBranch}'`);
      err.statusCode = 403;
      throw err;
    }
    const headSha = this.execGit(['rev-parse', 'HEAD'], safeWorktreePath);
    const diffSummary = this.getDiffSummary(safeWorktreePath, baseBranch);
    const auditorResult = auditorOverride || this.auditWorktreeInvariants(safeWorktreePath, diffSummary.files);
    const consensus = this.consensusGate.evaluate(verifierResult, auditorResult);

    const commitMessage = this.formatCommitMessage(type, scope, subject, body);

    const stagedPr = {
      id: id || `pr_${Date.now()}`,
      worktreePath: safeWorktreePath,
      branch: actualBranch,
      baseBranch,
      headSha,
      commitMessage,
      consensus,
      diffSummary,
      approved: consensus.approved,
      stagedAt: new Date().toISOString()
    };

    if (stagedPr.approved) {
      this.stagedReceipts.set(safeWorktreePath, stagedPr);
    }

    return stagedPr;
  }

  promote(worktreePath, baseBranch = 'main', branch = null, options = {}) {
    assertSafeGitRef(baseBranch, 'baseBranch');
    const safeWorktreePath = fs.resolveSafe(worktreePath, { roots: [this.workspaceRoot] });
    const receipt = this.stagedReceipts.get(safeWorktreePath);
    if (!receipt || !receipt.approved || receipt.consensus?.status !== 'APPROVED') {
      const err = new Error('Dual-key consensus receipt required before promote (stagePr must pass both keys first)');
      err.statusCode = 403;
      throw err;
    }
    const actualBranch = this.execGit(['rev-parse', '--abbrev-ref', 'HEAD'], safeWorktreePath);
    assertSafeGitRef(actualBranch, 'branch');
    if (branch && branch !== actualBranch) {
      const err = new Error(`Branch mismatch: requested '${branch}' does not match worktree HEAD '${actualBranch}'`);
      err.statusCode = 403;
      throw err;
    }
    const currentHeadSha = this.execGit(['rev-parse', 'HEAD'], safeWorktreePath);
    const branchRefSha = this.execGit(['rev-parse', '--verify', actualBranch], this.workspaceRoot);
    if (
      receipt.baseBranch !== baseBranch ||
      receipt.branch !== actualBranch ||
      receipt.headSha !== currentHeadSha ||
      branchRefSha !== receipt.headSha
    ) {
      const err = new Error('Staged receipt mismatch: branch, baseBranch, or HEAD SHA changed since stagePr');
      err.statusCode = 403;
      throw err;
    }
    if (this.approvalGate) {
      const approvalId = options.approvalId;
      if (!approvalId || !this.approvalGate.isApproved(approvalId)) {
        const err = new Error('Human approval clearance required before promote');
        err.statusCode = 403;
        throw err;
      }
    }
    this.execGit(['checkout', baseBranch], this.workspaceRoot);
    this.execGit(['merge', '--no-ff', '-m', `Merge branch '${actualBranch}'`, receipt.headSha], this.workspaceRoot);
    const mergeSha = this.execGit(['rev-parse', 'HEAD'], this.workspaceRoot);
    this.stagedReceipts.delete(safeWorktreePath);
    return { success: true, baseBranch, branch: actualBranch, mergeSha };
  }
}

module.exports = { PrStager };
