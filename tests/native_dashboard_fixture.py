"""Shipped OpenWrt Ucode templates, stock LuCI loader, synthetic RPC; loopback only."""
import copy, json, subprocess, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit
from test_snapshot import fixture, run

def start_native(stock,R,theme='bootstrap'):
 uc=[str(stock/'lib/ld-musl-x86_64.so.1'),'--library-path',f'{stock}/lib:{stock}/usr/lib',str(stock/'usr/bin/ucode'),'-L',str(stock/'usr/lib/ucode')]
 routes=('overview','nightfall-relay')
 rendered={route:subprocess.check_output(uc+[str(R/'tests/render_native_route.uc'),str(R),str(stock),route,'0','0',theme]) for route in routes}
 native_overview=subprocess.check_output(uc+[str(R/'tests/render_native_route.uc'),str(R),str(stock),'overview','0','1',theme])
 def leaf(title,children=None):return {'title':title,'children':children or {},'satisfied':True}
 menu=leaf('',{'admin':leaf('Администрирование',{'status':leaf('Статус',{'overview':leaf('Обзор'),'nightfall-relay':leaf('Nightfall Relay')}),'system':leaf('Система',{'system':leaf('Система')}),'network':leaf('Сеть',{'network':leaf('Интерфейсы')}),'logout':leaf('Выход')})})
 # Real LuCI's menu JSON has an order; a schematic without it moves
 # "Log out" ahead of Status by pure alphabetical coincidence.
 for index,node in enumerate(menu['children']['admin']['children'].values(),1):node['order']=10*index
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
   elif obj=='nightfall.relay' and meth in ('history','clientHistory'):d=state.history or {'version':1,'state':'ok','now':int(time.time()),'samples':[],'radios':[],'events':[],'complete':True}
   elif obj=='nightfall.relay' and meth=='ledNight':self.leds.append(arg);d={'ok':True}
   elif obj=='nightfall.relay.update' and meth=='status':d=self.status
   elif obj=='nightfall.relay.update' and meth=='check':self.status=copy.deepcopy(offer);d=self.status
   elif obj=='nightfall.relay.update' and meth=='install':self.installs.append(arg);self.status={**offer,'state':'installing'};d={'accepted':True}
   elif obj=='file' and meth=='list':d={'entries':[]}
   return {'jsonrpc':'2.0','id':req.get('id'),'result':[code,d]}
 state=State();state.reset();state.offer=offer;state.history=None
 class Server(BaseHTTPRequestHandler):
  def log_message(self,*a):pass
  def emit(self,data,typ,code=200):
   self.send_response(code);self.send_header('Content-Type',typ);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(data)
  def do_POST(self):
   req=json.loads(self.rfile.read(int(self.headers['Content-Length'])));self.emit(json.dumps([state.rpc(r) for r in req] if isinstance(req,list) else state.rpc(req)).encode(),'application/json')
  def do_GET(self):
   parts=urlsplit(self.path);q=parts.path
   if q=='/cgi-bin/luci/admin/status/overview' and parse_qs(parts.query).get('stock')==['1']:
    self.emit(native_overview,'text/html; charset=utf-8');return
   if q in [f'/cgi-bin/luci/admin/status/{r}' for r in routes]:self.emit(rendered[q.rsplit('/',1)[1]],'text/html; charset=utf-8');return
   if q=='/cgi-bin/luci/admin/translations/ru':self.emit(b'window.TR={};','application/javascript');return
   if q=='/cgi-bin/luci/admin/menu':self.emit(json.dumps(menu,ensure_ascii=False).encode(),'application/json');return
   if q.startswith('/luci-static/') and '..' not in q:
    f=R/'payload/www'/q.lstrip('/');f=f if f.is_file() else stock/'www'/q.lstrip('/')
    if f.is_file():
     mime={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.gif':'image/gif','.woff2':'font/woff2'}.get(f.suffix,'application/octet-stream');self.emit(f.read_bytes(),mime);return
   self.emit(b'not found','text/plain',404)
 server=ThreadingHTTPServer(('127.0.0.1',0),Server);threading.Thread(target=server.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{server.server_port}/cgi-bin/luci/admin/status/'
 return routes,state,server,url
