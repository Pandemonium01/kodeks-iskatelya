(function () {
  'use strict';
  var API = window.CX_API;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var state = { ws: null, wsOpen: false, authed: false, me: API.user(), rooms: [], room: null, heroes: [], connectedOnce: false, reconnectTimer: null, reconnectAttempts: 0, wantRoom: null, addMsg: '', localMode: false, localConn: null, p2p: null, p2pRole: '', p2pOffer: null, p2pWait: '', p2pNote: '', p2pAnswer: '', p2pJoinMsg: '', p2pInvite: '', p2pPanelOpen: false, editingCombatId: null, monsterEditId: null, monsterQuery: '', combatDraft: { name: '', hp: '10', ac: '', initMod: '0', init: '' }, invGive: { heroId: '', query: '', name: '', rarity: 'обычный', desc: '' }, combatAttacker: '', heroDraft: { name: '', cls: '', level: '1', hp: '10', ac: '', skills: '', spells: '' }, invModalHeroId: null, actionHeroId: null, actionTargetId: null, actionCatalog: { source: 'spell', query: '' }, share: null, shareJson: '', relay: null, relayRole: '', relayStatus: '', relayRooms: [], relayWatch: null, relayWatchStatus: '', relayName: 'Онлайн-кампания', relayNote: '' };
  var lobby = $('#game-lobby'), roomView = $('#game-room');

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(msg) { var t = $('#cx-toast'); if (!t) return; t.textContent = msg; t.classList.add('is-visible'); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('is-visible'); }, 3000); }
  function timeStr(t) { try { var d = new Date(t); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); } catch (e) { return ''; } }
  function sgn(n) { return (n == null ? '—' : (n >= 0 ? '+' : '') + n); }
  function heroHpVal(h) { return Math.max(1, parseInt(h.hp, 10) || 1); }

  function wsUrl() {
    var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return proto + '//' + location.host + '/ws';
  }

  // В локальном режиме (без сервера) гостю выдаётся своё имя на каждую вкладку,
  // чтобы в двух вкладках/окнах одного браузера можно было играть за разных участников.
  function localRoomIdentity() {
    var u = API.user();
    if (u && !u.guest) return u;
    var sid = '';
    try { sid = sessionStorage.getItem('codex_room_guest_id') || ''; } catch (e) {}
    if (!sid) {
      sid = Math.random().toString(36).slice(2, 6).toUpperCase();
      try { sessionStorage.setItem('codex_room_guest_id', sid); } catch (e) {}
    }
    var base = (u && u.guest && u.displayName) ? 'Гость' : 'Гость';
    var nm = base + ' ' + sid;
    return { id: 'guest_' + sid, login: 'guest_' + sid, name: nm, displayName: nm, guest: true, localGuest: true };
  }

  function disconnectLocal() {
    if (state.localConn) { try { state.localConn.close(); } catch (e) {} state.localConn = null; }
  }

  function connectLocal() {
    if (!state.me) { showLoginRequired(); return; }
    if (state.p2p || state.relay) { disconnectLocal(); return; }
    if (!window.CXLocalRooms) { showBanner('Локальный модуль комнат не загрузился — обновите страницу.'); return; }
    disconnectLocal();
    hideOffline();
    showBanner('<span><strong>Локальный режим комнат.</strong> Сервер не запущен, поэтому стол синхронизируется между вкладками и окнами этого браузера: откройте сайт в новой вкладке или окне и войдите тем же аккаунтом или гостем (каждая вкладка получает своё имя гостя) — вы увидите комнату в списке и сможете играть за мастера и игрока. <strong>Чтобы играть с друзьями с других компьютеров или с телефона</strong>, нажмите «Создать онлайн-комнату» выше: её увидят все посетители сайта в «Открытых комнатах» (работает при любом NAT, без сервера и туннелей). Можно и по P2P-ссылке-приглашению из блока ниже. Для той же сети / Radmin VPN подойдёт и <code>start.bat</code>.</span>');
    state.authed = true; state.wsOpen = true; state.connectedOnce = true;
    state.localConn = window.CXLocalRooms.connect({
      user: function () { return state.me || API.user(); },
      onMessage: function (msg) { handle(msg); }
    });
    var list = state.localConn.list();
    handle({ type: 'hello', rooms: list });
    handle({ type: 'auth_ok', user: state.me, rooms: list });
    if (state.wantRoom) state.localConn.send({ type: 'join_room', roomId: state.wantRoom, inviteCode: '' });
  }

  function connect() {
    if (state.localMode) { connectLocal(); return; }
    if (!API.online()) { showOffline(); return; }
    if (!state.me || state.me.guest) { showLoginRequired(); return; }
    hideOffline();
    try { state.ws = new WebSocket(wsUrl()); } catch (e) { showOffline('Не удалось открыть WebSocket.'); return; }
    state.ws.onopen = function () {
      state.wsOpen = true; state.connectedOnce = true; state.reconnectAttempts = 0;
      send({ type: 'auth', token: API.token(), roomId: state.wantRoom || undefined });
    };
    state.ws.onmessage = function (ev) {
      var msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
      handle(msg);
    };
    state.ws.onclose = function () {
      state.wsOpen = false;
      if (!state.connectedOnce) { showOffline('Сервер игрового стола недоступен. Запустите start.bat или node server.js.'); return; }
      if (API.token()) {
        state.reconnectAttempts++;
        $('#ws-status') && ($('#ws-status').textContent = 'Связь потеряна, переподключаюсь…');
        clearTimeout(state.reconnectTimer);
        state.reconnectTimer = setTimeout(connect, Math.min(5000, 800 * state.reconnectAttempts));
      }
    };
    state.ws.onerror = function () {};
  }

  function send(obj) {
    if (state.relay) { state.relay.send(obj); return true; }
    if (state.localConn) { state.localConn.send(obj); return true; }
    if (state.p2p) { state.p2p.send(obj); return true; }
    if (state.ws && state.ws.readyState === 1) { state.ws.send(JSON.stringify(obj)); return true; }
    toast('Нет соединения с игровым столом. Подождите секунду…');
    return false;
  }

  function copyText(text, okMsg) {
    function fallback() {
      try {
        var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); var ok = document.execCommand('copy'); document.body.removeChild(ta);
        toast(ok ? (okMsg || 'Скопировано') : ('Скопируйте вручную: ' + text));
      } catch (e) { toast('Скопируйте вручную: ' + text); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast(okMsg || 'Скопировано'); }, fallback);
    else fallback();
  }

  // Блок «Пригласить друзей»: ссылки для входа с других компьютеров (локальная сеть, VPN, публичный туннель).
  function renderShare() {
    var host = $('#game-share'); if (!host) return;
    var sh = state.share && !state.localMode && Array.isArray(state.share.share) ? state.share.share : [];
    var sig = JSON.stringify([state.localMode, sh]);
    if (sig === state.shareJson) return;
    state.shareJson = sig;
    if (!sh.length) {
      if (state.localMode && !state.room) {
        host.innerHTML = relayLobbyHtml() + p2pInviteHtml();
        bindRelayLobby(host);
        bindP2PInvite(host);
        updateRelayWatchStatus();
      } else {
        host.innerHTML = '';
      }
      return;
    }
    var hasPublic = sh.some(function (s) { return s.public; });
    var rows = sh.map(function (s) {
      return '<div class="cx-share-row' + (s.public ? ' is-public' : '') + '"><span class="cx-share-name">' + esc(s.name) + '</span><code>' + esc(s.url) + '</code><button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" data-copy="' + esc(s.url) + '">копировать</button></div>';
    }).join('');
    host.innerHTML = '<section class="cx-paper cx-form-card cx-share-card" aria-labelledby="share-title">' +
      '<h2 id="share-title">Пригласить друзей</h2>' +
      '<p class="cx-hint" style="margin:0 0 10px">Отправьте другу ссылку и код приглашения из комнаты: друг открывает ссылку в браузере (с телефона — без установки чего-либо), регистрируется (логин и пароль), вводит код — и оказывается за вашим столом.</p>' +
      '<div class="cx-share-links">' + rows + '</div>' +
      (hasPublic ? '<p class="cx-hint" style="margin:10px 0 0">Публичная ссылка действует, <strong>пока на вашем ПК открыто окно online.bat</strong>. Закрыли окно или связь оборвалась — ссылка перестанет открываться; запустите online.bat снова, и в блоке появится новая ссылка.</p>' : '<p class="cx-hint" style="margin:10px 0 0">Чтобы играть <strong>через интернет</strong> без Radmin VPN и Hamachi (например, друг с телефона, вы с ПК), запустите на своём ПК <strong>online.bat</strong> — появится публичная ссылка, и она сразу появится в этом блоке. Другу с телефона ничего устанавливать не нужно: он просто откроет ссылку в браузере.</p>') +
      '</section>';
    $$('[data-copy]', host).forEach(function (b) {
      b.addEventListener('click', function () { copyText(b.getAttribute('data-copy'), 'Ссылка скопирована'); });
    });
  }
  async function loadShare() {
    if (state.localMode) return;
    try { state.share = await API.get('/api/health'); renderShare(); } catch (e) {}
  }

  // ---------- P2P-стол на GitHub Pages (WebRTC, без сервера и туннелей) ----------
  function p2pInviteHtml() {
    return '<section class="cx-paper cx-share-card" aria-labelledby="p2p-title">' +
      '<h2 id="p2p-title">Пригласить друга (сайт на GitHub Pages, без туннелей)</h2>' +
      '<p class="cx-hint" style="margin:0 0 10px">Браузеры соединяются <strong>напрямую</strong> (WebRTC), поэтому сервер и туннели не нужны, а ссылка не умирает вместе с окном online.bat. Обменяйтесь кодами в мессенджере: <strong>мастер</strong> копирует ссылку-приглашение и отправляет другу → <strong>друг с телефона</strong> открывает её и присылает код-ответ → мастер вставляет код-ответ и нажимает «Подключить». После этого стол работает как обычно: кубики, бой, чат, заметки. Пока страница мастера открыта — стол доступен; новых друзей можно приглашать в комнате кнопкой «Пригласить ещё игрока». В комнате до 8 человек: мастер и 7 игроков.</p>' +
      '<div class="cx-p2p-cols">' +
        '<div class="cx-p2p-col">' +
          '<label class="cx-field"><span>Вы мастер (ПК): название кампании</span><input type="text" class="cx-input" id="p2p-name" maxlength="40" value="P2P-кампания" autocomplete="off"></label>' +
          '<div class="cx-form-foot" style="margin-top:8px"><button type="button" class="cx-btn cx-btn-primary" id="p2p-host-btn">Создать P2P-стол</button></div>' +
          (state.p2pRole === 'host' && state.p2pOffer
            ? '<label class="cx-field" style="margin-top:12px"><span>Ссылка-приглашение — отправьте другу (или просто код комнаты)</span><textarea class="cx-input cx-p2p-code" id="p2p-offer-out" rows="3" readonly>' + esc(state.p2pOffer.link) + '</textarea></label>' +
              '<div class="cx-form-foot" style="margin-top:6px"><button type="button" class="cx-btn cx-btn-primary cx-btn-sm" id="p2p-offer-copy">Копировать ссылку</button><button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" id="p2p-offer-new">Новое приглашение</button></div>' +
              '<label class="cx-field" style="margin-top:10px"><span>Код-ответ от друга (начинается на CXP1A…)</span><textarea class="cx-input cx-p2p-code" id="p2p-answer-in" rows="3" placeholder="Вставьте сюда код-ответ" autocomplete="off">' + esc(state.p2pWait || '') + '</textarea></label>' +
              '<div class="cx-form-foot" style="margin-top:6px"><button type="button" class="cx-btn cx-btn-dark cx-btn-sm" id="p2p-connect-btn">Подключить</button><span class="cx-hint" id="p2p-invite-msg">' + esc(state.p2pNote || '') + '</span></div>'
            : '<p class="cx-hint" style="margin:10px 0 0" id="p2p-invite-msg">' + esc(state.p2pNote || '') + '</p>') +
        '</div>' +
        '<div class="cx-p2p-col">' +
          '<label class="cx-field"><span>Вы игрок (телефон): ссылка или код мастера</span><textarea class="cx-input cx-p2p-code" id="p2p-offer-in" rows="3" placeholder="Вставьте сюда ссылку-приглашение, код CXP1O… или код комнаты" autocomplete="off">' + esc(state.p2pInvite || '') + '</textarea></label>' +
          '<div class="cx-form-foot" style="margin-top:8px"><button type="button" class="cx-btn cx-btn-dark" id="p2p-join-btn">Присоединиться к P2P-столу</button></div>' +
          '<p class="cx-form-msg" id="p2p-join-msg" role="alert">' + esc(state.p2pJoinMsg || '') + '</p>' +
          (state.p2pAnswer ? '<label class="cx-field"><span>Код-ответ — скопируйте и отправьте мастеру</span><textarea class="cx-input cx-p2p-code" id="p2p-answer-out" rows="3" readonly>' + esc(state.p2pAnswer) + '</textarea></label>' +
            '<div class="cx-form-foot" style="margin-top:6px"><button type="button" class="cx-btn cx-btn-primary cx-btn-sm" id="p2p-answer-copy">Копировать код-ответ</button><span class="cx-hint">Ждём, пока мастер вставит код…</span></div>' : '') +
          '<p class="cx-hint" style="margin:8px 0 0">Работает, пока у мастера открыта эта страница. Если соединение не устанавливается (мобильный оператор с «симметричным NAT»), попробуйте Wi‑Fi или попросите новое приглашение.</p>' +
        '</div>' +
      '</div>' +
      '</section>';
  }

  function bindP2PInvite(host) {
    if (!host) return;
    var hostBtn = $('#p2p-host-btn', host);
    if (hostBtn) hostBtn.addEventListener('click', p2pHostStart);
    var copyOffer = $('#p2p-offer-copy', host);
    if (copyOffer) copyOffer.addEventListener('click', function () { if (state.p2pOffer) copyText(state.p2pOffer.link, 'Ссылка-приглашение скопирована'); });
    var newOffer = $('#p2p-offer-new', host);
    if (newOffer) newOffer.addEventListener('click', function () { if (state.p2p && state.p2pRole === 'host') makeP2POffer(); });
    var connectBtn = $('#p2p-connect-btn', host);
    if (connectBtn) connectBtn.addEventListener('click', p2pHostConnect);
    var ansIn = $('#p2p-answer-in', host);
    if (ansIn) ansIn.addEventListener('input', function () { state.p2pWait = ansIn.value; });
    var joinBtn = $('#p2p-join-btn', host);
    if (joinBtn) joinBtn.addEventListener('click', p2pGuestJoin);
    var offerIn = $('#p2p-offer-in', host);
    if (offerIn) offerIn.addEventListener('input', function () { state.p2pInvite = offerIn.value; });
    var copyAns = $('#p2p-answer-copy', host);
    if (copyAns) copyAns.addEventListener('click', function () { if (state.p2pAnswer) copyText(state.p2pAnswer, 'Код-ответ скопирован'); });
  }

  function setFieldVal(id, v) {
    var el = $('#' + id); if (!el) return;
    if (el.value === v) return;
    if (!el.readOnly && document.activeElement === el) return;
    el.value = v;
  }
  function setFieldText(id, v) {
    var el = $('#' + id); if (el && el.textContent !== v) el.textContent = v;
  }
  function updateP2PFields() {
    var link = state.p2pOffer ? state.p2pOffer.link : '';
    setFieldVal('p2p-offer-out', link); setFieldVal('p2p-room-offer-out', link);
    setFieldVal('p2p-answer-in', state.p2pWait || ''); setFieldVal('p2p-room-answer-in', state.p2pWait || '');
    setFieldText('p2p-invite-msg', state.p2pNote || ''); setFieldText('p2p-room-invite-msg', state.p2pNote || '');
    setFieldVal('p2p-offer-in', state.p2pInvite || '');
    setFieldText('p2p-join-msg', state.p2pJoinMsg || '');
    setFieldVal('p2p-answer-out', state.p2pAnswer || '');
  }
  function refreshP2PInvite() {
    if (!state.room) { state.shareJson = ''; renderShare(); }
    updateP2PFields();
  }

  function p2pRoomPanelHtml() {
    return '<section class="cx-paper cx-share-card" id="p2p-room-panel" aria-labelledby="p2p-room-panel-title">' +
      '<h2 id="p2p-room-panel-title">Пригласить игрока по P2P</h2>' +
      '<p class="cx-hint" style="margin:0 0 8px">1. Скопируйте ссылку-приглашение и отправьте другу в Telegram / WhatsApp. 2. Друг откроет её на телефоне, нажмёт «Присоединиться к P2P-столу» и пришлёт вам код-ответ. 3. Вставьте код-ответ сюда и нажмите «Подключить». 4. Для следующего игрока нажмите «Новое приглашение». В комнате может быть до 8 человек: вы (мастер) и 7 игроков.</p>' +
      '<label class="cx-field"><span>Ссылка-приглашение для друга</span><textarea class="cx-input cx-p2p-code" id="p2p-room-offer-out" rows="3" readonly placeholder="Готовлю приглашение…"></textarea></label>' +
      '<div class="cx-form-foot" style="margin-top:6px"><button type="button" class="cx-btn cx-btn-primary cx-btn-sm" id="p2p-room-offer-copy">Копировать ссылку</button><button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" id="p2p-room-offer-new">Новое приглашение</button></div>' +
      '<label class="cx-field" style="margin-top:10px"><span>Код-ответ от друга (CXP1A…)</span><textarea class="cx-input cx-p2p-code" id="p2p-room-answer-in" rows="3" placeholder="Вставьте сюда код-ответ" autocomplete="off"></textarea></label>' +
      '<div class="cx-form-foot" style="margin-top:6px"><button type="button" class="cx-btn cx-btn-dark cx-btn-sm" id="p2p-room-connect-btn">Подключить</button><span class="cx-hint" id="p2p-room-invite-msg"></span></div>' +
      '</section>';
  }

  async function p2pHostStart() {
    if (!window.CXP2P) { toast('Модуль P2P не загрузился — обновите страницу.'); return; }
    var nameEl = $('#p2p-name');
    var name = ((nameEl && nameEl.value) || '').trim();
    if (name.length < 2) { toast('Название кампании — минимум 2 символа'); if (nameEl) nameEl.focus(); return; }
    try {
      state.p2p = window.CXP2P.createHost({ user: p2pUser(), onMessage: handle });
      state.p2pRole = 'host';
      state.p2pOffer = null; state.p2pWait = ''; state.p2pNote = 'Готовлю ссылку-приглашение…'; state.p2pAnswer = ''; state.p2pJoinMsg = '';
      state.wsOpen = true; state.connectedOnce = true; state.authed = true;
      disconnectLocal();
      send({ type: 'create_room', name: name, system: 'D&D 5e', isOpen: false });
      makeP2POffer();
    } catch (e) {
      state.p2p = null; state.p2pRole = '';
      toast(e && e.message ? e.message : 'Не удалось создать P2P-стол');
    }
  }

  async function makeP2POffer() {
    if (!state.p2p || state.p2pRole !== 'host') return;
    state.p2pOffer = null; state.p2pNote = 'Готовлю ссылку-приглашение…';
    refreshP2PInvite();
    try {
      var res = await state.p2p.newOffer();
      if (!state.p2p || state.p2pRole !== 'host') return;
      state.p2pOffer = res; state.p2pNote = 'Ссылка готова: скопируйте её и отправьте другу.';
    } catch (e) {
      state.p2pNote = (e && e.message) ? e.message : 'Не удалось подготовить приглашение';
    }
    refreshP2PInvite();
  }

  async function p2pHostConnect() {
    if (!state.p2p || state.p2pRole !== 'host') return;
    var raw = (state.p2pWait || '').trim();
    if (!raw) { state.p2pNote = 'Вставьте код-ответ, который прислал друг.'; refreshP2PInvite(); return; }
    state.p2pNote = 'Подключаю друга…';
    refreshP2PInvite();
    try {
      await state.p2p.acceptAnswer(raw);
      state.p2pWait = ''; state.p2pNote = 'Друг подключён!';
      if (state.p2p && state.p2pRole === 'host') makeP2POffer();
      else refreshP2PInvite();
    } catch (e) {
      state.p2pNote = (e && e.message) ? e.message : 'Не удалось подключить друга';
      refreshP2PInvite();
      toast(state.p2pNote);
    }
  }

  async function p2pGuestJoin() {
    if (!window.CXP2P) { toast('Модуль P2P не загрузился — обновите страницу.'); return; }
    var raw = (state.p2pInvite || '').trim();
    if (!raw) { state.p2pJoinMsg = 'Вставьте ссылку-приглашение или код мастера.'; refreshP2PInvite(); return; }
    state.p2pJoinMsg = 'Готовлю код-ответ…'; state.p2pAnswer = ''; state.p2pNote = '';
    refreshP2PInvite();
    disconnectLocal();
    if (!state.p2p || state.p2pRole !== 'guest') {
      state.p2p = window.CXP2P.createGuest({ user: p2pUser(), onMessage: handle });
      state.p2pRole = 'guest';
    }
    try {
      var res = await state.p2p.join(raw);
      state.p2pAnswer = res.code;
      state.p2pJoinMsg = 'Код-ответ готов. Скопируйте его и отправьте мастеру — как только он вставит код, стол откроется автоматически.';
      try { if (window.CXP2P && /[?&]p2p=/.test(location.search)) history.replaceState(null, '', location.pathname); } catch (e) {}
    } catch (e) {
      state.p2pJoinMsg = (e && e.message) ? e.message : 'Не удалось принять приглашение';
      if (state.p2p) { try { state.p2p.close(); } catch (err) {} }
      state.p2p = null; state.p2pRole = '';
      if (state.localMode && state.me) { state.me = localRoomIdentity(); connectLocal(); }
    }
    refreshP2PInvite();
  }

  function p2pUser() {
    var u = state.me || API.user() || localRoomIdentity();
    return { id: u.id, name: u.name || u.displayName || u.login || 'Игрок' };
  }

  function leaveP2P() {
    if (state.p2p) { try { state.p2p.close(); } catch (e) {} }
    state.p2p = null; state.p2pRole = '';
    state.p2pOffer = null; state.p2pWait = ''; state.p2pNote = 'Стол закрыт.'; state.p2pAnswer = ''; state.p2pInvite = ''; state.p2pPanelOpen = false;
    state.room = null; state.wantRoom = null; state.wsOpen = false; state.shareJson = '';
    if (state.localMode) {
      state.me = localRoomIdentity(); state.authed = true; state.connectedOnce = true; state.wsOpen = true;
      connectLocal();
    }
    try { history.replaceState(null, '', 'game.html'); } catch (e) {}
    renderLobby();
  }

  // ---------- Онлайн-релей (GitHub Pages): комнаты видны всем, работают через публичные релеи ----------
  function relayLobbyHtml() {
    return '<section class="cx-paper cx-share-card cx-relay-card" id="relay-card" aria-labelledby="relay-title">' +
      '<h2 id="relay-title">Онлайн-стол для всех (через интернет)</h2>' +
      '<p class="cx-hint" style="margin:0 0 10px">Работает на GitHub Pages и в любом браузере, даже если прямое P2P-соединение не поднимается (симметричный NAT, строгий мобильный интернет): все подключаются к общим онлайн-релеям. <strong>Комната сразу появляется в «Открытых комнатах» у всех посетителей сайта</strong> — другу достаточно нажать «Войти» в вашей комнате или ввести её код приглашения. Ссылки и коды можно не пересылать. Пока ваша страница открыта, стол доступен; в комнате до 8 человек: мастер и 7 игроков.</p>' +
      '<div class="cx-relay-form">' +
        '<label class="cx-field" style="flex:1 1 220px"><span>Название онлайн-кампании</span><input type="text" class="cx-input" id="relay-name" maxlength="40" value="' + esc(state.relayName || 'Онлайн-кампания') + '" autocomplete="off"></label>' +
        '<button type="button" class="cx-btn cx-btn-primary" id="relay-host-btn">Создать онлайн-комнату</button>' +
      '</div>' +
      '<p class="cx-hint" style="margin:8px 0 0">Связь идёт через публичные онлайн-релеи (исходящее WSS-соединение): комнаты и сообщения видны всем посетителям сайта — не пишите там личные данные. <span id="relay-watch-status"></span></p>' +
      '</section>';
  }
  function bindRelayLobby(host) {
    var btn = $('#relay-host-btn', host);
    if (btn) btn.addEventListener('click', relayHostStart);
    var inp = $('#relay-name', host);
    if (inp) inp.addEventListener('input', function () { state.relayName = inp.value; });
  }
  function updateRelayWatchStatus() {
    var el = $('#relay-watch-status'); if (!el) return;
    var st = state.relayWatchStatus || 'connecting';
    var n = (state.relayRooms || []).length;
    var txt;
    if (st === 'online') txt = 'Релей на связи' + (n ? ' · открытых онлайн-комнат: ' + n : ' · онлайн-комнат пока нет');
    else if (st === 'failed') txt = 'Онлайн-релей сейчас недоступен — попробуйте позже.';
    else txt = 'Подключаюсь к онлайн-релею…';
    if (el.textContent !== txt) el.textContent = txt;
  }
  function startRelayWatch() {
    if (!state.localMode || state.relayWatch) return;
    if (!window.CXRelay) { state.relayWatchStatus = 'failed'; updateRelayWatchStatus(); return; }
    try {
      state.relayWatch = window.CXRelay.watchRooms({
        onRooms: function (rooms) {
          state.relayRooms = (rooms || []).map(function (c) {
            return { id: c.id, name: c.name, system: c.system || 'D&D 5e', gmName: c.gmName || 'Мастер', members: c.members || 1, max: c.max || 8, online: c.members || 1, code: c.code || '', relay: true };
          });
          if (!state.room) renderLobby();
          updateRelayWatchStatus();
        },
        onStatus: function (st) {
          if (state.relayWatchStatus === st) return;
          state.relayWatchStatus = st;
          updateRelayWatchStatus();
        }
      });
    } catch (e) {
      state.relayWatchStatus = 'failed';
      updateRelayWatchStatus();
    }
  }
  function relayUser() {
    var u = state.me || API.user() || localRoomIdentity();
    return { id: u.id, name: u.name || u.displayName || u.login || 'Игрок' };
  }
  function relayOnStatus(st) {
    var prev = state.relayStatus;
    state.relayStatus = st;
    if (state.relayRole) {
      state.wsOpen = (st === 'online');
      if (state.room && prev !== st) renderRoom();
      if (st === 'offline' && prev === 'online') toast('Онлайн-релей: связь потеряна, переподключаюсь…');
    }
    updateRelayWatchStatus();
  }
  function relayHostStart() {
    if (!window.CXRelay) { toast('Модуль онлайн-релея не загрузился — обновите страницу.'); return; }
    var nameEl = $('#relay-name');
    var name = ((nameEl && nameEl.value) || state.relayName || '').trim();
    if (name.length < 2) { toast('Название кампании — минимум 2 символа'); if (nameEl) nameEl.focus(); return; }
    state.relayName = name;
    try {
      state.relay = window.CXRelay.createHost({ user: relayUser(), onMessage: handle, onStatus: relayOnStatus });
      state.relayRole = 'host';
      state.relayStatus = 'connecting'; state.relayNote = '';
      state.wsOpen = true; state.connectedOnce = true; state.authed = true;
      state.shareJson = '';
      disconnectLocal();
      send({ type: 'create_room', name: name, system: 'D&D 5e', isOpen: true });
    } catch (e) {
      state.relay = null; state.relayRole = ''; state.relayStatus = '';
      toast(e && e.message ? e.message : 'Не удалось создать онлайн-комнату');
    }
  }
  async function relayJoin(roomId) {
    if (!window.CXRelay) { toast('Модуль онлайн-релея не загрузился — обновите страницу.'); return; }
    if (state.relayRole) return;
    var guest;
    try { guest = window.CXRelay.createGuest({ user: relayUser(), onMessage: handle, onStatus: relayOnStatus }); }
    catch (e) { toast(e && e.message ? e.message : 'Не удалось подключиться к онлайн-релею'); return; }
    state.relay = guest; state.relayRole = 'guest'; state.relayStatus = 'connecting'; state.relayNote = '';
    state.shareJson = '';
    disconnectLocal();
    var msgEl = $('#join-code-msg'); if (msgEl) msgEl.textContent = 'Подключаюсь к онлайн-комнате…';
    toast('Подключаюсь к онлайн-комнате…');
    try {
      await guest.join(roomId);
      if (state.relay !== guest) return;
      var me2 = $('#join-code-msg'); if (me2) me2.textContent = '';
    } catch (e) {
      if (state.relay !== guest) return;
      var emsg = e && e.message ? e.message : 'Не удалось войти в онлайн-комнату';
      leaveRelay();
      var jm = $('#join-code-msg'); if (jm) jm.textContent = emsg;
      toast(emsg);
    }
  }
  function leaveRelay() {
    if (state.relay) { try { state.relay.close(); } catch (e) {} }
    state.relay = null; state.relayRole = ''; state.relayStatus = ''; state.relayNote = '';
    state.room = null; state.wantRoom = null; state.shareJson = '';
    try { history.replaceState(null, '', 'game.html'); } catch (e) {}
    if (state.localMode) {
      state.me = localRoomIdentity(); state.authed = true; state.connectedOnce = true; state.wsOpen = true;
      connectLocal();
    } else {
      state.wsOpen = false;
      renderLobby();
    }
    updateRelayWatchStatus();
  }

  function showBanner(html) { var el = $('#game-offline'); if (!el) return; el.hidden = false; el.innerHTML = html; }
  function showOffline(msg) {
    var el = $('#game-offline'); if (!el) return;
    el.hidden = false;
    el.innerHTML = '<span>' + esc(msg || (API.online() ? 'Игровой стол доступен после входа в аккаунт.' : 'Страница открыта как файл. Запустите start.bat (или node server.js) и откройте http://127.0.0.1:3000/game.html — тогда заработает мультиплеер.')) + '</span>' + (API.online() ? '<a class="cx-btn cx-btn-primary cx-btn-sm" href="' + API.loginUrl('game.html') + '">Войти</a>' : '<span class="cx-pill">Нужен сервер</span>');
  }
  function hideOffline() { var el = $('#game-offline'); if (el) el.hidden = true; }
  function showLoginRequired() {
    showBanner('<span>' + esc(state.localMode
      ? 'Чтобы создавать комнаты и играть, войдите в аккаунт. Сайт открыт без сервера, поэтому доступны локальные комнаты (между вкладками этого браузера); аккаунт тоже локальный — зарегистрироваться или войти можно на странице входа.'
      : 'Чтобы создавать комнаты и играть с друзьями, войдите в аккаунт.') + '</span><a class="cx-btn cx-btn-primary cx-btn-sm" href="' + API.loginUrl('game.html') + '">Войти</a>');
    lobby.hidden = false; roomView.hidden = true;
    var rl = $('#room-list');
    if (rl && !state.rooms.length) rl.innerHTML = '<div class="cx-empty" style="padding:20px 8px"><p style="margin:0">Войдите в аккаунт, чтобы увидеть открытые комнаты и создать свою.</p></div>';
  }

  function handle(msg) {
    switch (msg.type) {
      case 'hello': state.rooms = msg.rooms || []; renderLobby(); break;
      case 'auth_ok':
        state.authed = !!msg.user; state.me = msg.user || state.me;
        if (state.p2p || state.relay) state.wsOpen = true;
        if (msg.rooms) { state.rooms = msg.rooms; renderLobby(); }
        if (!state.authed) { showLoginRequired(); break; }
        if (state.room) { /* уже в комнате */ }
        break;
      case 'room_list': state.rooms = msg.rooms || []; if (!state.room) renderLobby(); break;
      case 'room_created':
        state.wantRoom = msg.roomId;
        break;
      case 'room_state':
        state.room = msg.room;
        if (state.wantRoom && msg.room.id === state.wantRoom) state.wantRoom = null;
        if (!state.relayRole) {
          if (state.me && msg.room.id) { state.wantRoom = msg.room.id; }
          try { history.replaceState(null, '', 'game.html?room=' + encodeURIComponent(msg.room.id)); } catch (e) {}
        }
        renderRoom();
        break;
      case 'kicked':
        state.room = null; state.wantRoom = null;
        try { history.replaceState(null, '', 'game.html'); } catch (e) {}
        if (state.relayRole) { leaveRelay(); }
        else renderLobby();
        toast('Вас исключили из комнаты.'); break;
      case 'room_closed':
        state.room = null; state.wantRoom = null;
        try { history.replaceState(null, '', 'game.html'); } catch (e) {}
        renderLobby(); toast('Комната закрыта: в ней не осталось участников.'); break;
      case 'error':
        toast(msg.message || 'Ошибка'); if (!state.room) { var m = $('#join-code-msg'); if (m) m.textContent = msg.message || ''; var cm = $('#create-room-msg'); if (cm) cm.textContent = msg.message || ''; }
        if (state.p2pRole === 'guest' && !state.room && /заполнен/i.test(msg.message || '')) { leaveP2P(); state.p2pJoinMsg = msg.message; refreshP2PInvite(); }
        break;
      case 'room_list_update': state.rooms = msg.rooms || []; if (!state.room) renderLobby(); break;
      case 'p2p_closed':
        if (state.p2pRole) {
          var wasGuest = state.p2pRole === 'guest';
          var closeMsg = msg.message || 'Соединение P2P закрыто.';
          leaveP2P();
          state.p2pNote = closeMsg;
          if (wasGuest) { state.p2pJoinMsg = closeMsg; state.p2pAnswer = ''; }
          refreshP2PInvite();
          toast(closeMsg);
        }
        break;
      case 'relay_closed':
        if (state.relayRole) {
          var relayCloseMsg = msg.message || 'Онлайн-стол закрыт.';
          leaveRelay();
          var rjm = $('#join-code-msg'); if (rjm) rjm.textContent = relayCloseMsg;
          toast(relayCloseMsg);
        }
        break;
    }
  }

  // ---------- Лобби ----------
  function renderLobby() {
    if (state.room) return;
    lobby.hidden = false; roomView.hidden = true;
    renderShare();
    var host = $('#room-list'); if (!host) return;
    if (!state.authed) {
      if (API.online() && (!state.me || state.me.guest)) { /* гость увидит кнопку входа выше */ }
    }
    var allRooms = (state.rooms || []).concat(state.relayRooms || []);
    if (!allRooms.length) {
      host.innerHTML = '<div class="cx-empty" style="padding:20px 8px"><p style="margin:0">Открытых комнат пока нет. Создайте первую — друзья увидят её в этом списке.</p></div>';
      updateRelayWatchStatus();
      return;
    }
    host.innerHTML = allRooms.map(function (r) {
      var rmax = r.max || 8, rfull = r.members >= rmax;
      var rOnline = (r.online != null ? r.online : r.members);
      var joinAttr = r.relay ? 'data-join-relay="' + esc(r.id) + '"' : 'data-join="' + esc(r.id) + '"';
      return '<div class="cx-room-row' + (r.relay ? ' is-relay' : '') + '"><div><strong>' + esc(r.name) + (r.relay ? ' <span class="cx-pill cx-pill-teal">в интернете</span>' : '') + '</strong><small>' + esc(r.system || 'D&D 5e') + ' · мастер ' + esc(r.gmName) + ' · ' + r.members + '/' + rmax + ' участников · ' + rOnline + ' онлайн' + (rfull ? ' · мест нет' : '') + '</small></div>' + (rfull ? '<button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" disabled>Заполнена</button>' : '<button type="button" class="cx-btn cx-btn-primary cx-btn-sm" ' + joinAttr + '>Войти</button>') + '</div>';
    }).join('');
    $$('[data-join]', host).forEach(function (b) { b.addEventListener('click', function () { joinRoom(b.getAttribute('data-join')); }); });
    $$('[data-join-relay]', host).forEach(function (b) { b.addEventListener('click', function () { relayJoin(b.getAttribute('data-join-relay')); }); });
    updateRelayWatchStatus();
  }

  function joinRoom(id, code) {
    if (!state.authed) { showLoginRequired(); return; }
    state.wantRoom = String(id).trim();
    send({ type: 'join_room', roomId: state.wantRoom, inviteCode: code || '' });
  }

  function bindLobby() {
    $('#rooms-refresh').addEventListener('click', function () { if (state.authed) send({ type: 'room_list' }); else connect(); });
    var cf = $('#create-room-form');
    cf.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!state.authed) { showLoginRequired(); return; }
      var name = (cf.elements.name.value || '').trim();
      if (name.length < 2) { $('#create-room-msg').textContent = 'Введите название комнаты — минимум 2 символа.'; return; }
      $('#create-room-msg').textContent = '';
      if (send({ type: 'create_room', name: name, system: cf.elements.system.value, isOpen: cf.elements.isOpen.value === '1' })) cf.elements.name.value = '';
    });
    var jf = $('#join-code-form');
    jf.addEventListener('submit', function (e) {
      e.preventDefault();
      var code = (jf.elements.code.value || '').trim();
      if (!code) { $('#join-code-msg').textContent = 'Введите код приглашения или ID комнаты.'; return; }
      $('#join-code-msg').textContent = '';
      var lc = code.toLowerCase(), uc = code.toUpperCase();
      var isLocal = (state.rooms || []).some(function (r) { return String(r.id).toLowerCase() === lc || String(r.code || '').toUpperCase() === uc; });
      if (!isLocal && state.localMode) {
        var relayMatch = (state.relayRooms || []).filter(function (r) { return String(r.id).toLowerCase() === lc || String(r.code || '').toUpperCase() === uc; })[0];
        if (relayMatch) { relayJoin(relayMatch.id); return; }
        if (/^[0-9a-f]{8}$/i.test(code)) { relayJoin(lc); return; }
      }
      joinRoom(code, code);
    });
  }

  // ---------- Инвентарь (мастер правит инвентари игроков), каталог монстров и свои монстры ----------
  function invRarityPill(r) {
    if (r === 'легендарный' || r === 'артефакт') return 'cx-pill-gold';
    if (r === 'очень редкий') return 'cx-pill-custom';
    if (r === 'редкий') return 'cx-pill-teal';
    return '';
  }
  var INV_RARITY_LIST = ['обычный', 'необычный', 'редкий', 'очень редкий', 'легендарный', 'артефакт'];
  var INV_SLOTS = 36;
  function invRarityClass(r) {
    if (r === 'необычный') return 'r-uncommon';
    if (r === 'редкий') return 'r-rare';
    if (r === 'очень редкий') return 'r-veryrare';
    if (r === 'легендарный') return 'r-legendary';
    if (r === 'артефакт') return 'r-artifact';
    return 'r-common';
  }
  function equipmentCatalog() { return Array.isArray(window.CX_EQUIPMENT) ? window.CX_EQUIPMENT : []; }
  var eqLowerCache = null;
  function equipmentLower() {
    var all = equipmentCatalog();
    if (eqLowerCache && eqLowerCache.length === all.length) return eqLowerCache;
    eqLowerCache = all.map(function (it) { return String((it && it.n) || '').toLowerCase(); });
    return eqLowerCache;
  }
  function invSearchResultsHtml(query) {
    var all = equipmentCatalog();
    if (!all.length) return '<p class="cx-hint" style="margin:0">Каталог снаряжения не загрузился — обновите страницу (файл data/equipment-catalog.js).</p>';
    var q = String(query || '').trim().toLowerCase();
    var terms = q.split(/\s+/).filter(Boolean);
    if (!terms.length) return '<p class="cx-hint" style="margin:0">Начните вводить название — поиск идёт по ' + all.length.toLocaleString('ru-RU') + ' предметам снаряжения: оружие, доспехи, щиты, зелья, свитки, кольца, посохи, жезлы, волшебные палочки и чудесные предметы.</p>';
    var lower = equipmentLower();
    var list = [], total = 0;
    for (var i = 0; i < all.length; i++) {
      var hay = lower[i] || '';
      var ok = true;
      for (var k = 0; k < terms.length; k++) { if (hay.indexOf(terms[k]) < 0) { ok = false; break; } }
      if (ok) { total++; if (list.length < 40) list.push(i); }
    }
    if (!total) return '<p class="cx-hint" style="margin:0">Ничего не найдено — измените запрос или введите название вручную.</p>';
    return '<div class="cx-hint" style="margin:0 0 4px">Найдено: ' + total.toLocaleString('ru-RU') + (total > 40 ? ' (показаны первые 40 — уточните запрос)' : '') + '</div>' + list.map(function (idx) {
      var it = all[idx];
      return '<button type="button" class="cx-pick-row" data-eq-pick="' + idx + '"><span class="cx-pick-main"><strong>' + esc(it.n) + '</strong><small>' + esc(it.t || it.c || '') + (it.r ? ' · ' + esc(it.r) : '') + (it.d ? ' · ' + esc(String(it.d).slice(0, 120)) : '') + '</small></span><span class="cx-pick-act">Выбрать</span></button>';
    }).join('');
  }
  function invSlotsOf(list) {
    var arr = new Array(INV_SLOTS);
    for (var i = 0; i < arr.length; i++) arr[i] = null;
    (list || []).forEach(function (it) { if (it && typeof it.slot === 'number' && it.slot >= 0 && it.slot < INV_SLOTS) arr[it.slot] = it; });
    return arr;
  }
  function invGridHtml(list, heroId, editable) {
    var slots = invSlotsOf(list);
    var cells = slots.map(function (it, idx) {
      var attrs = ' data-slot="' + idx + '" data-hero="' + esc(heroId) + '"';
      if (!it) return '<div class="cx-slot is-empty"' + attrs + ' aria-label="Пустая клетка ' + (idx + 1) + '"></div>';
      var isum = (window.CXRules && typeof window.CXRules.itemSummary === 'function') ? window.CXRules.itemSummary(it) : '';
      var tip = it.name + ' · ' + (it.rarity || 'предмет') + (it.from ? ' · ' + it.from : '') + (it.desc ? ' · ' + it.desc : '') + (isum ? ' · ' + isum : '');
      return '<div class="cx-slot ' + invRarityClass(it.rarity) + '"' + attrs + ' data-item="' + esc(it.id) + '" title="' + esc(tip) + '"' + (editable ? ' draggable="true"' : '') + '>' +
        '<span class="cx-slot-name">' + esc(it.name) + '</span>' +
        (editable ? '<span class="cx-slot-acts"><button type="button" class="cx-slot-btn" data-inv-edit="' + esc(it.id) + '" data-inv-user="' + esc(heroId) + '" title="Переименовать">✎</button><button type="button" class="cx-slot-btn danger" data-inv-drop="' + esc(it.id) + '" data-inv-user="' + esc(heroId) + '" title="Убрать предмет">×</button></span>' : '') +
        '</div>';
    }).join('');
    return '<div class="cx-inv-grid' + (editable ? ' is-editable' : '') + '" data-inv-hero="' + esc(heroId) + '" role="list" aria-label="Инвентарь: 36 клеток">' + cells + '</div>';
  }
  function monsterCatalog() { return Array.isArray(window.CODEX_MONSTERS) ? window.CODEX_MONSTERS : []; }
  function monsterResultsHtml(room) {
    var q = String(state.monsterQuery || '').trim().toLowerCase();
    var customs = (room.customMonsters || []);
    var html = '';
    if (customs.length) {
      html += '<div class="cx-monster-group"><div class="cx-hint" style="margin:0 0 4px">Свои монстры (' + customs.length + ')</div>' + customs.map(function (m) {
        return '<button type="button" class="cx-pick-row" data-pick-custom="' + esc(m.id) + '"><span class="cx-pick-main"><strong>' + esc(m.name) + '</strong><small>свой монстр · HP ' + (m.hp || 10) + ' · КД ' + (m.ac || '—') + ' · иниц. ' + sgn(m.initMod || 0) + '</small></span><span class="cx-pick-act">Выбрать</span></button>';
      }).join('') + '</div>';
    }
    var all = monsterCatalog();
    if (!all.length) { html += '<p class="cx-hint" style="margin:0">Каталог монстров не загрузился — обновите страницу.</p>'; return html; }
    var terms = q.split(/\s+/).filter(Boolean), list = [];
    if (terms.length) {
      for (var i = 0; i < all.length; i++) {
        var m = all[i]; var hay = String(m.n || '').toLowerCase(); var ok = true;
        for (var k = 0; k < terms.length; k++) { if (hay.indexOf(terms[k]) < 0) { ok = false; break; } }
        if (ok) { list.push(m); if (list.length >= 40) break; }
      }
    }
    if (!terms.length) {
      html += '<p class="cx-hint" style="margin:0">Введите название монстра (например, «гоблин» или «дракон») — появятся подходящие из каталога (' + all.length.toLocaleString('ru-RU') + ' монстров).</p>';
    } else if (!list.length) {
      html += '<p class="cx-hint" style="margin:0">В каталоге ничего не найдено — измените запрос или создайте своего монстра.</p>';
    } else {
      html += '<div class="cx-monster-group"><div class="cx-hint" style="margin:0 0 4px">Каталог: ' + (list.length >= 40 ? 'первые 40' : list.length) + ' — уточните запрос, если нужно больше</div>' + list.map(function (m) {
        return '<button type="button" class="cx-pick-row" data-pick-monster="' + esc(m.n) + '"><span class="cx-pick-main"><strong>' + esc(m.n) + '</strong><small>ОП ' + esc(m.cr || '—') + (m.t ? ' · ' + esc(m.t) : '') + ' · HP ' + m.hp + ' · КД ' + m.ac + ' · иниц. ' + sgn(m.dm || 0) + (m.hb ? ' · Homebrew' : (m.pack ? ' · Кастом' : '')) + (m.src ? ' · ' + esc(m.src) : '') + '</small></span><span class="cx-pick-act">Выбрать</span></button>';
      }).join('') + '</div>';
    }
    return html;
  }
  function combatEditFormHtml(c, room) {
    return '<li class="cx-combat-item' + (room.turn === c.id ? ' is-turn' : '') + '"><form class="cx-combat-edit" data-combat-edit-form="' + esc(c.id) + '" novalidate>' +
      '<label class="cx-field"><span>Имя</span><input type="text" name="name" maxlength="40" value="' + esc(c.name) + '"></label>' +
      '<label class="cx-field"><span>HP</span><input type="number" name="hp" min="0" max="999" value="' + c.hp + '"></label>' +
      '<label class="cx-field"><span>Макс. HP</span><input type="number" name="maxHp" min="1" max="999" value="' + c.maxHp + '"></label>' +
      '<label class="cx-field"><span>КД</span><input type="number" name="ac" min="1" max="40" placeholder="—" value="' + (c.ac != null ? esc(c.ac) : '') + '"></label>' +
      '<label class="cx-field"><span>Иниц. мод.</span><input type="number" name="initMod" min="-10" max="20" value="' + (c.initMod || 0) + '"></label>' +
      '<div class="cx-form-foot" style="grid-column:1/-1"><button type="submit" class="cx-btn cx-btn-primary cx-btn-sm">Сохранить</button><button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" data-combat-cancel="1">Отмена</button></div></form></li>';
  }

  function locationsCatalog() { return Array.isArray(window.CX_LOCATIONS) ? window.CX_LOCATIONS : []; }
  function locationById(id) {
    var list = locationsCatalog();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function locationMapHtml(loc) {
    if (!loc) return '';
    var pal = loc.palette || ['#2a1c12', '#8a4b24', '#ffcf7a'];
    var zones = loc.zones || [];
    return '<div class="cx-loc-map" style="--loc-bg:' + esc(pal[0]) + ';--loc-wall:' + esc(pal[1]) + ';--loc-accent:' + esc(pal[2]) + '">' +
      zones.map(function (z, i) { return '<span class="cx-loc-zone' + (i === 0 ? ' is-entry' : '') + '">' + esc(z) + '</span>'; }).join('') + '</div>';
  }
  function locationCardHtml(room, isGm) {
    var locs = locationsCatalog();
    var loc = locationById(room.location || '');
    var sel = '';
    if (isGm) {
      sel = '<label class="cx-field cx-loc-select"><span>Локация (карта) поля боя</span><select id="location-select"><option value="">— не выбрана —</option>' +
        locs.map(function (l) { return '<option value="' + esc(l.id) + '"' + (loc && loc.id === l.id ? ' selected' : '') + '>' + esc(l.name) + ' · опасность ' + l.danger + '</option>'; }).join('') +
        '</select></label>';
    }
    if (!loc) {
      return '<section class="cx-paper cx-game-card" id="location-card"><h3>Карта и локация</h3>' + sel +
        (isGm ? '<p class="cx-hint" style="margin:0">Выберите локацию — здесь появится карта и враги, которых можно добавить в бой.</p>' : '<p class="cx-hint" style="margin:0">Мастер ещё не выбрал локацию. Как только выберет — здесь появится карта и описание места.</p>') + '</section>';
    }
    var enemyRows = (loc.enemies || []).map(function (en, idx) {
      var count = Math.max(1, parseInt(en.count, 10) || 1);
      var opts = ''; for (var n = 1; n <= count; n++) opts += '<option value="' + n + '">' + n + '</option>';
      return '<li class="cx-loc-enemy"><div class="cx-loc-enemy-main"><strong>' + esc(en.name) + '</strong> <span class="cx-pill">×' + count + ' в локации</span><small>HP ' + esc(en.hp) + ' · КД ' + esc(en.ac) + ' · иниц. ' + sgn(en.initMod || 0) + (en.note ? ' · ' + esc(en.note) : '') + '</small></div>' +
        (isGm ? '<span class="cx-loc-enemy-act"><select class="cx-input cx-input-sm" data-enemy-count="' + idx + '" aria-label="Количество">' + opts + '</select><button type="button" class="cx-btn cx-btn-primary cx-btn-sm" data-enemy-add="' + idx + '">В бой</button></span>' : '') + '</li>';
    }).join('');
    var gmAll = isGm ? '<div class="cx-loc-actions"><button type="button" class="cx-btn cx-btn-dark cx-btn-sm" id="add-all-enemies">Добавить всех врагов локации в бой</button></div>' : '';
    return '<section class="cx-paper cx-game-card" id="location-card"><h3>Карта и локация <span class="cx-pill">' + esc(loc.kind) + '</span></h3>' + sel +
      '<div class="cx-loc-head"><div><strong>' + esc(loc.name) + '</strong><p class="cx-loc-desc">' + esc(loc.desc) + '</p><p class="cx-loc-flavor">' + esc(loc.flavor || '') + '</p></div><div class="cx-loc-meta"><span class="cx-pill ' + (loc.danger >= 4 ? 'cx-pill-red' : (loc.danger >= 3 ? 'cx-pill-gold' : 'cx-pill-teal')) + '">Опасность ' + loc.danger + '</span><span class="cx-pill">' + (loc.enemies || []).length + ' групп врагов</span></div></div>' +
      locationMapHtml(loc) +
      '<h4 class="cx-mini-title">Враги локации</h4>' + (enemyRows ? '<ul class="cx-loc-enemies">' + enemyRows + '</ul>' : '<p class="cx-hint">В этой локации пока нет врагов.</p>') + gmAll + '</section>';
  }
  function partyCardHtml(room, isGm, charList, combatHeroIds) {
    var heroes = charList || [];
    var inFightMap = {};
    (room.combat || []).forEach(function (c) { if (c.heroId) inFightMap[c.heroId] = c; });
    var inFight = 0;
    heroes.forEach(function (ch) { if (inFightMap[ch.id]) inFight++; });
    var rows = heroes.length ? heroes.map(function (ch) {
      var c = inFightMap[ch.id];
      var status = c ? '<span class="cx-pill cx-pill-teal">в бою</span>' : '<span class="cx-pill">в резерве</span>';
      var hpTxt = c ? ('HP ' + c.hp + ' / ' + c.maxHp + (c.ac ? ' · КД ' + c.ac : '')) : (ch.maxHp ? ('HP ' + ch.maxHp + (ch.ac ? ' · КД ' + ch.ac : '')) : 'HP —');
      var btn = (isGm && !c) ? '<button type="button" class="cx-mini-btn" data-party-add="' + esc(ch.id) + '">В бой</button>' : '';
      return '<li class="cx-party-hero"><span class="cx-hero-ava" aria-hidden="true">' + esc(String(ch.name || '?').slice(0, 1).toUpperCase()) + '</span><div class="cx-party-meta"><strong>' + esc(ch.name) + '</strong><small>' + esc(ch.cls || 'Герой') + (ch.level ? ' · ' + esc(ch.level) + ' ур.' : '') + ' · ' + (ch.ownerId === (state.me && state.me.id) ? 'мой герой' : esc(ch.ownerName || 'игрок')) + '</small><small>' + hpTxt + '</small></div><span class="cx-party-right">' + status + btn + '</span></li>';
    }).join('') : '';
    var reserve = heroes.length - inFight;
    var allBtn = (isGm && reserve > 0) ? '<div class="cx-loc-actions"><button type="button" class="cx-btn cx-btn-dark cx-btn-sm" id="party-to-battle">Собрать отряд в бой (' + reserve + ')</button></div>' : '';
    return '<section class="cx-paper cx-game-card" id="party-card"><h3>Отряд <span class="cx-pill">' + heroes.length + ' героев</span>' + (heroes.length ? ' <span class="cx-hint" style="font-weight:600">в бою: ' + inFight + ' · запас: ' + reserve + '</span>' : '') + '</h3>' +
      (heroes.length ? '<p class="cx-hint" style="margin:0 0 6px">Отряд собирается автоматически из героев, добавленных в комнату. Мастер может вернуть героя из запаса в бой.</p><ul class="cx-party-list">' + rows + '</ul>' + allBtn
        : '<p class="cx-hint" style="margin:0">Отряд пока пуст. Добавьте своего героя в бой (карточка «Мой герой») или создайте героя вручную — он войдёт в отряд.</p>') + '</section>';
  }
  function actionCatalogData() {
    var c = window.CX_ACTIONS_CATALOG || {};
    var spells = Array.isArray(c.spells) ? c.spells.slice() : [];
    var extra = (window.CX_SUBCLASS_SPELLS && window.CX_SUBCLASS_SPELLS.extraSpells) || [];
    if (extra.length) {
      var have = {};
      spells.forEach(function (sp) { have[String(sp && sp.n || '').toLowerCase()] = 1; });
      extra.forEach(function (sp) {
        var nm = String(sp && sp.n || '').trim(); if (!nm) return;
        var k = nm.toLowerCase(); if (have[k]) return; have[k] = 1;
        spells.push({ n: nm, l: sp.l == null ? '' : +sp.l, s: sp.school || '' });
      });
    }
    return { spells: spells, skills: Array.isArray(c.skills) ? c.skills : [] };
  }
  function subclassGroupsForHero(h) {
    var data = (window.CX_SUBCLASS_SPELLS && window.CX_SUBCLASS_SPELLS.subclasses) || {};
    if (!h) return { key: '', groups: [] };
    var raw = String(h.cls || '');
    var m = /^(.+?),\s*(.+)$/.exec(raw);
    if (m) {
      var k = m[1].trim() + '|' + m[2].trim();
      if (data[k]) return { key: k, groups: data[k] };
      var found = Object.keys(data).filter(function (key) { return key.indexOf(k) === 0; })[0];
      if (found) return { key: found, groups: data[found] };
    }
    if (h.subclass) {
      var k2 = String(h.cls || '') + '|' + String(h.subclass);
      if (data[k2]) return { key: k2, groups: data[k2] };
    }
    return { key: '', groups: [] };
  }
  function catalogResultsHtml(source, query) {
    var R = window.CXRules;
    if (!R) return '<p class="cx-hint" style="margin:0">Правила боя не загрузились — обновите страницу.</p>';
    var q = String(query || '').trim().toLowerCase();
    var terms = q.split(/\s+/).filter(Boolean);
    function match(text) { var h = String(text || '').toLowerCase(); for (var i = 0; i < terms.length; i++) if (h.indexOf(terms[i]) < 0) return false; return true; }
    var rows = [], total = 0, what = '';
    if (source === 'skill') {
      var sk = actionCatalogData().skills; what = 'навыков';
      for (var i = 0; i < sk.length; i++) { var k = sk[i]; if (!match(k.n)) continue; total++; if (rows.length < 40) rows.push({ src: 'skill', name: k.n, rarity: '', meta: 'Навык · мод. ' + (R.ABIL_SHORT[k.a] || 'баз.'), act: 'Бросить' }); }
    } else if (source === 'spell') {
      var sp = actionCatalogData().spells; what = 'заклинаний';
      for (var j = 0; j < sp.length; j++) { var s = sp[j]; if (!match(s.n)) continue; total++; if (rows.length < 40) rows.push({ src: 'spell', name: s.n, rarity: '', meta: 'Заклинание' + (s.l != null && s.l !== '' ? ' · ' + s.l + ' ур.' : '') + (s.s ? ' · ' + s.s : ''), act: 'Сотворить' }); }
    } else {
      var eq = equipmentCatalog(); what = 'предметов с активным действием';
      for (var m = 0; m < eq.length; m++) {
        var e = eq[m]; if (!e || !e.n || !match(e.n)) continue;
        var p = R.itemProfile({ name: e.n, rarity: e.r, cat: e.c });
        if (!p.active) continue;
        total++;
        if (rows.length < 40) rows.push({ src: 'catalog_item', name: e.n, rarity: e.r || 'обычный', meta: p.summary, act: p.active === 'attack' ? 'Атаковать' : (p.active === 'heal' ? 'Использовать' : 'Сотворить') });
      }
    }
    if (!total) return '<p class="cx-hint" style="margin:0">Ничего не найдено — измените запрос или раздел каталога.</p>';
    var head = '<p class="cx-hint" style="margin:0 0 4px">Найдено ' + what + ': ' + total.toLocaleString('ru-RU') + (total > 40 ? ' (показаны первые 40 — уточните запрос)' : '') + '</p>';
    return head + rows.map(function (r) {
      return '<button type="button" class="cx-pick-row" data-cat-pick="1" data-cat-source="' + r.src + '" data-cname="' + esc(r.name) + '" data-crarity="' + esc(r.rarity) + '"><span class="cx-pick-main"><strong>' + esc(r.name) + '</strong><small>' + esc(r.meta) + '</small></span><span class="cx-pick-act">' + r.act + '</span></button>';
    }).join('');
  }

  // ---------- Комната ----------
  function renderRoom() {
    var room = state.room; if (!room) return;
    lobby.hidden = true; roomView.hidden = false;
    var meId = state.me && state.me.id;
    var myMember = room.members.filter(function (m) { return m.id === meId; })[0];
    var isGm = !!(myMember && myMember.role === 'gm');
    var isP2P = !!(state.p2p && state.p2pRole);
    var isP2PHost = isP2P && state.p2pRole === 'host';
    var isRelay = !!(state.relay && state.relayRole);
    var isRelayHost = isRelay && state.relayRole === 'host';
    var maxMem = room.maxMembers || 8;
    var roomFull = room.members.length >= maxMem;
    var turnItem = room.combat.filter(function (c) { return c.id === room.turn; })[0];
    var combatHtml = room.combat.length ? room.combat.map(function (c) {
      if (isGm && state.editingCombatId === c.id) return combatEditFormHtml(c, room);
      var pct = Math.round(c.hp / c.maxHp * 100);
      var cActs = isGm ? '<span class="cx-mini-actions">' +
          '<button type="button" class="cx-mini-btn" data-cact="dmg" data-cid="' + esc(c.id) + '">− урон</button>' +
          '<button type="button" class="cx-mini-btn" data-cact="heal" data-cid="' + esc(c.id) + '">+ лечение</button>' +
          '<button type="button" class="cx-mini-btn" data-cact="init" data-cid="' + esc(c.id) + '">d20 иниц.</button>' +
          '<button type="button" class="cx-mini-btn" data-cact="edit" data-cid="' + esc(c.id) + '" title="Изменить характеристики">✎</button>' +
          '<button type="button" class="cx-mini-btn danger" data-cact="remove" data-cid="' + esc(c.id) + '">×</button>' +
        '</span>' : '';
      var cHero = (c.heroId && room.characters && room.characters[c.heroId]) ? room.characters[c.heroId] : null;
      var cNameHtml = cHero ? '<button type="button" class="cx-hero-link" data-open-inv="' + esc(c.heroId) + '" title="Открыть инвентарь героя">' + esc(c.name) + '</button>' : esc(c.name);
      return '<li class="cx-combat-item' + (room.turn === c.id ? ' is-turn' : '') + '">' +
        '<div class="cx-combat-head"><strong>' + cNameHtml + (cHero ? ' <span class="cx-pill cx-pill-teal">герой</span>' : '') + (room.turn === c.id ? ' <span class="cx-pill cx-pill-gold">ход</span>' : '') + '</strong><span class="cx-combat-init">иниц. ' + (c.init == null ? '—' : esc(c.init)) + '</span></div>' +
        '<div class="cx-hpbar"><i class="' + (pct <= 35 ? 'low' : '') + '" style="width:' + Math.max(0, pct) + '%"></i></div>' +
        '<div class="cx-combat-sub"><span>HP ' + c.hp + ' / ' + c.maxHp + (c.ac ? ' · КД ' + esc(c.ac) : '') + (c.initMod ? ' · иниц. ' + sgn(c.initMod) : '') + '</span>' + cActs + '</div></li>';
    }).join('') : '<li class="cx-empty" style="padding:14px 6px">Бой ещё не начат. ' + (isGm ? 'Добавьте героев и монстров ниже.' : 'Мастер скоро добавит героев и монстров.') + '</li>';

    var logHtml = room.log.length ? room.log.slice().reverse().map(function (l) {
      return '<div class="cx-log-line ' + esc(l.kind || '') + '"><small>' + timeStr(l.t) + (l.kind === 'chat' && l.by ? ' · ' + esc(l.by) : '') + '</small>' + esc(l.text) + '</div>';
    }).join('') : '<div class="cx-empty" style="padding:14px 6px">Журнал пуст. Бросьте кубик или напишите в чат.</div>';

    var membersHtml = room.members.map(function (m) {
      return '<li><span class="cx-dot' + (m.online ? ' on' : '') + '" title="' + (m.online ? 'онлайн' : 'офлайн') + '"></span><span class="name">' + esc(m.name) + '</span>' + (m.role === 'gm' ? '<span class="cx-pill cx-pill-gold">мастер</span>' : '') + (isGm && m.role !== 'gm' ? '<button type="button" class="cx-mini-btn danger" data-kick="' + esc(m.id) + '" title="Исключить">×</button>' : '') + '</li>';
    }).join('');

    var combatHeroIds = {};
    (room.combat || []).forEach(function (c) { if (c.heroId) combatHeroIds[c.heroId] = true; });
    var availableHeroes = state.heroes.filter(function (h) { return !combatHeroIds[h.id]; });
    var heroOpts = state.heroes.length ? state.heroes.map(function (h) { var inFight = !!combatHeroIds[h.id]; return '<option value="' + esc(h.id) + '"' + (inFight ? ' disabled' : '') + '>' + esc(h.name) + ' · ' + esc(h.cls) + (h.subclass ? ' (' + esc(h.subclass) + ')' : '') + ' · ' + h.level + ' ур. (HP ' + h.hp + ', AC ' + h.ac + ')' + (inFight ? ' — уже в бою' : '') + '</option>'; }).join('') : '<option value="">Нет сохранённых героев</option>';
    var chars = (room.characters && typeof room.characters === 'object') ? room.characters : {};
    var charList = Object.keys(chars).map(function (k) { return chars[k]; }).filter(function (c) { return c && c.id; });
    var charCardHtml = function (ch, editable) {
      var list = (room.inventories && Array.isArray(room.inventories[ch.id])) ? room.inventories[ch.id] : [];
      return '<div class="cx-hero-inv' + (editable ? ' is-gm' : '') + '"><div class="cx-gm-inv-head"><strong>' + esc(ch.name) + '</strong>' +
        (ch.cls ? ' <span class="cx-hint">' + esc(ch.cls) + (ch.level ? ' · ' + esc(ch.level) + ' ур.' : '') + '</span>' : '') +
        (ch.ownerId === meId ? ' <span class="cx-pill">мой герой</span>' : (ch.ownerName ? ' <span class="cx-pill">' + esc(ch.ownerName) + '</span>' : '')) +
        ' <span class="cx-pill">' + list.length + ' / ' + INV_SLOTS + '</span></div>' + invGridHtml(list, ch.id, editable) + '</div>';
    };
    var myChars = charList.filter(function (ch) { return ch.ownerId === meId; });
    var myInvHtml = myChars.length ? myChars.map(function (ch) { return charCardHtml(ch, false); }).join('') : '<p class="cx-hint" style="margin:0">' + (isGm ? 'Добавьте своего героя в бой — он получит стартовый набор из 12 предметов и инвентарь на 36 клеток (9×4).' : 'Добавьте своего героя в бой (карточка «Мой герой» слева) — он получит стартовый набор из 12 предметов и инвентарь на 36 клеток (9×4).') + '</p>';
    var allInvHtml = charList.length ? charList.map(function (ch) { return charCardHtml(ch, false); }).join('') : '<p class="cx-hint" style="margin:0">В комнате пока нет героев с инвентарём. Как только герой появится в бою, у него будет стартовый набор из 12 предметов и 36 клеток.</p>';
    var canManualHero = !!(state.localMode || state.p2p || state.relay);
    var hd = state.heroDraft || (state.heroDraft = { name: '', cls: '', level: '1', hp: '10', ac: '', skills: '', spells: '' });
    var manualHeroHtml = canManualHero ? '<div class="cx-manual-hero"><hr style="border:0;border-top:1px dashed var(--line);margin:10px 0">' +
      '<p class="cx-mini-title" style="margin:0 0 6px">Или свой герой вручную</p>' +
      '<form class="cx-hero-form" id="manual-hero-form" novalidate>' +
        '<label class="cx-field"><span>Имя</span><input type="text" name="name" maxlength="40" placeholder="Имя героя" value="' + esc(hd.name || '') + '" autocomplete="off"></label>' +
        '<label class="cx-field"><span>Класс</span><input type="text" name="cls" maxlength="40" placeholder="Воин" value="' + esc(hd.cls || '') + '" autocomplete="off"></label>' +
        '<label class="cx-field"><span>Ур.</span><input type="number" name="level" min="1" max="20" value="' + esc(hd.level || '1') + '"></label>' +
        '<label class="cx-field"><span>HP</span><input type="number" name="hp" min="1" max="999" value="' + esc(hd.hp || '10') + '"></label>' +
        '<label class="cx-field"><span>КД</span><input type="number" name="ac" min="1" max="40" placeholder="—" value="' + esc(hd.ac || '') + '"></label>' +
        '<label class="cx-field cx-field-wide"><span>Навыки (через запятую)</span><input type="text" name="skills" maxlength="600" placeholder="Атлетика, Восприятие" value="' + esc(hd.skills || '') + '" autocomplete="off"></label>' +
        '<label class="cx-field cx-field-wide"><span>Заклинания (через запятую)</span><input type="text" name="spells" maxlength="600" placeholder="Огненный снаряд, Лечение ран" value="' + esc(hd.spells || '') + '" autocomplete="off"></label>' +
        '<button type="submit" class="cx-btn cx-btn-dark cx-btn-sm">Добавить героя в бой</button>' +
      '</form><p class="cx-hint" style="margin:6px 0 0">Свой герой получает стартовый набор и инвентарь на 36 клеток; его инвентарь видят все.</p></div>'
      : '<p class="cx-hint" style="margin:8px 0 0">Нет сохранённых героев? <a href="characters.html">Создайте героя</a> — он появится в списке.</p>';
    var heroListHtml = charList.length ? ('<div class="cx-hero-list">' + charList.map(function (ch) {
      var list = (room.inventories && Array.isArray(room.inventories[ch.id])) ? room.inventories[ch.id] : [];
      var inFight = (room.combat || []).some(function (c) { return c.heroId === ch.id; });
      return '<button type="button" class="cx-hero-row" data-open-inv="' + esc(ch.id) + '">' +
        '<span class="cx-hero-ava" aria-hidden="true">' + esc(String(ch.name || '?').slice(0, 1).toUpperCase()) + '</span>' +
        '<span class="cx-hero-meta"><strong>' + esc(ch.name) + '</strong><small>' + esc(ch.cls || 'Герой') + (ch.level ? ' · ' + esc(ch.level) + ' ур.' : '') + ' · ' + (ch.ownerId === meId ? 'мой герой' : esc(ch.ownerName || 'игрок')) + '</small></span>' +
        '<span class="cx-hero-right">' + (inFight ? '<span class="cx-pill cx-pill-teal">в бою</span>' : '') + '<span class="cx-pill">' + list.length + ' / ' + INV_SLOTS + '</span><span class="cx-hero-open">Открыть →</span></span></button>';
    }).join('') + '</div>') : '<p class="cx-hint" style="margin:0">Героев пока нет. Добавьте своего героя в бой — затем нажмите на него в этом списке, чтобы открыть инвентарь.</p>';
    var locCardHtml = locationCardHtml(room, isGm);
    var partyHtml = partyCardHtml(room, isGm, charList, combatHeroIds);
    var invModalHeroId = state.invModalHeroId && charList.some(function (c) { return c.id === state.invModalHeroId; }) ? state.invModalHeroId : null;
    if (state.invModalHeroId && !invModalHeroId) state.invModalHeroId = null;
    var invModalHtml = '';
    if (invModalHeroId) {
      var mch = charList.filter(function (c) { return c.id === invModalHeroId; })[0];
      var mlist = (room.inventories && Array.isArray(room.inventories[invModalHeroId])) ? room.inventories[invModalHeroId] : [];
      var mOwn = mch.ownerId === meId;
      var mOwner = mOwn ? 'мой герой' : (mch.ownerName || 'игрок');
      var mp = (window.CXRules && mch) ? window.CXRules.heroPassives(room, mch.id) : null;
      var mpHtml = mp ? '<div class="cx-passive-chips"><span class="cx-pill">Блок урона: ' + (mp.block || 0) + '</span><span class="cx-pill">Атака (аксессуары): ' + (mp.atk ? '+' : '') + (mp.atk || 0) + '</span><span class="cx-pill">Урон (аксессуары): ' + (mp.dmg ? '+' : '') + (mp.dmg || 0) + '</span></div>' : '';
      var mBody = mpHtml;
      if (isGm) mBody += '<p class="cx-hint" style="margin:0 0 8px">Перетаскивайте предметы между клетками (9×4), ✎ — переименовать, × — убрать. Когда заняты все 36 клеток, добыча и выдача не помещаются.</p>';
      else if (mOwn) mBody += '<p class="cx-hint" style="margin:0 0 8px">Ваш герой. Инвентарь на 36 клеток; предметы выдаёт мастер.</p>';
      else mBody += '<p class="cx-hint" style="margin:0 0 8px">Инвентарь другого героя — только просмотр.</p>';
      mBody += invGridHtml(mlist, mch.id, isGm);
      if (isGm) {
        var ig = state.invGive || (state.invGive = { heroId: '', query: '', name: '', rarity: 'обычный', desc: '' });
        ig.heroId = mch.id;
        var igHeroOpts = '<option value="' + esc(mch.id) + '" selected>' + esc(mch.name) + (mch.ownerName ? ' · ' + esc(mch.ownerName) : '') + '</option>';
        var igRarOpts = INV_RARITY_LIST.map(function (r) { return '<option value="' + r + '"' + ((ig.rarity || 'обычный') === r ? ' selected' : '') + '>' + r + '</option>'; }).join('');
        mBody += '<hr style="border:0;border-top:1px solid var(--line-2);margin:14px 0">' +
          '<h4 class="cx-mini-title">Выдать предмет: ' + esc(mch.name) + '</h4>' +
          '<label class="cx-field"><span>Поиск по каталогу снаряжения (' + equipmentCatalog().length.toLocaleString('ru-RU') + ' предметов)</span><input type="search" class="cx-input" id="inv-give-search" placeholder="Например: меч, зелье лечения, плащ…" autocomplete="off" value="' + esc(ig.query || '') + '"></label>' +
          '<div class="cx-pick-list cx-monster-results cx-inv-search" id="inv-give-results">' + invSearchResultsHtml(ig.query) + '</div>' +
          '<form class="cx-inv-give-form" id="inv-give-form" novalidate>' +
            '<label class="cx-field" style="display:none"><span>Персонаж</span><select name="hero" id="inv-give-hero">' + igHeroOpts + '</select></label>' +
            '<label class="cx-field"><span>Название</span><input type="text" name="name" id="inv-give-name" maxlength="60" value="' + esc(ig.name || '') + '" placeholder="Например, Клинок луны" autocomplete="off"></label>' +
            '<label class="cx-field"><span>Редкость</span><select name="rarity" id="inv-give-rarity">' + igRarOpts + '</select></label>' +
            '<label class="cx-field"><span>Описание</span><input type="text" name="desc" id="inv-give-desc" maxlength="200" value="' + esc(ig.desc || '') + '" placeholder="Необязательно" autocomplete="off"></label>' +
            '<button type="submit" class="cx-btn cx-btn-primary cx-btn-sm" id="inv-give-btn">Выдать</button>' +
          '</form>' +
          '<p class="cx-hint" style="margin:6px 0 0">Поиск идёт по полному каталогу (2097 предметов); выберите вариант — название, редкость и описание подставятся в форму.</p>';
      }
      invModalHtml = '<div class="cx-inv-modal-backdrop" id="inv-modal">' +
        '<div class="cx-inv-modal" role="dialog" aria-modal="true" aria-labelledby="inv-modal-title">' +
          '<div class="cx-inv-modal-head"><div><h3 id="inv-modal-title">Инвентарь: ' + esc(mch.name) + '</h3><p class="cx-hint">' + esc(mch.cls || 'Герой') + (mch.level ? ' · ' + esc(mch.level) + ' ур.' : '') + ' · ' + esc(mOwner) + ' · ' + mlist.length + ' / ' + INV_SLOTS + ' клеток</p></div>' +
          '<button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" data-inv-close-btn="1" aria-label="Закрыть инвентарь">Закрыть ×</button></div>' +
          '<div class="cx-inv-modal-body">' + mBody + '</div>' +
        '</div></div>';
    }
    var gmInvCard = '';
    var draft = state.combatDraft || (state.combatDraft = { name: '', hp: '10', ac: '', initMod: '0', init: '' });
    var gmMonHtml = '';
    if (isGm) {
      var cmons = Array.isArray(room.customMonsters) ? room.customMonsters : [];
      var edMon = cmons.filter(function (x) { return x.id === state.monsterEditId; })[0] || null;
      var dm = edMon || { name: '', hp: 10, ac: '', initMod: 0 };
      gmMonHtml = '<div class="cx-custom-mons" id="custom-monsters">' +
        '<h4 class="cx-mini-title">Свои монстры <span class="cx-hint">(создаёт и меняет мастер; видны всем в списке выбора)</span></h4>' +
        (cmons.length ? '<ul class="cx-custom-monster-list">' + cmons.map(function (m) {
          return '<li class="cx-custom-monster"><div><strong>' + esc(m.name) + '</strong> <span class="cx-hint">HP ' + (m.hp || 10) + (m.ac ? ' · КД ' + m.ac : '') + ' · иниц. ' + sgn(m.initMod || 0) + '</span></div><span class="cx-mini-actions">' +
            '<button type="button" class="cx-mini-btn" data-monster-to-combat="' + esc(m.id) + '">В бой</button>' +
            '<button type="button" class="cx-mini-btn" data-monster-edit="' + esc(m.id) + '" title="Изменить характеристики">✎</button>' +
            '<button type="button" class="cx-mini-btn danger" data-monster-del="' + esc(m.id) + '" title="Удалить монстра">×</button></span></li>';
        }).join('') + '</ul>' : '<p class="cx-hint" style="margin:0 0 6px">Своих монстров пока нет — создайте ниже, и они появятся в списке выбора у всех участников.</p>') +
        '<form class="cx-add-row" id="monster-form" novalidate>' +
          '<label class="cx-field"><span>Имя монстра</span><input type="text" name="name" maxlength="40" value="' + esc(dm.name || '') + '" placeholder="Например, Вождь орков" autocomplete="off"></label>' +
          '<label class="cx-field"><span>HP</span><input type="number" name="hp" min="1" max="999" value="' + (dm.hp || 10) + '"></label>' +
          '<label class="cx-field"><span>КД</span><input type="number" name="ac" min="1" max="40" placeholder="—" value="' + (dm.ac != null ? esc(dm.ac) : '') + '"></label>' +
          '<label class="cx-field"><span>Иниц. мод.</span><input type="number" name="initMod" min="-10" max="20" value="' + (dm.initMod || 0) + '"></label>' +
          '<button type="submit" class="cx-btn cx-btn-dark cx-btn-sm">' + (edMon ? 'Сохранить изменения' : 'Создать монстра') + '</button>' +
          (edMon ? '<button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" id="monster-edit-cancel">Отмена</button>' : '') +
        '</form></div>';
    }

    var attackerSelect = '';
    if (isGm) {
      var heroFighters = room.combat.filter(function (c) { return c.heroId; });
      if (state.combatAttacker && !heroFighters.some(function (c) { return c.id === state.combatAttacker; })) state.combatAttacker = '';
      attackerSelect = '<label class="cx-field" style="margin:8px 0 0"><span>Кто наносит урон (получит добычу с убитого монстра)</span><select id="combat-attacker"><option value="">— по текущему ходу —</option>' + heroFighters.map(function (c) { return '<option value="' + esc(c.id) + '"' + (state.combatAttacker === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></label>';
    }
    var combatTools = isGm ? (attackerSelect +
      '<div class="cx-monster-pick">' +
        '<label class="cx-field"><span>Монстр из каталога или своих</span><input type="search" class="cx-input" id="monster-search" placeholder="Поиск по каталогу: гоблин, дракон, скелет…" autocomplete="off" value="' + esc(state.monsterQuery || '') + '"></label>' +
        '<div class="cx-pick-list cx-monster-results" id="monster-results">' + monsterResultsHtml(room) + '</div>' +
        '<p class="cx-hint" style="margin:4px 0 0">Нажмите «Выбрать» — имя, HP, КД и модификатор инициативы подставятся в форму ниже; их можно поправить перед добавлением в бой.</p>' +
      '</div>' +
      '<form class="cx-add-row" id="combat-add-form" novalidate><label class="cx-field"><span>Имя</span><input type="text" name="name" maxlength="40" placeholder="Гоблин-лучник" autocomplete="off" value="' + esc(draft.name || '') + '"></label><label class="cx-field"><span>HP</span><input type="number" name="hp" min="1" max="999" value="' + esc(draft.hp || '10') + '"></label><label class="cx-field"><span>КД</span><input type="number" name="ac" min="1" max="40" placeholder="—" value="' + esc(draft.ac || '') + '"></label><label class="cx-field"><span>Иниц. мод.</span><input type="number" name="initMod" min="-10" max="20" value="' + esc(draft.initMod || '0') + '"></label><label class="cx-field"><span>Иниц.</span><input type="number" name="init" min="-10" max="50" placeholder="—" value="' + esc(draft.init || '') + '"></label><button type="submit" class="cx-btn cx-btn-primary cx-btn-sm">Добавить в бой</button></form>' +
      gmMonHtml +
      '<div class="cx-form-foot"><button type="button" class="cx-btn cx-btn-dark cx-btn-sm" id="next-turn" ' + (room.combat.length ? '' : 'disabled') + '>Следующий ход →</button><button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" id="reset-combat" ' + (room.combat.length ? '' : 'disabled') + '>Сбросить бой</button></div>') :
      '<p class="cx-hint" style="margin:8px 0 0">Монстров, урон, лечение, инициативу и ходы меняет только мастер. Вы можете добавить в бой своего героя (карточка «Мой герой» слева).</p>';
    var actionCardHtml = '';
    var R0 = window.CXRules;
    if (!R0) {
      actionCardHtml = '<section class="cx-paper cx-game-card" id="hero-actions-card"><h3>Действия героя</h3><p class="cx-hint" style="margin:0">Правила боя не загрузились — обновите страницу (файл assets/codex/rules.js).</p></section>';
    } else {
      var actionHeroes = (room.combat || []).filter(function (c) {
        if (!c.heroId || c.hp <= 0) return false;
        var ch = chars[c.heroId]; if (!ch) return false;
        return isGm || ch.ownerId === meId;
      });
      var aliveMonsters = (room.combat || []).filter(function (c) { return !c.heroId && c.hp > 0; });
      if (!actionHeroes.length) {
        actionCardHtml = '<section class="cx-paper cx-game-card" id="hero-actions-card"><h3>Действия героя</h3><p class="cx-hint" style="margin:0">' + (isGm ? 'В бою нет героев с HP больше 0.' : 'Добавьте своего героя в бой (карточка «Мой герой» слева) — здесь появятся его предметы, навыки и заклинания, броски атаки по выбранному монстру и пассивные бонусы.') + '</p></section>';
      } else {
        var actHero = actionHeroes.filter(function (c) { return c.id === state.actionHeroId; })[0];
        if (!actHero) { actHero = actionHeroes[0]; state.actionHeroId = actHero.id; }
        var actMonster = aliveMonsters.filter(function (c) { return c.id === state.actionTargetId; })[0];
        if (!actMonster) { actMonster = aliveMonsters[0] || null; state.actionTargetId = actMonster ? actMonster.id : null; }
        var aHero = chars[actHero.heroId];
        var aInv = (room.inventories && Array.isArray(room.inventories[actHero.heroId])) ? room.inventories[actHero.heroId].slice().sort(function (a, b) { return (a.slot || 0) - (b.slot || 0); }) : [];
        var aSkills = Array.isArray(aHero.skills) ? aHero.skills : R0.splitList(aHero.skills || '');
        var aSpells = Array.isArray(aHero.spells) ? aHero.spells : R0.splitList(aHero.spells || '');
        var heroSubInfo = subclassGroupsForHero(aHero);
        var heroSpellSet = {}; aSpells.forEach(function (n) { heroSpellSet[String(n || '').toLowerCase()] = 1; });
        var subMissing = [];
        (heroSubInfo.groups || []).forEach(function (g) {
          (g.s || []).forEach(function (sp) {
            var nm = String(sp && sp.n || '').trim(); if (!nm) return;
            var k = nm.toLowerCase(); if (heroSpellSet[k]) return;
            heroSpellSet[k] = 1;
            subMissing.push({ n: nm, meta: (g.t ? g.t + ' · ' : '') + (sp.l === 0 ? 'заговор' : (sp.l != null ? sp.l + ' ур.' : 'классовое')) });
          });
        });
        var aPass = R0.heroPassives(room, actHero.heroId);
        var ac = state.actionCatalog || (state.actionCatalog = { source: 'spell', query: '' });
        var noTarget = !actMonster;
        var actHeroOpts = actionHeroes.map(function (c) { var ch = chars[c.heroId]; return '<option value="' + esc(c.id) + '"' + (c.id === actHero.id ? ' selected' : '') + '>' + esc(ch.name || c.name) + ' · HP ' + c.hp + '/' + c.maxHp + (ch.ownerId === meId ? ' · мой герой' : (ch.ownerName ? ' · ' + esc(ch.ownerName) : '')) + '</option>'; }).join('');
        var actTargetOpts = aliveMonsters.length ? aliveMonsters.map(function (c) { return '<option value="' + esc(c.id) + '"' + (actMonster && c.id === actMonster.id ? ' selected' : '') + '>' + esc(c.name) + ' · HP ' + c.hp + '/' + c.maxHp + (c.ac ? ' · КД ' + esc(c.ac) : '') + '</option>'; }).join('') : '<option value="">Нет живых монстров</option>';
        var itemRows = aInv.length ? aInv.map(function (it) {
          var p = R0.itemProfile(it);
          var btnLabel = p.active === 'attack' ? 'Атаковать' : (p.active === 'heal' ? 'Использовать' : (p.active === 'spell' ? 'Сотворить' : ''));
          var disabled = (p.active === 'attack' || p.active === 'spell') && noTarget;
          return '<li class="cx-action-row"><div class="cx-action-info"><strong>' + esc(it.name) + '</strong> <small>' + esc(p.summary) + '</small></div>' + (p.active ? '<button type="button" class="cx-btn cx-btn-primary cx-btn-sm cx-action-btn" data-hero-action="item" data-hitem="' + esc(it.id) + '"' + (disabled ? ' disabled' : '') + '>' + btnLabel + '</button>' : '<span class="cx-pill">пассивно</span>') + '</li>';
        }).join('') : '<li class="cx-empty" style="padding:10px">Инвентарь пуст.</li>';
        var skillRows = aSkills.length ? aSkills.map(function (sk) {
          var sp = R0.skillProfile(aHero, sk);
          return '<li class="cx-action-row"><div class="cx-action-info"><strong>' + esc(sk) + '</strong> <small>' + esc(sp.summary) + '</small></div><button type="button" class="cx-btn cx-btn-primary cx-btn-sm cx-action-btn" data-hero-action="skill" data-hname="' + esc(sk) + '"' + ((sp.heal || !noTarget) ? '' : ' disabled') + '>' + (sp.heal ? 'Лечить' : 'Бросить') + '</button></li>';
        }).join('') : '<li class="cx-empty" style="padding:10px">Навыки не указаны (их можно задать в конструкторе героя или в форме «свой герой вручную»).</li>';
        var spellRows = aSpells.length ? aSpells.map(function (spn) {
          var spf = R0.spellProfile(aHero, spn);
          return '<li class="cx-action-row"><div class="cx-action-info"><strong>' + esc(spn) + '</strong> <small>' + esc(spf.summary) + '</small></div><button type="button" class="cx-btn cx-btn-primary cx-btn-sm cx-action-btn" data-hero-action="spell" data-hname="' + esc(spn) + '"' + ((spf.heal || !noTarget) ? '' : ' disabled') + '>' + (spf.heal ? 'Лечить' : 'Сотворить') + '</button></li>';
        }).join('') : '<li class="cx-empty" style="padding:10px">Заклинания не указаны (их можно задать в конструкторе героя или в форме «свой герой вручную»).</li>';
        var subSpellRows = subMissing.length ? subMissing.map(function (sp) {
          var spf = R0.spellProfile(aHero, sp.n);
          var sDisabled = !spf.heal && noTarget;
          return '<li class="cx-action-row"><div class="cx-action-info"><strong>' + esc(sp.n) + '</strong> <small>' + esc(sp.meta + ' · ' + spf.summary) + '</small></div><button type="button" class="cx-btn cx-btn-primary cx-btn-sm cx-action-btn" data-subclass-cast="' + esc(sp.n) + '"' + (sDisabled ? ' disabled' : '') + '>' + (spf.heal ? 'Лечить' : 'Сотворить') + '</button></li>';
        }).join('') : '';
        var subSpellsHtml = subMissing.length ? '<div class="cx-action-group" id="subclass-spells-action"><h4 class="cx-mini-title">Заклинания подкласса <span class="cx-hint" style="font-weight:600">(' + subMissing.length + ' — доступны через каталог, даже если не добавлены в список героя)</span></h4><details class="cx-details"' + (subMissing.length <= 12 ? ' open' : '') + '><summary>Показать заклинания подкласса</summary><ul class="cx-action-list">' + subSpellRows + '</ul></details></div>' : '';
        actionCardHtml = '<section class="cx-paper cx-game-card" id="hero-actions-card"><h3>Действия героя <span class="cx-pill">d20 · урон</span></h3>' +
          '<div class="cx-action-selects"><label class="cx-field"><span>Герой</span><select id="action-hero">' + actHeroOpts + '</select></label><label class="cx-field"><span>Враг (монстр)</span><select id="action-target"' + (noTarget ? ' disabled' : '') + '>' + actTargetOpts + '</select></label></div>' +
          '<div class="cx-passive-chips"><span class="cx-pill">Блок урона: ' + (aPass.block || 0) + '</span><span class="cx-pill">Атака (аксессуары): ' + (aPass.atk ? '+' : '') + (aPass.atk || 0) + '</span><span class="cx-pill">Урон (аксессуары): ' + (aPass.dmg ? '+' : '') + (aPass.dmg || 0) + '</span><span class="cx-pill">HP ' + actHero.hp + ' / ' + actHero.maxHp + '</span></div>' +
          (noTarget ? '<p class="cx-hint" style="margin:6px 0 0">Нет живых монстров: атаки недоступны, но лечение и пассивные бонусы работают. Попросите мастера добавить врага в бой.</p>' : '') +
          '<div class="cx-action-group"><h4 class="cx-mini-title">Предметы <span class="cx-hint" style="font-weight:600">(пассивные бонусы и активные действия)</span></h4><ul class="cx-action-list">' + itemRows + '</ul></div>' +
          '<div class="cx-action-group"><h4 class="cx-mini-title">Навыки</h4><ul class="cx-action-list">' + skillRows + '</ul></div>' +
          '<div class="cx-action-group"><h4 class="cx-mini-title">Заклинания</h4><ul class="cx-action-list">' + spellRows + '</ul></div>' +
          subSpellsHtml +
          '<div class="cx-action-group" id="action-catalog"><h4 class="cx-mini-title">Полный каталог <span class="cx-hint" style="font-weight:600">(все заклинания, навыки и оружие с сайтов)</span></h4>' +
            '<div class="cx-action-selects"><label class="cx-field"><span>Раздел</span><select id="catalog-source"><option value="spell"' + (ac.source === 'spell' ? ' selected' : '') + '>Заклинания (' + actionCatalogData().spells.length.toLocaleString('ru-RU') + ')</option><option value="skill"' + (ac.source === 'skill' ? ' selected' : '') + '>Навыки (' + actionCatalogData().skills.length + ')</option><option value="item"' + (ac.source === 'item' ? ' selected' : '') + '>Оружие и активные предметы</option></select></label>' +
            '<label class="cx-field"><span>Поиск по каталогу</span><input type="search" id="catalog-search" placeholder="Например: огненный шар, меч, атлетика…" value="' + esc(ac.query || '') + '"></label></div>' +
            '<div class="cx-pick-list cx-inv-search" id="catalog-results" style="max-height:240px;overflow-y:auto">' + catalogResultsHtml(ac.source, ac.query) + '</div>' +
            '<p class="cx-hint" style="margin:4px 0 0">Любое заклинание, навык или оружие можно применить выбранным героем; для атакующих действий сначала выберите живого монстра выше.</p></div>' +
          '<p class="cx-hint" style="margin:8px 0 0">Выберите врага и нажмите кнопку: движок бросит d20 + бонусы против КД, при попадании бросит урон и уменьшит HP монстра; результат появится в журнале.</p></section>';
      }
    }
    var wsPillClass = isRelay ? ((state.relayStatus === 'online') ? 'cx-pill-teal' : 'cx-pill-gold') : ((isP2P || state.wsOpen) ? 'cx-pill-teal' : 'cx-pill-red');
    var wsPillTitle = isRelay
      ? (isRelayHost ? 'Онлайн-релей: вы мастер комнаты; её видят все посетители сайта в «Открытых комнатах», пока эта страница открыта.' : 'Онлайн-стол через интернет: связь через публичные релеи (работает при любом NAT).')
      : (isP2P ? (isP2PHost ? 'P2P-стол: вы мастер, соединение прямое; пока страница открыта, игроки на связи. Друг подключается по ссылке-приглашению из лобби.' : 'P2P-стол: прямое соединение с мастером.') : (state.localMode ? 'Локальный режим: комната синхронизируется между вкладками и окнами этого браузера' : 'Соединение с сервером игрового стола'));
    var wsPillText = isRelay
      ? (state.relayStatus === 'online' ? (isRelayHost ? 'онлайн-релей · вы мастер' : 'онлайн-релей · на связи') : (state.relayStatus === 'offline' ? 'релей: переподключение…' : 'подключение к релею…'))
      : (isP2P ? (isP2PHost ? 'P2P · вы мастер' : 'P2P · на связи') : (state.localMode ? 'локальный стол' : (state.wsOpen ? 'на связи' : 'переподключение…')));
    roomView.innerHTML =
      '<div class="cx-paper cx-room-title">' +
        '<div><h1>' + esc(room.name) + '</h1><p>' + esc(room.system || 'D&D 5e') + ' · мастер ' + esc(room.gmName) + ' · код приглашения <span class="cx-invite-code" id="invite-code">' + esc(room.inviteCode) + '</span> <button type="button" class="cx-mini-btn" id="copy-invite">копировать</button>' + (isRelay ? ' · <strong>онлайн-стол (виден всем в «Открытых комнатах»)</strong>' : '') + '</p></div>' +
        '<div class="cx-game-topbar"><span class="cx-pill ' + wsPillClass + '" id="ws-status" title="' + wsPillTitle + '">' + wsPillText + '</span>' + (isP2PHost ? (roomFull ? '<button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" id="p2p-room-invite" disabled>Комната заполнена (' + room.members.length + '/' + maxMem + ')</button>' : '<button type="button" class="cx-btn cx-btn-primary cx-btn-sm" id="p2p-room-invite">' + (state.p2pPanelOpen ? 'Скрыть приглашение' : 'Пригласить игрока (P2P)') + '</button>') : '') + '<button type="button" class="cx-btn cx-btn-ghost cx-btn-sm" id="leave-room">Выйти из комнаты</button></div>' +
      '</div>' +
      '<nav class="cx-room-menu" id="room-menu" aria-label="Меню игрового стола">' +
        '<span class="cx-room-menu-label">Меню стола</span>' +
        '<div class="cx-room-menu-scroll">' +
          [['battle-card', 'Бой'], ['party-card', 'Отряд'], ['location-card', 'Локация'], ['heroes-card', 'Герои'], ['hero-actions-card', 'Действия'], ['dice-card', 'Кубики'], ['journal-card', 'Журнал'], ['notes-card', 'Заметки'], ['rules-card', 'Правила']].map(function (it, idx) {
            return '<button type="button" class="cx-room-menu-btn' + (idx === 0 ? ' is-active' : '') + '" data-room-jump="' + it[0] + '"' + (idx === 0 ? ' aria-current="true"' : '') + '>' + it[1] + '</button>';
          }).join('') +
        '</div>' +
      '</nav>' +
      (isP2PHost && state.p2pPanelOpen && !roomFull ? p2pRoomPanelHtml() : '') +
      '<div class="cx-game-wrap" style="margin-top:14px">' +
        '<div class="cx-game-col">' +
          '<section class="cx-paper cx-game-card"><h3>Участники <span class="cx-pill">' + room.members.length + ' / ' + maxMem + '</span>' + (roomFull ? ' <span class="cx-pill cx-pill-red">заполнена</span>' : '') + '</h3><ul class="cx-member-list">' + membersHtml + '</ul>' + (isGm ? '<p class="cx-hint" style="margin:8px 0 0">' + (roomFull ? 'Комната заполнена: ' + maxMem + ' человек — это максимум (мастер и ' + (maxMem - 1) + ' игроков).' : 'В комнате может быть до ' + maxMem + ' человек: мастер и ' + (maxMem - 1) + ' игроков.') + '</p>' : '') + '</section>' +
          '<section class="cx-paper cx-game-card"><h3>Мой герой</h3>' +
            (state.heroes.length ? '<div class="cx-field"><span>Выберите из сохранённых</span><select id="hero-pick">' + heroOpts + '</select></div><div class="cx-form-foot"><button type="button" class="cx-btn cx-btn-primary cx-btn-sm" id="add-my-hero" ' + (availableHeroes.length ? '' : 'disabled') + '>Добавить в бой</button><a class="cx-btn cx-btn-ghost cx-btn-sm" href="characters.html">Создать героя</a></div>' : '<div class="cx-form-foot"><a class="cx-btn cx-btn-primary cx-btn-sm" href="characters.html">Создать героя</a></div>') +
            manualHeroHtml +
            '<p class="cx-hint" style="margin:8px 0 0">' + (isGm ? 'Герой появится в списке инициативы; инвентарь на 36 клеток и стартовый набор из 12 предметов создаются автоматически.' : 'В бою вы можете добавить только своего героя. Добыча с убитых монстров идёт в инвентарь героя, который нанёс последний удар.') + '</p></section>' +
          locCardHtml + partyHtml +
            '<section class="cx-paper cx-game-card" id="heroes-card"><h3>Герои и инвентарь <span class="cx-pill">' + charList.length + '</span></h3>' +
            '<p class="cx-hint" style="margin:0 0 8px">Нажмите на героя — откроется окно инвентаря (как в Stalcraft). ' + (isGm ? 'Вы мастер: внутри можно перетаскивать предметы, выдавать и убирать их.' : 'Свой инвентарь — только просмотр; предметы выдаёт мастер.') + '</p>' + heroListHtml + '</section>' + gmInvCard +
          (isGm
            ? '<section class="cx-paper cx-game-card" id="notes-card"><h3>Заметки мастера</h3><textarea class="cx-notes-area" id="room-notes" maxlength="4000" placeholder="Сюжет, тайны, подсказки…">' + esc(room.notes || '') + '</textarea><div class="cx-form-foot"><button type="button" class="cx-btn cx-btn-primary cx-btn-sm" id="save-notes">Сохранить заметки</button><span class="cx-hint">Общие для всех участников; меняет только мастер</span></div></section>'
            : '<section class="cx-paper cx-game-card" id="notes-card"><h3>Заметки мастера <span class="cx-pill">только чтение</span></h3><textarea class="cx-notes-area" id="room-notes" readonly>' + esc(room.notes || '') + '</textarea><p class="cx-hint" style="margin:6px 0 0">Заметки меняет только мастер.</p></section>') +
        '</div>' +
        '<div class="cx-game-col cx-game-main">' +
          '<section class="cx-paper cx-game-card" id="battle-card"><h3>Бой и инициатива ' + (turnItem ? '<span class="cx-pill cx-pill-gold">Раунд ' + (room.round || 1) + ' · ход: ' + esc(turnItem.name) + '</span>' : '') + (isGm ? '' : ' <span class="cx-pill">только чтение</span>') + '</h3>' +
            '<ul class="cx-combat-list" id="combat-list">' + combatHtml + '</ul>' +
            combatTools +
          '</section>' +
          actionCardHtml +
          '<section class="cx-paper cx-game-card" id="dice-card"><h3>Кубики</h3><div class="cx-dice-inline" role="group" aria-label="Быстрые броски">' + [4, 6, 8, 10, 12, 20, 100].map(function (d) { return '<button type="button" data-roll="1d' + d + '">d' + d + '</button>'; }).join('') + '</div><form id="dice-form" style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap"><input type="text" class="cx-input" id="dice-expr" placeholder="Своя формула: 2d6+3" maxlength="20" style="flex:1 1 150px;text-transform:lowercase" aria-label="Формула броска"><button type="submit" class="cx-btn cx-btn-primary cx-btn-sm">Бросить</button></form></section>' +
          '<section class="cx-paper cx-game-card" id="journal-card"><h3>Журнал</h3><div class="cx-log" id="room-log">' + logHtml + '</div><form class="cx-chat-form" id="chat-form"><input type="text" class="cx-input" name="text" maxlength="400" placeholder="Сообщение или действие героя…" autocomplete="off" aria-label="Сообщение в чат"><button type="submit" class="cx-btn cx-btn-primary cx-btn-sm">Отправить</button></form></section>' +
        '</div>' +
        '<div class="cx-game-col">' +
          '<section class="cx-paper cx-game-card" id="rules-card"><h3>Как играть</h3><p class="cx-hint" style="margin:0 0 6px">1. Мастер создаёт комнату, отправляет друзьям ссылку для входа (блок «Пригласить друзей» в лобби) и код приглашения.</p><p class="cx-hint" style="margin:0 0 6px">2. Игроки входят по коду или из списка открытых комнат.</p><p class="cx-hint" style="margin:0 0 6px">3. Добавьте героев и противников в бой, бросьте инициативу и ходите по очереди.</p><p class="cx-hint" style="margin:0">4. Кубики, урон, лечение и чат видны всем сразу. Добейте врага (последний урон) — предмет упадёт в инвентарь вашего героя (36 клеток, 9×4). Нажмите на героя в списке «Герои и инвентарь» (или на его имя в бою) — откроется окно инвентаря как в Stalcraft. Мастер выбирает монстров, создаёт своих, меняет бой и правит инвентари персонажей; игроки добавляют в бой только своих героев и видят бой и заметки в режиме чтения.</p></section>' +
          '<section class="cx-paper cx-game-card" id="quick-rules-card"><h3>Быстрые правила</h3><ul class="cx-related-grid" style="grid-template-columns:1fr;list-style:none;padding:0;margin:0"><li class="cx-related-item">Атака: d20 + бонус атаки против AC<small>Например, +5 против AC 13 — успех на 8+</small></li><li class="cx-related-item">Урон: кость оружия + модификатор<small>Крит на 20 удваивает кости урона</small></li><li class="cx-related-item">Спасбросок: d20 + модификатор против СЛ<small>СЛ = 8 + мастерство + характеристика</small></li></ul></section>' +
        '</div>' +
      '</div>' + invModalHtml;

    bindRoom(room, isGm);
    updateP2PFields();
  }

  function bindRoom(room, isGm) {
    var roomMenu = $('#room-menu');
    if (roomMenu) {
      var menuBtns = $$('.cx-room-menu-btn', roomMenu);
      var collapseState = {};
      try { collapseState = JSON.parse(localStorage.getItem('codex_room_collapse_v1') || '{}') || {}; } catch (e) {}
      var setCollapsed = function (card, btn, collapsed) {
        card.classList.toggle('is-collapsed', collapsed);
        if (btn) { btn.textContent = collapsed ? 'Развернуть' : 'Свернуть'; btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true'); }
      };
      $$('#rules-card, #quick-rules-card, #notes-card').forEach(function (card) {
        var head = card.querySelector('h3'); if (!head) return;
        if (head.querySelector('[data-collapse-card]')) return;
        var key = card.id.replace('-card', '');
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cx-mini-btn cx-collapse-btn';
        btn.setAttribute('data-collapse-card', key);
        btn.addEventListener('click', function () {
          var collapsed = !card.classList.contains('is-collapsed');
          setCollapsed(card, btn, collapsed);
          collapseState[key] = collapsed;
          try { localStorage.setItem('codex_room_collapse_v1', JSON.stringify(collapseState)); } catch (e) {}
        });
        head.classList.add('cx-collapse-head');
        head.appendChild(btn);
        var def = (card.id === 'rules-card' || card.id === 'quick-rules-card');
        var collapsed = Object.prototype.hasOwnProperty.call(collapseState, key) ? !!collapseState[key] : def;
        setCollapsed(card, btn, collapsed);
      });
      menuBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-room-jump');
          var target = document.getElementById(id); if (!target) return;
          menuBtns.forEach(function (x) { x.classList.toggle('is-active', x === btn); if (x === btn) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); });
          if (target.classList.contains('is-collapsed')) {
            var cb = target.querySelector('[data-collapse-card]'); if (cb) cb.click();
          }
          var top = target.getBoundingClientRect().top + window.pageYOffset - 128;
          window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
        });
      });
      var updateRoomMenu = function () {
        var best = null, bestTop = -Infinity;
        menuBtns.forEach(function (b) {
          var el = document.getElementById(b.getAttribute('data-room-jump')); if (!el) return;
          var top = el.getBoundingClientRect().top;
          if (top <= 150 && top > bestTop) { bestTop = top; best = b; }
        });
        if (!best) best = menuBtns[0];
        menuBtns.forEach(function (x) { x.classList.toggle('is-active', x === best); if (x === best) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); });
      };
      if (state._roomMenuScroll) window.removeEventListener('scroll', state._roomMenuScroll);
      state._roomMenuScroll = function () {
        if (!document.getElementById('room-menu')) { window.removeEventListener('scroll', state._roomMenuScroll); return; }
        updateRoomMenu();
      };
      window.addEventListener('scroll', state._roomMenuScroll, { passive: true });
    }
    var p2pRoomBtn = $('#p2p-room-invite');
    if (p2pRoomBtn) p2pRoomBtn.addEventListener('click', function () {
      state.p2pPanelOpen = !state.p2pPanelOpen;
      renderRoom();
      if (state.p2pPanelOpen && state.p2p && state.p2pRole === 'host' && !state.p2pOffer) makeP2POffer();
    });
    var roomOfferCopy = $('#p2p-room-offer-copy');
    if (roomOfferCopy) roomOfferCopy.addEventListener('click', function () { if (state.p2pOffer) copyText(state.p2pOffer.link, 'Ссылка-приглашение скопирована'); else toast('Приглашение ещё готовится…'); });
    var roomOfferNew = $('#p2p-room-offer-new');
    if (roomOfferNew) roomOfferNew.addEventListener('click', function () { if (state.p2p && state.p2pRole === 'host') makeP2POffer(); });
    var roomConnect = $('#p2p-room-connect-btn');
    if (roomConnect) roomConnect.addEventListener('click', p2pHostConnect);
    var roomAnsIn = $('#p2p-room-answer-in');
    if (roomAnsIn) roomAnsIn.addEventListener('input', function () { state.p2pWait = roomAnsIn.value; });
    var code = $('#invite-code');
    var copy = $('#copy-invite');
    if (copy) copy.addEventListener('click', function () {
      var text = room.inviteCode || room.id;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast('Код приглашения скопирован: ' + text); }, function () { toast('Код приглашения: ' + text); });
      else toast('Код приглашения: ' + text);
    });
    $('#leave-room').addEventListener('click', function () {
      send({ type: 'leave_room' });
      state.room = null; state.wantRoom = null; state.invModalHeroId = null;
      try { history.replaceState(null, '', 'game.html'); } catch (e) {}
      if (state.p2pRole) { leaveP2P(); return; }
      if (state.relayRole) { leaveRelay(); return; }
      renderLobby();
    });
    $$('[data-kick]').forEach(function (b) { b.addEventListener('click', function () { if (confirm('Исключить игрока из комнаты?')) send({ type: 'kick', userId: b.getAttribute('data-kick') }); }); });
    $$('[data-open-inv]').forEach(function (b) { b.addEventListener('click', function (e) { e.preventDefault(); state.invModalHeroId = b.getAttribute('data-open-inv'); renderRoom(); }); });
    $$('[data-inv-close-btn]').forEach(function (b) { b.addEventListener('click', function () { state.invModalHeroId = null; renderRoom(); }); });
    var invBackdrop = $('#inv-modal');
    if (invBackdrop) invBackdrop.addEventListener('click', function (e) { if (e.target === invBackdrop) { state.invModalHeroId = null; renderRoom(); } });
    var actionHeroSel = $('#action-hero');
    if (actionHeroSel) actionHeroSel.addEventListener('change', function () { state.actionHeroId = actionHeroSel.value; renderRoom(); });
    var actionTargetSel = $('#action-target');
    if (actionTargetSel) actionTargetSel.addEventListener('change', function () { state.actionTargetId = actionTargetSel.value; renderRoom(); });
    $$('[data-hero-action]').forEach(function (b) {
      b.addEventListener('click', function () {
        var src = b.getAttribute('data-hero-action');
        var payload = { type: 'hero_action', attacker: state.actionHeroId, source: src };
        if (state.actionTargetId) payload.target = state.actionTargetId;
        if (src === 'item') payload.itemId = b.getAttribute('data-hitem'); else payload.name = b.getAttribute('data-hname');
        send(payload);
        toast('Кости брошены — результат в журнале.');
      });
    });
    $$('[data-subclass-cast]').forEach(function (b) {
      b.addEventListener('click', function () {
        var payload = { type: 'hero_action', attacker: state.actionHeroId, source: 'spell', name: b.getAttribute('data-subclass-cast'), catalog: true };
        if (state.actionTargetId) payload.target = state.actionTargetId;
        send(payload);
        toast('Кости брошены — результат в журнале.');
      });
    });
    var catalogSourceSel = $('#catalog-source');
    if (catalogSourceSel) catalogSourceSel.addEventListener('change', function () { var ac2 = state.actionCatalog || (state.actionCatalog = { source: 'spell', query: '' }); ac2.source = catalogSourceSel.value; renderRoom(); });
    var catalogSearch = $('#catalog-search');
    if (catalogSearch) {
      var catTimer = null;
      catalogSearch.addEventListener('input', function () {
        var ac2 = state.actionCatalog || (state.actionCatalog = { source: 'spell', query: '' });
        ac2.query = catalogSearch.value;
        clearTimeout(catTimer);
        catTimer = setTimeout(function () { var res = $('#catalog-results'); if (res) res.innerHTML = catalogResultsHtml(ac2.source, ac2.query); }, 150);
      });
    }
    var catalogRes = $('#catalog-results');
    if (catalogRes) catalogRes.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-cat-pick]') : null; if (!b) return;
      var payload = { type: 'hero_action', attacker: state.actionHeroId, source: b.getAttribute('data-cat-source'), name: b.getAttribute('data-cname'), catalog: true };
      if (state.actionTargetId) payload.target = state.actionTargetId;
      var cr = b.getAttribute('data-crarity'); if (cr) payload.rarity = cr;
      send(payload);
      toast('Кости брошены — результат в журнале.');
    });
    $$('[data-inv-drop]').forEach(function (b) { b.addEventListener('click', function () { var iu = b.getAttribute('data-inv-user') || undefined; send({ type: 'inventory_drop', id: b.getAttribute('data-inv-drop'), userId: iu }); toast(iu ? 'Предмет убран из инвентаря персонажа' : 'Предмет выброшен из инвентаря'); }); });
    $$('[data-inv-edit]').forEach(function (b) {
      b.addEventListener('click', function () {
        var iu = b.getAttribute('data-inv-user'), iid = b.getAttribute('data-inv-edit');
        var list = (room.inventories && Array.isArray(room.inventories[iu])) ? room.inventories[iu] : [];
        var it = list.filter(function (x) { return x.id === iid; })[0];
        var nv = prompt('Новое название предмета:', it ? it.name : '');
        if (nv == null) return;
        nv = nv.trim();
        if (nv.length < 2) { toast('Название — минимум 2 символа'); return; }
        send({ type: 'inventory_edit', userId: iu, id: iid, name: nv });
        toast('Предмет изменён');
      });
    });
    // Инвентарь: перетаскивание предметов по клеткам (только мастер)
    var dragInv = null;
    $$('.cx-inv-grid.is-editable').forEach(function (grid) {
      grid.addEventListener('dragstart', function (e) {
        var cell = e.target && e.target.closest ? e.target.closest('.cx-slot[data-item]') : null;
        if (!cell) return;
        dragInv = { heroId: cell.getAttribute('data-hero'), itemId: cell.getAttribute('data-item') };
        try { e.dataTransfer.setData('text/plain', dragInv.heroId + '|' + dragInv.itemId); e.dataTransfer.effectAllowed = 'move'; } catch (err) {}
        cell.classList.add('is-dragging');
      });
      grid.addEventListener('dragend', function () {
        dragInv = null;
        $$('.cx-slot.is-dragging, .cx-slot.is-over', grid).forEach(function (c) { c.classList.remove('is-dragging'); c.classList.remove('is-over'); });
      });
      grid.addEventListener('dragover', function (e) {
        var cell = e.target && e.target.closest ? e.target.closest('.cx-slot') : null;
        if (!cell || !grid.contains(cell)) return;
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'move'; } catch (err) {}
        $$('.cx-slot.is-over', grid).forEach(function (c) { if (c !== cell) c.classList.remove('is-over'); });
        cell.classList.add('is-over');
      });
      grid.addEventListener('drop', function (e) {
        var cell = e.target && e.target.closest ? e.target.closest('.cx-slot') : null;
        if (!cell || !grid.contains(cell)) return;
        e.preventDefault();
        var payload = dragInv;
        if (!payload) {
          try { var raw = e.dataTransfer.getData('text/plain') || ''; var parts = raw.split('|'); if (parts.length === 2) payload = { heroId: parts[0], itemId: parts[1] }; } catch (err) {}
        }
        if (!payload) return;
        var targetHero = grid.getAttribute('data-inv-hero');
        if (payload.heroId !== targetHero) { toast('Перетаскивать можно только внутри инвентаря одного персонажа'); return; }
        var slot = parseInt(cell.getAttribute('data-slot'), 10);
        if (!isFinite(slot)) return;
        send({ type: 'inventory_move', userId: targetHero, id: payload.itemId, slot: slot });
      });
    });
    var giveForm = $('#inv-give-form');
    if (giveForm) {
      var ig = state.invGive || (state.invGive = { heroId: '', query: '', name: '', rarity: 'обычный', desc: '' });
      var giHero = giveForm.elements.namedItem('hero');
      var giName = giveForm.elements.namedItem('name');
      var giRar = giveForm.elements.namedItem('rarity');
      var giDesc = giveForm.elements.namedItem('desc');
      var syncGive = function () { ig.heroId = giHero.value; ig.name = giName.value; ig.rarity = giRar.value; ig.desc = giDesc.value; };
      giveForm.addEventListener('input', syncGive);
      giveForm.addEventListener('change', syncGive);
      giveForm.addEventListener('submit', function (e) {
        e.preventDefault(); syncGive();
        var nm = (giName.value || '').trim();
        if (!ig.heroId) { toast('Выберите персонажа'); return; }
        if (nm.length < 2) { toast('Название предмета — минимум 2 символа'); giName.focus(); return; }
        send({ type: 'inventory_give', userId: ig.heroId, name: nm, rarity: giRar.value, desc: (giDesc.value || '').trim() });
        ig.name = ''; ig.desc = '';
        toast('Предмет выдан персонажу');
      });
    }
    var invSearch = $('#inv-give-search');
    if (invSearch) {
      var ist;
      invSearch.addEventListener('input', function () {
        var ig2 = state.invGive || (state.invGive = { heroId: '', query: '', name: '', rarity: 'обычный', desc: '' });
        ig2.query = invSearch.value;
        clearTimeout(ist);
        ist = setTimeout(function () {
          var res = $('#inv-give-results');
          if (res) res.innerHTML = invSearchResultsHtml(state.invGive.query);
        }, 120);
      });
    }
    var invRes = $('#inv-give-results');
    if (invRes) {
      invRes.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('[data-eq-pick]') : null;
        if (!btn) return;
        var idx = parseInt(btn.getAttribute('data-eq-pick'), 10);
        var all = equipmentCatalog();
        var it = isFinite(idx) ? all[idx] : null;
        if (!it) return;
        var formEl = $('#inv-give-form');
        var ig3 = state.invGive || (state.invGive = { heroId: '', query: '', name: '', rarity: 'обычный', desc: '' });
        ig3.name = it.n || '';
        ig3.rarity = INV_RARITY_LIST.indexOf(it.r) >= 0 ? it.r : 'обычный';
        ig3.desc = it.d ? String(it.d).slice(0, 200) : '';
        if (formEl) {
          var fnEl = formEl.elements.namedItem('name'); if (fnEl) fnEl.value = ig3.name;
          var frEl = formEl.elements.namedItem('rarity'); if (frEl) frEl.value = ig3.rarity;
          var fdEl = formEl.elements.namedItem('desc'); if (fdEl) fdEl.value = ig3.desc;
        }
        toast('Предмет выбран: ' + ig3.name + ' — нажмите «Выдать»');
      });
    }
    var attackerSel = $('#combat-attacker');
    if (attackerSel) attackerSel.addEventListener('change', function () { state.combatAttacker = attackerSel.value; });
    $$('[data-cact]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-cid'), act = b.getAttribute('data-cact');
        if (act === 'remove') { send({ type: 'combat_remove', id: id }); return; }
        if (act === 'init') { send({ type: 'combat_init', id: id }); return; }
        if (act === 'edit') { state.editingCombatId = id; renderRoom(); return; }
        var raw = prompt(act === 'dmg' ? 'Сколько урона?' : 'Сколько лечить HP?', '5');
        if (raw === null) return;
        var amount = parseInt(raw, 10); if (!isFinite(amount) || amount < 0) { toast('Введите число'); return; }
        send({ type: act === 'dmg' ? 'combat_damage' : 'combat_heal', id: id, amount: amount, by: act === 'dmg' && state.combatAttacker ? state.combatAttacker : undefined });
      });
    });
    var monsterSearch = $('#monster-search');
    if (monsterSearch) {
      var mst;
      monsterSearch.addEventListener('input', function () {
        clearTimeout(mst);
        var val = monsterSearch.value;
        mst = setTimeout(function () {
          state.monsterQuery = val;
          var res = $('#monster-results'); if (res) res.innerHTML = monsterResultsHtml(room);
        }, 120);
      });
    }
    var mRes = $('#monster-results');
    if (mRes) {
      mRes.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('[data-pick-monster],[data-pick-custom]') : null;
        if (!btn) return;
        var formEl = $('#combat-add-form'); if (!formEl) return;
        var mon = null;
        if (btn.hasAttribute('data-pick-custom')) {
          var cid = btn.getAttribute('data-pick-custom');
          mon = (room.customMonsters || []).filter(function (x) { return x.id === cid; })[0] || null;
          if (mon) { formEl.elements.name.value = mon.name; formEl.elements.hp.value = mon.hp || 10; formEl.elements.ac.value = (mon.ac != null ? mon.ac : ''); formEl.elements.initMod.value = mon.initMod || 0; formEl.elements.init.value = ''; }
        } else {
          var mname = btn.getAttribute('data-pick-monster');
          mon = monsterCatalog().filter(function (x) { return x.n === mname; })[0] || null;
          if (mon) { formEl.elements.name.value = mon.n; formEl.elements.hp.value = mon.hp; formEl.elements.ac.value = mon.ac; formEl.elements.initMod.value = mon.dm || 0; formEl.elements.init.value = ''; }
        }
        if (mon) {
          state.combatDraft = { name: formEl.elements.name.value, hp: formEl.elements.hp.value, ac: formEl.elements.ac.value, initMod: formEl.elements.initMod.value, init: '' };
          toast('Монстр выбран — проверьте характеристики и нажмите «Добавить в бой»');
          if (formEl.scrollIntoView) formEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });
    }
    $$('[data-combat-edit-form]').forEach(function (f) {
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var cid = f.getAttribute('data-combat-edit-form');
        var nm = (f.elements.name.value || '').trim();
        if (nm.length < 2) { toast('Имя бойца — минимум 2 символа'); return; }
        send({ type: 'combat_edit', id: cid, name: nm, hp: f.elements.hp.value, maxHp: f.elements.maxHp.value, ac: f.elements.ac.value === '' ? '' : f.elements.ac.value, initMod: f.elements.initMod.value === '' ? 0 : f.elements.initMod.value });
        state.editingCombatId = null;
        toast('Характеристики бойца сохранены');
      });
    });
    $$('[data-combat-cancel]').forEach(function (b) { b.addEventListener('click', function () { state.editingCombatId = null; renderRoom(); }); });
    var monForm = $('#monster-form');
    if (monForm) {
      monForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var nm = (monForm.elements.name.value || '').trim();
        if (nm.length < 2) { toast('Название монстра — минимум 2 символа'); monForm.elements.name.focus(); return; }
        var editing = state.monsterEditId || '';
        send({ type: 'monster_save', id: editing || undefined, name: nm, hp: monForm.elements.hp.value, ac: monForm.elements.ac.value, initMod: monForm.elements.initMod.value });
        state.monsterEditId = null;
        toast(editing ? 'Монстр изменён' : 'Свой монстр создан');
      });
    }
    var monCancel = $('#monster-edit-cancel');
    if (monCancel) monCancel.addEventListener('click', function () { state.monsterEditId = null; renderRoom(); });
    $$('[data-monster-edit]').forEach(function (b) { b.addEventListener('click', function () { state.monsterEditId = b.getAttribute('data-monster-edit'); renderRoom(); }); });
    $$('[data-monster-del]').forEach(function (b) { b.addEventListener('click', function () { if (confirm('Удалить своего монстра?')) send({ type: 'monster_delete', id: b.getAttribute('data-monster-del') }); }); });
    $$('[data-monster-to-combat]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-monster-to-combat');
        var mon = (room.customMonsters || []).filter(function (x) { return x.id === id; })[0];
        if (!mon) return;
        send({ type: 'combat_add', name: mon.name, hp: mon.hp || 10, ac: mon.ac != null ? mon.ac : '', initMod: mon.initMod || 0, init: null });
        toast('Монстр добавлен в бой');
      });
    });
    var locSelect = $('#location-select');
    if (locSelect) locSelect.addEventListener('change', function () {
      var loc = locationById(locSelect.value);
      send({ type: 'set_location', location: locSelect.value });
      toast(loc ? ('Локация выбрана: ' + loc.name) : 'Локация сброшена');
    });
    $$('[data-enemy-add]').forEach(function (b) {
      b.addEventListener('click', function () {
        var loc = locationById(room.location || ''); if (!loc) return;
        var idx = parseInt(b.getAttribute('data-enemy-add'), 10);
        var en = (loc.enemies || [])[idx]; if (!en) return;
        var row = b.closest ? b.closest('.cx-loc-enemy') : null;
        var sel = row ? row.querySelector('[data-enemy-count]') : null;
        var n = Math.max(1, Math.min(20, parseInt(sel && sel.value, 10) || 1));
        for (var i = 0; i < n; i++) send({ type: 'combat_add', name: en.name, hp: en.hp || 10, ac: en.ac != null ? en.ac : '', initMod: en.initMod || 0, init: null });
        toast(n > 1 ? ('В бой добавлено: ' + en.name + ' ×' + n) : ('В бой добавлен: ' + en.name));
      });
    });
    var addAllEnemies = $('#add-all-enemies');
    if (addAllEnemies) addAllEnemies.addEventListener('click', function () {
      var loc = locationById(room.location || ''); if (!loc) return;
      var total = 0;
      (loc.enemies || []).forEach(function (en) {
        var c = Math.max(1, parseInt(en.count, 10) || 1);
        for (var i = 0; i < c; i++) { send({ type: 'combat_add', name: en.name, hp: en.hp || 10, ac: en.ac != null ? en.ac : '', initMod: en.initMod || 0, init: null }); total++; }
      });
      toast('В бой добавлены все враги локации: ' + total);
    });
    var sendPartyHero = function (ch) {
      if (!ch) return;
      var hp = parseInt(ch.maxHp, 10) || 10;
      var ac = parseInt(ch.ac, 10);
      send({ type: 'combat_add', name: ch.name + (ch.cls ? ' (' + ch.cls + ')' : ''), heroId: ch.id, heroName: ch.name, heroCls: ch.cls || '', heroLevel: ch.level || 1, heroSkills: Array.isArray(ch.skills) ? ch.skills.join(', ') : (ch.skills || ''), heroSpells: Array.isArray(ch.spells) ? ch.spells.join(', ') : (ch.spells || ''), heroAbilities: ch.abilities || null, hp: hp, ac: isFinite(ac) && ac > 0 ? ac : undefined, initMod: 0, init: null });
    };
    $$('[data-party-add]').forEach(function (b) {
      b.addEventListener('click', function () {
        var ch = (room.characters || {})[b.getAttribute('data-party-add')];
        if (!ch) return;
        sendPartyHero(ch);
        toast('Герой возвращён в бой');
      });
    });
    var partyToBattle = $('#party-to-battle');
    if (partyToBattle) partyToBattle.addEventListener('click', function () {
      var cmap = room.characters || {}, inFight = {};
      (room.combat || []).forEach(function (c) { if (c.heroId) inFight[c.heroId] = 1; });
      var added = 0;
      Object.keys(cmap).forEach(function (id) { var ch = cmap[id]; if (!ch || inFight[id]) return; sendPartyHero(ch); added++; });
      toast(added ? ('Отряд собран в бой: ' + added) : 'Все герои уже в бою');
    });

    var addForm = $('#combat-add-form');
    if (addForm) {
      var syncDraft = function () {
        state.combatDraft = { name: addForm.elements.name.value, hp: addForm.elements.hp.value, ac: addForm.elements.ac.value, initMod: addForm.elements.initMod.value, init: addForm.elements.init.value };
      };
      addForm.addEventListener('input', syncDraft);
      addForm.addEventListener('change', syncDraft);
      addForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var name = (addForm.elements.name.value || '').trim();
        if (!name) { addForm.elements.name.focus(); return; }
        var hp = parseInt(addForm.elements.hp.value, 10) || 10;
        var acRaw = (addForm.elements.ac.value || '').trim();
        var ac = acRaw === '' ? undefined : parseInt(acRaw, 10) || undefined;
        var initMod = addForm.elements.initMod.value === '' ? 0 : parseInt(addForm.elements.initMod.value, 10);
        var init = addForm.elements.init.value === '' ? null : parseInt(addForm.elements.init.value, 10);
        send({ type: 'combat_add', name: name, hp: hp, ac: ac, initMod: isFinite(initMod) ? initMod : 0, init: init });
        state.combatDraft = { name: '', hp: '10', ac: '', initMod: '0', init: '' };
        addForm.elements.name.value = ''; addForm.elements.init.value = ''; addForm.elements.ac.value = ''; addForm.elements.hp.value = '10'; addForm.elements.initMod.value = '0';
      });
    }
    var next = $('#next-turn'); if (next) next.addEventListener('click', function () { send({ type: 'combat_next' }); });
    var reset = $('#reset-combat'); if (reset) reset.addEventListener('click', function () { if (confirm('Завершить бой и очистить список?')) send({ type: 'combat_reset' }); });
    var diceForm = $('#dice-form');
    diceForm.addEventListener('submit', function (e) { e.preventDefault(); var expr = (diceForm.elements['dice-expr'] && diceForm.elements['dice-expr'].value || $('#dice-expr').value || '').trim(); if (!expr) return; send({ type: 'dice', expr: expr }); $('#dice-expr').value = ''; });
    $$('[data-roll]').forEach(function (b) { b.addEventListener('click', function () { send({ type: 'dice', expr: b.getAttribute('data-roll') }); }); });
    var chatForm = $('#chat-form');
    chatForm.addEventListener('submit', function (e) { e.preventDefault(); var text = (chatForm.elements.text.value || '').trim(); if (!text) return; send({ type: 'chat', text: text }); chatForm.elements.text.value = ''; });
    var addHero = $('#add-my-hero');
    if (addHero) addHero.addEventListener('click', function () {
      var id = $('#hero-pick').value; var h = state.heroes.filter(function (x) { return x.id === id; })[0]; if (!h) { toast('Сначала создайте героя'); return; }
      if ((room.combat || []).some(function (c) { return c.heroId === h.id; })) { toast('Этот герой уже в бою'); return; }
      send({ type: 'combat_add', name: h.name + ' (' + h.cls + (h.subclass ? ', ' + h.subclass : '') + ')', heroId: h.id, heroName: h.name, heroCls: h.cls + (h.subclass ? ', ' + h.subclass : ''), heroLevel: h.level, heroSkills: h.skills || '', heroSpells: h.spells || '', heroAbilities: h.abilities || null, hp: heroHpVal(h), ac: parseInt(h.ac, 10) || undefined, initMod: 0, init: null });
      toast('Герой добавлен в бой. Инициативу бросит мастер кнопкой d20.');
    });
    var manualHeroForm = $('#manual-hero-form');
    if (manualHeroForm) {
      var syncHeroDraft = function () { state.heroDraft = { name: manualHeroForm.elements.name.value, cls: manualHeroForm.elements.cls.value, level: manualHeroForm.elements.level.value, hp: manualHeroForm.elements.hp.value, ac: manualHeroForm.elements.ac.value, skills: manualHeroForm.elements.skills ? manualHeroForm.elements.skills.value : '', spells: manualHeroForm.elements.spells ? manualHeroForm.elements.spells.value : '' }; };
      manualHeroForm.addEventListener('input', syncHeroDraft);
      manualHeroForm.addEventListener('change', syncHeroDraft);
      manualHeroForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var nm = (manualHeroForm.elements.name.value || '').trim();
        if (nm.length < 2) { toast('Имя героя — минимум 2 символа'); manualHeroForm.elements.name.focus(); return; }
        var cls = (manualHeroForm.elements.cls.value || '').trim().slice(0, 40);
        var lvl = Math.max(1, Math.min(20, parseInt(manualHeroForm.elements.level.value, 10) || 1));
        var hpV = Math.max(1, Math.min(999, parseInt(manualHeroForm.elements.hp.value, 10) || 10));
        var acV = parseInt(manualHeroForm.elements.ac.value, 10);
        var hid = 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        send({ type: 'combat_add', name: nm + (cls ? ' (' + cls + ')' : ''), heroId: hid, heroName: nm, heroCls: cls, heroLevel: lvl, heroSkills: (manualHeroForm.elements.skills ? manualHeroForm.elements.skills.value : '').trim(), heroSpells: (manualHeroForm.elements.spells ? manualHeroForm.elements.spells.value : '').trim(), hp: hpV, ac: isFinite(acV) && acV > 0 ? acV : undefined, initMod: 0, init: null });
        state.heroDraft = { name: '', cls: '', level: '1', hp: '10', ac: '', skills: '', spells: '' };
        toast('Герой добавлен в бой. Он получил начальное снаряжение.');
      });
    }
    var saveNotes = $('#save-notes'); if (saveNotes) saveNotes.addEventListener('click', function () { send({ type: 'notes', notes: $('#room-notes').value }); toast('Заметки отправлены'); });
    var log = $('#room-log'); if (log) log.scrollTop = 0;
  }

  async function loadHeroes() {
    if (!state.me || state.me.guest) { state.heroes = []; renderRoom(); return; }
    try { var data = await API.get('/api/characters'); state.heroes = data.characters || []; } catch (e) { state.heroes = []; }
    renderRoom();
  }

  async function init() {
    bindLobby();
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && state.invModalHeroId) { state.invModalHeroId = null; renderRoom(); } });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      if (state.relayWatch && state.relayWatch.refresh) { try { state.relayWatch.refresh(); } catch (e) {} }
      if (state.relay && state.relay.wake) { try { state.relay.wake(); } catch (e) {} }
    });
    var q = new URLSearchParams(location.search);
    var roomParam = q.get('room');
    var p2pParam = q.get('p2p');
    if (p2pParam) {
      state.p2pInvite = p2pParam;
      state.p2pJoinMsg = 'Вас приглашают за P2P-стол: нажмите «Присоединиться к P2P-столу».';
    }
    var mode = 'local';
    try { mode = await API.mode(); } catch (e) {}
    state.localMode = (mode === 'local');
    state.me = state.localMode ? localRoomIdentity() : API.user();
    if (!state.localMode) {
      loadShare();
      setInterval(function () { if (!state.localMode && !state.room) loadShare(); }, 8000);
    }
    if (!state.me || (!state.localMode && state.me.guest)) { showLoginRequired(); return; }
    if (roomParam) state.wantRoom = roomParam;
    await loadHeroes();
    connect();
    if (state.localMode) startRelayWatch();
    if (p2pParam) {
      setTimeout(function () {
        var card = $('#p2p-title'); if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        var btn = $('#p2p-join-btn'); if (btn) btn.focus();
        toast('Вас приглашают за P2P-стол — нажмите «Присоединиться к P2P-столу».');
      }, 350);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
