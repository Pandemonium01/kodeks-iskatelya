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

/* Мобильное меню сайта: кнопка-бургер для верхней навигации */
(function () {
  'use strict';
  function initTopMenu() {
    var inner = document.querySelector('.cx-top-inner');
    if (!inner) return;
    var nav = inner.querySelector('.cx-nav');
    if (!nav || document.getElementById('cx-burger')) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'cx-burger';
    btn.setAttribute('aria-label', 'Открыть меню');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '<span></span><span></span><span></span>';
    inner.appendChild(btn);
    function setOpen(open) {
      inner.classList.toggle('cx-nav-open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
    }
    btn.addEventListener('click', function (e) { e.stopPropagation(); setOpen(!inner.classList.contains('cx-nav-open')); });
    nav.addEventListener('click', function (e) { if (e.target && e.target.closest && e.target.closest('a')) setOpen(false); });
    document.addEventListener('click', function (e) { if (!inner.contains(e.target)) setOpen(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initTopMenu); else initTopMenu();
})();
