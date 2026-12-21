#!/usr/bin/env python3
"""Export a snapshot folder (ads.csv + run.json) to an Excel workbook.

    python export_xlsx.py out/<preset>/<date>            # -> <folder>/report.xlsx
    python export_xlsx.py out/<preset>/<date> --out x.xlsx

Needs openpyxl (`pip install openpyxl`; not installed silently). The report
numbers come from collector.js via report.js (node), so this script does not
reimplement any aggregation; it only lays the results out. If node is not
available it falls back to the folder's report.json (some columns stay empty).
If the folder has a diff.json (from compare.js) a "Changes" sheet is added; with
creatives/manifest.json (fetch_creatives.py) a "Creatives" sheet with thumbnails
(embedded only when Pillow is installed) and a summary block of the tags.

Summary counts are Excel formulas (COUNTIF over the ads sheet); Excel computes
them when the file is opened.
"""
import argparse
import csv
import json
import re
import subprocess
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlparse

HERE = Path(__file__).parent


class F(str):
    """A formula this script writes on purpose. Any other cell that starts
    with "=" holds third-party text (ad copy, page names, hypotheses) and is
    forced to plain text before saving, so it can never run as a formula."""

try:
    from openpyxl import Workbook
    from openpyxl.comments import Comment
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter
except ImportError:
    sys.exit("openpyxl is required for the Excel export. Install it with: pip install openpyxl")


def load_i18n(lang: str):
    """Tables of i18n_uk.json (the same file i18n.js reads) or None for Russian."""
    if lang != "uk":
        return None
    t = json.loads((HERE / "i18n_uk.json").read_text(encoding="utf-8"))
    t["fragments"] = sorted(t["fragments"], key=lambda p: -len(p[0]))
    t["patterns"] = [(re.compile(p), r) for p, r in t["patterns"]]
    return t


def tr(text, t):
    """Our own text in Ukrainian; a text that is not ours (an ad, a page name) is returned unchanged. Port of i18n.js trText."""
    if not t or not isinstance(text, str) or not text.strip():
        return text
    core = text.strip()
    lead, trail = text[:len(text) - len(text.lstrip())], text[len(text.rstrip()):]
    if core in t["exact"]:
        return lead + t["exact"][core] + trail
    if ", " in core and all(x in t["exact"] for x in core.split(", ")):
        return lead + ", ".join(t["exact"][x] for x in core.split(", ")) + trail
    for rx, rp in t["patterns"]:
        if rx.search(core):
            return lead + rx.sub(rp, core) + trail
    if not any(len(ru) >= 12 and ru in text for ru, _ in t["fragments"]):
        return text
    out = text
    for ru, uk in t["fragments"]:
        out = out.replace(ru, uk)
    for a, b in t.get("after", []):
        out = out.replace(a, b)
    return out


def load_report(folder: Path):
    try:
        res = subprocess.run(["node", str(HERE / "report.js"), str(folder)], capture_output=True, encoding="utf-8", timeout=120)
        if res.returncode == 0 and res.stdout.strip():
            data = json.loads(res.stdout)
            return (data["report"], data["doors"], data["meta"], data.get("query_stats", []), data.get("warnings", []), data.get("eu"), data.get("visuals"),
                    data.get("next_steps", []), data.get("query_match"))
        print("warning: report.js failed, using report.json:", res.stderr.strip(), file=sys.stderr)
    except FileNotFoundError:
        print("warning: node not found, using report.json (door column will be empty)", file=sys.stderr)
    rp = folder / "report.json"
    if not rp.exists():
        sys.exit("No node and no report.json: cannot build the report.")
    meta = json.loads((folder / "run.json").read_text(encoding="utf-8")) if (folder / "run.json").exists() else {}
    return json.loads(rp.read_text(encoding="utf-8")), {}, meta, [], [], None, None, [], None


def days_shown(r, run_dt) -> int:
    """Days an ad was shown: until the stop date for a stopped ad, until the collection date otherwise."""
    start = datetime.strptime(r["start"], "%Y-%m-%d")
    if r.get("active") == "false" and r.get("end"):
        return (datetime.strptime(r["end"], "%Y-%m-%d") - start).days
    return (run_dt - start).days


def domain(u: str) -> str:
    try:
        x = urlparse(u)
        if x.hostname and x.hostname.endswith("facebook.com") and parse_qs(x.query).get("u"):
            x = urlparse(parse_qs(x.query)["u"][0])
        h = x.hostname or ""
        for p in ("www.", "l.", "m."):
            if h.startswith(p):
                h = h[len(p):]
        return h
    except Exception:
        return ""


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):  # cp1252 consoles cannot print Cyrillic (python -I ignores PYTHONIOENCODING)
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="Export an ads snapshot folder to Excel.")
    ap.add_argument("folder", help="snapshot folder with ads.csv (e.g. out/ecom-dropship-us/2026-09-30)")
    ap.add_argument("--out", help="output .xlsx path (default: <folder>/report.xlsx)")
    ap.add_argument("--lang", choices=("ru", "uk"), default="ru", help="language of the sheets, headers and notes of the report (ru by default); texts of ads and page names are never translated")
    args = ap.parse_args()
    i18n = load_i18n(args.lang)
    folder = Path(args.folder)
    if not (folder / "ads.csv").exists():
        sys.exit(f"No ads.csv in {folder}")
    out_path = Path(args.out) if args.out else folder / "report.xlsx"

    report, doors, meta, query_stats, warnings, eu, visuals, next_steps, query_match = load_report(folder)
    with open(folder / "ads.csv", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    # curation.json (hand-checked list of competitors) was applied by report.js: drop the same advertisers here
    curation = meta.get("curation") or {}
    dropped = set(curation.get("excluded_pages", []))
    if dropped:
        rows = [r for r in rows if r["page"] not in dropped]
    types = curation.get("types", {})
    # the button in the report language by its type (the raw text is in the language of the browser that collected the ads)
    cta_labels = meta.get("cta_labels") or {}
    cta_of = lambda r: cta_labels.get((r.get("cta_type") or "").upper()) or r.get("cta") or "(нет)"
    ts = meta.get("ts") or (folder / "ads.csv").stat().st_mtime
    run_dt = datetime.fromtimestamp(ts, tz=timezone.utc).replace(tzinfo=None)

    FONT = "Arial"
    f_base, f_bold = Font(name=FONT, size=10), Font(name=FONT, size=10, bold=True)
    f_head = Font(name=FONT, size=10, bold=True, color="FFFFFF")
    f_title = Font(name=FONT, size=14, bold=True)
    f_note = Font(name=FONT, size=9, italic=True, color="595959")
    f_link = Font(name=FONT, size=10, color="0563C1", underline="single")
    fill_head = PatternFill("solid", fgColor="1F3864")
    fill_sec = PatternFill("solid", fgColor="D9E1F2")

    def header(ws, row, titles, widths=None):
        for i, t in enumerate(titles, 1):
            c = ws.cell(row=row, column=i, value=t)
            c.font, c.fill = f_head, fill_head
            c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        for i, w in enumerate(widths or [], 1):
            ws.column_dimensions[get_column_letter(i)].width = w

    own_formulas = set()  # (sheet, row, column) of the formulas written via F()

    def put(ws, row, values):
        for c, v in enumerate(values, 1):
            if isinstance(v, str) and not isinstance(v, F):
                v = v.encode("utf-8", "replace").decode("utf-8")  # a lone surrogate (half an emoji) would stop the save
            ws.cell(row=row, column=c, value=v).font = f_base
            if isinstance(v, F):
                own_formulas.add((ws.title, row, c))

    wb = Workbook()

    # ---- Ads ----
    wa = wb.active
    wa.title = "Объявления"
    cols = ["ID", "Ссылка на объявление", "Страница", "Начало показа", "Дней на дату сбора", "Формат", "Вариантов", "CTA",
            "Дверь", "Домен", "Платформы", "Запрос", "Заголовок", "Текст"]
    widths = [18, 34, 30, 13, 12, 12, 10, 16, 20, 26, 26, 22, 40, 90]
    extra = bool(rows) and "cta_type" in rows[0]  # columns added in v0.12.4; older ads.csv files lack them
    if extra:
        cols += ["Тип кнопки", "Подпись ссылки", "Создано ИИ (пометка Meta)"]
        widths += [18, 28, 16]
    status_cols = bool(rows) and "end" in rows[0]  # added with stopped ads (v0.13.0)
    if status_cols:
        cols += ["Статус", "Остановлено"]
        widths += [13, 13]
    media_cols = bool(rows) and "image_url" in rows[0]  # added in v0.13.4: links to the picture and the video
    if media_cols:
        cols += ["Картинка", "Видео"]
        widths += [11, 9]
    media_start = len(cols) - 1  # 1-based column of "Картинка" when media_cols
    if query_match is not None:  # presets with a products block: the Library matches any word of a query
        cols += ["Слова запроса в тексте"]
        widths += [14]
    header(wa, 1, cols, widths)
    for i, r in enumerate(rows, 2):
        start = datetime.strptime(r["start"], "%Y-%m-%d")
        url = "https://www.facebook.com/ads/library/?id=" + r["id"]
        values = [r["id"], url, r["page"], start, days_shown(r, run_dt), r["fmt"] or "?", int(r["variants"] or 1),
                  cta_of(r), doors.get(r["id"], ""), domain(r["link"]), r["platforms"].replace("|", ", "),
                  r["kws"], r["title"], r["body"]]
        if extra:
            values += [r.get("cta_type", ""), r.get("caption", ""), {"true": "да", "false": "нет"}.get(r.get("ai_made", ""), "")]
        if status_cols:
            values += ["остановлено" if r.get("active") == "false" else "активно", r.get("end", "")]
        shown = {"image": r.get("image_url", "") if media_cols else "", "video": r.get("video_url", "") if media_cols else ""}
        shown = {k: v for k, v in shown.items() if v.lower().startswith(("http://", "https://"))}  # only real web links
        if media_cols:
            values += ["превью" if shown.get("video") and shown.get("image") else "картинка" if shown.get("image") else None,
                       "видео" if shown.get("video") else None]
        if query_match is not None:
            values += [{True: "да", False: "нет"}.get(query_match.get(r["id"]), "")]
        put(wa, i, values)
        for offset, key in ((0, "image"), (1, "video")):
            if key in shown:
                cell = wa.cell(row=i, column=media_start + offset)
                cell.hyperlink = shown[key]
                cell.font = f_link
        wa.cell(row=i, column=2).hyperlink = url
        wa.cell(row=i, column=2).font = f_link
        wa.cell(row=i, column=4).number_format = "yyyy-mm-dd"
    last_ad = len(rows) + 1
    if media_cols:
        note = Comment(
            "Ссылки на картинки и видео выдаёт CDN Meta с подписью: они действуют ограниченное время (обычно дни). "
            "Нужное открой или скачай сразу; потом ссылка перестанет работать, а объявление останется доступным по колонке «Ссылка на объявление».",
            "meta-ads-niche-report")
        note.width, note.height = 320, 120
        wa.cell(row=1, column=media_start).comment = note
    wa.freeze_panes = "D2"
    wa.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{last_ad}"
    wa.row_dimensions[1].height = 30

    # ---- Advertisers ----
    local_set, platform_set = set(report.get("local_pages", [])), set(report.get("platform_pages", []))
    stores = defaultdict(list)
    for g in report.get("store_groups", []):
        for p in g["pages"]:
            stores[p].append(g["site"])
    clustered = defaultdict(int)
    for cl in report.get("creative_clusters", []):
        for p in cl["pages"]:
            clustered[p] += 1
    by_page = defaultdict(list)
    for r in rows:
        by_page[r["page"]].append(r)
    age_of = lambda a: days_shown(a, run_dt)
    page_rows = []
    for page, ads in by_page.items():
        ages = [age_of(a) for a in ads]
        oldest = max(ads, key=age_of)
        page_rows.append((page, len(ads), max(ages), min(ages), max(int(a["variants"] or 1) for a in ads),
                          ", ".join(f"{k} {v}" if v > 1 else k for k, v in Counter(a["fmt"] or "?" for a in ads).most_common()),
                          ", ".join(sorted({doors.get(a["id"], "") for a in ads} - {""})),
                          ", ".join(sorted({domain(a["link"]) for a in ads if domain(a["link"])})),
                          "да" if page in local_set else "", "да" if page in platform_set else "",
                          "; ".join(stores.get(page, [])), clustered.get(page, 0) or "",
                          "https://www.facebook.com/ads/library/?id=" + oldest["id"]))
    page_rows.sort(key=lambda x: (-x[1], -x[2]))
    wp = wb.create_sheet("Рекламодатели")
    pcols = ["Страница", "Объявлений", "Самое старое, дней", "Самое свежее, дней", "Макс. вариантов", "Форматы", "Двери", "Сайты",
             "Локальный", "Платформа", "Общий сайт с другими страницами", "Копии креативов на др. страницах", "Пример объявления"]
    pwidths = [38, 11, 12, 12, 11, 22, 26, 36, 10, 10, 34, 14, 40]
    likes = {}
    for r in rows:
        if r.get("page_likes", "").isdigit():
            likes[r["page"]] = max(likes.get(r["page"], 0), int(r["page_likes"]))
    if likes:
        pcols.append("Подписчиков страницы")
        pwidths.append(14)
    if types:
        pcols.append("Тип (ручная разметка)")
        pwidths.append(34)
    header(wp, 1, pcols, pwidths)
    for i, pr in enumerate(page_rows, 2):
        vals = list(pr)
        if likes:
            vals.append(likes.get(pr[0]))
        if types:
            vals.append(types.get(pr[0], ""))
        vals[1] = F(f"=COUNTIF('Объявления'!$C$2:$C${last_ad},A{i})")
        put(wp, i, vals)
        wp.cell(row=i, column=13).hyperlink = pr[-1]
        wp.cell(row=i, column=13).font = f_link
    last_page = len(page_rows) + 1
    wp.freeze_panes = "B2"
    wp.auto_filter.ref = f"A1:{get_column_letter(len(pcols))}{last_page}"
    wp.row_dimensions[1].height = 45

    # ---- EU reach and audience (only when eu_details.py was run) ----
    if eu and eu.get("ads"):
        we = wb.create_sheet("ЕС охват и аудитория")
        we.cell(row=1, column=1, value=("Данные Meta только для объявлений, показанных в ЕС. Охват это люди по каждому объявлению; сумма по объявлениям одного рекламодателя "
                                        "считает пересекающихся людей дважды (верхняя граница). Возраст и пол охваченных это фактический состав, таргетинг это настройки рекламодателя.")).font = f_note
        header(we, 3, ["Страница", "Объявл. с данными", "Охват, сумма", "Охват, макс.", "Возраст таргетинга", "Пол", "Страны таргетинга", "Главная возрастная группа", "Плательщик ≠ бенефициар"], [38, 12, 13, 13, 14, 14, 36, 14, 22])
        payer_note = Comment("Сколько объявлений оплачивает не тот, в чью пользу реклама (агентство, сеть страниц). Имена плательщика и бенефициара не сохраняются: это могут быть частные лица.", "meta-ads-niche-report")
        payer_note.width, payer_note.height = 300, 90
        we.cell(row=3, column=9).comment = payer_note
        r0 = 4
        for p in eu["per_page"]:
            put(we, r0, [p["page"], p["ads"], p["reach_sum"], p["reach_max"], f'{p["age_min"]}-{p["age_max"]}' if p["age_min"] is not None else "",
                         ", ".join(p["genders"]), ", ".join(p["countries"]), p["top_age_range"], f'{p.get("payer_differs", 0)} из {p["ads"]}'])
            r0 += 1
        r0 += 1
        we.cell(row=r0, column=1, value="По объявлениям").font = f_bold
        r0 += 1
        for i, t in enumerate(["Страница", "Охват", "Возраст таргетинга", "Пол таргетинга", "Главная группа", "Её доля", "Женщин среди охваченных", "Плательщик ≠ бенефициар", "Ссылка"], 1):
            c = we.cell(row=r0, column=i, value=t)
            c.font, c.fill = f_head, fill_head
        r0 += 1
        for a in eu["per_ad"]:
            put(we, r0, [a["page"], a["reach"], f'{a["age_min"]}-{a["age_max"]}' if a["age_min"] is not None else "", a["gender"], a["top_age_range"],
                         a["top_age_share"], a["female_share"], {True: "да", False: "нет"}.get(a.get("payer_differs"), ""), a["url"]])
            we.cell(row=r0, column=9).hyperlink = a["url"]
            we.cell(row=r0, column=9).font = f_link
            for col in (6, 7):
                we.cell(row=r0, column=col).number_format = "0%"
            r0 += 1
        r0 += 1
        we.cell(row=r0, column=1, value="Возраст охваченных, все объявления").font = f_bold
        r0 += 1
        for k, v in eu["overall"]["age_share"].items():
            put(we, r0, [k, v])
            we.cell(row=r0, column=2).number_format = "0%"
            r0 += 1
        we.freeze_panes = "A4"

    # ---- Stopped ads (only when the run asked for them) ----
    stopped = report.get("stopped") or {}
    if stopped.get("ads"):
        wsd = wb.create_sheet("Остановленные")
        header(wsd, 1, ["Страница", "Дней показа", "Вариантов", "Формат", "Дверь", "Текст (начало)", "Ссылка"], [36, 11, 11, 12, 20, 90, 44])
        for i, t in enumerate(stopped.get("top", []), 2):
            put(wsd, i, [t["page"], t["run_days"], t["variants"], t["fmt"], t["door"], t["text"], t["url"]])
            wsd.cell(row=i, column=7).hyperlink = t["url"]
            wsd.cell(row=i, column=7).font = f_link
        wsd.cell(row=len(stopped.get("top", [])) + 3, column=1, value=(
            f"Остановлено {stopped['ads']} объявл. от {stopped['advertisers']} рекламодателей; медиана показа {stopped['median_run_days']} дн.; "
            f"{stopped['short_lived']} остановлено меньше чем за 2 недели (похоже на тест, который не сработал). Долгий показ до остановки не значит, что объявление работало.")).font = f_note
        wsd.freeze_panes = "A2"
        sv = report.get("survival") or {}
        if sv.get("eligible"):
            r0 = len(stopped.get("top", [])) + 5
            wsd.cell(row=r0, column=1, value=(
                f"Что пробовали и бросили: из {sv['eligible']} объявлений, запущенных не позже чем за {sv['days']} дней до среза, "
                f"остановлено быстрее чем за {sv['days']} дней: {sv['killed']} ({round(100 * sv['rate'])}%). Группа из 1-2 рекламодателей это их привычка, а не вывод о нише.")).font = f_note
            header(wsd, r0 + 1, ["Показатель", "Значение", "Объявл.", "Остановлено быстро", "Доля, %", "Рекламодателей"])
            k = r0 + 2
            for label, key in (("Формат", "by_format"), ("Дверь", "by_door"), ("Хук", "by_hook")):
                for g in sv.get(key, []):
                    put(wsd, k, [label, g["value"], g["ads"], g["killed"], round(100 * g["rate"]), g["advertisers"]])
                    k += 1

    # ---- How much of the market the queries saw, how firm the shares are ----
    cp, rb = report.get("completeness"), report.get("robustness")
    if (cp and cp.get("queries")) or (rb and rb.get("shares")):
        wr = wb.create_sheet("Устойчивость")
        k = 1
        if cp and cp.get("queries"):
            unit = "конкурентов" if cp.get("unit") == "competitors" else "рекламодателей"
            lines = [f"Запросов: {cp['queries']}, найдено {unit}: {cp['advertisers']}; только одним запросом: {cp['found_by_one_query']}, двумя: {cp['found_by_two_queries']}."]
            if cp.get("estimated_total"):
                lines.append(f"Оценка Chao2 (нижняя граница числа рекламодателей, которых можно найти такими запросами): ~{cp['estimated_total']}, найдено ~{round(100 * cp['share_seen'])}%. "
                             "Оценка честна для запросов-синонимов одного товара; если запросы про разные услуги, каждый ищет свой рынок и число завышено.")
            if cp.get("library"):
                lb = cp["library"]
                lines.append(f"Meta показывает по {lb['queries']} запросам ~{lb['library_ads']} объявлений, собрано {lb['collected_ads']} ({round(100 * lb['share'])}%).")
            for t in lines:
                wr.cell(row=k, column=1, value=t).font = f_note
                k += 1
            k += 1
        if rb and rb.get("shares"):
            metric = {"door": "Дверь", "format": "Формат", "hook": "Хук"}
            disp = bool(rb.get("disputed_advertisers"))
            header(wr, k, ["Показатель", "Значение", "Рекламодателей", "Доля, %", "95% интервал, от", "95% интервал, до"] + (["Со спорными, %"] if disp else []), [16, 30, 15, 10, 16, 16] + ([15] if disp else []))
            for s in rb["shares"]:
                k += 1
                put(wr, k, [metric.get(s["metric"], s["metric"]), s["value"], s["advertisers"], round(100 * s["share"]), round(100 * s["low"]), round(100 * s["high"])] + ([round(100 * s["with_disputed"])] if disp else []))
            k += 2
            wr.cell(row=k, column=1, value=(
                f"Доля рекламодателей ({rb['advertisers']}) и 95% интервал по 1000 случайным выборкам рекламодателей: широкий интервал значит, что вывод держится на нескольких рекламодателях.")).font = f_note
            ld = rb.get("leader")
            if ld and ld.get("changes"):
                k += 2
                wr.cell(row=k, column=1, value=f"Доли по объявлениям с самым крупным рекламодателем и без него ({round(100 * ld['share'])}% объявлений выборки). Если доля сильно меняется, она описывает его, а не нишу.").font = f_note
                k += 1
                put(wr, k, ["Рекламодатель", ld["page"]])
                k += 1
                header(wr, k, ["Показатель", "Значение", "С ним, %", "Без него, %"])
                for c in ld["changes"]:
                    k += 1
                    put(wr, k, [metric.get(c["metric"], c["metric"]), c["value"], round(100 * c["with"]), round(100 * c["without"])])

    # ---- Two stages: ads in the keyword search vs all ads of each competitor (--pages-of) ----
    sf = report.get("search_vs_full") or {}
    if sf.get("pages"):
        wf = wb.create_sheet("Поиск и полный сбор")
        wf.cell(row=1, column=1, value=(
            f"Собрано целиком конкурентов: {sf['collected']} из {sf['competitors']}. Объявлений у них в поиске: {sf['search_ads']}, всего: {sf['full_ads']}. "
            "Хуки, двери, форматы, долгожители и кампании посчитаны по полному сбору; запросы и полнота выборки по поиску.")).font = f_note
        header(wf, 3, ["Страница", "В поиске", "Всего", "Активных", "Во сколько раз больше", "Собран целиком"], [36, 11, 10, 11, 20, 18])
        for i, p in enumerate(sf["pages"], 4):
            put(wf, i, [p["page"], p["search_ads"], p["full_ads"] if p["collected"] else None, p["full_active"] if p["collected"] else None,
                        p["ratio"], ("да" if p["full_ads"] else "нет активных") if p["collected"] else "только поиск"])
        wf.freeze_panes = "A4"

    # ---- Effort: live campaigns times placements, not budget ----
    ef = report.get("effort") or {}
    if len(ef.get("top") or []) >= 2:
        wfx = wb.create_sheet("Усилия")
        header(wfx, 1, ["Страница", "Кампаний", "Объявл.", "Площадки", "Индекс", "Доля индекса, %", "Доля объявлений, %", "Дней кампаний"], [36, 11, 10, 40, 10, 15, 17, 14])
        for i, e in enumerate(ef["top"], 2):
            put(wfx, i, [e["page"], e["campaigns_live"], e["ads_live"], ", ".join(p.replace("_", " ").title() for p in e["placements"]), e["score"], round(100 * e["share"]), round(100 * e["ads_share"]), e["campaign_days"]])
        wfx.cell(row=len(ef["top"]) + 3, column=1, value=(
            "Индекс: работающие кампании (копии одного объявления это одна кампания), умноженные на площадки, где каждая идёт. "
            "Бюджет Библиотека вне ЕС не показывает: это способ сравнить рекламодателей, а не деньги.")).font = f_note
        wfx.freeze_panes = "A2"

    # ---- Longrun ----
    wl = wb.create_sheet("Долгожители")
    header(wl, 1, ["Страница", "Дней", "Формат", "Вариантов", "Дверь", "Текст (начало)", "Ссылка"], [36, 9, 12, 11, 20, 90, 44])
    for i, l in enumerate(report.get("longrun", []), 2):
        put(wl, i, [l["page"], l["days"], l["fmt"], l["variants"], l["door"], l["text"], l["url"]])
        wl.cell(row=i, column=7).hyperlink = l["url"]
        wl.cell(row=i, column=7).font = f_link
    wl.cell(row=len(report.get("longrun", [])) + 3, column=1,
            value="Ранжирование: по числу вариантов креатива, потом по возрасту; не больше 2 объявлений на страницу; у онлайн-пресетов локальные бизнесы и платформы исключены.").font = f_note
    wl.freeze_panes = "A2"

    # ---- Fresh launches (ads younger than a week) ----
    fresh = report.get("fresh") or {}
    if fresh.get("ads"):
        wf = wb.create_sheet("Свежие")
        header(wf, 1, ["Страница", "Дней", "Формат", "Вариантов", "CTA", "Дверь", "Хуки", "Текст (начало)", "Ссылка"], [36, 7, 12, 11, 18, 20, 30, 80, 44])
        for i, t in enumerate(fresh.get("top", []), 2):
            put(wf, i, [t["page"], t["days"], t["fmt"], t["variants"], t["cta"], t["door"], ", ".join(t["hooks"]), t["text"], t["url"]])
            wf.cell(row=i, column=9).hyperlink = t["url"]
            wf.cell(row=i, column=9).font = f_link
        bursts = ", ".join(f"{b['page']} ({b['ads']})" for b in fresh.get("bursts", []))
        wf.cell(row=len(fresh.get("top", [])) + 3, column=1, value=(
            f"Младше {fresh['days']} дней: {fresh['ads']} объявл. у {fresh['advertisers']} рекламодателей. Это то, что конкуренты тестируют сейчас; "
            "молодое объявление ещё не доказало, что работает. Не больше 2 на страницу."
            + (f" Запустили пачку (3+): {bursts}." if bursts else ""))).font = f_note
        wf.freeze_panes = "A2"

    # ---- Disputed advertisers (curation.json "disputed") ----
    disputed = (meta.get("curation") or {}).get("disputed") or []
    if disputed:
        wdi = wb.create_sheet("Спорные")
        header(wdi, 1, ["Страница", "Объявлений", "Активных", "Почему спорный", "Пример текста"], [44, 12, 12, 60, 80])
        for i, d in enumerate(disputed, 2):
            put(wdi, i, [d["page"], d["ads"], d["active"], d["why"], d["sample"]])
        wdi.cell(row=len(disputed) + 3, column=1, value=(
            "По объявлениям не определить, конкурент ли это. В цифры отчёта эти рекламодатели не вошли (curation.json, ключ disputed); решение за вами.")).font = f_note
        wdi.freeze_panes = "A2"

    # ---- Instagram profiles the ads lead to, and the links of their bios (profiles.json, written by profiles.js) ----
    pf = report.get("profile_funnel") or {}
    if pf.get("profiles"):
        status_ru = {"ok": "ссылки есть", "no_links": "ссылок нет", "private": "закрытый профиль", "not_found": "профиля нет",
                     "login_wall": "не открылся без входа", "unchecked": "не проверено"}
        wig = wb.create_sheet("Профили Instagram")
        header(wig, 1, ["Профиль", "Рекламодатель", "Объявлений", "Шапка", "Проверено", "Ссылки из шапки", "Дальше", "Заметка"], [40, 36, 12, 22, 12, 60, 30, 40])
        for i, p in enumerate(pf.get("list", []), 2):
            # bio links are third-party: plain text (put() keeps them out of formulas), no hyperlink; only our profile URL is a link
            put(wig, i, [p["url"], ", ".join(p["pages"]), p["ads"], status_ru.get(p["status"], p["status"]), p["checked"],
                         "\n".join(l["url"] for l in p["links"]), ", ".join(p["next"]), p["note"]])
            wig.cell(row=i, column=1).hyperlink = p["url"]
            wig.cell(row=i, column=1).font = f_link
        nb = ", ".join(f"{k} {v}" for k, v in (pf.get("next_by_advertiser") or {}).items())
        wig.cell(row=len(pf.get("list", [])) + 3, column=1, value=(
            f"Рекламодателей, чья реклама ведёт в профиль Instagram: {pf['advertisers']} (объявлений: {pf['ads']}). Проверено профилей: {pf['checked']}, всего профилей: {pf['profiles']}"
            ". Воронка часто идёт дальше по ссылке в шапке (Telegram, закрытая группа, сайт, мультиссылка). Шапка читается на дату проверки."
            + (f" Дальше после профиля (рекламодателей): {nb}." if nb else ""))).font = f_note
        wig.freeze_panes = "A2"

    # ---- Analyst's conclusions (analysis.md next to ads.csv): the text of the plan or the proposal, one paragraph per row ----
    analysis_path = folder / "analysis.md"
    if analysis_path.exists():
        wan = wb.create_sheet("Выводы")
        wan.column_dimensions["A"].width = 120
        n = 1
        for line in analysis_path.read_text(encoding="utf-8", errors="replace")[:200000].splitlines():
            if not line.strip():
                continue
            text = line.strip().lstrip("#").strip() if line.lstrip().startswith("#") else line.strip()
            c = wan.cell(row=n, column=1, value=text)
            c.font = f_bold if line.lstrip().startswith("#") else f_base
            c.alignment = Alignment(wrap_text=True, vertical="top")
            n += 1

    # ---- Early products (presets with a "products" block) ----
    prods = report.get("products") or {}
    if prods.get("top"):
        wpr = wb.create_sheet("Продукты")
        crit = prods["criteria"]
        header(wpr, 1, ["Продукт", "Проблема (одной фразой, вручную)", "Подходит", "Магазинов", "Дней (старейшее)", "Активных объявл.", "Вариантов", "Запущено за 7 дн.",
                        "Цена в рекламе, $", "Объявления", "Магазины", "Красные флаги / почему нет", "Вес, габариты (вручную)", "Ссылка на поставщика (вручную)", "Закупка, $ (вручную)",
                        "Почему рано и выиграет (вручную)"],
               [34, 30, 12, 10, 12, 12, 11, 12, 14, 52, 44, 40, 22, 30, 16, 40])
        for i, p in enumerate(prods["top"], 2):
            price = p.get("price")
            shown = ("$%g" % price["min"] if price["min"] == price["max"] else "$%g-%g" % (price["min"], price["max"])) if price else ""
            put(wpr, i, [p["name"], "", "сильный" if p.get("strong") else "подходит" if p.get("early") else "нет", p["stores"], p["oldest_days"], p["ads"], p["variants"], p["fresh_ads"],
                         shown, "  ".join(p["ad_urls"]), "  ".join(p["store_urls"]), "; ".join(p["red_flags"] or p["reasons"]) + (("; осторожно: " + p["caution"]) if p.get("caution") else ""), "", "", None, ""])
            for col, key in ((10, "ad_urls"), (11, "store_urls")):
                if p[key] and str(p[key][0]).lower().startswith(("http://", "https://")):  # a link from an ad: web links only
                    wpr.cell(row=i, column=col).hyperlink = p[key][0]
                    wpr.cell(row=i, column=col).font = f_link
        wpr.cell(row=len(prods["top"]) + 3, column=1, value=(
            f"Критерии: самое старое объявление {crit['min_days']}-{crit['max_days']} дней, магазинов не больше {crit['max_stores']}, "
            f"цена в рекламе от ${crit['min_price']:g} (если цены в рекламе нет, смотри сайт), без красных флагов. «Сильный» = подходит и есть новые варианты или запуск за неделю. "
            "Продукт = группа объявлений с одним Shopify-товаром в ссылке или одним текстом. Просмотров и лайков в Библиотеке Meta для коммерческой рекламы нет. "
            "Пустые колонки заполняются вручную; патент и габариты проверяй до закупки.")).font = f_note
        wpr.freeze_panes = "A2"
        excl = prods.get("excluded_pages") or []
        if excl:
            wex = wb.create_sheet("Вне ниши")
            header(wex, 1, ["Страница", "Объявлений", "С красным флагом", "Причины"], [44, 12, 16, 70])
            for i, e in enumerate(excl, 2):
                put(wex, i, [e["page"], e["ads"], e["flagged_ads"], "; ".join(e["flags"])])
            wex.cell(row=len(excl) + 3, column=1, value=(
                "Страницы, у которых красный флаг пресета в названии или в трети объявлений. Они не попадают в долгожители, свежие запуски, образцы и продукты. "
                "Флаги грубые (слова, не смысл): просмотри список и, если страница исключена зря, скажи об этом.")).font = f_note
            wex.freeze_panes = "A2"

    # ---- Creatives (only when fetch_creatives.py was run) ----
    if visuals and visuals.get("items"):
        try:
            import PIL  # noqa: F401  (openpyxl embeds pictures through Pillow)
            from openpyxl.drawing.image import Image as XLImage
        except ImportError:
            XLImage = None
        wv = wb.create_sheet("Креативы")
        wv.cell(row=1, column=1, value=(
            f"Что изображено на креативах: скачано {visuals['downloaded']}, размечено {visuals['labeled']} у {visuals['advertisers']} рекламодателей. "
            "Видео оценены только по кадру-превью. Сводка по тегам на листе «Сводка»; сила сигнала считается по рекламодателям, как у хуков.")).font = f_note
        tf = visuals.get("tag_fields", [])
        vcols = ["Миниатюра", "Страница", "Вид", "Дней", "Долгожитель"] + [t["label"] for t in tf] + ["Заметка", "Объявление", "Файл"]
        header(wv, 3, vcols, [34 if any(g.get("video") for g in visuals["items"]) else 18, 30, 14, 8, 11] + [16] * len(tf) + [40, 13, 30])
        root = folder.resolve()
        kind_names = {"image": "картинка", "carousel": "карусель", "video_preview": "кадр видео"}
        for i, g in enumerate(visuals["items"], 4):
            names = g.get("tag_names") or {}
            gv = g.get("video")
            kind = f"видео {round(gv['duration'])} с" + (f", {gv['aspect']}" if gv.get("aspect") else "") if gv else kind_names.get(g["kind"], g["kind"])
            put(wv, i, [None, g["page"], kind, g["days"], "да" if g["long_running"] else ""]
                + [names.get(t["field"], "") for t in tf] + [g.get("notes", "") if g.get("tags") else "не размечено", "объявление", (g.get("files") or [""])[0]])
            for c in range(6, len(vcols) - 1):
                wv.cell(row=i, column=c).alignment = Alignment(wrap_text=True, vertical="top")
            wv.cell(row=i, column=len(vcols) - 1).hyperlink = g["url"]
            wv.cell(row=i, column=len(vcols) - 1).font = f_link
            if XLImage is None:
                continue
            for rel in (g.get("thumbs") or [])[:1] + (g.get("files") or [])[:1]:
                p = (folder / rel).resolve()
                if not p.is_relative_to(root) or not p.is_file() or p.suffix.lower() not in (".jpg", ".jpeg", ".png", ".gif"):
                    continue  # stay inside the snapshot folder
                try:
                    img = XLImage(str(p))
                except Exception:
                    continue
                w = 240 if gv else 120  # a storyboard is wide
                img.height, img.width = max(1, round(img.height * w / max(1, img.width))), w
                img.anchor = f"A{i}"
                wv.add_image(img)
                wv.row_dimensions[i].height = max(wv.row_dimensions[i].height or 15, img.height * 0.75 + 4)
                break
        wv.freeze_panes = "C4"

    # ---- Networks ----
    wn = wb.create_sheet("Сети страниц")
    wn.cell(row=1, column=1, value="Один и тот же текст объявления на разных страницах").font = f_bold
    header(wn, 2, ["Текст (начало)", "Страниц", "Объявлений", "Самое старое, дней", "Страницы"], [70, 10, 11, 14, 90])
    r0 = 3
    for cl in report.get("creative_clusters", []):
        put(wn, r0, [cl["text"], len(cl["pages"]), cl["ads"], cl["oldest_days"], "; ".join(cl["pages"])])
        r0 += 1
    r0 += 1
    wn.cell(row=r0, column=1, value="Разные страницы, ведущие на один сайт").font = f_bold
    r0 += 1
    for i, t in enumerate(["Сайт", "Страниц", "", "", "Страницы"], 1):
        c = wn.cell(row=r0, column=i, value=t)
        c.font, c.fill = f_head, fill_head
    r0 += 1
    for g in report.get("store_groups", []):
        put(wn, r0, [g["site"], len(g["pages"]), None, None, "; ".join(g["pages"])])
        r0 += 1

    # ---- Queries: which ones find competitors ----
    if query_stats:
        curated = any(q.get("relevant_advertisers") is not None for q in query_stats)
        wq = wb.create_sheet("Запросы")
        has_lib = any(q.get("library_count") for q in query_stats)  # the Library's own "~N results" (newer snapshots only)
        qcols = ["Запрос", "Объявлений", "Рекламодателей"] + (["Из них конкуренты (после ручной проверки)"] if curated else []) + (["Meta показывает", "Собрано, %"] if has_lib else []) + ["Лимит Meta"]
        header(wq, 1, qcols, [36, 12, 15] + ([20] if curated else []) + ([16, 12] if has_lib else []) + [14])
        for i, q in enumerate(query_stats, 2):
            lib = [q.get("library_count"), round(100 * q["coverage"]) if q.get("coverage") is not None else None] if has_lib else []
            put(wq, i, [q["query"], q["ads"], q["advertisers"]] + ([q["relevant_advertisers"]] if curated else []) + lib + ["да" if q.get("rate_limited") else ""])
        wq.cell(row=len(query_stats) + 3, column=1, value=(
            "Лимит Meta: подгрузка следующих страниц отклонена, по запросу только первая партия (~30 объявлений). "
            "Запросы с нулём рекламодателей или без конкурентов стоит заменить.")).font = f_note
        wq.freeze_panes = "A2"

    # ---- Changes (only if compare.js was run) ----
    diff_path = folder / "diff.json"
    if diff_path.exists():
        d = json.loads(diff_path.read_text(encoding="utf-8"))
        wc = wb.create_sheet("Изменения")
        wc.column_dimensions["A"].width = 34
        for col, w in zip("BCDEF", (12, 12, 12, 70, 44)):
            wc.column_dimensions[col].width = w
        wc["A1"] = f"Сравнение с предыдущим срезом ({d['interval_days']} дн.)"
        wc["A1"].font = f_bold
        summary = [("Объявлений раньше → сейчас", f"{d['prev_ads']} → {d['curr_ads']}"), ("Пережили", d["survived"]),
                   ("Новых", d["new_ads"]["count"]),
                   ("Пропало из выдачи", d["stopped"]["count"]), ("…из них уверенно остановлены", d["stopped"]["high_confidence"]),
                   ("Молодых тестов (<30 дн.) пропало", f"{d['young_tests']['gone']} из {d['young_tests']['ads']}")]
        for i, (k, v) in enumerate(summary, 3):
            put(wc, i, [k, v])
        r0 = 3 + len(summary) + 1
        wc.cell(row=r0 - 1, column=1, value="Пропавшее объявление уверенно остановлено, только если его запрос перезапущен и вернул <90 объявлений; иначе оно могло выпасть из топа выдачи.").font = f_note

        def table(title, cols_, rows_):
            nonlocal r0
            wc.cell(row=r0, column=1, value=title).font = f_bold
            r0 += 1
            for i, t in enumerate(cols_, 1):
                c = wc.cell(row=r0, column=i, value=t)
                c.font, c.fill = f_head, fill_head
            r0 += 1
            for row_ in rows_:
                put(wc, r0, row_)
                r0 += 1
            r0 += 1

        table("Пропало из выдачи", ["Страница", "Уверенность", "Дней к 1-му срезу", "Вариантов", "Текст", "Ссылка"],
              [[s["page"], s["confidence"], s["age_at_prev"], s["variants"], s["text"], s["url"]] for s in d["stopped"]["top"]])
        table("Масштабируются (больше вариантов креатива)", ["Страница", "Было", "Стало", "", "", "Ссылка"],
              [[s["page"], s["variants_prev"], s["variants_curr"], None, None, s["url"]] for s in d["scaling"]])
        table("Новые объявления (с самыми большими сериями)", ["Страница", "Вариантов", "", "", "Текст", "Ссылка"],
              [[s["page"], s["variants"], None, None, s["text"], s["url"]] for s in d["new_ads"]["top"]])
        table("Новые страницы", ["Страница", "Объявлений"], [[p["page"], p["ads"]] for p in d["pages"]["new"]])
        table("Страницы, которые пропали", ["Страница"], [[p] for p in d["pages"]["gone"]])
        table("Страницы, выросшие на 3+ объявления", ["Страница", "Было", "Стало"], [[p["page"], p["prev"], p["curr"]] for p in d["pages"]["grew"]])

    # ---- Hypotheses (only if Claude saved hypotheses.json next to the snapshot) ----
    hyp_path = folder / "hypotheses.json"
    if hyp_path.exists():
        hyps = json.loads(hyp_path.read_text(encoding="utf-8"))
        wh = wb.create_sheet("Гипотезы")
        hcols = [("name", "Название", 26), ("signal_strength", "Сила сигнала", 22), ("angle", "Угол", 34), ("evidence", "Свидетельство из данных", 44),
                 ("headline", "Заголовок", 30), ("primary_text", "Основной текст", 60), ("cta", "CTA", 14),
                 ("destination", "Куда ведёт", 28), ("format", "Формат креатива", 34), ("test", "Что тестируем", 30),
                 ("metric", "Метрика", 20), ("risk", "Риски по политикам", 34), ("confirm_with_client", "Подтвердить у клиента", 34), ("lint", "Автопроверка", 60)]
        lint_path = folder / "hypotheses_lint.json"
        lint = {}
        if lint_path.exists():
            for r in json.loads(lint_path.read_text(encoding="utf-8")).get("results", []):
                lint[r["name"]] = "\n".join(f'[{f["severity"]}] {f["message"]}' for f in r["findings"] if f["severity"] != "info")
        header(wh, 1, [h[1] for h in hcols], [h[2] for h in hcols])
        for i, h in enumerate(hyps, 2):
            for c, (key, _, _) in enumerate(hcols, 1):
                v = lint.get(h.get("name"), "") if key == "lint" else h.get(key, "")
                cell = wh.cell(row=i, column=c, value="; ".join(map(str, v)) if isinstance(v, list) else v)
                cell.font = f_base
                cell.alignment = Alignment(wrap_text=True, vertical="top")
        wh.freeze_panes = "B2"
        wh.row_dimensions[1].height = 30

    # ---- Test plan (only if plan_tests.js was run) ----
    plan_path = folder / "test_plan.json"
    if plan_path.exists():
        tp = json.loads(plan_path.read_text(encoding="utf-8"))
        wt = wb.create_sheet("План тестов")
        header(wt, 1, ["#", "Гипотеза", "Балл", "Сила сигнала", "Факт клиента", "Трудоёмкость", "Тип переменной", "Блокеры"], [5, 60, 8, 14, 14, 13, 16, 60])
        for i, r in enumerate(tp["ranked"], 2):
            put(wt, i, [r["rank"], r["name"], r["score"], r["evidence_strength"], r["fit"], r["effort"], r["variable_type"], "; ".join(r["blockers"])])
        r0 = len(tp["ranked"]) + 4
        for i, t in enumerate(["Раунд", "Тесты (параллельно)", "Бюджет"], 1):
            c = wt.cell(row=r0, column=i, value=t)
            c.font, c.fill = f_head, fill_head
        for rd in tp["plan"]["rounds"]:
            r0 += 1
            put(wt, r0, [rd["round"], "; ".join(f'{t["name"]} ({t["variable_type"]})' for t in rd["tests"]), rd["budget"]])
        a = tp["plan"]["assumptions"]
        r0 += 2
        wt.cell(row=r0, column=1, value=(
            f"Допущения: {a['variants_per_test']} варианта на тест, {a['events_per_variant']} событий оптимизации на вариант (ориентир Meta для фазы обучения, проверь), "
            f"не меньше {a['min_days_per_round']} дней на раунд, целевой CPA {a['target_cpa'] if a['target_cpa'] is not None else 'неизвестен (добавь target_cpa в client.json)'}. "
            "Балл = сила сигнала × готовность / трудоёмкость: он упорядочивает работу, а не предсказывает результат.")).font = f_note
        wt.freeze_panes = "A2"

    # ---- Summary ----
    ws = wb.create_sheet("Сводка", 0)
    for col, w in zip("ABCD", (44, 14, 12, 60)):
        ws.column_dimensions[col].width = w
    title = meta.get("preset_title") or meta.get("preset") or "Срез Ads Library"
    ws["A1"], ws["A1"].font = f"Ads Library: {title}", f_title
    queries = meta.get("queries") or sorted({k for r in rows for k in r["kws"].split("; ") if k})
    ws["A2"] = f"Дата сбора: {run_dt:%Y-%m-%d}. Страна: {meta.get('country', '?')}. Запросов: {len(queries)}."
    ws["A3"] = "Снимок на дату сбора: библиотека отдаёт до ~120 объявлений на запрос (верх выдачи по охвату), это не весь рынок."
    ws["A2"].font = ws["A3"].font = f_note
    ws["A4"] = "Запросы: " + " | ".join(queries)
    ws["A4"].font = f_note
    if curation:
        ws["A5"] = (f"Проверено вручную (curation.json): убрано {curation.get('excluded_ads', 0)} объявл. от "
                    f"{len(curation.get('excluded_pages', []))} рекламодателей как не конкурентов, осталось {curation.get('kept_pages', 0)}."
                    + (" " + curation["notes"] if curation.get("notes") else ""))
        ws["A5"].font = f_note
    row = 6
    if warnings:
        ws.cell(row=row, column=1, value="Предупреждения").font = f_bold
        row += 1
        for w in warnings:
            c = ws.cell(row=row, column=1, value="• " + w["message"])
            c.font = f_note
            row += 1
        row += 1
    if next_steps:
        ws.cell(row=row, column=1, value="Что ещё можно сделать (выводы ниже на эти шаги не опираются)").font = f_bold
        row += 1
        for s in next_steps:
            mark = " [срочно]" if s.get("urgent") else ""
            need = f" ({s['needs']})" if s.get("needs") else ""
            ws.cell(row=row, column=1, value=f"• {s['title']}{mark}{need}: {s['why']} {s['how']}").font = f_note
            row += 1
        row += 1

    def section(t):
        nonlocal row
        for c in range(1, 4):
            ws.cell(row=row, column=c).fill = fill_sec
        ws.cell(row=row, column=1, value=t).font = f_bold
        ws.cell(row=row, column=2, value="Кол-во").font = f_bold
        ws.cell(row=row, column=3, value="Доля").font = f_bold
        row += 1

    rng = lambda col: f"'Объявления'!${col}$2:${col}${last_ad}"
    section("Общее")
    put(ws, row, ["Объявлений", F(f"=COUNTA({rng('A')})")])
    total = f"$B${row}"
    row += 1
    put(ws, row, ["Рекламодателей (страниц)", F(f"=COUNTA('Рекламодатели'!$A$2:$A${last_page})")])
    row += 1
    put(ws, row, ["Из них с одним объявлением", F(f"=COUNTIF('Рекламодатели'!$B$2:$B${last_page},1)"), F(f"=B{row}/B{row-1}")])
    ws.cell(row=row, column=3).number_format = "0%"
    row += 2

    def block(t, col, items):
        nonlocal row
        section(t)
        for label in items:
            put(ws, row, [label, F(f"=COUNTIF({rng(col)},A{row})"), F(f"=B{row}/{total}")])
            ws.cell(row=row, column=3).number_format = "0%"
            row += 1
        row += 1

    block("Формат", "F", [k for k, _ in Counter(r["fmt"] or "?" for r in rows).most_common()])
    block("Дверь (куда ведёт)", "I", [k for k, _ in Counter(doors.get(r["id"], "") for r in rows).most_common() if k])
    block("CTA (топ-8)", "H", [k for k, _ in Counter(cta_of(r) for r in rows).most_common(8)])
    section("Возраст объявления")
    for label, lo, hi in [("меньше 7 дней", 0, 6), ("7–30 дней", 7, 29), ("30–90 дней", 30, 89), ("90–365 дней", 90, 364), ("больше 365 дней", 365, 100000)]:
        put(ws, row, [label, F(f'=COUNTIFS({rng("E")},">={lo}",{rng("E")},"<={hi}")'), F(f"=B{row}/{total}")])
        ws.cell(row=row, column=3).number_format = "0%"
        row += 1
    row += 1
    section("Хуки (по regex, значения из отчёта)")
    ws.cell(row=row - 1, column=4, value="Если слова хука входят в запросы, цифра круговая.").font = f_note
    for k, v in sorted(report.get("hook_freq", {}).items(), key=lambda kv: -kv[1]):
        put(ws, row, [k, v, F(f"=B{row}/{total}")])
        ws.cell(row=row, column=3).number_format = "0%"
        row += 1
    row += 1
    if visuals and visuals.get("fields"):
        section(f"Что на креативах (размечено {visuals['labeled']} у {visuals['advertisers']} рекламодателей)")
        ws.cell(row=row - 1, column=4, value="Доля среди размеченных; рекламодатели и сила сигнала: weak = привычка одного-двух, не тренд.").font = f_note
        for f in visuals["fields"]:
            ws.cell(row=row, column=1, value=f["label"]).font = f_bold
            row += 1
            for x in f["values"]:
                put(ws, row, ["   " + x["name"], x["creatives"], x["share"], f"{x['advertisers']} рекл." + (f" · {x['strength']}" if x.get("strength") else "") + (f" · долгожителей {x['long_running']}" if x["long_running"] else "")])
                ws.cell(row=row, column=3).number_format = "0%"
                row += 1
        vs = visuals.get("videos") or {}
        if vs.get("analysed"):
            ws.cell(row=row, column=1, value=f"Видео разобрано по кадрам: {vs['analysed']}").font = f_bold
            row += 1
            for label, d in (("Длина, с", vs.get("durations", {})), ("Ориентация", vs.get("aspects", {}))):
                for k, n in d.items():
                    put(ws, row, [f"   {label}: {k}", n])
                    row += 1
        row += 1
    pr = report.get("prices")
    if pr:
        section(f"Цены ({pr.get('currency') or 'валюта не определена: задай currency в niche.json'}, только объявления с ценой в тексте)")
        for label, key in [("Объявлений с ценой", "ads_with_price"), ("Минимум", "min"), ("Медиана", "median"), ("Максимум", "max"),
                           ("Упоминаний «% off»", "pct_off_mentions"), ("Медианная скидка, %", "median_pct_off")]:
            put(ws, row, [label, pr.get(key)])
            row += 1
    ws.sheet_view.showGridLines = False
    for sheet in wb:
        for cells in sheet.iter_rows():
            for c in cells:
                if c.data_type == "f" and (sheet.title, c.row, c.column) not in own_formulas:
                    c.data_type = "s"  # third-party text that starts with "="
    if i18n:  # Ukrainian: our own headers, labels and notes; formulas keep working because the sheet names inside them are renamed too
        renames = {sh.title: tr(sh.title, i18n) for sh in wb if tr(sh.title, i18n) != sh.title}
        for sheet in wb:
            for cells in sheet.iter_rows():
                for c in cells:
                    if c.data_type == "f" and isinstance(c.value, str):
                        for old, new in renames.items():
                            c.value = c.value.replace(f"'{old}'!", f"'{new}'!")
                    elif c.data_type == "s" and isinstance(c.value, str):
                        new = tr(c.value, i18n)
                        if new != c.value:  # assigning a value makes openpyxl re-detect "=..." as a formula: write only our own text, and as text
                            c.value = new
                            c.data_type = "s"
        for sheet in wb:
            if sheet.title in renames:
                sheet.title = renames[sheet.title]
    wb.calculation.fullCalcOnLoad = True
    try:
        wb.save(out_path)
    except PermissionError:  # the file is open in Excel: keep the work under another name instead of failing
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        out_path = Path(out_path).with_name(f"{Path(out_path).stem}-{stamp}{Path(out_path).suffix}")
        wb.save(out_path)
        print(f"The target file is open in another program (Excel?), saved under another name: {out_path}")
    print(f"Saved: {out_path} ({len(rows)} ads, {len(page_rows)} advertisers)")


if __name__ == "__main__":
    main()
