/*
 * node office-3d-audit.mjs
 * OFFICE_WEB_DIR points at the candidate web directory. OFFICE_BROWSER overrides Chrome/Edge discovery.
 * OFFICE_AUDIT_SCREENSHOTS is an optional existing temporary directory. OFFICE_AUDIT_URL is the
 * loopback server to probe via GET only. OFFICE_AUDIT_REQUIRE_3D=1 makes pending checks fail.
 *
 * The browser runs with an isolated profile and intercepted requests. It reads only candidate
 * assets and synthetic snapshot fixtures. No application request reaches Orca or another host.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

const root = dirname(fileURLToPath(import.meta.url));
const web = resolve(process.env.OFFICE_WEB_DIR || join(root, 'web'));
const origin = 'http://office-audit.localhost';
const screenshotDir = process.env.OFFICE_AUDIT_SCREENSHOTS;
const require3D = process.env.OFFICE_AUDIT_REQUIRE_3D === '1';
const models = ['Claude', 'Codex', 'Antigravity'];
const liveOrigin = new URL(process.env.OFFICE_AUDIT_URL || 'http://127.0.0.1:48765').origin;
const privateCanary = 'OFFICE_AUDIT_PRIVATE_CANARY';
const earlier = 'OFFICE_AUDIT_REAL_BEFORE';
const later = 'OFFICE_AUDIT_REAL_AFTER';
const contentTypes = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.webp': 'image/webp',
  '.jpg': 'image/jpeg', '.json': 'application/json', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2',
};
const csp = readFileSync(join(web, '..', 'server.mjs'), 'utf8').match(/'Content-Security-Policy':\s*"([^"]+)"/)?.[1];
assert.ok(csp, 'Cannot read the candidate server CSP');
const assets = new Set(readdirSync(web, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => '/' + relative(web, join(entry.parentPath, entry.name)).replaceAll('\\', '/')));

const executable = [
  process.env.OFFICE_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((path) => path && existsSync(path));

class Browser {
  constructor() {
    assert.ok(executable, 'Chrome or Edge is required. Set OFFICE_BROWSER to its executable.');
    this.profile = mkdtempSync(join(tmpdir(), 'office-3d-audit-profile-'));
    this.child = spawn(executable, [
      '--headless=new', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check',
      '--disable-background-networking', '--disable-component-update', '--disable-extensions',
      '--disable-sync', '--disable-background-timer-throttling', '--enable-unsafe-swiftshader',
      '--mute-audio', '--user-data-dir=' + this.profile, 'about:blank',
    ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
    this.pending = new Map();
    this.sequence = 0;
    this.events = [];
    let buffer = Buffer.alloc(0);
    this.child.stdio[4].on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let end;
      while ((end = buffer.indexOf(0)) >= 0) {
        const message = JSON.parse(buffer.subarray(0, end).toString('utf8'));
        buffer = buffer.subarray(end + 1);
        if (message.method) {
          this.events.push(message);
          this.onEvent?.(message);
        }
        const pending = this.pending.get(message.id);
        if (!pending) continue;
        this.pending.delete(message.id);
        clearTimeout(pending.timer);
        if (message.error) pending.reject(Error(message.error.message));
        else pending.resolve(message.result);
      }
    });
    this.closed = new Promise((done) => {
      this.child.once('error', done);
      this.child.once('close', done);
    });
    this.closed.then(() => {
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(Error('Browser closed'));
      }
      this.pending.clear();
    });
    this.child.stdio[3].on('error', () => {});
  }

  send(method, params = {}, sessionId = this.session) {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Error('CDP timed out: ' + method));
      }, 8_000);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }

  async attach() {
    const { targetInfos } = await this.send('Target.getTargets');
    const page = targetInfos.find(({ type }) => type === 'page');
    assert.ok(page, 'No browser page');
    this.session = (await this.send('Target.attachToTarget', { targetId: page.targetId, flatten: true })).sessionId;
  }

  async evaluate(fn, ...args) {
    const result = await this.send('Runtime.evaluate', {
      expression: '(' + fn + ')(...' + JSON.stringify(args) + ')', returnByValue: true, awaitPromise: true,
    });
    assert.ok(!result.exceptionDetails, result.exceptionDetails?.exception?.description ?? result.exceptionDetails?.text);
    return result.result.value;
  }

  async until(fn, args = [], description = String(fn)) {
    const end = Date.now() + 8_000;
    while (Date.now() < end) {
      const result = await this.evaluate(fn, ...args);
      if (result) return result;
      await delay(100);
    }
    throw Error('Timed out waiting for ' + description);
  }

  async click(selector, touch = false) {
    const point = await this.evaluate((selector) => {
      const el = document.querySelector(selector);
      el?.scrollIntoView({ block: 'center', inline: 'nearest' });
      const rect = el?.getBoundingClientRect();
      if (!rect?.width || !rect.height) return null;
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      return el.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    }, selector);
    assert.ok(point, 'Control is absent or obscured: ' + selector);
    if (touch) {
      await this.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await this.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      return;
    }
    for (const type of ['mousePressed', 'mouseReleased']) {
      await this.send('Input.dispatchMouseEvent', { ...point, type, button: 'left', clickCount: 1 });
    }
  }

  async close() {
    try { await this.send('Browser.close', {}, null); } catch {}
    if (this.child.exitCode === null && this.child.signalCode === null) this.child.kill();
    await Promise.race([this.closed, delay(2_000, undefined, { ref: false })]);
    rmSync(this.profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

function fixture(label) {
  const now = Date.now();
  const states = label === earlier ? ['idle', 'waiting', 'working'] : ['working', 'idle', 'done'];
  const agents = models.map((model, i) => ({
    model: model.toLowerCase(), status: states[i], task: label + '_' + model,
    progress: 'Synthetic audit data', bot: 'B0000001', updatedAt: now, startedAt: now,
  }));
  const keys = ['working', 'waiting', 'done', 'idle', 'error', 'expired'];
  const counts = (list) => Object.fromEntries(keys.map((key) => [key, list.filter(({ status }) => status === key).length]));
  const employees = agents.map((agent, i) => ({
    key: agent.model, name: models[i], shortLabel: i === 2 ? 'AGY' : models[i], fullName: models[i] + ' · AI 員工',
    status: agent.status, activeDepartment: /working|waiting/.test(agent.status) ? 'ops' : null,
    workExpired: false, counts: { total: 1, ...counts([agent]) }, tasks: [{ ...agent, department: 'ops', workspace: 'A1B2C3D4' }],
  }));
  const known = [
    ['ops', 'AI工具視覺化', '營運主管', '#2a9d8f', 'tablet'],
    ['vision', '遊戲訓練', '視覺研發', '#e76f51', 'gamepad'],
    ['game', 'PoeSurvivor', '遊戲開發', '#38b28b', 'astrolabe'],
  ];
  const departments = known.map(([key, name, shortLabel, color, prop]) => ({
    key, name, shortLabel, fullName: name + '主管', zoneLabel: name + ' · ' + shortLabel, role: shortLabel, prop,
    color, accentColor: color, colorSource: 'assumed', configured: true, paused: false,
    status: key === 'ops' ? 'working' : 'idle', counts: { total: 0, ...counts([]) },
    botAlias: null, tasks: [],
  }));
  return {
    sampledAt: now, partial: false,
    workspaces: [{
      id: 'A1B2C3D4', section: 'project', updatedAt: now, bots: ['B0000001'],
      path: 'C:/Users/' + privateCanary + '/workspace',
      agents: agents.map((agent) => ({ ...agent, orcaSessionId: privateCanary + '_session' })),
    }],
    office3d: {
      workExpiryMs: 600_000, heartbeatIntervalMs: 300_000, signalAlertThresholdMs: 2_700_000,
      quotaSource: null, departments, employees, handoffs: [],
      stats: { totalAgents: agents.length, ...counts(agents), activeWorkspaces: 1, partial: false },
      telemetry: { lastSignalAt: now, lastHeartbeatAt: now, heartbeatCount: 1, signalAgeMs: 0,
        readFailed: false, alertActive: false, signalStale: false },
    },
  };
}

function installProbes(canary) {
  const audit = { writes: [], contexts: new WeakMap() };
  Object.defineProperty(window, '__officeAudit', { value: audit });
  addEventListener('securitypolicyviolation', (event) => {
    window.__officeAuditReport('CSP: ' + event.effectiveDirective + ' ' + event.blockedURI);
  });
  const observer = new MutationObserver((changes) => {
    const leaked = changes.some(({ type, target, attributeName, addedNodes }) => {
      if (type === 'attributes') return target.getAttribute(attributeName)?.includes(canary);
      if (type === 'characterData') return target.data.includes(canary);
      return [...addedNodes].some((node) => (node.outerHTML ?? node.textContent)?.includes(canary));
    });
    if (leaked) {
      window.__officeAuditReport('Raw workspace path or session ID leaked into DOM');
      observer.disconnect();
    }
  });
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  const watch = (prototype, methods) => {
    for (const method of methods) {
      const original = prototype?.[method];
      if (typeof original !== 'function') continue;
      prototype[method] = function (...args) {
        const operation = prototype.constructor.name + '.' + method;
        audit.writes.push(operation);
        window.__officeAuditReport('Storage: ' + operation);
        return original.apply(this, args);
      };
    }
  };
  watch(Storage.prototype, ['setItem', 'removeItem', 'clear']);
  watch(IDBFactory.prototype, ['deleteDatabase']);
  watch(IDBDatabase.prototype, ['createObjectStore', 'deleteObjectStore']);
  watch(IDBObjectStore.prototype, ['add', 'put', 'delete', 'clear']);
  watch(CacheStorage.prototype, ['open', 'delete']);
  watch(Cache.prototype, ['add', 'addAll', 'put', 'delete']);
  watch(navigator.serviceWorker && ServiceWorkerContainer.prototype, ['register']);
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (...args) {
    const context = getContext.apply(this, args);
    if (context) audit.contexts.set(this, { type: args[0], context });
    return context;
  };
}

async function storage(browser) {
  return browser.evaluate(async () => ({
    local: Object.entries(localStorage).sort(), session: Object.entries(sessionStorage).sort(),
    cookies: document.cookie, databases: await indexedDB.databases(), cache: await caches.keys(),
    workers: (await navigator.serviceWorker.getRegistrations()).map(({ scope }) => scope),
  }));
}

async function shot(browser, file, selector) {
  let clip;
  if (selector) {
    clip = await browser.evaluate((selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { x: rect.x + scrollX, y: rect.y + scrollY, width: rect.width, height: rect.height, scale: 1 };
    }, selector);
  }
  const { data } = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip });
  const bytes = Buffer.from(data, 'base64');
  if (screenshotDir) writeFileSync(join(screenshotDir, file + '.png'), bytes);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20),
    hash: createHash('sha256').update(bytes).digest('hex').slice(0, 16) };
}

const shown = (selector) => {
  const element = document.querySelector(selector);
  return Boolean(element?.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
};
const modeControl = (mode) => {
  const labels = {
    three: /\b3\s*D\b/i, two: /\b2\s*D\b/i,
    start: /simulate\s*work|模擬工作|開始模擬/i,
    stop: /stop\s*simulat|exit\s*simulat|end\s*simulat|return\s*to\s*live|停止模擬|退出模擬|結束模擬|恢復即時/i,
  };
  const controls = [...document.querySelectorAll('button, a[href], [role=button], [role=tab], [role=switch], input[type=checkbox], label')];
  const matching = controls.find((el) => el.checkVisibility() &&
    labels[mode].test([el.textContent, el.getAttribute('aria-label'), el.title].join(' ')));
  if (!matching) return null;
  matching.setAttribute('data-office-audit-control', mode);
  return '[data-office-audit-control="' + mode + '"]';
};

const demoSignal = () => {
  const elements = [...document.querySelectorAll('button, [role="status"], [data-simulating], [data-mode], [id*=simulat], [class*=simulat]')];
  return elements.some((el) => el.checkVisibility() && (
    /^(true|simulation|simulate|demo)$/.test(el.dataset.simulating ?? el.dataset.mode ?? '') ||
    /stop\s*simulat|exit\s*simulat|end\s*simulat|simulation\s*(mode|active|on)|demo\s*mode|停止模擬|退出模擬|結束模擬|模擬中|模擬模式/i.test(el.innerText ?? el.textContent) ||
    (el.getAttribute('aria-pressed') === 'true' && /simulate|模擬/i.test(el.textContent))
  ));
};

const canvases = () => [...document.querySelectorAll('canvas')].filter((el) => el.checkVisibility())
  .map((el) => {
    const rect = el.getBoundingClientRect();
    const probe = window.__officeAudit.contexts.get(el);
    return { css: [rect.width, rect.height], rect: [rect.left, rect.right],
      backing: [el.width, el.height], dpr: devicePixelRatio, context: probe?.type ?? null,
      buffer: probe?.context.drawingBufferWidth ? [probe.context.drawingBufferWidth, probe.context.drawingBufferHeight] : null };
  });

const sceneState = () => window.__office3dDebug?.getState();
const viewportGeometry = () => ({ inner: innerWidth, client: document.documentElement.clientWidth,
  scroll: document.documentElement.scrollWidth });

function readNameplates() {
  const stage = document.querySelector('.office3d-labels').getBoundingClientRect();
  return Object.fromEntries([...document.querySelectorAll('.office3d-nameplate')].map((el) => {
    const rect = el.getBoundingClientRect();
    return [el.dataset.actor, {
      label: el.querySelector('.np-short').textContent, status: el.dataset.status,
      x: rect.x - stage.x, y: rect.y - stage.y, width: rect.width, height: rect.height,
      visible: el.checkVisibility() && rect.left >= stage.left && rect.top >= stage.top &&
        rect.right <= stage.right && rect.bottom <= stage.bottom,
    }];
  }));
}

function assertResolution(canvas) {
  assert.equal(canvas.context, 'webgl2');
  assert.ok(canvas.css.every((value) => value >= 24), 'Canvas is too small');
  assert.deepEqual(canvas.buffer, canvas.backing, 'GPU drawing buffer differs from canvas backing store');
  for (const [index, cssPixels] of canvas.css.entries()) {
    assert.ok(Math.abs(canvas.backing[index] - Math.floor(cssPixels) * canvas.dpr) <= 1,
      `Canvas backing store is not at native DPR: CSS ${canvas.css.join('×')}, DPR ${canvas.dpr}, backing ${canvas.backing.join('×')}`);
  }
}

function pending(t, reason) {
  if (require3D) assert.fail(reason);
  t.skip(reason);
}

async function liveProbe(path) {
  const url = new URL(liveOrigin);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Live probe requires loopback');
  let response;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      response = await fetch(new URL(path, url), { signal: AbortSignal.timeout(4_000), redirect: 'manual' });
      break;
    } catch (error) {
      const code = error.cause?.code;
      if (attempt === 5 || !['ECONNREFUSED', 'ECONNRESET', 'UND_ERR_SOCKET'].includes(code)) {
        throw Error('GET ' + path + ' could not connect to the loopback dashboard (' + (code ?? error.message) + ')', { cause: error });
      }
      await delay(500);
    }
  }
  const result = { status: response.status, type: response.headers.get('content-type'), csp: response.headers.get('content-security-policy') };
  await response.body?.cancel();
  return result;
}

test('served root and direct simulation URL', async (t) => {
  const normal = await liveProbe('/');
  const simulation = await liveProbe('/?simulate=1');
  t.diagnostic(JSON.stringify({ normal, simulation }));
  assert.equal(normal.status, 200, 'GET /');
  assert.equal(simulation.status, 200, 'Repro: GET /?simulate=1 must serve the dashboard');
  assert.match(simulation.type, /text\/html/);
  assert.equal(simulation.csp, normal.csp);
});

test('isolated dashboard browser audit', { timeout: 105_000 }, async (t) => {
  const browser = new Browser();
  const violations = new Set();
  const requests = new Map();
  const simulationWrites = new Set();
  let apiReads = 0;
  let label = earlier;
  let activeSimulation = null;
  let three;

  async function route({ requestId, request }) {
    const { method, url: address } = request;
    const url = new URL(address);
    const path = decodeURIComponent(url.pathname);
    const key = method + ' ' + url.origin + path;
    requests.set(key, (requests.get(key) ?? 0) + 1);
    const isDocument = path === '/';
    const isSnapshot = path === '/api/snapshot';
    const isTelemetry = ['/api/health', '/api/heartbeat'].includes(path);
    const expectedQuery = !url.search || (isDocument && url.search === '?simulate=1');
    if (method !== 'GET' || url.origin !== origin || !expectedQuery || !(isDocument || isSnapshot || isTelemetry || assets.has(path))) {
      violations.add('Unexpected request blocked: ' + key + (url.search ? ' [query present]' : ''));
      return browser.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
    }
    if (isSnapshot) {
      apiReads++;
      if (activeSimulation) activeSimulation.reads++;
    }
    const file = isDocument ? '/index.html' : path;
    let body;
    if (isSnapshot || isTelemetry) {
      const data = fixture(label);
      const telemetry = data.office3d.telemetry;
      body = Buffer.from(JSON.stringify(isSnapshot ? data : path === '/api/heartbeat' ? telemetry : { service: 'orca-ai-dashboard', telemetry }));
    } else {
      body = readFileSync(join(web, '.' + file));
    }
    const headers = { 'Content-Type': isSnapshot || isTelemetry ? 'application/json' : contentTypes[extname(file)] ?? 'application/octet-stream',
      'Content-Security-Policy': csp, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' };
    await browser.send('Fetch.fulfillRequest', { requestId, responseCode: 200, body: body.toString('base64'),
      responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })) });
  }

  async function navigate(path = '/') {
    await browser.send('Page.navigate', { url: origin + path });
    await browser.until(() => document.readyState === 'complete' && location.hostname === 'office-audit.localhost');
  }

  async function selectThree() {
    if ((await browser.evaluate(canvases)).length) return;
    const control = await browser.evaluate(modeControl, 'three');
    assert.ok(control, 'Visible 3D switch missing');
    await browser.click(control);
    await browser.until(() => [...document.querySelectorAll('canvas')].some((canvas) => canvas.checkVisibility()),
      [], 'visible 3D canvas');
  }

  async function checkRealTable(expected) {
    if (!await browser.evaluate(shown, '#table-view')) await browser.click('#show-table');
    await browser.until((token) => document.querySelector('#workspace-rows')?.innerText.includes(token), [expected], expected);
    const rows = await browser.evaluate(() => [...document.querySelectorAll('#workspace-rows .summary strong')].map((el) => el.textContent));
    assert.deepEqual(rows, models.map((model) => expected + '_' + model));
  }

  async function checkNoWrites(before, context) {
    assert.deepEqual(await storage(browser), before, context + ' changed browser storage');
    assert.deepEqual(await browser.evaluate(() => window.__officeAudit.writes), [], context + ' called persistent write APIs');
    assert.deepEqual([...simulationWrites], [], context + ' called persistent write APIs across navigation');
    assert.deepEqual([...violations], [], context + ' attempted an unexpected request');
  }

  async function size(t, width, height, deviceScaleFactor, mobile) {
    await browser.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile });
    await browser.until((w, dpr) => innerWidth === w && devicePixelRatio === dpr, [width, deviceScaleFactor]);
    await delay(400);
    const visible = await browser.evaluate(canvases);
    assert.ok(visible.length, '3D canvas disappeared');
    assert.ok(visible.some(({ context }) => /^webgl2?$/.test(context)), '3D view has no active WebGL canvas');
    t.diagnostic(JSON.stringify({ viewport: [width, height], canvases: visible }));
    t.diagnostic(JSON.stringify(await shot(browser, mobile ? '3d-mobile-dpr3' : '3d-desktop-dpr2')));
    const page = await browser.evaluate(viewportGeometry);
    assert.equal(page.inner, width);
    assert.equal(page.scroll, page.client, 'Page overflows horizontally');
    for (const canvas of visible) {
      assert.ok(canvas.rect[0] >= -1 && canvas.rect[1] <= width + 1, 'Canvas clips horizontally');
      assertResolution(canvas);
    }
  }

  try {
    await browser.attach();
    browser.onEvent = ({ method, params }) => {
      if (method === 'Fetch.requestPaused') route(params).catch((error) => violations.add(error.message));
      if (method === 'Network.webSocketCreated') violations.add('Unexpected WebSocket: ' + new URL(params.url).origin);
      if (method === 'Network.webTransportCreated') violations.add('Unexpected WebTransport: ' + new URL(params.url).origin);
      if (method === 'Runtime.bindingCalled' && params.name === '__officeAuditReport') {
        if (params.payload.startsWith('Storage: ')) {
          if (activeSimulation) simulationWrites.add(params.payload);
        } else {
          violations.add(params.payload);
        }
      }
    };
    for (const domain of ['Page', 'Network', 'Runtime']) await browser.send(domain + '.enable');
    await browser.send('Network.setBypassServiceWorker', { bypass: true });
    await browser.send('Runtime.addBinding', { name: '__officeAuditReport' });
    await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + installProbes + ')(' + JSON.stringify(privateCanary) + ')' });
    await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await navigate();

    await t.test('2D roster, detail, table filters and return', async () => {
      if (!await browser.evaluate(shown, '#office-characters')) {
        const control = await browser.evaluate(modeControl, 'two');
        if (control) await browser.click(control);
      }
      await browser.until(() => document.querySelector('#connection')?.dataset.state === 'online');
      const states = await browser.evaluate(() => [...document.querySelectorAll('#office-characters [data-model]')]
        .map(({ dataset }) => [dataset.model, dataset.status]));
      assert.deepEqual(states, [['claude', 'idle'], ['codex', 'waiting'], ['antigravity', 'working']]);
      assert.ok(await browser.evaluate(shown, '#office-characters'));
      await shot(browser, '2d-desktop');
      await browser.click('#office-characters [data-model=claude]');
      assert.match(await browser.evaluate(() => document.querySelector('#office-detail[open]')?.innerText), /OFFICE_AUDIT_REAL_BEFORE_Claude/);
      await browser.click('#detail-table');
      assert.equal(await browser.evaluate(() => document.querySelector('#model').value), 'claude');
      assert.equal(await browser.evaluate(() => document.querySelectorAll('#workspace-rows .summary').length), 1);
      await browser.evaluate(() => {
        const filter = document.querySelector('#model');
        filter.value = '';
        filter.dispatchEvent(new Event('change'));
      });
      await checkRealTable(earlier);
      await shot(browser, 'table-desktop');
      await browser.click('#show-office');
      assert.ok(await browser.evaluate(shown, '#office-view'));
      assert.ok(!await browser.evaluate(shown, '#table-view'));
    });

    await t.test('2D and table fit mobile', async () => {
      await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
      try {
        assert.equal(await browser.evaluate(() => document.documentElement.scrollWidth), 390);
        await shot(browser, '2d-mobile');
        await checkRealTable(earlier);
        assert.equal(await browser.evaluate(() => document.documentElement.scrollWidth), 390);
        await shot(browser, 'table-mobile');
        await browser.click('#show-office');
      } finally {
        await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
      }
    });

    await t.test('switch 2D → 3D → table → office → 2D', async (t) => {
      three = await browser.evaluate(modeControl, 'three');
      if (!three) return pending(t, 'No visible 3D switch in candidate assets');
      await selectThree();
      assert.ok(!await browser.evaluate(shown, '.office-room'), '2D room visible behind 3D');
      await checkRealTable(earlier);
      assert.deepEqual(await browser.evaluate(canvases), [], '3D scene visible in table view');
      await browser.click('#show-office');
      const two = await browser.evaluate(modeControl, 'two');
      assert.ok(two, 'No visible 2D switch');
      await browser.click(two);
      assert.ok(await browser.evaluate(shown, '.office-room'));
      assert.deepEqual(await browser.evaluate(canvases), [], '3D scene visible in 2D view');
    });

    await t.test('desktop layout and native resolution', async (t) => {
      if (!three) return pending(t, '3D view unavailable');
      await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 2, mobile: false });
      await navigate();
      await selectThree();
      await size(t, 1440, 1000, 2, false);
    });

    await t.test('desktop native resolution after a DPR-only change', async (t) => {
      if (!three) return pending(t, '3D view unavailable');
      await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
      await navigate();
      await selectThree();
      await browser.until(() => document.querySelector('#connection').dataset.state === 'online');
      const before = await browser.evaluate(canvases);
      await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 2, mobile: false });
      await browser.until(() => devicePixelRatio === 2);
      await delay(1_000);
      const after = await browser.evaluate(canvases);
      t.diagnostic(JSON.stringify({ before, after }));
      await shot(browser, '3d-desktop-after-dpr-change');
      assert.equal(after.length, 1);
      assertResolution(after[0]);
    });

    await t.test('mobile layout and native resolution', async (t) => {
      if (!three) return pending(t, '3D view unavailable');
      await selectThree();
      await size(t, 390, 844, 3, true);
    });

    await t.test('idle Claude and projected nameplates one second apart', async (t) => {
      if (!three) return pending(t, '3D view unavailable');
      await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
      await navigate();
      await selectThree();
      await browser.until(() => {
        const claude = window.__office3dDebug?.getState().actors.claude;
        return claude?.status === 'idle' && !claude.walking &&
          document.querySelector('.office3d-nameplate[data-actor=claude]')?.style.transform;
      });
      const namesAtStart = await browser.evaluate(readNameplates);
      const actorAtStart = (await browser.evaluate(sceneState)).actors.claude;
      const start = Date.now();
      const first = await shot(browser, '3d-idle-nameplates-t0', '.office3d-shell');
      await delay(Math.max(0, start + 1_000 - Date.now()));
      const namesAtEnd = await browser.evaluate(readNameplates);
      const actorAtEnd = (await browser.evaluate(sceneState)).actors.claude;
      const intervalMs = Date.now() - start;
      const second = await shot(browser, '3d-idle-nameplates-t1', '.office3d-shell');
      t.diagnostic(JSON.stringify({ intervalMs, first, second, actorAtStart, actorAtEnd,
        claudeNameplateAtStart: namesAtStart.claude, claudeNameplateAtEnd: namesAtEnd.claude }));
      assert.deepEqual(actorAtStart, { status: 'idle', mode: 'lounge', pos: actorAtStart.pos, walking: false, handoff: false });
      assert.deepEqual(actorAtEnd, actorAtStart, 'Idle actor moved in the lounge');
      assert.deepEqual(namesAtEnd.claude, namesAtStart.claude, 'Idle actor nameplate moved independently');
      const ids = ['antigravity', 'claude', 'codex', 'game', 'ops', 'vision'];
      for (const plates of [namesAtStart, namesAtEnd]) {
        assert.deepEqual(Object.keys(plates).sort(), ids);
        for (const key of ids) assert.ok(plates[key].visible, 'Nameplate clipped or hidden: ' + key);
        assert.equal(plates.claude.label, 'Claude');
        assert.equal(plates.claude.status, 'idle');
      }
    });

    for (const entry of ['button', 'query']) {
      await t.test(entry + ' simulation preserves storage, requests and real snapshot', async (t) => {
        label = earlier;
        await navigate();
        await browser.until(() => document.querySelector('#connection')?.dataset.state === 'online');
        if (three) await selectThree();
        const control = await browser.evaluate(modeControl, 'start');
        if (entry === 'button' && !control && !three) return pending(t, 'Simulation control unavailable');
        if (entry === 'query' && !control && !three) {
          await navigate('/?simulate=1');
          if (!await browser.evaluate(demoSignal)) {
            return pending(t, 'Candidate frontend has no simulation UI or active indication on direct entry');
          }
          await navigate();
        }
        const before = await storage(browser);
        await browser.evaluate(() => { window.__officeAudit.writes.length = 0; });
        simulationWrites.clear();
        activeSimulation = { reads: 0 };
        try {
          if (entry === 'button') {
            const start = await browser.evaluate(modeControl, 'start');
            assert.ok(start, 'Simulate Work button missing');
            await browser.click(start);
          } else {
            await navigate('/?simulate=1');
          }
          await browser.until(demoSignal, [], 'visible simulation indication');
          await browser.until(() => [...document.querySelectorAll('canvas')].some((el) => el.checkVisibility()), [],
            'visible 3D scene in simulation');
          assert.equal((await browser.evaluate(sceneState)).isSimulation, true);
          assert.equal((await browser.evaluate(sceneState)).actors.claude.status, 'working', 'Demo should replace the idle fixture pose');
          assert.equal(await browser.evaluate(() => new URL(location.href).searchParams.get('simulate')), '1');
          await shot(browser, '3d-simulation-' + entry);
          await checkRealTable(earlier);
          await selectThree();
          const readsBeforeChange = activeSimulation.reads;
          label = later;
          await browser.until(() => document.querySelector('.office3d-nameplate[data-actor=claude]')?.dataset.status === 'waiting', [],
            'next scripted simulation phase');
          assert.ok(activeSimulation.reads > readsBeforeChange, 'No real snapshot refreshed while the demo ran');
          await checkNoWrites(before, entry + ' simulation');
          t.diagnostic('Read-only snapshot polls during simulation: ' + activeSimulation.reads);
          const stop = await browser.evaluate(modeControl, 'stop') || await browser.evaluate(modeControl, 'start');
          assert.ok(stop, 'Simulation has no visible exit control');
          await browser.click(stop);
          await browser.until(() => !document.querySelector('[aria-pressed="true"][data-office-audit-control=start]'));
          assert.equal(await browser.evaluate(demoSignal), false, 'Simulation indication remains after exit');
          assert.equal(await browser.evaluate(() => new URL(location.href).searchParams.has('simulate')), false,
            'Exit leaves simulate=1 in the URL');
          await browser.until(() => {
            const scene = window.__office3dDebug?.getState();
            return scene?.isSimulation === false && scene.actors.claude.status === 'working' &&
              scene.actors.codex.status === 'idle' && scene.actors.antigravity.status === 'done';
          }, [], '3D actors restored from latest real snapshot');
          await checkRealTable(later);
          await checkNoWrites(before, entry + ' simulation exit');
          await navigate();
          await checkRealTable(later);
          assert.equal(await browser.evaluate(demoSignal), false, 'Simulation persisted into clean navigation');
          await checkNoWrites(before, entry + ' simulation clean navigation');
        } finally {
          activeSimulation = null;
        }
      });
    }

    await t.test('privacy and external requests', async (t) => {
      const notes = browser.events.filter(({ method }) => method === 'Runtime.exceptionThrown');
      const leaked = await browser.evaluate((canary) => document.documentElement.outerHTML.includes(canary), privateCanary);
      t.diagnostic(JSON.stringify({ apiReads, requests: Object.fromEntries(requests) }));
      assert.ok(apiReads > 0, 'No snapshot actually exercised');
      assert.equal(leaked, false, 'Raw workspace path or session ID leaked into DOM');
      assert.deepEqual([...violations], []);
      assert.deepEqual(notes.map(({ params }) => params.exceptionDetails.exception?.description ?? params.exceptionDetails.text), []);
    });
  } finally {
    await browser.close();
  }
});

test('real loopback dashboard in Chromium', { timeout: 65_000 }, async (t) => {
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(liveOrigin).hostname));
  const browser = new Browser();
  const requests = new Map();
  const unexpected = [];
  const errors = [];
  const writes = [];
  const snapshotRequests = new Set();
  const snapshotChecks = [];
  const snapshots = [];
  let auditingSimulation = false;
  let mobileSimulationPlates;

  function validateSnapshot(data) {
    const alias = /^[A-F0-9]{8}$/;
    const text = JSON.stringify(data);
    assert.ok(!/(?:"(?:orcaSessionId|paneKey|worktreeId|taskTitle|rawPrompt|transcript|cwd|path)"|[A-Z]:\\\\Users\\\\|\/home\/[^/]+\/|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})/i.test(text),
      'Snapshot contains a raw identifier, title, transcript field, or local path');
    for (const w of data.workspaces) {
      assert.ok(alias.test(w.id) && w.bots.every((id) => alias.test(id)), 'Workspace IDs and bot IDs must be pseudonyms');
      assert.ok(w.agents.every(({ bot }) => bot == null || alias.test(bot)), 'Agent bot ID is not a pseudonym');
    }
    const office = data.office3d;
    for (const actor of [...office.employees, ...office.departments]) {
      if (actor.botAlias != null) assert.ok(alias.test(actor.botAlias), 'Department bot ID is not a pseudonym');
      assert.ok(actor.tasks.every(({ id, workspaceId }) => alias.test(id) && alias.test(workspaceId)), '3D tasks expose a raw ID');
    }
    assert.ok(office.handoffs.every(({ id }) => alias.test(id)), '3D handoff IDs must be pseudonyms');
    snapshots.push(Object.fromEntries([...office.employees, ...office.departments].map(({ key, status }) => [key, status])));
  }

  async function liveNavigate(path = '/') {
    await browser.send('Page.navigate', { url: liveOrigin + path });
    await browser.until((path) => location.pathname + location.search === path &&
      Boolean(window.__office3dDebug && document.querySelector('#office-3d-view canvas')), [path], path + ' 3D');
    await browser.until(() => document.querySelector('#connection').dataset.state === 'online', [], 'live snapshot');
  }

  async function inspectViewport(t, width, dpr, name) {
    const visible = await browser.evaluate(canvases);
    const page = await browser.evaluate(viewportGeometry);
    t.diagnostic(JSON.stringify({ viewport: width, page, canvas: visible }));
    await shot(browser, name);
    assert.equal(page.inner, width);
    assert.equal(page.scroll, page.client, 'Live page has horizontal overflow');
    assert.equal(visible.length, 1);
    assert.equal(visible[0].dpr, dpr);
    assert.ok(visible[0].rect[0] >= -1 && visible[0].rect[1] <= width + 1, 'Live canvas clips horizontally');
    assertResolution(visible[0]);
  }

  async function verifySimulationEntryExit(entry, touch = false) {
    const beforeStorage = await storage(browser);
    const beforeWrites = writes.length;
    auditingSimulation = true;
    try {
      if (entry === 'query') await liveNavigate('/?simulate=1');
      else await browser.click('#sim-toggle-btn', touch);
      await browser.until(() => window.__office3dDebug.getState().isSimulation && !document.querySelector('#office3d-sim-badge').hidden);
      assert.equal(await browser.evaluate(() => new URL(location.href).searchParams.get('simulate')), '1');
      if (touch) {
        await delay(750);
        mobileSimulationPlates = await browser.evaluate(readNameplates);
      }
      await shot(browser, 'live-simulation-' + entry);
      await browser.click('#office3d-sim-exit', touch);
      await browser.until(() => !window.__office3dDebug.getState().isSimulation && document.querySelector('#office3d-sim-badge').hidden);
      assert.equal(await browser.evaluate(() => new URL(location.href).searchParams.has('simulate')), false);
      const state = await browser.evaluate(sceneState);
      await Promise.all(snapshotChecks);
      assert.ok(snapshots.length > 0 && Object.entries(snapshots.at(-1))
        .every(([key, status]) => state.actors[key]?.status === status), 'Actors did not restore to last live snapshot');
      assert.deepEqual(await storage(browser), beforeStorage);
      assert.equal(writes.length, beforeWrites, 'Simulation wrote to persistent client storage');
      await shot(browser, 'live-after-exit-' + entry);
    } finally {
      auditingSimulation = false;
    }
  }

  try {
    await browser.attach();
    browser.onEvent = ({ method, params }) => {
      if (method === 'Fetch.requestPaused') {
        const { requestId, request } = params;
        const url = new URL(request.url);
        const entry = request.method + ' ' + url.origin + url.pathname;
        requests.set(entry, (requests.get(entry) ?? 0) + 1);
        const read = request.method === 'GET' && url.origin === liveOrigin &&
          (!url.search || (url.pathname === '/' && url.search === '?simulate=1')) &&
          (url.pathname === '/' || assets.has(url.pathname) || ['/api/snapshot', '/api/health', '/api/heartbeat'].includes(url.pathname));
        if (!read) unexpected.push(entry);
        browser.send(read ? 'Fetch.continueRequest' : 'Fetch.failRequest',
          read ? { requestId } : { requestId, errorReason: 'BlockedByClient' }).catch((error) => errors.push(error.message));
      }
      if (method === 'Runtime.exceptionThrown') errors.push('Uncaught exception on live dashboard');
      if (method === 'Network.webSocketCreated' || method === 'Network.webTransportCreated') unexpected.push(method);
      if (method === 'Runtime.bindingCalled' && params.name === '__officeAuditReport') {
        if (params.payload.startsWith('Storage: ')) {
          if (auditingSimulation) writes.push(params.payload);
        } else errors.push(params.payload);
      }
      if (method === 'Network.responseReceived' && params.response.url === liveOrigin + '/api/snapshot') {
        if (params.response.status === 200) snapshotRequests.add(params.requestId);
      }
      if (method === 'Network.loadingFinished' && snapshotRequests.delete(params.requestId)) {
        snapshotChecks.push(browser.send('Network.getResponseBody', { requestId: params.requestId }).then(({ body, base64Encoded }) => {
          validateSnapshot(JSON.parse(base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body));
        }).catch((error) => errors.push(error.message)));
      }
    };
    for (const domain of ['Page', 'Network', 'Runtime']) await browser.send(domain + '.enable');
    await browser.send('Network.setBypassServiceWorker', { bypass: true });
    await browser.send('Runtime.addBinding', { name: '__officeAuditReport' });
    await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + installProbes + ')(' + JSON.stringify(privateCanary) + ')' });
    await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });

    await t.test('live desktop at DPR 2 and direct simulation exit', async (t) => {
      await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 2, mobile: false });
      await liveNavigate();
      await inspectViewport(t, 1440, 2, 'live-desktop-dpr2');
      const idle = Object.entries((await browser.evaluate(sceneState)).actors)
        .find(([, actor]) => actor.status === 'idle' && actor.mode === 'lounge' && !actor.walking);
      if (idle) {
        const [id, actor] = idle;
        const start = Date.now();
        const nameplate = (await browser.evaluate(readNameplates))[id];
        await shot(browser, 'live-idle-t0', '.office3d-shell');
        await delay(Math.max(0, start + 1_000 - Date.now()));
        const after = (await browser.evaluate(sceneState)).actors[id];
        const afterNameplate = (await browser.evaluate(readNameplates))[id];
        const intervalMs = Date.now() - start;
        await shot(browser, 'live-idle-t1', '.office3d-shell');
        t.diagnostic(JSON.stringify({ idleActor: id, intervalMs, initial: actor, after, nameplate, afterNameplate }));
        assert.deepEqual(after, actor, 'The live idle actor did not stay seated');
        assert.deepEqual(afterNameplate, nameplate, 'The live idle nameplate shifted');
      } else {
        t.diagnostic('No currently idle live actor. The separate isolated check supplies the deterministic idle pair.');
      }
      const plate = '.office3d-nameplate[data-actor=claude]';
      await browser.until(() => document.querySelector('.office3d-nameplate[data-actor=claude]')?.style.transform);
      await browser.click(plate);
      await browser.until(() => document.querySelector('#office-detail[open]'));
      assert.match(await browser.evaluate(() => document.querySelector('#detail-title').textContent), /Claude/);
      await browser.click('#detail-close');
      await verifySimulationEntryExit('query');
    });

    await t.test('live mobile at DPR 3 and Simulate Work via touch', async (t) => {
      await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
      await browser.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
      await liveNavigate();
      await inspectViewport(t, 390, 3, 'live-mobile-dpr3');
      await verifySimulationEntryExit('button', true);
    });

    await t.test('live mobile simulation overview keeps nameplates inside the stage', (t) => {
      assert.equal(Object.keys(mobileSimulationPlates ?? {}).length, 6, 'No mobile simulation nameplate evidence');
      const clipped = Object.entries(mobileSimulationPlates).filter(([, plate]) => !plate.visible);
      t.diagnostic(JSON.stringify({ clipped: Object.fromEntries(clipped) }));
      assert.deepEqual(clipped.map(([id]) => id), [], 'Actor nameplates are clipped in the default mobile overview');
    });

    await t.test('live network and snapshot privacy', async (t) => {
      await Promise.all(snapshotChecks);
      t.diagnostic(JSON.stringify({ readOnlyRequests: Object.fromEntries(requests), snapshotsValidated: snapshots.length }));
      assert.ok(snapshots.length > 0, 'No real snapshot inspected');
      assert.deepEqual(unexpected, []);
      assert.deepEqual(writes, []);
      assert.deepEqual(errors, []);
    });
  } finally {
    await browser.close();
  }
});
