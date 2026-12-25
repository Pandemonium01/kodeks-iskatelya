'use strict';
/* Собирает data/subclass-spells.js: заклинания подклассов dnd.su для конструктора героя и игрового стола.
   Источники: data/d1-core.js (HTML классов и подклассов), data/d2-spells-items.js (каталог заклинаний),
   data/builder-data.js (структура классов/подклассов) и data/custom-content.js.
   Из каждого подкласса берутся:
   - таблицы заклинаний (домены, клятвы, патроны, круги, расширенные списки, варианты стихий/фаз/типов);
   - заклинания, которые подкласс выдаёт в тексте умений («вы изучаете…», «можете наложить…» и т.п.);
   - недостающие/повреждённые записи каталога выносятся в extraSpells (клиент добавляет их к списку заклинаний). */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');

function loadInto(ctx, rel) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) return;
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: rel });
}
const ctx = { window: {} };
ctx.window.window = ctx.window;
vm.createContext(ctx);
loadInto(ctx, 'data/d1-core.js');
loadInto(ctx, 'data/d2-spells-items.js');
loadInto(ctx, 'data/builder-data.js');
loadInto(ctx, 'data/custom-content.js');

const core = ctx.window.__CODEX_PARTS[0];
const dataPart = ctx.window.__CODEX_PARTS.find(function (p) { return p && Array.isArray(p.spells); });
const B = ctx.window.CODEX_BUILDER || {};
const PACK = Array.isArray(ctx.window.CODEX_CUSTOM_PACK) ? ctx.window.CODEX_CUSTOM_PACK : [];

function decode(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ').replace(/&mdash;|&ndash;|&#8212;|&#8211;/g, '—')
    .replace(/&laquo;|&#171;/g, '«').replace(/&raquo;|&#187;/g, '»')
    .replace(/&quot;|&#34;/g, '"').replace(/&#39;|&apos;|&rsquo;|&#8217;/g, "'")
    .replace(/&hellip;|&#8230;/g, '…').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(+n); })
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
  return m ? { name: m[1].trim(), en: m[2].trim() } : { name: t, en: '' };
}
function normKey(s) {
  return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[’‘`]/g, "'").replace(/[^a-zа-я0-9]+/g, '');
}

/* Логика секций подклассов повторяет tools/build-builder-data.cjs, чтобы HTML-секции совпали с builder-data. */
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
function rawSubs(html, clsName, hbClass) {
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
    seen[h.name] = 1;
    out.push({ name: h.name, group: group, lvl: +(lm[1] || 3), body: body });
  }
  return out;
}

/* ---------- Резолвер заклинаний по ID из URL и описанию (чинит «Комментарии» и обрезанные названия) ---------- */
const rawById = {};
const rawList = [];
const rawSpells = dataPart ? [].concat(dataPart.spells || [], dataPart['spells-hb'] || []) : [];
rawSpells.forEach(function (s) {
  const url = String(s.url || '');
  const um = /\/(homebrew\/)?spells\/(\d+)-/.exec(url);
  if (!um) return;
  const desc = String(s.desc || '');
  const dm = /^«([^»]+)»\s*-\s*([\s\S]*)$/.exec(desc);
  if (!dm) return;
  const tail = dm[2];
  if (!/заклинание|заговор/i.test(tail)) return;
  let nm = dm[1].trim(), en = '';
  const pm = /^(.+?)\s*\(([^()]*)\)\s*$/.exec(nm);
  if (pm) { nm = pm[1].trim(); en = pm[2].trim(); }
  let level = null;
  const lm = /(\d+)-?го\s+уровня/i.exec(tail) || /(\d+)\s*уровня/i.exec(tail);
  if (lm) level = +lm[1];
  else if (/заговор/i.test(tail)) level = 0;
  if (level == null) level = +s.level || 0;
  let school = '';
  const sm = /школы\s*«([^»]+)»/.exec(tail);
  if (sm) school = sm[1]; else school = s.school || '';
  const kind = um[1] ? 'hb' : 'base';
  const rec = { key: kind + ':' + um[2], id: +um[2], kind: kind, name: nm, en: en, level: level, school: school, desc: oneLine(desc).slice(0, 260), url: url };
  rawList.push(rec);
  if (!rawById[rec.key] || (rawById[rec.key].name === 'Комментарии' && rec.name !== 'Комментарии')) rawById[rec.key] = rec;
});
const byEn = {}, byRu = {};
rawList.forEach(function (r) { if (r.en && !byEn[normKey(r.en)]) byEn[normKey(r.en)] = r; if (r.name && !byRu[normKey(r.name)]) byRu[normKey(r.name)] = r; });

function linksIn(html) {
  const out = [];
  const re = /<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi; let m;
  while ((m = re.exec(html))) {
    const pm = /\/(homebrew\/)?spells\/(\d+)-([^\/"?#]+)\/?/i.exec(m[1]);
    if (!pm) continue;
    const text = oneLine(plain(m[2]));
    if (!text) continue; // пустые якоря-заглушки на dnd.su
    const slug = pm[3];
    const clean = text.replace(/[\s,;*]+$/g, '');
    let ru = clean, en = '';
    const tm = /^(.*?)\s*\[([^\]]+)\]$/.exec(clean);
    if (tm) { ru = tm[1].trim(); en = tm[2].trim(); }
    else { const bi = clean.indexOf('['); if (bi > 0) { en = clean.slice(bi + 1).replace(/\]/g, '').trim(); ru = clean.slice(0, bi).trim(); } }
    ru = ru.replace(/\s*\*+\s*$/g, '').trim();
    out.push({ n: ru, e: en.trim(), slug: slug, id: +pm[2], hb: !!pm[1], href: m[1].replace(/^https?:\/\/dnd\.su/, ''), raw: text });
  }
  return out;
}
function resolveLink(lk) {
  if (lk.id != null) {
    const rec = rawById[(lk.hb ? 'hb' : 'base') + ':' + lk.id];
    if (rec) return rec;
  }
  if (lk.e && byEn[normKey(lk.e)]) return byEn[normKey(lk.e)];
  if (lk.n && byRu[normKey(lk.n)]) return byRu[normKey(lk.n)];
  if (lk.slug) {
    const k = normKey(lk.slug.replace(/_/g, ' '));
    if (byEn[k]) return byEn[k];
  }
  return null;
}
function slugWords(slug) {
  return String(slug || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b([a-z])/g, function (m, c) { return c.toUpperCase(); });
}
function capFirst(s) {
  s = String(s || '').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
function parseCells(rowHtml) {
  return [...String(rowHtml).matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(function (m) {
    const html = m[1];
    return { html: html, text: oneLine(plain(html)), links: linksIn(html) };
  });
}
function parseTable(html) { return (String(html).match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || []).map(parseCells); }
function lvlNum(s) {
  const t = String(s || '').trim();
  if (/^заговор$/i.test(t)) return 0;
  const m = /(\d+)/.exec(t);
  return m ? +m[1] : null;
}
function normCol(h) {
  let t = oneLine(h).replace(/^заклинани[ея]\s+/i, '').trim();
  const map = { 'Воздуха': 'Воздух', 'Огня': 'Огонь', 'Воды': 'Вода', 'Земли': 'Земля', 'гения': 'Гений', 'дао': 'Дао', 'джинна': 'Джинн', 'ифрита': 'Ифрит', 'марид': 'Марид' };
  if (map[t]) return map[t];
  if (map[t.toLowerCase()]) return map[t.toLowerCase()];
  return t;
}
function cleanHeading(h) { return oneLine(h).replace(/^стихия\s*:\s*/i, '').trim(); }

/* ---------- Сопоставление подклассов builder-data и HTML d1-core ---------- */
const packClasses = PACK.filter(function (p) { return /class/i.test(p.kind || p.type || ''); });
const rawRecords = []
  .concat((core.classes || []).map(function (r) { return { r: r, hb: false, pack: false }; }))
  .concat(packClasses.map(function (p) { return { r: { title: p.title, html: p.html }, hb: false, pack: true }; }))
  .concat((core['classes-hb'] || []).map(function (r) { return { r: r, hb: true, pack: false }; }));

const rawBodies = [];
const bClasses = B.classes || [];
if (bClasses.length !== rawRecords.length) {
  console.error('Не совпало число классов: builder=' + bClasses.length + ', raw=' + rawRecords.length);
}
rawRecords.forEach(function (rec, ci) {
  const bcls = bClasses[ci];
  if (!bcls) return;
  const rn = splitTitle(rec.r.title).name;
  if (rn !== bcls.name) {
    console.error('Порядок классов не совпал на #' + ci + ': raw=' + rn + ', builder=' + bcls.name);
    return;
  }
  const rs = rawSubs(rec.r.html || '', bcls.name, rec.hb || rec.pack);
  (bcls.subs || []).forEach(function (bs) {
    const x = rs.find(function (s) { return s.name === bs.name; });
    if (x) rawBodies.push({ cls: bcls.name, sub: bs.name, body: x.body });
  });
});

/* ---------- Извлечение таблиц и заклинаний из умений ---------- */
const subclasses = {};
const extraCandidates = [];
const missingEntries = [];
let totalGroups = 0, totalSpells = 0, tableSubs = 0, featureOnlySubs = 0;

const GRANT_RE = /(изучаете|изучают|изучаешь|осваиваете|выучиваете|получаете\s+возможность|можете(?:\s+[^.;:]{0,70})?\s+(?:наложить|накладывать|сотворить|произносить|использовать)|накладываете\s+заклинание|накладывать\s+заклинание|добавляются\s+в|добавить\s+заклинание|добавляете\s+заклинание|считается\s+для\s+вас|считаются\s+для\s+вас|получаете\s+доступ\s+к\s+заклинани|всегда\s+подготовлен|всегда\s+считается\s+подготовленным|вы\s+можете\s+использовать\s+заклинание|вы\s+получаете\s+заклинани|вам\s+доступны|можете\s+выбрать|наложить\s+следующие\s+заклинания|наложить\s+одно\s+из\s+следующих\s+заклинаний)/i;
const EXCL_RE = /(например|подобно|созданн|создаваем|эффектом\s+заклинани|против\s+заклинани|от\s+заклинани|как\s+если\s+бы|пока\s+действует|накладывает\s+на\s+вас|под\s+эффектом|в\s+виде\s+заклинани|за\s+исключением|как\s+аналог\s+заклинани|наложении\s+заклинани|(?:когда|если|всякий\s+раз|каждый\s+раз)\s+вы\s+(?:накладываете|используете|сотворяете)\s+заклинани|заклинание\s+школы)/i;

rawBodies.forEach(function (item) {
  const cls = item.cls, sub = item.sub, body = item.body;
  const hre = /<h([2-6])[^>]*>([\s\S]*?)<\/h\1>/gi;
  const hs = []; let hm;
  while ((hm = hre.exec(body))) hs.push({ start: hm.index, text: oneLine(plain(hm[2])) });
  const headingBefore = function (pos) { let last = ''; for (const h of hs) { if (h.start <= pos) last = h.text; else break; } return last; };

  const tables = [];
  const tre = /<table[^>]*>[\s\S]*?<\/table>/gi; let tm;
  while ((tm = tre.exec(body))) {
    const rows = parseTable(tm[0]);
    if (!rows.length) continue;
    const header = rows[0].map(function (c) { return c.text; });
    const firstH = (header[0] || '').trim();
    const totalLinks = rows.slice(1).reduce(function (n, r) { return n + r.reduce(function (m, c) { return m + c.links.length; }, 0); }, 0);
    if (!totalLinks) continue;
    if (/^[кd]\d+$/i.test(firstH)) continue; // к100/к10/к6 — случайные таблицы
    if (/эффект|урон|опасност|показатель/i.test(header.join(' | '))) continue;
    tables.push({ idx: tables.length, rows: rows, header: header, heading: headingBefore(tm.index) });
  }

  const groups = [];
  const tableKeys = {};
  const addGroup = function (title, kind) {
    let g = groups.find(function (x) { return x.title === title && x.kind === kind; });
    if (!g) { g = { title: title, kind: kind, spells: [], _seen: {} }; groups.push(g); }
    return g;
  };
  const addSpell = function (g, lk, opt) {
    opt = opt || {};
    const rec = resolveLink(lk);
    let entry;
    if (rec) {
      entry = { n: rec.name, e: rec.en || lk.e || '', l: rec.level, u: opt.u != null ? opt.u : null, id: rec.id, hb: rec.kind === 'hb' };
      tableKeys['r:' + rec.key] = 1; tableKeys['n:' + normKey(rec.name)] = 1;
      extraCandidates.push({ rec: rec, cls: cls, sub: sub });
    } else {
      entry = { n: capFirst(lk.n || ('Заклинание #' + lk.id)), e: lk.e || slugWords(lk.slug), l: opt.l != null ? opt.l : null, u: opt.u != null ? opt.u : null, id: lk.id, hb: !!lk.hb };
      tableKeys['n:' + normKey(entry.n)] = 1;
      missingEntries.push({ entry: entry, cls: cls, sub: sub, lk: lk });
    }
    if (entry.l == null && opt.l != null) entry.l = opt.l;
    const kk = normKey(entry.n) + '|' + (entry.u == null ? '' : entry.u) + '|' + (entry.l == null ? '' : entry.l);
    if (g._seen[kk]) return;
    g._seen[kk] = 1;
    g.spells.push(entry);
  };

  tables.forEach(function (t) {
    const header = t.header, h0 = header[0] || '', cols = header.length, dataRows = t.rows.slice(1);
    const firstCellHasLinks = dataRows.some(function (r) { return r[0] && r[0].links.length > 0; });
    const headerLevel = /уровень/i.test(h0);
    let mode = 'option-rows';
    if (headerLevel && !firstCellHasLinks) mode = 'level-table';
    else if (firstCellHasLinks) mode = 'column-options';

    if (mode === 'level-table') {
      const unit = /уровень\s+заклин/i.test(h0) ? 'spell' : 'class';
      const optCols = cols - 1;
      if (optCols <= 1) {
        let gtitle = '';
        if (tables.length > 1) gtitle = cleanHeading(t.heading) || ('Вариант ' + (t.idx + 1));
        const g = addGroup(gtitle, 'table');
        dataRows.forEach(function (row) {
          if (!row.length) return;
          const rowLvl = lvlNum(row[0].text);
          for (let j = 1; j < row.length; j++) {
            for (const lk of row[j].links) addSpell(g, lk, { u: unit === 'class' ? rowLvl : null, l: unit === 'spell' ? rowLvl : null });
          }
        });
      } else {
        const colTitles = [];
        for (let j = 1; j < cols; j++) colTitles[j] = normCol(header[j] || ('Колонка ' + j));
        dataRows.forEach(function (row) {
          if (!row.length) return;
          const rowLvl = lvlNum(row[0].text);
          for (let j = 1; j < Math.min(row.length, cols); j++) {
            if (!row[j] || !row[j].links.length) continue;
            const g = addGroup(colTitles[j] || ('Вариант ' + j), 'table');
            for (const lk of row[j].links) addSpell(g, lk, { u: unit === 'class' ? rowLvl : null, l: unit === 'spell' ? rowLvl : null });
          }
        });
      }
    } else if (mode === 'column-options') {
      // Например, «Дюнамантия | Хронургия | Гравитургия»: колонки — школы/варианты, ячейки — заклинания.
      const colTitles = [];
      for (let j = 0; j < cols; j++) colTitles[j] = normCol(header[j] || ('Вариант ' + (j + 1)));
      dataRows.forEach(function (row) {
        for (let j = 0; j < row.length; j++) {
          if (!row[j] || !row[j].links.length) continue;
          const g = addGroup(colTitles[j] || ('Вариант ' + (j + 1)), 'table');
          let lvl = null;
          const note = row[j].text;
          if (/заговор/i.test(note)) lvl = 0;
          else { const m = /(\d+)\s*уровень/i.exec(note); if (m) lvl = +m[1]; }
          for (const lk of row[j].links) addSpell(g, lk, { l: lvl });
        }
      });
    } else {
      // Строки-варианты: «Склонность | Заклинание», «Тип великана | Заклинание на 1-м уровне | …», «Божественный домен | Заклинания».
      const colLevels = [];
      for (let j = 1; j < cols; j++) {
        const m = /на\s+(\d+)-?м?\s+уровне/i.exec(header[j] || '');
        colLevels[j] = m ? +m[1] : null;
      }
      dataRows.forEach(function (row) {
        if (!row.length) return;
        const optLabel = row[0].text || '';
        for (let j = 1; j < Math.min(row.length, cols); j++) {
          if (!row[j] || !row[j].links.length) continue;
          const g = addGroup(optLabel || 'Вариант', 'table');
          for (const lk of row[j].links) addSpell(g, lk, { u: colLevels[j] != null ? colLevels[j] : null });
        }
      });
    }
  });

  // Заклинания из умений подкласса (вне таблиц)
  const noT = body.replace(/<table[^>]*>[\s\S]*?<\/table>/gi, ' ');
  const bre = /<(p|li)[^>]*>([\s\S]*?)<\/\1>/gi; let bm;
  const featureMap = {};
  while ((bm = bre.exec(noT))) {
    const blockHtml = bm[2];
    const lks = linksIn(blockHtml);
    if (!lks.length) continue;
    const text = plain(blockHtml);
    lks.forEach(function (lk) {
      const rec = resolveLink(lk);
      const key = rec ? 'r:' + rec.key : 'n:' + normKey(lk.n || lk.e);
      const nameKey = 'n:' + normKey(rec ? rec.name : (lk.n || lk.e));
      if (tableKeys[key] || tableKeys[nameKey]) return;
      if (featureMap[key]) return;
      let idx = text.indexOf(lk.raw);
      if (idx < 0 && lk.n) idx = text.indexOf(lk.n);
      const before = idx >= 0 ? text.slice(Math.max(0, idx - 260), idx) : text.slice(0, 260);
      let sent = before;
      const lastSep = Math.max(sent.lastIndexOf('. '), sent.lastIndexOf('! '), sent.lastIndexOf('? '), sent.lastIndexOf('\n'));
      if (lastSep >= 0) sent = sent.slice(lastSep + 1);
      if (!GRANT_RE.test(sent)) return;
      if (EXCL_RE.test(sent)) return;
      const entry = rec
        ? { n: rec.name, e: rec.en || lk.e || '', l: rec.level, u: null, id: rec.id, hb: rec.kind === 'hb' }
        : { n: capFirst(lk.n || ('Заклинание #' + lk.id)), e: lk.e || slugWords(lk.slug), l: null, u: null, id: lk.id, hb: !!lk.hb };
      if (rec) extraCandidates.push({ rec: rec, cls: cls, sub: sub });
      else missingEntries.push({ entry: entry, cls: cls, sub: sub, lk: lk });
      featureMap[key] = entry;
    });
  }
  const featureSpells = Object.keys(featureMap).map(function (k) { return featureMap[k]; });
  if (featureSpells.length) {
    featureSpells.sort(function (a, b) { return (a.l == null ? 99 : a.l) - (b.l == null ? 99 : b.l) || a.n.localeCompare(b.n, 'ru'); });
    const g = addGroup('Из умений подкласса', 'feature');
    featureSpells.forEach(function (sp) { g.spells.push(sp); });
  }

  // Если у заклинания нет уровня из каталога, но есть уровень открытия у жреца (домены), выводим уровень заклинания 1/2/3/4/5.
  groups.forEach(function (g) {
    g.spells.forEach(function (sp) {
      if (sp.l == null && sp.u != null && cls === 'Жрец') {
        const map = { 1: 1, 3: 2, 5: 3, 7: 4, 9: 5 };
        if (map[sp.u] != null) sp.l = map[sp.u];
      }
    });
    delete g._seen;
  });

  const cleanedGroups = groups.filter(function (g) { return g.spells.length > 0; });
  if (!cleanedGroups.length) return;
  subclasses[cls + '|' + sub] = cleanedGroups.map(function (g) { return { t: g.title, k: g.kind, s: g.spells }; });
  const hasTables = cleanedGroups.some(function (g) { return g.kind === 'table'; });
  if (hasTables) tableSubs++; else featureOnlySubs++;
  cleanedGroups.forEach(function (g) { totalGroups++; totalSpells += g.spells.length; });
});

/* ---------- Дополнение каталога: корректные названия/уровни для повреждённых записей и новые заклинания ---------- */
const bNames = {}, bEns = {};
(B.spells || []).forEach(function (sp) {
  if (sp.name) bNames[normKey(sp.name)] = 1;
  if (sp.en) bEns[normKey(sp.en)] = 1;
});
const extraMap = {};
function addExtra(obj) {
  const key = normKey(obj.n) + '|' + (obj.l == null ? '' : obj.l);
  if (extraMap[key]) return;
  extraMap[key] = obj;
}
extraCandidates.forEach(function (c) {
  const rec = c.rec;
  const byName = bNames[normKey(rec.name)];
  const byEn = rec.en ? bEns[normKey(rec.en)] : false;
  if (byName || byEn) return;
  addExtra({ n: rec.name, e: rec.en || '', l: rec.level, school: rec.school || '', hb: rec.kind === 'hb', id: rec.id, desc: rec.desc || '' });
});
missingEntries.forEach(function (m) {
  const e = m.entry;
  if (bNames[normKey(e.n)]) return;
  addExtra({ n: e.n, e: e.e || '', l: e.l, school: '', hb: !!e.hb, id: e.id, desc: '' });
});
const extraSpells = Object.keys(extraMap).map(function (k) { return extraMap[k]; }).sort(function (a, b) { return (a.l == null ? 99 : a.l) - (b.l == null ? 99 : b.l) || a.n.localeCompare(b.n, 'ru'); });

const payload = {
  version: 1,
  generated: '2026-12-25',
  source: 'dnd.su: HTML классов (data/d1-core.js) + каталог заклинаний (data/d2-spells-items.js)',
  stats: { subclasses: Object.keys(subclasses).length, tableSubclasses: tableSubs, featureOnlySubclasses: featureOnlySubs, groups: totalGroups, spells: totalSpells, extraSpells: extraSpells.length },
  subclasses: subclasses,
  extraSpells: extraSpells
};
const outFile = path.join(ROOT, 'data', 'subclass-spells.js');
const js = '/* Автогенерация: node tools/build-subclass-spells.cjs\n' +
  '   Заклинания подклассов dnd.su: таблицы доменов/клятв/патронов/кругов/школ и заклинания из умений подклассов.\n' +
  '   Формат: window.CX_SUBCLASS_SPELLS = { subclasses: { "Класс|Подкласс": [{ t: заголовок, k: "table"|"feature", s: [{ n, e, l, u, id, hb }] }] }, extraSpells: [...] }.\n' +
  '   l — уровень заклинания (0 — заговор), u — уровень класса, с которого открывается (если известен). */\n' +
  'window.CX_SUBCLASS_SPELLS = ' + JSON.stringify(payload) + ';\n';
fs.writeFileSync(outFile, js, 'utf8');

console.log('Подклассов с заклинаниями: ' + payload.stats.subclasses + ' (таблицы: ' + tableSubs + ', только умения: ' + featureOnlySubs + ')');
console.log('Групп: ' + totalGroups + ', заклинаний: ' + totalSpells + ', extraSpells: ' + extraSpells.length);
console.log('Файл: ' + outFile + ' (' + js.length + ' символов)');
console.log('Проверка примеров:');
['Жрец|Домен бури', 'Паладин|Клятва преданности', 'Друид|Круг земли', 'Колдун|Гений', 'Чародей|Лунное чародейство', 'Чародей|Душа великана', 'Чародей|Полубог', 'Волшебник|Школа механизмов', 'Волшебник|Магия хронургии', 'Жрец|Домен стихий'].forEach(function (k) {
  const gs = subclasses[k];
  if (!gs) { console.log('  ' + k + ' — НЕТ'); return; }
  console.log('  ' + k + ': ' + gs.map(function (g) { return '[' + (g.t || '—') + '] ' + g.s.length + (g.k === 'feature' ? ' (умения)' : ''); }).join('; '));
});
console.log('Классы с заклинаниями только из умений: ' + Object.keys(subclasses).filter(function (k) { return subclasses[k].every(function (g) { return g.k === 'feature'; }); }).join(' | '));
console.log('extraSpells: ' + extraSpells.map(function (s) { return s.n + ' L' + s.l; }).join(' | ').slice(0, 1400));
