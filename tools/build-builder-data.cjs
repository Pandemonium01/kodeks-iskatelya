'use strict';
/* Собирает data/builder-data.js для конструктора героя из данных кодекса:
   все расы (официальные, homebrew, кастомный набор) с бонусами, подрасами и описанием,
   классы, а также списки навыков, предметов и заклинаний. */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
global.window = {};
require(path.join(ROOT, 'data', 'd1-core.js'));
require(path.join(ROOT, 'data', 'd2-spells-items.js'));
const packFile = path.join(ROOT, 'data', 'custom-content.js');
if (fs.existsSync(packFile)) require(packFile);

const core = global.window.__CODEX_PARTS[0];
const items_ = global.window.__CODEX_PARTS[1];
const pack = (global.window.CODEX_CUSTOM_PACK || []).slice();

const AB_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const AB_LABEL = { str: 'Сила', dex: 'Ловкость', con: 'Телосложение', int: 'Интеллект', wis: 'Мудрость', cha: 'Харизма' };
const STEMS = [['str', /^сил/], ['dex', /^ловкост/], ['con', /^телосложени/], ['int', /^интеллект/], ['wis', /^мудрост/], ['cha', /^харизм/]];

function decode(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ').replace(/&mdash;|&ndash;|&#8212;|&#8211;/g, '—')
    .replace(/&laquo;|&#171;/g, '«').replace(/&raquo;|&#187;/g, '»')
    .replace(/&quot;|&#34;/g, '"').replace(/&#39;|&apos;|&rsquo;|&#8217;/g, "'")
    .replace(/&hellip;|&#8230;/g, '…').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n))
    .replace(/&amp;/g, '&');
}
function plain(html) {
  let h = String(html || '').replace(/\r\n?/g, '\n');
  h = h.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '');
  h = h.replace(/<br\s*\/?>/gi, '\n');
  h = h.replace(/<\/(p|div|li|h[1-6]|tr|blockquote|ul|ol|table)>/gi, '\n');
  h = h.replace(/<[^>]+>/g, ' ');
  h = decode(h);
  return h.replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').replace(/^[\n ]+|[\n ]+$/g, '').trim();
}
function oneLine(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
function splitTitle(title) {
  const t = String(title || '').trim();
  const m = /^(.*?)\s*\[([^\]]+)\]\s*$/.exec(t);
  if (m) return { name: m[1].trim(), en: m[2].trim() };
  return { name: t, en: '' };
}
function abilityClause(text) {
  const i = text.search(/Увеличение характеристик/i);
  if (i < 0) return '';
  const rest = text.slice(i).replace(/^Увеличение характеристик\s*[.:]?\s*/i, '');
  const lines = rest.split('\n');
  let out = '';
  for (let k = 0; k < lines.length && k < 14; k++) {
    const ln = lines[k].trim();
    if (!ln) { if (out) break; continue; }
    if (out && /^(Возраст|Размер|Скорость|Владение|Языки|Тёмное зрение|Темное зрение|Мировоззрение|Вид существа|Особенности|Имена|Источник|Умения|Классовые умения|Боевой стиль)/i.test(ln)) break;
    out += (out ? ' ' : '') + ln;
    if (out.length > 430) break;
  }
  return out.slice(0, 470).trim();
}
function parseAbility(text) {
  let clause = abilityClause(text);
  const bonus = {};
  if (!clause && text && !/Увеличение характеристик/i.test(text)) clause = String(text).trim().slice(0, 470);
  if (!clause) return { bonus, flex: false, abilityText: '' };
  const re = /(Сил|Ловкост|Телосложени|Интеллект|Мудрост|Харизм)[а-яё]{0,3}/gi;
  let m;
  while ((m = re.exec(clause))) {
    const stem = m[1].toLowerCase();
    const hit = STEMS.find((s) => s[1].test(stem));
    if (!hit) continue;
    const tail = clause.slice(m.index + m[0].length, m.index + m[0].length + 42);
    const num = /на\s+(\d+)/.exec(tail);
    if (!num) continue;
    const n = parseInt(num[1], 10);
    if (n >= 1 && n <= 4) bonus[hit[0]] = Math.max(bonus[hit[0]] || 0, n);
  }
  if (/всех (?:ваших )?характеристик[а-яё]*\s+(?:увеличивается|увеличиваются)\s+на\s+1/i.test(clause)) { for (const k of AB_KEYS) bonus[k] = 1; }
  const flex = /выберите|по вашему выбору|на ваш выбор|распредел|увеличьте одну|любой характеристики|любые .{0,25}характеристик|одной .{0,25}характеристик|двух (?:ваших )?характеристик|три различные характеристики|одну из характеристик|одна любая/i.test(clause);
  return { bonus, flex, abilityText: clause };
}
function parseSpeedSize(text) {
  let speed = 30;
  const ms = /Скорость[^\n]{0,80}?(\d+)\s*(?:фут|фута|футов)/i.exec(text) || /(\d+)\s*(?:фут|фута|футов)[^\n]{0,25}скорост/i.exec(text);
  if (ms) { const v = parseInt(ms[1], 10); if (v >= 10 && v <= 120) speed = v; }
  let size = '';
  const SIZE_LABEL = { 'крошечн': 'Крошечный', 'маленьк': 'Маленький', 'средн': 'Средний', 'больш': 'Большой', 'огромн': 'Огромный', 'гигантск': 'Гигантский' };
  const mz = /Размер[.\s]*[^.\n]{0,40}?(Крошечн|Маленьк|Средн|Больш|Огромн|Гигантск)[а-яё]*/i.exec(text);
  if (mz) size = SIZE_LABEL[mz[1].toLowerCase()] || '';
  return { speed, size };
}
function bonusText(bonus) {
  return AB_KEYS.filter((k) => bonus[k]).map((k) => AB_LABEL[k] + ' +' + bonus[k]).join(', ');
}

/* ---------- Подрасы: разделы по заголовкам, в которых есть блок «Увеличение характеристик» ---------- */
function headings(html) {
  const out = [];
  const re = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi;
  let m;
  while ((m = re.exec(html))) out.push({ level: +m[1], start: m.index, end: m.index + m[0].length, name: oneLine(plain(m[2])) });
  return out;
}
const SKIP_HEADING = /^(особенности|владени|снаряжени|хиты|имена|таблиц|возраст|размер|скорость|язык|примечани|источник|быстрая сборка|классовые умения|боевой стиль)/i;
function parseSubraces(html, raceName) {
  const hs = headings(html);
  const subs = [];
  const seen = {};
  const spans = [];
  for (let i = 0; i < hs.length; i++) {
    const h = hs[i];
    if (spans.some((sp) => h.start > sp.start && h.start < sp.end)) continue;
    if (!h.name || h.name.length > 70 || h.name.length < 2) continue;
    if (SKIP_HEADING.test(h.name)) continue;
    if (h.name.toLowerCase() === raceName.toLowerCase()) continue;
    let end = html.length;
    for (let j = i + 1; j < hs.length; j++) { if (hs[j].level <= h.level) { end = hs[j].start; break; } }
    const secHtml = html.slice(h.end, end);
    const secText = plain(secHtml);
    const clause = abilityClause(secText);
    if (!clause || clause.length < 20) continue;
    if (seen[h.name.toLowerCase()]) continue;
    const ab = parseAbility(secText);
    if (!Object.keys(ab.bonus).length && !ab.flex) continue;
    seen[h.name.toLowerCase()] = 1;
    spans.push({ start: h.start, end: end });
    subs.push({ name: h.name, bonus: ab.bonus, flex: ab.flex, abilityText: ab.abilityText, text: secText.slice(0, 6000) });
  }
  return subs;
}
/* Безымянные блоки «Увеличение характеристик» (например, подрасы дварфа без заголовков) */
function parseLooseVariants(text, baseAbilityText) {
  const out = [];
  const re = /Увеличение характеристик/gi;
  const idx = [];
  let m;
  while ((m = re.exec(text))) idx.push(m.index);
  for (let i = 1; i < idx.length; i++) {
    const chunk = text.slice(idx[i], idx[i] + 300 + 1000);
    const clause = abilityClause(chunk);
    if (!clause) continue;
    const ab = parseAbility(chunk);
    if (!Object.keys(ab.bonus).length && !ab.flex) continue;
    const label = ab.flex ? 'гибкий бонус (на выбор)' : bonusText(ab.bonus);
    out.push({ name: 'Вариант ' + (i + 1) + ': ' + label, bonus: ab.bonus, flex: ab.flex, abilityText: clause, text: chunk.split(/\n?Возраст/i)[0].slice(0, 1200) });
  }
  return out;
}

function buildRace(rec, flags) {
  const t = splitTitle(rec.title);
  const html = String(rec.html || '');
  const text = plain(html);
  const ab = parseAbility(text);
  const ss = parseSpeedSize(text);
  let subs = parseSubraces(html, t.name);
  if (!subs.length) subs = parseLooseVariants(text, ab.abilityText);
  const out = { name: t.name, en: t.en, src: rec.source || '', hb: !!rec.homebrew, pack: !!(flags && flags.pack), bonus: ab.bonus, flex: ab.flex, abilityText: ab.abilityText, speed: ss.speed, size: ss.size, text: text.slice(0, 16000) };
  if (subs.length) out.subs = subs;
  return out;
}

/* ---------- Классы ---------- */
const BASE_CLASS_META = {
  'Воин': { key: 'str', armor: 2 }, 'Варвар': { key: 'str', armor: 1 }, 'Паладин': { key: 'str', armor: 2 },
  'Следопыт': { key: 'dex', armor: 2 }, 'Плут': { key: 'dex', armor: 1 }, 'Монах': { key: 'dex', armor: 0 },
  'Жрец': { key: 'wis', armor: 2 }, 'Друид': { key: 'wis', armor: 1 }, 'Волшебник': { key: 'int', armor: 0 },
  'Изобретатель': { key: 'int', armor: 1 }, 'Бард': { key: 'cha', armor: 1 }, 'Колдун': { key: 'cha', armor: 1 }, 'Чародей': { key: 'cha', armor: 0 },
  'Боец': { key: 'str', armor: 2 }, 'Эксперт': { key: 'dex', armor: 1 }, 'Заклинатель': { key: 'cha', armor: 0 }
};
const KEY_MAP = { 'Алхимик': 'int', 'Альтернативный Воин': 'str', 'Альтернативный монах': 'dex', 'Воевода': 'cha', 'Егерь': 'dex', 'Кровавый охотник': 'dex', 'Магус': 'int', 'Мистик': 'int', 'Неупокоенная душа': 'cha', 'Савант': 'int', 'Хранитель рун': 'str', 'Шаман': 'wis' };
function keyFromText(text) {
  const m = /Основн[а-яё]* характеристик[а-яё]*[:\s]+([^\n]{0,50})/i.exec(text);
  const src = m ? m[1] : '';
  for (const [key, label] of [['str', 'Сил'], ['dex', 'Ловк'], ['con', 'Телосл'], ['int', 'Интеллект'], ['wis', 'Мудр'], ['cha', 'Харизм']]) {
    if (new RegExp(label, 'i').test(src)) return key;
  }
  return '';
}
/* Правила навыков: списки навыков классов (PHB 2014) и число навыков из текста класса */
const SKILL_POOLS = {
  'Варвар': ['Атлетика', 'Выживание', 'Запугивание', 'Природа', 'Восприятие', 'Уход за животными'],
  'Бард': null,
  'Жрец': ['История', 'Медицина', 'Проницательность', 'Религия', 'Убеждение'],
  'Друид': ['Магия', 'Уход за животными', 'Проницательность', 'Медицина', 'Природа', 'Восприятие', 'Религия', 'Выживание'],
  'Воин': ['Акробатика', 'Атлетика', 'Восприятие', 'Выживание', 'Запугивание', 'История', 'Проницательность', 'Уход за животными'],
  'Монах': ['Акробатика', 'Атлетика', 'История', 'Проницательность', 'Религия', 'Скрытность'],
  'Паладин': ['Атлетика', 'Проницательность', 'Запугивание', 'Медицина', 'Убеждение', 'Религия'],
  'Следопыт': ['Атлетика', 'Восприятие', 'Выживание', 'Проницательность', 'Природа', 'Скрытность', 'Уход за животными'],
  'Плут': ['Акробатика', 'Атлетика', 'Восприятие', 'Обман', 'Запугивание', 'Анализ', 'Ловкость рук', 'Проницательность', 'Убеждение', 'Скрытность'],
  'Чародей': ['Магия', 'Обман', 'Запугивание', 'Проницательность', 'Убеждение', 'Религия'],
  'Колдун': ['Магия', 'Обман', 'Запугивание', 'История', 'Анализ', 'Природа', 'Религия'],
  'Волшебник': ['Магия', 'История', 'Проницательность', 'Медицина', 'Анализ', 'Религия'],
  'Изобретатель': ['Анализ', 'История', 'Ловкость рук', 'Магия', 'Медицина', 'Природа', 'Восприятие', 'Проницательность']
};
const MC_SKILL_CLASSES = { 'Бард': 1, 'Плут': 1, 'Следопыт': 1 };
function parseSkillCount(text) {
  const m = /Навыки[:\s]*Выберите\s+([^\n]{0,40})/i.exec(text);
  const seg = (m ? m[1] : '').toLowerCase();
  const map = { 'один': 1, 'одну': 1, 'одно': 1, 'два': 2, 'две': 2, 'три': 3, 'четыре': 4, 'пять': 5 };
  const wm = /(один|одну|одно|два|две|три|четыре|пять|\d)/.exec(seg);
  if (wm) return map[wm[1]] || parseInt(wm[1], 10) || null;
  return null;
}
function buildSkillRule(name, text, official) {
  let count = parseSkillCount(text);
  if (!count) count = 2;
  const hasPool = official && Object.prototype.hasOwnProperty.call(SKILL_POOLS, name) && SKILL_POOLS[name];
  const pool = hasPool ? SKILL_POOLS[name].slice() : null;
  const mc = (official && MC_SKILL_CLASSES[name]) ? 1 : 0;
  return { count: count, pool: pool, mc: mc };
}

/* Правила заклинаний: разбор таблицы уровней класса (заговоры, известные заклинания, макс. уровень ячеек) */
function tablesOf(html) {
  const out = [];
  const re = /<table[^>]*>([\s\S]*?)<\/table>/gi;
  let m;
  while ((m = re.exec(html))) {
    const rows = [];
    const rr = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let r;
    while ((r = rr.exec(m[1]))) {
      const cells = [];
      const cr = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
      let cd;
      while ((cd = cr.exec(r[1]))) cells.push(oneLine(plain(cd[1])));
      rows.push(cells);
    }
    out.push(rows);
  }
  return out;
}
function cellNum(v) {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s || s === '-' || s === '—' || s === '–') return null;
  const m = /^[+]?(\d+)/.exec(s);
  return m ? parseInt(m[1], 10) : null;
}
function parseSpellRule(html, text) {
  const ts = tablesOf(html);
  for (const rows of ts) {
    if (!rows.length) continue;
    const hdr = rows[0], hs = hdr.join(' | ');
    if (!/^Уровень/i.test(hdr[0] || '')) continue;
    if (!/Ячейки заклинаний/i.test(hs)) continue;
    if (!(/Бонус мастерства/i.test(hs) && /Умения/i.test(hs))) continue;
    const iB = hdr.findIndex((h) => /Бонус мастерства/i.test(h));
    const iC = hdr.findIndex((h) => /Известные заговоры/i.test(h));
    const iK = hdr.findIndex((h) => /^Известные заклинания/i.test(h) && !/заговоры/i.test(h));
    const iS = hdr.findIndex((h) => /Ячейки заклинаний/i.test(h));
    const iL = hdr.findIndex((h) => /Уровень ячеек/i.test(h));
    const data = rows.filter((r) => r.length > 1 && iB >= 0 && /^[+-]\d+$/.test(String(r[iB] || '').trim()));
    if (data.length < 20) continue;
    const lvls = data.map((r) => parseInt(r[0], 10)).filter((v) => v >= 1 && v <= 20);
    if (lvls.length < 20) continue;
    const cantrips = new Array(21).fill(0), maxLevel = new Array(21).fill(0), known = new Array(21).fill(0);
    const hasKnown = iK >= 0;
    for (const r of data) {
      const lv = parseInt(r[0], 10);
      if (!(lv >= 1 && lv <= 20)) continue;
      if (iC >= 0) { const v = cellNum(r[iC]); if (v != null) cantrips[lv] = v; }
      if (hasKnown) { const v = cellNum(r[iK]); known[lv] = v == null ? 0 : v; }
      if (iL >= 0) { const sl = cellNum(r[iL]); maxLevel[lv] = sl == null ? 0 : sl; }
      else {
        const cells = r.slice(iS);
        maxLevel[lv] = cells.reduce((mx, v, idx) => { const n = cellNum(v); return (n != null && n > 0) ? Math.max(mx, idx + 1) : mx; }, 0);
      }
    }
    const anySpell = maxLevel.some((v) => v > 0) || cantrips.some((v) => v > 0);
    if (!anySpell) return null;
    if (hasKnown) return { kind: 'known', cantrips, known, maxLevel, ability: null, half: false };
    const pm = /модификатору\s+(Интеллекта|Мудрости|Харизмы)\s*\+\s*(половин|уровень|уровня)/i.exec(text);
    let ability = null, half = false;
    if (pm) {
      ability = /Интеллекта/.test(pm[1]) ? 'int' : /Мудрости/.test(pm[1]) ? 'wis' : 'cha';
      half = /половин/i.test(pm[2]);
    }
    return { kind: 'prepared', cantrips, known: null, maxLevel, ability: ability, half: half };
  }
  return null;
}

/* ---------- Подклассы: вытаскиваем секции-подклассы из HTML класса ---------- */
// Служебные разделы, которые не являются подклассами (классовые умения, стили, доп. правила).
const SUBCLASS_SKIP = {
  'Друид': ['Изучение дикого облика'],
  'Воин': ['УлучшениЯ огнестрельного оружия'],
  'Волшебник': ['Искусства'],
  'Изобретатель': ['Инфузии изобретателя'],
  'Колдун': ['Таинственные воззвания'],
  'Алхимик': ['Открытия'],
  'Альтернативный Воин': ['Боевые стили', '2 ступень', '3 ступень', '4 ступень', '5 ступень', 'Зачарованные выстрелы', 'Чертежи', 'Руны', 'Пайки'],
  'Альтернативный монах': ['Техники'],
  'Воевода': ['Боевые стили Воеводы', '2 ступень', '3 ступень', '4 ступень', '5 ступень'],
  'Кровавый охотник': ['МУТАГЕНЫ', 'Проклятья крови'],
  'Савант': ['Руны'],
  'Шаман': ['Тотемы']
};
function parseSubclasses(html, clsName, hbClass) {
  const src = String(html || '');
  const re = /<h2[^>]*>([\s\S]*?)<\/h2>/gi;
  const hs = []; let m;
  while ((m = re.exec(src))) hs.push({ start: m.index, end: m.index + m[0].length, name: oneLine(plain(m[1])) });
  const skip = SUBCLASS_SKIP[clsName] || [];
  const out = [], seen = {};
  let group = hbClass ? 'hb' : 'official';
  for (let i = 0; i < hs.length; i++) {
    const h = hs[i];
    if (/unearthed arcana|unofficial/i.test(h.name)) { group = 'ua'; continue; }
    if (/homebrew/i.test(h.name)) { group = 'hb'; continue; }
    if (!h.name || h.name.length > 70) continue;
    if (/^(Классовые умения|Углублённая предыстория)/i.test(h.name)) continue;
    if (skip.indexOf(h.name) >= 0) continue;
    const body = src.slice(h.end, i + 1 < hs.length ? hs[i + 1].start : src.length);
    const lm = /<em>[^<]{0,60}?(\d+)\s*-?й?\s*уровень/i.exec(body);
    if (!lm) continue;
    if (body.length < 900) continue;
    if ((body.match(/<h[34][^>]*>/gi) || []).length < 3) continue;
    if (/^\s*<ul>/.test(body)) continue;
    if (seen[h.name]) continue;
    const textFull = plain(body);
    if (textFull.length < 200) continue;
    let lvl = parseInt(lm[1], 10);
    if (!(lvl >= 1 && lvl <= 20)) lvl = 3;
    let srcName = '';
    const sm = /Источник\s*:\s*([^\n]{0,120})/i.exec(textFull);
    if (sm) srcName = sm[1].replace(/[«»"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
    let desc = textFull.replace(/^Источник\s*:[^\n]*\n?/i, '').replace(/Данная\s+«?Unearthed Arcana»?[^\n]*\n?/ig, '').trim();
    desc = desc.slice(0, 240).replace(/\s+\S*$/, '') + (desc.length > 240 ? '…' : '');
    seen[h.name] = 1;
    out.push({ name: h.name, group: group, lvl: lvl, src: srcName, desc: desc, text: textFull.slice(0, 3000) });
  }
  return out;
}
// Уровень получения подкласса у класса обычно один: берём самый частый, аномалии (когда первый <em> — про другую черту) выравниваем.
function normalizeSubLevels(list) {
  list.forEach(function (c) {
    const subs = c.subs || []; if (subs.length < 2) return;
    const counts = {}; subs.forEach(function (s) { counts[s.lvl] = (counts[s.lvl] || 0) + 1; });
    const modal = +Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0];
    if (modal >= 1 && modal <= 20) subs.forEach(function (s) { s.lvl = modal; });
  });
}

function buildClass(rec, flags) {
  const t = splitTitle(rec.title);
  const html = String(rec.html || '');
  const text = plain(html);
  const meta = BASE_CLASS_META[t.name] || {};
  let die = 0;
  const dm = /Кость\s+[Хх]итов[:\s]*(?:1)?[кd](\d+)/i.exec(text) || /(?:1)?[кd](\d+)\s*за каждый уровень/i.exec(text);
  if (dm) die = parseInt(dm[1], 10);
  if (!die || die < 4 || die > 20) die = 8;
  let key = meta.key || KEY_MAP[t.name] || keyFromText(text);
  if (!key) key = 'str';
  let armor = meta.armor;
  if (armor == null) {
    if (/Все доспехи|Тяж[её]лые доспехи/i.test(text)) armor = 2;
    else if (/Средние доспехи|Л[её]гкие доспехи/i.test(text)) armor = 1;
    else armor = 0;
  }
  let saves = '';
  const sm = /Спасброски[:\s]*([^\n]{0,60})/.exec(text);
  if (sm) saves = oneLine(sm[1]).slice(0, 60);
  let hit = '';
  const hm = /Кость\s+[Хх]итов[:\s]*([^\n]{0,60})/.exec(text);
  if (hm) hit = oneLine(hm[1]).slice(0, 60);
  const official = !rec.homebrew && !(flags && flags.pack);
  const skillRule = buildSkillRule(t.name, text, official);
  let spellRule = parseSpellRule(html, text);
  if (!spellRule && official) spellRule = { kind: 'none', cantrips: new Array(21).fill(0), known: null, maxLevel: new Array(21).fill(0), ability: null, half: false };
  const subs = parseSubclasses(html, t.name, !!rec.homebrew || !!(flags && flags.pack));
  const out = { name: t.name, en: t.en, src: rec.source || '', hb: !!rec.homebrew, pack: !!(flags && flags.pack), die, key, armor, saves, hit, skillRule, spellRule, text: text.slice(0, 12000) };
  if (subs.length) out.subs = subs;
  return out;
}

/* ---------- Заклинания / предметы ---------- */
function buildSpell(rec, flags) {
  const t = splitTitle(rec.title);
  const lvl = rec.level != null ? +rec.level : (/^(\d+)\s*уровень/m.exec(rec.subtitle || '') ? +RegExp.$1 : /Заговор/.test(rec.subtitle || '') ? 0 : null);
  return { name: t.name, en: t.en, level: lvl == null ? 0 : lvl, school: rec.school || '', classes: Array.isArray(rec.classes) ? rec.classes : [], src: rec.source || '', hb: !!rec.homebrew, pack: !!(flags && flags.pack), desc: oneLine(rec.desc || '').slice(0, 260) };
}
function buildItem(rec, flags) {
  const t = splitTitle(rec.title);
  return { name: t.name, en: t.en, type: rec.itemType || '', rarity: rec.rarity || '', src: rec.source || '', hb: !!rec.homebrew, pack: !!(flags && flags.pack), desc: oneLine(rec.desc || '').slice(0, 240) };
}

/* ---------- Сборка ---------- */
const races = (core.races || []).map((r) => buildRace(r));
const racesHb = (core['races-hb'] || []).map((r) => buildRace(r, { pack: false }));
const classes = (core.classes || []).map((r) => buildClass(r));
const classesHb = (core['classes-hb'] || []).map((r) => buildClass(r));
normalizeSubLevels(classes);
normalizeSubLevels(classesHb);
const spells = (items_.spells || []).map((r) => buildSpell(r));
const spellsHb = (items_['spells-hb'] || []).map((r) => buildSpell(r));
const items = (items_.items || []).map((r) => buildItem(r));
const itemsHb = (items_['items-hb'] || []).map((r) => buildItem(r));

for (const p of pack) {
  const kind = p.kind || p.type;
  if (kind === 'races' || kind === 'race') races.push(buildRace({ title: p.title, html: p.html, source: p.subtitle || 'Кастомный набор' }, { pack: true }));
  else if (kind === 'classes' || kind === 'class') classes.push(buildClass({ title: p.title, html: p.html, source: p.subtitle || 'Кастомный набор' }, { pack: true }));
  else if (kind === 'spells' || kind === 'spell') spells.push(buildSpell({ title: p.title, subtitle: p.subtitle, level: p.level, school: p.school, classes: p.classes, desc: p.desc, source: 'Кастомный набор' }, { pack: true }));
  else if (kind === 'items' || kind === 'item') items.push(buildItem({ title: p.title, desc: p.desc, itemType: p.itemType, rarity: p.rarity, source: 'Кастомный набор' }, { pack: true }));
}

const SKILLS = [
  ['Акробатика', 'dex'], ['Атлетика', 'str'], ['Анализ', 'int'], ['Восприятие', 'wis'], ['Выживание', 'wis'],
  ['Выступление', 'cha'], ['Запугивание', 'cha'], ['История', 'int'], ['Ловкость рук', 'dex'], ['Магия', 'int'],
  ['Медицина', 'wis'], ['Обман', 'cha'], ['Природа', 'int'], ['Проницательность', 'wis'], ['Религия', 'int'],
  ['Скрытность', 'dex'], ['Убеждение', 'cha'], ['Уход за животными', 'wis']
];

const out = {
  generated: new Date().toISOString().slice(0, 10),
  source: 'dnd.su (кодекс) + кастомный набор',
  races: races.concat(racesHb),
  classes: classes.concat(classesHb),
  skills: SKILLS,
  spells: spells.concat(spellsHb),
  items: items.concat(itemsHb)
};

const js = '/* Сгенерировано tools/build-builder-data.cjs из данных кодекса. Не редактировать вручную. */\nwindow.CODEX_BUILDER = ' + JSON.stringify(out) + ';\n';
fs.writeFileSync(path.join(ROOT, 'data', 'builder-data.js'), js, 'utf8');

/* ---------- Отчёт ---------- */
const allR = out.races, allC = out.classes;
const subCount = allR.reduce((n, r) => n + (r.subs ? r.subs.length : 0), 0);
const namedSub = allR.filter((r) => r.subs && r.subs.length).length;
const noBonus = allR.filter((r) => !Object.keys(r.bonus).length && !r.flex);
const flexOnly = allR.filter((r) => r.flex && !Object.keys(r.bonus).length);
console.log('races:', allR.length, '(official', races.length - pack.filter(p => /race/i.test(p.kind || p.type)).length - racesHb.length, 'hb', racesHb.length, 'pack', pack.filter(p => /race/i.test(p.kind || p.type)).length + ')');
console.log('races with subs:', namedSub, 'subraces:', subCount);
console.log('races without any bonus:', noBonus.length, noBonus.slice(0, 12).map((r) => r.name).join(', '));
console.log('flex-only races:', flexOnly.length, flexOnly.slice(0, 10).map((r) => r.name).join(', '));
console.log('elf test:', JSON.stringify({ name: allR.find(r => r.name === 'Эльф' && !r.hb)?.bonus, subs: allR.find(r => r.name === 'Эльф' && !r.hb)?.subs?.map(s => s.name + '=' + bonusText(s.bonus) + (s.flex ? '/flex' : '')) }));
console.log('dwarf test:', JSON.stringify({ name: allR.find(r => r.name === 'Дварф' && !r.hb)?.bonus, flex: allR.find(r => r.name === 'Дварф' && !r.hb)?.flex, subs: allR.find(r => r.name === 'Дварф' && !r.hb)?.subs?.map(s => s.name + '=' + bonusText(s.bonus) + (s.flex ? '/flex' : '')) }));
console.log('classes:', allC.length, 'no-key:', allC.filter(c => c.key === 'str' && !BASE_CLASS_META[c.name]).length, 'dies:', allC.map(c => c.name + ' d' + c.die + ' ' + c.key + ' a' + c.armor).join(' | ').slice(0, 900));
console.log('SUBCLASSES:', allC.reduce((n, c) => n + ((c.subs || []).length), 0), 'classes with subs:', allC.filter(c => (c.subs || []).length).length, '| by class:', allC.filter(c => (c.subs || []).length).map(c => c.name + '=' + c.subs.length + '(' + c.subs[0].lvl + ')').join(', '));
console.log('SKILL RULES:', allC.map(c => c.name + ': есть=' + (c.skillRule ? c.skillRule.count : '?') + (c.skillRule && c.skillRule.pool ? ' из ' + c.skillRule.pool.length : ' любые') + (c.skillRule && c.skillRule.mc ? ' mc+' + c.skillRule.mc : '')).join(' | '));
console.log('SPELL RULES:', allC.map(c => c.name + ': ' + (c.spellRule ? c.spellRule.kind + (c.spellRule.kind === 'prepared' ? '(' + c.spellRule.ability + (c.spellRule.half ? ',half' : '') + ')' : '') + ' c1=' + c.spellRule.cantrips[1] + ' k1=' + (c.spellRule.known ? c.spellRule.known[1] : '-') + ' k5=' + (c.spellRule.known ? c.spellRule.known[5] : '-') + ' L5=' + c.spellRule.maxLevel[5] + ' L20=' + c.spellRule.maxLevel[20] : 'нет (лимит не применяется)')).join(' | '));
console.log('spells:', out.spells.length, 'hb:', out.spells.filter(s => s.hb).length, 'pack:', out.spells.filter(s => s.pack).length, 'items:', out.items.length);
console.log('file size MB:', (js.length / 1048576).toFixed(2));
