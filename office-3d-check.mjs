// 3D 辦公室功能驗證與截圖腳本（不修改任何真實 Orca 資料，也不影響 Codex 的 office-3d-audit.mjs）。
//
// 執行：node office-3d-check.mjs
// 環境變數：
//   OFFICE_3D_URL            預設 http://127.0.0.1:48765
//   OFFICE_3D_SHOT_DIR       截圖輸出目錄，預設 .runtime/phase-shots

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const baseUrl = process.env.OFFICE_3D_URL || 'http://127.0.0.1:48765';
const shotDir = process.env.OFFICE_3D_SHOT_DIR || join(root, '.runtime', 'phase-shots');
mkdirSync(shotDir, { recursive: true });

function findBrowser() {
  return [
    process.env.OFFICE_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ].find((p) => p && existsSync(p));
}

class Browser {
  static async launch(executable) {
    const profile = mkdtempSync(join(tmpdir(), 'office-3d-check-'));
    const child = spawn(executable, [
      '--headless=new',
      '--remote-debugging-pipe',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-sync',
      '--enable-webgl',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--mute-audio',
      'about:blank',
    ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
    const browser = new Browser(child, profile);
    const { targetInfos } = await browser.send('Target.getTargets');
    let page = targetInfos.find((t) => t.type === 'page');
    if (!page) page = { targetId: (await browser.send('Target.createTarget', { url: 'about:blank' })).targetId };
    browser.session = (await browser.send('Target.attachToTarget', { targetId: page.targetId, flatten: true })).sessionId;
    return browser;
  }

  constructor(child, profile) {
    this.child = child;
    this.profile = profile;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = [];
    let buf = Buffer.alloc(0);
    child.stdio[4].on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      let end;
      while ((end = buf.indexOf(0)) >= 0) {
        const msg = JSON.parse(buf.subarray(0, end).toString('utf8'));
        buf = buf.subarray(end + 1);
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(Error(msg.error.message));
          else resolve(msg.result);
        } else if (msg.method) {
          for (const l of this.listeners) l(msg);
        }
      }
    });
  }

  send(method, params = {}, sessionId) {
    const id = ++this.seq;
    const promise = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.child.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
    return promise;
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
    await Promise.race([new Promise((r) => this.child.once('exit', r)), wait(3000)]);
    for (let i = 0; i < 8; i += 1) {
      try { rmSync(this.profile, { recursive: true, force: true }); break; } catch { await wait(250); }
    }
  }
}

const executable = findBrowser();

test('3D 辦公室端對端驗證與桌機／手機／靜止對照截圖', { skip: !executable, timeout: 120_000 }, async (t) => {
  const browser = await Browser.launch(executable);
  const errors = [];
  const externalUrls = [];

  const evaluate = async (expression) => {
    const res = await browser.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.ok(!res.exceptionDetails, res.exceptionDetails?.exception?.description ?? res.exceptionDetails?.text);
    return res.result.value;
  };

  const until = async (expr, timeout = 15_000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const val = await evaluate(expr);
      if (val) return val;
      await wait(150);
    }
    throw Error('Timed out waiting for: ' + expr);
  };

  const capture = async (name) => {
    const { data } = await browser.call('Page.captureScreenshot', { format: 'png' });
    const fullPath = join(shotDir, name);
    writeFileSync(fullPath, Buffer.from(data, 'base64'));
    return fullPath;
  };

  try {
    browser.on(({ method, params, sessionId }) => {
      if (sessionId !== browser.session) return;
      if (method === 'Runtime.exceptionThrown') {
        errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
      }
      if (method === 'Log.entryAdded' && params.entry.level === 'error') {
        errors.push(params.entry.text);
      }
      if (method === 'Network.requestWillBeSent') {
        const u = params.request.url;
        if (!u.startsWith(baseUrl) && !u.startsWith('data:') && u !== 'about:blank') {
          externalUrls.push(u);
        }
      }
    });

    await Promise.all(['Page.enable', 'Runtime.enable', 'Log.enable', 'Network.enable'].map((m) => browser.call(m)));
    await browser.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 2, mobile: false });

    await t.test('桌機載入 3D 辦公室、驗證原生像素比、6 名牌與相隔 1 秒靜止對照', async () => {
      await browser.call('Page.navigate', { url: baseUrl + '/' });
      await until("document.querySelector('#connection')?.dataset.state === 'online'");
      await until("Boolean(window.__office3dDebug && document.querySelector('#office-3d-view canvas'))");
      await wait(900);

      const dbg = await evaluate('window.__office3dDebug.getState()');
      assert.equal(dbg.isSimulation, false);
      assert.equal(dbg.pixelRatio, 2, '應保留原生 devicePixelRatio');
      assert.equal(Object.keys(dbg.actors).length, 6);

      const npCount = await evaluate("document.querySelectorAll('.office3d-nameplate').length");
      assert.equal(npCount, 6);

      // Capture live overview + 1-second static comparison pair
      await capture('office-3d-desktop-live.png');
      await capture('office-3d-static-t0.png');
      await wait(1000);
      await capture('office-3d-static-t1.png');

      // Hover nameplate reveals full name
      const npRect = await evaluate(`(() => {
        const el = document.querySelector('.office3d-nameplate[data-actor="ops"]');
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      await browser.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: npRect.x, y: npRect.y });
      await wait(200);
      const fullVisible = await evaluate(`(() => {
        const el = document.querySelector('.office3d-nameplate[data-actor="ops"] .np-full');
        return getComputedStyle(el).display !== 'none';
      })()`);
      assert.equal(fullVisible, true, 'hover 名牌應展開全名');
      await capture('office-3d-hover-nameplate.png');

      // Camera presets close-up captures (glass corner ops & research zone)
      await evaluate("window.__office3dDebug.focusCamera('ops')");
      await wait(850);
      await capture('office-3d-closeup-ops.png');

      await evaluate("window.__office3dDebug.focusCamera('vision')");
      await wait(850);
      await capture('office-3d-closeup-vision.png');

      await evaluate("window.__office3dDebug.focusCamera('overview')");
      await wait(850);
    });

    await t.test('3D／Q 版 2D／工作區表格切換正常', async () => {
      await evaluate("document.querySelector('#show-office').click()");
      await until("!document.querySelector('#office-view').hidden");
      assert.equal(await evaluate("document.querySelector('#office-3d-view').hidden"), true);
      await wait(250);
      await capture('office-2d-preserved.png');

      await evaluate("document.querySelector('#show-table').click()");
      await until("!document.querySelector('#table-view').hidden");
      await wait(250);
      await capture('office-table-preserved.png');

      await evaluate("document.querySelector('#show-office-3d').click()");
      await until("!document.querySelector('#office-3d-view').hidden");
      await wait(300);
    });

    await t.test('直入 ?simulate=1 回 200 並啟動純瀏覽器模擬展示，可正常退出', async () => {
      const resp = await fetch(baseUrl + '/?simulate=1');
      assert.equal(resp.status, 200);

      await browser.call('Page.navigate', { url: baseUrl + '/?simulate=1' });
      await until("Boolean(window.__office3dDebug && window.__office3dDebug.getState().isSimulation === true)");
      await wait(1400);

      const badgeHidden = await evaluate("document.querySelector('#office3d-sim-badge').hidden");
      assert.equal(badgeHidden, false, 'Simulation 標記必須可見');
      assert.match(await evaluate("document.querySelector('#office3d-sim-badge').innerText"), /SIMULATION/);
      await capture('office-3d-simulation.png');

      // Exit simulation cleanly
      await evaluate("document.querySelector('#office3d-sim-exit').click()");
      await until("window.__office3dDebug.getState().isSimulation === false");
      assert.equal(await evaluate("document.querySelector('#office3d-sim-badge').hidden"), true);
      assert.equal(await evaluate("new URLSearchParams(location.search).get('simulate')"), null);
    });

    await t.test('手機尺寸無橫向捲動且 3D／模擬控制正常顯示', async () => {
      await browser.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await browser.call('Page.navigate', { url: baseUrl + '/' });
      await until("document.querySelector('#connection')?.dataset.state === 'online'");
      await until("Boolean(window.__office3dDebug && document.querySelector('#office-3d-view canvas'))");
      await wait(800);

      const scrollW = await evaluate('document.documentElement.scrollWidth');
      assert.ok(scrollW <= 390, `手機寬度產生橫向捲動: ${scrollW}`);
      await capture('office-3d-mobile-live.png');

      // Trigger Simulate Work from bottom button on mobile
      await evaluate("document.querySelector('#sim-toggle-btn').click()");
      await until("window.__office3dDebug.getState().isSimulation === true");
      await wait(900);
      await capture('office-3d-mobile-sim.png');
    });

    await t.test('無腳本錯誤、無 CSP 違規、無外部請求', () => {
      assert.deepEqual(errors, []);
      assert.deepEqual(externalUrls, []);
    });
  } finally {
    await browser.close();
  }
});
