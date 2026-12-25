'use strict';
/* Запускает локальный сервер (если ещё не запущен) и публичный туннель,
   чтобы друзья с телефона или другого компьютера могли зайти в комнату по ссылке.

   Режимы (аргумент или переменная TUNNEL):
     serveo (по умолчанию) — простой туннель через встроенный SSH Windows, без аккаунтов и загрузок;
     tuna                  — публичный туннель Tuna (tuna.am), нужен бесплатный аккаунт Tuna (вход один раз).

   Использование: online.bat            (простой режим, Serveo)
                  online.bat tuna       (запасной вариант, Tuna) */
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const https = require('https');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 3000);
const BASE = 'http://127.0.0.1:' + PORT;
const PROVIDER = String(process.argv[2] || process.env.TUNNEL || 'serveo').toLowerCase();
const TOOLS_DIR = path.join(process.env.LOCALAPPDATA || os.homedir(), 'MultiTool');
const TUNA_DIR = path.join(TOOLS_DIR, 'tuna');
const TUNA_ZIP_URL = 'https://releases.tuna.am/tuna/latest/tuna_windows_amd64.zip';
// Путь к tuna.exe можно переопределить переменной TUNA_CLI (например, если tuna уже установлен).
const TUNA = process.env.TUNA_CLI || path.join(TUNA_DIR, 'tuna.exe');

function log() { console.log.apply(console, arguments); }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function httpJson(method, url, body) {
  return new Promise(function (resolve) {
    try {
      const u = new URL(url);
      const mod = u.protocol === 'https:' ? https : http;
      const data = body ? JSON.stringify(body) : null;
      const req = mod.request(u, { method: method, timeout: 5000, headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {} }, function (res) {
        let b = '';
        res.on('data', function (d) { b += d; });
        res.on('end', function () { let j = null; try { j = JSON.parse(b); } catch (e) {} resolve({ status: res.statusCode, json: j }); });
      });
      req.on('error', function (e) { resolve({ error: e.message }); });
      req.on('timeout', function () { req.destroy(); resolve({ error: 'timeout' }); });
      if (data) req.write(data);
      req.end();
    } catch (e) { resolve({ error: e.message }); }
  });
}

function download(url, dest, redirects) {
  redirects = redirects || 0;
  return new Promise(function (resolve, reject) {
    if (redirects > 6) return reject(new Error('Слишком много перенаправлений'));
    const req = https.get(url, { timeout: 120000 }, function (res) {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return download(new URL(res.headers.location, url).toString(), dest, redirects + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const f = fs.createWriteStream(dest);
      let got = 0, lastShown = 0;
      res.on('data', function (d) {
        got += d.length;
        const mb = Math.floor(got / 1048576);
        if (mb !== lastShown) { lastShown = mb; process.stdout.write('\r  скачано ' + mb + ' МБ…'); }
      });
      res.pipe(f);
      f.on('finish', function () { f.close(function () { resolve(got); }); });
      f.on('error', reject);
    });
    req.on('error', reject);
    req.on('timeout', function () { req.destroy(new Error('Таймаут загрузки')); });
  });
}

function stripAnsi(s) {
  return String(s || '')
    .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')
    .replace(/\x1b\][^\x07]*\x07/g, '');
}

/* ---------- Serveo (простой режим, без аккаунта) ---------- */
function findSsh() {
  if (process.env.SSH_EXE && fs.existsSync(process.env.SSH_EXE)) return process.env.SSH_EXE;
  const winDir = process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows';
  const candidates = [
    path.join(winDir, 'System32', 'OpenSSH', 'ssh.exe'),
    path.join(winDir, 'Sysnative', 'OpenSSH', 'ssh.exe')
  ];
  for (const c of candidates) { if (fs.existsSync(c)) return c; }
  const probe = spawnSync('ssh', ['-V'], { encoding: 'utf8', timeout: 5000 });
  if (probe.status === 0 || /OpenSSH/i.test(String(probe.stderr || ''))) return 'ssh';
  return '';
}
function serveoUrlFromText(txt) {
  const re = /https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)*\.(?:serveousercontent\.com|serveo\.net)\b/gi;
  const found = stripAnsi(txt).match(re) || [];
  for (const u of found) { if (!/^https:\/\/(?:www\.)?serveo\.net\/?$/i.test(u)) return u.replace(/\/+$/, ''); }
  return '';
}
function serveoArgs() {
  // 127.0.0.1 — обязательно IPv4: локальный сервер слушает 0.0.0.0 (IPv4), а localhost может указывать на ::1.
  return [
    '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=NUL',
    '-o', 'ServerAliveInterval=20', '-o', 'ServerAliveCountMax=3',
    '-o', 'ExitOnForwardFailure=yes', '-o', 'ConnectTimeout=15',
    '-R', '80:127.0.0.1:' + PORT, 'serveo.net'
  ];
}

/* ---------- Tuna (запасной режим) ---------- */
async function ensureTuna() {
  if (fs.existsSync(TUNA) || process.env.TUNA_CLI) return;
  log('Скачиваю tuna CLI (около 10 МБ) с releases.tuna.am …');
  fs.mkdirSync(TUNA_DIR, { recursive: true });
  const zip = path.join(TUNA_DIR, 'tuna.zip');
  try { fs.rmSync(zip, { force: true }); } catch (e) {}
  const size = await download(TUNA_ZIP_URL, zip);
  log('\r  скачано ' + (size / 1048576).toFixed(1) + ' МБ        ');
  const ex = spawnSync('powershell', ['-NoProfile', '-Command', 'Expand-Archive -LiteralPath "' + zip + '" -DestinationPath "' + TUNA_DIR + '" -Force'], { stdio: 'inherit' });
  if (ex.status !== 0 || !fs.existsSync(TUNA)) throw new Error('Не удалось распаковать tuna CLI.');
  try { fs.rmSync(zip, { force: true }); } catch (e) {}
}
function tunaUrlFromText(txt) {
  const re = /https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)*\.tuna\.am\/?/gi;
  const found = String(txt || '').match(re) || [];
  const bad = /^https:\/\/(?:www\.|admin\.|docs\.|api\.|releases\.|status\.|blog\.|help\.)?tuna\.am\/?$/i;
  for (const u of found) { if (!bad.test(u)) return u.replace(/\/+$/, ''); }
  return '';
}
function tunnelUrlFromJson(json) {
  const candidates = [];
  (function walk(o) {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    const vals = Object.keys(o).map(function (k) { return o[k]; });
    const urls = vals.filter(function (v) { return typeof v === 'string'; }).map(tunaUrlFromText).filter(Boolean);
    if (urls.length) {
      const flat = JSON.stringify(o);
      candidates.push({ url: urls[0], score: /(?:127\.0\.0\.1|localhost|:)\s*:?3000\b|"port"\s*:\s*"?3000\b|3000/.test(flat) ? 2 : 1 });
    }
    vals.forEach(walk);
  })(json);
  candidates.sort(function (a, b) { return b.score - a.score; });
  return candidates.length ? candidates[0].url : '';
}
function tunnelUrlFromList() {
  const r = spawnSync(TUNA, ['tunnel', 'list', '--json', '--no-colors'], { encoding: 'utf8', timeout: 8000 });
  if (r.status !== 0) return '';
  const out = (r.stdout || '') + '\n' + (r.stderr || '');
  const direct = tunaUrlFromText(out);
  let json = null;
  try { json = JSON.parse(r.stdout); } catch (e) {}
  return (json && tunnelUrlFromJson(json)) || direct;
}

/* ---------- Общая часть ---------- */
function printShareBanner(url, provider, isReconnect) {
  const link = url.replace(/\/+$/, '') + '/game.html';
  try { spawnSync('clip.exe', [], { input: link }); } catch (e) {}
  log('');
  log('============================================================');
  log(isReconnect ? '  НОВАЯ ССЫЛКА ДЛЯ ДРУЗЕЙ (после переподключения):' : '  ССЫЛКА ДЛЯ ДРУЗЕЙ — откройте с телефона или другого ПК:');
  log('');
  log('    ' + link);
  log('');
  log('  Ссылка скопирована в буфер обмена — отправьте её другу');
  log('  (Telegram, WhatsApp, СМС — как удобно).');
  log('  Другу НИЧЕГО устанавливать не нужно: он открывает ссылку в браузере,');
  log('  регистрируется (логин и пароль) и вводит код приглашения из комнаты.');
  log('  ВАЖНО: ссылка работает ТОЛЬКО пока открыто это окно online.bat.');
  log('  Закрыли окно (или Ctrl+C) — ссылка перестаёт открываться; старые ссылки не действуют.');
  log('  Пока окно открыто — стол доступен в интернете. Остановить: Ctrl+C.');
  log('  Туннель: ' + (provider === 'tuna' ? 'Tuna (tuna.am)' : 'Serveo (без аккаунта)'));
  log('============================================================');
  return link;
}

function printLanLinks(share) {
  if (!Array.isArray(share)) return;
  const lan = share.filter(function (s) { return !s.public && /^http:\/\/\d/.test(s.url) && !/127\.0\.0\.1/.test(s.url); });
  if (!lan.length) return;
  log('');
  log('Если друзья рядом (та же сеть / Radmin VPN / Hamachi), можно открыть и так:');
  lan.forEach(function (s) { log('  ' + s.name + ': ' + s.url); });
}

function checkUrl(url) {
  return new Promise(function (resolve) {
    try {
      const req = https.get(url, { timeout: 8000 }, function (res) { res.resume(); resolve(res.statusCode === 200); });
      req.on('error', function () { resolve(false); });
      req.on('timeout', function () { req.destroy(); resolve(false); });
    } catch (e) { resolve(false); }
  });
}

function clearPublicUrlSync() {
  try { spawnSync('curl.exe', ['-sS', '-m', '2', '-X', 'POST', '-H', 'Content-Type: application/json', '--data-binary', '{"url":""}', BASE + '/api/internal/public-url'], { stdio: 'ignore', timeout: 3000 }); } catch (e) {}
}

async function main() {
  let serverProc = null, tunProc = null, cleaned = false, stopping = false, reconnecting = false, published = false, keepTimer = null, currentUrl = '';

  function killTree(proc) {
    if (!proc || proc.killed) return;
    try { spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
  }
  function cleanup(code) {
    if (cleaned) return;
    cleaned = true;
    stopping = true;
    if (keepTimer) { clearInterval(keepTimer); keepTimer = null; }
    try { if (published) clearPublicUrlSync(); } catch (e) {}
    killTree(tunProc);
    killTree(serverProc);
    if (code != null) process.exit(code);
  }
  process.on('SIGINT', function () { log('\nОстанавливаю туннель и сервер…'); cleanup(0); });
  process.on('SIGBREAK', function () { cleanup(0); });
  process.on('SIGHUP', function () { cleanup(0); });
  process.on('exit', function () { if (published) clearPublicUrlSync(); killTree(tunProc); killTree(serverProc); });

  // 1. Локальный сервер
  let health = await httpJson('GET', BASE + '/api/health');
  if (!(health.json && health.json.ok)) {
    log('Запускаю локальный сервер Кодекса Искателя…');
    serverProc = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: ROOT, stdio: 'inherit', windowsHide: true });
    let ok = false;
    for (let i = 0; i < 30; i++) {
      await sleep(300);
      health = await httpJson('GET', BASE + '/api/health');
      if (health.json && health.json.ok) { ok = true; break; }
    }
    if (!ok) throw new Error('Локальный сервер не запустился. Проверьте, не занят ли порт ' + PORT + '.');
  } else {
    log('Локальный сервер уже запущен (http://127.0.0.1:' + PORT + '/).');
  }

  async function publish(url, isReconnect) {
    published = true;
    currentUrl = url;
    await httpJson('POST', BASE + '/api/internal/public-url', { url: url });
    let reachable = false;
    for (let i = 0; i < 3 && !reachable; i++) { await sleep(700); reachable = await checkUrl(url + '/api/health'); }
    if (!reachable) {
      log('');
      log('ВНИМАНИЕ: публичная ссылка не открывается с этого компьютера (проверка не прошла).');
      log('Возможно, туннель недоступен в вашей сети. Подождите переподключения или попробуйте: online.bat tuna');
    }
    if (keepTimer) clearInterval(keepTimer);
    keepTimer = setInterval(function () { if (published && currentUrl && !stopping) httpJson('POST', BASE + '/api/internal/public-url', { url: currentUrl }); }, 15000);
    if (keepTimer.unref) keepTimer.unref();
    printShareBanner(url, PROVIDER, isReconnect);
    const h = await httpJson('GET', BASE + '/api/health');
    if (h.json) printLanLinks(h.json.share);
    log('');
    log('Подсказка: эта же ссылка показана в окне «Игровой стол» в блоке «Пригласить друзей» с кнопкой «копировать».');
    log('');
  }

  /* ================= Serveo (простой режим, по умолчанию) ================= */
  if (PROVIDER !== 'tuna') {
    const ssh = findSsh();
    if (!ssh) {
      throw new Error('Не найден встроенный SSH-клиент Windows (ssh.exe). Включите компонент «Клиент OpenSSH» в параметрах Windows или запустите «online.bat tuna».');
    }
    const startServeo = async function () {
      const proc = spawn(ssh, serveoArgs(), { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      tunProc = proc;
      let buf = '', url = '', ended = false;
      proc.stdout.on('data', function (d) { buf += d.toString(); });
      proc.stderr.on('data', function (d) { buf += d.toString(); });
      proc.on('exit', function (code) {
        ended = true;
        if (!published || stopping) return;
        if (proc !== tunProc) return;
        published = false;
        onTunnelExit(code);
      });
      const deadline = Date.now() + 25000;
      while (Date.now() < deadline && !url) {
        await sleep(350);
        url = serveoUrlFromText(buf);
        if (ended) break;
      }
      if (!url) {
        const tail = stripAnsi(buf).split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean).slice(-3).join(' | ');
        try { killTree(proc); } catch (e) {}
        throw new Error('Serveo не выдал публичную ссылку.' + (tail ? ' (' + tail.slice(0, 200) + ')' : '') + ' Проверьте интернет или запустите «online.bat tuna».');
      }
      return url;
    };
    async function onTunnelExit(code) {
      if (stopping || reconnecting) return;
      reconnecting = true;
      log('');
      log('Туннель Serveo прервался' + (code ? ' (код ' + code + ')' : '') + '. Переподключаюсь…');
      await httpJson('POST', BASE + '/api/internal/public-url', { url: '' });
      let ok = false;
      for (let i = 0; i < 10 && !stopping; i++) {
        await sleep(1500 + i * 1000);
        try {
          const url = await startServeo();
          await publish(url, true);
          ok = true;
          break;
        } catch (e) {
          log('  попытка ' + (i + 1) + ' не удалась: ' + String(e.message || e).slice(0, 160));
        }
      }
      if (!ok && !stopping) {
        log('');
        log('Не удалось восстановить туннель автоматически. Закройте окно и запустите online.bat снова.');
        log('Если Serveo недоступен, попробуйте запасной вариант: online.bat tuna');
      }
      reconnecting = false;
    }

    log('Запускаю простой туннель Serveo (без регистрации, аккаунтов и загрузок)…');
    const url = await startServeo();
    await publish(url, false);
    await new Promise(function () {}); // работаем, пока открыто окно
    return;
  }

  /* ================= Tuna (запасной режим) ================= */
  await ensureTuna();
  const hasApiKey = !!(process.env.TUNA_API_KEY);
  let who = spawnSync(TUNA, ['whoami', '--json', '--no-colors'], { encoding: 'utf8', timeout: 15000 });
  if (who.status !== 0 && !hasApiKey) {
    log('');
    log('Для публичной ссылки через Tuna нужен бесплатный аккаунт Tuna (tuna.am).');
    log('Сейчас откроется браузер — войдите или зарегистрируйтесь и подтвердите вход (это нужно один раз).');
    log('');
    spawnSync(TUNA, ['login'], { stdio: 'inherit', timeout: 300000 });
    who = spawnSync(TUNA, ['whoami', '--json', '--no-colors'], { encoding: 'utf8', timeout: 15000 });
    if (who.status !== 0) {
      throw new Error('Вход в Tuna не выполнен. Запустите online.bat снова и завершите вход в браузере (или задайте переменную TUNA_API_KEY). Простой вариант без аккаунта — online.bat без аргументов.');
    }
  }

  log('Запускаю публичный туннель Tuna…');
  let buf = '';
  let tunaExited = false;
  const tunaMain = spawn(TUNA, ['http', String(PORT), '--no-colors', '--log-level', 'info'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  tunProc = tunaMain;
  tunaMain.stdout.on('data', function (d) { buf += d.toString(); });
  tunaMain.stderr.on('data', function (d) { buf += d.toString(); });
  tunaMain.on('exit', function (code) {
    tunaExited = true;
    if (!published || stopping) return;
    published = false;
    log('');
    log('Туннель Tuna завершился (код ' + code + '). Публичная ссылка больше не работает.');
    log('Если связь оборвалась, запустите online.bat tuna снова (или простой online.bat без аргументов).');
    httpJson('POST', BASE + '/api/internal/public-url', { url: '' });
  });

  let url = '';
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline && !url && !tunaExited) {
    await sleep(600);
    url = tunaUrlFromText(stripAnsi(buf));
    if (!url) url = tunnelUrlFromList();
  }
  if (!url) {
    const tail = stripAnsi(buf).split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return /error|fatal|fail|unauth|login|session/i.test(l); }).slice(-4);
    throw new Error('Tuna не выдала публичную ссылку.' + (tail.length ? ' ' + tail.join(' | ').slice(0, 200) : ''));
  }
  if (tunaExited) throw new Error('Туннель Tuna завершился сразу после запуска. Запустите online.bat снова.');
  await publish(url.replace(/\/+$/, ''), false);
  await new Promise(function () {});
}

if (require.main === module) {
  main().catch(function (err) {
    console.error('');
    console.error('Ошибка: ' + (err && err.message ? err.message : err));
    console.error('Если не получается, проверьте интернет или запустите start.bat и попробуйте online.bat ещё раз.');
    process.exit(1);
  });
}

module.exports = { serveoUrlFromText: serveoUrlFromText, tunaUrlFromText: tunaUrlFromText, tunnelUrlFromJson: tunnelUrlFromJson, stripAnsi: stripAnsi };
