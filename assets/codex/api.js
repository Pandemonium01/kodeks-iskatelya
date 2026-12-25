(function () {
  'use strict';
  var TOKEN_KEY = 'codex_token', USER_KEY = 'codex_user';
  var LOCAL_USERS_KEY = 'codex_local_users_v1';
  var LOCAL_DATA_KEY = 'codex_local_data_v1';
  var LOCAL_SESSIONS_KEY = 'codex_local_sessions_v1';
  var GUEST_TOKEN = 'guest';

  function readJson(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function writeJson(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function token() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function user() { return readJson(USER_KEY, null); }
  function setAuth(t, u) {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY);
      if (u) localStorage.setItem(USER_KEY, JSON.stringify(u)); else localStorage.removeItem(USER_KEY);
    } catch (e) {}
  }
  function clearAuth() { setAuth('', null); }
  function online() { return location.protocol === 'http:' || location.protocol === 'https:'; }
  function guestLogin() {
    setAuth(GUEST_TOKEN, { id: 'guest', login: 'guest', displayName: 'Гость', guest: true, local: true, createdAt: Date.now() });
  }

  // ---------- Определение режима: настоящий сервер (server.js) или локальный «бэкенд» в браузере ----------
  var serverProbe = null;
  function probeServer() {
    if (serverProbe) return serverProbe;
    if (!online()) { serverProbe = Promise.resolve(false); return serverProbe; }
    serverProbe = new Promise(function (resolve) {
      var done = false;
      function finish(ok) { if (done) return; done = true; resolve(ok); }
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = setTimeout(function () { try { ctrl && ctrl.abort(); } catch (e) {} finish(false); }, 3500);
      fetch('/api/health', { method: 'GET', headers: { 'Accept': 'application/json' }, signal: ctrl ? ctrl.signal : undefined })
        .then(function (res) {
          clearTimeout(timer);
          if (!res.ok) return finish(false);
          return res.json().then(function (j) { finish(!!(j && j.ok)); }).catch(function () { finish(false); });
        })
        .catch(function () { clearTimeout(timer); finish(false); });
    });
    return serverProbe;
  }

  // ---------- Локальный бэкенд (localStorage) ----------
  function localUsers() { var a = readJson(LOCAL_USERS_KEY, []); return Array.isArray(a) ? a : []; }
  function saveLocalUsers(a) { writeJson(LOCAL_USERS_KEY, a); }
  function localDataAll() { var d = readJson(LOCAL_DATA_KEY, {}); return (d && typeof d === 'object') ? d : {}; }
  function saveLocalDataAll(d) { writeJson(LOCAL_DATA_KEY, d); }
  function userData(userId) {
    var all = localDataAll();
    if (!all[userId]) all[userId] = { characters: [], content: [] };
    var d = all[userId];
    if (!Array.isArray(d.characters)) d.characters = [];
    if (!Array.isArray(d.content)) d.content = [];
    return d;
  }
  function saveUserData(userId, d) { var all = localDataAll(); all[userId] = d; saveLocalDataAll(all); }
  function uid(prefix) { return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function publicUser(u) {
    if (!u) return null;
    return { id: u.id, login: u.login, name: u.displayName || u.login, displayName: u.displayName, email: u.email || '', role: u.role || 'player', local: true, createdAt: u.createdAt };
  }
  function localError(message, status) { var e = new Error(message); e.status = status || 400; return e; }
  function localCurrentUser() {
    var cur = user();
    if (cur && cur.guest) return { guest: true, id: 'guest', displayName: 'Гость', login: 'guest' };
    var t = token(); if (!t) return null;
    var sessions = readJson(LOCAL_SESSIONS_KEY, {});
    var userId = sessions && sessions[t];
    if (!userId) return null;
    return localUsers().filter(function (x) { return x.id === userId; })[0] || null;
  }

  function fallbackHash(str) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < str.length; i++) { var ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).slice(-8) + (h1 >>> 0).toString(16).slice(-8);
  }
  function hashPassword(pw, salt) {
    var input = String(salt) + ':' + String(pw);
    try {
      if (typeof crypto !== 'undefined' && crypto.subtle && crypto.subtle.digest && window.TextEncoder) {
        return crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)).then(function (buf) {
          return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        }).catch(function () { return fallbackHash(input); });
      }
    } catch (e) {}
    return Promise.resolve(fallbackHash(input));
  }
  function sanitizeHero(b) {
    var ab = {};
    ['str', 'dex', 'con', 'int', 'wis', 'cha'].forEach(function (k) { var v = parseInt(b.abilities && b.abilities[k], 10); ab[k] = isFinite(v) ? Math.max(3, Math.min(30, v)) : 10; });
    var hp = Math.max(1, Math.min(999, parseInt(b.hp, 10) || 1));
    return {
      name: String(b.name || '').trim().slice(0, 32) || 'Без имени', level: Math.max(1, Math.min(20, parseInt(b.level, 10) || 1)),
      race: String(b.race || '').slice(0, 60) || 'Человек', subrace: String(b.subrace || '').slice(0, 80), cls: String(b.cls || '').slice(0, 60) || 'Воин', subclass: String(b.subclass || '').slice(0, 80), multiclass: String(b.multiclass || '').slice(0, 60), background: String(b.background || '').slice(0, 80),
      abilities: ab, hp: hp, maxHp: Math.max(hp, parseInt(b.maxHp, 10) || hp), ac: Math.max(1, Math.min(40, parseInt(b.ac, 10) || 10)), speed: Math.max(0, Math.min(200, parseInt(b.speed, 10) || 30)),
      skills: String(b.skills || '').slice(0, 600), features: String(b.features || '').slice(0, 900), items: String(b.items || '').slice(0, 1500), spells: String(b.spells || '').slice(0, 2000), notes: String(b.notes || '').slice(0, 1200), portrait: String(b.portrait || '').slice(0, 16)
    };
  }
  function newLocalToken(userId) {
    var t = 'loc_' + userId + '_' + Math.random().toString(36).slice(2, 10);
    var sessions = readJson(LOCAL_SESSIONS_KEY, {});
    sessions[t] = userId; writeJson(LOCAL_SESSIONS_KEY, sessions);
    return t;
  }

  async function localRequest(method, path, body) {
    body = body || {};
    if (method === 'POST' && path === '/api/register') {
      var login = String(body.login || '').trim(), displayName = String(body.displayName || '').trim() || login, email = String(body.email || '').trim(), password = String(body.password || '');
      if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(login)) throw localError('Логин: 3–24 латинских буквы, цифры, точка, дефис или подчёркивание.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw localError('Укажите корректный email.');
      if (password.length < 6) throw localError('Пароль должен быть не короче 6 символов.');
      var users = localUsers();
      if (users.some(function (u) { return u.login.toLowerCase() === login.toLowerCase(); })) throw localError('Такой логин уже занят.', 409);
      if (users.some(function (u) { return u.email && u.email.toLowerCase() === email.toLowerCase(); })) throw localError('На этот email уже зарегистрирован аккаунт.', 409);
      var salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
      var hash = await hashPassword(password, salt);
      var nu = { id: uid('u'), login: login, displayName: displayName, email: email, role: users.length === 0 ? 'admin' : 'player', salt: salt, hash: hash, createdAt: Date.now() };
      users.push(nu); saveLocalUsers(users);
      return { token: newLocalToken(nu.id), user: publicUser(nu) };
    }
    if (method === 'POST' && path === '/api/login') {
      var login2 = String(body.login || '').trim().toLowerCase(), pw = String(body.password || '');
      var found = localUsers().filter(function (u) { return u.login.toLowerCase() === login2 || (u.email && u.email.toLowerCase() === login2); })[0];
      if (!found) throw localError('Неверный логин или пароль.', 401);
      var h2 = await hashPassword(pw, found.salt);
      if (h2 !== found.hash) throw localError('Неверный логин или пароль.', 401);
      return { token: newLocalToken(found.id), user: publicUser(found) };
    }
    if (method === 'POST' && path === '/api/logout') {
      var tk = token();
      if (tk && tk !== GUEST_TOKEN) { var s3 = readJson(LOCAL_SESSIONS_KEY, {}); if (s3[tk]) { delete s3[tk]; writeJson(LOCAL_SESSIONS_KEY, s3); } }
      return { ok: true };
    }
    var cu = localCurrentUser();
    if (method === 'GET' && path === '/api/health') return { ok: true, name: 'Кодекс Искателя', local: true };
    if (method === 'GET' && path === '/api/content') {
      if (!cu) return { items: [] };
      if (cu.guest) return { items: [] };
      return { items: userData(cu.id).content };
    }
    if (!cu) throw localError('Нужно войти в аккаунт.', 401);
    if (cu.guest) {
      if (method === 'GET' && path === '/api/me') return { user: { id: 'guest', login: 'guest', name: 'Гость', displayName: 'Гость', guest: true, local: true }, characters: [], campaigns: [], content: [] };
      throw localError('Гостевой режим: войдите в аккаунт, чтобы сохранять данные в аккаунте.', 401);
    }
    var ud = userData(cu.id);
    if (method === 'GET' && path === '/api/me') return { user: publicUser(cu), characters: ud.characters, campaigns: [], content: ud.content };
    if (method === 'GET' && path === '/api/characters') return { characters: ud.characters };
    if (method === 'POST' && path === '/api/characters') {
      var hero = Object.assign({ id: uid('ch'), userId: cu.id, ownerName: cu.displayName || cu.login, createdAt: Date.now(), updatedAt: Date.now() }, sanitizeHero(body));
      ud.characters.push(hero); saveUserData(cu.id, ud); return { character: hero };
    }
    var chm = /^\/api\/characters\/([^\/?#]+)$/.exec(path);
    if (chm && (method === 'PUT' || method === 'DELETE')) {
      var hid = decodeURIComponent(chm[1]);
      var idx = -1; ud.characters.forEach(function (c, i) { if (c.id === hid) idx = i; });
      if (idx === -1) throw localError('Персонаж не найден.', 404);
      if (method === 'DELETE') { ud.characters.splice(idx, 1); saveUserData(cu.id, ud); return { ok: true }; }
      ud.characters[idx] = Object.assign(ud.characters[idx], sanitizeHero(body), { updatedAt: Date.now() });
      saveUserData(cu.id, ud); return { character: ud.characters[idx] };
    }
    if (method === 'POST' && path === '/api/content') {
      if (['race', 'class', 'item', 'spell', 'monster'].indexOf(body.type) === -1) throw localError('Неизвестный тип записи.');
      var item = {
        id: uid('ct'), type: body.type, title: String(body.title || '').trim().slice(0, 80), subtitle: String(body.subtitle || '').trim().slice(0, 120),
        description: String(body.description || '').trim().slice(0, 1200), data: (body.data && typeof body.data === 'object') ? body.data : {},
        authorId: cu.id, authorName: cu.displayName || cu.login, status: 'approved', createdAt: Date.now()
      };
      if (item.title.length < 2) throw localError('Укажите название (минимум 2 символа).');
      ud.content.push(item); saveUserData(cu.id, ud); return { item: item };
    }
    var cm = /^\/api\/content\/([^\/?#]+)$/.exec(path);
    if (cm && (method === 'PUT' || method === 'DELETE')) {
      var cid = decodeURIComponent(cm[1]);
      var it = ud.content.filter(function (c) { return c.id === cid; })[0];
      if (!it) throw localError('Запись не найдена.', 404);
      if (method === 'DELETE') { ud.content = ud.content.filter(function (c) { return c.id !== cid; }); saveUserData(cu.id, ud); return { ok: true }; }
      ['title', 'subtitle', 'description'].forEach(function (k) { if (body[k] != null) it[k] = String(body[k]).trim(); });
      if (body.data && typeof body.data === 'object') it.data = body.data;
      it.updatedAt = Date.now(); saveUserData(cu.id, ud); return { item: it };
    }
    throw localError('Действие недоступно в офлайн-режиме.', 404);
  }

  async function request(method, path, body) {
    var useServer = await probeServer();
    if (!useServer) return localRequest(method, path, body);
    var headers = { 'Accept': 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    var t = token();
    if (t) headers['Authorization'] = 'Bearer ' + t;
    var res;
    try {
      res = await fetch(path, { method: method, headers: headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (e) {
      var netErr = new Error('Нет связи с сервером. Запустите server.js (start.bat) и откройте сайт по адресу http://127.0.0.1:3000/');
      netErr.offline = true;
      throw netErr;
    }
    var data = {};
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) {
      var err = new Error(data.error || ('Ошибка сервера (' + res.status + ')'));
      err.status = res.status;
      if (res.status === 401 && path !== '/api/login' && path !== '/api/register') { clearAuth(); }
      throw err;
    }
    return data;
  }

  // Локальные «избранные» записи, созданные в этом браузере.
  function localContent() {
    try { var a = JSON.parse(localStorage.getItem('codex_local_content_v1') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }

  window.CX_API = {
    token: token, user: user, setAuth: setAuth, clearAuth: clearAuth, online: online, guestLogin: guestLogin,
    mode: function () { return probeServer().then(function (ok) { return ok ? 'server' : 'local'; }); },
    get: function (p) { return request('GET', p); },
    post: function (p, b) { return request('POST', p, b || {}); },
    put: function (p, b) { return request('PUT', p, b || {}); },
    del: function (p) { return request('DELETE', p); },
    localContent: localContent,
    loginUrl: function (next) { return 'login.html' + (next ? '?next=' + encodeURIComponent(next) : ''); }
  };
})();
