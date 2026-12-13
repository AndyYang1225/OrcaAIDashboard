import http from 'node:http';
import { execFile } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { monitoringBot, snapshot } from './snapshot.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const host = '127.0.0.1';
const port = 48765;
const address = `${host}:${port}`;
const origin = `http://${address}`;
const runtime = join(root, '.runtime');
const stateFile = join(runtime, 'control.json');
const token = randomBytes(32).toString('hex');
const exec = promisify(execFile);
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.css', ['app.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/office.css', ['office.css', 'text/css; charset=utf-8']],
  ['/office.js', ['office.js', 'text/javascript; charset=utf-8']],
  ['/office-room.svg', ['office-room.svg', 'image/svg+xml; charset=utf-8']],
  ['/crew-art.css', ['crew-art.css', 'text/css; charset=utf-8']],
  ['/crew-art.js', ['crew-art.js', 'text/javascript; charset=utf-8']],
  ['/favicon.ico', ['favicon.ico', 'image/x-icon']],
].filter(([, [file]]) => existsSync(join(root, 'web', file)))
  .map(([url, [file, type]]) => [url, [readFileSync(join(root, 'web', file)), type]]));
let inFlight;
let monitorHome;

async function getMonitorHome() {
  try {
    const { stdout } = await exec('orca.exe', ['bot', 'chats', '--bot', monitoringBot, '--environment', 'local', '--json'], {
      cwd: root, timeout: 3000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
    });
    const response = JSON.parse(stdout.replace(/^\uFEFF/, ''));
    return response.result?.chats?.find((chat) => chat.home && !chat.closed)?.id ?? null;
  } catch {
    return null;
  }
}

async function queryOrca() {
  if (!inFlight) {
    inFlight = (async () => {
      const [{ stdout }, home] = await Promise.all([
        exec('orca.exe', ['worktree', 'ps', '--environment', 'local', '--limit', '500', '--json'], {
          cwd: root, timeout: 4300, maxBuffer: 16 * 1024 * 1024, windowsHide: true,
        }),
        monitorHome ? Promise.resolve(monitorHome) : getMonitorHome(),
      ]);
      const response = JSON.parse(stdout.replace(/^\uFEFF/, ''));
      if (!response.ok) throw new Error('Orca request failed');
      monitorHome = home;
      return snapshot(response.result, token, monitorHome);
    })().finally(() => { inFlight = undefined; });
  }
  return inFlight;
}

function send(response, status, body, type = 'application/json; charset=utf-8') {
  response.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  response.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

const server = http.createServer(async (request, response) => {
  const site = request.headers['sec-fetch-site'];
  if (request.socket.remoteAddress !== host || request.headers.host !== address ||
      (request.headers.origin && request.headers.origin !== origin) ||
      (site && site !== 'same-origin' && site !== 'none')) {
    return send(response, 403, { error: 'forbidden' });
  }
  if (request.method === 'POST' && request.url === '/control/stop') {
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
  if (request.url === '/api/health') return send(response, 200, { service: 'orca-ai-dashboard' });
  if (request.url === '/api/snapshot') {
    try {
      return send(response, 200, await queryOrca());
    } catch {
      return send(response, 503, { error: 'orca_unavailable' });
    }
  }
  const asset = assets.get(request.url);
  return asset ? send(response, 200, ...asset) : send(response, 404, { error: 'not_found' });
});

function stop() {
  rmSync(stateFile, { force: true });
  server.close();
  server.closeIdleConnections();
}

process.once('SIGINT', stop);
process.once('SIGTERM', stop);
server.on('error', (error) => {
  console.error(`Dashboard could not listen on ${address} (${error.code}).`);
  process.exitCode = 1;
});
server.listen(port, host, () => {
  mkdirSync(runtime, { recursive: true });
  writeFileSync(stateFile, JSON.stringify({ token }), 'utf8');
  console.log(origin);
});
