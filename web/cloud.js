// The shared history. Only facts about a sighting ever leave the phone: never a post's text or anyone's name.
import { wallNow } from './core.js';
const HOUR_MS = 3600000;
/** Set to the project's address and its publishable key (both are meant to be public). Empty means history stays on the phone. */
export const CLOUD = { url: 'https://ovjmlraccvzdegvvkszp.supabase.co', key: 'sb_publishable_n-D2bYhVLfLAW_EvurlZww_mvbf9oRB' };
/** The automatic test phone must never add to the real history. */
export const isTest = /[?&]test\b/.test(globalThis.location?.search || '') || /sdk_gphone|Android SDK|emulator/i.test(globalThis.navigator?.userAgent || '');
// Practice sightings the test phone shared by mistake on 29 December 2026, and a tram post first read as a train.
// Still shown if a real person has since reported the same thing.
const MISTAKES = [['Clayton', '2026-12-28T21:15', '2026-12-28T21:26'], ['Noble Park', '2026-12-28T21:15', '2026-12-28T21:26'], ['Northcote', '2026-12-28T20:20', '2026-12-28T20:32']];
export const mistake = r => r.reporters < 2 && MISTAKES.some(([s, a, b]) => r.station === s && new Date(r.seen_at) >= new Date(a + 'Z') && new Date(r.seen_at) <= new Date(b + 'Z'));
export const on = () => Boolean(CLOUD.url && CLOUD.key);
/** Melbourne clock time back to a real moment. */
export function toMoment(w) { const d = w - 11 * HOUR_MS; return new Date(d + (w - wallNow(new Date(d)))); }
const iso = w => w === null || w === undefined ? null : toMoment(w).toISOString();
async function call(path, body) {
  const r = await fetch(`${CLOUD.url}/rest/v1/${path}`, { method: body ? 'POST' : 'GET', headers: { apikey: CLOUD.key, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const t = await r.text(), j = t ? JSON.parse(t) : null;
  if (!r.ok) throw Object.assign(new Error(j?.message || r.status), { refused: r.status >= 400 && r.status < 500 && r.status !== 429 });
  return j;
}
export const facts = e => ({ p_seen_at: iso(e.at), p_station: e.station, p_toward: e.toward, p_on_train: e.onTrain, p_rough: e.rough, p_train_leaves: iso(e.train?.leaves), p_train_to: e.train?.to ?? null, p_train_line: e.train?.line ?? null, ...(e.mode === 'tram' ? { p_mode: 'tram', p_route: e.route } : {}), ...(e.day ? { p_day_only: true } : {}) });
export const report = (phone, f) => call('rpc/report_sighting', { p_phone: phone, ...f });
export const withdraw = (phone, id) => call('rpc/withdraw_sighting', { p_phone: phone, p_id: id });
/** Everything changed since a moment, oldest change first. */
export async function changes(since) {
  const out = [];
  for (let at = since, page = 0; page < 30; page++) {
    const rows = await call(`sightings?select=*&order=updated_at.asc,id.asc&limit=1000&offset=${page * 1000}${at ? `&updated_at=gte.${encodeURIComponent(at)}` : ''}`);
    out.push(...rows); if (rows.length < 1000) break;
  }
  return out;
}
export const fromRow = r => ({ id: 'c' + r.id, at: wallNow(new Date(r.seen_at)), station: r.station, toward: r.toward, onTrain: r.on_train, rough: r.rough, text: '', reporters: r.reporters, mode: r.mode || 'train', route: r.route ?? null, day: r.day_only ? 'exact' : '',
  train: r.train_leaves && r.train_to ? { leaves: wallNow(new Date(r.train_leaves)), to: r.train_to, line: r.train_line } : null });
