#!/usr/bin/env python3
"""Real OpenWrt ucode + real verified HTTPS transport; synthetic localhost WR.
Only FHS/uid, AP associations, route, and fixture destination are relocated.
No router, external DNS, real account or credentials are contacted.
"""
import http.server, json, os, pathlib, shutil, ssl, subprocess as sp, sys, tempfile, threading, time, pty, select
from shlex import quote
R=pathlib.Path(__file__).resolve().parents[1]
F=pathlib.Path(sys.argv[1]).resolve(); L=F/'lib/ld-musl-x86_64.so.1'; libs=str(F/'lib')+':'+str(F/'usr/lib')
assert L.is_file()
wr=pathlib.Path(sys.argv[sys.argv.index('--wr-source')+1]).resolve() if '--wr-source' in sys.argv else None

def run(*a,**kw):return sp.run(a,check=True,capture_output=True,**kw)
def script(p,text):p.write_text(text);p.chmod(0o755)
macs=[f'02:00:00:00:{i//256:02x}:{i%256:02x}' for i in range(129)]
user='nightfall-relay-names';pw='synthetic-fixture-password-42';sid='a'*32
with tempfile.TemporaryDirectory() as td:
 t=pathlib.Path(td);b=t/'bin';b.mkdir();d=t/'cache';c=t/'config.json';ca=t/'ca.pem';caorig=t/'valid-ca.pem';badca=t/'wrong.pem'
 for basename,cn in [('valid-ca','Test authority'),('wrong','Wrong authority')]:
  run('openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN='+cn,'-keyout',t/(basename+'.key'),'-out',t/(basename+'.pem'))
 run('openssl','req','-new','-newkey','rsa:2048','-nodes','-subj','/CN=wr.home.arpa','-keyout',t/'server.key','-out',t/'server.csr')
 ext=t/'ext';ext.write_text('subjectAltName=DNS:wr.home.arpa\nextendedKeyUsage=serverAuth\n');run('openssl','x509','-req','-in',t/'server.csr','-CA',caorig,'-CAkey',t/'valid-ca.key','-CAcreateserial','-days','1','-extfile',ext,'-out',t/'server.pem')
 for x in (c,ca):x.touch();x.chmod(0o600)
 def config(ip='192.168.50.1',hostname='wr.home.arpa',username=user,password=pw):c.write_text(json.dumps(dict(ip=ip,hostname=hostname,username=username,password=password)))
 config();shutil.copyfile(caorig,ca)
 state={'mode':'ok','calls':[]}
 if wr:
  core=wr/'luci-app-nightfall-monitor/root/usr/share/nightfall/relay-name-lookup-core.uc';assert core.is_file()
  core_runner=t/'core-runner.uc';core_runner.write_text('import { readfile } from "fs";\nimport { lookup } from '+json.dumps(str(core))+';\nlet a=json(readfile("/dev/stdin"));printf("%J\\n",lookup(...a));\n')
  core_cmd=[str(L),'--library-path',libs,str(F/'usr/bin/ucode'),'-L',str(F/'usr/lib/ucode'),str(core_runner)]
  peer='02:00:00:ff:ff:ff';portname='phy1-ap0.sta2';foreign='02:00:00:ff:fe:ff'
  def wr_lookup(request,mode):
   epoch=int(time.time())+(3600 if mode=='clock-skew' else 0);members=[[portname,m,f'192.168.10.{i+1}','REACHABLE'] for i,m in enumerate(macs)]
   wds={'ok':True,'ports':[[portname,'phy1-ap0',peer,5180]],'members':members if mode!='revoked' else []}
   config={'enabled':True,'peer':peer,'exclude':[]}
   manual=''.join(f'{m}|{"Новое имя" if mode=="rename" else "Имя"} {i}|phone|private\n' for i,m in enumerate(macs) if i%2)+f'{foreign}|NEVER_LEAK|pc|private\n'
   leases=''.join(f'{epoch+(10 if mode=="short-lease" and i==0 else 500)} {m} 192.168.10.{i+1} lease-{i} *\n' for i,m in enumerate(macs))
   args=[request,config,wds,manual,leases,epoch];return json.loads(run(*core_cmd,input=json.dumps(args,ensure_ascii=False).encode()).stdout)

 class Handler(http.server.BaseHTTPRequestHandler):
  def log_message(self,*a):pass
  def do_POST(self):
   assert self.path=='/ubus';a=json.loads(self.rfile.read(int(self.headers['Content-Length'])));p=a['params'];state['calls'].append((p[1],p[2],len(p[3].get('macs',[]))))
   if state['mode']=='redirect':self.send_response(302);self.send_header('Location','https://outside.invalid/ubus');self.end_headers();return
   assert a['jsonrpc']=='2.0' and a['method']=='call'
   if p[1:3]==['session','login']:
    assert p[0]=='0'*32 and p[3]=={'username':user,'password':pw,'timeout':60}
    reply={'ubus_rpc_session':sid,'timeout':60,'expires':60}
    if state['mode']=='timeout-missing':del reply['timeout']
    if state['mode']=='timeout-long':reply['timeout']=120
    if state['mode']=='timeout-short':reply['timeout']=30
    if state['mode']=='timeout-type':reply['timeout']='60'
    if state['mode']=='expires-missing':del reply['expires']
    if state['mode']=='expires-zero':reply['expires']=0
    if state['mode']=='expires-negative':reply['expires']=-1
    if state['mode']=='expires-valid':reply['expires']=59
    if state['mode']=='expires-long':reply['expires']=61
    if state['mode']=='expires-type':reply['expires']='60'
    result=[0,reply] if state['mode']!='unauthorized' else [6]
   elif p[1:3]==['nightfall.relay.names','lookup']:
    assert p[0]==sid and 0<len(p[3]['macs'])<=32 and set(p[3]['macs'])<=set(macs)
    extended='ttl' in p[3];assert set(p[3])==({'macs','ttl'} if extended else {'macs'})
    if extended:assert p[3]['ttl']==300
    mode=state['mode'];clock=int(time.time())+(3600 if mode=='clock-skew' else 0)
    rows=[dict(mac=m,name='Имя '+str(macs.index(m)),source='manual' if macs.index(m)%2 else 'dhcp') for m in p[3]['macs']]
    if extended:
     rows=[dict(row,expires=clock+(10 if mode=='short-lease' and row['mac']==macs[0] else 300)) for row in rows]
    def reply(rows):
     return [0,{'ok':True,'rows':rows,**({'now':clock} if extended else {})}]
    if mode=='role-denied':result=[6]
    elif mode=='invalid':result=[0,{'ok':False,'rows':[]}]
    elif mode=='legacy' and extended:result=[2]
    elif mode=='legacy-shape' and extended:result=[0,{'ok':False,'rows':[]}]
    elif mode in ('legacy','legacy-shape'):result=reply(rows)
    elif mode=='malformed-ttl':
     result=reply([dict(row,expires=clock+301) for row in rows])
    elif mode=='malformed-modern':
     result=[0,{'ok':True,'now':'bad','rows':rows}]
    elif mode=='duplicates':
     rows=rows[:-2]+[dict(rows[-3],name='different',source='manual'),dict(rows[-3],mac='ef:00:00:00:00:01',name='unrequested',source='dhcp')] if len(rows)>2 else rows
     result=reply(rows)
    elif wr:result=[0,wr_lookup(p[3],mode)]
    elif mode=='revoked':result=reply([])
    elif mode=='rename':result=reply([dict(row,name='Новое имя') for row in rows])
    else:result=reply(rows)
   else:raise AssertionError('unexpected RPC method outside dedicated role')
   data=json.dumps(dict(jsonrpc='2.0',id=a['id'],result=result)).encode();self.send_response(200);self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
 srv=http.server.HTTPServer(('127.0.0.1',0),Handler);ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.load_cert_chain(t/'server.pem',t/'server.key');srv.socket=ctx.wrap_socket(srv.socket,server_side=True)
 threading.Thread(target=srv.serve_forever,daemon=True).start();port=srv.server_port
 # Exactly preserve certificate hostname checks; replace fixture endpoint only after
 # verifying every production security argument, including fixed numeric --resolve.
 curl=shutil.which('curl');assert curl
 script(b/'curl',f'''#!/usr/bin/env python3
import os,sys,pathlib
x=sys.argv[1:];assert x[0]=='-q' and '-k' not in x and '--insecure' not in x and '-L' not in x and '--location' not in x and '--tlsv1.2' in x
assert x[x.index('--proto')+1]=='=https' and x[x.index('--proto-redir')+1]=='=https' and x[x.index('--noproxy')+1]=='*' and x[x.index('--proxy')+1]=='' and x[x.index('--max-redirs')+1]=='0'
resolve=x.index('--resolve')+1;url=x.index('--url')+1;hostname=x[resolve].split(':')[0];assert x[resolve]==hostname+':443:192.168.50.1' and x[url]=='https://'+hostname+'/ubus'
assert x[x.index('--data-binary')+1].startswith('@') and 'synthetic-fixture-password-42' not in ' '.join(x) and '{sid}' not in ' '.join(x)
x[resolve]=hostname+':{port}:127.0.0.1';x[url]='https://'+hostname+':{port}/ubus';os.execv({curl!r},[{curl!r}]+x)
''')
 script(b/'ucode','#!/bin/sh\nexec '+quote(str(L))+' --library-path '+quote(libs)+' '+quote(str(F/'usr/bin/ucode'))+' -L '+quote(str(F/'usr/lib/ucode'))+' "$@"\n')
 bb=quote(str(L))+' --library-path '+quote(libs)+' '+quote(str(F/'bin/busybox'))
 for applet in ('ash','awk','cat','cmp','cp','cut','date','head','id','ls','mkdir','mktemp','mv','rm','rmdir','sed','sha256sum','sleep','sort','wc','flock'):
  script(b/applet,'#!/bin/sh\nexec '+bb+' '+applet+' "$@"\n')
 assoc=t/'associations';assoc.write_text('\n'.join('Station '+m+' (on wlan0)' for m in macs)+'\n')
 route=t/'route';route.write_text('192.168.50.1 dev br-lan src 192.168.50.2\n')
 script(b/'ip','#!/bin/sh\ncat '+quote(str(route))+'\n')
 script(b/'iw',f'''#!/bin/sh
case "$*" in
 dev) printf 'phy#0\\n Interface wlan0\\n type AP\\n Interface wds0\\n type managed\\n';;
 'dev wlan0 station dump') cat {quote(str(assoc))};;
 *) exit 99;;
esac
''')
 worker=t/'worker';src=(R/'payload/usr/libexec/nightfall-relay-names-sync').read_text();src=src.replace('#!/bin/sh','#!'+str(b/'ash'),1).replace('PATH=/usr/sbin:/usr/bin:/sbin:/bin','PATH='+str(b)+':/usr/sbin:/usr/bin:/sbin:/bin');src=src.replace('D=/tmp/nightfall-relay-names','D='+str(d)).replace('C=/etc/nightfall-relay-names-sync.json','C='+str(c)).replace('CA=/etc/nightfall-relay-names-sync.ca','CA='+str(ca)).replace('U=/usr/share/nightfall-relay/names-sync.uc','U='+str(R/'payload/usr/share/nightfall-relay/names-sync.uc'));src=src.replace('/etc/.relay-names-config.',str(t/'config-stage.')).replace('/etc/.relay-names-ca.',str(t/'ca-stage.'));src=src.replace('$3==0','$3=='+str(os.getuid())).replace('"$(id -u)" = 0','"$(id -u)" = '+str(os.getuid()));script(worker,src)
 cache=d/'upstream.tsv'
 def one(ok):
  p=sp.run([worker,'once'],capture_output=True,env={**os.environ,'HTTPS_PROXY':'http://outside.invalid:6666','ALL_PROXY':'http://outside.invalid:6666'})
  assert (p.returncode==0)==ok,(p.returncode,p.stdout,p.stderr,state['calls']);assert not p.stdout and not p.stderr
  assert not list(d.glob('.sync.*'));return cache.read_text() if cache.exists() else ''
 rows=one(True).splitlines();assert len(rows)==len(macs);assert set(row.split('\t')[1] for row in rows)==set(macs);assert all(time.time()+270<int(row.split('\t')[0])<=time.time()+300 for row in rows);assert state['calls']==[('session','login',0)]+[('nightfall.relay.names','lookup',32)]*4+[('nightfall.relay.names','lookup',1)];assert cache.stat().st_mode&0o777==0o600
 print(f'Happy cycle: {len(state["calls"])} HTTPS requests (1 login, {sum(x[1]=="lookup" for x in state["calls"])} lookup batches, no logout), 129 names',flush=True)
 # Per-lease expiry is safe even if WR's wall clock differs from RE.
 state['mode']='short-lease';rows=one(True).splitlines();first=next(r for r in rows if r.split('\t')[1]==macs[0]);assert time.time()<int(first.split('\t')[0])<=time.time()+10
 state['mode']='clock-skew';rows=one(True).splitlines();assert len(rows)==len(macs) and all(time.time()+270<int(row.split('\t')[0])<=time.time()+300 for row in rows)
 # Old WR gets one same-batch retry only; no unverifiable DHCP cache.
 for mode in ('legacy','legacy-shape'):
  state['mode']=mode;state['calls'].clear();rows=one(True).splitlines()
  assert len(state['calls'])==7 and len(rows)==64 and all(r.split('\t')[2]=='manual' for r in rows)
 state['mode']='malformed-ttl';assert one(True)==''
 state['mode']='malformed-modern';state['calls'].clear();assert one(False)=='' and len(state['calls'])==2
 state['mode']='ok'
 for mode in ('timeout-missing','timeout-long','timeout-short','timeout-type','expires-missing','expires-zero','expires-negative','expires-long','expires-type'):
  state['mode']=mode;state['calls'].clear();assert one(False)=='' and state['calls']==[('session','login',0)]
 state['mode']='expires-valid';assert one(True)
 state['mode']='ok';assert one(True)
 state['mode']='rename';assert any('Новое имя' in x for x in one(True).splitlines())
 state['mode']='revoked';assert one(True)==''
 state['mode']='ok';assert one(True)
 state['calls'].clear();state['mode']='duplicates';rows=one(True).splitlines();assert len(rows)<len(macs) and all('unrequested' not in row and 'different' not in row for row in rows)
 for mode in ('unauthorized','role-denied','invalid','redirect'):
  state['mode']='ok';assert one(True);state['mode']=mode;assert one(False)==''
 state['mode']='ok';assert one(True);shutil.copyfile(badca,ca);assert one(False)=='';shutil.copyfile(caorig,ca)
 config(hostname='wrong.home.arpa');assert one(False)=='';config()
 # Stock uhttpd can generate a self-signed certificate for DNS:OpenWrt.
 # Single DNS label remains explicitly resolved and verifies the provisioned CA.
 stock_cert=t/'stock.pem';stock_key=t/'stock.key'
 run('openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=OpenWrt','-addext','subjectAltName=DNS:OpenWrt','-keyout',stock_key,'-out',stock_cert)
 ctx.load_cert_chain(stock_cert,stock_key);shutil.copyfile(stock_cert,ca)
 config(hostname='OpenWrt');assert len(one(True).splitlines())==129
 config(hostname='wrong');assert one(False)==''
 config(hostname='OpenWrt');shutil.copyfile(badca,ca);assert one(False)==''
 # Restore the original verified DNS authority before other cases.
 ctx.load_cert_chain(t/'server.pem',t/'server.key');shutil.copyfile(caorig,ca);config()
 for hostname in ('1','1234','192.168.50.1','-host','host-','host/secret','host:443','host@evil'):
  config(hostname=hostname);assert one(False)==''
 config()
 for ip in ('8.8.8.8','127.0.0.1','192.168.001.1','192.168.50.255'):
  config(ip=ip);assert one(False)==''
 config(username='root');assert one(False)=='';config()
 assert one(True);route.write_text('192.168.50.1 via 10.1.1.1 dev eth0\n');assert one(False)=='';route.write_text('192.168.50.1 dev br-lan\n')
 assert one(True);assoc.write_text('');assert one(True)=='';assoc.write_text('Station '+macs[0]+' (on wlan0)\n');assert len(one(True).splitlines())==1
 assert one(True);sp.run([worker,'clear'],check=True);assert not cache.exists()
 # Simulate interruption after the new CA is installed but before config commit.
 # Only a synthetic terminal and relocated files are affected.
 real_mv=shutil.which('mv');script(b/'mv',f'#!/bin/sh\n[ "$2" != {quote(str(c))} ] || exit 1\nexec {quote(real_mv)} "$@"\n')
 pid,ptyfd=pty.fork()
 if pid==0:os.execv(str(worker),[str(worker),'configure','192.168.50.1','wr.home.arpa',str(badca)])
 transcript=b''
 for prompt in ('Пароль служебной', 'Повторите пароль'):
  end=time.monotonic()+10
  while prompt.encode() not in transcript and time.monotonic()<end:
   readable,_,_=select.select([ptyfd],[],[],0.5)
   if readable:transcript+=os.read(ptyfd,4096)
  assert prompt.encode() in transcript;time.sleep(.1);os.write(ptyfd,pw.encode()+b'\n')
 _,release=os.waitpid(pid,0);os.close(ptyfd);assert os.waitstatus_to_exitcode(release)==1 and pw.encode() not in transcript
 assert not c.exists() and ca.read_bytes()==badca.read_bytes() and not cache.exists()
 state['calls'].clear();assert one(False)=='' and not state['calls'];assert not list(t.glob('config-stage.*')) and not list(t.glob('ca-stage.*'))
 script(b/'mv','#!/bin/sh\nexec '+bb+' mv "$@"\n');c.touch();c.chmod(0o600);config();shutil.copyfile(caorig,ca)
 srv.shutdown();srv.server_close();assert one(False)==''
 print('PASS: restricted login, 129 AP clients/32 batches, pinned real HTTPS with valid CA/hostname, proxy/redirect denial, wrong CA/hostname, non-LAN/invalid IP/root refusal, restricted role failure, bounded DHCP lifetime across clock skew, legacy manual-only fallback, duplicates, disconnect, clear, no secret residue, interrupted configuration fails closed'+(' / real WR WDS lookup core' if wr else ''))
