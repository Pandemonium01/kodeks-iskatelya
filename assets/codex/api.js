(function () {
  'use strict';
  var TOKEN_KEY = 'codex_token', USER_KEY = 'codex_user';
  function token() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function user() { try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (e) { return null; } }
  function setAuth(t, u) {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY);
      if (u) localStorage.setItem(USER_KEY, JSON.stringify(u)); else localStorage.removeItem(USER_KEY);
    } catch (e) {}
  }
  function clearAuth() { setAuth('', null); }
  function online() { return location.protocol === 'http:' || location.protocol === 'https:'; }

  async function request(method, path, body) {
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

  // Локальные «избранные» записи, созданные в этом браузере, тоже доступны API-обёртке.
  function localContent() {
    try { var a = JSON.parse(localStorage.getItem('codex_local_content_v1') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }

  window.CX_API = {
    token: token, user: user, setAuth: setAuth, clearAuth: clearAuth, online: online,
    get: function (p) { return request('GET', p); },
    post: function (p, b) { return request('POST', p, b || {}); },
    put: function (p, b) { return request('PUT', p, b || {}); },
    del: function (p) { return request('DELETE', p); },
    localContent: localContent,
    loginUrl: function (next) { return 'login.html' + (next ? '?next=' + encodeURIComponent(next) : ''); }
  };
})();
