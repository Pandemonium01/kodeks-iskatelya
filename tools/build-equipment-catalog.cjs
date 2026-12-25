/* Сборка полного каталога снаряжения для игрового стола: берёт предметы из
   data/builder-data.js (window.CODEX_BUILDER.items), убирает мусорные записи,
   нормализует типы/редкости и добавляет базовое (немагическое) снаряжение.
   Результат: data/equipment-catalog.js -> window.CX_EQUIPMENT = [...]
   Запуск: node tools/build-equipment-catalog.cjs */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const ctx = { console: console, window: null };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'data', 'builder-data.js'), 'utf8'), ctx);
const items = (ctx.window.CODEX_BUILDER && ctx.window.CODEX_BUILDER.items) || [];

// Обычное снаряжение из старой копии dnd-campaign.ru (assets/data/items.js).
let legacyItems = [];
try {
  const lctx = { console: console, window: null };
  lctx.window = lctx;
  vm.createContext(lctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets', 'data', 'items.js'), 'utf8'), lctx);
  legacyItems = Array.isArray(lctx.window.CLONE_ITEMS) ? lctx.window.CLONE_ITEMS : [];
} catch (e) { console.warn('legacy items not loaded:', e.message); }

const RARITIES = ['обычный', 'необычный', 'редкий', 'очень редкий', 'легендарный', 'артефакт'];
function normRarity(r) {
  r = String(r == null ? '' : r).trim().toLowerCase();
  return RARITIES.indexOf(r) >= 0 ? r : '';
}
function categoryOf(type) {
  const t = String(type || '');
  if (/^Оружие/.test(t)) return 'weapon';
  if (/^Доспех|^Щит/.test(t)) return 'armor';
  if (/^Зелье/.test(t)) return 'potion';
  if (/^Кольцо/.test(t)) return 'ring';
  if (/^Посох/.test(t)) return 'staff';
  if (/^Жезл/.test(t)) return 'rod';
  if (/^Свиток/.test(t)) return 'scroll';
  if (/^Волшебная палочка/.test(t)) return 'wand';
  if (/^Чудесный предмет/.test(t)) return 'wondrous';
  return 'other';
}
function normType(type, cat) {
  const t = String(type || '').trim().replace(/\)\s*$/, ')').replace(/\s+/g, ' ');
  if (cat === 'weapon') return 'Оружие';
  if (cat === 'armor') return /Щит/i.test(t) ? 'Щит' : 'Доспех';
  if (cat === 'potion') return 'Зелье';
  if (cat === 'ring') return 'Кольцо';
  if (cat === 'staff') return 'Посох';
  if (cat === 'rod') return 'Жезл';
  if (cat === 'scroll') return 'Свиток';
  if (cat === 'wand') return 'Волшебная палочка';
  if (cat === 'wondrous') return 'Чудесный предмет';
  return 'Снаряжение';
}
function clean(s, max) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max || 300); }

// Базовое немагическое снаряжение (PHB 5e) — его не было в списке магических предметов.
const BASIC = [
  // Оружие
  ['Длинный меч', 'weapon', 'Оружие', '1к8 рубящего урона; универсальное (1к10).'],
  ['Короткий меч', 'weapon', 'Оружие', '1к6 колющего урона; фехтовальное, лёгкое.'],
  ['Кинжал', 'weapon', 'Оружие', '1к4 колющего урона; фехтовальное, лёгкое, метательное (20/60 футов).'],
  ['Боевой топор', 'weapon', 'Оружие', '1к8 рубящего урона; универсальное (1к10).'],
  ['Ручной топор', 'weapon', 'Оружие', '1к6 рубящего урона; лёгкое, метательное (20/60 футов).'],
  ['Булава', 'weapon', 'Оружие', '1к6 дробящего урона.'],
  ['Боевой молот', 'weapon', 'Оружие', '1к8 дробящего урона; универсальное (1к10).'],
  ['Короткий лук', 'weapon', 'Оружие', '1к6 колющего урона; боеприпас (80/320 футов), двуручное.'],
  ['Длинный лук', 'weapon', 'Оружие', '1к8 колющего урона; боеприпас (150/600 футов), двуручное.'],
  ['Лёгкий арбалет', 'weapon', 'Оружие', '1к8 колющего урона; боеприпас (80/320 футов), двуручное.'],
  ['Копьё', 'weapon', 'Оружие', '1к6 колющего урона; метательное (20/60 футов), универсальное (1к8).'],
  ['Рапира', 'weapon', 'Оружие', '1к8 колющего урона; фехтовальное.'],
  ['Посох', 'weapon', 'Оружие', '1к6 дробящего урона; универсальное (1к8).'],
  ['Пика', 'weapon', 'Оружие', '1к10 колющего урона; тяжёлое, двуручное.'],
  ['Дубинка', 'weapon', 'Оружие', '1к4 дробящего урона; лёгкое.'],
  // Доспехи
  ['Кожаный доспех', 'armor', 'Доспех', 'Лёгкий доспех: КД 11 + модификатор Ловкости.'],
  ['Кольчужная рубаха', 'armor', 'Доспех', 'Средний доспех: КД 14 + модификатор Ловкости (макс. 2).'],
  ['Чешуйчатый доспех', 'armor', 'Доспех', 'Средний доспех: КД 14 + модификатор Ловкости (макс. 2); помеха Скрытности.'],
  ['Кираса', 'armor', 'Доспех', 'Средний доспех: КД 14 + модификатор Ловкости (макс. 2).'],
  ['Кольчуга', 'armor', 'Доспех', 'Тяжёлый доспех: КД 16; требуется Сила 13.'],
  ['Полулаты', 'armor', 'Доспех', 'Тяжёлый доспех: КД 17; требуется Сила 15.'],
  ['Латы', 'armor', 'Доспех', 'Тяжёлый доспех: КД 18; требуется Сила 15.'],
  ['Щит', 'armor', 'Щит', '+2 к КД (требуется одна свободная рука).'],
  // Походное снаряжение
  ['Рюкзак', 'gear', 'Снаряжение', 'Вмещает до 30 фунтов вещей и имеет внешние карманы.'],
  ['Спальник', 'gear', 'Снаряжение', 'Тёплый спальник для ночёвок под открытым небом.'],
  ['Факел', 'gear', 'Снаряжение', 'Горит 1 час и освещает 20 футов вокруг.'],
  ['Верёвка (50 футов)', 'gear', 'Снаряжение', 'Пеньковая верёвка длиной 50 футов; выдерживает 300 фунтов.'],
  ['Походный набор', 'gear', 'Снаряжение', 'Рюкзак, спальник, 2 факела, 10 рационов, фляга, 50 футов верёвки.'],
  ['Фляга', 'gear', 'Снаряжение', 'Вмещает до 4 пинт жидкости.'],
  ['Рационы (1 день)', 'gear', 'Снаряжение', 'Сухие пайки на одного героя на день.'],
  ['Трутница', 'gear', 'Снаряжение', 'Кремень, кресало и трут для разжигания огня.'],
  ['Крюк-кошка', 'gear', 'Снаряжение', 'Трёхзубый крюк для лазания; привязывается к верёвке.'],
  ['Мешок', 'gear', 'Снаряжение', 'Мешок на 30 фунтов вещей.'],
  ['Свеча', 'gear', 'Снаряжение', 'Горит 1 час, освещает 5 футов; не более 1 часа за раз.'],
  ['Масло (фляга)', 'gear', 'Снаряжение', 'Фляга с маслом; можно метнуть как зажигательную смесь.'],
  ['Стрелы (20)', 'gear', 'Боеприпасы', 'Колчан с 20 стрелами для короткого или длинного лука.'],
  ['Болты (20)', 'gear', 'Боеприпасы', 'Колчан с 20 арбалетными болтами.'],
  ['Зелье лечения', 'potion', 'Зелье', 'Восстанавливает 2к4+2 хитов; обычное зелье.'],
  ['Верёвочная лестница (50 футов)', 'gear', 'Снаряжение', 'Лестница из верёвки с деревянными перекладинами.']
];

const basicNames = {};
const out = [];
for (const b of BASIC) {
  basicNames[b[0].toLowerCase()] = true;
  out.push({ n: b[0], t: b[2], c: b[1], r: 'обычный', d: b[3], s: 'PHB', hb: false, pack: false });
}

let skippedJunk = 0, skippedDup = 0, skippedBasic = 0;
const seen = {};
for (const it of items) {
  const name = clean(it && it.name, 80);
  if (!name || /^комментари/i.test(name)) { skippedJunk++; continue; }
  const rawType = clean(it.type, 80);
  if (!rawType) { skippedJunk++; continue; }
  if (basicNames[name.toLowerCase()]) { skippedBasic++; continue; }
  const cat = categoryOf(rawType);
  const t = normType(rawType, cat);
  if (cat === 'other' && !/^Снаряжение$/.test(rawType) && !/^Боеприпас/.test(rawType)) { /* оставляем как чуд. предмет/прочее */ }
  const r = normRarity(it.rarity);
  const key = (name + '|' + t + '|' + r).toLowerCase();
  if (seen[key]) { skippedDup++; continue; }
  seen[key] = true;
  let d = clean(it.desc, 320);
  if (!d) d = name + (it.en ? ' (' + clean(it.en, 80) + ')' : '') + ' — ' + t + (r ? ' (' + r + ')' : '') + '.';
  out.push({ n: name, t: t, c: cat === 'other' ? 'wondrous' : cat, r: r, d: d, s: clean(it.src, 24), hb: !!it.hb, pack: !!it.pack });
}
// Все обычные оружия, доспехи, щиты, инструменты, наборы и боеприпасы старой копии dnd-campaign.ru.
let addedLegacy = 0, skippedLegacyDup = 0;
const existingNames = {};
out.forEach(function (x) { existingNames[x.n.toLowerCase()] = true; });
for (const li of legacyItems) {
  if (!li) continue;
  const rawName = clean(String(li.Name || '').split('•')[0], 80);
  if (!rawName) { skippedLegacyDup++; continue; }
  const lc = rawName.toLowerCase();
  if (existingNames[lc]) { skippedLegacyDup++; continue; }
  let cat = 'gear', t = 'Снаряжение';
  if (li.Weapon) { cat = 'weapon'; t = 'Оружие'; }
  else if (li.Shield) { cat = 'armor'; t = 'Щит'; }
  else if (li.Armor) { cat = 'armor'; t = 'Доспех'; }
  else if (/болт|стрел|пул|снаряд/i.test(rawName)) { t = 'Боеприпасы'; }
  else if (/инструмент|набор/i.test(rawName)) { t = 'Инструмент'; }
  let ld = clean(li.Description, 320);
  if (!ld) ld = rawName + ' — ' + t + ' (dnd-campaign.ru).';
  out.push({ n: rawName, t: t, c: cat, r: 'обычный', d: ld, s: 'dnd-campaign.ru', hb: false, pack: false });
  existingNames[lc] = true; addedLegacy++;
}
out.sort(function (a, b) { return a.c.localeCompare(b.c) || a.n.localeCompare(b.n, 'ru'); });

const header = '/* Полный каталог снаряжения Кодекса Искателя (window.CX_EQUIPMENT): ' + out.length + ' предметов.\n' +
  '   Собран из data/builder-data.js + базовое немагическое снаряжение (PHB).\n' +
  '   Пересборка: node tools/build-equipment-catalog.cjs */\n';
const file = header + 'window.CX_EQUIPMENT = ' + JSON.stringify(out) + ';\n';
fs.writeFileSync(path.join(ROOT, 'data', 'equipment-catalog.js'), file, 'utf8');
const byCat = {};
out.forEach(function (x) { byCat[x.c] = (byCat[x.c] || 0) + 1; });
const byRar = {};
out.forEach(function (x) { byRar[x.r || '(без редкости)'] = (byRar[x.r || '(без редкости)'] || 0) + 1; });
console.log('total:', out.length, '| by category:', JSON.stringify(byCat));
console.log('rarities:', JSON.stringify(byRar));
console.log('legacy dnd-campaign.ru added:', addedLegacy, 'skipped dup:', skippedLegacyDup);
console.log('skipped junk:', skippedJunk, 'dup:', skippedDup, 'replaced by basic:', skippedBasic);
console.log('bytes:', fs.statSync(path.join(ROOT, 'data', 'equipment-catalog.js')).size);
