(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var API = window.CX_API;
  var toastTimer = null;
  function toast(msg) { var t = $('#cx-toast'); if (!t) return; t.textContent = msg; t.classList.add('is-visible'); clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('is-visible'); }, 3000); }
  function showError(msg) { var e = $('#auth-error'); if (e) e.textContent = msg || ''; }
  function nextUrl() {
    var q = new URLSearchParams(location.search);
    var n = q.get('next') || '';
    if (!n || n.indexOf('//') === 0 || n.indexOf('http') === 0) return 'index.html';
    return n;
  }
  function redirect() { location.href = nextUrl(); }

  var mode = 'login';
  function setMode(m) {
    mode = m;
    var login = m === 'login';
    $('#tab-login').classList.toggle('is-active', login);
    $('#tab-register').classList.toggle('is-active', !login);
    $('#tab-login').setAttribute('aria-selected', login ? 'true' : 'false');
    $('#tab-register').setAttribute('aria-selected', login ? 'false' : 'true');
    $('#fields-login').hidden = !login;
    $('#fields-register').hidden = login;
    $('#auth-submit').textContent = login ? 'Войти' : 'Создать аккаунт';
    showError('');
  }

  async function init() {
    // Уже вошли — сразу продолжаем.
    if (API.token()) {
      try {
        var me = await API.get('/api/me');
        API.setAuth(API.token(), me.user);
        redirect();
        return;
      } catch (e) { API.clearAuth(); }
    }
    $('#tab-login').addEventListener('click', function () { setMode('login'); });
    $('#tab-register').addEventListener('click', function () { setMode('register'); });
    var guestBtn = $('#auth-guest');
    if (guestBtn) {
      guestBtn.addEventListener('click', function () { API.guestLogin(); redirect(); });
    }
    if (API.mode) API.mode().then(function (m) {
      var el = $('#auth-mode'); if (!el) return;
      el.textContent = m === 'server' ? 'Подключён локальный сервер: аккаунт, герои и записи хранятся на сервере.' : 'Сервер не найден: аккаунт, герои и «Мои записи» сохранятся в этом браузере.';
    });
    var form = $('#auth-form');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      showError('');
      var box = $(mode === 'login' ? '#fields-login' : '#fields-register');
      function fieldVal(name) { var el = box.querySelector('[name="' + name + '"]'); return el ? String(el.value || '') : ''; }
      var login = fieldVal('login').trim();
      var password = fieldVal('password');
      var btn = $('#auth-submit');
      btn.disabled = true; var oldText = btn.textContent; btn.textContent = 'Подождите…';
      try {
        if (mode === 'login') {
          if (!login || !password) throw new Error('Введите логин и пароль.');
          var data = await API.post('/api/login', { login: login, password: password });
          API.setAuth(data.token, data.user);
          toast('С возвращением, ' + data.user.displayName + '!');
          redirect();
        } else {
          var displayName = fieldVal('displayName').trim();
          var email = fieldVal('email').trim();
          var password2 = fieldVal('password2');
          if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(login)) throw new Error('Логин: 3–24 латинских буквы, цифры, точка, дефис или подчёркивание.');
          if (!displayName) throw new Error('Укажите имя для игры.');
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Укажите корректный email.');
          if (password.length < 6) throw new Error('Пароль должен быть не короче 6 символов.');
          if (password !== password2) throw new Error('Пароли не совпадают.');
          var reg = await API.post('/api/register', { login: login, displayName: displayName, email: email, password: password });
          API.setAuth(reg.token, reg.user);
          toast('Аккаунт создан. Добро пожаловать, ' + reg.user.displayName + '!');
          redirect();
        }
      } catch (err) {
        showError(err.message || 'Не удалось выполнить действие.');
      } finally {
        btn.disabled = false; btn.textContent = mode === 'login' ? 'Войти' : 'Создать аккаунт';
      }
    });
    setMode('login');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
