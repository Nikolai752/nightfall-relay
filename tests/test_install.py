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
 def run(what,success=True):
  p=subprocess.run(['sh','./install.sh',what],cwd=pp,env={**os.environ,'RELAY_TEST_ROOT':str(root)},capture_output=True)
  assert (p.returncode==0)==success,(what,p.returncode,p.stdout,p.stderr)
 def snap():return {str(p.relative_to(root)):p.read_bytes() for p in root.rglob('*') if p.is_file()}
 before=snap();run('check');assert before==snap()
 run('install');installed=snap(); assert all(installed[k]==v for k,v in before.items());assert (root/'usr/libexec/rpcd/nightfall.relay').stat().st_mode & 0o111
 run('install');assert installed==snap()
 rpc=root/'usr/libexec/rpcd/nightfall.relay'
 assert json.loads(subprocess.check_output([str(rpc),'list']))=={'snapshot':{}}
 assert subprocess.run([str(rpc),'call','configure']).returncode!=0
 acl=json.loads((root/'usr/share/rpcd/acl.d/luci-app-nightfall-relay.json').read_text()); assert acl['luci-app-nightfall-relay']=={'description':'Read local repeater link, station and system measurements','read':{'ubus':{'nightfall.relay':['snapshot']}}}
 menu=json.loads((root/'usr/share/luci/menu.d/luci-app-nightfall-relay.json').read_text());assert menu['admin/status/nightfall-relay']['depends']['acl']==['luci-app-nightfall-relay']
 m=root/'usr/share/nightfall-relay/.tar-managed';m.unlink();run('remove',False);assert rpc.exists();m.write_text('nightfall-relay-tar-v1\n')
 rpc.write_bytes(b'changed manually');run('remove',False);rpc.write_bytes(installed[str(rpc.relative_to(root))])
 run('remove');assert before==snap()
 # Reject an altered archive file before writing anything.
 (pp/'payload/usr/share/nightfall-relay/VERSION').write_text('bad')
 run('install',False);assert before==snap()
 print('PASS: archive→check/install/reinstall/remove, original files intact, ownership and integrity checks, read-only RPC registration')
