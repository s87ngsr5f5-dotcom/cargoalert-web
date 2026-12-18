// Shared by the local SQLite service and hosted D1 Worker. No device/LINE secrets in source.
// Upgraded for CargoAlert v3.0 dual AS5600 sensors (100% backward-compatible with v1 single-sensor firmware).

// This per-device stream carries only invalidations. Every data read still needs authentication.
export class DeviceSignal {
 constructor(){this.clients=new Set();}
 async fetch(req){
  if(req.method==='POST'){
   for(const c of this.clients)c.send('update');
   return new Response(null,{status:204});
  }
  if(this.clients.size>=32)return new Response('busy',{status:503});
  const clients=this.clients,enc=new TextEncoder();
  let end;
  const stream=new ReadableStream({
   start(controller){
    let closed=false;
    const c={send(value){
     if(closed)return;
     if(controller.desiredSize<=0){end();return;}
     try{controller.enqueue(enc.encode('data: '+value+'\n\n'));}catch{end();}
    }};
    const pulse=setInterval(()=>c.send('ping'),15000);
    const expiry=setTimeout(()=>end(),240000);
    end=()=>{if(closed)return;closed=true;clearInterval(pulse);clearTimeout(expiry);clients.delete(c);try{controller.close();}catch{}};
    clients.add(c);c.send('ready');
   },cancel(){end?.();}
  });
  return new Response(stream,{headers:{'Content-Type':'text/event-stream','Cache-Control':'no-store, no-transform'}});
 }
}
function signal(env,id){return env.LIVE.get(env.LIVE.idFromName(id));}
async function publishSignal(env,id){try{await signal(env,id).fetch('https://device.internal/',{method:'POST'});}catch{}}

export const API_VERSION=1;
const IDENT=/^[a-zA-Z0-9_-]{1,48}$/, BOOT=/^[a-f0-9]{32}$/;
const TYPES=new Set(['boot','calibration','baseline_cleared','sensor_fault','sensor_recovered','alarm','state_change','test_notification']);
const STATES=new Set(['uncalibrated','normal','warning','confirming','alarm','sensor_error']);
const WAN_STATES=new Set(['idle','wifi_connecting','uart_unconfirmed','configuration_error','modem_initializing','sim_checking','sim_pin_required','sim_puk_required','sim_missing','modem_checking','modem_mismatch','network_registering','not_registered','waiting_ip','connected','wifi_fallback','retry_wait']);
const WAN_ERRORS=new Set(['none','uart_unconfirmed','configuration_error','uart_no_response','sim_not_ready','sim_pin_required','sim_puk_required','apn_setup_failed','pin_policy_failed','uart_setup_failed','ppp_start_failed','modem_check_failed','network_not_registered','data_call_failed','ip_timeout','data_path_failed','modem_mismatch','network_retry','dns_resolution_failed','tls_handshake_failed','tls_certificate_failed','https_transport_failed']);
const SIM_STATES=new Set(['unknown','ready','pin_required','puk_required','missing','not_ready']);
const LINE_PHASES=new Set(['waiting','sending','retrying','accepted','failed','waiting_network','waiting_clock','queued','cooling','invalid_settings','expired']);
const ALARM_THRESHOLD_DEG=3;
const MAX_BYTES=24576;
const VIEW_SESSION_COOKIE='cargoalert_view';
const VIEW_SESSION_TTL_MS=30*24*60*60*1000;
const ALLOWED_CORS_ORIGINS=new Set(['https://cargoalert.pages.dev','https://s87ngsr5f5-dotcom.github.io']);
function corsHeadersFor(req,url){
 const origin=req.headers.get('Origin')||'';
 if(!origin||origin===url.origin)return {};
 if(!ALLOWED_CORS_ORIGINS.has(origin))return null;
 return {
  'Access-Control-Allow-Origin':origin,
  'Access-Control-Allow-Credentials':'true',
  'Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':'Authorization, Content-Type',
  'Access-Control-Max-Age':'86400',
  'Vary':'Origin',
 };
}
function withCors(res,cors){
 if(!cors||!Object.keys(cors).length)return res;
 const h=new Headers(res.headers);
 for(const [k,v] of Object.entries(cors))h.set(k,v);
 return new Response(res.body,{status:res.status,statusText:res.statusText,headers:h});
}
const json=(x,status=200,extraHeaders={})=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...extraHeaders}});
function fail(message,status=400){throw Object.assign(new Error(message),{status});}
const int=(n,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&([...a].reduce((v,c,i)=>v|(c.charCodeAt(0)^b.charCodeAt(i)),0)===0);
export async function hashToken(s){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(x=>x.toString(16).padStart(2,'0')).join('');}
function configs(env){try{const a=JSON.parse(env.CARGO_DEVICES_JSON||'[]');return Array.isArray(a)?a:[];}catch{return [];}}
function parseCookie(req,name){
 const raw=req.headers.get('Cookie')||'';
 for(const part of raw.split(';')){
  const idx=part.indexOf('=');
  if(idx<=0)continue;
  if(part.slice(0,idx).trim()===name)return part.slice(idx+1).trim();
 }
 return '';
}
function buildSessionCookie(value,maxAgeSec,isHttps,crossSite=false){
 const sameSite=crossSite&&isHttps?'None; Secure':`Lax${isHttps?'; Secure':''}`;
 return `${VIEW_SESSION_COOKIE}=${value}; Path=/api/v1; Max-Age=${maxAgeSec}; HttpOnly; SameSite=${sameSite}`;
}
function generateOpaqueToken(){
 const bytes=new Uint8Array(32);
 crypto.getRandomValues(bytes);
 let bin='';for(const b of bytes)bin+=String.fromCharCode(b);
 return btoa(bin).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}
const viewSessionsReady=new WeakSet();
async function ensureViewSessionsTable(db){
 if(!db||viewSessionsReady.has(db))return;
 try{
  await stmt(db,'CREATE TABLE IF NOT EXISTS view_sessions (token_hash TEXT PRIMARY KEY, device_id TEXT NOT NULL, created_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL, revoked_ms INTEGER, last_used_ms INTEGER)').run();
  viewSessionsReady.add(db);
 }catch{}
}
async function resolveCookieSession(req,env,nowMs){
 const raw=parseCookie(req,VIEW_SESSION_COOKIE);
 if(!raw||!/^[A-Za-z0-9_-]{32,128}$/.test(raw))return {present:!!raw,valid:false,row:null};
 if(!env.DB)return {present:true,valid:false,row:null};
 await ensureViewSessionsTable(env.DB);
 const tokenHash=await hashToken(raw);
 const row=await first(env.DB,'SELECT token_hash,device_id,created_ms,expires_ms,revoked_ms,last_used_ms FROM view_sessions WHERE token_hash=?',tokenHash);
 if(!row||row.revoked_ms!==null||row.expires_ms<=nowMs)return {present:true,valid:false,row:null};
 return {present:true,valid:true,row};
}
async function auth(req,env,id,kind,nowMs){
 const cfg=configs(env).find(x=>x.id===id&&IDENT.test(x.id));
 if(!cfg)fail('unauthorized',401);
 const token=/^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(req.headers.get('Authorization')||'')?.[1];
 if(token){
  const hashed=await hashToken(token);
  if(kind==='recalibrate'){
   const ctrl=controlHash(env,id);
   const ok=ctrl?same(hashed,ctrl):same(hashed,cfg.viewHash);
   if(!ok)fail(ctrl?'control key required for recalibration':'unauthorized',401);
   return {cfg,authMode:'bearer'};
  }
  if(!same(hashed,kind==='control'?controlHash(env,id):cfg[kind==='write'?'uploadHash':'viewHash']))fail('unauthorized',401);
  return {cfg,authMode:'bearer'};
 }
 const sess=await resolveCookieSession(req,env,nowMs);
 if(sess.valid&&sess.row.device_id===id){
  if(kind==='read'){
   try{await stmt(env.DB,'UPDATE view_sessions SET last_used_ms=? WHERE token_hash=?',nowMs,sess.row.token_hash).run();}catch{}
   return {cfg,authMode:'cookie',session:sess.row};
  }
  fail('read-only remembered session cannot control device',403);
 }
 fail('unauthorized',401);
}
async function body(req){
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('Content-Type')||''))fail('JSON required',415);
 const reader=req.body?.getReader();if(!reader)fail('body required');let n=0,parts=[];
 for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>MAX_BYTES){await reader.cancel();fail('body too large',413);}parts.push(value);}
 const all=new Uint8Array(n);let at=0;for(const p of parts){all.set(p,at);at+=p.length;}
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));}catch{fail('invalid JSON');}
}
function sensorLabel(id){
 return id===1?'一號感知器':id===2?'二號感知器':id===0?'全部感知器':`感知器 #${id}`;
}
function normalizeConfig(c){
 if(!c||typeof c!=='object')return null;
 const out={};
 if(c.roadMode===0||c.roadMode===1)out.roadMode=c.roadMode;
 if(typeof c.alarmDeg==='number'&&Number.isFinite(c.alarmDeg)&&c.alarmDeg>=1&&c.alarmDeg<=30)out.alarmDeg=+c.alarmDeg.toFixed(1);
 if(int(c.normal10,10,100)&&int(c.rough10,10,100)){out.normal10=c.normal10;out.rough10=c.rough10;}
 if(int(c.alarmHoldMs,100,30000))out.alarmHoldMs=c.alarmHoldMs;
 return Object.keys(out).length?out:null;
}
function sample(s,maxUptime,alarmDeg=ALARM_THRESHOLD_DEG){
 if(!s||!int(s.uptimeMs,0,maxUptime)||typeof s.valid!=='boolean'||typeof s.calibrated!=='boolean'||!STATES.has(s.state)||!int(s.fault,0,5))fail('invalid sample');
 if(!s.valid){if(s.state!=='sensor_error'||s.delta!==null)fail('invalid sensor must not be normal');}
 else if(!s.calibrated){if(s.state!=='uncalibrated'||s.delta!==null||s.fault!==0)fail('uncalibrated sample inconsistent');}
 else if(!Number.isFinite(s.delta)||Math.abs(s.delta)>180||s.fault!==0||['sensor_error','uncalibrated'].includes(s.state))fail('invalid calibrated angle');
 else if(s.state==='alarm'&&Math.abs(s.delta)<Math.max(1,alarmDeg-0.15))fail(`alarm angle must be at least ${alarmDeg} degrees`);
 const out={uptimeMs:s.uptimeMs,valid:s.valid,calibrated:s.calibrated,state:s.state,fault:s.fault,delta:s.delta};
 if(s.sensorId!==undefined){
  if(!int(s.sensorId,0,4))fail('invalid sensorId');
  out.sensorId=s.sensorId;
  out.sensorName=typeof s.sensorName==='string'&&s.sensorName.length<=32?s.sensorName:sensorLabel(s.sensorId);
 }
 if(typeof s.angle==='number'&&Number.isFinite(s.angle)&&s.angle>=0&&s.angle<=360)out.angle=s.angle;
 if(typeof s.baseline==='number'&&Number.isFinite(s.baseline)&&s.baseline>=0&&s.baseline<=360)out.baseline=s.baseline;
 if(int(s.confirmRemainingMs,0,60000))out.confirmRemainingMs=s.confirmRemainingMs;
 if(typeof s.locationLabel==='string'&&s.locationLabel.trim().length<=16)out.locationLabel=s.locationLabel.trim();
 return out;
}
function wanStatus(w){
 if(w===undefined)return null;
 if(!w||!WAN_STATES.has(w.state)||!WAN_ERRORS.has(w.lastError)||!SIM_STATES.has(w.sim)||!['4G','Wi-Fi'].includes(w.transport)||!int(w.registration,-1,11)||!int(w.signalQuality,-1,99)||!int(w.retries,0,100000)||typeof w.uartResponding!=='boolean'||typeof w.simReady!=='boolean'||typeof w.hasIp!=='boolean')fail('invalid WAN diagnostics');
 return {state:w.state,lastError:w.lastError,sim:w.sim,transport:w.transport,registration:w.registration,signalQuality:w.signalQuality,retries:w.retries,uartResponding:w.uartResponding,simReady:w.simReady,hasIp:w.hasIp,
  ...(int(w.retryInMs,0,120000)?{retryInMs:w.retryInMs}:{}),
  ...(int(w.stageElapsedMs,0,4294967295)?{stageElapsedMs:w.stageElapsedMs}:{}),
  ...(WAN_ERRORS.has(w.historicalError)?{historicalError:w.historicalError}:{})};
}
function lineStatus(l){
 if(l===undefined)return null;
 if(!l||!LINE_PHASES.has(l.phase)||!int(l.http,0,599)||!int(l.attempts,0,1000)||!int(l.transportError,0,4294967295)||!int(l.tlsError,-2147483648,2147483647)||!int(l.tlsFlags,-2147483648,2147483647)||!int(l.socketError,-2147483648,2147483647)||typeof l.configured!=='boolean'||typeof l.networkReady!=='boolean'||typeof l.clockReady!=='boolean'||typeof l.pending!=='boolean')fail('invalid LINE diagnostics');
 const out={phase:l.phase,http:l.http,attempts:l.attempts,transportError:l.transportError,tlsError:l.tlsError,tlsFlags:l.tlsFlags,socketError:l.socketError,configured:l.configured,networkReady:l.networkReady,clockReady:l.clockReady,pending:l.pending};
 if(typeof l.eventId==='string'&&/^[a-zA-Z0-9:_-]{8,96}$/.test(l.eventId))out.eventId=l.eventId;
 return out;
}
function normalizeGeo(g){
 if(!g||typeof g!=='object')return null;
 const out={};
 if(typeof g.roadName==='string'){
  const clean=g.roadName.replace(/[\r\n\t<>]/g,' ').trim().slice(0,64);
  if(clean)out.roadName=clean;
 }
 if(typeof g.lat==='number'&&Number.isFinite(g.lat)&&g.lat>=-90&&g.lat<=90)out.lat=+g.lat.toFixed(6);
 if(typeof g.lng==='number'&&Number.isFinite(g.lng)&&g.lng>=-180&&g.lng<=180)out.lng=+g.lng.toFixed(6);
 return Object.keys(out).length?out:null;
}
function formatTaiwanClock(ms){
 if(!Number.isFinite(ms))return '—';
 const d=new Date(ms+8*3600000);
 const pad=n=>String(n).padStart(2,'0');
 return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}
const TW_ROADS=[
 {name:'國道 1 號 台北重慶北路交流道附近',lat:25.0835,lng:121.5128},
 {name:'國道 1 號 桃園南崁交流道附近',lat:25.0391,lng:121.2986},
 {name:'國道 1 號 新竹光復路交流道附近',lat:24.7975,lng:121.0082},
 {name:'國道 1 號 台中交流道（臺灣大道）附近',lat:24.1788,lng:120.6352},
 {name:'國道 3 號 霧峰交流道附近',lat:24.0605,lng:120.6845},
 {name:'台 74 線 崇德匝道附近',lat:24.1972,lng:120.6865},
 {name:'國道 1 號 彰化交流道附近',lat:24.0668,lng:120.5204},
 {name:'國道 1 號 嘉義交流道附近',lat:23.4961,lng:120.4152},
 {name:'國道 1 號 台南永康交流道附近',lat:23.0448,lng:120.2543},
 {name:'國道 1 號 高雄岡山交流道附近',lat:22.7931,lng:120.3264},
 {name:'國道 1 號 高雄中正交流道附近',lat:22.6284,lng:120.3358},
 {name:'國道 5 號 宜蘭交流道附近',lat:24.7568,lng:121.7736},
];
function fallbackRoadName(lat,lng){
 let best=null,bestD=Infinity;
 for(const r of TW_ROADS){
  const d=Math.hypot(lat-r.lat,lng-r.lng);
  if(d<bestD){bestD=d;best=r;}
 }
 if(best&&bestD<=0.45)return best.name;
 return '目前行駛路段附近';
}
function formatNominatimRoad(addr){
 if(!addr||typeof addr!=='object')return '';
 const city=addr.city||addr.county||'';
 const dist=addr.suburb||addr.town||addr.city_district||addr.district||'';
 const road=addr.road||addr.highway||addr.pedestrian||addr.neighbourhood||'';
 const prefix=(city&&dist&&!dist.includes(city))?`${city}${dist}`:(city||dist);
 if(prefix&&road)return `${prefix} ${road}附近`;
 if(road)return `${road}附近`;
 if(prefix)return `${prefix}周邊道路`;
 return '';
}
function validateReport(p,id,cfg,now){
 if(!p||(p.v!==1&&p.v!==2)||p.deviceId!==id||!BOOT.test(p.bootId)||!int(p.sessionGeneration,1)||!int(p.seq,1)||!int(p.sentUptimeMs)||typeof p.firmware!=='string'||p.firmware.length>48||p.simulation!==!!cfg.simulation||!Array.isArray(p.events)||p.events.length>8)fail('invalid report envelope');
 p.config=normalizeConfig(p.config);
 const effAlarmDeg=p.config?.alarmDeg??ALARM_THRESHOLD_DEG;
 p.sample=sample(p.sample,p.sentUptimeMs,effAlarmDeg);
 if(p.sensors!==undefined){
  if(!Array.isArray(p.sensors)||p.sensors.length<1||p.sensors.length>4)fail('invalid sensors array');
  p.sensors=p.sensors.map((x,idx)=>{
   const parsed=sample(x,p.sentUptimeMs,effAlarmDeg);
   if(parsed.sensorId===undefined){parsed.sensorId=idx+1;parsed.sensorName=sensorLabel(idx+1);}
   return parsed;
  });
 }
 p.wan=wanStatus(p.wan);p.line=lineStatus(p.line);
 p.geo=normalizeGeo(p.geo);
 p.events=p.events.map(e=>{
  if(!e||!BOOT.test(e.bootId)||!int(e.seq,1)||!int(e.uptimeMs)||!TYPES.has(e.type)||!(e.epochMs===null||int(e.epochMs,1735689600000,now+300000)))fail('invalid event');
  if(e.bootId===p.bootId&&e.uptimeMs>p.sentUptimeMs)fail('future uptime');
  const recorded=normalizeConfig(e.config);
  e.sample=sample(e.sample,e.uptimeMs,recorded?.alarmDeg??effAlarmDeg);
  if(e.type==='alarm'&&(!e.sample.valid||!e.sample.calibrated||e.sample.state!=='alarm'))fail('invalid alarm');
  if(e.type==='calibration'&&(!e.sample.valid||!e.sample.calibrated))fail('invalid calibration');
  const out={bootId:e.bootId,seq:e.seq,type:e.type,uptimeMs:e.uptimeMs,epochMs:e.epochMs,sample:e.sample};
  const sid=e.sensorId!==undefined?e.sensorId:e.sample.sensorId;
  if(sid!==undefined){
   if(!int(sid,0,4))fail('invalid event sensorId');
   out.sensorId=sid;
   out.sensorName=typeof e.sensorName==='string'&&e.sensorName.length<=32?e.sensorName:sensorLabel(sid);
  }
  if(typeof e.locationLabel==='string'&&e.locationLabel.trim().length<=16)out.locationLabel=e.locationLabel.trim();
  if(typeof e.lineEventId==='string'&&/^[a-zA-Z0-9:_-]{8,96}$/.test(e.lineEventId))out.lineEventId=e.lineEventId;
  if(recorded||p.config)out.config=recorded||p.config;
  const eg=normalizeGeo(e.geo||p.geo);
  if(eg)out.geo=eg;
  return out;
 });
 const unique=new Map();
 for(const e of p.events){const key=eventId(id,e),prior=unique.get(key);if(prior&&JSON.stringify(prior)!==JSON.stringify(e))fail('event identity conflict',409);unique.set(key,e);}
 p.events=[...unique.values()];
 return p;
}
const stmt=(db,sql,...args)=>db.prepare(sql).bind(...args);
const all=async(db,sql,...args)=>(await stmt(db,sql,...args).all()).results;
const first=(db,sql,...args)=>stmt(db,sql,...args).first();
const ackTableReady=new WeakSet();
async function ensureAckTable(db){
 if(!db||ackTableReady.has(db))return;
 try{
  await stmt(db,"CREATE TABLE IF NOT EXISTS event_acks (event_id TEXT PRIMARY KEY, device_id TEXT NOT NULL, sensor_id INTEGER, ack_by TEXT NOT NULL, ack_ms INTEGER NOT NULL, source TEXT NOT NULL DEFAULT 'line_postback')").run();
  await stmt(db,"CREATE TABLE IF NOT EXISTS pending_acks (line_event_id TEXT PRIMARY KEY, device_id TEXT NOT NULL, sensor_id INTEGER, ack_by TEXT NOT NULL, ack_ms INTEGER NOT NULL, source TEXT NOT NULL DEFAULT 'line_postback')").run();
  ackTableReady.add(db);
 }catch{}
}
function maskUserId(uid){
 if(typeof uid!=='string'||uid.length<10)return uid?'已授權人員':null;
 return `${uid.slice(0,5)}…${uid.slice(-4)}`;
}
export function normalizeLineDeliveryState(lineState,detail,eventType,owner='backend'){
 const notifiable=eventType==='alarm'||eventType==='test_notification';
 if(!lineState){
  if(!notifiable)return 'none';
  return owner==='device'?'device_owned':'waiting';
 }
 if(lineState==='accepted')return 'accepted';
 if(lineState==='simulation_skipped')return 'simulation_skipped';
 if(lineState==='unknown'||(lineState==='retry'&&detail==='timeout_unknown'))return 'unknown';
 if(lineState==='expired')return 'expired';
 if(lineState==='failed')return 'failed';
 if(lineState==='not_configured')return 'not_configured';
 if(lineState==='retry')return 'retrying';
 if(lineState==='device_owned')return 'device_owned';
 if(lineState==='pending'||lineState==='sending')return 'waiting';
 return 'unknown';
}
export async function computeLineSignature(rawBytes,secret){
 const enc=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=new Uint8Array(await crypto.subtle.sign('HMAC',key,rawBytes));
 let bin='';for(const b of sig)bin+=String.fromCharCode(b);
 return btoa(bin);
}
export async function verifyLineSignature(rawBytes,signatureHeader,secret){
 if(!secret||typeof signatureHeader!=='string'||!signatureHeader)return false;
 const expected=await computeLineSignature(rawBytes,secret);
 return same(expected,signatureHeader.trim());
}
function buildLinePushMessage(cfg,row,event,nowMs){
 const sid=event.sensorId??event.sample?.sensorId;
 const sName=sid?(event.sensorName||sensorLabel(sid)):'系統';
 const defaultLoc=sid===1?'前左':sid===2?'後右':'';
 const loc=event.locationLabel||event.sample?.locationLabel||defaultLoc;
 const posText=sid&&loc?`${sName.replace('感知器','')}・${loc}`:sid?sName:'系統測試';
 const isTest=row.type==='test_notification';
 const delayed=!!(row.historical||nowMs-row.received_ms>60000);
 const deltaText=event.sample?.delta===null||event.sample?.delta===undefined?'未知':`${event.sample.delta>0?'+':''}${Number(event.sample.delta).toFixed(1)}°`;
 const roadName=event.geo?.roadName||'';
 const hasCoords=typeof event.geo?.lat==='number'&&typeof event.geo?.lng==='number';
 const clockStr=formatTaiwanClock(row.received_ms||nowMs);
 const headerTitle=isTest?'LINE 通知測試':`束帶鬆脫｜${posText}`;
 const altText=isTest?`CargoAlert｜${cfg.name||cfg.id} 通知測試`:`束帶鬆脫｜${posText} ${deltaText}${roadName?`｜${roadName}`:''}`;
 const postbackData=`action=ack&eventId=${encodeURIComponent(row.event_id)}${sid?`&sensorId=${sid}`:''}`;
 const displayText=isTest?'我已收到測試通知':`我已收到【${posText}】警報`;
 const thrDeg=Number(event.config?.alarmDeg??ALARM_THRESHOLD_DEG);
 const bodyRows=[
  {type:'text',text:`車輛：${cfg.name||cfg.id}`,size:'sm',color:'#181c20',wrap:true},
  ...(isTest?[{type:'text',text:'狀態：遠端連線測試正常',size:'sm',weight:'bold',color:'#1e5aa8'}]:[{type:'text',text:`偏移：${deltaText}（門檻 ${thrDeg.toFixed(1)}°）`,size:'md',weight:'bold',color:'#c81e1e'}]),
  {type:'text',text:`時間：${clockStr}`,size:'sm',color:'#525b66'},
  ...(roadName?[{type:'text',text:`路段：${roadName}`,size:'sm',color:'#181c20',wrap:true}]:[]),
  ...(delayed?[{type:'text',text:'※ 延遲補傳紀錄',size:'xs',color:'#b45309'}]:[]),
 ];
 const footerBtns=[
  {type:'button',style:'primary',height:'sm',color:isTest?'#1e5aa8':'#c81e1e',action:{type:'postback',label:'我已收到',data:postbackData,displayText}},
  ...(hasCoords?[{type:'button',style:'secondary',height:'sm',margin:'sm',action:{type:'uri',label:'查看事發路段地圖',uri:`https://www.google.com/maps?q=${event.geo.lat},${event.geo.lng}`}}]:[]),
 ];
 return {
  type:'flex',
  altText:altText.slice(0,400),
  contents:{
   type:'bubble',
   size:'kilo',
   header:{
    type:'box',layout:'vertical',backgroundColor:isTest?'#1e5aa8':'#c81e1e',paddingAll:'12px',
    contents:[
     {type:'text',text:headerTitle,color:'#ffffff',weight:'bold',size:'md',wrap:true}
    ]
   },
   body:{
    type:'box',layout:'vertical',spacing:'xs',paddingAll:'12px',
    contents:bodyRows
   },
   footer:{
    type:'box',layout:'vertical',paddingAll:'10px',
    contents:footerBtns
   }
  }
 };
}
function eventId(id,e){return `${id}:${e.bootId}:${e.seq}`;}
function csvCell(v){let s=v===null||v===undefined?'':String(v);if(typeof v==='string'&&/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
export async function dispatch(env,{now=()=>Date.now(),fetcher=fetch}={},onlyDevice){
 if(!env.DB)return {processed:0};let processed=0;
 const rows=await all(env.DB,`SELECT o.*,e.type,e.payload,e.historical,e.uptime_ms,e.received_ms FROM outbox o JOIN events e ON e.id=o.event_id WHERE o.state IN ('pending','retry','not_configured','sending') AND o.next_ms<=? AND o.lease_ms<=? ${onlyDevice?'AND o.device_id=?':''} ORDER BY o.next_ms,e.received_ms LIMIT 1`,now(),now(),...(onlyDevice?[onlyDevice]:[]));
 for(const row of rows){
  const cfg=configs(env).find(x=>x.id===row.device_id);
  if(!cfg)continue;
  if(cfg.notificationOwner==='device'){await stmt(env.DB,"UPDATE outbox SET state='device_owned',detail='device owns LINE; phone receipt unknown' WHERE event_id=?",row.event_id).run();continue;}
  if(cfg.simulation){await stmt(env.DB,"UPDATE outbox SET state='simulation_skipped',detail='test device; no LINE call' WHERE event_id=?",row.event_id).run();continue;}
  if(row.attempts>=5){await stmt(env.DB,"UPDATE outbox SET state='failed',detail='maximum notification attempts reached' WHERE event_id=? AND lease_ms<=? AND attempts>=5 AND state IN ('pending','retry','not_configured','sending')",row.event_id,now()).run();continue;}
  if(now()-row.received_ms>600000){await stmt(env.DB,"UPDATE outbox SET state=?,detail=? WHERE event_id=?",row.detail==='timeout_unknown'?'unknown':'expired',row.detail==='timeout_unknown'?'timeout_unknown':'notification queue TTL exceeded',row.event_id).run();continue;}
  if(!env.LINE_CHANNEL_ACCESS_TOKEN||!/^U[a-fA-F0-9]{32}$/.test(cfg.lineTo||'')){
   await stmt(env.DB,"UPDATE outbox SET state='not_configured',detail='backend LINE settings required',next_ms=? WHERE event_id=?",now()+15000,row.event_id).run();continue;
  }
  const lease=await stmt(env.DB,"UPDATE outbox SET state='sending',lease_ms=?,attempts=attempts+1 WHERE event_id=? AND lease_ms<=? AND attempts<5 AND state IN ('pending','retry','not_configured','sending') RETURNING attempts",now()+60000,row.event_id,now()).first();
  if(!lease)continue;processed++;
  let code=0,accepted=false,retry=false,outcomeUnknown=false;
  try{
   const event=JSON.parse(row.payload);
   const flexMsg=buildLinePushMessage(cfg,row,event,now());
   const r=await fetcher('https://api.line.me/v2/bot/message/push',{method:'POST',headers:{Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN,'Content-Type':'application/json','X-Line-Retry-Key':row.retry_key},body:JSON.stringify({to:cfg.lineTo,messages:[flexMsg]}),redirect:'error',signal:AbortSignal.timeout(8000)});
   code=r.status;
   const hasAcceptedHdr=!!r.headers.get('x-line-accepted-request-id');
   accepted=code===200||(code===409&&hasAcceptedHdr);
   if(code===409&&!hasAcceptedHdr){outcomeUnknown=true;retry=false;}
   else retry=code===429||code>=500;
   await r.body?.cancel();
  }catch{outcomeUnknown=true;retry=true;}
  const state=accepted?'accepted':outcomeUnknown?(retry&&lease.attempts<5?'retry':'unknown'):retry&&lease.attempts<5?'retry':'failed';
  const detail=accepted?'LINE API accepted; human acknowledgement pending':outcomeUnknown?(code===409?'retry_key_unconfirmed':'timeout_unknown'):state==='retry'?'transport/server retry scheduled':'request rejected; check backend settings';
  await stmt(env.DB,'UPDATE outbox SET state=?,http=?,accepted_ms=?,lease_ms=0,next_ms=?,detail=? WHERE event_id=?',state,code,accepted?now():null,now()+Math.min(300000,5000*2**(lease.attempts-1)),detail,row.event_id).run();
 }
 return {processed};
}
async function handleLineWebhook(request,env,now){
 if(request.method!=='POST')fail('method not allowed',405);
 if(!env.DB)fail('storage unavailable',503);
 if(!env.LINE_CHANNEL_SECRET)fail('LINE webhook secret not configured',503);
 const reader=request.body?.getReader();if(!reader)fail('body required');
 let n=0,parts=[];
 for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>MAX_BYTES*2){await reader.cancel();fail('body too large',413);}parts.push(value);}
 const rawBytes=new Uint8Array(n);let at=0;for(const p of parts){rawBytes.set(p,at);at+=p.length;}
 const sig=request.headers.get('X-Line-Signature')||request.headers.get('x-line-signature')||'';
 if(!await verifyLineSignature(rawBytes,sig,env.LINE_CHANNEL_SECRET))fail('invalid LINE signature',401);
 let parsed;
 try{parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(rawBytes));}catch{fail('invalid JSON',400);}
 await ensureAckTable(env.DB);
 const list=Array.isArray(parsed?.events)?parsed.events:[];
 const allCfgs=configs(env);
 let processed=0,acknowledged=0,duplicates=0,deferredPending=0;
 const rejected={unauthorized:0,sensorMismatch:0,notFound:0,ignored:0};
 const allowedFor=c=>new Set([...(Array.isArray(c.lineAckUserIds)?c.lineAckUserIds:[]),...(c.lineTo?[c.lineTo]:[])].filter(u=>typeof u==='string'&&/^U[a-fA-F0-9]{32}$/.test(u)));
 for(const item of list){
  processed++;
  if(!item||item.type!=='postback'||typeof item.postback?.data!=='string'){rejected.ignored++;continue;}
  const params=new URLSearchParams(item.postback.data);
  if(params.get('action')!=='ack'){rejected.ignored++;continue;}
  const targetEventId=(params.get('eventId')||'').trim();
  const postbackSensorRaw=params.get('sensorId');
  const postbackSensor=postbackSensorRaw!==null&&postbackSensorRaw!==''?Number(postbackSensorRaw):null;
  if(!targetEventId||targetEventId.length>128){rejected.ignored++;continue;}
  const responder=item.source?.userId;
  let ev=await first(env.DB,'SELECT id,device_id,type,payload FROM events WHERE id=?',targetEventId);
  if(!ev)ev=await first(env.DB,"SELECT id,device_id,type,payload FROM events WHERE json_extract(payload,'$.lineEventId')=?",targetEventId);
  if(!ev){
   // 裝置直發模式下 LINE 常早於 /reports 寫入 D1：只要回應者為已授權人員即暫存 pending_acks，待 /reports 抵達自動核銷
   const matchedCfgs=responder?allCfgs.filter(c=>allowedFor(c).has(responder)):[];
   if(!matchedCfgs.length){
    if(responder&&allCfgs.length)rejected.unauthorized++;
    else rejected.notFound++;
    continue;
   }
   const existingPend=await first(env.DB,'SELECT line_event_id FROM pending_acks WHERE line_event_id=?',targetEventId);
   if(existingPend){duplicates++;continue;}
   const targetDeviceId=matchedCfgs.length===1?matchedCfgs[0].id:'*';
   await stmt(env.DB,"INSERT OR IGNORE INTO pending_acks(line_event_id,device_id,sensor_id,ack_by,ack_ms,source) VALUES(?,?,?,?,?,'line_postback')",targetEventId,targetDeviceId,Number.isInteger(postbackSensor)?postbackSensor:null,responder,now()).run();
   deferredPending++;
   continue;
  }
  const cfg=allCfgs.find(x=>x.id===ev.device_id);
  if(!cfg){rejected.unauthorized++;continue;}
  const allowed=allowedFor(cfg);
  if(!responder||!allowed.has(responder)){rejected.unauthorized++;continue;}
  let evPayload=null;try{evPayload=JSON.parse(ev.payload);}catch{}
  const evSensorId=evPayload?.sensorId??evPayload?.sample?.sensorId??null;
  if(postbackSensor!==null&&Number.isInteger(evSensorId)&&postbackSensor!==evSensorId){rejected.sensorMismatch++;continue;}
  const existing=await first(env.DB,'SELECT event_id,ack_ms FROM event_acks WHERE event_id=?',ev.id);
  if(existing){duplicates++;continue;}
  await stmt(env.DB,"INSERT OR IGNORE INTO event_acks(event_id,device_id,sensor_id,ack_by,ack_ms,source) VALUES(?,?,?,?,?,'line_postback')",ev.id,ev.device_id,Number.isInteger(evSensorId)?evSensorId:null,responder,now()).run();
  acknowledged++;
 }
 return json({ok:true,processed,acknowledged,deferredPending,duplicates,rejected});
}
export async function api(request,env,ctx={},deps={}){
 const url=new URL(request.url);
 const cors=corsHeadersFor(request,url);
 if(request.method==='OPTIONS'&&url.pathname.startsWith('/api/')){
  if(cors===null)return json({error:'origin forbidden'},403);
  return new Response(null,{status:204,headers:cors});
 }
 const res=await apiInner(request,env,ctx,deps,url,cors);
 return withCors(res,cors);
}
async function apiInner(request,env,ctx,deps,url,cors){
 const now=deps.now||(()=>Date.now());
 try{
  const path=url.pathname;
  if(path==='/api/v1/line/webhook')return await handleLineWebhook(request,env,now);
  if(cors===null)fail('origin forbidden',403);
  const crossSite=!!(cors&&cors['Access-Control-Allow-Origin']);
  if(path==='/api/v1/health'){
   let storageReady=false;try{storageReady=!!env.DB&&!!await first(env.DB,"SELECT name FROM sqlite_master WHERE type='table' AND name='outbox'");}catch{}
   const list=configs(env),owners=[...new Set(list.map(x=>x.notificationOwner||'backend'))];
   return json({service:'CargoAlert',api:1,dualSensor:true,storageReady,deviceConfigurationReady:list.length>0,webhookConfigured:!!env.LINE_CHANNEL_SECRET,viewSessionSupported:true,notificationOwner:owners.length===1?owners[0]:owners.length?owners.join('+'):'backend'},storageReady?200:503);
  }
  if(!env.DB)fail('storage unavailable',503);
  if(path==='/api/v1/auth/view-session'){
   const isHttps=url.protocol==='https:';
   const clock=now();
   await ensureViewSessionsTable(env.DB);
   if(request.method==='GET'){
    const sess=await resolveCookieSession(request,env,clock);
    if(!sess.valid){
     const hdrs=sess.present?{'Set-Cookie':buildSessionCookie('',0,isHttps,crossSite)}:{};
     return json({authenticated:false,error:'session not found or expired'},401,hdrs);
    }
    const cfg=configs(env).find(x=>x.id===sess.row.device_id&&IDENT.test(x.id));
    if(!cfg){
     await stmt(env.DB,'UPDATE view_sessions SET revoked_ms=? WHERE token_hash=?',clock,sess.row.token_hash).run();
     return json({authenticated:false,error:'device no longer configured'},401,{'Set-Cookie':buildSessionCookie('',0,isHttps,crossSite)});
    }
    await stmt(env.DB,'UPDATE view_sessions SET last_used_ms=? WHERE token_hash=?',clock,sess.row.token_hash).run();
    return json({authenticated:true,deviceId:cfg.id,name:cfg.name||cfg.id,expiresMs:sess.row.expires_ms,readOnly:true});
   }
   if(request.method==='POST'){
    const p=await body(request);
    const id=typeof p?.deviceId==='string'?p.deviceId.trim():'';
    if(!IDENT.test(id))fail('invalid deviceId',400);
    const bearer=/^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(request.headers.get('Authorization')||'')?.[1];
    const viewKey=bearer||(typeof p?.viewKey==='string'?p.viewKey.trim():'');
    if(!/^[A-Za-z0-9_-]{32,128}$/.test(viewKey))fail('unauthorized',401);
    const cfg=configs(env).find(x=>x.id===id&&IDENT.test(x.id));
    if(!cfg||!same(await hashToken(viewKey),cfg.viewHash))fail('unauthorized',401);
    const prevRaw=parseCookie(request,VIEW_SESSION_COOKIE);
    if(prevRaw&&/^[A-Za-z0-9_-]{32,128}$/.test(prevRaw)){
     await stmt(env.DB,'UPDATE view_sessions SET revoked_ms=? WHERE token_hash=? AND revoked_ms IS NULL',clock,await hashToken(prevRaw)).run();
    }
    const rawToken=generateOpaqueToken();
    const tokenHash=await hashToken(rawToken);
    const expiresMs=clock+VIEW_SESSION_TTL_MS;
    await stmt(env.DB,'INSERT INTO view_sessions(token_hash,device_id,created_ms,expires_ms,revoked_ms,last_used_ms) VALUES(?,?,?,?,NULL,?)',tokenHash,id,clock,expiresMs,clock).run();
    return json({ok:true,authenticated:true,deviceId:id,name:cfg.name||id,expiresMs,readOnly:true},200,{'Set-Cookie':buildSessionCookie(rawToken,Math.floor(VIEW_SESSION_TTL_MS/1000),isHttps,crossSite)});
   }
   if(request.method==='DELETE'){
    const raw=parseCookie(request,VIEW_SESSION_COOKIE);
    if(raw&&/^[A-Za-z0-9_-]{32,128}$/.test(raw)){
     await stmt(env.DB,'UPDATE view_sessions SET revoked_ms=? WHERE token_hash=? AND revoked_ms IS NULL',clock,await hashToken(raw)).run();
    }
    return json({ok:true,revoked:true},200,{'Set-Cookie':buildSessionCookie('',0,isHttps,crossSite)});
   }
   fail('method not allowed',405);
  }
  if(path==='/api/v1/geocode'){
   if(request.method!=='GET')fail('method not allowed',405);
   const lat=Number(url.searchParams.get('lat')),lng=Number(url.searchParams.get('lng'));
   if(!Number.isFinite(lat)||!Number.isFinite(lng)||lat<-90||lat>90||lng<-180||lng>180)fail('invalid coordinates',400);
   let roadName='',source='fallback';
   try{
    const fetcher=deps.fetcher||fetch;
    const r=await fetcher(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}&zoom=17&addressdetails=1&accept-language=zh-TW`,{
     headers:{'User-Agent':'CargoAlert-Telemetry/6.0 (Taiwan Capstone Safety Monitor)'},
     signal:AbortSignal.timeout(4000),
    });
    if(r.ok){
     const j=await r.json();
     roadName=formatNominatimRoad(j?.address);
     if(roadName)source='nominatim';
    }
   }catch{}
   if(!roadName)roadName=fallbackRoadName(lat,lng);
   return json({ok:true,roadName,source});
  }
  const route=/^\/api\/v1\/devices\/([a-zA-Z0-9_-]{1,48})\/(session|reports|status|live|limits|events|trend|events\.csv|metrics|dispatch|line-test|recalibrate|commands|command-ack)$/.exec(path);
  if(!route)fail('not found',404);
  const [,id,action]=route,write=['session','reports','dispatch','line-test','limits','recalibrate','command-ack'].includes(action);
  const authKind=(action==='line-test'||action==='limits')?'control':action==='recalibrate'?'recalibrate':write?'write':'read';
  const authResult=await auth(request,env,id,authKind,now());
  const cfg=authResult.cfg;
  if((write&&request.method!=='POST')||(!write&&request.method!=='GET'))fail('method not allowed',405);
  if(action==='live'){
   if(!env.LIVE)fail('polling only',503);
   return await signal(env,id).fetch('https://device.internal/');
  }
  if(action==='limits'||action==='line-test'||action==='recalibrate'||action==='commands'||action==='command-ack')return await remoteCommand(request,env,cfg,id,action,now,deps,ctx);
  if(action==='session'){
   const p=await body(request);if(!p||!BOOT.test(p.bootId)||typeof p.firmware!=='string'||p.firmware.length>48)fail('invalid boot');
   if(p.notificationOwner && p.notificationOwner!==(cfg.notificationOwner||'backend'))fail('notification owner mismatch',409);
   await stmt(env.DB,'INSERT OR IGNORE INTO sessions(device_id,boot_id,created_ms) VALUES(?,?,?)',id,p.bootId,now()).run();
   const s=await first(env.DB,'SELECT generation FROM sessions WHERE device_id=? AND boot_id=?',id,p.bootId);
   const d=await first(env.DB,'SELECT active_gen FROM devices WHERE device_id=?',id);
   if(d&&d.active_gen>s.generation)fail('stale boot session',409);
   await stmt(env.DB,'INSERT INTO devices(device_id,active_gen,boot_id) VALUES(?,?,?) ON CONFLICT(device_id) DO UPDATE SET active_gen=excluded.active_gen,boot_id=excluded.boot_id,seq=-1,snapshot=NULL,received_ms=NULL WHERE excluded.active_gen>devices.active_gen',id,s.generation,p.bootId).run();
   return json({generation:s.generation,notificationOwner:cfg.notificationOwner||'backend'});
  }
  if(action==='reports'){
   const p=validateReport(await body(request),id,cfg,now());
   if(cfg.notificationOwner==='device'&&p.notificationOwner!=='device')fail('notification owner mismatch',409);
   const d=await first(env.DB,'SELECT active_gen,boot_id FROM devices WHERE device_id=?',id);
   if(!d||d.active_gen!==p.sessionGeneration||d.boot_id!==p.bootId)fail('inactive boot session',409);
   const received=now(),age=p.sentUptimeMs-p.sample.uptimeMs;
   const snapshot={...p.sample,sensorCount:p.sensors?p.sensors.length:1,...(p.sensors?{sensors:p.sensors}:{}),...(p.config?{config:p.config}:{}),...(p.geo?{geo:p.geo}:{}),seq:p.seq,bootId:p.bootId,firmware:p.firmware,sampleAgeMs:age,simulation:p.simulation,deviceStats:p.stats||{},networkMode:p.networkMode==='4G'?'4G':p.networkMode==='Wi-Fi'?'Wi-Fi':'unknown',remoteLineTest:p.remoteLineTest===1,notificationOwner:p.notificationOwner||cfg.notificationOwner||'backend',wan:p.wan,line:p.line};
   const identityGuard=p.events.length?'NOT EXISTS (SELECT 1 FROM events WHERE '+p.events.map(()=>'(id=? AND payload<>?)').join(' OR ')+')':'1';
   const guard='EXISTS (SELECT 1 FROM devices WHERE device_id=? AND active_gen=? AND boot_id=?) AND '+identityGuard;
   const guardArgs=[id,p.sessionGeneration,p.bootId,...p.events.flatMap(e=>[eventId(id,e),JSON.stringify(e)])];
   const batch=[stmt(env.DB,'INSERT OR IGNORE INTO reports(device_id,boot_id,seq,received_ms,payload) SELECT ?,?,?,?,? WHERE '+guard,id,p.bootId,p.seq,received,JSON.stringify(snapshot),...guardArgs),stmt(env.DB,'UPDATE devices SET seq=?,snapshot=?,received_ms=? WHERE device_id=? AND active_gen=? AND seq<? AND '+guard,p.seq,JSON.stringify(snapshot),received,id,p.sessionGeneration,p.seq,...guardArgs)];
   for(const e of p.events){
    const key=eventId(id,e),old=await first(env.DB,'SELECT payload FROM events WHERE id=?',key),payload=JSON.stringify(e);
    if(old&&old.payload!==payload)fail('event identity conflict',409);
    const historical=e.bootId!==p.bootId||p.sentUptimeMs-e.uptimeMs>60000;
    batch.push(stmt(env.DB,'INSERT OR IGNORE INTO events(id,device_id,boot_id,seq,type,occurred_epoch_ms,uptime_ms,received_ms,historical,payload) SELECT ?,?,?,?,?,?,?,?,?,? WHERE '+guard,key,id,e.bootId,e.seq,e.type,e.epochMs,e.uptimeMs,received,historical?1:0,payload,...guardArgs));
    if(cfg.notificationOwner!=='device'&&['alarm','test_notification'].includes(e.type)){
     const expired=e.bootId!==p.bootId||p.sentUptimeMs-e.uptimeMs>600000;
     batch.push(stmt(env.DB,'INSERT OR IGNORE INTO outbox(event_id,device_id,retry_key,state,detail) SELECT ?,?,?,?,? FROM events WHERE id=? AND payload=? AND '+guard,key,id,crypto.randomUUID(),expired?'expired':'pending',expired?'historical event older than notification TTL':null,key,payload,...guardArgs));
    }
   }
   await env.DB.batch(batch);
   const active=await first(env.DB,'SELECT active_gen,boot_id FROM devices WHERE device_id=?',id);
   if(!active||active.active_gen!==p.sessionGeneration||active.boot_id!==p.bootId)fail('inactive boot session',409);
   const lineKeyEvents=p.events.filter(e=>e.lineEventId);
   if(lineKeyEvents.length){
    await ensureAckTable(env.DB);
    const allowed=new Set([...(Array.isArray(cfg.lineAckUserIds)?cfg.lineAckUserIds:[]),...(cfg.lineTo?[cfg.lineTo]:[])].filter(u=>typeof u==='string'&&/^U[a-fA-F0-9]{32}$/.test(u)));
    for(const e of lineKeyEvents){
     const pend=await first(env.DB,'SELECT line_event_id,device_id,sensor_id,ack_by,ack_ms,source FROM pending_acks WHERE line_event_id=?',e.lineEventId);
     if(!pend)continue;
     if(pend.device_id!=='*'&&pend.device_id!==id)continue;
     if(!allowed.has(pend.ack_by))continue;
     const evSid=e.sensorId??e.sample?.sensorId??null;
     if(pend.sensor_id!==null&&Number.isInteger(evSid)&&pend.sensor_id!==evSid)continue;
     await stmt(env.DB,'INSERT OR IGNORE INTO event_acks(event_id,device_id,sensor_id,ack_by,ack_ms,source) VALUES(?,?,?,?,?,?)',eventId(id,e),id,Number.isInteger(evSid)?evSid:null,pend.ack_by,pend.ack_ms,pend.source||'line_postback').run();
     await stmt(env.DB,'DELETE FROM pending_acks WHERE line_event_id=?',e.lineEventId).run();
    }
   }
   for(const e of p.events){const stored=await first(env.DB,'SELECT payload FROM events WHERE id=?',eventId(id,e));if(!stored||stored.payload!==JSON.stringify(e))fail('event identity conflict',409);}
   const job=dispatch(env,{now,fetcher:deps.fetcher||fetch},id);
   if(ctx.waitUntil)ctx.waitUntil(job);else await job;
   if(env.LIVE){const notification=publishSignal(env,id);if(ctx.waitUntil)ctx.waitUntil(notification);else await notification;}
   return json({ok:true,ack:p.events.map(e=>({bootId:e.bootId,seq:e.seq})),notificationOwner:cfg.notificationOwner||'backend',command:await pendingCommand(env.DB,id,p.bootId,p.sessionGeneration,now(),cfg.notificationOwner||'backend')});
  }
  if(action==='dispatch')return json(await dispatch(env,{now,fetcher:deps.fetcher||fetch},id));
  if(action==='status'){
   await ensureAckTable(env.DB);
   const d=await first(env.DB,'SELECT * FROM devices WHERE device_id=?',id),s=d?.snapshot?JSON.parse(d.snapshot):null;
   const staleSeconds=Number(env.STALE_SECONDS)||60;
   const stale=!s||now()-d.received_ms>staleSeconds*1000||s.sampleAgeMs+now()-d.received_ms>staleSeconds*1000;
   const owner=cfg.notificationOwner||'backend';
   const latestRows=await all(env.DB,"SELECT e.id,e.type,e.received_ms,e.payload,o.state AS line_state,o.detail AS line_detail,o.http,o.accepted_ms,a.ack_ms,a.ack_by FROM events e LEFT JOIN outbox o ON o.event_id=e.id LEFT JOIN event_acks a ON a.event_id=e.id WHERE e.device_id=? AND e.type IN ('alarm','test_notification') ORDER BY e.received_ms DESC,e.id DESC LIMIT 12",id);
   const latestAckRow=await first(env.DB,'SELECT MAX(ack_ms) AS latest_ack_ms FROM event_acks WHERE device_id=?',id);
   const toAlertSummary=r=>{
    let lp=null;try{lp=JSON.parse(r.payload);}catch{}
    const sid=lp?.sensorId??lp?.sample?.sensorId??null;
    return {
     id:r.id,type:r.type,sensorId:sid,sensorName:lp?.sensorName??lp?.sample?.sensorName??(sid?sensorLabel(sid):null),
     locationLabel:lp?.locationLabel??lp?.sample?.locationLabel??null,receivedMs:r.received_ms,
     lineState:r.line_state,lineDeliveryState:normalizeLineDeliveryState(r.line_state,r.line_detail,r.type,owner),
     http:r.http??null,acceptedMs:r.accepted_ms??null,
     ackState:r.ack_ms?'acknowledged':'unacknowledged',ackMs:r.ack_ms??null,ackBy:maskUserId(r.ack_by)
    };
   };
   const latestLineAlert=latestRows.length?toAlertSummary(latestRows[0]):null;
   const perSensorAlerts=new Map();
   for(const r of latestRows){
    const item=toAlertSummary(r);
    const k=item.sensorId??0;
    if(!perSensorAlerts.has(k))perSensorAlerts.set(k,item);
   }
   const latestLineAlerts=[...perSensorAlerts.values()];
   return json({deviceId:id,name:cfg.name||id,simulation:!!cfg.simulation,snapshot:s,receivedMs:d?.received_ms??null,deviceReportedAt:d?.received_ms??null,deviceDataAgeMs:d?.received_ms==null?null:Math.max(0,now()-d.received_ms),serverMs:now(),staleSeconds,stale,displayState:stale?'stale':s.state,phoneDelivery:'unknown',notificationOwner:owner,latestLineAlert,latestLineAlerts,latestAckMs:latestAckRow?.latest_ack_ms??null,webhookConfigured:!!env.LINE_CHANNEL_SECRET,lineConfigured:!!env.LINE_CHANNEL_ACCESS_TOKEN,remoteControlEnabled:!!controlHash(env,id)&&(owner!=='device'||!!s?.remoteLineTest),recalibrateRequiresControlKey:!!controlHash(env,id),authMode:authResult.authMode,readOnlySession:authResult.authMode==='cookie'});
  }
  if(action==='events'||action==='events.csv'){
   await ensureAckTable(env.DB);
   const limit=Math.min(1000,Math.max(1,Math.trunc(Number(url.searchParams.get('limit')))||100));
   const owner=cfg.notificationOwner||'backend';
   const rawRows=await all(env.DB,'SELECT e.id,e.boot_id,e.seq,e.type,e.occurred_epoch_ms,e.uptime_ms,e.received_ms,e.historical,e.payload,o.state AS line_state,o.detail AS line_detail,o.http,o.attempts,o.accepted_ms,a.ack_ms,a.ack_by FROM events e LEFT JOIN outbox o ON o.event_id=e.id LEFT JOIN event_acks a ON a.event_id=e.id WHERE e.device_id=? ORDER BY e.received_ms DESC,e.id DESC LIMIT ?',id,limit);
   const rows=rawRows.map(r=>{
    const notifiable=r.type==='alarm'||r.type==='test_notification';
    let parsed=null;try{parsed=JSON.parse(r.payload);}catch{}
    return {
     ...r,
     road_name:parsed?.geo?.roadName||'',
     geo_lat:parsed?.geo?.lat??null,
     geo_lng:parsed?.geo?.lng??null,
     line_delivery_state:normalizeLineDeliveryState(r.line_state,r.line_detail,r.type,owner),
     ack_state:notifiable?(r.ack_ms?'acknowledged':'unacknowledged'):'none',
     ack_ms:r.ack_ms??null,
     ack_by:maskUserId(r.ack_by)
    };
   });
   if(action==='events')return json({events:rows,limit,phoneDelivery:'unknown',notificationOwner:owner,webhookConfigured:!!env.LINE_CHANNEL_SECRET});
   const cols=['device_id','simulation','id','sensor_id','sensor_name','type','road_name','occurred_epoch_ms','uptime_ms','received_ms','historical','delta_deg','sensor_valid','calibrated','state','fault','line_state','line_delivery_state','http','attempts','accepted_ms','ack_state','ack_ms'];
   const csvRows=rows.map(r=>{const p=JSON.parse(r.payload),s=p.sample,sid=p.sensorId??s.sensorId??'';return {...r,device_id:id,simulation:!!cfg.simulation,sensor_id:sid,sensor_name:p.sensorName??s.sensorName??(sid!==''?sensorLabel(sid):''),delta_deg:s.delta,sensor_valid:s.valid,calibrated:s.calibrated,state:s.state,fault:s.fault};});
   return new Response('\ufeff'+[cols.map(csvCell).join(','),...csvRows.map(r=>cols.map(c=>csvCell(r[c])).join(','))].join('\r\n'),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="CargoAlert-events.csv"','Cache-Control':'no-store'}});
  }
  if(action==='trend'){
   const rows=await all(env.DB,'SELECT received_ms,payload FROM reports WHERE device_id=? ORDER BY received_ms DESC LIMIT 240',id);
   return json({points:rows.reverse().map(r=>({receivedMs:r.received_ms,...JSON.parse(r.payload)})),limit:240});
  }
  if(action==='metrics'){
   const counts=await all(env.DB,'SELECT state,COUNT(*) AS count FROM outbox WHERE device_id=? GROUP BY state',id);
   const reports=await first(env.DB,'SELECT COUNT(*) AS count FROM reports WHERE device_id=?',id);
   return json({notification:counts,uniqueReports:reports.count,phoneDelivery:'unknown'});
  }
 }catch(e){return json({error:e.status?e.message:'internal error'},e.status||500);}
}

const COMMAND_UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
function controlHash(env,id){try{const x=JSON.parse(env.CARGO_CONTROL_HASHES_JSON||'[]');return Array.isArray(x)?x.find(v=>v.id===id)?.controlHash:undefined;}catch{return undefined;}}
async function expireCommands(db,id,now){
 await stmt(db,"UPDATE remote_commands SET state='expired' WHERE device_id=? AND state='queued' AND expires_ms<=?",id,now).run();
 await stmt(db,"UPDATE remote_commands SET state='cancelled' WHERE device_id=? AND state='queued' AND EXISTS(SELECT 1 FROM devices d WHERE d.device_id=? AND (d.boot_id<>remote_commands.boot_id OR d.active_gen<>remote_commands.session_gen))",id,id).run();
}
async function pendingCommand(db,id,boot,generation,now,notificationOwner='backend'){
 await expireCommands(db,id,now);
 const d=await first(db,'SELECT snapshot FROM devices WHERE device_id=? AND boot_id=? AND active_gen=?',id,boot,generation);
 const s=d?.snapshot?JSON.parse(d.snapshot):null;
 const x=await first(db,"SELECT id,expires_ms,event_id FROM remote_commands WHERE device_id=? AND boot_id=? AND session_gen=? AND state='queued' AND expires_ms>? ORDER BY requested_ms LIMIT 1",id,boot,generation,now);
 if(!x)return null;
 if(x.event_id?.startsWith('cmd:limits:')){
  const [,,a,b]=x.event_id.split(':');
  return {id:x.id,type:'limits',normal10:+a,rough10:+b,ttlMs:Math.min(30000,x.expires_ms-now)};
 }
 if(typeof x.event_id==='string'&&x.event_id.startsWith('cmd:recalibrate:')){
  const target=x.event_id.slice('cmd:recalibrate:'.length)||'all';
  return {id:x.id,type:'recalibrate',target,expiresMs:x.expires_ms};
 }
 if(x.event_id==='cmd:line_test'){
  if(!s?.remoteLineTest)return null;
  return {id:x.id,type:'line_test',expiresMs:x.expires_ms};
 }
 if(notificationOwner==='device'||!s?.remoteLineTest||s.networkMode!=='4G')return null;
 return {id:x.id,type:'line_test',expiresMs:x.expires_ms};
}
async function remoteCommand(request,env,cfg,id,action,now,deps,ctx){
 const clock=now();await expireCommands(env.DB,id,clock);
 if(action==='commands'){
  const rows=await all(env.DB,'SELECT c.id,c.requested_ms,c.expires_ms,c.state,c.event_id,o.state AS line_state,o.http FROM remote_commands c LEFT JOIN outbox o ON o.event_id=c.event_id WHERE c.device_id=? ORDER BY c.requested_ms DESC,c.id DESC LIMIT 10',id);
  const commands=rows.map(r=>{
   const isRecal=typeof r.event_id==='string'&&(r.event_id.startsWith('cmd:recalibrate:')||r.event_id.startsWith('res:recalibrate:'));
   const isDeviceLine=typeof r.event_id==='string'&&(r.event_id==='cmd:line_test'||r.event_id.startsWith('res:line_test:'));
   let type='line_test',target='all',result=null,lineState=r.line_state;
   if(/^(cmd|res):limits:/.test(r.event_id||'')){
    return {...r,type:'limits',result:r.event_id.startsWith('res:')?r.event_id.split(':')[4]:null};
   }
   if(isRecal){
    type='recalibrate';
    const parts=r.event_id.split(':');
    target=parts[2]||'all';
    if(parts[0]==='res')result=parts[3]||null;
   }else if(isDeviceLine){
    type='line_test';
    if(r.event_id.startsWith('res:line_test:')){
     result=r.event_id.split(':')[2]||'OK';
     lineState='device_owned';
    }
   }
   return {...r,line_state:lineState,type,target,result};
  });
  return json({commands,phoneDelivery:'unknown'});
 }
 const p=await body(request);
 if(action==='limits'){
  if(!p||!COMMAND_UUID.test(p.requestId)||!int(p.normal10,10,100)||!int(p.rough10,10,100)||!BOOT.test(p.bootId))fail('invalid limits');
  const d=await first(env.DB,'SELECT * FROM devices WHERE device_id=?',id);
  const s=d?.snapshot?JSON.parse(d.snapshot):null;
  if(!s||d.boot_id!==p.bootId||!s.config?.normal10||!s.config?.rough10||clock-d.received_ms+s.sampleAgeMs>10000||
    s.sensors?.length!==2||s.sensors.some(x=>!x.valid||!x.calibrated||x.state!=='normal'))fail('需要新版韌體及兩側正常的新回報',409);
  const marker='cmd:limits:'+p.normal10+':'+p.rough10;
  await stmt(env.DB,`INSERT OR IGNORE INTO remote_commands(id,device_id,boot_id,session_gen,requested_ms,expires_ms,event_id)
    SELECT ?,device_id,boot_id,active_gen,?,?,? FROM devices WHERE device_id=? AND boot_id=? AND active_gen=? AND seq=?
    AND NOT EXISTS(SELECT 1 FROM remote_commands WHERE device_id=? AND state='queued' AND expires_ms>?)`,
    p.requestId,clock,clock+30000,marker,id,d.boot_id,d.active_gen,d.seq,id,clock).run();
  const row=await first(env.DB,'SELECT * FROM remote_commands WHERE id=? AND device_id=?',p.requestId,id);
  if(!row||row.event_id!==marker||row.boot_id!==d.boot_id||row.session_gen!==d.active_gen)fail('command busy',409);
  return json({id:row.id,state:row.state,expiresMs:row.expires_ms});
 }
 if(action==='recalibrate'){
  const target=p?.target==='1'?'1':p?.target==='2'?'2':'all';
  if(!p||!COMMAND_UUID.test(p.requestId))fail('invalid recalibrate request');
  const old=await first(env.DB,'SELECT * FROM remote_commands WHERE id=? AND device_id=?',p.requestId,id);
  if(old)return json({ok:true,id:old.id,type:'recalibrate',target,state:old.state,expiresMs:old.expires_ms,duplicate:true});
  const d=await first(env.DB,'SELECT * FROM devices WHERE device_id=?',id),s=d?.snapshot?JSON.parse(d.snapshot):null;
  if(!s||clock-d.received_ms>60000||s.sampleAgeMs+clock-d.received_ms>60000)fail('裝置目前離線或資料逾時，禁止遠端重設基準',409);
  const targetSensors=Array.isArray(s.sensors)&&s.sensors.length?(target==='all'?s.sensors:s.sensors.filter(x=>String(x.sensorId)===target)):[s];
  if(targetSensors.some(x=>!x.valid||x.state==='alarm'||x.state==='sensor_error'))fail('目前處於束帶鬆脫警報或感知器異常狀態，禁止遠端歸零，請先安全停車檢查束帶',409);
  const marker=`cmd:recalibrate:${target}`;
  await stmt(env.DB,`INSERT OR IGNORE INTO remote_commands(id,device_id,boot_id,session_gen,requested_ms,expires_ms,event_id)
   SELECT ?,d.device_id,d.boot_id,d.active_gen,?,?,? FROM devices d
   WHERE d.device_id=? AND d.boot_id=? AND d.active_gen=? AND d.received_ms>?
   AND NOT EXISTS(SELECT 1 FROM remote_commands WHERE device_id=? AND state='queued' AND expires_ms>? AND event_id LIKE 'cmd:recalibrate:%')`,
   p.requestId,clock,clock+60000,marker,id,d.boot_id,d.active_gen,clock-60000,id,clock).run();
  const row=await first(env.DB,'SELECT * FROM remote_commands WHERE id=? AND device_id=?',p.requestId,id);
  if(!row)fail('已有進行中的基準重設命令，請稍候再試',429);
  return json({ok:true,id:row.id,type:'recalibrate',target,state:row.state,expiresMs:row.expires_ms,simulation:!!cfg.simulation});
 }
 if(action==='line-test'){
  if(!p||!COMMAND_UUID.test(p.requestId)||Object.keys(p).some(k=>k!=='requestId'))fail('only fixed LINE test is supported');
  const old=await first(env.DB,'SELECT * FROM remote_commands WHERE id=? AND device_id=?',p.requestId,id);
  if(old)return json({ok:true,id:old.id,state:old.state,expiresMs:old.expires_ms,duplicate:true});
  const d=await first(env.DB,'SELECT * FROM devices WHERE device_id=?',id),s=d?.snapshot?JSON.parse(d.snapshot):null;
  if(!s||clock-d.received_ms>60000||s.sampleAgeMs+clock-d.received_ms>60000)fail('device offline or stale; no command queued',409);
  if(!s.remoteLineTest)fail('firmware upgrade required for remote LINE test',409);
  if(cfg.notificationOwner==='device'){
   await stmt(env.DB,`INSERT OR IGNORE INTO remote_commands(id,device_id,boot_id,session_gen,requested_ms,expires_ms,event_id)
    SELECT ?,d.device_id,d.boot_id,d.active_gen,?,?,'cmd:line_test' FROM devices d
    WHERE d.device_id=? AND d.boot_id=? AND d.active_gen=? AND d.received_ms>?
    AND json_extract(d.snapshot,'$.sampleAgeMs')+?-d.received_ms<=60000
    AND json_extract(d.snapshot,'$.remoteLineTest')=1
    AND NOT EXISTS(SELECT 1 FROM remote_commands WHERE device_id=? AND (event_id IS NULL OR event_id LIKE '%line_test%') AND (requested_ms>? OR (state='queued' AND expires_ms>?)))`,
    p.requestId,clock,clock+120000,id,d.boot_id,d.active_gen,clock-60000,clock,id,clock-30000,clock).run();
   const row=await first(env.DB,'SELECT * FROM remote_commands WHERE id=? AND device_id=?',p.requestId,id);
   if(!row)fail('test cooldown or device state changed; retry later',429);
   return json({ok:true,id:row.id,state:row.state,expiresMs:row.expires_ms,simulation:!!cfg.simulation,owner:'device'});
  }
  if(s.networkMode!=='4G')fail('device must report through 4G',409);
  await stmt(env.DB,`INSERT OR IGNORE INTO remote_commands(id,device_id,boot_id,session_gen,requested_ms,expires_ms)
   SELECT ?,d.device_id,d.boot_id,d.active_gen,?,? FROM devices d
   WHERE d.device_id=? AND d.boot_id=? AND d.active_gen=? AND d.received_ms>?
   AND json_extract(d.snapshot,'$.sampleAgeMs')+?-d.received_ms<=60000
   AND json_extract(d.snapshot,'$.networkMode')='4G' AND json_extract(d.snapshot,'$.remoteLineTest')=1
   AND NOT EXISTS(SELECT 1 FROM remote_commands WHERE device_id=? AND (requested_ms>? OR (state='queued' AND expires_ms>?)))`,p.requestId,clock,clock+120000,id,d.boot_id,d.active_gen,clock-60000,clock,id,clock-60000,clock).run();
  const row=await first(env.DB,'SELECT * FROM remote_commands WHERE id=? AND device_id=?',p.requestId,id);
  if(!row)fail('test cooldown or device state changed; retry later',429);
  return json({ok:true,id:row.id,state:row.state,expiresMs:row.expires_ms,simulation:!!cfg.simulation});
 }
 if(!p||!COMMAND_UUID.test(p.id)||!BOOT.test(p.bootId)||!int(p.sessionGeneration,1)||!int(p.uptimeMs))fail('invalid command acknowledgement');
 const command=await first(env.DB,'SELECT * FROM remote_commands WHERE id=? AND device_id=?',p.id,id);
 if(!command)fail('command not found',404);
 if(/^(cmd|res):limits:/.test(command.event_id||'')){
  if(command.boot_id!==p.bootId||command.session_gen!==p.sessionGeneration)fail('inactive boot session',409);
  if(command.state==='executed'||command.state==='failed')return json({ok:true,state:command.state,duplicate:true});
  const result=['OK','BLOCKED','NVS_ERROR'].includes(p.result)?p.result:'FAILED',state=result==='OK'?'executed':'failed';
  const changed=await stmt(env.DB,`UPDATE remote_commands SET state=?,event_id=? WHERE id=? AND state='queued' AND expires_ms>? AND EXISTS(SELECT 1 FROM devices WHERE device_id=? AND boot_id=? AND active_gen=?)`,state,command.event_id.replace('cmd:','res:')+':'+result,p.id,clock,id,p.bootId,p.sessionGeneration).run();
  const latest=await first(env.DB,'SELECT state FROM remote_commands WHERE id=?',p.id);
  if(latest?.state!==state)fail('expired or cancelled',409);
  return json({ok:true,state,result});
 }
 const isRecal=typeof command.event_id==='string'&&(command.event_id.startsWith('cmd:recalibrate:')||command.event_id.startsWith('res:recalibrate:'));
 if(isRecal){
  if(command.state==='executed'||command.state==='failed')return json({ok:true,state:command.state,duplicate:true});
  if(command.state!=='queued'||command.expires_ms<=clock)fail('command expired or cancelled',409);
  const d=await first(env.DB,'SELECT * FROM devices WHERE device_id=?',id);
  if(!d||d.boot_id!==p.bootId||d.active_gen!==p.sessionGeneration||command.boot_id!==p.bootId||command.session_gen!==p.sessionGeneration)fail('inactive boot session',409);
  const target=command.event_id.split(':')[2]||'all';
  const result=typeof p.result==='string'&&/^[A-Za-z0-9_-]{1,16}$/.test(p.result)?p.result:'UNKNOWN';
  const nextState=result==='OK'?'executed':'failed';
  await stmt(env.DB,'UPDATE remote_commands SET state=?,event_id=? WHERE id=? AND device_id=? AND state=\'queued\'',nextState,`res:recalibrate:${target}:${result}`,p.id,id).run();
  return json({ok:true,type:'recalibrate',target,state:nextState,result});
 }
 const isDeviceLine=command.event_id==='cmd:line_test'||(typeof command.event_id==='string'&&command.event_id.startsWith('res:line_test:'));
 if(isDeviceLine){
  if(command.state==='executed'||command.state==='failed')return json({ok:true,state:command.state,duplicate:true});
  if(command.state!=='queued'||command.expires_ms<=clock)fail('command expired or cancelled',409);
  const d=await first(env.DB,'SELECT * FROM devices WHERE device_id=?',id);
  if(!d||d.boot_id!==p.bootId||d.active_gen!==p.sessionGeneration||command.boot_id!==p.bootId||command.session_gen!==p.sessionGeneration)fail('inactive boot session',409);
  const result=typeof p.result==='string'&&/^[A-Za-z0-9_-]{1,16}$/.test(p.result)?p.result:'UNKNOWN';
  const nextState=result==='OK'?'executed':'failed';
  await stmt(env.DB,'UPDATE remote_commands SET state=?,event_id=? WHERE id=? AND device_id=? AND state=\'queued\'',nextState,`res:line_test:${result}`,p.id,id).run();
  return json({ok:true,type:'line_test',state:nextState,result,owner:'device',phoneDelivery:'unknown'});
 }
 if(cfg.notificationOwner==='device')fail('device owns notifications; use local t test',409);
 if(p.networkMode!=='4G')fail('invalid 4G command acknowledgement');
 if(command.state==='executed')return json({ok:true,state:'executed',duplicate:true});
 if(command.state!=='queued'||command.expires_ms<=clock)fail('command expired or cancelled',409);
 const d=await first(env.DB,'SELECT * FROM devices WHERE device_id=?',id),s=d?.snapshot?JSON.parse(d.snapshot):null;
 if(!d||d.boot_id!==p.bootId||d.active_gen!==p.sessionGeneration||command.boot_id!==p.bootId||command.session_gen!==p.sessionGeneration||!s?.remoteLineTest||s.networkMode!=='4G'||p.uptimeMs<s.uptimeMs)fail('inactive boot or non-4G acknowledgement',409);
 const eventId='remote:'+p.id;
 const event={bootId:p.bootId,seq:0,type:'test_notification',uptimeMs:p.uptimeMs,epochMs:null,sample:s,origin:'web-via-4g',commandId:p.id};
 const guard="EXISTS(SELECT 1 FROM remote_commands c JOIN devices d ON d.device_id=c.device_id WHERE c.id=? AND c.device_id=? AND c.state='executed' AND c.expires_ms>? AND d.active_gen=c.session_gen AND d.boot_id=c.boot_id)";
 const args=[p.id,id,clock];
 await env.DB.batch([
  stmt(env.DB,"UPDATE remote_commands SET state='executed',event_id=? WHERE id=? AND device_id=? AND state='queued' AND expires_ms>? AND EXISTS(SELECT 1 FROM devices WHERE device_id=? AND boot_id=? AND active_gen=? AND json_extract(snapshot,'$.networkMode')='4G')",eventId,p.id,id,clock,id,p.bootId,p.sessionGeneration),
  stmt(env.DB,'INSERT OR IGNORE INTO events(id,device_id,boot_id,seq,type,occurred_epoch_ms,uptime_ms,received_ms,historical,payload) SELECT ?,?,?,0,?,NULL,?,?,0,? WHERE '+guard,eventId,id,p.bootId,'test_notification',p.uptimeMs,clock,JSON.stringify(event),...args),
  stmt(env.DB,"INSERT OR IGNORE INTO outbox(event_id,device_id,retry_key) SELECT ?,?,? FROM events WHERE id=? AND "+guard,eventId,id,crypto.randomUUID(),eventId,...args)
 ]);
 const stored=await first(env.DB,'SELECT id FROM events WHERE id=?',eventId);
 if(!stored)fail('command state changed before acknowledgement',409);
 const job=dispatch(env,{now,fetcher:deps.fetcher||fetch},id);if(ctx.waitUntil)ctx.waitUntil(job);else await job;
 return json({ok:true,state:'executed',phoneDelivery:'unknown'});
}
