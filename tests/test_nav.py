#!/usr/bin/env python3
"""Real OpenWrt Bootstrap menu generator/CSS in a local browser fixture.
Only the LuCI transport/menu tree and board snapshot are synthetic."""
import asyncio, pathlib, os
from playwright.async_api import async_playwright
from test_snapshot import fixture, run, R
root=pathlib.Path(os.environ.get('RELAY_STOCK_ROOT','/tmp/nightfall-relay-lab'))
stock=root/'www/luci-static/bootstrap'
native=(root/'www/luci-static/resources/menu-bootstrap.js').read_text()
vendor=(stock/'cascade.css').read_text()
mobile=(stock/'mobile.css').read_text()
dashboard=(R/'payload/www/luci-static/nightfall-relay/dashboard.css').read_text()
view=(R/'payload/www/luci-static/resources/view/nightfall-relay/overview.js').read_text()
header=(root/'usr/share/ucode/luci/template/themes/bootstrap/header.ut').read_text()
assert '<a class="brand"' in header and '<ul class="nav" id="topmenu"' in header and 'id="indicators"' in header
with_fixture,p,put=fixture()
data=run(p);with_fixture.cleanup()
native_shell='''<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><header><a class="brand" href="/">OpenWrt</a><ul class="nav" id="topmenu" style="display:none"></ul><div id="indicators" class="pull-right"></div></header><main id="maincontent" class="container"><div id="tabmenu" style="display:none"></div><div id="target"></div></main><footer><ul class="breadcrumb pull-right" id="modemenu" style="display:none"></ul></footer>'''
boot='''
({data,native,view})=>{
 window.L={env:{requestpath:['admin','status','overview'],dispatchpath:['admin','status','overview']},url:(...args)=>'/cgi-bin/luci/'+args.join('/'),resource:n=>n};
 const leaf=(name,title,children={})=>({name,title,children});
 const tree=leaf('', '', {admin:leaf('admin','Admin',{status:leaf('status','Status',{overview:leaf('overview','Overview'),routes:leaf('routes','Routes'),logs:leaf('logs','System log')}),system:leaf('system','System',{system:leaf('system','System'),reboot:leaf('reboot','Reboot')}),network:leaf('network','Network',{network:leaf('network','Interfaces'),wireless:leaf('wireless','Wireless')}),logout:leaf('logout','Logout')})});
 const ui={menu:{load:()=>Promise.resolve(tree),getChildren:n=>Object.values(n?.children||{})}};
 const E=(tag,attrs,children)=>{const x=Array.isArray(tag)?document.createDocumentFragment():document.createElement(tag);for(const [k,v] of Object.entries(attrs||{}))x.setAttribute(k,v);for(const c of children||[])x.append(c instanceof Node?c:document.createTextNode(String(c)));return x;};
 const Menu=new Function('baseclass','ui','L','E','_',native)({extend:x=>x},ui,L,E,x=>x);Menu.__init__();
 const dash=new Function('view','rpc','L',view)({extend:x=>x},{declare:spec=>async()=>spec.method==='snapshot'?structuredClone(data):{version:1,state:'waiting',now:Math.floor(Date.now()/1000),samples:[],radios:[],events:[]}},L);
 document.querySelector('#target').append(dash.render());
}
'''
async def main():
 async with async_playwright() as pw:
  cmd=os.environ.get('CHROMIUM')
  br=await pw.chromium.launch(**({'executable_path':cmd} if cmd else {}),args=['--no-sandbox','--disable-dev-shm-usage'])
  for viewport,mode in [((1280,900),'light'),((1280,900),'dark'),((390,844),'light'),((320,700),'dark')]:
   ctx=await br.new_context(viewport={'width':viewport[0],'height':viewport[1]},color_scheme=mode,has_touch=viewport[0]<=650)
   pg=await ctx.new_page();errors=[];pg.on('pageerror',lambda e: errors.append(str(e)))
   await pg.set_content('<style>'+vendor+'</style><style media="only screen and (max-device-width:854px)">'+mobile+'</style><style id="nr-css" data-relay-ui="'+(R/'VERSION').read_text().strip()+'">'+dashboard+'</style>'+native_shell)
   await pg.evaluate("mode=>document.documentElement.setAttribute('data-darkmode',String(mode==='dark'))",mode)
   await pg.evaluate(boot,{'data':data,'native':native,'view':view})
   await pg.locator('header .nr-nav-mark').wait_for();await pg.wait_for_timeout(100);assert not errors,errors
   menu=pg.locator('header #topmenu')
   trigger=pg.locator('header .nr-mobile-menu')
   await trigger.wait_for(state='attached')
   if viewport[0]<=650:
    assert await trigger.is_visible() and await trigger.get_attribute('aria-controls')=='topmenu'
    assert await trigger.get_attribute('aria-expanded')=='false' and await menu.is_hidden()
    await trigger.focus();await pg.keyboard.press('Enter')
    assert await trigger.get_attribute('aria-expanded')=='true' and await menu.is_visible()
   else:
    assert await trigger.is_hidden()
   await pg.locator('header #topmenu > li > a').filter(has_text='Status').wait_for()
   assert await pg.locator('header > .brand').get_attribute('href')=='/'
   assert await pg.locator('header > .brand').get_attribute('aria-label')=='Nightfall Relay · OpenWrt'
   status=pg.locator('header #topmenu > li > a').filter(has_text='Status')
   system=pg.locator('header #topmenu > li > a').filter(has_text='System').first
   logout=pg.get_by_role('link',name='Logout',exact=True)
   assert await logout.get_attribute('href')=='/cgi-bin/luci/admin/logout'
   assert await status.evaluate("x=>getComputedStyle(x).backgroundColor")!=await system.evaluate("x=>getComputedStyle(x).backgroundColor")
   await status.focus()
   dropdown=pg.get_by_role('link',name='Overview',exact=True)
   await dropdown.wait_for()
   box=await dropdown.bounding_box();assert box and box['x']>=0 and box['x']+box['width']<=viewport[0]+1,box
   await pg.keyboard.press('Tab');assert await dropdown.evaluate('x=>document.activeElement===x')
   await logout.focus();assert await dropdown.is_hidden()
   if viewport[0]<=650:
    await pg.keyboard.press('Escape')
    assert await menu.is_hidden() and await trigger.get_attribute('aria-expanded')=='false'
    assert await trigger.evaluate('x=>document.activeElement===x')
    await pg.keyboard.press('Space');assert await menu.is_visible()
    await trigger.click();assert await menu.is_hidden()
    await trigger.tap();assert await menu.is_visible()
    await status.tap();await dropdown.wait_for()
    await trigger.tap();assert await menu.is_hidden()
    await pg.set_viewport_size({'width':1280,'height':viewport[1]})
    assert await menu.is_visible() and await trigger.is_hidden()
    await status.focus()
    await pg.set_viewport_size({'width':viewport[0],'height':viewport[1]})
    await trigger.wait_for(state='visible')
    await pg.wait_for_function("document.querySelector('.nr-mobile-menu').getAttribute('aria-expanded')==='false' && document.activeElement===document.querySelector('.nr-mobile-menu')")
    assert await menu.is_hidden()
   assert await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
   if os.environ.get('RELAY_SHOTS') and viewport[0] in (1280,390):
    await pg.locator('header').screenshot(path=str(pathlib.Path(os.environ['RELAY_SHOTS'])/('header-'+str(viewport[0])+'-'+mode+'.png')))
   await pg.locator('.nr').evaluate('n=>n.remove()')
   await pg.wait_for_function("!document.body.classList.contains('nr-overview-active')")
   assert await pg.locator('header > .brand').inner_text()=='OpenWrt'
   assert await pg.locator('header > .brand').get_attribute('aria-label') is None
   assert await trigger.count()==0 and await menu.is_visible()
   assert not await pg.locator('header.nr-menu-enhanced').count()
   assert not errors,errors
   print('PASS native Bootstrap header',viewport,mode,'brand / active native menu / keyboard dropdown / logout / dispose')
   await ctx.close()
  await br.close()
asyncio.run(main())
