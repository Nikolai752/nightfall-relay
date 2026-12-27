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
