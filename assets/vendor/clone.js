(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;

  // --- Тема ---------------------------------------------------------------
  function applyTheme(theme) {
    root.setAttribute('theme', theme);
    var toggle = doc.querySelector('app-header-actions button[aria-label*="тем"], app-header-actions button[aria-label*="светл"]');
    if (toggle) {
      toggle.setAttribute('aria-label', theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему');
      var icon = toggle.querySelector('mat-icon');
      if (icon) icon.textContent = theme === 'dark' ? 'light_mode' : 'dark_mode';
    }
  }

  function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem('clone_theme'); } catch (e) {}
    if (saved !== 'light' && saved !== 'dark') saved = 'dark';
    applyTheme(saved);
    var toggle = doc.querySelector('app-header-actions button[aria-label*="тем"], app-header-actions button[aria-label*="светл"]');
    if (!toggle) return;
    toggle.addEventListener('click', function () {
      var next = root.getAttribute('theme') === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('clone_theme', next); } catch (e) {}
      applyTheme(next);
    });
  }

  // --- Боковое меню -------------------------------------------------------
  var COMPACT_KEY = 'clone_drawer_compact';

  function isCompact() {
    try { return localStorage.getItem(COMPACT_KEY) === '1'; } catch (e) { return false; }
  }

  function initDrawer() {
    var drawer = doc.querySelector('mat-drawer.app-layout-drawer');
    var content = doc.querySelector('mat-drawer-content');
    if (!drawer || !content) return;
    var compactButton = doc.querySelector('.app-layout-compact-toggle');
    var openButton = doc.querySelector('mat-toolbar.app-page-header button[aria-controls="sidenav"]');
    var backdrop = doc.querySelector('.mat-drawer-backdrop');
    if (!backdrop) {
      backdrop = doc.createElement('div');
      backdrop.className = 'mat-drawer-backdrop';
      var container = doc.querySelector('mat-drawer-container');
      if (container) container.insertBefore(backdrop, container.firstChild);
    }
    if (openButton && !openButton.parentNode) return;

    // На мобильных кнопки меню нет в SSR-разметке: создаём её в начале тулбара.
    if (!openButton) {
      var toolbar = doc.querySelector('mat-toolbar.app-page-header');
      if (toolbar) {
        openButton = doc.createElement('button');
        openButton.type = 'button';
        openButton.setAttribute('aria-label', 'Открыть основное меню');
        openButton.setAttribute('aria-controls', 'sidenav');
        openButton.className = 'mdc-icon-button mat-mdc-icon-button mat-mdc-button-base clone-open-menu';
        openButton.innerHTML = '<mat-icon class="mat-icon notranslate material-symbols-rounded mat-icon-no-color" aria-hidden="true">menu</mat-icon>';
        toolbar.insertBefore(openButton, toolbar.firstChild);
      }
    }

    function isDesktop() { return window.matchMedia('(min-width: 992px)').matches; }

    function apply() {
      if (isDesktop()) {
        backdrop.classList.remove('mat-drawer-shown');
        drawer.classList.remove('mat-drawer-over');
        content.style.marginLeft = '';
        if (isCompact()) {
          drawer.classList.add('mat-drawer-side', 'app-layout-drawer-compact', 'mat-drawer-opened');
          drawer.style.width = '56px';
          content.style.marginLeft = '56px';
        } else {
          drawer.classList.add('mat-drawer-side', 'mat-drawer-opened');
          drawer.classList.remove('app-layout-drawer-compact');
          drawer.style.width = '320px';
          content.style.marginLeft = '320px';
        }
        if (openButton) openButton.style.display = 'none';
        if (compactButton) {
          compactButton.style.display = '';
          compactButton.setAttribute('aria-expanded', String(!isCompact()));
        }
      } else {
        drawer.classList.remove('mat-drawer-side', 'app-layout-drawer-compact', 'mat-drawer-opened');
        drawer.classList.add('mat-drawer-over');
        drawer.style.width = '100vw';
        content.style.marginLeft = '';
        backdrop.classList.remove('mat-drawer-shown');
        if (openButton) {
          openButton.style.display = '';
          openButton.setAttribute('aria-expanded', 'false');
        }
        if (compactButton) compactButton.style.display = 'none';
      }
    }

    if (compactButton) {
      compactButton.addEventListener('click', function () {
        if (!isDesktop()) return;
        var compact = !drawer.classList.contains('app-layout-drawer-compact');
        try { localStorage.setItem(COMPACT_KEY, compact ? '1' : '0'); } catch (e) {}
        drawer.classList.remove('mat-drawer-over');
        drawer.classList.add('mat-drawer-side', 'mat-drawer-opened');
        content.style.marginLeft = compact ? '56px' : '320px';
        drawer.classList.toggle('app-layout-drawer-compact', compact);
        drawer.style.width = compact ? '56px' : '320px';
        if (compactButton) compactButton.setAttribute('aria-expanded', String(!compact));
      });
    }

    function openOver() {
      drawer.classList.add('mat-drawer-opened', 'mat-drawer-over');
      backdrop.classList.add('mat-drawer-shown');
      if (openButton) openButton.setAttribute('aria-expanded', 'true');
    }
    function closeOver() {
      drawer.classList.remove('mat-drawer-opened');
      backdrop.classList.remove('mat-drawer-shown');
      if (openButton) openButton.setAttribute('aria-expanded', 'false');
    }

    if (openButton) openButton.addEventListener('click', function () { openOver(); });
    backdrop.addEventListener('click', closeOver);
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !isDesktop()) closeOver();
    });

    var mq = window.matchMedia('(min-width: 992px)');
    if (mq.addEventListener) mq.addEventListener('change', apply);
    window.addEventListener('resize', apply);
    apply();
  }

  // --- Баннер «Хватит просто читать» ---------------------------------------
  var BANNER_CLOSED_KEY = 'clone_banner_closed';

  function bannerClosed() {
    try { return localStorage.getItem(BANNER_CLOSED_KEY) === '1'; } catch (e) { return false; }
  }

  function initBanner() {
    var host = doc.querySelector('app-create-character-banner[data-clone-banner="1"]');
    if (!host) return;
    if (bannerClosed()) return;
    host.classList.add('clone-banner-ready');
    host.innerHTML =
      '<app-notification class="app-notification mb-3 mat-elevation-z2 app-position-relative error">' +
        '<div class="app-flex-1">' +
          '<h4 class="app-text-uppercase app-text-bold mb-0"> Хватит просто читать — попробуй создать персонажа! </h4>' +
          '<p class="mb-0"> Создай своего персонажа с мультиклассами, заклинаниями, всеми способностями и автоматически рассчитанными характеристиками. </p>' +
          '<div class="d-flex flex-wrap mt-2">' +
            '<button type="button" class="mdc-button mat-mdc-button-base mat-mdc-button mat-unthemed clone-banner-create">' +
              '<span class="mdc-button__label">Создать</span>' +
            '</button>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="mdc-icon-button mat-mdc-icon-button mat-mdc-button-base close-btn mat-unthemed" aria-label="Закрыть">' +
          '<mat-icon class="mat-icon notranslate material-symbols-rounded mat-icon-no-color" aria-hidden="true">close</mat-icon>' +
        '</button>' +
      '</app-notification>';
    host.querySelector('.close-btn').addEventListener('click', function () {
      try { localStorage.setItem(BANNER_CLOSED_KEY, '1'); } catch (e) {}
      host.innerHTML = '';
      host.classList.remove('clone-banner-ready');
    });
    host.querySelector('.clone-banner-create').addEventListener('click', function () {
      openCharacterModal();
    });
  }

  // --- Страница предметов: локальный поиск ---------------------------------
  var ITEM_GROUPS = [
    'ОРУЖИЕ', 'БРОНЯ', 'ЩИТ', 'ИНСТРУМЕНТ', 'ПРИКЛЮЧЕНЧЕСКОЕ СНАРЯЖЕНИЕ', 'НАБОР', 'БОЕПРИПАСЫ',
    'МАГИЧЕСКАЯ ФОКУСИРОВКА', 'СВЯЩЕННЫЙ СИМВОЛ', 'ФОКУСИРОВКА ДРУИДА', 'ЗЕЛЬЯ', 'ЯДЫ', 'ОДЕЖДА', 'ТОРГОВЫЕ ТОВАРЫ'
  ];

  var WEAPON_PROPERTIES = [
    [1, 'ЛЁГКОЕ'], [2, 'МЕТАТЕЛЬНОЕ'], [4, 'ДВУРУЧНОЕ'], [8, 'УНИВЕРСАЛЬНОЕ'], [16, 'БОЕПРИПАСЫ'],
    [32, 'ПЕРЕЗАРЯДКА'], [64, 'ФЕХТОВАЛЬНОЕ'], [128, 'ТЯЖЁЛОЕ'], [256, 'ДОСЯГАЕМОЕ'], [512, 'ОСОБОЕ']
  ];

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function money(price) {
    var table = [[1000000, 'пм'], [100000, 'зм'], [10000, 'эм'], [1000, 'см'], [100, 'мм']];
    if (!price) return '—';
    for (var i = 0; i < table.length; i++) {
      var v = price / table[i][0];
      if (v >= 1) {
        var rounded = Math.round(v * 100) / 100;
        var txt = String(rounded).replace('.', ',');
        if (rounded >= 1000) txt = txt.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
        return txt + '\u00a0' + table[i][1];
      }
    }
    return (Math.round(price / 10) / 10).toString().replace('.', ',') + '\u00a0мм';
  }

  function weight(g) {
    var lb = g / 1000;
    if (!lb) return '—';
    var rounded = Math.round(lb * 100) / 100;
    var text = String(rounded).replace('.', ',');
    if (rounded >= 1000) text = text.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
    var n = Math.abs(rounded) % 100;
    var word = rounded === 1 ? 'фунт' : (n >= 11 && n <= 14) ? 'фунтов' : (rounded % 10 === 1) ? 'фунт' : (n % 10 >= 2 && n % 10 <= 4) ? 'фунта' : 'фунтов';
    return text + '\u00a0' + word;
  }

  function fmtRange(ft) { return ft + 'ф'; }

  function itemCategory(it) {
    var w = it.Weapon;
    if (w) {
      var isSimple = it.Type <= 13;
      var hasMelee = it.Type <= 9 || (it.Type >= 14 && it.Type <= 31);
      var summary = (isSimple ? 'Простое' : 'Боевое') + ' оружие ' + (hasMelee ? 'ближнего боя' : 'дальнего боя');
      var stats = [];
      var one = w.OneHandGripDamage;
      var two = w.TwoHandGripDamage;
      if (one && two) {
        stats.push({ k: 'Урон [2-ручный хват]', v: w.DamageTypeName + ' ' + one.TypeName + ' [' + two.TypeName + ']' });
      } else if (one || two) {
        var d = one || two;
        var dmg = w.DamageTypeName + ' ' + d.TypeName;
        if (w.DamageBonus) dmg += ' + ' + w.DamageBonus;
        stats.push({ k: 'Урон', v: dmg });
      }
      if (w.RangedNormal || w.RangedLong) {
        var normal = w.RangedNormal || 0;
        var long = w.RangedLong || 0;
        var rangeText = normal && long ? normal + '-' + long + 'ф / ' + Math.round(normal / 5) + '-' + Math.round(long / 5) + 'кл' : (normal || long) + 'ф / ' + Math.round((normal || long) / 5) + 'кл';
        if (w.MeleeNormal) {
          stats.push({ k: 'Ближний бой', v: '5ф / 1кл [' + rangeText + ']' });
        } else {
          stats.push({ k: 'Дистанционная атака', v: rangeText });
        }
      } else if (w.MeleeNormal) {
        stats.push({ k: 'Ближний бой', v: '5ф / 1кл' });
      }
      var props = [];
      (w.Properties || []).forEach(function (code) {
        for (var i = 0; i < WEAPON_PROPERTIES.length; i++) {
          if (WEAPON_PROPERTIES[i][0] === code) props.push(WEAPON_PROPERTIES[i][1]);
        }
      });
      return { g: 0, summary: summary, stats: stats, props: props };
    }
    if (it.Armor) {
      var a = it.Armor;
      var kind = it.Type <= 39 ? 'Лёгкий доспех' : it.Type <= 44 ? 'Средний доспех' : 'Тяжёлый доспех';
      var ac = String(a.Value) + (a.AddsDexModifier ? ' + мод. Лов.' + (a.MaxDexBonus ? ' (макс. ' + a.MaxDexBonus + ')' : '') : '');
      var statsA = [{ k: 'Класс брони', v: ac }];
      if (a.StrengthRequirement) statsA.push({ k: 'Требование', v: 'Сила ' + a.StrengthRequirement });
      else if (a.HasStealthDisadvantage) statsA.push({ k: 'Особенность', v: 'Помеха к Скрытности' });
      var propsA = [];
      if (a.StrengthRequirement) propsA.push('СИЛА ' + a.StrengthRequirement);
      if (a.HasStealthDisadvantage) propsA.push('ПОМЕХА К СКРЫТНОСТИ');
      return { g: 1, summary: kind, stats: statsA, props: propsA };
    }
    if (it.Shield) {
      return { g: 2, summary: 'Щиты', stats: [{ k: 'Бонус к классу брони', v: '+' + it.Shield.Value }], props: [] };
    }
    if (it.Type <= 86) {
      var summaryT = it.Type >= 72 ? 'Музыкальные инструменты' :
        (it.Type >= 69 && it.Type <= 70) ? 'Игровые наборы' :
        (it.Type >= 50 && it.Type <= 66) ? 'Инструменты ремесленника' : 'Прочие инструменты';
      return { g: 3, summary: summaryT, stats: [], props: [] };
    }
    if (it.Type === 87) {
      var isPack = it.Items && it.Items.length > 0;
      return { g: isPack ? 5 : 4, summary: 'Приключенческое снаряжение', stats: [], props: [] };
    }
    var map = { 88: [6, 'Боеприпасы'], 89: [7, 'Магическая фокусировка'], 90: [8, 'Священный символ'], 91: [9, 'Фокусировка друида'], 92: [10, 'Зелья'], 93: [11, 'Яды'], 94: [12, 'Одежда'], 95: [13, 'Торговые товары'] };
    var m = map[it.Type] || [3, 'Прочие инструменты'];
    return { g: m[0], summary: m[1], stats: [], props: [] };
  }

  function itemsForRender(query) {
    var q = (query || '').trim().toLowerCase();
    var rows = (window.CLONE_ITEMS || []).filter(function (it) {
      if (!q) return true;
      var hay = (it.Name + ' ' + (it.Alias || '') + ' ' + (it.Description || '')).toLowerCase();
      return hay.indexOf(q) !== -1;
    }).map(function (it) {
      return { it: it, cat: itemCategory(it) };
    });
    rows.sort(function (a, b) {
      if (a.cat.g !== b.cat.g) return a.cat.g - b.cat.g;
      if (a.cat.g <= 3) return a.it.Type - b.it.Type;
      return a.it.Name.localeCompare(b.it.Name, 'ru');
    });
    return rows;
  }

  function itemRowHtml(entry) {
    var it = entry.it, cat = entry.cat;
    var statsHtml = '';
    if (cat.stats.length) {
      statsHtml += cat.stats.map(function (s) {
        return '<div class="col-2"><div class="app-text-ellipsis app-text-secondary">' + esc(s.k) + '</div><div class="app-text-ellipsis" title="' + esc(s.v) + '">' + esc(s.v) + '</div></div>';
      }).join('');
      if (cat.stats.length === 1) statsHtml += '<div class="col-2"></div>';
      statsHtml += '<div class="d-flex align-items-center app-text-ellipsis col-4">' + cat.props.map(function (p) { return '<span class="me-2 app-highlighted-span app-text-uppercase"> ' + esc(p) + ' </span>'; }).join('') + '</div>';
    } else {
      statsHtml += '<div class="d-flex align-items-center app-text-ellipsis col-8">' + cat.props.map(function (p) { return '<span class="me-2 app-highlighted-span app-text-uppercase"> ' + esc(p) + ' </span>'; }).join('') + '</div>';
    }
    return '<app-item-list-item><a class="row gx-3 app-text-decoration-none app-grouped-list-item" href="https://dnd-campaign.ru/items/' + esc(it.Slug) + '" target="_blank" rel="noopener noreferrer">' +
      '<div class="col-2"><div class="app-text-ellipsis" title="' + esc(it.Name) + '"> ' + esc(it.Name) + ' </div>' +
        '<div class="app-text-ellipsis app-text-secondary me-1"> ' + esc(cat.summary) + ' </div></div>' +
      '<div class="col-1"><div class="app-text-ellipsis app-text-secondary">Вес</div><div class="app-text-ellipsis">' + esc(weight(it.UnitWeight)) + '</div></div>' +
      '<div class="col-1"><div class="app-text-ellipsis app-text-secondary">Цена</div><div class="app-text-ellipsis">' + esc(money(it.UnitPrice)) + '</div></div>' +
      statsHtml +
    '</a></app-item-list-item>';
  }

  function renderItems(list, query) {
    var host = doc.querySelector('app-items .page-layout-list');
    if (!host) return;
    var grouped = host.querySelector('app-grouped-list');
    if (!grouped) return;
    var rows = itemsForRender(query);
    var html = [];
    var lastGroup = -1;
    rows.forEach(function (entry) {
      if (entry.cat.g !== lastGroup) {
        html.push('<h2 class="mat-headline-5 mb-2 app-text-uppercase">' + ITEM_GROUPS[entry.cat.g] + '</h2>');
        lastGroup = entry.cat.g;
      }
      html.push(itemRowHtml(entry));
    });
    if (!rows.length) {
      html.push('<div class="clone-items-empty" style="padding: 24px 8px; color: var(--mat-sys-on-surface-variant);">Нет подходящих предметов</div>');
    }
    grouped.innerHTML = html.join('');
    var total = null;
    Array.prototype.slice.call(doc.querySelectorAll('app-items-filter span')).forEach(function (s) {
      if (/Всего|Нет подходящих/.test(s.textContent)) total = s;
    });
    if (total) {
      var n = rows.length;
      var word = (n % 10 === 1 && n % 100 !== 11) ? 'предмет' : (n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)) ? 'предмета' : 'предметов';
      total.textContent = 'Всего ' + n + ' ' + word;
    }
    var empty = doc.querySelector('app-items-filter .clone-no-results');
    if (empty) empty.classList.toggle('clone-no-results-on', !rows.length);
  }

  function initItems() {
    if ((doc.body.getAttribute('data-clone-page') || '') !== 'items') return;
    var input = doc.querySelector('app-items input');
    if (!input || !window.CLONE_ITEMS) return;
    var list = doc.querySelector('app-items .page-layout-list');
    var timer = null;
    function update() { renderItems(list, input.value); }
    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(update, 100);
    });
    Array.prototype.slice.call(doc.querySelectorAll('app-items-filter button')).forEach(function (btn) {
      if ((btn.innerText || '').trim() === 'close') {
        btn.addEventListener('click', function () { input.value = ''; update(); input.focus(); });
      }
    });
    update();
  }

  // --- Заголовок, тосты, модальные окна -----------------------------------
  var toastTimer = null;
  function toast(message) {
    var el = doc.querySelector('.clone-toast');
    if (!el) {
      el = doc.createElement('div');
      el.className = 'clone-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      doc.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-visible'); }, 3200);
  }

  function matIcon(name, extra) {
    return '<mat-icon class="mat-icon notranslate ' + (extra || 'material-symbols-rounded') + ' mat-icon-no-color" aria-hidden="true">' + name + '</mat-icon>';
  }

  function iconButton(inner, label, extraClass) {
    return '<button type="button" class="mdc-icon-button mat-mdc-icon-button mat-mdc-button-base ' + (extraClass || '') + '" aria-label="' + esc(label) + '">' +
      '<span class="mat-mdc-button-persistent-ripple mdc-icon-button__ripple"></span>' + inner +
      '<span class="mat-focus-indicator"></span><span class="mat-mdc-button-touch-target"></span></button>';
  }

  function initHeader() {
    var actions = doc.querySelector('app-header-actions');
    if (actions && !actions.querySelector('.clone-theme-toggle')) {
      var template = actions.querySelector('.app-header-actions-template');
      var holder = doc.createElement('span');
      holder.className = 'clone-header-buttons';
      holder.innerHTML =
        iconButton(matIcon('light_mode'), 'Включить светлую тему', 'clone-theme-toggle') +
        iconButton(matIcon('person'), 'Войти', 'clone-login-toggle ms-2');
      if (template) actions.insertBefore(holder, template);
      else actions.appendChild(holder);
      holder.querySelector('.clone-login-toggle').addEventListener('click', function () {
        toast('Локальная копия: вход в аккаунт недоступен. Созданные герои сохраняются в этом браузере.');
      });
    }
  }

  var activeModal = null;
  function closeModal() {
    if (activeModal) {
      activeModal.remove();
      activeModal = null;
      doc.body.classList.remove('clone-modal-open');
    }
  }
  function openModal(innerHtml, label) {
    closeModal();
    var wrap = doc.createElement('div');
    wrap.className = 'clone-modal-backdrop';
    wrap.innerHTML = '<div class="clone-modal" role="dialog" aria-modal="true" aria-label="' + esc(label) + '">' +
      '<button type="button" class="clone-modal-close" aria-label="Закрыть">' + matIcon('close') + '</button>' +
      innerHtml + '</div>';
    doc.body.appendChild(wrap);
    doc.body.classList.add('clone-modal-open');
    wrap.addEventListener('click', function (e) { if (e.target === wrap) closeModal(); });
    wrap.querySelector('.clone-modal-close').addEventListener('click', closeModal);
    activeModal = wrap;
    var focusable = wrap.querySelector('input, select, textarea, button:not(.clone-modal-close)');
    if (focusable) setTimeout(function () { try { focusable.focus(); } catch (e) {} }, 30);
    return wrap;
  }
  doc.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && activeModal) closeModal();
  });

  // --- Персонажи -----------------------------------------------------------
  var RACES = {
    human: { name: 'Человек', mods: { str: 1, dex: 1, con: 1, int: 1 } },
    dwarf: { name: 'Холмовой дварф', mods: { con: 2, wis: 1 } },
    elf: { name: 'Высший эльф', mods: { dex: 2, int: 1 } },
    halfling: { name: 'Полурослик', mods: { dex: 2, cha: 1 } },
    half_orc: { name: 'Полуорк', mods: { str: 2, con: 1 } },
    dragonborn: { name: 'Драконорожденный', mods: { str: 2, cha: 1 } },
    gnome: { name: 'Гном', mods: { int: 2, dex: 1 } },
    half_elf: { name: 'Полуэльф', mods: { cha: 2, dex: 1, int: 1 } },
    tiefling: { name: 'Тифлинг', mods: { int: 1, cha: 2 } }
  };
  var CLASSES = {
    bard: { name: 'Бард', die: 8, key: 'cha', armor: 1 },
    barbarian: { name: 'Варвар', die: 12, key: 'str', armor: 1 },
    fighter: { name: 'Воин', die: 10, key: 'str', armor: 2 },
    wizard: { name: 'Волшебник', die: 6, key: 'int', armor: 0 },
    druid: { name: 'Друид', die: 8, key: 'wis', armor: 1 },
    cleric: { name: 'Жрец', die: 8, key: 'wis', armor: 2 },
    warlock: { name: 'Колдун', die: 8, key: 'cha', armor: 1 },
    monk: { name: 'Монах', die: 8, key: 'dex', armor: 0 },
    paladin: { name: 'Паладин', die: 10, key: 'str', armor: 2 },
    rogue: { name: 'Плут', die: 8, key: 'dex', armor: 1 },
    ranger: { name: 'Следопыт', die: 10, key: 'dex', armor: 2 },
    sorcerer: { name: 'Чародей', die: 6, key: 'cha', armor: 0 }
  };
  var ABILITIES = [
    ['str', 'СИЛА'], ['dex', 'ЛОВКОСТЬ'], ['con', 'ВЫНОСЛИВОСТЬ'],
    ['int', 'ИНТЕЛЛЕКТ'], ['wis', 'МУДРОСТЬ'], ['cha', 'ХАРИЗМА']
  ];
  var HEROES_KEY = 'clone_heroes_v1';
  var DEFAULT_HEROES = [
    { id: 'markago', default: true, name: 'Мар Каго', race: 'dwarf', cls: 'cleric', level: 9, abilities: { str: 14, dex: 8, con: 16, int: 10, wis: 17, cha: 12 } },
    { id: 'diki', default: true, name: 'Дики Шагоход', race: 'human', cls: 'fighter', multiclass: 'ranger', level: 20, abilities: { str: 20, dex: 16, con: 18, int: 10, wis: 14, cha: 12 } },
    { id: 'eri', default: true, name: 'Эри из Риатавина', race: 'elf', cls: 'wizard', level: 7, abilities: { str: 8, dex: 16, con: 12, int: 18, wis: 14, cha: 10 } }
  ];

  function mod(score) { return Math.floor((score - 10) / 2); }
  function signed(n) { return (n >= 0 ? '+' : '') + n; }

  function storedHeroes() {
    try {
      var raw = JSON.parse(localStorage.getItem(HEROES_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }
  function saveHeroes(list) {
    try { localStorage.setItem(HEROES_KEY, JSON.stringify(list)); } catch (e) {}
  }

  function heroStats(hero) {
    var cls = CLASSES[hero.cls] || CLASSES.fighter;
    var level = Math.max(1, Math.min(20, parseInt(hero.level, 10) || 1));
    var scores = hero.abilities || {};
    var conMod = mod(scores.con || 10);
    var dexMod = mod(scores.dex || 10);
    var keyMod = mod(scores[cls.key] || 10);
    var prof = 2 + Math.floor((level - 1) / 4);
    var hp = Math.max(level * 4, (cls.die + conMod) * level + (hero.multiclass ? 2 * level : 0));
    var ac = 10 + dexMod + cls.armor + (hero.multiclass ? 0 : 0);
    return {
      level: level, prof: prof, hp: hp, ac: ac, initiative: dexMod,
      attack: prof + keyMod + (hero.multiclass ? 1 : 0)
    };
  }

  function heroCardHtml(hero) {
    var race = RACES[hero.race] || RACES.human;
    var cls = CLASSES[hero.cls] || CLASSES.fighter;
    var classes = [{ key: hero.cls, name: cls.name }];
    if (hero.multiclass && CLASSES[hero.multiclass]) classes.push({ key: hero.multiclass, name: CLASSES[hero.multiclass].name });
    var chips = classes.map(function (c) {
      return '<mat-icon role="img" fontset="app-icons" class="mat-icon notranslate app-entity-card-class-icon app-color-' + c.key + ' dnd-campaign-icons mat-icon-no-color" aria-hidden="true">' + c.key + '</mat-icon>' +
        '<span class="app-entity-card-class-name app-color-' + c.key + '"> ' + esc(c.name) + ' </span>';
    }).join('');
    return '<app-character-card class="col-12 col-sm-6 col-lg-4 col-xl-3 clone-hero-card" data-clone-hero="' + esc(hero.id) + '">' +
      '<div class="app-entity-card">' +
        '<div class="app-entity-card-image-container"><img draggable="false" class="app-entity-card-image" src="assets/illustrations/classes/' + hero.cls + '.webp" alt="' + esc(hero.name) + '"></div>' +
        '<div class="app-entity-card-content">' +
          '<div class="d-flex align-self-center justify-content-between">' +
            '<div class="mb-0 mat-headline-6 app-text-bold app-text-uppercase app-text-ellipsis">' + esc(hero.name) + '</div>' +
            '<div class="app-entity-card-level app-border">' + (parseInt(hero.level, 10) || 1) + ' ур</div>' +
          '</div>' +
          '<div><div>' + esc(race.name) + '</div>' +
            '<div class="app-entity-card-classes-row col-12 app-text-ellipsis">' + chips + '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</app-character-card>';
  }

  function renderHeroes() {
    if ((doc.body.getAttribute('data-clone-page') || '') !== 'index') return;
    var row = doc.querySelector('.row.g-3.mt-0.mt-lg-2.justify-content-center');
    if (!row) return;
    Array.prototype.slice.call(row.querySelectorAll('.clone-hero-card')).forEach(function (n) { n.remove(); });
    storedHeroes().forEach(function (hero) { row.insertAdjacentHTML('beforeend', heroCardHtml(hero)); });
  }

  function findHero(id) {
    var all = DEFAULT_HEROES.concat(storedHeroes());
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }

  function openHeroSheet(hero) {
    var st = heroStats(hero);
    var cls = CLASSES[hero.cls] || CLASSES.fighter;
    var race = RACES[hero.race] || RACES.human;
    var multiclass = hero.multiclass && CLASSES[hero.multiclass] ? CLASSES[hero.multiclass].name : '';
    var abilityHtml = ABILITIES.map(function (a) {
      var val = (hero.abilities && hero.abilities[a[0]]) || 10;
      var m = mod(val);
      return '<div class="clone-stat"><div class="clone-stat-name">' + a[1] + '</div><div class="clone-stat-score">' + val + '</div><div class="clone-stat-mod">' + signed(m) + '</div></div>';
    }).join('');
    var body = '<div class="clone-modal-kicker">ЛИСТ ПЕРСОНАЖА' + (hero.default ? ' · ГЕРОЙ ИЗ D&D CAMPAIGN' : ' · ЛОКАЛЬНЫЙ ГЕРОЙ') + '</div>' +
      '<h2>' + esc(hero.name) + '</h2>' +
      '<p class="clone-modal-sub">' + esc(race.name) + ' · ' + esc(cls.name) + (multiclass ? ' / ' + esc(multiclass) : '') + ' · ' + st.level + ' уровень</p>' +
      '<div class="clone-vitals">' +
        '<div><span>HP</span><strong>' + st.hp + '</strong></div>' +
        '<div><span>AC</span><strong>' + st.ac + '</strong></div>' +
        '<div><span>Инициатива</span><strong>' + signed(st.initiative) + '</strong></div>' +
        '<div><span>Атака</span><strong>' + signed(st.attack) + '</strong></div>' +
        '<div><span>Мастерство</span><strong>' + signed(st.prof) + '</strong></div>' +
      '</div>' +
      '<div class="clone-stats">' + abilityHtml + '</div>' +
      '<p class="clone-note">' + (hero.default
        ? 'Это пример героя с dnd-campaign.ru. Характеристики для листа подобраны для демонстрации.'
        : 'Герой сохранён в этом браузере. Данные не отправляются в интернет.') + '</p>' +
      '<div class="clone-modal-actions">' +
        (hero.default ? '' : '<button type="button" class="clone-btn clone-btn-danger" id="clone-delete-hero">Удалить героя</button>') +
        '<button type="button" class="clone-btn clone-btn-accent" data-close-modal>Закрыть</button>' +
      '</div>';
    var wrap = openModal(body, 'Лист персонажа');
    bindModalClose(wrap);
    var del = wrap.querySelector('#clone-delete-hero');
    if (del) del.addEventListener('click', function () {
      if (!window.confirm('Удалить героя «' + hero.name + '»?')) return;
      saveHeroes(storedHeroes().filter(function (h) { return h.id !== hero.id; }));
      closeModal();
      renderHeroes();
      toast('Герой удалён.');
    });
  }

  function bindModalClose(wrap) {
    Array.prototype.slice.call(wrap.querySelectorAll('[data-close-modal]')).forEach(function (b) {
      b.addEventListener('click', closeModal);
    });
  }

  function raceOptions(selected) {
    return Object.keys(RACES).map(function (k) {
      return '<option value="' + k + '"' + (k === selected ? ' selected' : '') + '>' + RACES[k].name + '</option>';
    }).join('');
  }
  function classOptions(selected, emptyLabel) {
    return (emptyLabel ? '<option value="">' + emptyLabel + '</option>' : '') + Object.keys(CLASSES).map(function (k) {
      return '<option value="' + k + '"' + (k === selected ? ' selected' : '') + '>' + CLASSES[k].name + '</option>';
    }).join('');
  }

  function roll4d6() {
    var dice = [0, 0, 0, 0].map(function () { return 1 + Math.floor(Math.random() * 6); });
    dice.sort(function (a, b) { return a - b; });
    dice.shift();
    return dice.reduce(function (a, b) { return a + b; }, 0);
  }

  function openCharacterModal() {
    var abils = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
    var fields = ABILITIES.map(function (a) {
      return '<label class="clone-ability-field"><span>' + a[1] + '</span><input type="number" min="3" max="20" name="ab_' + a[0] + '" value="' + abils[a[0]] + '"></label>';
    }).join('');
    var html = '<div class="clone-modal-kicker">D&D CAMPAIGN</div>' +
      '<h2>Создание персонажа</h2>' +
      '<p class="clone-modal-sub">Соберите героя и сохраните его в браузере. Это локальная версия создания персонажа.</p>' +
      '<form id="clone-hero-form" novalidate>' +
        '<div class="clone-form-grid">' +
          '<label class="clone-field clone-field-wide"><span>Имя героя</span><input type="text" name="name" maxlength="28" placeholder="Например, Эри из Риатавина" autocomplete="off"></label>' +
          '<label class="clone-field"><span>Раса</span><select name="race">' + raceOptions('human') + '</select></label>' +
          '<label class="clone-field"><span>Класс</span><select name="cls">' + classOptions('fighter') + '</select></label>' +
          '<label class="clone-field"><span>Уровень</span><input type="number" name="level" min="1" max="20" value="1"></label>' +
          '<label class="clone-field"><span>Второй класс</span><select name="multiclass">' + classOptions('', 'Без второго класса') + '</select></label>' +
        '</div>' +
        '<div class="clone-abilities-head"><div><strong>Характеристики</strong><span>4d6 без наименьшей кости или вручную</span></div><button type="button" class="clone-btn clone-btn-tonal" id="clone-roll-abilities">Бросить 4d6</button></div>' +
        '<div class="clone-abilities-grid">' + fields + '</div>' +
        '<div class="clone-calc" id="clone-calc"></div>' +
        '<p class="clone-error" id="clone-hero-error" role="alert"></p>' +
        '<div class="clone-modal-actions">' +
          '<button type="button" class="clone-btn clone-btn-text" data-close-modal>Отмена</button>' +
          '<button type="submit" class="clone-btn clone-btn-accent">Сохранить героя</button>' +
        '</div>' +
      '</form>';
    var wrap = openModal(html, 'Создание персонажа');
    bindModalClose(wrap);
    var form = wrap.querySelector('#clone-hero-form');
    var errorEl = wrap.querySelector('#clone-hero-error');
    var calcEl = wrap.querySelector('#clone-calc');

    function readForm() {
      var data = {
        name: (form.elements.name.value || '').trim(),
        race: form.elements.race.value,
        cls: form.elements.cls.value,
        level: parseInt(form.elements.level.value, 10) || 1,
        multiclass: form.elements.multiclass.value || '',
        abilities: {}
      };
      ABILITIES.forEach(function (a) {
        var v = parseInt(form.elements['ab_' + a[0]].value, 10);
        data.abilities[a[0]] = isFinite(v) ? Math.max(3, Math.min(20, v)) : 10;
      });
      return data;
    }
    function updateCalc() {
      var d = readForm();
      var st = heroStats(d);
      calcEl.innerHTML = '<span>HP <strong>' + st.hp + '</strong></span><span>AC <strong>' + st.ac + '</strong></span><span>Инициатива <strong>' + signed(st.initiative) + '</strong></span><span>Атака <strong>' + signed(st.attack) + '</strong></span><span>Бонус мастерства <strong>' + signed(st.prof) + '</strong></span>';
    }
    form.addEventListener('input', updateCalc);
    form.addEventListener('change', updateCalc);
    wrap.querySelector('#clone-roll-abilities').addEventListener('click', function () {
      var race = RACES[form.elements.race.value] || RACES.human;
      ABILITIES.forEach(function (a) {
        var val = roll4d6() + (race.mods[a[0]] || 0);
        form.elements['ab_' + a[0]].value = val;
      });
      updateCalc();
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var d = readForm();
      if (d.name.length < 2) {
        errorEl.textContent = 'Введите имя героя — минимум 2 символа.';
        form.elements.name.focus();
        return;
      }
      if (d.multiclass && d.multiclass === d.cls) {
        errorEl.textContent = 'Второй класс не может совпадать с основным.';
        return;
      }
      d.id = 'hero-' + Date.now();
      var list = storedHeroes();
      list.push(d);
      saveHeroes(list);
      closeModal();
      renderHeroes();
      toast('Герой «' + d.name + '» сохранён' + ((doc.body.getAttribute('data-clone-page') || '') === 'index' ? '.' : '. Откройте «Мои персонажи», чтобы увидеть карточку.'));
    });
    updateCalc();
  }

  // --- Кампании ------------------------------------------------------------
  var CAMPAIGNS_KEY = 'clone_campaigns_v1';
  var CAMPAIGN_IMAGES = ['campaign_f229531b.webp', 'campaign_790b17b0.webp', 'campaign_55df62cb.webp'];

  function storedCampaigns() {
    try {
      var raw = JSON.parse(localStorage.getItem(CAMPAIGNS_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }
  function saveCampaigns(list) {
    try { localStorage.setItem(CAMPAIGNS_KEY, JSON.stringify(list)); } catch (e) {}
  }

  function renderCampaigns() {
    if ((doc.body.getAttribute('data-clone-page') || '') !== 'campaigns') return;
    var grid = doc.querySelector('.row.g-3.mt-0.mt-lg-2.justify-content-center');
    if (!grid) return;
    Array.prototype.slice.call(grid.querySelectorAll('.clone-campaign-card')).forEach(function (n) { n.remove(); });
    storedCampaigns().forEach(function (c, i) {
      var img = CAMPAIGN_IMAGES[i % CAMPAIGN_IMAGES.length];
      var card = doc.createElement('app-campaign-card');
      card.className = 'col-12 col-sm-6 col-lg-4 col-xl-3 clone-campaign-card';
      card.setAttribute('data-clone-campaign', c.id);
      card.innerHTML = '<div class="app-entity-card">' +
        '<div class="app-entity-card-image-container"><img draggable="false" class="app-entity-card-image app-border-r-3" src="assets/illustrations/campaigns/' + img + '" alt="' + esc(c.name) + '"></div>' +
        '<div class="app-entity-card-content">' +
          '<div class="mb-0 mat-headline-6 app-text-bold app-text-uppercase app-text-ellipsis">' + esc(c.name) + '</div>' +
          '<div class="app-color-cleric"> Персонажей в кампании: ' + (c.players || 1) + ' </div>' +
          '<div class="clone-card-hint">Локальная кампания</div>' +
        '</div>' +
      '</div>';
      grid.appendChild(card);
    });
  }

  function openCampaignModal() {
    var html = '<div class="clone-modal-kicker">D&D CAMPAIGN</div>' +
      '<h2>Создание кампании</h2>' +
      '<p class="clone-modal-sub">Кампания сохранится в этом браузере.</p>' +
      '<form id="clone-campaign-form" novalidate>' +
        '<div class="clone-form-grid">' +
          '<label class="clone-field clone-field-wide"><span>Название кампании</span><input type="text" name="name" maxlength="40" placeholder="Например, Зеркало Лориэна" autocomplete="off"></label>' +
          '<label class="clone-field"><span>Мастер</span><input type="text" name="gm" maxlength="28" placeholder="Ваше имя" autocomplete="off"></label>' +
          '<label class="clone-field"><span>Персонажей в кампании</span><input type="number" name="players" min="1" max="12" value="1"></label>' +
          '<label class="clone-field clone-field-wide"><span>Заметка</span><textarea name="note" rows="3" maxlength="220" placeholder="Короткое описание или первая зацепка"></textarea></label>' +
        '</div>' +
        '<p class="clone-error" id="clone-campaign-error" role="alert"></p>' +
        '<div class="clone-modal-actions">' +
          '<button type="button" class="clone-btn clone-btn-text" data-close-modal>Отмена</button>' +
          '<button type="submit" class="clone-btn clone-btn-accent">Сохранить кампанию</button>' +
        '</div>' +
      '</form>';
    var wrap = openModal(html, 'Создание кампании');
    bindModalClose(wrap);
    var form = wrap.querySelector('#clone-campaign-form');
    var errorEl = wrap.querySelector('#clone-campaign-error');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = (form.elements.name.value || '').trim();
      if (name.length < 2) { errorEl.textContent = 'Введите название кампании — минимум 2 символа.'; form.elements.name.focus(); return; }
      var camp = {
        id: 'camp-' + Date.now(), name: name,
        gm: (form.elements.gm.value || '').trim(),
        players: Math.max(1, Math.min(12, parseInt(form.elements.players.value, 10) || 1)),
        note: (form.elements.note.value || '').trim()
      };
      var list = storedCampaigns(); list.push(camp); saveCampaigns(list);
      closeModal(); renderCampaigns();
      toast('Кампания «' + camp.name + '» сохранена.');
    });
  }

  // --- Связывание кнопок и карточек ---------------------------------------
  function initPageActions() {
    var page = doc.body.getAttribute('data-clone-page') || '';
    // Кнопки «Создать персонажа» в оригинале требуют аккаунт; в копии открывают локальную форму.
    Array.prototype.slice.call(doc.querySelectorAll('button.mdc-button, a.mdc-button, button.clone-banner-create')).forEach(function (b) {
      var text = (b.innerText || '').toLowerCase();
      if (text.indexOf('создать персонажа') !== -1 || text.indexOf('создать персонажа') !== -1) {
        b.addEventListener('click', function (e) { e.preventDefault(); openCharacterModal(); });
      }
      if (text.indexOf('создать кампанию') !== -1) {
        b.addEventListener('click', function (e) { e.preventDefault(); openCampaignModal(); });
      }
    });

    if (page === 'index') {
      renderHeroes();
      var list = doc.querySelector('app-character-list');
      if (list) {
        list.addEventListener('click', function (e) {
          var card = e.target.closest('app-character-card');
          if (!card) return;
          e.preventDefault();
          var id = card.getAttribute('data-clone-hero');
          if (id) {
            var hero = findHero(id);
            if (hero) openHeroSheet(hero);
            return;
          }
          // Стандартные карточки из SSR не имеют id — сопоставим по имени.
          var nameEl = card.querySelector('.app-text-uppercase');
          var nm = nameEl ? nameEl.textContent.trim().toLowerCase() : '';
          var match = DEFAULT_HEROES.filter(function (h) { return h.name.toLowerCase() === nm; })[0];
          if (match) openHeroSheet(match);
        });
      }
    }

    if (page === 'campaigns') {
      renderCampaigns();
      var grid = doc.querySelector('.row.g-3.mt-0.mt-lg-2.justify-content-center');
      if (grid) {
        grid.addEventListener('click', function (e) {
          var card = e.target.closest('.clone-campaign-card');
          if (!card) return;
          var id = card.getAttribute('data-clone-campaign');
          var camp = storedCampaigns().filter(function (c) { return c.id === id; })[0];
          if (!camp) return;
          var wrap = openModal('<div class="clone-modal-kicker">ЛОКАЛЬНАЯ КАМПАНИЯ</div><h2>' + esc(camp.name) + '</h2>' +
            '<p class="clone-modal-sub">Мастер: ' + esc(camp.gm || 'не указан') + ' · Персонажей: ' + camp.players + '</p>' +
            '<p class="clone-note">' + esc(camp.note || 'Заметка не заполнена.') + '</p>' +
            '<div class="clone-modal-actions"><button type="button" class="clone-btn clone-btn-danger" id="clone-delete-camp">Удалить кампанию</button>' +
            '<button type="button" class="clone-btn clone-btn-accent" data-close-modal>Закрыть</button></div>', 'Кампания');
          bindModalClose(wrap);
          wrap.querySelector('#clone-delete-camp').addEventListener('click', function () {
            if (!window.confirm('Удалить кампанию «' + camp.name + '»?')) return;
            saveCampaigns(storedCampaigns().filter(function (c) { return c.id !== camp.id; }));
            closeModal(); renderCampaigns(); toast('Кампания удалена.');
          });
        });
      }
    }
  }

  // --- Старт ---------------------------------------------------------------
  function boot() {
    initHeader();
    initTheme();
    initDrawer();
    initBanner();
    initItems();
    initPageActions();
    root.classList.add('clone-ready');
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
