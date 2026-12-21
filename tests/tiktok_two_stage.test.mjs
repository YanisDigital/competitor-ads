// TikTok, two stages by default: keyword search (stage 1), then every ad of up to 15 largest competitors (stage 2): one
// exact-name search each, only that advertiser's ads kept. The report of the full collection adds the search ads of the
// competitors it did not collect; queries and completeness come from the search snapshot. Synthetic data only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const SCRIPTS = path.join(__dirname, '..', 'plugins', 'tiktok-ads-niche-report', 'skills', 'tiktok-ads-niche-report', 'scripts');
const C = require(path.join(SCRIPTS, 'collector.js'));
const { loadSnapshot } = require(path.join(SCRIPTS, 'report.js'));
const HARNESS = path.join(__dirname, 'tiktok_pages_harness.py');
const HAS_PYTHON = spawnSync('python', ['--version']).status === 0;
const py = (...a) => spawnSync('python', a, { encoding: 'utf8', cwd: SCRIPTS, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
const XLSX = HAS_PYTHON && py('-c', 'import openpyxl').status === 0;

const NOW = Date.UTC(2026, 11, 1) / 1000;
const DAY = 86400;
let n = 0;
const ad = (name, kw, extra = {}) => {
  n++;
  return { ...C.normalizeLibraryAd({ id: String(9000 + n), name, first_shown_date: (NOW - (30 + n) * DAY) * 1000, last_shown_date: (NOW - DAY) * 1000, title: 'Trening ' + name + ' ' + n, estimated_audience: '1K-10K' }, kw), ...extra };
};

// Stage 1: Studio C first in the file, Studio A has 2 ads, B 1, C 1, plus noise. Stage 2 collected A (6) and B (3).
const searchRows = () => [ad('Studio C', 'joga'), ad('Studio A', 'joga'), ad('Studio A', 'pilates'), ad('Studio B', 'pilates'), ad('Noise Shop', 'joga')];
const fullRows = () => [...Array.from({ length: 6 }, () => ad('Studio A', 'page: Studio A')), ...Array.from({ length: 3 }, () => ad('Studio B', 'page: Studio B'))];
const CURATION = { criterion: 'studios', confirmed: true, include: { 'Studio A': 'studio', 'Studio B': 'studio', 'Studio C': 'studio' } };

function dirs({ pagesOf, fullCuration = true } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'tt-two-'));
  const src = path.join(root, '2026-12-01'), full = path.join(root, '2026-12-01-full');
  mkdirSync(src); mkdirSync(full);
  writeFileSync(path.join(src, 'ads.csv'), C.toCsv(searchRows()));
  writeFileSync(path.join(src, 'run.json'), JSON.stringify({ date: '2026-12-01T10:00:00Z', source: 'library', country: 'PL', queries: ['joga', 'pilates'], totals: { joga: 3, pilates: 2 }, preset: 'fitness', period_days: 90 }));
  writeFileSync(path.join(src, 'curation.json'), JSON.stringify(CURATION));
  writeFileSync(path.join(full, 'ads.csv'), C.toCsv(fullRows()));
  writeFileSync(path.join(full, 'run.json'), JSON.stringify({ date: '2026-12-01T12:00:00Z', source: 'library', country: 'PL', queries: ['page: Studio A', 'page: STUDIO  b'], pages_of: pagesOf || 'out/fit/2026-12-01' }));
  if (fullCuration) writeFileSync(path.join(full, 'curation.json'), JSON.stringify(CURATION));
  return { root, src, full };
}

test('ownPageRows keeps only the ads of the advertiser a name search was for; other labels and plain queries stay', () => {
  const rows = [ad('Studio A', 'page: Studio A'), ad('Someone Else', 'page: Studio A'), { ...ad('Studio B', 'joga'), kws: ['joga', 'page: Studio A'] }, ad('Studio  a ', 'page: studio a')];
  const kept = C.ownPageRows(rows);
  assert.deepEqual(kept.map(r => r.page), ['Studio A', 'Studio B', 'Studio  a']);
  assert.deepEqual(kept[1].kws, ['joga'], 'the name label is dropped from an ad of another advertiser');
  assert.equal(C.queryMatch({ source: 'library', kws: ['page: Studio A'], title: 'x' }), null);
});

test('searchVsFull: ads in search against all ads and unique videos, per competitor', () => {
  const s = searchRows().filter(r => r.page !== 'Noise Shop');
  const q = ['page: Studio A', 'page: Studio B'];
  const rows = C.withSearchRows(fullRows(), s, q);
  assert.deepEqual(rows.filter(r => r.from_search).map(r => r.page), ['Studio C']);
  const v = C.searchVsFull(rows, s, q);
  assert.deepEqual([v.competitors, v.collected, v.search_ads, v.full_ads, v.ratio], [3, 2, 3, 9, 3]);
  assert.deepEqual(v.search_only, ['Studio C']);
  const a = v.pages.find(p => p.page === 'Studio A');
  assert.deepEqual([a.search_ads, a.full_ads, a.full_videos, a.ratio], [2, 6, 6, 3]);
  const c = v.pages.find(p => p.page === 'Studio C');
  assert.deepEqual([c.search_ads, c.full_ads, c.collected, c.ratio], [1, 0, false, null], 'its search ad is not counted as collected');
});

test('loadSnapshot of a full collection: queries, completeness and preset from the search, the others with their search ads', () => {
  const { src, full } = dirs();
  const s = loadSnapshot(full, undefined, { now: NOW });
  const search = loadSnapshot(src, undefined, { now: NOW });
  assert.equal(s.report.advertisers, 3);
  assert.equal(s.report.ads, 10);
  assert.equal(s.meta.search_snapshot, '2026-12-01');
  assert.equal(s.meta.source, 'library', 'the TikTok source field is untouched');
  assert.deepEqual(s.query_stats.map(q => q.query), ['joga', 'pilates']);
  assert.deepEqual(s.report.completeness, search.report.completeness);
  assert.equal(s.meta.niche && s.meta.niche.id, 'fitness', 'the preset of the search run');
  const codes = s.warnings.map(w => w.code);
  for (const c of ['search_only', 'search_saw_little']) assert.ok(codes.includes(c), codes.join());
  const steps = s.next_steps.map(x => x.code);
  assert.ok(steps.includes('pages_rest') && !steps.includes('pages_of'), steps.join());
  const srcSteps = search.next_steps;
  assert.ok(srcSteps.find(x => x.code === 'use_full' && x.urgent), srcSteps.map(x => x.code).join());
  assert.ok(!srcSteps.some(x => x.code === 'pages_of'));
});

test('a full collection without its own curation.json is cleaned by the search\'s; a missing search snapshot is said', () => {
  const a = dirs({ fullCuration: false });
  assert.equal(loadSnapshot(a.full, undefined, { now: NOW }).report.advertisers, 3);
  const b = dirs({ pagesOf: 'nowhere/else' });
  rmSync(b.src, { recursive: true });
  const s = loadSnapshot(b.full, undefined, { now: NOW });
  assert.ok(s.warnings.some(w => w.code === 'source_missing'));
  assert.equal(s.report.search_vs_full, undefined);
});

test('a search snapshot without stage 2: an urgent step, waiting for the confirmation first', () => {
  const st = { source: 'library', curated: true, confirmed: true, advertisers: 12, age_days: 0, client: true, hypotheses: true, lint: true, plan: true, diff: true, sites: true, preset: true, manifest: true, downloaded: 1, labeled: 1 };
  const p = C.nextSteps(st).find(x => x.code === 'pages_of');
  assert.ok(p && p.urgent);
  assert.match(p.how, /-full/);
  assert.match(C.nextSteps({ ...st, confirmed: false }).find(x => x.code === 'pages_of').needs, /подтверждение/);
  assert.equal(C.nextSteps({ ...st, source: 'cc' }).find(x => x.code === 'pages_of'), undefined, 'Creative Center has no advertisers');
  assert.equal(C.nextSteps({ ...st, blocked: true }).find(x => x.code === 'pages_of'), undefined, 'after a captcha: resume first');
});

function harness(blockAt, args) {
  const dir = mkdtempSync(path.join(tmpdir(), 'tt-pages-'));
  const csv = path.join(dir, 'fake.csv');
  writeFileSync(csv, C.toCsv(fullRows()));
  const r = spawnSync('python', [HARNESS, SCRIPTS, csv, String(blockAt), '--', ...args], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  const line = r.stdout.trim().split('\n').filter(l => l.startsWith('{')).pop();
  assert.ok(line, 'harness printed no result: ' + r.stdout + r.stderr);
  return { ...JSON.parse(line), stdout: r.stdout, stderr: r.stderr };
}

test('scrape.py --pages-of: exact names of the largest competitors, the search window and preset, curation copied, default <snapshot>-full', { skip: !HAS_PYTHON && 'python is not installed' }, () => {
  const { src } = dirs();
  rmSync(src + '-full', { recursive: true });
  const r = harness(0, ['--pages-of', src, '--pages-limit', '2', '--delay', '1']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.deepEqual(r.queries, ['"Studio A"', '"Studio C"'], 'largest first; a tie keeps the snapshot order');
  assert.equal(r.keep, 1, 'the ads of other advertisers are dropped before saving');
  assert.match(r.url, /region=PL/);
  const full = src + '-full';
  const run = JSON.parse(readFileSync(path.join(full, 'run.json'), 'utf8'));
  assert.equal(run.pages_of, src);
  assert.deepEqual(run.queries, ['page: Studio A', 'page: Studio C']);
  assert.equal(run.preset, 'fitness');
  assert.equal(run.period_days, 90, 'the same window as the search');
  assert.ok(existsSync(path.join(full, 'curation.json')));
  assert.ok(!('pages_remaining' in run));
  // the same command with every competitor continues in the same folder: the ads collected so far go back into the page
  const again = harness(0, ['--pages-of', src, '--pages-limit', '0', '--delay', '1']);
  assert.equal(again.code, 0, again.stdout + again.stderr);
  assert.deepEqual(again.queries, ['"Studio B"']);
  assert.ok(again.loaded > 0);
  const run2 = JSON.parse(readFileSync(path.join(full, 'run.json'), 'utf8'));
  assert.deepEqual(run2.queries, ['page: Studio A', 'page: Studio C', 'page: Studio B']);
  const done = harness(0, ['--pages-of', src, '--pages-limit', '0']);
  assert.deepEqual(done.queries, []);
  assert.match(done.stdout, /Nothing left/);
});

test('scrape.py --pages-of: a captcha keeps the finished names and lists the rest', { skip: !HAS_PYTHON && 'python is not installed' }, () => {
  const { src } = dirs();
  const out = src + '-x';
  const r = harness(2, ['--pages-of', src, '--out', out, '--delay', '1']);
  assert.equal(r.code, 3, r.stdout + r.stderr);
  const run = JSON.parse(readFileSync(path.join(out, 'run.json'), 'utf8'));
  assert.deepEqual(run.queries, ['page: Studio A']);
  assert.deepEqual(run.queries_remaining, ['page: Studio C', 'page: Studio B']);
  assert.match(run.blocked, /captcha/);
});

test('scrape.py --pages-of refuses keywords, Creative Center, a full collection as the source and the source as --out', { skip: !HAS_PYTHON && 'python is not installed' }, () => {
  const { src, full } = dirs();
  for (const [args, re] of [[['--pages-of', src, '--keywords', 'x'], /own queries/], [['--pages-of', full], /keyword snapshot/], [['--pages-of', src, '--out', src], /new folder/], [['--pages', 'Studio A'], /only together/], [['--pages-of', src, '--pages', 'Nobody', '--out', src + '-y'], /not among/]]) {
    const r = harness(0, args);
    assert.notEqual(r.code, 0, args.join(' '));
    assert.match(r.stdout + r.stderr, re, args.join(' '));
    assert.deepEqual(r.queries, []);
  }
});

test('detect_block stops on a visible captcha box even when the page text has no marker', { skip: !HAS_PYTHON && 'python is not installed' }, () => {
  const code = [
    'import asyncio, scrape',
    'class P:',
    '    def __init__(s, box): s.box = box',
    '    async def evaluate(s, expr, arg=None):',
    '        return s.box if "querySelectorAll" in expr else "welcome to the ad library"',
    'async def go(box):',
    '    try:',
    '        await scrape.detect_block(P(box)); return "ok"',
    '    except scrape.BlockedError as e: return "blocked"',
    'print(asyncio.run(go(True)), asyncio.run(go(False)))'
  ].join('\n');
  const r = py('-c', code);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'blocked ok');
});

test('HTML and Excel: section "Поиск и полный сбор", translated with --lang uk', () => {
  const { full } = dirs();
  const html = {};
  for (const lang of ['ru', 'uk']) {
    const out = path.join(full, 'r-' + lang + '.html');
    const r = spawnSync('node', [path.join(SCRIPTS, 'export_html.js'), full, '--out', out, '--lang', lang], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    html[lang] = readFileSync(out, 'utf8');
  }
  assert.match(html.ru, /Поиск и полный сбор/);
  assert.match(html.ru, /Собрано целиком конкурентов: 2 из 3/);
  for (const s of ['Пошук і повний збір', 'Зібрано повністю конкурентів: 2 з 3', 'лише пошук', 'Унікальних роликів']) assert.ok(html.uk.includes(s), s);
  for (const s of ['Поиск и полный сбор', 'Собрано целиком', 'Первый этап нашёл', 'только поиск']) assert.ok(!html.uk.includes(s), 'left in Russian: ' + s);
  if (!XLSX) return;
  const x = path.join(full, 'r.xlsx');
  const r = py('export_xlsx.py', full, '--out', x);
  assert.equal(r.status, 0, r.stderr);
  const rows = py('-c', 'import openpyxl,sys,json; ws=openpyxl.load_workbook(sys.argv[1])["Поиск и полный сбор"]; print(json.dumps([[c.value for c in row] for row in ws.iter_rows(min_row=2, max_row=4, max_col=6)]))', x);
  assert.equal(rows.status, 0, rows.stderr);
  const t = JSON.parse(rows.stdout);
  assert.deepEqual(t[0], ['Studio A', 2, 6, 6, 3, 'да']);
  assert.deepEqual(t.find(r => r[0] === 'Studio C').slice(-1), ['только поиск']);
});
