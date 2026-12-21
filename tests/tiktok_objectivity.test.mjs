// TikTok port of Meta 0.18.0: how much of the market the queries saw (TikTok's own count, Chao2), how firm the shares
// are (bootstrap interval, without the biggest advertiser, with and without the disputed ones), effort per unique
// creative instead of the number of ads, and what competitors tried and dropped. Ad Library only; synthetic data only.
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

const NOW = Date.UTC(2026, 11, 1) / 1000;
const DAY = 86400;
const py = (...a) => spawnSync('python', ['-I', '-X', 'utf8', ...a], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
const XLSX = py('-c', 'import openpyxl').status === 0;

let seq = 9000;
// One Ad Library ad. o.title: the same title on the same page makes copies of one video. o.age: days since the first show,
// o.lastAgo: days since the last show (over 7 = no longer shown). o.image: a picture ad. o.link: an opened detail with a link.
const ad = (page, kws, o = {}) => {
  const id = seq++;
  const r = C.normalizeLibraryAd({
    id: String(id), name: page, first_shown_date: (NOW - (o.age ?? 30) * DAY) * 1000, last_shown_date: (NOW - (o.lastAgo ?? 1) * DAY) * 1000,
    estimated_audience: o.reach || '1K-10K', title: o.title || 'Offer from ' + page + ' number ' + id,
    videos: o.image ? [] : [{ video_url: 'https://v.example/' + id + '.mp4', cover_img: 'https://v.example/' + id + '.jpg' }], image_urls: o.image ? ['https://i.example/' + id + '.jpg'] : []
  }, kws[0]);
  return { ...r, kws, ...(o.link ? { link: o.link, details: true } : {}) };
};

test('queryStats: the share of TikTok\'s own count collected; no count (or a count named like a prototype key), no share', () => {
  const rows = [ad('Shop A', ['q1']), ad('Shop B', ['q1']), ad('Shop C', ['q2'])];
  const s = C.queryStats(rows, rows, { queries: ['q1', 'q2', 'q3', 'constructor'], totals: { q1: 40, q2: 1, q3: null } });
  const by = Object.fromEntries(s.map(q => [q.query, q]));
  assert.deepEqual([by.q1.library_total, by.q1.coverage], [40, 0.05]);
  assert.deepEqual([by.q2.library_total, by.q2.coverage], [1, 1]);
  assert.deepEqual([by.q3.library_total, by.q3.coverage], [null, null]);
  assert.deepEqual([by.constructor.library_total, by.constructor.coverage], [null, null], 'a query named "constructor" does not read Object.prototype');
});

test('reachMin: the lower bound of a reach range, bounded on hostile text', () => {
  assert.deepEqual(['0-1K', '1K-10K', '300K-400K', '1.5M-2M', '10M+', '', 'n/a'].map(C.reachMin), [0, 1000, 300000, 1500000, 10000000, 0, 0]);
  const t0 = Date.now();
  C.reachMin('1'.repeat(30000) + 'K');
  assert.ok(Date.now() - t0 < 100);
});

test('completeness: Chao2 from advertisers found by one and by two queries, sample coverage, the curve in run order', () => {
  const rows = [['A', ['q1']], ['B', ['q2']], ['C', ['q3']], ['D', ['q1', 'q2']], ['E', ['q2', 'q3']], ['F', ['q1', 'q2', 'q3']]].map(([p, k]) => ad(p, k));
  const c = C.completeness(rows, { queries: ['q1', 'q2', 'q3', 'q4'] });
  // S=6, m=4, Q1=3, Q2=2: 6 + 3/4 * 9/4 = 7.69 -> 8; U=10, coverage = 1 - 3/10 * (9/13)
  assert.deepEqual([c.queries, c.advertisers, c.found_by_one_query, c.found_by_two_queries, c.estimated_total, c.share_seen, c.sample_coverage], [4, 6, 3, 2, 8, 0.75, 0.79]);
  assert.deepEqual(c.curve.map(x => [x.query, x.new_advertisers, x.total]), [['q1', 3, 3], ['q2', 2, 5], ['q3', 1, 6], ['q4', 0, 6]]);
  const stats = C.queryStats(rows, rows, { queries: ['q1', 'q2'], totals: { q1: 100, q2: 2 } });
  assert.deepEqual(C.completeness(rows, { queries: ['q1', 'q2'], stats }).library, { queries: 2, library_ads: 102, collected_ads: 5, share: 0.05 });
  assert.equal(C.completeness(rows.slice(0, 2), { queries: ['q1', 'q2'] }).estimated_total, null, 'two queries: no estimate');
});

test('robustness: copies of one video count once, unknown doors are no trait, seeded intervals hold the share, the leader is tested', () => {
  const copies = Array.from({ length: 30 }, () => ad('Big One', ['q1'], { title: 'The same video uploaded again and again' }));
  const rows = [
    ...copies, ad('Big One', ['q1']), ad('Big One', ['q1']),
    ...['Shop B', 'Shop C', 'Shop D', 'Shop E', 'Shop F'].map(p => ad(p, ['q1'], { image: true, link: 'https://' + p.slice(-1).toLowerCase() + '.example/' }))
  ];
  const a = C.robustness(rows), b = C.robustness(rows);
  assert.deepEqual(a, b, 'seeded: the same numbers every time');
  assert.equal(a.creatives, 8, '30 copies of one video are one creative');
  for (const s of a.shares) assert.ok(s.low <= s.share && s.share <= s.high, s.value);
  assert.ok(!a.shares.some(s => s.value === 'Не проверено'), 'a door without details is not a trait');
  assert.equal(a.shares.find(s => s.metric === 'format' && s.value === 'Видео').share, 0.17); // 1 of 6 advertisers
  assert.equal(a.leader.page, 'Big One');
  assert.equal(a.leader.share, 0.38); // 3 of 8 creatives, not 32 of 37 ads
  const flip = a.leader.changes.find(c => c.metric === 'format' && c.value === 'Картинки');
  assert.deepEqual([flip.with, flip.without], [0.63, 1]);
  assert.equal(C.robustness(rows.slice(0, 33)), null, 'two advertisers: nothing to resample');
  const mixed = Array.from({ length: 30 }, (_, i) => ad('Mixed ' + i, ['q1'], { image: i % 3 > 0, link: i % 2 ? 'https://wa.me/1' : 'https://m' + i + '.example/' }));
  const few = o => C.robustness(mixed, { draws: 15, ...o }).shares.map(s => [s.low, s.high]);
  assert.deepEqual(few({}), few({}));
  assert.notDeepEqual(few({ seed: 1 }), few({ seed: 2 }));
});

test('effort: unique creatives shown now, copies are one creative, reach lower bounds add up; stopped creatives keep their reach only', () => {
  const rows = [
    ...Array.from({ length: 6 }, () => ad('Copier', ['q1'], { title: 'One video copied many times over', reach: '0-1K' })),
    ad('Two Videos', ['q1'], { reach: '10K-100K' }), ad('Two Videos', ['q1'], { reach: '1K-10K' }),
    ad('Wide Reach', ['q1'], { reach: '1M-10M' }), ad('Wide Reach', ['q1'], { reach: '100K-200K', lastAgo: 30, age: 90 })
  ];
  const e = C.buildReport(rows, { now: NOW }).effort;
  assert.deepEqual(e.top.map(x => [x.page, x.campaigns_live, x.ads_live, x.score, x.reach_min, x.share, x.ads_share]), [
    ['Two Videos', 2, 2, 2, 11000, 0.5, 0.22], ['Wide Reach', 1, 1, 1, 1100000, 0.25, 0.11], ['Copier', 1, 6, 1, 0, 0.25, 0.67]
  ]);
  assert.equal(e.reach_total, 1111000);
  assert.equal(e.top[1].reach_share, 0.99);
});

test('survival: of creatives old enough to have failed, the share stopped within 14 days; a live copy keeps a creative alive', () => {
  const rows = [
    ...Array.from({ length: 8 }, (_, i) => ad('Shop A', ['q1'], { image: true, age: 60, lastAgo: 55, title: 'Picture test number ' + i })),
    ...Array.from({ length: 4 }, (_, i) => ad('Shop B', ['q1'], { age: 60, lastAgo: 20, title: 'Long video ' + i })),
    ...Array.from({ length: 3 }, () => ad('Shop C', ['q1'])),
    ad('Shop D', ['q1'], { age: 60, lastAgo: 58, title: 'Revived video' }), ad('Shop D', ['q1'], { age: 5, lastAgo: 1, title: 'Revived video' }),
    ad('Shop E', ['q1'], { age: 3 }), // too young to have failed: left out
    ad('Shop F', ['q1'], { age: 15, lastAgo: 3, title: 'Still shown after 13 days' }) // ran under 14 days but is still shown: not dropped
  ];
  const s = C.buildReport(rows, { now: NOW }).survival;
  assert.deepEqual([s.unit, s.eligible, s.killed, s.rate], ['creatives', 17, 8, 0.47]);
  assert.deepEqual(s.by_format.map(g => [g.value, g.ads, g.killed, g.rate, g.advertisers]), [['Картинки', 8, 8, 1, 1], ['Видео', 9, 0, 0, 4]]);
  assert.equal(C.buildReport(rows.slice(8), { now: NOW }).survival, null, 'fewer than 10 stopped creatives: no block');
});

test('snapshotWarnings: the new warnings for the Ad Library, none for Creative Center or a covered market', () => {
  const info = { source: 'library', advertisers: 20, queryStats: [],
    completeness: { share_seen: 0.4, advertisers: 20, unit: 'advertisers', found_by_one_query: 15, estimated_total: 50, library: { library_ads: 1200, collected_ads: 90, share: 0.08 } },
    robustness: { leader: { page: 'Big One', share: 0.4, changes: [{ metric: 'door', value: 'Сайт', with: 0.7, without: 0.2, new_leader: 'WhatsApp' }] }, disputed_mode: 'without', disputed_advertisers: 2, disputed_shifts: [{ metric: 'hook', value: 'акция', share: 0.5, without_disputed: 0.2 }] } };
  const codes = C.snapshotWarnings(info).map(w => w.code);
  for (const code of ['not_saturated', 'library_coverage', 'leader_changes', 'disputed_changes']) assert.ok(codes.includes(code), code);
  assert.match(C.snapshotWarnings(info).find(w => w.code === 'disputed_changes').message, /убрать из конкурентов.*акция» 50% → 20%/);
  const cc = C.snapshotWarnings({ ...info, source: 'cc', ads: 50 }).map(w => w.code);
  assert.ok(!cc.some(c => ['not_saturated', 'library_coverage', 'leader_changes', 'disputed_changes'].includes(c)));
  const ok = C.snapshotWarnings({ ...info, completeness: { share_seen: 0.9, library: { library_ads: 300, collected_ads: 200, share: 0.67 } }, robustness: { leader: null, disputed_shifts: [] } }).map(w => w.code);
  assert.ok(!ok.some(c => ['not_saturated', 'library_coverage', 'leader_changes', 'disputed_changes'].includes(c)));
  assert.ok(C.nextSteps({ source: 'library', share_seen: 0.4 }).some(s => s.code === 'more_queries' && /только по просьбе/.test(s.needs)));
  assert.ok(!C.nextSteps({ source: 'cc', share_seen: 0.4 }).some(s => s.code === 'more_queries'));
});

function snapshotDir(curation) {
  const rows = [
    ...Array.from({ length: 12 }, () => ad('Big One', ['q1'], { title: 'Big one video copied twelve times' })),
    ad('Big One', ['q1'], { title: 'Big one second video' }), ad('Big One', ['q1'], { title: 'Big one third video' }),
    ad('Shop B', ['q2'], { image: true }), ad('Shop C', ['q3'], { image: true }), ad('Shop D', ['q1', 'q2'], { image: true }), ad('Shop E', ['q2', 'q3'], { image: true }),
    ad('Shop F', ['q4'], { image: true }), ad('Shop G', ['q4'], { image: true }),
    ad('<img src=x onerror=alert(1)>', ['q2'], { image: true }), ad('=HYPERLINK("http://evil.example","x")', ['q3'], { image: true }),
    ...['Shop X', 'Shop Y', 'Shop Z'].map(p => ad(p, ['q1']))
  ];
  const dir = mkdtempSync(path.join(tmpdir(), 'tt-objective-'));
  writeFileSync(path.join(dir, 'ads.csv'), C.toCsv(rows));
  writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ date: new Date(NOW * 1000).toISOString(), source: 'library', country: 'PL', queries: ['q1', 'q2', 'q3', 'q4'], totals: { q1: 1200, q2: 40, q3: 3, q4: null } }));
  writeFileSync(path.join(dir, 'curation.json'), JSON.stringify(curation || { criterion: 'sells the same thing', confirmed: true, exclude: [], disputed: { 'Shop X': 'mixed', 'Shop Y': 'mixed', 'Shop Z': 'mixed' } }));
  return dir;
}

test('loadSnapshot: TikTok\'s count, completeness and robustness reach the report; the disputed decision is flipped either way', () => {
  const snap = loadSnapshot(snapshotDir(), null, { now: NOW });
  assert.equal(snap.query_stats.find(q => q.query === 'q1').coverage, 0.02); // 18 of 1200
  const c = snap.report.completeness;
  assert.equal(c.unit, 'competitors');
  assert.equal(c.advertisers, 12, 'no whitelist: the disputed advertisers are in the report');
  assert.equal(snap.report.robustness.disputed_mode, 'without');
  assert.equal(snap.report.robustness.disputed_advertisers, 3);
  const codes = snap.warnings.map(w => w.code);
  for (const code of ['not_saturated', 'leader_changes', 'disputed_changes', 'library_coverage']) assert.ok(codes.includes(code), code);
  assert.ok(snap.next_steps.some(s => s.code === 'more_queries'));
  // with a whitelist the disputed advertisers are out of the report: the check adds them back
  const include = Object.fromEntries(['Big One', 'Shop B', 'Shop C', 'Shop D', 'Shop E', 'Shop F', 'Shop G'].map(p => [p, 'shop']));
  const wl = loadSnapshot(snapshotDir({ criterion: 'x', confirmed: true, include, disputed: { 'Shop X': 'mixed', 'Shop Y': 'mixed', 'Shop Z': 'mixed' } }), null, { now: NOW });
  assert.equal(wl.report.completeness.advertisers, 7);
  assert.equal(wl.report.robustness.disputed_mode, 'with');
  const video = wl.report.robustness.shares.find(s => s.metric === 'format' && s.value === 'Видео');
  assert.deepEqual([video.share, video.with_disputed], [0.14, 0.4]); // 1 of 7, 4 of 10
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
  for (const s of ['Насколько устойчивы цифры', 'Оценка Chao2', 'Усилия рекламодателей (не бюджет)', 'TikTok показывает по', '95% интервал', 'Без спорных', 'Без него', 'Собрано, %', 'Роликов в показе', 'По рекламодателям (сколько рекламодателей используют): двери']) assert.ok(html.ru.includes(s), s);
  assert.ok(!html.ru.includes('<img src=x'), 'a page name is text, never markup');
  assert.ok(html.ru.includes('&lt;img src=x onerror=alert(1)&gt;'));
  for (const s of ['Наскільки стійкі цифри', 'Оцінка Chao2', 'Зусилля рекламодавців (не бюджет)', 'TikTok показує за', '95% інтервал', 'Без спірних', 'Без нього', 'Зібрано, %', 'Роликів у показі', 'Частка рекламодавців, у яких це є', 'Кількість оголошень завищує']) assert.ok(html.uk.includes(s), s);
  for (const s of ['Насколько устойчивы цифры', 'Оценка Chao2 (нижняя', 'Доля рекламодателей, у которых', 'Число объявлений завышает', 'Запросы, скорее всего', 'уникальных роликов) доли', 'Роликов в показе']) assert.ok(!html.uk.includes(s), 'left in Russian: ' + s);
});

test('HTML: survival of stopped creatives in both languages', () => {
  const rows = [
    ...Array.from({ length: 8 }, (_, i) => ad('Shop A', ['q1'], { image: true, age: 60, lastAgo: 55, title: 'Picture test number ' + i })),
    ...Array.from({ length: 4 }, (_, i) => ad('Shop B', ['q1'], { age: 60, lastAgo: 20, title: 'Long video ' + i })),
    ...Array.from({ length: 3 }, () => ad('Shop C', ['q1']))
  ];
  const dir = mkdtempSync(path.join(tmpdir(), 'tt-survival-'));
  writeFileSync(path.join(dir, 'ads.csv'), C.toCsv(rows));
  writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ date: new Date(NOW * 1000).toISOString(), source: 'library', country: 'PL', queries: ['q1'] }));
  const get = lang => {
    const out = path.join(dir, lang + '.html');
    const r = spawnSync('node', [path.join(SCRIPTS, 'export_html.js'), dir, '--lang', lang, '--out', out], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return readFileSync(out, 'utf8');
  };
  const ru = get('ru'), uk = get('uk');
  assert.ok(ru.includes('Что пробовали и бросили') && ru.includes('Выключено быстро'));
  for (const s of ['Що пробували й кинули', 'Унікальних роликів, уперше показаних', 'Вимкнено швидко', 'групи менше 5 роликів не показано']) assert.ok(uk.includes(s), s);
  for (const s of ['Уникальных роликов, впервые', 'Выключено быстро', 'Чем выше доля']) assert.ok(!uk.includes(s), 'left in Russian: ' + s);
});

test('Excel: sheets "Устойчивость", "Усилия" (Ukrainian names with --lang uk); a page name is never a formula', { skip: !XLSX && 'openpyxl is not installed' }, () => {
  const dir = snapshotDir();
  for (const [lang, names] of [['ru', ['Устойчивость', 'Усилия']], ['uk', ['Стійкість', 'Зусилля']]]) {
    const out = path.join(dir, lang + '.xlsx');
    const r = py(path.join(SCRIPTS, 'export_xlsx.py'), dir, '--lang', lang, '--out', out);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const check = py('-c', [
      'import sys, json, openpyxl',
      'wb = openpyxl.load_workbook(sys.argv[1])',
      'cells = [c for ws in wb for row in ws.iter_rows() for c in row if isinstance(c.value, str) and "HYPERLINK" in c.value]',
      'print(json.dumps({"sheets": wb.sheetnames, "types": [c.data_type for c in cells], "query_cols": [c.value for c in wb[sys.argv[2]][1]], "effort_cols": [c.value for c in wb[sys.argv[3]][1]]}))'
    ].join('\n'), out, lang === 'ru' ? 'Запросы' : 'Запити', names[1]);
    assert.equal(check.status, 0, check.stderr);
    const got = JSON.parse(check.stdout.trim().split('\n').pop());
    for (const s of names) assert.ok(got.sheets.includes(s), lang + ': ' + s + ' in ' + got.sheets.join(', '));
    assert.ok(got.types.length >= 1 && got.types.every(t => t === 's'), 'the hostile page name stays text: ' + got.types);
    assert.ok(got.query_cols.includes(lang === 'ru' ? 'Собрано, %' : 'Зібрано, %'));
    assert.ok(got.effort_cols.includes(lang === 'ru' ? 'Охват, не меньше' : 'Охоплення, не менше'));
  }
});
