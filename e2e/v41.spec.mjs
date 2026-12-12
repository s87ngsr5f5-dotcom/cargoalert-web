import {test,expect} from '@playwright/test';
test('device health, protected thresholds and acknowledged save',async({page})=>{
 let sent=null,requests=0;const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',async route=>{
  const req=route.request(),a=new URL(req.url()).pathname.split('/').at(-1);
  if(a==='health')return route.fulfill({json:{service:'CargoAlert',storageReady:true}});
  if(a==='status'){requests++;return route.fulfill({json:{serverMs:Date.now(),receivedMs:Date.now(),stale:false,deviceId:'cargoalert-01',notificationOwner:'device',snapshot:{firmware:'4.1.0-dual-smart',bootId:'a'.repeat(32),seq:requests,config:{roadMode:0,alarmDeg:sent?3.7:3,normal10:sent?37:30,rough10:50},sensors:[1,2].map(sensorId=>({valid:true,calibrated:true,state:'normal',sensorId,delta:0,uptimeMs:3000,fault:0})),deviceStats:{hz1:132,hz2:127,saved:1,queue:0,restored:1},uptimeMs:3000,networkMode:'4G',valid:true,calibrated:true,state:'normal',delta:0}}});}
  if(a==='live')return route.fulfill({status:503,body:'offline'});
  if(a==='limits'){expect(req.headers().authorization).toBe('Bearer '+'k'.repeat(43));sent=req.postDataJSON();return route.fulfill({json:{id:sent.requestId,state:'queued'}});}
  return route.fulfill({json:{commands:sent?[{id:sent.requestId,type:'limits',state:'executed',result:'OK'}]:[],events:[],trend:[],notification:[]}});
 });
 await page.goto('/remote.html');await page.fill('#remoteId','cargoalert-01');await page.fill('#remoteKey','v'.repeat(43));await page.click('#remoteSubmitBtn');
 await page.locator('[data-tab-target=engineering]').click();
 await expect(page.locator('#healthList')).toContainText('132 Hz');
 await page.click('#limitPanel summary');await page.fill('#limitRoad','3.7');await page.click('#limitSend');expect(sent).toBeNull();
 await page.fill('#limitKey','k'.repeat(43));await page.check('#limitCheck');await page.click('#limitSend');
 await expect(page.locator('#limitResult')).toContainText('ESP32 已確認寫入');
 expect(sent.normal10).toBe(37);expect(sent.rough10).toBe(50);expect(requests).toBeGreaterThan(1);
 await expect(page.locator('#limitKey')).toHaveValue('');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
 expect(errors).toEqual([]);
});
