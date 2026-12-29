// Live connection to Codex and Claude Code. Active only when the page comes from the Work Hub helper.
const MODE = document.querySelector('meta[name=work-hub-live]').content;   // 0 = sample data, 1 = served by the helper, site = GitHub Pages
const LIVE = MODE !== '0', SITE = MODE === 'site';
const live = { paired: false, checked: false, agents: {}, office: {} };   // office: Teams and Outlook, read-only
for (const app of ['codex', 'claude']) {
  live.agents[app] = { online: false, practice: false, projects: [], project: null, messages: {}, snapshot: '' };
  if (LIVE) DATA[app] = [];
}
const isAgent = app => app in live.agents;
const isOffice = app => app in live.office;

// On GitHub Pages the laptop's address changes, so it is read from address.json and read again when a call fails.
let base = '', locating, located = 0;
const goodAddress = location.hostname === 'localhost' ? /^http:\/\/localhost:\d+$/ : /^https:\/\/([a-z0-9-]+\.trycloudflare\.com|[a-z0-9-]+\.[a-z0-9-]+\.ts\.net)$/;
const locate = () => locating ??= (async () => {
  if (Date.now() - located > 8000) {
    located = Date.now();
    try {
      const { url } = await (await fetch(`address.json?t=${located}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) })).json();
      if (goodAddress.test(url)) base = url;
    } catch { /* try again on a later call */ }
  }
  locating = null;
})();
let token = null;
try { token = localStorage.getItem('work-hub-token'); } catch { /* no storage: pairing lasts until the app closes */ }
function keepToken(t) {
  token = t;
  try { if (t) localStorage.setItem('work-hub-token', t); else localStorage.removeItem('work-hub-token'); } catch { /* as above */ }
}

async function api(path, data) {
  if (SITE && !base) await locate();
  if (SITE && !base) throw new Error('Laptop not reachable');
  const res = await fetch(`${base}/api/${path}`, {
    method: data ? 'POST' : 'GET', signal: AbortSignal.timeout(25000),
    headers: { ...(data && { 'Content-Type': 'application/json', 'X-Work-Hub': '1' }), ...(SITE && token && { Authorization: `Bearer ${token}` }) },
    ...(SITE && { credentials: 'omit' }), ...(data && { body: JSON.stringify(data) }),
  }).catch(() => { if (SITE) base = ''; throw new Error('Laptop not reachable'); });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && live.paired) { live.paired = false; for (const a in live.agents) { DATA[a] = []; live.agents[a].messages = {}; live.agents[a].snapshot = ''; } for (const a in live.office) { DATA[a] = []; live.office[a] = newOffice(); } render(HOME); }
  if (res.status === 401 && SITE) keepToken(null);
  if (!res.ok) throw new Error(json.error || 'Laptop not reachable');
  if (json.token) keepToken(json.token);
  return json;
}
const ago = ms => {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const newOffice = () => ({ state: 'loading', practice: false, messages: {}, snapshot: '', seen: null });
const OFFICE_STATE = { signin: ['Sign in', 'On the laptop'], loading: ['Loading…', 'From Microsoft'], blocked: ['Not allowed', 'Ask your IT team'], offline: ['Offline', 'Not reachable'] };
const clock = ms => {
  const d = new Date(ms), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 864e5);
  return days === 0 ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : days === -1 ? 'Tomorrow' : days > 0 && days < 7 ? d.toLocaleDateString([], { weekday: 'short' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
};
const noteOf = app => isOffice(app) ? { on: live.office[app].practice ? 'Practice' : 'Read-only' }[live.office[app].state] ?? OFFICE_STATE[live.office[app].state][0] : isAgent(app) ? agentNote(app) : undefined;
const agentNote = app => !LIVE ? 'Sample data' : !live.agents[app].online ? 'Offline' : live.agents[app].practice ? 'Practice' : 'Live';

async function refresh() {
  try {
    if (!live.paired) {
      const s = await api('status');
      live.paired = s.paired;
      for (const app in live.agents) if (!s.agents.includes(app)) delete live.agents[app];
      for (const app of s.office ?? []) if (!isOffice(app)) { live.office[app] = newOffice(); DATA[app] = []; }
      if (!live.checked || live.paired) { live.checked = true; render(view); }
    }
  } catch { return; }
  if (!live.paired) return;
  const changed = await Promise.all([...Object.keys(live.agents).map(refreshAgent), ...Object.keys(live.office).map(refreshOffice)]);
  if (changed.includes(true)) redraw();
}
async function refreshAgent(app) {
  const agent = live.agents[app];
  let s;
  try { s = await api(app); } catch {
    if (!agent.online) return false;
    Object.assign(agent, { online: false, snapshot: '' });
    return true;
  }
  const next = JSON.stringify([s.online, s.projects, s.tasks.map(t => [t, ago(t.updated)])]);
  if (next === agent.snapshot) return false;
  const before = new Map(DATA[app].map(t => [t.id, t.status]));
  Object.assign(agent, { snapshot: next, online: s.online, practice: s.practice, projects: s.projects });
  if (!agent.projects.some(p => p.id === agent.project)) agent.project = agent.projects[0]?.id;
  DATA[app] = s.tasks.map(t => ({ ...t, note: t.status === 'saved' ? ago(t.updated) : '', text: t.mine ? t.text : agent.messages[t.id] }));
  for (const t of DATA[app]) {
    const was = before.get(t.id);
    if (!was || was === t.status) continue;
    if (t.status === 'waiting') toast(`${NAMES[app]} needs you`);
    if (t.status === 'done' || (was === 'likely' && t.status === 'saved')) toast(`${NAMES[app]} finished: ${t.title.slice(0, 40)}`);
    if (t.status === 'failed') toast(`A ${NAMES[app]} task failed`);
  }
  return true;
}
async function refreshOffice(app) {
  const o = live.office[app];
  let s;
  try { s = await api(app); } catch { s = { state: 'offline', items: DATA[app] }; }
  if (live.office[app] !== o) return false;   // unpaired meanwhile
  const next = JSON.stringify([s.state, s.items]);
  if (next === o.snapshot) return false;
  Object.assign(o, { snapshot: next, state: s.state, practice: s.practice });
  DATA[app] = s.items;
  if (s.state === 'on') {
    const unread = s.items.filter(i => i.unread), news = o.seen && unread.find(i => !o.seen.has(i.id + i.at));
    if (news) toast(app === 'teams' ? `Teams: ${news.name.slice(0, 40)}` : `Email: ${news.from.slice(0, 40)}`);
    o.seen = new Set([...(o.seen ?? []), ...unread.map(i => i.id + i.at)]);
    if (view.app === app && view.screen === 'detail' && app === 'teams') loadOffice(app, view.id);   // the open chat follows along
  }
  return true;
}
async function loadOffice(app, id) {
  const o = live.office[app];
  let m;
  try { m = await api(`${app}/message?id=${encodeURIComponent(id)}`); } catch (e) { m = { text: e.message }; }
  if (live.office[app] !== o) return;
  const first = !o.messages[id];
  o.messages[id] = m;
  if (view.app !== app || view.id !== id) return;
  redraw();
  if (first && m.messages) root.querySelector('main').scrollTop = 1e6;   // start at the newest message
}
// Never redraw while text is being written or Back is in progress.
const redraw = () => { if (view.screen !== 'compose' && !leaving && (live.paired || !LIVE)) render(view, true); };

async function loadMessage(app, id) {
  let text;
  try { text = (await api(`${app}/message?id=${encodeURIComponent(id)}`)).text; } catch (e) { text = e.message; }
  live.agents[app].messages[id] = text;
  const t = find(app, id);
  if (t && !t.mine) { t.text = text; redraw(); }
}

async function poll() {
  if (!document.hidden) await refresh();
  setTimeout(poll, 3000);
}
if (LIVE) {
  addEventListener('load', poll);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
