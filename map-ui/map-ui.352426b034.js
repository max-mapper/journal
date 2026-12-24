/* map-ui.js: shared code of the journal map pages (kidfriendly, japan-travel, tokyo-bike-shops).
   A page gives window.MAP_PAGE (its configuration and texts, see src/pages/*.js) and its data files; everything
   else is here: search, categories, filters, the list, the place card, saved places, share links, language, saved state.
   Plain JS, no framework. Map: MapLibre GL JS 4.7.1 + OpenFreeMap positron. */
(function () {
  'use strict';
  const P = window.MAP_PAGE; if (!P || !window.maplibregl) return;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (x) => typeof x === 'number' && isFinite(x);
  const okLngLat = (lng, lat) => num(lng) && num(lat) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
  const phone = () => matchMedia('(max-width: 700px)').matches;
  const store = { get(k) { try { const s = JSON.parse(localStorage.getItem(k) || 'null'); return s && typeof s === 'object' ? s : null; } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode or full: carry on unsaved */ } } };
  // Today in Tokyo, whatever the visitor's time zone: event dates are Japanese dates.
  const TODAY = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

  /* ---------------- icons ---------------- */
  const svg = (p) => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + p + '</svg>';
  const IC = {
    search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>'),
    filters: svg('<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>'),
    x: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
    back: svg('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
    go: svg('<path d="M12 2.8 21.2 12 12 21.2 2.8 12Z"/><path d="M9.5 14.500V12a1 1 0 0 1 1-1h4M12.8 9l2 2-2 2"/>'),
    web: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9S9.6 5.5 12 3Z"/>'),
    save: svg('<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4.200L6 20V5a1 1 0 0 1 1-1Z"/>'),
    share: svg('<path d="M12 15V3.500M8 7l4-4 4 4M7 11H6a1.5 1.5 0 0 0-1.5 1.500v6A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.500v-6A1.5 1.5 0 0 0 18 11h-1"/>'),
    info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.600v.1"/>'),
    near: svg('<circle cx="12" cy="12" r="6.500"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3"/>'),
  };

  /* ---------------- texts shared by all pages (page texts are in P.text) ---------------- */
  const plural = (n, one, many) => nf(n) + ' ' + (n === 1 ? one : many); // nf: number in the page language, defined below
  const TX = {
    en: { search: 'Search places', searchLabel: 'Search by name, address or notes', clearSearch: 'Clear search', back: 'Back', filters: 'Filters', reset: 'Reset', close: 'Close', about: 'About this map', categories: 'Categories', places: 'Places', expand: 'Show or hide the list',
      apply: (n) => 'Show ' + plural(n, 'place', 'places'), inArea: (n) => plural(n, 'place', 'places') + ' in this area', results: (n, q) => plural(n, 'result', 'results') + ' for “' + q + '”', savedHead: (n) => plural(n, 'saved place', 'saved places'),
      loading: 'Loading places…', loadFail: 'The places could not be loaded', loadFailHint: 'Check your connection and try again.', retry: 'Try again', detailsLoading: 'Loading details…', detailsFail: 'The details could not be loaded.',
      noneArea: 'No places in this area', noneAreaHint: (n) => plural(n, 'place matches', 'places match') + ' elsewhere on the map.', showAll: 'Show on the map',
      noneFilter: 'No places match these filters', noneCats: 'No category is switched on', noneCatsHint: 'Turn on a category at the top.', noneSearch: (q) => 'No places match “' + q + '”', noneSearchHint: 'Check the spelling, or try the name in Japanese.', resetFilters: 'Reset filters', noneSaved: 'No saved places',
      rest: (n) => 'Zoom in or search to see the other ' + nf(n) + '.', restSearch: (n) => nf(n) + ' more. Add a word to narrow the search.', otherCats: 'In categories that are switched off',
      show: 'Show', all: 'All', placesOnly: 'Places', datedOnly: 'Events & seasonal', showEnded: 'Include events that have ended', moreTags: (n) => n + ' more', fewerTags: 'Fewer',
      directions: 'Directions', directionsT: 'Directions in Google Maps', website: 'Website', save: 'Save', saved: 'Saved', share: 'Share', savedToast: 'Saved. It is under “Saved” at the top.', unsavedToast: 'Removed from saved places', copied: 'Link copied',
      hours: 'Hours', price: 'Price', address: 'Address', ended: ' (ended)', notyet: ' (not started)', to: ' – ', yearly: 'Seasonal: check the dates before you go', until: (d) => 'Until ' + d, from: (d) => 'From ' + d, endedS: 'Ended', seasonalS: 'Seasonal',
      approx: 'Position is approximate (found by name).', pos: (s, c) => 'Pin placed by: ' + s + ' (confidence ' + c + '%)', posts: 'Instagram posts', others: (n) => 'and ' + n + ' more', allPosts: (n) => '+' + n + ' more',
      lastpos: 'Your last found position', zin: 'Zoom in', zout: 'Zoom out', find: 'Find my location', wide: 'Zoom in or search to shorten the list.', nearMe: 'Places near me', noLocation: 'Your location is not available. Check the browser permission.',
      language: 'Language', legend: 'On the map', otherMaps: 'Other maps', legendDated: 'White centre: event or seasonal opening', legendRing: 'Ring: position found by name, may be off', stat: (n, b) => plural(n, 'place', 'places') + ' · updated ' + b, gone: 'This place is no longer on the map.' },
    ja: { search: '場所を検索', searchLabel: '名前・住所・説明で検索', clearSearch: '検索を消す', back: '戻る', filters: '絞り込み', reset: 'リセット', close: '閉じる', about: 'この地図について', categories: 'カテゴリー', places: '場所の一覧', expand: '一覧を開く・閉じる',
      apply: (n) => nf(n) + '件を表示', inArea: (n) => 'このエリアに' + nf(n) + '件', results: (n, q) => '「' + q + '」の検索結果 ' + nf(n) + '件', savedHead: (n) => '保存した場所 ' + nf(n) + '件',
      loading: '読み込み中…', loadFail: '場所を読み込めませんでした', loadFailHint: '通信状態を確認して、もう一度お試しください。', retry: 'もう一度試す', detailsLoading: '詳細を読み込み中…', detailsFail: '詳細を読み込めませんでした。',
      noneArea: 'このエリアにはありません', noneAreaHint: (n) => '地図のほかの場所に' + nf(n) + '件あります。', showAll: '地図に表示',
      noneFilter: '条件に合う場所がありません', noneCats: 'カテゴリーがすべてオフです', noneCatsHint: '上のカテゴリーをオンにしてください。', noneSearch: (q) => '「' + q + '」に合う場所がありません', noneSearchHint: '表記を変えてお試しください。', resetFilters: '絞り込みをリセット', noneSaved: '保存した場所はありません',
      rest: (n) => 'ほか' + nf(n) + '件は、地図を拡大するか検索すると表示されます。', restSearch: (n) => 'ほか' + nf(n) + '件。言葉を足すと絞り込めます。', otherCats: 'オフのカテゴリーにある場所',
      show: '表示', all: 'すべて', placesOnly: 'スポット', datedOnly: 'イベント・季節限定', showEnded: '終了したイベントも表示', moreTags: (n) => 'ほか' + n + '件', fewerTags: '少なく表示',
      directions: '経路', directionsT: 'Google マップで経路を見る', website: '公式サイト', save: '保存', saved: '保存済み', share: '共有', savedToast: '保存しました。上の「保存済み」にあります。', unsavedToast: '保存を取り消しました', copied: 'リンクをコピーしました',
      hours: '営業時間', price: '料金', address: '住所', ended: '（終了）', notyet: '（開始前）', to: '〜', yearly: '季節営業：お出かけ前に営業期間をご確認ください', until: (d) => d + 'まで', from: (d) => d + 'から', endedS: '終了', seasonalS: '季節営業',
      approx: '位置はおおよそです（名前で検索）。', pos: (s, c) => '位置の根拠：' + s + '（確度' + c + '%）', posts: 'Instagramの投稿', others: (n) => 'ほか' + n + '件', allPosts: (n) => 'ほか' + n + '件',
      lastpos: '前回の現在地', zin: '拡大', zout: '縮小', find: '現在地を表示', wide: '地図を拡大するか、検索すると絞り込めます。', nearMe: '現在地の近く', noLocation: '現在地を取得できません。ブラウザーの許可設定をご確認ください。',
      language: '言語', legend: '地図の見かた', otherMaps: 'ほかの地図', legendDated: '中が白：イベント・季節限定', legendRing: '輪：名前から割り出した位置（ずれている場合があります）', stat: (n, b) => nf(n) + '件 · ' + b + ' 更新', gone: 'この場所は地図からなくなりました。' },
  };
  const PREF_JA = { Hokkaido: '北海道', Aomori: '青森県', Iwate: '岩手県', Miyagi: '宮城県', Akita: '秋田県', Yamagata: '山形県', Fukushima: '福島県', Ibaraki: '茨城県', Tochigi: '栃木県', Gunma: '群馬県', Saitama: '埼玉県', Chiba: '千葉県', Tokyo: '東京都', Kanagawa: '神奈川県', Niigata: '新潟県', Toyama: '富山県', Ishikawa: '石川県', Fukui: '福井県', Yamanashi: '山梨県', Nagano: '長野県', Gifu: '岐阜県', Shizuoka: '静岡県', Aichi: '愛知県', Mie: '三重県', Shiga: '滋賀県', Kyoto: '京都府', Osaka: '大阪府', Hyogo: '兵庫県', Nara: '奈良県', Wakayama: '和歌山県', Tottori: '鳥取県', Shimane: '島根県', Okayama: '岡山県', Hiroshima: '広島県', Yamaguchi: '山口県', Tokushima: '徳島県', Kagawa: '香川県', Ehime: '愛媛県', Kochi: '高知県', Fukuoka: '福岡県', Saga: '佐賀県', Nagasaki: '長崎県', Kumamoto: '熊本県', Oita: '大分県', Miyazaki: '宮崎県', Kagoshima: '鹿児島県', Okinawa: '沖縄県' };
  const CONF_JA = { 'address (district only)': '住所（地区まで）', 'address (lot)': '住所（番地まで）', 'address (town only)': '住所（町名まで）', 'duplicates merged': '重複を統合', 'open map data, same name': '公開地図データ（名前が一致）', 'open map data, similar name': '公開地図データ（名前が類似）', 'google place panel': 'Google マップ', 'google places api': 'Google マップ', manual: '手動で確認', 'same place in another post': '別の投稿の同じ場所', openstreetmap: 'OpenStreetMap' };
  const confJa = (s) => s.split('; ').map((x) => CONF_JA[x] || x.replace(/^name exact \(.*\)$/, '名前が一致').replace(/^name partial \(.*\)$/, '名前が部分一致').replace(/^moved (\d+)-(\d+)$/, (m, y, mo) => y + '年' + +mo + '月に移転')).join('、');

  /* ---------------- language: one choice for all three pages ---------------- */
  const LANG_KEY = 'mapui.lang';
  const rawOld = (P.oldStateKeys || []).map((k) => store.get(k)).find(Boolean) || null;
  const rawNew = store.get(P.stateKey);
  let lang = (() => {
    let own = null; try { own = localStorage.getItem(LANG_KEY); } catch (e) { /* no storage */ }
    if (own !== 'ja' && own !== 'en') own = (rawNew && rawNew.lang) || (rawOld && rawOld.lang) || null; // the old pages kept it in their own state
    if (own === 'ja' || own === 'en') return own;
    const b = (navigator.languages && navigator.languages.length ? [...navigator.languages] : [navigator.language || 'en']).map((l) => String(l).toLowerCase().split('-')[0]).find((l) => l === 'ja' || l === 'en');
    return b || 'en';
  })();
  const t = (k, ...a) => { const v = (P.text[lang] && P.text[lang][k]) ?? TX[lang][k] ?? TX.en[k]; return typeof v === 'function' ? v(...a) : v == null ? k : v; };
  const nf = (n) => Number(n).toLocaleString(lang === 'ja' ? 'ja-JP' : 'en-US');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // 2026-12-24 -> "24 Dec 2026" / "2026年12月24日"; short leaves the year out when it is this year
  const day = (s, short) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(s)); if (!m) return String(s == null ? '' : s); const y = m[1], mo = +m[2], d = +m[3]; const noY = short && y === TODAY.slice(0, 4);
    return lang === 'ja' ? (noY ? '' : y + '年') + mo + '月' + d + '日' : d + ' ' + MON[mo - 1] + (noY ? '' : ' ' + y); };
  const month = (s) => { const m = /^(\d{4})-(\d\d)/.exec(String(s)); return !m ? String(s || '') : lang === 'ja' ? m[1] + '年' + +m[2] + '月' : MON[+m[2] - 1] + ' ' + m[1]; };
  const humanise = (id) => { const s = String(id).replace(/[-_]+/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
  const tagLabel = (id) => { const l = P.tags && P.tags[id]; return l ? l[lang === 'ja' ? 1 : 0] || l[0] : humanise(id); };
  const CAT = new Map(P.categories.map((c, i) => [c.id, { ...c, i }]));
  const catLabel = (id, full) => { const c = CAT.get(id); if (!c) return ''; return full && c.full ? c.full[lang === 'ja' ? 1 : 0] : c[lang] || c.en; };
  const prefName = (p) => (lang === 'ja' ? PREF_JA[p] || p : p) || '';
  const say = (d, k) => d[k + '_' + lang] || d[k]; // a text with no translation shows as it is
  const helpers = () => ({ lang, t, tag: tagLabel, cat: catLabel, day, month, today: TODAY });

  /* ---------------- the DATA shape of the two Instagram maps (preset "places") ---------------- */
  const PLACES = {
    catsOf: (d) => (d.also ? [d.sec, d.also] : [d.sec]),
    dated: (d) => d.kind !== 'place',
    search: (d) => [d.name, d.addr, d.notes, d.notes_ja, d.pref, PREF_JA[d.pref]],
    when: (d) => (d.start ? (d.end && d.end < TODAY ? { text: t('endedS'), past: true } : d.start > TODAY ? { text: t('from', day(d.start, true)) } : { text: t('until', day(d.end, true)) }) : d.kind === 'seasonal' ? { text: t('seasonalS') } : null),
    row: (d) => ({ title: d.name, when: PLACES.when(d), sub: [prefName(d.pref), ...d.tags.slice(0, 3).map(tagLabel)].filter(Boolean).join(' · ') }),
    card: (d) => ({
      title: d.name, sub: null, meta: [...(P.catsOf || PLACES.catsOf)(d).map((c) => catLabel(c, true)), prefName(d.pref)].filter(Boolean), tags: d.tags,
      status: d.start ? { text: day(d.start) + (d.end && d.end !== d.start ? t('to') + day(d.end) : '') + (d.end && d.end < TODAY ? t('ended') : d.start > TODAY ? t('notyet') : ''), tone: d.end && d.end < TODAY ? 'muted' : 'plain' } : d.kind === 'seasonal' ? { text: t('yearly'), tone: 'plain' } : null,
      facts: [[t('hours'), say(d, 'hours')], [t('price'), say(d, 'price')], [t('address'), d.addr]],
      notes: say(d, 'notes'), notesLang: lang === 'ja' && !d.notes_ja ? 'en' : lang,
      small: [d.approx ? { ring: true, text: t('approx') } : null, d.conf_by ? t('pos', lang === 'ja' ? confJa(d.conf_by) : d.conf_by, Math.round((d.conf || 0) * 100)) : null],
      links: d.posts && d.posts.length ? { label: t('posts'), items: d.posts.map((q) => ({ text: month(q.d) || '•', href: 'https://www.instagram.com/p/' + encodeURIComponent(q.id) + '/' })), more: Math.max(0, (d.n || 0) - d.posts.length) } : null,
      website: d.url || null, query: d.addr ? d.name + ' ' + d.addr : d.lat + ',' + d.lon,
    }),
    // state of the old pages: q, kinds, past, site, sections, on, off (dropped: chips no longer hide), view, loc, locOn, sel, lang
    migrate: (o) => ({ q: o.q, cats: o.sections, tags: o.on, show: Array.isArray(o.kinds) && !o.kinds.includes('place') && o.kinds.length ? 'dated' : Array.isArray(o.kinds) && o.kinds.length === 1 && o.kinds[0] === 'place' ? 'places' : 'all',
      ended: o.past === false, toggles: o.site === true ? ['site'] : [], view: o.view, loc: o.loc, locOn: o.locOn, sel: o.sel }),
  };
  const PRE = P.preset === 'places' ? PLACES : {};
  const catsOf = P.catsOf || PRE.catsOf || (() => [P.categories[0].id]);
  const isDated = P.dates ? (P.dated || PRE.dated || (() => false)) : () => false;
  const rowOf = (d) => (P.row || PRE.row)(d, helpers());
  const cardOf = (d) => (P.card || PRE.card)(d, helpers());
  const searchOf = P.search || PRE.search || ((d) => [d.name]);

  /* ---------------- saved state: read or migrate, never trust it ---------------- */
  const S = { q: '', cats: new Set(), tags: new Set(), show: 'all', ended: false, toggles: new Set(), savedOnly: false, view: null, loc: null, locOn: false, sel: null };
  let restoredView = false; let pendingTags = [];
  (function restore() {
    let s = rawNew;
    if (!s && rawOld) { try { s = (P.migrate || PRE.migrate || ((o) => o))(rawOld) || {}; } catch (e) { s = {}; } }
    if (!s || Array.isArray(s)) s = {};
    const arr = (x) => (Array.isArray(x) ? x.filter((v) => typeof v === 'string') : null);
    if (typeof s.q === 'string') S.q = s.q.slice(0, 200);
    const cats = arr(s.cats); for (const c of P.categories) if (cats ? cats.includes(c.id) : c.on) S.cats.add(c.id);
    pendingTags = arr(s.tags) || []; // checked against the data when it arrives
    if (P.dates && (s.show === 'places' || s.show === 'dated')) S.show = s.show;
    if (P.dates) S.ended = s.ended === true;
    for (const id of arr(s.toggles) || []) if ((P.toggles || []).some((x) => x.id === id)) S.toggles.add(id);
    S.savedOnly = s.savedOnly === true;
    const v = s.view; if (v && Array.isArray(v.c) && okLngLat(v.c[0], v.c[1]) && num(v.z)) { S.view = { c: [v.c[0], v.c[1]], z: clamp(v.z, 0, 22) }; restoredView = true; }
    const l = s.loc; if (l && okLngLat(l.lng, l.lat)) S.loc = { lng: l.lng, lat: l.lat, acc: num(l.acc) ? l.acc : null, t: num(l.t) ? l.t : null };
    S.locOn = s.locOn === true;
    if (s.sel && typeof s.sel.name === 'string') S.sel = { name: s.sel.name, lat: num(s.sel.lat) ? s.sel.lat : null, lon: num(s.sel.lon) ? s.sel.lon : null };
  })();
  let ready = false; let saveTimer = 0;
  const snapshot = () => ({ v: 2, q: S.q, cats: [...S.cats], tags: DATA ? [...S.tags] : pendingTags, show: S.show, ended: S.ended, toggles: [...S.toggles], savedOnly: S.savedOnly, view: S.view, loc: S.loc, locOn: S.locOn, sel: S.sel });
  function saveNow() { clearTimeout(saveTimer); if (ready) store.set(P.stateKey, snapshot()); }
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 250); };
  addEventListener('pagehide', saveNow); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
  // saved places: [{ name, lat, lon }], matched to the data by name and position because pin numbers change at every build
  const SAVED_KEY = P.id + '.saved.v1';
  let savedList = (() => { const s = store.get(SAVED_KEY); return Array.isArray(s) ? s.filter((x) => x && typeof x.name === 'string' && num(x.lat) && num(x.lon)).slice(0, 500) : []; })();
  let savedIdx = new Set();

  /* ---------------- data ---------------- */
  let DATA = null; let META = {}; let N = 0; let CATS = []; let FEAT = []; let H = null; let HN = null; let detailsState = P.data.details ? 'wait' : 'none'; let loadError = false;
  // The build script stores rows by column (see build.mjs): a = values, d + x = dictionary and index, d + l = dictionary and index lists, s + v = rows that have the key and their values.
  function unpack(pack, rows) {
    const n = pack.n; rows = rows || Array.from({ length: n }, () => ({}));
    for (const k of Object.keys(pack.cols)) { const c = pack.cols[k];
      if (c.a) for (let i = 0; i < n; i++) rows[i][k] = c.a[i];
      else if (c.x) for (let i = 0; i < n; i++) rows[i][k] = c.d[c.x[i]];
      else if (c.l) for (let i = 0; i < n; i++) rows[i][k] = c.l[i].map((j) => c.d[j]);
      else if (c.s) for (let j = 0; j < c.s.length; j++) rows[c.s[j]][k] = c.v[j]; }
    return rows;
  }
  // search text: NFKC, lower case, hiragana read as katakana, so "ぷーる", "プール" and "ﾌﾟｰﾙ" find the same places
  const norm = (s) => String(s).normalize('NFKC').toLowerCase().replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  function hay(i) { const d = DATA[i]; const tags = (d.tags || []).map((x) => { const l = P.tags && P.tags[x]; return l ? l[0] + ' ' + l[1] : x; });
    return norm([...searchOf(d), ...tags, ...catsOf(d).map((c) => { const k = CAT.get(c); return k ? k.en + ' ' + k.ja : ''; })].filter(Boolean).join('\n')); }
  let hayJob = 0; let hayDone = false;
  function buildHay(sync) { // in idle slices, so the first keystroke does not wait for 24,000 strings
    const job = ++hayJob; hayDone = false; const h = new Array(N); const hn = new Array(N); let i = 0;
    const step = (deadline) => { if (job !== hayJob) return; const until = sync ? Infinity : performance.now() + (deadline && deadline.timeRemaining ? Math.max(4, deadline.timeRemaining()) : 8);
      for (; i < N && performance.now() < until; i++) { h[i] = hay(i); hn[i] = norm(DATA[i].name + (P.altName && DATA[i][P.altName] ? '\n' + DATA[i][P.altName] : '')); }
      if (i < N) (window.requestIdleCallback || setTimeout)(step, { timeout: 200 }); else { H = h; HN = hn; hayDone = true; if (!sync && S.q.trim()) refresh(); } };
    step();
  }
  const findPlace = (s, loose) => { if (!DATA || !s) return -1; const near = (d, r) => s.lat == null || s.lon == null || (Math.abs(d.lat - s.lat) < r && Math.abs(d.lon - s.lon) < r);
    let i = DATA.findIndex((d) => d.name === s.name && near(d, 1e-4)); if (i < 0) i = DATA.findIndex((d) => d.name === s.name && near(d, 0.01));
    if (i < 0 && loose && s.name) i = DATA.findIndex((d) => d.name.startsWith(s.name) && near(d, 0.01)); // a share link carries the start of the name
    if (i < 0 && loose && s.lat != null) { let best = 1e9; DATA.forEach((d, j) => { const m = Math.hypot(d.lat - s.lat, d.lon - s.lon); if (m < 0.0012 && m < best) { best = m; i = j; } }); }
    return i; };

  let dataId = null; let repaired = false; // pins.json and details.json of one build carry the same id
  function setData(pack) {
    DATA = unpack(pack); META = pack.meta || {}; N = DATA.length; dataId = pack.id || null; H = HN = null;
    CATS = DATA.map((d) => catsOf(d).filter((c) => CAT.has(c)));
    FEAT = DATA.map((d, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [d.lon, d.lat] }, properties: { i, c: '#888', a: d.approx ? 1 : 0, d: isDated(d) ? 1 : 0, name: d.name, alt: P.altName ? d[P.altName] || d.name : d.name } }));
    buildFilters();
    for (const x of pendingTags) if (TAGS.has(x)) S.tags.add(x); dropHiddenTags();
    savedIdx = new Set(savedList.map((s) => findPlace(s)).filter((i) => i >= 0));
  }
  function onPins(pack) {
    if (!pack || pack.error || !pack.cols) { loadError = true; document.body.classList.remove('loading'); renderList(); return; }
    loadError = false; setData(pack);
    document.body.classList.remove('loading'); buildHay(!!S.q.trim());
    if (P.map.bounds === 'data' && !restoredView && !hashPlace() && N) { const b = new maplibregl.LngLatBounds(); DATA.forEach((d) => b.extend([d.lon, d.lat])); (P.map.extend || []).forEach((p) => b.extend(p)); map.fitBounds(b, { padding: framePadding(), duration: 0, maxZoom: 14 }); }
    refresh(); ready = true;
    // A card is open exactly while the current history entry is a "place" entry on top of a plain one, so Back and the close button both end on the plain map.
    const link = hashPlace(); const want = link || S.sel;
    if (want) { const i = findPlace(want, !!link); const entry = !!(history.state && history.state.place); if (!entry) setHash(null);
      if (i >= 0) openPlace(i, { move: link ? 'fly' : null, push: true }); else { if (link) toast(t('gone')); S.sel = null; if (entry) setHash(null); } }
    save(); paintLang();
    if (P.data.details) loadDetails();
  }
  const past = (u, k) => u + (u.includes('?') ? '&' : '?') + 'fresh=' + encodeURIComponent(k); // another address, so no cache answers
  function loadDetails(fresh) { detailsState = 'wait';
    const done = (ok) => { detailsState = ok ? 'ok' : 'fail'; if (ok) { buildHay(false); fillRowNotes(); } if (selIndex >= 0) { renderPlace(); if (!map.isMoving()) reveal(DATA[selIndex]); else map.once('moveend', () => { if (selIndex >= 0) reveal(DATA[selIndex]); }); } }; // the filled card is taller: keep its pin in sight
    window.__mapData.get(fresh ? past(P.data.details, fresh) : P.data.details).then((pack) => {
      if (!pack || pack.error || !pack.cols) return done(false);
      if ((pack.id || null) === dataId && pack.n === N) { unpack(pack, DATA); return done(true); }
      // The two files are from two builds: immediately after an update a cache can still hold one of them. Ask again
      // past the cache; if the pins are the old ones, take the new pins too. Details never go onto other rows.
      if (!fresh) return loadDetails(dataId || Date.now());
      if (repaired || !pack.id) return done(false); repaired = true;
      window.__mapData.get(past(P.data.pins, pack.id)).then((pins) => { if (!pins || !pins.cols || pins.id !== pack.id || pins.n !== pack.n) return done(false);
        const keep = S.sel; const open = selIndex >= 0; setData(pins); unpack(pack, DATA); buildHay(!!S.q.trim());
        const i = open && keep ? findPlace(keep) : -1; if (open) { if (i >= 0) selIndex = i; else closePlace(); }
        refresh(); paintLang(); done(true); });
    });
  }
  function retryPins() { loadError = false; document.body.classList.add('loading'); renderList(); window.__mapData.get(past(P.data.pins, Date.now())).then(onPins); }

  /* ---------------- map ---------------- */
  const hashPlace = () => { const m = /^#p=(-?[\d.]+),(-?[\d.]+)(?:,(.*))?$/.exec(location.hash); if (!m) return null; let name = ''; try { name = decodeURIComponent(m[3] || ''); } catch (e) { /* a cut-off link */ } const lat = +m[1], lon = +m[2]; return okLngLat(lon, lat) ? { lat, lon, name } : null; };
  const PEEK = 132; let snap = 'peek'; let view = 'list'; let snapBefore = 'peek'; // the sheet: folded, half or full; showing the list or the filters
  const uiRect = () => $('ui').getBoundingClientRect();
  // the part of the map that no panel covers: for the first view and for moving to a place
  // withPlace: also leave out what the open card or the raised sheet covers right now (false: the steady area the list describes)
  function freeRect(withPlace) { const W = innerWidth, Hh = innerHeight;
    if (phone()) { const top = ($('cats').offsetParent ? $('cats') : $('searchrow')).getBoundingClientRect().bottom; const pl = !withPlace ? PEEK : !$('place').hidden ? $('place').offsetHeight : snap === 'half' ? heights().half : PEEK; return { l: 0, t: top, r: W, b: Hh - pl }; }
    let l = uiRect().right; if (withPlace && !$('place').hidden) { const r = $('place').getBoundingClientRect(); if (r.left >= l) l = r.right; }
    return { l, t: 0, r: W, b: Hh }; }
  const framePadding = (now) => { const r = freeRect(!!now); const m = phone() ? 24 : 48; return { left: r.l + m, top: r.t + m, right: innerWidth - r.r + m, bottom: innerHeight - r.b + m }; };
  buildCats(); paintCats(); // before the map: the first view leaves room for the chips
  const start = hashPlace();
  const map = new maplibregl.Map({ container: 'map', style: 'https://tiles.openfreemap.org/styles/positron',
    ...(start ? { center: [start.lon, start.lat], zoom: 14 } : S.view ? { center: S.view.c, zoom: S.view.z } : Array.isArray(P.map.bounds) ? { bounds: P.map.bounds, fitBoundsOptions: { padding: framePadding() } } : { center: P.map.center || [139.68, 35.69], zoom: P.map.zoom || 10 }),
    attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false });
  if (start) restoredView = true;
  map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation();
  const attrib = new maplibregl.AttributionControl({ compact: true, customAttribution: P.map.attribution || undefined }); map.addControl(attrib, phone() ? 'bottom-left' : 'bottom-right');
  // the credit line starts folded on a phone, where it would cover the map from edge to edge
  const foldAttrib = () => { const el = attrib._container; if (el && phone()) { el.classList.remove('maplibregl-compact-show'); el.removeAttribute('open'); } };
  map.once('load', foldAttrib); map.once('styledata', foldAttrib);
  const nav = new maplibregl.NavigationControl({ showCompass: false }); map.addControl(nav, 'bottom-right'); if (nav._container) nav._container.classList.add('zoomctl');
  const geo = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, fitBoundsOptions: { maxZoom: P.map.locateZoom || 13 } }); map.addControl(geo, 'bottom-right');
  for (const m of P.markers || []) { const el = document.createElement('div'); el.className = 'home-mark'; el.innerHTML = '<i></i>'; el.dataset.en = m.en; el.dataset.ja = m.ja; new maplibregl.Marker({ element: el }).setLngLat(m.at).addTo(map); }
  // Last found location: a grey dot at the saved position until the control finds the visitor again.
  const lastDot = document.createElement('div'); lastDot.className = 'maplibregl-user-location-dot maplibregl-user-location-dot-stale';
  const lastMarker = new maplibregl.Marker({ element: lastDot });
  const showLast = () => { if (S.loc) lastMarker.setLngLat([S.loc.lng, S.loc.lat]).addTo(map); else lastMarker.remove(); };
  showLast();
  let me = null; // the visitor's position in this visit: list rows show the distance from it
  let quiet = false; // true while a location found on page load must not move the map
  geo.on('trackuserlocationstart', () => { S.locOn = true; save(); });
  geo.on('geolocate', (p) => { S.loc = { lng: +p.coords.longitude.toFixed(6), lat: +p.coords.latitude.toFixed(6), acc: num(p.coords.accuracy) ? Math.round(p.coords.accuracy) : null, t: Date.now() }; const first = !me; me = { lng: S.loc.lng, lat: S.loc.lat }; S.locOn = true; lastMarker.remove(); save(); if (first) { renderList(); if (!quiet) { if (map.isMoving()) map.once('moveend', widen); else widen(); } } });
  // "Near me" with fewer than three places around: widen the view to the visitor and the five nearest places.
  function widen() { if (!me || !DATA || !R.cur.length) return; const b = viewBounds(); let n = 0; for (const i of R.cur) if (inBounds(DATA[i], b) && ++n >= 3) return;
    const five = R.cur.map((i) => [metres(me, { lng: DATA[i].lon, lat: DATA[i].lat }), i]).sort((x, y) => x[0] - y[0]).slice(0, 5); if (five[0][0] > 150000) return; // nothing within 150 km: stay with the visitor
    const bb = new maplibregl.LngLatBounds([me.lng, me.lat], [me.lng, me.lat]); for (const x of five) bb.extend([DATA[x[1]].lon, DATA[x[1]].lat]); map.fitBounds(bb, { padding: framePadding(true), maxZoom: P.map.locateZoom || 13, duration: 600 }); }
  geo.on('trackuserlocationend', () => { if (geo._watchState === 'OFF') { S.locOn = false; me = null; showLast(); save(); renderList(); } });
  geo.on('error', (e) => { if (!quiet) toast(t('noLocation')); if (e && e.code === 1) { quiet = false; S.locOn = false; showLast(); save(); } });
  // Location was on when the page was left: turn the control on again without moving the map (it starts in
  // the "background" state, as if the visitor had panned away; tapping the button centres on them).
  function quietLocate(tries) {
    if (!navigator.geolocation || typeof geo._updateCamera !== 'function') return;
    if (!geo._setup) { if (tries < 20) setTimeout(() => quietLocate(tries + 1), 250); return; }
    if (geo._watchState !== 'OFF') return;
    const orig = geo._updateCamera; quiet = true;
    geo._updateCamera = function (pos) { if (!quiet) return orig.call(this, pos); };
    geo._container.addEventListener('click', () => { quiet = false; }, { capture: true, once: true });
    geo.once('geolocate', () => { if (!quiet) return; quiet = false;
      if (geo._watchState === 'ACTIVE_LOCK') { geo._watchState = 'BACKGROUND'; geo._geolocateButton.classList.remove('maplibregl-ctrl-geolocate-active'); geo._geolocateButton.classList.add('maplibregl-ctrl-geolocate-background'); } });
    if (!geo.trigger()) quiet = false;
  }
  const resumeLocation = () => { if (!S.locOn) return; const go = () => quietLocate(0);
    if (navigator.permissions && navigator.permissions.query) navigator.permissions.query({ name: 'geolocation' }).then((r) => { if (r.state === 'denied') { S.locOn = false; save(); } else go(); }, go); else go(); };

  let styleReady = false; let pinsDrawn = false;
  const PIN_R = ['interpolate', ['linear'], ['zoom'], 5, 5, 11, 7.5, 15, 9];
  map.on('style.load', () => {
    if (styleReady) return; styleReady = true;
    const cz = P.map.clusterMaxZoom == null ? 8 : P.map.clusterMaxZoom;
    map.addSource('p', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, ...(cz >= 0 ? { cluster: true, clusterMaxZoom: cz, clusterRadius: 38 } : {}) });
    map.addSource('sel', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const single = ['!', ['has', 'point_count']];
    map.addLayer({ id: 'c', type: 'circle', source: 'p', filter: ['has', 'point_count'], paint: { 'circle-color': '#39424e', 'circle-opacity': 0.88, 'circle-radius': ['step', ['get', 'point_count'], 14, 20, 18, 100, 23, 1000, 27], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    map.addLayer({ id: 'c-n', type: 'symbol', source: 'p', filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 12, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } });
    map.addLayer({ id: 'p-approx', type: 'circle', source: 'p', filter: ['all', single, ['==', ['get', 'a'], 1]], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 8.5, 11, 11.5, 15, 13], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#555', 'circle-stroke-width': 1 } });
    map.addLayer({ id: 'p', type: 'circle', source: 'p', filter: single, paint: { 'circle-radius': PIN_R, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
    map.addLayer({ id: 'p-dated', type: 'circle', source: 'p', filter: ['all', single, ['==', ['get', 'd'], 1]], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 1.8, 11, 2.6, 15, 3.2], 'circle-color': '#fff' } });
    map.addLayer({ id: 'sel-halo', type: 'circle', source: 'sel', paint: { 'circle-radius': 17, 'circle-color': ['get', 'c'], 'circle-opacity': 0.22, 'circle-stroke-color': ['get', 'c'], 'circle-stroke-width': 1.5 } });
    map.addLayer({ id: 'sel', type: 'circle', source: 'sel', paint: { 'circle-radius': 9.5, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
    map.addLayer({ id: 'sel-dated', type: 'circle', source: 'sel', filter: ['==', ['get', 'd'], 1], paint: { 'circle-radius': 3.4, 'circle-color': '#fff' } });
    map.addLayer({ id: 'p-label', type: 'symbol', source: 'p', minzoom: P.map.labelZoom || 10, filter: single, layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-offset': [0, 1], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'], 'text-optional': true, 'text-max-width': 9 }, paint: { 'text-halo-color': '#fff', 'text-halo-width': 1.5, 'text-color': '#222' } });
    // a generous hit area for fingers; the nearest pin wins
    map.on('click', (e) => { const pad = matchMedia('(pointer: coarse)').matches ? 16 : 7; const box = [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]];
      const fs = map.queryRenderedFeatures(box, { layers: ['p', 'c'] }); if (!fs.length) { if (selIndex >= 0) closePlace(); return; }
      const dist = (f) => { const q = map.project(f.geometry.coordinates); return Math.hypot(q.x - e.point.x, q.y - e.point.y); }; const f = fs.reduce((a, b) => (dist(b) < dist(a) ? b : a));
      if (f.properties.point_count) map.getSource('p').getClusterExpansionZoom(f.properties.cluster_id).then((z) => map.easeTo({ center: f.geometry.coordinates, zoom: z + 0.3 }));
      else openPlace(f.properties.i, { move: 'reveal', push: true }); });
    for (const l of ['p', 'c']) { map.on('mouseenter', l, () => (map.getCanvas().style.cursor = 'pointer')); map.on('mouseleave', l, () => (map.getCanvas().style.cursor = '')); }
    paintMapNames(); paintPinLabels(); drawPins(); drawSel();
  });
  map.on('load', () => { resumeLocation(); paintLang(); });
  let moveTimer = 0;
  map.on('moveend', () => { const c = map.getCenter(); S.view = { c: [+c.lng.toFixed(6), +c.lat.toFixed(6)], z: +map.getZoom().toFixed(2) }; save(); clearTimeout(moveTimer); moveTimer = setTimeout(renderList, 60); });
  // Labels of the background map: Japanese names only in Japanese, the style's own (both scripts) in English.
  const styleText = {};
  function paintMapNames() { if (!styleReady) return;
    for (const l of map.getStyle().layers) { if (l.type !== 'symbol' || l.source === 'p' || l.source === 'sel') continue; const f = styleText[l.id] || (styleText[l.id] = l.layout && l.layout['text-field']); if (!f || !JSON.stringify(f).includes('name')) continue;
      map.setLayoutProperty(l.id, 'text-field', lang === 'ja' ? ['coalesce', ['get', 'name:ja'], ['get', 'name']] : f); } }
  const paintPinLabels = () => { if (styleReady && P.altName) map.setLayoutProperty('p-label', 'text-field', ['get', lang === 'ja' ? 'alt' : 'name']); };

  /* ---------------- filtering ---------------- */
  let R = { base: [], cur: [], other: [] }; // cur = on the map; other = matches a search but its category is off
  const inCats = (i) => { const c = CATS[i]; for (let k = 0; k < c.length; k++) if (S.cats.has(c[k])) return true; return false; };
  const colorOf = (i) => { const c = CATS[i]; for (let k = 0; k < c.length; k++) if (S.cats.has(c[k])) return CAT.get(c[k]).color; return c.length ? CAT.get(c[0]).color : '#888'; };
  const tokens = () => norm(S.q).split(/\s+/).filter(Boolean);
  function compute() {
    const cur = []; const other = [];
    if (S.savedOnly) { for (const i of savedIdx) cur.push(i); cur.sort((a, b) => a - b); return { cur, other }; }
    // Until the search text of every place is ready (it is made in idle time), a search looks at names only; the full result follows.
    const toks = tokens(); const hs = H; const nameOf = (i) => norm(DATA[i].name + (P.altName && DATA[i][P.altName] ? '\n' + DATA[i][P.altName] : ''));
    const tags = [...S.tags]; const tg = (P.toggles || []).filter((x) => S.toggles.has(x.id)); const dates = !!P.dates;
    for (let i = 0; i < N; i++) { const d = DATA[i];
      if (dates) { if (S.show === 'places' ? d.kind !== 'place' : S.show === 'dated' && d.kind === 'place') continue; if (!S.ended && d.end && d.end < TODAY) continue; }
      let ok = true;
      for (let k = 0; k < tags.length; k++) if (!d.tags.includes(tags[k])) { ok = false; break; } if (!ok) continue;
      for (let k = 0; k < tg.length; k++) if (!tg[k].test(d)) { ok = false; break; } if (!ok) continue;
      if (toks.length) { const text = hs ? hs[i] : nameOf(i); for (let k = 0; k < toks.length; k++) if (!text.includes(toks[k])) { ok = false; break; } if (!ok) continue; }
      if (inCats(i)) cur.push(i); else if (toks.length) other.push(i); }
    return { cur, other };
  }
  const activeFilters = () => S.tags.size + S.toggles.size + (S.show !== 'all' ? 1 : 0) + (S.ended ? 1 : 0);
  function resetFilters() { S.tags.clear(); S.toggles.clear(); S.show = 'all'; S.ended = false; }
  let pinTimer = 0;
  function drawPins() { clearTimeout(pinTimer); if (!styleReady || !DATA) return; const src = map.getSource('p'); if (!src) return;
    const fs = new Array(R.cur.length); for (let k = 0; k < fs.length; k++) { const f = FEAT[R.cur[k]]; f.properties.c = colorOf(R.cur[k]); fs[k] = f; }
    src.setData({ type: 'FeatureCollection', features: fs }); pinsDrawn = true; }
  function drawSel() { if (!styleReady) return; const src = map.getSource('sel'); if (!src) return; const i = selIndex;
    src.setData({ type: 'FeatureCollection', features: i >= 0 ? [{ type: 'Feature', geometry: FEAT[i].geometry, properties: { c: colorOf(i), d: FEAT[i].properties.d } }] : [] }); }
  // typing: the list follows every key, the 24,000 pins follow when the typing pauses
  function refresh(o) { if (!DATA) { paintCats(); renderList(); save(); return; }
    R = compute(); paintCats(); paintFilters(); renderList(); if (o && o.typing) { clearTimeout(pinTimer); pinTimer = setTimeout(drawPins, 160); } else drawPins(); drawSel(); save(); }

  /* ---------------- category chips ---------------- */
  function buildCats() { let h = ''; let g = null;
    for (const c of P.categories) { if (g !== null && (c.group || '') !== g) h += '<span class="catsep" aria-hidden="true"></span>'; g = c.group || '';
      h += '<button type="button" class="cat" data-c="' + esc(c.id) + '" aria-pressed="false"><span><i class="dot" style="--c:' + esc(c.color) + '"></i><b></b></span></button>'; }
    h += '<button type="button" class="cat saved" id="saved-chip" aria-pressed="false" hidden><span><i class="star">' + IC.save + '</i><b></b></span></button>';
    $('cats').innerHTML = h; }
  function paintCats() { for (const b of $('cats').querySelectorAll('.cat[data-c]')) { b.setAttribute('aria-pressed', S.cats.has(b.dataset.c) && !S.savedOnly ? 'true' : 'false'); b.querySelector('b').textContent = catLabel(b.dataset.c); b.title = catLabel(b.dataset.c, true); }
    const sc = $('saved-chip'); const n = DATA ? savedIdx.size : savedList.length; sc.hidden = !n && !S.savedOnly; sc.setAttribute('aria-pressed', S.savedOnly ? 'true' : 'false'); sc.querySelector('b').textContent = t('saved') + (n ? ' ' + n : ''); catsMore(); }
  function catsMore() { const c = $('cats'); c.classList.toggle('more', c.scrollWidth - c.clientWidth - c.scrollLeft > 6); }
  $('cats').addEventListener('scroll', catsMore, { passive: true }); addEventListener('resize', catsMore);
  $('cats').addEventListener('click', (e) => { const b = e.target.closest('.cat'); if (!b) return;
    if (b.id === 'saved-chip') { S.savedOnly = !S.savedOnly; if (S.savedOnly) { S.q = ''; $('q').value = ''; paintSearch(); } refresh(); if (S.savedOnly && R.cur.length) fitTo(R.cur); return; }
    const id = b.dataset.c; if (S.savedOnly) { S.savedOnly = false; S.cats.add(id); } else if (S.cats.has(id)) S.cats.delete(id); else S.cats.add(id);
    dropHiddenTags(); refresh(); });

  /* ---------------- filters ---------------- */
  let GROUPS = []; let TAGS = new Map(); // tag id -> its group
  const groupOn = (g) => !g.when || g.when.some((c) => S.cats.has(c));
  // switching a category off also drops its tags, so no hidden chip goes on filtering
  function dropHiddenTags() { for (const x of [...S.tags]) { const g = TAGS.get(x); if (!g || !groupOn(g)) S.tags.delete(x); } }
  function buildFilters() {
    const count = {}; for (const d of DATA) for (const x of d.tags || []) count[x] = (count[x] || 0) + 1;
    const listed = new Set(P.tagGroups.flatMap((g) => g.tags)); const rest = Object.keys(count).filter((x) => !listed.has(x)).sort((a, b) => count[b] - count[a] || a.localeCompare(b));
    GROUPS = P.tagGroups.map((g) => { let tags = [...g.tags, ...(g.rest ? rest : [])].filter((x) => count[x]); if (g.byCount) tags.sort((a, b) => count[b] - count[a] || a.localeCompare(b)); return { ...g, tags, open: false }; }).filter((g) => g.tags.length);
    TAGS = new Map(); for (const g of GROUPS) for (const x of g.tags) if (!TAGS.has(x)) TAGS.set(x, g);
    let h = '';
    const top = (P.toggles || []).filter((x) => x.top !== false && !P.dates); const low = (P.toggles || []).filter((x) => !top.includes(x));
    const check = (x) => '<label class="check"><input type="checkbox" data-toggle="' + esc(x.id) + '"><span></span></label>';
    if (top.length) h += '<div class="fg">' + top.map(check).join('') + '</div>';
    for (const g of GROUPS) h += '<div class="fg" data-g="' + esc(g.id) + '"><h3></h3><div class="chips">' + g.tags.map((x) => '<button type="button" class="chip" data-tag="' + esc(x) + '" aria-pressed="false"><span><b></b><small></small></span></button>').join('') + (g.limit && g.tags.length > g.limit + 2 ? '<button type="button" class="link more" data-more="' + esc(g.id) + '"></button>' : '') + '</div></div>';
    if (P.dates || low.length) h += '<div class="fg" data-g="_show">' + (P.dates ? '<h3 data-t="show"></h3><div class="seg" role="group">' + [['all', 'all'], ['places', 'placesOnly'], ['dated', 'datedOnly']].map(([v, k]) => '<button type="button" data-show="' + v + '" data-t="' + k + '" aria-pressed="false"></button>').join('') + '</div><label class="check"><input type="checkbox" id="f-ended"><span data-t="showEnded"></span></label>' : '') + low.map(check).join('') + '</div>';
    $('filters-scroll').innerHTML = h;
  }
  function paintFilters() { if (!DATA) return;
    const a = activeFilters(); $('filters-n').hidden = !a; $('filters-n').textContent = a; $('reset').disabled = !a; $('apply').textContent = t('apply', R.cur.length);
    $('filters-btn').setAttribute('aria-label', t('filters') + (a ? ' (' + a + ')' : ''));
    if (view !== 'filters') return; // the chips and their counts are painted when the filters are opened
    const n = {}; for (const i of R.cur) { const tg = DATA[i].tags; for (let k = 0; k < tg.length; k++) n[tg[k]] = (n[tg[k]] || 0) + 1; }
    for (const g of GROUPS) { const el = $('filters-scroll').querySelector('.fg[data-g="' + g.id + '"]'); el.hidden = !groupOn(g); el.querySelector('h3').textContent = g[lang] || g.en;
      let hiddenN = 0; g.tags.forEach((x, k) => { const b = el.querySelector('.chip[data-tag="' + CSS.escape(x) + '"]'); const on = S.tags.has(x); const c = n[x] || 0;
        b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.disabled = !on && !c; b.querySelector('b').textContent = tagLabel(x); b.querySelector('small').textContent = nf(c);
        const fold = !!g.limit && g.tags.length > g.limit + 2 && !g.open && k >= g.limit && !on; b.hidden = fold; if (fold) hiddenN++; });
      const more = el.querySelector('.more'); if (more) { more.textContent = g.open ? t('fewerTags') : t('moreTags', hiddenN); more.hidden = !g.open && !hiddenN; } }
    for (const b of $('filters-scroll').querySelectorAll('[data-show]')) b.setAttribute('aria-pressed', S.show === b.dataset.show ? 'true' : 'false');
    const en = $('f-ended'); if (en) { en.checked = S.ended; en.closest('label').hidden = S.show === 'places'; }
    for (const c of $('filters-scroll').querySelectorAll('[data-toggle]')) { const x = P.toggles.find((y) => y.id === c.dataset.toggle); c.checked = S.toggles.has(x.id); c.nextElementSibling.textContent = x[lang] || x.en; }
  }
  $('filters-scroll').addEventListener('click', (e) => { const chip = e.target.closest('.chip'); const more = e.target.closest('.more'); const show = e.target.closest('[data-show]');
    if (chip) { const x = chip.dataset.tag; if (S.tags.has(x)) S.tags.delete(x); else S.tags.add(x); S.savedOnly = false; refresh(); }
    else if (more) { const g = GROUPS.find((y) => y.id === more.dataset.more); g.open = !g.open; paintFilters(); }
    else if (show) { S.show = show.dataset.show; S.savedOnly = false; refresh(); } });
  $('filters-scroll').addEventListener('change', (e) => { const el = e.target; if (el.id === 'f-ended') S.ended = el.checked; else if (el.dataset.toggle) { if (el.checked) S.toggles.add(el.dataset.toggle); else S.toggles.delete(el.dataset.toggle); } S.savedOnly = false; refresh(); });
  $('reset').onclick = () => { resetFilters(); refresh(); };

  /* ---------------- the sheet: list or filters; on a phone it slides up from the bottom ---------------- */
  const sheet = $('sheet');
  function heights() { const top = ($('cats').offsetParent ? $('cats') : $('searchrow')).getBoundingClientRect().bottom; const Hh = innerHeight; return { peek: PEEK, half: Math.round(Math.max(PEEK + 120, Hh * 0.52)), full: Math.max(PEEK + 160, Hh - top - 6) }; }
  function layout() { document.documentElement.style.setProperty('--peek', PEEK + 'px');
    if (!phone()) { sheet.style.cssText = ''; document.body.classList.remove('searching'); return; }
    if (document.body.classList.contains('searching')) { const top = $('searchrow').getBoundingClientRect().bottom + 8; const vv = window.visualViewport; const h = (vv ? vv.height + vv.offsetTop : innerHeight) - top;
      sheet.style.top = top + 'px'; sheet.style.bottom = 'auto'; sheet.style.setProperty('--sheet-h', Math.max(140, h) + 'px'); return; }
    sheet.style.top = ''; sheet.style.bottom = ''; sheet.style.setProperty('--sheet-h', heights()[snap] + 'px'); }
  function setSnap(s) { snap = s; sheet.dataset.snap = s; $('grab').setAttribute('aria-expanded', s === 'peek' ? 'false' : 'true'); layout(); }
  function setView(v) { if (v === view) return; view = v; sheet.dataset.view = v; $('filters-view').hidden = v !== 'filters'; $('list-view').hidden = v !== 'list'; $('filters-btn').setAttribute('aria-expanded', v === 'filters' ? 'true' : 'false');
    if (v === 'filters') { paintFilters(); if (selIndex >= 0) closePlace(); exitSearch(); snapBefore = snap; if (phone()) setSnap('full'); $('filters-scroll').scrollTop = 0; } else if (phone()) setSnap(snapBefore === 'full' ? 'half' : snapBefore); }
  $('filters-btn').onclick = () => setView(view === 'filters' ? 'list' : 'filters');
  $('filters-close').onclick = () => { setView('list'); $('filters-btn').focus(); };
  $('apply').onclick = () => { setView('list'); if (phone()) setSnap('half'); if (DATA && R.cur.length && !inViewCount()) fitTo(R.cur); };
  $('grab').onclick = () => { if (!dragged) setSnap(snap === 'peek' ? 'half' : 'peek'); };
  // drag the sheet by its handle or heading (anywhere while it is folded)
  let drag = null; let dragged = false;
  sheet.addEventListener('pointerdown', (e) => { dragged = false; if (!phone() || document.body.classList.contains('searching') || view !== 'list' || e.button > 0) return;
    const handle = e.target.closest('#grab, #list-view .sheet-head'); if (!handle && snap !== 'peek') return; if (e.target.closest('.tools')) return;
    drag = { id: e.pointerId, y: e.clientY, h: sheet.offsetHeight, moved: false, last: e.clientY, v: 0, t: performance.now() }; });
  addEventListener('pointermove', (e) => { if (!drag || e.pointerId !== drag.id) return; const dy = drag.y - e.clientY; if (!drag.moved && Math.abs(dy) < 8) return;
    if (!drag.moved) { drag.moved = true; sheet.classList.add('dragging'); try { sheet.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ } }
    const now = performance.now(); drag.v = (drag.last - e.clientY) / Math.max(1, now - drag.t); drag.last = e.clientY; drag.t = now; const hs = heights(); sheet.style.setProperty('--sheet-h', clamp(drag.h + dy, hs.peek - 20, hs.full) + 'px'); });
  const endDrag = (e) => { if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null; if (!d.moved) return; dragged = true; setTimeout(() => { dragged = false; }, 350); sheet.classList.remove('dragging');
    const hs = heights(); const h = sheet.offsetHeight; const order = ['peek', 'half', 'full']; let best = order.reduce((a, b) => (Math.abs(hs[b] - h) < Math.abs(hs[a] - h) ? b : a));
    if (Math.abs(d.v) > 0.45) best = order[clamp(order.indexOf(snap) + (d.v > 0 ? 1 : -1), 0, 2)]; setSnap(best); };
  addEventListener('pointerup', endDrag); addEventListener('pointercancel', endDrag);
  sheet.addEventListener('click', (e) => { if (dragged) { e.stopPropagation(); e.preventDefault(); } }, true);
  $('list-view').querySelector('.sheet-head').addEventListener('click', (e) => { if (phone() && !dragged && !e.target.closest('.tools') && !document.body.classList.contains('searching')) setSnap(snap === 'peek' ? 'half' : 'peek'); });
  addEventListener('resize', () => { layout(); }); if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { if (document.body.classList.contains('searching')) layout(); });

  /* ---------------- search ---------------- */
  const q = $('q'); let typeTimer = 0;
  const paintSearch = () => { $('q-clear').hidden = !q.value; };
  function enterSearch() { if (!phone() || document.body.classList.contains('searching')) return; if (selIndex >= 0) closePlace(); if (view !== 'list') setView('list'); document.body.classList.add('searching'); $('search-back').hidden = false; $('search').querySelector('.glass').hidden = true; layout(); }
  function exitSearch() { if (!document.body.classList.contains('searching')) return; document.body.classList.remove('searching'); $('search-back').hidden = true; $('search').querySelector('.glass').hidden = false; q.blur(); setSnap(S.q.trim() ? 'half' : 'peek'); }
  q.addEventListener('focus', enterSearch);
  q.addEventListener('input', () => { S.q = q.value; if (S.q.trim()) S.savedOnly = false; paintSearch(); clearTimeout(typeTimer); typeTimer = setTimeout(() => refresh({ typing: true }), 70); $('list-scroll').scrollTop = 0; });
  $('search').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(typeTimer); S.q = q.value; refresh(); exitSearch(); q.blur(); if (DATA && S.q.trim() && R.cur.length) fitTo(R.cur); });
  $('q-clear').onclick = () => { q.value = ''; S.q = ''; paintSearch(); refresh(); q.focus(); };
  $('search-back').onclick = exitSearch;
  $('list-scroll').addEventListener('touchstart', () => { if (document.activeElement === q) q.blur(); }, { passive: true }); // hide the keyboard, keep the results

  /* ---------------- list ---------------- */
  const metres = (a, b) => { const k = Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180); return Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 111320 * k); };
  const dist = (m) => (m < 950 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : m < 9950 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 1000) + ' km');
  function viewBounds() { const r = freeRect(false); const a = map.unproject([r.l, r.b]); const b = map.unproject([r.r, r.t]); return { w: a.lng, s: a.lat, e: b.lng, n: b.lat }; }
  const inBounds = (d, b) => d.lon >= b.w && d.lon <= b.e && d.lat >= b.s && d.lat <= b.n;
  function inViewCount() { const b = viewBounds(); let n = 0; for (const i of R.cur) if (inBounds(DATA[i], b)) n++; return n; }
  const MAXROWS = 50;
  // rowNote (page option): the row also shows the start of the place's description; the CSS cuts it to that many lines and a tap opens the whole card
  const rowNote = (d) => { const s = P.rowNote && say(d, 'notes'); return s ? '<span class="t" style="-webkit-line-clamp:' + (+P.rowNote || 3) + '"' + (lang === 'ja' && !d.notes_ja ? ' lang="en"' : '') + '>' + esc(s) + '</span>' : ''; };
  const fillRowNotes = () => { if (P.rowNote) for (const r of $('list').querySelectorAll('.row')) if (!r.querySelector('.t')) r.insertAdjacentHTML('beforeend', rowNote(DATA[+r.dataset.i])); }; // the descriptions arrive after the pins
  function rowHtml(i, from) { const d = DATA[i]; const r = rowOf(d); const w = r.when;
    return '<li><button type="button" class="row' + (i === selIndex ? ' sel' : '') + '" data-i="' + i + '"><i class="dot' + (FEAT[i].properties.d ? ' d2' : '') + '" style="--c:' + colorOf(i) + '"></i><span class="n">' + esc(r.title) + '</span><span class="km">' + (from ? dist(metres(from, { lng: d.lon, lat: d.lat })) : '') + '</span><span class="s">' + (w ? '<span class="when' + (w.past ? ' past' : '') + '">' + esc(w.text) + '</span>' + (r.sub ? ' · ' : '') : '') + esc(r.sub || '') + '</span>' + rowNote(d) + '</button></li>'; }
  const emptyHtml = (title, hint, btn) => '<li class="empty"><p>' + (title ? '<b>' + esc(title) + '</b>' : '') + esc(hint || '') + '</p>' + (btn ? '<button type="button" class="btn" data-do="' + btn[0] + '">' + esc(btn[1]) + '</button>' : '') + '</li>';
  function renderList() {
    const list = $('list'); const foot = $('list-foot'); const count = $('count'); foot.textContent = '';
    if (loadError) { count.textContent = t('loadFail'); list.innerHTML = emptyHtml('', t('loadFailHint'), ['retry', t('retry')]); if (phone() && snap === 'peek' && view === 'list') setSnap('half'); return; }
    if (!DATA) { count.textContent = t('loading'); list.innerHTML = '<li class="skel"></li>'.repeat(6); return; }
    const c = map.getCenter(); const from = me; const centre = me || { lng: c.lng, lat: c.lat }; // nearest first: from the visitor when their position is known (the distance each row shows), else from the middle of the map
    const near = (a, b) => metres(centre, { lng: DATA[a].lon, lat: DATA[a].lat }) - metres(centre, { lng: DATA[b].lon, lat: DATA[b].lat });
    const query = S.q.trim(); let rows; let html = '';
    if (query) { // every match, wherever the map is: names first, then the nearest. The order is kept while the map moves.
      const tk = tokens(); const rank = (i) => { const n = HN ? HN[i] : norm(DATA[i].name); return n.startsWith(tk[0]) ? 0 : tk.every((x) => n.includes(x)) ? 1 : 2; };
      const order = (a) => a.map((i) => [rank(i), metres(centre, { lng: DATA[i].lon, lat: DATA[i].lat }), i]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).map((x) => x[2]);
      if (!R.rows) { R.rows = order(R.cur); R.others = order(R.other); }
      rows = R.rows; const other = R.others; count.textContent = t('results', rows.length + other.length, query);
      html = rows.slice(0, MAXROWS).map((i) => rowHtml(i, from)).join('');
      if (other.length) html += '<li class="group">' + esc(t('otherCats')) + '</li>' + other.slice(0, 20).map((i) => rowHtml(i, from)).join('');
      if (!rows.length && !other.length) html = emptyHtml(t('noneSearch', query), activeFilters() ? '' : t('noneSearchHint'), activeFilters() ? ['reset', t('resetFilters')] : null);
      const more = Math.max(0, rows.length - MAXROWS) + Math.max(0, other.length - 20); if (more) foot.textContent = t('restSearch', more);
    } else if (S.savedOnly) { rows = R.rows || (R.rows = [...R.cur].sort(near)); count.textContent = t('savedHead', rows.length); html = rows.length ? rows.map((i) => rowHtml(i, from)).join('') : emptyHtml(t('noneSaved'), '');
    } else { const b = viewBounds(); const kx = Math.cos(centre.lat * Math.PI / 180); const pairs = []; // nearest first; the distance is worked out once per place
      for (const i of R.cur) { const d = DATA[i]; if (inBounds(d, b)) { const dx = (d.lon - centre.lng) * kx, dy = d.lat - centre.lat; pairs.push([dx * dx + dy * dy, i]); } }
      pairs.sort((x, y) => x[0] - y[0]); rows = pairs.map((x) => x[1]); count.textContent = t('inArea', rows.length);
      html = rows.slice(0, MAXROWS).map((i) => rowHtml(i, from)).join(''); if (rows.length > MAXROWS) foot.textContent = t('rest', rows.length - MAXROWS);
      // a wide view: the nearest 50 of thousands say little, so offer the two ways to a useful list
      if (rows.length > 300 && !me) html = '<li class="hint"><span>' + esc(t('wide')) + '</span><button type="button" class="btn" data-do="near">' + IC.near + esc(t('nearMe')) + '</button></li>' + html;
      if (!rows.length) html = !S.cats.size ? emptyHtml(t('noneCats'), t('noneCatsHint')) : R.cur.length ? emptyHtml(t('noneArea'), t('noneAreaHint', R.cur.length), ['fit', t('showAll')]) : emptyHtml(t('noneFilter'), '', activeFilters() ? ['reset', t('resetFilters')] : null); }
    const at = document.activeElement && list.contains(document.activeElement) ? document.activeElement.closest('.row') : null; // the list is drawn again while the map moves: a keyboard user keeps their row
    list.innerHTML = html;
    if (at) { const r = list.querySelector('.row[data-i="' + at.dataset.i + '"]'); (r || map.getCanvas()).focus({ preventScroll: true }); }
  }
  $('list').addEventListener('click', (e) => { const row = e.target.closest('.row'); const act = e.target.closest('[data-do]');
    // a row of the area list is already in view: the map stays put (so the list does too) unless the pin is hidden or the map is zoomed far out
    if (row) { const i = +row.dataset.i; const far = S.q.trim() || S.savedOnly || map.getZoom() < 11; exitSearch(); openPlace(i, { move: far ? 'fly' : 'reveal', push: true, focus: true }); }
    else if (act) { const a = act.dataset.do; if (a === 'retry') retryPins(); else if (a === 'near') geo.trigger(); else if (a === 'fit') fitTo(R.cur); else if (a === 'reset') { resetFilters(); refresh(); } } });
  function fitTo(idx) { if (!idx.length) return; const b = new maplibregl.LngLatBounds(); for (const i of idx) b.extend([DATA[i].lon, DATA[i].lat]); map.fitBounds(b, { padding: framePadding(true), maxZoom: 14, duration: 700 }); }

  /* ---------------- place card ---------------- */
  let selIndex = -1; let postsOpen = false;
  const hashFor = (d) => '#p=' + d.lat + ',' + d.lon + ',' + encodeURIComponent(d.name.slice(0, 24));
  function setHash(d, push) { const url = location.pathname + location.search + (d ? hashFor(d) : '');
    try { if (d && push && !(history.state && history.state.place)) history.pushState({ place: 1 }, '', url); else history.replaceState(d ? history.state : null, '', url); } catch (e) { /* history not available: the card still works */ } }
  function moveTo(d, zoom) { const r = freeRect(true); const W = innerWidth, Hh = innerHeight; map.easeTo({ center: [d.lon, d.lat], zoom: Math.max(map.getZoom(), zoom || 0), offset: [(r.l + r.r) / 2 - W / 2, (r.t + r.b) / 2 - Hh / 2], duration: 600 }); }
  function reveal(d) { const p = map.project([d.lon, d.lat]); const r = freeRect(true); const m = 36; if (p.x < r.l + m || p.x > r.r - m || p.y < r.t + m || p.y > r.b - m) moveTo(d, 0); }
  function renderPlace() { const d = DATA[selIndex]; if (!d) return; const m = cardOf(d); const isSaved = savedIdx.has(selIndex); const el = $('place'); const y = el.scrollTop;
    const facts = (m.facts || []).filter((f) => f[1]); const items = m.links ? m.links.items : []; const cut = !postsOpen && items.length > 5 ? 4 : items.length;
    const waiting = detailsState === 'wait' ? '<p class="small">' + esc(t('detailsLoading')) + '</p>' : detailsState === 'fail' ? '<p class="small">' + esc(t('detailsFail')) + ' <button type="button" class="link" data-do="details">' + esc(t('retry')) + '</button></p>' : '';
    el.innerHTML = '<div class="pc-head"><h2 id="place-title">' + esc(m.title) + '</h2>' + (m.sub ? '<div class="alt">' + esc(m.sub) + '</div>' : '') + '<button type="button" id="place-close" class="icon" aria-label="' + esc(t('close')) + '">' + IC.x + '</button></div><div class="pc-body">'
      + '<div class="pc-meta"><i class="dot' + (FEAT[selIndex].properties.d ? ' d2' : '') + '" style="--c:' + colorOf(selIndex) + '"></i>' + (m.meta || []).map((x) => '<span>' + esc(x) + '</span>').join('') + '</div>'
      + (m.status ? '<div class="pc-status ' + esc(m.status.tone || 'plain') + '">' + esc(m.status.text) + '</div>' : '')
      + '<div class="acts"><a class="act primary" target="_blank" rel="noopener" title="' + esc(t('directionsT')) + '" href="https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(m.query) + '">' + IC.go + '<span>' + esc(t('directions')) + '</span></a>'
      + (m.website ? '<a class="act" target="_blank" rel="noopener" href="' + esc(m.website) + '">' + IC.web + '<span>' + esc(t('website')) + '</span></a>' : '')
      + '<button type="button" class="act" data-do="save" aria-pressed="' + (isSaved ? 'true' : 'false') + '">' + IC.save + '<span>' + esc(t(isSaved ? 'saved' : 'save')) + '</span></button><button type="button" class="act" data-do="share">' + IC.share + '<span>' + esc(t('share')) + '</span></button></div>'
      + (facts.length ? '<dl class="facts">' + facts.map((f) => '<dt>' + esc(f[0]) + '</dt><dd>' + esc(f[1]) + '</dd>').join('') + '</dl>' : '')
      + (m.notes ? '<p class="notes"' + (m.notesLang && m.notesLang !== lang ? ' lang="' + esc(m.notesLang) + '"' : '') + '>' + esc(m.notes) + '</p>' : '') + waiting
      + (m.tags && m.tags.length ? '<div class="tagline">' + m.tags.map((x) => '<span>' + esc(tagLabel(x)) + '</span>').join('') + '</div>' : '')
      + (items.length ? '<div class="posts"><span>' + esc(m.links.label) + (lang === 'ja' ? '：' : ':') + '</span>' + items.slice(0, cut).map((x) => '<a target="_blank" rel="noopener"' + (x.title ? ' title="' + esc(x.title) + '"' : '') + ' href="' + esc(x.href) + '">' + esc(x.text) + '</a>').join('')
        + (cut < items.length ? '<button type="button" class="link" data-do="posts">' + esc(t('allPosts', items.length - cut)) + '</button>' : '') + (m.links.more ? '<span>' + esc(t('others', m.links.more)) + '</span>' : '') + '</div>' : '')
      + ((m.small || []).filter(Boolean).length ? '<div class="small">' + m.small.filter(Boolean).map((x) => '<div>' + (x.ring ? '<i class="ring"></i>' : '') + esc(x.text || x) + '</div>').join('') + '</div>' : '') + '</div>';
    el.scrollTop = y; }
  function openPlace(i, o) { o = o || {}; const d = DATA[i]; if (!d) return; const fresh = selIndex !== i; selIndex = i; if (fresh) postsOpen = false; S.sel = { name: d.name, lat: d.lat, lon: d.lon };
    if (view !== 'list') setView('list'); const el = $('place'); el.hidden = false; document.body.classList.add('has-place'); renderPlace(); if (fresh) el.scrollTop = 0;
    drawSel(); markRow(); setHash(d, o.push); save();
    if (o.move === 'fly') moveTo(d, 13); else if (o.move === 'reveal') reveal(d);
    if (o.focus) el.focus({ preventScroll: true }); }
  function closePlace(fromHistory) { if (selIndex < 0) return; const had = $('place').contains(document.activeElement); const was = selIndex; selIndex = -1; S.sel = null; $('place').hidden = true; document.body.classList.remove('has-place'); drawSel(); markRow();
    if (!fromHistory) { if (history.state && history.state.place) { try { history.back(); } catch (e) { setHash(null); } } else setHash(null); } save();
    if (had) { const r = $('list').querySelector('.row[data-i="' + was + '"]'); (r || map.getCanvas()).focus({ preventScroll: true }); } } // never to the search box: that opens the search view on a phone
  const markRow = () => { for (const r of $('list').querySelectorAll('.row')) r.classList.toggle('sel', +r.dataset.i === selIndex); };
  addEventListener('popstate', () => { const h = hashPlace(); if (!h) { closePlace(true); return; } const i = findPlace(h, true); if (i >= 0) openPlace(i, { move: 'fly', push: false }); else { closePlace(true); setHash(null); toast(t('gone')); } });
  $('place').addEventListener('click', (e) => { if (e.target.closest('#place-close')) { closePlace(); return; } const b = e.target.closest('[data-do]'); if (!b) return; const a = b.dataset.do; const d = DATA[selIndex];
    if (a === 'posts') { postsOpen = true; renderPlace(); } else if (a === 'details') { loadDetails(); renderPlace(); } else if (a === 'share') sharePlace(d)
    else if (a === 'save') { const k = savedList.findIndex((s) => findPlace(s) === selIndex); if (k >= 0) { savedList.splice(k, 1); savedIdx.delete(selIndex); toast(t('unsavedToast')); } else { savedList.unshift({ name: d.name, lat: d.lat, lon: d.lon }); savedIdx.add(selIndex); toast(t('savedToast')); }
      store.set(SAVED_KEY, savedList); renderPlace(); $('place').querySelector('[data-do="save"]').focus({ preventScroll: true }); if (S.savedOnly) refresh(); else paintCats(); } });
  async function sharePlace(d) { const url = location.origin + location.pathname + hashFor(d); const title = cardOf(d).title + ' · ' + t('title').replace(/\u200b/g, '');
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); toast(t('copied')); } catch (e) { const ta = document.createElement('textarea'); ta.value = url; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (err) { /* no clipboard */ } ta.remove(); toast(ok ? t('copied') : url); } }
  // swipe the card down by its heading to close it (phones)
  let pdrag = null; $('place').addEventListener('pointerdown', (e) => { if (phone() && e.target.closest('.pc-head') && !e.target.closest('button') && $('place').scrollTop <= 0) pdrag = { id: e.pointerId, y: e.clientY }; });
  addEventListener('pointerup', (e) => { if (pdrag && e.pointerId === pdrag.id) { if (e.clientY - pdrag.y > 60) closePlace(); pdrag = null; } }); addEventListener('pointercancel', () => { pdrag = null; });

  /* ---------------- about, toast, language ---------------- */
  const about = $('about');
  function renderAbout() { const groups = P.categoryGroups || [{ id: '' }]; const multi = groups.length > 1;
    const leg = groups.map((g) => (multi && P.categories.filter((c) => (c.group || '') === g.id).length > 1 ? '<li><h4>' + esc(g[lang] || g.en) + '</h4></li>' : '') + P.categories.filter((c) => !multi || (c.group || '') === g.id).map((c) => '<li><i class="dot" style="--c:' + esc(c.color) + '"></i><span>' + esc(catLabel(c.id, true)) + '</span></li>').join('')).join('');
    about.innerHTML = '<div class="ab"><button type="button" class="icon x" aria-label="' + esc(t('close')) + '">' + IC.x + '</button><h2 id="about-title">' + esc(t('title')) + '</h2><div class="ps">' + (t('about') || []).map((p) => '<p>' + esc(p) + '</p>').join('') + '</div>'
      + (DATA ? '<p class="stat">' + esc(t('stat', N, day(META.built || ''))) + '</p>' : '')
      + '<div><h3>' + esc(t('language')) + '</h3><div class="seg lang" role="group"><button type="button" data-lang="en" lang="en" aria-pressed="' + (lang === 'en') + '">English</button><button type="button" data-lang="ja" lang="ja" aria-pressed="' + (lang === 'ja') + '">日本語</button></div></div>'
      + '<div><h3>' + esc(t('legend')) + '</h3><ul class="legend">' + leg + (P.dates ? '<li><i class="mk dated"></i><span>' + esc(t('legendDated')) + '</span></li>' : '') + '<li><i class="mk ring"></i><span>' + esc((P.text[lang] && P.text[lang].ring) || t('legendRing')) + '</span></li>' + (P.markers || []).map((m) => '<li><i class="mk diamond"></i><span>' + esc(m[lang] || m.en) + '</span></li>').join('') + '</ul></div>'
      + (P.others && P.others.length ? '<div><h3>' + esc(t('otherMaps')) + '</h3><div class="others">' + P.others.map((o) => '<a href="' + esc(o.href) + '">' + esc(o[lang] || o.en) + '</a>').join('') + '</div></div>' : '') + '</div>'; }
  document.addEventListener('click', (e) => { if (e.target.closest('.js-about')) { renderAbout(); if (about.showModal) about.showModal(); else about.setAttribute('open', ''); } else if (e.target.closest('.js-lang')) setLang(lang === 'ja' ? 'en' : 'ja'); });
  about.addEventListener('click', (e) => { const l = e.target.closest('[data-lang]'); if (l) { setLang(l.dataset.lang); renderAbout(); about.querySelector('[data-lang="' + lang + '"]').focus(); } else if (e.target === about || e.target.closest('.x')) about.close ? about.close() : about.removeAttribute('open'); });
  let toastTimer = 0; function toast(s) { const el = $('toast'); el.textContent = s; el.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 3200); }
  function setLang(l) { if (l !== 'ja' && l !== 'en') return; lang = l; try { localStorage.setItem(LANG_KEY, l); } catch (e) { /* no storage */ } paintLang(); if (DATA) { paintFilters(); if (selIndex >= 0) renderPlace(); } paintCats(); renderList(); }
  function paintLang() {
    document.documentElement.lang = lang; document.title = t('title').replace(/\u200b/g, ''); $('title').textContent = t('title');
    document.querySelectorAll('[data-t]').forEach((x) => { x.textContent = t(x.dataset.t); }); document.querySelectorAll('[data-tp]').forEach((x) => { x.placeholder = t(x.dataset.tp); }); document.querySelectorAll('[data-ta]').forEach((x) => x.setAttribute('aria-label', t(x.dataset.ta)));
    document.querySelectorAll('.js-lang').forEach((b) => { b.textContent = lang === 'ja' ? 'English' : '日本語'; b.lang = lang === 'ja' ? 'en' : 'ja'; }); document.querySelectorAll('.js-about').forEach((b) => { b.title = t('about'); });
    lastDot.title = t('lastpos'); for (const [c, k] of [['zoom-in', 'zin'], ['zoom-out', 'zout'], ['geolocate', 'find']]) document.querySelectorAll('button.maplibregl-ctrl-' + c).forEach((b) => { b.title = t(k); b.setAttribute('aria-label', t(k)); });
    document.querySelectorAll('.home-mark').forEach((m) => { m.title = m.dataset[lang] || m.dataset.en; });
    paintMapNames(); paintPinLabels(); }
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !about.open) { if (selIndex >= 0) closePlace(); else if (view === 'filters') { setView('list'); $('filters-btn').focus(); } else if (document.body.classList.contains('searching')) exitSearch(); else if (document.activeElement === q && q.value) { q.value = ''; S.q = ''; paintSearch(); refresh(); } }
    else if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && !about.open) { e.preventDefault(); q.focus(); } });

  /* ---------------- start ---------------- */
  document.querySelectorAll('.js-about').forEach((b) => { b.innerHTML = IC.info; }); $('search').querySelector('.glass').innerHTML = IC.search; $('q-clear').innerHTML = IC.x; $('search-back').innerHTML = IC.back; $('filters-btn').querySelector('.ic').innerHTML = IC.filters; $('filters-close').innerHTML = IC.x;
  q.value = S.q; paintSearch(); paintLang(); paintCats(); layout(); renderList(); $('apply').textContent = t('close');
  if (phone() && S.q.trim()) setSnap('half');
  window.__mapData.pins.then(onPins);
  // for the page test and for debugging in the console
  window.__mapui = { P, S, map, geo, get DATA() { return DATA; }, get META() { return META; }, get R() { return R; }, get lang() { return lang; }, get selIndex() { return selIndex; }, get details() { return detailsState; }, get pinsDrawn() { return pinsDrawn; }, get searchReady() { return hayDone; }, get snap() { return snap; }, get view() { return view; },
    refresh, compute, openPlace, closePlace, findPlace, setLang, unpack, norm, today: TODAY, savedKey: SAVED_KEY, langKey: LANG_KEY };
})();
