const updateEvery=6*60*60*1000, updatePoll=5000, updateAutoKey='nightfall-relay:update-auto:v1', updateLastKey='nightfall-relay:update-last-attempt:v1';
const updaterVersion='0.1.0';
const uiRevision='0.1.0';
const updateStates=['unconfigured','unavailable','idle','checking','current','available','installing','success','error'];
const safeVersion=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9.+_-]{0,63}$/.test(v);
// The backend owns its clock and re-verifies the signature/expiry on install.
 // Reject incomplete/contradictory status before presenting confirmation;
 // never compare its absolute expiry with the browser's potentially skewed clock.
function signedOffer(s){return s&&s.state==='available'&&safeVersion(s.version)&&typeof s.sha256==='string'&&/^[a-fA-F0-9]{64}$/.test(s.sha256)&&Number.isSafeInteger(s.checked)&&s.checked>=1577836800&&Number.isSafeInteger(s.expires)&&s.expires>s.checked&&s.expires<=2147483647?{version:s.version,sha256:s.sha256}:null}
function validUpdate(s){return s&&typeof s==='object'&&updateStates.includes(s.state)&&safeVersion(s.current)&&typeof s.configured==='boolean'}
function updateError(code){
 const labels={not_tar:relayT('Обновление предназначено только для TAR-установок Relay.',"Updates are for TAR Relay installations only."),worker_start:relayT('Не удалось запустить задание обновления.',"Could not start the update job."),unsafe_state:relayT('Временное состояние требует ручной проверки.',"Temporary state requires manual inspection."),invalid_state:relayT('Не удалось прочитать состояние.',"Could not read the state."),offer_expired:relayT('Срок предложения истёк; проверьте снова.',"The offer has expired; check again."),manifest_expired:relayT('Срок подписи опубликованного манифеста истёк. Дождитесь его обновления владельцем.',"The published manifest signature has expired. Wait for the owner to refresh it."),interrupted:relayT('Задание прервано. Проверьте установленную версию через SSH.',"The job was interrupted. Verify the installed version over SSH."),rollback_failed:relayT('Откат не завершён. Остановитесь и проверьте журнал через SSH.',"Rollback did not complete. Stop and inspect the log over SSH."),archive_invalid:relayT('Неверный формат архива.',"Invalid archive format."),version_mismatch:relayT('Версия после установки не подтверждена.',"The version after installation is not confirmed."),key_missing:relayT('Нет ключа владельца релизов.',"No release-owner public key."),key_invalid:relayT('Ключ владельца некорректен.',"The release-owner key is invalid."),tools_missing:relayT('На устройстве отсутствуют необходимые инструменты.',"Required tools are missing on the device."),signature:relayT('Подпись релиза не подтверждена.',"The release signature is not confirmed."),signature_failed:relayT('Подпись релиза не подтверждена.',"The release signature is not confirmed."),manifest_invalid:relayT('Манифест релиза некорректен.',"Invalid release manifest."),hash_mismatch:relayT('Контрольная сумма архива не совпала.',"Archive checksum mismatch."),network:relayT('Не удалось получить данные релиза.',"Could not retrieve release data."),download:relayT('Не удалось загрузить релиз.',"Could not download the release."),rate_limit:relayT('Недавняя проверка уже выполнена; повторите позже.',"A recent check was already performed; try again later."),permission:relayT('Нет прав на обновление.',"No permission to update."),denied:relayT('Нет прав на обновление.',"No permission to update."),busy:relayT('Другая операция ещё выполняется.',"Another operation is still running."),space:relayT('Недостаточно места для безопасного обновления.',"Not enough space for a safe update."),install_failed:relayT('Установка не завершена.',"Installation did not complete."),offer_changed:relayT('Подписанное предложение изменилось; проверьте снова.',"The signed offer changed; check again.")};
 return typeof code==='string'&&Object.hasOwn(labels,code)?labels[code]:(typeof code==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(code)?relayT('Операция завершилась ошибкой: ',"Operation failed: ")+code+'.':relayT('Операция не подтверждена. Проверьте состояние и используйте штатный SSH-способ при необходимости.',"Operation not confirmed. Check the state and use the standard SSH method if necessary."));
}
function updater(root){
 const [card,content]=block(relayT('Обновления Relay',"Relay updates"),null,'nr-update',relayT('Подписанные релизы владельца',"Releases signed by the owner"),'refresh');
 const checklist=el('ul','nr-update-checklist'),current=el('strong','nr-update-version','—'),readiness=el('dl','nr-update-readiness nr-stats'),status=chip(relayT('Ожидание',"Waiting"),''),checked=el('span','nr-min',relayT('Последняя проверка: —',"Last check: —")),offer=el('div','nr-update-offer'),message=el('p','nr-note nr-update-message',relayT('Запрашиваем состояние обновлений…',"Retrieving update status…"));
 message.setAttribute('role','status');
 const check=el('button','nr-control',[icon('refresh'),relayT('Проверить обновления',"Check for updates")]),install=el('button','nr-control nr-update-install',relayT('Установить',"Install")),refresh=el('button','nr-control nr-update-status',[icon('info'),relayT('Обновить статус',"Refresh status")]),reload=el('button','nr-control nr-update-reload',[icon('refresh'),relayT('Перезагрузить интерфейс',"Reload interface")]);
 for(const b of [check,install,refresh,reload])b.type='button';
 const auto=el('input','');auto.type='checkbox';auto.setAttribute('aria-label',relayT('Автопроверка обновлений',"Automatic update checks"));
 try{auto.checked=localStorage.getItem(updateAutoKey)==='1'}catch(_){}
 const toggle=el('label','nr-update-auto',[auto,el('span','',[el('strong','',relayT('Автопроверка',"Automatic checks")),el('small','nr-min',relayT('Только открытая страница · не чаще 6 ч',"Only while the page is open · at most every 6 h"))])]);
 content.append(el('div','nr-update-current',[el('div','',[el('span','nr-k',relayT('Установлена версия',"Installed version")),current]),status]),el('p','nr-min',relayT('Обновление Nightfall Relay, не прошивки OpenWrt.',"Updates Nightfall Relay, not OpenWrt firmware.")),offer,checklist,el('details','nr-update-technical',[el('summary','',relayT('Технические сведения',"Technical details")),readiness,checked]),message,toggle,el('div','nr-update-actions',[check,install,refresh,reload]),el('p','nr-note',relayT('Установка только после вашего подтверждения. Резервный способ: локальный TAR + SHA-256 владельца через штатный SSH-установщик.',"Installation requires your confirmation. Fallback: use the standard SSH installer with the owner's local TAR + SHA-256.")));
 const dialog=el('dialog','nr-dialog nr-update-dialog'), frame=el('div','nr-dialog-frame'),dt=el('h2','',relayT('Подтверждение обновления',"Confirm update"));dt.id='nr-update-dialog-title';
 const close=el('button','nr-control nr-close','×');close.type='button';close.setAttribute('aria-label',relayT('Закрыть подтверждение обновления',"Close update confirmation"));
 const confirmation=el('div','nr-update-confirm'),cancel=el('button','nr-control',relayT('Отмена',"Cancel")),confirm=el('button','nr-control nr-update-install',relayT('Установить подтверждённую версию',"Install verified version"));
 cancel.type=confirm.type='button';dialog.setAttribute('aria-labelledby',dt.id);
 frame.append(el('div','nr-dialog-head',[dt,close]),confirmation,el('p','nr-note',relayT('Во время обновления интерфейс может временно перестать отвечать. Успех будет показан только после проверки установленной версии.',"The interface may stop responding temporarily during the update. Success appears only after the installed version is verified.")),el('div','nr-update-actions',[cancel,confirm]));dialog.append(frame);root.append(dialog);
 const nightPreview=el('div','nr-maintenance-night'),resourcePreview=el('div','nr-maintenance-resources');
 const ledButton=el('button','nr-control',relayT('Изменить ночной режим',"Change night mode"));ledButton.type='button';
 const panel=fold('updates','nr-card nr-secondary nr-updates-fold',[heading(relayT('Обслуживание',"Maintenance"),relayT('Обновления Relay, индикация и ресурсы',"Relay updates, LEDs and resources"),'refresh')],[card,el('section','nr-maintenance-card',[nightPreview,ledButton,el('p','nr-min',relayT('При обрыве красный LED может мигать и ночью. LAN не меняется.',"The red LED may flash when a connection is lost, even at night. LAN is unchanged."))]),el('section','nr-maintenance-card',[resourcePreview,el('p','nr-min',relayT('История очищается после перезагрузки. Системная копия с ключами остаётся приватной.',"History clears after reboot. The system backup containing keys stays private."))])]);
 function checks(s,available){
  const proved=!transportFailed&&!timedOut&&!!s&&!pending&&s.state==='success'&&safeVersion(s.version)&&s.current===s.version&&(!expectedVersion||s.current===expectedVersion)&&verdict!=='mismatch';
  const offerVerified=!transportFailed&&!timedOut&&!!available&&s?.configured===true&&Number.isSafeInteger(s.expires)&&s.expires>0;
  const toolsReady=!transportFailed&&!timedOut&&s?.canUpdate===true&&permissions?.check===true&&permissions?.install===true;
  return [[offerVerified||proved,relayT('Подпись и срок действия подтверждены при последней проверке',"Signature and expiry confirmed on last check"),relayT('Подпись и срок действия не подтверждены',"Signature and expiry not confirmed")],[toolsReady,relayT('Утилиты и права администратора подтверждены',"Tools and administrator rights confirmed"),relayT('Утилиты и права не подтверждены',"Tools and rights not confirmed")],[proved,relayT('Свободное место, SHA-256 и формат архива проверены',"Free space, SHA-256 and archive format verified"),relayT('Место, SHA-256 и формат архива · проверка при установке',"Space, SHA-256 and archive format · checked during installation")],[proved,relayT('Установка завершена, версия подтверждена',"Installation complete; version confirmed"),relayT('Установка только после подтверждения',"Installation requires confirmation")]];
 }
 function checkRows(s,available){return checks(s,available).map(([done,yes,no])=>el('li',done?'verified':'waiting',[el('span','nr-check-mark',done?'✓':'○'),el('span','',done?yes:no)]))}
 function renderMaintenance(b,led){const n=nightSummary(led,b),h=historyUsage(b);nightPreview.replaceChildren(el('div','nr-line',[el('strong','',relayT('Ночной режим',"Night mode")),chip(n.known?n.enabled?relayT('Расписание настроено',"Schedule configured"):relayT('Выключен',"Off"):relayT('Нет данных',"No data"),n.enabled?'ok':'')]),el('strong','nr-maintenance-value',n.period),el('p','nr-min',relayT('По времени роутера · сейчас ',"Router time · now ")+n.time));
  resourcePreview.replaceChildren(el('div','nr-line',[el('strong','',relayT('История и память',"History and memory")),chip('RAM only','ok')]),el('strong','nr-maintenance-value',h.text),el('p','nr-min',relayT('Текущий файл истории · максимум 121 срез · 1 час',"Current history file · up to 121 samples · 1 h")),el('dl','nr-stats nr-maintenance-stats',[cell(relayT('Свободно overlay',"Overlay free"),unit(ok(b?.overlayAvailableKiB)?b.overlayAvailableKiB/1024:null,relayT('МиБ',"MiB"))),cell(relayT('Доступно RAM',"RAM available"),unit(ok(b?.availableKiB)?b.availableKiB/1024:null,relayT('МиБ',"MiB"))),cell(relayT('Сбор без открытого LuCI',"Collection without LuCI open"),relayT('30 с',"30 s"))]));
 }
 let confirmScroll=null,value=null,resources=null,ledSetting=null,lastResourceSignature='',verdict='',expectedVersion=null,seeking=false,resumeNeeded=false,disposed=false,inFlight=false,pending=null,timer=null,chosen=null,notice='',transportFailed=false,timedOut=false,permissions=null;
 function runnable(){return !disposed&&root.isConnected&&!document.hidden}
 function allowed(kind='check',automatic=false){return !!(!transportFailed&&!timedOut&&value&&value.configured===true&&value.canUpdate===true&&permissions?.[kind]===true&&(!automatic||permissions.install===true)&&!['unconfigured','unavailable','checking','installing'].includes(value.state))}
 function storedAttempt(){try{const n=Number(localStorage.getItem(updateLastKey));if(Number.isFinite(n)&&n>0)return n}catch(_){}return 0}
 let localAttempt=0;function lastAttempt(){return Math.max(localAttempt,storedAttempt())}
 function attempted(){localAttempt=Date.now();try{localStorage.setItem(updateLastKey,String(localAttempt))}catch(_){}}
 function render(){
  const s=value, available=signedOffer(s), working=!!pending||inFlight||!!(s&&['checking','installing'].includes(s.state));
  const names={unconfigured:relayT('Не настроено',"Not configured"),unavailable:relayT('Недоступно',"Unavailable"),idle:relayT('Готово к проверке',"Ready to check"),checking:relayT('Проверяем…',"Checking…"),current:relayT('Актуальная версия',"Up to date"),available:relayT('Есть обновление',"Update available"),installing:relayT('Установка…',"Installing…"),success:relayT('Установлено',"Installed"),error:relayT('Ошибка',"Error")};
  const confirmed=s?.state==='success'&&safeVersion(s.version)&&s.current===s.version&&(!expectedVersion||s.current===expectedVersion)&&verdict!=='mismatch';
  const style=s&&(['current','available'].includes(s.state)||confirmed)?'ok':s&&['unavailable','unconfigured','error','success'].includes(s.state)?'warn':'';
  current.textContent=s?s.current:'—';
  const date=v=>Number.isSafeInteger(v)&&v>0&&v<253402300800?new Date(v*1000).toLocaleString(relayLocale):'—';
  const key=s&&typeof s.keySha256==='string'&&/^[a-f0-9]{64}$/.test(s.keySha256)?s.keySha256:'—';
  const tools=s?.canUpdate===true?relayT('Готовы',"Ready"):s?.missingTool?relayT('Нет: ',"Missing: ")+String(s.missingTool).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40):s?.error==='tools_missing'?relayT('Проверьте утилиты',"Check required tools"):relayT('Не подтверждено',"Not confirmed");
  readiness.replaceChildren(cell(relayT('Загружен интерфейс',"Interface loaded"),updaterVersion),cell(relayT('Утилиты',"Tools"),tools),cell(relayT('SHA-256 публичного ключа',"Public key SHA-256"),key),cell(relayT('Действительно до',"Valid until"),date(s?.expires)),cell(relayT('Свободно overlay',"Overlay free"),unit(ok(resources?.overlayAvailableKiB)?resources.overlayAvailableKiB/1024:null,relayT('МиБ',"MiB"))),cell(relayT('Доступно RAM',"RAM available"),unit(ok(resources?.availableKiB)?resources.availableKiB/1024:null,relayT('МиБ',"MiB"))));
  reload.hidden=!(s&&s.current!==updaterVersion&&!['checking','installing'].includes(s.state));reload.disabled=working||transportFailed;
  checklist.replaceChildren(...checkRows(s,available));
  status.textContent=timedOut?relayT('Не подтверждено',"Not confirmed"):pending?(pending.kind==='install'?relayT('Проверяем установку…',"Verifying installation…"):relayT('Проверяем…',"Checking…")):transportFailed?relayT('Связь недоступна',"Connection unavailable"):s?s.state==='success'&&!confirmed?relayT('Не подтверждено',"Not confirmed"):names[s.state]:relayT('Ожидание',"Waiting");status.className='nr-chip '+(transportFailed||timedOut?'warn':pending||inFlight?'':style);
  checked.textContent=relayT('Последняя проверка: ',"Last check: ")+(s&&Number.isSafeInteger(s.checked)&&s.checked>0&&s.checked<253402300800?new Date(s.checked*1000).toLocaleString(relayLocale):'—');
  const note=available&&s&&typeof s.notes==='string'?s.notes.slice(0,2000):'';
  offer.replaceChildren(...(available?[el('div','nr-update-signed',[glyph('info','blue'),el('div','',[el('span','nr-k',relayT('Подписанный релиз',"Signed release")),el('strong','',available.version)])]),el('div','nr-update-hash',[el('span','nr-min','SHA-256'),el('code','',available.sha256)]),...(note?[el('p','nr-update-notes',note)]:[])]:[]));
  offer.hidden=!available;
  if(available||(s&&['installing','error'].includes(s.state)))panel.open=true;
  let why='';
  if(s&&s.state==='unconfigured')why=relayT('Для защищённых обновлений нужен ключ владельца релизов. До настройки доступна ручная установка через SSH.',"Secure updates require the release-owner public key. Manual SSH installation is available until it is configured.");
  else if(s&&s.state==='unavailable')why=relayT('Обновление недоступно: ',"Update unavailable: ")+(s.error?updateError(s.error):relayT('проверьте необходимые инструменты и настройки.',"Check the required tools and settings."));
  else if(s&&(s.canUpdate!==true||!permissions?.check||!permissions?.install))why=relayT('Для проверки и установки необходимы подтверждённые права администратора и средства защищённого обновления.',"Checking and installing require confirmed administrator rights and secure update tools.");
  else if(s&&s.state==='error')why=updateError(s.error);
  else if(s&&s.state==='available'&&!available)why=relayT('Подтверждённая версия, контрольная сумма или срок действия не получены. Установка заблокирована.',"Confirmed version, checksum or expiry missing. Installation is blocked.");
  else if(s&&s.state==='success')why=confirmed?relayT('Версия подтверждена: ',"Version confirmed: ")+s.current:relayT('Результат не подтверждён: проверьте установленную версию через SSH.',"Result not confirmed: verify the installed version over SSH.");
  else if(s&&s.state==='current')why=relayT('Подписанное обновление не требуется.',"No signed update required.");
  else if(!s)why=relayT('Сервис обновлений не ответил. Используйте ручной способ при необходимости.',"The update service did not respond. Use the manual method if necessary.");
  message.textContent=notice||why;
  check.disabled=working||!allowed('check');install.hidden=!available;install.disabled=working||!allowed('install')||!available;refresh.disabled=inFlight;
  install.textContent=available?relayT('Установить ',"Install ")+available.version:relayT('Установить',"Install");
  auto.disabled=working||(!auto.checked&&!allowed('check',true));
 }
 function clearTimer(){clearTimeout(timer);timer=null}
 function schedule(){
  clearTimer();if(!runnable()||inFlight)return;
  if(pending){timer=setTimeout(()=>poll(),updatePoll);return}
  if(!seeking&&auto.checked&&allowed('check',true)&&!(value&&value.state==='available')){
   // No repeated auto-check for an offer already visible. Browser and backend both limit checks.
   const delay=Math.max(0,lastAttempt()+updateEvery-Date.now());timer=setTimeout(()=>{if(runnable())poll(true)},Math.min(delay,updateEvery));
  }
 }
 function finish(msg){pending=null;notice=msg||'';render()}
 function reconcile(s,direct){
  value=s;transportFailed=false;
  if(!pending){
   if(s.state==='error'||s.state==='unavailable')notice=s.error?updateError(s.error):relayT('Сервис недоступен. Результат не подтверждён.',"Service unavailable. Result not confirmed.");
   if(s.state==='success'&&expectedVersion&&s.current===expectedVersion&&s.version===expectedVersion){verdict='';notice=relayT('Обновление подтверждено: установлена версия ',"Update confirmed: installed version ")+s.current+'.';}
   if(!timedOut&&['checking','installing'].includes(s.state))pending={kind:s.state==='installing'?'external-install':'external-check',start:performance.now(),limit:180000};
   return;
  }
  const op=pending;if(['checking','installing'].includes(s.state))op.observed=true;
  if(s.state==='error'){finish(updateError(s.error));return}
  if(op.kind==='install'){
   if(s.state==='success'&&s.current===op.version&&s.version===op.version){verdict='';finish(relayT('Обновление подтверждено: установлена версия ',"Update confirmed: installed version ")+s.current+'.');return}
   if(s.state==='success'){verdict='mismatch';finish(relayT('Завершение установки не подтверждено: ожидается ',"Installation completion not confirmed: expected ")+op.version+relayT(', текущая версия ',", current version ")+s.current+'.');return}
   if(s.state==='unconfigured'||s.state==='unavailable'){finish(relayT('Установка не подтверждена. ',"Installation not confirmed. ")+(s.error?updateError(s.error):relayT('Проверьте состояние через SSH.',"Check the state over SSH.")));return}
   if(s.canUpdate!==true&&!['checking','installing'].includes(s.state)){finish(relayT('Установка не подтверждена: нет прав администратора.',"Installation not confirmed: no administrator rights."));return}
  }else if(op.kind==='check'){
   if(['available','current'].includes(s.state)){finish(op.uncertain&&!op.observed&&s.checked===op.previousChecked?relayT('Команда проверки не подтверждена; показан предыдущий результат.',"Update check command not confirmed; showing the previous result."):'');return}
   if(['unconfigured','unavailable'].includes(s.state)||s.canUpdate!==true){finish(relayT('Проверка не выполнена. ',"Check not completed. ")+(s.error?updateError(s.error):relayT('Проверьте права и настройки.',"Check permissions and settings.")));return}
   if(direct&&s.state==='idle'){finish(relayT('Проверка не подтверждена. Обновите статус или повторите позже.',"Check not confirmed. Refresh the status or try again later."));return}
  }else if(!['checking','installing'].includes(s.state)){
   finish(s.state==='success'&&safeVersion(s.version)&&s.current===s.version?relayT('Текущая версия подтверждена: ',"Current version confirmed: ")+s.current+'.':s.state==='success'?relayT('Результат установки не подтверждён.',"Installation result not confirmed."):'');return;
  }
 }
 function expired(){if(!pending||performance.now()-pending.start<pending.limit)return false;timedOut=true;finish(relayT('Истекло время ожидания. Результат не подтверждён. Обновите статус или проверьте версию через SSH.',"Timed out. Result not confirmed. Refresh status or verify the version over SSH."));return true}
 async function poll(wantAuto=false,manual=false){
  if(!runnable()||inFlight)return;
  clearTimer();inFlight=true;if(manual){timedOut=false;if(verdict!=='mismatch')notice=''}render();
  try{const auth=wantAuto||!permissions||transportFailed||manual;
   const tasks=[Promise.resolve().then(()=>updateStatus()),...(auth?['check','install'].map(method=>Promise.resolve().then(()=>updateAccess('ubus','nightfall.relay.update',method)).catch(()=>false)):[])];
   const [s,checkAllowed,installAllowed]=await Promise.all(tasks);if(disposed)return;
   if(auth)permissions={check:checkAllowed===true,install:installAllowed===true};if(!validUpdate(s))throw Error('format');reconcile(s,false)}
  catch(_){if(disposed)return;transportFailed=true;if(pending)notice=relayT('Связь с сервисом временно недоступна; ожидаем подтверждение.',"Connection to the service is temporarily unavailable; waiting for confirmation.");else{value=null;notice=relayT('Сервис обновлений недоступен. Проверьте права или воспользуйтесь ручным способом.',"Update service unavailable. Check permissions or use the manual method.")}}
  finally{inFlight=false;if(!disposed){expired();render();if(resumeNeeded&&runnable()){resumeNeeded=false;poll(!seeking);return}if(wantAuto&&!seeking&&auto.checked&&allowed('check',true)&&!pending&&value.state!=='available'&&Date.now()-lastAttempt()>=updateEvery&&runnable())operation('check',null,true);else schedule()}}
 }
 async function operation(kind,selected,automatic=false){
  if(!runnable()||inFlight||pending||!allowed(kind))return;
  if(kind==='install'){
   const now=signedOffer(value);if(!selected||!now||now.version!==selected.version||now.sha256!==selected.sha256){notice=relayT('Подписанное предложение изменилось. Проверьте его снова.',"The signed offer changed. Check it again.");render();return}
  } else attempted();
  clearTimer();timedOut=false;verdict='';expectedVersion=kind==='install'?selected.version:null;pending={kind,version:selected&&selected.version,previousChecked:value.checked,start:performance.now(),limit:kind==='install'?180000:90000};notice='';inFlight=true;render();
  try{const s=kind==='install'?await updateInstall(selected.version,selected.sha256):await updateCheck(automatic);if(disposed)return;
   if(validUpdate(s))reconcile(s,true);else if(!s||s.accepted!==true)throw Error('format');
  }catch(_){if(disposed)return;if(pending)pending.uncertain=true;transportFailed=true;notice=relayT('Команда не подтверждена; проверяем состояние сервиса. Не повторяйте установку до результата.',"Command not confirmed; checking service status. Do not retry installation until the result is known.")}
  finally{inFlight=false;if(!disposed){expired();render();if(resumeNeeded&&runnable()){resumeNeeded=false;poll(!seeking)}else schedule()}}
 }
 function showConfirmation(){
  if(!runnable()||pending||inFlight||!allowed('install'))return;const item=signedOffer(value);if(!item)return;
  chosen=item;confirmation.replaceChildren(el('dl','nr-stats nr-modal-stats',[cell(relayT('Текущая версия',"Current version"),value.current),cell(relayT('Версия обновления',"Update version"),item.version)]),el('div','nr-update-hash',[el('span','nr-min',relayT('SHA-256 из подписанного предложения',"SHA-256 from the signed offer")),el('code','',item.sha256)]),el('ul','nr-update-checklist',checkRows(value,item)),el('p','nr-min',relayT('Локальные имена, настройки и доверенный CA не входят в пакет обновления. Проверка архива и места выполняется до установки. При ошибке предусмотрен штатный откат; результат отката требует подтверждения.',"Local names, settings and the trusted CA are not included in the update. Archive and space are verified before installation. If an error occurs, a standard rollback is provided; its result must be confirmed.")));
  confirm.textContent=relayT('Установить ',"Install ")+item.version;confirmScroll=modalScrollPosition();dialog.showModal();cancel.focus({preventScroll:true});
 }
 function closeConfirmation(){dialog.close();if(!disposed&&root.isConnected){(install.disabled?refresh:install).focus({preventScroll:true});restoreModalScroll(root,confirmScroll)}}
 close.onclick=cancel.onclick=closeConfirmation;confirm.onclick=()=>{const item=chosen;closeConfirmation();operation('install',item)};
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeConfirmation();return}if(e.key!=='Tab')return;const items=[close,cancel,confirm],i=items.indexOf(document.activeElement);e.preventDefault();items[(i<0?0:(i+(e.shiftKey?-1:1)+items.length)%items.length)].focus()},true);
 dialog.addEventListener('close',()=>{if(dialog.open)return;chosen=null;if(!disposed&&(document.activeElement===document.body||dialog.contains(document.activeElement)))(install.disabled?refresh:install).focus({preventScroll:true});if(!disposed)restoreModalScroll(root,confirmScroll);confirmScroll=null});
 check.onclick=()=>operation('check');refresh.onclick=()=>poll(false,true);install.onclick=showConfirmation;reload.onclick=()=>{if(!reload.hidden&&!reload.disabled)location.reload()};
 auto.onchange=()=>{try{localStorage.setItem(updateAutoKey,auto.checked?'1':'0')}catch(_){}schedule()};
 panel.addEventListener('toggle',()=>{if(panel.open&&!disposed){renderMaintenance(resources,ledSetting);render()}});
 renderMaintenance(null,null);render();return {body:card,panel,ledButton,rebootAllowed(){return !!value&&!pending&&!inFlight&&!transportFailed&&!['checking','installing'].includes(value.state)},resources(s,led){const signature=JSON.stringify([s?.overlayAvailableKiB,s?.availableKiB,s?.historyBytes,s?.historyLimitBytes,s?.routerTime,led]);if(signature===lastResourceSignature)return;lastResourceSignature=signature;resources=s;ledSetting=led;if(panel.open){renderMaintenance(s,led);render()}},search(v){seeking=v;clearTimer();schedule()},start(){if(runnable())poll(true)},visibility(){clearTimer();if(runnable()){if(inFlight)resumeNeeded=true;else poll(!seeking)}},dispose(){disposed=true;confirmScroll=null;clearTimer();if(dialog.open)dialog.close()}};
}
