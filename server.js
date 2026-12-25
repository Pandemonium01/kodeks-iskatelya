'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const CXLoot = require(path.join(__dirname, 'assets', 'codex', 'loot.js'));
const CXRules = require(path.join(__dirname, 'assets', 'codex', 'rules.js'));

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
// По умолчанию слушаем все интерфейсы, чтобы к столу могли подключаться друзья
// с других компьютеров (локальная сеть, Radmin VPN, Hamachi). Только этот ПК: HOST=127.0.0.1.
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.join(ROOT, 'server-data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const MAX_BODY = 1024 * 1024;
const SESSION_DAYS = 30;
const ROOM_MAX = 8; // человек в комнате: мастер + 7 игроков

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8'
};

// ---------- База данных (простой JSON-файл) ----------
let db = { users: [], sessions: {}, content: [], characters: [], campaigns: [] };
function loadDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try { db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))); } catch (e) { console.error('Не удалось прочитать db.json:', e.message); }
  }
  for (const k of ['users', 'content', 'characters', 'campaigns']) if (!Array.isArray(db[k])) db[k] = [];
  if (!db.sessions || typeof db.sessions !== 'object') db.sessions = {};
}
let saveTimer = null;
function saveDb() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(function () {
    try { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 1), 'utf8'); } catch (e) { console.error('Не удалось сохранить db.json:', e.message); }
  }, 80);
}
loadDb();

function uid(prefix) { return prefix + '_' + crypto.randomBytes(8).toString('hex'); }
function now() { return Date.now(); }
function hashPassword(password, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}
function verifyPassword(password, salt, hash) {
  try {
    const calc = crypto.scryptSync(String(password), salt, 64);
    const known = Buffer.from(hash, 'hex');
    return calc.length === known.length && crypto.timingSafeEqual(calc, known);
  } catch (e) { return false; }
}
function publicUser(u) {
  if (!u) return null;
  return { id: u.id, login: u.login, name: u.displayName || u.login, displayName: u.displayName, email: u.email || '', role: u.role || 'player', createdAt: u.createdAt };
}
function isAdmin(u) { return u && u.role === 'admin'; }

function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}
function userByToken(token) {
  if (!token) return null;
  const sess = db.sessions[token];
  if (!sess) return null;
  if (now() - sess.createdAt > SESSION_DAYS * 86400000) { delete db.sessions[token]; saveDb(); return null; }
  return db.users.find(function (u) { return u.id === sess.userId; }) || null;
}
function authUser(req) { return userByToken(bearer(req)); }
function createSession(userId) {
  const token = crypto.randomBytes(28).toString('hex');
  db.sessions[token] = { userId: userId, createdAt: now() };
  saveDb();
  return token;
}

// ---------- HTTP-утилиты ----------
function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function readJson(req) {
  return new Promise(function (resolve, reject) {
    let size = 0; const chunks = [];
    req.on('data', function (c) { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error('Слишком большой запрос'), { status: 413 })); req.destroy(); return; } chunks.push(c); });
    req.on('end', function () { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(Object.assign(new Error('Некорректный JSON'), { status: 400 })); } });
    req.on('error', reject);
  });
}
function cleanText(v, max) { return String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max || 200); }
function validLogin(s) { return /^[a-zA-Z0-9_.-]{3,24}$/.test(s); }
function validEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s); }

// ---------- Статика ----------
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.resolve(ROOT, '.' + rel);
  if (!file.startsWith(ROOT + path.sep) && file !== ROOT) { res.writeHead(403); res.end('Forbidden'); return; }
  // Не отдаём служебные файлы сервера.
  const base = path.basename(file);
  if (base === 'db.json' || base === 'server.js' || rel.startsWith('/server-data')) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(file, function (err, st) {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Не найдено'); return; }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const size = st.size;
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m) {
        let start = m[1] === '' ? null : parseInt(m[1], 10);
        let end = m[2] === '' ? null : parseInt(m[2], 10);
        if (start === null && end !== null) { start = Math.max(0, size - end); end = size - 1; }
        if (start === null) start = 0;
        if (end === null || end >= size) end = size - 1;
        if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }); res.end(); return; }
        res.writeHead(206, { 'Content-Type': type, 'Content-Range': 'bytes ' + start + '-' + end + '/' + size, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Cache-Control': 'no-cache' });
        fs.createReadStream(file, { start: start, end: end }).pipe(res);
        return;
      }
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

// ---------- WebSocket (RFC 6455, без зависимостей) ----------
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function wsAccept(key) { return crypto.createHash('sha1').update(key + WS_GUID).digest('base64'); }

class WSConn {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.frags = [];
    this.fragOp = 0;
    this.open = true;
    this.user = null;
    this.roomId = null;
    this.alive = true;
    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('close', () => this.close());
    socket.on('error', () => this.close());
  }
  sendRaw(text) {
    if (!this.open) return;
    try {
      const payload = Buffer.from(String(text), 'utf8');
      let header;
      if (payload.length < 126) { header = Buffer.from([0x81, payload.length]); }
      else if (payload.length < 65536) { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 126; header.writeUInt16BE(payload.length, 2); }
      else { header = Buffer.alloc(10); header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(payload.length), 2); }
      this.socket.write(Buffer.concat([header, payload]));
    } catch (e) { this.close(); }
  }
  send(obj) { this.sendRaw(JSON.stringify(obj)); }
  pong(payload) {
    if (!this.open) return;
    try {
      const p = payload || Buffer.alloc(0);
      if (p.length > 125) return;
      const header = Buffer.from([0x8A, p.length]);
      this.socket.write(Buffer.concat([header, p]));
    } catch (e) {}
  }
  close(code, reason) {
    if (!this.open) return;
    this.open = false;
    try {
      const body = Buffer.from(reason || '', 'utf8');
      const header = Buffer.from([0x88, Math.min(125, body.length)]);
      this.socket.write(Buffer.concat([header, body.subarray(0, 125)]));
    } catch (e) {}
    try { this.socket.end(); } catch (e) {}
  }
  onData(chunk) {
    this.alive = true;
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0], b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0F;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7F;
      let offset = 2;
      if (len === 126) { if (this.buffer.length < 4) return; len = this.buffer.readUInt16BE(2); offset = 4; }
      else if (len === 127) { if (this.buffer.length < 10) return; const big = this.buffer.readBigUInt64BE(2); if (big > BigInt(2 * 1024 * 1024)) { this.close(1009, 'too big'); return; } len = Number(big); offset = 10; }
      if (this.buffer.length < offset + (masked ? 4 : 0) + len) return;
      let payload;
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4); offset += 4;
        payload = Buffer.alloc(len);
        for (let i = 0; i < len; i++) payload[i] = this.buffer[offset + i] ^ mask[i % 4];
      } else {
        payload = this.buffer.subarray(offset, offset + len);
      }
      this.buffer = this.buffer.subarray(offset + len);
      if (opcode === 0x8) { this.close(1000); return; }
      if (opcode === 0x9) { this.pong(payload); continue; }
      if (opcode === 0xA) { continue; }
      if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
        if (opcode === 0x0) { this.frags.push(payload); }
        else { this.frags = [payload]; this.fragOp = opcode; }
        if (fin) {
          const full = Buffer.concat(this.frags);
          this.frags = [];
          if (this.fragOp === 0x1) this.onMessage(full.toString('utf8'));
        }
      }
    }
  }
  onMessage(text) {
    let msg;
    try { msg = JSON.parse(text); } catch (e) { return; }
    if (!msg || typeof msg.type !== 'string') return;
    try { handleWs(this, msg); } catch (e) { this.send({ type: 'error', message: e.message || 'Ошибка сервера' }); }
  }
}

const wsClients = new Set();
const rooms = new Map();

function broadcastRoom(roomId) {
  const room = rooms.get(roomId); if (!room) return;
  const viewers = Array.from(wsClients).filter(function (c) { return c.roomId === roomId && c.open; });
  const stateMsg = { type: 'room_state', room: roomState(room, null) };
  viewers.forEach(function (c) { c.send(Object.assign({}, stateMsg, { room: roomState(room, c.user) })); });
}
function roomState(room, user) {
  return {
    id: room.id, name: room.name, system: room.system, gmId: room.gmId || null, gmName: room.gmName || 'Мастер',
    isOpen: !!room.isOpen, inviteCode: room.inviteCode, maxMembers: ROOM_MAX, members: room.members.map(function (m) { return { id: m.id, name: m.name, role: m.role, online: m.online }; }),
    log: room.log.slice(-80), turn: room.turn, round: room.round, combat: room.combat, notes: room.notes || '', location: room.location || '', inventories: room.inventories || {}, characters: room.characters || {}, customMonsters: room.customMonsters || [], updatedAt: room.updatedAt
  };
}

// Добыча за убийство: предмет падает в инвентарь героя-победителя (не игрока).
function grantLoot(room, heroId, enemyName) {
  if (!heroId || !charactersOf(room)[heroId]) return null;
  const list = invListOf(room, heroId);
  invNormSlots(list);
  if (list.length >= INV_SLOTS) return null;
  const slot = nextFreeSlot(list);
  if (slot < 0) return null;
  const drop = CXLoot.roll();
  const item = { id: uid('it'), name: drop.name, rarity: drop.rarity, desc: drop.desc || '', from: cleanText(enemyName, 60), t: now(), slot: slot };
  list.push(item);
  return item;
}

// ---------- Инвентари игроков (редактирует мастер) и свои монстры ----------
const INV_RARITIES = ['обычный', 'необычный', 'редкий', 'очень редкий', 'легендарный', 'артефакт'];
function normRarity(v) { const s = cleanText(v || '', 20).toLowerCase(); return INV_RARITIES.indexOf(s) >= 0 ? s : 'обычный'; }
function invListOf(room, userId) {
  if (!room.inventories || typeof room.inventories !== 'object') room.inventories = {};
  if (!Array.isArray(room.inventories[userId])) room.inventories[userId] = [];
  return room.inventories[userId];
}
const INV_SLOTS = 36;
function invNormSlots(list) {
  const used = {};
  for (let i = 0; i < list.length; i++) {
    const it = list[i]; if (!it || typeof it !== 'object') continue;
    const sl = typeof it.slot === 'number' ? it.slot : -1;
    if (sl >= 0 && sl < INV_SLOTS && Math.floor(sl) === sl && !used[sl]) used[sl] = true;
    else delete it.slot;
  }
  for (let i = 0; i < list.length; i++) {
    const it = list[i]; if (!it || typeof it !== 'object' || typeof it.slot === 'number') continue;
    for (let k = 0; k < INV_SLOTS; k++) { if (!used[k]) { it.slot = k; used[k] = true; break; } }
  }
  return list;
}
function nextFreeSlot(list) {
  const used = {}; list.forEach(function (it) { if (it && typeof it.slot === 'number') used[it.slot] = true; });
  for (let k = 0; k < INV_SLOTS; k++) if (!used[k]) return k;
  return -1;
}
function starterInventory() {
  const kit = (CXLoot && typeof CXLoot.startingKit === 'function') ? CXLoot.startingKit() : [];
  return kit.map(function (k, i) { return { id: uid('it'), name: k.name, rarity: k.rarity || 'обычный', desc: k.desc || '', from: 'Начальное снаряжение', t: now(), slot: i }; });
}
function charactersOf(room) {
  if (!room.characters || typeof room.characters !== 'object') room.characters = {};
  return room.characters;
}
function sgnNum(n) { n = parseInt(n, 10) || 0; return (n >= 0 ? '+' : '') + n; }
function cleanMonsterFields(b) {
  const name = cleanText(b.name, 40);
  if (name.length < 2) return { error: 'Название монстра — минимум 2 символа.' };
  const hp = Math.max(1, Math.min(999, parseInt(b.hp, 10) || 10));
  const acN = parseInt(b.ac, 10);
  const ac = isFinite(acN) && acN > 0 ? Math.max(1, Math.min(40, acN)) : null;
  const imN = parseInt(b.initMod, 10);
  const initMod = isFinite(imN) ? Math.max(-10, Math.min(20, imN)) : 0;
  return { name: name, hp: hp, ac: ac, initMod: initMod };
}

function addLog(room, kind, text, by) {
  room.log.push({ id: uid('l'), t: now(), kind: kind, by: by || '', text: String(text).slice(0, 500) });
  if (room.log.length > 160) room.log = room.log.slice(-160);
  room.updatedAt = now();
}

function ensureRoomMember(conn, roomId) {
  if (!conn.user) throw new Error('Нужно войти в аккаунт');
  const room = rooms.get(roomId); if (!room) throw new Error('Комната не найдена');
  const m = room.members.find(function (x) { return x.id === conn.user.id; });
  if (!m) throw new Error('Вы не в этой комнате');
  return { room: room, member: m };
}
function cleanRoomName(v) { return cleanText(v, 40) || 'Новая кампания'; }

function rollDiceExpr(expr) {
  // Поддержка простых выражений: 2d6+3, d20, 1d20-2, 4d6
  const s = String(expr || '').toLowerCase().replace(/\s+/g, '');
  const m = /^(\d{0,2})d(\d{1,3})([+-]\d{1,3})?$/.exec(s);
  if (!m) return null;
  let n = m[1] === '' ? 1 : parseInt(m[1], 10);
  const sides = parseInt(m[2], 10);
  if (!n || n > 50 || !sides || sides > 1000) return null;
  const mod = m[3] ? parseInt(m[3], 10) : 0;
  const rolls = []; for (let i = 0; i < n; i++) rolls.push(1 + Math.floor(Math.random() * sides));
  const total = rolls.reduce(function (a, b) { return a + b; }, 0) + mod;
  return { expr: n + 'd' + sides + (mod >= 0 ? '+' + mod : mod), rolls: rolls, mod: mod, total: total, sides: sides };
}

function handleWs(conn, msg) {
  if (msg.type === 'auth') {
    const u = userByToken(msg.token);
    conn.user = u ? publicUser(u) : null;
    if (u && msg.roomId) joinRoom(conn, msg.roomId);
    conn.send({ type: 'auth_ok', user: conn.user, rooms: publicRoomList() });
    return;
  }
  if (msg.type === 'room_list') { conn.send({ type: 'room_list', rooms: publicRoomList() }); return; }
  if (!conn.user) { conn.send({ type: 'error', message: 'Нужно войти в аккаунт' }); return; }
  switch (msg.type) {
    case 'ping': conn.send({ type: 'pong' }); break;
    case 'create_room': {
      const id = uid('room').slice(5, 13);
      const room = {
        id: id, name: cleanRoomName(msg.name), system: cleanText(msg.system || 'D&D 5e', 20), gmId: conn.user.id, gmName: conn.user.name,
        isOpen: msg.isOpen !== false, inviteCode: crypto.randomBytes(3).toString('hex').toUpperCase(),
        members: [{ id: conn.user.id, name: conn.user.name, role: 'gm', online: false }],
        log: [], turn: null, round: 0, combat: [], notes: '', location: '', inventories: {}, characters: {}, customMonsters: [], createdAt: now(), updatedAt: now()
      };
      rooms.set(id, room);
      joinRoom(conn, id);
      addLog(room, 'system', conn.user.name + ' создаёт комнату «' + room.name + '».', conn.user.name);
      broadcastRoom(id);
      conn.send({ type: 'room_created', roomId: id });
      break;
    }
    case 'join_room': joinRoom(conn, String(msg.roomId || '').trim(), msg.inviteCode || ''); break;
    case 'leave_room': if (conn.roomId) leaveRoom(conn); break;
    case 'room_list': conn.send({ type: 'room_list', rooms: publicRoomList() }); break;
    case 'chat': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      const text = cleanText(msg.text, 400); if (!text) return;
      addLog(ctx.room, 'chat', text, conn.user.name);
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'dice': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      const r = rollDiceExpr(msg.expr);
      if (!r) { conn.send({ type: 'error', message: 'Формат броска: 2d6+3' }); return; }
      const text = conn.user.name + ' бросает ' + r.expr + ': ' + r.rolls.join(' + ') + (r.mod ? (r.mod > 0 ? ' + ' + r.mod : ' ' + r.mod) : '') + ' = ' + r.total;
      addLog(ctx.room, 'dice', text, conn.user.name);
      ctx.room.lastRoll = r;
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'combat_add': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      const name = cleanText(msg.name, 40); if (!name) return;
      const heroId = cleanText(msg.heroId || '', 64);
      if (ctx.member.role !== 'gm' && !heroId) { conn.send({ type: 'error', message: 'Только мастер может добавлять монстров и бойцов; вы можете добавить своего героя.' }); return; }
      let ownHero = null;
      if (heroId) {
        if (!/^[a-zA-Z0-9_-]{3,64}$/.test(heroId)) { conn.send({ type: 'error', message: 'Некорректный герой.' }); return; }
        ownHero = db.characters.find(function (c) { return c.id === heroId && c.userId === ctx.member.id; }) || null;
        if (ctx.member.role !== 'gm' && !ownHero) { conn.send({ type: 'error', message: 'Можно добавить только своего сохранённого героя.' }); return; }
        if (ctx.room.combat.some(function (x) { return x.heroId === heroId; })) { conn.send({ type: 'error', message: 'Этот герой уже добавлен в бой.' }); return; }
        const chars0 = charactersOf(ctx.room);
        if (chars0[heroId] && chars0[heroId].ownerId !== ctx.member.id && ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Этот герой уже принадлежит другому игроку.' }); return; }
      }
      const hp = Math.max(1, Math.min(999, parseInt(msg.hp, 10) || 10));
      const init = parseInt(msg.init, 10);
      const acN = parseInt(msg.ac, 10);
      const ac = isFinite(acN) && acN > 0 ? Math.max(1, Math.min(40, acN)) : null;
      const imN = parseInt(msg.initMod, 10);
      const initMod = isFinite(imN) ? Math.max(-10, Math.min(20, imN)) : 0;
      const combatant = { id: uid('c'), name: name, hp: hp, maxHp: hp, ac: ac, initMod: initMod, init: isFinite(init) ? init : null, active: false };
      if (heroId) {
        const chars = charactersOf(ctx.room);
        const heroName = cleanText(msg.heroName || (ownHero && ownHero.name) || name, 40) || name;
        const hSkills = CXRules.splitList(ownHero && ownHero.skills ? ownHero.skills : (msg.heroSkills || ''));
        const hSpells = CXRules.splitList(ownHero && ownHero.spells ? ownHero.spells : (msg.heroSpells || ''));
        const hAbil = CXRules.normAbilities(ownHero && ownHero.abilities ? ownHero.abilities : (msg.heroAbilities || null));
        if (!chars[heroId]) {
          chars[heroId] = { id: heroId, name: heroName, ownerId: ctx.member.id, ownerName: ctx.member.name, cls: cleanText(msg.heroCls || (ownHero && ownHero.cls) || '', 40), level: parseInt(msg.heroLevel, 10) || parseInt(ownHero && ownHero.level, 10) || 1, maxHp: hp, ac: ac };
          if (!ctx.room.inventories || typeof ctx.room.inventories !== 'object') ctx.room.inventories = {};
          if (!Array.isArray(ctx.room.inventories[heroId])) {
            ctx.room.inventories[heroId] = starterInventory();
            addLog(ctx.room, 'system', heroName + ' получает начальное снаряжение (' + ctx.room.inventories[heroId].length + ' предм.).', ctx.member.name);
          }
        }
        chars[heroId].abilities = hAbil; chars[heroId].skills = hSkills; chars[heroId].spells = hSpells;
        chars[heroId].maxHp = hp; chars[heroId].ac = ac;
        combatant.heroId = heroId; combatant.ownerId = ctx.member.id;
      }
      ctx.room.combat.push(combatant);
      if (ctx.room.combat.length === 1 && ctx.room.turn === null) ctx.room.turn = combatant.id;
      addLog(ctx.room, 'system', conn.user.name + (heroId ? ' добавляет в бой своего героя: ' : ' добавляет в бой: ') + name + ' (HP ' + hp + (ac ? ', КД ' + ac : '') + ').', conn.user.name);
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'combat_edit': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может изменять бой.' }); return; }
      const c = ctx.room.combat.find(function (x) { return x.id === msg.id; }); if (!c) return;
      const nm = cleanText(msg.name, 40); if (nm) c.name = nm;
      if (msg.maxHp != null) { const mh = Math.max(1, Math.min(999, parseInt(msg.maxHp, 10) || c.maxHp)); c.maxHp = mh; if (c.hp > mh) c.hp = mh; }
      if (msg.hp != null) { const h = parseInt(msg.hp, 10); if (isFinite(h)) c.hp = Math.max(0, Math.min(c.maxHp, h)); }
      if (msg.ac !== undefined) { const a = parseInt(msg.ac, 10); c.ac = isFinite(a) && a > 0 ? Math.max(1, Math.min(40, a)) : null; }
      if (msg.initMod !== undefined) { const im = parseInt(msg.initMod, 10); c.initMod = isFinite(im) ? Math.max(-10, Math.min(20, im)) : 0; }
      addLog(ctx.room, 'system', conn.user.name + ' меняет характеристики бойца ' + c.name + ' (HP ' + c.hp + '/' + c.maxHp + (c.ac ? ', КД ' + c.ac : '') + ', иниц. ' + sgnNum(c.initMod) + ').', conn.user.name);
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'combat_remove': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может изменять бой.' }); return; }
      ctx.room.combat = ctx.room.combat.filter(function (c) { return c.id !== msg.id; });
      if (ctx.room.turn === msg.id) ctx.room.turn = ctx.room.combat[0] ? ctx.room.combat[0].id : null;
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'combat_damage': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может изменять бой.' }); return; }
      const c = ctx.room.combat.find(function (x) { return x.id === msg.id; }); if (!c) return;
      let dmg = Math.max(0, Math.min(999, parseInt(msg.amount, 10) || 0));
      let blocked = 0;
      if (c.heroId && dmg > 0) { const blk = CXRules.heroBlock(ctx.room, c.heroId); if (blk > 0) { blocked = Math.min(blk, dmg); dmg = Math.max(0, dmg - blocked); } }
      const wasAlive = c.hp > 0;
      c.hp = Math.max(0, c.hp - dmg);
      addLog(ctx.room, 'combat', conn.user.name + ': ' + c.name + ' получает ' + dmg + ' урона' + (blocked ? ' (блок поглотил ' + blocked + ')' : '') + ' (осталось HP ' + c.hp + ').', conn.user.name);
      if (wasAlive && c.hp === 0 && !c.looted) {
        c.looted = true;
        if (!c.heroId) {
          const chars = charactersOf(ctx.room);
          const by = msg.by ? ctx.room.combat.find(function (x) { return x.id === msg.by; }) : null;
          const tc = (!by && ctx.room.turn) ? ctx.room.combat.find(function (x) { return x.id === ctx.room.turn; }) : null;
          const attacker = (by && by.heroId) ? by : ((tc && tc.heroId) ? tc : null);
          const killer = (attacker && chars[attacker.heroId]) ? attacker.heroId : null;
          if (killer) {
            const heroName = chars[killer].name;
            const drop = grantLoot(ctx.room, killer, c.name);
            if (drop) addLog(ctx.room, 'loot', heroName + ' добивает ' + c.name + ' и получает добычу: ' + drop.name + ' (' + drop.rarity + ').', heroName);
            else addLog(ctx.room, 'system', 'Инвентарь ' + heroName + ' полон (36 клеток) — добыча потеряна.', heroName);
          } else {
            addLog(ctx.room, 'system', c.name + ' побеждён, но герой-победитель не выбран — добыча потеряна.', conn.user.name);
          }
        }
      }
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'inventory_drop': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может редактировать инвентари персонажей' }); return; }
      const hero = charactersOf(ctx.room)[String(msg.userId || '')];
      if (!hero) { conn.send({ type: 'error', message: 'Персонаж не найден' }); return; }
      const before = invListOf(ctx.room, hero.id);
      const after = before.filter(function (x) { return x.id !== msg.id; });
      if (after.length !== before.length) {
        invNormSlots(after);
        ctx.room.inventories[hero.id] = after;
        addLog(ctx.room, 'system', conn.user.name + ' убирает предмет из инвентаря ' + hero.name + '.', conn.user.name);
        broadcastRoom(ctx.room.id);
      }
      break;
    }
    case 'inventory_give': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может редактировать инвентари персонажей' }); return; }
      const hero = charactersOf(ctx.room)[String(msg.userId || '')];
      if (!hero) { conn.send({ type: 'error', message: 'Персонаж не найден' }); return; }
      const iname = cleanText(msg.name, 60);
      if (iname.length < 2) { conn.send({ type: 'error', message: 'Название предмета — минимум 2 символа.' }); return; }
      const list = invListOf(ctx.room, hero.id);
      invNormSlots(list);
      const slot = nextFreeSlot(list);
      if (slot < 0) { conn.send({ type: 'error', message: 'Инвентарь персонажа заполнен (36 клеток).' }); return; }
      const item = { id: uid('it'), name: iname, rarity: normRarity(msg.rarity), desc: cleanText(msg.desc || '', 200), from: 'Мастер', t: now(), slot: slot };
      list.push(item);
      addLog(ctx.room, 'loot', conn.user.name + ' выдаёт персонажу ' + hero.name + ' предмет: ' + item.name + ' (' + item.rarity + ').', conn.user.name);
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'inventory_edit': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может редактировать инвентари персонажей' }); return; }
      const hero = charactersOf(ctx.room)[String(msg.userId || '')];
      if (!hero) { conn.send({ type: 'error', message: 'Персонаж не найден' }); return; }
      const item = invListOf(ctx.room, hero.id).find(function (x) { return x.id === msg.id; });
      if (!item) { conn.send({ type: 'error', message: 'Предмет не найден' }); return; }
      const iname = cleanText(msg.name, 60);
      if (iname.length < 2) { conn.send({ type: 'error', message: 'Название предмета — минимум 2 символа.' }); return; }
      item.name = iname;
      if (msg.rarity !== undefined) item.rarity = normRarity(msg.rarity);
      if (msg.desc !== undefined) item.desc = cleanText(msg.desc || '', 200);
      addLog(ctx.room, 'loot', conn.user.name + ' меняет предмет в инвентаре ' + hero.name + ': ' + item.name + ' (' + item.rarity + ').', conn.user.name);
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'inventory_move': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может редактировать инвентари персонажей' }); return; }
      const hero = charactersOf(ctx.room)[String(msg.userId || '')];
      if (!hero) { conn.send({ type: 'error', message: 'Персонаж не найден' }); return; }
      const list = invListOf(ctx.room, hero.id);
      invNormSlots(list);
      const item = list.find(function (x) { return x.id === msg.id; });
      if (!item) { conn.send({ type: 'error', message: 'Предмет не найден' }); return; }
      const slot = parseInt(msg.slot, 10);
      if (!isFinite(slot) || slot < 0 || slot >= INV_SLOTS) return;
      const other = list.find(function (x) { return x.id !== item.id && x.slot === slot; });
      if (other) { other.slot = item.slot; item.slot = slot; } else { item.slot = slot; }
      addLog(ctx.room, 'system', conn.user.name + ' перемещает предмет «' + item.name + '» в инвентаре ' + hero.name + '.', conn.user.name);
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'hero_action': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      const res = CXRules.useHeroAction(ctx.room, { id: ctx.member.id, role: ctx.member.role, name: conn.user.name }, msg);
      if (res && res.error) { conn.send({ type: 'error', message: res.error }); return; }
      (res.logs || []).forEach(function (l) { addLog(ctx.room, l.kind || 'combat', l.text, l.by || conn.user.name); });
      if (res.kill) {
        const chars = charactersOf(ctx.room);
        const hName = (chars[res.kill.heroId] && chars[res.kill.heroId].name) || res.kill.heroName;
        const drop = grantLoot(ctx.room, res.kill.heroId, res.kill.monsterName);
        if (drop) addLog(ctx.room, 'loot', hName + ' добивает ' + res.kill.monsterName + ' и получает добычу: ' + drop.name + ' (' + drop.rarity + ').', hName);
        else addLog(ctx.room, 'system', 'Инвентарь ' + hName + ' полон (36 клеток) — добыча потеряна.', hName);
      }
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'monster_save': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может создавать и менять монстров' }); return; }
      const cm = cleanMonsterFields(msg);
      if (cm.error) { conn.send({ type: 'error', message: cm.error }); return; }
      ctx.room.customMonsters = Array.isArray(ctx.room.customMonsters) ? ctx.room.customMonsters : [];
      let mon = msg.id ? ctx.room.customMonsters.find(function (x) { return x.id === msg.id; }) : null;
      if (mon) {
        Object.assign(mon, cm);
        addLog(ctx.room, 'system', conn.user.name + ' меняет монстра «' + mon.name + '» (HP ' + mon.hp + ', КД ' + (mon.ac || '—') + ', иниц. ' + sgnNum(mon.initMod) + ').', conn.user.name);
      } else {
        if (ctx.room.customMonsters.length >= 100) { conn.send({ type: 'error', message: 'Слишком много своих монстров (до 100).' }); return; }
        mon = Object.assign({ id: uid('m') }, cm);
        ctx.room.customMonsters.push(mon);
        addLog(ctx.room, 'system', conn.user.name + ' создаёт монстра «' + mon.name + '» (HP ' + mon.hp + ', КД ' + (mon.ac || '—') + ', иниц. ' + sgnNum(mon.initMod) + ').', conn.user.name);
      }
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'monster_delete': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может создавать и менять монстров' }); return; }
      const list = Array.isArray(ctx.room.customMonsters) ? ctx.room.customMonsters : [];
      const mon = list.find(function (x) { return x.id === msg.id; });
      if (mon) {
        ctx.room.customMonsters = list.filter(function (x) { return x.id !== msg.id; });
        addLog(ctx.room, 'system', conn.user.name + ' удаляет своего монстра «' + mon.name + '».', conn.user.name);
        broadcastRoom(ctx.room.id);
      }
      break;
    }
    case 'combat_heal': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может изменять бой.' }); return; }
      const c = ctx.room.combat.find(function (x) { return x.id === msg.id; }); if (!c) return;
      const amount = Math.max(0, Math.min(999, parseInt(msg.amount, 10) || 0));
      c.hp = Math.min(c.maxHp, c.hp + amount);
      addLog(ctx.room, 'combat', conn.user.name + ' лечит ' + c.name + ' на ' + amount + ' HP (сейчас ' + c.hp + ').', conn.user.name);
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'combat_init': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может изменять бой.' }); return; }
      const c = ctx.room.combat.find(function (x) { return x.id === msg.id; }); if (!c) return;
      const roll = 1 + Math.floor(Math.random() * 20);
      const imod = c.initMod || 0;
      c.init = roll + imod;
      addLog(ctx.room, 'dice', conn.user.name + ' бросает инициативу для ' + c.name + ': d20 = ' + roll + (imod ? (imod > 0 ? ' + ' + imod : ' ' + imod) + ' = ' + (roll + imod) : ''), conn.user.name);
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'combat_next': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может изменять бой.' }); return; }
      if (!ctx.room.combat.length) return;
      const ordered = ctx.room.combat.slice().sort(function (a, b) { return (b.init == null ? -1 : b.init) - (a.init == null ? -1 : a.init); });
      let idx = ordered.findIndex(function (x) { return x.id === ctx.room.turn; });
      idx++;
      if (idx >= ordered.length) { idx = 0; ctx.room.round = (ctx.room.round || 0) + 1; }
      ctx.room.combat = ordered;
      ctx.room.turn = ordered[idx].id;
      if (!ctx.room.round) ctx.room.round = 1;
      addLog(ctx.room, 'system', 'Ход: ' + ordered[idx].name + ' (раунд ' + ctx.room.round + ').', conn.user.name);
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'combat_reset': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может изменять бой.' }); return; }
      ctx.room.combat = []; ctx.room.turn = null; ctx.room.round = 0;
      addLog(ctx.room, 'system', conn.user.name + ' завершает бой.', conn.user.name);
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'set_location': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может выбирать локацию.' }); return; }
      const locId = String(msg.location || '').trim().slice(0, 40).replace(/[^a-zA-Z0-9_-]/g, '');
      ctx.room.location = locId;
      addLog(ctx.room, 'system', conn.user.name + (locId ? ' выбирает локацию поля боя.' : ' сбрасывает локацию поля боя.'), conn.user.name);
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'notes': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может менять заметки мастера.' }); return; }
      ctx.room.notes = String(msg.notes || '').slice(0, 4000);
      addLog(ctx.room, 'system', conn.user.name + ' обновляет заметки мастера.', conn.user.name);
      broadcastRoom(ctx.room.id);
      break;
    }
    case 'kick': {
      const ctx = ensureRoomMember(conn, conn.roomId);
      if (ctx.member.role !== 'gm') { conn.send({ type: 'error', message: 'Только мастер может исключать игроков' }); return; }
      const m = ctx.room.members.find(function (x) { return x.id === msg.userId; });
      if (!m || m.role === 'gm') return;
      ctx.room.members = ctx.room.members.filter(function (x) { return x.id !== msg.userId; });
      wsClients.forEach(function (c) { if (c.roomId === ctx.room.id && c.user && c.user.id === msg.userId) { c.roomId = null; c.send({ type: 'kicked', roomId: ctx.room.id }); } });
      addLog(ctx.room, 'system', m.name + ' исключён из комнаты.', conn.user.name);
      broadcastRoom(ctx.room.id);
      break;
    }
    default: conn.send({ type: 'error', message: 'Неизвестное действие' });
  }
}

function publicRoomList() {
  return Array.from(rooms.values()).filter(function (r) { return r.isOpen; }).map(function (r) {
    return { id: r.id, name: r.name, system: r.system, gmName: r.gmName, members: r.members.length, max: ROOM_MAX, online: r.members.filter(function (m) { return m.online; }).length, round: r.round };
  });
}

function findRoomByCode(code) {
  const key = String(code == null ? '' : code).trim();
  if (!key) return null;
  if (rooms.has(key)) return rooms.get(key);
  const up = key.toUpperCase();
  for (const r of rooms.values()) { if (r.inviteCode && String(r.inviteCode).toUpperCase() === up) return r; }
  return null;
}

function joinRoom(conn, roomCode, inviteCode) {
  if (!conn.user) throw new Error('Нужно войти в аккаунт');
  const room = findRoomByCode(roomCode);
  if (!room) { conn.send({ type: 'error', message: 'Комната не найдена. Проверьте код приглашения или ID комнаты.' }); return; }
  const roomId = room.id;
  const already = room.members.find(function (m) { return m.id === conn.user.id; });
  if (!already) {
    const code = String(inviteCode || roomCode || '').trim().toUpperCase();
    if (!room.isOpen && !(code && code === String(room.inviteCode || '').toUpperCase())) { conn.send({ type: 'error', message: 'Комната закрыта. Нужен код приглашения.' }); return; }
    if (room.members.length >= ROOM_MAX) { conn.send({ type: 'error', message: 'Комната заполнена: максимум ' + ROOM_MAX + ' человек (мастер и ' + (ROOM_MAX - 1) + ' игроков).' }); return; }
    room.members.push({ id: conn.user.id, name: conn.user.name, role: room.gmId === conn.user.id ? 'gm' : 'player', online: true });
    addLog(room, 'system', conn.user.name + ' присоединяется к столу.', conn.user.name);
  }
  if (conn.roomId && conn.roomId !== roomId) leaveRoom(conn);
  conn.roomId = roomId;
  room.members.forEach(function (m) { if (m.id === conn.user.id) m.online = true; m.name = m.id === conn.user.id ? conn.user.name : m.name; });
  broadcastRoom(roomId);
  conn.send({ type: 'room_state', room: roomState(room, conn.user) });
}

function leaveRoom(conn) {
  const roomId = conn.roomId; if (!roomId) return;
  const room = rooms.get(roomId); conn.roomId = null;
  if (!room) return;
  const m = room.members.find(function (x) { return x.id === conn.user.id; });
  if (m) m.online = false;
  // Если мастер ушёл и в комнате никого не осталось — закрываем комнату.
  const anyOnline = room.members.some(function (x) { return x.online; });
  if (!anyOnline) {
    room.members.forEach(function (x) { x.online = false; });
    if (!room.isOpen) { rooms.delete(roomId); return; }
  }
  broadcastRoom(roomId);
}

// ---------- Сетевые адреса и публичная ссылка (туннель) ----------
let publicUrl = '', publicUrlAt = 0;
// Публичная ссылка считается действительной, только пока скрипт туннеля периодически её подтверждает.
function activePublicUrl() { return (publicUrl && Date.now() - publicUrlAt < 60000) ? publicUrl : ''; }
function lanAddresses() {
  const out = [], seen = {};
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const a of ifs[name] || []) {
      if (!a || a.family !== 'IPv4' || a.internal) continue;
      if (/^169\.254\./.test(a.address) || seen[a.address]) continue;
      seen[a.address] = 1;
      out.push({ name: name, address: a.address });
    }
  }
  return out;
}
function netLabel(name) {
  if (/radmin/i.test(name)) return 'Radmin VPN';
  if (/hamachi/i.test(name)) return 'Hamachi';
  if (/(wi-?fi|беспровод|wireless|wlan)/i.test(name)) return 'Локальная сеть (Wi‑Fi)';
  if (/(vpn|wireguard|tap|tun|zero|tailscale)/i.test(name)) return 'VPN (' + name + ')';
  return 'Локальная сеть (' + name + ')';
}
function shareLinks() {
  const list = [];
  const pub = activePublicUrl();
  if (pub) list.push({ name: 'Через интернет (публичная ссылка)', url: pub.replace(/\/+$/, '') + '/game.html', public: true });
  lanAddresses().forEach(function (a) { list.push({ name: netLabel(a.name), url: 'http://' + a.address + ':' + PORT + '/game.html', address: a.address }); });
  list.push({ name: 'На этом компьютере', url: 'http://127.0.0.1:' + PORT + '/game.html' });
  return list;
}
function isLoopback(req) {
  const ip = String((req.socket && req.socket.remoteAddress) || '');
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

// ---------- HTTP API ----------
function contentFor(req) {
  const u = authUser(req);
  const all = db.content.filter(function (c) { return c.status === 'approved' || (u && (c.authorId === u.id || isAdmin(u))); });
  // Если админ есть — показываем только одобренные + собственные + (для админа) все.
  return all;
}

async function handleApi(req, res, pathname) {
  try {
    if (req.method === 'GET' && pathname === '/api/health') return json(res, 200, { ok: true, name: 'Кодекс Искателя', rooms: rooms.size, online: wsClients.size, publicUrl: activePublicUrl(), share: shareLinks() });
    if (req.method === 'POST' && pathname === '/api/internal/public-url') {
      if (!isLoopback(req)) return json(res, 403, { error: 'Только с этого компьютера.' });
      const b = await readJson(req);
      const u = String(b.url || '').trim();
      if (u && !/^https?:\/\/[^\s]{3,190}$/i.test(u)) return json(res, 400, { error: 'Некорректный URL.' });
      publicUrl = u.slice(0, 200);
      publicUrlAt = u ? Date.now() : 0;
      return json(res, 200, { ok: true, publicUrl: publicUrl });
    }
    if (req.method === 'POST' && pathname === '/api/register') {
      const b = await readJson(req);
      const login = cleanText(b.login, 24), displayName = cleanText(b.displayName, 28) || login, email = cleanText(b.email, 64), password = String(b.password || '');
      if (!validLogin(login)) return json(res, 400, { error: 'Логин: 3–24 латинских буквы, цифры, точка, дефис или подчёркивание.' });
      if (!validEmail(email)) return json(res, 400, { error: 'Укажите корректный email.' });
      if (password.length < 6) return json(res, 400, { error: 'Пароль должен быть не короче 6 символов.' });
      if (db.users.some(function (u) { return u.login.toLowerCase() === login.toLowerCase(); })) return json(res, 409, { error: 'Такой логин уже занят.' });
      if (db.users.some(function (u) { return u.email && u.email.toLowerCase() === email.toLowerCase(); })) return json(res, 409, { error: 'На этот email уже зарегистрирован аккаунт.' });
      const pw = hashPassword(password);
      const user = { id: uid('u'), login: login, displayName: displayName, email: email, role: db.users.length === 0 ? 'admin' : 'player', salt: pw.salt, hash: pw.hash, createdAt: now() };
      db.users.push(user); saveDb();
      const token = createSession(user.id);
      return json(res, 201, { token: token, user: publicUser(user) });
    }
    if (req.method === 'POST' && pathname === '/api/login') {
      const b = await readJson(req);
      const login = cleanText(b.login, 64), password = String(b.password || '');
      const user = db.users.find(function (u) { return u.login.toLowerCase() === login.toLowerCase() || (u.email && u.email.toLowerCase() === login.toLowerCase()); });
      if (!user || !verifyPassword(password, user.salt, user.hash)) return json(res, 401, { error: 'Неверный логин или пароль.' });
      const token = createSession(user.id);
      return json(res, 200, { token: token, user: publicUser(user) });
    }
    if (req.method === 'POST' && pathname === '/api/logout') {
      const t = bearer(req); if (t && db.sessions[t]) { delete db.sessions[t]; saveDb(); }
      return json(res, 200, { ok: true });
    }
    if (req.method === 'GET' && pathname === '/api/me') {
      const u = authUser(req); if (!u) return json(res, 401, { error: 'Не авторизован' });
      const chars = db.characters.filter(function (c) { return c.userId === u.id; });
      const camps = db.campaigns.filter(function (c) { return c.userId === u.id; });
      return json(res, 200, { user: publicUser(u), characters: chars, campaigns: camps, content: db.content.filter(function (c) { return c.authorId === u.id; }) });
    }
    if (req.method === 'GET' && pathname === '/api/content') return json(res, 200, { items: contentFor(req) });
    if (req.method === 'POST' && pathname === '/api/content') {
      const u = authUser(req); if (!u) return json(res, 401, { error: 'Нужно войти в аккаунт.' });
      const b = await readJson(req);
      const type = b.type; if (!['race', 'class', 'item', 'spell', 'monster'].includes(type)) return json(res, 400, { error: 'Неизвестный тип записи.' });
      const title = cleanText(b.title, 80); if (title.length < 2) return json(res, 400, { error: 'Укажите название (минимум 2 символа).' });
      const data = b.data && typeof b.data === 'object' ? b.data : {};
      const item = {
        id: uid('ct'), type: type, title: title, subtitle: cleanText(b.subtitle || data.subtitle || '', 120),
        description: cleanText(b.description || data.description || '', 1200),
        data: sanitizeContentData(type, data),
        authorId: u.id, authorName: u.displayName || u.login, status: 'approved', createdAt: now()
      };
      db.content.push(item); saveDb();
      return json(res, 201, { item: item });
    }
    const cm = /^\/api\/content\/([a-z0-9_]+)$/.exec(pathname);
    if (cm && req.method === 'PUT') {
      const u = authUser(req); if (!u) return json(res, 401, { error: 'Нужно войти в аккаунт.' });
      const item = db.content.find(function (c) { return c.id === cm[1]; }); if (!item) return json(res, 404, { error: 'Запись не найдена.' });
      if (item.authorId !== u.id && !isAdmin(u)) return json(res, 403, { error: 'Можно редактировать только свои записи.' });
      const b = await readJson(req);
      if (b.title != null) { const t = cleanText(b.title, 80); if (t.length < 2) return json(res, 400, { error: 'Слишком короткое название.' }); item.title = t; }
      if (b.subtitle != null) item.subtitle = cleanText(b.subtitle, 120);
      if (b.description != null) item.description = cleanText(b.description, 1200);
      if (b.data && typeof b.data === 'object') item.data = sanitizeContentData(item.type, b.data);
      item.updatedAt = now(); saveDb();
      return json(res, 200, { item: item });
    }
    if (cm && req.method === 'DELETE') {
      const u = authUser(req); if (!u) return json(res, 401, { error: 'Нужно войти в аккаунт.' });
      const idx = db.content.findIndex(function (c) { return c.id === cm[1]; }); if (idx === -1) return json(res, 404, { error: 'Запись не найдена.' });
      if (db.content[idx].authorId !== u.id && !isAdmin(u)) return json(res, 403, { error: 'Можно удалять только свои записи.' });
      db.content.splice(idx, 1); saveDb();
      return json(res, 200, { ok: true });
    }
    if (req.method === 'GET' && pathname === '/api/characters') {
      const u = authUser(req); if (!u) return json(res, 401, { error: 'Нужно войти в аккаунт.' });
      return json(res, 200, { characters: db.characters.filter(function (c) { return c.userId === u.id; }) });
    }
    if (req.method === 'POST' && pathname === '/api/characters') {
      const u = authUser(req); if (!u) return json(res, 401, { error: 'Нужно войти в аккаунт.' });
      const b = await readJson(req); const c = sanitizeCharacter(b);
      if (c.error) return json(res, 400, { error: c.error });
      const hero = Object.assign({ id: uid('ch'), userId: u.id, ownerName: u.displayName || u.login, createdAt: now(), updatedAt: now() }, c.hero);
      db.characters.push(hero); saveDb();
      return json(res, 201, { character: hero });
    }
    const chm = /^\/api\/characters\/([a-z0-9_]+)$/.exec(pathname);
    if (chm && (req.method === 'PUT' || req.method === 'DELETE')) {
      const u = authUser(req); if (!u) return json(res, 401, { error: 'Нужно войти в аккаунт.' });
      const idx = db.characters.findIndex(function (c) { return c.id === chm[1]; }); if (idx === -1) return json(res, 404, { error: 'Персонаж не найден.' });
      if (db.characters[idx].userId !== u.id) return json(res, 403, { error: 'Это чужой персонаж.' });
      if (req.method === 'DELETE') { db.characters.splice(idx, 1); saveDb(); return json(res, 200, { ok: true }); }
      const b = await readJson(req); const c = sanitizeCharacter(b);
      if (c.error) return json(res, 400, { error: c.error });
      db.characters[idx] = Object.assign(db.characters[idx], c.hero, { updatedAt: now() });
      saveDb();
      return json(res, 200, { character: db.characters[idx] });
    }
    if (req.method === 'GET' && pathname === '/api/campaigns') {
      const u = authUser(req); if (!u) return json(res, 401, { error: 'Нужно войти в аккаунт.' });
      return json(res, 200, { campaigns: db.campaigns.filter(function (c) { return c.userId === u.id; }) });
    }
    if (req.method === 'POST' && pathname === '/api/campaigns') {
      const u = authUser(req); if (!u) return json(res, 401, { error: 'Нужно войти в аккаунт.' });
      const b = await readJson(req);
      const name = cleanText(b.name, 50); if (name.length < 2) return json(res, 400, { error: 'Укажите название кампании.' });
      const camp = { id: uid('cp'), userId: u.id, name: name, gm: cleanText(b.gm || (u.displayName || u.login), 40), note: cleanText(b.note, 600), createdAt: now() };
      db.campaigns.push(camp); saveDb();
      return json(res, 201, { campaign: camp });
    }
    const cpm = /^\/api\/campaigns\/([a-z0-9_]+)$/.exec(pathname);
    if (cpm && req.method === 'DELETE') {
      const u = authUser(req); if (!u) return json(res, 401, { error: 'Нужно войти в аккаунт.' });
      const idx = db.campaigns.findIndex(function (c) { return c.id === cpm[1]; }); if (idx === -1) return json(res, 404, { error: 'Кампания не найдена.' });
      if (db.campaigns[idx].userId !== u.id) return json(res, 403, { error: 'Это чужая кампания.' });
      db.campaigns.splice(idx, 1); saveDb();
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: 'API: метод не найден' });
  } catch (e) {
    return json(res, e.status || 500, { error: e.message || 'Ошибка сервера' });
  }
}

function sanitizeContentData(type, d) {
  const out = {};
  const nums = ['str', 'dex', 'con', 'int', 'wis', 'cha', 'hp', 'ac', 'speed', 'level', 'cr', 'damage', 'heal', 'points'];
  for (const k of nums) if (d[k] != null && d[k] !== '' && isFinite(Number(d[k]))) out[k] = Number(d[k]);
  for (const k of ['nameEn', 'size', 'category', 'school', 'rarity', 'castTime', 'range', 'duration', 'components', 'classes', 'traits', 'effect', 'desc', 'subtitle']) {
    if (d[k] != null) out[k] = cleanText(d[k], 800);
  }
  return out;
}
function sanitizeCharacter(b) {
  const name = cleanText(b.name, 32); if (name.length < 2) return { error: 'Имя героя — минимум 2 символа.' };
  const level = Math.max(1, Math.min(20, parseInt(b.level, 10) || 1));
  const ab = {};
  for (const k of ['str', 'dex', 'con', 'int', 'wis', 'cha']) { const v = parseInt(b.abilities && b.abilities[k], 10); ab[k] = isFinite(v) ? Math.max(3, Math.min(30, v)) : 10; }
  const hp = Math.max(1, Math.min(999, parseInt(b.hp, 10) || 1)), ac = Math.max(1, Math.min(40, parseInt(b.ac, 10) || 10));
  return {
    hero: {
      name: name, level: level, race: cleanText(b.race, 60) || 'Человек', subrace: cleanText(b.subrace, 80) || '', cls: cleanText(b.cls, 60) || 'Воин', subclass: cleanText(b.subclass, 80) || '',
      multiclass: cleanText(b.multiclass, 60) || '', background: cleanText(b.background, 80) || '',
      abilities: ab, hp: hp, maxHp: Math.max(hp, parseInt(b.maxHp, 10) || hp), ac: ac, speed: Math.max(0, Math.min(200, parseInt(b.speed, 10) || 30)),
      skills: cleanText(b.skills, 600) || '', features: cleanText(b.features, 900) || '', items: cleanText(b.items, 1500) || '', spells: cleanText(b.spells, 2000) || '',
      notes: cleanText(b.notes, 1200) || '', portrait: cleanText(b.portrait, 16) || ''
    }
  };
}

// ---------- Сервер ----------
const server = http.createServer(function (req, res) {
  let pathname = '/';
  try { pathname = new URL(req.url, 'http://localhost').pathname; } catch (e) {}
  if (pathname.startsWith('/api/')) { handleApi(req, res, pathname); return; }
  if (req.method === 'GET' || req.method === 'HEAD') { serveStatic(req, res, pathname); return; }
  res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Метод не поддерживается');
});

server.on('upgrade', function (req, socket) {
  let pathname = '';
  try { pathname = new URL(req.url, 'http://localhost').pathname; } catch (e) {}
  if (pathname !== '/ws') { socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const headers = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    'Sec-WebSocket-Accept: ' + wsAccept(key)
  ];
  socket.write(headers.join('\r\n') + '\r\n\r\n');
  const conn = new WSConn(socket);
  wsClients.add(conn);
  // Приветствие: можно авторизоваться токеном и сразу войти в комнату.
  conn.send({ type: 'hello', rooms: publicRoomList() });
  socket.on('close', function () {
    if (conn.roomId) leaveRoom(conn);
    wsClients.delete(conn);
  });
});

const heartbeat = setInterval(function () {
  for (const c of wsClients) {
    if (!c.alive) { c.close(); wsClients.delete(c); continue; }
    c.alive = false;
    try { c.socket.write(Buffer.from([0x89, 0x00])); } catch (e) {}
  }
}, 30000);

server.listen(PORT, HOST, function () {
  console.log('');
  console.log('Кодекс Искателя запущен: http://127.0.0.1:' + PORT + '/');
  if (HOST === '0.0.0.0' || HOST === '::') {
    const lan = lanAddresses();
    if (lan.length) {
      console.log('Друзья с других компьютеров могут открыть (та же сеть, Radmin VPN или Hamachi):');
      lan.forEach(function (a) { console.log('  ' + netLabel(a.name) + ': http://' + a.address + ':' + PORT + '/game.html'); });
    }
    console.log('Для игры через интернет без VPN запустите online.bat — появится публичная ссылка.');
    if (!process.env.HOST) console.log('Нужен доступ только с этого компьютера? Задайте HOST=127.0.0.1 перед запуском.');
  } else {
    console.log('Сервер доступен только по адресу ' + HOST + ':' + PORT + ' — другие компьютеры подключиться не смогут.');
  }
  console.log('WebSocket: ws://127.0.0.1:' + PORT + '/ws');
});
process.on('SIGINT', function () { try { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 1), 'utf8'); } catch (e) {} process.exit(0); });
