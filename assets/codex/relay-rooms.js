/* Онлайн-релей для статической версии (GitHub Pages): комнаты видны всем посетителям сайта,
   а игра идёт через публичные Nostr-релеи (WebSocket, исходящие соединения на 443).
   Это работает даже в «строгих» сетях и за симметричным NAT, где прямое P2P-соединение
   WebRTC не поднимается: все клиенты сами подключаются к релеям, а релеи пересылают события.
   Модуль даёт:
     watchRooms()  — живой список открытых онлайн-комнат (для лобби);
     createHost()  — мастер: создаёт комнату, публикует карточку в общий список, ведёт стол;
     createGuest() — игрок: входит в комнату по ID/коду и шлёт действия мастеру.
   События эфемерные (не хранятся на релеях): карточки комнат мастер повторяет каждые 4 с,
   поэтому новые посетители видят комнаты в течение нескольких секунд.
   Протокол сообщений комнаты тот же, что у server.js / rooms-local.js / p2p-rooms.js. */
(function () {
  'use strict';

  var ROOM_MAX = 8; // мастер + 7 игроков
  var CARD_KIND = 24817;   // эфемерное событие-карточка комнаты (видна в лобби)
  var ROOM_KIND = 24818;   // эфемерное событие-сообщение комнаты
  var CARD_EVERY = 4000;   // как часто мастер повторяет карточку комнаты
  var STALE_MS = 16000;    // карточка/мастер считаются пропавшими, если молчат дольше
  var PING_EVERY = 8000;   // как часто гость шлёт «ping» мастеру
  var PEER_TIMEOUT = 28000; // когда мастер считает гостя пропавшим
  var RELAY_TAG_NAME = 't';
  var RELAY_TAG_VALUE = 'kis1'; // общая метка событий Кодекса Искателя, чтобы не получать чужие события тех же kind
  var DEFAULT_RELAYS = ['wss://offchain.pub', 'wss://relay.snort.social', 'wss://nos.lol', 'wss://relay.primal.net'];

  function now() { return Date.now(); }
  function nowSec() { return Math.floor(Date.now() / 1000); }
  function uid(prefix) { return prefix + '_' + Math.random().toString(36).slice(2, 10); }
  function clean(v, max) { return String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max || 200); }
  function code6() { return Math.floor(Math.random() * 0xffffff).toString(16).toUpperCase().padStart(6, '0'); }
  function roomId8() {
    var chars = '0123456789abcdef', s = '';
    for (var i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }
  function tagValue(ev, name) {
    var t = ev && ev.tags;
    if (!Array.isArray(t)) return '';
    for (var i = 0; i < t.length; i++) {
      if (Array.isArray(t[i]) && t[i][0] === name) return String(t[i][1] == null ? '' : t[i][1]);
    }
    return '';
  }
  function defaultRelays() {
    if (typeof window !== 'undefined' && Array.isArray(window.CX_RELAY_RELAYS) && window.CX_RELAY_RELAYS.length) return window.CX_RELAY_RELAYS.slice();
    return DEFAULT_RELAYS.slice();
  }

  /* ================= Пул публичных Nostr-релеев ================= */
  function nostrPool(opts) {
    opts = opts || {};
    var Nostr = (typeof window !== 'undefined') ? window.CXnostr : null;
    if (!Nostr || typeof Nostr.finalizeEvent !== 'function') throw new Error('Модуль подписи Nostr не загрузился — обновите страницу.');
    var relays = (opts.relays && opts.relays.length) ? opts.relays.slice() : defaultRelays();
    var sk = Nostr.generateSecretKey();
    var pk = Nostr.getPublicKey(sk);
    var onEvent = opts.onEvent || function () {};
    var onStatus = opts.onStatus || function () {};
    var subs = {};
    var conns = [];
    var seen = {};
    var seenOrder = [];
    var closedAll = false;
    var lastStatus = '';
    var evSeq = 0;

    function openUrls() { return conns.filter(function (c) { return c.open; }).map(function (c) { return c.url; }); }
    function emitStatus() {
      var urls = openUrls();
      var st = urls.length ? 'online' : (conns.some(function (c) { return c.connecting; }) ? 'connecting' : 'offline');
      if (st === lastStatus && st !== 'online') return;
      if (st === lastStatus && st === 'online') return;
      lastStatus = st;
      try { onStatus(st, { relays: urls }); } catch (e) {}
    }
    function sendReq(c, subId) {
      if (!c.open || !c.ws) return;
      var filters = subs[subId]; if (!filters) return;
      try { c.ws.send(JSON.stringify(['REQ', subId].concat(filters))); } catch (e) {}
    }
    function subscribe(subId, filters) {
      subs[subId] = filters;
      conns.forEach(function (c) { sendReq(c, subId); });
    }
    function unsubscribe(subId) {
      delete subs[subId];
      conns.forEach(function (c) { if (c.open && c.ws) { try { c.ws.send(JSON.stringify(['CLOSE', subId])); } catch (e) {} } });
    }
    function handleMessage(c, data) {
      var arr; try { arr = JSON.parse(data); } catch (e) { return; }
      if (!Array.isArray(arr) || !arr.length) return;
      if (arr[0] === 'EVENT') {
        var ev = arr[2];
        if (!ev || !ev.id || ev.kind == null || typeof ev.content !== 'string') return;
        if (seen[ev.id]) return;
        seen[ev.id] = 1; seenOrder.push(ev.id);
        if (seenOrder.length > 600) { var old = seenOrder.splice(0, 200); old.forEach(function (id) { delete seen[id]; }); }
        try { onEvent(ev, c.url); } catch (e) {}
      }
    }
    function makeConn(url) {
      var c = { url: url, ws: null, open: false, connecting: false, closedByUser: false, retryTimer: null, attempt: 0 };
      var settled = false, openTimer = null;
      function schedule(ms) {
        if (closedAll || c.closedByUser || c.retryTimer) return;
        c.retryTimer = setTimeout(function () { c.retryTimer = null; connectConn(c); }, ms);
      }
      function connectConn(cc) {
        if (closedAll || cc.closedByUser || cc.open || cc.connecting) return;
        cc.connecting = true; settled = false;
        var ws;
        try { ws = new WebSocket(url); } catch (e) { cc.connecting = false; cc.attempt++; schedule(3000); emitStatus(); return; }
        cc.ws = ws;
        openTimer = setTimeout(function () { if (!settled) { try { ws.close(); } catch (e) {} } }, 8000);
        ws.onopen = function () {
          settled = true; clearTimeout(openTimer); openTimer = null;
          cc.open = true; cc.connecting = false; cc.attempt = 0;
          Object.keys(subs).forEach(function (id) { sendReq(cc, id); });
          emitStatus();
        };
        ws.onmessage = function (ev) { if (ev && typeof ev.data === 'string') handleMessage(cc, ev.data); };
        ws.onerror = function () {};
        ws.onclose = function () {
          if (!settled) { settled = true; clearTimeout(openTimer); openTimer = null; }
          var wasOpen = cc.open;
          cc.open = false; cc.connecting = false;
          if (cc.ws === ws) cc.ws = null;
          if (closedAll || cc.closedByUser) { emitStatus(); return; }
          cc.attempt++;
          schedule(wasOpen ? 1500 : Math.min(15000, 2000 + cc.attempt * 2000));
          emitStatus();
        };
      }
      c.connect = function () { connectConn(c); };
      c.close = function () {
        c.closedByUser = true;
        if (c.retryTimer) { clearTimeout(c.retryTimer); c.retryTimer = null; }
        if (openTimer) { clearTimeout(openTimer); openTimer = null; settled = true; }
        try { if (c.ws) c.ws.close(); } catch (e) {}
        c.ws = null; c.open = false; c.connecting = false;
      };
      return c;
    }
    conns = relays.map(function (u) { return makeConn(String(u)); });
    conns.forEach(function (c) { c.connect(); });
    emitStatus();

    function publish(kind, tags, content) {
      if (closedAll) return null;
      var ev = { kind: kind, created_at: nowSec(), tags: tags || [], content: typeof content === 'string' ? content : JSON.stringify(content) };
      var signed;
      try { signed = Nostr.finalizeEvent(ev, sk); } catch (e) { return null; }
      var raw = JSON.stringify(['EVENT', signed]);
      var sent = 0;
      conns.forEach(function (c) { if (c.open && c.ws) { try { c.ws.send(raw); sent++; } catch (e) {} } });
      return sent ? signed : null;
    }
    function close() {
      closedAll = true;
      conns.forEach(function (c) { c.close(); });
      emitStatus();
    }
    return {
      id: 'n_' + pk.slice(0, 14),
      pubkey: pk,
      publish: publish,
      subscribe: subscribe,
      unsubscribe: unsubscribe,
      close: close,
      isOnline: function () { return conns.some(function (c) { return c.open; }); },
      status: function () { return lastStatus; },
      openRelays: openUrls
    };
  }

  /* ================= Логика комнаты (как в p2p-rooms.js) ================= */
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

  function applyAction(room, member, msg, reply, addLog) {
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
        var heroId = String(msg.heroId || '').trim().slice(0, 64);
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
        var locIdRelay = String(msg.location || '').trim().slice(0, 40).replace(/[^a-zA-Z0-9_-]/g, '');
        room.location = locIdRelay;
        addLog('system', meName + (locIdRelay ? ' выбирает локацию поля боя.' : ' сбрасывает локацию поля боя.'), meName);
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

  /* ================= Список открытых онлайн-комнат для лобби ================= */
  function watchRooms(opts) {
    opts = opts || {};
    var cards = {};
    var closed = false;
    var lastSig = '';
    var statusNow = 'connecting';
    var pool;
    try {
      pool = nostrPool({
        relays: opts.relays,
        onEvent: onEvent,
        onStatus: function (st, info) {
          statusNow = st;
          if (!closed && opts.onStatus) { try { opts.onStatus(st, info); } catch (e) {} }
        }
      });
    } catch (e) {
      var err = e;
      statusNow = 'failed';
      setTimeout(function () { if (!closed && opts.onStatus) { try { opts.onStatus('failed', { error: err && err.message }); } catch (e2) {} } }, 0);
      return { close: function () { closed = true; }, refresh: function () {}, rooms: function () { return []; }, status: function () { return 'failed'; } };
    }
    function list() {
      return Object.keys(cards).map(function (k) { return cards[k]; }).sort(function (a, b) { return (b.seenAt || 0) - (a.seenAt || 0); });
    }
    function emitList(force) {
      if (closed) return;
      var arr = list();
      var sig = arr.map(function (c) { return c.id + ':' + c.members + ':' + c.name + ':' + c.gmName; }).join('|');
      if (!force && sig === lastSig) return;
      lastSig = sig;
      try { if (opts.onRooms) opts.onRooms(arr); } catch (e) {}
    }
    function onEvent(ev) {
      if (closed || ev.kind !== CARD_KIND) return;
      if (tagValue(ev, RELAY_TAG_NAME) !== RELAY_TAG_VALUE) return;
      var id = tagValue(ev, 'r');
      if (!id) return;
      var c; try { c = JSON.parse(ev.content); } catch (e) { return; }
      if (!c || c.id !== id) return;
      if (c.closed) { if (cards[id]) { delete cards[id]; emitList(true); } return; }
      if (!c.name) return;
      var prev = cards[id];
      cards[id] = {
        id: id, name: String(c.name).slice(0, 40), system: String(c.system || 'D&D 5e').slice(0, 20),
        gmName: String(c.gmName || 'Мастер').slice(0, 40), code: String(c.code || '').toUpperCase(),
        members: Math.max(1, parseInt(c.members, 10) || 1), max: Math.max(2, Math.min(ROOM_MAX, parseInt(c.max, 10) || ROOM_MAX)),
        relay: true, seenAt: now(), ts: c.ts || 0
      };
      if (!prev || prev.members !== cards[id].members || prev.name !== cards[id].name || prev.gmName !== cards[id].gmName) emitList(false);
    }
    function pruneStale() {
      var t = now(), removed = false;
      Object.keys(cards).forEach(function (id) {
        if (t - (cards[id].seenAt || 0) > STALE_MS) { delete cards[id]; removed = true; }
      });
      return removed;
    }
    pool.subscribe('cards', [{ kinds: [CARD_KIND], '#t': [RELAY_TAG_VALUE], since: nowSec() - 120 }]);
    var prune = setInterval(function () {
      if (closed) return;
      if (pruneStale()) emitList(true);
    }, 3000);
    emitList(true);
    return {
      close: function () { closed = true; clearInterval(prune); try { pool.close(); } catch (e) {} },
      refresh: function () { if (closed) return; pruneStale(); emitList(true); },
      rooms: function () { return list(); },
      status: function () { return statusNow; }
    };
  }

  /* ================= Хост (мастер) ================= */
  function createHost(opts) {
    opts = opts || {};
    var hostUser = opts.user || {};
    var emit = opts.onMessage || function () {};
    var userStatus = opts.onStatus || function () {};
    var room = null;
    var peers = {};
    var closedAll = false;
    var cardTimer = null, sweepTimer = null;
    var stateSeq = 0, envSeq = 0, lastCardAt = 0;

    var pool = nostrPool({
      relays: opts.relays,
      onEvent: onPoolEvent,
      onStatus: function (st, info) {
        if (closedAll) return;
        try { userStatus(st, info); } catch (e) {}
        if (st === 'online' && room) pushState();
      }
    });

    function addLog(kind, text, by) {
      if (!room) return;
      room.log.push({ id: uid('l'), t: now(), kind: kind, by: by || '', text: String(text).slice(0, 500) });
      if (room.log.length > 160) room.log = room.log.slice(-160);
      room.updatedAt = now();
    }
    function roomState() {
      return {
        id: room.id, name: room.name, system: room.system, gmId: room.gmId || null, gmName: room.gmName || 'Мастер',
        isOpen: true, inviteCode: room.inviteCode, maxMembers: ROOM_MAX, relay: true,
        members: room.members.map(function (m) { return { id: m.id, name: m.name, role: m.role, online: !!m.online }; }),
        log: room.log.slice(-80), turn: room.turn || null, round: room.round || 0, combat: room.combat || [],
        notes: room.notes || '', location: room.location || '', inventories: room.inventories || {}, characters: room.characters || {}, customMonsters: room.customMonsters || [], updatedAt: room.updatedAt || now()
      };
    }
    function cardPayload(closed) {
      if (!room) return null;
      return { v: 1, id: room.id, name: room.name, system: room.system, gmName: room.gmName, code: room.inviteCode, members: room.members.length, max: ROOM_MAX, open: !closed, relay: true, closed: !!closed, ts: now() };
    }
    function publishCard(closed) {
      if (!room || !pool.isOnline()) return;
      lastCardAt = now();
      pool.publish(CARD_KIND, [[RELAY_TAG_NAME, RELAY_TAG_VALUE], ['r', room.id]], cardPayload(closed));
    }
    function sendRoom(env) {
      if (!room || !pool.isOnline()) return false;
      env.v = 1; env.cid = pool.id; env.n = ++envSeq;
      return !!pool.publish(ROOM_KIND, [[RELAY_TAG_NAME, RELAY_TAG_VALUE], ['r', room.id]], env);
    }
    function sendToCid(cid, obj) { return sendRoom({ h: 1, to: cid, d: obj }); }
    function pushState() {
      if (!room) return;
      var st = roomState(); var seq = ++stateSeq;
      emit({ type: 'room_state', room: st });
      sendRoom({ h: 1, d: { type: 'room_state', room: st, s: seq } });
      publishCard(false);
    }
    function broadcast() { pushState(); }

    function registerPeer(cid, msg) {
      if (!room) { sendToCid(cid, { type: 'error', message: 'Стол ещё не создан.' }); return; }
      var peer = peers[cid];
      if (!peer) { peer = peers[cid] = { cid: cid, authed: false, memberId: null, name: '', lastHeard: now() }; }
      var name = clean(msg.user && msg.user.name, 40) || 'Игрок';
      var memberId = 'p_' + cid;
      var existing = room.members.filter(function (x) { return x.id === memberId; })[0];
      if (!existing && room.members.length >= ROOM_MAX) {
        sendToCid(cid, { type: 'error', message: 'Комната заполнена: максимум ' + ROOM_MAX + ' человек (мастер и ' + (ROOM_MAX - 1) + ' игроков).' });
        delete peers[cid];
        return;
      }
      if (!existing) room.members.push({ id: memberId, name: name, role: 'player', online: true });
      else { existing.name = name; existing.online = true; }
      peer.authed = true; peer.memberId = memberId; peer.name = name; peer.lastHeard = now();
      sendToCid(cid, { type: 'auth_ok', user: { id: memberId, name: name, guest: true, local: true, relay: true }, rooms: [] });
      addLog('system', name + ' присоединяется к столу.', name);
      broadcast();
    }

    function onPoolEvent(ev) {
      if (!room || closedAll) return;
      if (ev.kind !== ROOM_KIND) return;
      if (tagValue(ev, RELAY_TAG_NAME) !== RELAY_TAG_VALUE) return;
      if (tagValue(ev, 'r') !== room.id) return;
      if (ev.pubkey === pool.pubkey) return;
      var env; try { env = JSON.parse(ev.content); } catch (e) { return; }
      if (!env || env.v !== 1 || !env.d || env.h || !env.cid || env.cid === pool.id) return;
      var cid = String(env.cid);
      if (cid.length < 3 || cid.length > 48) return;
      var msg = env.d;
      if (typeof msg.type !== 'string') return;
      var peer = peers[cid];
      if (!peer) { peer = peers[cid] = { cid: cid, authed: false, memberId: null, name: '', lastHeard: now() }; }
      peer.lastHeard = now();
      if (!peer.authed) {
        if (msg.type === 'auth' && msg.user) registerPeer(cid, msg);
        return;
      }
      var member = room.members.filter(function (m) { return m.id === peer.memberId; })[0];
      if (!member) { sendToCid(cid, { type: 'error', message: 'Вы не в этой комнате' }); return; }
      if (msg.type === 'ping') {
        if (room) {
          sendToCid(cid, { type: 'room_state', room: roomState(), s: stateSeq });
          // Обновляем карточку в ответ на ping гостя: так комната остаётся видимой,
          // даже если в фоновой вкладке мастера таймеры «подвисают».
          if (now() - lastCardAt > 2500) publishCard(false);
        }
        return;
      }
      function reply(text) { sendToCid(cid, { type: 'error', message: text }); }
      if (msg.type === 'room_list') { sendToCid(cid, { type: 'room_list', rooms: [] }); return; }
      if (msg.type === 'leave_room') {
        room.members = room.members.filter(function (m) { return m.id !== peer.memberId; });
        delete peers[cid];
        addLog('system', peer.name + ' покидает стол.', peer.name);
        sendToCid(cid, { type: 'room_list', rooms: [] });
        broadcast();
        return;
      }
      if (msg.type === 'kick') { reply('Только мастер может исключать игроков'); return; }
      applyAction(room, member, msg, reply, addLog);
      broadcast();
    }

    function sweep() {
      if (!room || closedAll) return;
      var t = now(), changed = false;
      Object.keys(peers).forEach(function (cid) {
        var p = peers[cid];
        if (!p || t - p.lastHeard <= PEER_TIMEOUT) return;
        delete peers[cid];
        if (!p.authed) return;
        room.members = room.members.filter(function (m) { return m.id !== p.memberId; });
        addLog('system', (p.name || 'Игрок') + ' покидает стол (связь потеряна).', p.name || 'Игрок');
        changed = true;
      });
      if (changed) broadcast();
    }
    function startTimers() {
      stopTimers();
      cardTimer = setInterval(function () { publishCard(false); }, CARD_EVERY);
      sweepTimer = setInterval(sweep, 4000);
    }
    function stopTimers() {
      if (cardTimer) { clearInterval(cardTimer); cardTimer = null; }
      if (sweepTimer) { clearInterval(sweepTimer); sweepTimer = null; }
    }

    function send(msg) {
      msg = msg || {};
      if (closedAll) return;
      if (msg.type === 'create_room') {
        if (room) { emit({ type: 'error', message: 'Онлайн-стол уже создан.' }); return; }
        var uname = clean(hostUser.name || hostUser.displayName, 40) || 'Мастер';
        var id = roomId8();
        room = {
          id: id, name: clean(msg.name, 40) || 'Онлайн-кампания', system: clean(msg.system || 'D&D 5e', 20),
          gmId: hostUser.id || 'gm', gmName: uname, isOpen: true, inviteCode: code6(),
          members: [{ id: hostUser.id || 'gm', name: uname, role: 'gm', online: true }],
          log: [], turn: null, round: 0, combat: [], notes: '', location: '', inventories: {}, characters: {}, customMonsters: [], createdAt: now(), updatedAt: now()
        };
        addLog('system', uname + ' создаёт комнату «' + room.name + '» (онлайн-релей: видна всем в «Открытых комнатах»).', uname);
        pool.subscribe('room', [{ kinds: [ROOM_KIND], '#t': [RELAY_TAG_VALUE], '#r': [id], since: nowSec() - 120 }]);
        startTimers();
        emit({ type: 'room_created', roomId: id });
        emit({ type: 'room_state', room: roomState() });
        publishCard(false);
        return;
      }
      if (!room) { emit({ type: 'error', message: 'Сначала создайте онлайн-комнату.' }); return; }
      if (msg.type === 'room_list') { emit({ type: 'room_list', rooms: [] }); return; }
      if (msg.type === 'ping') { emit({ type: 'pong' }); return; }
      if (msg.type === 'leave_room') {
        if (pool.isOnline()) {
          sendRoom({ h: 1, d: { type: 'room_closed', message: 'Мастер закрыл комнату.' } });
          publishCard(true);
        }
        stopTimers();
        try { pool.unsubscribe('room'); } catch (e) {}
        room = null; peers = {};
        emit({ type: 'room_list', rooms: [] });
        return;
      }
      if (msg.type === 'kick') {
        var member = room.members.filter(function (m) { return m.id === msg.userId; })[0];
        if (!member || member.role === 'gm') return;
        var kcid = null;
        Object.keys(peers).forEach(function (cid) { if (peers[cid] && peers[cid].memberId === member.id) kcid = cid; });
        room.members = room.members.filter(function (m) { return m.id !== msg.userId; });
        addLog('system', member.name + ' исключён из комнаты.', hostUser.name || 'Мастер');
        if (kcid) { sendToCid(kcid, { type: 'kicked', roomId: room.id }); delete peers[kcid]; }
        broadcast();
        return;
      }
      var hostMember = room.members.filter(function (m) { return m.role === 'gm'; })[0] || room.members[0];
      applyAction(room, hostMember, msg, function (text) { emit({ type: 'error', message: text }); }, addLog);
      broadcast();
    }

    function close() {
      closedAll = true;
      stopTimers();
      if (room && pool.isOnline()) { try { publishCard(true); } catch (e) {} }
      room = null; peers = {};
      try { pool.close(); } catch (e) {}
    }

    function wake() {
      if (closedAll || !room || !pool.isOnline()) return;
      pushState();
    }

    return { role: 'host', isHost: true, send: send, close: close, wake: wake, clientId: pool.id };
  }

  /* ================= Гость (игрок) ================= */
  function createGuest(opts) {
    opts = opts || {};
    var guestUser = opts.user || {};
    var emit = opts.onMessage || function () {};
    var userStatus = opts.onStatus || function () {};
    var cards = {};
    var currentRoomId = null;
    var hostSeenAt = 0;
    var joined = false, closed = false, closedNotified = false, leaveSent = false;
    var pendingJoin = null;
    var timers = [];
    var envSeq = 0, lastSeq = 0;
    var pool;

    function guestName() { return clean(guestUser.name || guestUser.displayName, 40) || 'Игрок'; }

    try {
      pool = nostrPool({
        relays: opts.relays,
        onEvent: onPoolEvent,
        onStatus: function (st, info) {
          if (closed) return;
          try { userStatus(st, info); } catch (e) {}
          if (st === 'online' && joined && currentRoomId) sendEnvelope(authPayload());
        }
      });
    } catch (e) {
      var err = e;
      return {
        role: 'guest', isHost: false, clientId: '',
        join: function () { return Promise.reject(err); },
        send: function () { emit({ type: 'error', message: err && err.message ? err.message : 'Модуль релея не загрузился.' }); },
        close: function () {}
      };
    }

    function authPayload() { return { type: 'auth', user: { id: guestUser.id || 'guest', name: guestName() } }; }
    function sendEnvelope(obj) {
      if (!pool.isOnline() || !currentRoomId) return false;
      return !!pool.publish(ROOM_KIND, [[RELAY_TAG_NAME, RELAY_TAG_VALUE], ['r', currentRoomId]], { v: 1, cid: pool.id, n: ++envSeq, d: obj });
    }
    function clearTimers() { timers.forEach(function (t) { clearInterval(t); }); timers = []; }
    function startTimers() {
      if (timers.length) return;
      timers.push(setInterval(function () {
        if (closed || !joined || !pool.isOnline()) return;
        sendEnvelope({ type: 'ping' });
      }, PING_EVERY));
      timers.push(setInterval(function () {
        if (closed || !joined || !currentRoomId) return;
        if (typeof document !== 'undefined' && document.hidden) return; // в фоновой вкладке не считаем паузу потерей связи
        if (now() - hostSeenAt > STALE_MS) hostGone('Связь с мастером потеряна: мастер закрыл комнату или у него пропал интернет.');
      }, 3000));
    }
    function hostGone(message) {
      if (closed || closedNotified) return;
      closedNotified = true;
      if (pendingJoin) {
        var pj = pendingJoin; pendingJoin = null; clearTimeout(pj.timer);
        pj.reject(new Error(message || 'Мастер закрыл комнату.'));
      }
      joined = false;
      emit({ type: 'relay_closed', message: message || 'Связь с мастером потеряна.' });
    }
    function onCard(ev) {
      if (tagValue(ev, RELAY_TAG_NAME) !== RELAY_TAG_VALUE) return;
      var id = tagValue(ev, 'r');
      if (!id) return;
      var c; try { c = JSON.parse(ev.content); } catch (e) { return; }
      if (!c || c.id !== id) return;
      if (c.closed) {
        delete cards[id];
        if (id === currentRoomId) hostGone('Мастер закрыл комнату.');
        return;
      }
      if (!c.name) return;
      cards[id] = c;
      if (id === currentRoomId) hostSeenAt = now();
    }
    function onPoolEvent(ev) {
      if (closed) return;
      if (ev.kind === CARD_KIND) { onCard(ev); return; }
      if (ev.kind !== ROOM_KIND) return;
      if (tagValue(ev, RELAY_TAG_NAME) !== RELAY_TAG_VALUE) return;
      if (!currentRoomId || tagValue(ev, 'r') !== currentRoomId) return;
      if (ev.pubkey === pool.pubkey) return;
      var env; try { env = JSON.parse(ev.content); } catch (e) { return; }
      if (!env || env.v !== 1 || !env.d || !env.h || env.cid === pool.id) return;
      if (env.to && env.to !== pool.id) return;
      var d = env.d;
      if (typeof d.type !== 'string') return;
      if (d.type === 'room_closed') { hostGone(d.message || 'Мастер закрыл комнату.'); return; }
      if (d.type === 'auth_ok') {
        joined = true;
        hostSeenAt = now();
        var wasWaiting = !!pendingJoin;
        if (pendingJoin) { var pj = pendingJoin; pendingJoin = null; clearTimeout(pj.timer); pj.resolve({ roomId: currentRoomId, user: d.user }); }
        emit(d);
        if (wasWaiting) sendEnvelope({ type: 'ping' }); // запросить у мастера актуальное состояние стола
        return;
      }
      if (!joined) {
        if (d.type === 'error' && pendingJoin) {
          var pj2 = pendingJoin; pendingJoin = null; clearTimeout(pj2.timer);
          pj2.reject(new Error(d.message || 'Не удалось войти в комнату.'));
        }
        return;
      }
      if (d.type === 'room_state' && d.room && d.room.id === currentRoomId) {
        hostSeenAt = now();
        if (typeof d.s === 'number') { if (d.s <= lastSeq) return; lastSeq = d.s; }
      }
      emit(d);
    }
    function findCard(raw) {
      var lower = raw.toLowerCase(), upper = raw.toUpperCase();
      if (/^[0-9a-f]{8}$/.test(lower)) return lower;
      var ids = Object.keys(cards);
      for (var i = 0; i < ids.length; i++) {
        var c = cards[ids[i]];
        if (String(c.code || '').toUpperCase() === upper || String(c.id || '').toLowerCase() === lower) return ids[i];
      }
      return null;
    }
    function waitOnline(ms) {
      return new Promise(function (resolve) {
        if (pool.isOnline()) return resolve(true);
        var t0 = now();
        var iv = setInterval(function () {
          if (pool.isOnline()) { clearInterval(iv); resolve(true); return; }
          if (closed || now() - t0 > ms) { clearInterval(iv); resolve(false); }
        }, 120);
      });
    }
    function waitCardFor(raw, ms) {
      return new Promise(function (resolve) {
        var found = findCard(raw);
        if (found) return resolve(found);
        var t0 = now();
        var iv = setInterval(function () {
          var r = findCard(raw);
          if (r || closed || now() - t0 > ms) { clearInterval(iv); resolve(r || null); }
        }, 150);
      });
    }

    pool.subscribe('cards', [{ kinds: [CARD_KIND], '#t': [RELAY_TAG_VALUE], since: nowSec() - 120 }]);

    async function join(input) {
      if (closed) throw new Error('Соединение закрыто.');
      if (joined || pendingJoin) throw new Error('Уже подключаюсь к комнате.');
      var raw = String(input == null ? '' : input).trim();
      var lm = /[?&]relay=([0-9a-f]{8})/i.exec(raw);
      if (lm) raw = lm[1];
      if (!raw) throw new Error('Укажите ID онлайн-комнаты или код.');
      var rid = findCard(raw);
      if (!rid && !/^[0-9a-f]{8}$/i.test(raw)) rid = await waitCardFor(raw, 7000);
      if (!rid) {
        if (/^[0-9a-f]{8}$/i.test(raw)) rid = raw.toLowerCase();
        else throw new Error('Онлайн-комната не найдена. Обновите список комнат или проверьте код.');
      }
      var ok = await waitOnline(9000);
      if (!ok) throw new Error('Не удалось подключиться к онлайн-релею. Проверьте интернет и попробуйте ещё раз.');
      currentRoomId = rid;
      closedNotified = false; leaveSent = false; lastSeq = 0;
      pool.subscribe('room', [
        { kinds: [CARD_KIND], '#t': [RELAY_TAG_VALUE], '#r': [rid], since: nowSec() - 120 },
        { kinds: [ROOM_KIND], '#t': [RELAY_TAG_VALUE], '#r': [rid], since: nowSec() - 120 }
      ]);
      hostSeenAt = now();
      var joinPromise = new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
          if (pendingJoin) {
            var pj = pendingJoin; pendingJoin = null;
            pj.reject(new Error('Мастер комнаты не отвечает. Возможно, комната уже закрыта — обновите список.'));
          }
        }, 12000);
        pendingJoin = { resolve: resolve, reject: reject, timer: timer };
      });
      if (!sendEnvelope(authPayload())) {
        var pj0 = pendingJoin; pendingJoin = null; clearTimeout(pj0.timer);
        throw new Error('Не удалось отправить запрос мастеру.');
      }
      var res = await joinPromise;
      startTimers();
      return res;
    }

    function send(msg) {
      msg = msg || {};
      if (closed) return;
      if (msg.type === 'leave_room') {
        if (joined && pool.isOnline()) sendEnvelope(msg);
        leaveSent = true; joined = false;
        return;
      }
      if (!joined || !pool.isOnline()) {
        emit({ type: 'error', message: 'Нет соединения с мастером. Подождите немного или войдите в комнату заново.' });
        return;
      }
      if (!sendEnvelope(msg)) emit({ type: 'error', message: 'Не удалось отправить сообщение мастеру.' });
    }
    function close() {
      if (closed) return;
      try { if (joined && !leaveSent && pool.isOnline()) sendEnvelope({ type: 'leave_room' }); } catch (e) {}
      closed = true; joined = false;
      clearTimers();
      if (pendingJoin) {
        var pj = pendingJoin; pendingJoin = null; clearTimeout(pj.timer);
        pj.reject(new Error('Соединение закрыто.'));
      }
      try { pool.close(); } catch (e) {}
    }

    function wake() {
      if (closed || !joined || !currentRoomId) return;
      hostSeenAt = now();
      if (pool.isOnline()) sendEnvelope({ type: 'ping' });
    }

    return { role: 'guest', isHost: false, join: join, send: send, close: close, wake: wake, clientId: pool.id };
  }

  var API = {
    ROOM_MAX: ROOM_MAX,
    RELAYS: DEFAULT_RELAYS,
    KINDS: { card: CARD_KIND, room: ROOM_KIND },
    watchRooms: watchRooms,
    createHost: createHost,
    createGuest: createGuest,
    _pool: nostrPool
  };
  if (typeof window !== 'undefined') window.CXRelay = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
