import {test,expect} from '@playwright/test';
test('雙感測器交錯達標不共用確認起點',async({page})=>{
 await page.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:')?r.continue():r.abort());
 await page.goto('/');
 await page.getByRole('button',{name:'免裝置試用'}).click();
 await page.clock.install();
 await page.clock.pauseAt(new Date(Date.now()+2000));
 const move=async n=>page.locator('#bleDemoS'+n).evaluate(el=>{el.value='5.8';el.dispatchEvent(new Event('input',{bubbles:true}));});
 await move(1);await page.clock.runFor(550);await move(2);await page.clock.runFor(300);
 expect(await page.locator('#bleCard1').getAttribute('data-state')).toBe('alarm');
 expect(await page.locator('#bleCard2').getAttribute('data-state')).toBe('confirming');
 await page.clock.runFor(550);
 expect(await page.locator('#bleCard2').getAttribute('data-state')).toBe('alarm');
});
test('第一次雲端離線後可自動恢復登入表單',async({page})=>{
 let n=0;
 await page.route('**/*',r=>{
   const u=r.request().url();
   if(u.includes('/api/v1/health'))return ++n===1?r.abort():r.fulfill({json:{service:'CargoAlert',storageReady:true}});
   if(u.includes('/api/'))return r.fulfill({status:401,json:{}});
   return u.startsWith('http://127.0.0.1:')?r.continue():r.abort();
 });
 await page.goto('/remote.html');
 await expect(page.locator('#remoteMessage')).toContainText('自動重試');
 await expect(page.locator('#remoteId')).toBeEnabled({timeout:8000});
 expect(n).toBeGreaterThan(1);
});
