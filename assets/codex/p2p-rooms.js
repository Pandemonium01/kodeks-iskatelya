/* P2P-стол для статической версии (GitHub Pages): прямое соединение WebRTC между
   браузером мастера и браузером игрока (телефон), без сервера и туннелей.
   Сигнализация — одноразовыми кодами через мессенджер:
     мастер: newOffer() -> ссылка/код приглашения (CXP1O.…)
     игрок:  join(приглашение) -> код-ответ (CXP1A.…)
     мастер: acceptAnswer(ответ) -> канал открыт, игрок за столом.
   Хост-движок повторяет протокол server.js/rooms-local.js (auth_ok, room_state, чат,
   кубики, бой, заметки), поэтому game-page.js работает с ним без изменений. */
(function () {
  'use strict';

  var PREFIX_O = 'CXP1O.';
  var PREFIX_A = 'CXP1A.';
  var ROOM_MAX = 8; // человек в комнате: мастер + 7 игроков
  var ICE = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.sipnet.ru:3478' },
    { urls: 'stun:stun.sipnet.net:3478' }
  ];

  function now() { return Date.now(); }
  function uid(prefix) { return prefix + '_' + Math.random().toString(36).slice(2, 10); }
  function clean(v, max) { return String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max || 200); }
  function code6() { return Math.floor(Math.random() * 0xffffff).toString(16).toUpperCase().padStart(6, '0'); }
  function roomId8() {
    var chars = '0123456789abcdef', s = '';
    for (var i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }

  /* ---------- Упаковка кодов: JSON -> gzip -> base64url (без gzip — просто base64url) ---------- */
  function b64urlEnc(u8) {
    var s = '';
    for (var i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlDec(str) {
    var s = String(str || '').replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
    while (s.length % 4) s += '=';
    var bin = atob(s);
    var u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }
  async function pack(obj) {
    var bytes = new TextEncoder().encode(JSON.stringify(obj));
    var out = bytes;
    if (typeof CompressionStream === 'function') {
      try {
        var cs = new CompressionStream('gzip');
        var w = cs.writable.getWriter();
        w.write(bytes); w.close();
        out = new Uint8Array(await new Response(cs.readable).arrayBuffer());
      } catch (e) { out = bytes; }
    }
    return b64urlEnc(out);
  }
  async function unpack(token) {
    var bytes = b64urlDec(token);
    if (bytes.length > 1 && bytes[0] === 0x1f && bytes[1] === 0x8b && typeof DecompressionStream === 'function') {
      var ds = new DecompressionStream('gzip');
      var w = ds.writable.getWriter();
      w.write(bytes); w.close();
      bytes = new Uint8Array(await new Response(ds.readable).arrayBuffer());
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  function extractCode(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    var m1 = /\?p2p=([^&\s#]+)/.exec(s);
    var m2 = /#p2p=([^&\s#]+)/.exec(s);
    if (m1) s = m1[1]; else if (m2) s = m2[1];
    try { s = decodeURIComponent(s); } catch (e) {}
    return s.replace(/\s+/g, '');
  }
  /* Ссылка-приглашение ставит ?p2p=…: так она попадает в лобби, а по завершении
     joinGuest() query убирается, чтобы после входа адрес снова стал обычным game.html. */
  function makeLink(code) {
    return location.origin + location.pathname + '?p2p=' + code;
  }

  function makePc() {
    return new RTCPeerConnection({ iceServers: ICE, iceCandidatePoolSize: 0 });
  }
  function waitIce(pc, ms) {
    return new Promise(function (resolve) {
      if (pc.iceGatheringState === 'complete') return resolve();
      var done = false, timer = null;
      function finish() {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { pc.removeEventListener('icegatheringstatechange', on); } catch (e) {}
        resolve();
      }
      function on() { if (pc.iceGatheringState === 'complete') finish(); }
      pc.addEventListener('icegatheringstatechange', on);
      timer = setTimeout(finish, ms || 4000);
    });
  }

  function rollLoot() {
    var L = (typeof window !== 'undefined') ? window.CXLoot : null;
    if (L && typeof L.roll === 'function') return L.roll();
    return { name: 'Зелье лечения', rarity: 'обычный', desc: '' };
  }
  function grantLoot(room, heroId, enemyName) {
    if (!heroId || !charactersOf(room)[heroId]) return null;
    var list = invListOf(room, heroId);
    invNormSlots(list);
    if (list.length >= INV_SLOTS) return null;
    var slot = nextFreeSlot(list);
    if (slot < 0) return null;
    var drop = rollLoot();
    var item = { id: uid('it'), name: drop.name, rarity: drop.rarity, desc: drop.desc || '', from: clean(enemyName, 60), t: now(), slot: slot };
    list.push(item);
    return item;
  }

  var INV_RARITIES = ['обычный', 'необычный', 'редкий', 'очень редкий', 'легендарный', 'артефакт'];
  function normRarity(v) { var x = clean(v || '', 20).toLowerCase(); return INV_RARITIES.indexOf(x) >= 0 ? x : 'обычный'; }
  function invListOf(room, userId) {
    if (!room.inventories || typeof room.inventories !== 'object') room.inventories = {};
    if (!Array.isArray(room.inventories[userId])) room.inventories[userId] = [];
    return room.inventories[userId];
  }
  var INV_SLOTS = 36;
  function invNormSlots(list) {
    var used = {};
    for (var i = 0; i < list.length; i++) {
      var it = list[i]; if (!it || typeof it !== 'object') continue;
      var sl = typeof it.slot === 'number' ? it.slot : -1;
      if (sl >= 0 && sl < INV_SLOTS && Math.floor(sl) === sl && !used[sl]) used[sl] = true;
      else delete it.slot;
    }
    for (var j = 0; j < list.length; j++) {
      var it2 = list[j]; if (!it2 || typeof it2 !== 'object' || typeof it2.slot === 'number') continue;
      for (var k = 0; k < INV_SLOTS; k++) { if (!used[k]) { it2.slot = k; used[k] = true; break; } }
    }
    return list;
  }
  function nextFreeSlot(list) {
    var used = {}; list.forEach(function (it) { if (it && typeof it.slot === 'number') used[it.slot] = true; });
    for (var k = 0; k < INV_SLOTS; k++) if (!used[k]) return k;
    return -1;
  }
  function starterInventory() {
    var L = (typeof window !== 'undefined') ? window.CXLoot : null;
    var kit = (L && typeof L.startingKit === 'function') ? L.startingKit() : [];
    return kit.map(function (k, i) { return { id: uid('it'), name: k.name, rarity: k.rarity || 'обычный', desc: k.desc || '', from: 'Начальное снаряжение', t: now(), slot: i }; });
  }
  function charactersOf(room) {
    if (!room.characters || typeof room.characters !== 'object') room.characters = {};
    return room.characters;
  }
  function sgnNum(n) { n = parseInt(n, 10) || 0; return (n >= 0 ? '+' : '') + n; }
  function cleanMonsterFields(b) {
    var name = clean(b.name, 40);
    if (name.length < 2) return { error: 'Название монстра — минимум 2 символа.' };
    var hp = Math.max(1, Math.min(999, parseInt(b.hp, 10) || 10));
    var acN = parseInt(b.ac, 10);
    var ac = isFinite(acN) && acN > 0 ? Math.max(1, Math.min(40, acN)) : null;
    var imN = parseInt(b.initMod, 10);
    var initMod = isFinite(imN) ? Math.max(-10, Math.min(20, imN)) : 0;
    return { name: name, hp: hp, ac: ac, initMod: initMod };
  }
  function rollDiceExpr(expr) {
    var s = String(expr || '').toLowerCase().replace(/\s+/g, '');
    var m = /^(\d{0,2})d(\d{1,3})([+-]\d{1,3})?$/.exec(s);
    if (!m) return null;
    var n = m[1] === '' ? 1 : parseInt(m[1], 10);
    var sides = parseInt(m[2], 10);
    if (!n || n > 50 || !sides || sides > 1000) return null;
    var mod = m[3] ? parseInt(m[3], 10) : 0;
    var rolls = []; for (var i = 0; i < n; i++) rolls.push(1 + Math.floor(Math.random() * sides));
    var total = rolls.reduce(function (a, b) { return a + b; }, 0) + mod;
    return { expr: n + 'd' + sides + (mod >= 0 ? '+' + mod : mod), rolls: rolls, mod: mod, total: total, sides: sides };
  }

  /* ================= Хост (мастер, ПК) ================= */
  function createHost(opts) {
    opts = opts || {};
    var hostUser = opts.user || {};
    var emit = opts.onMessage || function () {};
    var room = null;
    var peers = {};
    var closedAll = false;

    function addLog(kind, text, by) {
      if (!room) return;
      room.log.push({ id: uid('l'), t: now(), kind: kind, by: by || '', text: String(text).slice(0, 500) });
      if (room.log.length > 160) room.log = room.log.slice(-160);
      room.updatedAt = now();
    }
    function roomState() {
      return {
        id: room.id, name: room.name, system: room.system, gmId: room.gmId || null, gmName: room.gmName || 'Мастер',
        isOpen: !!room.isOpen, inviteCode: room.inviteCode, maxMembers: ROOM_MAX, p2p: true,
        members: room.members.map(function (m) { return { id: m.id, name: m.name, role: m.role, online: !!m.online }; }),
        log: room.log.slice(-80), turn: room.turn || null, round: room.round || 0, combat: room.combat || [],
        notes: room.notes || '', location: room.location || '', inventories: room.inventories || {}, characters: room.characters || {}, customMonsters: room.customMonsters || [], updatedAt: room.updatedAt || now()
      };
    }
    function sendToPeer(p, obj) {
      try { if (p.dc && p.dc.readyState === 'open') p.dc.send(JSON.stringify(obj)); } catch (e) {}
    }
    function broadcast() {
      if (!room) return;
      emit({ type: 'room_state', room: roomState() });
      Object.keys(peers).forEach(function (pid) {
        var p = peers[pid];
        if (p && p.authed && !p.closed) sendToPeer(p, { type: 'room_state', room: roomState() });
      });
    }

    function applyAction(member, msg, reply) {
      var meName = member.name;
      switch (msg.type) {
        case 'chat': {
          var text = clean(msg.text, 400);
          if (!text) return;
          addLog('chat', text, meName);
          return;
        }
        case 'dice': {
          var r = rollDiceExpr(msg.expr);
          if (!r) { reply('Формат броска: 2d6+3'); return; }
          var dtxt = meName + ' бросает ' + r.expr + ': ' + r.rolls.join(' + ') + (r.mod ? (r.mod > 0 ? ' + ' + r.mod : ' ' + r.mod) : '') + ' = ' + r.total;
          addLog('dice', dtxt, meName);
          return;
        }
        case 'combat_add': {
          var cname = clean(msg.name, 40); if (!cname) return;
          var heroId = clean(msg.heroId || '', 64);
          if (member.role !== 'gm' && !heroId) { reply('Только мастер может добавлять монстров и бойцов; вы можете добавить своего героя.'); return; }
          if (heroId && !/^[a-zA-Z0-9_-]{3,64}$/.test(heroId)) { reply('Некорректный герой.'); return; }
          if (heroId) {
            if ((room.combat || []).some(function (x) { return x.heroId === heroId; })) { reply('Этот герой уже добавлен в бой.'); return; }
            var chars0 = charactersOf(room);
            if (chars0[heroId] && chars0[heroId].ownerId !== member.id && member.role !== 'gm') { reply('Этот герой уже принадлежит другому игроку.'); return; }
          }
          var hp = Math.max(1, Math.min(999, parseInt(msg.hp, 10) || 10));
          var init = parseInt(msg.init, 10);
          var acN = parseInt(msg.ac, 10);
          var acVal = isFinite(acN) && acN > 0 ? Math.max(1, Math.min(40, acN)) : null;
          var imN = parseInt(msg.initMod, 10);
          var initModVal = isFinite(imN) ? Math.max(-10, Math.min(20, imN)) : 0;
          room.combat = room.combat || [];
          var ncombat = { id: uid('c'), name: cname, hp: hp, maxHp: hp, ac: acVal, initMod: initModVal, init: isFinite(init) ? init : null, active: false };
          if (heroId) {
            var chars = charactersOf(room);
            var heroName = clean(msg.heroName || cname, 40) || cname;
            if (!chars[heroId]) {
              chars[heroId] = { id: heroId, name: heroName, ownerId: member.id, ownerName: member.name, cls: clean(msg.heroCls || '', 40), level: parseInt(msg.heroLevel, 10) || 1, maxHp: hp, ac: acVal };
              if (!room.inventories || typeof room.inventories !== 'object') room.inventories = {};
              if (!Array.isArray(room.inventories[heroId])) {
                room.inventories[heroId] = starterInventory();
                addLog('system', heroName + ' получает начальное снаряжение (' + room.inventories[heroId].length + ' предм.).', member.name);
              }
            }
            if (window.CXRules) {
              chars[heroId].abilities = window.CXRules.normAbilities(msg.heroAbilities || null);
              chars[heroId].skills = window.CXRules.splitList(msg.heroSkills || '');
              chars[heroId].spells = window.CXRules.splitList(msg.heroSpells || '');
            }
            chars[heroId].maxHp = hp; chars[heroId].ac = acVal;
            ncombat.heroId = heroId; ncombat.ownerId = member.id;
          }
          room.combat.push(ncombat);
          if (room.combat.length === 1 && room.turn === null) room.turn = ncombat.id;
          addLog('system', meName + (heroId ? ' добавляет в бой своего героя: ' : ' добавляет в бой: ') + cname + ' (HP ' + hp + (acVal ? ', КД ' + acVal : '') + ').', meName);
          return;
        }
        case 'combat_edit': {
          if (member.role !== 'gm') { reply('Только мастер может изменять бой.'); return; }
          var ce = (room.combat || []).filter(function (x) { return x.id === msg.id; })[0]; if (!ce) return;
          var ceName = clean(msg.name, 40); if (ceName) ce.name = ceName;
          if (msg.maxHp != null) { var ceMh = Math.max(1, Math.min(999, parseInt(msg.maxHp, 10) || ce.maxHp)); ce.maxHp = ceMh; if (ce.hp > ceMh) ce.hp = ceMh; }
          if (msg.hp != null) { var ceHp = parseInt(msg.hp, 10); if (isFinite(ceHp)) ce.hp = Math.max(0, Math.min(ce.maxHp, ceHp)); }
          if (msg.ac !== undefined) { var ceAc = parseInt(msg.ac, 10); ce.ac = isFinite(ceAc) && ceAc > 0 ? Math.max(1, Math.min(40, ceAc)) : null; }
          if (msg.initMod !== undefined) { var ceIm = parseInt(msg.initMod, 10); ce.initMod = isFinite(ceIm) ? Math.max(-10, Math.min(20, ceIm)) : 0; }
          addLog('system', meName + ' меняет характеристики бойца ' + ce.name + ' (HP ' + ce.hp + '/' + ce.maxHp + (ce.ac ? ', КД ' + ce.ac : '') + ', иниц. ' + sgnNum(ce.initMod) + ').', meName);
          return;
        }
        case 'combat_remove': {
          if (member.role !== 'gm') { reply('Только мастер может изменять бой.'); return; }
          room.combat = (room.combat || []).filter(function (c) { return c.id !== msg.id; });
          if (room.turn === msg.id) room.turn = room.combat[0] ? room.combat[0].id : null;
          return;
        }
        case 'combat_damage':
        case 'combat_heal': {
          if (member.role !== 'gm') { reply('Только мастер может изменять бой.'); return; }
          var c = (room.combat || []).filter(function (x) { return x.id === msg.id; })[0]; if (!c) return;
          var amount = Math.max(0, Math.min(999, parseInt(msg.amount, 10) || 0));
          if (msg.type === 'combat_damage') {
            var blocked = 0;
            if (c.heroId && amount > 0 && window.CXRules) { var blk = window.CXRules.heroBlock(room, c.heroId); if (blk > 0) { blocked = Math.min(blk, amount); amount = Math.max(0, amount - blocked); } }
            var wasAlive = c.hp > 0;
            c.hp = Math.max(0, c.hp - amount);
            addLog('combat', meName + ': ' + c.name + ' получает ' + amount + ' урона' + (blocked ? ' (блок поглотил ' + blocked + ')' : '') + ' (осталось HP ' + c.hp + ').', meName);
            if (wasAlive && c.hp === 0 && !c.looted) {
              c.looted = true;
              if (!c.heroId) {
                var chars2 = charactersOf(room);
                var by = msg.by ? (room.combat || []).filter(function (x) { return x.id === msg.by; })[0] : null;
                var tc = (!by && room.turn) ? (room.combat || []).filter(function (x) { return x.id === room.turn; })[0] : null;
                var attacker = (by && by.heroId) ? by : ((tc && tc.heroId) ? tc : null);
                var killer = (attacker && chars2[attacker.heroId]) ? attacker.heroId : null;
                if (killer) {
                  var hName = chars2[killer].name;
                  var dropItem = grantLoot(room, killer, c.name);
                  if (dropItem) addLog('loot', hName + ' добивает ' + c.name + ' и получает добычу: ' + dropItem.name + ' (' + dropItem.rarity + ').', hName);
                  else addLog('system', 'Инвентарь ' + hName + ' полон (36 клеток) — добыча потеряна.', hName);
                } else {
                  addLog('system', c.name + ' побеждён, но герой-победитель не выбран — добыча потеряна.', meName);
                }
              }
            }
          } else {
            c.hp = Math.min(c.maxHp, c.hp + amount);
            addLog('combat', meName + ' лечит ' + c.name + ' на ' + amount + ' HP (сейчас ' + c.hp + ').', meName);
          }
          return;
        }
        case 'combat_init': {
          if (member.role !== 'gm') { reply('Только мастер может изменять бой.'); return; }
          var ci = (room.combat || []).filter(function (x) { return x.id === msg.id; })[0]; if (!ci) return;
          var roll = 1 + Math.floor(Math.random() * 20);
          var imod = ci.initMod || 0;
          ci.init = roll + imod;
          addLog('dice', meName + ' бросает инициативу для ' + ci.name + ': d20 = ' + roll + (imod ? (imod > 0 ? ' + ' + imod : ' ' + imod) + ' = ' + (roll + imod) : ''), meName);
          return;
        }
        case 'combat_next': {
          if (member.role !== 'gm') { reply('Только мастер может изменять бой.'); return; }
          if (!room.combat || !room.combat.length) return;
          var ordered = room.combat.slice().sort(function (a, b) { return (b.init == null ? -1 : b.init) - (a.init == null ? -1 : a.init); });
          var idx = ordered.findIndex(function (x) { return x.id === room.turn; });
          idx++;
          if (idx >= ordered.length) { idx = 0; room.round = (room.round || 0) + 1; }
          room.combat = ordered;
          room.turn = ordered[idx].id;
          if (!room.round) room.round = 1;
          addLog('system', 'Ход: ' + ordered[idx].name + ' (раунд ' + room.round + ').', meName);
          return;
        }
        case 'combat_reset': {
          if (member.role !== 'gm') { reply('Только мастер может изменять бой.'); return; }
          room.combat = []; room.turn = null; room.round = 0;
          addLog('system', meName + ' завершает бой.', meName);
          return;
        }
        case 'inventory_drop': {
          if (member.role !== 'gm') { reply('Только мастер может редактировать инвентари персонажей'); return; }
          var hd = charactersOf(room)[String(msg.userId || '')];
          if (!hd) { reply('Персонаж не найден'); return; }
          var invBefore = invListOf(room, hd.id);
          var invAfter = invBefore.filter(function (x) { return x.id !== msg.id; });
          if (invAfter.length !== invBefore.length) {
            invNormSlots(invAfter);
            room.inventories[hd.id] = invAfter;
            addLog('system', meName + ' убирает предмет из инвентаря ' + hd.name + '.', meName);
          }
          return;
        }
        case 'inventory_give': {
          if (member.role !== 'gm') { reply('Только мастер может редактировать инвентари персонажей'); return; }
          var gh = charactersOf(room)[String(msg.userId || '')];
          if (!gh) { reply('Персонаж не найден'); return; }
          var gName = clean(msg.name, 60);
          if (gName.length < 2) { reply('Название предмета — минимум 2 символа.'); return; }
          var gList = invListOf(room, gh.id);
          invNormSlots(gList);
          var gSlot = nextFreeSlot(gList);
          if (gSlot < 0) { reply('Инвентарь персонажа заполнен (36 клеток).'); return; }
          var gItem = { id: uid('it'), name: gName, rarity: normRarity(msg.rarity), desc: clean(msg.desc || '', 200), from: 'Мастер', t: now(), slot: gSlot };
          gList.push(gItem);
          addLog('loot', meName + ' выдаёт персонажу ' + gh.name + ' предмет: ' + gItem.name + ' (' + gItem.rarity + ').', meName);
          return;
        }
        case 'inventory_edit': {
          if (member.role !== 'gm') { reply('Только мастер может редактировать инвентари персонажей'); return; }
          var eh = charactersOf(room)[String(msg.userId || '')];
          if (!eh) { reply('Персонаж не найден'); return; }
          var eItem = invListOf(room, eh.id).filter(function (x) { return x.id === msg.id; })[0];
          if (!eItem) { reply('Предмет не найден'); return; }
          var eName = clean(msg.name, 60);
          if (eName.length < 2) { reply('Название предмета — минимум 2 символа.'); return; }
          eItem.name = eName;
          if (msg.rarity !== undefined) eItem.rarity = normRarity(msg.rarity);
          if (msg.desc !== undefined) eItem.desc = clean(msg.desc || '', 200);
          addLog('loot', meName + ' меняет предмет в инвентаре ' + eh.name + ': ' + eItem.name + ' (' + eItem.rarity + ').', meName);
          return;
        }
        case 'inventory_move': {
          if (member.role !== 'gm') { reply('Только мастер может редактировать инвентари персонажей'); return; }
          var mh = charactersOf(room)[String(msg.userId || '')];
          if (!mh) { reply('Персонаж не найден'); return; }
          var mList = invListOf(room, mh.id);
          invNormSlots(mList);
          var mItem = mList.filter(function (x) { return x.id === msg.id; })[0];
          if (!mItem) { reply('Предмет не найден'); return; }
          var mSlot = parseInt(msg.slot, 10);
          if (!isFinite(mSlot) || mSlot < 0 || mSlot >= INV_SLOTS) return;
          var mOther = mList.filter(function (x) { return x.id !== mItem.id && x.slot === mSlot; })[0];
          if (mOther) { mOther.slot = mItem.slot; mItem.slot = mSlot; } else { mItem.slot = mSlot; }
          addLog('system', meName + ' перемещает предмет «' + mItem.name + '» в инвентаре ' + mh.name + '.', meName);
          return;
        }
        case 'hero_action': {
          if (!window.CXRules) { reply('Правила боя не загрузились — обновите страницу.'); return; }
          var hres = window.CXRules.useHeroAction(room, { id: member.id, role: member.role, name: member.name }, msg);
          if (hres && hres.error) { reply(hres.error); return; }
          (hres.logs || []).forEach(function (l) { addLog(l.kind || 'combat', l.text, l.by || meName); });
          if (hres.kill) {
            var hchars = charactersOf(room);
            var khName = (hchars[hres.kill.heroId] && hchars[hres.kill.heroId].name) || hres.kill.heroName;
            var kdrop = grantLoot(room, hres.kill.heroId, hres.kill.monsterName);
            if (kdrop) addLog('loot', khName + ' добивает ' + hres.kill.monsterName + ' и получает добычу: ' + kdrop.name + ' (' + kdrop.rarity + ').', khName);
            else addLog('system', 'Инвентарь ' + khName + ' полон (36 клеток) — добыча потеряна.', khName);
          }
          return;
        }
        case 'monster_save': {
          if (member.role !== 'gm') { reply('Только мастер может создавать и менять монстров'); return; }
          var cm = cleanMonsterFields(msg);
          if (cm.error) { reply(cm.error); return; }
          room.customMonsters = Array.isArray(room.customMonsters) ? room.customMonsters : [];
          var mon = msg.id ? room.customMonsters.filter(function (x) { return x.id === msg.id; })[0] : null;
          if (mon) {
            mon.name = cm.name; mon.hp = cm.hp; mon.ac = cm.ac; mon.initMod = cm.initMod;
            addLog('system', meName + ' меняет монстра «' + mon.name + '» (HP ' + mon.hp + ', КД ' + (mon.ac || '—') + ', иниц. ' + sgnNum(mon.initMod) + ').', meName);
          } else {
            if (room.customMonsters.length >= 100) { reply('Слишком много своих монстров (до 100).'); return; }
            mon = { id: uid('m'), name: cm.name, hp: cm.hp, ac: cm.ac, initMod: cm.initMod };
            room.customMonsters.push(mon);
            addLog('system', meName + ' создаёт монстра «' + mon.name + '» (HP ' + mon.hp + ', КД ' + (mon.ac || '—') + ', иниц. ' + sgnNum(mon.initMod) + ').', meName);
          }
          return;
        }
        case 'monster_delete': {
          if (member.role !== 'gm') { reply('Только мастер может создавать и менять монстров'); return; }
          var mdList = Array.isArray(room.customMonsters) ? room.customMonsters : [];
          var mdMon = mdList.filter(function (x) { return x.id === msg.id; })[0];
          if (mdMon) {
            room.customMonsters = mdList.filter(function (x) { return x.id !== msg.id; });
            addLog('system', meName + ' удаляет своего монстра «' + mdMon.name + '».', meName);
          }
          return;
        }
        case 'set_location': {
          if (member.role !== 'gm') { reply('Только мастер может выбирать локацию.'); return; }
          var locIdP2P = String(msg.location || '').trim().slice(0, 40).replace(/[^a-zA-Z0-9_-]/g, '');
          room.location = locIdP2P;
          addLog('system', meName + (locIdP2P ? ' выбирает локацию поля боя.' : ' сбрасывает локацию поля боя.'), meName);
          return;
        }
        case 'notes': {
          if (member.role !== 'gm') { reply('Только мастер может менять заметки мастера.'); return; }
          room.notes = String(msg.notes || '').slice(0, 4000);
          addLog('system', meName + ' обновляет заметки мастера.', meName);
          return;
        }
        default:
          reply('Неизвестное действие');
      }
    }

    function disposePeer(peer) {
      if (!peer || peer.closed) return;
      peer.closed = true;
      clearTimeout(peer.authTimer);
      try { if (peer.dc) peer.dc.close(); } catch (e) {}
      try { peer.pc.close(); } catch (e) {}
      delete peers[peer.pid];
    }
    function onPeerGone(peer) {
      if (!peer || peer.closed) return;
      var wasAuthed = peer.authed, memId = peer.memberId, pname = peer.name || 'Игрок';
      var reject = peer._rejectConnected;
      disposePeer(peer);
      if (reject) reject(new Error('Соединение закрыто.'));
      if (wasAuthed && room) {
        room.members = room.members.filter(function (m) { return m.id !== memId; });
        addLog('system', pname + ' покидает стол.', pname);
        broadcast();
      }
    }

    function register(peer, msg) {
      if (!room) { sendToPeer(peer, { type: 'error', message: 'Стол ещё не создан.' }); return; }
      var name = clean(msg.user && msg.user.name, 40) || 'Игрок';
      if (room.members.length >= ROOM_MAX) { sendToPeer(peer, { type: 'error', message: 'Комната заполнена: максимум ' + ROOM_MAX + ' человек (мастер и ' + (ROOM_MAX - 1) + ' игроков).' }); return; }
      var memberId = 'p_' + peer.pid;
      var m = room.members.filter(function (x) { return x.id === memberId; })[0];
      if (!m) { m = { id: memberId, name: name, role: 'player', online: true }; room.members.push(m); }
      else { m.name = name; m.online = true; }
      peer.authed = true; peer.memberId = memberId; peer.name = name;
      clearTimeout(peer.authTimer);
      sendToPeer(peer, { type: 'auth_ok', user: { id: memberId, name: name, guest: true, local: true, p2p: true }, rooms: [] });
      addLog('system', name + ' присоединяется к столу.', name);
      if (peer._resolveConnected) { peer._resolveConnected({ memberId: memberId, name: name }); peer._resolveConnected = null; peer._rejectConnected = null; }
      broadcast();
    }

    function wirePeer(peer, dc) {
      peer.dc = dc;
      dc.onopen = function () {
        peer.authTimer = setTimeout(function () {
          if (!peer.authed) { try { dc.close(); } catch (e) {} onPeerGone(peer); }
        }, 12000);
      };
      dc.onmessage = function (ev) {
        var msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (!msg || typeof msg.type !== 'string') return;
        if (!peer.authed) {
          if (msg.type === 'auth' && msg.user) register(peer, msg);
          return;
        }
        if (!room) return;
        var member = room.members.filter(function (m) { return m.id === peer.memberId; })[0];
        if (!member) { sendToPeer(peer, { type: 'error', message: 'Вы не в этой комнате' }); return; }
        function reply(text) { sendToPeer(peer, { type: 'error', message: text }); }
        if (msg.type === 'ping') { sendToPeer(peer, { type: 'pong' }); return; }
        if (msg.type === 'room_list') { sendToPeer(peer, { type: 'room_list', rooms: [] }); return; }
        if (msg.type === 'kick') { reply('Только мастер может исключать игроков'); return; }
        if (msg.type === 'leave_room') {
          room.members = room.members.filter(function (m) { return m.id !== peer.memberId; });
          addLog('system', peer.name + ' покидает стол.', peer.name);
          sendToPeer(peer, { type: 'room_list', rooms: [] });
          var old = peer; old.authed = false; disposePeer(old);
          broadcast();
          return;
        }
        applyAction(member, msg, reply);
        broadcast();
      };
      dc.onclose = function () { onPeerGone(peer); };
      dc.onerror = function () {};
      peer.pc.onconnectionstatechange = function () {
        var st = peer.pc && peer.pc.connectionState;
        if (st === 'failed' || st === 'closed') onPeerGone(peer);
      };
      peer.pc.oniceconnectionstatechange = function () {
        if (peer.pc && peer.pc.iceConnectionState === 'failed') onPeerGone(peer);
      };
    }

    async function newOffer() {
      if (!room) throw new Error('Сначала создайте P2P-стол.');
      if (closedAll) throw new Error('Соединение закрыто.');
      if (room.members.length >= ROOM_MAX) throw new Error('Комната заполнена: максимум ' + ROOM_MAX + ' человек.');
      // Убираем старые неиспользованные приглашения (старше 15 минут).
      Object.keys(peers).forEach(function (pid) {
        var p = peers[pid];
        if (p && !p.authed && p.createdAt && now() - p.createdAt > 15 * 60 * 1000) disposePeer(p);
      });
      var pid = Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 4);
      var pc = makePc();
      var peer = { pid: pid, pc: pc, dc: null, authed: false, closed: false, createdAt: now(), authTimer: null };
      peers[pid] = peer;
      peer.connected = new Promise(function (resolve, reject) { peer._resolveConnected = resolve; peer._rejectConnected = reject; });
      wirePeer(peer, pc.createDataChannel('cx', { ordered: true }));
      var offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitIce(pc, 4000);
      var sdp = pc.localDescription && pc.localDescription.sdp;
      if (!sdp) { disposePeer(peer); throw new Error('Не удалось подготовить приглашение.'); }
      var code = PREFIX_O + await pack({ t: 'o', pid: pid, sdp: sdp });
      return { code: code, link: makeLink(code), pid: pid };
    }

    async function acceptAnswer(input) {
      if (!room) throw new Error('Сначала создайте P2P-стол.');
      var code = extractCode(input);
      if (code.indexOf(PREFIX_A) !== 0) throw new Error('Это не код-ответ (нужен код, начинающийся на CXP1A…).');
      var payload;
      try { payload = await unpack(code.slice(PREFIX_A.length)); } catch (e) { throw new Error('Повреждённый код-ответ. Скопируйте его целиком.'); }
      var peer = payload && peers[payload.pid];
      if (!peer || peer.closed) throw new Error('Приглашение устарело — нажмите «Новое приглашение» и отправьте другу свежую ссылку.');
      if (!payload.sdp) throw new Error('Повреждённый код-ответ.');
      try { await peer.pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp }); }
      catch (e) { throw new Error('Не удалось применить код-ответ. Попросите друга нажать «Принять приглашение» ещё раз и пришлите новый код.'); }
      var timeout = new Promise(function (_, reject) {
        setTimeout(function () { reject(new Error('Друг не подключился за 25 секунд. Проверьте, что он открыл ссылку и отправил именно этот код-ответ; при необходимости создайте новое приглашение.')); }, 25000);
      });
      return await Promise.race([peer.connected, timeout]);
    }

    function closeAllPeers() {
      Object.keys(peers).forEach(function (pid) { var p = peers[pid]; if (p) { if (p._rejectConnected) p._rejectConnected(new Error('Соединение закрыто.')); disposePeer(p); } });
      peers = {};
    }

    function send(msg) {
      msg = msg || {};
      if (closedAll) return;
      if (msg.type === 'create_room') {
        if (room) { emit({ type: 'error', message: 'P2P-стол уже создан.' }); return; }
        var uname = clean(hostUser.name || hostUser.displayName, 40) || 'Мастер';
        var id = roomId8();
        room = {
          id: id, name: clean(msg.name, 40) || 'P2P-кампания', system: clean(msg.system || 'D&D 5e', 20),
          gmId: hostUser.id || 'gm', gmName: uname, isOpen: false, inviteCode: code6(),
          members: [{ id: hostUser.id || 'gm', name: uname, role: 'gm', online: true }],
          log: [], turn: null, round: 0, combat: [], notes: '', location: '', inventories: {}, characters: {}, customMonsters: [], createdAt: now(), updatedAt: now()
        };
        addLog('system', uname + ' создаёт комнату «' + room.name + '» (P2P).', uname);
        emit({ type: 'room_created', roomId: id });
        emit({ type: 'room_state', room: roomState() });
        return;
      }
      if (!room) { emit({ type: 'error', message: 'Сначала создайте P2P-стол.' }); return; }
      if (msg.type === 'room_list') { emit({ type: 'room_list', rooms: [] }); return; }
      if (msg.type === 'ping') { emit({ type: 'pong' }); return; }
      if (msg.type === 'leave_room') {
        closeAllPeers();
        room = null;
        emit({ type: 'room_list', rooms: [] });
        return;
      }
      if (msg.type === 'kick') {
        var member = room.members.filter(function (m) { return m.id === msg.userId; })[0];
        if (!member || member.role === 'gm') return;
        var kp = null;
        Object.keys(peers).forEach(function (pid) { if (peers[pid] && peers[pid].memberId === member.id) kp = peers[pid]; });
        room.members = room.members.filter(function (m) { return m.id !== msg.userId; });
        addLog('system', member.name + ' исключён из комнаты.', hostUser.name || 'Мастер');
        if (kp) { sendToPeer(kp, { type: 'kicked', roomId: room.id }); disposePeer(kp); }
        broadcast();
        return;
      }
      var hostMember = room.members.filter(function (m) { return m.role === 'gm'; })[0] || room.members[0];
      applyAction(hostMember, msg, function (text) { emit({ type: 'error', message: text }); });
      broadcast();
    }

    function close() {
      closedAll = true;
      closeAllPeers();
      room = null;
    }

    return { role: 'host', isHost: true, send: send, newOffer: newOffer, acceptAnswer: acceptAnswer, close: close };
  }

  /* ================= Гость (телефон) ================= */
  function createGuest(opts) {
    opts = opts || {};
    var guestUser = opts.user || {};
    var emit = opts.onMessage || function () {};
    var pc = null, dc = null, closed = false, waitTimer = null, connectedOnce = false;

    function onClosed(message) {
      if (closed) return;
      clearTimeout(waitTimer);
      waitTimer = null;
      emit({ type: 'p2p_closed', message: message || 'P2P-соединение закрыто.' });
    }
    function clearWait() {
      if (waitTimer) { clearTimeout(waitTimer); waitTimer = null; }
      connectedOnce = true;
    }
    function wire() {
      if (!dc) return;
      dc.onopen = function () {
        try { dc.send(JSON.stringify({ type: 'auth', user: { id: guestUser.id, name: guestUser.name || guestUser.displayName || 'Игрок' } })); } catch (e) {}
      };
      dc.onmessage = function (ev) {
        var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (!m || typeof m.type !== 'string') return;
        if (!connectedOnce) clearWait();
        emit(m);
      };
      dc.onclose = function () { if (!closed) onClosed(connectedOnce ? 'Связь с мастером потеряна.' : 'Не удалось соединиться с мастером. Попробуйте создать новое приглашение.'); };
      dc.onerror = function () {};
    }

    async function join(input) {
      if (closed) throw new Error('Соединение закрыто.');
      if (pc) { try { pc.close(); } catch (e) {} pc = null; dc = null; }
      var code = extractCode(input);
      if (code.indexOf(PREFIX_O) !== 0) throw new Error('Это не ссылка-приглашение мастера (нужен код, начинающийся на CXP1O…).');
      var payload;
      try { payload = await unpack(code.slice(PREFIX_O.length)); } catch (e) { throw new Error('Повреждённое приглашение. Скопируйте ссылку-приглашение целиком.'); }
      if (!payload || !payload.sdp) throw new Error('Повреждённое приглашение. Попросите мастера скинуть ссылку ещё раз.');
      pc = makePc();
      pc.ondatachannel = function (ev) { dc = ev.channel; wire(); };
      pc.onconnectionstatechange = function () {
        if (!pc) return;
        if (pc.connectionState === 'failed') onClosed('Не удалось установить прямое соединение: похоже, сеть слишком строгая (симметричный NAT). Попробуйте Wi‑Fi или другое мобильное соединение.');
      };
      pc.oniceconnectionstatechange = function () {
        if (pc && pc.iceConnectionState === 'failed') onClosed('Не удалось установить прямое соединение: похоже, сеть слишком строгая (симметричный NAT). Попробуйте Wi‑Fi или другое мобильное соединение.');
      };
      await pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp });
      var answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitIce(pc, 4000);
      var sdp = pc.localDescription && pc.localDescription.sdp;
      if (!sdp) throw new Error('Не удалось подготовить код-ответ.');
      var outCode = PREFIX_A + await pack({ t: 'a', pid: payload.pid, sdp: sdp });
      clearTimeout(waitTimer);
      waitTimer = setTimeout(function () {
        if (!connectedOnce && !closed) onClosed('Мастер не подключил ваш код-ответ. Проверьте, что вы отправили ему код целиком, или попросите новое приглашение.');
      }, 180000);
      return { code: outCode };
    }

    function send(msg) {
      if (!dc || dc.readyState !== 'open') { emit({ type: 'error', message: 'Нет соединения с мастером. Подождите немного или попросите новое приглашение.' }); return; }
      try { dc.send(JSON.stringify(msg || {})); } catch (e) { emit({ type: 'error', message: 'Не удалось отправить сообщение мастеру.' }); }
    }

    function close() {
      closed = true;
      clearTimeout(waitTimer); waitTimer = null;
      try { if (dc) dc.close(); } catch (e) {}
      try { if (pc) pc.close(); } catch (e) {}
      dc = null; pc = null;
    }

    return { role: 'guest', isHost: false, join: join, send: send, close: close };
  }

  window.CXP2P = {
    createHost: createHost,
    createGuest: createGuest,
    extractCode: extractCode,
    makeLink: makeLink,
    ICE: ICE
  };
})();
