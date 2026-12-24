'use strict';
'require view';
'require rpc';

/* SPDX-License-Identifier: Apache-2.0. Narrow, foreground-only dashboard for LuCI.
 * SVG stroke, time grid and accent area adapted from Nightfall Resource Monitor.
 * Browser receives only a local, read-only snapshot. No CDN, plugins or stored telemetry. */
const sample = rpc.declare({object:'nightfall.relay',method:'snapshot',reject:true});
const listNames=rpc.declare({object:'nightfall.relay.names',method:'list',reject:true});
const saveName=rpc.declare({object:'nightfall.relay.names',method:'set',params:['mac','name'],reject:true});
const readHistory=rpc.declare({object:'nightfall.relay',method:'history',reject:true});
const readClientHistory=rpc.declare({object:'nightfall.relay',method:'clientHistory',params:['ifname','mac'],reject:true});
const setLedNight=rpc.declare({object:'nightfall.relay',method:'ledNight',params:['from','to'],reject:true});
const historyInterval=30000, namesInterval=30000;
const updateAccess=rpc.declare({object:'session',method:'access',params:['scope','object','function'],expect:{access:false}});
const updateStatus=rpc.declare({object:'nightfall.relay.update',method:'status',reject:true});
const updateCheck=rpc.declare({object:'nightfall.relay.update',method:'check',params:['automatic'],reject:true});
const updateInstall=rpc.declare({object:'nightfall.relay.update',method:'install',params:['version','sha256'],reject:true});

const ms=5000, cap=301, svgNS='http://www.w3.org/2000/svg';
const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
const clock=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const hhmm=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'});
const ok=n=>typeof n==='number' && Number.isFinite(n);
const unit=(n,u)=>ok(n)?fmt.format(n).replace('-','−')+(u?' '+u:''):'—';
// Per-browser conveniences only; nothing is written to the router.
function load(k,d){try{const v=JSON.parse(localStorage.getItem('nightfall-relay:'+k));if(k==='privacyMode'&&['none','addresses','screenshot'].includes(v))return v;if(typeof d==='boolean')return typeof v==='boolean'?v:d;
 if(k==='names'&&v&&typeof v==='object'&&!Array.isArray(v))return Object.fromEntries(Object.entries(v).filter(([a,b])=>/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(a)&&typeof b==='string'&&b.length<=40).slice(0,512));
 if(k==='places'&&Array.isArray(v))return v.filter(x=>x&&typeof x.name==='string'&&x.name.length<=30&&Number.isFinite(x.signal)&&x.signal>=-150&&x.signal<=0).slice(-8).map(x=>({name:x.name,signal:x.signal,...(Number.isFinite(x.min)&&Number.isFinite(x.max)&&x.min>=-150&&x.max<=0&&x.max>=x.min?{min:x.min,max:x.max,spread:x.max-x.min}:{}),...(typeof x.id==='string'&&x.id.length<=64?{id:x.id}:{})}));
 return d}catch(_){return d}}
function store(k,v){try{localStorage.setItem('nightfall-relay:'+k,JSON.stringify(v))}catch(_){}}
// Presentation only: keep actual identities for association matching and RPC.
let privacyMode='none';
const aliases={client:new Map(),ssid:new Map(),place:new Map(),host:new Map()};
const goodMac=v=>typeof v==='string'&&/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(v);
const goodName=v=>typeof v==='string'&&v===v.trim()&&Array.from(v).length<=40&&!/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/.test(v);
let nameData={manual:{},upstream:{},now:0,mono:0},legacyNames={},nameWriteAllowed=false;
const shortSource={manual:'Своё имя',legacy:'Этот браузер',upstreamManual:'Основной роутер',localDHCP:'Локальный DHCP',upstreamDHCP:'DHCP роутера',unknown:'Без имени'};
const labelSources={manual:'Своё имя · ретранслятор',legacy:'Своё имя · этот браузер',upstreamManual:'Имя основного роутера',localDHCP:'Локальная DHCP-аренда',upstreamDHCP:'DHCP основного роутера',unknown:'Имя не определено'};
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
 if(privacyMode==='addresses'){const m=aliases.client;if(!m.has(c.mac))m.set(c.mac,m.size+1);return 'Устройство '+m.get(c.mac)}
 return 'Устройство '+c.mac;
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
 const map=aliases[kind],id=String(key||v),labels={client:'Клиент',ssid:'Сеть',place:'Место',host:'Устройство'};
 if(!map.has(id))map.set(id,map.size+1);
 return labels[kind]+' '+map.get(id);
}
const txt=x=>document.createTextNode(mask(String(x)));
function el(tag,cl,children){const d=document.createElement(tag);if(cl)d.className=cl;
 for(const v of (Array.isArray(children)?children:[children]))if(v!=null)d.append(v instanceof Node?v:txt(v));return d;}
function sv(t,obj){const n=document.createElementNS(svgNS,t);for(const k in obj)n.setAttribute(k,obj[k]);return n;}
const icons={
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
 menu:['M4 7h16M4 12h16M4 17h16']
};
function icon(name,cl){const svg=sv('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.65','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',class:'nr-icon '+(cl||'')});for(const d of icons[name]||icons.info)svg.append(sv('path',{d}));return svg}
function glyph(name,tone){return el('span','nr-glyph '+(tone||''),icon(name))}
function heading(title,desc,which){return el('div','nr-heading',[glyph(which||'info'),el('div','',[el('h3','',title),desc?el('p','nr-min',desc):null])])}
const opened=new Set();
function fold(key,cl,summary,children){const d=el('details',cl,[el('summary','',summary),...children]);d.open=opened.has(key);
 d.addEventListener('toggle',()=>{if(!d.isConnected)return;d.open?opened.add(key):opened.delete(key)});return d}
function hint(key,text){const d=fold(key,'nr-hint',[icon('info')],[el('p','nr-note',text)]);d.firstChild.setAttribute('aria-label','Пояснение');d.firstChild.title='Пояснение';return d}
function chip(s,c){return el('span','nr-chip '+(c||''),s)}
function dur(n){if(!ok(n)||n<0)return '—';const m=Math.floor(n/60),h=Math.floor(m/60),d=Math.floor(h/24);return (d?d+' д ':'')+(h?(h%24)+' ч ':'')+(m%60)+' мин'}
function band(f){if(!ok(f))return 'Диапазон неизвестен';if(f>=2400&&f<2500)return '2,4 ГГц';if(f>=4900&&f<5925)return '5 ГГц';if(f>=5925&&f<=7125)return '6 ГГц';return unit(f,'МГц')}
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
function pingAttempts(h,p){return p&&p.gateway?h.samples.filter(x=>x.gateway===p.gateway&&(x.ping==='ok'||x.ping==='loss')):[]}
function qualityLabel(v){return !ok(v)?'Нет подтверждённого сигнала':v>=-67?'Хорошее соединение':v>=-78?'Средний сигнал':'Слабый сигнал'}
function historyNotice(h){return !h?'Ожидание истории':h.state==='clock'?'Часы изменились · история обновляется':h.state==='invalid'?'История недоступна':h.state==='waiting'?'Ожидание фоновых замеров':'Нет подтверждённых замеров в этом интервале'}
function radioDiag(a,h){
 const q=freshHistory(h)&&h.radios.find(r=>r&&ok(a.phy)&&r.phy===a.phy&&r.mhz===a.mhz);
 return el('div','nr-radio-diag',[el('span','nr-diag-metric',[el('small','','Шум'),el('strong','',unit(q&&q.noise,'дБм'))]),el('span','nr-diag-metric',[el('small','','Занятость'),el('strong','',unit(q&&q.busy,'%'))])]);
}
const ledText={unknown:'нет достоверного замера',good:'два белых · сигнал хороший',fair:'один белый · сигнал средний',weak:'красный · сигнал слабый',none:'красный мигает · нет связи',night:'погашены · ночной режим'};
function drops(h){if(!h||h.state!=='ok')return null;const n=h.events.filter(e=>e&&e.type==='wds-down'&&e.epoch>=h.now-3600&&e.epoch<=h.now).length;return (h.truncated||h.complete===false?'≥ ':'')+n}
function reportLabel(v,fallback){
 if(typeof v!=='string'||v.length>80||! /^[A-Za-z0-9 ._()-]+$/.test(v)||/\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(v)||/\b(?:[0-9a-f]{2}[-]){5}[0-9a-f]{2}\b/i.test(v))return fallback;
 return v;
}
function reportText(s,h){
 const l=primary(s.links),p=matchedHistory(h,l),b=s.system,v=(n,u)=>unit(n,u);
 const att=pingAttempts(h,p);
 return ['Nightfall Relay · '+new Date().toLocaleString('ru-RU'),reportLabel(b.model,'OpenWrt')+' · OpenWrt '+reportLabel(b.firmware,'?')+' · работает '+dur(b.uptime),
  l?'Связь: '+(l.status==='up'?(l.four===true?'WDS':'Wi-Fi'):'нет')+' · '+band(l.mhz)+' · канал '+v(l.channel,'')+' / '+v(l.width,'МГц'):'Связь: uplink не найден',
  l?'Сигнал '+v(l.signal,'дБм')+' · шум '+v(p&&p.noise,'дБм')+' · SNR '+v(p&&p.snr,'дБ')+' · PHY '+v(l.rxPhy,'')+' / '+v(l.txPhy,'Мбит/с'):null,
  'Шлюз: задержка '+v(p&&p.ping==='ok'?p.latency:null,'мс')+' · без ответа '+(att.length?att.filter(x=>x.ping==='loss').length+' из '+att.length:'—')+' · обрывов WDS за час '+(drops(h)??'—'),
  ...s.aps.map(a=>'Точка '+band(a.mhz)+': канал '+v(a.channel,'')+' · клиентов '+(a.stationsOk?a.clients.length:'—')),
  'Температура '+v(b.tempC,'°C')+' · свободно флеша '+v(ok(b.overlayAvailableKiB)?b.overlayAvailableKiB/1024:null,'МиБ')].filter(Boolean).join('\n');
}
function linkDiag(h,l){
 const last=matchedHistory(h,l);
 const local=last&&last.gateway;
 const attempts=local?h.samples.filter(p=>p.gateway===local&&(p.ping==='ok'||p.ping==='loss')):[];
 const lost=attempts.filter(p=>p.ping==='loss').length;
 const v=last&&last.ping==='ok'?'Есть ответ':last&&last.ping==='loss'?'Нет ответа':'Нет замера';
 const label=last&&last.ping==='ok'?'ok':last&&last.ping==='loss'?'warn':'';
 return el('div','nr-history-quality',[el('div','nr-line',[el('div','nr-titleline',[el('strong','nr-diag-title',[icon('network'),'Диагностика LAN']),hint('diag',(last?'Последний фоновый замер: '+clock.format(last.epoch*1000)+'. ':'Нет свежего фонового замера. ')+'Ответ шлюза и состояние WDS — разные показатели. Интернет не проверяется.')]),chip(v,label)]),el('dl','nr-stats',[cell('Шлюз LAN',addrMask(local)),cell('Задержка',unit(last&&last.ping==='ok'?last.latency:null,'мс')),cell('Без ответа · 1 ч',attempts.length?lost+' / '+attempts.length+' · '+unit(lost*100/attempts.length,'%'):'—'),cell('Обрывов WDS · 1 ч',drops(h)??'—'),cell('Шум uplink',unit(last&&last.noise,'дБм')),cell('SNR uplink',unit(last&&last.snr,'дБ'))])]);
}
function journal(){
 const body=el('section','nr-card nr-journal nr-map-journal');const title=el('h3','','Журнал событий');title.id='nr-journal-title';body.setAttribute('aria-labelledby',title.id);body.append(el('div','nr-journal-heading',[el('p','nr-k','Последний час'),title]));
 const help=hint('journal','События замечены между двумя замерами (раз в 30 с), поэтому время приблизительное. Неполный снимок не считается уходом устройства.');help.classList.add('nr-journal-help');help.firstChild.setAttribute('aria-label','Пояснение к журналу событий');
 const filters=el('div','nr-event-filters'),content=el('div','nr-journal-content'),stats=el('dl','nr-event-stats');body.append(help,filters,content,stats);let filter='all',latestH=null,latestS=null;
 const category=e=>['join','leave','band'].includes(e.type)?'clients':'wds';
 const buttons=['all','wds','clients'].map((key,i)=>{const b=el('button','nr-control',['Все','Связь','Клиенты'][i]);b.type='button';b.dataset.filter=key;b.onclick=()=>{filter=key;update(latestH,latestS)};filters.append(b);return b});
 function update(h,s){latestH=h;latestS=s;
  const good=h&&h.state==='ok';
  const events=good?h.events.filter(e=>e&&Number.isSafeInteger(e.epoch)&&Number.isSafeInteger(e.previousEpoch)&&e.previousEpoch<=e.epoch&&e.epoch>=h.now-3600&&e.epoch<=h.now):[];
  const names=new Map();if(s)for(const a of s.aps)for(const c of a.clients||[])if(a.stationsOk)names.set(c.mac,c);
  const title={'wds-up':'Связь с роутером восстановлена','wds-down':'Связь с роутером пропала','wds-peer':'Сменился узел или канал',join:'Новое подключение',leave:'Отключение',band:'Смена диапазона'};
  const who=e=>clientLabel(names.get(e.mac)||{mac:e.mac,name:null});
  const list=events.filter(e=>Object.hasOwn(title,e.type)).map(e=>({epoch:e.epoch,previous:e.previousEpoch,type:e.type,title:title[e.type]+(e.mac?': '+who(e):''),
   sub:e.type==='band'?band(e.from)+' → '+band(e.to):e.type==='join'&&ok(e.to)?'Диапазон '+band(e.to):e.type==='leave'&&ok(e.from)?'Диапазон '+band(e.from):''}));
  // A dip is derived from confirmed samples of the current peer only, never interpolated.
  const last=freshHistory(h);
  if(last&&last.id){const own=h.samples.filter(p=>p.id===last.id&&ok(p.signal));
   if(own.length>=10){const sorted=own.map(p=>p.signal).sort((a,b)=>a-b),median=sorted[sorted.length>>1],low=own.reduce((a,b)=>b.signal<a.signal?b:a);
    if(low.signal<=median-4)list.push({epoch:low.epoch,type:'dip',title:'Сигнал опускался до '+unit(low.signal,'дБм').replace('-','−'),sub:'Обычный уровень за период: '+unit(median,'дБм').replace('-','−')})}}
  list.sort((a,b)=>b.epoch-a.epoch);
  for(const [i,b] of buttons.entries()){const key=b.dataset.filter,n=list.filter(e=>category(e)===key).length;b.textContent=['Все','Связь · '+n,'Клиенты · '+n][i];b.setAttribute('aria-pressed',String(filter===key))}
  const attempts=good?pingAttempts(h,last).filter(x=>x.epoch>=h.now-300):[],loss=attempts.filter(x=>x.ping==='loss').length;const slots=good?h.samples.filter(x=>x.epoch>=h.now-3600).length:0;stats.replaceChildren(cell('Обрывы WDS · 1 ч',drops(h)??'—'),cell('Потери LAN · 5 мин',attempts.length?loss+' / '+attempts.length:'—'),cell('Замеры',good?slots+' / 121'+(h.complete===false||h.truncated?' · неполные':''):'—'));
  const rows=list.filter(e=>filter==='all'||category(e)===filter).map(e=>{const when=el('time','',hhmm.format(e.epoch*1000));if(e.previous)when.title='Между '+clock.format(e.previous*1000)+' и '+clock.format(e.epoch*1000);
   return el('li','nr-event '+e.type,[when,el('i','nr-event-dot'),el('div','',[el('strong','',e.title),e.sub?el('span','nr-min',e.sub):null])])});
  content.replaceChildren(...[h&&(h.truncated||h.complete===false)?el('p','nr-state','История может быть неполной.'):null,...(rows.length?[el('ul','nr-event-list',rows)]:[el('p','nr-note',good?'Подтверждённых событий нет.':historyNotice(h))])].filter(Boolean));
 }
 return {body,update};
}
function detailButton(key,open,label){const b=el("button","nr-control nr-details",[icon("info"),label||"Подробнее"]);b.type="button";b.dataset.detail=key;b.onclick=()=>open(key,b);return b}
function infoRows(links,open){if(!links.length)return [el('div','nr-empty',[glyph('wifi'),el('strong','','Беспроводной uplink не обнаружен'),el('p','nr-note','Для проводной точки доступа это нормально.')])];
 return links.map(l=>{
 const up=l.status==='up', quality=!ok(l.signal)?'Нет замера':l.signal>=-55?'Отличный':l.signal>=-67?'Хороший':l.signal>=-78?'Умеренный':'Слабый';
 const kind=l.four===true?'WDS · 4 адреса':l.four===false?'Клиент Wi‑Fi':'WDS не подтверждён';
 const endpoint=(direction,name,sub)=>el('div','nr-endpoint',[glyph('router',direction),el('div','',[el('p','nr-k',direction==='source'?'Основной роутер':'Этот ретранслятор'),el('strong','nr-h',name),el('p','nr-meta',sub)])]);
 const connector=el('div','nr-linkdots');connector.title=up?'Индикатор установленного соединения, не измерение трафика':'Нет подтверждённого соединения';
 return el('div','nr-item nr-linkitem',[
 el('div','nr-line nr-link-label',[up?null:chip(l.status==='down'?'Отключён':'Нет данных','warn'),el('div','nr-tags',[el('span','nr-tag',kind),el('span','nr-tag',band(l.mhz)),detailButton('link|'+l.ifname+'|'+(l.bssid||''),open)])]),
 el('div','nr-topology',[endpoint('source',uplinkNetwork(l),addrMask(l.bssid,'mac')),
 el('div','nr-linkway '+(up?'connected':''),[el('div','nr-signal nr-quality '+signalColor(l.signal),[icon('signal'),el('strong','',unit(l.signal,'дБм'))]),connector,el('small','',ok(l.signal)?quality+' сигнал':quality)]),
 endpoint('target','Nightfall Relay',l.ifname)]),
 el('dl','nr-stats nr-linkstats',[cell('PHY приём',el('span','nr-stat-value',[icon('arrow','rx'),unit(l.rxPhy,'Мбит/с')])),cell('PHY передача',el('span','nr-stat-value',[icon('arrow','tx'),unit(l.txPhy,'Мбит/с')])),cell('Канал / ширина',unit(l.channel,'')+' / '+unit(l.width,'МГц')),cell('Подключение',dur(l.seconds))])]);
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
   const attempts=points.filter(p=>p.epoch<=point.epoch&&p.epoch>=point.epoch-300&&p.gateway===point.gateway&&(p.ping==='ok'||p.ping==='loss'));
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
 if(!identity(l))return l?.status==='down'?'Нет подключения':'Нет данных о сети';
 return l.ssid?'SSID: '+named('ssid',l.ssid):'SSID скрыт';
}
// Geometry is measured from the real rendered endpoints. Each path starts
// just outside the repeater illustration/node and ends at the relevant card edge.
function branchGeometry(topology){
 const overlay=topology?.querySelector('.nr-map-branches'),relay=topology?.querySelector('.nr-map-node.relay');if(!overlay||!relay)return;
 const box=topology.getBoundingClientRect(),art=relay.querySelector('.nr-map-art').getBoundingClientRect(),node=relay.getBoundingClientRect();if(!box.width||!box.height)return;
 overlay.setAttribute('viewBox','0 0 '+box.width+' '+box.height);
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
const bandRateText=v=>ok(v)?v>0&&v<.01?'<0,01':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(v):'—';
function networkMap(s,l,r,bandRates,open,selectBand){
 const known=!!identity(l),rx=known?r.rx:null,tx=known?r.tx:null;
 const endpoint=(kind,title,sub)=>el('div','nr-map-node '+kind,[hardware(kind),el('strong','',title),el('span','nr-min',sub)]);
 const kind=l?.four===true?'WDS · 4 адреса':l?.four===false?'Wi-Fi uplink':'WDS не подтверждён';
 const flow=el(l?'button':'div','nr-linkway nr-map-flow '+(known?'connected':'')+(ok(rx)&&rx>0?' flow-rx':'')+(ok(tx)&&tx>0?' flow-tx':''),
  [el('strong','',(l?.four===true?'WDS':l?.four===false?'Wi-Fi':'Связь')+(l&&ok(l.mhz)?' • '+band(l.mhz):'')),el('span','nr-linkdots',[el('span','nr-flow-arrow rx'),el('span','nr-flow-arrow tx')]),el('small','',known?'Канал '+unit(l.channel,''):l?.status==='down'?'Отключён':'Нет подтверждения'),l?el('span','nr-map-more','Подробнее ›'):null]);
 if(l){flow.type='button';flow.dataset.detail='link|'+l.ifname+'|'+(l.bssid||'');flow.setAttribute('aria-label','Подробнее о магистрали');flow.onclick=()=>open(flow.dataset.detail,flow)}
 const lines=flow.querySelector('.nr-linkdots');lines.title='RX/TX — изменение счётчиков uplink за интервал, а не PHY или скорость интернета.';
 const metric=(label,v,tone)=>el('span','nr-flow-metric '+tone,[icon('arrow',tone),label+' ',el('strong','',unit(v,'Мбит/с'))]);
 const branches=el('div','nr-map-bands',[el('span','nr-k','Клиенты Wi-Fi · Мбит/с')]);
 const keys=['2.4','5','6','other','unknown'].filter(k=>s.aps.some(a=>radioBand(a)===k));
 for(const k of keys){
  const aps=s.aps.filter(a=>radioBand(a)===k);
  // These are associations, not a deduplicated person/device count.
  const n=aps.reduce((n,a)=>n+(a.stationsOk?a.clients.length:0),0),partial=!s.wirelessOk||aps.some(a=>!a.stationsOk||a.limited);
  const label=partial?(n?'≥ '+n:'—'):String(n),b=el('button','nr-map-band '+bandTone(aps[0]),[icon('wifi'),el('span','',bandLabels[k]),el('span','nr-band-rates',[el('span','nr-band-rate rx','↓ '+bandRateText(bandRates[k]?.rx)),el('span','nr-band-rate tx','↑ '+bandRateText(bandRates[k]?.tx))]),el('strong','',label),icon('arrow','next')]);
  b.type='button';b.dataset.mapBand=k;b.setAttribute('aria-label','Показать клиентов: '+bandLabels[k]);const rateDescription='RX от клиентов: '+bandRateText(bandRates[k]?.rx)+' Мбит/с; TX к клиентам: '+bandRateText(bandRates[k]?.tx)+' Мбит/с';b.title=(partial?'Неполные данные о подключениях':'Количество подключений к этому ретранслятору')+' · '+rateDescription;b.setAttribute('aria-description',rateDescription);b.setAttribute('aria-haspopup','dialog');b.onclick=()=>selectBand(k,b);branches.append(b)
 }
 if(!keys.length)branches.append(el('span','nr-min',s.wirelessOk?'Точки доступа не обнаружены':'Нет данных о точках доступа'));
 const overlay=sv('svg',{class:'nr-map-branches','aria-hidden':'true',focusable:'false',preserveAspectRatio:'none'});
 for(const k of keys){const state=bandRates[k],g=sv('g',{class:'nr-map-branch'+(known&&state?.rx>0?' flow-rx':'')+(known&&state?.tx>0?' flow-tx':''),'data-band':k});
  g.append(sv('path',{class:'nr-branch-line','data-band':k}),sv('path',{class:'nr-branch-pulse rx',pathLength:100}),sv('path',{class:'nr-branch-pulse tx',pathLength:100}));overlay.append(g)}
 if(keys.length)branches.append(el('span','nr-band-rate-key','↓ От клиентов · ↑ К клиентам'));branches.dataset.bandCount=String(keys.length);
 const topology=el('div','nr-map',[endpoint('router','Основной роутер',uplinkNetwork(l)),flow,endpoint('relay',(s.system.model||'OpenWrt').replace(/^Cudy\s+/,''),'Ретранслятор'),el('span','nr-map-fork'),branches,overlay]);
 return el('div','nr-map-area',[topology,el('div','nr-map-caption',[el('span','nr-min nr-traffic-label','Трафик ретранслятора'),metric('Приём',rx,'rx'),metric('Передача',tx,'tx')])]);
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
 text(flow.querySelector(':scope > strong'),(l?.four===true?'WDS':l?.four===false?'Wi-Fi':'Связь')+(l&&ok(l.mhz)?' • '+band(l.mhz):''));
 text(flow.querySelector(':scope > small'),known?'Канал '+unit(l.channel,''):l?.status==='down'?'Отключён':'Нет подтверждения');
 text(topology.querySelector('.nr-map-node.router>.nr-min'),uplinkNetwork(l));
 text(topology.querySelector('.nr-map-node.relay>strong'),(s.system.model||'OpenWrt').replace(/^Cudy\s+/,''));
 for(const [i,b] of buttons.entries()){const key=keys[i],aps=s.aps.filter(a=>radioBand(a)===key),n=aps.reduce((n,a)=>n+(a.stationsOk?a.clients.length:0),0),partial=!s.wirelessOk||aps.some(a=>!a.stationsOk||a.limited),state=bandRates[key];
  attr(b,'class','nr-map-band '+bandTone(aps[0]));text(b.querySelector(':scope > strong'),partial?(n?'≥ '+n:'—'):String(n));text(b.querySelector('.nr-band-rate.rx'),'↓ '+bandRateText(state?.rx));text(b.querySelector('.nr-band-rate.tx'),'↑ '+bandRateText(state?.tx));
  const desc='RX от клиентов: '+bandRateText(state?.rx)+' Мбит/с; TX к клиентам: '+bandRateText(state?.tx)+' Мбит/с';attr(b,'aria-description',desc);attr(b,'title',(partial?'Неполные данные о подключениях':'Количество подключений к этому ретранслятору')+' · '+desc);
  const g=topology.querySelectorAll('.nr-map-branch')[i];if(g)attr(g,'class','nr-map-branch'+(known&&state?.rx>0?' flow-rx':'')+(known&&state?.tx>0?' flow-tx':''));
 }
 if(!keys.length)text(topology.querySelector('.nr-map-bands>.nr-min'),s.wirelessOk?'Точки доступа не обнаружены':'Нет данных о точках доступа');
 text(area.querySelector('.nr-flow-metric.rx strong'),unit(rx,'Мбит/с'));text(area.querySelector('.nr-flow-metric.tx strong'),unit(tx,'Мбит/с'));
 return true;
}

function signalColor(n){return !ok(n)?'':n>=-67?'good':n>=-78?'fair':'weak'}
function signalBars(n){const k=!ok(n)?0:n>=-55?4:n>=-67?3:n>=-78?2:1;
 return el('span','nr-signal '+signalColor(n),[el('span','nr-bars',Array.from({length:4},(_,i)=>el('i',i<k?'on':''))),el('strong','',unit(n,'дБм'))]);}
function radioBand(a){const f=a.mhz;if(!ok(f))return 'unknown';if(f>=2400&&f<2500)return '2.4';if(f>=4900&&f<5925)return '5';if(f>=5925&&f<=7125)return '6';return 'other'}
const bandLabels={'all':'Все','2.4':'2,4 ГГц','5':'5 ГГц','6':'6 ГГц','other':'Другой','unknown':'Не определён'};
function bandTone(a){return radioBand(a)==='2.4'?'purple':radioBand(a)==='6'?'teal':'blue'}
function associationRow(c,a,open){const tone=bandTone(a),info=clientName(c),label=clientLabel(c),avatar=el('span','nr-avatar '+tone,privacyMode==='screenshot'||!info.name?icon('device'):Array.from(label)[0].toUpperCase());
 const row=el('button','nr-row nr-row-button nr-shared-row',[
 el('div','nr-client',[avatar,el('div','',[el('strong','',label),info.name&&privacyMode!=='screenshot'?el('span','nr-meta',addrMask(c.mac,'mac')):null,privacyMode!=='screenshot'?el('span','nr-source-badge '+info.source,shortSource[info.source]):null])]),
 el('div','nr-client-band',el('span','nr-bandbadge '+tone,band(a.mhz))),
 el('div','nr-client-signal',signalBars(c.signal)),
 el('div','nr-client-speed',[el('span','',[icon('arrow','rx'),unit(c.rxPhy,'')]),el('span','',[icon('arrow','tx'),unit(c.txPhy,'')]),el('small','nr-min','Мбит/с')]),
 el('div','nr-client-time',[el('span','nr-time-label','Подключено'),el('strong','',dur(c.seconds))]),icon('arrow','nr-chevron')]);
 row.type='button';row.dataset.detail='client|'+a.ifname+'|'+c.mac;row.setAttribute('aria-label','Подробнее: '+label);row.onclick=()=>open(row.dataset.detail,row);return row;}
// Update the same association button and its existing leaf nodes while its identity is stable.
// This keeps pointer targets, focus and scroll intact across live samples.
function updateAssociationRow(row,c,a){
 const info=clientName(c),label=clientLabel(c),tone=bandTone(a),avatar=row.querySelector('.nr-avatar'),identity=row.querySelector('.nr-client>div');
 const text=(n,v)=>{const value=mask(String(v));if(n.textContent!==value)n.textContent=value};
 const attr=(n,k,v)=>{if(n.getAttribute(k)!==v)n.setAttribute(k,v)};
 attr(row,'aria-label','Подробнее: '+label);attr(avatar,'class','nr-avatar '+tone);
 if(privacyMode==='screenshot'||!info.name){if(!avatar.querySelector('svg'))avatar.replaceChildren(icon('device'))}else text(avatar,Array.from(label)[0].toUpperCase());
 text(identity.querySelector('strong'),label);
 let mac=identity.querySelector('.nr-meta'),source=identity.querySelector('.nr-source-badge');
 if(info.name&&privacyMode!=='screenshot'){if(!mac){mac=el('span','nr-meta');identity.insertBefore(mac,source)}text(mac,addrMask(c.mac,'mac'))}else mac?.remove();
 if(privacyMode!=='screenshot'){if(!source){source=el('span','nr-source-badge');identity.append(source)}attr(source,'class','nr-source-badge '+info.source);text(source,shortSource[info.source])}else source?.remove();
 const badge=row.querySelector('.nr-bandbadge');attr(badge,'class','nr-bandbadge '+tone);text(badge,band(a.mhz));
 const signal=row.querySelector('.nr-client-signal .nr-signal'),bars=signal.querySelectorAll('.nr-bars i'),k=!ok(c.signal)?0:c.signal>=-55?4:c.signal>=-67?3:c.signal>=-78?2:1;
 attr(signal,'class','nr-signal '+signalColor(c.signal));bars.forEach((b,i)=>b.classList.toggle('on',i<k));text(signal.querySelector('strong'),unit(c.signal,'дБм'));
 const speeds=row.querySelectorAll('.nr-client-speed>span');for(const [i,v] of [c.rxPhy,c.txPhy].entries()){const value=unit(v,'');if(speeds[i].lastChild?.nodeType===Node.TEXT_NODE){if(speeds[i].lastChild.nodeValue!==value)speeds[i].lastChild.nodeValue=value}else speeds[i].append(document.createTextNode(value))}
 text(row.querySelector('.nr-client-time>strong'),dur(c.seconds));
}
function patchAssociationRows(list,entries){const buttons=[...list.children];if(buttons.length!==entries.length||buttons.some((b,i)=>b.dataset.detail!=='client|'+entries[i].a.ifname+'|'+entries[i].c.mac))return false;entries.forEach(({a,c},i)=>updateAssociationRow(buttons[i],c,a));return true;}

function radioCards(aps,h){
 if(!aps.length)return [el('div','nr-card nr-empty',[glyph('wifi'),el('strong','','Локальные точки доступа не обнаружены.')])];
 return aps.slice().sort((a,b)=>(a.mhz||Infinity)-(b.mhz||Infinity)||a.ifname.localeCompare(b.ifname)).map(a=>{
 const active=a.stationsOk&&ok(a.mhz),tone=bandTone(a),count=a.stationsOk?String(a.clients.length)+(a.limited?'+':''):'—';
 const name=el('strong','',a.ssid?named('ssid',a.ssid):'Без имени');name.title=a.ssid?named('ssid',a.ssid):'Без имени';
 return el('section','nr-card nr-radio nr-radio-summary '+tone,[
 el('div','nr-radiohead',[glyph('wifi',tone),el('div','nr-radio-title',[el('p','nr-k','Точка доступа'),el('strong','nr-radio-band',band(a.mhz))]),el('div','nr-radio-count',[el('strong','',count),el('small','','Клиенты')])]),
 el('div','nr-line nr-apname',[name,chip(!a.stationsOk?'Нет данных':active?'Активна':'Неактивна',active?'ok':'warn')]),
 el('div','nr-radio-meta',[el('span','nr-tag','Канал '+unit(a.channel,'')),el('span','nr-tag',unit(a.width,'МГц')),el('span','nr-tag',unit(a.mhz,'МГц'))]),
 radioDiag(a,h),el('p','nr-meta',a.ifname+(a.bssid?' · '+addrMask(a.bssid,'mac'):''))]);});
}
function wifiList(count,open){
 const radio=el('div','nr-radio-grid');
 const filters=el('div','nr-filters');filters.setAttribute('role','group');filters.setAttribute('aria-label','Диапазон клиентов');
 const head=el('div','nr-list-head',[el('div','nr-list-title',[glyph('device'),el('div','',[el('h3','','Подключённые устройства'),el('p','nr-min','Нажмите на строку для подробностей')])]),filters]);
 const columns=el('div','nr-list-columns',['Устройство','Диапазон','Сигнал','PHY RX / TX','Подключено',''].map(x=>el('span','',x)));columns.setAttribute('aria-hidden','true');
 const rows=el('div','nr-list-rows'), pageInfo=el('span','nr-page-info'), previous=el('button','nr-control nr-page-btn',[icon('arrow','nr-prev'),'Назад']), next=el('button','nr-control nr-page-btn',['Далее',icon('arrow')]);
 previous.type=next.type='button';previous.dataset.listKey='prev';next.dataset.listKey='next';
 previous.setAttribute('aria-label','Предыдущая страница клиентов');next.setAttribute('aria-label','Следующая страница клиентов');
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
  count.textContent='Устройств: '+(incomplete&&!unique?'—':(incomplete?'≥ ':'')+unique)+(incomplete?' · неполные данные':'');
  filters.replaceChildren(...available.map(key=>{
   const n=key==='all'?all.length:all.filter(x=>x.key===key).length;
   const bandAP=key==='all'?aps:aps.filter(a=>radioBand(a)===key);
   const partial=!snapshot||!snapshot.wirelessOk||bandAP.some(a=>!a.stationsOk||a.limited);
   const b=el('button','nr-filter',[el('span','',bandLabels[key]),el('span','nr-filter-count',partial?(n?'≥'+n:'—'):n)]);
   b.type='button';b.dataset.listKey='filter-'+key;b.setAttribute('aria-pressed',String(selected===key));b.setAttribute('aria-label','Фильтр: '+bandLabels[key]);b.onclick=()=>{selected=key;page=0;redraw(true)};return b;
  }));
  const shown=all.filter(x=>selected==='all'||x.key===selected),pages=Math.max(1,Math.ceil(shown.length/pageSize));page=Math.max(0,Math.min(page,pages-1));
  columns.hidden=!shown.length;
  if(!shown.length||!patchAssociationRows(rows,shown.slice(page*pageSize,(page+1)*pageSize)))rows.replaceChildren(...(shown.length?shown.slice(page*pageSize,(page+1)*pageSize).map(x=>associationRow(x.c,x.a,open)):[el('div','nr-empty nr-empty-small nr-list-empty',[glyph('device'),el('div','',[el('strong','',incomplete?'Нет подтверждённых клиентов':'Нет подключённых клиентов'),el('p','nr-min',selected==='all'?(incomplete?'Часть данных недоступна.':'Активные точки доступа пока без клиентов.'):'В выбранном диапазоне')])])]));
  pager.hidden=shown.length<=pageSize;
  pageInfo.textContent=shown.length?(page*pageSize+1)+'–'+Math.min((page+1)*pageSize,shown.length)+' из '+shown.length+' · стр. '+(page+1)+' / '+pages:'Нет подключений';
  previous.disabled=page===0;next.disabled=page===pages-1;
  warning.hidden=!incomplete&&unique===all.length;warning.textContent=[incomplete?'Не все данные доступны; показаны только подтверждённые подключения.':'',unique!==all.length?'Устройство может быть видно на нескольких точках доступа: строки отражают подключения.':''].filter(Boolean).join(' ');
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
 const off=v==='off';return {known:!!valid||off,enabled:!!valid,period:valid?hour(m[1])+'–'+hour(m[2]):off?'Выключен':'Не настроен / нет данных',time:routerTime(b)};
}
function historyUsage(b){const limit=Number.isSafeInteger(b?.historyLimitBytes)&&b.historyLimitBytes>0?b.historyLimitBytes:null,bytes=Number.isSafeInteger(b?.historyBytes)&&b.historyBytes>=0&&limit!==null&&b.historyBytes<=limit?b.historyBytes:null;
 return {bytes,limit,text:unit(bytes===null?null:bytes/1024,'КиБ')+' / '+unit(limit===null?null:limit/1024,'КиБ'),percent:pct(bytes,limit)};
}
function historyInfo(b){const h=historyUsage(b);return meter('История в RAM',h.text,'До 1 часа · замер раз в 30 с · без записи истории во flash',h.percent,'ram','purple')}
function systemMetrics(b,c){const ram=ok(b.memKiB)&&ok(b.availableKiB)?b.memKiB-b.availableKiB:null, disk=ok(b.overlayKiB)&&ok(b.overlayAvailableKiB)?b.overlayKiB-b.overlayAvailableKiB:null;
 return [meter('Процессор',unit(c,'%'),'Загрузка между замерами',c,'cpu','blue'),meter('Память',unit(ok(ram)?ram/1024:null,'МиБ')+(ok(ram)?' занято':''),'Доступно '+unit(ok(b.availableKiB)?b.availableKiB/1024:null,'МиБ')+' / '+unit(ok(b.memKiB)?b.memKiB/1024:null,'МиБ'),pct(ram,b.memKiB),'ram','purple'),meter('Температура',unit(b.tempC,'°C'),b.sensor||'Датчик не определён',null,'temp','orange'),meter('Хранилище',unit(ok(b.overlayAvailableKiB)?b.overlayAvailableKiB/1024:null,'МиБ')+' своб.',unit(ok(b.overlayKiB)?b.overlayKiB/1024:null,'МиБ')+' overlay всего',pct(disk,b.overlayKiB),'disk','teal'),historyInfo(b)];}
function networkInfo(n,b){
 if(!n)return [el('p','nr-note','Интерфейс LAN не обнаружен.'),el('p','nr-note','IPv4-маршрут по умолчанию: '+(b.ipv4Default===true?'есть':b.ipv4Default===false?'нет':'неизвестно'))];
 const addr=(v)=>Array.isArray(v)&&v.length?v.map(x=>el('span','nr-address',addrMask(x))):'—';
 const mode=x=>({server:'Сервер',relay:'Relay',hybrid:'Hybrid',disabled:'Отключено'})[x]||'—';
 const d=n.dhcp==='disabled'?'Отключён в LAN':n.dhcp==='configured'?'Настроен в LAN':'Не подтверждён';
 return [el('div','nr-line',[el('div','nr-titleline',[el('strong','nr-h',n.device),hint('lan-route','IPv4-маршрут по умолчанию: '+(b.ipv4Default===true?'есть':b.ipv4Default===false?'нет':'неизвестно')+'. Интернет не проверялся.')]),chip(n.state==='up'?'Активен':n.state==='down'?'Неактивен':'Состояние не определено',n.state==='up'?'ok':'warn')]),
 el('p','nr-min',n.bridge?'Мост LAN'+(ok(n.ports)?' · портов: '+n.ports:''):'Интерфейс LAN'),el('dl','nr-stats nr-network-stats',[cell('IPv4',addr(n.ipv4)),cell('IPv6',addr(n.ipv6)),cell('Шлюз LAN (IPv4)',addrMask(n.gateway4)),cell('MAC интерфейса',addrMask(n.mac,'mac')),cell('DHCPv4',d),...(n.dhcp==='configured'?[cell('Локальные IPv4-аренды',unit(n.leases4,''))]:[]),...(n.dhcp6?[cell('DHCPv6',mode(n.dhcp6))]:[]),...(n.ra?[cell('RA',mode(n.ra))]:[])]),...(n.dhcp==='disabled'?[el('p','nr-note','DHCP на LAN выключен. Аренды выдаёт другое устройство; смотрите их на основном роутере.')]:[])];
}
function chart(suffix='main',client=false,link=false){
 const sel=choose(client?'Показатель графика клиента':'Показатель графика',[['signal','Сигнал'],['phy','PHY RX / TX'],...(link?[['latency','Задержка LAN']]:[]),...(!client?[['latency','Задержка LAN'],['snr','SNR'],['traffic','Трафик RX / TX'],['rx','Приём'],['tx','Передача']]:[])]);
 const range=choose(client?'Период графика клиента':'Период графика',[['5','5 мин'],['15','15 мин'],['60','1 час']]);
 range.value='60';let userRange=false;
 function segmented(select,cl,entries){const box=el('div',cl,entries.map(([v,t])=>{const b=el('button','',t);b.type='button';b.dataset.value=v;b.onclick=()=>{if(b.disabled)return;select.value=v;if(select===range)userRange=true;select.onchange()};return b}));box.setAttribute('role','group');box.setAttribute('aria-label',select.getAttribute('aria-label'));return box}
 const ranges=segmented(range,'nr-segments',[['5','5 мин'],['15','15 мин'],['60','1 час']]);
 const tabs=segmented(sel,'nr-tabs',[['signal','Сигнал'],...(!client||link?[['latency','Пинг']]:[]),['phy','PHY'],...(!client?[['snr','SNR'],['traffic','Трафик']]:[])]);
 const sync=()=>{for(const [box,select] of [[ranges,range],[tabs,sel]])for(const b of box.children){b.setAttribute('aria-pressed',String(b.dataset.value===select.value));b.disabled=select===range&&range.disabled}};
 const marker=el('div','nr-marker',[el('i','nr-marker-line'),el('i','nr-marker-dot'),el('span','nr-marker-label',[el('span',''),el('strong','')])]);marker.hidden=true;marker.setAttribute('aria-hidden','true');
 const axes=el('div','nr-axis'),legend=el('div','nr-chart-legend'),tip=el('div','nr-tip','Ожидание первого замера'),live=[],labels=el('div','nr-charttime'),source=el('span','','');
 const svg=sv('svg',{class:'nr-plot',viewBox:'0 0 300 100',preserveAspectRatio:'none',tabindex:'0',role:'img','aria-label':'История линии связи; стрелки влево и вправо выбирают замер'});
 const defs=sv('defs',{});for(const [id,color] of [['nr-chart-area-'+suffix,'var(--acc)'],['nr-chart-tx-area-'+suffix,'var(--violet)']]){
  const g=sv('linearGradient',{id,x1:'0%',x2:'0%',y1:'0%',y2:'100%'});for(const [off,op] of [['0%','.25'],['100%','0']])g.append(sv('stop',{offset:off,'stop-color':color,'stop-opacity':op}));defs.append(g);}
 svg.append(defs);
 for(let i=0;i<3;i++)svg.append(sv('line',{class:'grid',x1:0,x2:300,y1:i*50,y2:i*50}));
 const layer=sv('g',{});svg.append(layer);
 const summary=el('div','nr-chart-summary'),filled=el('span','nr-min nr-history-fill');
 const title=el('div','nr-chart-title',[el('p','nr-k',client&&!link?'Подключение':'Магистраль'),el('h3','','История связи')]);
 const timeline=client&&!link?el('section','nr-client-timeline'):null;
 const body=el('div','nr-chart',[el('div','nr-chart-head',[title,ranges]),tabs,el('div','nr-chartframe',[axes,el('div','nr-plotbox',[svg,marker])]),labels,
  el('div','nr-chart-keys',[legend,el('span','nr-key mean',[el('i',''),'Среднее']),el('span','nr-key gap',[el('i',''),'Нет замера'])]),el('div','nr-chart-foot',[summary,tip,el('p','nr-min',[source,' ',filled])])]);
 let selected=null,now=0,history=[],saved=null,span=300000,largeChoice='5',timelineSaved=null,timelineRange=null;const hiddenCurves=new Set();
 function draw(){


  const mode=sel.value,keys=mode==='signal'?['signal']:mode==='phy'?['rxPhy','txPhy']:mode==='traffic'?['rx','tx']:[mode], sig=mode==='signal', snrMode=mode==='snr',latency=mode==='latency',label=sig?'дБм':snrMode?'дБ':latency?'мс':'Мбит/с', traffic=['traffic','rx','tx'].includes(mode);
  if(!userRange&&!range.disabled&&range.value==='60'&&!(saved&&saved.state==='ok'&&saved.samples.length))range.value='5';
  else if(!userRange&&!range.disabled&&saved&&saved.state==='ok'&&saved.samples.length)range.value='60';
  sync();
  if(timeline&&(timelineSaved!==saved||timelineRange!==range.value)){timelineSaved=saved;timelineRange=range.value;const minutes=Number(range.value),n=saved&&saved.state==='ok'?saved.now:null,points=n?saved.samples.filter(p=>p.epoch>=n-minutes*60&&p.epoch<=n):[],slots=new Map(),add=points.forEach(p=>{const k=Math.floor((n-p.epoch)/30);slots.set(k,slots.has(k)?null:p)}),cells=Array.from({length:minutes*2+1},(_,i)=>{const p=slots.get(minutes*2-i),key=p?.id&&ok(p.freq)?radioBand({mhz:p.freq}):'unknown';const item=el('span','nr-timeline-cell '+key.replace('.','-'));item.title=p?hhmm.format(p.epoch*1000)+' · '+(key==='unknown'?'Нет замера':band(p.freq)):'Нет замера';return item});const transitions=[];for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i];if(a.id&&b.id&&ok(a.freq)&&ok(b.freq)&&radioBand({mhz:a.freq})!==radioBand({mhz:b.freq})&&b.epoch-a.epoch<=45&&b.reason==='normal')transitions.push(el('li','',hhmm.format(b.epoch*1000)+' · '+band(a.freq)+' → '+band(b.freq)))}timeline.replaceChildren(el('h3','','История подключений'),el('div','nr-timeline-scroll',el('div','nr-timeline-track',cells)),el('p','nr-min',minutes+' мин назад · Сейчас · Нет замера ≠ обрыв'),el('div','nr-timeline-keys',[chip('2,4 ГГц',''),chip('5 ГГц',''),chip('6 ГГц',''),chip('Нет замера','')]),el('ul','nr-timeline-events',transitions.slice(-8).reverse()));}
  const minutes=traffic?5:Number(range.value);span=minutes*60000;
  const background=!traffic&&saved&&saved.state==='ok'&&saved.samples.length>0;
  const latestLive=live[live.length-1],peer=latestLive&&latestLive.id;
  const usable=p=>!!p&&!!p.id&&keys.some(k=>ok(p[k]))&&(!latency||p.ping==='ok');
  const persisted=background&&!!freshHistory(saved)&&saved.samples.some(p=>usable(p)&&p.epoch*1000>=saved.now*1000-span&&(!peer||p.id===peer));
  // No stitching of router timestamps and browser timestamps. A 5-minute
  // live fallback is selected only when the current identity has no usable
  // background samples. Gateway/SNR and long periods remain RAM-only.
  const backgroundOnly=!traffic&&(persisted||minutes>5||snrMode||latency);
  now=backgroundOnly?(saved&&Number.isSafeInteger(saved.now)?saved.now*1000:0):(latestLive?latestLive.wall:0);
  history=backgroundOnly?(background?saved.samples.map(p=>({...p,wall:p.epoch*1000})).filter(p=>p.wall>=now-span):[]):live.filter(p=>p.wall>=now-span);
  if(latency)history=history.map(p=>p.ping==='ok'&&p.gateway&&ok(p.latency)?{...p,id:(p.id||'gateway')+'|'+p.gateway}:{...p,id:null,latency:null});
  const gapLimit=backgroundOnly?75000:15000;
  labels.replaceChildren(...Array.from({length:5},(_,i)=>el('span','',now?hhmm.format(now-span+span*i/4):'—')));
  source.textContent=backgroundOnly?'Фоновые замеры · 30 с · RAM · '+minutes+' мин':traffic?'Только трафик открытой страницы · 5 мин':'Живые замеры открытой страницы · 5 мин';
  if(!traffic&&!persisted&&minutes===5)source.textContent+=' · '+historyNotice(saved);if(backgroundOnly&&background&&!freshHistory(saved))source.textContent+=' · последний фоновой замер устарел';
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
  const stats=keys.map(k=>{const a=history.filter(p=>p.id&&ok(p[k])).map(p=>p[k]);return el('span','nr-min',[el('strong','',k==='signal'?'RSSI':k==='snr'?'SNR':k==='latency'?'LAN':k.startsWith('tx')?'TX':'RX'),' · Мин '+unit(a.length?Math.min(...a):null,label)+' · Сред '+unit(a.length?a.reduce((s,v)=>s+v,0)/a.length:null,label)+' · Макс '+unit(a.length?Math.max(...a):null,label)])});
  summary.replaceChildren(...stats);filled.textContent=background?'История '+saved.samples.length+' / 121 срезов'+(backgroundOnly&&!client&&saved.events?.some(e=>['wds-down','wds-up','wds-peer'].includes(e.type))?' · метки разрыва/восстановления/смены':''):'';
  if(backgroundOnly&&!client&&saved&&Array.isArray(saved.events))for(const e of saved.events){if(!Number.isSafeInteger(e.epoch)||e.epoch*1000<now-span||e.epoch*1000>now||!['wds-down','wds-up','wds-peer'].includes(e.type))continue;const pos=x({wall:e.epoch*1000}),ln=sv('line',{x1:pos,x2:pos,y1:0,y2:100,class:'nr-event-marker '+e.type});const label=sv('title',{});label.textContent=(e.type==='wds-down'?'Обнаружен разрыв WDS':e.type==='wds-up'?'WDS восстановлено':'Смена узла/канала')+' · '+clock.format(e.epoch*1000)+' (наблюдение)';ln.append(label);layer.append(ln)}
  axes.replaceChildren(...Array.from({length:3},(_,i)=>el('span','',unit(Math.round((max-(max-min)*i/2)*10)/10,'').replace('-','−'))));
  const candidate=selected==null?history[history.length-1]:history.find(p=>p.wall===selected);
  const active=candidate&&candidate.id?candidate:null;
  function color(k){return k.startsWith('tx')?'tx':'rx'}
  function display(k){return k==='signal'?'Сигнал':k==='snr'?'SNR':k==='latency'?'Задержка LAN':k.startsWith('tx')?'Передача':'Приём'}
  const activeLegend=document.activeElement?.dataset?.series;
  legend.replaceChildren(...keys.map(k=>{const b=el('button','nr-legend-entry',[el('i','nr-dot '+color(k)),el('span','',display(k)),el('strong','',unit(active&&active[k],label))]);b.type='button';b.dataset.series=k;b.setAttribute('aria-pressed',String(!hiddenCurves.has(k)));b.setAttribute('aria-label','Линия: '+display(k));b.onclick=()=>{hiddenCurves.has(k)?hiddenCurves.delete(k):hiddenCurves.add(k);draw()};return b}));
  if(activeLegend)Array.from(legend.children).find(b=>b.dataset.series===activeLegend)?.focus({preventScroll:true});
  for(const k of keys){if(hiddenCurves.has(k))continue;let seg=[],last=null;const tone=color(k);
   function flush(){if(!seg.length)return;const d=seg.map((p,i)=>(i?'L':'M')+x(p).toFixed(1)+' '+y(p,k).toFixed(1)).join('');
    if(seg.length>1){layer.append(sv('path',{d:d+'L'+x(seg[seg.length-1]).toFixed(1)+' 100L'+x(seg[0]).toFixed(1)+' 100Z',fill:tone==='tx'?'url(#nr-chart-tx-area-'+suffix+')':'url(#nr-chart-area-'+suffix+')'}),sv('path',{d,class:'curve '+tone}));}
    else layer.append(sv('circle',{cx:x(seg[0]),cy:y(seg[0],k),r:2,class:tone}));seg=[];}
   for(const p of history){if(!ok(p[k])||!p.id||p.gap||last&&(p.wall-last.wall>gapLimit||last.id!==p.id||p.wall<=last.wall))flush();if(ok(p[k])&&p.id)seg.push(p);last=p;}flush();
  }
  const has=active&&keys.some(k=>ok(active[k]));
  const reasonText={clock:'Скачок часов',disconnect:'Разрыв соединения','no-wds':'WDS не подтверждён',interval:'Пауза между замерами',restart:'Перезапуск сборщика',invalid:'Некорректный замер'};
  const gapNote=candidate?(candidate.state==='down'?'Соединение отсутствовало':reasonText[candidate.reason]||'Нет подтверждённой величины'):null;
  tip.textContent=has?clock.format(active.wall)+(sig?' · Сигнал':mode==='phy'?' · PHY радиолинии':latency?' · Шлюз LAN':snrMode?' · SNR':' · Скорость данных')+(active.gap?' · новый сегмент':''):(candidate?clock.format(candidate.wall)+' · '+gapNote:backgroundOnly?historyNotice(saved):'Замера нет')+'. Пропуски не заполняются.';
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
 sel.onchange=()=>{const traffic=['traffic','rx','tx'].includes(sel.value);if(traffic&&!range.disabled){largeChoice=range.value;range.disabled=true;range.value='5'}else if(!traffic&&range.disabled)range.value=largeChoice;range.disabled=traffic;selected=null;hiddenCurves.clear();draw()};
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
 const dialog=el('dialog','nr-dialog'), frame=el('div','nr-dialog-frame'), title=el('h2','', 'Подробности');title.id='nr-dialog-title';
 dialog.id='nr-detail-dialog';
 const close=el('button','nr-control nr-close','×');close.type='button';close.setAttribute('aria-label','Закрыть окно');
 const back=el('button','nr-control nr-band-back','Назад к списку');back.type='button';back.hidden=true;
 const content=el('div','nr-dialog-content'), chartBox=el('div','nr-dialog-chart');
 const input=el('input','nr-control');input.maxLength=40;input.placeholder='Например, Телевизор';input.setAttribute('aria-label','Своё имя устройства');
 const renameButton=el('button','nr-control','Сохранить имя'),renameStatus=el('p','nr-note nr-rename-status','');renameStatus.setAttribute('role','status');
 const form=el('form','nr-line nr-rename',[input,renameButton,renameStatus]);let renaming=false;
 function renameAccess(){input.disabled=renameButton.disabled=!nameWriteAllowed||renaming;}
 form.onsubmit=async e=>{e.preventDefault();if(!selected||!selected.startsWith('client|')||!nameWriteAllowed||renaming||privacyMode!=='none')return;
  const key=selected,mac=selected.split('|')[2],v=input.value.trim();if(!goodName(v)){renameStatus.textContent='Имя должно содержать до 40 символов без управляющих знаков.';return}
  renaming=true;renameAccess();let result=false;try{result=await renamed(mac,v)}catch(_){}renaming=false;renameAccess();
  if(selected===key&&dialog.open){renameStatus.textContent=result?(v?'Имя сохранено на ретрансляторе.':'Своё имя удалено.'):'Не удалось сохранить имя. Проверьте права доступа и повторите.';renameButton.focus({preventScroll:true})}
 };
 const subtitle=el('p','nr-dialog-sub','');dialog.setAttribute('aria-labelledby',title.id);frame.append(el('div','nr-dialog-head',[el('p','nr-k nr-kicker','Nightfall · Подробнее'),back,close]),el('div','nr-dialog-title',[title,subtitle]),form,content,chartBox);dialog.append(frame);root.append(dialog);
 const freshness=el('p','nr-state','Нет свежих данных. Ожидаем следующий снимок.');freshness.setAttribute('role','status');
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
 function update(s,wall,gap,record,linkRates){latest=s;latestWall=wall;if(record)latestRates=linkRates||null;if(section==='band'&&dialog.open){renderBand();return}if(section&&dialog.open){freshness.hidden=!!s;return}if(!selected||!dialog.open)return;const m=find(s,selected);
  if(!m){title.textContent='Подключение не подтверждено';subtitle.textContent='';content.replaceChildren(el('p','nr-state','Объект больше не представлен в свежем снимке.'));if(dgraph&&record)dgraph.add({wall,id:null,gap:true});return;}
  const data=m.type==='client'?m.c:m.l, a=m.type==='client'?m.a:null;
  const info=a?clientName(data):null;
  const currentRates=!a&&s&&identity(data)&&identity(data)===identity(primary(s.links))&&latestRates?latestRates:{rx:null,tx:null};
  const rawHistory=freshHistory(saved), p=a?(rawHistory&&rawHistory.id===a.ifname+'|'+data.mac+'|'+a.mhz?rawHistory:null):matchedHistory(saved,data);
  title.textContent=m.type==='client'?clientLabel(data):(data.four===true?'Магистраль WDS':'Магистраль Wi-Fi');subtitle.textContent=a?'Локальное подключение к ретранслятору'+(privacyMode==='screenshot'?'':' · '+labelSources[clientName(data).source]):'Связь между роутером и ретранслятором';dialog.classList.toggle('nr-link-dialog',!a);form.hidden=m.type!=='client'||privacyMode!=='none';renameAccess();
  content.classList.toggle('nr-modal-link',!a);
  content.replaceChildren(...(a&&privacyMode!=='screenshot'?[el('section','nr-name-provenance',[el('div','nr-line',[chip(labelSources[info.source],info.source==='unknown'?'':'ok'),chip('MAC наблюдается на RE','ok'),Number.isFinite(info.ttl)?el('span','nr-min','Кэш: '+info.ttl+' с'):null]),el('strong','',info.source==='unknown'?'Название не подтверждено':info.source.endsWith('DHCP')?'Имя передано устройством, модель не подтверждена':'Имя связано с текущим MAC'),el('p','nr-note','Название не определяется по IP. '+(Number.isFinite(info.ttl)?'При истечении кэша подпись исчезнет.':'Своё имя имеет приоритет.'))])]:[]),...(!a?[el('div','nr-modal-map',[hardware('router'),el('div','',[el('strong','','Основной роутер'),el('span','nr-min',uplinkNetwork(data)),el('div','nr-modal-wire'),el('span','nr-min',band(data.mhz))]),hardware('relay')])]:[]),el('div','nr-dialog-status',[glyph(m.type==='client'?'device':'router', 'blue'),el('div','',[chip(m.type==='client'?'Локальная станция':data.status==='up'?'Подключён':'Нет соединения',m.type==='client'||data.status==='up'?'ok':'warn'),el('p','nr-min',band(a?a.mhz:data.mhz))])]),
   el('dl','nr-stats nr-modal-stats',[...(a?[cell('MAC устройства',addrMask(data.mac,'mac')),cell('IPv4 по локальной аренде',addrMask(data.ip)),cell('SSID',named('ssid',a.ssid)),cell('Интерфейс',a.ifname),cell('Канал',unit(a.channel,'')),cell('Ширина',unit(a.width,'МГц'))]:[cell('BSSID',addrMask(data.bssid,'mac')),cell('Интерфейс',data.ifname),cell('Канал',unit(data.channel,'')),cell('Ширина',unit(data.width,'МГц')),cell('Режим',data.four===true?'WDS · 4 адреса':data.four===false?'Клиент Wi-Fi':'Не подтверждён')]),cell('Сигнал',signalBars(data.signal)),cell('PHY приём',unit(data.rxPhy,'Мбит/с')),cell('PHY передача',unit(data.txPhy,'Мбит/с')),cell('Время подключения',dur(data.seconds)),cell('Шум · фоновый замер',unit(p&&p.noise,'дБм')),cell('SNR · фоновый замер',unit(p&&p.snr,'дБ')),...(!a?[cell('Пинг шлюза',unit(p&&p.ping==='ok'?p.latency:null,'мс')),cell('Ответ шлюза',p?.ping==='ok'?'Есть ответ':p?.ping==='loss'?'Нет ответа':'Нет замера'),cell('Трафик uplink RX',unit(currentRates.rx,'Мбит/с')),cell('Трафик uplink TX',unit(currentRates.tx,'Мбит/с'))]:[])]),
   el('p','nr-note',a?'IP показывается только при однозначной локальной аренде. PHY и сигнал измерены на RE.':'Показатели локального интерфейса. PHY не является скоростью Интернета.'));
  if(!a){
   // Keep the radio details foldable; lead with the figures a person acts on.
   const extraOpen=opened.has('modal-radio'),all=content.querySelector('.nr-modal-stats');
   const up=data.status==='up',busy=up&&freshHistory(saved)&&saved.radios.find(r=>r&&r.mhz===data.mhz&&ok(r.busy));
   const att=pingAttempts(saved||{samples:[]},p).filter(x=>x.epoch>=saved.now-300),loss=att.length?100*att.filter(x=>x.ping==='loss').length/att.length:null;
   const row=(k,v)=>el('div','nr-row-line'+(v==='Нет данных'?' none':''),[el('dt','',k),el('dd','',v)]);
   const or=v=>v==='—'?'Нет данных':v.replace('-','−');
   const speed=(k,v,tone)=>el('div','nr-speed '+tone,[el('p','',[icon('arrow',tone),k]),el('p','',[el('strong','',ok(v)?fmt.format(v):'—'),el('span','',' Мбит/с')])]);
   content.replaceChildren(el('span','nr-chip '+(up?'ok':'warn'),up?'Связь есть':'Нет связи'),
    el('div','nr-modal-map'+(up?' connected':''),[el('div','',[hardware('router'),el('strong','','Основной роутер'),el('span','nr-min nr-uplink-network',uplinkNetwork(data))]),el('div','',[el('span','nr-wire-label',(data.four===true?'WDS':'Wi-Fi')+' · '+band(data.mhz)),el('div','nr-modal-wire')]),el('div','',[hardware('relay'),el('strong','','Ретранслятор')])]),
    el('section','nr-card',[el('p','nr-k','Качество связи'),el('dl','nr-rows',[row('Сигнал на ретрансляторе',or(unit(data.signal,'дБм'))),row('Ответ шлюза',p?.ping==='loss'?'Нет ответа':or(unit(p&&p.ping==='ok'?p.latency:null,'мс'))),row('Потери за 5 минут',or(unit(loss,'%'))),row('Занятость эфира',or(unit(busy?busy.busy:null,'%')))]),busy?null:el('p','nr-note',[icon('info'),' Занятость канала сейчас не получена.'])]),
    el('section','nr-card',[el('p','nr-k','Трафик через ретранслятор'),el('div','nr-speeds',[speed('Приём',currentRates.rx,'rx'),speed('Передача',currentRates.tx,'tx')]),el('p','nr-min','За интервал между двумя замерами.')]));
   const extra=fold('modal-radio','nr-modal-extra',[el('span','','Радиолиния · PHY, канал, адреса')],[all]);extra.open=extraOpen;content.append(extra);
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
   const prev=el('button','nr-control','Назад'),next=el('button','nr-control','Далее');prev.type=next.type='button';prev.dataset.bandAction='prev';next.dataset.bandAction='next';prev.setAttribute('aria-label','Предыдущая страница диапазона');next.setAttribute('aria-label','Следующая страница диапазона');
   const change=delta=>{bandState.page+=delta;bandState.scroll=0;list.scrollTop=0;renderBand()};prev.onclick=()=>change(-1);next.onclick=()=>change(1);
   pager=el('div','nr-line nr-band-modal-pager',[el('span','nr-min'),prev,next]);scrollNote=el('p','nr-min nr-band-scroll-note','Прокрутите список для остальных подключений.');scrollNote.hidden=true;content.replaceChildren(summary,list,scrollNote,pager);
  }
  const text=(n,value)=>{if(n.textContent!==value)n.textContent=value};
  if(!shown.length){const value=partial?'Нет подтверждённых клиентов':'Нет подключённых клиентов',note=list.querySelector(':scope > .nr-note');if(note&&list.children.length===1)text(note,value);else list.replaceChildren(el('p','nr-note',value))}
  else if(!patchAssociationRows(list,shown))list.replaceChildren(...shown.map(({a,c})=>associationRow(c,a,open)));
  text(summary,partial?(rows.length?'Подтверждено не менее '+rows.length+' подключений':'Неполные данные о подключениях'):'Подключений: '+rows.length);
  text(pager.querySelector('.nr-min'),rows.length?(start+1)+'–'+Math.min(start+size,rows.length)+' из '+rows.length+' · стр. '+(bandState.page+1)+' / '+pages:'0');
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
  title.textContent='Клиенты · '+bandLabels[bandState.key];subtitle.textContent='Подключения к этому ретранслятору';form.hidden=true;chartBox.hidden=true;chartBox.replaceChildren();
  if(!dialog.open){showDialog();dialog.scrollTop=0}renderBand(restore?bandState.detail:null);
  if(!restore||!content.contains(document.activeElement))close.focus({preventScroll:true});
 }
 function openBand(key,button){if(dialog.open)return;opener=button;bandState={key,page:0,scroll:0,detail:null};showBand(false)}
 back.onclick=()=>{if(bandState&&dialog.open)showBand(true)};
 function open(key,button){const fromBand=dialog.open&&section==='band'&&bandState&&key.startsWith('client|');if(dialog.open&&!fromBand)return;
  if(fromBand){bandState.detail=key;bandState.scroll=content.querySelector('.nr-band-modal-list')?.scrollTop||0}else{bandState=null;opener=button}
  token++;historyAt=-Infinity;saved=null;section=null;focusKey=key;selected=key;
  dialog.classList.remove('nr-section-dialog','nr-band-dialog');content.classList.remove('nr-section-content');back.hidden=!fromBand;chartBox.hidden=false;dgraph=chart('dialog',true,key.startsWith('link|'));chartBox.replaceChildren(dgraph.body);const parts=key.split('|');form.hidden=parts[0]!=='client'||privacyMode!=='none';input.value=form.hidden?'':nameData.manual[parts[2]]||legacyNames[parts[2]]||'';renameStatus.textContent=nameWriteAllowed?'Пустое имя удаляет своё название.':'Нет прав для сохранения имени.';renameAccess();if(!dialog.open)showDialog();dialog.scrollTop=0;update(latest,latestWall??Date.now(),true,latestWall!=null,latestRates);poll();close.focus({preventScroll:true})}
 // Move the existing live panel, never clone it. The page's one snapshot loop owns
 // its values; a form keeps its focus, unsaved edits and single RPC binding.
 function openSection(key,button,label,desc,panel){
  if(dialog.open)return;token++;selected=null;dgraph=null;saved=null;focusKey=null;section=key;opener=button;bandState=null;back.hidden=true;dialog.classList.remove('nr-band-dialog');
  dialog.classList.remove('nr-link-dialog');dialog.classList.add('nr-section-dialog');content.classList.remove('nr-modal-link');content.classList.add('nr-section-content');
  title.textContent=label;subtitle.textContent=desc;form.hidden=true;chartBox.hidden=true;chartBox.replaceChildren();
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
const updaterVersion='0.1.0-alpha23';
const uiRevision='0.1.0-alpha23-r2';
const updateStates=['unconfigured','unavailable','idle','checking','current','available','installing','success','error'];
const safeVersion=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9.+_-]{0,63}$/.test(v);
// The backend owns its clock and re-verifies the signature/expiry on install.
 // Reject incomplete/contradictory status before presenting confirmation;
 // never compare its absolute expiry with the browser's potentially skewed clock.
function signedOffer(s){return s&&s.state==='available'&&safeVersion(s.version)&&typeof s.sha256==='string'&&/^[a-fA-F0-9]{64}$/.test(s.sha256)&&Number.isSafeInteger(s.checked)&&s.checked>=1577836800&&Number.isSafeInteger(s.expires)&&s.expires>s.checked&&s.expires<=2147483647?{version:s.version,sha256:s.sha256}:null}
function validUpdate(s){return s&&typeof s==='object'&&updateStates.includes(s.state)&&safeVersion(s.current)&&typeof s.configured==='boolean'}
function updateError(code){
 const labels={not_tar:'Обновление предназначено только для TAR-установок Relay.',worker_start:'Не удалось запустить задание обновления.',unsafe_state:'Временное состояние требует ручной проверки.',invalid_state:'Не удалось прочитать состояние.',offer_expired:'Срок предложения истёк; проверьте снова.',manifest_expired:'Срок подписи опубликованного манифеста истёк. Дождитесь его обновления владельцем.',interrupted:'Задание прервано. Проверьте установленную версию через SSH.',rollback_failed:'Откат не завершён. Остановитесь и проверьте журнал через SSH.',archive_invalid:'Неверный формат архива.',version_mismatch:'Версия после установки не подтверждена.',key_missing:'Нет ключа владельца релизов.',key_invalid:'Ключ владельца некорректен.',tools_missing:'На устройстве отсутствуют необходимые инструменты.',signature:'Подпись релиза не подтверждена.',signature_failed:'Подпись релиза не подтверждена.',manifest_invalid:'Манифест релиза некорректен.',hash_mismatch:'Контрольная сумма архива не совпала.',network:'Не удалось получить данные релиза.',download:'Не удалось загрузить релиз.',rate_limit:'Недавняя проверка уже выполнена; повторите позже.',permission:'Нет прав на обновление.',denied:'Нет прав на обновление.',busy:'Другая операция ещё выполняется.',space:'Недостаточно места для безопасного обновления.',install_failed:'Установка не завершена.',offer_changed:'Подписанное предложение изменилось; проверьте снова.'};
 return typeof code==='string'&&Object.hasOwn(labels,code)?labels[code]:(typeof code==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(code)?'Операция завершилась ошибкой: '+code+'.':'Операция не подтверждена. Проверьте состояние и используйте штатный SSH-способ при необходимости.');
}
function updater(root){
 const [card,content]=block('Обновления Relay',null,'nr-update','Подписанные релизы владельца','refresh');
 const checklist=el('ul','nr-update-checklist'),current=el('strong','nr-update-version','—'),readiness=el('dl','nr-update-readiness nr-stats'),status=chip('Ожидание',''),checked=el('span','nr-min','Последняя проверка: —'),offer=el('div','nr-update-offer'),message=el('p','nr-note nr-update-message','Запрашиваем состояние обновлений…');
 message.setAttribute('role','status');
 const check=el('button','nr-control',[icon('refresh'),'Проверить обновления']),install=el('button','nr-control nr-update-install','Установить'),refresh=el('button','nr-control nr-update-status',[icon('info'),'Обновить статус']),reload=el('button','nr-control nr-update-reload',[icon('refresh'),'Перезагрузить интерфейс']);
 for(const b of [check,install,refresh,reload])b.type='button';
 const auto=el('input','');auto.type='checkbox';auto.setAttribute('aria-label','Автопроверка обновлений');
 try{auto.checked=localStorage.getItem(updateAutoKey)==='1'}catch(_){}
 const toggle=el('label','nr-update-auto',[auto,el('span','',[el('strong','','Автопроверка'),el('small','nr-min','Только открытая страница · не чаще 6 ч')])]);
 content.append(el('div','nr-update-current',[el('div','',[el('span','nr-k','Установлена версия'),current]),status]),el('p','nr-min','Обновление Nightfall Relay, не прошивки OpenWrt.'),offer,checklist,el('details','nr-update-technical',[el('summary','','Технические сведения'),readiness,checked]),message,toggle,el('div','nr-update-actions',[check,install,refresh,reload]),el('p','nr-note','Установка только после вашего подтверждения. Резервный способ: локальный TAR + SHA-256 владельца через штатный SSH-установщик.'));
 const dialog=el('dialog','nr-dialog nr-update-dialog'), frame=el('div','nr-dialog-frame'),dt=el('h2','','Подтверждение обновления');dt.id='nr-update-dialog-title';
 const close=el('button','nr-control nr-close','×');close.type='button';close.setAttribute('aria-label','Закрыть подтверждение обновления');
 const confirmation=el('div','nr-update-confirm'),cancel=el('button','nr-control','Отмена'),confirm=el('button','nr-control nr-update-install','Установить подтверждённую версию');
 cancel.type=confirm.type='button';dialog.setAttribute('aria-labelledby',dt.id);
 frame.append(el('div','nr-dialog-head',[dt,close]),confirmation,el('p','nr-note','Во время обновления интерфейс может временно перестать отвечать. Успех будет показан только после проверки установленной версии.'),el('div','nr-update-actions',[cancel,confirm]));dialog.append(frame);root.append(dialog);
 const nightPreview=el('div','nr-maintenance-night'),resourcePreview=el('div','nr-maintenance-resources');
 const ledButton=el('button','nr-control','Изменить ночной режим');ledButton.type='button';
 const panel=fold('updates','nr-card nr-secondary nr-updates-fold',[heading('Обслуживание','Обновления Relay, индикация и ресурсы','refresh')],[card,el('section','nr-maintenance-card',[nightPreview,ledButton,el('p','nr-min','При обрыве красный LED может мигать и ночью. LAN не меняется.')]),el('section','nr-maintenance-card',[resourcePreview,el('p','nr-min','История очищается после перезагрузки. Системная копия с ключами остаётся приватной.')])]);
 function checks(s,available){
  const proved=!transportFailed&&!timedOut&&!!s&&!pending&&s.state==='success'&&safeVersion(s.version)&&s.current===s.version&&(!expectedVersion||s.current===expectedVersion)&&verdict!=='mismatch';
  const offerVerified=!transportFailed&&!timedOut&&!!available&&s?.configured===true&&Number.isSafeInteger(s.expires)&&s.expires>0;
  const toolsReady=!transportFailed&&!timedOut&&s?.canUpdate===true&&permissions?.check===true&&permissions?.install===true;
  return [[offerVerified||proved,'Подпись и срок действия подтверждены при последней проверке','Подпись и срок действия не подтверждены'],[toolsReady,'Утилиты и права администратора подтверждены','Утилиты и права не подтверждены'],[proved,'Свободное место, SHA-256 и формат архива проверены','Место, SHA-256 и формат архива · проверка при установке'],[proved,'Установка завершена, версия подтверждена','Установка только после подтверждения']];
 }
 function checkRows(s,available){return checks(s,available).map(([done,yes,no])=>el('li',done?'verified':'waiting',[el('span','nr-check-mark',done?'✓':'○'),el('span','',done?yes:no)]))}
 function renderMaintenance(b,led){const n=nightSummary(led,b),h=historyUsage(b);nightPreview.replaceChildren(el('div','nr-line',[el('strong','','Ночной режим'),chip(n.known?n.enabled?'Расписание настроено':'Выключен':'Нет данных',n.enabled?'ok':'')]),el('strong','nr-maintenance-value',n.period),el('p','nr-min','По времени роутера · сейчас '+n.time));
  resourcePreview.replaceChildren(el('div','nr-line',[el('strong','','История и память'),chip('RAM only','ok')]),el('strong','nr-maintenance-value',h.text),el('p','nr-min','Текущий файл истории · максимум 121 срез · 1 час'),el('dl','nr-stats nr-maintenance-stats',[cell('Свободно overlay',unit(ok(b?.overlayAvailableKiB)?b.overlayAvailableKiB/1024:null,'МиБ')),cell('Доступно RAM',unit(ok(b?.availableKiB)?b.availableKiB/1024:null,'МиБ')),cell('Сбор без открытого LuCI','30 с')]));
 }
 let confirmScroll=null,value=null,resources=null,ledSetting=null,lastResourceSignature='',verdict='',expectedVersion=null,seeking=false,resumeNeeded=false,disposed=false,inFlight=false,pending=null,timer=null,chosen=null,notice='',transportFailed=false,timedOut=false,permissions=null;
 function runnable(){return !disposed&&root.isConnected&&!document.hidden}
 function allowed(kind='check',automatic=false){return !!(!transportFailed&&!timedOut&&value&&value.configured===true&&value.canUpdate===true&&permissions?.[kind]===true&&(!automatic||permissions.install===true)&&!['unconfigured','unavailable','checking','installing'].includes(value.state))}
 function storedAttempt(){try{const n=Number(localStorage.getItem(updateLastKey));if(Number.isFinite(n)&&n>0)return n}catch(_){}return 0}
 let localAttempt=0;function lastAttempt(){return Math.max(localAttempt,storedAttempt())}
 function attempted(){localAttempt=Date.now();try{localStorage.setItem(updateLastKey,String(localAttempt))}catch(_){}}
 function render(){
  const s=value, available=signedOffer(s), working=!!pending||inFlight||!!(s&&['checking','installing'].includes(s.state));
  const names={unconfigured:'Не настроено',unavailable:'Недоступно',idle:'Готово к проверке',checking:'Проверяем…',current:'Актуальная версия',available:'Есть обновление',installing:'Установка…',success:'Установлено',error:'Ошибка'};
  const confirmed=s?.state==='success'&&safeVersion(s.version)&&s.current===s.version&&(!expectedVersion||s.current===expectedVersion)&&verdict!=='mismatch';
  const style=s&&(['current','available'].includes(s.state)||confirmed)?'ok':s&&['unavailable','unconfigured','error','success'].includes(s.state)?'warn':'';
  current.textContent=s?s.current:'—';
  const date=v=>Number.isSafeInteger(v)&&v>0&&v<253402300800?new Date(v*1000).toLocaleString('ru-RU'):'—';
  const key=s&&typeof s.keySha256==='string'&&/^[a-f0-9]{64}$/.test(s.keySha256)?s.keySha256:'—';
  const tools=s?.canUpdate===true?'Готовы':s?.missingTool?'Нет: '+String(s.missingTool).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40):s?.error==='tools_missing'?'Проверьте утилиты':'Не подтверждено';
  readiness.replaceChildren(cell('Загружен интерфейс',updaterVersion),cell('Утилиты',tools),cell('SHA-256 публичного ключа',key),cell('Действительно до',date(s?.expires)),cell('Свободно overlay',unit(ok(resources?.overlayAvailableKiB)?resources.overlayAvailableKiB/1024:null,'МиБ')),cell('Доступно RAM',unit(ok(resources?.availableKiB)?resources.availableKiB/1024:null,'МиБ')));
  reload.hidden=!(s&&s.current!==updaterVersion&&!['checking','installing'].includes(s.state));reload.disabled=working||transportFailed;
  checklist.replaceChildren(...checkRows(s,available));
  status.textContent=timedOut?'Не подтверждено':pending?(pending.kind==='install'?'Проверяем установку…':'Проверяем…'):transportFailed?'Связь недоступна':s?s.state==='success'&&!confirmed?'Не подтверждено':names[s.state]:'Ожидание';status.className='nr-chip '+(transportFailed||timedOut?'warn':pending||inFlight?'':style);
  checked.textContent='Последняя проверка: '+(s&&Number.isSafeInteger(s.checked)&&s.checked>0&&s.checked<253402300800?new Date(s.checked*1000).toLocaleString('ru-RU'):'—');
  const note=available&&s&&typeof s.notes==='string'?s.notes.slice(0,2000):'';
  offer.replaceChildren(...(available?[el('div','nr-update-signed',[glyph('info','blue'),el('div','',[el('span','nr-k','Подписанный релиз'),el('strong','',available.version)])]),el('div','nr-update-hash',[el('span','nr-min','SHA-256'),el('code','',available.sha256)]),...(note?[el('p','nr-update-notes',note)]:[])]:[]));
  offer.hidden=!available;
  if(available||(s&&['installing','error'].includes(s.state)))panel.open=true;
  let why='';
  if(s&&s.state==='unconfigured')why='Для защищённых обновлений нужен ключ владельца релизов. До настройки доступна ручная установка через SSH.';
  else if(s&&s.state==='unavailable')why='Обновление недоступно: '+(s.error?updateError(s.error):'проверьте необходимые инструменты и настройки.');
  else if(s&&(s.canUpdate!==true||!permissions?.check||!permissions?.install))why='Для проверки и установки необходимы подтверждённые права администратора и средства защищённого обновления.';
  else if(s&&s.state==='error')why=updateError(s.error);
  else if(s&&s.state==='available'&&!available)why='Подтверждённая версия, контрольная сумма или срок действия не получены. Установка заблокирована.';
  else if(s&&s.state==='success')why=confirmed?'Версия подтверждена: '+s.current:'Результат не подтверждён: проверьте установленную версию через SSH.';
  else if(s&&s.state==='current')why='Подписанное обновление не требуется.';
  else if(!s)why='Сервис обновлений не ответил. Используйте ручной способ при необходимости.';
  message.textContent=notice||why;
  check.disabled=working||!allowed('check');install.hidden=!available;install.disabled=working||!allowed('install')||!available;refresh.disabled=inFlight;
  install.textContent=available?'Установить '+available.version:'Установить';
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
   if(s.state==='error'||s.state==='unavailable')notice=s.error?updateError(s.error):'Сервис недоступен. Результат не подтверждён.';
   if(s.state==='success'&&expectedVersion&&s.current===expectedVersion&&s.version===expectedVersion){verdict='';notice='Обновление подтверждено: установлена версия '+s.current+'.';}
   if(!timedOut&&['checking','installing'].includes(s.state))pending={kind:s.state==='installing'?'external-install':'external-check',start:performance.now(),limit:180000};
   return;
  }
  const op=pending;if(['checking','installing'].includes(s.state))op.observed=true;
  if(s.state==='error'){finish(updateError(s.error));return}
  if(op.kind==='install'){
   if(s.state==='success'&&s.current===op.version&&s.version===op.version){verdict='';finish('Обновление подтверждено: установлена версия '+s.current+'.');return}
   if(s.state==='success'){verdict='mismatch';finish('Завершение установки не подтверждено: ожидается '+op.version+', текущая версия '+s.current+'.');return}
   if(s.state==='unconfigured'||s.state==='unavailable'){finish('Установка не подтверждена. '+(s.error?updateError(s.error):'Проверьте состояние через SSH.'));return}
   if(s.canUpdate!==true&&!['checking','installing'].includes(s.state)){finish('Установка не подтверждена: нет прав администратора.');return}
  }else if(op.kind==='check'){
   if(['available','current'].includes(s.state)){finish(op.uncertain&&!op.observed&&s.checked===op.previousChecked?'Команда проверки не подтверждена; показан предыдущий результат.':'');return}
   if(['unconfigured','unavailable'].includes(s.state)||s.canUpdate!==true){finish('Проверка не выполнена. '+(s.error?updateError(s.error):'Проверьте права и настройки.'));return}
   if(direct&&s.state==='idle'){finish('Проверка не подтверждена. Обновите статус или повторите позже.');return}
  }else if(!['checking','installing'].includes(s.state)){
   finish(s.state==='success'&&safeVersion(s.version)&&s.current===s.version?'Текущая версия подтверждена: '+s.current+'.':s.state==='success'?'Результат установки не подтверждён.':'');return;
  }
 }
 function expired(){if(!pending||performance.now()-pending.start<pending.limit)return false;timedOut=true;finish('Истекло время ожидания. Результат не подтверждён. Обновите статус или проверьте версию через SSH.');return true}
 async function poll(wantAuto=false,manual=false){
  if(!runnable()||inFlight)return;
  clearTimer();inFlight=true;if(manual){timedOut=false;if(verdict!=='mismatch')notice=''}render();
  try{const auth=wantAuto||!permissions||transportFailed||manual;
   const tasks=[Promise.resolve().then(()=>updateStatus()),...(auth?['check','install'].map(method=>Promise.resolve().then(()=>updateAccess('ubus','nightfall.relay.update',method)).catch(()=>false)):[])];
   const [s,checkAllowed,installAllowed]=await Promise.all(tasks);if(disposed)return;
   if(auth)permissions={check:checkAllowed===true,install:installAllowed===true};if(!validUpdate(s))throw Error('format');reconcile(s,false)}
  catch(_){if(disposed)return;transportFailed=true;if(pending)notice='Связь с сервисом временно недоступна; ожидаем подтверждение.';else{value=null;notice='Сервис обновлений недоступен. Проверьте права или воспользуйтесь ручным способом.'}}
  finally{inFlight=false;if(!disposed){expired();render();if(resumeNeeded&&runnable()){resumeNeeded=false;poll(!seeking);return}if(wantAuto&&!seeking&&auto.checked&&allowed('check',true)&&!pending&&value.state!=='available'&&Date.now()-lastAttempt()>=updateEvery&&runnable())operation('check',null,true);else schedule()}}
 }
 async function operation(kind,selected,automatic=false){
  if(!runnable()||inFlight||pending||!allowed(kind))return;
  if(kind==='install'){
   const now=signedOffer(value);if(!selected||!now||now.version!==selected.version||now.sha256!==selected.sha256){notice='Подписанное предложение изменилось. Проверьте его снова.';render();return}
  } else attempted();
  clearTimer();timedOut=false;verdict='';expectedVersion=kind==='install'?selected.version:null;pending={kind,version:selected&&selected.version,previousChecked:value.checked,start:performance.now(),limit:kind==='install'?180000:90000};notice='';inFlight=true;render();
  try{const s=kind==='install'?await updateInstall(selected.version,selected.sha256):await updateCheck(automatic);if(disposed)return;
   if(validUpdate(s))reconcile(s,true);else if(!s||s.accepted!==true)throw Error('format');
  }catch(_){if(disposed)return;if(pending)pending.uncertain=true;transportFailed=true;notice='Команда не подтверждена; проверяем состояние сервиса. Не повторяйте установку до результата.'}
  finally{inFlight=false;if(!disposed){expired();render();if(resumeNeeded&&runnable()){resumeNeeded=false;poll(!seeking)}else schedule()}}
 }
 function showConfirmation(){
  if(!runnable()||pending||inFlight||!allowed('install'))return;const item=signedOffer(value);if(!item)return;
  chosen=item;confirmation.replaceChildren(el('dl','nr-stats nr-modal-stats',[cell('Текущая версия',value.current),cell('Версия обновления',item.version)]),el('div','nr-update-hash',[el('span','nr-min','SHA-256 из подписанного предложения'),el('code','',item.sha256)]),el('ul','nr-update-checklist',checkRows(value,item)),el('p','nr-min','Локальные имена, настройки и доверенный CA не входят в пакет обновления. Проверка архива и места выполняется до установки. При ошибке предусмотрен штатный откат; результат отката требует подтверждения.'));
  confirm.textContent='Установить '+item.version;confirmScroll=modalScrollPosition();dialog.showModal();cancel.focus({preventScroll:true});
 }
 function closeConfirmation(){dialog.close();if(!disposed&&root.isConnected){(install.disabled?refresh:install).focus({preventScroll:true});restoreModalScroll(root,confirmScroll)}}
 close.onclick=cancel.onclick=closeConfirmation;confirm.onclick=()=>{const item=chosen;closeConfirmation();operation('install',item)};
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeConfirmation();return}if(e.key!=='Tab')return;const items=[close,cancel,confirm],i=items.indexOf(document.activeElement);e.preventDefault();items[(i<0?0:(i+(e.shiftKey?-1:1)+items.length)%items.length)].focus()},true);
 dialog.addEventListener('close',()=>{if(dialog.open)return;chosen=null;if(!disposed&&(document.activeElement===document.body||dialog.contains(document.activeElement)))(install.disabled?refresh:install).focus({preventScroll:true});if(!disposed)restoreModalScroll(root,confirmScroll);confirmScroll=null});
 check.onclick=()=>operation('check');refresh.onclick=()=>poll(false,true);install.onclick=showConfirmation;reload.onclick=()=>{if(!reload.hidden&&!reload.disabled)location.reload()};
 auto.onchange=()=>{try{localStorage.setItem(updateAutoKey,auto.checked?'1':'0')}catch(_){}schedule()};
 panel.addEventListener('toggle',()=>{if(panel.open&&!disposed){renderMaintenance(resources,ledSetting);render()}});
 renderMaintenance(null,null);render();return {body:card,panel,ledButton,resources(s,led){const signature=JSON.stringify([s?.overlayAvailableKiB,s?.availableKiB,s?.historyBytes,s?.historyLimitBytes,s?.routerTime,led]);if(signature===lastResourceSignature)return;lastResourceSignature=signature;resources=s;ledSetting=led;if(panel.open){renderMaintenance(s,led);render()}},search(v){seeking=v;clearTimer();schedule()},start(){if(runnable())poll(true)},visibility(){clearTimer();if(runnable()){if(inFlight)resumeNeeded=true;else poll(!seeking)}},dispose(){disposed=true;confirmScroll=null;clearTimer();if(dialog.open)dialog.close()}};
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
 const burger=el('button','nr-burger',icon('menu'));burger.type='button';burger.setAttribute('aria-label','Меню');burger.setAttribute('aria-expanded','false');
 burger.onclick=()=>burger.setAttribute('aria-expanded',String(header.classList.toggle('nr-menu-open')));header.append(burger);
 return {privacy,restore(){burger.remove();header.classList.remove('nr-menu-open');logo.remove();brand.append(...nodes);host.remove();brand.classList.remove('nr-nav-brand');if(oldLabel===null)brand.removeAttribute('aria-label');else brand.setAttribute('aria-label',oldLabel)}};
}
function seeker(change){
 let on=false,last=[],best=null,places=load('places',[]),peer=null,previous=-Infinity,expiry=null,seq=0;if(!Array.isArray(places))places=[];
 const toggle=el('button','nr-control',[icon('signal'),'Поиск места']);toggle.type='button';
 const done=el('button','nr-control','Завершить поиск');done.type='button';
 const big=el('strong','nr-seek-value','—'),info=el('p','nr-min','');
 const name=el('input','nr-control');name.maxLength=30;name.placeholder='Где стоит (коридор, шкаф…)';name.setAttribute('aria-label','Название места');
 const save=el('button','nr-control','Запомнить место'),reset=el('button','nr-control','Сбросить'),list=el('ul','nr-seek-list');save.type=reset.type='button';
 const panel=el('div','nr-seek',[big,info,el('div','nr-line nr-seek-form',[name,save,done,reset]),list,el('p','nr-note','10 свежих замеров, не менее 9 секунд. Места сохранены только в этом браузере.')]);panel.hidden=true;
 const round=n=>ok(n)?Math.round(n):null;
 function stats(){const a=last.map(x=>x.value);return a.length?{signal:round(a.reduce((s,v)=>s+v,0)/a.length),min:Math.min(...a),max:Math.max(...a),spread:Math.max(...a)-Math.min(...a)}:null}
 function ready(){const elapsed=last.length?last[last.length-1].time-last[0].time:0;return on&&last.length===10&&elapsed>=9000&&elapsed<=15000&&performance.now()-previous<=3000}
 function draw(now){const a=stats();big.textContent=unit(now,'дБм');big.className='nr-seek-value nr-signal '+signalColor(now);
  info.textContent=last.length+' из 10 · Среднее '+unit(a&&a.signal,'дБм')+' · Мин '+unit(a&&a.min,'дБм')+' · Макс '+unit(a&&a.max,'дБм')+' · Разброс '+unit(a&&a.spread,'дБ')+' · Лучшее '+unit(best,'дБм');
  save.disabled=!ready();name.hidden=privacyMode==='screenshot';
  const bestSaved=places.length?Math.max(...places.map(p=>p.signal)):null;
  list.replaceChildren(...places.map((p,i)=>({p,i})).sort((x,y)=>y.p.signal-x.p.signal||x.i-y.i).map(({p,i})=>{
   const rm=el('button','nr-control nr-place-remove','×');rm.type='button';rm.setAttribute('aria-label','Удалить '+named('place',p.name,(p.id??i)));rm.onclick=()=>{places.splice(i,1);store('places',places);draw(last.at(-1)?.value??null)};
   const compare=i>0?p.signal-places[i-1].signal:null;
   return el('li',p.signal===bestSaved?'nr-place-best':'',[el('div','nr-place-name',[el('strong','',named('place',p.name,(p.id??i))),p.signal===bestSaved?chip('Лучшее','ok'):null,el('small','nr-min',qualityLabel(p.signal)+(ok(p.spread)?' · разброс '+unit(p.spread,'дБ'):'')+(ok(compare)?' · к предыдущему '+(compare>0?'+':'')+unit(compare,'дБ'):''))]),el('strong','',unit(p.signal,'дБм')),rm]);
  }));
 }
 function lost(){clearTimeout(expiry);expiry=null;last=[];best=null;peer=null;previous=-Infinity;if(on)draw(null)}
 function switchOn(v){on=v;panel.hidden=!on;toggle.setAttribute('aria-pressed',String(on));lost();change()}
 toggle.onclick=()=>switchOn(!on);done.onclick=()=>switchOn(false);
 reset.onclick=()=>{places=[];store('places',places);lost()};
 save.onclick=()=>{if(!ready()){lost();return}const a=stats();places.push({name:privacyMode==='screenshot'?'Место '+(places.length+1):name.value.trim()||'Место '+(places.length+1),...a,id:String(Date.now())+'-'+(++seq)});places=places.slice(-8);store('places',places);name.value='';draw(last[last.length-1].value)};
 return {toggle,panel,active:()=>on,repaint(){if(on)draw(last.at(-1)?.value??null)},add(l){if(!on)return;const id=identity(l),now=performance.now();if(id!==peer||now-previous>3000){lost();peer=id}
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
  if(weakSince!==null&&now-weakSince>=60000)out.push('Сигнал от основного роутера слабый уже больше минуты.');
  const pings=p?h.samples.slice(-2):[];if(pings.length===2&&pings.every(x=>x.ping==='loss'&&samePeer(x,l)&&x.gateway===p.gateway))out.push('Шлюз LAN не отвечает два замера подряд.');
  if(ok(b.overlayAvailableKiB)&&b.overlayAvailableKiB<1024)out.push('На флеше меньше 1 МиБ свободного места.');
  box.hidden=!out.length;box.replaceChildren(...out.map(t=>el('p','',t)));
 }
 return {update,reset}
}
function nightControl(change){
 const hours=Array.from({length:24},(_,i)=>[String(i),String(i).padStart(2,'0')+':00']);
 const from=choose('Гасить светодиоды с',hours),to=choose('Гасить светодиоды до',hours),save=el('button','nr-control','Сохранить'),off=el('button','nr-control','Выключить ночной режим'),state=el('p','nr-note','Ночной режим: нет данных'),result=el('p','nr-note','');
 from.value='23';to.value='7';save.type=off.type='button';result.setAttribute('role','status');
 let dirty=false,sending=false,allowed=false;function access(v){allowed=v===true;from.disabled=to.disabled=save.disabled=off.disabled=!allowed||sending}access(false);from.onchange=to.onchange=()=>{dirty=true};
 async function send(a,b){if(!allowed||sending)return;sending=true;access(allowed);let done=false;try{const r=await setLedNight(a,b);done=!!(r&&r.ok===true)}catch(_){}
  result.textContent=done?'Настройка сохранена.':'Не удалось сохранить. Войдите в LuCI заново и повторите.';if(done){dirty=false;change()}sending=false;access(allowed)}
 save.onclick=()=>{if(from.value===to.value){result.textContent='Начало и конец должны различаться.';return}send(from.value,to.value)};off.onclick=()=>send('off','');
 const routerClock=el('p','nr-min','Время роутера: —');const body=el('div','nr-night',[el('strong','','Ночной режим светодиодов'),el('div','nr-line',[el('span','','с'),from,el('span','','до'),to,save,off]),state,routerClock,result]);
 return {body,access,update(v,b){const m=typeof v==='string'&&/^(\d{1,2}) (\d{1,2})$/.exec(v),n=nightSummary(v,b);state.textContent=n.enabled?'Сейчас: гаснут с '+m[1]+':00 до '+m[2]+':00 по времени роутера.':n.known?'Сейчас: выключен.':'Ночной режим: не настроен / нет данных';routerClock.textContent='Время роутера: '+n.time;
  if(n.enabled&&m&&!dirty&&document.activeElement!==from&&document.activeElement!==to){from.value=String(+m[1]);to.value=String(+m[2])}}};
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
 const root=el('div','nr'), mode=choose('Оформление страницы',[['auto','Как в системе'],['light','Светлая'],['dark','Тёмная']]);
 root.dataset.relayUi=updaterVersion;root.dataset.relayUiRevision=uiRevision;
 const match=window.matchMedia('(prefers-color-scheme: dark)');try{const saved=localStorage.getItem('nightfall-relay:skin');if(['auto','light','dark'].includes(saved))mode.value=saved}catch(_){}
 const theme=()=>{root.dataset.theme=mode.value==='auto'?(match.matches?'dark':'light'):mode.value};mode.onchange=()=>{theme();try{localStorage.setItem('nightfall-relay:skin',mode.value)}catch(_){}};theme();match.addEventListener('change',theme);
 const retry=el('button','nr-control nr-refresh nr-tool',[icon('refresh'),el('span','nr-tool-label','Обновить')]);retry.type='button';retry.title='Обновить';retry.setAttribute('aria-label','Обновить');
 const mainTitle=el('div','',[el('p','nr-k nr-kicker','Nightfall · Обзор'),el('h2','','Панель ретранслятора')]);
 const linkState=el('p','nr-link-state','Ожидание данных');
 function setLink(text,good){linkState.textContent=text;linkState.classList.toggle('ok',good)}
 const identityBox=el('div','nr-identity'), metrics=el('div','nr-metrics'),summary=el('div','nr-quick-summary'),map=el('div','nr-map-box');
 const alerts=el('div','nr-alerts'),warn=warnings(alerts);alerts.hidden=true;alerts.setAttribute('role','status');
 privacyMode=load('privacyMode','')|| (load('hidden',false)?'addresses':'none');if(!['none','addresses','screenshot'].includes(privacyMode))privacyMode='none';
 const privacy=el('button','nr-control nr-tool',[icon('eye'),el('span','nr-tool-label','Скрыть MAC и адреса')]);privacy.type='button';privacy.title='Скрыть MAC и адреса';privacy.setAttribute('aria-label','Скрыть MAC и адреса');privacy.setAttribute('aria-pressed',String(privacyMode!=='none'));const screenshot=el('button','nr-control nr-tool',[icon('screen'),el('span','nr-tool-label','Для скриншота')]);screenshot.type='button';screenshot.title='Для скриншота';screenshot.setAttribute('aria-label','Для скриншота');screenshot.setAttribute('aria-pressed',String(privacyMode==='screenshot'));
 const footerLinks=el('div','nr-shortcuts',[['admin/network/wireless','Беспроводная сеть','wifi'],['admin/network/network','Интерфейсы','network'],['admin/system/system','Система','settings'],['admin/status/logs','Журнал','info'],['admin/status/overview','Штатный обзор','device','?stock=1']].map(([p,t,i,q])=>{const a=dashLink(p,t,q);a.prepend(icon(i));a.append(icon('arrow','next'));return a}));
 const state=el('p','nr-state','Ожидание данных…');state.setAttribute('role','status');
 function sectionCard(key,label,desc,which,panel){
  const name=el('strong','nr-section-label',label),note=el('span','nr-min',desc),arrow=icon('arrow','nr-section-arrow');
  name.id='nr-section-label-'+key;note.id='nr-section-note-'+key;
  const button=el('button','nr-card nfr-section-trigger',[glyph(which),el('span','nr-section-copy',[name,note]),arrow]);button.type='button';button.dataset.section=key;
  button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','nr-detail-dialog');button.setAttribute('aria-labelledby',name.id);button.setAttribute('aria-describedby',note.id);
  button.onclick=()=>modal.openSection(key,button,label,desc,panel);return button;
 }
 const graph=chart(),[lk,lb]=block('Карта соединений',null,'hero nr-map-hero',null,'router'),gr=el('section','nr-card nr-graph'),nb=el('div','nr-card nr-network'),nt=sectionCard('lan','Локальная сеть','Адреса и шлюз','network',nb);
 const count=el('span','nr-chip','—'), wireless=wifiList(count,(key,b)=>modal.open(key,b));
 const reportBox=()=>{const b=el('button','nr-control',[icon('info'),'Скопировать отчёт']),t=el('textarea','nr-report'),note=el('p','nr-note');b.type='button';t.readOnly=true;t.rows=9;t.hidden=true;t.setAttribute('aria-label','Отчёт');
  b.onclick=()=>{if(!displayed||performance.now()-displayMono>12000){note.textContent='Нет свежих данных.';t.value='';t.hidden=true;return}t.value=reportText(displayed,saved);t.hidden=false;t.select();let done=false;try{done=document.execCommand('copy')}catch(_){}note.textContent=done?'Скопировано. MAC, адресов и названий сетей в отчёте нет.':'Не скопировалось само: выделите текст и скопируйте вручную.'};
  return el('div','nr-reportbox',[b,t,note])};
 const wifiHead=el('div','nr-sectionhead',[heading('Wi-Fi и клиенты','Только станции, подключённые к этому ретранслятору','wifi'),count]);
 const quality=el('div','nr-quality-panel',linkDiag(null)),log=journal(),updates=updater(root);gr.append(graph.body);const foot=el('span','','Опрос интерфейса только на открытой странице.');
 const seek=seeker(()=>{quick=true;updates.search(seek.active());refresh()});const ledLine=el('p','nr-note'),night=nightControl(()=>refresh());seek.toggle.replaceChildren(icon('pin'),el('span','','Поиск места'));seek.toggle.classList.add('nr-seek-toggle');lk.firstChild.append(seek.toggle);lk.querySelector('.nr-heading>div').prepend(linkState);lk.insertBefore(seek.panel,lb);lk.insertBefore(map,lb);lk.insertBefore(summary,lb);const linkDetails=fold('link-diag','nr-map-diagnostics',[el('span','','Диагностика LAN и радиолинии')],[quality,lb]);lk.append(linkDetails);
 lk.querySelector('.nr-heading').append(hint('link','PHY — согласованная скорость радиолинии, а не скорость интернета.'));
 const ledPanel=el('div','nr-card nr-leds',[ledLine,el('p','nr-note','Два белых — от −67 дБм, один белый — от −78, красный — слабее, мигающий красный — нет связи. Переключение с запасом 2 дБ.'),night.body]),leds=sectionCard('leds','Светодиоды','Индикация и ночной режим','bulb',ledPanel);
 updates.ledButton.onclick=()=>modal.openSection('leds',updates.ledButton,'Светодиоды','Индикация и ночной режим',ledPanel);
 const wifi=fold('wifi-clients','nr-card nr-wifi-section nr-secondary',[wifiHead],[wireless.body]);
 const resources=sectionCard('resources','Ресурсы','Процессор и память','grid',el('div','nr-resource-panel',[identityBox,metrics]));
 const manage=fold('manage','nr-card nr-secondary nr-links',[heading('Управление','Штатные страницы LuCI','settings')],[footerLinks,reportBox(),el('p','nr-note','Панель меняет на роутере только часы ночного режима светодиодов. Штатный обзор доступен всегда.')]);
 root.append(el('div','nr-top',[mainTitle,el('div','nr-line nr-controls',[mode,privacy,screenshot,retry])]),state,alerts,lk,
 el('div','nr-overview-lower',[gr,log.body]),
 el('div','nr-secondary-grid',[resources,nt,leds]),wifi,manage,
 updates.panel,el('p','nr-foot',[foot,el('span','','Интерфейс · Nightfall Relay '+updaterVersion+' · r2')]));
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
 function detachMap(){mapObserver?.disconnect();mapObserver=null}
 function observeMap(){const topology=map.querySelector('.nr-map');if(!topology)return;branchGeometry(topology);if(typeof ResizeObserver==='function'){mapObserver=new ResizeObserver(resizeMap);mapObserver.observe(topology);for(const n of topology.querySelectorAll('.nr-map-node.relay,.nr-map-art,.nr-map-bands,.nr-map-band'))mapObserver.observe(n)}}
 function silenceBranches(){bandRates={};bandPrevious=null;bandGeneration++;for(const b of map.querySelectorAll('.nr-map-band')){const desc='RX от клиентов: — Мбит/с; TX к клиентам: — Мбит/с';b.setAttribute('aria-description',desc);b.title=desc}for(const n of map.querySelectorAll('.nr-band-rate'))n.textContent=(n.classList.contains('rx')?'↓ ':'↑ ')+'—';for(const n of map.querySelectorAll('.nr-map-branch'))n.classList.remove('flow-rx','flow-tx')}
 window.addEventListener('resize',resizeMap);window.visualViewport?.addEventListener('resize',resizeMap);
 function dispose(){dead=true;detachMap();window.removeEventListener('resize',resizeMap);window.visualViewport?.removeEventListener('resize',resizeMap);brand.restore();modal.dispose();updates.dispose();seek.dispose();warn.reset();clearTimeout(ageTimer);clearTimeout(timer);observer.disconnect();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',dispose);match.removeEventListener('change',theme);document.body.classList.remove('nr-overview-active')}
 function visibility(){visibilityEpoch++;updates.visibility();modal.visibility();seek.lost();warn.reset();clearTimeout(ageTimer);root.classList.toggle('nr-page-hidden',document.hidden);clearTimeout(timer);gap=true;prev=null;mapRates={rx:null,tx:null};silenceBranches();map.querySelector('.nr-map-flow')?.classList.remove('flow-rx','flow-tx');for(const n of map.querySelectorAll('.nr-flow-metric strong'))n.textContent='—';quick=true;if(!document.hidden){if(displayed&&performance.now()-displayMono>12000){clear();modal.update(null,displayWall,false,false)}ledAccess();namesAccess();refresh()}}
 function ledAccess(){if(dead||document.hidden)return;Promise.resolve().then(()=>updateAccess('ubus','nightfall.relay','ledNight')).then(v=>{if(!dead)night.access(v===true)},()=>{if(!dead)night.access(false)})}
 const observer=new MutationObserver(()=>{if(!root.isConnected)dispose()});window.addEventListener('pagehide',dispose);document.addEventListener('visibilitychange',visibility);
 function refreshHistory(){if(dead||document.hidden||historyBusy||performance.now()-historyAt<historyInterval)return;historyAt=performance.now();historyBusy=true;const epoch=visibilityEpoch;
  Promise.resolve().then(()=>readHistory()).then(historyData,()=>historyData(null)).then(h=>{if(dead||document.hidden||epoch!==visibilityEpoch||!root.isConnected)return;saved=h;graph.history(h);quality.replaceChildren(linkDiag(h,primary(displayed?.links||[])));log.update(h,displayed);wireless.diagnostics(h);modal.history(h);if(displayed)renderSummary(displayed)}).finally(()=>{historyBusy=false;if(epoch!==visibilityEpoch)historyAt=-Infinity});
 }
 function clear(){displayed=null;silenceBranches();detachMap();clearTimeout(ageTimer);updates.resources(null,null);night.update(null,null);ledLine.textContent='Светодиоды: нет свежих данных';[lb,nb,metrics,identityBox,summary,map].forEach(n=>n.replaceChildren(el('p','nr-note','Нет актуальных данных.')));wireless.update(null);setLink('Нет свежих данных',false);}
 function renderSummary(s){const l=primary(s.links),p=matchedHistory(saved,l),att=pingAttempts(saved,p).filter(x=>x.epoch>=saved.now-300),loss=att.length?100*att.filter(x=>x.ping==='loss').length/att.length:null,v=identity(l)?l.signal:null;
  const metric=(key,ic,label,value,u,sub)=>el('div','nr-cell '+key,[el('dt','',[icon(ic),el('span','',label)]),el('dd','',[el('span','nr-num',ok(value)?fmt.format(value).replace('-','−'):'—'),ok(value)?el('span','nr-unit',u):null]),el('p','nr-min',sub)]);
  summary.replaceChildren(el('dl','nr-quick-grid',[metric('signal','signal',l&&l.four===true?'Сигнал WDS':'Сигнал Wi-Fi',v,'дБм',ok(v)?qualityLabel(v):'Нет подтверждения'),
    metric('ping','pulse','Пинг шлюза',p&&p.ping==='ok'?p.latency:null,'мс',p?.ping==='loss'?'Шлюз не ответил':'Последний ответ'),
    metric('loss','shield','Потери',loss,'%','За последние 5 минут')]),
   el('p','nr-min nr-quick-age','Последний живой замер: '+unit(Math.max(0,Math.floor((performance.now()-displayMono)/1000)),'с')+' назад'));
  setLink(identity(l)?(l.four===true?'WDS в сети':'Wi-Fi в сети'):'Нет связи',!!identity(l));
  const quickCells=summary.querySelectorAll('.nr-quick-grid .nr-cell');['signal','ping','loss'].forEach((key,i)=>{const trend=miniTrend(saved,l,key);if(trend)quickCells[i]?.append(trend)});
  clearTimeout(ageTimer);function age(){if(dead||document.hidden||displayed!==s)return;const ms=Math.max(0,performance.now()-displayMono),n=summary.querySelector('.nr-quick-age'),status=linkState;if(n){n.classList.toggle('stale',ms>12000);}if(n)n.textContent='Последний живой замер: '+unit(Math.floor(ms/1000),'с')+' назад'+(ms>12000?' · данные устарели':'');if(ms>12000&&status){silenceBranches();setLink('Нет свежего замера',false);map.querySelector('.nr-map-flow')?.classList.remove('connected','flow-rx','flow-tx');for(const n of map.querySelectorAll('.nr-flow-metric strong,.nr-map-band strong'))n.textContent='—';const description=map.querySelector('.nr-map-flow>strong');if(description)description.textContent='Нет свежих данных';for(const n of summary.querySelectorAll('.nr-quick-grid dd'))n.textContent='—';modal.update(null,displayWall,false,false)}ageTimer=setTimeout(age,1000)}age()
 }
 function present(s,record){
  const focused=document.activeElement?.dataset?.detail,focusedBand=document.activeElement?.dataset?.mapBand,primaryLink=primary(s.links);
  if(updateNetworkMap(map.firstElementChild,s,primaryLink,mapRates,bandRates))resizeMap();else{detachMap();map.replaceChildren(networkMap(s,primaryLink,mapRates,bandRates,modal.open,modal.openBand));observeMap()}
  // Primary PHY, duration and interface metadata are retained in diagnostics; secondary links still have their own detail buttons.
  const additional=s.links.filter(link=>link!==primaryLink);
  lb.replaceChildren(...(primaryLink?[el('dl','nr-stats nr-linkstats',[cell('PHY приём',unit(primaryLink.rxPhy,'Мбит/с')),cell('PHY передача',unit(primaryLink.txPhy,'Мбит/с')),cell('Канал / ширина',unit(primaryLink.channel,'')+' / '+unit(primaryLink.width,'МГц')),cell('Подключение',dur(primaryLink.seconds)),cell('Интерфейс',primaryLink.ifname)])]:[]),...(additional.length?infoRows(additional,modal.open):[]));
  wireless.update(s,saved);if(focusedBand){const target=Array.from(map.querySelectorAll('button[data-map-band]')).find(b=>b.dataset.mapBand===focusedBand);if(target&&document.activeElement!==target)target.focus({preventScroll:true})}if(focused){const target=Array.from(root.querySelectorAll('button[data-detail]')).find(b=>b.dataset.detail===focused);if(target&&document.activeElement!==target)target.focus({preventScroll:true})}
  const b=s.system,l=primary(s.links);
  const uplink=l&&l.status==='up',lan=s.network;
  identityBox.replaceChildren(el('div','nr-id-main',[el('div','nr-brandmark',[icon('router')]),el('div','',[el('p','nr-k','Nightfall · Профиль устройства'),el('h2','',b.model||'OpenWrt'),el('p','nr-min',[b.hostname?named('host',b.hostname):'',b.board].filter(Boolean).join(' · ')||'—'),el('div','nr-id-tags',[chip(uplink?(l.four===true?'WDS подключён':'Wi-Fi uplink подключён'):l&&l.status==='down'?'Uplink отключён':'Uplink не подтверждён',uplink?'ok':'warn'),el('span','nr-tag',b.firmware?'OpenWrt '+b.firmware:'OpenWrt')])])]),
  el('div','nr-id-details',[el('div','nr-id-detail',[icon('clock'),el('div','',[el('p','nr-k','Время работы'),el('strong','',dur(b.uptime))])]),el('div','nr-id-detail',[icon('network'),el('div','',[el('p','nr-k','LAN · управление'),el('strong','',addrMask(lan&&lan.ipv4&&lan.ipv4[0]))])]),el('div','nr-id-detail nr-kernel',[icon('cpu'),el('div','',[el('p','nr-k','Ядро'),el('strong','',b.kernel||'—')])])]));
  const restoreLanHint=nb.contains(document.activeElement)&&document.activeElement?.tagName==='SUMMARY';nb.replaceChildren(...networkInfo(s.network,b));if(restoreLanHint)nb.querySelector('.nr-hint>summary')?.focus({preventScroll:true});
  quality.replaceChildren(linkDiag(saved,l));log.update(saved,s);renderSummary(s);if(!record)modal.update(s,displayWall,false,false);
 }
 async function refresh(){if(dead||busy||document.hidden||!root.isConnected)return;clearTimeout(timer);busy=true;retry.disabled=true;if(!seek.active()){refreshHistory();refreshNames();modal.poll()}const generation=bandGeneration,visibleEpoch=visibilityEpoch;
 try{const s=await sample();if(!valid(s))throw Error('format');if(dead||document.hidden||visibleEpoch!==visibilityEpoch)return;
  state.hidden=s.wirelessOk;state.textContent='Нет данных от iw. Радиосети не показаны; системные показатели доступны.';
  const mono=performance.now();bandRates=gap||generation!==bandGeneration?{}:bandDirections(bandPrevious,s,mono-bandPreviousMono);if(generation===bandGeneration){bandPrevious=s;bandPreviousMono=mono}displayed=s;displayMono=mono;displayWall=Date.now();mapRates=rates(prev,s,primary(s.links));present(s,true);
  const b=s.system,pr=prev&&prev.system,c=cpu(pr,b),l=primary(s.links),r=rates(prev,s,l);
  metrics.replaceChildren(...systemMetrics(b,c));updates.resources(b,s.ledNight);
  const wall=Date.now();graph.add({wall,id:identity(l),signal:identity(l)&&ok(l.signal)?l.signal:null,rx:r.rx,tx:r.tx,rxPhy:identity(l)&&ok(l.rxPhy)?l.rxPhy:null,txPhy:identity(l)&&ok(l.txPhy)?l.txPhy:null,gap});modal.update(s,wall,gap,true,r);prev=s;gap=false;seek.add(l);warn.update(s,l,saved);night.update(s.ledNight,b);ledLine.textContent='Светодиоды: '+(Object.hasOwn(ledText,s.leds)?ledText[s.leds]:'индикация выключена');
  foot.textContent='Обновлено '+clock.format(wall)+' · интервал '+(seek.active()?1:5)+' с';
 }catch(_){if(dead||document.hidden||visibleEpoch!==visibilityEpoch)return;seek.lost();warn.reset();alerts.hidden=true;clear();state.hidden=false;state.textContent='Снимок недоступен. Проверьте вход в LuCI и права чтения.';prev=null;gap=true;modal.update(null,Date.now(),true,true);graph.add({wall:Date.now(),id:null,signal:null,rx:null,tx:null,rxPhy:null,txPhy:null,gap:true});foot.textContent='Нет свежего снимка.'}
 finally{busy=false;retry.disabled=false;if(!dead&&!document.hidden)timer=setTimeout(refresh,visibleEpoch!==visibilityEpoch?0:seek.active()||quick&&prev?1000:ms);if(prev)quick=false}}
 retry.onclick=refresh;requestAnimationFrame(()=>{if(!root.isConnected){dispose();return;}document.body.classList.add('nr-overview-active');brand=shellBrand();root.classList.toggle('nr-page-hidden',document.hidden);observer.observe(document.body,{childList:true,subtree:true});updates.start();ledAccess();namesAccess();refresh()});return root;
}
return view.extend({handleSaveApply:null,handleSave:null,handleReset:null,render:setup});
