#!/usr/bin/env node
// Which queries of a curated snapshot are worth keeping? A query stays only if
// it found at least one competitor (see curation.json); the rest are listed
// with the reason. Also prints `preset_services`, ready to paste into a preset.
// `vocabulary`: words and phrases of the competitors' ads that no query asks for yet (marketVocabulary), candidates
// for the next 3-5 queries: a person picks the names of goods and services, offers and slogans stay out.
// --ignore (last): words of the queries that are not about the goods, the city in every spelling.
// The rules live in collector.js; this file wires files.
//
//   node suggest_queries.js out/craft-beer-ua-merged/2026-10-02
const fs = require('fs');
const path = require('path');
const { suggestQueries, marketVocabulary } = require('./collector.js');
const { loadSnapshot } = require('./report.js');

const snapCuration = d => { const f = path.join(d, 'curation.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
const argv = process.argv.slice(2);
const ii = argv.indexOf('--ignore');
const ignoreWords = ii >= 0 ? argv.splice(ii).slice(1) : [];
const dir = argv[0];
if (!dir || !fs.existsSync(path.join(dir, 'ads.csv'))) {
  console.error('Usage: node suggest_queries.js <snapshot-folder-with-ads.csv> [preset-id] [--ignore <city words>]');
  process.exit(1);
}
const { query_stats, meta, rows, allRows } = loadSnapshot(dir, argv[1]);
const out = suggestQueries(query_stats);
if (!out.curated) console.error('No curation.json in this folder: without it there is no way to tell competitors from noise. Curate the advertisers first.');
if (out.curated) {
  const page = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const kept = new Set(rows.map(r => page(r.page)));
  const disputed = new Set(Object.keys(((snapCuration(dir) || {}).disputed) || {}).map(page)); // undecided: neither competitors nor noise
  out.vocabulary = marketVocabulary(rows, allRows.filter(r => !kept.has(page(r.page)) && !disputed.has(page(r.page))),
    { stats: query_stats, ignore: [...((meta.niche && meta.niche.query_ignore) || []), ...(meta.cities || []), ...ignoreWords] });
}
// A niche without a preset: niche.json plus the queries that found competitors is
// a preset draft. Save it to presets/ only with the user's consent.
if (out.curated && meta.niche_file && meta.niche) {
  const { extra_hooks, noise, currency, base_hooks, online_only, seasons, policy, title } = meta.niche;
  out.preset_draft = Object.fromEntries(Object.entries({ id: '<niche-id>', title: title || '', languages: out.languages, services: out.preset_services,
    extra_hooks, noise, currency, base_hooks, online_only, seasons, policy }).filter(([, v]) => v !== undefined));
}
process.stdout.write(JSON.stringify(out, null, 2) + '\n');
