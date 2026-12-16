import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {database} from './sqlite-fixture.mjs';import {api,hashToken,dispatch} from '../backend/api.mjs';
const write='w'.repeat(43),read='r'.repeat(43),boot='a'.repeat(32),boot2='b'.repeat(32);
async function fixture(t,{simulation=false}={}){
 const DB=database();DB.exec(readFileSync(new URL('../backend/schema.sql',import.meta.url),'utf8'));t.after(()=>DB.close());
 let clock=Date.UTC(2026,9,16),calls=[];
 const env={DB,CARGO_DEVICES_JSON:JSON.stringify([{id:'unit-01',name:'測試',uploadHash:await hashToken(write),viewHash:await hashToken(read),lineTo:'U'+'1'.repeat(32),simulation}]),LINE_CHANNEL_ACCESS_TOKEN:'MOCK_ONLY_NEVER_LIVE'};
 const deps={now:()=>clock,fetcher:async(url,options)=>{calls.push({url,options});return new Response('{}',{status:200});}};
 const req=async(action,data,token)=>api(new Request('https://unit.test/api/v1/devices/unit-01/'+action,{method:data===undefined?'GET':'POST',headers:{Authorization:'Bearer '+(token||(data===undefined?read:write)),'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})}),env,{},deps);
 const open=async(b=boot)=>(await (await req('session',{bootId:b,firmware:'unit-test'})).json()).generation;
 const packet=(generation,seq=1,opts={})=>({v:1,deviceId:'unit-01',firmware:'unit-test',simulation,bootId:boot,sessionGeneration:generation,seq,sentUptimeMs:1000,sample:{uptimeMs:1000,valid:true,calibrated:true,state:'normal',fault:0,delta:12},wan:{state:'connected',lastError:'none',sim:'ready',transport:'4G',registration:1,signalQuality:18,retries:1,uartResponding:true,simReady:true,hasIp:true},line:{phase:'waiting',http:0,attempts:0,transportError:0,tlsError:0,tlsFlags:0,socketError:0,configured:true,networkReady:true,clockReady:true,pending:false},events:[],...opts});
 return {DB,env,deps,req,open,packet,calls,advance(ms){clock+=ms;}};
}
test('authenticated ingestion, current state and stale after 60 seconds',async t=>{const f=await fixture(t),g=await f.open();assert.equal((await f.req('reports',f.packet(g))).status,200);let s=await(await f.req('status')).json();assert.equal(s.displayState,'normal');assert.equal(s.stale,false);assert.equal(s.deviceReportedAt,s.receivedMs);assert.equal(s.snapshot.wan.state,'connected');assert.equal(s.snapshot.line.phase,'waiting');f.advance(61000);s=await(await f.req('status')).json();assert.equal(s.displayState,'stale');assert.equal(s.snapshot.delta,12);assert.equal(s.stale,true);});
test('no public access, read/write separation, origin protection',async t=>{const f=await fixture(t);assert.equal((await f.req('status',undefined,write)).status,401);assert.equal((await f.req('session',{bootId:boot,firmware:'test'},read)).status,401);const r=await api(new Request('https://unit.test/api/v1/health',{headers:{Origin:'https://evil.test'}}),f.env);assert.equal(r.status,403);});
test('invalid magnetic sample is never normal or an angle',async t=>{const f=await fixture(t),g=await f.open();let p=f.packet(g,{},{ });p=f.packet(g,1,{sample:{uptimeMs:1000,valid:false,calibrated:true,state:'normal',fault:2,delta:12}});assert.equal((await f.req('reports',p)).status,400);p.sample.state='sensor_error';p.sample.delta=null;assert.equal((await f.req('reports',p)).status,200);assert.equal((await(await f.req('status')).json()).displayState,'sensor_error');});
test('alarm event and outbox deduplicate; one LINE call with stable retry key',async t=>{const f=await fixture(t),g=await f.open();const p=f.packet(g,1,{sample:{uptimeMs:1000,valid:true,calibrated:true,state:'alarm',fault:0,delta:65}});p.events=[{bootId:boot,seq:1,uptimeMs:1000,epochMs:null,type:'alarm',sample:p.sample}];assert.equal((await f.req('reports',p)).status,200);assert.equal((await f.req('reports',p)).status,200);assert.equal(f.calls.length,1);const events=(await(await f.req('events')).json()).events;assert.equal(events.length,1);assert.equal(events[0].line_state,'accepted');assert.equal(events[0].occurred_epoch_ms,null);assert.equal((await(await f.req('status')).json()).phoneDelivery,'unknown');});
test('duplicate and out-of-order packets do not refresh state freshness',async t=>{const f=await fixture(t),g=await f.open();const p=f.packet(g,2);await f.req('reports',p);f.advance(61000);await f.req('reports',p);await f.req('reports',f.packet(g,1));assert.equal((await(await f.req('status')).json()).stale,true);});
test('new boot invalidates old session and reports uncalibrated',async t=>{const f=await fixture(t),g=await f.open();await f.req('reports',f.packet(g));const g2=await f.open(boot2);assert.equal((await f.req('reports',f.packet(g,2))).status,409);assert.equal((await f.req('session',{bootId:boot,firmware:'test'})).status,409);const p=f.packet(g2,1,{bootId:boot2,sample:{uptimeMs:1000,valid:true,calibrated:false,state:'uncalibrated',fault:0,delta:null}});await f.req('reports',p);assert.equal((await(await f.req('status')).json()).displayState,'uncalibrated');});
test('offline historical event preserves occurrence and does not replace current sample',async t=>{const f=await fixture(t),g=await f.open();const p=f.packet(g,9,{sentUptimeMs:180000,sample:{uptimeMs:180000,valid:true,calibrated:true,state:'normal',fault:0,delta:1}});p.events=[{bootId:boot,seq:1,uptimeMs:1000,epochMs:null,type:'sensor_fault',sample:{uptimeMs:1000,valid:false,calibrated:true,state:'sensor_error',fault:2,delta:null}}];await f.req('reports',p);const e=(await(await f.req('events')).json()).events[0];assert.equal(e.historical,1);assert.equal(e.uptime_ms,1000);assert.equal((await(await f.req('status')).json()).snapshot.delta,1);const csv=await(await f.req('events.csv')).text();assert.match(csv,/sensor_fault/);assert.match(csv,/historical/);assert.equal((await(await f.req('trend')).json()).points.length,1);});
test('backend failure retries same event and same LINE idempotency key',async t=>{const f=await fixture(t),g=await f.open();let n=0;f.deps.fetcher=async(url,options)=>{f.calls.push({url,options});return new Response('{}',{status:++n===1?503:200});};const p=f.packet(g,1);p.events=[{bootId:boot,seq:2,uptimeMs:1000,epochMs:null,type:'test_notification',sample:p.sample}];await f.req('reports',p);assert.equal((await(await f.req('events')).json()).events[0].line_state,'retry');f.advance(6000);await dispatch(f.env,f.deps,'unit-01');assert.equal(f.calls.length,2);assert.equal(f.calls[0].options.headers['X-Line-Retry-Key'],f.calls[1].options.headers['X-Line-Retry-Key']);});
test('simulation device never makes real LINE request',async t=>{const f=await fixture(t,{simulation:true}),g=await f.open();const p=f.packet(g);p.events=[{bootId:boot,seq:2,uptimeMs:1000,epochMs:null,type:'test_notification',sample:p.sample}];await f.req('reports',p);assert.equal(f.calls.length,0);assert.equal((await(await f.req('events')).json()).events[0].line_state,'simulation_skipped');});
test('event canonicalization tolerates JSON key order but rejects changed identity',async t=>{const f=await fixture(t),g=await f.open();const p=f.packet(g);p.events=[{bootId:boot,seq:3,uptimeMs:1000,epochMs:null,type:'state_change',sample:p.sample}];await f.req('reports',p);p.seq++;p.events=[Object.fromEntries(Object.entries(p.events[0]).reverse())];assert.equal((await f.req('reports',p)).status,200);p.events[0].type='boot';assert.equal((await f.req('reports',p)).status,409);});
test('invalid credentials never trigger LINE and malformed requests are rejected',async t=>{const f=await fixture(t),g=await f.open();let p=f.packet(g);p.sample.delta=NaN;assert.equal((await f.req('reports',p)).status,400);p=f.packet(g);p.simulation=true;assert.equal((await f.req('reports',p)).status,400);assert.equal((await f.req('reports',p,read)).status,401);assert.equal(f.calls.length,0);});
test('late alarm is historical and expired, never creates a new current alarm',async t=>{const f=await fixture(t),g=await f.open();const p=f.packet(g,1,{sentUptimeMs:700001,sample:{uptimeMs:700001,valid:true,calibrated:true,state:'normal',fault:0,delta:0}});p.events=[{bootId:boot,seq:7,uptimeMs:1,epochMs:null,type:'alarm',sample:{uptimeMs:1,valid:true,calibrated:true,state:'alarm',fault:0,delta:70}}];await f.req('reports',p);assert.equal(f.calls.length,0);const e=(await(await f.req('events')).json()).events[0];assert.equal(e.historical,1);assert.equal(e.line_state,'expired');assert.equal((await(await f.req('status')).json()).displayState,'normal');});
test('HTTP 409 only accepted with LINE accepted-request header',async t=>{const f=await fixture(t),g=await f.open();f.deps.fetcher=async()=>new Response('{}',{status:409,headers:{'x-line-accepted-request-id':'mock-request'}});const p=f.packet(g);p.events=[{bootId:boot,seq:8,uptimeMs:1000,epochMs:null,type:'test_notification',sample:p.sample}];await f.req('reports',p);const e=(await(await f.req('events')).json()).events[0];assert.equal(e.line_state,'accepted');assert.equal(e.http,409);});

test('conflicting event IDs inside one upload are rejected before records or LINE',async t=>{const f=await fixture(t),g=await f.open(),p=f.packet(g);p.events=[{bootId:boot,seq:1,type:'boot',uptimeMs:1000,epochMs:null,sample:p.sample},{bootId:boot,seq:1,type:'alarm',uptimeMs:1000,epochMs:null,sample:{...p.sample,state:'alarm',delta:70}}];assert.equal((await f.req('reports',p)).status,409);assert.equal(f.calls.length,0);assert.equal((await(await f.req('events')).json()).events.length,0);});

test('concurrent retry of an identical alarm makes only one LINE request',async t=>{const f=await fixture(t),g=await f.open(),p=f.packet(g);p.events=[{bootId:boot,seq:1,type:'alarm',uptimeMs:1000,epochMs:null,sample:{...p.sample,state:'alarm',delta:70}}];const results=await Promise.all([f.req('reports',p),f.req('reports',p),f.req('reports',p)]);assert.ok(results.every(r=>r.status===200));assert.equal(f.calls.length,1);assert.equal((await(await f.req('events')).json()).events.length,1);});

test('worker crash after fifth lease does not cause a sixth LINE request',async t=>{const f=await fixture(t),g=await f.open(),p=f.packet(g);f.env.LINE_CHANNEL_ACCESS_TOKEN='';p.events=[{bootId:boot,seq:1,type:'test_notification',uptimeMs:1000,epochMs:null,sample:p.sample}];await f.req('reports',p);await f.DB.prepare("UPDATE outbox SET attempts=5,state='sending',lease_ms=0,next_ms=0").run();f.env.LINE_CHANNEL_ACCESS_TOKEN='MOCK_ONLY_NEVER_LIVE';await dispatch(f.env,f.deps,'unit-01');assert.equal(f.calls.length,0);assert.equal((await(await f.req('events')).json()).events[0].line_state,'failed');});

test('null session body and fractional event limit produce controlled responses',async t=>{const f=await fixture(t);assert.equal((await f.req('session',null)).status,400);const r=await f.req('events?limit=1.5');assert.equal(r.status,200);assert.equal((await r.json()).limit,1);});

test('concurrent conflicting IDs never notify for an event that was not persisted',async t=>{
 const f=await fixture(t),g=await f.open();let reads=0,release;const barrier=new Promise(r=>{release=r;}),prepare=f.DB.prepare.bind(f.DB);
 f.DB.prepare=sql=>{const s=prepare(sql);if(sql==='SELECT payload FROM events WHERE id=?'){const first=s.first.bind(s);s.first=async()=>{const result=await first();if(reads<2){reads++;if(reads===2)release();await barrier;}return result;};}return s;};
 const a=f.packet(g),b=f.packet(g,2);a.events=[{bootId:boot,seq:1,type:'boot',uptimeMs:1000,epochMs:null,sample:a.sample}];b.events=[{bootId:boot,seq:1,type:'alarm',uptimeMs:1000,epochMs:null,sample:{...b.sample,state:'alarm',delta:70}}];
 const results=await Promise.all([f.req('reports',a),f.req('reports',b)]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);const e=(await(await f.req('events')).json()).events;assert.equal(e.length,1);assert.equal(f.calls.length,e[0].type==='alarm'?1:0);assert.equal((await(await f.req('status')).json()).snapshot.seq,e[0].type==='alarm'?2:1);assert.equal((await(await f.req('metrics')).json()).uniqueReports,1);
});

test('event CSV includes simulation and measured flags without corrupting negative angles',async t=>{const f=await fixture(t,{simulation:true}),g=await f.open(),p=f.packet(g,1,{sample:{uptimeMs:1000,valid:true,calibrated:true,state:'normal',fault:0,delta:-12}});p.events=[{bootId:boot,seq:1,type:'state_change',uptimeMs:1000,epochMs:null,sample:p.sample}];await f.req('reports',p);const csv=await(await f.req('events.csv')).text();for(const name of ['device_id','simulation','delta_deg','sensor_valid','calibrated','state'])assert.ok(csv.includes('"'+name+'"'));assert.ok(csv.includes('"unit-01","true"'));assert.ok(csv.includes('"-12"'));assert.ok(!csv.includes('"\'-12"'));});

test('reboot between validation and commit cannot accept an old alarm',async t=>{const f=await fixture(t),g=await f.open(),p=f.packet(g);p.events=[{bootId:boot,seq:1,type:'alarm',uptimeMs:1000,epochMs:null,sample:{...p.sample,state:'alarm',delta:70}}];const batch=f.DB.batch.bind(f.DB);let rebooted=false;f.DB.batch=async statements=>{if(!rebooted){rebooted=true;await f.open(boot2);}return batch(statements);};assert.equal((await f.req('reports',p)).status,409);assert.equal((await(await f.req('events')).json()).events.length,0);assert.equal((await(await f.req('status')).json()).snapshot,null);assert.equal((await(await f.req('metrics')).json()).uniqueReports,0);assert.equal(f.calls.length,0);});

test('direct device owner handshake and alarm history never call backend LINE',async t=>{
 const f=await fixture(t);const cfg=JSON.parse(f.env.CARGO_DEVICES_JSON);cfg[0].notificationOwner='device';f.env.CARGO_DEVICES_JSON=JSON.stringify(cfg);
 const session=await f.req('session',{bootId:boot,firmware:'2.2.0',notificationOwner:'device'});const info=await session.json();assert.equal(info.notificationOwner,'device');
 const p=f.packet(info.generation,1,{notificationOwner:'device'});p.events=[{bootId:boot,seq:1,type:'alarm',uptimeMs:1000,epochMs:null,sample:{...p.sample,state:'alarm',delta:65}}];
 assert.equal((await f.req('reports',p)).status,200);assert.equal((await f.req('reports',p)).status,200);
 assert.equal(f.calls.length,0);const events=(await(await f.req('events')).json()).events;assert.equal(events.length,1);assert.equal(events[0].line_state,null);
 const status=await(await f.req('status')).json();assert.equal(status.notificationOwner,'device');assert.equal(status.remoteControlEnabled,false);assert.equal(status.phoneDelivery,'unknown');
 delete p.notificationOwner;assert.equal((await f.req('reports',p)).status,409);
});
test('backend-owner configuration rejects a direct-device session',async t=>{
 const f=await fixture(t);assert.equal((await f.req('session',{bootId:boot,firmware:'test',notificationOwner:'device'})).status,409);assert.equal(f.calls.length,0);
});
test('3 degree alarm with telemetry tolerance is enforced and sanitized WAN and LINE diagnostics are stored',async t=>{
 const f=await fixture(t),g=await f.open();
 const edge=f.packet(g,1,{sample:{uptimeMs:1000,valid:true,calibrated:true,state:'alarm',fault:0,delta:2.84}});
 edge.events=[{bootId:boot,seq:1,type:'alarm',uptimeMs:1000,epochMs:null,sample:edge.sample}];
 assert.equal((await f.req('reports',edge)).status,400);assert.equal(f.calls.length,0);
 const p=f.packet(g,2,{sample:{uptimeMs:1000,valid:true,calibrated:true,state:'alarm',fault:0,delta:3},wan:{state:'retry_wait',lastError:'ip_timeout',sim:'ready',transport:'4G',registration:5,signalQuality:12,retries:3,uartResponding:true,simReady:true,hasIp:false,secret:'must-not-persist'},line:{phase:'retrying',http:503,attempts:2,transportError:0,tlsError:0,tlsFlags:0,socketError:0,configured:true,networkReady:true,clockReady:true,pending:true,token:'must-not-persist'}});
 p.events=[{bootId:boot,seq:2,type:'alarm',uptimeMs:1000,epochMs:null,sample:p.sample}];
 assert.equal((await f.req('reports',p)).status,200);const s=await(await f.req('status')).json();
 assert.equal(s.snapshot.wan.lastError,'ip_timeout');assert.equal(s.snapshot.wan.hasIp,false);assert.equal('secret' in s.snapshot.wan,false);assert.equal(s.snapshot.line.phase,'retrying');assert.equal('token' in s.snapshot.line,false);
});
test('malformed or unknown device diagnostic states are rejected',async t=>{
 const f=await fixture(t),g=await f.open();const p=f.packet(g);p.wan.state='connected;token=secret';
 assert.equal((await f.req('reports',p)).status,400);assert.equal(f.calls.length,0);
});
test('switch to device owner suppresses existing pending backend notifications',async t=>{
 const f=await fixture(t),g=await f.open(),p=f.packet(g);f.env.LINE_CHANNEL_ACCESS_TOKEN='';p.events=[{bootId:boot,seq:1,type:'test_notification',uptimeMs:1000,epochMs:null,sample:p.sample}];await f.req('reports',p);
 const cfg=JSON.parse(f.env.CARGO_DEVICES_JSON);cfg[0].notificationOwner='device';f.env.CARGO_DEVICES_JSON=JSON.stringify(cfg);f.env.LINE_CHANNEL_ACCESS_TOKEN='MOCK_ONLY_NEVER_LIVE';f.advance(20000);
 await dispatch(f.env,f.deps,'unit-01');assert.equal(f.calls.length,0);assert.equal((await(await f.req('events')).json()).events[0].line_state,'device_owned');
});



test('v4.1 control-only angle update binds device, session, timeout and ack',async t=>{
 const f=await fixture(t),g=await f.open(),key='k'.repeat(43);
 f.env.CARGO_CONTROL_HASHES_JSON=JSON.stringify([{id:'unit-01',controlHash:await hashToken(key)}]);
 const packet=(seq,warning=false)=>f.packet(g,seq,{config:{normal10:30,rough10:50,alarmDeg:3,roadMode:0},sensors:[1,2].map(sensorId=>({sensorId,valid:true,calibrated:true,state:warning?'confirming':'normal',delta:warning?4:0,uptimeMs:1000,fault:0})),stats:{hz1:110,queue:2}});
 const p={requestId:crypto.randomUUID(),bootId:boot,normal10:34,rough10:52};
 assert.equal((await f.req('reports',packet(1))).status,200);
 assert.equal((await f.req('limits',p,read)).status,401);
 assert.equal((await f.req('limits',{...p,normal10:0},key)).status,400);
 assert.equal((await f.req('limits',{...p,bootId:boot2},key)).status,409);
 assert.equal((await f.req('limits',p,key)).status,200);
 const cmd=(await(await f.req('reports',packet(2))).json()).command;
 assert.deepEqual(cmd,{type:'limits',id:p.requestId,normal10:34,rough10:52,ttlMs:30000});
 const ack={id:p.requestId,bootId:boot,sessionGeneration:g,uptimeMs:1300,result:'OK'};
 assert.equal((await f.req('command-ack',{...ack,bootId:boot2})).status,409);
 assert.equal((await f.req('command-ack',ack)).status,200);
 const done=(await(await f.req('commands')).json()).commands[0];
 assert.equal(done.type,'limits');assert.equal(done.state,'executed');assert.equal(done.result,'OK');
 const row=(await(await f.req('status')).json()).snapshot;assert.equal(row.deviceStats.hz1,110);assert.equal(row.config.rough10,50);
 await f.req('reports',packet(3,true));p.requestId=crypto.randomUUID();
 assert.equal((await f.req('limits',p,key)).status,409);
 await f.req('reports',packet(4));assert.equal((await f.req('limits',p,key)).status,200);
 f.advance(31000);assert.equal((await f.req('command-ack',{...ack,id:p.requestId})).status,409);
 assert.equal((await f.req('limits',{...p,requestId:crypto.randomUUID()},key)).status,409);
});
test('v4.1 previous boot replay is historical, idempotent and preserves original threshold',async t=>{
 const f=await fixture(t),g=await f.open();
 const event={bootId:boot2,seq:9,uptimeMs:15000,epochMs:null,type:'alarm',sensorId:1,config:{roadMode:0,alarmDeg:2.5,alarmHoldMs:800},sample:{uptimeMs:14999,valid:true,calibrated:true,state:'alarm',fault:0,delta:2.7}};
 for(let seq=1;seq<=2;seq++){
  const res=await f.req('reports',f.packet(g,seq,{events:[event],config:{roadMode:1,alarmDeg:seq+4}}));
  assert.deepEqual((await res.json()).ack,[{bootId:boot2,seq:9}]);
 }
 const rows=(await(await f.req('events')).json()).events;
 assert.equal(rows.length,1);assert.equal(+rows[0].historical,1);assert.equal(JSON.parse(rows[0].payload).config.alarmDeg,2.5);assert.equal(f.calls.length,0);
});
test('SSE streams require authorization and contain only change signals',async t=>{
 const f=await fixture(t),g=await f.open();
 const {DeviceSignal}=await import('../backend/api.mjs');const signal=new DeviceSignal();
 f.env.LIVE={idFromName:id=>id,get:id=>{assert.equal(id,'unit-01');return {fetch:(u,o)=>signal.fetch(new Request(u,o))}}};
 assert.equal((await f.req('live',undefined,'x'.repeat(43))).status,401);
 const r=await f.req('live'),reader=r.body.getReader();t.after(()=>reader.cancel());
 assert.equal(r.status,200);assert.equal(new TextDecoder().decode((await reader.read()).value),'data: ready\n\n');
 assert.equal((await f.req('reports',f.packet(g))).status,200);
 assert.equal(new TextDecoder().decode((await reader.read()).value),'data: update\n\n');
});
test('WAN retry and historical diagnostics survive upload with legacy and invalid fields isolated',async t=>{
 const f=await fixture(t),g=await f.open();
 const a=f.packet(g);
 Object.assign(a.wan,{stageElapsedMs:321,retryInMs:4500,historicalError:'uart_no_response'});
 assert.equal((await f.req('reports',a)).status,200);
 const first=(await(await f.req('status')).json()).snapshot.wan;
 assert.equal(first.retryInMs,4500);assert.equal(first.stageElapsedMs,321);assert.equal(first.historicalError,'uart_no_response');
 f.advance(1000);
 const b=f.packet(g,a.seq+1);
 Object.assign(b.wan,{stageElapsedMs:-8,retryInMs:999999,historicalError:'unsupported'});
 assert.equal((await f.req('reports',b)).status,200);
 const second=(await(await f.req('status')).json()).snapshot.wan;
 for(const key of ['stageElapsedMs','retryInMs','historicalError'])assert.equal(second[key],undefined);
});
