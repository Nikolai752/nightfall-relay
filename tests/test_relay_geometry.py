#!/usr/bin/env python3
import argparse, sys, os, json, base64, itertools, time, math
from pathlib import Path
from statistics import pstdev
from playwright.sync_api import sync_playwright,expect
p=argparse.ArgumentParser()
p.add_argument('stock',type=Path);p.add_argument('--project',type=Path,required=True);p.add_argument('--output',type=Path,required=True);p.add_argument('--browser',default='chromium');p.add_argument('--strict',action='store_true')
a=p.parse_args(); project=a.project.resolve();a.output.mkdir(exist_ok=True,parents=True)
sys.path.insert(0,str(project/'tests'));
from native_dashboard_fixture import start_native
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
 state.status=dict(state='current',current='0.1.3',configured=True,canUpdate=True,checked=now)


_,state,server,url=start_native(a.stock.resolve(),project,'nightfall-relay')
details=['.nr-dialog[open]','.nr-dialog[open] .nr-dialog-head','.nr-dialog[open] .nr-dialog-frame','.nr-dialog[open] .nr-control','.nr-dialog[open] select','.nr-dialog[open] input','.nr-dialog[open] .nr-dialog-chart','.nr-dialog[open] .nr-card','.nr-dialog[open] .nr-name-provenance','.nr-dialog[open] .nr-type-choice','.nr-dialog[open] .nr-tabs','.nr-dialog[open] .nr-segments','.nr-dialog[open] .nr-confirm','.nr-dialog[open] .nr-line']
main=['header','#topmenu','.nr-map-hero','.nr .nr-top','.nr-top .nr-control','.nr-top select','.nr .nr-card','.nr-map-band','.nr .nr-segments','.nr .nr-segments button','.nr .nr-tabs','.nr .nr-shortcuts a','.nr .nr-secondary-grid','.nr .nr-hint summary']
def read(pg, selectors):
 return pg.evaluate("""ss=>Object.fromEntries(ss.map(q=>[q,[...document.querySelectorAll(q)].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden').slice(0,20).map(e=>{let s=getComputedStyle(e),b=e.getBoundingClientRect();return {text:e.textContent.trim().slice(0,35),rect:[b.x,b.y,b.width,b.height].map(Math.round),radius:s.borderTopLeftRadius,font:[s.fontFamily,s.fontSize,s.fontWeight,s.lineHeight],bg:s.backgroundColor,ink:s.color,blur:s.backdropFilter||s.webkitBackdropFilter||'none',border:s.borderTopColor,shadow:s.boxShadow}})]))""",selectors)
def snapshot(pg,label,mode,tone,w):
 data=read(pg, main if label=='main' else details if label not in ('menu','seek','hint') else {'menu':['header','#topmenu','.dropdown-menu','.dropdown-menu a'],'seek':['.nr-seek','.nr-seek .nr-control','.nr-seek input'],'hint':['.nr-hint[open] p']}[label])
 over=pg.evaluate("()=>[document.documentElement.scrollWidth-innerWidth,...[...document.querySelectorAll('dialog[open]')].map(e=>e.scrollWidth-e.clientWidth)]")
 if a.browser=='chromium' and label in ('main','resources','band','client','update','menu') and w in (1280,390):pg.screenshot(path=str(a.output/f'{w}-{tone}-{mode}-{label}.png'),animations='disabled')
 return dict(data=data,overflow=over)
def close(pg):
 pg.keyboard.press('Escape');expect(pg.locator('dialog[open]')).to_have_count(0)
def contrast(page,sel):
 loc=page.locator(sel).first;loc.scroll_into_view_if_needed()
 meta=loc.evaluate("""n=>{const text=[...n.childNodes].find(v=>v.nodeType===3&&v.textContent.trim());
 const r=document.createRange();if(text)r.selectNodeContents(text);else r.selectNodeContents(n);const b=r.getBoundingClientRect();
 const c=document.createElement('canvas'),g=c.getContext('2d');g.fillStyle=getComputedStyle(n).color;g.fillRect(0,0,1,1);
 const orig=n.getAttribute('style');n.style.setProperty('color','transparent','important');
 n.style.setProperty('-webkit-text-fill-color','transparent','important');n.style.setProperty('text-shadow','none','important');
 return {orig,fg:Array.from(g.getImageData(0,0,1,1).data),x:b.x,y:b.y,w:b.width,h:b.height};}""")
 try:
  clip={'x':int(meta['x']+1),'y':int(meta['y']+meta['h']*.5),'width':max(1,int(meta['w']-2)),'height':1}
  data=base64.b64encode(page.screenshot(clip=clip,animations='disabled')).decode()
  ratio=page.evaluate("""async([b,fg])=>{const i=new Image();i.src='data:image/png;base64,'+b;await i.decode();
  const c=document.createElement('canvas');c.width=i.width;c.height=1;const g=c.getContext('2d');g.drawImage(i,0,0);
  const a=g.getImageData(0,0,i.width,1).data,L=v=>v.slice(0,3).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((t,x,k)=>t+x*[.2126,.7152,.0722][k],0);
  const f=L(fg);let min=Infinity;for(let x=0;x<i.width;x+=Math.max(1,Math.floor(i.width/12))){let l=L(Array.from(a.slice(4*x,4*x+4)));min=Math.min(min,(Math.max(l,f)+.05)/(Math.min(l,f)+.05))}return min;}""",[data,meta['fg']])
  assert ratio>=4.5,(sel,ratio,meta['fg']);return round(ratio,2)
 finally:loc.evaluate("(n,old)=>old===null?n.removeAttribute('style'):n.setAttribute('style',old)",meta['orig'])


def optical(pg):
 d=pg.locator('dialog[open]');r=d.bounding_box()
 if not r:return None
 pg.evaluate("()=>{const p=document.createElement('div');p.id='test-stripe';p.style.cssText='position:fixed;inset:0;z-index:200000;pointer-events:none;background:repeating-linear-gradient(90deg,#090909 0 4px,#f9f9f9 4px 8px)';document.body.append(p)}")
 # Fixed screenshot crop inside empty dialog header margin. top layer remains above probe.
 x=max(0,int(r['x']+r['width']*.45));y=max(0,int(r['y']+7));w=min(48,pg.viewport_size['width']-x-1)
 def readpx():
  b=base64.b64encode(pg.screenshot(clip=dict(x=x,y=y,width=w,height=4),animations='disabled')).decode()
  return pg.evaluate("""async b=>{const im=new Image();im.src='data:image/png;base64,'+b;await im.decode();let c=document.createElement('canvas');c.width=im.width;c.height=im.height;let g=c.getContext('2d');g.drawImage(im,0,0);let a=g.getImageData(0,0,c.width,c.height).data;return Array.from({length:c.width},(_,x)=>{let v=0;for(let y=0;y<c.height;y++){let i=4*(y*c.width+x);v+=a[i]*.2126+a[i+1]*.7152+a[i+2]*.0722}return v/c.height})}""",b)
 try:
  on=pstdev(readpx());style=pg.add_style_tag(content='dialog[open]{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}');off=pstdev(readpx());style.evaluate('e=>e.remove()');return [round(off,2),round(on,2)]
 finally:pg.locator('#test-stripe').evaluate('e=>e.remove()')
rows=[];fails=[]
try:
 with sync_playwright() as pw:
  br=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or pw.chromium.executable_path,args=['--no-sandbox','--disable-dev-shm-usage']) if a.browser=='chromium' else pw.webkit.launch()
  print('engine',br.version,flush=True)
  for w,tone,mode in itertools.product((1280,768,390,320),('light','dark'),('fluent','glass')):
   state.reset();populate(state);ctx=br.new_context(viewport={'width':w,'height':900 if w>=768 else 844},color_scheme=tone,locale='ru-RU',reduced_motion='reduce')
   pg=ctx.new_page();errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
   record=dict(w=w,tone=tone,mode=mode,states={});rows.append(record)
   try:
    pg.goto(url+'overview');pg.locator('.nr-map-flow').wait_for(timeout=15000);expect(pg.locator('.nr-map-band')).to_have_count(2);pg.locator('.nr-overview-lower .nr-plot .curve').first.wait_for(state='attached',timeout=15000)
    sw=pg.locator('.nr-material');expect(sw).to_have_attribute('aria-pressed','false')
    if mode=='glass':
     sw.click();expect(sw).to_have_attribute('aria-pressed','true');pg.wait_for_function("document.querySelector('#nr-glass-css')?.sheet != null")
    pg.locator('.nr-top select').select_option(tone);expect(pg.locator('.nr')).to_have_attribute('data-theme',tone)
    def take(name):record['states'][name]=snapshot(pg,name,mode,tone,w)
    take('main')
    for k in ('resources','lan','leds'):
     # The resource curves are real, time-dependent live samples.
     # Equalize the data state before geometry comparisons in both modes.
     if k=='resources':
      pg.locator('.nr-refresh').click();expect(pg.locator('.nr-refresh')).to_be_enabled()
     trigger=pg.locator(f'[data-section="{k}"]');trigger.click();expect(pg.locator('dialog[open]')).to_be_visible()
     if k=='resources':pg.locator('dialog[open] .nr-trend').first.wait_for(timeout=15000)
     take(k)
     if k=='resources' and w==1280 and a.browser=='chromium':
      record['contrast']={sel:contrast(pg,sel) for sel in ('.nr-dialog[open] .nr-dialog-title h2','.nr-dialog[open] .nr-dialog-head .nr-kicker','.nr-dialog[open] .nr-identity h2')}
      if mode=='glass':record['optical']=optical(pg)
     close(pg);expect(trigger).to_be_focused()
    pg.locator('.nr-map-flow[data-detail]').click();take('uplink');close(pg)
    band=pg.locator('button[data-map-band]').last;band.click();take('band');d=pg.locator('dialog[open]')
    d.locator('button[data-detail]').first.click();take('client');inp=d.locator('input').first
    if inp.count() and inp.is_visible():inp.fill('Synthetic name');assert inp.input_value()=='Synthetic name'
    d.get_by_role('button',name='Назад к списку',exact=True).click();take('band-back');close(pg)
    for name in ('wifi-section','links','updates-fold'):
     f=pg.locator('.nr-'+name);f.locator(':scope > summary').click();expect(f).to_have_attribute('open','')
     if name=='links':
      f.locator('.nr-reboot').click();expect(pg.locator('dialog[open]')).to_be_visible();take('reboot');close(pg)
     if name=='updates-fold':
      f.locator('.nr-update').get_by_role('button',name='Проверить обновления').click();f.locator('.nr-update-install').click();expect(pg.locator('dialog[open]')).to_be_visible();take('update');close(pg)
     f.locator(':scope > summary').click()
    tip=pg.locator('.nr-map-journal .nr-hint');tip.locator('summary').press('Enter');expect(tip.locator('p')).to_be_visible();take('hint');tip.locator('summary').press('Enter')
    pg.locator('.nr-seek-toggle').click();take('seek');pg.locator('.nr-seek-toggle').click()
    pg.evaluate('scrollTo(0,0)')
    if w<650:
     burger=pg.locator('header .nr-burger');burger.click();expect(pg.locator('header #topmenu')).to_be_visible();take('menu');burger.click()
    else:
     nav=pg.locator('#topmenu li.dropdown a.menu').first;nav.focus();expect(pg.locator('#topmenu .dropdown-menu').first).to_be_visible();take('menu');sw.focus()
    assert not any(m in ('ledNight','install','set','reboot') for _,m in state.calls),state.calls
   except Exception as e:fails.append([w,tone,mode,str(e)]);print('FAIL',w,tone,mode,str(e),flush=True)
   record['errors']=errors;ctx.close();print('done',w,tone,mode,len(record['states']),record.get('optical'),flush=True)
  br.close()
finally:server.shutdown();server.server_close()
a.output.joinpath('audit.json').write_text(json.dumps({'rows':rows,'fails':fails},ensure_ascii=False,indent=2))
if a.strict:
 assert not fails
 for r in rows:
  assert not r['errors'];assert all(max(x['overflow'])<=1 for x in r['states'].values())
  if 'optical' in r:assert r['optical'][0]>12 and r['optical'][1]<r['optical'][0]*.35
  for k in ('resources','lan','leds','uplink','band','client','update','reboot'):
   s=r['states'][k]['data']['.nr-dialog[open]'][0];assert ('blur(' in s['blur'])==(r['mode']=='glass')

 # Compare actual geometry/radii independently of colors and data values. The
 # two runs share the same synthetic snapshot. Use a 2 px tolerance for the
 # font rasterization/fractional rounding; relative desktop side rail mandatory.
 for i in range(0,len(rows),2):
  f,g=rows[i:i+2]
  assert (f['w'],f['tone'])==(g['w'],g['tone'])
  for state,selectors in {
    'main':['header','#topmenu','.nr-map-hero','.nr .nr-top','.nr-top select','.nr-map-band','.nr .nr-tabs','.nr .nr-segments','.nr .nr-segments button'],
    'resources':['.nr-dialog[open]','.nr-dialog[open] .nr-dialog-head','.nr-dialog[open] .nr-control','.nr-dialog[open] .nr-card'],
    'client':['.nr-dialog[open]','.nr-dialog[open] select','.nr-dialog[open] input','.nr-dialog[open] .nr-tabs'],
    'update':['.nr-dialog[open]','.nr-dialog[open] .nr-control'],
    'reboot':['.nr-dialog[open]','.nr-dialog[open] .nr-control'],
    'hint':['.nr-hint[open] p'],
    'menu':['header','#topmenu']}.items():
   for sel in selectors:
    before=f['states'][state]['data'].get(sel,[]);after=g['states'][state]['data'].get(sel,[])
    assert bool(before)==bool(after),(f['w'],f['tone'],state,sel,'missing')
    if not before:continue
    for b,a in zip(before,after):
     # Width & height and radius; transient crop/vertical scroll and menu
     # placement are assessed separately with overflow checks.
     assert b['radius']==a['radius'],(f['w'],f['tone'],state,sel,b['radius'],a['radius'])
     if sel.startswith('.nr .nr-segments'):assert b['font']==a['font'],(f['w'],f['tone'],state,sel,b['font'],a['font'])
     assert max(abs(u-v) for u,v in zip(b['rect'][2:],a['rect'][2:]))<=2,(f['w'],f['tone'],state,sel,b['rect'],a['rect'])
 print('PARITY: actual matched layout and material of Relay open states, no overflow, CSS or RPC regression')
