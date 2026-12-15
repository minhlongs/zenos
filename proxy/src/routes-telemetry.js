'use strict';
const express = require('express');

function createTelemetryRouter({ telemetry }) {
  const router = express.Router();

  router.get('/telemetry', (req, res) => {
    if (!telemetry) {
      return res.status(503).json({ error: 'Telemetry collector not initialized' });
    }
    const summary = telemetry.getSummary();
    const limit = parseInt(req.query.limit, 10) || 20;
    const recentEvents = telemetry.getRecentEvents(limit);
    return res.json({
      ...summary,
      recentEvents
    });
  });

  router.get('/telemetry/metrics', (req, res) => {
    if (!telemetry) {
      return res.status(503).type('text/plain').send('# telemetry unavailable\n');
    }
    const s = telemetry.getSummary();
    const lines = [
      '# HELP zenos_requests_total Total proxy requests processed',
      '# TYPE zenos_requests_total counter',
      `zenos_requests_total ${Number(s.totalRequests || 0)}`,
      '# HELP zenos_requests_errors_total Total proxy error responses',
      '# TYPE zenos_requests_errors_total counter',
      `zenos_requests_errors_total ${Number(s.errorCount || 0)}`,
      '# HELP zenos_requests_inflight Current in-flight proxy requests',
      '# TYPE zenos_requests_inflight gauge',
      `zenos_requests_inflight ${Number(s.activeRequests || 0)}`,
      '# HELP zenos_latency_p50_ms P50 proxy latency in milliseconds',
      '# TYPE zenos_latency_p50_ms gauge',
      `zenos_latency_p50_ms ${Number(s.latency?.p50 || 0)}`,
      '# HELP zenos_latency_p95_ms P95 proxy latency in milliseconds',
      '# TYPE zenos_latency_p95_ms gauge',
      `zenos_latency_p95_ms ${Number(s.latency?.p95 || 0)}`,
      '# HELP zenos_latency_p99_ms P99 proxy latency in milliseconds',
      '# TYPE zenos_latency_p99_ms gauge',
      `zenos_latency_p99_ms ${Number(s.latency?.p99 || 0)}`
    ];
    return res.status(200).set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8').send(`${lines.join('\n')}\n`);
  });

  router.get('/telemetry/events', (req, res) => {
    if (!telemetry) {
      return res.status(503).json({ error: 'Telemetry collector not initialized' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    // Send initial snapshot
    const initPayload = JSON.stringify({
      summary: telemetry.getSummary(),
      recentEvents: telemetry.getRecentEvents(10)
    });
    res.write(`event: init\ndata: ${initPayload}\n\n`);

    // Stream live events
    const onEvent = (event) => {
      const payload = JSON.stringify(event);
      res.write(`event: telemetry\ndata: ${payload}\n\n`);
    };

    telemetry.on('telemetry_event', onEvent);

    // Keepalive ping every 15s
    const pingInterval = setInterval(() => {
      res.write(`event: ping\ndata: {"time":"${new Date().toISOString()}"}\n\n`);
    }, 15000);

    req.on('close', () => {
      clearInterval(pingInterval);
      telemetry.removeListener('telemetry_event', onEvent);
    });
  });

  return router;
}

function createTelemetryMiddleware(telemetry) {
  return function telemetryMiddleware(req, res, next) {
    if (!telemetry) return next();
    const start = Date.now();
    const reqId = req.headers['x-request-id'] || `req_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    req.telemetryId = reqId;

    telemetry.recordRequestStart(reqId, req.method, req.path);

    res.on('finish', () => {
      const durationMs = Date.now() - start;
      const model = req.body?.model || req.selectedModel || 'unknown';
      const tokens = res.usageTokens || null;
      telemetry.recordRequestEnd(reqId, {
        statusCode: res.statusCode,
        durationMs,
        model,
        tokens
      });
    });

    next();
  };
}

module.exports = {
  createTelemetryRouter,
  createTelemetryMiddleware
};
