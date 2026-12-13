// Spatial layout, palettes, waypoints, and camera presets for the 3D Orca AI Office.
// Note on colors:
// - Claude (#e27d5b), Codex (#47b28f), Antigravity (#8e74d1) reuse the existing 2D project palette (web/crew-art.js).
// - Orca CLI (orca bot list --json) does not expose configured hex colors for Bots;
//   assumed department colors (Teal #2a9d8f, Warm Orange #e76f51, Mint #38b28b) are used and documented.

export const WORK_EXPIRY_MS = 10 * 60 * 1000;
export const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000;
export const SIGNAL_ALERT_MS = 45 * 60 * 1000;

export const ROOM = {
  width: 24,
  depth: 16,
  wallHeight: 5.4,
  floorY: 0,
};

export const DEPARTMENT_THEMES = {
  ops: {
    key: 'ops',
    botName: 'AI工具視覺化',
    shortLabel: '營運主管',
    fullName: 'AI工具視覺化主管',
    zoneLabel: 'AI工具視覺化 · 營運主管',
    role: '玻璃角間營運監控',
    prop: 'tablet',
    primary: '#2a9d8f',
    accent: '#6ee7d8',
    rugBase: '#275956',
    rugBorder: '#4aaea3',
    rugText: '#e6fbf8',
    colorSource: 'assumed',
  },
  vision: {
    key: 'vision',
    botName: '遊戲訓練',
    shortLabel: '視覺研發',
    fullName: '遊戲訓練主管',
    zoneLabel: '遊戲訓練 · 視覺研發',
    role: '遊戲訓練視覺研發',
    prop: 'gamepad',
    primary: '#e76f51',
    accent: '#f4a261',
    rugBase: '#723e29',
    rugBorder: '#d9815a',
    rugText: '#fff2e8',
    colorSource: 'assumed',
  },
  game: {
    key: 'game',
    botName: 'PoeSurvivor',
    shortLabel: '遊戲開發',
    fullName: 'PoeSurvivor主管',
    zoneLabel: 'PoeSurvivor · 遊戲開發',
    role: 'PoeSurvivor 遊戲開發',
    prop: 'astrolabe',
    primary: '#38b28b',
    accent: '#8ff0ce',
    rugBase: '#245244',
    rugBorder: '#53b896',
    rugText: '#e8fcf4',
    colorSource: 'assumed',
  },
};

export const EMPLOYEE_THEMES = {
  claude: {
    key: 'claude',
    name: 'Claude',
    shortLabel: 'Claude',
    fullName: 'Claude · AI 員工',
    hair: '#6e3f2e',
    hairDark: '#4f2a1d',
    outfit: '#e27d5b',
    outfitDark: '#ba5a3c',
    inner: '#fff5e6',
    accent: '#ffad92',
    gold: '#f4c76e',
  },
  codex: {
    key: 'codex',
    name: 'Codex',
    shortLabel: 'Codex',
    fullName: 'Codex · AI 員工',
    hair: '#2b414f',
    hairDark: '#1b2b36',
    outfit: '#47b28f',
    outfitDark: '#2d8267',
    inner: '#2d3f4c',
    accent: '#82e8c2',
    gold: '#d8f5bc',
  },
  antigravity: {
    key: 'antigravity',
    name: 'Antigravity',
    shortLabel: 'AGY',
    fullName: 'Antigravity · AI 員工',
    hair: '#56457d',
    hairDark: '#3b2e5c',
    outfit: '#8e74d1',
    outfitDark: '#664ea6',
    inner: '#faf6ff',
    accent: '#c8b2ff',
    gold: '#f7d16e',
  },
};

// Workstations use the chair center as the origin for both furniture and characters.
// Each employee has a fixed chair in each department, so coworkers can arrive or leave
// without displacing anyone already at work.
export const WORK_STATIONS = {
  ops: {
    aisleX: -8.05,
    door: { x: -4.8, z: -2.05 },
    desks: {
      ops: { x: -9.8, z: -5.55, width: 2.15 },
      claude: { x: -9.8, z: -3.25, width: 1.55 },
      codex: { x: -6.3, z: -5.55, width: 1.7 },
      antigravity: { x: -6.3, z: -3.25, width: 1.55 },
    },
  },
  vision: {
    aisleX: 0.5,
    desks: {
      vision: { x: -1.55, z: -5.55, width: 2.15 },
      claude: { x: 2.55, z: -5.55, width: 1.8 },
      codex: { x: -1.55, z: -3.25, width: 1.55 },
      antigravity: { x: 2.55, z: -3.25, width: 1.55 },
    },
  },
  game: {
    aisleX: 8.15,
    desks: {
      game: { x: 6.45, z: -5.55, width: 2.15 },
      claude: { x: 6.45, z: -3.25, width: 1.55 },
      codex: { x: 9.85, z: -3.25, width: 1.55 },
      antigravity: { x: 9.85, z: -5.55, width: 1.8 },
    },
  },
};

// Department key the snapshot uses for active work that no known Bot owns.
export const UNASSIGNED_DEPARTMENT = 'unassigned';

// Shared hot-desk bench (front-right, beside the lounge) for working AI employees whose
// session has no known department. Each employee keeps a fixed chair, so several
// unassigned coworkers can sit at once without displacing one another.
// Chairs face +X (rotY = PI / 2); the walking aisle runs behind them at aisleX.
export const SHARED_STATION = {
  key: UNASSIGNED_DEPARTMENT,
  label: '共用工作區',
  sublabel: '未歸屬部門',
  aisleX: 8.75,
  rotY: Math.PI * 0.5,
  rug: { x: 10.6, z: 4.4, w: 2.6, d: 3.9 },
  desks: {
    claude: { x: 10.0, z: 3.3, width: 1.05 },
    codex: { x: 10.0, z: 4.4, width: 1.05 },
    antigravity: { x: 10.0, z: 5.5, width: 1.05 },
  },
};

// Calm Lounge & Pantry resting seats (6 distinct seats so all 6 characters sit cleanly when idle)
export const LOUNGE_SEATS = {
  ops: { x: 0.4, z: 3.0, rotY: 0, approach: [{ x: -2.05, z: 3.76 }, { x: 0.4, z: 3.76 }] },
  vision: { x: 2.3, z: 3.0, rotY: 0, approach: [{ x: -2.05, z: 3.76 }, { x: 2.3, z: 3.76 }] },
  game: { x: 4.2, z: 3.0, rotY: 0, approach: [{ x: 5.65, z: 3.76 }, { x: 4.2, z: 3.76 }] },
  claude: { x: 7.4, z: 3.6, rotY: -Math.PI * 0.5, approach: [{ x: 6.35, z: 3.6 }] },
  codex: { x: 7.4, z: 5.4, rotY: -Math.PI * 0.5, approach: [{ x: 6.35, z: 5.4 }] },
  antigravity: { x: -5.2, z: 4.4, rotY: -Math.PI * 0.5, approach: [{ x: -5.98, z: 4.4 }] },
};

// Corridor Z-line kept clear of furniture for obstacle-free walking
export const CORRIDOR_Z = 0.25;

// Camera presets
export const CAMERA_PRESETS = {
  overview: {
    label: '全區總覽',
    pos: [15.5, 13.8, 16.5],
    target: [-0.2, 0.9, -0.4],
  },
  ops: {
    label: '主管角間',
    pos: [-2.2, 7.6, 5.2],
    target: [-7.6, 1.2, -4.4],
  },
  vision: {
    label: '視覺研發',
    pos: [2.8, 7.2, 5.5],
    target: [0.5, 1.4, -4.6],
  },
  game: {
    label: '遊戲開發',
    pos: [12.5, 7.4, 5.2],
    target: [7.6, 1.3, -4.4],
  },
  lounge: {
    label: '茶水休息室',
    pos: [6.8, 8.2, 13.5],
    target: [0.2, 0.8, 4.2],
  },
};

export const STATUS_LABELS = {
  working: '工作中',
  waiting: '待回應',
  error: '異常',
  done: '待命',
  idle: '閒置正常',
  unknown: '狀態未知',
};
