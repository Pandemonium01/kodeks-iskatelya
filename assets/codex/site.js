(function () {
  'use strict';
  var API = window.CX_API;
  var slot = document.getElementById('cx-user-slot');
  if (!API || !slot) return;
  var u = API.user();
  if (u) {
    var isGuest = !!u.guest;
    var label = isGuest ? 'Гость' : (u.displayName || u.login || '?');
    slot.innerHTML = '<a class="cx-user-chip" href="login.html" title="' + (isGuest ? 'Выйти из гостевого режима' : 'Выйти из аккаунта') + '"><span class="cx-avatar"></span><span class="cx-user-name"></span></a>';
    slot.querySelector('.cx-avatar').textContent = label.slice(0, 1).toUpperCase();
    slot.querySelector('.cx-user-name').textContent = label;
    slot.querySelector('.cx-user-chip').addEventListener('click', function (e) {
      e.preventDefault();
      if (!confirm(isGuest ? 'Выйти из гостевого режима?' : 'Выйти из аккаунта ' + label + '?')) return;
      API.post('/api/logout').catch(function () {}).then(function () {
        API.clearAuth();
        location.href = 'login.html';
      });
    });
  } else {
    slot.innerHTML = '<a class="cx-login-link" href="' + API.loginUrl(location.pathname.split('/').pop()) + '">Войти</a>';
  }
})();
