#!/usr/bin/env python3
"""A separate self-contained offline preview using the shipped view, never shipped to a router."""
from pathlib import Path
import json
r=Path(__file__).resolve().parents[1]
js=(r/'payload/www/luci-static/resources/view/nightfall-relay/overview.js').read_text()
css=(r/'payload/www/luci-static/nightfall-relay/dashboard.css').read_text()
html='''<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'"><meta name="color-scheme" content="light dark"><title>Nightfall Relay · демо</title><style id="nr-css">body{margin:0;padding:16px;background:#edf0f5}.demo-note{max-width:1180px;margin:0 auto 10px;font:13px/1.4 system-ui;color:#40546c;text-align:center}.nr{min-height:300px}@media(prefers-color-scheme:dark){body{background:#1b2028}.demo-note{color:#b4c5d5}}'''+css+'''</style></head><body><p class="demo-note"><b>Предпросмотр: учебные данные.</b> Этот файл работает без интернета и не подключается к роутеру.</p><main id="target"></main><script>
const view={extend:x=>x}, L={}, delta=[-62,-64,-61,-58,-60,-63,-65,-63,-59,-61]; let i=0;
const rpc={declare:()=>async()=>{const j=i++;return {version:1,wirelessOk:true,system:{model:'Cudy RE3000 · пример',uptime:21912+j*5,cpuTotal:80000+j*300,cpuIdle:65000+j*273,memKiB:238000,availableKiB:132566,overlayKiB:6042,overlayAvailableKiB:5420,tempC:47.2,sensor:'cpu-thermal',ipv4Default:true},links:[{ifname:'phy1-sta0',four:true,status:'up',bssid:'02:00:00:01:00:01',ssid:'Дом · 5 ГГц',channel:36,mhz:5180,width:80,signal:delta[j%delta.length],rxPhy:648.5,txPhy:432.3,rxBytes:10000000+j*570000,txBytes:5000000+j*112000,seconds:3510+j*5}],aps:[{ifname:'phy0-ap0',ssid:'Дом',mhz:2412,channel:1,width:20,stationsOk:true,clients:[{mac:'02:00:00:00:00:11',name:'Датчик',signal:-63,rxPhy:72.2,txPhy:65,seconds:2600+j*5}]},{ifname:'phy1-ap0',ssid:'Дом',mhz:5180,channel:36,width:80,stationsOk:true,clients:[{mac:'02:00:00:00:00:12',name:'Планшет',signal:-59,rxPhy:585.1,txPhy:234,seconds:1240+j*5},{mac:'02:00:00:00:00:13',name:null,signal:-70,rxPhy:216,txPhy:118,seconds:334+j*5}]}]}}};
const actualNow=Date.now.bind(Date), end=actualNow(), base=end-300000; let warm=true; Date.now=()=>warm?base+Math.max(0,i-1)*5000:actualNow();
const page=(()=>{'''+js+'''})(); document.getElementById('target').append(page.render());
requestAnimationFrame(function tick(){if(document.hidden||i>=61){warm=false;Date.now=actualNow;return}const button=document.querySelector('.nr button');if(button&&!button.disabled)button.click();setTimeout(tick,13)});
</script></body></html>'''
(r/'dist/nightfall-relay-preview.html').write_text(html)
