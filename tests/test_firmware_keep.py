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
 command=['unshare']+([] if os.getuid()==0 else ['--user','--map-root-user'])+['--mount','--pid','--fork','chroot',str(target),'/sbin/sysupgrade','-l']
 a=subprocess.run(command,text=True,capture_output=True,check=True)
 assert set(paths)<=set(a.stdout.splitlines()),'Missing expected private keep-list path'
 assert '/root/unrelated-secret' not in a.stdout.splitlines()
 print('PASS: actual official OpenWrt sysupgrade -l retains all five expected paths, no unrelated /root path or private contents')
