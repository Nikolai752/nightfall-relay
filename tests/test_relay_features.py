#!/usr/bin/env python3
"""Actual dashboard tests for the merged alpha13 facilities (mocked transport)."""
import asyncio,os,re
from playwright.async_api import async_playwright,expect
from test_snapshot import fixture,run,R
a=R/'payload/www/luci-static';css=(a/'nightfall-relay/dashboard.css').read_text();view=(a/'resources/view/nightfall-relay/overview.js').read_text()
t,p,_=fixture();s=run(p);t.cleanup();s['links'][0]['signal']=-80
s['ledNight']='23 7';s['leds']='night';s['system']['model']='Fixture 2001:db8::f 192.0.2.99 02:00:00:00:00:99';s['network']['ipv6']=['::1','2001:db8::17']
mac=s['aps'][0]['clients'][0]['mac'];h='<meta name="viewport" content="width=device-width, initial-scale=1"><meta charset=utf-8><main id="target"></main>'
async def main():
 async with async_playwright() as pw:
  br=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for width in [1280,390,320]:
   ctx=await br.new_context(viewport={'width':width,'height':740},color_scheme='dark' if width==320 else 'light');pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e: errs.append(str(e)))
   await pg.route('http://relay.test/**',lambda r:r.fulfill(body=css if r.request.url.partition('?')[0].endswith('dashboard.css') else h,content_type='text/css' if r.request.url.partition('?')[0].endswith('dashboard.css') else 'text/html'))
   await pg.goto('http://relay.test/cgi-bin/luci/admin/status/overview');await pg.clock.install()
   await pg.evaluate('''([src,data])=>{
    window.m={data,hidden:false,calls:0,histCalls:0,clientCalls:0,accessCalls:0,updateCalls:0,writes:[],latency:1,allowed:false,names:{},namesCalls:0,nameWrites:0};Object.defineProperty(document,'hidden',{get:()=>m.hidden});window.visibility=h=>{m.hidden=h;document.dispatchEvent(new Event('visibilitychange'))};
    const rpc={declare:s=>async(...args)=>{if(s.object==='session'){m.accessCalls++;return (args[2]==='ledNight'||args[1]==='nightfall.relay.names'&&args[2]==='set')&&m.allowed}if(s.object==='nightfall.relay.names'){if(s.method==='list')m.namesCalls++;else if(s.method==='set'){m.nameWrites++;if(!m.allowed)return {ok:false};if(args[1])m.names[args[0]]=args[1];else delete m.names[args[0]]}return {ok:true,manual:{...m.names},upstream:{},now:Math.floor(Date.now()/1000)}}if(s.object==='nightfall.relay.update'){m.updateCalls++;return {state:'unconfigured',current:'0.1.0-alpha21',configured:false,canUpdate:false,error:'key_missing'}}
     if(s.method==='ledNight'){m.writes.push(args);m.data.ledNight=args[0]==='off'?null:args.join(' ');return {ok:true}}
     if(s.method==='snapshot'){m.calls++;let d=structuredClone(m.data);d.system.uptime+=m.calls;d.system.cpuTotal+=200*m.calls;d.system.cpuIdle+=80*m.calls;d.links[0].rxBytes+=500000*m.calls;return d}
     if(s.method==='history'||s.method==='clientHistory'){if(s.method==='history')m.histCalls++;else m.clientCalls++;const l=m.data.links[0],now=Math.floor(Date.now()/1000);return {version:1,state:'ok',now,samples:[{epoch:now,uptime:12345,gap:false,id:l.ifname+'|'+l.bssid+'|'+l.mhz,ifname:l.ifname,bssid:l.bssid,freq:l.mhz,signal:-80,state:'up',gateway:'192.0.2.1',ping:'ok',latency:m.latency,rx:m.rate,tx:m.rate}],radios:[],events:[]}}throw Error('wrong RPC') }};
    const v=new Function('view','rpc','L',src)({extend:x=>x},rpc,{resource:n=>'/luci-static/resources/'+n,url:n=>'/cgi-bin/luci/'+n});document.getElementById('target').append(v.render());
   }''',[view,s])
   await pg.get_by_text('Обновлено',exact=False).wait_for();await pg.clock.run_for(1250)
   assert await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
   # Every trigger is a button with a real modal, accessible name, focus trap and no RPC on opening.
   async def open_section(section,title):
    trigger=pg.locator(f'button.nfr-section-trigger[data-section={section}]');assert await trigger.get_attribute('aria-haspopup')=='dialog'
    counters=await pg.evaluate("""async section=>{const counts=()=>[m.calls,m.histCalls,m.clientCalls,m.accessCalls,m.updateCalls,m.namesCalls,m.nameWrites,m.writes.length];const before=counts();const trigger=document.querySelector('button[data-section='+section+']');trigger.focus();trigger.click();await Promise.resolve();await Promise.resolve();return [before,counts()]}""",section)
    assert counters[0]==counters[1],(section,counters)
    dialog=pg.get_by_role('dialog');await dialog.wait_for();assert await dialog.get_by_role('heading',name=title,exact=True).is_visible()
    assert await pg.locator('dialog[open]').count()==1
    assert await dialog.evaluate('d=>d.scrollWidth<=d.clientWidth')
    assert await pg.evaluate("document.activeElement.closest('dialog')!==null")
    for key in ('Tab','Shift+Tab'):
     await pg.keyboard.press(key);assert await pg.evaluate("document.activeElement.closest('dialog')!==null")
    return trigger,dialog
   async def close_section(trigger,dialog,escape=True):
    if escape:await pg.keyboard.press('Escape')
    else:await dialog.get_by_role('button',name='Закрыть окно').click()
    await dialog.wait_for(state='hidden');await expect(trigger).to_be_focused()
   trigger,dialog=await open_section('resources','Ресурсы')
   assert await dialog.get_by_text('60 %',exact=True).is_visible()
   assert await dialog.get_by_text('45,1 °C',exact=True).is_visible()
   before=await pg.evaluate('[m.calls,m.histCalls,m.clientCalls]');await pg.evaluate('m.data.system.tempC=51.2;m.latency=3.1')
   await pg.clock.run_for(6000);assert await dialog.get_by_text('51,2 °C',exact=True).is_visible();after=await pg.evaluate('[m.calls,m.histCalls,m.clientCalls]')
   assert after[0]-before[0] in (1,2) and after[1:]==before[1:],(before,after)
   before=after;await pg.clock.run_for(30000);after=await pg.evaluate('[m.calls,m.histCalls,m.clientCalls]')
   assert after[0]-before[0] in (6,7) and after[1]==before[1]+1 and after[2]==before[2],(before,after)
   assert '3,1' in await pg.locator('.nr-quick-grid .ping dd').inner_text()
   await close_section(trigger,dialog)
   trigger,dialog=await open_section('lan','Локальная сеть');assert await dialog.get_by_text('192.0.2.2/24',exact=True).is_visible()
   await pg.evaluate("m.data.network.ipv4=['192.0.2.33/24']");await pg.clock.run_for(6000);assert await dialog.get_by_text('192.0.2.33/24',exact=True).is_visible()
   assert not await dialog.get_by_text('192.0.2.2/24',exact=True).count();await close_section(trigger,dialog,False)
   trigger,dialog=await open_section('leds','Светодиоды');save=dialog.get_by_role('button',name='Сохранить',exact=True);assert await save.is_disabled()
   await pg.evaluate('()=>{m.allowed=true;visibility(true);visibility(false)}');await pg.clock.run_for(70);assert not await save.is_disabled()
   start=dialog.get_by_role('combobox',name='Гасить светодиоды с');end=dialog.get_by_role('combobox',name='Гасить светодиоды до')
   await start.select_option('22');await end.select_option('22');await save.click();assert await dialog.get_by_text('Начало и конец должны различаться.',exact=True).is_visible();assert not await pg.evaluate('m.writes.length')
   await end.select_option('6');await end.focus();await pg.clock.run_for(6000)
   assert await start.input_value()=='22' and await end.input_value()=='6' and await end.evaluate('x=>document.activeElement===x')
   await save.click();assert await pg.evaluate("JSON.stringify(m.writes)==='[[\"22\",\"6\"]]'")
   await dialog.get_by_text('Настройка сохранена.',exact=True).wait_for();assert await dialog.get_by_text('22:00–06:00 · ежедневно · 8 ч',exact=True).is_visible()
   await dialog.get_by_role('button',name='Выключить ночной режим').click();assert await pg.evaluate("JSON.stringify(m.writes)==='[[\"22\",\"6\"],[\"off\",\"\"]]'")
   await dialog.get_by_text('Ночной режим: не настроен / нет данных',exact=True).wait_for();await close_section(trigger,dialog)
   trigger,dialog=await open_section('leds','Светодиоды');assert await dialog.get_by_text('Ночной режим: не настроен / нет данных',exact=True).is_visible();assert await dialog.locator('.nr-night').count()==1;assert await pg.evaluate('m.writes.length')==2;await close_section(trigger,dialog)
   await pg.evaluate("m.data.ledDetail='111011001110';m.data.ledNight='21 7';m.data.system.routerTime='09:36'")
   await pg.clock.run_for(6100)
   trigger,dialog=await open_section('leds','Светодиоды')
   assert await dialog.locator('.nr-lamp').count()==5
   assert '11 ч 24 мин' in await dialog.locator('.nr-led-next').inner_text()
   boxes=dialog.get_by_role('checkbox');assert await boxes.count()==4
   for i in range(4):await boxes.nth(i).click()
   await pg.clock.run_for(6000)
   await dialog.get_by_role('button',name='Сохранить',exact=True).click()
   assert await pg.evaluate('m.writes.at(-1)')==['21','7','0001']
   await dialog.get_by_role('button',name='Проверить светодиоды').click()
   assert await pg.evaluate('m.writes.at(-1)')==['test','']
   await pg.evaluate("m.data.ledDetail='111011001100'")
   await pg.clock.run_for(6000);assert await boxes.nth(3).is_disabled()
   await close_section(trigger,dialog)
   await pg.locator('.nr-secondary.nr-links>summary').click();await pg.get_by_role('button',name='Скопировать отчёт').click();text=await pg.get_by_role('textbox',name='Отчёт').input_value();assert not any(x in text for x in ('2001:db8::f','192.0.2.99','02:00:00:00:00:99',mac))
   await pg.get_by_role('button',name='Скрыть MAC и адреса').click();trigger,dialog=await open_section('lan','Локальная сеть')
   assert '::1' not in await dialog.inner_text() and '2001:db8::17' not in await dialog.inner_text();await close_section(trigger,dialog)
   await pg.get_by_role('button',name='Скрыть MAC и адреса').click();await pg.locator('.nr-wifi-section>summary').click();row=pg.locator('button[data-detail^="client"]').first;await row.click();dlg=pg.get_by_role('dialog');f=dlg.get_by_role('textbox',name='Своё имя устройства');await f.fill('LabDevice');await dlg.get_by_role('button',name='Сохранить имя').click();await dlg.get_by_text('LabDevice',exact=True).wait_for();await pg.keyboard.press('Escape')
   await pg.get_by_role('button',name='Трафик',exact=True).click()
   await pg.get_by_role('button',name='Поиск места').click();await pg.clock.run_for(11200)
   store=pg.get_by_role('button',name='Запомнить место');assert not await store.is_disabled();await pg.get_by_role('textbox',name='Название места').fill('Corridor');await store.click()
   await pg.clock.run_for(62000);path=await pg.locator('.nr-graph .curve').first.get_attribute('d');assert float(re.match(r'M([0-9.]+)',path)[1])<299,path
   await pg.evaluate('visibility(true)');n=await pg.evaluate('m.calls');await pg.clock.run_for(120000);assert n==await pg.evaluate('m.calls')
   await pg.evaluate('visibility(false)');await pg.clock.run_for(100);assert await store.is_disabled()
   n=await pg.evaluate('m.calls')
   await pg.evaluate("""()=>{for(const type of ['pagehide','pageshow'])window.dispatchEvent(new PageTransitionEvent(type,{persisted:true}))}""")
   await pg.clock.run_for(6100);assert await pg.evaluate('m.calls')>=n+2
   await pg.evaluate('m.rate=3.25')
   # Close placement mode before polling history; it defers secondary RPCs.
   await pg.locator('.nr-seek-toggle[aria-pressed=true]').click()
   await pg.clock.run_for(35000)
   await pg.get_by_role('button',name='Трафик',exact=True).click()
   for period in ('15 мин','1 час','5 мин'):
    await pg.get_by_role('button',name=period,exact=True).click()
    assert 'Фоновые замеры' in await pg.locator('.nr-graph .nr-chart-foot').inner_text()
   assert not errs,errs;await ctx.close()
  await br.close()
 print('PASS: desktop/mobile section modals, snapshot/history updates and no opening RPC, keyboard focus/trap, session ACL, LED edits survive polls and both controls, sanitized report, IPv6 display, custom name, seeker/5min retention and stale samples, no hidden polling')
if __name__=='__main__':asyncio.run(main())
