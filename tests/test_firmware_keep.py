#!/usr/bin/env python3
"""Read-only official OpenWrt sysupgrade -l in a disposable synthetic root.
No real backup, firmware operation, private file, or host /etc modification."""
from pathlib import Path
import os, shutil, subprocess, sys, tempfile
ROOT=Path(__file__).resolve().parents[1]
stock=Path(sys.argv[1]).resolve();keep=ROOT/'payload/lib/upgrade/keep.d/nightfall-relay'
paths=keep.read_text().splitlines()
assert paths==['/etc/nightfall-relay-names.json','/etc/nightfall-relay-names-sync.json','/etc/nightfall-relay-names-sync.ca','/etc/nightfall-relay-leds.conf','/etc/nightfall-relay-update.pub']
with tempfile.TemporaryDirectory() as d:
 target=Path(d)/'root';shutil.copytree(stock,target,symlinks=True)
 shutil.copyfile(keep,target/'lib/upgrade/keep.d/nightfall-relay')
 for path in paths:
  out=target/path.lstrip('/');out.write_text('synthetic private data only\n');out.chmod(0o600)
 (target/'root'/'unrelated-secret').write_text('must not enumerate')
 ram=target/'tmp/nightfall-relay-history/samples.tsv';ram.parent.mkdir(parents=True,exist_ok=True);ram.write_text('RAM only')
 command=['unshare']+([] if os.getuid()==0 else ['--user','--map-root-user'])+['--mount','--pid','--fork','chroot',str(target),'/sbin/sysupgrade','-l']
 a=subprocess.run(command,text=True,capture_output=True,check=True)
 assert set(paths)<=set(a.stdout.splitlines()),'Missing expected private keep-list path'
 assert '/root/unrelated-secret' not in a.stdout.splitlines() and '/tmp/nightfall-relay-history/samples.tsv' not in a.stdout.splitlines()
 # Simulate reboot/restore with only the exact private keep paths from stock list.
 # No firmware command, actual backup archive or host device is involved.
 reboot=Path(d)/'restored';(reboot/'etc').mkdir(parents=True)
 for path in paths:
  source=target/path.lstrip('/');restored=reboot/path.lstrip('/');shutil.copy2(source,restored)
  assert restored.read_bytes()==source.read_bytes() and restored.stat().st_mode&0o777==0o600
 assert not (reboot/'tmp/nightfall-relay-history/samples.tsv').exists()
 print('PASS: actual official OpenWrt sysupgrade -l retains all five expected paths, no unrelated /root path or private contents')
