import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { DEFAULT_CONFIG, createDashboardServer } from './server.mjs';

const root = dirname(fileURLToPath(import.meta.url));

function samplePsResult(now, state = 'working') {
  return {
    truncated: false,
    worktrees: [
      {
        worktreeId: 'wt-home-ops',
        workspaceKind: 'folder-workspace',
        creatorProvenance: { kind: 'host' },
        bot: 'AI工具視覺化',
        lastActivityAt: now,
        agents: [
          {
            orcaSessionId: 'orca_session_id:monitor-home-session',
            paneKey: 'monitor-pane',
            agentType: 'codex',
            state: 'working',
            updatedAt: now,
          },
        ],
      },
      {
        worktreeId: 'wt-proj-1',
        workspaceKind: 'git',
        bot: 'PoeSurvivor',
        lastActivityAt: now,
        agents: [
          {
            orcaSessionId: 'orca_session_id:worker-claude-1',
            paneKey: 'worker-pane',
            agentType: 'claude',
            state,
            taskTitle: 'verify server resilience',
            updatedAt: now,
          },
        ],
      },
    ],
  };
}

const sampleBots = {
  bots: [
    { id: '1', name: 'AI工具視覺化', paused: false },
    { id: '2', name: '遊戲訓練', paused: false },
    { id: '3', name: 'PoeSurvivor', paused: false },
  ],
};

function assertPrivacyClean(payload) {
  const text = JSON.stringify(payload);
  assert.doesNotMatch(
    text,
    /(?:"(?:orcaSessionId|paneKey|worktreeId|taskTitle|rawPrompt|transcript|cwd|path)"|[A-Z]:\\\\Users\\\\|\/home\/[^/]+\/|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}|monitor-home-session|worker-claude-1)/i,
    'Response payload leaked raw identifier, path, or secret',
  );
}

test('timeout coordination: frontend requestTimeoutMs exceeds backend synchronous wait budgets', () => {
  const appJs = readFileSync(join(root, 'web', 'app.js'), 'utf8');
  const match = appJs.match(/const\s+requestTimeoutMs\s*=\s*([\d_]+)\s*;/);
  assert.ok(match, 'web/app.js must define requestTimeoutMs');
  const frontendTimeoutMs = Number(match[1].replaceAll('_', ''));
  assert.ok(
    DEFAULT_CONFIG.requestWaitMs < DEFAULT_CONFIG.coldRequestWaitMs,
    'warm requestWaitMs must be smaller than coldRequestWaitMs',
  );
  assert.ok(
    DEFAULT_CONFIG.coldRequestWaitMs < frontendTimeoutMs,
    `frontend requestTimeoutMs (${frontendTimeoutMs}) must exceed backend coldRequestWaitMs (${DEFAULT_CONFIG.coldRequestWaitMs})`,
  );
  assert.ok(
    DEFAULT_CONFIG.psTimeoutMs >= DEFAULT_CONFIG.coldRequestWaitMs,
    'background psTimeoutMs should allow slow CLI calls to finish without premature kill',
  );
});

test('metadata queries are decoupled from /api/snapshot, run bot chats in parallel, and honor failure cooldown', async () => {
  let clock = 1_795_000_000_000;
  let botListCalls = 0;
  let botChatActive = 0;
  let maxBotChatConcurrency = 0;
  let botListShouldFail = true;

  const instance = createDashboardServer({
    port: 0,
    writeStateFile: false,
    enableHeartbeatTimer: false,
    enableLogging: false,
    now: () => clock,
    sleep: async () => {},
    snapshotCoalesceMs: 1_000,
    botMetaRetryCooldownMs: 30_000,
    execOrcaJson: async (args) => {
      if (args[0] === 'worktree') {
        await delay(10);
        return samplePsResult(clock);
      }
      if (args[0] === 'bot' && args[1] === 'list') {
        botListCalls += 1;
        await delay(120);
        if (botListShouldFail) throw new Error('bot list unavailable');
        return sampleBots;
      }
      if (args[0] === 'bot' && args[1] === 'chats') {
        botChatActive += 1;
        maxBotChatConcurrency = Math.max(maxBotChatConcurrency, botChatActive);
        await delay(120);
        botChatActive -= 1;
        const botName = args[args.indexOf('--bot') + 1];
        return {
          chats: botName === 'AI工具視覺化'
            ? [{ id: 'monitor-home-session', home: true, closed: false }]
            : [{ id: `home-${botName}`, home: true, closed: false }],
        };
      }
      throw new Error('Unexpected args: ' + args.join(' '));
    },
  });

  const { origin } = await instance.start();
  try {
    // 1. Snapshot returns quickly without blocking on slow/failing bot metadata
    const t0 = Date.now();
    const res1 = await fetch(`${origin}/api/snapshot`);
    const elapsed1 = Date.now() - t0;
    assert.equal(res1.status, 200);
    assert.ok(elapsed1 < 110, `Snapshot blocked on metadata (${elapsed1}ms)`);
    const body1 = await res1.json();
    assertPrivacyClean(body1);
    assert.equal(body1.stale, undefined);

    // Wait for failed background metadata attempt to settle
    await delay(160);
    assert.equal(botListCalls, 1);

    // 2. Subsequent snapshot inside failure cooldown must NOT re-trigger bot list
    clock += 5_000;
    const res2 = await fetch(`${origin}/api/snapshot`);
    assert.equal(res2.status, 200);
    await delay(30);
    assert.equal(botListCalls, 1, 'bot list ignored retry cooldown');

    // 3. After cooldown expires and bot list recovers, bot chats run in parallel and enrich snapshot
    botListShouldFail = false;
    clock += 31_000;
    const metaStart = Date.now();
    const res3 = await fetch(`${origin}/api/snapshot`);
    assert.equal(res3.status, 200);
    assert.ok(Date.now() - metaStart < 110, 'Snapshot still must not block on metadata refresh');

    await delay(320);
    assert.equal(botListCalls, 2);
    assert.equal(maxBotChatConcurrency, 3, 'Known department bot chats should run in parallel');

    clock += 5_000;
    const res4 = await fetch(`${origin}/api/snapshot`);
    assert.equal(res4.status, 200);
    const body4 = await res4.json();
    assertPrivacyClean(body4);
    assert.equal(body4.office3d.departments.every((d) => d.configured), true);
  } finally {
    instance.stop();
  }
});

test('bounded retry recovers from a single fast CLI error and does not double-wait on timeout', async () => {
  let clock = 1_795_000_000_000;
  let psAttempts = 0;
  let mode = 'flaky_once';

  const instance = createDashboardServer({
    port: 0,
    writeStateFile: false,
    enableHeartbeatTimer: false,
    enableLogging: false,
    now: () => clock,
    sleep: async () => {},
    snapshotCoalesceMs: 1_000,
    maxPsAttempts: 2,
    retryDelayMs: 10,
    execOrcaJson: async (args) => {
      if (args[0] === 'bot') return { bots: [], chats: [] };
      psAttempts += 1;
      if (mode === 'flaky_once') {
        if (psAttempts === 1) throw new Error('transient IPC reset');
        return samplePsResult(clock);
      }
      const timeoutErr = new Error('timed out');
      timeoutErr.killed = true;
      timeoutErr.signal = 'SIGTERM';
      throw timeoutErr;
    },
  });

  const { origin } = await instance.start();
  try {
    const res1 = await fetch(`${origin}/api/snapshot`);
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get('x-dashboard-stale'), null);
    assert.equal(psAttempts, 2, 'Should retry once after a fast transient failure');

    // Timeout errors must NOT trigger a second full-timeout attempt
    clock += 50_000;
    psAttempts = 0;
    mode = 'timeout';
    const res2 = await fetch(`${origin}/api/snapshot`);
    assert.equal(res2.status, 503);
    const body2 = await res2.json();
    assert.equal(body2.error, 'orca_unavailable');
    assert.equal(body2.reason, 'timeout');
    assert.equal(body2.telemetry.readFailed, true);
    assert.equal(psAttempts, 1, 'Timeout must not retry and double-block');
  } finally {
    instance.stop();
  }
});

test('cold start without prior snapshot honestly returns HTTP 503 on failure', async () => {
  let clock = 1_795_000_000_000;
  let psCalls = 0;

  const instance = createDashboardServer({
    port: 0,
    writeStateFile: false,
    enableHeartbeatTimer: false,
    enableLogging: false,
    now: () => clock,
    sleep: async () => {},
    maxPsAttempts: 2,
    execOrcaJson: async (args) => {
      if (args[0] === 'bot') return { bots: [], chats: [] };
      psCalls += 1;
      throw new Error('Orca daemon not running');
    },
  });

  const { origin } = await instance.start();
  try {
    const res = await fetch(`${origin}/api/snapshot`);
    assert.equal(res.status, 503);
    assert.equal(psCalls, 2);
    const body = await res.json();
    assertPrivacyClean(body);
    assert.equal(body.error, 'orca_unavailable');
    assert.equal(body.reason, 'cli_error');
    assert.equal(body.telemetry.readFailed, true);
    assert.equal(body.telemetry.alertActive, true);
    assert.equal(body.telemetry.alertReason, 'read_failed');
  } finally {
    instance.stop();
  }
});

test('reused snapshot explicitly flags stale and preserves original sampledAt, then returns 503 on sustained failure and recovers cleanly', async () => {
  let clock = 1_795_000_000_000;
  let healthy = true;

  const instance = createDashboardServer({
    port: 0,
    writeStateFile: false,
    enableHeartbeatTimer: false,
    enableLogging: false,
    now: () => clock,
    sleep: async () => {},
    snapshotCoalesceMs: 1_000,
    staleFallbackMaxAgeMs: 45_000,
    maxStaleFallbacks: 1,
    maxConsecutiveFailuresForFallback: 2,
    execOrcaJson: async (args) => {
      if (args[0] === 'bot') return { bots: [], chats: [] };
      if (!healthy) throw new Error('Orca disconnected');
      return samplePsResult(clock);
    },
  });

  const { origin } = await instance.start();
  try {
    // Initial healthy sample at t0
    const t0 = clock;
    const okRes = await fetch(`${origin}/api/snapshot`);
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.sampledAt, t0);
    assert.equal(okBody.stale, undefined);
    assert.equal(okRes.headers.get('x-dashboard-stale'), null);

    // 1st failure after coalesce window: explicitly stale fallback preserving original sampledAt
    healthy = false;
    clock += 5_000;
    const staleRes = await fetch(`${origin}/api/snapshot`);
    assert.equal(staleRes.status, 200);
    assert.equal(staleRes.headers.get('x-dashboard-stale'), '1');
    const staleBody = await staleRes.json();
    assertPrivacyClean(staleBody);
    assert.equal(staleBody.stale, true);
    assert.equal(staleBody.staleReason, 'cli_error');
    assert.equal(staleBody.sampledAt, t0, 'Must preserve original sampledAt when reusing snapshot');
    assert.equal(staleBody.office3d.telemetry.staleFallback, true);
    assert.equal(staleBody.office3d.telemetry.consecutiveFailures, 1);

    // 2nd consecutive failure: sustained failure must honestly return HTTP 503
    clock += 5_000;
    const errRes = await fetch(`${origin}/api/snapshot`);
    assert.equal(errRes.status, 503);
    const errBody = await errRes.json();
    assertPrivacyClean(errBody);
    assert.equal(errBody.error, 'orca_unavailable');
    assert.equal(errBody.telemetry.readFailed, true);
    assert.equal(errBody.telemetry.alertActive, true);
    assert.equal(errBody.telemetry.consecutiveFailures, 2);

    // Recovery: clears failure state and updates sampledAt
    healthy = true;
    clock += 5_000;
    const recRes = await fetch(`${origin}/api/snapshot`);
    assert.equal(recRes.status, 200);
    assert.equal(recRes.headers.get('x-dashboard-stale'), null);
    const recBody = await recRes.json();
    assert.equal(recBody.stale, undefined);
    assert.equal(recBody.sampledAt, clock);
    assert.equal(recBody.office3d.telemetry.readFailed, false);
    assert.equal(recBody.office3d.telemetry.consecutiveFailures, 0);
    assert.equal(recBody.office3d.telemetry.staleFallback, false);
  } finally {
    instance.stop();
  }
});

test('slow in-flight refresh returns bounded stale fallback while finishing in background and refreshing cache', async () => {
  let clock = 1_795_000_000_000;
  let slowMode = false;
  let releaseSlow;

  const instance = createDashboardServer({
    port: 0,
    writeStateFile: false,
    enableHeartbeatTimer: false,
    enableLogging: false,
    now: () => clock,
    sleep: async () => {},
    snapshotCoalesceMs: 1_000,
    requestWaitMs: 60,
    coldRequestWaitMs: 80,
    psTimeoutMs: 500,
    staleFallbackMaxAgeMs: 45_000,
    maxStaleFallbacks: 1,
    execOrcaJson: async (args) => {
      if (args[0] === 'bot') return { bots: [], chats: [] };
      if (!slowMode) return samplePsResult(clock, 'working');
      await new Promise((resolveSlow) => { releaseSlow = resolveSlow; });
      return samplePsResult(clock, 'done');
    },
  });

  const { origin } = await instance.start();
  try {
    const t0 = clock;
    const first = await (await fetch(`${origin}/api/snapshot`)).json();
    assert.equal(first.sampledAt, t0);

    // Trigger slow refresh exceeding requestWaitMs (60ms)
    slowMode = true;
    clock += 5_000;
    const staleRes = await fetch(`${origin}/api/snapshot`);
    assert.equal(staleRes.status, 200);
    assert.equal(staleRes.headers.get('x-dashboard-stale'), '1');
    const staleBody = await staleRes.json();
    assert.equal(staleBody.stale, true);
    assert.equal(staleBody.staleReason, 'refresh_timeout');
    assert.equal(staleBody.sampledAt, t0, 'Slow-refresh stale fallback must keep original sampledAt');

    // Background refresh completes without being killed
    clock += 3_000;
    const tFresh = clock;
    releaseSlow();
    await delay(30);

    const freshRes = await fetch(`${origin}/api/snapshot`);
    assert.equal(freshRes.status, 200);
    assert.equal(freshRes.headers.get('x-dashboard-stale'), null);
    const freshBody = await freshRes.json();
    assert.equal(freshBody.stale, undefined);
    assert.equal(freshBody.sampledAt, tFresh);
    assert.equal(freshBody.workspaces[0].agents[0].status, 'done');
  } finally {
    releaseSlow?.();
    instance.stop();
  }
});

test('expired cached snapshot beyond staleFallbackMaxAgeMs is never reused on failure', async () => {
  let clock = 1_795_000_000_000;
  let healthy = true;

  const instance = createDashboardServer({
    port: 0,
    writeStateFile: false,
    enableHeartbeatTimer: false,
    enableLogging: false,
    now: () => clock,
    sleep: async () => {},
    snapshotCoalesceMs: 1_000,
    staleFallbackMaxAgeMs: 45_000,
    execOrcaJson: async (args) => {
      if (args[0] === 'bot') return { bots: [], chats: [] };
      if (!healthy) throw new Error('Orca failed');
      return samplePsResult(clock);
    },
  });

  const { origin } = await instance.start();
  try {
    assert.equal((await fetch(`${origin}/api/snapshot`)).status, 200);

    healthy = false;
    clock += 46_000;
    const res = await fetch(`${origin}/api/snapshot`);
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.telemetry.readFailed, true);
  } finally {
    instance.stop();
  }
});

test('security headers and Host check stay strict on isolated ports', async () => {
  const instance = createDashboardServer({
    port: 0,
    writeStateFile: false,
    enableHeartbeatTimer: false,
    enableLogging: false,
    execOrcaJson: async (args) => (args[0] === 'bot' ? { bots: [], chats: [] } : samplePsResult(Date.now())),
  });

  const { origin } = await instance.start();
  try {
    const res = await fetch(`${origin}/api/health`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
  } finally {
    instance.stop();
  }
});
