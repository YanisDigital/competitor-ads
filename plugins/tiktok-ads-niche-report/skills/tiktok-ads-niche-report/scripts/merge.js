#!/usr/bin/env node
// Merges snapshot folders into one: the ads of every folder (one row per ad id; the later folder wins the
// fields, the queries that found an ad are joined), the queries of every run.json, and a fresh report.json.
//
//   node merge.js <out-folder> <folder> [more folders...] [--force]
//
// If <out-folder> already holds a snapshot it is the first source, so `node merge.js out/x out/x/_batch2`
// adds a batch to a snapshot. The folders must be comparable (same source, country, search type and period) unless --force. curation.json and niche.json are copied from the first folder that
// has one when <out-folder> has none. The blocked / queries_remaining state is the last folder's, so a
// complete last batch clears the state of an earlier partial one.
const fs = require('fs');
const path = require('path');
const { parseCsv, toCsv, buildReport } = require('./collector.js');

const readJson = f => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);
const SAME = ['source', 'country', 'exact', 'period_days', 'cc_period', 'industry', 'pages_of'];
const STATE = ['blocked', 'queries_planned', 'queries_remaining'];
const uniq = a => [...new Set(a)];

function mergeSlices(outDir, srcDirs, opts = {}) {
  const sources = uniq([...(fs.existsSync(path.join(outDir, 'ads.csv')) ? [outDir] : []), ...srcDirs].map(d => path.resolve(d)));
  if (sources.length < 1) throw new Error('Nothing to merge: no folder with ads.csv.');
  for (const d of sources) if (!fs.existsSync(path.join(d, 'ads.csv'))) throw new Error('No ads.csv in ' + d);
  const metas = sources.map(d => readJson(path.join(d, 'run.json')) || {});
  if (!opts.force) {
    for (const k of SAME) {
      const vals = uniq(metas.map(m => JSON.stringify(m[k] === undefined ? null : m[k])));
      if (vals.length > 1) throw new Error(`The slices are not comparable: "${k}" differs (${vals.join(' vs ')}). Use --force to merge anyway.`);
    }
  }
  const pagesIn0 = new Set(parseCsv(fs.readFileSync(path.join(sources[0], 'ads.csv'), 'utf8')).map(r => r.page));
  const byId = new Map();
  for (const d of sources) {
    for (const r of parseCsv(fs.readFileSync(path.join(d, 'ads.csv'), 'utf8'))) {
      const old = byId.get(r.id);
      byId.set(r.id, old ? { ...old, ...r, kws: uniq([...(old.kws || []), ...(r.kws || [])]) } : r);
    }
  }
  const rows = [...byId.values()];
  const last = metas[metas.length - 1];
  const merged = { ...metas[0] };
  merged.date = metas.map(m => m.date).filter(Boolean).sort().pop() || merged.date;
  merged.queries = uniq(metas.flatMap(m => m.queries || []));
  merged.capped_queries = uniq(metas.flatMap(m => m.capped_queries || []));
  merged.cities = uniq(metas.flatMap(m => m.cities || []));
  merged.query_langs = Object.assign({}, ...metas.map(m => m.query_langs || {}));
  merged.totals = Object.assign({}, ...metas.map(m => m.totals || {})); // TikTok's own result counts
  for (const k of STATE) delete merged[k];
  for (const k of STATE) if (last[k] !== undefined) merged[k] = last[k];
  merged.merged_from = sources.map(d => path.relative(process.cwd(), d) || '.');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'ads.csv'), toCsv(rows), 'utf8');
  fs.writeFileSync(path.join(outDir, 'run.json'), JSON.stringify(merged, null, 2), 'utf8');
  // opened ad details (CTA, link, targeting) of every folder
  const details = sources.map(d => readJson(path.join(d, 'details.json'))).filter(Boolean);
  if (details.length) fs.writeFileSync(path.join(outDir, 'details.json'), JSON.stringify({ ...details[details.length - 1], ads: Object.assign({}, ...details.map(d => d.ads || {})) }, null, 2), 'utf8');
  const now = merged.date ? Date.parse(merged.date) / 1000 : Date.now() / 1000;
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(buildReport(rows, { longDays: merged.long_days || 60, now, country: merged.country || '', source: merged.source || 'library' }), null, 2), 'utf8');
  const newPages = uniq(rows.map(r => r.page)).filter(p => p && !pagesIn0.has(p)).sort();
  for (const f of ['curation.json', 'niche.json']) {
    if (fs.existsSync(path.join(outDir, f))) continue;
    const src = sources.find(d => fs.existsSync(path.join(d, f)));
    if (src) fs.copyFileSync(path.join(src, f), path.join(outDir, f));
  }
  return { rows: rows.length, sources: sources.length, queries: merged.queries.length, advertisers: new Set(rows.map(r => r.page)).size,
    unreviewed: fs.existsSync(path.join(outDir, 'curation.json')) ? newPages : [] };
}

module.exports = { mergeSlices };

if (require.main === module) {
  const args = process.argv.slice(2).filter(a => a !== '--force');
  const force = process.argv.includes('--force');
  if (args.length < 2) {
    console.error('Usage: node merge.js <out-folder> <folder> [more folders...] [--force]');
    process.exit(1);
  }
  try {
    const r = mergeSlices(args[0], args.slice(1), { force });
    console.log(`Merged ${r.sources} folders into ${args[0]}: ${r.rows} ads, ${r.advertisers} advertisers, ${r.queries} queries.`);
    // a whitelist drops them silently, an exclude list counts them as competitors: either way somebody has to look
    if (r.unreviewed.length) console.log(`curation.json was written before ${r.unreviewed.length} of these advertisers appeared; review them: ${r.unreviewed.slice(0, 30).join(' | ')}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
