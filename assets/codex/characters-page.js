(function () {
  'use strict';
  var API = window.CX_API;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var AB = [['str', 'Сила', 'СИЛ'], ['dex', 'Ловкость', 'ЛОВ'], ['con', 'Телосложение', 'ВЫН'], ['int', 'Интеллект', 'ИНТ'], ['wis', 'Мудрость', 'МДР'], ['cha', 'Харизма', 'ХАР']];
  var AB_LABEL = { str: 'Сила', dex: 'Ловкость', con: 'Телосложение', int: 'Интеллект', wis: 'Мудрость', cha: 'Харизма' };
  var AB_GEN = { str: 'Силы', dex: 'Ловкости', con: 'Телосложения', int: 'Интеллекта', wis: 'Мудрости', cha: 'Харизмы' };
  var B = window.CODEX_BUILDER || { races: [], classes: [], skills: [], spells: [], items: [] };
  var SUBCLASS_SPELLS = (window.CX_SUBCLASS_SPELLS && window.CX_SUBCLASS_SPELLS.subclasses) || {};
  var GUEST_KEY = 'codex_guest_heroes_v1';
  var LIMIT = { skills: 600, spells: 2000, items: 1500 };
  var LIMIT_LABEL = { skills: 'навыков', spells: 'заклинаний', items: 'снаряжения' };
  var LEGACY_RACES = {
    'Высший эльф': { race: 'Эльф', sub: 'Высший эльф' }, 'Лесной эльф': { race: 'Эльф', sub: 'Лесной эльф' },
    'Тёмный эльф': { race: 'Эльф', sub: 'Тёмный эльф (дроу)' }, 'Холмовой дварф': { race: 'Дварф' },
    'Горный дварф': { race: 'Дварф' }, 'Коренастый полурослик': { race: 'Полурослик', sub: 'Коренастый' }
  };
  var state = {
    races: (B.races || []).slice(), classes: (B.classes || []).slice(), skills: (B.skills || []).slice(),
    spells: (B.spells || []).slice(), items: (B.items || []).slice(), spellMap: {}, itemMap: {},
    heroes: [], editingId: null, user: API.user(), online: API.online(),
    sel: { skills: {}, spells: [], items: [] },
    sp: { q: '', cls: '', lvl: '', only: true }, it: { q: '', type: '', rar: '' }
  };
  (function mergeEquipmentCatalog() {
    var cat = window.CX_EQUIPMENT || []; if (!cat.length) return;
    var have = {};
    state.items.forEach(function (it) { have[String(it.name || '').toLowerCase()] = true; });
    cat.forEach(function (it) {
      var nm = String(it && it.n || '').trim(); if (!nm) return;
      var key = nm.toLowerCase(); if (have[key]) return;
      have[key] = true;
      state.items.push({ name: nm, en: '', type: it.t || 'Снаряжение', rarity: it.r || 'обычный', src: it.s || '', hb: !!it.hb, pack: false, desc: it.d || '' });
    });
  })();
  (function mergeSubclassExtraSpells() {
    var extra = (window.CX_SUBCLASS_SPELLS && window.CX_SUBCLASS_SPELLS.extraSpells) || [];
    if (!extra.length) return;
    var have = {};
    state.spells.forEach(function (sp) { have[String(sp.name || '').toLowerCase()] = true; });
    extra.forEach(function (sp) {
      var nm = String(sp && sp.n || '').trim(); if (!nm) return;
      var key = nm.toLowerCase(); if (have[key]) return;
      have[key] = true;
      state.spells.push({ name: nm, en: sp.e || '', level: sp.l == null ? null : +sp.l, school: sp.school || '', classes: [], src: sp.hb ? 'HB' : 'dnd.su', hb: !!sp.hb, pack: false, subExtra: true, desc: sp.desc || '' });
    });
  })();

  function mod(v) { return Math.floor((v - 10) / 2); }
  function sgn(n) { return (n >= 0 ? '+' : '') + n; }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(msg) { var t = $('#cx-toast'); if (!t) return; t.textContent = msg; t.classList.add('is-visible'); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('is-visible'); }, 2800); }
  function guestHeroes() { try { var a = JSON.parse(localStorage.getItem(GUEST_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function saveGuestHeroes(list) { try { localStorage.setItem(GUEST_KEY, JSON.stringify(list)); } catch (e) {} }
  function splitList(s) { return String(s || '').split(/[,;]+/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function bonusText(bonus, flex) {
    var parts = AB.filter(function (a) { return bonus && +bonus[a[0]]; }).map(function (a) { return AB_LABEL[a[0]] + ' +' + bonus[a[0]]; });
    if (flex) parts.push('гибкий бонус: распределите +2/+1 (или +1/+1/+1) по выбору');
    return parts.join(', ');
  }

  var form = $('#hero-form');
  function raceAt() { var i = parseInt(form.elements.race.value, 10); return state.races[isFinite(i) ? i : 0] || state.races[0] || null; }
  function subAt() { var r = raceAt(); var subs = (r && r.subs) || []; var v = form.elements.subrace.value; if (v === '' || !subs[parseInt(v, 10)]) return null; return subs[parseInt(v, 10)]; }
  function classAt(sel) { var i = parseInt(sel.value, 10); return state.classes[isFinite(i) ? i : 0] || state.classes[0] || null; }
  var SUB_GROUP_LABEL = { official: 'Официальный', ua: 'Unearthed Arcana', hb: 'Homebrew' };
  var SUB_GROUP_ORDER = ['official', 'ua', 'hb'];
  function classSubAt() {
    var c = classAt(form.elements.cls), subs = (c && c.subs) || [];
    var v = form.elements.subclass ? form.elements.subclass.value : '';
    if (!v) return null;
    return subs.filter(function (x) { return x.name === v; })[0] || null;
  }
  function subclassKeyNow() {
    var c = classAt(form.elements.cls), sub = classSubAt();
    return (c && c.name && sub && sub.name) ? (c.name + '|' + sub.name) : '';
  }
  function subclassGroupsNow() {
    var k = subclassKeyNow();
    return (k && SUBCLASS_SPELLS[k]) ? SUBCLASS_SPELLS[k] : [];
  }
  function subclassSpellSetNow() {
    var set = {}, groups = subclassGroupsNow();
    groups.forEach(function (g) { (g.s || []).forEach(function (sp) { if (sp && sp.n) set[String(sp.n).toLowerCase()] = true; }); });
    return set;
  }
  function isSubclassSpell(sp) {
    if (!sp || !sp.name) return false;
    return !!subclassSpellSetNow()[String(sp.name).toLowerCase()];
  }
  function subSpellMeta(sp) {
    var bits = [];
    if (sp.l === 0) bits.push('заговор'); else if (sp.l != null) bits.push(sp.l + ' ур.');
    if (sp.u != null && (sp.l == null || +sp.u !== +sp.l)) bits.push('с ' + sp.u + '-го ур. класса');
    return bits.join(' · ') || 'уровень не указан';
  }
  function totalBonus() {
    var out = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }, r = raceAt(), s = subAt();
    [r, s].forEach(function (x) { if (x && x.bonus) AB.forEach(function (a) { out[a[0]] += (+x.bonus[a[0]] || 0); }); });
    return out;
  }

  /* ---------- Правила D&D 5e: лимиты навыков и заклинаний ---------- */
  var SKILL_BG_BONUS = 2; // предыстория даёт 2 владения навыками (PHB 2014)
  function currentMulticlass() {
    var mVal = form.elements.multiclass.value, mIdx = mVal === '' ? -1 : parseInt(mVal, 10);
    return mIdx >= 0 ? (state.classes[mIdx] || null) : null;
  }
  function currentSkillLimit() {
    var cls = classAt(form.elements.cls) || {};
    var r = cls.skillRule || null;
    var mcCls = currentMulticlass();
    var mc = (mcCls && mcCls.skillRule && mcCls.skillRule.mc) ? mcCls.skillRule.mc : 0;
    var count = r ? r.count : 2;
    return { classCount: count, bg: SKILL_BG_BONUS, mc: mc, total: count + SKILL_BG_BONUS + mc, pool: r ? r.pool : null };
  }
  function spellLimitsFor(cls, level, abilities) {
    var rule = cls && cls.spellRule;
    if (!rule) return null;
    var lv = Math.max(1, Math.min(20, level || 1));
    var out = { kind: rule.kind, cantrips: 0, leveled: 0, maxLevel: 0, ability: rule.ability || null, half: !!rule.half, level: lv };
    if (rule.kind === 'none') return out;
    out.cantrips = rule.cantrips ? (+rule.cantrips[lv] || 0) : 0;
    out.maxLevel = rule.maxLevel ? (+rule.maxLevel[lv] || 0) : 0;
    if (rule.kind === 'known') out.leveled = rule.known ? (+rule.known[lv] || 0) : 0;
    else if (rule.kind === 'prepared') {
      var m = mod((abilities && abilities[rule.ability]) || 10);
      out.leveled = rule.half ? Math.max(1, m + Math.floor(lv / 2)) : Math.max(1, m + lv);
    }
    if (out.maxLevel <= 0) out.leveled = 0;
    return out;
  }
  function spellLimitsNow() {
    var cls = classAt(form.elements.cls) || {};
    var level = Math.max(1, Math.min(20, parseInt(form.elements.level.value, 10) || 1));
    var bon = totalBonus(), abs = {};
    AB.forEach(function (a) {
      var inp = $('[data-ab="' + a[0] + '"]'); var v = inp ? parseInt(inp.value, 10) : 10; if (!isFinite(v)) v = 10;
      abs[a[0]] = Math.max(1, Math.min(30, Math.max(3, Math.min(30, v)) + (bon[a[0]] || 0)));
    });
    return spellLimitsFor(cls, level, abs);
  }
  function currentClassSpellKey() {
    var cls = classAt(form.elements.cls);
    if (!cls) return null;
    var k = String(cls.name || '').toLowerCase();
    return (state.spellClassKeys && state.spellClassKeys[k]) ? k : null;
  }
  function spellInClassList(sp, key) {
    if (!key) return true;
    if (!sp.classes || !sp.classes.length) return true;
    return sp.classes.indexOf(key) >= 0;
  }
  function selectedSpellStats(lim) {
    var cant = 0, lvl = 0, over = 0, subSet = subclassSpellSetNow();
    state.sel.spells.forEach(function (n) {
      if (subSet[String(n || '').toLowerCase()]) return;
      var sp = state.spellMap[n]; if (!sp) return;
      if (sp.level === 0) cant++; else { lvl++; if (lim && sp.level > lim.maxLevel) over++; }
    });
    return { cantrips: cant, leveled: lvl, overLevel: over };
  }
  function spellFormulaText(lim) {
    if (!lim || lim.kind !== 'prepared') return 'известные заклинания по таблице класса';
    var gen = AB_GEN[lim.ability] || 'характеристики';
    return lim.half ? 'подготовка = модификатор ' + gen + ' + половина уровня (мин. 1)' : 'подготовка = модификатор ' + gen + ' + уровень (мин. 1)';
  }
  function canAddSpell(sp, lim, st) {
    if (isSubclassSpell(sp)) return { ok: true };
    lim = lim || spellLimitsNow();
    if (!lim) return { ok: true };
    if (lim.kind === 'none') return { ok: false, msg: 'Базовый класс не владеет заклинаниями по правилам. Заклинания подкласса или расы запишите в поле «Другие заклинания и особенности».' };
    st = st || selectedSpellStats(lim);
    var lv = lim.level;
    if (sp.level === 0) {
      if (lim.cantrips <= 0) return { ok: false, msg: 'На ' + lv + ' ур. у класса «' + (classAt(form.elements.cls) || {}).name + '» нет заговоров.' };
      if (st.cantrips >= lim.cantrips) return { ok: false, msg: 'Лимит заговоров: ' + lim.cantrips + ' (по таблице класса на ' + lv + ' ур.). Снимите другой заговор.' };
      return { ok: true };
    }
    if (lim.maxLevel <= 0) return { ok: false, msg: 'На ' + lv + ' ур. у класса ещё нет ячеек заклинаний — заклинания 1-го уровня и выше недоступны.' };
    if (sp.level > lim.maxLevel) return { ok: false, msg: 'На ' + lv + ' ур. доступны заклинания не выше ' + lim.maxLevel + '-го уровня. Выберите заклинание меньшего уровня.' };
    if (st.leveled >= lim.leveled) return { ok: false, msg: 'Лимит заклинаний: ' + lim.leveled + ' на ' + lv + ' ур. (' + spellFormulaText(lim) + '). Снимите другое заклинание.' };
    return { ok: true };
  }
  function updateSkillLimit() {
    var host = $('#skill-limit'); if (!host) return;
    var lim = currentSkillLimit(), chosen = selectedSkillNames();
    var outPool = lim.pool ? chosen.filter(function (n) { return lim.pool.indexOf(n) < 0; }).length : 0;
    var over = chosen.length > lim.total || (lim.pool && outPool > lim.bg + lim.mc);
    host.innerHTML = 'Выбрано навыков: <strong' + (over ? ' class="cx-over"' : '') + '>' + chosen.length + ' из ' + lim.total + '</strong>' +
      ' · класс даёт ' + lim.classCount + (lim.pool ? ' (из списка класса)' : ' (любые)') + ' · предыстория +' + lim.bg + (lim.mc ? ' · мультикласс +' + lim.mc : '') +
      (lim.pool ? '<br>Навыки класса: ' + esc(lim.pool.join(', ')) + '. Навыки вне списка (до ' + (lim.bg + lim.mc) + ') считаются полученными от предыстории.' : '') +
      (over ? '<br><strong class="cx-over">Лимит превышен — снимите лишние навыки.</strong>' : '');
  }
  function updateSpellLimit() {
    var host = $('#sp-limit'); if (!host) return;
    var lim = spellLimitsNow(), cls = classAt(form.elements.cls) || {};
    if (!lim) { host.innerHTML = 'Для класса «' + esc(cls.name || '') + '» нет таблицы заклинаний в кодексе — лимит по количеству не применяется, сверьтесь с описанием класса.'; return; }
    if (lim.kind === 'none') { host.innerHTML = '<strong>Заклинания:</strong> базовый класс не владеет заклинаниями по правилам — заклинания подкласса доступны в блоке «Заклинания подкласса» ниже (не входят в лимит), расовые и прочие особенности запишите в поле «Другие заклинания и особенности».'; return; }
    var st = selectedSpellStats(lim);
    var over = st.cantrips > lim.cantrips || st.leveled > lim.leveled || st.overLevel > 0;
    host.innerHTML = 'Заговоры: <strong' + (st.cantrips > lim.cantrips ? ' class="cx-over"' : '') + '>' + st.cantrips + ' из ' + lim.cantrips + '</strong> · Заклинания: <strong' + (st.leveled > lim.leveled ? ' class="cx-over"' : '') + '>' + st.leveled + ' из ' + lim.leveled + '</strong> · макс. уровень: ' + lim.maxLevel +
      ' <span class="cx-hint">(' + esc(spellFormulaText(lim)) + ', ' + lim.level + ' ур.)</span>' +
      (over ? '<br><strong class="cx-over">Лимит превышен — снимите лишние заклинания (или измените уровень/характеристики).</strong>' : '');
  }

  /* ---------- Селекты ---------- */
  function optionGroups(list, labelOf, selected) {
    var groups = [['Официальные', []], ['Homebrew', []], ['Кастомный набор', []], ['Свои записи', []]];
    list.forEach(function (x, i) {
      var g = x.hb ? 1 : (x.pack ? 2 : (x.custom ? 3 : 0));
      groups[g][1].push('<option value="' + i + '"' + (String(selected) === String(i) ? ' selected' : '') + '>' + esc(labelOf(x)) + '</option>');
    });
    return groups.filter(function (g) { return g[1].length; }).map(function (g) { return '<optgroup label="' + esc(g[0] + ' (' + g[1].length + ')') + '">' + g[1].join('') + '</optgroup>'; }).join('');
  }
  function fillRaceSelect() {
    var sel = $('#hero-race'), prev = sel.value;
    sel.innerHTML = optionGroups(state.races, function (r) { return r.name; }, prev);
    if (prev !== '' && state.races[parseInt(prev, 10)]) sel.value = prev; else sel.value = '0';
  }
  function fillSubraces(selectedName) {
    var sel = $('#hero-subrace'), r = raceAt(), subs = (r && r.subs) || [];
    if (!subs.length) { sel.innerHTML = '<option value="">— у этой расы нет подрас —</option>'; sel.disabled = true; return; }
    sel.disabled = false;
    sel.innerHTML = '<option value="">Без подрасы (базовая раса)</option>' + subs.map(function (x, i) { return '<option value="' + i + '">' + esc(x.name) + '</option>'; }).join('');
    if (selectedName) { var idx = subs.findIndex(function (x) { return x.name === selectedName; }); if (idx >= 0) sel.value = String(idx); }
  }
  function fillSubclasses(selectedName) {
    var sel = $('#hero-subclass'), c = classAt(form.elements.cls), subs = (c && c.subs) || [];
    if (!subs.length) {
      sel.innerHTML = '<option value="">— у этого класса нет подклассов в кодексе —</option>';
      sel.disabled = true; sel.value = ''; return;
    }
    sel.disabled = false;
    var groups = { official: [], ua: [], hb: [] };
    subs.forEach(function (x) {
      var g = groups[x.group] ? x.group : 'official';
      groups[g].push('<option value="' + esc(x.name) + '">' + esc(x.name) + (x.lvl > 1 ? ' (с ' + x.lvl + '-го ур.)' : '') + '</option>');
    });
    sel.innerHTML = '<option value="">Без подкласса (выбрать позже)</option>' + SUB_GROUP_ORDER.filter(function (g) { return groups[g].length; }).map(function (g) {
      var label = (g === 'official' ? 'Официальные подклассы' : (g === 'ua' ? 'Unearthed Arcana и неофициальные' : 'Homebrew')) + ' (' + groups[g].length + ')';
      return '<optgroup label="' + esc(label) + '">' + groups[g].join('') + '</optgroup>';
    }).join('');
    if (selectedName && subs.some(function (x) { return x.name === selectedName; })) sel.value = selectedName;
    else sel.value = '';
  }
  function fillClassSelects() {
    var sel = $('#hero-cls'), prev = sel.value;
    sel.innerHTML = optionGroups(state.classes, function (c) { return c.name; }, prev);
    if (prev !== '' && state.classes[parseInt(prev, 10)]) sel.value = prev; else sel.value = '0';
    var m = $('#hero-multiclass'), prevM = m.value;
    m.innerHTML = '<option value="">Без второго класса</option>' + optionGroups(state.classes, function (c) { return c.name; }, prevM);
    if (prevM !== '' && state.classes[parseInt(prevM, 10)]) m.value = prevM; else m.value = '';
    fillSubclasses();
  }

  /* ---------- Информация о расе / подрасе / классе ---------- */
  function infoTags(r) {
    var tags = [];
    if (r.speed) tags.push('<span class="cx-pill">Скорость ' + r.speed + ' ф</span>');
    if (r.size) tags.push('<span class="cx-pill">Размер: ' + esc(r.size.toLowerCase()) + '</span>');
    var bt = bonusText(r.bonus, r.flex);
    if (bt) tags.push('<span class="cx-pill cx-pill-teal">' + esc(bt) + '</span>');
    if (!bt) tags.push('<span class="cx-pill">Бонусы характеристик не указаны</span>');
    return '<div class="cx-info-tags">' + tags.join('') + '</div>';
  }
  function sourcePill(r) {
    if (r.pack) return '<span class="cx-pill cx-pill-custom">Кастом</span>';
    if (r.hb) return '<span class="cx-pill cx-pill-hb">Homebrew</span>';
    if (r.custom) return '<span class="cx-pill cx-pill-gold">Своя запись</span>';
    return '<span class="cx-pill cx-pill-gold">Официальная</span>';
  }
  function renderRaceInfo() {
    var host = $('#hero-race-info'); if (!host) return;
    var r = raceAt(); if (!r) { host.innerHTML = ''; return; }
    var html = '<div class="cx-info-head"><strong>' + esc(r.name) + '</strong>' + (r.en ? ' <span class="cx-hint">[' + esc(r.en) + ']</span>' : '') + ' ' + sourcePill(r) + (r.src ? ' <span class="cx-hint">' + esc(r.src) + '</span>' : '') + '</div>' + infoTags(r) +
      (r.abilityText ? '<p class="cx-info-line"><strong>Увеличение характеристик.</strong> ' + esc(r.abilityText) + '</p>' : '') +
      (r.text ? '<details class="cx-details"><summary>Описание расы из кодекса (' + r.text.length.toLocaleString('ru-RU') + ' симв.)</summary><div class="cx-info-text">' + esc(r.text) + '</div></details>' : '');
    var s = subAt();
    if (s) {
      html += '<div class="cx-info-sub"><div class="cx-info-head"><strong>Подраса: ' + esc(s.name) + '</strong></div>' + infoTags(s) +
        (s.abilityText ? '<p class="cx-info-line"><strong>Увеличение характеристик.</strong> ' + esc(s.abilityText) + '</p>' : '') +
        (s.text ? '<details class="cx-details"><summary>Описание подрасы</summary><div class="cx-info-text">' + esc(s.text) + '</div></details>' : '') + '</div>';
    } else if (r.subs && r.subs.length) {
      html += '<p class="cx-hint" style="margin:6px 0 0">У расы есть подрасы: выберите подходящую в списке «Подраса» — её бонусы и описание появятся здесь.</p>';
    }
    host.innerHTML = html;
    renderAbilityBonuses();
  }
  function findClassByName(name) { return state.classes.filter(function (c) { return c.name === name; })[0] || null; }
  function renderClassInfo() {
    var host = $('#hero-class-info'); if (!host) return;
    var c = classAt(form.elements.cls); if (!c) { host.innerHTML = ''; return; }
    var tags = [];
    if (c.die) tags.push('<span class="cx-pill cx-pill-red">Кость хитов к' + c.die + '</span>');
    if (c.key) tags.push('<span class="cx-pill cx-pill-teal">Основная характеристика: ' + esc(AB_LABEL[c.key] || c.key) + '</span>');
    if (c.saves) tags.push('<span class="cx-pill">Спасброски: ' + esc(c.saves) + '</span>');
    if (c.armor) tags.push('<span class="cx-pill">Бонус брони класса: +' + c.armor + '</span>');
    if (c.skillRule) tags.push('<span class="cx-pill">Навыки: ' + c.skillRule.count + (c.skillRule.pool ? ' из списка класса' : ' любых') + '</span>');
    if (c.spellRule) {
      if (c.spellRule.kind === 'none') tags.push('<span class="cx-pill">Без заклинаний (базовый класс)</span>');
      else if (c.spellRule.kind === 'known') tags.push('<span class="cx-pill cx-pill-teal">Заклинания: известные по таблице класса</span>');
      else if (c.spellRule.kind === 'prepared') tags.push('<span class="cx-pill cx-pill-teal">Заклинания: подготовка (мод. ' + esc(AB_GEN[c.spellRule.ability] || '') + (c.spellRule.half ? ' + половина уровня)' : ' + уровень)') + '</span>');
    } else tags.push('<span class="cx-pill">Заклинания: нет таблицы в кодексе</span>');
    var html = '<div class="cx-info-head"><strong>' + esc(c.name) + '</strong>' + (c.en ? ' <span class="cx-hint">[' + esc(c.en) + ']</span>' : '') + ' ' + sourcePill(c) + (c.src ? ' <span class="cx-hint">' + esc(c.src) + '</span>' : '') + '</div><div class="cx-info-tags">' + tags.join('') + '</div>' +
      (c.text ? '<details class="cx-details"><summary>Описание класса из кодекса</summary><div class="cx-info-text">' + esc(c.text) + '</div></details>' : '');
    var subs = c.subs || [], sub = classSubAt();
    if (sub) {
      var lv = Math.max(1, Math.min(20, parseInt(form.elements.level.value, 10) || 1));
      var subPill = sub.group === 'hb' ? '<span class="cx-pill cx-pill-hb">Homebrew</span>' : (sub.group === 'ua' ? '<span class="cx-pill cx-pill-gold">Unearthed Arcana</span>' : '<span class="cx-pill cx-pill-gold">Официальный</span>');
      html += '<div class="cx-info-sub"><div class="cx-info-head"><strong>Подкласс: ' + esc(sub.name) + '</strong> ' + subPill + ' <span class="cx-pill">Выбирается на ' + sub.lvl + '-м уровне</span>' + (sub.src ? ' <span class="cx-hint">' + esc(sub.src) + '</span>' : '') + '</div>' +
        (lv < sub.lvl ? '<p class="cx-hint" style="margin:4px 0 0">Сейчас уровень героя ' + lv + ' — подкласс откроется на ' + sub.lvl + '-м уровне (можно выбрать заранее).</p>' : '') +
        (sub.desc ? '<p class="cx-info-line">' + esc(sub.desc) + '</p>' : '') +
        (sub.text ? '<details class="cx-details"><summary>Описание подкласса из кодекса (' + sub.text.length.toLocaleString('ru-RU') + ' симв.)</summary><div class="cx-info-text">' + esc(sub.text) + '</div></details>' : '') + '</div>';
    } else if (subs.length) {
      var nums = subs.filter(function (x) { return x.lvl; }).map(function (x) { return x.lvl; });
      var firstLvl = nums.length ? Math.min.apply(null, nums) : 3;
      html += '<p class="cx-hint" style="margin:8px 0 0">У класса есть подклассы (' + subs.length + '), обычно выбираются на ' + firstLvl + '-м уровне — выберите подходящий в списке «Подкласс», его описание появится здесь.</p>';
    } else {
      html += '<p class="cx-hint" style="margin:8px 0 0">У этого класса нет подклассов в кодексе (для самодельных классов подкласс можно описать в «Других заклинаниях и особенностях»).</p>';
    }
    host.innerHTML = html;
    renderSubclassSpells();
  }

  /* ---------- Навыки ---------- */
  function renderSkills() {
    var host = $('#hero-skills'); if (!host) return;
    var lim = currentSkillLimit(), pool = lim.pool;
    host.innerHTML = state.skills.map(function (sk) {
      var name = sk[0], key = sk[1], inPool = !!(pool && pool.indexOf(name) >= 0);
      return '<label class="cx-skill-chk' + (inPool ? ' is-pool' : '') + '"' + (inPool ? ' title="Навык из списка класса"' : '') + '><input type="checkbox" data-skill="' + esc(name) + '"' + (state.sel.skills[name] ? ' checked' : '') + '><span>' + esc(name) + ' <small>' + esc((AB_LABEL[key] || '').slice(0, 3).toUpperCase()) + (inPool ? ' · класс' : '') + '</small></span></label>';
    }).join('');
  }
  function selectedSkillNames() { return state.skills.filter(function (sk) { return state.sel.skills[sk[0]]; }).map(function (sk) { return sk[0]; }); }
  function skillKey(name) { var sk = state.skills.filter(function (s) { return s[0] === name; })[0]; return sk ? sk[1] : 'str'; }

  /* ---------- Характеристики ---------- */
  function buildAbilityInputs(values) {
    var host = $('#hero-abilities');
    host.innerHTML = AB.map(function (a) {
      var v = values && values[a[0]] != null ? values[a[0]] : 10;
      return '<label class="cx-ab-field"><span>' + a[2] + '</span><input type="number" min="3" max="30" value="' + v + '" data-ab="' + a[0] + '" aria-label="' + a[1] + ' (без бонусов расы)"><small data-mod="' + a[0] + '">' + sgn(mod(v)) + '</small><em class="cx-ab-bonus" data-bonus="' + a[0] + '"></em></label>';
    }).join('');
    $$('#hero-abilities input').forEach(function (inp) {
      inp.addEventListener('input', function () {
        var v = parseInt(inp.value, 10); if (!isFinite(v)) v = 10; v = Math.max(3, Math.min(30, v));
        var m = $('[data-mod="' + inp.getAttribute('data-ab') + '"]'); if (m) m.textContent = sgn(mod(v));
        renderPreview();
      });
    });
    renderAbilityBonuses();
  }
  function renderAbilityBonuses() {
    var bon = totalBonus();
    AB.forEach(function (a) {
      var el = $('[data-bonus="' + a[0] + '"]'); if (!el) return;
      el.textContent = bon[a[0]] ? '+' + bon[a[0]] : '';
      el.title = bon[a[0]] ? 'Бонус расы и подрасы к характеристике' : '';
    });
  }

  /* ---------- Заклинания: фильтры и список ---------- */
  function spellMeta(sp) {
    var lv = sp.level === 0 ? 'Заговор' : (sp.level != null ? sp.level + ' ур.' : '');
    var bits = [lv, sp.school].filter(Boolean);
    if (sp.classes && sp.classes.length) bits.push(sp.classes.map(cap).join(', '));
    return bits.join(' · ');
  }
  function fillSpellFilters() {
    var clsSel = $('#sp-class'), cur = clsSel.value, set = {};
    state.spells.forEach(function (s) { (s.classes || []).forEach(function (c) { if (c) set[c] = 1; }); });
    var names = Object.keys(set).sort();
    clsSel.innerHTML = '<option value="">Все классы</option>' + names.map(function (c) { return '<option value="' + esc(c) + '">' + esc(cap(c)) + '</option>'; }).join('');
    if (cur && set[cur]) clsSel.value = cur;
    var lvlSel = $('#sp-level');
    if (!lvlSel.options.length) {
      lvlSel.innerHTML = '<option value="">Все уровни</option><option value="0">Заговоры (0)</option>' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) { return '<option value="' + n + '">' + n + ' уровень</option>'; }).join('');
    }
    lvlSel.value = state.sp.lvl; clsSel.value = state.sp.cls;
  }
  function filteredSpells() {
    var q = state.sp.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    var lim = state.sp.only ? spellLimitsNow() : null;
    var key = state.sp.only ? currentClassSpellKey() : null;
    var subSet = subclassSpellSetNow();
    return state.spells.filter(function (s) {
      if (state.sp.lvl !== '' && String(s.level) !== state.sp.lvl) return false;
      var isSub = !!subSet[String(s.name || '').toLowerCase()];
      if (state.sp.cls && (s.classes || []).indexOf(state.sp.cls) < 0 && !isSub) return false;
      if (state.sp.only && lim && !isSub) {
        if (lim.kind === 'none') return false;
        if (s.level === 0) { if (lim.cantrips <= 0) return false; }
        else if (lim.maxLevel <= 0 || s.level > lim.maxLevel) return false;
        if (!spellInClassList(s, key)) return false;
      }
      for (var i = 0; i < q.length; i++) { if ((s._q || '').indexOf(q[i]) < 0) return false; }
      return true;
    });
  }
  function renderSpellResults() {
    var host = $('#sp-results'); if (!host) return;
    var list = filteredSpells(), shown = list.slice(0, 80), countEl = $('#sp-count');
    var lim = spellLimitsNow(), st = selectedSpellStats(lim), key = currentClassSpellKey();
    var subSet = subclassSpellSetNow();
    var headerNote = '';
    if (state.sp.only && lim) {
      if (lim.kind === 'none') headerNote = 'Класс не владеет заклинаниями — показаны заклинания подкласса (если они есть) или снимите галочку «Только доступные», чтобы увидеть все заклинания.';
      else if (lim.maxLevel <= 0 && lim.cantrips <= 0) headerNote = 'На ' + lim.level + ' ур. у класса ещё нет доступных заклинаний по таблице — заклинания подкласса доступны в блоке «Заклинания подкласса» ниже.';
      else headerNote = 'Доступно на ' + lim.level + ' ур.: заговоры — ' + lim.cantrips + ', заклинания до ' + lim.maxLevel + '-го ур. — ' + lim.leveled + ' шт.';
    }
    if (countEl) countEl.textContent = (headerNote ? headerNote + ' · ' : '') + (list.length > shown.length ? 'Показано ' + shown.length + ' из ' + list.length + ' — уточните запрос или фильтры' : 'Найдено: ' + list.length);
    if (!list.length) {
      host.innerHTML = '<p class="cx-hint" style="margin:0;padding:8px">' + (state.sp.only && lim && lim.kind === 'none' ? 'Базовый класс не владеет заклинаниями — доступных заклинаний нет (заклинания подкласса выбираются в отдельном блоке ниже).' : 'Ничего не найдено — измените запрос или фильтры' + (state.sp.only ? ' или снимите галочку «Только доступные».' : '.')) + '</p>';
      return;
    }
    host.innerHTML = shown.map(function (sp) {
      var isSub = !!subSet[String(sp.name || '').toLowerCase()];
      var on = state.sel.spells.indexOf(sp.name) >= 0;
      var chk = on ? { ok: true } : (isSub ? { ok: true } : canAddSpell(sp, lim, st));
      var outOfList = !isSub && key && !spellInClassList(sp, key);
      var act = on ? '✓ Выбрано' : (chk.ok ? '+ Добавить' : 'недоступно');
      return '<button type="button" class="cx-pick-row' + (on ? ' is-picked' : '') + (!on && !chk.ok ? ' is-locked' : '') + '" data-sp="' + esc(sp.name) + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + esc(on ? 'Убрать из выбранных' : (chk.ok ? 'Добавить в список' : chk.msg)) + '">' +
        '<span class="cx-pick-main"><strong>' + esc(sp.name) + (sp.en ? ' <span class="cx-pick-en">' + esc(sp.en) + '</span>' : '') + (isSub ? ' <span class="cx-pill cx-pill-teal">подкласс</span>' : '') + (outOfList ? ' <span class="cx-pill cx-pill-hb">вне списка класса</span>' : '') + '</strong>' +
        '<small>' + esc(spellMeta(sp)) + (sp.hb ? ' · Homebrew' : (sp.pack ? ' · Кастом' : (sp.custom ? ' · Своя запись' : ''))) + '</small>' +
        (sp.desc ? '<em>' + esc(sp.desc) + '</em>' : '') + '</span>' +
        '<span class="cx-pick-act">' + act + '</span></button>';
    }).join('');
  }
  function renderSpellSelected() {
    var host = $('#sp-selected'); if (!host) return;
    if (!state.sel.spells.length) { host.innerHTML = '<p class="cx-hint" style="margin:6px 0 0">Заклинания не выбраны — найдите нужные в списке и нажмите «Добавить».</p>'; return; }
    host.innerHTML = '<div class="cx-picked-head"><span class="cx-hint">Выбрано заклинаний: <strong>' + state.sel.spells.length + '</strong></span><button type="button" class="cx-mini-btn" data-sp-clear="1">Очистить список</button></div>' +
      '<div class="cx-chips">' + state.sel.spells.map(function (n) { return '<button type="button" class="cx-chip cx-picked-chip" data-sp-remove="' + esc(n) + '" title="Убрать из списка">' + esc(n) + ' ×</button>'; }).join('') + '</div>';
  }
  function toggleSpell(name) {
    var i = state.sel.spells.indexOf(name);
    if (i >= 0) state.sel.spells.splice(i, 1);
    else {
      var sp = state.spellMap[name], chk = sp ? canAddSpell(sp) : { ok: true };
      if (!chk.ok) { toast(chk.msg); updateSpellLimit(); return; }
      var key = currentClassSpellKey(), cls = classAt(form.elements.cls);
      if (sp && key && !spellInClassList(sp, key) && !isSubclassSpell(sp)) toast('Заклинание вне списка класса «' + (cls ? cls.name : '') + '»: по правилам его даёт подкласс, раса или другая особенность.');
      state.sel.spells.push(name);
    }
    renderSpellResults(); renderSpellSelected(); renderPreview(); renderSubclassSpells();
  }
  function subGroupChips(g) {
    return (g.s || []).map(function (sp) {
      var on = state.sel.spells.indexOf(sp.n) >= 0;
      var title = (on ? 'Убрать из выбранных' : 'Добавить в выбранные') + (sp.e ? ' · ' + sp.e : '') + ' · ' + subSpellMeta(sp);
      return '<button type="button" class="cx-chip cx-subspell-chip' + (on ? ' is-picked' : '') + '" data-sub-spell="' + esc(sp.n) + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + esc(title) + '">' + esc(sp.n) + ' <small>' + esc(subSpellMeta(sp)) + '</small>' + (on ? ' ×' : '') + '</button>';
    }).join(' ');
  }
  function renderSubclassSpells() {
    var host = $('#subclass-spells'); if (!host) return;
    var sub = classSubAt();
    if (!sub) { host.innerHTML = ''; return; }
    var groups = subclassGroupsNow();
    if (!groups.length) {
      host.innerHTML = '<p class="cx-hint" style="margin:4px 0 0">У подкласса «' + esc(sub.name) + '» нет отдельных заклинаний в кодексе — доступны общие заклинания класса.</p>';
      return;
    }
    var lv = Math.max(1, Math.min(20, parseInt(form.elements.level.value, 10) || 1));
    var total = 0, chosen = 0;
    groups.forEach(function (g) { (g.s || []).forEach(function (sp) { total++; if (state.sel.spells.indexOf(sp.n) >= 0) chosen++; }); });
    var html = '<div class="cx-subspell-head"><strong>Заклинания подкласса «' + esc(sub.name) + '»</strong> <span class="cx-pill cx-pill-teal">' + total + '</span> <span class="cx-hint">выбрано ' + chosen + ' · не входят в лимит класса</span></div>';
    if (lv < (sub.lvl || 1)) html += '<p class="cx-hint" style="margin:2px 0 4px">Подкласс откроется на ' + sub.lvl + '-м уровне; заклинания можно выбрать заранее.</p>';
    if (groups.length === 1) {
      var g = groups[0];
      html += '<div class="cx-subspell-group"><div class="cx-subspell-group-head"><span class="cx-hint">' + esc(g.t || (g.k === 'feature' ? 'Из умений подкласса' : 'Список подкласса')) + '</span> <button type="button" class="cx-mini-btn" data-sub-group="0">Добавить все</button></div><div class="cx-chips">' + subGroupChips(g) + '</div></div>';
    } else {
      groups.forEach(function (g, idx) {
        html += '<details class="cx-details cx-subspell-group"' + (idx === 0 ? ' open' : '') + '><summary>' + esc(g.t || (g.k === 'feature' ? 'Из умений подкласса' : 'Вариант ' + (idx + 1))) + ' <span class="cx-hint">(' + (g.s || []).length + ')</span></summary><div class="cx-subspell-group-body"><p style="margin:4px 0"><button type="button" class="cx-mini-btn" data-sub-group="' + idx + '">Добавить всю группу</button></p><div class="cx-chips">' + subGroupChips(g) + '</div></div></details>';
      });
    }
    host.innerHTML = html;
  }

  /* ---------- Снаряжение: фильтры и список ---------- */
  function itemMeta(it) { return [it.type, it.rarity].filter(Boolean).join(' · '); }
  function fillItemFilters() {
    var typeSel = $('#it-type'), cur = typeSel.value, types = {}, rarSel = $('#it-rarity'), curR = rarSel.value, rars = {};
    state.items.forEach(function (it) { if (it.type) types[it.type] = 1; if (it.rarity) rars[it.rarity] = 1; });
    var tl = Object.keys(types).sort(), rl = Object.keys(rars).sort();
    if (!typeSel.options.length) {
      typeSel.innerHTML = '<option value="">Все типы</option>' + tl.map(function (t) { return '<option value="' + esc(t) + '">' + esc(t) + '</option>'; }).join('');
      rarSel.innerHTML = '<option value="">Любая редкость</option>' + rl.map(function (t) { return '<option value="' + esc(t) + '">' + esc(t) + '</option>'; }).join('');
    }
    typeSel.value = cur && types[cur] ? cur : '';
    rarSel.value = curR && rars[curR] ? curR : '';
    state.it.type = typeSel.value; state.it.rar = rarSel.value;
  }
  function filteredItems() {
    var q = state.it.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return state.items.filter(function (it) {
      if (state.it.type && it.type !== state.it.type) return false;
      if (state.it.rar && it.rarity !== state.it.rar) return false;
      for (var i = 0; i < q.length; i++) { if ((it._q || '').indexOf(q[i]) < 0) return false; }
      return true;
    });
  }
  function renderItemResults() {
    var host = $('#it-results'); if (!host) return;
    var list = filteredItems(), shown = list.slice(0, 80), countEl = $('#it-count');
    if (countEl) countEl.textContent = list.length > shown.length ? 'Показано ' + shown.length + ' из ' + list.length + ' — уточните запрос или фильтры' : 'Найдено: ' + list.length;
    if (!list.length) { host.innerHTML = '<p class="cx-hint" style="margin:0;padding:8px">Ничего не найдено — измените запрос или фильтры.</p>'; return; }
    host.innerHTML = shown.map(function (it) {
      var on = state.sel.items.indexOf(it.name) >= 0;
      return '<button type="button" class="cx-pick-row' + (on ? ' is-picked' : '') + '" data-item="' + esc(it.name) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="cx-pick-main"><strong>' + esc(it.name) + (it.en ? ' <span class="cx-pick-en">' + esc(it.en) + '</span>' : '') + '</strong>' +
        '<small>' + esc(itemMeta(it)) + (it.hb ? ' · Homebrew' : (it.pack ? ' · Кастом' : (it.custom ? ' · Своя запись' : ''))) + '</small>' +
        (it.desc ? '<em>' + esc(it.desc) + '</em>' : '') + '</span>' +
        '<span class="cx-pick-act">' + (on ? '✓ Выбрано' : '+ Добавить') + '</span></button>';
    }).join('');
  }
  function renderItemSelected() {
    var host = $('#it-selected'); if (!host) return;
    if (!state.sel.items.length) { host.innerHTML = '<p class="cx-hint" style="margin:6px 0 0">Снаряжение не выбрано — найдите предметы в списке и нажмите «Добавить».</p>'; return; }
    host.innerHTML = '<div class="cx-picked-head"><span class="cx-hint">Выбрано предметов: <strong>' + state.sel.items.length + '</strong></span><button type="button" class="cx-mini-btn" data-item-clear="1">Очистить список</button></div>' +
      '<div class="cx-chips">' + state.sel.items.map(function (n) { return '<button type="button" class="cx-chip cx-picked-chip" data-item-remove="' + esc(n) + '" title="Убрать из списка">' + esc(n) + ' ×</button>'; }).join('') + '</div>';
  }
  function toggleItem(name) {
    var i = state.sel.items.indexOf(name);
    if (i >= 0) state.sel.items.splice(i, 1); else state.sel.items.push(name);
    renderItemResults(); renderItemSelected(); renderPreview();
  }

  /* ---------- Чтение формы ---------- */
  function readForm() {
    var level = Math.max(1, Math.min(20, parseInt(form.elements.level.value, 10) || 1));
    var race = raceAt() || { name: '' }, sub = subAt();
    var cls = classAt(form.elements.cls) || { name: '', die: 8, key: 'str', armor: 0 };
    var mVal = form.elements.multiclass.value, mIdx = mVal === '' ? -1 : parseInt(mVal, 10);
    if (mIdx >= 0 && !state.classes[mIdx]) mIdx = -1;
    var cIdx = state.classes.indexOf(cls);
    if (mIdx === cIdx) mIdx = -1;
    var base = {}, bon = totalBonus(), abilities = {};
    AB.forEach(function (a) {
      var inp = $('[data-ab="' + a[0] + '"]'); var v = inp ? parseInt(inp.value, 10) : 10;
      base[a[0]] = isFinite(v) ? Math.max(3, Math.min(30, v)) : 10;
      abilities[a[0]] = Math.max(1, Math.min(30, base[a[0]] + (bon[a[0]] || 0)));
    });
    var skills = selectedSkillNames().concat(splitList(form.elements.skillsExtra.value)).join(', ');
    var spells = state.sel.spells.concat(splitList(form.elements.spellsExtra.value)).join(', ');
    var items = state.sel.items.concat(splitList(form.elements.itemsExtra.value)).join(', ');
    return {
      name: (form.elements.name.value || '').trim(), race: race, sub: sub, cls: cls, subclass: classSubAt(), multiclass: mIdx >= 0 ? state.classes[mIdx] : null,
      level: level, background: (form.elements.background.value || '').trim(), base: base, abilities: abilities, bonus: bon,
      flex: !!((race && race.flex) || (sub && sub.flex)),
      skills: skills, spells: spells, items: items, notes: (form.elements.notes.value || '').trim()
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
  function levelLabel(n) { n = +n; return n === 0 ? 'Заговоры' : (isFinite(n) ? n + ' уровень' : 'Прочие'); }
  function renderPreview() {
    var d = readForm(), s = statsOf(d);
    var host = $('#hero-sheet');
    updateSkillLimit(); updateSpellLimit();
    var limSig = spellLimitsNow();
    var sig = [d.cls.name, d.subclass ? d.subclass.name : '', d.level, limSig ? limSig.kind + ':' + limSig.maxLevel + ':' + limSig.cantrips + ':' + limSig.leveled : 'free', currentClassSpellKey() || '', state.sp.q, state.sp.cls, state.sp.lvl, state.sp.only ? 1 : 0].join('|');
    if (sig !== state._spSig) { state._spSig = sig; renderSpellResults(); }
    var raceLine = esc(d.race.name) + (d.sub ? ' (' + esc(d.sub.name) + ')' : '');
    var bonParts = AB.filter(function (a) { return d.bonus[a[0]]; }).map(function (a) { return a[2] + ' ' + d.base[a[0]] + '+' + d.bonus[a[0]] + '=' + d.abilities[a[0]]; });
    var skillsHtml = '';
    var skillNames = selectedSkillNames();
    if (skillNames.length) {
      skillsHtml = '<div class="cx-sheet-block"><h3>Навыки (владения)</h3><div class="cx-sheet-tags">' + skillNames.map(function (n) {
        var val = mod(d.abilities[skillKey(n)] || 10) + s.prof;
        return '<span class="cx-pill" title="Модификатор характеристики + бонус мастерства">' + esc(n) + ' ' + sgn(val) + '</span>';
      }).join('') + '</div></div>';
    }
    var spellsHtml = '';
    if (d.spells) {
      var groups = {}, order = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, -1];
      state.sel.spells.forEach(function (n) { var sp = state.spellMap[n]; var lv = sp && sp.level != null ? +sp.level : -1; (groups[lv] = groups[lv] || []).push(sp ? sp.name + (sp.school ? ' (' + sp.school + ')' : '') : n); });
      var extraSp = splitList(form.elements.spellsExtra.value);
      var lines = order.filter(function (lv) { return groups[lv]; }).map(function (lv) { return '<p><strong>' + esc(levelLabel(lv)) + ':</strong> ' + esc(groups[lv].join(', ')) + '</p>'; });
      if (extraSp.length) lines.push('<p>' + esc(extraSp.join(', ')) + '</p>');
      var limS = spellLimitsNow();
      if (limS && limS.kind !== 'none') {
        var stS = selectedSpellStats(limS);
        lines.push('<p class="cx-hint">Лимит по правилам класса (ур. ' + limS.level + '): заговоры ' + stS.cantrips + '/' + limS.cantrips + ' · заклинания ' + stS.leveled + '/' + limS.leveled + ' · макс. уровень ' + limS.maxLevel + '</p>');
      }
      var subSetS = subclassSpellSetNow(), subChosen = 0;
      state.sel.spells.forEach(function (n) { if (subSetS[String(n || '').toLowerCase()]) subChosen++; });
      if (subChosen) lines.push('<p class="cx-hint">Заклинаний подкласса выбрано: ' + subChosen + ' (не входят в лимит класса).</p>');
      spellsHtml = '<div class="cx-sheet-block"><h3>Заклинания и особенности</h3>' + lines.join('') + '</div>';
    }
    var itemsHtml = '';
    if (d.items) {
      var list = state.sel.items.map(function (n) {
        var it = state.itemMap[n], meta = it ? itemMeta(it) : '';
        return '<span class="cx-pill" title="' + esc(meta) + '">' + esc(n) + '</span>';
      });
      var extraIt = splitList(form.elements.itemsExtra.value);
      itemsHtml = '<div class="cx-sheet-block"><h3>Снаряжение</h3>' + (list.length ? '<div class="cx-sheet-tags">' + list.join('') + '</div>' : '') + (extraIt.length ? '<p>' + esc(extraIt.join(', ')) + '</p>' : '') + '</div>';
    }
    host.innerHTML =
      '<div class="cx-sheet-head"><h2>' + esc(d.name || 'Имя героя') + '</h2><p>' + raceLine + ' · ' + esc(d.cls.name) + (d.subclass ? ' (' + esc(d.subclass.name) + ')' : '') + (d.multiclass ? ' / ' + esc(d.multiclass.name) : '') + ' · ' + d.level + ' уровень' + (d.background ? ' · ' + esc(d.background) : '') + '</p></div>' +
      '<div class="cx-sheet-vitals" style="grid-template-columns:repeat(6,1fr)">' +
        '<div class="cx-sheet-vital"><span>HP</span><strong>' + s.hp + '</strong></div>' +
        '<div class="cx-sheet-vital"><span>AC</span><strong>' + s.ac + '</strong></div>' +
        '<div class="cx-sheet-vital"><span>Иниц.</span><strong>' + sgn(s.init) + '</strong></div>' +
        '<div class="cx-sheet-vital"><span>Атака</span><strong>' + sgn(s.attack) + '</strong></div>' +
        '<div class="cx-sheet-vital"><span>Мастерство</span><strong>' + sgn(s.prof) + '</strong></div>' +
        '<div class="cx-sheet-vital"><span>Скорость</span><strong>' + s.speed + '</strong></div>' +
      '</div>' +
      '<div class="cx-tile-grid" style="grid-template-columns:repeat(6,1fr);gap:6px" aria-label="Характеристики (итог с бонусами расы)">' +
        AB.map(function (a) { var v = d.abilities[a[0]]; var m = mod(v); var b = d.bonus[a[0]] || 0; return '<div class="cx-sheet-vital" style="padding:7px 2px"><span>' + a[2] + '</span><strong style="font-size:1.15rem">' + v + '</strong><div style="font-size:.76rem;font-weight:700;color:var(--crimson)">' + sgn(m) + '</div>' + (b ? '<div style="font-size:.62rem;font-weight:700;color:var(--teal)">' + d.base[a[0]] + '+' + b + '</div>' : '') + '</div>'; }).join('') +
      '</div>' +
      (bonParts.length ? '<p class="cx-hint" style="margin:8px 0 0">Бонусы расы и подрасы: ' + esc(bonParts.join(' · ')) + '</p>' : '') +
      (d.flex ? '<p class="cx-hint" style="margin:4px 0 0">Гибкий бонус расы: распределите +2/+1 (или +1/+1/+1) вручную — итог в клетках выше считается без него.</p>' : '') +
      (d.subclass ? '<div class="cx-sheet-block"><h3>Подкласс: ' + esc(d.subclass.name) + '</h3>' + (d.subclass.desc ? '<p>' + esc(d.subclass.desc) + '</p>' : '') + '<p class="cx-hint">Выбор подкласса: ' + d.subclass.lvl + '-й уровень' + (SUB_GROUP_LABEL[d.subclass.group] ? ' · ' + esc(SUB_GROUP_LABEL[d.subclass.group]) : '') + (d.level < d.subclass.lvl ? ' · внимание: уровень героя ' + d.level + ' меньше ' + d.subclass.lvl + ', подкласс ещё не открыт' : '') + '. Полное описание — в панели класса выше.</p></div>' : '') +
      '<div class="cx-sheet-block"><h3>Чувства и скорость</h3><p>Скорость ' + s.speed + ' футов · Пассивное Восприятие ' + s.pp + ' · Бонус мастерства ' + sgn(s.prof) + '</p></div>' +
      skillsHtml +
      (d.skills && !skillNames.length ? '<div class="cx-sheet-block"><h3>Навыки</h3><p>' + esc(d.skills) + '</p></div>' : '') +
      spellsHtml +
      itemsHtml +
      (d.notes ? '<div class="cx-sheet-block"><h3>Заметки</h3><p>' + esc(d.notes) + '</p></div>' : '') +
      '<p class="cx-hint" style="margin:12px 0 0">Расчёт по правилам 5e: итог характеристик = введённое значение + бонусы расы и подрасы; HP = (кость хитов + Телосложение) × уровень; AC = 10 + Ловкость + бонус брони класса; мультикласс добавляет 2 HP за уровень и +1 к атаке.</p>';
  }

  function heroToPayload(d) {
    var s = statsOf(d);
    return {
      name: d.name, level: d.level, race: d.race.name, subrace: d.sub ? d.sub.name : '', cls: d.cls.name, subclass: d.subclass ? d.subclass.name : '', multiclass: d.multiclass ? d.multiclass.name : '',
      background: d.background, abilities: d.abilities, hp: s.hp, maxHp: s.hp, ac: s.ac, speed: s.speed,
      skills: d.skills, features: '', items: d.items, spells: d.spells, notes: d.notes
    };
  }

  async function loadContent() {
    var list = [];
    try { var data = await API.get('/api/content'); list = data.items || []; } catch (e) {}
    list.forEach(function (c) {
      var d = c.data || {};
      if (c.type === 'race') {
        state.races.push({
          name: c.title, en: '', src: 'Своя запись', custom: true, flex: false, abilityText: '',
          bonus: { str: +d.str || 0, dex: +d.dex || 0, con: +d.con || 0, int: +d.int || 0, wis: +d.wis || 0, cha: +d.cha || 0 },
          speed: +d.speed || 30, size: '', text: c.description || '', subs: []
        });
      } else if (c.type === 'class') {
        state.classes.push({
          name: c.title, en: '', src: 'Своя запись', custom: true, die: Math.max(4, Math.min(20, +d.hp || 8)),
          key: d.effect && /cha|харизм/i.test(d.effect) ? 'cha' : d.effect && /int|интеллект/i.test(d.effect) ? 'int' : d.effect && /wis|мудр/i.test(d.effect) ? 'wis' : d.effect && /dex|ловк/i.test(d.effect) ? 'dex' : 'str',
          armor: 1, saves: '', hit: '', text: c.description || '', subs: []
        });
      } else if (c.type === 'spell') {
        state.spells.push({ name: c.title, en: '', level: Math.max(0, Math.min(9, +d.level || 0)), school: d.school || '', classes: [], src: 'Своя запись', custom: true, desc: c.description || '' });
      } else if (c.type === 'item') {
        state.items.push({ name: c.title, en: '', type: d.category || '', rarity: d.rarity || '', src: 'Своя запись', custom: true, desc: c.description || '' });
      }
    });
    state.spellMap = {}; state.itemMap = {}; state.spellClassKeys = {};
    state.spells.forEach(function (s) {
      if (!state.spellMap[s.name]) state.spellMap[s.name] = s;
      (s.classes || []).forEach(function (c) { if (c) state.spellClassKeys[c] = 1; });
      s._q = [s.name, s.en, s.school, (s.classes || []).join(' ')].join(' ').toLowerCase();
    });
    state.items.forEach(function (it) { if (!state.itemMap[it.name]) state.itemMap[it.name] = it; it._q = [it.name, it.en, it.type, it.rarity].join(' ').toLowerCase(); });
    fillRaceSelect(); fillSubraces(); fillClassSelects(); fillSpellFilters(); fillItemFilters();
    renderRaceInfo(); renderClassInfo(); renderSpellResults(); renderSpellSelected(); renderItemResults(); renderItemSelected(); renderPreview();
  }

  /* ---------- Сохранённые герои ---------- */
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
      var raceTxt = h.race + (h.subrace ? ' (' + h.subrace + ')' : '');
      var sub = raceTxt + ' · ' + h.cls + (h.subclass ? ' (' + h.subclass + ')' : '') + (h.multiclass ? ' / ' + h.multiclass : '') + ' · ' + h.level + ' ур.';
      return '<article class="cx-paper cx-hero-card' + (state.editingId === h.id ? ' is-selected' : '') + '" data-id="' + esc(h.id) + '">' +
        '<div class="cx-hero-card-top"><span class="cx-avatar lg">' + esc((h.name || '?').slice(0, 1).toUpperCase()) + '</span><div><h3>' + esc(h.name) + '</h3><p>' + esc(sub) + '</p></div></div>' +
        '<div class="cx-hero-stats"><span class="cx-pill cx-pill-red">HP ' + h.hp + '/' + h.maxHp + '</span><span class="cx-pill cx-pill-gold">AC ' + h.ac + '</span><span class="cx-pill">Атака ' + sgn(heroAttack(h)) + '</span><span class="cx-pill">Скорость ' + (h.speed || 30) + ' ф</span></div>' +
        (h.background ? '<p class="cx-hint" style="margin:0">' + esc(h.background) + '</p>' : '') +
        (h.skills ? '<p class="cx-hint" style="margin:0"><strong>Навыки:</strong> ' + esc(h.skills.length > 110 ? h.skills.slice(0, 108) + '…' : h.skills) + '</p>' : '') +
        (h.spells ? '<p class="cx-hint" style="margin:0"><strong>Заклинания:</strong> ' + esc(h.spells.length > 110 ? h.spells.slice(0, 108) + '…' : h.spells) + '</p>' : '') +
        (h.items ? '<p class="cx-hint" style="margin:0"><strong>Снаряжение:</strong> ' + esc(h.items.length > 110 ? h.items.slice(0, 108) + '…' : h.items) + '</p>' : '') +
        '<div class="cx-hero-card-actions"><button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" data-edit="' + esc(h.id) + '">Редактировать</button><button type="button" class="cx-btn cx-btn-danger cx-btn-sm" data-del="' + esc(h.id) + '">Удалить</button></div>' +
      '</article>';
    }).join('');
    $$('[data-edit]', host).forEach(function (b) { b.addEventListener('click', function () { startEdit(b.getAttribute('data-edit')); }); });
    $$('[data-del]', host).forEach(function (b) { b.addEventListener('click', function () { deleteHero(b.getAttribute('data-del')); }); });
  }
  function heroAttack(h) {
    var cls = findClassByName(h.cls) || state.classes[0] || { key: 'str' };
    var prof = 2 + Math.floor(((h.level || 1) - 1) / 4);
    return prof + mod((h.abilities && h.abilities[cls.key]) || 10) + (h.multiclass ? 1 : 0);
  }

  function parsePicked(text, knownNames) {
    var picked = [], extra = [];
    splitList(text).forEach(function (n) { if (knownNames.indexOf(n) >= 0) { if (picked.indexOf(n) < 0) picked.push(n); } else extra.push(n); });
    return { picked: picked, extra: extra.join(', ') };
  }
  function startEdit(id) {
    var h = state.heroes.filter(function (x) { return x.id === id; })[0]; if (!h) return;
    state.editingId = id;
    form.elements.name.value = h.name || '';
    form.elements.level.value = h.level || 1;
    form.elements.background.value = h.background || '';
    form.elements.notes.value = h.notes || '';
    var raceName = h.race || '', subName = h.subrace || '';
    var rIdx = state.races.findIndex(function (r) { return r.name === raceName; });
    if (rIdx < 0 && LEGACY_RACES[raceName]) { rIdx = state.races.findIndex(function (r) { return r.name === LEGACY_RACES[raceName].race; }); if (rIdx >= 0 && !subName) subName = LEGACY_RACES[raceName].sub || ''; }
    if (rIdx < 0) { state.races.push({ name: raceName || 'Без расы', en: '', src: '', bonus: {}, flex: false, abilityText: '', speed: 30, size: '', text: '', subs: [] }); rIdx = state.races.length - 1; fillRaceSelect(); }
    var race = state.races[rIdx];
    var subIdx = -1;
    if (subName && race.subs) subIdx = race.subs.findIndex(function (s) { return s.name === subName; });
    if (subName && subIdx < 0) {
      if (!race.subs) race.subs = [];
      race.subs.push({ name: subName, bonus: {}, flex: false, abilityText: '', text: '' }); subIdx = race.subs.length - 1;
    }
    $('#hero-race').value = String(rIdx);
    fillSubraces(subName);
    if (subIdx >= 0) $('#hero-subrace').value = String(subIdx);
    var cIdx = state.classes.findIndex(function (c) { return c.name === h.cls; });
    if (cIdx < 0) { state.classes.push({ name: h.cls || 'Без класса', en: '', src: '', die: 8, key: 'str', armor: 1, saves: '', hit: '', text: '' }); cIdx = state.classes.length - 1; fillClassSelects(); }
    var mIdx = h.multiclass ? state.classes.findIndex(function (c) { return c.name === h.multiclass; }) : -1;
    if (h.multiclass && mIdx < 0) { state.classes.push({ name: h.multiclass, en: '', src: '', die: 8, key: 'str', armor: 1, saves: '', hit: '', text: '' }); mIdx = state.classes.length - 1; fillClassSelects(); }
    $('#hero-cls').value = String(cIdx);
    var subClassName = h.subclass || '', clsObj = state.classes[cIdx];
    if (subClassName && clsObj) {
      if (!clsObj.subs) clsObj.subs = [];
      if (!clsObj.subs.some(function (x) { return x.name === subClassName; })) clsObj.subs.push({ name: subClassName, group: clsObj.hb || clsObj.pack || clsObj.custom ? 'hb' : 'official', lvl: 3, src: '', desc: '', text: '' });
    }
    fillSubclasses(subClassName);
    $('#hero-multiclass').value = mIdx >= 0 ? String(mIdx) : '';
    // навыки
    state.sel.skills = {};
    var skillNames = state.skills.map(function (s) { return s[0]; });
    var sk = parsePicked(h.skills || '', skillNames);
    sk.picked.forEach(function (n) { state.sel.skills[n] = true; });
    form.elements.skillsExtra.value = sk.extra;
    renderSkills();
    // заклинания и снаряжение
    var sp = parsePicked(h.spells || h.features || '', Object.keys(state.spellMap));
    state.sel.spells = sp.picked; form.elements.spellsExtra.value = sp.extra;
    var it = parsePicked(h.items || '', Object.keys(state.itemMap));
    state.sel.items = it.picked; form.elements.itemsExtra.value = it.extra;
    // характеристики: в сохранённых — итоговые значения, вычитаем бонусы расы/подрасы
    var bon = totalBonus(), base = {};
    AB.forEach(function (a) { var v = h.abilities && h.abilities[a[0]] != null ? +h.abilities[a[0]] : 10; base[a[0]] = Math.max(3, Math.min(30, v - (bon[a[0]] || 0))); });
    buildAbilityInputs(base);
    renderRaceInfo(); renderClassInfo(); renderSpellResults(); renderSpellSelected(); renderItemResults(); renderItemSelected();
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

  function defaultRaceIndex() { var i = state.races.findIndex(function (r) { return r.name === 'Человек' && !r.hb && !r.pack && !r.custom; }); return i >= 0 ? i : 0; }
  function defaultClassIndex() { var i = state.classes.findIndex(function (c) { return (c.name === 'Воин' && !c.hb && !c.pack && !c.custom) || c.name === 'Воин'; }); return i >= 0 ? i : 0; }
  function resetForm() {
    state.editingId = null;
    form.reset();
    form.elements.level.value = '1';
    state.sel = { skills: {}, spells: [], items: [] };
    state.sp = { q: '', cls: '', lvl: '', only: true }; state.it = { q: '', type: '', rar: '' };
    $('#sp-search').value = ''; $('#it-search').value = '';
    if ($('#sp-only')) $('#sp-only').checked = true;
    $('#hero-race').value = String(defaultRaceIndex());
    fillSubraces();
    $('#hero-cls').value = String(defaultClassIndex());
    fillSubclasses();
    $('#hero-multiclass').value = '';
    fillSpellFilters(); fillItemFilters();
    renderSkills(); renderSpellResults(); renderSpellSelected(); renderItemResults(); renderItemSelected();
    buildAbilityInputs({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 });
    renderRaceInfo(); renderClassInfo();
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
    fillRaceSelect(); fillClassSelects();
    $('#hero-race').value = String(defaultRaceIndex());
    fillSubraces(); $('#hero-cls').value = String(defaultClassIndex()); fillSubclasses();
    renderSkills();
    buildAbilityInputs({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 });
    renderRaceInfo(); renderClassInfo();
    renderPreview(); renderHeroes();

    form.addEventListener('input', function (e) {
      var t = e.target;
      if (t && t.name === 'name') { renderPreview(); return; }
      if (t && t.name === 'skillsExtra') { renderPreview(); return; }
      if (t && (t.name === 'spellsExtra' || t.name === 'itemsExtra')) { renderPreview(); return; }
      if (t && t.name === 'level') { renderClassInfo(); renderPreview(); return; }
      if (t && t.getAttribute('data-skill')) {
        var skName = t.getAttribute('data-skill');
        if (t.checked) {
          var lim = currentSkillLimit(), chosen = selectedSkillNames();
          var outPool = lim.pool ? chosen.filter(function (n) { return lim.pool.indexOf(n) < 0; }).length : 0;
          var err = '';
          if (chosen.length >= lim.total) err = 'Лимит навыков: ' + lim.total + ' (класс ' + lim.classCount + ' + предыстория ' + lim.bg + (lim.mc ? ' + мультикласс ' + lim.mc : '') + '). Снимите другой навык.';
          else if (lim.pool && lim.pool.indexOf(skName) < 0 && outPool >= lim.bg + lim.mc) err = 'Навык «' + skName + '» вне списка класса: навыков не из списка класса можно выбрать не больше ' + (lim.bg + lim.mc) + ' (их даёт предыстория).';
          if (err) { t.checked = false; toast(err); updateSkillLimit(); return; }
        }
        state.sel.skills[skName] = t.checked; updateSkillLimit(); renderPreview(); return;
      }
      renderPreview();
    });
    form.addEventListener('change', function (e) {
      var t = e.target;
      if (t === form.elements.race) { fillSubraces(); renderRaceInfo(); renderPreview(); return; }
      if (t === form.elements.subrace) { renderRaceInfo(); renderPreview(); return; }
      if (t === form.elements.cls) { fillSubclasses(); renderClassInfo(); renderSkills(); updateSkillLimit(); renderPreview(); return; }
      if (t === form.elements.subclass) { renderClassInfo(); renderPreview(); return; }
      if (t === form.elements.multiclass) { renderSkills(); updateSkillLimit(); renderPreview(); return; }
      renderPreview();
    });

    // Фильтры заклинаний
    var spTimer;
    var spOnly = $('#sp-only');
    if (spOnly) spOnly.addEventListener('change', function () { state.sp.only = spOnly.checked; renderSpellResults(); });
    $('#sp-search').addEventListener('input', function () { clearTimeout(spTimer); spTimer = setTimeout(function () { state.sp.q = $('#sp-search').value; renderSpellResults(); }, 120); });
    $('#sp-class').addEventListener('change', function () { state.sp.cls = $('#sp-class').value; renderSpellResults(); });
    $('#sp-level').addEventListener('change', function () { state.sp.lvl = $('#sp-level').value; renderSpellResults(); });
    $('#sp-results').addEventListener('click', function (e) { var b = e.target.closest ? e.target.closest('[data-sp]') : null; if (b) toggleSpell(b.getAttribute('data-sp')); });
    $('#sp-selected').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-sp-remove],[data-sp-clear]') : null; if (!b) return;
      if (b.hasAttribute('data-sp-clear')) { state.sel.spells = []; renderSpellResults(); renderSpellSelected(); renderPreview(); renderSubclassSpells(); return; }
      var i = state.sel.spells.indexOf(b.getAttribute('data-sp-remove')); if (i >= 0) state.sel.spells.splice(i, 1);
      renderSpellResults(); renderSpellSelected(); renderPreview(); renderSubclassSpells();
    });
    var subSpellsHost = $('#subclass-spells');
    if (subSpellsHost) subSpellsHost.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-sub-spell],[data-sub-group]') : null; if (!b) return;
      if (b.hasAttribute('data-sub-spell')) { toggleSpell(b.getAttribute('data-sub-spell')); return; }
      var groups = subclassGroupsNow(), g = groups[parseInt(b.getAttribute('data-sub-group'), 10)]; if (!g) return;
      (g.s || []).forEach(function (sp) { if (state.sel.spells.indexOf(sp.n) < 0) state.sel.spells.push(sp.n); });
      renderSpellResults(); renderSpellSelected(); renderPreview(); renderSubclassSpells();
    });
    // Фильтры снаряжения
    var itTimer;
    $('#it-search').addEventListener('input', function () { clearTimeout(itTimer); itTimer = setTimeout(function () { state.it.q = $('#it-search').value; renderItemResults(); }, 120); });
    $('#it-type').addEventListener('change', function () { state.it.type = $('#it-type').value; renderItemResults(); });
    $('#it-rarity').addEventListener('change', function () { state.it.rar = $('#it-rarity').value; renderItemResults(); });
    $('#it-results').addEventListener('click', function (e) { var b = e.target.closest ? e.target.closest('[data-item]') : null; if (b) toggleItem(b.getAttribute('data-item')); });
    $('#it-selected').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-item-remove],[data-item-clear]') : null; if (!b) return;
      if (b.hasAttribute('data-item-clear')) { state.sel.items = []; renderItemResults(); renderItemSelected(); renderPreview(); return; }
      var i = state.sel.items.indexOf(b.getAttribute('data-item-remove')); if (i >= 0) state.sel.items.splice(i, 1);
      renderItemResults(); renderItemSelected(); renderPreview();
    });

    $('#hero-roll').addEventListener('click', function () {
      var vals = {};
      AB.forEach(function (a) { var d = [0, 0, 0, 0].map(function () { return 1 + Math.floor(Math.random() * 6); }); d.sort(function (x, y) { return x - y; }); d.shift(); vals[a[0]] = d.reduce(function (x, y) { return x + y; }, 0); });
      buildAbilityInputs(vals); renderPreview();
    });
    $('#hero-pointbuy').addEventListener('click', function () { buildAbilityInputs({ str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }); renderPreview(); });
    $('#hero-reset-abi').addEventListener('click', function () { buildAbilityInputs({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }); renderPreview(); });
    $('#hero-clear').addEventListener('click', resetForm);
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var msg = $('#hero-msg'); msg.className = 'cx-form-msg'; msg.textContent = '';
      var d = readForm();
      if (d.name.length < 2) { msg.textContent = 'Введите имя героя — минимум 2 символа.'; form.elements.name.focus(); return; }
      var limSk = currentSkillLimit(), chosenSk = selectedSkillNames();
      var outPoolSk = limSk.pool ? chosenSk.filter(function (n) { return limSk.pool.indexOf(n) < 0; }).length : 0;
      if (chosenSk.length > limSk.total) { msg.textContent = 'Навыков выбрано больше лимита: ' + chosenSk.length + ' из ' + limSk.total + ' (класс ' + limSk.classCount + ' + предыстория ' + limSk.bg + (limSk.mc ? ' + мультикласс ' + limSk.mc : '') + '). Снимите лишние навыки.'; return; }
      if (limSk.pool && outPoolSk > limSk.bg + limSk.mc) { msg.textContent = 'Навыков вне списка класса выбрано ' + outPoolSk + ', а можно не больше ' + (limSk.bg + limSk.mc) + ' (навыки предыстории).'; return; }
      var limSp = spellLimitsNow();
      if (limSp) {
        var stSp = selectedSpellStats(limSp);
        if (limSp.kind === 'none' && (stSp.cantrips + stSp.leveled) > 0) { msg.textContent = 'Базовый класс не владеет заклинаниями: уберите заклинания из списка (подклассные и расовые запишите в поле «Другие заклинания и особенности»).'; return; }
        if (limSp.kind !== 'none' && (stSp.cantrips > limSp.cantrips || stSp.leveled > limSp.leveled || stSp.overLevel > 0)) { msg.textContent = 'Заклинаний выбрано больше лимита: заговоры ' + stSp.cantrips + ' из ' + limSp.cantrips + ', заклинания ' + stSp.leveled + ' из ' + limSp.leveled + ' (макс. уровень ' + limSp.maxLevel + ' на ' + limSp.level + ' ур.). Снимите лишние или измените уровень/характеристики.'; return; }
      }
      var tooLong = ['skills', 'spells', 'items'].filter(function (k) { return d[k].length > LIMIT[k]; });
      if (tooLong.length) { msg.textContent = 'Слишком длинный список ' + LIMIT_LABEL[tooLong[0]] + ': ' + d[tooLong[0]].length + ' символов при лимите ' + LIMIT[tooLong[0]] + '. Уберите часть записей.'; return; }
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
