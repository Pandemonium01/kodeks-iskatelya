'use strict';
/* Собирает компактный каталог монстров data/monsters-catalog.js для игрового стола
   (выбор монстра из каталога при добавлении в бой). Источники: data/d4-bestiary-*.js,
   data/d5-bestiary-hb.js и кастомный набор data/custom-content.js.
   Поля записи: n — имя, cr — ОП, crv — ОП числом, hp — хиты, ac — класс доспеха,
   dm — модификатор Ловкости (инициативы), t — тип, src — источник, hb — Homebrew, pack — кастом. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');

const ctx = { window: {} };
vm.createContext(ctx);
for (const f of ['d4-bestiary-1.js', 'd4-bestiary-2.js', 'd4-bestiary-3.js', 'd4-bestiary-4.js', 'd5-bestiary-hb.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'), ctx, { filename: f });
}
const parts = ctx.window.__CODEX_PARTS || [];
const all = [];
for (const p of parts) {
  if (p.bestiary) all.push(...p.bestiary.map((x) => ({ hb: 0, x })));
  if (p['bestiary-hb']) all.push(...p['bestiary-hb'].map((x) => ({ hb: 1, x })));
}

const ctx2 = { window: {} };
vm.createContext(ctx2);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'data', 'custom-content.js'), 'utf8'), ctx2, { filename: 'custom-content.js' });
const pack = (ctx2.window.CODEX_CUSTOM_PACK || []).filter((x) => x.kind === 'bestiary');

function cleanName(t) {
  let s = String(t || '').replace(/\s*\[[^\]]*\]\s*$/, '').trim();
  s = s.replace(/^[«"']+|[»"']+$/g, '').trim();
  return s.replace(/\s+/g, ' ').slice(0, 60);
}
function numFirst(v) {
  const m = /(\d+)/.exec(String(v == null ? '' : v));
  return m ? parseInt(m[1], 10) : null;
}
function parseLabel(html, label) {
  const m = new RegExp(label + '<\\/strong>\\s*(?:<span>)?\\s*(\\d+)', 'i').exec(html || '');
  return m ? parseInt(m[1], 10) : null;
}
function parseDexMod(html) {
  const m = /Лов<\/div><div>(\d+)/.exec(html || '');
  if (!m) return 0;
  const d = parseInt(m[1], 10);
  return isFinite(d) ? Math.floor((d - 10) / 2) : 0;
}
function crValue(label) {
  const s = String(label == null ? '' : label).trim();
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(s);
  if (m) return parseInt(m[1], 10) / parseInt(m[2], 10);
  const v = parseFloat(s);
  return isFinite(v) ? v : 0;
}
function cleanType(sub) {
  let t = String(sub || '').split(',')[0].trim();
  t = t.replace(/^(Крошечн|Маленьк|Средн|Больш|Огромн|Громадн)\w*\s+/i, '').replace(/\s*\(.*$/, '').trim();
  return t.slice(0, 28);
}

const map = new Map();
let badHp = 0, badAc = 0;
for (const { hb, x } of all) {
  const name = cleanName(x.title);
  if (!name) continue;
  const key = name.toLowerCase();
  if (map.has(key)) continue;
  const html = String(x.html || '');
  const hp = numFirst(x.hp) != null ? numFirst(x.hp) : parseLabel(html, 'Хиты');
  const ac = numFirst(x.ac) != null ? numFirst(x.ac) : parseLabel(html, 'Класс Доспеха');
  if (hp == null) badHp++;
  if (ac == null) badAc++;
  const cr = String(x.crLabel != null ? x.crLabel : (x.cr == null ? '' : x.cr)).trim();
  const rec = { n: name, cr: cr, crv: crValue(cr), hp: hp == null ? 10 : hp, ac: ac == null ? 10 : ac, dm: parseDexMod(html), t: cleanType(x.subtitle), src: String(x.source || '').trim().slice(0, 12), hb: hb ? 1 : 0 };
  if (x.hp == null || x.ac == null) {
    // отметим, что HP/КД взяты из описания (для отладки не нужно — значения уже числа)
  }
  map.set(key, rec);
}
for (const p of pack) {
  const name = cleanName(p.title);
  if (!name) continue;
  const key = name.toLowerCase();
  if (map.has(key)) continue;
  const cr = String(p.crLabel != null ? p.crLabel : (p.cr == null ? '' : p.cr)).trim();
  map.set(key, { n: name, cr: cr, crv: crValue(cr), hp: numFirst(p.hp) || 10, ac: numFirst(p.ac) || 10, dm: 0, t: cleanType(p.subtitle), src: 'Кастом', hb: 0, pack: 1 });
}

const list = Array.from(map.values()).sort((a, b) => (a.crv - b.crv) || a.n.localeCompare(b.n, 'ru'));
const js = '/* Сгенерировано tools/build-monsters-catalog.cjs из бестиария кодекса и кастомного набора. Не редактировать вручную. */\nwindow.CODEX_MONSTERS = ' + JSON.stringify(list) + ';\n';
fs.writeFileSync(path.join(ROOT, 'data', 'monsters-catalog.js'), js, 'utf8');

console.log('bestiary entries:', all.length, '| pack:', pack.length, '| unique monsters:', list.length, '| homebrew:', list.filter((x) => x.hb).length, '| pack:', list.filter((x) => x.pack).length);
console.log('missing hp parsed:', badHp, '| missing ac parsed:', badAc);
console.log('goblin:', JSON.stringify(list.find((x) => x.n === 'Гоблин')));
console.log('dragons:', list.filter((x) => /дракон/i.test(x.n)).slice(0, 3).map((x) => x.n + ' ОП ' + x.cr + ' HP ' + x.hp + ' КД ' + x.ac).join(' | '));
console.log('file size KB:', Math.round(js.length / 1024));
