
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
