// Audit 2026-12-13, both plugins: an Instagram handle or a page name that equals a key of Object.prototype ("constructor",
// "__proto__", "toString") is data, never a built-in; phone numbers and emails never stay in a note on a profile.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'plugins');
const PLUGINS = {
  meta: path.join(ROOT, 'meta-ads-niche-report', 'skills', 'meta-ads-niche-report', 'scripts'),
  tiktok: path.join(ROOT, 'tiktok-ads-niche-report', 'skills', 'tiktok-ads-niche-report', 'scripts')
};
const NOW = 1_790_000_000;

function rowFor(kind, page, link, n) {
  return kind === 'meta'
    ? { id: String(500 + n), page, link, cta: 'Open profile', cta_type: 'VIEW_INSTAGRAM_PROFILE', title: 'Text ' + n, body: 'b', start: NOW - 20 * 86400, active: true, kws: ['q'] }
    : { id: String(500 + n), page, link, title: 'Text ' + n, details: '1', source: 'library', start: NOW - 20 * 86400, last: NOW - 86400, kws: ['q'] };
}
function snap(kind, rows, files = {}) {
  const C = require(path.join(PLUGINS[kind], 'collector.js'));
  const dir = mkdtempSync(path.join(tmpdir(), 'a1213-'));
  writeFileSync(path.join(dir, 'ads.csv'), C.toCsv(rows));
  writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ date: new Date(NOW * 1000).toISOString(), country: kind === 'meta' ? 'UA' : 'PL', source: kind === 'meta' ? undefined : 'library', queries: ['q'] }));
  for (const [f, v] of Object.entries(files)) writeFileSync(path.join(dir, f), JSON.stringify(v));
  return dir;
}

for (const kind of Object.keys(PLUGINS)) {
  const C = require(path.join(PLUGINS[kind], 'collector.js'));
  const { setProfile } = require(path.join(PLUGINS[kind], 'profiles.js'));
  const { listAdvertisers } = require(path.join(PLUGINS[kind], 'curate.js'));

  test(`${kind}: handles "constructor" and "__proto__" are unchecked profiles, not "checked, no links"`, () => {
    const rows = [rowFor(kind, 'Salon A', 'https://instagram.com/constructor', 1), rowFor(kind, 'Salon B', 'https://instagram.com/__proto__', 2)];
    const f = C.profileFunnel(rows, {});
    assert.deepEqual(f.list.map(x => x.status), ['unchecked', 'unchecked']);
    assert.equal(f.dead_end, 0);
  });

  test(`${kind}: profiles.js saves the handle "__proto__" like any other, and the report reads it`, () => {
    const dir = snap(kind, [rowFor(kind, 'Salon B', 'https://instagram.com/__proto__', 3)]);
    setProfile(dir, '__proto__', { links: ['https://t.me/salon_b'], today: '2026-12-14' });
    const saved = JSON.parse(readFileSync(path.join(dir, 'profiles.json'), 'utf8'));
    assert.ok(Object.hasOwn(saved, '__proto__'), 'written as data');
    const f = C.profileFunnel([rowFor(kind, 'Salon B', 'https://instagram.com/__proto__', 3)], saved);
    assert.equal(f.list[0].status, 'ok');
    assert.deepEqual(f.next_by_advertiser, { Telegram: 1 });
  });

  test(`${kind}: a page called "toString" or "constructor" gets no type from Object.prototype`, () => {
    const rows = [rowFor(kind, 'toString', 'https://a.example/', 4), rowFor(kind, 'constructor', 'https://b.example/', 5), rowFor(kind, 'Shop C', 'https://c.example/', 6)];
    const cur = C.applyCuration(rows, { types: { 'Shop C': 'Магазин' } });
    assert.equal(Object.hasOwn(cur.types, 'toString'), false);
    assert.equal(cur.types.toString, undefined);
    assert.equal(cur.types_kept, 1, 'only the real type counts');
    const dir = snap(kind, rows, { 'curation.json': { types: { 'Shop C': 'Магазин' } } });
    const list = listAdvertisers(dir);
    const statusOf = p => (list.advertisers || list).find(x => x.page === p);
    assert.equal(statusOf('toString').decided, false);
    assert.equal(statusOf('constructor').status, '');
  });

  test(`${kind}: phone numbers and emails are cut out of a profile note, on write and on read`, () => {
    assert.equal(C.scrubNote('Telegram via Taplink, call +380 (67) 123-45-67 or mail anna.k@salon.example'), 'Telegram via Taplink, call [телефон] or mail [email]');
    assert.equal(C.scrubNote('3 links, since 2019'), '3 links, since 2019', 'short numbers stay');
    const t0 = Date.now();
    C.scrubNote('1 '.repeat(15000) + 'a@'.repeat(5000));
    assert.ok(Date.now() - t0 < 500, 'bounded patterns');
    const dir = snap(kind, [rowFor(kind, 'Salon A', 'https://instagram.com/salon_a', 7)]);
    const r = setProfile(dir, 'salon_a', { status: 'no_links', note: 'only a phone 0671234567', today: '2026-12-14' });
    assert.equal(r.profile.note, 'only a phone [телефон]');
    const f = C.profileFunnel([rowFor(kind, 'Salon A', 'https://instagram.com/salon_a', 7)], { salon_a: { status: 'no_links', note: 'hand-written: owner@salon.example' } });
    assert.equal(f.list[0].note, 'hand-written: [email]');
  });
}
