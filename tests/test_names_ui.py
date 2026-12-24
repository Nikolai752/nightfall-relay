#!/usr/bin/env python3
"""Two independent browser stores, one simulated authorized local names RPC.
Real shipped JS/CSS, no real network, accounts or router."""
import asyncio,copy,os
from playwright.async_api import async_playwright
from test_snapshot import fixture,run,R
css=(R/'payload/www/luci-static/nightfall-relay/dashboard.css').read_text();view=(R/'payload/www/luci-static/resources/view/nightfall-relay/overview.js').read_text()
t,p,_=fixture();sample=run(p);t.cleanup();first=sample['aps'][0]['clients'][0];A=first['mac'];B='02:00:00:00:00:42';C='02:00:00:00:00:43';D='02:00:00:00:00:44'
sample['aps'][0]['clients'] += [{**first,'mac':B,'name':'local-b'},{**first,'mac':C,'name':None},{**first,'mac':D,'name':None}]
backend={};calls=[];unavailable=set();h='<meta name="viewport" content="width=device-width, initial-scale=1"><meta charset=utf-8><main id="target"></main>'
async def main():
 async with async_playwright() as pw:
  br=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  async def browser(width,tag,allowed,legacy=None):
   ctx=await br.new_context(viewport={'width':width,'height':800},color_scheme='dark' if width==320 else 'light');pg=await ctx.new_page();err=[];pg.on('pageerror',lambda e:err.append(str(e)))
   def names_rpc(method,args,now):
    calls.append((tag,method))
    if method=='list' and tag in unavailable:return {'ok':False}
    if method=='set':
     if not allowed:return {'ok':False}
     if args[1]:backend[args[0]]=args[1]
     else:backend.pop(args[0],None)
    return {'ok':True,'manual':dict(backend),'upstream':{A:{'manual':{'name':'Основной A','expires':now+60}},B:{'dhcp':{'name':'remote-b','expires':now+60}},C:{'dhcp':{'name':'remote-c','expires':now+60}},D:{'manual':{'name':'expired-d','expires':now-1}}},'now':now}
   await pg.expose_function('namesRPC',names_rpc)
   await pg.route('http://relay.test/**',lambda r:r.fulfill(body=css if r.request.url.partition('?')[0].endswith('dashboard.css') else h,content_type='text/css' if r.request.url.partition('?')[0].endswith('dashboard.css') else 'text/html'))
   await pg.goto('http://relay.test/cgi-bin/luci/admin/status/overview');await pg.clock.install()
   await pg.evaluate('''([src,data,allowed,legacy])=>{if(legacy)localStorage.setItem('nightfall-relay:names',JSON.stringify(legacy));window.m={data,leave:false,counts:{snap:0,history:0,client:0}};const rpc={declare:s=>async(...args)=>{if(s.object==='session')return args[1]==='nightfall.relay.names'&&args[2]==='set'&&allowed;if(s.object==='nightfall.relay.names')return namesRPC(s.method,args,Math.floor(Date.now()/1000));if(s.object==='nightfall.relay.update')return {state:'unconfigured',current:'0.1.0-alpha21',configured:false,canUpdate:false,error:'key_missing'};if(s.method==='snapshot'){m.counts.snap++;return structuredClone(m.data)}const now=Math.floor(Date.now()/1000);if(s.method==='history')m.counts.history++;else if(s.method==='clientHistory')m.counts.client++;else throw Error('unexpected RPC');return {version:1,state:'ok',now,samples:[],radios:[],events:m.leave?[{epoch:now-5,previousEpoch:now-35,type:'leave',mac:data.firstMac}]:[],complete:true}}};data.firstMac=data.aps[0].clients[0].mac;const dash=new Function('view','rpc','L',src)({extend:x=>x},rpc,{resource:n=>'/luci-static/resources/'+n,url:n=>'/cgi-bin/luci/'+n});document.getElementById('target').append(dash.render());}''',[view,copy.deepcopy(sample),allowed,legacy])
   await pg.get_by_text('Обновлено',exact=False).wait_for();await pg.clock.run_for(1250);await pg.locator('.nr-wifi-section>summary').click();return ctx,pg,err
  c1,p1,e1=await browser(390,'one',True,{A:'Старое имя'})
  c2,p2,e2=await browser(1280,'two',True)
  assert not backend and not any(m=='set' for _,m in calls)
  async def labels(pg):return await pg.locator('.nr-wifi-section .nr-client strong').all_text_contents()
  await p1.locator('.nr-wifi-section').get_by_role('button',name='Подробнее: Старое имя').wait_for();await p2.locator('.nr-wifi-section').get_by_role('button',name='Подробнее: Основной A').wait_for()
  await p2.locator('.nr-wifi-section').get_by_role('button',name='Подробнее: remote-c').click();assert 'Кэш:' in await p2.locator('.nr-name-provenance').inner_text();await p2.keyboard.press('Escape')
  vals=await labels(p2);assert 'local-b' in vals and 'remote-c' in vals and not any('expired-d' in x for x in vals) and any(x.startswith('Устройство') for x in vals),vals
  n=sum(m=='list' for tag,m in calls if tag=='one');await p1.locator('button[data-map-band="2.4"]').click();d=p1.get_by_role('dialog');await d.wait_for();assert await d.get_by_role('button',name='Подробнее: Старое имя').is_visible();assert sum(m=='list' for tag,m in calls if tag=='one')==n
  await d.get_by_role('button',name='Подробнее: Старое имя').click();assert 'этот браузер' in await d.locator('.nr-dialog-sub').inner_text();edit=d.get_by_role('textbox',name='Своё имя устройства');label='Своё <b> 198.51.100.1';await edit.fill(label);before=len(calls);await d.get_by_role('button',name='Сохранить имя').click();await d.get_by_role('heading',name=label).wait_for()
  assert backend[A]==label and calls[before:]==[('one','set')];assert await p1.evaluate("!Object.hasOwn(JSON.parse(localStorage.getItem('nightfall-relay:names')),m.data.firstMac)")
  await d.get_by_role('button',name='Назад к списку').click();assert await d.get_by_role('button',name='Подробнее: '+label).is_visible();await p1.keyboard.press('Escape')
  await p2.clock.run_for(31000);await p2.locator('.nr-wifi-section').get_by_role('button',name='Подробнее: '+label).wait_for();assert (await labels(p2)).count(label)==1
  # New station gets the old station's IPv4 while the old MAC alias/cache remains.
  # The new MAC must stay unnamed, even before the next 30-sec name RPC refresh.
  fresh_mac='02:00:00:00:00:99'
  await p2.evaluate("""([old,next])=>{const c=m.data.aps[0].clients.find(x=>x.mac===old);m.data.aps[0].clients=m.data.aps[0].clients.filter(x=>x.mac!==old);m.data.aps[0].clients.push({...c,mac:next,name:null})}""",[A,fresh_mac])
  await p2.clock.run_for(10000);await p2.locator('.nr-wifi-section').get_by_role('button',name='Подробнее: Устройство '+fresh_mac).wait_for()
  assert label not in await labels(p2) and 'Основной A' not in await labels(p2)
  await p2.evaluate("""([fresh,old])=>{const c=m.data.aps[0].clients.find(x=>x.mac===fresh);m.data.aps[0].clients=m.data.aps[0].clients.filter(x=>x.mac!==fresh);m.data.aps[0].clients.push({...c,mac:old,name:'lab-tablet'})}""",[fresh_mac,A])
  await p2.clock.run_for(10000);await p2.locator('.nr-wifi-section').get_by_role('button',name='Подробнее: '+label).wait_for()
  # Journal resolves retained manual name after client has departed, no raw IP/HTML under privacy.
  await p1.evaluate("m.leave=true;m.data.aps[0].clients=m.data.aps[0].clients.filter(c=>c.mac!==m.data.firstMac)");await p1.clock.run_for(31000)
  assert label in await p1.locator('.nr-map-journal .nr-event.leave').inner_text()
  await p1.get_by_role('button',name='Скрыть MAC и адреса').click();assert '198.51.100.1' not in await p1.locator('.nr').inner_text()
  await p1.get_by_role('button',name='Для скриншота').click();assert label not in await p1.locator('.nr').inner_text();assert 'Клиент' in await p1.locator('.nr-map-journal .nr-event.leave').inner_text()
  # Delete local manual on browser two; upstream becomes effective, no silent browser alias recreation.
  await p2.locator('.nr-wifi-section').get_by_role('button',name='Подробнее: '+label).click();d2=p2.get_by_role('dialog');await d2.get_by_role('textbox',name='Своё имя устройства').fill('');await d2.get_by_role('button',name='Сохранить имя').click();await d2.get_by_role('heading',name='Основной A').wait_for();assert A not in backend;await p2.keyboard.press('Escape')
  c3,p3,e3=await browser(320,'viewer',False);await p3.locator('.nr-wifi-section').get_by_role('button',name='Подробнее: Основной A').click();assert await p3.get_by_role('dialog').get_by_role('button',name='Сохранить имя').is_disabled()
  # Cached main names expire even if the bounded local batch read temporarily fails.
  unavailable.add('two');await p2.clock.run_for(65000);await p2.locator('.nr-wifi-section').get_by_role('button',name='Подробнее: lab-tablet').wait_for()
  assert 'Основной A' not in await labels(p2)
  for pg,err in [(p1,e1),(p2,e2),(p3,e3)]:assert not err,err;assert await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
  assert [x for x in calls if x[1]=='set']==[('one','set'),('two','set')],calls
  await c1.close();await c2.close();await c3.close();await br.close()
 print('PASS names: two browser stores, local/legacy/upstream/DHCP/fallback priority, no automatic migration or extra RPC on map list, explicit rename/delete, history departure, private modes, read-only role')
if __name__=='__main__':asyncio.run(main())
