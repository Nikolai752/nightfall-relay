#!/usr/bin/env python3
"""Verify the dedicated native procd reboot ACL, without rebooting anything.

No procd, system reboot endpoint, or host router starts here. The optional
native test asks real stock rpcd to evaluate its access matrix, never invokes
system.reboot. UI confirmation/cancellation has separate browser coverage.
"""
import argparse
import errno
import json
import os
from pathlib import Path
import shutil
import socket
import stat
import subprocess as sp
import sys
import tempfile
import time

R = Path(__file__).resolve().parents[1]
GROUP = 'luci-app-nightfall-relay-reboot'
ACL = Path('usr/share/rpcd/acl.d') / (GROUP + '.json')
p = argparse.ArgumentParser()
p.add_argument('stock', nargs='?', type=Path)
p.add_argument('--require-rpcd', action='store_true')
p.add_argument('--namespace', action='store_true', help=argparse.SUPPRESS)
a = p.parse_args()

acl = json.loads((R / 'payload' / ACL).read_text())
assert set(acl) == {GROUP}
assert set(acl[GROUP]) == {'description', 'write'}
assert acl[GROUP]['write'] == {'ubus': {'system': ['reboot']}}
# No existing Relay read or unrelated write group implicitly grants reboot.
for other in (R / 'payload/usr/share/rpcd/acl.d').glob('*.json'):
    if other.name != ACL.name:
        for entry in json.loads(other.read_text()).values():
            for rights in (entry.get('read', {}), entry.get('write', {})):
                ubus = rights.get('ubus', {})
                assert not any(name in ubus for name in ('system', '*')), other
                assert not rights.get('file'), other
print('PASS dedicated write-only ACL for exact native system.reboot; no grant via other Relay groups', flush=True)


def skip(reason):
    if a.require_rpcd:
        raise AssertionError(reason)
    print('SKIP native rpcd ACL matrix: ' + reason, flush=True)
    raise SystemExit(0)


if a.stock is None:
    skip('pinned stock OpenWrt fixture not supplied')
F = a.stock.resolve()
assert (F / 'sbin/rpcd').is_file() and (F / 'sbin/ubusd').is_file(), 'invalid stock fixture'
try:
    probe = socket.socket(socket.AF_UNIX)
    probe.close()
except PermissionError as e:
    assert e.errno in (errno.EPERM, errno.EACCES), e
    skip('sandbox denies AF_UNIX sockets')
if os.getuid() != 0 and not a.namespace:
    cmd = ['unshare', '-Ur', sys.executable, __file__, str(F), '--namespace']
    if a.require_rpcd:
        cmd.append('--require-rpcd')
    result = sp.run(cmd)
    if result.returncode and not a.require_rpcd:
        # Do not silently hide assertions in an executed test: retry no code.
        raise SystemExit(result.returncode)
    raise SystemExit(result.returncode)
assert os.getuid() == 0, 'use an isolated user namespace or trusted disposable CI root'

with tempfile.TemporaryDirectory() as td:
    root = Path(td) / 'root'
    shutil.copytree(F, root, symlinks=True)
    if a.namespace:
        # Match the existing stock fixture strategy for a single uid mapping.
        pw = root / 'etc/passwd'
        pw.write_text(pw.read_text().replace('ubus:x:81:81:', 'ubus:x:0:0:'))
        gr = root / 'etc/group'
        gr.write_text(gr.read_text().replace('ubus:x:81:', 'ubus:x:0:'))
    for src in (R / 'payload/usr/share/rpcd/acl.d').glob('*.json'):
        dst = root / ACL.parent / src.name
        dst.parent.mkdir(exist_ok=True, parents=True)
        shutil.copy2(src, dst)
    (root / 'tmp').chmod(0o1777)
    for subdir in ('tmp/run/rpcd', 'tmp/run/ubus'):
        (root / subdir).mkdir(exist_ok=True, parents=True)
    try:
        for name, minor in (('null', 3), ('random', 8), ('urandom', 9)):
            device = root / 'dev' / name
            if not device.exists() or not stat.S_ISCHR(device.lstat().st_mode):
                if device.exists():
                    assert device.is_file() and not device.is_symlink()
                    device.unlink()
                os.mknod(device, stat.S_IFCHR | 0o666, os.makedev(1, minor))
                device.chmod(0o666)
    except PermissionError:
        skip('sandbox denies private fixture device nodes')
    password = 'relay-test-reboot-only'
    hashed = sp.run(['openssl', 'passwd', '-6', '-salt', 'relayreboot', '-stdin'],
                    input=password + '\n', text=True, capture_output=True, check=True).stdout.strip()
    roles = {
        'viewer': ["list read 'luci-app-nightfall-relay'", f"list read '{GROUP}'"],
        'maintainer': ["list read 'luci-app-nightfall-relay'", "list write 'luci-app-nightfall-relay-names'", "list write 'luci-app-nightfall-relay-update'"],
        'operator': [f"list write '{GROUP}'"],
    }
    rpcd_conf = "config rpcd\n option timeout 30\n"
    for username, rules in roles.items():
        rpcd_conf += f"config login\n option username '{username}'\n option password '{hashed}'\n " + '\n '.join(rules) + '\n'
    (root / 'etc/config/rpcd').write_text(rpcd_conf)
    sock = '/tmp/relay-reboot-matrix.sock'
    def command(*args):
        return sp.run(['chroot', str(root), *args], capture_output=True)
    # Only informational session.access and synthetic session.login run over
    # the isolated socket. Never intentionally call an operating-system method.
    def ubus(method, data):
        assert method in ('login', 'access')
        reply = command('/bin/ubus', '-S', '-s', sock, 'call', 'session', method, json.dumps(data))
        return json.loads(reply.stdout) if reply.returncode == 0 else None
    daemons = []
    try:
        daemons.append(sp.Popen(['chroot', str(root), '/sbin/ubusd', '-s', sock], stdout=sp.DEVNULL, stderr=sp.PIPE))
        for _ in range(100):
            if (root / sock.lstrip('/')).exists():
                break
            time.sleep(.02)
        assert (root / sock.lstrip('/')).exists(), 'isolated ubusd did not start'
        daemons.append(sp.Popen(['chroot', str(root), '/sbin/rpcd', '-s', sock], stdout=sp.DEVNULL, stderr=sp.PIPE))
        sessions = {'anonymous': '0' * 32}
        for username in roles:
            for _ in range(100):
                result = ubus('login', {'username': username, 'password': password})
                if result and result.get('ubus_rpc_session'):
                    break
                time.sleep(.03)
            assert result and result.get('ubus_rpc_session'), f'isolated rpcd login failed: {username}'
            sessions[username] = result['ubus_rpc_session']
        assert len(set(sessions.values())) == len(sessions)
        adjacent = [('system', meth) for meth in ('sysupgrade', 'signal', 'watchdog', 'validate_firmware_image')]
        adjacent += [('file', 'exec'), ('file', 'read'), ('uci', 'set'), ('service', 'list')]
        for role, sid in sessions.items():
            matrix = [('system', 'reboot', role == 'operator')]
            matrix += [(obj, meth, False) for obj, meth in adjacent]
            for obj, meth, expected in matrix:
                result = ubus('access', {'ubus_rpc_session': sid, 'scope': 'ubus', 'object': obj, 'function': meth})
                assert result is not None and result.get('access') is expected, (role, obj, meth, expected)
        print('PASS native rpcd access: anonymous, read-only and names/update roles denied; dedicated operator allowed only exact reboot; no host reboot invoked', flush=True)
    finally:
        for daemon in reversed(daemons):
            if daemon.poll() is None:
                daemon.terminate()
            try:
                daemon.wait(timeout=5)
            except sp.TimeoutExpired:
                daemon.kill()
                daemon.wait()
            if daemon.stderr:
                daemon.stderr.close()
