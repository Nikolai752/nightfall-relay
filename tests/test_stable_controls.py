#!/usr/bin/env python3
"""Exercise the actual dashboard with local, synthetic data and a no-op reboot mock."""
from pathlib import Path
import os,time
from playwright.sync_api import sync_playwright,expect
from test_snapshot import fixture,run,R
p,t,_=fixture();snapshot=run(t);p.cleanup()
ap=snapshot['aps'][0];client=ap['clients'][0];client['signal']=-85
js=(R/'payload/www/luci-static/resources/view/nightfall-relay/overview.js').read_text()
css=(R/'payload/www/luci-static/nightfall-relay/dashboard.css').read_text()
page='<!doctype html><html lang="ru"><meta charset=utf-8><meta name="viewport" content="width=device-width, initial-scale=1"><main></main></html>'
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or pw.chromium.executable_path, args=['--no-sandbox','--disable-dev-shm-usage'])
 for allowed in (False,True):
  ctx=br.new_context(viewport={'width':390,'height':844});pg=ctx.new_page();err=[];pg.on('pageerror',lambda e:err.append(str(e)))
  pg.route('http://relay.test/**',lambda r:r.fulfill(body=css if r.request.url.partition('?')[0].endswith('dashboard.css') else page,content_type='text/css' if r.request.url.partition('?')[0].endswith('dashboard.css') else 'text/html'))
  pg.goto('http://relay.test/cgi-bin/luci/admin/status/overview')
  pg.evaluate('''([js,data,allowed])=>{window.model={allowed,count:0,updating:false};const v=new Function('view','rpc','L',js)({extend:x=>x},{declare:spec=>async(...args)=>{
   if(spec.object==='session')return args[1]==='system'&&args[2]==='reboot'&&model.allowed;
   if(spec.object==='system'){if(spec.method!=='reboot'||args.length)throw Error('wrong reboot signature');model.count++;return {}}
   if(spec.method==='snapshot')return structuredClone(data);if(spec.object==='nightfall.relay.names')return {ok:true,manual:{},upstream:{},now:1893456000};
   if(spec.method==='history'||spec.method==='clientHistory')return {version:1,state:'ok',now:1893456000,samples:[],events:[],radios:[]};
   if(spec.method==='status')return {state:model.updating?'installing':'current',configured:true,canUpdate:true,current:'0.1.0'};
   throw Error('unexpected RPC '+spec.method);
  }},{env:{lang:'ru'},resource:n=>'/luci-static/resources/'+n,url:n=>'/cgi-bin/luci/'+n});document.querySelector('main').append(v.render())}''',[js,snapshot,allowed])
  pg.get_by_text('Обновлено',exact=False).wait_for()
  pg.locator('.nr-wifi-section>summary').click()
  expect(pg.locator('.nr-shared-list .nr-weak-client').first).to_be_visible()
  pg.locator('.nr-shared-list button[data-detail]').filter(has=pg.locator('.nr-weak-client')).first.click()
  tp=pg.get_by_role('combobox',name='Тип устройства',exact=True);expect(tp).to_be_visible();tp.select_option('tv')
  assert pg.evaluate("()=>Object.values(JSON.parse(localStorage.getItem('nightfall-relay:client-types:v1'))).includes('tv')")
  pg.keyboard.press('Escape');pg.get_by_role('button',name='Обновить',exact=True).click()
  expect(pg.locator('.nr-avatar[data-type=tv]').first).to_be_visible()
  pg.locator('.nr-secondary.nr-links>summary').click();b=pg.locator('.nr-reboot');dlg=pg.locator('.nr-reboot-dialog')
  if not allowed:expect(b).to_be_hidden()
  else:
   expect(b).to_be_visible();b.click();expect(dlg).to_be_visible();expect(dlg.get_by_role('button',name='Отмена')).to_be_focused();assert pg.evaluate('model.count')==0
   pg.keyboard.press('Escape');expect(dlg).to_be_hidden();assert pg.evaluate('model.count')==0
   # Only an explicitly confirmed request with a fresh idle updater can proceed.
   b.click();pg.evaluate('model.updating=true');dlg.locator('.nr-reboot-confirm').click();expect(dlg).to_be_hidden();assert pg.evaluate('model.count')==0
   pg.evaluate('model.updating=false');b.click();pg.evaluate('model.allowed=false');dlg.locator('.nr-reboot-confirm').click();expect(dlg).to_be_hidden();assert pg.evaluate('model.count')==0
   pg.evaluate('model.allowed=true');b.click();dlg.locator('.nr-reboot-confirm').click();expect(b).to_be_disabled();expect(dlg).to_be_hidden();assert pg.evaluate('model.count')==1
  assert not err,err;ctx.close()
 print('PASS: weak client, persistent manual type, ACL denied, cancel, busy updater, permission recheck and one explicit empty-parameter mock reboot. No live system action.')
 br.close()
