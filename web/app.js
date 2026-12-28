import * as c from './core.js';
const $ = id => document.getElementById(id), native = window.InspectorPhone;
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k !== null && k !== undefined)); return n; };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: keep going in memory */ } };
let tt, reports = [], drafts = [], mine = [], told = load('told', {}), open = new Set();
const name = i => tt.stations[i], ix = n => { const i = tt.stations.indexOf(n); return i < 0 ? null : i; };

// Station numbers can change when the timetable is rebuilt, so names are what gets stored.
function store() {
  save('reports', reports.map(r => ({ ...r, station: name(r.station), toward: r.toward === null ? null : name(r.toward) })));
  save('mine', mine.map(name));
}
function add(r) {
  const key = `${r.station}|${r.toward}|${r.kind}|${Math.round(r.at / c.MIN)}`;
  if (!reports.some(x => x.key === key)) reports.push({ ...r, key, id: key + '|' + Math.random().toString(36).slice(2, 7) });
  store();
}
function take(raw, ref, auto, group) {
  const found = c.readMessages(raw, ref, tt.stations);
  if (auto) found.filter(r => group || r.mentions || r.kind === 'clear').forEach(r => add({ ...r, auto: true })); else drafts = found;
  return found.length;
}
function pull() {
  if (!native || !tt) return;
  let q = []; try { q = JSON.parse(native.takeMessages()); } catch { return; }
  for (const m of q) {
    const ref = c.wallNow(new Date(m.time));
    if (m.shared) { $('msg').value = m.text; $('note').textContent = ''; if (!take(m.text, ref, false)) $('note').textContent = 'No station name found in that. Add it by hand instead.'; } else take(m.text, ref, true, m.group);
  }
  if (q.length) { render(); drawDrafts(); }
}
window.pullInspectorMessages = pull;

function stationSelect(value, blank) {
  const s = el('select');
  if (blank) s.append(el('option', { value: '', textContent: blank }));
  tt.stations.forEach((n, i) => s.append(el('option', { value: i, textContent: n })));
  s.value = value ?? ''; return s;
}
function draftCard(d) {
  const st = stationSelect(d.station, 'Choose a station'), to = stationSelect(d.toward, 'Not sure');
  const time = el('input', { type: 'time', value: new Date(d.at).toISOString().slice(11, 16) });
  const what = el('select'); [['station', 'At the station'], ['train', 'On or catching a train'], ['clear', 'All clear, they left']].forEach(([v, t]) => what.append(el('option', { value: v, textContent: t }))); what.value = d.kind;
  const way = el('select'); [['', 'Not sure'], ['in', 'Towards the city'], ['out', 'Away from the city']].forEach(([v, t]) => way.append(el('option', { value: v, textContent: t }))); way.value = d.way || '';
  const f = (t, n, wide) => el('label', { className: wide ? 'wide' : '', textContent: t }, n);
  const trainOnly = [f('Direction', way), f('Heading to', to)];
  const show = () => trainOnly.forEach(x => { x.hidden = what.value !== 'train'; }); what.onchange = show; show();
  const err = el('p', { className: 'hint' });
  return el('div', { className: 'card' }, d.text ? el('p', { className: 'quote', textContent: `“${d.text}”` }) : null,
    d.guessed ? el('p', { className: 'hint', textContent: `Spelling was close to ${name(d.station)}. Check that’s right.` }) : null,
    el('div', { className: 'fields' }, f('What’s happening', what, true), f('Station', st), f('Time', time), ...trainOnly), err,
    el('div', { className: 'row' },
      el('button', { className: 'main', textContent: 'Track it', onclick: () => {
        if (st.value === '') { err.textContent = 'Choose a station first.'; return; }
        let at = d.at;
        if (time.value && time.value !== new Date(d.at).toISOString().slice(11, 16)) at = c.findTime(time.value.replace(/^(\d\d):(\d\d)$/, (_, h, m) => `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}`), c.wallNow()).at;
        const train = what.value === 'train';
        add({ ...d, kind: what.value, station: +st.value, toward: train && to.value !== '' ? +to.value : null, way: train ? way.value || null : null, at });
        drafts = drafts.filter(x => x !== d); if (!drafts.length) $('msg').value = ''; $('note').textContent = ''; render(); drawDrafts();
      } }),
      el('button', { textContent: 'Discard', onclick: () => { drafts = drafts.filter(x => x !== d); drawDrafts(); } })));
}
const drawDrafts = () => $('drafts').replaceChildren(...drafts.map(draftCard));

function runView(r, run, now, sure) {
  const pos = c.position(run, now), end = run.stops.at(-1), route = tt.routes[run.route];
  const box = el('div', { className: 'run' }); if (/^#[0-9a-f]{6}$/i.test(route.color)) box.style.setProperty('--c', route.color);
  const st = run.stops, here = pos.state === 'between' ? `Between ${name(st[pos.i].s)} and ${name(st[pos.i + 1].s)}` : pos.state === 'at' ? `At ${name(st[pos.i].s)}` : pos.state === 'done' ? `Finished at ${name(end.s)}` : `Not started yet`;
  box.append(el('h4', {}, el('i'), `${sure ? '' : 'Maybe '}${c.clock(run.at)} to ${name(end.s)}`), el('p', { className: 'quote', textContent: `${route.name} line. ${here}, by the timetable.` }));
  const next = pos.state === 'between' ? pos.i + 1 : pos.i, from = Math.min(run.i, next), key = r.id + run.id, all = open.has(key);
  let list = st.map((x, k) => ({ ...x, k })).slice(from);
  if (!all && list.length > 7) list = list.filter(x => x.k === run.i || (x.k >= next - 1 && x.k <= next + 3) || x.k === st.length - 1 || mine.includes(x.s));
  box.append(el('ol', {}, ...list.map(x => el('li', { className: [x.k < next ? 'gone' : '', x.k === next && pos.state !== 'done' ? 'now' : '', mine.includes(x.s) ? 'mine' : ''].join(' ') }, el('span', { textContent: name(x.s) + (x.k === next && pos.state === 'between' ? ' (next)' : '') }), el('span', { textContent: c.clock(x.at) })))));
  if (st.length - from > 7) box.append(el('div', { className: 'links' }, el('button', { textContent: all ? 'Show fewer stops' : 'Show every stop', onclick: () => { all ? open.delete(key) : open.add(key); render(); } })));
  return box;
}
function reportCard(r, now) {
  const runs = c.likely(tt, r), ago = Math.round((now - r.at) / c.MIN), when = ago < 0 ? `due ${c.clock(r.at)}` : ago < 1 ? 'just now' : `${c.clock(r.at)}, ${ago} min ago`;
  const title = r.kind === 'station' ? `At ${name(r.station)}` : r.toward !== null ? `${name(r.station)} to ${name(r.toward)}` : `Train at ${name(r.station)}`;
  const card = el('article', { className: 'card' }, el('h3', { textContent: title }), el('p', { textContent: `${when}${r.auto ? ', from a Facebook notification' : ''}` }), r.text ? el('p', { className: 'quote', textContent: `“${r.text}”` }) : null);
  if (r.kind === 'train' && !runs.length) card.append(el('p', { textContent: 'No matching train in the timetable around that time.' }));
  if (runs.length > 1) card.append(el('p', { textContent: 'The message didn’t say which way, so both trains are shown.' }));
  runs.forEach(x => card.append(runView(r, x, now, runs.length === 1)));
  const links = el('div', { className: 'links' });
  if (r.kind === 'train') {
    const others = c.matchTrains(tt, r);
    if (others.length > 1 || r.pick) {
      const s = el('select', { ariaLabel: 'Choose the right train' }, el('option', { value: '', textContent: 'Best guess' }), ...others.map((x, k) => el('option', { value: k, textContent: `${c.clock(x.at)} to ${name(x.stops.at(-1).s)}`, selected: r.pick?.id === x.id && r.pick?.base === x.base })));
      s.onchange = () => { const x = others[s.value]; r.pick = s.value === '' ? null : { id: x.id, base: x.base }; store(); render(); };
      links.append(s);
    }
  } else links.append(el('button', { textContent: 'They got on a train', onclick: () => { r.kind = 'train'; r.at = c.wallNow(); store(); render(); } }));
  links.append(el('button', { textContent: 'They’ve gone', onclick: () => { reports = reports.filter(x => x !== r); store(); render(); } }));
  card.append(links); return card;
}
function notify(a, now) {
  if (told[a.key]) return;
  const mins = Math.max(0, Math.round((a.at - now) / c.MIN));
  const title = a.type === 'here' ? `Inspectors at ${name(a.station)}` : `Inspectors ${a.sure ? '' : 'may be '}coming to ${name(a.station)}`;
  const body = a.type === 'here' ? `Reported ${c.clock(a.at)}` : `${c.clock(a.at)} (${mins} min), train to ${name(a.run.stops.at(-1).s)}`;
  let sent = false;
  try {
    if (native) { native.notify(title, body); sent = true; }
    else if ('Notification' in window && Notification.permission === 'granted') { navigator.serviceWorker?.ready.then(s => s.showNotification(title, { body, icon: 'icon.svg' })); sent = true; }
  } catch { /* shown on screen regardless */ }
  if (sent) { told[a.key] = Date.now(); save('told', told); }
}
function render() {
  if (!tt) return;
  const now = c.wallNow(), live = reports.filter(r => c.isActive(tt, r, reports, now)).sort((a, b) => b.at - a.at), alerts = c.alertsFor(tt, reports, mine, now), top = alerts[0];
  $('clock').textContent = c.clock(now);
  $('status').className = top ? 'alert' : '';
  $('headline').textContent = top ? top.type === 'here' ? `Inspectors at ${name(top.station)}` : `${top.sure ? 'Inspectors' : 'Possible inspectors'} due at ${name(top.station)} ${c.clock(top.at)}` : !mine.length ? 'Add your stations to get alerts' : live.length ? 'Nothing heading to your stations' : 'No active reports';
  $('sub').textContent = top ? top.type === 'here' ? `Reported ${c.clock(top.at)}` : `On the train to ${name(top.run.stops.at(-1).s)}` : live.length ? `${live.length} active ${live.length === 1 ? 'report' : 'reports'} elsewhere` : mine.length ? 'That only means nobody has reported any here.' : 'Choose them under Your stations.';
  $('coming').replaceChildren(...alerts.slice(1, 4).map(a => el('div', {}, el('span', { textContent: name(a.station) }), el('span', { textContent: a.type === 'here' ? 'there now' : c.clock(a.at) }))));
  if (!document.activeElement?.closest?.('#active select')) $('active').replaceChildren(...(live.length ? live.map(r => reportCard(r, now)) : [el('p', { className: 'empty', textContent: 'Paste a message above and its train shows up here.' })]));
  $('mine').className = 'chips';
  $('mine').replaceChildren(...mine.map(i => el('button', { textContent: `${name(i)} ×`, ariaLabel: `Remove ${name(i)}`, onclick: () => { mine = mine.filter(x => x !== i); store(); render(); } })));
  $('foot').textContent = `${tt.built === 'sample' ? 'Sample timetable, not real trains.' : `Timetable from ${tt.built}.`} ${c.covers(tt, now) ? '' : 'It has run out, so trains can’t be matched until it updates. '}Positions follow the timetable, not live delays. Source: Department of Transport and Planning, Victoria, CC BY 4.0. Not affiliated with PTV, Metro or Myki.`;
  alerts.forEach(a => notify(a, now)); phone();
}
function phone() {
  const box = $('phone');
  if (native) {
    const on = native.listening();
    if (box.dataset.s === String(on)) return; box.dataset.s = on;
    const g = el('input', { value: native.groupName(), placeholder: 'Type the group’s name', onchange: () => native.setGroupName(g.value) });
    box.replaceChildren(...[el('p', { textContent: on ? 'Listening for inspector posts in your Facebook and Messenger notifications.' : 'Let the app read notifications and it will pick up inspector posts by itself.' }),
      el('p', { className: 'hint', textContent: 'With a group name, it picks up every post from that group. Without one, it picks up any Facebook post that mentions inspectors. Everything stays on this phone.' }),
      el('label', { textContent: 'Your Facebook group’s name' }, g),
      native.hidesFacebook ? el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: native.hidesFacebook(), onchange: e => native.setHidesFacebook(e.target.checked) }), 'Clear Facebook’s own notifications from this group') : null, el('div', { className: 'row' }, el('button', { className: on ? '' : 'main', textContent: on ? 'Notification access settings' : 'Turn on listening', onclick: () => native.openSettings() }))].filter(Boolean));
  } else {
    const p = 'Notification' in window ? Notification.permission : 'none';
    if (box.dataset.s === p) return; box.dataset.s = p;
    box.replaceChildren(el('p', { textContent: p === 'granted' ? 'Alerts are on while this page is open.' : p === 'denied' ? 'Notifications are blocked in your browser settings.' : p === 'none' ? 'This browser can’t show notifications.' : 'Turn on alerts for while this page is open.' }),
      p === 'default' ? el('button', { className: 'main', textContent: 'Turn on alerts', onclick: () => Notification.requestPermission().then(render) }) : '',
      el('p', { className: 'hint', textContent: 'The Android app can also pick up posts from your Facebook notifications by itself.' }));
  }
}
let updateState = '';
window.showUpdateState = s => { updateState = s; updates(); };
function updates() {
  if (!native?.version) return;
  $('updates').hidden = false;
  const v = native.newVersion(), ok = native.updatesAllowed(), b = (textContent, onclick) => el('button', { className: 'main', textContent, onclick });
  $('upd').replaceChildren(...[
    el('p', { textContent: v ? `Version ${v} is ready. You have version ${native.version()}.` : `You have the latest version (${native.version()}).` }),
    updateState === 'failed' ? el('p', { className: 'hint', textContent: 'The update didn’t install. Check your connection and try again.' }) : null,
    !ok ? el('p', { className: 'hint', textContent: 'Allow this app to install its own updates. Android will still ask you the first time.' }) : null,
    !ok ? b('Allow updates', () => native.allowUpdates()) : v ? (updateState === 'busy' ? el('p', { className: 'hint', textContent: 'Updating…' }) : b('Update now', () => { updateState = 'busy'; updates(); native.update(); })) : null
  ].filter(Boolean));
}
$('read').onclick = () => { const n = take($('msg').value, c.wallNow(), false); $('note').textContent = n ? '' : 'No station name found in that. Add it by hand instead.'; drawDrafts(); };
$('manual').onclick = () => { drafts = [{ kind: 'station', station: null, toward: null, way: null, at: c.wallNow(), text: '' }]; $('note').textContent = ''; drawDrafts(); };
const opened = Date.now();
async function start() {
  updates();
  try { const res = await fetch('timetable.json'); if (!res.ok) throw 0; tt = await res.json(); }
  catch { $('headline').textContent = 'Couldn’t load train times'; $('sub').textContent = 'Check your connection, then reopen the app.'; return; }
  const cut = c.wallNow() - c.DAY;
  reports = load('reports', []).map(r => ({ ...r, station: ix(r.station), toward: r.toward === null ? null : ix(r.toward) })).filter(r => r.station !== null && r.at > cut);
  mine = load('mine', []).map(ix).filter(i => i !== null);
  for (const k in told) if (told[k] < Date.now() - c.DAY) delete told[k];
  const s = $('addmine'); s.append(...stationSelect(null, 'Add a station…').children); s.value = '';
  s.onchange = () => { if (s.value !== '' && !mine.includes(+s.value)) mine.push(+s.value); s.value = ''; store(); render(); };
  render(); pull(); drawDrafts();
  setInterval(render, 15000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (Date.now() - opened > 6 * 3600000 && !drafts.length && !$('msg').value) { location.reload(); return; } pull(); render(); updates(); });
}
start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
