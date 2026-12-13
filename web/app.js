const refreshMs = 5_000;
const staleMs = 15_000;
const requestTimeoutMs = 16_000;
const models = {
  claude: { label: 'Claude', glyph: '✳' },
  codex: { label: 'Codex', glyph: '⌘' },
  antigravity: { label: 'Antigravity', glyph: '▲' },
  other: { label: '其他代理', glyph: '•' },
};
const statuses = {
  working: '進行中', waiting: '等待中', idle: '閒置',
  done: '待命', error: '異常', unknown: '未知',
};
const detailStates = {
  waiting: '待回應', error: '異常', working: '工作中', done: '待命', idle: '閒置正常', unknown: '狀態未知',
};
const get = (id) => document.getElementById(id);
const fields = ['search', 'model', 'status', 'owner'].map(get);
const clock = new Intl.DateTimeFormat('zh-TW', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const fullDate = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'medium', hourCycle: 'h23' });
const relative = new Intl.RelativeTimeFormat('zh-TW', { numeric: 'auto' });

let data;
let failed = false;
let pending = false;
let timer;
let currentView = '3d';
let office3d = null;
let lastInspectTarget = null;

function node(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

const office = connectOffice({
  onInspect: clear3DDetail,
  showTable(type) {
    for (const field of fields) field.value = '';
    if (type) get('model').value = type;
    setView('table');
    get('model').focus();
  },
});

function clear3DDetail() {
  get('detail-table').dataset.from3d = '';
  lastInspectTarget = null;
}

function open3DDetail(actorInfo) {
  lastInspectTarget = actorInfo;
  const dialog = get('office-detail');
  get('detail-title').textContent = `${actorInfo.fullName}`;
  const notice = get('detail-notice');
  const detail = actorInfo.detail;
  const tasks = detail?.tasks ?? [];

  if (actorInfo.isSimulation) {
    notice.textContent = '目前為純瀏覽器 Simulation 忙碌日展示資料，不會寫入真實 Orca 狀態。';
  } else if (actorInfo.kind === 'bot' && detail && !detail.configured) {
    notice.textContent = '目前未在 Orca 讀取到此 Bot 的設定資料，狀態標示為未知。';
  } else if (tasks.length === 0) {
    notice.textContent = `${actorInfo.role} · 目前無進行中任務（閒置正常，在休息室待命）。`;
  } else {
    notice.textContent = `${actorInfo.role} · 任務與進度為短泛化隱私摘要，工作資料逾 10 分鐘自動視為過期回休息室。`;
  }

  const list = node('ul', 'detail-list');
  for (const item of tasks) {
    const row = node('li', 'detail-row');
    const head = node('div', 'detail-row-head');
    const stateLabel = item.workExpired ? '已過期（回休息室）' : (detailStates[item.status] ?? '未知');
    head.append(node('strong', '', item.task), node('span', `detail-state ${item.status}`, stateLabel));
    const meta = [`工作區 ${item.workspaceId}`];
    if (item.model && models[item.model]) meta.push(models[item.model].label);
    if (item.section) meta.push(item.section === 'home' ? 'Bot 主頁' : '專案工作區');
    row.append(head, node('p', '', item.progress), node('small', '', meta.join(' · ')));
    list.append(row);
  }
  get('detail-content').replaceChildren(list);

  // Wire table button for 3D inspection
  const tableBtn = get('detail-table');
  tableBtn.dataset.from3d = 'true';
  dialog.showModal();
}

get('detail-table').addEventListener('click', (event) => {
  const target = lastInspectTarget;
  if (!target) return;
  clear3DDetail();
  event.stopImmediatePropagation();
  get('office-detail').close();
  for (const field of fields) field.value = '';
  if (target.kind === 'employee') {
    get('model').value = target.id;
  } else if (target.detail?.botAlias) {
    get('search').value = target.detail.botAlias;
  }
  setView('table');
}, true);

get('office-detail').addEventListener('close', (event) => {
  // A queued close from the previous detail can arrive after the dialog reopens.
  if (!event.currentTarget.open) clear3DDetail();
});

function modelMark(type) {
  const icon = node('span', 'model-mark ' + type, models[type].glyph);
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}

function renderCards() {
  const agents = data?.workspaces.flatMap((workspace) => workspace.agents) ?? [];
  get('cards').replaceChildren(...Object.entries(models).slice(0, 3).map(([type, model]) => {
    const group = agents.filter((agent) => agent.model === type);
    const total = group.length;
    const working = group.filter((agent) => agent.status === 'working').length;
    const done = group.filter((agent) => agent.status === 'done').length;
    const card = node('button', 'model-card ' + type);
    card.type = 'button';
    card.dataset.model = type;
    card.setAttribute('aria-pressed', String(get('model').value === type));
    const heading = node('div', 'card-heading');
    heading.append(modelMark(type), node('h2', '', model.label), node('span', 'card-arrow', '↗'));
    heading.lastChild.setAttribute('aria-hidden', 'true');
    const count = node('div', 'card-count');
    count.append(node('strong', '', data ? total : '—'), node('span', '', '個代理'));
    const bar = node('div', 'card-bar');
    const activeSegment = node('progress', 'working-bar');
    activeSegment.max = total || 1;
    activeSegment.value = working;
    const completedSegment = node('progress', 'done-bar');
    completedSegment.max = total || 1;
    completedSegment.value = working + done;
    bar.setAttribute('aria-hidden', 'true');
    bar.append(completedSegment, activeSegment);
    const counts = node('div', 'card-meta');
    counts.append(node('span', 'working-label', data ? `${working} 進行中` : '— 進行中'),
      node('span', 'done-label', data ? `${done} 待命` : '— 待命'));
    card.append(heading, count, bar, counts);
    card.addEventListener('click', () => {
      get('model').value = get('model').value === type ? '' : type;
      render();
      get('cards').querySelector(`[data-model="${type}"]`).focus();
    });
    return card;
  }));
}

function timeLabel(value) {
  if (!value) return node('span', 'muted', '—');
  const elapsed = Math.max(0, Date.now() - value);
  const label = elapsed < 60_000 ? '不到 1 分鐘前'
    : elapsed < 3_600_000 ? relative.format(-Math.floor(elapsed / 60_000), 'minute')
    : elapsed < 86_400_000 ? relative.format(-Math.floor(elapsed / 3_600_000), 'hour')
    : relative.format(-Math.floor(elapsed / 86_400_000), 'day');
  const time = node('time', '', label);
  time.dateTime = new Date(value).toISOString();
  time.title = fullDate.format(value);
  return time;
}

function workspaceRows(workspace) {
  const [search, model, status, owner] = fields.map((field) => field.value);
  if (owner && owner !== workspace.section) return [];
  const workspaceLabel = `工作區 ${workspace.id}`;
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const ownerLabel = (agent) => agent.bot ? `Bot ${agent.bot}` : '未標記 bot 歸屬';
  return workspace.agents.filter((agent) => {
    const text = [workspaceLabel, ownerLabel(agent), models[agent.model].label, statuses[agent.status], agent.task, agent.progress].join(' ').toLowerCase();
    return (!model || agent.model === model) && (!status || agent.status === status) && terms.every((term) => text.includes(term));
  }).map((agent, index) => {
    const current = agent.status;
    const row = node('tr', index === 0 ? 'workspace-start' : 'workspace-agent');
    const workspaceCell = node('td', 'workspace-label');
    workspaceCell.dataset.label = '工作區及歸屬';
    workspaceCell.append(node('strong', '', workspaceLabel), node('small', agent.bot ? 'bot-label' : '', ownerLabel(agent)));
    const provider = node('td');
    provider.dataset.label = '代理';
    const providerContent = node('span', 'provider');
    providerContent.append(modelMark(agent.model), node('span', '', models[agent.model].label));
    provider.append(providerContent);
    const summary = node('td', 'summary');
    summary.dataset.label = '任務與進度（推估）';
    summary.append(node('strong', '', agent.task), node('small', '', agent.progress));
    const state = node('td');
    state.dataset.label = '狀態';
    const badge = node('span', 'badge ' + current, statuses[current]);
    if (agent.startedAt) badge.title = '狀態起始於 ' + fullDate.format(agent.startedAt);
    state.append(badge);
    const updated = node('td', 'updated');
    updated.dataset.label = '最後活動';
    updated.append(timeLabel(agent.updatedAt ?? workspace.updatedAt));
    row.append(workspaceCell, provider, summary, state, updated);
    return row;
  });
}

function renderConnection() {
  const aged = Boolean(data && Date.now() - data.sampledAt >= staleMs);
  const stale = Boolean(data && (data.stale || aged));
  const connection = get('connection');
  const state = failed ? 'offline' : stale ? 'stale' : data ? 'online' : 'loading';
  const label = { offline: '連線中斷', stale: '資料已過期', online: '即時連線', loading: '連線中' }[state];
  connection.dataset.state = state;
  if (connection.textContent !== label) connection.textContent = label;
  const sync = get('sync-time');
  if (data) {
    sync.textContent = clock.format(data.sampledAt);
    sync.title = fullDate.format(data.sampledAt);
    sync.dateTime = new Date(data.sampledAt).toISOString();
  }
  const notice = get('notice');
  const notices = [];
  if (failed) notices.push(data ? '目前無法讀取 Orca，畫面保留上次同步結果。' : '目前無法讀取 Orca，將自動重試。');
  if (aged) notices.push('上次同步已超過 15 秒，資料已過期。');
  else if (data?.stale) notices.push('目前 Orca 回應逾時或暫時失敗，沿用上次同步結果（資料已過期）。');
  if (data?.partial) notices.push('Orca 回傳部分工作區，統計僅涵蓋已載入資料。');
  notice.hidden = !notices.length;
  const message = notices.join(' ');
  if (notice.textContent !== message) notice.textContent = message;
  office.update(data, state);
  office3d?.update(data, state);
}

function renderTable() {
  const focusedModel = document.activeElement?.dataset.model;
  renderCards();
  if (focusedModel) get('cards').querySelector(`[data-model="${focusedModel}"]`)?.focus();
  const groups = [['project', '專案工作區'], ['home', 'Bot 主頁']];
  let matches = 0;
  const rows = groups.flatMap(([section, title]) => {
    const workspaces = (data?.workspaces ?? []).filter((workspace) => workspace.section === section)
      .map(workspaceRows).filter((rows) => rows.length);
    if (!workspaces.length) return [];
    matches += workspaces.length;
    const group = node('tr', 'row-group');
    const label = node('th', '', `${title} · ${workspaces.length}`);
    label.colSpan = 5;
    group.append(label);
    return [group, ...workspaces.flat()];
  });
  get('result-count').textContent = data ? `${matches} / ${data.workspaces.length}` : '—';
  get('workspace-rows').replaceChildren(...rows);
  const empty = get('empty');
  empty.hidden = matches > 0;
  empty.textContent = data ? '目前沒有符合條件的工作區。' : failed ? '等待 Orca 重新連線。' : '正在讀取 Orca 工作區…';
}

function render() {
  renderConnection();
  if (!get('table-view').hidden) renderTable();
}

function setView(view) {
  currentView = view;
  const is3d = view === '3d';
  const is2d = view === 'office';
  const isTable = view === 'table';

  get('office-3d-view').hidden = !is3d;
  get('office-view').hidden = !is2d;
  get('table-view').hidden = !isTable;
  get('sync-office').hidden = isTable;

  get('show-office-3d').setAttribute('aria-pressed', String(is3d));
  get('show-office').setAttribute('aria-pressed', String(is2d));
  get('show-table').setAttribute('aria-pressed', String(isTable));

  get('overview-title').textContent = is3d
    ? '3D AI 辦公室'
    : is2d ? 'AI 辦公室' : 'AI 活動總覽';
  get('overview-description').textContent = is3d
    ? '即時檢視本機 Orca 三大 Bot 分區與 AI 員工工作狀態，點選角色查看摘要。'
    : is2d
      ? '點選角色，查看 Orca 工作區與任務摘要。'
      : '掌握 Orca 工作區的代理狀態與任務進度。';

  office3d?.setVisible(is3d);
  if (isTable) renderTable();
}

async function refresh() {
  renderConnection();
  if (pending || document.hidden) return;
  pending = true;
  get('refresh').classList.add('loading');
  get('sync-office').setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('/api/snapshot', { cache: 'no-store', signal: AbortSignal.timeout(requestTimeoutMs) });
    if (!response.ok) throw new Error('Orca unavailable');
    data = await response.json();
    failed = false;
  } catch {
    failed = true;
  } finally {
    pending = false;
    get('refresh').classList.remove('loading');
    get('sync-office').removeAttribute('aria-busy');
    render();
  }
}

function syncVisibility() {
  clearInterval(timer);
  if (document.hidden) return;
  refresh();
  timer = setInterval(refresh, refreshMs);
}

function initOffice3D() {
  if (office3d || typeof window.connectOffice3D !== 'function') return;
  office3d = window.connectOffice3D({
    container: get('office-3d-view'),
    onInspectActor: open3DDetail,
  });
  const params = new URLSearchParams(window.location.search);
  const wantSim = params.get('simulate') === '1';
  if (wantSim) {
    setView('3d');
    office3d.setSimulation(true, { syncUrl: false });
  } else {
    office3d.setVisible(currentView === '3d');
    if (data) renderConnection();
  }
}

for (const field of fields) field.addEventListener(field.tagName === 'INPUT' ? 'input' : 'change', renderTable);
get('refresh').addEventListener('click', refresh);
get('sync-office').addEventListener('click', refresh);
get('show-office-3d').addEventListener('click', () => setView('3d'));
get('show-office').addEventListener('click', () => setView('office'));
get('show-table').addEventListener('click', () => setView('table'));
document.addEventListener('visibilitychange', syncVisibility);
window.addEventListener('online', refresh);

// Determine initial view from URL query params (?simulate=1 always opens 3D; ?view=2d|table|3d)
(() => {
  const params = new URLSearchParams(window.location.search);
  const viewParam = params.get('view');
  if (params.get('simulate') === '1') setView('3d');
  else if (viewParam === '2d' || viewParam === 'office') setView('office');
  else if (viewParam === 'table') setView('table');
  else setView('3d');
})();

initOffice3D();
if (!office3d) {
  window.addEventListener('office3d:ready', initOffice3D, { once: true });
  window.addEventListener('DOMContentLoaded', initOffice3D, { once: true });
}

render();
syncVisibility();
