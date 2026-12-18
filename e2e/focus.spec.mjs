import {test,expect} from '@playwright/test';

for(const url of ['/', '/remote.html']) {
  test('monitor layout, controls and view preference '+url, async ({page})=>{
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/api/**',route=>route.request().url().includes('/health')
      ? route.fulfill({json:{service:'CargoAlert',storageReady:true}})
      : route.fulfill({status:401,json:{}}));
    await page.goto(url);
    for(const width of [320,390,768,1024,1440]) {
      await page.setViewportSize({width,height:844});
      const issues=await page.evaluate(()=>{
        const issues=[];
        for(const el of document.querySelectorAll('.meter,.tool,.main-tab,.quick>*,.modes,.vehicle,.sensor-reading-row, .meter .mini-angle-gauge')) {
          const box=el.getBoundingClientRect();
          if(!box.width || box.x< -1 || box.right>innerWidth+1) issues.push(el.className);
          if(el.matches('.meter') && box.bottom>innerHeight) issues.push('meter below fold');
          if(el.matches('.tool') && ![...el.querySelectorAll('svg')].some(icon=>icon.getBoundingClientRect().width>0)) issues.push(el.id);
          if(el.matches('.meter .mini-angle-gauge') && box.width<el.closest('.meter').clientWidth*0.7) issues.push('undersized gauge');
        }
        return issues;
      });
      expect(issues,'viewport '+width).toEqual([]);
    }
    await page.locator('#viewTruck').click();
    await page.reload();
    await expect(page.locator('#viewTruck')).toHaveAttribute('aria-pressed','true');
    await page.locator('#viewCargo').click();
    await page.locator('.meter').last().click();
    await expect(page.locator('#pickSensor2')).toHaveAttribute('aria-pressed','true');
    await page.locator('.quick .start').click();
    await expect(page.locator(url==='/'?'#connect':'#remoteLogin')).toBeVisible();
    expect(errors).toEqual([]);
  });
}
