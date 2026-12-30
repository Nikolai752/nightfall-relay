#!/usr/bin/env python3
"""Both UI languages in the real Relay view with only synthetic RPC data."""
import argparse
import os
import pathlib
import re
import subprocess
import time
from playwright.sync_api import sync_playwright,expect
from test_snapshot import fixture,run,R

arg=argparse.ArgumentParser()
arg.add_argument('--browser',choices=('chromium','webkit'),default='chromium')
arg.add_argument('--source',type=pathlib.Path,help='Optional localized source for development')
a=arg.parse_args()
source=a.source or R/'payload/www/luci-static/resources/view/nightfall-relay/overview.js'
# No untranslated authored Cyrillic literals, including ARIA/errors and template text.
subprocess.run(['node','--expose-internals',str(R/'scripts/localize-ui.mjs'),str(source),'--check'],check=True)
js=source.read_text();css=(R/'payload/www/luci-static/nightfall-relay/dashboard.css').read_text()
t,path,_=fixture();snapshot=run(path);t.cleanup()
# A device name which happens to be an exact translated message is still not UI text.
snapshot['aps'][0]['clients'][0]['name']='Температура'
snapshot['system']['tempC']=70.5
snapshot['system']['historyBytes']=32768
snapshot['system']['historyLimitBytes']=768*1024
snapshot['network'].update(dhcp='disabled',leases4=None)
now=int(time.time());history=dict(version=1,state='ok',now=now,complete=True,truncated=False,
    samples=[dict(epoch=now-(120-i)*30,uptime=10000+i*30,id='lab-link',gap=i==0,signal=-65.5,rxPhy=585.1,txPhy=325.2,noise=-94,snr=28.5,ping='ok',latency=1.5,state='up',ifname=snapshot['links'][0]['ifname'],bssid=snapshot['links'][0]['bssid'],freq=5180,cpuPct=35.5,tempC=70.5,resourceGap=i==0) for i in range(121)],radios=[],events=[])
def url_is_css(url):
    return url.split('?',1)[0].endswith('dashboard.css')
harness='<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><main id=target></main>'
with sync_playwright() as pw:
    launcher=getattr(pw,a.browser)
    opts={'executable_path':os.getenv('CHROMIUM','/usr/bin/chromium'),'args':['--no-sandbox','--disable-dev-shm-usage']} if a.browser=='chromium' else {}
    br=launcher.launch(**opts)
    for lang,width in [('ru',1280),('en',390)]:
        ctx=br.new_context(viewport={'width':width,'height':844},accept_downloads=True)
        pg=ctx.new_page();errors=[];pg.on('pageerror',lambda err:errors.append(str(err)))
        pg.route('http://relay.test/**',lambda r:r.fulfill(body=css if url_is_css(r.request.url) else harness,content_type='text/css' if url_is_css(r.request.url) else 'text/html'))
        pg.goto('http://relay.test/cgi-bin/luci/admin/status/nightfall-relay')
        pg.evaluate('''({lang,data,history})=>{document.documentElement.lang=lang;window.data=data;window.historyFixture=history;}''',dict(lang=lang,data=snapshot,history=history))
        pg.evaluate('''(src)=>{const v=new Function('view','rpc','L',src)({extend:x=>x},{declare:spec=>async()=>{
            if(spec.object==='session')return false;
            if(spec.object==='nightfall.relay.names')return {ok:true,manual:{},upstream:{},now:Math.floor(Date.now()/1000)};
            if(spec.object==='nightfall.relay.update'&&spec.method==='status')return {state:'unconfigured',current:'0.1.3',configured:false,canUpdate:false,error:'key_missing'};
            if(spec.object==='nightfall.relay'&&spec.method==='snapshot')return structuredClone(window.data);
            if(spec.object==='nightfall.relay'&&['history','clientHistory'].includes(spec.method))return structuredClone(window.historyFixture);
            throw Error('Unexpected RPC: '+spec.object+'.'+spec.method);
        }},{env:{lang:document.documentElement.lang},resource:n=>'/luci-static/resources/'+n,url:n=>'/cgi-bin/luci/'+n}); document.querySelector('#target').append(v.render());}''',js)
        en=lang=='en'; title='Relay dashboard' if en else 'Панель ретранслятора'
        expect(pg.get_by_role('heading',name=title)).to_be_visible(timeout=10000)
        expect(pg.get_by_role('button',name='Refresh' if en else 'Обновить',exact=True)).to_be_visible()
        expect(pg.get_by_text('WDS online' if en else 'WDS в сети',exact=False).first).to_be_visible(timeout=10000)
        assert (' s ago' if en else ' с назад') in pg.locator('.nr-quick-age').inner_text()
        pg.locator('button[data-section=resources]').click()
        dlg=pg.get_by_role('dialog');expect(dlg.get_by_text('CPU' if en else 'Процессор',exact=True).first).to_be_visible()
        expect(dlg.get_by_text('70.5 °C' if en else '70,5 °C',exact=True).first).to_be_visible()
        expect(dlg.get_by_role('button',name='Close dialog' if en else 'Закрыть окно')).to_be_visible()
        # Data export is localized, numeric-only apart from fixed header/status/time.
        btn=dlg.get_by_role('button',name='Download history · CSV' if en else 'Скачать историю · CSV')
        expect(btn).to_be_enabled(timeout=10000)
        with pg.expect_download() as downloaded:btn.click()
        csv=downloaded.value.path().read_text(encoding='utf-8-sig')
        assert ('Signal, dBm' if en else 'Сигнал, дБм') in csv
        assert ('-65.5' if en else '-65,5') in csv
        assert '02:00:00:' not in csv and '192.0.2.' not in csv and 'Температура' not in '\n'.join(csv.splitlines()[1:])
        pg.keyboard.press('Escape');expect(dlg).to_be_hidden()
        # Runtime labels and the user-provided name must remain different concepts.
        pg.locator('.nr-wifi-section>summary').click()
        expect(pg.get_by_text('Температура',exact=True).first).to_be_visible()
        pg.get_by_role('button',name='Details: Температура' if en else 'Подробнее: Температура',exact=True).click()
        expect(dlg.get_by_role('button',name='Close dialog' if en else 'Закрыть окно')).to_be_visible()
        assert pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
        assert not errors,errors
        print(f'PASS {a.browser}/{lang}: live titles, unit formatting, ARIA, CSV privacy, custom name preserved, width={width}')
        ctx.close()
    br.close()
