# SPDX-License-Identifier: Apache-2.0
# POSIX awk (including BusyBox); one process per foreground RPC call.
# Only interface names validated below can be appended to fixed iw commands.
# No flags/paths/hostnames/addresses are read from the RPC request.
function q(v,    i,c,k,r) {
  r="\""; for(i=1;i<=length(v);i++){c=substr(v,i,1)
    if(c=="\\")r=r "\\\\";else if(c=="\"")r=r "\\\""
    else if(c in ctl)r=r ctl[c];else r=r c
  }return r "\""
}
function str(v){return v==""?"null":q(v)}
function num(v){return (v!="" && v ~ /^-?[0-9]+([.][0-9]+)?$/)?sprintf("%.9g",v+0):"null"}
function countnum(v){return v ~ /^[0-9]+$/ ? sprintf("%.0f",v+0) : "null"}
# AP station octets must be exact JSON integers representable by JavaScript.
# Canonicalize decimal text without rounding a 64-bit driver counter to a double.
function safeoctets(v){
  if(v!~/^[0-9]+$/)return "null"
  sub(/^0+/,"",v);if(v=="")return "0"
  if(length(v)>16 || (length(v)==16 && ("x" v)>("x9007199254740991")))return "null"
  return v
}
function mac(v,    a,i){if(split(v,a,":")!=6)return "";for(i=1;i<=6;i++)if(a[i]!~/^[[:xdigit:]][[:xdigit:]]$/)return "";return tolower(v)}
function fields(v,a,    k0){for(k0 in a)delete a[k0];gsub(/^[[:space:]]+|[[:space:]]+$/,"",v);return split(v,a,/[[:space:]]+/)}
function one(p,    s,n){n=(getline s < p); close(p);return n>0?s:""}
function ifok(s){return length(s)>0 && length(s)<=15 && s~/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/}
function indexed(c,x){return c==0?x:"," x}
function parse_dev(    cmd,l,a,d,n,p,ssid,parts){
  cmd="iw dev 2>/dev/null"
  while((cmd|getline l)>0){fields(l,a)
    if(a[1] ~ /^phy#[0-9]+$/){p=substr(a[1],5);d="";continue}
    if(a[1]=="Interface"){d="";if(ifok(a[2]) && !(a[2] in seen) && devs<24){d=a[2]; seen[d]=1; dev[++devs]=d; phy[d]=p}continue}
    if(!d)continue
    if(a[1]=="type")role[d]=a[2]
    else if(a[1]=="ssid"){sub(/^[[:space:]]*ssid[[:space:]]/,"",l);ssid0[d]=substr(l,1,160)}
    else if(a[1]=="channel"){chan[d]=a[2]; gsub(/[^0-9.]/,"",a[3]);freq[d]=a[3]; if(match(l,/width: [0-9]+ MHz/)){split(substr(l,RSTART,RLENGTH),parts," ");wid[d]=parts[2]}}
    else if(a[1]=="4addr:")four[d]=a[2]
    else if(a[1]=="addr")own[d]=mac(a[2])
  } iwok=(close(cmd)==0)
}
function ipv4(v,    a,i){if(split(v,a,".")!=4)return "";for(i=1;i<=4;i++)if(a[i]!~/^[0-9]+$/||length(a[i])>3||a[i]+0>255)return "";if(a[1]+0==0||a[1]+0==127||a[1]+0>=224)return "";return sprintf("%d.%d.%d.%d",a[1]+0,a[2]+0,a[3]+0,a[4]+0)}
function leases_read(    f,s,a,m,lines,r,key,ip,name,n){
  f=sysroot "/tmp/dhcp.leases"
  while((r=getline s < f)>0 && ++lines<=4096){n=fields(s,a);m=mac(a[2]);
    # Accept only complete current DHCP records, with canonical unicast MAC and IPv4.
    if(!m || substr(m,2,1)!~/^[02468ace]$/ || m=="00:00:00:00:00:00" || n<3 || a[1]!~/^[0-9]+$/ || length(a[1])>12 || (a[1]+0!=0 && a[1]+0<=epoch))continue
    ip=ipv4(a[3]);if(!ip)continue
    key=m "|" ip;if(!(key in leaseSeen)){leaseSeen[key]=1;leaseCount++}
    if(m in leaseIP && leaseIP[m]!=ip)ipAmb[m]=1;else leaseIP[m]=ip
    if(ip in ipOwner && ipOwner[ip]!=m)ownerAmb[ip]=1;else ipOwner[ip]=m
    name=(a[4]==""||a[4]=="*"?"":a[4]);if(length(name)>160 || name~/[[:cntrl:]]/)name=""
    # A missing hostname in one live record and a name in another is also ambiguous.
    if(m in known && known[m]!=name)amb[m]=1;else known[m]=name
  };leasesAvailable=(r==0);close(f)
}
function link(d,    cmd,s,a,b,sg,rx,tx,rb,tb,secs,lssid,hz,ok,down){
  cmd="iw dev "d" link 2>/dev/null"
  while((cmd|getline s)>0){fields(s,a)
    if(a[1]=="Connected" && a[2]=="to")b=mac(a[3])
    else if(a[1]=="Not" && a[2]=="connected.")down=1
    else if(a[1]=="SSID:"){sub(/^[[:space:]]*SSID:[[:space:]]?/,"",s);lssid=substr(s,1,160)}
    else if(a[1]=="freq:")hz=a[2]
    else if(a[1]=="signal:")sg=a[2]
    else if(a[1]=="rx"&&a[2]=="bitrate:"&&a[4]=="MBit/s")rx=a[3]
    else if(a[1]=="tx"&&a[2]=="bitrate:"&&a[4]=="MBit/s")tx=a[3]
    else if(a[1]=="RX:"&&a[3]=="bytes")rb=a[2]
    else if(a[1]=="TX:"&&a[3]=="bytes")tb=a[2]
    else if(a[1]=="connected"&&a[2]=="time:")secs=a[3]
  }ok=(close(cmd)==0)
  if(b && secs==""){
    cmd="iw dev "d" station get "b" 2>/dev/null";while((cmd|getline s)>0){fields(s,a);if(a[1]=="connected"&&a[2]=="time:")secs=a[3]}close(cmd)
  }
  return "{\"ifname\":"q(d)",\"four\":"(four[d]=="on"?"true":four[d]=="off"?"false":"null")",\"status\":"q(!ok||(!b&&!down)?"unknown":b?"up":"down")",\"bssid\":"str(b)",\"ssid\":"str(lssid)",\"channel\":"num(chan[d])",\"mhz\":"num(hz)",\"width\":"num(wid[d])",\"signal\":"num(sg)",\"rxPhy\":"num(rx)",\"txPhy\":"num(tx)",\"rxBytes\":"safeoctets(rb)",\"txBytes\":"safeoctets(tb)",\"seconds\":"num(secs)"}"
}
function client(m,sg,rx,tx,secs,rb,tb,    ip,name){
 ip=(leaseAuthority && leasesAvailable && !(m in ipAmb) && !(leaseIP[m] in ownerAmb)?leaseIP[m]:"")
 name=(ip && !(m in amb)?known[m]:"")
 return "{\"mac\":"q(m)",\"name\":"str(name)",\"ip\":"str(ip)",\"signal\":"num(sg)",\"rxPhy\":"num(rx)",\"txPhy\":"num(tx)",\"rxBytes\":"safeoctets(rb)",\"txBytes\":"safeoctets(tb)",\"seconds\":"num(secs)"}"}
function access(d,    cmd,s,a,grp,rows,m,sg,rx,tx,secs,rb,tb,rs,ts,nf,n,ok,capped){
  cmd="iw dev "d" station dump 2>/dev/null";while((cmd|getline s)>0){nf=fields(s,a)
    if(a[1]=="Station"){if(m){if(n<128)rows=rows indexed(n++,client(m,sg,rx,tx,secs,rb,tb));else capped=1}
      m=mac(a[2]);sg=rx=tx=secs=rb=tb="";rs=ts=0;continue}
    if(!m)continue
    if(a[1]=="signal:")sg=a[2]
    else if(a[1]=="rx"&&a[2]=="bitrate:"&&a[4]=="MBit/s")rx=a[3]
    else if(a[1]=="tx"&&a[2]=="bitrate:"&&a[4]=="MBit/s")tx=a[3]
    # Direction relative to this local AP: RX client -> RE, TX RE -> client.
    # Any repeated field is ambiguous even if one occurrence is malformed.
    else if(a[1]=="rx"&&a[2]=="bytes:"){rs++;rb=(rs==1 && nf==3)?a[3]:""}
    else if(a[1]=="tx"&&a[2]=="bytes:"){ts++;tb=(ts==1 && nf==3)?a[3]:""}
    else if(a[1]=="connected"&&a[2]=="time:")secs=a[3]
  }if(m){if(n<128)rows=rows indexed(n++,client(m,sg,rx,tx,secs,rb,tb));else capped=1};ok=(close(cmd)==0)
  return "{\"ifname\":"q(d)",\"phy\":"num(phy[d])",\"ssid\":"str(ssid0[d])",\"channel\":"num(chan[d])",\"mhz\":"num(freq[d])",\"width\":"num(wid[d])",\"bssid\":"str(own[d])",\"stationsOk\":"(ok?"true":"false")",\"limited\":"(capped?"true":"false")",\"clients\":["(ok?rows:"")"]}"
}
# Fixed, local read-only commands; UCI values are never used as shell fragments without validation.
function firstcmd(c,    l,r){r=(c|getline l);if(close(c)!=0 || r!=1)return "";return l}
function osrelease(    f,l,t){
 f=sysroot "/etc/openwrt_release";while((getline l<f)>0)if(l~/^DISTRIB_RELEASE=/){sub(/^DISTRIB_RELEASE=/,"",l);gsub(/['"]/, "", l);t=substr(l,1,80);break}close(f);return t
}
function network(    d,s,c,a,hw,state,nv4,nv6,v4,v6,port,ports,po,gw,dhcp,v6mode,ramode,section,ignore,leaseSummary,br){
 d=firstcmd("uci -q get network.lan.device 2>/dev/null")
 if(!ifok(d))d=firstcmd("uci -q get network.lan.ifname 2>/dev/null")
 if(!ifok(d))d="br-lan"
 if(!one(sysroot "/sys/class/net/" d "/ifindex"))return "null"
 hw=mac(one(sysroot "/sys/class/net/" d "/address"));state=one(sysroot "/sys/class/net/" d "/operstate")
 br=one(sysroot "/sys/class/net/" d "/bridge/bridge_id")
 c="ip -4 addr show dev "d" 2>/dev/null";while((c|getline s)>0){fields(s,a);if(a[1]=="inet"&&a[2]~/^[0-9.]+\/[0-9]+$/&&nv4<8)v4=v4 indexed(nv4++,q(a[2]))}if(close(c)!=0)v4=""
 c="ip -6 addr show dev "d" 2>/dev/null";while((c|getline s)>0){fields(s,a);if(a[1]=="inet6"&&a[2]~/^[[:xdigit:]:.]+\/[0-9]+$/&&nv6<12)v6=v6 indexed(nv6++,q(a[2]))}if(close(c)!=0)v6=""
 c="ip -4 route show default 2>/dev/null";while((c|getline s)>0){fields(s,a);if(a[1]=="default"&&a[2]=="via"&&a[3]~/^[0-9.]+$/){for(po=4;(po+1) in a;po++)if(a[po]=="dev"&&a[po+1]==d&&gw=="")gw=a[3]}}if(close(c)!=0)gw=""
 if(br!=""){ports=0;c="ls -1 /sys/class/net/"d"/brif 2>/dev/null";while((c|getline s)>0)if(ifok(s)&&ports<24)ports++;if(close(c)!=0)ports=""}else ports=""
 section=firstcmd("uci -q get dhcp.lan.interface 2>/dev/null")
 if(section=="lan"){
  ignore=firstcmd("uci -q get dhcp.lan.ignore 2>/dev/null")
  dhcp=ignore=="1"?"disabled":ignore=="0"||ignore==""?"configured":"unknown"
  v6mode=firstcmd("uci -q get dhcp.lan.dhcpv6 2>/dev/null")
  ramode=firstcmd("uci -q get dhcp.lan.ra 2>/dev/null")
 }else dhcp="unknown"
 leaseAuthority=(dhcp=="configured")
 return "{\"device\":"q(d)",\"mac\":"str(hw)",\"state\":"str(state)",\"bridge\":"(br!=""?"true":"false")",\"ports\":"num(ports)",\"ipv4\":["v4"],\"ipv6\":["v6"],\"gateway4\":"str(gw)",\"dhcp\":"q(dhcp)",\"dhcp6\":"str(v6mode)",\"ra\":"str(ramode)",\"leases4\":"(dhcp=="configured"&&leasesAvailable?num(leaseCount+0):"null")"}"
}
# BusyBox stock OpenWrt does not provide stat. Metadata-only ls, no
# symlink following or read of the history contents. Keep cap equal to sampler.
function history_usage(    d,l,a){
 if(sysroot!=""&&sysroot!~/^\/[a-zA-Z0-9_\/.-]+$/)return "null"
 d=sysroot "/tmp/nightfall-relay-history"
 l=firstcmd("ls -ldn " d " 2>/dev/null");fields(l,a)
 if(a[1]!="drwx------" || a[3]!="0")return "null"
 l=firstcmd("ls -ldn " d "/samples.tsv 2>/dev/null");fields(l,a)
 if(a[1]!="-rw-------" || a[3]!="0" || a[5]!~/^[0-9]+$/ || a[5]+0>786432)return "null"
 return countnum(a[5])
}
function router_time(    t){
 if(epoch!~/^[0-9]+$/ || epoch+0<1577836800 || epoch+0>2147483647)return "null"
 t=strftime("%H:%M",epoch+0);return t~/^[0-2][0-9]:[0-5][0-9]$/?q(t):"null"
}
function sys(    up,f,l,a,k,total,idle,mem,avail,model,df,z,t,typ,temp,tempname,thermal,path,r4,i,n,cpuok){
  up=one(sysroot "/proc/uptime");fields(up,a);up=a[1]
  f=sysroot "/proc/stat";if((getline l <f)>0){n=fields(l,a);if(a[1]=="cpu" && n>=5){total=0;for(k=2;k<=n && k<=9;k++) total+=a[k];idle=a[5]+a[6];cpuok=(total>0)}} close(f)
  f=sysroot "/proc/meminfo";while((getline l<f)>0){fields(l,a);if(a[1]=="MemTotal:")mem=a[2]; if(a[1]=="MemAvailable:")avail=a[2]}close(f)
  model=one(sysroot "/tmp/sysinfo/model")
  df="df -k /overlay 2>/dev/null";while((df|getline l)>0){fields(l,a);if(a[6]=="/overlay"){disk=a[2];freeDisk=a[4]}}close(df)
  for(z=0;z<12;z++){path=sysroot "/sys/class/thermal/thermal_zone"z;typ=one(path "/type");if(!typ)continue;t=one(path "/temp")
    if(t!~/^-?[0-9]+$/ || t+0< -40000 || t+0>200000)continue
    # Prefer the SoC/CPU. If it is a different sensor, retain its actual name.
    if(tempname=="" || typ~/^[cC][pP][uU]|^[sS][oO][cC]/){temp=t/1000;tempname=typ;if(typ~/^[cC][pP][uU]|^[sS][oO][cC]/)break}
  }
  f=sysroot "/proc/net/route";while((getline l<f)>0){fields(l,a);if(a[1]=="Iface")routeok=1; if(a[2]=="00000000"&&a[4]~/[13579bdfBDF]$/)r4=1}close(f)
  return "{\"routerTime\":"router_time()",\"historyBytes\":"history_usage()",\"historyLimitBytes\":786432,\"model\":"str(model)",\"hostname\":"str(one(sysroot "/proc/sys/kernel/hostname"))",\"kernel\":"str(one(sysroot "/proc/sys/kernel/osrelease"))",\"firmware\":"str(osrelease())",\"board\":"str(one(sysroot "/tmp/sysinfo/board_name"))",\"uptime\":"num(up)",\"cpuTotal\":"(cpuok?sprintf("%.0f",total):"null")",\"cpuIdle\":"(cpuok?sprintf("%.0f",idle):"null")",\"memKiB\":"num(mem)",\"availableKiB\":"num(avail)",\"overlayKiB\":"num(disk)",\"overlayAvailableKiB\":"num(freeDisk)",\"tempC\":"num(temp)",\"sensor\":"str(tempname)",\"ipv4Default\":"(r4?"true":routeok?"false":"null")"}"
}
BEGIN{
 for(i=0;i<32;i++)ctl[sprintf("%c",i)]=sprintf("\\u%04x",i)
 parse_dev();leases_read();s=sys();net=network()
 for(i=1;i<=devs;i++){d=dev[i];if(role[d]=="managed")ln=ln indexed(nl++,link(d));else if(role[d]=="AP")ap=ap indexed(na++,access(d))}
 printf "{\"version\":2,\"stamp\":%s,\"wirelessOk\":%s,\"system\":%s,\"network\":%s,\"links\":[%s],\"aps\":[%s],\"leds\":%s,\"ledNight\":%s,\"ledDetail\":%s}\n",countnum(epoch),(iwok?"true":"false"),s,net,ln,ap,str(leds),str(ledNight),str(ledDetail)
 exit
}
