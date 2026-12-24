#!/usr/bin/env python3
"""Approved topology + honest traffic/provenance, accessibility and responsive regression."""
import asyncio,os
from playwright.async_api import async_playwright,expect
from test_alpha16_review import new
async def owner_visual(br,width):
 ctx,pg,errors=await new(br,width,'dense');await pg.clock.run_for(300)
 assert await pg.locator('.nr-link-state').text_content()=='WDS в сети',await pg.locator('.nr-link-state').text_content()
 for key,unit in [('signal','дБм'),('ping','мс'),('loss','%')]:
  card=pg.locator('.nr-quick-grid .nr-cell.'+key)
  assert unit in await card.locator('dd').inner_text()
  assert await card.locator('svg.nr-mini-trend path').count()==1
  assert 'L' in await card.locator('svg.nr-mini-trend path').get_attribute('d')
  assert await card.locator('.nr-num').evaluate('e=>parseFloat(getComputedStyle(e).fontSize)>=23')
 assert await pg.locator('.nr-secondary-grid > button.nfr-section-trigger').count()==3
 assert await pg.locator('.nr-secondary-grid details').count()==0
 for selector in ('.nr-wifi-section','.nr-secondary.nr-links','.nr-updates-fold','.nr-map-diagnostics'):
  for fold in await pg.locator(selector).all():assert await fold.get_attribute('open') is None,selector
 chart=pg.locator('.nr-graph');period=chart.locator('.nr-segments')
 for name in ('5 мин','15 мин','1 час'):
  await period.get_by_role('button',name=name,exact=True).click();assert await period.get_by_role('button',name=name,exact=True).get_attribute('aria-pressed')=='true'
 for name in ('Пинг','PHY','Сигнал'):
  tab=chart.get_by_role('button',name=name,exact=True);await tab.click();assert await tab.get_attribute('aria-pressed')=='true';assert await chart.locator('.curve').count()>0
 assert await chart.locator('.nr-chart-gap').count()>0
 assert await pg.locator('.nr-map-journal .nr-event.dip').is_visible()
 assert '86' in await pg.locator('.nr-map-journal .nr-event.dip').inner_text()
 await chart.locator('.nr-segments').get_by_role('button',name='5 мин',exact=True).click();await chart.locator('.nr-plot').focus();await pg.keyboard.press('End')
 assert await chart.locator('.nr-marker-label').is_visible()
 assert 'дБм' in await chart.locator('.nr-marker-label strong').inner_text()
 assert ':' in await chart.locator('.nr-marker-label span').inner_text()
 for _ in range(5):await pg.keyboard.press('ArrowLeft')
 assert 'Соединение отсутствовало' in await chart.locator('.nr-tip').inner_text()
 assert await chart.locator('.nr-marker').is_hidden()
 await pg.get_by_role('button',name='Подробнее о магистрали').click();dlg=pg.get_by_role('dialog');await dlg.wait_for()
 for label in ('Приём','Передача'):assert await dlg.locator('.nr-speeds').get_by_text(label,exact=True).is_visible()
 for name in ('Сигнал','Пинг','PHY'):
  await dlg.get_by_role('button',name=name,exact=True).click();assert await dlg.locator('.curve').count()>0
 assert await dlg.evaluate('e=>e.scrollWidth<=e.clientWidth')
 await pg.keyboard.press('Escape');assert await dlg.is_hidden()
 assert await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
 assert not errors,errors;await ctx.close()
 print('PASS owner cards, real sparklines, periods, gaps/keyboard marker, dip event, collapsed sections and WDS details',width)
async def branch_flow(br,width):
 ctx,pg,errors=await new(br,width,'matching')
 await pg.evaluate("""()=>{const base=m.data.aps[0],client=base.clients[0];m.data.aps=[2412,5180,5975,2300].map((mhz,i)=>({...base,ifname:'qa-ap'+i,bssid:'02:00:00:00:10:0'+i,mhz,stationsOk:true,limited:false,clients:[{...client,mac:'02:00:00:00:20:0'+i,rxBytes:1000,txBytes:1000}]}));}""")
 async def refresh():
  await pg.get_by_role('button',name='Обновить',exact=True).click();await pg.clock.run_for(100)
 async def active():return await pg.locator('.nr-map-branch').evaluate_all("xs=>Object.fromEntries(xs.map(x=>[x.dataset.band,[x.classList.contains('flow-rx'),x.classList.contains('flow-tx')]]))")
 async def align():
  result=await pg.evaluate("""()=>{const overlay=document.querySelector('svg.nr-map-branches'),map=overlay.closest('.nr-map'),mobile=matchMedia('(max-width:650px)').matches,paths=[...overlay.querySelectorAll('.nr-branch-line')],relay=map.querySelector('.nr-map-node.relay'),art=relay.querySelector('.nr-map-art').getBoundingClientRect(),node=relay.getBoundingClientRect(),text=map.querySelector('.nr-map-bands>.nr-k').getBoundingClientRect(),buttons=[...map.querySelectorAll('button[data-map-band]')],inside=(p,r)=>p.x>r.left+1&&p.x<r.right-1&&p.y>r.top+1&&p.y<r.bottom-1;return {pointer:getComputedStyle(overlay).pointerEvents,count:paths.length,fail:paths.flatMap(path=>{if(!path.getAttribute('d'))return ['missing path'];const pt=l=>path.getPointAtLength(l).matrixTransform(path.getScreenCTM()),end=pt(path.getTotalLength()),start=pt(0),b=buttons.find(b=>b.dataset.mapBand===path.dataset.band).getBoundingClientRect(),want=mobile?[(b.left+b.right)/2,b.top]:[b.left,(b.top+b.bottom)/2],anchor=mobile?[(node.left+node.right)/2,node.bottom+1]:[art.right+2,(art.top+art.bottom)/2],bad=[];if(Math.abs(end.x-want[0])>1.5||Math.abs(end.y-want[1])>1.5)bad.push(['end',path.dataset.band,end.x,end.y,want]);if(Math.abs(start.x-anchor[0])>1.5||Math.abs(start.y-anchor[1])>1.5)bad.push(['start',path.dataset.band]);for(let i=1;i<path.getTotalLength()-1;i+=2){const p=pt(i);if(inside(p,art)||mobile&&inside(p,text)||buttons.some(b=>inside(p,b.getBoundingClientRect()))){bad.push(['interior',path.dataset.band,p.x,p.y]);break}}return bad})}}""");assert result['pointer']=='none' and not result['fail'],result;return result['count']
 await refresh();assert await align()==4;assert not any(any(v) for v in (await active()).values());assert '—' in await pg.locator('button[data-map-band="2.4"] .nr-band-rate.rx').inner_text();await pg.evaluate("window.savedMap=document.querySelector('.nr-map');window.savedButton=document.querySelector('button[data-map-band=\"2.4\"]');window.savedPath=document.querySelector('.nr-branch-line');savedButton.focus()");await pg.clock.run_for(5500);await expect(pg.locator('button[data-map-band="2.4"]')).to_be_focused();assert await pg.evaluate('savedButton.isConnected&&savedPath.isConnected');assert await pg.locator('button[data-map-band="2.4"] .nr-band-rate.rx').inner_text()=='↓ 0'
 await pg.evaluate('m.data.aps[0].clients[0].rxBytes+=100;m.data.aps[1].clients[0].txBytes+=200');await refresh();a=await active();assert a['2.4']==[True,False] and a['5']==[False,True] and a['6']==[False,False] and a['other']==[False,False],a;assert await pg.evaluate("savedMap===document.querySelector('.nr-map')&&savedButton===document.querySelector('button[data-map-band=\"2.4\"]')&&savedPath===document.querySelector('.nr-branch-line')");assert '<0,01' in await pg.locator('button[data-map-band="2.4"] .nr-band-rate.rx').inner_text();assert await pg.locator('button[data-map-band="6"] .nr-band-rate.rx').inner_text()=='↓ 0'
 rx=pg.locator('.nr-map-branch[data-band="2.4"] .nr-branch-pulse.rx');tx=pg.locator('.nr-map-branch[data-band="5"] .nr-branch-pulse.tx');assert await rx.evaluate("e=>getComputedStyle(e).animationDirection==='reverse'&&getComputedStyle(e).display!=='none'");assert await tx.evaluate("e=>getComputedStyle(e).animationDirection==='normal'&&getComputedStyle(e).display!=='none'")
 await pg.emulate_media(reduced_motion='reduce');assert await rx.evaluate("e=>getComputedStyle(e).display==='none'") and await tx.evaluate("e=>getComputedStyle(e).display==='none'");assert await align()==4;await pg.emulate_media(reduced_motion='no-preference')
 # Same MAC/AP can reconnect and exceed old bytes before the following sample.
 # Reject BOTH directions of only that band when association age decreased.
 await pg.evaluate('m.data.aps[2].clients[0].seconds=1;m.data.aps[2].clients[0].rxBytes+=5000;m.data.aps[2].clients[0].txBytes+=5000;m.data.aps[1].clients[0].txBytes+=100');await refresh();a=await active();assert a['6']==[False,False] and a['5']==[False,True],a
 await pg.evaluate('m.data.aps[2].clients[0].seconds=null;m.data.aps[2].clients[0].rxBytes+=5000');await refresh();assert (await active())['6']==[False,False];assert '—' in await pg.locator('button[data-map-band="6"] .nr-band-rate.rx').inner_text()
 # Missing RX on one association invalidates RX for that band, not independently proven TX.
 await pg.evaluate('m.data.aps[0].clients[0].rxBytes=null;m.data.aps[0].clients[0].txBytes+=100;m.data.aps[1].clients[0].txBytes=1');await refresh();a=await active();assert a['2.4']==[False,True] and a['5']==[False,False],a
 # Changed membership/AP, partial station dump, dropped uplink and stale polling all go static.
 await pg.evaluate("m.data.aps[0].clients[0].mac='02:00:00:00:21:09';m.data.aps[0].clients[0].txBytes+=100;m.data.aps[1].limited=true;m.data.aps[1].clients[0].txBytes+=100;m.data.aps[2].bssid='02:00:00:00:10:09';m.data.aps[2].clients[0].rxBytes+=100;m.data.aps[3].clients=[]");await refresh();assert not any(any(v) for v in (await active()).values())
 await pg.evaluate("m.data.aps[0].clients[0].txBytes+=100;m.data.links[0].bssid='02:00:00:00:ff:99'");await refresh();assert not any(any(v) for v in (await active()).values())
 await pg.evaluate('m.data.aps[0].clients[0].txBytes+=100');await refresh();assert (await active())['2.4']==[False,True]
 await pg.evaluate('m.block=true');await pg.clock.run_for(18000);assert not any(any(v) for v in (await active()).values());assert await align()==4;assert all('—' in value for value in await pg.locator('.nr-band-rate').all_text_contents())
 await pg.evaluate('m.block=false;m.waiter()');await pg.clock.run_for(100);assert not any(any(v) for v in (await active()).values())
 # Visibility reset discards the old baseline, no positive pulse on first restored sample.
 await pg.evaluate('visibility(true);m.data.aps[0].clients[0].txBytes+=200;visibility(false)');await pg.clock.run_for(100);assert not any(any(v) for v in (await active()).values())
 await pg.evaluate("m.data.aps[0].clients[0].txBytes+=100;m.data.links[0].status='down'");await refresh();assert not any(any(v) for v in (await active()).values())
 await pg.evaluate("m.data.links[0].status='up';m.data.aps=m.data.aps.slice(0,3)");await refresh();assert await align()==3;assert await pg.evaluate("!savedMap.isConnected&&!savedButton.isConnected&&!savedPath.isConnected")
 async def await_resize():
  # The native ResizeObserver notification is scheduled by the compositor, not
  # Playwright's mocked JS clock. Give it a real frame before expecting geometry.
  for _ in range(10):
   await pg.wait_for_timeout(40);await pg.clock.run_for(60)
   try:return await align()
   except AssertionError:pass
  return await align()
 await pg.set_viewport_size({'width':390 if width>650 else 1280,'height':750});assert await await_resize()==3
 await pg.set_viewport_size({'width':width,'height':750});assert await await_resize()==3
 await pg.evaluate("document.body.style.zoom='1.1'");assert await await_resize()==3
 await pg.evaluate("document.body.style.zoom=''");assert await await_resize()==3
 await pg.evaluate('m.data.aps=m.data.aps.slice(0,2)');await refresh();assert await align()==2
 await pg.evaluate('m.data.aps=m.data.aps.slice(0,1)');await refresh();assert await align()==1
 await pg.evaluate('m.data.aps=[]');await refresh();assert await align()==0
 await pg.evaluate("window.savedFlow=document.querySelector('.nr-map-flow');window.keepLinks=m.data.links;m.data.links=[]");await refresh();assert await pg.evaluate("!savedFlow.isConnected&&document.querySelector('.nr-map-flow').tagName==='DIV'")
 await pg.evaluate('m.data.links=keepLinks');await refresh();assert await pg.evaluate("document.querySelector('.nr-map-flow').tagName==='BUTTON'")
 assert not errors,errors;await ctx.close();print('PASS measured band branch directions, safe counters/membership, 0-4 exact endpoints, resize and reduced motion',width)
async def main():
 async with async_playwright() as pw:
  br=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for width in (320,390,1280):
   await branch_flow(br,width)
   await owner_visual(br,width)
   ctx,pg,errors=await new(br,width,'matching')
   flow=pg.locator('.nr-map-flow')
   # Actual SVG hardware: two local, accessible-by-surrounding-text illustrations,
   # not an image of the dashboard or a fabricated upstream model.
   assert await pg.locator('.nr-map-node .nr-map-art use').count()==2
   assert await pg.locator('.nr-map-node.router>strong').inner_text()=='Основной роутер'
   assert await pg.locator('.nr-map-node.router>.nr-min').inner_text()==await pg.evaluate("'SSID: '+m.data.links[0].ssid")
   assert await pg.locator('.nr-map-node.relay>strong').inner_text() in await pg.evaluate('m.data.system.model')
   assert await pg.locator('.nr-map-fork').count()==1
   assert 'flow-rx' in await flow.get_attribute('class') and 'flow-tx' not in await flow.get_attribute('class')
   assert await pg.locator('.nr-flow-metric.tx strong').inner_text()=='0 Мбит/с'
   await pg.evaluate("m.data.links[0].txBytes+=500000")
   await pg.get_by_role('button',name='Обновить',exact=True).click();await pg.clock.run_for(60)
   assert 'flow-tx' in await flow.get_attribute('class')
   assert await pg.locator('.nr-map-flow .nr-linkdots').evaluate("(x)=>getComputedStyle(x,'::after').animationDirection==='reverse'")
   await pg.emulate_media(reduced_motion='reduce')
   assert await pg.locator('.nr-map-flow .nr-linkdots').evaluate("(x)=>getComputedStyle(x,'::before').animationName==='none'&&getComputedStyle(x,'::after').animationName==='none'")
   await pg.emulate_media(reduced_motion='no-preference')
   trigger=pg.locator('button[data-map-band="2.4"]');await trigger.focus();await pg.keyboard.press('Enter');dialog=pg.get_by_role('dialog');await dialog.wait_for()
   assert await dialog.get_by_role('heading',name='Клиенты · 2,4 ГГц').is_visible();assert await dialog.locator('.nr-shared-row').count()==1;assert await dialog.locator('.nr-band-modal-pager').is_hidden()
   assert await pg.locator('.nr-wifi-section').get_attribute('open') is None
   row=dialog.locator('.nr-shared-row').first;key=await row.get_attribute('data-detail');await row.click();assert await dialog.get_by_role('button',name='Назад к списку').is_visible();assert await pg.locator('dialog[open]').count()==1
   await dialog.get_by_role('button',name='Назад к списку').click();assert await dialog.get_by_role('heading',name='Клиенты · 2,4 ГГц').is_visible();await expect(dialog.locator(f'button[data-detail="{key}"]')).to_be_focused()
   await pg.evaluate("window.savedList=document.querySelector('.nr-band-modal-list');window.savedRow=savedList.querySelector('button');window.savedSignal=savedRow.querySelector('.nr-client-signal strong');m.data.aps[0].clients[0].signal=-77");await pg.clock.run_for(6000);assert await pg.evaluate("savedList===document.querySelector('.nr-band-modal-list')&&savedRow===savedList.querySelector('button')&&savedSignal===savedRow.querySelector('.nr-client-signal strong')");await expect(dialog.locator(f'button[data-detail="{key}"]')).to_be_focused();assert '-77' in await dialog.locator('.nr-client-signal strong').inner_text() or '−77' in await dialog.locator('.nr-client-signal strong').inner_text()
   await pg.evaluate('m.savedClients=m.data.aps[0].clients;m.data.aps[0].clients=[]');await pg.clock.run_for(6000);assert await dialog.get_by_text('Нет подключённых клиентов',exact=True).is_visible();assert await pg.evaluate("savedList===document.querySelector('.nr-band-modal-list')&&!savedRow.isConnected");assert await pg.evaluate("document.activeElement.closest('dialog[open]')!==null")
   await pg.evaluate('m.data.aps[0].clients=m.savedClients');await pg.clock.run_for(6000);assert await dialog.locator('.nr-shared-row').count()==1
   await pg.keyboard.press('Escape');await dialog.wait_for(state='hidden');await expect(trigger).to_be_focused()
   # Partial and missing observations must not look like a guaranteed zero count.
   await pg.evaluate("m.data.aps[0].stationsOk=false")
   await pg.get_by_role('button',name='Обновить',exact=True).click();await pg.clock.run_for(60)
   assert await pg.locator('.nr-map-band[data-map-band="2.4"] strong').inner_text()=='—'
   # Suspended RPC: no live rate, animated pulse, or false current count after freshness expires.
   await pg.evaluate('m.block=true');await pg.clock.run_for(18000)
   assert 'connected' not in await flow.get_attribute('class')
   assert await pg.locator('.nr-flow-metric.rx strong').inner_text()=='—'
   assert await pg.locator('.nr-map-band[data-map-band="2.4"] strong').inner_text()=='—'
   await pg.evaluate("()=>{m.block=false;m.data.links[0].bssid='02:00:00:00:00:DD';m.waiter()}");await pg.clock.run_for(80)
   assert await pg.locator('.nr-flow-metric.rx strong').inner_text()=='—'
   assert 'flow-rx' not in await flow.get_attribute('class') and 'flow-tx' not in await flow.get_attribute('class')
   # Link modal uses visible live data; its opening does not require any extra station request.
   await pg.get_by_role('button',name='Подробнее о магистрали',exact=True).click();dialog=pg.get_by_role('dialog');await dialog.wait_for()
   assert await dialog.get_by_text('Магистраль WDS',exact=True).is_visible()
   assert await dialog.locator('.nr-speeds .nr-speed.rx').get_by_text('Приём',exact=True).is_visible()
   assert await dialog.locator('.nr-speeds .nr-speed.tx').get_by_text('Передача',exact=True).is_visible()
   assert await dialog.get_by_text('Потери за 5 минут',exact=True).is_visible()
   assert await dialog.locator('.nr-modal-extra').get_attribute('open') is None
   assert await dialog.evaluate('d=>d.scrollWidth<=d.clientWidth')
   await pg.keyboard.press('Escape')
   assert await pg.get_by_role('button',name='Подробнее о магистрали',exact=True).evaluate('b=>document.activeElement===b')
   await pg.get_by_role('button',name='Линия: Сигнал',exact=True).click()
   assert not await pg.locator('.nr-graph .curve').count()
   await pg.get_by_role('button',name='Линия: Сигнал',exact=True).click()
   assert await pg.locator('.nr-graph .curve').count()>0
   await pg.evaluate("m.data.links[0].status='down'")
   await pg.get_by_role('button',name='Обновить',exact=True).click();await pg.clock.run_for(60)
   assert 'connected' not in await flow.get_attribute('class')
   assert await pg.locator('.nr-flow-metric.rx strong').inner_text()=='—'
   await pg.evaluate('visibility(true)');calls=await pg.evaluate('m.calls');await pg.clock.run_for(60000)
   assert await pg.evaluate('m.calls')==calls
   assert await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
   assert not errors,errors;await ctx.close()
   print('PASS topology: measured opposing directions, partial/expired counts, BSSID reset, modal, keyboard and reduced motion',width)
  await br.close()
if __name__=='__main__':asyncio.run(main())
