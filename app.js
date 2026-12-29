const NAMES = { claude: 'Claude Code', codex: 'Codex', teams: 'Teams', outlook: 'Outlook', jira: 'Jira' };
const COLUMNS = ['To do', 'In progress', 'Review', 'Done'];
const TASK_STATUS = { waiting: 'Needs you', running: 'Running', done: 'Finished', declined: 'Declined',
  failed: 'Failed', stopped: 'Stopped', saved: 'Saved', laptop: 'On laptop', likely: 'Probably running' };
const HOME = { screen: 'home' };
const root = document.getElementById('app');
const toastEl = document.getElementById('toast');
const lastFocus = {};          // screen key -> data-key of the control used there
let jiraColumn = 'In progress';
let leaving = false;           // blocks a second press while Back is in progress
let view = HOME;

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const find = (app, id) => DATA[app].find(x => x.id === id);
const keyOf = v => [v.screen, v.app, v.id].join('/');
const btn = (act, label, cls = '', value = '') =>
  `<button data-act="${act}" data-value="${esc(value)}" data-key="${esc(act + value)}" class="${cls}">${label}</button>`;
const head = (title, note = 'Sample data') => `<header><h1>${esc(title)}</h1><span>${esc(note)}</span></header>`;
const card = (id, title, note, sub, alert) => btn('open',
  `<span class="row"><span class="clip">${esc(title)}</span><span class="tag ${alert ? 'alert' : ''}">${esc(note)}</span></span><span class="clip">${esc(sub)}</span>`, '', id);
const main = (cls, html, readable) =>
  `<main class="${cls}" ${readable ? 'tabindex="0" role="region" aria-label="Details" data-key="main"' : ''}>${html}</main>`;

/* ---------- Screens ---------- */

function home() {
  const unreadChats = DATA.teams.reduce((n, c) => n + c.unread, 0);
  const unreadMail = DATA.outlook.filter(m => m.unread).length;
  const meeting = DATA.outlook.find(m => m.kind === 'meeting');
  const sample = LIVE ? 'Sample: ' : '';
  const tile = (app, big, small) => `<button data-app="${app}" data-act="app" data-value="${app}" data-key="app${app}">
    <b>${NAMES[app]}</b><span class="big">${esc(big)}</span><small>${esc(small)}</small></button>`;
  const agentTile = app => {
    const count = (...s) => DATA[app].filter(t => s.includes(t.status)).length;
    const waiting = count('waiting', 'laptop'), running = count('running', 'likely');
    if (LIVE && !live.agents[app].online) return tile(app, 'Offline', 'Not reachable');
    return tile(app, waiting ? `${waiting} need${waiting === 1 ? 's' : ''} you` : `${running} running`,
      (LIVE ? `${agentNote(app)}: ` : '') + (waiting ? `${running} running` : 'nothing waiting'));
  };
  const officeTile = app => {
    const o = live.office[app], unread = DATA[app].filter(i => i.unread).length, next = DATA[app].find(i => i.kind);
    if (o.state !== 'on') return tile(app, ...OFFICE_STATE[o.state]);
    return tile(app, unread ? `${unread} unread` : 'All read', (o.practice ? 'Practice: ' : '') +
      (app === 'teams' ? DATA.teams[0]?.name ?? 'No chats' : next ? `${next.allDay ? 'All day' : clock(next.at)} ${next.subject}` : 'No meetings soon'));
  };
  return head('Work Hub', LIVE ? '' : undefined) + main('home', ['claude', 'codex'].filter(isAgent).map(agentTile).join('') + ['teams', 'outlook'].filter(isOffice).map(officeTile).join('') + (isOffice('teams') || !DATA.teams.length ? '' :   // the public page has no sample data
    tile('teams', unreadChats ? `${unreadChats} unread` : 'All read', sample + DATA.teams[0].name) +
    tile('outlook', unreadMail ? `${unreadMail} unread` : 'All read', `${sample}${meeting?.from} ${meeting?.subject}`) +
    tile('jira', `${DATA.jira.filter(j => j.status === 'In progress').length} in progress`,
      `${sample}${DATA.jira.filter(j => j.status === 'To do').length} to do`)));
}

const agentList = app => btn('compose', '+ New task', '', 'new') +
  DATA[app].map(t => card(t.id, t.title, t.note || TASK_STATUS[t.status], t.elsewhere ? `${t.repo}, in VS Code` : t.repo, t.status === 'waiting')).join('');
const officeList = app => DATA[app].map(i => app === 'teams' ? card(i.id, i.name, i.unread ? 'New' : clock(i.at), `${i.from && i.from !== i.name ? `${i.from}: ` : ''}${i.text}`, i.unread)
  : card(i.id, i.kind ? i.subject : i.from, i.kind ? (i.allDay ? 'All day' : clock(i.at)) : i.unread ? 'New' : clock(i.at), i.kind ? `Meeting${i.from ? `, ${i.from}` : ''}` : i.subject, i.unread)).join('')
  || `<p tabindex="0" data-key="empty">${{ signin: 'Press M in the Work Hub window on your laptop, then sign in to Microsoft there.', loading: 'Loading…', blocked: 'Your company has not allowed this. Ask your IT team.', offline: 'Microsoft cannot be reached right now.', on: 'Nothing here.' }[live.office[app].state]}</p>`;
const officeDetail = (app, i) => {
  const m = live.office[app].messages[i.id];
  if (app === 'teams') return [i.name, m?.messages ? messageList(m.messages) : `<p>${esc(m?.text ?? 'Loading…')}</p>`, ''];
  return [i.kind ? 'Meeting' : 'Email', `<h2>${esc(i.subject)}</h2><p class="meta">${esc([i.from, i.allDay ? 'All day' : i.kind ? `${clock(i.at)} to ${clock(i.end)}` : clock(i.at)].filter(Boolean).join(', '))}</p><p>${esc(m?.text ?? 'Loading…')}</p>`, ''];
};
const messageList = messages => messages.map(m =>
  `<div class="msg ${m.from === 'You' ? 'me' : ''}"><small>${esc(m.from)}</small><p>${esc(m.text)}</p></div>`).join('');
const lists = {
  codex: () => agentList('codex'),
  claude: () => agentList('claude'),
  teams: () => DATA.teams.map(c => {
    const m = c.messages.at(-1);
    return card(c.id, c.name, c.unread ? `${c.unread} new` : c.time, m.from === 'You' ? `You: ${m.text}` : m.text, c.unread);
  }).join(''),
  outlook: () => DATA.outlook.map(m => card(m.id, m.from, m.unread ? 'New' : m.time, m.subject, m.unread)).join(''),
  jira: () => {
    const items = DATA.jira.filter(j => j.status === jiraColumn);
    return `<div class="tabs">${COLUMNS.map(c =>
      `<button data-act="column" data-value="${c}" data-key="column${c}" aria-pressed="${c === jiraColumn}">${c}</button>`).join('')}</div>` +
      (items.map(j => card(j.id, j.title, j.priority, j.id, false)).join('') || '<p>No tickets here.</p>');
  },
};

const agentDetail = t => [t.status === 'saved' ? t.from : TASK_STATUS[t.status],
  `<h2>${esc(t.title)}</h2><p class="meta">${esc(t.repo)}${t.elsewhere ? ', in VS Code' : ''}</p><p>${esc(t.status === 'waiting' ? t.text : (t.text ?? 'Loading…').replace(/\*\*|`/g, ''))}</p>` +
  (t.status === 'laptop' || (LIVE && !t.mine && ['running', 'likely'].includes(t.status)) ? '<p class="meta">If it needs an answer, use VS Code on the laptop.</p>' : '') +
  (t.status === 'waiting' ? `<code>${esc(t.command)}</code>` : ''),
  LIVE ? agentActions(t) : t.status === 'waiting' ? btn('decide', 'Decline', '', 'declined') + btn('decide', 'Approve', 'primary', 'running')
    : btn('compose', 'Follow up', 'primary')];
const details = {
  codex: agentDetail,
  claude: agentDetail,
  teams: c => [c.name, messageList(c.messages),
    btn('quick', 'On it', '', 'On it') + btn('quick', 'In 10 min', '', 'In 10 min') + btn('compose', 'Reply', 'primary')],
  outlook: m => [m.kind ? 'Meeting' : 'Email',
    `<h2>${esc(m.subject)}</h2><p class="meta">${esc(m.from)}, ${esc(m.time)}</p><p>${esc(m.body)}</p>` +
    (m.reply ? `<p class="meta">You replied: ${esc(m.reply)}</p>` : ''),
    m.kind ? '' : btn('compose', 'Reply', 'primary')],
  jira: j => [j.id,
    `<h2>${esc(j.title)}</h2><p class="meta">${esc(j.status)}, ${esc(j.priority)} priority</p><p>${esc(j.text)}</p>` +
    j.comments.map(c => `<p class="meta">Your comment: ${esc(c)}</p>`).join(''),
    btn('compose', 'Comment') + moveButton(j)],
};
function agentActions(t) {
  if (t.status === 'waiting') return btn('answer', 'Decline', '', `decline ${t.approval.id}`) +
    (t.approval.canApprove ? btn('answer', 'Approve', 'primary', `accept ${t.approval.id}`) : '');
  if (t.status === 'running' && t.mine && !t.elsewhere) return btn('stop', 'Stop', '', t.id);
  if (['running', 'laptop', 'likely'].includes(t.status)) return '';
  return btn('compose', t.mine && !t.elsewhere ? 'Follow up' : 'Continue', 'primary');
}
function moveButton(j) {
  const next = COLUMNS[COLUMNS.indexOf(j.status) + 1];
  const prev = COLUMNS[COLUMNS.indexOf(j.status) - 1];
  return (prev ? btn('move', `← ${prev}`, '', prev) : '') + (next ? btn('move', `${next} →`, 'primary', next) : '');
}

function compose({ app, id }) {
  const title = id === 'new' ? `New ${NAMES[app]} task` : { teams: 'Reply', outlook: 'Reply', jira: 'Comment' }[app] ?? 'Follow up';
  const hint = id === 'new' ? `Say or write what ${app === 'claude' ? 'Claude' : 'Codex'} should do` : 'Say or write your message';
  const isLive = LIVE && isAgent(app), agent = live.agents[app];
  const task = isLive && id !== 'new' && find(app, id);
  const note = !isLive ? 'Demo only. Nothing leaves this app.'
    : task ? (task.mine && !task.elsewhere ? `Project: ${task.repo}` : 'Continues in a copy. The original task stays as it is.')
      : `Project: ${agent.projects.find(p => p.id === agent.project)?.name ?? 'none'}`;
  return head(title, isLive ? agentNote(app) : undefined) + main('detail',
    `<textarea data-key="text" aria-label="${hint}" placeholder="${hint}"></textarea><p class="meta">${esc(note)}</p>`) +
    `<footer>${btn('back', 'Cancel') + btn('send', 'Send', 'primary')}</footer>`;
}

// Projects you used last come first, then the rest by name.
function pickScreen(app) {
  const used = p => Math.max(0, ...DATA[app].filter(t => t.repo === p.name).map(t => t.updated));
  const sorted = live.agents[app].projects.map(p => ({ ...p, used: used(p) })).sort((a, b) => b.used - a.used || a.name.localeCompare(b.name));
  return head('Choose a project', '') + main('list', sorted.map(p => btn('project', `<span class="clip">${esc(p.name)}</span>`, '', p.id)).join(''));
}

function pairScreen() {
  if (!live.checked) return head('Work Hub', '') + main('detail', '<p>Connecting to your laptop…</p><p class="meta">It must be on, awake and running Work Hub.</p>', true);
  return head('Pair with laptop', '') + main('detail',
    '<p>Enter the 6-digit code shown on your laptop.</p><input data-key="code" type="text" autocomplete="off" aria-label="Pairing code" placeholder="Code">') +
    `<footer>${btn('pair', 'Pair', 'primary')}</footer>`;
}

/* ---------- Rendering and navigation ---------- */

function render(next, keepScroll) {
  const scroll = keepScroll ? root.querySelector('main').scrollTop : 0;
  view = next;
  if (view.id && view.id !== 'new' && !find(view.app, view.id)) view = { screen: 'list', app: view.app };
  if (LIVE && view.app && !isAgent(view.app) && !isOffice(view.app) && !DATA[view.app].length) view = HOME;
  if (view.app) root.dataset.app = view.app; else delete root.dataset.app;
  if (LIVE && !live.paired) root.innerHTML = pairScreen();
  else if (view.screen === 'home') root.innerHTML = home();
  else if (view.screen === 'list') root.innerHTML = head(NAMES[view.app], noteOf(view.app)) + main('list', isOffice(view.app) ? officeList(view.app) : lists[view.app]());
  else if (view.screen === 'pick') root.innerHTML = pickScreen(view.app);
  else if (view.screen === 'compose') root.innerHTML = compose(view);
  else {
    const item = find(view.app, view.id);
    const [title, body, actions] = isOffice(view.app) ? officeDetail(view.app, item) : details[view.app](item);
    root.innerHTML = head(title, noteOf(view.app)) + main('detail', body, true) + `<footer>${actions}</footer>`;
  }
  root.querySelector('main').scrollTop = scroll;
  // Details focus the text first, so a double pinch cannot approve or send by accident.
  const wanted = lastFocus[keyOf(view)];
  const target = [...root.querySelectorAll('[data-key]')].find(e => e.dataset.key === wanted)
    || root.querySelector('main[tabindex], textarea, input, [aria-pressed=true]') || root.querySelector('main button, main [tabindex]');
  target?.focus({ preventScroll: Boolean(keepScroll) });
}
const go = next => { history.pushState(next, ''); render(next); };
const back = () => { leaving = true; history.back(); };
addEventListener('popstate', e => { leaving = false; render(e.state ?? HOME); });

root.addEventListener('focusin', e => {
  if (e.target.dataset.key) lastFocus[keyOf(view)] = e.target.dataset.key;
});

let toastTimer;
function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('on'), 2200);
}

/* ---------- Actions (all simulated) ---------- */

function finishLater(task) {
  const run = task.run = (task.run || 0) + 1;
  setTimeout(() => {
    if (task.run !== run || task.status !== 'running') return;
    task.status = 'done';
    task.text = 'Finished (simulated). All tests passed.';
    toast(`Finished: ${task.title.slice(0, 40)}`);
    if (view.screen !== 'compose') render(view, true);   // never redraw while text is being written
  }, 8000);
}

async function sendLive(text) {
  const { app, id, key } = view;
  const task = id !== 'new' && find(app, id);
  leaving = true;   // blocks a second press while sending
  toast('Sending…');
  try {
    const res = await api(`${app}/send`, { key, text, project: task ? undefined : live.agents[app].project, taskId: task ? id : undefined });
    toast(`Sent to ${NAMES[app]}`);
    await refresh();   // so the new task is in the list before we go back to it
    lastFocus[`list/${app}/`] = `open${res.id}`;
    history.go((task && res.id !== id) || view.picked ? -2 : -1);
  } catch (e) { leaving = false; toast(`Not sent. ${e.message}`); }   // the text stays on screen
}
async function act(path, data, done) {
  if (leaving) return;
  leaving = true;
  try { await api(path, data); toast(done); } catch (e) { toast(e.message); }
  leaving = false;
  await refresh();
}

function send(text) {
  const { app, id } = view;
  const item = find(app, id);
  if (id === 'new') {
    const task = { id: `c${Date.now()}`, title: text, repo: 'web-portal', status: 'running', text: 'Working on this.' };
    DATA[app].unshift(task);
    lastFocus[`list/${app}/`] = `open${task.id}`;
    finishLater(task);
  } else if (app === 'teams') item.messages.push({ from: 'You', text });
  else if (app === 'outlook') item.reply = text;
  else if (app === 'jira') item.comments.push(text);
  else { item.status = 'running'; item.text = `Working on: ${text}`; finishLater(item); }
  toast('Sent (demo)');
}

function writeTo(id, picked) {
  const next = { screen: 'compose', app: view.app, id: id || view.id, key: crypto.randomUUID(), picked };
  delete lastFocus[keyOf(next)];
  go(next);
}
const actions = {
  app: app => go({ screen: 'list', app }),
  open: id => {
    const item = find(view.app, id);
    if (isOffice(view.app)) { delete live.office[view.app].messages[id]; loadOffice(view.app, id); }   // reading here does not mark it as read
    else if (view.app === 'teams') item.unread = 0;
    else if (view.app === 'outlook') item.unread = false;
    if (LIVE && isAgent(view.app) && !item.mine) loadMessage(view.app, id);
    delete lastFocus[`detail/${view.app}/${id}`];
    go({ screen: 'detail', app: view.app, id });
  },
  column: c => { jiraColumn = c; render(view); },
  compose: id => {
    if (id === 'new' && LIVE && live.agents[view.app].projects.length > 1) { delete lastFocus[`pick/${view.app}/`]; return go({ screen: 'pick', app: view.app }); }
    writeTo(id);
  },
  back,
  send: () => {
    const text = root.querySelector('textarea').value.trim();
    if (!text) return toast('Add some text first');
    if (LIVE && isAgent(view.app)) return sendLive(text);
    send(text);
    back();
  },
  project: id => {
    live.agents[view.app].project = id;
    writeTo('new', true);
  },
  answer: value => {
    const [decision, id] = value.split(' ');
    act(`${view.app}/decide`, { id, decision }, decision === 'accept' ? 'Approved' : 'Declined');
  },
  stop: taskId => act(`${view.app}/stop`, { taskId }, 'Stopped'),
  pair: async () => {
    const code = root.querySelector('input').value.replace(/\D/g, '');
    if (code.length !== 6) return toast('The code has 6 digits');
    try { await api('pair', { code }); toast('Paired'); await refresh(); } catch (e) { toast(e.message); }
  },
  quick: text => { send(text); render(view); root.querySelector('main').scrollTop = 1e6; },
  decide: status => {
    const task = find(view.app, view.id);
    task.status = status;
    task.text = status === 'running' ? 'Running the tests.' : 'You declined the command. The task has stopped.';
    if (status === 'running') finishLater(task);
    toast(status === 'running' ? 'Approved (demo)' : 'Declined (demo)');
    render(view);
  },
  move: status => {
    find('jira', view.id).status = jiraColumn = status;
    toast(`Moved to ${status} (demo)`);
    render(view);
  },
};
root.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b && !leaving) actions[b.dataset.act](b.dataset.value);
});

history.replaceState(history.state ?? HOME, '');
render(history.state);
