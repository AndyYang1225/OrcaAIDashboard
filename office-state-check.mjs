// Q 版辦公室狀態與互動回歸測試。
//
// 執行：node office-state-check.mjs
//
// 不連線到 127.0.0.1:48765 的正式服務，也不呼叫 Orca CLI。測試用獨立的無頭瀏覽器
// （暫存設定檔、--remote-debugging-pipe、不開除錯連接埠）載入 web/ 內的頁面。
// 所有請求都由 CDP Fetch 攔截，改從磁碟或測試資料回應，/api/snapshot 可切換成功、斷線或 503。
//
// 依 web/office.js 的介面：每個工具（Claude、Codex、Antigravity）一個角色按鈕
// #office-characters .office-character[data-model]，data-status 為該工具最需注意的狀態
// （waiting > error > working > done > idle > unknown，斷線時為 offline/stale）；
// 點擊後 #office-detail 列出該工具全部代理的任務。
//
// 可選環境變數：
//   OFFICE_BROWSER            瀏覽器執行檔路徑（預設依序找 Chrome、Edge）
//   OFFICE_SCREENSHOT_DIR     若設定，將截圖寫入此目錄
//   OFFICE_WEB_DIR            以其他目錄取代 web/
//   OFFICE_SKIP_STALE=1       略過需等待約 15 秒的「資料已過期」檢查

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { snapshot } from './snapshot.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const web = process.env.OFFICE_WEB_DIR || join(root, 'web');
const origin = 'http://office-check.localhost';
const html = existsSync(join(web, 'index.html')) ? readFileSync(join(web, 'index.html'), 'utf8') : '';
// index.html 引用的本機資源都必須存在，新介面才算就緒。
const referenced = [...html.matchAll(/(?:src|href)="\/([\w.-]+)"/g)].map(([, file]) => file);
const missing = [...new Set(['office.js', ...referenced])].filter((file) => !existsSync(join(web, file)));
// 與 server.mjs 相同的回應標頭，讓 CSP 問題在測試中也會浮現。
const headers = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
};
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml; charset=utf-8', '.ico': 'image/x-icon',
};

// ---------- 測試資料（/api/snapshot 的回應形狀） ----------

const scenarios = {
  // Claude：同工具兩位代理，一位忙碌、一位求助 → 角色顯示求助。
  // Codex：只有待命 → 角色顯示待命。
  // Antigravity：異常與閒置 → 角色顯示異常。其他代理：一位求助。
  mixed: [
    ['A1B2C3D4', 'project', [
      { model: 'claude', status: 'working', task: '開發與整合', progress: '回報變更', bot: 'B0000001' },
      { model: 'claude', status: 'waiting', task: '測試驗證', progress: '回報調查', bot: 'B0000001' },
      { model: 'antigravity', status: 'error', task: '問題修復', progress: '尚無代理回報', bot: null },
    ]],
    ['E5F6A7B8', 'home', [
      { model: 'codex', status: 'done', task: '文件與報告', progress: '提及完成', bot: 'B0000002' },
      { model: 'antigravity', status: 'idle', task: '研究與分析', progress: '代理已提供進度', bot: 'B0000002' },
      { model: 'other', status: 'waiting', task: '部署與維運', progress: '代理已提供進度', bot: null },
    ]],
  ],
  // 求助處理完畢：Claude 兩位都忙碌；Codex 沒有代理；Antigravity 只剩閒置；沒有其他代理。
  resolved: [
    ['A1B2C3D4', 'project', [
      { model: 'claude', status: 'working', task: '開發與整合', progress: '回報變更', bot: 'B0000001' },
      { model: 'claude', status: 'working', task: '測試驗證', progress: '回報驗證', bot: 'B0000001' },
      { model: 'antigravity', status: 'idle', task: '研究與分析', progress: '代理已提供進度', bot: null },
    ]],
  ],
};

function fixture(name, sampledAt = Date.now()) {
  return {
    sampledAt,
    partial: false,
    workspaces: scenarios[name].map(([id, section, agents]) => ({
      id, section, updatedAt: sampledAt,
      bots: [...new Set(agents.map((agent) => agent.bot).filter(Boolean))],
      agents: agents.map((agent, index) => ({ ...agent, updatedAt: sampledAt - index * 60_000, startedAt: sampledAt - 600_000 })),
    })),
  };
}

// ---------- 資料層（不需瀏覽器） ----------

test('資料層：同工具多代理分別保留忙碌與求助，並對應異常、待命、閒置', () => {
  const now = Date.now();
  const agent = (id, type, overrides) => ({ orcaSessionId: id, paneKey: id + '-pane', agentType: type, updatedAt: now, ...overrides });
  const { workspaces } = snapshot({ worktrees: [{ worktreeId: 'office', workspaceKind: 'git', lastActivityAt: now, agents: [
    agent('c1', 'claude', { state: 'working', taskTitle: 'implement office view' }),
    agent('c2', 'claude', { state: 'needs_input', taskTitle: 'verify office states' }),
    agent('c3', 'claude', { state: 'blocked' }),
    agent('x1', 'codex', { state: 'working', interrupted: true }),
    agent('x2', 'codex', { state: 'done', mainAgent: { state: 'done', outcome: 'failed' } }),
    agent('x3', 'codex', { state: 'idle', mainAgent: { state: 'idle', outcome: 'success' } }),
    agent('g1', 'antigravity', { state: 'idle' }),
  ] }] }, 'office-key');
  assert.equal(workspaces.length, 1);
  const byModel = (model) => workspaces[0].agents.filter((item) => item.model === model);
  assert.deepEqual(byModel('claude').map((item) => item.status).sort(), ['waiting', 'waiting', 'working']);
  assert.deepEqual(byModel('codex').map((item) => item.status).sort(), ['done', 'error', 'error']);
  assert.deepEqual(byModel('antigravity').map((item) => item.status), ['idle']);
  assert.deepEqual(byModel('claude').map((item) => item.task).sort(), ['未提供任務', '測試驗證', '開發與整合'].sort());
});

// ---------- 瀏覽器（CDP pipe） ----------

function findBrowser() {
  return [
    process.env.OFFICE_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((path) => path && existsSync(path));
}

class Browser {
  static async launch(executable) {
    const profile = mkdtempSync(join(tmpdir(), 'office-state-check-'));
    const child = spawn(executable, [
      '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
      '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
      '--disable-background-networking', '--disable-component-update', '--mute-audio', 'about:blank',
    ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
    const browser = new Browser(child, profile);
    const { targetInfos } = await browser.send('Target.getTargets');
    let page = targetInfos.find((target) => target.type === 'page');
    if (!page) page = { targetId: (await browser.send('Target.createTarget', { url: 'about:blank' })).targetId };
    browser.session = (await browser.send('Target.attachToTarget', { targetId: page.targetId, flatten: true })).sessionId;
    return browser;
  }

  constructor(child, profile) {
    this.child = child;
    this.profile = profile;
    this.sequence = 0;
    this.pending = new Map();
    this.listeners = [];
    let buffer = Buffer.alloc(0);
    child.stdio[4].on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let end;
      while ((end = buffer.indexOf(0)) >= 0) {
        const message = JSON.parse(buffer.subarray(0, end).toString('utf8'));
        buffer = buffer.subarray(end + 1);
        if (message.id && this.pending.has(message.id)) {
          const { resolve, reject } = this.pending.get(message.id);
          this.pending.delete(message.id);
          if (message.error) reject(Error(message.error.message));
          else resolve(message.result);
        } else if (message.method) {
          for (const listener of this.listeners) listener(message);
        }
      }
    });
    child.once('exit', () => {
      for (const { reject } of this.pending.values()) reject(Error('Browser exited'));
      this.pending.clear();
    });
  }

  send(method, params = {}, sessionId) {
    const id = ++this.sequence;
    const answer = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.child.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
    return answer;
  }

  call(method, params) {
    return this.send(method, params, this.session);
  }

  on(listener) {
    this.listeners.push(listener);
  }

  async close() {
    try { await Promise.race([this.send('Browser.close'), wait(3000)]); } catch {}
    if (this.child.exitCode === null) this.child.kill();
    await Promise.race([new Promise((resolve) => this.child.once('exit', resolve)), wait(3000)]);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try { rmSync(this.profile, { recursive: true, force: true }); break; } catch { await wait(300); }
    }
  }
}

const executable = findBrowser();
const browserSkip = executable ? false : '找不到 Chrome 或 Edge，可用 OFFICE_BROWSER 指定';
const officeSkip = browserSkip || (missing.length ? `新辦公室介面尚未就緒，缺少 web/${missing.join('、web/')}` : false);

let browser;
let api = 'mixed';
const errors = [];
const apiCalls = [];
const tools = ['claude', 'codex', 'antigravity'];

async function evaluate(expression) {
  const response = await browser.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  assert.ok(!response.exceptionDetails, response.exceptionDetails?.exception?.description ?? response.exceptionDetails?.text);
  return response.result.value;
}

async function until(expression, timeout = 12_000) {
  const deadline = Date.now() + timeout;
  let value;
  while (Date.now() < deadline) {
    value = await evaluate(expression);
    if (value) return value;
    await wait(150);
  }
  throw Error('Timed out: ' + expression);
}

async function capture(name) {
  if (!process.env.OFFICE_SCREENSHOT_DIR) return;
  const { data } = await browser.call('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(process.env.OFFICE_SCREENSHOT_DIR, name), Buffer.from(data, 'base64'));
}

async function fulfill(requestId, status, body, type) {
  const responseHeaders = Object.entries({ ...headers, 'Content-Type': type }).map(([name, value]) => ({ name, value }));
  await browser.call('Fetch.fulfillRequest', { requestId, responseCode: status, responseHeaders, body: Buffer.from(body).toString('base64') });
}

async function route({ requestId, request }) {
  const url = new URL(request.url);
  const json = 'application/json; charset=utf-8';
  if (url.origin !== origin) return browser.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (url.pathname === '/api/snapshot') {
    apiCalls.push(Date.now());
    if (api === 'offline') return browser.call('Fetch.failRequest', { requestId, errorReason: 'ConnectionRefused' });
    if (api === 'unavailable') return fulfill(requestId, 503, JSON.stringify({ error: 'orca_unavailable' }), json);
    if (api === 'stale') return fulfill(requestId, 200, JSON.stringify(fixture('mixed', Date.now() - 20_000)), json);
    return fulfill(requestId, 200, JSON.stringify(fixture(api)), json);
  }
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const path = join(web, file);
  if (!/^[\w.-]+$/.test(file) || !existsSync(path)) return fulfill(requestId, 404, JSON.stringify({ error: 'not_found' }), json);
  return fulfill(requestId, 200, readFileSync(path), types[extname(file)] ?? 'application/octet-stream');
}

const character = (model) => `document.querySelector('#office-characters .office-character[data-model="${model}"]')`;
const detailText = "document.querySelector('#office-detail').innerText";

async function statuses() {
  return evaluate(`Object.fromEntries(${JSON.stringify(tools)}.map((model) => [model,
    document.querySelector('#office-characters .office-character[data-model="' + model + '"]')?.dataset.status]))`);
}

async function assertPoses(expected) {
  const actual = await evaluate(`Object.fromEntries(${JSON.stringify(tools)}.map((model) => {
    const btn = document.querySelector('#office-characters .office-character[data-model="' + model + '"]');
    const svg = btn?.querySelector('.character-art svg.crew-art');
    return [model, {
      pose: btn?.dataset.state ?? null,
      tool: svg?.dataset.tool ?? null,
      artState: svg?.dataset.state ?? null,
      matchedClass: Boolean(svg && svg.classList.contains('ca-tool-' + model) && svg.classList.contains('ca-state-' + btn?.dataset.state)),
    }];
  }))`);
  for (const model of tools) {
    assert.deepEqual(actual[model], {
      pose: expected[model],
      tool: model,
      artState: expected[model],
      matchedClass: true,
    }, `${model} 角色姿態與 SVG 不一致`);
  }
}

async function assertStageLayout() {
  const layout = await evaluate(`(() => {
    const stage = document.querySelector('.office-stage').getBoundingClientRect();
    return ${JSON.stringify(tools)}.map((model) => {
      const sel = '#office-characters .office-character[data-model="' + model + '"]';
      const el = document.querySelector(sel);
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      const s = document.querySelector('.office-stage').getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      return {
        model, w: r.width, h: r.height,
        inStage: r.left >= s.left - 2 && r.right <= s.right + 2 && r.top >= s.top - 2 && r.bottom <= s.bottom + 2,
        clickable: document.elementFromPoint(cx, cy)?.closest(sel) !== null,
      };
    });
  })()`);
  for (const item of layout) {
    assert.ok(item.w >= 24 && item.h >= 24, `${item.model} 角色點擊區太小 ${item.w}x${item.h}`);
    assert.ok(item.inStage, `${item.model} 角色超出辦公室舞台範圍`);
    assert.ok(item.clickable, `${item.model} 角色中心點被遮住`);
  }
}

async function roster(model) {
  return evaluate(`(() => {
    const el = document.querySelector('#office-roster .office-person.${model}');
    return el && { status: el.dataset.status, text: el.innerText.replace(/\\s+/g, ' ').trim(),
      errorsHidden: el.querySelector('.person-errors')?.hidden ?? null,
      attention: el.querySelector('.person-waiting')?.classList.contains('needs-attention') ?? null };
  })()`);
}

async function realClick(selector) {
  const box = await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const rect = el.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, w: rect.width, h: rect.height };
  })()`);
  assert.ok(box.w > 0 && box.h > 0, `${selector} 不可見`);
  const hit = await evaluate(`document.elementFromPoint(${box.x}, ${box.y})?.closest(${JSON.stringify(selector)}) !== null`);
  assert.ok(hit, `${selector} 的中心點被其他元素遮住`);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await browser.call('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
  }
}

async function press(key, code, keyCode, text) {
  await browser.call('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, ...(text ? { text } : {}) });
  await browser.call('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode });
}

async function resync(next) {
  api = next;
  const before = apiCalls.length;
  await evaluate("window.dispatchEvent(new Event('online'))");
  const deadline = Date.now() + 4000;
  while (apiCalls.length === before && Date.now() < deadline) await wait(50);
  await wait(300);
}

test('瀏覽器：Q 版辦公室狀態與互動', { skip: officeSkip, timeout: 180_000 }, async (t) => {
  browser = await Browser.launch(executable);
  try {
    browser.on(({ method, params, sessionId }) => {
      if (sessionId !== browser.session) return;
      if (method === 'Fetch.requestPaused') route(params).catch((error) => errors.push('route: ' + error.message));
      if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
      if (method === 'Log.entryAdded' && params.entry.level === 'error' &&
          !/\/api\/snapshot|ERR_CONNECTION_REFUSED|status of 503/.test(params.entry.text + ' ' + (params.entry.url ?? ''))) {
        errors.push(params.entry.text);
      }
    });
    await Promise.all(['Page.enable', 'Runtime.enable', 'Log.enable'].map((method) => browser.call(method)));
    await browser.call('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
    await browser.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await browser.call('Page.navigate', { url: origin + '/' });
    await until("document.querySelector('#connection')?.dataset.state === 'online'");
    await until(`document.querySelectorAll('#office-characters .office-character').length === ${tools.length}`);

    await t.test('預設載入 3D 辦公室並可切換回 Q 版 2D 辦公室，三個工具各一個可點擊角色', async () => {
      assert.equal(await evaluate("document.querySelector('#office-3d-view').hidden"), false);
      assert.equal(await evaluate("document.querySelector('#table-view').hidden"), true);
      await realClick('#show-office');
      await until("!document.querySelector('#office-view').hidden");
      assert.equal(await evaluate("document.querySelector('#office-view').hidden"), false);
      assert.equal(await evaluate("document.querySelector('#office-3d-view').hidden"), true);
      assert.equal(await evaluate("document.querySelector('#table-view').hidden"), true);
      for (const model of tools) {
        const info = await evaluate(`(() => { const el = ${character(model)}; const r = el.getBoundingClientRect();
          return { tag: el.tagName, w: r.width, h: r.height, label: el.getAttribute('aria-label'), art: el.querySelector('.character-art')?.innerHTML.length ?? 0 }; })()`);
        assert.equal(info.tag, 'BUTTON');
        assert.ok(info.w >= 24 && info.h >= 24, `${model} 角色點擊區太小 ${info.w}x${info.h}`);
        assert.ok(info.label, `${model} 角色缺少 aria-label`);
        assert.ok(info.art > 0, `${model} 角色沒有繪製`);
      }
      await assertStageLayout();
    });

    await t.test('同工具多代理：忙碌兼求助時角色顯示求助並列出兩者計數', async () => {
      const current = await statuses();
      assert.equal(current.claude, 'waiting');
      assert.equal(await evaluate(`${character('claude')}.dataset.state`), 'waiting');
      const claude = await roster('claude');
      assert.equal(claude.status, 'waiting');
      assert.match(claude.text, /1 工作中/);
      assert.match(claude.text, /1 待處理/);
      assert.equal(claude.attention, true, '有待處理時應標示需要注意');
    });

    await t.test('異常、待命、閒置對應角色狀態與文字', async () => {
      const current = await statuses();
      assert.equal(current.codex, 'done');
      assert.equal(current.antigravity, 'error', '異常應優先於閒置');
      await assertPoses({ claude: 'waiting', codex: 'idle', antigravity: 'error' });
      const codex = await roster('codex');
      assert.match(codex.text, /待命/);
      assert.equal(codex.errorsHidden, true);
      const antigravity = await roster('antigravity');
      assert.match(antigravity.text, /異常/);
      assert.match(antigravity.text, /1 異常/);
      assert.equal(antigravity.errorsHidden, false);
      const others = await evaluate("({ hidden: document.querySelector('#office-others').hidden, text: document.querySelector('#office-others').innerText })");
      assert.equal(others.hidden, false, '其他代理應顯示入口');
      assert.match(others.text, /其他代理 1/);
      assert.match(others.text, /1 待處理/);
      await capture('office-mixed.png');
    });

    await t.test('點擊角色開啟該工具全部代理的任務摘要，求助排在前面', async () => {
      await realClick('#office-characters .office-character[data-model="claude"]');
      await until("document.querySelector('#office-detail')?.open");
      assert.equal(await evaluate("document.querySelector('#detail-title').textContent.trim()"), 'Claude');
      const rows = await evaluate("[...document.querySelectorAll('#detail-content .detail-row')].map((row) => row.innerText.replace(/\\s+/g, ' '))");
      assert.equal(rows.length, 2, JSON.stringify(rows));
      assert.match(rows[0], /測試驗證.*待回應.*回報調查.*工作區 A1B2C3D4.*專案工作區.*Bot B0000001/);
      assert.match(rows[1], /開發與整合.*工作中.*回報變更/);
      assert.doesNotMatch(await evaluate(detailText), /文件與報告|問題修復|研究與分析|部署與維運/, '不應混入其他工具的任務');
      assert.match(await evaluate("document.querySelector('#detail-notice').textContent"), /推估摘要/);
      await capture('office-detail.png');
    });

    await t.test('摘要開著時資料更新會即時反映', async () => {
      await resync('resolved');
      await until(`!${detailText}.includes('待回應')`);
      assert.match(await evaluate(detailText), /回報驗證/);
      assert.equal(await evaluate("document.querySelector('#office-detail').open"), true);
      await press('Escape', 'Escape', 27);
      await until("!document.querySelector('#office-detail').open");
      const current = await statuses();
      assert.deepEqual(current, { claude: 'working', codex: 'empty', antigravity: 'idle' });
      await assertPoses({ claude: 'working', codex: 'offline', antigravity: 'idle' });
      assert.match((await roster('codex')).text, /無代理/);
      assert.match((await roster('antigravity')).text, /閒置/);
      assert.equal(await evaluate("document.querySelector('#office-others').hidden"), true);
      await capture('office-resolved.png');
    });

    await t.test('沒有代理的角色點擊後說明目前無代理', async () => {
      await realClick('#office-characters .office-character[data-model="codex"]');
      await until("document.querySelector('#office-detail')?.open");
      assert.match(await evaluate("document.querySelector('#detail-notice').textContent"), /目前沒有此模型的 Orca 代理/);
      assert.equal(await evaluate("document.querySelectorAll('#detail-content .detail-row').length"), 0);
      await realClick('#detail-close');
      await until("!document.querySelector('#office-detail').open");
    });

    await t.test('鍵盤可開啟角色摘要，並可從摘要切到篩好的表格', async () => {
      await resync('mixed');
      await until(`${character('antigravity')}.dataset.status === 'error'`);
      await evaluate(`${character('antigravity')}.focus()`);
      await press('Enter', 'Enter', 13, '\r');
      await until("document.querySelector('#office-detail')?.open");
      assert.match(await evaluate(detailText), /問題修復[\s\S]*異常[\s\S]*研究與分析[\s\S]*閒置/);
      await realClick('#detail-table');
      await until("!document.querySelector('#table-view').hidden");
      assert.equal(await evaluate("document.querySelector('#model').value"), 'antigravity');
      assert.equal(await evaluate("document.querySelector('#office-view').hidden"), true);
      assert.ok(await evaluate("[...document.querySelectorAll('#workspace-rows .provider')].every((row) => row.innerText.includes('Antigravity'))"));
      await realClick('#show-office');
      await until("!document.querySelector('#office-view').hidden");
      await realClick('#office-others .office-other-button');
      await until("!document.querySelector('#table-view').hidden");
      assert.equal(await evaluate("document.querySelector('#model').value"), 'other');
      await realClick('#show-office');
      await until("!document.querySelector('#office-view').hidden");
    });

    await t.test('斷線時角色轉為離線並保留上次摘要，503 與過期資料同樣正確呈現', async () => {
      await resync('offline');
      await until("document.querySelector('#connection').dataset.state === 'offline'");
      assert.deepEqual(await statuses(), { claude: 'offline', codex: 'offline', antigravity: 'offline' });
      await assertPoses({ claude: 'offline', codex: 'offline', antigravity: 'offline' });
      assert.match((await roster('claude')).text, /離線/);
      assert.match((await roster('claude')).text, /1 工作中/, '斷線時保留上次計數');
      assert.match(await evaluate("document.querySelector('#notice').textContent"), /目前無法讀取 Orca/);
      await capture('office-offline-room.png');
      await realClick('#office-characters .office-character[data-model="claude"]');
      await until("document.querySelector('#office-detail')?.open");
      assert.match(await evaluate("document.querySelector('#detail-notice').textContent"), /Orca 已離線，以下為上次同步結果/);
      assert.match(await evaluate(detailText), /測試驗證/);
      await capture('office-offline.png');
      await press('Escape', 'Escape', 27);
      await until("!document.querySelector('#office-detail').open");

      await resync('unavailable');
      assert.equal(await evaluate("document.querySelector('#connection').dataset.state"), 'offline');
      assert.deepEqual(await statuses(), { claude: 'offline', codex: 'offline', antigravity: 'offline' });

      await resync('stale');
      await until("document.querySelector('#connection').dataset.state === 'stale'");
      assert.deepEqual(await statuses(), { claude: 'stale', codex: 'stale', antigravity: 'stale' });
      await assertPoses({ claude: 'offline', codex: 'offline', antigravity: 'offline' });
      assert.match((await roster('claude')).text, /資料已過期/);
      await realClick('#office-characters .office-character[data-model="claude"]');
      await until("document.querySelector('#office-detail')?.open");
      assert.match(await evaluate("document.querySelector('#detail-notice').textContent"), /資料已過期/);
      await press('Escape', 'Escape', 27);
      await until("!document.querySelector('#office-detail').open");
    });

    await t.test('斷線超過 15 秒顯示過期，恢復後回到即時狀態', { skip: process.env.OFFICE_SKIP_STALE === '1' }, async () => {
      await resync('mixed');
      await until("document.querySelector('#connection').dataset.state === 'online' && document.querySelector('#notice').hidden");
      api = 'offline';
      await until("document.querySelector('#notice').textContent.includes('資料已過期')", 21_000);
      await resync('mixed');
      await until("document.querySelector('#connection').dataset.state === 'online'");
      assert.equal(await evaluate("document.querySelector('#notice').hidden"), true);
      assert.deepEqual(await statuses(), { claude: 'waiting', codex: 'done', antigravity: 'error' });
    });

    await t.test('恢復連線後角色回到即時狀態', async () => {
      await resync('mixed');
      await until("document.querySelector('#connection').dataset.state === 'online'");
      assert.deepEqual(await statuses(), { claude: 'waiting', codex: 'done', antigravity: 'error' });
    });

    await t.test('立即同步按鈕會重新查詢', async () => {
      const before = apiCalls.length;
      await realClick('#sync-office');
      const deadline = Date.now() + 3000;
      while (apiCalls.length === before && Date.now() < deadline) await wait(50);
      assert.ok(apiCalls.length > before, '#sync-office 沒有觸發 /api/snapshot');
    });

    await t.test('手機寬度不產生橫向捲動，角色仍可點擊', async () => {
      await browser.call('Emulation.setDeviceMetricsOverride', { width: 375, height: 900, deviceScaleFactor: 1, mobile: true });
      await wait(300);
      assert.equal(await evaluate('document.documentElement.scrollWidth'), 375);
      await assertStageLayout();
      await capture('office-mobile.png');
      await realClick('#office-characters .office-character[data-model="codex"]');
      await until("document.querySelector('#office-detail')?.open");
      const width = await evaluate("document.querySelector('#office-detail').getBoundingClientRect().width");
      assert.ok(width <= 375, `摘要寬度 ${width} 超出手機畫面`);
      await press('Escape', 'Escape', 27);
    });

    await t.test('沒有腳本錯誤、CSP 違規或外部請求', () => {
      assert.deepEqual(errors, []);
    });
  } finally {
    await browser.close();
  }
});

test('前置檢查：新介面所需元素與資源', (t) => {
  for (const id of ['office-characters', 'office-roster', 'office-others', 'office-detail', 'detail-title',
    'detail-content', 'detail-notice', 'detail-close', 'detail-table', 'sync-office', 'show-office', 'show-table', 'connection', 'notice']) {
    assert.match(html, new RegExp(`id="${id}"`), `index.html 缺少 #${id}`);
  }
  if (missing.length) t.diagnostic(`未驗證：缺少 web/${missing.join('、web/')}，瀏覽器檢查已略過。`);
});
