import {test,expect} from '@playwright/test';
for(const path of ['/','/remote.html']){
 test(path+' photo matches both views and event badges fit',async({page})=>{
  await page.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:')?r.continue():r.abort());
  await page.goto(path);
  await page.locator('[data-tab-target="truck"]').click();
  await page.locator('#viewCargo').click();
  await expect(page.locator('.cm-truck-photo')).toHaveCount(1);
  const size=await page.locator('.cm-truck-photo').evaluate(async el=>{
   const image=new Image();image.src=el.href.baseVal;await image.decode();
   return [image.naturalWidth,image.naturalHeight];
  });
  expect(size).toEqual([1536,1024]);
  await expect(page.locator('.cm-slot')).toHaveCount(8);
  await page.locator('[data-slot="mid-left"]').click();
  await expect(page.locator('[data-slot="mid-left"]')).toHaveClass(/cm-sensor-1/);
  await page.locator('#viewTruck').click();
  await expect(page.locator('[data-slot="mid-left"]')).toHaveClass(/cm-sensor-1/);
  await page.locator('[data-tab-target="analytics"]').click();
  const failures=await page.evaluate(async()=>{
   const btn=document.querySelector('[data-tab-target="analytics"]'),badge=btn.querySelector('.tab-badge');
   const {initWorkspaceTabs}=await import('./road-locator.mjs?v=9.2');
   const menu=initWorkspaceTabs({menuSelector:'#'+btn.parentElement.id,defaultTab:'analytics'});
   const issues=[];
   for(const theme of ['light','dark'])for(const collapsed of ['false','true'])for(const n of [1,61,999]){
    document.documentElement.dataset.theme=theme;
    document.documentElement.dataset.railCollapsed=collapsed;
    menu.setBadge('analytics',n+' 警報','err');
    const a=btn.getBoundingClientRect(),b=badge.getBoundingClientRect();
    if(b.left<a.left-1||b.right>a.right+1||b.top<a.top-1||b.bottom>a.bottom+1||!b.width||badge.title!==n+' 警報'||badge.textContent!==(n>99?'99+':String(n)))issues.push([theme,collapsed,n,a.width,b.width]);
   }
   return issues;
  });
  expect(failures).toEqual([]);
 });
}
