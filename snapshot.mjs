import { createHmac } from 'node:crypto';

export const WORK_EXPIRY_MS = 10 * 60 * 1000;
export const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000;
export const SIGNAL_ALERT_MS = 45 * 60 * 1000;
export const UNASSIGNED_DEPARTMENT = 'unassigned';

const models = new Set(['claude', 'codex', 'antigravity']);
const statuses = new Map([
  ['working', 'working'], ['active', 'working'],
  ['waiting', 'waiting'], ['needs_input', 'waiting'], ['needs-input', 'waiting'], ['blocked', 'waiting'],
  ['idle', 'idle'], ['done', 'done'], ['completed', 'done'],
  ['error', 'error'], ['failed', 'error'], ['interrupted', 'error'],
  ['inactive', 'idle'], ['archived', 'idle'],
]);
const statePriority = ['error', 'waiting', 'working', 'done', 'idle', 'unknown'];
const topics = [
  ['程式審查', /\b(?:code review|review|audit)\b|審查|審核|檢視/i],
  ['測試驗證', /\b(?:test\w*|verify|validation|qa)\b|測試|驗證/i],
  ['問題修復', /\b(?:fix\w*|bug\w*|debug\w*|regression)\b|修正|修復|除錯/i],
  ['介面與視覺', /\b(?:design|frontend|ui|ux|visual\w*|dashboard|layout|3d|three)\b|介面|版面|視覺|儀表板|辦公室/i],
  ['文件與報告', /\b(?:docs|documentation|report|readme)\b|文件|報告/i],
  ['研究與分析', /\b(?:research|analys\w*|investigat\w*)\b|研究|調查|分析/i],
  ['部署與維運', /\b(?:deploy\w*|release|monitor\w*)\b|部署|發布|維運/i],
  ['開發與整合', /\b(?:implement\w*|build|integrat\w*|develop\w*)\b|實作|建立|開發|整合/i],
];
const updates = [
  ['提及完成', /\b(?:completed|finished|passed)\b|已完成|已通過|交付/i],
  ['回報驗證', /\b(?:test\w*|verif\w*|validat\w*)\b|驗證|測試|檢查/i],
  ['回報變更', /\b(?:implement\w*|updated|fixed|changed)\b|修復|修正|更新|實作/i],
  ['回報調查', /\b(?:investigat\w*|review\w*|inspect\w*|found)\b|調查|發現|審查/i],
];

export const KNOWN_DEPARTMENTS = [
  {
    key: 'ops',
    botName: 'AI工具視覺化',
    shortLabel: '營運主管',
    fullName: 'AI工具視覺化主管',
    zoneLabel: 'AI工具視覺化 · 營運主管',
    role: '玻璃角間營運監控',
    prop: 'tablet',
    assumedColor: '#2a9d8f',
    assumedAccent: '#6ee7d8',
  },
  {
    key: 'vision',
    botName: '遊戲訓練',
    shortLabel: '視覺研發',
    fullName: '遊戲訓練主管',
    zoneLabel: '遊戲訓練 · 視覺研發',
    role: '遊戲訓練視覺研發',
    prop: 'gamepad',
    assumedColor: '#e76f51',
    assumedAccent: '#f4a261',
  },
  {
    key: 'game',
    botName: 'PoeSurvivor',
    shortLabel: '遊戲開發',
    fullName: 'PoeSurvivor主管',
    zoneLabel: 'PoeSurvivor · 遊戲開發',
    role: 'PoeSurvivor 遊戲開發',
    prop: 'astrolabe',
    assumedColor: '#38b28b',
    assumedAccent: '#8ff0ce',
  },
];

const deptByBotName = new Map(KNOWN_DEPARTMENTS.map((d) => [d.botName, d]));

function timestamp(value) {
  return Number.isSafeInteger(value) && value > 0 && value < 8.64e15 ? value : null;
}

function classify(input, dictionary, fallback) {
  return typeof input === 'string' ? dictionary.find(([, match]) => match.test(input))?.[0] ?? fallback : fallback;
}

function agentSummary(agent, type) {
  const outcome = agent.mainAgent?.outcome;
  const state = statuses.get(agent.mainAgent?.state) ?? statuses.get(agent.state);
  const status = agent.interrupted || ['failed', 'error', 'cancelled', 'abandoned'].includes(outcome)
    ? 'error'
    : state === 'idle' && outcome === 'success' ? 'done' : state ?? 'unknown';
  const task = agent.taskTitle || agent.prompt;
  return {
    model: models.has(type) ? type : 'other',
    status,
    task: classify(task, topics, task ? '一般任務' : '未提供任務'),
    progress: classify(agent.lastAssistantMessage, updates,
      agent.lastAssistantMessage ? '代理已提供進度' : '尚無代理回報'),
    updatedAt: timestamp(agent.updatedAt),
    startedAt: timestamp(agent.mainAgent?.stateStartedAt ?? agent.stateStartedAt),
  };
}

export const monitoringBot = 'AI工具視覺化';
const nonAgentTypes = new Set(['terminal', 'shell', 'powershell', 'pwsh', 'cmd', 'bash', 'zsh', 'fish']);

function scopeOf(row) {
  return `${row.environment?.id ?? ''}|${row.hostId ?? ''}`;
}

function botName(row) {
  return typeof row.bot === 'string' && row.bot.trim() ? row.bot.trim() : null;
}

function isBotHome(row, monitorHome) {
  if (row.parent?.state === 'known' || row.parentWorktreeId) return false;
  if (monitorHome && row.agents?.some((agent) => sessionOf(agent) === monitorHome)) return true;
  return Boolean(botName(row) && row.creatorProvenance?.kind === 'host' && !row.worktreeInstanceId);
}

function normalizeSession(value) {
  return typeof value === 'string'
    ? value.replace(/^orca_session_id:/i, '').toLowerCase()
    : '';
}

function sessionOf(agent) {
  return normalizeSession(agent.orcaSessionId);
}

function extractParentSessionId(value) {
  if (typeof value !== 'string') return '';
  const match = value.match(/structured-agent-session-([^:\s]+)/i);
  return match ? match[1].toLowerCase() : '';
}

function isAgent(type) {
  return Boolean(type && !nonAgentTypes.has(type));
}

function* flatten(agents, parent, depth = 0) {
  for (const agent of agents ?? []) {
    yield { agent, parent, depth };
    yield* flatten(agent.children, agent.paneKey || parent, depth + 1);
  }
}

function pickHigherPriority(a, b) {
  const ia = statePriority.indexOf(a);
  const ib = statePriority.indexOf(b);
  return (ia === -1 ? 99 : ia) <= (ib === -1 ? 99 : ib) ? a : b;
}

function hexColorOrNull(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim() : null;
}

export function snapshot(result, key, monitorHomeId, options = {}) {
  if (!Array.isArray(result?.worktrees)) throw new Error('Invalid Orca response');
  const now = timestamp(options.now) ?? Date.now();
  const workExpiryMs = Number.isFinite(options.workExpiryMs) ? options.workExpiryMs : WORK_EXPIRY_MS;
  const botList = Array.isArray(options.botList) ? options.botList : null;
  const botHomeSessions = options.botHomeSessions instanceof Map ? options.botHomeSessions : new Map();
  const previousSessions = options.previousSessions instanceof Map ? options.previousSessions : null;

  const alias = (value) => createHmac('sha256', key).update(value).digest('hex').slice(0, 8).toUpperCase();
  const worktrees = result.worktrees.filter((row) => row.worktreeId && !row.isArchived);
  const homes = new Map();
  const ownersByPane = new Map();
  const ownersBySession = new Map();
  for (const [sessionId, owner] of botHomeSessions.entries()) {
    const norm = normalizeSession(sessionId);
    if (norm && owner) ownersBySession.set(norm, owner);
  }
  const monitorSessions = new Set();
  const monitorHome = normalizeSession(monitorHomeId);
  const homeRows = new Set(worktrees.filter((row) => isBotHome(row, monitorHome)));
  if (monitorHome) monitorSessions.add(monitorHome);
  for (const row of homeRows) {
    const scope = scopeOf(row);
    const owner = botName(row);
    homes.set(`${scope}|${row.worktreeId}`, owner);
    if (row.address?.worktree) homes.set(`${scope}|${row.address.worktree}`, owner);
    for (const { agent } of flatten(row.agents)) {
      if (agent.paneKey && owner) ownersByPane.set(`${scope}|${agent.paneKey}`, owner);
      const s = sessionOf(agent);
      if (s && owner) ownersBySession.set(s, owner);
    }
    if (!monitorHome && owner === monitoringBot) {
      for (const agent of row.agents ?? []) {
        if (agent.parentPaneKey || agent.activity?.childOf) continue;
        const identity = sessionOf(agent) || (agent.paneKey ? `${scope}|${agent.paneKey}` : null);
        if (identity) monitorSessions.add(identity);
      }
    }
  }

  const rows = new Map();
  const sessions = new Map();
  for (const row of worktrees) {
    const scope = scopeOf(row);
    const workspaceKey = `${scope}|${row.worktreeId}`;
    const section = homeRows.has(row) ? 'home' : 'project';
    const updatedAt = timestamp(Math.max(row.lastActivityAt ?? 0, row.lastOutputAt ?? 0));
    const existing = rows.get(workspaceKey);
    if (!existing) {
      rows.set(workspaceKey, { id: alias(workspaceKey), scope, section, owners: new Set(), updatedAt, agents: [] });
    } else if ((updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
      existing.updatedAt = updatedAt;
    }
    const parentWorkspace = row.parent?.state === 'known' ? row.parent.address?.worktree ?? row.parent.selector : null;
    const owner = botName(row) ?? homes.get(`${scope}|${parentWorkspace}`);
    if (owner) rows.get(workspaceKey).owners.add(owner);

    for (const { agent, parent, depth } of flatten(row.agents)) {
      const type = typeof agent.agentType === 'string' ? agent.agentType.toLowerCase() : '';
      if (!isAgent(type)) continue;
      const pane = agent.paneKey || agent.address;
      const session = sessionOf(agent);
      const identity = session || (pane ? `${scope}|${pane}` : null);
      if (!identity || monitorSessions.has(identity)) continue;
      const parentPane = agent.parentPaneKey || agent.activity?.childOf || parent;
      const parentSessionId = extractParentSessionId(agent.parentPaneKey) || extractParentSessionId(agent.activity?.childOf);
      const agentOwner = owner
        ?? ownersByPane.get(`${scope}|${parentPane}`)
        ?? (parentSessionId ? ownersBySession.get(parentSessionId) : null)
        ?? null;
      const summary = agentSummary(agent, type);
      const previous = sessions.get(identity);
      if (!previous) {
        sessions.set(identity, {
          identity,
          workspaceKey,
          depth,
          summary,
          owner: agentOwner,
          hasParentDispatch: Boolean(parentPane || parentSessionId),
        });
      } else {
        if (depth < previous.depth) {
          Object.assign(previous, { workspaceKey, depth, owner: agentOwner ?? previous.owner });
        }
        if ((summary.updatedAt ?? 0) > (previous.summary.updatedAt ?? 0)) previous.summary = summary;
      }
    }
  }

  // Enrich workspaces & compute 3D department/employee state without double counting.
  const deptBuckets = new Map(KNOWN_DEPARTMENTS.map((d) => [d.key, {
    meta: d,
    botRecord: botList?.find((b) => b.name === d.botName) ?? null,
    seenInWorktrees: false,
    botAlias: null,
    sessions: [],
  }]));

  for (const row of worktrees) {
    const owner = botName(row);
    const dept = owner ? deptByBotName.get(owner) : null;
    if (dept) {
      const bucket = deptBuckets.get(dept.key);
      bucket.seenInWorktrees = true;
      if (!bucket.botAlias) bucket.botAlias = alias(`bot|${scopeOf(row)}|${owner}`);
    }
  }

  const employeeBuckets = new Map(['claude', 'codex', 'antigravity'].map((m) => [m, []]));
  const handoffs = [];
  const nextSessionState = new Map();
  const statCounts = {
    totalAgents: 0,
    working: 0,
    waiting: 0,
    done: 0,
    idle: 0,
    error: 0,
    unknown: 0,
    expired: 0,
  };

  for (const item of sessions.values()) {
    const { identity, workspaceKey, summary, owner, hasParentDispatch } = item;
    const workspace = rows.get(workspaceKey);
    const botAlias = owner ? alias(`bot|${workspace.scope}|${owner}`) : null;
    const effectiveTs = summary.updatedAt ?? workspace.updatedAt;
    const ageMs = effectiveTs ? Math.max(0, now - effectiveTs) : null;
    const isActiveWork = summary.status === 'working' || summary.status === 'waiting';
    const workExpired = Boolean(isActiveWork && ageMs !== null && ageMs > workExpiryMs);
    const effectiveStatus = workExpired ? 'idle' : summary.status;

    const dept = owner ? deptByBotName.get(owner) : null;
    const deptKey = dept ? dept.key : null;

    workspace.agents.push({ ...summary, bot: botAlias });
    if (owner) workspace.owners.add(owner);
    workspace.updatedAt = Math.max(workspace.updatedAt ?? 0, summary.updatedAt ?? 0) || null;

    statCounts.totalAgents += 1;
    if (workExpired) {
      statCounts.expired += 1;
      statCounts.idle += 1;
    } else if (statCounts[effectiveStatus] !== undefined) {
      statCounts[effectiveStatus] += 1;
    } else {
      statCounts.unknown += 1;
    }

    const sessionRecord = {
      id: alias(`session|${identity}`),
      model: summary.model,
      status: effectiveStatus,
      rawStatus: summary.status,
      workExpired,
      task: summary.task,
      progress: summary.progress,
      department: deptKey,
      workspaceId: workspace.id,
      section: workspace.section,
      updatedAt: effectiveTs,
      startedAt: summary.startedAt,
    };

    if (deptKey) {
      const bucket = deptBuckets.get(deptKey);
      bucket.seenInWorktrees = true;
      if (!bucket.botAlias && botAlias) bucket.botAlias = botAlias;
      bucket.sessions.push(sessionRecord);
    }

    if (employeeBuckets.has(summary.model)) {
      employeeBuckets.get(summary.model).push(sessionRecord);
    }

    // Detect real handoffs ONLY when an actual dispatch or completion transition occurred.
    nextSessionState.set(identity, {
      status: effectiveStatus,
      model: summary.model,
      department: deptKey,
      task: summary.task,
    });
    if (previousSessions && deptKey && models.has(summary.model)) {
      const prev = previousSessions.get(identity);
      const isNewDispatch = (!prev && effectiveStatus === 'working' && hasParentDispatch)
        || (prev && prev.status !== 'working' && effectiveStatus === 'working');
      const isCompletionReport = prev && prev.status === 'working' && (effectiveStatus === 'done' || effectiveStatus === 'waiting');
      if (isNewDispatch) {
        handoffs.push({
          id: `${alias(`ho|${identity}|${now}`)}`,
          from: deptKey,
          to: summary.model,
          direction: 'dispatch',
          task: summary.task,
          at: now,
        });
      } else if (isCompletionReport) {
        handoffs.push({
          id: `${alias(`ho|${identity}|${now}`)}`,
          from: summary.model,
          to: deptKey,
          direction: 'report',
          task: summary.task,
          at: now,
        });
      }
    }
  }

  const workspaces = [...rows.values()].filter((row) => row.agents.length)
    .map(({ owners, scope, ...row }) => ({
      ...row,
      bots: [...owners].map((owner) => alias(`bot|${scope}|${owner}`)),
      agents: row.agents.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)),
    }))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));

  const departments = KNOWN_DEPARTMENTS.map((meta) => {
    const bucket = deptBuckets.get(meta.key);
    const configured = Boolean(bucket.botRecord || bucket.seenInWorktrees);
    const realColor = hexColorOrNull(bucket.botRecord?.color ?? bucket.botRecord?.accentColor ?? bucket.botRecord?.themeColor);
    const color = realColor ?? meta.assumedColor;
    const colorSource = realColor ? 'orca-config' : 'assumed';
    const list = bucket.sessions;
    const workingCount = list.filter((s) => s.status === 'working').length;
    const waitingCount = list.filter((s) => s.status === 'waiting').length;
    const errorCount = list.filter((s) => s.status === 'error').length;
    const expiredCount = list.filter((s) => s.workExpired).length;
    let status = 'unknown';
    if (list.length > 0) {
      status = list.reduce((acc, s) => pickHigherPriority(acc, s.status), 'unknown');
    } else if (configured) {
      status = 'idle';
    }
    return {
      key: meta.key,
      name: meta.botName,
      shortLabel: meta.shortLabel,
      fullName: meta.fullName,
      zoneLabel: meta.zoneLabel,
      role: meta.role,
      prop: meta.prop,
      color,
      accentColor: meta.assumedAccent,
      colorSource,
      configured,
      paused: bucket.botRecord ? Boolean(bucket.botRecord.paused) : null,
      status,
      counts: {
        total: list.length,
        working: workingCount,
        waiting: waitingCount,
        error: errorCount,
        expired: expiredCount,
      },
      botAlias: bucket.botAlias,
      tasks: list.slice(0, 8),
    };
  });

  const employeeMeta = [
    { key: 'claude', name: 'Claude', shortLabel: 'Claude', fullName: 'Claude · AI 員工' },
    { key: 'codex', name: 'Codex', shortLabel: 'Codex', fullName: 'Codex · AI 員工' },
    { key: 'antigravity', name: 'Antigravity', shortLabel: 'AGY', fullName: 'Antigravity · AI 員工' },
  ];

  const employees = employeeMeta.map((meta) => {
    const list = employeeBuckets.get(meta.key) ?? [];
    const sorted = [...list].sort((a, b) => {
      const pa = statePriority.indexOf(a.status);
      const pb = statePriority.indexOf(b.status);
      if (pa !== pb) return pa - pb;
      return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
    });
    const workingCount = list.filter((s) => s.status === 'working').length;
    const waitingCount = list.filter((s) => s.status === 'waiting').length;
    const doneCount = list.filter((s) => s.status === 'done').length;
    const idleCount = list.filter((s) => s.status === 'idle').length;
    const errorCount = list.filter((s) => s.status === 'error').length;
    const expiredCount = list.filter((s) => s.workExpired).length;

    const top = sorted[0] ?? null;
    const status = top ? top.status : (botList !== null || worktrees.length > 0 ? 'idle' : 'unknown');
    const isWorkingAtDesk = status === 'working' || status === 'waiting' || status === 'error';
    const activeDeptSession = sorted.find((s) => (s.status === 'working' || s.status === 'waiting' || s.status === 'error') && s.department);
    // Work that no known Bot owns is reported as unassigned (shared bench), never as another department.
    const activeDepartment = isWorkingAtDesk ? (activeDeptSession?.department ?? UNASSIGNED_DEPARTMENT) : null;

    return {
      key: meta.key,
      name: meta.name,
      shortLabel: meta.shortLabel,
      fullName: meta.fullName,
      status,
      activeDepartment,
      workExpired: Boolean(top?.workExpired),
      counts: {
        total: list.length,
        working: workingCount,
        waiting: waitingCount,
        done: doneCount,
        idle: idleCount,
        error: errorCount,
        expired: expiredCount,
      },
      tasks: sorted.slice(0, 10),
    };
  });

  if (options.sessionStateOut instanceof Map) {
    options.sessionStateOut.clear();
    for (const [k, v] of nextSessionState.entries()) options.sessionStateOut.set(k, v);
  }

  return {
    sampledAt: now,
    partial: Boolean(result.truncated || result.hostScope?.omittedHostIds?.length),
    workspaces,
    office3d: {
      workExpiryMs,
      heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
      signalAlertThresholdMs: SIGNAL_ALERT_MS,
      quotaSource: null,
      departments,
      employees,
      handoffs,
      stats: {
        ...statCounts,
        activeWorkspaces: workspaces.length,
        partial: Boolean(result.truncated || result.hostScope?.omittedHostIds?.length),
      },
      telemetry: options.telemetry ?? null,
    },
  };
}
