'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fc = require('fast-check');
const { ConcurrencyGate } = require('../src/queue');
const { GoalManager, GOAL_STATES } = require('../src/workflow/goal-manager');
const { ProcessJail } = require('../src/workflow/process-jail');
const { AgentSupervisor } = require('../src/workflow/agent-supervisor');
const { HostPressureMonitor } = require('../src/host-pressure');

test('property: ConcurrencyGate never exceeds max concurrency across arbitrary task bursts', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 1, max: 3 }),
      fc.array(fc.integer({ min: 1, max: 12 }), { minLength: 1, maxLength: 10 }),
      async (concurrency, delays) => {
        const gate = new ConcurrencyGate({ concurrency, maxQueueDepth: 50, queueTimeoutMs: 5000 });
        let running = 0;
        let peakRunning = 0;

        await Promise.all(
          delays.map((ms) =>
            gate.enqueue(async () => {
              running++;
              peakRunning = Math.max(peakRunning, running);
              await new Promise((r) => setTimeout(r, ms));
              running--;
              return ms;
            })
          )
        );

        assert.ok(peakRunning <= concurrency, `peak ${peakRunning} exceeded ${concurrency}`);
        assert.strictEqual(gate.runningCount, 0);
        assert.strictEqual(gate.waitingQueue.length, 0);
      }
    ),
    { numRuns: 20 }
  );
});

test('property: GoalManager terminal states are absorbing and pause/resume restores previous state', () => {
  const nonTerminal = [GOAL_STATES.PLANNING, GOAL_STATES.COOKING, GOAL_STATES.VERIFYING];
  fc.assert(
    fc.property(
      fc.constantFrom(...nonTerminal),
      fc.constantFrom(GOAL_STATES.COMPLETED, GOAL_STATES.FAILED),
      (startState, targetTerminal) => {
        const gm = new GoalManager();
        const id = `prop_${Math.random().toString(36).slice(2, 8)}`;
        gm.startGoal(id, { title: 'prop test' });
        if (startState === GOAL_STATES.COOKING) {
          gm.transitionTo(id, GOAL_STATES.COOKING);
        } else if (startState === GOAL_STATES.VERIFYING) {
          gm.transitionTo(id, GOAL_STATES.COOKING);
          gm.transitionTo(id, GOAL_STATES.VERIFYING);
        }

        gm.pause(id, 'pause check');
        assert.strictEqual(gm.getStatus(id).state, GOAL_STATES.PAUSED);
        gm.resume(id);
        assert.strictEqual(gm.getStatus(id).state, startState);

        if (targetTerminal === GOAL_STATES.FAILED) {
          gm.abort(id, 'abort');
          assert.strictEqual(gm.getStatus(id).state, GOAL_STATES.FAILED);
          assert.throws(() => gm.transitionTo(id, GOAL_STATES.PLANNING));
        }
      }
    ),
    { numRuns: 30 }
  );
});

test('ProcessJail isolates concurrent runs and AgentSupervisor dead-man kills only target jail', async () => {
  const sharedJail = new ProcessJail({ defaultTimeoutMs: 5000 });
  const p1 = sharedJail.run('node', ['-e', 'setTimeout(() => {}, 4000)'], { jailId: 'jail_stuck', shell: false });
  const p2 = sharedJail.run('node', ['-e', 'setTimeout(() => console.log("healthy"), 250)'], { jailId: 'jail_healthy', shell: false });

  await new Promise((r) => setTimeout(r, 60));
  const sup = new AgentSupervisor({ deadManTimeoutMs: 50 });
  sup.registerActiveTask('t_stuck', { jailId: 'jail_stuck' });
  sup.handleDeadMan({ taskId: 't_stuck', jailId: 'jail_stuck', lastHeartbeat: Date.now() - 100 });

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.strictEqual(r1.killed, true);
  assert.strictEqual(r2.exitCode, 0);
  assert.ok(r2.stdout.includes('healthy'));
});

test('HostPressureMonitor returns valid verdict without destructive side effects', () => {
  const monitor = new HostPressureMonitor({ enableAkProbe: false });
  const status = monitor.getStatus();
  assert.ok(['go', 'throttle', 'hold'].includes(status.verdict));
  assert.strictEqual(typeof status.cpuBusyPct, 'number');
  assert.strictEqual(typeof status.memUsedPct, 'number');
});
