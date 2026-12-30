#!/usr/bin/env python3
"""Signed update integration using the OpenWrt usign/ucode binaries. No real router,
publication or production credentials. Relocate hardcoded FHS paths in a test-only
copy; mock GitHub transfer, free space and procd transport, not signature comparison,
manifest validation, SHA, extraction, ubus executable JSON, or the real TAR installer."""
import hashlib, io, json, os, pathlib, shutil, subprocess as sp, sys, tarfile, tempfile, time
from shlex import quote
R=pathlib.Path(__file__).resolve().parents[1]
F=pathlib.Path(sys.argv[1]).resolve(); L=F/'lib/ld-musl-x86_64.so.1'
libs=str(F/'lib')+':'+str(F/'usr/lib')
assert L.is_file() and (F/'usr/lib/ucode/fs.so').is_file(), 'usage: test_update_backend.py PATH_TO_OPENWRT_X86_ROOTFS'
previous='--previous' in sys.argv
variant=next((x.removeprefix('--alpha18-') for x in sys.argv if x.startswith('--alpha18-')),None)
assert variant in (None,'owner','other')
stable_from=next((x.removeprefix('--stable-from=') for x in sys.argv if x.startswith('--stable-from=')),None)
assert stable_from in (None,'alpha23','alpha24','alpha25','0.1.1','0.1.2')
assert not stable_from or not (previous or variant)
v0=stable_from if stable_from in ('0.1.1','0.1.2') else '0.1.0-'+stable_from if stable_from else ('0.1.0-alpha18' if variant else ('0.1.0-alpha15' if previous else '0.1.0-alpha16'))
target=(R/'VERSION').read_text().strip()
v1=target if variant or stable_from else '0.1.0-alpha17'
assert not stable_from or v1=='0.1.3', 'Stable migration tests require the actual stable candidate'
def sh(p,s,mode=0o755):p.parent.mkdir(parents=True,exist_ok=True);p.write_text(s);p.chmod(mode);return p
def run(*a,env=None,**kw):return sp.run(a,env=env,check=True,capture_output=True,**kw)
def fh(p):return hashlib.sha256(p.read_bytes()).hexdigest()
with tempfile.TemporaryDirectory() as td:
 t=pathlib.Path(td); root=t/'root'; root.mkdir();b=t/'bin';b.mkdir(); env={**os.environ,'PATH':str(b)+':'+os.environ['PATH']}
 # Worker, RPC entry point and installer use the stock BusyBox ash and core applets;
 # fixture build/preparation still uses the host GNU tools, on the build side.
 bbexec=quote(str(L))+' --library-path '+quote(libs)+' '+quote(str(F/'bin/busybox'))
 busy=t/'busy';busy.mkdir();sh(busy/'ash','#!/bin/sh\nexec '+bbexec+' ash "$@"\n')
 for name in ['awk','cat','sed','gzip','tar','sha256sum','head','flock','wc','cut','grep','ls','readlink','mktemp','cp','chmod','mkdir','mv','rm','sort','cmp','id','rmdir','sleep','date']:
  sh(busy/name,'#!/bin/sh\nexec '+bbexec+' '+name+' "$@"\n')
 for exe in ['ucode','usign','jsonfilter']:
  sh(b/exe,'#!/bin/sh\nexec '+quote(str(L))+' --library-path '+quote(libs)+' '+quote(str(F/'usr/bin'/exe))+(' -L '+quote(str(F/'usr/lib/ucode')) if exe=='ucode' else '')+' "$@"\n')
 for name in ['etc','etc/config','tmp','www/luci-static/resources','usr/share/ucode/luci/template/admin_status','usr/share/luci/menu.d']:(root/name).mkdir(parents=True,exist_ok=True)
 for file in ['etc/openwrt_release','usr/share/ucode/luci/dispatcher.uc','usr/share/ucode/luci/template/admin_status/index.ut','usr/share/luci/menu.d/luci-mod-status.json']:
  shutil.copyfile(F/file,root/file)
 rootenv={**env, 'RELAY_TEST_ROOT':str(root)}
 # Both baselines are reconstructed from immutable release commits.
 source=t/'previous';source.mkdir()
 if stable_from:
  if stable_from=='0.1.2':
   blob=run('git','archive','v0.1.2',cwd=R).stdout
   with tarfile.open(fileobj=io.BytesIO(blob)) as old:old.extractall(source,filter='data')
   run('sh','scripts/build.sh',cwd=source)
   oldpkg=source/'dist'/f'nightfall-relay-{v0}.tar.gz'
   assert fh(oldpkg)=='c67d4d60c4d39934b70be3e68f2da50f654a82b326115e21198a472508286053'
  elif stable_from=='0.1.1':
   blob=run('git','archive','v0.1.1',cwd=R).stdout
   with tarfile.open(fileobj=io.BytesIO(blob)) as old:old.extractall(source,filter='data')
   run('sh','scripts/build.sh',cwd=source)
   oldpkg=source/'dist'/f'nightfall-relay-{v0}.tar.gz'
   assert fh(oldpkg)=='fa2cb4e99cb9d5886f046f574e937d89d70eeb165ed2226f86cbaf3ebfe83c61'
  elif stable_from=='alpha23':
   blob=run('git','archive','f27be6eb2b0add82c4dc46f5fae35999225057f2',cwd=R).stdout
   with tarfile.open(fileobj=io.BytesIO(blob)) as old:old.extractall(source,filter='data')
   run('sh','scripts/build.sh',cwd=source)
   oldpkg=source/'dist'/f'nightfall-relay-{v0}.tar.gz'
   assert fh(oldpkg)=='db7335b5df5d8ee97a9c75348d252d67a791674f81373a709faea3d060781453'
  elif stable_from=='alpha25':
   oldpkg=R/'tests/fixtures/nightfall-relay-0.1.0-alpha25.tar.gz'
   assert fh(oldpkg)=='ae82295de095fb215ce49189451611e6989a81846bd68ec24762e3047a7be65c'
  else:
   raise AssertionError('alpha24 has no exact archive: do not substitute a modified predecessor')
  assert (R/'upgrade'/f'{v0}.sha256').is_file()
 elif variant:
  oldpkg=R/'tests/fixtures'/f'nightfall-relay-{v0}-{variant}.tar.gz'
  assert fh(oldpkg)=={'owner':'99865b72ab4d17bd0befa9649996f175438b82184f13ec69a49050a432000bed','other':'56cdd7aaed555f3e1afa134dabe566109d26fcfbdf26bb5edce881fa3f1a5c9a'}[variant]
 else:
  blob=run('git','archive',('88622334fbe6f32b07056a667f36298baaa416af' if previous else 'e50f9da2faaed8d17c3ee7db60a4d422ef4d1df0'),cwd=R).stdout
  with tarfile.open(fileobj=io.BytesIO(blob)) as old:old.extractall(source,filter='data')
  run('sh','scripts/build.sh',cwd=source)
  oldpkg=source/'dist'/f'nightfall-relay-{v0}.tar.gz'
  assert fh(oldpkg)==('5511df8acae0f05af404cf488ab6de06536b9899eba4104e5766c274ffefe727' if previous else '415733b29799ac3b19d7780837a76a7ddf1dba48aba1e675877ef2ab9a352f73')
 # Stable migrations additionally model the service lifecycle. Transport is
 # isolated, and never executes real rc.common, LED sysfs or a real reboot.
 service=t/'service.json'
 if stable_from:
  service.write_text(json.dumps({'history':{},'leds':{},'names':{},'calls':[]}))
  sh(root/'.relay-test-service','''#!/usr/bin/env python3
import sys,json,pathlib
state=pathlib.Path(%r);hist=pathlib.Path(%r)
s=json.loads(state.read_text())
kind,cmd=sys.argv[1:]
s['calls'].append(kind+':'+cmd)
rc=0
if kind in ('history','leds','names'):
 d=s[kind]
 if cmd in ('enabled','running','registered'):
  rc=0 if d.get(cmd,False) else 1
 elif cmd=='enable':d['enabled']=True
 elif cmd=='disable':d['enabled']=False
 elif cmd=='start':
  if d.get('running'):raise SystemExit(99)
  d['running']=d['registered']=True
  if kind=='history':
   hist.mkdir(mode=0o700,parents=True,exist_ok=True)
 elif cmd=='stop':d['running']=d['registered']=False
 elif cmd in ('restore','clear'):pass
 else:raise SystemExit(99)
elif kind=='update' and cmd=='registered':rc=1
elif (kind,cmd)!=('rpcd','restart'):raise SystemExit(99)
state.write_text(json.dumps(s));raise SystemExit(rc)
''' % (str(service),str(root/'tmp/nightfall-relay-history')))
 def service_intact():
  if not stable_from:return True
  actual=json.loads(service.read_text())
  return all(actual[k]=={'enabled':True,'running':True,'registered':True} for k in ('history','leds','names')) and actual['calls'].count('history:start')==1 and 'history:stop' not in actual['calls']
 run('tar','-xzf',oldpkg,'-C',t);p=t/f'nightfall-relay-{v0}'
 run('sh',p/'install.sh','install',env=rootenv)
 if stable_from:
  state=json.loads(service.read_text())
  assert state['history']=={'enabled':True,'running':True,'registered':True}
  for k in ('leds','names'):state[k]={'enabled':True,'running':True,'registered':True}
  service.write_text(json.dumps(state));assert service_intact()
 for k in ['network','dhcp','wireless']:(root/'etc/config'/k).write_text('must stay unchanged\n')
 night=root/'etc/nightfall-relay-leds.conf';night_schedule='21 7\n' if stable_from=='alpha25' else '23 7\n';night.write_text(night_schedule)
 owner_config={root/'etc'/n:'synthetic private '+n for n in ('nightfall-relay-names.json','nightfall-relay-names-sync.json','nightfall-relay-names-sync.ca')}
 for file,value in owner_config.items():file.write_text(value);file.chmod(0o600)
 def owner_intact():return all(file.read_text()==value and file.stat().st_mode&0o777==0o600 for file,value in owner_config.items())
 hist=root/'tmp/nightfall-relay-history/samples.tsv';hist.parent.mkdir(mode=0o700,exist_ok=True);hist.write_text('keep history\n')
 # The new write method accepts only one exact object, canonical string
 # hours and optional verified session field; malformed input cannot reach shell.
 led_parser=root/'usr/share/nightfall-relay/update.uc'
 lp=t/'led-input.json'
 # Keep testing the old firmware's contract and check the new parser separately.
 candidate=R/'payload/usr/share/nightfall-relay/update.uc'
 cases=[('{"from":"21","to":"7","options":"1011"}',True),('{"from":"21","to":"7","options":"1112"}',False),('{"from":"test","to":""}',True),('{"from":"test","to":"7"}',False),('{"from":"23","to":"7"}',True),('{"from":"off","to":""}',True),('{"ubus_rpc_session":"abcdef","to":"7","from":"23"}',True),('{"from":"23","to":"23"}',False),('{"from":"24","to":"7"}',False),('{"from":"23","to":"7","extra":true}',False),('{"from":23,"to":7}',False),('{"from":"off","to":"garbage"}',False),('{"from":"23","to":"7","from":"22"}',False)]
 for raw,ok in cases[4:]:
  lp.write_text(raw);z=sp.run(['ucode',led_parser,'ledinput',lp],env=env,capture_output=True)
  assert (z.returncode==0)==ok,(raw,z)
 for raw,ok in cases:
  lp.write_text(raw);z=sp.run(['ucode',candidate,'ledinput',lp],env=env,capture_output=True)
  assert (z.returncode==0)==ok,(raw,z)
  if ok:
   data=json.loads(raw)
   assert z.stdout.decode().strip()==' '.join(filter(None,[data['from'],data['to'],data.get('options')])),z
 # Candidate TAR uses the current exact upgrade manifests. Sign only a temporary
 # fixture copy with fresh test keys; production trust is unchanged.
 future=t/'next';future.mkdir()
 if variant or stable_from:
  shutil.copytree(R,future,dirs_exist_ok=True,ignore=shutil.ignore_patterns('.git','dist','__pycache__'))
  (future/'VERSION').write_text(v1+'\n');(future/'payload/usr/share/nightfall-relay/VERSION').write_text(v1+'\n')
  assert (future/'upgrade'/(f'{v0}-{variant}.sha256' if variant else f'{v0}.sha256')).is_file()
 else:
  blob=run('git','archive','9031941',cwd=R).stdout
  with tarfile.open(fileobj=io.BytesIO(blob)) as old:old.extractall(future,filter='data')
  run('sh','scripts/build.sh',cwd=future)
  assert fh(future/'dist'/f'nightfall-relay-{v1}.tar.gz')=='6058b9be2cea482795f1d87b265107e213c52339ac9091edd225e8ce87945d72'
  assert (future/'upgrade'/f'{v0}.sha256').is_file()
 archive=future/'dist'/f'nightfall-relay-{v1}.tar.gz'
 priv=t/'fixture.sec';pub=t/'fixture.pub';run('usign','-G','-p',pub,'-s',priv,env=env);priv.chmod(0o600)
 shutil.copyfile(pub,future/'release-key.pub')
 run('sh','scripts/build.sh',cwd=future)
 listed=run('tar','-tzf',archive).stdout.decode().splitlines()
 assert f'nightfall-relay-{v1}/release-key.pub' in listed and not any(x.endswith('.sec') for x in listed)
 detached=t/'archive.sig';run('usign','-S','-m',archive,'-s',priv,'-x',detached,env=env);run('usign','-V','-m',archive,'-p',pub,'-x',detached,env=env)

 notes=t/'notes';notes.write_text('Проверочный выпуск без публикации.\n');meta=t/'signed'
 run(sys.executable,R/'scripts/prepare-update.py','--archive',archive,'--notes',notes,'--secret-key',priv,'--public-key',pub,'--out',meta,env=env)
 manifest=meta/'latest.json';sig=meta/'latest.json.sig';orig=manifest.read_bytes();original_sig=sig.read_bytes();expected=fh(archive)
 # The only observable network interface in this test: fail on any unexpected flags,
 # URL, redirect or implicit retry. No requests leave the fixture.
 raw='https://raw.githubusercontent.com/Nikolai752/nightfall-relay/main/update/latest.json'
 gh=f'https://github.com/Nikolai752/nightfall-relay/releases/download/v{v1}/nightfall-relay-{v1}.tar.gz';cdn='https://release-assets.githubusercontent.com/github-production-release-asset/42/fixture'
 (t/'fixture-offer').write_text(gh+'\n'+str(archive.relative_to(t))+'\n')
 sh(b/'curl', '''#!/usr/bin/env python3
import pathlib,sys
D=pathlib.Path(%r);a=sys.argv[1:];url=a[-1];out=pathlib.Path(a[a.index('--output')+1]);assert a[0]=='-q' and a[a.index('--proto')+1]=='=https' and '--tlsv1.2' in a and '--location' not in a and '-L' not in a and a[-2]=='--'
with (D/'requests').open('w') as f:f.write(url+'\\n')
gh,archive=(D/'fixture-offer').read_text().splitlines()
mode=(D/'curl-mode').read_text() if (D/'curl-mode').exists() else ''
if mode=='network':sys.exit(7)
if url==%r:out.write_bytes((D/'signed/latest.json').read_bytes());print('200\\n')
elif url==%r:out.write_bytes((D/'signed/latest.json.sig').read_bytes());print('200\\n')
elif url==gh:out.write_bytes(b'');print('302\\n'+('https://invalid.example/unsupported' if mode=='bad_redirect' else %r))
elif url==%r:out.write_bytes((D/archive).read_bytes()+(b'x' if mode=='bad_bytes' else b''));print('200\\n')
else:raise SystemExit(4)
''' % (str(t),raw,raw+'.sig',cdn,cdn))
 sh(b/'df', '#!/bin/sh\nsize=8192; [ ! -f '+quote(str(t/'lowspace'))+' ] || size=1\nprintf "Filesystem 1K-blocks Used Available Use%% Mounted on\\nfixture 16384 200 $size 2%% %s\\n" "$2"\n')
 real_sh=shutil.which('sh');assert real_sh
 # Only redirect installer DESTDIR for the test. Parent worker explicitly clears
 # user supplied RELAY_TEST_ROOT; the production router has no selectable root.
 sh(b/'sh', '#!/bin/sh\nRELAY_TEST_ROOT='+quote(str(root))+'; export RELAY_TEST_ROOT;exec '+bbexec+' ash "$@"\n')
 app=root/'usr/share/nightfall-relay';ud=root/'tmp/nightfall-relay-update';key=root/'etc/nightfall-relay-update.pub'
 init=t/'init';sh(init,'#!/bin/sh\n[ "$1" = start ] && exit 0;exit 1\n')
 worker=t/'worker'
 rpc=t/'nightfall.relay.update'
 def reload_worker():
  code=(root/'usr/libexec/nightfall-relay-update').read_text().replace('#!/bin/sh','#!'+str(busy/'ash'),1)
  apath=str(b)+':'+str(busy)+':'+os.environ['PATH']
  for old,new in [('export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C','export PATH='+quote(apath)+' LC_ALL=C'),('DIR=/tmp/nightfall-relay-update','DIR='+quote(str(ud))),('APP=/usr/share/nightfall-relay','APP='+quote(str(app))),('KEY=/etc/nightfall-relay-update.pub','KEY='+quote(str(key))),('INIT=/etc/init.d/nightfall-relay-update-job','INIT='+quote(str(init)))]:assert code.count(old)==1;code=code.replace(old,new)
  sh(worker,code)
  sh(rpc,(root/'usr/libexec/rpcd/nightfall.relay.update').read_text().replace('/usr/libexec/nightfall-relay-update',str(worker)).replace('#!/bin/sh','#!'+str(busy/'ash'),1))
 reload_worker()
 assert set(json.loads(run(rpc,'list').stdout))=={'status','check','install'}
 acl=json.loads((R/'payload/usr/share/rpcd/acl.d/luci-app-nightfall-relay-update.json').read_text())['luci-app-nightfall-relay-update'];assert acl['read']['ubus']['nightfall.relay.update']==['status'] and set(acl['write']['ubus']['nightfall.relay.update'])=={'check','install'}
 def rpc_call(mode,obj=None):return json.loads(run(rpc,'call',mode,env=env,input=json.dumps(obj or {}).encode()).stdout)
 def status():return rpc_call('status')
 def job(success=True):
  sid=(ud/'job').read_text().splitlines()[0];res=sp.run([worker,'worker',sid],env=env,capture_output=True)
  assert (res.returncode==0)==success,(res,status(),(ud/'install.log').read_text() if (ud/'install.log').exists() else None)
  assert not (ud/'job').exists();return status()
 def recheck(ok=True):
  (ud/'last-check').unlink(missing_ok=True)
  assert rpc_call('check',{'automatic':False,'ubus_rpc_session':'fixture'})=={'accepted':True}
  s=status();assert s['state']=='checking',(s,(ud/'state.json').read_text(),(ud/'job').read_text())
  return job(ok)
 def resign(data):
  manifest.write_bytes((json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n').encode());sig.unlink(missing_ok=True);run('usign','-S','-m',manifest,'-s',priv,'-x',sig,env=env)
 def resetmeta():manifest.write_bytes(orig);sig.write_bytes(original_sig)
 install={'version':v1,'sha256':expected}
 assert status()['error']=='key_missing' and not (t/'requests').exists()
 shutil.copyfile(pub,key);key.chmod(0o600);assert status()['state']=='idle',status()
 if not previous:assert status()['keySha256']==fh(pub)
 assert rpc_call('check',{'automatic':'maybe'})['error']=='invalid_input'
 assert rpc_call('install',install)['error']=='offer_changed'
 offer=recheck();assert offer['state']=='available'
 if not previous:assert offer['expires']>time.time()
 assert rpc_call('check',{'automatic':True})['error']=='rate_limit'
 assert rpc_call('install',dict(version=v1,sha256='0'*64))['error']=='offer_changed'
 assert rpc_call('check',{'automatic':False})['error']=='rate_limit'
 for mode in ('bad_redirect','bad_bytes'):
  assert recheck()['state']=='available'
  (t/'curl-mode').write_text(mode);assert rpc_call('install',install)['accepted'];s=job(False);assert s['error'] in ('download','hash_mismatch'),s;assert (app/'VERSION').read_text().strip()==v0
 (t/'curl-mode').unlink()
 assert recheck()['state']=='available'
 assert rpc_call('install',install)['accepted'];signed=json.loads(orig);signed['sha256']='1'*64;resign(signed);s=job(False);assert s['error']=='offer_changed',s;resetmeta()
 assert recheck()['state']=='available'
 (t/'lowspace').touch();assert rpc_call('install',install)['accepted'];s=job(False);assert s['error']=='space';(t/'lowspace').unlink();assert (app/'VERSION').read_text().strip()==v0
 sig.write_bytes(b'not a signature\n');s=recheck(False);assert s['error']=='signature' and 'version' not in s;assert rpc_call('install',install)['error']=='offer_changed';resetmeta()
 signed=json.loads(orig);signed['expires']=int(time.time())-10;signed['issued']=signed['expires']-60;resign(signed);assert recheck(False)['error']==('manifest_invalid' if previous else 'manifest_expired');resetmeta()
 for ver in (v0,'0.1.0-alpha5'):
  signed=json.loads(orig);signed['version']=ver;resign(signed);assert recheck()['state']=='current'
 resetmeta();(app/'VERSION').write_text(v1+'\n');assert recheck()['state']=='current';(app/'VERSION').write_text(v0+'\n')
 # Local rollback after a normal install failure: unchanged original files and version.
 assert recheck()['state']=='available'
 if stable_from:
  before_rollback={str(x.relative_to(root)):(x.read_bytes(),x.stat().st_mode&0o777) for x in root.rglob('*') if x.is_file() and not str(x.relative_to(root)).startswith('tmp/nightfall-relay-update/')}
 real_mv=shutil.which('mv');mark=t/'fail-move';mark.touch()
 sh(b/'mv','#!/bin/sh\ncase "$2" in */usr/share/nightfall-relay/VERSION) if [ -f '+quote(str(mark))+' ];then rm '+quote(str(mark))+';exit 1;fi;;esac\nexec '+quote(real_mv)+' "$@"\n')
 assert rpc_call('install',install)['accepted'];assert status()['state']=='installing';assert job(False)['error']=='install_failed'
 for leaf in (p/'payload').rglob('*'):
  if leaf.is_file():assert (root/leaf.relative_to(p/'payload')).read_bytes()==leaf.read_bytes(),leaf
 if stable_from:
  after_rollback={str(x.relative_to(root)):(x.read_bytes(),x.stat().st_mode&0o777) for x in root.rglob('*') if x.is_file() and not str(x.relative_to(root)).startswith('tmp/nightfall-relay-update/')}
  assert after_rollback==before_rollback and owner_intact() and service_intact(),'install rollback must restore bytes, modes and absence of new files'
 (b/'mv').unlink();assert recheck()['state']=='available'
 if stable_from:
  css=root/'www/luci-static/nightfall-relay/dashboard.css';old=css.read_bytes()
  css.write_bytes(old+b'/* fixture local edit */')
  def owned_state():
   return {str(x.relative_to(root)):(x.read_bytes(),x.stat().st_mode&0o777) for x in root.rglob('*') if x.is_file() and not str(x.relative_to(root)).startswith('tmp/nightfall-relay-update/')}
  edited=owned_state();assert rpc_call('install',install)['accepted'];assert job(False)['error']=='install_failed'
  assert owned_state()==edited and owner_intact() and service_intact(), 'modified predecessor must be refused without owned-state mutation'
  css.write_bytes(old);assert recheck()['state']=='available'
 if variant:
  # Officially signed candidate does not authorize replacing an edited or mixed
  # installed alpha18 build. Verify the whole old payload, including the edit.
  css='www/luci-static/nightfall-relay/dashboard.css';target=root/css;old=target.read_bytes()
  other='other' if variant=='owner' else 'owner'
  with tarfile.open(R/'tests/fixtures'/f'nightfall-relay-{v0}-{other}.tar.gz') as mixed:
   mixed_css=mixed.extractfile(f'nightfall-relay-{v0}/payload/{css}').read()
  for changed in (old+b'/* local edit */',mixed_css):
   assert changed!=old;target.write_bytes(changed)
   saved={f.relative_to(p/'payload'):(root/f.relative_to(p/'payload')).read_bytes() for f in (p/'payload').rglob('*') if f.is_file()}
   assert rpc_call('install',install)['accepted'];assert job(False)['error']=='install_failed'
   assert all((root/f).read_bytes()==data for f,data in saved.items())
   assert hist.read_text()=='keep history\n' and night.read_text()==night_schedule and key.read_bytes()==pub.read_bytes()
   assert recheck()['state']=='available'
  target.write_bytes(old)
 assert rpc_call('install',install)['accepted'];assert rpc_call('install',install)['error']=='busy';s=job();assert s['state']=='success' and s['current']==v1,s
 assert (app/'VERSION').read_text()==v1+'\n'
 for k in ['network','dhcp','wireless']:assert (root/'etc/config'/k).read_text()=='must stay unchanged\n'
 assert key.read_bytes()==pub.read_bytes()
 assert not (root/'etc/rc.d/S95nightfall-relay-update-job').exists();assert not list(ud.glob('.work.*'))
 assert night.read_text()==night_schedule and hist.read_text()=='keep history\n' and owner_intact() and service_intact()
 if stable_from:
  reload_worker();assert recheck()['state']=='current';assert rpc_call('install',install)['error']=='offer_changed'
  print(f'PASS signed exact {v0}→{v1}: fixture production-style OTA, edited refusal, injected atomic rename rollback, schedule/pair/history/key+services preservation, stable equality refusal',flush=True)
 if not previous and not variant and not stable_from:
  # The same router just installed the exact alpha17 runtime. Reload the installed
  # worker/RPC exactly as LuCI does and deliver a newly signed alpha19 candidate.
  for v1 in ('0.1.0-alpha19','0.1.0-alpha20','0.1.0-alpha21',target):
   reload_worker();future=t/('next'+v1)
   if v1=='0.1.0-alpha19':
    future.mkdir();blob=run('git','archive','f4d3cebfda08c6cec9c9ac711323e648bf1dfc61',cwd=R).stdout
    with tarfile.open(fileobj=io.BytesIO(blob)) as old:old.extractall(future,filter='data')
    run('sh','scripts/build.sh',cwd=future)
    assert fh(future/'dist'/f'nightfall-relay-{v1}.tar.gz')=='7506c1800563555cb8c710edd67a634b85de6b9a2e05a6b7d579a66ce7a6d350'
   elif v1=='0.1.0-alpha20':
    future.mkdir()
    if os.environ.get('RELAY_ALPHA20_FIXTURE'):
     oldpkg=pathlib.Path(os.environ['RELAY_ALPHA20_FIXTURE']);assert fh(oldpkg)=='db6dd9aee443872a47e3b5c50d6d5debc650f4d39f704cae760dd12953db22b5'
     # Use the exact public alpha20 Git tree for rebuilding with the fixture public key.
     blob=run('git','archive','10bedbec5b91a7567b5ba983e347e6fcd0da2424',cwd=R).stdout
    else:blob=run('git','archive','df4104638df241b6d5ceb2ba426604092f7b7a9c',cwd=R).stdout
    with tarfile.open(fileobj=io.BytesIO(blob)) as old:old.extractall(future,filter='data')
    run('sh','scripts/build.sh',cwd=future)
    assert fh(future/'dist'/f'nightfall-relay-{v1}.tar.gz')=='db6dd9aee443872a47e3b5c50d6d5debc650f4d39f704cae760dd12953db22b5'
   elif v1=='0.1.0-alpha21':
    future.mkdir();blob=run('git','archive','19a8655582117d51b752f76d7cc7fa6f4f805c1b',cwd=R).stdout
    with tarfile.open(fileobj=io.BytesIO(blob)) as old:old.extractall(future,filter='data')
    run('sh','scripts/build.sh',cwd=future)
    assert fh(future/'dist'/f'nightfall-relay-{v1}.tar.gz')=='884aaaf260b881ded4ef63e05b740ea5e60fde447865488a7ff44e99dfcda8cb'
   else:shutil.copytree(R,future,ignore=shutil.ignore_patterns('.git','dist','__pycache__'))
   assert (future/'VERSION').read_text()==v1+'\n' and (future/'payload/usr/share/nightfall-relay/VERSION').read_text()==v1+'\n'
   shutil.copyfile(pub,future/'release-key.pub');run('sh','scripts/build.sh',cwd=future)
   archive=future/'dist'/f'nightfall-relay-{v1}.tar.gz';expected=fh(archive)
   detached=archive.with_suffix(archive.suffix+'.sig');run('usign','-S','-m',archive,'-s',priv,'-x',detached,env=env)
   (t/'fixture-offer').write_text(f'https://github.com/Nikolai752/nightfall-relay/releases/download/v{v1}/nightfall-relay-{v1}.tar.gz\n'+str(archive.relative_to(t))+'\n')
   shutil.rmtree(meta);run(sys.executable,R/'scripts/prepare-update.py','--archive',archive,'--notes',notes,'--secret-key',priv,'--public-key',pub,'--out',meta,env=env)
   install={'version':v1,'sha256':expected};assert recheck()['state']=='available'
   if v1==target:
    # Force a rename failure on the final transition from alpha21. All old owned
    # paths, private files and RAM history must still have their original bytes.
    prior={str(x.relative_to(root)):x.read_bytes() for x in root.rglob('*') if x.is_file() and not str(x.relative_to(root)).startswith('tmp/nightfall-relay-update/')}
    mark.touch();sh(b/'mv','#!/bin/sh\ncase "$2" in */usr/share/nightfall-relay/VERSION) if [ -f '+quote(str(mark))+' ];then rm '+quote(str(mark))+';exit 1;fi;;esac\nexec '+quote(real_mv)+' "$@"\n')
    assert rpc_call('install',install)['accepted'];assert job(False)['error']=='install_failed'
    assert all((root/f).read_bytes()==value for f,value in prior.items()) and owner_intact()
    (b/'mv').unlink();assert recheck()['state']=='available'
   assert rpc_call('install',install)['accepted'];s=job();assert s['state']=='success' and s['current']==v1,s
   assert (app/'VERSION').read_text()==v1+'\n' and key.read_bytes()==pub.read_bytes()
   assert night.read_text()==night_schedule and hist.read_text()=='keep history\n' and owner_intact()
   for k in ['network','dhcp','wireless']:assert (root/'etc/config'/k).read_text()=='must stay unchanged\n'
  print(f'PASS signed alpha16→alpha17→alpha19→alpha20→alpha21→{target} on the same fixture router')
  # Exact alpha22 variants (never fabricate a version from a different payload).
  # Both are strictly older than alpha23 and may use the signed OTA route.
  old22=[]
  for variant22,ref,sha in (('a419','0f7c5b58e2874032586e80f1396ff2cfc11ce7b5','a419ee6de4286a174651ace751d6116ede01a90b7e0eb518f8f51cc0692977a8'),('r2','7c1dc9b34104e6d848de626af0d205840010ee56','4497830b5ac1fe4be44e29b34b2f74838c4bb728c638ce9779072e693a7732c0')):
   original=t/(variant22+'-source');original.mkdir();blob=run('git','archive',ref,cwd=R).stdout
   with tarfile.open(fileobj=io.BytesIO(blob)) as old:old.extractall(original,filter='data')
   run('sh','scripts/build.sh',cwd=original)
   assert fh(original/'dist/nightfall-relay-0.1.0-alpha22.tar.gz')==sha
   old22.append((variant22,original/'payload'))
  for (variant22,payload22),(other,otherpayload) in (old22,old22[::-1]):
   current_payload=future/'payload'
   if current_payload.exists():
    for leaf in current_payload.rglob('*'):
     if leaf.is_file() and not (payload22/leaf.relative_to(current_payload)).exists():
      (root/leaf.relative_to(current_payload)).unlink(missing_ok=True)
   for leaf in payload22.rglob('*'):
    if leaf.is_file():shutil.copy2(leaf,root/leaf.relative_to(payload22))
   reload_worker()
   assert (app/'VERSION').read_text()=='0.1.0-alpha22\n'
   assert recheck()['state']=='available'
   # The signature validates the offer, not an altered installed predecessor.
   changed=next(leaf.relative_to(payload22) for leaf in payload22.rglob('*') if leaf.is_file() and leaf.read_bytes()!=(otherpayload/leaf.relative_to(payload22)).read_bytes())
   old=(root/changed).read_bytes()
   for altered in (old+b'/* local edit */',(otherpayload/changed).read_bytes()):
    (root/changed).write_bytes(altered)
    saved={str(x.relative_to(root)):x.read_bytes() for x in root.rglob('*') if x.is_file() and not str(x.relative_to(root)).startswith('tmp/nightfall-relay-update/')}
    assert rpc_call('install',install)['accepted'];assert job(False)['error']=='install_failed'
    assert all((root/f).read_bytes()==value for f,value in saved.items()) and owner_intact()
    assert recheck()['state']=='available'
   (root/changed).write_bytes(old)
   prior={str(x.relative_to(root)):x.read_bytes() for x in root.rglob('*') if x.is_file() and not str(x.relative_to(root)).startswith('tmp/nightfall-relay-update/')}
   mark.touch();sh(b/'mv','#!/bin/sh\ncase "$2" in */usr/share/nightfall-relay/VERSION) if [ -f '+quote(str(mark))+' ];then rm '+quote(str(mark))+';exit 1;fi;;esac\nexec '+quote(real_mv)+' "$@"\n')
   assert rpc_call('install',install)['accepted'];assert job(False)['error']=='install_failed'
   assert all((root/f).read_bytes()==value for f,value in prior.items()) and owner_intact()
   (b/'mv').unlink();assert recheck()['state']=='available'
   assert rpc_call('install',install)['accepted'];assert job()['state']=='success'
   assert (app/'VERSION').read_text()==target+'\n' and key.read_bytes()==pub.read_bytes()
   assert night.read_text()==night_schedule and hist.read_text()=='keep history\n' and owner_intact()
   for k in ('network','dhcp','wireless'):assert (root/'etc/config'/k).read_text()=='must stay unchanged\n'
   reload_worker();assert recheck()['state']=='current';assert rpc_call('install',install)['error']=='offer_changed'
   print('PASS signed alpha22 '+variant22+'→'+target+': exact predecessor, modified/mixed refusal, rollback, equality refusal',flush=True)

 print('PASS: RPC→queued worker→real usign/ucode→TAR installer, local key, missing/changed signature or offer, channel, expiry, TLS redirect policy, hash, space, concurrent confirmation, rollback & confirmed version. No production release or real router used.')
