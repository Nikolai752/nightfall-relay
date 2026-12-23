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
 def run(what,success=True):
  p=subprocess.run(['sh','./install.sh',what],cwd=pp,env={**os.environ,'RELAY_TEST_ROOT':str(root),'PATH':str(bin)+':'+os.environ['PATH']},capture_output=True)
  assert (p.returncode==0)==success,(what,p.returncode,p.stdout,p.stderr)
 def snap():return {str(p.relative_to(root)):p.read_bytes() for p in root.rglob('*') if p.is_file()}
 before=snap();run('check');assert before==snap()
 other=stock.parent/'other.json';other.write_text(json.dumps(native));run('install',False);other.unlink();assert before==snap()
 native['admin/status/overview']['action']['path']='other/overview';stock.write_text(json.dumps(native));run('check',False);stock.write_bytes(before[str(stock.relative_to(root))])
 run('install');installed=snap(); assert all(installed[k]==v for k,v in before.items());assert (root/'usr/libexec/rpcd/nightfall.relay').stat().st_mode & 0o111
 run('install');assert installed==snap()
 rpc=root/'usr/libexec/rpcd/nightfall.relay'
 assert json.loads(subprocess.check_output([str(rpc),'list']))=={'snapshot':{}}
 assert subprocess.run([str(rpc),'call','configure']).returncode!=0
 acl=json.loads((root/'usr/share/rpcd/acl.d/luci-app-nightfall-relay.json').read_text()); assert acl['luci-app-nightfall-relay']=={'description':'Read local repeater link, station and system measurements','read':{'ubus':{'nightfall.relay':['snapshot']}}}
 menu=json.loads((root/'usr/share/luci/menu.d/luci-app-nightfall-relay.json').read_text());assert menu['admin/status/nightfall-relay']['depends']['acl']==['luci-app-nightfall-relay']
 overlay=root/'usr/share/luci/menu.d/zz-nightfall-relay-overview.json';override=json.loads(overlay.read_text())
 assert override['admin/status/overview']['action']['path']=='nightfall-relay/overview'
 assert override['admin/status/overview']['depends']['acl']==native['admin/status/overview']['depends']['acl']
 assert override['admin/status/overview-stock']['action']['path']=='admin_status/index'
 run('restore-overview');assert not overlay.exists();assert stock.read_bytes()==before[str(stock.relative_to(root))]
 run('install');assert installed==snap()
 m=root/'usr/share/nightfall-relay/.tar-managed';m.unlink();run('remove',False);assert rpc.exists();m.write_text('nightfall-relay-tar-v1\n')
 rpc.write_bytes(b'changed manually');run('remove',False);rpc.write_bytes(installed[str(rpc.relative_to(root))])
 run('remove');assert before==snap()
 # Real earlier release artifacts, direct upgrade, failed rename restores every prior byte.
 for prior in ('0.1.0-alpha1','0.1.0-alpha2'):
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
  run('upgrade');assert installed==snap()
  run('remove');assert before==snap()
 # Respect alpha2 deliberate restore-overview choice through update.
 oldbase='nightfall-relay-0.1.0-alpha2'
 if (d/oldbase).exists():
  for action in ('install','restore-overview'):subprocess.run(['sh','install.sh',action],cwd=d/oldbase,env={**os.environ,'RELAY_TEST_ROOT':str(root),'PATH':str(bin)+':'+os.environ['PATH']},check=True,capture_output=True)
  run('upgrade');assert not overlay.exists();run('install');assert installed==snap();run('remove');assert before==snap()
 # Reject an altered archive file before writing anything.
 (pp/'payload/usr/share/nightfall-relay/VERSION').write_text('bad')
 run('install',False);assert before==snap()
 print('PASS: archive→check/install/reinstall/remove, original files intact, ownership and integrity checks, read-only RPC registration')
