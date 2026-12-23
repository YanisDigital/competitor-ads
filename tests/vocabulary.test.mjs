// New queries from the market's own words, and the merge that adds a second search to the first. Synthetic data only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'plugins');
for (const plugin of ['meta-ads-niche-report', 'tiktok-ads-niche-report']) {
  const SCRIPTS = path.join(root, plugin, 'skills', plugin, 'scripts');
  const C = require(path.join(SCRIPTS, 'collector.js'));
  const tt = plugin.startsWith('tiktok');
  let id = 1000;
  const ad = (page, title, kws = ['q']) => ({ id: String(id++), page, title, body: '', kws, start: 1790000000, last: 1795000000, source: 'library' });
  const terms = list => list.map(x => x.term);
  const stats = [{ query: 'епіляція Одеса', rate_limited: true, coverage: null }, { query: 'манікюр Одеса', coverage: null }];

  test(plugin + ': vocabulary counts advertisers, groups word forms, compares with the noise', () => {
    const rows = [
      ...Array.from({ length: 9 }, () => ad('Salon A', 'Шугаринг щодня')),
      ad('Salon B', 'Лазерна епіляція. Шугаринг'), ad('Salon C', 'Лазерна епіляція, шугарингу ціна'), ad('Salon D', 'Салонні штори'), ad('Salon E', 'Манікюр класичний'), ad('Salon F', 'манікюр класичний'),
      ...Array.from({ length: 5 }, () => ad('Salon G', 'Педикюр'))
    ];
    const noise = ['N1', 'N2', 'N3', 'N4'].map(p => ad(p, 'Салонні штори, класичний'));
    const v = C.marketVocabulary(rows, noise, { stats, ignore: ['Одеса'] });
    const s = v.new_words.find(x => x.term === 'шугаринг');
    assert.deepEqual([s.competitors, s.noise_advertisers, s.share], [3, 0, 0.43], 'nine ads of one salon are one vote');
    assert.ok(!terms(v.new_words).includes('педикюр'), 'one advertiser is a habit');
    assert.deepEqual(terms(v.narrower), ['лазерна епіляція'], 'adds a word to the cut query; the manicure query was not cut');
    assert.deepEqual(v.narrower[0].extends, ['епіляція Одеса']);
    assert.ok(!terms(v.new_words).includes('епіляція'), 'already asked');
    assert.ok(!terms(v.new_words).includes('класичний'), 'the noise says it more often');
  });

  test(plugin + ': no own names, links, offers, city or template fields; hostile words and text are safe', () => {
    const t = 'constructor __proto__ знижка в Одесі {{product.name}} https://tracker.example/zzz Ґудзик; ';
    const v = C.marketVocabulary([ad('Ґудзик', t), ad('Ґудзик Плюс', t), ad('Shop C', 'x')], [], { stats, ignore: ['Одеса'] });
    const all = terms([...v.new_words, ...v.narrower]).join(' ');
    assert.ok(all.includes('constructor'));
    for (const w of ['ґудзик', 'tracker', 'zzz', 'product', 'знижка', 'одес']) assert.ok(!all.includes(w), w);
    assert.equal(v.new_words[0].noise_advertisers, null, 'nothing was removed: no contrast');
    for (const evil of ['a'.repeat(30000), '{{'.repeat(15000), 'a@'.repeat(15000), "а'".repeat(15000), 'и '.repeat(15000), ' -'.repeat(15000)]) {
      const t0 = Date.now();
      C.marketVocabulary([ad('A', evil), ad('B', evil)], [], { stats: [] });
      assert.ok(Date.now() - t0 < 1500, evil.slice(0, 4) + ' ' + (Date.now() - t0));
    }
  });

  const snap = (dir, rows, run, cur) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'ads.csv'), C.toCsv(rows));
    writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ date: '2026-12-01T00:00:00Z', country: tt ? 'PL' : 'UA', ...(tt ? { source: 'library', period_days: 30 } : {}), ...run }));
    if (cur) writeFileSync(path.join(dir, 'curation.json'), JSON.stringify(cur));
  };
  const node = (...a) => spawnSync('node', [path.join(SCRIPTS, a[0]), ...a.slice(1)], { encoding: 'utf8' });

  test(plugin + ': suggest_queries.js prints the vocabulary; disputed advertisers are neither side; none without curation', () => {
    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'vocab-')), 's');
    const rows = [ad('Salon A', 'Шугаринг в Одесі'), ad('Salon B', 'Шугаринг в Одесі'), ad('Noise', 'Штори'), ad('Maybe', 'Шугаринг')];
    snap(dir, rows, { queries: ['q'] });
    assert.equal(JSON.parse(node('suggest_queries.js', dir).stdout).vocabulary, undefined);
    snap(dir, rows, { queries: ['q'] }, { include: { 'Salon A': 'x', 'Salon B': 'x' }, disputed: { Maybe: 'mixed' } });
    const r = node('suggest_queries.js', dir, '--ignore', 'Одеса');
    assert.equal(r.status, 0, r.stderr);
    const v = JSON.parse(r.stdout).vocabulary;
    assert.deepEqual([v.competitors, v.noise_advertisers], [2, 1]);
    assert.deepEqual(terms(v.new_words), ['шугаринг']);
  });

  test(plugin + ': merge.js keeps the result counts of every folder and names the advertisers nobody reviewed', () => {
    const base = mkdtempSync(path.join(tmpdir(), 'merge-'));
    const [a, b, out] = ['a', 'b', 'out'].map(x => path.join(base, x));
    const counts = tt ? 'totals' : 'library_counts';
    const shared = ad('Shop A', 'one', ['q1']);
    snap(a, [shared], { queries: ['q1'], [counts]: { q1: 10 } }, { include: { 'Shop A': 'x' } });
    snap(b, [{ ...shared, kws: ['q2'] }, ad('Shop B', 'two', ['q2'])], { queries: ['q2'], [counts]: { q2: 20 } });
    if (tt) { writeFileSync(path.join(a, 'details.json'), '{"ads":{"1":{"cta":"A"}}}'); writeFileSync(path.join(b, 'details.json'), '{"ads":{"2":{"cta":"B"}}}'); }
    const r = node('merge.js', out, a, b);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /2 ads, 2 advertisers, 2 queries[\s\S]*review them: Shop B/);
    const run = JSON.parse(readFileSync(path.join(out, 'run.json'), 'utf8'));
    assert.deepEqual(run[counts], { q1: 10, q2: 20 });
    assert.deepEqual(C.parseCsv(readFileSync(path.join(out, 'ads.csv'), 'utf8')).find(x => x.id === shared.id).kws, ['q1', 'q2']);
    if (tt) assert.deepEqual(Object.keys(JSON.parse(readFileSync(path.join(out, 'details.json'), 'utf8')).ads), ['1', '2']);
    snap(b, [shared], { queries: ['q2'], country: 'DE' });
    assert.equal(node('merge.js', path.join(base, 'no'), a, b).status, 1, 'another country is not comparable');
  });
}
