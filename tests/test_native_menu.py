#!/usr/bin/env python3
"""Verify the shipped TAR and menu against unmodified stock OpenWrt file formats.
Requires the verified extracted OpenWrt 25.12.7 x86 rootfs (with LuCI).
No native HTTP server/socket, configuration operation or router access.
"""
from pathlib import Path
import tempfile, subprocess, shutil, tarfile, os, json, sys
rootfs=Path(sys.argv[1]).resolve();project=Path(__file__).resolve().parents[1]
v=(project/'VERSION').read_text().strip();base='nightfall-relay-'+v
loader=str(rootfs/'lib/ld-musl-x86_64.so.1')
libs=str(rootfs/'lib')+':'+str(rootfs/'usr/lib')
uc=[loader,'--library-path',libs,str(rootfs/'usr/bin/ucode'),'-L',str(rootfs/'usr/lib/ucode')]
with tempfile.TemporaryDirectory() as td:
 d=Path(td); root=d/'root';root.mkdir()
 for k in ('etc/openwrt_release','usr/share/ucode/luci/dispatcher.uc','usr/share/ucode/luci/template/admin_status/index.ut'):
  f=root/k;f.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(rootfs/k,f)
 menu=root/'usr/share/luci/menu.d';menu.mkdir(parents=True)
 for f in (rootfs/'usr/share/luci/menu.d').glob('*.json'):
  if 'nightfall-relay' not in f.name:shutil.copy2(f,menu/f.name)
 (root/'www/luci-static/resources').mkdir(parents=True)
 (root/'etc/config').mkdir(parents=True)
 for f in ('network','wireless','dhcp','luci'):
  src=rootfs/'etc/config'/f
  if src.exists():shutil.copy2(src,root/'etc/config'/f)
 initial={str(f.relative_to(root)):f.read_bytes() for f in root.rglob('*') if f.is_file()}
 with tarfile.open(project/'dist'/(base+'.tar.gz')) as tf:tf.extractall(d,filter='data')
 binary=d/'bin';binary.mkdir();jf=binary/'jsonfilter'
 jf.write_text('#!/bin/sh\nexec '+loader+' --library-path '+libs+' '+str(rootfs/'usr/bin/jsonfilter')+' "$@"\n');jf.chmod(0o755)
 env={**os.environ,'PATH':str(binary)+':'+os.environ['PATH'],'RELAY_TEST_ROOT':str(root)}
 def install(a):subprocess.run(['sh','install.sh',a],cwd=d/base,env=env,check=True)
 # Run the actual dispatcher merge algorithm from stock. Only FS root, caching and dynamic
 # dependency lookup are replaced for the isolated fixture. Native glob ordering and schema merge.
 dispatcher=(root/'usr/share/ucode/luci/dispatcher.uc').read_text()
 start=dispatcher.index('function build_pagetree()')
 end=dispatcher.index('\nfunction ',start+1)
 code=dispatcher[start:end]
 code=code.replace("'/usr/share/luci/menu.d/*.json', '/usr/lib/lua/luci/controller/*.lua', '/usr/lib/lua/luci/controller/*/*.lua'",json.dumps(str(menu/'*.json')))
 script=d/'tree.uc';script.write_text("import {glob,readfile} from 'fs';\nlet indexcache=null;\nfunction read_jsonfile(f){return json(readfile(f))}\nfunction check_depends(s){return true}\n"+code+'\nprint(sprintf("%J",build_pagetree()));\n')
 def tree():return json.loads(subprocess.check_output(uc+[str(script)]))
 def children(t):return t['children']['admin']['children']['status']['children']
 before=tree();node=children(before)['overview'];assert node['action']['path']=='admin_status/index'
 install('check');install('install');after=tree()
 overview=children(after)['overview'];assert overview['action']['path']=='nightfall-relay/overview'
 assert overview['order']==node['order'] and overview['title']==node['title'] and overview['depends']==node['depends']
 assert children(after)['nightfall-relay']['action']=={'type':'template','path':'nightfall-relay/overview'}
 assert children(after)['nightfall-relay']['depends']['acl']==['luci-app-nightfall-relay']
 assert 'overview-stock' not in children(after)
 assert all(v.get('title')!='Standard overview' for v in children(after).values())
 # Removing only the new entry restores the complete stock tree (separate Relay panel stays).
 install('restore-overview');restored=tree();assert children(restored)['overview']==node
 assert not 'overview-stock' in children(restored);assert 'nightfall-relay' in children(restored)
 install('install');assert tree()==after;install('remove')
 assert tree()==before
 assert {str(f.relative_to(root)):f.read_bytes() for f in root.rglob('*') if f.is_file() and f!=root/'tmp/nightfall-relay-update/lock'}==initial
 print('PASS: native jsonfilter, exact stock LuCI dispatcher merge, main URL, native route restoration and byte-for-byte unchanged stock files')
 # Re-run with the actual Bootstrap dependencies and native UCI, never host /etc.
 for f in ('usr/share/ucode/luci/template/themes/bootstrap','www/luci-static/bootstrap'):
  shutil.copytree(rootfs/f,root/f,symlinks=True)
 uci=binary/'uci'
 uci.write_text('#!/bin/sh\nexec '+loader+' --library-path '+libs+' '+str(rootfs/'sbin/uci')+' "$@"\n');uci.chmod(0o755)
 config=root/'etc/config/luci';original=config.read_bytes();theme='/luci-static/nightfall-relay'
 def get(k):
  return subprocess.check_output([uci,'-q','-c',root/'etc/config','get','luci.'+k],text=True).strip()
 def active():
  assert get('main.mediaurlbase')==get('themes.NightfallRelay')==theme
  assert get('main.lang')=='auto' and get('main.resourcebase')=='/luci-static/resources'
  for name in ('header','footer','sysauth'):
   assert (root/'usr/share/ucode/luci/template/themes/nightfall-relay'/(name+'.ut')).is_file()
  assert 'modal.login' in (root/'www/luci-static/nightfall-relay/cascade.css').read_text()
 def blocked(action):
  before=config.read_bytes()
  q=subprocess.run(['sh','install.sh',action],cwd=d/base,env=env,capture_output=True)
  assert q.returncode and config.read_bytes()==before,(q.stdout,q.stderr)
 # A conflicting registration must not overwrite somebody else's theme.
 config.write_bytes(original.replace(b'config internal themes',b"config internal themes\n\toption NightfallRelay '/luci-static/other'"))
 blocked('install');config.write_bytes(original)
 # Force a late UCI failure after payload placement and verify rollback.
 native=uci.read_text()
 uci.write_text(native.replace('#!/bin/sh\n','#!/bin/sh\ncase " $* " in *" commit relaytheme "*) exit 7;;esac\n'))
 blocked('install');assert not (root/'usr/share/nightfall-relay/.tar-managed').exists()
 uci.write_text(native)
 install('check');assert config.read_bytes()==original
 install('install');active()
 stamp=config.stat().st_mtime_ns;install('install');active();assert config.stat().st_mtime_ns==stamp
 # Switch the isolated root back to the exact 0.1.1 payload and Bootstrap.
 config.write_bytes(original)
 for line in (project/'upgrade/0.1.1.sha256').read_text().splitlines():
  _,rel=line.split()
  (root/rel).write_bytes(subprocess.check_output(['git','show','01d4708eb0f464a0c03820e1bac85b5402ca8331:payload/'+rel],cwd=project))
 (root/'www/luci-static/nightfall-relay/glass.css').unlink()  # absent in the released 0.1.1 payload
 install('check-upgrade');assert config.read_bytes()==original
 install('upgrade');active()
 # OpenWrt sources the APK defaults in a subshell on the device.
 config.write_bytes(original)
 subprocess.run([loader,'--library-path',libs,rootfs/'bin/busybox','ash','-c','. "$1"','ash',d/base/'activate-theme.sh'],env=env,check=True)
 active()
 print('PASS native UCI theme activation on install, reinstall, upgrade and APK defaults; collision and rollback')
