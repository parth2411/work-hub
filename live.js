// Live connection to Codex and Claude Code. Active only when the page comes from the Work Hub helper.
const MODE = document.querySelector('meta[name=work-hub-live]').content;   // 0 = sample data, 1 = served by the helper, site = GitHub Pages
const LIVE = MODE !== '0', SITE = MODE === 'site';
const live = { paired: false, checked: false, agents: {} };
for (const app of ['codex', 'claude']) {
  live.agents[app] = { online: false, practice: false, projects: [], project: null, messages: {}, snapshot: '' };
  if (LIVE) DATA[app] = [];
}
const isAgent = app => app in live.agents;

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
  if (res.status === 401 && live.paired) { live.paired = false; for (const a in live.agents) { DATA[a] = []; live.agents[a].messages = {}; live.agents[a].snapshot = ''; } render(HOME); }
  if (res.status === 401 && SITE) keepToken(null);
  if (!res.ok) throw new Error(json.error || 'Laptop not reachable');
  if (json.token) keepToken(json.token);
  return json;
}
const ago = ms => {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const agentNote = app => !LIVE ? 'Sample data' : !live.agents[app].online ? 'Offline' : live.agents[app].practice ? 'Practice' : 'Live';

async function refresh() {
  try {
    if (!live.paired) {
      const s = await api('status');
      live.paired = s.paired;
      for (const app in live.agents) if (!s.agents.includes(app)) delete live.agents[app];
      if (!live.checked || live.paired) { live.checked = true; render(view); }
    }
  } catch { return; }
  if (!live.paired) return;
  const changed = await Promise.all(Object.keys(live.agents).map(refreshAgent));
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
