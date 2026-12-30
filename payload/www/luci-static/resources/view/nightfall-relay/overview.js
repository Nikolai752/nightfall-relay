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
function historyData(h){
 if(!h||h.version!==1||!['ok','waiting','invalid','clock'].includes(h.state)||!Number.isSafeInteger(h.now)||!Array.isArray(h.samples))return {state:'invalid',samples:[],radios:[],events:[]};
 const samples=h.state==='ok'?h.samples.slice(-121).filter(p=>p&&Number.isSafeInteger(p.epoch)&&p.epoch<=h.now&&p.epoch>=h.now-3600&&typeof p.gap==='boolean'&&(p.id===null||typeof p.id==='string')).sort((a,b)=>a.epoch-b.epoch):[];
 return {...h,received:performance.now(),samples,radios:h.state==='ok'&&Array.isArray(h.radios)?h.radios.slice(0,24):[],events:h.state==='ok'&&Array.isArray(h.events)?h.events.slice(-64):[]};
}
function lastHistory(h){return h&&h.state==='ok'&&h.samples.length?h.samples[h.samples.length-1]:null}
function freshHistory(h){const p=lastHistory(h),age=p?(h.now-p.epoch)*1000+Math.max(0,performance.now()-(h.received??performance.now())):Infinity;return p&&age>=0&&age<=75000?p:null}
function samePeer(p,l){return !!(p&&p.id&&identity(l)&&p.ifname===l.ifname&&String(p.bssid||'').toLowerCase()===String(l.bssid||'').toLowerCase()&&p.freq===l.mhz)}
function matchedHistory(h,l){const p=freshHistory(h);return samePeer(p,l)?p:null}
function pingAttempts(h,p){return p?.id&&p.gateway?h.samples.filter(x=>x.id===p.id&&x.gateway===p.gateway&&(x.ping==='ok'||x.ping==='loss')):[]}
function qualityLabel(v){return !ok(v)?relayT('Нет подтверждённого сигнала',"No confirmed signal"):v>=-67?relayT('Хорошее соединение',"Good connection"):v>=-78?relayT('Средний сигнал',"Moderate signal"):relayT('Слабый сигнал',"Weak signal")}
function historyNotice(h){return !h?relayT('Ожидание истории',"Waiting for history"):h.state==='clock'?relayT('Часы изменились · история обновляется',"Clock changed · history is refreshing"):h.state==='invalid'?relayT('История недоступна',"History unavailable"):h.state==='waiting'?relayT('Ожидание фоновых замеров',"Waiting for background samples"):relayT('Нет подтверждённых замеров в этом интервале',"No confirmed samples in this interval")}
function radioDiag(a,h){
 const q=freshHistory(h)&&h.radios.find(r=>r&&ok(a.phy)&&r.phy===a.phy&&r.mhz===a.mhz);
 return el('div','nr-radio-diag',[el('span','nr-diag-metric',[el('small','',relayT('Шум',"Noise")),el('strong','',unit(q&&q.noise,relayT('дБм',"dBm")))]),el('span','nr-diag-metric',[el('small','',relayT('Занятость',"Occupancy")),el('strong','',unit(q&&q.busy,'%'))])]);
}
// Compare evidence for this WDS path only; missing intervals are not counted as lost packets.
function assessWds(h,l){
 const unknown={state:'unknown',signal:0,loss:0,attempts:0};
 if(!l||l.four!==true||!h||h.state!=='ok'||!freshHistory(h))return unknown;
 const pts=h.samples.filter(p=>p.epoch>=h.now-3600&&p.epoch<=h.now);
 const own=pts.filter(p=>samePeer(p,l)&&p.state==='up'&&ok(p.signal));
 const last=matchedHistory(h,l);
 // Ping is measured independently of RSSI. Keep replies even if iw omitted signal.
 const attempts=pingAttempts(h,last).filter(p=>p.state==='up'&&samePeer(p,l));
 const loss=attempts.filter(p=>p.ping==='loss').length;
 const confirmedDown=pts.some(p=>p.state==='down')||h.events.some(e=>e.type==='wds-down'&&e.epoch>=h.now-3600&&e.epoch<=h.now);
 // Require two consecutive weak samples on this peer, not an isolated noisy RSSI.
 let preceding=null,weak=false;for(const p of pts){if(samePeer(p,l)&&p.state==='up'&&ok(p.signal)&&p.signal<-78){if(preceding&&p.epoch>preceding.epoch&&p.epoch-preceding.epoch<=75&&!p.gap)weak=true;preceding=p}else preceding=null}
 const throughout=pts.length>=108 && pts[0].epoch<=h.now-3530 && pts.at(-1).epoch>=h.now-75 &&
   pts.every((p,i)=>samePeer(p,l)&&p.state==='up'&&(!i||!p.gap&&p.epoch>pts[i-1].epoch&&p.epoch-pts[i-1].epoch<=48)) &&
   h.complete!==false&&!h.truncated&&own.length>=108&&attempts.length>=108;
 return {state:confirmedDown||loss||weak?'dips':throughout?'stable':'unknown',signal:own.length,loss,attempts:attempts.length};
}
function wdsHourCard(h,l){
 const q=assessWds(h,l),labels={stable:relayT('Стабильно',"Stable"),dips:relayT('Были провалы',"Drops observed"),unknown:relayT('Недостаточно данных',"Insufficient data")};
 return el('div','nr-quality-hour',[el('strong','',relayT('Качество WDS · 1 ч',"WDS quality · 1 h")),chip(labels[q.state],q.state==='stable'?'ok':q.state==='dips'?'warn':''),
 el('p','nr-min',relayT('Замеры сигнала: ',"Signal samples: ")+q.signal+relayT(' · Ответы без отклика: '," · No responses: ")+q.loss+' / '+q.attempts+relayT('. Пропуски не считаются обрывами.',". Missing samples are not counted as disconnects."))]);
}
function channelReading(h,l){
 if(!h||!l||l.status!=='up'||l.four!==true||!matchedHistory(h,l)||!ok(l.mhz))return null;
 const matches=h.radios.filter(r=>r&&r.mhz===l.mhz&&(l.phy==null||r.phy===l.phy));
 return matches.length===1&&ok(matches[0].busy)&&matches[0].busy>=0&&matches[0].busy<=100?matches[0].busy:null;
}
function channelAdvice(h,l){
 const busy=channelReading(h,l);if(busy===null||busy<75)return null;
 return el('p','nr-channel-advice nr-note',relayT('Эфир занят на ',"Channel occupancy is ")+unit(busy,'%')+relayT('. Если это повторяется, проверьте канал на основном роутере. Relay не сканирует и не меняет канал.',". If this persists, check the channel on the main router. Relay does not scan or change the channel."));
}
const ledText={unknown:relayT('нет достоверного замера',"No reliable sample"),good:relayT('два белых · сигнал хороший',"Two white · good signal"),fair:relayT('один белый · сигнал средний',"One white · moderate signal"),weak:relayT('красный · сигнал слабый',"Red · weak signal"),none:relayT('красный мигает · нет связи',"Flashing red · disconnected"),night:relayT('погашены · ночной режим',"Off · night mode")};
function drops(h){if(!h||h.state!=='ok')return null;const n=h.events.filter(e=>e&&e.type==='wds-down'&&e.epoch>=h.now-3600&&e.epoch<=h.now).length;return (h.truncated||h.complete===false?'≥ ':'')+n}
function reportLabel(v,fallback){
 if(typeof v!=='string'||v.length>80||! /^[A-Za-z0-9 ._()-]+$/.test(v)||/\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(v)||/\b(?:[0-9a-f]{2}[-]){5}[0-9a-f]{2}\b/i.test(v))return fallback;
 return v;
}
function reportText(s,h){
 const l=primary(s.links),p=matchedHistory(h,l),b=s.system,v=(n,u)=>unit(n,u);
 const att=pingAttempts(h,p);
 return ['Nightfall Relay · '+new Date().toLocaleString(relayLocale),reportLabel(b.model,'OpenWrt')+' · OpenWrt '+reportLabel(b.firmware,'?')+relayT(' · работает '," · uptime ")+dur(b.uptime),
  l?relayT('Связь: ',"Link: ")+(l.status==='up'?(l.four===true?'WDS':'Wi-Fi'):relayT('нет',"no"))+' · '+band(l.mhz)+relayT(' · канал '," · channel ")+v(l.channel,'')+' / '+v(l.width,relayT('МГц',"MHz")):relayT('Связь: uplink не найден',"Link: uplink not found"),
  l?relayT('Сигнал ',"Signal ")+v(l.signal,relayT('дБм',"dBm"))+relayT(' · шум '," · noise ")+v(p&&p.noise,relayT('дБм',"dBm"))+' · SNR '+v(p&&p.snr,relayT('дБ',"dB"))+' · PHY '+v(l.rxPhy,'')+' / '+v(l.txPhy,relayT('Мбит/с',"Mbit/s")):null,
  relayT('Шлюз: задержка ',"Gateway: latency ")+v(p&&p.ping==='ok'?p.latency:null,relayT('мс',"ms"))+relayT(' · без ответа '," · no response ")+(att.length?att.filter(x=>x.ping==='loss').length+relayT(' из '," of ")+att.length:'—')+relayT(' · обрывов WDS за час '," · WDS disconnects in 1 h ")+(drops(h)??'—'),
  ...s.aps.map(a=>relayT('Точка ',"Access point ")+band(a.mhz)+relayT(': канал ',": channel ")+v(a.channel,'')+relayT(' · клиентов '," · clients ")+(a.stationsOk?a.clients.length:'—')),
  relayT('Температура ',"Temperature ")+v(b.tempC,'°C')+relayT(' · свободно флеша '," · free flash ")+v(ok(b.overlayAvailableKiB)?b.overlayAvailableKiB/1024:null,relayT('МиБ',"MiB"))].filter(Boolean).join('\n');
}
function linkDiag(h,l){
 const last=matchedHistory(h,l);
 const local=last&&last.gateway;
 const attempts=pingAttempts(h,last);
 const lost=attempts.filter(p=>p.ping==='loss').length;
 const v=last&&last.ping==='ok'?relayT('Есть ответ',"Response received"):last&&last.ping==='loss'?relayT('Нет ответа',"No response"):relayT('Нет замера',"No sample");
 const label=last&&last.ping==='ok'?'ok':last&&last.ping==='loss'?'warn':'';
 return el('div','nr-history-quality',[el('div','nr-line',[el('div','nr-titleline',[el('strong','nr-diag-title',[icon('network'),relayT('Диагностика LAN',"LAN diagnostics")]),hint('diag',(last?relayT('Последний фоновый замер: ',"Last background sample: ")+clock.format(last.epoch*1000)+'. ':relayT('Нет свежего фонового замера. ',"No recent background sample. "))+relayT('Ответ шлюза и состояние WDS — разные показатели. Интернет не проверяется.',"Gateway response and WDS state are different measurements. Internet connectivity is not tested."))]),chip(v,label)]),el('dl','nr-stats',[cell(relayT('Шлюз LAN',"LAN gateway"),addrMask(local)),cell(relayT('Задержка',"Latency"),unit(last&&last.ping==='ok'?last.latency:null,relayT('мс',"ms"))),cell(relayT('Без ответа · 1 ч',"No response · 1 h"),attempts.length?lost+' / '+attempts.length+' · '+unit(lost*100/attempts.length,'%'):'—'),cell(relayT('Обрывов WDS · 1 ч',"WDS disconnects · 1 h"),drops(h)??'—'),cell(relayT('Шум uplink',"Uplink noise"),unit(last&&last.noise,relayT('дБм',"dBm"))),cell('SNR uplink',unit(last&&last.snr,relayT('дБ',"dB")))]),wdsHourCard(h,l),channelAdvice(h,l)]);
}
function journal(){
 const body=el('section','nr-card nr-journal nr-map-journal');const title=el('h3','',relayT('Журнал событий',"Event log"));title.id='nr-journal-title';body.setAttribute('aria-labelledby',title.id);body.append(el('div','nr-journal-heading',[el('p','nr-k',relayT('Последний час',"Last hour")),title]));
 const help=hint('journal',relayT('События замечены между двумя замерами (раз в 30 с), поэтому время приблизительное. Неполный снимок не считается уходом устройства.',"Events are detected between samples (every 30 s), so their times are approximate. An incomplete snapshot is not counted as a device disconnecting."));help.classList.add('nr-journal-help');help.firstChild.setAttribute('aria-label',relayT('Пояснение к журналу событий',"About the event log"));
 const filters=el('div','nr-event-filters'),content=el('div','nr-journal-content'),stats=el('dl','nr-event-stats');body.append(help,filters,content,stats);let filter='all',latestH=null,latestS=null;
 const category=e=>['join','leave','band'].includes(e.type)?'clients':e.type.startsWith('thermal_')?'system':'wds';
 const buttons=['all','wds','clients','system'].map((key,i)=>{const b=el('button','nr-control',[relayT('Все',"All"),relayT('Связь',"Link"),relayT('Клиенты',"Clients"),relayT('Система',"System")][i]);b.type='button';b.dataset.filter=key;b.onclick=()=>{filter=key;update(latestH,latestS)};filters.append(b);return b});
 function update(h,s){latestH=h;latestS=s;
  const good=h&&h.state==='ok';
  const events=good?h.events.filter(e=>e&&Number.isSafeInteger(e.epoch)&&Number.isSafeInteger(e.previousEpoch)&&e.previousEpoch<=e.epoch&&e.epoch>=h.now-3600&&e.epoch<=h.now):[];
  const names=new Map();if(s)for(const a of s.aps)for(const c of a.clients||[])if(a.stationsOk)names.set(c.mac,c);
  const title={thermal_hot:relayT('Перегрев датчика',"Sensor overheating"),thermal_recovered:relayT('Температура снизилась',"Temperature recovered"),'wds-up':relayT('Связь с роутером восстановлена',"Router connection restored"),'wds-down':relayT('Связь с роутером пропала',"Router connection lost"),'wds-peer':relayT('Сменился узел или канал',"Peer or channel changed"),join:relayT('Новое подключение',"New connection"),leave:relayT('Отключение',"Disconnected"),band:relayT('Смена диапазона',"Band changed")};
  const who=e=>clientLabel(names.get(e.mac)||{mac:e.mac,name:null});
  const list=events.filter(e=>Object.hasOwn(title,e.type)).map(e=>({epoch:e.epoch,previous:e.previousEpoch,type:e.type,title:title[e.type]+(e.mac?': '+who(e):''),
   sub:e.type.startsWith('thermal_')?unit(e.to,'°C'):e.type==='band'?band(e.from)+' → '+band(e.to):e.type==='join'&&ok(e.to)?relayT('Диапазон ',"Band ")+band(e.to):e.type==='leave'&&ok(e.from)?relayT('Диапазон ',"Band ")+band(e.from):''}));
  // A dip is derived from confirmed samples of the current peer only, never interpolated.
  const last=freshHistory(h);
  if(last&&last.id){const own=h.samples.filter(p=>p.id===last.id&&ok(p.signal));
   if(own.length>=10){const sorted=own.map(p=>p.signal).sort((a,b)=>a-b),median=sorted[sorted.length>>1],low=own.reduce((a,b)=>b.signal<a.signal?b:a);
    if(low.signal<=median-4)list.push({epoch:low.epoch,type:'dip',title:relayT('Сигнал опускался до ',"Signal dropped to ")+unit(low.signal,relayT('дБм',"dBm")).replace('-','−'),sub:relayT('Обычный уровень за период: ',"Typical level over this period: ")+unit(median,relayT('дБм',"dBm")).replace('-','−')})}}
  list.sort((a,b)=>b.epoch-a.epoch);
  for(const [i,b] of buttons.entries()){const key=b.dataset.filter,n=list.filter(e=>category(e)===key).length;b.textContent=[relayT('Все',"All"),relayT('Связь · ',"Link · ")+n,relayT('Клиенты · ',"Clients · ")+n,relayT('Система · ',"System · ")+n][i];b.setAttribute('aria-pressed',String(filter===key))}
  const attempts=good?pingAttempts(h,last).filter(x=>x.epoch>=h.now-300):[],loss=attempts.filter(x=>x.ping==='loss').length;const slots=good?h.samples.filter(x=>x.epoch>=h.now-3600).length:0;stats.replaceChildren(cell(relayT('Обрывы WDS · 1 ч',"WDS disconnects · 1 h"),drops(h)??'—'),cell(relayT('Потери LAN · 5 мин',"LAN packet loss · 5 min"),attempts.length?loss+' / '+attempts.length:'—'),cell(relayT('Замеры',"Samples"),good?slots+' / 121'+(h.complete===false||h.truncated?relayT(' · неполные'," · incomplete"):''):'—'));
  const rows=list.filter(e=>filter==='all'||category(e)===filter).map(e=>{const when=el('time','',hhmm.format(e.epoch*1000));if(e.previous)when.title=relayT('Между ',"Between ")+clock.format(e.previous*1000)+relayT(' и '," and ")+clock.format(e.epoch*1000);
   return el('li','nr-event '+e.type,[when,el('i','nr-event-dot'),el('div','',[el('strong','',e.title),e.sub?el('span','nr-min',e.sub):null])])});
  content.replaceChildren(...[h&&(h.truncated||h.complete===false)?el('p','nr-state',relayT('История может быть неполной.',"History may be incomplete.")):null,...(rows.length?[el('ul','nr-event-list',rows)]:[el('p','nr-note',good?relayT('Подтверждённых событий нет.',"No confirmed events."):historyNotice(h))])].filter(Boolean));
 }
 return {body,update};
}
function detailButton(key,open,label){const b=el("button","nr-control nr-details",[icon("info"),label||relayT("Подробнее","Details")]);b.type="button";b.dataset.detail=key;b.onclick=()=>open(key,b);return b}
function infoRows(links,open){if(!links.length)return [el('div','nr-empty',[glyph('wifi'),el('strong','',relayT('Беспроводной uplink не обнаружен',"Wireless uplink not found")),el('p','nr-note',relayT('Для проводной точки доступа это нормально.',"This is normal for a wired access point."))])];
 return links.map(l=>{
 const up=l.status==='up', quality=!ok(l.signal)?relayT('Нет замера',"No sample"):l.signal>=-55?relayT('Отличный',"Excellent"):l.signal>=-67?relayT('Хороший',"Good"):l.signal>=-78?relayT('Умеренный',"Moderate"):relayT('Слабый',"Weak");
 const kind=l.four===true?relayT('WDS · 4 адреса',"WDS · 4 addresses"):l.four===false?relayT('Клиент Wi‑Fi',"Wi-Fi client"):relayT('WDS не подтверждён',"WDS not confirmed");
 const endpoint=(direction,name,sub)=>el('div','nr-endpoint',[glyph('router',direction),el('div','',[el('p','nr-k',direction==='source'?relayT('Основной роутер',"Main router"):relayT('Этот ретранслятор',"This relay")),el('strong','nr-h',name),el('p','nr-meta',sub)])]);
 const connector=el('div','nr-linkdots');connector.title=up?relayT('Индикатор установленного соединения, не измерение трафика',"Established connection indicator, not a traffic measurement"):relayT('Нет подтверждённого соединения',"No confirmed connection");
 return el('div','nr-item nr-linkitem',[
 el('div','nr-line nr-link-label',[up?null:chip(l.status==='down'?relayT('Отключён',"Disconnected"):relayT('Нет данных',"No data"),'warn'),el('div','nr-tags',[el('span','nr-tag',kind),el('span','nr-tag',band(l.mhz)),detailButton('link|'+l.ifname+'|'+(l.bssid||''),open)])]),
 el('div','nr-topology',[endpoint('source',uplinkNetwork(l),addrMask(l.bssid,'mac')),
 el('div','nr-linkway '+(up?'connected':''),[el('div','nr-signal nr-quality '+signalColor(l.signal),[icon('signal'),el('strong','',unit(l.signal,relayT('дБм',"dBm")))]),connector,el('small','',ok(l.signal)?quality+relayT(' сигнал'," signal"):quality)]),
 endpoint('target','Nightfall Relay',l.ifname)]),
 el('dl','nr-stats nr-linkstats',[cell(relayT('PHY приём',"PHY receive"),el('span','nr-stat-value',[icon('arrow','rx'),unit(l.rxPhy,relayT('Мбит/с',"Mbit/s"))])),cell(relayT('PHY передача',"PHY transmit"),el('span','nr-stat-value',[icon('arrow','tx'),unit(l.txPhy,relayT('Мбит/с',"Mbit/s"))])),cell(relayT('Канал / ширина',"Channel / width"),unit(l.channel,'')+' / '+unit(l.width,relayT('МГц',"MHz"))),cell(relayT('Подключение',"Connection"),dur(l.seconds))])]);
 });}
// Decorative, stylised hardware (not model discovery). Local SVG only.
function hardware(which){
 const svg=sv('svg',{class:'nr-map-art',viewBox:which==='router'?'0 0 150 100':'0 0 134 104','aria-hidden':'true'});
 const draw=([tag,attrs,children])=>{const n=sv(tag,attrs);for(const d of children)n.append(draw(d));return n};
 const definitions=sv('defs',{});
 const prefix='nr-hw-'+(++artSeq)+'-';
 for(const item of ART){
   if(item[0]==='symbol'&&item[1].id!==which)continue;
   const node=draw(item);
   for(const e of [node,...node.querySelectorAll('*')]){
    if(e.hasAttribute('id'))e.id=prefix+e.id;
    for(const a of Array.from(e.attributes))if(a.value.startsWith('url(#'))e.setAttribute(a.name,a.value.replace('url(#','url(#'+prefix));
   }
   definitions.append(node);
 }
 const use=sv('use',{href:'#'+prefix+which,width:'100%',height:'100%'});
 svg.append(definitions,use);return svg
}
let artSeq=0;
const ART=[["linearGradient",{"id":"top","x1":"0","x2":"1","y1":"0","y2":"1"},[["stop",{"stop-color":"#b9ddf9"},[]],["stop",{"offset":".48","stop-color":"#79abd2"},[]],["stop",{"offset":"1","stop-color":"#4f769f"},[]]]],["linearGradient",{"id":"front","x1":"0","x2":".95","y1":"0","y2":"1"},[["stop",{"stop-color":"#385674"},[]],["stop",{"offset":"1","stop-color":"#213653"},[]]]],["linearGradient",{"id":"shell","x1":"0","y1":"0","x2":"1","y2":"1"},[["stop",{"stop-color":"#e0eaf7"},[]],["stop",{"offset":".47","stop-color":"#bed3e9"},[]],["stop",{"offset":"1","stop-color":"#86a4c4"},[]]]],["linearGradient",{"id":"side","x1":"0","y1":"0","x2":"1","y2":"1"},[["stop",{"stop-color":"#9bb0c9"},[]],["stop",{"offset":".95","stop-color":"#6c8dad"},[]]]],["linearGradient",{"id":"ant","x1":"0","y1":"0","x2":"1","y2":"1"},[["stop",{"stop-color":"#8fb9dc"},[]],["stop",{"offset":".55","stop-color":"#507c9e"},[]],["stop",{"offset":"1","stop-color":"#2e536f"},[]]]],["symbol",{"id":"router","viewBox":"0 0 150 100"},[["ellipse",{"cx":"70","cy":"85","rx":"60","ry":"8","fill":"#091522","opacity":".17"},[]],["g",{"fill":"url(#ant)","stroke":"#98bdd7","stroke-width":"1.1"},[["path",{"d":"M37 67 30 22q0-2 2-2l3 2 8 47z"},[]],["path",{"d":"M62 54 57 7q0-2 2-2l3 1 6 49z"},[]],["path",{"d":"m88 52 3-44q0-2 2-2l2 1-1 47z"},[]],["path",{"d":"m112 59 8-43q.5-2 2-1l2 1-6 46z"},[]]]],["path",{"d":"m17 61 47-18q3-1 6-.4l60 12q5 1 2 4l-45 21-70-12z","fill":"url(#top)","stroke":"#9fbfda"},[]],["path",{"d":"m17 62 68 13v10L18 73q-3-.5-3-4v-5q0-2 2-2z","fill":"url(#front)","stroke":"#739ab6"},[]],["path",{"d":"m85 75 47-20v9q0 2-3 3L85 85z","fill":"#253e57","stroke":"#709ab8"},[]],["path",{"d":"m48 62 21-8m-14 10 21-8m-14 10 21-8","stroke":"#547ba2","stroke-width":"1.2","stroke-linecap":"round","opacity":".76"},[]],["path",{"d":"m28 68 3 .6m4 .7 3 .6m4 .7 3 .6","stroke":"#8ff1d7","stroke-width":"2.1","stroke-linecap":"round"},[]]]],["symbol",{"id":"relay","viewBox":"0 0 134 104"},[["ellipse",{"cx":"67","cy":"95","rx":"36","ry":"5.7","fill":"#071624","opacity":".18"},[]],["g",{"transform":"translate(4 -1)"},[["path",{"d":"m37 69-5-45q0-3 2-4l4 .5q2 0 2 3l4 44z","fill":"url(#side)","stroke":"#d0dfeb"},[]],["path",{"d":"m84 66 8-49q.5-3 3-3l3 1.4q2 1 1 4L92 67z","fill":"url(#side)","stroke":"#cfdfeb"},[]],["path",{"d":"m45 28 25-6q3-.8 5 .3l14 7-29 12z","fill":"#dbe8f3","stroke":"#d9e7f2"},[]],["path",{"d":"m72 25 15 4q4 2 4 6l-1 46q0 4-4 6l-13 6-7-10z","fill":"url(#side)","stroke":"#adc4dc"},[]],["path",{"d":"m45 28 23-5q5-1 7 4l-1 60q0 4-4 5l-24-5q-5-1-5-6l-.2-46q0-5 4-7z","fill":"url(#shell)","stroke":"#deecf8"},[]],["path",{"d":"m47 38 16-2m-16 5.3 16-2m-16 5.3 16-2m-16 5.3 16-2m-16 5.3 16-2","stroke":"#7999b4","stroke-width":"1.25","opacity":".73","stroke-linecap":"round"},[]],["path",{"d":"m80 41 6-2m-6 5.5 6-2m-6 5.5 6-2m-6 5.5 6-2","stroke":"#6b88a8","stroke-width":"1"},[]],["path",{"d":"m55 63 7 0","stroke":"#6892a8","stroke-width":"2.2","stroke-linecap":"round"},[]],["circle",{"cx":"55","cy":"73","r":"1.9","fill":"#098a82"},[]],["circle",{"cx":"60","cy":"73.3","r":"1.4","fill":"#51a1a1"},[]]]]]]];
function miniTrend(h,l,key){
 if(!matchedHistory(h,l))return null;
 const points=h.samples.filter(p=>p.epoch>=h.now-300),tokens=[];
 for(const point of points){
  if(!samePeer(point,l)){tokens.push({...point,value:null});continue}
  let v=key==='signal'?point.signal:key==='ping'?(point.ping==='ok'?point.latency:null):null;
  if(key==='loss'&&point.gateway){
   const attempts=pingAttempts(h,point).filter(p=>p.epoch<=point.epoch&&p.epoch>=point.epoch-300);
   v=attempts.length?100*attempts.filter(p=>p.ping==='loss').length/attempts.length:null
  }
  tokens.push({...point,value:ok(v)?v:null})
 }
 const values=tokens.filter(p=>ok(p.value));if(values.length<2)return null;
 const lo=Math.min(...values.map(p=>p.value)),hi=Math.max(...values.map(p=>p.value)),width=72;
 const svg=sv('svg',{class:'nr-mini-trend '+key,viewBox:'0 0 72 22','aria-hidden':'true'});
 let path='',last=null;
 for(const p of tokens){
  if(!ok(p.value)){last=null;continue}
  const x=width*(p.epoch-(h.now-300))/300,y=hi===lo?11:19-(p.value-lo)/(hi-lo)*16;
  path+=(!last||p.gap||p.epoch-last.epoch>75?'M':'L')+x.toFixed(1)+' '+y.toFixed(1)+' ';last=p
 }
 svg.append(sv('path',{d:path,fill:'none',stroke:'currentColor','stroke-width':'1.4','stroke-linejoin':'round','stroke-linecap':'round'}));return svg
}
// The station reports the network name, not the upstream device's identity or model.
function uplinkNetwork(l){
 if(!identity(l))return l?.status==='down'?relayT('Нет подключения',"Not connected"):relayT('Нет данных о сети',"No network data");
 return l.ssid?'SSID: '+named('ssid',l.ssid):relayT('SSID скрыт',"SSID hidden");
}
// Geometry is measured from the real rendered endpoints. Each path starts
// just outside the repeater illustration/node and ends at the relevant card edge.
function branchGeometry(topology){
 const overlay=topology?.querySelector('.nr-map-branches'),relay=topology?.querySelector('.nr-map-node.relay');if(!overlay||!relay)return;
 const box=topology.getBoundingClientRect(),art=relay.querySelector('.nr-map-art').getBoundingClientRect(),node=relay.getBoundingClientRect();if(!box.width||!box.height)return;
 const viewBox='0 0 '+box.width+' '+box.height;if(overlay.getAttribute('viewBox')!==viewBox)overlay.setAttribute('viewBox',viewBox);
 const points=Array.from(topology.querySelectorAll('button[data-map-band]')).map(b=>({key:b.dataset.mapBand,rect:b.getBoundingClientRect()}));if(!points.length)return;
 const mobile=matchMedia('(max-width:650px)').matches,x=n=>n-box.left,y=n=>n-box.top;
 const coord=(a,b)=>a.toFixed(2)+' '+b.toFixed(2),path=p=>p.map(([a,b],i)=>(i?'L':'M')+coord(a,b)).join(' ');
 const firstTop=Math.min(...points.map(p=>p.rect.top)),first=points.filter(p=>Math.abs(p.rect.top-firstTop)<2).sort((a,b)=>a.rect.left-b.rect.left);
 const corridor=first.length>1?x((first[0].rect.right+first[1].rect.left)/2):x((box.left+box.right)/2),rail=y(firstTop)-6;
 const startX=mobile?x((node.left+node.right)/2):x(art.right)+2,startY=mobile?y(node.bottom)+1:y((art.top+art.bottom)/2);
 const trunk=x((node.right+Math.min(...points.map(p=>p.rect.left)))/2);
 for(const p of points){const b=p.rect,endX=mobile?x((b.left+b.right)/2):x(b.left),endY=mobile?y(b.top):y((b.top+b.bottom)/2);
  const d=mobile?(endY<=y(firstTop)+2?path([[startX,startY],[startX,rail],[endX,rail],[endX,endY]]):path([[startX,startY],[startX,rail],[corridor,rail],[corridor,endY-6],[endX,endY-6],[endX,endY]])):path([[startX,startY],[trunk,startY],[trunk,endY],[endX,endY]]);
  const g=Array.from(overlay.querySelectorAll('.nr-map-branch')).find(g=>g.dataset.band===p.key);if(g)for(const line of g.querySelectorAll('path'))if(line.getAttribute('d')!==d)line.setAttribute('d',d);
 }
}
const bandRateText=v=>ok(v)?v>0&&v<.01?relayT('<0,01','<0.01'):new Intl.NumberFormat(relayLocale,{maximumFractionDigits:2}).format(v):'—';
function networkMap(s,l,r,bandRates,open,selectBand){
 const known=!!identity(l),rx=known?r.rx:null,tx=known?r.tx:null;
 const endpoint=(kind,title,sub)=>el('div','nr-map-node '+kind,[hardware(kind),el('strong','',title),el('span','nr-min',sub)]);
 const kind=l?.four===true?relayT('WDS · 4 адреса',"WDS · 4 addresses"):l?.four===false?'Wi-Fi uplink':relayT('WDS не подтверждён',"WDS not confirmed");
 const flow=el(l?'button':'div','nr-linkway nr-map-flow '+(known?'connected':'')+(ok(rx)&&rx>0?' flow-rx':'')+(ok(tx)&&tx>0?' flow-tx':''),
  [el('strong','',(l?.four===true?'WDS':l?.four===false?'Wi-Fi':relayT('Связь',"Link"))+(l&&ok(l.mhz)?' • '+band(l.mhz):'')),el('span','nr-linkdots',[el('span','nr-flow-arrow rx'),el('span','nr-flow-arrow tx')]),el('small','',known?relayT('Канал ',"Channel ")+unit(l.channel,''):l?.status==='down'?relayT('Отключён',"Disconnected"):relayT('Нет подтверждения',"Not confirmed")),l?el('span','nr-map-more',relayT('Подробнее ›',"Details ›")):null]);
 if(l){flow.type='button';flow.dataset.detail='link|'+l.ifname+'|'+(l.bssid||'');flow.setAttribute('aria-label',relayT('Подробнее о магистрали',"Uplink details"));flow.onclick=()=>open(flow.dataset.detail,flow)}
 const lines=flow.querySelector('.nr-linkdots');lines.title=relayT('RX/TX — изменение счётчиков uplink за интервал, а не PHY или скорость интернета.',"RX/TX is the change in uplink counters over the interval, not PHY or Internet speed.");
 const metric=(label,v,tone)=>el('span','nr-flow-metric '+tone,[icon('arrow',tone),label+' ',el('strong','',unit(v,relayT('Мбит/с',"Mbit/s")))]);
 const branches=el('div','nr-map-bands',[el('span','nr-k',relayT('Клиенты Wi-Fi · Мбит/с',"Wi-Fi clients · Mbit/s"))]);
 const keys=['2.4','5','6','other','unknown'].filter(k=>s.aps.some(a=>radioBand(a)===k));
 for(const k of keys){
  const aps=s.aps.filter(a=>radioBand(a)===k);
  // These are associations, not a deduplicated person/device count.
  const n=aps.reduce((n,a)=>n+(a.stationsOk?a.clients.length:0),0),partial=!s.wirelessOk||aps.some(a=>!a.stationsOk||a.limited);
  const label=partial?(n?'≥ '+n:'—'):String(n),b=el('button','nr-map-band '+bandTone(aps[0]),[icon('wifi'),el('span','',bandLabels[k]),el('span','nr-band-rates',[el('span','nr-band-rate rx','↓ '+bandRateText(bandRates[k]?.rx)),el('span','nr-band-rate tx','↑ '+bandRateText(bandRates[k]?.tx))]),el('strong','',label),icon('arrow','next')]);
  b.type='button';b.dataset.mapBand=k;b.setAttribute('aria-label',relayT('Показать клиентов: ',"Show clients: ")+bandLabels[k]);const rateDescription=relayT('RX от клиентов: ',"RX from clients: ")+bandRateText(bandRates[k]?.rx)+relayT(' Мбит/с; TX к клиентам: '," Mbit/s; TX to clients: ")+bandRateText(bandRates[k]?.tx)+relayT(' Мбит/с'," Mbit/s");b.title=(partial?relayT('Неполные данные о подключениях',"Incomplete connection data"):relayT('Количество подключений к этому ретранслятору',"Connections to this relay"))+' · '+rateDescription;b.setAttribute('aria-description',rateDescription);b.setAttribute('aria-haspopup','dialog');b.onclick=()=>selectBand(k,b);branches.append(b)
 }
 if(!keys.length)branches.append(el('span','nr-min',s.wirelessOk?relayT('Точки доступа не обнаружены',"Access points not found"):relayT('Нет данных о точках доступа',"No access point data")));
 const overlay=sv('svg',{class:'nr-map-branches','aria-hidden':'true',focusable:'false',preserveAspectRatio:'none'});
 for(const k of keys){const state=bandRates[k],g=sv('g',{class:'nr-map-branch'+(known&&state?.rx>0?' flow-rx':'')+(known&&state?.tx>0?' flow-tx':''),'data-band':k});
  g.append(sv('path',{class:'nr-branch-line','data-band':k}),sv('path',{class:'nr-branch-pulse rx',pathLength:100}),sv('path',{class:'nr-branch-pulse tx',pathLength:100}));overlay.append(g)}
 if(keys.length)branches.append(el('span','nr-band-rate-key',relayT('↓ От клиентов · ↑ К клиентам',"↓ From clients · ↑ To clients")));branches.dataset.bandCount=String(keys.length);
 const topology=el('div','nr-map',[endpoint('router',relayT('Основной роутер',"Main router"),uplinkNetwork(l)),flow,endpoint('relay',(s.system.model||'OpenWrt').replace(/^Cudy\s+/,''),relayT('Ретранслятор',"Relay")),el('span','nr-map-fork'),branches,overlay]);
 return el('div','nr-map-area',[topology,el('div','nr-map-caption',[el('span','nr-min nr-traffic-label',relayT('Трафик ретранслятора',"Relay traffic")),metric(relayT('Приём',"Receive"),rx,'rx'),metric(relayT('Передача',"Transmit"),tx,'tx')])]);
}

// Preserve interactive elements and animated SVG paths while the topology is unchanged.
function updateNetworkMap(area,s,l,r,bandRates){
 const topology=area?.querySelector('.nr-map'),flow=topology?.querySelector('.nr-map-flow');if(!flow||flow.tagName!==(l?'BUTTON':'DIV'))return false;
 const keys=['2.4','5','6','other','unknown'].filter(k=>s.aps.some(a=>radioBand(a)===k)),buttons=[...topology.querySelectorAll('button[data-map-band]')];
 if(buttons.length!==keys.length||buttons.some((b,i)=>b.dataset.mapBand!==keys[i]))return false;
 const text=(n,v)=>{if(!n)return;const value=mask(String(v));if(n.textContent!==value)n.textContent=value;};
 const attr=(n,k,v)=>{if(n.getAttribute(k)!==v)n.setAttribute(k,v)};
 const known=!!identity(l),rx=known?r.rx:null,tx=known?r.tx:null;
 attr(flow,'class','nr-linkway nr-map-flow '+(known?'connected':'')+(ok(rx)&&rx>0?' flow-rx':'')+(ok(tx)&&tx>0?' flow-tx':''));
 if(l)attr(flow,'data-detail','link|'+l.ifname+'|'+(l.bssid||''));
 text(flow.querySelector(':scope > strong'),(l?.four===true?'WDS':l?.four===false?'Wi-Fi':relayT('Связь',"Link"))+(l&&ok(l.mhz)?' • '+band(l.mhz):''));
 text(flow.querySelector(':scope > small'),known?relayT('Канал ',"Channel ")+unit(l.channel,''):l?.status==='down'?relayT('Отключён',"Disconnected"):relayT('Нет подтверждения',"Not confirmed"));
 text(topology.querySelector('.nr-map-node.router>.nr-min'),uplinkNetwork(l));
 text(topology.querySelector('.nr-map-node.relay>strong'),(s.system.model||'OpenWrt').replace(/^Cudy\s+/,''));
 for(const [i,b] of buttons.entries()){const key=keys[i],aps=s.aps.filter(a=>radioBand(a)===key),n=aps.reduce((n,a)=>n+(a.stationsOk?a.clients.length:0),0),partial=!s.wirelessOk||aps.some(a=>!a.stationsOk||a.limited),state=bandRates[key];
  attr(b,'class','nr-map-band '+bandTone(aps[0]));text(b.querySelector(':scope > strong'),partial?(n?'≥ '+n:'—'):String(n));text(b.querySelector('.nr-band-rate.rx'),'↓ '+bandRateText(state?.rx));text(b.querySelector('.nr-band-rate.tx'),'↑ '+bandRateText(state?.tx));
  const desc=relayT('RX от клиентов: ',"RX from clients: ")+bandRateText(state?.rx)+relayT(' Мбит/с; TX к клиентам: '," Mbit/s; TX to clients: ")+bandRateText(state?.tx)+relayT(' Мбит/с'," Mbit/s");attr(b,'aria-description',desc);attr(b,'title',(partial?relayT('Неполные данные о подключениях',"Incomplete connection data"):relayT('Количество подключений к этому ретранслятору',"Connections to this relay"))+' · '+desc);
  const g=topology.querySelectorAll('.nr-map-branch')[i];if(g)attr(g,'class','nr-map-branch'+(known&&state?.rx>0?' flow-rx':'')+(known&&state?.tx>0?' flow-tx':''));
 }
 if(!keys.length)text(topology.querySelector('.nr-map-bands>.nr-min'),s.wirelessOk?relayT('Точки доступа не обнаружены',"Access points not found"):relayT('Нет данных о точках доступа',"No access point data"));
 text(area.querySelector('.nr-flow-metric.rx strong'),unit(rx,relayT('Мбит/с',"Mbit/s")));text(area.querySelector('.nr-flow-metric.tx strong'),unit(tx,relayT('Мбит/с',"Mbit/s")));
 return true;
}

function signalColor(n){return !ok(n)?'':n>=-67?'good':n>=-78?'fair':'weak'}
function signalBars(n){const k=!ok(n)?0:n>=-55?4:n>=-67?3:n>=-78?2:1;
 return el('span','nr-signal '+signalColor(n),[el('span','nr-bars',Array.from({length:4},(_,i)=>el('i',i<k?'on':''))),el('strong','',unit(n,relayT('дБм',"dBm")))]);}
function radioBand(a){const f=a.mhz;if(!ok(f))return 'unknown';if(f>=2400&&f<2500)return '2.4';if(f>=4900&&f<5925)return '5';if(f>=5925&&f<=7125)return '6';return 'other'}
const bandLabels={'all':relayT('Все',"All"),'2.4':relayT('2,4 ГГц',"2.4 GHz"),'5':relayT('5 ГГц',"5 GHz"),'6':relayT('6 ГГц',"6 GHz"),'other':relayT('Другой',"Other"),'unknown':relayT('Не определён',"Unknown")};
function bandTone(a){return radioBand(a)==='2.4'?'purple':radioBand(a)==='6'?'teal':'blue'}
function associationRow(c,a,open){const tone=bandTone(a),info=clientName(c),label=clientLabel(c),avatar=el('span','nr-avatar '+tone,privacyMode==='screenshot'||!info.name?icon('device'):Array.from(label)[0].toUpperCase());
 if(privacyMode!=='screenshot'&&clientTypes[c.mac]){avatar.replaceChildren(icon(clientTypes[c.mac]));avatar.dataset.type=clientTypes[c.mac];avatar.title=typeLabels[clientTypes[c.mac]]}
 const row=el('button','nr-row nr-row-button nr-shared-row',[
 el('div','nr-client',[avatar,el('div','',[el('strong','',label),info.name&&privacyMode!=='screenshot'?el('span','nr-meta',addrMask(c.mac,'mac')):null,privacyMode!=='screenshot'?el('span','nr-source-badge '+info.source,shortSource[info.source]):null])]),
 el('div','nr-client-band',el('span','nr-bandbadge '+tone,band(a.mhz))),
 el('div','nr-client-signal',[signalBars(c.signal),ok(c.signal)&&c.signal<-78?el('small','nr-weak-client',relayT('Слабый сигнал',"Weak signal")):null]),
 el('div','nr-client-speed',[el('span','',[icon('arrow','rx'),unit(c.rxPhy,'')]),el('span','',[icon('arrow','tx'),unit(c.txPhy,'')]),el('small','nr-min',relayT('Мбит/с',"Mbit/s"))]),
 el('div','nr-client-time',[el('span','nr-time-label',relayT('Подключено',"Connected")),el('strong','',dur(c.seconds))]),icon('arrow','nr-chevron')]);
 row.type='button';row.dataset.detail='client|'+a.ifname+'|'+c.mac;row.setAttribute('aria-label',relayT('Подробнее: ',"Details: ")+label);row.onclick=()=>open(row.dataset.detail,row);return row;}
// Update the same association button and its existing leaf nodes while its identity is stable.
// This keeps pointer targets, focus and scroll intact across live samples.
function updateAssociationRow(row,c,a){
 const info=clientName(c),label=clientLabel(c),tone=bandTone(a),avatar=row.querySelector('.nr-avatar'),identity=row.querySelector('.nr-client>div');
 const text=(n,v)=>{const value=mask(String(v));if(n.textContent!==value)n.textContent=value};
 const attr=(n,k,v)=>{if(n.getAttribute(k)!==v)n.setAttribute(k,v)};
 attr(row,'aria-label',relayT('Подробнее: ',"Details: ")+label);attr(avatar,'class','nr-avatar '+tone);
 const ct=privacyMode!=='screenshot'&&clientTypes[c.mac];if(ct){if(avatar.dataset.type!==ct)avatar.replaceChildren(icon(ct));avatar.dataset.type=ct;avatar.title=typeLabels[ct]}else{const old=avatar.dataset.type;delete avatar.dataset.type;avatar.removeAttribute('title');if(privacyMode==='screenshot'||!info.name){if(old||!avatar.querySelector('svg'))avatar.replaceChildren(icon('device'))}else text(avatar,Array.from(label)[0].toUpperCase())}
 const weak=row.querySelector('.nr-weak-client');if(ok(c.signal)&&c.signal<-78){if(!weak)row.querySelector('.nr-client-signal').append(el('small','nr-weak-client',relayT('Слабый сигнал',"Weak signal")))}else weak?.remove();
 text(identity.querySelector('strong'),label);
 let mac=identity.querySelector('.nr-meta'),source=identity.querySelector('.nr-source-badge');
 if(info.name&&privacyMode!=='screenshot'){if(!mac){mac=el('span','nr-meta');identity.insertBefore(mac,source)}text(mac,addrMask(c.mac,'mac'))}else mac?.remove();
 if(privacyMode!=='screenshot'){if(!source){source=el('span','nr-source-badge');identity.append(source)}attr(source,'class','nr-source-badge '+info.source);text(source,shortSource[info.source])}else source?.remove();
 const badge=row.querySelector('.nr-bandbadge');attr(badge,'class','nr-bandbadge '+tone);text(badge,band(a.mhz));
 const signal=row.querySelector('.nr-client-signal .nr-signal'),bars=signal.querySelectorAll('.nr-bars i'),k=!ok(c.signal)?0:c.signal>=-55?4:c.signal>=-67?3:c.signal>=-78?2:1;
 attr(signal,'class','nr-signal '+signalColor(c.signal));bars.forEach((b,i)=>b.classList.toggle('on',i<k));text(signal.querySelector('strong'),unit(c.signal,relayT('дБм',"dBm")));
 const speeds=row.querySelectorAll('.nr-client-speed>span');for(const [i,v] of [c.rxPhy,c.txPhy].entries()){const value=unit(v,'');if(speeds[i].lastChild?.nodeType===Node.TEXT_NODE){if(speeds[i].lastChild.nodeValue!==value)speeds[i].lastChild.nodeValue=value}else speeds[i].append(document.createTextNode(value))}
 text(row.querySelector('.nr-client-time>strong'),dur(c.seconds));
}
function patchAssociationRows(list,entries){const buttons=[...list.children];if(buttons.length!==entries.length||buttons.some((b,i)=>b.dataset.detail!=='client|'+entries[i].a.ifname+'|'+entries[i].c.mac))return false;entries.forEach(({a,c},i)=>updateAssociationRow(buttons[i],c,a));return true;}

function radioCards(aps,h){
 if(!aps.length)return [el('div','nr-card nr-empty',[glyph('wifi'),el('strong','',relayT('Локальные точки доступа не обнаружены.',"No local access points found."))])];
 return aps.slice().sort((a,b)=>(a.mhz||Infinity)-(b.mhz||Infinity)||a.ifname.localeCompare(b.ifname)).map(a=>{
 const active=a.stationsOk&&ok(a.mhz),tone=bandTone(a),count=a.stationsOk?String(a.clients.length)+(a.limited?'+':''):'—';
 const name=el('strong','',a.ssid?named('ssid',a.ssid):relayT('Без имени',"Unnamed"));name.title=a.ssid?named('ssid',a.ssid):relayT('Без имени',"Unnamed");
 return el('section','nr-card nr-radio nr-radio-summary '+tone,[
 el('div','nr-radiohead',[glyph('wifi',tone),el('div','nr-radio-title',[el('p','nr-k',relayT('Точка доступа',"Access point")),el('strong','nr-radio-band',band(a.mhz))]),el('div','nr-radio-count',[el('strong','',count),el('small','',relayT('Клиенты',"Clients"))])]),
 el('div','nr-line nr-apname',[name,chip(!a.stationsOk?relayT('Нет данных',"No data"):active?relayT('Активна',"Active"):relayT('Неактивна',"Inactive"),active?'ok':'warn')]),
 el('div','nr-radio-meta',[el('span','nr-tag',relayT('Канал ',"Channel ")+unit(a.channel,'')),el('span','nr-tag',unit(a.width,relayT('МГц',"MHz"))),el('span','nr-tag',unit(a.mhz,relayT('МГц',"MHz")))]),
 radioDiag(a,h),el('p','nr-meta',a.ifname+(a.bssid?' · '+addrMask(a.bssid,'mac'):''))]);});
}
function wifiList(count,open){
 const radio=el('div','nr-radio-grid');
 const filters=el('div','nr-filters');filters.setAttribute('role','group');filters.setAttribute('aria-label',relayT('Диапазон клиентов',"Client band"));
 const head=el('div','nr-list-head',[el('div','nr-list-title',[glyph('device'),el('div','',[el('h3','',relayT('Подключённые устройства',"Connected devices")),el('p','nr-min',relayT('Нажмите на строку для подробностей',"Select a row for details"))])]),filters]);
 const columns=el('div','nr-list-columns',[relayT('Устройство',"Device"),relayT('Диапазон',"Band"),relayT('Сигнал',"Signal"),'PHY RX / TX',relayT('Подключено',"Connected"),''].map(x=>el('span','',x)));columns.setAttribute('aria-hidden','true');
 const rows=el('div','nr-list-rows'), pageInfo=el('span','nr-page-info'), previous=el('button','nr-control nr-page-btn',[icon('arrow','nr-prev'),relayT('Назад',"Back")]), next=el('button','nr-control nr-page-btn',[relayT('Далее',"Next"),icon('arrow')]);
 previous.type=next.type='button';previous.dataset.listKey='prev';next.dataset.listKey='next';
 previous.setAttribute('aria-label',relayT('Предыдущая страница клиентов',"Previous client page"));next.setAttribute('aria-label',relayT('Следующая страница клиентов',"Next client page"));
 const pager=el('div','nr-list-pager',[pageInfo,el('div','nr-page-controls',[previous,next])]);
 const warning=el('p','nr-note nr-list-warning');warning.hidden=true;
 const body=el('div','nr-wifi-body',[radio,el('section','nr-card nr-shared-list',[head,columns,rows,pager,warning])]);
 let selected='all',page=0,snapshot=null,pageSize=8;
 function entries(){if(!snapshot)return [];return snapshot.aps.filter(a=>a.stationsOk).flatMap(a=>a.clients.map(c=>({a,c,key:radioBand(a)}))).sort((x,y)=>(clientName(x.c).name||x.c.mac).localeCompare(clientName(y.c).name||y.c.mac,'ru')||x.c.mac.localeCompare(y.c.mac)||x.a.ifname.localeCompare(y.a.ifname))}
 function redraw(preserve){
  const active=document.activeElement,focusKey=preserve&&active?.dataset?.listKey,detail=preserve&&active?.dataset?.detail;
  const aps=snapshot?snapshot.aps:[],all=entries(),available=['all','2.4','5',...['6','other','unknown'].filter(k=>aps.some(a=>radioBand(a)===k))];
  if(snapshot&&!available.includes(selected))selected='all';
  const incomplete=!snapshot||!snapshot.wirelessOk||aps.some(a=>!a.stationsOk||a.limited);
  const unique=new Set(all.map(x=>x.c.mac)).size;
  count.textContent=relayT('Устройств: ',"Devices: ")+(incomplete&&!unique?'—':(incomplete?'≥ ':'')+unique)+(incomplete?relayT(' · неполные данные'," · incomplete data"):'');
  filters.replaceChildren(...available.map(key=>{
   const n=key==='all'?all.length:all.filter(x=>x.key===key).length;
   const bandAP=key==='all'?aps:aps.filter(a=>radioBand(a)===key);
   const partial=!snapshot||!snapshot.wirelessOk||bandAP.some(a=>!a.stationsOk||a.limited);
   const b=el('button','nr-filter',[el('span','',bandLabels[key]),el('span','nr-filter-count',partial?(n?'≥'+n:'—'):n)]);
   b.type='button';b.dataset.listKey='filter-'+key;b.setAttribute('aria-pressed',String(selected===key));b.setAttribute('aria-label',relayT('Фильтр: ',"Filter: ")+bandLabels[key]);b.onclick=()=>{selected=key;page=0;redraw(true)};return b;
  }));
  const shown=all.filter(x=>selected==='all'||x.key===selected),pages=Math.max(1,Math.ceil(shown.length/pageSize));page=Math.max(0,Math.min(page,pages-1));
  columns.hidden=!shown.length;
  if(!shown.length||!patchAssociationRows(rows,shown.slice(page*pageSize,(page+1)*pageSize)))rows.replaceChildren(...(shown.length?shown.slice(page*pageSize,(page+1)*pageSize).map(x=>associationRow(x.c,x.a,open)):[el('div','nr-empty nr-empty-small nr-list-empty',[glyph('device'),el('div','',[el('strong','',incomplete?relayT('Нет подтверждённых клиентов',"No confirmed clients"):relayT('Нет подключённых клиентов',"No connected clients")),el('p','nr-min',selected==='all'?(incomplete?relayT('Часть данных недоступна.',"Some data is unavailable."):relayT('Активные точки доступа пока без клиентов.',"Active access points have no clients yet.")):relayT('В выбранном диапазоне',"In the selected band"))])])]));
  pager.hidden=shown.length<=pageSize;
  pageInfo.textContent=shown.length?(page*pageSize+1)+'–'+Math.min((page+1)*pageSize,shown.length)+relayT(' из '," of ")+shown.length+relayT(' · стр. '," · page ")+(page+1)+' / '+pages:relayT('Нет подключений',"No connections");
  previous.disabled=page===0;next.disabled=page===pages-1;
  warning.hidden=!incomplete&&unique===all.length;warning.textContent=[incomplete?relayT('Не все данные доступны; показаны только подтверждённые подключения.',"Some data is unavailable; only confirmed connections are shown."):'',unique!==all.length?relayT('Устройство может быть видно на нескольких точках доступа: строки отражают подключения.',"A device may be seen by several access points: rows represent connections."):''].filter(Boolean).join(' ');
  // Preserve keyboard focus when a poll regenerates the cards or a filter/page changes.
  if(focusKey||detail){const exact=Array.from(body.querySelectorAll('button')).find(b=>(focusKey&&b.dataset.listKey===focusKey||detail&&b.dataset.detail===detail)&&!b.disabled&&!b.closest('[hidden]'));
   const fallback=filters.querySelector('[aria-pressed="true"]');(exact||fallback)?.focus({preventScroll:true});}
 }
 previous.onclick=()=>{page--;redraw(true)};next.onclick=()=>{page++;redraw(true)};
 return {body,select(key){selected=key;page=0;redraw(false);filters.querySelector('[aria-pressed="true"]')?.focus()},update(s,h){snapshot=s;radio.replaceChildren(...radioCards(s?s.aps:[],h));redraw(true)},diagnostics(h){radio.replaceChildren(...radioCards(snapshot?snapshot.aps:[],h))}};
}
function linkTo(path,label,query){const a=el('a','nr-link',label);if(typeof L.url==='function')a.href=L.url(path)+(query||'');else a.href='#';return a}
function dashLink(path,label,query){const a=linkTo(path,label,query);a.classList.add('nr-control');return a}
function pct(used,total){return ok(used)&&ok(total)&&total>0&&used>=0&&used<=total?used*100/total:null}
function meter(label,value,hint,percent,which,tone){const box=el('section','nr-card nr-metric '+tone,[el('div','nr-metric-head',[glyph(which,tone),el('p','nr-k',label)]),el('strong','nr-value',value),el('p','nr-min',hint)]);
 if(ok(percent)){const bar=el('div','nr-meter',el('i',''));bar.firstChild.style.width=Math.max(0,Math.min(100,percent))+'%';bar.title=unit(percent,'%');box.append(bar);}return box}
function routerTime(b){return typeof b?.routerTime==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(b.routerTime)?b.routerTime:'—'}
function nightSummary(v,b){
 const m=typeof v==='string'&&/^(\d{1,2}) (\d{1,2})$/.exec(v), valid=m&&+m[1]<24&&+m[2]<24&&m[1]!==m[2];
 const hour=n=>String(+n).padStart(2,'0')+':00';
 const off=v==='off';return {known:!!valid||off,enabled:!!valid,period:valid?hour(m[1])+'–'+hour(m[2]):off?relayT('Выключен',"Off"):relayT('Не настроен / нет данных',"Not configured / no data"),time:routerTime(b)};
}
function historyUsage(b){const limit=Number.isSafeInteger(b?.historyLimitBytes)&&b.historyLimitBytes>0?b.historyLimitBytes:null,bytes=Number.isSafeInteger(b?.historyBytes)&&b.historyBytes>=0&&limit!==null&&b.historyBytes<=limit?b.historyBytes:null;
 return {bytes,limit,text:unit(bytes===null?null:bytes/1024,relayT('КиБ',"KiB"))+' / '+unit(limit===null?null:limit/1024,relayT('КиБ',"KiB")),percent:pct(bytes,limit)};
}
// Live trends live only in this tab: nothing is stored or requested from the router.
const liveCap=60, liveGap=15000;
function livePush(t,now,v){if(!ok(v)){t.length=0;return}if(t.length&&now-t[t.length-1].time>liveGap)t.length=0;t.push({time:now,v});if(t.length>liveCap)t.shift()}
function trendLine(t,u){if(!t||t.length<2)return null;
 const all=t.map(p=>p.v),low=Math.min(...all),high=Math.max(...all),mid=(low+high)/2,range=Math.max(4,high-low),first=t[0].time,span=t[t.length-1].time-first||1;
 const d=t.map((p,i)=>(i?'L':'M')+(100*(p.time-first)/span).toFixed(1)+' '+(15-22*(p.v-mid)/range).toFixed(1)).join('');
 const svg=sv('svg',{viewBox:'0 0 100 30',preserveAspectRatio:'none','aria-hidden':'true'});svg.append(sv('path',{d,fill:'none',stroke:'currentColor','stroke-width':'1.6','vector-effect':'non-scaling-stroke','stroke-linejoin':'round'}));
 const n=v=>fmt.format(v).replace('-','−');
 return el('div','nr-trend',[svg,el('p','nr-min',relayT('Пока открыта страница: ',"While the page is open: ")+n(low)+'–'+n(high)+(u?' '+u:''))]);
}
function level(v,warm,hot,names){return !ok(v)?null:v>=hot?[names[2],'bad']:v>=warm?[names[1],'warn']:[names[0],'ok']}
function decorate(card,state,trend,u){if(state)card.firstChild.append(el('span','nr-chip nr-level '+state[1],state[0]));const t=trendLine(trend,u);if(t)card.append(t);return card}
// The CSV repeats the RAM history already in the browser. No MAC, IP or network names.
function historyCsv(h){
 const num=v=>ok(v)?(relayEnglish?String(v):String(v).replace('.',',')):'';
 const rows=h.samples.map(p=>[new Date(p.epoch*1000).toLocaleString(relayLocale).replace(',',''),num(p.signal),num(p.noise),num(p.snr),num(p.rxPhy),num(p.txPhy),p.ping==='ok'?relayT('есть',"yes"):p.ping==='loss'?relayT('нет ответа',"no response"):'',num(p.ping==='ok'?p.latency:null)].join(';'));
 return '\ufeff'+[relayT('Время;Сигнал, дБм;Шум, дБм;SNR, дБ;PHY приём, Мбит/с;PHY передача, Мбит/с;Ответ шлюза;Пинг, мс',"Time;Signal, dBm;Noise, dBm;SNR, dB;PHY receive, Mbit/s;PHY transmit, Mbit/s;Gateway response;Ping, ms"),...rows].join('\r\n')+'\r\n';
}
function saveCsv(h){const url=URL.createObjectURL(new Blob([historyCsv(h)],{type:'text/csv;charset=utf-8'})),a=el('a');a.href=url;a.download='nightfall-relay-history.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function resourceTrend(h,key,label,u){
 const samples=h?.state==='ok'?h.samples:[],pts=samples.filter(p=>ok(p[key]));const summary=el('small','nr-min');
 if(!pts.length){summary.textContent=relayT('Нет замеров',"No samples");return el('div','nr-hour-resource',[el('strong','',label),summary])}
 const lo=Math.min(...pts.map(p=>p[key])),hi=Math.max(...pts.map(p=>p[key])),min=key==='cpuPct'?0:lo-2,max=key==='cpuPct'?100:hi+2,start=h.now-3600;
 const svg=sv('svg',{viewBox:'0 0 360 44',preserveAspectRatio:'none','aria-hidden':'true'});let d='',prev=null;
 for(const p of samples){if(!ok(p[key])){prev=null;continue}const x=Math.max(0,Math.min(360,(p.epoch-start)/10)),y=42-(p[key]-min)*40/(max-min);
 const connected=prev&&!p.resourceGap&&!(key==='tempC'&&p.tempGap)&&p.epoch>prev.epoch&&p.epoch-prev.epoch<=75;
 d+=(connected?'L':'M')+x.toFixed(1)+' '+y.toFixed(1);if(!connected)svg.append(sv('circle',{cx:x,cy:y,r:1.5,fill:'currentColor'}));prev=p;}
 svg.append(sv('path',{d,fill:'none',stroke:'currentColor','stroke-width':1.5,'vector-effect':'non-scaling-stroke'}));
 summary.textContent=relayT('Мин ',"Min ")+unit(lo,u)+relayT(' · Макс '," · Max ")+unit(hi,u)+' · '+pts.length+' / 121';
 return el('div','nr-hour-resource',[el('strong','',label),svg,summary]);
}
function historyInfo(b){const h=historyUsage(b),card=meter(relayT('История в RAM',"History in RAM"),h.text,relayT('До 1 часа · замер раз в 30 с · без записи истории во flash',"Up to 1 h · sampled every 30 s · no history writes to flash"),h.percent,'ram','purple');card.classList.add('nr-metric-wide');return card}
function systemMetrics(b,c,live,csv,h){const ram=ok(b.memKiB)&&ok(b.availableKiB)?b.memKiB-b.availableKiB:null, disk=ok(b.overlayKiB)&&ok(b.overlayAvailableKiB)?b.overlayKiB-b.overlayAvailableKiB:null, used=pct(ram,b.memKiB);
 const history=historyInfo(b);history.append(el('div','nr-hour-resources',[resourceTrend(h,'cpuPct',relayT('Загрузка CPU · 1 ч',"CPU load · 1 h"),'%'),resourceTrend(h,'tempC',relayT('Температура · 1 ч',"Temperature · 1 h"),'°C')]));if(csv)history.append(csv);
 return [decorate(meter(relayT('Процессор',"CPU"),unit(c,'%'),relayT('Загрузка между замерами',"Load between samples"),c,'cpu','blue'),level(c,70,90,[relayT('Спокойно',"Idle"),relayT('Нагружен',"Busy"),relayT('Перегружен',"Overloaded")]),live?.cpu,'%'),
  decorate(meter(relayT('Память',"Memory"),unit(ok(ram)?ram/1024:null,relayT('МиБ',"MiB")),relayT('Занято · доступно ',"Used · available ")+unit(ok(b.availableKiB)?b.availableKiB/1024:null,relayT('МиБ',"MiB"))+relayT(' из '," of ")+unit(ok(b.memKiB)?b.memKiB/1024:null,relayT('МиБ',"MiB")),used,'ram','purple'),level(used,75,90,[relayT('В норме',"Normal"),relayT('Мало свободной',"Low free memory"),relayT('Почти занята',"Nearly full")]),live?.ram,'%'),
  decorate(meter(relayT('Температура',"Temperature"),unit(b.tempC,'°C'),b.sensor||relayT('Датчик не определён',"Sensor unknown"),ok(b.tempC)?b.tempC:null,'temp','orange'),level(b.tempC,70,85,[relayT('В норме',"Normal"),relayT('Тепло',"Warm"),relayT('Горячо',"Hot")]),live?.temp,'°C'),
  meter(relayT('Хранилище',"Storage"),unit(ok(b.overlayAvailableKiB)?b.overlayAvailableKiB/1024:null,relayT('МиБ',"MiB")),relayT('Свободно из ',"Free out of ")+unit(ok(b.overlayKiB)?b.overlayKiB/1024:null,relayT('МиБ',"MiB"))+' overlay',pct(disk,b.overlayKiB),'disk','teal'),history];}
function networkInfo(n,b){
 if(!n)return [el('p','nr-note',relayT('Интерфейс LAN не обнаружен.',"LAN interface not found.")),el('p','nr-note',relayT('IPv4-маршрут по умолчанию: ',"Default IPv4 route: ")+(b.ipv4Default===true?relayT('есть',"yes"):b.ipv4Default===false?relayT('нет',"no"):relayT('неизвестно',"unknown")))];
 const addr=(v)=>Array.isArray(v)&&v.length?v.map(x=>el('span','nr-address',addrMask(x))):'—';
 const mode=x=>({server:relayT('Сервер',"Server"),relay:'Relay',hybrid:'Hybrid',disabled:relayT('Отключено',"Disabled")})[x]||'—';
 const d=n.dhcp==='disabled'?relayT('Отключён в LAN',"Disabled on LAN"):n.dhcp==='configured'?relayT('Настроен в LAN',"Configured on LAN"):relayT('Не подтверждён',"Not confirmed");
 return [el('div','nr-line',[el('div','nr-titleline',[el('strong','nr-h',n.device),hint('lan-route',relayT('IPv4-маршрут по умолчанию: ',"Default IPv4 route: ")+(b.ipv4Default===true?relayT('есть',"yes"):b.ipv4Default===false?relayT('нет',"no"):relayT('неизвестно',"unknown"))+relayT('. Интернет не проверялся.',". Internet connectivity was not tested."))]),chip(n.state==='up'?relayT('Активен',"Active"):n.state==='down'?relayT('Неактивен',"Inactive"):relayT('Состояние не определено',"State unknown"),n.state==='up'?'ok':'warn')]),
 el('p','nr-min',n.bridge?relayT('Мост LAN',"LAN bridge")+(ok(n.ports)?relayT(' · портов: '," · ports: ")+n.ports:''):relayT('Интерфейс LAN',"LAN interface")),el('dl','nr-stats nr-network-stats',[cell('IPv4',addr(n.ipv4)),cell('IPv6',addr(n.ipv6)),cell(relayT('Шлюз LAN (IPv4)',"LAN gateway (IPv4)"),addrMask(n.gateway4)),cell(relayT('MAC интерфейса',"Interface MAC"),addrMask(n.mac,'mac')),cell('DHCPv4',d),...(n.dhcp==='configured'?[cell(relayT('Локальные IPv4-аренды',"Local IPv4 leases"),unit(n.leases4,''))]:[]),...(n.dhcp6?[cell('DHCPv6',mode(n.dhcp6))]:[]),...(n.ra?[cell('RA',mode(n.ra))]:[])]),...(n.dhcp==='disabled'?[el('p','nr-note',relayT('DHCP на LAN выключен. Аренды выдаёт другое устройство; смотрите их на основном роутере.',"DHCP is disabled on LAN. Another device assigns leases; check the main router."))]:[])];
}
function chart(suffix='main',client=false,link=false){
 const sel=choose(client?relayT('Показатель графика клиента',"Client chart metric"):relayT('Показатель графика',"Chart metric"),[['signal',relayT('Сигнал',"Signal")],['phy','PHY RX / TX'],...(link?[['latency',relayT('Задержка LAN',"LAN latency")]]:[]),...(!client?[['latency',relayT('Задержка LAN',"LAN latency")],['snr','SNR'],['traffic',relayT('Трафик RX / TX',"RX / TX traffic")],['rx',relayT('Приём',"Receive")],['tx',relayT('Передача',"Transmit")]]:[])]);
 const range=choose(client?relayT('Период графика клиента',"Client chart range"):relayT('Период графика',"Chart range"),[['5',relayT('5 мин',"5 min")],['15',relayT('15 мин',"15 min")],['60',relayT('1 час',"1 hour")]]);
 range.value='60';let userRange=false;
 function segmented(select,cl,entries){const box=el('div',cl,entries.map(([v,t])=>{const b=el('button','',t);b.type='button';b.dataset.value=v;b.onclick=()=>{if(b.disabled)return;select.value=v;if(select===range)userRange=true;select.onchange()};return b}));box.setAttribute('role','group');box.setAttribute('aria-label',select.getAttribute('aria-label'));return box}
 const ranges=segmented(range,'nr-segments',[['5',relayT('5 мин',"5 min")],['15',relayT('15 мин',"15 min")],['60',relayT('1 час',"1 hour")]]);
 const tabs=segmented(sel,'nr-tabs',[['signal',relayT('Сигнал',"Signal")],...(!client||link?[['latency',relayT('Пинг',"Ping")]]:[]),['phy','PHY'],...(!client?[['snr','SNR'],['traffic',relayT('Трафик',"Traffic")]]:[])]);
 const sync=()=>{for(const [box,select] of [[ranges,range],[tabs,sel]])for(const b of box.children){b.setAttribute('aria-pressed',String(b.dataset.value===select.value));b.disabled=select===range&&range.disabled}};
 const marker=el('div','nr-marker',[el('i','nr-marker-line'),el('i','nr-marker-dot'),el('span','nr-marker-label',[el('span',''),el('strong','')])]);marker.hidden=true;marker.setAttribute('aria-hidden','true');
 const axes=el('div','nr-axis'),legend=el('div','nr-chart-legend'),tip=el('div','nr-tip',relayT('Ожидание первого замера',"Waiting for the first sample")),live=[],labels=el('div','nr-charttime'),source=el('span','','');
 const svg=sv('svg',{class:'nr-plot',viewBox:'0 0 300 100',preserveAspectRatio:'none',tabindex:'0',role:'img','aria-label':relayT('История линии связи; стрелки влево и вправо выбирают замер',"Link history; use the left and right arrow keys to select a sample")});
 const defs=sv('defs',{});for(const [id,color] of [['nr-chart-area-'+suffix,'var(--acc)'],['nr-chart-tx-area-'+suffix,'var(--violet)']]){
  const g=sv('linearGradient',{id,x1:'0%',x2:'0%',y1:'0%',y2:'100%'});for(const [off,op] of [['0%','.25'],['100%','0']])g.append(sv('stop',{offset:off,'stop-color':color,'stop-opacity':op}));defs.append(g);}
 svg.append(defs);
 for(let i=0;i<3;i++)svg.append(sv('line',{class:'grid',x1:0,x2:300,y1:i*50,y2:i*50}));
 const layer=sv('g',{});svg.append(layer);
 const summary=el('div','nr-chart-summary'),filled=el('span','nr-min nr-history-fill');
 const title=el('div','nr-chart-title',[el('p','nr-k',client&&!link?relayT('Подключение',"Connection"):relayT('Магистраль',"Uplink")),el('h3','',relayT('История связи',"Link history"))]);
 const timeline=client&&!link?el('section','nr-client-timeline'):null;
 const body=el('div','nr-chart',[el('div','nr-chart-head',[title,ranges]),tabs,el('div','nr-chartframe',[axes,el('div','nr-plotbox',[svg,marker])]),labels,
  el('div','nr-chart-keys',[legend,el('span','nr-key mean',[el('i',''),relayT('Среднее',"Average")]),el('span','nr-key gap',[el('i',''),relayT('Нет замера',"No sample")])]),el('div','nr-chart-foot',[summary,tip,el('p','nr-min',[source,' ',filled])])]);
 let selected=null,now=0,history=[],saved=null,span=300000,largeChoice='5',timelineSaved=null,timelineRange=null;const hiddenCurves=new Set();
 function draw(){


  const mode=sel.value,keys=mode==='signal'?['signal']:mode==='phy'?['rxPhy','txPhy']:mode==='traffic'?['rx','tx']:[mode], sig=mode==='signal', snrMode=mode==='snr',latency=mode==='latency',label=sig?relayT('дБм',"dBm"):snrMode?relayT('дБ',"dB"):latency?relayT('мс',"ms"):relayT('Мбит/с',"Mbit/s"), traffic=['traffic','rx','tx'].includes(mode);
  if(!userRange&&!range.disabled&&range.value==='60'&&!(saved&&saved.state==='ok'&&saved.samples.length))range.value='5';
  else if(!userRange&&!range.disabled&&saved&&saved.state==='ok'&&saved.samples.length)range.value='60';
  const liveOnly=traffic&&!saved?.samples?.some(p=>p.id&&keys.some(k=>ok(p[k])));
  if(liveOnly&&!range.disabled){largeChoice=range.value;range.value='5'}
  if(!liveOnly&&range.disabled)range.value=largeChoice;
  range.disabled=liveOnly;sync();
  if(timeline&&(timelineSaved!==saved||timelineRange!==range.value)){timelineSaved=saved;timelineRange=range.value;const minutes=Number(range.value),n=saved&&saved.state==='ok'?saved.now:null,points=n?saved.samples.filter(p=>p.epoch>=n-minutes*60&&p.epoch<=n):[],slots=new Map(),add=points.forEach(p=>{const k=Math.floor((n-p.epoch)/30);slots.set(k,slots.has(k)?null:p)}),cells=Array.from({length:minutes*2+1},(_,i)=>{const p=slots.get(minutes*2-i),key=p?.id&&ok(p.freq)?radioBand({mhz:p.freq}):'unknown';const item=el('span','nr-timeline-cell '+key.replace('.','-'));item.title=p?hhmm.format(p.epoch*1000)+' · '+(key==='unknown'?relayT('Нет замера',"No sample"):band(p.freq)):relayT('Нет замера',"No sample");return item});const transitions=[];for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i];if(a.id&&b.id&&ok(a.freq)&&ok(b.freq)&&radioBand({mhz:a.freq})!==radioBand({mhz:b.freq})&&b.epoch-a.epoch<=45&&b.reason==='normal')transitions.push(el('li','',hhmm.format(b.epoch*1000)+' · '+band(a.freq)+' → '+band(b.freq)))}timeline.replaceChildren(el('h3','',relayT('История подключений',"Connection history")),el('div','nr-timeline-scroll',el('div','nr-timeline-track',cells)),el('p','nr-min',minutes+relayT(' мин назад · Сейчас · Нет замера ≠ обрыв'," min ago · Now · Missing sample ≠ disconnect")),el('div','nr-timeline-keys',[chip(relayT('2,4 ГГц',"2.4 GHz"),''),chip(relayT('5 ГГц',"5 GHz"),''),chip(relayT('6 ГГц',"6 GHz"),''),chip(relayT('Нет замера',"No sample"),'')]),el('ul','nr-timeline-events',transitions.slice(-8).reverse()));}
  const minutes=Number(range.value);span=minutes*60000;
  const background=!liveOnly&&saved&&saved.state==='ok'&&saved.samples.length>0;
  const latestLive=live[live.length-1],peer=latestLive&&latestLive.id;
  const usable=p=>!!p&&!!p.id&&keys.some(k=>ok(p[k]))&&(!latency||p.ping==='ok');
  const persisted=background&&!!freshHistory(saved)&&saved.samples.some(p=>usable(p)&&p.epoch*1000>=saved.now*1000-span&&(!peer||p.id===peer));
  // No stitching of router timestamps and browser timestamps. A 5-minute
  // live fallback is selected only when the current identity has no usable
  // background samples. Gateway/SNR and long periods remain RAM-only.
  const backgroundOnly=!liveOnly&&(traffic||persisted||minutes>5||snrMode||latency);
  now=backgroundOnly?(saved&&Number.isSafeInteger(saved.now)?saved.now*1000:0):(latestLive?latestLive.wall:0);
  history=backgroundOnly?(background?saved.samples.map(p=>({...p,wall:p.epoch*1000})).filter(p=>p.wall>=now-span):[]):live.filter(p=>p.wall>=now-span);
  if(latency)history=history.map(p=>p.ping==='ok'&&p.gateway&&ok(p.latency)?{...p,id:(p.id||'gateway')+'|'+p.gateway}:{...p,id:null,latency:null});
  const gapLimit=backgroundOnly?75000:15000;
  labels.replaceChildren(...Array.from({length:5},(_,i)=>el('span','',now?hhmm.format(now-span+span*i/4):'—')));
  source.textContent=backgroundOnly?relayT('Фоновые замеры · 30 с · RAM · ',"Background samples · 30 s · RAM · ")+minutes+relayT(' мин'," min"):traffic?relayT('Только трафик открытой страницы · 5 мин',"Traffic while the page is open only · 5 min"):relayT('Живые замеры открытой страницы · 5 мин',"Live samples while the page is open · 5 min");
  if(!traffic&&!persisted&&minutes===5)source.textContent+=' · '+historyNotice(saved);if(backgroundOnly&&background&&!freshHistory(saved))source.textContent+=relayT(' · последний фоновой замер устарел'," · last background sample is stale");
  if(selected!==null&&!history.some(p=>p.wall===selected))selected=null;
  const values=history.flatMap(p=>p.id?keys.map(k=>p[k]).filter(ok):[]);
  let min=0,max=Math.max(1,...values)*1.1;
  if(snrMode&&values.length){min=Math.min(0,Math.min(...values));max=Math.max(1,Math.max(...values))*1.1}
  if(sig){const lo=values.length?Math.min(...values):-70,hi=values.length?Math.max(...values):-50,size=Math.max(20,Math.ceil((hi-lo+6)/4)*4);min=Math.floor((lo+hi-size)/2);max=min+size;}
  const x=p=>300-(now-p.wall)*300/span,y=(p,k)=>100-Math.max(0,Math.min(1,(p[k]-min)/(max-min)))*100;
  layer.replaceChildren();
  if(sig){for(const [lo,hi,cls] of [[min,-78,'weak'],[-78,-67,'fair'],[-67,max,'good']]){const top=Math.max(lo,min),bottom=Math.min(hi,max);if(bottom>top){const sy=y({signal:bottom},'signal'),height=y({signal:top},'signal')-sy;layer.append(sv('rect',{x:0,y:sy,width:300,height,class:'nr-rssi-zone '+cls}))}}}
  for(let i=1;i<history.length;i++){
   const a=history[i-1],b=history[i];
   if(!usable(a)||!usable(b)||b.gap||b.wall-a.wall>gapLimit||a.id!==b.id){
    const from=Math.max(0,x(a)),to=Math.min(300,x(b));
    if(to>from)layer.append(sv('rect',{x:from,y:0,width:to-from,height:100,class:'nr-chart-gap'}));
   }
  }
  if(sig&&values.length&&!hiddenCurves.has('signal')){const average=values.reduce((sum,v)=>sum+v,0)/values.length,lineY=y({signal:average},'signal');layer.append(sv('line',{x1:0,x2:300,y1:lineY,y2:lineY,class:'nr-average-marker'}))}
  const stats=keys.map(k=>{const a=history.filter(p=>p.id&&ok(p[k])).map(p=>p[k]);return el('span','nr-min',[el('strong','',k==='signal'?'RSSI':k==='snr'?'SNR':k==='latency'?'LAN':k.startsWith('tx')?'TX':'RX'),relayT(' · Мин '," · Min ")+unit(a.length?Math.min(...a):null,label)+relayT(' · Сред '," · Avg ")+unit(a.length?a.reduce((s,v)=>s+v,0)/a.length:null,label)+relayT(' · Макс '," · Max ")+unit(a.length?Math.max(...a):null,label)])});
  summary.replaceChildren(...stats);filled.textContent=background?relayT('История ',"History ")+saved.samples.length+relayT(' / 121 срезов'," / 121 samples")+(backgroundOnly&&!client&&saved.events?.some(e=>['wds-down','wds-up','wds-peer'].includes(e.type))?relayT(' · метки разрыва/восстановления/смены'," · disconnect/recovery/change markers"):''):'';
  if(backgroundOnly&&!client&&saved&&Array.isArray(saved.events))for(const e of saved.events){if(!Number.isSafeInteger(e.epoch)||e.epoch*1000<now-span||e.epoch*1000>now||!['wds-down','wds-up','wds-peer'].includes(e.type))continue;const pos=x({wall:e.epoch*1000}),ln=sv('line',{x1:pos,x2:pos,y1:0,y2:100,class:'nr-event-marker '+e.type});const label=sv('title',{});label.textContent=(e.type==='wds-down'?relayT('Обнаружен разрыв WDS',"WDS disconnect detected"):e.type==='wds-up'?relayT('WDS восстановлено',"WDS restored"):relayT('Смена узла/канала',"Peer/channel changed"))+' · '+clock.format(e.epoch*1000)+relayT(' (наблюдение)'," (observed)");ln.append(label);layer.append(ln)}
  axes.replaceChildren(...Array.from({length:3},(_,i)=>el('span','',unit(Math.round((max-(max-min)*i/2)*10)/10,'').replace('-','−'))));
  const candidate=selected==null?history[history.length-1]:history.find(p=>p.wall===selected);
  const active=candidate&&candidate.id?candidate:null;
  function color(k){return k.startsWith('tx')?'tx':'rx'}
  function display(k){return k==='signal'?relayT('Сигнал',"Signal"):k==='snr'?'SNR':k==='latency'?relayT('Задержка LAN',"LAN latency"):k.startsWith('tx')?relayT('Передача',"Transmit"):relayT('Приём',"Receive")}
  const activeLegend=document.activeElement?.dataset?.series;
  legend.replaceChildren(...keys.map(k=>{const b=el('button','nr-legend-entry',[el('i','nr-dot '+color(k)),el('span','',display(k)),el('strong','',unit(active&&active[k],label))]);b.type='button';b.dataset.series=k;b.setAttribute('aria-pressed',String(!hiddenCurves.has(k)));b.setAttribute('aria-label',relayT('Линия: ',"Series: ")+display(k));b.onclick=()=>{hiddenCurves.has(k)?hiddenCurves.delete(k):hiddenCurves.add(k);draw()};return b}));
  if(activeLegend)Array.from(legend.children).find(b=>b.dataset.series===activeLegend)?.focus({preventScroll:true});
  for(const k of keys){if(hiddenCurves.has(k))continue;let seg=[],last=null;const tone=color(k);
   function flush(){if(!seg.length)return;const d=seg.map((p,i)=>(i?'L':'M')+x(p).toFixed(1)+' '+y(p,k).toFixed(1)).join('');
    if(seg.length>1){layer.append(sv('path',{d:d+'L'+x(seg[seg.length-1]).toFixed(1)+' 100L'+x(seg[0]).toFixed(1)+' 100Z',fill:tone==='tx'?'url(#nr-chart-tx-area-'+suffix+')':'url(#nr-chart-area-'+suffix+')'}),sv('path',{d,class:'curve '+tone}));}
    else layer.append(sv('circle',{cx:x(seg[0]),cy:y(seg[0],k),r:2,class:tone}));seg=[];}
   for(const p of history){if(!ok(p[k])||!p.id||p.gap||last&&(p.wall-last.wall>gapLimit||last.id!==p.id||p.wall<=last.wall))flush();if(ok(p[k])&&p.id)seg.push(p);last=p;}flush();
  }
  const has=active&&keys.some(k=>ok(active[k]));
  const reasonText={clock:relayT('Скачок часов',"Clock change"),disconnect:relayT('Разрыв соединения',"Disconnection"),'no-wds':relayT('WDS не подтверждён',"WDS not confirmed"),interval:relayT('Пауза между замерами',"Gap between samples"),restart:relayT('Перезапуск сборщика',"Collector restarted"),invalid:relayT('Некорректный замер',"Invalid sample")};
  const gapNote=candidate?(candidate.state==='down'?relayT('Соединение отсутствовало',"No connection"):reasonText[candidate.reason]||relayT('Нет подтверждённой величины',"No confirmed value")):null;
  tip.textContent=has?clock.format(active.wall)+(sig?relayT(' · Сигнал'," · Signal"):mode==='phy'?relayT(' · PHY радиолинии'," · Radio PHY"):latency?relayT(' · Шлюз LAN'," · LAN gateway"):snrMode?' · SNR':relayT(' · Скорость данных'," · Data rate"))+(active.gap?relayT(' · новый сегмент'," · new segment"):''):(candidate?clock.format(candidate.wall)+' · '+gapNote:backgroundOnly?historyNotice(saved):relayT('Замера нет',"No sample"))+relayT('. Пропуски не заполняются.',". Gaps are not filled.");
  // Callout: the selected sample, otherwise the worst signal / ping of the period, otherwise the latest one.
  const main=keys.find(k=>!hiddenCurves.has(k));let point=selected!=null?active:null;
  if(selected==null&&main){const own=history.filter(p=>p.id&&ok(p[main]));if(own.length)point=sig?own.reduce((a,b)=>b[main]<a[main]?b:a):latency?own.reduce((a,b)=>b[main]>a[main]?b:a):own[own.length-1]}
  marker.hidden=!(point&&main&&ok(point[main]));
  if(!marker.hidden){const px=Math.max(0,Math.min(100,x(point)/3)),py=y(point,main),label_=marker.lastChild;
   marker.style.setProperty('--x',px+'%');marker.style.setProperty('--y',py+'%');marker.dataset.side=px>82?'right':px<18?'left':'mid';
   label_.firstChild.textContent=hhmm.format(point.wall);label_.lastChild.textContent=unit(point[main],label).replace('-','−')}
  tip.classList.toggle('sr',!!has&&selected==null);
 }
 function at(e){if(!history.length)return;const rect=svg.getBoundingClientRect();const target=now-span+(e.clientX-rect.left)/rect.width*span;selected=history.reduce((a,b)=>Math.abs(a.wall-target)<=Math.abs(b.wall-target)?a:b).wall;draw()}
 svg.addEventListener('pointermove',at);svg.addEventListener('pointerdown',at);svg.addEventListener('pointerleave',()=>{selected=null;draw()});
 svg.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End','Escape'].includes(e.key)||!history.length)return;e.preventDefault();
 let i=selected==null?history.length-1:history.findIndex(p=>p.wall===selected);if(e.key==='Home')i=0;else if(e.key==='End')i=history.length-1;else if(e.key==='ArrowLeft')i--;else if(e.key==='ArrowRight')i++;
 selected=e.key==='Escape'?null:history[Math.max(0,Math.min(history.length-1,i))].wall;draw()});
 sel.onchange=()=>{selected=null;hiddenCurves.clear();draw()};
 range.onchange=()=>{selected=null;draw()};if(timeline)body.append(timeline);draw();
 return {body,add(p){if(live.length&&p.wall<=live[live.length-1].wall)live.length=0;live.push(p);while(live.length>cap||p.wall-live[0].wall>300000)live.shift();draw()},history(h){saved=h;draw()}};
}
// Opening a top-layer dialog removes Bootstrap's viewport scrollbar. Keep the
// original viewport position across that temporary width reflow, not across navigation.
function modalScrollPosition(){return {x:window.scrollX,y:window.scrollY,w:window.innerWidth,h:window.innerHeight}}
function restoreModalScroll(root,pos){if(!pos||!root.isConnected||window.innerWidth!==pos.w||window.innerHeight!==pos.h)return;
 // Read layout after the :has(dialog[open]) background lock is removed.
 document.documentElement.getBoundingClientRect();window.scrollTo({left:pos.x,top:pos.y,behavior:'instant'});
}
function details(root,renamed){
 const dialog=el('dialog','nr-dialog'), frame=el('div','nr-dialog-frame'), title=el('h2','', relayT('Подробности',"Details"));title.id='nr-dialog-title';
 dialog.id='nr-detail-dialog';
 const close=el('button','nr-control nr-close','×');close.type='button';close.setAttribute('aria-label',relayT('Закрыть окно',"Close dialog"));
 const back=el('button','nr-control nr-band-back',relayT('Назад к списку',"Back to list"));back.type='button';back.hidden=true;
 const content=el('div','nr-dialog-content'), chartBox=el('div','nr-dialog-chart');
 const input=el('input','nr-control');input.maxLength=40;input.placeholder=relayT('Например, Телевизор',"For example, TV");input.setAttribute('aria-label',relayT('Своё имя устройства',"Custom device name"));
 const renameButton=el('button','nr-control',relayT('Сохранить имя',"Save name")),renameStatus=el('p','nr-note nr-rename-status','');renameStatus.setAttribute('role','status');
 const form=el('form','nr-line nr-rename',[input,renameButton,renameStatus]);let renaming=false;
 function renameAccess(){input.disabled=renameButton.disabled=!nameWriteAllowed||renaming;}
 form.onsubmit=async e=>{e.preventDefault();if(!selected||!selected.startsWith('client|')||!nameWriteAllowed||renaming||privacyMode!=='none')return;
  const key=selected,mac=selected.split('|')[2],v=input.value.trim();if(!goodName(v)){renameStatus.textContent=relayT('Имя должно содержать до 40 символов без управляющих знаков.',"The name may contain up to 40 characters and no control characters.");return}
  renaming=true;renameAccess();let result=false;try{result=await renamed(mac,v)}catch(_){}renaming=false;renameAccess();
  if(selected===key&&dialog.open){renameStatus.textContent=result?(v?relayT('Имя сохранено на ретрансляторе.',"Name saved on the relay."):relayT('Своё имя удалено.',"Custom name removed.")):relayT('Не удалось сохранить имя. Проверьте права доступа и повторите.',"Could not save the name. Check permissions and try again.");renameButton.focus({preventScroll:true})}
 };
 const types=el('div','nr-type-choice');types.hidden=true;let typeFor=null;const subtitle=el('p','nr-dialog-sub','');dialog.setAttribute('aria-labelledby',title.id);frame.append(el('div','nr-dialog-head',[el('p','nr-k nr-kicker',relayT('Nightfall · Подробнее',"Nightfall · Details")),back,close]),el('div','nr-dialog-title',[title,subtitle ]),form,types,content,chartBox);dialog.append(frame);root.append(dialog);
 const freshness=el('p','nr-state',relayT('Нет свежих данных. Ожидаем следующий снимок.',"No recent data. Waiting for the next snapshot."));freshness.setAttribute('role','status');
 let returnScroll=null,selected=null, section=null, opener=null, bandState=null, latest=null, latestWall=null, latestRates=null, dgraph=null, focusKey=null, saved=null, uplinkHistory=null, historyAt=-Infinity, token=0;
 function find(s,key){if(!s||!key)return null;
  const [type,ifname,mac]=key.split('|');if(type==='link'){const l=s.links.find(l=>l.ifname===ifname&&(l.bssid||'')===mac);return l?{type,l}:null;}
  const a=s.aps.find(a=>a.ifname===ifname&&a.stationsOk),c=a&&a.clients.find(c=>c.mac===mac);if(c)return {type,a,c};const matches=s.aps.filter(a=>a.stationsOk&&!a.limited).flatMap(a=>a.clients.filter(c=>c.mac===mac).map(c=>({type,a,c})));return matches.length===1?matches[0]:null;
 }
 function setLinkHistory(){if(!dgraph||!selected||!selected.startsWith('link|'))return;const [,ifname,bssid]=selected.split('|');saved=uplinkHistory?{...uplinkHistory,samples:uplinkHistory.samples.map(p=>p.ifname===ifname&&p.bssid===bssid?p:{...p,id:null,gap:true})}:null;dgraph.history(saved)}
 function poll(){if(!selected||!dialog.open||document.hidden||!root.isConnected)return;if(selected.startsWith('link|')){setLinkHistory();update(latest,latestWall,false,false);return}if(performance.now()-historyAt<historyInterval)return;
  historyAt=performance.now();const t=++token,[,ifname,mac]=selected.split('|');
  Promise.resolve().then(()=>readClientHistory('*',mac)).then(historyData,()=>historyData(null)).then(h=>{if(t!==token||!dialog.open||document.hidden||!root.isConnected)return;saved=h;dgraph?.history(h);update(latest,latestWall,false,false)});
 }
 function update(s,wall,gap,record,linkRates){latest=s;latestWall=wall;if(record)latestRates=linkRates||null;if(section==='band'&&dialog.open){renderBand();return}if(section&&dialog.open){freshness.hidden=!!s;return}if(!selected||!dialog.open)return;const m=find(s,selected);types.hidden=!m||m.type!=='client'||privacyMode!=='none';if(!types.hidden&&typeFor!==m.c.mac){typeFor=m.c.mac;types.replaceChildren(typeControl(typeFor))}
  if(!m){title.textContent=relayT('Подключение не подтверждено',"Connection not confirmed");subtitle.textContent='';content.replaceChildren(el('p','nr-state',relayT('Объект больше не представлен в свежем снимке.',"This item is no longer present in the latest snapshot.")));if(dgraph&&record)dgraph.add({wall,id:null,gap:true});return;}
  const data=m.type==='client'?m.c:m.l, a=m.type==='client'?m.a:null;
  const info=a?clientName(data):null;
  const currentRates=!a&&s&&identity(data)&&identity(data)===identity(primary(s.links))&&latestRates?latestRates:{rx:null,tx:null};
  const rawHistory=freshHistory(saved), p=a?(rawHistory&&rawHistory.id===a.ifname+'|'+data.mac+'|'+a.mhz?rawHistory:null):matchedHistory(saved,data);
  title.textContent=m.type==='client'?clientLabel(data):(data.four===true?relayT('Магистраль WDS',"WDS uplink"):relayT('Магистраль Wi-Fi',"Wi-Fi uplink"));subtitle.textContent=a?relayT('Локальное подключение к ретранслятору',"Local connection to the relay")+(privacyMode==='screenshot'?'':' · '+labelSources[clientName(data).source]):relayT('Связь между роутером и ретранслятором',"Link between the router and relay");dialog.classList.toggle('nr-link-dialog',!a);form.hidden=m.type!=='client'||privacyMode!=='none';renameAccess();
  content.classList.toggle('nr-modal-link',!a);
  content.replaceChildren(...(a&&privacyMode!=='screenshot'?[el('section','nr-name-provenance',[el('div','nr-line',[chip(labelSources[info.source],info.source==='unknown'?'':'ok'),chip(relayT('MAC наблюдается на RE',"MAC observed on relay"),'ok'),Number.isFinite(info.ttl)?el('span','nr-min',relayT('Кэш: ',"Cache: ")+info.ttl+relayT(' с'," s")):null]),el('strong','',info.source==='unknown'?relayT('Название не подтверждено',"Name not confirmed"):info.source.endsWith('DHCP')?relayT('Имя передано устройством, модель не подтверждена',"Device-provided name; model not confirmed"):relayT('Имя связано с текущим MAC',"Name associated with current MAC")),el('p','nr-note',relayT('Название не определяется по IP. ',"Name is not inferred from the IP address. ")+(Number.isFinite(info.ttl)?relayT('При истечении кэша подпись исчезнет.',"The label disappears when the cache expires."):relayT('Своё имя имеет приоритет.',"A custom name takes precedence.")))])]:[]),...(!a?[el('div','nr-modal-map',[hardware('router'),el('div','',[el('strong','',relayT('Основной роутер',"Main router")),el('span','nr-min',uplinkNetwork(data)),el('div','nr-modal-wire'),el('span','nr-min',band(data.mhz))]),hardware('relay')])]:[]),el('div','nr-dialog-status',[glyph(m.type==='client'?'device':'router', 'blue'),el('div','',[chip(m.type==='client'?relayT('Локальная станция',"Local station"):data.status==='up'?relayT('Подключён',"Connected"):relayT('Нет соединения',"No connection"),m.type==='client'||data.status==='up'?'ok':'warn'),el('p','nr-min',band(a?a.mhz:data.mhz))])]),
   el('dl','nr-stats nr-modal-stats',[...(a?[cell(relayT('MAC устройства',"Device MAC"),addrMask(data.mac,'mac')),cell(relayT('IPv4 по локальной аренде',"IPv4 from local lease"),addrMask(data.ip)),cell('SSID',named('ssid',a.ssid)),cell(relayT('Интерфейс',"Interface"),a.ifname),cell(relayT('Канал',"Channel"),unit(a.channel,'')),cell(relayT('Ширина',"Width"),unit(a.width,relayT('МГц',"MHz")))]:[cell('BSSID',addrMask(data.bssid,'mac')),cell(relayT('Интерфейс',"Interface"),data.ifname),cell(relayT('Канал',"Channel"),unit(data.channel,'')),cell(relayT('Ширина',"Width"),unit(data.width,relayT('МГц',"MHz"))),cell(relayT('Режим',"Mode"),data.four===true?relayT('WDS · 4 адреса',"WDS · 4 addresses"):data.four===false?relayT('Клиент Wi-Fi',"Wi-Fi client"):relayT('Не подтверждён',"Not confirmed"))]),cell(relayT('Сигнал',"Signal"),signalBars(data.signal)),cell(relayT('PHY приём',"PHY receive"),unit(data.rxPhy,relayT('Мбит/с',"Mbit/s"))),cell(relayT('PHY передача',"PHY transmit"),unit(data.txPhy,relayT('Мбит/с',"Mbit/s"))),cell(relayT('Время подключения',"Connection duration"),dur(data.seconds)),cell(relayT('Шум · фоновый замер',"Noise · background sample"),unit(p&&p.noise,relayT('дБм',"dBm"))),cell(relayT('SNR · фоновый замер',"SNR · background sample"),unit(p&&p.snr,relayT('дБ',"dB"))),...(!a?[cell(relayT('Пинг шлюза',"Gateway ping"),unit(p&&p.ping==='ok'?p.latency:null,relayT('мс',"ms"))),cell(relayT('Ответ шлюза',"Gateway response"),p?.ping==='ok'?relayT('Есть ответ',"Response received"):p?.ping==='loss'?relayT('Нет ответа',"No response"):relayT('Нет замера',"No sample")),cell(relayT('Трафик uplink RX',"Uplink RX traffic"),unit(currentRates.rx,relayT('Мбит/с',"Mbit/s"))),cell(relayT('Трафик uplink TX',"Uplink TX traffic"),unit(currentRates.tx,relayT('Мбит/с',"Mbit/s")))]:[])]),
   el('p','nr-note',a?relayT('IP показывается только при однозначной локальной аренде. PHY и сигнал измерены на RE.',"IP is shown only when there is an unambiguous local lease. PHY and signal are measured on the relay."):relayT('Показатели локального интерфейса. PHY не является скоростью Интернета.',"Local interface measurements. PHY is not the Internet speed.")));
  if(!a){
   // Keep the radio details foldable; lead with the figures a person acts on.
   const extraOpen=opened.has('modal-radio'),all=content.querySelector('.nr-modal-stats');
   const up=data.status==='up',busy=up&&freshHistory(saved)&&saved.radios.find(r=>r&&r.mhz===data.mhz&&ok(r.busy));
   const att=pingAttempts(saved||{samples:[]},p).filter(x=>x.epoch>=saved.now-300),loss=att.length?100*att.filter(x=>x.ping==='loss').length/att.length:null;
   const row=(k,v)=>el('div','nr-row-line'+(v===relayT('Нет данных',"No data")?' none':''),[el('dt','',k),el('dd','',v)]);
   const or=v=>v==='—'?relayT('Нет данных',"No data"):v.replace('-','−');
   const speed=(k,v,tone)=>el('div','nr-speed '+tone,[el('p','',[icon('arrow',tone),k]),el('p','',[el('strong','',ok(v)?fmt.format(v):'—'),el('span','',relayT(' Мбит/с'," Mbit/s"))])]);
   content.replaceChildren(el('span','nr-chip '+(up?'ok':'warn'),up?relayT('Связь есть',"Connected"):relayT('Нет связи',"Disconnected")),
    el('div','nr-modal-map'+(up?' connected':''),[el('div','',[hardware('router'),el('strong','',relayT('Основной роутер',"Main router")),el('span','nr-min nr-uplink-network',uplinkNetwork(data))]),el('div','',[el('span','nr-wire-label',(data.four===true?'WDS':'Wi-Fi')+' · '+band(data.mhz)),el('div','nr-modal-wire')]),el('div','',[hardware('relay'),el('strong','',relayT('Ретранслятор',"Relay"))])]),
    el('section','nr-card',[el('p','nr-k',relayT('Качество связи',"Link quality")),el('dl','nr-rows',[row(relayT('Сигнал на ретрансляторе',"Signal at relay"),or(unit(data.signal,relayT('дБм',"dBm")))),row(relayT('Ответ шлюза',"Gateway response"),p?.ping==='loss'?relayT('Нет ответа',"No response"):or(unit(p&&p.ping==='ok'?p.latency:null,relayT('мс',"ms")))),row(relayT('Потери за 5 минут',"Packet loss over 5 min"),or(unit(loss,'%'))),row(relayT('Занятость эфира',"Channel occupancy"),or(unit(busy?busy.busy:null,'%')))]),busy?null:el('p','nr-note',[icon('info'),relayT(' Занятость канала сейчас не получена.'," Channel occupancy is currently unavailable.")])]),
    el('section','nr-card',[el('p','nr-k',relayT('Трафик через ретранслятор',"Traffic through relay")),el('div','nr-speeds',[speed(relayT('Приём',"Receive"),currentRates.rx,'rx'),speed(relayT('Передача',"Transmit"),currentRates.tx,'tx')]),el('p','nr-min',relayT('За интервал между двумя замерами.',"Over the interval between samples."))]));
   const extra=fold('modal-radio','nr-modal-extra',[el('span','',relayT('Радиолиния · PHY, канал, адреса',"Radio link · PHY, channel, addresses"))],[all]);extra.open=extraOpen;content.append(extra);
  }
  if(dgraph&&record){const confirmed=m.type==='client'||data.status==='up';dgraph.add({wall,id:confirmed?(a?a.ifname+'|'+data.mac+'|'+a.mhz:identity(data)):null,signal:confirmed&&ok(data.signal)?data.signal:null,rxPhy:confirmed&&ok(data.rxPhy)?data.rxPhy:null,txPhy:confirmed&&ok(data.txPhy)?data.txPhy:null,gap})}
 }
 function renderBand(restoreKey){
  if(!bandState)return;const key=bandState.key,active=document.activeElement;
  const focused=restoreKey||active?.dataset?.detail,action=active?.dataset?.bandAction;
  let restoreScroll=0;
  const aps=latest?.aps?.filter(a=>radioBand(a)===key)||[],confirmed=aps.filter(a=>a.stationsOk),partial=!latest?.wirelessOk||!aps.length||aps.some(a=>!a.stationsOk||a.limited);
  const rows=confirmed.flatMap(a=>a.clients.map(c=>({a,c}))).sort((x,y)=>(clientName(x.c).name||x.c.mac).localeCompare(clientName(y.c).name||y.c.mac,'ru')||x.c.mac.localeCompare(y.c.mac)||x.a.ifname.localeCompare(y.a.ifname));
  const size=8,pages=Math.max(1,Math.ceil(rows.length/size));bandState.page=Math.min(bandState.page,pages-1);const start=bandState.page*size;
  const shown=rows.slice(start,start+size);let list=content.querySelector('.nr-band-modal-list'),summary=content.querySelector('.nr-band-summary'),pager=content.querySelector('.nr-band-modal-pager'),scrollNote=content.querySelector('.nr-band-scroll-note');
  if(!list||!summary||!pager||!scrollNote){
   restoreScroll=list?.scrollTop??bandState.scroll??0;
   list=el('div','nr-band-modal-list');summary=el('p','nr-note nr-band-summary');
   const prev=el('button','nr-control',relayT('Назад',"Back")),next=el('button','nr-control',relayT('Далее',"Next"));prev.type=next.type='button';prev.dataset.bandAction='prev';next.dataset.bandAction='next';prev.setAttribute('aria-label',relayT('Предыдущая страница диапазона',"Previous band page"));next.setAttribute('aria-label',relayT('Следующая страница диапазона',"Next band page"));
   const change=delta=>{bandState.page+=delta;bandState.scroll=0;list.scrollTop=0;renderBand()};prev.onclick=()=>change(-1);next.onclick=()=>change(1);
   pager=el('div','nr-line nr-band-modal-pager',[el('span','nr-min'),prev,next]);scrollNote=el('p','nr-min nr-band-scroll-note',relayT('Прокрутите список для остальных подключений.',"Scroll the list for more connections."));scrollNote.hidden=true;content.replaceChildren(summary,list,scrollNote,pager);
  }
  const text=(n,value)=>{if(n.textContent!==value)n.textContent=value};
  if(!shown.length){const value=partial?relayT('Нет подтверждённых клиентов',"No confirmed clients"):relayT('Нет подключённых клиентов',"No connected clients"),note=list.querySelector(':scope > .nr-note');if(note&&list.children.length===1)text(note,value);else list.replaceChildren(el('p','nr-note',value))}
  else if(!patchAssociationRows(list,shown))list.replaceChildren(...shown.map(({a,c})=>associationRow(c,a,open)));
  text(summary,partial?(rows.length?relayT('Подтверждено не менее ',"At least ")+rows.length+relayT(' подключений'," connections confirmed"):relayT('Неполные данные о подключениях',"Incomplete connection data")):relayT('Подключений: ',"Connections: ")+rows.length);
  text(pager.querySelector('.nr-min'),rows.length?(start+1)+'–'+Math.min(start+size,rows.length)+relayT(' из '," of ")+rows.length+relayT(' · стр. '," · page ")+(bandState.page+1)+' / '+pages:'0');
  pager.querySelector('[data-band-action="prev"]').disabled=bandState.page===0;pager.querySelector('[data-band-action="next"]').disabled=bandState.page>=pages-1;pager.hidden=pages<=1;list.classList.toggle('paged',pages>1);
  // Assigning even the current offset cancels WebKit's in-flight wheel animation.
  // Only a recreated list (e.g. Back from client details) needs its offset restored.
  if(restoreScroll>0)list.scrollTop=restoreScroll;
  scrollNote.hidden=list.scrollHeight<=list.clientHeight+1;
  if(focused){const target=Array.from(list.querySelectorAll('button[data-detail]')).find(b=>b.dataset.detail===focused)||list.querySelector('button[data-detail]')||close;if(document.activeElement!==target)target.focus({preventScroll:true})}
  if(action){const target=content.querySelector('button[data-band-action="'+action+'"]:not([disabled])')||(!pager.hidden&&pager.querySelector('button:not([disabled])'))||close;if(document.activeElement!==target)target.focus({preventScroll:true})}

 }
 function showDialog(){if(!dialog.open){returnScroll=modalScrollPosition();dialog.showModal()}}
 function showBand(restore){
  token++;selected=null;dgraph=null;saved=null;focusKey=null;section='band';back.hidden=true;
  dialog.classList.remove('nr-link-dialog');dialog.classList.add('nr-section-dialog','nr-band-dialog');content.classList.remove('nr-modal-link');content.classList.add('nr-section-content');
  types.hidden=true;title.textContent=relayT('Клиенты · ',"Clients · ")+bandLabels[bandState.key];subtitle.textContent=relayT('Подключения к этому ретранслятору',"Connections to this relay");form.hidden=true;chartBox.hidden=true;chartBox.replaceChildren();
  if(!dialog.open){showDialog();dialog.scrollTop=0}renderBand(restore?bandState.detail:null);
  if(!restore||!content.contains(document.activeElement))close.focus({preventScroll:true});
 }
 function openBand(key,button){if(dialog.open)return;opener=button;bandState={key,page:0,scroll:0,detail:null};showBand(false)}
 back.onclick=()=>{if(bandState&&dialog.open)showBand(true)};
 function open(key,button){const fromBand=dialog.open&&section==='band'&&bandState&&key.startsWith('client|');if(dialog.open&&!fromBand)return;
  if(fromBand){bandState.detail=key;bandState.scroll=content.querySelector('.nr-band-modal-list')?.scrollTop||0}else{bandState=null;opener=button}
  token++;historyAt=-Infinity;saved=null;section=null;focusKey=key;selected=key;
  dialog.classList.remove('nr-section-dialog','nr-band-dialog');content.classList.remove('nr-section-content');back.hidden=!fromBand;chartBox.hidden=false;dgraph=chart('dialog',true,key.startsWith('link|'));chartBox.replaceChildren(dgraph.body);const parts=key.split('|');form.hidden=parts[0]!=='client'||privacyMode!=='none';input.value=form.hidden?'':nameData.manual[parts[2]]||legacyNames[parts[2]]||'';renameStatus.textContent=nameWriteAllowed?relayT('Пустое имя удаляет своё название.',"An empty name removes the custom name."):relayT('Нет прав для сохранения имени.',"No permission to save the name.");renameAccess();if(!dialog.open)showDialog();dialog.scrollTop=0;update(latest,latestWall??Date.now(),true,latestWall!=null,latestRates);poll();close.focus({preventScroll:true})}
 // Move the existing live panel, never clone it. The page's one snapshot loop owns
 // its values; a form keeps its focus, unsaved edits and single RPC binding.
 function openSection(key,button,label,desc,panel){
  if(dialog.open)return;token++;selected=null;dgraph=null;saved=null;focusKey=null;section=key;opener=button;bandState=null;back.hidden=true;dialog.classList.remove('nr-band-dialog');
  dialog.classList.remove('nr-link-dialog');dialog.classList.add('nr-section-dialog');content.classList.remove('nr-modal-link');content.classList.add('nr-section-content');
  types.hidden=true;title.textContent=label;subtitle.textContent=desc;form.hidden=true;chartBox.hidden=true;chartBox.replaceChildren();
  freshness.hidden=!!latest;content.replaceChildren(freshness,panel);showDialog();dialog.scrollTop=0;close.focus({preventScroll:true});
 }
 function returnTarget(){return opener?.isConnected?opener:bandState?Array.from(root.querySelectorAll('button[data-map-band]')).find(x=>x.dataset.mapBand===bandState.key):Array.from(root.querySelectorAll('button[data-detail]')).find(x=>x.dataset.detail===focusKey)}
 function closeDetails(){const target=returnTarget()||root.querySelector('.nr-refresh');dialog.close();if(root.isConnected){target?.focus({preventScroll:true});restoreModalScroll(root,returnScroll)}}
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeDetails();return}if(e.key!=='Tab')return;const candidates=Array.from(dialog.querySelectorAll('a[href],summary,input:not([disabled]),button:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter(n=>n.getClientRects().length);if(!candidates.length)return;const i=candidates.indexOf(document.activeElement);e.preventDefault();candidates[(i<0?0:(i+(e.shiftKey?-1:1)+candidates.length)%candidates.length)].focus()},true);
 close.onclick=closeDetails;dialog.addEventListener('click',e=>{if(e.target===dialog){const r=frame.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDetails()}});
 dialog.addEventListener('close',()=>{if(dialog.open)return;token++;selected=null;section=null;dgraph=null;saved=null;chartBox.replaceChildren();content.replaceChildren();const b=returnTarget();const active=document.activeElement;if(root.isConnected&&(!active||active===document.body||dialog.contains(active)||!root.contains(active)))(b||root.querySelector('.nr-refresh'))?.focus({preventScroll:true});restoreModalScroll(root,returnScroll);returnScroll=null;focusKey=null;opener=null;bandState=null;back.hidden=true});
 return {open,openBand,openSection,update,poll,renameAccess,visibility(){token++;historyAt=-Infinity},history(h){uplinkHistory=h;if(selected&&selected.startsWith('link|')){setLinkHistory();update(latest,latestWall,false,false)}},dispose(){token++;returnScroll=null;if(dialog.open)dialog.close();selected=null;section=null;opener=null;dgraph=null}};
}
const updateEvery=6*60*60*1000, updatePoll=5000, updateAutoKey='nightfall-relay:update-auto:v1', updateLastKey='nightfall-relay:update-last-attempt:v1';
const updaterVersion='0.1.3';
const uiRevision='0.1.3';
const updateStates=['unconfigured','unavailable','idle','checking','current','available','installing','success','error'];
const safeVersion=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9.+_-]{0,63}$/.test(v);
// The backend owns its clock and re-verifies the signature/expiry on install.
 // Reject incomplete/contradictory status before presenting confirmation;
 // never compare its absolute expiry with the browser's potentially skewed clock.
function signedOffer(s){return s&&s.state==='available'&&safeVersion(s.version)&&typeof s.sha256==='string'&&/^[a-fA-F0-9]{64}$/.test(s.sha256)&&Number.isSafeInteger(s.checked)&&s.checked>=1577836800&&Number.isSafeInteger(s.expires)&&s.expires>s.checked&&s.expires<=2147483647?{version:s.version,sha256:s.sha256}:null}
function validUpdate(s){return s&&typeof s==='object'&&updateStates.includes(s.state)&&safeVersion(s.current)&&typeof s.configured==='boolean'}
function updateError(code){
 const labels={not_tar:relayT('Обновление предназначено только для TAR-установок Relay.',"Updates are for TAR Relay installations only."),worker_start:relayT('Не удалось запустить задание обновления.',"Could not start the update job."),unsafe_state:relayT('Временное состояние требует ручной проверки.',"Temporary state requires manual inspection."),invalid_state:relayT('Не удалось прочитать состояние.',"Could not read the state."),offer_expired:relayT('Срок предложения истёк; проверьте снова.',"The offer has expired; check again."),manifest_expired:relayT('Срок подписи опубликованного манифеста истёк. Дождитесь его обновления владельцем.',"The published manifest signature has expired. Wait for the owner to refresh it."),interrupted:relayT('Задание прервано. Проверьте установленную версию через SSH.',"The job was interrupted. Verify the installed version over SSH."),rollback_failed:relayT('Откат не завершён. Остановитесь и проверьте журнал через SSH.',"Rollback did not complete. Stop and inspect the log over SSH."),archive_invalid:relayT('Неверный формат архива.',"Invalid archive format."),version_mismatch:relayT('Версия после установки не подтверждена.',"The version after installation is not confirmed."),key_missing:relayT('Нет ключа владельца релизов.',"No release-owner public key."),key_invalid:relayT('Ключ владельца некорректен.',"The release-owner key is invalid."),tools_missing:relayT('На устройстве отсутствуют необходимые инструменты.',"Required tools are missing on the device."),signature:relayT('Подпись релиза не подтверждена.',"The release signature is not confirmed."),signature_failed:relayT('Подпись релиза не подтверждена.',"The release signature is not confirmed."),manifest_invalid:relayT('Манифест релиза некорректен.',"Invalid release manifest."),hash_mismatch:relayT('Контрольная сумма архива не совпала.',"Archive checksum mismatch."),network:relayT('Не удалось получить данные релиза.',"Could not retrieve release data."),download:relayT('Не удалось загрузить релиз.',"Could not download the release."),rate_limit:relayT('Недавняя проверка уже выполнена; повторите позже.',"A recent check was already performed; try again later."),permission:relayT('Нет прав на обновление.',"No permission to update."),denied:relayT('Нет прав на обновление.',"No permission to update."),busy:relayT('Другая операция ещё выполняется.',"Another operation is still running."),space:relayT('Недостаточно места для безопасного обновления.',"Not enough space for a safe update."),install_failed:relayT('Установка не завершена.',"Installation did not complete."),offer_changed:relayT('Подписанное предложение изменилось; проверьте снова.',"The signed offer changed; check again.")};
 return typeof code==='string'&&Object.hasOwn(labels,code)?labels[code]:(typeof code==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(code)?relayT('Операция завершилась ошибкой: ',"Operation failed: ")+code+'.':relayT('Операция не подтверждена. Проверьте состояние и используйте штатный SSH-способ при необходимости.',"Operation not confirmed. Check the state and use the standard SSH method if necessary."));
}
function updater(root){
 const [card,content]=block(relayT('Обновления Relay',"Relay updates"),null,'nr-update',relayT('Подписанные релизы владельца',"Releases signed by the owner"),'refresh');
 const checklist=el('ul','nr-update-checklist'),current=el('strong','nr-update-version','—'),readiness=el('dl','nr-update-readiness nr-stats'),status=chip(relayT('Ожидание',"Waiting"),''),checked=el('span','nr-min',relayT('Последняя проверка: —',"Last check: —")),offer=el('div','nr-update-offer'),message=el('p','nr-note nr-update-message',relayT('Запрашиваем состояние обновлений…',"Retrieving update status…"));
 message.setAttribute('role','status');
 const check=el('button','nr-control',[icon('refresh'),relayT('Проверить обновления',"Check for updates")]),install=el('button','nr-control nr-update-install',relayT('Установить',"Install")),refresh=el('button','nr-control nr-update-status',[icon('info'),relayT('Обновить статус',"Refresh status")]),reload=el('button','nr-control nr-update-reload',[icon('refresh'),relayT('Перезагрузить интерфейс',"Reload interface")]);
 for(const b of [check,install,refresh,reload])b.type='button';
 const auto=el('input','');auto.type='checkbox';auto.setAttribute('aria-label',relayT('Автопроверка обновлений',"Automatic update checks"));
 try{auto.checked=localStorage.getItem(updateAutoKey)==='1'}catch(_){}
 const toggle=el('label','nr-update-auto',[auto,el('span','',[el('strong','',relayT('Автопроверка',"Automatic checks")),el('small','nr-min',relayT('Только открытая страница · не чаще 6 ч',"Only while the page is open · at most every 6 h"))])]);
 content.append(el('div','nr-update-current',[el('div','',[el('span','nr-k',relayT('Установлена версия',"Installed version")),current]),status]),el('p','nr-min',relayT('Обновление Nightfall Relay, не прошивки OpenWrt.',"Updates Nightfall Relay, not OpenWrt firmware.")),offer,checklist,el('details','nr-update-technical',[el('summary','',relayT('Технические сведения',"Technical details")),readiness,checked]),message,toggle,el('div','nr-update-actions',[check,install,refresh,reload]),el('p','nr-note',relayT('Установка только после вашего подтверждения. Резервный способ: локальный TAR + SHA-256 владельца через штатный SSH-установщик.',"Installation requires your confirmation. Fallback: use the standard SSH installer with the owner's local TAR + SHA-256.")));
 const dialog=el('dialog','nr-dialog nr-update-dialog'), frame=el('div','nr-dialog-frame'),dt=el('h2','',relayT('Подтверждение обновления',"Confirm update"));dt.id='nr-update-dialog-title';
 const close=el('button','nr-control nr-close','×');close.type='button';close.setAttribute('aria-label',relayT('Закрыть подтверждение обновления',"Close update confirmation"));
 const confirmation=el('div','nr-update-confirm'),cancel=el('button','nr-control',relayT('Отмена',"Cancel")),confirm=el('button','nr-control nr-update-install',relayT('Установить подтверждённую версию',"Install verified version"));
 cancel.type=confirm.type='button';dialog.setAttribute('aria-labelledby',dt.id);
 frame.append(el('div','nr-dialog-head',[dt,close]),confirmation,el('p','nr-note',relayT('Во время обновления интерфейс может временно перестать отвечать. Успех будет показан только после проверки установленной версии.',"The interface may stop responding temporarily during the update. Success appears only after the installed version is verified.")),el('div','nr-update-actions',[cancel,confirm]));dialog.append(frame);root.append(dialog);
 const nightPreview=el('div','nr-maintenance-night'),resourcePreview=el('div','nr-maintenance-resources');
 const ledButton=el('button','nr-control',relayT('Изменить ночной режим',"Change night mode"));ledButton.type='button';
 const panel=fold('updates','nr-card nr-secondary nr-updates-fold',[heading(relayT('Обслуживание',"Maintenance"),relayT('Обновления Relay, индикация и ресурсы',"Relay updates, LEDs and resources"),'refresh')],[card,el('section','nr-maintenance-card',[nightPreview,ledButton,el('p','nr-min',relayT('Выберите, какие лампы гасить ночью. Связь продолжит работать.',"Choose which LEDs turn off at night. Connectivity stays on."))]),el('section','nr-maintenance-card',[resourcePreview,el('p','nr-min',relayT('История очищается после перезагрузки. Системная копия с ключами остаётся приватной.',"History clears after reboot. The system backup containing keys stays private."))])]);
 function checks(s,available){
  const proved=!transportFailed&&!timedOut&&!!s&&!pending&&s.state==='success'&&safeVersion(s.version)&&s.current===s.version&&(!expectedVersion||s.current===expectedVersion)&&verdict!=='mismatch';
  const offerVerified=!transportFailed&&!timedOut&&!!available&&s?.configured===true&&Number.isSafeInteger(s.expires)&&s.expires>0;
  const toolsReady=!transportFailed&&!timedOut&&s?.canUpdate===true&&permissions?.check===true&&permissions?.install===true;
  return [[offerVerified||proved,relayT('Подпись и срок действия подтверждены при последней проверке',"Signature and expiry confirmed on last check"),relayT('Подпись и срок действия не подтверждены',"Signature and expiry not confirmed")],[toolsReady,relayT('Утилиты и права администратора подтверждены',"Tools and administrator rights confirmed"),relayT('Утилиты и права не подтверждены',"Tools and rights not confirmed")],[proved,relayT('Свободное место, SHA-256 и формат архива проверены',"Free space, SHA-256 and archive format verified"),relayT('Место, SHA-256 и формат архива · проверка при установке',"Space, SHA-256 and archive format · checked during installation")],[proved,relayT('Установка завершена, версия подтверждена',"Installation complete; version confirmed"),relayT('Установка только после подтверждения',"Installation requires confirmation")]];
 }
 function checkRows(s,available){return checks(s,available).map(([done,yes,no])=>el('li',done?'verified':'waiting',[el('span','nr-check-mark',done?'✓':'○'),el('span','',done?yes:no)]))}
 function renderMaintenance(b,led){const n=nightSummary(led,b),h=historyUsage(b);nightPreview.replaceChildren(el('div','nr-line',[el('strong','',relayT('Ночной режим',"Night mode")),chip(n.known?n.enabled?relayT('Расписание настроено',"Schedule configured"):relayT('Выключен',"Off"):relayT('Нет данных',"No data"),n.enabled?'ok':'')]),el('strong','nr-maintenance-value',n.period),el('p','nr-min',relayT('По времени роутера · сейчас ',"Router time · now ")+n.time));
  resourcePreview.replaceChildren(el('div','nr-line',[el('strong','',relayT('История и память',"History and memory")),chip('RAM only','ok')]),el('strong','nr-maintenance-value',h.text),el('p','nr-min',relayT('Текущий файл истории · максимум 121 срез · 1 час',"Current history file · up to 121 samples · 1 h")),el('dl','nr-stats nr-maintenance-stats',[cell(relayT('Свободно overlay',"Overlay free"),unit(ok(b?.overlayAvailableKiB)?b.overlayAvailableKiB/1024:null,relayT('МиБ',"MiB"))),cell(relayT('Доступно RAM',"RAM available"),unit(ok(b?.availableKiB)?b.availableKiB/1024:null,relayT('МиБ',"MiB"))),cell(relayT('Сбор без открытого LuCI',"Collection without LuCI open"),relayT('30 с',"30 s"))]));
 }
 let confirmScroll=null,value=null,resources=null,ledSetting=null,lastResourceSignature='',verdict='',expectedVersion=null,seeking=false,resumeNeeded=false,disposed=false,inFlight=false,pending=null,timer=null,chosen=null,notice='',transportFailed=false,timedOut=false,permissions=null;
 function runnable(){return !disposed&&root.isConnected&&!document.hidden}
 function allowed(kind='check',automatic=false){return !!(!transportFailed&&!timedOut&&value&&value.configured===true&&value.canUpdate===true&&permissions?.[kind]===true&&(!automatic||permissions.install===true)&&!['unconfigured','unavailable','checking','installing'].includes(value.state))}
 function storedAttempt(){try{const n=Number(localStorage.getItem(updateLastKey));if(Number.isFinite(n)&&n>0)return n}catch(_){}return 0}
 let localAttempt=0;function lastAttempt(){return Math.max(localAttempt,storedAttempt())}
 function attempted(){localAttempt=Date.now();try{localStorage.setItem(updateLastKey,String(localAttempt))}catch(_){}}
 function render(){
  const s=value, available=signedOffer(s), working=!!pending||inFlight||!!(s&&['checking','installing'].includes(s.state));
  const names={unconfigured:relayT('Не настроено',"Not configured"),unavailable:relayT('Недоступно',"Unavailable"),idle:relayT('Готово к проверке',"Ready to check"),checking:relayT('Проверяем…',"Checking…"),current:relayT('Актуальная версия',"Up to date"),available:relayT('Есть обновление',"Update available"),installing:relayT('Установка…',"Installing…"),success:relayT('Установлено',"Installed"),error:relayT('Ошибка',"Error")};
  const confirmed=s?.state==='success'&&safeVersion(s.version)&&s.current===s.version&&(!expectedVersion||s.current===expectedVersion)&&verdict!=='mismatch';
  const style=s&&(['current','available'].includes(s.state)||confirmed)?'ok':s&&['unavailable','unconfigured','error','success'].includes(s.state)?'warn':'';
  current.textContent=s?s.current:'—';
  const date=v=>Number.isSafeInteger(v)&&v>0&&v<253402300800?new Date(v*1000).toLocaleString(relayLocale):'—';
  const key=s&&typeof s.keySha256==='string'&&/^[a-f0-9]{64}$/.test(s.keySha256)?s.keySha256:'—';
  const tools=s?.canUpdate===true?relayT('Готовы',"Ready"):s?.missingTool?relayT('Нет: ',"Missing: ")+String(s.missingTool).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40):s?.error==='tools_missing'?relayT('Проверьте утилиты',"Check required tools"):relayT('Не подтверждено',"Not confirmed");
  readiness.replaceChildren(cell(relayT('Загружен интерфейс',"Interface loaded"),updaterVersion),cell(relayT('Утилиты',"Tools"),tools),cell(relayT('SHA-256 публичного ключа',"Public key SHA-256"),key),cell(relayT('Действительно до',"Valid until"),date(s?.expires)),cell(relayT('Свободно overlay',"Overlay free"),unit(ok(resources?.overlayAvailableKiB)?resources.overlayAvailableKiB/1024:null,relayT('МиБ',"MiB"))),cell(relayT('Доступно RAM',"RAM available"),unit(ok(resources?.availableKiB)?resources.availableKiB/1024:null,relayT('МиБ',"MiB"))));
  reload.hidden=!(s&&s.current!==updaterVersion&&!['checking','installing'].includes(s.state));reload.disabled=working||transportFailed;
  checklist.replaceChildren(...checkRows(s,available));
  status.textContent=timedOut?relayT('Не подтверждено',"Not confirmed"):pending?(pending.kind==='install'?relayT('Проверяем установку…',"Verifying installation…"):relayT('Проверяем…',"Checking…")):transportFailed?relayT('Связь недоступна',"Connection unavailable"):s?s.state==='success'&&!confirmed?relayT('Не подтверждено',"Not confirmed"):names[s.state]:relayT('Ожидание',"Waiting");status.className='nr-chip '+(transportFailed||timedOut?'warn':pending||inFlight?'':style);
  checked.textContent=relayT('Последняя проверка: ',"Last check: ")+(s&&Number.isSafeInteger(s.checked)&&s.checked>0&&s.checked<253402300800?new Date(s.checked*1000).toLocaleString(relayLocale):'—');
  const note=available&&s&&typeof s.notes==='string'?s.notes.slice(0,2000):'';
  offer.replaceChildren(...(available?[el('div','nr-update-signed',[glyph('info','blue'),el('div','',[el('span','nr-k',relayT('Подписанный релиз',"Signed release")),el('strong','',available.version)])]),el('div','nr-update-hash',[el('span','nr-min','SHA-256'),el('code','',available.sha256)]),...(note?[el('p','nr-update-notes',note)]:[])]:[]));
  offer.hidden=!available;
  if(available||(s&&['installing','error'].includes(s.state)))panel.open=true;
  let why='';
  if(s&&s.state==='unconfigured')why=relayT('Для защищённых обновлений нужен ключ владельца релизов. До настройки доступна ручная установка через SSH.',"Secure updates require the release-owner public key. Manual SSH installation is available until it is configured.");
  else if(s&&s.state==='unavailable')why=relayT('Обновление недоступно: ',"Update unavailable: ")+(s.error?updateError(s.error):relayT('проверьте необходимые инструменты и настройки.',"Check the required tools and settings."));
  else if(s&&(s.canUpdate!==true||!permissions?.check||!permissions?.install))why=relayT('Для проверки и установки необходимы подтверждённые права администратора и средства защищённого обновления.',"Checking and installing require confirmed administrator rights and secure update tools.");
  else if(s&&s.state==='error')why=updateError(s.error);
  else if(s&&s.state==='available'&&!available)why=relayT('Подтверждённая версия, контрольная сумма или срок действия не получены. Установка заблокирована.',"Confirmed version, checksum or expiry missing. Installation is blocked.");
  else if(s&&s.state==='success')why=confirmed?relayT('Версия подтверждена: ',"Version confirmed: ")+s.current:relayT('Результат не подтверждён: проверьте установленную версию через SSH.',"Result not confirmed: verify the installed version over SSH.");
  else if(s&&s.state==='current')why=relayT('Подписанное обновление не требуется.',"No signed update required.");
  else if(!s)why=relayT('Сервис обновлений не ответил. Используйте ручной способ при необходимости.',"The update service did not respond. Use the manual method if necessary.");
  message.textContent=notice||why;
  check.disabled=working||!allowed('check');install.hidden=!available;install.disabled=working||!allowed('install')||!available;refresh.disabled=inFlight;
  install.textContent=available?relayT('Установить ',"Install ")+available.version:relayT('Установить',"Install");
  auto.disabled=working||(!auto.checked&&!allowed('check',true));
 }
 function clearTimer(){clearTimeout(timer);timer=null}
 function schedule(){
  clearTimer();if(!runnable()||inFlight)return;
  if(pending){timer=setTimeout(()=>poll(),updatePoll);return}
  if(!seeking&&auto.checked&&allowed('check',true)&&!(value&&value.state==='available')){
   // No repeated auto-check for an offer already visible. Browser and backend both limit checks.
   const delay=Math.max(0,lastAttempt()+updateEvery-Date.now());timer=setTimeout(()=>{if(runnable())poll(true)},Math.min(delay,updateEvery));
  }
 }
 function finish(msg){pending=null;notice=msg||'';render()}
 function reconcile(s,direct){
  value=s;transportFailed=false;
  if(!pending){
   if(s.state==='error'||s.state==='unavailable')notice=s.error?updateError(s.error):relayT('Сервис недоступен. Результат не подтверждён.',"Service unavailable. Result not confirmed.");
   if(s.state==='success'&&expectedVersion&&s.current===expectedVersion&&s.version===expectedVersion){verdict='';notice=relayT('Обновление подтверждено: установлена версия ',"Update confirmed: installed version ")+s.current+'.';}
   if(!timedOut&&['checking','installing'].includes(s.state))pending={kind:s.state==='installing'?'external-install':'external-check',start:performance.now(),limit:180000};
   return;
  }
  const op=pending;if(['checking','installing'].includes(s.state))op.observed=true;
  if(s.state==='error'){finish(updateError(s.error));return}
  if(op.kind==='install'){
   if(s.state==='success'&&s.current===op.version&&s.version===op.version){verdict='';finish(relayT('Обновление подтверждено: установлена версия ',"Update confirmed: installed version ")+s.current+'.');return}
   if(s.state==='success'){verdict='mismatch';finish(relayT('Завершение установки не подтверждено: ожидается ',"Installation completion not confirmed: expected ")+op.version+relayT(', текущая версия ',", current version ")+s.current+'.');return}
   if(s.state==='unconfigured'||s.state==='unavailable'){finish(relayT('Установка не подтверждена. ',"Installation not confirmed. ")+(s.error?updateError(s.error):relayT('Проверьте состояние через SSH.',"Check the state over SSH.")));return}
   if(s.canUpdate!==true&&!['checking','installing'].includes(s.state)){finish(relayT('Установка не подтверждена: нет прав администратора.',"Installation not confirmed: no administrator rights."));return}
  }else if(op.kind==='check'){
   if(['available','current'].includes(s.state)){finish(op.uncertain&&!op.observed&&s.checked===op.previousChecked?relayT('Команда проверки не подтверждена; показан предыдущий результат.',"Update check command not confirmed; showing the previous result."):'');return}
   if(['unconfigured','unavailable'].includes(s.state)||s.canUpdate!==true){finish(relayT('Проверка не выполнена. ',"Check not completed. ")+(s.error?updateError(s.error):relayT('Проверьте права и настройки.',"Check permissions and settings.")));return}
   if(direct&&s.state==='idle'){finish(relayT('Проверка не подтверждена. Обновите статус или повторите позже.',"Check not confirmed. Refresh the status or try again later."));return}
  }else if(!['checking','installing'].includes(s.state)){
   finish(s.state==='success'&&safeVersion(s.version)&&s.current===s.version?relayT('Текущая версия подтверждена: ',"Current version confirmed: ")+s.current+'.':s.state==='success'?relayT('Результат установки не подтверждён.',"Installation result not confirmed."):'');return;
  }
 }
 function expired(){if(!pending||performance.now()-pending.start<pending.limit)return false;timedOut=true;finish(relayT('Истекло время ожидания. Результат не подтверждён. Обновите статус или проверьте версию через SSH.',"Timed out. Result not confirmed. Refresh status or verify the version over SSH."));return true}
 async function poll(wantAuto=false,manual=false){
  if(!runnable()||inFlight)return;
  clearTimer();inFlight=true;if(manual){timedOut=false;if(verdict!=='mismatch')notice=''}render();
  try{const auth=wantAuto||!permissions||transportFailed||manual;
   const tasks=[Promise.resolve().then(()=>updateStatus()),...(auth?['check','install'].map(method=>Promise.resolve().then(()=>updateAccess('ubus','nightfall.relay.update',method)).catch(()=>false)):[])];
   const [s,checkAllowed,installAllowed]=await Promise.all(tasks);if(disposed)return;
   if(auth)permissions={check:checkAllowed===true,install:installAllowed===true};if(!validUpdate(s))throw Error('format');reconcile(s,false)}
  catch(_){if(disposed)return;transportFailed=true;if(pending)notice=relayT('Связь с сервисом временно недоступна; ожидаем подтверждение.',"Connection to the service is temporarily unavailable; waiting for confirmation.");else{value=null;notice=relayT('Сервис обновлений недоступен. Проверьте права или воспользуйтесь ручным способом.',"Update service unavailable. Check permissions or use the manual method.")}}
  finally{inFlight=false;if(!disposed){expired();render();if(resumeNeeded&&runnable()){resumeNeeded=false;poll(!seeking);return}if(wantAuto&&!seeking&&auto.checked&&allowed('check',true)&&!pending&&value.state!=='available'&&Date.now()-lastAttempt()>=updateEvery&&runnable())operation('check',null,true);else schedule()}}
 }
 async function operation(kind,selected,automatic=false){
  if(!runnable()||inFlight||pending||!allowed(kind))return;
  if(kind==='install'){
   const now=signedOffer(value);if(!selected||!now||now.version!==selected.version||now.sha256!==selected.sha256){notice=relayT('Подписанное предложение изменилось. Проверьте его снова.',"The signed offer changed. Check it again.");render();return}
  } else attempted();
  clearTimer();timedOut=false;verdict='';expectedVersion=kind==='install'?selected.version:null;pending={kind,version:selected&&selected.version,previousChecked:value.checked,start:performance.now(),limit:kind==='install'?180000:90000};notice='';inFlight=true;render();
  try{const s=kind==='install'?await updateInstall(selected.version,selected.sha256):await updateCheck(automatic);if(disposed)return;
   if(validUpdate(s))reconcile(s,true);else if(!s||s.accepted!==true)throw Error('format');
  }catch(_){if(disposed)return;if(pending)pending.uncertain=true;transportFailed=true;notice=relayT('Команда не подтверждена; проверяем состояние сервиса. Не повторяйте установку до результата.',"Command not confirmed; checking service status. Do not retry installation until the result is known.")}
  finally{inFlight=false;if(!disposed){expired();render();if(resumeNeeded&&runnable()){resumeNeeded=false;poll(!seeking)}else schedule()}}
 }
 function showConfirmation(){
  if(!runnable()||pending||inFlight||!allowed('install'))return;const item=signedOffer(value);if(!item)return;
  chosen=item;confirmation.replaceChildren(el('dl','nr-stats nr-modal-stats',[cell(relayT('Текущая версия',"Current version"),value.current),cell(relayT('Версия обновления',"Update version"),item.version)]),el('div','nr-update-hash',[el('span','nr-min',relayT('SHA-256 из подписанного предложения',"SHA-256 from the signed offer")),el('code','',item.sha256)]),el('ul','nr-update-checklist',checkRows(value,item)),el('p','nr-min',relayT('Локальные имена, настройки и доверенный CA не входят в пакет обновления. Проверка архива и места выполняется до установки. При ошибке предусмотрен штатный откат; результат отката требует подтверждения.',"Local names, settings and the trusted CA are not included in the update. Archive and space are verified before installation. If an error occurs, a standard rollback is provided; its result must be confirmed.")));
  confirm.textContent=relayT('Установить ',"Install ")+item.version;confirmScroll=modalScrollPosition();dialog.showModal();cancel.focus({preventScroll:true});
 }
 function closeConfirmation(){dialog.close();if(!disposed&&root.isConnected){(install.disabled?refresh:install).focus({preventScroll:true});restoreModalScroll(root,confirmScroll)}}
 close.onclick=cancel.onclick=closeConfirmation;confirm.onclick=()=>{const item=chosen;closeConfirmation();operation('install',item)};
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeConfirmation();return}if(e.key!=='Tab')return;const items=[close,cancel,confirm],i=items.indexOf(document.activeElement);e.preventDefault();items[(i<0?0:(i+(e.shiftKey?-1:1)+items.length)%items.length)].focus()},true);
 dialog.addEventListener('close',()=>{if(dialog.open)return;chosen=null;if(!disposed&&(document.activeElement===document.body||dialog.contains(document.activeElement)))(install.disabled?refresh:install).focus({preventScroll:true});if(!disposed)restoreModalScroll(root,confirmScroll);confirmScroll=null});
 check.onclick=()=>operation('check');refresh.onclick=()=>poll(false,true);install.onclick=showConfirmation;reload.onclick=()=>{if(!reload.hidden&&!reload.disabled)location.reload()};
 auto.onchange=()=>{try{localStorage.setItem(updateAutoKey,auto.checked?'1':'0')}catch(_){}schedule()};
 panel.addEventListener('toggle',()=>{if(panel.open&&!disposed){renderMaintenance(resources,ledSetting);render()}});
 renderMaintenance(null,null);render();return {body:card,panel,ledButton,rebootAllowed(){return !!value&&!pending&&!inFlight&&!transportFailed&&!['checking','installing'].includes(value.state)},resources(s,led){const signature=JSON.stringify([s?.overlayAvailableKiB,s?.availableKiB,s?.historyBytes,s?.historyLimitBytes,s?.routerTime,led]);if(signature===lastResourceSignature)return;lastResourceSignature=signature;resources=s;ledSetting=led;if(panel.open){renderMaintenance(s,led);render()}},search(v){seeking=v;clearTimer();schedule()},start(){if(runnable())poll(true)},visibility(){clearTimer();if(runnable()){if(inFlight)resumeNeeded=true;else poll(!seeking)}},dispose(){disposed=true;confirmScroll=null;clearTimer();if(dialog.open)dialog.close()}};
}
// Decorate the existing Bootstrap brand only; native links and menu handlers stay intact.
function shellBrand(){
 const header=document.querySelector('body > header'),brand=header&&header.querySelector(':scope > a.brand');
 if(!brand||!header.querySelector(':scope > #topmenu'))return {restore(){},privacy(){}};
 const oldLabel=brand.getAttribute('aria-label'),hostname=brand.textContent.trim(),nodes=Array.from(brand.childNodes);
 const host=el('span','nr-native-host');host.append(...nodes);
 const logo=el('span','nr-nav-mark',[icon('router'),el('span','',['Nightfall ',el('em','','Relay')])]);
 logo.setAttribute('aria-hidden','true');brand.classList.add('nr-nav-brand');brand.append(logo,host);
 function privacy(){host.hidden=privacyMode==='screenshot';brand.setAttribute('aria-label','Nightfall Relay'+(hostname&&privacyMode!=='screenshot'?' · '+mask(hostname):''))}
 privacy();
 const shared=header.querySelector(':scope > .nr-shell-burger'),burger=shared||el('button','nr-burger',icon('menu'));
 const oldBurger=shared&&Array.from(shared.childNodes),oldBurgerLabel=shared?.getAttribute('aria-label');
 if(shared)burger.replaceChildren(icon('menu'));
 burger.type='button';burger.setAttribute('aria-label',relayT('Меню',"Menu"));burger.setAttribute('aria-expanded','false');
 if(!shared){burger.onclick=()=>burger.setAttribute('aria-expanded',String(header.classList.toggle('nr-menu-open')));header.append(burger)}
 return {privacy,restore(){if(shared){burger.replaceChildren(...oldBurger);if(oldBurgerLabel===null)burger.removeAttribute('aria-label');else burger.setAttribute('aria-label',oldBurgerLabel);burger.setAttribute('aria-expanded','false')}else burger.remove();header.classList.remove('nr-menu-open');logo.remove();brand.append(...nodes);host.remove();brand.classList.remove('nr-nav-brand');if(oldLabel===null)brand.removeAttribute('aria-label');else brand.setAttribute('aria-label',oldLabel)}};
}
function placeGroup(l){return l&&goodMac(String(l.bssid||'').toLowerCase())&&Number.isSafeInteger(l.mhz)&&l.mhz>=2400&&l.mhz<=7125&&Number.isSafeInteger(l.width)&&l.width>0?l.bssid.toLowerCase()+'|'+l.mhz+'|'+l.width:null;}
function seeker(change){
 let on=false,last=[],best=null,places=load('places',[]),group=null,peer=null,previous=-Infinity,expiry=null,seq=0;if(!Array.isArray(places))places=[];
 const toggle=el('button','nr-control',[icon('signal'),relayT('Поиск места',"Find best location")]);toggle.type='button';
 const done=el('button','nr-control',relayT('Завершить поиск',"Finish survey"));done.type='button';
 const big=el('strong','nr-seek-value','—'),info=el('p','nr-min','');
 const name=el('input','nr-control');name.maxLength=30;name.placeholder=relayT('Где стоит (коридор, шкаф…)',"Location (hallway, cabinet…)");name.setAttribute('aria-label',relayT('Название места',"Location name"));
 const save=el('button','nr-control',relayT('Запомнить место',"Save location")),reset=el('button','nr-control',relayT('Сбросить',"Reset")),list=el('ul','nr-seek-list');save.type=reset.type='button';
 const panel=el('div','nr-seek',[big,info,el('div','nr-line nr-seek-form',[name,save,done,reset]),list,el('p','nr-note',relayT('10 свежих замеров, не менее 9 секунд. Сравниваются только места на одном узле, канале и ширине. Записи хранятся в этом браузере.',"10 recent samples, at least 9 seconds. Only locations on the same peer, channel and width are compared. Records stay in this browser."))]);panel.hidden=true;
 const round=n=>ok(n)?Math.round(n):null;
 function stats(){const a=last.map(x=>x.value);return a.length?{signal:round(a.reduce((s,v)=>s+v,0)/a.length),min:Math.min(...a),max:Math.max(...a),spread:Math.max(...a)-Math.min(...a)}:null}
 function ready(){const elapsed=last.length?last[last.length-1].time-last[0].time:0;return on&&last.length===10&&elapsed>=9000&&elapsed<=15000&&performance.now()-previous<=3000}
 function draw(now){const a=stats();big.textContent=unit(now,relayT('дБм',"dBm"));big.className='nr-seek-value nr-signal '+signalColor(now);
  info.textContent=last.length+relayT(' из 10 · Среднее '," of 10 · Average ")+unit(a&&a.signal,relayT('дБм',"dBm"))+relayT(' · Мин '," · Min ")+unit(a&&a.min,relayT('дБм',"dBm"))+relayT(' · Макс '," · Max ")+unit(a&&a.max,relayT('дБм',"dBm"))+relayT(' · Разброс '," · Range ")+unit(a&&a.spread,relayT('дБ',"dB"))+relayT(' · Лучшее '," · Best ")+unit(best,relayT('дБм',"dBm"));
  save.disabled=!ready();name.hidden=privacyMode==='screenshot';
  const peers=group?places.filter(p=>p.group===group):[];const bestSaved=peers.length>=2?Math.max(...peers.map(p=>p.signal)):null;
  list.replaceChildren(...places.map((p,i)=>({p,i})).sort((x,y)=>y.p.signal-x.p.signal||x.i-y.i).map(({p,i})=>{
   const rm=el('button','nr-control nr-place-remove','×');rm.type='button';rm.setAttribute('aria-label',relayT('Удалить ',"Remove ")+named('place',p.name,(p.id??i)));rm.onclick=()=>{places.splice(i,1);store('places',places);draw(last.at(-1)?.value??null)};
   const previous=group&&p.group===group?places.slice(0,i).filter(x=>x.group===p.group).at(-1):null,compare=previous?p.signal-previous.signal:null;const winner=group&&p.group===group&&p.signal===bestSaved;
   return el('li',winner?'nr-place-best':'',[el('div','nr-place-name',[el('strong','',named('place',p.name,(p.id??i))),winner?chip(relayT('Лучшее',"Best"),'ok'):!group||p.group!==group?chip(relayT('Вне сравнения',"Not comparable"),''):null,el('small','nr-min',qualityLabel(p.signal)+(ok(p.spread)?relayT(' · разброс '," · range ")+unit(p.spread,relayT('дБ',"dB")):'')+(ok(compare)?relayT(' · к предыдущему '," · vs. previous ")+(compare>0?'+':'')+unit(compare,relayT('дБ',"dB")):''))]),el('strong','',unit(p.signal,relayT('дБм',"dBm"))),rm]);
  }));
 }
 function lost(){clearTimeout(expiry);expiry=null;last=[];best=null;group=null;peer=null;previous=-Infinity;if(on)draw(null)}
 function switchOn(v){on=v;panel.hidden=!on;toggle.setAttribute('aria-pressed',String(on));lost();change()}
 toggle.onclick=()=>switchOn(!on);done.onclick=()=>switchOn(false);
 reset.onclick=()=>{places=[];store('places',places);lost()};
 save.onclick=()=>{if(!ready()){lost();return}const a=stats();places.push({group,name:privacyMode==='screenshot'?relayT('Место ',"Location ")+(places.length+1):name.value.trim()||relayT('Место ',"Location ")+(places.length+1),...a,id:String(Date.now())+'-'+(++seq)});places=places.slice(-8);store('places',places);name.value='';draw(last[last.length-1].value)};
 return {toggle,panel,active:()=>on,repaint(){if(on)draw(last.at(-1)?.value??null)},add(l){if(!on)return;const id=identity(l),now=performance.now();const g=placeGroup(l);if(id!==peer||group!==g||now-previous>3000){lost();peer=id;group=g}
  const v=id&&ok(l.signal)?l.signal:null;if(v===null){lost();return}
  // Manual refreshes cannot satisfy the sampling duration. Keep the ten most
  // recent distinct ~1s observations, and expire even when RPC never returns.
  if(now-previous>=1000){last.push({value:v,time:now});if(last.length>10)last.shift();previous=now;clearTimeout(expiry);expiry=setTimeout(()=>{if(performance.now()-previous>=3000)lost()},3001);if(ready()&&(best===null||stats().signal>best))best=stats().signal}
  draw(v)
 },lost,dispose(){clearTimeout(expiry)}};
}
function warnings(box){
 let weakSince=null,peer=null,previous=-Infinity,expiry=null;
 function reset(){clearTimeout(expiry);expiry=null;weakSince=null;previous=-Infinity;peer=null;box.hidden=true}
 function update(s,l,h){const out=[],now=performance.now(),id=identity(l),v=id?l.signal:null,p=matchedHistory(h,l),b=s.system;
  if(id!==peer||now-previous>12000){weakSince=null;peer=id}
  previous=now;clearTimeout(expiry);expiry=setTimeout(reset,12001);
  if(ok(v)&&v<=-75){weakSince??=now}else weakSince=null;
  if(weakSince!==null&&now-weakSince>=60000)out.push(relayT('Сигнал от основного роутера слабый уже больше минуты.',"The main router signal has been weak for over a minute."));
  const pings=p?h.samples.slice(-2):[];if(pings.length===2&&pings.every(x=>x.ping==='loss'&&samePeer(x,l)&&x.gateway===p.gateway))out.push(relayT('Шлюз LAN не отвечает два замера подряд.',"The LAN gateway did not respond to two consecutive samples."));
  if(ok(b.overlayAvailableKiB)&&b.overlayAvailableKiB<1024)out.push(relayT('На флеше меньше 1 МиБ свободного места.',"Less than 1 MiB of flash is free."));
  box.hidden=!out.length;box.replaceChildren(...out.map(t=>el('p','',t)));
 }
 return {update,reset}
}
function nightControl(change){
 const hours=Array.from({length:24},(_,i)=>[String(i),String(i).padStart(2,'0')+':00']);
 const from=choose(relayT('Гасить светодиоды с',"Turn LEDs off from"),hours),to=choose(relayT('Гасить светодиоды до',"Turn LEDs off until"),hours);
 function button(label){const b=el('button','nr-control',label);b.type='button';return b}
 const save=button(relayT('Сохранить',"Save")),off=button(relayT('Выключить ночной режим',"Disable night mode")),test=button(relayT('Проверить светодиоды',"Test LEDs"));
 const state=el('p','nr-note'),result=el('p','nr-note'),routerClock=el('p','nr-min'),next=el('strong','nr-led-next'),hint=el('p','nr-min');
 const lamps=el('div','nr-lamps'),bar=el('div','nr-led-bar'),pin=el('i');bar.append(pin);
 const labels=[
  ['Wi-Fi 2.4',relayT('Первая отметка сигнала',"First signal indicator"),'white'],
  ['WPS',relayT('Вторая отметка сигнала',"Second signal indicator"),'white'],
  ['Wi-Fi 5',relayT('Слабый сигнал или обрыв',"Weak signal or disconnection"),'red'],
  [relayT('Питание',"Power"),relayT('Состояние устройства',"Device status"),'white'],
  ['LAN',relayT('Проводное подключение',"Wired connection"),'green']
 ];
 const checks=[relayT('Гасить индикаторы сигнала',"Turn off signal LEDs"),relayT('Гасить индикатор питания',"Turn off power LED"),relayT('Мигать красным при обрыве связи ночью',"Flash red on disconnection at night"),relayT('Гасить индикатор LAN',"Turn off LAN LED")].map((label,i)=>{
  const box=el('input');box.type='checkbox';box.checked=i!==3;
  return {box,row:el('label','nr-led-choice',[box,el('span','',label),el('small')])}
 });
 const guide=el('details','nr-led-guide',[el('summary','',relayT('Что означают огни?',"What do the lights mean?")),
  el('p','nr-note',relayT('Два белых — хороший сигнал (от −67 дБм). Один белый — средний (от −78 дБм). Красный — слабый. Мигающий красный — связь с роутером потеряна.',"Two white lights indicate good signal (from −67 dBm), one indicates moderate signal (from −78 dBm). Solid red means weak signal. Flashing red means the router link is down.")),
  el('p','nr-note',relayT('При работе службы Relay лампа WPS показывает уровень сигнала. Учитываются до пяти замеров с запасом 2 дБ. Гаснут только лампы, Wi-Fi и LAN продолжают работать.',"Relay uses the WPS light for signal quality. It averages up to five samples with a 2 dB margin. Turning off lights leaves Wi-Fi and LAN running."))]);
 const body=el('div','nr-night',[lamps,guide,el('div','nr-line',[test,hint]),el('div','nr-led-plan',[el('strong','',relayT('Ночной режим светодиодов',"LED night mode")),routerClock,next,bar,state]),
  el('div','nr-line',[el('span','',relayT('с',"from")),from,el('span','',relayT('до',"to")),to]),
  ...checks.map(c=>c.row),el('div','nr-line',[save,off]),result]);
 from.value='23';to.value='7';result.setAttribute('role','status');
 let dirty=false,sending=false,allowed=false,info=null,active=false,pending=false;
 function access(v){
  allowed=v===true;const locked=!allowed||sending;
  from.disabled=to.disabled=save.disabled=off.disabled=locked;
  test.disabled=locked||!active||!info||pending;
  checks.forEach(({box,row},i)=>{
   const supported=info&&(i===1?info[9]==='1':i===3?info[10]==='1':true);
   box.disabled=locked||!supported;row.lastChild.textContent=supported?'':relayT('Недоступно',"Unavailable")
  })
 }
 access(false);
 from.onchange=to.onchange=()=>{dirty=true;result.textContent=''};
 for(const {box} of checks)box.onchange=from.onchange;
 async function send(a,b){
  if(!allowed||sending)return;
  const testing=a==='test';sending=true;access(allowed);let done=false;
  try{
   const flags=checks.map(c=>Number(c.box.checked)).join('');
   const r=await (a==='off'||testing||!info?setLedNight(a,b):setLedOptions(a,b,flags));
   done=r?.ok===true
  }catch(_){}
  result.textContent=testing?(done?relayT('Проверка запрошена. Наблюдайте за лампами на устройстве.',"Test requested. Watch the lights on the device."):relayT('Проверка недоступна. Проверьте службу светодиодов.',"Test unavailable. Check the LED service.")):done?relayT('Настройка сохранена.',"Settings saved."):relayT('Не удалось сохранить. Проверьте права и повторите.',"Could not save. Check permissions and retry.");
  if(done){if(testing)pending=true;else dirty=false;change()}
  sending=false;access(allowed)
 }
 save.onclick=()=>{if(from.value===to.value){result.textContent=relayT('Начало и конец должны различаться.',"Start and end must differ.");return}send(from.value,to.value)};
 off.onclick=()=>send('off','');test.onclick=()=>send('test','');
 return {body,access,update(v,b,detail,led){
  const n=nightSummary(v,b),m=n.enabled?v.split(' ').map(Number):null;
  info=typeof detail==='string'&&/^[01]{4}[01bx]{5}[01]{3}$/.test(detail)?detail:null;
  active=Object.hasOwn(ledText,led);pending=info?.[11]==='1';
  lamps.replaceChildren(...labels.map(([name,desc,color],i)=>{
   const x=info?.[4+i],lit=x==='1'||x==='b';
   return el('div','nr-lamp',[el('i',lit?color+(x==='b'?' pulse':''):''),el('div','',[el('strong','',name),el('p','nr-min',desc)]),el('span','',x==='b'?relayT('Мигает',"Flashing"):x==='1'?relayT('Горит',"On"):x==='0'?relayT('Погашен',"Off"):relayT('Нет данных',"No data"))])
  }));
  hint.textContent=!active?relayT('Нет данных службы Relay. Расписание применяется при её работе.',"Relay service unavailable. The schedule requires the service."):pending?relayT('Идёт проверка…',"Testing…"):relayT('По очереди, по 2 с. Затем вернётся обычный режим.',"Each supported LED lights for 2 s, then normal operation resumes.");
  state.textContent=m?n.period+relayT(' · ежедневно'," · daily"):n.known?relayT('Сейчас: выключен.',"Currently disabled."):relayT('Ночной режим: не настроен / нет данных',"Night mode: not configured / no data");
  routerClock.textContent=relayT('Время роутера: ',"Router time: ")+n.time;
  bar.hidden=!m||n.time==='—';next.textContent='';
  if(!bar.hidden){
   const [a,z]=m,[hh,mm]=n.time.split(':').map(Number),now=hh*60+mm,duration=(z-a+24)%24;
   const inside=(now-a*60+1440)%1440<duration*60,left=((inside?z:a)*60-now+1440)%1440;
   next.textContent=(inside?relayT('До конца ночного режима ',"Night mode ends in "):relayT('До ночного режима ',"Night mode starts in "))+Math.floor(left/60)+relayT(' ч '," h ")+left%60+relayT(' мин'," min");
   state.textContent+=' · '+duration+relayT(' ч'," h");
   const lo=Math.min(a,z)*100/24,hi=Math.max(a,z)*100/24,night='var(--violet)',day='var(--blue-bg)',outer=a>z?night:day,inner=a>z?day:night;
   bar.style.background='linear-gradient(90deg,'+outer+' '+lo+'%,'+inner+' '+lo+'% '+hi+'%,'+outer+' '+hi+'%)';pin.style.left=now/14.4+'%'
  }
  if(!dirty){
   if(m&&document.activeElement!==from&&document.activeElement!==to){from.value=String(m[0]);to.value=String(m[1])}
   if(info)checks.forEach(({box},i)=>box.checked=info[i]==='1')
  }
  access(allowed)
 }};
}
// Native procd operation; LuCI supplies the authenticated session. Never send a command, address or retry.
function rebootControl(canStart){
 const b=el('button','nr-control nr-reboot',relayT('Перезагрузить ретранслятор',"Reboot relay")),cancel=el('button','nr-control',relayT('Отмена',"Cancel")),confirm=el('button','nr-control nr-reboot-confirm',relayT('Да, перезагрузить',"Yes, reboot")),note=el('p','nr-note');
 for(const n of [b,cancel,confirm])n.type='button';b.hidden=true;b.setAttribute('aria-haspopup','dialog');note.setAttribute('role','status');
 const title=el('h2','',relayT('Перезагрузить ретранслятор?',"Reboot the relay?"));title.id='nr-reboot-title';
 const reason=el('p','',relayT('Связь через ретранслятор прервётся, часовая история в RAM очистится. Настройки останутся.',"The connection through the relay will be interrupted and the hourly RAM history will be cleared. Settings will remain."));reason.id='nr-reboot-impact';
 const dlg=el('dialog','nr-dialog nr-reboot-dialog',el('div','nr-dialog-frame',[title,reason,el('div','nr-line',[cancel,confirm])]));dlg.setAttribute('aria-labelledby',title.id);dlg.setAttribute('aria-describedby',reason.id);
 let pending=false,live=true;const check=()=>updateAccess('ubus','system','reboot').catch(()=>false);
 const active=()=>live&&b.isConnected&&!document.hidden;function close(){if(dlg.open)dlg.close();if(b.isConnected&&!b.hidden)b.focus({preventScroll:true})}
 async function access(){const allowed=await check();if(live){b.hidden=allowed!==true;if(b.hidden)close()}}
 b.onclick=async()=>{if(!active()||pending||dlg.open)return;if(!canStart()){note.textContent=relayT('Завершите проверку или установку обновления и повторите.',"Finish checking or installing the update and try again.");return}if(await check()!==true||!active()||pending||dlg.open)return;note.textContent='';dlg.showModal();cancel.focus()};
 cancel.onclick=close;dlg.addEventListener('cancel',e=>{e.preventDefault();close()});
 confirm.onclick=async()=>{if(!active()||pending||!dlg.open)return;pending=true;confirm.disabled=true;cancel.disabled=true;
  try{const [granted,status]=await Promise.all([check(),updateStatus().catch(()=>null)]);if(!active()||!dlg.open||granted!==true||!canStart()||!validUpdate(status)||['checking','installing'].includes(status.state)){note.textContent=relayT('Перезагрузка отменена.',"Reboot cancelled.");return}
   close();b.disabled=true;await rpc.declare({object:'system',method:'reboot',reject:true,nobatch:true})();note.textContent=relayT('Запрос принят. Подключитесь снова после запуска.',"Request accepted. Reconnect after startup.");
  }catch(_){b.disabled=true;note.textContent=relayT('Ответ не получен. Проверьте доступность ретранслятора перед повтором.',"No response received. Check that the relay is reachable before trying again.")}
  finally{pending=false;confirm.disabled=false;cancel.disabled=false;close()}};
 return {body:el('div','nr-reboot-control',[b,note,dlg]),access,dispose(){live=false;if(dlg.open)dlg.close()}};
}
function setup(){
 // LuCI's own ?v= revision does not change on a TAR upgrade of Relay.
 // The URL and UI marker identify this distribution, independently of ubus' installed version.
 let css=document.getElementById('nr-css');
 if(typeof L.resource==='function'&&!(css?.tagName==='STYLE'&&css.dataset.relayUi===uiRevision)){
  const url=new URL(L.resource('../nightfall-relay/dashboard.css'),document.baseURI);url.searchParams.set('v',uiRevision);
  if(!css||css.tagName!=='LINK'){const link=document.createElement('link');link.id='nr-css';link.rel='stylesheet';if(css)css.replaceWith(link);else document.head.append(link);css=link}
  if(css.href!==url.href)css.href=url.href;
 }
 if(css)css.dataset.relayUi=uiRevision;
 const root=el('div','nr'), mode=choose(relayT('Оформление страницы',"Page appearance"),[['auto',relayT('Как в системе',"System default")],['light',relayT('Светлая',"Light")],['dark',relayT('Тёмная',"Dark")]]);
 root.dataset.relayUi=updaterVersion;root.dataset.relayUiRevision=uiRevision;
 const match=window.matchMedia('(prefers-color-scheme: dark)');try{const saved=localStorage.getItem('nightfall-relay:skin');if(['auto','light','dark'].includes(saved))mode.value=saved}catch(_){}
 const theme=()=>{root.dataset.theme=mode.value==='auto'?(match.matches?'dark':'light'):mode.value;if(document.documentElement.hasAttribute('data-nr-shell-material'))window.dispatchEvent(new CustomEvent('nightfall-relay:appearance',{detail:{mode:mode.value}}))};mode.onchange=()=>{theme();try{localStorage.setItem('nightfall-relay:skin',mode.value)}catch(_){}};theme();match.addEventListener('change',theme);
 // The material and the palette are independent. This is a local appearance
 // preference only: never request permissions or write router configuration.
 const material=el('button','nr-control nr-material',[icon('layers'),el('span','',relayT('Стекло',"Glass"))]);
 material.type='button';material.setAttribute('aria-label',relayT('Стеклянное оформление',"Glass appearance"));
 material.title=relayT('Стеклянное оформление',"Glass appearance");
 let glass=false;try{glass=localStorage.getItem('nightfall-relay:material')==='glass'}catch(_){}
 function paintMaterial(){
  root.dataset.material=glass?'glass':'fluent';material.setAttribute('aria-pressed',String(glass));
  // Only the selected NightfallRelay shell owns LuCI outside this dashboard.
  if(document.documentElement.hasAttribute('data-nr-shell-material')){document.documentElement.dataset.nrShellMaterial=root.dataset.material;window.dispatchEvent(new CustomEvent('nightfall-relay:appearance',{detail:{material:root.dataset.material}}))}
  if(glass&&!document.getElementById('nr-glass-css')){
   const link=document.createElement('link');link.id='nr-glass-css';link.rel='stylesheet';
   link.href=(typeof L.resource==='function'?L.resource('../nightfall-relay/glass.css'):'/luci-static/nightfall-relay/glass.css')+'?v=3';document.head.append(link);
  }
 }
 material.onclick=()=>{glass=!glass;paintMaterial();try{localStorage.setItem('nightfall-relay:material',glass?'glass':'fluent')}catch(_){}};
 paintMaterial();
 const retry=el('button','nr-control nr-refresh nr-tool',[icon('refresh'),el('span','nr-tool-label',relayT('Обновить',"Refresh"))]);retry.type='button';retry.title=relayT('Обновить',"Refresh");retry.setAttribute('aria-label',relayT('Обновить',"Refresh"));
 const mainTitle=el('div','',[el('p','nr-k nr-kicker',relayT('Nightfall · Обзор',"Nightfall · Overview")),el('h2','',relayT('Панель ретранслятора',"Relay dashboard"))]);
 const linkState=el('p','nr-link-state',relayT('Ожидание данных',"Waiting for data"));
 function setLink(text,good){linkState.textContent=text;linkState.classList.toggle('ok',good)}
 const identityBox=el('div','nr-identity'), metrics=el('div','nr-metrics'),summary=el('div','nr-quick-summary'),map=el('div','nr-map-box');
 const alerts=el('div','nr-alerts'),warn=warnings(alerts);alerts.hidden=true;alerts.setAttribute('role','status');
 privacyMode=load('privacyMode','')|| (load('hidden',false)?'addresses':'none');if(!['none','addresses','screenshot'].includes(privacyMode))privacyMode='none';
 const privacy=el('button','nr-control nr-tool',[icon('eye'),el('span','nr-tool-label',relayT('Скрыть MAC и адреса',"Hide MAC and addresses"))]);privacy.type='button';privacy.title=relayT('Скрыть MAC и адреса',"Hide MAC and addresses");privacy.setAttribute('aria-label',relayT('Скрыть MAC и адреса',"Hide MAC and addresses"));privacy.setAttribute('aria-pressed',String(privacyMode!=='none'));const screenshot=el('button','nr-control nr-tool',[icon('screen'),el('span','nr-tool-label',relayT('Для скриншота',"Screenshot mode"))]);screenshot.type='button';screenshot.title=relayT('Для скриншота',"Screenshot mode");screenshot.setAttribute('aria-label',relayT('Для скриншота',"Screenshot mode"));screenshot.setAttribute('aria-pressed',String(privacyMode==='screenshot'));
 const footerLinks=el('div','nr-shortcuts',[['admin/network/wireless',relayT('Беспроводная сеть',"Wireless"),'wifi'],['admin/network/network',relayT('Интерфейсы',"Interfaces"),'network'],['admin/system/system',relayT('Система',"System"),'settings'],['admin/status/logs',relayT('Журнал',"Log"),'info'],['admin/status/overview',relayT('Штатный обзор',"Stock overview"),'device','?stock=1']].map(([p,t,i,q])=>{const a=dashLink(p,t,q);a.prepend(icon(i));a.append(icon('arrow','next'));return a}));
 const state=el('p','nr-state',relayT('Ожидание данных…',"Waiting for data…"));state.setAttribute('role','status');
 function sectionCard(key,label,desc,which,panel){
  const name=el('strong','nr-section-label',label),note=el('span','nr-min',desc),arrow=icon('arrow','nr-section-arrow');
  name.id='nr-section-label-'+key;note.id='nr-section-note-'+key;
  const button=el('button','nr-card nfr-section-trigger',[glyph(which),el('span','nr-section-copy',[name,note]),arrow]);button.type='button';button.dataset.section=key;
  button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','nr-detail-dialog');button.setAttribute('aria-labelledby',name.id);button.setAttribute('aria-describedby',note.id);
  button.onclick=()=>modal.openSection(key,button,label,desc,panel);return button;
 }
 const graph=chart(),[lk,lb]=block(relayT('Карта соединений',"Connection map"),null,'hero nr-map-hero',null,'router'),gr=el('section','nr-card nr-graph'),nb=el('div','nr-card nr-network'),nt=sectionCard('lan',relayT('Локальная сеть',"Local network"),relayT('Адреса и шлюз',"Addresses and gateway"),'network',nb);
 const count=el('span','nr-chip','—'), wireless=wifiList(count,(key,b)=>modal.open(key,b));
 const reportBox=()=>{const b=el('button','nr-control',[icon('info'),relayT('Скопировать отчёт',"Copy report")]),t=el('textarea','nr-report'),note=el('p','nr-note');b.type='button';t.readOnly=true;t.rows=9;t.hidden=true;t.setAttribute('aria-label',relayT('Отчёт',"Report"));
  b.onclick=()=>{if(!displayed||performance.now()-displayMono>12000){note.textContent=relayT('Нет свежих данных.',"No recent data.");t.value='';t.hidden=true;return}t.value=reportText(displayed,saved);t.hidden=false;t.select();let done=false;try{done=document.execCommand('copy')}catch(_){}note.textContent=done?relayT('Скопировано. MAC, адресов и названий сетей в отчёте нет.',"Copied. The report contains no MACs, addresses or network names."):relayT('Не скопировалось само: выделите текст и скопируйте вручную.',"Automatic copying failed. Select and copy the text manually.")};
  return el('div','nr-reportbox',[b,t,note])};
 const wifiHead=el('div','nr-sectionhead',[heading(relayT('Wi-Fi и клиенты',"Wi-Fi and clients"),relayT('Только станции, подключённые к этому ретранслятору',"Only stations connected to this relay"),'wifi'),count]);
 const quality=el('div','nr-quality-panel',linkDiag(null)),log=journal(),updates=updater(root);gr.append(graph.body);const foot=el('span','',relayT('Опрос интерфейса только на открытой странице.',"Interface polling only while the page is open."));
 const seek=seeker(()=>{quick=true;updates.search(seek.active());refresh()});const ledLine=el('p','nr-note'),night=nightControl(()=>refresh());seek.toggle.replaceChildren(icon('pin'),el('span','',relayT('Поиск места',"Find best location")));seek.toggle.classList.add('nr-seek-toggle');lk.firstChild.append(seek.toggle);lk.querySelector('.nr-heading>div').prepend(linkState);lk.insertBefore(seek.panel,lb);lk.insertBefore(map,lb);lk.insertBefore(summary,lb);const linkDetails=fold('link-diag','nr-map-diagnostics',[el('span','',relayT('Диагностика LAN и радиолинии',"LAN and radio-link diagnostics"))],[quality,lb]);lk.append(linkDetails);
 lk.querySelector('.nr-heading').append(hint('link',relayT('PHY — согласованная скорость радиолинии, а не скорость интернета.',"PHY is the negotiated radio link rate, not Internet speed.")));
 const live={cpu:[],ram:[],temp:[]},csvButton=el('button','nr-control nr-csv',relayT('Скачать историю · CSV',"Download history · CSV"));csvButton.type='button';csvButton.disabled=true;
 csvButton.onclick=()=>{if(saved?.state==='ok'&&saved.samples.length)saveCsv(saved)};
 const ledPanel=el('div','nr-card nr-leds',[ledLine,night.body]),leds=sectionCard('leds',relayT('Светодиоды',"LEDs"),relayT('Индикация и ночной режим',"Indicators and night mode"),'bulb',ledPanel);
 updates.ledButton.onclick=()=>modal.openSection('leds',updates.ledButton,relayT('Светодиоды',"LEDs"),relayT('Индикация и ночной режим',"Indicators and night mode"),ledPanel);
 const wifi=fold('wifi-clients','nr-card nr-wifi-section nr-secondary',[wifiHead],[wireless.body]);
 const resources=sectionCard('resources',relayT('Ресурсы',"Resources"),relayT('Процессор и память',"CPU and memory"),'grid',el('div','nr-resource-panel',[identityBox,metrics]));
 const reboot=rebootControl(()=>updates.rebootAllowed());const manage=fold('manage','nr-card nr-secondary nr-links',[heading(relayT('Управление',"Management"),relayT('Штатные страницы LuCI',"Stock LuCI pages"),'settings')],[footerLinks,reportBox(),reboot.body,el('p','nr-note',relayT('Штатный обзор доступен всегда.',"The stock overview is always available."))]);
 root.append(el('div','nr-top',[mainTitle,el('div','nr-line nr-controls',[mode,material,privacy,screenshot,retry])]),state,alerts,lk,
 el('div','nr-overview-lower',[gr,log.body]),
 el('div','nr-secondary-grid',[resources,nt,leds]),wifi,manage,
 updates.panel,el('p','nr-foot',[foot,el('span','',relayT('Интерфейс · Nightfall Relay ',"Interface · Nightfall Relay ")+updaterVersion+'')]));
 nameData={manual:{},upstream:{},now:0,mono:0};legacyNames=Object.fromEntries(Object.entries(load('names',{})).map(([m,n])=>[m.toLowerCase(),n]).filter(([m,n])=>goodMac(m)&&goodName(n)&&n));nameWriteAllowed=false;
 const modal=details(root,renameClient);let namesAt=-Infinity,namesBusy=false,namesToken=0;
 function redrawNames(){if(displayed&&!dead&&!document.hidden)present(displayed,false);else if(!dead&&!document.hidden)log.update(saved,displayed)}
 function refreshNames(){if(dead||document.hidden||namesBusy||performance.now()-namesAt<namesInterval)return;namesAt=performance.now();namesBusy=true;const token=++namesToken,epoch=visibilityEpoch;
  Promise.resolve().then(()=>listNames()).then(v=>{if(token!==namesToken||dead||document.hidden||epoch!==visibilityEpoch||!root.isConnected)return;if(acceptNames(v))redrawNames()},()=>{}).finally(()=>{if(token===namesToken){namesBusy=false;if(epoch!==visibilityEpoch)namesAt=-Infinity}});}
 async function renameClient(mac,name){if(!nameWriteAllowed||!goodMac(mac)||!goodName(name)||dead)return false;const token=++namesToken;namesBusy=true;namesAt=performance.now();try{
   const v=await saveName(mac,name);if(dead||token!==namesToken||!acceptNames(v))return false;
   if(Object.hasOwn(legacyNames,mac)){delete legacyNames[mac];store('names',legacyNames)};redrawNames();return true;
  }catch(_){return false}finally{if(token===namesToken)namesBusy=false}}
 function namesAccess(){if(dead||document.hidden)return;Promise.resolve().then(()=>updateAccess('ubus','nightfall.relay.names','set')).then(v=>{if(!dead){nameWriteAllowed=v===true;modal.renameAccess()}},()=>{if(!dead){nameWriteAllowed=false;modal.renameAccess()}})}

 function setPrivacy(next){
  privacyMode=next;store('privacyMode',next);store('hidden',next!=='none');privacy.setAttribute('aria-pressed',String(next!=='none'));screenshot.setAttribute('aria-pressed',String(next==='screenshot'));
  brand.privacy();if(displayed)present(displayed,false);else{quality.replaceChildren(linkDiag(saved,null));log.update(saved,null)}seek.repaint();
 }
 privacy.onclick=()=>setPrivacy(privacyMode==='none'?'addresses':'none');
 screenshot.onclick=()=>setPrivacy(privacyMode==='screenshot'?'addresses':'screenshot');
 let visibilityEpoch=0,mapRates={rx:null,tx:null},bandRates={},bandPrevious=null,bandPreviousMono=0,bandGeneration=0,mapObserver=null,prev=null,displayed=null,displayWall=null,displayMono=0,ageTimer=null,dead=false,quick=true,busy=false,timer=null,gap=false,saved=null,historyAt=-Infinity,historyBusy=false,brand={privacy(){},restore(){}};
 function resizeMap(){if(!dead)branchGeometry(map.querySelector('.nr-map'))}
 // Never write SVG dimensions inside ResizeObserver delivery: WebKit can deliver
 // another observed size in the same frame when a localized dialog opens.
 let mapFrame=null;
 function queueMap(){if(!dead&&mapFrame===null)mapFrame=requestAnimationFrame(()=>{mapFrame=null;resizeMap()})}
 function detachMap(){mapObserver?.disconnect();mapObserver=null;if(mapFrame!==null)cancelAnimationFrame(mapFrame);mapFrame=null}
 function observeMap(){const topology=map.querySelector('.nr-map');if(!topology)return;branchGeometry(topology);if(typeof ResizeObserver==='function'){mapObserver=new ResizeObserver(queueMap);mapObserver.observe(topology);for(const n of topology.querySelectorAll('.nr-map-node.relay,.nr-map-art,.nr-map-bands,.nr-map-band'))mapObserver.observe(n)}}
 function silenceBranches(){bandRates={};bandPrevious=null;bandGeneration++;for(const b of map.querySelectorAll('.nr-map-band')){const desc=relayT('RX от клиентов: — Мбит/с; TX к клиентам: — Мбит/с',"RX from clients: — Mbit/s; TX to clients: — Mbit/s");b.setAttribute('aria-description',desc);b.title=desc}for(const n of map.querySelectorAll('.nr-band-rate'))n.textContent=(n.classList.contains('rx')?'↓ ':'↑ ')+'—';for(const n of map.querySelectorAll('.nr-map-branch'))n.classList.remove('flow-rx','flow-tx')}
 window.addEventListener('resize',resizeMap);window.visualViewport?.addEventListener('resize',resizeMap);
 // A cached document resumes with its original handlers and DOM.
 function pageHide(e){if(!e.persisted)dispose()}
 function pageShow(e){if(e.persisted&&!dead){historyAt=namesAt=-Infinity;visibility()}}
 function dispose(){dead=true;detachMap();window.removeEventListener('resize',resizeMap);window.visualViewport?.removeEventListener('resize',resizeMap);brand.restore();modal.dispose();reboot.dispose();updates.dispose();seek.dispose();warn.reset();clearTimeout(ageTimer);clearTimeout(timer);observer.disconnect();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);match.removeEventListener('change',theme);document.body.classList.remove('nr-overview-active')}
 function visibility(){visibilityEpoch++;updates.visibility();modal.visibility();seek.lost();warn.reset();clearTimeout(ageTimer);root.classList.toggle('nr-page-hidden',document.hidden);clearTimeout(timer);gap=true;prev=null;mapRates={rx:null,tx:null};silenceBranches();map.querySelector('.nr-map-flow')?.classList.remove('flow-rx','flow-tx');for(const n of map.querySelectorAll('.nr-flow-metric strong'))n.textContent='—';quick=true;if(!document.hidden){if(displayed&&performance.now()-displayMono>12000){clear();modal.update(null,displayWall,false,false)}ledAccess();namesAccess();refresh()}}
 function ledAccess(){if(dead||document.hidden)return;Promise.resolve().then(()=>updateAccess('ubus','nightfall.relay','ledNight')).then(v=>{if(!dead)night.access(v===true)},()=>{if(!dead)night.access(false)})}
 const observer=new MutationObserver(()=>{if(!root.isConnected)dispose()});window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);document.addEventListener('visibilitychange',visibility);
 function refreshHistory(){if(dead||document.hidden||historyBusy||performance.now()-historyAt<historyInterval)return;historyAt=performance.now();historyBusy=true;const epoch=visibilityEpoch;
  Promise.resolve().then(()=>readHistory()).then(historyData,()=>historyData(null)).then(h=>{if(dead||document.hidden||epoch!==visibilityEpoch||!root.isConnected)return;saved=h;graph.history(h);quality.replaceChildren(linkDiag(h,primary(displayed?.links||[])));log.update(h,displayed);wireless.diagnostics(h);modal.history(h);if(displayed)renderSummary(displayed)}).finally(()=>{historyBusy=false;if(epoch!==visibilityEpoch)historyAt=-Infinity});
 }
 function clear(){displayed=null;silenceBranches();detachMap();clearTimeout(ageTimer);updates.resources(null,null);night.update(null,null);ledLine.textContent=relayT('Светодиоды: нет свежих данных',"LEDs: no recent data");[lb,nb,metrics,identityBox,summary,map].forEach(n=>n.replaceChildren(el('p','nr-note',relayT('Нет актуальных данных.',"No current data."))));wireless.update(null);setLink(relayT('Нет свежих данных',"No recent data"),false);}
 function renderSummary(s){const l=primary(s.links),p=matchedHistory(saved,l),att=pingAttempts(saved,p).filter(x=>x.epoch>=saved.now-300),loss=att.length?100*att.filter(x=>x.ping==='loss').length/att.length:null,v=identity(l)?l.signal:null;
  const metric=(key,ic,label,value,u,sub,tone)=>el('div','nr-cell '+key,[el('dt','',[icon(ic),el('span','',label)]),el('dd',tone?'nr-signal '+tone:'',[el('span','nr-num',ok(value)?fmt.format(value).replace('-','−'):'—'),ok(value)?el('span','nr-unit',u):null]),el('p','nr-min',sub)]);
  summary.replaceChildren(el('dl','nr-quick-grid',[metric('signal','signal',l&&l.four===true?relayT('Сигнал WDS',"WDS signal"):relayT('Сигнал Wi-Fi',"Wi-Fi signal"),v,relayT('дБм',"dBm"),ok(v)?qualityLabel(v):relayT('Нет подтверждения',"Not confirmed"),signalColor(v)),
    metric('ping','pulse',relayT('Пинг шлюза',"Gateway ping"),p&&p.ping==='ok'?p.latency:null,relayT('мс',"ms"),p?.ping==='loss'?relayT('Шлюз не ответил',"Gateway did not respond"):relayT('Последний ответ',"Last response")),
    metric('loss','shield',relayT('Потери',"Loss"),loss,'%',relayT('За последние 5 минут',"Last 5 minutes"))]),
   el('p','nr-min nr-quick-age',relayT('Последний живой замер: ',"Last live sample: ")+unit(Math.max(0,Math.floor((performance.now()-displayMono)/1000)),relayT('с',"s"))+relayT(' назад'," ago")));
  setLink(identity(l)?(l.four===true?relayT('WDS в сети',"WDS online"):relayT('Wi-Fi в сети',"Wi-Fi online")):l?.status==='unknown'?relayT('Нет свежего замера',"No recent sample"):relayT('Нет связи',"Disconnected"),!!identity(l));
  const quickCells=summary.querySelectorAll('.nr-quick-grid .nr-cell');['signal','ping','loss'].forEach((key,i)=>{const trend=miniTrend(saved,l,key);if(trend)quickCells[i]?.append(trend)});
  clearTimeout(ageTimer);function age(){if(dead||document.hidden||displayed!==s)return;const ms=Math.max(0,performance.now()-displayMono),n=summary.querySelector('.nr-quick-age'),status=linkState;if(n){n.classList.toggle('stale',ms>12000);}if(n)n.textContent=relayT('Последний живой замер: ',"Last live sample: ")+unit(Math.floor(ms/1000),relayT('с',"s"))+relayT(' назад'," ago")+(ms>12000?relayT(' · данные устарели'," · stale data"):'');if(ms>12000&&status){silenceBranches();setLink(relayT('Нет свежего замера',"No recent sample"),false);map.querySelector('.nr-map-flow')?.classList.remove('connected','flow-rx','flow-tx');for(const n of map.querySelectorAll('.nr-flow-metric strong,.nr-map-band strong'))n.textContent='—';const description=map.querySelector('.nr-map-flow>strong');if(description)description.textContent=relayT('Нет свежих данных',"No recent data");for(const n of summary.querySelectorAll('.nr-quick-grid dd'))n.textContent='—';modal.update(null,displayWall,false,false)}ageTimer=setTimeout(age,1000)}age()
 }
 function present(s,record){
  const focused=document.activeElement?.dataset?.detail,focusedBand=document.activeElement?.dataset?.mapBand,primaryLink=primary(s.links);
  if(updateNetworkMap(map.firstElementChild,s,primaryLink,mapRates,bandRates))resizeMap();else{detachMap();map.replaceChildren(networkMap(s,primaryLink,mapRates,bandRates,modal.open,modal.openBand));observeMap()}
  // Primary PHY, duration and interface metadata are retained in diagnostics; secondary links still have their own detail buttons.
  const additional=s.links.filter(link=>link!==primaryLink);
  lb.replaceChildren(...(primaryLink?[el('dl','nr-stats nr-linkstats',[cell(relayT('PHY приём',"PHY receive"),unit(primaryLink.rxPhy,relayT('Мбит/с',"Mbit/s"))),cell(relayT('PHY передача',"PHY transmit"),unit(primaryLink.txPhy,relayT('Мбит/с',"Mbit/s"))),cell(relayT('Канал / ширина',"Channel / width"),unit(primaryLink.channel,'')+' / '+unit(primaryLink.width,relayT('МГц',"MHz"))),cell(relayT('Подключение',"Connection"),dur(primaryLink.seconds)),cell(relayT('Интерфейс',"Interface"),primaryLink.ifname)])]:[]),...(additional.length?infoRows(additional,modal.open):[]));
  wireless.update(s,saved);if(focusedBand){const target=Array.from(map.querySelectorAll('button[data-map-band]')).find(b=>b.dataset.mapBand===focusedBand);if(target&&document.activeElement!==target)target.focus({preventScroll:true})}if(focused){const target=Array.from(root.querySelectorAll('button[data-detail]')).find(b=>b.dataset.detail===focused);if(target&&document.activeElement!==target)target.focus({preventScroll:true})}
  const b=s.system,l=primary(s.links);
  const uplink=l&&l.status==='up',lan=s.network;
  identityBox.replaceChildren(el('div','nr-id-main',[el('div','nr-brandmark',[icon('router')]),el('div','',[el('p','nr-k',relayT('Nightfall · Профиль устройства',"Nightfall · Device profile")),el('h2','',b.model||'OpenWrt'),el('p','nr-min',[b.hostname?named('host',b.hostname):'',b.board].filter(Boolean).join(' · ')||'—'),el('div','nr-id-tags',[chip(uplink?(l.four===true?relayT('WDS подключён',"WDS connected"):relayT('Wi-Fi uplink подключён',"Wi-Fi uplink connected")):l&&l.status==='down'?relayT('Uplink отключён',"Uplink disconnected"):relayT('Uplink не подтверждён',"Uplink not confirmed"),uplink?'ok':'warn'),el('span','nr-tag',b.firmware?'OpenWrt '+b.firmware:'OpenWrt')])])]),
  el('div','nr-id-details',[el('div','nr-id-detail',[icon('clock'),el('div','',[el('p','nr-k',relayT('Время работы',"Uptime")),el('strong','',dur(b.uptime))])]),el('div','nr-id-detail',[icon('network'),el('div','',[el('p','nr-k',relayT('LAN · управление',"LAN · management")),el('strong','',addrMask(lan&&lan.ipv4&&lan.ipv4[0]))])]),el('div','nr-id-detail nr-kernel',[icon('cpu'),el('div','',[el('p','nr-k',relayT('Ядро',"Kernel")),el('strong','',b.kernel||'—')])])]));
  const restoreLanHint=nb.contains(document.activeElement)&&document.activeElement?.tagName==='SUMMARY';nb.replaceChildren(...networkInfo(s.network,b));if(restoreLanHint)nb.querySelector('.nr-hint>summary')?.focus({preventScroll:true});
  quality.replaceChildren(linkDiag(saved,l));log.update(saved,s);renderSummary(s);if(!record)modal.update(s,displayWall,false,false);
 }
 async function refresh(){if(dead||busy||document.hidden||!root.isConnected)return;clearTimeout(timer);busy=true;retry.disabled=true;if(!seek.active()){refreshHistory();refreshNames();modal.poll()}const generation=bandGeneration,visibleEpoch=visibilityEpoch;
 try{const s=await sample();if(!valid(s))throw Error('format');if(dead||document.hidden||visibleEpoch!==visibilityEpoch)return;
  state.hidden=s.wirelessOk;state.textContent=relayT('Нет данных от iw. Радиосети не показаны; системные показатели доступны.',"No iw data. Radio networks are hidden; system metrics are available.");
  const mono=performance.now();bandRates=gap||generation!==bandGeneration?{}:bandDirections(bandPrevious,s,mono-bandPreviousMono);if(generation===bandGeneration){bandPrevious=s;bandPreviousMono=mono}displayed=s;displayMono=mono;displayWall=Date.now();mapRates=rates(prev,s,primary(s.links));present(s,true);
  const b=s.system,pr=prev&&prev.system,c=cpu(pr,b),l=primary(s.links),r=rates(prev,s,l);
  {const now=performance.now();livePush(live.cpu,now,c);livePush(live.ram,now,ok(b.memKiB)&&ok(b.availableKiB)?pct(b.memKiB-b.availableKiB,b.memKiB):null);livePush(live.temp,now,b.tempC)}
  const csvFocus=document.activeElement===csvButton;csvButton.disabled=!(saved?.state==='ok'&&saved.samples.length);
  metrics.replaceChildren(...systemMetrics(b,c,live,csvButton,saved));if(csvFocus&&!csvButton.disabled)csvButton.focus({preventScroll:true});updates.resources(b,s.ledNight);
  const wall=Date.now();graph.add({wall,id:identity(l),signal:identity(l)&&ok(l.signal)?l.signal:null,rx:r.rx,tx:r.tx,rxPhy:identity(l)&&ok(l.rxPhy)?l.rxPhy:null,txPhy:identity(l)&&ok(l.txPhy)?l.txPhy:null,gap});modal.update(s,wall,gap,true,r);prev=s;gap=false;seek.add(l);warn.update(s,l,saved);night.update(s.ledNight,b,s.ledDetail,s.leds);ledLine.textContent=relayT('Светодиоды: ',"LEDs: ")+(Object.hasOwn(ledText,s.leds)?ledText[s.leds]:relayT('нет данных службы',"Service unavailable"));
  foot.textContent=relayT('Обновлено ',"Updated ")+clock.format(wall)+relayT(' · интервал '," · interval ")+(seek.active()?1:5)+relayT(' с'," s");
 }catch(_){if(dead||document.hidden||visibleEpoch!==visibilityEpoch)return;seek.lost();warn.reset();alerts.hidden=true;clear();state.hidden=false;state.textContent=relayT('Снимок недоступен. Проверьте вход в LuCI и права чтения.',"Snapshot unavailable. Check your LuCI session and read permissions.");prev=null;gap=true;modal.update(null,Date.now(),true,true);graph.add({wall:Date.now(),id:null,signal:null,rx:null,tx:null,rxPhy:null,txPhy:null,gap:true});foot.textContent=relayT('Нет свежего снимка.',"No recent snapshot.")}
 finally{busy=false;retry.disabled=false;if(!dead&&!document.hidden)timer=setTimeout(refresh,visibleEpoch!==visibilityEpoch?0:seek.active()||quick&&prev?1000:ms);if(prev)quick=false}}
 retry.onclick=refresh;requestAnimationFrame(()=>{if(!root.isConnected){dispose();return;}document.body.classList.add('nr-overview-active');brand=shellBrand();root.classList.toggle('nr-page-hidden',document.hidden);observer.observe(document.body,{childList:true,subtree:true});updates.start();ledAccess();namesAccess();reboot.access();refresh()});return root;
}
return view.extend({handleSaveApply:null,handleSave:null,handleReset:null,render:setup});
