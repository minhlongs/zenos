'use strict';

const http = require('node:http');

const DEFAULT_PORT = 20129;
const DEFAULT_HOST = '127.0.0.1';

function getProxyTarget() {
  if (process.env.ZENOS_PROXY_URL) {
    const parsed = new URL(process.env.ZENOS_PROXY_URL);
    return {
      hostname: parsed.hostname || DEFAULT_HOST,
      port: Number(parsed.port) || DEFAULT_PORT
    };
  }
  return {
    hostname: process.env.ZENOS_HOST || DEFAULT_HOST,
    port: Number(process.env.ZENOS_PORT) || DEFAULT_PORT
  };
}

function sendProxyRequest(reqPath, method = 'GET', body = null, onResponse = null) {
  const { hostname, port } = getProxyTarget();
  const payload = body !== null && body !== undefined ? JSON.stringify(body) : null;
  const headers = {};
  if (payload) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = Buffer.byteLength(payload);
  }

  const req = http.request({ hostname, port, path: reqPath, method, headers }, (res) => {
    let raw = '';
    res.on('data', (chunk) => { raw += chunk; });
    res.on('end', () => {
      let json = null;
      try {
        json = JSON.parse(raw);
        process.stdout.write(JSON.stringify(json, null, 2) + '\n');
      } catch {
        process.stdout.write(raw + '\n');
      }
      if (onResponse) {
        onResponse(res.statusCode || 500, json, raw);
        return;
      }
      process.exit((res.statusCode || 500) >= 400 ? 1 : 0);
    });
  });

  req.on('error', (err) => {
    process.stderr.write(`Error connecting to ZenOS Proxy (${hostname}:${port}): ${err.message}\n`);
    process.exit(1);
  });

  if (payload) req.write(payload);
  req.end();
}

module.exports = { DEFAULT_PORT, DEFAULT_HOST, getProxyTarget, sendProxyRequest };
