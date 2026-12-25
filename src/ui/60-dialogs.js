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
