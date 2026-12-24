#!/usr/bin/env python3
"""Relay local names, real OpenWrt BusyBox/ucode. Isolated rootless chroot;
never touch a host /etc, a router, or network. A native rpcd ACL probe is included."""
import errno,fcntl,json,os,pathlib,shutil,socket,stat as statmod,subprocess as sp,sys,tempfile,time
R=pathlib.Path(__file__).resolve().parents[1]
F=pathlib.Path(sys.argv[1]).resolve();assert (F/'usr/bin/ucode').is_file()
if os.getuid()!=0 and '--namespace' not in sys.argv:
 result=sp.run(['unshare','-Ur',sys.executable,__file__,str(F),'--namespace',*(['--require-rpcd'] if '--require-rpcd' in sys.argv else [])])
 if result.returncode:raise SystemExit(result.returncode)
 raise SystemExit(0)
assert os.getuid()==0, 'test requires isolated user namespace root, or trusted CI root'
A='02:00:00:00:00:01';B='02:00:00:00:00:02';C='02:00:00:00:00:03'
with tempfile.TemporaryDirectory() as td:
 root=pathlib.Path(td)/'root';shutil.copytree(F,root,symlinks=True)
 # A one-ID user namespace cannot map packaged uid 81; fixture-only service account maps to its isolated root.
 if '--namespace' in sys.argv:
  pw=root/'etc/passwd';pw.write_text(pw.read_text().replace('ubus:x:81:81:', 'ubus:x:0:0:'));gr=root/'etc/group';gr.write_text(gr.read_text().replace('ubus:x:81:', 'ubus:x:0:'))
 for f in ('usr/libexec/rpcd/nightfall.relay.names','usr/share/nightfall-relay/names.uc','usr/share/rpcd/acl.d/luci-app-nightfall-relay.json','usr/share/rpcd/acl.d/luci-app-nightfall-relay-names.json'):
  dest=root/f;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(R/'payload'/f,dest)
 rpc='usr/libexec/rpcd/nightfall.relay.names';conf=root/'etc/nightfall-relay-names.json';cache=root/'tmp/nightfall-relay-names';cache.mkdir(mode=0o700)
 for device in ('null','urandom','random'):
  p=root/'dev'/device
  if not p.exists():p.write_bytes(os.urandom(65536) if device!='null' else b'');p.chmod(0o666)
 def command(*args,**kw):return sp.run(['chroot',str(root),*args],capture_output=True,**kw)
 def call(method,data=None,raw=None):
  inp=raw if raw is not None else json.dumps(data or {},ensure_ascii=False).encode();r=command('/'+rpc,'call',method,input=inp);assert not r.returncode,r.stderr
  return json.loads(r.stdout)
 assert command('/'+rpc,'list').returncode==0
 assert call('list')['manual']=={}
 assert call('set',{'mac':A,'name':''})['ok'] and not conf.exists()
 for raw in [b'{}',b'[]',b'{"mac":"bad","name":"x"}',b'{"mac":"02:00:00:00:00:01","name":1}',b'{"mac":"02:00:00:00:00:01","name":"x","name":"y"}',b'{"mac":"02:00:00:00:00:01","name":"x"}{}',b'{"mac":"02:00:00:00:00:01","name":"x","extra":"ignored"}',b' '*2049]:assert not call('set',raw=raw)['ok'],raw
 for bad in ['x\n','x\t','\u202eabc','\x00','a'*41,' Я','Я ','\u0080','\u00a0Я','Я\u00a0','Я\u2028Б']:
  assert not call('set',{'mac':A,'name':bad})['ok'],repr(bad)
 value='Планшет 🧸';mixed='AA:BB:CC:DD:EE:FF';a=mixed.lower()
 assert call('set',{'mac':mixed,'name':value})['manual']=={a:value}
 assert conf.stat().st_mode&0o777==0o600 and conf.stat().st_uid==0
 stat=conf.stat();assert call('set',{'mac':mixed,'name':value})['ok'];assert conf.stat().st_ino==stat.st_ino and conf.stat().st_mtime_ns==stat.st_mtime_ns
 assert call('set',{'mac':A,'name':'Ж'*40})['manual'][A]=='Ж'*40
 assert call('set',{'mac':B,'name':'<b>literal; $(nothing)</b>'})['manual'][B]=='<b>literal; $(nothing)</b>'
 # Concurrent save fails closed on a held kernel lock; successful retry must preserve all entries.
 lock=root/'tmp/nightfall-relay-names-manual/write.lock'
 with lock.open('a') as f:
  fcntl.flock(f,fcntl.LOCK_EX);assert not call('set',{'mac':C,'name':'retry'})['ok']
 assert call('set',{'mac':C,'name':'retry'})['manual'][A]=='Ж'*40
 assert call('set',{'mac':C,'name':''})['manual'].get(C) is None
 now=int(time.time());p=cache/'upstream.tsv';p.write_text(f'{now+500}\t{A}\tmanual\tРоутер\n{now+500}\t{A}\tdhcp\tlease-a\n{now-1}\t{B}\tmanual\texpired\n{now+500}\t{B}\tdhcp\tconflict1\n{now+500}\t{B}\tdhcp\tconflict2\n{now+800}\t{C}\tmanual\ttoo-far\n');p.chmod(0o600)
 labels=call('list');assert labels['upstream'][A]['manual']['name']=='Роутер' and labels['upstream'][A]['dhcp']['name']=='lease-a';assert not labels['upstream'].get(B) and not labels['upstream'].get(C)
 p.chmod(0o644);assert call('list')['upstream']=={};p.chmod(0o600)
 # Root-owned malformed config fails closed rather than erasing names; 512 entries maximum.
 orig=conf.read_bytes();conf.write_text('{');assert not call('list')['ok'] and not call('set',{'mac':C,'name':'x'})['ok'];assert conf.read_text()=='{';conf.write_bytes(orig)
 full={f'02:00:00:00:{i//256:02x}:{i%256:02x}':'x' for i in range(512)};conf.write_text(json.dumps(full));assert not call('set',{'mac':'02:aa:00:00:00:00','name':'new'})['ok'];assert len(call('list')['manual'])==512
 assert call('set',{'mac':A,'name':'changed'})['manual'][A]=='changed';assert call('set',{'mac':A,'name':''})['ok'];assert call('set',{'mac':'02:aa:00:00:00:00','name':'new'})['ok']
 # Stock rpcd handles the ACL, not the executable. Authenticate synthetic local roles.
 # No production accounts or credentials are present.
 acl=json.loads((root/'usr/share/rpcd/acl.d/luci-app-nightfall-relay.json').read_text());assert acl['luci-app-nightfall-relay']['read']['ubus']['nightfall.relay.names']==['list']
 acl=json.loads((root/'usr/share/rpcd/acl.d/luci-app-nightfall-relay-names.json').read_text());assert acl['luci-app-nightfall-relay-names']['write']['ubus']['nightfall.relay.names']==['set']
 # The execution sandbox may deny AF_UNIX at syscall creation; report explicitly rather than mock auth.
 try:
  probe=socket.socket(socket.AF_UNIX);probe.close()
 except PermissionError as e:
  assert e.errno in (errno.EPERM,errno.EACCES),e
  if '--require-rpcd' in sys.argv:raise AssertionError('required real rpcd ACL test cannot create AF_UNIX socket') from e
  print('SKIP native rpcd ACL login: isolated sandbox denies AF_UNIX socket creation; ACL declarations verified')
  print('PASS real OpenWrt executable naming: UTF-8, strict JSON, private root file, conflict lock, cap, no-op, expiry and ambiguity')
  raise SystemExit(0)
 # Create the runtime directories that boot would normally supply. The unprivileged
 # wrapper tests above use synthetic regular files; native rpcd must not reopen an
 # identical finite /dev/urandom fixture on each login and accidentally reuse IDs.
 (root/'tmp').chmod(0o1777)
 for path in ('tmp/run/rpcd','tmp/run/ubus'):(root/path).mkdir(exist_ok=True,parents=True)
 try:
  for dev,minor in (('null',3),('random',8),('urandom',9)):
   device=root/'dev'/dev
   if not statmod.S_ISCHR(device.lstat().st_mode):
    assert device.is_file() and not device.is_symlink();device.unlink();os.mknod(device,statmod.S_IFCHR|0o666,os.makedev(1,minor));device.chmod(0o666)
 except PermissionError as e:
  if '--require-rpcd' in sys.argv:raise AssertionError('required real rpcd ACL fixture cannot create private root device nodes') from e
  print('SKIP native rpcd ACL login: isolated sandbox denies device nodes; ACL declarations verified')
  print('PASS real OpenWrt executable naming: UTF-8, strict JSON, private root file, conflict lock, cap, no-op, expiry and ambiguity')
  raise SystemExit(0)
 # Synthetic credential enters openssl via stdin just like the real provisioner.
 password='relay-fixture-password';hashed=sp.run(['openssl','passwd','-6','-salt','relayfixture','-stdin'],input=password+'\n',text=True,capture_output=True,check=True).stdout.strip()
 (root/'etc/config/rpcd').write_text("config rpcd\n option timeout 30\nconfig login\n option username 'viewer'\n option password '"+hashed+"'\n list read 'luci-app-nightfall-relay'\nconfig login\n option username 'editor'\n option password '"+hashed+"'\n list read 'luci-app-nightfall-relay'\n list write 'luci-app-nightfall-relay-names'\n")
 sock='/tmp/relay-names-ubus.sock';ubusd=sp.Popen(['chroot',str(root),'/sbin/ubusd','-s',sock],stdout=sp.DEVNULL,stderr=sp.PIPE);rpcd=None
 try:
  for _ in range(100):
   if (root/sock.lstrip('/')).exists():break
   time.sleep(.02)
  assert (root/sock.lstrip('/')).exists(), ('ubusd socket missing',ubusd.poll(),ubusd.stderr.read().decode() if ubusd.poll() is not None else '')
  rpcd=sp.Popen(['chroot',str(root),'/sbin/rpcd','-s',sock],stdout=sp.DEVNULL,stderr=sp.PIPE)
  def ubus(obj,method,data):
   # Local root ubus is the authoritative access introspection interface. Do not
   # invoke session.access via a restricted HTTP credential or broaden its ACL.
   r=command('/bin/ubus','-S','-s',sock,'call',obj,method,json.dumps(data));return json.loads(r.stdout) if not r.returncode else None
  for _ in range(100):
   v=ubus('session','login',{'username':'viewer','password':password})
   if v and v.get('ubus_rpc_session'):break
   time.sleep(.03)
  assert v and v.get('ubus_rpc_session'), 'rpcd viewer login failed'
  e=ubus('session','login',{'username':'editor','password':password});assert e and e.get('ubus_rpc_session')
  assert v['ubus_rpc_session']!=e['ubus_rpc_session'], 'native sessions unexpectedly reused an ID'
  # The object must be registered by the real rpcd, not merely present on disk.
  for _ in range(100):
   listed=command('/bin/ubus','-S','-s',sock,'list','nightfall.relay.names')
   if listed.returncode==0 and listed.stdout.strip()==b'nightfall.relay.names':break
   time.sleep(.02)
  else:raise AssertionError('native names rpcd object was not registered')
  # Verify exactly the relevant capabilities of anonymous, read-only viewer,
  # and manual-name editor via stock authenticated rpcd access checks.
  forbidden=[('file','exec'),('file','read'),('uci','get'),('uci','set'),('service','list'),('nightfall.relay','ledNight')]
  for role,sid,can_read,can_set in [('anonymous','0'*32,False,False),('viewer',v['ubus_rpc_session'],True,False),('editor',e['ubus_rpc_session'],True,True)]:
   matrix=[('nightfall.relay.names','list',can_read),('nightfall.relay.names','set',can_set),('nightfall.relay','snapshot',can_read)]+[(obj,method,False) for obj,method in forbidden]
   for obj,method,expected in matrix:
    p=ubus('session','access',{'ubus_rpc_session':sid,'scope':'ubus','object':obj,'function':method})
    assert p is not None and p.get('access') is expected,(role,obj,method,expected)
  print('PASS native rpcd anonymous denied, viewer/read and editor/set; no file/exec/UCI/service/LED expansion')
 finally:
  for daemon in (rpcd,ubusd):
   if daemon is None:continue
   if daemon.poll() is None:daemon.terminate()
   try:daemon.wait(timeout=5)
   except sp.TimeoutExpired:daemon.kill();daemon.wait()
   if daemon.stderr:daemon.stderr.close()
 print('PASS real OpenWrt executable naming: UTF-8, strict JSON, private root file, conflict lock, cap, no-op, expiry and ambiguity')
