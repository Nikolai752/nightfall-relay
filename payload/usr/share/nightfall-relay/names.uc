// SPDX-License-Identifier: Apache-2.0
// Local manual names and main-router cache are separate, bounded and never executable.
import { readfile } from 'fs';
function fail(){ exit(2); }
function mac(s){if(type(s)!=='string'||!match(s,/^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/))return null;return lc(s);}
// Validate UTF-8, bound to 40 Unicode scalar values/160 bytes, reject controls and bidi overrides.
function validname(s,empty){
 if(type(s)!=='string'||length(s)>160||replace(s,/^[[:space:]]+|[[:space:]]+$/g,'')!==s)return false;
 let count=0,last=0,first=0;
 for(let i=0;i<length(s);){
  let c=ord(substr(s,i++,1)),n=0,min=0;
  if(c<128){}else if(c>=194&&c<=223){n=1;min=128;c=c&31;}else if(c>=224&&c<=239){n=2;min=2048;c=c&15;}else if(c>=240&&c<=244){n=3;min=65536;c=c&7;}else return false;
  while(n--){if(i>=length(s))return false;let b=ord(substr(s,i++,1));if(b<128||b>191)return false;c=(c<<6)+(b&63);}
  if(c<min||c>1114111||c>=55296&&c<=57343||c<32||c>=127&&c<=159||c>=8232&&c<=8238||c>=8294&&c<=8297||++count>40)return false;
  if(count===1)first=c;last=c;
 }
 const space=c=>c===32||c===160||c===5760||c>=8192&&c<=8202||c===8239||c===8287||c===12288||c===65279;
 return count?(!space(first)&&!space(last)):empty;
}
// Caller is a flat JSON object of string fields only, with no duplicate keys or trailing document.
function flatinput(f){const raw=readfile(f);if(!raw||length(raw)>2048)fail();let i=0,o={};
 function ws(){while(i<length(raw)&&match(substr(raw,i,1),/[ \t\r\n]/))i++;}
 function token(){ws();if(substr(raw,i,1)!=='"')fail();const start=i++;while(i<length(raw)){const c=substr(raw,i++,1);if(c==='\\'){if(i>=length(raw))fail();i++;}else if(c==='"'){try{const v=json(substr(raw,start,i-start));if(type(v)!=='string')fail();return v;}catch(e){fail();}}}fail();}
 ws();if(substr(raw,i++,1)!=='{')fail();ws();if(substr(raw,i,1)==='}')fail();
 while(i<length(raw)){const k=token();if((k!=='mac'&&k!=='name'&&k!=='ubus_rpc_session')||exists(o,k))fail();ws();if(substr(raw,i++,1)!==':')fail();o[k]=token();ws();const c=substr(raw,i++,1);if(c==='}')break;if(c!==',')fail();}
 ws();if(i!==length(raw)||substr(raw,i-1,1)!=='}'&&!match(raw,/}[ \t\r\n]+$/))fail();return o;
}
function readjson(f,max){const raw=readfile(f);if(!raw||length(raw)>max)fail();try{return json(raw)}catch(e){fail()}}
function manual(f){if(f==='-')return {};const a=readjson(f,262144);if(type(a)!=='object'||length(keys(a))>512)fail();for(let k in keys(a)){if(mac(k)!==k||!validname(a[k],false))fail();}return a;}
function upstream(f,now){
 let out={},bad={};if(f==='-')return out;
 const s=readfile(f);if(!s||length(s)>262144||now<1577836800)return out;
 const rows=split(s,'\n');if(length(rows)>1025)return out;
 for(let row in rows){if(!length(row))continue;const a=split(row,'\t');if(length(a)!==4||!match(a[0],/^[0-9]{10}$/)||int(a[0])<=now||int(a[0])>now+600||mac(a[1])!==a[1]||(a[2]!=='manual'&&a[2]!=='dhcp')||!validname(a[3],false))continue;
  let key=a[1]+'|'+a[2];if(bad[key])continue;
  let item={name:a[3],expires:int(a[0])};if(!out[a[1]])out[a[1]]={};const old=out[a[1]][a[2]];
  if(old&&old.name!==item.name){delete out[a[1]][a[2]];bad[key]=true;}else if(!old||item.expires<old.expires)out[a[1]][a[2]]=item;
 }
 return out;
}
const mode=ARGV[0];
if(mode==='list'&&length(ARGV)===4){print(sprintf('%J\n',{ok:true,manual:manual(ARGV[1]),upstream:upstream(ARGV[2],int(ARGV[3])),now:int(ARGV[3])}));}
else if(mode==='set'&&length(ARGV)===3){
 const names=manual(ARGV[1]),d=flatinput(ARGV[2]);if(type(d)!=='object'||!mac(d.mac)||!validname(d.name,true))fail();
 for(let k in keys(d))if(k!=='mac'&&k!=='name'&&k!=='ubus_rpc_session')fail();
 const m=mac(d.mac);if(!length(d.name))delete names[m];else {if(!exists(names,m)&&length(keys(names))>=512)fail();names[m]=d.name;}
 print(sprintf('%J\n',names));
}else fail();
