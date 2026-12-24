#!/usr/bin/env python3
"""Actual stock LuCI loader, template and both entry routes. Synthetic RPC only."""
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
 def reset(self):self.data=copy.deepcopy(sample);self.status=copy.deepcopy(base);self.calls=[];self.access=True;self.installs=[];self.leds=[]
 def rpc(self,req):
  _,obj,meth,arg=req.get('params',[None,None,None,{}]);self.calls.append((obj,meth));d={};code=0
  if obj=='session' and meth=='access':d={'access':self.access}
  elif obj=='nightfall.relay.names' and meth=='list':d={'ok':True,'manual':{},'upstream':{},'now':int(time.time())}
  elif obj=='nightfall.relay' and meth=='snapshot':d=self.data
  elif obj=='nightfall.relay' and meth in ('history','clientHistory'):d={'version':1,'state':'ok','now':int(time.time()),'samples':[],'radios':[],'events':[],'complete':True}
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
   for width,theme in [(w,t) for w in [1280,390,320] for t in ['dark','light']]:
    state.reset();ctx=browser.new_context(viewport={'width':width,'height':844 if width!=320 else 700},color_scheme=theme,locale='ru-RU',has_touch=width<650);page=ctx.new_page();errors=[];page.on('pageerror',lambda e: errors.append(str(e)));page.goto(url+route);page.locator('.nr-map-flow').wait_for(timeout=15000)
    panel=page.locator('.nr-update');fold=page.locator('.nr-updates-fold');fold.locator(':scope > summary').click();expect(panel.get_by_text('Готово к проверке',exact=True)).to_be_visible();expect(fold.get_by_text('23:00–07:00',exact=True)).to_be_visible();expect(fold.get_by_text('По времени роутера · сейчас 22:41',exact=True)).to_be_visible();expect(fold.get_by_text('44 КиБ / 768 КиБ',exact=True)).to_be_visible()
    expect(panel.locator('.nr-update-checklist .verified')).to_have_count(1);assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    tech=panel.locator('.nr-update-technical');expect(tech.locator('.nr-update-readiness')).not_to_be_visible();tech.locator('summary').focus();tech.locator('summary').press('Enter');expect(tech.locator('.nr-update-readiness')).to_be_visible();tech.locator('summary').press('Enter');expect(tech.locator('.nr-update-readiness')).not_to_be_visible()
    def scrollbar(target):
     assert target.evaluate('''n=>{if(CSS.supports('selector(::-webkit-scrollbar)')){const a=getComputedStyle(n,'::-webkit-scrollbar'),t=getComputedStyle(n,'::-webkit-scrollbar-thumb'),b=getComputedStyle(n,'::-webkit-scrollbar-button');const track=getComputedStyle(n,'::-webkit-scrollbar-track');const rgb=h=>h.replace('#','').match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);const colors=['--bg','--card','--alt'].map(k=>getComputedStyle(n).getPropertyValue(k).trim());const thumbs=['--nr-scroll-thumb','--nr-scroll-active'].map(k=>getComputedStyle(n).getPropertyValue(k).trim());const contrast=thumbs.every(c=>colors.every(bg=>(Math.max(rgb(c),rgb(bg))+.05)/(Math.min(rgb(c),rgb(bg))+.05)>=3));return a.width==='6px'&&t.borderRadius==='8px'&&b.display==='none'&&track.backgroundColor==='rgba(0, 0, 0, 0)'&&contrast}return getComputedStyle(n).scrollbarWidth==='thin'}'''),target.evaluate('''n=>({width:getComputedStyle(n,'::-webkit-scrollbar').width,thumb:getComputedStyle(n,'::-webkit-scrollbar-thumb').borderRadius,button:getComputedStyle(n,'::-webkit-scrollbar-button').display})''')
    # Actual client-band list and the detail window: native nested scrollbar remains wheel-operable.
    band_trigger=page.locator('.nr-map-bands button[data-map-band]').first;band_trigger.scroll_into_view_if_needed();background=page.evaluate('({top:scrollY,gutter:innerWidth-document.documentElement.clientWidth})');band_trigger.click();band=page.locator('.nr-band-dialog');expect(band).to_be_visible();assert page.evaluate('innerWidth-document.documentElement.clientWidth<=1'),'inert Bootstrap viewport scrollbar must not cover the modal';lst=band.locator('.nr-band-modal-list');scrollbar(band);scrollbar(lst)
    if lst.evaluate('n=>n.scrollHeight>n.clientHeight+3'):
     box=lst.bounding_box();page.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2);page.mouse.wheel(0,200);page.wait_for_function("document.querySelector('.nr-band-modal-list').scrollTop>0")
     if args.browser=='chromium' and width<650:
      lst.evaluate('n=>n.scrollTop=0');session=ctx.new_cdp_session(page);x=round(box['x']+box['width']/2);y=round(min(box['y']+box['height']-12,page.viewport_size['height']-10));end=max(round(box['y']+12),y-120)
      session.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
      for step in range(1,7):session.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':round(y+(end-y)*step/6)}]});page.wait_for_timeout(16)
      session.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});page.wait_for_function("document.querySelector('.nr-band-modal-list').scrollTop>0");session.detach()
    lst.locator('button[data-detail]').first.click();client=page.locator('.nr-dialog[open]');scrollbar(client);assert client.evaluate('n=>n.scrollWidth<=n.clientWidth+1')
    client_overflow=client.evaluate('n=>n.scrollHeight>n.clientHeight+3');gutter=client.evaluate('n=>n.offsetWidth-n.clientWidth-parseFloat(getComputedStyle(n).borderLeftWidth)-parseFloat(getComputedStyle(n).borderRightWidth)');assert 0<=gutter<=7,(gutter,args.browser);touch_checked=False;key_checked=False
    if args.browser=='chromium' and client_overflow:assert 5<=gutter<=7,('actual dialog scrollbar width',gutter)
    if width<650:assert client_overflow,'mobile fixture must exercise actual scrolling'
    if client_overflow:
     box=client.bounding_box();page.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2);page.mouse.wheel(0,300);page.wait_for_function("document.querySelector('.nr-dialog[open]').scrollTop>0");close=client.get_by_role('button',name='Закрыть окно');assert close.evaluate('n=>{const b=n.getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight+1}')
     close.focus();client.evaluate('n=>n.scrollTop=0');page.keyboard.press('PageDown');page.wait_for_function("document.querySelector('.nr-dialog[open]').scrollTop>0");key_checked=True
     if args.browser=='chromium' and width<650:
      client.evaluate('n=>n.scrollTop=0');session=ctx.new_cdp_session(page);x=round(box['x']+box['width']/2);y=round(min(box['y']+box['height']-12,page.viewport_size['height']-10));end=max(round(box['y']+55),y-180)
      session.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
      for step in range(1,8):session.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':round(y+(end-y)*step/7)}]});page.wait_for_timeout(16)
      session.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});page.wait_for_function("document.querySelector('.nr-dialog[open]').scrollTop>0");session.detach();touch_checked=True
     assert close.evaluate('n=>{const b=n.getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight+1}')
    if args.shots and width==390 and route=='overview':
     args.shots.mkdir(parents=True,exist_ok=True);page.screenshot(path=str(args.shots/f'client-scrollbar-{args.browser}-390-{theme}.png'),animations='disabled')
    page.keyboard.press('Escape');expect(client).not_to_be_visible();assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');expect(band_trigger).to_be_focused();assert page.evaluate('innerWidth-document.documentElement.clientWidth')==background['gutter'];assert abs(page.evaluate('scrollY')-background['top'])<=2
    opener=fold.get_by_role('button',name='Изменить ночной режим');opener.click();dlg=page.get_by_role('dialog',name='Светодиоды',exact=True);expect(dlg.get_by_text('Время роутера: 22:41',exact=True)).to_be_visible();page.keyboard.press('Escape');expect(opener).to_be_focused();assert not state.leds
    panel.get_by_role('button',name='Проверить обновления').click();expect(panel.get_by_text('Есть обновление',exact=True)).to_be_visible();expect(panel.locator('.nr-update-checklist .verified')).to_have_count(2)
    if args.shots and route=='overview':
     args.shots.mkdir(parents=True,exist_ok=True);fold.locator(':scope > summary').scroll_into_view_if_needed();fold.screenshot(path=str(args.shots/f'maintenance-{width}-{theme}.png'),animations='disabled')
    install=panel.locator('.nr-update-install');install.click();confirm=page.locator('.nr-update-dialog');expect(confirm).to_be_visible();scrollbar(confirm);expect(confirm.locator('.nr-update-checklist .verified')).to_have_count(2);page.keyboard.press('Escape');expect(confirm).not_to_be_visible();assert not state.installs
    install.click();confirm.get_by_role('button',name='Установить 0.1.0-alpha22').click();expect(panel.get_by_text('Проверяем установку…',exact=True)).to_be_visible();
    for _ in range(50):
     if state.installs:break
     page.wait_for_timeout(50)
    assert len(state.installs)==1
    update=panel.get_by_role('button',name='Обновить статус');state.status={**offer,'state':'success','current':'0.1.0-alpha23','version':'0.1.0-alpha23'};update.click();expect(panel.get_by_text('Не подтверждено',exact=True)).to_be_visible();expect(panel.get_by_text('Завершение установки не подтверждено:',exact=False)).to_be_visible();expect(panel.get_by_text('Установлено',exact=True)).to_have_count(0)
    state.status={**offer,'state':'error','error':'rollback_failed'};update.click();expect(panel.get_by_text('Откат не завершён.',exact=False)).to_be_visible();assert not panel.get_by_text('Установлено',exact=True).count()
    state.status={**offer,'state':'success','current':'0.1.0-alpha22'};update.click();expect(panel.get_by_text('Обновление подтверждено:',exact=False)).to_be_visible();expect(panel.get_by_text('Установлено',exact=True)).to_be_visible();assert not errors,errors
    ctx.close();print(f'PASS {args.browser} native maintenance/dialog scroll {route} {width} {theme}: actual LuCI, checks, focus, cancellation, mismatch/rollback/success, client overflow={client_overflow}, gutter={gutter}px, keyboard={key_checked}, touch={touch_checked}',flush=True)
  browser.close()
finally:server.shutdown();server.server_close()
