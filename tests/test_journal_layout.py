#!/usr/bin/env python3
"""Actual stock LuCI journal layout and help focus, with synthetic RPC data only."""
import argparse, copy, json, os, subprocess, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from test_snapshot import fixture, run

R=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser();p.add_argument('stock',type=Path);p.add_argument('--shots',type=Path);p.add_argument('--browser',choices=['chromium','webkit'],default='chromium');args=p.parse_args();stock=args.stock.resolve()
uc=[str(stock/'lib/ld-musl-x86_64.so.1'),'--library-path',f'{stock}/lib:{stock}/usr/lib',str(stock/'usr/bin/ucode'),'-L',str(stock/'usr/lib/ucode')]
routes=('overview','nightfall-relay')
rendered={route:subprocess.check_output(uc+[str(R/'tests/render_native_route.uc'),str(R),str(stock),route,'0','0']) for route in routes}
def leaf(title,children=None):return {'title':title,'children':children or {},'satisfied':True}
menu=leaf('',{'admin':leaf('Администрирование',{'status':leaf('Статус',{'overview':leaf('Обзор'),'nightfall-relay':leaf('Nightfall Relay')}),'system':leaf('Система',{'system':leaf('Система')}),'network':leaf('Сеть',{'network':leaf('Интерфейсы')}),'logout':leaf('Выход')})})
t,fp,_=fixture();sample=run(fp);t.cleanup();sample['system'].update(routerTime='22:41',historyBytes=44*1024,historyLimitBytes=768*1024);sample['ledNight']='23 7'
for ap in sample['aps']:
 if ap.get('clients'):
  original=ap['clients'][0];ap['clients']=[{**original,'mac':f'02:00:00:aa:00:{i+1:02x}','name':f'Test station {i+1}'} for i in range(12)];break
base={'state':'idle','current':'0.1.0-alpha21','configured':True,'canUpdate':True};offer={**base,'state':'available','version':'0.1.0-alpha22','sha256':'a'*64,'expires':2147483647,'checked':1700000000}
class State:
 def reset(self):self.rows=0;self.history_calls=0;self.data=copy.deepcopy(sample);self.status=copy.deepcopy(base);self.calls=[];self.access=True;self.installs=[];self.leds=[]
 def rpc(self,req):
  _,obj,meth,arg=req.get('params',[None,None,None,{}]);self.calls.append((obj,meth));d={};code=0
  if obj=='session' and meth=='access':d={'access':self.access}
  elif obj=='nightfall.relay.names' and meth=='list':d={'ok':True,'manual':{},'upstream':{},'now':int(time.time())}
  elif obj=='nightfall.relay' and meth=='snapshot':d=self.data
  elif obj=='nightfall.relay' and meth in ('history','clientHistory'):
   self.history_calls+=1;now=int(time.time());link=self.data['links'][0];peer=f"{link['ifname']}|{link['bssid']}|{link['mhz']}";rows=[]
   for i in range(121):rows.append(dict(epoch=now-(120-i)*30,uptime=10000+i*30,id=peer,ifname=link['ifname'],bssid=link['bssid'],freq=link['mhz'],gap=i==0,signal=-65+(i%3),rxPhy=576,txPhy=432,state='up',ping='loss' if i%7==0 else 'ok',latency=1.1,gateway='192.0.2.1'))
   events=[]
   for i in range(self.rows):
    e={'epoch':now-30-i*30,'previousEpoch':now-60-i*30,'type':('wds-down','wds-up','join')[i%3]}
    if i%3==2:e.update(mac=f'02:00:00:aa:00:{i%12+1:02x}',to=2412)
    events.append(e)
   d={'version':1,'state':'ok','now':now,'samples':rows,'radios':[],'events':events,'complete':True}
  elif obj=='nightfall.relay' and meth=='ledNight':self.leds.append(arg);d={'ok':True}
  elif obj=='nightfall.relay.update' and meth=='status':d=self.status
  elif obj=='nightfall.relay.update' and meth=='check':self.status=copy.deepcopy(offer);d=self.status
  elif obj=='nightfall.relay.update' and meth=='install':self.installs.append(arg);self.status={**offer,'state':'installing'};d={'accepted':True}
  elif obj=='file' and meth=='list':d={'entries':[]}
  return {'jsonrpc':'2.0','id':req.get('id'),'result':[code,d]}
state=State();state.reset()
class Server(BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def emit(self,data,typ,code=200):
  self.send_response(code);self.send_header('Content-Type',typ);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(data)
 def do_POST(self):
  req=json.loads(self.rfile.read(int(self.headers['Content-Length'])));self.emit(json.dumps([state.rpc(r) for r in req] if isinstance(req,list) else state.rpc(req)).encode(),'application/json')
 def do_GET(self):
  q=urlsplit(self.path).path
  if q in [f'/cgi-bin/luci/admin/status/{r}' for r in routes]:self.emit(rendered[q.rsplit('/',1)[1]],'text/html; charset=utf-8');return
  if q=='/cgi-bin/luci/admin/translations/ru':self.emit(b'window.TR={};','application/javascript');return
  if q=='/cgi-bin/luci/admin/menu':self.emit(json.dumps(menu,ensure_ascii=False).encode(),'application/json');return
  if q.startswith('/luci-static/') and '..' not in q:
   f=R/'payload/www'/q.lstrip('/');f=f if f.is_file() else stock/'www'/q.lstrip('/')
   if f.is_file():
    mime={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.gif':'image/gif','.woff2':'font/woff2'}.get(f.suffix,'application/octet-stream');self.emit(f.read_bytes(),mime);return
  self.emit(b'not found','text/plain',404)
server=ThreadingHTTPServer(('127.0.0.1',0),Server);threading.Thread(target=server.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{server.server_port}/cgi-bin/luci/admin/status/'
try:
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or pw.chromium.executable_path,args=['--no-sandbox','--disable-dev-shm-usage'],ignore_default_args=['--hide-scrollbars']) if args.browser=='chromium' else pw.webkit.launch()
  for route in routes:
   for width,theme in [(w,t) for w in (1280,390,320) for t in ('dark','light')]:
    state.reset();ctx=browser.new_context(viewport={'width':width,'height':844 if width!=320 else 700},color_scheme=theme,locale='ru-RU',has_touch=width<650);page=ctx.new_page();errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
    for count in (0,3,36):
     state.rows=count;page.goto(url+route);journal=page.locator('.nr-map-journal');expect(journal).to_be_visible(timeout=15000);content=journal.locator('.nr-journal-content');stats=journal.locator('.nr-event-stats');help=journal.locator('.nr-journal-help');button=help.get_by_label('Пояснение к журналу событий')
     expect(stats.get_by_text('121 / 121',exact=True)).to_be_visible(timeout=15000);expect(content.locator('.nr-event')).to_have_count(count)
     if count==0:expect(content.get_by_text('Подтверждённых событий нет.',exact=True)).to_be_visible()
     def geometry():
      return journal.evaluate('''n=>{const r=n.getBoundingClientRect(),st=getComputedStyle(n),c=n.querySelector('.nr-journal-content'),f=n.querySelector('.nr-event-stats'),a=c.getBoundingClientRect(),b=f.getBoundingClientRect(),h=n.querySelector('.nr-journal-help>summary').getBoundingClientRect(),t=n.querySelector(':scope > .nr-journal-heading').getBoundingClientRect();return {bottomGap:r.bottom-b.bottom,expectedBottom:parseFloat(st.paddingBottom)+parseFloat(st.borderBottomWidth),gap:b.top-a.bottom,listHeight:c.clientHeight,listScroll:c.scrollHeight,overflowX:n.scrollWidth-n.clientWidth,buttonWidth:h.width,buttonHeight:h.height,buttonRight:h.right<=r.right-1,titleRight:t.right-parseFloat(getComputedStyle(n.querySelector(':scope > .nr-journal-heading')).paddingRight)<=h.left+1}}''')
     g=geometry();assert g['overflowX']<=1 and g['buttonWidth']>=44 and g['buttonHeight']>=44 and g['buttonRight'] and g['titleRight'],g
     if width>850:assert abs(g['bottomGap']-g['expectedBottom'])<=1 and g['gap']>=16-1,g
     else:assert abs(g['bottomGap']-g['expectedBottom'])<=1 and 9<=g['gap']<=11,g
     assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
     if count==36 and width>850:
      assert g['listScroll']>g['listHeight']+20,g;content.scroll_into_view_if_needed();box=content.bounding_box();top=stats.bounding_box()['y'];bg=page.evaluate('scrollY');page.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2);page.mouse.wheel(0,200);page.wait_for_function("document.querySelector('.nr-journal-content').scrollTop>0");assert abs(stats.bounding_box()['y']-top)<=1 and abs(page.evaluate('scrollY')-bg)<=1
     if count:
      journal.get_by_role('button',name=f'Связь · {count//3*2}').click();expect(content.locator('.nr-event')).to_have_count(count//3*2);journal.get_by_role('button',name=f'Клиенты · {count//3}').click();expect(content.locator('.nr-event')).to_have_count(count//3);journal.get_by_role('button',name='Все').click();expect(content.locator('.nr-event')).to_have_count(count)
     if args.shots and route=='overview' and width==1280 and count==3:
      args.shots.mkdir(parents=True,exist_ok=True);page.evaluate('document.activeElement?.blur()');page.locator('.nr-overview-lower').screenshot(path=str(args.shots/f'journal-{args.browser}-{width}-{theme}-{count}.png'),animations='disabled')
     assert help.locator('summary').count()==1 and content.locator('.nr-hint').count()==0
     button.scroll_into_view_if_needed();button.focus();button.press('Enter');expect(help).to_have_attribute('open','');tooltip=help.locator('p');expect(tooltip).to_be_visible();expect(button).to_be_focused()
     assert tooltip.evaluate('''n=>{const r=n.getBoundingClientRect(),c=n.closest('.nr-map-journal').getBoundingClientRect();return r.width>0&&r.left>=c.left&&r.right<=c.right&&r.left>=0&&r.right<=innerWidth&&n.scrollWidth<=n.clientWidth+1&&getComputedStyle(n).position==='absolute'}'''),tooltip.bounding_box()
     if route=='overview' and width==1280 and theme=='dark' and count==3:
      original=button.element_handle();state.rows=36;page.wait_for_function("document.querySelectorAll('.nr-journal-content .nr-event').length===36",timeout=40000);assert original.evaluate('n=>n.isConnected&&n===document.activeElement&&n.parentElement.open');expect(tooltip).to_be_visible();print('PASS actual 30-second history refresh preserved same focused open help node',flush=True)
     button.press('Enter');expect(help).not_to_have_attribute('open','');expect(button).to_be_focused()
     if width<650:
      rect=button.bounding_box();page.touchscreen.tap(rect['x']+rect['width']/2,rect['y']+rect['height']/2);expect(help).to_have_attribute('open','');page.touchscreen.tap(rect['x']+rect['width']/2,rect['y']+rect['height']/2);expect(help).not_to_have_attribute('open','')
     if args.shots and route=='overview' and ((width==1280 and count==0) or (width==390 and count==3) or (width==320 and count==36)):
      args.shots.mkdir(parents=True,exist_ok=True);page.evaluate('document.activeElement?.blur()');target=page.locator('.nr-overview-lower') if width>850 else journal;target.screenshot(path=str(args.shots/f'journal-{args.browser}-{width}-{theme}-{count}.png'),animations='disabled')
     print(f'PASS {args.browser} {route} {width} {theme} {count} events; footer geometry {g}',flush=True)
    assert not errors,errors;ctx.close()
  browser.close()
finally:server.shutdown();server.server_close()
