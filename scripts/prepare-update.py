#!/usr/bin/env python3
"""Prepare detached signed Nightfall Relay update metadata offline. Never publish or generate a key."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import tarfile
import tempfile
import time

REPO = 'Nikolai752/nightfall-relay'
VERSION = re.compile(r'(?:0|[1-9][0-9]{0,4})\.(?:0|[1-9][0-9]{0,4})\.(?:0|[1-9][0-9]{0,4})(?:-alpha[1-9][0-9]{0,4})?\Z')
HEX = re.compile(r'[0-9a-f]{64}\Z')
MAX_ARCHIVE = 512 * 1024
MAX_INSTALLED = 512 * 1024
MAX_EXPANDED = 2 * 1024 * 1024
MAX_ENTRIES = 128
MAX_NOTES = 2048
MIN_TIME = 1577836800
MAX_TIME = 2147483647
MAX_MANIFEST = 8192
MAX_SIGNATURE = 512


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def regular(path: Path) -> bool:
    return path.is_file() and not path.is_symlink()


def inspect_archive(archive: Path) -> tuple[str, bytes, int]:
    require(regular(archive), 'archive must be a regular, non-symlink file')
    size = archive.stat().st_size
    require(0 < size <= MAX_ARCHIVE, 'compressed archive exceeds 512 KiB')
    data = archive.read_bytes()
    require(len(data) == size, 'archive changed while reading')
    name = archive.name
    require(name.startswith('nightfall-relay-') and name.endswith('.tar.gz'), 'wrong archive name')
    version = name[len('nightfall-relay-'):-len('.tar.gz')]
    require(VERSION.fullmatch(version), 'unsupported Relay version')
    base = f'nightfall-relay-{version}'
    files = {}; members = set(); expanded = 0
    # Parse the exact bytes that are hashed; never extract to disk.
    import io
    import gzip
    # Bound total uncompressed bytes, including names, headers and TAR padding.
    with gzip.GzipFile(fileobj=io.BytesIO(data)) as gz:
        plain = gz.read(MAX_EXPANDED + 1)
    require(0 < len(plain) <= MAX_EXPANDED and len(plain) % 512 == 0, 'expanded tar exceeds 2 MiB or is unaligned')
    with tarfile.open(fileobj=io.BytesIO(plain), mode='r:') as tar:
        for entry in tar:
            require(len(members) < MAX_ENTRIES, 'too many tar entries')
            raw = entry.name
            require(plain[entry.offset + 257:entry.offset + 265] == b'ustar\x0000' and not entry.pax_headers, 'use canonical POSIX ustar without extended headers')
            require(entry.uid == 0 and entry.gid == 0, 'tar owner must be 0:0')
            require(len(raw) <= 256, 'tar path too long')
            path = PurePosixPath(raw)
            # Canonical relative paths only; no links or special node types.
            require(re.fullmatch(r'[A-Za-z0-9._/-]+', raw), 'unsupported tar pathname')
            require(raw == str(path) and not raw.startswith('/') and path.parts and path.parts[0] == base and '..' not in path.parts, 'unsafe tar path')
            require(raw not in members, 'duplicate tar path')
            require(entry.isfile() or entry.isdir(), 'non-regular tar entry')
            require(not (entry.mode & 0o7000), 'unsafe tar permissions')
            members.add(raw)
            if entry.isfile():
                require(entry.size >= 0 and expanded + entry.size <= MAX_EXPANDED, 'archive expanded size exceeds 2 MiB')
                expanded += entry.size
                fh = tar.extractfile(entry)
                require(fh is not None, 'missing file body')
                value = fh.read(entry.size + 1)
                require(len(value) == entry.size, 'truncated tar entry')
                files[raw] = value
    # All actual installed files must be represented exactly by the payload manifest.
    require(files.get(f'{base}/payload/usr/share/nightfall-relay/VERSION') == (version+'\n').encode(), 'VERSION mismatch')
    require(files.get(f'{base}/install.sh', b'').startswith(b'#!/bin/sh'), 'installer missing')
    require(f'{base}/SHA256SUMS' in files, 'payload checksum list missing')
    payload = {k[len(f'{base}/payload/'):]:v for k,v in files.items() if k.startswith(f'{base}/payload/')}
    installed = sum(map(len, payload.values()))
    require(0 < installed <= MAX_INSTALLED, 'installed files exceed 512 KiB')
    sums = {}
    for line in files[f'{base}/SHA256SUMS'].decode('ascii').splitlines():
        parts = line.split('  ', 1)
        require(len(parts) == 2 and HEX.fullmatch(parts[0]) and parts[1].startswith('./'), 'malformed payload checksum list')
        k = parts[1][2:]
        require(k not in sums, 'duplicate payload checksum')
        sums[k] = parts[0]
    require(sums == {k:sha(v) for k,v in payload.items()}, 'payload manifests do not match exact archive bytes')
    return version, data, installed


def manifest_bytes(version: str, data: bytes, installed: int, notes: str, issued: int, days: int) -> bytes:
    require(VERSION.fullmatch(version) and 0 < len(data) <= MAX_ARCHIVE and 0 < installed <= MAX_INSTALLED, 'invalid version or size')
    require(isinstance(issued, int) and 1 <= days <= 30, 'validity must be 1–30 days')
    expires = issued + 86400 * days
    require(MIN_TIME <= issued < expires <= MAX_TIME, 'clock outside supported epoch range')
    require(0 < len(notes.encode('utf-8')) <= MAX_NOTES, 'notes must be 1–2048 UTF-8 bytes')
    require(not any((ord(c) < 32 and c not in '\n\t') or ord(c) == 127 for c in notes), 'control characters in notes')
    obj = {'schema':1, 'repo': REPO, 'version':version, 'sha256':sha(data), 'size':len(data), 'installedBytes':installed, 'issued':issued, 'expires':expires, 'notes':notes}
    out = (json.dumps(obj, ensure_ascii=False, separators=(',', ':'))+'\n').encode()
    require(len(out) <= MAX_MANIFEST, 'manifest exceeds 8192 bytes')
    return out


def prepare(archive: Path, notes: Path, secret_key: Path, public_key: Path, out: Path, days: int) -> tuple[str, str]:
    require(regular(secret_key) and regular(public_key) and secret_key.resolve() != public_key.resolve(), 'supply distinct existing regular signing and verification keys')
    require(stat.S_IMODE(secret_key.stat().st_mode) & 0o077 == 0, 'private signing key must be owner-only')
    require(regular(notes), 'notes must be a regular file')
    # Refuse to overwrite any existing delivery or signed manifest.
    require(out.parent.is_dir() and not out.exists() and not out.is_symlink(), 'choose a new output directory')
    version, data, installed = inspect_archive(archive)
    manifest = manifest_bytes(version, data, installed, notes.read_text(encoding='utf-8'), int(time.time()), days)
    with tempfile.TemporaryDirectory(prefix='.relay-sign-', dir=out.parent) as tmp:
        td = Path(tmp); mf = td/'latest.json'; sig = td/'latest.json.sig'
        mf.write_bytes(manifest)
        subprocess.run(['usign','-S','-m',str(mf),'-s',str(secret_key),'-x',str(sig)], check=True)
        require(regular(sig) and 0 < sig.stat().st_size <= MAX_SIGNATURE, 'invalid detached signature size')
        subprocess.run(['usign','-V','-m',str(mf),'-p',str(public_key),'-x',str(sig)], check=True)
        require(mf.read_bytes() == manifest, 'manifest changed during signing')
        # Publishing these two files is a separate, owner-approved operation.
        out.mkdir(mode=0o700)
        try:
            (out/'latest.json').write_bytes(manifest)
            (out/'latest.json.sig').write_bytes(sig.read_bytes())
        except BaseException:
            for f in (out/'latest.json',out/'latest.json.sig'):
                if f.is_file(): f.unlink()
            out.rmdir()
            raise
    return version, sha(data)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--archive', type=Path, required=True)
    p.add_argument('--notes', type=Path, required=True)
    p.add_argument('--secret-key', type=Path, required=True)
    p.add_argument('--public-key', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--days', type=int, default=7)
    a = p.parse_args()
    try:
        version, digest = prepare(a.archive,a.notes,a.secret_key,a.public_key,a.out,a.days)
    except (OSError,ValueError,subprocess.CalledProcessError,tarfile.TarError) as e:
        p.exit(1,f'Остановка: {e}\n')
    print(f'Подписан manifest для Nightfall Relay {version}; SHA-256 TAR: {digest}')
    print('Публикация не выполнялась. Сначала проверьте готовый релиз и точные байты архива.')

if __name__ == '__main__':
    main()
