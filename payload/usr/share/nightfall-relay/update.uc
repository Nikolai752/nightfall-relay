// SPDX-License-Identifier: Apache-2.0
// Parse only bounded caller data; signed manifest fields never become shell code.
import { readfile } from 'fs';
function fail(){ exit(2); }
function int(v,lo,hi){ return type(v)=='int' && v>=lo && v<=hi; }
function hash(s){ return type(s)=='string' && length(s)==64 && !match(s,/[^a-f0-9]/); }
function ver(s){
 if(type(s)!='string' || length(s)>32) return null;
 const m=match(s,/^(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})(-alpha([1-9][0-9]{0,4}))?$/);
 if(!m) return null;
 return [+m[1],+m[2],+m[3],m[5]?+m[5]:0];
}
function newer(a,b){
 if(!a || !b || (!a[3] && b[3])) return false;
 for(let i=0;i<3;i++){ if(b[i]!=a[i]) return b[i]>a[i]; }
 return a[3] && (!b[3] || b[3]>a[3]);
}
function readjson(f){ let s=readfile(f); if(!s || length(s)>8192)fail(); try{return json(s)}catch(e){fail()} }
function manifest(f,current,now){
 const s=readfile(f); if(!s||length(s)>8192)fail(); let m;try{m=json(s)}catch(e){fail()}
 if(type(m)!='object'||length(keys(m))!=9||m.schema!==1||m.repo!=='Nikolai752/nightfall-relay'||!ver(m.version)||!hash(m.sha256)||!int(m.size,1,524288)||!int(m.installedBytes,1,524288)||!int(m.issued,1577836800,2147483647)||!int(m.expires,1577836800,2147483647)||!int(now,1577836800,2147483647)||m.issued>now+300||m.expires<=m.issued||m.expires-m.issued>2592000||type(m.notes)!='string'||length(m.notes)>2048)fail();
 // Canonical key order and number representation. Accept JSON string escaping only in notes.
 // This rejects repeated keys, extra whitespace, trailing documents and ambiguous scalar types.
 const pre=sprintf('{"schema":1,"repo":"Nikolai752/nightfall-relay","version":"%s","sha256":"%s","size":%d,"installedBytes":%d,"issued":%d,"expires":%d,"notes":',m.version,m.sha256,m.size,m.installedBytes,m.issued,m.expires);
 if(substr(s,0,length(pre))!==pre||substr(s,-2)!=='}\n')fail();
 const token=substr(s,length(pre),length(s)-length(pre)-2);
 if(length(token)<2||substr(token,0,1)!=='"'||substr(token,-1)!=='"')fail();
 for(let i=1;i<length(token)-1;i++){ const c=substr(token,i,1); if(c==='"')fail(); if(c==='\\')i++; }
 let n;try{n=json(token)}catch(e){fail()} if(n!==m.notes)fail();
 // Notes allow LF and TAB only, not other ASCII controls (including NUL/DEL).
 if(!length(m.notes) || match(replace(m.notes,/[\n\t]/g,''),/[[:cntrl:]]/))fail();
 if(!ver(current))fail();
 if(m.expires<=now)exit(3);
 return {version:m.version,sha256:m.sha256,size:m.size,installedBytes:m.installedBytes,notes:m.notes,offered:newer(ver(current),ver(m.version)),expires:m.expires};
}
const mode=ARGV[0];
if(mode==='manifest' && length(ARGV)===4){const m=manifest(ARGV[1],ARGV[2],+ARGV[3]);print(sprintf('%s\n%s\n%d\n%d\n%d\n%d\n',m.version,m.sha256,m.size,m.installedBytes,m.offered?1:0,m.expires));}
else if(mode==='input' && length(ARGV)===2){
 const d=readjson(ARGV[1]);
 // rpcd may include the verified transport session field; it is not acted on.
 if(type(d)!='object'||!ver(d.version)||!hash(d.sha256))fail();
 for(let k in keys(d))if(k!=='version'&&k!=='sha256'&&k!=='ubus_rpc_session')fail();
 print(d.version+'\n'+d.sha256+'\n');
}
else if(mode==='offered' && length(ARGV)===5){
 const d=readjson(ARGV[1]);
 if(type(d)!=='object'||d.state!=='available'||d.current!==ARGV[2]||d.version!==ARGV[3]||d.sha256!==ARGV[4]||!int(d.expires,1577836800,2147483647)||time()>=d.expires)fail();
}
else if(mode==='state' && length(ARGV)===7){
 const s={state:ARGV[1],current:ARGV[2],configured:true,canUpdate:true,checked:+ARGV[3],mono:+ARGV[4]};
 if(ARGV[5]!=='-')s.error=ARGV[5];
 if(ARGV[6]!=='-') {const m=readjson(ARGV[6]);s.version=m.version;s.sha256=m.sha256;s.notes=m.notes;s.expires=m.expires;}
 print(sprintf('%J\n',s));
}
else if(mode==='ledinput' && length(ARGV)===2){
 const d=readjson(ARGV[1]);if(type(d)!=='object'||type(d.from)!=='string'||type(d.to)!=='string')fail();
 let parts=[];for(let k in keys(d)){
  if(k!=='from'&&k!=='to'&&k!=='options'&&k!=='ubus_rpc_session')fail();
  if(type(d[k])!=='string'||match(d[k],/[^A-Za-z0-9]/))fail();
  push(parts,sprintf('"%s":"%s"',k,d[k]));
 }
 if(replace(readfile(ARGV[1]),/[[:space:]]/g,'')!==('{'+join(',',parts)+'}'))fail();
 const h=x=>match(x,/^(0|[1-9]|1[0-9]|2[0-3])$/);
 if('options' in d && !match(d.options,/^[01]{4}$/))fail();
 if((d.from==='off'||d.from==='test')&&d.to===''&&!('options' in d))print(d.from+'\n');
 else if(h(d.from)&&h(d.to)&&d.from!==d.to)print(d.from+' '+d.to+('options' in d?' '+d.options:'')+'\n');else fail();
}
else if(mode==='checkinput' && length(ARGV)===2){
 const d=readjson(ARGV[1]); if(type(d)!=='object')fail();
 for(let k in keys(d))if(k!=='automatic'&&k!=='ubus_rpc_session')fail();
 if(exists(d,'automatic')&&type(d.automatic)!=='bool')fail();
 print(d.automatic?'1':'0');
}
else if(mode==='status' && (length(ARGV)===7||length(ARGV)===9)){
 const base={state:ARGV[1],current:ARGV[2],configured:ARGV[3]==='1',canUpdate:ARGV[4]==='1'}, now=+ARGV[6];
 if(length(ARGV)===9){if(hash(ARGV[7]))base.keySha256=ARGV[7];if(length(ARGV[8])<=32&&!match(ARGV[8],/[^A-Za-z0-9_-]/))base.missingTool=ARGV[8];}
 if(base.state==='idle' && ARGV[5]!=='-') {
  const d=readjson(ARGV[5]);if(type(d)!=='object')fail();
  if(d.current===base.current || (d.state==='installing' && d.version===base.current)){
   if(type(d.state)==='string'&&index(['checking','current','available','installing','success','error'],d.state)>=0)base.state=d.state;
   if(int(d.checked,0,2147483647))base.checked=d.checked;
   if(type(d.error)==='string')base.error=d.error;
   if(ver(d.version)&&hash(d.sha256)&&type(d.notes)==='string') {base.version=d.version;base.sha256=d.sha256;base.notes=d.notes;if(int(d.expires,1577836800,2147483647))base.expires=d.expires;}
   // VERSION changes before the installer finishes reloading rpcd. Only the worker,
   // after a successful transaction, may set success. Never infer it on reconnect.
   if((base.state==='installing'||base.state==='checking')&&(!int(d.mono,0,2147483647)||now<d.mono||now-d.mono>240)){base.state='error';base.error='interrupted';}
   if(base.state==='success'&&base.version!==base.current){base.state='error';base.error='version_mismatch';}
   if((base.state==='available'||base.state==='current'&&exists(d,'expires'))&&(!int(d.expires,1577836800,2147483647)||time()>=d.expires)){base.state='error';base.error='offer_expired';}
  }
 }
 print(sprintf('%J\n',base));
}
else if(mode==='archive' && length(ARGV)===4){
 // Accept the canonical POSIX ustar subset emitted by scripts/build.sh. No GNU/PAX
 // overrides, links, special entries, path separators hidden after a NUL or mode bits.
 const data=readfile(ARGV[1]), v=ARGV[2], expected=+ARGV[3], top='nightfall-relay-'+v;
 if(!ver(v)||!int(expected,1,524288)||!data||length(data)>2097152||length(data)%512)fail();
 function zero(x){for(let i=0;i<length(x);i++)if(ord(x,i)!==0)return false;return true;}
 function field(x){const i=index(x,'\x00');if(i<0)return x;if(!zero(substr(x,i)))fail();return substr(x,0,i);}
 function oct(x){let n=0, digits=0, done=false;for(let i=0;i<length(x);i++){let b=ord(x,i);if(b===0||b===32){if(digits)done=true;continue;}if(done||b<48||b>55)fail();digits++;n=n*8+b-48;}if(!digits)fail();return n;}
 let pos=0, seen={},count=0,total=0,end=false;
 while(pos+512<=length(data)){
  const h=substr(data,pos,512);if(zero(h)){if(length(data)-pos<1024||!zero(substr(data,pos)))fail();end=true;break;}
  if(++count>128||substr(h,257,8)!=='ustar\x0000')fail();
  const sz=oct(substr(h,124,12)), perm=oct(substr(h,100,8)), typ=substr(h,156,1);
  if(perm>511||(typ!=='0'&&typ!=='5')||(typ==='5'&&sz)||!zero(substr(h,157,100))||oct(substr(h,108,8))!==0||oct(substr(h,116,8))!==0)fail();
  let sum=0;for(let i=0;i<512;i++)sum+=(i>=148&&i<156)?32:ord(h,i);
  if(sum!==oct(substr(h,148,8)))fail();
  let name=field(substr(h,0,100)),prefix=field(substr(h,345,155));if(prefix)name=prefix+'/'+name;
  if(typ==='5'&&substr(name,-1)==='/')name=substr(name,0,-1);
  const parts=split(name,'/'); if(parts[0]!==top||length(name)>256)fail();
  for(let part in parts)if(!length(part)||part==='.'||part==='..'||match(part,/[^a-zA-Z0-9._-]/))fail();
  if(exists(seen,name)||length(parts)===1&&typ!=='5')fail();seen[name]=typ;
  if(index(name,top+'/payload/')===0)total+=sz;
  pos+=512+(((sz+511)>>9)*512); if(pos>length(data))fail();
 }
 if(!end||total!==expected||seen[top+'/install.sh']!=='0'||seen[top+'/SHA256SUMS']!=='0'||seen[top+'/payload/usr/share/nightfall-relay/VERSION']!=='0')fail();
 for(let name,typ in seen){
  let parent=name;while(index(parent,'/')>=0){parent=substr(parent,0,rindex(parent,'/'));if(exists(seen,parent)&&seen[parent]!=='5')fail();}
 }
}
else fail();
