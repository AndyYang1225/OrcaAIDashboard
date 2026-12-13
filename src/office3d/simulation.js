import { DEPARTMENT_THEMES, HEARTBEAT_INTERVAL_MS, SIGNAL_ALERT_MS, WORK_EXPIRY_MS } from './constants.js';

// Pure-browser Busy-Day Simulation choreography ("Simulate Work" / ?simulate=1).
// NEVER writes to real Orca data or calls any mutating endpoint.

const PHASES = [
  {
    name: '晨間分工派單',
    departments: {
      ops: { status: 'working', working: 1, waiting: 0, error: 0, total: 1, task: '部署與維運', progress: '回報調查' },
      vision: { status: 'working', working: 1, waiting: 0, error: 0, total: 1, task: '研究與分析', progress: '回報變更' },
      game: { status: 'working', working: 1, waiting: 0, error: 0, total: 1, task: '開發與整合', progress: '回報變更' },
    },
    employees: {
      claude: { status: 'working', dept: 'vision', task: '研究與分析', progress: '回報變更' },
      codex: { status: 'working', dept: 'ops', task: '介面與視覺', progress: '回報驗證' },
      antigravity: { status: 'working', dept: 'game', task: '開發與整合', progress: '回報變更' },
    },
    handoff: { from: 'ops', to: 'codex', direction: 'dispatch', task: '介面與視覺' },
  },
  {
    name: '跨區送件與測試驗證',
    departments: {
      ops: { status: 'working', working: 1, waiting: 0, error: 0, total: 1, task: '部署與維運', progress: '回報驗證' },
      vision: { status: 'waiting', working: 1, waiting: 1, error: 0, total: 2, task: '測試驗證', progress: '回報調查' },
      game: { status: 'working', working: 1, waiting: 0, error: 0, total: 1, task: '介面與視覺', progress: '回報變更' },
    },
    employees: {
      claude: { status: 'waiting', dept: 'vision', task: '測試驗證', progress: '回報調查' },
      codex: { status: 'working', dept: 'game', task: '程式審查', progress: '回報驗證' },
      antigravity: { status: 'working', dept: 'game', task: '介面與視覺', progress: '回報變更' },
    },
    handoff: { from: 'vision', to: 'claude', direction: 'dispatch', task: '測試驗證' },
  },
  {
    name: '星盤迭代與回報交接',
    departments: {
      ops: { status: 'working', working: 1, waiting: 0, error: 0, total: 1, task: '介面與視覺', progress: '回報變更' },
      vision: { status: 'idle', working: 0, waiting: 0, error: 0, total: 1, task: '研究與分析', progress: '提及完成' },
      game: { status: 'working', working: 2, waiting: 0, error: 0, total: 2, task: '開發與整合', progress: '回報變更' },
    },
    employees: {
      claude: { status: 'idle', dept: null, task: '測試驗證', progress: '提及完成' },
      codex: { status: 'working', dept: 'ops', task: '文件與報告', progress: '回報變更' },
      antigravity: { status: 'working', dept: 'game', task: '開發與整合', progress: '回報驗證' },
    },
    handoff: { from: 'antigravity', to: 'game', direction: 'report', task: '開發與整合' },
  },
  {
    name: '午後協作衝刺',
    departments: {
      ops: { status: 'working', working: 1, waiting: 0, error: 0, total: 1, task: '部署與維運', progress: '回報驗證' },
      vision: { status: 'working', working: 1, waiting: 0, error: 0, total: 1, task: '問題修復', progress: '回報變更' },
      game: { status: 'working', working: 1, waiting: 0, error: 0, total: 1, task: '測試驗證', progress: '回報驗證' },
    },
    employees: {
      claude: { status: 'working', dept: 'vision', task: '問題修復', progress: '回報變更' },
      codex: { status: 'idle', dept: null, task: '文件與報告', progress: '提及完成' },
      antigravity: { status: 'working', dept: 'ops', task: '介面與視覺', progress: '回報變更' },
    },
    handoff: { from: 'game', to: 'antigravity', direction: 'dispatch', task: '介面與視覺' },
  },
];

export function createSimulationEngine() {
  let stepIndex = 0;
  let seq = 0;

  function buildSnapshot(now = Date.now()) {
    const phase = PHASES[stepIndex % PHASES.length];
    seq += 1;

    const departments = ['ops', 'vision', 'game'].map((key) => {
      const theme = DEPARTMENT_THEMES[key];
      const d = phase.departments[key];
      return {
        key,
        name: theme.botName,
        shortLabel: theme.shortLabel,
        fullName: theme.fullName,
        zoneLabel: theme.zoneLabel,
        role: theme.role,
        prop: theme.prop,
        color: theme.primary,
        accentColor: theme.accent,
        colorSource: theme.colorSource,
        configured: true,
        paused: false,
        status: d.status,
        counts: {
          total: d.total,
          working: d.working,
          waiting: d.waiting,
          error: d.error,
          expired: 0,
        },
        botAlias: null,
        tasks: [{
          id: `SIM-${key.toUpperCase()}`,
          model: key === 'vision' ? 'claude' : 'codex',
          status: d.status,
          task: d.task,
          progress: d.progress,
          department: key,
          workspaceId: `SIM-${key.toUpperCase()}`,
          section: 'project',
          updatedAt: now,
        }],
      };
    });

    const empMeta = [
      { key: 'claude', name: 'Claude', shortLabel: 'Claude', fullName: 'Claude · AI 員工' },
      { key: 'codex', name: 'Codex', shortLabel: 'Codex', fullName: 'Codex · AI 員工' },
      { key: 'antigravity', name: 'Antigravity', shortLabel: 'AGY', fullName: 'Antigravity · AI 員工' },
    ];

    let working = 0;
    let waiting = 0;
    let idle = 0;
    const employees = empMeta.map((meta) => {
      const e = phase.employees[meta.key];
      if (e.status === 'working') working += 1;
      else if (e.status === 'waiting') waiting += 1;
      else idle += 1;
      return {
        ...meta,
        status: e.status,
        activeDepartment: e.dept,
        workExpired: false,
        counts: {
          total: 1,
          working: e.status === 'working' ? 1 : 0,
          waiting: e.status === 'waiting' ? 1 : 0,
          done: e.status === 'idle' ? 1 : 0,
          idle: e.status === 'idle' ? 1 : 0,
          error: 0,
          expired: 0,
        },
        tasks: [{
          id: `SIM-${meta.key.toUpperCase()}`,
          model: meta.key,
          status: e.status,
          task: e.task,
          progress: e.progress,
          department: e.dept,
          workspaceId: e.dept ? `SIM-${e.dept.toUpperCase()}` : 'SIM-LOUNGE',
          section: 'project',
          updatedAt: now,
        }],
      };
    });

    return {
      sampledAt: now,
      partial: false,
      simulation: true,
      phaseName: phase.name,
      office3d: {
        workExpiryMs: WORK_EXPIRY_MS,
        heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
        signalAlertThresholdMs: SIGNAL_ALERT_MS,
        quotaSource: null,
        departments,
        employees,
        handoffs: phase.handoff ? [{ ...phase.handoff, id: `sim-ho-${seq}`, at: now }] : [],
        stats: {
          totalAgents: 3,
          working,
          waiting,
          done: idle,
          idle: 0,
          error: 0,
          unknown: 0,
          expired: 0,
          activeWorkspaces: 3,
          partial: false,
        },
        telemetry: {
          lastHeartbeatAt: now,
          lastSignalAt: now,
          signalAgeMs: 0,
          heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
          signalAlertThresholdMs: SIGNAL_ALERT_MS,
          workExpiryMs: WORK_EXPIRY_MS,
          readFailed: false,
          signalStale: false,
          alertActive: false,
          alertReason: null,
        },
      },
    };
  }

  function next(now = Date.now()) {
    stepIndex = (stepIndex + 1) % PHASES.length;
    return buildSnapshot(now);
  }

  function reset(now = Date.now()) {
    stepIndex = 0;
    return buildSnapshot(now);
  }

  return { buildSnapshot, next, reset };
}
