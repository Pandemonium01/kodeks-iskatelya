'use strict';
/* Запускает локальный сервер (если ещё не запущен) и публичный туннель Tuna (tuna.am),
   чтобы друзья с других компьютеров могли зайти в комнату через интернет.
   Использование: online.bat  (или node tools/share-online.cjs) */
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const https = require('https');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 3000);
const BASE = 'http://127.0.0.1:' + PORT;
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

function prettyTunaLine(line) {
  return String(line || '')
    .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')
    .replace(/\x1b\][^\x07]*\x07/g, '')
    .trim();
}

function tunaUrlFromText(txt) {
  const re = /https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)*\.tuna\.am\/?/gi;
  const found = String(txt || '').match(re) || [];
  const bad = /^https:\/\/(?:www\.|admin\.|docs\.|api\.|releases\.|status\.|blog\.|help\.)?tuna\.am\/?$/i;
  for (const u of found) { if (!bad.test(u)) return u.replace(/\/+$/, ''); }
  return '';
}

// Ищем публичный адрес в JSON от `tuna tunnel list --json` (структура может меняться между версиями).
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

async function main() {
  let serverProc = null, tunaProc = null, cleaned = false;

  function cleanup(code) {
    if (cleaned) return;
    cleaned = true;
    try { if (tunaProc && !tunaProc.killed) spawnSync('taskkill', ['/pid', String(tunaProc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
    try { if (serverProc && !serverProc.killed) spawnSync('taskkill', ['/pid', String(serverProc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
    if (code != null) process.exit(code);
  }
  process.on('SIGINT', function () { log('\nОстанавливаю туннель и сервер…'); cleanup(0); });
  process.on('SIGBREAK', function () { cleanup(0); });
  process.on('SIGHUP', function () { cleanup(0); });
  process.on('exit', function () { cleanup(null); });

  // 1. Локальный сервер
  let health = await httpJson('GET', BASE + '/api/health');
  if (!(health.json && health.json.ok)) {
    log('Запускаю локальный сервер Кодекса Искателя…');
    serverProc = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: ROOT, stdio: 'inherit' });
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

  // 2. Tuna CLI
  await ensureTuna();
  const hasApiKey = !!(process.env.TUNA_API_KEY);
  let who = spawnSync(TUNA, ['whoami', '--json', '--no-colors'], { encoding: 'utf8', timeout: 15000 });
  if (who.status !== 0 && !hasApiKey) {
    log('');
    log('Для публичной ссылки нужен бесплатный аккаунт Tuna (tuna.am).');
    log('Сейчас откроется браузер — войдите или зарегистрируйтесь и подтвердите вход (это нужно один раз).');
    log('');
    spawnSync(TUNA, ['login'], { stdio: 'inherit', timeout: 300000 });
    who = spawnSync(TUNA, ['whoami', '--json', '--no-colors'], { encoding: 'utf8', timeout: 15000 });
    if (who.status !== 0) {
      throw new Error('Вход в Tuna не выполнен. Запустите online.bat снова и завершите вход в браузере (или задайте переменную TUNA_API_KEY).');
    }
  }

  // 3. Туннель
  log('Запускаю публичный туннель Tuna…');
  let buf = '';
  let printed = 0;
  tunaProc = spawn(TUNA, ['http', String(PORT), '--no-colors', '--log-level', 'info'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  function onData(d) {
    buf += d.toString();
    if (buf.length > 200000) buf = buf.slice(-100000);
    const lines = buf.split(/\r?\n/).map(prettyTunaLine).filter(Boolean);
    for (let i = printed; i < lines.length - 1; i++) {
      const ln = lines[i];
      if (/error|fatal|warn|not logged|unauthorized/i.test(ln)) log('  [tuna] ' + ln.slice(0, 200));
    }
    printed = Math.max(0, lines.length - 1);
  }
  tunaProc.stdout.on('data', onData);
  tunaProc.stderr.on('data', onData);
  let tunaExited = false;
  tunaProc.on('exit', function (code) { tunaExited = true; log('\nТуннель Tuna завершился (код ' + code + ').'); });

  let url = '', deadline = Date.now() + 30000;
  while (Date.now() < deadline && !url && !tunaExited) {
    await sleep(600);
    url = tunaUrlFromText(buf);
    if (!url) url = tunaUrlFromList();
  }
  if (!url) {
    const tail = buf.split(/\r?\n/).map(prettyTunaLine).filter(function (l) { return /error|fatal|fail|unauth|login|session/i.test(l); }).slice(-4);
    throw new Error('Tuna не выдала публичную ссылку.' + (tail.length ? '\n  ' + tail.join('\n  ') : '') + '\nПроверьте интернет и попробуйте снова.');
  }
  if (tunaExited) throw new Error('Туннель Tuna завершился сразу после запуска. Запустите online.bat снова.');

  url = url.replace(/\/+$/, '');
  await httpJson('POST', BASE + '/api/internal/public-url', { url: url });
  const link = url + '/game.html';
  try { spawnSync('clip.exe', [], { input: link }); } catch (e) {}

  log('');
  log('============================================================');
  log('  ПУБЛИЧНАЯ ССЫЛКА ДЛЯ ДРУЗЕЙ (с любого компьютера, через интернет):');
  log('');
  log('    ' + link);
  log('');
  log('  Ссылка скопирована в буфер обмена.');
  log('  Друзья открывают её в браузере, регистрируются (логин/пароль),');
  log('  входят в комнату из списка или по коду приглашения.');
  log('  Пока это окно открыто — стол доступен в интернете. Остановить: Ctrl+C.');
  log('============================================================');
  if (health.json && Array.isArray(health.json.share)) {
    const lan = health.json.share.filter(function (s) { return !s.public && /^http:\/\/\d/.test(s.url) && !/127\.0\.0\.1/.test(s.url); });
    if (lan.length) {
      log('');
      log('Также друзья рядом (та же сеть / Radmin VPN / Hamachi) могут открыть:');
      lan.forEach(function (s) { log('  ' + s.name + ': ' + s.url); });
    }
  }
  log('');
  log('Подсказка: в окне «Игровой стол» в разделе «Пригласить друзей» эта ссылка тоже отображается с кнопкой «копировать».');
  log('');

  // 4. Ждём, пока работает туннель
  await new Promise(function (resolve) {
    const timer = setInterval(function () {
      if (tunaExited) { clearInterval(timer); resolve(); }
    }, 500);
    process.on('SIGINT', function () { clearInterval(timer); resolve(); });
  });
  await httpJson('POST', BASE + '/api/internal/public-url', { url: '' });
  cleanup(0);
}

if (require.main === module) {
  main().catch(function (err) {
    console.error('');
    console.error('Ошибка: ' + (err && err.message ? err.message : err));
    console.error('Если не получается, проверьте интернет или запустите start.bat и попробуйте online.bat ещё раз.');
    process.exit(1);
  });
}

module.exports = { tunaUrlFromText: tunaUrlFromText, tunnelUrlFromJson: tunnelUrlFromJson, prettyTunaLine: prettyTunaLine };
