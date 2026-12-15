'use strict';

const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');

const activeJails = new Map();

function killChildTree(handle, signal = 'SIGTERM', emitter = null) {
  if (!handle || !handle.child || !handle.child.pid) return false;
  const pid = handle.child.pid;
  try {
    process.kill(-pid, signal);
    emitter?.emit('killed', { jailId: handle.jailId, pid, signal });
    return true;
  } catch {
    try {
      handle.child.kill(signal);
      return true;
    } catch {
      return false;
    }
  }
}

class ProcessJail extends EventEmitter {
  constructor(options = {}) {
    super();
    this.defaultTimeoutMs = options.defaultTimeoutMs || 30000;
    this.gracePeriodMs = options.gracePeriodMs || 1000;
    this.lastHandle = null;
  }

  get jailId() {
    return this.lastHandle ? this.lastHandle.jailId : null;
  }

  static getActiveJails() {
    return Array.from(activeJails.values()).map((handle) => ({
      jailId: handle.jailId,
      pid: handle.child ? handle.child.pid : null,
      pgid: handle.child ? handle.child.pid : null,
      command: handle.command,
      startedAt: handle.startedAt,
      timedOut: handle.timedOut
    }));
  }

  static killById(jailId, signal = 'SIGKILL') {
    const handle = activeJails.get(jailId);
    if (!handle || !handle.child || handle.child.killed) return false;
    return handle.kill(signal);
  }

  static killAll(signal = 'SIGKILL') {
    let killed = 0;
    for (const handle of activeJails.values()) {
      if (handle.child && !handle.child.killed) {
        handle.kill(signal);
        killed++;
      }
    }
    return killed;
  }

  run(command, args = [], options = {}) {
    return new Promise((resolve) => {
      const startTime = Date.now();
      const timeoutMs = options.timeoutMs || this.defaultTimeoutMs;
      const cwd = options.cwd || process.cwd();
      const env = { ...process.env, ...(options.env || {}) };
      delete env.NODE_TEST_CONTEXT;

      const jailId = options.jailId || `jail_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const handle = {
        jailId,
        command: `${command} ${args.join(' ')}`.trim(),
        startedAt: new Date().toISOString(),
        timedOut: false,
        child: null,
        kill: (sig = 'SIGTERM') => killChildTree(handle, sig, this)
      };

      let stdout = '';
      let stderr = '';
      let timeoutTimer = null;
      let graceTimer = null;

      try {
        handle.child = spawn(command, args, {
          cwd,
          env,
          detached: true,
          shell: options.shell !== undefined ? options.shell : true,
          stdio: ['pipe', 'pipe', 'pipe']
        });
      } catch (err) {
        return resolve({
          exitCode: 1,
          stdout: '',
          stderr: err.message,
          durationMs: Date.now() - startTime,
          timedOut: false,
          killed: false
        });
      }

      this.lastHandle = handle;
      const pid = handle.child.pid;
      activeJails.set(jailId, handle);
      this.emit('spawn', { jailId, pid, command: handle.command });

      if (handle.child.stdout) {
        handle.child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
      }
      if (handle.child.stderr) {
        handle.child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
      }

      const cleanup = () => {
        if (timeoutTimer) clearTimeout(timeoutTimer);
        if (graceTimer) clearTimeout(graceTimer);
        activeJails.delete(jailId);
      };

      timeoutTimer = setTimeout(() => {
        handle.timedOut = true;
        this.emit('timeout', { jailId, pid });
        handle.kill('SIGTERM');
        graceTimer = setTimeout(() => {
          handle.kill('SIGKILL');
        }, this.gracePeriodMs);
      }, timeoutMs);

      handle.child.on('error', (err) => {
        cleanup();
        resolve({
          exitCode: 1,
          stdout,
          stderr: stderr ? `${stderr}\n${err.message}` : err.message,
          durationMs: Date.now() - startTime,
          timedOut: handle.timedOut,
          killed: true
        });
      });

      handle.child.on('close', (code, signal) => {
        cleanup();
        resolve({
          exitCode: code !== null ? code : (signal ? 128 : 1),
          signal: signal || null,
          stdout,
          stderr,
          durationMs: Date.now() - startTime,
          timedOut: handle.timedOut,
          killed: handle.timedOut || Boolean(signal)
        });
      });
    });
  }

  kill(signal = 'SIGTERM') {
    return killChildTree(this.lastHandle, signal, this);
  }
}

module.exports = { ProcessJail };
