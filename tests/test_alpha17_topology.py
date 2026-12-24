#!/usr/bin/env python3
"""Approved topology + honest traffic/provenance, accessibility and responsive regression."""
import asyncio,os
from playwright.async_api import async_playwright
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
async def main():
 async with async_playwright() as pw:
  br=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for width in (320,390,1280):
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
   await pg.get_by_role('button',name='Показать клиентов: 2,4 ГГц').focus();await pg.keyboard.press('Enter')
   assert await pg.locator('.nr-wifi-section').get_attribute('open') is not None
   assert await pg.get_by_role('button',name='Фильтр: 2,4 ГГц',exact=True).get_attribute('aria-pressed')=='true'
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
