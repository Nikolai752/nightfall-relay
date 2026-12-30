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
