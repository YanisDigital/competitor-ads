#!/usr/bin/env node
// Rebuilds the full report for a snapshot folder from its ads.csv with the
// collector's logic and the snapshot's niche settings: the preset named in
// run.json (presets/<id>.json) plus the folder's own niche.json. With a
// curation.json the report covers the kept advertisers / ads only. As a CLI
// it prints {report, meta, query_stats, warnings, visuals, next_steps} as
// JSON; as a module it exports loadSnapshot() and loadNicheConfig(). Used by
// export_xlsx.py, export_html.js and the other scripts, so exports always
// follow the current report logic.
//
//   node report.js out/fitness-pl/2026-10-09 [preset-id]
const fs = require('fs');
const path = require('path');
const C = require('./collector.js');

const readJson = f => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);

// A regular expression from niche.json runs over third-party text (ads, pages up to 30,000 characters): refuse one that
// backtracks badly on hostile input (nested or unbounded repeats). Each probe runs in a vm with a 300 ms timeout, so even an
// exponential expression cannot hang this check. Bounded quantifiers such as \\d{1,6} are fine.
const vm = require('vm');
const SLOW_INPUTS = ['1'.repeat(40) + '!', 'a'.repeat(40) + '!', '1 '.repeat(30) + '!', 'a-'.repeat(30) + '!', 'ab'.repeat(30) + '!', '1'.repeat(30000), 'a'.repeat(30000), '1 '.repeat(15000), 'aaaa-'.repeat(6000)];
function checkRegex(label, src, flags) {
  try { new RegExp(src, flags); } catch (e) { throw new Error('niche.json: ' + label + ' is not a valid regular expression: ' + e.message); }
  for (const a of SLOW_INPUTS) {
    try { vm.runInNewContext('new RegExp(src, flags).test(a)', { src, flags, a }, { timeout: 300 }); } catch (e) {
      if (e && e.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw new Error('niche.json: ' + label + ' is too slow on a hostile text (nested or unbounded repeats): use bounded quantifiers like \\d{1,6}');
      throw e;
    }
  }
}

// The shape of niche.json, checked before anything reads it, so a wrong type gives a clear message instead of a crash deep in the report.
function validateNiche(n) {
  const bad = (k, want) => { throw new Error('niche.json: "' + k + '" must be ' + want); };
  if (n === null || typeof n !== 'object' || Array.isArray(n)) bad('(the file)', 'an object');
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  if (n.extra_hooks !== undefined && !isObj(n.extra_hooks)) bad('extra_hooks', 'an object {"hook name": "regular expression"}');
  for (const k of ['noise', 'skip_hooks', 'query_ignore']) if (n[k] !== undefined && !(Array.isArray(n[k]) && n[k].every(x => typeof x === 'string'))) bad(k, 'a list of strings');
  for (const k of ['title', 'currency', 'policy']) if (n[k] !== undefined && typeof n[k] !== 'string') bad(k, 'a string');
  if (n.business_type !== undefined && !['product', 'service'].includes(n.business_type)) bad('business_type', '"product" or "service"');
  for (const k of ['local', 'base_hooks', 'query_match']) if (n[k] !== undefined && typeof n[k] !== 'boolean') bad(k, 'true or false');
  if (n.seasons !== undefined) {
    if (!Array.isArray(n.seasons)) bad('seasons', 'a list: [{"name": "...", "from": "MM-DD", "to": "MM-DD", "note": "..."}] (an object is not accepted)');
    n.seasons.forEach((x, i) => {
      if (!isObj(x) || typeof x.name !== 'string' || !/^[0-9]{2}-[0-9]{2}$/.test(x.from || '') || !/^[0-9]{2}-[0-9]{2}$/.test(x.to || '')) bad('seasons[' + i + ']', '{"name": "...", "from": "MM-DD", "to": "MM-DD"}');
    });
  }
}

function loadNicheConfig(dir, presetId) {
  const meta = readJson(path.join(dir, 'run.json')) || {};
  const id = presetId || meta.preset;
  if (id && !/^[a-z0-9-]+$/.test(id)) throw new Error('Bad preset id: ' + id);
  const preset = id ? readJson(path.join(__dirname, '..', 'presets', id + '.json')) : null;
  const niche = readJson(path.join(dir, 'niche.json'));
  if (niche !== null) validateNiche(niche);
  for (const [k, src] of Object.entries((niche && niche.extra_hooks) || {})) {
    checkRegex('hook "' + k + '"', src, 'u');
  }
  const config = preset || niche ? { ...(preset || {}), ...(niche || {}), extra_hooks: { ...((preset && preset.extra_hooks) || {}), ...((niche && niche.extra_hooks) || {}) } } : null;
  return { config, preset_id: preset ? id : null, niche_file: !!niche };
}

// A full collection (run.json pages_of): the keyword snapshot it was built from. pages_of is the path as typed when
// collecting (relative to that working folder), so the sibling with the same name is tried too.
function sourceDir(dir, pagesOf) {
  const self = path.resolve(dir);
  for (const d of [path.resolve(pagesOf), path.resolve(dir, '..', path.basename(String(pagesOf)))]) {
    if (d !== self && fs.existsSync(path.join(d, 'ads.csv'))) return d;
  }
  return null;
}

// The full collection (stage 2) of a keyword snapshot, when it lies next to it as <snapshot>-full.
function fullSibling(dir) {
  const d = path.resolve(dir) + '-full';
  const run = readJson(path.join(d, 'run.json'));
  return run && run.pages_of && fs.existsSync(path.join(d, 'ads.csv')) ? path.basename(d) : '';
}

// opts0.now (unix seconds) pins "today" for the snapshot age in next_steps.
// A full collection (--pages-of) is reported together with its keyword snapshot: all ads of the collected competitors
// plus the search ads of the others; queries and completeness come from the search.
function loadSnapshot(dir, presetOverride, opts0 = {}) {
  const meta = readJson(path.join(dir, 'run.json')) || {};
  const ts = meta.date ? Date.parse(meta.date) / 1000 : fs.statSync(path.join(dir, 'ads.csv')).mtimeMs / 1000;
  const src = meta.pages_of && !opts0.noSource ? sourceDir(dir, meta.pages_of) : null;
  // a full collection keeps the niche settings of its search: the preset of the search run (hooks, seasons, policy)
  const srcPreset = src && !meta.preset ? (readJson(path.join(src, 'run.json')) || {}).preset : null;
  const niche = loadNicheConfig(dir, presetOverride || srcPreset || undefined);
  const preset = niche.config;
  // details.json (details.py): { ads: { id: fields from the ad's details page } }, merged over ads.csv.
  const det = readJson(path.join(dir, 'details.json'));
  const search = src ? loadSnapshot(src, presetOverride, { ...opts0, noSource: true, curation: undefined }) : null;
  const fullRows = C.parseCsv(fs.readFileSync(path.join(dir, 'ads.csv'), 'utf8'))
    .map(r => (det && det.ads && det.ads[r.id] ? C.mergeDetails(r, det.ads[r.id]) : r));
  const allRows = search ? C.withSearchRows(fullRows, search.allRows, meta.queries) : fullRows;
  const source = meta.source || (allRows[0] && allRows[0].source) || 'library';
  // opts0.curation: another snapshot's curation (compare.js applies the older one to a newer snapshot without its own).
  // a full collection without its own curation.json is cleaned by the search's one (else the search noise comes back)
  const curation = opts0.curation !== undefined ? opts0.curation : (readJson(path.join(dir, 'curation.json')) || (src ? readJson(path.join(src, 'curation.json')) : null));
  const cur = C.applyCuration(allRows, curation);
  let rows = cur.rows;
  const opts = { longDays: meta.long_days || 60, now: ts, country: meta.country || '', source };
  if (preset) {
    opts.extraHooks = preset.extra_hooks || {};
    opts.noise = preset.noise || [];
    if (preset.currency) opts.currency = preset.currency;
    if (preset.base_hooks === false) opts.baseHooks = false;
    if (preset.local === false) opts.local = false;
    if (preset.business_type === 'product') opts.businessType = 'product'; // goods: no hooks of salons and courses among the free angles // an online niche: no "first visit", "before/after", "sign up", "address" among the free angles
    if (Array.isArray(preset.skip_hooks)) opts.skipHooks = preset.skip_hooks;
  }
  if (meta.cities && meta.cities.length) opts.cities = meta.cities;
  // The Library matches any word of a query, also in the advertiser's name: how many ads lack the words of their query?
  // (the cities of the run and query_ignore are not required in the ad text). With "query_match": true in niche.json
  // or a preset those ads leave the report; otherwise they are only counted and warned about.
  const queryIgnore = [...((preset && preset.query_ignore) || []), ...(meta.cities || [])];
  const queryEnforced = !!(preset && preset.query_match === true);
  const looseIds = new Set(source === 'library' ? rows.filter(r => C.queryMatch(r, null, queryIgnore) === false).map(r => r.id) : []);
  const queryCheck = { loose_ads: looseIds.size, ads_checked: source === 'library' ? rows.length : 0, enforced: queryEnforced };
  if (queryEnforced && looseIds.size) rows = rows.filter(r => !looseIds.has(r.id));
  const stats = search ? search.query_stats : C.queryStats(allRows, rows, { queries: meta.queries, limited: meta.capped_queries, totals: meta.totals, curated: !!curation });
  const curationMeta = curation ? { curation: { excluded_ads: cur.excluded_ads, excluded_pages: cur.excluded_pages, kept_pages: new Set(rows.map(r => r.page)).size, types: cur.types, not_found: cur.not_found, criterion: cur.criterion, confirmed: cur.confirmed, context: cur.context, notes: curation.notes || '' } } : {};
  const manifest = readJson(path.join(dir, 'creatives', 'manifest.json'));
  const visuals = manifest ? C.creativesSummary(rows, readJson(path.join(dir, 'creatives.json')), manifest, { longDays: opts.longDays, country: opts.country }) : null;
  const report = C.buildReport(rows, opts);
  // Where an Instagram profile leads next (profiles.json from profiles.js); no key when no ad leads to a profile.
  const funnel = source === 'library' ? C.profileFunnel(rows, readJson(path.join(dir, 'profiles.json'))) : null;
  if (funnel) report.profile_funnel = funnel;
  if (source === 'library') {
    // How much of the market the queries saw, and how firm the shares are. The disputed advertisers (curation.json →
    // disputed) are out of the report with a whitelist and in it without one: the check flips that decision.
    report.completeness = search ? search.report.completeness : C.completeness(rows, { queries: meta.queries, stats, curated: !!curation });
    if (search) report.search_vs_full = C.searchVsFull(rows, search.rows, meta.queries); // how much the search saw of each competitor
    const disputed = new Set(Object.keys((curation && curation.disputed && typeof curation.disputed === 'object' && !Array.isArray(curation.disputed)) ? curation.disputed : {}).map(C.pageKey));
    let altRows = null, altMode = null;
    if (disputed.size) {
      const isDisputed = r => disputed.has(C.pageKey(r.page));
      if (rows.some(isDisputed)) { altRows = rows.filter(r => !isDisputed(r)); altMode = 'without'; } else {
        const ids = new Set(rows.map(r => r.id));
        const extra = allRows.filter(r => isDisputed(r) && !ids.has(r.id) && !(queryEnforced && looseIds.has(r.id)));
        if (extra.length) { altRows = rows.concat(extra); altMode = 'with'; }
      }
    }
    report.robustness = C.robustness(rows, { ...opts, altRows, altMode });
  }
  // Details are counted per unique creative: copies of one video share them.
  const creatives = C.uniqueTexts(rows.filter(r => r.source === 'library')).uniqRows;
  const unchecked = creatives.filter(r => !r.details).length;
  const warnings = C.snapshotWarnings({ source, advertisers: report.advertisers, ads: report.ads, creatives: creatives.length, unchecked, queryStats: stats, ts, preset,
    curated: !!curation, queryCheck, dominant: report.dominant, completeness: report.completeness, robustness: report.robustness, currencyUnknown: report.prices && report.prices.currency_unknown ? meta.country : '',
    curation: curation ? { criterion: cur.criterion, confirmed: cur.confirmed, types_kept: cur.types_kept } : null,
    pagesOf: !!meta.pages_of, sourceMissing: meta.pages_of && !src && !opts0.noSource ? String(meta.pages_of) : '', searchVsFull: report.search_vs_full || null,
    blocked: meta.blocked || '', queriesDone: (meta.queries || []).length, queriesPlanned: meta.queries_planned })
    .concat(visuals ? visuals.warnings : []);
  const has = f => fs.existsSync(path.join(dir, f));
  const now = opts0.now || Date.now() / 1000;
  const next_steps = C.nextSteps({
    source, curated: !!curation, confirmed: !!curation && cur.confirmed, advertisers: report.advertisers, unchecked, age_days: Math.max(0, (now - ts) / 86400),
    manifest: !!manifest, downloaded: visuals ? visuals.downloaded : 0, labeled: visuals ? visuals.labeled : 0,
    client: has('client.json') || fs.existsSync(path.join(path.dirname(path.resolve(dir)), 'client.json')),
    hypotheses: has('hypotheses.json'), lint: has('hypotheses_lint.json'), plan: has('test_plan.json'), sites: has('sites.json'), diff: has('diff.json'), preset: !!niche.preset_id, niche: niche.niche_file,
    cc_details: source === 'cc' && rows.some(r => r.details), library_country: C.isLibraryCountry(meta.country),
    ig_profiles: report.profile_funnel ? report.profile_funnel.profiles : 0, ig_unchecked: report.profile_funnel ? report.profile_funnel.unchecked : 0,
    blocked: !!meta.blocked, queries: (meta.queries || []).length, queries_remaining: (meta.queries_remaining || []).length,
    empty_market: !!curation && source === 'library' && report.advertisers <= 2,
    share_seen: report.completeness ? report.completeness.share_seen : null,
    pages_of: !!meta.pages_of, full_slice: meta.pages_of || source !== 'library' ? '' : fullSibling(dir), search_only: report.search_vs_full ? report.search_vs_full.search_only.length : 0
  });
  return { report, rows, allRows, query_check: queryCheck, query_stats: stats, warnings, visuals, next_steps,
    meta: { ...meta, source, ts, preset_title: preset && preset.title, niche_file: niche.niche_file, niche: preset, ...(search ? { search_snapshot: path.basename(src) } : {}), ...curationMeta } };
}

module.exports = { loadSnapshot, loadNicheConfig, readJson };

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir || !fs.existsSync(path.join(dir, 'ads.csv'))) {
    console.error('Usage: node report.js <snapshot-folder-with-ads.csv> [preset-id]');
    process.exit(1);
  }
  let snap;
  try {
    snap = loadSnapshot(dir, process.argv[3]);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  const { report, meta, query_stats, warnings, visuals, next_steps } = snap;
  process.stdout.write(JSON.stringify({ report, meta, query_stats, warnings, visuals, next_steps }));
}
