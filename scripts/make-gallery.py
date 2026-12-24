#!/usr/bin/env python3
"""Render the offline, synthetic HTML preview only. For the real LuCI README captures use tests/test_native_browser.py --gallery docs/screenshots."""
import asyncio,datetime,os,subprocess
from pathlib import Path
from playwright.async_api import async_playwright
R=Path(__file__).resolve().parents[1]
v=(R/'VERSION').read_text().strip(); label=v.split('-')[-1]
subprocess.run(['python3',str(R/'scripts/make-preview.py')],check=True)
output=Path(os.environ.get('RELAY_GALLERY_DIR',R/'dist/preview-screenshots'));output.mkdir(parents=True,exist_ok=True)
preview=(R/'dist'/f'nightfall-relay-{v}-preview.html').as_uri()
async def main():
 async with async_playwright() as pw:
  br=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for mode in ('dark','light'):
   for width,height,key in ((1280,900,'overview'),(390,844,'mobile')):
    ctx=await br.new_context(viewport={'width':width,'height':height},color_scheme=mode,reduced_motion='reduce',timezone_id='UTC')
    pg=await ctx.new_page();err=[];pg.on('pageerror',lambda e:err.append(str(e)))
    await pg.clock.install(time=datetime.datetime(2026,12,23,20,0,tzinfo=datetime.timezone.utc))
    await pg.goto(preview)
    await pg.clock.run_for(1400)
    await pg.get_by_text('Обновлено',exact=False).wait_for()
    await pg.locator('.nr-quick-summary').wait_for();await pg.get_by_role('button',name='1 час',exact=True).click()
    await pg.clock.pause_at(datetime.datetime(2026,12,23,20,0,2,tzinfo=datetime.timezone.utc))
    assert await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    await pg.evaluate('window.scrollTo(0,0)')
    await pg.screenshot(path=str(output/f'{key}-{label}-{mode}.png'),full_page=key=='overview',animations='disabled')
    if key=='mobile':
     await pg.get_by_role('button',name='Подробнее о магистрали',exact=True).click();await pg.get_by_role('dialog').wait_for();await pg.get_by_role('dialog').get_by_role('button',name='1 час',exact=True).click();await pg.screenshot(path=str(output/f'wds-{label}-{mode}.png'),animations='disabled');await pg.keyboard.press('Escape');await pg.locator('.nr-wifi-section>summary').click();await pg.get_by_role('button',name='Подробнее: Планшет',exact=True).click()
     await pg.get_by_role('dialog').wait_for()
     await pg.get_by_role('dialog').get_by_role('button',name='1 час',exact=True).click()
     await pg.get_by_role('dialog').get_by_role('button',name='PHY',exact=True).click()
     await pg.clock.run_for(150)
     await pg.screenshot(path=str(output/f'modal-{label}-{mode}.png'),animations='disabled')
    assert not err,err;await ctx.close()
  await br.close()
asyncio.run(main())
