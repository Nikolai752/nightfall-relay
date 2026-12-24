#!/usr/bin/env python3
"""Exercise the actual update panel, including both confirmations and foreground opt-in.
Only the LuCI transport and station samples are fixtures; no connection to a router."""
import asyncio,os
from playwright.async_api import async_playwright
from test_snapshot import fixture,run,R
css=(R/'payload/www/luci-static/nightfall-relay/dashboard.css').read_text()
view=(R/'payload/www/luci-static/resources/view/nightfall-relay/overview.js').read_text()
t,p,_=fixture();sample=run(p);t.cleanup();sample['system'].update(routerTime='22:41',historyBytes=44*1024,historyLimitBytes=768*1024);sample['ledNight']='23 7'
base={'current':'0.1.0-alpha21','state':'idle','configured':True,'canUpdate':True}
offer={**base,'state':'available','version':'0.1.0-alpha23','sha256':'a'*64,'notes':'<em>Тестовая версия</em>','checked':1700000000,'expires':2147483647}
h='<meta name="viewport" content="width=device-width, initial-scale=1"><meta charset=utf-8><main id="target"></main>'
async def main():
 async with async_playwright() as pw:
  br=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for width,theme in [(w,t) for w in [1280,390,320] for t in ['dark','light']]:
   ctx=await br.new_context(viewport={'width':width,'height':800},color_scheme=theme); pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e: errs.append(str(e)))
   await pg.route('http://relay.test/**',lambda r:r.fulfill(body=css if r.request.url.partition('?')[0].endswith('dashboard.css') else h,content_type='text/css' if r.request.url.partition('?')[0].endswith('dashboard.css') else 'text/html'))
   await pg.goto('http://relay.test/cgi-bin/luci/admin/status/overview')
   await pg.evaluate('''([src,data,base,offer])=>{
    window.m={state:{...base},access:true,checks:[],ins:[],statusCalls:0,hidden:false};
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>m.hidden});
    window.visibility=hidden=>{m.hidden=hidden;document.dispatchEvent(new Event('visibilitychange'))};
    const rpc={declare:s=>async(...args)=>{
     if(s.object==='session')return m.access;
     if(s.object==='nightfall.relay.names')return {ok:true,manual:{},upstream:{},now:Math.floor(Date.now()/1000)};
     if(s.object==='nightfall.relay')return s.method==='snapshot'?data:{version:1,state:'ok',samples:[],radios:[],events:[]};
     if(s.object!=='nightfall.relay.update')throw Error('wrong object');
     if(s.method==='status'){m.statusCalls++;if(m.lost)throw Error('unavailable');return structuredClone(m.state)}
     if(s.method==='check'){m.checks.push(args);m.state={...offer};return structuredClone(offer)}
     if(s.method==='install'){m.ins.push(args);m.state={...base,state:'installing'};return {accepted:true}}
     throw Error('wrong method');
    }};
    const v=new Function('view','rpc','L',src)({extend:x=>x},rpc,{resource:n=>'/luci-static/resources/'+n,url:n=>'/cgi-bin/luci/'+n});document.getElementById('target').append(v.render());
   }''',[view,sample,base,offer])
   panel=pg.locator('.nr-update');check=panel.get_by_role('button',name='Проверить обновления');refresh=panel.get_by_role('button',name='Обновить статус');install=panel.locator('.nr-update-install');dlg=pg.locator('.nr-update-dialog');auto=panel.get_by_role('checkbox')
   await pg.locator('.nr-updates-fold > summary').click();await panel.get_by_text('Готово к проверке',exact=True).wait_for();assert not await check.is_disabled() and not await auto.is_checked()
   assert await pg.locator('.nr-maintenance-night').get_by_text('23:00–07:00',exact=True).is_visible() and await pg.locator('.nr-maintenance-night').get_by_text('По времени роутера · сейчас 22:41').is_visible()
   assert await pg.locator('.nr-maintenance-resources').get_by_text('44 КиБ / 768 КиБ',exact=True).is_visible()
   assert await panel.locator('.nr-update-checklist .verified').count()==1
   assert await pg.evaluate('m.checks.length===0 && m.ins.length===0')
   await check.click();await panel.get_by_text('Есть обновление',exact=True).wait_for();assert await pg.evaluate('JSON.stringify(m.checks)==="[[false]]"')
   assert await panel.locator('.nr-update-checklist .verified').count()==2
   # Even a superficially valid version/hash is not an installable offer
   # without a coherent server-verified expiry, regardless of browser clock.
   for invalid in [None,1699999999,2147483648]:
    await pg.evaluate('(expiry)=>{m.state.expires=expiry}',invalid);await refresh.click()
    assert not await install.is_visible() and not await pg.evaluate('m.ins.length')
    assert await panel.get_by_text('Установка заблокирована.',exact=False).is_visible()
   await pg.evaluate('m.state.expires=2147483647');await refresh.click()
   assert await install.is_visible()
   assert await panel.get_by_text('<em>Тестовая версия</em>',exact=True).is_visible() and not await panel.locator('em').count()
   assert await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
   await install.click();await dlg.wait_for();assert await dlg.get_by_text('a'*64,exact=True).is_visible();assert await dlg.get_by_role('button',name='Отмена').evaluate('n=>n===document.activeElement')
   await pg.keyboard.press('Escape');await dlg.wait_for(state='hidden');assert not await pg.evaluate('m.ins.length')
   await install.click();await dlg.get_by_role('button',name='Отмена').click();assert not await pg.evaluate('m.ins.length')
   await install.click();await pg.evaluate("()=>{m.state.sha256='b'.repeat(64);visibility(true);visibility(false)}")
   await panel.get_by_text('b'*64,exact=True).wait_for();await dlg.get_by_role('button',name='Установить 0.1.0-alpha23').click();assert not await pg.evaluate('m.ins.length')
   await install.click();await dlg.get_by_role('button',name='Установить 0.1.0-alpha23').click()
   assert await pg.evaluate("JSON.stringify(m.ins)===JSON.stringify([['0.1.0-alpha23','b'.repeat(64)]])")
   await pg.evaluate("()=>{m.state={...m.state,state:'installing',current:'0.1.0-alpha21'}}");await refresh.click()
   assert not await panel.get_by_text('Установлено',exact=True).count()
   await pg.evaluate('m.lost=true');await refresh.click();assert await panel.get_by_text('Связь с сервисом временно недоступна;',exact=False).is_visible()
   await pg.evaluate("()=>{m.lost=false;m.state={...m.state,state:'success',current:'0.1.0-alpha23',version:'0.1.0-alpha23'}}");await refresh.click();await panel.get_by_text('Обновление подтверждено: установлена версия 0.1.0-alpha23.',exact=True).wait_for()
   await pg.evaluate('(b)=>{m.state={...b};m.access=false}',base);await refresh.click()
   assert await check.is_disabled() and await auto.is_disabled()
   await pg.evaluate('m.access=true');await pg.evaluate("()=>{m.state={state:'unconfigured',current:'0.1.0-alpha21',configured:false,canUpdate:false,error:'key_missing'}}")
   await refresh.click();await panel.get_by_text('Не настроено',exact=True).wait_for();assert await check.is_disabled() and not await install.is_visible()
   await pg.evaluate('(b)=>{m.state={...b};localStorage.clear()}',base);await refresh.click()
   await auto.check();assert await pg.evaluate('m.checks.length===1 && m.ins.length===1')
   await pg.evaluate("()=>{visibility(true);const real=Date.now.bind(Date);Date.now=()=>real()+7*3600*1000}");await pg.wait_for_timeout(40)
   assert await pg.evaluate('m.checks.length===1 && m.ins.length===1')
   await pg.evaluate('visibility(false)');await pg.wait_for_function('m.checks.length===2')
   assert await pg.evaluate('JSON.stringify(m.checks)==="[[false],[true]]" && m.ins.length===1')
   await pg.evaluate('()=>{visibility(true);visibility(false)}');await pg.wait_for_timeout(40)
   assert await pg.evaluate('m.checks.length===2 && m.ins.length===1')
   assert not errs,errs;await ctx.close()
  await br.close()
 print('PASS: real Chromium dashboard 1280/390/320 light and dark; no automatic install, manual check, literal release notes, confirmed version/hash only, changed offer, cancellation, rpcd reconnect, version not proof, final status, rights and missing-key states.')
if __name__=='__main__':asyncio.run(main())
