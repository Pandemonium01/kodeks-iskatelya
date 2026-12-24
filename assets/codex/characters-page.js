(function () {
  'use strict';
  var API = window.CX_API;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var AB = [['str', 'Сила', 'СИЛ'], ['dex', 'Ловкость', 'ЛОВ'], ['con', 'Выносливость', 'ВЫН'], ['int', 'Интеллект', 'ИНТ'], ['wis', 'Мудрость', 'МДР'], ['cha', 'Харизма', 'ХАР']];
  var BASE_RACES = [
    { name: 'Человек', str: 1, dex: 1, con: 1, int: 1, wis: 0, cha: 0, speed: 30 },
    { name: 'Высший эльф', str: 0, dex: 2, con: 0, int: 1, wis: 0, cha: 0, speed: 30 },
    { name: 'Холмовой дварф', str: 0, dex: 0, con: 2, int: 0, wis: 1, cha: 0, speed: 25 },
    { name: 'Полурослик', str: 0, dex: 2, con: 0, int: 0, wis: 0, cha: 1, speed: 25 },
    { name: 'Полуорк', str: 2, dex: 0, con: 1, int: 0, wis: 0, cha: 0, speed: 30 },
    { name: 'Драконорожденный', str: 2, dex: 0, con: 0, int: 0, wis: 0, cha: 1, speed: 30 },
    { name: 'Гном', str: 0, dex: 1, con: 0, int: 2, wis: 0, cha: 0, speed: 25 },
    { name: 'Полуэльф', str: 0, dex: 1, con: 0, int: 1, wis: 0, cha: 2, speed: 30 },
    { name: 'Тифлинг', str: 0, dex: 0, con: 0, int: 1, wis: 0, cha: 2, speed: 30 },
    { name: 'Гоблин', str: 0, dex: 2, con: 1, int: 0, wis: 0, cha: 0, speed: 30 },
    { name: 'Орк', str: 2, dex: 0, con: 1, int: 0, wis: 0, cha: 0, speed: 30 }
  ];
  var BASE_CLASSES = [
    { name: 'Воин', die: 10, key: 'str', armor: 2 }, { name: 'Варвар', die: 12, key: 'str', armor: 1 },
    { name: 'Паладин', die: 10, key: 'str', armor: 2 }, { name: 'Следопыт', die: 10, key: 'dex', armor: 2 },
    { name: 'Плут', die: 8, key: 'dex', armor: 1 }, { name: 'Монах', die: 8, key: 'dex', armor: 0 },
    { name: 'Жрец', die: 8, key: 'wis', armor: 2 }, { name: 'Друид', die: 8, key: 'wis', armor: 1 },
    { name: 'Волшебник', die: 6, key: 'int', armor: 0 }, { name: 'Изобретатель', die: 8, key: 'int', armor: 1 },
    { name: 'Бард', die: 8, key: 'cha', armor: 1 }, { name: 'Колдун', die: 8, key: 'cha', armor: 1 },
    { name: 'Чародей', die: 6, key: 'cha', armor: 0 }
  ];
  var GUEST_KEY = 'codex_guest_heroes_v1';
  var state = { races: BASE_RACES.slice(), classes: BASE_CLASSES.slice(), heroes: [], editingId: null, user: API.user(), online: API.online() };

  function mod(v) { return Math.floor((v - 10) / 2); }
  function sgn(n) { return (n >= 0 ? '+' : '') + n; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(msg) { var t = $('#cx-toast'); if (!t) return; t.textContent = msg; t.classList.add('is-visible'); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('is-visible'); }, 2800); }
  function guestHeroes() { try { var a = JSON.parse(localStorage.getItem(GUEST_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function saveGuestHeroes(list) { try { localStorage.setItem(GUEST_KEY, JSON.stringify(list)); } catch (e) {} }

  var form = $('#hero-form');
  function fillSelect(sel, arr, placeholder, selectedIdx) {
    sel.innerHTML = (placeholder ? '<option value="">' + placeholder + '</option>' : '') + arr.map(function (x, i) { return '<option value="' + i + '">' + esc(x.name) + (x.custom ? ' · своя' : '') + '</option>'; }).join('');
    if (selectedIdx != null) sel.value = String(selectedIdx);
  }
  function fillSelects() {
    var rIdx = parseInt($('#hero-race').value, 10); if (!isFinite(rIdx) || rIdx < 0) rIdx = 0;
    var cIdx = parseInt($('#hero-cls').value, 10); if (!isFinite(cIdx) || cIdx < 0) cIdx = 0;
    var mVal = $('#hero-multiclass').value;
    fillSelect($('#hero-race'), state.races, null, rIdx);
    fillSelect($('#hero-cls'), state.classes, null, cIdx);
    fillSelect($('#hero-multiclass'), state.classes, 'Без второго класса', mVal === '' ? '' : (isFinite(parseInt(mVal, 10)) ? mVal : ''));
  }

  function buildAbilityInputs(values) {
    var host = $('#hero-abilities');
    host.innerHTML = AB.map(function (a) {
      var v = values && values[a[0]] != null ? values[a[0]] : 10;
      return '<label class="cx-ab-field"><span>' + a[2] + '</span><input type="number" min="3" max="30" value="' + v + '" data-ab="' + a[0] + '" aria-label="' + a[1] + '"><small data-mod="' + a[0] + '">' + sgn(mod(v)) + '</small></label>';
    }).join('');
    $$('#hero-abilities input').forEach(function (inp) {
      inp.addEventListener('input', function () {
        var v = parseInt(inp.value, 10); if (!isFinite(v)) v = 10; v = Math.max(3, Math.min(30, v));
        var m = $('[data-mod="' + inp.getAttribute('data-ab') + '"]'); if (m) m.textContent = sgn(mod(v));
        renderPreview();
      });
    });
  }

  function readForm() {
    var level = Math.max(1, Math.min(20, parseInt(form.elements.level.value, 10) || 1));
    var rIdx = parseInt(form.elements.race.value, 10); if (!isFinite(rIdx) || !state.races[rIdx]) rIdx = 0;
    var cIdx = parseInt(form.elements.cls.value, 10); if (!isFinite(cIdx) || !state.classes[cIdx]) cIdx = 0;
    var mVal = form.elements.multiclass.value;
    var mIdx = mVal === '' ? -1 : parseInt(mVal, 10);
    if (mIdx >= 0 && !state.classes[mIdx]) mIdx = -1;
    if (mIdx === cIdx) mIdx = -1;
    var abilities = {};
    AB.forEach(function (a) { var inp = $('[data-ab="' + a[0] + '"]'); var v = inp ? parseInt(inp.value, 10) : 10; abilities[a[0]] = isFinite(v) ? Math.max(3, Math.min(30, v)) : 10; });
    return {
      name: (form.elements.name.value || '').trim(), race: state.races[rIdx], cls: state.classes[cIdx], multiclass: mIdx >= 0 ? state.classes[mIdx] : null,
      level: level, background: (form.elements.background.value || '').trim(), abilities: abilities,
      skills: (form.elements.skills.value || '').trim(), spells: (form.elements.spells.value || '').trim(), items: (form.elements.items.value || '').trim(), notes: (form.elements.notes.value || '').trim()
    };
  }
  function statsOf(d) {
    var con = mod(d.abilities.con), dex = mod(d.abilities.dex), key = mod(d.abilities[d.cls.key] || 10);
    var prof = 2 + Math.floor((d.level - 1) / 4);
    var hp = Math.max(d.level * 4, (d.cls.die + con) * d.level + (d.multiclass ? 2 * d.level : 0));
    var ac = 10 + dex + (d.cls.armor || 0);
    var init = dex, attack = prof + key + (d.multiclass ? 1 : 0);
    var pp = 10 + mod(d.abilities.wis);
    return { prof: prof, hp: hp, ac: ac, init: init, attack: attack, pp: pp, speed: d.race.speed || 30 };
  }
  function renderPreview() {
    var d = readForm(), s = statsOf(d);
    var host = $('#hero-sheet');
    host.innerHTML =
      '<div class="cx-sheet-head"><h2>' + esc(d.name || 'Имя героя') + '</h2><p>' + esc(d.race.name) + ' · ' + esc(d.cls.name) + (d.multiclass ? ' / ' + esc(d.multiclass.name) : '') + ' · ' + d.level + ' уровень' + (d.background ? ' · ' + esc(d.background) : '') + '</p></div>' +
      '<div class="cx-sheet-vitals">' +
        '<div class="cx-sheet-vital"><span>HP</span><strong>' + s.hp + '</strong></div>' +
        '<div class="cx-sheet-vital"><span>AC</span><strong>' + s.ac + '</strong></div>' +
        '<div class="cx-sheet-vital"><span>Иниц.</span><strong>' + sgn(s.init) + '</strong></div>' +
        '<div class="cx-sheet-vital"><span>Атака</span><strong>' + sgn(s.attack) + '</strong></div>' +
        '<div class="cx-sheet-vital"><span>Мастерство</span><strong>' + sgn(s.prof) + '</strong></div>' +
      '</div>' +
      '<div class="cx-tile-grid" style="grid-template-columns:repeat(6,1fr);gap:6px" aria-label="Характеристики">' +
        AB.map(function (a) { var v = d.abilities[a[0]]; var m = mod(v); return '<div class="cx-sheet-vital" style="padding:7px 2px"><span>' + a[2] + '</span><strong style="font-size:1.15rem">' + v + '</strong><div style="font-size:.76rem;font-weight:700;color:var(--crimson)">' + sgn(m) + '</div></div>'; }).join('') +
      '</div>' +
      '<div class="cx-sheet-block"><h3>Чувства и скорость</h3><p>Скорость ' + s.speed + ' футов · Пассивное Восприятие ' + s.pp + '</p></div>' +
      (d.skills ? '<div class="cx-sheet-block"><h3>Навыки</h3><p>' + esc(d.skills) + '</p></div>' : '') +
      (d.spells ? '<div class="cx-sheet-block"><h3>Заклинания и особенности</h3><p>' + esc(d.spells) + '</p></div>' : '') +
      (d.items ? '<div class="cx-sheet-block"><h3>Снаряжение</h3><p>' + esc(d.items) + '</p></div>' : '') +
      (d.notes ? '<div class="cx-sheet-block"><h3>Заметки</h3><p>' + esc(d.notes) + '</p></div>' : '') +
      '<p class="cx-hint" style="margin:12px 0 0">Расчёт по правилам 5e: HP = (кость хитов + Телосложение) × уровень, AC = 10 + Ловкость + бонус брони класса. Мультикласс добавляет 2 HP за уровень и +1 к атаке.</p>';
  }

  function heroToPayload(d) {
    var s = statsOf(d);
    return {
      name: d.name, level: d.level, race: d.race.name, cls: d.cls.name, multiclass: d.multiclass ? d.multiclass.name : '',
      background: d.background, abilities: d.abilities, hp: s.hp, maxHp: s.hp, ac: s.ac, speed: s.speed,
      skills: d.skills, features: '', items: d.items, spells: d.spells, notes: d.notes
    };
  }

  async function loadContent() {
    try {
      var data = await API.get('/api/content');
      var list = data.items || [];
      state.races = BASE_RACES.concat(list.filter(function (c) { return c.type === 'race'; }).map(function (c) { return { name: c.title, str: +c.data.str || 0, dex: +c.data.dex || 0, con: +c.data.con || 0, int: +c.data.int || 0, wis: +c.data.wis || 0, cha: +c.data.cha || 0, speed: +c.data.speed || 30, custom: true, cid: c.id, desc: c.description }; }));
      state.classes = BASE_CLASSES.concat(list.filter(function (c) { return c.type === 'class'; }).map(function (c) { return { name: c.title, die: Math.max(4, Math.min(20, +c.data.hp || 8)), key: c.data.effect && /cha|харизм/i.test(c.data.effect) ? 'cha' : c.data.effect && /int|интеллект/i.test(c.data.effect) ? 'int' : c.data.effect && /wis|мудр/i.test(c.data.effect) ? 'wis' : c.data.effect && /dex|ловк/i.test(c.data.effect) ? 'dex' : 'str', armor: 1, custom: true, cid: c.id, desc: c.description }; }));
    } catch (e) {}
    fillSelects();
    renderPreview();
  }

  async function loadHeroes() {
    if (state.user && !state.user.guest) {
      try { var data = await API.get('/api/characters'); state.heroes = data.characters || []; } catch (e) { state.heroes = []; if (e.status === 401) { state.user = null; } }
    } else {
      state.heroes = guestHeroes();
    }
    renderHeroes();
  }

  function renderHeroes() {
    var host = $('#hero-list'), count = $('#hero-count');
    var isLogged = !!(state.user && !state.user.guest);
    var isGuest = !!(state.user && state.user.guest);
    var isLocalAcc = isLogged && !!state.user.local;
    if (count) count.textContent = state.heroes.length
      ? (isLogged ? (isLocalAcc ? 'Герои сохраняются в вашем аккаунте (в этом браузере).' : 'Герои сохраняются в аккаунте и доступны с любого устройства.') : (isGuest ? 'Гостевой режим: герои сохраняются в этом браузере.' : 'Это локальные герои: войдите в аккаунт, чтобы они сохранились в профиле.'))
      : (isLogged ? 'У вас пока нет героев — создайте первого.' : (isGuest ? 'Гостевой режим: создайте героя — он сохранится в этом браузере.' : 'Создайте героя — он сохранится в этом браузере. Или войдите в аккаунт.'));
    if (!state.heroes.length) {
      host.innerHTML = '<div class="cx-empty cx-paper" style="grid-column:1/-1"><h2>Пока ни одного героя</h2><p>Заполните форму слева и нажмите «Сохранить героя».</p></div>';
      return;
    }
    host.innerHTML = state.heroes.map(function (h) {
      var sub = h.race + ' · ' + h.cls + (h.multiclass ? ' / ' + h.multiclass : '') + ' · ' + h.level + ' ур.';
      return '<article class="cx-paper cx-hero-card' + (state.editingId === h.id ? ' is-selected' : '') + '" data-id="' + esc(h.id) + '">' +
        '<div class="cx-hero-card-top"><span class="cx-avatar lg">' + esc((h.name || '?').slice(0, 1).toUpperCase()) + '</span><div><h3>' + esc(h.name) + '</h3><p>' + esc(sub) + '</p></div></div>' +
        '<div class="cx-hero-stats"><span class="cx-pill cx-pill-red">HP ' + h.hp + '/' + h.maxHp + '</span><span class="cx-pill cx-pill-gold">AC ' + h.ac + '</span><span class="cx-pill">Атака ' + sgn(heroAttack(h)) + '</span><span class="cx-pill">Скорость ' + (h.speed || 30) + ' ф</span></div>' +
        (h.background ? '<p class="cx-hint" style="margin:0">' + esc(h.background) + '</p>' : '') +
        '<div class="cx-hero-card-actions"><button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" data-edit="' + esc(h.id) + '">Редактировать</button><button type="button" class="cx-btn cx-btn-danger cx-btn-sm" data-del="' + esc(h.id) + '">Удалить</button></div>' +
      '</article>';
    }).join('');
    $$('[data-edit]', host).forEach(function (b) { b.addEventListener('click', function () { startEdit(b.getAttribute('data-edit')); }); });
    $$('[data-del]', host).forEach(function (b) { b.addEventListener('click', function () { deleteHero(b.getAttribute('data-del')); }); });
  }
  function heroAttack(h) {
    var cls = state.classes.filter(function (c) { return c.name === h.cls; })[0] || BASE_CLASSES[0];
    var prof = 2 + Math.floor(((h.level || 1) - 1) / 4);
    return prof + mod((h.abilities && h.abilities[cls.key]) || 10) + (h.multiclass ? 1 : 0);
  }

  function startEdit(id) {
    var h = state.heroes.filter(function (x) { return x.id === id; })[0]; if (!h) return;
    state.editingId = id;
    form.elements.name.value = h.name || '';
    form.elements.level.value = h.level || 1;
    form.elements.background.value = h.background || '';
    form.elements.skills.value = h.skills || '';
    form.elements.spells.value = h.spells || (h.features || '');
    form.elements.items.value = h.items || '';
    form.elements.notes.value = h.notes || '';
    var rIdx = state.races.findIndex(function (r) { return r.name === h.race; });
    var cIdx = state.classes.findIndex(function (c) { return c.name === h.cls; });
    var mIdx = h.multiclass ? state.classes.findIndex(function (c) { return c.name === h.multiclass; }) : -1;
    if (rIdx < 0) { state.races.push({ name: h.race, str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0, speed: 30 }); rIdx = state.races.length - 1; }
    if (cIdx < 0) { state.classes.push({ name: h.cls, die: 8, key: 'str', armor: 1 }); cIdx = state.classes.length - 1; }
    fillSelect($('#hero-race'), state.races, null, rIdx);
    fillSelect($('#hero-cls'), state.classes, null, cIdx);
    fillSelect($('#hero-multiclass'), state.classes, 'Без второго класса', mIdx >= 0 ? mIdx : '');
    buildAbilityInputs(h.abilities || {});
    $('#hero-save').textContent = 'Сохранить изменения';
    $('#hero-msg').textContent = ''; $('#hero-msg').className = 'cx-form-msg';
    renderPreview(); renderHeroes();
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function deleteHero(id) {
    var h = state.heroes.filter(function (x) { return x.id === id; })[0]; if (!h) return;
    if (!confirm('Удалить героя «' + h.name + '»?')) return;
    try {
      if (state.user && !state.user.guest) await API.del('/api/characters/' + encodeURIComponent(id));
      else saveGuestHeroes(guestHeroes().filter(function (x) { return x.id !== id; }));
      if (state.editingId === id) resetForm();
      await loadHeroes(); toast('Герой удалён.');
    } catch (e) { toast(e.message || 'Не удалось удалить героя'); }
  }

  function resetForm() {
    state.editingId = null;
    form.reset();
    form.elements.level.value = '1';
    fillSelect($('#hero-race'), state.races, null, 0);
    fillSelect($('#hero-cls'), state.classes, null, 0);
    fillSelect($('#hero-multiclass'), state.classes, 'Без второго класса', '');
    buildAbilityInputs({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 });
    $('#hero-save').textContent = 'Сохранить героя';
    $('#hero-msg').textContent = ''; $('#hero-msg').className = 'cx-form-msg';
    renderPreview(); renderHeroes();
  }

  function renderGuestNote() {
    var host = $('#cx-guest-note');
    if (!host) return;
    var u = state.user;
    if (u && !u.guest) { host.innerHTML = ''; return; }
    if (u && u.guest) {
      host.innerHTML = '<div class="cx-guest-note"><span>Вы вошли как <strong>гость</strong>: герои сохранятся в этом браузере. Зарегистрируйтесь, чтобы создать аккаунт и хранить героев в нём.</span><a class="cx-btn cx-btn-primary cx-btn-sm" href="' + API.loginUrl('characters.html') + '">Регистрация</a></div>';
      return;
    }
    host.innerHTML = '<div class="cx-guest-note"><span>Можно создать героя прямо сейчас — он сохранится в этом браузере. Или войдите в аккаунт или гостём.</span><a class="cx-btn cx-btn-primary cx-btn-sm" href="' + API.loginUrl('characters.html') + '">Войти или зарегистрироваться</a></div>';
  }

  var initDone = false;
  async function init() {
    renderGuestNote();
    // Значения по умолчанию
    buildAbilityInputs({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 });
    fillSelects();
    renderPreview();
    renderHeroes();
    form.addEventListener('input', function (e) { if (e.target.name !== 'name' && e.target.name !== 'background' && e.target.name !== 'skills' && e.target.name !== 'spells' && e.target.name !== 'items' && e.target.name !== 'notes') renderPreview(); else renderPreview(); });
    form.addEventListener('change', renderPreview);
    $('#hero-roll').addEventListener('click', function () {
      var r = readForm().race;
      var vals = {};
      AB.forEach(function (a) { var d = [0, 0, 0, 0].map(function () { return 1 + Math.floor(Math.random() * 6); }); d.sort(function (x, y) { return x - y; }); d.shift(); vals[a[0]] = d.reduce(function (x, y) { return x + y; }, 0) + (r[a[0]] || 0); });
      buildAbilityInputs(vals); renderPreview();
    });
    $('#hero-pointbuy').addEventListener('click', function () {
      var r = readForm().race;
      var base = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
      var vals = {}; AB.forEach(function (a) { vals[a[0]] = base[a[0]] + (r[a[0]] || 0); });
      buildAbilityInputs(vals); renderPreview();
    });
    $('#hero-reset-abi').addEventListener('click', function () { buildAbilityInputs({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }); renderPreview(); });
    $('#hero-clear').addEventListener('click', resetForm);
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var msg = $('#hero-msg'); msg.className = 'cx-form-msg'; msg.textContent = '';
      var d = readForm();
      if (d.name.length < 2) { msg.textContent = 'Введите имя героя — минимум 2 символа.'; form.elements.name.focus(); return; }
      var payload = heroToPayload(d);
      var btn = $('#hero-save'); btn.disabled = true;
      try {
        if (state.user && !state.user.guest) {
          if (state.editingId) await API.put('/api/characters/' + encodeURIComponent(state.editingId), payload);
          else await API.post('/api/characters', payload);
        } else {
          var list = guestHeroes();
          if (state.editingId) {
            var i = list.findIndex(function (x) { return x.id === state.editingId; });
            if (i >= 0) list[i] = Object.assign(list[i], payload, { updatedAt: Date.now() });
          } else {
            list.push(Object.assign({ id: 'guest_' + Date.now().toString(36), ownerName: (state.user && state.user.displayName) || 'Гость', createdAt: Date.now() }, payload));
          }
          saveGuestHeroes(list);
        }
        var wasEdit = !!state.editingId;
        resetForm(); await loadHeroes();
        msg.className = 'cx-form-msg ok'; msg.textContent = wasEdit ? 'Изменения сохранены.' : 'Герой сохранён.';
        toast(wasEdit ? 'Герой обновлён.' : 'Герой сохранён.');
      } catch (err) {
        msg.textContent = err.message || 'Не удалось сохранить героя.';
        if (err.status === 401) { state.user = null; renderGuestNote(); }
      } finally { btn.disabled = false; }
    });
    await loadContent();
    await loadHeroes();
    initDone = true;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
