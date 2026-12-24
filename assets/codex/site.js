(function () {
  'use strict';
  var API = window.CX_API;
  var slot = document.getElementById('cx-user-slot');
  if (!API || !slot) return;
  var u = API.user();
  if (u) {
    slot.innerHTML = '<a class="cx-user-chip" href="login.html" title="Выйти из аккаунта"><span class="cx-avatar"></span><span class="cx-user-name"></span></a>';
    slot.querySelector('.cx-avatar').textContent = (u.displayName || u.login || '?').slice(0, 1).toUpperCase();
    slot.querySelector('.cx-user-name').textContent = u.displayName || u.login;
    slot.querySelector('.cx-user-chip').addEventListener('click', function (e) {
      e.preventDefault();
      if (!confirm('Выйти из аккаунта ' + (u.displayName || u.login) + '?')) return;
      API.post('/api/logout').catch(function () {}).then(function () {
        API.clearAuth();
        location.href = 'login.html';
      });
    });
  } else {
    slot.innerHTML = '<a class="cx-login-link" href="' + API.loginUrl(location.pathname.split('/').pop()) + '">Войти</a>';
  }
})();
