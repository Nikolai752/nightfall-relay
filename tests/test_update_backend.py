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
# Preserve the legacy alpha15 updater path and check both documented signed
# releases individually, without touching production update metadata.
previous='--previous' in sys.argv
baseline=15 if previous else 16 if '--from-alpha16' in sys.argv else 17
v0=f'0.1.0-alpha{baseline}';v1=(R/'VERSION').read_text().strip()
ref,expected_old={
 15:('88622334fbe6f32b07056a667f36298baaa416af','5511df8acae0f05af404cf488ab6de06536b9899eba4104e5766c274ffefe727'),
 16:('e50f9da2faaed8d17c3ee7db60a4d422ef4d1df0','415733b29799ac3b19d7780837a76a7ddf1dba48aba1e675877ef2ab9a352f73'),
 17:('9bf302dc1fa8be9e52f110b8417bc4aa29bcd5ea','6058b9be2cea482795f1d87b265107e213c52339ac9091edd225e8ce87945d72')
}[baseline]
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
 # Each baseline is reconstructed from an immutable release commit.
 source=t/'previous';source.mkdir()
 blob=run('git','archive',ref,cwd=R).stdout
 with tarfile.open(fileobj=io.BytesIO(blob)) as old:old.extractall(source,filter='data')
 run('sh','scripts/build.sh',cwd=source)
 oldpkg=source/'dist'/f'nightfall-relay-{v0}.tar.gz'
 assert fh(oldpkg)==expected_old
 run('tar','-xzf',oldpkg,'-C',t);p=t/f'nightfall-relay-{v0}'
 run('sh',p/'install.sh','install',env=rootenv)
 for k in ['network','dhcp','wireless']:(root/'etc/config'/k).write_text('must stay unchanged\n')
 # The new write method accepts only one exact object, canonical string
 # hours and optional verified session field; malformed input cannot reach shell.
 led_parser=root/'usr/share/nightfall-relay/update.uc'
 lp=t/'led-input.json'
 for raw,ok in [('{"from":"23","to":"7"}',True),('{"from":"off","to":""}',True),('{"ubus_rpc_session":"abcdef","to":"7","from":"23"}',True),('{"from":"23","to":"23"}',False),('{"from":"24","to":"7"}',False),('{"from":"23","to":"7","extra":true}',False),('{"from":23,"to":7}',False),('{"from":"off","to":"garbage"}',False),('{"from":"23","to":"7","from":"22"}',False)]:
  lp.write_text(raw);z=sp.run(['ucode',led_parser,'ledinput',lp],env=env,capture_output=True)
  assert (z.returncode==0)==ok,(raw,z)
 # Candidate TAR uses the current exact upgrade manifests. Sign only a temporary
 # fixture copy with fresh test keys; production trust is unchanged.
 future=t/'next';shutil.copytree(R,future,ignore=shutil.ignore_patterns('.git','dist','__pycache__'))
 assert (future/'payload/usr/share/nightfall-relay/VERSION').read_text().strip()==v1
 assert (future/'upgrade'/f'{v0}.sha256').is_file()

 run('sh','scripts/build.sh',cwd=future)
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
 sh(b/'curl', '''#!/usr/bin/env python3
import pathlib,sys
D=pathlib.Path(%r);a=sys.argv[1:];url=a[-1];out=pathlib.Path(a[a.index('--output')+1]);assert a[0]=='-q' and a[a.index('--proto')+1]=='=https' and '--tlsv1.2' in a and '--location' not in a and '-L' not in a and a[-2]=='--'
with (D/'requests').open('w') as f:f.write(url+'\\n')
mode=(D/'curl-mode').read_text() if (D/'curl-mode').exists() else ''
if mode=='network':sys.exit(7)
if url==%r:out.write_bytes((D/'signed/latest.json').read_bytes());print('200\\n')
elif url==%r:out.write_bytes((D/'signed/latest.json.sig').read_bytes());print('200\\n')
elif url==%r:out.write_bytes(b'');print('302\\n'+('https://invalid.example/unsupported' if mode=='bad_redirect' else %r))
elif url==%r:out.write_bytes((D/%r).read_bytes()+(b'x' if mode=='bad_bytes' else b''));print('200\\n')
else:raise SystemExit(4)
''' % (str(t),raw,raw+'.sig',gh,cdn,cdn,str(archive.relative_to(t))))
 sh(b/'df', '#!/bin/sh\nsize=8192; [ ! -f '+quote(str(t/'lowspace'))+' ] || size=1\nprintf "Filesystem 1K-blocks Used Available Use%% Mounted on\\nfixture 16384 200 $size 2%% %s\\n" "$2"\n')
 real_sh=shutil.which('sh');assert real_sh
 # Only redirect installer DESTDIR for the test. Parent worker explicitly clears
 # user supplied RELAY_TEST_ROOT; the production router has no selectable root.
 sh(b/'sh', '#!/bin/sh\nRELAY_TEST_ROOT='+quote(str(root))+'; export RELAY_TEST_ROOT;exec '+bbexec+' ash "$@"\n')
 app=root/'usr/share/nightfall-relay';ud=root/'tmp/nightfall-relay-update';key=root/'etc/nightfall-relay-update.pub'
 init=t/'init';sh(init,'#!/bin/sh\n[ "$1" = start ] && exit 0;exit 1\n')
 worker=t/'worker'
 code=(root/'usr/libexec/nightfall-relay-update').read_text().replace('#!/bin/sh','#!'+str(busy/'ash'),1)
 apath=str(b)+':'+str(busy)+':'+os.environ['PATH']
 for old,new in [('export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C','export PATH='+quote(apath)+' LC_ALL=C'),('DIR=/tmp/nightfall-relay-update','DIR='+quote(str(ud))),('APP=/usr/share/nightfall-relay','APP='+quote(str(app))),('KEY=/etc/nightfall-relay-update.pub','KEY='+quote(str(key))),('INIT=/etc/init.d/nightfall-relay-update-job','INIT='+quote(str(init)))]:assert code.count(old)==1;code=code.replace(old,new)
 sh(worker,code)
 rpc=t/'nightfall.relay.update';sh(rpc,(root/'usr/libexec/rpcd/nightfall.relay.update').read_text().replace('/usr/libexec/nightfall-relay-update',str(worker)).replace('#!/bin/sh','#!'+str(busy/'ash'),1))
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
 resetmeta();(app/'VERSION').write_text('0.1.0\n');assert recheck()['state']=='current';(app/'VERSION').write_text(v0+'\n')
 # Local rollback after a normal install failure: unchanged original files and version.
 assert recheck()['state']=='available'
 real_mv=shutil.which('mv');mark=t/'fail-move';mark.touch()
 sh(b/'mv','#!/bin/sh\ncase "$2" in */usr/share/nightfall-relay/VERSION) if [ -f '+quote(str(mark))+' ];then rm '+quote(str(mark))+';exit 1;fi;;esac\nexec '+quote(real_mv)+' "$@"\n')
 assert rpc_call('install',install)['accepted'];assert status()['state']=='installing';assert job(False)['error']=='install_failed'
 for leaf in (p/'payload').rglob('*'):
  if leaf.is_file():assert (root/leaf.relative_to(p/'payload')).read_bytes()==leaf.read_bytes(),leaf
 (b/'mv').unlink();assert recheck()['state']=='available'
 assert rpc_call('install',install)['accepted'];assert rpc_call('install',install)['error']=='busy';s=job();assert s['state']=='success' and s['current']==v1,s
 assert (app/'VERSION').read_text()==v1+'\n'
 for k in ['network','dhcp','wireless']:assert (root/'etc/config'/k).read_text()=='must stay unchanged\n'
 assert key.read_bytes()==pub.read_bytes()
 assert not (root/'etc/rc.d/S95nightfall-relay-update-job').exists();assert not list(ud.glob('.work.*'))
 print(f'PASS {v0} → {v1}: RPC→queued worker→real usign/ucode→TAR installer, local key, missing/changed signature or offer, channel, expiry, TLS redirect policy, hash, space, concurrent confirmation, rollback & confirmed version. No production release or real router used.')
