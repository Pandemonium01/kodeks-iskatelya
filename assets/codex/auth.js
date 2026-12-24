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
    if (!API.online()) {
      var off = $('#auth-offline'); if (off) off.hidden = false;
      $('#auth-submit').disabled = true;
      var guest = $('#auth-guest'); if (guest) guest.textContent = 'Открыть кодекс без входа';
    }
    // Уже вошли — сразу продолжаем.
    if (API.token() && API.online()) {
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
      if (API.online()) guestBtn.textContent = 'Смотреть кодекс без входа';
      guestBtn.addEventListener('click', function () { location.href = 'index.html'; });
    }
    var form = $('#auth-form');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      showError('');
      var f = form.elements;
      var login = (f.login.value || '').trim();
      var password = f.password.value || '';
      if (!API.online()) { showError('Сервер не запущен. Запустите start.bat или node server.js.'); return; }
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
          var displayName = (f.displayName.value || '').trim();
          var email = (f.email.value || '').trim();
          var password2 = f.password2.value || '';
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
        var msg = err.message || 'Не удалось выполнить действие.';
        if (err.status === 404 || err.status === 405 || err.status === 501) msg = 'Это опубликованная версия без сервера: вход и регистрация работают только при локальном запуске (start.bat или node server.js). Кодекс, избранное и «Мои записи» доступны в браузере.';
        showError(msg);
      } finally {
        btn.disabled = false; btn.textContent = mode === 'login' ? 'Войти' : 'Создать аккаунт';
      }
    });
    setMode('login');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
