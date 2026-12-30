#!/usr/bin/env python3
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import argparse, json, os, subprocess, threading, copy, time
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
P=argparse.ArgumentParser()
P.add_argument('--project',type=Path,required=True)
P.add_argument('--stock',type=Path,required=True)
P.add_argument('--browser', choices=['chromium','webkit'],default='chromium');P.add_argument('--output',type=Path,required=True)
P.add_argument('--quick',action='store_true');P.add_argument('--routes',nargs='*');P.add_argument('--widths',type=int,nargs='+',default=[320,390,768,1280]);P.add_argument('--tones',nargs='+',default=['light','dark']);P.add_argument('--materials',nargs='+',default=['glass','fluent']);P.add_argument('--layout-only',action='store_true');P.add_argument('--strict',action='store_true');P.add_argument('--tabs',action='store_true');P.add_argument('--shell-controls',action='store_true');P.add_argument('--populated',action='store_true');P.add_argument('--extras',action='store_true')
a=P.parse_args();R=a.project.resolve();S=a.stock.resolve();d=a.output;d.mkdir(parents=True,exist_ok=True)
uc=[str(S/'lib/ld-musl-x86_64.so.1'),'--library-path',f'{S}/lib:{S}/usr/lib',str(S/'usr/bin/ucode'),'-L',str(S/'usr/lib/ucode')]
src={}
for p in (S/'usr/share/luci/menu.d').glob('*.json'):src.update(json.loads(p.read_text()))
routes={k:v['action']['path'] for k,v in src.items() if k.startswith('admin/') and v.get('action',{}).get('type')=='view' and (S/'www/luci-static/resources/view'/ (v['action']['path']+'.js')).exists()}
# Unsupported standalone legacy swconfig/iptables entries are excluded;
# the installed nested nftables/iptables compatibility view is still tested.
exclude={'admin/network/switch','admin/status/iptables'}
routes={k:v for k,v in routes.items() if k not in exclude}
def leaf():return {'satisfied':True,'children':{}}
menu=leaf()
for key,v in src.items():
 if '*' in key or not v.get('title'):continue
 node=menu
 for part in key.split('/'):node=node['children'].setdefault(part,leaf())
 node.update(title=v['title'],order=v.get('order',999))
def sec(id,typ,**values):return {'.name':id,'.type':typ,'.anonymous':False,'.index':0,**values}
config={
 'dhcp':{'dns':sec('dns','dnsmasq',domain='lan',local='/lan/',localservice='1',domainneeded='1',boguspriv='1',authoritative='1'), 'lan':sec('lan','dhcp',interface='lan',start='100',limit='150',leasetime='12h')},
 'network':{'lan':sec('lan','interface',proto='static',ipaddr='192.0.2.1',netmask='255.255.255.0',device='br-lan'), 'wan':sec('wan','interface',proto='dhcp',device='eth0'), 'br':sec('br','device',name='br-lan',type='bridge',ports=['eth1'])},
 'system':{'main':sec('main','system',hostname='RE3000-demo',timezone='UTC',zonename='UTC')},
 'wireless':{'radio0':sec('radio0','wifi-device',type='mac80211',band='2g',channel='6',htmode='HE20'),'ap0':sec('ap0','wifi-iface',device='radio0',mode='ap',ssid='DEMO-WIFI',network='lan',encryption='psk2')},
 'firewall':{'defaults':sec('defaults','defaults',input='ACCEPT',output='ACCEPT',forward='REJECT'),'lan':sec('lan','zone',name='lan',network=['lan'],input='ACCEPT',output='ACCEPT',forward='ACCEPT'),'wan':sec('wan','zone',name='wan',network=['wan'],input='REJECT',output='ACCEPT',forward='REJECT')},
 'luci':{'main':sec('main','core',lang='auto',mediaurlbase='/luci-static/nightfall-relay'),'themes':sec('themes','internal',NightfallRelay='/luci-static/nightfall-relay',Bootstrap='/luci-static/bootstrap')},
 'attendedsysupgrade':{'server':sec('server','server',url='https://invalid.example.invalid'),'client':sec('client','client',advanced_mode='0'),'owut':sec('owut','owut',rootfs_size='0')},
 'dropbear':{'cfg1':sec('cfg1','dropbear',Port='22',PasswordAuth='on',RootPasswordAuth='on')},
}
calls=set(); writes=[]
def rpc(req):
 if req.get('method')=='list':return {'jsonrpc':'2.0','id':req['id'],'result':[]}
 _,o,f,x=(req.get('params') or [None,None,None,{}]);x=x or {};calls.add((o,f));res={}
 if o=='uci' and f=='get':res={'values':config.get(x.get('config'),{})}
 elif o=='uci' and f=='changes':res={'changes':{}}
 elif o=='uci' and f=='add':res={'section':'cfg99fixture'};writes.append((o,f))
 elif a.populated and o=='luci' and f=='getProcessList':res={'result':[{'PID':42,'USER':'root','COMMAND':'/usr/bin/demo-read-only-process --synthetic-label','%CPU':0.3,'%MEM':1.2},{'PID':88,'USER':'nobody','COMMAND':'/usr/sbin/demo-telemetry','%CPU':0.1,'%MEM':0.9}]}
 elif o=='luci' and f=='getConntrackHelpers':res={'result':[{'name':'ftp','description':'FTP'}]}
 elif o=='luci' and f=='getFeatures':res={'apk':True,'firewall4':True,'dnsmasq':{'nftset':True,'dnssec':True,'auth':True,'dhcp':True},'ipv6':True,'rpcd':True}
 elif o=='session' and f=='access':res={'access':True}
 elif o=='file' and f=='list':res={'entries':[]}
 elif o=='file' and f=='read':res={'data':''}
 elif o=='file' and f=='exec':
  log='Dec 30 16:00:00 demo daemon.info test: synthetic log message\nDec 30 16:00:01 demo daemon.warn test: synthetic warning\n' if a.populated and str(x.get('command','')).endswith('logread') else ''
  res={'code':0,'stdout':log,'stderr':''}
 elif o=='network' and f=='get_proto_handlers':res={'static':{'no_device':False},'dhcp':{'no_device':False}}
 elif o=='network.interface' and f=='dump':res={'interface':[{'interface':'lan','up':True,'device':'br-lan','l3_device':'br-lan','proto':'static','ipv4-address':[{'address':'192.0.2.1','mask':24}]}]}
 elif o=='rpc-sys' and f=='packagelist':res={'packages':{'luci-app-attendedsysupgrade':'demo'}}
 elif o=='system' and f=='board':res={'hostname':'RE3000-demo','model':'Cudy RE3000','release':{'description':'OpenWrt 25.12.7','version':'25.12.7','revision':'fixture','target':'mediatek/filogic'},'board_name':'cudy,re3000-v1','kernel':'6.12.74','rootfs_type':'squashfs'}
 elif o=='system' and f=='info':res={'uptime':17200,'localtime':1767000000,'memory':{'total':128*1024**2,'free':65*1024**2,'available':75*1024**2},'load':[100,100,100]}
 elif o=='network.device' and f=='status':res={'br-lan':{'type':'bridge','up':True,'macaddr':'02:00:00:aa:bb:01','statistics':{'rx_bytes':12345,'tx_bytes':5678}},'eth0':{'type':'ethernet','up':True}}
 elif o=='network.wireless' and f=='status':res={'radio0':{'up':True,'config':{'channel':'6','band':'2g','htmode':'HE20'},'interfaces':[{'section':'ap0','ifname':'phy0-ap0','config':{'ssid':'DEMO-WIFI','network':['lan'],'mode':'ap'}}]}}
 return {'jsonrpc':'2.0','id':req.get('id'),'result':[0,res]}
rendered={}
for k,v in routes.items():
 rendered[k]=subprocess.check_output(uc+[str(Path(__file__).with_name('render_native_page.uc')),str(R),str(S),k,'0','0','nightfall-relay',v])
class Server(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def emit(self,data,typ,code=200):
  self.send_response(code);self.send_header('Content-Type',typ);self.send_header('Content-Length',str(len(data)));self.end_headers()
  try:self.wfile.write(data)
  except (BrokenPipeError,ConnectionResetError):pass
 def do_POST(self):
  body=self.rfile.read(int(self.headers['Content-Length']));
  try:req=json.loads(body)
  except (ValueError,TypeError):
   # Package list CGI is simulated, never call a real process or network.
   from urllib.parse import unquote_plus
   data=unquote_plus(body.decode(errors='replace'))
   if 'package-manager-call' in data and ('list-available' in data or 'list-installed' in data):
    if a.populated:
     packages=[{'name':'demo-network-diagnostics-with-a-long-label','version':'1.2-r1','file-size':32768,'description':'Synthetic diagnostic example; not a real package'},{'name':'demo-telemetry','version':'2.0-r1','file-size':24576,'description':'Synthetic read-only telemetry'}]
     if 'list-installed' in data:packages=[{**packages[1],'version':'1.9-r1','status':['installed']}]
     self.emit(json.dumps(packages).encode(),'text/plain');return
    self.emit(b'', 'text/plain');return
   self.emit(b'', 'text/plain',403);return
  self.emit(json.dumps([rpc(z) for z in req] if isinstance(req,list) else rpc(req)).encode(),'application/json')
 def do_GET(self):
  q=urlsplit(self.path).path
  if q=='/cgi-bin/luci/admin/menu':self.emit(json.dumps(menu).encode(),'application/json');return
  if q.startswith('/cgi-bin/luci/admin/translations/'):self.emit(b'window.TR={};','application/javascript');return
  k=q.removeprefix('/cgi-bin/luci/')
  if k in rendered:self.emit(rendered[k],'text/html; charset=utf-8');return
  if q.startswith('/luci-static/') and '..' not in q:
   f=R/'payload/www'/q.lstrip('/');f=f if f.is_file() else S/'www'/q.lstrip('/')
   if f.is_file():
    self.emit(f.read_bytes(),{'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.gif':'image/gif','.woff2':'font/woff2'}.get(f.suffix,'application/octet-stream'));return
   if q.endswith('/mobile.css'):
    self.emit(b'','text/css');return
  self.emit(b'not found','text/plain',404)
server=ThreadingHTTPServer(('127.0.0.1',0),Server);threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}/cgi-bin/luci/'
result=[]
try:
 with sync_playwright() as pw:
  br=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or pw.chromium.executable_path,args=['--no-sandbox','--disable-dev-shm-usage']) if a.browser=='chromium' else pw.webkit.launch()
  cases=[(1280,'light','glass')] if a.quick else [(w,t,m) for w in a.widths for t in a.tones for m in a.materials]
  for k in (a.routes or list(routes)):
   for w,t,m in cases:
    ctx=br.new_context(viewport={'width':w,'height':840},color_scheme=t,reduced_motion='reduce')
    pg=ctx.new_page();err=[];pg.on('pageerror',lambda e:err.append(getattr(e,'stack',None) or str(e)))
    pg.add_init_script(f"if(!localStorage.getItem('nightfall-relay:material'))localStorage.setItem('nightfall-relay:material','{m}');if(!localStorage.getItem('nightfall-relay:skin'))localStorage.setItem('nightfall-relay:skin','{t}');")
    row={'route':k,'width':w,'tone':t,'material':m}
    try:
     pg.route('**/*',lambda route: route.continue_() if route.request.url.startswith(base.split('/cgi-bin/',1)[0]+'/') else route.abort())
     pg.goto(base+k,wait_until='domcontentloaded',timeout=15000)
     pg.wait_for_function("document.querySelector('#view') && !document.querySelector('#view > .spinning') && document.querySelector('#view').children.length",timeout=12000)
     pg.evaluate("()=>document.fonts.ready")
     if m=='glass':pg.wait_for_function("document.querySelector('#nr-glass-css')?.sheet != null",timeout=5000)
     row.update(pg.evaluate("""()=>{let v=document.querySelector('#view'),n=v.querySelector('.cbi-section'),s=n&&getComputedStyle(n);return {text:v.innerText.slice(0,200),sections:v.querySelectorAll('.cbi-section').length,buttons:v.querySelectorAll('button,.cbi-button').length,fields:v.querySelectorAll('input,select,textarea,.cbi-dropdown').length,overflow:document.documentElement.scrollWidth-innerWidth,overflowNodes:[...document.querySelectorAll('#view *')].map(e=>({e,r:e.getBoundingClientRect()})).filter(x=>x.r.width>0&&x.r.right>innerWidth+2).sort((a,b)=>b.r.right-a.r.right).slice(0,8).map(x=>[x.e.tagName,x.e.className.toString().slice(0,100),Math.round(x.r.right),Math.round(x.r.width)]),card:s&&{background:s.backgroundColor,blur:s.backdropFilter,radius:s.borderRadius},alerts:[...v.querySelectorAll('.alert-message')].map(e=>e.innerText.slice(0,120)),errors:[...document.querySelectorAll('#view .alert-message.error')].map(e=>e.innerText.slice(0,200))}}"""))
     if k in ('admin/network/firewall/zones','admin/network/network'):
      row['actions']=pg.evaluate("""()=>[...document.querySelectorAll('#view .cbi-section-actions button,#view .cbi-section-actions .cbi-button')].filter(e=>e.getBoundingClientRect().width>0).slice(0,12).map(e=>{let s=getComputedStyle(e),b=e.getBoundingClientRect(),p=e.parentElement,ps=getComputedStyle(p),r=p.getBoundingClientRect();return {text:e.innerText,cls:e.className,w:b.width,h:b.height,display:s.display,whiteSpace:s.whiteSpace,wordBreak:s.wordBreak,overflowWrap:s.overflowWrap,minWidth:s.minWidth,maxWidth:s.maxWidth,flex:s.flex,parent:p.className,parentWidth:r.width,parentDisplay:ps.display,parentFlex:ps.flex,parentWrap:ps.flexWrap}})""")
     if a.populated and k=='admin/status/processes':
      pg.get_by_text('/usr/bin/demo-read-only-process --synthetic-label',exact=True).wait_for(timeout=5000)
     if a.populated and k=='admin/system/package-manager':
      pg.get_by_text('demo-network-diagnostics-with-a-long-label',exact=True).wait_for(timeout=5000)
     if k=='admin/system/system' and w==1280 and a.browser=='chromium':
      card=pg.locator('#view .cbi-section:visible').first
      card.scroll_into_view_if_needed()
      pg.evaluate("""()=>{const n=document.querySelector('#view .cbi-section'); const r=n.getBoundingClientRect();const i=document.createElement('i');i.id='optic-probe';i.style.cssText='position:fixed;pointer-events:none;background:repeating-linear-gradient(90deg,#090909 0 4px,#f9f9f9 4px 8px);z-index:-1;';Object.assign(i.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});n.before(i)}""")
      import base64,statistics
      r=card.bounding_box();x=int(r['x']+r['width']*.75);y=int(r['y']+7)
      def pixels():
       png=pg.screenshot(clip={'x':x,'y':y,'width':64,'height':5},animations='disabled')
       return pg.evaluate("""async(data)=>{const a=new Image();a.src='data:image/png;base64,'+data;await a.decode();const c=document.createElement('canvas');c.width=a.width;c.height=a.height;let g=c.getContext('2d');g.drawImage(a,0,0);let q=g.getImageData(0,0,c.width,c.height).data;return Array.from({length:c.width},(_,x)=>{let v=0;for(let y=0;y<c.height;y++){let i=4*(y*c.width+x);v+=q[i]*.2126+q[i+1]*.7152+q[i+2]*.0722}return v/c.height})}""",base64.b64encode(png).decode())
      orig=card.get_attribute('style');smooth=statistics.pstdev(pixels())
      card.evaluate("e=>{e.style.setProperty('backdrop-filter','none','important');e.style.setProperty('-webkit-backdrop-filter','none','important')}")
      sharp=statistics.pstdev(pixels());card.evaluate("(e,s)=>s===null?e.removeAttribute('style'):e.setAttribute('style',s)",orig);pg.locator('#optic-probe').evaluate('n=>n.remove()')
      row['optical']={'sharp':round(sharp,2),'smooth':round(smooth,2),'pass':sharp>12 and smooth<sharp*.35 if m=='glass' else abs(sharp-smooth)<2}
     row['tabs']=[]
     if a.tabs:
      # Traverse actual in-page tabs, not top-level routing links. Record only
      # clicked panels; never call save/apply or synthetic view rendering.
      pg.evaluate("""()=>[...document.querySelectorAll('#view ul.cbi-tabmenu')].forEach((n,i)=>n.dataset.auditTab=String(i))""")
      def traverse(groups):
       for gid in groups:
        menu=pg.locator(f'ul[data-audit-tab="{gid}"]')
        if not menu.is_visible():continue
        links=menu.locator(':scope > li > a')
        for ti in range(links.count()):
         tab=links.nth(ti)
         if not tab.is_visible():continue
         name=tab.inner_text();url0=pg.url
         try:
          tab.click(timeout=2500);pg.wait_for_timeout(80)
          entry=tab.evaluate("""a=>{let l=a.parentElement,m=l.parentElement,n=m.nextElementSibling,p=n&&[...n.children].find(e=>e.dataset.tab===l.dataset.tab);return {active:l.classList.contains('cbi-tab'),tab:l.dataset.tab||l.dataset.mode,overflow:document.documentElement.scrollWidth-innerWidth,nested:p?[...p.querySelectorAll('ul[data-audit-tab]')].filter(e=>e.closest('[data-tab-title]')===p).map(e=>e.dataset.auditTab):[]}}""")
          nested=entry.pop('nested');row['tabs'].append({'name':name,'sameRoute':pg.url.split('#')[0]==url0.split('#')[0],**entry})
          traverse(nested)
         except Exception as e:row['tabs'].append({'name':name,'error':str(e).splitlines()[0]})
      traverse(pg.evaluate("""()=>[...document.querySelectorAll('#view ul[data-audit-tab]')].filter(e=>!e.closest('[data-tab-title]')).map(e=>e.dataset.auditTab)"""))
     if a.shell_controls:
      root=pg.locator('html');toggle=pg.locator('header .nr-shell-glass');palette=pg.locator('header .nr-shell-tools select')
      assert toggle.count()==1 and palette.count()==1
      if w<768:pg.locator('header .nr-shell-burger').click(timeout=2500)
      toggle.click(timeout=2500);target='glass' if m=='fluent' else 'fluent'
      pg.wait_for_function("document.documentElement.dataset.nrShellMaterial==="+json.dumps(target))
      palette.select_option('dark' if t=='light' else 'light');targettone='true' if t=='light' else 'false'
      pg.wait_for_function("document.documentElement.dataset.darkmode==="+json.dumps(targettone))
      # Reload a different actual native route, retaining the changed preference.
      pg.goto(base+'admin/system/system',wait_until='domcontentloaded')
      pg.wait_for_function("document.documentElement.dataset.nrShellMaterial==="+json.dumps(target))
      pg.wait_for_function("document.documentElement.dataset.darkmode==="+json.dumps(targettone))
      if w<768:pg.locator('header .nr-shell-burger').click()
      anchor=pg.locator('#topmenu > li.dropdown > a.menu[href="#"]:visible').first
      anchor.wait_for(state='visible',timeout=3000);flyout=anchor.locator('..').locator(':scope > .dropdown-menu')
      anchor.click();flyout.wait_for(state='visible');anchor.click();flyout.wait_for(state='hidden')
      anchor.click();flyout.wait_for(state='visible');pg.keyboard.press('Escape');flyout.wait_for(state='hidden')
      assert anchor.get_attribute('aria-expanded')=='false'
      row['shell-controls']='PASS'
     row['openings']=[]
     # Click only non-destructive controls, using the stock UI class and handlers.
     def opening(kind, trigger, target):
      try:
       trigger.scroll_into_view_if_needed(timeout=5000)
       trigger.click(timeout=5000)
       target.wait_for(state='visible',timeout=7000)
       pg.wait_for_timeout(250)
       stat=target.evaluate("""e=>{let s=getComputedStyle(e),b=e.getBoundingClientRect();return {text:e.innerText.slice(0,100),bg:s.backgroundColor,blur:s.backdropFilter,radius:s.borderRadius,ink:s.color,rect:[b.left,b.top,b.right,b.bottom],within:b.x>=-2&&b.right<=innerWidth+2&&b.y>=-2&&b.bottom<=innerHeight+2,scroll:e.scrollWidth-e.clientWidth}}""")
       if a.quick or k in ('admin/network/dns','admin/system/system','admin/network/network'):
        pg.screenshot(path=str(d/(k.replace('/','-')+f'-{w}-{t}-{m}-{kind}.png')),animations='disabled')
       pg.keyboard.press('Escape')
       if target.is_visible():
        if kind in ('edit-dialog','upload-dialog','package-config','install-confirmation'):
         import re
         cancel=target.locator('button,.btn').filter(has_text=re.compile(r'^(Cancel|Dismiss|Close|Cancel Upload)$')).first
         if cancel.count():cancel.click(timeout=3000)
        elif kind=='mobile-menu':trigger.click(timeout=3000)
        else:pg.mouse.click(w-5,120)
       target.wait_for(state='hidden',timeout=3000)
       pg.wait_for_timeout(120)
       stat['closed']=True
       if kind in ('edit-dialog','upload-dialog','package-config','install-confirmation'):
        try:expect(trigger).to_be_focused(timeout=2000)
        except AssertionError:pass
       stat['focusRestored']=trigger.evaluate('e=>document.activeElement===e')
       row['openings'].append({'kind':kind,**stat})
      except Exception as e:row['openings'].append({'kind':kind,'error':str(e).splitlines()[0]})
     if not a.layout_only:
      native=pg.locator('#topmenu > li.dropdown > a.menu:visible').first
      if native.count() and w>=768:
       try:
        native.hover(timeout=1400)
        flyout=pg.locator('#topmenu > li.dropdown:hover > .dropdown-menu').first
        flyout.wait_for(state='visible',timeout=1600)
        row['openings'].append({'kind':'native-menu',**flyout.evaluate("""e=>{let s=getComputedStyle(e),b=e.getBoundingClientRect();return {bg:s.backgroundColor,blur:s.backdropFilter,radius:s.borderRadius,ink:s.color,within:b.x>=-2&&b.right<=innerWidth+2}}""")})
        pg.mouse.move(w-5,120);pg.keyboard.press('Escape')
       except Exception as e:row['openings'].append({'kind':'native-menu','error':str(e).splitlines()[0]})
      if w<768:
       burger=pg.locator('header .nr-burger:visible').first
       if burger.count():opening('mobile-menu',burger,pg.locator('header #topmenu:visible').first)
      field=pg.locator('#view .cbi-dropdown:not(.btn):not(.cbi-button):visible span.open:visible').first
      if k=='admin/network/dns':
       cache=pg.locator('#view .cbi-tabmenu > li[data-tab=cache] > a').first
       cache.click(timeout=3000);pg.wait_for_timeout(120)
       field=pg.locator('[id="cbid.dhcp.dns.cache_rr"] span.open:visible').first
      if field.count():opening('dropdown',field,pg.locator('.cbi-dropdown[open] > ul.dropdown:visible').first)
      act=pg.locator('.cbi-page-actions .cbi-dropdown:visible span.open:visible').first
      if act.count():opening('save-options',act,pg.locator('.cbi-dropdown[open] > ul.dropdown:visible').first)
      # Stock Edit opens an editor dialog; no Save/Apply/Remove is clicked.
      edit=pg.get_by_role('button',name='Edit',exact=True).first
      if edit.count() and edit.is_visible():opening('edit-dialog',edit,pg.locator('#modal_overlay .modal:visible').first)
      if k=='admin/system/package-manager':
       import re
       upload=pg.get_by_role('button',name=re.compile('Upload Package')).first
       if upload.count() and upload.is_visible():opening('upload-dialog',upload,pg.locator('#modal_overlay .modal:visible').first)
       configure=pg.get_by_role('button',name=re.compile('Configure (apk|opkg)')).first
       if configure.count() and configure.is_visible():opening('package-config',configure,pg.locator('#modal_overlay .modal:visible').first)
      if a.extras:
       if k=='admin/system/package-manager':
        # The real stock handler only prepares a confirmation. We never
        # press Install; the URL cannot be reached by the loopback fixture.
        import re
        inp=pg.locator('input[name=install]')
        inp.fill('https://example.invalid/demo.apk')
        opening('install-confirmation',pg.get_by_role('button',name='OK',exact=True),pg.locator('#modal_overlay .modal:visible').first)
        tip=pg.locator('#view [data-tooltip]:visible').first
        if tip.count():
         try:
          tip.hover(timeout=3000);pg.wait_for_function("getComputedStyle(document.querySelector('body > .cbi-tooltip')).opacity==='1'")
          tooltip=pg.locator('body > .cbi-tooltip')
          row['extras']=[{'kind':'native-tooltip',**tooltip.evaluate("""e=>{let s=getComputedStyle(e),b=e.getBoundingClientRect();return {text:e.innerText,bg:s.backgroundColor,blur:s.backdropFilter,radius:s.borderRadius,ink:s.color,within:b.x>=-2&&b.right<=innerWidth+2&&b.y>=-2&&b.bottom<=innerHeight+2}}""")}]
          pg.screenshot(path=str(d/(k.replace('/','-')+f'-{w}-{t}-{m}-tooltip.png')),animations='disabled')
          pg.mouse.move(w-5,10)
         except Exception as e:row['extras']=[{'kind':'native-tooltip','error':str(e).splitlines()[0]}]
        # Real stock LuCI notification component; synthetic diagnostic text.
        pg.evaluate("()=>L.ui.addNotification('Demo notice',E('p','Synthetic UI-only notification'),'warning')")
        note=pg.locator('#maincontent > .alert-message').first
        note.wait_for(state='visible')
        row.setdefault('extras',[]).append({'kind':'native-notification',**note.evaluate("""e=>{let s=getComputedStyle(e),b=e.getBoundingClientRect();return {text:e.innerText,bg:s.backgroundColor,blur:s.backdropFilter,radius:s.borderRadius,ink:s.color,within:b.x>=-2&&b.right<=innerWidth+2}}""")})
        pg.screenshot(path=str(d/(k.replace('/','-')+f'-{w}-{t}-{m}-notice.png')),animations='disabled')
        note.get_by_role('button',name='Dismiss').click(timeout=5000)
        pg.wait_for_timeout(500)
     if a.quick or not a.layout_only and k in ('admin/network/dns','admin/system/system','admin/network/network','admin/network/firewall/zones'):
      pg.screenshot(path=str(d/(k.replace('/','-')+f'-{w}-{t}-{m}.png')),animations='disabled')
    except Exception as e:row['error']=str(e).splitlines()[0]
    # Stock ui.uploadFile rejects with the precise cancellation error after
    # Escape. Explicitly record it, only if actual upload dialog was opened.
    row['expectedCancel']=[e for e in err if e.startswith('Error: Upload has been cancelled') and any(o['kind']=='upload-dialog' and not o.get('error') for o in row.get('openings',[]))]
    row['pageerrors']=[e for e in err if e not in row['expectedCancel']];result.append(row);print(json.dumps(row,ensure_ascii=False),flush=True);ctx.close()
    (d/'audit.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
  br.close()
finally:server.shutdown();server.server_close();(d/'calls.json').write_text(json.dumps(sorted([str(x) for x in calls]),indent=2))

fail=[]
if any(o=='uci' and f not in ('get','changes') for o,f in calls):fail.append(['unexpected UCI mutation request',sorted(str(x) for x in calls if x[0]=='uci')])
for row in result:
 if row.get('error') or row.get('pageerrors') or row.get('overflow',0)>1 or row.get('errors'):fail.append([row['route'],row['width'],row['tone'],row['material'],'page'])
 if row.get('optical') and not row['optical']['pass']:fail.append([row['route'],row['width'],row['tone'],row['material'],'optical'])
 for tab in row.get('tabs',[]):
  if tab.get('error') or not tab.get('active') or not tab.get('sameRoute') or tab.get('overflow',0)>1:fail.append([row['route'],row['width'],row['tone'],row['material'],'tab',tab.get('name')])
 if not a.layout_only:
  required={'admin/system/system':['save-options'],'admin/system/admin/dropbear':['dropdown','save-options'],'admin/network/dns':['dropdown','save-options'],'admin/network/network':['edit-dialog','save-options'],'admin/network/firewall/zones':['edit-dialog','save-options'],'admin/system/package-manager':['upload-dialog','package-config']}.get(row['route'],[])
  if a.extras and row['route']=='admin/system/package-manager':required+=['install-confirmation']
  required=required+(['native-menu'] if row['width']>=768 else ['mobile-menu'])
  seen={o['kind'] for o in row.get('openings',[]) if not o.get('error')}
  for missing in set(required)-seen:fail.append([row['route'],row['width'],row['tone'],row['material'],missing,'required opening missing'])
 for action in row.get('actions',[]):
  if action['text'] in ('Edit','Delete') and (action['h']>44 or action['whiteSpace']!='nowrap'):fail.append([row['route'],row['width'],row['tone'],row['material'],'action wrap',action['text'],action['h']])
 for o in row.get('openings',[]):
  if o.get('error'):continue  # unavailable controls reported verbatim, not counted as passes
  if not o.get('within',False) or o.get('scroll',0)>2:fail.append([row['route'],row['width'],row['tone'],row['material'],o['kind'],'geometry'])
  if o['kind'] in ('edit-dialog','upload-dialog','package-config','install-confirmation') and not o.get('focusRestored'):fail.append([row['route'],row['width'],row['tone'],row['material'],o['kind'],'focus not restored'])
  if o['kind']!='native-menu' and not o.get('closed'):fail.append([row['route'],row['width'],row['tone'],row['material'],o['kind'],'did not close'])
  if o['kind']!='mobile-menu':
   glass=row['material']=='glass'
   if ('blur(' in o.get('blur',''))!=glass:fail.append([row['route'],row['width'],row['tone'],row['material'],o['kind'],'material'])
 if a.extras and row['route']=='admin/system/package-manager':
  for kind in ('native-tooltip','native-notification'):
   item=next((x for x in row.get('extras',[]) if x['kind']==kind),None)
   if not item or item.get('error') or not item.get('within') or ('blur(' in item.get('blur',''))!=(row['material']=='glass'):fail.append([row['route'],row['width'],row['tone'],row['material'],kind,'missing or invalid material/geometry'])
summary={'routes':len(routes),'cases':len(result),'passedPage':sum(not(x.get('error') or x.get('pageerrors') or x.get('overflow',0)>1 or x.get('errors')) for x in result),'tabsOpened':sum(len(r.get('tabs',[])) for r in result),'popupOpenings':sum(not o.get('error') for r in result for o in r.get('openings',[])), 'unavailableOpenings':[{'route':r['route'],'width':r['width'],'tone':r['tone'],'material':r['material'],**o} for r in result for o in r.get('openings',[]) if o.get('error')],'failures':fail}
(d/'summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2));print('SUMMARY',json.dumps(summary,ensure_ascii=False),flush=True)
if a.strict and fail:raise SystemExit(1)
