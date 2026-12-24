#!/usr/bin/env python3
"""Exercise the shipped ucode routes and untouched stock LuCI loader + shell in
Chromium. Only device/RPC/menu data are synthetic. The loopback HTTP server
intentionally serves cacheable assets, simulating a TAR upgrade with unchanged
OpenWrt package resource version. No router, internet, or live credentials.
"""
import argparse, copy, hashlib, io, json, os, subprocess, tarfile, tempfile, threading, time
from pathlib import Path
from urllib.parse import urlsplit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect
from test_snapshot import fixture, run

R=Path(__file__).resolve().parents[1]
v=(R/'VERSION').read_text().strip()
p=argparse.ArgumentParser();p.add_argument('stock',type=Path);p.add_argument('--shots',type=Path);p.add_argument('--owner18',type=Path,help='Override pinned owner alpha18 fixture with prevalidated extracted directory');p.add_argument('--other18',type=Path,help='Override pinned alternate alpha18 fixture with prevalidated extracted directory');p.add_argument('--gallery',type=Path);p.add_argument('--measure-owner-only',action='store_true',help='Measure baseline event contrast only');p.add_argument('--predecessor',choices=['cold','old','owner18','other18'],action='append');p.add_argument('--new-checkout',action='store_true',help='Use checkout rather than packed release during development');args=p.parse_args()
stock=args.stock.resolve();shots=args.shots
if shots: shots.mkdir(parents=True,exist_ok=True)
uc=[str(stock/'lib/ld-musl-x86_64.so.1'),'--library-path',f'{stock}/lib:{stock}/usr/lib',str(stock/'usr/bin/ucode'),'-L',str(stock/'usr/lib/ucode')]

def leaf(title,children=None):return {'title':title,'children':children or {},'satisfied':True}
menu=leaf('',{'admin':leaf('Администрирование',{'status':leaf('Статус',{'overview':leaf('Обзор'),'nightfall-relay':leaf('Nightfall Relay'),'logs':leaf('Журнал')}),'system':leaf('Система',{'system':leaf('Система'),'reboot':leaf('Перезагрузка')}),'network':leaf('Сеть',{'network':leaf('Интерфейсы'),'wireless':leaf('Беспроводная сеть')}),'logout':leaf('Выход')})})

# Match native stock menu sorting; do not make a separate frontend shell.
for name,order in [('status',10),('system',20),('network',50),('logout',999)]:menu['children']['admin']['children'][name]['order']=order
for name,order in [('overview',10),('nightfall-relay',25),('logs',50)]:menu['children']['admin']['children']['status']['children'][name]['order']=order

t,pth,_=fixture();sample=run(pth);t.cleanup()
# Known synthetic addresses and names, never the owner's clients. Start from
# parsed hardware fixture rather than a second UI implementation.
sample['wirelessOk']=True;sample['system'].update(model='Cudy RE3000',hostname='RE3000',cpuTotal=80000,cpuIdle=65000,uptime=21912)
link=sample['links'][0];link.update(ifname='phy1-sta0',ssid='Дом · 5 ГГц',signal=-61,rxPhy=720.6,txPhy=648.5,rxBytes=10000000,txBytes=5000000,seconds=9050)
sample['network'].update(gateway4='192.0.2.1');sample['leds']='good';sample['ledNight']='23 7'
aps=[]
for j,(mhz,channel,n) in enumerate([(2412,1,3),(5180,36,5)]):
 clients=[dict(mac=f'02:00:00:00:{j:02x}:{i+1:02x}',name=['Датчик','Телефон','Планшет','Ноутбук','Телевизор'][i],ip=f'192.0.2.{10+5*j+i}',signal=-63+i,rxPhy=72.2+i*60,txPhy=65+i*60,seconds=2600+i*300) for i in range(n)]
 aps.append(dict(ifname=f'phy{j}-ap0',phy=j,ssid='Дом',mhz=mhz,channel=channel,stationsOk=True,width=20 if j==0 else 80,clients=clients))
sample['aps']=aps

class State:
 def __init__(self):self.current='old';self.legacy_template=False;self.n=0;self.requests=[]
 def rpc(self,req):
  obj,meth=req.get('params',[None,None,None])[:3][1:3] if req.get('method')=='call' else (None,None)
  if obj=='nightfall.relay' and meth=='snapshot':
   self.n+=1;d=copy.deepcopy(sample);j=self.n;d['links'][0]['rxBytes']+=j*7210000;d['links'][0]['txBytes']+=j*1300000;d['system']['uptime']+=5*j;d['system']['cpuTotal']+=j*300;d['system']['cpuIdle']+=j*273
  elif obj=='nightfall.relay' and meth in ('history','clientHistory'):
   now=int(time.time());delta=[-61,-62,-63,-64,-63,-61,-59,-58,-60,-62,-59,-61];peer=link['ifname']+'|'+link['bssid']+'|5180'
   rows=[dict(epoch=now-(120-i)*30,uptime=12300+i*30,id=peer,ifname=link['ifname'],bssid=link['bssid'],freq=5180,gap=i==0,signal=delta[i%len(delta)],noise=-95,snr=34,rxPhy=648.5-(i%4)*72.1,txPhy=432.3+(i%4)*72.1,state='up',ping='ok',latency=.5+(i%8)*.1,gateway='192.0.2.1') for i in range(121)]
   d=dict(version=1,state='ok',now=now,samples=rows,radios=[dict(phy=j,mhz=a['mhz'],noise=-94,busy=18+j*7) for j,a in enumerate(aps)],complete=True,truncated=False,events=[dict(epoch=now-80,previousEpoch=now-110,type='join',mac=aps[1]['clients'][1]['mac'],to=5180),dict(epoch=now-140,previousEpoch=now-170,type='wds-up'),dict(epoch=now-170,previousEpoch=now-200,type='wds-down')])
  elif obj=='nightfall.relay.update' and meth=='status':d=dict(state='current',current={'alpha16':'0.1.0-alpha16','old':'0.1.0-alpha17','owner18':'0.1.0-alpha18','other18':'0.1.0-alpha18','new':v}[self.current],configured=True,canUpdate=True,checked=int(time.time()))
  elif obj=='session' and meth=='access':d={'access':True}
  elif obj=='file' and meth=='list':d={'entries':[]}
  elif obj=='luci' and meth=='getFeatures':d={}
  else:d={}
  return {'jsonrpc':'2.0','id':req.get('id'),'result':[0,d]}

with tempfile.TemporaryDirectory() as td:
 tmp=Path(td);old=tmp/'old';old.mkdir();alpha16=tmp/'alpha16';alpha16.mkdir()
 src=subprocess.check_output(['git','archive','v0.1.0-alpha17','payload'],cwd=R)
 with tarfile.open(fileobj=io.BytesIO(src)) as f:f.extractall(old,filter='data')
 src=subprocess.check_output(['git','archive','v0.1.0-alpha16','payload'],cwd=R)
 with tarfile.open(fileobj=io.BytesIO(src)) as f:f.extractall(alpha16,filter='data')
 if args.new_checkout:new=R
 else:
  with tarfile.open(R/'dist'/f'nightfall-relay-{v}.tar.gz') as f:f.extractall(tmp,filter='data')
  new=tmp/f'nightfall-relay-{v}'
 def historical_alpha18(variant,override,checksum):
  if override is not None:
   assert (override/'payload/usr/share/ucode/luci/template/nightfall-relay/overview.ut').is_file(),override
   return override.resolve()
  archive=R/'tests/fixtures'/f'nightfall-relay-0.1.0-alpha18-{variant}.tar.gz'
  assert hashlib.sha256(archive.read_bytes()).hexdigest()==checksum,archive
  target=tmp/variant;target.mkdir()
  with tarfile.open(archive) as f:f.extractall(target,filter='data')
  return target/'nightfall-relay-0.1.0-alpha18'
 owner18=historical_alpha18('owner',args.owner18,'99865b72ab4d17bd0befa9649996f175438b82184f13ec69a49050a432000bed')
 other18=historical_alpha18('other',args.other18,'56cdd7aaed555f3e1afa134dabe566109d26fcfbdf26bb5edce881fa3f1a5c9a')
 state=State();roots={'alpha16':alpha16,'old':old,'owner18':owner18,'other18':other18,'new':new};rendered={}
 for key,base in roots.items():
  for route in ['overview','nightfall-relay']:
   rendered[key,route]=subprocess.check_output(uc+[str(R/'tests/render_native_route.uc'),str(base),str(stock),route,'1' if key in ('alpha16','old','owner18') else '0','0'])
 rendered['theme','overview']=subprocess.check_output(uc+[str(R/'tests/render_native_route.uc'),str(new),str(stock),'overview','0','0','nightfall-relay'])
 class Server(BaseHTTPRequestHandler):
  def log_message(self,*a):pass
  def emit(self,data,typ,cache=False,code=200):
   self.send_response(code);self.send_header('Content-Type',typ);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','public, max-age=86400' if cache else 'no-store');self.end_headers();self.wfile.write(data)
  def do_POST(self):
   req=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
   self.emit(json.dumps([state.rpc(r) for r in req] if isinstance(req,list) else state.rpc(req)).encode(),'application/json')
  def do_GET(self):
   u=urlsplit(self.path);q=u.path;state.requests.append(self.path)
   if q in ('/cgi-bin/luci/admin/status/overview','/cgi-bin/luci/admin/status/nightfall-relay'):
    self.emit(rendered['theme' if u.query=='fixture-theme=relay' and state.current=='new' else 'old' if state.legacy_template else state.current,q.rsplit('/',1)[1]],'text/html; charset=utf-8');return
   if q=='/cgi-bin/luci/admin/translations/ru':self.emit(b'window.TR={};','application/javascript');return
   if q=='/cgi-bin/luci/admin/menu':self.emit(json.dumps(menu,ensure_ascii=False).encode(),'application/json');return
   if q.startswith('/luci-static/') and '..' not in q:
    f=roots[state.current]/'payload/www'/q.lstrip('/');f=f if f.is_file() else stock/'www'/q.lstrip('/')
    if f.is_file():
     mime={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.gif':'image/gif','.woff2':'font/woff2'}.get(f.suffix,'application/octet-stream');self.emit(f.read_bytes(),mime,True);return
   self.emit(b'not found','text/plain',code=404)
 server=ThreadingHTTPServer(('127.0.0.1',0),Server);threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_port}/cgi-bin/luci/admin/status/'
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or pw.chromium.executable_path,args=['--no-sandbox','--disable-dev-shm-usage'])
  # Exact historical reproduction: old layout from the immutable alpha16
  # tag, then alpha17 files + fresh RPC version from the real alpha17 tag.
  # Neither old route nor resource keys changed when the TAR was replaced.
  hist=browser.new_context(viewport={'width':1280,'height':916},color_scheme='dark',locale='ru-RU');diag=hist.new_page();state.current='alpha16';diag.goto(base+'overview');diag.locator('.nr-foot').wait_for(timeout=15000)
  assert 'Обзор ретранслятора' in diag.locator('.nr-top').inner_text();assert 'alpha16' in diag.locator('.nr-foot').inner_text()
  state.current='old';after=len(state.requests);diag.goto(base+'nightfall-relay');diag.locator('.nr-foot').wait_for(timeout=15000);diag.locator('.nr-update').get_by_text('0.1.0-alpha17', exact=True).wait_for(timeout=15000)
  assert 'Обзор ретранслятора' in diag.locator('.nr-top').inner_text() and 'alpha16' in diag.locator('.nr-foot').inner_text()
  assert not any('overview.js?' in q or 'dashboard.css' in q for q in state.requests[after:]),state.requests[after:]
  if shots:diag.screenshot(path=str(shots/'diagnosis-alpha16-cache-alpha17-rpc.png'),full_page=True)
  hist.close();print('PASS exact historical alpha16→alpha17: alpha17 from RPC, old alpha16 JS/layout/CSS served only from browser cache')
  # Cold load and three warm-cache upgrades, maintaining the same firmware
  # revision and origin. Both route transitions are exercised. Owner and
  # alternate alpha18 have the same version but different actual assets.
  sizes=[(1280,916,'dark'),(1280,916,'light'),(390,844,'dark'),(390,844,'light'),(320,700,'dark'),(320,700,'light')]
  for predecessor in (['owner18'] if args.measure_owner_only else args.predecessor) or ('cold','old','owner18','other18'):
   for width,height,mode in sizes:
    context=browser.new_context(viewport={'width':width,'height':height},color_scheme=mode,locale='ru-RU');page=context.new_page();errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
    def opened(route):
     page.goto(base+route);page.locator('.nr-map-flow').wait_for(timeout=15000);page.locator('header .nr-nav-mark').wait_for(timeout=10000);page.wait_for_function('window.L.loaded===true')
     page.wait_for_function("document.querySelector('#nr-css')?.sheet != null")
    def fork_contrast():
     return page.locator('.nr-map-fork').evaluate("""el => {
      const color=v=>v.trim().replace('#','').match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
      const lum=c=>c[0]*.2126+c[1]*.7152+c[2]*.0722;
      const st=getComputedStyle(el), a=lum(color(st.getPropertyValue('--map-fork'))), b=lum(color(st.getPropertyValue('--map-bg')));
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
     }""")
    def journal_contrast():
     page.locator('.nr-map-journal .nr-event strong').first.wait_for(timeout=10000)
     return page.locator('.nr-map-journal .nr-event').first.evaluate(r"""row=>{
      const rgba=s=>s.match(/[\d.]+/g).map(Number);
      const lum=rgb=>rgb.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
      const bg=el=>{for(let p=el;p;p=p.parentElement){let s=getComputedStyle(p).backgroundColor;let x=rgba(s);if(x.length===3 || x[3]===1)return s}return getComputedStyle(document.body).backgroundColor};
      return ['strong','time','.nr-min'].map(sel=>{const el=row.querySelector(sel);if(!el)throw Error('Missing journal '+sel);const c=getComputedStyle(el).color,b=bg(el),l=lum(rgba(c)),m=lum(rgba(b));return {selector:sel,fg:c,bg:b,ratio:(Math.max(l,m)+.05)/(Math.min(l,m)+.05)}});
     }""")
    expected='0.1.0-alpha17'   if predecessor=='old' else '0.1.0-alpha18'
    if predecessor!='cold':
     state.current=predecessor;opened('overview')
     assert expected in page.locator('.nr-foot').inner_text()
     oldrev=page.evaluate('L.env.resource_version')
     oldcontrast=fork_contrast() if predecessor=='owner18' else None
     if predecessor=='owner18':print(f'owner18 old journal contrast {width}/{mode}: {journal_contrast()}',flush=True)
     if args.measure_owner_only:context.close();continue
    else:oldrev=None;oldcontrast=None
    state.current='new';i=len(state.requests);opened('nightfall-relay')
    assert v in page.locator('.nr-foot').inner_text()
    assert v in page.locator('#nr-css').get_attribute('href')
    assert any('overview.js?v=nightfall-'+v in q for q in state.requests[i:]),state.requests[i:]
    assert any('dashboard.css?v='+v in q for q in state.requests[i:]),state.requests[i:]
    if oldrev is not None:assert oldrev==page.evaluate('L.env.resource_version')
    assert not any('menu-bootstrap.js?v=nightfall-' in q for q in state.requests)
    def check_owner_design():
     assert page.locator('#nr-css').count()==1
     assert page.locator('#nr-css').get_attribute('data-relay-ui')==v
     assert page.locator('.nr').get_attribute('data-relay-ui')==v
     assert fork_contrast()>=3.0
     if oldcontrast is not None:assert fork_contrast()>oldcontrast
     assert page.locator('.nr-map-fork').evaluate("(el)=>getComputedStyle(el).borderBottomWidth")=='2px'
     assert page.locator('.nr-linkdots').first.evaluate("(el)=>getComputedStyle(el).backgroundImage").count('2px')>=1
     assert page.locator('.nr-map-node.router > .nr-min').inner_text()=='SSID: Дом · 5 ГГц'
     assert page.locator('.nr-overview-lower > .nr-graph').count()==1
     assert page.locator('.nr-overview-lower > .nr-map-journal').count()==1
     assert page.locator('.nr-secondary-grid').count()==1
     assert page.locator('.nr-map-node.router > strong').inner_text()=='Основной роутер'
     assert 'Дом · 5 ГГц' in page.locator('.nr-map-node.router > .nr-min').inner_text()
     assert page.locator('.nr-map-bands .nr-map-band').count()==2
     assert page.locator('.nr-root, .nr').count()>0
     assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
     # Check responsive arrangement; desktop lower panels are alongside one
     # another and narrow widths stack exactly as in the accepted owner UI.
     a=page.locator('.nr-overview-lower > .nr-graph').bounding_box();b=page.locator('.nr-overview-lower > .nr-map-journal').bounding_box()
     if width>=1000:assert abs(a['y']-b['y'])<4 and b['x']>a['x']+a['width']-4,(a,b)
     else:assert b['y']>=a['y']+a['height']-4,(a,b)
     assert not errors,errors
     contrast=journal_contrast();assert all(x['ratio']>=4.5 for x in contrast),contrast
    def check_section_dialogs(route,capture=False):
     sections={'resources':('Ресурсы',('Процессор','Память','Температура','Хранилище')),
               'lan':('Локальная сеть',('IPv4','IPv6','Шлюз LAN (IPv4)','DHCPv4')),
               'leds':('Светодиоды',('Ночной режим светодиодов','Сохранить','Выключить ночной режим'))}
     # Native keyboard-operable buttons rather than an inline details grid.
     assert page.locator('.nr-secondary-grid .nfr-section-trigger').count()==3
     scroll_cases=[]
     for key,(title,expected_text) in sections.items():
      trigger=page.locator(f'.nfr-section-trigger[data-section="{key}"]')
      assert trigger.count()==1 and trigger.evaluate('el=>el.tagName')=='BUTTON'
      assert trigger.get_attribute('aria-haspopup')=='dialog'
      trigger.scroll_into_view_if_needed()
      trigger.focus()
      trigger.press('Enter')
      dialog=page.get_by_role('dialog',name=title,exact=True)
      dialog.wait_for(timeout=10000)
      assert page.locator('dialog[open]').count()==1
      assert dialog.evaluate('el=>el.contains(document.activeElement)')
      assert dialog.locator('#nr-dialog-title').inner_text()==title
      for label in expected_text:assert label.casefold() in dialog.inner_text().casefold(),(route,key,label,dialog.inner_text())
      close=dialog.get_by_role('button',name='Закрыть окно',exact=True)
      assert close.is_visible()
      assert dialog.evaluate("""el=>{const r=el.getBoundingClientRect();return r.left>=-1 && r.top>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 && el.scrollWidth<=el.clientWidth+1}""")
      # No horizontal clipping; if dialog has long content, a wheel event
      # inside it scrolls that content (not the whole dashboard underneath).
      # Preserve the actual dialog from the native UI: no style injection.
      if capture and ((key=='leds' and width==1280 and mode=='dark') or (key=='resources' and width==390 and mode=='light')):
       if shots:page.screenshot(path=str(shots/f'relay-{width}-{mode}-{key}-details.png'),animations='disabled')
       if args.gallery:page.screenshot(path=str(args.gallery/f'{key}-{v.split("-")[-1]}-{mode}.png'),animations='disabled')
      overflow=dialog.evaluate("""el=>[el,...el.querySelectorAll('*')].map((n,i)=>({i,excess:n.scrollHeight-n.clientHeight,style:getComputedStyle(n).overflowY,client:n.clientHeight})).filter(o=>o.excess>4 && o.client>20 && /auto|scroll/.test(o.style)).sort((a,b)=>b.excess-a.excess)[0]||null""")
      if overflow:
       scroll_cases.append(key);background=page.evaluate('window.scrollY')
       target=dialog if overflow['i']==0 else dialog.locator('*').nth(overflow['i']-1)
       box=target.bounding_box()
       assert box, (route,key,overflow)
       page.mouse.move(max(box['x']+1,min(box['x']+box['width']/2,width-2)),max(box['y']+1,min(box['y']+box['height']/2,height-2)))
       page.mouse.wheel(0,min(400,overflow['excess']))
       assert target.evaluate('el=>new Promise(resolve=>{let attempts=0;const timer=setInterval(()=>{if(el.scrollTop>0||++attempts>30){clearInterval(timer);resolve(el.scrollTop>0)}},30)})'),(route,key,overflow)
       assert abs(page.evaluate('window.scrollY')-background)<=1,(route,key)
       assert close.evaluate("el=>{const r=el.getBoundingClientRect();return r.top>=-1&&r.bottom<=innerHeight+1}"),(route,key,'Close button must remain accessible while scrolled')
      # A detail that is rebuilt by the poll must not lose keyboard focus.
      # Use the actual snapshot interval, not a mock call into the UI.
      if key=='lan' and predecessor=='owner18' and width==1280 and mode=='dark':
       hint=dialog.locator('.nr-hint > summary').first
       oldfoot=page.locator('.nr-foot').inner_text();hint.focus();hint.press('Enter')
       expect(hint).to_be_focused();expect(dialog.locator('.nr-hint[open]')).to_have_count(1)
       page.wait_for_function("old=>document.querySelector('.nr-foot').innerText!==old",arg=oldfoot,timeout=10000)
       expect(hint).to_be_focused();expect(dialog.locator('.nr-hint[open]')).to_have_count(1)
       print(f'PASS LAN focus/open hint survived actual polling on {route}',flush=True)
      # Tab and reverse Tab remain in the modal, including the night schedule
      # controls; no focus escape to the dashboard around it.
      for k in ('Tab','Tab','Shift+Tab','Shift+Tab'):
       page.keyboard.press(k);assert dialog.evaluate('el=>el.contains(document.activeElement)'),(route,key,k)
      if key=='lan':close.click()
      else:page.keyboard.press('Escape')
      expect(dialog).not_to_be_visible();expect(page.locator('dialog[open]')).to_have_count(0)
      expect(trigger).to_be_focused()
      assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
     if width==320:assert 'resources' in scroll_cases,(route,scroll_cases)
     page.evaluate('window.scrollTo(0,0)')
     print(f'PASS sections {route} {width} {mode}: 3 modal buttons, actual contents, scroll={scroll_cases}, keyboard trap and restored focus',flush=True)
    check_owner_design()
    check_section_dialogs('nightfall-relay')
    opened('overview');check_owner_design()
    if predecessor=='owner18':print(f'{v} journal contrast {width}/{mode}: {journal_contrast()}',flush=True)
    if predecessor=='owner18' and shots:
     # Wait for an actual second snapshot so directional traffic is live;
     # screenshot animations remain real, not supplied by a separate viewer.
     page.locator('.nr-map-flow.flow-rx.flow-tx').wait_for(timeout=12000)
     page.screenshot(path=str(shots/f'relay-{width}-{mode}.png'),animations='allow')
     if width<400:page.screenshot(path=str(shots/f'relay-{width}-{mode}-full.png'),full_page=True,animations='allow')
     if args.gallery and width in (1280,390):
      page.screenshot(path=str(args.gallery/f'{"overview" if width==1280 else "mobile"}-{v.split("-")[-1]}-{mode}.png'),full_page=width==1280,animations='allow')
    check_section_dialogs('overview',capture=predecessor=='owner18')
    page.locator('.nr-map-flow').click();dialog=page.get_by_role('dialog');dialog.wait_for()
    modal=dialog.locator('.nr-modal-map')
    assert 'Основной роутер' in modal.inner_text() and 'Дом · 5 ГГц' in modal.inner_text(),modal.inner_text()
    assert modal.locator('.nr-modal-wire').is_visible()
    assert modal.locator(':scope > div:first-child > strong').inner_text()=='Основной роутер'
    assert modal.locator('.nr-uplink-network').inner_text()=='SSID: Дом · 5 ГГц'
    assert modal.locator('.nr-modal-wire').evaluate("(el)=>getComputedStyle(el).borderTopWidth")=='2px'
    assert modal.locator('.nr-modal-wire').evaluate("(el)=>getComputedStyle(el).borderBottomWidth")=='2px'
    if predecessor=='owner18' and shots:
     page.screenshot(path=str(shots/f'relay-{width}-{mode}-WDS-details.png'),animations='disabled')
     if args.gallery and width==390:page.screenshot(path=str(args.gallery/f'wds-{v.split("-")[-1]}-{mode}.png'),animations='disabled')
    page.keyboard.press('Escape');assert dialog.count()==0 or not dialog.is_visible()
    if predecessor=='owner18' and shots and width==390:
     if page.locator('.nr-wifi-section').get_attribute('open') is None: page.locator('.nr-wifi-section > summary').click()
     page.get_by_role('button',name='Подробнее: Планшет',exact=True).first.click();page.get_by_role('dialog').wait_for()
     page.screenshot(path=str(shots/f'relay-{width}-{mode}-client-details.png'),animations='disabled')
     if args.gallery:page.screenshot(path=str(args.gallery/f'modal-{v.split("-")[-1]}-{mode}.png'),animations='disabled')
     page.keyboard.press('Escape')
    assert not errors,errors
    context.close();print(f'PASS {predecessor} → {v}, {width} {mode}: both native routes, owner design, fresh JS/CSS, responsive, WDS dialog',flush=True)
  # Simulate the remaining mixed-assets class: an old style/link already
  # occupies #nr-css when the new native module starts. It must not be trusted
  # merely because its element ID matches. Seed old stylesheet + loader cache.
  for stale_tag in ('style','link'):
   context=browser.new_context(viewport={'width':1280,'height':916},color_scheme='dark',locale='ru-RU');page=context.new_page()
   state.current='owner18';page.goto(base+'overview');page.locator('.nr-map-flow').wait_for(timeout=15000)
   stale_url=page.locator('#nr-css').evaluate('el=>el.href')
   args_inject={'tag':stale_tag,'url':stale_url}
   page.add_init_script(script="const old = "+json.dumps(args_inject)+"""; document.addEventListener('DOMContentLoaded',()=>{
    const el=document.createElement(old.tag);el.id='nr-css';el.dataset.relayUi='0.1.0-alpha18';
    if(old.tag==='link'){el.rel='stylesheet';el.href=old.url}else{el.textContent='.nr-map-fork{border-width:99px!important}'}
    if(!document.getElementById('nr-css')){document.head.append(el);window.mixedFixtureInjected=true}
   },{once:true})""")
   state.current='new';page.goto(base+'nightfall-relay');page.locator('.nr-map-flow').wait_for(timeout=15000)
   page.wait_for_function("document.querySelector('#nr-css')?.sheet != null")
   assert page.evaluate('window.mixedFixtureInjected') is True
   assert page.locator('#nr-css').count()==1 and page.locator('#nr-css').evaluate('el=>el.tagName')=='LINK'
   assert page.locator('#nr-css').get_attribute('data-relay-ui')==v and v in page.locator('#nr-css').get_attribute('href')
   assert page.locator('.nr-map-fork').evaluate('el=>getComputedStyle(el).borderBottomWidth')=='2px'
   assert page.locator('.nr').get_attribute('data-relay-ui')==v
   context.close();print(f'PASS mixed cache: stale {stale_tag} replaced by current release CSS',flush=True)
  # Optional theme is a real second native LuCI header/footer path, too.
  context=browser.new_context(viewport={'width':1280,'height':916},color_scheme='dark',locale='ru-RU');page=context.new_page();errors=[];page.on('pageerror',lambda e: errors.append(str(e)));state.current='new'
  page.goto(base+'overview?fixture-theme=relay');page.locator('.nr-map-flow').wait_for(timeout=15000);page.locator('header .nr-nav-mark').wait_for(timeout=10000);page.wait_for_function('window.L.loaded===true')
  assert v in page.locator('.nr-foot').inner_text() and v in page.locator('#nr-css').get_attribute('href')
  assert page.locator('link[href*="nightfall-relay/cascade.css"]').count()==1
  assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth') and not errors,errors
  context.close();print('PASS: native Nightfall Relay global theme entrypoint + stock Bootstrap fallback imports')
  browser.close()
 server.shutdown();server.server_close()
