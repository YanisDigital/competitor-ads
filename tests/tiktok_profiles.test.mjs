// TikTok port of the Instagram bio funnel (Meta 0.17.8): the profiles an ad leads to, the bio links written by profiles.js,
// where the funnel goes next (Telegram, a closed group, a site, a multi-link page), in the report, HTML, Excel and next steps.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'plugins', 'tiktok-ads-niche-report', 'skills', 'tiktok-ads-niche-report', 'scripts');
const C = require(path.join(SCRIPTS, 'collector.js'));
const { loadSnapshot } = require(path.join(SCRIPTS, 'report.js'));
const { cleanLink, setProfile } = require(path.join(SCRIPTS, 'profiles.js'));
const { buildHtml } = require(path.join(SCRIPTS, 'export_html.js'));

const NOW = 1_790_000_000;
const DAY = 86400;
const node = (...args) => spawnSync('node', args, { encoding: 'utf8' });
const py = (...args) => spawnSync('python', ['-I', '-X', 'utf8', ...args], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });

let seq = 7000;
const ad = (page, link, title = 'Manicure and pedicure, booking is open') => ({
  ...C.normalizeLibraryAd({ id: String(seq++), name: page, first_shown_date: (NOW - 20 * DAY) * 1000, last_shown_date: (NOW - 2 * DAY) * 1000, estimated_audience: '1K-10K', title }, 'manicure'),
  link, details: '1'
});
const ROWS = () => [
  ad('Salon A', 'https://instagram.com/salon_a'), ad('Salon A', 'http://www.instagram.com/Salon_A/?igsh=1', 'Details in the link in bio'),
  ad('Salon B', 'https://instagram.com/salon.b'), ad('Salon C', 'https://www.instagram.com/'), ad('Salon D', 'https://salon-d.example/book', 'Book online')
];
function snap(rows, files = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ttig-'));
  writeFileSync(path.join(dir, 'ads.csv'), C.toCsv(rows));
  writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ date: new Date(NOW * 1000).toISOString(), source: 'library', country: 'PL', queries: ['manicure'] }));
  for (const [f, v] of Object.entries(files)) writeFileSync(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v));
  return dir;
}

test('igHandleOf and nextStepDoor: the handle of a profile link; a closed group, a bot, a multi-link page, a tracker, a site', () => {
  assert.equal(C.igHandleOf('http://www.instagram.com/Salon_A/?igsh=1'), 'salon_a');
  assert.equal(C.igHandleOf('https://www.instagram.com/'), '');
  assert.equal(C.igHandleOf('https://www.instagram.com/reel/ABC123/'), '');
  assert.equal(C.igHandleOf('https://instagram.com.evil.example/salon_a'), '');
  assert.equal(C.igHandleOf('javascript:alert(1)'), '');
  assert.equal(C.nextStepDoor('https://t.me/+AbCdEf123'), 'Telegram: закрытая группа/канал');
  assert.equal(C.nextStepDoor('https://t.me/salon_a_bot'), 'Telegram-бот');
  assert.equal(C.nextStepDoor('https://t.me/salon_a'), 'Telegram');
  assert.equal(C.nextStepDoor('https://taplink.cc/salon_a'), 'Мультиссылка');
  assert.equal(C.nextStepDoor('https://ad.doubleclick.net/x'), 'Трекер (не открывали)');
  assert.equal(C.nextStepDoor('https://salon-a.example/'), 'Сайт');
  assert.equal(C.nextStepDoor('javascript:alert(1)'), '');
});

test('profileFunnel: by handle, copies of one video count once, statuses, next step by advertiser, non-web links dropped; Creative Center rows ignored', () => {
  const rows = ROWS();
  const f = C.profileFunnel([...rows, { ...rows[0] }], {
    '@Salon_A': { links: ['https://t.me/+AbCd', 'https://taplink.cc/salon_a', 'javascript:alert(1)'], status: 'ok' },
    'salon.b': { links: [], status: 'no_links' }
  });
  assert.equal(f.ads, 4, 'four creatives lead to a profile (a repeated copy is not counted again)');
  assert.equal(f.advertisers, 3);
  assert.equal(f.profiles, 2);
  assert.equal(f.ads_without_handle, 1);
  assert.equal(f.dead_end, 1);
  assert.equal(f.bio_hint_ads, 1);
  assert.deepEqual(f.list.find(x => x.handle === 'salon_a').links.map(l => l.url), ['https://t.me/+AbCd', 'https://taplink.cc/salon_a']);
  assert.deepEqual(f.next_by_advertiser, { 'Telegram: закрытая группа/канал': 1, 'Мультиссылка': 1 });
  assert.equal(C.profileFunnel([ad('Salon D', 'https://salon-d.example/')], {}), null, 'no profile doors: no block');
  assert.equal(C.profileFunnel(rows.map(r => ({ ...r, source: 'cc' })), {}), null, 'Creative Center has no advertisers');
});

test('loadSnapshot: profile_funnel from profiles.json, the "profiles" step while profiles are unchecked, no key without profile doors', () => {
  const dir = snap(ROWS());
  const s = loadSnapshot(dir, undefined, { now: NOW });
  assert.equal(s.report.profile_funnel.unchecked, 2);
  assert.ok(s.next_steps.some(x => x.code === 'profiles'));
  writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify({ salon_a: { links: ['https://t.me/salon_a'], status: 'ok' }, 'salon.b': { links: [], status: 'private' } }));
  const s2 = loadSnapshot(dir, undefined, { now: NOW });
  assert.ok(!s2.next_steps.some(x => x.code === 'profiles'));
  assert.deepEqual(s2.report.profile_funnel.next_by_advertiser, { Telegram: 1 });
  const plain = loadSnapshot(snap([ad('Salon D', 'https://salon-d.example/book')]), undefined, { now: NOW });
  assert.equal('profile_funnel' in plain.report, false);
});

test('profiles.js: cleans links, refuses non-web links and unknown handles, writes and forgets', () => {
  assert.equal(cleanLink('https://l.instagram.com/?u=' + encodeURIComponent('https://t.me/+Ab?utm_source=ig') + '&e=1'), 'https://t.me/+Ab');
  assert.equal(cleanLink('javascript:alert(1)'), '');
  assert.equal(cleanLink('https://user:pw@salon-a.example/'), '');
  const dir = snap(ROWS());
  const r = setProfile(dir, '@Salon_A', { links: ['https://t.me/salon_a?utm_source=ig'], today: '2026-12-01' });
  assert.deepEqual(r.profile, { links: ['https://t.me/salon_a'], status: 'ok', checked: '2026-12-01' });
  assert.throws(() => setProfile(dir, 'salon.b', { links: ['javascript:alert(1)'] }), /http\(s\)/);
  assert.equal(node(path.join(SCRIPTS, 'profiles.js'), 'set', dir, 'nobody_here', '--status', 'ok').status, 3);
  assert.equal(node(path.join(SCRIPTS, 'profiles.js'), 'set', dir, 'salon.b', '--status', 'private').status, 0);
  assert.equal(JSON.parse(node(path.join(SCRIPTS, 'profiles.js'), 'list', dir, '--json').stdout).total, 2);
  setProfile(dir, 'salon.b', { forget: true });
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(path.join(dir, 'profiles.json'), 'utf8'))), ['salon_a']);
});

test('HTML: the profile block escapes the note and links, shows only web links; Ukrainian headings with --lang uk', () => {
  const dir = snap(ROWS(), { 'profiles.json': { salon_a: { links: ['https://t.me/+Ab"><script>x</script>', 'javascript:alert(1)'], status: 'ok', note: '<img src=x onerror=alert(1)>' } } });
  const html = buildHtml({ ...loadSnapshot(dir, undefined, { now: NOW }), images: {} });
  assert.match(html, /Куда ведёт профиль Instagram/);
  assert.match(html, /@salon_a/);
  assert.ok(!/<script>x/.test(html));
  assert.ok(!/<img src=x/.test(html));
  assert.ok(!/href="javascript:/i.test(html));
  const { translateHtml } = require(path.join(SCRIPTS, 'i18n.js'));
  const uk = translateHtml(html, 'uk');
  assert.match(uk, /Куди веде профіль Instagram/);
  assert.match(uk, /Рекламодавців, чия реклама веде в профіль Instagram/);
});

const XLSX = py('-c', 'import openpyxl').status === 0;
test('Excel: the sheet "Профили Instagram" (Ukrainian with --lang uk), third-party text never a formula', { skip: !XLSX && 'openpyxl is not installed' }, () => {
  const dir = snap(ROWS(), { 'profiles.json': { salon_a: { links: ['https://t.me/salon_a'], status: 'ok', note: '=HYPERLINK("http://evil.example")' } } });
  for (const [lang, sheetName] of [['ru', 'Профили Instagram'], ['uk', 'Профілі Instagram']]) {
    const out = path.join(dir, `r_${lang}.xlsx`);
    const r = py(path.join(SCRIPTS, 'export_xlsx.py'), dir, '--lang', lang, '--out', out);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const c = py('-c', `
import openpyxl
wb = openpyxl.load_workbook(r"${out}")
ws = wb["${sheetName}"]
print("ROW", [c.value for c in ws[2]][:7])
print("BAD", [c.coordinate for s in wb for row in s.iter_rows() for c in row if c.data_type == "f"])
`);
    assert.equal(c.status, 0, c.stderr);
    assert.match(c.stdout, /instagram\.com\/salon_a/);
    assert.match(c.stdout, /Telegram/);
    assert.match(c.stdout, /BAD \[\]/);
  }
});
