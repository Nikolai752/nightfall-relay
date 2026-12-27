#!/usr/bin/env python3
"""Actual LED helper against test-only ordinary files. No device or sysfs writes."""
import hashlib,os,pathlib,subprocess as sp,tempfile,time,shutil,json
R=pathlib.Path(__file__).resolve().parents[1]
helper=R/'payload/usr/libexec/nightfall-relay-leds'
with tempfile.TemporaryDirectory() as td:
 t=pathlib.Path(td);sys=t/'leds';sys.mkdir();b=t/'bin';b.mkdir();conf=t/'config';d=t/'runtime'
 lamps=['red:wifi5','white:wifi2','white:wps','white:status','green:lan']
 for l in lamps:
  p=sys/l;p.mkdir()
  for k,v in [('trigger','none [netdev] timer'),('brightness','1'),('max_brightness','1'),('device_name','phy1-sta0'),('link','1'),('tx','0'),('rx','1'),('interval','50')]: (p/k).write_text(v+'\n')
 def write(name,s): (b/name).write_text(s);(b/name).chmod(0o755)
 write('iw',f"""#!/bin/sh
if [ "$#" = 1 ];then printf 'phy#0\\n Interface sta-unused\\n type managed\\n 4addr: off\\nphy#1\\n Interface sta-wds\\n type managed\\n 4addr: on\\n';exit 0;fi
case "$2" in sta-unused) echo 'Not connected.';;sta-wds) if [ -f "{t/'down'}" ];then echo 'Not connected.';else printf 'Connected to 02:00:00:01:01:01 (on sta-wds)\\n signal: -50 dBm\\n freq: 5180\\n';fi;;esac
""")
 write('date',f'#!/bin/sh\ncat "{t/"hour"}"\n')
 # Ordinary files do not emulate the kernel's bracketed active trigger text.
 # Let the fixture read a single-value token after writing it, as sysfs would.
 src=t/'led.sh';code=helper.read_text();line=next(x for x in code.splitlines() if x.startswith('active(){'));code=code.replace(line, "active(){ sed -n 's/.*\\[\\([^]]*\\)\\].*/\\1/p; t; /^[a-z0-9-]*$/p' \"$1/trigger\"; }");src.write_text(code)
 env={**os.environ,'RELAY_LED_PATH':str(b)+':'+os.environ['PATH'],'RELAY_LED_SYS':str(sys),'RELAY_LED_CONF':str(conf),'RELAY_LED_DIR':str(d),'RELAY_LED_INTERVAL':'0.15','RELAY_LED_DEMO':'0.18'}
 def run(*a,expected=0,en=env):
  p=sp.run(['sh',src,*a],env=en,capture_output=True,text=True,timeout=5);assert (p.returncode==0)==(expected==0),(a,p.returncode,p.stdout,p.stderr);return p.stdout.strip()
 def read(l,k='brightness'):return (sys/l/k).read_text().strip()
 def status():return run('status').split('|')
 def expect(st,seconds=4):
  end=time.monotonic()+seconds
  while time.monotonic()<end:
   x=status()
   if x[0]==st:return
   time.sleep(.05)
  raise AssertionError((st,status(),p.poll(),p.stderr.read() if p.poll() is not None else ''))
 (t/'hour').write_text('22\n')
 assert status()==['',''];run('night','23','7');assert conf.read_text()=='23 7\n';assert status()==['','23 7']
 for args in [('night','24','7'),('night','23','23'),('night','off','7')]:run(*args,expected=1)
 en=dict(env,RELAY_LED_CONF=str(t));run('night','off',expected=1,en=en)
 run('night','23','7','1112',expected=1);run('test',expected=1)
 # A pre-existing unsafe directory must not be used, written or removed.
 link=t/'symlink';link.symlink_to(sys);run('demo',expected=1,en=dict(env,RELAY_LED_DIR=str(link)))
 p=sp.Popen(['sh',src],env=env,stdout=sp.PIPE,stderr=sp.PIPE)
 try:
  expect('good');assert read('white:status')=='1';assert read('green:lan','trigger')=='none [netdev] timer'
  run('demo',expected=1)
  for hour in ('23','00','06'):
   (t/'hour').write_text(hour+'\n');expect('night');assert read('white:status')=='0' and read('red:wifi5')=='0'
  (t/'down').touch();expect('none');assert read('red:wifi5','trigger')=='timer' and read('white:status')=='0'
  (t/'down').unlink();expect('night')
  assert run('detail').split('|')[2]=='111000001110'
  run('night','23','7','0001');expect('good')
  assert read('green:lan')=='0' and read('white:status','trigger')=='netdev'
  (t/'down').touch();expect('night');assert read('red:wifi5')=='0'
  (t/'down').unlink();expect('good')
  run('night','23','7','1110');expect('night')
  assert read('green:lan','trigger')=='netdev' and read('green:lan','device_name')=='phy1-sta0'
  run('test');seen=set();until=time.monotonic()+4
  while time.monotonic()<until:
   if (d/'testing').is_dir():
    for lamp in lamps:
     if read(lamp)=='1' and read(lamp,'trigger')=='none':seen.add(lamp)
   elif not (d/'request').exists():break
   time.sleep(.005)
  assert seen==set(lamps),seen
  expect('night');assert read('white:status')=='0' and read('green:lan','trigger')=='netdev'
  (t/'hour').write_text('07\n');expect('good')
  assert read('white:status','trigger')=='netdev';assert read('white:status','device_name')=='phy1-sta0'
 finally:
  p.terminate();p.communicate(timeout=5);assert p.returncode==0
 assert status()==['','23 7'];assert read('red:wifi5','trigger')=='netdev' and read('white:wifi2','device_name')=='phy1-sta0'
 # Restart in the night with persisted config. No change to green:lan.
 (t/'hour').write_text('00\n');p=sp.Popen(['sh',src],env=env,stdout=sp.PIPE,stderr=sp.PIPE)
 try:expect('night');assert read('white:status')=='0'
 finally:p.terminate();p.communicate(timeout=5);assert p.returncode==0
 assert read('white:status','trigger')=='netdev' and read('green:lan','trigger')=='netdev'
 (sys/'green:lan'/'trigger').write_text('none [unsupported] timer\n')
 assert run('detail').split('|')[2][10]=='0'
 run('night','off');assert status()==['','']
 # The actual RE reported PHY trigger names: neither is unsupported. The
 # static power LED's original brightness must restore after a night.
 for lamp,trigger,brightness in [('red:wifi5','phy1tpt','0'),('white:wifi2','phy0tpt','0'),('white:wps','none','0'),('white:status','none','1')]:
  (sys/lamp/'trigger').write_text('none ['+trigger+'] timer\n')
  (sys/lamp/'brightness').write_text(brightness+'\n')
 run('night','23','7');(t/'hour').write_text('00\n')
 p=sp.Popen(['sh',src],env=env,stdout=sp.PIPE,stderr=sp.PIPE)
 try:
  expect('night');assert read('white:status')=='0';(t/'down').touch();expect('none');assert read('white:status')=='0'
 finally:p.terminate();p.communicate(timeout=5);assert p.returncode==0
 assert read('red:wifi5','trigger')=='phy1tpt' and read('white:wifi2','trigger')=='phy0tpt'
 assert read('white:wps','trigger')=='none' and read('white:wps')=='0'
 assert read('white:status','trigger')=='none' and read('white:status')=='1'
 run('night','off')
 print('PASS: primary WDS selection, exclusive demo, midnight/persistence, night red on genuine loss with power off, day restoration, green untouched, unsupported config errors')
