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
base={'state':'idle','current':'0.1.0-alpha21','configured':True,'canUpdate':True};offer={**base,'state':'available','version':'0.1.0-alpha23','sha256':'a'*64,'expires':2147483647,'checked':1700000000}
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
    if width==320:page.add_style_tag(content='.nr {font-family: DejaVu Sans, sans-serif !important}')
    safe_top=44 if width==320 else 59 if width==390 else 0;safe_bottom=34 if width<650 else 0
    if width<650:page.add_style_tag(content=f'.nr{{--nr-safe-top:{safe_top}px;--nr-safe-bottom:{safe_bottom}px}}')
    def settle_dialog(target):
     # WebKit may expose the correct layout before its top-layer hit-test surface
     # has caught up with nr-enter's short transform. Wait for the real frame,
     # not an arbitrary sleep, before issuing physical pointer/wheel input.
     frame=target.evaluate_handle('n=>n.closest(".nr-dialog").querySelector(".nr-dialog-frame")')
     page.wait_for_function('n=>n.isConnected&&n.getAnimations().every(a=>a.playState!=="running"&&!a.pending)',arg=frame,timeout=2000)
     frame.dispose();page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
    def safe_close(target):
     if width<650:
      # During translateY WebKit subtracts separately rounded rectangle edges:
      # a 44px layout box can report 43.99999237px. Require the full layout size,
      # allow <0.0001px conversion error only mid-animation; after settling the
      # full 44px visual bounds AND the real hit target are still checked below.
      geom='''(n,[top,bottom])=>{const r=n.getBoundingClientRect(),v=window.visualViewport;return n.offsetWidth>=44&&n.offsetHeight>=44&&r.width>=44-1e-4&&r.height>=44-1e-4&&r.top>=(v?.offsetTop||0)+top-1&&r.bottom<=(v?.offsetTop||0)+(v?.height||innerHeight)-bottom+1}'''
      assert target.evaluate(geom,[safe_top,safe_bottom]),target.evaluate('n=>n.getBoundingClientRect().toJSON()')
     settle_dialog(target)
     if width>=650:return
     handle=target.element_handle()
     page.wait_for_function('''({n,top,bottom})=>{const r=n.getBoundingClientRect(),v=window.visualViewport,x=r.left+r.width/2,y=r.top+r.height/2,hit=document.elementFromPoint(x,y);return n.isConnected&&r.width>=44&&r.height>=44&&r.top>=(v?.offsetTop||0)+top-1&&r.bottom<=(v?.offsetTop||0)+(v?.height||innerHeight)-bottom+1&&(hit===n||n.contains(hit))}''',arg={'n':handle,'top':safe_top,'bottom':safe_bottom},timeout=2000)
     handle.dispose()
    def wheel_scroll(target,delta):
     settle_dialog(target)
     box=target.bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2
     handle=target.element_handle();start=target.evaluate('n=>n.scrollTop')
     page.mouse.move(x,y)
     page.wait_for_function('({n,x,y})=>{const hit=document.elementFromPoint(x,y);return hit===n||n.contains(hit)}',arg={'n':handle,'x':x,'y':y},timeout=2000)
     page.mouse.wheel(0,delta)
     # Actual wheel input must move the intended scrolling element, not merely
     # a CSS overflow indicator or a neighbouring/root scroll container.
     page.wait_for_function('({n,start})=>n.isConnected&&n.scrollTop>start',arg={'n':handle,'start':start},timeout=5000)
     handle.dispose();return box
    panel=page.locator('.nr-update');fold=page.locator('.nr-updates-fold');fold.locator(':scope > summary').click();expect(panel.get_by_text('Готово к проверке',exact=True)).to_be_visible();expect(fold.get_by_text('23:00–07:00',exact=True)).to_be_visible();expect(fold.get_by_text('По времени роутера · сейчас 22:41',exact=True)).to_be_visible();expect(fold.get_by_text('44 КиБ / 768 КиБ',exact=True)).to_be_visible()
    expect(panel.locator('.nr-update-checklist .verified')).to_have_count(1);assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    tech=panel.locator('.nr-update-technical');expect(tech.locator('.nr-update-readiness')).not_to_be_visible();tech.locator('summary').focus();tech.locator('summary').press('Enter');expect(tech.locator('.nr-update-readiness')).to_be_visible();tech.locator('summary').press('Enter');expect(tech.locator('.nr-update-readiness')).not_to_be_visible()
    def scrollbar(target):
     assert target.evaluate('''n=>{if(CSS.supports('selector(::-webkit-scrollbar)')){const a=getComputedStyle(n,'::-webkit-scrollbar'),t=getComputedStyle(n,'::-webkit-scrollbar-thumb'),b=getComputedStyle(n,'::-webkit-scrollbar-button');const track=getComputedStyle(n,'::-webkit-scrollbar-track');const rgb=h=>h.replace('#','').match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);const colors=['--bg','--card','--alt'].map(k=>getComputedStyle(n).getPropertyValue(k).trim());const thumbs=['--nr-scroll-thumb','--nr-scroll-active'].map(k=>getComputedStyle(n).getPropertyValue(k).trim());const contrast=thumbs.every(c=>colors.every(bg=>(Math.max(rgb(c),rgb(bg))+.05)/(Math.min(rgb(c),rgb(bg))+.05)>=3));return a.width==='6px'&&t.borderRadius==='8px'&&b.display==='none'&&track.backgroundColor==='rgba(0, 0, 0, 0)'&&contrast}return getComputedStyle(n).scrollbarWidth==='thin'}'''),target.evaluate('''n=>({width:getComputedStyle(n,'::-webkit-scrollbar').width,thumb:getComputedStyle(n,'::-webkit-scrollbar-thumb').borderRadius,button:getComputedStyle(n,'::-webkit-scrollbar-button').display})''')
    # Actual client-band list and the detail window: native nested scrollbar remains wheel-operable.
    band_trigger=page.locator('.nr-map-bands button[data-map-band]').first;band_trigger.scroll_into_view_if_needed();band_trigger.evaluate("n=>n.addEventListener('click',()=>window.bandOpening={top:scrollY,gutter:innerWidth-document.documentElement.clientWidth},{capture:true,once:true})");band_trigger.click();background=page.evaluate('window.bandOpening');band=page.locator('.nr-band-dialog');expect(band).to_be_visible();safe_close(band.get_by_role('button',name='Закрыть окно'));assert page.evaluate('innerWidth-document.documentElement.clientWidth<=1'),'inert Bootstrap viewport scrollbar must not cover the modal';lst=band.locator('.nr-band-modal-list');scrollbar(band);scrollbar(lst)
    # Hold a real, otherwise unchanged LuCI snapshot response until the real wheel
    # gesture. Even assigning the *same* position in a poll can cancel WebKit's
    # asynchronous scroll before its first frame, depending on refresh timing.
    gate=None
    if width==390 and theme=='dark':
     assert lst.evaluate('n=>n.scrollHeight>n.clientHeight+3'),'fixture needs an overflowing band list'
     gate=page.evaluate_handle('''async()=>{const req=await L.require('request'),g={writes:[],wheel:false};
       const tap=req.addInterceptor(r=>{let body;try{body=r.json()}catch{return}
         if(!(Array.isArray(body)?body:[body]).some(v=>Array.isArray(v?.result?.[1]?.aps)))return;
         req.removeInterceptor(tap);return new Promise(done=>{g.release=done})
       });return g}''')
     page.wait_for_function('g=>typeof g.release==="function"',arg=gate,timeout=10000)
     lst.evaluate('''(n,g)=>{const d=Object.getOwnPropertyDescriptor(Element.prototype,'scrollTop');
       Object.defineProperty(n,'scrollTop',{configurable:true,get(){return d.get.call(this)},
         set(v){g.writes.push(v);d.set.call(this,v)}});
       n.addEventListener('wheel',e=>{g.wheel=e.isTrusted&&n.contains(e.target);
         requestAnimationFrame(g.release)},{once:true,passive:true,capture:true})
     }''',gate)
    if lst.evaluate('n=>n.scrollHeight>n.clientHeight+3'):
     box=wheel_scroll(lst,200)
     if gate:
      page.wait_for_function('g=>g.wheel&&!document.querySelector(".nr-refresh").disabled',arg=gate,timeout=5000)
      writes=gate.evaluate('g=>g.writes');assert not writes,('poll overwrote the wheel gesture on a retained list',writes)
      lst.evaluate('n=>{delete n.scrollTop}');gate.dispose()
     if args.browser=='chromium' and width<650:
      lst.evaluate('n=>n.scrollTop=0');session=ctx.new_cdp_session(page);x=round(box['x']+box['width']/2);y=round(min(box['y']+box['height']-12,page.viewport_size['height']-10));end=max(round(box['y']+12),y-120)
      session.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
      for step in range(1,7):session.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':round(y+(end-y)*step/6)}]});page.wait_for_timeout(16)
      session.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});page.wait_for_function("document.querySelector('.nr-band-modal-list').scrollTop>0");session.detach()
    if width==390 and theme=='dark':
     # Back *does* recreate the list; keep its actual offset and focused client.
     last=lst.locator('button[data-detail]').last;key=last.get_attribute('data-detail')
     lst.evaluate('n=>n.addEventListener("click",()=>window.savedBandOffset=n.scrollTop,{once:true,capture:true})')
     last.click();saved=page.evaluate('window.savedBandOffset');assert saved>0,('unscrolled Back fixture',saved)
     page.get_by_role('button',name='Назад к списку',exact=True).click()
     expect(lst.locator(f'button[data-detail="{key}"]')).to_be_focused()
     assert abs(lst.evaluate('n=>n.scrollTop')-saved)<=1,('lost band offset on Back',saved)
    lst.locator('button[data-detail]').first.click();client=page.locator('.nr-dialog[open]');safe_close(client.get_by_role('button',name='Закрыть окно'));scrollbar(client);assert client.evaluate('n=>n.scrollWidth<=n.clientWidth+1'),client.evaluate('n=>({client:n.clientWidth,scroll:n.scrollWidth,head:n.querySelector(".nr-dialog-head").scrollWidth})');assert client.evaluate('''n=>{const r=n.getBoundingClientRect();return [...n.querySelectorAll('.nr-dialog-head button:not([hidden])')].every(b=>{const x=b.getBoundingClientRect();return x.left>=r.left&&x.right<=r.left+n.clientWidth+1&&x.width>=36})}'''),'dialog header actions clipped'
    client_overflow=client.evaluate('n=>n.scrollHeight>n.clientHeight+3');gutter=client.evaluate('n=>n.offsetWidth-n.clientWidth-parseFloat(getComputedStyle(n).borderLeftWidth)-parseFloat(getComputedStyle(n).borderRightWidth)');assert 0<=gutter<=7,(gutter,args.browser);touch_checked=False;key_checked=False
    if args.browser=='chromium' and client_overflow:assert 5<=gutter<=7,('actual dialog scrollbar width',gutter)
    if width<650:assert client_overflow,'mobile fixture must exercise actual scrolling'
    if client_overflow:
     box=wheel_scroll(client,300);close=client.get_by_role('button',name='Закрыть окно');assert close.evaluate('n=>{const b=n.getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight+1}');safe_close(close)
     close.focus();client.evaluate('n=>n.scrollTop=0');page.keyboard.press('PageDown');page.wait_for_function("document.querySelector('.nr-dialog[open]').scrollTop>0");key_checked=True
     if args.browser=='chromium' and width<650:
      client.evaluate('n=>n.scrollTop=0');session=ctx.new_cdp_session(page);x=round(box['x']+box['width']/2);y=round(min(box['y']+box['height']-12,page.viewport_size['height']-10));end=max(round(box['y']+55),y-180)
      session.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
      for step in range(1,8):session.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':round(y+(end-y)*step/7)}]});page.wait_for_timeout(16)
      session.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});page.wait_for_function("document.querySelector('.nr-dialog[open]').scrollTop>0");session.detach();touch_checked=True
     assert close.evaluate('n=>{const b=n.getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight+1}');safe_close(close)
     if width<650:
      actual=page.viewport_size;page.set_viewport_size({'width':width,'height':actual['height']-80});safe_close(close);page.set_viewport_size(actual);safe_close(close)
    if args.shots and width==390 and route=='overview':
     args.shots.mkdir(parents=True,exist_ok=True);page.screenshot(path=str(args.shots/f'client-safe-area-{args.browser}-390-{theme}.png'),animations='disabled')
    if width==390 and route=='overview':client.get_by_role('button',name='Закрыть окно').click()
    else:page.keyboard.press('Escape')
    expect(client).not_to_be_visible();assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');expect(band_trigger).to_be_focused();page.wait_for_function('p=>innerWidth-document.documentElement.clientWidth===p.gutter&&Math.abs(scrollY-p.top)<=2',arg=background,timeout=3000)
    opener=fold.get_by_role('button',name='Изменить ночной режим');opener.evaluate("n=>n.addEventListener('click',()=>window.ledOpening={top:scrollY,gutter:innerWidth-document.documentElement.clientWidth},{capture:true,once:true})");opener.click();led_bg=page.evaluate('window.ledOpening');dlg=page.get_by_role('dialog',name='Светодиоды',exact=True);expect(dlg.get_by_text('Время роутера: 22:41',exact=True)).to_be_visible();safe_close(dlg.get_by_role('button',name='Закрыть окно'));page.keyboard.press('Escape');expect(dlg).not_to_be_visible();expect(opener).to_be_focused();page.wait_for_function('p=>innerWidth-document.documentElement.clientWidth===p.gutter&&Math.abs(scrollY-p.top)<=2',arg=led_bg,timeout=3000);assert not state.leds
    panel.get_by_role('button',name='Проверить обновления').click();expect(panel.get_by_text('Есть обновление',exact=True)).to_be_visible();expect(panel.locator('.nr-update-checklist .verified')).to_have_count(2)
    if args.shots and route=='overview':
     args.shots.mkdir(parents=True,exist_ok=True);fold.locator(':scope > summary').scroll_into_view_if_needed();fold.screenshot(path=str(args.shots/f'maintenance-{width}-{theme}.png'),animations='disabled')
    install=panel.locator('.nr-update-install');install.scroll_into_view_if_needed();page.wait_for_function('g=>!document.querySelector(".nr-dialog[open]")&&innerWidth-document.documentElement.clientWidth===g',arg=background['gutter'],timeout=3000);install.evaluate("n=>n.addEventListener('click',()=>window.confirmOpening={top:scrollY,gutter:innerWidth-document.documentElement.clientWidth},{capture:true,once:true})");install.click();confirm_bg=page.evaluate('window.confirmOpening');confirm=page.locator('.nr-update-dialog');expect(confirm).to_be_visible();safe_close(confirm.get_by_role('button',name='Закрыть подтверждение обновления'));scrollbar(confirm);expect(confirm.locator('.nr-update-checklist .verified')).to_have_count(2);page.keyboard.press('Escape');expect(confirm).not_to_be_visible();assert not state.installs;expect(install).to_be_focused();page.wait_for_function('p=>innerWidth-document.documentElement.clientWidth===p.gutter&&Math.abs(scrollY-p.top)<=2',arg=confirm_bg,timeout=3000)
    install.click();confirm.get_by_role('button',name='Установить 0.1.0-alpha23').click();expect(panel.get_by_text('Проверяем установку…',exact=True)).to_be_visible();
    for _ in range(50):
     if state.installs:break
     page.wait_for_timeout(50)
    assert len(state.installs)==1
    update=panel.get_by_role('button',name='Обновить статус');state.status={**offer,'state':'success','current':'0.1.0-alpha24','version':'0.1.0-alpha24'};update.click();expect(panel.get_by_text('Не подтверждено',exact=True)).to_be_visible();expect(panel.get_by_text('Завершение установки не подтверждено:',exact=False)).to_be_visible();expect(panel.get_by_text('Установлено',exact=True)).to_have_count(0)
    state.status={**offer,'state':'error','error':'rollback_failed'};update.click();expect(panel.get_by_text('Откат не завершён.',exact=False)).to_be_visible();assert not panel.get_by_text('Установлено',exact=True).count()
    state.status={**offer,'state':'success','current':'0.1.0-alpha23'};update.click();expect(panel.get_by_text('Обновление подтверждено:',exact=False)).to_be_visible();expect(panel.get_by_text('Установлено',exact=True)).to_be_visible();assert not errors,errors
    ctx.close();print(f'PASS {args.browser} native maintenance/dialog scroll {route} {width} {theme}: actual LuCI, checks, focus, cancellation, mismatch/rollback/success, client overflow={client_overflow}, gutter={gutter}px, keyboard={key_checked}, touch={touch_checked}, synthetic safe area={safe_top}/{safe_bottom}px',flush=True)
  browser.close()
finally:server.shutdown();server.server_close()
