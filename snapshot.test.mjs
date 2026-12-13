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
