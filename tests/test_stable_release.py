#!/usr/bin/env python3
"""Exercise exact release workflow shell bodies offline; native manifest parser optional.
No network, no real signing keys, no gh invocation or publication. The release
publication tests substitute a local fake gh which merely copies test bytes.
"""
import argparse
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import subprocess as sp
import tarfile
import tempfile
import textwrap

R = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('stock', nargs='?', type=Path)
args = parser.parse_args()
workflow = (R / '.github/workflows/release.yml').read_text()
assert "tags: ['v*-alpha*', 'v0.1.1', 'v0.1.2', 'v0.1.3']" in workflow
assert 'environment: relay-release' in workflow and 'needs: verify' in workflow
assert 'github.repository == \'Nikolai752/nightfall-relay\' && github.ref_type == \'tag\'' in workflow


def shell_step(name):
    start = workflow.index('      - name: ' + name + '\n')
    section = workflow[start:].split('\n      - name:', 1)[0]
    body = section.split('        run: |\n', 1)[1]
    return textwrap.dedent(body)


verify = shell_step('Verify the tag, archive and immutable asset names')
notes = shell_step('Prepare release notes')
sign = shell_step('Sign against committed trust anchor (mandatory for stable)')
publish = shell_step('Publish immutable release assets without replacing existing release')
assert 'usign -V -m' in sign and '--public-key release-key.pub' in sign
assert 'git push' not in publish and 'update/latest.json' not in publish  # activation stays manual

# A synthetic valid archive/manifest demonstrates that the producer already
# supports stable SemVer, without invoking usign or generating any key.
module_path = R / 'scripts/prepare-update.py'
spec = importlib.util.spec_from_file_location('prepare_update', module_path)
meta = importlib.util.module_from_spec(spec); spec.loader.exec_module(meta)

def archive_fixture(target, v):
    base = f'nightfall-relay-{v}'
    payload = {'usr/share/nightfall-relay/VERSION': (v + '\n').encode(), 'www/test.js': b'console.log(1);'}
    files = {f'{base}/payload/{k}': data for k, data in payload.items()}
    files[f'{base}/install.sh'] = b'#!/bin/sh\nexit 0\n'
    files[f'{base}/SHA256SUMS'] = ''.join(hashlib.sha256(data).hexdigest()+f'  ./{k}\n' for k,data in payload.items()).encode()
    with tarfile.open(target, 'w:gz', format=tarfile.USTAR_FORMAT) as tar:
        for k, data in files.items():
            info = tarfile.TarInfo(k); info.size = len(data); tar.addfile(info, io.BytesIO(data))

with tempfile.TemporaryDirectory() as td:
    temp = Path(td)
    stock = args.stock.resolve() if args.stock else None
    epoch = 1798000000
    uc = [str(stock / 'lib/ld-musl-x86_64.so.1'), '--library-path', f'{stock}/lib:{stock}/usr/lib', str(stock/'usr/bin/ucode'), '-L', str(stock/'usr/lib/ucode'), str(R/'payload/usr/share/nightfall-relay/update.uc')] if stock else None
    manifests = {}
    for v in ('0.1.0-alpha23', '0.1.0-alpha25', '0.1.0', '0.2.0-alpha1', '0.1.1', '0.1.2', '0.1.3'):
        tar = temp/f'nightfall-relay-{v}.tar.gz'; archive_fixture(tar, v)
        checked, data, size = meta.inspect_archive(tar)
        assert checked == v
        mf = temp / (v+'.json'); mf.write_bytes(meta.manifest_bytes(v, data, size, 'Release fixture', epoch, 7)); manifests[v] = mf
        assert json.loads(mf.read_bytes())['version'] == v
    if uc:
        for current, offered, expect in [('0.1.0-alpha23','0.1.0',1),('0.1.0-alpha25','0.1.0',1),('0.1.0','0.1.0-alpha25',0),('0.1.0','0.2.0-alpha1',0),('0.1.0','0.1.0',0),('0.1.0','0.1.1',1),('0.1.1','0.1.2',1),('0.1.2','0.1.1',0),('0.1.2','0.1.2',0),('0.1.2','0.1.3',1),('0.1.3','0.1.2',0),('0.1.3','0.1.3',0),('0.1.0-alpha23','0.1.0-alpha25',1)]:
            reply = sp.check_output(uc + ['manifest', str(manifests[offered]), current, str(epoch)], text=True).splitlines()
            assert reply[0] == offered and int(reply[4]) == expect, (current, offered, reply)
        print('PASS native updater SemVer: alpha23/25 offer stable, stable refuses alpha and same version, higher stable offered')
    else:
        print('SKIP native SemVer: stock fixture not supplied; producer accepted stable manifest')

    mockbin = temp/'mockbin'; mockbin.mkdir()
    sha = 'a'*40
    git = mockbin/'git'; git.write_text('#!/bin/sh\n[ "$*" = "rev-parse HEAD" ] || exit 99\nprintf "%s\\n" "$MOCK_HEAD"\n'); git.chmod(0o700)
    gh = mockbin/'gh'
    gh.write_text('''#!/usr/bin/env python3
import json, os, shutil, sys
from pathlib import Path
args=sys.argv[1:]; log=Path('gh.log')
with log.open('a') as f:f.write(json.dumps(args)+'\\n')
if args[0]=='api':
 if '/git/ref/tags/' in args[1] and os.environ.get('ANNOTATED')=='1':print('tag '+'b'*40)
 elif os.environ.get('MOVED_TAG')=='1':print('commit '+'c'*40)
 elif os.environ.get('LATE_MOVE')=='1' and Path('draft').exists():print('commit '+'d'*40)
 else:print('commit '+os.environ['MOCK_HEAD'])
 sys.exit()
assert args[0]=='release'
if args[1]=='view':sys.exit(0 if os.environ.get('DUPLICATE')=='1' else 1)
if args[1]=='create':
 p=Path('draft');p.mkdir();
 for x in args[3:]:
  if x.startswith('dist/'):shutil.copy2(x,p)
if args[1]=='download':
 dst=Path(args[args.index('--dir')+1]);assert dst.is_dir()
 for f in Path('draft').iterdir():shutil.copy2(f,dst)
 if os.environ.get('CORRUPT')=='1':next(dst.iterdir()).write_bytes(b'wrong bytes')
 if os.environ.get('EXTRA')=='1':(dst/'unexpected').write_text('extra')
if args[1]=='edit':Path('published').write_text('mock only')
''')
    gh.chmod(0o700)

    def scenario(name,v='0.1.3',signed=False):
        d = temp/name; d.mkdir(); (d/'dist').mkdir(); (d/'payload/usr/share/nightfall-relay').mkdir(parents=True)
        (d/'VERSION').write_text(v+'\n'); (d/'payload/usr/share/nightfall-relay/VERSION').write_text(v+'\n')
        (d/'CHANGELOG.md').write_text(f'## {v} (fixture)\n\nSynthetic release notes.\n## prior\n')
        archive = d/'dist'/f'nightfall-relay-{v}.tar.gz'; archive_fixture(archive,v)
        (d/'dist'/(archive.name+'.sha256')).write_text(hashlib.sha256(archive.read_bytes()).hexdigest()+'  '+archive.name+'\n')
        if signed:
            # Sentinels simulate the set already verified by signing step, NOT real signatures.
            (d/'release-key.pub').write_bytes(b'mock public anchor')
            shutil.copy2(d/'release-key.pub',d/'dist/release-key.pub')
            for f in (archive.name+'.sig','latest.json','latest.json.sig'):(d/'dist'/f).write_bytes(b'fixture signed-asset sentinel')
        env = {'PATH':str(mockbin)+':'+os.environ['PATH'],'MOCK_HEAD':sha,'GITHUB_SHA':sha,'GITHUB_REF_NAME':'v'+v,'GITHUB_REPOSITORY':'Nikolai752/nightfall-relay','RUNNER_TEMP':str(d),'RELAY_SIGNING_KEY_B64':''}
        return d, env

    def run(body,d,env,expected=True):
        q = sp.run(['sh','-c',body],cwd=d,env=env,capture_output=True,text=True)
        assert (q.returncode == 0) == expected, (d.name,q.returncode,q.stderr,q.stdout)
        return q.stdout

    d,e=scenario('stable-verify');run(verify,d,e);run(notes,d,e);assert 'Стабильный подписанный' in (d/'release-notes.md').read_text()
    for key,bad in [('GITHUB_REF_NAME','v0.1.0-alpha25'),('GITHUB_SHA','b'*40)]:run(verify,d,{**e,key:bad},False)
    (d/'payload/usr/share/nightfall-relay/VERSION').write_text('0.1.0-alpha25\n');run(verify,d,e,False)
    (d/'payload/usr/share/nightfall-relay/VERSION').write_text('0.1.3\n');(d/'dist/extra').write_text('x');run(verify,d,e,False)
    d,e=scenario('alpha-verify','0.1.0-alpha25');run(verify,d,e);run(notes,d,e);assert 'Тестовый prerelease' in (d/'release-notes.md').read_text()
    for v in ['0.1.0','0.1.0-alpha0','0.1.0-alpha0001','0.1.0-alpha100000','0.1.4','0.2.0']:
        d,e=scenario('invalid-'+v,v);run(verify,d,e,False)
    for version in ('0.1.1','0.1.2','0.1.3','0.1.0-alpha25'):
        d,e=scenario('sign-'+version,version)
        run(sign,d,e,version.endswith('alpha25'))
        (d/'release-key.pub').write_text('fixture public');run(sign,d,e,False)
        (d/'release-key.pub').unlink();run(sign,d,{**e,'RELAY_SIGNING_KEY_B64':'not-a-real-key'},False)
    d,e=scenario('unsigned-stable');run(publish,d,e,False);assert not (d/'gh.log').exists()
    d,e=scenario('partial-stable',signed=True);(d/'dist/latest.json.sig').unlink();run(publish,d,e,False);assert not (d/'gh.log').exists()
    for name,v,signed,annotated in [('stable-prior','0.1.1',True,False),('stable-prior-012','0.1.2',True,False),('stable-lightweight','0.1.3',True,False),('stable-annotated','0.1.3',True,True),('alpha-signed','0.1.0-alpha25',True,False),('alpha-manual','0.1.0-alpha25',False,False)]:
        d,e=scenario(name,v,signed);run(notes,d,e);run(publish,d,{**e,'ANNOTATED':'1' if annotated else '0'})
        calls=[json.loads(line) for line in (d/'gh.log').read_text().splitlines()]
        create=next(x for x in calls if x[:2]==['release','create']);edit=next(x for x in calls if x[:2]==['release','edit'])
        assert '--verify-tag' in create and '--draft' in create and '--latest=false' in create
        pre='false' if v in ('0.1.1','0.1.2','0.1.3') else 'true';assert '--prerelease='+pre in create and '--prerelease='+pre in edit
        assert '--draft=false' in edit and ('--latest=true' if v in ('0.1.1','0.1.2','0.1.3') else '--latest=false') in edit
        assert len([x for x in create if x.startswith('dist/')]) == (6 if signed else 2)
        assert (d/'published').is_file()
    for failure in ('MOVED_TAG','LATE_MOVE','DUPLICATE','CORRUPT','EXTRA'):
        d,e=scenario('fail-'+failure,signed=True);run(notes,d,e);run(publish,d,{**e,failure:'1'},False)
        assert not (d/'published').exists()
        if failure in ('MOVED_TAG','DUPLICATE'):assert not (d/'draft').exists()
    print('PASS offline release workflow: exact version/commit, signed stable only, alpha legacy paths, tags, duplicate refusal, downloaded bytes and extra assets, no OTA activation')
