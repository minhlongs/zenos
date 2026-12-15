'use strict';

const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createApp } = require('../src/app');
const { CONTEXT_BUDGET, truncateToolOutput } = require('../src/workflow/context-compactor');
const { HIGH_RISK_ACTIONS, isHighRiskAction } = require('../src/approval-gate');

test('GET /v1/telemetry/metrics returns valid Prometheus exposition text', async () => {
  const app = createApp({ memoryDb: true });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port;
    const res = await fetch(`http://127.0.0.1:${port}/v1/telemetry/metrics`);
    assert.strictEqual(res.status, 200);
    assert.ok(res.headers.get('content-type').includes('text/plain'));
    const body = await res.text();
    assert.ok(body.includes('# TYPE zenos_requests_total counter'));
    assert.ok(body.includes('zenos_requests_total '));
    assert.ok(body.includes('zenos_latency_p95_ms '));
  } finally {
    server.close();
  }
});

test('HARNESS CONTEXT_BUDGET and truncateToolOutput enforce token ceilings', () => {
  assert.strictEqual(CONTEXT_BUDGET.systemPromptMax, 4000);
  assert.strictEqual(CONTEXT_BUDGET.historyMax, 12000);
  assert.strictEqual(CONTEXT_BUDGET.toolOutputMax, 8000);
  assert.strictEqual(CONTEXT_BUDGET.totalCeiling, 40000);

  const huge = 'x'.repeat(1000);
  const truncated = truncateToolOutput(huge, 10);
  assert.ok(truncated.length < huge.length);
  assert.ok(truncated.includes('truncated to 10 token budget'));
});

test('HARNESS HIGH_RISK_ACTIONS defines all 6 gated actions', () => {
  assert.strictEqual(HIGH_RISK_ACTIONS.length, 6);
  for (const action of HIGH_RISK_ACTIONS) {
    assert.strictEqual(isHighRiskAction(action), true);
  }
  assert.strictEqual(isHighRiskAction('read_file'), false);
});
