import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

import './office3d.css';
import {
  CAMERA_PRESETS,
  DEPARTMENT_THEMES,
  SHARED_STATION,
  SIGNAL_ALERT_MS,
  STATUS_LABELS,
  UNASSIGNED_DEPARTMENT,
} from './constants.js';
import { isDeskStatus } from './seating.js';
import { buildOfficeScene } from './sceneBuilder.js';
import { createCharacterManager } from './characters.js';
import { createSimulationEngine } from './simulation.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const clockFmt = new Intl.DateTimeFormat('zh-TW', {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function connectOffice3D({ container, onInspectActor, onSimulationChange } = {}) {
  if (!container) return null;

  const shell = el('div', 'office3d-shell');
  const canvasHost = el('div', 'office3d-canvas-host');
  const labelsHost = el('div', 'office3d-labels');

  // Top HUD
  const hudTop = el('div', 'office3d-hud-top');
  const hudLeft = el('div', 'office3d-hud-left');
  const hudRight = el('div', 'office3d-hud-right');

  const healthPill = el('div', 'office3d-pill');
  healthPill.id = 'office3d-health';
  healthPill.dataset.health = 'idle';
  const healthDot = el('span', 'dot');
  const healthText = el('span', '', '等待 Orca 狀態…');
  healthPill.append(healthDot, healthText);

  const simBadge = el('div', 'office3d-sim-badge');
  simBadge.id = 'office3d-sim-badge';
  simBadge.hidden = true;
  const simBadgeLabel = el('span', '', 'SIMULATION · 模擬展示（未寫入真資料）');
  const simExitBtn = el('button', 'office3d-sim-exit', '退出模擬');
  simExitBtn.id = 'office3d-sim-exit';
  simExitBtn.type = 'button';
  simBadge.append(simBadgeLabel, simExitBtn);

  hudLeft.append(healthPill, simBadge);

  const telemetryPill = el('div', 'office3d-pill');
  telemetryPill.id = 'office3d-telemetry';
  telemetryPill.textContent = '同步：— · 心跳 5m';
  hudRight.append(telemetryPill);

  hudTop.append(hudLeft, hudRight);

  // Bottom Control Bar
  const hudBottom = el('div', 'office3d-hud-bottom');
  const camGroup = el('div', 'office3d-cameras');
  camGroup.setAttribute('role', 'group');
  camGroup.setAttribute('aria-label', '3D 視角切換');

  const camButtons = new Map();
  let activePreset = 'overview';
  for (const [key, preset] of Object.entries(CAMERA_PRESETS)) {
    const btn = el('button', 'office3d-cam-btn', preset.label);
    btn.type = 'button';
    btn.dataset.camera = key;
    btn.setAttribute('aria-pressed', String(key === activePreset));
    camButtons.set(key, btn);
    camGroup.append(btn);
  }

  const simActions = el('div', 'office3d-sim-actions');
  const simToggleBtn = el('button', 'office3d-sim-btn', 'Simulate Work');
  simToggleBtn.id = 'sim-toggle-btn';
  simToggleBtn.type = 'button';
  simToggleBtn.setAttribute('aria-pressed', 'false');
  simActions.append(simToggleBtn);

  hudBottom.append(camGroup, simActions);
  shell.append(canvasHost, labelsHost, hudTop, hudBottom);

  // Department summary strip below 3D stage
  const roster = el('div', 'office3d-roster');
  roster.id = 'office3d-roster';
  const deptCards = new Map();
  for (const key of ['ops', 'vision', 'game']) {
    const theme = DEPARTMENT_THEMES[key];
    const card = el('button', 'office3d-dept-card');
    card.type = 'button';
    card.dataset.department = key;
    card.dataset.status = 'unknown';
    const title = el('div', 'office3d-dept-title');
    const swatch = el('span', `office3d-dept-swatch ${key}`);
    title.append(swatch, el('span', '', theme.botName));
    const stateSpan = el('span', 'office3d-dept-state', '未知');
    const meta = el('div', 'office3d-dept-meta', `${theme.role} · 0 進行 / 0 代理`);
    card.append(title, stateSpan, meta);
    deptCards.set(key, { card, stateSpan, meta });
    roster.append(card);
  }

  const footnote = el(
    'p',
    'office3d-footnote',
    '3D 辦公室僅讀本機 Orca 真實狀態（127.0.0.1），工作資料 10 分鐘過期、5 分鐘本機心跳、讀取失敗或 45 分鐘無訊號才警示（Idle 為正常）；Bot 分區採用青綠／暖橘／薄荷假設色，牆上無真實額度來源不編造。',
  );

  container.replaceChildren(shell, roster, footnote);

  // WebGL Setup
  let renderer;
  let webglAvailable = true;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
  } catch {
    webglAvailable = false;
  }

  if (!webglAvailable || !renderer) {
    const fb = el('div', 'office3d-fallback');
    fb.innerHTML = '<div><h2>目前瀏覽器未啟用 WebGL</h2><p>請切換至「Q 版 2D」或「工作區表格」檢視本機 Orca 即時狀態。</p></div>';
    shell.append(fb);
    return {
      update() {},
      setVisible() {},
      setSimulation() {},
      isSimulation: () => false,
    };
  }

  const nativeDpr = window.devicePixelRatio || 1;
  renderer.setPixelRatio(nativeDpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  canvasHost.append(renderer.domElement);

  const gl = renderer.getContext();
  let gpuRendererStr = '';
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) gpuRendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
  } catch {
    // Ignore restricted WebGL debug info.
  }

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const isSoftwareWebGL = /swiftshader|llvmpipe|software|basic render/i.test(gpuRendererStr);

  // Scene & Warm Architectural Lighting
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e6e1d5');

  const baseFov = 36;
  const camera = new THREE.PerspectiveCamera(baseFov, 16 / 10, 0.5, 95);
  camera.position.set(...CAMERA_PRESETS.overview.pos);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...CAMERA_PRESETS.overview.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 8.5;
  controls.maxDistance = 31;
  controls.minPolarAngle = 0.28;
  controls.maxPolarAngle = Math.PI * 0.43;
  controls.minAzimuthAngle = -Math.PI * 0.12;
  controls.maxAzimuthAngle = Math.PI * 0.62;
  controls.panSpeed = 0.72;
  controls.update();

  // Balanced studio daylight (matte crispness, zero harsh flicker)
  const hemi = new THREE.HemisphereLight('#fffdf8', '#c6baa7', 1.12);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight('#fff6e8', 1.42);
  keyLight.position.set(14, 21, 13);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.left = -16;
  keyLight.shadow.camera.right = 16;
  keyLight.shadow.camera.top = 13;
  keyLight.shadow.camera.bottom = -13;
  keyLight.shadow.camera.near = 4;
  keyLight.shadow.camera.far = 52;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#d8eef5', 0.42);
  fillLight.position.set(-14, 11, -8);
  scene.add(fillLight);

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4);
  const officeScene = buildOfficeScene(scene, maxAniso);
  const charManager = createCharacterManager(scene, maxAniso);

  // Subtle Bloom postprocessing (degrades first on low FPS / software WebGL / reduced motion!)
  let bloomEnabled = !isSoftwareWebGL && !reducedMotionQuery.matches;
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(800, 500), 0.18, 0.32, 0.90);
  composer.addPass(renderPass);
  composer.addPass(bloomPass);

  // Build projected 2D nameplates (small & low-contrast by default; hover/tap reveals full name)
  const nameplates = new Map();
  let expandedActorId = null;
  let hoveredActorId = null;

  for (const [id, actor] of charManager.actors.entries()) {
    const btn = el('button', 'office3d-nameplate');
    btn.type = 'button';
    btn.dataset.actor = id;
    btn.dataset.status = 'unknown';
    const dot = el('span', 'np-dot');
    const shortSpan = el('span', 'np-short', actor.shortLabel);
    const fullSpan = el('span', 'np-full', `${actor.fullName} · ${actor.role}`);
    btn.append(dot, shortSpan, fullSpan);

    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      const isTouch = window.matchMedia('(hover: none)').matches;
      if (isTouch && expandedActorId !== id) {
        setExpandedActor(id);
        return;
      }
      setExpandedActor(id);
      triggerInspect(id);
    });

    labelsHost.append(btn);
    nameplates.set(id, { btn, shortSpan, fullSpan });
  }

  function setExpandedActor(id) {
    expandedActorId = id;
    for (const [key, np] of nameplates.entries()) {
      np.btn.classList.toggle('is-expanded', key === id);
    }
  }

  function setHoveredActor(id) {
    if (hoveredActorId === id) return;
    hoveredActorId = id;
    for (const [key, np] of nameplates.entries()) {
      np.btn.classList.toggle('is-hovered', key === id);
    }
    renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
  }

  function triggerInspect(actorId) {
    const actor = charManager.actors.get(actorId);
    if (!actor || !onInspectActor) return;
    onInspectActor({
      id: actorId,
      kind: actor.kind,
      fullName: actor.fullName,
      role: actor.role,
      status: actor.status,
      detail: actor.detailData,
      isSimulation,
    });
  }

  // Click department summary cards -> focus camera & inspect
  for (const [key, { card }] of deptCards.entries()) {
    card.addEventListener('click', () => {
      focusCamera(key);
      triggerInspect(key);
    });
  }

  // Camera smooth transition state
  let cameraTween = null;
  function scaledPresetPos(presetKey) {
    const preset = CAMERA_PRESETS[presetKey];
    const base = new THREE.Vector3(...preset.pos);
    const target = new THREE.Vector3(...preset.target);
    // On narrow/portrait mobile viewports, pull overview back gently so the entire room fits cleanly.
    if (presetKey === 'overview' && width < 700) {
      const offset = base.clone().sub(target).multiplyScalar(1.24);
      return target.clone().add(offset);
    }
    return base;
  }

  function focusCamera(presetKey) {
    const preset = CAMERA_PRESETS[presetKey];
    if (!preset) return;
    activePreset = presetKey;
    for (const [key, btn] of camButtons.entries()) {
      btn.setAttribute('aria-pressed', String(key === presetKey));
    }
    cameraTween = {
      t: 0,
      duration: reducedMotionQuery.matches ? 0.01 : 0.65,
      fromPos: camera.position.clone(),
      toPos: scaledPresetPos(presetKey),
      fromTarget: controls.target.clone(),
      toTarget: new THREE.Vector3(...preset.target),
    };
  }

  for (const [key, btn] of camButtons.entries()) {
    btn.addEventListener('click', () => focusCamera(key));
  }
  controls.addEventListener('start', () => {
    cameraTween = null;
  });

  // Pointer hover & click raycasting on 3D characters
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerDownPos = null;

  function pickActorAt(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const roots = [...charManager.actors.values()].map((a) => a.root);
    const hits = raycaster.intersectObjects(roots, true);
    for (const hit of hits) {
      if (hit.object.userData?.actorId) return hit.object.userData.actorId;
    }
    return null;
  }

  renderer.domElement.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      setHoveredActor(pickActorAt(e.clientX, e.clientY));
    }
  });
  renderer.domElement.addEventListener('pointerdown', (e) => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
  });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!pointerDownPos) return;
    const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    pointerDownPos = null;
    if (moved > 8) return;
    const hitId = pickActorAt(e.clientX, e.clientY);
    if (hitId) {
      if (e.pointerType !== 'mouse' && expandedActorId !== hitId) {
        setExpandedActor(hitId);
      } else {
        setExpandedActor(hitId);
        triggerInspect(hitId);
      }
    } else {
      setExpandedActor(null);
    }
  });

  // State & Simulation management
  const simEngine = createSimulationEngine();
  let isSimulation = false;
  let simTimer = null;
  let lastLiveSnapshot = null;
  let lastLiveConnection = 'loading';
  let currentOfficeData = null;
  let currentAlertActive = false;

  function deriveFallbackOffice3d(snap, connState) {
    // Compatible with fixtures (like office-state-check.mjs) that don't include office3d
    const agents = (snap?.workspaces ?? []).flatMap((w) =>
      w.agents.map((a) => ({ ...a, workspaceId: w.id, section: w.section })),
    );
    const priority = ['error', 'waiting', 'working', 'done', 'idle', 'unknown'];
    const employees = ['claude', 'codex', 'antigravity'].map((key) => {
      const list = agents.filter((a) => a.model === key);
      const sorted = [...list].sort((a, b) => priority.indexOf(a.status) - priority.indexOf(b.status));
      const status = sorted[0]?.status ?? (snap ? 'idle' : 'unknown');
      return {
        key,
        name: key === 'antigravity' ? 'Antigravity' : key[0].toUpperCase() + key.slice(1),
        shortLabel: key === 'antigravity' ? 'AGY' : key[0].toUpperCase() + key.slice(1),
        fullName: `${key === 'antigravity' ? 'Antigravity' : key[0].toUpperCase() + key.slice(1)} · AI 員工`,
        status,
        // The 2D snapshot carries no department, so active work uses the shared bench.
        activeDepartment: isDeskStatus(status) ? UNASSIGNED_DEPARTMENT : null,
        counts: {
          total: list.length,
          working: list.filter((a) => a.status === 'working').length,
          waiting: list.filter((a) => a.status === 'waiting').length,
          done: list.filter((a) => a.status === 'done').length,
          idle: list.filter((a) => a.status === 'idle').length,
          error: list.filter((a) => a.status === 'error').length,
          expired: 0,
        },
        tasks: sorted,
      };
    });
    const departments = ['ops', 'vision', 'game'].map((key) => {
      const theme = DEPARTMENT_THEMES[key];
      return {
        key,
        name: theme.botName,
        shortLabel: theme.shortLabel,
        fullName: theme.fullName,
        zoneLabel: theme.zoneLabel,
        role: theme.role,
        prop: theme.prop,
        color: theme.primary,
        colorSource: theme.colorSource,
        configured: false,
        status: 'unknown',
        counts: { total: 0, working: 0, waiting: 0, error: 0, expired: 0 },
        tasks: [],
      };
    });
    return {
      quotaSource: null,
      departments,
      employees,
      handoffs: [],
      stats: {
        totalAgents: agents.length,
        working: agents.filter((a) => a.status === 'working').length,
        waiting: agents.filter((a) => a.status === 'waiting').length,
        done: agents.filter((a) => a.status === 'done').length,
        idle: agents.filter((a) => a.status === 'idle').length,
        error: agents.filter((a) => a.status === 'error').length,
        unknown: agents.filter((a) => a.status === 'unknown').length,
        expired: 0,
        activeWorkspaces: snap?.workspaces?.length ?? 0,
        partial: Boolean(snap?.partial),
      },
      telemetry: {
        lastHeartbeatAt: snap?.sampledAt ?? null,
        lastSignalAt: snap?.sampledAt ?? null,
        readFailed: connState === 'offline',
        signalStale: false,
        alertActive: connState === 'offline',
        alertReason: connState === 'offline' ? 'read_failed' : null,
      },
    };
  }

  function renderDataToScene(snap, connState, { instant = false } = {}) {
    const office3d = snap?.office3d ?? deriveFallbackOffice3d(snap, connState);
    currentOfficeData = office3d;

    // Evaluate 3D alert rule: ONLY read failure OR >= 45 min no signal! Idle is normal.
    const now = Date.now();
    const lastSig = office3d.telemetry?.lastSignalAt ?? snap?.sampledAt ?? null;
    const noSignal45m = Boolean(lastSig && now - lastSig >= SIGNAL_ALERT_MS);
    const readFailed = !isSimulation && (connState === 'offline' || Boolean(office3d.telemetry?.readFailed));
    const signalStale = !isSimulation && (Boolean(office3d.telemetry?.signalStale) || noSignal45m);
    currentAlertActive = readFailed || signalStale;

    // Update top HUD pills
    if (isSimulation) {
      healthPill.dataset.health = 'working';
      healthText.textContent = `忙碌日展示 · ${snap?.phaseName ?? '運作中'}`;
    } else if (readFailed) {
      healthPill.dataset.health = 'alert';
      healthText.textContent = '警示：無法讀取 Orca 資料';
    } else if (signalStale) {
      healthPill.dataset.health = 'alert';
      healthText.textContent = '警示：超過 45 分鐘無訊號';
    } else if (!snap) {
      healthPill.dataset.health = 'idle';
      healthText.textContent = '狀態未知 · 等待首次同步';
    } else if ((office3d.stats?.working ?? 0) > 0 || (office3d.stats?.waiting ?? 0) > 0) {
      healthPill.dataset.health = 'working';
      healthText.textContent = `即時連線 · ${office3d.stats.working} 進行 / ${office3d.stats.waiting} 待回應`;
    } else {
      healthPill.dataset.health = 'idle';
      healthText.textContent = 'Idle 正常 · 休息室靜坐待命';
    }

    const syncLabel = snap?.sampledAt ? clockFmt.format(snap.sampledAt) : '未知';
    const hbLabel = office3d.telemetry?.lastHeartbeatAt ? clockFmt.format(office3d.telemetry.lastHeartbeatAt) : syncLabel;
    telemetryPill.textContent = isSimulation
      ? `模擬時間：${syncLabel} · 純瀏覽器展示`
      : `同步：${syncLabel} · 心跳(5m)：${hbLabel}`;

    // Update Wall Stats Monitor
    officeScene.wallStatsDisplay.update({
      stats: snap ? office3d.stats : null,
      sampledAt: snap?.sampledAt ?? null,
      telemetry: office3d.telemetry,
      isSimulation,
      connectionState: connState,
      departments: office3d.departments,
    });

    // Update 3D characters & nameplates
    // Only mark initial placement settled once a real (or simulated) snapshot arrives,
    // so characters who are already working start cleanly seated at their desks on first load.
    charManager.applyOfficeState(office3d, { instant, markInitialized: Boolean(snap) });

    for (const dept of office3d.departments ?? []) {
      const np = nameplates.get(dept.key);
      if (np) {
        np.btn.dataset.status = dept.status;
        np.fullSpan.textContent = `${dept.fullName} · ${STATUS_LABELS[dept.status] ?? '未知'}`;
      }
      const cardRef = deptCards.get(dept.key);
      if (cardRef) {
        cardRef.card.dataset.status = dept.status;
        cardRef.stateSpan.textContent = STATUS_LABELS[dept.status] ?? '未知';
        cardRef.meta.textContent = `${dept.role} · ${dept.counts?.working ?? 0} 進行 / ${dept.counts?.total ?? 0} 代理`;
      }
    }

    for (const emp of office3d.employees ?? []) {
      const np = nameplates.get(emp.key);
      if (np) {
        np.btn.dataset.status = emp.status;
        const suffix = emp.workExpired ? '已過期回休息室' : (STATUS_LABELS[emp.status] ?? '未知');
        const unassigned = !emp.workExpired && isDeskStatus(emp.status) &&
          !Object.hasOwn(DEPARTMENT_THEMES, emp.activeDepartment ?? '');
        np.btn.dataset.seat = unassigned ? UNASSIGNED_DEPARTMENT : '';
        np.fullSpan.textContent = unassigned
          ? `${emp.fullName} · ${suffix} · ${SHARED_STATION.label}（${SHARED_STATION.sublabel}）`
          : `${emp.fullName} · ${suffix}`;
      }
    }
  }

  function setSimulation(active, { syncUrl = true } = {}) {
    const next = Boolean(active);
    if (isSimulation === next && (next || lastLiveSnapshot)) return;
    isSimulation = next;
    simBadge.hidden = !isSimulation;
    simToggleBtn.setAttribute('aria-pressed', String(isSimulation));
    simToggleBtn.textContent = isSimulation ? '退出模擬' : 'Simulate Work';
    shell.dataset.simulation = String(isSimulation);

    clearInterval(simTimer);
    charManager.resetHandoffs();

    if (syncUrl) {
      try {
        const url = new URL(window.location.href);
        if (isSimulation) url.searchParams.set('simulate', '1');
        else url.searchParams.delete('simulate');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      } catch {
        // Ignore history restriction on synthetic test origins.
      }
    }

    if (isSimulation) {
      const firstSim = simEngine.reset(Date.now());
      renderDataToScene(firstSim, 'online', { instant: false });
      simTimer = setInterval(() => {
        if (!isVisible || document.hidden) return;
        renderDataToScene(simEngine.next(Date.now()), 'online', { instant: false });
      }, 6500);
    } else {
      renderDataToScene(lastLiveSnapshot, lastLiveConnection, { instant: false });
    }

    if (onSimulationChange) onSimulationChange(isSimulation);
  }

  simToggleBtn.addEventListener('click', () => setSimulation(!isSimulation));
  simExitBtn.addEventListener('click', () => setSimulation(false));

  // Responsive ResizeObserver + DPR-only change tracking (e.g. moving window across 1x/2x monitors)
  let width = 0;
  let height = 0;
  let currentDpr = 0;
  function resize() {
    const rect = canvasHost.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(220, Math.floor(rect.height));
    const dpr = window.devicePixelRatio || 1;
    if (w === width && h === height && dpr === currentDpr) return;
    width = w;
    height = h;
    currentDpr = dpr;
    camera.aspect = w / h;
    // Preserve enough horizontal room to see the outer workstations in portrait view.
    const halfFov = THREE.MathUtils.degToRad(baseFov / 2);
    const portraitScale = Math.max(1, 1.46 / camera.aspect);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(halfFov) * portraitScale));
    camera.updateProjectionMatrix();
    if (activePreset === 'overview' && !cameraTween) {
      camera.position.copy(scaledPresetPos('overview'));
      controls.update();
    }
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
  }

  let dprMediaQuery = null;
  function watchDpr() {
    if (dprMediaQuery) dprMediaQuery.removeEventListener('change', onDprChange);
    dprMediaQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    dprMediaQuery.addEventListener('change', onDprChange, { once: true });
  }
  function onDprChange() {
    resize();
    watchDpr();
  }
  watchDpr();
  window.addEventListener('resize', resize);

  const ro = new ResizeObserver(resize);
  ro.observe(canvasHost);
  resize();

  // Animation loop with Adaptive Effects Degradation (degrade bloom first, preserve native DPR!)
  let isVisible = true;
  let rafId = 0;
  let lastTime = performance.now();
  let elapsedSec = 0;
  let slowFrames = 0;
  const projVec = new THREE.Vector3();

  function projectNameplates() {
    for (const [id, actor] of charManager.actors.entries()) {
      const np = nameplates.get(id);
      if (!np) continue;
      projVec.set(
        actor.root.position.x,
        actor.root.position.y + 2.08 + actor.rig.position.y,
        actor.root.position.z,
      );
      projVec.project(camera);
      const visible = projVec.z >= -1 && projVec.z <= 1;
      np.btn.hidden = !visible;
      if (!visible) continue;
      const sx = (projVec.x * 0.5 + 0.5) * width;
      const sy = (-projVec.y * 0.5 + 0.5) * height;
      np.btn.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  function tick(nowMs) {
    rafId = requestAnimationFrame(tick);
    if (!isVisible || document.hidden) {
      lastTime = nowMs;
      return;
    }
    if ((window.devicePixelRatio || 1) !== currentDpr) {
      resize();
    }
    const rawDt = nowMs - lastTime;
    lastTime = nowMs;
    const dt = Math.min(0.05, Math.max(0.001, rawDt / 1000));
    elapsedSec += dt;

    // Degrade effects first if sustained low FPS (<24fps)
    if (bloomEnabled && rawDt > 44) {
      slowFrames += 1;
      if (slowFrames >= 24) {
        bloomEnabled = false;
      }
    } else if (slowFrames > 0) {
      slowFrames -= 1;
    }

    // Smooth camera preset tween
    if (cameraTween) {
      cameraTween.t = Math.min(1, cameraTween.t + dt / cameraTween.duration);
      const ease = 1 - (1 - cameraTween.t) ** 3;
      camera.position.lerpVectors(cameraTween.fromPos, cameraTween.toPos, ease);
      controls.target.lerpVectors(cameraTween.fromTarget, cameraTween.toTarget, ease);
      if (cameraTween.t >= 1) cameraTween = null;
    }

    controls.update();

    const activeRatio = currentOfficeData?.stats?.totalAgents
      ? (currentOfficeData.stats.working + currentOfficeData.stats.waiting) / currentOfficeData.stats.totalAgents
      : 0.25;
    officeScene.updateDynamic(elapsedSec, {
      activeLevel: activeRatio,
      alertActive: currentAlertActive,
    });
    charManager.update(dt, elapsedSec, reducedMotionQuery.matches);

    if (bloomEnabled) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }

    projectNameplates();
  }

  rafId = requestAnimationFrame(tick);

  // Expose read-only diagnostic helper for automated testing
  window.__office3dDebug = {
    getState: () => ({
      isSimulation,
      bloomEnabled,
      pixelRatio: renderer.getPixelRatio(),
      alertActive: currentAlertActive,
      activePreset,
      actors: Object.fromEntries(
        [...charManager.actors.entries()].map(([id, a]) => [id, {
          status: a.status,
          mode: a.targetMode,
          pos: [Number(a.root.position.x.toFixed(2)), Number(a.root.position.z.toFixed(2))],
          walking: a.waypoints.length > 0,
          handoff: Boolean(a.handoff),
        }]),
      ),
    }),
    focusCamera,
    setSimulation,
  };

  return {
    update(snap, connState) {
      lastLiveSnapshot = snap;
      lastLiveConnection = connState;
      if (!isSimulation) {
        renderDataToScene(snap, connState, { instant: false });
      }
    },
    setVisible(visible) {
      isVisible = Boolean(visible);
      if (isVisible) {
        resize();
        lastTime = performance.now();
      }
    },
    setSimulation,
    isSimulation: () => isSimulation,
    destroy() {
      cancelAnimationFrame(rafId);
      clearInterval(simTimer);
      ro.disconnect();
      window.removeEventListener('resize', resize);
      if (dprMediaQuery) dprMediaQuery.removeEventListener('change', onDprChange);
      controls.dispose();
      renderer.dispose();
    },
  };
}

// Expose globally for web/app.js integration
window.connectOffice3D = connectOffice3D;
window.dispatchEvent(new Event('office3d:ready'));
