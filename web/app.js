import * as c from './core.js';
import * as cloud from './cloud.js';
import * as tram from './tram.js';
const $ = id => document.getElementById(id), native = window.InspectorPhone;
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k !== null && k !== undefined)); return n; };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: keep going in memory */ } };
let mode = 'train', trams = [], rides = [], myTrams = [];
let tt, reports = [], posts = [], drafts = [], mine = [], picking = false, past = [], told = load('told', {}), open = new Set();
const name = i => tt.stations[i], ix = n => { const i = tt.stations.indexOf(n); return i < 0 ? null : i; };

// Station numbers can change when the timetable is rebuilt, so names are what gets stored.
function store() {
  save('reports', reports.map(r => ({ ...r, station: name(r.station), toward: r.toward === null ? null : name(r.toward) })));
  save('lines', mine.map(k => tt.routes[k].name)); save('posts', posts); save('rides', rides); save('tramlines', myTrams); remember();
}
// Copies every sighting into the history, which is never cleared at midnight. Corrections made today carry over.
function remember() {
  const byId = new Map(past.map(e => [e.id, e]));
  for (const x of reports) { const e = c.historyEntry(tt, x); if (e) byId.set(e.id, e); else byId.delete(x.id); }
  for (const x of rides) { const e = trams.length ? tram.entry(trams, x) : null; if (e) byId.set(e.id, e); else if (trams.length) byId.delete(x.id); }
  past = [...byId.values()].sort((a, b) => a.at - b.at).slice(-5000); save('history', past); clearTimeout(soon); soon = setTimeout(sync, 20000); // leaves a moment to fix a mistake before it's shared
}
let oldRefused = false, oldSent = 0, soon = 0, syncing = false, cloudState = '', shared = new Map(), sent = load('sent', {});
const sharing = () => !cloud.isTest && load('sharing', true);
function phoneId() { let p = load('phone', null); if (!p) save('phone', p = crypto.randomUUID()); return p; }
async function sync() {
  if (!cloud.on() || !tt || syncing) return;
  syncing = true;
  try {
    for (const id of load('undo', [])) { await cloud.withdraw(phoneId(), id); save('undo', load('undo', []).filter(x => x !== id)); }
    const recent = c.wallNow() - 25 * 60 * c.MIN, here = new Map(past.map(e => [e.id, e]));
    for (const [id, x] of Object.entries(sent)) {
      const e = here.get(id);
      if (x.at < recent) { if (e) e.shared = x.sid; delete sent[id]; } // settled
      else if (x.sid && (!e || JSON.stringify(cloud.facts(e)) !== x.facts)) { await cloud.withdraw(phoneId(), x.sid); delete sent[id]; }
      else if (!e) delete sent[id];
    }
    if (sharing()) for (const e of past.filter(e => e.at > recent && !sent[e.id] && !e.shared)) {
      const f = cloud.facts(e);
      try { sent[e.id] = { sid: await cloud.report(phoneId(), f), at: e.at, facts: JSON.stringify(f) }; } catch (x) { if (!x.refused) throw x; if (e.mode === 'tram') continue; sent[e.id] = { sid: null, at: e.at, facts: JSON.stringify(f) }; }
      save('sent', sent);
    }
    // Older posts, a few at a time. Ones that only say "about 3 days ago" stay on this phone.
    if (sharing() && !oldRefused) for (const e of past.filter(e => e.imported && !e.shared && e.at <= recent && e.day !== 'about')) {
      try { e.shared = await cloud.report(phoneId(), cloud.facts(e)); } catch (x) { if (!x.refused) throw x; oldRefused = true; break; }
      if (++oldSent % 25 === 0) save('history', past);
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
    if (row.removed || cloud.mistake(row)) continue;
    if (row.mode === 'tram') {
      const e = cloud.fromRow(row), o = own.get(row.id); e.lines = (e.route ? [e.route] : tram.routesAt(trams, e.station)).map(x => `Tram ${x}`);
      if (o) { e.text = o.text; e.own = o.id; } out.push(e); continue;
    }
    const whole = tt.routes.some(t => `${t.name} line` === row.station); if (!whole && !tt.stations.includes(row.station)) continue;
    const e = cloud.fromRow(row), i = ix(e.station), mineToo = own.get(row.id), going = whole ? [] : c.linesFrom(tt, i, ix(e.toward));
    e.lines = tt.routes.filter((t, k) => `${t.name} line` === e.station || (!whole && going.includes(k)) || t.name === e.train?.line).map(t => t.name);
    if (mineToo) Object.assign(e, { text: mineToo.text, way: mineToo.way, own: mineToo.id }, mineToo.imported && { at: mineToo.at, day: mineToo.day, slack: mineToo.slack, rough: mineToo.rough, onTrain: mineToo.onTrain, lines: mineToo.lines, train: mineToo.train, imported: true });
    out.push(e);
  }
  return out;
}
function forget(id) { const e = past.find(x => x.id === id); if (e?.shared) save('undo', [...load('undo', []), e.shared]); past = past.filter(e => e.id !== id); reports = reports.filter(x => x.id !== id); rides = rides.filter(x => x.id !== id); store(); render(); }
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
const rideKey = x => `${x.route}|${x.stop}|${x.to}|${x.kind}|${Math.round(x.at / c.MIN)}`;
function addRide(x) {
  const key = rideKey(x);
  if (!rides.some(y => y.key === key)) rides.push({ ...x, key, added: c.wallNow(), id: 't' + key + '|' + Math.random().toString(36).slice(2, 7) });
  store();
}
// Works out whether each message is about a tram or a train. Returns how many could be placed.
// Switchboard adds the words it could read in a post's photo to the end of the post.
function unpack(m) { const k = /\s*\u27e6photo:([\s\S]*?)\u27e7?\s*$/.exec(m.text || ''); if (k) { m.photo = k[1].trim(); m.text = m.text.slice(0, k.index); } return m; }
// One post read as a tram or a train sighting, or null. `day`: only the day is known.
function readOne(text, ref, photo, day = false) {
  const t = trams.length ? tram.parseTram(trams, text, ref, tt.stations, tt.where) : null, x = t ? null : c.settle(tt, c.parseMessage(text, ref, tt.stations, day));
  const p = photo && trams.length ? tram.fromPhoto(trams, text, photo, ref, tt.stations, tt.where, x ? x.station : null) : null;
  if (p?.mode === 'tram') return p;
  if (p && x && !['question', 'other', 'clear'].includes(x.kind)) return { ...x, kind: 'station', station: p.station, photo: p.photo };
  if (t) return t.vague || t.kind === 'question' || !(t.stop || t.route) ? null : t;
  return x.station === null || ['question', 'other'].includes(x.kind) ? null : x;
}
function take(raw, ref, auto, group, rough, photo) {
  const found = [];
  const parts = c.splitMessages(raw, ref);
  for (const m of parts) { const x = readOne(m.text, m.ref, parts.length === 1 ? photo : ''); if (x) found.push(x); }
  // "3h ago" is too vague to follow a train or tram, unless the post says a time.
  if (rough) found.forEach(x => { if (!x.timeSaid) { x.rough = true; if (x.kind === 'train') x.kind = 'station'; if (x.kind === 'moving') x.kind = 'stop'; } });
  if (auto) found.filter(x => group || x.mentions || x.kind === 'clear').forEach(x => x.mode === 'tram' ? addRide({ ...x, auto: true }) : add({ ...x, auto: true })); else drafts = found;
  return found.length;
}
// Older posts go straight to the history. Returns '' if the post named no place, 'had' if it's already there, or else 'train' or 'tram'.
function addOld(m) {
  const e = readOld({ ...m, end: c.wallNow(new Date(m.time)) }); if (!e) return '';
  // A photo can show that what looked like a train sighting was at a tram stop.
  if (e.photo) past = past.filter(y => { const out = !y.photo && (y.mode !== e.mode || y.station !== e.station) && c.couldBeSame(y, e) && plain(y.text || '') === plain(e.text); if (out && y.shared) save('undo', [...load('undo', []), y.shared]); return !out; });
  // Sent before, perhaps with a vaguer date: keep whichever is more exact.
  const same = past.find(y => y.station === e.station && (y.route ?? null) === (e.route ?? null) && c.couldBeSame(y, e) && plain(y.text || '').slice(0, 60) === plain(e.text).slice(0, 60));
  if (same && c.slack(same) <= e.slack) return 'had';
  if (same) { if (same.shared) save('undo', [...load('undo', []), same.shared]); past = past.filter(y => y !== same); }
  past.push(e); return same ? 'had' : e.mode === 'tram' ? 'tram' : 'train';
}
// What an older post says, as a history entry, or null if it names no place. `end` is the latest it can have been posted.
function readOld(m) {
  const week = m.day === 'week'; if (week) m = { ...m, day: 'about' };
  const end = m.end, midnight = c.today(end), said = c.clearTime(m.text), day = m.day && (said === null || week) ? m.day : '';
  let at = day ? midnight + 12 * 60 * c.MIN : m.day ? midnight + said * c.MIN : end;
  if (m.day === 'about' && !day) { if (at - end > c.DAY / 2) at -= c.DAY; else if (end - at > c.DAY / 2) at += c.DAY; } // "2d" is a 24-hour window, so a time of day fits only one date
  const x = readOne(m.text, at, m.photo, Boolean(day)), t = x?.mode === 'tram' ? x : null; if (!x || x.kind === 'clear') return null;
  x.at = m.day || (m.rough && said === null) ? at : x.at; x.rough = Boolean(m.rough && !m.day && said === null); x.id = 'o' + plain(m.text).slice(0, 60) + '|' + (t ? t.route + t.stop : name(x.station));
  const e = t ? tram.entry(trams, x) : c.historyEntry(tt, x); if (!e) return null;
  e.imported = true; if (x.photo) e.photo = x.photo; if (day) e.day = day; if (day || c.wallNow() - end > 60 * c.DAY) e.train = null; // old timetables aren't known
  e.slack = week ? 84 * 60 * c.MIN : day ? 12 * 60 * c.MIN : e.rough ? 30 * c.MIN : 10 * c.MIN; if (day === 'about') e.at = end; e.id += '|' + e.at / c.MIN;
  return e;
}
function pull() {
  if (!native || !tt) return;
  let q = []; try { q = JSON.parse(native.takeMessages()); } catch { return; }
  let old = 0; const got = { train: 0, tram: 0, had: 0, '': 0 }, day = c.today(c.wallNow());
  for (const m of q) {
    unpack(m);
    if (!m.shared && m.time && (m.day || c.wallNow(new Date(m.time)) < day)) { m.text = c.tidy(m.text); old++; got[m.text ? addOld(m) : '']++; continue; }
    if (!m.shared) { m.text = c.tidy(m.text); if (!m.text) continue; }
    const ref = c.wallNow(new Date(m.time));
    if (!m.shared) {
      const old = known(m.text, ref);
      if (old && m.photo && !old.photo) {
        old.photo = m.photo; const x = readOne(old.text, old.at, m.photo);
        if (x?.photo) { const same = y => y.auto && !y.edited && plain(y.text || '') === plain(old.text) && Math.abs(y.at - old.at) < 90 * c.MIN; [...reports, ...rides].filter(same).forEach(y => forget(y.id)); take(old.text, old.at, true, m.group, old.rough, m.photo); }
      }
      if (old && plain(m.text).length <= plain(old.text).length) continue;
      if (old) old.text = m.text; else posts.push({ text: m.text, at: ref, rough: m.rough, ...(m.photo && { photo: m.photo }) });
      if (old && c.readMessages(old.text, ref, tt.stations).some(r => reports.some(x => x.station === r.station && Math.abs(x.at - r.at) < 90 * c.MIN)) || (old && rides.some(x => x.text && plain(old.text).startsWith(plain(x.text).slice(0, 40)) && Math.abs(x.at - ref) < 90 * c.MIN))) continue;
    }
    if (m.shared) { $('msg').value = m.text; $('note').textContent = ''; if (!take(m.text, ref, false)) $('note').textContent = 'No station, stop or tram route found in that. Add it by hand instead.'; } else take(m.text, ref, true, m.group, m.rough, m.photo);
  }
  if (q.length) { store(); render(); drawDrafts(); }
  if (old) { importNote = `Added ${got.train + got.tram} new from ${plural(old, 'older post')}: ${got.train} train, ${got.tram} tram.${got.had ? ` ${got.had} already saved, so not added twice.` : ''}${got[''] ? ` ${got['']} didn’t name a place, or were questions.` : ''}`; oldRefused = false; view('history'); $('h-line').value = ''; $('h-period').value = ''; drawHistory(); }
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
  const T = mode === 'tram', own = T ? myTrams : mine, open = picking || !own.length;
  $('lines-title').textContent = T ? 'Your tram routes' : 'Your lines';
  const all = T ? trams.map(x => x.route) : tt.routes.map((_, k) => k).filter(k => c.lineStops(tt, k).length > 2).sort((a, b) => tt.routes[a].name.localeCompare(tt.routes[b].name));
  const chip = k => {
    const on = own.includes(k), b = el('button', { className: on ? 'line on' : 'line', textContent: T ? k : lineName(k), title: T ? tram.routeOf(trams, k).name : '', onclick: () => { if (open) { const next = on ? own.filter(x => x !== k) : [...own, k]; if (T) myTrams = next; else mine = next; store(); tellPhone(); } picking = true; render(); } });
    b.setAttribute('aria-pressed', on); if (T) b.setAttribute('aria-label', `Tram ${k}, ${tram.routeOf(trams, k).name}`); b.style.setProperty('--c', T ? tram.routeOf(trams, k).color : colour(k)); return b;
  };
  $('lines').replaceChildren(...[
    open ? el('p', { className: 'hint', textContent: `Tap every ${T ? 'route' : 'line'} you use. You’ll only be alerted about these.` }) : null,
    el('div', { className: 'chips' }, ...(open ? all : own).map(chip)),
    T && own.length ? el('p', { className: 'hint', textContent: own.map(k => `${k}: ${tram.routeOf(trams, k).name}`).join('. ') }) : null,
    el('div', { className: 'links' }, open ? (own.length ? el('button', { textContent: 'Done', onclick: () => { picking = false; render(); } }) : '') : el('button', { textContent: T ? 'Change routes' : 'Change lines', onclick: () => { picking = true; render(); } }))
  ].filter(Boolean));
}
// Lets the phone skip alerts for posts that are clearly about other lines.
function tellPhone() {
  if (!native?.setStations) return;
  const own = new Set(mine.flatMap(k => c.lineStops(tt, k)));
  const say = no => [`${no} tram`, `tram ${no}`, `route ${no}`, `on ${no}`, `on the ${no}`], some = mine.length || myTrams.length;
  native.setStations(JSON.stringify({ mine: some ? [...[...own].map(name), ...myTrams.flatMap(say)] : [], other: some ? [...tt.stations.filter((_, i) => !own.has(i)), ...trams.map(x => x.route).filter(x => !myTrams.includes(x)).flatMap(say)] : [] }));
}
const svg = (tag, a = {}, text) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) n.setAttribute(k, a[k]); if (text) n.textContent = text; return n; };
let zoomed = false;
const dim = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return r * 0.3 + g * 0.59 + b * 0.11 < 70; };
// lines: [{ colour, name, stops: [{ name, where }] }], seen: [{ id, name, where, when, live }]
function drawMap(lines, seen) {
  const key = w => w.join(), pts = new Map(lines.flatMap(l => l.stops.map(x => [key(x.where), x.where])));
  if (!pts.size) { $('map').replaceChildren(); return; }
  const every = [...pts.values()], pins = new Map();
  // One pin per place, the newest there, with an active one always winning.
  for (const p of [...seen].sort((a, b) => a.live - b.live || a.when - b.when)) if (p.where && (pts.has(key(p.where)) || every.some(a => tram.km(a, p.where) < 0.15))) { pins.delete(key(p.where)); pins.set(key(p.where), p); }
  const list = [...pins.values()].reverse(), squash = Math.cos(37.85 * Math.PI / 180), X = w => w[1] * squash, Y = w => -w[0], close = zoomed && list.length;
  const fit = close ? list.map(p => p.where) : every; let xs = fit.map(X), ys = fit.map(Y);
  let x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0; const least = close ? 0.06 : 0.001;
  if (w < least) { x0 -= (least - w) / 2; w = least; } if (h < least) { y0 -= (least - h) / 2; h = least; }
  const W = 360, pad = close ? 48 : 26, k = Math.min((W - pad * 2) / w, 300 / h), H = h * k + pad * 2, px = p => pad + (X(p) - x0) * k + (W - pad * 2 - w * k) / 2, py = p => pad + (Y(p) - y0) * k;
  const m = svg('svg', { viewBox: `0 0 ${W} ${H.toFixed(0)}`, role: 'img', 'aria-label': `Map of ${lines.map(l => l.name).filter(Boolean).join(', ')} with today’s sightings` });
  const path = l => l.stops.map(x => `${px(x.where).toFixed(1)},${py(x.where).toFixed(1)}`).join(' '), stroke = { fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
  // Very dark lines get a pale edge, so they show up on a dark screen.
  for (const l of lines) if (dim(l.colour)) m.append(svg('polyline', { points: path(l), ...stroke, class: 'edge' }));
  for (const l of [...lines].sort((a, b) => Boolean(b.through) - Boolean(a.through))) m.append(svg('polyline', { points: path(l), ...stroke, stroke: l.colour, ...(l.through ? { 'stroke-width': 4, 'stroke-dasharray': '1 7' } : { 'stroke-width': 5 }) }));
  for (const l of lines) l.stops.forEach(x => m.append(svg('circle', { cx: px(x.where), cy: py(x.where), r: close ? 2 : l.stops.length > 45 ? 1.1 : 1.8, class: 'stop' })));
  const boxes = [], over = svg('g');
  const label = (at, text, cls, must) => {
    const wide = text.length * (must ? 7 : 6.4), x = px(at), y = py(at); if (x < 0 || x > W || y < 0 || y > H) return;
    const spots = [[11, 4, 'start'], [-11, 4, 'end'], [0, -13, 'middle'], [0, 22, 'middle']];
    // Active sightings always get a name: further out, with a line back to the pin, if it's crowded.
    if (must) for (const d of [30, 48, 68, 90, 115]) spots.push([0, -d, 'middle', 1], [0, d, 'middle', 1], [d * 0.7, -d * 0.7, 'start', 1], [d * 0.7, d * 0.7, 'start', 1], [-d * 0.7, -d * 0.7, 'end', 1], [-d * 0.7, d * 0.7, 'end', 1]);
    for (const [dx, dy, a, line] of spots) {
      const l = x + dx - (a === 'end' ? wide : a === 'middle' ? wide / 2 : 0), b = [l - 2, y + dy - 12, l + wide + 2, y + dy + 4];
      if (b[0] < 2 || b[2] > W - 2 || b[1] < 0 || b[3] > H || boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
      boxes.push(b); if (line) over.append(svg('line', { x1: x, y1: y, x2: x + dx, y2: y + dy + (dy < 0 ? 4 : -11), class: 'lead' })); over.append(svg('text', { x: x + dx, y: y + dy, 'text-anchor': a, class: cls }, text)); return;
    }
  };
  list.forEach(p => boxes.push([px(p.where) - 9, py(p.where) - 9, px(p.where) + 9, py(p.where) + 9]));
  const order = [...list].sort((a, b) => b.live - a.live || b.when - a.when);
  order.forEach(p => label(p.where, `${p.name} ${p.rough ? about(p.when) : c.clock(p.when)}`, p.live ? 'tag live' : 'tag', p.live));
  // Lines can share an end, e.g. Town Hall, so label each end once.
  const ends = new Map(lines.filter(l => !l.through).flatMap(l => [l.stops[0], l.stops.at(-1)]).map(x => [x.name, x.where])); ends.forEach((at, n) => { if (!pins.has(key(at))) label(at, n, 'tag end'); });
  m.append(over);
  // Older pins first, so active ones end up on top. Tapping one goes to its details.
  [...order].reverse().forEach(p => { const dot = svg('circle', { cx: px(p.where), cy: py(p.where), r: p.live ? 9 : 7, class: p.live ? 'pin live' : 'pin' }); dot.onclick = () => (document.getElementById('s-' + p.id) || $('earlier')).scrollIntoView({ behavior: 'smooth', block: 'center' }); m.append(dot); });
  $('map').replaceChildren(m, list.length ? el('div', { className: 'links' }, el('button', { textContent: zoomed ? 'Show whole map' : 'Zoom to sightings', onclick: () => { zoomed = !zoomed; render(); } })) : '');
}
const short = n => n.split('/')[0];
const trainMap = () => tt.where ? mine.map(k => ({ colour: colour(k), name: lineName(k), stops: c.lineStops(tt, k).filter(i => tt.where[i]).map(i => ({ name: name(i), where: tt.where[i] })) })).filter(l => l.stops.length) : [];
const tramMap = () => myTrams.map(n => tram.routeOf(trams, n)).filter(Boolean).map(x => ({ colour: x.color, name: `Tram ${x.route}`, stops: x.ways[0].stops.map(q => ({ name: short(q[0]), where: [q[2], q[3]] })) }));
// --- trams
function tramDraft(d) {
  const f = (t, n, wide) => el('label', { className: wide ? 'wide' : '', textContent: t }, n), opts = (s, list) => s.replaceChildren(...list.map(([v, t]) => el('option', { value: v, textContent: t })));
  const rt = el('select'), st = el('select'), to = el('select'), what = el('select'), err = el('p', { className: 'hint' }), time = el('input', { type: 'time', value: new Date(d.at).toISOString().slice(11, 16) });
  opts(rt, [['', 'Not sure'], ...trams.map(x => [x.route, `${x.route}: ${x.name}`])]); rt.value = d.route || '';
  opts(what, [['stop', 'At the stop'], ['moving', 'On the tram'], ['clear', 'All clear, they left']]); what.value = d.kind;
  const fill = (stop, way) => {
    const l = rt.value ? tram.routeOf(trams, rt.value) : null, names = l ? [...new Set(l.ways.flatMap(w => w.stops.map(x => x[0])))] : [...new Set(trams.flatMap(x => x.ways.flatMap(w => w.stops.map(q => q[0]))))].sort();
    opts(st, [['', l ? 'Not sure' : 'Choose a stop'], ...names.map(n => [n, n])]); st.value = names.includes(stop) ? stop : '';
    opts(to, [['', 'Not sure'], ...(l ? l.ways.map(w => [w.to, w.to]) : [])]); to.value = l?.ways.some(w => w.to === way) ? way : '';
  };
  fill(d.stop, d.to); rt.onchange = () => fill(st.value, null);
  return el('div', { className: 'card' }, d.text ? el('p', { className: 'quote', textContent: `“${d.text}”` }) : null, d.approx && d.stop ? el('p', { className: 'hint', textContent: `The post didn’t name an exact stop, so ${d.stop} is a guess.` }) : null,
    el('div', { className: 'fields' }, f('What’s happening', what, true), f('Route', rt, true), f('Stop', st, true), f('Heading to', to), f('Time', time)), err,
    el('div', { className: 'row' }, el('button', { className: 'main', textContent: 'Track it', onclick: () => {
      if (!st.value && !rt.value) { err.textContent = 'Choose a route or a stop first.'; return; }
      let at = d.at; if (time.value && time.value !== new Date(d.at).toISOString().slice(11, 16)) at = pickTime(time.value);
      addRide({ ...d, mode: 'tram', kind: what.value, route: rt.value || null, stop: st.value || null, to: to.value || null, approx: d.approx && st.value === d.stop, at, edited: true });
      mode = 'tram'; drafts = drafts.filter(x => x !== d); if (!drafts.length) $('msg').value = ''; $('note').textContent = ''; render(); drawDrafts();
    } }), el('button', { textContent: 'Discard', onclick: () => { drafts = drafts.filter(x => x !== d); drawDrafts(); } })));
}
const pickTime = v => c.findTime(v.replace(/^(\d\d):(\d\d)$/, (_, h, m) => `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}`), c.wallNow()).at;
const placeOf = x => x.stop ? `${x.approx ? 'near ' : ''}${x.stop}` : '';
const tramTitle = x => [x.route ? `Tram ${x.route}` : 'Tram', placeOf(x)].filter(Boolean).join(', ');
function tramRun(x, run, now, sure) {
  const st = run.stops, pos = c.position(run, now), next = pos.state === 'between' ? pos.i + 1 : pos.i, key = x.id + run.to, all = open.has(key), box = el('div', { className: 'run' });
  if (/^#[0-9a-f]{6}$/i.test(run.color)) box.style.setProperty('--c', run.color);
  let list = st.map((q, k) => ({ ...q, k })).slice(Math.min(0, next)); if (!all && list.length > 7) list = list.filter(q => q.k === 0 || (q.k >= next - 1 && q.k <= next + 3) || q.k === st.length - 1);
  box.append(el('h4', {}, el('i'), `${sure ? '' : 'Maybe '}towards ${run.to}`), el('p', { className: 'quote', textContent: pos.state === 'done' ? 'Should have reached the end of the route.' : `Should be near ${st[next].name}. Based on usual running times, so allow a few minutes either way.` }),
    el('ol', {}, ...list.flatMap((q, n) => [n && q.k - list[n - 1].k > 1 ? el('li', { className: 'skip', textContent: plural(q.k - list[n - 1].k - 1, 'more stop') }) : null, el('li', { className: q.k < next ? 'gone' : q.k === next && pos.state !== 'done' ? 'now' : '' }, el('span', { textContent: q.name + (q.no ? ` (${q.no})` : '') }), el('span', { textContent: `~${c.clock(q.at)}` }))]).filter(Boolean)));
  if (st.length > 7) box.append(el('div', { className: 'links' }, el('button', { textContent: all ? 'Show fewer stops' : 'Show every stop', onclick: () => { all ? open.delete(key) : open.add(key); render(); } })));
  return box;
}
function tramCard(x, now) {
  const on = tram.runs(trams, x), ago = Math.round((now - x.at) / c.MIN), when = ago < 0 ? `due ${c.clock(x.at)}` : ago < 1 ? 'just now' : `${c.clock(x.at)}, ${ago} min ago`, served = !x.route && x.stop ? tram.routesAt(trams, x.stop) : [];
  const card = el('article', { className: 'card' }, el('h3', { textContent: tramTitle(x) }), el('p', { textContent: `${when}${x.auto ? ', from the group' : ''}` }), x.text ? el('p', { className: 'quote', textContent: `“${x.text}”` }) : null, photoNote(x), served.length ? el('p', { textContent: `Routes here: ${served.join(', ')}` }) : null);
  if (on.length > 1) card.append(el('p', { textContent: 'The message didn’t say which way, so both directions are shown.' }));
  on.forEach(run => card.append(tramRun(x, run, now, on.length === 1)));
  card.append(el('div', { className: 'links' }, x.kind === 'stop' && x.stop ? (() => {
    const ways = (x.route ? [x.route] : tram.routesAt(trams, x.stop)).flatMap(n => tram.runs(trams, { route: n, stop: x.stop, to: null, kind: 'moving', at: x.at }).map(q => [n, q.to]));
    const s = el('select', { ariaLabel: 'They got on a tram' }, el('option', { value: '', textContent: 'They got on a tram…' }), ...ways.map(([n, to], k) => el('option', { value: k, textContent: `${n} to ${to}` })));
    s.onchange = () => { if (s.value === '') return; const [n, to] = ways[s.value]; Object.assign(x, { kind: 'moving', route: n, to, edited: true }); s.blur(); store(); render(); }; return ways.length ? s : null;
  })() : null,
    el('button', { textContent: 'They’ve gone', onclick: () => { x.ended = true; store(); render(); } }), el('button', { textContent: 'Not right, delete', onclick: () => forget(x.id) })));
  return card;
}
function draftCard(d) {
  const st = stationSelect(d.station, 'Choose a station'), to = stationSelect(d.toward, 'Not sure');
  const time = el('input', { type: 'time', value: new Date(d.at).toISOString().slice(11, 16) });
  const what = el('select'); [['station', 'At the station'], ['train', 'On or catching a train'], ['clear', 'All clear, they left'], ...(d.kind === 'line' ? [['line', `On a train, somewhere on the ${d.line} line`]] : [])].forEach(([v, t]) => what.append(el('option', { value: v, textContent: t }))); what.value = d.kind;
  const way = el('select'); [['', 'Not sure'], ['in', 'Towards the city'], ['out', 'Away from the city']].forEach(([v, t]) => way.append(el('option', { value: v, textContent: t }))); way.value = d.way || '';
  const f = (t, n, wide) => el('label', { className: wide ? 'wide' : '', textContent: t }, n);
  const trainOnly = [f('Direction', way), f('Heading to', to)];
  const show = () => trainOnly.forEach(x => { x.hidden = !['train', 'line'].includes(what.value); }); what.onchange = show; show();
  const err = el('p', { className: 'hint' });
  return el('div', { className: 'card' }, d.text ? el('p', { className: 'quote', textContent: `“${d.text}”` }) : null,
    d.guessed ? el('p', { className: 'hint', textContent: `Spelling was close to ${name(d.station)}. Check that’s right.` }) : null,
    el('div', { className: 'fields' }, f('What’s happening', what, true), f('Station', st), f('Time', time), ...trainOnly), err,
    el('div', { className: 'row' },
      el('button', { className: 'main', textContent: 'Track it', onclick: () => {
        if (st.value === '') { err.textContent = 'Choose a station first.'; return; }
        let at = d.at;
        if (time.value && time.value !== new Date(d.at).toISOString().slice(11, 16)) at = c.findTime(time.value.replace(/^(\d\d):(\d\d)$/, (_, h, m) => `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}`), c.wallNow()).at;
        const train = what.value === 'train' || what.value === 'line';
        add({ ...d, kind: what.value, station: +st.value, toward: train && to.value !== '' ? +to.value : null, way: train ? way.value || null : null, at });
        mode = 'train'; drafts = drafts.filter(x => x !== d); if (!drafts.length) $('msg').value = ''; $('note').textContent = ''; render(); drawDrafts();
      } }),
      el('button', { textContent: 'Discard', onclick: () => { drafts = drafts.filter(x => x !== d); drawDrafts(); } })));
}
const drawDrafts = () => $('drafts').replaceChildren(...drafts.map(d => d.mode === 'tram' ? tramDraft(d) : draftCard(d)));

function runView(r, run, now, sure) {
  const pos = c.position(run, now), end = run.stops.at(-1), route = tt.routes[run.route];
  const box = el('div', { className: 'run' }); if (/^#[0-9a-f]{6}$/i.test(route.color)) box.style.setProperty('--c', route.color); if (dim(colour(run.route))) box.classList.add('dim');
  const st = run.stops, here = pos.state === 'between' ? `Between ${name(st[pos.i].s)} and ${name(st[pos.i + 1].s)}` : pos.state === 'at' ? `At ${name(st[pos.i].s)}` : pos.state === 'done' ? `Finished at ${name(end.s)}` : `Not started yet`;
  box.append(el('h4', {}, el('i'), `${sure ? '' : 'Maybe '}${c.clock(run.at)}${r.kind === 'line' ? ` from ${name(run.stops[0].s)}` : ''} to ${name(end.s)}`), el('p', { className: 'quote', textContent: `${route.name} line${run.then !== null && run.then !== run.route ? `, then ${tt.routes[run.then].name}` : ''}. ${here}, by the timetable.` }));
  const next = pos.state === 'between' ? pos.i + 1 : pos.i, from = Math.min(run.i, next), key = r.id + run.id, all = open.has(key);
  let list = st.map((x, k) => ({ ...x, k })).slice(from);
  if (!all && list.length > 7) list = list.filter(x => x.k === run.i || (x.k >= next - 1 && x.k <= next + 3) || x.k === st.length - 1);
  box.append(el('ol', {}, ...list.flatMap((x, n) => [n && x.k - list[n - 1].k > 1 ? el('li', { className: 'skip', textContent: plural(x.k - list[n - 1].k - 1, 'more stop') }) : null, el('li', { className: [x.k < next ? 'gone' : '', x.k === next && pos.state !== 'done' ? 'now' : '', ''].join(' ') }, el('span', { textContent: name(x.s) + (x.k === next && pos.state === 'between' ? ' (next)' : '') }), el('span', { textContent: c.clock(x.at) }))]).filter(Boolean)));
  if (st.length - from > 7) box.append(el('div', { className: 'links' }, el('button', { textContent: all ? 'Show fewer stops' : 'Show every stop', onclick: () => { all ? open.delete(key) : open.add(key); render(); } })));
  return box;
}
function reportCard(r, now) {
  const runs = c.likely(tt, r), ago = Math.round((now - r.at) / c.MIN), when = ago < 0 ? `due ${c.clock(r.at)}` : ago < 1 ? 'just now' : `${c.clock(r.at)}, ${ago} min ago`;
  const L = r.kind === 'line', bound = r.toward !== null ? ` to ${name(r.toward)}` : r.way === 'in' ? ' towards the city' : r.way === 'out' ? ' away from the city' : '';
  const title = L ? `On the ${r.line} line${bound}` : r.kind === 'station' ? `At ${name(r.station)}` : r.toward !== null ? `${name(r.station)} to ${name(r.toward)}` : `Train at ${name(r.station)}`;
  const card = el('article', { className: 'card' }, el('h3', { textContent: title }), el('p', { textContent: `${when}${r.auto ? ', from the group' : ''}` }), r.text ? el('p', { className: 'quote', textContent: `“${r.text}”` }) : null, photoNote(r));
  if (r.kind === 'station') { const on = c.linesFrom(tt, r.station, r.toward).map(lineName); if (on.length) card.append(el('p', { textContent: `${on.length > 1 ? 'Lines' : 'Line'}: ${on.join(', ')}` })); }
  const link = c.sameGroup(tt, r, reports);
  if (link) card.append(el('p', { className: 'link', textContent: `Could be the same inspectors seen at ${name(link.from.station)} at ${c.clock(link.from.at)}: the ${c.clock(link.run.at)} ${tt.routes[link.run.route].name} train from there gets here at ${c.clock(link.arrives)}.` }));
  if (r.kind === 'station' && !r.rough) card.append(catchable(r, now) || '');
  if (r.kind === 'train' && !runs.length) card.append(el('p', { textContent: 'No matching train in the timetable around that time.' }));
  if (L) {
    card.append(el('p', { textContent: !runs.length ? 'The post didn’t say where on the line.' : runs.length === 1 ? 'The post didn’t say where, but only one train was running that way at the time.' : `The post didn’t say where on the line. ${bound ? `${runs.length} trains were heading that way` : `${runs.length} trains were running on it`} at ${c.clock(r.at)}, so it’s one of these.` }));
    const list = runs.map(x => runView(r, x, now, runs.length === 1));
    if (list.length > 3) card.append(el('details', { className: 'more', open: open.has('l' + r.id), ontoggle: e => { e.target.open ? open.add('l' + r.id) : open.delete('l' + r.id); } }, el('summary', { textContent: `Show the ${list.length} trains` }), ...list)); else card.append(...list);
  } else {
    if (runs.length > 1) card.append(el('p', { textContent: 'The message didn’t say which way, so both trains are shown.' }));
    runs.forEach(x => card.append(runView(r, x, now, runs.length === 1)));
  }
  const links = el('div', { className: 'links' });
  if (r.kind === 'train' || L) {
    const others = c.matchTrains(tt, r);
    if (others.length > 1 || r.pick) {
      const s = el('select', { ariaLabel: 'Choose the right train' }, el('option', { value: '', textContent: L && runs.length > 1 ? 'Know which one? Choose it' : 'Best guess' }), ...others.map((x, k) => el('option', { value: k, textContent: `${c.clock(x.at)}${L ? ` from ${name(x.stops[0].s)}` : ''} to ${name(x.stops.at(-1).s)}`, selected: r.pick?.id === x.id && r.pick?.base === x.base })));
      s.onchange = () => { const x = others[s.value]; r.pick = s.value === '' ? null : { id: x.id, base: x.base }; store(); render(); };
      links.append(s);
    }
  }
  links.append(el('button', { textContent: 'They’ve gone', onclick: () => { r.ended = true; store(); render(); } }), el('button', { textContent: 'Not right, delete', onclick: () => forget(r.id) }));
  card.append(links); return card;
}
function headline(a, now) {
  if (a.report.mode === 'tram') {
    const x = a.report, run = a.runs.length === 1 ? a.runs[0] : null, pos = run && c.position(run, now);
    return [`Inspectors on ${x.route ? `tram ${x.route}` : 'trams'}${x.stop ? ` ${x.approx ? 'near' : 'at'} ${short(x.stop)}` : ''}`, run ? `Towards ${run.to}, should be near ${short(run.stops[pos.i].name)} now` : `Reported ${c.clock(x.at)}${x.route ? '' : `. Routes ${a.lines.join(', ')}`}`];
  }
  const r = a.report, line = a.lines.map(lineName).join(', '), run = a.runs[0];
  if (r.kind === 'line') return [`Inspectors on the ${r.line} line`, `${r.toward !== null ? `Heading to ${name(r.toward)}. ` : r.way ? `Heading ${r.way === 'in' ? 'towards' : 'away from'} the city. ` : ''}${a.runs.length === 1 ? `${c.likely(tt, r).length === 1 ? 'Likely' : 'May be'} near ${nowNear(run, now).name} now` : `Reported ${c.clock(r.at)}, exact train not known`}`];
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
const nowNear = (run, now) => { const p = c.position(run, now), k = p.state === 'between' ? p.i + 1 : p.i, q = run.stops[k]; return { state: p.state, name: q.name ? short(q.name) : name(q.s) }; };
function drawAffected(now) {
  const T = mode === 'tram', rows = new Map();
  if (T) for (const x of rides) {
    if (!tram.active(trams, x, rides, now)) continue;
    const runs = tram.runs(trams, x).filter(q => q.stops.at(-1).at > now), level = runs.length === 1 ? 3 : runs.length ? 2 : 1;
    for (const k of x.route ? [x.route] : tram.routesAt(trams, x.stop)) if (!rows.has(k) || rows.get(k).level < level) rows.set(k, { level, report: x, run: runs[0] });
  } else for (const [k, v] of c.affected(tt, reports, now)) rows.set(k, v);
  const own = T ? myTrams : mine, title = k => T ? `Tram ${k}` : lineName(k), col = k => T ? tram.routeOf(trams, k).color : colour(k), all = [...rows].sort((a, b) => b[1].level - a[1].level || b[1].report.at - a[1].report.at);
  const say = v => { if (v.report.kind === 'line') return `On a train${v.report.toward !== null ? ` to ${name(v.report.toward)}` : v.report.way === 'in' ? ' towards the city' : v.report.way === 'out' ? ' away from the city' : ''}, posted ${c.clock(v.report.at)}. ${v.runs.length === 1 ? c.likely(tt, v.report).length === 1 ? `Near ${nowNear(v.runs[0], now).name}` : `May be near ${nowNear(v.runs[0], now).name}, or have got off at the end` : v.runs.length ? `One of ${v.runs.length} trains` : 'Which one isn’t known'}.`; const at = T ? short(v.report.stop || '') : name(v.report.station); if (v.level === 0) return `Seen at ${at} ${c.clock(v.report.at)}, which connects to ${name(v.via)}.`; if (v.level === 1) return `Seen ${at ? `at ${at} ` : ''}${v.report.rough ? about(v.report.at) : c.clock(v.report.at)}${!T && v.report.toward !== null ? `, heading to ${name(v.report.toward)}` : '. Could board'}.`; const q = nowNear(v.run, now), to = T ? v.run.to : name(v.run.stops.at(-1).s); return `${v.level === 2 ? 'Maybe on' : 'On'} the ${c.clock(T ? v.report.at : v.run.at)} to ${to}, ${T ? 'about' : 'by the timetable'} near ${q.name}`; };
  const line = ([k, v]) => { const n = el('li', { className: v.level > 1 ? 'hot' : '' }, el('i'), el('div', {}, el('strong', { textContent: title(k) }), el('span', { textContent: say(v) }))); n.style.setProperty('--c', col(k)); n.onclick = () => document.getElementById('s-' + v.report.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return n; };
  const ours = all.filter(([k]) => own.includes(k)), rest = all.filter(([k]) => !own.includes(k));
  $('affected').replaceChildren(...(all.length ? [el('h2', { textContent: T ? 'Affected routes' : 'Affected lines' }),
    ours.length ? el('ul', { className: 'aff' }, ...ours.map(line)) : el('p', { className: 'empty', textContent: `None of your ${T ? 'routes' : 'lines'} right now.` }),
    rest.length ? el('details', { className: 'more', open: open.has('rest'), ontoggle: e => { e.target.open ? open.add('rest') : open.delete('rest'); } }, el('summary', { textContent: `Other ${T ? 'routes' : 'lines'} affected (${rest.length})` }), el('ul', { className: 'aff' }, ...rest.map(line))) : ''] : []));
}
// Trains a group at a station could have got on, your lines first. Tapping one follows it.
function catchable(r, now) {
  const list = c.couldCatch(tt, r), key = 'c' + r.id; if (!list.length) return null;
  const isMine = x => mine.includes(x.route) || mine.includes(x.then), sorted = [...list.filter(isMine), ...list.filter(x => !isMine(x))];
  return el('details', { className: 'more', open: open.has(key), ontoggle: e => { e.target.open ? open.add(key) : open.delete(key); } }, el('summary', { textContent: `Trains they could have caught (${list.length})` }), el('p', { className: 'hint', textContent: 'The next one each way after the post. If you know which they took, tap it.' }),
    el('ul', { className: 'aff' }, ...sorted.map(x => { const q = nowNear(x, now), n = el('li', { className: isMine(x) ? 'own' : '' }, el('i'), el('div', {}, el('strong', { textContent: `${c.clock(x.at)} to ${name(x.stops.at(-1).s)}` }), el('span', { textContent: `${tt.routes[x.route].name} line. ${x.at > now ? 'Hasn’t left yet' : q.state === 'done' ? 'Finished its run' : `Now near ${q.name}`}` })), el('button', { textContent: 'This one', onclick: () => { open.delete(key); Object.assign(r, { kind: 'train', at: x.at, pick: { id: x.id, base: x.base }, toward: null, way: null, edited: true }); store(); render(); } })); n.style.setProperty('--c', colour(x.route)); return n; })));
}
const oneTram = (list, now) => list.filter(x => tram.active(trams, x, list, now)).map(x => ({ key: x.id, report: x, lines: tram.hits(trams, x, myTrams), runs: tram.runs(trams, x).filter(q => q.stops.at(-1).at > now) })).filter(a => a.lines.length);
function render() {
  if (!tt) return;
  const now = c.wallNow(), day = c.today(now), before = reports.length + posts.length + rides.length, T = mode === 'tram';
  // Everything resets at midnight.
  reports = reports.filter(r => (r.added ?? r.at) >= day); posts = posts.filter(p => p.at >= day); rides = rides.filter(r => (r.added ?? r.at) >= day);
  if (reports.length + posts.length + rides.length !== before) store();
  document.querySelectorAll('.switch button').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  const trainsShown = reports.filter(r => r.kind !== 'clear').sort((a, b) => b.at - a.at), tramsShown = rides.filter(r => r.kind !== 'clear').sort((a, b) => b.at - a.at), shown = T ? tramsShown : trainsShown;
  const alive = r => r.mode === 'tram' ? tram.active(trams, r, rides, now) : c.isActive(tt, r, reports, now), live = shown.filter(alive);
  const alerts = [...c.alertsFor(tt, reports, mine, now), ...oneTram(rides, now)].sort((a, b) => b.report.at - a.report.at), top = alerts[0], any = mine.length || myTrams.length;
  const old = shown.filter(r => !live.includes(r)), near = live.filter(r => alerts.some(a => a.report === r)), far = live.filter(r => !near.includes(r)), others = [...trainsShown, ...tramsShown].filter(alive).length;
  $('clock').textContent = c.clock(now); $('status').className = top ? 'alert' : '';
  const [h, sub] = top ? headline(top, now) : !any ? ['Choose your lines to get alerts', 'Tap them below. Switch to Trams for tram routes.'] : ['Nothing reported on your lines', others ? `${others} active elsewhere` : 'That only means nobody has posted a sighting.'];
  $('headline').textContent = h; $('sub').textContent = sub;
  $('coming').replaceChildren(...alerts.slice(1, 4).map(a => el('div', {}, el('span', { textContent: headline(a, now)[0] }))));
  drawLines(); drawAffected(now); $('today').hidden = !(T ? myTrams : mine).length && !shown.length; $('postbox').hidden = !native && !posts.length;
  // Someone at Malvern heading to Sunbury matters on the Sunbury line, though that line's map stops short of Malvern. Draw the way in from there.
  const own = new Set(T ? [] : mine.flatMap(k => c.lineStops(tt, k))), extra = [];
  const link = (r, at, ahead) => {
    if (T || own.has(at) || !c.linesHit(tt, r, mine, now).length) return;
    const seq = ahead || (r.toward !== null && r.toward !== undefined ? c.through(tt, at, r.toward)?.stops : null), end = seq ? seq.findIndex(s => own.has(s)) : -1;
    if (end > 0) extra.push({ colour: colour(c.linesFrom(tt, at, seq[end])[0]), name: '', through: true, stops: seq.slice(0, end + 1).filter(s => tt.where?.[s]).map(s => ({ name: name(s), where: tt.where[s] })) });
  };
  const seen = shown.flatMap(r => {
    // Somewhere on a line: a pin for each train it could be, and none once it's over.
    if (r.kind === 'line') { const could = live.includes(r) ? c.likely(tt, r) : [], runs = could.filter(x => x.stops.at(-1).at > now); return runs.length > 3 ? [] : runs.map(x => { const q = x.stops[c.position(x, now).i]; return { id: r.id, live: true, name: `${could.length > 1 ? 'Maybe ' : ''}${name(q.s)}`, where: tt.where?.[q.s], when: q.at }; }); }
    const on = live.includes(r), runs = T ? tram.runs(trams, r) : c.likely(tt, r), run = on && runs.length === 1 ? runs[0] : null, pos = run && c.position(run, now), moved = run && pos.state !== 'before', q = moved && run.stops[pos.i];
    if (!T) link(r, q ? q.s : r.station, q ? run.stops.slice(pos.i).map(x => x.s) : null);
    return T ? { id: r.id, live: on, name: short(q ? q.name : r.stop || ''), where: q ? q.where : r.stop && tram.whereIs(trams, r.stop), when: q ? q.at : r.at, rough: !q && r.rough } : { id: r.id, live: on, name: name(q ? q.s : r.station), where: tt.where?.[q ? q.s : r.station], when: q ? q.at : r.at, rough: !q && r.rough };
  });
  drawMap([...(T ? tramMap() : trainMap()), ...extra], seen);
  if (!document.activeElement?.closest?.('#active select')) $('active').replaceChildren(...[...near, ...far].map(r => { const n = T ? tramCard(r, now) : reportCard(r, now); n.id = 's-' + r.id; return n; }));
  $('earlier').replaceChildren(...(old.length ? [el('h3', { textContent: 'Earlier today' }), el('ul', { className: 'log' }, ...old.map(r => row(r.at, T ? tramTitle(r) : r.kind === 'line' ? `${r.line} line${r.toward !== null ? ` to ${name(r.toward)}` : ''}` : r.toward !== null ? `${name(r.station)} to ${name(r.toward)}` : name(r.station), (T ? tram.hits(trams, r, myTrams) : c.linesHit(tt, r, mine)).length > 0, r.rough)))] : shown.length ? [] : [el('p', { className: 'empty', textContent: `No ${T ? 'tram' : 'train'} sightings yet today. They stay here until midnight, then in History.` })]));
  $('posts').replaceChildren(posts.length ? el('ul', { className: 'log' }, ...[...posts].sort((a, b) => b.at - a.at).map(p => { const v = c.otherVehicle(p.text, p.at); return row(p.at, v ? `${v}: ${p.text}` : p.text, false, p.rough); })) : el('p', { className: 'empty', textContent: 'Nothing received yet today. Posts appear here as Facebook notifies this phone, or when you tap 📍 on the group in Switchboard. They clear at midnight, but sightings are kept in History.' }));
  $('foot').textContent = `${tt.built === 'sample' ? 'Sample timetable, not real trains.' : `Timetable from ${tt.built}.`} ${c.covers(tt, now) ? '' : 'It has run out, so trains can’t be matched until it updates. '}Trains follow the timetable and trams their usual running times, not live delays. Source: Department of Transport and Planning, Victoria, CC BY 4.0. Not affiliated with PTV, Metro, Yarra Trams or Myki.`;
  alerts.forEach(a => notify(a, now)); phone(); if (!$('history').hidden && !$('history').contains(document.activeElement)) drawHistory();
}
// "4h ago" is right to within half an hour, so say it to the nearest half hour.
const about = at => `~${c.clock(Math.round(at / (30 * c.MIN)) * 30 * c.MIN).replace(':00', '')}`;
const row = (at, text, strong, rough) => el('li', { className: strong ? 'near' : '' }, el('time', { textContent: rough ? about(at) : c.clock(at) }), el('span', { textContent: text }));
function phone() {
  const box = $('phone');
  if (native) {
    const on = native.listening(), any = native.lastFacebook?.() || 0, grp = native.lastGroup?.() || 0, log = (() => { try { return JSON.parse(native.notificationLog?.() || '[]'); } catch { return []; } })(), sig = [on, any, grp, log.length, log[0]?.time].join();
    if (box.dataset.s === sig || box.contains(document.activeElement)) return; box.dataset.s = sig;
    const ago = t => { const w = c.wallNow(new Date(t)); return `${c.clock(w)}${w < c.today(c.wallNow()) ? ' on an earlier day' : ' today'}`; };
    const g = el('input', { value: native.groupName(), placeholder: 'Type the group’s name', onchange: () => { native.setGroupName(g.value); box.dataset.s = ''; } });
    box.replaceChildren(...[el('p', { textContent: !on ? 'Not connected. Let the app read notifications and it will pick up posts by itself.' : any ? 'Connected.' : 'Listening, but no Facebook notification has arrived yet.' }),
      on && native.lastFacebook ? el('ul', { className: 'log' }, el('li', {}, el('span', { textContent: 'Last Facebook notification' }), el('span', { textContent: any ? ago(any) : 'none yet' })), el('li', {}, el('span', { textContent: native.groupName() ? 'Last post from your group' : 'Last inspector post' }), el('span', { textContent: grp ? ago(grp) : 'none yet' }))) : null,
      on && native.notificationLog ? el('details', { className: 'more', open: open.has('log'), ontoggle: e => { e.target.open ? open.add('log') : open.delete('log'); } }, el('summary', { textContent: `What Facebook has sent this phone (${log.length})` }),
        log.length ? el('ul', { className: 'log' }, ...log.map(x => { const w = c.wallNow(new Date(x.time)); return el('li', { className: x.result === 'kept' ? 'near' : '' }, el('time', { textContent: c.clock(w) }), el('span', { textContent: `${x.text} (${x.result === 'kept' ? 'used' : 'not from your group'})` })); })) : null,
        el('p', { className: 'hint', textContent: 'If a post isn’t in this list, Facebook didn’t send it. This list stays on your phone.' })) : null,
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
const pickedOnly = { month: null, date: null, day: null, hour: null, station: null }, DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], hourName = h => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
let showing = 50, importNote = '';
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
const longDate = d => new Date(d).toLocaleDateString('en-AU', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), monthName = (m, o = { month: 'long', year: 'numeric' }) => new Date(m).toLocaleDateString('en-AU', { timeZone: 'UTC', ...o });
const timeText = e => !e.day ? e.rough ? about(e.at) : c.clock(e.at) : c.bareTime(e.text) ? `${c.bareTime(e.text)} am or ${c.bareTime(e.text)} pm` : 'Time not known';
function timeNote(e) {
  const b = c.bareTime(e.text), out = [];
  if (b && !e.day && e.imported) out.push(`The post said ${b} without am or pm. Taken as the afternoon.`);
  if (e.day && b) out.push('The post didn’t say am or pm, so it counts under both.');
  if (e.day && !b) out.push(`Facebook gave only the ${c.weekOnly(e) ? 'week' : 'day'}, and the post doesn’t say a time.`);
  if (e.day === 'about' && !c.weekOnly(e)) out.push('The date could be a day out.');
  return out.join(' ');
}
const photoNote = x => x.photo ? el('p', { className: 'quote', textContent: `The photo’s sign says ${x.photo}.` }) : null;
let calYear = null;
// A year of months. Tap a month for its dates, then a date for what was seen that day.
function drawCalendar(found) {
  const box = $('h-cal'), { months, dates, vague } = c.calendar(found), keys = [...months.keys()].sort((a, b) => a - b); box.hidden = !keys.length && pickedOnly.month === null; if (box.hidden) return;
  const year = m => new Date(m).getUTCFullYear(), M = pickedOnly.month, pick = (month, date) => { pickedOnly.month = month; pickedOnly.date = date; showing = 50; drawHistory(); };
  const bar = (text, back, next, up) => el('div', { className: 'cal-bar' }, el('button', { textContent: '‹', ariaLabel: 'Earlier', disabled: !back, onclick: back }), up ? el('button', { className: 'up', textContent: text, ariaLabel: `${text}. Back to the whole year`, onclick: up }) : el('strong', { textContent: text }), el('button', { textContent: '›', ariaLabel: 'Later', disabled: !next, onclick: next }));
  if (M === null) {
    const years = [...new Set(keys.map(year))]; if (!years.includes(calYear)) calYear = years.at(-1);
    const i = years.indexOf(calYear), go = y => y && (() => { calYear = y; drawHistory(); }), items = Array.from({ length: 12 }, (_, k) => { const v = Date.UTC(calYear, k, 1); return { v, n: months.get(v) || 0 }; }), top = Math.max(...items.map(x => x.n));
    const chart = el('div', { className: 'bars' }, ...items.map(x => { const b = el('button', { disabled: !x.n, title: `${monthName(x.v)}: ${plural(x.n, 'sighting')}`, ariaLabel: `${monthName(x.v)}, ${plural(x.n, 'sighting')}`, onclick: () => pick(x.v, null) }, el('span', { className: 'n', textContent: x.n || '' }), el('i'), el('span', { className: 'l', textContent: monthName(x.v, { month: 'short' }) })); b.style.setProperty('--v', x.n / top); return b; }));
    box.replaceChildren(el('h2', { textContent: 'When they came' }), el('p', { className: 'hint', textContent: 'Tap a month to see its dates.' }), bar(String(calYear), go(years[i - 1]), go(years[i + 1])), chart); return;
  }
  const at = keys.filter(k => k < M).at(-1), after = keys.find(k => k > M), days = (Date.UTC(year(M), new Date(M).getUTCMonth() + 1, 1) - M) / c.DAY, all = Array.from({ length: days }, (_, k) => M + k * c.DAY), top = Math.max(1, ...all.map(d => dates.get(d) || 0)), today = c.today(c.wallNow());
  const grid = el('div', { className: 'cal' }, ...DAYS.map(d => el('span', { textContent: d })), ...Array.from({ length: c.weekday(M) }, () => el('span')), ...all.map((d, k) => {
    const n = dates.get(d) || 0, on = pickedOnly.date === d, b = el('button', { className: `${on ? 'on' : ''}${d === today ? ' today' : ''}`, disabled: !n && !on, ariaLabel: `${longDate(d)}, ${plural(n, 'sighting')}`, onclick: () => pick(M, on ? null : d) }, el('b', { textContent: k + 1 }), n ? el('small', { textContent: n }) : '');
    b.setAttribute('aria-pressed', on); if (n) b.style.setProperty('--h', `${Math.round(14 + 36 * n / top)}%`); return b;
  }));
  const w = vague.get(M) || 0;
  box.replaceChildren(el('h2', { textContent: 'When they came' }), el('p', { className: 'hint', textContent: pickedOnly.date === null ? 'Tap a date to see what was reported. The small number is how many sightings.' : 'Tap the date again for the whole month.' }), bar(monthName(M), at !== undefined && (() => pick(at, null)), after !== undefined && (() => pick(after, null)), () => { calYear = year(M); pick(null, null); }), grid,
    w ? el('p', { className: 'hint', textContent: `${plural(w, 'more sighting')} around this month ${w === 1 ? 'has' : 'have'} no exact date, because Facebook only gave the week.` }) : '', el('div', { className: 'links' }, el('button', { textContent: 'Back to all months', onclick: () => { calYear = year(M); pick(null, null); } })));
}
function drawHistory() {
  const sel = $('h-line'), T = mode === 'tram'; $('h-line-title').textContent = T ? 'Route' : 'Line';
  if (sel.dataset.mode !== mode) {
    sel.replaceChildren(); sel.dataset.mode = mode; Object.keys(pickedOnly).forEach(k => { pickedOnly[k] = null; });
    const all = T ? trams.map(x => [`Tram ${x.route}`, `${x.route}: ${x.name}`]) : tt.routes.map((_, k) => k).filter(k => c.lineStops(tt, k).length > 2).sort((a, b) => lineName(a).localeCompare(lineName(b))).map(k => [tt.routes[k].name, lineName(k)]);
    sel.append(el('option', { value: 'mine', textContent: T ? 'My routes' : 'My lines' }), el('option', { value: '', textContent: T ? 'All routes' : 'All lines' }), ...all.map(([value, textContent]) => el('option', { value, textContent })));
    sel.value = (T ? myTrams : mine).length ? 'mine' : '';
  }
  const every = everything().filter(e => (e.mode || 'train') === mode), now = c.wallNow(), days = +$('h-period').value || 0, base = { lines: sel.value === 'mine' ? T ? myTrams.map(x => `Tram ${x}`) : mine.map(k => tt.routes[k].name) : sel.value ? [sel.value] : [], where: $('h-where').value, text: $('h-text').value, since: days ? c.today(now) - (days - 1) * c.DAY : 0 };
  // Flinders Street is a walk underground from Town Hall, so it counts for lines through there.
  if (!T && base.lines.length) base.near = tt.stations.filter((s, i) => { const o = c.joined(tt, i); return o !== null && c.linesAt(tt, o).some(k => base.lines.includes(tt.routes[k].name)); });
  const own = $('h-period').value === 'dates', date = id => $(id).value ? Date.parse($(id).value + 'T00:00:00Z') : 0; document.querySelectorAll('.h-dates').forEach(x => { x.hidden = !own; });
  if (own) { base.since = date('h-from'); base.until = date('h-to') ? date('h-to') + c.DAY : 0; }
  $('h-note').textContent = importNote;
  const list = c.searchHistory(every, { ...base, ...pickedOnly });
  // Each chart ignores its own pick, so the other bars stay available to tap.
  const p = c.patterns(list), only = k => c.patterns(c.searchHistory(every, { ...base, ...pickedOnly, [k]: null }));
  drawCalendar(c.searchHistory(every, { ...base, ...pickedOnly, month: null, date: null }));
  const chips = [['month', m => pickedOnly.date === null ? monthName(m) : null], ['date', longDate], ['day', d => DAYS[d]], ['hour', hourName], ['station', x => x]].filter(([k, f]) => pickedOnly[k] !== null && f(pickedOnly[k]) !== null);
  $('h-picked').replaceChildren(...chips.map(([k, f]) => el('button', { textContent: `${f(pickedOnly[k])} ×`, onclick: () => { pickedOnly[k] = null; drawHistory(); } })));
  const box = $('h-patterns'); box.hidden = !p.total || pickedOnly.date !== null; // one date has no pattern
  if (p.total) {
    const byDay = only('day').days, byHour = only('hour').hours, used = byHour.map((n, h) => n ? h : -1).filter(h => h >= 0), a = Math.min(6, ...used), z = Math.max(21, ...used);
    box.replaceChildren(el('h2', { textContent: 'Patterns' }), el('p', { className: 'hint', textContent: `${p.total < 20 ? `Only ${plural(p.total, 'sighting')} so far, too few to trust a pattern yet. ` : ''}Counts what people reported, so busy times show up more. Tap a bar to filter.${list.some(e => c.hoursOf(e).length > 1) ? ' Ones that could be am or pm are counted under both times.' : ''}${p.timed < p.total ? ` ${p.timed} of ${p.total} have an exact time; for older posts Facebook often gives only the day.` : ''}` }),
      ...bars('Day of the week', byDay.map((n, v) => ({ n, v, label: DAYS[v] })), 'day'),
      ...bars('Time of day', byHour.map((n, v) => ({ n, v, label: v % 3 ? '' : hourName(v).replace(' ', ''), full: hourName(v) })).slice(a, z + 1), 'hour'),
      ...bars(T ? 'Most reported stops' : 'Most reported stations', only('station').stations.map(([v, n]) => ({ n, v, label: v })), 'station', true));
  }
  $('h-count').textContent = pickedOnly.date !== null ? longDate(pickedOnly.date) : every.length ? plural(list.length, `${mode} report`) : 'Nothing saved yet';
  const both = everything(), trains = both.filter(e => (e.mode || 'train') === 'train').length;
  $('h-both').textContent = both.length && pickedOnly.date === null ? `${plural(both.length, 'report')} saved in all: ${plural(trains, 'train')}, ${plural(both.length - trains, 'tram')}. Switch between them at the top.` : '';
  const rows = [], hiddenBy = base.lines.length ? c.searchHistory(every, { ...base, lines: [], ...pickedOnly }).length - list.length : 0; let day = null;
  if (hiddenBy > 0) rows.push(el('p', { className: 'hint', textContent: `${plural(hiddenBy, 'more report')} on other ${T ? 'routes' : 'lines'}${pickedOnly.date !== null ? ' that day' : ''}, hidden by your ${T ? 'route' : 'line'} filter.` }), el('div', { className: 'links' }, el('button', { textContent: T ? 'Show all routes' : 'Show all lines', onclick: () => { sel.value = ''; drawHistory(); } })));
  for (const e of list.slice(0, showing)) {
    const d = c.today(e.at) + (c.weekOnly(e) ? 1 : 0);
    if (d !== day) { day = d; if (pickedOnly.date === null) rows.push(el('h3', { textContent: c.weekOnly(e) ? `Within a few days of ${longDate(d)}` : longDate(d) })); }
    const what = T ? `${e.route ? `Tram ${e.route}` : 'Tram'}${/^Route /.test(e.station) ? '' : ` ${e.onTrain ? 'from' : 'at'} ${e.station}`}${e.toward ? ` to ${e.toward}` : ''}` : / line$/.test(e.station) ? `On a train on the ${e.station}${e.toward ? ` to ${e.toward}` : e.way === 'in' ? ' towards the city' : ''}` : e.train ? `On the ${c.clock(e.train.leaves)} from ${e.station} to ${e.train.to}` : e.onTrain ? `On a train at ${e.station}${e.toward ? ` to ${e.toward}` : e.way === 'in' ? ' towards the city' : e.way === 'out' ? ' away from the city' : ', direction not known'}` : `At ${e.station}`;
    rows.push(el('details', { className: 'past' }, el('summary', {}, el('time', { textContent: timeText(e) }), el('span', { textContent: what })),
      e.text ? el('p', { className: 'quote', textContent: `“${e.text}”` }) : '', el('p', { className: 'quote', textContent: `${T ? 'Routes' : 'Lines'}: ${e.lines.map(l => l.replace('Tram ', '')).join(', ') || 'not known'}${e.train ? '. Train is the likeliest match from the timetable' : ''}.` }),
      photoNote(e) || '', timeNote(e) ? el('p', { className: 'quote', textContent: timeNote(e) }) : '',
      e.reporters ? el('p', { className: 'quote', textContent: `Reported by ${e.reporters} ${e.reporters === 1 ? 'phone' : 'phones'}${e.own ? ', including yours' : ''}.` }) : '',
      e.own || !e.reporters ? el('div', { className: 'links' }, el('button', { textContent: e.reporters ? 'Take back my report' : 'Delete', onclick: () => { forget(e.own || e.id); drawHistory(); sync(); } })) : ''));
  }
  if (!rows.length) rows.push(el('p', { className: 'empty', textContent: every.length ? 'No sightings match those choices.' : cloud.on() ? cloudState === 'failed' ? 'Couldn’t reach the shared history. It will try again by itself.' : 'No sightings yet. Every one that anyone’s app picks up will appear here.' : 'Every sighting is saved here from now on, with its time, station and line. It stays on this phone.' }));
  if (list.length > showing) rows.push(el('div', { className: 'links' }, el('button', { textContent: 'Show more', onclick: () => { showing += 100; drawHistory(); } })));
  if (list.length) rows.push(el('div', { className: 'links' }, el('button', { textContent: 'Copy for a spreadsheet', onclick: async e => {
    const cell = v => { const t = String(v ?? '').replace(/[\t\n\r]+/g, ' '); return /^[=+\-@]/.test(t) ? `'${t}` : t; }, table = [['Date', 'Day', 'Time', 'Station or stop', 'On board', 'Train or tram', 'Lines', 'Post'], ...list.map(x => [new Date(x.at).toISOString().slice(0, 10), DAYS[c.weekday(x.at)], x.day ? timeText(x) : new Date(x.at).toISOString().slice(11, 16), x.station, x.onTrain ? 'Yes' : 'No', x.train ? `${c.clock(x.train.leaves)} to ${x.train.to}` : x.route ? `Tram ${x.route}` : '', x.lines.join(', '), x.text])];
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
document.querySelectorAll('.switch button').forEach(b => { b.onclick = () => { mode = b.dataset.mode; save('mode', mode); picking = false; showing = 50; render(); if (!$('history').hidden) drawHistory(); }; });
$('tab-now').onclick = () => view('now'); $('tab-history').onclick = () => view('history');
['h-line', 'h-period', 'h-where', 'h-from', 'h-to'].forEach(i => { $(i).onchange = () => { showing = 50; drawHistory(); }; }); $('h-text').oninput = () => { showing = 50; drawHistory(); };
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
$('read').onclick = () => { const n = take($('msg').value, c.wallNow(), false); $('note').textContent = n ? '' : 'No station, stop or tram route found in that. Add it by hand instead.'; drawDrafts(); };
$('manual').onclick = () => { drafts = mode === 'tram' ? [{ mode: 'tram', kind: 'stop', route: myTrams.length === 1 ? myTrams[0] : null, stop: null, to: null, at: c.wallNow(), text: '' }] : [{ kind: 'station', station: null, toward: null, way: null, at: c.wallNow(), text: '' }]; $('note').textContent = ''; drawDrafts(); };
const opened = Date.now();
// When the message reader improves, today's sightings from the group are read again. Ones you corrected are left alone.
const READER = 10;
function reread() {
  if (load('reader', 1) === READER || !trams.length) return;
  posts.forEach(p => { p.text = c.tidy(p.text); });
  const drop = new Set();
  for (const x of reports) {
    if (!x.auto || x.edited || x.pick || !x.text || x.photo) continue;
    const text = c.tidy(x.text), n = c.readMessages(text, x.at, tt.stations).map(q => c.settle(tt, q))[0];
    if (!n) { drop.add(x.id); continue; }
    if (x.rough && !n.timeSaid && n.kind === 'train') n.kind = 'station';
    Object.assign(x, { text, kind: n.kind, station: n.station, toward: n.toward, way: n.way, line: n.line });
  }
  for (const x of rides) if (x.auto && !x.edited) {
    if (c.unrelated(x.text || '')) drop.add(x.id);
    else if (!x.to && x.text) { const n = tram.parseTram(trams, x.text, x.at, tt.stations, tt.where); if (n?.to && n.route === x.route) { x.to = n.to; x.key = rideKey(x); } }
  }
  rides = rides.filter(x => !drop.has(x.id));
  // Tram posts used to be left out, so pick up today's.
  for (const p of posts) { const t = tram.parseTram(trams, p.text, p.at, tt.stations, tt.where); if (!t || t.vague || t.kind === 'question' || !(t.stop || t.route)) continue; if (p.rough && !t.timeSaid) { t.rough = true; if (t.kind === 'moving') t.kind = 'stop'; } rides.filter(x => x.auto && !x.edited && x.text === t.text && Math.abs(x.at - t.at) < 2 * c.MIN && rideKey(x) !== rideKey(t)).forEach(x => drop.add(x.id)); addRide({ ...t, auto: true }); reports.filter(x => x.auto && !x.edited && c.tidy(x.text || '') === p.text).forEach(x => drop.add(x.id)); }
  reports = reports.filter(x => !drop.has(x.id)); past = past.filter(e => !drop.has(e.id)); save('reader', READER); store();
}
// Reads older posts again when the reader improves, a few at a time so the app doesn't freeze.
const looksTram = e => e.mode !== 'tram' && Boolean(e.text) && tram.signs(trams, e.text).length > 0;
async function rereadOld() {
  if (load('oldreader', 1) === READER || !trams.length) return;
  const todo = past.filter(e => e.text && (looksTram(e) || e.imported) && (looksTram(e) || e.day || c.otherVehicle(e.text, e.at) || /\blines?\b/i.test(e.text) || c.bareTime(e.text))).map(e => e.id);
  for (let i = 0; i < todo.length; i++) {
    const e = past.find(x => x.id === todo[i]); if (!e) continue;
    const n = readOld({ text: e.text, end: e.at, day: e.slack > 2 * c.DAY ? 'week' : e.day || '', rough: e.rough || Boolean(e.day) });
    if (!n && c.otherVehicle(e.text, e.day ? null : e.at)) { if (e.shared && sharing()) save('undo', [...load('undo', []), e.shared]); past = past.filter(x => x !== e); continue; } // it was a bus or V/Line
    if (n?.mode === 'tram' && e.mode !== 'tram') { // it was a tram all along
      if (e.shared && sharing()) save('undo', [...load('undo', []), e.shared]); past[past.indexOf(e)] = { ...n, id: e.id, ...(!e.imported && { imported: undefined }) }; continue;
    }
    if (n && (n.mode || 'train') === (e.mode || 'train')) {
      if (e.shared && sharing() && (n.at !== e.at || n.station !== e.station || Boolean(n.day) !== Boolean(e.day))) { save('undo', [...load('undo', []), e.shared]); delete e.shared; }
      if (!n.day) delete e.day; Object.assign(e, n, { id: e.id });
    }
    if (i % 10 === 9) await new Promise(q => setTimeout(q));
  }
  past.sort((a, b) => a.at - b.at); save('oldreader', READER); save('history', past); if (!$('history').hidden) drawHistory();
}
async function start() {
  updates();
  try { const res = await fetch('timetable.json'); if (!res.ok) throw 0; tt = await res.json(); }
  catch { $('headline').textContent = 'Couldn’t load train times'; $('sub').textContent = 'Check your connection, then reopen the app.'; return; }
  try { const res = await fetch('trams.json'); trams = res.ok ? await res.json() : []; } catch { trams = []; }
  mode = trams.length ? load('mode', 'train') : 'train'; document.querySelectorAll('.switch').forEach(x => { x.hidden = !trams.length; });
  rides = load('rides', []); myTrams = load('tramlines', []).filter(x => tram.routeOf(trams, x) || !trams.length);
  const cut = c.wallNow() - 2 * c.DAY;
  reports = load('reports', []).map(r => ({ ...r, station: ix(r.station), toward: r.toward === null ? null : ix(r.toward) })).filter(r => r.station !== null && r.at > cut);
  posts = load('posts', []); past = load('history', []); shared = new Map(load('shared', []).map(x => [x.id, x]));
  // Which lines a station is on can change with the timetable, so saved sightings at a station are brought up to date.
  for (const e of past) { const i = ix(e.station); if (e.mode !== 'tram' && !e.onTrain && i !== null) e.lines = c.linesFrom(tt, i, ix(e.toward)).map(k => tt.routes[k].name); }
  mine = load('lines', []).map(n => tt.routes.findIndex(r => r.name === n)).filter(k => k >= 0); tellPhone();
  reread();
  for (const k in told) if (told[k] < Date.now() - c.DAY) delete told[k];
  render(); pull(); drawDrafts(); remember(); if (!$('history').hidden) drawHistory(); await rereadOld(); sync(); setInterval(() => { if (!document.hidden) sync(); }, 5 * 60000);
  navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear the history
  setInterval(render, 15000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (Date.now() - opened > 30 * 60000 && !drafts.length && !$('msg').value) { location.reload(); return; } pull(); render(); updates(); sync(); });
}
start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
