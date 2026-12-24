#!/usr/bin/env python3
"""Approved topology + honest traffic/provenance, accessibility and responsive regression."""
import asyncio,os
from playwright.async_api import async_playwright
from test_alpha16_review import new
async def main():
 async with async_playwright() as pw:
  br=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for width in (320,390,1280):
   ctx,pg,errors=await new(br,width,'matching')
   flow=pg.locator('.nr-map-flow')
   # Actual SVG hardware: two local, accessible-by-surrounding-text illustrations,
   # not an image of the dashboard or a fabricated upstream model.
   assert await pg.locator('.nr-map-node .nr-map-art use').count()==2
   assert await pg.locator('.nr-map-node.router>strong').inner_text()=='Основной роутер'
   assert await pg.locator('.nr-map-node.router>.nr-min').inner_text()==await pg.evaluate("'SSID · '+m.data.links[0].ssid")
   assert await pg.locator('.nr-map-node.relay>strong').inner_text()==await pg.evaluate('m.data.system.model')
   assert await pg.locator('.nr-map-fork .nr-map-branch>path').count()==1+await pg.locator('.nr-map-band').count()
   assert 'flow-rx' in await flow.get_attribute('class') and 'flow-tx' not in await flow.get_attribute('class')
   assert await pg.locator('.nr-flow-metric.tx strong').inner_text()=='0 Мбит/с'
   await pg.evaluate("m.data.links[0].txBytes+=500000")
   await pg.get_by_role('button',name='Обновить',exact=True).click();await pg.clock.run_for(60)
   assert 'flow-tx' in await flow.get_attribute('class')
   assert await pg.locator('.nr-linkdots').evaluate("(x)=>getComputedStyle(x,'::after').animationDirection==='reverse'")
   await pg.emulate_media(reduced_motion='reduce')
   assert await pg.locator('.nr-linkdots').evaluate("(x)=>getComputedStyle(x,'::before').animationName==='none'&&getComputedStyle(x,'::after').animationName==='none'")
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
   await pg.get_by_role('button',name='Подробнее',exact=True).click();dialog=pg.get_by_role('dialog');await dialog.wait_for()
   assert await dialog.get_by_text('Магистраль WDS',exact=True).is_visible()
   assert await dialog.locator('.nr-link-traffic .nr-cell.rx dt').inner_text()=='Приём'
   assert await dialog.locator('.nr-link-traffic .nr-cell.tx dt').inner_text()=='Передача'
   assert await dialog.locator('.nr-modal-card').count()==2
   assert await dialog.locator('.nr-link-quality').get_by_text('Потери за 5 минут',exact=True).count()==1
   assert await dialog.locator('.nr-link-quality').get_by_text('Нет подтверждённых данных',exact=True).count()==1
   assert await dialog.locator('.nr-link-traffic>.nr-cell.rx').count()==1
   assert await dialog.locator('.nr-link-traffic>.nr-cell.tx').count()==1
   assert await dialog.locator('.nr-modal-extra').get_attribute('open') is None
   assert await dialog.evaluate('d=>d.scrollWidth<=d.clientWidth')
   await pg.keyboard.press('Escape')
   assert await pg.get_by_role('button',name='Подробнее',exact=True).evaluate('b=>document.activeElement===b')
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
