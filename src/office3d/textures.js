import * as THREE from 'three';

function makeTexture(canvas, { repeatX = 1, repeatY = 1, anisotropy = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

/** High-res warm matte oak plank floor texture */
export function createWoodFloorTexture(anisotropy = 8) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ddd1be';
  ctx.fillRect(0, 0, 1024, 1024);

  const plankH = 64;
  for (let row = 0; row < 16; row += 1) {
    const y = row * plankH;
    const shift = (row % 3) * 180;
    for (let col = -1; col < 4; col += 1) {
      const x = col * 340 + shift;
      const shade = ((row * 7 + col * 13) % 5) - 2;
      const r = 219 + shade * 3;
      const g = 205 + shade * 3;
      const b = 183 + shade * 2;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x + 2, y + 2, 336, plankH - 4);

      // Subtle wood grain strokes
      ctx.strokeStyle = 'rgba(155, 134, 108, 0.14)';
      ctx.lineWidth = 1.5;
      for (let gLine = 0; gLine < 4; gLine += 1) {
        const gy = y + 10 + gLine * 14 + ((row + col) % 3);
        ctx.beginPath();
        ctx.moveTo(x + 6, gy);
        ctx.bezierCurveTo(x + 110, gy + 2, x + 220, gy - 2, x + 332, gy + 1);
        ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(145, 128, 106, 0.24)';
    ctx.fillRect(0, y, 1024, 2);
  }
  return makeTexture(c, { repeatX: 3, repeatY: 2, anisotropy });
}

/** High-res ceramic pantry tile texture */
export function createPantryTileTexture(anisotropy = 8) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#eae5d9';
  ctx.fillRect(0, 0, 512, 512);
  const step = 64;
  for (let y = 0; y < 512; y += step) {
    for (let x = 0; x < 512; x += step) {
      const alt = ((x + y) / step) % 2 === 0;
      ctx.fillStyle = alt ? '#eee9de' : '#e4dfd2';
      ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
    }
  }
  ctx.strokeStyle = 'rgba(165, 158, 144, 0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += step) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
  }
  return makeTexture(c, { repeatX: 2, repeatY: 1.5, anisotropy });
}

/**
 * High-resolution department rug texture with crisp, unobstructed floor typography
 * placed cleanly in the open foreground edge strip (bottom 22% of the rug).
 */
export function createDepartmentRugTexture({ base, border, textColor, label, sublabel = '' }, anisotropy = 8) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 768;
  const ctx = c.getContext('2d');

  // Woven matte base
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 1024, 768);

  // Subtle woven fabric cross-hatch texture
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let y = 0; y < 768; y += 8) ctx.fillRect(0, y, 1024, 2);
  ctx.fillStyle = 'rgba(0,0,0,0.04)';
  for (let x = 0; x < 1024; x += 12) ctx.fillRect(x, 0, 2, 768);

  // Crisp inner architectural border (solid lines only — zero dashed lines)
  ctx.strokeStyle = border;
  ctx.lineWidth = 10;
  ctx.strokeRect(20, 20, 984, 728);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, 952, 696);

  // Clear unobstructed foreground label band at bottom of rug
  ctx.fillStyle = 'rgba(14, 22, 24, 0.28)';
  ctx.fillRect(40, 594, 944, 130);

  // Crisp accent bar
  ctx.fillStyle = border;
  ctx.fillRect(62, 616, 10, 86);

  // Department title text (large, razor-sharp, high contrast)
  ctx.fillStyle = textColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = '700 50px "Segoe UI", "Microsoft JhengHei", "PingFang TC", sans-serif';
  ctx.fillText(label, 92, sublabel ? 644 : 660);

  if (sublabel) {
    ctx.fillStyle = 'rgba(245, 250, 248, 0.80)';
    ctx.font = '500 28px "Segoe UI", "Microsoft JhengHei", "PingFang TC", sans-serif';
    ctx.fillText(sublabel, 92, 694);
  }

  return makeTexture(c, { anisotropy });
}

/** High-res dynamic Wall Command Monitor (Real Orca stats + Sync time + No fabricated quota) */
export function createWallStatsDisplay(anisotropy = 8) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 420;
  const ctx = canvas.getContext('2d');
  const texture = makeTexture(canvas, { anisotropy });
  let lastKey = '';

  const clockFmt = new Intl.DateTimeFormat('zh-TW', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });

  function draw(state) {
    const {
      stats,
      sampledAt,
      telemetry,
      isSimulation,
      connectionState,
      departments = [],
    } = state;

    const alertActive = !isSimulation && Boolean(
      connectionState === 'offline' || telemetry?.alertActive,
    );
    const alertReason = !isSimulation
      ? (connectionState === 'offline' || telemetry?.readFailed
        ? '警示：無法讀取 Orca 資料'
        : telemetry?.signalStale ? '警示：超過 45 分鐘無訊號' : null)
      : null;

    const key = JSON.stringify([
      stats, sampledAt, telemetry?.lastHeartbeatAt, alertActive, alertReason, isSimulation,
      departments.map((d) => [d.key, d.status, d.counts?.working, d.counts?.total]),
    ]);
    if (key === lastKey) return;
    lastKey = key;

    // Deep slate matte monitor background
    ctx.fillStyle = '#121b24';
    ctx.fillRect(0, 0, 1024, 420);

    // Subtle top accent bar
    ctx.fillStyle = isSimulation ? '#d98f32' : alertActive ? '#d9534f' : '#2a9d8f';
    ctx.fillRect(0, 0, 1024, 10);

    // Header row
    ctx.fillStyle = '#edf5f8';
    ctx.font = '700 32px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('ORCA AI 辦公室即時總覽', 36, 48);

    // Mode / Health pill
    const pillText = isSimulation
      ? 'SIMULATION · 展示模式'
      : alertActive
        ? alertReason
        : (stats?.working > 0 ? '連線正常 · 作業中' : '連線正常 · Idle 正常');
    const pillBg = isSimulation ? '#4b3617' : alertActive ? '#4d1f24' : '#183c36';
    const pillStroke = isSimulation ? '#e6a84c' : alertActive ? '#ef6b61' : '#4ec9b0';
    const pillColor = isSimulation ? '#ffd996' : alertActive ? '#ffb4ad' : '#94f2da';
    ctx.font = '700 21px "Segoe UI", "Microsoft JhengHei", sans-serif';
    const pillW = Math.min(440, ctx.measureText(pillText).width + 38);
    ctx.fillStyle = pillBg;
    ctx.strokeStyle = pillStroke;
    ctx.lineWidth = 2;
    roundRect(ctx, 1024 - 36 - pillW, 27, pillW, 40, 20);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pillColor;
    ctx.textAlign = 'center';
    ctx.fillText(pillText, 1024 - 36 - pillW / 2, 48);

    // Divider
    ctx.fillStyle = '#243544';
    ctx.fillRect(36, 82, 952, 2);

    // 5 Real KPI cards (no double-counting, no fabricated numbers)
    const hasStats = Boolean(stats);
    const kpis = [
      { label: '工作中', val: hasStats ? String(stats.working) : '未知', color: '#6ee7d8' },
      { label: '待回應', val: hasStats ? String(stats.waiting) : '未知', color: '#f6c177' },
      { label: '待命 / 閒置', val: hasStats ? String((stats.done ?? 0) + (stats.idle ?? 0)) : '未知', color: '#a3c4dc' },
      { label: '異常', val: hasStats ? String(stats.error) : '未知', color: stats?.error > 0 ? '#ff8b82' : '#7a90a3' },
      { label: '總代理 (去重)', val: hasStats ? String(stats.totalAgents) : '未知', color: '#e8f1f8' },
    ];
    const cardW = 178;
    const gap = 15;
    kpis.forEach((kpi, idx) => {
      const x = 36 + idx * (cardW + gap);
      const y = 102;
      ctx.fillStyle = '#192633';
      ctx.strokeStyle = '#2a3d4e';
      ctx.lineWidth = 2;
      roundRect(ctx, x, y, cardW, 118, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#8fa4b8';
      ctx.textAlign = 'left';
      ctx.font = '600 19px "Segoe UI", "Microsoft JhengHei", sans-serif';
      ctx.fillText(kpi.label, x + 16, y + 30);

      ctx.fillStyle = kpi.color;
      ctx.font = '700 44px "Segoe UI", "Microsoft JhengHei", sans-serif';
      ctx.fillText(kpi.val, x + 16, y + 82);
    });

    // Department strip
    const deptY = 240;
    const deptW = 306;
    const deptGap = 17;
    const statusMap = {
      working: '工作中', waiting: '待回應', error: '異常', done: '待命', idle: '閒置正常', unknown: '未知',
    };
    departments.slice(0, 3).forEach((d, idx) => {
      const x = 36 + idx * (deptW + deptGap);
      ctx.fillStyle = '#17222d';
      ctx.strokeStyle = '#2a3c4c';
      ctx.lineWidth = 2;
      roundRect(ctx, x, deptY, deptW, 74, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = d.color || '#4ec9b0';
      ctx.fillRect(x + 12, deptY + 14, 8, 46);

      ctx.fillStyle = '#e7f0f7';
      ctx.textAlign = 'left';
      ctx.font = '700 21px "Segoe UI", "Microsoft JhengHei", sans-serif';
      ctx.fillText(d.name, x + 32, deptY + 28);

      ctx.fillStyle = '#9bb0c4';
      ctx.font = '500 18px "Segoe UI", "Microsoft JhengHei", sans-serif';
      const st = statusMap[d.status] ?? '未知';
      ctx.fillText(`${st} · ${d.counts?.working ?? 0} 進行 / ${d.counts?.total ?? 0} 代理`, x + 32, deptY + 54);
    });

    // Footer: Real Sync Time + 5m Local Heartbeat + Explicit Quota Note (never fabricated!)
    ctx.fillStyle = '#15202b';
    ctx.fillRect(0, 336, 1024, 84);
    ctx.fillStyle = '#243544';
    ctx.fillRect(0, 336, 1024, 2);

    const syncStr = sampledAt ? clockFmt.format(sampledAt) : '未知';
    const hbStr = telemetry?.lastHeartbeatAt ? clockFmt.format(telemetry.lastHeartbeatAt) : (sampledAt ? clockFmt.format(sampledAt) : '等待中');
    ctx.textAlign = 'left';
    ctx.fillStyle = '#c5d7e8';
    ctx.font = '600 20px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.fillText(`最近同步：${syncStr}    本機心跳 (5m)：${hbStr}`, 36, 366);

    ctx.fillStyle = '#8aa1b5';
    ctx.font = '500 18px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.fillText('額度資訊：無真實額度來源（不編造） · 工作資料 10 分鐘過期 · 讀取失敗或 45 分鐘無訊號才警示', 36, 398);

    texture.needsUpdate = true;
  }

  draw({ stats: null, sampledAt: null, telemetry: null, isSimulation: false, connectionState: 'loading', departments: [] });
  return { texture, update: draw };
}

/**
 * High-res Research Zone Animated US Map + Charts Screen ("研究區動畫圖表美國地圖終端").
 * Smooth gentle animation with zero flicker and zero dashed lines.
 */
export function createResearchMapDisplay(anisotropy = 8) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const texture = makeTexture(canvas, { anisotropy });

  // Stylized clean mainland US silhouette polygon (normalized to map box)
  const usPolygon = [
    [0.06, 0.16], [0.16, 0.14], [0.27, 0.15], [0.40, 0.15], [0.51, 0.17],
    [0.60, 0.22], [0.68, 0.25], [0.76, 0.22], [0.85, 0.16], [0.92, 0.13],
    [0.95, 0.21], [0.89, 0.30], [0.86, 0.40], [0.81, 0.51], [0.79, 0.65],
    [0.83, 0.79], [0.80, 0.85], [0.76, 0.76], [0.72, 0.68], [0.64, 0.69],
    [0.57, 0.72], [0.52, 0.82], [0.46, 0.86], [0.40, 0.75], [0.33, 0.69],
    [0.24, 0.68], [0.16, 0.64], [0.09, 0.56], [0.05, 0.43], [0.04, 0.29],
  ];

  const researchNodes = [
    { x: 0.14, y: 0.38, label: 'SF' },
    { x: 0.20, y: 0.22, label: 'SEA' },
    { x: 0.48, y: 0.66, label: 'AUS' },
    { x: 0.64, y: 0.33, label: 'CHI' },
    { x: 0.84, y: 0.34, label: 'NYC' },
    { x: 0.78, y: 0.68, label: 'MIA' },
  ];

  const links = [[0, 1], [0, 2], [2, 3], [3, 4], [2, 5], [4, 5], [1, 3]];

  function update(t, activeLevel = 0.5) {
    // Deep matte teal-navy screen
    ctx.fillStyle = '#111d24';
    ctx.fillRect(0, 0, 1024, 512);

    // Header
    ctx.fillStyle = '#192a34';
    ctx.fillRect(0, 0, 1024, 54);
    ctx.fillStyle = '#f4a261';
    ctx.fillRect(24, 16, 8, 22);
    ctx.fillStyle = '#edf5f8';
    ctx.font = '700 22px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('視覺研發監測終端 · 美國節點圖譜 & 模型訓練曲線', 44, 28);

    // Left panel: US Map box
    const mx = 26; const my = 72; const mw = 574; const mh = 340;
    ctx.fillStyle = '#15242d';
    ctx.strokeStyle = '#273e4c';
    ctx.lineWidth = 2;
    roundRect(ctx, mx, my, mw, mh, 12);
    ctx.fill();
    ctx.stroke();

    // Subtle solid coordinate grid (no dashed lines!)
    ctx.strokeStyle = 'rgba(94, 168, 178, 0.10)';
    ctx.lineWidth = 1;
    for (let gx = 1; gx < 6; gx += 1) {
      const px = mx + (mw / 6) * gx;
      ctx.beginPath(); ctx.moveTo(px, my + 8); ctx.lineTo(px, my + mh - 8); ctx.stroke();
    }
    for (let gy = 1; gy < 4; gy += 1) {
      const py = my + (mh / 4) * gy;
      ctx.beginPath(); ctx.moveTo(mx + 8, py); ctx.lineTo(mx + mw - 8, py); ctx.stroke();
    }

    // Draw US map silhouette
    const mapPadX = mx + 28; const mapPadY = my + 24;
    const mapW = mw - 56; const mapH = mh - 48;
    ctx.beginPath();
    usPolygon.forEach(([nx, ny], i) => {
      const px = mapPadX + nx * mapW;
      const py = mapPadY + ny * mapH;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = '#203c49';
    ctx.fill();
    ctx.strokeStyle = '#5bb7b1';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Solid clean network lines between US nodes
    ctx.strokeStyle = 'rgba(244, 162, 97, 0.38)';
    ctx.lineWidth = 2;
    for (const [a, b] of links) {
      const na = researchNodes[a];
      const nb = researchNodes[b];
      ctx.beginPath();
      ctx.moveTo(mapPadX + na.x * mapW, mapPadY + na.y * mapH);
      ctx.lineTo(mapPadX + nb.x * mapW, mapPadY + nb.y * mapH);
      ctx.stroke();
    }

    // Smooth traveling signal dots & steady node rings (no flicker)
    researchNodes.forEach((n, idx) => {
      const px = mapPadX + n.x * mapW;
      const py = mapPadY + n.y * mapH;
      const pulse = 0.5 + 0.5 * Math.sin(t * 1.4 + idx * 1.1);
      ctx.beginPath();
      ctx.arc(px, py, 8 + pulse * 5, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(110, 231, 216, ${0.22 + pulse * 0.25})`;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fillStyle = idx % 2 === 0 ? '#f4a261' : '#6ee7d8';
      ctx.fill();

      ctx.fillStyle = '#cde6ea';
      ctx.font = '600 13px "Segoe UI", sans-serif';
      ctx.fillText(n.label, px + 9, py - 6);
    });

    // Right panel top: Smooth animated line chart
    const cx = 618; const cy = 72; const cw = 380; const ch = 160;
    ctx.fillStyle = '#15242d';
    ctx.strokeStyle = '#273e4c';
    ctx.lineWidth = 2;
    roundRect(ctx, cx, cy, cw, ch, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#a9c5d1';
    ctx.font = '600 16px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.fillText('辨識精準度 / 推論曲線', cx + 16, cy + 24);

    // Draw smooth dual curves
    const speed = 0.6 + activeLevel * 0.6;
    drawChartWave(ctx, cx + 18, cy + 44, cw - 36, ch - 60, t * speed, '#6ee7d8', 0.0, 0.42);
    drawChartWave(ctx, cx + 18, cy + 44, cw - 36, ch - 60, t * speed * 0.8 + 1.5, '#f4a261', 0.16, 0.28);

    // Right panel bottom: Smooth bar telemetry
    const bx = 618; const by = 248; const bw = 380; const bh = 164;
    ctx.fillStyle = '#15242d';
    ctx.strokeStyle = '#273e4c';
    ctx.lineWidth = 2;
    roundRect(ctx, bx, by, bw, bh, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#a9c5d1';
    ctx.fillText('視覺特徵通道分布', bx + 16, by + 24);
    const barCount = 10;
    const barW = 24;
    const barGap = 11;
    for (let i = 0; i < barCount; i += 1) {
      const hNorm = 0.28 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.1 + i * 0.65));
      const bhVal = Math.round(hNorm * 98);
      const px = bx + 20 + i * (barW + barGap);
      const py = by + bh - 20 - bhVal;
      ctx.fillStyle = i % 3 === 0 ? '#e76f51' : '#3fb5a3';
      roundRect(ctx, px, py, barW, bhVal, 4);
      ctx.fill();
    }

    // Bottom status strip
    ctx.fillStyle = '#16252f';
    ctx.fillRect(26, 428, 972, 62);
    ctx.fillStyle = '#89a7b5';
    ctx.font = '500 18px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.fillText('US-WEST · US-CENTRAL · US-EAST  |  視覺辨識研發實驗室顯示面板（裝飾遙測）', 44, 460);

    texture.needsUpdate = true;
  }

  update(0, 0.4);
  return { texture, update };
}

function drawChartWave(ctx, x, y, w, h, phase, color, baseOffset, amp) {
  ctx.beginPath();
  const steps = 32;
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    const px = x + u * w;
    const v = 0.5 + baseOffset
      + Math.sin(u * Math.PI * 3.2 + phase) * amp * 0.55
      + Math.cos(u * Math.PI * 1.7 - phase * 0.6) * amp * 0.35;
    const py = y + h * (1 - Math.max(0.08, Math.min(0.92, v)));
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();
}

/** Research terminal screen texture */
export function createTerminalDisplay(anisotropy = 8) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  const texture = makeTexture(canvas, { anisotropy });

  function update(t) {
    ctx.fillStyle = '#101b22';
    ctx.fillRect(0, 0, 512, 384);
    ctx.fillStyle = '#1b2e3a';
    ctx.fillRect(0, 0, 512, 38);
    ctx.fillStyle = '#6ee7d8';
    ctx.font = '700 17px "Consolas", "Segoe UI", monospace';
    ctx.fillText('VISION-LAB // TERMINAL', 16, 25);

    const lines = [
      'pipeline.status  : READY',
      'vision.dataset   : SYNCED',
      'us.geo.nodes     : 6 ONLINE',
      'frame.sampling   : STEADY',
      'model.checkpoint : VERIFIED',
      'gpu.thermal      : NOMINAL',
    ];
    ctx.font = '500 16px "Consolas", monospace';
    lines.forEach((line, idx) => {
      ctx.fillStyle = idx % 2 === 0 ? '#a8d8d2' : '#d8e6ee';
      ctx.fillText('> ' + line, 20, 76 + idx * 34);
    });

    // Smooth progress meter bar
    const prog = 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(t * 0.7));
    ctx.fillStyle = '#1d323e';
    roundRect(ctx, 20, 296, 472, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#f4a261';
    roundRect(ctx, 20, 296, Math.round(472 * prog), 22, 6);
    ctx.fill();

    ctx.fillStyle = '#7ea0b0';
    ctx.font = '500 14px "Consolas", monospace';
    ctx.fillText('TELEMETRY STREAM ACTIVE · LOCAL LOOPBACK', 20, 352);

    texture.needsUpdate = true;
  }

  update(0);
  return { texture, update };
}

/** PoeSurvivor Skill-Tree Constellation screen */
export function createSkillTreeScreen(anisotropy = 8) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#121f22';
  ctx.fillRect(0, 0, 512, 384);

  const cx = 256; const cy = 196;
  [54, 108, 156].forEach((r, idx) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = idx === 1 ? 'rgba(143, 240, 206, 0.35)' : 'rgba(244, 199, 110, 0.28)';
    ctx.lineWidth = 2;
    ctx.stroke();
  });

  const nodes = [];
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    nodes.push([cx + Math.cos(a) * 108, cy + Math.sin(a) * 108]);
    nodes.push([cx + Math.cos(a + 0.28) * 156, cy + Math.sin(a + 0.28) * 156]);
  }
  ctx.strokeStyle = 'rgba(143, 240, 206, 0.45)';
  ctx.lineWidth = 2;
  for (let i = 0; i < nodes.length; i += 2) {
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(nodes[i][0], nodes[i][1]); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(nodes[i][0], nodes[i][1]); ctx.lineTo(nodes[i + 1][0], nodes[i + 1][1]); ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, 12, 0, Math.PI * 2);
  ctx.fillStyle = '#f4c76e';
  ctx.fill();
  nodes.forEach(([nx, ny], idx) => {
    ctx.beginPath();
    ctx.arc(nx, ny, idx % 2 === 0 ? 7 : 5, 0, Math.PI * 2);
    ctx.fillStyle = idx % 3 === 0 ? '#f4c76e' : '#6ee7d8';
    ctx.fill();
  });

  ctx.fillStyle = '#bcefe0';
  ctx.font = '700 18px "Segoe UI", "Microsoft JhengHei", sans-serif';
  ctx.fillText('PoeSurvivor · 天賦星盤配置', 18, 28);
  return makeTexture(canvas, { anisotropy });
}

/** Operations monitoring screen / tablet screen */
export function createOpsMonitorScreen(anisotropy = 8) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#111e26';
  ctx.fillRect(0, 0, 512, 384);
  ctx.fillStyle = '#2a9d8f';
  ctx.fillRect(0, 0, 512, 36);
  ctx.fillStyle = '#effcf9';
  ctx.font = '700 18px "Segoe UI", "Microsoft JhengHei", sans-serif';
  ctx.fillText('營運監控儀表 · OPS', 16, 24);

  const cards = [
    ['#2a9d8f', 20, 56, 224, 96],
    ['#e76f51', 268, 56, 224, 96],
    ['#38b28b', 20, 172, 224, 96],
    ['#8e74d1', 268, 172, 224, 96],
  ];
  cards.forEach(([col, x, y, w, h]) => {
    ctx.fillStyle = '#192b36';
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.fillStyle = col;
    roundRect(ctx, x + 14, y + 18, 86, 12, 6);
    ctx.fill();
    ctx.fillStyle = '#6d8a9c';
    roundRect(ctx, x + 14, y + 46, 170, 10, 5);
    ctx.fill();
    roundRect(ctx, x + 14, y + 66, 130, 10, 5);
    ctx.fill();
  });

  ctx.fillStyle = '#192b36';
  roundRect(ctx, 20, 288, 472, 74, 10);
  ctx.fill();
  for (let i = 0; i < 12; i += 1) {
    const h = 18 + ((i * 19) % 42);
    ctx.fillStyle = i % 3 === 0 ? '#6ee7d8' : '#3a8b84';
    ctx.fillRect(38 + i * 36, 350 - h, 22, h);
  }
  return makeTexture(canvas, { anisotropy });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
