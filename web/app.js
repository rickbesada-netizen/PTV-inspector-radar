import * as c from './core.js';
import * as cloud from './cloud.js';
const $ = id => document.getElementById(id), native = window.InspectorPhone;
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k !== null && k !== undefined)); return n; };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: keep going in memory */ } };
let tt, reports = [], posts = [], drafts = [], mine = [], picking = false, past = [], told = load('told', {}), open = new Set();
const name = i => tt.stations[i], ix = n => { const i = tt.stations.indexOf(n); return i < 0 ? null : i; };

// Station numbers can change when the timetable is rebuilt, so names are what gets stored.
function store() {
  save('reports', reports.map(r => ({ ...r, station: name(r.station), toward: r.toward === null ? null : name(r.toward) })));
  save('lines', mine.map(k => tt.routes[k].name)); save('posts', posts); remember();
}
// Copies every sighting into the history, which is never cleared at midnight. Corrections made today carry over.
function remember() {
  const byId = new Map(past.map(e => [e.id, e]));
  for (const x of reports) { const e = c.historyEntry(tt, x); if (e) byId.set(e.id, e); else byId.delete(x.id); }
  past = [...byId.values()].sort((a, b) => a.at - b.at).slice(-5000); save('history', past); clearTimeout(soon); soon = setTimeout(sync, 20000); // leaves a moment to fix a mistake before it's shared
}
let soon = 0, syncing = false, cloudState = '', shared = new Map(), sent = load('sent', {});
const sharing = () => !cloud.isTest && load('sharing', true);
function phoneId() { let p = load('phone', null); if (!p) save('phone', p = crypto.randomUUID()); return p; }
async function sync() {
  if (!cloud.on() || !tt || syncing) return;
  syncing = true;
  try {
    const recent = c.wallNow() - 25 * 60 * c.MIN, here = new Map(past.map(e => [e.id, e]));
    for (const [id, x] of Object.entries(sent)) {
      const e = here.get(id);
      if (x.at < recent) { if (e) e.shared = x.sid; delete sent[id]; } // settled
      else if (x.sid && (!e || JSON.stringify(cloud.facts(e)) !== x.facts)) { await cloud.withdraw(phoneId(), x.sid); delete sent[id]; }
      else if (!e) delete sent[id];
    }
    if (sharing()) for (const e of past.filter(e => e.at > recent && !sent[e.id] && !e.shared)) {
      const f = cloud.facts(e);
      try { sent[e.id] = { sid: await cloud.report(phoneId(), f), at: e.at, facts: JSON.stringify(f) }; } catch (x) { if (!x.refused) throw x; sent[e.id] = { sid: null, at: e.at, facts: JSON.stringify(f) }; }
      save('sent', sent);
    }
    // Look back a little so a change saved at the same instant isn't missed.
    const last = [...shared.values()].reduce((m, x) => x.updated_at > m ? x.updated_at : m, '');
    for (const row of await cloud.changes(last && new Date(Date.parse(last) - 60000).toISOString())) shared.set(row.id, row);
    save('shared', [...shared.values()].slice(-12000)); cloudState = 'ok';
  } catch { cloudState = 'failed'; }
  save('sent', sent); save('history', past); syncing = false;
  if (!$('history').hidden && document.activeElement?.id !== 'h-text') drawHistory();
}
// The shared history, plus anything of yours that hasn't been shared. Your own keep the post's words, on this phone only.
function everything() {
  if (!cloud.on()) return past;
  const own = new Map(), out = [];
  for (const e of past) { const sid = sent[e.id]?.sid || e.shared; if (sid && shared.has(sid)) own.set(sid, e); else out.push(e); }
  for (const row of shared.values()) {
    if (row.removed || cloud.mistake(row) || !tt.stations.includes(row.station)) continue;
    const e = cloud.fromRow(row), i = ix(e.station), mineToo = own.get(row.id);
    e.lines = tt.routes.filter((t, k) => c.lineStops(tt, k).includes(i) || t.name === e.train?.line).map(t => t.name);
    if (mineToo) { e.text = mineToo.text; e.own = mineToo.id; }
    out.push(e);
  }
  return out;
}
function forget(id) { past = past.filter(e => e.id !== id); reports = reports.filter(x => x.id !== id); store(); render(); }
function add(r) {
  const key = `${r.station}|${r.toward}|${r.kind}|${Math.round(r.at / c.MIN)}`;
  if (!reports.some(x => x.key === key)) reports.push({ ...r, key, added: c.wallNow(), id: key + '|' + Math.random().toString(36).slice(2, 7) });
  store();
}
// The same post can arrive from a notification (often cut short) and again from Switchboard.
const plain = t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function known(text, at) {
  const a = plain(text);
  return posts.find(p => { const b = plain(p.text), n = Math.min(a.length, b.length); return a === b ? Math.abs(p.at - at) < 90 * c.MIN : n >= 20 && a.slice(0, n) === b.slice(0, n) && Math.abs(p.at - at) < 90 * c.MIN; });
}
function take(raw, ref, auto, group, rough) {
  const found = c.readMessages(raw, ref, tt.stations);
  // "3h ago" is too vague to pick a train, unless the post says a time.
  if (rough) found.forEach(r => { if (!r.timeSaid) { r.rough = true; if (r.kind === 'train') r.kind = 'station'; } });
  if (auto) found.filter(r => group || r.mentions || r.kind === 'clear').forEach(r => add({ ...r, auto: true })); else drafts = found;
  return found.length;
}
function pull() {
  if (!native || !tt) return;
  let q = []; try { q = JSON.parse(native.takeMessages()); } catch { return; }
  for (const m of q) {
    if (!m.shared) { m.text = c.tidy(m.text); if (!m.text) continue; }
    const ref = c.wallNow(new Date(m.time));
    if (!m.shared) {
      const old = known(m.text, ref);
      if (old && plain(m.text).length <= plain(old.text).length) continue;
      if (old) old.text = m.text; else posts.push({ text: m.text, at: ref, rough: m.rough });
      if (old && c.readMessages(old.text, ref, tt.stations).some(r => reports.some(x => x.station === r.station && Math.abs(x.at - r.at) < 90 * c.MIN))) continue;
    }
    if (m.shared) { $('msg').value = m.text; $('note').textContent = ''; if (!take(m.text, ref, false)) $('note').textContent = 'No station name found in that. Add it by hand instead.'; } else take(m.text, ref, true, m.group, m.rough);
  }
  if (q.length) { store(); render(); drawDrafts(); }
}
window.pullInspectorMessages = pull;

const LINE_LABEL = { Pakenham: 'Pakenham / East Pakenham', Sunbury: 'Sunbury / Watergardens' };
const lineName = k => LINE_LABEL[tt.routes[k].name] || tt.routes[k].name, colour = k => /^#[0-9a-f]{6}$/i.test(tt.routes[k].color) ? tt.routes[k].color : '#5b6470';
function stationSelect(value, blank) {
  const s = el('select', {}, el('option', { value: '', textContent: blank })), opt = i => el('option', { value: i, textContent: name(i) });
  const seen = new Set();
  // Your lines first, in the order the train stops.
  for (const k of mine) { const own = c.lineStops(tt, k).filter(i => !seen.has(i)); own.forEach(i => seen.add(i)); if (own.length) s.append(el('optgroup', { label: lineName(k) }, ...own.map(opt))); }
  const rest = tt.stations.map((_, i) => i).filter(i => !seen.has(i));
  s.append(mine.length ? el('optgroup', { label: 'Other stations' }, ...rest.map(opt)) : '', ...(mine.length ? [] : rest.map(opt)));
  s.value = value ?? ''; return s;
}
function drawLines() {
  const all = tt.routes.map((_, k) => k).filter(k => c.lineStops(tt, k).length > 2).sort((a, b) => tt.routes[a].name.localeCompare(tt.routes[b].name));
  const open = picking || !mine.length, chip = k => {
    const on = mine.includes(k), b = el('button', { className: on ? 'line on' : 'line', textContent: lineName(k), onclick: () => { if (!open) { picking = true; } else { mine = on ? mine.filter(x => x !== k) : [...mine, k]; picking = true; store(); tellPhone(); } render(); } });
    b.setAttribute('aria-pressed', on); b.style.setProperty('--c', colour(k)); return b;
  };
  $('lines').replaceChildren(...[
    open ? el('p', { className: 'hint', textContent: 'Tap every line you use. You’ll only be alerted about these.' }) : null,
    el('div', { className: 'chips' }, ...(open ? all : mine).map(chip)),
    el('div', { className: 'links' }, open ? (mine.length ? el('button', { textContent: 'Done', onclick: () => { picking = false; render(); } }) : '') : el('button', { textContent: 'Change lines', onclick: () => { picking = true; render(); } }))
  ].filter(Boolean));
}
// Lets the phone skip alerts for posts that are clearly about other lines.
function tellPhone() {
  if (!native?.setStations) return;
  const own = new Set(mine.flatMap(k => c.lineStops(tt, k)));
  native.setStations(JSON.stringify({ mine: mine.length ? [...own].map(name) : [], other: mine.length ? tt.stations.filter((_, i) => !own.has(i)) : [] }));
}
const svg = (tag, a = {}, text) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) n.setAttribute(k, a[k]); if (text) n.textContent = text; return n; };
function drawMap(now, seen) {
  const lines = mine.filter(k => c.lineStops(tt, k).length), at = tt.where;
  if (!at || !lines.length) { $('map').replaceChildren(); return; }
  const pts = [...new Set(lines.flatMap(k => c.lineStops(tt, k)))].filter(i => at[i]);
  const squash = Math.cos(37.85 * Math.PI / 180), X = i => at[i][1] * squash, Y = i => -at[i][0];
  const xs = pts.map(X), ys = pts.map(Y), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  const W = 360, pad = 26, k = Math.min((W - pad * 2) / w, 300 / h), H = h * k + pad * 2, px = i => pad + (X(i) - x0) * k + (W - pad * 2 - w * k) / 2, py = i => pad + (Y(i) - y0) * k;
  const m = svg('svg', { viewBox: `0 0 ${W} ${H.toFixed(0)}`, role: 'img', 'aria-label': `Map of ${lines.map(lineName).join(' and ')} with today’s sightings` });
  for (const l of lines) {
    const st = c.lineStops(tt, l).filter(i => at[i]);
    m.append(svg('polyline', { points: st.map(i => `${px(i).toFixed(1)},${py(i).toFixed(1)}`).join(' '), fill: 'none', stroke: colour(l), 'stroke-width': 5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    st.forEach(i => m.append(svg('circle', { cx: px(i), cy: py(i), r: 1.8, class: 'stop' })));
  }
  // One pin per station: red while active, hollow once it's over. Labels skip any that would collide.
  const pins = new Map(); [...seen].reverse().forEach(r => { if (pts.includes(r.where)) pins.set(r.where, r); });
  const boxes = [], label = (i, text, cls) => {
    const wide = text.length * 6.4, x = px(i), y = py(i);
    for (const [dx, dy, a] of [[11, 4, 'start'], [-11, 4, 'end'], [0, -13, 'middle'], [0, 22, 'middle']]) {
      const l = x + dx - (a === 'end' ? wide : a === 'middle' ? wide / 2 : 0), b = [l, y + dy - 11, l + wide, y + dy + 3];
      if (b[0] < 2 || b[2] > W - 2 || b[1] < 0 || b[3] > H || boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
      boxes.push(b); m.append(svg('text', { x: x + dx, y: y + dy, 'text-anchor': a, class: cls }, text)); return;
    }
  };
  const list = [...pins].reverse(); list.forEach(([i]) => boxes.push([px(i) - 9, py(i) - 9, px(i) + 9, py(i) + 9]));
  list.forEach(([i, r]) => m.append(svg('circle', { cx: px(i), cy: py(i), r: 8, class: r.live ? 'pin live' : 'pin' })));
  list.forEach(([i, r]) => label(i, `${name(i)} ${c.clock(r.when)}`, r.live ? 'tag live' : 'tag'));
  // Lines can share an end, e.g. Town Hall, so label each end once.
  new Set(lines.flatMap(l => { const st = c.lineStops(tt, l).filter(i => at[i]); return [st[0], st.at(-1)]; })).forEach(i => { if (!pins.has(i)) label(i, name(i), 'tag end'); });
  $('map').replaceChildren(m);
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
  box.append(el('h4', {}, el('i'), `${sure ? '' : 'Maybe '}${c.clock(run.at)} to ${name(end.s)}`), el('p', { className: 'quote', textContent: `${route.name} line${run.then !== null && run.then !== run.route ? `, then ${tt.routes[run.then].name}` : ''}. ${here}, by the timetable.` }));
  const next = pos.state === 'between' ? pos.i + 1 : pos.i, from = Math.min(run.i, next), key = r.id + run.id, all = open.has(key);
  let list = st.map((x, k) => ({ ...x, k })).slice(from);
  if (!all && list.length > 7) list = list.filter(x => x.k === run.i || (x.k >= next - 1 && x.k <= next + 3) || x.k === st.length - 1);
  box.append(el('ol', {}, ...list.flatMap((x, n) => [n && x.k - list[n - 1].k > 1 ? el('li', { className: 'skip', textContent: plural(x.k - list[n - 1].k - 1, 'more stop') }) : null, el('li', { className: [x.k < next ? 'gone' : '', x.k === next && pos.state !== 'done' ? 'now' : '', ''].join(' ') }, el('span', { textContent: name(x.s) + (x.k === next && pos.state === 'between' ? ' (next)' : '') }), el('span', { textContent: c.clock(x.at) }))]).filter(Boolean)));
  if (st.length - from > 7) box.append(el('div', { className: 'links' }, el('button', { textContent: all ? 'Show fewer stops' : 'Show every stop', onclick: () => { all ? open.delete(key) : open.add(key); render(); } })));
  return box;
}
function reportCard(r, now) {
  const runs = c.likely(tt, r), ago = Math.round((now - r.at) / c.MIN), when = ago < 0 ? `due ${c.clock(r.at)}` : ago < 1 ? 'just now' : `${c.clock(r.at)}, ${ago} min ago`;
  const title = r.kind === 'station' ? `At ${name(r.station)}` : r.toward !== null ? `${name(r.station)} to ${name(r.toward)}` : `Train at ${name(r.station)}`;
  const card = el('article', { className: 'card' }, el('h3', { textContent: title }), el('p', { textContent: `${when}${r.auto ? ', from the group' : ''}` }), r.text ? el('p', { className: 'quote', textContent: `“${r.text}”` }) : null);
  if (r.kind === 'station') { const on = c.linesAt(tt, r.station).map(lineName); if (on.length) card.append(el('p', { textContent: `${on.length > 1 ? 'Lines' : 'Line'}: ${on.join(', ')}` })); }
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
  } else links.append(el('button', { textContent: 'They got on a train', onclick: () => { r.kind = 'train'; r.at = c.wallNow(); r.edited = true; store(); render(); } }));
  links.append(el('button', { textContent: 'They’ve gone', onclick: () => { r.ended = true; store(); render(); } }), el('button', { textContent: 'Not right, delete', onclick: () => forget(r.id) }));
  card.append(links); return card;
}
function headline(a, now) {
  const r = a.report, line = a.lines.map(lineName).join(', '), run = a.runs[0];
  if (!run) return [`Inspectors at ${name(r.station)}`, `Reported ${c.clock(r.at)}. ${line} line`];
  const pos = c.position(run, now), next = run.stops[pos.state === 'between' ? pos.i + 1 : pos.i];
  if (a.runs.length > 1) return [`Inspectors on a train from ${name(r.station)}`, `Direction not known. Reported ${c.clock(r.at)}. ${line} line`];
  return [`Inspectors on the ${c.clock(run.at)} from ${name(r.station)}`, `To ${name(run.stops.at(-1).s)}, next stop ${name(next.s)} ${c.clock(next.at)}. ${line} line`];
}
function notify(a, now) {
  // Posts picked up from Facebook have already raised an alert on the phone.
  if (told[a.key] || a.report.auto || a.report.added < now - 5 * c.MIN) return;
  const [title, body] = headline(a, now); let sent = false;
  try {
    if (native) { native.notify(title, body); sent = true; }
    else if ('Notification' in window && Notification.permission === 'granted') { navigator.serviceWorker?.ready.then(s => s.showNotification(title, { body, icon: 'icon.svg' })); sent = true; }
  } catch { /* shown on screen regardless */ }
  if (sent) { told[a.key] = Date.now(); save('told', told); }
}
function render() {
  if (!tt) return;
  const now = c.wallNow(), day = c.today(now), before = reports.length + posts.length;
  // Everything resets at midnight.
  reports = reports.filter(r => (r.added ?? r.at) >= day); posts = posts.filter(p => p.at >= day);
  if (reports.length + posts.length !== before) store();
  const shown = reports.filter(r => r.kind !== 'clear').sort((a, b) => b.at - a.at), live = shown.filter(r => c.isActive(tt, r, reports, now)), alerts = c.alertsFor(tt, reports, mine, now), top = alerts[0];
  const old = shown.filter(r => !live.includes(r)), near = live.filter(r => alerts.some(a => a.report === r)), far = live.filter(r => !near.includes(r));
  $('clock').textContent = c.clock(now); $('status').className = top ? 'alert' : '';
  const [h, sub] = top ? headline(top, now) : !mine.length ? ['Choose your lines to get alerts', 'Tap them below.'] : ['Nothing reported on your lines', live.length ? `${live.length} active on other lines` : 'That only means nobody has posted a sighting.'];
  $('headline').textContent = h; $('sub').textContent = sub;
  $('coming').replaceChildren(...alerts.slice(1, 4).map(a => el('div', {}, el('span', { textContent: headline(a, now)[0] }))));
  drawLines(); $('today').hidden = !mine.length && !shown.length; $('postbox').hidden = !native && !posts.length;
  drawMap(now, shown.map(r => {
    const on = live.includes(r), run = on && c.likely(tt, r).length === 1 ? c.likely(tt, r)[0] : null, pos = run && c.position(run, now);
    return { live: on, where: run && pos.state !== 'before' ? run.stops[pos.i].s : r.station, when: run && pos.state !== 'before' ? run.stops[pos.i].at : r.at };
  }));
  if (!document.activeElement?.closest?.('#active select')) $('active').replaceChildren(...[...near, ...far].map(r => reportCard(r, now)));
  $('earlier').replaceChildren(...(old.length ? [el('h3', { textContent: 'Earlier today' }), el('ul', { className: 'log' }, ...old.map(r => row(r.at, r.toward !== null ? `${name(r.station)} to ${name(r.toward)}` : name(r.station), c.linesHit(tt, r, mine).length > 0, r.rough)))] : shown.length ? [] : [el('p', { className: 'empty', textContent: 'No sightings yet today. They stay here until midnight, then in History.' })]));
  $('posts').replaceChildren(posts.length ? el('ul', { className: 'log' }, ...[...posts].sort((a, b) => b.at - a.at).map(p => { const v = c.otherVehicle(p.text); return row(p.at, v ? `${v}: ${p.text}` : p.text, false, p.rough); })) : el('p', { className: 'empty', textContent: 'Nothing received yet today. Posts appear here as Facebook notifies this phone, or when you tap 📍 on the group in Switchboard. They clear at midnight, but sightings are kept in History.' }));
  $('foot').textContent = `${tt.built === 'sample' ? 'Sample timetable, not real trains.' : `Timetable from ${tt.built}.`} ${c.covers(tt, now) ? '' : 'It has run out, so trains can’t be matched until it updates. '}Positions follow the timetable, not live delays. Source: Department of Transport and Planning, Victoria, CC BY 4.0. Not affiliated with PTV, Metro or Myki.`;
  alerts.forEach(a => notify(a, now)); phone(); if (!$('history').hidden && !$('history').contains(document.activeElement)) drawHistory();
}
const about = at => `~${c.clock(at).replace(/:\d\d/, '')}`;
const row = (at, text, strong, rough) => el('li', { className: strong ? 'near' : '' }, el('time', { textContent: rough ? about(at) : c.clock(at) }), el('span', { textContent: text }));
function phone() {
  const box = $('phone');
  if (native) {
    const on = native.listening(), any = native.lastFacebook?.() || 0, grp = native.lastGroup?.() || 0, sig = [on, any, grp].join();
    if (box.dataset.s === sig || box.contains(document.activeElement)) return; box.dataset.s = sig;
    const ago = t => { const w = c.wallNow(new Date(t)); return `${c.clock(w)}${w < c.today(c.wallNow()) ? ' on an earlier day' : ' today'}`; };
    const g = el('input', { value: native.groupName(), placeholder: 'Type the group’s name', onchange: () => { native.setGroupName(g.value); box.dataset.s = ''; } });
    box.replaceChildren(...[el('p', { textContent: !on ? 'Not connected. Let the app read notifications and it will pick up posts by itself.' : any ? 'Connected.' : 'Listening, but no Facebook notification has arrived yet.' }),
      on && native.lastFacebook ? el('ul', { className: 'log' }, el('li', {}, el('span', { textContent: 'Last Facebook notification' }), el('span', { textContent: any ? ago(any) : 'none yet' })), el('li', {}, el('span', { textContent: native.groupName() ? 'Last post from your group' : 'Last inspector post' }), el('span', { textContent: grp ? ago(grp) : 'none yet' }))) : null,
      on && !native.groupName() ? el('p', { className: 'hint', textContent: 'Type your group’s name below so every post in it is picked up.' }) : null,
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
const pickedOnly = { day: null, hour: null, station: null }, DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], hourName = h => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
let showing = 50;
// Bars double as filters: tap one to see just those sightings.
function bars(title, items, key, wide) {
  const top = Math.max(1, ...items.map(x => x.n)), box = el('div', { className: wide ? 'bars wide' : 'bars' });
  for (const x of items) {
    const on = pickedOnly[key] === x.v, b = el('button', { className: on ? 'on' : '', title: `${x.full || x.label}: ${plural(x.n, 'sighting')}`, onclick: () => { pickedOnly[key] = on ? null : x.v; showing = 50; drawHistory(); } },
      el('span', { className: 'n', textContent: x.n && (items.length < 10 || x.n === top) ? x.n : '' }), el('i'), el('span', { className: 'l', textContent: x.label }));
    b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', `${x.full || x.label}, ${plural(x.n, 'sighting')}`); b.style.setProperty('--v', x.n / top); if (!x.n) b.disabled = !on; box.append(b);
  }
  return [el('h3', { textContent: title }), box];
}
function drawHistory() {
  const sel = $('h-line');
  if (!sel.options.length) {
    const all = tt.routes.map((_, k) => k).filter(k => c.lineStops(tt, k).length > 2).sort((a, b) => lineName(a).localeCompare(lineName(b)));
    sel.append(el('option', { value: 'mine', textContent: 'My lines' }), el('option', { value: '', textContent: 'All lines' }), ...all.map(k => el('option', { value: tt.routes[k].name, textContent: lineName(k) })));
    sel.value = mine.length ? 'mine' : '';
  }
  const every = everything(), now = c.wallNow(), days = +$('h-period').value, base = { lines: sel.value === 'mine' ? mine.map(k => tt.routes[k].name) : sel.value ? [sel.value] : [], where: $('h-where').value, text: $('h-text').value, since: days ? c.today(now) - (days - 1) * c.DAY : 0 };
  const list = c.searchHistory(every, { ...base, ...pickedOnly });
  // Each chart ignores its own pick, so the other bars stay available to tap.
  const p = c.patterns(list), only = k => c.patterns(c.searchHistory(every, { ...base, ...pickedOnly, [k]: null }));
  $('h-picked').replaceChildren(...[['day', d => DAYS[d]], ['hour', hourName], ['station', x => x]].filter(([k]) => pickedOnly[k] !== null).map(([k, f]) => el('button', { textContent: `${f(pickedOnly[k])} ×`, onclick: () => { pickedOnly[k] = null; drawHistory(); } })));
  const box = $('h-patterns'); box.hidden = !p.total;
  if (p.total) {
    const byDay = only('day').days, byHour = only('hour').hours, used = byHour.map((n, h) => n ? h : -1).filter(h => h >= 0), a = Math.min(6, ...used), z = Math.max(21, ...used);
    box.replaceChildren(el('h2', { textContent: 'Patterns' }), el('p', { className: 'hint', textContent: `${p.total < 20 ? `Only ${plural(p.total, 'sighting')} so far, too few to trust a pattern yet. ` : ''}Counts what people reported, so busy times show up more. Tap a bar to filter.` }),
      ...bars('Day of the week', byDay.map((n, v) => ({ n, v, label: DAYS[v] })), 'day'),
      ...bars('Time of day', byHour.map((n, v) => ({ n, v, label: v % 3 ? '' : hourName(v).replace(' ', ''), full: hourName(v) })).slice(a, z + 1), 'hour'),
      ...bars('Most reported stations', only('station').stations.map(([v, n]) => ({ n, v, label: v })), 'station', true));
  }
  $('h-count').textContent = every.length ? plural(list.length, 'report') : 'Nothing saved yet';
  const rows = []; let day = null;
  for (const e of list.slice(0, showing)) {
    const d = c.today(e.at);
    if (d !== day) { day = d; rows.push(el('h3', { textContent: new Date(d).toLocaleDateString('en-AU', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) })); }
    const what = e.train ? `On the ${c.clock(e.train.leaves)} from ${e.station} to ${e.train.to}` : e.onTrain ? `On a train at ${e.station}${e.toward ? ` to ${e.toward}` : ', direction not known'}` : `At ${e.station}`;
    rows.push(el('details', { className: 'past' }, el('summary', {}, el('time', { textContent: e.rough ? about(e.at) : c.clock(e.at) }), el('span', { textContent: what })),
      e.text ? el('p', { className: 'quote', textContent: `“${e.text}”` }) : '', el('p', { className: 'quote', textContent: `Lines: ${e.lines.join(', ') || 'not known'}${e.train ? '. Train is the likeliest match from the timetable' : ''}.` }),
      e.reporters ? el('p', { className: 'quote', textContent: `Reported by ${e.reporters} ${e.reporters === 1 ? 'phone' : 'phones'}${e.own ? ', including yours' : ''}.` }) : '',
      e.own || !e.reporters ? el('div', { className: 'links' }, el('button', { textContent: e.reporters ? 'Take back my report' : 'Delete', onclick: () => { forget(e.own || e.id); drawHistory(); sync(); } })) : ''));
  }
  if (!rows.length) rows.push(el('p', { className: 'empty', textContent: every.length ? 'No sightings match those choices.' : cloud.on() ? cloudState === 'failed' ? 'Couldn’t reach the shared history. It will try again by itself.' : 'No sightings yet. Every one that anyone’s app picks up will appear here.' : 'Every sighting is saved here from now on, with its time, station and line. It stays on this phone.' }));
  if (list.length > showing) rows.push(el('div', { className: 'links' }, el('button', { textContent: 'Show more', onclick: () => { showing += 100; drawHistory(); } })));
  if (list.length) rows.push(el('div', { className: 'links' }, el('button', { textContent: 'Copy for a spreadsheet', onclick: async e => {
    const cell = v => { const t = String(v ?? '').replace(/[\t\n\r]+/g, ' '); return /^[=+\-@]/.test(t) ? `'${t}` : t; }, table = [['Date', 'Day', 'Time', 'Station', 'On a train', 'Train', 'Lines', 'Post'], ...list.map(x => [new Date(x.at).toISOString().slice(0, 10), DAYS[c.weekday(x.at)], new Date(x.at).toISOString().slice(11, 16), x.station, x.onTrain ? 'Yes' : 'No', x.train ? `${c.clock(x.train.leaves)} to ${x.train.to}` : '', x.lines.join(', '), x.text])];
    try { await navigator.clipboard.writeText(table.map(q => q.map(cell).join('\t')).join('\n')); e.target.textContent = 'Copied. Paste into a spreadsheet'; } catch { e.target.textContent = 'Couldn’t copy'; }
  } })));
  if (cloud.on()) rows.push(el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: sharing(), onchange: e => { save('sharing', e.target.checked); if (e.target.checked) sync(); } }), 'Share the sightings I pick up'),
    el('p', { className: 'hint', textContent: `Everyone with the app sees this history. Only the station, time, direction and train are shared, never the post or anyone’s name.${cloudState === 'failed' && every.length ? ' Couldn’t update just now; it will try again.' : ''}` }));
  $('h-list').replaceChildren(...rows);
}
function view(which) {
  const h = which === 'history'; $('history').hidden = !h; $('now').hidden = h; $('tab-now').setAttribute('aria-pressed', !h); $('tab-history').setAttribute('aria-pressed', h); scrollTo(0, 0);
  if (h && tt) { drawHistory(); sync(); }
}
$('tab-now').onclick = () => view('now'); $('tab-history').onclick = () => view('history');
['h-line', 'h-period', 'h-where'].forEach(i => { $(i).onchange = () => { showing = 50; drawHistory(); }; }); $('h-text').oninput = () => { showing = 50; drawHistory(); };
let updateState = '';
window.showUpdateState = s => { updateState = s; updates(); };
function updates() {
  if (!native?.version) return;
  $('updates').hidden = false;
  const v = native.newVersion(), ok = native.updatesAllowed(), busy = updateState === 'busy', b = (textContent, onclick) => el('button', { className: 'main', textContent, onclick });
  const go = () => { updateState = 'busy'; updates(); native.update(); }, failed = updateState === 'failed' ? 'The update didn’t install. Check your connection and try again.' : '';
  // At the top of the app, as soon as there's something to install.
  $('newver').hidden = !v;
  if (v) $('newver').replaceChildren(el('div', {}, el('strong', { textContent: 'Update available' }), el('span', { textContent: failed || (busy ? 'Downloading. The app will close and update itself.' : ok ? `Version ${v} is ready. You have ${native.version()}.` : 'First, allow this app to install its own updates.') })),
    busy ? '' : ok ? b(failed ? 'Try again' : 'Update now', go) : b('Allow', () => native.allowUpdates()));
  $('upd').replaceChildren(...[
    el('p', { textContent: v ? `Version ${v} is ready. You have version ${native.version()}.` : updateState === 'checking' ? 'Checking…' : updateState === 'offline' ? 'Couldn’t check for updates. Check your connection and try again.' : `You have the latest version (${native.version()}).` }),
    ok ? el('p', { className: 'hint', textContent: 'It checks each time you open it and twice a day. After the first update, Android 12 and newer can install them while the app is closed.' }) : el('p', { className: 'hint', textContent: 'Allow this app to install its own updates. Android will still ask you the first time.' }),
    ok ? null : b('Allow updates', () => native.allowUpdates()),
    !v && native.checkForUpdate ? el('button', { textContent: 'Check for updates', disabled: updateState === 'checking', onclick: () => { updateState = 'checking'; updates(); native.checkForUpdate(); } }) : null
  ].filter(Boolean));
}
$('read').onclick = () => { const n = take($('msg').value, c.wallNow(), false); $('note').textContent = n ? '' : 'No station name found in that. Add it by hand instead.'; drawDrafts(); };
$('manual').onclick = () => { drafts = [{ kind: 'station', station: null, toward: null, way: null, at: c.wallNow(), text: '' }]; $('note').textContent = ''; drawDrafts(); };
const opened = Date.now();
// When the message reader improves, today's sightings from the group are read again. Ones you corrected are left alone.
const READER = 2;
function reread() {
  if (load('reader', 1) === READER) return;
  posts.forEach(p => { p.text = c.tidy(p.text); });
  const drop = new Set();
  for (const x of reports) {
    if (!x.auto || x.edited || x.pick || !x.text) continue;
    const text = c.tidy(x.text), n = c.readMessages(text, x.at, tt.stations)[0];
    if (!n) { drop.add(x.id); continue; }
    if (x.rough && !n.timeSaid && n.kind === 'train') n.kind = 'station';
    Object.assign(x, { text, kind: n.kind, station: n.station, toward: n.toward, way: n.way, line: n.line });
  }
  reports = reports.filter(x => !drop.has(x.id)); past = past.filter(e => !drop.has(e.id)); save('reader', READER); store();
}
async function start() {
  updates();
  try { const res = await fetch('timetable.json'); if (!res.ok) throw 0; tt = await res.json(); }
  catch { $('headline').textContent = 'Couldn’t load train times'; $('sub').textContent = 'Check your connection, then reopen the app.'; return; }
  const cut = c.wallNow() - 2 * c.DAY;
  reports = load('reports', []).map(r => ({ ...r, station: ix(r.station), toward: r.toward === null ? null : ix(r.toward) })).filter(r => r.station !== null && r.at > cut);
  posts = load('posts', []); past = load('history', []); shared = new Map(load('shared', []).map(x => [x.id, x]));
  mine = load('lines', []).map(n => tt.routes.findIndex(r => r.name === n)).filter(k => k >= 0); tellPhone();
  reread();
  for (const k in told) if (told[k] < Date.now() - c.DAY) delete told[k];
  render(); pull(); drawDrafts(); remember(); if (!$('history').hidden) drawHistory(); sync(); setInterval(() => { if (!document.hidden) sync(); }, 5 * 60000);
  navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear the history
  setInterval(render, 15000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (Date.now() - opened > 30 * 60000 && !drafts.length && !$('msg').value) { location.reload(); return; } pull(); render(); updates(); sync(); });
}
start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
