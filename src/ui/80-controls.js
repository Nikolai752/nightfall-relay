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
 const shared=header.querySelector(':scope > .nr-shell-burger'),burger=shared||el('button','nr-burger',icon('menu'));
 const oldBurger=shared&&Array.from(shared.childNodes),oldBurgerLabel=shared?.getAttribute('aria-label');
 if(shared)burger.replaceChildren(icon('menu'));
 burger.type='button';burger.setAttribute('aria-label',relayT('Меню',"Menu"));burger.setAttribute('aria-expanded','false');
 if(!shared){burger.onclick=()=>burger.setAttribute('aria-expanded',String(header.classList.toggle('nr-menu-open')));header.append(burger)}
 return {privacy,restore(){if(shared){burger.replaceChildren(...oldBurger);if(oldBurgerLabel===null)burger.removeAttribute('aria-label');else burger.setAttribute('aria-label',oldBurgerLabel);burger.setAttribute('aria-expanded','false')}else burger.remove();header.classList.remove('nr-menu-open');logo.remove();brand.append(...nodes);host.remove();brand.classList.remove('nr-nav-brand');if(oldLabel===null)brand.removeAttribute('aria-label');else brand.setAttribute('aria-label',oldLabel)}};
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
 const from=choose(relayT('Гасить светодиоды с',"Turn LEDs off from"),hours),to=choose(relayT('Гасить светодиоды до',"Turn LEDs off until"),hours);
 function button(label){const b=el('button','nr-control',label);b.type='button';return b}
 const save=button(relayT('Сохранить',"Save")),off=button(relayT('Выключить ночной режим',"Disable night mode")),test=button(relayT('Проверить светодиоды',"Test LEDs"));
 const state=el('p','nr-note'),result=el('p','nr-note'),routerClock=el('p','nr-min'),next=el('strong','nr-led-next'),hint=el('p','nr-min');
 const lamps=el('div','nr-lamps'),bar=el('div','nr-led-bar'),pin=el('i');bar.append(pin);
 const labels=[
  ['Wi-Fi 2.4',relayT('Первая отметка сигнала',"First signal indicator"),'white'],
  ['WPS',relayT('Вторая отметка сигнала',"Second signal indicator"),'white'],
  ['Wi-Fi 5',relayT('Слабый сигнал или обрыв',"Weak signal or disconnection"),'red'],
  [relayT('Питание',"Power"),relayT('Состояние устройства',"Device status"),'white'],
  ['LAN',relayT('Проводное подключение',"Wired connection"),'green']
 ];
 const checks=[relayT('Гасить индикаторы сигнала',"Turn off signal LEDs"),relayT('Гасить индикатор питания',"Turn off power LED"),relayT('Мигать красным при обрыве связи ночью',"Flash red on disconnection at night"),relayT('Гасить индикатор LAN',"Turn off LAN LED")].map((label,i)=>{
  const box=el('input');box.type='checkbox';box.checked=i!==3;
  return {box,row:el('label','nr-led-choice',[box,el('span','',label),el('small')])}
 });
 const guide=el('details','nr-led-guide',[el('summary','',relayT('Что означают огни?',"What do the lights mean?")),
  el('p','nr-note',relayT('Два белых — хороший сигнал (от −67 дБм). Один белый — средний (от −78 дБм). Красный — слабый. Мигающий красный — связь с роутером потеряна.',"Two white lights indicate good signal (from −67 dBm), one indicates moderate signal (from −78 dBm). Solid red means weak signal. Flashing red means the router link is down.")),
  el('p','nr-note',relayT('При работе службы Relay лампа WPS показывает уровень сигнала. Учитываются до пяти замеров с запасом 2 дБ. Гаснут только лампы, Wi-Fi и LAN продолжают работать.',"Relay uses the WPS light for signal quality. It averages up to five samples with a 2 dB margin. Turning off lights leaves Wi-Fi and LAN running."))]);
 const body=el('div','nr-night',[lamps,guide,el('div','nr-line',[test,hint]),el('div','nr-led-plan',[el('strong','',relayT('Ночной режим светодиодов',"LED night mode")),routerClock,next,bar,state]),
  el('div','nr-line',[el('span','',relayT('с',"from")),from,el('span','',relayT('до',"to")),to]),
  ...checks.map(c=>c.row),el('div','nr-line',[save,off]),result]);
 from.value='23';to.value='7';result.setAttribute('role','status');
 let dirty=false,sending=false,allowed=false,info=null,active=false,pending=false;
 function access(v){
  allowed=v===true;const locked=!allowed||sending;
  from.disabled=to.disabled=save.disabled=off.disabled=locked;
  test.disabled=locked||!active||!info||pending;
  checks.forEach(({box,row},i)=>{
   const supported=info&&(i===1?info[9]==='1':i===3?info[10]==='1':true);
   box.disabled=locked||!supported;row.lastChild.textContent=supported?'':relayT('Недоступно',"Unavailable")
  })
 }
 access(false);
 from.onchange=to.onchange=()=>{dirty=true;result.textContent=''};
 for(const {box} of checks)box.onchange=from.onchange;
 async function send(a,b){
  if(!allowed||sending)return;
  const testing=a==='test';sending=true;access(allowed);let done=false;
  try{
   const flags=checks.map(c=>Number(c.box.checked)).join('');
   const r=await (a==='off'||testing||!info?setLedNight(a,b):setLedOptions(a,b,flags));
   done=r?.ok===true
  }catch(_){}
  result.textContent=testing?(done?relayT('Проверка запрошена. Наблюдайте за лампами на устройстве.',"Test requested. Watch the lights on the device."):relayT('Проверка недоступна. Проверьте службу светодиодов.',"Test unavailable. Check the LED service.")):done?relayT('Настройка сохранена.',"Settings saved."):relayT('Не удалось сохранить. Проверьте права и повторите.',"Could not save. Check permissions and retry.");
  if(done){if(testing)pending=true;else dirty=false;change()}
  sending=false;access(allowed)
 }
 save.onclick=()=>{if(from.value===to.value){result.textContent=relayT('Начало и конец должны различаться.',"Start and end must differ.");return}send(from.value,to.value)};
 off.onclick=()=>send('off','');test.onclick=()=>send('test','');
 return {body,access,update(v,b,detail,led){
  const n=nightSummary(v,b),m=n.enabled?v.split(' ').map(Number):null;
  info=typeof detail==='string'&&/^[01]{4}[01bx]{5}[01]{3}$/.test(detail)?detail:null;
  active=Object.hasOwn(ledText,led);pending=info?.[11]==='1';
  lamps.replaceChildren(...labels.map(([name,desc,color],i)=>{
   const x=info?.[4+i],lit=x==='1'||x==='b';
   return el('div','nr-lamp',[el('i',lit?color+(x==='b'?' pulse':''):''),el('div','',[el('strong','',name),el('p','nr-min',desc)]),el('span','',x==='b'?relayT('Мигает',"Flashing"):x==='1'?relayT('Горит',"On"):x==='0'?relayT('Погашен',"Off"):relayT('Нет данных',"No data"))])
  }));
  hint.textContent=!active?relayT('Нет данных службы Relay. Расписание применяется при её работе.',"Relay service unavailable. The schedule requires the service."):pending?relayT('Идёт проверка…',"Testing…"):relayT('По очереди, по 2 с. Затем вернётся обычный режим.',"Each supported LED lights for 2 s, then normal operation resumes.");
  state.textContent=m?n.period+relayT(' · ежедневно'," · daily"):n.known?relayT('Сейчас: выключен.',"Currently disabled."):relayT('Ночной режим: не настроен / нет данных',"Night mode: not configured / no data");
  routerClock.textContent=relayT('Время роутера: ',"Router time: ")+n.time;
  bar.hidden=!m||n.time==='—';next.textContent='';
  if(!bar.hidden){
   const [a,z]=m,[hh,mm]=n.time.split(':').map(Number),now=hh*60+mm,duration=(z-a+24)%24;
   const inside=(now-a*60+1440)%1440<duration*60,left=((inside?z:a)*60-now+1440)%1440;
   next.textContent=(inside?relayT('До конца ночного режима ',"Night mode ends in "):relayT('До ночного режима ',"Night mode starts in "))+Math.floor(left/60)+relayT(' ч '," h ")+left%60+relayT(' мин'," min");
   state.textContent+=' · '+duration+relayT(' ч'," h");
   const lo=Math.min(a,z)*100/24,hi=Math.max(a,z)*100/24,night='var(--violet)',day='var(--blue-bg)',outer=a>z?night:day,inner=a>z?day:night;
   bar.style.background='linear-gradient(90deg,'+outer+' '+lo+'%,'+inner+' '+lo+'% '+hi+'%,'+outer+' '+hi+'%)';pin.style.left=now/14.4+'%'
  }
  if(!dirty){
   if(m&&document.activeElement!==from&&document.activeElement!==to){from.value=String(m[0]);to.value=String(m[1])}
   if(info)checks.forEach(({box},i)=>box.checked=info[i]==='1')
  }
  access(allowed)
 }};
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
