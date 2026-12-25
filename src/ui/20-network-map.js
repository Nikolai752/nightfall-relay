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
