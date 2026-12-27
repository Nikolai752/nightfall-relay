#!/usr/bin/env python3
"""Exercise the actual bounded AWK sampler/reader with sanitized command fixtures (no network)."""
from pathlib import Path
import tempfile,subprocess,shlex,json,os,time,resource
R=Path(__file__).resolve().parents[1]
A=R/'payload/usr/share/nightfall-relay/history.awk'
M='02:00:00:00:01:07'; N='02:00:00:00:01:08'; PEER='02:00:00:00:10:02'; E=1800000000
AWK=shlex.split(os.environ.get('TEST_AWK','awk'))
with tempfile.TemporaryDirectory() as td:
 d=Path(td);(d/'bin').mkdir();log=d/'calls';old=d/'old';raw=d/'raw'
 def put(name,data,exe=False):
  p=d/name;p.write_text(data)
  if exe:p.chmod(0o755)
 env={**os.environ,'PATH':str(d/'bin')+':'+os.environ['PATH'],'CASE':str(d),'LC_ALL':'C'}
 def call(mode,**kwargs):
  args=AWK+['-v','mode='+mode]
  for k,v in kwargs.items():args+=['-v',k+'='+str(v)]
  args+=['-f',str(A),'/dev/null']
  return subprocess.run(args,env=env,capture_output=True,text=True)
 def sample(t=100):
  r=call('sample',epoch=E+t,mono=t,resource=0);assert r.returncode==0,r.stderr
  a=r.stdout.strip().split('|');assert len(a)==19,a;return a
 def merge(a,first=0,rc=0):
  raw.write_text('|'.join(a)+'\n');r=call('merge',old=old if old.exists() else '',raw=raw,first=first)
  assert r.returncode==rc,(r.stderr,r.stdout,r.returncode)
  if rc==0:old.write_text(r.stdout)
  return r
 def read(t=100,mode='read',**kw):
  r=call(mode,epoch=E+t,mono=t,old=old if old.exists() else '',**kw);assert r.returncode==0,r.stderr
  return json.loads(r.stdout)
 put('dev',f"""phy#0
 Interface ap0
  type AP
  channel 1 (2412 MHz), width: 20 MHz
phy#1
 Interface sta1
  type managed
  channel 36 (5180 MHz), width: 80 MHz
  4addr: on
 Interface ap1
  type AP
  channel 36 (5180 MHz), width: 80 MHz
""")
 put('link',f"""Connected to {PEER} (on sta1)
 freq: 5180.0
 signal: -67 dBm
 rx bitrate: 577.6 MBit/s 80MHz
 tx bitrate: 432.3 MBit/s 80MHz
""")
 def station(m,s=-60,seconds=700):
  return f"Station {m}\n signal: {s} [-62, -69] dBm\n rx bitrate: 72.2 MBit/s short GI\n tx bitrate: 65.0 MBit/s\n connected time: {seconds} seconds\n"
 def survey(freq,noise,active,busy):
  return f"Survey data\n frequency: {freq} MHz [in use]\n noise: {noise} dBm\n channel active time: {active} ms\n channel busy time: {busy} ms\n"
 put('sta0',station(M));put('sta1','')
 put('survey0',survey(2412,-94,100000,10000));put('survey1',survey(5180,-95,100000,10000))
 put('gateway','192.168.1.1');put('route','LAN');put('ping','ok');put('apfail','no')
 put('bin/iw','''#!/bin/sh
echo "iw $*" >>"$CASE/calls"
case "$*" in
 'dev') cat "$CASE/dev";;
 'dev sta1 link') cat "$CASE/link";;
 'dev ap0 station dump') cat "$CASE/sta0";;
 'dev ap1 station dump') [ "$(cat "$CASE/apfail")" = no ] || exit 1; cat "$CASE/sta1";;
 'dev ap0 survey dump') cat "$CASE/survey0";;
 'dev ap1 survey dump'|'dev sta1 survey dump') cat "$CASE/survey1";;
 *) exit 1;;
esac
''',True)
 put('bin/uci','''#!/bin/sh
case "$*" in '-q get network.lan.device') echo br-lan;; *) exit 1;; esac
''',True)
 put('bin/ip','''#!/bin/sh
g=$(cat "$CASE/gateway")
case "$*" in
 '-4 route show default') echo "default via $g dev br-lan";;
 "-4 route get $g") case "$(cat "$CASE/route")" in LAN) echo "$g dev br-lan src 192.168.1.2";; WAN) echo "$g dev wan";; VIA) echo "$g via 192.168.1.254 dev br-lan";; esac;;
 *) exit 1;;
esac
''',True)
 put('bin/ping','''#!/bin/sh
echo "ping $*" >>"$CASE/calls"
[ "$*" = '-4 -I br-lan -c 1 -W 1 -w 2 192.168.1.1' ] || exit 42
case "$(cat "$CASE/ping")" in
 ok) echo '64 bytes from 192.168.1.1: seq=0 ttl=64 time=1.23 ms';echo '1 packets transmitted, 1 packets received';exit 0;;
 loss) echo '1 packets transmitted, 0 packets received, 100% packet loss';exit 1;;
 *) exit 2;;
esac
''',True)
 # Exercise the production sampler with both old and new RAM rows.
 original=(d/'link').read_text()
 def traffic(t,rx,tx):
  put('link',original+f' RX: {rx} bytes (3 packets)\n TX: {tx} bytes (4 packets)\n')
  r=call('sample',epoch=E+t,mono=t,resource=1,sysroot=d)
  row=r.stdout.strip().split('|');assert len(row)==25,row
  merge(row);return read(t)['samples'][-1]
 merge(sample(70))
 assert traffic(100,100,200)['rx'] is None
 x=traffic(130,3000100,1500200);assert x['rx']==.8 and x['tx']==.4,x
 x=traffic(160,0,1500200);assert x['rx'] is None and x['tx']==0,x
 x=traffic(260,3000000,1500200);assert x['rx'] is None,x
 old.unlink();put('link',original);log.write_text('')
 a=sample();print('first fixture bucket',a)
 assert a[4:16]==['up','sta1',PEER,'1','5180','-67','577.6','432.3','192.168.1.1','ok','1.23','1'],a
 calls=log.read_text().splitlines();assert calls.count('iw dev ap0 station dump')==1 and calls.count('iw dev ap1 station dump')==1
 assert calls.count('iw dev ap1 survey dump')==1 and not any('station get' in x for x in calls)
 assert sum(x.startswith('ping ') for x in calls)==1
 merge(a,first=1)
 s=read();assert s['samples'][-1]['snr']==28 and s['samples'][-1]['latency']==1.23 and s['radios'][0]['busy'] is None
 c=read(mode='client',clientIf='ap0',clientMac=M);assert c['samples'][-1]['snr']==34 and c['samples'][-1]['rxPhy']==72.2
 # Actual 30s delta counters, partial radio support, missing ping response.
 put('survey0',survey(2412,-94,130000,16000));put('survey1',survey(5180,-95,130000,25000));put('ping','loss')
 put('sta0','');put('sta1',station(M,seconds=5)+station(N,seconds=11))
 b=sample(130);merge(b)
 s=read(130);assert s['samples'][-1]['ping']=='loss' and s['samples'][-1]['state']=='up'
 assert s['radios'][0]['busy']==20 and s['radios'][1]['busy']==50
 assert {x['type'] for x in s['events']}=={'band','join'},s['events']
 assert read(130,'client',clientIf='ap0',clientMac=M)['samples'][-1]['id'] is None
 assert read(130,'client',clientIf='ap1',clientMac=M)['samples'][-1]['gap']
 both=read(130,'client',clientIf='*',clientMac=M);assert both['samples'][-1]['freq']==5180 and both['samples'][-1]['ifname']=='ap1' and both['samples'][-1]['gap'];assert both['samples'][0]['freq']==2412
 # A failed AP dump cannot produce leave; failed survey or counter reset => undefined utilization.
 put('apfail','yes');put('survey0',survey(2412,-94,100,10));put('survey1','unsupported')
 put('link','Not connected.\n');b=sample(160);merge(b)
 s=read(160);assert not s['complete'] and s['samples'][-1]['state']=='down' and s['samples'][-1]['ping']=='unknown'
 assert s['radios'][0]['busy'] is None and not any(x['type']=='leave' for x in s['events'])
 # Recovery from partial: no invented join/leave; actual WDS reconnection event.
 put('apfail','no');put('link',f'Connected to {PEER}\n freq: 5180\n signal: -68 dBm\n')
 put('sta1',station(M,seconds=10));b=sample(190);merge(b)
 s=read(190);assert s['samples'][-1]['gap'] and any(x['type']=='wds-up' for x in s['events']) and not any(x['type']=='leave' for x in s['events'])
 # Complete next sample confirms N was already absent at recovery; then M leave is first valid leave.
 put('sta1','');merge(sample(220));s=read(220);assert [x['mac'] for x in s['events'] if x['type']=='leave']==[M]
 # Peer switch and short restart sample handling.
 put('link','Connected to 02:00:00:00:10:03\n freq: 5180\n signal: -60 dBm\n')
 b=sample(250);merge(b);assert any(x['type']=='wds-peer' for x in read(250)['events'])
 merge(sample(255),first=1,rc=3);assert len(old.read_text().splitlines())==6
 b=sample(280);merge(b,first=1);assert read(280)['samples'][-1]['reason']=='restart'
 # No public or off-link ping even if a bad default appears.
 for gateway,route in [('8.8.8.8','LAN'),('192.168.1.1','WAN'),('192.168.1.1','VIA'),('192.168.001.1','LAN')]:
  put('gateway',gateway);put('route',route);before=log.read_text().count('ping ');b=sample(310)
  assert b[12:15]==['-','unknown','-'] and log.read_text().count('ping ')==before,(gateway,route,b)
 put('gateway','192.168.1.1');put('route','LAN')
 # Large clients capped, complete false, no script launch per station.
 put('sta0',''.join(station('02:11:22:33:44:'+format(i,'02x')) for i in range(90)))
 b=sample(310);assert b[15]=='0' and len(b[17].split(';'))==64
 assert len('|'.join(b))<8192
 # Wall clock jumps reset rather than joining unrelated time series.
 b[1]=str(E+10000);merge(b);j=read(310);assert j['state']=='clock'
 j=json.loads(call('read',old=old,epoch=E+10000,mono=310).stdout);assert len(j['samples'])==1 and j['samples'][0]['reason']=='clock'
 # Malformed and oversized history returns empty/invalid, never JSON injection or partial trust.
 old.write_text('broken "|" bucket\n');assert read(310)['state']=='invalid'
 old.write_text('x'*8200+'\n');assert read(310)['state']=='invalid'
 old.unlink()
 # Exactly 121 real timestamps max, prune by actual elapsed time and hard byte cap.
 template=sample(100);t0=time.monotonic();cpu0=resource.getrusage(resource.RUSAGE_CHILDREN)
 for i in range(125):
  a=template.copy();a[1]=str(E+100+i*30);a[2]=str(100+i*30);merge(a)
 cpu1=resource.getrusage(resource.RUSAGE_CHILDREN);dt=time.monotonic()-t0
 last=100+124*30;data=read(last);assert len(data['samples'])==121 and data['samples'][-1]['epoch']-data['samples'][0]['epoch']==3600
 assert old.stat().st_size<=786432
 wall=time.monotonic();read(last);read_ms=(time.monotonic()-wall)*1000
 print(f'fixture 64 stations | retained {old.stat().st_size} B | 125 merges {dt:.2f}s wall, CPU {(cpu1.ru_utime+cpu1.ru_stime-cpu0.ru_utime-cpu0.ru_stime)*1000/125:.2f}ms/merge | read {read_ms:.1f}ms | child peak RSS {cpu1.ru_maxrss} KiB')
 # Held/stopped sampler: history read and individual client history are read-only;
 # repeated rendering must not resample, write new records or launch iw/ping.
 held_bytes=old.read_bytes();held_stat=old.stat();held_calls=log.read_bytes();held_cpu0=resource.getrusage(resource.RUSAGE_CHILDREN);held_t=time.monotonic()
 for _ in range(3):
  assert read(last)==data
  assert len(read(last,'client',clientIf='*',clientMac='02:11:22:33:44:00')['samples'])<=121
 held_cpu1=resource.getrusage(resource.RUSAGE_CHILDREN)
 assert old.read_bytes()==held_bytes and old.stat().st_mtime_ns==held_stat.st_mtime_ns and log.read_bytes()==held_calls
 print(f'held 3 group + 3 client reads: {(time.monotonic()-held_t)*1000:.1f}ms wall, {(held_cpu1.ru_utime+held_cpu1.ru_stime-held_cpu0.ru_utime-held_cpu0.ru_stime)*1000:.1f}ms CPU; no writes or radio commands')
 assert read(last+3601)['state']=='waiting'
 # An explicitly invalid client request never exposes rows.
 assert read(last,'client',clientIf='bad;id',clientMac=M)['state']=='invalid'
 print('PASS: grouped samples, passive survey, safe gateway, journal completeness, clock/restart/peer gaps, client cap, hour/bytes, malformed data')
