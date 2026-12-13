/*
 * Regression tests for the 3D office review items M1 and M2.
 *   M1: closing a 3D detail (×, Esc, table button) must not leave a 3D origin behind that
 *       hijacks the next 2D detail's "在工作區表格查看" button.
 *   M2: working AI employees with no known department sit at their own chair on the shared
 *       bench (共用工作區 · 未歸屬部門) instead of the ops glass office.
 *
 * Run: node --test office-3d-unassigned.test.mjs
 *   OFFICE_WEB_DIR  candidate web directory with a built office-3d.js (default ./web)
 *   OFFICE_BROWSER  Chrome/Edge executable override
 *
 * Isolation: the browser uses a temporary profile and every request is intercepted. Assets come
 * from OFFICE_WEB_DIR and /api/snapshot from a synthetic fixture; nothing reaches Orca, the
 * dashboard server or any other host.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { snapshot } from './snapshot.mjs';
import { LOUNGE_SEATS, SHARED_STATION, UNASSIGNED_DEPARTMENT, WORK_STATIONS } from './src/office3d/constants.js';
import {
  ACTOR_CLEARANCE, planWaypoints, pointToSegment, resolveSeat, routeIsClear, workSeatsFor,
} from './src/office3d/seating.js';

const root = dirname(fileURLToPath(import.meta.url));
const web = resolve(process.env.OFFICE_WEB_DIR || join(root, 'web'));
const origin = 'http://office-regression.localhost';
const employees = ['claude', 'codex', 'antigravity'];
const departments = Object.keys(WORK_STATIONS);
const bots = departments;

// ---------- Synthetic Orca data ----------

function agent(id, type, overrides = {}) {
  return { orcaSessionId: id, paneKey: `${id}-pane`, agentType: type, state: 'working', updatedAt: Date.now(), ...overrides };
}

// Claude and Codex work in a project no known Bot owns; Antigravity works in PoeSurvivor's home.
function fixture(now = Date.now()) {
  return snapshot({
    worktrees: [
      { worktreeId: 'loose-project', workspaceKind: 'git', lastActivityAt: now,
        agents: [agent('loose-claude', 'claude', { updatedAt: now }), agent('loose-codex', 'codex', { updatedAt: now })] },
      { worktreeId: 'poe-home', workspaceKind: 'folder-workspace', creatorProvenance: { kind: 'host' }, bot: 'PoeSurvivor',
        lastActivityAt: now, agents: [agent('poe-agy', 'antigravity', { updatedAt: now })] },
    ],
  }, 'regression-key', null, { now, botList: [] });
}

// ---------- M2: pure seating and snapshot ----------

test('M2 snapshot reports unowned active work as unassigned, never as ops', () => {
  const { office3d } = fixture();
  const byKey = Object.fromEntries(office3d.employees.map((e) => [e.key, e]));
  assert.equal(byKey.claude.status, 'working');
  assert.equal(byKey.claude.activeDepartment, UNASSIGNED_DEPARTMENT);
  assert.equal(byKey.codex.activeDepartment, UNASSIGNED_DEPARTMENT);
  assert.equal(byKey.antigravity.activeDepartment, 'game');
  assert.equal(office3d.departments.find((d) => d.key === 'ops').counts.total, 0, 'unowned work must not count toward ops');
});

test('M2 every department keeps four desk-and-chair sets', () => {
  for (const department of departments) {
    assert.deepEqual(Object.keys(WORK_STATIONS[department].desks).sort(), [department, ...employees].sort(), department);
  }
});

test('M2 multiple unassigned employees get distinct shared chairs; known work keeps its department', () => {
  const seats = Object.fromEntries(employees.map((id) => [id, workSeatsFor(id, 'employee')]));
  const chosen = employees.map((id) => resolveSeat(seats[id], id, 'employee', 'working', UNASSIGNED_DEPARTMENT));
  for (const [i, seat] of chosen.entries()) {
    assert.equal(seat.department, UNASSIGNED_DEPARTMENT);
    assert.equal(seat.x, SHARED_STATION.desks[employees[i]].x);
    assert.equal(seat.z, SHARED_STATION.desks[employees[i]].z);
  }
  assert.equal(new Set(chosen.map(({ x, z }) => `${x},${z}`)).size, 3, 'shared chairs must be distinct');
  for (const status of ['working', 'waiting', 'error']) {
    for (const dept of [null, undefined, 'ops-typo', UNASSIGNED_DEPARTMENT]) {
      assert.equal(resolveSeat(seats.codex, 'codex', 'employee', status, dept).department, UNASSIGNED_DEPARTMENT, `${status}/${dept}`);
    }
  }
  for (const department of departments) {
    const seat = resolveSeat(seats.claude, 'claude', 'employee', 'working', department);
    assert.equal(seat.department, department);
    assert.equal(seat.x, WORK_STATIONS[department].desks.claude.x);
  }
  for (const status of ['idle', 'done', 'unknown']) {
    assert.equal(resolveSeat(seats.claude, 'claude', 'employee', status, UNASSIGNED_DEPARTMENT), LOUNGE_SEATS.claude);
  }
  for (const id of bots) {
    const seat = resolveSeat(workSeatsFor(id, 'bot'), id, 'bot', 'working', UNASSIGNED_DEPARTMENT);
    assert.equal(seat.department, id, 'Bot leads always sit at their own desk');
  }
});

function everySeat() {
  const seats = [];
  for (const id of [...bots, ...employees]) {
    seats.push({ id, kind: 'lounge', ...LOUNGE_SEATS[id] });
    for (const seat of Object.values(workSeatsFor(id, bots.includes(id) ? 'bot' : 'employee'))) seats.push({ id, kind: 'desk', ...seat });
  }
  return seats;
}

test('M2 shared chairs and aisle keep clearance from every other seat and from lounge furniture', () => {
  const shared = employees.map((id) => ({ id, ...workSeatsFor(id, 'employee')[UNASSIGNED_DEPARTMENT] }));
  for (const seat of shared) {
    for (const other of everySeat()) {
      if (other.x === seat.x && other.z === seat.z) continue;
      assert.ok(Math.hypot(other.x - seat.x, other.z - seat.z) >= ACTOR_CLEARANCE + 0.1,
        `${seat.id} shared chair too close to ${other.id} ${other.kind}`);
    }
  }
  // Lounge armchair footprint (x 6.97..7.93) and potted plants at (9.6, 2.2) / (9.6, 6.2).
  assert.ok(SHARED_STATION.aisleX - 7.93 >= 0.6, 'aisle clears the lounge armchairs');
  for (const plant of [{ x: 9.6, z: 2.2 }, { x: 9.6, z: 6.2 }]) {
    for (const seat of shared) assert.ok(Math.hypot(plant.x - seat.x, plant.z - seat.z) >= 0.75, `${seat.id} chair overlaps plant`);
    assert.ok(Math.abs(plant.x - SHARED_STATION.aisleX) >= 0.75, 'aisle clears plants');
  }
  // Desks sit on the +X side of the chairs and stay on the floor (room half-width 12, desk depth 0.96).
  for (const seat of shared) assert.ok(seat.x + 0.76 + 0.48 <= 12, `${seat.id} desk leaves the floor`);
});

test('M2 routes between lounge, department desks and shared chairs stay clear of seated coworkers', () => {
  const seat = (id, where) => (where === 'lounge' ? LOUNGE_SEATS[id] : workSeatsFor(id, 'employee')[where]);
  const walkable = (from, to) => ({ ...from, approach: from.approach });
  for (const id of employees) {
    for (const start of ['lounge', ...departments]) {
      for (const [a, b] of [[start, UNASSIGNED_DEPARTMENT], [UNASSIGNED_DEPARTMENT, start]]) {
        const from = walkable(seat(id, a));
        const to = seat(id, b);
        const waypoints = planWaypoints(from, to);
        // Coworkers seated in the busiest plausible layout: other employees at the shared bench,
        // Bot leads at their desks.
        const others = [
          ...employees.filter((e) => e !== id).map((e) => seat(e, UNASSIGNED_DEPARTMENT)),
          ...bots.map((b) => workSeatsFor(b, 'bot')[b]),
        ].map((p) => ({ root: { position: { x: p.x, z: p.z } }, waypoints: [] }));
        const self = { root: { position: { x: from.x, z: from.z } }, waypoints: [] };
        assert.ok(routeIsClear(self, waypoints, [self, ...others]), `${id} ${a} → ${b} blocked`);
        for (const point of waypoints.slice(0, -1)) {
          for (const p of others) assert.ok(Math.hypot(point.x - p.root.position.x, point.z - p.root.position.z) >= ACTOR_CLEARANCE);
        }
      }
    }
  }
  assert.ok(pointToSegment({ x: 0, z: 0 }, { x: -1, z: 1 }, { x: 1, z: 1 }) === 1);
});

// ---------- M1 + M2 in an isolated browser ----------

function findBrowser() {
  return [
    process.env.OFFICE_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium',
  ].find((p) => p && existsSync(p));
}

class Browser {
  static async launch(executable) {
    const profile = mkdtempSync(join(tmpdir(), 'office-3d-unassigned-'));
    const child = spawn(executable, [
      '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
      '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
      '--disable-background-networking', '--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', '--window-size=1280,860', 'about:blank',
    ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
    const browser = new Browser(child, profile);
    const { targetInfos } = await browser.send('Target.getTargets');
    const page = targetInfos.find((t) => t.type === 'page')
      ?? { targetId: (await browser.send('Target.createTarget', { url: 'about:blank' })).targetId };
    browser.session = (await browser.send('Target.attachToTarget', { targetId: page.targetId, flatten: true })).sessionId;
    return browser;
  }

  constructor(child, profile) {
    Object.assign(this, { child, profile, seq: 0, pending: new Map(), listeners: [] });
    let buf = Buffer.alloc(0);
    child.stdio[4].on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      let end;
      while ((end = buf.indexOf(0)) >= 0) {
        const msg = JSON.parse(buf.subarray(0, end).toString('utf8'));
        buf = buf.subarray(end + 1);
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: ok, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(Error(msg.error.message)); else ok(msg.result);
        } else if (msg.method) for (const l of this.listeners) l(msg);
      }
    });
  }

  send(method, params = {}, sessionId) {
    const id = ++this.seq;
    const promise = new Promise((ok, reject) => this.pending.set(id, { resolve: ok, reject }));
    this.child.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
    return promise;
  }

  call(method, params) { return this.send(method, params, this.session); }

  async close() {
    try { await Promise.race([this.send('Browser.close'), wait(3000)]); } catch {}
    if (this.child.exitCode === null) this.child.kill();
    await Promise.race([new Promise((r) => this.child.once('exit', r)), wait(3000)]);
    for (let i = 0; i < 8; i += 1) {
      try { rmSync(this.profile, { recursive: true, force: true }); break; } catch { await wait(250); }
    }
  }
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png' };
const csp = readFileSync(join(root, 'server.mjs'), 'utf8').match(/'Content-Security-Policy':\s*"([^"]+)"/)?.[1];
const executable = findBrowser();
const bundleReady = existsSync(join(web, 'office-3d.js'));

test('M1/M2 isolated browser: detail close paths, view switching and shared bench', {
  skip: !executable ? 'no Chrome/Edge found' : !bundleReady ? `no built office-3d.js in ${web}` : false,
  timeout: 90_000,
}, async (t) => {
  const browser = await Browser.launch(executable);
  const blocked = [];
  const pageErrors = [];
  browser.listeners.push(({ method, params }) => {
    if (method === 'Runtime.exceptionThrown') pageErrors.push(params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text);
    if (method !== 'Fetch.requestPaused') return;
    const { requestId, request } = params;
    const url = new URL(request.url);
    const reply = (code, body, type) => browser.call('Fetch.fulfillRequest', {
      requestId, responseCode: code, body: Buffer.from(body).toString('base64'),
      responseHeaders: [{ name: 'Content-Type', value: type }, { name: 'Cache-Control', value: 'no-store' },
        ...(csp ? [{ name: 'Content-Security-Policy', value: csp }] : [])],
    }).catch(() => {});
    if (url.origin !== origin || request.method !== 'GET') {
      blocked.push(`${request.method} ${request.url}`);
      return browser.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    }
    if (url.pathname === '/api/snapshot') return reply(200, JSON.stringify(fixture()), 'application/json');
    const file = resolve(web, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(web + sep) || !existsSync(file)) return reply(404, '{}', 'application/json');
    return reply(200, readFileSync(file), types[extname(file)] ?? 'application/octet-stream');
  });

  const evaluate = async (expression) => {
    const res = await browser.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.ok(!res.exceptionDetails, res.exceptionDetails?.exception?.description ?? res.exceptionDetails?.text);
    return res.result.value;
  };
  const until = async (expression, label, timeout = 20_000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const value = await evaluate(expression);
      if (value) return value;
      await wait(120);
    }
    throw Error(`Timed out: ${label}`);
  };
  const state = () => evaluate(`(() => ({
    open: document.getElementById('office-detail').open,
    title: document.getElementById('detail-title').textContent,
    from3d: document.getElementById('detail-table').dataset.from3d ?? '',
    model: document.getElementById('model').value,
    search: document.getElementById('search').value,
    table: !document.getElementById('table-view').hidden,
    office2d: !document.getElementById('office-view').hidden,
    office3d: !document.getElementById('office-3d-view').hidden,
  }))()`);
  const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const open3D = async (id) => {
    await click('#show-office-3d');
    await click(`.office3d-nameplate[data-actor="${id}"]`);
    await until(`document.getElementById('office-detail').open`, `3D ${id} detail opens`);
  };
  const open2D = async (id) => {
    await click('#show-office');
    await click(`.office-character.${id}`);
    await until(`document.getElementById('office-detail').open`, `2D ${id} detail opens`);
  };
  const pressEscape = async () => {
    for (const type of ['keyDown', 'keyUp']) {
      await browser.call('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    }
  };
  const closed = (label) => until(`!document.getElementById('office-detail').open`, label);

  try {
    await browser.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await browser.call('Runtime.enable');
    await browser.call('Page.enable');
    await browser.call('Page.navigate', { url: `${origin}/?view=3d` });
    await until(`Boolean(window.__office3dDebug) && window.__office3dDebug.getState().actors.claude.status === 'working'`, '3D receives fixture');

    await t.test('M2 unassigned Claude and Codex sit at distinct shared chairs; Antigravity and the game lead at game', async () => {
      const expected = {
        claude: SHARED_STATION.desks.claude, codex: SHARED_STATION.desks.codex, antigravity: WORK_STATIONS.game.desks.antigravity,
        ops: LOUNGE_SEATS.ops, vision: LOUNGE_SEATS.vision, game: WORK_STATIONS.game.desks.game,
      };
      const near = Object.entries(expected).map(([id, p]) =>
        `Math.hypot(a.${id}.pos[0] - ${p.x}, a.${id}.pos[1] - ${p.z}) < 0.02 && !a.${id}.walking`).join(' && ');
      await until(`(() => { const a = window.__office3dDebug.getState().actors; return ${near}; })()`, 'actors seated', 25_000);
      const plates = await evaluate(`Object.fromEntries([...document.querySelectorAll('.office3d-nameplate')].map((b) => [b.dataset.actor, { seat: b.dataset.seat ?? '', text: b.textContent }]))`);
      for (const id of ['claude', 'codex']) {
        assert.equal(plates[id].seat, UNASSIGNED_DEPARTMENT);
        assert.match(plates[id].text, /共用工作區（未歸屬部門）/);
      }
      assert.equal(plates.antigravity.seat, '');
      assert.doesNotMatch(plates.antigravity.text, /共用工作區/);
    });

    await t.test('M1 × close of a 3D detail does not hijack the 2D table button', async () => {
      await open3D('claude');
      assert.equal((await state()).from3d, 'true');
      await click('#detail-close');
      await closed('3D detail closes via ×');
      await until(`document.getElementById('detail-table').dataset.from3d === ''`, 'origin cleared after ×');
      await open2D('codex');
      await click('#detail-table');
      const s = await until(`!document.getElementById('table-view').hidden && document.getElementById('model').value`, '2D table');
      assert.equal(s, 'codex', '2D table filter must follow the 2D selection');
      assert.equal((await state()).open, false);
    });

    await t.test('M1 Esc close of a 3D detail does not hijack the 2D table button', async () => {
      await open3D('codex');
      await pressEscape();
      await closed('3D detail closes via Esc');
      await until(`document.getElementById('detail-table').dataset.from3d === ''`, 'origin cleared after Esc');
      await open2D('antigravity');
      await click('#detail-table');
      const s = await state();
      assert.equal(s.model, 'antigravity');
      assert.ok(s.table && !s.open);
    });

    await t.test('M1 3D table button still filters by the 3D actor, then 2D works after switching views', async () => {
      await open3D('codex');
      await click('#detail-table');
      let s = await state();
      assert.ok(s.table && !s.open);
      assert.equal(s.model, 'codex');
      assert.equal(s.from3d, '');

      // 3D → close → table → 2D → 3D → 2D, ending on a 2D detail for Claude.
      await open3D('antigravity');
      await click('#detail-close');
      await closed('closed before switching');
      await click('#show-table');
      await click('#show-office');
      await click('#show-office-3d');
      await open2D('claude');
      assert.equal((await state()).from3d, '');
      await click('#detail-table');
      s = await state();
      assert.equal(s.model, 'claude');
      assert.equal(s.search, '');
      assert.ok(s.table && !s.open);

      // A 2D Esc close followed by a 3D detail still routes to the 3D handler.
      await open2D('codex');
      await pressEscape();
      await closed('2D detail closes via Esc');
      await open3D('claude');
      await click('#detail-table');
      s = await state();
      assert.equal(s.model, 'claude');
      assert.ok(s.table && !s.open);
    });

    await t.test('M1 a queued close preserves quickly reopened 2D and 3D details', async () => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        for (const next of ['2d', '3d']) {
          await open3D('claude');
          await evaluate(`(async () => {
            const dialog = document.getElementById('office-detail');
            const closed = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
            document.getElementById('detail-close').click();
            if (${JSON.stringify(next)} === '2d') {
              document.getElementById('show-office').click();
              document.querySelector('.office-character.codex').click();
            } else {
              document.querySelector('.office3d-nameplate[data-actor="antigravity"]').click();
            }
            await closed;
          })()`);
          const detail = await state();
          assert.ok(detail.open);
          if (next === '2d') {
            assert.match(detail.title, /Codex/);
            assert.equal(detail.from3d, '');
          } else {
            assert.match(detail.title, /Antigravity/);
            assert.equal(detail.from3d, 'true');
            assert.ok(await evaluate(`(() => {
              const sync = document.getElementById('sync-office');
              sync.click();
              return sync.getAttribute('aria-busy') === 'true';
            })()`));
            await until(`!document.getElementById('sync-office').hasAttribute('aria-busy')`, '3D detail refresh');
            assert.match((await state()).title, /Antigravity/);
          }
          await click('#detail-table');
          const filtered = await state();
          assert.ok(filtered.table && !filtered.open);
          assert.equal(filtered.model, next === '2d' ? 'codex' : 'antigravity');
        }
      }
    });

    await t.test('isolation and page errors', () => {
      assert.deepEqual(blocked.filter((u) => !/^GET (data|blob):/.test(u)), [], 'no request may leave the fixture origin');
      assert.deepEqual(pageErrors, []);
    });
  } finally {
    await browser.close();
  }
});
