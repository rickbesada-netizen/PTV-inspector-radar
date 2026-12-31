import test from 'node:test'; import assert from 'node:assert/strict';
import * as c from '../web/core.js'; import { sample } from './sample.mjs';
const now = Date.UTC(2026, 11, 28, 15, 5), tt = sample(now), S = tt.stations, id = n => S.indexOf(n);
const p = (t, ref = now) => { const r = c.parseMessage(t, ref, S); return { ...r, st: S[r.station], tw: S[r.toward], tm: c.clock(r.at) }; };
test('the example from the brief, misspelling included', () => {
  const r = p('inspectors went to Murrumbina station at 2:55');
  assert.deepEqual([r.kind, r.st, r.tm, r.tw], ['train', 'Murrumbeena', '2:55 pm', undefined]);
  const runs = c.likely(tt, r); assert.equal(runs.length, 2);
  for (const x of runs) assert.ok(Math.abs(x.at - r.at) <= 10 * c.MIN);
});
test('origin, destination and direction', () => {
  let r = p('2 AOs got on at Oakleigh heading to Dandenong 2.50pm'); assert.deepEqual([r.st, r.tw, r.kind, r.tm], ['Oakleigh', 'Dandenong', 'train', '2:50 pm']);
  const [run] = c.likely(tt, r); assert.ok(run.stops.slice(run.i).some(x => x.s === id('Dandenong')));
  r = p('inspectors on train from Clayton to Caulfield'); assert.deepEqual([r.st, r.tw], ['Clayton', 'Caulfield']);
  r = p('Inspectors at Carnegie, citybound'); assert.deepEqual([r.st, r.way], ['Carnegie', 'in']);
  assert.equal(S[c.likely(tt, r)[0].stops.at(-1).s], 'Town Hall');
  r = p('heading to Caulfield from Clayton, inspectors'); assert.deepEqual([r.st, r.tw], ['Clayton', 'Caulfield']);
});
test('standing at a station is not put on a train', () => { const r = p('Inspectors at Richmond platform 7'); assert.equal(r.kind, 'station'); assert.deepEqual(c.likely(tt, r), []); });
test('authorised officer is not Officer station', () => { assert.equal(p('authorised officer at Clayton').st, 'Clayton'); assert.equal(p('inspectors at Officer').st, 'Officer'); });
test('longer names win', () => assert.equal(p('inspectors middle footscray').st, 'Middle Footscray'));
test('questions and chatter are ignored', () => { assert.deepEqual(c.readMessages('any inspectors at Clayton?\nthanks mate\nhappy new year everyone', now, S), []); });
test('times', () => {
  assert.equal(p('inspectors Clayton 5 mins ago').tm, '3:00 pm'); assert.equal(p('inspectors Clayton 1455').tm, '2:55 pm');
  assert.equal(p('inspectors Clayton').timeSaid, false);
  const r = p('inspectors Clayton 11:50', Date.UTC(2026, 11, 28, 0, 10)); assert.equal(r.at, Date.UTC(2026, 11, 27, 23, 50));
});
test('pasted comments use their ages', () => {
  const r = c.readMessages('Sam Example\nInspectors at Clayton\n12m Like Reply\nJo Example\nAOs at Caulfield\n2h · Like · Reply', now, S);
  assert.deepEqual(r.map(x => [S[x.station], c.clock(x.at)]), [['Clayton', '2:53 pm'], ['Caulfield', '1:05 pm']]);
});
test('all clear ends a report', () => {
  const a = { ...p('Inspectors at Clayton 2:50'), id: 'a' }, b = { ...p('Clayton all clear 3:01'), id: 'b' };
  assert.equal(c.isActive(tt, a, [a], now), true); assert.equal(c.isActive(tt, a, [a, b], now), false);
});
test('alerts follow the chosen lines', () => {
  const pak = [0], fra = [1], a = { ...p('inspectors at Clayton 2:50'), id: 'a' }, b = { ...p('inspectors at Bentleigh 2:50'), id: 'b' };
  assert.deepEqual(c.alertsFor(tt, [a, b], pak, now).map(x => x.key), ['a']); assert.deepEqual(c.alertsFor(tt, [a, b], fra, now).map(x => x.key), ['b']);
  assert.deepEqual(c.alertsFor(tt, [a, b], [], now), []);
});
test('a line name is not a station', () => {
  const all = [...S, 'Pakenham'], r = c.parseMessage('inspectors on the Pakenham line at Clayton', now, all);
  assert.deepEqual([all[r.station], r.line, r.toward], ['Clayton', 'Pakenham', null]); assert.equal(c.parseMessage('inspectors on pakenham line', now, all).kind, 'line');
});
test('a train that carries on as another line is followed', () => {
  const t2 = { ...tt, next: {} }, id0 = tt.trips.findIndex(t => t[2] === 1 && t[4] === 875), on = tt.trips.findIndex(t => t[2] === 2 && t[4] > 920);
  t2.next[id0] = on; const run = c.runsAt(t2, id('Murrumbeena'), now - 40 * c.MIN, now + 40 * c.MIN).find(x => x.id === id0);
  assert.equal(run.then, 1); assert.equal(S[run.stops.at(-1).s], 'Moorabbin'); assert.deepEqual(c.linesHit(t2, { ...p('inspectors'), kind: 'train', station: id('Murrumbeena'), at: run.at, pick: run }, [1]), [1]);
});
test('trips past midnight are found the next day', () => { const w = Date.UTC(2026, 11, 28, 0, 20); assert.ok(c.runsAt(tt, id('Clayton'), w - 9 * c.MIN, w + 9 * c.MIN).length); });
test('small words are not part of a misspelt name', () => {
  const all = [...S, 'East Richmond', 'West Richmond', 'North Richmond', 'Jolimont-MCG'], at = t => all[c.parseMessage(t, now, all).station];
  assert.equal(at('inspectors at Richmond heading to Dandenong'), 'Richmond'); assert.equal(at('inspectors at east richmnd'), 'East Richmond');
  assert.equal(at('inspectors jolimont'), 'Jolimont-MCG');
});
test('history keeps names, lines and the train, and can be searched', () => {
  const e = (t, ref) => c.historyEntry(tt, { ...p(t, ref), id: t });
  const list = [e('inspectors on train at Murrumbeena towards Dandenong 3:02', now), e('inspectors at Clayton 2:50', now), e('they are at Clayton 2:58', now), e('inspectors at Bentleigh 9:10am', now)];
  assert.deepEqual(list[0].lines, ['Pakenham']); assert.equal(list[0].train.to, 'Dandenong'); assert.equal(list[1].train, null);
  assert.equal(c.historyEntry(tt, { ...p('Clayton all clear'), id: 'z' }), null);
  assert.equal(c.searchHistory(list, { where: 'train' }).length, 1); assert.equal(c.searchHistory(list, { text: 'clay' }).length, 2);
  assert.equal(c.searchHistory(list, { lines: ['Frankston'] }).length, 1); assert.equal(c.searchHistory(list, { hour: 9, day: 0 }).length, 1);
  const q = c.patterns(list); assert.equal(q.total, 3); assert.equal(q.days[0], 3); assert.equal(q.hours[14], 1); assert.deepEqual(q.stations[0], ['Bentleigh', 1]);
});
test('a sighting marked as over is no longer active', () => { const a = { ...p('inspectors at Clayton 2:50'), id: 'a', ended: true }; assert.equal(c.isActive(tt, a, [a], now), false); });
test('real posts from the group', () => {
  const all = [...S, 'Northcote', 'Oakleigh'], read = t => c.readMessages(c.tidy(t), now, all);
  const [a] = read('3 Officers in Oakleigh Station, both lines. Merry xmas gifts Comment as Patrick');
  assert.deepEqual([all[a.station], a.kind, a.mentions, a.text], ['Oakleigh', 'station', true, '3 Officers in Oakleigh Station, both lines. Merry xmas gifts']);
  assert.deepEqual(read('Northcote High Street, 86 tram, heading to city Comment as Patrick'), []);
  assert.equal(c.otherVehicle('Northcote High Street, 86 tram, heading to city'), 'Tram 86'); assert.equal(c.otherVehicle('route 96 St Kilda'), 'Tram 96'); assert.equal(c.otherVehicle('AOs on the bus'), 'Bus');
  assert.equal(c.otherVehicle('got off the 86 tram at Northcote station'), null); assert.equal(c.otherVehicle('inspectors at Clayton'), null);
  assert.deepEqual(c.linesAt(tt, id('Oakleigh')), [0]); assert.deepEqual(c.linesAt(tt, id('Caulfield')), [0, 1]);
});
test('older posts: day only, and choosing dates', () => {
  const D = Date.UTC(2026, 10, 12), e = (at, day, station = 'Clayton') => ({ at, day, station, lines: ['Pakenham'], text: '' });
  assert.equal(c.clearTime('at clayton 8.10am'), 490); assert.equal(c.clearTime('clayton 2:55'), 895); assert.equal(c.clearTime('clayton 14:55'), 895); assert.equal(c.clearTime('5 pm clayton'), 1020);
  const l = [e(D + 9 * 60 * c.MIN, ''), e(D + 12 * 60 * c.MIN, 'exact'), e(D + 36 * 60 * c.MIN, 'exact'), e(D + 60 * 60 * c.MIN, 'about')], q = c.patterns(l);
  assert.equal(q.total, 3); assert.equal(q.hours.reduce((a, b) => a + b), 1); assert.equal(q.days.reduce((a, b) => a + b), 2);
  assert.equal(c.searchHistory(l, { since: D, until: D + c.DAY }).length, 2); assert.equal(c.searchHistory(l, { hour: 12 }).length, 0);
});
test('trains they could have caught, linked sightings and affected lines', () => {
  const at = (n, m) => ({ ...p(`inspectors at ${n}`), at: now - m * c.MIN, id: n }), a = at('Clayton', 30);
  const list = c.couldCatch(tt, a); assert.equal(list.length, 2); assert.ok(list.every(x => x.at >= a.at - c.MIN && x.i < x.stops.length - 1));
  const run = list.find(x => S[x.stops.at(-1).s] === 'Town Hall'), stop = run.stops.find(y => y.s === id('Carnegie')), b = { ...at('Carnegie', 0), at: stop.at + 2 * c.MIN };
  const link = c.sameGroup(tt, b, [a, b]); assert.equal(link.from, a); assert.equal(link.run.id, run.id); assert.equal(c.sameGroup(tt, { ...b, at: a.at + 3 * c.MIN }, [a, b]), null); assert.equal(c.sameGroup(tt, a, [a, b]), null);
  const m = c.affected(tt, [at('Caulfield', 5), { ...p('inspectors on train at Clayton towards Dandenong 3:02'), id: 't' }], now); assert.deepEqual([m.get(0).level, m.get(1).level], [3, 1]);
});
test('stations joined underground', () => {
  const t2 = { ...tt, stations: [...S, 'State Library', 'Melbourne Central'], patterns: tt.patterns.map((q, i) => i < 2 ? (i ? [...q, S.length] : [S.length, ...q]) : q), offsets: [Array.from({ length: 17 }, (_, i) => i * 3), tt.offsets[1]] };
  const m = c.affected(t2, [{ ...p('inspectors at Clayton'), station: S.length + 1, id: 'm' }], now); assert.equal(m.get(0).level, 0); assert.equal(m.get(0).via, S.length); assert.equal(m.get(1), undefined);
});
test('more real posts from the group', () => {
  const all = [...S, 'Mount Waverley', 'Glen Waverley', 'Kooyong', 'Pakenham', 'Watergardens', 'Sunbury'], q = t => { const r = c.parseMessage(t, now, all); return [r.kind, all[r.station], all[r.toward], r.line, r.mentions]; };
  assert.deepEqual(q('4 dogs inside train on Mount Waverley Line going to Flinders'), ['train', 'Mount Waverley', 'Flinders Street', null, true]);
  assert.deepEqual(q('4 dogs in Glen Waverley line inside the train (going to Glen Waverley)').slice(0, 4), ['line', 'Glen Waverley', 'Glen Waverley', 'Glen Waverley']);
  assert.deepEqual(q('4 dogs on the Glen Waverley line').slice(0, 3), ['line', 'Glen Waverley', undefined]); assert.deepEqual(q('Glen Waverley line going to Flinders, 3 officers').slice(0, 3), ['line', 'Glen Waverley', 'Flinders Street']);
  assert.deepEqual(q('Glen Waverley line at Kooyong').slice(0, 4), ['station', 'Kooyong', undefined, 'Glen Waverley']); assert.deepEqual(q('saw them outside caulfield station now').slice(0, 2), ['station', 'Caulfield']);
  assert.equal(q('Any on the Sunbury/Watergarden line or at Watergarden station??')[0], 'question');
});
test('somewhere on a line: the trains it could be', () => {
  const all = [...S, 'Pakenham'], t2 = { ...tt, stations: all }, r = { ...c.parseMessage('inspectors on the Pakenham line to Dandenong', now, all), id: 'l' }, runs = c.likely(t2, r);
  assert.equal(r.kind, 'line'); assert.ok(runs.length > 1); for (const x of runs) { assert.equal(all[x.stops.at(-1).s], 'Dandenong'); assert.ok(x.stops[0].at <= now + 2 * c.MIN && x.stops.at(-1).at >= now - c.MIN); }
  assert.equal(c.historyEntry(t2, r).station, 'Pakenham line'); assert.deepEqual(c.linesHit(t2, r, [0, 1], now).includes(0), true); assert.equal(c.isActive(t2, r, [r], now), true); assert.equal(c.patterns([c.historyEntry(t2, r)]).stations.length, 0);
});
test('the same words on two days are two posts; the same post seen twice is one', () => {
  const H = 60 * c.MIN, t = 1e12, e = (at, x = {}) => ({ at, text: 'inspectors Caulfield', ...x }), about = { day: 'about', slack: 12 * H };
  assert.equal(c.couldBeSame(e(t), e(t + 24 * H)), false);
  assert.equal(c.couldBeSame(e(t), e(t + 10 * H)), false);
  assert.equal(c.couldBeSame(e(t), e(t + 2 * c.MIN)), true);
  assert.equal(c.couldBeSame(e(t), e(t + 11 * H, about)), true);
  assert.equal(c.couldBeSame(e(t, about), e(t + 24 * H - 10 * c.MIN, about)), false);
});
test('the calendar counts each date, and keeps week-only ones off it', () => {
  const at = s => Date.parse(s + 'Z'), e = (s, x = {}) => ({ at: at(s), mode: 'train', station: 'Clayton', lines: ['Pakenham'], text: '', ...x });
  const L = [e('2026-12-28T08:00'), e('2026-12-28T08:05'), e('2026-12-28T17:00'), e('2026-12-16T12:00', { day: 'about', slack: 84 * 60 * c.MIN }), e('2026-11-30T23:59')], k = c.calendar(L);
  assert.equal(k.months.get(at('2026-12-01T00:00')), 3); assert.equal(k.dates.get(at('2026-12-28T00:00')), 2); assert.equal(k.vague.get(at('2026-12-01T00:00')), 1); assert.equal(k.dates.size, 2);
  assert.equal(c.searchHistory(L, { date: at('2026-12-28T00:00') }).length, 3); assert.equal(c.searchHistory(L, { month: at('2026-11-01T00:00') }).length, 1);
});
test('times without am or pm, and trains named by line', () => {
  assert.equal(c.clearTime('left southern cross at 4:37'), 16 * 60 + 37); assert.equal(c.clearTime('Caulfield 7:15'), null); assert.equal(c.bareTime('Caulfield 7:15'), '7:15'); assert.equal(c.bareTime('Caulfield 7:15pm'), null);
  assert.equal(c.clearTime('fined me $3.20 at Clayton'), null); assert.equal(c.clearTime('since 2025'), null); assert.equal(c.clearTime('Footscray 1730'), 1050); assert.equal(c.bareTime('5 asos at southern cross'), null);
});
test('a time that could be am or pm counts under both', () => {
  const e = { at: Date.UTC(2025, 5, 14, 12), mode: 'train', station: 'Richmond', lines: [], text: 'AOs at Richmond 7:15', day: 'exact' };
  assert.deepEqual(c.hoursOf(e), [7, 19]); assert.deepEqual(c.hoursOf({ ...e, text: 'AOs at Richmond' }), []);
  assert.equal(c.searchHistory([e], { hour: 7 }).length, 1); assert.equal(c.searchHistory([e], { hour: 19 }).length, 1); assert.equal(c.searchHistory([e], { hour: 12 }).length, 0);
  const p = c.patterns([e]); assert.equal(p.hours[7] + p.hours[19], 2); assert.equal(p.total, 1);
});
test('Metro Tunnel stations are on every line that runs through it', () => {
  const st = ['Arden', 'Parkville', 'State Library', 'Town Hall', 'Anzac', 'Malvern', 'Footscray'], t = { stations: st, routes: [{ name: 'Sunbury' }, { name: 'Pakenham' }], patterns: [[6, 0, 1, 2, 3], [3, 4, 5]], trips: [[0, 0, 0], [1, 0, 1]] };
  for (const s of st.slice(0, 5)) assert.deepEqual(c.linesAt(t, st.indexOf(s)), [0, 1], s);
  assert.deepEqual(c.linesAt(t, 6), [0]); assert.deepEqual(c.linesAt(t, 5), [1]);
  assert.deepEqual(c.lineStops(t, 1).map(i => st[i]), ['Arden', 'Parkville', 'State Library', 'Town Hall', 'Anzac', 'Malvern']);
  assert.deepEqual(c.lineStops(t, 0).map(i => st[i]), ['Anzac', 'Town Hall', 'State Library', 'Parkville', 'Arden', 'Footscray']);
});
test('buses and V/Line are not train sightings, but getting off at a station is', () => {
  const at = s => Date.parse('2026-12-30T' + s + ':00Z');
  assert.equal(c.otherVehicle('Group on the 469 keilor East S.C leaving essendon station now 4pm', at('16:04')), 'Bus 469');
  assert.equal(c.otherVehicle('3 AOs on 513 toward Glenroy', at('15:39')), 'Bus 513'); assert.equal(c.otherVehicle('AOs on the 513 to Pakenham', at('17:20')), null); assert.equal(c.otherVehicle('AOs on the 530 train', at('09:00')), null);
  assert.equal(c.otherVehicle('On Vline service from Bacchus Marsh to Southern Cross'), 'V/Line'); assert.equal(c.otherVehicle('Glen Waverley line'), null);
  const st = ['Coburg', 'Glenroy', 'Essendon'], a = c.parseMessage('3 AO’s on 513 toward Glenroy, got off at Coburg Train Satation Stop.', at('15:39'), st);
  assert.deepEqual([a.kind, a.station, a.toward], ['station', 0, null]); assert.equal(c.parseMessage('Group on the 469 leaving essendon station', at('16:04'), st).kind, 'other');
});
test('heading somewhere counts for every line the train runs as on the way, and no others', () => {
  const st = ['Sunbury', 'Town Hall', 'Anzac', 'Malvern', 'Frankston'], t = { stations: st, routes: [{ name: 'Sunbury' }, { name: 'Pakenham' }, { name: 'Frankston' }], patterns: [[1, 0], [3, 2, 1], [4, 3]], trips: [[1, 0, 1], [0, 0, 0], [2, 0, 2]], next: { 0: 1 } };
  assert.deepEqual(c.linesFrom(t, 3, 0), [0, 1]); assert.deepEqual(c.linesFrom(t, 3, 1), [1]); assert.deepEqual(c.through(t, 3, 0).stops, [3, 2, 1, 0]);
  const r = { kind: 'station', station: 3, toward: 0, at: 0, way: null }; assert.deepEqual(c.linesHit(t, r, [0, 1, 2]), [0, 1]);
});
