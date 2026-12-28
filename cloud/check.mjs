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
  await assert.rejects(cloud.report(a, { ...sight(0), p_station: '<b>x</b>' })); await assert.rejects(cloud.report(a, { ...sight(0), p_seen_at: '2020-01-01T00:00:00Z' }));
} finally { await cloud.withdraw(a, id); await cloud.withdraw(b, id); }
assert.equal((await get(id)).removed, true); console.log('LIVE DATABASE OK');
