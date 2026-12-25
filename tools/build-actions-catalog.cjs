/* Добавляет в data/actions-catalog.js новые заклинания из кастомного набора (data/builder-data.js pack).
   Запуск: node tools/build-actions-catalog.cjs */
'use strict';
const fs=require('fs'), path=require('path'), vm=require('vm');
const ROOT=path.resolve(__dirname,'..');
function load(file){ const ctx={console}; ctx.window=ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(ROOT,file),'utf8'),ctx,{filename:file}); return ctx.window; }
const B=load('data/builder-data.js').CODEX_BUILDER||{};
const catFile=path.join(ROOT,'data','actions-catalog.js');
let cat=load('data/actions-catalog.js').CX_ACTIONS_CATALOG||{spells:[],skills:[]};
cat.spells=Array.isArray(cat.spells)?cat.spells:[]; cat.skills=Array.isArray(cat.skills)?cat.skills:[];
if(!cat.skills.length){ cat.skills=(B.skills||[]).map(function(x){ return Array.isArray(x)?{n:x[0],a:x[1]}:{n:x.name||x.n,a:x.ability||x.a}; }); }
const have={}; cat.spells.forEach(function(s){ if(s&&s.n) have[String(s.n).toLowerCase()]=1; });
let added=0;
(B.spells||[]).forEach(function(sp){ if(!sp.pack) return; const k=String(sp.name||'').toLowerCase(); if(!k||have[k]) return; have[k]=1; cat.spells.push({n:sp.name,l:sp.level,s:sp.school||''}); added++; });
const header='/* Полный каталог заклинаний и навыков для действий героя (window.CX_ACTIONS_CATALOG).\n   Собран из data/builder-data.js: '+cat.spells.length+' заклинаний, '+cat.skills.length+' навыков; новые кастомные заклинания добавляются tools/build-actions-catalog.cjs. */\n';
fs.writeFileSync(catFile, header+'window.CX_ACTIONS_CATALOG = '+JSON.stringify(cat)+';\n','utf8');
console.log('actions-catalog: spells='+cat.spells.length+' skills='+cat.skills.length+' added='+added+' packSpells='+(B.spells||[]).filter(function(s){return s.pack;}).length);
