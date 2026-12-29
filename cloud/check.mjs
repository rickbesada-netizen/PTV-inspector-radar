// Tests the live database: adds a sighting from two made-up phones, reads it, takes it back, and tries things that must be refused.
import assert from 'node:assert/strict'; import * as cloud from '../web/cloud.js'; import { wallNow, MIN } from '../web/core.js';
const a = crypto.randomUUID(), b = crypto.randomUUID(), at = wallNow() - 23 * 60 * MIN, sight = m => cloud.facts({ at: at + m * MIN, station: 'Test Station', toward: null, onTrain: false, rough: false, train: null });
const get = async id => (await cloud.changes(new Date(Date.now() - 600000).toISOString())).find(r => r.id === id);
const refused = async (path, method, body) => { const r = await fetch(`${cloud.CLOUD.url}/rest/v1/${path}`, { method, headers: { apikey: cloud.CLOUD.key, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); assert.ok(r.status >= 400, `${method} ${path} was allowed (${r.status})`); };
const id = await cloud.report(a, sight(0));
try {
  assert.equal(await cloud.report(b, sight(5)), id); const r = await get(id); assert.equal(r.reporters, 2); assert.ok(Math.abs(cloud.fromRow(r).at - at) < 1000, 'time changed on the way');
  await refused('sightings', 'POST', { station: 'Clayton', seen_at: new Date() }); await refused(`sightings?id=eq.${id}`, 'PATCH', { reporters: 99 }); await refused(`sightings?id=eq.${id}`, 'DELETE');
  await refused('sighting_reports?select=*', 'GET'); await refused('report_limits?select=*', 'GET');
  await assert.rejects(cloud.report(a, { ...sight(0), p_station: '<b>x</b>' })); await assert.rejects(cloud.report(a, { ...sight(0), p_seen_at: '2010-01-01T00:00:00Z' }));
} finally { await cloud.withdraw(a, id); await cloud.withdraw(b, id); }
assert.equal((await get(id)).removed, true); console.log('LIVE DATABASE OK');
// Trams: the route and stop come back, and another route at the same stop stays separate.
const ride = (route, m) => cloud.facts({ at: at + m * MIN, mode: 'tram', route, station: 'Test St/Test Rd', toward: 'Test Terminus (Pier)', onTrain: true, rough: false, train: null }), made = [];
try {
  const x = await cloud.report(a, ride('86', 0)); made.push([a, x]); assert.equal(await cloud.report(b, ride('86', 3)), x); made.push([b, x]);
  const y = await cloud.report(b, ride('96', 3)); made.push([b, y]); assert.notEqual(y, x);
  const e = cloud.fromRow(await get(x)); assert.deepEqual([e.mode, e.route, e.station, e.toward, e.onTrain, e.reporters], ['tram', '86', 'Test St/Test Rd', 'Test Terminus (Pier)', true, 2]);
  await assert.rejects(cloud.report(a, { ...ride('86', 0), p_station: '<script>' })); await assert.rejects(cloud.report(a, { ...ride('86', 0), p_route: 'abc' }));
} finally { for (const [who, id] of made) await cloud.withdraw(who, id); }
for (const [, id] of made) assert.equal((await get(id)).removed, true);
console.log('TRAMS OK');
// Older sightings: one with only a date joins one with a time on the same day.
const past = (m, day) => cloud.facts({ at: at - 40 * 24 * 60 * MIN + m * MIN, station: 'Test Station', toward: null, onTrain: false, rough: false, train: null, day }), one = await cloud.report(a, past(0, 'exact'));
try { assert.equal(await cloud.report(b, past(30, '')), one); const r = cloud.fromRow(await get(one)); assert.deepEqual([r.day, r.reporters], ['', 2]); } finally { await cloud.withdraw(a, one); await cloud.withdraw(b, one); }
assert.equal((await get(one)).removed, true); console.log('OLDER OK');
