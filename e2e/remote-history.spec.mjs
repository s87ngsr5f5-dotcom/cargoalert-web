import {test,expect} from '@playwright/test';
test('遠端雙儀表、歷史與靜音保留警報，重複快照不重抓歷史',async({page})=>{
 let fetchCount = { status: 0, events: 0, trend: 0, metrics: 0, commands: 0 };
 const reply = async url => {
  const action = url.split('/').at(-1).split('?')[0];
  if (fetchCount[action] !== undefined) fetchCount[action]++;

  if(action==='health')return Response.json({service:'CargoAlert',storageReady:true});
  if(action==='view-session')return Response.json({},{status:401});
  if (action === 'status') {
   return Response.json({
    name: 'CargoAlert-01',
    serverMs: 1730000005000,
    receivedMs: 1730000000000,
    stale: false,
    notificationOwner: 'device',
    snapshot: {
     bootId: 'a'.repeat(32),
     seq: 10,config:{roadMode:0,alarmDeg:3,alarmHoldMs:800},
     sensors:[{sensorId:1,valid:true,calibrated:true,state:'alarm',fault:0,delta:64.5},{sensorId:2,valid:true,calibrated:true,state:'normal',fault:0,delta:0}],
     firmware: 'v2.3.0',
     valid: true,
     calibrated: true,
     delta: 64.5,
     state: 'alarm',
     networkMode: '4G',
     wan: { state:'connected',lastError:'none',sim:'ready',transport:'4G',registration:1,signalQuality:18,retries:2,uartResponding:true,simReady:true,hasIp:true },
     line: { phase:'accepted',http:200,attempts:1,transportError:0,tlsError:0,tlsFlags:0,socketError:0,configured:true,networkReady:true,clockReady:true,pending:false },
     remoteLineTest: 0,
     notificationOwner: 'device'
    },
    displayState: 'alarm'
   });
  }
  if (action === 'events') {
   return Response.json({
    notificationOwner: 'device',
    events: [
     {
      id: 'e1', seq: 1, type: 'alarm', received_ms: 1730000000000, uptime_ms: 50000,
      line_state: 'device_owned',
      payload: JSON.stringify({ sample: { valid: true, calibrated: true, delta: 64.5, state: 'alarm', fault: 0 } })
     },
     {
      id: 'e2', seq: 2, type: 'sensor_fault', received_ms: 1729999000000, uptime_ms: 40000,
      line_state: null,
      payload: JSON.stringify({ sample: { valid: false, calibrated: true, delta: null, state: 'sensor_error', fault: 2 } })
     },
     {
      id: 'e3', seq: 3, type: 'boot', received_ms: 1729998000000, uptime_ms: 1000,
      line_state: null,
      payload: JSON.stringify({ sample: { valid: true, calibrated: false, delta: null, state: 'uncalibrated', fault: 0 } })
     }
    ]
   });
  }
  if (action === 'trend') {
   return Response.json({
    points: [
     { receivedMs: 1730000000000, valid: true, calibrated: true, delta: 64.5, state: 'alarm', sampleAgeMs: 500 },
     { receivedMs: 1729999900000, valid: true, calibrated: true, delta: 46.2, state: 'warning', sampleAgeMs: 500 },
     { receivedMs: 1729999800000, valid: true, calibrated: true, delta: 12.0, state: 'normal', sampleAgeMs: 500 }
    ]
   });
  }
  if (action === 'metrics') return Response.json({ uniqueReports: 5, notification: [] });
  if (action === 'commands') return Response.json({ commands: [] });
  return Response.json({});
 };


 await page.route('**/*',async r=>{
  const url=r.request().url();
  if(!url.startsWith('http://127.0.0.1:'))return r.abort();
  if(!url.includes('/api/'))return r.continue();
  const res=await reply(url);
  return r.fulfill({status:res.status,json:await res.json()});
 });
 await page.goto('/remote.html');
 await page.locator('#remoteId').fill('cargoalert-01');
 await page.locator('#remoteKey').fill('v'.repeat(43));
 await page.locator('#remoteSubmitBtn').click();
 const el=id=>page.locator('#'+id);
 await expect(el('remoteAlarmBanner')).toBeVisible();
 await expect(el('sensorCard1')).toHaveAttribute('data-state','alarm');
 await expect(el('sensorAngle1')).toContainText('+64.5°');
 await expect(el('remoteFirmware')).toContainText('v2.3.0');
 await expect(el('remoteFirmware')).toContainText('裝置直發 LINE');
 await expect(el('remoteDiagFreshness')).toContainText('裝置最後回報');
 await expect(el('remoteWanState')).toContainText('PPP');
 await expect(el('remoteLineHttp')).toContainText('HTTP 200');
 await expect(el('remoteLineTls')).toContainText('error=0 · certFlags=0x0');
 await expect(el('remoteLinePhase')).toContainText(/接受|受理/);
 await el('remoteAckAlarm').click();
 await expect(el('remoteAlarmBanner')).toBeVisible();
 await expect(el('remoteAckAlarm')).toContainText('已靜音');
 await expect(el('trendPeak')).toContainText('64.5°');
 await expect(el('remoteTrend')).toContainText(/\+3°.*-3°/);
 await expect(el('remoteEventCount')).toContainText('3 / 3');
 const rows=page.locator('#remoteEvents tr');
 await expect(rows).toHaveCount(3);
 await expect(rows.first().locator('td')).toHaveCount(4);
 await expect(rows.first()).toContainText('64.5°');
 await expect(rows.nth(1)).toContainText(/異常|錯誤/);
 await el('remoteEventFilter').evaluate(x=>{x.value='alarm';x.dispatchEvent(new Event('change'))});
 await expect(rows).toHaveCount(1);
 await expect(el('remoteEventCount')).toContainText('1 / 3');
 const events=fetchCount.events,n=fetchCount.status;
 await expect.poll(()=>fetchCount.status).toBeGreaterThan(n);
 expect(fetchCount.events).toBe(events);
});

