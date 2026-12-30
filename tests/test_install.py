#!/usr/bin/env python3
"""Exercise the shipped archive path, not a second installer, on an isolated root."""
import pathlib,subprocess,tempfile,tarfile,os,shutil,json,fcntl,hashlib,io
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
elif kind=='leds':
 if cmd in ('enabled','running','registered'):
  if cmd=='registered' and s.get('led_stop_ticks',0)>0:
   # procd still lists an instance in the interval after stop() returns.
   s['led_stop_ticks']-=1
   if s['led_stop_ticks']==0:s['led_registered']=False;s['led_running']=False
  rc=0 if s.get('led_'+cmd,False) else 1
 elif cmd=='restore':pass
 elif cmd=='start':
  if not bad:s['led_running']=True;s['led_registered']=True;s['led_stop_ticks']=0
 elif cmd=='stop':
  if not bad:
   if s.get('led_async_stop',False):
    s['led_stop_ticks']=3
    rc=1 # rc.common can report failure even though the instance is terminating
   else:s['led_running']=False;s['led_registered']=False;s['led_stop_ticks']=0
 elif cmd=='disable':s['led_enabled']=False
 else:raise SystemExit(99)
elif kind=='names':
 if cmd in ('registered','running','enabled'):rc=0 if s.get('names_'+cmd,False) else 1
 elif cmd=='start':
  if not bad:s['names_running']=True;s['names_registered']=True
 elif cmd=='stop':
  if not bad:s['names_registered']=False;s['names_running']=False
 elif cmd=='disable':
  if not bad:s['names_enabled']=False
 elif cmd=='clear':
  if not bad:s['names_cached']=False
 else:raise SystemExit(99)
elif kind=='update':
 if cmd=='registered':rc=0 if s.get('update_registered',False) else 1
 elif cmd=='stop':
  if not bad:s['update_registered']=False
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
 update_dir=root/'tmp/nightfall-relay-update';update_lock=update_dir/'lock'
 def snap():return {str(p.relative_to(root)):p.read_bytes() for p in root.rglob('*') if p.is_file() and p!=update_lock}
 before=snap();run('check');assert before==snap();assert service_state()['calls']==[];assert not update_dir.exists()
 # Reject symlinked lock directory/file without following or mutating targets.
 update_dir.parent.mkdir(exist_ok=True)
 target=d/'external-lock';target.mkdir();(target/'lock').write_text('external')
 update_dir.symlink_to(target,target_is_directory=True);run('install',False);assert (target/'lock').read_text()=='external';update_dir.unlink()
 update_dir.mkdir(mode=0o700);update_lock.symlink_to(target/'lock');run('install',False);assert (target/'lock').read_text()=='external';update_lock.unlink()
 # A manual install/remove cannot interfere with an active one-shot updater.
 with update_lock.open('w') as locked:
  update_lock.chmod(0o600);fcntl.flock(locked,fcntl.LOCK_EX|fcntl.LOCK_NB)
  run('install',False);run('remove',False);assert before==snap()
 # The key is owner-managed, not part of any install/upgrade/remove payload.
 owner_key=root/'etc/nightfall-relay-update.pub';owner_key.write_text('fixture public key (unmanaged)')
 # Owner-created files must never be copied into archive or overwritten by install/remove.
 private_names=[root/'etc'/n for n in ('nightfall-relay-names.json','nightfall-relay-names-sync.json','nightfall-relay-names-sync.ca')]
 for owner_file in private_names:owner_file.write_text('unmanaged fixture '+owner_file.name);owner_file.chmod(0o600)
 before=snap()
 # Safe refusal of a symlinked data directory; target is never opened or removed.
 external=d/'unrelated-vol';external.mkdir();(external/'samples.tsv').write_text('untouched')
 history_dir.parent.mkdir(exist_ok=True);history_dir.symlink_to(external,target_is_directory=True)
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
 # Exercise exact stable snapshots on full Git checkouts.
 for rev,manifest in [('0622a94ac9ddfb5b47687d11bb3a48f73391a859','0.1.2'),('01d4708eb0f464a0c03820e1bac85b5402ca8331','0.1.1'),('06fcc79fec0d5dfe34a6fc86ff61ab035df3bc54','0.1.0'),('ba6527b536f5e4e3dbe3e943e253c8faa9b17315','0.1.0-ba6527b')]:
  if not (R/'.git').exists() or subprocess.run(['git','cat-file','-e',rev],cwd=R).returncode:continue
  for line in (R/'upgrade'/(manifest+'.sha256')).read_text().splitlines():
   checksum,path=line.split()
   raw=subprocess.check_output(['git','show',rev+':payload/'+path],cwd=R)
   assert hashlib.sha256(raw).hexdigest()==checksum
   (root/path).write_bytes(raw)
  config=root/'etc/nightfall-relay-leds.conf';config.write_text('21 7\n')
  # The reconstructed old release never shipped the new glass theme asset.
  # Leaving it alongside old files must still reject a mixed installation.
  glass_asset=root/'www/luci-static/nightfall-relay/glass.css'
  assert glass_asset.is_file()
  if manifest=='0.1.2':
   # The last stable already includes Glass. A mixed new stylesheet is still
   # rejected against the exact published predecessor, before a single write.
   css=root/'www/luci-static/nightfall-relay/cascade.css';old_css=css.read_bytes()
   css.write_bytes((pp/'payload/www/luci-static/nightfall-relay/cascade.css').read_bytes())
   mixed=snap();run('check-upgrade',False);assert snap()==mixed;css.write_bytes(old_css)
  else:
   mixed=snap();run('check-upgrade',False);assert snap()==mixed
   glass_asset.unlink()
  previous=snap();run('check-upgrade');assert snap()==previous
  run('upgrade');assert config.read_text()=='21 7\n';config.unlink()
  assert snap()==installed
 # Disabled, stopped services stay disabled and stopped on same-version reinstall.
 service_change(running=False,registered=False,enabled=False)
 run('install');assert installed==snap();assert not service_state()['enabled'] and not service_state()['running']
 assert service_state()['calls'].count('history:start')==starts
 service_change(running=True,registered=True,enabled=True)
 assert not any(c in service_state()['calls'] for c in ('names:start','names:enable'))
 # Optional sync is not activated on install, reinstall, or upgrade.
 for f in ('etc/init.d/nightfall-relay-history','usr/libexec/nightfall-relay-sampler','usr/libexec/nightfall-relay-history','usr/libexec/nightfall-relay-update','usr/libexec/rpcd/nightfall.relay.update','etc/init.d/nightfall-relay-update-job','usr/libexec/rpcd/nightfall.relay.names','usr/libexec/nightfall-relay-names-sync','etc/init.d/nightfall-relay-names-sync'):
  assert (root/f).stat().st_mode & 0o111
 rpc=root/'usr/libexec/rpcd/nightfall.relay'
 assert set(json.loads(subprocess.check_output([str(rpc),'list'])))=={'snapshot','history','clientHistory','ledNight'}
 assert subprocess.run([str(rpc),'call','configure']).returncode!=0
 acl=json.loads((root/'usr/share/rpcd/acl.d/luci-app-nightfall-relay.json').read_text()); assert set(acl['luci-app-nightfall-relay'])=={'description','read','write'};assert set(acl['luci-app-nightfall-relay']['read']['ubus']['nightfall.relay'])=={'snapshot','history','clientHistory'};assert acl['luci-app-nightfall-relay']['write']['ubus']['nightfall.relay']==['ledNight']
 menu=json.loads((root/'usr/share/luci/menu.d/luci-app-nightfall-relay.json').read_text());assert menu['admin/status/nightfall-relay']['depends']['acl']==['luci-app-nightfall-relay']
 overlay=root/'usr/share/luci/menu.d/zz-nightfall-relay-overview.json';override=json.loads(overlay.read_text())
 assert override['admin/status/overview']['action']['path']=='nightfall-relay/overview'
 assert override['admin/status/overview']['depends']['acl']==native['admin/status/overview']['depends']['acl']
 assert 'admin/status/overview-stock' not in override
 run('restore-overview');assert not overlay.exists();assert stock.read_bytes()==before[str(stock.relative_to(root))]
 run('install');assert installed==snap()
 m=root/'usr/share/nightfall-relay/.tar-managed';m.unlink();run('remove',False);assert rpc.exists();m.write_text('nightfall-relay-tar-v1\n')
 rpc.write_bytes(b'changed manually');run('remove',False);rpc.write_bytes(installed[str(rpc.relative_to(root))])
 service_change(names_registered=True,names_running=True,names_enabled=True,names_cached=True)
 fail_once('names:stop');run('remove',False);assert rpc.exists() and service_state()['names_registered']
 fail_once('names:clear');run('remove',False);assert rpc.exists() and service_state()['names_cached']
 fail_once('history:stop');run('remove',False);assert not service_state()['names_running'] and not service_state()['names_enabled'] and not service_state()['names_cached']
 assert all(x.stat().st_mode & 0o777==0o600 for x in private_names);assert rpc.exists() and service_state()['running']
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
  if not oldtar.exists():oldtar=R/'tests/fixtures'/(oldbase+'.tar.gz')
  assert oldtar.exists(),oldtar
  with tarfile.open(oldtar) as old:old.extractall(d,filter='data')
  subprocess.run(['sh','install.sh','install'],cwd=d/oldbase,env={**os.environ,'RELAY_TEST_ROOT':str(root),'PATH':str(bin)+':'+os.environ['PATH']},check=True,capture_output=True)
  prior_state=snap()
  run('check-upgrade');assert prior_state==snap()
  # A non-owned modified previous file must block upgrade with no changes.
  csspath=root/'www/luci-static/nightfall-relay/dashboard.css';original=csspath.read_bytes()
  csspath.write_bytes(original+b'/* local edit */');edited=snap();run('check-upgrade',False);run('upgrade',False);assert edited==snap();csspath.write_bytes(original)
  # Fail exactly once after several files are already replaced. The trap must restore bytes.
  fake=bin/'mv';failmark=d/'failed-once';fake.write_text('#!/bin/sh\ncase "$2" in */www/luci-static/nightfall-relay/dashboard.css) if [ ! -e "'+str(failmark)+'" ]; then touch "'+str(failmark)+'";exit 1;fi;;esac\nexec /bin/mv "$@"\n');fake.chmod(0o755)
  run('upgrade',False);assert failmark.exists();assert snap()==prior_state
  fake.unlink();failmark.unlink()
  for cmd in ('history:enable','history:start','rpcd:restart'):
   fail_once(cmd);old_calls=len(service_state()['calls']);run('upgrade',False)
   st=service_state();assert not st['enabled'] and not st['running'] and not st['registered'] and not st['partial_enable']
   assert not history_dir.exists() and snap()==prior_state,(prior,cmd)
   if cmd=='rpcd:restart':assert st['calls'][old_calls:].count('rpcd:restart')==2
  run('upgrade');assert installed==snap(),(prior,[(k,len(installed.get(k,b'')),len(snap().get(k,b''))) for k in set(installed)|set(snap()) if installed.get(k)!=snap().get(k)]);assert service_state()['enabled'] and service_state()['running']
  run('remove');assert before==snap()
 # Respect alpha4 deliberate restore-overview choice through update.
 oldbase='nightfall-relay-0.1.0-alpha4'
 if (d/oldbase).exists():
  for action in ('install','restore-overview'):subprocess.run(['sh','install.sh',action],cwd=d/oldbase,env={**os.environ,'RELAY_TEST_ROOT':str(root),'PATH':str(bin)+':'+os.environ['PATH']},check=True,capture_output=True)
  run('upgrade');assert not overlay.exists();run('install');assert installed==snap();run('remove');assert before==snap()
 # Alpha5 regression: build from the exact published runtime Git tree, never the
 # Alpha6 worktree. Check every file against the upgrade manifest before testing.
 prior='0.1.0-alpha5';oldbase='nightfall-relay-'+prior
 oldtar=R/'dist'/(oldbase+'.tar.gz')
 if not oldtar.exists():
  oldsrc=d/'alpha5-source';oldsrc.mkdir()
  blob=subprocess.check_output(['git','archive','bb0f4c0'],cwd=R)
  with tarfile.open(fileobj=io.BytesIO(blob)) as old:old.extractall(oldsrc,filter='data')
  subprocess.run(['sh','scripts/build.sh'],cwd=oldsrc,check=True,capture_output=True)
  oldtar=oldsrc/'dist'/(oldbase+'.tar.gz')
 with tarfile.open(oldtar) as old:old.extractall(d,filter='data')
 olddir=d/oldbase
 expected={line.split()[1]:line.split()[0] for line in (R/'upgrade'/f'{prior}.sha256').read_text().splitlines()}
 actual={str(f.relative_to(olddir/'payload')):hashlib.sha256(f.read_bytes()).hexdigest() for f in (olddir/'payload').rglob('*') if f.is_file()}
 assert expected==actual, 'alpha5 upgrade manifest does not match release payload'
 oldenv={**os.environ,'RELAY_TEST_ROOT':str(root),'PATH':str(bin)+':'+os.environ['PATH']}
 for mode in ('running','disabled','stopped'):
  subprocess.run(['sh','install.sh','install'],cwd=olddir,env=oldenv,check=True,capture_output=True)
  subprocess.run(['sh','install.sh','restore-overview'],cwd=olddir,env=oldenv,check=True,capture_output=True)
  service_change(running=(mode=='running'),registered=(mode=='running'),enabled=(mode!='disabled'))
  state_before={k:service_state()[k] for k in ('running','registered','enabled')}
  starts=service_state()['calls'].count('history:start');hist=(history_dir/'samples.tsv');hist.write_text('persist this volatile history')
  previous=snap();fail_once('rpcd:restart');run('upgrade',False)
  assert previous==snap(),mode
  assert state_before=={k:service_state()[k] for k in state_before},mode
  assert service_state()['calls'].count('history:start')==starts
  # Failure after a later replacement restores previous file bytes and leaves service alone.
  fake=bin/'mv';failmark=d/'alpha5-rename-fail';fake.write_text('#!/bin/sh\ncase "$2" in */usr/share/nightfall-relay/VERSION) if [ ! -e "'+str(failmark)+'" ]; then touch "'+str(failmark)+'";exit 1;fi;;esac\nexec /bin/mv "$@"\n');fake.chmod(0o755)
  run('upgrade',False);assert failmark.exists() and snap()==previous;fake.unlink();failmark.unlink()
  # Inherited worker lock is accepted only with actually open FD 9 on exact path.
  failed=subprocess.run(['sh','install.sh','upgrade'],cwd=pp,env={**oldenv,'RELAY_UPDATE_LOCK_HELD':'1'},capture_output=True);assert failed.returncode!=0
  succeeded=subprocess.run(['sh','-c','exec 9>>"$RELAY_TEST_ROOT/tmp/nightfall-relay-update/lock"; flock -n 9 || exit 99; RELAY_UPDATE_LOCK_HELD=1 sh ./install.sh upgrade'],cwd=pp,env=oldenv,capture_output=True);assert succeeded.returncode==0,succeeded.stderr
  assert not overlay.exists() and hist.read_text()=='persist this volatile history'
  assert state_before=={k:service_state()[k] for k in state_before},mode
  assert service_state()['calls'].count('history:start')==starts
  assert owner_key.read_text()=='fixture public key (unmanaged)'
  # Uninstaller refuses active registered updater if it cannot be stopped.
  service_change(update_registered=True);fail_once('update:stop');run('remove',False);assert rpc.exists()
  statefile=update_dir/'state.json';statefile.write_text('{}');statefile.chmod(0o600)
  run('remove');assert not statefile.exists() and update_lock.exists() and owner_key.exists();assert before==snap()
 # The two known user fork artifacts and verified signed-updater alpha6.
 for prior,variant in [('0.1.0-alpha6','-signed'),('0.1.0-alpha9',''),('0.1.0-alpha13',''),('0.1.0-alpha14',''),('0.1.0-alpha15',''),('0.1.0-alpha15','-unsigned'),('0.1.0-alpha16',''),('0.1.0-alpha17',''),('0.1.0-alpha18','-owner'),('0.1.0-alpha18','-other'),('0.1.0-alpha19',''),('0.1.0-alpha20',''),('0.1.0-alpha21','')]:
  oldbase='nightfall-relay-'+prior
  oldtar=R/'tests/fixtures'/(oldbase+variant+'.tar.gz')
  if prior=='0.1.0-alpha20' and os.environ.get('RELAY_ALPHA20_FIXTURE'):
   oldtar=pathlib.Path(os.environ['RELAY_ALPHA20_FIXTURE'])
  elif prior in ('0.1.0-alpha6','0.1.0-alpha14','0.1.0-alpha15','0.1.0-alpha16','0.1.0-alpha17','0.1.0-alpha19','0.1.0-alpha20','0.1.0-alpha21'):
   oldsrc=d/(prior+variant+'-source');oldsrc.mkdir()
   ref={'0.1.0-alpha6':'abf58884ad23ddb35b932a1406bd7b2a045099cf','0.1.0-alpha14':'b890f0bc54dea8e0724aa90975b6fe166b97b7a7','0.1.0-alpha15':'88622334fbe6f32b07056a667f36298baaa416af','0.1.0-alpha16':'e50f9da2faaed8d17c3ee7db60a4d422ef4d1df0','0.1.0-alpha17':'9031941','0.1.0-alpha19':'f4d3cebfda08c6cec9c9ac711323e648bf1dfc61','0.1.0-alpha20':'df4104638df241b6d5ceb2ba426604092f7b7a9c','0.1.0-alpha21':'19a8655582117d51b752f76d7cc7fa6f4f805c1b'}[prior]
   if prior=='0.1.0-alpha15' and variant=='-unsigned':ref='911ce937c7fa705bce4b32ed999c5ed4c4fd5030'
   blob=subprocess.check_output(['git','archive',ref],cwd=R)
   with tarfile.open(fileobj=io.BytesIO(blob)) as old:old.extractall(oldsrc,filter='data')
   subprocess.run(['sh','scripts/build.sh'],cwd=oldsrc,check=True,capture_output=True)
   oldtar=oldsrc/'dist'/(oldbase+'.tar.gz')
  if prior=='0.1.0-alpha15':assert hashlib.sha256(oldtar.read_bytes()).hexdigest()==('6d0d6ce59f31ba2cdbceb3dd4f4832fa058bc4d557399220bab8d23ce0c1dccc' if variant=='-unsigned' else '5511df8acae0f05af404cf488ab6de06536b9899eba4104e5766c274ffefe727')
  if prior=='0.1.0-alpha16':assert hashlib.sha256(oldtar.read_bytes()).hexdigest()=='415733b29799ac3b19d7780837a76a7ddf1dba48aba1e675877ef2ab9a352f73'
  if prior=='0.1.0-alpha17':assert hashlib.sha256(oldtar.read_bytes()).hexdigest()=='6058b9be2cea482795f1d87b265107e213c52339ac9091edd225e8ce87945d72'
  if prior=='0.1.0-alpha21':assert hashlib.sha256(oldtar.read_bytes()).hexdigest()=='884aaaf260b881ded4ef63e05b740ea5e60fde447865488a7ff44e99dfcda8cb'
  if prior=='0.1.0-alpha20':assert hashlib.sha256(oldtar.read_bytes()).hexdigest()=='db6dd9aee443872a47e3b5c50d6d5debc650f4d39f704cae760dd12953db22b5'
  if prior=='0.1.0-alpha19':assert hashlib.sha256(oldtar.read_bytes()).hexdigest()=='7506c1800563555cb8c710edd67a634b85de6b9a2e05a6b7d579a66ce7a6d350'
  if prior=='0.1.0-alpha18':assert hashlib.sha256(oldtar.read_bytes()).hexdigest()=={'-owner':'99865b72ab4d17bd0befa9649996f175438b82184f13ec69a49050a432000bed','-other':'56cdd7aaed555f3e1afa134dabe566109d26fcfbdf26bb5edce881fa3f1a5c9a'}[variant]
  fixture_dir=d/('old-'+prior+variant);fixture_dir.mkdir()
  with tarfile.open(oldtar) as old:old.extractall(fixture_dir,filter='data')
  olddir=fixture_dir/oldbase
  expected={ln.split()[1]:ln.split()[0] for ln in (R/'upgrade'/f'{prior}{variant if variant!="-unsigned" else ""}.sha256').read_text().splitlines()}
  assert expected=={str(f.relative_to(olddir/'payload')):hashlib.sha256(f.read_bytes()).hexdigest() for f in (olddir/'payload').rglob('*') if f.is_file()}
  subprocess.run(['sh','install.sh','install'],cwd=olddir,env=oldenv,capture_output=True,check=True)
  hist=history_dir/'samples.tsv';hist.write_text('preserve history')
  night=root/'etc/nightfall-relay-leds.conf';night.write_text('23 7\n')
  hasled=prior!='0.1.0-alpha6'
  namesactive=prior in ('0.1.0-alpha20','0.1.0-alpha21')
  service_change(led_running=hasled,led_registered=hasled,led_enabled=hasled,led_async_stop=hasled,names_running=namesactive,names_registered=namesactive,names_enabled=namesactive,names_cached=namesactive)
  saved=snap()
  calls=len(service_state()['calls']);run('check-upgrade');assert saved==snap() and len(service_state()['calls'])==calls
  if prior in ('0.1.0-alpha17','0.1.0-alpha18','0.1.0-alpha19','0.1.0-alpha20','0.1.0-alpha21'):
   # Neither a local edit nor swapping one exact file from the other alpha18
   # build is authorized. No payload, owner settings, or services may change.
   csspath=root/'www/luci-static/nightfall-relay/dashboard.css';original=csspath.read_bytes()
   altered=[original+b'/* local edit */']
   if prior=='0.1.0-alpha18':
    other='-other' if variant=='-owner' else '-owner'
    with tarfile.open(R/'tests/fixtures'/(oldbase+other+'.tar.gz')) as mixed:altered.append(mixed.extractfile(oldbase+'/payload/'+str(csspath.relative_to(root))).read())
   for data in altered:
    assert data!=original;csspath.write_bytes(data);edited=snap();calls=len(service_state()['calls'])
    run('check-upgrade',False);run('upgrade',False);assert edited==snap() and len(service_state()['calls'])==calls
   csspath.write_bytes(original);assert saved==snap()
  if namesactive:
   fail_once('names:stop');run('upgrade',False);assert saved==snap() and service_state()['names_running']
   fail_once('names:clear');run('upgrade',False);assert saved==snap() and service_state()['names_running']
   fail_once('names:start');run('upgrade',False);assert saved==snap() and service_state()['names_running']
  if hasled:
   fail_once('leds:stop');run('upgrade',False);assert saved==snap() and service_state()['led_running']
  fail_once('rpcd:restart');run('upgrade',False);assert saved==snap()
  assert service_state().get('names_running',False)==namesactive
  if hasled:
   fail_once('leds:start');run('upgrade',False);assert saved==snap() and service_state()['led_running']
  if prior=='0.1.0-alpha18' and variant=='-owner':
   subprocess.run(['sh','install.sh','restore-overview'],cwd=olddir,env=oldenv,capture_output=True,check=True)
   run('check-upgrade')
  run('upgrade');assert hist.read_text()=='preserve history' and night.read_text()=='23 7\n'
  if prior=='0.1.0-alpha18' and variant=='-owner':assert not overlay.exists()
  assert service_state()['led_running']==hasled and service_state()['led_enabled']==hasled
  assert service_state().get('names_running',False)==namesactive and service_state().get('names_enabled',False)==namesactive
  run('remove');assert not service_state()['led_running'] and night.read_text()=='23 7\n'
  night.unlink();assert before==snap()
 # A previously enabled but explicitly stopped service must not be activated.
 subprocess.run(['sh','install.sh','install'],cwd=olddir,env=oldenv,capture_output=True,check=True)
 service_change(led_running=False,led_registered=False,led_enabled=True,led_async_stop=True,names_running=False,names_registered=False,names_enabled=True)
 calls=len(service_state()['calls']);run('upgrade');st=service_state()
 assert st['led_enabled'] and not st['led_running'] and 'leds:start' not in st['calls'][calls:]
 assert st['names_enabled'] and not st['names_running'] and 'names:start' not in st['calls'][calls:]
 run('remove');assert before==snap()
 # Fully disabled/stopped opt-in services stay disabled through the final transition from alpha21.
 subprocess.run(['sh','install.sh','install'],cwd=olddir,env=oldenv,capture_output=True,check=True)
 service_change(led_running=False,led_registered=False,led_enabled=False,names_running=False,names_registered=False,names_enabled=False)
 calls=len(service_state()['calls']);run('upgrade');st=service_state()
 assert not any(st[key] for key in ('led_running','led_enabled','names_running','names_enabled'))
 assert not any(x in ('leds:start','names:start') for x in st['calls'][calls:]);run('remove');assert before==snap()
 # Strict migration from both known alpha22 builds, never from mixed files.
 old22=[]
 for variant,ref,sha in (('a419','0f7c5b58e2874032586e80f1396ff2cfc11ce7b5','a419ee6de4286a174651ace751d6116ede01a90b7e0eb518f8f51cc0692977a8'),('r2','7c1dc9b34104e6d848de626af0d205840010ee56','4497830b5ac1fe4be44e29b34b2f74838c4bb728c638ce9779072e693a7732c0')):
  source=d/('alpha22-'+variant+'-source');source.mkdir()
  blob=subprocess.check_output(['git','archive',ref],cwd=R)
  with tarfile.open(fileobj=io.BytesIO(blob)) as old:old.extractall(source,filter='data')
  subprocess.run(['sh','scripts/build.sh'],cwd=source,check=True,capture_output=True)
  oldtar=source/'dist/nightfall-relay-0.1.0-alpha22.tar.gz';assert hashlib.sha256(oldtar.read_bytes()).hexdigest()==sha
  oldroot=d/('alpha22-'+variant);oldroot.mkdir()
  with tarfile.open(oldtar) as old:old.extractall(oldroot,filter='data')
  original22=oldroot/'nightfall-relay-0.1.0-alpha22';old22.append((variant,original22))
  manifests={line.split()[1]:line.split()[0] for line in (R/'upgrade'/f'0.1.0-alpha22-test-{variant}.sha256').read_text().splitlines()}
  assert manifests=={str(f.relative_to(original22/'payload')):hashlib.sha256(f.read_bytes()).hexdigest() for f in (original22/'payload').rglob('*') if f.is_file()}
 for (variant,original22),(othervariant,other22) in (old22,old22[::-1]):
  changed=[str(f.relative_to(original22/'payload')) for f in (original22/'payload').rglob('*') if f.is_file() and f.read_bytes()!=(other22/'payload'/f.relative_to(original22/'payload')).read_bytes()]
  assert len(changed)>=2
  for mode in ('running','enabled-stopped','disabled'):
   subprocess.run(['sh','install.sh','install'],cwd=original22,env=oldenv,capture_output=True,check=True)
   active=mode=='running';enabled=mode!='disabled'
   service_change(led_running=active,led_registered=active,led_enabled=enabled,led_async_stop=active,names_running=active,names_registered=active,names_enabled=enabled,names_cached=active)
   hist=history_dir/'samples.tsv';hist.write_text('preserve alpha22 RAM history')
   night=root/'etc/nightfall-relay-leds.conf';night.write_text('23 7\n')
   saved=snap();calls=len(service_state()['calls']);run('check-upgrade');assert saved==snap() and len(service_state()['calls'])==calls
   if active:
    leaf=root/changed[0];prior=leaf.read_bytes()
    for data in (prior+b'/* local edit */',(other22/'payload'/changed[0]).read_bytes()):
     leaf.write_bytes(data);edited=snap();run('check-upgrade',False);run('upgrade',False);assert edited==snap() and len(service_state()['calls'])==calls
    leaf.write_bytes(prior);assert saved==snap()
    fake=bin/'mv';failmark=d/'a419-rename-fail';fake.write_text('#!/bin/sh\ncase "$2" in */'+changed[-1]+') if [ ! -e "'+str(failmark)+'" ];then touch "'+str(failmark)+'";exit 1;fi;;esac\nexec /bin/mv "$@"\n');fake.chmod(0o755)
    run('upgrade',False);assert failmark.exists() and saved==snap();fake.unlink();failmark.unlink()
    for failure in ('names:stop','names:clear','names:start','leds:stop','leds:start','rpcd:restart'):
     fail_once(failure);run('upgrade',False);assert saved==snap() and service_state()['led_running'] and service_state()['names_running'],failure
   run('upgrade');assert hist.read_text()=='preserve alpha22 RAM history' and night.read_text()=='23 7\n'
   assert service_state()['led_running']==active and service_state()['led_enabled']==enabled and service_state()['names_running']==active and service_state()['names_enabled']==enabled
   assert all(f.stat().st_mode&0o777==0o600 for f in private_names)
   # The exact new same-version package is not an allowed predecessor.
   final=snap();calls=len(service_state()['calls']);run('check-upgrade',False);run('upgrade',False);assert final==snap() and len(service_state()['calls'])==calls
   run('remove');night.unlink();assert before==snap()
  print('PASS strict alpha22 '+variant+'→'+v+': mixed/modified/final refusal, rollback, private data and service states preserved',flush=True)
 # Reject an altered archive file before writing anything.
 (pp/'payload/usr/share/nightfall-relay/VERSION').write_text('bad')
 run('install',False);assert before==snap()
 print('PASS: archive→check/install/reinstall/remove, originals intact, ownership+integrity, prior releases upgrade, rename/enable/start/RPC rollback, disabled reinstall, secure volatile cleanup, legacy RPC preserved, opt-in names not started, owner names and credentials preserved')
