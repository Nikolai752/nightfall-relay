#!/usr/bin/env python3
"""Exercise the shipped ucode routes and untouched stock LuCI loader + shell in
Chromium. Only device/RPC/menu data are synthetic. The loopback HTTP server
intentionally serves cacheable assets, simulating a TAR upgrade with unchanged
OpenWrt package resource version. No router, internet, or live credentials.
"""
import argparse, copy, io, json, os, subprocess, tarfile, tempfile, threading, time
from pathlib import Path
from urllib.parse import urlsplit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright
from test_snapshot import fixture, run

R=Path(__file__).resolve().parents[1]
v=(R/'VERSION').read_text().strip()
p=argparse.ArgumentParser();p.add_argument('stock',type=Path);p.add_argument('--shots',type=Path);args=p.parse_args()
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
   d=dict(version=1,state='ok',now=now,samples=rows,radios=[dict(phy=j,mhz=a['mhz'],noise=-94,busy=18+j*7) for j,a in enumerate(aps)],complete=True,truncated=False,events=[dict(epoch=now-80,previousEpoch=now-110,type='join',mac=aps[1]['clients'][1]['mac']),dict(epoch=now-140,previousEpoch=now-170,type='wds-up'),dict(epoch=now-170,previousEpoch=now-200,type='wds-down')])
  elif obj=='nightfall.relay.update' and meth=='status':d=dict(state='current',current={'alpha16':'0.1.0-alpha16','old':'0.1.0-alpha17','new':v}[self.current],configured=True,canUpdate=True,checked=int(time.time()))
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
 with tarfile.open(R/'dist'/f'nightfall-relay-{v}.tar.gz') as f:f.extractall(tmp,filter='data')
 new=tmp/f'nightfall-relay-{v}'
 state=State();roots={'alpha16':alpha16,'old':old,'new':new};rendered={}
 for key,base in roots.items():
  for route in ['overview','nightfall-relay']:
   rendered[key,route]=subprocess.check_output(uc+[str(R/'tests/render_native_route.uc'),str(base),str(stock),route,'0' if key=='new' else '1','0'])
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
  sizes=[(1280,916,'dark'),(1280,916,'light'),(390,844,'light'),(320,700,'dark')]
  if shots:sizes += [(390,844,'dark'),(320,700,'light')]
  for width,height,mode in sizes:
   context=browser.new_context(viewport={'width':width,'height':height},color_scheme=mode,locale='ru-RU');page=context.new_page();errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
   def opened(route):
    page.goto(base+route);page.locator('.nr-map-flow').wait_for(timeout=15000);page.locator('header .nr-nav-mark').wait_for(timeout=10000);page.wait_for_function('window.L.loaded===true');page.wait_for_timeout(1200)
   # Prime the actual browser cache with alpha17, then serve alpha18 without
   # changing the firmware revision or clearing caches/browser storage.
   state.current='old';opened('overview');assert 'alpha17' in page.locator('.nr-foot').inner_text();assert 'alpha17' not in page.locator('#nr-css').get_attribute('href')
   oldrev=page.evaluate('L.env.resource_version');state.current='new';state.legacy_template=True
   # Simulate the old, unchanged template during an otherwise successful TAR
   # update. Fresh RPC reports the new version, but the cached view stays old.
   i=len(state.requests);opened('nightfall-relay')
   assert 'alpha17' in page.locator('.nr-foot').inner_text(),state.requests[i:]
   assert not any('overview.js?' in q for q in state.requests[i:]),state.requests[i:]
   assert 'alpha17' not in page.locator('#nr-css').get_attribute('href')
   assert not any('dashboard.css' in q for q in state.requests[i:]),state.requests[i:]
   state.legacy_template=False;i=len(state.requests);opened('overview')
   assert v in page.locator('.nr-foot').inner_text();assert v in page.locator('#nr-css').get_attribute('href')
   assert any('overview.js?v=nightfall-'+v in q for q in state.requests[i:]),state.requests[i:]
   assert any('dashboard.css?v='+v in q for q in state.requests[i:]),state.requests[i:]
   assert oldrev==page.evaluate('L.env.resource_version')
   assert not any('menu-bootstrap.js?v=nightfall-' in q for q in state.requests)
   assert page.locator('#nr-css').count()==1
   assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
   assert not errors,errors
   if shots:
    page.screenshot(path=str(shots/f'relay-{width}-{mode}.png'),animations='allow')
    if width<400: page.screenshot(path=str(shots/f'relay-{width}-{mode}-full.png'),animations='allow',full_page=True)
    if width==1280 and mode=='dark':
     page.get_by_role('button',name='Подробнее',exact=True).first.click();page.get_by_role('dialog').wait_for();page.wait_for_timeout(300);page.screenshot(path=str(shots/'relay-WDS-details.png'));page.keyboard.press('Escape')
    if width==390:
     page.get_by_role('button',name='Подробнее',exact=True).first.click();page.get_by_role('dialog').wait_for();page.wait_for_timeout(300);page.screenshot(path=str(shots/f'relay-390-{mode}-WDS-details.png'));page.keyboard.press('Escape')
   opened('nightfall-relay');assert v in page.locator('.nr-foot').inner_text() and oldrev==page.evaluate('L.env.resource_version');assert not errors,errors
   context.close();print(f'PASS {width} {mode}: native ucode + LuCI loader, same-origin upgrade with warm cache, both routes, no duplicated CSS or changed stock revision')
  # Optional theme is a real second native LuCI header/footer path, too.
  context=browser.new_context(viewport={'width':1280,'height':916},color_scheme='dark',locale='ru-RU');page=context.new_page();errors=[];page.on('pageerror',lambda e: errors.append(str(e)));state.current='new'
  page.goto(base+'overview?fixture-theme=relay');page.locator('.nr-map-flow').wait_for(timeout=15000);page.locator('header .nr-nav-mark').wait_for(timeout=10000);page.wait_for_function('window.L.loaded===true')
  assert v in page.locator('.nr-foot').inner_text() and v in page.locator('#nr-css').get_attribute('href')
  assert page.locator('link[href*="nightfall-relay/cascade.css"]').count()==1
  assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth') and not errors,errors
  context.close();print('PASS: native Nightfall Relay global theme entrypoint + stock Bootstrap fallback imports')
  browser.close()
 server.shutdown();server.server_close()
