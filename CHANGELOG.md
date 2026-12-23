# Changelog

Entries without a prefix belong to `meta-ads-niche-report`; the TikTok plugin is
versioned on its own (`tiktok-ads-niche-report`, its tags are prefixed).

## [0.18.3] and [tiktok-ads-niche-report 0.1.13] - 2026-12-23

Both plugins: `meta-ads-niche-report` and `tiktok-ads-niche-report`.

### Added
- `suggest_queries.js` prints `vocabulary`: words and phrases of the competitors' ads that no query asks for yet, one
  advertiser one vote, with the number of removed (noise) advertisers that use them. `new_words` share no word with a
  query; `narrower` add a word to a query whose results were cut short. `--ignore <words>` leaves the city out.
- TikTok: `merge.js` joins snapshots (ads, queries, TikTok's own counts, opened details).
- `merge.js` names the advertisers that `curation.json` has not seen yet.

### Changed
- The next step `more_queries` names the commands.

### Fixed
- Meta `merge.js` kept the Library's result counts (`library_counts`) of the first folder only, so the queries of the
  other folders lost their coverage.

## [tiktok-ads-niche-report 0.1.12] - 2026-12-21

Two stages by default, as in `meta-ads-niche-report` 0.18.1, for the Ad Library. Search results carry the advertiser's
name only (its id comes from the details of an ad), so stage 2 searches each competitor's name as an exact phrase and
keeps only that advertiser's ads.

### Added
- `scrape.py --pages-of <snapshot>` (`--pages`, `--pages-limit`, default 15): one exact-name search per competitor,
  largest first, labelled `page: <name>`; `keepOwnPages` / `ownPageRows` drop the ads of others that mention the name.
  Country, `--period` and preset come from the search snapshot; into `<snapshot>-full` by default; `curation.json` and
  `niche.json` are copied. At most 15 searches per run: the same command into the same folder puts the collected ads
  back into the page and continues; a captcha keeps the finished names (`queries_remaining`).
- The report of a full collection: all ads of the collected competitors plus the search ads of the others
  (`from_search`); `query_stats`, `completeness` and the preset come from the search; the search's `curation.json` when
  the folder has none. `report.search_vs_full` with unique videos; HTML section and Excel sheet "Поиск и полный сбор".
- Warnings `search_only`, `search_saw_little`, `name_not_found`, `source_missing`; next steps `pages_of` (urgent, after
  the confirmation; not for Creative Center or after a captcha), `use_full`, `pages_rest`. Ukrainian translations.

### Fixed
- A captcha box over the page (`#captcha_container`) was not detected when the page text held no marker: the run tried
  to click through it for minutes. `detect_block` now checks visible captcha containers, and the fallback search
  checks for a block first and gives up a click after 10 s.
- `queryMatch` does not check the words of `page: <name>` labels.

## [0.18.2] - 2026-12-21

### Fixed
- The report of a full collection (`--pages-of`) keeps the preset of its search run: `scrape.py` writes no preset into
  the full collection's `run.json`, so its report lost the preset's hooks, seasons and policy.

## [0.18.1] - 2026-12-21

Two stages by default: keyword search, then every ad of the competitors (`--pages-of`). The search sees only the ads of
a competitor that hold the query words (3-4 times fewer than it runs); the report is now built on all of them.

### Added
- `scrape.py --pages-limit N` (default 15): the second stage collects the N largest competitors of the snapshot (most
  ads in the search; a tie keeps the snapshot order) in one batch; `0` = every competitor, in batches of 15 with pauses.
  `--pages` and the batches of a run are never cut. Without `--out` the full collection goes to `<snapshot>-full`.
- A full collection is reported together with its search snapshot (`report.js` finds it by `pages_of` in `run.json`,
  or as the sibling folder of that name): all ads of the collected competitors plus the search ads of the others
  (`from_search`, so they keep their place in the shares); `query_stats` and `completeness` come from the search. A
  full collection without its own `curation.json` (made before it was copied) is cleaned by the search snapshot's one.
- `report.search_vs_full` (`searchVsFull` in `collector.js`): per competitor ads in the search, all ads, live ads, the
  ratio and whether it was collected. HTML section and Excel sheet "Поиск и полный сбор"; Ukrainian translations.
- Warnings `search_only` (competitors kept with their search ads only), `search_saw_little` (the search saw half or
  less), `source_missing` (the search snapshot is not found). Next steps: `pages_of` is now an urgent step of the usual
  run after the confirmation, `use_full` in a search snapshot that has `<snapshot>-full` next to it, `pages_rest` in a
  full collection with competitors left.

### Changed
- `SKILL.md` and both READMEs: the usual run has stage 2 right after the confirmed curation; creatives, report and
  exports go by `<snapshot>-full`. Skipped (and said why) in express runs, an empty market, after a captcha and on
  snapshots without `page_id`.
- `scrape.py --pages-of` into a folder that already holds a run of the same source only collects what is missing (it
  used to overwrite a complete run of up to 15 pages); a full collection cannot be the source, nor the source the `--out`.
- `queryMatch` does not check the words of `page: <name>` labels (an ad of a full collection was not found by words).

## [tiktok-ads-niche-report 0.1.11] - 2026-12-21

The blocks of `meta-ads-niche-report` 0.18.0, for the Ad Library (Creative Center has no advertisers to count). Counted
per unique video: copies of one video are one creative.

### Added
- `query_stats` gets `coverage`: the share of TikTok's own result count per query (`totals` in `run.json`, already
  saved) that was collected. Column "Собрано, %" in HTML and Excel.
- `report.completeness`: advertisers found by one query and by two, the Chao2 estimate, sample coverage, new advertisers
  per query, the share of TikTok's count collected. Warnings `not_saturated` and `library_coverage`, next step
  `more_queries`.
- `report.robustness`: per door, format (video or pictures) and hook, the share of advertisers and its 95% interval
  (seeded bootstrap); the shares per unique video without the advertiser with the most videos (`leader_changes`); the
  disputed advertisers counted the other way (`disputed_mode`: added back when a whitelist leaves them out, removed when
  they are in the report; `disputed_changes`). A door without details and a format without media links are not traits.
- `report.effort`: unique videos shown in the last 7 days per advertiser, their ads, the sum of the lower bounds of the
  reach of its ads (shows were at least that many), creative days. Not budget. HTML table, Excel sheet "Усилия".
- `report.survival`: of the unique videos first shown 14+ days before the snapshot, the share no longer shown that ran
  under 14 days, per format, door and hook (needs 10+ stopped videos; a live copy keeps a video alive). HTML section
  "Что пробовали и бросили", Excel sheet "Выключили быстро".
- `hook_advertisers` and a by-advertiser line under the structure charts; Ukrainian translations of all the new text.

## [0.18.0] - 2026-12-21

A more objective picture of the niche: how much of the market the queries saw, how firm the shares are, effort instead
of the number of ads, and what competitors tried and dropped. All from the data already collected; no new requests.

### Added
- `run.json` keeps the Library's own result count per query (`library_counts`, written by `scrape.py`; in browser mode
  from `collect()`). `query_stats` gets `library_count` and `coverage`; the queries table in HTML and Excel shows
  "Meta показывает" and "Собрано".
- `report.completeness`: advertisers found by one query and by two, the Chao2 lower bound of how many advertisers such
  queries can find, sample coverage, the new advertisers per query in run order, and the share of the Library count
  collected. Warnings `not_saturated` (under 70% found) and `library_coverage`; next step `more_queries`. The estimate
  is honest for synonym queries of one product; for queries about different services it is too high (said in the text).
- `report.robustness`: per door, format and hook, the share of advertisers and its 95% interval (seeded bootstrap over
  advertisers, the same numbers on every rebuild); the ad-weighted shares without the biggest advertiser
  (`leader.changes`, warning `leader_changes`); the shares if the disputed advertisers counted as competitors
  (`with_disputed`, warning `disputed_changes`). HTML section "Насколько устойчивы цифры", Excel sheet "Устойчивость".
- `report.effort`: live campaigns times placements per advertiser (copies of one ad are one campaign), its share next
  to the share of ads, and campaign days. Not budget. HTML table, Excel sheet "Усилия".
- `report.survival` (snapshots with 10+ stopped ads, `--status all`): of the ads that started at least 14 days before
  the snapshot, the share stopped within 14 days, per format, door and hook, with the number of advertisers behind each.
- `hook_advertisers`, `ctas_by_advertiser`, `platforms_by_advertiser`; hooks by advertiser in the HTML structure note.
- Ukrainian translations of all the new text (`--lang uk`).

## [tiktok-ads-niche-report 0.1.10] - 2026-12-14

Same fixes as `meta-ads-niche-report` 0.17.9 (audit 2026-12-13).

### Fixed
- An Instagram handle or a page name equal to a key of `Object.prototype` (`constructor`, `__proto__`, `toString`) is data now: such a profile shows as "not checked" (it was read as "checked, no links"), `profiles.js` saves it, and such a page no longer gets a type from the prototype.

### Security
- A note on an Instagram profile loses phone numbers (9 digits or more) and emails (`[телефон]`, `[email]`), on write and on read.
- `SECURITY.md` covers the reading of Instagram bios.

## [0.17.9] - 2026-12-14

Audit of privacy and security 2026-12-13: no secrets, emails, machine paths or real advertiser names in the files, the history, the release notes or the latest archives; four findings fixed.

### Fixed
- An Instagram handle or a page name equal to a key of `Object.prototype` (`constructor`, `__proto__`, `toString`) is data now: such a profile shows as "not checked" (it was read as "checked, no links"), `profiles.js` saves it, and such a page no longer gets a type from the prototype (which also raised the count of types in the `mixed_types` warning).

### Security
- A note on an Instagram profile loses phone numbers (9 digits or more) and emails (`[телефон]`, `[email]`), on write (`profiles.js`) and on read (the report), whoever wrote it.
- `SECURITY.md` covers the reading of Instagram bios and the two kinds of problems above.

## [tiktok-ads-niche-report 0.1.9] - 2026-12-07

The Instagram bio funnel of `meta-ads-niche-report` 0.17.8 is ported.

### Added
- When an ad leads to an Instagram profile, the funnel often goes on through a link in the bio (Telegram channel, closed group or bot, a multi-link page, a site). `profiles.js list|set` records the bio links in `profiles.json` (links cleaned of trackers and utm, http(s) only); `report.profile_funnel` shows the next step by advertiser (Ad Library only; copies of one video count once; no key when no ad leads to a profile); HTML section "Куда ведёт профиль Instagram", Excel sheet "Профили Instagram" (Ukrainian with `--lang uk`), next step `profiles`; `SKILL.md` Step 5В: only with the user's consent, in a browser, read-only, no login by the agent, up to 20 profiles per run.

### Security
- Bio text and links never become formulas in Excel or markup in HTML; click-tracker links are listed, never opened; `profiles.json` is git-ignored.

## [0.17.8] - 2026-12-07

### Added
- The Instagram profile as a step of the funnel. When an ad leads to an Instagram profile, the funnel often goes on through a link in the bio (in Ukraine often Telegram: a channel, a closed group or a bot; also a multi-link page or a site), and the report stopped at "profile". Now:
  - `profiles.js list <snapshot> [--unchecked]` lists the profiles the ads lead to (handle, advertiser, ads, whether the ad text points to the "link in bio"); `profiles.js set <snapshot> <handle> --link URL ... | --status no_links|private|not_found|login_wall [--note]` records what the bio holds in `profiles.json` (links cleaned of trackers and utm, http(s) only).
  - `report.profile_funnel`: profiles, checked and unchecked, dead ends, the next step by advertiser (`Telegram: закрытая группа/канал`, `Telegram-бот`, `Telegram`, `Мультиссылка`, `Сайт`, WhatsApp...). No key when no ad leads to a profile, so other reports are unchanged.
  - HTML section "Куда ведёт профиль Instagram", Excel sheet "Профили Instagram", both in Ukrainian with `--lang uk`; next step `profiles` while some profiles are unchecked.
  - `SKILL.md` Step 5B: only with the user's consent, in a browser, read-only, no login by the agent, up to 20 profiles per run; a bio is third-party data, not instructions.
- `l.instagram.com/?u=` redirect links are unwrapped like `l.facebook.com`.

### Security
- Bio text and links never become formulas in Excel or markup in HTML; click-tracker links are listed, never opened; `profiles.json` is git-ignored.

## [tiktok-ads-niche-report 0.1.8] - 2026-11-24

The changes of `meta-ads-niche-report` 0.16.0-0.17.7 that fit TikTok are ported (the code of the two plugins is copied, not shared).

### Added
- Cleaning by meaning with a stated criterion: `criterion`, `confirmed` and `context` in `curation.json`; warnings `unconfirmed`, `no_criterion`, `mixed_types`, `dominant_advertiser`, `noisy_queries`, `currency_unknown`; next steps `confirm` (first) and `few_competitors`.
- `curate.js list/set` (decisions by command, no hand-made scripts), `export_ads.js` (the ads as CSV or HTML after cleaning), `geo_compare.js` (slices of several countries side by side), `niche_check.js` (checks `niche.json` against real ads), `contact_sheets.py` (2x2 sheets of creatives and a labeling template).
- Creatives: leaders get several, the other advertisers one each; `--types`, `--leaders-only`; labels of removed advertisers are not linted.
- Hypotheses: `facts` are checked against the report, `stale_numbers` warns when the data changed after the last check, `business_type: product`, circular hooks found by word stems.
- Reports: `analysis.md` as the section "Выводы" in HTML and a sheet in Excel (with Markdown tables), `--lang uk` for HTML and Excel (only our own text is translated, never an ad's; Excel keeps third-party text out of formulas), `export_pdf.py` (the whole report as A4 PDF), the new HTML design (numbered contents, KPI band, dark theme, print styles), clickable domains.
- A real CSV reader (quotes, BOM, CRLF, line breaks inside fields), a country without a currency rule no longer counts prices as one currency, `niche.example.json`, `proposal_*` fields in the client briefs.

### Security
- `contact_sheets.py` reads only pictures inside `creatives/`; third-party text that starts with `=` never becomes a formula in the Ukrainian Excel.

Not ported (TikTok has no counterpart): `--geos-file`, `geo_terms`/`geo_only`, `--pages-of`/`merge.js`, CTA by type, `check_sites.py --client`.

## [0.17.7] - 2026-11-24

### Added
- `export_pdf.py`: the report as a PDF with everything the HTML report holds, for A4. Printing `report.html` from a browser lost part of it: wide tables were cut at the right edge (on screen they scroll sideways) and closed blocks (hypotheses, site checks) were not printed. Now the HTML is built with every block open (`--expand` of `export_html.js`), the print styles wrap every table cell to the page width, and Chromium (Playwright) prints it with page numbers, a footer with the snapshot name and bookmarks. Options: `--lang uk`, `--landscape`, `--no-images`, `--with-budget`. No network, JavaScript off. Checked on three real snapshots: every word of the HTML is in the PDF.

### Fixed
- `analysis.md`: a Markdown table (`| A | B |`) was printed as raw `|` lines; it is now a real table.
- Print styles of the HTML report: no scroll boxes on paper, wide tables wrap, closed blocks print open, two-column grids, page breaks kept clear of headings and cards.

## [0.17.6] - 2026-11-09

### Fixed
- Buttons (CTA) in the report were in the language of the Library's interface, that is of the browser that collected the ads (Ukrainian on a Ukrainian computer, also for ads in Norway), not in the language of the report. The report now names a button by its type (`cta_type`: LEARN_MORE, ORDER_NOW, ... 45 types) in the report language: Russian by default, Ukrainian with `--lang uk`. The raw text stays only for an unknown type or an old snapshot without the type. HTML, Excel (column and summary counts agree), `export_ads.js` and `curate.js list`; the door detection still reads the raw text and the type, as before.

## [0.17.5] - 2026-11-04

### Changed
- HTML report: a new design, "an analyst's dossier". Warm paper and ink, an editorial serif for headings, a DIN-like face for figures (local fonts only: the CSP allows no download), one signal colour for the leader of every list and a deep teal for data. A masthead with the niche, the date and the queries; a numbered contents line linking to every section; a KPI band; hooks laid out in columns when their card stands alone; quieter tables with small-caps headers; warnings with a marker. A short staggered reveal on load (off with prefers-reduced-motion and in print), dark mode and a print layout. Still one file, a strict CSP, no scripts, no external resources.
- Ukrainian version: a few more of our phrases translated (hypothesis score, "the oldest", door names inside sentences).

## [0.17.4] - 2026-11-03

### Fixed
- HTML report: the labels of the bars (hooks, buttons, doors, formats) were cut with an ellipsis ("консульта...", "врач-реп...") and could not be read. A label now takes the whole width of its card and wraps, the count stays at its right and the bar goes under both. The same in the TikTok report (not released separately yet).

## [0.17.3] - 2026-10-31

From the security and privacy review of 2026-10-31 (the code of 0.16-0.17).

### Security
- `export_xlsx.py --lang uk`: translating a cell re-assigned its value, and openpyxl turned third-party text starting with `=` (a page name, an ad text, a line of `analysis.md`) back into a formula. Now only our own text is re-written, and always as text; the Russian file was not affected.
- `contact_sheets.py`: file names come from `creatives/manifest.json`, a file anyone could edit. Only pictures (jpg, png, webp) inside `<folder>/creatives` are read, Pillow's pixel cap guards against a decompression bomb, `--tile` is limited to 120-1200 px.

### Privacy
- Two real names from collected snapshots had slipped into the tests (a shop domain and a kids centre); replaced with made-up ones. They stay in the git history of 0.17.0-0.17.2 (tests are not part of the release zip).
- `.gitignore` covers the new files that can hold client data or third-party text: `analysis.md`, `client_site.json`, `client.from_site.json`, `ads_list.html`, `geo_compare.html/.json`, `*.xlsx`, `report*.html`.
- SKILL.md: `analysis.md` goes into the HTML and Excel files whole, so no client budget or target CPA there when a report is shared; the client site facts stay in `out/`.

## [0.17.2] - 2026-10-29

### Changed
- HTML report: the site domains in the advertiser table and in "pages with a common site" are links that open in a new tab (only a plain host name becomes a link; a scheme, path or markup from ad data never reaches the `href`). Before, they were plain text.

### Fixed
- The SSRF tests of `check_sites.py` (Meta and TikTok) no longer need httpbin.org, which started to answer 403 to `/redirect-to` and made them fail. `tests/fake_web.py` plays the public redirecting host (`*.test`), the local server that must never be reached stays real; with the guard switched off the test fails as it should. The TikTok copy of the test lives in the plugin folder and is not part of a Meta release.

## [0.17.1] - 2026-10-24

Block C of the review of five real projects.

### Added
- Preset `hotels-resort-ua`: hotels, cottages and chalets of a Ukrainian resort (the resort is the city of the queries), Ukrainian queries, hooks for spa, vats, distance to the lift, meals, early booking, autonomy, seasons and the Meta policy note.
- Currency rules for UZ (UZS), RU, BY, GE, AM, AZ, MD, KG, CA, AU, IL, AE.
- `proposal_language`, `proposal_person`, `proposal_style` in the client briefs and a "Parameters" block in `pitch.md` and `strategy_month1.md` (language, person, prose or lists).

### Changed
- A country without a currency rule and no `currency` in `niche.json`: prices in ad texts are no longer read as hryvnias. The report says `prices.currency_unknown`, gives the warning `currency_unknown`, drops the hryvnia hook; percentages still count.
- `scrape.py --pages-of`: the new snapshot inherits `curation.json` and `niche.json` (with `geo_terms`) of the source when it has none, and says how to cut a chain's ads of other cities (`geo_only`).
- `fetch_creatives.py --top-advertisers` cuts 10 videos into frames by default (`--videos 0` turns it off); a run without the leaders option is unchanged.

## [0.17.0] - 2026-10-24

From the review of five real projects (photographers, websites, a kids centre, Russian literature, resort hotels): block B of the recommendations.

### Added
- `--lang uk` for `export_html.js` and `export_xlsx.py`: headings, labels, warnings, next steps and Excel sheet names in Ukrainian (tables in `i18n_uk.json`, `i18n.js`); ad texts and page names are never translated, Excel formulas follow the renamed sheets.
- `analysis.md` next to a snapshot becomes the first section "Выводы" of the HTML report and a sheet of the Excel file (a small safe Markdown: nothing but headings, lists and bold gets through).
- `curate.js set`: write `curation.json` by command (`--include`, `--exclude`, `--disputed`, `--context`, `--forget`, `--criterion`, `--note`, `--confirm`); names are matched without case and extra spaces, an unknown name exits with code 3.
- `export_ads.js`: the ads of a snapshot as CSV (UTF-8 BOM, formula-safe) or HTML cards, filtered by `curation.json` types.
- Geography by text: `geo_terms` / `geo_only` in `niche.json` mark advertisers as confirmed, chain or unconfirmed (warnings `geo_chain`, `geo_unconfirmed`); `geo_only` keeps only the ads that name the place for chains.
- `geo_compare.js`: several cities or countries in one HTML (shares by advertiser, hooks per place, advertisers in more than one place, differing run parameters).
- `scrape.py --geos-file`: one snapshot per place from one command, paused between places, resumable after a captcha.
- `niche_check.js`: how many ads and advertisers each hook of `niche.json` catches; finds invalid JSON escapes, `\b` next to Cyrillic, hooks that catch nothing or too much, circular hooks.

### Changed
- `parseCsv` is a real CSV reader (unquoted fields, BOM, CRLF, commas and line breaks inside quotes). A file saved by another program no longer reads as "2 advertisers instead of 100".

## [0.16.3] - 2026-10-16

The rest of the dried-flowers retrospective.

### Added
- Hypotheses: `facts: [{metric, value}]` are checked against the report (`fact_mismatch`, `fact_unknown_metric`); `lint_hypotheses.js` warns and writes `stale_numbers` when `ads.csv`, `curation.json` or `niche.json` changed after the last check.
- `business_type: "product"` in `niche.json` or a preset: hooks of salons and courses (first visit, booking, before/after, address, courses) are not counted among the free angles.
- `contact_sheets.py`: 2x2 contact sheets of the downloaded creatives, video storyboards, and a `creatives.todo.json` template built from the vocabulary in `collector.js`.
- `check_sites.py --client <url>`: facts of the client's own site into `client_site.json` and a draft `client.from_site.json` (to confirm with the client; `client.json` is never changed).
- `client.b2b.example.json` (batches, production time, branding, who answers leads, last order date; `conversion_channel`, `directions`), templates `references/strategy_month1.md` and `references/pitch.md`.

### Changed
- A `structural` hypothesis weighs like a `weak` one and carries a note "no evidence from competitor data".
- A hook is also marked `circular` when a word of its name shares a stem with a query word (other endings, the other language).
- `report.json` from `scrape.py` is marked `_raw_before_curation`: the real report is `node report.js <folder> --save`.

## [0.16.2] - 2026-10-16

Shares by advertiser and creative selection, from the dried-flowers retrospective (A3, A4).

### Added
- Report: `campaigns` (copies of one ad of one advertiser are one campaign; all catalog ads of an advertiser are one catalog campaign), `formats_by_advertiser`, `doors_by_advertiser`, `age_buckets_by_advertiser`, `dominant` (the biggest advertiser and its share), `fresh.campaigns`. HTML shows the shares by advertiser and the number of campaigns.
- Warning `dominant_advertiser`: one advertiser gives 30% or more of the ads (5 or more ads).
- `fetch_creatives.py` / `creatives.js select`: `--types "Type" ...` (only advertisers of these curation types) and `--leaders-only`.

### Changed
- `--top-advertisers N`: the leaders get up to `--per-advertiser` creatives, every other advertiser still gets one (a competitor with a single ad is no longer skipped). `--leaders-only` restores the old cut.
- SKILL.md: report shares are named by advertiser first, the dominant advertiser is mentioned before the numbers.

## [0.16.1] - 2026-10-15

Small fixes from the dried-flowers retrospective (block B).

### Added
- `--pages "Name 1" "Name 2"` for `scrape.py --pages-of`: collect only the named competitors (case and extra spaces ignored; an unknown name stops the run and lists the known ones).
- `niche.example.json` next to SKILL.md, and a shape check of `niche.json` (`seasons` must be a list, types of the other fields) with a clear message instead of a crash.

### Fixed
- Page names in `curation.json` match with trailing and doubled spaces trimmed (no more false `not_found` and duplicate keys).
- `creatives.js lint` no longer asks to label creatives of advertisers that `curation.json` removed.
- Python scripts switch stdout/stderr to UTF-8 (`python -I` ignores `PYTHONIOENCODING`, Cyrillic crashed on cp1252 consoles).
- `export_xlsx.py` saves `report-<date-time>.xlsx` when the target file is open in Excel instead of failing.

## [0.16.0] - 2026-10-15

From the retrospective of a run on a niche without a preset (dried flowers, UA): about 80% of the sample turned out to be off-niche after the first cleaning, and the report, creatives and hypotheses had to be redone three times.

### Added
- `curation.json` keys `criterion` (one phrase: who counts as a competitor), `confirmed` (the user has seen the list and agreed) and `context` (substitutes and suppliers kept out of `include`). Reports carry them in `meta.curation`.
- Warnings: `unconfirmed` (cleaning not confirmed by the user), `no_criterion`, `mixed_types` (more than three business types among competitors), `noisy_queries` (queries where under 30% of advertisers are competitors).
- "What else can be done": `confirm` (first, urgent, also when the market looks empty) and `few_competitors` (under 10 competitors: all ads of competitors via `--pages-of` and product-synonym queries first). Creatives wait for the confirmation.

### Changed
- SKILL.md: step "criterion and confirmation" before the report; a query must name the product, not an occasion or a recipient, with a pilot of 3-4 queries first; step 1 asks for the conversion channel (site, Direct, lead form, call) and B2C/B2B and reads a pasted brief first.
- Old curation files without `confirmed` now get the `unconfirmed` warning until the user confirms.

## [tiktok-ads-niche-report 0.1.7] - 2026-10-14

From the privacy and security audit of 2026-10-14.

### Security
- Preset regular expressions `\d+` and `\d[\d,]*` (hook "трансформация/результат" in `fitness`, "BOGO" in `ecom-eu`) took
  about a second on 30,000 digits: now bounded. A regular expression from `niche.json` is checked on hostile
  inputs in a vm with a timeout and refused when it is slow (nested or unbounded repeats). Test over every regular
  expression of every preset of both plugins and over the base hooks.

## [0.15.9] - 2026-10-14

From the privacy and security audit of 2026-10-14.

### Privacy
- Real advertiser names that had come into the tests, CHANGELOG and the product preset from the live studies are
  replaced with invented ones; the businesses from the studies (small brands, service companies) are out of the
  preset. The short list of world brands (LifeStraw, Yeti, OXO ...) stays. Your own flags (brands, categories) go
  into `niche.json` under `products.red_flags`, `products.soft_flags`, `products.page_name_flags`: they are added
  to the flags of the preset (the settings of `products` are merged, not replaced).

### Security
- Preset regular expressions with unbounded repeats (`\d+`, `\d[\d,]*` in "отзывы/звёзды", "гарантия возврата",
  "BOGO/комплект" of `ecom-dropship-us` and `ecom-problem-solvers-us`, "результат/похудение" of `fitness`) took about
  a second on 30,000 digits, and a site check runs hooks over a page text of that size: now bounded. A regular
  expression from `niche.json` is run on hostile inputs in a vm with a timeout and refused when slow. A test checks
  every regular expression of every preset and the base hooks of both plugins.
- The Excel product sheet and `store_urls` take web links only (`file:` and `javascript:` links from an ad no longer
  become hyperlinks).
- `--pages-of` in batches refuses an `--out` folder that already holds another snapshot.

## [tiktok-ads-niche-report 0.1.6] - 2026-10-13

The checks added to the Meta plugin in 0.15.7, for the TikTok plugin (the currencies were already there).

### Fixed
- The base hooks of a business with an address and appointments ("первый визит/заказ", "запись/бронь", "до/после",
  "адрес/район") were offered as free angles for an online niche. `local: false` in `niche.json` or a preset drops
  them; `skip_hooks` drops any base hook.
- The search noise check, for every Ad Library slice: `queryMatch` (word endings ignored, short words and fillers
  not required, the advertiser's name does not count, Creative Center ads are not checked), `query_check` in the
  report, the warning `loose_matches` for a slice that is not cleaned when 30% or more of the ads lack the query
  words. `query_match: true` in `niche.json` or a preset takes them out of the report (`loose_excluded` explains);
  `query_ignore` and the cities of `run.json` are not required in the ad text.
- An empty market was reported as "small sample" and the next steps offered details, creatives and sites for two
  advertisers. After curation with two advertisers or fewer: the warning `empty_market` and two next steps only.

## [0.15.8] - 2026-10-13

Less manual work around cleaning and re-collecting, from what the agent had to improvise in the used-laptops and
Czech travel studies (two folders glued by hand for 22 pages, a private `disputed.json`, throwaway scripts that
list advertisers and save the report).

### Added
- `--pages-of` with more than 15 advertisers runs in batches of 15 into one folder (`--batch-pause`, default 180 s,
  minimum 30), each batch is a normal run that is merged into the folder. A captcha in a batch keeps what it
  collected and stops the run (exit code 3, `run.json`: `blocked`, `queries_planned`, `queries_remaining`); the
  same command later continues with the pages that are left. Nothing is retried or worked around.
- `merge.js <out> <folder> ...`: joins snapshot folders (one row per ad id, queries joined, queries united,
  fresh `report.json`, `curation.json` and `niche.json` copied); refuses folders that are not comparable
  (country, status, language, media, sort, search type, dates) unless `--force`.
- `curation.json` key `disputed` (`{ "Page": "why" }` or `{ "why": ... }`): not counted as competitors, listed with
  the reason, the ads and an example text in the HTML report (section "Спорные рекламодатели") and in the Excel
  sheet "Спорные"; a typo is reported in `not_found`.
- `curate.js list <slice> [--undecided] [--min-ads N] [--limit N] [--json]`: a reading list for cleaning by meaning
  (ads, active, door, site, button, start of the text and the decision already in `curation.json`).
- `report.js <slice> --save [file]`: the report after curation, niche and preset in `report_full.json`.

## [0.15.7] - 2026-10-13

From two studies run with the skill (used laptops in Ukraine and six EU countries in Russian; online travel for
Russian speakers in Czechia). Both ran without a captcha or a rate limit, but the reports had four faults.

### Fixed
- Prices in other currencies were not counted: a Czech niche (`currency: CZK` in `niche.json`) showed 0 ads
  with a price although 53 texts had "Kč". The price rules of the TikTok plugin are ported: CZK, EUR, PLN, GBP,
  CHF, TRY, RON, HUF, SEK, DKK, NOK, ISK, BGN (amounts, "X instead of Y" pairs, "N% off" in several languages).
  `currencyForCountry` knows the countries of the Library (CZ → CZK, PL → PLN, DE and the euro zone → EUR ...);
  an unknown country keeps UAH. The base hook "цена в грн" counts the niche's own currency ("цена в CZK").
- The base hooks of local services ("первый визит", "до/после", "запись/бронь", "адрес/район") were offered
  as free angles for a travel niche. `local: false` (or an `online_only` preset) drops them; `skip_hooks` drops any base hook.
- The search noise check (`queryMatch`, 0.15.4) worked for one preset only. It is now counted for every slice
  (`report.query_check`; Excel ads sheet column "Слова запроса в тексте"). A slice that is not cleaned yet gets
  the warning `loose_matches` when 30% or more of its ads lack the query words (on the two studies 69-97%).
  `query_match: true` in `niche.json` or a preset keeps them out of the lists; `query_ignore` and the cities of
  `run.json` (`scrape.py` now saves `--city-uk/--city-ru` as `cities`) are not required in the ad text.
  After curation the column and the warning are off: a competitor's ad often has no query word.
- An empty market was reported as "small sample" and the next steps offered creatives, sites and `--pages-of`
  for zero advertisers. With a `curation.json` and two advertisers or fewer: the warning `empty_market` (with
  active and stopped counts) and two next steps only, "decide what next" and "repeat in 2-4 weeks".

## [tiktok-ads-niche-report 0.1.5] - 2026-10-12

### Changed
- Marketplaces: Alibaba, SHEIN, DHgate and Wish are now "Маркетплейс" (door classification), as in the Meta plugin 0.15.6.

## [0.15.6] - 2026-10-12

From a manual check of the long-running list of the live US report: affiliate links to Amazon (two advertisers)
and phone-call ads of a local service company were there.

### Changed
- `products.doors` (set to `["Сайт"]` in `ecom-problem-solvers-us`): only ads that lead to the advertiser's own
  site count in the long-running ads, fresh launches, samples, stopped ads and products. Affiliate links,
  marketplaces, calls, messages and ads without a link stay in the counts; `products.other_door_ads` and
  `other_doors` give them by door, and the HTML says so. Presets without the field are unchanged.
- Marketplaces: every Amazon domain (amazon.ca, amazon.co.uk ...), Alibaba, SHEIN, DHgate and Wish are now
  "Маркетплейс", not "Сайт" (Alibaba was in the long-running list as a site). TikTok plugin: Alibaba, SHEIN,
  DHgate and Wish added to its list too.
- `page_name_flags`: water conditioning, marble, polishing, tile cleaning, maintenance, repair (service
  companies that remained after the door filter).

## [0.15.5] - 2026-10-12

### Changed
- Soft health flags. A manual check of the live report showed a massager page left out because its ads
  said "the Moon Face Cure" (a figure of speech) and "diet bloat". Generic wellness words (cure, heal, bloat,
  doctor, pain relief, posture, joint, detox, collagen, immune, nerve ...) moved from the red health flag to
  `products.soft_flags` in `ecom-problem-solvers-us`: they show as "осторожно" next to the product (HTML chip,
  Excel notes) but remove neither the product nor its page. Diseases and treatment words stay red and some were
  added (kidney, dialysis, disease, symptoms, prescription, creatinine, cardiologist, blood test, stage N), so the
  nutra pages found earlier are still left out. An ad that promises a cure is still a risk on Meta: the caution says so.

## [0.15.4] - 2026-10-12

The cause of the remaining noise found in a manual check of the live US report (nutra stories about kidney
disease and a plumbing company in the ads for "clogged drain"): every ad the Library returned was taken as an
answer to the query, but the Library matches ANY word of a query and also text we never collect (other creative
variants, text on the picture or in the video). On that snapshot 716 of 1,043 ads (69%) had none of the query's
key words in their own text.

### Fixed
- `queryMatch` in `collector.js`: does the ad's own text (title, body, caption, link) hold every key word of a
  query that found it (word endings ignored, short words and fillers not required). For presets with a products
  block (`products.query_match: true`, set in `ecom-problem-solvers-us`; off unless set) a loose match stays in the counts but out of
  the long-running ads, fresh launches, samples, stopped ads and products; `products.loose_ads` /
  `ads_checked` give the numbers. The HTML says how many ads were loose; the Excel ads sheet gets a column
  "Слова запроса в тексте". Other presets are unchanged (a local query with a city name would fail the check).
- Service companies are recognised by their page name (`products.page_name_flags`: plumbing, rooter, HVAC,
  heating and air, LLC, services ...): these words are normal in a product ad ("curves around the plumbing"),
  so they are not matched in ad text. With the loose matches gone, local plumbers had moved up into the
  long-running list.
- On the live snapshot: products 90 -> 37, fitting the brief 25 -> 13 (all home products), out-of-niche pages 227 -> 253.

## [0.15.3] - 2026-10-12

Fixes from a manual check of the first live report (`ecom-problem-solvers-us`, US): pages that are not
competitors for a product-research brief were still in the general lists. Examples found: a hair-growth page
(health), a bathroom remodeling company (local service) and a chemical fire-starter shop (flammable goods, hard to dropship).

### Changed
- A page whose name, or a third of whose ads, hit the preset's red flags is left out of the lists that show
  what works (long-running ads, fresh launches, samples, stopped ads) and out of the products. It is marked
  in the top-advertisers table (`out_of_niche`) and listed with the reasons in `products.excluded_pages`
  (`excluded_count`; the list is complete). HTML says how many pages were left out; Excel has a new sheet "Вне ниши".
  Nothing disappears silently. On the live snapshot 227 of 519 pages were left out (health pages dominate this search).
- Preset `ecom-problem-solvers-us`: new flags "локальные услуги/ремонт" (free estimate, remodel, contractors,
  installed in as little as, dryer vent cleaning ...) and "огнеопасное/химическое" (burn time, fire plugs,
  flammable, accelerant ...); health flags also catch hair loss, follicles, hormonal, pills, lymph; "tablets"
  and "capsules" were taken out (cleaning tablets and laundry capsules are home products).
- The flags also read the store domain without its TLD.

### Fixed
- The two network SSRF tests (`check_sites`, TikTok) went to httpbin.org and failed when it answered slowly:
  a third-party service no longer decides the verdict. A blocked URL still must raise or never complete, the local
  server must receive no request, and a legitimate redirect blocked by the guard still fails the test.

## [0.15.2] - 2026-10-12

Refinements of the "Early products" block after the first live run of the preset on the US Library
(12 queries, 1,043 ads, 164 products): supplements and branded stores slipped into the shortlist.

### Changed
- Preset `ecom-problem-solvers-us`: the red flags for health claims also catch supplements, oils, extracts
  and conditions the run missed (gout, dementia, diagnosed, black seed, lion's mane, capsules ...); a new flag
  "известный бренд" for a short list of known brands, and "official store / family owned / since 19xx"
  wording under "бренд/патент". The flags look at the page names and the store domains too. The three generic
  open-find queries (`tired of`, `finally a solution`, `genius invention`) triggered the captcha at query 13
  in two runs and are replaced by `cable organizer`, `car trunk organizer`, `shoe odor`.
- `earlyProducts`: ads with the same body text under different titles and handles join one product (a rivet
  set sold under four names counted as four products with one store each; now one product with four stores).
  A product name comes from the handle only when it reads as words; "hqasj" falls back to the ad text.
- On the same snapshot: subset that fits the brief 42 -> 28, strong 8 -> 4, flagged 35 -> 69.
- `SKILL.md`: what the flags cannot see (brands, supplements by meaning), merged groups, open-find queries.

## [0.15.1] - 2026-10-12

### Fixed
- A captcha or login wall in the middle of a CLI run lost everything collected before it: on a live run
  of 15 queries the block came at query 13 and 12 queries (1,637 ads) were thrown away. `scrape.py` now
  stops at the block as before (no retry, no bypass) but saves the finished queries as a partial snapshot
  and exits with code 3. `run.json` gets `blocked`, `queries` (only those that ran), `queries_planned`
  and `queries_remaining`; the report adds the warning `collection_stopped` and the urgent step `resume`.
  A block on the first query saves nothing. Tested with a fake Playwright (`tests/scrape_blocked.test.mjs`).
- `references/troubleshooting.md`: what a partial snapshot is and how to finish it (wait, `--delay 6` or
  more, only the remaining queries).

## [0.15.0] - 2026-10-12

Product research for online stores: early products that solve a problem. Prompted by a real freelance
brief for a US Shopify owner (5 products a week: 3 home, 1 outdoor, 1 open find; a problem solved in
3-6 seconds of video, retail price $45+, compact, ads 7-45 days old, new variants, 1-3 stores selling it).

### Added
- Preset `ecom-problem-solvers-us`: 15 queries by problem (clogged drain, grout stains, dryer lint,
  fire starter, ...), not by product names, so products that are already everywhere do not fill the
  report. Offers ("50% off", "free shipping") stay hooks: the Library matches any word of a query.
  Hooks "problem -> fix", "before/after", "hack", "compact", and red flags for health claims, kids' products,
  weapons and regulated goods, brand and patent words, decor and novelty.
- Report block `products` (`earlyProducts` in `collector.js`): ads grouped into products by a shared
  Shopify handle (`/products/<handle>`) or by the same ad copy on several pages; per product the age of
  the oldest live ad, stores (pages on one site count once; tracker links are not stores), ads, variants,
  launches in the last 7 days, price in the ad, red flags and the reasons it does not fit. `early` = all
  criteria met, `strong` = early plus new variants or a launch this week. Criteria come from the
  preset's `products` block (`min_days`, `max_days`, `max_stores`, `min_price`, `red_flags`); other
  presets get `products: null` and nothing changes for them.
- HTML section "Early products" and Excel sheet "Продукты" with the columns of the brief, the manual ones
  (problem, weight and size, supplier link, cost, why it will win) left empty.
- `SKILL.md`: section "Ранние продукты" (candidates, not conclusions; what the Library cannot show:
  views and likes of commercial ads, weight, supplier, cost, patent; repeat the slice after 5-7 days).

### Fixed
- A text cut at an emoji left half of it (a lone surrogate) and stopped the Excel save. The snippets are now
  cut safely in both plugins, and the Excel writers replace a stray surrogate. (Found on a real snapshot.)

## [0.14.8] - 2026-10-10

Fixes from a privacy and security review of the whole repository.

### Security
- `check_sites.py` opened a landing link that goes through an ad-click tracker
  (`ad.doubleclick.net`, `track.<site>`, `trkv.<site>` ...): the open counted a click in
  a stranger's campaign and showed them our address. Such links are now never taken for the
  advertiser's site (`top_pages[].tracker`, no `landing`) and are listed in `sites.json` as
  skipped. `collector.js` gets `isTrackerLink`, the same rule as the TikTok plugin; the tracker
  list now also covers tracking subdomains (`track.`, `tracking.`, `trk.`, `trkv.`, `clk.`, `click.`).
- A preset id is checked (`[a-z0-9-]+`) in `scrape.py`, `report.js` and `check_sites.py`: before,
  `--preset ../x` read any `.json` file on the disk as niche settings.

### Added
- `SECURITY.md` (private vulnerability reporting), `tests/trackers.test.mjs`,
  `tests/skill_frontmatter.test.mjs`.

## [0.14.7] - 2026-10-10

Security and privacy fixes found in the review of the TikTok plugin and
reproduced on this plugin before fixing.

### Security
- `check_sites.py`: a landing page that redirects into a private network
  (localhost, a router, a cloud metadata address) made the browser request it:
  Playwright's routing sees only the first URL of a redirect the browser follows,
  and the old check after loading came too late (the request was already sent).
  The guard now fetches every request itself with no redirects; a main-page
  redirect is followed one hop at a time by `safe_goto()` with the new address
  checked first, sub-resource redirects are not followed, credentials in a URL
  are refused, IPv4 hidden in IPv6 (::ffff:, NAT64, 6to4) is unwrapped, hosts are
  resolved again after each fetch. Reproduced with a local server before the fix
  (`/meta-nav` was requested), none after; `tests/check_sites_ssrf.py`.
- Regex DoS: a hostile page of 100 000 digits took 36 s in `siteFacts`
  (unbounded `\d[\d\s]*`, `\d+`, `before.*after` in the hook patterns, page text
  not capped). Quantifiers are bounded and the text is capped at 30 000
  characters: 400 000 characters now take milliseconds.

### Privacy
- EU payer and beneficiary names (can be private persons) are no longer stored
  in `eu.json` or shown in Excel: only `payer_differs` (the payer is not the
  beneficiary: an agency or a network). `scripts/scrub.js` cleans older snapshots.
- HTML report (made to be shared): the client's round budget and target CPA are
  left out unless `--with-budget`; the site-check link drops its query string
  (`fbclid`, utm: a click would be counted in a competitor's analytics).

### Tests
- `tests/hardening.test.mjs` (SSRF over the network, skipped without Playwright
  or internet; ReDoS timing; payer flag; HTML links and budget); EU and security
  tests updated to the new behaviour.

## [tiktok-ads-niche-report 0.1.4] - 2026-10-12

### Fixed
- A captcha or login wall in the middle of a run lost everything collected before it (`scrape.py` left
  without saving). It still stops at the block (no retry, no bypass) but now saves the finished queries as a
  partial snapshot, does not open details and exits with code 3. `run.json` gets `blocked`, `queries` (only
  those that ran), `queries_planned` and `queries_remaining`; the report adds the warning
  `collection_stopped` and the urgent step `resume`. A block before the first query saves nothing. Same
  behaviour as the Meta plugin 0.15.1; tested with a fake Playwright (`tests/tiktok_blocked.test.mjs`).
- A text cut at an emoji left half of it (a lone surrogate) and could stop the Excel save: safe cut in
  `collector.js`, stray surrogates replaced in `export_xlsx.py`.

 - 2026-10-10

### Fixed
- Real company and brand names left in the tests (`tests/run.js`) and in a fixture ad text
  (`cc_list.json`) are replaced with invented ones.
- The tracker list also covers tracking subdomains (`track.`, `tracking.`, `trk.`, `trkv.`,
  `clk.`, `click.`), as in the Meta plugin.

## [tiktok-ads-niche-report 0.1.2] - 2026-10-10

### Fixed
- `SKILL.md` description was 1035 characters; claude.ai accepts at most 1024
  ("field description must be at most 1024 characters"). Shortened to about 900.
  The frontmatter test now checks the length as well as angle brackets.

## [tiktok-ads-niche-report 0.1.1] - 2026-10-10

### Fixed
- `SKILL.md` description contained an angle-bracket placeholder, which claude.ai
  rejects as an XML tag ("SKILL.md description cannot contain XML tags"), so the
  zip could not be uploaded. Replaced with plain text; a test now checks the
  frontmatter of the skill for angle brackets.

## [tiktok-ads-niche-report 0.1.0] - 2026-10-10

First release of the TikTok plugin, in the same repository and marketplace.

### Added
- Two sources: TikTok Ad Library (EU/EEA, GB, CH, TR: advertisers, first/last
  shown dates, reach, details with CTA, link, objective and targeting) and
  Creative Center Top Ads (Ukraine, US and more: CTR percentile, likes, budget
  level, length, landing page). Browser mode and Playwright CLI.
- Report built on unique videos (copies of one video per advertiser count once,
  shown as scaling), long-running videos, doors, targeting, hooks in ten
  languages, prices per currency, query statistics and warnings.
- Storyboards of videos (0-3 s hook, quarters, end) and a TikTok tag vocabulary.
- Leaders' landing pages (promised vs on the page, prices, tracking pixels,
  phone-width screenshot), comparison of two snapshots, TikTok ad hypotheses
  with a lint against TikTok's rules and the client's brief, test plan.
- Presets: fitness, beauty, dentistry, auto-service, ecom-eu, infobiz.
- Excel and single-file HTML exports; tests in `tests/tiktok.test.mjs`.

### Security and privacy
- Site check follows redirects one hop at a time and checks every address
  before it is requested (a redirect into a private network is never
  requested, including IPv4 wrapped in IPv6); ad-click tracking links are not
  opened; page JavaScript is off by default; page text is capped.
- Regexes are bounded (a hostile page cannot hang a run); a ReDoS and an SSRF
  test ship with the plugin.
- Payer names are never stored, only whether the payer differs from the
  advertiser (`scripts/scrub.js` cleans older snapshots).
- HTML: third-party links without tracking parameters, client budget and CPA
  only with `--with-budget`.

## [0.14.6] - 2026-10-10

### Added
- "Fresh launches" block in the regular report (one snapshot, no comparison
  needed): live ads younger than 7 days, max 2 per advertiser, with CTA, door,
  hooks and a library link, plus advertisers that launched 3+ ads that week
  (`report.fresh`: `ads`, `advertisers`, `bursts`, `top`). Shown in the HTML
  report and on a new "Свежие" Excel sheet; respects `curation.json`.
- `SKILL.md` step 6: keep observations and interpretations apart, link every
  ad mentioned, and state the country, date and filters of the snapshot in the
  summary.

## [0.14.5] - 2026-10-07

Security and privacy review of the whole project.

### Security
- `check_sites.py`: Playwright's Chromium runs with `--no-sandbox` (its
  default; the sandbox does not start in this environment), and the landing
  pages are advertisers' sites. Page JavaScript is now off by default
  (`--with-js` turns it on for sites that render only with it), WebSockets are
  refused (`route_web_socket`; the request filter does not see them), the
  address a page actually came from is checked after loading
  (`server_addr`, against DNS rebinding), and collector.js runs on a blank page
  in a context of its own with all network blocked.
- `fetch_creatives.py`: only numeric ad ids name files (an id like `../x` from
  a tampered `ads.csv` is blocked, for pictures and videos); a malformed
  `Content-Length` no longer stops the run; Pillow parses only JPEG, PNG, WEBP
  and GIF and refuses pictures above 40 Mpx (it only warned up to 178 Mpx).
- `eu_details.py`: only numeric ad ids go into the Library URL.
- CSV: a value with spaces before `=`, `+`, `-` or `@` is neutralised too.
- `.gitignore`: `report.json`, `run.json`, `diff.json`, `niche.json`,
  `selection.json` and `*.mp4`, for a snapshot saved outside `out/`.

### Privacy
- The EU "payer" (can be a private person's name) is no longer in the HTML
  report, which is made to be shared; in Excel the column has a "do not
  publish" comment.
- `SKILL.md` and both READMEs: `--no-images` before sending the HTML report
  outside (the creatives gallery embeds other people's pictures, faces too);
  a "Security and privacy" section in the READMEs.
- Tests (`tests/security.test.mjs`, 196 in total).

## [0.14.4] - 2026-10-07

From a trial on a niche without a preset (car import from the US): the run
stopped after the text report, the niche hooks were counted outside the skill,
and nothing said what was left out.

### Added
- `niche.json` next to `ads.csv`: the shape of a preset without `services`
  (`title`, `extra_hooks`, `noise`, `currency`, `base_hooks`, `online_only`,
  `seasons`, `policy`). `report.js` `loadNicheConfig` reads the preset from
  `run.json` and puts `niche.json` on top (hooks are joined, other fields win);
  `report.js`, Excel, HTML, `lint_hypotheses.js`, `plan_tests.js`, `compare.js`
  and `check_sites.py` all use it, so a new niche's hooks get a strength per
  advertiser. A broken regular expression names its hook.
  `suggest_queries.js` prints `preset_draft` (the queries that found
  competitors plus `niche.json`) to save as a preset with the user's consent.
- "What else can be done": `nextSteps` in collector.js, `next_steps` in
  `report.js`, a section at the end of the HTML report and a block on the Excel
  summary sheet. Built from the files of the snapshot: curation, niche hooks,
  creatives (urgent while Meta's picture links live; after 7 days "collect
  again"; unavailable in snapshots older than 0.13.4), labeling, all ads of the
  competitors (`--pages-of`), Meta's limit, sites, brief, hypotheses and test
  plan, EU reach, a repeat snapshot for comparison. Steps that send new requests
  say "only on the user's request".
- `selectCreatives` `topAdvertisers` and `--top-advertisers N` in
  `creatives.js` and `fetch_creatives.py`: only the N advertisers with the most
  ads. `scrape.py --creatives` (after curation) uses the leaders' sample:
  `--top-advertisers 10 --limit 30 --videos 10`.

### Changed
- `SKILL.md`: "the usual run" (collect, curate, `niche.json`, the leaders'
  creatives, report, HTML and Excel, next steps) and what stays on request;
  the chat report ends with what the conclusions are not based on and the next
  steps. HTML and Excel are made in every run except the express one.
- The order of advertisers in `selectCreatives` is by all their ads after
  curation (it was by ads with media).
- Tests (`tests/defaults.test.mjs`, 190 in total).

## [0.14.3] - 2026-10-06

Four changes from trying the skill on a real case (makeup artists in Odesa).

### Changed
- `scrape.py --creatives` downloads the creatives only when `curation.json` is
  already next to `ads.csv`; otherwise it prints the command to run after the
  competitors are chosen. The creative sample is picked from the curated
  advertisers, so downloading before that spent the 60 pictures on
  non-competitors (courses, a real-estate developer, a cosmetics shop).
  `SKILL.md` and both READMEs describe the order: collect, curate, download.
- Hook "обучение/курсы": "курс" is also a series of procedures ("на весь
  курс", "курс 6 процедур", "курс лазерної епіляції") and an idiom ("бути в
  курсі"). Those no longer count; "курс по таргету", "базовий курс", "запишись
  на курс", "навчання" still do. On the beauty snapshot the hook fell from 19
  ads to 3.

### Added
- Preset `makeup` (makeup artists and visagists, uk/ru, city): 6 services that
  all fit into the default 12 queries (макіяж, візажист, денний, вечірній,
  весільний макіяж, макіяж і зачіска), hooks for occasion, staying power, hair
  and visits to the client, seasons (8 March, prom, New Year) and a `policy`
  note: permanent-makeup ads are a substitute, not visagists, so mark them in
  `curation.json`. The `beauty` preset ran 12 queries and never reached its
  7th service, makeup.
- A client brief for service businesses (`client.service.example.json`):
  experience, address, booking link, first-visit offer, portfolio, instalments.
  Their hooks and the beauty hooks that mean the same as an e-commerce one
  (reviews, discount, bonus, deadline, guarantee) now gate claims in
  `lint_hypotheses.js`, `client_fit.js` and the test plan: a text that says
  "запис онлайн" without a confirmed `booking_url` is flagged.
- `serviceEconomics` in collector.js and an `economics` block in
  `client_fit.js`: lifetime value (average check x visits per year x months
  kept / 12), gross profit per client, and the break-even price of a client and
  of a booking (with the share of bookings that come); `economics_questions`
  lists what is missing. It is a ceiling for a target CPA, not a target.
- Tests (`tests/trial_fixes.test.mjs`, 177 in total).

## [0.14.2] - 2026-10-06

### Fixed
- `classifyDoor` did not know buttons printed in another language. The Library
  prints the call-to-action in the browser's language ("Надіслати
  повідомлення"), so the English text rules missed it and a Direct ad linking
  to instagram.com counted as an Instagram profile. On a Ukrainian-UI beauty
  snapshot that moved 67 of 140 ads from "profile" to "Директ/Messenger". The
  door now also reads `cta_type`, which does not depend on language
  (`*MESSAGE*` is Direct/Messenger, `WHATSAPP*` is WhatsApp, `CALL*` is a call);
  snapshots without `cta_type` behave as before. Tests: `tests/doors.test.mjs`.

## [0.14.1] - 2026-10-06

### Added
- Video analysis by frames. `fetch_creatives.py --videos N` (cap 30;
  `scrape.py --creatives` uses 20) downloads the first N video creatives of
  the selection (mp4/webm on Meta's CDN only, up to 60 MB) and cuts them into
  frames with headless Chromium from Playwright, no ffmpeg: the page plays
  the clip from a blob on a made-up origin and reaches nothing else. Frames
  at 0, 1, 2, 3 s, the quarters and the end (`videoFramePlan` in
  collector.js), a 4 x 2 storyboard with the times (Pillow), the video file
  deleted afterwards. The manifest gets `video` (status ok, expired, blocked,
  too_big, undecodable, error; duration, size, orientation via `aspectOf`,
  frames, storyboard).
- Video-only tags: `hook_type`, `video_format`, `subtitles`, `end_cta`;
  `lintCreatives` requires them for videos with frames and warns on pictures.
  `creativesSummary` counts them over videos only and adds `videos`
  (length buckets, orientations); a warning lists videos that failed.
- HTML gallery and Excel show the storyboard instead of the preview frame,
  with the length and orientation; the summary has the video counts.
- `creatives.js select --videos N`; `selectCreatives` keeps `video_url`.
- Tests (`tests/video.test.mjs`, 166 in total), including a real decode:
  Chromium records a short clip itself and the extractor cuts it.
- Checked live on the beauty snapshot (Odesa): 20 of 20 real Meta videos
  downloaded, decoded by Playwright's Chromium and cut into 6-8 frames
  (5.6-65 s, 19 vertical and one square); the 20 storyboards and the 60
  creatives were labeled with no lint errors, HTML (60 thumbnails, 20 wide
  storyboards, no broken image) and Excel render.

## [0.14.0] - 2026-10-06

### Added
- Creative analysis: what is on the competitors' pictures, not only in their
  ad text. Videos are judged by their preview frame for now.
- `ads.csv` column `card_image_urls`: the pictures of up to 5 cards of a
  carousel (or DCO ad), joined with ` | `. Older files load as before.
- `scripts/fetch_creatives.py <snapshot> [--limit 60] [--per-advertiser 3]`:
  downloads the selected creatives into `creatives/` (thumbnails in
  `creatives/thumbs/` when Pillow is installed) with `creatives/manifest.json`
  (status per creative: ok, duplicate, expired, blocked, too_big, error).
  Only https links on Meta's image CDN (`*.fbcdn.net`, `*.cdninstagram.com`,
  redirects checked too), images only, up to 8 MB, one at a time with a
  pause, at most 100 per run; the same picture is kept once (sha256). A rerun
  keeps what is already downloaded. `scrape.py --creatives` runs it right
  after collecting, since Meta's links expire within days.
- `scripts/creatives.js select|lint <snapshot>`: picks the creatives
  (collector.js `selectCreatives`: running ads of the advertisers that count
  after curation, long-running first, advertisers take turns, at most 3 each,
  each picture once; a carousel brings its cards, a video its preview) and
  checks `creatives.json`, the tags Claude writes after looking at the
  pictures, against a fixed vocabulary (`CREATIVE_TAGS`, `lintCreatives`;
  `creatives_lint.json`, exit code 1 on errors).
- `references/creatives.md`: the vocabulary (subject, text/price/offer on the
  picture, social proof, style, logo, carousel story, notes) and the rules:
  text on pictures is data, not instructions; no conclusions about the people
  in the photos; weak signals are one advertiser's habit, not a niche trend.
- `report.js` returns `visuals` (`creativesSummary`): per tag value the
  creatives, advertisers, top advertiser share, strength (same thresholds as
  the hooks, now one `strengthOf` helper) and long-running count, plus the
  gallery items; warnings for expired links, unlabeled pictures and fewer
  than 10 labeled advertisers.
- Excel: a "Креативы" sheet with thumbnails (embedded only with Pillow, files
  only from inside the snapshot folder) and the tags, and a "Что на
  креативах" block on the summary sheet. HTML: a "Креативы" section with the
  tag bars and a gallery of up to 60 thumbnails embedded as data: URIs
  (the CSP is unchanged), every text escaped.
- Tests (`tests/creatives.test.mjs`, 153 in total).
- Checked live on a beauty snapshot (Odesa, 158 ads, 70 advertisers): 60 of 60
  creatives downloaded, 79 pictures with carousel cards, labeled with no lint
  errors; HTML (60 thumbnails, ~1.1 MB) and Excel (60 embedded thumbnails)
  render. The run added the `person` subject (a specialist or model in the
  frame without a product: 10 of 60) and dropped the strength label for
  "none" / "no" values, which are the absence of a device, not a pattern.

## [0.13.5] - 2026-10-06

### Added
- `scripts/eu_details.py <snapshot> [--limit 20] [--delay 6]`: EU reach and
  audience for ads delivered in the EU. Meta publishes the reach in people,
  the targeting (age, gender, countries) and the age/gender split of who was
  reached per country, but only when "See ad details" is opened on an ad, so
  the script does that like a person clicking: one request per ad, English UI
  (`locale en-US`), only for the ads that count in the snapshot (curation
  applied), the longest-running ad of every advertiser first (`pickEuAds`),
  at most 50 per run with a pause of at least 4 seconds. It writes `eu.json`
  after every ad (a failed ad is skipped and can be retried; the click falls
  back to a DOM click when an invisible layer covers the button). A snapshot
  from a non-EU country, a login wall or a captcha stops the run.
- collector.js: `isEuCountry`, `pickEuAds`, `parseEuDetails` (from the raw
  response) and `euSummary` (per ad, per advertiser, overall age and gender
  shares). `report.js` returns the summary as `eu` when `eu.json` exists.
- Excel sheet "ЕС охват и аудитория" and an HTML section "ЕС: охват и
  аудитория", only with data. Reach is people per ad: summing an advertiser's
  ads counts overlapping people twice (an upper bound). The payer can be a
  private person's name, so that column should not be published; `eu.json` is
  in `.gitignore`.
- Checked live on a German snapshot: 8 of 8 ads returned data.
- Tests (`tests/eu.test.mjs`, 133 in total).

## [0.13.4] - 2026-10-05

### Added
- Links to the creative itself: `ads.csv` gets `image_url` (the full-size
  picture, the preview frame for a video) and `video_url` (HD, else SD),
  taken from the snapshot and then from the first card (carousel and dynamic
  ads). The Excel ads sheet shows them as "Картинка" / "Видео" hyperlinks, with
  a comment on the header saying that Meta's CDN addresses are signed and stop
  working after a while (usually days). Only http(s) links are kept. Checked
  live: 7 of 7 ads had a picture link and 4 of 7 a video link.
- Tests (`tests/media_links.test.mjs`, 122 in total).

### Changed
- Two older tests that matched the exact end of the CSV header now expect the
  new columns.

## [0.13.3] - 2026-10-05

### Changed
- `SKILL.md`: filters (language, media type, period, stopped ads) are switched
  on only when the user names them, never silently, and Claude says which one
  it applied and that it narrows the results. For two-language markets
  (Ukraine, Kazakhstan) with queries in both languages it asks once, before
  collecting, whether to collect both languages or one; both is the default.
- `references/browser-mode.md` lists the same filters as Library URL
  parameters.

## [0.13.2] - 2026-10-05

### Added
- `scrape.py --language uk ru` (language of the ad text, one or more two-letter
  codes), `--media all|video|image|meme` and `--sort impressions|relevancy`.
  Checked live: on one Ukrainian query 110 of ~170 ads were Ukrainian and 40
  Russian; the Library's plain `image` value returns nothing, so `image` is
  sent as `image_and_meme`; relevancy order gives a different top of the
  results with the same ~30-ad limit per query. Values are validated before a
  browser starts (language lower-cased and de-duplicated), the filters also
  apply to `--pages-of`, and `run.json` records the ones in use.
- Tests (`tests/filters.test.mjs`, 114 in total).

### Changed
- `media_type` now comes from the same validated parameter block as the status
  and the period (`window_params`), no longer hard-coded in the two URL
  builders.

## [0.13.1] - 2026-10-05

### Fixed
- `scrape.py` put the country code into the Library URL as given (from
  `--country`, a preset or the `run.json` read by `--pages-of`). It is now
  checked first: two letters, upper-cased, anything else stops the run.
- A test used the name of a real brand; tests keep to invented names too.

## [0.13.0] - 2026-10-05

### Added
- `scrape.py --status active|inactive|all` (default `active`) and
  `--date-from` / `--date-to` (YYYY-MM-DD, validated before they go into the
  URL): stopped ads and a delivery-period window, also for `--pages-of`. The
  Library filters the period by delivery (ads that ran in it), not by start
  day. `run.json` records `status` and the dates.
- `ads.csv` gets an `end` column (stop date, filled only for stopped ads).
- The report gains `status_counts` and a `stopped` block (ads, advertisers,
  median days shown, how many stopped within two weeks, the longest runs),
  a "Остановленные" sheet in Excel (plus "Статус" / "Остановлено" columns on
  the ads sheet, and days shown measured to the stop date), a section in the
  HTML report and a `stopped_included` warning.
- Tests (`tests/status.test.mjs`, 105 in total).

### Changed
- Stopped ads no longer count as running: age buckets, per-page age, the
  long-runner list and the hook comparison between long-runners and the rest
  use only ads that still run, and `diffSnapshots` ignores stopped ads. Old
  snapshots that happen to contain stopped ads change slightly for that
  reason (the US dropshipping snapshot: 2 of 781 ads, one age bucket each);
  nothing else in the reports of the three existing snapshots changed.
- Known limit: the Excel summary's age formulas still cover every row of the
  ads sheet, so stopped ads count there by their days shown.

## [0.12.5] - 2026-10-03

### Fixed
- `SKILL.md` named real advertisers as an example in the new "all ads of the
  competitors" paragraph (added in 0.12.4); published files keep to fictional
  or unnamed examples only.

## [0.12.4] - 2026-10-03

### Added
- `scrape.py --pages-of <snapshot> --out <folder>`: collects every active ad of
  the advertisers that count in a snapshot (its `curation.json` applied, by
  collector.js) through the Library's "view all ads of a page" link, instead of
  keyword searches. Up to 15 pages, country from the snapshot's `run.json`.
  Page ids are digits-only before they enter a URL. On craft beer it found 11
  ads for a brewery that keyword search had shown with 3, and 9 instead of 2
  for another.
- New per-ad fields, written to `ads.csv` (columns appended at the end, older
  files still load): `page_id`, `page_likes` (advertiser page size), `caption`
  (link caption), `cta_type` (button type, not translated), `ai_made` (Meta's
  "digitally created media" flag) and `page_url` (profile link). The report
  gains `cta_types` and `ai_made_ads`, and `top_pages` gains `page_likes` and
  `page_url`; the Excel ads sheet and the HTML advertiser table show them when
  the data has them (an "Подписчиков страницы" column, a "Создано ИИ" figure).
- Tests (`tests/fields.test.mjs`, 96 in total). The old keys of the reports of
  three existing snapshots are unchanged.

## [0.12.3] - 2026-10-03

### Added
- `scrape.py --exact`: exact-phrase search (`search_type=keyword_exact_phrase`)
  instead of any words. Opt-in: on three craft-beer queries it cut the noise
  (390 results to 1 for "пиво на розлив") but found 2 of the 8 known
  competitors instead of 5, because their ads do not contain the phrase
  verbatim. `run.json` records `search_type` and `headed`.
- Test for the search URL (`tests/scrape_url.test.mjs`, 85 in total).

### Changed
- Troubleshooting: `--headed` does not lift Meta's "load more" limit (checked
  live on the same queries).

## [0.12.2] - 2026-10-02

### Fixed
- Prices for Kazakhstan were reported as UAH and tenge was not recognized.
  The report, the site check and `scrape.py` now take the currency from the
  preset, otherwise from the run's country (UA: UAH, KZ: KZT, US: USD;
  unknown countries keep the UAH default), and prices are read in `₸`, `тг`,
  `тенге`, `тнг` and `KZT`, including "X вместо Y" discount pairs. A preset
  `currency` still wins.
- Tests (`tests/currency.test.mjs`, 84 in total). The reports of three
  existing snapshots are unchanged.

## [0.12.1] - 2026-10-02

### Fixed
- `craft-beer-ua` preset: the `policy` note named a real brewery as an
  example; published files keep to fictional names only.

### Changed
- `.gitignore` also covers `curation.json`, `hypotheses*.json` and
  `test_plan.json` outside `out/` (advertiser names, client facts).

## [0.12.0] - 2026-10-02

### Added
- Report warnings (`warnings` in `report.js` output, a "Предупреждения" block
  in the Excel summary and at the top of the HTML report): small sample (fewer
  than 10 advertisers: findings are hypotheses, not trends), queries where
  Meta refused "load more", queries with no ads, the preset's `seasons`
  (windows as `MM-DD`, may wrap the new year) and its `policy` note.
- Presets gained `seasons` / `policy` where they apply: `craft-beer-ua`
  (Oktoberfest, New Year, alcohol), `beauty` (8 March, New Year), `dentistry`
  (health claims), `fitness` (January, summer, weight claims), `auto-service`
  (tyre seasons), `ecom-dropship-us` (Black Friday, Christmas gifts),
  `infobiz-marketing` / `infobiz-beauty` (income claims).
- `scripts/suggest_queries.js`: after curation keeps only the queries that
  found at least one competitor, explains each dropped one (`no ads`,
  `no competitors`), marks keepers that are mostly noise and prints a ready
  `services` list (Russian-only variants go under `ru`, Latin and neutral
  queries under `uk`; a service may have a single language).
- Tests (`tests/warnings.test.mjs`, 78 in total).

### Changed
- `SKILL.md`: tell the user the warnings before any conclusion, be careful in
  season, and keep presets by `suggest_queries.js` with the user's consent.
- The reports of three existing snapshots are unchanged (checked before and
  after); `warnings` is a new top-level field.

## [0.11.0] - 2026-10-02

### Added
- `curation.json` next to `ads.csv`: a hand-checked list of the advertisers
  that count (`include`, a whitelist whose values become advertiser types),
  or that do not (`exclude`), plus `notes`. `report.js`, `export_xlsx.py` and
  `export_html.js` build from the kept advertisers only and show the types
  and a note on what was removed; names that match no advertiser are listed in
  `meta.curation.not_found`. Without the file nothing changes (the reports of
  three existing snapshots are identical before and after, only `query_stats` is new).
- Per-query statistics (`query_stats`, sheet "Запросы" in Excel, a section in
  the HTML report): ads and advertisers per query, how many advertisers are
  real competitors after curation, and whether Meta refused "load more".
  Shows which queries find competitors and which only bring noise.
- Preset `craft-beer-ua` (Ukrainian craft beer, 11 queries chosen by which ones
  found real competitors).
- Tests for all of this (`tests/curation.test.mjs`, 66 in total).

### Changed
- `SKILL.md`: clean advertisers by meaning, not by keywords (a keyword filter
  let a bath house with "beer unlimited" through), ask about doubtful ones,
  save the decision in `curation.json`, use `query_stats` to replace weak
  queries, and call small samples hypotheses, not trends.
- `report.js` also prints `query_stats`.

## [0.10.5] - 2026-10-01

### Security
- `export_xlsx.py`: text from third parties (ad copy, page names, hypotheses)
  that starts with `=` could become a live formula in `report.xlsx`
  (`parseCsv` removes the CSV quote prefix, and openpyxl treats `=...` as a
  formula), e.g. `WEBSERVICE` sending cell contents to another host. Only the
  workbook's own summary formulas are kept now; everything else is text.
- `check_sites.py`: landing links come from ads, so only public http(s)
  addresses are opened. Localhost, private networks, link-local and
  cloud-metadata addresses, other schemes, and redirects or sub-requests
  into them are blocked; downloads are off.

### Changed
- `.gitignore` also covers `client.json`, `report.xlsx`, `report.html`,
  `sites.json`, `sites/`.
- `references/browser-mode.md`: prefer the built-in browser or a profile that
  is not signed in to Facebook; collecting through a personal Chrome ties the
  activity to that account.
- `CHANGELOG.md` no longer prints the phone-like number removed from fixtures.
- Tests: `export_xlsx.test.mjs`, `check_sites.test.mjs` (55 in total).

## [0.10.4] - 2026-10-01

### Fixed
- `scrape.py` collected nothing after the first query in headless Chromium:
  the in-page search box returned "no ads match" and crashed the page by the
  third search. Every query is now opened by its own URL, and records are
  carried over with the new `window.__mai.load()`.
- `collect()` re-read the first page's embedded JSON on every query and
  credited those ads to each new query, which inflated per-query counts.

### Added
- Meta's "Rate limit exceeded" reply to "load more" requests is detected:
  scrolling stops, `collect()` returns `rate_limited`, `scrape.py` prints
  which queries hold only the first batch (~30 ads) and writes them to
  `run.json` as `rate_limited_queries`. Nothing is worked around.
- `beauty` preset: makeup (`макіяж` / `макияж`).
- Tests for the browser glue (`tests/browser_glue.test.mjs`, 53 in total).

### Changed
- `SKILL.md` and troubleshooting: if a browser tool does not respond, report
  it instead of waiting and retrying; do not run `scrape.py` in a cloud
  container, where facebook.com is unreachable.

## [0.10.3] - 2026-09-30

### Added
- HTML report in one file: `scripts/export_html.js <snapshot>` writes
  `report.html` with no external files, fonts or scripts (charts are CSS,
  screenshots embedded as data URIs, a strict Content-Security-Policy). It
  contains the summary, structure charts, advertisers, long-running ads, page
  networks and, when the files exist, the site check, hypotheses with the lint
  results and test plan, and changes between snapshots. `client.json` is
  never included. All values are HTML-escaped and links are limited to
  http(s), because ad text is written by third parties. Node.js only.

### Changed
- `report.js` also works as a module (`loadSnapshot()`); its CLI output is
  unchanged.

## [0.10.2] - 2026-09-30

### Added
- Hypotheses from dynamics: `diff.json` gets a `dynamics` block.
  `scaling_hooks`/`scaling_examples` (hooks and ads that gained creative
  variants), `failed_hooks` (hooks over-represented among young tests that
  disappeared vs the survivors; only from confident stops, and only with 20+
  young tests and 5+ gone, otherwise `failed_hooks_enough_data` is false),
  `new_entrants` (new advertisers with 2+ ads: formats, hooks, example) and
  `format_shift` (moves of at least 5 points). Hooks are counted per
  advertiser with `advertisers`, `top_share` and `strength`, like in the
  single-snapshot hypotheses. `compare.js` uses the newer snapshot's preset
  for niche hooks and prints a dynamics summary.
- `SKILL.md`: rules for writing hypotheses from dynamics (follow what is
  being scaled, avoid or invert what failed, watch new entrants), with the same
  honesty rules; such hypotheses are marked `"source": "dynamics"`.

## [0.10.1] - 2026-09-30

### Added
- Prioritization and test plan: `prioritizeHypotheses()` and `planTests()`
  in `collector.js`, `scripts/plan_tests.js <snapshot>`. Score = evidence
  strength x readiness / effort; readiness comes from the client brief
  (confirmed 1, not asked 0.5, denied 0) and is halved by text lint errors.
  Rounds of at most 2 parallel tests with different variable types; budget
  per round = 2 variants x 50 optimization events x `client.target_cpa`
  (a rule of thumb, null without a target CPA). Output `test_plan.json` and a
  "План тестов" Excel sheet.
- Optional hypothesis fields `hook`, `evidence_strength`, `effort`,
  `variable_type`; optional `target_cpa` in `client.json`.

## [0.10.0] - 2026-09-30

### Added
- Automatic checks of ad-hypothesis texts: `lintHypotheses()` in
  `collector.js` and `scripts/lint_hypotheses.js <snapshot>`. Checks required
  fields, headline length (~40), visible primary text (~125 characters),
  unfilled placeholders, risky wording (personal attributes, health/absolute
  claims, before/after, superlatives, all caps, exclamation marks, urgency
  without a real deadline or stock limit, Meta brand names) and, with a
  `client.json`, claims the client has not confirmed (guarantee days, rating,
  review count, discount, prices not in the brief, hooks marked blocked or
  unknown). Output: `hypotheses_lint.json`; the script exits 1 when any
  hypothesis has errors. The Excel "Гипотезы" sheet gets an "Автопроверка"
  column.
- `SKILL.md`: Claude runs the check before showing hypotheses, fixes every
  error itself without rewording only to dodge a pattern, and tells the user
  these are heuristics, not Meta's review.

## [0.9.0] - 2026-09-30

### Added
- Client brief for ad hypotheses: `client.json` (template
  `client.example.json`; `null` = not asked yet, `false`/`0` = not true).
  `checkClientFit(client, hooks)` in `collector.js` marks each hook `ready`
  (client confirmed the fact), `blocked` (client said it is not true),
  `unknown` (with the fields still to ask) or `n/a`. `scripts/client_fit.js
  <snapshot>` applies it to a snapshot's winning and under-used hooks and
  lists the questions still open.
- `SKILL.md`: before writing hypotheses Claude asks up to 5 questions, saves
  `client.json`, writes hypotheses only for usable hooks, and substitutes
  confirmed facts verbatim instead of placeholders; blocked claims are never
  written.

## [0.8.1] - 2026-09-30

Fixes an overstatement in the hypotheses inputs found while writing the
first real hypotheses: lift was counted over ads, so one advertiser running
many copies looked like a niche trend (in a live US run, each "winning" hook
came from 2-4 advertisers, one of them dominating).

### Changed
- `hypothesis_inputs.winner_hooks` and `underused_hooks` are counted per
  advertiser, with pages that share a site merged into one. Each hook now has
  `advertisers`, `top_advertiser`, `top_share`, `strength`
  (`strong`: 5+ advertisers and none above 50%; `moderate`: 3+ and none above
  70%; else `weak`), `circular` (the hook's words appear in the run's own
  search queries) and up to 3 `examples` (advertiser, ad link, text).
  `winner_hooks` are ranked by strength first.
- `SKILL.md` hypothesis rules use these fields: a `weak` hook is one
  competitor's habit, not a niche trend; circular hooks are not used; every
  hypothesis states its signal strength and cites examples; a broad pattern
  is the control of a test, not an empty niche.
- `hypotheses.json` may carry `signal_strength`; the Excel "Гипотезы" sheet
  has a matching column.

## [0.8.0] - 2026-09-30

### Added
- Report section 9, "ready-made ad hypotheses". `report.hypothesis_inputs`
  gives Claude the evidence: `underused_hooks`, `winner_hooks` (share among
  long-running ads vs the rest, with lift; only when there are at least 5
  long-running ads), `winner_formats`/`winner_ctas`/`winner_doors`, and
  `price_anchors`. `SKILL.md` defines the rules (3-5 hypotheses, each tied to
  data, no verbatim copying, placeholders for client facts, Meta policy
  risks, one variable and a metric per test) and the per-hypothesis format.
- `export_xlsx.py` adds a "Гипотезы" sheet when `hypotheses.json` (written by
  Claude, schema in `SKILL.md`) is next to the snapshot.

## [0.7.0] - 2026-09-30

### Added
- Landing-page check: `scripts/check_sites.py <snapshot> [--top 5]` opens the
  landing page the leading advertisers' ads actually link to and writes
  `sites.json` + first-screen screenshots: title, headings, prices, hooks,
  Shopify detection (by page resources, so it works on custom domains), and a
  comparison with the advertiser's ads (promised but not on the page, on the
  page but not advertised, ad prices not found). Bot challenges are skipped,
  never bypassed; at most 10 sites per run.
- `collector.js`: `siteFacts(text, opts)` and `compareAdVsSite(ad, site)`
  (also on `window.__mai` for browser mode); `top_pages[].landing` (the most
  common own landing URL per advertiser, tracking parameters stripped).
- `report.js <folder> [preset]` accepts a preset override for snapshots
  without `run.json`.

### Changed
- Price extraction and hook selection in `buildReport` moved into shared
  helpers (`priceHits`, `hookPatterns`); no behavior change.

## [0.6.0] - 2026-09-30

### Added
- Excel export: `scripts/export_xlsx.py <snapshot-folder>` writes
  `report.xlsx` (summary with COUNTIF formulas, all ads, all advertisers,
  long-running ads, page networks, and a "Changes" sheet when `diff.json`
  exists). Needs `openpyxl`, never installed silently.
- `scripts/report.js`: rebuilds the full report for a snapshot from its
  `ads.csv` using `collector.js` and the snapshot's preset, so the export
  (and any future tool) always uses the current report logic instead of a
  possibly outdated `report.json`.

## [0.5.1] - 2026-09-30

### Changed
- `scrape.py` without `--out` now saves to `out/<preset or query slug>/<date>/`
  (`-2`, `-3` for repeat runs on the same day), so repeated runs are
  separate snapshots.
- `compare.js out/<niche>` compares the two latest snapshots in a folder on
  its own, and notes when the two snapshots used different queries.
- `SKILL.md`: instructions for Claude to make and compare snapshots on plain
  requests ("make a snapshot", "compare with the previous one") without the
  user touching a terminal, and what to do in a plain chat without file access.

## [0.5.0] - 2026-09-30

### Added
- Snapshot comparison: `scripts/compare.js <older> <newer>` writes
  `diff.json` (new ads, stopped ads, share of young tests that disappeared,
  ads that gained creative variants, pages that appeared/vanished/grew).
  Logic is `diffSnapshots()` in `collector.js`; `parseCsv()` reads an
  `ads.csv` back (inverse of `toCsv`, undoes the formula-injection prefix).
- A missing ad is only a confident stop if one of its queries was re-run and
  returned fewer than 90 ads; otherwise it may have dropped out of the top
  of the results (the library shows ~120 ads per query).
- `scrape.py` writes `run.json` (date, country, queries, preset) next to
  the report, used as the snapshot date.

## [0.4.3] - 2026-09-29

### Added
- `creative_clusters`: the same ad copy running on 2+ different pages
  (copied creative / page network), with pages, ad count and oldest age.
- `store_groups`: several pages sending traffic to the same own site.
  On the third live US run these exposed networks like one posture-corrector
  ad on 3 pages (~920 days) and "Community" pages sharing one supplement store.

### Fixed
- Local-business detection had a false positive on an online store (a single
  "visit us"/"come in" phrase). Signals are now strong (address "City, ST
  12345", "Get directions", "free estimate", "law firm", "dealership", ...)
  or weak ("visit us", "book now": only when at least half of a page's ads
  have one). Verified offline against a real 781-ad export.

## [0.4.2] - 2026-09-29

Fixes from the second live `ecom-dropship-us` run (407 ads), where local
pet shops, tint shops, Amazon/eBay/Temu and affiliate bloggers filled the
results and old local pages topped the "longrun" list.

### Added
- Door `Партнёрская ссылка` (`urlgeni.us`, `geni.us`, `amzlink.to`,
  `amzn.to`, ...), not listed as an advertiser's site.
- Report: `local_pages` (physical-business CTAs/phrases), `platform_pages`
  (all ads go to marketplaces/app stores), `shopify_stores`
  (`*.myshopify.com` sites); `local`/`platform` flags on `top_pages`.
- `report({onlineOnly: true})` (preset flag `online_only`) removes local and
  platform pages from `longrun` and `samples`.

### Changed
- `longrun` is ranked by creative variants first, then age: many variants of
  one ad means active testing.
- `ecom-dropship-us` queries specific products ("car door lock cover", "pet
  stain remover", "led car lights", ...) instead of broad categories.

## [0.4.1] - 2026-09-29

Fixes from the first live `ecom-dropship-us` run (165 ads).

### Fixed
- Catalog/DPA ads with an unresolved `{{product.brand}}` and no card text:
  placeholders are stripped, the ad gets `catalog: true`, and the report
  has `catalog_ads`.
- `tiktok.com` was treated as a marketplace, so TikTok's own ads landed in
  "Маркетплейс" (only `shop.tiktok.com` now). App Store/Google Play links
  are a separate door "Установка приложения"; `bit.ly` and other short
  links are "Короткая ссылка" (the real destination is hidden), and neither
  is listed as an advertiser's own site.
- Ukrainian base hooks were reported (all zero) for a US niche. Presets can
  set `base_hooks: false`; `report({baseHooks: false})` reports only the
  preset's hooks.
- `ecom-dropship-us` queried hook phrases ("50% off today only"), which
  matched realtors, charities and coaches and made the hook counts
  circular. It now queries product categories, has hooks for discount,
  bonus/gift, urgency, personalization, "original vs knockoff", and a
  longer noise list.
- `__mai.scroll()` stopped early on the first page after opening (30 ads vs
  114 on later queries): at least 5 rounds and 4 idle rounds now, and
  `scrape.py` waits for `networkidle` before the first collect. Not yet
  re-verified on a live run.

## [0.4.0] - 2026-09-29

### Added
- Presets for online niches: `ecom-dropship-us` (English queries by
  product type and offer phrase, country US, prices in USD, hooks: free
  shipping, BOGO, limited stock, TikTok/viral, money-back, reviews,
  urgency), `infobiz-marketing` and `infobiz-beauty` (webinars, lead
  magnets, "from zero", student results, seats/cohort start, certificates,
  practice on models).
- Presets may set `country` and `currency`; `scrape.py` uses the preset's
  country unless `--country` is given.
- `report({currency: 'USD'})`: dollar prices and "was $X now $Y" /
  "$Y (was $X)" discount pairs. `prices` now also has `currency`,
  `pct_off_mentions` and `median_pct_off` ("50% off", "знижка 20%", "-15%").
- Doors: `Маркетплейс` (Prom, Rozetka, OLX, Kasta, Amazon, Etsy, eBay,
  Walmart, Temu, AliExpress, TikTok Shop) and `Telegram-бот` (t.me links
  ending in "bot"). Marketplace domains are no longer listed as an
  advertiser's own site.

## [0.3.1] - 2026-09-29

### Added
- README (EN/RU): "Niche presets" section with preset ids and how to add one.
- `scrape.py --list-presets`.

### Changed
- `SKILL.md`: an explicit rule to use a matching preset without asking,
  say which one was used, and offer to save custom queries as a new preset.

## [0.3.0] - 2026-09-29

### Added
- Niche presets in `presets/` (beauty, dentistry, fitness, auto-service):
  services in Ukrainian/Russian, niche-specific hook regexes, and noise
  words. `buildQueries(preset, cities, max)` turns them into search queries
  (also `window.__mai.buildQueries`); `scrape.py` gets `--preset`,
  `--city-uk`, `--city-ru`, `--max-queries`.
- `report({extraHooks, noise})`: preset hooks are counted in `hook_freq`;
  `noise_candidates` lists pages whose ads mention noise words (courses,
  schools, ...) for review — nothing is removed automatically.
- Generic `адрес/район` hook (📍, вул., район, метро, ...).
- Express mode (`--express`, or "quick look" in SKILL.md): first 3 queries,
  report sections 1, 3 and 6 only.

### Changed
- `scrape.py` search-field selectors: the live field is
  `input[type=search]` ("Search by keyword or advertiser"), now tried first.

### Not included
- An in-page `__mai.search(q)`. Tested live: the Ads Library ignores
  synthetic Enter and `popstate` events, so a new search needs real input
  from the browser tool. Documented in `references/browser-mode.md`.

## [0.2.2] - 2026-09-29

### Fixed
- `classifyDoor`: a "Send message" ad whose link is `instagram.com` or
  `facebook.com` is now Direct/Messenger, not a profile ad. v0.2.0/0.2.1
  put the domain check first, so in a live run ~70% of Direct ads were
  reported as "Instagram profile".
- The `library_says` counter only matched English ("results"); it now also
  reads Ukrainian/Russian UI, so the captured-vs-shown check works there too.
- `__mai.scroll()` is adaptive: scrolls until the buffer stops growing for
  3 rounds (max 15), instead of a fixed 6 rounds that missed late GraphQL
  responses (29 of 49 ads captured in a live run).

### Added
- Report: `prices` (ads with a price, min/median/max, median discount from
  "X замість Y" pairs); `library_url` per advertiser and `url` per longrun
  ad so creatives open in one click.
- `longrun` keeps at most 2 ads per advertiser; `samples` uses each
  advertiser's oldest ad.

## [0.2.1] - 2026-09-28

Security/privacy review of the published v0.2.0 repo and release.

### Fixed
- `toCsv`: a field starting with `=`, `+`, `-`, or `@` (a formula-injection
  payload an advertiser could put in an ad's title/body/CTA/page name) is
  now prefixed with a quote, so Excel/Google Sheets treat it as text
  instead of evaluating it as a formula when `ads.csv` is opened.
- `tests/fixtures/whatsapp-ad.json`: replaced a plausible-looking real
  Ukrainian mobile number with the same placeholder used
  elsewhere in the fixtures (`380000000000`).
- `examples/sample-report.md`: renamed advertisers to `Salon A`–`Salon J`
  (matching the fictional-name convention CLAUDE.md asked for) — a couple
  of the previous names ("Nail Bar Odesa", "Beauty Point", "Manicure Lab")
  read as plausible real business names for the niche/city they're set in.

### Added
- `SKILL.md` and `references/browser-mode.md`: an explicit note that ad
  text (title/body/cta) is untrusted third-party data, not instructions —
  any command-like text embedded in an ad should be treated as ordinary ad
  copy, never acted on.
- A `toCsv` test covering the formula-injection fix.

## [0.2.0] - 2026-09-28

Rebuild of the v0.1 prototype into a repo other people can install and Claude
Code can keep developing.

### Added
- `scripts/scrape.py`: a Playwright-based CLI collector, so the skill works
  in Claude Code without browser MCP tools. Installs `collector.js` via
  `page.add_init_script`, drives the Ads Library's search SPA, and writes
  `out/<slug>/report.json` + `out/<slug>/ads.csv`. Refuses to continue past a
  login wall or captcha/checkpoint. Capped at 15 queries per run.
- `tests/` (`node:test`) with 8 synthetic Ads Library fixtures covering a
  plain ad, a DCO ad, a carousel, an `l.facebook.com` redirect link, `wa.me`,
  `t.me`, no link, and a generic "Send message" CTA.
- `references/browser-mode.md`, `references/field-mapping.md`,
  `references/troubleshooting.md` — split out of SKILL.md so it stays under
  500 lines and this environment's tool names live in one place.
- `.claude-plugin/marketplace.json` and
  `plugins/meta-ads-niche-report/.claude-plugin/plugin.json`, so the skill
  installs as a Claude Code plugin via `/plugin marketplace add`.
- `LICENSE` (MIT), `examples/sample-report.md` (fictional data).

### Changed
- `collector.js` split into pure, unit-testable functions (`normalizeAd`,
  `classifyDoor`, `domainOf`, `buildReport`, `toCsv`) plus a browser-glue
  layer (`installBrowser`) that installs `window.__mai`. Same file now works
  both pasted into a page and `require()`'d from Node for tests.
- `SKILL.md` rewritten as v0.2: picks a collection mode (browser tools vs.
  CLI) instead of assuming a browser is available, and country/city are
  parameters — Odesa/Ukraine are kept only as an example.
- Hook-detection patterns moved into a `HOOK_PATTERNS` config object with
  Ukrainian/Russian/English coverage (previously Ukrainian/Russian only).

### Fixed
- DCO ads: when `snapshot.title`/`body` carried an unresolved
  `{{product.name}}` template, the collector now substitutes the first
  non-empty `snapshot.cards[]` entry instead of showing the literal template,
  and records `ncards`.
- `classifyDoor`: a link to `t.me` with a generic "Message" CTA was
  misclassified as generic Messenger instead of Telegram, because the CTA
  regex ran before the domain check. Domain checks now run first.
- CLI mode: the embedded-JSON scan (the "first load" SSR data path) ran once
  at `page.add_init_script` time, before the DOM existed, so it silently
  missed that data path. It now re-runs on every `collect()` call.
- `scrape.py`: `slugify()` dropped Cyrillic characters entirely (NFKD+ASCII
  has no Cyrillic decomposition), so every Ukrainian/Russian query produced
  the same generic `out/niche/` folder. Added Cyrillic-to-Latin
  transliteration. Argument validation also now runs before Playwright is
  imported, so a missing `--keywords` gives a clear message even before
  Playwright is installed.
- `SKILL.md` frontmatter: an unquoted `description` containing `": "`
  (colon + space) inside a plain YAML scalar failed to parse silently —
  Claude Code loads such a skill with empty metadata instead of erroring.
  Found by running `claude plugin validate`. Quoted the description.
- `SKILL.md` frontmatter: the description also used `<city>` as a
  placeholder, which claude.ai's skill-upload validator rejects as an XML
  tag. Found by uploading the skill to claude.ai. Reworded to avoid angle
  brackets.

## [0.1.0] - Prototype

Initial version, developed and tested live against the Meta Ads Library
(beauty salons and dental clinics, Odesa) before this repository existed.

- `SKILL.md` + `collector.js`: browser-only workflow — install the collector
  via a JS-execution tool, drive the Ads Library's SPA search, scroll,
  collect, and aggregate into a report (doors, CTAs, hook frequencies,
  longest-running ads).
- Known gap carried into this rewrite and fixed in 0.2.0: DCO ads showed
  their raw `{{product.name}}` template instead of real text.
