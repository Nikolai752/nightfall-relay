#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Maintenance-time AST migration, not an installed router dependency.
// This tool never rewrites data, HTML, regexes, property keys or LuCI directives.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
let acorn;
try { acorn=require('acorn'); }
catch { acorn=require('internal/deps/acorn/acorn/dist/acorn'); }
const here=path.dirname(fileURLToPath(import.meta.url));
const dictionary=JSON.parse(fs.readFileSync(path.join(here,'../src/i18n/en.json'),'utf8'));
const argv=process.argv.slice(2), write=argv.includes('--write'), list=argv.includes('--list'), check=argv.includes('--check');
const file=argv.find(x=>!x.startsWith('--'));
if(!file||[write,list,check].filter(Boolean).length>1)throw Error('usage: node --expose-internals scripts/localize-ui.mjs FILE [--write|--list|--check]');
const source=fs.readFileSync(file,'utf8');
const parse=s=>acorn.parse(s,{ecmaVersion:'latest',allowReturnOutsideFunction:true,locations:true});
const ast=parse(source), replacements=[], unmapped=[], issues=[];
let authored=0, localized=0;
const cyr=/[\u0400-\u04ff]/;
function textLiteral(n,p){
 if(typeof n.value!=='string')return;
 const translationCall=p?.type==='CallExpression'&&p.callee.type==='Identifier'&&p.callee.name==='relayT';
 if(translationCall){
  if(p.arguments[0]===n&&cyr.test(n.value)){
   if(p.arguments.length!==2||p.arguments[1].type!=='Literal'||typeof p.arguments[1].value!=='string'||!p.arguments[1].value||cyr.test(p.arguments[1].value))issues.push(`Invalid relayT at line ${n.loc.start.line}`);
   else localized++;
  }
  return;
 }
 if(n.value==='ru-RU'&&!p?.directive){
  // Locale literals in the generated helper must remain constants, not recur.
  if(p?.type==='ConditionalExpression'&&p.test?.name==='relayEnglish')return;
  replacements.push({start:n.start,end:n.end,text:'relayLocale'});return;
 }
 if(n.value==='<0,01'){replacements.push({start:n.start,end:n.end,text:"relayT('<0,01','<0.01')"});return;}
 if(!cyr.test(n.value))return;
 authored++;
 if((p.type==='Property'&&p.key===n&&!p.computed)||p.type==='ImportDeclaration'||p.type==='ExportNamedDeclaration'){
  issues.push(`Non-display literal at line ${n.loc.start.line}: ${JSON.stringify(n.value)}`);return;
 }
 if(!Object.hasOwn(dictionary,n.value)){unmapped.push(n.value);return;}
 const english=dictionary[n.value];
 if(!english||cyr.test(english))issues.push(`Invalid EN mapping for ${JSON.stringify(n.value)}`);
 else replacements.push({start:n.start,end:n.end,text:`relayT(${source.slice(n.start,n.end)},${JSON.stringify(english)})`});
}
function visit(n,p){
 if(!n||typeof n!=='object')return;
 if(n.type==='Literal')textLiteral(n,p);
 if(n.type==='TemplateElement'&&cyr.test(n.value.raw))issues.push(`Template literal requires manual localization at line ${n.loc.start.line}`);
 for(const k of Object.keys(n)){if(['loc','range','start','end'].includes(k))continue;const v=n[k];if(Array.isArray(v))v.forEach(x=>visit(x,n));else if(v&&typeof v==='object'&&typeof v.type==='string')visit(v,n);}
}
visit(ast,null);
const missing=[...new Set(unmapped)];
if(list){console.log(JSON.stringify({missing,issues,authored,localized},null,2));process.exit(issues.length?1:0);}
if(issues.length||missing.length){console.error(JSON.stringify({missing,issues},null,2));process.exit(1);}
if(check){if(replacements.length){console.error(`${replacements.length} strings remain to localize`);process.exit(1);} console.log(`Checked ${localized} localized literals.`);process.exit(0);}
let output=source;
for(const r of replacements.sort((a,b)=>b.start-a.start))output=output.slice(0,r.start)+r.text+output.slice(r.end);
if(!ast.body.some(s=>s.type==='VariableDeclaration'&&s.declarations.some(d=>d.id.name==='relayLocale'))){
 // The native route provides language; never infer or rewrite client data.
 // No navigator-based guessing: explicit LuCI language (en or ru etc.) takes priority.
 const helper=`\n// Presentation language follows LuCI. Authored strings only; device data is untouched.\nconst relayLanguage = [L?.env?.language,L?.env?.lang,document.documentElement.lang].find(v=>typeof v==='string'&&v&&v.toLowerCase()!=='auto')||'ru';\nconst relayEnglish = /^en(?:[-_]|$)/i.test(relayLanguage);\nconst relayLocale = relayEnglish ? 'en-GB' : 'ru-RU';\nconst relayT = (ru,en)=>relayEnglish?en:ru;\n`;
 const pos=ast.body.find(s=>!s.directive&&!(s.type==='ExpressionStatement'&&typeof s.expression.value==='string'&&s.expression.value.startsWith('require ')))?.start;
 if(pos==null)throw Error('Cannot locate UI module header');
 output=output.slice(0,pos)+helper+output.slice(pos);
}
// CSV numeric columns follow the selected UI locale; keep the semicolon delimiter.
output=output.replace("const num=v=>ok(v)?String(v).replace('.',','):'';", "const num=v=>ok(v)?(relayEnglish?String(v):String(v).replace('.',',')):'';");
parse(output);
if(write)fs.writeFileSync(file,output);
else process.stdout.write(output);
