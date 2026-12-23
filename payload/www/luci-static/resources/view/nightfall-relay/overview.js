'use strict';
'require view';
'require rpc';

/* SPDX-License-Identifier: Apache-2.0. Narrow, foreground-only dashboard for LuCI.
 * SVG stroke, time grid and accent area adapted from Nightfall Resource Monitor.
 * Browser receives only a local, read-only snapshot. No CDN, plugins or stored telemetry. */
const sample = rpc.declare({object:'nightfall.relay',method:'snapshot',reject:true});
const ms=5000, cap=61, svgNS='http://www.w3.org/2000/svg';
const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
const clock=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const ok=n=>typeof n==='number' && Number.isFinite(n);
const unit=(n,u)=>ok(n)?fmt.format(n)+(u?' '+u:''):'—';
const txt=x=>document.createTextNode(String(x));
function el(tag,cl,children){const d=document.createElement(tag);if(cl)d.className=cl;
 for(const v of (Array.isArray(children)?children:[children]))if(v!=null)d.append(v instanceof Node?v:txt(v));return d;}
function sv(t,obj){const n=document.createElementNS(svgNS,t);for(const k in obj)n.setAttribute(k,obj[k]);return n;}
function chip(s,c){return el('span','nr-chip '+(c||''),s)}
function dur(n){if(!ok(n)||n<0)return '—';const m=Math.floor(n/60),h=Math.floor(m/60),d=Math.floor(h/24);return (d?d+' д ':'')+(h?(h%24)+' ч ':'')+(m%60)+' мин'}
function band(f){if(!ok(f))return 'Диапазон неизвестен';if(f>=2400&&f<2500)return '2,4 ГГц';if(f>=4900&&f<5925)return '5 ГГц';if(f>=5925&&f<=7125)return '6 ГГц';return unit(f,'МГц')}
function cell(label,value){return el('div','nr-cell',[el('dt','',label),el('dd','',value)])}
function block(title,hint,extra){const head=el('div','nr-head',[el('h3','',title),hint]);
 const content=el('div','');return [el('section','nr-card '+(extra||''),[head,content]),content];}
function option(v,t){const o=el('option','',t);o.value=v;return o}
function choose(label,entries){const d=el('select','nr-control',entries.map(x=>option(x[0],x[1])));d.setAttribute('aria-label',label);return d}
function identity(l){return l&&l.status==='up'&&l.bssid?l.ifname+'|'+l.bssid:null}
function primary(ls){return ls.find(l=>l.four===true&&l.status==='up')||ls.find(l=>l.four===true)||ls.find(l=>l.status==='up')||ls[0]}
function rates(prev,s,l){const p=prev&&primary(prev.links),dt=s.system.uptime-(prev?prev.system.uptime:NaN);
 if(!p||!l||!identity(l)||identity(l)!==identity(p)||!ok(prev.system.uptime)||!ok(s.system.uptime)||dt<=0||dt>15)return {rx:null,tx:null};
 function delta(k){return ok(l[k])&&ok(p[k])&&l[k]>=p[k]?(l[k]-p[k])*8/1e6/dt:null}return {rx:delta('rxBytes'),tx:delta('txBytes')};}
function cpu(prev,now){if(!prev||!ok(now.uptime)||!ok(prev.uptime)||now.uptime<=prev.uptime||now.uptime-prev.uptime>15)return null;
 if(![now.cpuTotal,now.cpuIdle,prev.cpuTotal,prev.cpuIdle].every(ok))return null;
 const n=now.cpuTotal-prev.cpuTotal,i=now.cpuIdle-prev.cpuIdle;return n>0&&i>=0&&i<=n?(n-i)/n*100:null;}
function valid(s){return !!(s&&s.version===2&&s.system&&Array.isArray(s.links)&&Array.isArray(s.aps)&&typeof s.wirelessOk==='boolean')}
function infoRows(links){if(!links.length)return [el('p','nr-note','Интерфейс клиента не обнаружен. Для проводной точки доступа это нормально.')];
 return links.map(l=>{const title=l.status==='up'?l.ssid||'Имя сети скрыто':'Нет активного соединения';
   const kind=l.four===true?'WDS · 4 адреса':l.four===false?'Клиент Wi‑Fi':'Клиент · WDS не подтверждён';
   return el('div','nr-item',[el('div','nr-line',[el('div','nr-h',title),chip(l.status==='up'?'Подключён':l.status==='down'?'Отключён':'Нет данных',l.status==='up'?'ok':'warn')]),
    el('div','nr-min',kind+' · '+band(l.mhz)),
    el('dl','nr-stats',[cell('Сигнал',signalBars(l.signal)),cell('Канал',unit(l.channel,'')),cell('Ширина',unit(l.width,'МГц')),cell('PHY приём',unit(l.rxPhy,'Мбит/с')),cell('PHY передача',unit(l.txPhy,'Мбит/с')),cell('Подключение',dur(l.seconds))]),
    el('div','nr-meta',l.ifname+(l.bssid?' · '+l.bssid:'')+(ok(l.mhz)?' · '+l.mhz+' МГц':''))]);});}
function signalColor(n){return !ok(n)?'':n>=-67?'good':n>=-78?'fair':'weak'}
function signalBars(n){const k=!ok(n)?0:n>=-55?4:n>=-67?3:n>=-78?2:1;
 return el('span','nr-signal '+signalColor(n),[el('span','nr-bars',Array.from({length:4},(_,i)=>el('i',i<k?'on':''))),el('strong','',unit(n,'дБм'))]);}
function accessRows(aps){if(!aps.length)return [el('p','nr-note','Локальные точки доступа не обнаружены.')];
 return aps.map(a=>el('div','nr-item nr-radio',[el('div','nr-line',[el('strong','nr-h',band(a.mhz)),chip(!a.stationsOk?'Нет данных':!ok(a.mhz)?'Неактивна':'Клиенты: '+a.clients.length+(a.limited?'+':''),a.stationsOk&&ok(a.mhz)?'ok':'warn')]),
  el('strong','',a.ssid||'Без имени'),
  el('dl','nr-stats',[cell('Канал',unit(a.channel,'')),cell('Ширина',unit(a.width,'МГц')),cell('Частота',unit(a.mhz,'МГц'))]),
  el('div','nr-meta',a.ifname+(a.bssid?' · '+a.bssid:''))]));}
function linkTo(path,label,query){const a=el('a','nr-link',label);if(typeof L.url==='function')a.href=L.url(path)+(query||'');else a.href='#';return a}
function dashLink(path,label,query){const a=linkTo(path,label,query);a.classList.add('nr-control');return a}
function pct(used,total){return ok(used)&&ok(total)&&total>0&&used>=0&&used<=total?used*100/total:null}
function meter(label,value,hint,percent){const box=el('section','nr-card nr-metric',[el('p','nr-k',label),el('strong','nr-value',value),el('p','nr-min',hint)]);
 if(ok(percent)){const bar=el('div','nr-meter',el('i',''));bar.firstChild.style.width=Math.max(0,Math.min(100,percent))+'%';bar.title=unit(percent,'%');box.append(bar);}return box}
function systemMetrics(b,c){const ram=ok(b.memKiB)&&ok(b.availableKiB)?b.memKiB-b.availableKiB:null, disk=ok(b.overlayKiB)&&ok(b.overlayAvailableKiB)?b.overlayKiB-b.overlayAvailableKiB:null;
 return [meter('Процессор',unit(c,'%'),'Загрузка между замерами',c),meter('Память',unit(ok(ram)?ram/1024:null,'МиБ'),unit(ok(b.memKiB)?b.memKiB/1024:null,'МиБ')+' всего · доступно '+unit(ok(b.availableKiB)?b.availableKiB/1024:null,'МиБ'),pct(ram,b.memKiB)),meter('Температура',unit(b.tempC,'°C'),b.sensor||'Датчик не определён',null),meter('Хранилище',unit(ok(b.overlayAvailableKiB)?b.overlayAvailableKiB/1024:null,'МиБ')+' своб.',unit(ok(b.overlayKiB)?b.overlayKiB/1024:null,'МиБ')+' overlay всего',pct(disk,b.overlayKiB))];}
function networkInfo(n,b){
 if(!n)return [el('p','nr-note','Интерфейс LAN не обнаружен.'),el('p','nr-note','IPv4-маршрут по умолчанию: '+(b.ipv4Default===true?'есть':b.ipv4Default===false?'нет':'неизвестно'))];
 const addr=(v)=>Array.isArray(v)&&v.length?v.map(x=>el('span','nr-address',x)):'—';
 const mode=x=>({server:'Сервер',relay:'Relay',hybrid:'Hybrid',disabled:'Отключено'})[x]||'—';
 const d=n.dhcp==='disabled'?'Отключён в LAN':n.dhcp==='configured'?'Настроен в LAN':'Не подтверждён';
 return [el('div','nr-line',[el('strong','nr-h',n.device),chip(n.state==='up'?'Активен':n.state==='down'?'Неактивен':'Состояние не определено',n.state==='up'?'ok':'warn')]),
 el('p','nr-min',n.bridge?'Мост LAN'+(ok(n.ports)?' · портов: '+n.ports:''):'Интерфейс LAN'),el('dl','nr-stats nr-network-stats',[cell('IPv4',addr(n.ipv4)),cell('IPv6',addr(n.ipv6)),cell('Шлюз LAN (IPv4)',n.gateway4||'—'),cell('MAC интерфейса',n.mac||'—'),cell('DHCPv4',d),...(n.dhcp==='configured'?[cell('Локальные IPv4-аренды',unit(n.leases4,''))]:[]),...(n.dhcp6?[cell('DHCPv6',mode(n.dhcp6))]:[]),...(n.ra?[cell('RA',mode(n.ra))]:[])]),el('p','nr-note','IPv4-маршрут по умолчанию: '+(b.ipv4Default===true?'есть':b.ipv4Default===false?'нет':'неизвестно')+'. Интернет не проверялся.'),...(n.dhcp==='disabled'?[el('p','nr-note','DHCP на LAN выключен. Аренды выдаёт другое устройство; смотрите их на основном роутере.')]:[])];
}
function clients(aps){const rows=[];for(const a of aps)if(a.stationsOk)for(const c of a.clients){rows.push([c,a]);}
 rows.sort((a,b)=>(a[0].name||a[0].mac).localeCompare(b[0].name||b[0].mac));
 const out=[el('div','nr-row hdr',['Устройство','Сигнал','PHY: ↓ / ↑','Подключено'].map(x=>el('div','',x)))];
 for(const [c,a] of rows){out.push(el('div','nr-row',[el('div','',[el('strong','',c.name||c.mac),el('span',c.name?'nr-meta':'nr-min',c.name?c.mac:band(a.mhz))]),
   el('div','',[signalBars(c.signal),c.name?el('span','nr-min',band(a.mhz)):null]),
   el('div','',['↓ '+unit(c.rxPhy,'')+' / ↑ '+unit(c.txPhy,''),el('span','nr-min','Мбит/с · вид со стороны RE')]),el('div','',dur(c.seconds))]));}
 if(!rows.length)out.splice(0,1,el('p','nr-note',aps.length&&aps.every(a=>a.stationsOk&&ok(a.mhz))?'К активным точкам никто не подключён.':'Нет подтверждённых подключений.'));
 if(aps.some(a=>!a.stationsOk||a.limited))out.push(el('p','nr-note','Список неполный: часть данных недоступна.'));
 return out;}
function chart(){
 const sel=choose('Показатель графика',[['signal','Сигнал'],['rx','Приём'],['tx','Передача']]);
 const unitLabel=()=>sel.value==='signal'?'дБм':'Мбит/с';
 const svg=sv('svg',{class:'nr-plot',viewBox:'0 0 300 100',preserveAspectRatio:'none',tabindex:'0',role:'img','aria-label':'История линии связи; стрелки влево и вправо выбирают замер'});
 const defs=sv('defs',{}),g=sv('linearGradient',{id:'nr-chart-area',x1:'0%',x2:'0%',y1:'0%',y2:'100%'});for(const [off,op] of [['0%','.28'],['100%','0']])g.append(sv('stop',{offset:off,'stop-color':'var(--acc)','stop-opacity':op}));defs.append(g);svg.append(defs);
 for(let i=0;i<5;i++){svg.append(sv('line',{class:'grid',x1:0,x2:300,y1:i*25,y2:i*25}));}
 for(let i=0;i<=5;i++){svg.append(sv('line',{class:'grid',x1:i*60,x2:i*60,y1:0,y2:100}));}
 const layer=sv('g',{});svg.append(layer);
 const legend=el('span',''),tip=el('span','nr-min','Ожидание первого замера'),scale=el('span',''),history=[];
 const body=el('div','',[el('div','nr-bar',[el('div','nr-legend',[el('i','nr-dot'),legend]),sel]),svg,
 el('div','nr-scale',[el('span','','−5 мин'),scale,el('span','','сейчас')]),el('p','nr-note',tip)]);
 let selected=null,now=0;
 function draw(){const key=sel.value,vs=history.filter(p=>ok(p[key]));now=history.length?history[history.length-1].wall:0;
  const min=key==='signal'?-100:0,max=key==='signal'?-20:Math.max(1,...vs.map(p=>p[key]))*1.05;
  const x=p=>300-(now-p.wall)/1000,y=p=>100-Math.max(0,Math.min(1,(p[key]-min)/(max-min)))*100;layer.replaceChildren();
  legend.textContent=key==='signal'?'Сигнал uplink':'Скорость данных · '+(key==='rx'?'к RE':'от RE');
  scale.textContent=unit(min,'')+' … '+unit(max,unitLabel());let seg=[];
  function flush(){if(!seg.length)return;const d=seg.map((p,i)=>(i?'L':'M')+x(p).toFixed(1)+' '+y(p).toFixed(1)).join('');
   if(seg.length>1){layer.append(sv('path',{d:d+'L'+x(seg[seg.length-1]).toFixed(1)+' 100L'+x(seg[0]).toFixed(1)+' 100Z',fill:'url(#nr-chart-area)'}),sv('path',{d,class:'curve'}));}
   else layer.append(sv('circle',{cx:x(seg[0]),cy:y(seg[0]),r:2}));seg=[];}
  let last=null;for(const p of history){if(!ok(p[key])||!p.id||p.gap||last&&(p.wall-last.wall>15000||last.id!==p.id))flush();if(ok(p[key])&&p.id)seg.push(p);last=p;}flush();
  const active=selected==null?history[history.length-1]:history.find(p=>p.wall===selected);
  if(!active||!ok(active[key]))tip.textContent='Замера нет. Пропуски не заполняются.';else{tip.textContent=clock.format(active.wall)+' · '+unit(active[key],unitLabel());if(selected!=null){const p=active;layer.append(sv('line',{class:'pin',x1:x(p),x2:x(p),y1:0,y2:100}),sv('circle',{cx:x(p),cy:y(p),r:3}));}}
 }
 function at(e){if(!history.length)return;const rect=svg.getBoundingClientRect();const target=now-300000+(e.clientX-rect.left)/rect.width*300000;
  selected=history.reduce((a,b)=>Math.abs(a.wall-target)<=Math.abs(b.wall-target)?a:b).wall;draw();}
 svg.addEventListener('pointermove',at);svg.addEventListener('pointerdown',at);svg.addEventListener('pointerleave',()=>{selected=null;draw()});
 svg.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End','Escape'].includes(e.key)||!history.length)return;e.preventDefault();
  let i=selected==null?history.length-1:history.findIndex(p=>p.wall===selected);if(e.key==='Home')i=0;else if(e.key==='End')i=history.length-1;else if(e.key==='ArrowLeft')i--;else if(e.key==='ArrowRight')i++;
  selected=e.key==='Escape'?null:history[Math.max(0,Math.min(history.length-1,i))].wall;draw()});
 sel.onchange=()=>{selected=null;draw()};draw();
 return {body,add(p){if(history.length&&p.wall<=history[history.length-1].wall)history.length=0;history.push(p);while(history.length>cap||p.wall-history[0].wall>300000)history.shift();if(selected!=null&&!history.some(v=>v.wall===selected))selected=null;draw();}};}
function setup(){
 if(!document.getElementById('nr-css')){const c=document.createElement('link');c.id='nr-css';c.rel='stylesheet';c.href=L.resource('../nightfall-relay/dashboard.css');document.head.append(c);}
 const root=el('div','nr'), mode=choose('Оформление страницы',[['auto','Как в системе'],['light','Светлая'],['dark','Тёмная']]);
 const match=window.matchMedia('(prefers-color-scheme: dark)');try{const saved=localStorage.getItem('nightfall-relay:skin');if(['auto','light','dark'].includes(saved))mode.value=saved}catch(_){}
 const theme=()=>{root.dataset.theme=mode.value==='auto'?(match.matches?'dark':'light'):mode.value};mode.onchange=()=>{theme();try{localStorage.setItem('nightfall-relay:skin',mode.value)}catch(_){}};theme();match.addEventListener('change',theme);
 const retry=el('button','nr-control','Обновить');retry.type='button';
 const mainTitle=el('div','',[el('p','nr-k accent','Nightfall  /  Relay · Статус'),el('h2','','Обзор ретранслятора')]);
 const identityBox=el('div','nr-identity'), metrics=el('div','nr-metrics');
 const footerLinks=el('div','nr-shortcuts',[dashLink('admin/network/wireless','Беспроводная сеть'),dashLink('admin/network/network','Интерфейсы'),dashLink('admin/system/system','Система'),dashLink('admin/status/logs','Журнал'),dashLink('admin/status/overview','Штатный обзор','?stock=1')]);
 const state=el('p','nr-state','Ожидание данных…');state.setAttribute('role','status');
 const graph=chart(),[lk,lb]=block('Связь с основным роутером',null,'hero'),[gr,gb]=block('График связи'),[rd,rb]=block('Точки доступа',null,'nr-wide'),[nt,nb]=block('Локальная сеть',null,'nr-wide'),[cl,cb]=block('Подключённые клиенты',null,'nr-wide');
 const count=el('span','nr-chip','—');cl.querySelector('.nr-head').append(count);rb.className='nr-radio-grid';
 gb.append(graph.body);const foot=el('span','','Опрос только на открытой странице.');
 root.append(el('div','nr-top',[mainTitle,el('div','nr-line nr-controls',[mode,retry])]),state,identityBox,metrics,el('div','nr-layout',[lk,gr,rd,cl,nt]),
 el('div','nr-card nr-links',[el('div','nr-head',el('h3','','Управление и диагностика')),footerLinks,el('p','nr-note','Открываются штатные страницы LuCI. Эта панель не меняет настройки.')]),
 el('p','nr-foot',[foot,el('span','','Nightfall Relay · 0.1.0 α2')]));
 let prev=null,dead=false,busy=false,timer=null,gap=false;
 function dispose(){dead=true;clearTimeout(timer);observer.disconnect();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',dispose);match.removeEventListener('change',theme);document.body.classList.remove('nr-overview-active')}
 function visibility(){clearTimeout(timer);gap=true;prev=null;if(!document.hidden)refresh()}
 const observer=new MutationObserver(()=>{if(!root.isConnected)dispose()});window.addEventListener('pagehide',dispose);document.addEventListener('visibilitychange',visibility);
 function clear(){[lb,rb,nb,cb,metrics,identityBox].forEach(n=>n.replaceChildren(el('p','nr-note','Нет актуальных данных.')));count.textContent='—';}
 async function refresh(){if(dead||busy||document.hidden||!root.isConnected)return;clearTimeout(timer);busy=true;retry.disabled=true;
 try{const s=await sample();if(!valid(s))throw Error('format');if(dead||document.hidden)return;
  state.hidden=s.wirelessOk;state.textContent='Нет данных от iw. Радиосети не показаны; системные показатели доступны.';
  lb.replaceChildren(...infoRows(s.links));rb.replaceChildren(...accessRows(s.aps));cb.replaceChildren(...clients(s.aps));
  const b=s.system,pr=prev&&prev.system,c=cpu(pr,b),l=primary(s.links),r=rates(prev,s,l);
  identityBox.replaceChildren(el('div','',[el('p','nr-k','Устройство'),el('h2','',b.model||'OpenWrt'),el('p','nr-min',[b.hostname,b.board].filter(Boolean).join(' · ')||'—')]),
   el('div','nr-identity-status',[chip(l&&l.status==='up'?(l.four===true?'WDS подключён':'Wi‑Fi uplink подключён'):l&&l.status==='down'?'Uplink отключён':'Uplink не подтверждён',l&&l.status==='up'?'ok':'warn'),el('p','nr-min','В работе '+dur(b.uptime))]),
   el('dl','nr-stats',[cell('Прошивка',b.firmware?'OpenWrt '+b.firmware:'—'),cell('Ядро',b.kernel||'—')]));
  metrics.replaceChildren(...systemMetrics(b,c));
  nb.replaceChildren(...networkInfo(s.network,b));
  const distinct=new Set(s.aps.filter(a=>a.stationsOk).flatMap(a=>a.clients.map(c=>c.mac))).size;
  count.textContent='Устройств: '+(s.wirelessOk&&s.aps.every(a=>a.stationsOk&&!a.limited)?'':'≥ ')+distinct+(s.aps.some(a=>!a.stationsOk||a.limited)?' · неполные данные':'');
  const wall=Date.now();graph.add({wall,id:identity(l),signal:identity(l)&&ok(l.signal)?l.signal:null,rx:r.rx,tx:r.tx,gap});prev=s;gap=false;
  foot.textContent='Обновлено '+clock.format(wall)+' · интервал 5 с';
 }catch(_){if(dead||document.hidden)return;clear();state.hidden=false;state.textContent='Снимок недоступен. Проверьте вход в LuCI и права чтения.';prev=null;gap=true;graph.add({wall:Date.now(),id:null,signal:null,rx:null,tx:null,gap:true});foot.textContent='Нет свежего снимка.'}
 finally{busy=false;retry.disabled=false;if(!dead&&!document.hidden)timer=setTimeout(refresh,ms)}}
 retry.onclick=refresh;requestAnimationFrame(()=>{if(!root.isConnected){dispose();return;}document.body.classList.add('nr-overview-active');observer.observe(document.body,{childList:true,subtree:true});refresh()});return root;
}
return view.extend({handleSaveApply:null,handleSave:null,handleReset:null,render:setup});
