'use strict';
'require view';
'require rpc';

/* SPDX-License-Identifier: Apache-2.0. Narrow, foreground-only dashboard for LuCI.
 * SVG stroke, time grid and accent area adapted from Nightfall Resource Monitor.
 * Browser receives only a local, read-only snapshot. No CDN, plugins or stored telemetry. */

// Presentation language follows LuCI. Authored strings only; device data is untouched.
const relayLanguage = [L?.env?.language,L?.env?.lang,document.documentElement.lang].find(v=>typeof v==='string'&&v&&v.toLowerCase()!=='auto')||'ru';
const relayEnglish = /^en(?:[-_]|$)/i.test(relayLanguage);
const relayLocale = relayEnglish ? 'en-GB' : 'ru-RU';
const relayT = (ru,en)=>relayEnglish?en:ru;
const sample = rpc.declare({object:'nightfall.relay',method:'snapshot',reject:true});
const listNames=rpc.declare({object:'nightfall.relay.names',method:'list',reject:true});
const saveName=rpc.declare({object:'nightfall.relay.names',method:'set',params:['mac','name'],reject:true});
const readHistory=rpc.declare({object:'nightfall.relay',method:'history',reject:true});
const readClientHistory=rpc.declare({object:'nightfall.relay',method:'clientHistory',params:['ifname','mac'],reject:true});
const setLedOptions=rpc.declare({object:'nightfall.relay',method:'ledNight',params:['from','to','options'],reject:true});
const setLedNight=rpc.declare({object:'nightfall.relay',method:'ledNight',params:['from','to'],reject:true});
const historyInterval=30000, namesInterval=30000;
const updateAccess=rpc.declare({object:'session',method:'access',params:['scope','object','function'],expect:{access:false}});
const updateStatus=rpc.declare({object:'nightfall.relay.update',method:'status',reject:true});
const updateCheck=rpc.declare({object:'nightfall.relay.update',method:'check',params:['automatic'],reject:true});
const updateInstall=rpc.declare({object:'nightfall.relay.update',method:'install',params:['version','sha256'],reject:true});

const ms=5000, cap=301, svgNS='http://www.w3.org/2000/svg';
const fmt=new Intl.NumberFormat(relayLocale,{maximumFractionDigits:1});
const clock=new Intl.DateTimeFormat(relayLocale,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const hhmm=new Intl.DateTimeFormat(relayLocale,{hour:'2-digit',minute:'2-digit'});
const ok=n=>typeof n==='number' && Number.isFinite(n);
const unit=(n,u)=>ok(n)?fmt.format(n).replace('-','−')+(u?' '+u:''):'—';
// Per-browser conveniences only; nothing is written to the router.
function load(k,d){try{const v=JSON.parse(localStorage.getItem('nightfall-relay:'+k));if(k==='privacyMode'&&['none','addresses','screenshot'].includes(v))return v;if(typeof d==='boolean')return typeof v==='boolean'?v:d;
 if(k==='names'&&v&&typeof v==='object'&&!Array.isArray(v))return Object.fromEntries(Object.entries(v).filter(([a,b])=>/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(a)&&typeof b==='string'&&b.length<=40).slice(0,512));
 if(k==='places'&&Array.isArray(v))return v.filter(x=>x&&typeof x.name==='string'&&x.name.length<=30&&Number.isFinite(x.signal)&&x.signal>=-150&&x.signal<=0).slice(-8).map(x=>({name:x.name,signal:x.signal,...(Number.isFinite(x.min)&&Number.isFinite(x.max)&&x.min>=-150&&x.max<=0&&x.max>=x.min?{min:x.min,max:x.max,spread:x.max-x.min}:{}),...(typeof x.id==='string'&&x.id.length<=64?{id:x.id}:{}),...(typeof x.group==='string'&&/^[0-9a-f:]{17}\|[0-9]{4}\|[0-9]{1,3}$/.test(x.group)?{group:x.group}:{})}));
 return d}catch(_){return d}}
function store(k,v){try{localStorage.setItem('nightfall-relay:'+k,JSON.stringify(v))}catch(_){}}
// Presentation only: keep actual identities for association matching and RPC.
let privacyMode='none';
const aliases={client:new Map(),ssid:new Map(),place:new Map(),host:new Map()};
const goodMac=v=>typeof v==='string'&&/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(v);
const goodName=v=>typeof v==='string'&&v===v.trim()&&Array.from(v).length<=40&&!/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/.test(v);
let nameData={manual:{},upstream:{},now:0,mono:0},legacyNames={},nameWriteAllowed=false;
const shortSource={manual:relayT('Своё имя',"Custom name"),legacy:relayT('Этот браузер',"This browser"),upstreamManual:relayT('Основной роутер',"Main router"),localDHCP:relayT('Локальный DHCP',"Local DHCP"),upstreamDHCP:relayT('DHCP роутера',"Router DHCP"),unknown:relayT('Без имени',"Unnamed")};
const labelSources={manual:relayT('Своё имя · ретранслятор',"Custom name · relay"),legacy:relayT('Своё имя · этот браузер',"Custom name · this browser"),upstreamManual:relayT('Имя основного роутера',"Main router name"),localDHCP:relayT('Локальная DHCP-аренда',"Local DHCP lease"),upstreamDHCP:relayT('DHCP основного роутера',"Main router DHCP"),unknown:relayT('Имя не определено',"Name unknown")};
function acceptNames(v){
 if(!v||v.ok!==true||!v.manual||typeof v.manual!=='object'||Array.isArray(v.manual)||!v.upstream||typeof v.upstream!=='object'||Array.isArray(v.upstream)||!Number.isSafeInteger(v.now))return false;
 let manual={},upstream={};for(const [mac,n] of Object.entries(v.manual).slice(0,512))if(goodMac(mac)&&goodName(n)&&n)manual[mac]=n;
 for(const [mac,labels] of Object.entries(v.upstream).slice(0,1024)){if(!goodMac(mac)||!labels||typeof labels!=='object')continue;let item={};for(const source of ['manual','dhcp']){const l=labels[source];if(l&&goodName(l.name)&&l.name&&Number.isSafeInteger(l.expires)&&l.expires>v.now&&l.expires<=v.now+600)item[source]=l}upstream[mac]=item;}
 nameData={manual,upstream,now:v.now,mono:performance.now()};return true;
}
function clientName(c){const mac=c.mac,local=nameData.manual[mac],legacy=legacyNames[mac],remote=nameData.upstream[mac];
 const fresh=l=>l&&l.expires>nameData.now+Math.max(0,performance.now()-nameData.mono)/1000;
 if(local)return {name:local,source:'manual'};if(legacy)return {name:legacy,source:'legacy'};
 if(fresh(remote?.manual))return {name:remote.manual.name,source:'upstreamManual',ttl:Math.max(0,Math.ceil(remote.manual.expires-nameData.now-(performance.now()-nameData.mono)/1000))};
 if(c.name)return {name:c.name,source:'localDHCP'};
 if(fresh(remote?.dhcp))return {name:remote.dhcp.name,source:'upstreamDHCP',ttl:Math.max(0,Math.ceil(remote.dhcp.expires-nameData.now-(performance.now()-nameData.mono)/1000))};
 return {name:null,source:'unknown'};
}
function clientLabel(c){const info=clientName(c);if(privacyMode==='screenshot')return named('client',info.name,c.mac);if(info.name)return mask(info.name);
 if(privacyMode==='addresses'){const m=aliases.client;if(!m.has(c.mac))m.set(c.mac,m.size+1);return relayT('Устройство ',"Device ")+m.get(c.mac)}
 return relayT('Устройство ',"Device ")+c.mac;
}

function masked(s){
 // Strip complete address tokens, not IPv6 fragments. Do not mask ordinary
 // HH:MM:SS timestamps, graph units or version numbers in explanatory text.
 return String(s).replace(/(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}/gi,'••:••:••:••:••:••')
  .replace(/(?:[0-9a-f:.]*:[0-9a-f:.]+|[0-9a-f:.]*::[0-9a-f:.]*)(?:%[\w.-]+)?(?:\/\d{1,3})?/gi,x=>{
   const body=x.split(/[/%]/)[0];return (body.includes('::')&&/[0-9a-f]/i.test(body)||(body.match(/:/g)||[]).length>=3)?'••::••':x
  }).replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d+)?/g,'•.•.•.•');
}
function mask(s){return privacyMode==='none'?String(s):masked(s)}
function addrMask(v,kind='ip'){
 if(v==null||v===''||v==='—')return '—';
 return privacyMode==='none'?String(v):kind==='mac'?'••:••:••:••:••:••':String(v).includes(':')?'••::••':'•.•.•.•';
}
function named(kind,v,key=v){
 if(privacyMode!=='screenshot')return mask(v||'—');
 if(!v&&(!key||kind!=='client'))return '—';
 const map=aliases[kind],id=String(key||v),labels={client:relayT('Клиент',"Client"),ssid:relayT('Сеть',"Network"),place:relayT('Место',"Location"),host:relayT('Устройство',"Device")};
 if(!map.has(id))map.set(id,map.size+1);
 return labels[kind]+' '+map.get(id);
}
const txt=x=>document.createTextNode(mask(String(x)));
function el(tag,cl,children){const d=document.createElement(tag);if(cl)d.className=cl;
 for(const v of (Array.isArray(children)?children:[children]))if(v!=null)d.append(v instanceof Node?v:txt(v));return d;}
function sv(t,obj){const n=document.createElementNS(svgNS,t);for(const k in obj)n.setAttribute(k,obj[k]);return n;}
// Manual presentation preference, bound to this browser+MAC; never infer or sync a device type.
const typeLabels={phone:relayT('Телефон',"Phone"),laptop:relayT('Ноутбук',"Laptop"),tv:relayT('Телевизор',"TV")};
function readClientTypes(){try{
 const raw=JSON.parse(localStorage.getItem('nightfall-relay:client-types:v1'));if(!raw||Array.isArray(raw)||typeof raw!=='object')return {};
 return Object.fromEntries(Object.entries(raw).filter(([mac,v])=>goodMac(mac)&&Object.hasOwn(typeLabels,v)).slice(-128));
}catch(_){return {}}}
let clientTypes=readClientTypes();
function setClientType(mac,v){if(!goodMac(mac)||(v!==''&&!Object.hasOwn(typeLabels,v)))return false;
 const next={...clientTypes};delete next[mac];if(v)next[mac]=v;clientTypes=Object.fromEntries(Object.entries(next).slice(-128));store('client-types:v1',clientTypes);return true;}
function typeControl(mac){
 const c=choose(relayT('Тип устройства',"Device type"),[['',relayT('Не указан',"Unspecified")],...Object.entries(typeLabels)]);c.value=clientTypes[mac]||'';
 c.onchange=()=>{setClientType(mac,c.value)};
 return el('label','nr-type-control',[el('span','',relayT('Тип устройства · только в этом браузере',"Device type · this browser only")),c]);
}
const icons={
 phone:['M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z','M10 5h4m-3 14h2'],
 laptop:['M4 5h16v12H4z','M2 19h20l-1 1H3z'],
 tv:['M3 5h18v13H3z','M8 21h8m-4-3v3'],
 router:['M3 16h18v4H3z','M7 16V9M17 16V9','M6 6a9 9 0 0 1 12 0','M9 9a4 4 0 0 1 6 0','M7 18h.01M10 18h.01'],
 cpu:['M6 6h12v12H6z','M9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4','M10 10h4v4h-4z'],
 ram:['M3 7h18v10H3z','M6 10v4m4-4v4m4-4v4m4-4v4M6 17v3m4-3v3m4-3v3m4-3v3'],
 temp:['M10 4a2 2 0 0 1 4 0v9a5 5 0 1 1-4 0z','M12 9v8'],
 disk:['M5 4h14l2 11v5H3v-5l2-11z','M3 15h18M6 18h.01M10 18h.01'],
 wifi:['M2 9a16 16 0 0 1 20 0','M5 12a11 11 0 0 1 14 0','M8 15a6 6 0 0 1 8 0','M12 19h.01'],
 clock:['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z','M12 6v6l4 2'],
 chart:['M3 4v16h18','M5 15l4-5 4 3 6-7'],
 network:['M9 3h6v6H9zM3 15h6v6H3zM15 15h6v6h-6z','M12 9v3M6 15v-3h12v3'],
 settings:['M4 6h16M4 12h16M4 18h16','M8 3v6m8 0v6m-6 0v6'],
 device:['M5 4h14v12H5z','M8 20h8M12 16v4'],
 refresh:['M19 11a7 7 0 1 0-2 6','M19 4v7h-7'],
 arrow:['M10 4l8 8-8 8M18 12H3'],
 info:['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z','M12 11v6m0-10h.01'],
 signal:['M4 20v-4h3v4zM10 20v-9h3v9zM16 20V5h3v15z'],
 eye:['M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z','M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0'], screen:['M3 5h18v14H3z','M7 9h4M7 15h4M14 9h3M14 15h3'],
 bolt:['M13 2L5 14h6l-1 8 9-13h-6z'],
 pin:['M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z','M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z'],
 pulse:['M3 12h4l3-7 4 14 3-7h4'], shield:['M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z','M8.5 12l2.5 2.5 4.5-5'],
 grid:['M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'],
 bulb:['M9 18h6M10 21h4','M12 3a6 6 0 0 0-3 11c.6.6 1 1.3 1 2h4c0-.7.4-1.4 1-2a6 6 0 0 0-3-11z'],
 layers:['M12 3 2.5 8 12 13 21.5 8 12 3z','M3 12l9 5 9-5M3 16l9 5 9-5'],
 menu:['M4 7h16M4 12h16M4 17h16']
};
function icon(name,cl){const svg=sv('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.65','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',class:'nr-icon '+(cl||'')});for(const d of icons[name]||icons.info)svg.append(sv('path',{d}));return svg}
function glyph(name,tone){return el('span','nr-glyph '+(tone||''),icon(name))}
function heading(title,desc,which){return el('div','nr-heading',[glyph(which||'info'),el('div','',[el('h3','',title),desc?el('p','nr-min',desc):null])])}
const opened=new Set();
function fold(key,cl,summary,children){const d=el('details',cl,[el('summary','',summary),...children]);d.open=opened.has(key);
 d.addEventListener('toggle',()=>{if(!d.isConnected)return;d.open?opened.add(key):opened.delete(key)});return d}
function hint(key,text){const d=fold(key,'nr-hint',[icon('info')],[el('p','nr-note',text)]);d.firstChild.setAttribute('aria-label',relayT('Пояснение',"Help"));d.firstChild.title=relayT('Пояснение',"Help");return d}
function chip(s,c){return el('span','nr-chip '+(c||''),s)}
function dur(n){if(!ok(n)||n<0)return '—';const m=Math.floor(n/60),h=Math.floor(m/60),d=Math.floor(h/24);return (d?d+relayT(' д '," d "):'')+(h?(h%24)+relayT(' ч '," h "):'')+(m%60)+relayT(' мин'," min")}
function band(f){if(!ok(f))return relayT('Диапазон неизвестен',"Band unknown");if(f>=2400&&f<2500)return relayT('2,4 ГГц',"2.4 GHz");if(f>=4900&&f<5925)return relayT('5 ГГц',"5 GHz");if(f>=5925&&f<=7125)return relayT('6 ГГц',"6 GHz");return unit(f,relayT('МГц',"MHz"))}
function cell(label,value){return el('div','nr-cell',[el('dt','',label),el('dd','',value)])}
function block(title,hint,extra,desc,which){const head=el('div','nr-head',[heading(title,desc,which),hint]);
 const content=el('div','');return [el('section','nr-card '+(extra||''),[head,content]),content];}
function option(v,t){const o=el('option','',t);o.value=v;return o}
function choose(label,entries){const d=el('select','nr-control',entries.map(x=>option(x[0],x[1])));d.setAttribute('aria-label',label);return d}
function identity(l){return l&&l.status==='up'&&l.bssid?l.ifname+'|'+l.bssid+'|'+(l.mhz||''):null}
function primary(ls){return ls.find(l=>l.four===true&&l.status==='up')||ls.find(l=>l.four===true)||ls.find(l=>l.status==='up')||ls[0]}
function rates(prev,s,l){const p=prev&&primary(prev.links),dt=s.system.uptime-(prev?prev.system.uptime:NaN);
 if(!p||!l||!identity(l)||identity(l)!==identity(p)||!ok(prev.system.uptime)||!ok(s.system.uptime)||dt<=0||dt>15)return {rx:null,tx:null};
 function delta(k){return ok(l[k])&&ok(p[k])&&l[k]>=p[k]?(l[k]-p[k])*8/1e6/dt:null}return {rx:delta('rxBytes'),tx:delta('txBytes')};}
// A branch is local AP traffic, not uplink traffic or PHY. Compare a complete,
// identical set of AP/association identities, independently for RX and TX.
function bandDirections(prev,s,elapsed){
 const result={},old=prev&&primary(prev.links),link=primary(s.links),dt=s.system.uptime-(prev?prev.system.uptime:NaN);
 if(!prev||!s.wirelessOk||!prev.wirelessOk||!identity(link)||identity(old)!==identity(link)||typeof link.ifname!=='string'||!link.ifname||!goodMac(link.bssid)||!Number.isSafeInteger(link.mhz)||link.mhz<=0||old.four!==link.four||old.ssid!==link.ssid||!ok(prev.system.uptime)||!ok(s.system.uptime)||!ok(dt)||dt<=0||dt>12||!ok(elapsed)||elapsed<0||elapsed>12000)return result;
 const members=(snapshot,key)=>{const aps=snapshot.aps.filter(a=>radioBand(a)===key),radios=new Set(),stations=new Map(),macs=new Set(),ifnames=new Set();
  if(!aps.length)return null;
  for(const a of aps){if(a.stationsOk!==true||a.limited!==false||typeof a.ifname!=='string'||!a.ifname||ifnames.has(a.ifname)||!goodMac(a.bssid)||!Number.isSafeInteger(a.mhz)||a.mhz<=0||!Array.isArray(a.clients))return null;
   const ap=a.ifname+'|'+a.bssid+'|'+a.mhz;if(radios.has(ap))return null;radios.add(ap);ifnames.add(a.ifname);
   for(const c of a.clients){if(!goodMac(c.mac)||macs.has(c.mac))return null;macs.add(c.mac);stations.set(ap+'|'+c.mac,c)}
  }return {radios,stations};
 };
 for(const key of ['2.4','5','6','other','unknown']){const a=members(prev,key),b=members(s,key);if(!a||!b||a.radios.size!==b.radios.size||a.stations.size!==b.stations.size||[...b.radios].some(k=>!a.radios.has(k))||[...b.stations.keys()].some(k=>!a.stations.has(k)))continue;
  // A station may reconnect to the same AP/MAC between polls and already
  // exceed its old counters. Missing age cannot establish continuity; a decrease is a new session.
  if([...b.stations].some(([id,c])=>{const before=a.stations.get(id).seconds,after=c.seconds;return !Number.isSafeInteger(before)||before<0||!Number.isSafeInteger(after)||after<0||after<before}))continue;
  const rate=field=>{let bytes=0;for(const [id,c] of b.stations){const x=a.stations.get(id)[field],y=c[field];if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x<0||y<x||!Number.isSafeInteger(y-x)||!Number.isSafeInteger(bytes+(y-x)))return null;bytes+=y-x;}return bytes/dt/125000};result[key]={rx:rate('rxBytes'),tx:rate('txBytes')};
 }
 return result;
}
function cpu(prev,now){if(!prev||!ok(now.uptime)||!ok(prev.uptime)||now.uptime<=prev.uptime||now.uptime-prev.uptime>15)return null;
 if(![now.cpuTotal,now.cpuIdle,prev.cpuTotal,prev.cpuIdle].every(ok))return null;
 const n=now.cpuTotal-prev.cpuTotal,i=now.cpuIdle-prev.cpuIdle;return n>0&&i>=0&&i<=n?(n-i)/n*100:null;}
function valid(s){return !!(s&&s.version===2&&s.system&&Array.isArray(s.links)&&Array.isArray(s.aps)&&typeof s.wirelessOk==='boolean')}
