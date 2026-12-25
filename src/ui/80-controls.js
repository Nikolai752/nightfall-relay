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
 const burger=el('button','nr-burger',icon('menu'));burger.type='button';burger.setAttribute('aria-label',relayT('Меню',"Menu"));burger.setAttribute('aria-expanded','false');
 burger.onclick=()=>burger.setAttribute('aria-expanded',String(header.classList.toggle('nr-menu-open')));header.append(burger);
 return {privacy,restore(){burger.remove();header.classList.remove('nr-menu-open');logo.remove();brand.append(...nodes);host.remove();brand.classList.remove('nr-nav-brand');if(oldLabel===null)brand.removeAttribute('aria-label');else brand.setAttribute('aria-label',oldLabel)}};
}
function placeGroup(l){return l&&goodMac(String(l.bssid||'').toLowerCase())&&Number.isSafeInteger(l.mhz)&&l.mhz>=2400&&l.mhz<=7125&&Number.isSafeInteger(l.width)&&l.width>0?l.bssid.toLowerCase()+'|'+l.mhz+'|'+l.width:null;}
function seeker(change){
 let on=false,last=[],best=null,places=load('places',[]),group=null,peer=null,previous=-Infinity,expiry=null,seq=0;if(!Array.isArray(places))places=[];
 const toggle=el('button','nr-control',[icon('signal'),relayT('Поиск места',"Find best location")]);toggle.type='button';
 const done=el('button','nr-control',relayT('Завершить поиск',"Finish survey"));done.type='button';
 const big=el('strong','nr-seek-value','—'),info=el('p','nr-min','');
 const name=el('input','nr-control');name.maxLength=30;name.placeholder=relayT('Где стоит (коридор, шкаф…)',"Location (hallway, cabinet…)");name.setAttribute('aria-label',relayT('Название места',"Location name"));
 const save=el('button','nr-control',relayT('Запомнить место',"Save location")),reset=el('button','nr-control',relayT('Сбросить',"Reset")),list=el('ul','nr-seek-list');save.type=reset.type='button';
 const panel=el('div','nr-seek',[big,info,el('div','nr-line nr-seek-form',[name,save,done,reset]),list,el('p','nr-note',relayT('10 свежих замеров, не менее 9 секунд. Сравниваются только места на одном узле, канале и ширине. Записи хранятся в этом браузере.',"10 recent samples, at least 9 seconds. Only locations on the same peer, channel and width are compared. Records stay in this browser."))]);panel.hidden=true;
 const round=n=>ok(n)?Math.round(n):null;
 function stats(){const a=last.map(x=>x.value);return a.length?{signal:round(a.reduce((s,v)=>s+v,0)/a.length),min:Math.min(...a),max:Math.max(...a),spread:Math.max(...a)-Math.min(...a)}:null}
 function ready(){const elapsed=last.length?last[last.length-1].time-last[0].time:0;return on&&last.length===10&&elapsed>=9000&&elapsed<=15000&&performance.now()-previous<=3000}
 function draw(now){const a=stats();big.textContent=unit(now,relayT('дБм',"dBm"));big.className='nr-seek-value nr-signal '+signalColor(now);
  info.textContent=last.length+relayT(' из 10 · Среднее '," of 10 · Average ")+unit(a&&a.signal,relayT('дБм',"dBm"))+relayT(' · Мин '," · Min ")+unit(a&&a.min,relayT('дБм',"dBm"))+relayT(' · Макс '," · Max ")+unit(a&&a.max,relayT('дБм',"dBm"))+relayT(' · Разброс '," · Range ")+unit(a&&a.spread,relayT('дБ',"dB"))+relayT(' · Лучшее '," · Best ")+unit(best,relayT('дБм',"dBm"));
  save.disabled=!ready();name.hidden=privacyMode==='screenshot';
  const peers=group?places.filter(p=>p.group===group):[];const bestSaved=peers.length>=2?Math.max(...peers.map(p=>p.signal)):null;
  list.replaceChildren(...places.map((p,i)=>({p,i})).sort((x,y)=>y.p.signal-x.p.signal||x.i-y.i).map(({p,i})=>{
   const rm=el('button','nr-control nr-place-remove','×');rm.type='button';rm.setAttribute('aria-label',relayT('Удалить ',"Remove ")+named('place',p.name,(p.id??i)));rm.onclick=()=>{places.splice(i,1);store('places',places);draw(last.at(-1)?.value??null)};
   const previous=group&&p.group===group?places.slice(0,i).filter(x=>x.group===p.group).at(-1):null,compare=previous?p.signal-previous.signal:null;const winner=group&&p.group===group&&p.signal===bestSaved;
   return el('li',winner?'nr-place-best':'',[el('div','nr-place-name',[el('strong','',named('place',p.name,(p.id??i))),winner?chip(relayT('Лучшее',"Best"),'ok'):!group||p.group!==group?chip(relayT('Вне сравнения',"Not comparable"),''):null,el('small','nr-min',qualityLabel(p.signal)+(ok(p.spread)?relayT(' · разброс '," · range ")+unit(p.spread,relayT('дБ',"dB")):'')+(ok(compare)?relayT(' · к предыдущему '," · vs. previous ")+(compare>0?'+':'')+unit(compare,relayT('дБ',"dB")):''))]),el('strong','',unit(p.signal,relayT('дБм',"dBm"))),rm]);
  }));
 }
 function lost(){clearTimeout(expiry);expiry=null;last=[];best=null;group=null;peer=null;previous=-Infinity;if(on)draw(null)}
 function switchOn(v){on=v;panel.hidden=!on;toggle.setAttribute('aria-pressed',String(on));lost();change()}
 toggle.onclick=()=>switchOn(!on);done.onclick=()=>switchOn(false);
 reset.onclick=()=>{places=[];store('places',places);lost()};
 save.onclick=()=>{if(!ready()){lost();return}const a=stats();places.push({group,name:privacyMode==='screenshot'?relayT('Место ',"Location ")+(places.length+1):name.value.trim()||relayT('Место ',"Location ")+(places.length+1),...a,id:String(Date.now())+'-'+(++seq)});places=places.slice(-8);store('places',places);name.value='';draw(last[last.length-1].value)};
 return {toggle,panel,active:()=>on,repaint(){if(on)draw(last.at(-1)?.value??null)},add(l){if(!on)return;const id=identity(l),now=performance.now();const g=placeGroup(l);if(id!==peer||group!==g||now-previous>3000){lost();peer=id;group=g}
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
  if(weakSince!==null&&now-weakSince>=60000)out.push(relayT('Сигнал от основного роутера слабый уже больше минуты.',"The main router signal has been weak for over a minute."));
  const pings=p?h.samples.slice(-2):[];if(pings.length===2&&pings.every(x=>x.ping==='loss'&&samePeer(x,l)&&x.gateway===p.gateway))out.push(relayT('Шлюз LAN не отвечает два замера подряд.',"The LAN gateway did not respond to two consecutive samples."));
  if(ok(b.overlayAvailableKiB)&&b.overlayAvailableKiB<1024)out.push(relayT('На флеше меньше 1 МиБ свободного места.',"Less than 1 MiB of flash is free."));
  box.hidden=!out.length;box.replaceChildren(...out.map(t=>el('p','',t)));
 }
 return {update,reset}
}
function nightControl(change){
 const hours=Array.from({length:24},(_,i)=>[String(i),String(i).padStart(2,'0')+':00']);
 const from=choose(relayT('Гасить светодиоды с',"Turn LEDs off from"),hours),to=choose(relayT('Гасить светодиоды до',"Turn LEDs off until"),hours),save=el('button','nr-control',relayT('Сохранить',"Save")),off=el('button','nr-control',relayT('Выключить ночной режим',"Disable night mode")),state=el('p','nr-note',relayT('Ночной режим: нет данных',"Night mode: no data")),result=el('p','nr-note','');
 from.value='23';to.value='7';save.type=off.type='button';result.setAttribute('role','status');
 let dirty=false,sending=false,allowed=false;function access(v){allowed=v===true;from.disabled=to.disabled=save.disabled=off.disabled=!allowed||sending}access(false);from.onchange=to.onchange=()=>{dirty=true};
 async function send(a,b){if(!allowed||sending)return;sending=true;access(allowed);let done=false;try{const r=await setLedNight(a,b);done=!!(r&&r.ok===true)}catch(_){}
  result.textContent=done?relayT('Настройка сохранена.',"Settings saved."):relayT('Не удалось сохранить. Войдите в LuCI заново и повторите.',"Could not save. Sign in to LuCI again and retry.");if(done){dirty=false;change()}sending=false;access(allowed)}
 save.onclick=()=>{if(from.value===to.value){result.textContent=relayT('Начало и конец должны различаться.',"Start and end must differ.");return}send(from.value,to.value)};off.onclick=()=>send('off','');
 const routerClock=el('p','nr-min',relayT('Время роутера: —',"Router time: —"));const body=el('div','nr-night',[el('strong','',relayT('Ночной режим светодиодов',"LED night mode")),el('div','nr-line',[el('span','',relayT('с',"from")),from,el('span','',relayT('до',"to")),to,save,off]),state,routerClock,result]);
 return {body,access,update(v,b){const m=typeof v==='string'&&/^(\d{1,2}) (\d{1,2})$/.exec(v),n=nightSummary(v,b);state.textContent=n.enabled?relayT('Сейчас: гаснут с ',"Currently off from ")+m[1]+relayT(':00 до ',":00 to ")+m[2]+relayT(':00 по времени роутера.',":00, router time."):n.known?relayT('Сейчас: выключен.',"Currently disabled."):relayT('Ночной режим: не настроен / нет данных',"Night mode: not configured / no data");routerClock.textContent=relayT('Время роутера: ',"Router time: ")+n.time;
  if(n.enabled&&m&&!dirty&&document.activeElement!==from&&document.activeElement!==to){from.value=String(+m[1]);to.value=String(+m[2])}}};
}
// Native procd operation; LuCI supplies the authenticated session. Never send a command, address or retry.
function rebootControl(canStart){
 const b=el('button','nr-control nr-reboot',relayT('Перезагрузить ретранслятор',"Reboot relay")),cancel=el('button','nr-control',relayT('Отмена',"Cancel")),confirm=el('button','nr-control nr-reboot-confirm',relayT('Да, перезагрузить',"Yes, reboot")),note=el('p','nr-note');
 for(const n of [b,cancel,confirm])n.type='button';b.hidden=true;b.setAttribute('aria-haspopup','dialog');note.setAttribute('role','status');
 const title=el('h2','',relayT('Перезагрузить ретранслятор?',"Reboot the relay?"));title.id='nr-reboot-title';
 const reason=el('p','',relayT('Связь через ретранслятор прервётся, часовая история в RAM очистится. Настройки останутся.',"The connection through the relay will be interrupted and the hourly RAM history will be cleared. Settings will remain."));reason.id='nr-reboot-impact';
 const dlg=el('dialog','nr-dialog nr-reboot-dialog',el('div','nr-dialog-frame',[title,reason,el('div','nr-line',[cancel,confirm])]));dlg.setAttribute('aria-labelledby',title.id);dlg.setAttribute('aria-describedby',reason.id);
 let pending=false,live=true;const check=()=>updateAccess('ubus','system','reboot').catch(()=>false);
 const active=()=>live&&b.isConnected&&!document.hidden;function close(){if(dlg.open)dlg.close();if(b.isConnected&&!b.hidden)b.focus({preventScroll:true})}
 async function access(){const allowed=await check();if(live){b.hidden=allowed!==true;if(b.hidden)close()}}
 b.onclick=async()=>{if(!active()||pending||dlg.open)return;if(!canStart()){note.textContent=relayT('Завершите проверку или установку обновления и повторите.',"Finish checking or installing the update and try again.");return}if(await check()!==true||!active()||pending||dlg.open)return;note.textContent='';dlg.showModal();cancel.focus()};
 cancel.onclick=close;dlg.addEventListener('cancel',e=>{e.preventDefault();close()});
 confirm.onclick=async()=>{if(!active()||pending||!dlg.open)return;pending=true;confirm.disabled=true;cancel.disabled=true;
  try{const [granted,status]=await Promise.all([check(),updateStatus().catch(()=>null)]);if(!active()||!dlg.open||granted!==true||!canStart()||!validUpdate(status)||['checking','installing'].includes(status.state)){note.textContent=relayT('Перезагрузка отменена.',"Reboot cancelled.");return}
   close();b.disabled=true;await rpc.declare({object:'system',method:'reboot',reject:true,nobatch:true})();note.textContent=relayT('Запрос принят. Подключитесь снова после запуска.',"Request accepted. Reconnect after startup.");
  }catch(_){b.disabled=true;note.textContent=relayT('Ответ не получен. Проверьте доступность ретранслятора перед повтором.',"No response received. Check that the relay is reachable before trying again.")}
  finally{pending=false;confirm.disabled=false;cancel.disabled=false;close()}};
 return {body:el('div','nr-reboot-control',[b,note,dlg]),access,dispose(){live=false;if(dlg.open)dlg.close()}};
}
