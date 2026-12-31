// Reads inspector messages and matches them to timetabled trains. No browser APIs, so it is testable in Node.
// "Wall" times are Melbourne clock times stored as if they were UTC milliseconds.
export const MIN = 60000, DAY = 86400000;
const CITY = new Set(['flinders street', 'southern cross', 'flagstaff', 'melbourne central', 'parliament', 'town hall', 'state library']);
const ALIASES = {
  'flinders st': 'flinders street', flinders: 'flinders street', 'spencer street': 'southern cross', 'spencer st': 'southern cross',
  'southern x': 'southern cross', 'melb central': 'melbourne central', parli: 'parliament', jolimont: 'jolimont mcg', dandy: 'dandenong', 'north melb': 'north melbourne',
  'glenhuntly': 'glen huntly', 'mckinnon': 'mckinnon', 'mt waverley': 'mount waverley', 'st albans': 'st albans', 'box hill': 'box hill'
};
export const INSPECTOR = /\b(ins?pe[ck]t[eo]rs?|insp[a-z]{3,6}rs?|authori[sz]ed officers?|a\.?o\.?s|ticket(ing)? (officers?|people|guys|checkers?)|ticket checks?|ticketies|(\d+|two|three|four|few|some|more) officers?|officers|\d+ dogs|checking (tickets|mykis?))\b/i;
const norm = s => s.toLowerCase().replace(/[’']/g, '').replace(/\bmount\b/g, 'mount').replace(/[^a-z0-9: .]+/g, ' ').replace(/\s+/g, ' ').trim();

export function wallNow(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(d).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}
export const clock = w => { const d = new Date(w), h = d.getUTCHours(); return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const dayStart = w => Math.floor(w / DAY) * DAY;
const dateKey = w => new Date(w).toISOString().slice(0, 10).replace(/-/g, '');

export function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return 99;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return row[b.length];
}
// Everyday words close enough to a station name to be mistaken for one.
const NOT_STATIONS = new Set('station stations officers inspector inspectors another platform heading waiting careful morning evening outside getting western eastern southern northern service services moving coming towards checking tickets regents general'.split(' '));
const SMALL = new Set('at to on in of the a an and is are was by from near now off out for just'.split(' '));

export function findStations(text, stations) {
  const words = norm(text).split(' ').map(w => w.replace(/^[.:]+|[.:]+$/g, '')).filter(Boolean);
  const byName = new Map(stations.map((s, i) => [norm(s), i]));
  for (const [a, n] of Object.entries(ALIASES)) if (byName.has(n) && !byName.has(a)) byName.set(a, byName.get(n));
  // "at Richmond" must not be read as a misspelt "East Richmond".
  const holdsExact = g => g.some((_, a) => g.some((_, b) => b >= a && b - a + 1 < g.length && byName.has(g.slice(a, b + 1).join(' '))));
  const found = [];
  for (let i = 0; i < words.length;) {
    let hit = null;
    for (let n = Math.min(3, words.length - i); n && !hit; n--) {
      const g = words.slice(i, i + n).join(' ');
      if (byName.has(g)) {
        // "Officer" is a station and also half of "authorised officer".
        if (g === 'officer' && !/^(at|to|from|near|towards|leaving)$/.test(words[i - 1] || '')) continue;
        hit = { station: byName.get(g), n, exact: true };
      } else if (g.length >= 6 && !words.slice(i, i + n).some(w => NOT_STATIONS.has(w) || SMALL.has(w)) && !holdsExact(words.slice(i, i + n))) {
        const max = g.length >= 9 ? 2 : 1; let best = max + 1, tie = false;
        for (const [name, idx] of byName) if (name.length >= 6) {
          const d = distance(g, name, max);
          if (d < best) { best = d; hit = { station: idx, n, exact: false }; tie = false; } else if (d === best && hit && hit.station !== idx) tie = true;
        }
        if (tie) hit = null;
      }
    }
    if (hit) { found.push({ ...hit, after: words[i + hit.n], before: words.slice(Math.max(0, i - 4), i).join(' ') }); i += hit.n; } else i++;
  }
  return found;
}

export function findTime(text, ref) {
  const t = text.toLowerCase();
  let m = t.match(/\b(\d{1,3})\s*(?:m|mins?|minutes?)\s+ago\b/);
  if (m) return { at: ref - m[1] * MIN, said: true };
  if (/\bhalf an hour ago\b/.test(t)) return { at: ref - 30 * MIN, said: true };
  m = t.match(/\b(\d{1,2})[:.](\d{2})\s*([ap])?\.?m?\b/) || t.match(/\b(\d{1,2})()\s*([ap])\.?m\b/) || t.match(/\b([01]\d|2[0-3])([0-5]\d)\b()/);
  if (!m) return { at: ref, said: false };
  let h = +m[1]; const min = +(m[2] || 0), ap = m[3];
  if (h > 23 || min > 59) return { at: ref, said: false };
  let hours = [h];
  if (ap && h <= 12) hours = [h % 12 + (ap === 'p' ? 12 : 0)]; else if (h >= 1 && h <= 12 && !/^0/.test(m[1])) hours = [h % 12, h % 12 + 12];
  const options = hours.flatMap(x => [-1, 0, 1].map(d => dayStart(ref) + d * DAY + (x * 60 + min) * MIN));
  // Reports are about now or the recent past; allow a little of the near future.
  const ok = options.filter(o => o <= ref + 45 * MIN).sort((a, b) => b - a);
  return { at: ok[0], said: true };
}

/** Facebook's own buttons and boxes sometimes come along with a post's text. */
export const tidy = t => t.replace(/\s*\b(write a comment|comment as|answer as|reply as)\b[\s\S]*$/i, '').trim();
/** Lost property and the like: names a tram or station, but isn't about inspectors. */
export const unrelated = t => !INSPECTOR.test(t) && /\b(lost|missing|stolen|misplaced|any ?one (find|found|seen (a|my))|has any ?one found|left (my|a|his|her|our) \w+|handed in|lost property|for sale|selling)\b/i.test(t);
/** "Tram 86" for a post about a tram or bus, or null when it's about trains. */
export function otherVehicle(text, ref = null) {
  if (/\bv\s?\/?\s?line\b/i.test(text)) return 'V/Line';
  // "On the 469" is a bus. "On the 513" could be the 5:13 train, unless it's nowhere near 5:13.
  const no = text.toLowerCase().match(/\b(?:on|on the|on a|got on|catching the)\s+(\d{3})\b(?!\s*(?:[:.]\d|am|pm|train|service|people|metro))/)?.[1];
  if (no && +no >= 150 && !/\btram\b/i.test(text)) {
    const min = no % 100, h = Math.floor(no / 100), near = ref === null || [h, h + 12].some(x => { const d = Math.abs((ref - dayStart(ref)) / MIN - x * 60 - min); return Math.min(d, 1440 - d) <= 60; });
    if (min > 59 || !near) return `Bus ${no}`;
  }
  const t = norm(text), m = t.match(/\b(tram|bus)(es|s)?\b/) || (/\b(route|rt) \d{1,3}\b/.test(t) ? [0, 'tram'] : null);
  if (!m || /\b(train|station|platform|metro)s?\b/.test(t)) return null;
  const u = t.replace(/\bstop (no |number )?\d{1,3}\w?\b/g, 'stop'), n = u.match(/\b(\d{1,3})\w? (tram|bus)/) || u.match(/\b(?:tram|bus|route|rt|number|no) (?:route |number |no )?(\d{1,3})\b/);
  return (m[1] === 'tram' ? 'Tram' : 'Bus') + (n ? ' ' + n[1] : '');
}

const LINES = Object.fromEntries(['Alamein', 'Belgrave', 'Craigieburn', 'Cranbourne', 'Pakenham', 'Sunbury', 'Frankston', 'Glen Waverley', 'Hurstbridge', 'Lilydale', 'Mernda', 'Sandringham', 'Upfield', 'Werribee', 'Williamstown', 'Stony Point', 'Flemington Racecourse'].map(n => [n.toLowerCase(), n]).concat([['east pakenham', 'Pakenham'], ['watergardens', 'Sunbury']]));

export function parseMessage(text, ref, stations, vague = false) {
  const t = norm(text), found = findStations(text, stations), time = findTime(text, ref);
  const mentions = INSPECTOR.test(text);
  // "Pakenham line" names a line, not the station.
  // People also say a station's name for its line, as in "Mount Waverley line"; then the station is the best clue to where.
  const isLine = f => LINES[norm(stations[f.station])], named = found.filter(f => (f.after === 'line' || f.after === 'lines') && isLine(f)), line = named.length ? isLine(named[0]) : null, nickname = !line && found.some(f => f.after === 'line' || f.after === 'lines');
  if (named.length) found.splice(0, found.length, ...found.filter(f => !named.includes(f)));
  let place = null, toward = null;
  const strong = /\b(towards?|heading( to)?|headed( to)?|bound for|direction)( the)?$/, weak = /\b(to|going|into)( the)?$/;
  for (const f of found) {
    if (strong.test(f.before) || (weak.test(f.before) && place !== null)) toward ??= f.station; else place ??= f.station;
  }
  // On a line, "going to Glen Waverley" is where the train is headed, never where they are.
  if (line && toward === null && found.length === 1 && (strong.test(found[0].before) || weak.test(found[0].before))) { toward = place; place = null; }
  // "From A to B" puts the start first; "to B from A" does not.
  const from = found.find(f => /\b(from|at|near|left|leaving|departed|passed|boarded at)( the)?$/.test(f.before));
  if (from && from.station !== place) { toward ??= place; place = from.station; }
  const lineOnly = line !== null && place === null;
  if (place === null && toward !== null && !lineOnly) { place = toward; toward = null; }
  if (toward === place) toward = null;
  let way = null;
  if (/\b(city ?bound|inbound|(to|towards?|into|heading|headed) (the )?(city|cbd))\b/.test(t)) way = 'in';
  else if (/\b(outbound|(from|leaving|out of|away from) (the )?(city|cbd))\b/.test(t)) way = 'out';
  const onTrain = way !== null || toward !== null || /\b(on (the|a|my|board|this)?\s*(\d\S* )?(\w+ )?train|got on|getting on|hopped on|boarded|boarding|on board|(inside|in) (the |a )?(train|carriage)|carriage|heading|headed|went to|going to|coming to|just left|departed)\b/.test(t);
  // "Werribee line left Southern Cross" is about a train, not people walking off.
  let kind = onTrain || (line && from && /\b(left|leaving)( the)?$/.test(from.before)) ? 'train' : 'station';
  if (/\b(all clear|clear now|no (more )?(inspectors?|aos?|one)|(theyre|they are|inspectors|now) gone|coast is clear)\b/.test(t)) kind = 'clear';
  else if (/\?/.test(text) && /\b(any|anyone|are there|is there|where|what about|hows|how is|seen)\b/.test(t)) kind = 'question';
  // Only the line is known: the station of the same name stands in, and kind 'line' says not to take it literally.
  if (lineOnly) { place = stations.findIndex(s => norm(s) === line.toLowerCase()); if (place < 0) place = null; else if (kind === 'station' || kind === 'train') kind = 'line'; }
  if (unrelated(text)) kind = 'question';
  if (kind !== 'question' && otherVehicle(text, vague ? null : ref)) kind = 'other';
  // "3 AOs on the 513, got off at Coburg station": now they're at Coburg, however they came.
  const off = found.find(f => /\b(got|get|getting|hopped|jumped) off (at|in)( the)?$/.test(f.before) && !/\b(i|ive|we|me)\b/.test(f.before));
  if (off && ['train', 'station', 'other'].includes(kind)) { kind = 'station'; place = off.station; toward = null; way = null; }
  return { kind, station: place, toward, way, line, nickname, at: time.at, timeSaid: time.said, mentions, guessed: found.some(f => !f.exact), text: text.trim() };
}

// Splits text copied from Facebook into messages, using "12m Like Reply" lines as ages.
export function splitMessages(raw, ref) {
  const out = []; let nextAge = null;
  const age = m => m[1] * ({ m: 1, h: 60, d: 1440 }[m[2][0]]) * MIN;
  for (const line of raw.split(/\n+/).map(s => s.trim()).filter(Boolean)) {
    let m = line.match(/^(\d{1,2})\s?(mins?|m|hrs?|h|d)\b(.*)$/i);
    if (m && /^[\s·.]*((like|reply|share|edited|follow)[\s·.]*)*$/i.test(m[3])) {
      m[2] = m[2].toLowerCase();
      if (/like|reply/i.test(m[3]) && out.length) out[out.length - 1].ref = ref - age(m); else nextAge = age(m);
      continue;
    }
    if (/^(like|reply|share|comment|follow|write a comment.*|\d+ (comments?|likes?|repl(y|ies)))$/i.test(line)) continue;
    out.push({ text: line, ref: nextAge === null ? ref : ref - nextAge }); nextAge = null;
  }
  return out;
}
export function readMessages(raw, ref, stations) {
  return splitMessages(raw, ref).map(m => parseMessage(m.text, m.ref, stations)).filter(r => r.station !== null && r.kind !== 'question' && r.kind !== 'other');
}

/* Timetable: { stations:[name], routes:[{name,color}], patterns:[[station]], offsets:[[minutes]], days:{yyyymmdd:[service]}, trips:[[route,service,pattern,offset,startMinute]] } */
export function runsAt(tt, station, from, to) {
  const res = [];
  for (let d = -1; d <= 0; d++) {
    const base = dayStart(to) + d * DAY, active = new Set(tt.days[dateKey(base)] || []);
    if (!active.size) continue;
    tt.trips.forEach((tr, id) => {
      if (!active.has(tr[1])) return;
      const pat = tt.patterns[tr[2]], off = tt.offsets[tr[3]];
      for (let i = pat.indexOf(station); i >= 0; i = pat.indexOf(station, i + 1)) {
        const at = base + (tr[4] + off[i]) * MIN;
        if (at < from || at > to) continue;
        const stops = pat.map((s, k) => ({ s, at: base + (tr[4] + off[k]) * MIN })), nx = tt.next?.[id], on = nx === undefined ? null : tt.trips[nx];
        // The same train carrying on as another line.
        if (on) tt.patterns[on[2]].forEach((s, k) => { if (k) stops.push({ s, at: base + (on[4] + tt.offsets[on[3]][k]) * MIN }); });
        res.push({ id, base, i, at, route: tr[0], then: on ? on[0] : null, stops });
      }
    });
  }
  return res;
}
const isCity = (tt, s) => CITY.has(norm(tt.stations[s]));
function goesIn(tt, run) { return run.stops.slice(run.i + 1).some(x => isCity(tt, x.s)); }
export function covers(tt, w) { return Boolean(tt.days[dateKey(w)]); }

/** Every train on a line that was running at a moment, heading the right way if that's known. */
function trainsOnLine(tt, r) {
  const seen = new Map(), stops = new Set(tt.routes.flatMap((t, k) => t.name === r.line ? lineStops(tt, k) : []));
  for (const s of stops) for (const x of runsAt(tt, s, r.at - 25 * MIN, r.at + 25 * MIN)) if (tt.routes[x.route].name === r.line && !seen.has(x.id + '|' + x.base)) {
    const own = tt.patterns[tt.trips[x.id][2]].length, end = x.stops[own - 1].at; if (x.stops[0].at > r.at + 0.5 * MIN || end < r.at - MIN) continue;
    let i = 0; while (i < own - 1 && x.stops[i + 1].at <= r.at) i++;
    seen.set(x.id + '|' + x.base, { ...x, i, at: x.stops[0].at });
  }
  let runs = [...seen.values()];
  if (r.toward !== null && r.toward !== undefined) runs = runs.filter(x => x.stops.slice(x.i + 1).some(y => y.s === r.toward));
  if (r.way) runs = runs.filter(x => goesIn(tt, x) === (r.way === 'in'));
  return runs.sort((a, b) => a.at - b.at);
}
/** "Mount Waverley line": when only one line runs through a station, that's the line they mean. */
export function settle(tt, r) {
  if (!r.nickname || r.kind === 'clear' || r.station === null) return r;
  const on = linesAt(tt, r.station); if (on.length !== 1) return r;
  const line = tt.routes[on[0]].name, i = tt.stations.findIndex(s => norm(s) === line.toLowerCase()); if (i < 0 || !['station', 'train'].includes(r.kind)) return r;
  return { ...r, kind: 'line', line, station: i };
}
export function matchTrains(tt, r, { before = 6, after = 15 } = {}) {
  if (r.kind === 'line') return r.rough ? [] : trainsOnLine(tt, r);
  if (r.station === null) return [];
  let runs = runsAt(tt, r.station, r.at - before * MIN, r.at + after * MIN).filter(x => r.arriving || x.i < x.stops.length - 1 || !r.toward);
  if (r.toward !== null) runs = runs.filter(x => x.stops.slice(x.i + 1).some(y => y.s === r.toward));
  if (r.way && !isCity(tt, r.station)) runs = runs.filter(x => goesIn(tt, x) === (r.way === 'in'));
  if (r.line) { const on = runs.filter(x => [x.route, x.then].some(k => k !== null && tt.routes[k].name === r.line)); if (on.length) runs = on; }
  // Trains just after the reported minute are a little likelier than ones that had already gone.
  runs.sort((a, b) => cost(a) - cost(b));
  function cost(x) { const d = (x.at - r.at) / MIN; return d < 0 ? -d * 1.4 : d; }
  return runs;
}
// The likeliest train for each direction still possible: one if the direction is known, otherwise one per way.
export function likely(tt, r) {
  if (r.kind !== 'train' && r.kind !== 'line') return [];
  const all = matchTrains(tt, r);
  if (r.pick) { const p = all.find(x => x.id === r.pick.id && x.base === r.pick.base); if (p) return [p]; }
  if (r.kind === 'line') return all;
  if (r.toward !== null || r.way) return all.slice(0, 1);
  const inn = all.find(x => goesIn(tt, x)), out = all.find(x => !goesIn(tt, x));
  return [inn, out].filter(Boolean).sort((a, b) => all.indexOf(a) - all.indexOf(b));
}
export function position(run, now) {
  const st = run.stops, last = st.length - 1;
  if (now >= st[last].at) return { state: 'done', i: last };
  let k = -1; while (k < last && st[k + 1].at <= now) k++;
  if (k < 0) return { state: 'before', i: 0 };
  return now - st[k].at < MIN / 2 ? { state: 'at', i: k } : { state: 'between', i: k, frac: (now - st[k].at) / Math.max(MIN, st[k + 1].at - st[k].at) };
}
export const STAY = 60 * MIN;
export function isActive(tt, r, reports, now) {
  if (r.kind === 'clear' || r.ended || r.at > now + 60 * MIN) return false;
  if (reports.some(c => c.kind === 'clear' && c.station === r.station && c.at >= r.at)) return false;
  const runs = likely(tt, r);
  if (runs.length) return runs.some(x => x.stops.at(-1).at > now);
  return now - r.at < STAY;
}
export const linesAt = (tt, station) => tt.routes.map((_, k) => k).filter(k => lineStops(tt, k).length > 2 && serves(tt, k).has(station));
/** Every station a line regularly uses. Trains can take different ways through the city, so one stopping pattern isn't enough. */
const served = new WeakMap();
export function serves(tt, route) {
  if (!served.has(tt)) {
    const all = tt.routes.map(() => 0), at = tt.routes.map(() => new Map());
    for (const t of tt.trips) { all[t[0]]++; for (const s of new Set(tt.patterns[t[2]])) at[t[0]].set(s, (at[t[0]].get(s) || 0) + 1); }
    served.set(tt, tt.routes.map((_, k) => new Set([...lineStops(tt, k), ...[...at[k]].filter(([, n]) => n >= all[k] * 0.1).map(([s]) => s)])));
  }
  return served.get(tt)[route] || new Set();
}
// Trains run straight through the Metro Tunnel between the Sunbury and the Pakenham and Cranbourne lines, so its stations are on all of them.
// The timetable ends each line partway along it.
const TUNNEL = ['Arden', 'Parkville', 'State Library', 'Town Hall', 'Anzac'];
function throughTunnel(tt, stops) {
  const ids = TUNNEL.map(n => tt.stations.indexOf(n)); if (!stops || ids.includes(-1) || stops[0] !== ids[3]) return stops;
  return [...(stops[1] === ids[4] ? ids.slice(0, 3) : stops[1] === ids[2] ? ids.slice(4) : []), ...stops];
}
/* Lines. Each is shown as its longest stopping pattern, running outwards from the city. */
const cache = new WeakMap();
export function lineStops(tt, route) {
  if (!cache.has(tt)) {
    const best = [];
    for (const t of tt.trips) { const p = tt.patterns[t[2]]; if (!best[t[0]] || p.length > best[t[0]].length) best[t[0]] = p; }
    cache.set(tt, best.map(p => p && throughTunnel(tt, isCity(tt, p[0]) || !isCity(tt, p.at(-1)) ? p : [...p].reverse())));
  }
  return cache.get(tt)[route] || [];
}
/** Which of the chosen lines (route numbers) a report matters to. */
/** Every way a train can run, counting it carrying on as another line: which stops, and where the second line starts. */
const ways = new WeakMap();
function allWays(tt) {
  if (!ways.has(tt)) {
    const m = new Map();
    tt.trips.forEach((t, id) => {
      const nx = tt.next?.[id], on = nx === undefined || nx === null ? null : tt.trips[nx], k = `${t[0]}|${t[2]}|${on ? `${on[0]}|${on[2]}` : ''}`;
      if (m.has(k)) m.get(k).n++; else m.set(k, { n: 1, route: t[0], then: on ? on[0] : null, split: tt.patterns[t[2]].length - 1, stops: on ? [...tt.patterns[t[2]], ...tt.patterns[on[2]].slice(1)] : tt.patterns[t[2]] });
    });
    ways.set(tt, { list: [...m.values()], found: new Map() });
  }
  return ways.get(tt);
}
/** Trains from one station to another: the lines they run as on the way, and the stops between. Null if none go direct. */
export function through(tt, a, b) {
  const w = allWays(tt), key = `${a}|${b}`; if (w.found.has(key)) return w.found.get(key);
  const count = new Map(); let total = 0, stops = [];
  for (const x of w.list) {
    const first = x.stops.indexOf(a), j = first < 0 ? -1 : x.stops.indexOf(b, first + 1); if (j < 0) continue;
    const i = x.stops.lastIndexOf(a, j - 1); // the last time through, for trains that come into the city and go out again
    total += x.n; if (j - i + 1 > stops.length) stops = x.stops.slice(i, j + 1);
    if (i < x.split) count.set(x.route, (count.get(x.route) || 0) + x.n);
    if (x.then !== null && j > x.split) count.set(x.then, (count.get(x.then) || 0) + x.n);
  }
  const out = total ? { lines: [...count].filter(([, n]) => n >= total * 0.05).map(([k]) => k).sort((p, q) => p - q), stops } : null;
  w.found.set(key, out); return out;
}
/** The lines a sighting at a station is about: the ones that go where they were heading, if the post says, or else all that stop there. */
export function linesFrom(tt, station, toward) {
  const t = toward === null || toward === undefined ? null : through(tt, station, toward); return t ? t.lines : linesAt(tt, station);
}
export function linesHit(tt, r, routes, now = -Infinity) {
  const runs = likely(tt, r);
  return routes.filter(k => {
    if (r.kind === 'line' && tt.routes[k].name === r.line) return true;
    if (r.kind === 'line' && !runs.length) return false;
    const on = serves(tt, k);
    if (!runs.length) return r.toward !== null && r.toward !== undefined && through(tt, r.station, r.toward) ? linesFrom(tt, r.station, r.toward).includes(k) : on.has(r.station);
    // Same line, or a train that shares a stretch of it ahead.
    return runs.some(x => x.route === k || x.then === k || new Set(x.stops.slice(x.i).filter(y => y.at >= now && on.has(y.s)).map(y => y.s)).size > 1);
  });
}
export function alertsFor(tt, reports, routes, now) {
  return reports.filter(r => isActive(tt, r, reports, now)).map(r => ({ key: r.id, report: r, lines: linesHit(tt, r, routes, now), runs: likely(tt, r).filter(x => x.stops.at(-1).at > now) }))
    .filter(a => a.lines.length).sort((a, b) => b.report.at - a.report.at);
}
export const today = w => dayStart(w);

/* History. Entries hold names, not numbers, so they outlive any one timetable. */
export function historyEntry(tt, r) {
  if (r.kind === 'clear' || r.station === null) return null;
  const n = i => tt.stations[i], runs = likely(tt, r), all = tt.routes.map((_, k) => k), train = runs.length === 1 ? runs[0] : null;
  return {
    id: r.id, at: r.at, station: r.kind === 'line' ? `${r.line} line` : n(r.station), toward: r.toward === null || r.toward === undefined ? null : n(r.toward), onTrain: r.kind === 'train' || r.kind === 'line', way: r.way || null, rough: Boolean(r.rough), text: r.text || '',
    lines: r.kind === 'train' && r.line ? [r.line] : linesHit(tt, r, all).map(k => tt.routes[k].name),
    train: train && { leaves: train.at, to: n(train.stops.at(-1).s), line: tt.routes[train.route].name }
  };
}
/** Several people often post the same sighting, so posts about one station within 20 minutes count once. */
export function distinct(entries) {
  const last = new Map(), days = new Map();
  // Ones with a known time go first, so a "sometime that day" one never replaces them.
  return [...entries].sort((a, b) => Boolean(a.day) - Boolean(b.day) || a.at - b.at).filter(e => {
    const d = `${e.mode}|${e.station}|${dayStart(e.at)}`, k = `${e.mode}|${e.station}`, p = last.get(k), seen = days.has(d);
    if (weekOnly(e)) return true; // only the week is known: another post, but no telling which day
    days.set(d, 1); if (e.day) return !seen;
    last.set(k, e.at); return p === undefined || e.at - p > 20 * MIN;
  });
}
export const weekday = w => (new Date(w).getUTCDay() + 6) % 7; // Monday first
export const hour = w => new Date(w).getUTCHours();
/** The hours a sighting belongs to: none if the time isn't known, both if the post says "7:15" without am or pm. */
export function hoursOf(e) {
  if (!e.day) return [hour(e.at)];
  const b = bareTime(e.text), h = b && parseInt(b, 10) % 12; return b ? [h, h + 12] : [];
}
export function searchHistory(entries, f = {}) {
  const words = norm(f.text || '').split(' ').filter(Boolean);
  return entries.filter(e => (!f.lines?.length || e.lines.some(l => f.lines.includes(l)) || f.near?.includes(e.station)) && (!f.where || (f.where === 'train') === e.onTrain) && (!f.since || e.at >= f.since) && (!f.until || e.at < f.until) && (f.month === null || f.month === undefined || monthStart(e.at) === f.month) && (f.date === null || f.date === undefined || (dayStart(e.at) === f.date && !weekOnly(e)))
    && (f.day === null || f.day === undefined || (e.day !== 'about' && weekday(e.at) === f.day)) && (f.hour === null || f.hour === undefined || hoursOf(e).includes(f.hour)) && (!f.station || e.station === f.station)
    && words.every(w => norm([e.station, e.toward, e.train?.to, e.text].filter(Boolean).join(' ')).includes(w))).sort((a, b) => b.at - a.at);
}
export const monthStart = w => { const d = new Date(w); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); };
/** Facebook only gave "2w", so the date itself isn't known. */
export const weekOnly = e => e.slack > 2 * DAY;
/** How many sightings each month and each date had, and how many are only known to the week. */
export function calendar(entries) {
  const months = new Map(), dates = new Map(), vague = new Map(), up = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  for (const e of distinct(entries)) { const m = monthStart(e.at); up(months, m); if (weekOnly(e)) up(vague, m); else up(dates, dayStart(e.at)); }
  return { months, dates, vague };
}
export function patterns(entries) {
  const one = distinct(entries), days = Array(7).fill(0), hours = Array(24).fill(0), at = new Map();
  for (const e of one) { if (e.day !== 'about') days[weekday(e.at)]++; if (!e.rough) for (const h of hoursOf(e)) hours[h]++; if (!/ line$/.test(e.station)) at.set(e.station, (at.get(e.station) || 0) + 1); }
  return { total: one.length, timed: one.filter(e => !e.rough && !e.day).length, days, hours, stations: [...at].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5) };
}
/** The time a post names, in minutes after midnight, or null. "4:37" has no am or pm, but hardly any trains run from 1 to 5 am, so 12 to 4 means the afternoon. */
export function clearTime(text) {
  const t = text.toLowerCase().replace(/\$\s*\d+([.:]\d+)?/g, ' '), m = t.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?m\b/);
  if (m && +m[1] >= 1 && +m[1] <= 12 && +(m[2] || 0) < 60) return (m[1] % 12 + (m[3] === 'p' ? 12 : 0)) * 60 + +(m[2] || 0);
  const n = t.match(/\b(1[3-9]|2[0-3]|0\d)[:.]([0-5]\d)\b/) || t.match(/\b(1[3-9]|2[1-3])([0-5]\d)\b/); if (n) return n[1] * 60 + +n[2];
  const h = t.match(BARE); return h && /^([1-4]|12)$/.test(h[1]) ? (h[1] % 12 + 12) * 60 + +h[2] : null;
}
const BARE = /(?<![\d.:])(\d|1[0-2])[:.]([0-5]\d)(?![\d.:]|\s*(km|%))/;
/** Any time the post writes without am or pm: "7:15". Null if it says which. */
export function bareTime(text) {
  const t = (text || '').toLowerCase().replace(/\$\s*\d+([.:]\d+)?/g, ' '); if (/\b\d{1,2}([:.]\d{2})?\s*[ap]\.?m\b/.test(t)) return null;
  const h = t.match(BARE); return h && +h[1] ? `${+h[1]}:${h[2]}` : null;
}
/** How far out the time could be, either way. */
export const slack = e => e.slack ?? (e.imported && !e.day && clearTime(e.text || '') !== null ? 26 * 60 * MIN : e.day ? 12 * 60 * MIN : e.rough ? 30 * MIN : 10 * MIN);
/** Two copies of the same words are one post only if they could have been posted at the same moment. Just under the full reach, as "1d" and "2d" touch but never overlap. */
export const couldBeSame = (a, b) => Math.abs(a.at - b.at) <= (slack(a) + slack(b)) * (Math.min(slack(a), slack(b)) > 60 * MIN ? 0.9 : 1);

/** The next train each way after a sighting at a station: the ones they could have caught. */
export function couldCatch(tt, r, window = 25) {
  const seen = new Set();
  return runsAt(tt, r.station, r.at - MIN, r.at + window * MIN).filter(x => x.i < x.stops.length - 1).sort((a, b) => a.at - b.at)
    .filter(x => { const k = `${x.route}|${x.stops.at(-1).s}`; return !seen.has(k) && seen.add(k); });
}
/** An earlier sighting that could be the same inspectors, with the train that fits both times. Null if no train does. */
export function sameGroup(tt, r, reports) {
  if (r.kind === 'clear' || r.kind === 'line' || r.rough) return null;
  let best = null;
  for (const e of reports) {
    if (e === r || e.kind === 'clear' || e.kind === 'line' || e.rough || e.station === r.station || e.at >= r.at || r.at - e.at > 90 * MIN) continue;
    for (const x of runsAt(tt, e.station, e.at - 2 * MIN, r.at)) {
      const there = x.stops.slice(x.i + 1).find(y => y.s === r.station); if (!there) continue;
      const late = (r.at - there.at) / MIN; // posted a little after they arrived
      if (late < -0.5 || late > 12) continue;
      const score = Math.abs(late - 2) + (r.at - e.at) / MIN / 30; if (!best || score < best.score) best = { from: e, run: x, arrives: there.at, score };
    }
  }
  return best;
}
// Joined underground, so inspectors at one can walk to the other.
const JOINED = [['melbourne central', 'state library'], ['flinders street', 'town hall']];
export function joined(tt, station) {
  const n = norm(tt.stations[station]), pair = JOINED.find(p => p.includes(n)), other = pair && pair.find(x => x !== n);
  const i = other ? tt.stations.findIndex(s => norm(s) === other) : -1; return i < 0 ? null : i;
}
/** What each line is exposed to now: on a train on that line, or at one of its stations and able to board. */
export function affected(tt, reports, now) {
  const out = new Map(), put = (k, v) => { const o = out.get(k); if (!o || v.level > o.level || (v.level === o.level && v.report.at > o.report.at)) out.set(k, v); };
  for (const r of reports) {
    if (!isActive(tt, r, reports, now)) continue;
    const runs = likely(tt, r).filter(x => x.stops.at(-1).at > now);
    if (r.kind === 'line') tt.routes.forEach((t, k) => { if (t.name === r.line && lineStops(tt, k).length > 2) put(k, { level: 3, report: r, runs }); });
    else if (runs.length) for (const x of runs) for (const k of new Set([x.route, x.then].filter(k => k !== null))) put(k, { level: runs.length === 1 ? 3 : 2, report: r, run: x });
    else {
      for (const k of linesFrom(tt, r.station, r.toward)) put(k, { level: 1, report: r });
      const via = joined(tt, r.station); if (via !== null) for (const k of linesAt(tt, via)) put(k, { level: 0, report: r, via });
    }
  }
  return out;
}
