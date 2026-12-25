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
