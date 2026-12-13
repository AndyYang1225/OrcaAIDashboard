function connectOffice({ showTable, onInspect }) {
  const crew = [
    ['claude', 'Claude', '✳'],
    ['codex', 'Codex', '⌘'],
    ['antigravity', 'Antigravity', '▲'],
  ];
  const agentStates = {
    waiting: '待回應', error: '異常', working: '工作中', done: '待命', idle: '閒置', unknown: '狀態未知',
  };
  const poses = {
    waiting: 'waiting', error: 'error', working: 'working', done: 'idle', idle: 'idle', unknown: 'offline',
    loading: 'offline', empty: 'offline', stale: 'offline', offline: 'offline',
  };
  const unavailable = { loading: '連線中', empty: '無代理', stale: '資料已過期', offline: '離線' };
  const symbols = { unknown: '?', loading: '連線中', empty: '無代理', stale: '過期', offline: '離線' };
  const priority = Object.keys(agentStates);
  const dialog = get('office-detail');
  const detailTable = get('detail-table');
  let rooms = {};
  let connection = 'loading';
  let hasSnapshot = false;
  let selected;
  let detailKey;

  const stations = crew.map(([type, label, glyph]) => {
    const button = node('button', `office-character ${type}`);
    button.type = 'button';
    button.dataset.model = type;
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', dialog.id);
    button.setAttribute('aria-label', `${label} 任務摘要`);
    button.setAttribute('aria-describedby', `office-summary-${type}`);
    const art = node('span', 'character-art');
    const signal = node('span', 'character-signal');
    art.setAttribute('aria-hidden', 'true');
    signal.setAttribute('aria-hidden', 'true');
    button.append(art, signal);
    button.addEventListener('click', () => {
      onInspect?.();
      selected = type;
      detailKey = undefined;
      renderDetail(label);
      dialog.showModal();
    });
    get('office-characters').append(button);

    const summary = node('section', `office-person ${type}`);
    summary.id = `office-summary-${type}`;
    const heading = node('h2', 'person-name');
    const icon = node('span', 'person-icon', glyph);
    icon.setAttribute('aria-hidden', 'true');
    const state = node('span', 'person-state');
    const stats = node('div', 'person-stats');
    const working = node('strong');
    const waiting = node('strong');
    const errors = node('span', 'person-errors');
    const workingLabel = node('span');
    const waitingLabel = node('span', 'person-waiting');
    workingLabel.append(working, ' 工作中');
    waitingLabel.append(waiting, ' 待處理');
    stats.append(workingLabel, waitingLabel, errors);
    heading.append(icon, label);
    summary.append(heading, state, stats);
    get('office-roster').append(summary);
    return { type, button, art, signal, summary, state, working, waiting, errors, waitingLabel };
  });

  function renderDetail(label) {
    const rows = rooms[selected] ?? [];
    const key = JSON.stringify([selected, connection, hasSnapshot, rows]);
    if (key === detailKey) return;
    detailKey = key;
    get('detail-title').textContent = label;
    const notice = get('detail-notice');
    notice.textContent = connection === 'offline' && hasSnapshot ? 'Orca 已離線，以下為上次同步結果。'
      : connection === 'stale' ? '以下為上次同步結果，資料已過期。'
      : connection === 'offline' ? '等待 Orca 重新連線。'
      : connection === 'loading' ? '正在讀取 Orca 工作區…'
      : rows.length ? '任務與進度為推估摘要，工作區與 bot 以代號顯示。' : '目前沒有此模型的 Orca 代理。';

    const list = node('ul', 'detail-list');
    for (const { workspace, section, agent } of rows) {
      const row = node('li', 'detail-row');
      const head = node('div', 'detail-row-head');
      head.append(node('strong', '', agent.task), node('span', `detail-state ${agent.status}`, agentStates[agent.status]));
      const meta = [`工作區 ${workspace}`, section === 'home' ? 'Bot 主頁' : '專案工作區'];
      if (agent.bot) meta.push(`Bot ${agent.bot}`);
      row.append(head, node('p', '', agent.progress), node('small', '', meta.join(' · ')));
      list.append(row);
    }
    get('detail-content').replaceChildren(list);
  }

  get('detail-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  detailTable.addEventListener('click', () => {
    dialog.close();
    showTable(selected);
  });
  const otherButton = node('button', 'office-other-button');
  otherButton.type = 'button';
  otherButton.addEventListener('click', () => showTable('other'));
  get('office-others').append(otherButton);

  function update(snapshot, status) {
    hasSnapshot = Boolean(snapshot);
    connection = status;
    rooms = Object.groupBy((snapshot?.workspaces ?? []).flatMap((workspace) =>
      workspace.agents.map((agent) => ({ workspace: workspace.id, section: workspace.section, agent }))),
    ({ agent }) => agent.model);
    for (const rows of Object.values(rooms)) {
      rows.sort((a, b) => priority.indexOf(a.agent.status) - priority.indexOf(b.agent.status));
    }
    for (const station of stations) {
      const counts = Object.groupBy(rooms[station.type] ?? [], ({ agent }) => agent.status);
      const working = counts.working?.length ?? 0;
      const waiting = counts.waiting?.length ?? 0;
      const errors = counts.error?.length ?? 0;
      const state = status === 'online' ? priority.find((name) => counts[name]) ?? 'empty' : status;
      const pose = poses[state];
      if (station.button.dataset.state !== pose) {
        station.button.dataset.state = pose;
        if (window.renderCrewArt) station.art.innerHTML = window.renderCrewArt(station.type, pose);
      }
      station.button.dataset.status = state;
      station.summary.dataset.status = state;
      const badgeText = symbols[state] ?? '';
      station.signal.hidden = !badgeText;
      station.signal.textContent = badgeText;
      station.state.textContent = unavailable[state] ?? agentStates[state];
      station.working.textContent = hasSnapshot ? working : '—';
      station.waiting.textContent = hasSnapshot ? waiting : '—';
      station.waitingLabel.classList.toggle('needs-attention', waiting > 0);
      station.errors.hidden = !errors;
      station.errors.textContent = `${errors} 異常`;
    }
    const others = rooms.other ?? [];
    get('office-others').hidden = !others.length;
    const waiting = others.filter(({ agent }) => agent.status === 'waiting').length;
    const errors = others.filter(({ agent }) => agent.status === 'error').length;
    const attention = [waiting && `${waiting} 待處理`, errors && `${errors} 異常`].filter(Boolean);
    otherButton.textContent = [`其他代理 ${others.length}`, ...attention, '查看表格 ↗'].join(' · ');
    otherButton.classList.toggle('needs-attention', attention.length > 0);
    if (dialog.open && selected && detailTable.dataset.from3d !== 'true') {
      renderDetail(crew.find(([type]) => type === selected)[1]);
    }
  }

  return { update };
}
