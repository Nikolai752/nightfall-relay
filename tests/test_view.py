#!/usr/bin/env python3
"""Real distribution JS+CSS at Status→Nightfall Relay, stubbed LuCI/RPC transport and sanitized fixtures, Chromium."""
import asyncio,pathlib,json,tempfile,os
from playwright.async_api import async_playwright
from test_snapshot import fixture,run,R
css=(R/'payload/www/luci-static/nightfall-relay/dashboard.css').read_text()
view=(R/'payload/www/luci-static/resources/view/nightfall-relay/overview.js').read_text()
t,p,put=fixture(); s=run(p);t.cleanup()
s['aps'][0]['clients'][0]['name']='<b>Lab tablet</b>'
# Add a second real-shaped downstream association to exercise the two-band layout.
s['aps'][1].update(ssid='Lab 5G',mhz=5180,channel=36,width=80,stationsOk=True,clients=[])
harness='''<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><meta charset=utf-8><title>Relay fixture</title><style>body{margin:0;max-width:100%;padding:12px;background:#ededed}.demo{font:12px sans-serif;text-align:center;color:#50566b}</style><p class=demo>Стенд • тестовые данные / LuCI · Status</p><main id="target"></main>'''
async def main():
 async with async_playwright() as pw:
  br=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for viewport,mode in [((1280,900),'light'),((1280,900),'dark'),((390,844),'light'),((320,700),'dark')]:
   ctx=await br.new_context(viewport={'width':viewport[0],'height':viewport[1]},color_scheme=mode)
   pg=await ctx.new_page(); errors=[];pg.on('pageerror',lambda e: errors.append(str(e)))
   await pg.route('http://relay.test/**',lambda r:r.fulfill(body=css if r.request.url.endswith('dashboard.css') else harness,content_type='text/css' if r.request.url.endswith('dashboard.css') else 'text/html'))
   await pg.goto('http://relay.test/cgi-bin/luci/admin/status/overview')
   await pg.evaluate('(Data)=>{window.data=Data;window.calls=0;window.fail=false}',s)
   await pg.evaluate('''(src)=>{const v=new Function('view','rpc','L',src)({extend:x=>x},{declare:spec=>{if(spec.object!=='nightfall.relay'||spec.method!=='snapshot')throw Error('wrong RPC');return async()=>{window.calls++;if(window.fail)throw Error('RPC denied');return structuredClone(window.data)}}},{resource:n=>'/luci-static/resources/'+n,url:n=>'/cgi-bin/luci/'+n}); document.querySelector('#target').append(v.render());}''',view)
   await pg.get_by_text('Обновлено',exact=False).wait_for();assert await pg.get_by_text('OpenWrt 25.12.7',exact=True).count()==1;assert await pg.get_by_text('192.0.2.2/24',exact=True).count()==2;assert await pg.get_by_text('Отключён в LAN',exact=True).count()==1;assert await pg.get_by_text('Локальные IPv4-аренды',exact=True).count()==0;assert await pg.get_by_role('link',name='Штатный обзор').get_attribute('href')=='/cgi-bin/luci/admin/status/overview?stock=1';assert await pg.locator('.nr').get_attribute('data-theme')==mode
   assert await pg.get_by_text('<b>Lab tablet</b>',exact=True).count()==1
   assert await pg.locator('.nr-row b').count()==0
   assert await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
   await pg.evaluate('''()=>{data.system.uptime+=5;data.system.cpuTotal+=200;data.system.cpuIdle+=80;data.links[0].rxBytes+=500000;data.links[0].txBytes+=50000;}''')
   await pg.get_by_role('button',name='Обновить').click();await pg.get_by_text('60 %',exact=True).wait_for()
   await pg.get_by_role('combobox',name='Показатель графика').select_option('rx');await pg.get_by_text('0,8 Мбит/с',exact=False).wait_for()
   await pg.locator('.nr-graph .nr-plot').focus();await pg.keyboard.press('ArrowLeft');await pg.keyboard.press('End');
   await pg.get_by_role('combobox',name='Показатель графика',exact=True).select_option('phy')
   assert await pg.locator('.nr-graph .nr-legend-entry').count()==2
   await pg.get_by_role('button',name='Подробнее: <b>Lab tablet</b>',exact=True).click()
   await pg.get_by_role('dialog').wait_for()
   assert await pg.get_by_role('dialog').get_by_text('192.0.2.7',exact=True).count()==1
   assert await pg.get_by_role('button',name='Закрыть окно').is_visible()
   assert await pg.evaluate("document.activeElement.getAttribute('aria-label')=='Закрыть окно'")
   for _ in range(5): await pg.keyboard.press('Tab');assert await pg.evaluate("document.activeElement.closest('dialog')!==null")
   await pg.get_by_role('combobox',name='Показатель графика клиента').select_option('phy')
   assert await pg.get_by_role('dialog').locator('.nr-legend-entry').count()==2
   if os.environ.get('RELAY_SHOTS') and viewport[0] in (1280,390):
    await pg.screenshot(path=str(pathlib.Path(os.environ['RELAY_SHOTS'])/('modal-'+str(viewport[0])+'-'+mode+'.png')))
   await pg.keyboard.press('Escape');await pg.get_by_role('dialog').wait_for(state='hidden')
   await pg.get_by_role('button',name='Подробнее',exact=True).click();await pg.get_by_role('dialog').wait_for()
   assert await pg.get_by_role('dialog').get_by_text('BSSID',exact=True).count()==1
   await pg.get_by_role('button',name='Закрыть окно').click();await pg.get_by_role('dialog').wait_for(state='hidden')
   # Reproduce 0 vs 30 clients. Summary cards must stay the same height, table stays paged.
   await pg.evaluate("""()=>{window.firstClient=data.aps[0].clients[0];data.aps[0].clients=[];data.aps[1].clients=Array.from({length:30},(_,i)=>({mac:'02:00:00:00:01:'+i.toString(16).padStart(2,'0'),name:'Планшет '+String(i+1).padStart(2,'0'),ip:null,signal:-63,rxPhy:432.3,txPhy:288.2,seconds:1080}));}""")
   await pg.get_by_role('button',name='Обновить').click();await pg.get_by_text('Устройств: 30',exact=True).wait_for()
   assert await pg.locator('.nr-radio-summary').count()==2
   heights=await pg.locator('.nr-radio-summary').evaluate_all('(xs)=>xs.map(x=>Math.round(x.getBoundingClientRect().height))')
   if viewport[0]>350:assert abs(heights[0]-heights[1])<=1,heights
   assert max(heights)<240,heights
   assert await pg.locator('.nr-shared-row').count()==8
   assert await pg.get_by_text('1–8 из 30 · стр. 1 / 4',exact=True).is_visible()
   calls_before=await pg.evaluate('window.calls')
   await pg.get_by_role('button',name='Фильтр: 2,4 ГГц',exact=True).click()
   assert await pg.locator('.nr-shared-row').count()==0;assert await pg.get_by_text('Нет подключённых клиентов',exact=True).is_visible()
   await pg.get_by_role('button',name='Фильтр: 5 ГГц',exact=True).click()
   assert await pg.locator('.nr-shared-row').count()==8
   await pg.get_by_role('button',name='Следующая страница клиентов',exact=True).click()
   assert await pg.get_by_text('9–16 из 30 · стр. 2 / 4',exact=True).is_visible()
   assert await pg.evaluate('window.calls')==calls_before
   await pg.get_by_role('button',name='Подробнее: Планшет 09',exact=True).focus();await pg.keyboard.press('Enter')
   assert await pg.get_by_role('dialog').get_by_text('Планшет 09',exact=True).is_visible()
   await pg.keyboard.press('Escape');await pg.get_by_role('dialog').wait_for(state='hidden')
   assert await pg.evaluate("document.activeElement.getAttribute('aria-label')=='Подробнее: Планшет 09'")
   await pg.get_by_role('button',name='Следующая страница клиентов',exact=True).focus()
   calls_before=await pg.evaluate('window.calls');await pg.wait_for_function('window.calls>'+str(calls_before),timeout=7000)
   assert await pg.get_by_role('button',name='Фильтр: 5 ГГц',exact=True).get_attribute('aria-pressed')=='true'
   assert await pg.get_by_text('9–16 из 30 · стр. 2 / 4',exact=True).is_visible()
   assert await pg.evaluate("document.activeElement.getAttribute('aria-label')=='Следующая страница клиентов'")
   # Mixed bands, including an additional band; unknown/partial data never masquerade as confirmed.
   await pg.evaluate("""()=>{data.aps[0].clients=[firstClient];data.aps[1].clients=data.aps[1].clients.slice(0,3);data.aps.push({...data.aps[1],ifname:'test-6g',mhz:5975,channel:5,clients:[{...data.aps[1].clients[0],mac:'02:00:00:00:06:01',name:'6 GHz fixture'}]});}""")
   await pg.get_by_role('button',name='Обновить').click();await pg.get_by_role('button',name='Фильтр: 6 ГГц',exact=True).wait_for()
   await pg.get_by_role('button',name='Фильтр: 6 ГГц',exact=True).click();assert await pg.locator('.nr-shared-row').count()==1
   await pg.get_by_role('button',name='Фильтр: Все',exact=True).click();assert await pg.locator('.nr-shared-row').count()==5
   await pg.evaluate("""()=>{data.aps.pop();data.aps[0].clients=[];data.aps[1].clients=data.aps[1].clients.slice(0,3)}""")
   await pg.get_by_role('button',name='Обновить').click();await pg.get_by_text('Устройств: 3',exact=True).wait_for()
   assert await pg.locator('.nr-shared-row').count()==3
   assert await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
   if os.environ.get('RELAY_SHOTS') and viewport[0] in (1280,390):
    await pg.locator('.nr-wifi-section').screenshot(path=str(pathlib.Path(os.environ['RELAY_SHOTS'])/('wifi-'+str(viewport[0])+'-'+mode+'.png')))
   await pg.evaluate("""()=>{for(const a of data.aps)a.clients=[]}""")
   await pg.get_by_role('button',name='Обновить').click();await pg.get_by_text('Устройств: 0',exact=True).wait_for()
   assert await pg.locator('.nr-shared-row').count()==0
   assert await pg.get_by_text('Нет подключённых клиентов',exact=True).is_visible()
   await pg.evaluate("""()=>{data.aps[0].stationsOk=false}""")
   await pg.get_by_role('button',name='Обновить').click();await pg.get_by_text('Нет подтверждённых клиентов',exact=True).wait_for()
   await pg.get_by_role('combobox',name='Оформление страницы').select_option('light' if mode=='dark' else 'dark')
   await pg.evaluate('''()=>{data.links=[];data.aps=[];data.wirelessOk=false}''')
   await pg.get_by_role('button',name='Обновить').click();await pg.get_by_text('Нет данных от iw.',exact=False).wait_for()
   await pg.evaluate('window.fail=true');await pg.get_by_role('button',name='Обновить').click();await pg.get_by_text('Снимок недоступен.',exact=False).wait_for()
   await pg.clock.install();calls=await pg.evaluate('window.calls')
   await pg.evaluate('''()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));}''');await pg.clock.run_for(20000)
   assert await pg.evaluate('window.calls')==calls
   await pg.evaluate('''()=>{Object.defineProperty(document,'hidden',{value:false,configurable:true});window.fail=false;document.dispatchEvent(new Event('visibilitychange'));}'''); await pg.wait_for_function('window.calls>'+str(calls))
   calls=await pg.evaluate('window.calls');await pg.locator('.nr').evaluate('n=>n.remove()');await pg.clock.run_for(15000);assert await pg.evaluate('window.calls')==calls
   assert not errors,errors;print('PASS: Chromium',viewport,mode,'RPC / missing / denied / keyboard / pause / unload')
   await ctx.close()
  await br.close()
asyncio.run(main())
