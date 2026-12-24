// SPDX-License-Identifier: Apache-2.0
// Strict, bounded protocol parser. Secrets enter/leave only protected files/stdin.
import { readfile } from 'fs';
function fail(){exit(2);}
function readjson(f,max){const raw=readfile(f);if(!raw||length(raw)>max)fail();try{return json(raw)}catch(e){fail();}}
function mac(s){if(type(s)!=='string'||s==='00:00:00:00:00:00'||!match(s,/^[0-9a-f][02468ace](:[0-9a-f]{2}){5}$/))return null;return s;}
function name(s){
 if(type(s)!=='string'||!length(s)||length(s)>160||trim(s)!==s)return false;
 let chars=0;
 for(let i=0;i<length(s);){
  let cp=ord(s,i++),n=0,min=0;
  if(cp>=0xc2&&cp<=0xdf){cp&=0x1f;n=1;min=0x80;}
  else if(cp>=0xe0&&cp<=0xef){cp&=0xf;n=2;min=0x800;}
  else if(cp>=0xf0&&cp<=0xf4){cp&=7;n=3;min=0x10000;}
  else if(cp>=0x80)return false;
  while(n--){if(i>=length(s))return false;let t=ord(s,i++);if(t<0x80||t>0xbf)return false;cp=cp*64+(t&0x3f);}
  if(cp<min||cp>0x10ffff||(cp>=0xd800&&cp<=0xdfff)||cp<32||(cp>=0x7f&&cp<=0x9f)||(cp>=0x202a&&cp<=0x202e)||(cp>=0x2066&&cp<=0x2069)||++chars>40)return false;
 }
 return true;
}
function validip(s){if(type(s)!=='string'||!match(s,/^(0|[1-9][0-9]{0,2})(\.(0|[1-9][0-9]{0,2})){3}$/))return false;const a=split(s,'.');for(let i=0;i<length(a);i++){a[i]=int(a[i]);if(a[i]>255)return false;}return (a[0]===10||a[0]===172&&a[1]>=16&&a[1]<=31||a[0]===192&&a[1]===168)&&a[3]!==0&&a[3]!==255;}
function host(s){if(type(s)!=='string'||length(s)>253||!match(s,/^[a-zA-Z0-9.-]+$/))return false;let p=split(s,'.');for(let x in p)if(!match(x,/^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/))return false;return !match(p[length(p)-1],/^[0-9]+$/);}
function config(f){const d=readjson(f,4096);if(type(d)!=='object'||length(keys(d))!==4||!validip(d.ip)||!host(d.hostname)||d.username!=='nightfall-relay-names'||type(d.password)!=='string'||length(d.password)<24||length(d.password)>128||match(d.password,/[^!-~]/))fail();return d;}
function req(id,params){print(sprintf('%J\n',{jsonrpc:'2.0',id:id,method:'call',params:params}));}
function result(f,id){const d=readjson(f,16384);if(type(d)!=='object'||d.jsonrpc!=='2.0'||d.id!==id||exists(d,'error')||type(d.result)!=='array'||length(d.result)!==2||d.result[0]!==0||type(d.result[1])!=='object')fail();return d.result[1];}
function session(f){const d=result(f,1);if(d.timeout!==60||type(d.expires)!=='int'||d.expires<=0||d.expires>60||type(d.ubus_rpc_session)!=='string'||!match(d.ubus_rpc_session,/^[a-f0-9]{32}$/)||d.ubus_rpc_session==='00000000000000000000000000000000')fail();return d.ubus_rpc_session;}
function batch(f){const raw=readfile(f);if(!raw||length(raw)>1024)fail();const a=split(trim(raw),'\n');if(length(a)>32||length(a)<1)fail();let seen={};for(let m in a){if(!mac(m)||seen[m])fail();seen[m]=true;}return a;}
const mode=ARGV[0];
if(mode==='provision'&&length(ARGV)===4){const p=readfile(ARGV[3]);if(!p||length(p)<24||length(p)>128||match(p,/[^!-~]/)||!validip(ARGV[1])||!host(ARGV[2]))fail();print(sprintf('%J\n',{ip:ARGV[1],hostname:ARGV[2],username:'nightfall-relay-names',password:p}));}
else if(mode==='endpoint'&&length(ARGV)===2){const c=config(ARGV[1]);print(c.ip+'\n'+c.hostname+'\n');}
else if(mode==='login'&&length(ARGV)===2){const c=config(ARGV[1]);req(1,['00000000000000000000000000000000','session','login',{username:c.username,password:c.password,timeout:60}]);}
else if(mode==='session'&&length(ARGV)===2){session(ARGV[1]);}
else if((mode==='lookup'||mode==='lookup-legacy')&&length(ARGV)===3){
 const params={macs:batch(ARGV[2])};if(mode==='lookup')params.ttl=300;
 req(2,[session(ARGV[1]),'nightfall.relay.names','lookup',params]);}
else if(mode==='legacy-unsupported'&&length(ARGV)===2){
 // An old endpoint may reject the optional ttl argument or return a legacy shape.
 // Only those exact responses permit one MAC-scoped retry; malformed modern
 // replies, transport/auth errors and wrong IDs never trigger a fallback.
 const d=readjson(ARGV[1],16384);
 if(type(d)!=='object'||d.jsonrpc!=='2.0'||d.id!==2||exists(d,'error')||type(d.result)!=='array')fail();
 if(length(d.result)===1&&d.result[0]===2)exit(0);
 if(length(d.result)!==2||d.result[0]!==0||type(d.result[1])!=='object')fail();
 const r=d.result[1];
 if(length(keys(r))===2&&!exists(r,'now')&&type(r.rows)==='array'&&length(r.rows)<=32&&
   (r.ok===true||r.ok===false&&!length(r.rows)))exit(0);
 fail();
}
else if((mode==='rows'||mode==='rows-legacy')&&length(ARGV)===4){
 const d=result(ARGV[1],2),a=batch(ARGV[2]),now=+ARGV[3],modern=mode==='rows';
 if(d.ok!==true||type(d.rows)!=='array'||length(d.rows)>32||now<1577836800||now>2147483347)fail();
 if(modern){if(length(keys(d))!==3||type(d.now)!=='int'||d.now<1577836800||d.now>2147483347)fail();}
 else if(length(keys(d))!==2||exists(d,'now'))fail();
 let allowed={},seen={},bad={};
 for(let m in a)allowed[m]=true;
 for(let row in d.rows){
  if(type(row)!=='object'||!mac(row.mac)||!allowed[row.mac])continue;
  if(seen[row.mac]){bad[row.mac]=true;continue;}seen[row.mac]=true;
  if(length(keys(row))!==(modern?4:3)||!name(row.name)||(row.source!=='manual'&&row.source!=='dhcp')){bad[row.mac]=true;continue;}
  // Translate the server's bounded relative lifetime to the client's clock.
  // Local now is captured BEFORE login, so transport time cannot extend it.
  let duration=300;
  if(modern){
   if(type(row.expires)!=='int'||row.expires<=d.now||row.expires>d.now+300){bad[row.mac]=true;continue;}
   duration=row.expires-d.now;
  }else if(row.source==='dhcp'){bad[row.mac]=true;continue;} // old server does not prove lease expiry
  seen[row.mac]={source:row.source,name:row.name,expires:now+duration};
 }
 for(let m in keys(seen)){const row=seen[m];if(!bad[m]&&type(row)==='object')print(sprintf('%d\t%s\t%s\t%s\n',row.expires,m,row.source,row.name));}
}
else fail();
