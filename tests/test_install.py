#!/usr/bin/env python3
"""Exercise the shipped archive path, not a second installer, on an isolated root."""
import pathlib,subprocess,tempfile,tarfile,os,shutil,json
R=pathlib.Path(__file__).resolve().parents[1]
v=(R/'VERSION').read_text().strip(); base='nightfall-relay-'+v
with tempfile.TemporaryDirectory() as d:
 d=pathlib.Path(d); root=d/'root';root.mkdir();contents=(R/'dist'/(base+'.tar.gz'))
 with tarfile.open(contents) as t:
  assert all(m.name==base or m.name.startswith(base+'/') for m in t.getmembers());t.extractall(d,filter='data')
 pp=d/base
 for k in ['etc','www/luci-static/resources','usr/share/ucode/luci','etc/config','usr/libexec/rpcd']:(root/k).mkdir(parents=True,exist_ok=True)
 (root/'etc/openwrt_release').touch();(root/'usr/share/ucode/luci/dispatcher.uc').touch()
 for k in ['etc/config/wireless','etc/config/network','etc/config/dhcp','etc/config/luci','usr/libexec/rpcd/other']:
  (root/k).write_text('unrelated fixture')
 stock=root/'usr/share/luci/menu.d/luci-mod-status.json';stock.parent.mkdir(parents=True)
 native={'admin/status/overview':{'title':'Overview','order':1,'action':{'type':'template','path':'admin_status/index'},'depends':{'acl':['luci-mod-status-index']}}}
 stock.write_text(json.dumps(native))
 tmpl=root/'usr/share/ucode/luci/template/admin_status/index.ut';tmpl.parent.mkdir(parents=True);tmpl.write_text('Native Overview template')
 bin=d/'bin';bin.mkdir();jf=bin/'jsonfilter'
 jf.write_text(r"""#!/usr/bin/env python3
import json,re,sys
data=json.load(open(sys.argv[sys.argv.index('-i')+1]))
for i,a in enumerate(sys.argv):
 if a!='-e': continue
 m=re.match(r'@\["([^"]+)"\](.*)',sys.argv[i+1])
 if not m: continue
 v=data.get(m[1])
 for k in m[2].removesuffix('[*]').strip('.').split('.'):
  if k: v=v.get(k) if isinstance(v,dict) else None
 if v is None:continue
 if isinstance(v,list):print(*v,sep='\n')
 elif isinstance(v,dict):print(json.dumps(v))
 else: print(v)
""")
 jf.chmod(0o755)
 # Hook models procd status and RPC lifecycle solely inside the fixture. The real init
 # script is not executed against the host; state/logs are deliberately outside root.
 service=d/'service-state.json';history_dir=root/'tmp/nightfall-relay-history'
 hook=root/'.relay-test-service'
 hook.write_text("""#!/usr/bin/env python3
import sys,json,pathlib
state_path=pathlib.Path(%r);vol=pathlib.Path(%r)
s=json.loads(state_path.read_text()) if state_path.exists() else {'running':False,'registered':False,'enabled':False,'partial_enable':False,'fail':None,'calls':[]}
kind,cmd=sys.argv[1:];s['calls'].append(kind+':'+cmd)
bad=s.get('fail')==kind+':'+cmd
if bad:s['fail']=None
rc=0
if kind=='history':
 if cmd in ('enabled','running','registered'):rc=0 if s[cmd] else 1
 elif cmd=='enable':
  s['partial_enable']=bool(bad);s['enabled']=not bad
 elif cmd=='start':
  if s['running']:raise SystemExit(99)
  s['running']=True;s['registered']=True
  vol.mkdir(parents=True,exist_ok=True);vol.chmod(0o700)
  (vol/'samples.tsv').write_text('fixture history')
  (vol/'.sample.interrupt').write_text('fixture temporary')
  (vol/'.raw.interrupt').write_text('fixture raw')
 elif cmd=='stop':
  if not bad:s['running']=False;s['registered']=False
 elif cmd=='disable':s['enabled']=False;s['partial_enable']=False
 else:raise SystemExit(99)
elif (kind,cmd)!=('rpcd','restart'):raise SystemExit(99)
state_path.write_text(json.dumps(s));raise SystemExit(1 if bad else rc)
""" %(str(service),str(history_dir)))
 hook.chmod(0o755)
 def service_state():
  return json.loads(service.read_text()) if service.exists() else {'running':False,'registered':False,'enabled':False,'partial_enable':False,'fail':None,'calls':[]}
 def fail_once(cmd):
  s=service_state();s['fail']=cmd;service.write_text(json.dumps(s))
 def service_change(**changes):
  s=service_state();s.update(changes);service.write_text(json.dumps(s))
 def run(what,success=True):
  p=subprocess.run(['sh','./install.sh',what],cwd=pp,env={**os.environ,'RELAY_TEST_ROOT':str(root),'PATH':str(bin)+':'+os.environ['PATH']},capture_output=True)
  assert (p.returncode==0)==success,(what,p.returncode,p.stdout,p.stderr)
  return p
 def snap():return {str(p.relative_to(root)):p.read_bytes() for p in root.rglob('*') if p.is_file()}
 before=snap();run('check');assert before==snap();assert service_state()['calls']==[]
 # Safe refusal of a symlinked data directory; target is never opened or removed.
 external=d/'unrelated-vol';external.mkdir();(external/'samples.tsv').write_text('untouched')
 history_dir.parent.mkdir();history_dir.symlink_to(external,target_is_directory=True)
 run('install',False);assert (external/'samples.tsv').read_text()=='untouched';history_dir.unlink()
 assert before==snap()
 # Failure after partial enable/start or at rpcd restart must roll files and marker back.
 for cmd in ('history:enable','history:start','rpcd:restart'):
  fail_once(cmd);old_calls=len(service_state()['calls']);run('install',False)
  st=service_state();assert not st['enabled'] and not st['running'] and not st['registered'] and not st['partial_enable'],(cmd,st)
  assert not history_dir.exists() and before==snap(),cmd
  if cmd=='rpcd:restart':assert st['calls'][old_calls:].count('rpcd:restart')==2
 other=stock.parent/'other.json';other.write_text(json.dumps(native));run('install',False);other.unlink();assert before==snap()
 native['admin/status/overview']['action']['path']='other/overview';stock.write_text(json.dumps(native));run('check',False);stock.write_bytes(before[str(stock.relative_to(root))])
 run('install');installed=snap();assert service_state()['running'] and service_state()['enabled']; assert all(installed[k]==v for k,v in before.items());assert (root/'usr/libexec/rpcd/nightfall.relay').stat().st_mode & 0o111
 starts=service_state()['calls'].count('history:start')
 run('install');assert installed==snap();assert service_state()['calls'].count('history:start')==starts
 # Disabled, stopped services stay disabled and stopped on same-version reinstall.
 service_change(running=False,registered=False,enabled=False)
 run('install');assert installed==snap();assert not service_state()['enabled'] and not service_state()['running']
 assert service_state()['calls'].count('history:start')==starts
 service_change(running=True,registered=True,enabled=True)
 # All three installed service/helper scripts must be executable.
 for f in ('etc/init.d/nightfall-relay-history','usr/libexec/nightfall-relay-sampler','usr/libexec/nightfall-relay-history'):
  assert (root/f).stat().st_mode & 0o111
 rpc=root/'usr/libexec/rpcd/nightfall.relay'
 assert set(json.loads(subprocess.check_output([str(rpc),'list'])))=={'snapshot','history','clientHistory'}
 assert subprocess.run([str(rpc),'call','configure']).returncode!=0
 acl=json.loads((root/'usr/share/rpcd/acl.d/luci-app-nightfall-relay.json').read_text()); assert set(acl['luci-app-nightfall-relay'])=={'description','read'};assert set(acl['luci-app-nightfall-relay']['read']['ubus']['nightfall.relay'])=={'snapshot','history','clientHistory'}
 menu=json.loads((root/'usr/share/luci/menu.d/luci-app-nightfall-relay.json').read_text());assert menu['admin/status/nightfall-relay']['depends']['acl']==['luci-app-nightfall-relay']
 overlay=root/'usr/share/luci/menu.d/zz-nightfall-relay-overview.json';override=json.loads(overlay.read_text())
 assert override['admin/status/overview']['action']['path']=='nightfall-relay/overview'
 assert override['admin/status/overview']['depends']['acl']==native['admin/status/overview']['depends']['acl']
 assert 'admin/status/overview-stock' not in override
 run('restore-overview');assert not overlay.exists();assert stock.read_bytes()==before[str(stock.relative_to(root))]
 run('install');assert installed==snap()
 m=root/'usr/share/nightfall-relay/.tar-managed';m.unlink();run('remove',False);assert rpc.exists();m.write_text('nightfall-relay-tar-v1\n')
 rpc.write_bytes(b'changed manually');run('remove',False);rpc.write_bytes(installed[str(rpc.relative_to(root))])
 fail_once('history:stop');run('remove',False);assert rpc.exists() and service_state()['running']
 # The first stop failure may still disable the service; retry must stop and remove safely.
 service_change(running=False,registered=True)
 unexpected=history_dir/'unrelated.txt';unexpected.write_text('leave me')
 run('remove');assert not service_state()['enabled'] and not service_state()['running'] and not service_state()['registered']
 assert unexpected.read_text()=='leave me';assert not (history_dir/'samples.tsv').exists()
 assert not (history_dir/'.sample.interrupt').exists() and not (history_dir/'.raw.interrupt').exists()
 unexpected.unlink();history_dir.rmdir();assert before==snap()
 # Real earlier release artifacts, direct upgrade, failed rename restores every prior byte.
 for prior in ('0.1.0-alpha1','0.1.0-alpha2','0.1.0-alpha3','0.1.0-alpha4'):
  oldbase='nightfall-relay-'+prior
  oldtar=R/'dist'/(oldbase+'.tar.gz')
  if not oldtar.exists():continue
  with tarfile.open(oldtar) as old:old.extractall(d,filter='data')
  subprocess.run(['sh','install.sh','install'],cwd=d/oldbase,env={**os.environ,'RELAY_TEST_ROOT':str(root),'PATH':str(bin)+':'+os.environ['PATH']},check=True,capture_output=True)
  prior_state=snap()
  # A non-owned modified previous file must block upgrade with no changes.
  csspath=root/'www/luci-static/nightfall-relay/dashboard.css';original=csspath.read_bytes()
  csspath.write_bytes(original+b'/* local edit */');edited=snap();run('upgrade',False);assert edited==snap();csspath.write_bytes(original)
  # Fail exactly once after several files are already replaced. The trap must restore bytes.
  fake=bin/'mv';failmark=d/'failed-once';fake.write_text('#!/bin/sh\ncase "$2" in */www/luci-static/nightfall-relay/dashboard.css) if [ ! -e "'+str(failmark)+'" ]; then touch "'+str(failmark)+'";exit 1;fi;;esac\nexec /bin/mv "$@"\n');fake.chmod(0o755)
  run('upgrade',False);assert failmark.exists();assert snap()==prior_state
  fake.unlink();failmark.unlink()
  for cmd in ('history:enable','history:start','rpcd:restart'):
   fail_once(cmd);old_calls=len(service_state()['calls']);run('upgrade',False)
   st=service_state();assert not st['enabled'] and not st['running'] and not st['registered'] and not st['partial_enable']
   assert not history_dir.exists() and snap()==prior_state,(prior,cmd)
   if cmd=='rpcd:restart':assert st['calls'][old_calls:].count('rpcd:restart')==2
  run('upgrade');assert installed==snap();assert service_state()['enabled'] and service_state()['running']
  run('remove');assert before==snap()
 # Respect alpha4 deliberate restore-overview choice through update.
 oldbase='nightfall-relay-0.1.0-alpha4'
 if (d/oldbase).exists():
  for action in ('install','restore-overview'):subprocess.run(['sh','install.sh',action],cwd=d/oldbase,env={**os.environ,'RELAY_TEST_ROOT':str(root),'PATH':str(bin)+':'+os.environ['PATH']},check=True,capture_output=True)
  run('upgrade');assert not overlay.exists();run('install');assert installed==snap();run('remove');assert before==snap()
 # Reject an altered archive file before writing anything.
 (pp/'payload/usr/share/nightfall-relay/VERSION').write_text('bad')
 run('install',False);assert before==snap()
 print('PASS: archive→check/install/reinstall/remove, originals intact, ownership+integrity, prior releases upgrade, rename/enable/start/RPC rollback, disabled reinstall, secure volatile cleanup, read-only RPC registration')
