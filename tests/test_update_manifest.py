#!/usr/bin/env python3
"""Test the offline manifest producer without generating real credentials."""
from pathlib import Path
import hashlib, importlib.util, io, json, os, tarfile, tempfile, time
root=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('prepare_update',root/'scripts/prepare-update.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def expect_bad(fn):
 try: fn()
 except ValueError: pass
 else: raise AssertionError('malformed input accepted')
def make(p,version='0.1.0-alpha7',extra=None,wrong_sum=False,wrong_ver=False):
 base=f'nightfall-relay-{version}'
 content={f'{base}/payload/usr/share/nightfall-relay/VERSION':(b'0.1.0-alpha6\n' if wrong_ver else (version+'\n').encode()),f'{base}/payload/www/test.js':b'console.log(1);'}
 sums=''.join((('0'*64 if wrong_sum else hashlib.sha256(v).hexdigest())+'  ./'+k.split('/payload/',1)[1]+'\n') for k,v in content.items()).encode()
 content[f'{base}/SHA256SUMS']=sums;content[f'{base}/install.sh']=b'#!/bin/sh\nexit 0\n'
 with tarfile.open(p,'w:gz',format=tarfile.USTAR_FORMAT) as t:
  for k,v in content.items():
   x=tarfile.TarInfo(k);x.size=len(v);t.addfile(x,io.BytesIO(v))
  if extra:
   x=tarfile.TarInfo(extra[0]);x.type=extra[1];x.linkname='../../bad' if x.issym() else '';x.size=0;t.addfile(x)
with tempfile.TemporaryDirectory() as td:
 p=Path(td)/'nightfall-relay-0.1.0-alpha7.tar.gz';make(p)
 v,data,inst=m.inspect_archive(p);assert v=='0.1.0-alpha7' and inst>0
 now=1798000000; raw=m.manifest_bytes(v,data,inst,'Изменения.\nНовая версия.',now,7);assert raw.endswith(b'\n');a=json.loads(raw);assert a['repo']==m.REPO and a['size']==len(data) and a['installedBytes']==inst and a['sha256']==hashlib.sha256(data).hexdigest() and a['expires']==now+604800
 expect_bad(lambda:m.manifest_bytes(v,data,inst,'x\x01',now,1));expect_bad(lambda:m.manifest_bytes(v,data,inst,'я'*1025,now,1));expect_bad(lambda:m.manifest_bytes(v,data,inst,'ok',now,31));expect_bad(lambda:m.manifest_bytes(v,data,inst,'ok',0,7));expect_bad(lambda:m.manifest_bytes('foo',data,inst,'ok',now,7))
 for args in ({'extra':('../bad',tarfile.REGTYPE)},{'extra':('nightfall-relay-0.1.0-alpha7/payload/link',tarfile.SYMTYPE)},{'extra':('nightfall-relay-0.1.0-alpha7/install.sh',tarfile.REGTYPE)},{'wrong_sum':True},{'wrong_ver':True}):
  make(p,**args);expect_bad(lambda:m.inspect_archive(p))
 # A temporary unit-test key is deliberately not generated here; secure updater tests exercise real usign when available.
 print('offline manifest format, payload checksum, traversal, links, duplicate, wrong version/digest and bounds: OK')
