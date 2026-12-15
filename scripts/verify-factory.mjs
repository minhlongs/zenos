#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const { createApp } = require('../proxy/src/app.js');

const ROOT = process.cwd();

function startStubLlm() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'stub-local-model' }] }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: 'chatcmpl-stub',
        choices: [{ message: { role: 'assistant', content: 'Stub completion OK.' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
      }));
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function listenProxy(app, preferredPort) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE' && preferredPort !== 0) {
        listenProxy(app, 0).then(resolve, reject);
      } else {
        reject(err);
      }
    });
    server.listen(preferredPort, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function waitForHttp(url, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function runCliSmoke(proxyPort) {
  const env = { ...process.env, ZENOS_PORT: String(proxyPort), ZENOS_HOST: '127.0.0.1' };
  const { stdout: zenOut } = await execFileAsync('node', [path.join(ROOT, 'cli/bin/zen'), 'smoke check endpoint'], { env });
  const zenJson = JSON.parse(zenOut);
  if (!zenJson.plan) throw new Error('cli/bin/zen did not return plan');

  const { stdout: cookOut } = await execFileAsync('node', [path.join(ROOT, 'cli/bin/cook'), '--cmd', 'node -e "process.exit(0)"'], { env });
  const cookJson = JSON.parse(cookOut);
  if (!cookJson.success) throw new Error('cli/bin/cook did not succeed');

  const goalId = `smoke_goal_${Date.now()}`;
  const { stdout: startOut } = await execFileAsync('node', [path.join(ROOT, 'cli/bin/goal'), 'start', goalId, 'Smoke Goal'], { env });
  const goalStart = JSON.parse(startOut);
  const returnedId = goalStart.id || goalStart.goalId || goalStart.goal?.id || goalStart.goal?.goalId;
  if (returnedId !== goalId) {
    throw new Error(`cli/bin/goal start returned unexpected payload: ${startOut.trim()}`);
  }
  const { stdout: statusOut } = await execFileAsync('node', [path.join(ROOT, 'cli/bin/goal'), 'status', goalId], { env });
  const goalStatus = JSON.parse(statusOut);
  if (!goalStatus.state && !goalStatus.goal?.state) {
    throw new Error('cli/bin/goal status did not return state');
  }
  console.log('[OK] CLI smoke passed: zen, cook, goal (start + status)');
}

function resolveChromiumExecutable(defaultPath) {
  if (defaultPath && fs.existsSync(defaultPath)) return defaultPath;
  const cacheDir = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright');
  if (!fs.existsSync(cacheDir)) return undefined;
  const dirs = fs.readdirSync(cacheDir)
    .filter((d) => d.startsWith('chromium_headless_shell-'))
    .sort()
    .reverse();
  for (const dir of dirs) {
    for (const arch of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64']) {
      const candidate = path.join(cacheDir, dir, arch, 'chrome-headless-shell');
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

async function runPlaywrightSmoke(frontendUrl, proxyPort) {
  const { chromium } = await import('playwright');
  const executablePath = resolveChromiumExecutable(chromium.executablePath());
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  let sseCount = 0;

  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('request', (req) => {
      if (req.url().includes('/v1/factory/events')) sseCount++;
    });
    page.on('requestfailed', (req) => {
      if (!req.url().includes('/v1/factory/events')) {
        failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText})`);
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedRequests.push(`HTTP ${res.status()} ${res.url()}`);
      }
    });

    await page.goto(frontendUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForSelector('text=ZenOS Factory Operations Portal', { timeout: 15000 });
    await page.waitForSelector('text=Factory SSE Connected', { timeout: 15000 });
    await page.waitForTimeout(800);

    const bodyText = await page.locator('body').innerText();
    for (const heading of ['Autonomous ReAct Agent Console', 'Hierarchical Multi-Agent Swarm Orchestrator']) {
      if (!bodyText.includes(heading)) {
        throw new Error(`Missing expected console heading: ${heading}`);
      }
    }

    if (sseCount !== 1) {
      throw new Error(`Expected exactly 1 SSE connection (/v1/factory/events), observed ${sseCount}`);
    }
    if (failedRequests.length > 0) {
      throw new Error(`Failed network requests: ${failedRequests.join(' | ')}`);
    }
    if (consoleErrors.length > 0) {
      throw new Error(`Browser console errors: ${consoleErrors.join(' | ')}`);
    }
    if (pageErrors.length > 0) {
      throw new Error(`Browser page errors: ${pageErrors.join(' | ')}`);
    }

    const healthRes = await fetch(`http://127.0.0.1:${proxyPort}/health`);
    if (!healthRes.ok) throw new Error(`/health returned ${healthRes.status}`);
    const health = await healthRes.json();
    if (health.status !== 'ok' || !health.hostPressure?.verdict) {
      throw new Error('Unexpected /health payload');
    }

    console.log(`[OK] Playwright E2E passed: 0 console errors, 0 failed requests, SSE connections=${sseCount}`);
  } finally {
    await browser.close();
  }
}

function stopProcessTree(proc) {
  if (!proc || !proc.pid) return;
  try {
    process.kill(-proc.pid, 'SIGTERM');
  } catch {
    try { proc.kill('SIGTERM'); } catch { /* already exited */ }
  }
}

async function main() {
  const stub = await startStubLlm();
  const app = createApp({ upstreamUrl: `http://127.0.0.1:${stub.port}`, memoryDb: true });
  const proxy = await listenProxy(app, 20129);
  const fePort = 3199;
  const hasNextBuild = fs.existsSync(path.join(ROOT, 'frontend', '.next', 'BUILD_ID'));
  const useProdStart = proxy.port === 20129 && hasNextBuild;

  const feCmd = useProdStart
    ? ['--prefix', 'frontend', 'run', 'start', '--', '-p', String(fePort), '-H', '127.0.0.1']
    : ['--prefix', 'frontend', 'run', 'dev', '--', '-p', String(fePort), '-H', '127.0.0.1'];

  const feProc = spawn('npm', feCmd, {
    cwd: ROOT,
    detached: true,
    env: { ...process.env, NEXT_PUBLIC_ZENOS_URL: `http://127.0.0.1:${proxy.port}` },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  try {
    await runCliSmoke(proxy.port);
    await waitForHttp(`http://127.0.0.1:${fePort}`, 25000);
    await runPlaywrightSmoke(`http://127.0.0.1:${fePort}`, proxy.port);
    console.log('[OK] verify:factory complete.');
  } finally {
    stopProcessTree(feProc);
    proxy.server.close();
    stub.server.close();
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(`[FAIL] verify:factory: ${err.message}`);
  process.exit(1);
});
