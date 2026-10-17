'use strict';

// 共享新闻池 - 前端（无构建，原生 JS）
// 契约：CONTRACT v1

const POOL = 'demo';

const state = {
  token: null,
  user: null,
  items: [],
  members: [],
  online: [],
  unlocked: false,
  ws: null,
  reconnectTimer: null,
  reconnectDelay: 1000
};

const $ = (id) => document.getElementById(id);
const STATUS_LABEL = { pending: '待播', done: '已播', skipped: '略过' };

// ---------------- HTTP ----------------

async function api(path, method = 'GET', body) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (state.token) headers['authorization'] = 'Bearer ' + state.token;

  let res;
  try {
    res = await fetch('/api/pool/' + POOL + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch (e) {
    throw new Error('网络错误，无法连接服务器');
  }

  let data = null;
  try { data = await res.json(); } catch { /* 非 JSON */ }

  if (res.status === 401 && state.user) {
    doLogout();
    throw new Error('登录已失效，请重新登录');
  }
  if (!res.ok) throw new Error((data && data.error) || ('请求失败（' + res.status + '）'));
  return data;
}

// ---------------- 登录 / 登出 ----------------

async function doLogin(username, password) {
  const data = await api('/login', 'POST', { username, password });
  state.token = data.token;
  state.user = data.user;
  localStorage.setItem('np_token', data.token);
  localStorage.setItem('np_user', JSON.stringify(data.user));
  enterApp();
}

function enterApp() {
  $('login-view').classList.add('hidden');
  $('app-view').classList.remove('hidden');
  $('me').textContent = '👤 ' + (state.user ? state.user.display_name : '');
  connectWS();
  refresh();
}

function doLogout() {
  fetch('/api/pool/' + POOL + '/logout', {
    method: 'POST',
    headers: state.token ? { authorization: 'Bearer ' + state.token } : {}
  }).catch(() => {});
  state.token = null;
  state.user = null;
  state.items = [];
  state.members = [];
  state.unlocked = false;
  localStorage.removeItem('np_token');
  localStorage.removeItem('np_user');
  if (state.ws) { try { state.ws.close(); } catch { /* ignore */ } state.ws = null; }
  if (state.reconnectTimer) { clearTimeout(state.reconnectTimer); state.reconnectTimer = null; }
  $('app-view').classList.add('hidden');
  $('login-view').classList.remove('hidden');
  $('login-password').value = '';
}

async function refresh() {
  const d = await api('/items');
  state.items = d.items || [];
  render();
  try {
    const m = await api('/members');
    state.members = m.members || [];
  } catch { /* 忽略 */ }
  renderOnline();
}

// ---------------- WebSocket ----------------

function setConn(kind) {
  const el = $('conn');
  el.className = 'conn conn-' + kind;
  $('conn-text').textContent = kind === 'online' ? '已连接' : kind === 'connecting' ? '连接中' : '已断开';
}

function connectWS() {
  if (state.ws) { try { state.ws.close(); } catch { /* ignore */ } }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = proto + '//' + location.host + '/ws/pool/' + POOL + '?token=' + encodeURIComponent(state.token);
  const ws = new WebSocket(url);
  state.ws = ws;
  setConn('connecting');

  ws.onopen = () => { state.reconnectDelay = 1000; setConn('online'); };
  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    handleWs(msg);
  };
  ws.onclose = () => { setConn('offline'); scheduleReconnect(); };
  ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
}

function scheduleReconnect() {
  if (!state.token) return;
  if (state.reconnectTimer) return;
  state.reconnectTimer = setTimeout(() => {
    state.reconnectTimer = null;
    if (state.token) connectWS();
  }, state.reconnectDelay);
  state.reconnectDelay = Math.min(state.reconnectDelay * 1.6, 10000);
}

function handleWs(msg) {
  switch (msg.type) {
    case 'snapshot':
      state.items = msg.items || [];
      render();
      break;
    case 'item_added': {
      upsert(msg.item);
      render();
      if (msg.duplicates && msg.duplicates.length && msg.item.added_by !== (state.user && state.user.id)) {
        const mine = msg.duplicates.some((d) => d.added_by_name === (state.user && state.user.display_name));
        if (mine) showDup(msg.duplicates, '⚠️ 别人加了和你重复的新闻', msg.item.id);
        else toast('「' + msg.item.added_by_name + '」添加了与池中重复的新闻');
      }
      break;
    }
    case 'item_updated':
      upsert(msg.item);
      render();
      break;
    case 'item_deleted':
      state.items = state.items.filter((x) => x.id !== msg.id);
      render();
      break;
    case 'members_changed':
      state.members = msg.members || [];
      if (state.unlocked) renderMembers();
      renderOnline();
      break;
    case 'presence':
      state.online = msg.online || [];
      renderOnline();
      break;
    case 'notice':
      toast(msg.text || '');
      break;
    default:
      break;
  }
}

// 心跳（保活 + 检测断线）
setInterval(() => {
  if (state.ws && state.ws.readyState === 1) {
    try { state.ws.send(JSON.stringify({ type: 'ping' })); } catch { /* ignore */ }
  }
}, 25000);

// ---------------- 数据操作 ----------------

function upsert(item) {
  const i = state.items.findIndex((x) => x.id === item.id);
  if (i >= 0) state.items[i] = item;
  else state.items.push(item);
}

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function addItem() {
  const url = $('add-url').value.trim();
  const title = $('add-title').value.trim();
  const planned = $('add-date').value || undefined;
  if (!url && !title) { toast('请输入链接或标题'); return; }

  try {
    const data = await api('/items', 'POST', {
      url: url || undefined,
      title: title || undefined,
      planned_date: planned
    });
    upsert(data.item);
    render();
    $('add-url').value = '';
    $('add-title').value = '';
    if (data.duplicates && data.duplicates.length) {
      showDup(data.duplicates, '⚠️ 你添加的新闻与池中已有重复', data.item.id);
    } else {
      toast('✅ 已加入新闻池');
    }
  } catch (e) {
    toast('❌ ' + e.message);
  }
}

async function setStatus(item, status) {
  try {
    const data = await api('/items/' + item.id, 'PATCH', { status });
    upsert(data.item);
    render();
  } catch (e) {
    toast('❌ ' + e.message);
  }
}

async function editTitle(item) {
  const t = window.prompt('修改标题：', item.title || '');
  if (t === null) return;
  const v = t.trim();
  if (!v) { toast('标题不能为空'); return; }
  try {
    const data = await api('/items/' + item.id, 'PATCH', { title: v });
    upsert(data.item);
    render();
    toast('✅ 标题已更新');
  } catch (e) {
    toast('❌ ' + e.message);
  }
}

// ---------------- 渲染 ----------------

function fmtDate(dateStr) {
  const dt = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(dt.getTime())) return dateStr;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((dt - today) / 86400000);
  const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][dt.getDay()];
  const prefix = diff === 0 ? '今天 · ' : diff === 1 ? '明天 · ' : diff === -1 ? '昨天 · ' : '';
  return prefix + (dt.getMonth() + 1) + '月' + dt.getDate() + '日 ' + wd;
}

function statusLabel(s) { return STATUS_LABEL[s] || s; }

function render() {
  const list = $('list');
  list.innerHTML = '';

  if (!state.items.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = '还没有新闻，粘贴一个链接试试 👆';
    list.appendChild(empty);
    return;
  }

  const groups = new Map();
  for (const it of state.items) {
    if (!groups.has(it.planned_date)) groups.set(it.planned_date, []);
    groups.get(it.planned_date).push(it);
  }
  const dates = [...groups.keys()].sort().reverse();

  for (const date of dates) {
    const sec = document.createElement('section');
    sec.className = 'day';

    const head = document.createElement('div');
    head.className = 'day-head';
    const dLabel = document.createElement('span');
    dLabel.className = 'day-date';
    dLabel.textContent = fmtDate(date);
    const dCount = document.createElement('span');
    dCount.className = 'day-count';
    dCount.textContent = groups.get(date).length + ' 条';
    head.appendChild(dLabel);
    head.appendChild(dCount);
    sec.appendChild(head);

    // 按添加人分组（组内再按时间）
    const byPerson = new Map();
    const sorted = groups.get(date).slice().sort((a, b) => {
      if (a.added_by_name !== b.added_by_name) return a.added_by_name.localeCompare(b.added_by_name, 'zh');
      return a.created_at.localeCompare(b.created_at);
    });
    for (const it of sorted) {
      if (!byPerson.has(it.added_by_name)) byPerson.set(it.added_by_name, []);
      byPerson.get(it.added_by_name).push(it);
    }

    for (const [person, arr] of byPerson) {
      const pg = document.createElement('div');
      pg.className = 'person-group';
      const ph = document.createElement('div');
      ph.className = 'person-head';
      ph.textContent = (person === (state.user && state.user.display_name) ? '我（' + person + '）' : person) + ' · ' + arr.length;
      pg.appendChild(ph);
      for (const it of arr) pg.appendChild(renderItem(it));
      sec.appendChild(pg);
    }

    list.appendChild(sec);
  }
}

function actionBtn(label, cls, onClick) {
  const b = document.createElement('button');
  b.className = 'mini ' + cls;
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

function renderItem(it) {
  const el = document.createElement('div');
  el.className = 'item status-' + it.status;

  const main = document.createElement('div');
  main.className = 'item-main';

  const title = document.createElement('div');
  title.className = 'item-title';
  title.textContent = it.title || '(无标题)';
  main.appendChild(title);

  const meta = document.createElement('div');
  meta.className = 'item-meta';
  if (it.flagged) {
    const f = document.createElement('span');
    f.className = 'chip flag';
    f.textContent = '🔥 重点关注';
    meta.appendChild(f);
  }
  if (it.source) {
    const s = document.createElement('span');
    s.className = 'chip';
    s.textContent = it.source;
    meta.appendChild(s);
  }
  if (it.url) {
    const a = document.createElement('a');
    a.className = 'item-link';
    a.href = it.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = '打开链接 ↗';
    meta.appendChild(a);
  }
  if (it.status === 'done' && it.done_by_name) {
    const d = document.createElement('span');
    d.className = 'item-done';
    d.textContent = '✅ ' + it.done_by_name + ' 已播出';
    meta.appendChild(d);
  }
  main.appendChild(meta);
  el.appendChild(main);

  const badge = document.createElement('div');
  badge.className = 'item-badge';
  badge.textContent = statusLabel(it.status);
  el.appendChild(badge);

  const actions = document.createElement('div');
  actions.className = 'item-actions';
  actions.appendChild(actionBtn('改标题', 'edit', () => editTitle(it)));
  if (it.status !== 'done') actions.appendChild(actionBtn('标记已播', 'done', () => setStatus(it, 'done')));
  if (it.status !== 'skipped') actions.appendChild(actionBtn('略过', 'skip', () => setStatus(it, 'skipped')));
  if (it.status !== 'pending') actions.appendChild(actionBtn('恢复待播', 'pend', () => setStatus(it, 'pending')));
  el.appendChild(actions);

  return el;
}

function renderOnline() {
  const n = state.online.length;
  $('online').textContent = n ? '在线 ' + n + ' 人' : '';
}

// ---------------- 重复警告 ----------------

let dupItemId = null;

async function submitDup() {
  $('dup-modal').classList.add('hidden');
  if (!dupItemId) return;
  try {
    const data = await api('/items/' + dupItemId, 'PATCH', { flagged: true });
    upsert(data.item);
    render();
    toast('✅ 已标为重点关注，其他成员会收到提醒');
  } catch (e) {
    toast('❌ ' + e.message);
  }
}

function showDup(duplicates, heading, itemId) {
  dupItemId = itemId || null;
  $('dup-heading').textContent = heading || '⚠️ 发现疑似重复';
  const ul = $('dup-list');
  ul.innerHTML = '';
  for (const d of duplicates) {
    const li = document.createElement('li');
    li.className = 'dup-item' + (d.status === 'done' ? ' dup-done' : '');

    const t = document.createElement('div');
    t.className = 'dup-title';
    t.textContent = d.title || '(无标题)';
    li.appendChild(t);

    const m = document.createElement('div');
    m.className = 'dup-meta';
    const reason = d.reason === 'url' ? '相同链接' : d.reason === 'title' ? '相同标题' : '标题相似';
    const scoreTxt = d.reason === 'similar' ? '（相似度 ' + Math.round((d.score || 0) * 100) + '%）' : '';
    if (d.status === 'done') {
      m.textContent = '⚠️ 已被「' + d.added_by_name + '」标记播出 · ' + reason + scoreTxt;
    } else {
      m.textContent = '「' + d.added_by_name + '」已添加 · ' + statusLabel(d.status) + ' · ' + reason + scoreTxt;
    }
    li.appendChild(m);

    ul.appendChild(li);
  }
  $('dup-modal').classList.remove('hidden');
  beep();
}

let audioCtx = null;
function beep() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'sine';
    o.frequency.value = 880;
    g.gain.value = 0.06;
    o.connect(g);
    g.connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + 0.18);
  } catch { /* 忽略 */ }
}

let toastTimer = null;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

// ---------------- 成员模式 ----------------

function openMembers() {
  $('members-modal').classList.remove('hidden');
  $('unlock-error').textContent = '';
  if (state.unlocked) {
    $('unlock-box').classList.add('hidden');
    $('members-box').classList.remove('hidden');
    renderMembers();
  } else {
    $('unlock-box').classList.remove('hidden');
    $('members-box').classList.add('hidden');
    $('unlock-pw').value = '';
    $('unlock-pw').focus();
  }
}

async function unlock() {
  const pw = $('unlock-pw').value;
  if (!pw) return;
  try {
    await api('/unlock', 'POST', { password: pw });
    state.unlocked = true;
    $('unlock-box').classList.add('hidden');
    $('members-box').classList.remove('hidden');
    await refresh();
    renderMembers();
  } catch (e) {
    $('unlock-error').textContent = e.message;
  }
}

function renderMembers() {
  const ul = $('member-list');
  ul.innerHTML = '';
  for (const m of state.members) {
    const li = document.createElement('li');
    li.className = 'member-item';
    const info = document.createElement('div');
    info.innerHTML = '';
    const name = document.createElement('span');
    name.className = 'member-name';
    name.textContent = m.display_name;
    const meta = document.createElement('span');
    meta.className = 'member-meta';
    meta.textContent = ' @' + m.username + (m.role === 'admin' ? ' · 管理员' : '');
    info.appendChild(name);
    info.appendChild(meta);
    li.appendChild(info);

    if (m.id !== (state.user && state.user.id)) {
      li.appendChild(actionBtn('删除', 'danger', () => removeMember(m.id)));
    } else {
      const self = document.createElement('span');
      self.className = 'member-self';
      self.textContent = '（我）';
      li.appendChild(self);
    }
    ul.appendChild(li);
  }
}

async function addMember() {
  $('member-error').textContent = '';
  const username = $('m-user').value.trim();
  const display_name = $('m-name').value.trim();
  const password = $('m-pw').value;
  const role = $('m-role').value;
  if (!username || !password) { $('member-error').textContent = '账号和密码必填'; return; }
  try {
    await api('/members', 'POST', { username, display_name, password, role });
    $('m-user').value = '';
    $('m-name').value = '';
    $('m-pw').value = '';
    await refresh();
    renderMembers();
    toast('✅ 成员已添加');
  } catch (e) {
    $('member-error').textContent = e.message;
  }
}

async function removeMember(id) {
  if (!confirm('确定删除该成员？')) return;
  try {
    await api('/members/' + id, 'DELETE');
    await refresh();
    renderMembers();
    toast('已删除成员');
  } catch (e) {
    $('member-error').textContent = e.message;
  }
}

// ---------------- 拖拽 ----------------

let dragDepth = 0;
function showDrag(on) { $('drag-overlay').classList.toggle('hidden', !on); }

function setupDragDrop() {
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    if (!state.user) return;
    dragDepth++;
    showDrag(true);
  });
  window.addEventListener('dragover', (e) => { e.preventDefault(); });
  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) showDrag(false);
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    showDrag(false);
    if (!state.user) return;
    const dt = e.dataTransfer;
    if (!dt) return;
    let text = dt.getData('text/uri-list') || dt.getData('text/plain') || '';
    text = (text || '').split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))[0] || '';
    if (text) {
      $('add-url').value = text;
      addItem();
    }
  });
}

// ---------------- 初始化 ----------------

function init() {
  $('add-date').value = todayStr();
  setupDragDrop();

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('login-error').textContent = '';
    try {
      await doLogin($('login-username').value.trim(), $('login-password').value);
    } catch (err) {
      $('login-error').textContent = err.message;
    }
  });

  $('btn-logout').addEventListener('click', doLogout);
  $('btn-add').addEventListener('click', addItem);
  $('add-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } });
  $('add-title').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } });

  $('dup-ignore').addEventListener('click', () => $('dup-modal').classList.add('hidden'));
  $('dup-submit').addEventListener('click', submitDup);
  $('btn-members').addEventListener('click', openMembers);
  $('members-close').addEventListener('click', () => $('members-modal').classList.add('hidden'));
  $('btn-unlock').addEventListener('click', unlock);
  $('unlock-pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') unlock(); });
  $('btn-add-member').addEventListener('click', addMember);

  // 恢复会话
  const token = localStorage.getItem('np_token');
  if (token) {
    state.token = token;
    try { state.user = JSON.parse(localStorage.getItem('np_user') || 'null'); } catch { state.user = null; }
    api('/me')
      .then((d) => { state.user = d.user; enterApp(); })
      .catch(() => doLogout());
  }
}

window.addEventListener('DOMContentLoaded', init);
