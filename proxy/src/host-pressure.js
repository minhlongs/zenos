'use strict';

const os = require('node:os');
const { execFileSync } = require('node:child_process');

class HostPressureMonitor {
  constructor(options = {}) {
    this.cacheTtlMs = options.cacheTtlMs ?? 2000;
    this.enableAkProbe = options.enableAkProbe ?? (process.env.NODE_ENV !== 'test');
    this.cached = null;
    this.cachedAt = 0;
  }

  _probeAkHostStatus() {
    try {
      const raw = execFileSync('ak', ['host', 'status', '--json'], {
        encoding: 'utf8',
        timeout: 1000,
        stdio: ['ignore', 'pipe', 'ignore']
      });
      const data = JSON.parse(raw);
      const verdict = ['go', 'throttle', 'hold'].includes(data.verdict) ? data.verdict : 'go';
      return {
        verdict,
        cpuBusyPct: Number(data.cpu?.busy_pct ?? 0),
        memUsedPct: Number(data.memory?.used_pct ?? 0),
        source: 'ak-host-status',
        timestamp: new Date().toISOString()
      };
    } catch {
      return null;
    }
  }

  _probeOsFallback() {
    const cores = Math.max(1, os.cpus().length);
    const load1m = os.loadavg()[0] || 0;
    const cpuBusyPct = Math.min(100, Math.round((load1m / cores) * 100));
    const totalMem = os.totalmem() || 1;
    const freeMem = os.freemem() || 0;
    const memUsedPct = Math.round(((totalMem - freeMem) / totalMem) * 100);

    let verdict = 'go';
    if (cpuBusyPct >= 90 || memUsedPct >= 92) verdict = 'hold';
    else if (cpuBusyPct >= 75 || memUsedPct >= 85) verdict = 'throttle';

    return {
      verdict,
      cpuBusyPct,
      memUsedPct,
      source: 'os-fallback',
      timestamp: new Date().toISOString()
    };
  }

  getStatus() {
    const now = Date.now();
    if (this.cached && (now - this.cachedAt) < this.cacheTtlMs) {
      return this.cached;
    }
    const status = (this.enableAkProbe ? this._probeAkHostStatus() : null) || this._probeOsFallback();
    this.cached = status;
    this.cachedAt = now;
    return status;
  }
}

module.exports = { HostPressureMonitor };
