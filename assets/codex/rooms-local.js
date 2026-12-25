/* Локальные комнаты игрового стола для статической версии (GitHub Pages, file://):
   работают без сервера между вкладками и окнами одного браузера.
   Состояние комнат хранится в localStorage (codex_rooms_v1), синхронизация — через
   BroadcastChannel и событие storage; присутствие участников — по heartbeat в localStorage. */
(function () {
  'use strict';
  var KEY = 'codex_rooms_v1';
  var CH = 'codex-rooms-v1';
  var TTL = 8000;
  var TOUCH_MS = 2500;
  var ROOM_MAX = 8; // человек в комнате: мастер + 7 игроков

  function now() { return Date.now(); }
  function uid(prefix) { return prefix + '_' + Math.random().toString(36).slice(2, 10); }
  function cleanText(v, max) { return String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max || 200); }
  function cleanRoomName(v) { return cleanText(v, 40) || 'Новая кампания'; }
  function code6() { return Math.floor(Math.random() * 0xffffff).toString(16).toUpperCase().padStart(6, '0'); }
  function roomId8() {
    var chars = '0123456789abcdef', s = '';
    for (var i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }

  function readDoc() {
    try {
      var d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!d || typeof d !== 'object') d = {};
      if (!d.rooms || typeof d.rooms !== 'object') d.rooms = {};
      return d;
    } catch (e) { return { rooms: {} }; }
  }
  function writeDoc(doc) { try { localStorage.setItem(KEY, JSON.stringify(doc)); } catch (e) {} }

  function prunePresence(room) {
    var t = now(), p = room.presence || {};
    Object.keys(p).forEach(function (cid) { if (!p[cid] || !(t - p[cid].ts < TTL)) delete p[cid]; });
    room.presence = p;
  }
  function onlineSet(room) {
    prunePresence(room);
    var set = {}, p = room.presence;
    Object.keys(p).forEach(function (cid) { set[p[cid].userId] = true; });
    return set;
  }
  function publicRoom(r) {
    var on = onlineSet(r);
    return {
      id: r.id, name: r.name, system: r.system, gmName: r.gmName, members: r.members.length, max: ROOM_MAX,
      online: r.members.filter(function (m) { return on[m.id]; }).length, round: r.round || 0, local: true
    };
  }
  function roomState(r) {
    var on = onlineSet(r);
    return {
      id: r.id, name: r.name, system: r.system, gmId: r.gmId || null, gmName: r.gmName || 'Мастер',
      isOpen: !!r.isOpen, inviteCode: r.inviteCode, maxMembers: ROOM_MAX, local: true,
      members: r.members.map(function (m) { return { id: m.id, name: m.name, role: m.role, online: !!on[m.id] }; }),
      log: (r.log || []).slice(-80), turn: r.turn || null, round: r.round || 0, combat: r.combat || [],
      notes: r.notes || '', location: r.location || '', inventories: r.inventories || {}, characters: r.characters || {}, customMonsters: r.customMonsters || [], updatedAt: r.updatedAt || now()
    };
  }
  function addLog(room, kind, text, by) {
    room.log = room.log || [];
    room.log.push({ id: uid('l'), t: now(), kind: kind, by: by || '', text: String(text).slice(0, 500) });
    if (room.log.length > 160) room.log = room.log.slice(-160);
    room.updatedAt = now();
  }
  function publicList(doc) {
    var out = [];
    Object.keys(doc.rooms).forEach(function (id) {
      var r = doc.rooms[id];
      if (r && r.isOpen) out.push(publicRoom(r));
    });
    return out;
  }
  function findRoom(doc, code) {
    var key = String(code == null ? '' : code).trim();
    if (!key) return null;
    if (doc.rooms[key]) return doc.rooms[key];
    var up = key.toUpperCase();
    var ids = Object.keys(doc.rooms);
    for (var i = 0; i < ids.length; i++) {
      var r = doc.rooms[ids[i]];
      if (r && r.inviteCode && String(r.inviteCode).toUpperCase() === up) return r;
    }
    return null;
  }
  function rollLoot() {
    var L = window.CXLoot;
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
    var item = { id: uid('it'), name: drop.name, rarity: drop.rarity, desc: drop.desc || '', from: cleanText(enemyName, 60), t: now(), slot: slot };
    list.push(item);
    return item;
  }
  var INV_RARITIES = ['обычный', 'необычный', 'редкий', 'очень редкий', 'легендарный', 'артефакт'];
  function normRarity(v) { var x = cleanText(v || '', 20).toLowerCase(); return INV_RARITIES.indexOf(x) >= 0 ? x : 'обычный'; }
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
    var L = window.CXLoot;
    var kit = (L && typeof L.startingKit === 'function') ? L.startingKit() : [];
    return kit.map(function (k, i) { return { id: uid('it'), name: k.name, rarity: k.rarity || 'обычный', desc: k.desc || '', from: 'Начальное снаряжение', t: now(), slot: i }; });
  }
  function charactersOf(room) {
    if (!room.characters || typeof room.characters !== 'object') room.characters = {};
    return room.characters;
  }
  function sgnNum(n) { n = parseInt(n, 10) || 0; return (n >= 0 ? '+' : '') + n; }
  function cleanMonsterFields(b) {
    var name = cleanText(b.name, 40);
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

  window.CXLocalRooms = {
    connect: function (opts) {
      var user = opts.user, emit = opts.onMessage;
      var clientId = uid('cli');
      var myRoom = null;
      var channel = null;
      try { if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(CH); } catch (e) { channel = null; }

      function broadcast() { try { if (channel) channel.postMessage({ type: 'sync', from: clientId }); } catch (e) {} }
      function touch() {
        if (!myRoom) return;
        var doc = readDoc(), room = doc.rooms[myRoom]; if (!room) return;
        var p = room.presence || {}; room.presence = p;
        var cur = p[clientId];
        if (!cur || cur.userId !== user().id) p[clientId] = { userId: user().id, ts: now() };
        else if (now() - cur.ts >= TOUCH_MS - 600) cur.ts = now();
        else return;
        writeDoc(doc); broadcast();
      }
      function emitForMe(msgs) { (msgs || []).forEach(function (m) { emit(m); }); }
      function refreshFromDoc() {
        var doc = readDoc();
        if (myRoom) {
          var room = doc.rooms[myRoom];
          var meNow = user();
          if (!room || !meNow || !room.members.some(function (m) { return m.id === meNow.id; })) {
            var wasId = myRoom; myRoom = null;
            emit({ type: room ? 'kicked' : 'room_closed', roomId: wasId });
            emit({ type: 'room_list', rooms: publicList(doc) });
            return;
          }
          emit({ type: 'room_state', room: roomState(room) });
        } else {
          emit({ type: 'room_list', rooms: publicList(doc) });
        }
      }
      var refreshTimer = null;
      function scheduleRefresh() { if (refreshTimer) return; refreshTimer = setTimeout(function () { refreshTimer = null; refreshFromDoc(); }, 30); }

      if (channel) channel.onmessage = function (ev) { if (ev.data && ev.data.type === 'sync' && ev.data.from !== clientId) scheduleRefresh(); };
      var onStorage = function (e) { if (e.key === KEY) scheduleRefresh(); };
      window.addEventListener('storage', onStorage);

      var touchTimer = setInterval(touch, TOUCH_MS);
      var onLeave = function () { removePresence(); };
      window.addEventListener('pagehide', onLeave);
      window.addEventListener('beforeunload', onLeave);

      function removePresence() {
        if (!myRoom) return;
        var doc = readDoc(), room = doc.rooms[myRoom]; var rid = myRoom; myRoom = null;
        if (!room) return;
        if (room.presence) delete room.presence[clientId];
        prunePresence(room);
        var anyone = Object.keys(room.presence || {}).length > 0;
        if (!anyone && !room.isOpen) { delete doc.rooms[rid]; }
        writeDoc(doc); broadcast();
      }

      function ensureRoom(doc, msg) {
        if (!myRoom) { emit({ type: 'error', message: 'Вы не в комнате' }); return null; }
        var room = doc.rooms[myRoom];
        if (!room) { myRoom = null; emit({ type: 'error', message: 'Комната не найдена' }); return null; }
        var member = room.members.filter(function (x) { return x.id === user().id; })[0];
        if (!member) { myRoom = null; emit({ type: 'error', message: 'Вы не в этой комнате' }); return null; }
        return { room: room, member: member };
      }

      function handle(msg) {
        msg = msg || {};
        var me = user();
        if (!me) { emit({ type: 'error', message: 'Нужно войти в аккаунт' }); return; }
        var doc = readDoc();
        var out = [];
        switch (msg.type) {
          case 'room_list': out.push({ type: 'room_list', rooms: publicList(doc) }); break;
          case 'ping': out.push({ type: 'pong' }); break;
          case 'create_room': {
            var id = roomId8();
            while (doc.rooms[id]) id = roomId8();
            var invite = code6();
            var room = {
              id: id, name: cleanRoomName(msg.name), system: cleanText(msg.system || 'D&D 5e', 20), gmId: me.id, gmName: me.name,
              isOpen: msg.isOpen !== false, inviteCode: invite,
              members: [{ id: me.id, name: me.name, role: 'gm' }],
              log: [], turn: null, round: 0, combat: [], notes: '', location: '', inventories: {}, characters: {}, customMonsters: [], presence: {},
              createdAt: now(), updatedAt: now()
            };
            room.presence[clientId] = { userId: me.id, ts: now() };
            doc.rooms[id] = room;
            addLog(room, 'system', me.name + ' создаёт комнату «' + room.name + '».', me.name);
            if (myRoom && myRoom !== id) removePresenceInDoc(doc);
            myRoom = id;
            writeDoc(doc); broadcast();
            out.push({ type: 'room_created', roomId: id });
            out.push({ type: 'room_state', room: roomState(room) });
            break;
          }
          case 'join_room': {
            var r2 = findRoom(doc, msg.roomId);
            if (!r2) { out.push({ type: 'error', message: 'Комната не найдена. Проверьте код приглашения или ID комнаты.' }); break; }
            var already = r2.members.some(function (m) { return m.id === me.id; });
            var code = String(msg.inviteCode || msg.roomId || '').trim().toUpperCase();
            if (!already && !r2.isOpen && !(code && code === String(r2.inviteCode || '').toUpperCase())) {
              out.push({ type: 'error', message: 'Комната закрыта. Нужен код приглашения.' }); break;
            }
            if (!already) {
              if (r2.members.length >= ROOM_MAX) { out.push({ type: 'error', message: 'Комната заполнена: максимум ' + ROOM_MAX + ' человек (мастер и ' + (ROOM_MAX - 1) + ' игроков).' }); break; }
              r2.members.push({ id: me.id, name: me.name, role: r2.gmId === me.id ? 'gm' : 'player' });
              addLog(r2, 'system', me.name + ' присоединяется к столу.', me.name);
            }
            if (myRoom && myRoom !== r2.id) removePresenceInDoc(doc);
            myRoom = r2.id;
            r2.presence = r2.presence || {};
            r2.presence[clientId] = { userId: me.id, ts: now() };
            r2.members.forEach(function (m) { if (m.id === me.id) m.name = me.name; });
            writeDoc(doc); broadcast();
            out.push({ type: 'room_state', room: roomState(r2) });
            break;
          }
          case 'leave_room': {
            removePresenceInDoc(doc);
            writeDoc(doc); broadcast();
            out.push({ type: 'room_list', rooms: publicList(doc) });
            break;
          }
          default: {
            var ctx = ensureRoom(doc, msg); if (!ctx) break;
            var room3 = ctx.room, member = ctx.member;
            if (msg.type === 'chat') {
              var text = cleanText(msg.text, 400); if (!text) break;
              addLog(room3, 'chat', text, me.name);
            } else if (msg.type === 'dice') {
              var r = rollDiceExpr(msg.expr);
              if (!r) { out.push({ type: 'error', message: 'Формат броска: 2d6+3' }); break; }
              var dtxt = me.name + ' бросает ' + r.expr + ': ' + r.rolls.join(' + ') + (r.mod ? (r.mod > 0 ? ' + ' + r.mod : ' ' + r.mod) : '') + ' = ' + r.total;
              addLog(room3, 'dice', dtxt, me.name);
            } else if (msg.type === 'combat_add') {
              var cname = cleanText(msg.name, 40); if (!cname) break;
              var heroId = cleanText(msg.heroId || '', 64);
              if (member.role !== 'gm' && !heroId) { out.push({ type: 'error', message: 'Только мастер может добавлять монстров и бойцов; вы можете добавить своего героя.' }); break; }
              if (heroId && !/^[a-zA-Z0-9_-]{3,64}$/.test(heroId)) { out.push({ type: 'error', message: 'Некорректный герой.' }); break; }
              if (heroId) {
                if ((room3.combat || []).some(function (x) { return x.heroId === heroId; })) { out.push({ type: 'error', message: 'Этот герой уже добавлен в бой.' }); break; }
                var chars0 = charactersOf(room3);
                if (chars0[heroId] && chars0[heroId].ownerId !== member.id && member.role !== 'gm') { out.push({ type: 'error', message: 'Этот герой уже принадлежит другому игроку.' }); break; }
              }
              var hp = Math.max(1, Math.min(999, parseInt(msg.hp, 10) || 10));
              var init = parseInt(msg.init, 10);
              var acN = parseInt(msg.ac, 10);
              var acVal = isFinite(acN) && acN > 0 ? Math.max(1, Math.min(40, acN)) : null;
              var imN = parseInt(msg.initMod, 10);
              var initModVal = isFinite(imN) ? Math.max(-10, Math.min(20, imN)) : 0;
              room3.combat = room3.combat || [];
              var ncombat = { id: uid('c'), name: cname, hp: hp, maxHp: hp, ac: acVal, initMod: initModVal, init: isFinite(init) ? init : null, active: false };
              if (heroId) {
                var chars = charactersOf(room3);
                var heroName = cleanText(msg.heroName || cname, 40) || cname;
                if (!chars[heroId]) {
                  chars[heroId] = { id: heroId, name: heroName, ownerId: member.id, ownerName: member.name, cls: cleanText(msg.heroCls || '', 40), level: parseInt(msg.heroLevel, 10) || 1, maxHp: hp, ac: acVal };
                  if (!room3.inventories || typeof room3.inventories !== 'object') room3.inventories = {};
                  if (!Array.isArray(room3.inventories[heroId])) {
                    room3.inventories[heroId] = starterInventory();
                    addLog(room3, 'system', heroName + ' получает начальное снаряжение (' + room3.inventories[heroId].length + ' предм.).', member.name);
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
              room3.combat.push(ncombat);
              if (room3.combat.length === 1 && room3.turn === null) room3.turn = ncombat.id;
              addLog(room3, 'system', me.name + (heroId ? ' добавляет в бой своего героя: ' : ' добавляет в бой: ') + cname + ' (HP ' + hp + (acVal ? ', КД ' + acVal : '') + ').', me.name);
            } else if (msg.type === 'combat_edit') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может изменять бой.' }); break; }
              var ce = (room3.combat || []).filter(function (x) { return x.id === msg.id; })[0]; if (!ce) break;
              var ceName = cleanText(msg.name, 40); if (ceName) ce.name = ceName;
              if (msg.maxHp != null) { var ceMh = Math.max(1, Math.min(999, parseInt(msg.maxHp, 10) || ce.maxHp)); ce.maxHp = ceMh; if (ce.hp > ceMh) ce.hp = ceMh; }
              if (msg.hp != null) { var ceHp = parseInt(msg.hp, 10); if (isFinite(ceHp)) ce.hp = Math.max(0, Math.min(ce.maxHp, ceHp)); }
              if (msg.ac !== undefined) { var ceAc = parseInt(msg.ac, 10); ce.ac = isFinite(ceAc) && ceAc > 0 ? Math.max(1, Math.min(40, ceAc)) : null; }
              if (msg.initMod !== undefined) { var ceIm = parseInt(msg.initMod, 10); ce.initMod = isFinite(ceIm) ? Math.max(-10, Math.min(20, ceIm)) : 0; }
              addLog(room3, 'system', me.name + ' меняет характеристики бойца ' + ce.name + ' (HP ' + ce.hp + '/' + ce.maxHp + (ce.ac ? ', КД ' + ce.ac : '') + ', иниц. ' + sgnNum(ce.initMod) + ').', me.name);
            } else if (msg.type === 'combat_remove') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может изменять бой.' }); break; }
              room3.combat = (room3.combat || []).filter(function (c) { return c.id !== msg.id; });
              if (room3.turn === msg.id) room3.turn = room3.combat[0] ? room3.combat[0].id : null;
            } else if (msg.type === 'combat_damage' || msg.type === 'combat_heal') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может изменять бой.' }); break; }
              var c = (room3.combat || []).filter(function (x) { return x.id === msg.id; })[0]; if (!c) break;
              var amount = Math.max(0, Math.min(999, parseInt(msg.amount, 10) || 0));
              if (msg.type === 'combat_damage') {
                var blocked = 0;
                if (c.heroId && amount > 0 && window.CXRules) { var blk = window.CXRules.heroBlock(room3, c.heroId); if (blk > 0) { blocked = Math.min(blk, amount); amount = Math.max(0, amount - blocked); } }
                var wasAlive = c.hp > 0;
                c.hp = Math.max(0, c.hp - amount);
                addLog(room3, 'combat', me.name + ': ' + c.name + ' получает ' + amount + ' урона' + (blocked ? ' (блок поглотил ' + blocked + ')' : '') + ' (осталось HP ' + c.hp + ').', me.name);
                if (wasAlive && c.hp === 0 && !c.looted) {
                  c.looted = true;
                  if (!c.heroId) {
                    var chars2 = charactersOf(room3);
                    var by = msg.by ? (room3.combat || []).filter(function (x) { return x.id === msg.by; })[0] : null;
                    var tc = (!by && room3.turn) ? (room3.combat || []).filter(function (x) { return x.id === room3.turn; })[0] : null;
                    var attacker = (by && by.heroId) ? by : ((tc && tc.heroId) ? tc : null);
                    var killer = (attacker && chars2[attacker.heroId]) ? attacker.heroId : null;
                    if (killer) {
                      var hName = chars2[killer].name;
                      var dropItem = grantLoot(room3, killer, c.name);
                      if (dropItem) addLog(room3, 'loot', hName + ' добивает ' + c.name + ' и получает добычу: ' + dropItem.name + ' (' + dropItem.rarity + ').', hName);
                      else addLog(room3, 'system', 'Инвентарь ' + hName + ' полон (36 клеток) — добыча потеряна.', hName);
                    } else {
                      addLog(room3, 'system', c.name + ' побеждён, но герой-победитель не выбран — добыча потеряна.', me.name);
                    }
                  }
                }
              } else {
                c.hp = Math.min(c.maxHp, c.hp + amount);
                addLog(room3, 'combat', me.name + ' лечит ' + c.name + ' на ' + amount + ' HP (сейчас ' + c.hp + ').', me.name);
              }
            } else if (msg.type === 'combat_init') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может изменять бой.' }); break; }
              var ci = (room3.combat || []).filter(function (x) { return x.id === msg.id; })[0]; if (!ci) break;
              var roll = 1 + Math.floor(Math.random() * 20);
              var imod = ci.initMod || 0;
              ci.init = roll + imod;
              addLog(room3, 'dice', me.name + ' бросает инициативу для ' + ci.name + ': d20 = ' + roll + (imod ? (imod > 0 ? ' + ' + imod : ' ' + imod) + ' = ' + (roll + imod) : ''), me.name);
            } else if (msg.type === 'combat_next') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может изменять бой.' }); break; }
              if (!room3.combat || !room3.combat.length) break;
              var ordered = room3.combat.slice().sort(function (a, b) { return (b.init == null ? -1 : b.init) - (a.init == null ? -1 : a.init); });
              var idx = ordered.findIndex(function (x) { return x.id === room3.turn; });
              idx++;
              if (idx >= ordered.length) { idx = 0; room3.round = (room3.round || 0) + 1; }
              room3.combat = ordered;
              room3.turn = ordered[idx].id;
              if (!room3.round) room3.round = 1;
              addLog(room3, 'system', 'Ход: ' + ordered[idx].name + ' (раунд ' + room3.round + ').', me.name);
            } else if (msg.type === 'combat_reset') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может изменять бой.' }); break; }
              room3.combat = []; room3.turn = null; room3.round = 0;
              addLog(room3, 'system', me.name + ' завершает бой.', me.name);
            } else if (msg.type === 'inventory_drop') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может редактировать инвентари персонажей' }); break; }
              var hd = charactersOf(room3)[String(msg.userId || '')];
              if (!hd) { out.push({ type: 'error', message: 'Персонаж не найден' }); break; }
              var invBefore = invListOf(room3, hd.id);
              var invAfter = invBefore.filter(function (x) { return x.id !== msg.id; });
              if (invAfter.length !== invBefore.length) {
                invNormSlots(invAfter);
                room3.inventories[hd.id] = invAfter;
                addLog(room3, 'system', me.name + ' убирает предмет из инвентаря ' + hd.name + '.', me.name);
              }
            } else if (msg.type === 'inventory_give') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может редактировать инвентари персонажей' }); break; }
              var gh = charactersOf(room3)[String(msg.userId || '')];
              if (!gh) { out.push({ type: 'error', message: 'Персонаж не найден' }); break; }
              var gName = cleanText(msg.name, 60);
              if (gName.length < 2) { out.push({ type: 'error', message: 'Название предмета — минимум 2 символа.' }); break; }
              var gList = invListOf(room3, gh.id);
              invNormSlots(gList);
              var gSlot = nextFreeSlot(gList);
              if (gSlot < 0) { out.push({ type: 'error', message: 'Инвентарь персонажа заполнен (36 клеток).' }); break; }
              var gItem = { id: uid('it'), name: gName, rarity: normRarity(msg.rarity), desc: cleanText(msg.desc || '', 200), from: 'Мастер', t: now(), slot: gSlot };
              gList.push(gItem);
              addLog(room3, 'loot', me.name + ' выдаёт персонажу ' + gh.name + ' предмет: ' + gItem.name + ' (' + gItem.rarity + ').', me.name);
            } else if (msg.type === 'inventory_edit') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может редактировать инвентари персонажей' }); break; }
              var eh = charactersOf(room3)[String(msg.userId || '')];
              if (!eh) { out.push({ type: 'error', message: 'Персонаж не найден' }); break; }
              var eItem = invListOf(room3, eh.id).filter(function (x) { return x.id === msg.id; })[0];
              if (!eItem) { out.push({ type: 'error', message: 'Предмет не найден' }); break; }
              var eName = cleanText(msg.name, 60);
              if (eName.length < 2) { out.push({ type: 'error', message: 'Название предмета — минимум 2 символа.' }); break; }
              eItem.name = eName;
              if (msg.rarity !== undefined) eItem.rarity = normRarity(msg.rarity);
              if (msg.desc !== undefined) eItem.desc = cleanText(msg.desc || '', 200);
              addLog(room3, 'loot', me.name + ' меняет предмет в инвентаре ' + eh.name + ': ' + eItem.name + ' (' + eItem.rarity + ').', me.name);
            } else if (msg.type === 'inventory_move') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может редактировать инвентари персонажей' }); break; }
              var mh = charactersOf(room3)[String(msg.userId || '')];
              if (!mh) { out.push({ type: 'error', message: 'Персонаж не найден' }); break; }
              var mList = invListOf(room3, mh.id);
              invNormSlots(mList);
              var mItem = mList.filter(function (x) { return x.id === msg.id; })[0];
              if (!mItem) { out.push({ type: 'error', message: 'Предмет не найден' }); break; }
              var mSlot = parseInt(msg.slot, 10);
              if (!isFinite(mSlot) || mSlot < 0 || mSlot >= INV_SLOTS) break;
              var mOther = mList.filter(function (x) { return x.id !== mItem.id && x.slot === mSlot; })[0];
              if (mOther) { mOther.slot = mItem.slot; mItem.slot = mSlot; } else { mItem.slot = mSlot; }
              addLog(room3, 'system', me.name + ' перемещает предмет «' + mItem.name + '» в инвентаре ' + mh.name + '.', me.name);
            } else if (msg.type === 'hero_action') {
              if (!window.CXRules) { out.push({ type: 'error', message: 'Правила боя не загрузились — обновите страницу.' }); break; }
              var lres = window.CXRules.useHeroAction(room3, { id: member.id, role: member.role, name: member.name }, msg);
              if (lres && lres.error) { out.push({ type: 'error', message: lres.error }); break; }
              (lres.logs || []).forEach(function (l) { addLog(room3, l.kind || 'combat', l.text, l.by || me.name); });
              if (lres.kill) {
                var lchars = charactersOf(room3);
                var lhName = (lchars[lres.kill.heroId] && lchars[lres.kill.heroId].name) || lres.kill.heroName;
                var ldrop = grantLoot(room3, lres.kill.heroId, lres.kill.monsterName);
                if (ldrop) addLog(room3, 'loot', lhName + ' добивает ' + lres.kill.monsterName + ' и получает добычу: ' + ldrop.name + ' (' + ldrop.rarity + ').', lhName);
                else addLog(room3, 'system', 'Инвентарь ' + lhName + ' полон (36 клеток) — добыча потеряна.', lhName);
              }
            } else if (msg.type === 'monster_save') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может создавать и менять монстров' }); break; }
              var cm = cleanMonsterFields(msg);
              if (cm.error) { out.push({ type: 'error', message: cm.error }); break; }
              room3.customMonsters = Array.isArray(room3.customMonsters) ? room3.customMonsters : [];
              var mon = msg.id ? room3.customMonsters.filter(function (x) { return x.id === msg.id; })[0] : null;
              if (mon) {
                mon.name = cm.name; mon.hp = cm.hp; mon.ac = cm.ac; mon.initMod = cm.initMod;
                addLog(room3, 'system', me.name + ' меняет монстра «' + mon.name + '» (HP ' + mon.hp + ', КД ' + (mon.ac || '—') + ', иниц. ' + sgnNum(mon.initMod) + ').', me.name);
              } else {
                if (room3.customMonsters.length >= 100) { out.push({ type: 'error', message: 'Слишком много своих монстров (до 100).' }); break; }
                mon = { id: uid('m'), name: cm.name, hp: cm.hp, ac: cm.ac, initMod: cm.initMod };
                room3.customMonsters.push(mon);
                addLog(room3, 'system', me.name + ' создаёт монстра «' + mon.name + '» (HP ' + mon.hp + ', КД ' + (mon.ac || '—') + ', иниц. ' + sgnNum(mon.initMod) + ').', me.name);
              }
            } else if (msg.type === 'monster_delete') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может создавать и менять монстров' }); break; }
              var mdList = Array.isArray(room3.customMonsters) ? room3.customMonsters : [];
              var mdMon = mdList.filter(function (x) { return x.id === msg.id; })[0];
              if (mdMon) {
                room3.customMonsters = mdList.filter(function (x) { return x.id !== msg.id; });
                addLog(room3, 'system', me.name + ' удаляет своего монстра «' + mdMon.name + '».', me.name);
              }
            } else if (msg.type === 'notes') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может менять заметки мастера.' }); break; }
              room3.notes = String(msg.notes || '').slice(0, 4000);
              addLog(room3, 'system', me.name + ' обновляет заметки мастера.', me.name);
            } else if (msg.type === 'set_location') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может выбирать локацию.' }); break; }
              var locId = String(msg.location || '').trim().slice(0, 40).replace(/[^a-zA-Z0-9_-]/g, '');
              room3.location = locId;
              addLog(room3, 'system', me.name + (locId ? ' выбирает локацию поля боя.' : ' сбрасывает локацию поля боя.'), me.name);
            } else if (msg.type === 'kick') {
              if (member.role !== 'gm') { out.push({ type: 'error', message: 'Только мастер может исключать игроков' }); break; }
              var km = (room3.members || []).filter(function (x) { return x.id === msg.userId; })[0];
              if (!km || km.role === 'gm') break;
              room3.members = room3.members.filter(function (x) { return x.id !== msg.userId; });
              if (room3.presence) Object.keys(room3.presence).forEach(function (cid) { if (room3.presence[cid] && room3.presence[cid].userId === msg.userId) delete room3.presence[cid]; });
              addLog(room3, 'system', km.name + ' исключён из комнаты.', me.name);
            } else {
              out.push({ type: 'error', message: 'Неизвестное действие' }); break;
            }
            writeDoc(doc); broadcast();
            out.push({ type: 'room_state', room: roomState(room3) });
          }
        }
        emitForMe(out);
      }

      function removePresenceInDoc(doc) {
        if (!myRoom) return;
        var room = doc.rooms[myRoom]; var rid = myRoom; myRoom = null;
        if (!room) return;
        if (room.presence) delete room.presence[clientId];
        prunePresence(room);
        if (Object.keys(room.presence || {}).length === 0 && !room.isOpen) delete doc.rooms[rid];
      }

      return {
        local: true,
        send: handle,
        list: function () { return publicList(readDoc()); },
        roomId: function () { return myRoom; },
        close: function () {
          removePresence();
          clearInterval(touchTimer);
          window.removeEventListener('storage', onStorage);
          window.removeEventListener('pagehide', onLeave);
          window.removeEventListener('beforeunload', onLeave);
          try { if (channel) channel.close(); } catch (e) {}
        }
      };
    }
  };
})();
