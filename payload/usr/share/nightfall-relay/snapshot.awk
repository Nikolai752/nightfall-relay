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
function mac(v,    a,i){if(split(v,a,":")!=6)return "";for(i=1;i<=6;i++)if(a[i]!~/^[[:xdigit:]][[:xdigit:]]$/)return "";return tolower(v)}
function fields(v,a){gsub(/^[[:space:]]+|[[:space:]]+$/,"",v);return split(v,a,/[[:space:]]+/)}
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
function leases_read(    f,s,a,m,lines){
  f=sysroot "/tmp/dhcp.leases"
  while((getline s < f)>0 && ++lines<=4096){fields(s,a);m=mac(a[2]);
    if(m && a[1]~/^[0-9]+$/ && (a[1]==0 || a[1]+0>epoch) && a[4]!="" && a[4]!="*"){
      if(m in known && known[m]!=a[4])amb[m]=1; else known[m]=substr(a[4],1,100)
    }
  };close(f)
}
function link(d,    cmd,s,a,b,sg,rx,tx,rb,tb,secs,lssid,hz,ok){
  cmd="iw dev "d" link 2>/dev/null"
  while((cmd|getline s)>0){fields(s,a)
    if(a[1]=="Connected" && a[2]=="to")b=mac(a[3])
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
  return "{\"ifname\":"q(d)",\"four\":"(four[d]=="on"?"true":four[d]=="off"?"false":"null")",\"status\":"q(!ok?"unknown":b?"up":"down")",\"bssid\":"str(b)",\"ssid\":"str(lssid)",\"channel\":"num(chan[d])",\"mhz\":"num(hz)",\"width\":"num(wid[d])",\"signal\":"num(sg)",\"rxPhy\":"num(rx)",\"txPhy\":"num(tx)",\"rxBytes\":"countnum(rb)",\"txBytes\":"countnum(tb)",\"seconds\":"num(secs)"}"
}
function client(m,sg,rx,tx,secs){return "{\"mac\":"q(m)",\"name\":"str(m in amb?"":known[m])",\"signal\":"num(sg)",\"rxPhy\":"num(rx)",\"txPhy\":"num(tx)",\"seconds\":"num(secs)"}"}
function access(d,    cmd,s,a,grp,rows,m,sg,rx,tx,secs,n,ok,capped){
  cmd="iw dev "d" station dump 2>/dev/null";while((cmd|getline s)>0){fields(s,a)
    if(a[1]=="Station"){if(m){if(n<128)rows=rows indexed(n++,client(m,sg,rx,tx,secs));else capped=1}
      m=mac(a[2]);sg=rx=tx=secs="";continue}
    if(!m)continue
    if(a[1]=="signal:")sg=a[2]
    else if(a[1]=="rx"&&a[2]=="bitrate:"&&a[4]=="MBit/s")rx=a[3]
    else if(a[1]=="tx"&&a[2]=="bitrate:"&&a[4]=="MBit/s")tx=a[3]
    else if(a[1]=="connected"&&a[2]=="time:")secs=a[3]
  }if(m){if(n<128)rows=rows indexed(n++,client(m,sg,rx,tx,secs));else capped=1};ok=(close(cmd)==0)
  return "{\"ifname\":"q(d)",\"phy\":"num(phy[d])",\"ssid\":"str(ssid0[d])",\"channel\":"num(chan[d])",\"mhz\":"num(freq[d])",\"width\":"num(wid[d])",\"bssid\":"str(own[d])",\"stationsOk\":"(ok?"true":"false")",\"limited\":"(capped?"true":"false")",\"clients\":["(ok?rows:"")"]}"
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
  return "{\"model\":"str(model)",\"uptime\":"num(up)",\"cpuTotal\":"(cpuok?sprintf("%.0f",total):"null")",\"cpuIdle\":"(cpuok?sprintf("%.0f",idle):"null")",\"memKiB\":"num(mem)",\"availableKiB\":"num(avail)",\"overlayKiB\":"num(disk)",\"overlayAvailableKiB\":"num(freeDisk)",\"tempC\":"num(temp)",\"sensor\":"str(tempname)",\"ipv4Default\":"(r4?"true":routeok?"false":"null")"}"
}
BEGIN{
 for(i=0;i<32;i++)ctl[sprintf("%c",i)]=sprintf("\\u%04x",i)
 parse_dev();leases_read();s=sys()
 for(i=1;i<=devs;i++){d=dev[i];if(role[d]=="managed")ln=ln indexed(nl++,link(d));else if(role[d]=="AP")ap=ap indexed(na++,access(d))}
 printf "{\"version\":1,\"stamp\":%s,\"wirelessOk\":%s,\"system\":%s,\"links\":[%s],\"aps\":[%s]}\n",countnum(epoch),(iwok?"true":"false"),s,ln,ap
 exit
}
