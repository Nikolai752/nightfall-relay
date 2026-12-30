#!/usr/bin/env python3
"""Real LuCI 25.12 template + loader + frontend. Device data are synthetic.
The optical test varies only backdrop-filter on the same real panel; identical
stripes, background, opacity, controls, palette, location and browser engine.
No image libraries or app-only test hooks.
"""
import argparse, base64, math, os, time
from pathlib import Path
from statistics import pstdev
from playwright.sync_api import sync_playwright, expect
from native_dashboard_fixture import start_native

R=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser()
p.add_argument('stock',type=Path)
p.add_argument('--browser',choices=['chromium','webkit'],default='chromium')
p.add_argument('--shots',type=Path)
p.add_argument('--baseline',type=Path,help='optional unmodified checkout for genuine before images')
args=p.parse_args()
def populate(state):
 now=int(time.time());d=state.data;d['system'].update(model='Cudy RE3000',hostname='RE3000',uptime=21912,routerTime='11:42',historyBytes=48*1024,historyLimitBytes=768*1024)
 link=d['links'][0];link.update(ifname='phy1-sta0',bssid='02:00:00:01:00:01',ssid='Studio 5G',signal=-61,rxPhy=720.6,txPhy=648.5,rxBytes=10000000,txBytes=5000000,seconds=9050)
 d['network'].update(gateway4='192.0.2.1',dhcp='disabled');d['leds']='good';d['wirelessOk']=True
 d['aps']=[dict(ifname=f'phy{j}-ap0',bssid=f'02:00:00:02:00:{j+1:02x}',phy=j,ssid='Studio',mhz=mhz,channel=ch,stationsOk=True,limited=False,width=20 if j==0 else 80,clients=[dict(mac=f'02:00:00:00:{j:02x}:{i:02x}',name=f'Demo {i}',ip=f'192.0.2.{10+5*j+i}',signal=-64+i,rxPhy=72.2+i*60,txPhy=65+i*60,seconds=2600+i*300) for i in range(1,n+1)]) for j,(mhz,ch,n) in enumerate([(2412,1,2),(5180,36,3)])]
 peer=link['ifname']+'|'+link['bssid']+'|5180';rows=[]
 for i in range(121):
  v=round(-61+2*math.sin(i*.22)+math.sin(i*.73))
  rows.append(dict(epoch=now-(120-i)*30,uptime=18312+i*30,id=peer,ifname=link['ifname'],bssid=link['bssid'],freq=5180,gap=i==0,signal=v,noise=-94,snr=v+94,rxPhy=720.6,txPhy=648.5,state='up',ping='ok',latency=.5+(i%7)*.15,gateway='192.0.2.1',rx=2.+(i%7)*.4,tx=.3+(i%3)*.2))
 state.history=dict(version=1,state='ok',now=now,samples=rows,radios=[],complete=True,truncated=False,events=[dict(epoch=now-80,previousEpoch=now-110,type='join',mac=d['aps'][1]['clients'][1]['mac'],to=5180),dict(epoch=now-140,previousEpoch=now-170,type='wds-up')])
 state.status=dict(state='current',current='0.1.1',configured=True,canUpdate=True,checked=now)

def show(page,url):
 page.goto(url);page.locator('.nr-map-flow').wait_for(timeout=15000)
 expect(page.locator('.nr-map-band')).to_have_count(2)
 page.locator('.nr-overview-lower .nr-plot .curve').first.wait_for(state='attached',timeout=15000)
 page.evaluate("()=>document.fonts.ready")
def shot(pg,name):
 if args.shots and args.browser=='chromium':
  args.shots.mkdir(exist_ok=True,parents=True);pg.screenshot(path=str(args.shots/f'{name}.png'),animations='disabled')
def keep_fits(page):
 for field in ['document.documentElement','document.querySelector(".nr-dialog[open]")']:
  val=page.evaluate(f'()=>{{const n={field};return n?[n.scrollWidth,n.clientWidth]:null}}')
  if val:assert val[0]<=val[1]+1,(field,val)
def active_filter(n):return n.evaluate("n=>getComputedStyle(n).backdropFilter||getComputedStyle(n).webkitBackdropFilter||'none'")
def optical_test(page):
 card=page.locator('.nr-map-hero')
 # Use a sparse, blank margin within the actual clipped panel and a temporary,
 # noninteractive striped sibling fixed to the hero's containing block. Only
 # the panel's filter is varied; selectors, border radius and alpha stay live.
 page.evaluate("""() => {scrollTo(0,0);const n=document.querySelector('.nr-map-hero'),r=n.getBoundingClientRect(),s=document.createElement('i');s.id='optic-probe';
  s.style.cssText='position:absolute;pointer-events:none;background:repeating-linear-gradient(90deg,#090909 0 4px,#f9f9f9 4px 8px);';
  n.before(s);const p=s.offsetParent.getBoundingClientRect();Object.assign(s.style,{left:(r.x-p.x)+'px',top:(r.y-p.y)+'px',width:r.width+'px',height:r.height+'px'}); }""")
 rect=card.bounding_box();x=int(rect['x']+rect['width']*.50);y=int(rect['y']+7)
 def pixels():
  png=page.screenshot(clip={'x':x,'y':y,'width':64,'height':5},animations='disabled')
  return page.evaluate("""async(data)=>{const a=new Image();a.src='data:image/png;base64,'+data;await a.decode();
  const c=document.createElement('canvas');c.width=a.width;c.height=a.height;const g=c.getContext('2d');g.drawImage(a,0,0);
  const bytes=g.getImageData(0,0,c.width,c.height).data;return Array.from({length:c.width},(_,x)=>{let v=0;for(let y=0;y<c.height;y++){const i=4*(y*c.width+x);v+=bytes[i]*.2126+bytes[i+1]*.7152+bytes[i+2]*.0722}return v/c.height})}""",base64.b64encode(png).decode())
 bl=pstdev(pixels());off=page.add_style_tag(content='.nr[data-material=glass]>.nr-map-hero{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}')
 sharp=pstdev(pixels());off.evaluate('n=>n.remove()');page.locator('#optic-probe').evaluate('n=>n.remove()')
 assert sharp>12 and bl<sharp*.35,(bl,sharp,'renderer did not optically blur the actual panel')
 return (round(sharp,2),round(bl,2))
def open_close(pg,trigger,dlg=None):
 trigger.click();dialog=pg.locator(dlg or '.nr-dialog[open]');expect(dialog).to_be_visible();keep_fits(pg)
 assert 'blur(' in active_filter(dialog)
 pg.keyboard.press('Escape');expect(dialog).not_to_be_visible()
def appearance(pg,palette):
 pg.locator('.nr-top select').select_option(palette)
 expect(pg.locator('.nr')).to_have_attribute('data-theme',palette)
def run():
 stock=args.stock.resolve();_,s,c,url=start_native(stock,R,'nightfall-relay');populate(s)
 _,s2,c2,boot=start_native(stock,R,'bootstrap');populate(s2);servers=[c,c2];legacy=None
 if args.baseline:
  _,old,ob,legacy=start_native(stock,args.baseline.resolve(),'nightfall-relay');populate(old);servers.append(ob)
 try:
  with sync_playwright() as pw:
   br=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or pw.chromium.executable_path,args=['--no-sandbox','--disable-dev-shm-usage']) if args.browser=='chromium' else pw.webkit.launch()
   print('Engine:',args.browser,br.version,flush=True)
   for w in (1280,768,390,320):
    for tone in ('light','dark'):
     s.reset();populate(s)
     h=900 if w>=768 else 844;ctx=br.new_context(viewport={'width':w,'height':h},color_scheme=tone,locale='ru-RU',reduced_motion='reduce')
     pg=ctx.new_page();errors=[];pg.on('pageerror',lambda e: errors.append(str(e)))
     if legacy and w in (390,1280):show(pg,legacy+'overview');shot(pg,f'before-{tone}-{w}')
     route='overview' if w in (1280,390) else 'nightfall-relay'
     show(pg,url+route);sw=pg.locator('.nr-material');expect(sw).to_have_attribute('aria-pressed','false')
     assert active_filter(pg.locator('.nr-map-hero'))=='none'
     sw.focus();sw.press('Space');expect(sw).to_have_attribute('aria-pressed','true');appearance(pg,tone)
     keep_fits(pg)
     assert 'blur(' in active_filter(pg.locator('.nr-map-hero')) and active_filter(pg.locator('.nr-map-band').first)=='none'
     if w in (1280,390):pg.mouse.move(1,1);shot(pg,f'after-{tone}-{w}')
     for k in ('resources','lan','leds'):
      t=pg.locator(f'[data-section="{k}"]');t.click();d=pg.locator('.nr-dialog[open]');expect(d).to_be_visible();keep_fits(pg);assert 'blur(' in active_filter(d)
      if k=='resources' and w in (1280,390):shot(pg,f'resources-{tone}-{w}')
      pg.keyboard.press('Escape');expect(d).not_to_be_visible();expect(t).to_be_focused()
     open_close(pg,pg.locator('.nr-map-flow[data-detail]'))
     band=pg.locator('button[data-map-band]').last;band.click();b=pg.locator('.nr-dialog[open]');expect(b).to_be_visible()
     b.locator('button[data-detail]').first.click();d=pg.locator('.nr-dialog[open]');keep_fits(pg);assert 'blur(' in active_filter(d)
     d.get_by_role('button',name='Назад к списку',exact=True).click();expect(b.locator('button[data-detail]').first).to_be_focused();pg.keyboard.press('Escape');expect(d).not_to_be_visible()
     for name in ('wifi-section','links','updates-fold'):
      f=pg.locator('.nr-'+name);f.locator(':scope > summary').click();expect(f).to_have_attribute('open','');keep_fits(pg);f.locator(':scope > summary').click()
     # Three details, band/client Back, both service confirmations and help
     # use the same material; no reboot or install is submitted.
     if w in (1280,390):
      f=pg.locator('.nr-updates-fold');f.locator(':scope > summary').click()
      f.locator('.nr-update').get_by_role('button',name='Проверить обновления').click()
      open_close(pg,f.locator('.nr-update-install'),'.nr-update-dialog[open]');f.locator(':scope > summary').click()
      f=pg.locator('.nr-links');f.locator(':scope > summary').click()
      open_close(pg,f.locator('.nr-reboot'),'.nr-reboot-dialog[open]');f.locator(':scope > summary').click()
      tip=pg.locator('.nr-map-journal .nr-hint');tip.locator('summary').press('Enter')
      expect(tip.locator('p')).to_be_visible();tip.locator('summary').press('Enter')
     pg.locator('.nr-tabs [data-value=latency]').first.click();expect(pg.locator('.nr-tabs [data-value=latency]').first).to_have_attribute('aria-pressed','true')
     pg.locator('.nr-seek-toggle').click();keep_fits(pg);pg.locator('.nr-seek-toggle').click()
     pg.evaluate('scrollTo(0,0)')
     if w<650:
      burger=pg.locator('header .nr-burger');burger.click();expect(pg.locator('header #topmenu')).to_be_visible();keep_fits(pg);burger.click()
     else:
      nav=pg.locator('#topmenu li.dropdown a.menu').first;nav.focus();expect(pg.locator('#topmenu .dropdown-menu').first).to_be_visible()
      assert 'blur(' in active_filter(pg.locator('#topmenu .dropdown-menu').first);pg.locator('.nr-material').focus()
     if w==1280 and args.browser=='chromium':
      print('Optical SD off/on',tone,optical_test(pg),flush=True)
      session=ctx.new_cdp_session(pg);session.send('Emulation.setEmulatedMedia',{'features':[{'name':'prefers-reduced-transparency','value':'reduce'}]})
      assert active_filter(pg.locator('.nr-map-hero'))=='none';session.detach()
     pg.reload();pg.locator('.nr-map-flow').wait_for();expect(sw).to_have_attribute('aria-pressed','true')
     expect(pg.locator('html')).to_have_attribute('data-nr-shell-material','glass')
     sw.click();assert active_filter(pg.locator('.nr-map-hero'))=='none';expect(sw).to_have_attribute('aria-pressed','false')
     assert not any(m in ('ledNight','install','set','reboot') for _,m in s.calls)
     assert not errors,errors;print(f'PASS {route} {w} {tone}',flush=True);ctx.close()
   ctx=br.new_context();pg=ctx.new_page();show(pg,boot+'overview');sw=pg.locator('.nr-material');assert not pg.locator('#nr-glass-css').count()
   sw.click();pg.wait_for_function("document.querySelector('#nr-glass-css')?.sheet != null")
   assert pg.locator('html').get_attribute('data-nr-shell-material') is None and 'blur(' in active_filter(pg.locator('.nr-map-hero'))
   assert not any(m in ('ledNight','install','set','reboot') for _,m in s.calls+s2.calls)
   ctx.close();br.close()
 finally:
  for srv in servers:srv.shutdown();srv.server_close()
if __name__=='__main__':run()
