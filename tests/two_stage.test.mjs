// Two stages by default: keyword search (stage 1), then every ad of up to 15 largest competitors (--pages-of, stage 2).
// The report of a full collection is built on all ads of the collected competitors plus the search ads of the others;
// queries and completeness come from the search snapshot next to it. Synthetic data only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import C from '../plugins/meta-ads-niche-report/skills/meta-ads-niche-report/scripts/collector.js';
import R from '../plugins/meta-ads-niche-report/skills/meta-ads-niche-report/scripts/report.js';

const { withSearchRows, searchVsFull, collectedPages, queryMatch, nextSteps, toCsv } = C;
const { loadSnapshot } = R;
const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'plugins', 'meta-ads-niche-report', 'skills', 'meta-ads-niche-report', 'scripts');
const NOW = Date.UTC(2026, 11, 1) / 1000;
const DAY = 86400;
const py = (...a) => spawnSync('python', a, { encoding: 'utf8', cwd: SCRIPTS, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
const XLSX = py('-c', 'import openpyxl').status === 0;

let n = 0;
const PAGE_IDS = { 'Salon A': '101', 'Salon B': '102', 'Salon C': '103', 'Noise Shop': '104' };
const ad = (page, kws, extra = {}) => ({
  id: String(5000 + ++n), page, page_id: PAGE_IDS[page], start: NOW - (20 + n) * DAY, active: true, fmt: 'IMAGE', variants: 1, cta: 'Learn more',
  link: 'https://' + page.toLowerCase().replace(/[^a-z]+/g, '') + '.example/', platforms: 'facebook', kws, title: 'Offer ' + n, body: 'manicure text ' + n, ...extra
});

// Stage 1: A has 2 ads in search, B 1, C 1, plus a non-competitor. Stage 2 collected A (6 ads, 1 stopped) and B (3).
function searchRows() {
  return [ad('Salon C', ['nails']), ad('Salon A', ['manicure']), ad('Salon A', ['nails']), ad('Salon B', ['manicure']), ad('Noise Shop', ['manicure'])];
}
function fullRows() {
  return [...Array.from({ length: 6 }, (_, i) => ad('Salon A', ['page: Salon A'], i === 0 ? { active: false, end: NOW - 2 * DAY } : {})), ...Array.from({ length: 3 }, () => ad('Salon B', ['page: Salon B']))];
}
const CURATION = { criterion: 'nail salons', confirmed: true, include: { 'Salon A': 'salon', 'Salon B': 'salon', 'Salon C': 'salon' } };

function twoStageDirs({ pagesOf } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'two-stage-'));
  const src = path.join(root, '2026-12-01'), full = path.join(root, '2026-12-01-full');
  mkdirSync(src); mkdirSync(full);
  writeFileSync(path.join(src, 'ads.csv'), toCsv(searchRows()));
  writeFileSync(path.join(src, 'run.json'), JSON.stringify({ date: '2026-12-01T10:00:00Z', country: 'UA', queries: ['manicure', 'nails'], rate_limited_queries: [] }));
  writeFileSync(path.join(src, 'curation.json'), JSON.stringify(CURATION));
  writeFileSync(path.join(full, 'ads.csv'), toCsv(fullRows()));
  // the path as typed when collecting: not valid from here, so the sibling with the same name is found
  writeFileSync(path.join(full, 'run.json'), JSON.stringify({ date: '2026-12-01T12:00:00Z', country: 'UA', queries: ['page: Salon A', 'page: SALON  B'], pages_of: pagesOf || 'out/nails/2026-12-01', rate_limited_queries: [] }));
  writeFileSync(path.join(full, 'curation.json'), JSON.stringify(CURATION));
  return { root, src, full };
}

test('collectedPages reads the --pages-of labels without case or extra spaces; queryMatch has nothing to check on them', () => {
  assert.deepEqual([...collectedPages(['manicure', 'page: Salon A', 'page:  SALON  b '])].sort(), ['salon a', 'salon b']);
  assert.equal(queryMatch({ kws: ['page: Salon A'], title: 'x', body: 'y' }), null, 'an ad of a full collection was not found by words');
  assert.equal(queryMatch({ kws: ['manicure'], title: 'manicure', body: '' }), true);
});

test('withSearchRows adds the search ads of the competitors stage 2 did not collect, marked from_search', () => {
  const rows = withSearchRows(fullRows(), searchRows(), ['page: Salon A', 'page: Salon B']);
  const extra = rows.filter(r => r.from_search);
  assert.deepEqual(extra.map(r => r.page).sort(), ['Noise Shop', 'Salon C'], 'the collected pages keep only their full ads');
  assert.equal(rows.length, 9 + 2);
});

test('searchVsFull: ads in search against all ads, per competitor and in total', () => {
  const s = searchRows().filter(r => r.page !== 'Noise Shop');
  const rows = withSearchRows(fullRows(), s, ['page: Salon A', 'page: Salon B']);
  const v = searchVsFull(rows, s, ['page: Salon A', 'page: Salon B']);
  assert.equal(v.competitors, 3);
  assert.equal(v.collected, 2);
  assert.deepEqual(v.search_only, ['Salon C']);
  assert.equal(v.search_ads, 3);
  assert.equal(v.full_ads, 9);
  assert.equal(v.ratio, 3);
  const a = v.pages.find(p => p.page === 'Salon A');
  assert.deepEqual([a.search_ads, a.full_ads, a.full_active, a.ratio, a.collected], [2, 6, 5, 3, true]);
  const c = v.pages.find(p => p.page === 'Salon C');
  assert.deepEqual([c.search_ads, c.full_ads, c.ratio, c.collected], [1, 0, null, false]);
  assert.deepEqual(v.not_found, []);
});

test('loadSnapshot of a full collection: all ads of the collected, search ads of the others, queries and completeness from the search', () => {
  const { src, full } = twoStageDirs();
  const s = loadSnapshot(full, undefined, { now: NOW });
  assert.equal(s.report.advertisers, 3, 'Salon C stays in the report with its search ad');
  assert.equal(s.report.ads, 10, '9 full ads + 1 search ad of Salon C; the noise is curated out');
  assert.equal(s.meta.source, '2026-12-01');
  assert.deepEqual(s.query_stats.map(q => q.query), ['manicure', 'nails'], 'the queries of the search, not "page: X"');
  const search = loadSnapshot(src, undefined, { now: NOW });
  assert.deepEqual(s.report.completeness, search.report.completeness);
  assert.equal(s.report.search_vs_full.ratio, 3);
  const codes = s.warnings.map(w => w.code);
  assert.ok(codes.includes('search_only'), codes.join());
  assert.ok(codes.includes('search_saw_little'), codes.join());
  assert.ok(!codes.includes('source_missing'));
  const steps = s.next_steps.map(x => x.code);
  assert.ok(steps.includes('pages_rest'), steps.join());
  assert.ok(!steps.includes('pages_of'));
});

test('the search snapshot points to its full collection instead of offering --pages-of again', () => {
  const { src } = twoStageDirs();
  const steps = loadSnapshot(src, undefined, { now: NOW }).next_steps;
  const use = steps.find(x => x.code === 'use_full');
  assert.ok(use && use.urgent, steps.map(x => x.code).join());
  assert.match(use.how, /2026-12-01-full/);
  assert.ok(!steps.some(x => x.code === 'pages_of'));
});

test('a search snapshot without a full collection: stage 2 is an urgent step after the confirmation, not "on request"', () => {
  const st = { curated: true, confirmed: true, advertisers: 12, has_image_links: true, has_page_id: true, age_days: 0, client: true, hypotheses: true, plan: true, diff: true, sites: true, preset: true };
  const p = nextSteps(st).find(x => x.code === 'pages_of');
  assert.ok(p && p.urgent);
  assert.doesNotMatch(p.needs, /только по просьбе/);
  assert.match(p.how, /-full/);
  const waiting = nextSteps({ ...st, confirmed: false }).find(x => x.code === 'pages_of');
  assert.match(waiting.needs, /подтверждение/);
  assert.equal(nextSteps({ ...st, full_slice: 'x-full' }).find(x => x.code === 'pages_of'), undefined);
});

test('a full collection whose search snapshot is gone says so', () => {
  const { root, full } = twoStageDirs({ pagesOf: 'nowhere/else' });
  const s = loadSnapshot(full, undefined, { now: NOW });
  assert.ok(s.warnings.some(w => w.code === 'source_missing'), s.warnings.map(w => w.code).join());
  assert.equal(s.report.search_vs_full, undefined);
  assert.ok(existsSync(root));
});

test('scrape.py: the largest competitors first, --pages-limit cuts them, --pages and batches are never cut, default --out is <snapshot>-full', () => {
  const { src } = twoStageDirs();
  const code = [
    'import json, types, scrape',
    'pages = scrape.pages_from_snapshot(' + JSON.stringify(src) + ')',
    'A = lambda **k: types.SimpleNamespace(**{"pages": None, "pages_file": None, "pages_limit": 15, **k})',
    'print(json.dumps({"order": [p["name"] for p in pages],',
    ' "limit2": [p["name"] for p in scrape.target_pages(A(pages_limit=2), pages)],',
    ' "all": len(scrape.target_pages(A(pages_limit=0), pages)),',
    ' "named": [p["name"] for p in scrape.target_pages(A(pages_limit=1, pages=["salon c", "Salon B"]), pages)],',
    ' "batch": len(scrape.target_pages(A(pages_limit=1, pages_file="x.json"), pages)),',
    ' "out": scrape.default_pages_out(' + JSON.stringify(src + path.sep) + ')}))'
  ].join('\n');
  const r = py('-c', code);
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.deepEqual(o.order, ['Salon A', 'Salon C', 'Salon B'], 'by ads in the snapshot, largest first; a tie keeps the snapshot order');
  assert.deepEqual(o.limit2, ['Salon A', 'Salon C']);
  assert.equal(o.all, 3);
  assert.deepEqual(o.named, ['Salon C', 'Salon B']);
  assert.equal(o.batch, 3, 'a batch of run_in_batches is chosen already');
  assert.equal(path.resolve(o.out), path.resolve(src + '-full'));
});

test('scrape.py refuses a full collection as the source and the source itself as --out', () => {
  const { src, full } = twoStageDirs();
  const a = py('scrape.py', '--pages-of', full);
  assert.notEqual(a.status, 0);
  assert.match(a.stderr + a.stdout, /keyword snapshot/);
  const b = py('scrape.py', '--pages-of', src, '--out', src);
  assert.notEqual(b.status, 0);
  assert.match(b.stderr + b.stdout, /new folder/);
  const c = py('scrape.py', '--pages-of', src, '--pages-limit', '-1');
  assert.notEqual(c.status, 0);
});

test('HTML: section "Поиск и полный сбор", translated with --lang uk; Excel gets its sheet', () => {
  const { full } = twoStageDirs();
  const html = {};
  for (const lang of ['ru', 'uk']) {
    const out = path.join(full, 'report-' + lang + '.html');
    const r = spawnSync('node', [path.join(SCRIPTS, 'export_html.js'), full, '--out', out, '--lang', lang], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    html[lang] = readFileSync(out, 'utf8');
  }
  assert.match(html.ru, /Поиск и полный сбор/);
  assert.match(html.ru, /Собрано целиком конкурентов: 2 из 3/);
  assert.match(html.ru, /только поиск/);
  for (const s of ['Пошук і повний збір', 'Зібрано повністю конкурентів: 2 з 3', 'лише пошук', 'У скільки разів більше']) assert.ok(html.uk.includes(s), s);
  for (const s of ['Поиск и полный сбор', 'Собрано целиком', 'Во сколько раз', 'Первый этап нашёл']) assert.ok(!html.uk.includes(s), 'left in Russian: ' + s);
  if (!XLSX) return;
  const x = path.join(full, 'r.xlsx');
  const r = py('export_xlsx.py', full, '--out', x);
  assert.equal(r.status, 0, r.stderr);
  const sheets = py('-c', 'import openpyxl,sys,json; wb=openpyxl.load_workbook(sys.argv[1]); ws=wb["Поиск и полный сбор"]; print(json.dumps([[c.value for c in row] for row in ws.iter_rows(min_row=4, max_col=6)]))', x);
  assert.equal(sheets.status, 0, sheets.stderr);
  const rows = JSON.parse(sheets.stdout);
  assert.deepEqual(rows[0], ['Salon A', 2, 6, 5, 3, 'да']);
  assert.deepEqual(rows.find(r => r[0] === 'Salon C'), ['Salon C', 1, null, null, null, 'только поиск']);
});

test('a full collection without its own curation.json is cleaned by the search snapshot\'s one', () => {
  const { full } = twoStageDirs();
  const own = loadSnapshot(full, undefined, { now: NOW });
  rmSync(path.join(full, 'curation.json'));
  const s = loadSnapshot(full, undefined, { now: NOW });
  assert.equal(s.report.advertisers, 3, 'the noise of the search stays out');
  assert.equal(s.report.ads, own.report.ads);
});

test('a full collection keeps the preset of its search run (hooks, seasons, policy)', () => {
  const { src, full } = twoStageDirs();
  const run = JSON.parse(readFileSync(path.join(src, 'run.json'), 'utf8'));
  writeFileSync(path.join(src, 'run.json'), JSON.stringify({ ...run, preset: 'beauty' }));
  const s = loadSnapshot(full, undefined, { now: NOW });
  assert.equal(s.meta.niche && s.meta.niche.id, 'beauty');
});
