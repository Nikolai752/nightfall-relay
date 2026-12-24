'use strict';
'require view';
'require rpc';

/* SPDX-License-Identifier: Apache-2.0. Narrow, foreground-only dashboard for LuCI.
 * SVG stroke, time grid and accent area adapted from Nightfall Resource Monitor.
 * Browser receives only a local, read-only snapshot. No CDN, plugins or stored telemetry. */
const sample = rpc.declare({object:'nightfall.relay',method:'snapshot',reject:true});
const readHistory=rpc.declare({object:'nightfall.relay',method:'history',reject:true});
const readClientHistory=rpc.declare({object:'nightfall.relay',method:'clientHistory',params:['ifname','mac'],reject:true});
const setLedNight=rpc.declare({object:'nightfall.relay',method:'ledNight',params:['from','to'],reject:true});
const historyInterval=30000;
const updateAccess=rpc.declare({object:'session',method:'access',params:['scope','object','function'],expect:{access:false}});
const updateStatus=rpc.declare({object:'nightfall.relay.update',method:'status',reject:true});
const updateCheck=rpc.declare({object:'nightfall.relay.update',method:'check',params:['automatic'],reject:true});
const updateInstall=rpc.declare({object:'nightfall.relay.update',method:'install',params:['version','sha256'],reject:true});

const ms=5000, cap=301, svgNS='http://www.w3.org/2000/svg';
const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
const clock=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const ok=n=>typeof n==='number' && Number.isFinite(n);
const unit=(n,u)=>ok(n)?fmt.format(n)+(u?' '+u:''):'—';
// Per-browser conveniences only; nothing is written to the router.
function load(k,d){try{const v=JSON.parse(localStorage.getItem('nightfall-relay:'+k));if(k==='privacyMode'&&['none','addresses','screenshot'].includes(v))return v;if(typeof d==='boolean')return typeof v==='boolean'?v:d;
 if(k==='names'&&v&&typeof v==='object'&&!Array.isArray(v))return Object.fromEntries(Object.entries(v).filter(([a,b])=>/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(a)&&typeof b==='string'&&b.length<=40).slice(0,512));
 if(k==='places'&&Array.isArray(v))return v.filter(x=>x&&typeof x.name==='string'&&x.name.length<=30&&Number.isFinite(x.signal)&&x.signal>=-150&&x.signal<=0).slice(-8).map(x=>({name:x.name,signal:x.signal,...(Number.isFinite(x.min)&&Number.isFinite(x.max)&&x.min>=-150&&x.max<=0&&x.max>=x.min?{min:x.min,max:x.max,spread:x.max-x.min}:{}),...(typeof x.id==='string'&&x.id.length<=64?{id:x.id}:{})}));
 return d}catch(_){return d}}
function store(k,v){try{localStorage.setItem('nightfall-relay:'+k,JSON.stringify(v))}catch(_){}}
// Presentation only: keep actual identities for association matching and RPC.
let privacyMode='none';
const aliases={client:new Map(),ssid:new Map(),place:new Map(),host:new Map()};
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
 pulse:['M2 12h5l3-7 4 14 3-7h5'],shield:['M12 2 4 5v6c0 5 4 8.4 8 11 4-2.6 8-6 8-11V5z','m8.7 11.7 2.2 2.2 4.7-5'],
 bolt:['M13 2L5 14h6l-1 8 9-13h-6z']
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
 const body=el('details','nr-card nr-journal');body.append(el('summary','',[heading('Журнал событий','Последний час','clock')]));
 const content=el('div','nr-journal-content'),feed=el('div','nr-event-feed');
 const explain=fold('journal-help','nr-journal-explain',[el('span','','О событиях')],[el('p','nr-note','События наблюдаются между двумя замерами; указан интервал, а не точное время. Неполные снимки не подтверждают уход клиента. История последнего часа хранится в RAM.')]);
 content.append(feed,explain);body.append(content);
 function update(h,s){
  const events=h&&h.state==='ok'?h.events.filter(e=>e&&Number.isSafeInteger(e.epoch)&&Number.isSafeInteger(e.previousEpoch)&&e.previousEpoch<=e.epoch&&e.epoch>=h.now-3600&&e.epoch<=h.now).sort((a,b)=>b.epoch-a.epoch):[];
  const names=new Map();if(s)for(const a of s.aps)for(const c of a.clients||[])if(c.name)names.set(c.mac,c.name);
  const title={'wds-up':'WDS снова наблюдается','wds-down':'WDS отключён','wds-peer':'Смена WDS-узла / канала',join:'Клиент появился',leave:'Клиент перестал наблюдаться',band:'Смена диапазона'};
  const tone={'wds-up':'good','wds-down':'warn','wds-peer':'change',join:'good',leave:'change',band:'change'};
  const scroll=feed.querySelector('.nr-event-list')?.scrollTop||0;
  const rows=events.filter(e=>Object.hasOwn(title,e.type)).map(e=>{
   const start=clock.format(e.previousEpoch*1000),end=clock.format(e.epoch*1000);
   const elapsed=el('span','nr-event-time',[el('time','',start),el('time','','– '+end)]);
   elapsed.title='Интервал наблюдения: '+start+' – '+end;
   elapsed.firstChild.dateTime=new Date(e.previousEpoch*1000).toISOString();elapsed.lastChild.dateTime=new Date(e.epoch*1000).toISOString();
   return el('li','nr-event nr-event--'+tone[e.type],[elapsed,el('i','nr-event-dot'),el('div','nr-event-copy',[el('strong','',title[e.type]),e.mac?el('span','nr-meta',(privacyMode==='screenshot'?named('client',names.get(e.mac),e.mac):(names.get(e.mac)?mask(names.get(e.mac))+' · ':'')+addrMask(e.mac,'mac'))):null,e.type==='band'?el('span','nr-min',band(e.from)+' → '+band(e.to)):null])])
  });
  const list=rows.length?el('ul','nr-event-list',rows):null;
  feed.replaceChildren(...[h&&(h.truncated||h.complete===false)?el('p','nr-state','История может быть неполной; отображаются только подтверждённые наблюдения.'):null,list||el('p','nr-note',h&&h.state==='ok'?'Подтверждённых событий нет.':historyNotice(h))].filter(Boolean));if(list)list.scrollTop=scroll;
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
 el('div','nr-topology',[endpoint('source',up?(l.ssid?named('ssid',l.ssid):'Имя сети скрыто'):'Нет подключения',addrMask(l.bssid,'mac')),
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
   const attempts=points.filter(p=>p.epoch<=point.epoch&&p.epoch>=point.epoch-300&&samePeer(p,l)&&p.gateway===point.gateway&&(p.ping==='ok'||p.ping==='loss'));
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
function networkMap(s,l,r,open,selectBand){
 const known=!!identity(l),rx=known?r.rx:null,tx=known?r.tx:null;
 const endpoint=(kind,title,sub)=>el('div','nr-map-node '+kind,[hardware(kind),el('strong','',title),el('span','nr-min',sub)]);
 // iw only identifies the upstream SSID/BSSID, not the hardware model.
 const source=known?(l.ssid?'SSID · '+named('ssid',l.ssid):'Скрытая сеть'):'Узел не подтверждён';
 const kind=l?.four===true?'WDS · 4 адреса':l?.four===false?'Wi-Fi uplink':'WDS не подтверждён';
 const flow=el('div','nr-linkway nr-map-flow '+(known?'connected':'')+(ok(rx)&&rx>0?' flow-rx':'')+(ok(tx)&&tx>0?' flow-tx':''),
  [el('strong','',kind),el('span','nr-min',l?band(l.mhz):'Нет данных'),el('div','nr-linkdots',[el('span','nr-flow-arrow rx'),el('span','nr-flow-arrow tx')]),el('small','',known?'Канал '+unit(l.channel,''):l?.status==='down'?'Отключён':'Нет подтверждения')]);
 const lines=flow.querySelector('.nr-linkdots');lines.title='RX/TX — изменение счётчиков uplink за интервал, а не PHY или скорость интернета.';
 const metric=(label,v,tone)=>el('span','nr-flow-metric '+tone,[icon('arrow',tone),label+' ',el('strong','',unit(v,'Мбит/с'))]);
 const branches=el('div','nr-map-bands',[el('span','nr-k','Клиенты Wi-Fi')]);
 const keys=['2.4','5','6','other','unknown'].filter(k=>s.aps.some(a=>radioBand(a)===k));
 for(const k of keys){
  const aps=s.aps.filter(a=>radioBand(a)===k);
  // These are associations, not a deduplicated person/device count.
  const n=aps.reduce((n,a)=>n+(a.stationsOk?a.clients.length:0),0),partial=!s.wirelessOk||aps.some(a=>!a.stationsOk||a.limited);
  const label=partial?(n?'≥ '+n:'—'):String(n),b=el('button','nr-map-band '+bandTone(aps[0]),[icon('wifi'),el('span','',bandLabels[k]),el('strong','',label),icon('arrow','next')]);
  b.type='button';b.dataset.mapBand=k;b.setAttribute('aria-label','Показать клиентов: '+bandLabels[k]);b.title=partial?'Неполные данные о подключениях':'Количество подключений к этому ретранслятору';b.onclick=()=>selectBand(k);branches.append(b)
 }
 if(!keys.length)branches.append(el('span','nr-min',s.wirelessOk?'Точки доступа не обнаружены':'Нет данных о точках доступа'));
 const split=sv('svg',{class:'nr-map-branch',viewBox:'0 0 100 80',preserveAspectRatio:'none','aria-hidden':'true'});
 // A branch for each visible radio-band group; not an RF link or a traffic estimate.
 if(keys.length){split.append(sv('path',{d:'M0 40H26',fill:'none',stroke:'currentColor','vector-effect':'non-scaling-stroke'}));keys.forEach((_,i)=>{const y=keys.length===1?40:8+i*64/(keys.length-1);split.append(sv('path',{d:'M26 40 C54 40 40 '+y+' 70 '+y+' H100',fill:'none',stroke:'currentColor','vector-effect':'non-scaling-stroke'}))})}
 const fork=el('span','nr-map-fork',split);fork.setAttribute('aria-hidden','true');fork.dataset.bandCount=String(keys.length);
 const dots=el('div','nr-map-dots');dots.setAttribute('aria-hidden','true');
 const topology=el('div','nr-map',[endpoint('router','Основной роутер',source),flow,endpoint('relay',s.system.model||'OpenWrt','Этот ретранслятор'),fork,branches,dots]);
 const detail=l?detailButton('link|'+l.ifname+'|'+(l.bssid||''),open):null;if(detail){detail.replaceChildren(icon('info'),el('span','nr-tool-label','Подробнее'));detail.setAttribute('aria-label','Подробнее');detail.title='Подробнее о магистрали'}
 const buttons=el('div','nr-map-controls',[detail]);
 return el('div','nr-map-area',[topology,el('div','nr-map-caption',[el('span','nr-min nr-traffic-label','Трафик uplink'),metric('Приём',rx,'rx'),metric('Передача',tx,'tx'),buttons])]);
}

function signalColor(n){return !ok(n)?'':n>=-67?'good':n>=-78?'fair':'weak'}
function signalBars(n){const k=!ok(n)?0:n>=-55?4:n>=-67?3:n>=-78?2:1;
 return el('span','nr-signal '+signalColor(n),[el('span','nr-bars',Array.from({length:4},(_,i)=>el('i',i<k?'on':''))),el('strong','',unit(n,'дБм'))]);}
function radioBand(a){const f=a.mhz;if(!ok(f))return 'unknown';if(f>=2400&&f<2500)return '2.4';if(f>=4900&&f<5925)return '5';if(f>=5925&&f<=7125)return '6';return 'other'}
const bandLabels={'all':'Все','2.4':'2,4 ГГц','5':'5 ГГц','6':'6 ГГц','other':'Другой','unknown':'Не определён'};
function bandTone(a){return radioBand(a)==='2.4'?'purple':radioBand(a)==='6'?'teal':'blue'}
function associationRow(c,a,open){const tone=bandTone(a),avatar=el('span','nr-avatar '+tone,privacyMode==='screenshot'?icon('device'):c.name?Array.from(String(c.name))[0].toUpperCase():icon('device'));
 const row=el('button','nr-row nr-row-button nr-shared-row',[
 el('div','nr-client',[avatar,el('div','',[el('strong','',privacyMode==='screenshot'?named('client',c.name,c.mac):(c.name?mask(c.name):addrMask(c.mac,'mac'))),c.name&&privacyMode!=='screenshot'?el('span','nr-meta',addrMask(c.mac,'mac')):null])]),
 el('div','nr-client-band',el('span','nr-bandbadge '+tone,band(a.mhz))),
 el('div','nr-client-signal',signalBars(c.signal)),
 el('div','nr-client-speed',[el('span','',[icon('arrow','rx'),unit(c.rxPhy,'')]),el('span','',[icon('arrow','tx'),unit(c.txPhy,'')]),el('small','nr-min','Мбит/с')]),
 el('div','nr-client-time',[el('span','nr-time-label','Подключено'),el('strong','',dur(c.seconds))]),icon('arrow','nr-chevron')]);
 row.type='button';row.dataset.detail='client|'+a.ifname+'|'+c.mac;row.setAttribute('aria-label','Подробнее: '+(privacyMode==='screenshot'?named('client',c.name,c.mac):(c.name?mask(c.name):addrMask(c.mac,'mac'))));row.onclick=()=>open(row.dataset.detail,row);return row;}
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
 function entries(){if(!snapshot)return [];return snapshot.aps.filter(a=>a.stationsOk).flatMap(a=>a.clients.map(c=>({a,c,key:radioBand(a)}))).sort((x,y)=>(x.c.name||x.c.mac).localeCompare(y.c.name||y.c.mac,'ru')||x.c.mac.localeCompare(y.c.mac)||x.a.ifname.localeCompare(y.a.ifname))}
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
  rows.replaceChildren(...(shown.length?shown.slice(page*pageSize,(page+1)*pageSize).map(x=>associationRow(x.c,x.a,open)):[el('div','nr-empty nr-empty-small nr-list-empty',[glyph('device'),el('div','',[el('strong','',incomplete?'Нет подтверждённых клиентов':'Нет подключённых клиентов'),el('p','nr-min',selected==='all'?(incomplete?'Часть данных недоступна.':'Активные точки доступа пока без клиентов.'):'В выбранном диапазоне')])])]));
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
function systemMetrics(b,c){const ram=ok(b.memKiB)&&ok(b.availableKiB)?b.memKiB-b.availableKiB:null, disk=ok(b.overlayKiB)&&ok(b.overlayAvailableKiB)?b.overlayKiB-b.overlayAvailableKiB:null;
 return [meter('Процессор',unit(c,'%'),'Загрузка между замерами',c,'cpu','blue'),meter('Память',unit(ok(ram)?ram/1024:null,'МиБ')+(ok(ram)?' занято':''),'Доступно '+unit(ok(b.availableKiB)?b.availableKiB/1024:null,'МиБ')+' / '+unit(ok(b.memKiB)?b.memKiB/1024:null,'МиБ'),pct(ram,b.memKiB),'ram','purple'),meter('Температура',unit(b.tempC,'°C'),b.sensor||'Датчик не определён',null,'temp','orange'),meter('Хранилище',unit(ok(b.overlayAvailableKiB)?b.overlayAvailableKiB/1024:null,'МиБ')+' своб.',unit(ok(b.overlayKiB)?b.overlayKiB/1024:null,'МиБ')+' overlay всего',pct(disk,b.overlayKiB),'disk','teal')];}
function networkInfo(n,b){
 if(!n)return [el('p','nr-note','Интерфейс LAN не обнаружен.'),el('p','nr-note','IPv4-маршрут по умолчанию: '+(b.ipv4Default===true?'есть':b.ipv4Default===false?'нет':'неизвестно'))];
 const addr=(v)=>Array.isArray(v)&&v.length?v.map(x=>el('span','nr-address',addrMask(x))):'—';
 const mode=x=>({server:'Сервер',relay:'Relay',hybrid:'Hybrid',disabled:'Отключено'})[x]||'—';
 const d=n.dhcp==='disabled'?'Отключён в LAN':n.dhcp==='configured'?'Настроен в LAN':'Не подтверждён';
 return [el('div','nr-line',[el('div','nr-titleline',[el('strong','nr-h',n.device),hint('lan-route','IPv4-маршрут по умолчанию: '+(b.ipv4Default===true?'есть':b.ipv4Default===false?'нет':'неизвестно')+'. Интернет не проверялся.')]),chip(n.state==='up'?'Активен':n.state==='down'?'Неактивен':'Состояние не определено',n.state==='up'?'ok':'warn')]),
 el('p','nr-min',n.bridge?'Мост LAN'+(ok(n.ports)?' · портов: '+n.ports:''):'Интерфейс LAN'),el('dl','nr-stats nr-network-stats',[cell('IPv4',addr(n.ipv4)),cell('IPv6',addr(n.ipv6)),cell('Шлюз LAN (IPv4)',addrMask(n.gateway4)),cell('MAC интерфейса',addrMask(n.mac,'mac')),cell('DHCPv4',d),...(n.dhcp==='configured'?[cell('Локальные IPv4-аренды',unit(n.leases4,''))]:[]),...(n.dhcp6?[cell('DHCPv6',mode(n.dhcp6))]:[]),...(n.ra?[cell('RA',mode(n.ra))]:[])]),...(n.dhcp==='disabled'?[el('p','nr-note','DHCP на LAN выключен. Аренды выдаёт другое устройство; смотрите их на основном роутере.')]:[])];
}
function chart(suffix='main',client=false){
 const sel=choose(client?'Показатель графика клиента':'Показатель графика',[['signal','Сигнал'],['phy','PHY RX / TX'],...(!client?[['latency','Задержка LAN'],['snr','SNR'],['traffic','Трафик RX / TX'],['rx','Приём'],['tx','Передача']]:[])]);
 const range=choose(client?'Период графика клиента':'Период графика',[['5','5 мин'],['15','15 мин'],['60','60 мин']]);
 let mode='signal';
 const ranges=[['5','5 мин'],['15','15 мин'],['60','1 час']],mainModes=[['signal','Сигнал'],['latency','Пинг'],['phy','PHY']];
 const button=(cl,value,label,aria,run)=>{const b=el('button',cl,label);b.type='button';b.dataset.value=value;b.setAttribute('aria-label',aria);b.setAttribute('aria-pressed','false');b.onclick=run;return b};
 const rangeButtons=ranges.map(([v,t])=>button('nr-range-btn',v,t,'Период: '+t,()=>{range.value=v;range.onchange()}));
 const modeButtons=mainModes.map(([v,t])=>button('nr-mode-tab',v,t,'Показатель: '+t,()=>{sel.value=v;sel.onchange()}));
 const headRange=el('div','nr-chart-head-range',rangeButtons);headRange.setAttribute('role','group');headRange.setAttribute('aria-label','Период графика');
 if(!client){sel.classList.add('nr-chart-extra');sel.prepend(option('','Ещё'));sel.options[0].disabled=true;sel.value=''}
 function updateControls(){for(const b of rangeButtons){b.disabled=range.disabled;b.setAttribute('aria-pressed',String(range.value===b.dataset.value))}for(const b of modeButtons)b.setAttribute('aria-pressed',String(mode===b.dataset.value));if(!client&&mainModes.some(([key])=>key===mode))sel.value=''}
 const axes=el('div','nr-axis'),legend=el('div','nr-chart-legend'),tip=el('div','nr-tip','Ожидание первого замера'),live=[],labels=el('div','nr-charttime'),source=el('span','','');
 const svg=sv('svg',{class:'nr-plot',viewBox:'0 0 300 100',preserveAspectRatio:'none',tabindex:'0',role:'img','aria-label':'История линии связи; стрелки влево и вправо выбирают замер'});
 const defs=sv('defs',{});for(const [id,color] of [['nr-chart-area-'+suffix,'var(--acc)'],['nr-chart-tx-area-'+suffix,'var(--violet)']]){
  const g=sv('linearGradient',{id,x1:'0%',x2:'0%',y1:'0%',y2:'100%'});for(const [off,op] of [['0%','.25'],['100%','0']])g.append(sv('stop',{offset:off,'stop-color':color,'stop-opacity':op}));defs.append(g);}
 svg.append(defs);
 for(let i=0;i<5;i++)svg.append(sv('line',{class:'grid',x1:0,x2:300,y1:i*25,y2:i*25}));
 for(let i=0;i<=5;i++)svg.append(sv('line',{class:'grid',x1:i*60,x2:i*60,y1:0,y2:100}));
 const layer=sv('g',{});svg.append(layer);
 const summary=el('div','nr-chart-summary'),filled=el('span','nr-min nr-history-fill');
 const gapKey=el('p','nr-min nr-gap-key',[el('i',''),'Перерыв / нет замера',el('i','nr-mean-key'),'Пунктир: среднее сигнала']);
 const foot=el('div','nr-chartfoot',[tip,source,filled]);
 const frame=el('div','nr-chartframe',[axes,svg]);
 let body;
 if(client){body=el('div','',[el('div','nr-bar',[legend,el('div','nr-chart-controls',[range,sel])]),frame,labels,gapKey,summary,foot]);}
 else{
  // Compact chart actions, with full statistics/how to read data one click away.
  const tabs=el('div','nr-chart-topline',[...modeButtons,sel]);tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Показатели графика');
  const more=fold('chart-meta','nr-chart-disclosure',[el('span','','Данные и пояснения')],[gapKey,summary,filled]);
  body=el('div','nr-chart-shell',[tabs,frame,labels,el('div','nr-chart-bottomline',[legend,foot]),more]);
 }
 let selected=null,now=0,history=[],saved=null,span=300000,largeChoice='5';const hiddenCurves=new Set();
 function draw(){
  const keys=mode==='signal'?['signal']:mode==='phy'?['rxPhy','txPhy']:mode==='traffic'?['rx','tx']:[mode], sig=mode==='signal', snrMode=mode==='snr',latency=mode==='latency',label=sig?'дБм':snrMode?'дБ':latency?'мс':'Мбит/с', traffic=['traffic','rx','tx'].includes(mode);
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
  labels.replaceChildren(...Array.from({length:6},(_,i)=>el('span','',i===5?'Сейчас':'−'+(minutes-minutes*i/5)+(i===0?' мин':''))));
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
  axes.replaceChildren(...Array.from({length:5},(_,i)=>el('span','',unit(max-(max-min)*i/4,''))));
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
  tip.textContent=has?clock.format(active.wall)+(active.gap?' · новый сегмент':''):(candidate?clock.format(candidate.wall)+' · '+gapNote:backgroundOnly?historyNotice(saved):'Замера нет');
  tip.title=(has?keys.map(k=>display(k)+': '+unit(active[k],label)).join(' · ')+' · ':'')+'Пропуски не заполняются.';

  if(has&&selected!=null){layer.append(sv('line',{class:'pin',x1:x(active),x2:x(active),y1:0,y2:100}));for(const k of keys)if(!hiddenCurves.has(k)&&ok(active[k]))layer.append(sv('circle',{cx:x(active),cy:y(active,k),r:3,class:color(k)}));}
 }
 function at(e){if(!history.length)return;const rect=svg.getBoundingClientRect();const target=now-span+(e.clientX-rect.left)/rect.width*span;selected=history.reduce((a,b)=>Math.abs(a.wall-target)<=Math.abs(b.wall-target)?a:b).wall;draw()}
 svg.addEventListener('pointermove',at);svg.addEventListener('pointerdown',at);svg.addEventListener('pointerleave',()=>{selected=null;draw()});
 svg.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End','Escape'].includes(e.key)||!history.length)return;e.preventDefault();
 let i=selected==null?history.length-1:history.findIndex(p=>p.wall===selected);if(e.key==='Home')i=0;else if(e.key==='End')i=history.length-1;else if(e.key==='ArrowLeft')i--;else if(e.key==='ArrowRight')i++;
 selected=e.key==='Escape'?null:history[Math.max(0,Math.min(history.length-1,i))].wall;draw()});
 sel.onchange=()=>{if(!sel.value)return;mode=sel.value;const traffic=['traffic','rx','tx'].includes(mode);if(traffic&&!range.disabled){largeChoice=range.value;range.value='5'}else if(!traffic&&range.disabled)range.value=largeChoice;range.disabled=traffic;selected=null;hiddenCurves.clear();updateControls();draw()};
 range.onchange=()=>{selected=null;updateControls();draw()};updateControls();draw();
 return {body,headRange,add(p){if(live.length&&p.wall<=live[live.length-1].wall)live.length=0;live.push(p);while(live.length>cap||p.wall-live[0].wall>300000)live.shift();draw()},history(h){saved=h;draw()}};
}
function details(root,renamed){
 const dialog=el('dialog','nr-dialog'), frame=el('div','nr-dialog-frame'), title=el('h2','', 'Подробности');title.id='nr-dialog-title';
 const close=el('button','nr-control nr-close','×');close.type='button';close.setAttribute('aria-label','Закрыть окно');
 const content=el('div','nr-dialog-content'), chartBox=el('div','nr-dialog-chart'), subtitle=el('p','nr-modal-subtitle');subtitle.hidden=true;
 const input=el('input','nr-control');input.maxLength=40;input.placeholder='Например, Телевизор';input.setAttribute('aria-label','Своё имя устройства');
 const form=el('form','nr-line nr-rename',[input,el('button','nr-control','Сохранить имя')]);
 form.onsubmit=e=>{e.preventDefault();if(!selected||!selected.startsWith('client|'))return;const mac=selected.split('|')[2],names=load('names',{}),v=input.value.trim();if(v)names[mac]=v;else delete names[mac];store('names',names);renamed()};
 dialog.setAttribute('aria-labelledby',title.id);frame.append(el('div','nr-dialog-head',[el('div','',[el('p','nr-k accent','Nightfall · Подробнее'),title,subtitle]),close]),form,content,chartBox);dialog.append(frame);root.append(dialog);
 let selected=null, latest=null, latestWall=null, latestRates=null, dgraph=null, focusKey=null, saved=null, uplinkHistory=null, historyAt=-Infinity, token=0;
 function find(s,key){if(!s||!key)return null;
  const [type,ifname,mac]=key.split('|');if(type==='link'){const l=s.links.find(l=>l.ifname===ifname&&(l.bssid||'')===mac);return l?{type,l}:null;}
  const a=s.aps.find(a=>a.ifname===ifname&&a.stationsOk),c=a&&a.clients.find(c=>c.mac===mac);return c?{type,a,c}:null;
 }
 function setLinkHistory(){if(!dgraph||!selected||!selected.startsWith('link|'))return;const [,ifname,bssid]=selected.split('|');saved=uplinkHistory?{...uplinkHistory,samples:uplinkHistory.samples.map(p=>p.ifname===ifname&&p.bssid===bssid?p:{...p,id:null,gap:true})}:null;dgraph.history(saved)}
 function poll(){if(!selected||!dialog.open||document.hidden||!root.isConnected)return;if(selected.startsWith('link|')){setLinkHistory();update(latest,latestWall,false,false);return}if(performance.now()-historyAt<historyInterval)return;
  historyAt=performance.now();const t=++token,[,ifname,mac]=selected.split('|');
  Promise.resolve().then(()=>readClientHistory(ifname,mac)).then(historyData,()=>historyData(null)).then(h=>{if(t!==token||!dialog.open||document.hidden||!root.isConnected)return;saved=h;dgraph?.history(h);update(latest,latestWall,false,false)});
 }
 function update(s,wall,gap,record,linkRates){latest=s;latestWall=wall;if(record)latestRates=linkRates||null;if(!selected||!dialog.open)return;const m=find(s,selected);
  if(!m){title.textContent='Подключение не подтверждено';subtitle.hidden=true;content.replaceChildren(el('p','nr-state','Объект больше не представлен в свежем снимке.'));if(dgraph&&record)dgraph.add({wall,id:null,gap:true});return;}
  const data=m.type==='client'?m.c:m.l, a=m.type==='client'?m.a:null;
  const currentRates=!a&&s&&identity(data)&&identity(data)===identity(primary(s.links))&&latestRates?latestRates:{rx:null,tx:null};
  const rawHistory=freshHistory(saved), p=a?(rawHistory&&rawHistory.id===a.ifname+'|'+data.mac+'|'+a.mhz?rawHistory:null):matchedHistory(saved,data);
  title.textContent=m.type==='client'?(privacyMode==='screenshot'?named('client',data.name,data.mac):(data.name?mask(data.name):addrMask(data.mac,'mac'))):(data.four===true?'Магистраль WDS':'Магистраль Wi-Fi');form.hidden=m.type!=='client'||privacyMode==='screenshot';
  content.classList.toggle('nr-modal-link',!a);dialog.classList.toggle('nr-link-dialog',!a);
  subtitle.hidden=!!a;subtitle.textContent=a?'':'Связь между роутером и ретранслятором';
  const peerKnown=!a&&!!identity(data);
  const status=el('div','nr-dialog-status',[glyph(a?'device':'router','blue'),el('div','',[chip(a?'Локальная станция':peerKnown?'Связь есть':data.status==='down'?'Нет соединения':'Нет подтверждения',a||peerKnown?'ok':'warn'),el('p','nr-min',band(a?a.mhz:data.mhz))])]);
  content.replaceChildren(status,...(!a?[el('div','nr-modal-map',[el('div','nr-map-node router',[hardware('router'),el('strong','','Основной роутер'),el('span','nr-min',peerKnown&&data.ssid?'SSID · '+named('ssid',data.ssid):'—')]),el('div','nr-modal-connection '+(peerKnown?'connected':''),[el('strong','',(data.four===true?'WDS':data.four===false?'Wi-Fi':'Uplink')+' · '+band(data.mhz)),el('div','nr-modal-wire')]),el('div','nr-map-node relay',[hardware('relay'),el('strong','',s.system.model||'OpenWrt')])])]:[]),
   el('dl','nr-stats nr-modal-stats',[...(a?[cell('MAC устройства',addrMask(data.mac,'mac')),cell('IPv4 по локальной аренде',addrMask(data.ip)),cell('SSID',named('ssid',a.ssid)),cell('Интерфейс',a.ifname),cell('Канал',unit(a.channel,'')),cell('Ширина',unit(a.width,'МГц'))]:[cell('BSSID',addrMask(data.bssid,'mac')),cell('Интерфейс',data.ifname),cell('Канал',unit(data.channel,'')),cell('Ширина',unit(data.width,'МГц')),cell('Режим',data.four===true?'WDS · 4 адреса':data.four===false?'Клиент Wi-Fi':'Не подтверждён')]),cell('Сигнал',signalBars(a||peerKnown?data.signal:null)),cell('PHY приём',unit(a||peerKnown?data.rxPhy:null,'Мбит/с')),cell('PHY передача',unit(a||peerKnown?data.txPhy:null,'Мбит/с')),cell('Время подключения',dur(a||peerKnown?data.seconds:null)),cell('Шум · фоновый замер',unit(p&&p.noise,'дБм')),cell('SNR · фоновый замер',unit(p&&p.snr,'дБ')),...(!a?[cell('Пинг шлюза',unit(p&&p.ping==='ok'?p.latency:null,'мс')),cell('Ответ шлюза',p?.ping==='ok'?'Есть ответ':p?.ping==='loss'?'Нет ответа':'Нет замера'),cell('Трафик uplink RX',unit(currentRates.rx,'Мбит/с')),cell('Трафик uplink TX',unit(currentRates.tx,'Мбит/с'))]:[])]),
   el('p','nr-note',a?'IP показывается только при однозначной локальной аренде. PHY и сигнал измерены на RE.':'Показатели локального интерфейса. PHY не является скоростью Интернета.'));
  if(!a){
   const all=content.querySelector('.nr-modal-stats'),important=el('dl','nr-stats nr-modal-stats nr-link-quality'),traffic=el('dl','nr-stats nr-modal-stats nr-link-traffic');
   for(const name of ['Сигнал','Пинг шлюза','Ответ шлюза']){
    const c=Array.from(all.children).find(n=>n.firstChild.textContent===name);if(c)important.append(c)
   }
   const attempts=pingAttempts(saved,p).filter(x=>x.epoch>=saved.now-300&&samePeer(x,data));
   important.append(cell('Потери за 5 минут',unit(attempts.length?100*attempts.filter(x=>x.ping==='loss').length/attempts.length:null,'%')));
   // A matching frequency alone does not prove which PHY belongs to an uplink.
   important.append(cell('Занятость эфира', 'Нет подтверждённых данных'));
   for(const [name,label,tone] of [['Трафик uplink RX','Приём','rx'],['Трафик uplink TX','Передача','tx']]){
    const c=Array.from(all.children).find(n=>n.firstChild.textContent===name),v=currentRates[tone];
    if(c){c.classList.add(tone);c.firstChild.replaceChildren(icon('arrow',tone),txt(label));c.lastChild.replaceChildren(el('strong','nr-modal-value',unit(v,'')),ok(v)?el('span','nr-modal-unit',' Мбит/с'):null);traffic.append(c)}
   }
   const qualityCard=el('section','nr-modal-card',[el('h3','nr-k','Качество связи'),important,el('p','nr-note','Занятость не показывается без подтверждённой привязки радиомодуля к uplink.')]);
   const trafficCard=el('section','nr-modal-card',[el('h3','nr-k','Трафик через ретранслятор'),traffic,el('p','nr-note','За интервал между двумя замерами; не PHY и не скорость интернета.')]);
   const extra=fold('modal-radio','nr-modal-extra',[el('span','','Радиолиния · PHY, канал, адреса')],[all]);
   const note=content.lastChild;content.insertBefore(qualityCard,note);content.insertBefore(trafficCard,note);content.insertBefore(extra,note);
  }
  if(dgraph&&record){const confirmed=m.type==='client'||data.status==='up';dgraph.add({wall,id:confirmed?(a?a.ifname+'|'+data.mac+'|'+a.mhz:identity(data)):null,signal:confirmed&&ok(data.signal)?data.signal:null,rxPhy:confirmed&&ok(data.rxPhy)?data.rxPhy:null,txPhy:confirmed&&ok(data.txPhy)?data.txPhy:null,gap})}
 }
 function open(key,button){token++;historyAt=-Infinity;saved=null;focusKey=key;selected=key;dgraph=chart('dialog',true);chartBox.replaceChildren(el('p','nr-k','История · 5 / 15 / 60 мин'),dgraph.body);const parts=key.split('|');form.hidden=parts[0]!=='client'||privacyMode==='screenshot';input.value=form.hidden?'':load('names',{})[parts[2]]||'';dialog.showModal();update(latest,latestWall??Date.now(),true,latestWall!=null,latestRates);poll();close.focus()}
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dialog.close();return}if(e.key!=='Tab')return;const candidates=Array.from(dialog.querySelectorAll('input,button:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter(n=>n.getClientRects().length);if(!candidates.length)return;const i=candidates.indexOf(document.activeElement);e.preventDefault();candidates[(i<0?0:(i+(e.shiftKey?-1:1)+candidates.length)%candidates.length)].focus()},true);
 close.onclick=()=>dialog.close();dialog.addEventListener('click',e=>{if(e.target===dialog){const r=frame.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}});
 dialog.addEventListener('close',()=>{token++;selected=null;dgraph=null;saved=null;chartBox.replaceChildren();const b=Array.from(root.querySelectorAll('button[data-detail]')).find(x=>x.dataset.detail===focusKey);const active=document.activeElement;if(active===document.body||!active||dialog.contains(active)||!root.contains(active)){if(b)b.focus();else root.querySelector('.nr-refresh')?.focus()}focusKey=null});
 return {open,update,poll,history(h){uplinkHistory=h;if(selected&&selected.startsWith('link|')){setLinkHistory();update(latest,latestWall,false,false)}},dispose(){token++;if(dialog.open)dialog.close();selected=null;dgraph=null}};
}
const updateEvery=6*60*60*1000, updatePoll=5000, updateAutoKey='nightfall-relay:update-auto:v1', updateLastKey='nightfall-relay:update-last-attempt:v1';
const updaterVersion='0.1.0-alpha18';
const updateStates=['unconfigured','unavailable','idle','checking','current','available','installing','success','error'];
const safeVersion=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9.+_-]{0,63}$/.test(v);
function signedOffer(s){return s&&s.state==='available'&&safeVersion(s.version)&&typeof s.sha256==='string'&&/^[a-fA-F0-9]{64}$/.test(s.sha256)?{version:s.version,sha256:s.sha256}:null}
function validUpdate(s){return s&&typeof s==='object'&&updateStates.includes(s.state)&&safeVersion(s.current)&&typeof s.configured==='boolean'}
function updateError(code){
 const labels={not_tar:'Обновление предназначено только для TAR-установок Relay.',worker_start:'Не удалось запустить задание обновления.',unsafe_state:'Временное состояние требует ручной проверки.',invalid_state:'Не удалось прочитать состояние.',offer_expired:'Срок предложения истёк; проверьте снова.',manifest_expired:'Срок подписи опубликованного манифеста истёк. Дождитесь его обновления владельцем.',interrupted:'Задание прервано. Проверьте установленную версию через SSH.',rollback_failed:'Откат не завершён. Остановитесь и проверьте журнал через SSH.',archive_invalid:'Неверный формат архива.',version_mismatch:'Версия после установки не подтверждена.',key_missing:'Нет ключа владельца релизов.',key_invalid:'Ключ владельца некорректен.',tools_missing:'На устройстве отсутствуют необходимые инструменты.',signature:'Подпись релиза не подтверждена.',signature_failed:'Подпись релиза не подтверждена.',manifest_invalid:'Манифест релиза некорректен.',hash_mismatch:'Контрольная сумма архива не совпала.',network:'Не удалось получить данные релиза.',download:'Не удалось загрузить релиз.',rate_limit:'Недавняя проверка уже выполнена; повторите позже.',permission:'Нет прав на обновление.',denied:'Нет прав на обновление.',busy:'Другая операция ещё выполняется.',space:'Недостаточно места для безопасного обновления.',install_failed:'Установка не завершена.',offer_changed:'Подписанное предложение изменилось; проверьте снова.'};
 return typeof code==='string'&&Object.hasOwn(labels,code)?labels[code]:(typeof code==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(code)?'Операция завершилась ошибкой: '+code+'.':'Операция не подтверждена. Проверьте состояние и используйте штатный SSH-способ при необходимости.');
}
function updater(root){
 const content=el('div','nr-update-content'),short=el('span','nr-update-glance',''),head=heading('Обновления Relay','Проверка и установка','refresh');
 const card=fold('updates','nr-card nr-update nr-secondary',[head,short],[content]);
 const mismatch=el('p','nr-version-warning');mismatch.hidden=true;mismatch.setAttribute('role','status');
 const showUpdate=el('button','nr-control','Открыть обновления');showUpdate.type='button';showUpdate.onclick=()=>{card.open=true;card.querySelector('summary').focus()};
 const versionLabel=el('span','');mismatch.append(versionLabel,showUpdate);
 const current=el('strong','nr-update-version','—'),readiness=el('dl','nr-update-readiness nr-stats'),status=chip('Ожидание',''),checked=el('span','nr-min','Последняя проверка: —'),offer=el('div','nr-update-offer'),message=el('p','nr-note nr-update-message','Запрашиваем состояние обновлений…');
 message.setAttribute('role','status');
 const check=el('button','nr-control',[icon('refresh'),'Проверить обновления']),install=el('button','nr-control nr-update-install','Установить'),refresh=el('button','nr-control nr-update-status',[icon('info'),'Обновить статус']),reload=el('button','nr-control nr-update-reload',[icon('refresh'),'Перезагрузить интерфейс']);
 for(const b of [check,install,refresh,reload])b.type='button';
 const auto=el('input','');auto.type='checkbox';auto.setAttribute('aria-label','Автопроверка обновлений');
 try{auto.checked=localStorage.getItem(updateAutoKey)==='1'}catch(_){}
 const toggle=el('label','nr-update-auto',[auto,el('span','',[el('strong','','Автопроверка'),el('small','nr-min','Только открытая страница · не чаще 6 ч')])]);
 content.append(el('div','nr-update-current',[el('div','',[el('span','nr-k','Установлена версия'),current]),status]),readiness,checked,offer,message,toggle,el('div','nr-update-actions',[check,install,refresh,reload]),el('p','nr-note','Установка только после вашего подтверждения. Резервный способ: локальный TAR + SHA-256 владельца через штатный SSH-установщик.'));
 const dialog=el('dialog','nr-dialog nr-update-dialog'), frame=el('div','nr-dialog-frame'),dt=el('h2','','Подтверждение обновления');dt.id='nr-update-dialog-title';
 const close=el('button','nr-control nr-close','×');close.type='button';close.setAttribute('aria-label','Закрыть подтверждение обновления');
 const confirmation=el('div','nr-update-confirm'),cancel=el('button','nr-control','Отмена'),confirm=el('button','nr-control nr-update-install','Установить подтверждённую версию');
 cancel.type=confirm.type='button';dialog.setAttribute('aria-labelledby',dt.id);
 frame.append(el('div','nr-dialog-head',[dt,close]),confirmation,el('p','nr-note','Во время обновления интерфейс может временно перестать отвечать. Успех будет показан только после проверки установленной версии.'),el('div','nr-update-actions',[cancel,confirm]));dialog.append(frame);root.append(dialog);
 let value=null,resources=null,disposed=false,inFlight=false,pending=null,timer=null,chosen=null,notice='',transportFailed=false,timedOut=false,permissions=null;
 function runnable(){return !disposed&&root.isConnected&&!document.hidden}
 function allowed(kind='check',automatic=false){return !!(!transportFailed&&!timedOut&&value&&value.configured===true&&value.canUpdate===true&&permissions?.[kind]===true&&(!automatic||permissions.install===true)&&!['unconfigured','unavailable','checking','installing'].includes(value.state))}
 function storedAttempt(){try{const n=Number(localStorage.getItem(updateLastKey));if(Number.isFinite(n)&&n>0)return n}catch(_){}return 0}
 let localAttempt=0;function lastAttempt(){return Math.max(localAttempt,storedAttempt())}
 function attempted(){localAttempt=Date.now();try{localStorage.setItem(updateLastKey,String(localAttempt))}catch(_){}}
 function render(){
  const s=value, available=signedOffer(s), working=!!pending||inFlight||!!(s&&['checking','installing'].includes(s.state));
  const names={unconfigured:'Не настроено',unavailable:'Недоступно',idle:'Готово к проверке',checking:'Проверяем…',current:'Актуальная версия',available:'Есть обновление',installing:'Установка…',success:'Установлено',error:'Ошибка'};
  const style=s&&['current','success','available'].includes(s.state)?'ok':s&&['unavailable','unconfigured','error'].includes(s.state)?'warn':'';
  current.textContent=s?s.current:'—';
  const date=v=>Number.isSafeInteger(v)&&v>0&&v<253402300800?new Date(v*1000).toLocaleString('ru-RU'):'—';
  const key=s&&typeof s.keySha256==='string'&&/^[a-f0-9]{64}$/.test(s.keySha256)?s.keySha256:'—';
  const tools=s?.canUpdate===true?'Готовы':s?.missingTool?'Нет: '+String(s.missingTool).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40):s?.error==='tools_missing'?'Проверьте утилиты':'Не подтверждено';
  readiness.replaceChildren(cell('Загружен интерфейс',updaterVersion),cell('Утилиты',tools),cell('SHA-256 публичного ключа',key),cell('Действительно до',date(s?.expires)),cell('Свободно overlay',unit(ok(resources?.overlayAvailableKiB)?resources.overlayAvailableKiB/1024:null,'МиБ')),cell('Доступно RAM',unit(ok(resources?.availableKiB)?resources.availableKiB/1024:null,'МиБ')));
  reload.hidden=!(s&&s.current!==updaterVersion&&!['checking','installing'].includes(s.state));reload.disabled=working||transportFailed;
  mismatch.hidden=!(s&&!transportFailed&&s.current!==updaterVersion&&!['checking','installing'].includes(s.state));
  if(!mismatch.hidden)versionLabel.textContent='На устройстве '+s.current+', в этой вкладке '+updaterVersion+'. Перезагрузите страницу, чтобы увидеть установленный интерфейс.';
  short.textContent=!transportFailed&&s?(s.state==='available'?'Новая версия':s.state==='error'?'Требует внимания':''):'';
  status.textContent=timedOut?'Не подтверждено':pending?(pending.kind==='install'?'Проверяем установку…':'Проверяем…'):transportFailed?'Связь недоступна':s?names[s.state]:'Ожидание';status.className='nr-chip '+(transportFailed?'warn':style);
  checked.textContent='Последняя проверка: '+(s&&Number.isSafeInteger(s.checked)&&s.checked>0&&s.checked<253402300800?new Date(s.checked*1000).toLocaleString('ru-RU'):'—');
  const note=available&&s&&typeof s.notes==='string'?s.notes.slice(0,2000):'';
  offer.replaceChildren(...(available?[el('div','nr-update-signed',[glyph('info','blue'),el('div','',[el('span','nr-k','Подписанный релиз'),el('strong','',available.version)])]),el('div','nr-update-hash',[el('span','nr-min','SHA-256'),el('code','',available.sha256)]),...(note?[el('p','nr-update-notes',note)]:[])]:[]));
  offer.hidden=!available;
  let why='';
  if(s&&s.state==='unconfigured')why='Для защищённых обновлений нужен ключ владельца релизов. До настройки доступна ручная установка через SSH.';
  else if(s&&s.state==='unavailable')why='Обновление недоступно: '+(s.error?updateError(s.error):'проверьте необходимые инструменты и настройки.');
  else if(s&&(s.canUpdate!==true||!permissions?.check||!permissions?.install))why='Для проверки и установки необходимы подтверждённые права администратора и средства защищённого обновления.';
  else if(s&&s.state==='error')why=updateError(s.error);
  else if(s&&s.state==='available'&&!available)why='Подтверждённая версия или контрольная сумма не получены. Установка заблокирована.';
  else if(s&&s.state==='success')why='Текущая установленная версия: '+s.current;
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
  if(auto.checked&&allowed('check',true)&&!(value&&value.state==='available')){
   // No repeated auto-check for an offer already visible. Browser and backend both limit checks.
   const delay=Math.max(0,lastAttempt()+updateEvery-Date.now());timer=setTimeout(()=>{if(runnable())poll(true)},Math.min(delay,updateEvery));
  }
 }
 function finish(msg){pending=null;notice=msg||'';render()}
 function reconcile(s,direct){
  value=s;transportFailed=false;
  if(!pending){
   if(!timedOut&&['checking','installing'].includes(s.state))pending={kind:s.state==='installing'?'external-install':'external-check',start:performance.now(),limit:180000};
   return;
  }
  const op=pending;if(['checking','installing'].includes(s.state))op.observed=true;
  if(s.state==='error'){finish(updateError(s.error));return}
  if(op.kind==='install'){
   if(s.state==='success'&&s.current===op.version){finish('Обновление подтверждено: установлена версия '+s.current+'.');return}
   if(s.state==='success'){finish('Завершение установки не подтверждено: ожидается '+op.version+', текущая версия '+s.current+'.');return}
   if(s.state==='unconfigured'||s.state==='unavailable'){finish('Установка не подтверждена. '+(s.error?updateError(s.error):'Проверьте состояние через SSH.'));return}
   if(s.canUpdate!==true&&!['checking','installing'].includes(s.state)){finish('Установка не подтверждена: нет прав администратора.');return}
  }else if(op.kind==='check'){
   if(['available','current'].includes(s.state)){finish(op.uncertain&&!op.observed&&s.checked===op.previousChecked?'Команда проверки не подтверждена; показан предыдущий результат.':'');return}
   if(['unconfigured','unavailable'].includes(s.state)||s.canUpdate!==true){finish('Проверка не выполнена. '+(s.error?updateError(s.error):'Проверьте права и настройки.'));return}
   if(direct&&s.state==='idle'){finish('Проверка не подтверждена. Обновите статус или повторите позже.');return}
  }else if(!['checking','installing'].includes(s.state)){
   finish(s.state==='success'?'Текущая версия подтверждена: '+s.current+'.':'');return;
  }
 }
 function expired(){if(!pending||performance.now()-pending.start<pending.limit)return false;timedOut=true;finish('Истекло время ожидания. Результат не подтверждён. Обновите статус или проверьте версию через SSH.');return true}
 async function poll(wantAuto=false,manual=false){
  if(!runnable()||inFlight)return;
  clearTimer();inFlight=true;if(manual){timedOut=false;notice=''}render();
  try{const auth=wantAuto||!permissions||transportFailed||manual;
   const tasks=[Promise.resolve().then(()=>updateStatus()),...(auth?['check','install'].map(method=>Promise.resolve().then(()=>updateAccess('ubus','nightfall.relay.update',method)).catch(()=>false)):[])];
   const [s,checkAllowed,installAllowed]=await Promise.all(tasks);if(disposed)return;
   if(auth)permissions={check:checkAllowed===true,install:installAllowed===true};if(!validUpdate(s))throw Error('format');reconcile(s,false)}
  catch(_){if(disposed)return;transportFailed=true;if(pending)notice='Связь с сервисом временно недоступна; ожидаем подтверждение.';else{value=null;notice='Сервис обновлений недоступен. Проверьте права или воспользуйтесь ручным способом.'}}
  finally{inFlight=false;if(!disposed){expired();render();if(wantAuto&&auto.checked&&allowed('check',true)&&!pending&&value.state!=='available'&&Date.now()-lastAttempt()>=updateEvery&&runnable())operation('check',null,true);else schedule()}}
 }
 async function operation(kind,selected,automatic=false){
  if(!runnable()||inFlight||pending||!allowed(kind))return;
  if(kind==='install'){
   const now=signedOffer(value);if(!selected||!now||now.version!==selected.version||now.sha256!==selected.sha256){notice='Подписанное предложение изменилось. Проверьте его снова.';render();return}
  } else attempted();
  clearTimer();timedOut=false;pending={kind,version:selected&&selected.version,previousChecked:value.checked,start:performance.now(),limit:kind==='install'?180000:90000};notice='';inFlight=true;render();
  try{const s=kind==='install'?await updateInstall(selected.version,selected.sha256):await updateCheck(automatic);if(disposed)return;
   if(validUpdate(s))reconcile(s,true);else if(!s||s.accepted!==true)throw Error('format');
  }catch(_){if(disposed)return;if(pending)pending.uncertain=true;transportFailed=true;notice='Команда не подтверждена; проверяем состояние сервиса. Не повторяйте установку до результата.'}
  finally{inFlight=false;if(!disposed){expired();render();schedule()}}
 }
 function showConfirmation(){
  if(!runnable()||pending||inFlight||!allowed('install'))return;const item=signedOffer(value);if(!item)return;
  chosen=item;confirmation.replaceChildren(el('dl','nr-stats nr-modal-stats',[cell('Текущая версия',value.current),cell('Версия обновления',item.version)]),el('div','nr-update-hash',[el('span','nr-min','Подтверждённый SHA-256'),el('code','',item.sha256)]));
  confirm.textContent='Установить '+item.version;dialog.showModal();cancel.focus();
 }
 close.onclick=cancel.onclick=()=>dialog.close();confirm.onclick=()=>{const item=chosen;dialog.close();operation('install',item)};
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dialog.close();return}if(e.key!=='Tab')return;const items=[close,cancel,confirm],i=items.indexOf(document.activeElement);e.preventDefault();items[(i<0?0:(i+(e.shiftKey?-1:1)+items.length)%items.length)].focus()},true);
 dialog.addEventListener('close',()=>{chosen=null;if(!disposed&&(document.activeElement===document.body||dialog.contains(document.activeElement)))(install.disabled?refresh:install).focus()});
 check.onclick=()=>operation('check');refresh.onclick=()=>poll(false,true);install.onclick=showConfirmation;reload.onclick=()=>{if(!reload.hidden&&!reload.disabled)location.reload()};
 auto.onchange=()=>{try{localStorage.setItem(updateAutoKey,auto.checked?'1':'0')}catch(_){}schedule()};
 render();return {body:card,mismatch,resources(s){resources=s;render()},start(){if(runnable())poll(true)},visibility(){clearTimer();if(runnable())poll(true)},dispose(){disposed=true;clearTimer();if(dialog.open)dialog.close()}};
}
// Decorate the existing Bootstrap brand only; native links and menu handlers stay intact.
function shellBrand(){
 const header=document.querySelector('body > header'),brand=header&&header.querySelector(':scope > a.brand'),menu=header&&header.querySelector(':scope > #topmenu');
 if(!brand||!menu)return {restore(){},privacy(){}};
 const oldLabel=brand.getAttribute('aria-label'),hostname=brand.textContent.trim(),nodes=Array.from(brand.childNodes);
 const host=el('span','nr-native-host');host.append(...nodes);
 const logo=el('span','nr-nav-mark',[icon('router'),el('span','','Nightfall Relay')]);
 logo.setAttribute('aria-hidden','true');brand.classList.add('nr-nav-brand');brand.append(logo,host);
 function privacy(){host.hidden=privacyMode==='screenshot';brand.setAttribute('aria-label','Nightfall Relay'+(hostname&&privacyMode!=='screenshot'?' · '+mask(hostname):''))}
 privacy();
 // Keep the native LuCI menu responsible for all navigation and ACL filtering.
 // Only collapse it at small widths after a genuine, operable button exists.
 const art=sv('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','aria-hidden':'true',class:'nr-icon'});art.append(sv('path',{d:'M3 6h18M3 12h18M3 18h18'}));
 const menuButton=el('button','nr-mobile-menu',art);menuButton.type='button';menuButton.setAttribute('aria-controls',menu.id);
 const small=window.matchMedia('(max-width: 650px)');let expanded=false;
 function setOpen(want,returnFocus=false){
  expanded=small.matches&&want;
  header.classList.toggle('nr-menu-expanded',expanded);
  menuButton.setAttribute('aria-expanded',String(small.matches?expanded:true));
  menuButton.setAttribute('aria-label',expanded?'Закрыть меню':'Открыть меню');
  if(returnFocus&&small.matches)menuButton.focus({preventScroll:true});
 }
 function resize(){
  const focused=document.activeElement,wasButton=focused===menuButton,wasMenu=menu.contains(focused);
  menuButton.hidden=!small.matches;setOpen(false,wasMenu);
  if(!small.matches&&wasButton)brand.focus({preventScroll:true});
 }
 const toggle=()=>setOpen(!expanded);
 function escape(e){if(e.key==='Escape'&&small.matches&&expanded){e.preventDefault();e.stopPropagation();setOpen(false,true)}}
 menuButton.addEventListener('click',toggle);header.addEventListener('keydown',escape);small.addEventListener('change',resize);
 header.insertBefore(menuButton,menu);header.classList.add('nr-menu-enhanced');resize();
 let restored=false;
 return {privacy,restore(){if(restored)return;restored=true;small.removeEventListener('change',resize);menuButton.removeEventListener('click',toggle);header.removeEventListener('keydown',escape);header.classList.remove('nr-menu-enhanced','nr-menu-expanded');menuButton.remove();logo.remove();brand.append(...nodes);host.remove();brand.classList.remove('nr-nav-brand');if(oldLabel===null)brand.removeAttribute('aria-label');else brand.setAttribute('aria-label',oldLabel)}};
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
 const body=el('div','nr-night',[el('strong','','Ночной режим светодиодов'),el('div','nr-line',[el('span','','с'),from,el('span','','до'),to,save,off]),state,result]);
 return {body,access,update(v){const m=typeof v==='string'&&/^(\d{1,2}) (\d{1,2})$/.exec(v);state.textContent=(m&&+m[1]<24&&+m[2]<24&&m[1]!==m[2])?'Сейчас: гаснут с '+m[1]+':00 до '+m[2]+':00 по времени роутера.':'Сейчас: выключен.';
  if(m&&!dirty&&document.activeElement!==from&&document.activeElement!==to){from.value=String(+m[1]);to.value=String(+m[2])}}};
}
function setup(){
 // LuCI's own ?v= revision does not change on a TAR upgrade of Relay.
 // The URL and UI marker identify this distribution, independently of ubus' installed version.
 let css=document.getElementById('nr-css');
 if(typeof L.resource==='function'&&!(css?.tagName==='STYLE'&&css.dataset.relayUi===updaterVersion)){
  const url=new URL(L.resource('../nightfall-relay/dashboard.css'),document.baseURI);url.searchParams.set('v',updaterVersion);
  if(!css||css.tagName!=='LINK'){const link=document.createElement('link');link.id='nr-css';link.rel='stylesheet';if(css)css.replaceWith(link);else document.head.append(link);css=link}
  if(css.href!==url.href)css.href=url.href;
 }
 if(css)css.dataset.relayUi=updaterVersion;
 const root=el('div','nr'), mode=choose('Оформление страницы',[['auto','Как в системе'],['light','Светлая'],['dark','Тёмная']]);
 root.dataset.relayUi=updaterVersion;
 const match=window.matchMedia('(prefers-color-scheme: dark)');try{const saved=localStorage.getItem('nightfall-relay:skin');if(['auto','light','dark'].includes(saved))mode.value=saved}catch(_){}
 const theme=()=>{root.dataset.theme=mode.value==='auto'?(match.matches?'dark':'light'):mode.value};mode.onchange=()=>{theme();try{localStorage.setItem('nightfall-relay:skin',mode.value)}catch(_){}};theme();match.addEventListener('change',theme);
 const retry=el('button','nr-control nr-refresh nr-tool',[icon('refresh'),el('span','nr-tool-label','Обновить')]);retry.type='button';retry.title='Обновить';retry.setAttribute('aria-label','Обновить');
 const mainTitle=el('div','',[el('p','nr-k accent nr-intro-kicker','Nightfall · Обзор'),el('h2','','Панель ретранслятора')]);
 const identityBox=el('div','nr-identity'), metrics=el('div','nr-metrics'),summary=el('div','nr-quick-summary'),map=el('div','nr-map-box');
 const alerts=el('div','nr-alerts'),warn=warnings(alerts);alerts.hidden=true;alerts.setAttribute('role','status');
 privacyMode=load('privacyMode','')|| (load('hidden',false)?'addresses':'none');if(!['none','addresses','screenshot'].includes(privacyMode))privacyMode='none';
 const privacy=el('button','nr-control nr-tool',[icon('eye'),el('span','nr-tool-label','Скрыть MAC и адреса')]);privacy.type='button';privacy.title='Скрыть MAC и адреса';privacy.setAttribute('aria-label','Скрыть MAC и адреса');privacy.setAttribute('aria-pressed',String(privacyMode!=='none'));const screenshot=el('button','nr-control nr-tool',[icon('screen'),el('span','nr-tool-label','Для скриншота')]);screenshot.type='button';screenshot.title='Для скриншота';screenshot.setAttribute('aria-label','Для скриншота');screenshot.setAttribute('aria-pressed',String(privacyMode==='screenshot'));
 const viewSummary=el('summary','nr-control',[icon('settings'),el('span','','Вид')]);viewSummary.setAttribute('aria-label','Вид страницы');
 const viewBody=el('div','nr-view-popover',[el('label','nr-view-mode',[el('span','','Оформление страницы'),mode]),privacy,screenshot]);
 const viewMenu=el('details','nr-view-menu',[viewSummary,viewBody]);
 function closeMenu(){viewMenu.open=false}
 const finishViewChoice=()=>{closeMenu();viewSummary.focus({preventScroll:true})};
 const changeMode=mode.onchange;mode.onchange=()=>{changeMode();finishViewChoice()};
 const outside=e=>{if(viewMenu.open&&!viewMenu.contains(e.target))closeMenu()};
 viewMenu.addEventListener('keydown',e=>{if(e.key==='Escape'&&viewMenu.open){e.stopPropagation();closeMenu();viewSummary.focus()}});
 document.addEventListener('click',outside);
 const footerLinks=el('div','nr-shortcuts',[['admin/network/wireless','Беспроводная сеть','wifi'],['admin/network/network','Интерфейсы','network'],['admin/system/system','Система','settings'],['admin/status/logs','Журнал','info'],['admin/status/overview','Штатный обзор','device','?stock=1']].map(([p,t,i,q])=>{const a=dashLink(p,t,q);a.prepend(icon(i));a.append(icon('arrow','next'));return a}));
 const state=el('p','nr-state','Ожидание данных…');state.setAttribute('role','status');
 const graph=chart(),[lk,lb]=block('Карта соединений',null,'hero nr-map-hero',null,'router'),[gr,gb]=block('История связи',null,'nr-graph','История uplink · до 60 минут','chart'),nb=el('div','nr-journal-content'),nt=fold('lan','nr-card nr-journal nr-network',[heading('Локальная сеть','Адреса и мост LAN','network')],[nb]);
 const count=el('span','nr-chip','—'), wireless=wifiList(count,(key,b)=>modal.open(key,b));
 const reportBox=()=>{const b=el('button','nr-control',[icon('info'),'Скопировать отчёт']),t=el('textarea','nr-report'),note=el('p','nr-note');b.type='button';t.readOnly=true;t.rows=9;t.hidden=true;t.setAttribute('aria-label','Отчёт');
  b.onclick=()=>{if(!displayed||performance.now()-displayMono>12000){note.textContent='Нет свежих данных.';t.value='';t.hidden=true;return}t.value=reportText(displayed,saved);t.hidden=false;t.select();let done=false;try{done=document.execCommand('copy')}catch(_){}note.textContent=done?'Скопировано. MAC, адресов и названий сетей в отчёте нет.':'Не скопировалось само: выделите текст и скопируйте вручную.'};
  return el('div','nr-reportbox',[b,t,note])};
 const wifiHead=el('div','nr-sectionhead',[heading('Wi-Fi и клиенты','Только станции, подключённые к этому ретранслятору','wifi'),count]);
 const quality=el('div','nr-quality-panel',linkDiag(null)),log=journal(),updates=updater(root);gb.append(graph.body);
 if(graph.headRange)gr.querySelector('.nr-head').append(graph.headRange);
 const graphLabel=gr.querySelector('.nr-heading h3');graphLabel.parentNode.insertBefore(el('span','nr-section-kicker','Магистраль'),graphLabel);
 const foot=el('span','','Опрос интерфейса только на открытой странице.');
 const seek=seeker(()=>{quick=true;refresh()});const ledLine=el('p','nr-note'),night=nightControl(()=>refresh());lk.firstChild.append(seek.toggle);lk.insertBefore(seek.panel,lb);lk.insertBefore(map,lb);lk.insertBefore(summary,lb);const linkDetails=fold('link-diag','nr-map-diagnostics',[el('span','','Диагностика LAN и радиолинии')],[quality,lb]);const ageLine=el('p','nr-min nr-quick-age','');
 nt.append(linkDetails);linkDetails.append(ageLine);
 const kicker=el('span','nr-quick-status','Ожидание данных'),kickerWrap=el('span','nr-map-kicker',[el('i',''),kicker]);
 const mapHeading=lk.querySelector('.nr-heading h3');mapHeading.parentNode.insertBefore(kickerWrap,mapHeading);
 linkDetails.append(hint('link','PHY — согласованная скорость радиолинии, а не скорость интернета.'));

 const leds=fold('leds-block','nr-card nr-journal nr-leds',[heading('Светодиоды','Индикация сигнала и ночной режим','signal')],[el('div','nr-journal-content',[ledLine,el('p','nr-note','Два белых — от −67 дБм, один белый — от −78, красный — слабее, мигающий красный — нет связи. Переключение с запасом 2 дБ.'),night.body])]);
 const wifi=fold('wifi-clients','nr-card nr-wifi-section nr-secondary',[wifiHead],[wireless.body]);
 const resources=fold('resources','nr-card nr-secondary',[heading('Ресурсы','Профиль, процессор, память и хранилище','cpu')],[identityBox,metrics]);
 const manage=fold('manage','nr-card nr-secondary nr-links',[heading('Управление','Штатные страницы LuCI','settings')],[footerLinks,reportBox(),el('p','nr-note','Панель меняет на роутере только часы ночного режима светодиодов. Штатный обзор доступен всегда.')]);
 // Show the recent journal on first appearance; retain the user's control.
 log.body.open=true;log.body.classList.add('nr-map-journal');
 root.append(el('div','nr-top',[mainTitle,el('div','nr-line nr-controls',[viewMenu,retry])]),state,updates.mismatch,alerts,lk,
 el('div','nr-overview-lower',[gr,log.body]),
 el('div','nr-secondary-grid',[resources,nt,leds]),
 el('div','nr-utility-grid',[wifi,manage,updates.body]),el('p','nr-foot',[foot,el('span','','Интерфейс · Nightfall Relay '+updaterVersion)]));
 const modal=details(root,()=>refresh());
 function setPrivacy(next){
  privacyMode=next;store('privacyMode',next);store('hidden',next!=='none');privacy.setAttribute('aria-pressed',String(next!=='none'));screenshot.setAttribute('aria-pressed',String(next==='screenshot'));
  brand.privacy();if(displayed)present(displayed,false);else{quality.replaceChildren(linkDiag(saved,null));log.update(saved,null)}seek.repaint();
 }
 privacy.onclick=()=>{setPrivacy(privacyMode==='none'?'addresses':'none');finishViewChoice()};
 screenshot.onclick=()=>{setPrivacy(privacyMode==='screenshot'?'addresses':'screenshot');finishViewChoice()};
 let mapRates={rx:null,tx:null},prev=null,displayed=null,displayWall=null,displayMono=0,ageTimer=null,dead=false,quick=true,busy=false,timer=null,gap=false,saved=null,historyAt=-Infinity,historyBusy=false,brand={privacy(){},restore(){}};
 function dispose(){dead=true;document.removeEventListener('click',outside);brand.restore();modal.dispose();updates.dispose();seek.dispose();warn.reset();clearTimeout(ageTimer);clearTimeout(timer);observer.disconnect();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',dispose);match.removeEventListener('change',theme);document.body.classList.remove('nr-overview-active')}
 function visibility(){updates.visibility();seek.lost();warn.reset();clearTimeout(ageTimer);root.classList.toggle('nr-page-hidden',document.hidden);clearTimeout(timer);gap=true;prev=null;mapRates={rx:null,tx:null};map.querySelector('.nr-map-flow')?.classList.remove('flow-rx','flow-tx');for(const n of map.querySelectorAll('.nr-flow-metric strong'))n.textContent='—';quick=true;if(!document.hidden){ledAccess();refresh()}}
 function ledAccess(){Promise.resolve().then(()=>updateAccess('ubus','nightfall.relay','ledNight')).then(v=>{if(!dead)night.access(v===true)},()=>{if(!dead)night.access(false)})}
 const observer=new MutationObserver(()=>{if(!root.isConnected)dispose()});window.addEventListener('pagehide',dispose);document.addEventListener('visibilitychange',visibility);
 function refreshHistory(){if(dead||document.hidden||historyBusy||performance.now()-historyAt<historyInterval)return;historyAt=performance.now();historyBusy=true;
  Promise.resolve().then(()=>readHistory()).then(historyData,()=>historyData(null)).then(h=>{if(dead||document.hidden||!root.isConnected)return;saved=h;graph.history(h);quality.replaceChildren(linkDiag(h,primary(displayed?.links||[])));log.update(h,displayed);wireless.diagnostics(h);modal.history(h);if(displayed)renderSummary(displayed)}).finally(()=>{historyBusy=false});
 }
 function clear(){displayed=null;clearTimeout(ageTimer);kicker.textContent='Нет свежего замера';kickerWrap.dataset.state='unknown';ageLine.textContent='';updates.resources(null);[lb,nb,metrics,identityBox,summary,map].forEach(n=>n.replaceChildren(el('p','nr-note','Нет актуальных данных.')));wireless.update(null);}
 function renderSummary(s){const l=primary(s.links),p=matchedHistory(saved,l),att=pingAttempts(saved,p).filter(x=>samePeer(x,l)&&x.epoch>=saved.now-300),loss=att.length?100*att.filter(x=>x.ping==='loss').length/att.length:null,v=identity(l)?l.signal:null;
  // The hero contains three observed quantities. Missing samples are not zero.
  const linkName=l?.four===true?'WDS':l?.four===false?'Wi-Fi':'Магистраль';
  kicker.textContent=identity(l)?linkName+' в сети':l?.status==='down'?'Связь отключена':'Нет подтверждения связи';
  kickerWrap.dataset.state=identity(l)?'ok':'unknown';
  const data=[['signal',identity(l)&&l.four===true?'Сигнал WDS':'Сигнал Wi-Fi',v,'дБм','На стороне ретранслятора','signal'],['ping','Пинг шлюза',p&&p.ping==='ok'?p.latency:null,'мс',p&&p.ping==='loss'?'Ответ не получен':'Последний ответ','pulse'],['loss','Потери',loss,'%','За последние 5 минут','shield']];
  summary.replaceChildren(el('dl','nr-quick-grid',data.map(([key,title,value,u,note,ico])=>{
   const term=el('dt','',[icon(ico),title]),val=el('strong','nr-quick-number',ok(value)?fmt.format(value):'—');
   const main=el('dd','',[val,ok(value)?el('small','nr-quick-unit',u):null,miniTrend(saved,l,key)]);
   // Description belongs in dd (dl permits only dt/dd content per group).
   const node=el('div','nr-cell '+key,[term,main,el('dd','nr-quick-note',note)]);return node
  })));
  clearTimeout(ageTimer);function age(){
   if(dead||document.hidden||displayed!==s)return;
   const ms=Math.max(0,performance.now()-displayMono);
   ageLine.textContent='Последний живой замер: '+unit(Math.floor(ms/1000),'с')+' назад'+(ms>12000?' · данные устарели':'');
   if(ms>12000){kicker.textContent='Нет свежего замера';kickerWrap.dataset.state='unknown';
    map.querySelector('.nr-map-flow')?.classList.remove('connected','flow-rx','flow-tx');
    for(const n of map.querySelectorAll('.nr-flow-metric strong,.nr-map-band strong'))n.textContent='—';
    const d=map.querySelector('.nr-map-flow>strong');if(d)d.textContent='Нет свежих данных';
    for(const n of summary.querySelectorAll('.nr-quick-number'))n.textContent='—';
    for(const n of summary.querySelectorAll('.nr-quick-unit,.nr-mini-trend'))n.remove();modal.update(null,displayWall,false,false)
   }
   ageTimer=setTimeout(age,1000)
  }age()
 }
 function present(s,record){
  const focused=document.activeElement?.dataset?.detail,focusedBand=document.activeElement?.dataset?.mapBand,primaryLink=primary(s.links);
  map.replaceChildren(networkMap(s,primaryLink,mapRates,modal.open,key=>{wifi.open=true;wireless.select(key);wifi.querySelector('summary')?.focus();wifi.scrollIntoView({block:'start'})}));
  // Primary PHY, duration and interface metadata are retained in diagnostics; secondary links still have their own detail buttons.
  const additional=s.links.filter(link=>link!==primaryLink);
  lb.replaceChildren(...(primaryLink?[el('dl','nr-stats nr-linkstats',[cell('PHY приём',unit(primaryLink.rxPhy,'Мбит/с')),cell('PHY передача',unit(primaryLink.txPhy,'Мбит/с')),cell('Канал / ширина',unit(primaryLink.channel,'')+' / '+unit(primaryLink.width,'МГц')),cell('Подключение',dur(primaryLink.seconds)),cell('Интерфейс',primaryLink.ifname)])]:[]),...(additional.length?infoRows(additional,modal.open):[]));
  wireless.update(s,saved);if(focusedBand)Array.from(map.querySelectorAll('button[data-map-band]')).find(b=>b.dataset.mapBand===focusedBand)?.focus({preventScroll:true});if(focused){const target=Array.from(root.querySelectorAll('button[data-detail]')).find(b=>b.dataset.detail===focused);target?.focus({preventScroll:true})}
  const b=s.system,l=primary(s.links);
  const uplink=l&&l.status==='up',lan=s.network;
  identityBox.replaceChildren(el('div','nr-id-main',[el('div','nr-brandmark',[icon('router')]),el('div','',[el('p','nr-k','Nightfall · Профиль устройства'),el('h2','',b.model||'OpenWrt'),el('p','nr-min',[b.hostname?named('host',b.hostname):'',b.board].filter(Boolean).join(' · ')||'—'),el('div','nr-id-tags',[chip(uplink?(l.four===true?'WDS подключён':'Wi-Fi uplink подключён'):l&&l.status==='down'?'Uplink отключён':'Uplink не подтверждён',uplink?'ok':'warn'),el('span','nr-tag',b.firmware?'OpenWrt '+b.firmware:'OpenWrt')])])]),
  el('div','nr-id-details',[el('div','nr-id-detail',[icon('clock'),el('div','',[el('p','nr-k','Время работы'),el('strong','',dur(b.uptime))])]),el('div','nr-id-detail',[icon('network'),el('div','',[el('p','nr-k','LAN · управление'),el('strong','',addrMask(lan&&lan.ipv4&&lan.ipv4[0]))])]),el('div','nr-id-detail nr-kernel',[icon('cpu'),el('div','',[el('p','nr-k','Ядро'),el('strong','',b.kernel||'—')])])]));
  nb.replaceChildren(...networkInfo(s.network,b));
  quality.replaceChildren(linkDiag(saved,l));log.update(saved,s);renderSummary(s);if(!record)modal.update(s,displayWall,false,false);
 }
 async function refresh(){if(dead||busy||document.hidden||!root.isConnected)return;clearTimeout(timer);busy=true;retry.disabled=true;refreshHistory();modal.poll();
 try{const s=await sample();if(!valid(s))throw Error('format');if(dead||document.hidden)return;
  const names=load('names',{});for(const a of s.aps)for(const c of a.clients||[])if(Object.hasOwn(names,c.mac))c.name=String(names[c.mac]);
  state.hidden=s.wirelessOk;state.textContent='Нет данных от iw. Радиосети не показаны; системные показатели доступны.';
  displayed=s;displayMono=performance.now();displayWall=Date.now();mapRates=rates(prev,s,primary(s.links));present(s,true);
  const b=s.system,pr=prev&&prev.system,c=cpu(pr,b),l=primary(s.links),r=rates(prev,s,l);
  metrics.replaceChildren(...systemMetrics(b,c));updates.resources(b);
  const wall=Date.now();graph.add({wall,id:identity(l),signal:identity(l)&&ok(l.signal)?l.signal:null,rx:r.rx,tx:r.tx,rxPhy:identity(l)&&ok(l.rxPhy)?l.rxPhy:null,txPhy:identity(l)&&ok(l.txPhy)?l.txPhy:null,gap});modal.update(s,wall,gap,true,r);prev=s;gap=false;seek.add(l);warn.update(s,l,saved);night.update(s.ledNight);ledLine.textContent='Светодиоды: '+(Object.hasOwn(ledText,s.leds)?ledText[s.leds]:'индикация выключена');
  foot.textContent='Обновлено '+clock.format(wall)+' · интервал '+(seek.active()?1:5)+' с';
 }catch(_){if(dead||document.hidden)return;seek.lost();warn.reset();alerts.hidden=true;clear();state.hidden=false;state.textContent='Снимок недоступен. Проверьте вход в LuCI и права чтения.';prev=null;gap=true;modal.update(null,Date.now(),true,true);graph.add({wall:Date.now(),id:null,signal:null,rx:null,tx:null,rxPhy:null,txPhy:null,gap:true});foot.textContent='Нет свежего снимка.'}
 finally{busy=false;retry.disabled=false;if(!dead&&!document.hidden)timer=setTimeout(refresh,seek.active()||quick&&prev?1000:ms);if(prev)quick=false}}
 retry.onclick=refresh;requestAnimationFrame(()=>{if(!root.isConnected){dispose();return;}document.body.classList.add('nr-overview-active');brand=shellBrand();root.classList.toggle('nr-page-hidden',document.hidden);observer.observe(document.body,{childList:true,subtree:true});updates.start();ledAccess();refresh()});return root;
}
return view.extend({handleSaveApply:null,handleSave:null,handleReset:null,render:setup});
