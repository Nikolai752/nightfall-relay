#!/usr/bin/env python3
"""Replay sanitized iw text through the exact OpenWrt awk program. No hardware/network."""
import os, json, subprocess, tempfile, pathlib, shlex
R=pathlib.Path(__file__).resolve().parents[1]
A=R/'payload/usr/share/nightfall-relay/snapshot.awk'
M='02:00:00:00:01:07'; B='02:00:00:00:10:02'; epoch=1800000021
radio=f'''phy#2
 Interface phy2-sta9
  addr 02:00:00:00:00:33
  ssid Lab Backhaul
  type managed
  channel 36 (5180 MHz), width: 80 MHz, center1: 5210 MHz
  4addr: on
 Interface test-ap
  ssid Research <Lab> "B"
  type AP
  channel 1 (2412 MHz), width: 20 MHz
 Interface dormant-ap
  type AP
phy#7
 Interface wds#weird;touch
  type managed
 Interface monitor0
  type monitor
'''
sta=f'''Connected to {B} (on phy2-sta9)
 SSID: Lab Backhaul
 freq: 5180.0
 signal: -67 dBm
 RX: 3257843399 bytes (900 packets)
 TX: 4287925561 bytes (1000 packets)
 rx bitrate: 577.6 MBit/s 80MHz
 tx bitrate: 432.3 MBit/s 80MHz
'''
row=f'''Station {M} (on test-ap)
 signal: -60 [-62, -69] dBm
 rx bitrate: 72.2 MBit/s short GI
 tx bitrate: 65.0 MBit/s
 last ack signal:-42 dBm
 connected time: 732 seconds
 rx bytes: 3907281712
 tx bytes: 6287925561
'''
def fixture():
 t=tempfile.TemporaryDirectory(); p=pathlib.Path(t.name)
 def put(name,data,exe=False):
  f=p/name;f.parent.mkdir(exist_ok=True,parents=True);f.write_text(data)
  if exe:f.chmod(0o755)
 put('proc/uptime','12345.22 23444.2\n');put('proc/stat','cpu 120 2 4 2000 5 1 11 0 42 17\n')
 put('proc/meminfo','MemTotal: 239512 kB\nMemAvailable: 131468 kB\n')
 put('tmp/sysinfo/model','Cudy RE3000 v1 (test)\n')
 put('sys/class/thermal/thermal_zone0/type','cpu-thermal\n');put('sys/class/thermal/thermal_zone0/temp','45123\n')
 put('proc/net/route','Iface Destination Gateway Flags\nbr-lan 00000000 0101A8C0 0003\n')
 put('proc/sys/kernel/hostname','re-lab\n');put('proc/sys/kernel/osrelease','6.12.122\n')
 put('etc/openwrt_release',"DISTRIB_RELEASE='25.12.7'\n");put('tmp/sysinfo/board_name','cudy,re3000-v1\n')
 put('sys/class/net/br-lan/ifindex','7\n');put('sys/class/net/br-lan/address','02:00:00:02:00:01\n')
 put('sys/class/net/br-lan/operstate','up\n');put('sys/class/net/br-lan/bridge/bridge_id','8000.020000020001\n')
 put('bin/uci',"""#!/bin/sh
case "$*" in
 '-q get network.lan.device') echo br-lan;;
 '-q get dhcp.lan.interface') echo lan;;
 '-q get dhcp.lan.ignore') cat "$CASE/ignore";;
 '-q get dhcp.lan.dhcpv6'|'-q get dhcp.lan.ra') echo disabled;;
 *) exit 1;;
esac
""",True)
 put('ignore','0\n')
 put('bin/ip',"""#!/bin/sh
case "$*" in
 '-4 addr show dev br-lan') echo '    inet 192.0.2.2/24 scope global br-lan';;
 '-6 addr show dev br-lan') echo '    inet6 fd00:123::2/64 scope global';echo '    inet6 fe80::1/64 scope link';;
 '-4 route show default') echo 'default via 192.0.2.1 dev br-lan proto static';;
 *) exit 1;;
esac
""",True)
 put('bin/ls',"""#!/bin/sh
case "$*" in
 '-ldn '*'/samples.tsv') sed -n '2p' "$CASE/history-stat";;
 '-ldn '*) sed -n '1p' "$CASE/history-stat";;
 '-1 /sys/class/net/br-lan/brif') printf '%s\n' eth0 phy0-ap0 phy1-sta0;;
 *) exit 1;;
esac
""",True)
 put('history-stat','drwx------ 2 0 0 64 Jan 1 00:00 private\n-rw------- 1 0 0 12345 Jan 1 00:00 samples.tsv\n')
 put('bin/i-dev',radio);put('bin/i-link',sta);put('bin/i-ap',row);put('bin/i-peer',f'Station {B} (on phy2-sta9)\n connected time: 123 seconds\n')
 put('bin/iw','''#!/bin/sh
case "$*" in
 dev) cat "$CASE/bin/i-dev";;
 'dev phy2-sta9 link') cat "$CASE/bin/i-link";;
 'dev phy2-sta9 station get '*) cat "$CASE/bin/i-peer";;
 'dev test-ap station dump') printf '%s\n' "$*" >> "$CASE/iw-calls"; cat "$CASE/bin/i-ap"; [ ! -f "$CASE/fail-ap" ] || exit 1;;
 *) exit 1;;
esac
''',True)
 put('bin/df','#!/bin/sh\nprintf "%s\\n" "Filesystem 1K-blocks Used Available Use% Mounted on" "/dev/mtdblock8 6000 700 5300 12% /overlay"\n',True)
 put('tmp/dhcp.leases',f'{epoch+60} {M} 192.0.2.7 lab-tablet *\n')
 return t,p,put
def run(p,tz='MSK-3',when=epoch):
 env=dict(os.environ,PATH=str(p/'bin')+':'+os.environ['PATH'],CASE=str(p),LC_ALL='C',TZ=tz)
 args=shlex.split(os.environ.get('TEST_AWK','awk'))+['-v','sysroot='+str(p),'-v','epoch='+str(when),'-f',str(A),'/dev/null']
 return json.loads(subprocess.check_output(args,env=env))
if __name__=='__main__':
 t,p,put=fixture()
 with t:
  data=run(p);s=data['system'];link=data['links'][0];ap,absent=data['aps'];c=ap['clients'][0]
  assert data['wirelessOk'] and len(data['links'])==1 and len(data['aps'])==2
  assert link['four'] and link['status']=='up' and link['bssid']==B and link['mhz']==5180 and link['width']==80 and link['seconds']==123
  assert link['rxBytes']==3257843399 and link['txBytes']==4287925561 and link['rxPhy']==577.6
  assert ap['ssid']=='Research <Lab> "B"' and c['name']=='lab-tablet' and c['mac']==M and c['signal']==-60 and c['seconds']==732
  assert c['ip']=='192.0.2.7' and (c['rxBytes'],c['txBytes'])==(3907281712,6287925561)
  assert (p/'iw-calls').read_text().splitlines()==['dev test-ap station dump']
  assert (c['rxPhy'],c['txPhy'])==(72.2,65) and not absent['stationsOk'] and absent['mhz'] is None
  assert s['routerTime']=='11:00' and s['historyBytes']==12345 and s['historyLimitBytes']==786432
  dst='EST5EDT,M3.2.0/2,M11.1.0/2'
  assert run(p,dst,1800000021)['system']['routerTime']=='03:00'
  assert run(p,dst,1815811221)['system']['routerTime']=='04:00'
  assert run(p,when=0)['system']['routerTime'] is None
  for dmode,fmode,uid,size,expect in [('drwx------','-rw-------','0',0,0),('drwx------','-rw-------','0',786432,786432),('drwx------','-rw-------','0',786433,None),('lrwxrwxrwx','-rw-------','0',1,None),('drwx------','lrwxrwxrwx','0',1,None),('drwx------','-rw-r--r--','0',1,None),('drwx------','-rw-------','1000',1,None)]:
   put('history-stat',f'{dmode} 2 0 0 64 Jan 1 00:00 private\n{fmode} 1 {uid} 0 {size} Jan 1 00:00 samples.tsv\n');assert run(p)['system']['historyBytes']==expect
  assert s['tempC']==45.123 and s['availableKiB']==131468 and s['cpuTotal']==2143 and s['cpuIdle']==2005 and s['overlayAvailableKiB']==5300 and s['ipv4Default']
  assert s['firmware']=='25.12.7' and s['kernel']=='6.12.122' and s['hostname']=='re-lab'
  n=data['network'];assert n['device']=='br-lan' and n['bridge'] and n['ports']==3 and n['ipv4']==['192.0.2.2/24'] and n['ipv6']==['fd00:123::2/64','fe80::1/64'] and n['gateway4']=='192.0.2.1' and n['dhcp']=='configured' and n['leases4']==1
  put('ignore','1\n');d=run(p);assert d['network']['dhcp']=='disabled' and d['network']['leases4'] is None and d['aps'][0]['clients'][0]['name'] is None and d['aps'][0]['clients'][0]['ip'] is None
  put('ignore','0\n');assert run(p)['network']['leases4']==1
  put('tmp/dhcp.leases','');assert run(p)['network']['leases4']==0
  (p/'tmp/dhcp.leases').unlink();assert run(p)['network']['leases4'] is None
  put('tmp/dhcp.leases',f'{epoch-1} {M} 192.0.2.7 old-name *\n')
  assert run(p)['aps'][0]['clients'][0]['name'] is None
  put('tmp/dhcp.leases',f'0 {M} 192.0.2.7 one *\n0 {M} 192.0.2.8 two *\n')
  assert run(p)['aps'][0]['clients'][0]['name'] is None and run(p)['aps'][0]['clients'][0]['ip'] is None
  put('tmp/dhcp.leases',f'0 {M} 192.0.2.7 one *\n0 {B} 192.0.2.7 two *\n');assert run(p)['aps'][0]['clients'][0]['ip'] is None and run(p)['aps'][0]['clients'][0]['name'] is None
  # The same reused IP with a different station MAC must never inherit the old label.
  put('bin/i-ap',row.replace(M,B));put('tmp/dhcp.leases',f'{epoch+60} {M} 192.0.2.7 old-name *\n')
  c=run(p)['aps'][0]['clients'][0];assert c['mac']==B and c['name'] is None and c['ip'] is None
  put('tmp/dhcp.leases',f'{epoch-1} {M} 192.0.2.7 old-name *\n{epoch+60} {B} 192.0.2.7 * *\n')
  c=run(p)['aps'][0]['clients'][0];assert c['mac']==B and c['name'] is None and c['ip']=='192.0.2.7'
  put('tmp/dhcp.leases',f'0 {B} 192.0.2.7 one *\n0 {B} 192.0.2.7 * *\n');assert run(p)['aps'][0]['clients'][0]['name'] is None
  put('tmp/dhcp.leases',f'0 {B} bad-ip invalid-name *\n');assert run(p)['aps'][0]['clients'][0]['name'] is None
  put('tmp/dhcp.leases',f'0 {B} 192.0.2.7 one *\n'*4097);assert run(p)['aps'][0]['clients'][0]['name'] is None
  put('bin/i-ap',row)
  put('bin/i-link',sta.replace('3257843399','9007199254740993').replace('4287925561','9007199254740991'))
  l=run(p)['links'][0];assert l['rxBytes'] is None and l['txBytes']==9007199254740991
  put('bin/i-link','')
  assert run(p)['links'][0]['status']=='unknown'
  put('bin/i-link','Not connected.\n')
  l=run(p)['links'][0]; assert l['status']=='down' and l['signal'] is None and l['seconds'] is None
  put('bin/i-dev',radio.replace('4addr: on','4addr: off'));assert run(p)['links'][0]['four']==False
  put('bin/i-dev',radio.replace('4addr: on',''));assert run(p)['links'][0]['four'] is None
  # Exact direction, the JS safe-integer boundary, duplicate fields and resets
  # across adjacent stations (including a malformed station header).
  def block(i,octets):return f'Station 02:00:00:00:02:{i:02x} (on test-ap)\n'+octets
  cases=[
   (' rx bytes: 0\n tx bytes: 9007199254740991\n',(0,9007199254740991)),
   (' tx bytes: 42\n',(None,42)),
   (' rx bytes: 9007199254740992\n tx bytes: 01\n',(None,1)),
   (' rx bytes: 9007199254740990\n tx bytes: 18446744073709551615\n',(9007199254740990,None)),
   (' rx bytes: -1\n tx bytes: 0\n',(None,0)),
   (' rx bytes: 1.5\n tx bytes: 1e4\n',(None,None)),
   (' rx bytes: 4\n rx bytes: 8\n tx bytes: 15\n',(None,15)),
   (' rx bytes: 13\n tx bytes: 2\n tx bytes: 2\n',(13,None)),
   (' rx bytes: 99 packets\n tx bytes:\n',(None,None)),
   (' rx bytes: invalid\n rx bytes: 2\n tx bytes: 9\n',(None,9)),
   (' tx bytes: 3\n tx bytes: invalid\n rx bytes: 8\n',(8,None)),
   (' rx duration: 40\n tx packets: 15\n rx bitrate: 72.2 MBit/s\n',(None,None)),
   (' rx bytes: +1\n tx bytes: 000000000000000000000001\n',(None,1)),
   (' rx bytes: 0000009007199254740991\n',(9007199254740991,None)),
   ('',(None,None)),
  ]
  fixture_text=''.join(block(i,v) for i,(v,_) in enumerate(cases))+'Station invalid\n rx bytes: 111\n tx bytes: 222\n'+block(len(cases),'')
  put('bin/i-ap',fixture_text);put('iw-calls','')
  ap=run(p)['aps'][0];assert ap['stationsOk']
  actual=[(c['rxBytes'],c['txBytes']) for c in ap['clients']];assert actual==[v for _,v in cases]+[(None,None)],actual
  assert (p/'iw-calls').read_text().splitlines()==['dev test-ap station dump']
  put('fail-ap','1');ap=run(p)['aps'][0];assert not ap['stationsOk'] and ap['clients']==[]
  (p/'fail-ap').unlink()
  put('bin/i-ap','');assert run(p)['aps'][0]['stationsOk'] and run(p)['aps'][0]['clients']==[]
  put('bin/i-ap',row*135);ap=run(p)['aps'][0];assert ap['limited'] and len(ap['clients'])==128
  put('bin/i-dev','');assert run(p)['links']==[] and run(p)['wirelessOk']
  put('bin/iw','#!/bin/sh\nexit 127\n',True);assert run(p)['wirelessOk']==False and run(p)['system']['uptime']>0
  print('PASS: local AP vs WDS, PHY directions, signed signal, link counters >2^31, exact AP octets incl 2^53 boundary/zero/invalid/duplicates/reset/failure, one dump, named and conflicting/expired leases, partial/offline/missing iw, bounds and system metrics')
