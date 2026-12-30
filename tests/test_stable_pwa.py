#!/usr/bin/env python3
"""Relay's actual local launcher and metadata, not a second application.

An optional pinned native OpenWrt rootfs renders the real stock Bootstrap
login/header/footer and authorized route. The loopback server switches a test
authentication state; it is NOT rpcd/session integration or a physical iPhone.
The standalone display flag is emulated; browser installation UI is not.
"""
import argparse
import json
import mimetypes
import os
import struct
import subprocess
import tempfile
import threading
from pathlib import Path
from urllib.parse import urlsplit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright

R=Path(__file__).resolve().parents[1]; S=R/'payload/www/luci-static/nightfall-relay'
P='/luci-static/nightfall-relay/'; E='/cgi-bin/luci/admin/status/nightfall-relay'
parser=argparse.ArgumentParser();parser.add_argument('stock',type=Path,nargs='?');parser.add_argument('--browser',choices=['chromium','webkit'],default='chromium');args=parser.parse_args()
manifest=json.loads((S/'manifest.json').read_text()); assert manifest['id']==manifest['start_url']==E
assert manifest['scope']=='/' and manifest['display']=='standalone'
for icon in manifest['icons']:
 f=S/urlsplit(icon['src']).path; wh=tuple(map(int,icon['sizes'].split('x')))
 assert struct.unpack('>II',f.read_bytes()[16:24])==wh and icon['type']=='image/png'
assert struct.unpack('>II',(S/'relay_180.png').read_bytes()[16:24])==(180,180)
assert not any(k in (S/'pwa.js').read_text() for k in ('fetch(', 'XMLHttpRequest','localStorage','sessionStorage','serviceWorker.register','document.cookie'))
assert sum((S/p).stat().st_size for p in ('manifest.json','pwa.js','pwa.css','app.html','relay_180.png','relay_192.png','relay_512.png'))<24000
route=(R/'payload/usr/share/ucode/luci/template/nightfall-relay/overview.ut').read_text()
assert 'data-nr-web-app' in route and 'pwa.js?v=1' in route
# With the optional native test root, exercise actual dispatched route/template
# and stock login markup using the native ucode executable. We deliberately do
# not inject credential fields or render a fake login in this CI path.
rendered={}; login={}
if args.stock:
 stock=args.stock.resolve(); uc=[str(stock/'lib/ld-musl-x86_64.so.1'),'--library-path',f'{stock}/lib:{stock}/usr/lib',str(stock/'usr/bin/ucode'),'-L',str(stock/'usr/lib/ucode')]
 helper=R/'tests/render_native_route.uc'
 for theme in ('bootstrap','nightfall-relay'):
  rendered[theme]=subprocess.check_output(uc+[str(helper),str(R),str(stock),'nightfall-relay','0','0',theme])
  assert b'data-nr-web-app' in rendered[theme] and 'Штатный обзор'.encode() in rendered[theme] and 'Веб-приложение для телефона'.encode() in rendered[theme]
  with tempfile.TemporaryDirectory() as d:
   t=Path(d)/'render-en.uc';t.write_text(helper.read_text().replace("lang: 'ru'", "lang: 'en'"))
   rendered_en=subprocess.check_output(uc+[str(t),str(R),str(stock),'nightfall-relay','0','0',theme])
  assert b'Stock overview' in rendered_en and b'Phone web app' in rendered_en and 'Штатный обзор'.encode() not in rendered_en
  # The existing helper owns a synthetic authenticated scope. Adapt only that
  # scope in a temporary test copy, leaving the actual stock login source intact.
  source=helper.read_text().replace("authsession: '00000000000000000000000000000000', authtoken: 'demo'",'authsession: null, authtoken: null').replace('blank_page: false,','blank_page: true, duser: \'test-user\', fuser: null,').replace("scope.include(old == '1' && route == 'nightfall-relay' ? 'view' : 'nightfall-relay/overview')","scope.include(`themes/${theme}/sysauth`)")
  with tempfile.TemporaryDirectory() as d:
   t=Path(d)/'render-login.uc';t.write_text(source)
   login[theme]=subprocess.check_output(uc+[str(t),str(R),str(stock),'nightfall-relay','0','0',theme])
  assert b'name="luci_password"' in login[theme] and b'name="luci_username"' in login[theme]
  assert b'data-nr-web-app' not in login[theme]
  assert (b'/nightfall-relay/cascade.css?v=relay-shell-1' in login[theme]) == (theme=='nightfall-relay')
 denied=subprocess.check_output(uc+[str(R/'tests/test_route.uc'),str(R/'payload/usr/share/ucode/luci/template/nightfall-relay/overview.ut')]);assert b'PASS' in denied
 print('PASS native ucode stock and optional Relay theme headers, actual Bootstrap login markup and separate route ACL')
else:
 stock=None
 for theme in ('bootstrap','nightfall-relay'):
  rendered[theme]=b'<!doctype html><html lang="ru"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="manifest" href="/stock-manifest"></head><body><p data-nr-web-app><a href="/luci-static/nightfall-relay/app.html?v=1">Phone app</a></p><script defer src="/luci-static/nightfall-relay/pwa.js?v=1"></script></body></html>'
  login[theme]=b'<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><form method="post"><input name="luci_username"><input name="luci_password" type="password"></form></body></html>'
 print('No stock root supplied: static browser test only; no native auth claim.')
state={'signed_in':False,'theme':'bootstrap','requests':[]}
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def send(self,data,typ,code=200):
  self.send_response(code);self.send_header('Content-Type',typ);self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
 def do_POST(self):
  state['requests'].append(('POST',self.path));self.send(b'{}','application/json',403)
 def do_GET(self):
  state['requests'].append(('GET',self.path));p=urlsplit(self.path).path
  if p==E:
   self.send((rendered if state['signed_in'] else login)[state['theme']],'text/html; charset=utf-8');return
  if p.startswith(P) and '/' not in p[len(P):]:
   f=S/p[len(P):]
  elif stock and p.startswith('/luci-static/') and '..' not in p.split('/'):
   # Use real stock LuCI assets for login rendering, but no real RPCs.
   f=stock/'www'/p.lstrip('/')
  else:
   self.send(b'', 'text/plain',404);return
  if f.is_file():self.send(f.read_bytes(),mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
  else:self.send(b'', 'text/plain',404)
server=ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_port}'
try:
 with sync_playwright() as pw:
  opts={'headless':True}
  if args.browser=='chromium' and os.environ.get('CHROMIUM'):opts.update(executable_path=os.environ['CHROMIUM'],args=['--no-sandbox'])
  browser=getattr(pw,args.browser).launch(**opts)
  if stock:
   # Isolate the stock section and reproduce ui.showModal's host without RPC.
   section=login['nightfall-relay'].decode().split('<section hidden>',1)[1].split('</section>',1)[0]
   for width,mode in [(320,'true'),(1280,'false')]:
    check=browser.new_page(viewport={'width':width,'height':650})
    check.set_content(f"""<!doctype html><html data-darkmode="{mode}" data-nr-shell-material="glass"><head>
      <link rel="stylesheet" href="{base}{P}cascade.css">
      <link rel="stylesheet" href="{base}{P}glass.css">
      <link rel="stylesheet" href="{base}{P}mobile.css" media="(max-width:854px)">
      </head><body class="modal-overlay-active"><div id="modal_overlay">
      <div class="modal login"><h4>Авторизация</h4>{section}</div></div></body></html>""")
    box=check.locator('.modal.login')
    assert 'blur(' in box.evaluate("n=>getComputedStyle(n).backdropFilter||getComputedStyle(n).webkitBackdropFilter")
    assert 'Nightfall Relay' in box.evaluate("e=>getComputedStyle(e,'::before').content")
    assert box.evaluate('e=>e.scrollWidth<=e.clientWidth && e.getBoundingClientRect().right<=innerWidth')
    for item in ['#luci_username','#luci_password','button.important']:
     field=box.locator(item); assert field.is_visible() and field.bounding_box()['height']>=44
    assert box.locator('form').get_attribute('method')=='post'
    assert box.locator('#luci_password').get_attribute('autocomplete')=='current-password'
    check.close()
  for width in (320,390):
   for theme in ('bootstrap','nightfall-relay'):
    state['theme']=theme;state['signed_in']=False
    context=browser.new_context(viewport={'width':width,'height':844},locale='en-US',color_scheme='dark',is_mobile=True,has_touch=True)
    context.add_init_script("try {localStorage.setItem('nightfall-relay:material','glass')} catch {}")
    page=context.new_page();external=[]
    page.on('request',lambda r:external.append(r.url) if not r.url.startswith(base+'/') else None)
    count=len(state['requests']);page.goto(base+P+'app.html?v=1')
    assert page.get_by_role('heading',name='Your router on your phone').is_visible()
    assert page.locator('link[rel=manifest]').get_attribute('href')=='manifest.json?v=1'
    assert page.locator('meta[name=viewport]').get_attribute('content').endswith('viewport-fit=cover')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    # Browser automation does not provide hardware safe-area values; exercise
    # the exact production CSS variables with conservative iPhone notch insets.
    page.evaluate("document.documentElement.style.setProperty('--nr-app-top','59px');document.documentElement.style.setProperty('--nr-app-bottom','34px')")
    assert page.locator('main').bounding_box()['y']>=59
    assert page.evaluate('parseFloat(getComputedStyle(document.body).paddingBottom)>=34')
    assert page.get_by_role('link',name='Open Nightfall Relay').bounding_box()['height']>=44
    page.evaluate("""()=>{window.promptCount=0;const ev=new Event('beforeinstallprompt',{cancelable:true});ev.prompt=()=>{window.promptCount++;return Promise.resolve()};window.dispatchEvent(ev)}""")
    assert page.get_by_role('button',name='Install app').is_visible() and page.evaluate('promptCount')==0
    page.get_by_role('button',name='Install app').click();assert page.evaluate('promptCount')==1
    assert all(m=='GET' and urlsplit(p).path.startswith(P) for m,p in state['requests'][count:]),state['requests'][count:]
    page.get_by_role('link',name='Open Nightfall Relay').click();page.wait_for_url(base+E)
    assert page.locator('input[name=luci_password]').count()==1
    if args.stock:
     assert (page.locator('html').get_attribute('data-nr-shell-material')=='glass')==(theme=='nightfall-relay')
     assert page.locator('#nr-glass-css').count()==int(theme=='nightfall-relay')
    assert page.locator('[data-nr-web-app]').count()==0
    # The fixture alone changes auth state; no PWA code sees or stores a password.
    state['signed_in']=True;page.reload();page.wait_for_selector('html.nr-pwa-dashboard',state='attached')
    assert page.locator('link[rel=manifest]').count()==1
    assert page.locator('link[rel=manifest]').get_attribute('href')==P+'manifest.json?v=1'
    assert page.locator('link[rel=apple-touch-icon]').get_attribute('sizes')=='180x180'
    assert page.locator('meta[name=viewport]').get_attribute('content').endswith('viewport-fit=cover')
    assert page.locator('[data-nr-web-app] a').is_visible()
    state['signed_in']=False;page.reload();assert page.locator('input[name=luci_password]').count()==1
    assert page.locator('[data-nr-web-app]').count()==0 and not external,external
    context.close()
   # Emulate older iOS opening the saved public launcher URL directly in standalone.
   state['signed_in']=False;state['theme']='bootstrap';context=browser.new_context(viewport={'width':width,'height':844},locale='ru-RU',is_mobile=True,has_touch=True)
   context.add_init_script("Object.defineProperty(navigator,'standalone',{get:()=>true});")
   page=context.new_page();page.goto(base+P+'app.html?v=1');page.wait_for_url(base+E)
   assert page.locator('input[name=luci_password]').count()==1
   state['signed_in']=True;page.reload();page.wait_for_selector('html.nr-pwa-dashboard',state='attached')
   assert not page.locator('[data-nr-web-app]').is_visible()
   context.close()
   print('PASS',args.browser,width,'native login entry/re-entry, standalone launch, metadata, launcher viewport and install opt-in')
  browser.close()
finally:
 server.shutdown();server.server_close()
