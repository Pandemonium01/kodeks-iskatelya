(function () {
  'use strict';

  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  var main = $('#cx-main');

  // ---------- Состояние ----------
  var DATA = null;
  var byId = {};
  var byNorm = {};
  var FAV_KEY = 'codex_faves_v1';
  var faves = loadFaves();

  function loadFaves() {
    try { var a = JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }) : []; } catch (e) { return []; }
  }
  function saveFaves() {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(faves)); } catch (e) {}
    var badge = $('#cx-saved-count');
    if (badge) { badge.hidden = faves.length === 0; badge.textContent = String(faves.length); }
  }
  function isFav(id) { return faves.indexOf(id) !== -1; }
  function toggleFav(id) {
    var i = faves.indexOf(id);
    if (i === -1) { faves.push(id); toast('Добавлено в избранное'); } else { faves.splice(i, 1); toast('Убрано из избранного'); }
    saveFaves();
    return i === -1;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function plural(n, one, few, many) {
    var a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }
  function num(n) { return Number(n || 0).toLocaleString('ru-RU'); }

  var toastTimer = null;
  function toast(msg) {
    var t = $('#cx-toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('is-visible'); }, 2600);
  }

  var KIND_LABEL = { spells: 'Заклинание', items: 'Предмет', bestiary: 'Существо', races: 'Раса', classes: 'Класс', articles: 'Статья', guides: 'Справочник' };
  var KIND_ICON = {
    spells: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 2l1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="18.5" cy="17.5" r="2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
    items: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 3l8 4v10l-8 4-8-4V7z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 12l8-5M12 12L4 7M12 12v9" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
    bestiary: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M5 10c0-4 3-7 7-7s7 3 7 7c0 5-3 9-7 11-4-2-7-6-7-11z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9.5" cy="10.5" r="1.3" fill="currentColor"/><circle cx="14.5" cy="10.5" r="1.3" fill="currentColor"/></svg>',
    races: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    classes: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M6 4h12l-2 6 4 2-8 8-8-8 4-2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    articles: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M5 4h11l3 3v13H5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8 10h8M8 14h8M8 17h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    guides: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M4 5c3-1 5-1 8 1 3-2 5-2 8-1v13c-3-1-5-1-8 1-3-2-5-2-8-1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>'
  };

  function slugOf(id) { return String(id || '').replace(/^\//, '').replace(/\/+$/, '').replace(/\//g, '~'); }
  function idOfSlug(slug) { return '/' + String(slug || '').replace(/~/g, '/') + '/'; }
  function hrefOf(item) { return '#/' + item.kind + '/' + slugOf(item.id); }
  function shortDesc(item) {
    var d = String(item.desc || '').replace(/\s+/g, ' ').trim();
    return d.length > 170 ? d.slice(0, 167).replace(/\s+\S*$/, '') + '…' : d;
  }
  function pills(item) {
    var out = [];
    if (item.custom) out.push('<span class="cx-pill cx-pill-custom">Кастом</span>');
    if (item.homebrew) out.push('<span class="cx-pill cx-pill-hb">Homebrew</span>');
    if (item.kind === 'spells') {
      out.push('<span class="cx-pill cx-pill-red">' + (item.level === 0 ? 'Заговор' : item.level + ' ур.') + '</span>');
      if (item.school) out.push('<span class="cx-pill">' + esc(cap(item.school)) + '</span>');
      if (item.ritual) out.push('<span class="cx-pill cx-pill-teal">Ритуал</span>');
      if (item.concentration) out.push('<span class="cx-pill cx-pill-gold">Концентрация</span>');
      return out.join('');
    }
    if (item.kind === 'bestiary') {
      if (item.crLabel) out.push('<span class="cx-pill cx-pill-red">ОП ' + esc(item.crLabel) + '</span>');
      if (item.type) out.push('<span class="cx-pill">' + esc(cap(item.type)) + '</span>');
      if (item.size) out.push('<span class="cx-pill">' + esc(cap(item.size)) + '</span>');
      return out.join('');
    }
    if (item.kind === 'items') {
      if (item.rarity) out.push('<span class="cx-pill cx-pill-gold">' + esc(cap(item.rarity)) + '</span>');
      if (item.itemType) out.push('<span class="cx-pill">' + esc(item.itemType) + '</span>');
      return out.join('');
    }
    return out.join('');
  }
  function cap(s) { s = String(s || ''); return s ? s[0].toUpperCase() + s.slice(1) : s; }
  function rowHtml(item) {
    var sub = item.kind === 'spells' ? item.subtitle : (item.kind === 'bestiary' || item.kind === 'items') ? (item.source || item.subtitle || '') : (item.subtitle || item.source || '');
    return '<a class="cx-row" href="' + hrefOf(item) + '"><div class="cx-row-main"><div class="cx-row-title">' + esc(item.title) + '</div><div class="cx-row-sub">' + esc(sub) + '</div></div><div class="cx-row-meta">' + pills(item) + '</div></a>';
  }
  function tileHtml(item, imageUrl) {
    var style = imageUrl ? ' style="background-image:linear-gradient(180deg, rgba(20,12,6,0) 0%, rgba(20,12,6,0.15) 100%), url(\'' + imageUrl + '\')"' : '';
    var tag = item.custom ? '<span class="cx-tile-tag cx-tile-tag-custom">Кастом</span>' : item.homebrew ? '<span class="cx-tile-tag">Homebrew</span>' : (item.source ? '<span class="cx-tile-tag">' + esc(item.source) + '</span>' : '');
    var en = (String(item.title).match(/\[(.*)\]/) || [])[1] || '';
    var baseTitle = stripBrackets(item.title);
    var sub = en || (item.custom ? (item.kind === 'classes' ? 'Кастомный класс' : 'Кастомная раса') : (item.kind === 'classes' ? 'Класс D&D 5e' : item.kind === 'races' ? 'Раса D&D 5e' : (item.subtitle || item.source || '')));
    return '<a class="cx-tile' + (item.homebrew ? ' is-hb' : '') + (item.custom ? ' is-custom' : '') + '" href="' + hrefOf(item) + '"' + style + '>' + tag + '<span class="cx-tile-body"><h3>' + esc(baseTitle) + '</h3><p>' + esc(sub) + '</p></span></a>';
  }

  // ---------- Загрузка данных ----------
  var DATA_PARTS = ['data/d1-core.js', 'data/d2-spells-items.js', 'data/d3-articles.js', 'data/d4-bestiary-1.js', 'data/d4-bestiary-2.js', 'data/d4-bestiary-3.js', 'data/d4-bestiary-4.js', 'data/d5-bestiary-hb.js'];
  function loadData() {
    return new Promise(function (resolve, reject) {
      if (window.CODEX_DATA) return resolve(window.CODEX_DATA);
      var pending = DATA_PARTS.length, error = null;
      function done() {
        if (--pending > 0 || error) return;
        var parts = window.__CODEX_PARTS || [];
        if (!parts.length) { reject(new Error('Данные не загружены')); return; }
        var data = {};
        parts.forEach(function (part) {
          Object.keys(part).forEach(function (k) {
            if (Array.isArray(part[k]) && Array.isArray(data[k])) data[k] = data[k].concat(part[k]);
            else data[k] = part[k];
          });
        });
        window.CODEX_DATA = data;
        resolve(data);
      }
      DATA_PARTS.forEach(function (u) {
        var s = document.createElement('script');
        s.src = u; s.async = false;
        s.onload = done;
        s.onerror = function () { if (!error) { error = new Error('Файл ' + u + ' не найден'); reject(error); } };
        document.head.appendChild(s);
      });
    });
  }

  function indexData(data) {
    byId = {};
    byNorm = {};
    var allLists = [];
    Object.keys(data).forEach(function (k) { if (Array.isArray(data[k])) allLists = allLists.concat(data[k]); });
    allLists.forEach(function (it) {
      it._search = ((it.title || '') + ' ' + (it.desc || '').slice(0, 240) + ' ' + (it.subtitle || '') + ' ' + (it.source || '')).toLowerCase();
      byId[it.id] = it;
      var key = String(it.id).replace(/_/g, '-').replace(/\/?$/, '/');
      if (!byNorm[key]) byNorm[key] = it.id;
      if (it.url) {
        try { var uk = new URL(it.url).pathname.replace(/_/g, '-').replace(/\/?$/, '/'); if (!byNorm[uk]) byNorm[uk] = it.id; } catch (e) {}
      }
    });
    (data.meta && data.meta.urlIndex || []).forEach(function (pair) {
      var m = pair[1].match(/^([a-z]+)\/(.+)$/);
      if (!m) return;
      var targetId = m[2];
      if (byId[targetId] && !byNorm[pair[0]]) byNorm[pair[0]] = targetId;
    });
  }

  // ---------- Подключение Homebrew, кастомного набора и нормализация полей ----------
  var CUSTOM_PACK = Array.isArray(window.CODEX_CUSTOM_PACK) ? window.CODEX_CUSTOM_PACK : [];
  var SIZE_WORDS = [['Крошечный', 'крошечный'], ['Маленький', 'маленький'], ['Средний', 'средний'], ['Большой', 'большой'], ['Огромный', 'огромный'], ['Громадный', 'громадный']];

  function textFromHtml(html) {
    return String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s+([,.;:])/g, '$1').trim();
  }
  function normalizeBestiaryItem(it) {
    if (it.custom) return;
    var sub = String(it.subtitle || '');
    for (var i = 0; i < SIZE_WORDS.length; i++) {
      if (sub.indexOf(SIZE_WORDS[i][0]) === 0) {
        it.size = SIZE_WORDS[i][1];
        var rest = sub.slice(SIZE_WORDS[i][0].length).trim();
        var typePart = rest.split('(')[0].split(',')[0].trim();
        typePart = typePart.replace(/^или\s+(крошечн|маленьк|средн|больш|огромн|громадн)\w*\s+/i, '').trim();
        if (typePart) it.type = typePart;
        break;
      }
    }
    var h = String(it.html || '');
    function fromHtml(rx) { var mm = rx.exec(h); if (!mm) return null; var v = textFromHtml(mm[1]); return v || null; }
    if (it.ac == null) { var ac = fromHtml(/Класс Доспеха<\/strong>\s*([\s\S]*?)<\/li>/); if (ac) it.ac = ac; }
    if (it.hp == null) { var hp = fromHtml(/Хиты<\/strong>\s*([\s\S]*?)<\/li>/); if (hp) it.hp = hp; }
    if (it.speed == null) { var sp = fromHtml(/Скорость<\/strong>\s*([\s\S]*?)<\/li>/); if (sp) it.speed = sp; }
  }
  function normalizeSpellItem(it) {
    if (it.comp) return;
    var m = /Компоненты:<\/strong>\s*([\s\S]*?)<\/li>/.exec(String(it.html || ''));
    if (m) { var c = textFromHtml(m[1]); if (c) it.comp = c; }
  }
  function normalizeItem(it) {
    if (it.custom) return;
    var t = String(it.itemType || '').trim();
    t = t.replace(/\s*\([^)]*$/, '').replace(/\s*\)\s*$/, '').trim();
    if (t) it.itemType = t;
  }
  function mergeCatalog(data) {
    ['classes', 'races', 'spells', 'items', 'bestiary'].forEach(function (k) {
      var hb = data[k + '-hb'];
      if (Array.isArray(hb) && hb.length) {
        hb.forEach(function (it) { it.homebrew = true; if (!it.kind) it.kind = k; });
        data[k] = data[k].concat(hb);
      }
    });
    (data.spells || []).forEach(normalizeSpellItem);
    (data.items || []).forEach(normalizeItem);
    (data.bestiary || []).forEach(normalizeBestiaryItem);
    CUSTOM_PACK.forEach(function (it) { if (data[it.kind]) data[it.kind].push(it); });
  }

  // ---------- Темы/акценты для обложек ----------
  var COVER_THEMES = {
    classes: ['#5a1f18', '#1f3b4a', '#2c2440', '#153a2f', '#4a2f17', '#23304e'],
    races: ['#3a2a1a', '#1f3b4a', '#2c2440', '#153a2f', '#44201d', '#23304e']
  };
  var PALETTE = {
    barbarian: ['#6b1f1a', '#2a120e'], bard: ['#4d2a5c', '#1e1028'], cleric: ['#b88a2a', '#3a2a10'], druid: ['#2f5a2c', '#12260f'],
    fighter: ['#8c2b1f', '#2a120e'], monk: ['#b5651d', '#3a2410'], paladin: ['#a07a2a', '#2c200c'], ranger: ['#2c5a3a', '#10241a'],
    rogue: ['#3a3a4a', '#14141c'], sorcerer: ['#8c2b6f', '#2a0f22'], warlock: ['#4b2a6b', '#180f24'], wizard: ['#2a4a8c', '#0f1a2c'],
    artificer: ['#a05a2a', '#301a0c'], sidekick: ['#4a4a3a', '#18180f'], default: ['#4a3a2a', '#1a120c']
  };
  function classPalette(id) {
    for (var k in PALETTE) if (id.indexOf(k) !== -1) return PALETTE[k];
    return PALETTE.default;
  }
  function cssForCovers() {
    var css = '';
    DATA.classes.forEach(function (it) { var p = classPalette(it.id); css += '.cov' + hashId(it.id) + '{background-image:linear-gradient(140deg,' + p[0] + ',' + p[1] + ');}'; });
    DATA.races.forEach(function (it) { var p = PALETTE.default; css += '.cov' + hashId(it.id) + '{background-image:linear-gradient(140deg,' + p[0] + ',' + p[1] + ');}'; });
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  }
  function hashId(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h.toString(36); }

  // ---------- Роутер ----------
  var lastFocus = null;
  function parseHash() {
    var h = (location.hash || '').replace(/^#/, '');
    try { h = decodeURIComponent(h); } catch (e) {}
    if (!h || h === '/') return { name: 'home' };
    var parts = h.replace(/^\/+/, '').split('?');
    var path = parts[0].split('/');
    var q = new URLSearchParams(parts[1] || '');
    if (path[0] === 'tools') return { name: 'tools' };
    if (path[0] === 'saved') return { name: 'saved' };
    if (path[0] === 'custom') return { name: 'custom' };
    if (path[0] === 'all') return { name: 'all', q: q };
    if (KIND_LABEL[path[0]]) return { name: 'list', kind: path[0], q: q, id: path[1] ? idOfSlug(path.slice(1).join('/')) : null };
    return { name: 'home' };
  }
  function setNav(name) {
    $$('#cx-nav a').forEach(function (a) { a.classList.toggle('is-active', a.getAttribute('data-nav') === name); a.removeAttribute('aria-current'); if (a.getAttribute('data-nav') === name) a.setAttribute('aria-current', 'page'); });
    $$('#cx-drawer a').forEach(function (a) { a.classList.toggle('is-active', a.getAttribute('data-nav') === name); });
  }

  function route() {
    if (!DATA) return;
    closeDrawer();
    var r = parseHash();
    lastFocus = document.activeElement;
    if (r.name === 'home') { setNav('home'); renderHome(); }
    else if (r.name === 'tools') { setNav('tools'); renderTools(); }
    else if (r.name === 'saved') { setNav('saved'); renderSaved(); }
    else if (r.name === 'custom') { setNav('custom'); renderCustom(); }
    else if (r.name === 'all') { setNav('home'); renderAll(r.q); }
    else if (r.name === 'list') {
      setNav(r.kind);
      if (r.id) renderDetail(r.kind, r.id);
      else if (r.kind === 'spells') renderSpells(r.q);
      else if (r.kind === 'bestiary') renderBestiary(r.q);
      else if (r.kind === 'items') renderItems(r.q);
      else if (r.kind === 'races' || r.kind === 'classes') renderCovers(r.kind, r.q);
      else renderArticles(r.q);
    }
    // прокрутка наверх
    try { window.scrollTo({ top: 0, behavior: 'auto' }); } catch (e) { window.scrollTo(0, 0); }
    main.focus({ preventScroll: true });
  }

  function render(html) {
    var loading = $('#cx-loading');
    if (loading) loading.hidden = true;
    main.innerHTML = html;
  }

  // ---------- Элементы интерфейса ----------
  function sectionHead(title, sub, moreHref, moreText) {
    return '<div class="cx-section-head"><div><h2>' + esc(title) + '</h2>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div>' + (moreHref ? '<a class="cx-more" href="' + moreHref + '">' + esc(moreText || 'Смотреть все →') + '</a>' : '') + '</div>';
  }
  function paper(inner, extraClass) { return '<section class="cx-paper' + (extraClass ? ' ' + extraClass : '') + '">' + inner + '</section>'; }

  // ---------- Главная ----------
  function renderHome() {
    var d = DATA.meta;
    function customN(k) { return DATA[k].filter(function (x) { return x.custom; }).length; }
    function statNote(k, hbCount) { var c = customN(k); return 'офиц. ' + num(d.counts[k]) + ' · Homebrew ' + num(hbCount) + (c ? ' · кастом ' + c : ''); }
    var totalAll = DATA.classes.length + DATA.races.length + DATA.spells.length + DATA.items.length + DATA.bestiary.length + DATA.articles.length;
    var stats = [
      ['classes', 'classes', DATA.classes.length, 'классов', statNote('classes', d.counts.classesHb)],
      ['races', 'races', DATA.races.length, 'рас', statNote('races', d.counts.racesHb)],
      ['spells', 'spells', DATA.spells.length, 'заклинаний', statNote('spells', d.counts.spellsHb)],
      ['items', 'items', DATA.items.length, 'предметов', statNote('items', d.counts.itemsHb)],
      ['bestiary', 'bestiary', DATA.bestiary.length, 'существ', statNote('bestiary', d.counts.bestiaryHb)],
      ['articles', 'articles', d.counts.articles, 'статей и гайдов', 'news, механики, lore']
    ];
    var statsHtml = stats.map(function (s) {
      return '<a class="cx-stat" href="#/' + s[0] + '"><strong>' + num(s[2]) + '</strong><span>' + s[3] + '</span><small>' + s[4] + '</small></a>';
    }).join('');

    var baseClasses = DATA.classes.filter(function (c) { return !c.homebrew && !/sidekick/i.test(c.id) && !/напарник/i.test(c.desc || ''); });
    if (!baseClasses.length) baseClasses = DATA.classes.filter(function (c) { return !/sidekick/i.test(c.id); });
    var classesHtml = '<div class="cx-tile-grid">' + baseClasses.slice(0, 12).map(function (c) { return tileHtml(c, c._art ? 'assets/dndsu/' + c._art : null); }).join('') + '</div>';

    var spellPicks = ['fireball', 'magic_missile', 'healing_word', 'shield', 'misty_step', 'counterspell', 'fireball', 'feather_fall'];
    var spellList = DATA.spells.filter(function (s) { return !s.homebrew && /^(Огненный шар|Волшебная стрела|Лечащее слово|Щит|Туманный шаг|Контрзаклинание|Переносное убежище|Парящий диск)\b/i.test(s.title); }).slice(0, 6);
    var spellsHtml = '<div class="cx-rows">' + (spellList.length ? spellList.map(rowHtml).join('') : DATA.spells.filter(function (s) { return !s.homebrew; }).slice(0, 6).map(rowHtml).join('')) + '</div>';

    var beasts = DATA.bestiary.filter(function (b) { return !b.homebrew && ['Гоблин', 'Дракон', 'Волк', 'Огр', 'Зомби', 'Скелет', 'Кобольд', 'Тролль', 'Орк'].some(function (n) { return b.title.indexOf(n) === 0; }); });
    var beastHtml = '<div class="cx-rows">' + (beasts.length ? beasts.slice(0, 6).map(rowHtml).join('') : DATA.bestiary.filter(function (b) { return !b.homebrew; }).slice(0, 6).map(rowHtml).join('')) + '</div>';

    var items = DATA.items.filter(function (i) { return !i.homebrew; }).slice(0, 6);
    var itemsHtml = '<div class="cx-rows">' + items.map(rowHtml).join('') + '</div>';

    var articles = DATA.articles.filter(function (a) { return a.section === 'Новичку'; }).concat(DATA.articles.filter(function (a) { return a.section !== 'Новичку' && !a.homebrew; })).slice(0, 3);
    var artHtml = '<div class="cx-spot">' + articles.map(function (a) {
      return '<a class="cx-spot-card" href="' + hrefOf(a) + '"><span class="cx-pill cx-pill-teal">' + esc(a.section || 'Статья') + '</span><h3>' + esc(stripBrackets(a.title)) + '</h3><p>' + esc(shortDesc(a)) + '</p><span class="cx-spot-meta">Читать →</span></a>';
    }).join('') + '</div>';

    render(
      '<section class="cx-paper cx-hero">' +
        '<div>' +
          '<p class="cx-eyebrow">Офлайн-справочник · ' + num(totalAll) + ' записей</p>' +
          '<h1>Кодекс <em>Искателя</em></h1>' +
          '<p class="lead">Все материалы с dnd.su — классы, расы, заклинания, бестиарий, магические предметы и статьи — под рукой и без интернета. Ищите, фильтруйте, читайте и добавляйте в избранное.</p>' +
          '<div class="cx-hero-actions">' +
            '<a class="cx-btn cx-btn-primary" href="#/spells">Заклинания</a>' +
            '<a class="cx-btn cx-btn-dark" href="#/bestiary">Бестиарий</a>' +
            '<a class="cx-btn cx-btn-ghost" href="characters.html">Создать героя</a>' +
            '<a class="cx-btn cx-btn-ghost" href="#/tools">Инструменты мастера</a>' +
          '</div>' +
          '<button type="button" class="cx-hero-search" id="cx-hero-search" aria-label="Открыть поиск по кодексу"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16.5 16.5 21 21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg> Найти заклинание, монстра, предмет… <kbd>/</kbd></button>' +
        '</div>' +
        '<div class="cx-stats">' + statsHtml + '</div>' +
      '</section>' +

      '<section class="cx-paper cx-section cx-section-paper">' +
        sectionHead('Классы', 'Двенадцать базовых классов, напарники и материалы Homebrew — от воина до изобретателя.', '#/classes', 'Все классы →') +
        classesHtml +
      '</section>' +

      '<div class="cx-section cx-duo">' +
        paper('<div class="cx-pad">' + sectionHead('Заклинания', 'Фильтры по уровню, школе, классу и компонентам.', '#/spells') + spellsHtml + '</div>') +
        paper('<div class="cx-pad">' + sectionHead('Бестиарий', 'Монстры с показателем опасности, характеристиками и действиями.', '#/bestiary') + beastHtml + '</div>') +
      '</div>' +

      '<div class="cx-section cx-duo cx-duo-alt">' +
        paper('<div class="cx-pad">' + sectionHead('Магические предметы', 'Зелья, оружие, артефакты с редкостью и описанием.', '#/items') + itemsHtml + '</div>') +
        paper('<div class="cx-pad">' + sectionHead('Статьи и гайды', 'Правила, механики, lore и советы для новичков.', '#/articles') + artHtml + '</div>') +
      '</div>'
    );
    var heroSearch = $('#cx-hero-search');
    if (heroSearch) heroSearch.addEventListener('click', openSearch);
  }

  function stripBrackets(t) { return String(t || '').replace(/\s*\[[^\]]+\]\s*$/, ''); }

  // ---------- Списки ----------
  function qParam(q, key) { return (q && q.get(key)) || ''; }
  function listUrl(base, kind, params) {
    var p = new URLSearchParams();
    for (var k in params) if (params[k] !== '' && params[k] != null) p.set(k, params[k]);
    var s = p.toString();
    if (base === 'all') return '#/all' + (s ? '?' + s : '');
    return '#/' + kind + (s ? '?' + s : '');
  }
  function readSort(q) { return qParam(q, 'sort') || 'az'; }
  function sortItems(items, sort) {
    var arr = items.slice();
    if (sort === 'az') arr.sort(function (a, b) { return a.title.localeCompare(b.title, 'ru'); });
    else if (sort === 'za') arr.sort(function (a, b) { return b.title.localeCompare(a.title, 'ru'); });
    else if (sort === 'cr') arr.sort(function (a, b) { return (a.cr == null ? 99 : a.cr) - (b.cr == null ? 99 : b.cr) || a.title.localeCompare(b.title, 'ru'); });
    else if (sort === 'cr-desc') arr.sort(function (a, b) { return (b.cr == null ? -1 : b.cr) - (a.cr == null ? -1 : a.cr) || a.title.localeCompare(b.title, 'ru'); });
    else if (sort === 'level') arr.sort(function (a, b) { return (a.level || 0) - (b.level || 0) || a.title.localeCompare(b.title, 'ru'); });
    return arr;
  }
  function matchText(item, term, fields) {
    if (!term) return true;
    term = term.toLowerCase();
    for (var i = 0; i < fields.length; i++) { if (String(item[fields[i]] || '').toLowerCase().indexOf(term) !== -1) return true; }
    return false;
  }

  // --- Заклинания ---
  function renderSpells(q) {
    var term = qParam(q, 'q'), level = qParam(q, 'level'), school = qParam(q, 'school'), cls = qParam(q, 'class'), comp = qParam(q, 'comp'), hb = qParam(q, 'hb'), sort = qParam(q, 'sort') || 'az';
    var all = DATA.spells;
    var schools = uniq(all.map(function (s) { return s.school; }).filter(Boolean)).sort(function (a, b) { return a.localeCompare(b, 'ru'); });
    var classes = uniq([].concat.apply([], all.map(function (s) { return s.classes || []; }))).sort(function (a, b) { return a.localeCompare(b, 'ru'); });
    var filtered = all.filter(function (s) {
      if (level !== '' && String(s.level) !== String(level)) return false;
      if (school && s.school !== school) return false;
      if (cls && (s.classes || []).indexOf(cls) === -1) return false;
      if (comp === 'v' && !/В/.test(s.comp || '')) return false;
      if (comp === 's' && !/С/.test(s.comp || '')) return false;
      if (comp === 'm' && !/М/.test(s.comp || '')) return false;
      if (comp === 'ritual' && !s.ritual) return false;
      if (comp === 'conc' && !s.concentration) return false;
      if (hb === 'official' && (s.homebrew || s.custom)) return false;
      if (hb === 'hb' && !s.homebrew) return false;
      if (hb === 'custom' && !s.custom) return false;
      if (term && !s._search.includes(term.toLowerCase())) return false;
      return true;
    });
    filtered = sortItems(filtered, sort);

    var levelOpts = '<option value="">Любой</option>' + ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].map(function (l) {
      return '<option value="' + l + '"' + (level === l ? ' selected' : '') + '>' + (l === '0' ? 'Заговор' : l + ' уровень') + '</option>';
    }).join('');
    var schoolOpts = '<option value="">Любая</option>' + schools.map(function (s) { return '<option' + (school === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
    var classOpts = '<option value="">Любой</option>' + classes.map(function (c) { return '<option' + (cls === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    var hbOpts = [['', 'Все'], ['official', 'Только официальные'], ['hb', 'Только Homebrew'], ['custom', 'Только кастомные']].map(function (o) { return '<option value="' + o[0] + '"' + (hb === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    var sortOpts = [['az', 'По алфавиту'], ['level', 'По уровню'], ['za', 'Я–А']].map(function (o) { return '<option value="' + o[0] + '"' + (sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    var compChips = [['', 'Любые'], ['v', 'Вербальный (В)'], ['s', 'Соматический (С)'], ['m', 'Материальный (М)'], ['ritual', 'Ритуал'], ['conc', 'Концентрация']].map(function (c) {
      return '<button type="button" class="cx-chip" data-comp="' + c[0] + '" aria-pressed="' + (comp === c[0] ? 'true' : 'false') + '">' + c[1] + '</button>';
    }).join('');

    render(
      '<div class="cx-crumbs"><a href="#/">Главная</a><span class="sep">/</span>Заклинания</div>' +
      '<div class="cx-panel cx-paper">' +
        '<div class="cx-searchline"><input type="search" class="cx-input" id="sp-q" placeholder="Название или описание заклинания…" value="' + esc(term) + '" aria-label="Поиск заклинаний"><select class="cx-select" id="sp-sort" aria-label="Сортировка" style="max-width:190px">' + sortOpts + '</select></div>' +
        '<div class="cx-filters">' +
          '<label class="cx-filter"><span>Уровень</span><select class="cx-select" id="sp-level">' + levelOpts + '</select></label>' +
          '<label class="cx-filter"><span>Школа</span><select class="cx-select" id="sp-school">' + schoolOpts + '</select></label>' +
          '<label class="cx-filter"><span>Класс</span><select class="cx-select" id="sp-class">' + classOpts + '</select></label>' +
          '<label class="cx-filter"><span>Источник</span><select class="cx-select" id="sp-hb">' + hbOpts + '</select></label>' +
        '</div>' +
        '<div class="cx-chips" role="group" aria-label="Компоненты и свойства" style="margin-top:12px">' + compChips + '</div>' +
      '</div>' +
      '<div class="cx-results-meta"><span id="sp-count">' + filtered.length + ' ' + plural(filtered.length, 'заклинание', 'заклинания', 'заклинаний') + '</span><button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" id="sp-reset">Сбросить фильтры</button></div>' +
      '<div class="cx-rows" id="sp-list">' + (filtered.length ? filtered.slice(0, 400).map(rowHtml).join('') : '<div class="cx-empty cx-paper"><h2>Ничего не найдено</h2><p>Попробуйте изменить фильтры или сбросить их.</p><button type="button" class="cx-btn cx-btn-primary" id="sp-reset2">Сбросить фильтры</button></div>') + '</div>' +
      (filtered.length > 400 ? '<p class="cx-hint" style="text-align:center;margin-top:14px">Показаны первые 400 из ' + filtered.length + ' — уточните фильтры.</p>' : '')
    );

    function apply() {
      var params = { q: $('#sp-q').value.trim(), level: $('#sp-level').value, school: $('#sp-school').value, class: $('#sp-class').value, comp: $('#sp-comps') ? '' : comp, hb: $('#sp-hb').value, sort: $('#sp-sort').value };
      location.hash = listUrl('spells', 'spells', { q: params.q, level: params.level, school: params.school, 'class': params.class, comp: comp, hb: params.hb, sort: params.sort });
    }
    $('#sp-q').addEventListener('input', debounce(function () { comp = ''; apply(); }, 220));
    ['sp-sort', 'sp-level', 'sp-school', 'sp-class', 'sp-hb'].forEach(function (id) { $('#' + id).addEventListener('change', apply); });
    $$('[data-comp]').forEach(function (b) { b.addEventListener('click', function () { comp = b.getAttribute('data-comp'); apply(); }); });
    var reset = function () { location.hash = '#/spells'; };
    $('#sp-reset').addEventListener('click', reset);
    if ($('#sp-reset2')) $('#sp-reset2').addEventListener('click', reset);
  }

  // --- Бестиарий ---
  function renderBestiary(q) {
    var term = qParam(q, 'q'), cr = qParam(q, 'cr'), type = qParam(q, 'type'), hb = qParam(q, 'hb'), sort = qParam(q, 'sort') || 'cr';
    var all = DATA.bestiary;
    var types = uniq(all.map(function (s) { return s.type; }).filter(Boolean)).sort(function (a, b) { return a.localeCompare(b, 'ru'); });
    var crBands = [['', 'Любой ОП'], ['0', '0'], ['0.125', '1/8'], ['0.25', '1/4'], ['0.5', '1/2'], ['1', '1'], ['2', '2'], ['3', '3'], ['5', '5'], ['8', '8'], ['12', '12'], ['17+', '17+']];
    var filtered = all.filter(function (s) {
      if (cr) {
        if (cr === '17+') { if (s.cr == null || s.cr < 17) return false; }
        else if (s.cr == null || Math.abs(s.cr - parseFloat(cr)) > 0.001) return false;
      }
      if (type && s.type !== type) return false;
      if (hb === 'official' && (s.homebrew || s.custom)) return false;
      if (hb === 'hb' && !s.homebrew) return false;
      if (hb === 'custom' && !s.custom) return false;
      if (term && !s._search.includes(term.toLowerCase())) return false;
      return true;
    });
    filtered = sortItems(filtered, sort === 'az' ? 'az' : sort === 'za' ? 'za' : sort === 'cr-desc' ? 'cr-desc' : 'cr');

    var crOpts = crBands.map(function (o) { return '<option value="' + o[0] + '"' + (cr === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    var typeOpts = '<option value="">Любой</option>' + types.map(function (t) { return '<option' + (type === t ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('');
    var hbOpts = [['', 'Все'], ['official', 'Только официальные'], ['hb', 'Только Homebrew'], ['custom', 'Только кастомные']].map(function (o) { return '<option value="' + o[0] + '"' + (hb === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    var sortOpts = [['cr', 'По ОП (возр.)'], ['cr-desc', 'По ОП (убыв.)'], ['az', 'По алфавиту'], ['za', 'Я–А']].map(function (o) { return '<option value="' + o[0] + '"' + (sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');

    render(
      '<div class="cx-crumbs"><a href="#/">Главная</a><span class="sep">/</span>Бестиарий</div>' +
      '<div class="cx-panel cx-paper">' +
        '<div class="cx-searchline"><input type="search" class="cx-input" id="be-q" placeholder="Название или тип существа…" value="' + esc(term) + '" aria-label="Поиск по бестиарию"><select class="cx-select" id="be-sort" aria-label="Сортировка" style="max-width:190px">' + sortOpts + '</select></div>' +
        '<div class="cx-filters">' +
          '<label class="cx-filter"><span>Показатель опасности</span><select class="cx-select" id="be-cr">' + crOpts + '</select></label>' +
          '<label class="cx-filter"><span>Тип</span><select class="cx-select" id="be-type">' + typeOpts + '</select></label>' +
          '<label class="cx-filter"><span>Источник</span><select class="cx-select" id="be-hb">' + hbOpts + '</select></label>' +
        '</div>' +
      '</div>' +
      '<div class="cx-results-meta"><span>' + filtered.length + ' ' + plural(filtered.length, 'существо', 'существа', 'существ') + '</span><button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" id="be-reset">Сбросить фильтры</button></div>' +
      '<div class="cx-rows">' + (filtered.length ? filtered.slice(0, 400).map(rowHtml).join('') : '<div class="cx-empty cx-paper"><h2>Ничего не найдено</h2><p>Попробуйте изменить фильтры или сбросить их.</p><button type="button" class="cx-btn cx-btn-primary" id="be-reset2">Сбросить фильтры</button></div>') + '</div>' +
      (filtered.length > 400 ? '<p class="cx-hint" style="text-align:center;margin-top:14px">Показаны первые 400 из ' + filtered.length + ' — уточните фильтры.</p>' : '')
    );
    function apply(keepCr) {
      location.hash = listUrl('bestiary', 'bestiary', { q: $('#be-q').value.trim(), cr: keepCr ? '' : $('#be-cr').value, type: $('#be-type').value, hb: $('#be-hb').value, sort: $('#be-sort').value });
    }
    $('#be-q').addEventListener('input', debounce(function () { apply(true); }, 220));
    ['be-sort', 'be-cr', 'be-type', 'be-hb'].forEach(function (id) { $('#' + id).addEventListener('change', function () { apply(false); }); });
    var reset = function () { location.hash = '#/bestiary'; };
    $('#be-reset').addEventListener('click', reset);
    if ($('#be-reset2')) $('#be-reset2').addEventListener('click', reset);
  }

  // --- Предметы ---
  function renderItems(q) {
    var term = qParam(q, 'q'), rar = qParam(q, 'rar'), hb = qParam(q, 'hb');
    var all = DATA.items;
    var filtered = all.filter(function (s) {
      if (rar && s.rarity !== rar) return false;
      if (hb === 'official' && (s.homebrew || s.custom)) return false;
      if (hb === 'hb' && !s.homebrew) return false;
      if (hb === 'custom' && !s.custom) return false;
      if (term && !s._search.includes(term.toLowerCase())) return false;
      return true;
    }).sort(function (a, b) { return a.title.localeCompare(b.title, 'ru'); });
    var rarities = ['обычный', 'необычный', 'редкий', 'очень редкий', 'легендарный', 'артефакт', 'вариативная'];
    var rarOpts = '<option value="">Любая</option>' + rarities.map(function (r) { return '<option' + (rar === r ? ' selected' : '') + '>' + cap(r) + '</option>'; }).map(function (o) { return o; }).join('');
    // значения опций должны совпадать с данными
    var rarOpts2 = '<option value="">Любая</option>' + rarities.map(function (r) { return '<option value="' + r + '"' + (rar === r ? ' selected' : '') + '>' + cap(r) + '</option>'; }).join('');
    var hbOpts = [['', 'Все'], ['official', 'Только официальные'], ['hb', 'Только Homebrew'], ['custom', 'Только кастомные']].map(function (o) { return '<option value="' + o[0] + '"' + (hb === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    render(
      '<div class="cx-crumbs"><a href="#/">Главная</a><span class="sep">/</span>Магические предметы</div>' +
      '<div class="cx-panel cx-paper">' +
        '<div class="cx-searchline"><input type="search" class="cx-input" id="it-q" placeholder="Название или описание предмета…" value="' + esc(term) + '" aria-label="Поиск предметов"></div>' +
        '<div class="cx-filters">' +
          '<label class="cx-filter"><span>Редкость</span><select class="cx-select" id="it-rar">' + rarOpts2 + '</select></label>' +
          '<label class="cx-filter"><span>Источник</span><select class="cx-select" id="it-hb">' + hbOpts + '</select></label>' +
        '</div>' +
      '</div>' +
      '<div class="cx-results-meta"><span>' + filtered.length + ' ' + plural(filtered.length, 'предмет', 'предмета', 'предметов') + '</span><button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" id="it-reset">Сбросить фильтры</button></div>' +
      '<div class="cx-rows">' + (filtered.length ? filtered.slice(0, 400).map(rowHtml).join('') : '<div class="cx-empty cx-paper"><h2>Ничего не найдено</h2><p>Попробуйте изменить фильтры или сбросить их.</p><button type="button" class="cx-btn cx-btn-primary" id="it-reset2">Сбросить фильтры</button></div>') + '</div>' +
      (filtered.length > 400 ? '<p class="cx-hint" style="text-align:center;margin-top:14px">Показаны первые 400 из ' + filtered.length + ' — уточните фильтры.</p>' : '')
    );
    function apply() { location.hash = listUrl('items', 'items', { q: $('#it-q').value.trim(), rar: $('#it-rar').value, hb: $('#it-hb').value }); }
    $('#it-q').addEventListener('input', debounce(apply, 220));
    $('#it-rar').addEventListener('change', apply);
    $('#it-hb').addEventListener('change', apply);
    var reset = function () { location.hash = '#/items'; };
    $('#it-reset').addEventListener('click', reset);
    if ($('#it-reset2')) $('#it-reset2').addEventListener('click', reset);
  }

  // --- Расы и классы (обложки) ---
  function renderCovers(kind, q) {
    var hb = qParam(q, 'hb');
    var all = DATA[kind];
    var filtered = all.filter(function (s) { if (hb === 'official' && (s.homebrew || s.custom)) return false; if (hb === 'hb' && !s.homebrew) return false; if (hb === 'custom' && !s.custom) return false; return true; }).sort(function (a, b) { return a.title.localeCompare(b.title, 'ru'); });
    var title = kind === 'classes' ? 'Классы' : 'Расы и происхождения';
    var hbOpts = [['', 'Все'], ['official', 'Официальные'], ['hb', 'Homebrew'], ['custom', 'Кастомные']].map(function (o) { return '<option value="' + o[0] + '"' + (hb === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    var tiles = filtered.map(function (it) {
      if (kind === 'classes' && it.subtitle) { it.subtitle = ''; }
      var art = it._art ? 'assets/dndsu/' + it._art : null;
      if (art) return tileHtml(it, art);
      var p = it.custom ? ['#4b3a73', '#1b1430'] : (kind === 'classes' ? classPalette(it.id) : ['#3a2a1a', '#1a120c']);
      return '<a class="cx-tile' + (it.custom ? ' is-custom' : '') + '" href="' + hrefOf(it) + '" style="background-image:linear-gradient(140deg,' + p[0] + ',' + p[1] + ')"><span class="cx-tile-tag' + (it.custom ? ' cx-tile-tag-custom' : '') + '">' + esc(it.custom ? 'Кастом' : (it.homebrew ? 'Homebrew' : (it.source || (kind === 'classes' ? 'Класс' : 'Раса')))) + '</span><span class="cx-tile-body"><h3>' + esc(stripBrackets(it.title)) + '</h3><p>' + esc((it.title.match(/\[(.*)\]/) || [])[1] || (it.custom ? (kind === 'classes' ? 'Кастомный класс' : 'Кастомная раса') : (kind === 'classes' ? 'Класс D&D 5e' : 'Раса D&D 5e'))) + '</p></span></a>';
    }).join('');
    render(
      '<div class="cx-crumbs"><a href="#/">Главная</a><span class="sep">/</span>' + title + '</div>' +
      '<div class="cx-panel cx-paper"><div class="cx-searchline"><label class="cx-filter" style="min-width:200px"><span>Источник</span><select class="cx-select" id="cv-hb">' + hbOpts + '</select></label><span class="cx-hint">' + filtered.length + ' ' + plural(filtered.length, kind === 'classes' ? 'класс' : 'раса', kind === 'classes' ? 'класса' : 'расы', kind === 'classes' ? 'классов' : 'рас') + '</span></div></div>' +
      '<div class="cx-tile-grid">' + tiles + '</div>'
    );
    $('#cv-hb').addEventListener('change', function () { location.hash = listUrl(kind, kind, { hb: $('#cv-hb').value }); });
  }

  // --- Статьи ---
  function renderArticles(q) {
    var sec = qParam(q, 'section'), term = qParam(q, 'q');
    var all = DATA.articles;
    var sections = uniq(all.map(function (a) { return a.section; }).filter(Boolean));
    var filtered = all.filter(function (a) {
      if (sec && a.section !== sec) return false;
      if (term && !a._search.includes(term.toLowerCase())) return false;
      return true;
    }).sort(function (a, b) { return a.title.localeCompare(b.title, 'ru'); });
    var chips = '<button type="button" class="cx-chip" data-sec="" aria-pressed="' + (sec === '' ? 'true' : 'false') + '">Все</button>' + sections.map(function (s) {
      return '<button type="button" class="cx-chip" data-sec="' + esc(s) + '" aria-pressed="' + (sec === s ? 'true' : 'false') + '">' + esc(s) + '</button>';
    }).join('');
    render(
      '<div class="cx-crumbs"><a href="#/">Главная</a><span class="sep">/</span>Статьи и гайды</div>' +
      '<div class="cx-panel cx-paper"><div class="cx-searchline"><input type="search" class="cx-input" id="ar-q" placeholder="Поиск по статьям…" value="' + esc(term) + '" aria-label="Поиск по статьям"></div><div class="cx-chips" style="margin-top:12px" role="group" aria-label="Разделы статей">' + chips + '</div></div>' +
      '<div class="cx-results-meta"><span>' + filtered.length + ' ' + plural(filtered.length, 'статья', 'статьи', 'статей') + '</span></div>' +
      '<div class="cx-spot">' + (filtered.length ? filtered.map(function (a) {
        return '<a class="cx-spot-card" href="' + hrefOf(a) + '"><span class="cx-pill ' + (a.homebrew ? 'cx-pill-hb' : 'cx-pill-teal') + '">' + esc(a.section || 'Статья') + '</span><h3>' + esc(stripBrackets(a.title)) + '</h3><p>' + esc(shortDesc(a)) + '</p><span class="cx-spot-meta">Читать →</span></a>';
      }).join('') : '<div class="cx-empty cx-paper"><h2>Ничего не найдено</h2><p>Попробуйте другой запрос или раздел.</p></div>') + '</div>'
    );
    $('#ar-q').addEventListener('input', debounce(function () { location.hash = listUrl('articles', 'articles', { q: $('#ar-q').value.trim(), section: sec }); }, 220));
    $$('[data-sec]').forEach(function (b) { b.addEventListener('click', function () { location.hash = listUrl('articles', 'articles', { q: $('#ar-q').value.trim(), section: b.getAttribute('data-sec') }); }); });
  }

  // --- Универсальный поиск по всему (страница all) ---
  function renderAll(q) {
    var term = qParam(q, 'q'), hb = qParam(q, 'hb');
    var kinds = ['spells', 'bestiary', 'items', 'races', 'classes', 'articles'];
    var results = [];
    kinds.forEach(function (k) {
      DATA[k].forEach(function (it) { if (matchText(it, term, ['_search']) && !(hb === 'official' && it.homebrew) && !(hb === 'hb' && !it.homebrew)) results.push(it); });
    });
    results.sort(function (a, b) { return a.title.localeCompare(b.title, 'ru'); });
    render(
      '<div class="cx-crumbs"><a href="#/">Главная</a><span class="sep">/</span>Поиск</div>' +
      '<div class="cx-panel cx-paper"><div class="cx-searchline"><input type="search" class="cx-input" id="all-q" placeholder="Что ищем во всём кодексе?" value="' + esc(term) + '" aria-label="Поиск по всему кодексу"></div></div>' +
      '<div class="cx-results-meta"><span>' + (term ? 'Найдено: ' + results.length : 'Введите запрос, чтобы искать по всем разделам сразу.') + '</span></div>' +
      '<div class="cx-rows">' + results.slice(0, 300).map(function (it) {
        return '<a class="cx-row" href="' + hrefOf(it) + '"><div class="cx-row-main"><div class="cx-row-title">' + esc(it.title) + '</div><div class="cx-row-sub">' + esc(KIND_LABEL[it.kind] + (it.subtitle ? ' · ' + it.subtitle : '')) + '</div></div><div class="cx-row-meta">' + pills(it) + '</div></a>';
      }).join('') + '</div>'
    );
    $('#all-q').addEventListener('input', debounce(function () { location.hash = listUrl('all', 'all', { q: $('#all-q').value.trim() }); }, 250));
  }

  // ---------- Детальная страница ----------
  function highlightLinks(html) {
    return html;
  }
  function renderDetail(kind, id) {
    var item = byId[id];
    if (!item) {
      render('<div class="cx-empty cx-paper"><h2>Запись не найдена</h2><p>Возможно, ссылка устарела. Вернитесь к разделу и выберите запись из списка.</p><a class="cx-btn cx-btn-primary" href="#/' + kind + '">К разделу</a></div>');
      return;
    }
    var crumb = '<a href="#/">Главная</a><span class="sep">/</span><a href="#/' + kind + '">' + KIND_LABEL[kind] + 'ы</a><span class="sep">/</span>' + esc(stripBrackets(item.title));
    // исправляем падеж для статей/заклинаний
    if (kind === 'spells') crumb = '<a href="#/">Главная</a><span class="sep">/</span><a href="#/spells">Заклинания</a><span class="sep">/</span>' + esc(stripBrackets(item.title));
    else if (kind === 'bestiary') crumb = '<a href="#/">Главная</a><span class="sep">/</span><a href="#/bestiary">Бестиарий</a><span class="sep">/</span>' + esc(stripBrackets(item.title));
    else if (kind === 'items') crumb = '<a href="#/">Главная</a><span class="sep">/</span><a href="#/items">Магические предметы</a><span class="sep">/</span>' + esc(stripBrackets(item.title));
    else if (kind === 'races') crumb = '<a href="#/">Главная</a><span class="sep">/</span><a href="#/races">Расы и происхождения</a><span class="sep">/</span>' + esc(stripBrackets(item.title));
    else if (kind === 'classes') crumb = '<a href="#/">Главная</a><span class="sep">/</span><a href="#/classes">Классы</a><span class="sep">/</span>' + esc(stripBrackets(item.title));
    else if (kind === 'articles') crumb = '<a href="#/">Главная</a><span class="sep">/</span><a href="#/articles">Статьи и гайды</a><span class="sep">/</span>' + esc(stripBrackets(item.title));

    var kicker = [];
    kicker.push('<span class="cx-pill">' + KIND_LABEL[kind] + '</span>');
    if (item.custom) kicker.push('<span class="cx-pill cx-pill-custom">Кастом</span>');
    if (item.homebrew) kicker.push('<span class="cx-pill">Homebrew</span>');
    if (item.source) kicker.push('<span class="cx-pill">' + esc(item.source) + '</span>');
    if (item.multiverse) kicker.push('<span class="cx-pill">Multiverse</span>');

    var subParts = [];
    if (item.kind === 'spells') { subParts.push(item.subtitle || ''); if (item.classes && item.classes.length) subParts.push('Классы: ' + item.classes.join(', ')); }
    else if (item.kind === 'bestiary') { subParts.push(item.subtitle || ''); if (item.xp) subParts.push('Опыт: ' + item.xp); }
    else if (item.kind === 'items') { subParts.push(item.subtitle || ''); }
    else if (item.kind === 'articles') { subParts.push(item.section || ''); }

    var params = (item.kind === 'spells' || item.kind === 'bestiary' || item.kind === 'items') ? (item._params || []) : [];
    params = params.filter(function (p) {
      var k = String(p[0] || '').toLowerCase();
      if (item.kind === 'bestiary' && /(бонус мастерства|местность обитания|навыки|чувства|языки|danger|опасность|хиты|класс доспеха|скорость)/.test(k)) return false;
      if (item.kind === 'spells' && /(уровень|школа)/.test(k)) return false;
      return true;
    }).slice(0, 8);
    var hts = '<div class="cx-params">' +
      paramCell('Класс Доспеха', item.ac) +
      paramCell('Хиты', item.hp) +
      (item.speed ? paramCell('Скорость', item.speed) : '') +
      (item.crLabel ? paramCell('Опасность', item.crLabel + (item.xp ? ' (' + item.xp + ')' : '')) : '') +
      '</div>';
    var extraHtml = (item.kind === 'bestiary' && (item.ac || item.hp)) ? hts : '';
    var paramsHtml = extraHtml || (params.length ? '<div class="cx-params">' + params.map(function (p) { return '<div class="cx-param"><span>' + esc(p[0]) + '</span><strong>' + esc(p[1]) + '</strong></div>'; }).join('') + '</div>' : '');

    var favOn = isFav(item.id);
    var bannerStyle = '';
    var hasArt = !!(item._art);
    if (hasArt) bannerStyle = ' style="background-image:url(\'assets/dndsu/' + item._art + '\')"';

    var related = buildRelated(item);
    var relatedHtml = related.length ? '<div class="cx-related"><h2>Смотрите также</h2><div class="cx-related-grid">' + related.map(function (r) {
      return '<a class="cx-related-item" href="' + hrefOf(r) + '">' + esc(stripBrackets(r.title)) + '<small>' + esc(r.kind === 'spells' ? r.subtitle : (r.source || KIND_LABEL[r.kind])) + '</small></a>';
    }).join('') + '</div></div>' : '';

    var srcUrl = item.url;
    var bodyHtml = item.html || '';
    if (kind === 'articles' && /\/articles\/[^/]+\/\d+-/.test(new URL(item.url).pathname) === false) bodyHtml = '';
    // Для страниц-гайдов (feats, backgrounds и т.п.) в html лежит список карточек — рендерим как есть
    render(
      '<div class="cx-crumbs">' + crumb + '</div>' +
      '<a class="cx-btn cx-btn-ghost cx-btn-sm cx-back" href="#/' + kind + '">← К списку</a>' +
      '<article class="cx-paper cx-detail">' +
        '<div class="cx-detail-banner' + (hasArt ? ' has-art' : '') + '"' + bannerStyle + '>' +
          '<div class="cx-detail-kicker">' + kicker.join('') + '</div>' +
          '<h1>' + esc(stripBrackets(item.title)) + '</h1>' +
          (subParts.filter(Boolean).length ? '<p class="cx-detail-sub">' + esc(subParts.filter(Boolean).join(' · ')) + '</p>' : '') +
          '<div class="cx-detail-tools">' +
            '<button type="button" class="cx-btn ' + (favOn ? 'cx-btn-danger' : 'cx-btn-ghost') + '" id="cx-fav" aria-pressed="' + (favOn ? 'true' : 'false') + '">' +             (favOn ? '★ В избранном' : '☆ В избранное') + '</button>' +
            (srcUrl ? '<a class="cx-btn cx-btn-ghost" href="' + esc(srcUrl) + '" target="_blank" rel="noopener noreferrer">Открыть на dnd.su ↗</a>' : '') +
          '</div>' +
        '</div>' +
        paramsHtml +
        '<div class="cx-detail-body">' + bodyHtml + '</div>' +
      '</article>' +
      relatedHtml
    );
    var favBtn = $('#cx-fav');
    if (favBtn) favBtn.addEventListener('click', function () {
      var on = toggleFav(item.id);
      favBtn.className = 'cx-btn ' + (on ? 'cx-btn-danger' : 'cx-btn-ghost');
      favBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      favBtn.textContent = on ? '★ В избранном' : '☆ В избранное';
    });
  }

  function paramCell(k, v) { return v ? '<div class="cx-param"><span>' + esc(k) + '</span><strong>' + esc(v) + '</strong></div>' : ''; }

  function buildRelated(item) {
    var out = [], seen = {};
    function add(x) { if (x && x !== item && !seen[x.id]) { seen[x.id] = 1; out.push(x); } }
    if (item.kind === 'spells') {
      var cls = item.classes || [];
      DATA.spells.filter(function (s) { return s !== item && s.level === item.level && s.school === item.school && !s.homebrew; }).slice(0, 4).forEach(add);
      if (cls.length) DATA.spells.filter(function (s) { return s !== item && !s.homebrew && (s.classes || []).some(function (c) { return cls.indexOf(c) !== -1; }) && s.level <= item.level + 1; }).slice(0, 4).forEach(add);
    } else if (item.kind === 'bestiary') {
      if (item.type) DATA.bestiary.filter(function (b) { return b !== item && b.type === item.type && !b.homebrew && Math.abs((b.cr == null ? 0 : b.cr) - (item.cr == null ? 0 : item.cr)) <= 2; }).slice(0, 8).forEach(add);
    } else if (item.kind === 'items') {
      if (item.rarity) DATA.items.filter(function (b) { return b !== item && b.rarity === item.rarity && !b.homebrew; }).slice(0, 8).forEach(add);
    } else if (item.kind === 'races' || item.kind === 'classes') {
      DATA[item.kind].filter(function (b) { return b !== item && b.homebrew === item.homebrew; }).slice(0, 8).forEach(add);
    } else if (item.kind === 'articles') {
      DATA.articles.filter(function (b) { return b !== item && b.section === item.section; }).slice(0, 8).forEach(add);
    }
    return out.slice(0, 8);
  }

  // ---------- Избранное ----------
  function renderSaved() {
    var items = faves.map(function (id) { return byId[id]; }).filter(Boolean);
    render(
      '<div class="cx-crumbs"><a href="#/">Главная</a><span class="sep">/</span>Избранное</div>' +
      sectionHead('Избранное', items.length ? 'Записи, которые вы отметили звездой. Они хранятся в этом браузере.' : '', null, null) +
      (items.length ? '<div class="cx-rows">' + items.map(function (it) { return '<div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center">' + rowHtml(it) + '<button type="button" class="cx-icon-s" data-unfav="' + esc(it.id) + '" aria-label="Убрать из избранного" title="Убрать из избранного"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>'; }).join('') + '</div>'
        : '<div class="cx-empty cx-paper"><h2>Пока пусто</h2><p>Откройте любую запись — заклинание, монстра, класс — и нажмите «В избранное». Список сохранится в браузере.</p><a class="cx-btn cx-btn-primary" href="#/spells">Перейти к заклинаниям</a></div>')
    );
    $$('[data-unfav]').forEach(function (b) { b.addEventListener('click', function () { toggleFav(b.getAttribute('data-unfav')); renderSaved(); }); });
  }

  // ---------- Инструменты ----------
  function renderTools() {
    render(
      '<div class="cx-crumbs"><a href="#/">Главная</a><span class="sep">/</span>Инструменты мастера</div>' +
      sectionHead('Инструменты мастера', 'Быстрые калькуляторы для игры: закуп характеристик, сложность боя, случайная добыча и кубики. Работают офлайн.', null, null) +
      '<div class="cx-tools">' +
        '<section class="cx-paper cx-tool" aria-labelledby="tool-pp">' +
          '<h2 id="tool-pp">Закуп характеристик</h2><p>Распределите 27 очков между характеристиками. Стоимость: 8 — 0 очков, 9 — 1, 10 — 2, 11 — 3, 12 — 4, 13 — 5, 14 — 7, 15 — 9.</p>' +
          '<div class="cx-score-grid" id="pp-grid"></div>' +
          '<div class="cx-tool-result" id="pp-result"></div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button type="button" class="cx-btn cx-btn-primary cx-btn-sm" id="pp-reset">Сбросить</button></div>' +
        '</section>' +
        '<section class="cx-paper cx-tool" aria-labelledby="tool-enc">' +
          '<h2 id="tool-enc">Сложность боя</h2><p>Для группы из четырёх персонажей уровня 1–20. Сравните сумму порогов опыта с опытом монстров из бестиария.</p>' +
          '<div class="cx-filters" style="margin-top:0"><label class="cx-filter"><span>Уровень группы</span><select class="cx-select" id="enc-level">' + Array.from({ length: 20 }, function (_, i) { return '<option value="' + (i + 1) + '">' + (i + 1) + '</option>'; }).join('') + '</select></label></div>' +
          '<table class="cx-table" id="enc-table"><thead><tr><th>Сложность</th><th class="num">Порог опыта</th></tr></thead><tbody></tbody></table>' +
          '<p class="cx-hint" style="margin:10px 0 0">Ориентир по DMG 5e: лёгкая = 1/8, средняя = 1/4, сложная = 1/2, смертельная = 1/2 от суммарного порога «смертельной» на группу.</p>' +
        '</section>' +
        '<section class="cx-paper cx-tool" aria-labelledby="tool-loot">' +
          '<h2 id="tool-loot">Генератор добычи</h2><p>Случайная стопка монет и предметов из бестиария от похода к походу.</p>' +
          '<div class="cx-filters" style="margin-top:0"><label class="cx-filter"><span>Уровень добычи</span><select class="cx-select" id="loot-tier"><option value="1">1–4 (небольшие сокровища)</option><option value="2">5–10 (сундук)</option><option value="3">11–16 (хранилище)</option><option value="4">17–20 (сокровищница)</option></select></label></div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0"><button type="button" class="cx-btn cx-btn-primary cx-btn-sm" id="loot-roll">Бросить добычу</button></div>' +
          '<div class="cx-tool-result" id="loot-result"></div>' +
        '</section>' +
        '<section class="cx-paper cx-tool" aria-labelledby="tool-dice">' +
          '<h2 id="tool-dice">Кубики</h2><p>Нажмите на кость — получите результат и сумму.</p>' +
          '<div class="cx-dice-row" role="group" aria-label="Тип кости">' + [4, 6, 8, 10, 12, 20, 100].map(function (d, i) { return '<button type="button" class="cx-die" data-die="' + d + '" aria-pressed="' + (d === 20 ? 'true' : 'false') + '">d' + d + '</button>'; }).join('') + '</div>' +
          '<div class="cx-filters" style="margin-top:12px"><label class="cx-filter"><span>Количество</span><input type="number" class="cx-input" id="dice-count" min="1" max="10" value="1"></label><label class="cx-filter"><span>Модификатор</span><input type="number" class="cx-input" id="dice-mod" min="-20" max="20" value="0"></label></div>' +
          '<div class="cx-dice-result" id="dice-result" aria-live="polite">—</div><div class="cx-dice-detail" id="dice-detail">Выберите кость и нажмите «Бросить»</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button type="button" class="cx-btn cx-btn-primary cx-btn-sm" id="dice-roll">Бросить</button></div>' +
        '</section>' +
        '<section class="cx-paper cx-tool" aria-labelledby="tool-ref">' +
          '<h2 id="tool-ref">Основные формулы</h2><p>Шпаргалка на первый взгляд.</p>' +
          '<ul class="cx-related-grid" style="grid-template-columns:1fr;list-style:none;padding:0;margin:0">' +
            '<li class="cx-related-item">Модификатор: (характеристика − 10) / 2, округление вниз<small>Например, 16 → +3, 8 → −1</small></li>' +
            '<li class="cx-related-item">Бонус мастерства: 2 + ⌊(уровень − 1) / 4⌋<small>1–4: +2, 5–8: +3, 9–12: +4, 13–16: +5, 17–20: +6</small></li>' +
            '<li class="cx-related-item">Класс доспеха: 10 + модификатор Ловкости + бонус брони<small>Щит даёт +2 к КД</small></li>' +
            '<li class="cx-related-item">Сложность спасброска: 8 + бонус мастерства + модификатор<small>Бросок цели должен быть не меньше этой СЛ</small></li>' +
            '<li class="cx-related-item">Инициатива: бросьте к20 и добавьте модификатор Ловкости<small>Порядок ходов в бою</small></li>' +
          '</ul>' +
        '</section>' +
      '</div>'
    );

    // Закуп характеристик
    var PP = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
    var AB = [['str', 'Сил'], ['dex', 'Лов'], ['con', 'Тел'], ['int', 'Инт'], ['wis', 'Мудр'], ['cha', 'Хар']];
    var ppVals = { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 };
    var savedPP = null;
    try { savedPP = JSON.parse(localStorage.getItem('codex_pp_v1') || 'null'); } catch (e) {}
    if (savedPP && typeof savedPP === 'object') AB.forEach(function (a) { if (PP[savedPP[a[0]]] !== undefined) ppVals[a[0]] = savedPP[a[0]]; });
    function ppRender() {
      var grid = $('#pp-grid');
      grid.innerHTML = AB.map(function (a) {
        var v = ppVals[a[0]];
        return '<label class="cx-score"><span>' + a[1] + '</span><input type="number" class="cx-input" min="8" max="15" step="1" value="' + v + '" data-pp="' + a[0] + '" aria-label="' + a[1] + '"></label>';
      }).join('');
      var spent = 0, valid = true;
      AB.forEach(function (a) { var c = PP[ppVals[a[0]]]; if (c === undefined) { valid = false; } else spent += c; });
      var left = 27 - spent;
      var res = $('#pp-result');
      res.innerHTML = '<strong>' + (left < 0 ? 'Перерасход: ' + (-left) : 'Осталось: ' + left) + '</strong> из 27 очков' + (left < 0 ? ' — уменьшите значения.' : left === 0 ? ' — все очки распределены.' : '.') + (!valid ? ' Допустимые значения: 8–13 (или 9–15 со стоимостью 14 и 15).' : '');
      $$('[data-pp]').forEach(function (inp) {
        inp.addEventListener('change', function () {
          var v = parseInt(inp.value, 10);
          if (!isFinite(v)) v = 8;
          if (v < 8) v = 8;
          if (v > 15) v = 15;
          if (!PP[v]) { v = v <= 13 ? 13 : (v === 14 ? 13 : 15); }
          if (!PP[v]) v = 13;
          ppVals[inp.getAttribute('data-pp')] = v;
          try { localStorage.setItem('codex_pp_v1', JSON.stringify(ppVals)); } catch (e) {}
          ppRender();
        });
      });
    }
    ppRender();
    $('#pp-reset').addEventListener('click', function () { AB.forEach(function (a) { ppVals[a[0]] = 8; }); try { localStorage.setItem('codex_pp_v1', JSON.stringify(ppVals)); } catch (e) {} ppRender(); });

    // Сложность боя
    var ENC = { 1: [25, 50, 75, 100], 2: [50, 100, 150, 200], 3: [75, 150, 225, 400], 4: [125, 250, 375, 500], 5: [250, 500, 750, 1100], 6: [300, 600, 900, 1400], 7: [350, 750, 1100, 1700], 8: [450, 900, 1400, 2100], 9: [550, 1100, 1600, 2400], 10: [600, 1200, 1900, 2800], 11: [800, 1600, 2400, 3600], 12: [1000, 2000, 3000, 4500], 13: [1100, 2200, 3400, 5100], 14: [1250, 2500, 3800, 5700], 15: [1400, 2800, 4300, 6400], 16: [1600, 3200, 4800, 7200], 17: [2000, 3900, 5900, 8800], 18: [2100, 4200, 6300, 9500], 19: [2200, 4900, 7300, 10900], 20: [2500, 5700, 8500, 12700] };
    function encRender() {
      var lvl = parseInt($('#enc-level').value, 10) || 1;
      var t = ENC[lvl];
      var names = ['Лёгкая', 'Средняя', 'Сложная', 'Смертельная'];
      $('#enc-table tbody').innerHTML = t.map(function (v, i) { return '<tr><td>' + names[i] + '</td><td class="num">' + num(v) + ' опыта</td></tr>'; }).join('');
    }
    encRender();
    $('#enc-level').addEventListener('change', encRender);

    // Генератор добычи
    var gp = function (n) { return rand(n); };
    function lootRender() {
      var tier = parseInt($('#loot-tier').value, 10) || 1;
      var cp = gp(20) * tier * 10 + gp(10), sp = gp(12) * tier * 8 + gp(6), gpCount = gp(8) * tier * 3 + gp(4), pp = tier >= 3 ? gp(4) * (tier - 2) : 0;
      var coins = [];
      if (pp) coins.push(pp + ' пм');
      coins.push(num(gpCount) + ' зм', num(sp) + ' см', num(cp) + ' мм');
      var picks = [];
      var pool = DATA.items.filter(function (i) { return !i.homebrew && i.rarity; });
      var count = Math.min(4, tier);
      var seen = {};
      for (var i = 0; i < count; i++) {
        var found = null;
        for (var tries = 0; tries < 40; tries++) { var it = pool[Math.floor(Math.random() * pool.length)]; if (it && !seen[it.id]) { seen[it.id] = 1; found = it; break; } }
        if (found) picks.push(found);
      }
      $('#loot-result').innerHTML = '<strong>Монеты:</strong> ' + coins.join(', ') +
        (picks.length ? '<ul class="cx-loot-list" style="margin-top:10px">' + picks.map(function (p) { return '<li><a href="' + hrefOf(p) + '" style="color:var(--ink);font-weight:600;text-decoration:none">' + esc(stripBrackets(p.title)) + '</a><span class="cx-pill">' + esc(cap(p.rarity || 'предмет')) + '</span></li>'; }).join('') + '</ul>' : '');
    }
    lootRender();
    $('#loot-roll').addEventListener('click', lootRender);
    $('#loot-tier').addEventListener('change', lootRender);

    // Кубики
    var die = 20;
    $$('.cx-die').forEach(function (b) { b.addEventListener('click', function () { $$('.cx-die').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); }); b.setAttribute('aria-pressed', 'true'); die = parseInt(b.getAttribute('data-die'), 10); }); });
    $('#dice-roll').addEventListener('click', function () {
      var count = Math.max(1, Math.min(10, parseInt($('#dice-count').value, 10) || 1));
      var mod = Math.max(-20, Math.min(20, parseInt($('#dice-mod').value, 10) || 0));
      var rolls = [];
      for (var i = 0; i < count; i++) rolls.push(1 + Math.floor(Math.random() * die));
      var sum = rolls.reduce(function (a, b) { return a + b; }, 0) + mod;
      $('#dice-result').textContent = String(sum);
      $('#dice-detail').textContent = rolls.join(' + ') + (mod ? ' ' + (mod > 0 ? '+' : '') + mod : '') + ' (d' + die + ', x' + count + ')';
    });
  }

  function rand(n) { return 1 + Math.floor(Math.random() * n); }
  function uniq(arr) { var seen = {}, out = []; arr.forEach(function (x) { if (!seen[x]) { seen[x] = 1; out.push(x); } }); return out; }
  function debounce(fn, ms) { var t = null; return function () { clearTimeout(t); t = setTimeout(fn, ms); }; }

  // ---------- Поиск (модалка) ----------
  var searchIndex = [];
  function buildSearchIndex() {
    searchIndex = [];
    ['spells', 'bestiary', 'items', 'races', 'classes', 'articles'].forEach(function (k) {
      DATA[k].forEach(function (it) { searchIndex.push({ it: it, title: (stripBrackets(it.title)).toLowerCase(), body: ((it.desc || '') + ' ' + (it.title || '')).toLowerCase() }); });
    });
  }
  var searchSel = 0, searchList = [];
  function openSearch() {
    var modal = $('#cx-search');
    modal.hidden = false;
    var inp = $('#cx-search-input');
    inp.value = ''; inp.focus();
    runSearch('');
    document.addEventListener('keydown', searchKeys);
  }
  function closeSearch() {
    var modal = $('#cx-search');
    if (modal.hidden) return;
    modal.hidden = true;
    document.removeEventListener('keydown', searchKeys);
  }
  function runSearch(term) {
    term = (term || '').trim().toLowerCase();
    var res = [];
    if (term) {
      searchIndex.forEach(function (e) {
        var score = 0;
        if (e.title === term) score = 100;
        else if (e.title.indexOf(term) === 0) score = 80;
        else if (e.title.indexOf(term) !== -1) score = 60;
        else if (e.body.indexOf(term) !== -1) score = 20;
        if (score > 0) {
          if (!e.it.homebrew) score += 2;
          res.push({ it: e.it, score: score });
        }
      });
      res.sort(function (a, b) { return b.score - a.score || a.it.title.localeCompare(b.it.title, 'ru'); });
    }
    searchList = res.slice(0, 40);
    searchSel = 0;
    renderSearch();
  }
  function renderSearch() {
    var box = $('#cx-search-results');
    if (!searchList.length) {
      box.innerHTML = '<div class="cx-empty" style="padding:26px 12px">' + ($('#cx-search-input').value.trim() ? '<p style="margin:0">Ничего не найдено. Попробуйте другое слово.</p>' : '<p style="margin:0">Введите название заклинания, монстра, предмета или слово из описания.</p>') + '</div>';
      return;
    }
    box.innerHTML = searchList.map(function (r, i) {
      var it = r.it;
      return '<a class="cx-sr' + (i === searchSel ? ' is-sel' : '') + '" href="' + hrefOf(it) + '" data-idx="' + i + '" role="option"><span class="cx-sr-icon">' + (KIND_ICON[it.kind] || '') + '</span><span><span class="cx-sr-title">' + esc(it.title) + '</span><span class="cx-sr-sub" style="display:block">' + esc(KIND_LABEL[it.kind] + (it.subtitle ? ' · ' + it.subtitle : '') + (it.source ? ' · ' + it.source : '')) + '</span></span><span class="cx-pill">' + esc(it.custom ? 'Кастом' : (it.homebrew ? 'HB' : '')) + '</span></a>';
    }).join('');
    $$('.cx-sr', box).forEach(function (a) {
      a.addEventListener('click', function () { closeSearch(); });
      a.addEventListener('mousemove', function () { if (searchSel !== +a.getAttribute('data-idx')) { searchSel = +a.getAttribute('data-idx'); $$('.cx-sr', box).forEach(function (x, i) { x.classList.toggle('is-sel', i === searchSel); }); } });
    });
  }
  function searchKeys(e) {
    if (e.key === 'Escape') { e.preventDefault(); closeSearch(); return; }
    var box = $('#cx-search-results');
    var items = $$('.cx-sr', box);
    if (e.key === 'ArrowDown') { e.preventDefault(); searchSel = Math.min(items.length - 1, searchSel + 1); syncSel(items); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); searchSel = Math.max(0, searchSel - 1); syncSel(items); }
    else if (e.key === 'Enter') { if (items[searchSel]) { e.preventDefault(); var href = items[searchSel].getAttribute('href'); closeSearch(); location.hash = href; } }
  }
  function syncSel(items) {
    items.forEach(function (x, i) { x.classList.toggle('is-sel', i === searchSel); });
    if (items[searchSel]) items[searchSel].scrollIntoView({ block: 'nearest' });
  }

  // ---------- Drawer ----------
  function openDrawer() {
    $('#cx-drawer').classList.add('is-open');
    $('#cx-drawer').setAttribute('aria-hidden', 'false');
    $('#cx-scrim').hidden = false;
    $('#cx-burger').setAttribute('aria-expanded', 'true');
    var first = $('#cx-drawer a'); if (first) first.focus();
  }
  function closeDrawer() {
    var d = $('#cx-drawer');
    if (!d.classList.contains('is-open')) return;
    d.classList.remove('is-open');
    d.setAttribute('aria-hidden', 'true');
    $('#cx-scrim').hidden = true;
    $('#cx-burger').setAttribute('aria-expanded', 'false');
  }

  // ---------- Мои записи (кастомизация контента) ----------
  var API = window.CX_API || null;
  var LOCAL_CONTENT_KEY = 'codex_local_content_v1';
  var customItemsCache = [];

  function loadLocalContent() {
    try { var a = JSON.parse(localStorage.getItem(LOCAL_CONTENT_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function saveLocalContent(list) {
    try { localStorage.setItem(LOCAL_CONTENT_KEY, JSON.stringify(list)); } catch (e) {}
  }
  function customTypeLabel(t) {
    return { race: 'Раса', class: 'Класс', item: 'Предмет', spell: 'Заклинание', monster: 'Существо' }[t] || 'Запись';
  }
  function customTypePill(t) { return { race: 'cx-pill-teal', class: 'cx-pill-gold', item: 'cx-pill', spell: 'cx-pill-red', monster: 'cx-pill-red' }[t] || 'cx-pill'; }
  function currentUser() { return API ? API.user() : null; }
  function canManageCustom(item, user) {
    if (item._local) return true;
    if (!user) return false;
    if (user.role === 'admin') return true;
    return item.authorId === user.id;
  }
  async function loadCustoms() {
    var local = loadLocalContent();
    var remote = [];
    if (API && API.token() && API.token() !== 'guest') {
      try { var data = await API.get('/api/content'); remote = (data && data.items) || []; } catch (e) {}
    }
    return remote.map(function (i) { return Object.assign({}, i, { _remote: true }); })
      .concat(local.map(function (i) { return Object.assign({}, i, { _local: true }); }));
  }

  // Пользовательские кастомные записи превращаются в полноценные записи кодекса с пометкой «Кастом».
  var KIND_BY_CUSTOM_TYPE = { race: 'races', class: 'classes', item: 'items', spell: 'spells', monster: 'bestiary' };
  function crToLabel(n) { if (n == null || isNaN(n)) return '1'; if (n === 0.125) return '1/8'; if (n === 0.25) return '1/4'; if (n === 0.5) return '1/2'; return String(Math.round(n * 100) / 100); }
  function convertCustomRecord(rec) {
    var kind = KIND_BY_CUSTOM_TYPE[rec && rec.type];
    if (!kind) return null;
    var d = (rec && rec.data) || {};
    var rid = String(rec.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!rid) return null;
    var title = String(rec.title || '').trim() || 'Без названия';
    var item = { id: '/' + kind + '/custom-' + rid + '/', kind: kind, custom: true, _userCustom: true, title: title, source: rec.authorName || '', subtitle: rec.subtitle || '', desc: rec.description || '', html: '' };
    var rows = [];
    var body = '';
    if (kind === 'spells') {
      var level = Math.max(0, Math.min(9, parseInt(d.level, 10) || 0));
      var school = d.school ? customLabel('school', d.school).toLowerCase() : '';
      item.level = level; item.school = school; item.classes = []; item.concentration = false; item.ritual = false;
      item.comp = d.components ? String(d.components) : 'В, С';
      if (!item.subtitle) item.subtitle = (level === 0 ? 'Заговор' : level + ' уровень') + (school ? ', ' + school : '');
      rows.push('<li class="size-type-alignment">' + esc(item.subtitle) + '</li>');
      if (d.castTime) rows.push('<li><strong>Время накладывания:</strong> ' + esc(d.castTime) + '</li>');
      if (d.range) rows.push('<li><strong>Дистанция:</strong> ' + esc(d.range) + '</li>');
      rows.push('<li><strong>Компоненты:</strong> ' + esc(item.comp) + '</li>');
      if (d.duration) rows.push('<li><strong>Длительность:</strong> ' + esc(d.duration) + '</li>');
    } else if (kind === 'items') {
      var rarity = d.rarity ? customLabel('rarity', d.rarity).toLowerCase() : '';
      var cat = d.category ? customLabel('category', d.category) : '';
      item.rarity = rarity; item.itemType = cat;
      var subLine = [cat, rarity].filter(Boolean).join(', ');
      if (!item.subtitle) item.subtitle = subLine;
      rows.push('<li class="size-type-alignment">' + esc(subLine || 'Магический предмет') + '</li>');
      if (d.size) rows.push('<li><strong>Размер:</strong> ' + esc(customLabel('size', d.size)) + '</li>');
      if (d.effect) rows.push('<li><strong>Свойства:</strong> ' + esc(d.effect) + '</li>');
    } else if (kind === 'bestiary') {
      var cr = (d.cr == null || d.cr === '') ? 1 : Number(d.cr);
      item.cr = isFinite(cr) ? cr : 1; item.crLabel = crToLabel(item.cr);
      item.type = String(d.category || 'Существо').trim() || 'Существо';
      item.size = d.size ? customLabel('size', d.size).toLowerCase() : '';
      if (!item.subtitle) item.subtitle = [d.size ? customLabel('size', d.size) : '', item.type].filter(Boolean).join(' ');
      if (d.ac != null && d.ac !== '') item.ac = String(d.ac);
      if (d.hp != null && d.hp !== '') item.hp = String(d.hp);
      rows.push('<li class="size-type-alignment">' + esc(item.subtitle) + '</li>');
      if (d.ac != null && d.ac !== '') rows.push('<li><strong>Класс Доспеха</strong> ' + esc(d.ac) + '</li>');
      if (d.hp != null && d.hp !== '') rows.push('<li><strong>Хиты</strong> ' + esc(d.hp) + '</li>');
      if (d.effect) body = '<p>' + esc(d.effect) + '</p>';
    } else if (kind === 'races') {
      if (!item.subtitle) item.subtitle = 'Кастомная раса';
      var abKeys = ['str', 'dex', 'con', 'int', 'wis', 'cha'].filter(function (k) { return d[k] != null && d[k] !== ''; });
      if (abKeys.length) rows.push('<li><strong>Характеристики:</strong> ' + abKeys.map(function (k) { return k.toUpperCase() + ' ' + esc(d[k]); }).join(', ') + '</li>');
      if (d.speed != null && d.speed !== '') rows.push('<li><strong>Скорость:</strong> ' + esc(d.speed) + ' футов</li>');
      if (d.size) rows.push('<li><strong>Размер:</strong> ' + esc(customLabel('size', d.size)) + '</li>');
      if (d.traits) rows.push('<li><strong>Черты расы:</strong> ' + esc(d.traits) + '</li>');
    } else if (kind === 'classes') {
      if (!item.subtitle) item.subtitle = 'Кастомный класс';
      if (d.hp != null && d.hp !== '') rows.push('<li><strong>Кость хитов:</strong> к' + esc(d.hp) + '</li>');
      if (d.effect) rows.push('<li><strong>Ключевые черты:</strong> ' + esc(d.effect) + '</li>');
      if (d.traits) rows.push('<li><strong>Особенности:</strong> ' + esc(d.traits) + '</li>');
    }
    item.html = '<div class="new-article">' + (rows.length ? '<ul class="params card__article-body">' + rows.join('') + '</ul>' : '') + (item.desc ? '<p>' + esc(item.desc) + '</p>' : '') + body + '</div>';
    return item;
  }
  function refreshUserCustomInData(records) {
    if (!DATA) return 0;
    ['spells', 'items', 'bestiary', 'races', 'classes'].forEach(function (k) {
      DATA[k] = DATA[k].filter(function (it) { return !it._userCustom; });
    });
    var added = 0;
    (records || []).forEach(function (rec) {
      var conv = convertCustomRecord(rec);
      if (conv && DATA[conv.kind]) { DATA[conv.kind].push(conv); added++; }
    });
    indexData(DATA);
    buildSearchIndex();
    return added;
  }
  function reloadUserCustomIntoData() {
    return loadCustoms().then(function (items) { refreshUserCustomInData(items); }).catch(function () {});
  }
  function packCardsHtml() {
    if (!CUSTOM_PACK.length) return '';
    var kindToType = { spells: 'spell', items: 'item', bestiary: 'monster', races: 'race', classes: 'class' };
    var cards = CUSTOM_PACK.map(function (it) {
      var showSub = it.kind !== 'races' && it.kind !== 'classes' && it.subtitle;
      return '<article class="cx-paper cx-custom-card">' +
        '<div class="cx-custom-card-head"><h3>' + esc(stripBrackets(it.title)) + '</h3><span class="cx-pill cx-pill-custom">Кастом</span></div>' +
        (showSub ? '<div class="cx-custom-summary">' + esc(it.subtitle) + '</div>' : '') +
        (it.desc ? '<p class="cx-custom-desc">' + esc(shortDesc(it)) + '</p>' : '') +
        '<div class="cx-custom-card-foot"><span class="cx-hint">' + esc(customTypeLabel(kindToType[it.kind] || '')) + '</span><a class="cx-mini-btn" href="' + hrefOf(it) + '" style="text-decoration:none">Открыть</a></div>' +
        '</article>';
    }).join('');
    return '<div class="cx-section-head" style="margin:28px 0 12px"><div><h2>Кастомный набор сайта</h2><p>Готовые кастомные записи от «Кодекса Искателя» — открываются в разделах и в поиске.</p></div></div><div class="cx-custom-grid">' + cards + '</div>';
  }

  var CUSTOM_LABELS = {
    size: { tiny: 'Крошечный', small: 'Маленький', medium: 'Средний', large: 'Большой', huge: 'Огромный', gargantuan: 'Громадный' },
    rarity: { common: 'Обычный', uncommon: 'Необычный', rare: 'Редкий', 'very rare': 'Очень редкий', legendary: 'Легендарный', artifact: 'Артефакт' },
    category: { armory: 'Оружие', armor: 'Броня', magic: 'Магический предмет', potion: 'Зелье', scroll: 'Свиток', misc: 'Прочее', wondrous: 'Чудесный предмет', ring: 'Кольцо', staff: 'Посох', rod: 'Жезл', wand: 'Волшебная палочка', tool: 'Инструмент' },
    school: { abjuration: 'Ограждение', conjuration: 'Вызов', divination: 'Прорицание', enchantment: 'Очарование', evocation: 'Воплощение', illusion: 'Иллюзия', necromancy: 'Некромантия', transmutation: 'Превращение' }
  };
  function customLabel(group, v) { return (CUSTOM_LABELS[group] && CUSTOM_LABELS[group][v]) || cap(v); }
  function customSelectOpts(group) { var m = CUSTOM_LABELS[group] || {}; return Object.keys(m).map(function (k) { return [k, m[k]]; }); }

  var CUSTOM_FIELDS = {
    race: [
      { k: 'str', l: 'Сила', type: 'number', min: 3, max: 30, default: 10 },
      { k: 'dex', l: 'Ловкость', type: 'number', min: 3, max: 30, default: 10 },
      { k: 'con', l: 'Телосложение', type: 'number', min: 3, max: 30, default: 10 },
      { k: 'int', l: 'Интеллект', type: 'number', min: 3, max: 30, default: 10 },
      { k: 'wis', l: 'Мудрость', type: 'number', min: 3, max: 30, default: 10 },
      { k: 'cha', l: 'Харизма', type: 'number', min: 3, max: 30, default: 10 },
      { k: 'speed', l: 'Скорость', type: 'number', min: 0, max: 60, default: 30 },
      { k: 'size', l: 'Размер', type: 'select', options: customSelectOpts('size') },
      { k: 'traits', l: 'Черты расы', type: 'textarea', ph: 'Особые черты, бонусы, иммунитеты…' }
    ],
    class: [
      { k: 'hp', l: 'Кость хитов (d)', type: 'number', min: 4, max: 24, default: 8 },
      { k: 'effect', l: 'Ключевые черты', type: 'textarea', ph: 'Например: бонусный класс, способность, бонус к характеристике…' },
      { k: 'traits', l: 'Описание класса', type: 'textarea', ph: 'Особенности и игрушки класса…' }
    ],
    item: [
      { k: 'rarity', l: 'Редкость', type: 'select', options: customSelectOpts('rarity') },
      { k: 'category', l: 'Тип', type: 'select', options: customSelectOpts('category') },
      { k: 'size', l: 'Размер', type: 'select', options: customSelectOpts('size') },
      { k: 'effect', l: 'Свойства', type: 'textarea', ph: 'Механика предмета…' }
    ],
    spell: [
      { k: 'level', l: 'Уровень', type: 'number', min: 0, max: 9, default: 1 },
      { k: 'school', l: 'Школа', type: 'select', options: customSelectOpts('school') },
      { k: 'castTime', l: 'Время на каст', type: 'text', ph: '1 действие' },
      { k: 'range', l: 'Дистанция', type: 'text', ph: '45 футов' },
      { k: 'duration', l: 'Длительность', type: 'text', ph: '1 раунд' }
    ],
    monster: [
      { k: 'cr', l: 'Опасность (CR)', type: 'number', min: 0, max: 100, step: '0.25', default: 1 },
      { k: 'size', l: 'Размер', type: 'select', options: customSelectOpts('size') },
      { k: 'category', l: 'Тип', type: 'text', ph: 'Дракон, гуманоид…' },
      { k: 'hp', l: 'HP', type: 'number', min: 1, max: 999, default: 10 },
      { k: 'ac', l: 'AC', type: 'number', min: 1, max: 40, default: 10 },
      { k: 'effect', l: 'Действия и черты', type: 'textarea', ph: 'Скорость, атаки, слабости…' }
    ]
  };

  function customFieldHtml(f, value) {
    var val = value == null ? (f.default != null ? f.default : '') : String(value);
    if (f.type === 'textarea') return '<label class="cx-field cx-custom-wide"><span>' + esc(f.l) + '</span><textarea name="' + esc(f.k) + '" rows="3" maxlength="800" placeholder="' + esc(f.ph || '') + '">' + esc(val) + '</textarea></label>';
    if (f.type === 'select') return '<label class="cx-field"><span>' + esc(f.l) + '</span><select name="' + esc(f.k) + '">' + (f.options || []).map(function (o) { return '<option value="' + esc(o[0]) + '"' + (val === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></label>';
    var extra = f.type === 'number' ? ' min="' + (f.min == null ? '' : f.min) + '"' + (f.max == null ? '' : ' max="' + f.max + '"') + (f.step ? ' step="' + f.step + '"' : '') + ' inputmode="numeric"' : '';
    return '<label class="cx-field"><span>' + esc(f.l) + '</span><input type="' + f.type + '" name="' + esc(f.k) + '" value="' + esc(val) + '"' + extra + '></label>';
  }
  function renderTypeFieldsInto(type, data) {
    var host = $('#cx-custom-type-fields');
    if (!host) return;
    var fields = CUSTOM_FIELDS[type] || [];
    host.innerHTML = '<div class="cx-custom-form-grid">' + fields.map(function (f) { return customFieldHtml(f, data && data[f.k] != null ? data[f.k] : null); }).join('') + '</div>';
  }
  function openCreateModal(existing) {
    var form = $('#cx-custom-form'), wrap = $('#cx-custom-modal');
    if (!form || !wrap) return;
    var isEdit = !!(existing && existing.id);
    var type = existing ? existing.type : 'race';
    $('#cx-custom-modal-title').textContent = isEdit ? 'Редактировать запись' : 'Создать запись';
    $('#cx-custom-id').value = isEdit ? existing.id : '';
    $('#cx-custom-type').value = type;
    $('#cx-custom-title').value = existing ? (existing.title || '') : '';
    $('#cx-custom-subtitle').value = existing ? (existing.subtitle || '') : '';
    $('#cx-custom-desc').value = existing ? (existing.description || '') : '';
    renderTypeFieldsInto(type, existing ? (existing.data || {}) : {});
    $('#cx-custom-status').textContent = '';
    wrap.hidden = false;
    $('#cx-custom-title').focus();
  }
  function closeCreateModal() {
    var w = $('#cx-custom-modal');
    if (w) w.hidden = true;
  }
  function customSummary(it) {
    var d = it.data || {};
    var bits = [];
    if (it.subtitle) bits.push(esc(it.subtitle));
    if (it.type === 'race') {
      if (d.speed != null) bits.push('Скор. ' + esc(d.speed));
      if (d.size) bits.push('Размер: ' + esc(customLabel('size', d.size).toLowerCase()));
      bits.push('STR ' + (d.str != null ? esc(d.str) : '—') + ' · DEX ' + (d.dex != null ? esc(d.dex) : '—') + ' · CON ' + (d.con != null ? esc(d.con) : '—') + ' · INT ' + (d.int != null ? esc(d.int) : '—') + ' · WIS ' + (d.wis != null ? esc(d.wis) : '—') + ' · CHA ' + (d.cha != null ? esc(d.cha) : '—'));
    } else if (it.type === 'class') {
      if (d.hp != null) bits.push('Кость d' + esc(d.hp));
      if (d.effect) bits.push(esc(String(d.effect).slice(0, 180)));
    } else if (it.type === 'item') {
      if (d.rarity) bits.push(esc(customLabel('rarity', d.rarity)));
      if (d.category) bits.push(esc(customLabel('category', d.category)));
      if (d.effect) bits.push(esc(String(d.effect).slice(0, 180)));
    } else if (it.type === 'spell') {
      bits.push(d.level == null ? '—' : (d.level === 0 ? 'Заговор' : d.level + ' ур.'));
      if (d.school) bits.push(esc(customLabel('school', d.school)));
      if (d.range) bits.push(esc(d.range));
      if (d.duration) bits.push(esc(d.duration));
    } else if (it.type === 'monster') {
      if (d.cr != null) bits.push('ОП ' + esc(d.cr));
      if (d.hp != null) bits.push('HP ' + esc(d.hp));
      if (d.ac != null) bits.push('AC ' + esc(d.ac));
      if (d.category) bits.push(esc(d.category));
    }
    return bits.join(' · ');
  }
  function customCardHtml(it, user) {
    var can = canManageCustom(it, user);
    var metaBits = [];
    if (it.authorName) metaBits.push(esc(it.authorName));
    if (it._local) metaBits.push('локально');
    return '<article class="cx-paper cx-custom-card">' +
      '<div class="cx-custom-card-head"><h3>' + esc(it.title) + '</h3><span class="cx-pill ' + customTypePill(it.type) + '">' + esc(customTypeLabel(it.type)) + '</span></div>' +
      '<div class="cx-custom-summary">' + customSummary(it) + '</div>' +
      (it.description ? '<p class="cx-custom-desc">' + esc(it.description) + '</p>' : '') +
      '<div class="cx-custom-card-foot"><span class="cx-hint">' + metaBits.join(' · ') + '</span>' +
      (can ? '<button type="button" class="cx-mini-btn" data-custom-edit="' + esc(it.id) + '">Редактировать</button><button type="button" class="cx-mini-btn danger" data-custom-del="' + esc(it.id) + '">Удалить</button>' : '') +
      '</div></article>';
  }

  async function renderCustom() {
    setNav('custom');
    var user = currentUser();
    var online = API && API.online();
    try { await renderCustomAsync(user, online); } catch (err) { render('<div class="cx-empty cx-paper"><h2>Не удалось загрузить записи</h2><p>' + esc(err.message) + '</p></div>'); }
  }
  function refreshCustomView(go) {
    var r = parseHash();
    if (r.name === 'custom') renderCustom();
    else if (go) location.hash = '#/custom';
  }
  async function renderCustomAsync(user, online) {
    var items = await loadCustoms();
    customItemsCache = items;
    var total = items.length;
    var note = '';
    if (user && user.guest) note = '<div class="cx-empty cx-paper" style="margin:0 0 14px;padding:18px"><strong>Гостевой режим.</strong> Записи сохранятся в этом браузере. <a class="cx-btn cx-btn-primary cx-btn-sm" href="' + API.loginUrl('index.html') + '">Зарегистрироваться</a></div>';
    else if (user && user.local) note = '<div class="cx-empty cx-paper" style="margin:0 0 14px;padding:14px 18px"><strong>Локальный аккаунт.</strong> Записи сохраняются в этом браузере и подмешиваются в разделы кодекса и поиск.</div>';
    else if (!online) note = '<div class="cx-empty cx-paper" style="margin:0 0 14px;padding:18px"><strong>Работаем офлайн.</strong> Записи сохранятся в этом браузере. Чтобы синхронизировать аккаунт, запустите <code>server.js</code> и откройте кодекс по <code>http://127.0.0.1:3000/</code>.</div>';
    else if (!user) note = '<div class="cx-empty cx-paper" style="margin:0 0 14px;padding:18px"><strong>Вы не вошли в аккаунт.</strong> Записи сохранятся в этом браузере. <a class="cx-btn cx-btn-primary cx-btn-sm" href="' + API.loginUrl('index.html') + '">Войти</a></div>';
    else note = '<div class="cx-empty cx-paper" style="margin:0 0 14px;padding:14px 18px"><strong>Создавайте записи</strong> — расы, классы, предметы, заклинания и существа — и они будут доступны после входа на других устройствах.</div>';
    var cardsHtml = total ? '<div class="cx-custom-grid">' + items.map(function (it) { return customCardHtml(it, user); }).join('') + '</div>' : '<div class="cx-empty"><h3>Пока ни одной записи</h3><p>Создайте первую запись — расу, класс, предмет, заклинание или существо.</p><button type="button" class="cx-btn cx-btn-primary" id="custom-open-create">Создать запись</button></div>';
    render(
      '<div class="cx-crumbs"><a href="#/">Главная</a><span class="sep">/</span>Мои записи</div>' +
      '<div class="cx-section-head"><div><h2>Мои записи</h2><p>Расы, классы, предметы, заклинания и существа, созданные вами — видны всем, кто войдёт в кодекс.</p></div><button type="button" class="cx-btn cx-btn-primary" id="custom-create-head">+ Создать запись</button></div>' +
      note +
      cardsHtml +
      packCardsHtml()
    );
    $$('#custom-open-create, #custom-create-head').forEach(function (openBtn) {
      openBtn.addEventListener('click', function () { openCreateModal(); });
    });
    $$('[data-custom-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var it = customItemsCache.filter(function (x) { return x.id === btn.getAttribute('data-custom-edit'); })[0];
        if (it) openCreateModal(it);
      });
    });
    $$('[data-custom-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var it = customItemsCache.filter(function (x) { return x.id === btn.getAttribute('data-custom-del'); })[0];
        if (it) removeCustom(it);
      });
    });
  }
  async function removeCustom(item) {
    if (!confirm('Удалить запись «' + item.title + '»?')) return;
    try {
      if (item._remote) {
        if (!API || !API.token()) throw new Error('Нужно войти в аккаунт.');
        await API.del('/api/content/' + item.id);
      } else {
        var list = loadLocalContent().filter(function (i) { return i.id !== item.id; });
        saveLocalContent(list);
      }
      await reloadUserCustomIntoData();
      toast('Запись удалена');
      refreshCustomView(false);
    } catch (err) {
      toast(err.message || 'Не удалось удалить запись');
    }
  }
  async function handleCustomSubmit(e) {
    e.preventDefault();
    var form = $('#cx-custom-form');
    var statusEl = $('#cx-custom-status');
    var els = form.elements;
    var id = (els['id'].value || '').trim();
    var type = els['type'].value;
    var title = (els['title'].value || '').trim();
    var subtitle = (els['subtitle'].value || '').trim();
    var description = (els['description'].value || '').trim();
    if (title.length < 2) {
      if (statusEl) statusEl.textContent = 'Введите название (минимум 2 символа).';
      els['title'].focus();
      return;
    }
    var data = {};
    $$('#cx-custom-type-fields [name]').forEach(function (inp) {
      var v = inp.value.trim();
      if (v === '') return;
      if (inp.type === 'number') { var n = Number(v); if (isFinite(n)) data[inp.name] = n; }
      else data[inp.name] = v;
    });
    var user = currentUser();
    var isRemoteEdit = /^ct_/.test(id || '');
    var isLocalEntry = /^loc_/.test(id || '');
    if (statusEl) statusEl.textContent = 'Сохраняю…';
    try {
      if (API && API.online() && user && !user.guest && !isLocalEntry) {
        var payload = { type: type, title: title, subtitle: subtitle, description: description, data: data };
        if (isRemoteEdit) {
          await API.put('/api/content/' + id, payload);
          toast('Запись обновлена');
        } else {
          await API.post('/api/content', payload);
          toast('Запись создана');
        }
        await reloadUserCustomIntoData();
        closeCreateModal();
        refreshCustomView(true);
        return;
      }
      // Локально: для офлайн-режима и локальных записей.
      var list = loadLocalContent();
      var existingIdx = list.findIndex(function (i) { return i.id === id; });
      var localId = isLocalEntry ? id : ('loc_' + Date.now().toString(36));
      var item = { id: localId, _local: true, type: type, title: title, subtitle: subtitle, description: description, data: data, authorName: user ? (user.displayName || user.login) : '', createdAt: Date.now() };
      if (existingIdx === -1) list.push(item); else list[existingIdx] = Object.assign({}, list[existingIdx], item);
      saveLocalContent(list);
      toast(existingIdx === -1 ? 'Запись сохранена локально' : 'Запись обновлена');
      await reloadUserCustomIntoData();
      closeCreateModal();
      refreshCustomView(true);
    } catch (err) {
      if (statusEl) statusEl.textContent = err.message || 'Не удалось сохранить.';
      toast(err.message || 'Не удалось сохранить');
    }
  }

  // ---------- Старт ----------
  function boot() {
    $('#cx-burger').addEventListener('click', openDrawer);
    $('#cx-drawer-close').addEventListener('click', function () { closeDrawer(); $('#cx-burger').focus(); });
    $('#cx-scrim').addEventListener('click', closeDrawer);
    $('#cx-search-open').addEventListener('click', openSearch);
    $('#cx-search-close').addEventListener('click', closeSearch);
    $('#cx-search').addEventListener('click', function (e) { if (e.target === $('#cx-search')) closeSearch(); });
    $('#cx-search-input').addEventListener('input', debounce(function () { runSearch($('#cx-search-input').value); }, 120));
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && !/input|textarea|select/i.test((document.activeElement && document.activeElement.tagName) || '') && $('#cx-search').hidden) { e.preventDefault(); openSearch(); }
      if (e.key === 'Escape') { closeDrawer(); var cm = $('#cx-custom-modal'); if (cm && !cm.hidden) closeCreateModal(); }
    });
    saveFaves();

    var createOpen = $('#cx-create-open');
    if (createOpen) createOpen.addEventListener('click', function () { openCreateModal(); });
    var customModal = $('#cx-custom-modal');
    if (customModal) {
      customModal.addEventListener('click', function (e) { if (e.target === customModal) closeCreateModal(); });
      $('#cx-custom-modal-close').addEventListener('click', closeCreateModal);
      $('#cx-custom-cancel').addEventListener('click', closeCreateModal);
    }
    var customType = $('#cx-custom-type');
    if (customType) customType.addEventListener('change', function () { renderTypeFieldsInto(customType.value, {}); });
    var customForm = $('#cx-custom-form');
    if (customForm) customForm.addEventListener('submit', handleCustomSubmit);

    // Ссылки внутри материалов ведут на dnd.su; если запись есть в кодексе — открываем её локально.
    main.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (href.indexOf('https://dnd.su/') !== 0) return;
      var u;
      try { u = new URL(href); } catch (err) { return; }
      if (u.pathname.indexOf('/img/') === 0 || u.pathname.indexOf('/beta/') === 0) return;
      var p = u.pathname.replace(/_/g, '-').replace(/\/?$/, '/');
      var id = byNorm[p];
        if (id && byId[id]) {
          e.preventDefault();
          location.hash = hrefOf(byId[id]);
        } else {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
    });

    loadData().then(function (data) {
      DATA = data;
      mergeCatalog(DATA);
      indexData(DATA);
      buildSearchIndex();
      window.addEventListener('hashchange', route);
      route();
      // В фоне подмешиваем кастомные записи пользователей (сервер + локальные), чтобы они были в разделах и поиске.
      reloadUserCustomIntoData().then(function () {
        var r = parseHash();
        if (r.name === 'home' || r.name === 'list' || r.name === 'all' || r.name === 'custom') route();
      });
    }).catch(function (err) {
      render('<div class="cx-empty cx-paper" style="margin-top:20px"><h2>Не удалось загрузить данные кодекса</h2><p>' + esc(err.message) + '</p><p>Убедитесь, что папка <code>data</code> лежит рядом с <code>index.html</code>, и откройте страницу через локальный сервер (или заново откройте файл).</p></div>');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
