#!/usr/bin/env python3
"""Actual dashboard tests for the merged alpha13 facilities (mocked transport)."""
import asyncio,os,re
from playwright.async_api import async_playwright
from test_snapshot import fixture,run,R
a=R/'payload/www/luci-static';css=(a/'nightfall-relay/dashboard.css').read_text();view=(a/'resources/view/nightfall-relay/overview.js').read_text()
t,p,_=fixture();s=run(p);t.cleanup();s['links'][0]['signal']=-80
s['ledNight']='23 7';s['leds']='night';s['system']['model']='Fixture 2001:db8::f 192.0.2.99 02:00:00:00:00:99';s['network']['ipv6']=['::1','2001:db8::17']
mac=s['aps'][0]['clients'][0]['mac'];h='<meta name="viewport" content="width=device-width, initial-scale=1"><meta charset=utf-8><main id="target"></main>'
async def main():
 async with async_playwright() as pw:
  br=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for width in [1280,320]:
   ctx=await br.new_context(viewport={'width':width,'height':740},color_scheme='dark' if width==320 else 'light');pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e: errs.append(str(e)))
   await pg.route('http://relay.test/**',lambda r:r.fulfill(body=css if r.request.url.partition('?')[0].endswith('dashboard.css') else h,content_type='text/css' if r.request.url.partition('?')[0].endswith('dashboard.css') else 'text/html'))
   await pg.goto('http://relay.test/cgi-bin/luci/admin/status/overview');await pg.clock.install()
   await pg.evaluate('''([src,data])=>{
    window.m={data,hidden:false,calls:0,writes:[],allowed:false};Object.defineProperty(document,'hidden',{get:()=>m.hidden});window.visibility=h=>{m.hidden=h;document.dispatchEvent(new Event('visibilitychange'))};
    const rpc={declare:s=>async(...args)=>{if(s.object==='session')return args[2]==='ledNight'&&m.allowed;if(s.object==='nightfall.relay.update')return {state:'unconfigured',current:'0.1.0-alpha18',configured:false,canUpdate:false,error:'key_missing'};
     if(s.method==='ledNight'){m.writes.push(args);m.data.ledNight=args[0]==='off'?null:args.join(' ');return {ok:true}}
     if(s.method==='snapshot'){m.calls++;let d=structuredClone(m.data);d.system.uptime+=m.calls;d.system.cpuTotal+=200*m.calls;d.system.cpuIdle+=80*m.calls;d.links[0].rxBytes+=500000*m.calls;return d}
     return {version:1,state:'ok',now:Math.floor(Date.now()/1000),samples:[],radios:[],events:[]}}};
    const v=new Function('view','rpc','L',src)({extend:x=>x},rpc,{resource:n=>'/luci-static/resources/'+n,url:n=>'/cgi-bin/luci/'+n});document.getElementById('target').append(v.render());
   }''',[view,s])
   await pg.get_by_text('Обновлено',exact=False).wait_for();await pg.clock.run_for(1250);assert await pg.get_by_text('60 %',exact=True).count()>0
   assert await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
   await pg.locator('.nr-leds > summary').click();save=pg.locator('.nr-leds').get_by_role('button',name='Сохранить',exact=True);assert await save.is_disabled()
   await pg.evaluate('()=>{m.allowed=true;visibility(true);visibility(false)}');await pg.clock.run_for(70);assert not await save.is_disabled()
   await pg.get_by_role('combobox',name='Гасить светодиоды с').select_option('22');await save.click();assert await pg.evaluate("JSON.stringify(m.writes)==='[[\"22\",\"7\"]]'")
   await pg.get_by_role('button',name='Выключить ночной режим').click();assert await pg.evaluate("JSON.stringify(m.writes)==='[[\"22\",\"7\"],[\"off\",\"\"]]'")
   await pg.locator('.nr-secondary.nr-links>summary').click();await pg.get_by_role('button',name='Скопировать отчёт').click();text=await pg.get_by_role('textbox',name='Отчёт').input_value();assert not any(x in text for x in ('2001:db8::f','192.0.2.99','02:00:00:00:00:99',mac))
   await pg.locator('.nr-view-menu>summary').click();await pg.get_by_role('button',name='Скрыть MAC и адреса').click();await pg.locator('.nr-network > summary').click()
   assert '::1' not in await pg.locator('.nr-network').inner_text() and '2001:db8::17' not in await pg.locator('.nr-network').inner_text()
   await pg.locator('.nr-wifi-section>summary').click();row=pg.locator('button[data-detail^="client"]').first;await row.click();dlg=pg.get_by_role('dialog');f=dlg.get_by_role('textbox',name='Своё имя устройства');await f.fill('LabDevice');await dlg.get_by_role('button',name='Сохранить имя').click();await dlg.get_by_text('LabDevice',exact=True).wait_for();await pg.keyboard.press('Escape')
   await pg.get_by_role('combobox',name='Показатель графика').select_option('rx')
   await pg.get_by_role('button',name='Поиск места').click();await pg.clock.run_for(11200)
   store=pg.get_by_role('button',name='Запомнить место');assert not await store.is_disabled();await pg.get_by_role('textbox',name='Название места').fill('Corridor');await store.click()
   await pg.clock.run_for(62000);path=await pg.locator('.nr-graph .curve').first.get_attribute('d');assert float(re.match(r'M([0-9.]+)',path)[1])<239,path
   await pg.evaluate('visibility(true)');n=await pg.evaluate('m.calls');await pg.clock.run_for(120000);assert n==await pg.evaluate('m.calls')
   await pg.evaluate('visibility(false)');await pg.clock.run_for(100);assert await store.is_disabled()
   assert not errs,errs;await ctx.close()
  await br.close()
 print('PASS: merged desktop/mobile, session ACL, strict LED UI, sanitized report, IPv6 display, custom name, seeker/5min retention and stale samples, no hidden polling')
if __name__=='__main__':asyncio.run(main())
