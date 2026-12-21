// A more objective picture of the niche: how much of the market the queries saw (the Library's own count, Chao2), how
// firm the shares are (bootstrap interval, without the biggest advertiser, with the disputed ones), effort instead of the
// number of ads, and what competitors tried and dropped. Synthetic data only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import C from '../plugins/meta-ads-niche-report/skills/meta-ads-niche-report/scripts/collector.js';
import R from '../plugins/meta-ads-niche-report/skills/meta-ads-niche-report/scripts/report.js';

const { libraryCount, queryStats, completeness, robustness, buildReport, snapshotWarnings, toCsv } = C;
const { loadSnapshot } = R;
const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'plugins', 'meta-ads-niche-report', 'skills', 'meta-ads-niche-report', 'scripts');
const NOW = Date.UTC(2026, 11, 1) / 1000;
const DAY = 86400;
const py = (...a) => spawnSync('python', a, { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
const XLSX = py('-c', 'import openpyxl').status === 0;

let n = 0;
const ad = (page, kws, extra = {}) => ({
  id: String(1000 + ++n), page, page_id: 'p' + page.length, start: NOW - 30 * DAY, active: true, fmt: 'IMAGE', variants: 1, cta: 'Learn more',
  link: 'https://' + page.toLowerCase().replace(/[^a-z]+/g, '') + '.example/', platforms: 'facebook', kws, title: 'Offer from ' + page + ' ' + n, body: 'body text ' + n, ...extra
});

test('libraryCount reads the Library text in English, Ukrainian and Russian, a plain number, and nothing else', () => {
  assert.equal(libraryCount('~1,200 results'), 1200);
  assert.equal(libraryCount('~73 результати'), 73);
  assert.equal(libraryCount('1,2 тис. результатів'), 1200);
  assert.equal(libraryCount('≈1.5K results'), 1500);
  assert.equal(libraryCount('0 results'), 0);
  assert.equal(libraryCount(42), 42);
  assert.equal(libraryCount('no ads'), null);
  assert.equal(libraryCount(''), null);
  const t0 = Date.now();
  libraryCount('1 '.repeat(20000) + 'x');
  assert.ok(Date.now() - t0 < 200, 'bounded: a hostile run.json cannot hang it');
});

test('queryStats: the share of the Library count each query holds, capped at 100%; no count, no share', () => {
  const rows = [ad('Shop A', ['q1']), ad('Shop B', ['q1']), ad('Shop C', ['q2'])];
  const s = queryStats(rows, rows, { queries: ['q1', 'q2', 'q3'], libraryCounts: { q1: '~40 results', q2: 1 } });
  const by = Object.fromEntries(s.map(q => [q.query, q]));
  assert.deepEqual([by.q1.library_count, by.q1.coverage], [40, 0.05]);
  assert.deepEqual([by.q2.library_count, by.q2.coverage], [1, 1]);
  assert.deepEqual([by.q3.library_count, by.q3.coverage], [null, null]);
  assert.equal(queryStats(rows, rows, { queries: ['q1'] })[0].coverage, null, 'older snapshots: null, not zero');
});

test('completeness: Chao2 from advertisers found by one and by two queries, sample coverage, the curve in run order', () => {
  const rows = [['A', ['q1']], ['B', ['q2']], ['C', ['q3']], ['D', ['q1', 'q2']], ['E', ['q2', 'q3']], ['F', ['q1', 'q2', 'q3']]].map(([p, k]) => ad(p, k));
  const c = completeness(rows, { queries: ['q1', 'q2', 'q3', 'q4'] });
  // S=6, m=4, Q1=3, Q2=2: 6 + 3/4 * 9/4 = 7.69 -> 8; U=10, coverage = 1 - 3/10 * (9/13)
  assert.deepEqual([c.queries, c.advertisers, c.found_by_one_query, c.found_by_two_queries, c.estimated_total, c.share_seen, c.sample_coverage], [4, 6, 3, 2, 8, 0.75, 0.79]);
  assert.deepEqual(c.curve.map(x => [x.query, x.new_advertisers, x.total]), [['q1', 3, 3], ['q2', 2, 5], ['q3', 1, 6], ['q4', 0, 6]]);
  const noTwo = completeness([['A', ['q1']], ['B', ['q2']], ['C', ['q3']], ['D', ['q1']], ['E', ['q2']]].map(([p, k]) => ad(p, k)), { queries: ['q1', 'q2', 'q3'] });
  assert.equal(noTwo.estimated_total, Math.round(5 + (2 / 3) * 5 * 4 / 2), 'bias-corrected form when no advertiser is found twice');
  assert.equal(completeness(rows.slice(0, 2), { queries: ['q1', 'q2'] }).estimated_total, null, 'two queries: no estimate');
  assert.equal(completeness(rows, { queries: ['page: A'], pagesOf: true }), null, '--pages-of snapshots have one advertiser per query by design');
});

test('robustness: intervals hold the share and repeat on every rebuild; the biggest advertiser and the disputed ones are tested', () => {
  const rows = [
    ...Array.from({ length: 12 }, () => ad('Big One', ['q1'], { fmt: 'VIDEO' })),
    ...['Shop B', 'Shop C', 'Shop D', 'Shop E', 'Shop F', 'Shop G'].map(p => ad(p, ['q1']))
  ];
  const alt = rows.concat(['Shop X', 'Shop Y', 'Shop Z'].map(p => ad(p, ['q1'], { fmt: 'VIDEO' })));
  const a = robustness(rows, { altRows: alt }), b = robustness(rows, { altRows: alt });
  assert.deepEqual(a, b, 'seeded: the same numbers every time');
  for (const s of a.shares) assert.ok(s.low <= s.share && s.share <= s.high, s.value);
  const video = a.shares.find(s => s.metric === 'format' && s.value === 'VIDEO');
  assert.equal(video.share, 0.14); // 1 of 7 advertisers
  assert.equal(video.with_disputed, 0.4); // 4 of 10
  assert.ok(a.disputed_shifts.some(s => s.value === 'VIDEO'));
  assert.equal(a.leader.page, 'Big One');
  const flip = a.leader.changes.find(c => c.metric === 'format' && c.value === 'VIDEO');
  assert.deepEqual([flip.with, flip.without, flip.new_leader], [0.67, 0, 'IMAGE']);
  assert.equal(robustness(rows.slice(0, 13)), null, 'two advertisers: nothing to resample');
  // few draws make the randomness visible: the same seed gives the same intervals, another seed other ones
  const mixed = Array.from({ length: 30 }, (_, i) => ad('Mixed ' + i, ['q1'], { fmt: i % 3 ? 'IMAGE' : 'VIDEO', link: i % 2 ? 'https://wa.me/1' : 'https://m' + i + '.example/' }));
  const few = o => robustness(mixed, { draws: 15, ...o }).shares.map(s => [s.low, s.high]);
  assert.deepEqual(few({}), few({}));
  assert.notDeepEqual(few({ seed: 1 }), few({ seed: 2 }));
  const even = robustness(['Shop B', 'Shop C', 'Shop D', 'Shop E'].map(p => ad(p, ['q1'])));
  assert.deepEqual(even.leader.changes, [], 'one ad each: removing the biggest advertiser changes nothing worth a warning');
});

test('effort: copies of one ad are one campaign, placements multiply, the ranking differs from the ad count', () => {
  const copy = { title: 'Same offer for everyone here', body: 'the same body text', image_url: 'https://scontent.example/a.jpg', platforms: 'facebook|instagram' };
  const rows = [
    ...Array.from({ length: 5 }, () => ad('Copier', ['q1'], copy)),
    ad('Two Ads', ['q1']), ad('Two Ads', ['q1']),
    ad('Everywhere', ['q1'], { platforms: 'facebook|instagram|messenger|audience_network' })
  ];
  const e = buildReport(rows, { now: NOW }).effort;
  assert.deepEqual(e.top.map(x => [x.page, x.campaigns_live, x.ads_live, x.score, x.share, x.ads_share]), [
    ['Everywhere', 1, 1, 4, 0.5, 0.13], ['Two Ads', 2, 2, 2, 0.25, 0.25], ['Copier', 1, 5, 2, 0.25, 0.63]
  ]);
  assert.deepEqual(e.top[2].placements, ['facebook', 'instagram']);
});

test('survival: of ads old enough to have failed, the share stopped within 14 days, per format, door and hook', () => {
  const rows = [
    ...Array.from({ length: 8 }, () => ad('Shop A', ['q1'], { fmt: 'CAROUSEL', active: false, start: NOW - 60 * DAY, end: NOW - 55 * DAY })),
    ...Array.from({ length: 4 }, () => ad('Shop B', ['q1'], { active: false, start: NOW - 60 * DAY, end: NOW - 20 * DAY })),
    ...Array.from({ length: 3 }, () => ad('Shop C', ['q1'])),
    ad('Shop D', ['q1'], { start: NOW - 3 * DAY }) // too young to have failed: left out
  ];
  const s = buildReport(rows, { now: NOW }).survival;
  assert.deepEqual([s.eligible, s.killed, s.rate], [15, 8, 0.53]);
  assert.deepEqual(s.by_format.map(g => [g.value, g.ads, g.killed, g.rate, g.advertisers]), [['CAROUSEL', 8, 8, 1, 1], ['IMAGE', 7, 0, 0, 2]]);
  assert.equal(buildReport(rows.slice(8), { now: NOW }).survival, null, 'fewer than 10 stopped ads: no block');
});

function snapshotDir() {
  const rows = [
    ...Array.from({ length: 12 }, () => ad('Big One', ['q1'], { fmt: 'VIDEO' })),
    ad('Shop B', ['q2']), ad('Shop C', ['q3']), ad('Shop D', ['q1', 'q2']), ad('Shop E', ['q2', 'q3']),
    ad('Shop F', ['q4']), ad('Shop G', ['q4']),
    ad('<img src=x onerror=alert(1)>', ['q2']), ad('=HYPERLINK("http://evil.example","x")', ['q3'], { platforms: 'facebook|instagram|messenger' }),
    ...['Shop X', 'Shop Y', 'Shop Z'].map(p => ad(p, ['q1'], { fmt: 'VIDEO' }))
  ];
  const dir = mkdtempSync(path.join(tmpdir(), 'objective-'));
  writeFileSync(path.join(dir, 'ads.csv'), toCsv(rows));
  writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ date: new Date(NOW * 1000).toISOString(), country: 'UA', queries: ['q1', 'q2', 'q3', 'q4'], rate_limited_queries: [], library_counts: { q1: '~1,200 results', q2: '~40 results', q3: 3, q4: 'garbage' } }));
  writeFileSync(path.join(dir, 'curation.json'), JSON.stringify({ criterion: 'sells the same thing', confirmed: true, exclude: [], disputed: { 'Shop X': 'mixed', 'Shop Y': 'mixed', 'Shop Z': 'mixed' } }));
  return dir;
}

test('loadSnapshot: the Library count, completeness and robustness reach the report, warnings and next steps', () => {
  const snap = loadSnapshot(snapshotDir(), null, { now: NOW });
  const q1 = snap.query_stats.find(q => q.query === 'q1');
  assert.equal(q1.library_count, 1200);
  assert.equal(snap.query_stats.find(q => q.query === 'q4').library_count, null);
  const c = snap.report.completeness;
  assert.equal(c.unit, 'competitors');
  assert.equal(c.advertisers, 9, 'the disputed advertisers are not competitors');
  assert.ok(c.share_seen < 0.7);
  assert.ok(c.library && c.library.library_ads === 1243);
  assert.equal(snap.report.robustness.disputed_advertisers, 3);
  const codes = snap.warnings.map(w => w.code);
  for (const code of ['not_saturated', 'leader_changes', 'disputed_changes']) assert.ok(codes.includes(code), code);
  assert.ok(snap.next_steps.some(s => s.code === 'more_queries'));
  // the warning names the numbers it rests on
  assert.match(snap.warnings.find(w => w.code === 'not_saturated').message, /найдено 9 конкурентов, 7 из них нашёл только один запрос/);
});

test('snapshotWarnings: no warning when the queries saw most of the market and the Library count is near', () => {
  const w = snapshotWarnings({ advertisers: 20, queryStats: [], completeness: { share_seen: 0.9, unit: 'advertisers', library: { library_ads: 300, collected_ads: 200, share: 0.67 } }, robustness: { leader: null, disputed_shifts: [] } });
  assert.ok(!w.some(x => ['not_saturated', 'library_coverage', 'leader_changes', 'disputed_changes'].includes(x.code)));
  const low = snapshotWarnings({ advertisers: 20, queryStats: [], completeness: { share_seen: null, library: { library_ads: 1200, collected_ads: 90, share: 0.08 } } });
  assert.ok(low.some(x => x.code === 'library_coverage'));
});

test('HTML: the new blocks are there, third-party names escaped; --lang uk translates our text in them', () => {
  const dir = snapshotDir();
  const html = {};
  for (const lang of ['ru', 'uk']) {
    const out = path.join(dir, lang + '.html');
    const r = spawnSync('node', [path.join(SCRIPTS, 'export_html.js'), dir, '--lang', lang, '--out', out], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    html[lang] = readFileSync(out, 'utf8');
  }
  for (const s of ['Насколько устойчивы цифры', 'Оценка Chao2', 'Усилия рекламодателей (не бюджет)', 'Meta показывает', '95% интервал', 'Со спорными', 'Без него']) assert.ok(html.ru.includes(s), s);
  assert.ok(!html.ru.includes('<img src=x'), 'a page name is text, never markup');
  assert.ok(html.ru.includes('&lt;img src=x onerror=alert(1)&gt;'));
  for (const s of ['Наскільки стійкі цифри', 'Оцінка Chao2', 'Зусилля рекламодавців (не бюджет)', 'Meta показує', '95% інтервал', 'Зі спірними', 'Без нього', 'Частка рекламодавців, у яких це є']) assert.ok(html.uk.includes(s), s);
  for (const s of ['Насколько устойчивы цифры', 'Оценка Chao2 (нижняя', 'Доля рекламодателей, у которых', 'Число объявлений завышает', 'Запросы, скорее всего']) assert.ok(!html.uk.includes(s), 'left in Russian: ' + s);
});

test('Excel: sheets "Устойчивость" and "Усилия" (Ukrainian names with --lang uk); a page name is never a formula', { skip: !XLSX && 'openpyxl is not installed' }, () => {
  const dir = snapshotDir();
  for (const [lang, names] of [['ru', ['Устойчивость', 'Усилия']], ['uk', ['Стійкість', 'Зусилля']]]) {
    const out = path.join(dir, lang + '.xlsx');
    const r = py(path.join(SCRIPTS, 'export_xlsx.py'), dir, '--lang', lang, '--out', out);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const check = py('-c', [
      'import sys, json, openpyxl',
      'wb = openpyxl.load_workbook(sys.argv[1])',
      'ws = wb[sys.argv[3]]',
      'cells = [c for row in ws.iter_rows() for c in row if isinstance(c.value, str) and "HYPERLINK" in c.value]',
      'print(json.dumps({"sheets": wb.sheetnames, "types": [c.data_type for c in cells], "query_cols": [c.value for c in wb[sys.argv[2]][1]]}))'
    ].join('\n'), out, lang === 'ru' ? 'Запросы' : 'Запити', names[1]);
    assert.equal(check.status, 0, check.stderr);
    const got = JSON.parse(check.stdout.trim().split('\n').pop());
    for (const s of names) assert.ok(got.sheets.includes(s), lang + ': ' + s + ' in ' + got.sheets.join(', '));
    assert.ok(got.types.length >= 1 && got.types.every(t => t === 's'), 'the hostile page name stays text: ' + got.types);
    assert.ok(got.query_cols.includes(lang === 'ru' ? 'Meta показывает' : 'Meta показує'));
  }
});
