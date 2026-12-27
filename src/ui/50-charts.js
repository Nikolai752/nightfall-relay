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
