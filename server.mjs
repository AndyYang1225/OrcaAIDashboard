import http from 'node:http';
import { execFile } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  HEARTBEAT_INTERVAL_MS,
  KNOWN_DEPARTMENTS,
  SIGNAL_ALERT_MS,
  WORK_EXPIRY_MS,
  monitoringBot,
  snapshot,
} from './snapshot.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const exec = promisify(execFile);

export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 48765;
export const DEFAULT_CONFIG = {
  snapshotCoalesceMs: 2_000,
  handoffTtlMs: 14_000,
  psTimeoutMs: 18_000,
  refreshBudgetMs: 20_000,
  minRetryBudgetMs: 3_000,
  maxPsAttempts: 2,
  retryDelayMs: 250,
  requestWaitMs: 12_000,
  coldRequestWaitMs: 14_000,
  staleFallbackMaxAgeMs: 45_000,
  maxStaleFallbacks: 1,
  maxConsecutiveFailuresForFallback: 2,
  botListTimeoutMs: 10_000,
  botChatsTimeoutMs: 10_000,
  botMetaRetryCooldownMs: 30_000,
  heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
};

const assetManifest = [
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.css', ['app.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/office.css', ['office.css', 'text/css; charset=utf-8']],
  ['/office.js', ['office.js', 'text/javascript; charset=utf-8']],
  ['/office-room.svg', ['office-room.svg', 'image/svg+xml; charset=utf-8']],
  ['/crew-art.css', ['crew-art.css', 'text/css; charset=utf-8']],
  ['/crew-art.js', ['crew-art.js', 'text/javascript; charset=utf-8']],
  ['/office-3d.css', ['office-3d.css', 'text/css; charset=utf-8']],
  ['/office-3d.js', ['office-3d.js', 'text/javascript; charset=utf-8']],
  ['/favicon.ico', ['favicon.ico', 'image/x-icon']],
];

function loadAssets(webDir = join(root, 'web')) {
  return new Map(
    assetManifest
      .filter(([, [file]]) => existsSync(join(webDir, file)))
      .map(([url, [file, type]]) => [url, [readFileSync(join(webDir, file)), type]]),
  );
}

async function defaultExecOrcaJson(args, timeout = 3500, maxBuffer = 8 * 1024 * 1024) {
  const { stdout } = await exec('orca.exe', args, {
    cwd: root,
    timeout,
    maxBuffer,
    windowsHide: true,
  });
  const parsed = JSON.parse(stdout.replace(/^\uFEFF/, ''));
  if (!parsed.ok) throw new Error('Orca request failed');
  return parsed.result;
}

function classifyError(error) {
  if (!error) return 'cli_error';
  if (
    error.killed
    || error.signal === 'SIGTERM'
    || error.code === 'ETIMEDOUT'
    || error.name === 'TimeoutError'
  ) {
    return 'timeout';
  }
  if (error instanceof SyntaxError || error.message === 'Invalid Orca response') {
    return 'invalid_response';
  }
  return 'cli_error';
}

function defaultSleep(ms) {
  return new Promise((resolveSleep) => {
    const t = setTimeout(resolveSleep, ms);
    t.unref?.();
  });
}

function send(response, status, body, type = 'application/json; charset=utf-8', extraHeaders = {}) {
  response.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    ...extraHeaders,
  });
  response.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

export function createDashboardServer(options = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...options };
  const host = cfg.host ?? DEFAULT_HOST;
  const requestedPort = cfg.port ?? DEFAULT_PORT;
  const runtimeDir = cfg.runtimeDir ?? join(root, '.runtime');
  const writeStateFile = cfg.writeStateFile ?? (requestedPort === DEFAULT_PORT);
  const stateFile = join(runtimeDir, 'control.json');
  const token = cfg.token ?? randomBytes(32).toString('hex');
  const execOrcaJson = cfg.execOrcaJson ?? defaultExecOrcaJson;
  const nowFn = cfg.now ?? (() => Date.now());
  const sleepFn = cfg.sleep ?? defaultSleep;
  const enableLogging = cfg.enableLogging ?? true;
  const enableHeartbeatTimer = cfg.enableHeartbeatTimer ?? true;
  const assets = cfg.assets ?? loadAssets(cfg.webDir);

  let boundPort = requestedPort;
  const currentAddress = () => `${host}:${boundPort}`;
  const currentOrigin = () => `http://${currentAddress()}`;

  let refreshInFlight = null;
  let lastSnapshot = null;
  let lastSnapshotAt = 0;
  let botMetaInFlight = null;
  let monitorHome = null;
  let cachedBots = null;
  let cachedBotsAt = 0;
  let lastBotMetaAttemptAt = 0;
  let staleFallbackCount = 0;
  const botHomeSessions = new Map();
  const previousSessions = new Map();
  let hasPreviousSnapshot = false;
  let recentHandoffs = [];

  const telemetryState = {
    startedAt: nowFn(),
    lastHeartbeatAt: null,
    lastSignalAt: null,
    readFailed: false,
    consecutiveFailures: 0,
    heartbeatCount: 0,
    lastErrorReason: null,
  };

  function logFailure(context, error, reason) {
    if (!enableLogging) return;
    const details = [
      `reason=${reason}`,
      error?.code ? `code=${error.code}` : null,
      error?.signal ? `signal=${error.signal}` : null,
      error?.killed ? 'killed=true' : null,
    ].filter(Boolean).join(' ');
    console.error(`[dashboard] ${context} failed (${details})`);
  }

  function currentTelemetry(now = nowFn(), overrides = {}) {
    const signalAgeMs = telemetryState.lastSignalAt !== null
      ? Math.max(0, now - telemetryState.lastSignalAt)
      : null;
    const signalStale = telemetryState.lastSignalAt !== null
      ? signalAgeMs >= SIGNAL_ALERT_MS
      : (now - telemetryState.startedAt) >= SIGNAL_ALERT_MS;
    const readFailed = overrides.readFailed ?? telemetryState.readFailed;
    const alertActive = Boolean(readFailed || signalStale);
    const alertReason = readFailed
      ? 'read_failed'
      : signalStale ? 'no_signal_45m' : null;
    return {
      lastHeartbeatAt: telemetryState.lastHeartbeatAt,
      lastSignalAt: telemetryState.lastSignalAt,
      signalAgeMs,
      heartbeatIntervalMs: cfg.heartbeatIntervalMs,
      signalAlertThresholdMs: SIGNAL_ALERT_MS,
      workExpiryMs: WORK_EXPIRY_MS,
      readFailed,
      signalStale,
      alertActive,
      alertReason,
      heartbeatCount: telemetryState.heartbeatCount,
      consecutiveFailures: telemetryState.consecutiveFailures,
      lastErrorReason: telemetryState.lastErrorReason,
      staleFallback: Boolean(overrides.staleFallback),
    };
  }

  function refreshBotMetadata(force = false) {
    const now = nowFn();
    if (!force && cachedBots && monitorHome && now - cachedBotsAt < cfg.heartbeatIntervalMs) {
      return Promise.resolve({ bots: cachedBots, monitorHome });
    }
    if (!force && lastBotMetaAttemptAt > 0 && now - lastBotMetaAttemptAt < cfg.botMetaRetryCooldownMs) {
      return Promise.resolve({ bots: cachedBots, monitorHome });
    }
    if (!botMetaInFlight) {
      lastBotMetaAttemptAt = now;
      botMetaInFlight = (async () => {
        try {
          const listRes = await execOrcaJson(['bot', 'list', '--json'], cfg.botListTimeoutMs, 4 * 1024 * 1024);
          const bots = Array.isArray(listRes?.bots) ? listRes.bots : [];
          cachedBots = bots;
          cachedBotsAt = nowFn();

          const knownNames = new Set(KNOWN_DEPARTMENTS.map((d) => d.botName));
          const botsToCheck = bots.filter((b) => knownNames.has(b.name));
          await Promise.allSettled(
            botsToCheck.map(async (b) => {
              const chatsRes = await execOrcaJson(
                ['bot', 'chats', '--bot', b.name, '--environment', 'local', '--json'],
                cfg.botChatsTimeoutMs,
                4 * 1024 * 1024,
              );
              const homeChat = chatsRes?.chats?.find((chat) => chat.home && !chat.closed);
              if (homeChat?.id) {
                botHomeSessions.set(homeChat.id, b.name);
                if (b.name === monitoringBot) monitorHome = homeChat.id;
              }
            }),
          );
        } catch (error) {
          logFailure('refreshBotMetadata', error, classifyError(error));
        }
        return { bots: cachedBots, monitorHome };
      })().finally(() => { botMetaInFlight = null; });
    }
    return botMetaInFlight;
  }

  function scheduleMetadataRefresh(force = false) {
    void refreshBotMetadata(force);
  }

  async function fetchWorktreePsWithRetry() {
    const startedAt = nowFn();
    let lastError;
    for (let attempt = 1; attempt <= cfg.maxPsAttempts; attempt += 1) {
      const elapsed = Math.max(0, nowFn() - startedAt);
      const remaining = cfg.refreshBudgetMs - elapsed;
      const attemptTimeout = Math.min(cfg.psTimeoutMs, Math.max(1_000, remaining));
      try {
        return await execOrcaJson(
          ['worktree', 'ps', '--environment', 'local', '--limit', '500', '--json'],
          attemptTimeout,
          16 * 1024 * 1024,
        );
      } catch (error) {
        lastError = error;
        const reason = classifyError(error);
        const elapsedAfter = Math.max(0, nowFn() - startedAt);
        const remainingAfter = cfg.refreshBudgetMs - elapsedAfter;
        const canRetry = attempt < cfg.maxPsAttempts
          && reason !== 'timeout'
          && remainingAfter >= cfg.minRetryBudgetMs;
        if (!canRetry) throw error;
        if (cfg.retryDelayMs > 0) await sleepFn(cfg.retryDelayMs);
      }
    }
    throw lastError;
  }

  function buildStalePayload(reason, now = nowFn()) {
    return {
      ...lastSnapshot,
      stale: true,
      staleReason: reason,
      office3d: lastSnapshot.office3d
        ? {
          ...lastSnapshot.office3d,
          telemetry: currentTelemetry(now, { staleFallback: true }),
        }
        : undefined,
    };
  }

  function canReuseSnapshot(now, { forSlowInFlight = false } = {}) {
    if (!lastSnapshot) return false;
    if (now - lastSnapshotAt > cfg.staleFallbackMaxAgeMs) return false;
    if (staleFallbackCount >= cfg.maxStaleFallbacks) return false;
    if (!forSlowInFlight && telemetryState.consecutiveFailures >= cfg.maxConsecutiveFailuresForFallback) {
      return false;
    }
    if (forSlowInFlight && telemetryState.consecutiveFailures >= cfg.maxConsecutiveFailuresForFallback) {
      return false;
    }
    return true;
  }

  function startRefresh({ isHeartbeat = false } = {}) {
    scheduleMetadataRefresh(isHeartbeat);
    if (!refreshInFlight) {
      refreshInFlight = (async () => {
        try {
          const psResult = await fetchWorktreePsWithRetry();
          const now = nowFn();
          telemetryState.lastSignalAt = now;
          telemetryState.readFailed = false;
          telemetryState.consecutiveFailures = 0;
          telemetryState.lastErrorReason = null;
          staleFallbackCount = 0;
          if (isHeartbeat || telemetryState.lastHeartbeatAt === null) {
            telemetryState.lastHeartbeatAt = now;
            if (isHeartbeat) telemetryState.heartbeatCount += 1;
          }

          const nextSessionState = new Map();
          const data = snapshot(psResult, token, monitorHome, {
            now,
            botList: cachedBots,
            botHomeSessions,
            previousSessions: hasPreviousSnapshot ? previousSessions : null,
            sessionStateOut: nextSessionState,
            telemetry: currentTelemetry(now),
          });

          previousSessions.clear();
          for (const [k, v] of nextSessionState.entries()) previousSessions.set(k, v);
          hasPreviousSnapshot = true;

          // Retain newly observed real handoffs briefly so polling clients animate them once.
          recentHandoffs = recentHandoffs.filter((h) => now - h.at < cfg.handoffTtlMs);
          for (const h of data.office3d.handoffs) {
            if (!recentHandoffs.some((item) => item.id === h.id)) recentHandoffs.push(h);
          }
          data.office3d.handoffs = [...recentHandoffs];
          lastSnapshot = data;
          lastSnapshotAt = now;
          return data;
        } catch (error) {
          const reason = classifyError(error);
          const now = nowFn();
          telemetryState.consecutiveFailures += 1;
          telemetryState.lastErrorReason = reason;
          const hasFreshBackup = Boolean(
            lastSnapshot
            && (now - lastSnapshotAt) <= cfg.staleFallbackMaxAgeMs
            && telemetryState.consecutiveFailures < cfg.maxConsecutiveFailuresForFallback
            && staleFallbackCount < cfg.maxStaleFallbacks,
          );
          if (!hasFreshBackup) {
            telemetryState.readFailed = true;
          }
          logFailure('queryOrca', error, reason);
          error.dashboardReason = reason;
          throw error;
        }
      })().finally(() => { refreshInFlight = null; });
      // Prevent unhandled rejection when a caller already returned a stale fallback or heartbeat fired.
      refreshInFlight.catch(() => {});
    }
    return refreshInFlight;
  }

  async function waitWithTimeout(promise, ms) {
    let timer;
    try {
      const result = await Promise.race([
        promise.then((value) => ({ timedOut: false, value })),
        new Promise((resolveTimeout) => {
          timer = setTimeout(() => resolveTimeout({ timedOut: true }), ms);
          timer.unref?.();
        }),
      ]);
      return result;
    } finally {
      clearTimeout(timer);
    }
  }

  async function queryOrca({ isHeartbeat = false } = {}) {
    const nowCheck = nowFn();
    if (!isHeartbeat && lastSnapshot && nowCheck - lastSnapshotAt < cfg.snapshotCoalesceMs) {
      scheduleMetadataRefresh(false);
      return { data: lastSnapshot, stale: false };
    }

    const activePromise = startRefresh({ isHeartbeat });
    if (isHeartbeat) {
      const data = await activePromise;
      return { data, stale: false };
    }

    const warmEligible = canReuseSnapshot(nowCheck, { forSlowInFlight: true });
    const waitBudget = warmEligible ? cfg.requestWaitMs : cfg.coldRequestWaitMs;

    try {
      const outcome = await waitWithTimeout(activePromise, waitBudget);
      if (!outcome.timedOut) {
        return { data: outcome.value, stale: false };
      }
      const nowAfterWait = nowFn();
      if (canReuseSnapshot(nowAfterWait, { forSlowInFlight: true })) {
        staleFallbackCount += 1;
        return { data: buildStalePayload('refresh_timeout', nowAfterWait), stale: true };
      }
      telemetryState.readFailed = true;
      telemetryState.lastErrorReason = 'timeout';
      const err = new Error('Orca snapshot wait timed out');
      err.dashboardReason = 'timeout';
      throw err;
    } catch (error) {
      const reason = error?.dashboardReason ?? classifyError(error);
      const nowAfterErr = nowFn();
      if (canReuseSnapshot(nowAfterErr, { forSlowInFlight: false })) {
        staleFallbackCount += 1;
        return { data: buildStalePayload(reason, nowAfterErr), stale: true };
      }
      telemetryState.readFailed = true;
      telemetryState.lastErrorReason = reason;
      error.dashboardReason = reason;
      throw error;
    }
  }

  async function runLocalHeartbeat() {
    try {
      await queryOrca({ isHeartbeat: true });
    } catch {
      // Failure is recorded in telemetryState.
    }
  }

  const server = http.createServer(async (request, response) => {
    const site = request.headers['sec-fetch-site'];
    const address = currentAddress();
    const origin = currentOrigin();
    if (request.socket.remoteAddress !== host || request.headers.host !== address ||
        (request.headers.origin && request.headers.origin !== origin) ||
        (site && site !== 'same-origin' && site !== 'none')) {
      return send(response, 403, { error: 'forbidden' });
    }
    const pathname = new URL(request.url ?? '/', origin).pathname;
    if (request.method === 'POST' && pathname === '/control/stop') {
      const supplied = Buffer.from(request.headers['x-dashboard-token'] ?? '');
      const expected = Buffer.from(token);
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        return send(response, 403, { error: 'forbidden' });
      }
      response.setHeader('Connection', 'close');
      send(response, 200, { stopped: true });
      stop();
      return;
    }
    if (request.method !== 'GET') return send(response, 405, { error: 'method' });
    if (pathname === '/api/health') {
      return send(response, 200, { service: 'orca-ai-dashboard', telemetry: currentTelemetry() });
    }
    if (pathname === '/api/heartbeat') {
      return send(response, 200, currentTelemetry());
    }
    if (pathname === '/api/snapshot') {
      try {
        const result = await queryOrca();
        const extraHeaders = result.stale ? { 'X-Dashboard-Stale': '1' } : {};
        return send(response, 200, result.data, 'application/json; charset=utf-8', extraHeaders);
      } catch (error) {
        const reason = error?.dashboardReason ?? classifyError(error);
        return send(response, 503, {
          error: 'orca_unavailable',
          reason,
          telemetry: currentTelemetry(),
        });
      }
    }
    const asset = assets.get(pathname);
    return asset ? send(response, 200, ...asset) : send(response, 404, { error: 'not_found' });
  });

  let heartbeatTimer;

  function stop() {
    clearInterval(heartbeatTimer);
    heartbeatTimer = undefined;
    if (writeStateFile) rmSync(stateFile, { force: true });
    server.close();
    server.closeIdleConnections();
  }

  async function start() {
    await new Promise((resolveListen, rejectListen) => {
      const onError = (error) => {
        server.off('listening', onListening);
        rejectListen(error);
      };
      const onListening = () => {
        server.off('error', onError);
        boundPort = server.address().port;
        resolveListen();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(requestedPort, host);
    });
    if (writeStateFile) {
      mkdirSync(runtimeDir, { recursive: true });
      writeFileSync(stateFile, JSON.stringify({ token }), 'utf8');
    }
    if (enableHeartbeatTimer) {
      void runLocalHeartbeat();
      heartbeatTimer = setInterval(runLocalHeartbeat, cfg.heartbeatIntervalMs);
      heartbeatTimer.unref?.();
    }
    return {
      host,
      port: boundPort,
      address: currentAddress(),
      origin: currentOrigin(),
      token,
    };
  }

  return {
    server,
    start,
    stop,
    queryOrca,
    refreshBotMetadata,
    runLocalHeartbeat,
    currentTelemetry,
    getAddress: currentAddress,
    getOrigin: currentOrigin,
    getPort: () => boundPort,
    getToken: () => token,
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.DASHBOARD_PORT || DEFAULT_PORT);
  const instance = createDashboardServer({
    port,
    writeStateFile: port === DEFAULT_PORT && process.env.DASHBOARD_NO_STATE_FILE !== '1',
  });
  process.once('SIGINT', instance.stop);
  process.once('SIGTERM', instance.stop);
  instance.start().then(({ origin }) => {
    console.log(origin);
  }).catch((error) => {
    console.error(`Dashboard could not listen on ${DEFAULT_HOST}:${port} (${error.code}).`);
    process.exitCode = 1;
  });
}
