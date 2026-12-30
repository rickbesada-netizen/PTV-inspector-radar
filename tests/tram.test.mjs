import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import * as t from '../web/tram.js'; import { clock, MIN } from '../web/core.js';
const d = JSON.parse(fs.readFileSync(new URL('./trams.sample.json', import.meta.url))), now = Date.UTC(2026, 11, 29, 9, 0), S = ['Toorak', 'Northcote', 'Oakleigh', 'Clayton'], W = [[-37.8511, 145.0139], [-37.7698, 144.9953], [-37.9003, 145.0883], [-37.9247, 145.1205]];
const p = m => t.parseTram(d, m, now, S, W);
test('a real post: route, street, suburb and direction', () => {
  const r = p('Northcote High Street, 86 tram, heading to city'); assert.deepEqual([r.route, r.kind, r.to, r.approx], ['86', 'moving', 'Waterfront City Docklands', true]); assert.match(r.stop, /High St$/);
  const [run, more] = t.runs(d, r); assert.equal(more, undefined); assert.equal(clock(run.stops[0].at), '9:00 am'); assert.ok(run.stops.at(-1).at > now + 30 * MIN); assert.deepEqual(t.hits(d, r, ['96', '86']), ['86']);
});
test('other wordings', () => {
  assert.equal(p('inspectors on the 96 at Bourke st heading to St Kilda').to, 'St Kilda Beach'); assert.deepEqual([p('58 toorak bound at domain').route, p('58 toorak bound at domain').to], ['58', 'Toorak']);
  const r = p('AOs bourke street mall'); assert.deepEqual([r.route, r.kind], [null, 'stop']); assert.deepEqual(t.hits(d, r, ['58', '96']), ['96']); assert.equal(p('any inspectors on the 86?').kind, 'question');
});
test('trains, buses and head counts are left alone', () => { for (const m of ['inspectors at Clayton', '3 Officers in Oakleigh Station, both lines', 'inspectors on the 7.12 at Clayton', '12 of them at Clayton', 'inspectors on the bus in Doncaster', '86 inspectors at Clayton station', 'thanks mate']) assert.equal(p(m), null, m); });
test('history entry and all clear', () => {
  const r = { ...p('Northcote High Street, 86 tram, heading to city'), id: 'a' }, z = { ...p('86 tram all clear'), id: 'z', at: now + 5 * MIN };
  assert.deepEqual(t.entry(d, r).lines, ['Tram 86']); assert.equal(t.active(d, r, [r], now), true); assert.equal(t.active(d, r, [r, z], now + 6 * MIN), false); assert.equal(t.entry(d, z), null);
});
test('stops named differently each way still show both directions', () => {
  const line = t.routeOf(d, '86'), one = line.ways[0].stops.map(s => s[0]).find(n => /High St$/.test(n) && !line.ways[1].stops.some(s => s[0] === n)); assert.ok(one);
  assert.equal(t.runs(d, { route: '86', stop: one, to: null, kind: 'moving', at: now }).length, 2);
});
test('lost property is not a sighting', () => {
  assert.equal(p('Chanel bag with two cheeses on 86 tram Has any one found a Chanel bag on 86 tram around 15 mins ago').kind, 'question'); assert.equal(p('left my phone on the 96 tram').kind, 'question');
  assert.equal(p('inspectors on the 86 tram high st northcote, they left a warning').kind, 'moving');
});
test('a stop number is not a route', () => { const r = p('Stop 31 tram 86 guys. Merry xmas'); assert.equal(r.route, '86'); assert.ok(r.stop); assert.equal(r.approx, false); });
test('Flinders St without a tram is the train station', () => {
  for (const s of ['inspectors at Flinders St', 'inspectors heading to Flinders Street', '4 AOs flinders st station platform 5']) assert.equal(p(s), null, s);
  assert.ok(p('inspectors on tram at Flinders St').stop);
});
test('a number with where it goes is a tram, even beside a train station', () => {
  assert.deepEqual(t.signs(d, 'gentlemen at 86 towards Bundoora').map(x => [x.route, x.to]), [['86', t.routeOf(d, '86').ways.find(w => /Bundoora/.test(w.to)).to]]);
  for (const s of ['12 inspectors at Richmond', 'on the 8:86 to Bundoora', '86 mins to Bundoora', 'fined $86 Bundoora']) assert.equal(t.signs(d, s).length, 0, s);
});
