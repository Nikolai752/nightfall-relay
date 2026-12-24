import os,sys,asyncio
from pathlib import Path
R=Path(__file__).resolve().parents[1];sys.path.insert(0,str(R/'tests'))
from test_snapshot import fixture,run
from playwright.async_api import async_playwright
a=R/'payload/www/luci-static';css=(a/'nightfall-relay/dashboard.css').read_text();view=(a/'resources/view/nightfall-relay/overview.js').read_text()
t,p,_=fixture();s=run(p);t.cleanup();s['links'][0]['signal']=-80
s['network']['ipv6']=['2001:db8::17/64','2001:db8::abcd:ef12/64','::1/128']
mac=s['aps'][0]['clients'][0]['mac'];h='<meta name="viewport" content="width=device-width, initial-scale=1"><meta charset=utf-8><main id="target"></main>'
async def new(br,width,historyKind='none',four=True):
 ctx=await br.new_context(viewport={'width':width,'height':750},color_scheme='dark' if width==320 else 'light');pg=await ctx.new_page();err=[];pg.on('pageerror',lambda e:err.append(str(e)))
 await pg.route('http://relay.test/**',lambda r:r.fulfill(body=css if r.request.url.partition('?')[0].endswith('dashboard.css') else h,content_type='text/css' if r.request.url.partition('?')[0].endswith('dashboard.css') else 'text/html'))
 await pg.goto('http://relay.test/cgi-bin/luci/admin/status/overview');await pg.clock.install()
 await pg.evaluate('''([src,data,historyKind,four])=>{
  data.links[0].four=four;
  window.m={data,hidden:false,calls:0,block:false,waiter:null,historyKind,update:{state:'unconfigured',current:'0.1.0-alpha21',configured:false,canUpdate:false,error:'key_missing'}};
  Object.defineProperty(document,'hidden',{get:()=>m.hidden});window.visibility=h=>{m.hidden=h;document.dispatchEvent(new Event('visibilitychange'))};
  const get=()=>{let d=structuredClone(m.data);d.system.uptime+=m.calls;d.system.cpuTotal+=200*m.calls;d.system.cpuIdle+=80*m.calls;if(d.links[0])d.links[0].rxBytes+=500000*m.calls;return d};
  const rpc={declare:s=>async(...args)=>{
   if(s.object==='session')return true;
   if(s.object==='nightfall.relay.names')return {ok:true,manual:{},upstream:{},now:Math.floor(Date.now()/1000)};
   if(s.object==='nightfall.relay.update')return structuredClone(m.update);
   if(s.method==='snapshot'){m.calls++;if(m.block)await new Promise(r=>m.waiter=r);return get()}
   let l=m.data.links[0],n=Math.floor(Date.now()/1000),rows=[];
   if(m.historyKind==='old')rows=[{epoch:n-30,uptime:12300,id:l.ifname+'|02:00:00:00:00:AB|'+l.mhz,ifname:l.ifname,bssid:'02:00:00:00:00:AB',freq:l.mhz,gap:false,signal:-66,noise:-95,snr:29,rxPhy:300,txPhy:300,latency:2,gateway:'192.0.2.1',ping:'ok',state:'up'}];
   if(m.historyKind==='matching')rows=[-60,-30,0].map((dt,i)=>({epoch:n+dt,uptime:12300+i*30,id:l.ifname+'|'+l.bssid+'|'+l.mhz,ifname:l.ifname,bssid:l.bssid,freq:l.mhz,gap:i===0,signal:-66+i,noise:-95,snr:29+i,rxPhy:300,txPhy:300,latency:2+i,gateway:'192.0.2.1',ping:'ok',state:'up'}));
   if(m.historyKind==='dense')rows=Array.from({length:121},(_,i)=>({epoch:n-3600+i*30,uptime:12300+i*30,id:i===115?null:l.ifname+'|'+l.bssid+'|'+l.mhz,ifname:l.ifname,bssid:l.bssid,freq:l.mhz,gap:i===0||i===115||i===116,signal:i===115?null:i===114?-86:-64-(i%3),noise:-95,snr:30,rxPhy:300,txPhy:250,latency:i===115||i===117?null:1+i%3,gateway:'192.0.2.1',ping:i===115?'unknown':i===117?'loss':'ok',state:i===115?'down':'up'}));
   if(m.historyKind==='unknown')rows=[{epoch:n-30,uptime:12300,id:null,ifname:l.ifname,bssid:null,freq:l.mhz,gap:true,signal:null,noise:null,snr:null,rxPhy:null,txPhy:null,ping:'unknown',state:'unknown'}];
   return {version:1,state:'ok',now:n,samples:rows,radios:[],events:['matching','dense'].includes(m.historyKind)?[{epoch:n-30,previousEpoch:n-60,type:'wds-peer'}]:[],complete:true,truncated:false};
  }};
  const v=new Function('view','rpc','L',src)({extend:x=>x},rpc,{resource:n=>'/luci-static/resources/'+n,url:n=>'/cgi-bin/luci/'+n});document.getElementById('target').append(v.render());
 }''',[view,s,historyKind,four])
 await pg.get_by_text('Обновлено',exact=False).wait_for();await pg.clock.run_for(1200)
 return ctx,pg,err
async def main():
 async with async_playwright() as pw:
  br=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for width in [320,390,1280]:
   ctx,pg,err=await new(br,width)
   await pg.locator('.nr-wifi-section>summary').click()
   await pg.evaluate('m.block=true');await pg.clock.run_for(6000);assert await pg.evaluate('m.waiter!==null')
   privacy=pg.get_by_role('button',name='Скрыть MAC и адреса');await privacy.click()
   raw=await pg.locator('.nr').inner_text();assert await privacy.get_attribute('aria-pressed')=='true';assert mac not in raw and '192.0.2.2/24' not in raw
   await pg.locator('button[data-section=lan]').click();dialog=pg.get_by_role('dialog');await dialog.wait_for()
   vals=await dialog.locator('.nr-address').all_text_contents()
   assert vals==['•.•.•.•','••::••','••::••','••::••'],vals
   await pg.keyboard.press('Escape');await dialog.wait_for(state='hidden')
   await pg.get_by_role('button',name='Для скриншота').click()
   rendered=await pg.locator('.nr').inner_text()
   for value in (s['aps'][0]['clients'][0]['name'],s['aps'][0]['ssid'],s['links'][0]['ssid'],s['system']['hostname']):
    if value:assert value not in rendered,(width,value)
   assert await pg.get_by_text('Клиент 1',exact=True).is_visible()
   await pg.locator('button[data-section=lan]').click();await dialog.wait_for();masked=await dialog.inner_text();assert not any(addr in masked for addr in ('192.0.2.2/24','2001:db8::17/64','2001:db8::abcd:ef12/64'))
   await pg.evaluate('()=>{m.block=false;m.waiter()}');await pg.clock.run_for(50)
   vals=await dialog.locator('.nr-address').all_text_contents();assert vals==['•.•.•.•','••::••','••::••','••::••'],vals
   await pg.keyboard.press('Escape');await dialog.wait_for(state='hidden')
   # Leave screenshot/privacy mode before entering a private name.
   await privacy.click();await pg.get_by_role('button',name='Поиск места').click()
   save=pg.get_by_role('button',name='Запомнить место');assert await save.is_disabled()
   started=await pg.evaluate('performance.now()')
   for _ in range(10):
    await pg.get_by_role('button',name='Обновить',exact=True).click();await pg.clock.run_for(60)
   assert await pg.evaluate('performance.now()')-started<9000 and await save.is_disabled()
   await pg.clock.run_for(12500);assert not await save.is_disabled()
   await pg.get_by_role('textbox',name='Название места').fill('Ж'*30);await save.click()
   assert await pg.get_by_text('Ж'*30,exact=True).is_visible();assert await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
   await pg.get_by_role('button',name='Для скриншота').click();assert not await pg.get_by_text('Ж'*30,exact=True).is_visible()
   await privacy.click();await pg.evaluate('m.block=true');await pg.clock.run_for(12000)
   assert await save.is_disabled();assert await pg.get_by_text('Нет свежего замера',exact=True).is_visible()
   await pg.evaluate('()=>{m.block=false;m.waiter()}');await pg.clock.run_for(50)
   await pg.get_by_role('button',name='Удалить '+'Ж'*30).click();assert not await pg.get_by_text('Ж'*30,exact=True).count()
   await pg.get_by_role('button',name='Завершить поиск').click();assert not await pg.locator('.nr-seek').is_visible()
   print('PASS privacy, hidden/pending RPC, screenshot mode, seeker expiry/duration, long names and delete',width)
   assert not err,err;await ctx.close()
  ctx,pg,err=await new(br,390,'old')
  await pg.evaluate("()=>{m.data.links[0].bssid='02:00:00:00:00:CC';m.data.links[0].signal=-84}")
  await pg.get_by_role('button',name='Обновить',exact=True).click()
  await pg.locator('.nr-secondary.nr-links>summary').click();await pg.get_by_role('button',name='Скопировать отчёт').click()
  report=await pg.get_by_role('textbox',name='Отчёт').input_value()
  assert 'Сигнал −84 дБм' in report and 'SNR —' in report and 'шум —' in report,report
  assert not err,err;await ctx.close()
  ctx,pg,err=await new(br,390)
  await pg.evaluate('visibility(true)');await pg.clock.run_for(61000)
  await pg.evaluate("()=>{m.data.links[0].bssid='02:00:00:00:00:CC';visibility(false)}");await pg.clock.run_for(50)
  assert not await pg.get_by_text('Сигнал от основного роутера слабый уже больше минуты.',exact=True).is_visible()
  await pg.clock.run_for(65000);assert await pg.get_by_text('Сигнал от основного роутера слабый уже больше минуты.',exact=True).is_visible()
  await pg.evaluate("m.update={state:'success',current:'0.1.0-alpha24',configured:true,canUpdate:true,version:'0.1.0-alpha24',sha256:'a'.repeat(64),keySha256:'b'.repeat(64),expires:1900000000,notes:'test'}")
  await pg.locator('.nr-updates-fold > summary').click();await pg.locator('.nr-update').get_by_role('button',name='Обновить статус').click()
  assert '0.1.0-alpha24' in await pg.locator('.nr-update').inner_text() and 'Интерфейс · Nightfall Relay 0.1.0-alpha23' in await pg.locator('.nr-foot').inner_text()
  assert await pg.get_by_role('button',name='Перезагрузить интерфейс').is_enabled()
  await pg.locator('.nr-update-technical > summary').click()
  assert await pg.locator('.nr-update').get_by_text('b'*64,exact=True).is_visible()
  assert not err,err;await ctx.close()
  ctx,pg,err=await new(br,390,'unknown',False);await pg.clock.run_for(7000)
  assert 'Wi-Fi' in await pg.locator('.nr-map-flow').inner_text()
  await pg.locator('.nr-graph').get_by_role('button',name='5 мин',exact=True).click()
  assert await pg.locator('.nr-graph .curve').count()>0
  assert 'Живые замеры' in await pg.locator('.nr-graph .nr-chart-foot').inner_text()
  assert not err,err;await ctx.close()
  ctx,pg,err=await new(br,390,'matching');await pg.clock.run_for(7000)
  await pg.get_by_role('button',name='Пинг',exact=True).click();assert await pg.locator('.nr-graph .curve').count()>0
  assert 'мс' in await pg.locator('.nr-graph .nr-chart-summary').inner_text()
  await pg.get_by_role('button',name='SNR',exact=True).click();assert await pg.locator('.nr-graph .curve').count()>0
  await pg.get_by_role('button',name='Сигнал',exact=True).click();assert await pg.locator('.nr-graph .nr-rssi-zone').count()>0;assert await pg.locator('.nr-graph .nr-event-marker').count()>0
  assert await pg.locator('.nr-event.wds-peer time').get_attribute('title')
  assert await pg.get_by_text('История 3 / 121',exact=False).count()>0
  assert not err,err;await ctx.close();await br.close()
 print('PASS peer-specific report, warning continuity, separate UI/installed versions, live fallback, SNR/LAN stats and event markers')
if __name__=='__main__':asyncio.run(main())
