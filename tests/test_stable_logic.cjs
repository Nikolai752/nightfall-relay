// SPDX-License-Identifier: Apache-2.0
// Exercise real shipped logic with fixed, synthetic observations (no network or real device).
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const text=fs.readFileSync(path.resolve(__dirname,'../payload/www/luci-static/resources/view/nightfall-relay/overview.js'),'utf8');
const source=text.replace(/return view\.extend\([\s\S]*?\);\s*$/,'return {pingAttempts,assessWds,channelReading,placeGroup,signalColor,historyCsv,readClientTypes,setClientType};');
assert.notEqual(text,source);const storage=new Map(),api=new Function('view','rpc','L','document','localStorage',source)({}, {declare:()=>()=>Promise.resolve(false)}, {env:{lang:'ru'}},{documentElement:{lang:'ru'}},{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)});
const link={ifname:'up0',bssid:'02:00:00:00:00:01',status:'up',four:true,mhz:5180,width:80},now=1893456000,id='up0|02:00:00:00:00:01|5180';
const good=()=>({state:'ok',now,received:performance.now(),samples:Array.from({length:121},(_,i)=>({epoch:now-3600+i*30,id,state:'up',gap:!i,ifname:link.ifname,bssid:link.bssid,freq:5180,signal:-65,ping:'ok',latency:1,gateway:'192.0.2.1'})),events:[],radios:[{phy:1,mhz:5180,busy:85}],complete:true,truncated:false});
const assess=(h,l=link)=>api.assessWds(h,l).state;
{
 const h=good(),p=h.samples[40];
 p.signal=null;p.ping='loss';
 assert.deepEqual(api.assessWds(h,link),{state:'dips',signal:120,loss:1,attempts:121});
 p.bssid='02:00:00:00:00:02';p.id=[p.ifname,p.bssid,p.freq].join('|');
 assert.equal(api.pingAttempts(h,h.samples.at(-1)).length,120);
 assert.equal(api.assessWds(h,link).loss,0);
 assert.equal(api.pingAttempts(h,{id:null,gateway:p.gateway}).length,0);
}
assert.equal(assess(null),'unknown');assert.equal(assess(good()),'stable');
for(const f of [h=>h.samples.splice(10,1),h=>h.samples.forEach(p=>p.signal=null),h=>h.samples.splice(0,51),h=>h.samples.forEach(p=>p.ping='unknown'),h=>{h.truncated=true},h=>{h.now+=100}]){const h=good();f(h);assert.equal(assess(h),'unknown');}
for(const f of [h=>{h.samples[40].ping='loss'},h=>{h.samples[40].state='down'},h=>{h.samples[50].signal=-80;h.samples[51].signal=-81;}]){const h=good();f(h);assert.equal(assess(h),'dips');}
assert.equal(assess(good(),{...link,four:false}),'unknown');assert.equal(api.channelReading(good(),link),85);
for(const f of [h=>h.radios.push({...h.radios[0],phy:2}),h=>{h.radios[0].mhz=2412},h=>{h.radios[0].busy=null},h=>{h.radios[0].busy=101},h=>{h.now+=100}]){const h=good();f(h);assert.equal(api.channelReading(h,link),null)}
assert.notEqual(api.placeGroup(link),api.placeGroup({...link,width:40}));assert.notEqual(api.placeGroup(link),api.placeGroup({...link,mhz:5200}));assert.equal(api.placeGroup({...link,width:null}),null);
for(const [v,x] of [[null,''],[-67,'good'],[-68,'fair'],[-78,'fair'],[-79,'weak']])assert.equal(api.signalColor(v),x);
assert(!api.setClientType('__proto__','tv'));assert(!api.setClientType(link.bssid,'router'));assert(api.setClientType(link.bssid,'phone'));assert.equal(api.readClientTypes()[link.bssid],'phone');assert(api.setClientType(link.bssid,''));assert.equal(api.readClientTypes()[link.bssid],undefined);
const csv=api.historyCsv(good());assert(!csv.includes(link.bssid)&&!csv.includes('192.0.2.1')&&!csv.includes('up0')&&!csv.includes(id));
console.log('PASS: observed hour, partial hour, gaps vs outages, measured radio, local device types, placement grouping, RSSI limits, anonymous CSV.');
