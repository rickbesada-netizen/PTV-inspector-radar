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
test('alerts cover stations still ahead and skip ones behind', () => {
  const r = { ...p('inspectors on train at Murrumbeena towards Dandenong 3:02'), id: 'x' };
  assert.equal(c.alertsFor(tt, [r], [id('Springvale')], now).length, 1); assert.equal(c.alertsFor(tt, [r], [id('Malvern')], now).length, 0);
});
test('trips past midnight are found the next day', () => { const w = Date.UTC(2026, 11, 28, 0, 20); assert.ok(c.runsAt(tt, id('Clayton'), w - 9 * c.MIN, w + 9 * c.MIN).length); });
test('small words are not part of a misspelt name', () => {
  const all = [...S, 'East Richmond', 'West Richmond', 'North Richmond', 'Jolimont-MCG'], at = t => all[c.parseMessage(t, now, all).station];
  assert.equal(at('inspectors at Richmond heading to Dandenong'), 'Richmond'); assert.equal(at('inspectors at east richmnd'), 'East Richmond');
  assert.equal(at('inspectors jolimont'), 'Jolimont-MCG');
});
