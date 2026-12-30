// Reads messages about trams and follows them along their route. A stop is [name, number, lat, lon, minutes from the start].
import { distance, findTime, otherVehicle, unrelated, INSPECTOR, MIN, STAY } from './core.js';
const CITY = [-37.8136, 144.9631];
// Suburbs people name that have no train station of the same name. Rough centres are enough to pick a nearby stop.
const SUBURBS = { carlton: [-37.80, 144.967], 'carlton north': [-37.785, 144.972], 'north carlton': [-37.785, 144.972], fitzroy: [-37.80, 144.978], 'fitzroy north': [-37.784, 144.984], 'north fitzroy': [-37.784, 144.984], 'st kilda': [-37.864, 144.982], 'st kilda beach': [-37.8676, 144.9745], docklands: [-37.815, 144.946], 'south melbourne': [-37.833, 144.96], 'albert park': [-37.842, 144.955], 'port melbourne': [-37.836, 144.93], southbank: [-37.825, 144.964], bundoora: [-37.698, 145.06], kew: [-37.806, 145.03], 'north balwyn': [-37.794, 145.084], balwyn: [-37.812, 145.08], 'surrey hills': [-37.824, 145.099], 'vermont south': [-37.858, 145.183], burwood: [-37.85, 145.118], 'glen iris': [-37.856, 145.058], 'malvern east': [-37.877, 145.05], 'east malvern': [-37.877, 145.05], maribyrnong: [-37.773, 144.888], 'ascot vale': [-37.776, 144.916], 'airport west': [-37.712, 144.881], 'brunswick east': [-37.773, 144.979], 'east brunswick': [-37.773, 144.979], 'brunswick west': [-37.763, 144.943], 'coburg north': [-37.727, 144.963], 'east coburg': [-37.744, 144.978], thornbury: [-37.755, 145.0], 'west preston': [-37.741, 144.989], 'brighton east': [-37.905, 145.015], elwood: [-37.881, 144.987], 'caulfield north': [-37.873, 145.027], parkville: [-37.785, 144.952], abbotsford: [-37.803, 145.0], hawthorn: [-37.822, 145.035], 'box hill': [-37.818, 145.125], cbd: CITY, city: CITY };
const WORDS = { street: 'st', road: 'rd', avenue: 'ave', av: 'ave', parade: 'pde', highway: 'hwy', grove: 'gr', drive: 'dr', place: 'pl', crescent: 'cres', square: 'sq', saint: 'st' };
const ROAD = 'st|rd|ave|pde|hwy|gr|dr|pl|cres|blvd|bvd|esplanade|mall|sq';
const norm = s => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(w => WORDS[w] || w).join(' ');
export const km = (a, b) => Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.2 * Math.cos(37.8 * Math.PI / 180));
const has = (t, phrase) => ` ${t} `.includes(` ${phrase} `);
export const routeOf = (data, no) => data.find(r => r.route.toLowerCase() === String(no).toLowerCase());

const PLAIN = /^(st|rd|ave|road|street|junction|station|city|via|and|the|north|south|east|west|gardens|park)$/;
/** Route numbers written with where they go, as on a tram's front or a stop's sign: "58 Toorak", "96 to East Brunswick". */
export function signs(data, text) {
  const out = [], re = /(?<![\d:.$])(\d{1,3}a?)(?![\d:.]\d|\d|\s*(?:am|pm|mins?|minutes|hours?|hrs?)\b)[\s,\-–|/]*(?:(?:tram|line|route)\s+)?(?:(?:towards?|to|for|heading|headed|going|bound|direction)\s+)*(?:the\s+)?([a-z]+(?:\s+[a-z]+)?)/gi;
  for (const m of text.toLowerCase().matchAll(re)) {
    const l = routeOf(data, m[1]); if (!l || (m[1].length < 2 && !/\b(on|route|tram|the)\s*$/i.test(text.slice(0, m.index)))) continue;
    const said = norm(m[2]).split(' '), way = l.ways.find(w => { const w0 = norm(w.to).split(' '); return !PLAIN.test(w0[0]) ? said[0] === w0[0] || (w0[0].length > 4 && distance(said[0], w0[0], 1) <= 1) : w0.length > 1 && said[0] === w0[0] && said[1] === w0[1]; });
    if (way && !out.some(x => x.route === l.route && x.to === way.to)) out.push({ route: l.route, to: way.to, first: said[0] });
  }
  return out;
}
function route(data, text, ref) {
  const v = otherVehicle(text, ref);
  if (v?.startsWith('Bus') || v === 'V/Line') return { bus: true };
  const n = norm(text), hit = v?.split(' ')[1];
  if (hit && routeOf(data, hit)) return { no: routeOf(data, hit).route, tram: true };
  // "Inspectors on the 96", but not "on the 9.15" or "on the 6 pm".
  const m = text.toLowerCase().match(/\b(?:on|on the|the|route|catching the|got on)\s+(\d{1,3}a?)\b(?!\s*[:.]\d|\s*(?:am|pm|mins?|minutes|of|inspectors?|officers?|aos?|platform|people|guys))/);
  if (m && routeOf(data, m[1]) && !/\b(train|station|platform)s?\b/.test(n)) return { no: routeOf(data, m[1]).route, tram: true };
  // "At 58 towards Toorak, South Yarra station": a number with the end of that same route is a tram, even beside a train station.
  const s = signs(data, text)[0]; if (s && !/\b(train|platform)s?\b/.test(n)) return { no: s.route, tram: true };
  // "58 Toorak bound at Domain", but not "12 of them".
  const lead = text.toLowerCase().match(/^\s*(\d{2,3}a?)\s+(?!(?:of|at|on|in|inspectors?|officers?|aos?|people|guys|am|pm|mins?|minutes|m|h|d)\b)[a-z]/);
  if (lead && routeOf(data, lead[1]) && !/\b(train|station|platform)s?\b/.test(n)) return { no: routeOf(data, lead[1]).route, tram: true };
  return { no: null, tram: Boolean(v) };
}
function places(text, stations, where) {
  const t = norm(text), out = [];
  const add = (name, at) => { const i = ` ${t} `.indexOf(` ${name} `); if (i >= 0 && at) out.push({ name, at, i, after: t.slice(i + name.length).trim().split(' ')[0], before: t.slice(0, Math.max(0, i)).split(' ').slice(-4).join(' ').trim() }); };
  for (const s in SUBURBS) add(s, SUBURBS[s]);
  stations.forEach((s, i) => { const n = norm(s); if (!SUBURBS[n]) add(n, where?.[i]); });
  // "South Melbourne" beats "Melbourne"; keep the longest where names overlap.
  return out.sort((a, b) => b.name.length - a.name.length).filter((p, k, all) => !all.slice(0, k).some(q => p.i >= q.i && p.i < q.i + q.name.length)).sort((a, b) => a.i - b.i);
}
/** null when it isn't about a tram. Otherwise the route (if named), stop, direction and time, as far as the message says. */
export function parseTram(data, text, ref, stations, where) {
  const r = route(data, text, ref);
  if (r.bus) return null;
  // In "109 Box Hill, Richmond" the tram is going to Box Hill, and Richmond is where it is.
  const sign = r.no && signs(data, text).find(s => s.route === r.no), time = findTime(text, ref); let t = norm(text), spots = places(text, stations, where);
  if (sign) { const end = spots.find(p => p.name.startsWith(sign.first)), less = end && t.replace(end.name, ' ').replace(/ +/g, ' ').trim(); if (less) { t = less; spots = places(less, stations, where); } }
  const heading = p => p.after === 'bound' || /\b(towards?|heading( to)?|headed( to)?|bound for|to)( the)?$/.test(p.before), from = spots.filter(p => !heading(p)), to = spots.filter(heading);
  const number = t.match(/\bstop (?:no |number )?(\d{1,3}\w?)\b/)?.[1], lines = r.no ? [routeOf(data, r.no)] : data;
  let best = null, top = 0;
  const perWay = new Map();
  for (const l of lines) for (const w of l.ways) for (const s of w.stops) {
    const parts = s[0].split('/').map(norm), full = parts.filter(p => p && has(t, p)), roads = full.filter(p => new RegExp(` (${ROAD})$`).test(p));
    // Street names said without "street", only when the message is plainly about a tram.
    const bare = r.tram ? parts.filter(p => !full.includes(p) && p.replace(new RegExp(` (${ROAD})$`), '').length > 4 && has(t, p.replace(new RegExp(` (${ROAD})$`), ''))) : [];
    let score = roads.length * 3 + (full.length - roads.length) * 2 + bare.length * 2 + (full.length + bare.length > 1 ? 3 : 0);
    if (number && s[1].toLowerCase() === number && (r.no || score)) score += 6;
    const near = from.length ? Math.min(...from.map(p => km(p.at, [s[2], s[3]]))) : null;
    if (near !== null && near < 2.2 && (score || r.no)) score += 2.2 - near; else if (near !== null && score) score -= 2;
    if (score && !from.length && !r.no) score += Math.max(0, 0.5 - km(CITY, [s[2], s[3]]) / 20);
    if (score > (perWay.get(w)?.score || 0) + 1e-6) perWay.set(w, { score, stop: s, road: full.length + bare.length > 0, exact: full.length + bare.length > 1 || (number && s[1].toLowerCase() === number) });
    if (score > top + 1e-6) { top = score; best = { stop: s, road: full.length + bare.length > 0, exact: full.length + bare.length > 1 || (number && s[1].toLowerCase() === number) }; }
  }
  // Stops can be named differently each way, so choose the stop on the side the tram is heading.
  const target = /\b(city ?bound|inbound)\b/.test(t) ? CITY : to.length ? to.at(-1).at : null, out = /\b(outbound|(from|leaving|away from) (the )?(city|cbd))\b/.test(t);
  let toward = null;
  if (sign && best) {
    const way = perWay.get(lines[0].ways.find(w => w.to === sign.to)); if (way && way.score >= top - 1.5) best = way; toward = sign.to;
  } else if (r.no && best && (target || out)) {
    const sides = [...perWay].filter(([, x]) => x.score >= top - 1.5).map(([w, x]) => ({ w, x, gain: gain(w, w.stops.indexOf(x.stop), target || CITY) })).sort((a, b) => b.gain - a.gain);
    const pick = target ? sides[0]?.gain > 0.15 ? sides[0] : null : sides.length > 1 ? sides.at(-1) : null;
    if (pick) { best = pick.x; toward = pick.w.to; }
  }
  // "Flinders St" alone is what people call the train station.
  if (!r.no && !r.tram && !number && /\bflinders st(reet)?\b/.test(t) && !new RegExp(`\\b(?!flinders)[a-z]+ (${ROAD})\\b`).test(t.replace(/\bflinders st(reet)?( station)?\b/g, ''))) return null;
  // "On the 82 towards Moonee Ponds" names the end of the route, perhaps misspelt.
  if (r.no && !toward) {
    const goal = t.match(/\b(?:towards?|to|heading|direction) (?:the )?([a-z]+(?: [a-z]+)?)/)?.[1] || t.match(/\b([a-z]+) bound\b/)?.[1], near = (a, b) => b.length > 4 && a.length > 3 && distance(a, b, 1) <= 1;
    const ways = goal ? lines[0].ways.filter(w => goal.split(' ').some(g => norm(w.to).split(/[ /]/).some(x => !/^(street|road|junction|station|avenue)$/.test(x) && near(g, x)))) : [], ends = new Set(ways.map(w => w.to));
    if (sign) toward = sign.to; else if (ends.size === 1) toward = ways[0].to;
  }
  // Without a route, only a named street is good evidence that it's a tram post.
  if (!r.no && (!best || !best.road || (!r.tram && !new RegExp(`\\b[a-z]+ (${ROAD})\\b`).test(t)))) return r.tram && !best ? { mode: 'tram', vague: true } : null;
  const stop = best && best.stop[0];
  let kind = (to.length && !new RegExp(`\\bat (the )?${r.no}\\b`, 'i').test(text)) || /\b(on (the|a|board)|heading|headed|got on|getting on|hopped on|boarded|inbound|outbound|city ?bound|just left)\b/.test(text.toLowerCase()) ? 'moving' : 'stop';
  if (unrelated(text)) kind = 'question'; else if (/\b(all clear|clear now|no (more )?(inspectors?|aos?|one)|(theyre|they are|inspectors|now) gone|coast is clear)\b/.test(t)) kind = 'clear';
  else if (/\?/.test(text) && /\b(any|anyone|are there|is there|where|what about|hows|how is|seen)\b/.test(t)) kind = 'question';
  return { mode: 'tram', kind, route: r.no, stop, approx: Boolean(best && !best.exact), to: toward, at: time.at, timeSaid: time.said, mentions: INSPECTOR.test(text), text: text.trim() };
}
const at = (w, stop) => w.stops.findIndex(s => s[0] === stop);
/** How much closer a tram gets to a place after a stop. */
function gain(w, i, target) { const here = km(w.stops[i].slice(2, 4), target), ahead = w.stops.slice(i + 1).map(s => km(s.slice(2, 4), target)); return ahead.length ? here - Math.min(...ahead) : 0; }
/** The same stop on this side of the road, even if it has another name. */
function beside(data, w, stop) {
  const i = at(w, stop); if (i >= 0) return i;
  const p = whereIs(data, stop); if (!p) return -1;
  let best = -1, d = 0.25; w.stops.forEach((s, k) => { const x = km(p, [s[2], s[3]]); if (x < d) { d = x; best = k; } }); return best;
}
export const routesAt = (data, stop) => data.filter(r => r.ways.some(w => at(w, stop) >= 0)).map(r => r.route);
/** Where the tram should be by its usual running time: one run if the direction is known, otherwise one each way. */
export function runs(data, r) {
  const line = r.route && routeOf(data, r.route);
  if (!line || !r.stop || r.kind !== 'moving') return [];
  return line.ways.filter(w => (!r.to || w.to === r.to) && beside(data, w, r.stop) >= 0 && beside(data, w, r.stop) < w.stops.length - 1).map(w => {
    const i = beside(data, w, r.stop), start = w.stops[i][4];
    return { to: w.to, i: 0, color: line.color, stops: w.stops.slice(i).map(s => ({ name: s[0], no: s[1], where: [s[2], s[3]], at: r.at + (s[4] - start) * MIN })) };
  });
}
export function active(data, r, all, now) {
  if (r.kind === 'clear' || r.ended || r.at > now + 60 * MIN) return false;
  if (all.some(c => c.kind === 'clear' && c.at >= r.at && (!c.route || c.route === r.route) && (!c.stop || c.stop === r.stop))) return false;
  const on = runs(data, r);
  return on.length ? on.some(x => x.stops.at(-1).at > now) : now - r.at < STAY;
}
export const hits = (data, r, mine) => r.route ? mine.filter(m => m === r.route) : r.stop ? routesAt(data, r.stop).filter(x => mine.includes(x)) : [];
export const whereIs = (data, stop) => { for (const r of data) for (const w of r.ways) { const s = w.stops[at(w, stop)]; if (s) return [s[2], s[3]]; } return null; };
export function entry(data, r) {
  if (r.kind === 'clear' || (!r.stop && !r.route)) return null;
  return { id: r.id, mode: 'tram', at: r.at, station: r.stop || `Route ${r.route}`, route: r.route, toward: r.to, onTrain: r.kind === 'moving', rough: Boolean(r.rough), text: r.text || '', lines: (r.route ? [r.route] : routesAt(data, r.stop)).map(x => `Tram ${x}`), train: null };
}

/** What the signs in a post's photo add. Only used for what the words leave out, never against them. `station` is a train station's name on a line by itself. */
export function fromPhoto(data, text, photo, ref, stations, where, station) {
  if (!photo || unrelated(text) || /\?/.test(text) || otherVehicle(text, ref)) return null;
  const t = parseTram(data, text, ref, stations, where); if (t && !t.vague && t.route && t.stop) return null;
  const s = signs(data, photo), only = [...new Set(s.map(x => x.route))].length === 1 ? s[0] : null, trainy = /\b(train|platform|carriage|metro)s?\b/i.test(text);
  if (only && !trainy && (!t?.route || t.route === only.route)) {
    const say = `${text}. Tram ${only.route} towards ${only.to}`, near = station !== null && where?.[station];
    let x = parseTram(data, say, ref, stations, where);
    if (x && station === null && !t?.stop) { // the words name no place, so only the stop's own sign will do
      const lines = new Set(photo.split('/').map(norm)), way = routeOf(data, only.route).ways.find(w => w.to === only.to), stop = way.stops.find(q => q[0].split('/').some(p => !new RegExp(` (${ROAD})$`).test(norm(p)) && lines.has(norm(p))));
      x = { ...x, stop: stop ? stop[0] : null, approx: false };
    }
    const at = x?.stop && routeOf(data, only.route).ways.flatMap(w => w.stops).find(q => q[0] === x.stop);
    // A tram in the background of a photo from a train station it doesn't go past proves nothing.
    if (x && (!near || (at && km(near, [at[2], at[3]]) < 0.6))) return { ...x, to: s.length === 1 ? only.to : t?.to || null, kind: /\b(on|aboard|boarded|got on) (the|a|board|tram|\d)/i.test(text) ? 'moving' : 'stop', text: text.trim(), mentions: INSPECTOR.test(text), photo: `${only.route} ${only.to}` };
  }
  if (t || station !== null || s.length) return null;
  // A platform sign: the station's name alone, or "Clayton Station".
  const names = new Set(photo.split('/').filter(l => !/\d/.test(l)).map(l => l.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\bstation\b/, '').trim().replace(/ +/g, ' ')).filter(Boolean)), hits = stations.map((n, i) => names.has(n.toLowerCase()) ? i : -1).filter(i => i >= 0);
  return hits.length === 1 ? { station: hits[0], photo: stations[hits[0]] } : null;
}
