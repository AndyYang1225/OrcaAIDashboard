import { createHmac } from 'node:crypto';

const models = new Set(['claude', 'codex', 'antigravity']);
const statuses = new Map([
  ['working', 'working'], ['active', 'working'],
  ['waiting', 'waiting'], ['needs_input', 'waiting'], ['needs-input', 'waiting'], ['blocked', 'waiting'],
  ['idle', 'idle'], ['done', 'done'], ['completed', 'done'],
  ['error', 'error'], ['failed', 'error'], ['interrupted', 'error'],
  ['inactive', 'idle'], ['archived', 'idle'],
]);
const topics = [
  ['程式審查', /\b(?:code review|review|audit)\b|審查|審核|檢視/i],
  ['測試驗證', /\b(?:test\w*|verify|validation|qa)\b|測試|驗證/i],
  ['問題修復', /\b(?:fix\w*|bug\w*|debug\w*|regression)\b|修正|修復|除錯/i],
  ['介面與視覺', /\b(?:design|frontend|ui|ux|visual\w*|dashboard|layout)\b|介面|版面|視覺|儀表板/i],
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

function isAgent(type) {
  return Boolean(type && !nonAgentTypes.has(type));
}

function* flatten(agents, parent, depth = 0) {
  for (const agent of agents ?? []) {
    yield { agent, parent, depth };
    yield* flatten(agent.children, agent.paneKey || parent, depth + 1);
  }
}

export function snapshot(result, key, monitorHomeId) {
  if (!Array.isArray(result?.worktrees)) throw new Error('Invalid Orca response');
  const alias = (value) => createHmac('sha256', key).update(value).digest('hex').slice(0, 8).toUpperCase();
  const worktrees = result.worktrees.filter((row) => row.worktreeId && !row.isArchived);
  const homes = new Map();
  const ownersByPane = new Map();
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
      if (agent.paneKey) ownersByPane.set(`${scope}|${agent.paneKey}`, owner);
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
      const agentOwner = owner ?? ownersByPane.get(`${scope}|${parentPane}`);
      const summary = agentSummary(agent, type);
      const previous = sessions.get(identity);
      if (!previous) {
        sessions.set(identity, { workspaceKey, depth, summary, owner: agentOwner });
      } else {
        if (depth < previous.depth) Object.assign(previous, { workspaceKey, depth, owner: agentOwner ?? previous.owner });
        if ((summary.updatedAt ?? 0) > (previous.summary.updatedAt ?? 0)) previous.summary = summary;
      }
    }
  }

  for (const { workspaceKey, summary, owner } of sessions.values()) {
    const workspace = rows.get(workspaceKey);
    workspace.agents.push({ ...summary, bot: owner ? alias(`bot|${workspace.scope}|${owner}`) : null });
    if (owner) workspace.owners.add(owner);
    workspace.updatedAt = Math.max(workspace.updatedAt ?? 0, summary.updatedAt ?? 0) || null;
  }
  const workspaces = [...rows.values()].filter((row) => row.agents.length)
    .map(({ owners, scope, ...row }) => ({
      ...row, bots: [...owners].map((owner) => alias(`bot|${scope}|${owner}`)),
      agents: row.agents.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)),
    }))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  return {
    sampledAt: Date.now(),
    partial: Boolean(result.truncated || result.hostScope?.omittedHostIds?.length),
    workspaces,
  };
}

