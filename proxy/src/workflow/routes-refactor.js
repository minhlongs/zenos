// proxy/src/workflow/routes-refactor.js - REST & SSE Router for Autonomous Refactoring
'use strict';

const express = require('express');
const os = require('node:os');
const { analyzeDirectory } = require('./complexity-engine.js');
const { generateSlicePlan, applyPlan } = require('./refactor-controller.js');
const { resolveSafe } = require('../workspace-fs');
const { classifyCommand, RISK_TIERS } = require('../command-guard');

function createRefactorRouter(options = {}) {
  const router = express.Router();
  const workspaceRoot = options.workspaceRoot || process.cwd();
  const broadcast = options.broadcast || (() => {});
  const safeRoots = options.workspaceRoot ? [workspaceRoot] : [workspaceRoot, os.tmpdir()];

  router.post('/analyze', (req, res) => {
    try {
      const { path: targetPath = workspaceRoot } = req.body || {};
      const safePath = resolveSafe(targetPath, { roots: safeRoots });
      const result = analyzeDirectory(safePath);
      broadcast('refactor_scan', { summary: result.summary, timestamp: new Date().toISOString() });
      return res.status(200).json(result);
    } catch (err) {
      const code = /outside allowed|sensitive|denied|Invalid path/i.test(err.message) ? 403 : 500;
      return res.status(code).json({ error: err.message });
    }
  });

  router.post('/plan', (req, res) => {
    try {
      const { filePath } = req.body || {};
      if (!filePath) return res.status(400).json({ error: 'filePath is required' });
      const safePath = resolveSafe(filePath, { roots: safeRoots });
      const plan = generateSlicePlan(safePath);
      broadcast('refactor_plan', { filePath, newFilesCount: plan.newFiles.length });
      return res.status(200).json({ targetFile: filePath, plan });
    } catch (err) {
      const code = /outside allowed|sensitive|denied/i.test(err.message) ? 403 : 400;
      return res.status(code).json({ error: err.message });
    }
  });

  router.post('/apply', async (req, res) => {
    try {
      const { plan, testCommand } = req.body || {};
      if (!plan || !plan.targetFile) return res.status(400).json({ error: 'Valid plan is required' });

      if (plan.barrelFacade?.relativePath && plan.barrelFacade.relativePath !== plan.targetFile) {
        return res.status(400).json({ error: 'barrelFacade.relativePath must match plan.targetFile' });
      }
      resolveSafe(plan.targetFile, { roots: safeRoots, write: true });
      for (const f of plan.newFiles || []) {
        resolveSafe(f.relativePath, { roots: safeRoots, write: true });
      }
      if (testCommand) {
        if (typeof testCommand !== 'string' || /[;&|`$<>\\\r\n]/.test(testCommand)) {
          return res.status(403).json({ error: 'Command blocked by policy: shell metacharacters are not allowed in testCommand' });
        }
        const tokens = testCommand.trim().split(/\s+/);
        const isNpmTest = tokens[0] === 'npm' && (
          (tokens.length === 2 && tokens[1] === 'test') ||
          (tokens.length === 3 && tokens[1] === 'run' && /^test(:[a-zA-Z0-9_-]+)?$/.test(tokens[2]))
        );
        const isNodeTest = tokens[0] === 'node' && tokens[1] === '--test';
        if (isNodeTest) {
          for (const arg of tokens.slice(2)) {
            if (arg.startsWith('-') || arg.includes('..') || !/^[a-zA-Z0-9_./-]+\.js$/.test(arg)) {
              return res.status(403).json({ error: `Command blocked by policy: invalid test argument (${arg})` });
            }
            resolveSafe(arg, { roots: safeRoots });
          }
        }
        const risk = classifyCommand(testCommand.trim());
        if ((!isNpmTest && !isNodeTest) || risk.tier === RISK_TIERS.BLOCKED || risk.tier === RISK_TIERS.DANGEROUS) {
          return res.status(403).json({ error: `Command blocked by policy (${risk.tier}): only allowlisted test runners are permitted` });
        }
      }

      broadcast('refactor_start', { targetFile: plan.targetFile });
      const result = await applyPlan(plan, { testCommand, roots: safeRoots });

      if (result.success) {
        broadcast('refactor_complete', { targetFile: plan.targetFile, consensus: result.consensus });
        return res.status(200).json(result);
      } else {
        broadcast('refactor_rollback', { targetFile: plan.targetFile, error: result.error });
        return res.status(422).json(result);
      }
    } catch (err) {
      const code = /outside allowed|sensitive|denied/i.test(err.message) ? 403 : 500;
      broadcast('refactor_rollback', { error: err.message });
      return res.status(code).json({ error: err.message });
    }
  });

  router.get('/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(': connected\n\n');
    const keepalive = setInterval(() => {
      if (!res.writableEnded) res.write(': ping\n\n');
    }, 15000);
    req.on('close', () => {
      clearInterval(keepalive);
      if (!res.writableEnded) res.end();
    });
  });

  return router;
}

module.exports = { createRefactorRouter };
