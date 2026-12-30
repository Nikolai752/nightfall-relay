#!/usr/bin/env python3
"""Exercise the shipped ucode routes and untouched stock LuCI loader + shell in
Chromium. Only device/RPC/menu data are synthetic. The loopback HTTP server
intentionally serves cacheable assets, simulating a TAR upgrade with unchanged
OpenWrt package resource version. No router, internet, or live credentials.
"""
import argparse, copy, hashlib, io, json, os, re, subprocess, tarfile, tempfile, threading, time
from pathlib import Path
from urllib.parse import urlsplit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect
from test_snapshot import fixture, run

R=Path(__file__).resolve().parents[1]
# Cache keys can change independently of the active release; historical alpha22-r2
# below remains an independent warm-cache fixture with its exact old revision.
v=(R/'VERSION').read_text().strip();ui_revision=re.search(r"const uiRevision='([^']+)'",(R/'src/ui/70-updates.js').read_text()).group(1)
def asset_requested(urls,filename,revision):
 return any(urlsplit(q).path.endswith('/'+filename) and urlsplit(q).query=='v='+revision for q in urls)
p=argparse.ArgumentParser();p.add_argument('stock',type=Path);p.add_argument('--shots',type=Path);p.add_argument('--owner18',type=Path,help='Override pinned owner alpha18 fixture with prevalidated extracted directory');p.add_argument('--other18',type=Path,help='Override pinned alternate alpha18 fixture with prevalidated extracted directory');p.add_argument('--gallery',type=Path);p.add_argument('--measure-owner-only',action='store_true',help='Measure baseline event contrast only');p.add_argument('--predecessor',choices=['cold','old','owner18','other18','from19','from20','from21','from22','from22r2'],action='append');p.add_argument('--map-only',action='store_true',help='Run the live branch scenario and skip the five-source browser matrix');p.add_argument('--new-checkout',action='store_true',help='Use checkout rather than packed release during development');args=p.parse_args()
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
sample['network'].update(gateway4='192.0.2.1',dhcp='disabled',leases4=None);sample['leds']='good';sample['ledNight']='23 7';sample['ledDetail']='111011011110';sample['system']['routerTime']='09:36'
aps=[]
for j,(mhz,channel,n) in enumerate([(2412,1,3),(5180,36,5)]):
 clients=[dict(mac=f'02:00:00:00:{j:02x}:{i+1:02x}',name=['Датчик','Телефон','Планшет','Ноутбук','Телевизор'][i],ip=f'192.0.2.{10+5*j+i}',signal=-63+i,rxPhy=72.2+i*60,txPhy=65+i*60,seconds=2600+i*300) for i in range(n)]
 aps.append(dict(ifname=f'phy{j}-ap0',bssid=f'02:00:00:cd:aa:{j+1:02x}',phy=j,ssid='Дом',mhz=mhz,channel=channel,stationsOk=True,limited=False,width=20 if j==0 else 80,clients=clients))
sample['aps']=aps
# Gallery uses neutral synthetic examples of all three name origins. The
# fixture remains the fixed TEST-NET / locally administered MAC dataset.
# No user records, screenshots or router connection are used.
if args.gallery:
 sample['network'].update(dhcp='disabled',leases4=None)
 sample['system'].update(routerTime='22:41',historyBytes=44*1024,historyLimitBytes=768*1024)
 gallery_names={}
 for j,a in enumerate(aps):
  for i,c in enumerate(a['clients']):
   if not (j==1 and i==3):gallery_names[c['mac']]=c['name']
   c['ip']=None
   c['name']=None # RE DHCP disabled; only manual/confirmed remote cache can label it

class State:
 def __init__(self):self.current='old';self.legacy_template=False;self.n=0;self.requests=[];self.manual={};self.upstream={};self.empty_band=None;self.name_writes=0;self.branch03=False;self.link_down=False
 def rpc(self,req):
  obj,meth=req.get('params',[None,None,None])[:3][1:3] if req.get('method')=='call' else (None,None)
  if obj=='nightfall.relay' and meth=='snapshot':
   self.n+=1;d=copy.deepcopy(sample);j=self.n;d['links'][0]['rxBytes']+=j*7210000;d['links'][0]['txBytes']+=j*1300000;d['system']['uptime']+=5*j;d['system']['cpuTotal']+=j*300;d['system']['cpuIdle']+=j*273
   if self.current=='new':
    for ap in d['aps']:
     for i,c in enumerate(ap['clients']):
      c['rxBytes']=(10+i)*17000+j*(19000+300*i);c['txBytes']=(8+i)*39000+j*(31000+900*i);c['seconds']+=j*5
    if self.branch03:d['aps'][0]['clients']=[];d['aps'][1]['clients']=d['aps'][1]['clients'][:3]
    if self.link_down:d['links'][0].update(status='down',bssid=None)
   if self.current=='new' and self.empty_band is not None:d['aps'][self.empty_band]['clients']=[]
  elif obj=='nightfall.relay.names' and meth in ('list','set'):
   if meth=='set':
    arg=req['params'][3];self.name_writes+=1
    if arg['name']:self.manual[arg['mac']]=arg['name']
    else:self.manual.pop(arg['mac'],None)
   if args.gallery and self.current=='new':
    local={aps[j]['clients'][0]['mac'] for j in range(len(aps))}
    self.manual.update({mac:name for mac,name in gallery_names.items() if mac in local})
    self.upstream.update({mac:{'dhcp':{'name':name,'expires':int(time.time())+284}} for mac,name in gallery_names.items() if mac not in local})
   d=dict(ok=True,now=int(time.time()),manual=dict(self.manual),upstream=self.upstream)
  elif obj=='nightfall.relay' and meth in ('history','clientHistory'):
   now=int(time.time());delta=[-61,-62,-63,-64,-63,-61,-59,-58,-60,-62,-59,-61];peer=link['ifname']+'|'+link['bssid']+'|5180'
   rows=[dict(epoch=now-(120-i)*30,uptime=12300+i*30,id=peer,ifname=link['ifname'],bssid=link['bssid'],freq=5180,gap=i==0,signal=delta[i%len(delta)],noise=-95,snr=34,rxPhy=648.5-(i%4)*72.1,txPhy=432.3+(i%4)*72.1,state='up',ping='ok',latency=.5+(i%8)*.1,gateway='192.0.2.1') for i in range(121)]
   if meth=='history':
    for i,row in enumerate(rows):
     row.update(rx=1.5+(i%13)*.45+(i%7)*.7,tx=.3+(i%9)*.14)
   if meth=='clientHistory':
    arg=req['params'][3];m=arg['mac'];target=next((ap for ap in aps if any(c['mac']==m for c in ap['clients'])),aps[1]);cur=target['mhz'];other=2412 if cur==5180 else 5180
    for i,row in enumerate(rows):
     freq=other if i<40 else cur;iface='phy0-ap0' if freq==2412 else 'phy1-ap0';row.update(id=iface+'|'+m+'|'+str(freq),ifname=iface,freq=freq,gap=i in (0,40,70,71),reason='normal')
     if i==70:row.update(id=None,freq=None,signal=None,rxPhy=None,txPhy=None)
   d=dict(version=1,state='ok',now=now,samples=rows,radios=[dict(phy=j,mhz=a['mhz'],noise=-94,busy=18+j*7) for j,a in enumerate(aps)],complete=True,truncated=False,events=[dict(epoch=now-80,previousEpoch=now-110,type='join',mac=aps[1]['clients'][1]['mac'],to=5180),dict(epoch=now-140,previousEpoch=now-170,type='wds-up'),dict(epoch=now-170,previousEpoch=now-200,type='wds-down')])
  elif obj=='nightfall.relay.update' and meth=='status':d=dict(state='current',current={'alpha16':'0.1.0-alpha16','old':'0.1.0-alpha17','owner18':'0.1.0-alpha18','other18':'0.1.0-alpha18','from19':'0.1.0-alpha19','from20':'0.1.0-alpha20','from21':'0.1.0-alpha21','from22':'0.1.0-alpha22','from22r2':'0.1.0-alpha22','new':v}[self.current],configured=True,canUpdate=True,checked=int(time.time()))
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
 from19=tmp/'from19';from19.mkdir()
 src=subprocess.check_output(['git','archive','f4d3cebfda08c6cec9c9ac711323e648bf1dfc61','payload'],cwd=R)
 with tarfile.open(fileobj=io.BytesIO(src)) as f:f.extractall(from19,filter='data')
 from20=tmp/'from20';from20.mkdir()
 if os.environ.get('RELAY_ALPHA20_FIXTURE'):
  archive=Path(os.environ['RELAY_ALPHA20_FIXTURE']);assert hashlib.sha256(archive.read_bytes()).hexdigest()=='db6dd9aee443872a47e3b5c50d6d5debc650f4d39f704cae760dd12953db22b5'
  with tarfile.open(archive) as f:f.extractall(from20,filter='data')
  from20=from20/'nightfall-relay-0.1.0-alpha20'
 else:
  src=subprocess.check_output(['git','archive','df4104638df241b6d5ceb2ba426604092f7b7a9c','payload'],cwd=R)
  with tarfile.open(fileobj=io.BytesIO(src)) as f:f.extractall(from20,filter='data')
 from21=tmp/'from21';from21.mkdir()
 src=subprocess.check_output(['git','archive','19a8655582117d51b752f76d7cc7fa6f4f805c1b','payload'],cwd=R)
 with tarfile.open(fileobj=io.BytesIO(src)) as f:f.extractall(from21,filter='data')
 from22=tmp/'from22';from22.mkdir()
 src=subprocess.check_output(['git','archive','0f7c5b58e2874032586e80f1396ff2cfc11ce7b5','payload'],cwd=R)
 with tarfile.open(fileobj=io.BytesIO(src)) as f:f.extractall(from22,filter='data')
 from22r2=tmp/'from22r2';from22r2.mkdir()
 src=subprocess.check_output(['git','archive','7c1dc9b34104e6d848de626af0d205840010ee56','payload'],cwd=R)
 with tarfile.open(fileobj=io.BytesIO(src)) as f:f.extractall(from22r2,filter='data')
 state=State();roots={'alpha16':alpha16,'old':old,'owner18':owner18,'other18':other18,'from19':from19,'from20':from20,'from21':from21,'from22':from22,'from22r2':from22r2,'new':new};rendered={}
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
  # Cold load and four warm-cache upgrades, maintaining the same firmware
  # revision and origin. Both route transitions are exercised. Owner and
  # alternate alpha18 have the same version but different actual assets.
  sizes=[(1280,916,'dark'),(1280,916,'light'),(390,844,'dark'),(390,844,'light'),(320,700,'dark'),(320,700,'light')]
  for predecessor in ([] if args.map_only else ((['owner18'] if args.measure_owner_only else args.predecessor) or ('cold','old','owner18','other18','from19','from20','from21','from22','from22r2'))):
   for width,height,mode in sizes:
    context=browser.new_context(viewport={'width':width,'height':height},color_scheme=mode,locale='ru-RU');page=context.new_page();errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
    def opened(route):
     page.goto(base+route);page.locator('.nr-map-flow').wait_for(timeout=15000);page.locator('header .nr-nav-mark').wait_for(timeout=10000);page.wait_for_function('window.L.loaded===true')
     page.wait_for_function("document.querySelector('#nr-css')?.sheet != null")
    def fork_contrast():
     target=page.locator('.nr-map-branches') if page.locator('.nr-map-branches').count() else page.locator('.nr-map-fork')
     return target.evaluate("""el => {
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
    expected={'old':'0.1.0-alpha17','from19':'0.1.0-alpha19','from20':'0.1.0-alpha20','from21':'0.1.0-alpha21','from22':'0.1.0-alpha22','from22r2':'0.1.0-alpha22'}.get(predecessor,'0.1.0-alpha18')
    if predecessor!='cold':
     state.current=predecessor;opened('overview')
     assert expected in page.locator('.nr-foot').inner_text()
     if predecessor in ('from22','from22r2'):
      old_version='0.1.0-alpha22'
      old_ui=old_version+'-r2' if predecessor=='from22r2' else old_version
      assert page.locator('.nr').get_attribute('data-relay-ui')==old_version
      assert page.locator('.nr').get_attribute('data-relay-ui-revision')==(old_ui if predecessor=='from22r2' else None)
      assert asset_requested([page.locator('#nr-css').get_attribute('href')],'dashboard.css',old_ui)
      assert asset_requested(page.evaluate("performance.getEntriesByType('resource').map(e=>e.name)"),'overview.js','nightfall-'+old_ui)
      opened('nightfall-relay');assert page.locator('.nr').get_attribute('data-relay-ui')==old_version
      assert asset_requested(page.evaluate("performance.getEntriesByType('resource').map(e=>e.name)"),'overview.js','nightfall-'+old_ui)
     oldrev=page.evaluate('L.env.resource_version')
     oldcontrast=fork_contrast() if predecessor=='owner18' else None
     if predecessor=='owner18':print(f'owner18 old journal contrast {width}/{mode}: {journal_contrast()}',flush=True)
     if args.measure_owner_only:context.close();continue
    else:oldrev=None;oldcontrast=None
    state.current='new';i=len(state.requests);opened('nightfall-relay')
    assert v in page.locator('.nr-foot').inner_text()
    assert asset_requested([page.locator('#nr-css').get_attribute('href')],'dashboard.css',ui_revision)
    assert asset_requested(state.requests[i:],'overview.js','nightfall-'+ui_revision),state.requests[i:]
    assert asset_requested(state.requests[i:],'dashboard.css',ui_revision),state.requests[i:]
    if oldrev is not None:assert oldrev==page.evaluate('L.env.resource_version')
    assert not any('menu-bootstrap.js?v=nightfall-' in q for q in state.requests)
    def check_owner_design():
     assert page.locator('#nr-css').count()==1
     assert page.locator('#nr-css').get_attribute('data-relay-ui')==ui_revision
     assert page.locator('.nr').get_attribute('data-relay-ui')==v
     assert page.locator('.nr').get_attribute('data-relay-ui-revision')==ui_revision
     urls=page.evaluate("performance.getEntriesByType('resource').map(e=>e.name)")
     assert asset_requested(urls,'overview.js','nightfall-'+ui_revision),urls
     assert asset_requested(urls,'dashboard.css',ui_revision),urls
     assert fork_contrast()>=3.0
     if oldcontrast is not None:assert fork_contrast()>oldcontrast
     assert page.locator('.nr-branch-line').first.evaluate('el=>parseFloat(getComputedStyle(el).strokeWidth)')>=1.75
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
     if width>=1000:
      plot=page.locator('.nr-graph .nr-plot').bounding_box()
      foot=page.locator('.nr-graph .nr-chart-foot').bounding_box()
      assert plot['height']>=179 and a['y']+a['height']-foot['y']-foot['height']<50,(a,plot,foot)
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
    def check_band_dialogs(route,capture=False):
     # Use the deployed map button, not a feature-only fixture or a JS method.
     # A true modal must not jump to or expand the underlying client section.
     for index,(band_key,label,want) in enumerate([('2.4','2,4 ГГц',3),('5','5 ГГц',5)]):
      button=page.locator('button[data-map-band="'+band_key+'"]');button.scroll_into_view_if_needed();button.focus()
      before=page.locator('.nr-wifi-section').get_attribute('open');scroll=page.evaluate('scrollY')
      assert button.get_attribute('aria-haspopup')=='dialog'
      button.press('Enter')
      dialog=page.locator('#nr-detail-dialog[open]');title=dialog.locator('#nr-dialog-title')
      expect(title).to_have_text('Клиенты · '+label)
      expect(page.locator('dialog[open]')).to_have_count(1)
      assert page.locator('.nr-wifi-section').get_attribute('open')==before
      assert abs(page.evaluate('scrollY')-scroll)<3,(route,band_key,'jump into lower list')
      rows=dialog.locator('.nr-band-modal-list button[data-detail]')
      expect(rows).to_have_count(want)
      # A single page has no inert navigation, and the fifth client fits
      # on a 390x844 phone (regression reported from the first screenshot).
      expect(dialog.locator('.nr-band-modal-pager')).not_to_be_visible()
      if width>=390:
       assert rows.last.evaluate("""el=>{const r=el.getBoundingClientRect(),list=el.closest('.nr-band-modal-list').getBoundingClientRect(),shell=el.closest('dialog').getBoundingClientRect();return r.top>=Math.max(list.top,shell.top)-2&&r.bottom<=Math.min(list.bottom,shell.bottom,innerHeight)+2}"""),(route,band_key,width,'last row cut off')
      assert all(x.startswith('client|phy'+str(index)+'-ap0|') for x in rows.evaluate_all("els=>els.map(e=>e.dataset.detail)"))
      assert dialog.evaluate("el=>{const r=el.getBoundingClientRect();return r.left>=-1 && r.top>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 && el.scrollWidth<=el.clientWidth+1}")
      if capture and band_key=='5' and width==390 and shots:
       page.screenshot(path=str(shots/f'relay-{width}-{mode}-clients.png'),animations='disabled')
       if args.gallery:page.screenshot(path=str(args.gallery/f'clients-{v.split("-")[-1]}-{mode}.png'),animations='disabled')
      # Inside this modal, client details replace (not nest) the current view.
      key=rows.first.get_attribute('data-detail');rows.first.press('Enter');expect(page.locator('dialog[open]')).to_have_count(1)
      back=dialog.get_by_role('button',name='Назад к списку',exact=True);expect(back).to_be_visible()
      assert not dialog.locator('.nr-band-modal-list').count()
      expect(dialog.locator('.nr-name-provenance')).to_be_visible()
      dialog.get_by_role('button',name='1 час',exact=True).click();expect(dialog.locator('.nr-client-timeline .nr-timeline-cell')).to_have_count(121)
      expect(dialog.locator('.nr-timeline-events li')).to_have_count(1);expect(dialog.locator('.nr-timeline-cell.unknown')).not_to_have_count(0)
      for label2,count2 in [('5 мин',11),('15 мин',31)]:
       dialog.get_by_role('button',name=label2,exact=True).click();expect(dialog.locator('.nr-client-timeline .nr-timeline-cell')).to_have_count(count2)
      back.press('Enter')
      expect(title).to_have_text('Клиенты · '+label)
      expect(dialog.locator('button[data-detail="'+key+'"]')).to_be_focused()
      if route=='overview' and band_key=='5' and predecessor=='from19' and width==390 and mode=='dark':
       # Real native poll after an AP emptied, without closing/reopening it.
       try:
        state.empty_band=index
        expect(dialog.get_by_text('Нет подключённых клиентов',exact=True)).to_be_visible(timeout=12000)
        expect(rows).to_have_count(0)
        expect(page.locator('dialog[open]')).to_have_count(1)
       finally:state.empty_band=None
       expect(rows).to_have_count(want,timeout=12000)
      if band_key=='5':dialog.get_by_role('button',name='Закрыть окно',exact=True).click()
      else:page.keyboard.press('Escape')
      expect(page.locator('dialog[open]')).to_have_count(0)
      expect(button).to_be_focused()
      assert page.locator('.nr-wifi-section').get_attribute('open')==before
     page.evaluate('window.scrollTo(0,0)')
    check_owner_design()
    def check_observability():
     journal=page.locator('.nr-map-journal');expect(journal.locator('.nr-event-stats')).to_be_visible();expect(journal.locator('.nr-event.join')).to_be_visible()
     journal.locator('button[data-filter="wds"]').click();expect(journal.locator('.nr-event.join')).to_have_count(0);expect(journal.locator('.nr-event.wds-down')).to_be_visible()
     journal.locator('button[data-filter="clients"]').click();expect(journal.locator('.nr-event.wds-down')).to_have_count(0);expect(journal.locator('.nr-event.join')).to_be_visible();journal.locator('button[data-filter="all"]').click()
     expect(page.locator('.nr-band-rate')).to_have_count(4);assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    check_observability()
    check_band_dialogs('nightfall-relay')
    check_section_dialogs('nightfall-relay')
    opened('overview');check_owner_design();check_observability()
    if predecessor=='owner18':print(f'{v} journal contrast {width}/{mode}: {journal_contrast()}',flush=True)
    if predecessor=='owner18' and shots:
     # Wait for an actual second snapshot so directional traffic is live;
     # screenshot animations remain real, not supplied by a separate viewer.
     page.locator('.nr-map-flow.flow-rx.flow-tx').wait_for(timeout=12000)
     page.screenshot(path=str(shots/f'relay-{width}-{mode}.png'),animations='allow')
     if width==1280 and mode=='light':
      page.locator('.nr-graph [data-value=traffic]').click()
      page.locator('.nr-overview-lower').screenshot(path=str(shots/'history.png'),animations='disabled')
      page.locator('.nr-graph [data-value=signal]').click()
     if width<400:page.screenshot(path=str(shots/f'relay-{width}-{mode}-full.png'),full_page=True,animations='allow')
     if args.gallery and width in (1280,390):
      page.screenshot(path=str(args.gallery/f'{"overview" if width==1280 else "mobile"}-{v.split("-")[-1]}-{mode}.png'),full_page=width==1280,animations='allow')
    check_band_dialogs('overview',capture=predecessor=='from19')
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
     if args.gallery:
      # Select the specific band with a synthetic upstream DHCP label, not
      # the local DHCP sample used by the earlier gallery.
      client=page.locator('.nr-wifi-section button[data-detail="client|phy1-ap0|'+aps[1]['clients'][1]['mac']+'"]')
      expect(client.get_by_text('Телефон',exact=True)).to_be_visible(timeout=10000)
     else: client=page.get_by_role('button',name='Подробнее: Планшет',exact=True).first
     client.click();d=page.get_by_role('dialog');d.wait_for()
     if args.gallery:expect(d.locator('.nr-name-provenance').get_by_text('DHCP основного роутера',exact=True)).to_be_visible()
     page.screenshot(path=str(shots/f'relay-{width}-{mode}-client-details.png'),animations='disabled')
     if args.gallery:
      page.screenshot(path=str(args.gallery/f'modal-{v.split("-")[-1]}-{mode}.png'),animations='disabled')
      d.get_by_role('button',name='1 час',exact=True).click()
      timeline=d.locator('.nr-client-timeline')
      expect(timeline.locator('.nr-timeline-cell')).to_have_count(121)
      expect(timeline.locator('.nr-timeline-events li')).to_have_count(1)
      timeline.scroll_into_view_if_needed()
      page.screenshot(path=str(args.gallery/f'timeline-{v.split("-")[-1]}-{mode}.png'),animations='disabled')
     page.keyboard.press('Escape')
    assert not errors,errors
    context.close();print(f'PASS {predecessor} → {v}, {width} {mode}: both native routes, owner design, fresh JS/CSS, responsive, WDS and per-band dialogs',flush=True)
  # Simulate the remaining mixed-assets class: an old style/link already
  # occupies #nr-css when the new native module starts. It must not be trusted
  # merely because its element ID matches. Seed old stylesheet + loader cache.
  for predecessor,stale_tag in [(pred,tag) for pred in ('owner18','from22','from22r2') for tag in ('style','link')]:
   context=browser.new_context(viewport={'width':1280,'height':916},color_scheme='dark',locale='ru-RU');page=context.new_page()
   state.current=predecessor;page.goto(base+'overview');page.locator('.nr-map-flow').wait_for(timeout=15000)
   stale_url=page.locator('#nr-css').evaluate('el=>el.href')
   args_inject={'tag':stale_tag,'url':stale_url,'revision': {'from22':'0.1.0-alpha22','from22r2':'0.1.0-alpha22-r2'}.get(predecessor,'0.1.0-alpha18')}
   page.add_init_script(script="const old = "+json.dumps(args_inject)+"""; document.addEventListener('DOMContentLoaded',()=>{
    const el=document.createElement(old.tag);el.id='nr-css';el.dataset.relayUi=old.revision;
    if(old.tag==='link'){el.rel='stylesheet';el.href=old.url}else{el.textContent='.nr-map-fork,.nr-branch-line{border-width:99px!important;stroke-width:99px!important}'}
    if(!document.getElementById('nr-css')){document.head.append(el);window.mixedFixtureInjected=true}
   },{once:true})""")
   state.current='new';page.goto(base+'nightfall-relay');page.locator('.nr-map-flow').wait_for(timeout=15000)
   page.wait_for_function("document.querySelector('#nr-css')?.sheet != null")
   assert page.evaluate('window.mixedFixtureInjected') is True
   assert page.locator('#nr-css').count()==1 and page.locator('#nr-css').evaluate('el=>el.tagName')=='LINK'
   assert page.locator('#nr-css').get_attribute('data-relay-ui')==ui_revision and asset_requested([page.locator('#nr-css').get_attribute('href')],'dashboard.css',ui_revision)
   assert page.locator('.nr-branch-line').first.evaluate('el=>parseFloat(getComputedStyle(el).strokeWidth)')>=1.75
   assert page.locator('.nr').get_attribute('data-relay-ui')==v
   assert page.locator('.nr').get_attribute('data-relay-ui-revision')==ui_revision
   context.close();print(f'PASS mixed cache: {predecessor} stale {stale_tag} replaced by current release CSS',flush=True)
  # Optional theme is a real second native LuCI header/footer path, too.
  context=browser.new_context(viewport={'width':1280,'height':916},color_scheme='dark',locale='ru-RU');page=context.new_page();errors=[];page.on('pageerror',lambda e: errors.append(str(e)));state.current='new'
  page.goto(base+'overview?fixture-theme=relay');page.locator('.nr-map-flow').wait_for(timeout=15000);page.locator('header .nr-nav-mark').wait_for(timeout=10000);page.wait_for_function('window.L.loaded===true')
  assert v in page.locator('.nr-foot').inner_text() and asset_requested([page.locator('#nr-css').get_attribute('href')],'dashboard.css',ui_revision)
  assert page.locator('link[href*="nightfall-relay/cascade.css"]').count()==1
  assert page.locator('link[href*="nightfall-relay/cascade.css"]').get_attribute('href')=='/luci-static/nightfall-relay/cascade.css?v=relay-shell-1'
  assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth') and not errors,errors
  context.close();print('PASS: native Nightfall Relay global theme entrypoint + stock Bootstrap fallback imports')
  # The geometry is checked in screen coordinates, not by comparing the
  # SVG's local path data against itself. This catches errors from native
  # headers/wrapping, scroll, CSS zoom, mobile rearrangement and SVG scaling.
  geometry=r'''() => {
   const map=document.querySelector('.nr-map'),svg=map?.querySelector('.nr-map-branches');
   if (!svg || getComputedStyle(svg).pointerEvents!=='none' || svg.getAttribute('aria-hidden')!=='true') return [];
   const node=map.querySelector('.nr-map-node.relay').getBoundingClientRect();
   const art=map.querySelector('.nr-map-node.relay .nr-map-art').getBoundingClientRect();
   const rows=[...map.querySelectorAll('button[data-map-band]')].map(b=>[b.dataset.mapBand,b.getBoundingClientRect()]);
   if (rows.length!==2) return [];
   const mobile=Math.abs(rows[0][1].top-rows[1][1].top)<2;
   return rows.map(([band,b])=>{
    const line=svg.querySelector('path.nr-branch-line[data-band="'+band+'"]');
    if (!line || !line.getAttribute('d') || !line.getScreenCTM() || !line.getTotalLength()) return {gap:999};
    const screen=p=>new DOMPoint(p.x,p.y).matrixTransform(line.getScreenCTM());
    const end=screen(line.getPointAtLength(line.getTotalLength())), start=screen(line.getPointAtLength(0));
    const dx=end.x-(mobile?b.left+b.width/2:b.left),dy=end.y-(mobile?b.top:b.top+b.height/2);
    const sx=start.x-(mobile?node.left+node.width/2:art.right),sy=start.y-(mobile?node.bottom:art.top+art.height/2);
    return {band,mobile,dx,dy,gap:Math.max(Math.abs(dx),Math.abs(dy)),originGap:Math.hypot(sx,sy),stroke:parseFloat(getComputedStyle(line).strokeWidth)};
   });
  }'''
  state.current='new';state.branch03=True;state.link_down=False
  for width,height,mode in sizes:
   context=browser.new_context(viewport={'width':width,'height':height},color_scheme=mode,locale='ru-RU');page=context.new_page();errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
   page.goto(base+'overview');page.locator('.nr-map-branches').wait_for(timeout=15000)
   def aligned():
    condition='() => {const a=('+geometry+')();return a.length===2 && a.every(p=>p.gap<=1.5 && p.originGap<=4 && p.stroke>=1.75 && p.stroke<=3)}'
    try:page.wait_for_function(condition,timeout=4000)
    except Exception:print('Alignment mismatch',width,mode,page.evaluate(geometry),flush=True);raise
    return page.evaluate(geometry)
   proof=aligned()
   assert all(p['mobile']==(width<=650) for p in proof),proof
   expect(page.locator('button[data-map-band="2.4"] strong')).to_have_text('0')
   expect(page.locator('button[data-map-band="5"] strong')).to_have_text('3')
   active='.nr-map-branch[data-band="5"]';idle='.nr-map-branch[data-band="2.4"]'
   page.locator(active+'.flow-rx.flow-tx').wait_for(state='attached',timeout=20000)
   assert page.locator(idle+'.flow-rx,'+idle+'.flow-tx').count()==0
   def pulses():
    return page.locator(active+' .nr-branch-pulse').evaluate_all("els=>els.map(el=>{let s=getComputedStyle(el);return [s.display,s.animationName,s.animationDirection]})")
   assert all(d!='none' and name!='none' for d,name,direction in pulses()) and {x[2] for x in pulses()}=={'normal','reverse'},pulses()
   if shots:
    mapcard=page.locator('.nr-map-area')
    mapcard.screenshot(path=str(shots/f'map-0-3-{width}-{mode}.png'),animations='allow')
    if args.gallery and ((width==1280 and mode=='dark') or (width==390 and mode=='light')):mapcard.screenshot(path=str(args.gallery/f'map-clients-{v.split("-")[-1]}-{width}-{mode}.png'),animations='allow')
   # Leave the browser at its current scroll position to exercise the screen
   # transform. Resizing uses the same mounted map and native ResizeObserver.
   for zoom in (1.25,0.9):
    page.evaluate('(z)=>document.documentElement.style.zoom=String(z)',zoom);aligned()
   page.evaluate("document.documentElement.style.zoom=''")
   if width==1280 and mode=='dark':
    for narrow in (390,320,1280):page.set_viewport_size({'width':narrow,'height':height});aligned()
   page.emulate_media(reduced_motion='reduce')
   assert all(d=='none' and n=='none' for d,n,_ in pulses()),pulses()
   if width==390:
    state.link_down=True
    page.wait_for_function("document.querySelector('.nr-map-flow:not(.connected)') && !document.querySelector('.nr-map-branch.flow-rx,.nr-map-branch.flow-tx')",timeout=17000)
    state.link_down=False
   assert not errors,errors
   context.close();print(f'PASS native branch map 0/3 {width} {mode}: screen-anchored ends/zoom, per-band byte deltas, opposite motion and reduced motion. Gaps {proof}',flush=True)
  state.branch03=False;state.link_down=False
  browser.close()
 server.shutdown();server.server_close()
