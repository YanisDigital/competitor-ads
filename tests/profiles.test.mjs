// The Instagram profile as a step of the funnel: the bio links of the profiles the ads lead to (profiles.json, profiles.js),
// where the funnel goes next (Telegram, a closed group, a site, a multi-link page), in the report, HTML, Excel and next steps.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeAd, toCsv, igHandleOf, nextStepDoor, profileFunnel, nextSteps } from '../plugins/meta-ads-niche-report/skills/meta-ads-niche-report/scripts/collector.js';
import { loadSnapshot } from '../plugins/meta-ads-niche-report/skills/meta-ads-niche-report/scripts/report.js';
import { cleanLink, setProfile } from '../plugins/meta-ads-niche-report/skills/meta-ads-niche-report/scripts/profiles.js';
import { buildHtml } from '../plugins/meta-ads-niche-report/skills/meta-ads-niche-report/scripts/export_html.js';

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'plugins', 'meta-ads-niche-report', 'skills', 'meta-ads-niche-report', 'scripts');
const NOW = 1_790_000_000;
let seq = 100;
const ad = (page, link, body = 'Манікюр і педикюр, запис відкрито', cta = 'VIEW_INSTAGRAM_PROFILE') => normalizeAd({ ad_archive_id: String(seq++), page_id: 'p' + page, page_name: page, is_active: true, start_date: NOW - 20 * 86400, publisher_platform: ['instagram'],
  snapshot: { title: 'Title', body: { text: body }, cta_text: 'Open profile', cta_type: cta, link_url: link, display_format: 'IMAGE' } }, 'манікюр');
const node = (...args) => spawnSync('node', args, { encoding: 'utf8' });
const py = (...args) => spawnSync('python', ['-I', '-X', 'utf8', ...args], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
const ROWS = () => [
  ad('Salon A', 'https://instagram.com/salon_a'), ad('Salon A', 'http://www.instagram.com/Salon_A/?igsh=1', 'Деталі за посиланням у шапці профілю'),
  ad('Salon B', 'https://instagram.com/salon.b'), ad('Salon C', 'https://www.instagram.com/'), ad('Salon D', 'https://salon-d.example/book', 'Запис онлайн', 'BOOK_NOW')
];
function snap(rows, files = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'igp-'));
  writeFileSync(path.join(dir, 'ads.csv'), toCsv(rows));
  writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ date: new Date(NOW * 1000).toISOString(), country: 'UA', queries: ['манікюр'] }));
  for (const [f, v] of Object.entries(files)) writeFileSync(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v));
  return dir;
}

test('igHandleOf: the handle from a profile link, lower case; not a post, a reel or the bare domain', () => {
  assert.equal(igHandleOf('http://www.instagram.com/Salon_A/?igsh=1'), 'salon_a');
  assert.equal(igHandleOf('https://l.facebook.com/l.php?u=' + encodeURIComponent('https://instagram.com/salon.b')), 'salon.b');
  assert.equal(igHandleOf('https://www.instagram.com/'), '');
  assert.equal(igHandleOf('https://www.instagram.com/p/ABC123/'), '');
  assert.equal(igHandleOf('https://www.instagram.com/reel/ABC123/'), '');
  assert.equal(igHandleOf('https://instagram.com.evil.example/salon_a'), '');
  assert.equal(igHandleOf('javascript:alert(1)'), '');
});

test('nextStepDoor: a closed Telegram group, a bot, a channel, a multi-link page, a tracker, a site; the Instagram redirect is unwrapped', () => {
  assert.equal(nextStepDoor('https://t.me/+AbCdEf123'), 'Telegram: закрытая группа/канал');
  assert.equal(nextStepDoor('https://t.me/joinchat/AbCdEf'), 'Telegram: закрытая группа/канал');
  assert.equal(nextStepDoor('https://t.me/salon_a_bot'), 'Telegram-бот');
  assert.equal(nextStepDoor('https://t.me/salon_a'), 'Telegram');
  assert.equal(nextStepDoor('https://l.instagram.com/?u=' + encodeURIComponent('https://t.me/salon_a') + '&e=x'), 'Telegram');
  assert.equal(nextStepDoor('https://taplink.cc/salon_a'), 'Мультиссылка');
  assert.equal(nextStepDoor('https://linktr.ee/salon_a'), 'Мультиссылка');
  assert.equal(nextStepDoor('https://ad.doubleclick.net/x'), 'Трекер (не открывали)');
  assert.equal(nextStepDoor('https://wa.me/380000000000'), 'WhatsApp');
  assert.equal(nextStepDoor('https://salon-a.example/'), 'Сайт');
  assert.equal(nextStepDoor('javascript:alert(1)'), '');
});

test('profileFunnel: profiles by handle, statuses, next steps by advertiser; non-web links are dropped; the "link in bio" hint is counted', () => {
  const f = profileFunnel(ROWS(), {
    '@Salon_A': { links: ['https://t.me/+AbCd', 'https://taplink.cc/salon_a', 'javascript:alert(1)'], status: 'ok' },
    'salon.b': { links: [], status: 'no_links' }
  });
  assert.equal(f.ads, 4, 'four ads lead to a profile (one without a handle)');
  assert.equal(f.advertisers, 3);
  assert.equal(f.profiles, 2);
  assert.equal(f.ads_without_handle, 1);
  assert.equal(f.checked, 2);
  assert.equal(f.unchecked, 0);
  assert.equal(f.dead_end, 1);
  assert.equal(f.bio_hint_ads, 1);
  const a = f.list.find(x => x.handle === 'salon_a');
  assert.equal(a.ads, 2);
  assert.deepEqual(a.links.map(l => l.url), ['https://t.me/+AbCd', 'https://taplink.cc/salon_a']);
  assert.deepEqual(f.next_by_advertiser, { 'Telegram: закрытая группа/канал': 1, 'Мультиссылка': 1 });
  assert.equal(profileFunnel([ad('Salon D', 'https://salon-d.example/', 'x', 'BOOK_NOW')], {}), null, 'no profile doors: no block');
  const none = profileFunnel(ROWS(), null);
  assert.equal(none.unchecked, 2);
  assert.ok(none.list.every(x => x.status === 'unchecked'));
});

test('the "link in bio" hint is bounded: a long hostile text is fast', () => {
  const t0 = Date.now();
  profileFunnel([ad('Salon A', 'https://instagram.com/salon_a', 'посилання '.repeat(3000) + 'x'.repeat(30000))], {});
  assert.ok(Date.now() - t0 < 1000);
});

test('loadSnapshot: profile_funnel from profiles.json and the "profiles" next step while some profiles are unchecked', () => {
  const dir = snap(ROWS());
  const s = loadSnapshot(dir, undefined, { now: NOW });
  assert.equal(s.report.profile_funnel.unchecked, 2);
  const step = s.next_steps.find(x => x.code === 'profiles');
  assert.ok(step);
  assert.match(step.needs, /согласия пользователя|сначала/);
  writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify({ salon_a: { links: ['https://t.me/salon_a'], status: 'ok' }, 'salon.b': { links: [], status: 'private' } }));
  const s2 = loadSnapshot(dir, undefined, { now: NOW });
  assert.ok(!s2.next_steps.some(x => x.code === 'profiles'), 'all checked: no step');
  assert.deepEqual(s2.report.profile_funnel.next_by_advertiser, { Telegram: 1 });
  assert.ok(!nextSteps({ curated: true, confirmed: true, ig_profiles: 0, ig_unchecked: 0 }).some(x => x.code === 'profiles'));
});

test('profiles.js: cleans links, refuses non-web links and unknown handles, writes and forgets', () => {
  assert.equal(cleanLink('https://l.instagram.com/?u=' + encodeURIComponent('https://t.me/+Ab?utm_source=ig') + '&e=1'), 'https://t.me/+Ab');
  assert.equal(cleanLink('https://salon-a.example/?igsh=1&utm_medium=x&id=5#top'), 'https://salon-a.example/?id=5');
  assert.equal(cleanLink('javascript:alert(1)'), '');
  assert.equal(cleanLink('https://user:pw@salon-a.example/'), '');
  const dir = snap(ROWS());
  const r = setProfile(dir, '@Salon_A', { links: ['https://t.me/salon_a?utm_source=ig'], today: '2026-12-01' });
  assert.deepEqual(r.profile, { links: ['https://t.me/salon_a'], status: 'ok', checked: '2026-12-01' });
  assert.throws(() => setProfile(dir, 'salon.b', { links: ['javascript:alert(1)'] }), /http\(s\)/);
  assert.throws(() => setProfile(dir, 'salon.b', {}), /--status/);
  assert.throws(() => setProfile(dir, 'salon.b', { status: 'no_links', links: ['https://t.me/x'] }), /ok only/);
  const cli = node(path.join(SCRIPTS, 'profiles.js'), 'set', dir, 'nobody_here', '--status', 'ok');
  assert.equal(cli.status, 3);
  const ok = node(path.join(SCRIPTS, 'profiles.js'), 'set', dir, 'salon.b', '--status', 'private');
  assert.equal(ok.status, 0, ok.stderr);
  const list = JSON.parse(node(path.join(SCRIPTS, 'profiles.js'), 'list', dir, '--json').stdout);
  assert.equal(list.total, 2);
  setProfile(dir, 'salon.b', { forget: true });
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(path.join(dir, 'profiles.json'), 'utf8'))), ['salon_a']);
});

test('HTML: the profile block escapes the note and links, shows only web links', () => {
  const dir = snap(ROWS(), { 'profiles.json': { salon_a: { links: ['https://t.me/+Ab"><script>x</script>', 'javascript:alert(1)'], status: 'ok', note: '<img src=x onerror=alert(1)>' } } });
  const html = buildHtml({ ...loadSnapshot(dir, undefined, { now: NOW }), images: {} });
  assert.match(html, /Куда ведёт профиль Instagram/);
  assert.match(html, /@salon_a/);
  assert.ok(!/<script>x/.test(html));
  assert.ok(!/<img src=x/.test(html));
  assert.ok(!/href="javascript:/i.test(html));
});

const XLSX = py('-c', 'import openpyxl').status === 0;
test('Excel: the sheet "Профили Instagram", third-party text never a formula', { skip: !XLSX && 'openpyxl is not installed' }, () => {
  const dir = snap(ROWS(), { 'profiles.json': { salon_a: { links: ['https://t.me/salon_a'], status: 'ok', note: '=HYPERLINK("http://evil.example")' } } });
  const out = path.join(dir, 'r.xlsx');
  const r = py(path.join(SCRIPTS, 'export_xlsx.py'), dir, '--out', out);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const c = py('-c', `
import openpyxl
wb = openpyxl.load_workbook(r"${out}")
ws = wb["Профили Instagram"]
print("ROW", [c.value for c in ws[2]][:7])
print("BAD", [c.coordinate for row in ws.iter_rows() for c in row if c.data_type == "f"])
`);
  assert.equal(c.status, 0, c.stderr);
  assert.match(c.stdout, /instagram\.com\/salon_a/);
  assert.match(c.stdout, /Telegram/);
  assert.match(c.stdout, /BAD \[\]/);
});
