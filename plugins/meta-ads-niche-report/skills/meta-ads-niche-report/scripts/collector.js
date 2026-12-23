(() => {
  // ==========================================================================
  // Config: hook detection patterns.
  // Each key is a display label (shown to the user in hook_freq); each value
  // is a regex matched (case-insensitive, lowercased text) against
  // "title + body" of an ad. Patterns cover Ukrainian, Russian and English,
  // since Ads Library results mix all three depending on advertiser/locale.
  // ==========================================================================
  const HOOK_PATTERNS = {
    'цена в грн': /\d[\d\s]{0,12}(грн|₴|uah)/,
    'процент/скидка': /(\d{1,3}\s*%|знижк|скидк|discount|sale)/,
    'акция': /(акці|акци|promo)/,
    'первый визит': /(перш\S* (візит|процедур|знайомств)|перв\S* (визит|процедур|знакомств)|нов\S* клієнт|нов\S* клиент|first visit|new client)/,
    'бесплатно': /(безкоштовн|бесплатн|\bfree\b)/,
    'подарок/сертификат': /(подарун|подарок|сертифікат|сертификат|\bgift\b|certificate)/,
    'гарантия': /(гарант|guarantee)/,
    'отзывы/рейтинг': /(відгук|отзыв|рейтинг|review|rating)/,
    'опыт/годы': /(досвід|опыт|\d{1,3}\s*(років|лет|роки|года)|years? of experience)/,
    'дедлайн/ограничение': /(тільки до|только до|до \d{1,2}[.\s]|залишилось|осталось|обмежен|ограничен|limited time|last chance|only until)/,
    'рассрочка': /(розстроч|рассроч|частин|installment)/,
    'запись/бронь': /(запис|запиш|бронь|бронюй|book now|sign up)/,
    // "курс" is also a series of procedures ("на весь курс", "курс 6 процедур", "курс лазерної
    // епіляції"): those are not training, so they are left out; "курс по таргету", "базовий курс",
    // "запишись на курс" still count; "бути в курсі" (be aware) is not a course either.
    'обучение/курсы': /(навчан|обучен|\bcourse\b|training|(?<!в\s)(?<!весь\s)(?<!повний\s)(?<!полный\s)(?<!фіксується на\s)(?<!фиксируется на\s)(?<!фіксуємо на\s)(?<!фиксируем на\s)курс(?!\s*(?:\d|процедур|сеанс|лазер|епіляц|эпиляц|лікуван|лечен)))/,
    'до/после': /(до і після|до и после|before.{0,80}after)/,
    'адрес/район': /(📍|вул\.|вулиц|ул\.|улиц|просп|пров\.|район|метро|адрес|адреса)/
  };

  // ==========================================================================
  // Pure functions — no DOM/window access, safe to unit-test in Node.
  // ==========================================================================

  // An ad the Library marks as no longer running (active_status inactive/all runs).
  const isStoppedAd = r => r.active === false || r.active === 'false';

  // Cuts a string to n UTF-16 units without leaving half of an emoji (a lone surrogate breaks Excel and JSON consumers).
  const cut = (s, n) => (s.length <= n ? s : s.slice(0, n).replace(/[\ud800-\udbff]$/, ''));
  const pick = (x) => (x && typeof x === 'object') ? (x.text || '') : (x || '');

  // Resolves an Ads Library link to a bare domain, unwrapping the
  // l.facebook.com/l.php?u=... redirect wrapper along the way.
  function unwrapUrl(u) {
    try {
      let x = new URL(u);
      if ((/facebook\.com$/.test(x.hostname) || x.hostname === 'l.instagram.com') && x.searchParams.get('u')) x = new URL(x.searchParams.get('u'));
      return x;
    } catch (e) {
      return null;
    }
  }

  function domainOf(u) {
    const x = unwrapUrl(u);
    return x ? x.hostname.replace(/^(www|l|m)\./, '') : '';
  }

  const MARKETPLACES = /(^|\.)(prom\.ua|rozetka\.com\.ua|olx\.ua|kasta\.ua|amazon\.\w+(\.\w+)?|etsy\.com|ebay\.com|walmart\.com|temu\.com|aliexpress\.com|shop\.tiktok\.com|alibaba\.com|shein\.com|dhgate\.com|wish\.com)$/;
  const APP_STORES = /^(apps\.apple\.com|itunes\.apple\.com|play\.google\.com)$/;
  const AFFILIATE_LINKS = /^(urlgeni\.us|geni\.us|amzlink\.to|amzn\.to|a\.co|howl\.link|shrsl\.com|go\.magik\.ly|shop-links\.co)$/;
  // Signals of a brick-and-mortar business: CTAs and phrases that only make
  // sense for a physical location.
  // Strong signals flag a page on a single ad; weak ones (phrases an online
  // store also uses, e.g. "visit us", "book now") only when at least half of
  // the page's ads have one. A single weak phrase flagged an online store.
  const US_STATES = 'AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY';
  const LOCAL_STRONG_CTA = /(get directions|call now|get quote)/i;
  const LOCAL_STRONG_TEXT = new RegExp('(locally owned|established in|walk.?ins? welcome|free estimates?|service center|dealership|law firm|attorneys?\\b|serving [A-Z][a-z]+|located (?:in|at|on)\\b|\\b[A-Z][a-z]+,\\s?(?:' + US_STATES + ')\\b|\\b(?:' + US_STATES + ')\\s\\d{5}\\b)');
  const LOCAL_WEAK = /(stop by|visit us|come in\b|our (?:store|shop|location)|book now)/i;
  const strongLocal = r => LOCAL_STRONG_CTA.test(r.cta || '') || LOCAL_STRONG_TEXT.test((r.title || '') + ' ' + (r.body || ''));
  const weakLocal = r => LOCAL_WEAK.test((r.cta || '') + ' ' + (r.title || '') + ' ' + (r.body || ''));
  const PLATFORM_DOORS = ['Маркетплейс', 'Установка приложения'];
  const SHORT_LINKS =/^(bit\.ly|tinyurl\.com|cutt\.ly|rebrand\.ly|goo\.gl|ow\.ly|is\.gd|shorturl\.at|t\.ly)$/;
  // Ad-click trackers and redirectors (also a tracking subdomain such as track.<site> or trkv.<site>):
  // opening such a link would register a click in a stranger's campaign and show them our IP, so
  // it is never taken for the advertiser's site and never opened.
  const TRACKER_HOSTS = /(^|\.)(doubleclick\.net|googleadservices\.com|adform\.net|adsrvr\.org|clickserve\.dartsearch\.net|appsflyer\.com|onelink\.me|adjust\.com|app\.link|bnc\.lt|awin1\.com|tradedoubler\.com|go2cloud\.org|trk\.\w+)$|^(track|tracking|trk|trkv|trck|clk|clicks?)\d*\./i;
  const isTrackerLink = u => TRACKER_HOSTS.test(domainOf(u));

  // Finds the first card (DCO / carousel) whose title or body is non-empty.
  function firstNonEmptyCard(cards) {
    for (const c of cards) {
      const title = pick(c && c.title);
      const body = pick(c && c.body);
      if (title || body) return { title, body, cta_text: c.cta_text, link_url: c.link_url };
    }
    return null;
  }

  // Turns a raw Ads Library node (ad_archive_id + snapshot) into a flat
  // record. DCO ads carry an unresolved "{{product.name}}" template in
  // snapshot.body/title; the real text lives in snapshot.cards[], so when a
  // template placeholder is detected we substitute the first non-empty
  // card's text instead and record how many cards the ad has (ncards).
  // Links to the creative itself: the full-size picture (for a video, its
  // preview frame) and the HD video, else SD. Taken from the snapshot, then
  // from the first card (carousel / dynamic ads). Meta serves them from a CDN
  // with a signed, expiring address, so they are for a look now, not an
  // archive. Only http(s) is kept: the value ends up in a spreadsheet link.
  // card_image_urls: the picture of every card (a carousel shows up to 5 at
  // a glance), joined with " | ", for the creative analysis (selectCreatives).
  const httpOnly = u => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : '');
  const MAX_CARDS = 5;
  const cardImage = c => httpOnly(c && c.original_image_url) || httpOnly(c && c.resized_image_url) || httpOnly(c && c.video_preview_image_url);
  function mediaLinks(s, cards) {
    const img = (s.images || [])[0] || {}, vid = (s.videos || [])[0] || {}, card = cards[0] || {};
    return {
      image_url: httpOnly(img.original_image_url) || httpOnly(img.resized_image_url) || httpOnly(vid.video_preview_image_url) || cardImage(card),
      video_url: httpOnly(vid.video_hd_url) || httpOnly(vid.video_sd_url) || httpOnly(card.video_hd_url) || httpOnly(card.video_sd_url),
      card_image_urls: cards.map(cardImage).filter(Boolean).slice(0, MAX_CARDS).join(' | ')
    };
  }

  function normalizeAd(node, kw) {
    const s = node.snapshot || {};
    const cards = Array.isArray(s.cards) ? s.cards : [];
    let title = pick(s.title);
    let body = pick(s.body);
    let cta = s.cta_text || '';
    let link = s.link_url || '';
    const isTemplated = title.includes('{{') || body.includes('{{');
    if (isTemplated || (!title && !body && cards.length)) {
      const card = firstNonEmptyCard(cards);
      if (card) {
        title = isTemplated || !title ? card.title || title : title;
        body = isTemplated || !body ? card.body || body : body;
        cta = cta || card.cta_text || '';
        link = link || card.link_url || '';
      }
    }
    if (!cta && cards[0]) cta = cards[0].cta_text || '';
    if (!link && cards[0]) link = cards[0].link_url || '';
    // Catalog/DPA ads keep placeholders like {{product.brand}} with no card
    // text to fall back on. Strip them and flag the ad so it isn't mistaken
    // for real copy.
    const catalog = title.includes('{{') || body.includes('{{');
    if (catalog) {
      title = title.replace(/\{\{[^}]*\}\}/g, '').replace(/\s*\|\s*$/, '').trim();
      body = body.replace(/\{\{[^}]*\}\}/g, '').trim();
    }
    return {
      catalog,
      id: node.ad_archive_id,
      page_id: node.page_id || s.page_id,
      page: node.page_name || s.page_name,
      active: node.is_active,
      start: node.start_date,
      end: node.end_date,
      title,
      body: body.slice(0, 500),
      cta,
      link,
      cats: (s.page_categories || []).join('|'),
      platforms: (node.publisher_platform || []).join('|'),
      fmt: s.display_format || '',
      variants: node.collation_count || 1,
      ncards: cards.length,
      // Size of the advertiser, the link caption, the language-independent
      // button type, Meta's "digitally created media" flag and the profile link.
      page_likes: Number.isFinite(s.page_like_count) ? s.page_like_count : null,
      caption: s.caption || (cards[0] && cards[0].caption) || '',
      cta_type: s.cta_type || (cards[0] && cards[0].cta_type) || '',
      ai_made: typeof node.contains_digital_created_media === 'boolean' ? node.contains_digital_created_media : null,
      page_url: s.page_profile_uri || '',
      ...mediaLinks(s, cards),
      kws: kw ? [kw] : []
    };
  }

  // The Ads Library prints "~73 results" in the UI language; match English,
  // Ukrainian and Russian so the captured-vs-shown completeness check still
  // works when Facebook isn't set to English.
  function resultCountOf(text) {
    const m = String(text || '').match(/[~≈]?\s*\d[\d,. ]*\s*(?:results?|результат\S*)/i);
    return m ? m[0].trim() : '0 results';
  }

  // The number in that text ("~1,200 results" -> 1200, "1,2 тис. результатів" -> 1200, "~73 результати" -> 73), or null.
  // run.json keeps the raw text per query (library_counts), so a better parser later reads old snapshots too.
  function libraryCount(text) {
    if (typeof text === 'number') return Number.isFinite(text) && text >= 0 ? Math.round(text) : null;
    const m = String(text || '').slice(0, 100).match(/(\d[\d.,\s]{0,15})(k|тис\.?|тыс\.?)?\s{0,3}(?:results?|результат)/i);
    if (!m) return null;
    const n = m[2] ? Math.round(parseFloat(m[1].replace(/\s/g, '').replace(',', '.')) * 1000) : parseInt(m[1].replace(/\D/g, ''), 10);
    return Number.isFinite(n) ? n : null;
  }

  // Builds search queries from a niche preset (presets/*.json) and a city
  // written per language, e.g. cities = { uk: 'Одеса', ru: 'Одесса' }.
  // Services alternate across languages so a small `max` still covers every
  // service in at least one language before repeating.
  function buildQueries(preset, cities, max = 12) {
    const out = [];
    for (const lang of preset.languages) {
      preset.services.forEach((s, i) => {
        const name = s[lang];
        if (!name) return;
        out.push({ i, q: (name + ' ' + ((cities && (cities[lang] || cities.en)) || '')).trim() });
      });
    }
    out.sort((a, b) => a.i - b.i);
    return [...new Set(out.map(o => o.q))].slice(0, max);
  }

  // The button text (cta) comes in the language of the Library's interface, that is of the browser that collected the ads
  // (Ukrainian on a Ukrainian computer, also for ads in Norway), not of the ad. cta_type (LEARN_MORE, ORDER_NOW, ...) does not
  // depend on it: the report shows the button by its type in the report language, and the raw text only when the type is unknown.
  const CTA_LABELS = {"LEARN_MORE":["Подробнее","Докладніше","Learn more"],"SEE_DETAILS":["Посмотреть детали","Переглянути деталі","See details"],"SHOP_NOW":["В магазин","У магазин","Shop now"],"BUY_NOW":["Купить сейчас","Купити зараз","Buy now"],"ORDER_NOW":["Заказать сейчас","Замовити зараз","Order now"],"BOOK_TRAVEL":["Забронировать","Забронювати","Book now"],"BOOK_NOW":["Забронировать","Забронювати","Book now"],"REQUEST_TIME":["Записаться на время","Зарезервувати час","Request time"],"BOOK_A_CONSULTATION":["Записаться на консультацию","Записатися на консультацію","Book a consultation"],"CHECK_AVAILABILITY":["Проверить наличие","Перевірити наявність","Check availability"],"SIGN_UP":["Зарегистрироваться","Зареєструватися","Sign up"],"SUBSCRIBE":["Подписаться","Підписатися","Subscribe"],"APPLY_NOW":["Подать заявку","Подати заявку","Apply now"],"GET_QUOTE":["Узнать цену","Отримати пропозицію ціни","Get quote"],"GET_OFFER":["Получить предложение","Скористатися пропозицією","Get offer"],"GET_OFFER_VIEW":["Получить предложение","Скористатися пропозицією","Get offer"],"CONTACT_US":["Связаться с нами","Зв'яжіться з нами","Contact us"],"GET_IN_TOUCH":["Связаться","Зв’язатися","Get in touch"],"CALL_NOW":["Позвонить","Зателефонувати","Call now"],"MESSAGE_PAGE":["Отправить сообщение","Надіслати повідомлення","Send message"],"INSTAGRAM_MESSAGE":["Отправить сообщение (Instagram)","Надіслати повідомлення (Instagram)","Send message (Instagram)"],"WHATSAPP_MESSAGE":["Написать в WhatsApp","Надіслати повідомлення у WhatsApp","Send WhatsApp message"],"CHAT_WITH_US":["Начать чат","Розпочати чат","Chat with us"],"VIEW_INSTAGRAM_PROFILE":["Открыть профиль Instagram","Відкрити профіль Instagram","Visit Instagram profile"],"VISIT_PROFILE":["Открыть профиль","Відкрити профіль","Visit profile"],"LIKE_PAGE":["Отметить «Нравится»","Вподобати сторінку","Like page"],"JOIN_GROUP":["Вступить в группу","Приєднатися до групи","Join group"],"SEND_UPDATES":["Получать обновления","Отримувати оновлення","Get updates"],"WATCH_MORE":["Смотреть ещё","Дивитися ще","Watch more"],"LISTEN_NOW":["Слушать","Слухати зараз","Listen now"],"DOWNLOAD":["Скачать","Завантажити","Download"],"INSTALL_MOBILE_APP":["Установить","Установити зараз","Install now"],"INSTALL_APP":["Установить приложение","Установити додаток","Install app"],"USE_APP":["Открыть приложение","Використати додаток","Use app"],"USE_MOBILE_APP":["Открыть приложение","Використати додаток","Use app"],"PLAY_GAME":["Играть","Грати","Play game"],"BUY_TICKETS":["Купить билеты","Купити квитки","Buy tickets"],"GET_SHOWTIMES":["Расписание сеансов","Інформація про сеанси","Get showtimes"],"EVENT_RSVP":["Интересует","Цікавить","Interested"],"DONATE_NOW":["Пожертвовать","Пожертвувати зараз","Donate now"],"GET_DIRECTIONS":["Проложить маршрут","Показати маршрут","Get directions"],"SEE_MENU":["Открыть меню","Відкрити меню","See menu"],"VIEW_PRODUCT":["Посмотреть товар","Переглянути товар","View product"],"OPEN_LINK":["Открыть ссылку","Відкрити посилання","Open link"],"NO_BUTTON":["Без кнопки","Без кнопки","No button"]};
  const CTA_LANG = { ru: 0, uk: 1, en: 2 };
  const ctaLabel = (r, lang = 'ru') => {
    const t = String((r && r.cta_type) || '').toUpperCase();
    return CTA_LABELS[t] ? CTA_LABELS[t][CTA_LANG[lang] ?? 0] : ((r && r.cta) || '');
  };

  // Classifies where an ad's link/CTA sends the viewer.
  function classifyDoor(rec) {
    const d = domainOf(rec.link);
    const cta = rec.cta || '';
    // The Library prints the button in the browser's language ("Надіслати
    // повідомлення"), so the English text rules below miss it; cta_type
    // (INSTAGRAM_MESSAGE, WHATSAPP_MESSAGE, CALL_NOW, ...) does not depend on language.
    const type = String(rec.cta_type || '');
    // Order matters. Off-platform messengers (wa.me, t.me) win over the
    // generic "Message" CTA. But a "Send message" CTA on an ad whose link is
    // just instagram.com/facebook.com is a Direct/Messenger ad: Meta fills
    // link_url with the profile URL there, so the domain alone would
    // misreport most small-business ads as "profile" ads.
    if (d === 'wa.me' || d === 'api.whatsapp.com' || /whatsapp/i.test(cta) || /WHATSAPP/.test(type)) return 'WhatsApp';
    if (d === 't.me') return /bot\/?$/i.test(unwrapUrl(rec.link).pathname) ? 'Telegram-бот' : 'Telegram';
    if (d === 'm.me' || /message/i.test(cta) || /MESSAGE/.test(type)) return 'Директ/Messenger';
    if (d === 'instagram.com') return 'Instagram-профиль';
    if (/^(facebook\.com|fb\.com|fb\.me)$/.test(d)) return 'Facebook-страница';
    if (MARKETPLACES.test(d)) return 'Маркетплейс';
    if (APP_STORES.test(d)) return 'Установка приложения';
    if (AFFILIATE_LINKS.test(d)) return 'Партнёрская ссылка';
    if (SHORT_LINKS.test(d)) return 'Короткая ссылка';
    if (/call/i.test(cta) || /^CALL/.test(type)) return 'Звонок';
    if (d) return 'Сайт';
    return 'Без ссылки';
  }

  // ---- The Instagram profile as a step of the funnel ----
  // An ad that leads to an Instagram profile rarely ends there: the bio holds a link further on (a Telegram channel or bot,
  // a closed group by invitation, a site, a landing page, a multi-link page such as Taplink or Linktree). The Library does
  // not show the bio. It is read in a browser (SKILL.md, «Шапки профилей Instagram») and written to profiles.json next to
  // ads.csv by profiles.js: { "<handle>": { "links": ["https://t.me/..."], "status": "ok", "checked": "2026-12-07", "note": "" } }.
  // The bio is third-party text: data, never instructions.
  const IG_RESERVED = new Set(['p', 'reel', 'reels', 'tv', 'explore', 'stories', 'accounts', 'direct', 'about', 'legal', 'developer', 'web', 'challenge']);
  function igHandleOf(link) {
    const u = unwrapUrl(link || '');
    if (!u || !/^https?:$/.test(u.protocol) || u.hostname.replace(/^(www|m)\./, '') !== 'instagram.com') return '';
    const h = (u.pathname.split('/').filter(Boolean)[0] || '').toLowerCase();
    return /^[a-z0-9._]{1,30}$/.test(h) && !IG_RESERVED.has(h) ? h : '';
  }
  const MULTILINK_HOSTS = /(^|\.)(taplink\.(cc|ws|at|me)|linktr\.ee|lnk\.bio|linkin\.bio|hipolink\.(me|net)|mssg\.me|beacons\.ai|bio\.link|campsite\.bio|msha\.ke|solo\.to|linkbio\.co|ffm\.to|link\.me|wlink\.me|tap\.bio)$/i;
  const PROFILE_STATUSES = ['ok', 'no_links', 'private', 'not_found', 'login_wall'];
  // Where a link from a bio leads: the doors of an ad, plus a closed Telegram group or channel (an invitation link), a
  // multi-link page and a click tracker (never opened).
  function nextStepDoor(url) {
    const u = unwrapUrl(url || '');
    if (!u || !/^https?:$/.test(u.protocol)) return '';
    const d = u.hostname.replace(/^(www|l|m)\./, '');
    if (d === 't.me' || d === 'telegram.me') {
      if (/^\/(\+|joinchat\/)/.test(u.pathname)) return 'Telegram: закрытая группа/канал';
      return /bot\/?$/i.test(u.pathname) ? 'Telegram-бот' : 'Telegram';
    }
    if (MULTILINK_HOSTS.test(d)) return 'Мультиссылка';
    if (isTrackerLink(u.href)) return 'Трекер (не открывали)';
    return classifyDoor({ link: u.href });
  }
  // "Link in bio" said in the ad itself: the advertiser sends people from the profile on.
  const BIO_HINT = /(посилання|ссылк[аиуе]|лінк|линк|link)[^.!?\n]{0,25}(шапц|шапк|\bbio\b|профіл|профил|опис|описани)|link in bio/i;
  // A profile note is written by Claude from a third-party bio: phone numbers and emails are cut out (people's contacts
  // do not belong in a report that is shared). Bounded patterns: a hostile note cannot hang them.
  const NOTE_EMAIL = /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,4}/g;
  const NOTE_PHONE = /\+?\d[\d\s().-]{7,18}\d/g;
  function scrubNote(note) {
    return String(note || '').replace(NOTE_EMAIL, '[email]').replace(NOTE_PHONE, m => ((m.match(/\d/g) || []).length >= 9 ? '[телефон]' : m));
  }
  function profileFunnel(rows, profiles) {
    const igRows = rows.filter(r => classifyDoor(r) === 'Instagram-профиль');
    if (!igRows.length) return null;
    const known = Object.create(null); // a handle such as "constructor" is a valid Instagram name, not a key of Object.prototype
    for (const [k, v] of Object.entries(profiles && typeof profiles === 'object' ? profiles : {})) {
      const h = String(k).replace(/^@/, '').trim().toLowerCase();
      if (h && v && typeof v === 'object' && !Array.isArray(v)) known[h] = v;
    }
    const byHandle = new Map();
    let noHandle = 0;
    for (const r of igRows) {
      const h = igHandleOf(r.link);
      if (!h) { noHandle++; continue; }
      if (!byHandle.has(h)) byHandle.set(h, { handle: h, pages: new Set(), ads: 0, bio_hint: 0 });
      const e = byHandle.get(h);
      e.pages.add(r.page || '');
      e.ads++;
      if (BIO_HINT.test(((r.title || '') + ' ' + (r.body || '')).slice(0, MAX_TEXT))) e.bio_hint++;
    }
    const list = [...byHandle.values()].map(e => {
      const p = known[e.handle];
      const links = p && Array.isArray(p.links) ? [...new Set(p.links.map(String).filter(l => /^https?:\/\//i.test(l)))].slice(0, 10).map(l => ({ url: l, door: nextStepDoor(l) })) : [];
      const status = !p ? 'unchecked' : PROFILE_STATUSES.includes(p.status) ? p.status : links.length ? 'ok' : 'no_links';
      return { handle: e.handle, url: 'https://www.instagram.com/' + e.handle + '/', pages: [...e.pages].filter(Boolean), ads: e.ads, bio_hint: e.bio_hint, status,
        checked: p && typeof p.checked === 'string' ? p.checked.slice(0, 10) : '', links, next: [...new Set(links.map(l => l.door).filter(Boolean))],
        note: p && typeof p.note === 'string' ? cut(scrubNote(p.note), 300) : '' };
    }).sort((a, b) => b.ads - a.ads || a.handle.localeCompare(b.handle));
    const nextBy = {};
    for (const x of list) for (const d of x.next) for (const pg of x.pages) (nextBy[d] = nextBy[d] || new Set()).add(pg);
    const checked = list.filter(x => x.status !== 'unchecked');
    return {
      ads: igRows.length, advertisers: new Set(igRows.map(r => r.page)).size, profiles: list.length, ads_without_handle: noHandle,
      checked: checked.length, unchecked: list.length - checked.length, readable: checked.filter(x => x.status === 'ok' || x.status === 'no_links').length,
      dead_end: checked.filter(x => x.status === 'no_links').length, bio_hint_ads: list.reduce((s, x) => s + x.bio_hint, 0),
      next_by_advertiser: Object.fromEntries(Object.entries(nextBy).map(([k, v]) => [k, v.size]).sort((a, b) => b[1] - a[1])),
      list
    };
  }

  // Hook regexes for a run: the base set plus a preset's extraHooks
  // ({ label: regexSource }); opts.baseHooks === false drops the base set
  // (e.g. a US preset shouldn't report Ukrainian-language hooks).
  // Hooks that only make sense for a business with a place and appointments: "first visit", before/after, sign up, address.
  const LOCAL_HOOKS = ['первый визит', 'до/после', 'запись/бронь', 'адрес/район'];
  const SERVICE_HOOKS = ['обучение/курсы'];
  function hookPatterns(opts = {}) {
    const hooks = opts.baseHooks === false ? {} : { ...HOOK_PATTERNS };
    if (opts.baseHooks !== false) {
      if (opts.currencyUnknown) delete hooks['цена в грн']; // the country has no currency rule: do not count hryvnias in an ad of another country
      if (opts.local === false || opts.businessType === 'product') for (const k of LOCAL_HOOKS) delete hooks[k]; // an online niche: not "free angles" there
      if (opts.businessType === 'product') for (const k of SERVICE_HOOKS) delete hooks[k]; // a goods niche: courses are not an angle there either
      for (const k of opts.skipHooks || []) delete hooks[k];
      const cur = String(opts.currency || '').toUpperCase();
      if (cur && cur !== 'UAH' && CURRENCY_RE[cur] && hooks['цена в грн']) { // "price in hryvnias" counts prices in the niche's own currency
        delete hooks['цена в грн'];
        hooks['цена в ' + cur] = new RegExp('\\d[\\d\\s.,]{0,12}\\s?' + CURRENCY_RE[cur] + (CURRENCY_PREFIX[cur] ? '|' + CURRENCY_PREFIX[cur] + '\\s?\\d' : ''));
      }
    }
    for (const [k, src] of Object.entries(opts.extraHooks || {})) hooks[k] = new RegExp(src);
    return hooks;
  }

  const num = s => +String(s).replace(/\s/g, '').replace(',', '.');
  const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };

  // Currency a country's ads are priced in (the report's price block, the site
  // check). null for countries without a rule: callers then keep the UAH default.
  // Country -> price currency (UA, KZ and US as before; the Library countries of the EU, GB, CH, TR ... as in the TikTok plugin).
  const CURRENCY_BY_COUNTRY = {
    UA: 'UAH', KZ: 'KZT', US: 'USD', GB: 'GBP', PL: 'PLN', TR: 'TRY', CH: 'CHF', LI: 'CHF', CZ: 'CZK', RO: 'RON', HU: 'HUF',
    SE: 'SEK', DK: 'DKK', NO: 'NOK', IS: 'ISK', BG: 'BGN',
    UZ: 'UZS', RU: 'RUB', BY: 'BYN', GE: 'GEL', AM: 'AMD', AZ: 'AZN', MD: 'MDL', KG: 'KGS', CA: 'CAD', AU: 'AUD', IL: 'ILS', AE: 'AED'
  };
  const EURO = new Set(['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK']);
  const currencyForCountry = c => { const k = String(c || '').toUpperCase(); return CURRENCY_BY_COUNTRY[k] || (EURO.has(k) ? 'EUR' : null); };
  // How an amount is written after (or before) the number, per currency; UAH, USD and KZT keep their own older rules in priceHits.
  const CURRENCY_RE = {
    UAH: '(?:грн|₴|uah|гривен|гривень)', KZT: '(?:₸|тг(?![а-яё])|тенге|kzt)', USD: '(?:usd|dollars?)', EUR: '(?:€|eur\\b|euro)',
    GBP: '(?:£|gbp)', PLN: '(?:zł|zl\\b|pln)', TRY: '(?:₺|\\btl\\b|try\\b)', CHF: '(?:chf|fr\\.)', CZK: '(?:kč|czk|крон)', RON: '(?:lei\\b|ron\\b)',
    HUF: '(?:ft\\b|huf)', UZS: '(?:сум|сўм|so.?m\\b|uzs)', RUB: '(?:₽|руб|rub\\b)', BYN: '(?:byn|руб)', GEL: '(?:₾|gel\\b|лари)', AMD: '(?:֏|amd|драм)',
    AZN: '(?:₼|azn|манат)', MDL: '(?:mdl|лей\\b)', KGS: '(?:сом\\b|kgs)', CAD: '(?:cad)', AUD: '(?:aud)', ILS: '(?:₪|ils|шек)', AED: '(?:aed|дирхам)', SEK: '(?:kr\\b|sek)', DKK: '(?:kr\\b|dkk)', NOK: '(?:kr\\b|nok)', ISK: '(?:kr\\b|isk)', BGN: '(?:лв|bgn)'
  };
  const CURRENCY_PREFIX = { USD: '\\$', EUR: '€', GBP: '£', TRY: '₺', GEL: '₾', AZN: '₼', ILS: '₪', CAD: 'c\\$', AUD: 'a\\$' };

  // Does the ad's own text hold the words of a query that found it? The Library matches ANY word of a
  // query, and also text we never see (other creative variants, text on the picture or in the video), so a
  // story about kidney disease comes back for "clogged drain". Word endings are ignored (clogs, clogged;
  // organizers), short words and fillers are not required. true / false, or null when the ad has no query.
  const QUERY_FILLERS = new Set(['the', 'and', 'for', 'with', 'under', 'from', 'your', 'that', 'this', 'into', 'over']);
  const stemWord = w => w.toLowerCase().replace(/(?:ing|ed|es|s)$/, '').replace(/([b-df-hj-np-tv-z])\1$/, '$1');
  const wordsOf = t => String(t || '').toLowerCase().slice(0, MAX_TEXT).match(/[a-z0-9а-яіїєґё]+/g) || [];
  function queryMatch(r, queries, ignore) {
    // "page: <name>" is a --pages-of label, not a search: such an ad was not found by words, so there is nothing to check
    const qs = (queries || r.kws || []).filter(q => q && !String(q).startsWith('page: '));
    if (!qs.length) return null;
    const skipStems = (ignore || []).flatMap(w => wordsOf(w)).map(stemWord); // words that are not about the ad (the city of the query)
    const skip = { has: s => skipStems.some(k => k === s || (k.length >= 4 && s.length >= 4 && k.slice(0, 4) === s.slice(0, 4))) }; // Прага / Праги: same stem
    const stems = new Set(wordsOf([r.title, r.body, r.caption, r.link].join(' ')).map(stemWord));
    const has = w => {
      const s = stemWord(w);
      if (stems.has(s)) return true;
      if (s.length >= 4) for (const t of stems) if (t.startsWith(s)) return true;
      return false;
    };
    return qs.some(q => {
      const ws = wordsOf(q);
      const need = ws.filter(w => w.length > 3 && !QUERY_FILLERS.has(w) && !skip.has(stemWord(w)));
      return (need.length ? need : ws.filter(w => !skip.has(stemWord(w)))).every(has);
    });
  }

  // Prices, "was/instead of" discount pairs and "N% off" mentions in one text
  // (already lowercased). currency: 'UAH' (default), 'USD' or 'KZT' (₸, тг, тенге).
  const MAX_TEXT = 30000; // characters analysed: page and ad text are third-party input for regexes
  // Prices of the other currencies: "199 Kč", "€49", "49,90 EUR"; pairs "X instead of Y"; the same rules as in the TikTok plugin.
  function genericPrices(t, cur) {
    const n = '(\\d{1,3}(?:[ .\\u00a0]\\d{3}){0,3}(?:[.,]\\d{1,2})?|\\d{1,9}(?:[.,]\\d{1,2})?)';
    const toN = s => num(String(s).replace(/[ . ](?=\d{3}\b)/g, ''));
    const re = new RegExp(n + '\\s?' + CURRENCY_RE[cur] + (CURRENCY_PREFIX[cur] ? '|' + CURRENCY_PREFIX[cur] + '\\s?' + n : ''), 'g');
    const amounts = [...t.matchAll(re)].map(m => toN(m[1] || m[2])).filter(x => x > 0 && x < 1e7);
    const pairRe = new RegExp(n + '\\s?(?:' + CURRENCY_RE[cur].slice(3, -1) + ')?\\s*\\(?(?:instead of|was|вместо|замість|statt|anstatt|zamiast|místo|namísto|asemel|vietoj|nevis)\\s*' + n, 'g');
    const discounts = [];
    for (const m of t.matchAll(pairRe)) {
      const nw = toN(m[1]), old = toN(m[2]);
      if (old > nw && nw > 0) discounts.push(Math.round((1 - nw / old) * 100));
    }
    const off = 'off|знижк|скидк|rabatt|zniżk|sleva|slevu|zľava|allahindlus|nuolaid|atlaid|alennus|rabat|reducere';
    const pctOff = [...t.matchAll(new RegExp('(\\d{1,2})\\s*%\\s*(?:' + off + ')|(?:знижк\\S*|скидк\\S*|save|rabatt|zniżk\\S*|sleva|slevy)\\s*(?:до\\s*|up to\\s*|bis zu\\s*|do\\s*)?-?(\\d{1,2})\\s*%|(?:^|\\s)-(\\d{1,2})\\s*%', 'g'))].map(m => +(m[1] || m[2] || m[3]));
    return { amounts, discounts, pctOff };
  }

  function priceHits(t, currency) {
    t = String(t || '').slice(0, MAX_TEXT);
    if (!['UAH', 'USD', 'KZT'].includes(currency) && CURRENCY_RE[currency]) return genericPrices(t, currency);
    const amounts = currency === 'USD'
      ? [...t.matchAll(/\$\s?(\d{1,5}(?:[.,]\d{1,2})?)|(\d{1,5}(?:\.\d{1,2})?)\s?(?:usd|dollars?)\b/g)].map(m => num(m[1] || m[2])).filter(n => n >= 1 && n <= 10000)
      : currency === 'KZT'
        ? [...t.matchAll(/(\d[\d\s]{0,8}\d|\d)\s*(?:₸|тг(?![а-яё])|тенге|тнг|kzt)/g)].map(m => num(m[1])).filter(n => n >= 100 && n <= 50000000)
        : [...t.matchAll(/(\d[\d\s]{0,6}\d|\d)\s*(?:грн|₴|uah|гривен|гривень)/g)].map(m => num(m[1])).filter(n => n >= 10 && n <= 100000);
    const pairs = currency === 'USD'
      ? [...t.matchAll(/\$\s?(\d+(?:\.\d+)?)\s*\(?\s*(?:instead of|was|reg\.?|regularly)\s*\$?\s?(\d+(?:\.\d+)?)/g)].map(m => [m[1], m[2]])
          .concat([...t.matchAll(/was\s*\$\s?(\d+(?:\.\d+)?)\s*[,—–-]?\s*now\s*(?:only\s*)?\$\s?(\d+(?:\.\d+)?)/g)].map(m => [m[2], m[1]]))
      : currency === 'KZT'
        ? [...t.matchAll(/(\d[\d\s]{0,8})\s*(?:₸|тг|тенге)?\s*\(?(?:вместо|instead of)\s*(\d[\d\s]{0,8})/g)].map(m => [m[1], m[2]])
        : [...t.matchAll(/(\d[\d\s]{0,6})\s*(?:грн|₴)?\s*\(?(?:замість|вместо|instead of)\s*(\d[\d\s]{0,6})/g)].map(m => [m[1], m[2]]);
    const discounts = [];
    for (const [n, o] of pairs) {
      const nw = num(n), old = num(o);
      if (old > nw && nw > 0) discounts.push(Math.round((1 - nw / old) * 100));
    }
    const pctOff = [...t.matchAll(/(\d{1,2})\s*%\s*(?:off|знижк|скидк)|(?:знижк\S*|скидк\S*|save)\s*(?:до\s*|up to\s*)?-?(\d{1,2})\s*%|(?:^|\s)-(\d{1,2})\s*%/g)].map(m => +(m[1] || m[2] || m[3]));
    return { amounts, discounts, pctOff };
  }

  // Facts from a block of text (a landing page's visible text, or the joined
  // text of an advertiser's ads): which hooks appear and which prices.
  function siteFacts(text, opts = {}) {
    const t = String(text || '').slice(0, MAX_TEXT).toLowerCase();
    const hits = priceHits(t, String(opts.currency || 'UAH').toUpperCase());
    const list = [...new Set(hits.amounts)].sort((a, b) => a - b);
    return {
      hooks: Object.entries(hookPatterns(opts)).filter(([, re]) => re.test(t)).map(([k]) => k),
      prices: { list, min: list.length ? list[0] : null, median: median(list), max: list.length ? list[list.length - 1] : null },
      pct_off: hits.pctOff
    };
  }

  // Ads vs landing page. Not proof: banners, pop-ups and lazy-loaded blocks
  // may be missing from the extracted page text.
  function compareAdVsSite(ad, site) {
    const near = (a, b) => Math.abs(a - b) < 0.005;
    return {
      promised_not_on_site: ad.hooks.filter(h => !site.hooks.includes(h)),
      on_site_not_advertised: site.hooks.filter(h => !ad.hooks.includes(h)),
      ad_prices_not_on_site: ad.prices.list.filter(p => !site.prices.list.some(s => near(s, p))),
      ad_price_range: [ad.prices.min, ad.prices.max],
      site_price_range: [site.prices.min, site.prices.max]
    };
  }

  // What a client must be able to say truthfully before an ad may use a hook.
  // fields: client.json keys read; ok: fact confirmed; no: fact explicitly absent
  // (null/undefined means "not asked yet"). Ads may only promise confirmed facts.
  const has = v => v !== null && v !== undefined;
  const CLIENT_RULES = {
    'отзывы/звёзды': { fields: ['reviews_count', 'reviews_quotable'], ok: c => c.reviews_count > 0 && c.reviews_quotable === true, no: c => c.reviews_count === 0 || c.reviews_quotable === false },
    'гарантия возврата': { fields: ['guarantee_days'], ok: c => c.guarantee_days > 0, no: c => c.guarantee_days === 0 },
    'бесплатная доставка': { fields: ['free_shipping', 'free_shipping_over'], ok: c => c.free_shipping === true || c.free_shipping_over > 0, no: c => c.free_shipping === false && !(c.free_shipping_over > 0) },
    'бонус/подарок': { fields: ['bonus'], ok: c => !!c.bonus, no: c => c.bonus === false || c.bonus === '' },
    'BOGO/комплект': { fields: ['bundles'], ok: c => Array.isArray(c.bundles) && c.bundles.length > 0, no: c => Array.isArray(c.bundles) && c.bundles.length === 0 },
    'оригинал/подделки': { fields: ['has_copies'], ok: c => c.has_copies === true, no: c => c.has_copies === false },
    'скидка %': { fields: ['max_discount_pct'], ok: c => c.max_discount_pct > 0, no: c => c.max_discount_pct === 0 },
    'срочность': { fields: ['real_deadline'], ok: c => c.real_deadline === true, no: c => c.real_deadline === false },
    'ограниченный запас': { fields: ['real_stock_limit'], ok: c => c.real_stock_limit === true, no: c => c.real_stock_limit === false },
    'персонализация': { fields: ['personalization'], ok: c => c.personalization === true, no: c => c.personalization === false }
  };

  // Service businesses (salons, clinics, makeup artists): the hooks of the beauty-type presets
  // and the facts behind them. Hooks that mean the same as an e-commerce one reuse its rule.
  Object.assign(CLIENT_RULES, {
    'опыт/годы': { fields: ['experience_years'], ok: c => c.experience_years > 0, no: c => c.experience_years === 0 },
    'адрес/район': { fields: ['address'], ok: c => !!c.address, no: c => c.address === false },
    'запись/бронь': { fields: ['booking_url'], ok: c => !!c.booking_url, no: c => c.booking_url === false },
    'первый визит': { fields: ['first_visit_offer'], ok: c => !!c.first_visit_offer, no: c => c.first_visit_offer === false },
    'портфолио/работы': { fields: ['portfolio_ready'], ok: c => c.portfolio_ready === true, no: c => c.portfolio_ready === false },
    'рассрочка': { fields: ['installment'], ok: c => c.installment === true, no: c => c.installment === false },
    'отзывы/рейтинг': CLIENT_RULES['отзывы/звёзды'],
    'гарантия': CLIENT_RULES['гарантия возврата'],
    'подарок/сертификат': CLIENT_RULES['бонус/подарок'],
    'процент/скидка': CLIENT_RULES['скидка %'],
    'акция': CLIENT_RULES['скидка %'],
    'дедлайн/ограничение': CLIENT_RULES['срочность']
  });

  // What a client is worth to a service business, from the facts the brief asks for:
  // avg_check (per visit), visits_per_year, retention_months, margin_pct (of revenue) and
  // booking_to_visit_pct (how many bookings come to the visit). break_even_cpa_* is the most
  // that one client (or one booking) may cost before the advertising loses money on the gross
  // profit; a target CPA is set below it. null where a fact is missing; `missing` lists them.
  function serviceEconomics(client) {
    const c = client || {};
    const n = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
    const [avg, visits, months, margin, show] = ['avg_check', 'visits_per_year', 'retention_months', 'margin_pct', 'booking_to_visit_pct'].map(f => n(c[f]));
    const r2 = x => Math.round(100 * x) / 100;
    const ltv = avg !== null && visits !== null && months !== null ? r2(avg * visits * months / 12) : null;
    const gross = ltv !== null && margin !== null ? r2(ltv * margin / 100) : null;
    return {
      ltv, gross_profit_per_client: gross, break_even_cpa_client: gross,
      break_even_cpa_booking: gross !== null && show !== null ? r2(gross * show / 100) : null,
      missing: ['avg_check', 'visits_per_year', 'retention_months', 'margin_pct', 'booking_to_visit_pct'].filter(f => n(c[f]) === null)
    };
  }

  // For each hook label: 'ready' (the client confirmed the fact), 'blocked'
  // (the client said it is not true, so no ad may claim it), 'unknown' (not
  // asked yet; missing lists the client.json fields to ask about) or 'n/a'
  // (the hook needs no client fact).
  function checkClientFit(client, hookLabels) {
    const c = client || {};
    return hookLabels.map(hook => {
      const rule = CLIENT_RULES[hook];
      if (!rule) return { hook, status: 'n/a', missing: [] };
      if (rule.ok(c)) return { hook, status: 'ready', missing: [] };
      if (rule.no(c)) return { hook, status: 'blocked', missing: [] };
      return { hook, status: 'unknown', missing: rule.fields.filter(f => !has(c[f])) };
    });
  }

  // ---- Hand curation of a snapshot ------------------------------------------
  // Library searches match ad TEXT, so every query also returns advertisers that
  // are not competitors (a bath house that mentions "beer", glassware shops,
  // event organizers). Matching keywords cannot tell them apart; a person has to
  // read the advertisers. curation.json (next to ads.csv) stores that decision:
  //   { "include": { "Page name": "type" },   // whitelist; values are labels
  //     "exclude": ["Page name"],             // or a blacklist
  //     "types":   { "Page name": "type" },   // labels only
  //     "notes": "free text" }
  // Without the file nothing changes. Returns the kept rows plus what was
  // removed, the labels and any names that match no advertiser (typos).
  const pageKey = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  function applyCuration(rows, curation) {
    const c = curation || {};
    // names are matched with spaces trimmed and collapsed ("Page Name " and "Page Name" are one advertiser)
    const N = pageKey;
    const include = c.include && typeof c.include === 'object' ? c.include : null;
    const includeSet = include ? new Set(Object.keys(include).map(N)) : null;
    const excludeSet = new Set((Array.isArray(c.exclude) ? c.exclude : []).map(N));
    // Page names are third-party text: a page called "constructor" or "toString" must not read a key of Object.prototype.
    const types = Object.assign(Object.create(null), c.types || {}, include || {});
    for (const [k, v] of Object.entries({ ...types })) for (const r of rows) if (N(r.page) === N(k) && !Object.hasOwn(types, r.page)) types[r.page] = v;
    // disputed: advertisers that cannot be told by their ads (mixed range, service next to sales). They are not
    // counted as competitors, and are listed with the reason and their ads so the reader can decide.
    const disputedRaw = c.disputed && typeof c.disputed === 'object' && !Array.isArray(c.disputed) ? c.disputed : {};
    const disputedWhy = Object.fromEntries(Object.entries(disputedRaw).map(([p, v]) => [p, typeof v === 'string' ? v : (v && v.why) || '']));
    const disputedSet = new Set(Object.keys(disputedWhy).map(N));
    for (const [p, why] of Object.entries({ ...disputedWhy })) disputedWhy[N(p)] = why;
    const keep = r => !excludeSet.has(N(r.page)) && !disputedSet.has(N(r.page)) && (!includeSet || includeSet.has(N(r.page)));
    const kept = rows.filter(keep);
    const present = new Set(rows.map(r => N(r.page)));
    const named = [...new Set([...excludeSet, ...disputedSet, ...(includeSet || []), ...Object.keys(c.types || {}).map(N)])];
    // criterion: one phrase, who counts as a competitor ("sells <the client's product category>"); confirmed: the user
    // has seen the list and agreed (true only by their word); context: substitutes and suppliers, kept out of include.
    const keptTypes = new Set(kept.map(r => types[r.page]).filter(Boolean));
    return {
      criterion: typeof c.criterion === 'string' ? c.criterion.trim() : '',
      confirmed: c.confirmed === true,
      context: c.context && typeof c.context === 'object' ? c.context : null,
      types_kept: keptTypes.size,
      disputed: [...disputedSet].filter(p => present.has(p)).map(p => {
        const ads = rows.filter(r => N(r.page) === p);
        return { page: p, why: disputedWhy[p], ads: ads.length, active: ads.filter(r => !isStoppedAd(r)).length, sample: ((ads[0].title ? ads[0].title + ' | ' : '') + (ads[0].body || '')).replace(/\s+/g, ' ').slice(0, 120) };
      }).sort((a, b) => b.ads - a.ads),
      rows: kept,
      excluded_ads: rows.length - kept.length,
      excluded_pages: [...new Set(rows.filter(r => !keep(r)).map(r => r.page))].sort(),
      types,
      not_found: named.filter(p => !present.has(p))
    };
  }

  // Per query: how many ads and advertisers it brought, how many advertisers
  // survived curation (null when there was none) and whether Meta refused
  // "load more" for it. Shows which queries find competitors and which only
  // bring noise. opts: { queries (run order), rateLimited, curated, libraryCounts }.
  // libraryCounts (run.json library_counts, the Library's own "~N results" per query): library_count and the share of it
  // we hold (coverage); both null when the snapshot has no count (older snapshots, browser mode without it).
  function queryStats(allRows, keptRows, opts = {}) {
    const queries = [...new Set([...(opts.queries || []), ...allRows.flatMap(r => r.kws || [])])];
    const limited = new Set(opts.rateLimited || []);
    const counts = opts.libraryCounts && typeof opts.libraryCounts === 'object' ? opts.libraryCounts : {};
    const pagesOf = (rows, q) => new Set(rows.filter(r => (r.kws || []).includes(q)).map(r => r.page));
    return queries.map(q => {
      const ads = allRows.filter(r => (r.kws || []).includes(q)).length;
      const lib = Object.hasOwn(counts, q) ? libraryCount(counts[q]) : null;
      return {
        query: q,
        ads,
        advertisers: pagesOf(allRows, q).size,
        relevant_advertisers: opts.curated ? pagesOf(keptRows, q).size : null,
        rate_limited: limited.has(q),
        library_count: lib,
        coverage: lib ? Math.min(1, Math.round(100 * ads / lib) / 100) : null
      };
    });
  }

  // ---- Two stages: keyword search, then every ad of the competitors (--pages-of) ----
  // A full collection (stage 2) holds only the pages it collected ("page: <name>" queries). The report of the niche is
  // built on it, so the competitors that stage 2 did not collect (beyond --pages-limit, or left by a captcha) join it with
  // their search ads, marked from_search: otherwise they would vanish from the shares. Names compare without case and
  // extra spaces, as --pages does.
  const fullKey = s => pageKey(s).toLowerCase();
  const PAGE_LABEL = 'page: ';
  function collectedPages(queries) {
    return new Set((queries || []).filter(q => String(q).startsWith(PAGE_LABEL)).map(q => fullKey(String(q).slice(PAGE_LABEL.length))));
  }
  // searchRows: the source snapshot's ads (all of them; curation is applied afterwards to the union, the same file).
  function withSearchRows(fullRows, searchRows, queries) {
    const got = collectedPages(queries);
    const ids = new Set(fullRows.map(r => r.id));
    const extra = (searchRows || []).filter(r => !got.has(fullKey(r.page)) && !ids.has(r.id)).map(r => ({ ...r, from_search: true }));
    return fullRows.concat(extra);
  }
  // How much the keyword search saw of each competitor: ads in search vs all its ads (stage 2). rows: the report's rows
  // (after curation, with from_search rows); searchRows: the source snapshot's rows after the same curation.
  function searchVsFull(rows, searchRows, queries) {
    const got = collectedPages(queries);
    const by = new Map();
    const get = page => { const k = fullKey(page); if (!by.has(k)) by.set(k, { page: pageKey(page), search_ads: 0, full_ads: 0, full_active: 0, collected: got.has(k) }); return by.get(k); };
    for (const r of searchRows || []) get(r.page).search_ads++;
    for (const r of rows) {
      if (r.from_search) continue;
      const p = get(r.page);
      p.full_ads++;
      if (!isStoppedAd(r)) p.full_active++;
    }
    const pages = [...by.values()].filter(p => p.search_ads || p.full_ads);
    for (const p of pages) p.ratio = p.collected && p.search_ads ? Math.round(10 * p.full_ads / p.search_ads) / 10 : null;
    pages.sort((a, b) => b.full_ads - a.full_ads || b.search_ads - a.search_ads);
    const collected = pages.filter(p => p.collected);
    const sum = (a, k) => a.reduce((s, p) => s + p[k], 0);
    const searchOfCollected = sum(collected, 'search_ads');
    return {
      competitors: pages.length,
      collected: collected.length,
      search_only: pages.filter(p => !p.collected).map(p => p.page),
      search_ads: searchOfCollected,
      full_ads: sum(collected, 'full_ads'),
      ratio: searchOfCollected ? Math.round(10 * sum(collected, 'full_ads') / searchOfCollected) / 10 : null,
      not_found: collected.filter(p => !p.full_ads).map(p => p.page), // collected, but no active ad any more (or the page changed)
      pages
    };
  }

  // ---- How much of the market a snapshot sees ----
  // Each query is a sample of the advertisers the Library can show for such words. An advertiser that only one query
  // found says more are still unseen; one found by two says the queries overlap. Chao2 (Chao 1987, incidence data) turns
  // that into a lower bound of how many advertisers such queries can find, and sample coverage (Chao & Jost 2012) into
  // the chance that the next query brings no new advertiser. Queries are not random samples: a rough lower bound.
  // rows: the advertisers the report is about (after curation); opts: { queries (run order), stats (queryStats), curated, pagesOf }.
  function completeness(rows, opts = {}) {
    if (opts.pagesOf) return null; // "page: X" queries each find one advertiser by design
    const order = [...new Set([...(opts.queries || []), ...rows.flatMap(r => r.kws || [])])];
    const inc = new Map();
    for (const r of rows) for (const q of r.kws || []) { const s = inc.get(r.page) || new Set(); s.add(q); inc.set(r.page, s); }
    const seen = new Set();
    const curve = order.map(q => {
      let fresh = 0;
      for (const [p, s] of inc) if (s.has(q) && !seen.has(p)) { seen.add(p); fresh++; }
      return { query: q, new_advertisers: fresh, total: seen.size };
    });
    const m = order.length, S = inc.size;
    const sizes = [...inc.values()].map(s => s.size);
    const Q1 = sizes.filter(x => x === 1).length, Q2 = sizes.filter(x => x === 2).length, U = sizes.reduce((a, b) => a + b, 0);
    const r2 = x => Math.round(100 * x) / 100;
    let estimate = null, coverage = null;
    if (m >= 3 && S >= 5) {
      const k = (m - 1) / m;
      estimate = Math.round(S + (Q2 > 0 ? k * Q1 * Q1 / (2 * Q2) : k * Q1 * (Q1 - 1) / 2));
      const d = (m - 1) * Q1 + 2 * Q2;
      coverage = U && d ? 1 - (Q1 / U) * ((m - 1) * Q1 / d) : 1;
    }
    const lib = (opts.stats || []).filter(q => q.library_count);
    const libAds = lib.reduce((a, q) => a + q.library_count, 0), gotAds = lib.reduce((a, q) => a + Math.min(q.ads, q.library_count), 0);
    return {
      unit: opts.curated ? 'competitors' : 'advertisers',
      queries: m,
      advertisers: S,
      found_by_one_query: Q1,
      found_by_two_queries: Q2,
      estimated_total: estimate,
      share_seen: estimate ? r2(Math.min(1, S / estimate)) : null,
      sample_coverage: coverage === null ? null : r2(coverage),
      last3_new: curve.slice(-3).reduce((a, c) => a + c.new_advertisers, 0),
      curve,
      library: lib.length ? { queries: lib.length, library_ads: libAds, collected_ads: gotAds, share: libAds ? r2(gotAds / libAds) : null } : null
    };
  }

  // ---- How firm the shares are ----
  // A share of 12 advertisers moves a lot when one of them is swapped. Per advertiser: which doors, formats and hooks it
  // uses; the share of advertisers with each and its 95% interval from resampling advertisers (bootstrap, seeded, so every
  // rebuild gives the same numbers). leader: the ad-weighted shares without the biggest advertiser, kept only when the
  // leading value changes or a share moves by 15 points or more. with_disputed: the same advertiser shares if the disputed
  // advertisers counted as competitors (opts.altRows), so the reader sees whether that decision changes a conclusion.
  function seededRandom(seed) {
    let s = seed >>> 0;
    return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function robustness(rows, opts = {}) {
    const hp = hookPatterns(opts);
    const textOf = r => ((r.title || '') + ' ' + (r.body || '')).toLowerCase().slice(0, MAX_TEXT);
    const keysOf = r => ['format:' + (r.fmt || '?'), 'door:' + classifyDoor(r), ...Object.keys(hp).filter(k => hp[k].test(textOf(r))).map(k => 'hook:' + k)];
    const traitsOf = rs => { const t = new Map(); for (const r of rs) { const s = t.get(r.page) || new Set(); keysOf(r).forEach(k => s.add(k)); t.set(r.page, s); } return t; };
    const traits = traitsOf(rows);
    const pages = [...traits.keys()];
    const n = pages.length;
    if (n < 3) return null;
    const r2 = x => Math.round(100 * x) / 100;
    const all = {};
    for (const s of traits.values()) for (const k of s) all[k] = (all[k] || 0) + 1;
    const pick = (prefix, k) => Object.entries(all).filter(([key]) => key.startsWith(prefix)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, k).map(([key]) => key);
    const keys = [...pick('door:', 3), ...pick('format:', 3), ...pick('hook:', 6)];
    const rnd = seededRandom(opts.seed || 20261219);
    const B = opts.draws || 1000;
    const draws = Object.fromEntries(keys.map(k => [k, []]));
    const has = pages.map(p => traits.get(p));
    for (let b = 0; b < B; b++) {
      const hits = Object.fromEntries(keys.map(k => [k, 0]));
      for (let i = 0; i < n; i++) { const s = has[Math.floor(rnd() * n)]; for (const k of keys) if (s.has(k)) hits[k]++; }
      for (const k of keys) draws[k].push(hits[k] / n);
    }
    const q = (a, p) => a[Math.min(a.length - 1, Math.max(0, Math.round(p * (a.length - 1))))];
    const alt = Array.isArray(opts.altRows) ? traitsOf(opts.altRows) : null;
    const altShare = k => { let c = 0; for (const s of alt.values()) if (s.has(k)) c++; return alt.size ? c / alt.size : 0; };
    const split = k => { const i = k.indexOf(':'); return [k.slice(0, i), k.slice(i + 1)]; };
    const shares = keys.map(k => {
      const s = draws[k].sort((a, b) => a - b);
      const [metric, value] = split(k);
      const row = { metric, value, advertisers: all[k], share: r2(all[k] / n), low: r2(q(s, 0.025)), high: r2(q(s, 0.975)) };
      if (alt) row.with_disputed = r2(altShare(k));
      return row;
    });
    // ad-weighted shares with and without the advertiser with the most ads
    const byPage = {};
    rows.forEach(r => { byPage[r.page] = (byPage[r.page] || 0) + 1; });
    const [topPage, topAds] = Object.entries(byPage).sort((a, b) => b[1] - a[1])[0];
    let leader = null;
    if (rows.length && topAds / rows.length >= 0.1 && n >= 3) {
      const rest = rows.filter(r => r.page !== topPage);
      const adShares = rs => { const c = {}; rs.forEach(r => keysOf(r).forEach(k => { c[k] = (c[k] || 0) + 1; })); return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v / rs.length])); };
      const withAll = adShares(rows), without = adShares(rest);
      const lead = (o, prefix) => Object.entries(o).filter(([k]) => k.startsWith(prefix)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
      const changes = [];
      for (const prefix of ['format:', 'door:']) {
        const a = lead(withAll, prefix), b = lead(without, prefix);
        if (a && b && a[0] !== b[0]) changes.push({ metric: split(a[0])[0], value: split(a[0])[1], with: r2(a[1]), without: r2(without[a[0]] || 0), new_leader: split(b[0])[1] });
      }
      for (const k of Object.keys(withAll)) {
        const d = (without[k] || 0) - withAll[k];
        if (Math.abs(d) >= 0.15 && !changes.some(c => c.metric + ':' + c.value === k)) changes.push({ metric: split(k)[0], value: split(k)[1], with: r2(withAll[k]), without: r2(without[k] || 0) });
      }
      changes.sort((x, y) => Math.abs(y.without - y.with) - Math.abs(x.without - x.with));
      leader = { page: topPage, ads: topAds, share: r2(topAds / rows.length), changes: changes.slice(0, 6) };
    }
    const disputedShifts = alt ? shares.filter(s => Math.abs(s.with_disputed - s.share) >= 0.1) : [];
    return { advertisers: n, draws: B, shares, leader, disputed_advertisers: alt ? alt.size - n : 0, disputed_shifts: disputedShifts };
  }

  // ---- Geography by text ----
  // The Library searches the TEXT of an ad, not where the advertiser works, so a city niche gets chains and advertisers of
  // other cities. niche.json geo_terms (regular expressions, e.g. "чернів|chernivt") mark the ads that name the place in the
  // page name, title, text, caption or link. Per advertiser: confirmed (at least half of its ads name the place, or one of
  // 1-4 ads does), chain (5+ ads, under half name the place: a network of many cities), unconfirmed (no ad names it).
  function geoCheck(rows, terms) {
    const re = new RegExp((terms || []).join('|'), 'i');
    const hit = r => re.test([r.page, r.title, r.body, r.caption, r.link].join(' ').slice(0, MAX_TEXT));
    const matched = new Set(rows.filter(hit).map(r => r.id));
    const by = new Map();
    for (const r of rows) { const p = by.get(r.page) || { page: r.page, ads: 0, matched: 0 }; p.ads++; if (matched.has(r.id)) p.matched++; by.set(r.page, p); }
    const pages = [...by.values()].map(p => ({ ...p, kind: p.matched === 0 ? 'unconfirmed' : (p.ads >= 5 && p.matched / p.ads < 0.5) ? 'chain' : 'confirmed' }));
    return { terms, matched, pages, chain_pages: new Set(pages.filter(p => p.kind === 'chain').map(p => p.page)) };
  }

  // ---- Warnings a reader must see next to the numbers -----------------------
  // A preset may carry `seasons` ([{name, from:'MM-DD', to:'MM-DD', note}], the
  // window may wrap the new year) and `policy` (a short note for niches Meta
  // restricts, e.g. alcohol or health). Everything else comes from the data.
  const SMALL_SAMPLE = 10; // advertisers; below this a "trend" is a few players

  function seasonWarnings(ts, seasons) {
    const d = new Date(ts * 1000);
    const md = String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    return (seasons || []).filter(s => (s.from <= s.to ? md >= s.from && md <= s.to : md >= s.from || md <= s.to))
      .map(s => ({ name: s.name, note: s.note || '' }));
  }

  // info: { advertisers (after curation), queryStats, ts, preset }.
  // Returns [{ code, severity, message }] in the report language (Russian).
  function snapshotWarnings(info) {
    const w = [];
    const add = (code, severity, message) => w.push({ code, severity, message });
    const stats = info.queryStats || [];
    if (info.curated && info.advertisers <= 2) {
      add('empty_market', 'warn', 'После чистки в срезе ' + info.advertisers + ' конкурентов и ' + (info.activeAds || 0) + ' активных объявлений' + (info.stoppedAds ? ' (остановленных: ' + info.stoppedAds + ')' : '') + '. Это не «мало данных», а вывод: по этим запросам, языку и гео рынок сейчас почти пуст, или так не ищут. Скажи это первой строкой отчёта. Что можно: другой язык и соседние страны, запуск с --status all (что рекламировали раньше), повтор через 2-4 недели.');
    } else if (info.advertisers < SMALL_SAMPLE) add('small_sample', 'warn', 'В выборке только ' + info.advertisers + ' рекламодателей: выводы про хуки, форматы и «что работает» это гипотезы для проверки, а не тренд ниши.');
    const sf = info.searchVsFull;
    if (info.pagesOf && info.sourceMissing) add('source_missing', 'warn', 'Это полный сбор (второй этап), но исходный срез поиска (' + info.sourceMissing + ') не найден: запросы, полнота выборки и конкуренты, которых не собирали целиком, в отчёт не попали. Положи срез поиска рядом или пересобери отчёт из той же папки, где запускался сбор.');
    if (sf && sf.search_only.length) add('search_only', 'info', 'Все объявления собраны у ' + sf.collected + ' из ' + sf.competitors + ' конкурентов (крупнейших по поиску). У остальных ' + sf.search_only.length + ' в отчёте только объявления из поиска: их доли занижены. Дособрать: та же команда --pages-of с --pages-limit 0.');
    if (sf && sf.ratio && sf.ratio >= 2) add('search_saw_little', 'info', 'Поиск по словам видел у собранных конкурентов ' + sf.search_ads + ' объявлений из ' + sf.full_ads + ' (в ' + sf.ratio + ' раза меньше): хуки, форматы и долгожители посчитаны по полному сбору, запросы и полнота выборки по поиску.');
    const cm = info.curation;
    if (info.curated && cm) {
      if (!cm.confirmed) add('unconfirmed', 'warn', 'Список конкурентов не подтверждён пользователем (в curation.json нет "confirmed": true). Все выводы ниже предварительные: покажи пользователю критерий и таблицу рекламодателей (node curate.js list <срез>), спорных назови, и только после его слова ставь confirmed.');
      if (!cm.criterion) add('no_criterion', 'info', 'В curation.json нет criterion: одной фразы, кого считаем конкурентом («продаёт <товар клиента>»). Без неё граница между конкурентами и заменителями у каждого своя; заменители и поставщиков веди в context, а не в include.');
      if (cm.types_kept > 3) add('mixed_types', 'warn', 'В конкурентах ' + cm.types_kept + ' разных типов бизнеса: проверь критерий. Если сюда попали заменители и поставщики, а не те, кто продаёт то же, что клиент, выводы о нише размыты.');
    }
    const dom = info.dominant;
    if (dom && dom.ads >= 5 && dom.share >= 0.3 && info.advertisers >= 2) add('dominant_advertiser', 'warn', 'Рекламодатель «' + dom.page + '» даёт ' + Math.round(dom.share * 100) + '% объявлений выборки (' + dom.ads + ' объявлений в ' + dom.campaigns + ' кампаниях): доли форматов, дверей, возраста и свежих запусков по объявлениям отражают в основном его. Смотри доли по рекламодателям (formats_by_advertiser, doors_by_advertiser) и кампании (campaigns), а не число объявлений.');
    const pctOf = x => Math.round(100 * x) + '%';
    const rb = info.robustness;
    if (rb && rb.leader && rb.leader.changes.length) {
      const name = { format: 'формат', door: 'дверь', hook: 'хук' };
      add('leader_changes', 'warn', 'Без рекламодателя «' + rb.leader.page + '» (' + pctOf(rb.leader.share) + ' объявлений) доли по объявлениям меняются: ' + rb.leader.changes.map(c => (name[c.metric] || c.metric) + ' «' + c.value + '» ' + pctOf(c.with) + ' → ' + pctOf(c.without) + (c.new_leader ? ' (первым становится «' + c.new_leader + '»)' : '')).join('; ') + '. Эти доли описывают его, а не нишу: в выводах опирайся на доли по рекламодателям (блок «Насколько устойчивы цифры»).');
    }
    if (rb && rb.disputed_shifts && rb.disputed_shifts.length) {
      const name = { format: 'формат', door: 'дверь', hook: 'хук' };
      add('disputed_changes', 'warn', 'Если спорных рекламодателей (' + rb.disputed_advertisers + ') считать конкурентами, доли рекламодателей меняются: ' + rb.disputed_shifts.map(s => (name[s.metric] || s.metric) + ' «' + s.value + '» ' + pctOf(s.share) + ' → ' + pctOf(s.with_disputed)).join('; ') + '. Решение по спорным влияет на выводы: обсуди их с пользователем до гипотез.');
    }
    const cp = info.completeness;
    if (cp && cp.share_seen !== null && cp.share_seen < 0.7) add('not_saturated', 'warn', 'Запросы, скорее всего, нашли не весь рынок: найдено ' + cp.advertisers + (cp.unit === 'competitors' ? ' конкурентов' : ' рекламодателей') + ', ' + cp.found_by_one_query + ' из них нашёл только один запрос. По оценке Chao2 таких рекламодателей не меньше ~' + cp.estimated_total + ' (найдено ~' + pctOf(cp.share_seen) + '). Добавь запросы-синонимы товара и соседние формулировки. Оценка грубая: запросы не случайная выборка. Она честна для запросов-синонимов одного товара или услуги; если запросы про разные услуги или товары, каждый ищет свой рынок, и число завышено, но вывод «рынок виден не весь» остаётся.');
    if (cp && cp.library && cp.library.library_ads >= 100 && cp.library.share < 0.3) add('library_coverage', 'info', 'Meta показывает по запросам около ' + cp.library.library_ads + ' объявлений, собрано ' + cp.library.collected_ads + ' (' + pctOf(cp.library.share) + '): это верх выдачи по каждому запросу, а не весь рынок. Число Meta считает варианты одного объявления отдельно, поэтому настоящая доля выше, но порядок такой.');
    const g = info.geo;
    if (g) {
      const chains = g.pages.filter(p => p.kind === 'chain');
      if (chains.length) add('geo_chain', 'warn', 'Рекламодатели-сети (город назван меньше чем в половине объявлений): ' + chains.slice(0, 6).map(p => '«' + p.page + '» (' + p.matched + ' из ' + p.ads + ')').join(', ') + '. Их остальные объявления, скорее всего, про другие города' + (g.only ? ' и убраны из отчёта (geo_only)' : ': включи "geo_only": true в niche.json, чтобы оставить только объявления с городом') + '.');
      const none = g.pages.filter(p => p.kind === 'unconfirmed');
      if (none.length) add('geo_unconfirmed', 'info', 'У ' + none.length + ' из ' + g.pages.length + ' рекламодателей ни одно объявление не называет город (' + none.slice(0, 6).map(p => '«' + p.page + '»').join(', ') + (none.length > 6 ? ' и др.' : '') + '): поиск Библиотеки идёт по тексту, а не по месту. Проверь город по креативам или странице и решай через curation.json.');
    }
    if (info.currencyUnknown) add('currency_unknown', 'warn', 'Для страны ' + info.currencyUnknown + ' нет правила валюты, поэтому цены в тексте объявлений не считаются (раньше их читали как гривны). Задай "currency" в niche.json (например "EUR", "UZS") и пересобери отчёт.');
    const noisy = stats.filter(q => info.curated && q.relevant_advertisers !== null && q.relevant_advertisers !== undefined && q.advertisers >= 5 && q.relevant_advertisers / q.advertisers < 0.3);
    if (noisy.length) add('noisy_queries', 'warn', 'Запросы, где конкурентов меньше 30% рекламодателей: ' + noisy.map(q => '«' + q.query + '» (' + q.relevant_advertisers + ' из ' + q.advertisers + ')').join(', ') + '. Скорее всего запрос назван поводом или адресатом, а не товаром: замени его названием товара и его синонимами (node suggest_queries.js <срез>).');
    const qc = info.queryCheck;
    if (qc && qc.ads_checked >= 20 && qc.loose_ads / qc.ads_checked >= 0.3) {
      const pct = Math.round(100 * qc.loose_ads / qc.ads_checked);
      if (qc.enforced) add('loose_excluded', 'info', 'У ' + qc.loose_ads + ' из ' + qc.ads_checked + ' объявлений (' + pct + '%) в тексте нет слов запроса: поиск Meta находит любое слово запроса и текст, которого мы не собираем. Они в общих числах, но не в списках и продуктах (колонка «Слова запроса в тексте» в Excel).');
      else if (!info.curated) add('loose_matches', 'warn', 'У ' + qc.loose_ads + ' из ' + qc.ads_checked + ' объявлений (' + pct + '%) в тексте нет слов запроса: поиск Meta находит любое слово запроса и текст, которого мы не собираем. Это шум выдачи: чисти рекламодателей по смыслу (curation.json) или включи "query_match": true в niche.json, иначе в долгожителях и образцах окажутся случайные объявления (колонка «Слова запроса в тексте» в Excel).');
    }
    const limited = stats.filter(q => q.rate_limited);
    if (limited.length) add('rate_limited', 'warn', 'Meta отказала в подгрузке следующих страниц по ' + limited.length + ' из ' + stats.length + ' запросов (' + limited.map(q => q.query).join(', ') + '): по ним только первая партия, около 30 самых показываемых объявлений, а не весь рынок.');
    if (info.blocked) add('collection_stopped', 'warn', 'Сбор остановлен: Meta показала капчу или окно входа (' + info.blocked + '). Выполнено ' + (info.queriesDone || 0) + ' из ' + (info.queriesPlanned || '?') + ' запросов, срез неполный: выводы только по тому, что успело собраться.');
    const empty = stats.filter(q => q.ads === 0);
    if (empty.length) add('empty_queries', 'info', 'Запросы без единого объявления: ' + empty.map(q => q.query).join(', ') + '. Либо нишу так не ищут, либо формулировка не та.');
    for (const s of seasonWarnings(info.ts, info.preset && info.preset.seasons)) add('seasonal', 'warn', 'Срез сделан в сезон «' + s.name + '»' + (s.note ? ': ' + s.note : '') + '. Часть рекламы временная, повтори срез после сезона и не принимай её за обычное состояние ниши.');
    if (info.stoppedAds > 0) add('stopped_included', 'info', 'В выборке ' + info.stoppedAds + ' остановленных объявлений: возраст, долгожители и хуки долгожителей считаются только по работающим, остановленные вынесены в отдельный блок (сколько дней показывались).');
    if (info.preset && info.preset.policy) add('policy', 'info', info.preset.policy);
    return w;
  }

  // ---- What else can be done with a snapshot ----------------------------------
  // The steps of the skill that were not run on this snapshot, most useful first,
  // so a report never ends without saying what its conclusions are not based on.
  // state (built by report.js from the files of the folder): curated, has_image_links,
  // has_page_id, age_days, manifest, downloaded, labeled, sites, client,
  // hypotheses, plan, diff, eu_country, eu, preset, niche, pages_of,
  // rate_limited (queries refused by Meta), queries.
  // Returns [{ code, title, why, urgent, needs, how }] in Russian (report language).
  const CREATIVE_LINK_DAYS = 7; // Meta's signed picture links live a few days
  function nextSteps(st) {
    const s = st || {};
    const out = [];
    const add = (code, title, why, how, extra = {}) => out.push({ code, title, why, urgent: false, needs: '', how, ...extra });
    const unconfirmed = !!s.curated && s.confirmed === false; // report.js passes a boolean; absent = not known
    if (unconfirmed) add('confirm', 'Подтвердить список конкурентов с пользователем', 'Чистка сделана, но пользователь её не видел: в curation.json нет "confirmed": true. На неподтверждённой чистке креативы и гипотезы приходится переделывать (в одном прогоне 80% выборки оказалось не по нише).', 'Записать в curation.json criterion («продаёт <товар клиента>»), показать критерий и список (node curate.js list <срез>), спорных вынести в disputed, дождаться слова пользователя и поставить "confirmed": true.', { urgent: true });
    if (s.empty_market) { // nothing to analyse: no creatives, sites, briefs or hypotheses on two advertisers
      add('empty_market', 'Рынок пуст: решить, что дальше', 'После чистки конкурентов не больше двух. Креативы, сайты, гипотезы и сбор всех объявлений конкурентов здесь ничего не дадут.', 'Сказать пользователю вывод «рынок на этом языке и гео почти пуст». Если нужно проверить глубже: другой язык, соседние страны, --status all для истории; либо брать смежную нишу.', { urgent: true });
      add('compare', 'Повторить срез через 2-4 недели', 'Пустой рынок может измениться: сезон, новый игрок.', 'Те же запросы и фильтры, затем node compare.js <старый> <новый>.');
      return out;
    }
    if (s.curated && typeof s.advertisers === 'number' && s.advertisers < SMALL_SAMPLE) {
      add('few_competitors', 'Конкурентов меньше ' + SMALL_SAMPLE + ': расширить, а не углублять', 'После чистки ' + s.advertisers + ' конкурентов: хуки и форматы на такой выборке это гипотезы. Полезнее всего собрать все объявления найденных конкурентов и добавить запросы-синонимы товара.', (s.pages_of || s.full_slice ? '' : 'второй этап: python scrape.py --pages-of <срез> (в папку <срез>-full); ') + 'добавить запросы по названию товара и его синонимам (не по поводу и не по адресату), затем снова чистка и suggest_queries.js.', { urgent: true, needs: 'новые запросы к Meta' });
    }
    if (typeof s.share_seen === 'number' && s.share_seen < 0.7) add('more_queries', 'Добавить запросы: рынок не исчерпан', 'По оценке Chao2 запросы нашли около ' + Math.round(100 * s.share_seen) + '% рекламодателей, которых можно найти такими словами: многих находит только один запрос. Выводы о нише опираются на неполный список.', 'Добавить 3-5 запросов: синонимы товара, другие языки, разговорные названия (слова из текстов найденных конкурентов даёт node suggest_queries.js <срез>), собрать их в отдельную папку, склеить node merge.js и почистить новых рекламодателей; новые запросы к Meta только по просьбе пользователя.', { needs: 'только по просьбе пользователя: новые запросы к Meta' });
    const curateFirst = !s.curated ? 'сначала отобрать конкурентов (curation.json)' : unconfirmed ? 'сначала подтверждение списка конкурентов пользователем' : '';
    if (!s.curated) add('curate', 'Отобрать конкурентов (curation.json)', 'Поиск идёт по тексту объявлений, поэтому в срезе есть не конкуренты. Без чистки креативы, гипотезы и сбор всех объявлений конкурентов уходят на чужих.', 'Прочитать топ рекламодателей по смыслу, спорных обсудить, решение записать в curation.json рядом с ads.csv.');
    if (!s.preset && !s.niche) add('niche_hooks', 'Хуки ниши в niche.json', 'Для ниши нет пресета: в отчёте посчитаны только базовые хуки (цена, скидка, запись, адрес и т.п.), приёмы этой ниши в них не видны.', 'Записать niche.json рядом с ads.csv (extra_hooks, noise, currency) и пересобрать отчёт: хуки ниши получат силу сигнала по рекламодателям.');
    if (!s.has_image_links) add('creatives_unavailable', 'Креативы этого среза недоступны', 'Срез собран версией до 0.13.4: ссылок на картинки и видео в нём нет.', 'Если нужны выводы по картинкам и роликам, собрать срез заново.');
    else if (!s.manifest && s.age_days > CREATIVE_LINK_DAYS) add('creatives_recollect', 'Креативы: ссылки, скорее всего, уже не работают', 'Срезу ' + Math.round(s.age_days) + ' дн., ссылки Meta на картинки живут несколько дней. Выводы о креативах сейчас только по тексту и формату.', 'Собрать срез заново и сразу после чистки скачать креативы (fetch_creatives.py).');
    else if (!s.manifest) add('creatives', 'Скачать и разметить креативы лидеров', 'Выводы о креативах сейчас только по тексту и формату объявлений: что в кадре, цена и оффер на картинке, хук первых секунд роликов неизвестны.', 'python fetch_creatives.py <срез> --top-advertisers 10 --limit 30 --videos 10, затем разметить по references/creatives.md и проверить: node creatives.js lint <срез>.', { urgent: true, needs: curateFirst });
    else if (s.labeled < s.downloaded) add('creatives_label', 'Разметить скачанные креативы', 'Скачано ' + s.downloaded + ', размечено ' + s.labeled + ': блок «Что на креативах» считается только по размеченным.', 'Просмотреть картинки и раскадровки, дописать creatives.json, node creatives.js lint <срез>.');
    if (s.curated && s.has_page_id && !s.pages_of && !s.full_slice) add('pages_of', 'Второй этап: все объявления конкурентов (--pages-of)', 'Поиск по словам видит у конкурента только объявления с этими словами, обычно в 3-4 раза меньше, чем у него есть. Хуки, долгожители, кампании и креативы точнее по полному сбору.', 'python scrape.py --pages-of <срез> (до 15 крупнейших конкурентов, в папку <срез>-full; --pages-limit 0 для всех), затем креативы, отчёт и экспорт по <срез>-full.', { urgent: true, needs: curateFirst || 'новые запросы к Meta, по одному на конкурента' });
    if (s.full_slice) add('use_full', 'Отчёт строить по полному сбору', 'Рядом лежит второй этап (' + s.full_slice + '): там все объявления конкурентов, а запросы и полнота выборки взяты из этого среза.', 'node report.js ' + s.full_slice + ', креативы, HTML и Excel тоже по нему.', { urgent: true });
    if (s.pages_of && s.search_only > 0) add('pages_rest', 'Дособрать остальных конкурентов целиком', 'Все объявления собраны не у всех: у ' + s.search_only + ' конкурентов в отчёте только объявления из поиска, их доли занижены.', 'python scrape.py --pages-of <исходный срез> --out <этот срез> --pages-limit 0 (продолжит с несобранных, партиями по 15 с паузой).', { needs: 'новые запросы к Meta, по одному на конкурента' });
    if (s.blocked) add('resume', 'Дособрать запросы, которые не успели', 'Meta остановила сбор (капча или окно входа): в срезе ' + (s.queries || 0) + ' запросов, ещё ' + (s.queries_remaining || 0) + ' не выполнены.', 'Подождать несколько часов, затем запустить только оставшиеся запросы из run.json (queries_remaining) с --delay 6 и больше, в отдельную папку; обхода капчи нет.', { urgent: true });
    if (s.rate_limited > 0) add('rate_limited', 'Лимит Meta по ' + s.rate_limited + ' из ' + s.queries + ' запросов', 'По этим запросам собрана только первая партия (~30 объявлений), а не всё, что показывает Библиотека.', 'Повторить сбор позже или собрать в браузерном режиме (references/browser-mode.md); лимит не обходить.');
    if (s.ig_unchecked > 0) add('profiles', 'Проверить шапки профилей Instagram', 'Реклама ' + s.ig_profiles + ' профилей Instagram ведёт в профиль (не проверено ' + s.ig_unchecked + '): воронка часто идёт дальше по ссылке в шапке (Telegram-канал или бот, закрытая группа, сайт, Taplink). Без этого «Instagram-профиль» выглядит конечной точкой.', 'node profiles.js list <срез>, открыть профили в браузере, ссылки из шапки записать: node profiles.js set <срез> <ник> --link <url> (или --status no_links / private / login_wall).', { needs: curateFirst || 'только с согласия пользователя: открывает Instagram в браузере' });
    if (!s.sites) add('sites', 'Проверить сайты лидеров', 'Неизвестно, совпадает ли обещание в рекламе с посадочной страницей и какие цены на сайтах.', 'python check_sites.py <срез> --top 5', { needs: 'только по просьбе пользователя: открывает сторонние сайты' });
    if (!s.client) add('brief', 'Бриф клиента, затем гипотезы и план теста', 'Гипотезы пишутся под конкретного клиента: без client.json неизвестно, что он может честно обещать.', 'До 5 вопросов клиенту, client.json (для услуг client.service.example.json), node client_fit.js <срез>.');
    else if (!s.hypotheses) add('hypotheses', 'Гипотезы объявлений по брифу', 'Бриф есть, гипотез ещё нет.', 'Записать hypotheses.json по правилам SKILL.md, затем node lint_hypotheses.js <срез>.');
    else if (!s.plan) add('test_plan', 'Автопроверка текстов и план теста', 'Гипотезы есть, но порядок запуска и бюджет не посчитаны.', 'node lint_hypotheses.js <срез>, затем node plan_tests.js <срез>.');
    if (s.eu_country && !s.eu) add('eu', 'Охват и аудитория в ЕС', 'Для объявлений в ЕС Meta публикует охват и возраст/пол охваченных, в срезе их пока нет.', 'python eu_details.py <срез> --limit 20', { needs: 'только по просьбе пользователя: запросы к Meta' });
    if (!s.diff) add('compare', 'Повторить срез через 1-2 недели и сравнить', 'Один срез это снимок: что масштабируют конкуренты и какие тесты они выключили, видно только в динамике.', 'Тот же пресет или те же запросы без --out, затем node compare.js out/<ниша>.');
    return out;
  }

  // 'ru' if the query has letters or word endings only Russian uses (ы э ё ъ,
  // -ое/-ый/-ой/-ая/-ие, a lone "с", a double "сс" as in "Одесса"), otherwise
  // 'uk' (Latin and neutral words go to the first preset language). A guess:
  // the result only groups the suggested preset services, a person reviews it.
  const queryLang = q => (/[ыэёъ]|[а-я](ое|ый|ой|ая|ие)(\s|$)|(^|\s)с(\s|$)|[а-я]сс/i.test(q) ? 'ru' : 'uk');

  // Query hygiene after curation: keep a query only if it found at least one
  // competitor. `weak` marks keepers where under a quarter of the advertisers
  // are competitors (mostly noise). preset_services is ready to paste into a
  // preset; a service may have only one language.
  function suggestQueries(stats) {
    const curated = stats.some(q => q.relevant_advertisers !== null && q.relevant_advertisers !== undefined);
    if (!curated) return { curated: false, keep: [], drop: [], preset_services: [], languages: [] };
    const keep = [], drop = [];
    for (const q of stats) {
      if (q.ads === 0) drop.push({ query: q.query, reason: 'no ads' });
      else if (!q.relevant_advertisers) drop.push({ query: q.query, reason: 'no competitors' });
      else keep.push({ query: q.query, relevant_advertisers: q.relevant_advertisers, advertisers: q.advertisers, weak: q.relevant_advertisers / q.advertisers < 0.25 });
    }
    const langs = keep.map(k => queryLang(k.query));
    return {
      curated: true, keep, drop,
      preset_services: keep.map((k, i) => ({ [langs[i]]: k.query })),
      languages: ['uk', 'ru'].filter(l => langs.includes(l))
    };
  }

  // ---- Market vocabulary: words of the competitors' own ads as candidates for new queries ----
  // Queries written before the first run hold the words WE know. The competitors' ads hold the words the market uses.
  // For every word and 2-3 word phrase: how many competitors use it, how many of the advertisers removed by curation
  // (noise) do, and whether the present queries already reach it. One advertiser is one vote, however many ads it has.
  // The list is a hint, not a decision: a person picks the names of the goods out of it.
  const VOCAB_STOP = new Set(('the and for with from your you our are this that all new get now not but can will has have more just one out who how what when why its it is in on of to at by we be or as an so if no do my me us ' +
    'und der die das mit für von den dem des ein eine einen ist im auf zu dein deine wir sie ihr nicht auch oder wie bei als aus nach jetzt mehr ' +
    'dla oraz się nie jest na do od za po przez ten ta to te jak już czy co że twój twoje twoja nasz nasze nas ci ze tylko więcej teraz ' +
    'les des pour une avec dans sur vous votre nos est que qui par plus ' + 'los las para con una por que del más sus ' +
    'и в на с со по за из от до для не но а или как что это все всё вы ваш ваша ваше ваши мы наш наша наши вам вас нас нам мне я ты он она они их его её ее если уже только так без при под над у о об бы же ли есть быть был была были будет можно нужно чтобы когда где кто то та те тот эта этот эти который которые которая также еще ещё более самый самые каждый сейчас здесь там тебя тебе твой твоя себя себе свой свою своего своих ' +
    'і й та в у на з із зі по за від до для не але а або як що це все всі ви ваш ваша ваше ваші ми наш наша наші вам вас нас нам мені я ти він вона вони їх його її якщо вже тільки лише так без при під над о об би же чи є бути був була були буде можна треба щоб коли де хто то ті той ця цей ці який які яка також ще більше самий кожен кожна зараз тут там тебе тобі твій твоя себе собі свій свою своїх своє вашого вашому вашої вашу вашим ваших вашей вашему нашого нашому нашої нашу наших нашей нашего через після після после час время времени більш дуже очень саме именно просто далі дальше перші першу первую первый немає нет щось что-то чого чего хочете хочеш хотите хочешь повністю полностью буває вул ул лише любой любая будь').split(/\s+/));
  // Call-to-action and offer words: they say how the ad sells, not what.
  const VOCAB_AD = new Set(('shop buy order free sale off discount click link bio price today save shipping delivery offer learn sign book call message ' +
    'kup zamów darmowa promocja rabat kliknij link cena dziś sprawdź zapisz jetzt kaufen kostenlos rabatt angebot preis ' +
    'купить купи заказать закажи заказ заказы скидка скидки скидку акция акции бесплатно бесплатный бесплатная цена цены подробнее подробности ссылка ссылке пишите напишите директ сообщения звоните запись записаться запишись запишитесь доставка доставку подарок сегодня грн руб тел телефон ' +
    'купити замовити замовляй замовляйте замовлення знижка знижки знижку акція акції безкоштовно безкоштовна безкоштовний ціна ціни детальніше посилання посиланням пишіть напишіть дірект повідомлення дзвоніть запис записатися запишись записуйся записуйтесь доставка доставку подарунок сьогодні direct directу запису записи запису чекаю чекаємо ждем жду пиши пишіть заявку заявка заявок обирай обирайте выбирай обери сайт сайті сайте замість вместо цене ціною').split(/\s+/));
  // A rough stem that groups the forms of one word (пиво / пива / пивом, siłownia / siłowni): a grouping key, never shown.
  const vocabStem = w => {
    const s = w.replace(/['’ʼ]/g, '');
    const t = s.replace(/(?:ість|ості|остью|істю|ами|ями|ого|ому|ими|ові|еві|ах|ях|ів|ов|ев|ей|ой|ою|ею|ий|ый|ій|ая|яя|ую|юю|ое|ее|их|ых|ом|ем|ам|ям|[аяоеиіїєуюыэьй])$/, '')
      .replace(/(?:ings?|edy?|ies|es|s|ego|emu|ych|ymi|ami|ach|ów|om|en|ern?|ie|ia|[aeiouyąęé])$/, '');
    return t.length >= 3 ? t : s;
  };
  // Phrases never run across punctuation, a line break, a number, a link or a {{template}} field.
  const vocabChunks = t => String(t || '').slice(0, 30000).toLowerCase()
    .replace(/https?:\/\/\S{1,2000}|www\.\S{1,2000}|\S{0,100}@\S{1,100}|\{\{[^{}]{0,100}\}\}/g, ' | ')
    .split(/[^\p{L}\p{M}'’ʼ \u00a0-]+|\s-+\s/u)
    .map(c => c.match(/\p{L}[\p{L}\p{M}'’ʼ-]*/gu) || []).filter(c => c.length);

  // rows: the competitors' ads; noiseRows: ads of advertisers curation removed. opts: { stats (queryStats), ignore (city
  // and other words that are not about the goods), limit }. kind: 'new' (no present query shares a word with it) or
  // 'narrower' (it adds a word to a query that was cut short: refused "load more", capped, or under half of the results held).
  function marketVocabulary(rows, noiseRows, opts = {}) {
    const limit = opts.limit || 30;
    const ignore = new Set((opts.ignore || []).flatMap(w => vocabChunks(w).flat()).map(vocabStem));
    const stemsOf = t => [...new Set(vocabChunks(t).flat().filter(w => !VOCAB_STOP.has(w)).map(vocabStem))].filter(s => !ignore.has(s));
    const queries = (opts.stats || []).filter(q => q && !String(q.query).startsWith('page: '))
      .map(q => ({ query: q.query, stems: stemsOf(q.query), cut: !!(q.rate_limited || q.capped) || (typeof q.coverage === 'number' && q.coverage < 0.5) })).filter(q => q.stems.length);
    const usable = w => w.length >= 3 && !VOCAB_STOP.has(w) && !VOCAB_AD.has(w) && !ignore.has(vocabStem(w));
    // key -> { pages, forms: surface form -> pages }; Maps, because a word of an ad may be "constructor"
    const scan = (list, keepForms) => {
      const terms = new Map(), pages = new Set();
      for (const r of list) {
        const page = pageKey(r.page);
        if (!page) continue;
        pages.add(page);
        const own = new Set(vocabChunks(r.page).flat().map(vocabStem)); // its own name is not a word of the market
        for (const ws of vocabChunks([r.title, r.body].filter(Boolean).join('\n'))) {
          const ok = ws.map(w => usable(w) && !own.has(vocabStem(w)));
          for (let i = 0; i < ws.length; i++) {
            if (!ok[i]) continue;
            for (const n of [1, 2, 3]) {
              if (i + n > ws.length || !ok[i + n - 1]) continue;
              if (n === 3 && !VOCAB_STOP.has(ws[i + 1])) continue; // three words only around a preposition: "курсы для бровистов"
              const part = ws.slice(i, i + n);
              const key = part.map(vocabStem).join(' ');
              let t = terms.get(key);
              if (!t) terms.set(key, t = { pages: new Set(), forms: new Map() });
              t.pages.add(page);
              if (keepForms) {
                const f = part.join(' ');
                if (!t.forms.has(f)) t.forms.set(f, new Set());
                t.forms.get(f).add(page);
              }
            }
          }
        }
      }
      return { terms, total: pages.size };
    };
    const good = scan(rows || [], true), noise = scan(noiseRows || [], false);
    const minPages = good.total >= 20 ? 3 : 2; // one advertiser's word is its habit
    const found = [];
    for (const [key, t] of good.terms) {
      const n = t.pages.size;
      if (n < minPages) continue;
      const bad = noise.terms.has(key) ? noise.terms.get(key).pages.size : 0;
      const lift = noise.total ? ((n + 0.5) / (good.total + 1)) / ((bad + 0.5) / (noise.total + 1)) : null;
      if (lift !== null && lift < 1.5) continue; // the noise says it about as often: not a word of this niche
      const stems = key.split(' ').filter(s => !VOCAB_STOP.has(s));
      const shares = queries.filter(q => q.stems.some(s => stems.includes(s)));
      const wider = shares.filter(q => q.cut);
      const adds = stems.some(s => !queries.some(q => q.stems.includes(s)));
      if (shares.length && !(wider.length && adds)) continue; // a present query already asks for it
      const term = [...t.forms.entries()].sort((a, b) => b[1].size - a[1].size || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1))[0][0];
      found.push({ key, term, kind: shares.length ? 'narrower' : 'new', extends: wider.slice(0, 3).map(q => q.query), competitors: n, share: Math.round(100 * n / good.total) / 100,
        noise_advertisers: noise.total ? bad : null, examples: [...t.pages].slice(0, 3), score: n * (lift === null ? 1 : Math.log(lift)) });
    }
    // "лазерна епіляція" says more than "лазерна": drop a word when a phrase with it holds most of its advertisers
    const kept = found.filter(a => !found.some(b => b !== a && b.key.length > a.key.length && (' ' + b.key + ' ').includes(' ' + a.key + ' ') && b.competitors >= 0.7 * a.competitors));
    kept.sort((a, b) => b.score - a.score || b.competitors - a.competitors || (a.key < b.key ? -1 : 1));
    const out = kind => kept.filter(x => x.kind === kind).slice(0, limit).map(({ key, score, kind: k, extends: ext, ...x }) => (k === 'narrower' ? { ...x, extends: ext } : x));
    return { competitors: good.total, noise_advertisers: noise.total, min_competitors: minPages, new_words: out('new'), narrower: out('narrower') };
  }

  // ---- EU transparency (reach and audience of ads delivered in the EU) -------
  // Meta publishes, for ads that were delivered in the EU, the total reach, the
  // targeting (age, gender, places) and the age/gender split of who was actually
  // reached, per country. The Library sends it only when "See ad details" is
  // opened on an ad, one request per ad (scripts/eu_details.py does that); it is
  // not in the search results. Reach is a number of people for that ad: adding
  // ads of one advertiser counts overlapping people twice, so a sum is an upper
  // bound, not an audience size.
  const EU_COUNTRIES = new Set(['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE']);
  const isEuCountry = c => EU_COUNTRIES.has(String(c || '').trim().toUpperCase());

  // Which ads to open when only `limit` can be: the longest-running ad of every
  // advertiser first (the one that proved itself), then each advertiser's next
  // oldest, so a few big advertisers do not use up the whole budget.
  function pickEuAds(rows, limit) {
    const byPage = new Map();
    for (const r of [...rows].sort((a, b) => a.start - b.start)) {
      if (!byPage.has(r.page)) byPage.set(r.page, []);
      byPage.get(r.page).push(r.id);
    }
    const queues = [...byPage.values()].sort((a, b) => 0); // insertion order = by each page's oldest ad
    const out = [];
    for (let round = 0; out.length < limit; round++) {
      let any = false;
      for (const q of queues) if (round < q.length && out.length < limit) { out.push(q[round]); any = true; }
      if (!any) break;
    }
    return out;
  }

  // Turns the text of a Library response (JSON, one document per line) into a
  // flat record, or null when the response holds no EU reach.
  // Who paid and who benefits can be private persons (a sole trader's name):
  // the names are not kept, only whether the payer differs from the
  // beneficiary (an agency or a network pays for someone else's ad). null = unknown.
  const normName = x => String(x || '').toLowerCase().replace(/[^\p{L}\d]/gu, '');
  function payerDiffers(beneficiary, payer) {
    const a = normName(beneficiary), b = normName(payer);
    if (!a || !b) return null;
    return !(a === b || a.includes(b) || b.includes(a));
  }

  function parseEuDetails(text) {
    let eu = null, payer = null;
    const visit = o => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(visit); return; }
      if (!eu && Object.prototype.hasOwnProperty.call(o, 'eu_total_reach')) eu = o;
      if (!payer && Array.isArray(o.payer_beneficiary_data) && o.payer_beneficiary_data.length) payer = o.payer_beneficiary_data[0];
      for (const k in o) visit(o[k]);
    };
    for (const line of String(text || '').split('\n')) { try { visit(JSON.parse(line)); } catch (e) { /* not a JSON line */ } }
    if (!eu || !Number.isFinite(eu.eu_total_reach)) return null;
    const places = Array.isArray(eu.location_audience) ? eu.location_audience : [];
    const breakdown = [];
    for (const c of Array.isArray(eu.age_country_gender_reach_breakdown) ? eu.age_country_gender_reach_breakdown : []) {
      for (const g of Array.isArray(c.age_gender_breakdowns) ? c.age_gender_breakdowns : []) {
        breakdown.push({ country: c.country || '', age_range: g.age_range || '', male: +g.male || 0, female: +g.female || 0, unknown: +g.unknown || 0 });
      }
    }
    return {
      eu_total_reach: eu.eu_total_reach,
      targets_eu: eu.targets_eu === true,
      age_min: eu.age_audience && Number.isFinite(eu.age_audience.min) ? eu.age_audience.min : null,
      age_max: eu.age_audience && Number.isFinite(eu.age_audience.max) ? eu.age_audience.max : null,
      gender: typeof eu.gender_audience === 'string' ? eu.gender_audience : '',
      locations: places.filter(p => !p.excluded).map(p => String(p.name || '')),
      excluded_locations: places.filter(p => p.excluded).map(p => String(p.name || '')),
      breakdown,
      payer_differs: payer ? payerDiffers(payer.beneficiary, payer.payer) : null
    };
  }

  // eu = parsed eu.json ({ ads: { [adId]: parseEuDetails() } }); rows = the ads
  // that count (curation applied): data for other ads is ignored.
  function euSummary(eu, rows) {
    const empty = { ads: 0, per_ad: [], per_page: [], overall: { reach_sum: 0, age_share: {}, gender_share: {} } };
    if (!eu || !eu.ads) return empty;
    const pageOf = new Map(rows.map(r => [r.id, r.page]));
    const AGE_ORDER = ['13-17', '18-24', '25-34', '35-44', '45-54', '55-64', '65+', 'Unknown'];
    const r2 = x => Math.round(100 * x) / 100;
    const totals = b => {
      const age = {}, g = { male: 0, female: 0, unknown: 0 };
      for (const x of b) { age[x.age_range] = (age[x.age_range] || 0) + x.male + x.female + x.unknown; g.male += x.male; g.female += x.female; g.unknown += x.unknown; }
      return { age, g, all: g.male + g.female + g.unknown };
    };
    const perAd = [], overallAge = {}, overallG = { male: 0, female: 0, unknown: 0 };
    for (const [id, d] of Object.entries(eu.ads)) {
      if (!d || !pageOf.has(id)) continue;
      const t = totals(d.breakdown || []);
      const known = Object.entries(t.age).filter(([k]) => k !== 'Unknown').sort((a, b) => b[1] - a[1]);
      perAd.push({
        id, page: pageOf.get(id), reach: d.eu_total_reach, age_min: d.age_min, age_max: d.age_max, gender: d.gender, countries: d.locations || [],
        top_age_range: known.length ? known[0][0] : '', top_age_share: known.length && t.all ? r2(known[0][1] / t.all) : null,
        female_share: t.all ? r2(t.g.female / t.all) : null, male_share: t.all ? r2(t.g.male / t.all) : null,
        payer_differs: typeof d.payer_differs === 'boolean' ? d.payer_differs : null, url: 'https://www.facebook.com/ads/library/?id=' + id
      });
      for (const [k, v] of Object.entries(t.age)) overallAge[k] = (overallAge[k] || 0) + v;
      for (const k of Object.keys(overallG)) overallG[k] += t.g[k];
    }
    const pages = new Map();
    for (const a of perAd) {
      const p = pages.get(a.page) || { page: a.page, ads: 0, reach_sum: 0, reach_max: 0, age_min: null, age_max: null, genders: new Set(), countries: new Set(), tops: {}, payer_differs: 0 };
      p.ads++; p.reach_sum += a.reach; p.reach_max = Math.max(p.reach_max, a.reach);
      if (a.age_min !== null) p.age_min = p.age_min === null ? a.age_min : Math.min(p.age_min, a.age_min);
      if (a.age_max !== null) p.age_max = p.age_max === null ? a.age_max : Math.max(p.age_max, a.age_max);
      if (a.gender) p.genders.add(a.gender);
      a.countries.forEach(c => p.countries.add(c));
      if (a.top_age_range) p.tops[a.top_age_range] = (p.tops[a.top_age_range] || 0) + 1;
      if (a.payer_differs === true) p.payer_differs++;
      pages.set(a.page, p);
    }
    const perPage = [...pages.values()].map(p => ({
      page: p.page, ads: p.ads, reach_sum: p.reach_sum, reach_max: p.reach_max, age_min: p.age_min, age_max: p.age_max,
      genders: [...p.genders], countries: [...p.countries], top_age_range: Object.entries(p.tops).sort((a, b) => b[1] - a[1])[0]?.[0] || '', payer_differs: p.payer_differs
    })).sort((a, b) => b.reach_sum - a.reach_sum);
    const ageTotal = Object.values(overallAge).reduce((a, b) => a + b, 0), gTotal = overallG.male + overallG.female + overallG.unknown;
    const age_share = {};
    for (const k of [...AGE_ORDER, ...Object.keys(overallAge).filter(k => !AGE_ORDER.includes(k))]) if (overallAge[k]) age_share[k] = r2(overallAge[k] / ageTotal);
    return {
      ads: perAd.length, per_ad: perAd.sort((a, b) => b.reach - a.reach), per_page: perPage,
      overall: {
        reach_sum: perAd.reduce((s, a) => s + a.reach, 0), age_share,
        gender_share: gTotal ? { male: r2(overallG.male / gTotal), female: r2(overallG.female / gTotal), unknown: r2(overallG.unknown / gTotal) } : {}
      }
    };
  }

  // How much a pattern is a niche trend rather than one advertiser's habit
  // (hooks, dynamics, creative tags). strong: several unrelated advertisers,
  // none dominating; weak: one or two, or one dominates.
  const strengthOf = (advertisers, top_share) => (advertisers >= 5 && top_share <= 0.5 ? 'strong' : advertisers >= 3 && top_share <= 0.7 ? 'moderate' : 'weak');

  // ---- Creatives (what is on the pictures) -----------------------------------
  // Pictures are not read by this code: a sample is picked here
  // (selectCreatives), downloaded by fetch_creatives.py into creatives/ with a
  // manifest.json, looked at by Claude, who writes creatives.json with the
  // tags below, checked by lintCreatives and summed up per advertiser by
  // creativesSummary. Videos are judged by their preview frame only.
  const CREATIVE_TAGS = {
    subject: { label: 'Что в кадре', values: ['product', 'person_with_product', 'person', 'face_closeup', 'result_before_after', 'process', 'place', 'text_only'],
      names: { product: 'товар', person_with_product: 'человек с товаром', person: 'человек / специалист в кадре', face_closeup: 'лицо крупно', result_before_after: 'результат / до-после', process: 'процесс работы', place: 'место / интерьер', text_only: 'только текст' } },
    text_on_image: { label: 'Текст на картинке', values: ['none', 'headline', 'heavy'], names: { none: 'нет', headline: 'короткий заголовок', heavy: 'много текста' } },
    price_on_image: { label: 'Цена на картинке', type: 'bool' },
    offer_on_image: { label: 'Оффер на картинке', multi: true, values: ['discount', 'gift', 'free', 'deadline', 'none'], names: { discount: 'скидка', gift: 'подарок', free: 'бесплатно', deadline: 'срок акции', none: 'нет' } },
    social_proof: { label: 'Соцдоказательство', multi: true, values: ['review', 'stars', 'numbers', 'none'], names: { review: 'отзыв', stars: 'звёзды / рейтинг', numbers: 'цифры клиентов', none: 'нет' } },
    style: { label: 'Стиль', values: ['pro_photo', 'ugc_phone', 'template_graphic', 'meme', 'ai_generated'], names: { pro_photo: 'профессиональное фото', ugc_phone: 'UGC / съёмка на телефон', template_graphic: 'графика / шаблон', meme: 'мем', ai_generated: 'похоже на ИИ' } },
    brand_visible: { label: 'Видно лого или название', type: 'bool' },
    carousel_story: { label: 'Сюжет карусели', carouselOnly: true, values: ['catalog', 'steps', 'reviews', 'before_after'], names: { catalog: 'каталог товаров', steps: 'шаги / история', reviews: 'отзывы', before_after: 'до-после' } },
    // Video-only fields: labeled from the storyboard of a video's frames (fetch_creatives.py --videos).
    hook_type: { label: 'Хук первых секунд', videoOnly: true, values: ['talking_person', 'result_first', 'text_hook', 'process', 'product', 'place'],
      names: { talking_person: 'человек говорит в камеру', result_first: 'сразу результат', text_hook: 'вопрос / боль текстом', process: 'процесс', product: 'товар', place: 'место / интерьер' } },
    video_format: { label: 'Формат ролика', videoOnly: true, values: ['talking_head', 'ugc_demo', 'slideshow', 'before_after', 'montage', 'animation'],
      names: { talking_head: 'говорящая голова', ugc_demo: 'UGC-демонстрация', slideshow: 'слайд-шоу из фото', before_after: 'до-после', montage: 'монтаж сцен', animation: 'анимация / графика' } },
    subtitles: { label: 'Субтитры или текст поверх', videoOnly: true, type: 'bool' },
    end_cta: { label: 'Призыв или контакты в финале', videoOnly: true, type: 'bool' }
  };
  // A manifest item whose video was cut into frames.
  const hasFrames = item => !!(item && item.video && item.video.status === 'ok');

  // Which moments of a video to look at: the hook (0-3 s), the quarters for
  // the story, the last frame for the call to action; never past the end,
  // never two frames closer than 0.4 s. duration in seconds.
  function videoFramePlan(duration) {
    const d = Number(duration);
    if (!Number.isFinite(d) || d <= 0) return [{ t: 0, label: '0s' }];
    const cand = [[0, '0s'], [1, '1s'], [2, '2s'], [3, '3s'], [d * 0.25, '25%'], [d * 0.5, '50%'], [d * 0.75, '75%']].filter(([t]) => t < d - 0.3);
    const out = [];
    for (const [t, label] of cand.sort((a, b) => a[0] - b[0])) if (!out.length || t - out[out.length - 1].t >= 0.4) out.push({ t: Math.round(t * 100) / 100, label });
    if (!out.length) return [{ t: 0, label: '0s' }]; // a clip shorter than a third of a second
    const end = Math.round((d - 0.25) * 100) / 100;
    while (out.length > 1 && end - out[out.length - 1].t < 0.4) out.pop();
    if (end - out[out.length - 1].t >= 0.4) out.push({ t: end, label: 'end' });
    return out;
  }

  // Orientation as Meta's placements name it.
  function aspectOf(w, h) {
    if (!(w > 0 && h > 0)) return '';
    const r = w / h;
    return r < 0.7 ? '9:16' : r < 0.9 ? '4:5' : r <= 1.1 ? '1:1' : '16:9';
  }
  const durationBucket = d => (d < 15 ? '<15' : d < 30 ? '15-30' : d <= 60 ? '30-60' : '>60');
  const BOOL_NAMES = { true: 'да', false: 'нет' };
  const NOTES_MAX = 200;

  // What to download for an ad: all cards of a carousel (DCO cards are
  // alternatives, a viewer sees one), the preview frame of a video, else the picture.
  function creativeMedia(r) {
    const img = httpOnly(r.image_url || '');
    const cards = String(r.card_image_urls || '').split(' | ').map(httpOnly).filter(Boolean).slice(0, MAX_CARDS);
    if (/carousel/i.test(r.fmt || '') && cards.length >= 2) return { kind: 'carousel', urls: cards };
    if (!img) return null;
    const video = httpOnly(r.video_url || '');
    return video ? { kind: 'video_preview', urls: [img], video_url: video } : { kind: 'image', urls: [img] };
  }

  // The CDN signs each link (query string); the path names the file itself.
  const mediaKey = u => { try { const x = new URL(u); return x.hostname + x.pathname; } catch (e) { return u; } };

  // Which creatives to look at when only `limit` can be: running ads only,
  // each picture once; per advertiser its long-running ads first (>= longDays),
  // then the ones with more variants, then the older; advertisers take turns
  // (most ads first), at most perAdvertiser each. rows: already curated.
  // opts.topAdvertisers: N leaders (the most ads) get up to perAdvertiser creatives; every other advertiser still gets one,
  // so a competitor with a single ad is not skipped (opts.leadersOnly: the old cut, only the leaders).
  // opts.types + opts.typeOf (page -> type): only advertisers of these types (curation.json).
  function selectCreatives(rows, opts = {}) {
    if (opts.types && opts.types.length) { const want = new Set(opts.types.map(pageKey)); rows = rows.filter(r => want.has(pageKey((opts.typeOf || {})[r.page] || ''))); }
    const limit = opts.limit || 60, perAdvertiser = opts.perAdvertiser || 3, longDays = opts.longDays || 90;
    const adsOf = {};
    rows.forEach(r => { adsOf[r.page] = (adsOf[r.page] || 0) + 1; });
    const now = opts.now || Date.now() / 1000;
    const age = r => Math.round((now - r.start) / 86400);
    const queues = new Map();
    for (const r of rows) {
      if (isStoppedAd(r)) continue;
      const m = creativeMedia(r);
      if (!m) continue;
      if (!queues.has(r.page)) queues.set(r.page, []);
      queues.get(r.page).push({ id: r.id, page: r.page, fmt: r.fmt || '', kind: m.kind, urls: m.urls, ...(m.video_url ? { video_url: m.video_url } : {}), days: age(r), long_running: age(r) >= longDays, variants: +r.variants || 1 });
    }
    let order = [...queues.values()].sort((a, b) => (adsOf[b[0].page] - adsOf[a[0].page]) || (b.length - a.length));
    const leaders = new Set(opts.topAdvertisers > 0 ? order.slice(0, opts.topAdvertisers).map(q => q[0].page) : order.map(q => q[0].page));
    if (opts.topAdvertisers > 0 && opts.leadersOnly) order = order.slice(0, opts.topAdvertisers);
    for (const q of order) q.sort((a, b) => (b.long_running - a.long_running) || (b.variants - a.variants) || (b.days - a.days));
    const out = [], seen = new Set(), taken = new Map(), pos = new Map();
    let moved = true;
    while (out.length < limit && moved) {
      moved = false;
      for (const q of order) {
        if (out.length >= limit) break;
        const page = q[0].page;
        if ((taken.get(page) || 0) >= (leaders.has(page) ? perAdvertiser : 1)) continue;
        let i = pos.get(page) || 0;
        while (i < q.length && seen.has(mediaKey(q[i].urls[0]))) i++;
        pos.set(page, i + 1);
        if (i >= q.length) continue;
        const { variants, ...item } = q[i];
        seen.add(mediaKey(item.urls[0]));
        taken.set(page, (taken.get(page) || 0) + 1);
        out.push(item);
        moved = true;
      }
    }
    return out;
  }

  const labelList = labels => (Array.isArray(labels) ? labels : (labels && Array.isArray(labels.items) ? labels.items : []));

  // Checks creatives.json against the vocabulary and the downloaded pictures
  // (manifest.json). Returns { errors, warnings, findings: [{ id, severity, code, field, message }] }.
  // opts.keepPages: names of the advertisers that count after curation; creatives of the others are not asked for and not linted.
  function lintCreatives(labels, manifest, opts = {}) {
    const f = [];
    const add = (id, severity, code, field, message) => f.push({ id, severity, code, field, message });
    const keep = opts.keepPages ? new Set([...opts.keepPages].map(pageKey)) : null;
    const counts = i => !keep || keep.has(pageKey(i.page));
    const all = new Map(((manifest && manifest.items) || []).filter(i => i.status === 'ok').map(i => [String(i.id), i]));
    const ok = new Map([...all].filter(([, i]) => counts(i)));
    const seen = new Set();
    for (const l of labelList(labels)) {
      const id = String(l && l.id);
      if (seen.has(id)) { add(id, 'error', 'duplicate_id', 'id', 'This creative is labeled twice.'); continue; }
      seen.add(id);
      if (all.has(id) && !ok.has(id)) continue; // an advertiser curation.json removed: not part of the report
      const item = ok.get(id);
      if (!item) { add(id, 'error', 'unknown_id', 'id', 'No downloaded creative with this id in creatives/manifest.json.'); continue; }
      for (const [field, t] of Object.entries(CREATIVE_TAGS)) {
        const v = l[field];
        const empty = v === undefined || v === null || v === '';
        if (t.carouselOnly) {
          if (item.kind !== 'carousel') { if (!empty) add(id, 'warn', 'carousel_story_not_carousel', field, 'Only carousels have a story; this creative is a ' + item.kind + '.'); }
          else if (empty) add(id, 'warn', 'carousel_story_missing', field, 'A carousel: say what its cards tell.');
          else if (!t.values.includes(v)) add(id, 'error', 'bad_value', field, 'Unknown value "' + v + '"; allowed: ' + t.values.join(', ') + '.');
          continue;
        }
        if (t.videoOnly && !hasFrames(item)) {
          if (!empty) add(id, 'warn', 'video_tag_not_video', field, 'Only a video cut into frames gets this field; this creative has none.');
          continue;
        }
        if (empty || (t.multi && Array.isArray(v) && !v.length)) { add(id, 'error', 'missing_field', field, 'Required field is empty.'); continue; }
        if (t.type === 'bool') { if (typeof v !== 'boolean') add(id, 'error', 'bad_type', field, 'Must be true or false.'); continue; }
        const vals = t.multi ? (Array.isArray(v) ? v : [v]) : [v];
        if (!t.multi && Array.isArray(v)) { add(id, 'error', 'bad_type', field, 'One value, not a list.'); continue; }
        const bad = vals.filter(x => !t.values.includes(x));
        if (bad.length) add(id, 'error', 'bad_value', field, 'Unknown value ' + bad.map(x => '"' + x + '"').join(', ') + '; allowed: ' + t.values.join(', ') + '.');
        if (t.multi && vals.includes('none') && vals.length > 1) add(id, 'error', 'none_mixed', field, '"none" together with other values.');
      }
      if (l.notes !== undefined && typeof l.notes !== 'string') add(id, 'error', 'bad_type', 'notes', 'Notes must be text.');
      else if (String(l.notes || '').length > NOTES_MAX) add(id, 'warn', 'notes_long', 'notes', 'Notes are ' + l.notes.length + ' characters; keep them under ' + NOTES_MAX + '.');
      const known = new Set(['id', 'notes', ...Object.keys(CREATIVE_TAGS)]);
      const extra = Object.keys(l).filter(k => !known.has(k));
      if (extra.length) add(id, 'warn', 'unknown_field', extra.join(', '), 'Fields outside the vocabulary are ignored.');
    }
    for (const id of ok.keys()) if (!seen.has(id)) add(id, 'info', 'unlabeled', 'id', 'Downloaded but not labeled yet.');
    const rank = { error: 0, warn: 1, info: 2 };
    f.sort((a, b) => rank[a.severity] - rank[b.severity]);
    return { errors: f.filter(x => x.severity === 'error').length, warnings: f.filter(x => x.severity === 'warn').length, findings: f };
  }

  // The "what is on the creatives" block: for every tag value, how many
  // labeled creatives and advertisers have it, how concentrated it is
  // (strength, as for hooks: counted per advertiser page) and how many of them
  // are long-running; plus the gallery items and warnings. rows: curated ads
  // (pictures of advertisers dropped later are left out). labels: creatives.json
  // or null; manifest: creatives/manifest.json. opts: { now, longDays }.
  function creativesSummary(rows, labels, manifest, opts = {}) {
    const longDays = opts.longDays || 90, now = opts.now || Date.now() / 1000;
    const byId = new Map(rows.map(r => [String(r.id), r]));
    const all = (manifest && manifest.items) || [];
    const items = all.filter(i => i.status === 'ok' && byId.has(String(i.id)));
    const lab = new Map(labelList(labels).map(l => [String(l.id), l]));
    const share = (n, d) => (d ? Math.round(100 * n / d) / 100 : 0);
    const gallery = items.map(i => {
      const r = byId.get(String(i.id));
      const days = Math.round((now - r.start) / 86400);
      const l = lab.get(String(i.id));
      const tags = l ? Object.fromEntries(Object.keys(CREATIVE_TAGS).filter(k => l[k] !== undefined && l[k] !== null).map(k => [k, l[k]])) : null;
      // The same tags in words, for tables: { field: 'name, name' }.
      const tag_names = tags ? Object.fromEntries(Object.entries(tags).map(([k, val]) => [k, [].concat(val).map(x => (typeof x === 'boolean' ? BOOL_NAMES[x] : CREATIVE_TAGS[k].names[x] || String(x))).join(', ')])) : null;
      // A video cut into frames shows its storyboard instead of the preview frame.
      const vd = hasFrames(i) ? i.video : null;
      const video = vd ? { duration: vd.duration, width: vd.width, height: vd.height, aspect: vd.aspect || aspectOf(vd.width, vd.height), frames: vd.frames || [], storyboard: vd.storyboard || '', storyboard_thumb: vd.storyboard_thumb || '' } : null;
      const first = (a, b) => [a, ...(b || [])].filter(Boolean);
      return { id: String(i.id), page: r.page, kind: i.kind, fmt: r.fmt || '', days, long_running: !isStoppedAd(r) && days >= longDays,
        url: 'https://www.facebook.com/ads/library/?id=' + r.id, files: video ? first(video.storyboard, i.files) : i.files || [], thumbs: video ? first(video.storyboard_thumb, i.thumbs) : i.thumbs || [],
        video, tags, tag_names, notes: l && typeof l.notes === 'string' ? l.notes : '' };
    });
    const done = gallery.filter(g => g.tags);
    const fields = Object.entries(CREATIVE_TAGS).map(([field, t]) => {
      const pool = t.carouselOnly ? done.filter(g => g.kind === 'carousel') : t.videoOnly ? done.filter(g => g.video) : done;
      const values = (t.type === 'bool' ? [true, false] : t.values).map(value => {
        const has = pool.filter(g => (t.multi ? [].concat(g.tags[field] || []) : [g.tags[field]]).includes(value));
        const by = {};
        has.forEach(g => { by[g.page] = (by[g.page] || 0) + 1; });
        const ents = Object.entries(by).sort((a, b) => b[1] - a[1]);
        const top_share = has.length ? share(ents[0][1], has.length) : 0;
        return { value, name: t.type === 'bool' ? BOOL_NAMES[value] : t.names[value], creatives: has.length, share: share(has.length, pool.length), advertisers: ents.length,
          // "none" / "no" is the absence of a device, not a pattern: no strength for it
          top_advertiser: ents.length ? ents[0][0] : null, top_share, strength: value === 'none' || value === false ? null : strengthOf(ents.length, top_share), long_running: has.filter(g => g.long_running).length };
      }).filter(v => v.creatives > 0).sort((a, b) => b.creatives - a.creatives);
      return { field, label: t.label, labeled: pool.length, values };
    }).filter(f => f.values.length);
    const count = s => all.filter(i => i.status === s).length;
    const advertisers = new Set(done.map(g => g.page)).size;
    const failed = all.filter(i => ['expired', 'blocked', 'too_big', 'error'].includes(i.status)).length;
    const warnings = [];
    if (count('expired')) warnings.push({ code: 'creatives_expired', severity: 'warn', message: 'Не скачались ' + count('expired') + ' из ' + all.length + ' креативов: ссылки Meta на картинки уже не действуют. Собери срез заново и сразу запусти fetch_creatives.py.' });
    if (items.length > done.length) warnings.push({ code: 'creatives_unlabeled', severity: 'info', message: 'Скачано ' + items.length + ' креативов, размечено ' + done.length + ': блок «Что на креативах» считается только по размеченным.' });
    if (done.length && advertisers < SMALL_SAMPLE) warnings.push({ code: 'creatives_small', severity: 'warn', message: 'Креативы размечены у ' + advertisers + ' рекламодателей: частоты по картинкам это гипотезы, а не тренд ниши.' });
    // Videos cut into frames: how long and which orientation (from the files, not from labels).
    const cut = gallery.filter(g => g.video);
    const tallyBy = f => cut.reduce((m, g) => { const k = f(g); if (k) m[k] = (m[k] || 0) + 1; return m; }, {});
    const videoFailed = items.filter(i => i.video && i.video.status !== 'ok').length;
    const videos = { analysed: cut.length, failed: videoFailed, durations: tallyBy(g => (Number.isFinite(g.video.duration) ? durationBucket(g.video.duration) : '')), aspects: tallyBy(g => g.video.aspect) };
    if (videoFailed) warnings.push({ code: 'videos_failed', severity: 'info', message: 'Не удалось разобрать на кадры ' + videoFailed + ' видео (ссылка протухла, файл слишком большой или не декодируется): у них остался только кадр-превью.' });
    const tag_fields = Object.entries(CREATIVE_TAGS).map(([field, t]) => ({ field, label: t.label }));
    return { selected: all.length, downloaded: items.length, expired: count('expired'), duplicates: count('duplicate'), failed, labeled: done.length, advertisers, tag_fields, fields, videos, items: gallery, warnings };
  }

  // ---- Hypothesis text checks ----------------------------------------------
  // Heuristics for commonly enforced ad-policy problems and for claims that the
  // client has not confirmed. They flag, they do not certify: Meta reviews
  // ads itself and its policies change, so the final check is Meta's
  // Advertising Standards. Severity: error = fix before use, warn = review,
  // info = good to know.
  const HYP_REQUIRED = ['name', 'angle', 'evidence', 'headline', 'primary_text', 'cta', 'destination', 'test', 'metric', 'risk'];
  const YOU = /\b(you|your|you're)\b|(^|[^а-яіїєґ])(вы|ваш\S*|ты|твой|твоя|у вас|у тебя|ви)(?![а-яіїєґ])/i;
  const ATTR = /\b(overweight|obese|depress\w*|anxi\w*|diabet\w*|bald(?:ing)?|in debt|lonely|infertil\w*|impoten\w*)\b|(лишн\S+ вес|ожирен\S*|депресс\S*|тревожн\S*|диабет\S*|лыс\S*|облыс\S*|долг\S*|одинок\S*|бесплод\S*)/i;
  const TEXT_RULES = [
    { code: 'health_claim', severity: 'warn', re: /\b(cures?|cured|heals?|treats?|miracle|permanent(?:ly)?|100%\s*(?:effective|guaranteed)|guaranteed results?|clinically proven|doctor.recommended)\b|(вылеч\S*|излеч\S*|лечит|чудо\S*|навсегда|назавжди|гарантирован\S* результат|клинически доказан\S*)/i, message: 'Health/result claim: needs substantiation, and Meta restricts absolute or medical claims.' },
    { code: 'before_after', severity: 'warn', re: /before\s*(?:and|&|\/|-)\s*after|до\s*(?:и|\/|-)\s*после|до\s*(?:і|\/|-)\s*після/i, message: 'Before/after wording: restricted, especially for health, weight and body.' },
    { code: 'superlative', severity: 'warn', re: /(#\s?1\b|\bno\.?\s?1\b|\bbest\b|world'?s (?:best|first)|№\s?1|лучш\S+|найкращ\S+)/i, message: 'Superlative ("#1", "best"): needs proof you can show.' },
    { code: 'meta_brand', severity: 'info', re: /\b(facebook|instagram|meta)\b/i, message: 'Mentions a Meta brand name; avoid implying endorsement.' }
  ];
  const nums = (t, re) => [...t.matchAll(re)].map(m => +String(m[1] || m[2]).replace(/,/g, ''));

  // hyps: array of hypothesis objects (hypotheses.json). opts: { client,
  // extraHooks, baseHooks }. Returns [{ name, errors, warnings, findings:
  // [{severity, code, field, message}], visible_text }].
  function lintHypotheses(hyps, opts = {}) {
    const client = opts.client || null;
    const hooks = hookPatterns(opts);
    const SKIP_CLAIM_CHECK = new Set(['персонализация', 'TikTok/вирусность']); // regexes too broad to read as a claim
    return hyps.map((h, i) => {
      const f = [];
      const add = (severity, code, field, message) => f.push({ severity, code, field, message });
      const name = h.name || 'hypothesis #' + (i + 1);
      for (const k of HYP_REQUIRED) {
        const v = h[k];
        if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) add('error', 'missing_field', k, 'Required field is empty.');
      }
      const head = String(h.headline || ''), body = String(h.primary_text || '');
      const all = head + ' ' + body;
      if (head.length > 40) add('warn', 'headline_long', 'headline', 'Headline is ' + head.length + ' characters; about 40 is recommended, longer gets cut off.');
      if (body.length > 125) add('info', 'primary_text_truncated', 'primary_text', 'Only about the first 125 characters show before "See more": the hook and the offer should be inside them.');
      const ph = all.match(/\[[^\]]+\]/g);
      if (ph) add(client ? 'warn' : 'info', 'placeholder', 'headline/primary_text', 'Unfilled placeholders: ' + [...new Set(ph)].join(', ') + (client ? ' (client.json is present: fill them or ask).' : '.'));
      const letters = head.replace(/[^A-Za-zА-Яа-яІіЇїЄєҐґ]/g, '');
      if (letters.length >= 8 && head.replace(/[^A-ZА-ЯІЇЄҐ]/g, '').length / letters.length > 0.6) add('warn', 'all_caps', 'headline', 'Headline is mostly capital letters.');
      if ((all.match(/!/g) || []).length > 3) add('warn', 'exclamation', 'primary_text', 'More than 3 exclamation marks.');
      if (YOU.test(all) && ATTR.test(all)) add('error', 'personal_attributes', 'headline/primary_text', 'Addresses the viewer with a personal attribute (weight, health, debt, ...): ads must not imply you know it.');
      for (const r of TEXT_RULES) if (r.re.test(all)) add(r.severity, r.code, 'headline/primary_text', r.message);
      if (/(today only|last day|ends tonight|only \d+ left|hurry|только сегодня|последний день|осталось \d+|лише сьогодні|залишилось \d+)/i.test(all) && !(client && (client.real_deadline === true || client.real_stock_limit === true))) {
        add('warn', 'urgency', 'headline/primary_text', 'Urgency wording without a confirmed real deadline or stock limit (client.json real_deadline / real_stock_limit).');
      }
      if (client) {
        const t = all.toLowerCase();
        if (/guarantee|money.?back|refund|return|гарант|возврат|повернен/i.test(t)) {
          for (const d of nums(t, /(\d+)[\s-]*(?:day|дн|дней|дня|днів)/gi)) if (has(client.guarantee_days) && d > client.guarantee_days) add('error', 'guarantee_days_overstated', 'primary_text', 'States a ' + d + '-day guarantee, client.json confirms ' + client.guarantee_days + '.');
        }
        for (const r of nums(t, /(\d(?:\.\d)?)\s*(?:★|⭐|stars?\b|\/5|out of 5)|rated\s*(\d(?:\.\d)?)/gi)) if (has(client.reviews_rating) && r > client.reviews_rating + 0.05) add('error', 'rating_overstated', 'headline/primary_text', 'States a rating of ' + r + ', client.json confirms ' + client.reviews_rating + '.');
        for (const n of nums(t, /([\d,]{2,})\+?\s*(?:reviews|customers|happy customers|buyers|отзыв\S*|покупател\S*|клиент\S*)/gi)) if (has(client.reviews_count) && n > client.reviews_count) add('error', 'reviews_overstated', 'headline/primary_text', 'States ' + n + ' reviews/customers, client.json confirms ' + client.reviews_count + '.');
        for (const d of nums(t, /(\d{1,2})\s*%\s*off/gi).concat(nums(t, /(?:скидк\S*|знижк\S*)\s*(?:до\s*)?(\d{1,2})\s*%/gi))) if (has(client.max_discount_pct) && d > client.max_discount_pct) add('error', 'discount_overstated', 'headline/primary_text', 'Offers ' + d + '% off, client.json allows at most ' + client.max_discount_pct + '%.');
        const allowed = [client.price, client.free_shipping_over, ...(client.bundles || []).flatMap(b => nums(String(b), /\$\s?(\d+(?:\.\d+)?)/g))].filter(has);
        for (const price of nums(all, /\$\s?(\d+(?:\.\d+)?)/g)) if (allowed.length && !allowed.some(a => Math.abs(a - price) < 0.005)) add('warn', 'price_not_in_brief', 'headline/primary_text', 'Price $' + price + ' is not among the prices in client.json.');
        const labels = Object.keys(hooks).filter(k => !SKIP_CLAIM_CHECK.has(k) && CLIENT_RULES[k] && hooks[k].test(t));
        for (const fit of checkClientFit(client, labels)) {
          if (fit.status === 'blocked') add('error', 'claims_blocked_hook', 'headline/primary_text', 'Text claims "' + fit.hook + '", which the client said is not true.');
          else if (fit.status === 'unknown') add('warn', 'claims_unconfirmed_hook', 'headline/primary_text', 'Text claims "' + fit.hook + '" but client.json does not confirm it (' + fit.missing.join(', ') + ').');
        }
      }
      const rank = { error: 0, warn: 1, info: 2 };
      f.sort((a, b) => rank[a.severity] - rank[b.severity]);
      return { name, errors: f.filter(x => x.severity === 'error').length, warnings: f.filter(x => x.severity === 'warn').length, findings: f, visible_text: body.slice(0, 125) };
    });
  }

  // ---- Numbers in hypotheses ----
  // A number typed into evidence goes stale when curation.json changes. A hypothesis may list its numbers as
  // facts: [{ metric, value }]; metric is a path into the report (advertisers, ads, campaigns.count, doors.Директ/Messenger,
  // formats_by_advertiser.VIDEO, hook:<name>.advertisers, hook:<name>.ads) and checkFacts compares the value with it.
  function metricValue(report, metric) {
    const m = String(metric || '');
    const hk = /^hook:(.+)\.(advertisers|ads)$/.exec(m);
    if (hk) {
      const hi = report.hypothesis_inputs || {};
      const h = [...(hi.winner_hooks || []), ...(hi.underused_hooks || [])].find(x => x.hook === hk[1]);
      if (h && h[hk[2]] !== undefined) return h[hk[2]];
      return hk[2] === 'ads' && report.hook_freq && report.hook_freq[hk[1]] !== undefined ? report.hook_freq[hk[1]] : undefined;
    }
    let v = report;
    for (const part of m.split('.')) { if (v === null || typeof v !== 'object' || !(part in v)) return undefined; v = v[part]; }
    return typeof v === 'number' ? v : undefined;
  }
  function checkFacts(hyps, report) {
    const out = [];
    (hyps || []).forEach((h, i) => (Array.isArray(h && h.facts) ? h.facts : []).forEach(f => {
      const actual = metricValue(report, f && f.metric);
      const name = (h && h.name) || 'hypothesis #' + (i + 1);
      if (actual === undefined) out.push({ name, metric: f && f.metric, severity: 'error', code: 'fact_unknown_metric', message: 'The report has no number "' + (f && f.metric) + '".' });
      else if (+f.value !== actual) out.push({ name, metric: f.metric, severity: 'error', code: 'fact_mismatch', message: 'The hypothesis says ' + f.value + ' for "' + f.metric + '", the report has ' + actual + ': update the text and the fact.' });
    }));
    return out;
  }

  // ---- Prioritization and test plan ----------------------------------------
  // score = evidence * readiness / effort.
  //  evidence: hypothesis.evidence_strength (strong 3, moderate 2,
  //    structural 2, weak or missing 1);
  //  readiness: 1 if the client confirmed the hypothesis' hook (or it needs no
  //    client fact), 0.5 if not asked yet, 0 if the client said it is not
  //    true; halved again while the text has lint errors;
  //  effort: hypothesis.effort 1 (text only), 2 (new creative), 3 (new page or
  //    asset); default 2.
  // opts: { client, lint: { [name]: { errors } } }.
  function prioritizeHypotheses(hyps, opts = {}) {
    const EV = { strong: 3, moderate: 2, structural: 1, weak: 1 }; // structural = no data of competitors behind it: weighs like weak
    const READY = { ready: 1, 'n/a': 1, unknown: 0.5, blocked: 0 };
    const items = hyps.map((h, i) => {
      const fit = h.hook ? checkClientFit(opts.client || null, [h.hook])[0].status : 'n/a';
      const evidence = EV[h.evidence_strength] || 1;
      const effort = [1, 2, 3].includes(+h.effort) ? +h.effort : 2;
      const lintErrors = ((opts.lint || {})[h.name] || {}).errors || 0;
      const blockers = [];
      if (fit === 'blocked') blockers.push('client said this claim is not true');
      if (fit === 'unknown') blockers.push('client fact not confirmed yet');
      if (lintErrors) blockers.push(lintErrors + ' text error(s) to fix');
      return {
        name: h.name, hook: h.hook || null, variable_type: h.variable_type || 'creative', evidence_strength: h.evidence_strength || 'weak',
        evidence, effort, fit, lint_errors: lintErrors,
        ...(h.evidence_strength === 'structural' ? { note: 'без доказательств из данных конкурентов: гипотеза о структуре оффера или страницы, а не вывод из среза' } : {}),
        score: Math.round(100 * evidence * READY[fit] * (lintErrors ? 0.5 : 1) / effort) / 100,
        launchable: blockers.length === 0, blockers, _i: i
      };
    });
    return items.sort((a, b) => (b.score - a.score) || (b.evidence - a.evidence) || (a._i - b._i))
      .map(({ _i, ...it }, rank) => ({ rank: rank + 1, ...it }));
  }

  // Rounds of at most opts.maxParallel (default 2) tests with different
  // variable types (creative / offer / landing / audience), so simultaneous
  // tests don't confound each other. Tests the client blocked are excluded.
  // Budget per test = variants (2) x events per variant x client.target_cpa;
  // events default to 50 (Meta's usual learning-phase guideline of about 50
  // optimization events per ad set per week; a rule of thumb, verify it) and
  // is null when the target CPA is unknown.
  function planTests(ranked, opts = {}) {
    const client = opts.client || {};
    const events = opts.events || 50, variants = 2, maxParallel = opts.maxParallel || 2;
    const cpa = has(client.target_cpa) ? +client.target_cpa : null;
    const perTest = cpa === null ? null : Math.round(variants * events * cpa);
    const queue = ranked.filter(r => r.score > 0);
    const excluded = ranked.filter(r => r.score === 0).map(r => ({ name: r.name, reason: r.blockers.join('; ') || 'score 0' }));
    const rounds = [];
    while (queue.length) {
      const round = [];
      for (let i = 0; i < queue.length && round.length < maxParallel;) {
        if (round.every(t => t.variable_type !== queue[i].variable_type)) round.push(queue.splice(i, 1)[0]); else i++;
      }
      rounds.push({ round: rounds.length + 1, tests: round.map(t => ({ name: t.name, variable_type: t.variable_type, launchable: t.launchable, blockers: t.blockers })), budget: perTest === null ? null : perTest * round.length });
    }
    return { rounds, excluded, assumptions: { variants_per_test: variants, events_per_variant: events, target_cpa: cpa, per_test_budget: perTest, min_days_per_round: 7, max_parallel_tests: maxParallel } };
  }

  // "Early products" (online stores): groups the running ads into products and
  // checks each one against the criteria of a product-research brief. Rows are
  // the live ads of advertisers that count. cfg comes from a preset's `products`:
  //   min_days / max_days  the age window of the product's oldest live ad (default 7..45)
  //   max_stores           how many stores may already sell it (default 3)
  //   min_price            retail price the ad should reach (default 0 = not checked)
  //   red_flags            { label: regexSource } regulated or excluded categories
  // A product is a group of ads joined by a shared Shopify product handle
  // (/products/<handle> in the link, trailing -2 / -copy removed) or by the same
  // ad copy (first 70 letters and digits of title+body, like creative_clusters, or of
  // the body alone: one product sold under different names). Ads with none
  // are not products (a store's brand ads). The Library shows no views or likes for
  // commercial ads, so "engagement" is not here; scaling is read from new variants
  // and from ads launched in the last 7 days.
  const snippet = r => cut(((r.title ? r.title + ' | ' : '') + (r.body || '')).replace(/\s+/g, ' '), 140);
  const domainStem = u => (isTrackerLink(u || '') ? '' : domainOf(u || '').replace(/\.(?:com|net|org|shop|store|co|io|us|biz|info|app)(?:\.[a-z]{2})?$/, '').replace(/[.-]/g, ' '));

  function earlyProducts(rows, opts = {}) {
    const cfg = opts.config || {};
    const now = opts.now || Date.now() / 1000;
    const currency = String(opts.currency || 'USD').toUpperCase();
    const minDays = Number.isFinite(cfg.min_days) ? cfg.min_days : 7;
    const maxDays = Number.isFinite(cfg.max_days) ? cfg.max_days : 45;
    const maxStores = Number.isFinite(cfg.max_stores) ? cfg.max_stores : 3;
    const minPrice = Number.isFinite(cfg.min_price) ? cfg.min_price : 0;
    const flags = Object.entries(cfg.red_flags || {}).map(([label, src]) => [label, new RegExp(src, 'i')]);
    // soft flags: words that can be a figure of speech ("the moon face cure") or a mild claim. They are shown as a
    // caution next to the product but never remove it or its page; red_flags (conditions, drugs, supplements) do.
    const soft = Object.entries(cfg.soft_flags || {}).map(([label, src]) => [label, new RegExp(src, 'ig')]);
    const age = r => Math.max(0, Math.round((now - r.start) / 86400));
    const textOf = r => ((r.title || '') + ' ' + (r.body || '')).toLowerCase();
    const handleOf = r => {
      const u = unwrapUrl(r.link || '');
      const m = u && /\/products\/([a-z0-9][a-z0-9_-]*)/i.exec(u.pathname);
      return m ? m[1].toLowerCase().replace(/-(?:copy|\d{1,2})$/, '') : '';
    };
    const siteOf = r => (isTrackerLink(r.link || '') ? '' : domainOf(r.link || ''));
    const textKey = r => { const k = textOf(r).replace(/[^a-zа-яіїєґ0-9]/g, ''); return k.length >= 30 ? k.slice(0, 70) : ''; };
    const bodyKey = r => { const k = String(r.body || '').toLowerCase().replace(/[^a-zа-яіїєґ0-9]/g, ''); return k.length >= 40 ? k.slice(0, 70) : ''; };
    // a handle that reads as words is a good product name; "hqasj" is not
    const readable = h => !!h && (h.includes('-') ? h.split('-').filter(x => x.length > 1).length >= 2 : h.length >= 4 && ((h.match(/[aeiouy]/g) || []).length / h.length) >= 0.25);
    const byVariants = (a, b) => (b.variants || 1) - (a.variants || 1) || a.start - b.start;

    // union-find over rows, joined by handle or by copy
    const parent = rows.map((_, i) => i);
    const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const byKey = new Map();
    rows.forEach((r, i) => {
      const h = handleOf(r), t = textKey(r), b = bodyKey(r);
      for (const k of [h && 'h:' + h, t && 't:' + t, b && 'b:' + b].filter(Boolean)) {
        if (byKey.has(k)) parent[find(i)] = find(byKey.get(k)); else byKey.set(k, i);
      }
    });
    const groups = new Map();
    rows.forEach((r, i) => {
      const g = find(i);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(r);
    });

    const products = [];
    for (const rs of groups.values()) {
      const handles = rs.map(handleOf).filter(Boolean);
      const pages = new Set(rs.map(r => r.page));
      if (!handles.length && pages.size < 2) continue; // no product link and not a copied creative: a brand ad, not a product
      const sites = [...new Set(rs.map(siteOf).filter(Boolean))];
      const stores = sites.length || pages.size;
      const ages = rs.map(age);
      const oldest = Math.max(...ages);
      const newest = Math.min(...ages);
      const freshAds = ages.filter(a => a < 7).length;
      const variants = rs.reduce((n, r) => n + (r.variants || 1), 0);
      const amounts = rs.flatMap(r => priceHits(textOf(r), currency).amounts);
      const price = amounts.length ? { min: Math.min(...amounts), max: Math.max(...amounts) } : null;
      const big = rs.map(r => textOf(r) + ' ' + handleOf(r).replace(/-/g, ' ') + ' ' + String(r.page || '').toLowerCase() + ' ' + domainStem(r.link)).join(' ').slice(0, MAX_TEXT);
      const redFlags = flags.filter(([, re]) => re.test(big)).map(([label]) => label);
      const cautions = soft.map(([label, re]) => ({ label, words: [...new Set([...big.matchAll(re)].map(m => m[0].toLowerCase()))].slice(0, 4) })).filter(c => c.words.length);
      const counts = {};
      for (const h of handles) counts[h] = (counts[h] || 0) + 1;
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
      const handle = top ? top[0] : '';
      const sorted = rs.slice().sort(byVariants);
      const checks = {
        window: oldest >= minDays && oldest <= maxDays,
        stores: stores <= maxStores,
        scaling: variants >= 3 || freshAds > 0,
        price: price === null || !minPrice ? null : price.max >= minPrice,
        clean: redFlags.length === 0
      };
      const reasons = [];
      if (!checks.window) reasons.push(oldest < minDays ? 'слишком свежий (' + oldest + ' дн.)' : 'старый (' + oldest + ' дн.)');
      if (!checks.stores) reasons.push('уже ' + stores + ' магазинов');
      if (!checks.clean) reasons.push('красный флаг: ' + redFlags.join(', '));
      if (checks.price === false) reasons.push('цена в рекламе до $' + price.max);
      const cautionText = cautions.map(c => c.label + ': ' + c.words.join(', ')).join('; ');
      products.push({
        name: readable(handle) ? handle.replace(/[-_]/g, ' ') : cut(snippet(sorted[0]), 60),
        handle,
        stores, sites: sites.slice(0, 5), pages: [...pages].slice(0, 5),
        ads: rs.length, variants, oldest_days: oldest, newest_days: newest, fresh_ads: freshAds,
        price, red_flags: redFlags, soft_flags: cautions, caution: cautionText, checks,
        early: checks.window && checks.stores && checks.clean && checks.price !== false,
        strong: checks.window && checks.stores && checks.clean && checks.price !== false && checks.scaling,
        reasons,
        ad_urls: sorted.slice(0, 3).map(r => 'https://www.facebook.com/ads/library/?id=' + r.id),
        store_urls: [...new Set(rs.map(r => { const u = unwrapUrl(r.link || ''); return u && /^https?:$/.test(u.protocol) && !isTrackerLink(r.link || '') ? u.origin + u.pathname : ''; }).filter(Boolean))].slice(0, 3),
        text: snippet(sorted[0])
      });
    }
    // best first: every criterion met and scaling (strong), then every criterion met (early), then more variants, then younger
    products.sort((a, b) => (b.strong - a.strong) || (b.early - a.early) || (b.checks.scaling - a.checks.scaling) || (b.variants - a.variants) || (a.oldest_days - b.oldest_days));
    return {
      criteria: { min_days: minDays, max_days: maxDays, max_stores: maxStores, min_price: minPrice, currency },
      found: products.length,
      early: products.filter(p => p.early).length,
      strong: products.filter(p => p.strong).length,
      in_window: products.filter(p => p.checks.window).length,
      too_old: products.filter(p => p.oldest_days > maxDays).length,
      too_many_stores: products.filter(p => !p.checks.stores).length,
      flagged: products.filter(p => !p.checks.clean).length,
      top: products.slice(0, 40)
    };
  }

  // Aggregates normalized rows into the report shape consumed by SKILL.md's
  // Step 5-7. `opts.now` (unix seconds) lets tests pin "today" instead of
  // depending on the wall clock; defaults to Date.now() otherwise.
  function buildReport(rows, opts = {}) {
    const longDays = opts.longDays || 90;
    const now = opts.now || Date.now() / 1000;
    // Defensive dedup: callers normally pass rows already unique by id
    // (Object.values(M.store)), but buildReport shouldn't double-count if
    // the same ad shows up twice (e.g. rows collected across two runs).
    // Last occurrence wins, matching how window.__mai.store is written.
    rows = [...new Map(rows.map(r => [r.id, r])).values()];
    const age = r => Math.round((now - r.start) / 86400);
    // Stopped ads (only present when the run asked for inactive ads) are reported in
    // their own block: "days since it started" is meaningless for them, so every
    // age statistic below is about the ads that still run.
    const liveRows = rows.filter(r => !isStoppedAd(r));
    const stoppedRows = rows.filter(isStoppedAd);
    const cnt = a => a.reduce((m, k) => (m[k] = (m[k] || 0) + 1, m), {});
    const pages = {};
    for (const r of rows) {
      const p = pages[r.page] || (pages[r.page] = { page: r.page, page_id: r.page_id, library_url: r.page_id ? 'https://www.facebook.com/ads/library/?active_status=active&ad_type=all&view_all_page_id=' + r.page_id : '', ads: 0, oldest_days: 0, newest_days: Infinity, doors: new Set(), sites: new Set(), links: {}, cats: r.cats, page_likes: null, page_url: '' });
      if (Number.isFinite(r.page_likes)) p.page_likes = Math.max(p.page_likes || 0, r.page_likes);
      if (!p.page_url && r.page_url) p.page_url = r.page_url;
      p.ads++;
      if (!isStoppedAd(r)) {
        p.oldest_days = Math.max(p.oldest_days, age(r));
        p.newest_days = Math.min(p.newest_days, age(r));
      }
      p.doors.add(classifyDoor(r));
      const d = domainOf(r.link);
      if (d && isTrackerLink(r.link)) p.tracker = true; // ad-click tracker: not the site, never linked or opened
      else if (d && !/instagram|facebook|fb\.com|fb\.me|m\.me|wa\.me|t\.me/.test(d) && !MARKETPLACES.test(d) && !APP_STORES.test(d) && !SHORT_LINKS.test(d) && !AFFILIATE_LINKS.test(d)) {
        p.sites.add(d);
        const u = unwrapUrl(r.link);
        if (u) { const k = u.origin + u.pathname; p.links[k] = (p.links[k] || 0) + 1; }
      }
      if (strongLocal(r)) p.local = true;
      if (weakLocal(r)) p.weak = (p.weak || 0) + 1;
    }
    const pageList = Object.values(pages)
      .map(({ weak, links, ...p }) => ({ ...p, landing: Object.entries(links).sort((a, b) => b[1] - a[1])[0]?.[0] || '', local: !!p.local || (weak || 0) >= p.ads / 2, platform: [...p.doors].every(d => PLATFORM_DOORS.includes(d)), doors: [...p.doors].join(', '), sites: [...p.sites].join(', ') }))
      .sort((a, b) => b.ads - a.ads);
    // opts.onlineOnly (set by online-niche presets): drop brick-and-mortar
    // pages and big platforms (Amazon, eBay, app-install ads) from the
    // longrun and samples lists. They are still counted and flagged.
    const outOfNiche = new Set(opts.onlineOnly ? pageList.filter(p => p.local || p.platform).map(p => p.page) : []);
    const shopify_stores = pageList.filter(p => /(^|, )[^,]*\.myshopify\.com/.test(p.sites)).map(p => ({ page: p.page, sites: p.sites }));
    const text = r => ((r.title || '') + ' ' + (r.body || '')).toLowerCase();
    // Presets with a products block: a page whose name, or a third of whose ads, hit the preset's red flags
    // (health claims, kids, regulated, brands, local services, flammables) is not a competitor for this brief.
    // It stays out of the lists that show what works (longrun, fresh, samples, stopped), is marked in
    // top_pages (out_of_niche) and is listed with the reasons in products.excluded_pages: nothing disappears silently.
    const redRes = Object.entries((opts.products && opts.products.red_flags) || {}).map(([label, src]) => [label, new RegExp(src, 'i')]);
    const nameRes = Object.entries((opts.products && opts.products.page_name_flags) || {}).map(([label, src]) => [label, new RegExp(src, 'i')]);
    const excludedPages = [];
    if (redRes.length) {
      const per = {};
      for (const r of rows) {
        const nameText = String(r.page || '').toLowerCase();
        const full = (text(r) + ' ' + nameText + ' ' + domainStem(r.link)).slice(0, MAX_TEXT);
        const e = per[r.page] || (per[r.page] = { page: r.page, ads: 0, hit: 0, flags: new Set() });
        e.ads++;
        const nameHits = [...redRes, ...nameRes].filter(([, re]) => re.test(nameText)).map(([l]) => l);
        const hits = redRes.filter(([, re]) => re.test(full)).map(([l]) => l);
        if (nameHits.length) { e.named = true; nameHits.forEach(l => e.flags.add(l)); }
        if (hits.length) { e.hit++; hits.forEach(l => e.flags.add(l)); }
      }
      for (const e of Object.values(per)) {
        if (e.named || e.hit * 3 >= e.ads) {
          excludedPages.push({ page: e.page, ads: e.ads, flagged_ads: e.named ? e.ads : e.hit, flags: [...e.flags] });
          outOfNiche.add(e.page);
        }
      }
      excludedPages.sort((a, b) => b.ads - a.ads || a.page.localeCompare(b.page));
      const marked = Object.fromEntries(excludedPages.map(e => [e.page, e.flags]));
      for (const p of pageList) if (marked[p.page]) p.out_of_niche = marked[p.page];
    }
    // ...and an ad whose own text lacks the words of every query that found it is a loose match of the
    // Library's search, not evidence: it stays in the counts but out of the lists and the products.
    const checkQuery = opts.queryMatch === true || !!(opts.products && opts.products.query_match === true);
    const looseAll = new Set(rows.filter(r => queryMatch(r, null, opts.queryIgnore) === false).map(r => r.id)); // always counted
    const loose = checkQuery ? looseAll : new Set(); // ...and kept out of the lists only when the niche asks for it
    // ...and an ad that does not lead to the advertiser's own site (an affiliate link to Amazon, a marketplace,
    // a phone call, messages, no link) is not a store selling the product: products.doors lists the doors kept.
    const keepDoors = opts.products && Array.isArray(opts.products.doors) && opts.products.doors.length ? new Set(opts.products.doors) : null;
    const offDoor = new Map(keepDoors ? rows.map(r => [r.id, classifyDoor(r)]).filter(([, d]) => !keepDoors.has(d)) : []);
    const fits = r => !outOfNiche.has(r.page) && !loose.has(r.id) && !offDoor.has(r.id);
    const freq = {};
    // opts.extraHooks: { label: regexSource } from a niche preset.
    // opts.baseHooks === false: only the preset's hooks (e.g. a US preset
    // shouldn't report Ukrainian-language hooks that are all zero).
    for (const [k, p] of Object.entries(hookPatterns(opts))) freq[k] = rows.filter(r => p.test(text(r))).length;
    // opts.noise: words from a preset. Pages whose ads mention them are
    // suggested for exclude(); the caller decides, nothing is dropped here.
    const noiseWords = (opts.noise || []).map(w => w.toLowerCase());
    const noiseCount = {};
    if (noiseWords.length) for (const r of rows) if (noiseWords.some(w => text(r).includes(w))) noiseCount[r.page] = (noiseCount[r.page] || 0) + 1;
    const noise_candidates = Object.entries(noiseCount).map(([page, ads]) => ({ page, ads_matching: ads, ads_total: pages[page].ads })).sort((a, b) => b.ads_matching - a.ads_matching);
    const buckets = { '<7': 0, '7-30': 0, '30-90': 0, '90-365': 0, '>365': 0 };
    liveRows.forEach(r => { const a = age(r); buckets[a < 7 ? '<7' : a < 30 ? '7-30' : a < 90 ? '30-90' : a < 365 ? '90-365' : '>365']++; });
    const snip = r => cut(((r.title ? r.title + ' | ' : '') + (r.body || '')).replace(/\s+/g, ' '), 160);
    // Max 2 longrun entries per advertiser, so one advertiser running many
    // copies of the same creative can't fill the whole list.
    const perPage = {};
    // Ranked by creative variants first (many variants of one ad = active
    // testing/scaling), then by age.
    const longrun = liveRows.filter(r => age(r) >= longDays && fits(r)).sort((a, b) => (b.variants - a.variants) || (a.start - b.start))
      .filter(r => (perPage[r.page] = (perPage[r.page] || 0) + 1) <= 2).slice(0, 25)
      .map(r => ({ page: r.page, days: age(r), fmt: r.fmt, variants: r.variants, door: classifyDoor(r), id: r.id, url: 'https://www.facebook.com/ads/library/?id=' + r.id, text: snip(r) }));
    // One sample per advertiser: the oldest ad, i.e. the most battle-tested one.
    const seen = new Set();
    const samples = liveRows.filter(fits).sort((a, b) => a.start - b.start)
      .filter(r => !seen.has(r.page) && seen.add(r.page)).slice(0, 35).map(r => ({ page: r.page, text: snip(r) }));
    // Ads that stopped: how long they ran (end - start), the lower median, how many
    // died within two weeks (a test that did not work) and the longest runs.
    const runDays = r => Math.max(0, Math.round(((r.end || now) - r.start) / 86400));
    const runs = stoppedRows.map(runDays);
    const perStop = {};
    const stopped = {
      ads: stoppedRows.length,
      advertisers: new Set(stoppedRows.map(r => r.page)).size,
      median_run_days: median(runs),
      short_lived: runs.filter(d => d < 14).length,
      top: stoppedRows.filter(fits).sort((a, b) => runDays(b) - runDays(a))
        .filter(r => (perStop[r.page] = (perStop[r.page] || 0) + 1) <= 2).slice(0, 15)
        .map(r => ({ page: r.page, run_days: runDays(r), fmt: r.fmt, variants: r.variants, door: classifyDoor(r), id: r.id, url: 'https://www.facebook.com/ads/library/?id=' + r.id, text: snip(r) }))
    };
    // Prices mentioned in ad text, in opts.currency (UAH by default, USD for
    // US presets); "X instead of Y" / "was X now Y" pairs and "N% off"
    // mentions give the typical discount.
    const currencyUnknown = opts.currencyUnknown === true && !opts.currency;
    const currency = String(opts.currency || 'UAH').toUpperCase();
    const amounts = [];
    const discounts = [];
    const pctOff = [];
    let adsWithPrice = 0;
    for (const r of rows) {
      const h = priceHits(text(r), currency);
      if (!currencyUnknown && h.amounts.length) { adsWithPrice++; amounts.push(...h.amounts); }
      if (!currencyUnknown) discounts.push(...h.discounts); // a percentage does not depend on the currency, an amount does
      pctOff.push(...h.pctOff);
    }
    const med = median;
    const prices = {
      currency: currencyUnknown ? null : currency,
      ...(currencyUnknown ? { currency_unknown: true } : {}),
      ads_with_price: adsWithPrice,
      min: amounts.length ? Math.min(...amounts) : null, median: med(amounts), max: amounts.length ? Math.max(...amounts) : null,
      discount_pairs: discounts.length, median_discount_pct: med(discounts),
      pct_off_mentions: pctOff.length, median_pct_off: med(pctOff)
    };
    // The same ad copy running on several different pages: a page network or
    // a copied creative. Key = first 70 alphanumeric chars of title+body.
    const clusters = {};
    for (const r of rows) {
      const key = text(r).replace(/[^a-zа-яіїєґ0-9]/g, '');
      if (key.length < 30) continue;
      const c = clusters[key.slice(0, 70)] || (clusters[key.slice(0, 70)] = { text: snip(r), pages: new Set(), ads: 0, oldest_days: 0 });
      c.pages.add(r.page); c.ads++; if (!isStoppedAd(r)) c.oldest_days = Math.max(c.oldest_days, age(r));
    }
    const creative_clusters = Object.values(clusters).filter(c => c.pages.size >= 2)
      .map(c => ({ ...c, pages: [...c.pages] })).sort((a, b) => b.pages.length - a.pages.length || b.oldest_days - a.oldest_days).slice(0, 15);
    // Different pages sending traffic to the same own site: one store, several pages.
    const bySite = {};
    for (const p of pageList) for (const s of p.sites.split(', ').filter(Boolean)) (bySite[s] = bySite[s] || []).push(p.page);
    const store_groups = Object.entries(bySite).filter(([, pgs]) => pgs.length >= 2).map(([site, pgs]) => ({ site, pages: pgs })).sort((a, b) => b.pages.length - a.pages.length).slice(0, 15);
    // Inputs for the "ready-made ad hypotheses" report section: what the niche
    // under-uses, and what long-running ads have more often than the rest.
    // Evidence only; writing the hypotheses is Claude's job (see SKILL.md).
    const share = (n, d) => (d ? Math.round(100 * n / d) / 100 : 0);
    const hp = hookPatterns(opts);
    const longRows = liveRows.filter(r => age(r) >= longDays && fits(r));
    const restRows = liveRows.filter(r => !(age(r) >= longDays && fits(r)));
    const tally = (rs, f) => rs.reduce((m, r) => (m[f(r)] = (m[f(r)] || 0) + 1, m), {});
    const top = (rs, f, n) => Object.entries(tally(rs, f)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ value: k, share: share(v, rs.length) }));
    const enough = longRows.length >= 5;
    // A hook seen mostly at one advertiser is that advertiser's habit, not a
    // niche trend, and pages sharing a site are one advertiser. So evidence is
    // counted per advertiser (pages merged through store_groups).
    const parent = {};
    const find = x => { if (parent[x] === undefined) parent[x] = x; return parent[x] === x ? x : (parent[x] = find(parent[x])); };
    for (const pgs of Object.values(bySite)) if (pgs.length >= 2) for (const q of pgs.slice(1)) parent[find(q)] = find(pgs[0]);
    const kwText = [...new Set(rows.flatMap(r => r.kws || []))].map(k => k.toLowerCase());
    // A hook is also circular when a word of its name shares a stem with a query word ("подарок/сертификат" and the query
    // "подарунки партнерам": подар-): the regular expression alone misses other endings and the other language.
    const kwWords = new Set(kwText.flatMap(k => k.split(/[^a-zа-яіїєґ0-9]+/).filter(w => w.length >= 4)));
    const stemCircular = label => String(label || '').toLowerCase().split(/[^a-zа-яіїєґ0-9]+/).filter(w => w.length >= 5).some(w => { const st = w.slice(0, 5); return [...kwWords].some(q => q.startsWith(st)); });
    const circularOf = (label, re) => kwText.some(k => re.test(k)) || stemCircular(label);
    const evidence = (re, rs, label) => {
      const m = rs.filter(r => re.test(text(r)));
      const byE = {};
      m.forEach(r => { const e = find(r.page); byE[e] = (byE[e] || 0) + 1; });
      const ents = Object.entries(byE).sort((x, y) => y[1] - x[1]);
      const seenE = new Set();
      const examples = [...m].sort((x, y) => (y.variants - x.variants) || (x.start - y.start))
        .filter(r => !seenE.has(find(r.page)) && seenE.add(find(r.page))).slice(0, 3)
        .map(r => ({ page: r.page, url: 'https://www.facebook.com/ads/library/?id=' + r.id, text: snip(r) }));
      const advertisers = ents.length, top_share = m.length ? share(ents[0][1], m.length) : 0;
      const strength = strengthOf(advertisers, top_share);
      return { ads: m.length, advertisers, top_advertiser: ents.length ? ents[0][0] : null, top_share, strength, circular: circularOf(label, re), examples };
    };
    const rank = { strong: 0, moderate: 1, weak: 2 };
    const hypothesis_inputs = {
      ads_analyzed: rows.length,
      long_running_ads: longRows.length,
      enough_long_ads: enough,
      underused_hooks: Object.entries(freq).map(([hook, n]) => ({ hook, ads: n, share: share(n, rows.length), advertisers: evidence(hp[hook], rows, hook).advertisers, circular: circularOf(hook, hp[hook]) })).filter(h => h.share <= 0.05).sort((x, y) => x.share - y.share).slice(0, 8),
      winner_hooks: !enough ? [] : Object.entries(hp).map(([hook, re]) => {
        const l = longRows.filter(r => re.test(text(r))).length, o = restRows.filter(r => re.test(text(r))).length;
        const ls = share(l, longRows.length), os = share(o, restRows.length);
        return { hook, long_ads: l, long_share: ls, other_share: os, lift: os ? Math.round(10 * ls / os) / 10 : null, ...evidence(hp[hook], longRows, hook) };
      }).filter(h => h.long_ads >= 3 && (h.lift === null || h.lift >= 1.3)).sort((x, y) => (rank[x.strength] - rank[y.strength]) || (y.long_share - x.long_share)).slice(0, 6),
      winner_formats: enough ? top(longRows, r => r.fmt || '?', 3) : [],
      winner_ctas: enough ? top(longRows, r => ctaLabel(r) || '(нет)', 3) : [],
      winner_doors: enough ? top(longRows, r => classifyDoor(r), 3) : [],
      price_anchors: { currency, median_price: prices.median, median_pct_off: prices.median_pct_off, median_discount_pct: prices.median_discount_pct }
    };
    // Ads launched in the last week: what competitors are testing right now. A
    // young ad is a test, not a proven approach. An advertiser with 3+ fresh ads
    // is in an active testing phase. Max 2 entries per advertiser, like longrun.
    const freshDays = 7;
    const freshRows = liveRows.filter(r => age(r) < freshDays);
    const freshBy = cnt(freshRows.map(r => r.page));
    const perFresh = {};
    const fresh = {
      days: freshDays,
      ads: freshRows.length,
      advertisers: Object.keys(freshBy).length,
      bursts: Object.entries(freshBy).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).map(([page, ads]) => ({ page, ads })),
      top: freshRows.filter(fits).sort((a, b) => (b.variants - a.variants) || (b.start - a.start))
        .filter(r => (perFresh[r.page] = (perFresh[r.page] || 0) + 1) <= 2).slice(0, 25)
        .map(r => ({ page: r.page, days: age(r), fmt: r.fmt, variants: r.variants, cta: ctaLabel(r), door: classifyDoor(r), hooks: Object.keys(hp).filter(k => hp[k].test(text(r))), id: r.id, url: 'https://www.facebook.com/ads/library/?id=' + r.id, text: snip(r) }))
    };
    // Shares by advertiser. The ad counts above count one advertiser as many times as it has ads, and a big advertiser
    // launches dozens of copies of one ad (or a catalog of ads with one text). A campaign is the copies of one ad of one
    // advertiser: the same text and the same picture or video; all catalog ads of an advertiser are one catalog campaign.
    const mediaOf = r => { const u = r.video_url || r.image_url || ''; return u ? mediaKey(u) : ''; };
    const campaignMap = new Map();
    for (const r of rows) {
      const tk = text(r).replace(/[^a-zа-яіїєґ0-9]/g, '').slice(0, 70);
      const key = r.page + '\u0001' + (r.catalog ? 'catalog' : (tk.length >= 10 || mediaOf(r)) ? tk + '|' + mediaOf(r) : 'id:' + r.id);
      const c = campaignMap.get(key) || { page: r.page, ads: 0, catalog: !!r.catalog, text: snip(r), id: r.id, oldest_days: 0, ids: [], live: 0, placements: new Set() };
      c.ads++; c.ids.push(r.id);
      if (!isStoppedAd(r)) {
        c.oldest_days = Math.max(c.oldest_days, age(r));
        c.live++;
        (r.platforms || '').split('|').filter(Boolean).forEach(p => c.placements.add(p));
      }
      campaignMap.set(key, c);
    }
    // Effort, not budget (outside the EU the Library shows no spend): per advertiser, its live campaigns times the
    // placements each runs on (Facebook, Instagram, Messenger, Audience Network), today. Copies of one ad are one campaign,
    // so an advertiser with 40 copies of one ad no longer looks forty times bigger. campaign_days: how long those campaigns
    // have run in sum (persistence). A proxy to rank advertisers, not money.
    const effortBy = {};
    for (const c of campaignMap.values()) {
      if (!c.live) continue;
      const e = effortBy[c.page] || (effortBy[c.page] = { page: c.page, campaigns_live: 0, ads_live: 0, placements: new Set(), score: 0, campaign_days: 0 });
      e.campaigns_live++; e.ads_live += c.live;
      c.placements.forEach(p => e.placements.add(p));
      e.score += Math.max(1, c.placements.size);
      e.campaign_days += Math.max(1, c.oldest_days);
    }
    const effortTotal = Object.values(effortBy).reduce((a, e) => a + e.score, 0);
    const effort = {
      total: effortTotal,
      live_ads: liveRows.length,
      top: Object.values(effortBy).sort((a, b) => b.score - a.score || b.campaign_days - a.campaign_days || a.page.localeCompare(b.page)).slice(0, 15)
        .map(e => ({ page: e.page, campaigns_live: e.campaigns_live, ads_live: e.ads_live, placements: [...e.placements].sort(), score: e.score, share: share(e.score, effortTotal), ads_share: share(e.ads_live, liveRows.length), campaign_days: e.campaign_days }))
    };
    const campaignOf = new Map();
    for (const [k, c] of campaignMap) c.ids.forEach(id => campaignOf.set(id, k));
    const campaigns = {
      count: campaignMap.size,
      copies: rows.length - campaignMap.size,
      groups: [...campaignMap.values()].filter(c => c.ads >= 2).sort((a, b) => b.ads - a.ads || b.oldest_days - a.oldest_days).slice(0, 15)
        .map(c => ({ page: c.page, ads: c.ads, catalog: c.catalog, oldest_days: c.oldest_days, text: c.catalog ? '(каталожные объявления)' : c.text, id: c.id, url: 'https://www.facebook.com/ads/library/?id=' + c.id }))
    };
    const distinctPages = (rs, by) => { const m = {}; rs.forEach(r => { const k = by(r); (m[k] = m[k] || new Set()).add(r.page); }); return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.size])); };
    fresh.campaigns = new Set(freshRows.map(r => campaignOf.get(r.id))).size;
    const topPage = pageList[0];
    const dominant = topPage && rows.length ? { page: topPage.page, ads: topPage.ads, share: topPage.ads / rows.length, campaigns: [...campaignMap.values()].filter(c => c.page === topPage.page).length } : null;
    // What competitors tried and dropped (only when the run asked for stopped ads, --status all or inactive): of the ads
    // that started at least 14 days before the snapshot, the share stopped within 14 days, per format, door and hook. A
    // live ad that is only 13 days old has not had the chance to fail yet, so it is left out. Long survivors alone hide
    // the failed tests; this shows them. advertisers: how many advertisers stand behind a group (1-2 = a habit).
    const KILL_DAYS = 14;
    let survival = null;
    if (stoppedRows.length >= 10) {
      const eligible = rows.filter(r => Number.isFinite(r.start) && now - r.start >= KILL_DAYS * 86400);
      const killed = r => isStoppedAd(r) && Number.isFinite(r.end) && runDays(r) < KILL_DAYS;
      const group = f => {
        const g = {};
        for (const r of eligible) for (const k of [].concat(f(r))) { const e = g[k] || (g[k] = { value: k, ads: 0, killed: 0, pages: new Set() }); e.ads++; if (killed(r)) e.killed++; e.pages.add(r.page); }
        return Object.values(g).filter(e => e.ads >= 5).map(e => ({ value: e.value, ads: e.ads, killed: e.killed, rate: share(e.killed, e.ads), advertisers: e.pages.size }))
          .sort((a, b) => b.rate - a.rate || b.ads - a.ads || a.value.localeCompare(b.value));
      };
      const k = eligible.filter(killed).length;
      survival = {
        days: KILL_DAYS, eligible: eligible.length, killed: k, rate: share(k, eligible.length),
        by_format: group(r => r.fmt || '?'), by_door: group(classifyDoor), by_hook: group(r => Object.keys(hp).filter(h => hp[h].test(text(r))))
      };
    }
    return {
      ads: rows.length,
      advertisers: pageList.length,
      single_ad_advertisers: pageList.filter(p => p.ads === 1).length,
      doors: cnt(rows.map(classifyDoor)),
      ctas: cnt(rows.map(r => ctaLabel(r) || '(нет)')),
      cta_types: cnt(rows.map(r => r.cta_type).filter(Boolean)),
      ai_made_ads: rows.filter(r => r.ai_made === true).length,
      platforms: cnt(rows.flatMap(r => (r.platforms || '').split('|').filter(Boolean))),
      formats: cnt(rows.map(r => r.fmt || '?')),
      formats_by_advertiser: distinctPages(rows, r => r.fmt || '?'),
      doors_by_advertiser: distinctPages(rows, classifyDoor),
      ctas_by_advertiser: distinctPages(rows, r => ctaLabel(r) || '(нет)'),
      platforms_by_advertiser: (() => { const m = {}; rows.forEach(r => (r.platforms || '').split('|').filter(Boolean).forEach(p => (m[p] = m[p] || new Set()).add(r.page))); return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.size])); })(),
      hook_advertisers: Object.fromEntries(Object.entries(hp).map(([k, re]) => [k, new Set(rows.filter(r => re.test(text(r))).map(r => r.page)).size])),
      effort,
      survival,
      age_buckets: buckets,
      age_buckets_by_advertiser: distinctPages(liveRows, r => { const a = age(r); return a < 7 ? '<7' : a < 30 ? '7-30' : a < 90 ? '30-90' : a < 365 ? '90-365' : '>365'; }),
      campaigns,
      dominant,
      hook_freq: freq,
      hypothesis_inputs,
      catalog_ads: rows.filter(r => r.catalog).length,
      local_pages: pageList.filter(p => p.local).map(p => p.page),
      platform_pages: pageList.filter(p => p.platform).map(p => p.page),
      shopify_stores,
      creative_clusters,
      store_groups,
      noise_candidates,
      prices,
      top_pages: pageList.slice(0, 15),
      longrun,
      fresh,
      products: opts.products ? { ...earlyProducts(liveRows.filter(fits), { now, currency, config: opts.products }), excluded_count: excludedPages.length, excluded_pages: excludedPages, query_check: checkQuery, loose_ads: loose.size, ads_checked: rows.length,
        doors_kept: keepDoors ? [...keepDoors] : null, other_door_ads: offDoor.size, other_doors: cnt([...offDoor.values()]) } : null,
      query_check: { loose_ads: looseAll.size, ads_checked: rows.length, enforced: checkQuery },
      status_counts: { active: liveRows.length, stopped: stoppedRows.length },
      stopped,
      samples
    };
  }

  // Serializes rows to CSV (quoted, internal quotes doubled, whitespace
  // collapsed so multi-line ad bodies stay on one CSV line).
  function toCsv(rows) {
    const cols = ['id', 'page', 'start', 'active', 'fmt', 'variants', 'cta', 'link', 'platforms', 'kws', 'title', 'body', 'page_id', 'page_likes', 'caption', 'cta_type', 'ai_made', 'page_url', 'end', 'image_url', 'video_url', 'card_image_urls'];
    const esc = v => {
      let s = String(Array.isArray(v) ? v.join('; ') : (v ?? '')).replace(/\s+/g, ' ');
      // Ad text/page names/CTAs are untrusted third-party input. A value
      // starting with = + - @ is read as a formula by Excel/Sheets when the
      // CSV is opened — prefix it with a quote so it's treated as text.
      // Leading spaces are dropped first: " =..." is a formula too for some spreadsheet imports.
      if (/^\s*[=+\-@]/.test(s)) s = "'" + s.trimStart();
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const lines = rows.map(r => cols.map(c => esc(c === 'start' ? new Date(r.start * 1000).toISOString().slice(0, 10) : c === 'end' ? (isStoppedAd(r) && r.end ? new Date(r.end * 1000).toISOString().slice(0, 10) : '') : r[c])).join(','));
    return [cols.join(',')].concat(lines).join('\n');
  }

  // Inverse of toCsv: reads an ads.csv back into rows shaped like the store.
  // Undoes the formula-injection quote prefix. Fields never contain newlines
  // (toCsv collapses whitespace), so a line-based parse is safe.
  // A real CSV reader (RFC 4180): quoted and unquoted fields, doubled quotes, a comma or a line break inside quotes, CRLF or LF,
  // a BOM. The old reader accepted only fully quoted fields and silently returned empty rows for a file saved by another
  // program (a spreadsheet, a script without QUOTE_ALL): 2 advertisers instead of 100.
  function csvRecords(text) {
    const s = String(text).replace(/^\uFEFF/, '');
    const recs = [];
    let rec = [], f = '', q = false, any = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"' && f === '') { q = true; any = true; }
      else if (c === ',') { rec.push(f); f = ''; any = true; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        if (any || f !== '' || rec.length) { rec.push(f); recs.push(rec); }
        rec = []; f = ''; any = false;
      } else { f += c; any = true; }
    }
    if (any || f !== '' || rec.length) { rec.push(f); recs.push(rec); }
    return recs;
  }

  function parseCsv(text) {
    const recs = csvRecords(text);
    if (!recs.length) return [];
    const cols = recs[0].map(c => c.trim());
    const field = v => (/^'[=+\-@]/.test(v) ? v.slice(1) : v);
    return recs.slice(1).map(rec => {
      const v = rec.map(field);
      const o = {};
      cols.forEach((k, i) => { o[k] = v[i]; });
      o.start = Date.parse(o.start + 'T00:00:00Z') / 1000;
      o.variants = +o.variants || 1;
      o.kws = (o.kws || '').split('; ').filter(Boolean);
      // columns added later: files from older versions simply lack them
      o.page_likes = o.page_likes === undefined || o.page_likes === '' ? null : +o.page_likes;
      o.ai_made = o.ai_made === 'true' ? true : o.ai_made === 'false' ? false : null;
      o.end = o.end ? Date.parse(o.end + 'T00:00:00Z') / 1000 : null; // only stopped ads carry a stop date
      return o;
    });
  }

  // Compares two snapshots (arrays of rows) of the same queries, taken at
  // opts.prevTs and opts.currTs (unix seconds). An ad missing from the newer
  // snapshot is NOT necessarily stopped: the library shows only the top of
  // each result list (~120 ads). A stop is "high" confidence only if one of
  // the ad's queries was re-run and that run was not saturated (fewer than
  // opts.cap ads), i.e. it would have listed the ad if it were still active.
  function diffSnapshots(prev, curr, opts = {}) {
    // Stopped ads (an inactive/all run) are not part of the "running now" feed that
    // the comparison is about.
    prev = prev.filter(r => !isStoppedAd(r));
    curr = curr.filter(r => !isStoppedAd(r));
    const cap = opts.cap || 90;
    const interval_days = Math.round((opts.currTs - opts.prevTs) / 86400);
    const P = new Map(prev.map(r => [r.id, r]));
    const C = new Map(curr.map(r => [r.id, r]));
    const kwCount = rows => { const m = {}; rows.forEach(r => (r.kws || []).forEach(k => { m[k] = (m[k] || 0) + 1; })); return m; };
    const kwCurr = kwCount(curr);
    const ageAtPrev = r => Math.round((opts.prevTs - r.start) / 86400);
    const url = id => 'https://www.facebook.com/ads/library/?id=' + id;
    const snip = r => cut(((r.title ? r.title + ' | ' : '') + (r.body || '')).replace(/\s+/g, ' '), 140);
    const reliable = r => (r.kws || []).some(k => k in kwCurr && kwCurr[k] < cap);

    const stopped = prev.filter(r => !C.has(r.id)).map(r => ({
      page: r.page, id: r.id, url: url(r.id), age_at_prev: ageAtPrev(r), variants: r.variants,
      confidence: reliable(r) ? 'high' : 'low', text: snip(r)
    }));
    const stoppedHigh = stopped.filter(s => s.confidence === 'high');
    const fresh = curr.filter(r => !P.has(r.id));
    const survivors = curr.filter(r => P.has(r.id));

    // Young tests (< 30 days old at the first snapshot) that are gone vs still running.
    const young = prev.filter(r => ageAtPrev(r) < 30 && reliable(r));
    const youngGone = young.filter(r => !C.has(r.id)).length;

    const count = rows => rows.reduce((m, r) => (m[r.page] = (m[r.page] || 0) + 1, m), {});
    const pp = count(prev), pc = count(curr);
    const highIds = new Set(stoppedHigh.map(s => s.id));
    const gonePages = Object.keys(pp).filter(p => !(p in pc) && prev.filter(r => r.page === p).every(r => highIds.has(r.id)));
    const newPages = Object.keys(pc).filter(p => !(p in pp)).map(p => ({ page: p, ads: pc[p] })).sort((a, b) => b.ads - a.ads);
    const grew = Object.keys(pc).filter(p => p in pp && pc[p] - pp[p] >= 3).map(p => ({ page: p, prev: pp[p], curr: pc[p] })).sort((a, b) => (b.curr - b.prev) - (a.curr - a.prev));

    // Inputs for hypotheses from dynamics (SKILL.md): which hooks the failed
    // young tests had more often than the survivors, which hooks the ads that
    // gained creative variants have, what new advertisers bring, and how the
    // format mix moved. Same caution as the report: counted per advertiser,
    // with a strength label, and failures only from confident stops.
    const round2 = x => Math.round(100 * x) / 100;
    const shareOf = (n, d) => (d ? round2(n / d) : 0);
    const hooksHere = hookPatterns(opts.hookOpts || {});
    const txt = r => ((r.title || '') + ' ' + (r.body || '')).toLowerCase();
    const spread = rs => {
      const by = {};
      rs.forEach(r => { by[r.page] = (by[r.page] || 0) + 1; });
      const e = Object.entries(by).sort((a, b) => b[1] - a[1]);
      const top_share = rs.length ? shareOf(e[0][1], rs.length) : 0;
      const advertisers = e.length;
      return { advertisers, top_advertiser: e.length ? e[0][0] : null, top_share, strength: strengthOf(advertisers, top_share) };
    };
    const goneYoung = young.filter(r => !C.has(r.id));
    const keptYoung = young.filter(r => C.has(r.id));
    const enoughFailures = young.length >= 20 && goneYoung.length >= 5;
    const growers = survivors.filter(r => r.variants > P.get(r.id).variants);
    const newPageSet = new Set(Object.keys(pc).filter(p => !(p in pp)));
    const entrantRows = curr.filter(r => newPageSet.has(r.page));
    const mixOf = rs => rs.reduce((m, r) => { const k = r.fmt || '?'; m[k] = (m[k] || 0) + 1; return m; }, {});
    const [mp, mc] = [mixOf(prev), mixOf(curr)];
    const dynamics = {
      failed_hooks_enough_data: enoughFailures,
      failed_hooks: !enoughFailures ? [] : Object.entries(hooksHere).map(([hook, re]) => {
        const g = goneYoung.filter(r => re.test(txt(r))), k = keptYoung.filter(r => re.test(txt(r)));
        const gs = shareOf(g.length, goneYoung.length), ks = shareOf(k.length, keptYoung.length);
        return { hook, gone_ads: g.length, gone_share: gs, kept_share: ks, lift: ks ? Math.round(10 * gs / ks) / 10 : null, ...spread(g) };
      }).filter(h => h.gone_ads >= 3 && (h.lift === null || h.lift >= 1.5)).sort((a, b) => b.gone_share - a.gone_share).slice(0, 6),
      scaling_hooks: Object.entries(hooksHere).map(([hook, re]) => {
        const m = growers.filter(r => re.test(txt(r)));
        return { hook, ads: m.length, ...spread(m) };
      }).filter(h => h.ads >= 2).sort((a, b) => b.ads - a.ads).slice(0, 6),
      scaling_examples: growers.slice().sort((a, b) => (b.variants - P.get(b.id).variants) - (a.variants - P.get(a.id).variants)).slice(0, 5)
        .map(r => ({ page: r.page, url: url(r.id), variants_prev: P.get(r.id).variants, variants_curr: r.variants, text: snip(r) })),
      new_entrants: {
        pages: newPageSet.size,
        top: Object.entries(count(entrantRows)).sort((a, b) => b[1] - a[1]).slice(0, 5).filter(([, n]) => n >= 2).map(([page, n]) => {
          const rs = entrantRows.filter(r => r.page === page);
          return { page, ads: n, formats: Object.keys(mixOf(rs)), hooks: Object.entries(hooksHere).filter(([, re]) => rs.some(r => re.test(txt(r)))).map(([h]) => h), example: snip(rs[0]) };
        })
      },
      format_shift: [...new Set([...Object.keys(mp), ...Object.keys(mc)])]
        .map(fmt => ({ fmt, prev_share: shareOf(mp[fmt] || 0, prev.length), curr_share: shareOf(mc[fmt] || 0, curr.length) }))
        .filter(f => Math.abs(f.curr_share - f.prev_share) >= 0.05).sort((a, b) => Math.abs(b.curr_share - b.prev_share) - Math.abs(a.curr_share - a.prev_share))
    };
    return {
      interval_days,
      prev_ads: prev.length, curr_ads: curr.length,
      survived: survivors.length,
      new_ads: { count: fresh.length, top: fresh.sort((a, b) => b.variants - a.variants).slice(0, 25).map(r => ({ page: r.page, id: r.id, url: url(r.id), variants: r.variants, text: snip(r) })) },
      stopped: { count: stopped.length, high_confidence: stoppedHigh.length, top: stopped.sort((a, b) => (a.confidence === b.confidence ? 0 : a.confidence === 'high' ? -1 : 1) || b.variants - a.variants).slice(0, 25) },
      young_tests: { ads: young.length, gone: youngGone, gone_share: young.length ? Math.round(100 * youngGone / young.length) / 100 : null },
      scaling: survivors.filter(r => r.variants > P.get(r.id).variants).map(r => ({ page: r.page, id: r.id, url: url(r.id), variants_prev: P.get(r.id).variants, variants_curr: r.variants })).sort((a, b) => (b.variants_curr - b.variants_prev) - (a.variants_curr - a.variants_prev)).slice(0, 25),
      pages: { new: newPages.slice(0, 25), gone: gonePages.slice(0, 25), grew: grew.slice(0, 25) },
      dynamics
    };
  }

  // ==========================================================================
  // Browser glue — installs window.__mai, intercepts fetch/XHR, drives
  // scroll. Skipped entirely outside a browser (e.g. when required in Node
  // for tests), since `window` won't exist there.
  // ==========================================================================
  function installBrowser() {
    if (typeof window === 'undefined') return null;
    if (window.__mai) return 'already installed: ' + Object.keys(window.__mai.store).length + ' ads in store';
    // rateLimited counts "Rate limit exceeded" replies since the last collect():
    // Meta sends them instead of the next page of results, so the query then
    // holds only its first batch (~30 ads), not everything the Library counts.
    const M = window.__mai = { ads: {}, store: {}, rateLimited: 0 };
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(walk); return; }
      if (o.ad_archive_id && o.snapshot) M.ads[o.ad_archive_id] = o;
      for (const k in o) walk(o[k]);
    };
    const eat = (t) => {
      if (t && t.includes('Rate limit exceeded')) M.rateLimited++;
      if (!t || !t.includes('ad_archive_id')) return;
      for (const line of t.split('\n')) { try { walk(JSON.parse(line)); } catch (e) {} }
    };
    // Scans <script type="application/json"> tags for the SSR-embedded ad
    // batch (the "first load" data path from CLAUDE.md section 2). Exposed
    // as a closure, not just a one-off call, because a CLI driver that
    // installs this file via page.add_init_script runs it before the DOM
    // exists — the scan finds nothing at install time there. M.collect()
    // re-runs it on every call so that path still gets picked up once the
    // page has actually rendered, without duplicating this logic in Python.
    // Each tag is eaten once: after an in-page search the first page's tags
    // stay in the DOM, and re-reading them tagged old ads with the new query.
    const seenScripts = new Set();
    const scanEmbeddedJson = () => document.querySelectorAll('script[type="application/json"]').forEach(s => {
      if (seenScripts.has(s)) return;
      seenScripts.add(s);
      eat(s.textContent);
    });
    scanEmbeddedJson();
    const oo = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u, ...r) {
      if (String(u).includes('graphql')) this.addEventListener('load', () => eat(this.responseText));
      return oo.call(this, m, u, ...r);
    };
    const of = window.fetch;
    window.fetch = async function (...a) {
      const r = await of.apply(this, a);
      try { const u = (a[0] && a[0].url) || String(a[0]); if (u.includes('graphql')) r.clone().text().then(eat); } catch (e) {}
      return r;
    };
    // Adaptive: keeps scrolling until the buffer stops growing for 3 rounds
    // in a row (late GraphQL responses used to be missed by a fixed number
    // of rounds), capped at `n` rounds. Each round waits 1.2s.
    M.scroll = async (n = 15) => {
      let idle = 0, last = Object.keys(M.ads).length;
      // At least 5 rounds and 4 idle rounds before stopping: the first page
      // after opening loads slowly and stopped early in a live run
      // (30 ads vs 114 on the next queries).
      for (let i = 0; i < n && (idle < 4 || i < 5); i++) {
        window.scrollTo(0, document.body.scrollHeight);
        await new Promise(r => setTimeout(r, 1200));
        if (M.rateLimited >= 2) break; // more scrolling only sends more refused requests
        const now = Object.keys(M.ads).length;
        idle = now > last ? 0 : idle + 1;
        last = now;
      }
      window.scrollTo(0, 0);
      return Object.keys(M.ads).length + ' ads buffered';
    };
    M.collect = (kw) => {
      scanEmbeddedJson();
      let n = 0;
      for (const [id, node] of Object.entries(M.ads)) {
        const rec = normalizeAd(node, kw);
        const prevKws = (M.store[id] && M.store[id].kws) || [];
        rec.kws = (kw && !prevKws.includes(kw)) ? prevKws.concat([kw]) : prevKws.slice();
        M.store[id] = rec;
        n++;
      }
      M.ads = {};
      const rateLimited = M.rateLimited > 0;
      M.rateLimited = 0;
      const shown = resultCountOf(document.body.innerText);
      return { kw, captured: n, library_says: shown, total_unique: Object.keys(M.store).length, rate_limited: rateLimited };
    };
    // Restores records collected on earlier pages (scrape.py opens each query
    // by URL, which starts a new page and a new __mai). Queries are merged.
    M.load = (records) => {
      let n = 0;
      for (const [id, rec] of Object.entries(records || {})) {
        const cur = M.store[id];
        M.store[id] = cur ? { ...rec, kws: [...new Set([...(rec.kws || []), ...(cur.kws || [])])] } : rec;
        n++;
      }
      return n + ' records loaded';
    };
    M.exclude = (names) => { let k = 0; for (const [id, r] of Object.entries(M.store)) if (names.includes(r.page)) { delete M.store[id]; k++; } return k + ' removed'; };
    M.buildQueries = buildQueries;
    M.currencyForCountry = currencyForCountry;
    M.parseEuDetails = parseEuDetails;
    M.videoFramePlan = videoFramePlan; // used by fetch_creatives.py's frame extractor page
    M.aspectOf = aspectOf;
    M.pickEuAds = pickEuAds;
    M.isEuCountry = isEuCountry;
    M.siteFacts = siteFacts;
    M.compareAdVsSite = compareAdVsSite;
    M.report = (opts = {}) => buildReport(Object.values(M.store), opts);
    M.csv = () => toCsv(Object.values(M.store));
    return 'installed: ' + Object.keys(M.ads).length + ' ads buffered from first page';
  }

  const installResult = installBrowser();

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { collectedPages, withSearchRows, searchVsFull, igHandleOf, nextStepDoor, profileFunnel, scrubNote, ctaLabel, CTA_LABELS, geoCheck, HOOK_PATTERNS, payerDiffers, pick, domainOf, resultCountOf, libraryCount, completeness, robustness, buildQueries, firstNonEmptyCard, normalizeAd, classifyDoor, buildReport, toCsv, parseCsv, diffSnapshots, siteFacts, compareAdVsSite, isTrackerLink, earlyProducts, queryMatch, checkClientFit, serviceEconomics, lintHypotheses, checkFacts, metricValue, prioritizeHypotheses, planTests, applyCuration, queryStats, currencyForCountry, seasonWarnings, snapshotWarnings, nextSteps, suggestQueries, marketVocabulary, queryLang, isEuCountry, pickEuAds, parseEuDetails, euSummary, strengthOf, CREATIVE_TAGS, creativeMedia, selectCreatives, lintCreatives, creativesSummary, videoFramePlan, aspectOf };
  }

  return installResult;
})();
