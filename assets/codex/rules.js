/* Правила боя героев: пассивные и активные свойства предметов, навыки, заклинания,
   броски атаки/урона и расчёт эффекта. Работает в браузере (window.CXRules) и в Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CXRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  var ABIL_SHORT = { str: 'СИЛ', dex: 'ЛОВ', con: 'ТЕЛ', int: 'ИНТ', wis: 'МДР', cha: 'ХАР' };
  var RARITY_RANK = { 'обычный': 0, 'необычный': 1, 'редкий': 2, 'очень редкий': 3, 'легендарный': 4, 'артефакт': 5 };
  var SKILL_ABILITY = {
    'акробатика': 'dex', 'атлетика': 'str', 'анализ': 'int', 'восприятие': 'wis', 'выживание': 'wis',
    'выступление': 'cha', 'запугивание': 'cha', 'история': 'int', 'ловкость рук': 'dex', 'магия': 'int',
    'медицина': 'wis', 'обман': 'cha', 'природа': 'int', 'проницательность': 'wis', 'религия': 'int',
    'скрытность': 'dex', 'убеждение': 'cha', 'уход за животными': 'wis'
  };
  var CASTER_KEYS = [
    [/волшебник|магус|изобретател|алхимик|савант/i, 'int'],
    [/жрец|друид|следопыт|шаман|хранитель/i, 'wis'],
    [/бард|колдун|чародей|паладин|заклинатель|певец/i, 'cha']
  ];

  function num(v, d) { v = parseInt(v, 10); return isFinite(v) ? v : d; }
  function mod(v) { return Math.floor((num(v, 10) - 10) / 2); }
  function profBonus(level) { return 2 + Math.floor((Math.max(1, num(level, 1)) - 1) / 4); }
  function signN(n) { n = num(n, 0); return (n >= 0 ? '+' : '') + n; }
  function clean(v, max) { return String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max || 200); }

  function splitList(v) {
    var arr = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[,;\n]+/);
    var out = [], seen = {};
    for (var i = 0; i < arr.length; i++) {
      var s = clean(arr[i], 80);
      if (!s) continue;
      var key = s.toLowerCase();
      if (seen[key]) continue;
      seen[key] = 1; out.push(s);
    }
    return out.length > 60 ? out.slice(0, 60) : out;
  }
  function findName(list, name) {
    var q = String(name || '').trim().toLowerCase();
    for (var i = 0; i < (list || []).length; i++) if (String(list[i]).trim().toLowerCase() === q) return String(list[i]);
    return null;
  }
  function normAbilities(a) {
    var out = {};
    ABIL.forEach(function (k) { out[k] = Math.max(3, Math.min(30, num(a && a[k], 10))); });
    return out;
  }
  function heroAbilities(hero) { return normAbilities(hero && hero.abilities); }
  function classKey(cls) {
    var c = String(cls || '').toLowerCase();
    for (var i = 0; i < CASTER_KEYS.length; i++) if (CASTER_KEYS[i][0].test(c)) return CASTER_KEYS[i][1];
    if (/воин|боец|варвар|плут|монах|теневой|воевода|кровав|охран/i.test(c)) return 'str';
    return 'int';
  }
  function spellAbility(hero) {
    var c = String(hero && hero.cls || '').toLowerCase();
    for (var i = 0; i < CASTER_KEYS.length; i++) if (CASTER_KEYS[i][0].test(c)) return CASTER_KEYS[i][1];
    return 'int';
  }
  function skillAbility(name) { return SKILL_ABILITY[String(name || '').trim().toLowerCase()] || null; }

  function rankOf(r) {
    var k = String(r == null ? '' : r).trim().toLowerCase();
    return RARITY_RANK.hasOwnProperty(k) ? RARITY_RANK[k] : 0;
  }

  function itemKind(item) {
    item = item || {};
    var cat = String(item.cat || '').toLowerCase();
    var n = String(item.name || '').toLowerCase();
    if (cat === 'potion' || /зелье|эликсир|настой/.test(n)) return 'potion';
    if (cat === 'scroll' || /свиток|грамота/.test(n)) return 'scroll';
    if (cat === 'wand' || /палочк/.test(n)) return 'wand';
    if (cat === 'staff' || /посох/.test(n)) return 'staff';
    if (cat === 'rod' || /жезл/.test(n)) return 'rod';
    if (cat === 'ring' || /кольцо|перстень/.test(n)) return 'ring';
    if (/кольчуг|доспех|лат[ыа]|латн|кирас|панцир|кожан|брон[яи]|чешуй|стёган|стеган|кираж/.test(n)) return 'armor';
    if (/(^|\s)щит|баклер/.test(n)) return 'shield';
    if (cat === 'armor') return 'armor';
    if (/^стрелы|^болты|стрел[аы]|болт[ыа]/.test(n)) return 'ammo';
    if (cat === 'weapon' || /меч|клинок|кинжал|нож|топор|секир|молот|булав|палиц|дубин|копь[её]|пик[аи]|глеф|алебард|лук|арбалет|пращ|рапир|сабл|шпаг|клевец|гарпун|трезуб|дротик|сеть|мушкет|пистол|духов|бомб|сюрикен/.test(n)) return 'weapon';
    if (cat === 'wondrous' || /плащ|амулет|талисман|ожерель|перчатк|сапог|шлем|корона|диадем|мантия|чаша|кубок|сосуд|сфера|камень|кристалл|пояс/.test(n)) return 'wondrous';
    if (cat === 'gear') return 'gear';
    if (cat === 'ammo') return 'ammo';
    if (item.rarity && String(item.rarity).toLowerCase() !== 'обычный') return 'wondrous';
    return 'gear';
  }

  function weaponBase(name) {
    var n = String(name || '').toLowerCase();
    if (/двуручн|глейв|алебард|секир|молот.*двуруч/.test(n)) return { dice: '2d6', dmg: 4, atk: 2, ability: 'str' };
    if (/рапир/.test(n)) return { dice: '1d8', dmg: 5, atk: 2, ability: 'finesse' };
    if (/меч|клинок|сабл|шпаг|глеф/.test(n)) return { dice: '1d8', dmg: 5, atk: 2, ability: 'str' };
    if (/кинжал|нож/.test(n)) return { dice: '1d4', dmg: 2, atk: 2, ability: 'finesse' };
    if (/арбалет/.test(n)) return { dice: '1d10', dmg: 4, atk: 2, ability: 'dex' };
    if (/лук/.test(n)) return { dice: /длинн/.test(n) ? '1d8' : '1d6', dmg: /длинн/.test(n) ? 4 : 3, atk: 2, ability: 'dex' };
    if (/топор/.test(n)) return { dice: '1d8', dmg: 4, atk: 2, ability: 'str' };
    if (/дротик|пращ/.test(n)) return { dice: '1d4', dmg: 2, atk: 2, ability: 'finesse' };
    if (/мушкет|пистол|духов/.test(n)) return { dice: '1d10', dmg: 4, atk: 2, ability: 'dex' };
    if (/сеть/.test(n)) return { dice: '1d4', dmg: 0, atk: 2, ability: 'dex' };
    if (/бомб/.test(n)) return { dice: '1d6', dmg: 2, atk: 2, ability: 'dex' };
    if (/дубин/.test(n)) return { dice: '1d4', dmg: 2, atk: 2, ability: 'str' };
    if (/молот|булав|палиц/.test(n)) return { dice: '1d8', dmg: 4, atk: 2, ability: 'str' };
    if (/копь[её]|пик|трезуб|гарпун/.test(n)) return { dice: '1d6', dmg: 3, atk: 2, ability: 'str' };
    if (/посох/.test(n)) return { dice: '1d6', dmg: 3, atk: 2, ability: 'str' };
    if (/жезл|палочк/.test(n)) return { dice: '1d6', dmg: 3, atk: 2, ability: 'spell' };
    return { dice: '1d8', dmg: 2, atk: 2, ability: 'str' };
  }
  function armorBase(name) {
    var n = String(name || '').toLowerCase();
    if (/латы|латн/.test(n)) return 4;
    if (/полулат|кирас|панцир|чешуй/.test(n)) return 3;
    if (/кольчуг/.test(n)) return 2;
    if (/кожан|стёган|стеган|кираж/.test(n)) return 1;
    if (/доспех/.test(n)) return 2;
    return 1;
  }

  function profileSummary(p) {
    var parts = [];
    if (p.block) parts.push('+' + p.block + ' к блоку урона (пассивно)');
    if (p.kind === 'weapon') {
      if (p.atk) parts.push('+' + p.atk + ' к атаке (оружие)');
      if (p.dmg) parts.push('+' + p.dmg + ' к урону (оружие)');
    } else {
      if (p.atk) parts.push('+' + p.atk + ' к атаке (пассивно)');
      if (p.dmg) parts.push('+' + p.dmg + ' к урону (пассивно)');
    }
    if (p.active === 'attack') parts.push('действие: атака ' + p.dice + (p.dmg ? ' + ' + p.dmg : '') + ' (d20 + ' + p.atk + ')');
    else if (p.active === 'heal') parts.push('действие: лечение ' + p.dice + (p.flat ? ' + ' + p.flat : '') + (p.consumed ? ' (расходуется)' : ''));
    else if (p.active === 'spell') parts.push('действие: заклинание ' + p.dice + (p.dmg ? ' + ' + p.dmg : '') + ' (d20 + ' + p.atk + ')' + (p.consumed ? ' (расходуется)' : ''));
    if (!parts.length) parts.push('пассивных бонусов нет');
    return parts.join(' · ');
  }

  function itemProfile(item) {
    item = item || {};
    var name = clean(item.name || '', 60) || 'Предмет';
    var kind = itemKind(item);
    var rank = rankOf(item.rarity);
    var p = { name: name, kind: kind, rarity: item.rarity || 'обычный', rank: rank, block: 0, atk: 0, dmg: 0, active: null, dice: null, flat: 0, consumed: false, ability: null, title: '' };
    if (kind === 'weapon') {
      var w = weaponBase(name);
      p.dice = w.dice; p.dmg = w.dmg + Math.min(3, rank); p.atk = w.atk + (rank >= 3 ? 1 : 0); p.ability = w.ability; p.active = 'attack'; p.title = 'Атака оружием';
    } else if (kind === 'armor') {
      p.block = armorBase(name) + Math.min(2, Math.floor(rank / 2)); p.title = 'Доспех (пассивно)';
    } else if (kind === 'shield') {
      p.block = 2 + Math.min(2, Math.floor(rank / 2)); p.title = 'Щит (пассивно)';
    } else if (kind === 'potion') {
      p.active = 'heal'; p.dice = '2d4'; p.flat = 2 + Math.min(3, rank); p.consumed = true; p.title = 'Выпить (лечение)';
    } else if (kind === 'scroll') {
      p.consumed = true;
      if (/лечен|исцел|восстанов|регенерац/i.test(name)) { p.active = 'heal'; p.dice = '2d4'; p.flat = 2; p.title = 'Прочесть свиток (лечение)'; }
      else { p.active = 'spell'; p.dice = '2d6'; p.atk = 2 + Math.min(2, rank); p.dmg = Math.min(3, rank); p.ability = 'spell'; p.title = 'Прочесть свиток (заклинание)'; }
    } else if (kind === 'wand') {
      p.active = 'spell'; p.dice = '1d8'; p.atk = 2 + (rank >= 3 ? 1 : 0); p.dmg = Math.min(3, rank); p.ability = 'spell'; p.title = 'Применить палочку';
    } else if (kind === 'staff') {
      p.active = 'spell'; p.dice = '1d8'; p.atk = 2 + (rank >= 3 ? 1 : 0); p.dmg = Math.min(3, rank); p.ability = 'spell'; p.title = 'Применить посох';
    } else if (kind === 'rod') {
      p.active = 'spell'; p.dice = '1d6'; p.atk = 2 + (rank >= 3 ? 1 : 0); p.dmg = Math.min(3, rank); p.ability = 'spell'; p.title = 'Применить жезл';
    } else if (kind === 'ring' || kind === 'wondrous') {
      var eff = Math.max(1, rank);
      p.block = Math.min(3, Math.ceil(eff / 2)); p.dmg = Math.max(0, Math.floor(eff / 2)); p.atk = eff >= 3 ? 1 : 0; p.title = 'Магический предмет (пассивно)';
    } else {
      p.title = 'Снаряжение (без боевых бонусов)';
    }
    p.summary = profileSummary(p);
    return p;
  }
  function itemSummary(item) { return itemProfile(item).summary; }

  function heroPassives(room, heroId) {
    var list = (room && room.inventories && Array.isArray(room.inventories[heroId])) ? room.inventories[heroId] : [];
    var out = { block: 0, atk: 0, dmg: 0 };
    list.forEach(function (it) {
      var p = itemProfile(it);
      if (p.active === 'attack' || p.active === 'spell' || p.kind === 'weapon' || p.kind === 'wand' || p.kind === 'staff' || p.kind === 'rod' || p.kind === 'scroll') return;
      out.block += p.block || 0; out.atk += p.atk || 0; out.dmg += p.dmg || 0;
    });
    return out;
  }
  function heroBlock(room, heroId) { return heroPassives(room, heroId).block || 0; }

  function skillProfile(hero, name) {
    var nm = clean(name, 60);
    var ab = skillAbility(nm) || classKey(hero && hero.cls);
    var heal = /медицин|уход за животными/.test(nm.toLowerCase());
    var sum = heal
      ? 'действие: лечение 1d4 + мод. ' + ABIL_SHORT[ab] + ' (себе)'
      : 'действие: бросок d20 + мод. ' + ABIL_SHORT[ab] + ' + мастерство против КД; урон 1d4 + мод. ' + ABIL_SHORT[ab];
    return { name: nm, ability: ab, heal: heal, dice: '1d4', summary: sum };
  }
  function spellProfile(hero, name) {
    var nm = clean(name, 60);
    var ab = spellAbility(hero);
    var heal = /лечен|исцел|регенерац|восстановлен|животвор|ложн[а-я]*\s*жизн|почин/i.test(nm);
    var strong = /шар|молни|бур[яюи]|лавин|шторм|метеор|землетр|иссуша|пламенн/i.test(nm) && !/огненный\s+щит/i.test(nm);
    var mid = /стрел|снаряд|ладон|удар|копь|луч|кислот|ведьмин|направляющ|палящ|гром|огненн/i.test(nm);
    var dice = strong ? '2d8' : (mid ? '1d10' : '1d8');
    var sum = heal
      ? 'действие: лечение 1d8 + мод. ' + ABIL_SHORT[ab] + ' (себе)'
      : 'действие: бросок d20 + мод. ' + ABIL_SHORT[ab] + ' + мастерство против КД; урон ' + dice + ' + мод. ' + ABIL_SHORT[ab];
    return { name: nm, ability: ab, heal: heal, dice: heal ? '1d8' : dice, summary: sum };
  }

  function rollDie(sides) { return 1 + Math.floor(Math.random() * sides); }
  function rollDiceExpr(expr, crit) {
    var s = String(expr || '').replace(/\s+/g, '').toLowerCase();
    var m = /^(\d{1,2})d(\d{1,3})$/.exec(s);
    if (!m) return { expr: s || '0', rolls: [], total: 0 };
    var n = Math.max(1, parseInt(m[1], 10)), sides = Math.max(1, parseInt(m[2], 10));
    if (crit) n *= 2;
    var rolls = [], total = 0;
    for (var i = 0; i < n; i++) { var r = rollDie(sides); rolls.push(r); total += r; }
    return { expr: n + 'd' + sides, rolls: rolls, total: total };
  }
  function consumeItem(room, heroId, itemId) {
    if (!room.inventories || !Array.isArray(room.inventories[heroId])) return;
    room.inventories[heroId] = room.inventories[heroId].filter(function (x) { return x && x.id !== itemId; });
  }
  function abilityModFor(hero, abilities, key) {
    if (key === 'finesse') return Math.max(mod(abilities.str), mod(abilities.dex));
    if (key === 'spell') return mod(abilities[spellAbility(hero)]);
    return mod(abilities[key || 'str']);
  }

  function useHeroAction(room, actor, msg) {
    msg = msg || {};
    if (!room || !actor) return { error: 'Ошибка комнаты.' };
    var combat = Array.isArray(room.combat) ? room.combat : [];
    var chars = (room.characters && typeof room.characters === 'object') ? room.characters : {};
    var attacker = null;
    for (var i = 0; i < combat.length; i++) if (combat[i] && combat[i].id === msg.attacker) { attacker = combat[i]; break; }
    if (!attacker || !attacker.heroId) return { error: 'Сначала выберите героя в бою.' };
    var hero = chars[attacker.heroId];
    if (!hero) return { error: 'Герой не найден.' };
    if (actor.role !== 'gm' && hero.ownerId !== actor.id) return { error: 'Можно использовать только действия своего героя.' };
    if (attacker.hp <= 0) return { error: 'Герой повержен и не может действовать.' };

    var heroName = hero.name || attacker.name || 'Герой';
    var abilities = heroAbilities(hero);
    var prof = profBonus(hero.level || 1);
    var passives = heroPassives(room, attacker.heroId);
    var logs = [];

    function findTarget() {
      var t = null;
      for (var j = 0; j < combat.length; j++) if (combat[j] && combat[j].id === msg.target) { t = combat[j]; break; }
      if (!t) return { error: 'Выберите врага (монстра) в бою.' };
      if (t.id === attacker.id) return { error: 'Нельзя атаковать своего героя.' };
      if (t.heroId) return { error: 'Целью атаки может быть только монстр.' };
      if (t.hp <= 0) return { error: 'Этот монстр уже побеждён.' };
      return { target: t };
    }
    function resolveAttack(target, label, atkBonus, dice, dmgBonus) {
      var d20 = rollDie(20);
      var totalAtk = d20 + atkBonus;
      var ac = (target.ac != null && isFinite(parseInt(target.ac, 10))) ? parseInt(target.ac, 10) : 10;
      var crit = d20 === 20, fumble = d20 === 1;
      var hit = !fumble && (crit || totalAtk >= ac);
      logs.push({ kind: 'combat', by: actor.name, text: heroName + ' использует «' + label + '» против ' + target.name + ': d20 = ' + d20 + (atkBonus ? ' ' + signN(atkBonus) + ' = ' + totalAtk : '') + ' против КД ' + ac + ' — ' + (hit ? (crit ? 'критическое попадание!' : 'попадание!') : 'промах.') });
      if (!hit) return null;
      var dr = rollDiceExpr(dice, crit);
      var totalDmg = Math.max(0, dr.total + (dmgBonus || 0));
      var oldHp = target.hp;
      target.hp = Math.max(0, target.hp - totalDmg);
      logs.push({ kind: 'combat', by: actor.name, text: 'Урон по ' + target.name + ': ' + dr.expr + ' = ' + dr.rolls.join(' + ') + ' = ' + dr.total + (dmgBonus ? ' ' + signN(dmgBonus) : '') + ' → ' + totalDmg + ' урона. ' + target.name + ': HP ' + oldHp + ' → ' + target.hp + '.' });
      if (oldHp > 0 && target.hp === 0 && !target.looted) {
        target.looted = true;
        return { heroId: attacker.heroId, heroName: heroName, monsterName: target.name };
      }
      return null;
    }
    function resolveHeal(label, dice, bonus) {
      var dr = rollDiceExpr(dice, false);
      var amount = Math.max(0, dr.total + (bonus || 0));
      var oldHp = attacker.hp;
      var maxHp = attacker.maxHp != null ? attacker.maxHp : attacker.hp + amount;
      attacker.hp = Math.min(maxHp, attacker.hp + amount);
      var healed = attacker.hp - oldHp;
      logs.push({ kind: 'combat', by: actor.name, text: heroName + ' использует «' + label + '»: ' + dr.expr + ' = ' + dr.rolls.join(' + ') + ' = ' + dr.total + (bonus ? ' ' + signN(bonus) : '') + ' → лечение ' + amount + ' HP (восстановлено ' + healed + ', HP ' + oldHp + ' → ' + attacker.hp + ').' });
    }
    function finish(kill) {
      var out = { logs: logs };
      if (kill) out.kill = kill;
      return out;
    }

    if (msg.source === 'item' || msg.source === 'catalog_item') {
      var inv = (room.inventories && Array.isArray(room.inventories[attacker.heroId])) ? room.inventories[attacker.heroId] : [];
      var item = null;
      for (var k = 0; k < inv.length; k++) if (inv[k] && inv[k].id === msg.itemId) { item = inv[k]; break; }
      var fromCatalog = false;
      if (!item && msg.catalog && msg.name) {
        var cnm = clean(msg.name, 60);
        if (!cnm) return { error: 'Не указано название предмета.' };
        item = { name: cnm, rarity: clean(msg.rarity || 'обычный', 20) };
        fromCatalog = true;
      }
      if (!item) return { error: 'Предмет не найден в инвентаре героя.' };
      var p = itemProfile(item);
      if (!p.active) return { error: 'Этот предмет даёт только пассивный эффект.' };
      var label = item.name;
      if (p.active === 'heal') {
        if (p.consumed && !fromCatalog) consumeItem(room, attacker.heroId, item.id);
        resolveHeal(label, p.dice, p.flat + 0);
        return finish(null);
      }
      var tRes = findTarget();
      if (tRes.error) return tRes;
      var target = tRes.target;
      var modItem = abilityModFor(hero, abilities, p.ability);
      if (p.consumed && !fromCatalog) consumeItem(room, attacker.heroId, item.id);
      var killItem = resolveAttack(target, label, modItem + prof + (p.atk || 0) + passives.atk, p.dice, modItem + (p.dmg || 0) + passives.dmg);
      return finish(killItem);
    }

    if (msg.source === 'skill') {
      var skills = Array.isArray(hero.skills) ? hero.skills : splitList(hero.skills);
      var exactSkill = findName(skills, msg.name);
      if (!exactSkill && msg.catalog) exactSkill = clean(msg.name, 60);
      if (!exactSkill) return { error: 'У героя нет такого навыка.' };
      var sp = skillProfile(hero, exactSkill);
      var abMod = mod(abilities[sp.ability]);
      if (sp.heal) {
        resolveHeal(exactSkill, sp.dice, abMod);
        return finish(null);
      }
      var tS = findTarget();
      if (tS.error) return tS;
      var killS = resolveAttack(tS.target, exactSkill, abMod + prof, sp.dice, Math.max(0, abMod));
      return finish(killS);
    }

    if (msg.source === 'spell') {
      var spells = Array.isArray(hero.spells) ? hero.spells : splitList(hero.spells);
      var exactSpell = findName(spells, msg.name);
      if (!exactSpell && msg.catalog) exactSpell = clean(msg.name, 60);
      if (!exactSpell) return { error: 'У героя нет такого заклинания.' };
      var sc = spellProfile(hero, exactSpell);
      var scMod = mod(abilities[sc.ability]);
      if (sc.heal) {
        resolveHeal(exactSpell, sc.dice, scMod);
        return finish(null);
      }
      var tSp = findTarget();
      if (tSp.error) return tSp;
      var killSp = resolveAttack(tSp.target, exactSpell, scMod + prof + passives.atk, sc.dice, scMod + passives.dmg);
      return finish(killSp);
    }

    return { error: 'Неизвестный источник действия.' };
  }

  return {
    ABIL: ABIL, ABIL_SHORT: ABIL_SHORT,
    mod: mod, profBonus: profBonus, signN: signN, splitList: splitList, normAbilities: normAbilities,
    heroAbilities: heroAbilities, classKey: classKey, spellAbility: spellAbility, skillAbility: skillAbility,
    rankOf: rankOf, itemKind: itemKind, itemProfile: itemProfile, itemSummary: itemSummary,
    heroPassives: heroPassives, heroBlock: heroBlock, skillProfile: skillProfile, spellProfile: spellProfile,
    rollDie: rollDie, rollDiceExpr: rollDiceExpr, useHeroAction: useHeroAction
  };
});
