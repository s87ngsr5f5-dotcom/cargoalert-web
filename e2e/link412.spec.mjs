import {test,expect} from '@playwright/test';
test('live status stays responsive while history stalls and network resumes',async({page})=>{
 let calls=0,history=0,release;
 const gate=new Promise(r=>release=r);
 await page.route('**/api/**',async route=>{
 const action=new URL(route.request().url()).pathname.split('/').pop();
 if(action==='health')return route.fulfill({json:{service:'CargoAlert',storageReady:true}});
 if(action==='live')return route.fulfill({status:503,body:'offline'});
 if(action==='status')return route.fulfill({json:{serverMs:Date.now(),receivedMs:Date.now(),stale:false,deviceId:'cargoalert-01',name:'truck'+(++calls),snapshot:{sensors:[1,2].map(sensorId=>({sensorId,state:'normal',valid:true,calibrated:true,delta:0})),seq:calls,wan:{hasIp:false,uartResponding:false,retryInMs:4300},networkMode:'Wi-Fi',uptimeMs:3000}}});
 if(action==='events'){history++;await gate;}
 return route.fulfill({json:{events:[],points:[],notification:[],commands:[]}});
 });
 try{
 await page.goto('/remote.html');await page.fill('#remoteId','cargoalert-01');await page.fill('#remoteKey','v'.repeat(43));await page.click('#remoteSubmitBtn');
 await expect.poll(()=>history).toBe(1);
 await expect(page.locator('#healthList')).toContainText('檢查電源');await expect(page.locator('#remoteWanRetries')).toContainText('5 秒'); const prev=calls;await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect.poll(()=>calls,{timeout:3000}).toBeGreaterThan(prev);
 await expect(page.locator('#remoteName')).not.toHaveText('truck'+prev);
 expect(history).toBe(1);
 }finally{release();}
});

test('network handoff cancels a stuck status read and ignores late data', async({page})=>{
 let calls=0,release;
 const gate=new Promise(resolve=>{release=resolve});
 await page.route('**/api/**',async route=>{
  const action=new URL(route.request().url()).pathname.split('/').pop();
  if(action==='health')return route.fulfill({json:{service:'CargoAlert',storageReady:true}});
  if(action==='live')return route.fulfill({status:503,body:'offline'});
  if(action==='status'){
   const order=++calls;
   if(order===2)await gate;
   return route.fulfill({json:{serverMs:Date.now(),receivedMs:Date.now(),stale:false,deviceId:'cargoalert-01',name:order>2?'recovered':'old',snapshot:{sensors:[1,2].map(sensorId=>({sensorId,state:'normal',valid:true,calibrated:true,delta:0})),seq:order,networkMode:'4G',uptimeMs:3000}}});
  }
  return route.fulfill({json:{events:[],points:[],notification:[],commands:[]}});
 });
 try{
  await page.goto('/remote.html');await page.fill('#remoteId','cargoalert-01');await page.fill('#remoteKey','v'.repeat(43));await page.click('#remoteSubmitBtn');
  await expect.poll(()=>calls).toBe(2);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(page.locator('#remoteName')).toHaveText('recovered',{timeout:2500});
 }finally{release();}
 await page.waitForTimeout(250);
 await expect(page.locator('#remoteName')).toHaveText('recovered');
});
