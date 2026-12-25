// SPDX-License-Identifier: Apache-2.0
// Runtime-localization contract independent of native router or browser.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
const file=process.argv[2]||path.resolve('payload/www/luci-static/resources/view/nightfall-relay/overview.js');
const source=fs.readFileSync(file,'utf8');
const src=source.replace(/return view\.extend\(\{handleSaveApply:null,handleSave:null,handleReset:null,render:setup\}\);\s*$/,'return {relayT,relayLocale,unit,qualityLabel,clientLabel,historyCsv,band,updateError};');
assert.notEqual(src,source,'UI harness must locate a real module return');
for(const lang of ['en','ru','en_US','ru-RU']){
 const fixture=new Function('view','rpc','L','document',src)({extend:x=>x},{declare:()=>{}},{env:{lang}},{documentElement:{lang}});
 const en=lang.startsWith('en'),h={samples:[{epoch:1800000000,signal:-65.5,ping:'ok',latency:.5,mac:'02:00:00:00:00:01',ip:'192.0.2.1',name:'Температура'}]};
 assert.equal(fixture.unit(70.5,'°C'),en?'70.5 °C':'70,5 °C');
 assert.equal(fixture.qualityLabel(-62),en?'Good connection':'Хорошее соединение');
 assert.equal(fixture.band(2412),en?'2.4 GHz':'2,4 ГГц');
 assert.equal(fixture.clientLabel({mac:'02:00:00:00:00:01',name:'Температура'}),'Температура');
 assert.equal(fixture.updateError('key_missing'),en?'No release-owner public key.':'Нет ключа владельца релизов.');
 const csv=fixture.historyCsv(h);assert.ok(csv.includes(en?'Signal, dBm':'Сигнал, дБм'));assert.ok(csv.includes(en?'-65.5':'-65,5'));assert.ok(!csv.includes('02:00:00:00:00:01'));assert.ok(!csv.includes('192.0.2.1'));assert.ok(!csv.split('\n')[1].includes('Температура'));
 console.log('PASS',lang,'numeric formatting, status/error labels, band, CSV data privacy and unchanged custom label');
}
