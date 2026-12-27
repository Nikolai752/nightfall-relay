# SPDX-License-Identifier: Apache-2.0
# Volatile file: B|epoch|mono|reason|state|iface|peer|phy|freq|RSSI|RX|TX|gateway|ping|latency|complete|APs|stations|radios
# Optional append-only fields 20..23: CPU total/idle ticks, CPU/SoC temperature (C), sensor identity.
# Legacy 19-field buckets carry no resource measurements.
# AP: iface,phy,freq,complete; station: iface,MAC,phy,freq,RSSI,RX,TX,seconds; radio: phy,freq,noise,active,busy.
function intok(v,max){return v~/^[0-9]+$/&&length(v)<=16&&v+0<=max}
function number(v,lo,hi){return v~/^-?[0-9]+([.][0-9]+)?$/&&length(v)<=18&&v+0>=lo&&v+0<=hi}
function nopt(v,lo,hi){return v=="-"||number(v,lo,hi)}
function iopt(v,max){return v=="-"||intok(v,max)}
function val(v,lo,hi){return number(v,lo,hi)?v:"-"}
function idx(v){return intok(v,255)?v:"-"}
function hz(v){return number(v,2000,7200)?sprintf("%.0f",v+0):"-"}
function cnt(v){return intok(v,9007199254740991)?v:"-"}
# JSON strings originate solely from validated identifier/enumeration fields.
function q(v){return "\""v"\""}
function js(v){return v=="-"?"null":q(v)}
function jn(v){return v=="-"?"null":v+0}
function ji(v){return v=="-"?"null":sprintf("%.0f",v+0)}
function bool(v){return v?"true":"false"}
function ifok(v){return length(v)>0&&length(v)<=15&&v~/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/}
function mac(v,    a,i){if(split(v,a,":")!=6)return "";for(i=1;i<=6;i++)if(a[i]!~/^[[:xdigit:]][[:xdigit:]]$/)return "";return tolower(v)}
function privateip(v,    a,i){if(split(v,a,".")!=4)return 0;for(i=1;i<=4;i++)if(!intok(a[i],255)||length(a[i])!=length(sprintf("%d",a[i]+0)))return 0;return a[1]+0==10||a[1]+0==192&&a[2]+0==168||a[1]+0==172&&a[2]+0>=16&&a[2]+0<=31}
function fields(s,a,    k){for(k in a)delete a[k];gsub(/^[[:space:]]+|[[:space:]]+$/,"",s);return split(s,a,/[[:space:]]+/)}
function nextrow(old,r){return old==""?r:old ";" r}
function abs(n){return n<0?-n:n}
function deltaok(e,m,oe,om){return m>=om&&abs((e-oe)-(m-om))<=10}
function firstcmd(c,    s,r,rc){r=(c|getline s);rc=close(c);return r==1&&rc==0?s:""}
function baseDev(    c,l,a,d,p,nd,i){
 c="iw dev 2>/dev/null";complete=1
 while((c|getline l)>0){fields(l,a)
  if(a[1]~/^phy#[0-9]+$/){p=idx(substr(a[1],5));d="";continue}
  if(a[1]=="Interface"){d="";if(!ifok(a[2])||a[2] in seen||nd>=24){complete=0;continue}d=a[2];seen[d]=1;devices[++nd]=d;phy[d]=p!=""?p:"-";freq[d]="-";continue}
  if(!d)continue
  if(a[1]=="type")role[d]=a[2]
  else if(a[1]=="4addr:")four[d]=a[2]
  else if(a[1]=="channel"){gsub(/[^0-9.]/,"",a[3]);freq[d]=hz(a[3])}
 }
 iwok=(close(c)==0);if(!iwok||nd==0){complete=0;return}
 for(i=1;i<=nd;i++){d=devices[i];if(role[d]=="managed"&&four[d]=="on")wlink(d);else if(role[d]=="AP")apdump(d);else if(!role[d])complete=0}
 for(i=1;i<=nd;i++){d=devices[i];if(role[d]=="AP")survey(d)}
 for(i=1;i<=nd;i++){d=devices[i];if(role[d]=="managed"&&four[d]=="on")survey(d)}
 if(!wfound)wstate="unknown";else if(wstate!="up")wstate=wunknown?"unknown":"down"
}
function wlink(d,    c,l,a,b,f,s,r,t,down,rc,rb,tb){wfound++
 c="iw dev "d" link 2>/dev/null";f=s=r=t=rb=tb="-"
 while((c|getline l)>0){fields(l,a)
  if(a[1]=="Connected"&&a[2]=="to")b=mac(a[3])
  else if(a[1]=="Not"&&a[2]=="connected.")down=1
  else if(a[1]=="RX:"&&a[3]=="bytes")rb=cnt(a[2])
  else if(a[1]=="TX:"&&a[3]=="bytes")tb=cnt(a[2])
  else if(a[1]=="freq:")f=hz(a[2])
  else if(a[1]=="signal:")s=val(a[2],-127,0)
  else if(a[1]=="rx"&&a[2]=="bitrate:"&&a[4]=="MBit/s")r=val(a[3],0,100000)
  else if(a[1]=="tx"&&a[2]=="bitrate:"&&a[4]=="MBit/s")t=val(a[3],0,100000)
 }
 rc=close(c);if(rc!=0||!b&&!down){wunknown=1;return}
 if(b&&wstate!="up"){wstate="up";wif=d;wpeer=b;wphy=phy[d];wfreq=f;wsignal=s;wrx=r;wtx=t;wbytes=rb "|" tb}
}
function stationAdd(d,m,s,r,t,sec,    record){
 if(!m)return
 if(totalStations+stCount>=64){apPartial=1;return}
 if(m in stSeen){apPartial=1;return};stSeen[m]=1
 record=d","m","phy[d]","freq[d]","s","r","t","sec
 staged=nextrow(staged,record);stCount++
}
function apdump(d,    c,l,a,m,s,r,t,sec,rc,k){
 staged="";stCount=apPartial=0;for(k in stSeen)delete stSeen[k]
 c="iw dev "d" station dump 2>/dev/null";s=r=t=sec="-"
 while((c|getline l)>0){fields(l,a)
  if(a[1]=="Station"){stationAdd(d,m,s,r,t,sec);m=mac(a[2]);if(!m)apPartial=1;s=r=t=sec="-";continue}
  if(!m)continue
  if(a[1]=="signal:")s=val(a[2],-127,0)
  else if(a[1]=="rx"&&a[2]=="bitrate:"&&a[4]=="MBit/s")r=val(a[3],0,100000)
  else if(a[1]=="tx"&&a[2]=="bitrate:"&&a[4]=="MBit/s")t=val(a[3],0,100000)
  else if(a[1]=="connected"&&a[2]=="time:")sec=intok(a[3],4294967295)?a[3]:"-"
 }
 stationAdd(d,m,s,r,t,sec);rc=close(c)
 if(rc==0&&staged!=""){stations=nextrow(stations,staged);totalStations+=stCount}
 if(rc!=0||apPartial)complete=0
 aps=nextrow(aps,d","phy[d]","freq[d]","(rc==0&&!apPartial?1:0))
}
function survey(d,    c,l,a,p,f,matchFreq,noise,active,busy,found,rc,sf,sn,sa,sb,actual){
 p=phy[d];actual=freq[d];if(role[d]=="managed"&&d==wif&&wstate=="up")actual=wfreq
 if(p=="-"||actual=="-"||!(actual>=2400&&actual<2500||actual>=4900&&actual<5925)||p in surveyed||surveyCount>=8)return
 surveyed[p]=1;surveyCount++
 c="iw dev "d" survey dump 2>/dev/null";noise=active=busy="-"
 while((c|getline l)>0){fields(l,a)
  if(a[1]=="frequency:"){
   if(matchFreq){found++;sf=f;sn=noise;sa=active;sb=busy}
   f=hz(a[2]);matchFreq=(f==actual&&index(l,"[in use]")>0);noise=active=busy="-";continue
  }
  if(!matchFreq)continue
  if(a[1]=="noise:")noise=val(a[2],-127,-20)
  else if(a[1]=="channel"&&a[2]=="active"&&a[3]=="time:")active=cnt(a[4])
  else if(a[1]=="channel"&&a[2]=="busy"&&a[3]=="time:")busy=cnt(a[4])
 }
 if(matchFreq){found++;sf=f;sn=noise;sa=active;sb=busy};rc=close(c)
 if(rc!=0||found!=1)return
 if(sa!="-"&&sb!="-"&&sb+0>sa+0){sa=sb="-"}
 radios=nextrow(radios,p","sf","sn","sa","sb)
}
function gateway(    d,c,l,a,g,n,yes,found,rt,rc,j,via,dev,got){
 d=firstcmd("uci -q get network.lan.device 2>/dev/null");if(!ifok(d))d=firstcmd("uci -q get network.lan.ifname 2>/dev/null");if(!ifok(d))return
 if(!ifok(d)||wstate!="up")return
 c="ip -4 route show default 2>/dev/null"
 while((c|getline l)>0){n=fields(l,a);if(a[1]!="default"||a[2]!="via"||!privateip(a[3]))continue
  for(j=4;j<n;j++)if(a[j]=="dev"&&a[j+1]==d){if(g&&g!=a[3])found=2;else if(!g){g=a[3];found=1}}
 };rc=close(c);if(rc!=0||found!=1)return
 c="ip -4 route get "g" 2>/dev/null"
 while((c|getline l)>0){n=fields(l,a);if(a[1]!=g)continue;dev="";via=0
  for(j=2;j<n;j++){if(a[j]=="dev")dev=a[j+1];else if(a[j]=="via")via=1}
  if(dev==d&&!via)yes=1
 };rc=close(c);if(rc!=0||!yes)return
 gw=g
 c="ping -4 -I "d" -c 1 -W 1 -w 2 "g" 2>/dev/null"
 while((c|getline l)>0){
  if(match(l,/time=[0-9]+([.][0-9]+)? ms/)){rt=substr(l,RSTART+5,RLENGTH-8);lat=val(rt,0,60000)}
  if(l~/1 packets transmitted, 0 packets received/)got=1
 };rc=close(c);if(rc==0)ping="ok";else if((rc==1||rc==256)&&got)ping="loss";else ping="unknown";if(ping!="ok")lat="-"
}
# The original supervised sampler command also enables resource measurements.
# Explicit resource=0 is reserved for legacy-format test fixtures. sysroot is a test
# fixture prefix, never an RPC argument. All reads are bounded by fixed paths.
function resourceStats(    f,l,a,n,i,k,total,idle,ok,path,typ,t,r,z){
 cpuTotal=cpuIdle=tempC=sensor="-"
 f=sysroot "/proc/stat"
 r=(getline l<f);close(f)
 if(r==1){
  n=fields(l,a);total=0;ok=(a[1]=="cpu"&&n>=5)
  for(i=2;i<=n&&i<=9;i++){if(!intok(a[i],9007199254740991)){ok=0;break}total+=a[i]+0}
  idle=a[5]+0+(n>=6?a[6]+0:0)
  if(ok&&total>0&&total<=9007199254740991&&idle<=total){cpuTotal=sprintf("%.0f",total);cpuIdle=sprintf("%.0f",idle)}
 }
 for(z=0;z<12;z++){
  path=sysroot "/sys/class/thermal/thermal_zone"z;f=path "/type";typ=""
  r=(getline typ<f);close(f)
  # Do not silently interpret Wi-Fi, battery, ambient or unlabeled zones as CPU.
  if(r!=1||length(typ)>40||tolower(typ)!~/^(cpu|soc)([-_.][a-z0-9]+)*$/)continue
  f=path "/temp";t="";r=(getline t<f);close(f)
  if(r!=1||t!~/^-?[0-9]+$/||length(t)>8||t+0< -40000||t+0>200000)continue
  tempC=sprintf("%.3f",t/1000);sensor=z ":" typ;break
 }
}
function sample(){
 if(!intok(epoch,9999999999)||!intok(mono,4294967295))exit 2
 wstate="unknown";wif=wpeer=wphy=wfreq=wsignal=wrx=wtx=gw=lat="-";ping="unknown"
 resource=(resource!~/^0$/);if(resource)resourceStats()
 baseDev();gateway()
 print "B|"epoch"|"mono"|normal|"wstate"|"wif"|"wpeer"|"wphy"|"wfreq"|"wsignal"|"wrx"|"wtx"|"gw"|"ping"|"lat"|"complete"|" (aps?aps:"-") "|" (stations?stations:"-") "|" (radios?radios:"-") (resource?"|"cpuTotal"|"cpuIdle"|"tempC"|"sensor (wbytes?"|" wbytes:""):"")
}
function validline(l,a,    ar,sr,rr,b,j,key,apP,apF,macSeen,radSeen,na,ns,nr,nf){
 nf=split(l,a,"|")
 if(length(l)>8192||(nf!=19&&nf!=23&&nf!=25)||a[1]!="B"||!intok(a[2],9999999999)||!intok(a[3],4294967295)||a[4]!~/^(normal|start|restart|clock|interval|invalid)$/||a[5]!~/^(up|down|unknown)$/)return 0
 if(a[5]=="up"){if(!ifok(a[6])||mac(a[7])!=a[7]||a[7]=="")return 0}
 else if(a[6]!="-"||a[7]!="-"||a[8]!="-"||a[9]!="-"||a[10]!="-"||a[11]!="-"||a[12]!="-")return 0
 if(!iopt(a[8],255)||!nopt(a[9],2000,7200)||!nopt(a[10],-127,0)||!nopt(a[11],0,100000)||!nopt(a[12],0,100000))return 0
 if(a[13]!="-"&&!privateip(a[13])||a[14]!~/^(ok|loss|unknown)$/||a[13]=="-"&&a[14]!="unknown"||!nopt(a[15],0,60000)||a[14]!="ok"&&a[15]!="-"||a[16]!~/^[01]$/)return 0
 if(a[17]!="-"){na=split(a[17],ar,";");if(na>24)return 0;for(j=1;j<=na;j++){
   if(split(ar[j],b,",")!=4||!ifok(b[1])||b[1] in apP||!iopt(b[2],255)||!nopt(b[3],2000,7200)||b[4]!~/^[01]$/||a[16]==1&&b[4]==0)return 0
   apP[b[1]]=b[2];apF[b[1]]=b[3]
 }}
 if(a[18]!="-"){ns=split(a[18],sr,";");if(ns>64)return 0;for(j=1;j<=ns;j++){
   if(split(sr[j],b,",")!=8||!(b[1] in apP)||mac(b[2])!=b[2]||b[2]==""||b[3]!=apP[b[1]]||b[4]!=apF[b[1]]||!nopt(b[5],-127,0)||!nopt(b[6],0,100000)||!nopt(b[7],0,100000)||!iopt(b[8],4294967295))return 0
   key=b[1]"|"b[2];if(key in macSeen)return 0;macSeen[key]=1
 }}
 if(a[19]!="-"){nr=split(a[19],rr,";");if(nr>8)return 0;for(j=1;j<=nr;j++){
   if(split(rr[j],b,",")!=5||!intok(b[1],255)||b[1] in radSeen||!number(b[2],2400,5924)||!(b[2]<2500||b[2]>=4900)||!nopt(b[3],-127,-20)||!iopt(b[4],9007199254740991)||!iopt(b[5],9007199254740991)||b[4]!="-"&&b[5]!="-"&&b[5]+0>b[4]+0)return 0;radSeen[b[1]]=1
 }}
 if(nf==25&&(a[5]!="up"||!iopt(a[24],9007199254740991)||!iopt(a[25],9007199254740991)))return 0
 if(nf>=23){
  if(!iopt(a[20],9007199254740991)||!iopt(a[21],9007199254740991)||((a[20]=="-")!=(a[21]=="-"))||a[20]!="-"&&(a[20]+0<=0||a[21]+0>a[20]+0))return 0
  if(!nopt(a[22],-40,200)||((a[22]=="-")!=(a[23]=="-")))return 0
  if(a[23]!="-"&&(length(a[23])>43||tolower(a[23])!~/^([0-9]|1[01]):(cpu|soc)([-_.][a-z0-9]+)*$/))return 0
 }
 return 1
}
function loadfile(p,   l,r,a,lastE,lastM,k){
 n=bytes=0;for(k in records)delete records[k]
 if(p=="")return 1
 while((r=getline l<p)>0){
  bytes+=length(l)+1;if(bytes>786432||n>=121||!validline(l,a)||n&&(a[3]+0<=lastM||a[2]+0<=lastE||!deltaok(a[2]+0,a[3]+0,lastE,lastM))){close(p);return 0}
  records[++n]=l;lastE=a[2]+0;lastM=a[3]+0
 };close(p);return r==0
}
function merge(    rawline,a,z,l,reason,e,m,firstIndex,i,total,valid){
 if((getline rawline<raw)!=1||!validline(rawline,a)||(getline l<raw)!=0){close(raw);exit 2};close(raw)
 e=a[2]+0;m=a[3]+0
 valid=loadfile(old)
 reason="normal";if(!valid||oldbad){n=0;reason="invalid"}
 if(n){split(records[n],z,"|")
  if(m<z[3]+0||!deltaok(e,m,z[2]+0,z[3]+0)||e<z[2]+0){n=0;reason="clock"}
  else if(m-z[3]<30)exit 3
  else if(first)reason="restart"
  else if(m-z[3]>75)reason="interval"
 }else if(reason=="normal")reason="start"
 a[4]=reason;l=a[1];for(i=2;i<=(25 in a?25:23 in a?23:19);i++)l=l"|"a[i];records[++n]=l
 total=0;firstIndex=n;for(i=n;i>=1;i--){split(records[i],z,"|");if(n-i>=121||m-z[3]>3600||total+length(records[i])+1>786432)break;total+=length(records[i])+1;firstIndex=i}
 for(i=firstIndex;i<=n;i++)print records[i]
}
function noiseFor(a,p,f,    r,b,i,c){
 if(p=="-"||f=="-"||a[19]=="-")return "-"
 c=split(a[19],r,";");for(i=1;i<=c;i++){split(r[i],b,",");if(b[1]==p&&b[2]==f)return b[3]}return "-"
}
function snr(s,n){return s=="-"||n=="-"||s+0<n+0?"-":s-n}
function event(type,e,prev,macval,from,to,    j){
 eCount++;j=(eCount-1)%64;events[j]="{\"epoch\":"e",\"previousEpoch\":"prev",\"type\":"q(type)",\"mac\":"js(macval)",\"from\":"jn(from)",\"to\":"jn(to)"}"
}
function classifyBand(f){return f=="-"?0:f<2500?24:f<5925?5:6}
function sameAPs(a,z,    aa,bb,x,y,i,n,m,k){n=a=="-"?0:split(a,aa,";");m=z=="-"?0:split(z,bb,";");if(n!=m)return 0;for(i=1;i<=n;i++){split(aa[i],x,",");k[x[1]]=1};for(i=1;i<=m;i++){split(bb[i],y,",");if(!(y[1] in k))return 0};return 1}
function resourceContinuous(a,z){return z[1]=="B"&&a[4]=="normal"&&a[3]-z[3]>=30&&a[3]-z[3]<=75}
function resourceValue(a,k){return k in a?a[k]:"-"}
function cpuPercent(a,z,    total,idle,dt,di){
 if(!resourceContinuous(a,z)||resourceValue(a,20)=="-"||resourceValue(z,20)=="-")return "-"
 total=a[20]+0;idle=a[21]+0;dt=total-(z[20]+0);di=idle-(z[21]+0)
 # Both idle and non-idle counters are monotonic; reject resets or impossible deltas.
 if(dt<=0||di<0||di>dt)return "-"
 return sprintf("%.1f",100*(dt-di)/dt)
}
function thermalEvents(a,z,    cur,prior,identity){
 cur=resourceValue(a,22);prior=resourceValue(z,22);identity=resourceValue(a,23)
 if(cur=="-"){thermalState="";return}
 # First reading, missing samples, service restart or sensor switch establish
 # a baseline. No transition can be inferred across an unobserved interval.
 if(!resourceContinuous(a,z)||prior=="-"||identity!=resourceValue(z,23)||thermalState==""){
  thermalState=cur+0>=85?"hot":cur+0<=80?"cool":"unknown";return
 }
 if(cur+0>=85&&thermalState!="hot"){
  if(thermalState=="cool")event("thermal_hot",a[2],z[2],"-",prior,cur)
  thermalState="hot"
 }else if(cur+0<=80&&thermalState!="cool"){
  if(thermalState=="hot")event("thermal_recovered",a[2],z[2],"-",prior,cur)
  thermalState="cool"
 }
}
function observe(a,z,    arr,b,i,c,m,k){
 thermalEvents(a,z)
 for(k in currentMac)delete currentMac[k];for(k in currentFreq)delete currentFreq[k]
 if(a[18]!="-"){c=split(a[18],arr,";");for(i=1;i<=c;i++){split(arr[i],b,",");m=b[2];currentMac[m]++;currentFreq[m]=b[4]}}
 if(z[1]=="B"&&a[4]=="normal"&&a[3]-z[3]<=75){
  if(z[5]=="up"&&a[5]=="down")event("wds-down",a[2],z[2],"-",z[9],"-")
  else if(z[5]=="down"&&a[5]=="up")event("wds-up",a[2],z[2],"-","-",a[9])
  else if(z[5]=="up"&&a[5]=="up"&&(z[6]!=a[6]||z[7]!=a[7]||z[9]!="-"&&a[9]!="-"&&z[9]!=a[9]))event("wds-peer",a[2],z[2],"-",z[9],a[9])
  if(a[16]==1&&z[16]==1&&sameAPs(a[17],z[17])){
   for(m in currentMac)if(!(m in priorMac))event("join",a[2],z[2],m,"-",currentMac[m]==1?currentFreq[m]:"-")
   else if(currentMac[m]==1&&priorMac[m]==1&&currentFreq[m]!="-"&&priorFreq[m]!="-"&&classifyBand(currentFreq[m])!=classifyBand(priorFreq[m]))event("band",a[2],z[2],m,priorFreq[m],currentFreq[m])
   for(m in priorMac)if(!(m in currentMac))event("leave",a[2],z[2],m,priorMac[m]==1?priorFreq[m]:"-","-")
  }
 }
 for(k in priorMac)delete priorMac[k];for(k in priorFreq)delete priorFreq[k];for(k in currentMac){priorMac[k]=currentMac[k];priorFreq[k]=currentFreq[k]}
}
function radiosJSON(a,z,    ar,oldr,b,d,c,i,n,prevN,active,busy,pct,out,key){
 if(a[19]=="-")return ""
 if(z[1]=="B"&&z[19]!="-"&&a[4]=="normal"&&a[3]-z[3]<=75){prevN=split(z[19],oldr,";");for(i=1;i<=prevN;i++){split(oldr[i],d,",");key=d[1]"|"d[2];prevActive[key]=d[4];prevBusy[key]=d[5]}}
 n=split(a[19],ar,";");for(i=1;i<=n;i++){split(ar[i],b,",");key=b[1]"|"b[2];pct="-"
  if(key in prevActive&&b[4]!="-"&&b[5]!="-"&&prevActive[key]!="-"&&prevBusy[key]!="-"){
   active=b[4]-prevActive[key];busy=b[5]-prevBusy[key];if(active>0&&busy>=0&&busy<=active)pct=sprintf("%.1f",100*busy/active)
  }
  out=out (i>1?",":"") "{\"phy\":"ji(b[1])",\"mhz\":"jn(b[2])",\"noise\":"jn(b[3])",\"busy\":"jn(pct)"}"
 };return out
}
# Optional columns 24/25 are WDS RX/TX byte counters. Never bridge a reset or a different association.
function mbps(a,z,k,gap,    dt,delta){
 if(gap||!resourceContinuous(a,z)||resourceValue(a,k)=="-"||resourceValue(z,k)=="-")return "null"
 dt=a[3]-z[3];delta=(a[k]+0)-(z[k]+0)
 return delta<0?"null":sprintf("%.6f",delta*8/dt/1000000)
}
function linkJSON(a,z,    p,f,noise,id,gap){
 p=a[8];f=a[9];noise=noiseFor(a,p,f);id=a[5]=="up"?a[6]"|"a[7]"|"f:"-"
 gap=a[4]!="normal"||z[1]!="B"||z[5]!="up"||a[5]!="up"||a[6]!=z[6]||a[7]!=z[7]||a[9]!=z[9]
 return "{\"epoch\":"ji(a[2])",\"uptime\":"ji(a[3])",\"id\":"js(id)",\"gap\":"bool(gap)",\"reason\":"q(a[4])",\"signal\":"jn(a[10])",\"rxPhy\":"jn(a[11])",\"txPhy\":"jn(a[12])",\"freq\":"jn(f)",\"bssid\":"js(a[7])",\"ifname\":"js(a[6])",\"state\":"q(a[5])",\"gateway\":"js(a[13])",\"ping\":"q(a[14])",\"latency\":"jn(a[15])",\"noise\":"jn(noise)",\"rx\":"mbps(a,z,24,gap)",\"tx\":"mbps(a,z,25,gap)",\"snr\":"jn(snr(a[10],noise))",\"cpuPct\":"jn(cpuPercent(a,z))",\"tempC\":"jn(resourceValue(a,22))",\"sensor\":"js(resourceValue(a,23))",\"resourceGap\":"bool(!resourceContinuous(a,z))",\"tempGap\":"bool(!resourceContinuous(a,z)||resourceValue(a,22)=="-"||resourceValue(z,22)=="-"||resourceValue(a,23)!=resourceValue(z,23))"}"
}
function clientJSON(a,z,    arr,b,c,i,id,secs,noise,sig,rx,tx,gap,f,p,found,iface){
 id=secs=noise=sig=rx=tx=f=p=iface="-";if(a[18]!="-"){c=split(a[18],arr,";");for(i=1;i<=c;i++){split(arr[i],b,",");if((clientIf=="*"||b[1]==clientIf)&&b[2]==clientMac){found++;iface=b[1];p=b[3];f=b[4];sig=b[5];rx=b[6];tx=b[7];secs=b[8];if(clientIf!="*")break}}}
 if(clientIf=="*"&&(found!=1||a[16]!=1)){found=0;secs=sig=rx=tx=f=p=iface="-"}if(found){id=iface"|"clientMac"|"f;noise=noiseFor(a,p,f)}
 gap=a[4]!="normal"||!found||!oldClientFound||oldClientId!=id||oldClientSecs!="-"&&secs!="-"&&secs+0<oldClientSecs+0+((z[1]=="B"?a[3]-z[3]:0)-5)
 oldClientFound=found;oldClientId=id;oldClientSecs=secs
 return "{\"epoch\":"ji(a[2])",\"uptime\":"ji(a[3])",\"id\":"js(id)",\"gap\":"bool(gap)",\"reason\":"q(a[4])",\"signal\":"jn(sig)",\"rxPhy\":"jn(rx)",\"txPhy\":"jn(tx)",\"noise\":"jn(noise)",\"snr\":"jn(snr(sig,noise))",\"freq\":"jn(f)",\"ifname\":"js(iface)"}"
}
function empty(state){print "{\"version\":1,\"state\":"q(state)",\"now\":"ji(epoch)",\"samples\":[],\"radios\":[],\"events\":[],\"truncated\":false,\"complete\":false}";exit}
function reader(    a,z,i,k,line,sampleJson,radioJson,last,firstIndex,j){
 if(!intok(epoch,9999999999)||!intok(mono,4294967295)){epoch=0;empty("invalid")}
 if(mode=="client"&&((clientIf!="*"&&!ifok(clientIf))||mac(clientMac)!=clientMac||!clientMac))empty("invalid")
 if(oldbad||!loadfile(old))empty("invalid")
 if(!n)empty("waiting")
 split(records[n],a,"|")
 if(!deltaok(epoch+0,mono+0,a[2]+0,a[3]+0)||epoch+0<a[2]+0)empty("clock")
 firstIndex=0;for(i=1;i<=n;i++){split(records[i],a,"|");if(mono-a[3]<=3600){firstIndex=i;break}}
 if(!firstIndex)empty("waiting")
 printf "{\"version\":1,\"state\":\"ok\",\"now\":%s,\"samples\":[",ji(epoch)
 for(i=firstIndex;i<=n;i++){split(records[i],a,"|");if(mode=="client")sampleJson=clientJSON(a,z);else{sampleJson=linkJSON(a,z);observe(a,z);if(i==n)radioJson=radiosJSON(a,z)}
  printf "%s%s",i==firstIndex?"":",",sampleJson;split(records[i],z,"|")
 }
 printf "],\"radios\":[%s],\"events\":[",radioJson
 for(i=(eCount>64?eCount-64:0);i<eCount;i++)printf "%s%s",i==(eCount>64?eCount-64:0)?"":",",events[i%64]
 printf "],\"truncated\":%s,\"complete\":%s}\n",bool(eCount>64),bool(a[16]==1)
}
BEGIN{if(mode=="sample")sample();else if(mode=="merge")merge();else if(mode=="read"||mode=="client")reader();else exit 2;exit}
