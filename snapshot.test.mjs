import assert from 'node:assert/strict';
import test from 'node:test';
import { snapshot } from './snapshot.mjs';

const now = 1_790_000_000_000;
const monitor = 'AI工具視覺化';

function agent(id, type = 'codex', overrides = {}) {
  return { orcaSessionId: id, paneKey: id + '-pane', agentType: type, state: 'working', updatedAt: now, ...overrides };
}

function workspace(id, agents, overrides = {}) {
  return { worktreeId: id, workspaceKind: 'git', agents, lastActivityAt: now, ...overrides };
}

function home(id, bot, agents) {
  return workspace(id, agents, { workspaceKind: 'folder-workspace', creatorProvenance: { kind: 'host' }, bot });
}

function normalize(worktrees) {
  return snapshot({ worktrees }, 'test-key').workspaces;
}

test('excludes the dashboard monitoring conversation and counts its three project workers', () => {
  const root = agent('monitor');
  const workers = ['claude', 'codex', 'antigravity'].map((type) => agent(type, type, { parentPaneKey: root.paneKey }));
  const rows = normalize([
    home('monitor-home', monitor, [root]),
    workspace('dashboard', workers, { path: 'C:\\OrcaAIDashboard' }),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].section, 'project');
  assert.equal(rows[0].bots.length, 1);
  assert.deepEqual(rows[0].agents.map(({ model }) => model).sort(), ['antigravity', 'claude', 'codex']);
  assert.ok(rows[0].agents.every(({ bot }) => bot === rows[0].bots[0]));
});

test('keeps other bot homes separate and links their known project workspaces', () => {
  const rows = normalize([
    home('other-home', 'local private bot name', [agent('home')]),
    workspace('owned', [agent('owned')], { parent: { state: 'known', selector: 'other-home' } }),
    workspace('independent', [agent('independent')]),
  ]);
  const main = rows.find((row) => row.section === 'home');
  const owned = rows.find((row) => row.section === 'project' && row.bots.length);
  assert.ok(main);
  assert.deepEqual(owned.bots, main.bots);
  assert.equal(rows.find((row) => !row.bots.length).agents[0].bot, null);
  assert.doesNotMatch(JSON.stringify(rows), /local private bot name|other-home/);
});

test('prefers a stable home session and preserves another conversation in the same renamed home', () => {
  const rows = snapshot({ worktrees: [
    workspace('home', [agent('orca_session_id:MONITOR'), agent('unrelated', 'claude')], {
      bot: 'renamed bot', creatorProvenance: { kind: 'host' },
    }),
    workspace('child', [agent('worker', 'antigravity')], {
      workspaceKind: 'folder-workspace', bot: 'renamed bot', creatorProvenance: { kind: 'host' },
      parent: { state: 'known', selector: 'home' },
    }),
  ] }, 'test-key', 'monitor').workspaces;
  assert.deepEqual(rows.map((row) => [row.section, row.agents.map((agent) => agent.model)]), [
    ['home', ['claude']], ['project', ['antigravity']],
  ]);
  assert.deepEqual(rows[0].bots, rows[1].bots);
});

test('omits shell-only rows and deduplicates nested agent updates by session', () => {
  const nested = agent('orca_session_id:CHILD', 'claude', { updatedAt: now + 1, state: 'done' });
  const direct = agent('child', 'claude');
  const rows = normalize([
    workspace('parent', [agent('parent', 'codex', { children: [nested] })]),
    workspace('child', [direct]),
    workspace('shell', [agent('shell', 'powershell'), { paneKey: 'untyped' }], { sidebarStatus: 'active' }),
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].agents.length, 1);
  assert.equal(rows[0].agents[0].model, 'claude');
  assert.equal(rows[0].agents[0].status, 'done');
  assert.equal(rows[1].agents[0].model, 'codex');
});

test('uses structured status and publishes only approved summary labels', () => {
  const rows = normalize([workspace('project', [
    agent('working', 'claude', { state: 'idle', mainAgent: { state: 'working' }, prompt: 'blocked secret-api-token ABC123', lastAssistantMessage: '仍卡住 ABC123' }),
    agent('done', 'codex', { state: 'idle', mainAgent: { state: 'done', outcome: 'success' } }),
    agent('idle', 'antigravity', { state: 'idle' }),
    agent('waiting', 'codex', { state: 'waiting' }),
    agent('failed', 'codex', { state: 'done', mainAgent: { state: 'done', outcome: 'failed' } }),
  ], { sidebarStatus: 'inactive' })]);
  assert.deepEqual(rows[0].agents.map(({ status }) => status), ['working', 'done', 'idle', 'waiting', 'error']);
  assert.doesNotMatch(JSON.stringify(rows), /ABC123|secret-api-token|卡住/);
});

test('expires active work older than 10 minutes in office3d and keeps idle normal', () => {
  const tenMinPlus = now - (10 * 60 * 1000 + 5_000);
  const recent = now - 30_000;
  const result = snapshot({
    worktrees: [
      workspace('game-wt', [
        agent('stale-worker', 'claude', { state: 'working', updatedAt: tenMinPlus }),
        agent('fresh-worker', 'antigravity', { state: 'working', updatedAt: recent }),
      ], { bot: 'PoeSurvivor', lastActivityAt: recent }),
    ],
  }, 'test-key', null, {
    now,
    botList: [
      { id: '1', name: 'AI工具視覺化', agent: 'codex', paused: false },
      { id: '2', name: '遊戲訓練', agent: 'claude', paused: false },
      { id: '3', name: 'PoeSurvivor', agent: 'codex', paused: false },
    ],
  });

  const claude = result.office3d.employees.find((e) => e.key === 'claude');
  const agy = result.office3d.employees.find((e) => e.key === 'antigravity');
  assert.equal(claude.status, 'idle');
  assert.equal(claude.workExpired, true);
  assert.equal(claude.activeDepartment, null);
  assert.equal(agy.status, 'working');
  assert.equal(agy.activeDepartment, 'game');
  assert.equal(result.office3d.stats.totalAgents, 2);
  assert.equal(result.office3d.stats.working, 1);
  assert.equal(result.office3d.stats.expired, 1);
  assert.equal(result.office3d.quotaSource, null);
});

test('marks unconfigured bots unknown, detects real handoffs only on transitions, and never leaks unknown bots', () => {
  const prev = new Map();
  const botHomeSessions = new Map([['home-vision-1111-2222-3333-444455556666', '遊戲訓練']]);
  const first = snapshot({
    worktrees: [
      home('priv-home', 'secret-private-bot', [agent('priv-agent', 'codex', { state: 'idle', updatedAt: now })]),
      workspace('vision-wt', [
        agent('worker-1', 'claude', {
          state: 'idle',
          updatedAt: now,
          parentPaneKey: 'structured-agent-session-home-vision-1111-2222-3333-444455556666:pane',
        }),
      ]),
    ],
  }, 'test-key', null, { now, botHomeSessions, sessionStateOut: prev });

  assert.equal(first.office3d.handoffs.length, 0);
  assert.equal(first.office3d.departments.find((d) => d.key === 'ops').status, 'unknown');
  assert.doesNotMatch(JSON.stringify(first), /secret-private-bot|priv-home/);

  const second = snapshot({
    worktrees: [
      workspace('vision-wt', [
        agent('worker-1', 'claude', {
          state: 'working',
          taskTitle: 'train vision detector',
          updatedAt: now + 5000,
          parentPaneKey: 'structured-agent-session-home-vision-1111-2222-3333-444455556666:pane',
        }),
      ]),
    ],
  }, 'test-key', null, { now: now + 5000, botHomeSessions, previousSessions: prev });

  assert.equal(second.office3d.handoffs.length, 1);
  assert.equal(second.office3d.handoffs[0].from, 'vision');
  assert.equal(second.office3d.handoffs[0].to, 'claude');
  assert.equal(second.office3d.handoffs[0].direction, 'dispatch');
});
