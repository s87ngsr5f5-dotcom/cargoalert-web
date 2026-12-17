import {dualHold} from './dual-hold.mjs';
const holdClock=dualHold();
import {createRemoteLineControl} from './remote-control.mjs?v=6.5';
import {apiUrl,API_CREDENTIALS} from './api-base.mjs?v=6.5';
import {createCargoModel,initThemeToggle} from './cargo-model.mjs?v=9.2';
import {buildDialGauge,setDialGauge} from './dial-gauge.mjs?v=6.9';
import {scheduleAlarmTonePattern,buildAlarmVoiceText,speakAlarmChinese,stopVoiceSpeech} from './alerts.mjs?v=4.0';
import {DEMO_ROADS,buildMapsUrl,loadSavedRoad,saveRoad,locateNearbyRoad,initWorkspaceTabs} from './road-locator.mjs?v=9.2';
import {
  loadDefaultDevice,
  saveDefaultDevice,
  clearDefaultDevice,
  loadDeviceDirectory,
  upsertDeviceDirectory,
  resolveInitialRemoteDevice,
} from './default-device.mjs?v=9.4';
import {
  statusBadgeText,
  statusLabel,
  formatRelativeAge,
  formatDateYMD,
  formatStrapName,
  formatOverallAlarmLine,
  describeLineDelivery,
  describeHumanAck,
  buildEventOneLiner,
} from './status-model.mjs?v=6.8';

const ROAD_KEY='cargoalert.roadmode.v1';
let roadMode=0;
try{roadMode=localStorage.getItem(ROAD_KEY)==='1'?1:0;}catch{}
let ALARM_THRESHOLD_DEG=roadMode===1?5:3;
const alarmHoldNow=()=>roadMode===1?1200:800;

initThemeToggle('themeToggle');
const remoteTabs=initWorkspaceTabs({
 menuSelector:'#remoteWorkspaceMenu',
 defaultTab:'monitor',
 onSwitch(tabId){
  if(tabId==='fleet')renderFleetBoard();
 },
});
let currentRemoteRoad=loadSavedRoad();
buildDialGauge(document.getElementById('remoteAngleGauge1'), 'remoteDial1', ALARM_THRESHOLD_DEG);
buildDialGauge(document.getElementById('remoteAngleGauge2'), 'remoteDial2', ALARM_THRESHOLD_DEG);

const $=id=>document.getElementById(id);
const TYPES={boot:'重新開機',calibration:'基準歸零',baseline_cleared:'清除基準',sensor_fault:'感知器異常',sensor_recovered:'感知器恢復',alarm:'鬆脫',state_change:'狀態變化',test_notification:'通知測試'};
const WAN_LABELS={idle:'尚未啟動',wifi_connecting:'Wi-Fi 連線中',uart_unconfirmed:'電氣／UART 尚未確認',configuration_error:'連線設定有誤',modem_initializing:'A7670C 初始化中',sim_checking:'檢查 SIM 中',sim_pin_required:'SIM 需要 PIN',sim_puk_required:'SIM 需要 PUK',sim_missing:'未偵測到 SIM',modem_checking:'確認模組型號中',modem_mismatch:'模組型號不符',network_registering:'等待電信網路註冊',not_registered:'尚未註冊行動網路',waiting_ip:'已進入數據模式，等待 PPP IP',connected:'4G 已取得 PPP IP',wifi_fallback:'目前使用 Wi-Fi 備援',retry_wait:'連線失敗，等待重試'};
const WAN_ERRORS={uart_unconfirmed:'需先確認模組供電、共地、TX/RX 與位準設定。',configuration_error:'檢查 CellularConfig.h 的電氣確認旗標及 APN 格式。',uart_no_response:'ESP32 未收到完整 AT 回應；檢查 GPIO16/17、115200 baud、共地與模組供電。',sim_not_ready:'SIM 尚未 READY；檢查 SIM 卡、開通狀態或 PIN。',sim_pin_required:'SIM 要求 PIN；先在手機處理，不要猜 PIN。',sim_puk_required:'SIM 要求 PUK；聯絡電信商處理。',apn_setup_failed:'APN 設定被拒；核對電信商提供的 APN。',pin_policy_failed:'SIM PIN 政策設定失敗。',uart_setup_failed:'UART 腳位或 RX 上拉初始化失敗。',ppp_start_failed:'PPP 啟動失敗；檢查模組韌體及 UART 診斷。',modem_check_failed:'模組型號查詢或註冊檢查失敗。',network_not_registered:'行動網路未註冊；檢查 SIM 開通、涵蓋與天線。',data_call_failed:'數據撥號失敗；核對 APN、資費方案與模組狀態。',ip_timeout:'尚未取得 PPP IP；檢查行動數據方案與撥號結果。',data_path_failed:'已有 IP 但資料通道探測失敗，裝置正在重新撥號。',modem_mismatch:'韌體未確認為 A7670 系列，已停止自動撥號。',network_retry:'連線暫時失敗；查看序列埠 h 診斷和下方狀態。',dns_resolution_failed:'模組已有 IP，但 DNS 名稱解析失敗；查看電信 DNS／資料通道。',tls_handshake_failed:'DNS／TCP 可能已通，但 TLS 交握失敗；檢查時鐘、網路攔截與 ESP-TLS 錯誤碼。',tls_certificate_failed:'TLS 憑證驗證失敗；檢查 NTP 校時、憑證鏈與網路攔截。',https_transport_failed:'HTTPS 傳輸失敗；參考 ESP-TLS、Socket 與 ESP 錯誤碼。'};
const LINE_LABELS={waiting:'待命',sending:'傳送中',retrying:'重試中',accepted:'LINE 已受理',failed:'發送失敗',waiting_network:'等待行動網路',waiting_clock:'等待網路校時',queued:'等待發送',cooling:'冷卻中',invalid_settings:'設定未完成或無效',expired:'事件已逾期'};
const LINE_HINTS={waiting:'尚無待傳事件。只有確認鬆脫才會排入警報通知。',sending:'裝置正在建立 LINE HTTPS 請求。',retrying:'將依重試政策處理；查看 HTTP 狀態與序列埠診斷。',accepted:'LINE Messaging API 已受理請求；是否讀知以人員確認為準。',failed:'檢查 HTTP 狀態、Token 權限、收件者 ID、網路時間與 TLS 錯誤。',waiting_network:'先確認行動網路 4G 狀態及 PPP IP。',waiting_clock:'等候 NTP 網路校時；TLS 需正確時間。',queued:'鬆脫已確認，通知已排入佇列。',cooling:'通知受冷卻時間限制，避免重複訊息。',invalid_settings:'請檢查 Token／收件者設定。',expired:'此事件超出保留期限，沒有補發。'};

let token='',device='',authMode='none',rememberExpiresMs=null,timer=null,snapshot=null,events=[],demoEvents=[],generation=0,lastResponseAt=0,lastServerMs=0,connectionFailed=false,polling=false;
let lastReceivedMs=null,lastSeq=null,lastBootId=null,lastAckMs=null,lastLatestAlertAckMs=null,lastFullSyncAt=0,notificationOwner='backend';
let soundEnabled=false,voiceEnabled=false,audioContext=null,alarmAudibleActive=false,alarmMuted=false,alarmKey='',alarmEpisodeSeq=0;
let demoMode=false,demoStale=false,demoTrend=[];
let recalPending=null,recalPollTimer=null;
let backendReady=false,staticHost=false,switchingDevice=false;
let lastKnownRemote=[null,null];
const unresolvedAlarms=new Map();
const SESSION_KEY='cargoalert-view-session-v1';
let defaultDevice=loadDefaultDevice();
let deviceDirectory=loadDeviceDirectory();

const hasRemoteAuth=()=>!!(device&&(token||authMode==='cookie'));
const isCurrentDefault=()=>!!(device&&defaultDevice&&defaultDevice.id===device);
function rememberDeviceInDirectory(id,name){
 if(!id)return;
 deviceDirectory=upsertDeviceDirectory({id,name:name||id});
 if(defaultDevice&&defaultDevice.id===id&&name&&name!==defaultDevice.name){
  defaultDevice=saveDefaultDevice({id,name});
 }
}
function upsertRealFleetEntry({id,name,token:itemToken,statusData=null}){
 if(!id||!itemToken)return;
 const idx=realFleet.findIndex(x=>x.id===id);
 const prev=idx>=0?realFleet[idx]:null;
 const entry={id,name:name||prev?.name||id,token:itemToken,statusData:statusData||prev?.statusData||null,error:''};
 if(idx>=0)realFleet[idx]=entry;else realFleet.push(entry);
 saveRealFleet();
}
function saveSession(){try{if(device&&token)sessionStorage.setItem(SESSION_KEY,JSON.stringify({device,token}));}catch{}}
function forgetSession(){try{sessionStorage.removeItem(SESSION_KEY);}catch{}}
function renderAuthUi(){
 const bar=$('rememberedDeviceBar'),form=$('remoteLogin');
 const authed=hasRemoteAuth();
 const isDef=isCurrentDefault();
 const defBadge=$('remoteDefaultBadge');
 if(defBadge)defBadge.hidden=demoMode||!authed||!isDef;
 if(bar){
  bar.hidden=!authed;
  if(authed){
   const label=snapshot?.name?`${snapshot.name}（${device}）`:device;
   if($('rememberedDeviceTitle'))$('rememberedDeviceTitle').textContent=`目前查看裝置：${label}${isDef?'（預設裝置）':''}`;
   if($('rememberedDeviceInfo')){
    const promptDefault=!defaultDevice?' · 首次連線可按「設為預設裝置」，之後開頁直接顯示這台':'';
    if(authMode==='cookie'){
     const expText=rememberExpiresMs?`有效期至 ${formatDateYMD(rememberExpiresMs)}`:'最長 30 天';
     $('rememberedDeviceInfo').textContent=`已記住此裝置（唯讀登入，${expText}，不含控制權限）${promptDefault}`;
    }else{
     $('rememberedDeviceInfo').textContent=`本次分頁登入（臨時查看，不改動預設裝置）${promptDefault}`;
    }
   }
  }
 }
 const setDefBtn=$('setDefaultDeviceBtn');
 if(setDefBtn){
  setDefBtn.hidden=!authed||demoMode;
  setDefBtn.disabled=!authed||isDef||staticHost;
  setDefBtn.textContent=isDef?'已為預設裝置':'設為預設裝置';
 }
 if(form){
  form.hidden=staticHost||(authed&&!switchingDevice);
 }
 if($('remoteLogout'))$('remoteLogout').disabled=!authed;
}
const control=createRemoteLineControl({context:()=>({token:demoMode?'':token,authMode:demoMode?'none':authMode,device:demoMode?'':device,snapshot:demoMode||connectionFailed?null:snapshot,lastResponseAt}),get});
const time=x=>Number.isFinite(x)?new Date(x).toLocaleString('zh-TW',{hour12:false}):'尚無紀錄';
const uptime=x=>Number.isFinite(x)?`開機後 ${(x/1000).toFixed(1)} 秒`:'未知';

let cargoModel=null;
function syncLocationBadges(){
 if(!cargoModel)return;
 const b1=$('sensorLocBadge1'),b2=$('sensorLocBadge2');
 if(b1)b1.textContent=cargoModel.formatLocation(1);
 if(b2)b2.textContent=cargoModel.formatLocation(2);
}

[1,2].forEach(n=>{
 const card=$(`sensorCard${n}`);
 const focus=()=>{
  remoteTabs.activate('monitor');
  $(`pickSensor${n}`)?.click();
  const truckBox=$('cargoModelSection');
  if(truckBox){
   truckBox.scrollIntoView({behavior:'smooth',block:'nearest'});
   truckBox.classList.add('cargo-focus-flash');
   setTimeout(()=>truckBox.classList.remove('cargo-focus-flash'),900);
  }
 };
 card?.addEventListener('click',focus);
 card?.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();focus();}});
});

function renderNearbyRoadUi(){
 const input=$('remoteRoadInput'),st=$('remoteRoadStatus');
 if(input&&input.value!==currentRemoteRoad.roadName)input.value=currentRemoteRoad.roadName||'';
 if(st){
  st.textContent=currentRemoteRoad.roadName
   ?`記錄路段：${currentRemoteRoad.roadName}`
   :'鬆脫事件自動附帶附近路名。';
 }
}
if($('remoteRoadPreset')){
 for(const r of DEMO_ROADS){
  const opt=document.createElement('option');
  opt.value=r.roadName;opt.textContent=r.roadName;
  $('remoteRoadPreset').append(opt);
 }
 $('remoteRoadPreset').addEventListener('change',e=>{
  const val=e.target.value;if(!val)return;
  const hit=DEMO_ROADS.find(r=>r.roadName===val);
  currentRemoteRoad={roadName:val,lat:hit?.lat??null,lng:hit?.lng??null,source:'preset'};
  if(!demoMode)saveRoad(currentRemoteRoad);
  if(demoMode){
   const cur=demoFleet.find(v=>v.id===activeDemoTruckId);
   if(cur){cur.roadName=val;cur.lat=currentRemoteRoad.lat;cur.lng=currentRemoteRoad.lng;renderFleetBoard();}
  }
  renderNearbyRoadUi();
 });
}
$('remoteRoadInput')?.addEventListener('input',e=>{
 const val=e.target.value.trim().slice(0,64);
 currentRemoteRoad={roadName:val,lat:null,lng:null,source:val?'manual':'none'};
 if(!demoMode)saveRoad(currentRemoteRoad);
 if(demoMode){
  const cur=demoFleet.find(v=>v.id===activeDemoTruckId);
  if(cur){cur.roadName=val||DEMO_ROADS[0].roadName;renderFleetBoard();}
 }
 renderNearbyRoadUi();
});
$('remoteLocateRoadBtn')?.addEventListener('click',async()=>{
 const btn=$('remoteLocateRoadBtn'),st=$('remoteRoadStatus');
 if(btn)btn.disabled=true;
 if(st)st.textContent='正在取得定位並轉換為附近路名…';
 try{
  currentRemoteRoad=await locateNearbyRoad({allowWorkerApi:!staticHost});
  renderNearbyRoadUi();
 }catch(err){
  if(st)st.textContent=err?.message||'無法取得定位，請直接快選或輸入附近路名。';
 }finally{
  if(btn)btn.disabled=false;
 }
});
renderNearbyRoadUi();

cargoModel=createCargoModel({
 containerId:'cargoModelSection',
 onChange(){
  if(!cargoModel)return;
  syncLocationBadges();
  for(const [id,info] of unresolvedAlarms.entries())info.loc=cargoModel.formatLocation(id);
  renderEvents(activeEvents());
  state();
 },
 onSelectSensor(id){
  $('sensorCard1')?.classList.toggle('is-highlighted',id===1);
  $('sensorCard2')?.classList.toggle('is-highlighted',id===2);
 },
});
syncLocationBadges();

function activeEvents(){return demoMode?demoEvents:events;}
function sensorNameOf(id){return id===1?'一號感知器':id===2?'二號感知器':'全部感知器';}

function extractDualSensors(snap){
 if(!snap)return [null,null];
 if(Array.isArray(snap.sensors)&&snap.sensors.length){
  const s1=snap.sensors.find(x=>x.sensorId===1)||snap.sensors[0]||null;
  const s2=snap.sensors.find(x=>x.sensorId===2)||snap.sensors[1]||null;
  return [s1,s2];
 }
 return [{...snap,sensorId:snap.sensorId||1,sensorName:snap.sensorName||'一號感知器'},null];
}

function playAlarmBeep(mask=1){
 if(!soundEnabled)return;
 try{
  const AudioCtx=window.AudioContext||window.webkitAudioContext;
  audioContext??=new AudioCtx();
  if(audioContext.state==='suspended')audioContext.resume();
  scheduleAlarmTonePattern(audioContext,mask);
 }catch{}
}

function effectiveDeliveryState(ev){
 if(ev.line_delivery_state)return ev.line_delivery_state;
 if(ev.line_state==='accepted')return 'accepted';
 if(ev.line_state==='simulation_skipped')return 'simulation_skipped';
 if(ev.line_state==='unknown'||(ev.line_state==='retry'&&ev.line_detail==='timeout_unknown'))return 'unknown';
 if(ev.line_state==='failed'||ev.line_state==='expired')return 'failed';
 if(ev.line_state==='device_owned')return 'device_owned';
 if(ev.line_state==='pending'||ev.line_state==='sending'||ev.line_state==='not_configured'||ev.line_state==='retry')return 'waiting';
 if(ev.type==='alarm'||ev.type==='test_notification')return notificationOwner==='device'?'device_owned':'waiting';
 return 'none';
}

function effectiveAckState(ev){
 if(ev.ack_state)return ev.ack_state;
 if(ev.ack_ms)return 'acknowledged';
 if(ev.type==='alarm'||ev.type==='test_notification')return 'unacknowledged';
 return 'none';
}

function syncUnresolvedRemoteAlarms(s1,s2,stale,receivedMs){
 const check=(id,s)=>{
  if(!s)return;
  // 即使首次載入或重整即 stale/connectionFailed，也必須由最後一份 snapshot.sensors 回填未解除鬆脫，絕不洗白！
  if(s.valid&&s.calibrated&&s.state==='alarm'){
   const prev=unresolvedAlarms.get(id);
   if(!prev){
    alarmEpisodeSeq++;
    unresolvedAlarms.set(id,{id,loc:s.locationLabel||cargoModel.formatLocation(id),delta:s.delta,at:receivedMs||Date.now(),episodeId:alarmEpisodeSeq});
   }else if(!stale&&!connectionFailed){
    prev.loc=s.locationLabel||cargoModel.formatLocation(id);
    prev.delta=s.delta;
    prev.at=receivedMs||Date.now();
   }
  }else if(!stale&&!connectionFailed&&s.valid&&s.calibrated&&s.state==='normal'){
   unresolvedAlarms.delete(id);
  }
 };
 check(1,s1);
 check(2,s2);
}

function updateSingleGauge(idx,sensor,stale,receivedMs,nowMs){
 const card=$(`sensorCard${idx}`),pill=$(`sensorState${idx}`),angleEl=$(`sensorAngle${idx}`);
 const svg=$(`remoteAngleGauge${idx}`),label=$(`angleGaugeStatus${idx}`);
 const riskFill=$(`remoteRiskFill${idx}`),riskText=$(`remoteRiskText${idx}`);
 const staleTag=$(`remoteStaleTag${idx}`),lastSeenEl=$(`remoteLastSeen${idx}`);
 const dialPrefix=`remoteDial${idx}`;
 if(!svg)return;

 const setRisk=(deg,active)=>{
  if(!riskFill||!riskText)return;
  if(!active||!Number.isFinite(deg)){riskFill.setAttribute('width','0');riskFill.dataset.level='ok';riskText.textContent='—';return;}
  const mag=Math.abs(deg),pct=Math.min(100,(mag/ALARM_THRESHOLD_DEG)*100);
  riskFill.setAttribute('width',pct.toFixed(1));
  riskFill.dataset.level=mag>=ALARM_THRESHOLD_DEG?'alarm':mag>=ALARM_THRESHOLD_DEG*0.625?'warn':'ok';
  riskText.textContent=`${mag.toFixed(1)}° / ${ALARM_THRESHOLD_DEG}°`;
 };

 if((!stale&&!connectionFailed||!lastKnownRemote[idx-1])&&sensor&&sensor.valid&&sensor.calibrated&&Number.isFinite(sensor.delta)){
  lastKnownRemote[idx-1]={delta:sensor.delta,state:sensor.state,at:receivedMs||nowMs};
 }
 const lk=lastKnownRemote[idx-1];
 const unresolved=unresolvedAlarms.get(idx);

 if(connectionFailed||stale||!sensor){
  const fallbackState=connectionFailed?'offline':stale&&lk?'stale':!snapshot&&!demoMode?'no_data':stale?'stale':'offline';
  if(lk){
   const angleText=`${lk.delta>0?'+':''}${lk.delta.toFixed(1)}°`;
   const visualState=unresolved?'alarm':fallbackState;
   if(card)card.dataset.state=visualState;
   if(pill){
    pill.dataset.state=visualState;
    pill.textContent=unresolved?`${statusBadgeText('alarm')}（${statusBadgeText(fallbackState)}）`:statusBadgeText(fallbackState);
   }
   if(staleTag)staleTag.hidden=false;
   if(angleEl)angleEl.textContent=angleText;
   if(label)label.textContent=unresolved?'未解除警報・最後已知值（非即時）':'最後已知值（非即時，不代表目前正常）';
   if(lastSeenEl)lastSeenEl.textContent=`最後回報：${formatRelativeAge(lk.at,nowMs)}`;
   setDialGauge(svg,dialPrefix,lk.delta,unresolved?'alarm':'offline');
   setRisk(lk.delta,true);
   return;
  }
  if(card)card.dataset.state=fallbackState;
  if(pill){pill.textContent=statusBadgeText(fallbackState);pill.dataset.state=fallbackState;}
  if(staleTag)staleTag.hidden=true;
  if(angleEl)angleEl.textContent='—';
  if(label)label.textContent=fallbackState==='no_data'?'尚未載入裝置回報':fallbackState==='offline'?'雲端或裝置離線':'逾時無新回報';
  if(lastSeenEl)lastSeenEl.textContent='最後回報：尚無資料';
  setDialGauge(svg,dialPrefix,null,'offline');
  setRisk(null,false);
  return;
 }

 if(staleTag)staleTag.hidden=true;
 const st=!sensor.valid?'sensor_error':!sensor.calibrated?'uncalibrated':sensor.state==='warning'?'confirming':(sensor.state||'normal');
 const validAngle=sensor.valid&&sensor.calibrated&&Number.isFinite(sensor.delta);
 const angleText=validAngle?`${sensor.delta>0?'+':''}${sensor.delta.toFixed(1)}°`:'—';

 if(card)card.dataset.state=st;
 if(pill){pill.textContent=statusBadgeText(st);pill.dataset.state=st;}
 if(angleEl)angleEl.textContent=angleText;
 if(lastSeenEl)lastSeenEl.textContent=`最後回報：${formatRelativeAge(receivedMs,nowMs)}`;
 setDialGauge(svg,dialPrefix,validAngle?sensor.delta:null,validAngle?st:'offline');
 setRisk(sensor.delta,validAngle);

 if(!validAngle){
  if(label)label.textContent=st==='sensor_error'?`感知器異常（代碼 ${sensor.fault||1}）`:'尚未歸零，請至出車前安檢執行';
  svg.setAttribute('aria-label',`${sensorNameOf(idx)}無角度資料`);
  return;
 }
 if(label)label.textContent=st==='alarm'?`${formatStrapName(idx,cargoModel.formatLocation(idx))}鬆脫`:st==='confirming'?`超標確認中（${alarmHoldNow()} ms）`:'束帶張力正常';
 svg.setAttribute('aria-label',`${sensorNameOf(idx)} ${angleText}`);
}

function setRecalStage(text,tone='muted'){
 const p=$('remoteRecalStagePill');
 if(p){p.textContent=text;p.dataset.tone=tone;}
}
function setRecalStatus(text,tone=''){
 const el=$('recalStatus');
 if(!el)return;
 el.textContent=text;
 el.dataset.tone=tone;
}

function updateRecalButtonState(){
 const btn=$('remoteRecalBtn'),chk=$('recalConfirmCheck');
 if(!btn||!chk)return;
 if(recalPending){
  btn.disabled=true;
  btn.textContent='等待裝置確認…';
  return;
 }
 btn.textContent=demoMode?'模擬歸零（不控制實機）':'送出遠端歸零命令';
 const stale=demoMode?demoStale:(!snapshot||connectionFailed||snapshot.stale||(Date.now()-lastResponseAt)+snapshot.serverMs-snapshot.receivedMs>(snapshot.staleSeconds||60)*1000);
 const [s1,s2]=extractDualSensors(snapshot?.snapshot);
 const target=$('recalTarget')?.value||'all';
 const targetList=target==='1'?[s1]:target==='2'?[s2]:[s1,s2].filter(Boolean);
 const hasAlarmOrError=unresolvedAlarms.size>0||targetList.some(x=>x&&(!x.valid||x.state==='alarm'||x.state==='sensor_error'));
 const ctrlKey=($('remoteControlKey')?.value||'').trim();
 const hasValidCtrlKey=/^[A-Za-z0-9_-]{32,128}$/.test(ctrlKey);
 const isReadOnlyCookie=!demoMode&&authMode==='cookie'&&!token;

 let blockReason='';
 if(!demoMode&&staticHost)blockReason='雲端暫時無法使用，將自動重試。也可按「立即重連／更新」。';
 else if(!demoMode&&(!snapshot||connectionFailed))blockReason='尚未連接 4G 裝置或目前離線，禁止遠端歸零';
 else if(isReadOnlyCookie&&!hasValidCtrlKey)blockReason='目前為唯讀記住登入，不可執行遠端歸零（請展開進階診斷輸入控制金鑰，或切換為金鑰登入）';
 else if(!demoMode&&snapshot?.recalibrateRequiresControlKey&&!hasValidCtrlKey)blockReason='此裝置歸零需於進階診斷輸入專屬控制金鑰（不記住）';
 else if(stale)blockReason='資料逾時中禁止實機歸零，請等待恢復即時回報';
 else if(hasAlarmOrError)blockReason='目前處於束帶鬆脫警報或感知器異常狀態，禁止歸零；請先安全停車檢查並恢復束帶';
 else if(!chk.checked)blockReason='請先完成「束帶實體已檢查」勾選，再送出歸零命令';

 btn.disabled=!!blockReason;
 if(!recalPending&&blockReason){
  setRecalStatus(blockReason,'');
 }else if(!recalPending&&!blockReason){
  setRecalStatus(demoMode?'模擬就緒（不會呼叫實機控制或發送 LINE）':'就緒，按下後先進入「已排隊」，待 ESP32 回覆才視為確認完成','ok');
 }
}

function renderRemoteRoadUi(){
 $('remoteRoadNormal')?.setAttribute('aria-pressed',String(roadMode===0));
 $('remoteRoadRough')?.setAttribute('aria-pressed',String(roadMode===1));
 if($('remoteRoadBadge'))$('remoteRoadBadge').textContent=`${ALARM_THRESHOLD_DEG.toFixed(1)}° / ${alarmHoldNow()} ms`;
 if($('rMetricLimit1'))$('rMetricLimit1').textContent=`門檻 ±${ALARM_THRESHOLD_DEG}°`;
 if($('rMetricLimit2'))$('rMetricLimit2').textContent=`門檻 ±${ALARM_THRESHOLD_DEG}°`;
 if($('rRiskLimit1'))$('rRiskLimit1').textContent=`門檻 ${ALARM_THRESHOLD_DEG}°`;
 if($('rRiskLimit2'))$('rRiskLimit2').textContent=`門檻 ${ALARM_THRESHOLD_DEG}°`;
}

function renderRemotePreTrip(s1,s2,stale,snap){
 const ok1=!stale&&!connectionFailed&&!!(s1&&s1.valid&&s1.state!=='alarm');
 const ok2=!stale&&!connectionFailed&&!!(s2&&s2.valid&&s2.state!=='alarm');
 const calOk=ok1&&ok2&&s1.calibrated&&s2.calibrated&&s1.state==='normal'&&s2.state==='normal';
 const anyAlarm=unresolvedAlarms.size>0||(!stale&&!connectionFailed&&((s1&&s1.state==='alarm')||(s2&&s2.state==='alarm')));
 const sensorsOk=ok1&&ok2&&calOk&&!anyAlarm;
 const physicalOk=!!$('recalConfirmCheck')?.checked;
 const wanOk=!demoMode&&!stale&&!connectionFailed&&!!snap&&(snap.wan?.state==='connected'||snap.wan?.state==='wifi_fallback'||snap.networkMode==='4G');
 const owner=demoMode?'simulation':notificationOwner;
 const lineReady=!demoMode&&!snapshot?.simulation&&!stale&&!connectionFailed&&!!snapshot&&(
  owner==='device'?!!snap?.line?.configured:(!!snapshot.lineConfigured&&!!snapshot.webhookConfigured)
 );

 const set=(id,tid,ok,tone,txt)=>{if($(id)){$(id).dataset.ok=String(ok);$(id).dataset.tone=tone;}if($(tid))$(tid).textContent=txt;};

 // 1) 感知器自檢
 set('rPtSensors','rPtSensorsText',sensorsOk,
  anyAlarm?'err':sensorsOk?'ok':(!snapshot&&!demoMode)?'muted':(stale||connectionFailed)?'muted':'warn',
  anyAlarm?'鬆脫警報中（禁止出車與歸零）':sensorsOk?`一號（${cargoModel.formatLocation(1)}）與二號（${cargoModel.formatLocation(2)}）正常且已歸零（< ${ALARM_THRESHOLD_DEG}°）`:(!snapshot&&!demoMode)?'尚無資料':(stale||connectionFailed)?'資料逾時／離線（僅顯示最後已知值）':'感知器異常、確認中或尚未歸零');

 // 2) 束帶實體已檢查
 set('rPtPhysical','rPtPhysicalText',physicalOk,physicalOk?'ok':'warn',
  physicalOk?'已人工拉緊束帶並勾選確認':'尚未勾選（感測正常不代表實體束帶已檢查）');

 // 3) 4G 回報
 set('rPtWan','rPtWanText',wanOk,
  demoMode?'muted':wanOk?'ok':(stale||connectionFailed)?'warn':'muted',
  demoMode?(demoStale?'模擬資料逾時（未連 4G）':'免裝置試用（模擬資料，未連 4G）'):wanOk?`${snap.networkMode||'4G'} 即時回報正常`:snapshot?'資料逾時或暫時離線':'尚無裝置回報');

 // 4) LINE 通知
 const lineTxt=demoMode?'展示模式未外送外部通知'
  :!snapshot?'尚未載入裝置設定'
  :snapshot.simulation?'測試裝置未外送外部通知'
  :owner==='device'?(snap?.line?.configured?'裝置直發 LINE 已設定（Webhook 確認以實際回傳為準）':'裝置端 LINE 設定未完成')
  :(snapshot.lineConfigured&&snapshot.webhookConfigured?'雲端代發與 Webhook 驗簽已就緒（是否送達以人員確認為準）':snapshot.lineConfigured?'雲端發送已設定，但 Webhook 密鑰未設定':'後端 LINE 金鑰未完成設定');
 set('rPtLine','rPtLineText',lineReady,
  demoMode?'muted':lineReady?'ok':snapshot?'warn':'muted',
  lineTxt);

 const allFourOk=sensorsOk&&physicalOk&&wanOk&&lineReady&&!demoMode;
 const pill=$('remotePreTripPill');
 if(pill){
  pill.dataset.ready=String(allFourOk);
  pill.textContent=anyAlarm?'▲ 警報中・禁止出車'
   :demoMode?(sensorsOk&&physicalOk?'模擬檢核完成（非實車）':'模擬待檢查')
   :allFourOk?'✓ 四項安檢完成'
   :sensorsOk&&physicalOk?'待確認 4G／LINE 通道'
   :sensorsOk?'感測正常・待實體檢查'
   :'待檢查';
 }
 if($('rPtSummary'))$('rPtSummary').textContent=anyAlarm
  ?'目前有未解除鬆脫警報，禁止出車與遠端歸零，請安全停車檢查實體束帶。'
  :demoMode?'目前為本機展示模式（不呼叫實機控制與外部推播），僅供介面體驗，不代表實車安檢。'
  :allFourOk?`感知器自檢、實體束帶、4G 回報與 LINE 通道均已確認（${roadMode===1?'顛簸山路':'一般道路'} ${ALARM_THRESHOLD_DEG}°/${alarmHoldNow()} ms）`
  :sensorsOk&&!physicalOk?'感知器讀值正常不等於可出車：請實體拉緊束帶並勾選確認。'
  :'需分別確認「感知器自檢」「束帶實體已檢查」「4G 回報」「LINE 通知」四項。';
}

function renderTopSummary(s,stale,nowMs){
 const repStatus=$('summaryReportStatus'),repAge=$('summaryReportAge');
 const freshEl=$('summaryFreshness'),freshHint=$('summaryFreshnessHint');
 const lineDel=$('summaryLineDelivery'),lineAck=$('summaryLineAck');
 const receivedMs=(s?.receivedMs??Math.max(lastKnownRemote[0]?.at||0,lastKnownRemote[1]?.at||0))||null;

 if(!s&&!demoMode){
  if(repStatus)repStatus.textContent='尚無資料';
  if(repAge)repAge.textContent='輸入金鑰或按「免裝置試用」';
  if(freshEl)freshEl.textContent='尚無資料';
  if(freshHint)freshHint.textContent='逾 60 秒無新回報將標示資料逾時';
 }else if(connectionFailed){
  if(repStatus)repStatus.textContent='離線（無法讀取雲端）';
  if(repAge)repAge.textContent=receivedMs?`最後回報 ${formatRelativeAge(receivedMs,nowMs)}`:'尚未成功連線';
  if(freshEl)freshEl.textContent='離線・最後已知值';
  if(freshHint)freshHint.textContent='舊讀值不代表目前正常，自動重試中';
 }else if(stale){
  if(repStatus)repStatus.textContent=demoMode?'模擬資料逾時':'資料逾時';
  if(repAge)repAge.textContent=receivedMs?`最後回報 ${formatRelativeAge(receivedMs,nowMs)}`:'尚未收到新回報';
  if(freshEl)freshEl.textContent='資料逾時（最後已知值）';
  if(freshHint)freshHint.textContent='超過新鮮度門檻，未解決警報不自動清除';
 }else{
  if(repStatus)repStatus.textContent=demoMode?'免裝置試用中（模擬）':`${s.snapshot?.networkMode||'4G'} 正常回報`;
  if(repAge)repAge.textContent=`最後回報 ${formatRelativeAge(receivedMs,nowMs)}`;
  if(freshEl)freshEl.textContent=demoMode?'模擬即時資料':'即時（60 秒內）';
  if(freshHint)freshHint.textContent=demoMode?'僅供操作測試，不發送 LINE':'讀值與車斗模型同步更新';
 }

 // Latest LINE alert summary (split LINE send result vs Human Ack)
 const latestEv=activeEvents().find(e=>e.type==='alarm'||e.type==='test_notification')||null;
 const summarySrc=demoMode
  ?(latestEv?{
     sensorId:eventSensorId(latestEv),
     type:latestEv.type,
     lineDeliveryState:effectiveDeliveryState(latestEv),
     acceptedMs:latestEv.accepted_ms,
     http:latestEv.http,
     ackState:effectiveAckState(latestEv),
     ackMs:latestEv.ack_ms,
     simulated:true,
    }:null)
  :(s?.latestLineAlert||(latestEv?{
     sensorId:eventSensorId(latestEv),
     type:latestEv.type,
     lineDeliveryState:effectiveDeliveryState(latestEv),
     acceptedMs:latestEv.accepted_ms,
     http:latestEv.http,
     ackState:effectiveAckState(latestEv),
     ackMs:latestEv.ack_ms,
     simulated:!!s?.simulation,
    }:null));

 // 裝置直發模式：直接把 snapshot.line 的異常／等待狀態透出至首屏摘要，不再藏在第五分頁
 if(!demoMode&&notificationOwner==='device'&&s?.snapshot?.line){
  const dl=s.snapshot.line;
  const deviceLineLabels={
   failed:`裝置直發失敗${dl.http?`（HTTP ${dl.http}）`:''}`,
   invalid_settings:'裝置 LINE 設定無效',
   waiting_network:'裝置等待 4G 網路中',
   waiting_clock:'裝置等待網路校時中',
   retrying:`裝置自動重試中（第 ${dl.attempts||1} 次）`,
   queued:'裝置排隊送出 LINE 中',
   sending:'裝置透過 4G 送出 LINE 中',
   expired:'裝置端事件已逾期未送出',
  };
  if(deviceLineLabels[dl.phase]){
   if(lineDel)lineDel.textContent=deviceLineLabels[dl.phase];
   if(lineAck)lineAck.textContent=summarySrc?`人員確認：${describeHumanAck(summarySrc.ackState,summarySrc.ackMs).text}`:'裝置直發狀態（詳見工程診斷）';
   return;
  }
 }
 if(!summarySrc){
  if(lineDel)lineDel.textContent='尚無警報通知紀錄';
  if(lineAck)lineAck.textContent='人員確認：—';
  return;
 }
 const loc=summarySrc.locationLabel||(summarySrc.sensorId?cargoModel.formatLocation(summarySrc.sensorId):'');
 const posPrefix=summarySrc.sensorId?`${loc}束帶${TYPES[summarySrc.type]||'警報'}｜`:'';
 const del=describeLineDelivery(summarySrc.lineDeliveryState,summarySrc.acceptedMs,summarySrc.http);
 const ack=describeHumanAck(summarySrc.ackState,summarySrc.ackMs,{simulated:!!summarySrc.simulated});
 if(lineDel)lineDel.textContent=`${posPrefix}${del.text}`;
 const multiAlerts=!demoMode&&Array.isArray(s?.latestLineAlerts)&&s.latestLineAlerts.length>1?s.latestLineAlerts:null;
 if(lineAck){
  if(multiAlerts){
   const parts=multiAlerts.slice(0,2).map(a=>`#${a.sensorId||'?'} ${a.ackState==='acknowledged'?'已確認':'未確認'}`);
   lineAck.textContent=`人員確認：${parts.join(' ／ ')}（不等於束帶已處理）`;
  }else{
   lineAck.textContent=`人員確認：${ack.text}（${summarySrc.ackState==='acknowledged'?'不等於束帶已處理':'不等於未送達'}）`;
  }
 }
}


let stream=null,streamOk=false,nextStream=0,wanted=false,lastKick=0;
function stopStream(){
 const old=stream;stream=null;streamOk=false;wanted=false;old?.abort();
}
function kickoff(run){
 if(run!==generation||demoMode||!hasRemoteAuth())return;
 if(polling){wanted=true;return;}
 clearTimeout(timer);timer=setTimeout(()=>{if(run===generation){lastKick=Date.now();poll(run);}},Math.max(0,lastKick+250-Date.now()));
}
async function watch(run){
 if(stream||document.hidden||Date.now()<nextStream||demoMode||run!==generation||!hasRemoteAuth())return;
 const ctrl=stream=new AbortController();let guard;
 const arm=()=>{clearTimeout(guard);guard=setTimeout(()=>ctrl.abort(),35000);};
 try{
  arm();
  const res=await fetch(apiUrl('/api/v1/devices/'+encodeURIComponent(device)+'/live'),{credentials:API_CREDENTIALS,headers:token?{Authorization:'Bearer '+token}:{},cache:'no-store',signal:ctrl.signal});
  if(!res.ok||!res.headers.get('content-type')?.includes('text/event-stream'))return;
  const reader=res.body.getReader(),decoder=new TextDecoder();let buf='';
  while(!ctrl.signal.aborted&&generation===run&&stream===ctrl){
   const part=await reader.read();if(part.done||generation!==run||stream!==ctrl)break;
   arm();buf+=decoder.decode(part.value,{stream:true});
   const frames=buf.split('\n\n');buf=frames.pop();
   for(const frame of frames){
    if(frame==='data: ready'||frame==='data: update'){streamOk=true;kickoff(run);}
   }
  }
 }catch{}finally{
  clearTimeout(guard);ctrl.abort();
  if(stream===ctrl){stream=null;streamOk=false;nextStream=Date.now()+15000;kickoff(generation);}
 }
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopStream();else if(hasRemoteAuth()&&!demoMode)kickoff(generation);});
let editing=false,pendingLimits=null,limitMessage='';
function resetLimits(){
 editing=false;pendingLimits=null;limitMessage='';nextStream=0;
 for(const k of ['limitKey','limitRoad','limitHill'])$(k).value='';
 $('limitCheck').checked=false;
 $('healthList').replaceChildren();$('limitResult').textContent='等待裝置回報';
}
function canChange(d){
 const s=d?.snapshot;
 return !demoMode&&!connectionFailed&&!d?.stale&&!!s?.config?.normal10&&!!s.config.rough10&&
   s.sensors?.length===2&&s.sensors.every(x=>x.valid&&x.calibrated&&x.state==='normal')&&
   Date.now()-lastResponseAt+(d.serverMs-d.receivedMs)+(s.sampleAgeMs||0)<10000;
}
function health(){
 const d=snapshot,s=d?.snapshot,c=s?.config,stat=s?.deviceStats||{},wan=s?.wan;
 const stale=demoMode?demoStale:connectionFailed||!s||d.stale||Date.now()-lastResponseAt>12000;
 $('signal41').textContent=demoMode?'模擬資料':!hasRemoteAuth()?'尚未登入':connectionFailed?'連線中斷':streamOk?'即時推送':'定時更新';
 $('healthNote').textContent=demoMode?'試用模式不會讀寫真實裝置。':!s?'等候第一筆回報。':(stale?'最後資料已過期 · ':'最近回報 · ')+time(d.receivedMs)+' · '+(s.firmware||'版本未知');
 const list=$('healthList');list.replaceChildren();
 const put=(title,value,warn=false)=>{
  const card=document.createElement('article'),label=document.createElement('span'),v=document.createElement('strong');
  label.textContent=title;v.textContent=value??'—';card.dataset.issue=String(!!warn);card.append(label,v);list.append(card);
 };
 const num=(x,unit='')=>Number.isFinite(x)?x+unit:'—';
 for(const i of [1,2]){
  const ch=s?.sensors?.find(x=>x.sensorId===i);
  const st=!ch?'未回報':!ch.valid?'感知器異常':!ch.calibrated?'待歸零':ch.state==='alarm'?'鬆脫':ch.state==='confirming'?'確認中':ch.state==='normal'?'正常':'注意';
  put('感知器 '+i+' · '+(stale?'最後狀態':st),stale?st:num(stat['hz'+i],' Hz')+' · 失敗 '+num(stat['fail'+i]),ch&&(!ch.valid||ch.state!=='normal'||stat['fail'+i]>0));
 }
 put('上傳路徑 · 4G 訊號',s?(s.networkMode||'—')+' · '+(wan?.signalQuality>=0&&wan.signalQuality<=31?wan.signalQuality+'/31':'未知'):'—');
 if(wan&&!demoMode){
  const step=wan.hasIp?'已取得 IP':!wan.uartResponding?'檢查電源、共地與 TX／RX':!wan.simReady?'檢查 SIM 卡狀態':![1,5].includes(wan.registration)?'等待電信註冊':'確認 APN 與數據服務';
  put(stale?'4G 最後回報':'4G 連線進度',step,!wan.hasIp);
  if(wan.historicalError&&wan.historicalError!=='none')put('上次異常（歷史）',wan.historicalError);
 }
 put('上線時長 · 重連',s?uptime(s.uptimeMs)+' · '+num(stat.reconnects,' 次'):'—');
 put('LINE 最近 HTTP',s?.line?.http||'尚無回應',s?.line?.http>=400);
 put('事件待傳 · 重啟復原',num(stat.queue)+' · '+num(stat.restored));
 put('事件保存 · 丟棄',(!Number.isFinite(stat.saved)?'—':stat.saveErrors?'寫入異常':stat.saved?'已同步':'同步中')+' · '+num(stat.dropped),stat.saveErrors||stat.dropped);
 put('ESP32 重啟原因',({1:'上電',3:'軟體重啟',4:'系統例外',5:'中斷看門狗',6:'任務看門狗',7:'看門狗',8:'深度睡眠',9:'低電壓'})[stat.reset]??num(stat.reset),stat.reset===9);
 const eligible=canChange(d);
 if(!editing&&!pendingLimits&&c?.normal10&&c.rough10){$('limitRoad').value=(c.normal10/10).toFixed(1);$('limitHill').value=(c.rough10/10).toFixed(1);}
 for(const [id,key,base,hold] of [['remoteRoadNormal','normal10',30,800],['remoteRoadRough','rough10',50,1200]]){
  $(id).querySelector('small').textContent=((demoMode?base:c?.[key]||base)/10).toFixed(1)+'° · '+hold+' ms';
 }
 $('limitSend').disabled=!eligible||!!pendingLimits;
 const isReadOnlyLimit=!demoMode&&authMode==='cookie'&&!token;
 $('limitResult').textContent=limitMessage||(demoMode?'試用模式無法送出設定。':eligible?(isReadOnlyLimit?'目前為唯讀登入，不可直接修改角度；需另輸入控制金鑰並確認已停車。':'確認停車並輸入控制金鑰後送出。'):'需連接 v4.1，兩側均已歸零、正常，回報在 10 秒內。');
}
for(const id of ['limitRoad','limitHill'])$(id).oninput=()=>{editing=true;limitMessage='';};
$('limitReset').onclick=()=>{editing=true;$('limitRoad').value='3.0';$('limitHill').value='5.0';limitMessage='已填入預設值，尚未送出。';health();};
$('limitSend').onclick=async()=>{
 if(!canChange(snapshot)||pendingLimits)return;
 const key=$('limitKey').value.trim(),a=$('limitRoad'),b=$('limitHill');
 if(!a.value||!b.value||!a.checkValidity()||!b.checkValidity()||!$('limitCheck').checked||!/^[A-Za-z0-9_-]{32,128}$/.test(key)){
  limitMessage='請輸入 1.0 至 10.0 度（最多一位小數）、控制金鑰，並確認已停車。';health();return;
 }
 const body={requestId:makeUuidV4(),bootId:snapshot.snapshot.bootId,normal10:Math.round(a.valueAsNumber*10),rough10:Math.round(b.valueAsNumber*10)};
 const job=pendingLimits=body.requestId;
 $('limitKey').value='';$('limitCheck').checked=false;limitMessage='正在送出…';health();
 try{
  const resp=await fetch(apiUrl('/api/v1/devices/'+encodeURIComponent(device)+'/limits'),{method:'POST',credentials:API_CREDENTIALS,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
  if(job!==pendingLimits)return;
  if(!resp.ok)throw Error(resp.status===401?'控制金鑰無效或未設定。':'裝置忙碌、離線或不允許修改。');
  limitMessage='命令已排隊，等候 ESP32 寫入確認。';health();
  const until=Date.now()+33000;
  while(job===pendingLimits&&Date.now()<until){
   await new Promise(resolve=>setTimeout(resolve,1200));if(job!==pendingLimits)return;
   const commands=await (await get('commands')).json().catch(()=>({}));
   const cmd=commands.commands?.find(x=>x.id===job&&x.type==='limits');
   if(job!==pendingLimits)return;
   if(cmd?.state==='executed'&&cmd.result==='OK'){editing=false;limitMessage='ESP32 已確認寫入 '+body.normal10/10+'°／'+body.rough10/10+'°。';kickoff(generation);return;}
   if(cmd&&cmd.state!=='queued')throw Error('裝置未套用設定，請檢查連線、儲存狀態及束帶。');
  }
  throw Error('確認逾時，請核對裝置回報。');
 }catch(e){if(job===pendingLimits)limitMessage=e.name==='Error'?e.message:'未收到確認，請檢查最新回報。';}
 finally{if(job===pendingLimits){pendingLimits=null;health();}}
};

function state(){
 health();
 const nowMs=Date.now();
 renderRemoteRoadUi();
 control.render();
 const s=snapshot,age=nowMs-lastResponseAt;
 const hasData=!!s;
 const stale=demoMode?demoStale:(!hasData||connectionFailed||s.stale||age+s.serverMs-s.receivedMs>(s.staleSeconds||60)*1000);
 const [s1,s2]=extractDualSensors(s?.snapshot);
 const receivedMs=(s?.receivedMs??Math.max(lastKnownRemote[0]?.at||0,lastKnownRemote[1]?.at||0))||null;

 // 若實機回報 config（一般 3° / 山路 5°），自動對齊 4G 頁雙儀表門檻顯示
 if(!demoMode&&s?.snapshot?.config?.alarmDeg&&(s.snapshot.config.alarmDeg!==ALARM_THRESHOLD_DEG||s.snapshot.config.roadMode!==roadMode)){
  ALARM_THRESHOLD_DEG=Number(s.snapshot.config.alarmDeg);
  roadMode=s.snapshot.config.roadMode??(ALARM_THRESHOLD_DEG>=5?1:0);
  buildDialGauge(document.getElementById('remoteAngleGauge1'),'remoteDial1',ALARM_THRESHOLD_DEG);
  buildDialGauge(document.getElementById('remoteAngleGauge2'),'remoteDial2',ALARM_THRESHOLD_DEG);
 }
 const fresh=$('cloudAge');
 if(fresh){
   const secs=receivedMs?Math.max(0,Math.floor(((s?.serverMs??lastResponseAt)+age-receivedMs)/1000)):null;
   fresh.textContent=demoMode?'模擬資料':(!hasData||!receivedMs)?'等待裝置回報':stale?'資料已逾時，請檢查 4G 與裝置供電':`雲端上次收到資料距今 ${secs} 秒`+(secs>8?' · 更新偏慢':'');
   fresh.style.color=(!demoMode&&hasData&&(stale||secs>8))?'#d97706':'inherit';
   $('cloudRetry').hidden=demoMode;
 }
 syncUnresolvedRemoteAlarms(s1,s2,stale,receivedMs);
 updateSingleGauge(1,s1,stale,receivedMs,nowMs);
 updateSingleGauge(2,s2,stale,receivedMs,nowMs);
 renderRemotePreTrip(s1,s2,stale,s?.snapshot);
 updateRecalButtonState();
 renderTopSummary(s,stale,nowMs);

 const modelSamples=[
  unresolvedAlarms.has(1)&&(stale||connectionFailed)?{sensorId:1,valid:true,calibrated:true,state:'alarm',delta:unresolvedAlarms.get(1).delta,fault:0,preserveOnStale:true}:s1,
  unresolvedAlarms.has(2)&&(stale||connectionFailed)?{sensorId:2,valid:true,calibrated:true,state:'alarm',delta:unresolvedAlarms.get(2).delta,fault:0,preserveOnStale:true}:s2,
 ];
 cargoModel.updateSensors(modelSamples,stale||connectionFailed);

 const liveAlarms=[];
 if(!stale&&!connectionFailed&&s1&&s1.valid&&s1.calibrated&&s1.state==='alarm')liveAlarms.push({id:1,delta:s1.delta,loc:cargoModel.formatLocation(1)});
 if(!stale&&!connectionFailed&&s2&&s2.valid&&s2.calibrated&&s2.state==='alarm')liveAlarms.push({id:2,delta:s2.delta,loc:cargoModel.formatLocation(2)});
 const activeAlarms=liveAlarms.length?liveAlarms:[...unresolvedAlarms.values()];
 const isUnresolvedStale=!liveAlarms.length&&activeAlarms.length>0&&(stale||connectionFailed);

 let overallState='no_data',detailText=staticHost?'雲端暫時無法使用，將自動重試。也可按「立即重連／更新」。':'請輸入裝置識別碼與查看金鑰，或按「免裝置試用」。';
 if(activeAlarms.length){
  overallState='alarm';
  detailText=formatOverallAlarmLine(activeAlarms,receivedMs,nowMs,{
   unresolved:isUnresolvedStale,
   freshnessTag:connectionFailed?'雲端連線中斷':'資料逾時',
   muted:alarmMuted,
  });
 }else if(!hasData&&!demoMode){
  overallState=connectionFailed?'offline':'no_data';
  detailText=connectionFailed?'暫時無法連線雲端，保留登入狀態並自動重試中。':staticHost?'雲端暫時無法使用，將自動重試。也可按「立即重連／更新」。':'尚未載入裝置資料。';
 }else if(!receivedMs&&!demoMode){
  overallState='no_data';
  detailText='已連接此裝置，等待裝置通電回報（收到新回報將自動更新，無須重整）。';
 }else if(connectionFailed){
  overallState='offline';
  detailText=`雲端連線中斷（最後回報 ${formatRelativeAge(receivedMs,nowMs)}），顯示最後已知值，自動重試中。`;
 }else if(stale){
  overallState='stale';
  detailText=`資料逾時（最後回報 ${formatRelativeAge(receivedMs,nowMs)}），卡片僅顯示最後已知值，不代表目前正常。`;
 }else if(s.displayState==='sensor_error'||(s1&&!s1.valid)||(s2&&!s2.valid)){
  overallState='sensor_error';
  detailText=`感知器異常，請檢查磁鐵與接線｜最後回報 ${formatRelativeAge(receivedMs,nowMs)}`;
 }else if(s.displayState==='confirming'||s.displayState==='warning'){
  overallState='confirming';
  detailText=`角度超標確認中｜最後回報 ${formatRelativeAge(receivedMs,nowMs)}`;
 }else if(s.displayState==='uncalibrated'){
  overallState='uncalibrated';
  detailText='尚未完成基準歸零，請確認實體束帶拉緊後於出車前安檢歸零。';
 }else{
  overallState='normal';
  detailText=`雙側束帶固定正常｜最後回報 ${formatRelativeAge(receivedMs,nowMs)}`;
 }

 $('remoteState').textContent=statusBadgeText(overallState);
 $('remoteState').dataset.state=overallState;
 if($('remoteOverallBar'))$('remoteOverallBar').dataset.state=overallState;
 $('remoteDetail').textContent=detailText;

 if($('remoteHeroFreshLine')){
  $('remoteHeroFreshLine').textContent=receivedMs
   ?`最後回報：${formatRelativeAge(receivedMs,nowMs)}${connectionFailed?'（離線・最後已知值）':stale?'（資料逾時・最後已知值）':demoMode?'（本機展示中）':'（即時回報）'}`
   :'最後回報：尚無資料';
 }
 const freshPill=$('remoteFresh');
 if(freshPill){
  freshPill.dataset.state=overallState;
  freshPill.textContent=demoMode?(demoStale?'⏱ 資料逾時':'展示模式'):connectionFailed?'– 離線':!hasData?'○ 尚無資料':stale?'⏱ 資料逾時':'✓ 即時回報';
 }

 const angleText=!stale&&!connectionFailed&&s?.snapshot?.valid&&s?.snapshot?.calibrated&&Number.isFinite(s.snapshot.delta)?`${s.snapshot.delta>0?'+':''}${s.snapshot.delta.toFixed(1)}°`:'—';
 const prioId=s?.snapshot?.sensorId;
 $('remoteAngle').textContent=angleText==='—'?'—':prioId?`#${prioId} ${angleText}`:angleText;

 // Persistent alarm banner with 3 independent states: 束帶警報 / 網頁靜音 / LINE 人員確認
 const banner=$('remoteAlarmBanner');
 if(banner){
  if(activeAlarms.length){
   const latestAlarmEv=activeEvents().find(e=>e.type==='alarm')||null;
   const latestEventKey=demoMode
    ?(latestAlarmEv?.id||activeAlarms.map(a=>`${a.id}:${unresolvedAlarms.get(a.id)?.episodeId||0}`).join(','))
    :(s?.latestLineAlert?.type==='alarm'?s.latestLineAlert.id:latestAlarmEv?.id||'');
   const epPart=activeAlarms.map(a=>`${a.id}:${unresolvedAlarms.get(a.id)?.episodeId||0}`).join(',');
   const key=`${s?.snapshot?.bootId||'demo'}|${latestEventKey}|${epPart}`;
   if(alarmKey!==key){
    alarmMuted=false;
    alarmAudibleActive=false;
    alarmKey=key;
   }
   banner.hidden=false;
   banner.dataset.muted=String(alarmMuted);
   $('remoteAlarmTitle').textContent=formatOverallAlarmLine(activeAlarms,receivedMs,nowMs,{
    unresolved:isUnresolvedStale,
    freshnessTag:connectionFailed?'目前離線':'目前資料逾時',
    muted:alarmMuted,
   });
   const desc=activeAlarms.map(a=>`${formatStrapName(a.id,a.loc)} ${a.delta>0?'+':''}${Number(a.delta).toFixed(1)}°`).join('；');
   $('remoteAlarmText').textContent=isUnresolvedStale
    ?`${desc}。最後回報有鬆脫，目前狀態未知；斷線、逾時或靜音皆不會解除警報，請安全停車檢查束帶。`
    :`${desc}，請安全停車檢查固定束帶。`;

   if($('rChipAlarm')){
    $('rChipAlarm').textContent=isUnresolvedStale
     ?`束帶警報：最後回報有鬆脫，目前狀態未知${alarmMuted?'・已靜音':''}`
     :alarmMuted?'束帶警報：鬆脫中・已靜音':'束帶警報：鬆脫中';
   }
   if($('rChipMute')){
    $('rChipMute').dataset.chip=alarmMuted?'muted':'active';
    $('rChipMute').textContent=alarmMuted?'網頁聲音：已靜音（警報未解除）':'網頁聲音：未靜音';
   }
   if($('rChipLine')){
    const lineAlertSrc=demoMode
     ?latestAlarmEv
     :(s?.latestLineAlert?.type==='alarm'?s.latestLineAlert:latestAlarmEv);
    if(demoMode){
     const acked=lineAlertSrc&&effectiveAckState(lineAlertSrc)==='acknowledged';
     const ackDesc=acked?describeHumanAck('acknowledged',lineAlertSrc.ack_ms).text:'尚未確認';
     $('rChipLine').dataset.chip=acked?'acked':'wait';
     $('rChipLine').textContent=acked?`LINE 確認：${ackDesc}（不等於束帶已處理）`:`LINE 確認：${ackDesc}`;
    }else if(lineAlertSrc){
     const ackSt=lineAlertSrc.ackState||effectiveAckState(lineAlertSrc);
     const ackMs=lineAlertSrc.ackMs??lineAlertSrc.ack_ms??null;
     const ackInfo=describeHumanAck(ackSt,ackMs);
     $('rChipLine').dataset.chip=ackSt==='acknowledged'?'acked':'wait';
     $('rChipLine').textContent=ackSt==='acknowledged'?`LINE 確認：${ackInfo.text}（不等於束帶已處理）`:`LINE 確認：${ackInfo.text}`;
    }else{
     $('rChipLine').dataset.chip='wait';
     $('rChipLine').textContent='LINE 確認：尚未確認';
    }
   }
   if($('remoteAckAlarm'))$('remoteAckAlarm').textContent=alarmMuted?'已靜音（僅停聲音）':'僅靜音';

   const soundMask=(activeAlarms.some(a=>a.id===1)?1:0)|(activeAlarms.some(a=>a.id===2)?2:0)||1;
   if(!isUnresolvedStale&&!alarmMuted&&!alarmAudibleActive){
    alarmAudibleActive=true;
    playAlarmBeep(soundMask);
    if(voiceEnabled){
     const a1=activeAlarms.find(a=>a.id===1),a2=activeAlarms.find(a=>a.id===2);
     speakAlarmChinese(buildAlarmVoiceText(soundMask,{loc1:cargoModel.formatLocation(1),loc2:cargoModel.formatLocation(2),angle1:a1?.delta,angle2:a2?.delta}));
    }
   }
  }else{
   banner.hidden=true;
   banner.dataset.muted='false';
   if(!stale&&!connectionFailed){alarmAudibleActive=false;alarmMuted=false;alarmKey='';stopVoiceSpeech();}
  }
 }
}

function renderDiagnostics(data,forceStale=false){
 const snap=data?.snapshot,wan=snap?.wan,line=snap?.line,stale=forceStale||!!data?.stale;
 $('remoteDiagFreshness').textContent=snap?`${stale?'最後狀態已逾時':'裝置最後回報'} · ${time(data?.receivedMs)}`:'尚無診斷資料';
 const wanNode=$('remoteWanState'),wanName=wan?WAN_LABELS[wan.state]||'未知的網路狀態':snap?'韌體尚未回報 4G 診斷':'等待裝置首次回報';
 wanNode.textContent=stale&&wan?`資料逾時 · 最後：${wanName}`:wanName;
 wanNode.dataset.state=stale?'stale':wan?.state==='connected'?'normal':wan?.state==='wifi_fallback'?'warning':wan?.state&&['uart_unconfirmed','configuration_error','sim_pin_required','sim_puk_required','sim_missing','modem_mismatch','not_registered','retry_wait'].includes(wan.state)?'alarm':'warning';
 const advice=wan?(WAN_ERRORS[wan.lastError]||''):snap?'請確認韌體支援網路診斷回報。':'';
 $('remoteWanAdvice').textContent=stale?'雲端目前只能顯示最後一份裝置回報；無法探測已離線的模組。 '+advice:wan?.state==='connected'?'已取得行動數據 IP；接著仍需確認 DNS、TLS 與 LINE API。 '+advice:advice||'尚無行動網路診斷。';
 $('remoteWanTransport').textContent=wan?`${wan.transport}（回報路徑：${snap.networkMode||'未知'}）`:'—';
 const simLabels={ready:'已就緒',pin_required:'需要 PIN',puk_required:'需要 PUK',missing:'未偵測到',not_ready:'尚未就緒',unknown:'未知'};
 $('remoteSimState').textContent=wan?`${simLabels[wan.sim]||wan.sim}（ready=${wan.simReady?'是':'否'}）`:'—';
 const reg=wan?.registration;
 $('remoteRegistration').textContent=Number.isInteger(reg)?reg===1?'已註冊（本地）':reg===5?'已註冊（漫遊）':reg===2?'搜尋網路中':reg===0?'未註冊':`註冊碼 ${reg}`:'尚未取得';
 $('remoteWanIp').textContent=wan?wan.hasIp?'已取得 PPP IP':'未取得 PPP IP':'—';
 $('remoteUartSim').textContent=wan?`AT=${wan.uartResponding?'有回應':'未確認'} · SIM=${wan.simReady?'READY':'未 READY'}`:'—';
 $('remoteSignal').textContent=wan?wan.signalQuality<0||wan.signalQuality===99?'未取得':`${wan.signalQuality}（撥號前快照）`:'—';
 const retryHint=wan?.retryInMs>0?' · 回報時距重試 '+Math.ceil(wan.retryInMs/1000)+' 秒':'';
 $('remoteWanRetries').textContent=wan?String(wan.retries)+retryHint:'—';
 const lineNode=$('remoteLinePhase');
 lineNode.textContent=stale&&line?`資料逾時 · 最後：${LINE_LABELS[line.phase]||line.phase}`:line?LINE_LABELS[line.phase]||'未知 LINE 狀態':snap?'韌體尚未回報 LINE 診斷':'等待裝置首次回報';
 lineNode.dataset.state=line?.phase==='accepted'?'normal':line?.phase==='failed'||line?.phase==='invalid_settings'?'alarm':line?'warning':'unknown';
 let lineAdvice=line?(LINE_HINTS[line.phase]||'查看 HTTP 狀態與序列埠診斷。'):snap?'請確認韌體支援 LINE 診斷回報。':'';
 if(line&&line.http===401)lineAdvice='LINE 回覆 401：Channel access token 無效、撤銷或過期。';
 else if(line&&line.http===403)lineAdvice='LINE 回覆 403：檢查 Messaging API 權限或頻道設定。';
 else if(line&&line.http===400)lineAdvice='LINE 回覆 400：檢查收件者 ID 與訊息格式。';
 else if(line&&line.http===429)lineAdvice='LINE 回覆 429：額度或速率限制，將依政策重試。';
 else if(line&&line.http>=500)lineAdvice='LINE 伺服器回覆 5xx，將有限次重試。';
 else if(line&&line.http===0&&line.tlsFlags)lineAdvice='TLS 憑證驗證失敗：檢查網路校時與憑證鏈。';
 else if(line&&line.http===0&&line.tlsError)lineAdvice='TLS 交握失敗：查看 ESP-TLS 錯誤碼及裝置時間。';
 else if(line&&line.http===0&&line.socketError)lineAdvice='Socket 連線失敗：檢查 DNS／TCP 路徑。';
 $('remoteLineAdvice').textContent=lineAdvice;
 $('remoteLineHttp').textContent=line?line.http?`HTTP ${line.http}`:'尚無 HTTP 回應':'—';
 $('remoteLineTls').textContent=line?`error=${line.tlsError} · certFlags=0x${(line.tlsFlags>>>0).toString(16)}`:'—';
 $('remoteLineSocket').textContent=line?String(line.socketError):'—';
 $('remoteLineTransportError').textContent=line?`0x${(line.transportError>>>0).toString(16)}`:'—';
 $('remoteLineAttempts').textContent=line?`${line.attempts} 次（最後事件）`:'—';
 $('remoteLineConfigured').textContent=line?line.configured?'格式通過；實際有效以 API 回應為準':'格式缺漏／無效':'—';
 $('remoteLineReady').textContent=line?`網路=${line.networkReady?'可用':'未就緒'} · 校時=${line.clockReady?'完成':'未完成'}`:'—';
 $('remoteLinePending').textContent=line?line.pending?'有待處理事件':'無待處理事件':'—';
}

function disconnected(message){
 connectionFailed=true;control.render();
 renderDiagnostics(snapshot,true);
 $('remoteMessage').textContent=message;
 state();
}

let activeStatus=null;
async function get(action,signal=AbortSignal.timeout(8000)){
 if(staticHost)throw Object.assign(Error('雲端暫時無法使用，將自動重試。也可按「立即重連／更新」。'),{status:0,staticHost:true});
 const headers=token?{Authorization:'Bearer '+token}:{};
 const response=await fetch(apiUrl(`/api/v1/devices/${encodeURIComponent(device)}/${action}`),{headers,credentials:API_CREDENTIALS,cache:'no-store',signal});
 if(!response.ok)throw Object.assign(Error(response.status===401?'登入已逾期、撤銷或查看金鑰不正確':response.status===403?'唯讀登入無此操作權限':response.status===503?'後端尚未完成資料庫設定':`雲端讀取失敗（HTTP ${response.status}）`),{status:response.status});
 return response;
}

function eventSensorId(e){
 try{
  const p=typeof e.payload==='string'?JSON.parse(e.payload):e.payload;
  const sid=p?.sensorId??p?.sample?.sensorId;
  return Number.isInteger(sid)?sid:null;
 }catch{return null;}
}

function filterMatches(e,typeFilter,sensorFilter){
 if(sensorFilter!=='all'){
  const sid=eventSensorId(e);
  if(String(sid)!==sensorFilter)return false;
 }
 if(typeFilter==='all')return true;
 if(typeFilter==='alarm')return e.type==='alarm';
 if(typeFilter==='sensor')return e.type==='sensor_fault'||e.type==='sensor_recovered';
 if(typeFilter==='cal')return e.type==='calibration'||e.type==='baseline_cleared';
 if(typeFilter==='state')return e.type==='state_change';
 if(typeFilter==='test')return e.type==='test_notification';
 if(typeFilter==='boot')return e.type==='boot';
 return true;
}

function renderEvents(rows){
 $('remoteEvents').replaceChildren();
 const typeFilter=$('remoteEventFilter')?.value||'all';
 const sensorFilter=$('remoteSensorFilter')?.value||'all';
 const filtered=rows.filter(e=>filterMatches(e,typeFilter,sensorFilter));
 const countBadge=$('remoteEventCount');
 if(countBadge)countBadge.textContent=demoMode?`模擬 ${filtered.length} / ${rows.length} 筆`:`${filtered.length} / ${rows.length} 筆`;
 const alarmCount=rows.filter(e=>e.type==='alarm').length;
 remoteTabs.setBadge('analytics',alarmCount?`${alarmCount} 警報`:(rows.length?`${rows.length}`:''),alarmCount?'err':'info');
 if($('remoteEventModeNote')){
  $('remoteEventModeNote').textContent=demoMode
   ?'目前為免裝置試用事件紀錄（僅於本機展示，不外送正式推播、不寫入正式事件紀錄）。'
   :'清楚區分「LINE 發送結果」與「人員確認」；HTTP 200 僅代表 LINE 已受理，點擊「我已收到」才寫入確認時間。';
 }

 if(!filtered.length){
  const tr=document.createElement('tr'),td=document.createElement('td');
  td.colSpan=4;td.textContent=rows.length?'此篩選條件下尚無事件，請切換篩選。':demoMode?'尚無模擬事件。點選「模擬前左鬆脫」測試完整流程。':'尚無事件紀錄';
  tr.append(td);$('remoteEvents').append(tr);
  return;
 }

 for(const e of filtered){
  const tr=document.createElement('tr');
  if(e.simulated)tr.classList.add('is-simulated-row');
  const colType=document.createElement('td'),
   colSample=document.createElement('td'),
   colLine=document.createElement('td'),
   colAck=document.createElement('td');

  let parsedPayload=null;
  try{parsedPayload=typeof e.payload==='string'?JSON.parse(e.payload):e.payload;}catch{}
  const sid=parsedPayload?.sensorId??parsedPayload?.sample?.sensorId;
  const loc=sid===1||sid===2?(parsedPayload?.locationLabel||cargoModel.formatLocation(sid)):'';
  const delState=effectiveDeliveryState(e);
  const ackState=effectiveAckState(e);

  if(sid===1||sid===2){
   const sTag=document.createElement('span');
   sTag.className=`event-sensor-tag s${sid}`;
   sTag.textContent=`${sensorNameOf(sid)} · ${loc}`;
   colType.append(sTag);
  }else if(sid===0){
   const sTag=document.createElement('span');
   sTag.className='event-sensor-tag s0';
   sTag.textContent='系統';
   colType.append(sTag);
  }
  if(e.simulated){
   const simTag=document.createElement('span');
   simTag.className='history-badge sim-badge';
   simTag.textContent='模擬';
   colType.append(simTag);
  }
  const summaryLine=document.createElement('div');
  summaryLine.className='event-summary-line';
  summaryLine.textContent=buildEventOneLiner({
   locationLabel:loc,
   sensorId:sid,
   eventLabel:TYPES[e.type]||e.type,
   deliveryState:delState,
   acceptedMs:e.accepted_ms,
   ackState,
   ackMs:e.ack_ms,
   simulated:!!e.simulated,
  });
  colType.append(summaryLine);
  const roadName=e.road_name||parsedPayload?.geo?.roadName||'';
  const geoLat=e.geo_lat??parsedPayload?.geo?.lat??null;
  const geoLng=e.geo_lng??parsedPayload?.geo?.lng??null;
  if(roadName){
   const roadLine=document.createElement('div');
   roadLine.className='event-road-line';
   const rSpan=document.createElement('span');
   rSpan.textContent=`事發附近路段：${roadName}`;
   roadLine.append(rSpan);
   const mUrl=buildMapsUrl(geoLat,geoLng);
   if(mUrl){
    const a=document.createElement('a');
    a.href=mUrl;a.target='_blank';a.rel='noopener noreferrer';a.className='event-map-link';a.textContent='查看地圖';
    roadLine.append(a);
   }
   colType.append(roadLine);
  }
  const smallTime=document.createElement('small');
  smallTime.textContent=`雲端接收：${time(e.received_ms)}${e.occurred_epoch_ms?' · 發生：'+time(e.occurred_epoch_ms):''}`;
  colType.append(smallTime);
  if(e.historical){
   const badge=document.createElement('span');badge.className='history-badge';badge.textContent='歷史補傳';
   colType.append(badge);
  }

  let sampleText='—',sampleClass='normal';
  const sm=parsedPayload?.sample;
  if(sm){
   if(!sm.valid){
    sampleText=`感知器異常（代碼 ${sm.fault||1}）`;sampleClass='alarm';
   }else if(!sm.calibrated){
    sampleText='未歸零';sampleClass='warning';
   }else if(Number.isFinite(sm.delta)){
    sampleText=`${sm.delta>0?'+':''}${sm.delta.toFixed(1)}°（${statusLabel(sm.state)}）`;
    sampleClass=sm.state==='alarm'?'alarm':sm.state==='warning'||sm.state==='confirming'?'warning':'normal';
   }
  }
  colSample.className=`event-angle-cell ${sampleClass}`;
  const strongSample=document.createElement('strong');
  strongSample.textContent=sampleText;
  colSample.append(strongSample);

  // Column 3: LINE 發送結果
  const delInfo=describeLineDelivery(delState,e.accepted_ms,e.http);
  const delBadge=document.createElement('span');
  delBadge.className='line-state-pill';
  delBadge.dataset.tone=delInfo.tone;
  delBadge.textContent=delInfo.text;
  colLine.append(delBadge);
  if(delInfo.hint){
   const h=document.createElement('small');
   h.className='cell-hint';
   h.textContent=delInfo.hint;
   colLine.append(h);
  }

  // Column 4: 人員確認
  const ackInfo=describeHumanAck(ackState,e.ack_ms,{simulated:!!e.simulated});
  const ackBadge=document.createElement('span');
  ackBadge.className='ack-state-pill';
  ackBadge.dataset.tone=ackInfo.tone;
  ackBadge.textContent=ackInfo.text;
  colAck.append(ackBadge);
  if(ackInfo.hint){
   const h=document.createElement('small');
   h.className='cell-hint';
   h.textContent=ackInfo.hint;
   colAck.append(h);
  }

  colType.dataset.label='位置與事件';
  colSample.dataset.label='角度與狀態';
  colLine.dataset.label='LINE 發送結果';
  colAck.dataset.label='人員確認';
  tr.append(colType,colSample,colLine,colAck);
  $('remoteEvents').append(tr);
 }

 const n=rows.find(e=>e.type==='alarm'||e.type==='test_notification');
 if(demoMode){
  $('remoteLine').textContent='本機展示模式：僅於本機瀏覽器演練介面，不呼叫實機控制、不外送外部推播。';
 }else if(notificationOwner==='device'){
  $('remoteLine').textContent='由 ESP32 直接推播 LINE（附「我已收到」按鈕，回傳由雲端 Webhook 驗證並寫入確認時間）。';
 }else if(n){
  const del=describeLineDelivery(effectiveDeliveryState(n),n.accepted_ms,n.http);
  const ack=describeHumanAck(effectiveAckState(n),n.ack_ms,{simulated:!!n.simulated});
  $('remoteLine').textContent=`最近通知：${del.text}｜人員確認：${ack.text}`;
 }else{
  $('remoteLine').textContent='尚無需通知的事件';
 }
}

let _lastTrendPoints=null,_trendThemeBound=false;
function trend(points){
 _lastTrendPoints=points;
 if(!_trendThemeBound&&typeof MutationObserver!=='undefined'&&typeof document!=='undefined'&&document.documentElement){
  _trendThemeBound=true;
  new MutationObserver(()=>{if(_lastTrendPoints)trend(_lastTrendPoints);}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
 }
 const svg=$('remoteTrend');svg.replaceChildren();
 const list=points.filter(p=>Number.isFinite(p.receivedMs));
 const W=600,H=170,L=44,R=586,T=14,B=156,chartW=R-L,chartH=B-T;
 const yMid=T+chartH/2;
 const SVG_NS='http://www.w3.org/2000/svg';
 const FONT='-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans TC", sans-serif';
 const mk=(tag,attrs={},text='')=>{
  const node=document.createElementNS(SVG_NS,tag);
  for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));
  if(text)node.textContent=text;
  return node;
 };
 const getSeriesSample=(p,idx)=>{
  if(Array.isArray(p.sensors)&&p.sensors.length)return p.sensors.find(x=>x.sensorId===idx)||p.sensors[idx-1]||null;
  return idx===1?p:null;
 };
 let max1=0,max2=0,validCount=0,outOfRange=false;
 for(const p of list){
  if(p.sampleAgeMs>60000)continue;
  for(const idx of [1,2]){
   const sm=getSeriesSample(p,idx);
   if(!sm||!sm.valid||!sm.calibrated||!Number.isFinite(sm.delta))continue;
   const mag=Math.abs(sm.delta);validCount++;if(mag>90)outOfRange=true;
   if(idx===1&&mag>max1)max1=mag;
   if(idx===2&&mag>max2)max2=mag;
  }
 }
 const maxDelta=Math.max(max1,max2);
 const ySpan=Math.min(90,Math.max(15,Math.ceil((maxDelta||ALARM_THRESHOLD_DEG)*1.25/5)*5));
 const toY=deg=>yMid-Math.max(-ySpan,Math.min(ySpan,deg))/ySpan*(chartH/2);
 const yPosThr=toY(ALARM_THRESHOLD_DEG),yNegThr=toY(-ALARM_THRESHOLD_DEG);
 // High-contrast dark oscilloscope canvas (matches signature instrument screen across both themes)
 const pal={
  plotBg:'#0B1220',plotBorder:'rgba(148, 163, 184, 0.24)',
  safeFill:'rgba(16, 185, 129, 0.11)',safeBorder:'rgba(52, 211, 153, 0.28)',safeText:'#6EE7B7',
  gridH:'rgba(148, 163, 184, 0.14)',gridV:'rgba(148, 163, 184, 0.08)',zeroLine:'rgba(148, 163, 184, 0.42)',
  axisText:'#94A3B8',axisZero:'#F1F5F9',
  thrLine:'#FB7185',thrText:'#FDA4AF',
  s1:'#38BDF8',s1Op:'0.22',s2:'#A78BFA',s2Op:'0.18',
  dotStroke:'#0B1220',alarmCore:'#FB7185',alarmHalo:'rgba(251, 113, 133, 0.24)',
  peakBg:'rgba(159, 18, 57, 0.85)',peakBorder:'rgba(251, 113, 133, 0.55)',peakText:'#FFE4E6',
  emptyBg:'rgba(15, 23, 42, 0.90)',emptyBorder:'rgba(148, 163, 184, 0.24)',emptyTitle:'#E2E8F0',emptySub:'#94A3B8',emptyAccent:'#2DD4BF'
 };

 // SVG defs: clipPath + bipolar vertical gradients fading cleanly toward 0° center
 const defs=mk('defs');
 const clip=mk('clipPath',{id:'remote-wf-clip'});
 clip.append(mk('rect',{x:L,y:T,width:chartW,height:chartH,rx:8}));
 defs.append(clip);
 const mkGrad=(id,col,op)=>{
  const g=mk('linearGradient',{id,x1:'0%',y1:'0%',x2:'0%',y2:'100%'});
  g.append(
   mk('stop',{offset:'0%','stop-color':col,'stop-opacity':op}),
   mk('stop',{offset:'50%','stop-color':col,'stop-opacity':'0.01'}),
   mk('stop',{offset:'100%','stop-color':col,'stop-opacity':op})
  );
  return g;
 };
 defs.append(mkGrad('remote-wf-grad-s1',pal.s1,pal.s1Op),mkGrad('remote-wf-grad-s2',pal.s2,pal.s2Op));
 svg.append(defs);

 // Clean oscilloscope canvas frame
 svg.append(mk('rect',{x:L,y:T,width:chartW,height:chartH,rx:8,fill:pal.plotBg,stroke:pal.plotBorder,'stroke-width':1}));

 const gridLayer=mk('g',{'clip-path':'url(#remote-wf-clip)'});

 // Soft pale-teal safe zone band (±threshold) — no harsh pink danger blocks
 gridLayer.append(mk('rect',{
  x:L,y:Math.min(yPosThr,yNegThr).toFixed(1),
  width:chartW,height:Math.max(0,Math.abs(yNegThr-yPosThr)).toFixed(1),
  fill:pal.safeFill
 }));

 // Subtle vertical oscilloscope division lines
 for(let i=1;i<=5;i++){
  const vx=L+(chartW*i)/6;
  gridLayer.append(mk('line',{x1:vx.toFixed(1),y1:T,x2:vx.toFixed(1),y2:B,stroke:pal.gridV,'stroke-width':1,'stroke-dasharray':'3 3'}));
 }

 // Horizontal gridlines + Y-axis labels
 const mkHLine=(y,color,width,dash,label,labelY,labelColor,labelWeight='500')=>{
  const attrs={x1:L,x2:R,y1:y.toFixed(1),y2:y.toFixed(1),stroke:color,'stroke-width':width};
  if(dash)attrs['stroke-dasharray']=dash;
  gridLayer.append(mk('line',attrs));
  if(label){
   svg.append(mk('text',{
    x:L-7,y:labelY.toFixed(1),'text-anchor':'end',
    'font-size':'10','font-weight':labelWeight,'font-family':FONT,
    style:'font-variant-numeric: tabular-nums;',fill:labelColor
   },label));
  }
 };

 const midStep=Math.round(ySpan/2);
 mkHLine(T,pal.gridH,1,'',`+${ySpan}°`,T+4,pal.axisText);
 if(midStep>ALARM_THRESHOLD_DEG+2){
  mkHLine(toY(midStep),pal.gridH,1,'2 3',`+${midStep}°`,toY(midStep)+3.5,pal.axisText);
  mkHLine(toY(-midStep),pal.gridH,1,'2 3',`-${midStep}°`,toY(-midStep)+3.5,pal.axisText);
 }
 mkHLine(yMid,pal.zeroLine,1.2,'','0°',yMid+3.5,pal.axisZero,'700');
 mkHLine(yPosThr,pal.thrLine,1.4,'5 4',`+${ALARM_THRESHOLD_DEG}°`,Math.min(yPosThr+3,yMid-8),pal.thrText,'700');
 mkHLine(yNegThr,pal.thrLine,1.4,'5 4',`-${ALARM_THRESHOLD_DEG}°`,Math.max(yNegThr+4,yMid+13),pal.thrText,'700');
 mkHLine(B,pal.gridH,1,'',`-${ySpan}°`,B+3,pal.axisText);

 // Inline safe-zone label on right inside safe band
 const safeBandH=Math.abs(yNegThr-yPosThr);
 if(safeBandH>=18){
  gridLayer.append(mk('text',{
   x:R-8,y:(yMid-3).toFixed(1),'text-anchor':'end',
   fill:pal.safeText,'fill-opacity':'0.85',
   'font-size':'9.5','font-weight':'600','font-family':FONT,
   style:'font-variant-numeric: tabular-nums; letter-spacing: 0.02em;'
  },`安全區 ±${ALARM_THRESHOLD_DEG}°`));
 }

 svg.append(gridLayer);

 let peakAlarm=null;
 const dataLayer=mk('g',{'clip-path':'url(#remote-wf-clip)'});
 const overlayDots=[];

 const drawSeries=(idx,strokeColor,gradId)=>{
  let path='',segStartX=null,lastX=null,lastY=null,drawing=false,lastPointMs=null;
  const areaSegments=[];
  const flushArea=()=>{
   if(segStartX!==null&&lastX!==null){
    areaSegments.push(`${segPath} L ${lastX.toFixed(1)},${yMid.toFixed(1)} L ${segStartX.toFixed(1)},${yMid.toFixed(1)} Z`);
   }
   segStartX=null;segPath='';
  };
  let segPath='';
  list.forEach((p,i)=>{
   const sm=getSeriesSample(p,idx);
   if(!sm||!sm.valid||!sm.calibrated||!Number.isFinite(sm.delta)||p.sampleAgeMs>60000){
    if(drawing)flushArea();
    drawing=false;return;
   }
   if(lastPointMs!==null&&(p.receivedMs-lastPointMs>60000||p.receivedMs<lastPointMs)){
    if(drawing)flushArea();
    drawing=false;
   }
   lastPointMs=p.receivedMs;
   const x=L+i/Math.max(1,list.length-1)*chartW,y=toY(sm.delta);
   const pt=`${x.toFixed(1)},${y.toFixed(1)}`;
   path+=(drawing?'L':'M')+pt;
   if(!drawing){segStartX=x;segPath='M'+pt;}else{segPath+='L'+pt;}
   lastX=x;lastY=y;drawing=true;
   if(Math.abs(sm.delta)>=ALARM_THRESHOLD_DEG){
    overlayDots.push({x,y,idx,delta:sm.delta,receivedMs:p.receivedMs});
    if(!peakAlarm||Math.abs(sm.delta)>Math.abs(peakAlarm.delta)){
     peakAlarm={x,y,idx,delta:sm.delta};
    }
   }
  });
  if(drawing)flushArea();

  for(const d of areaSegments){
   dataLayer.append(mk('path',{d,fill:`url(#${gradId})`}));
  }
  if(path){
   dataLayer.append(mk('path',{
    d:path,fill:'none',stroke:strokeColor,'stroke-width':'2.4',
    'stroke-linecap':'round','stroke-linejoin':'round'
   }));
  }
  if(lastX!==null&&lastY!==null){
   overlayDots.push({live:true,x:lastX,y:lastY,color:strokeColor});
  }
  return !!path;
 };

 const has1=drawSeries(1,pal.s1,'remote-wf-grad-s1');
 const has2=drawSeries(2,pal.s2,'remote-wf-grad-s2');
 svg.append(dataLayer);

 // Render live endpoint beacons & alarm exceedance markers above curves
 for(const item of overlayDots){
  if(item.live){
   svg.append(
    mk('circle',{cx:item.x.toFixed(1),cy:item.y.toFixed(1),r:'6.5',fill:item.color,'fill-opacity':'0.20'}),
    mk('circle',{cx:item.x.toFixed(1),cy:item.y.toFixed(1),r:'3.5',fill:item.color,stroke:pal.dotStroke,'stroke-width':'1.6'})
   );
  }else{
   const dot=mk('circle',{cx:item.x.toFixed(1),cy:item.y.toFixed(1),r:'3.8',fill:pal.alarmCore,stroke:pal.dotStroke,'stroke-width':'1.4'});
   dot.append(mk('title',{},`${sensorNameOf(item.idx)} ${time(item.receivedMs)}: ${item.delta>0?'+':''}${item.delta.toFixed(1)}°`));
   svg.append(
    mk('circle',{cx:item.x.toFixed(1),cy:item.y.toFixed(1),r:'7.5',fill:pal.alarmHalo}),
    dot
   );
  }
 }

 // Peak exceedance callout pill
 if(peakAlarm){
  const sign=peakAlarm.delta>0?'+':'';
  const lbl=`#${peakAlarm.idx} ${sign}${peakAlarm.delta.toFixed(1)}°`;
  const pillW=Math.max(54,lbl.length*6.6+12),pillH=17;
  const px=Math.max(L+4,Math.min(R-pillW-4,peakAlarm.x-pillW/2));
  const py=peakAlarm.y-pillH-8<T+2?peakAlarm.y+9:peakAlarm.y-pillH-8;
  svg.append(
   mk('rect',{x:px.toFixed(1),y:py.toFixed(1),width:pillW.toFixed(1),height:pillH,rx:'8.5',fill:pal.peakBg,stroke:pal.peakBorder,'stroke-width':'1'}),
   mk('text',{
    x:(px+pillW/2).toFixed(1),y:(py+12).toFixed(1),'text-anchor':'middle',
    fill:pal.peakText,'font-size':'9.5','font-weight':'700','font-family':FONT,
    style:'font-variant-numeric: tabular-nums;'
   },lbl)
  );
 }

 // Standby empty state card when 0 valid points
 if(!has1&&!has2){
  const boxW=276,boxH=44;
  const boxX=L+(chartW-boxW)/2,boxY=T+(chartH-boxH)/2;
  const ix=boxX+18,iy=boxY+boxH/2;
  svg.append(
   mk('rect',{x:boxX.toFixed(1),y:boxY.toFixed(1),width:boxW,height:boxH,rx:'10',fill:pal.emptyBg,stroke:pal.emptyBorder,'stroke-width':'1','fill-opacity':'0.94'}),
   mk('circle',{cx:ix,cy:iy,r:'4',fill:pal.emptyAccent,'fill-opacity':'0.22'}),
   mk('circle',{cx:ix,cy:iy,r:'2.1',fill:pal.emptyAccent}),
   mk('path',{d:`M ${ix+7} ${iy} L ${ix+11} ${iy} L ${ix+14} ${iy-5} L ${ix+17} ${iy+4} L ${ix+20} ${iy} L ${ix+24} ${iy}`,fill:'none',stroke:pal.emptyAccent,'stroke-width':'1.5','stroke-linecap':'round','stroke-linejoin':'round'}),
   mk('text',{x:boxX+50,y:boxY+19.5,fill:pal.emptyTitle,'font-size':'11','font-weight':'700','font-family':FONT},'待命監測中 · 尚無回報資料'),
   mk('text',{x:boxX+50,y:boxY+33.5,fill:pal.emptySub,'font-size':'9.5','font-weight':'500','font-family':FONT},'連線裝置或啟動模擬後即時繪製雙通道波形')
  );
 }

 svg.setAttribute('aria-label',has1||has2?`最近 ${points.length} 次雙感知器回報角度趨勢`:'尚無有效角度趨勢');
 const peakPill=$('trendPeak');
 if(peakPill)peakPill.textContent=validCount?`峰值 #1:${max1.toFixed(1)}° / #2:${max2.toFixed(1)}°`:'峰值 —';
 $('trendNote').textContent=`最近 ${points.length} 次回報（最多 240 筆，縱軸 ±${ySpan}°）。${outOfRange?'超過 ±90° 的點顯示於邊界。':''}`;
}

let detailRun=null;
async function syncDetails(run,data){
  const latestAck=data.latestAckMs??null;
  const latestAlertAck=data.latestLineAlert?.ackMs??null;
  const ackChanged=(latestAck!==lastAckMs)||(latestAlertAck!==lastLatestAlertAckMs);
  const isDataNew=(data.receivedMs!==lastReceivedMs)||(data.snapshot?.seq!==lastSeq)||(data.snapshot?.bootId!==lastBootId)||ackChanged;
  const isTimeForFullSync=(Date.now()-lastFullSyncAt>10000);

  const alarmNow=data.snapshot?.sensors?.some(ch=>ch.state==='alarm');
  if(isTimeForFullSync||ackChanged||(isDataNew&&Date.now()-lastFullSyncAt>=(alarmNow?1500:5000))){
   const results=await Promise.allSettled(['events','trend','metrics'].map(async action=>(await get(action)).json()));
   if(run!==generation)return;
   if(results.every(r=>r.status==='fulfilled')){
    lastFullSyncAt=Date.now();lastReceivedMs=data.receivedMs;lastSeq=data.snapshot?.seq??null;lastBootId=data.snapshot?.bootId??null;
    lastAckMs=latestAck;lastLatestAlertAckMs=latestAlertAck;
   }else{lastFullSyncAt=0;}

   if(results[0].status==='fulfilled'){
    events=results[0].value.events;
    if(results[0].value.notificationOwner)notificationOwner=results[0].value.notificationOwner;
    renderEvents(events);
    $('remoteCsv').disabled=!events.length;
    state();
   }
   if(results[1].status==='fulfilled')trend(results[1].value.points);
   if(results[2].status==='fulfilled'){
    const metrics=results[2].value,stats=snapshot?.snapshot?.deviceStats||{},notice=Object.fromEntries(metrics.notification.map(x=>[x.state,x.count]));
    $('remoteMetrics').textContent=`後端唯一回報 ${metrics.uniqueReports} 筆 · 裝置成功 ${stats.uploaded??'未知'}／失敗 ${stats.failed??'未知'}／重連 ${stats.reconnects??'未知'} · LINE 已受理 ${notice.accepted||0}／待重試 ${notice.retry||0}／未知 ${notice.unknown||0}／失敗 ${notice.failed||0}`;
   }
   if(results.some(r=>r.status==='rejected'))$('remoteMessage').textContent+=' 部分歷史資料暫時無法讀取，稍後自動重試。';
  }
  if(run===generation)await control.refresh();
}

async function poll(run){
 if(run!==generation||!hasRemoteAuth()||polling||demoMode||staticHost)return;
 polling=true;
 try{
  let data;
  const request=activeStatus=new AbortController();
  const deadline=setTimeout(()=>request.abort(),8000);
  try{
   data=await(await get('status',request.signal)).json();
   if(request.signal.aborted) return;
  }
  catch(e){
   if(run!==generation||request.detached)return;
   if(e.status===401){
    clearProtectedData();token='';authMode='none';rememberExpiresMs=null;device='';switchingDevice=false;forgetSession();renderAuthUi();
    disconnected('登入已逾期、遭撤銷或查看金鑰失效，請重新輸入裝置識別碼與金鑰。');return;
   }
   // Transient network error: NEVER clear remembered cookie or sessionStorage; retry automatically!
   disconnected('暫時斷網或無法讀取雲端，保留登入狀態並自動重試中（保留最後已知值與未解除警報）。');return;
  }
  finally{clearTimeout(deadline);if(activeStatus===request)activeStatus=null;}
  if(run!==generation)return;
  connectionFailed=false;snapshot=data;lastResponseAt=Date.now();lastServerMs=data.serverMs;
  notificationOwner=data.notificationOwner||'backend';
  if(data.authMode==='cookie'&&!token)authMode='cookie';
  rememberDeviceInDirectory(device,data.name||data.deviceId||device);
  const fleetSelf=realFleet.find(x=>x.id===device);
  if(fleetSelf){fleetSelf.statusData=data;fleetSelf.name=data.name||fleetSelf.name||device;fleetSelf.error='';}
  renderAuthUi();

  $('remoteName').textContent=`${data.name || data.deviceId || device}`;
  $('simulationBadge').hidden=!data.simulation;
  $('remoteReceived').textContent=time(data.receivedMs);
  $('remoteUptime').textContent=uptime(data.snapshot?.uptimeMs);
  const netMode=data.snapshot?.networkMode||'網路未知';
  const ownerLabel=notificationOwner==='device'?'裝置直發 LINE':'雲端代發 LINE';
  $('remoteFirmware').textContent=data.snapshot?`${data.snapshot.firmware||'版本未知'} · ${data.snapshot.calibrated?'已歸零':'未歸零'} · ${netMode} · ${ownerLabel}`:'等待首次回報';
  state();
  renderDiagnostics(data);
  void watch(run);
  renderFleetBoard();
  $('remoteMessage').textContent=data.stale?'雲端連線正常，但裝置資料已逾時；自動輪詢檢查中。':'雲端監測連線中，資料與人員確認自動更新。';

  // History, charts and controls can take seconds on cellular. Never stall live status.
  if(detailRun!==run){
   detailRun=run;
   void syncDetails(run,data).catch(()=>{
    if(run===generation)lastFullSyncAt=0;
   }).finally(()=>{if(detailRun===run)detailRun=null;});
  }

 }catch(e){if(run===generation)$('remoteMessage').textContent='部分資料處理失敗，稍後自動重試。';}
 finally{polling=false;if(hasRemoteAuth()&&!demoMode&&!staticHost){clearTimeout(timer);const current=generation;const nextMs=run!==current?0:wanted?100:connectionFailed?3000:(!snapshot?.receivedMs||snapshot?.stale)?1500:document.hidden?4000:streamOk?5000:1000;wanted=false;timer=setTimeout(()=>poll(current),nextMs);}}
}

function cancelStatusRead(){
 if(activeStatus){activeStatus.detached=true;activeStatus.abort();}
}
function clearProtectedData(){
 cancelStatusRead();
 stopStream();resetLimits();
 events=[];snapshot=null;connectionFailed=false;lastResponseAt=0;
 lastReceivedMs=null;lastSeq=null;lastBootId=null;lastAckMs=null;lastLatestAlertAckMs=null;lastFullSyncAt=0;
 lastKnownRemote=[null,null];unresolvedAlarms.clear();
 alarmAudibleActive=false;alarmMuted=false;alarmKey='';
 recalPending=null;clearTimeout(recalPollTimer);
 ALARM_THRESHOLD_DEG=roadMode===1?5:3;
 buildDialGauge(document.getElementById('remoteAngleGauge1'),'remoteDial1',ALARM_THRESHOLD_DEG);
 buildDialGauge(document.getElementById('remoteAngleGauge2'),'remoteDial2',ALARM_THRESHOLD_DEG);
 const chk=$('recalConfirmCheck');if(chk)chk.checked=false;
 const defBadge=$('remoteDefaultBadge');if(defBadge)defBadge.hidden=true;
 setRecalStage('待命','muted');
 setRecalStatus('先讀取 4G 裝置狀態並確認束帶拉緊');
 const banner=$('remoteAlarmBanner');if(banner){banner.hidden=true;banner.dataset.muted='false';}
 control.reset();
 $('remoteName').textContent='尚未連線';
 for(const id of ['remoteAngle','remoteReceived','remoteUptime','remoteFirmware'])$(id).textContent='—';
 $('remoteLine').textContent='尚無雲端處理紀錄';$('remoteMetrics').textContent='尚無統計資料';
 $('remoteCsv').disabled=true;$('simulationBadge').hidden=true;
 renderEvents([]);trend([]);
 state();
}

// Multi-Truck Fleet Tracking (Session-only real fleet list + 3-truck simulated fleet)
const FLEET_SESSION_KEY='cargoalert-fleet-list-v1';
let activeDemoTruckId='demo-truck-01';
let demoFleet=[
 {id:'demo-truck-01',name:'一號 3.5T 貨車（KAA-1028）',roadName:DEMO_ROADS[0].roadName,lat:DEMO_ROADS[0].lat,lng:DEMO_ROADS[0].lng,d1:8.5,d2:-0.4,stale:false,fault2:false,ackText:'尚未確認',updatedAt:Date.now()},
 {id:'demo-truck-02',name:'二號 5T 物流車（KBB-3316）',roadName:DEMO_ROADS[1].roadName,lat:DEMO_ROADS[1].lat,lng:DEMO_ROADS[1].lng,d1:0.5,d2:-0.3,stale:false,fault2:false,ackText:'雙側正常',updatedAt:Date.now()},
 {id:'demo-truck-03',name:'三號 3.5T 工程車（KCC-7749）',roadName:DEMO_ROADS[2].roadName,lat:DEMO_ROADS[2].lat,lng:DEMO_ROADS[2].lng,d1:0.8,d2:-6.2,stale:false,fault2:false,ackText:'尚未確認',updatedAt:Date.now()},
];
let realFleet=[]; // [{ id, name, token, statusData, error }] stored in sessionStorage only
try{
 const savedFleet=JSON.parse(sessionStorage.getItem(FLEET_SESSION_KEY)||'[]');
 if(Array.isArray(savedFleet)){
  realFleet=savedFleet.filter(x=>x&&/^[a-zA-Z0-9_-]{1,48}$/.test(x.id)&&/^[A-Za-z0-9_-]{32,128}$/.test(x.token)).map(x=>({id:x.id,name:x.name||x.id,token:x.token,statusData:null,error:''}));
 }
}catch{}
function saveRealFleet(){
 try{sessionStorage.setItem(FLEET_SESSION_KEY,JSON.stringify(realFleet.map(x=>({id:x.id,name:x.name,token:x.token}))));}catch{}
}
function selectDemoTruck(id,{switchTab=false}={}){
 const t=demoFleet.find(v=>v.id===id)||demoFleet[0];
 if(!t)return;
 activeDemoTruckId=t.id;
 currentRemoteRoad={roadName:t.roadName,lat:t.lat,lng:t.lng,source:'preset'};
 renderNearbyRoadUi();
 if($('demoSlider1'))$('demoSlider1').value=String(t.d1);
 if($('demoSlider2'))$('demoSlider2').value=String(t.d2);
 unresolvedAlarms.clear();
 alarmMuted=false;
 clearTimeout(remoteDemoConfirmTimer);holdClock.reset();
 applyDemoState(t.d1,t.d2,{fault2:!!t.fault2});
 if(t.stale){
  holdClock.reset();clearTimeout(remoteDemoConfirmTimer);demoStale=true;
  const oldTs=Date.now()-75000;
  if(snapshot){snapshot.receivedMs=oldTs;snapshot.stale=true;}
  state();
 }
 renderFleetBoard();
 if(switchTab)remoteTabs.activate('monitor');
}
async function refreshRealFleet(){
 if(staticHost||demoMode)return;
 await Promise.all(realFleet.map(async item=>{
  try{
   const r=await fetch(apiUrl(`/api/v1/devices/${encodeURIComponent(item.id)}/status`),{headers:{Authorization:'Bearer '+item.token},credentials:API_CREDENTIALS,cache:'no-store',signal:AbortSignal.timeout(6000)});
   if(!r.ok)throw new Error(`HTTP ${r.status}`);
   item.statusData=await r.json();
   item.name=item.statusData.name||item.name||item.id;
   item.error='';
  }catch(err){
   item.error=err?.message||'無法讀取';
  }
 }));
 renderFleetBoard();
}
function computeFleetEntries(){
 if(demoMode){
  return demoFleet.map(v=>{
   const a1=Math.abs(v.d1)>=ALARM_THRESHOLD_DEG;
   const a2=Math.abs(v.d2)>=ALARM_THRESHOLD_DEG||v.fault2;
   const status=v.stale?'stale':(a1||a2)?'alarm':'normal';
   return {
    id:v.id,name:v.name,simulated:true,active:v.id===activeDemoTruckId,
    roadName:v.roadName,d1:v.d1,d2:v.d2,status,
    ageText:v.stale?'逾 60 秒未回報':'即時更新',
    lineText:status==='alarm'?'待人員確認（展示模式未外送）':'無異常警報',
   };
  });
 }
 const list=[];
 const seen=new Set();
 if(hasRemoteAuth()&&snapshot){
  seen.add(device);
  const ss=Array.isArray(snapshot.snapshot?.sensors)?snapshot.snapshot.sensors:[];
  const s1=ss.find(x=>x.sensorId===1)||ss[0],s2=ss.find(x=>x.sensorId===2)||ss[1];
  const hasLastAlarm=s1?.state==='alarm'||s2?.state==='alarm'||snapshot.displayState==='alarm'||unresolvedAlarms.size>0;
  const st=hasLastAlarm?'alarm':snapshot.stale?'stale':'normal';
  const latestLine=snapshot.latestLineAlert;
  const lineText=latestLine?`${describeLineDelivery(latestLine.lineDeliveryState,latestLine.acceptedMs).text}｜${describeHumanAck(latestLine.ackState,latestLine.ackMs).text}`:'尚無警報紀錄';
  list.push({
   id:device,name:snapshot.name||device,simulated:false,active:true,
   roadName:snapshot.snapshot?.geo?.roadName||'車輛端未回報路段',
   d1:s1?.delta??null,d2:s2?.delta??null,status:st,
   ageText:snapshot.receivedMs?`${formatRelativeAge(snapshot.receivedMs)}${snapshot.stale&&hasLastAlarm?'（逾時・未解除鬆脫）':''}`:'尚無回報',
   lineText,
  });
 }
 for(const item of realFleet){
  if(seen.has(item.id))continue;
  seen.add(item.id);
  const sd=item.statusData;
  const ss=Array.isArray(sd?.snapshot?.sensors)?sd.snapshot.sensors:[];
  const s1=ss.find(x=>x.sensorId===1)||ss[0],s2=ss.find(x=>x.sensorId===2)||ss[1];
  const hasLastAlarm=s1?.state==='alarm'||s2?.state==='alarm'||sd?.displayState==='alarm';
  const st=hasLastAlarm?'alarm':(!sd||sd.stale)?'stale':'normal';
  list.push({
   id:item.id,name:item.name||item.id,simulated:false,active:false,
   roadName:sd?.snapshot?.geo?.roadName||'車輛端未回報路段',
   d1:s1?.delta??null,d2:s2?.delta??null,status:st,
   ageText:item.error?`讀取失敗（${item.error}）`:(sd?.receivedMs?`${formatRelativeAge(sd.receivedMs)}${sd.stale&&hasLastAlarm?'（逾時・未解除鬆脫）':''}`:'尚未更新'),
   lineText:sd?.latestLineAlert?`${describeLineDelivery(sd.latestLineAlert.lineDeliveryState,sd.latestLineAlert.acceptedMs).text}｜${describeHumanAck(sd.latestLineAlert.ackState,sd.latestLineAlert.ackMs).text}`:'尚無警報紀錄',
   token:item.token,
  });
 }
 for(const dirItem of deviceDirectory){
  if(seen.has(dirItem.id))continue;
  seen.add(dirItem.id);
  list.push({
   id:dirItem.id,name:dirItem.name||dirItem.id,simulated:false,active:false,needsLogin:true,
   roadName:'重新輸入查看金鑰即可讀取',
   d1:null,d2:null,status:'stale',
   ageText:'未載入此台金鑰',
   lineText:'切換時需輸入金鑰',
  });
 }
 return list;
}
function renderFleetBoard(){
 const grid=$('fleetGrid');
 if(!grid)return;
 const entries=computeFleetEntries();
 const total=entries.length;
 const alarmN=entries.filter(x=>x.status==='alarm').length;
 const normalN=entries.filter(x=>x.status==='normal').length;
 const offN=entries.filter(x=>x.status==='stale'||x.status==='offline').length;
 if($('fleetTotal'))$('fleetTotal').textContent=String(total);
 if($('fleetNormal'))$('fleetNormal').textContent=String(normalN);
 if($('fleetAlarm'))$('fleetAlarm').textContent=String(alarmN);
 if($('fleetOffline'))$('fleetOffline').textContent=String(offN);
 remoteTabs.setBadge('fleet',alarmN?`${alarmN} 異常`:(total?`${total} 車`:''),alarmN?'err':'info');
 if($('fleetDemoBtn'))$('fleetDemoBtn').textContent=demoMode?'結束 3 車模擬追蹤':'啟動 3 車模擬追蹤';

 grid.replaceChildren();
 if(!entries.length){
  const empty=document.createElement('div');
  empty.className='fleet-empty-card';
  empty.textContent='目前尚無追蹤中的車輛。可點上方「啟動 3 車模擬追蹤」立即體驗多車同時監控，或在下方加入真實 4G 車輛。';
  grid.append(empty);
  return;
 }
 for(const v of entries){
  const card=document.createElement('article');
  card.className=`fleet-truck-card${v.active?' is-current':''}`;
  card.dataset.state=v.status;
  const stText=v.status==='alarm'?'束帶鬆脫警報':v.status==='normal'?'雙側正常':'離線／資料逾時';
  const d1Txt=Number.isFinite(v.d1)?`${v.d1>=0?'+':''}${v.d1.toFixed(1)}°`:'—';
  const d2Txt=Number.isFinite(v.d2)?`${v.d2>=0?'+':''}${v.d2.toFixed(1)}°`:'—';
  const head=document.createElement('div');head.className='fleet-card-head';
  const titleWrap=document.createElement('div');
  const h3=document.createElement('h3');h3.textContent=v.name;
  const isDef=!v.simulated&&defaultDevice?.id===v.id;
  const sub=document.createElement('small');sub.textContent=`${v.id}${v.simulated?' · 模擬車隊':''}${v.active?' · 目前監控中':''}`;
  titleWrap.append(h3,sub);
  if(isDef){
   const defTag=document.createElement('span');defTag.className='fleet-default-badge';defTag.textContent='預設裝置';
   titleWrap.append(defTag);
  }
  const badge=document.createElement('span');badge.className='sensor-state-pill';badge.dataset.state=v.status;badge.textContent=stText;
  head.append(titleWrap,badge);

  const roadRow=document.createElement('div');roadRow.className='fleet-road-row';
  roadRow.textContent=`目前路段：${v.roadName}`;

  const metrics=document.createElement('div');metrics.className='fleet-metrics-row';
  const m1=document.createElement('span');m1.className='fleet-angle-chip s1';m1.textContent=`一號前左 ${d1Txt}`;
  const m2=document.createElement('span');m2.className='fleet-angle-chip s2';m2.textContent=`二號後右 ${d2Txt}`;
  metrics.append(m1,m2);

  const meta=document.createElement('div');meta.className='fleet-meta-row';
  const lineClean=String(v.lineText||'').replace(/^LINE\s*/,'');
  meta.textContent=`回報：${v.ageText} ｜ LINE：${lineClean}`;

  const actions=document.createElement('div');actions.className='fleet-card-actions';
  const openBtn=document.createElement('button');openBtn.type='button';
  openBtn.textContent=v.active?'檢視圓環與 3D':v.needsLogin?'輸入金鑰切換':'切換監控此車';
  openBtn.addEventListener('click',()=>{
   if(v.simulated){
    selectDemoTruck(v.id,{switchTab:true});
   }else if(v.active){
    remoteTabs.activate('monitor');
   }else if(v.token){
    generation++;
    clearTimeout(timer);
    clearProtectedData();
    device=v.id;token=v.token;authMode='bearer';rememberExpiresMs=null;switchingDevice=false;
    saveSession();cargoModel.load(device);renderAuthUi();renderFleetBoard();
    poll(generation);
    remoteTabs.activate('monitor');
   }else if(v.needsLogin){
    switchingDevice=true;
    renderAuthUi();
    if($('remoteId'))$('remoteId').value=v.id;
    if($('remoteKey')){$('remoteKey').value='';$('remoteKey').focus();}
    if($('rememberDevice30d'))$('rememberDevice30d').checked=false;
    $('remoteMessage').textContent=`請輸入「${v.name}（${v.id}）」的查看金鑰以臨時切換（不會改動預設裝置）。`;
    remoteTabs.activate('monitor');
   }
  });
  actions.append(openBtn);
  if(!v.simulated){
   const defBtn=document.createElement('button');defBtn.type='button';defBtn.className='secondary';
   const isDef=defaultDevice?.id===v.id;
   defBtn.textContent=isDef?'已為預設':'設為預設';
   defBtn.disabled=isDef||staticHost;
   defBtn.dataset.setDefaultId=v.id;
   defBtn.addEventListener('click',()=>{
    const targetToken=v.token||(v.active?token:'');
    void setAsDefaultDevice(v.id,v.name,targetToken);
   });
   actions.append(defBtn);
  }
  if(v.simulated){
   const simBtn=document.createElement('button');simBtn.type='button';simBtn.className='secondary';
   simBtn.textContent=v.status==='alarm'?'恢復正常':'模擬前左鬆脫';
   simBtn.addEventListener('click',()=>{
    const target=demoFleet.find(x=>x.id===v.id);
    if(!target)return;
    if(v.status==='alarm'){target.d1=0.4;target.d2=-0.3;target.stale=false;}
    else{target.d1=8.6;target.stale=false;}
    if(activeDemoTruckId===v.id){
     selectDemoTruck(v.id,{switchTab:false});
    }else{
     renderFleetBoard();
    }
   });
   actions.append(simBtn);
  }
  card.append(head,roadRow,metrics,meta,actions);
  grid.append(card);
 }
}
$('fleetDemoBtn')?.addEventListener('click',()=>{
 setRemoteDemoMode(!demoMode);
 renderFleetBoard();
});
$('fleetRefreshBtn')?.addEventListener('click',()=>{
 if(demoMode){renderFleetBoard();return;}
 void refreshRealFleet();
});
$('fleetAddForm')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const msg=$('fleetAddMsg');
 if(staticHost){if(msg)msg.textContent='目前為公開展示靜態主機，請前往正式 4G Worker 控制台加入真實車輛。';return;}
 const id=$('fleetAddId').value.trim(),name=$('fleetAddName').value.trim(),key=$('fleetAddKey').value.trim();
 if(!/^[a-zA-Z0-9_-]{1,48}$/.test(id)||!/^[A-Za-z0-9_-]{32,128}$/.test(key)){
  if(msg)msg.textContent='裝置識別碼或查看金鑰格式不正確。';return;
 }
 if(msg)msg.textContent='正在驗證該車查看金鑰…';
 try{
  const r=await fetch(apiUrl(`/api/v1/devices/${encodeURIComponent(id)}/status`),{headers:{Authorization:'Bearer '+key},credentials:API_CREDENTIALS,cache:'no-store',signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw new Error(r.status===401?'裝置識別碼或查看金鑰不正確':`驗證失敗（HTTP ${r.status}）`);
  const statusData=await r.json();
  const idx=realFleet.findIndex(x=>x.id===id);
  const entry={id,name:name||statusData.name||id,token:key,statusData,error:''};
  if(idx>=0)realFleet[idx]=entry;else realFleet.push(entry);
  saveRealFleet();
  rememberDeviceInDirectory(id,entry.name);
  $('fleetAddId').value='';$('fleetAddName').value='';$('fleetAddKey').value='';
  if(msg)msg.textContent=`已將「${entry.name}」加入車隊追蹤清單。`;
  renderFleetBoard();
 }catch(err){
  if(msg)msg.textContent=err?.message||'加入失敗，請稍後再試。';
 }
});

// Demo Mode Engine (strictly isolated: NEVER sends LINE, NEVER calls real API, NEVER mixes into real events)
let remoteDemoConfirmTimer=null, savedRemoteRoadBeforeDemo=null, savedRemoteRoadModeBeforeDemo=null;
function applyDemoState(d1,d2,{fault2=false,logMode=null,forceConfirming=false}={}){
 demoStale=false;
 const now=Date.now();
 const activeTruck=demoFleet.find(v=>v.id===activeDemoTruckId)||demoFleet[0];
 if(activeTruck){activeTruck.d1=d1;activeTruck.d2=d2;activeTruck.fault2=!!fault2;activeTruck.stale=false;activeTruck.updatedAt=now;}
 const roadName=currentRemoteRoad.roadName||activeTruck?.roadName||DEMO_ROADS[0].roadName;
 const geoLat=currentRemoteRoad.lat??activeTruck?.lat??DEMO_ROADS[0].lat;
 const geoLng=currentRemoteRoad.lng??activeTruck?.lng??DEMO_ROADS[0].lng;
 const prevSensors=Array.isArray(snapshot?.snapshot?.sensors)?snapshot.snapshot.sensors:[];
 const makeS=(id,delta,fault=false)=>{
  if(fault)return {sensorId:id,sensorName:sensorNameOf(id),uptimeMs:120000,valid:false,calibrated:true,state:'sensor_error',fault:2,delta:null};
  const prev=prevSensors.find(x=>x.sensorId===id);
  const st=Math.abs(delta)>=ALARM_THRESHOLD_DEG?(forceConfirming?.[id-1]?'confirming':'alarm'):'normal';
  return {sensorId:id,sensorName:sensorNameOf(id),uptimeMs:120000,valid:true,calibrated:true,state:st,fault:0,delta};
 };
 const s1=makeS(1,d1,false),s2=makeS(2,d2,fault2);
 const sev=s=>s.state==='alarm'?5:!s.valid?4:s.state==='confirming'?3:0;
 const prio=sev(s2)>sev(s1)?s2:sev(s1)>sev(s2)?s1:(Math.abs(s2.delta||0)>Math.abs(s1.delta||0)?s2:s1);

 const snap={
  ...prio,sensorCount:2,sensors:[s1,s2],geo:{roadName,lat:geoLat,lng:geoLng},seq:demoTrend.length+1,bootId:'demo0000000000000000000000000000',
  firmware:'3.3.0-demo',sampleAgeMs:120,simulation:true,networkMode:'4G',notificationOwner:'backend',
  wan:{state:'connected',lastError:'none',sim:'ready',transport:'4G',registration:1,signalQuality:22,retries:0,uartResponding:true,simReady:true,hasIp:true},
  line:{phase:'waiting',http:0,attempts:0,transportError:0,tlsError:0,tlsFlags:0,socketError:0,configured:true,networkReady:true,clockReady:true,pending:false},
 };
 const truckDisplayName=activeTruck?.name||'免裝置試用貨車';
 snapshot={deviceId:activeTruck?.id||'demo-truck',name:truckDisplayName,simulation:true,snapshot:snap,receivedMs:now,serverMs:now,staleSeconds:60,stale:false,displayState:prio.state,notificationOwner:'backend'};
 lastResponseAt=now;lastServerMs=now;connectionFailed=false;notificationOwner='backend';
 $('remoteName').textContent=`${truckDisplayName}（模擬資料）`;
 $('simulationBadge').hidden=false;
 $('remoteReceived').textContent=time(now);
 $('remoteUptime').textContent=uptime(120000);
 $('remoteFirmware').textContent='3.3.0-demo · 模擬資料・不發送 LINE';

 demoTrend.push({receivedMs:now,sampleAgeMs:120,sensors:[s1,s2],...prio});
 if(demoTrend.length>40)demoTrend.shift();
 trend(demoTrend);

 const pushSim=(evType,sensorObj)=>{
  demoEvents.unshift({
   id:`demo:${now}:${sensorObj.sensorId}:${Math.random().toString(16).slice(2,6)}`,
   type:evType,uptime_ms:120000,occurred_epoch_ms:now,received_ms:now,historical:0,simulated:true,
   road_name:roadName,geo_lat:geoLat,geo_lng:geoLng,
   payload:JSON.stringify({sensorId:sensorObj.sensorId,sensorName:sensorObj.sensorName,locationLabel:cargoModel.formatLocation(sensorObj.sensorId),geo:{roadName,lat:geoLat,lng:geoLng},sample:sensorObj}),
   line_state:evType==='alarm'?'simulation_skipped':null,
   line_delivery_state:evType==='alarm'?'simulation_skipped':'none',
   ack_state:evType==='alarm'?'unacknowledged':'none',
   ack_ms:null,
  });
 };
 if(logMode==='alarm1')pushSim('alarm',s1);
 else if(logMode==='alarm2')pushSim('alarm',s2);
 else if(logMode==='alarmBoth'){pushSim('alarm',s1);pushSim('alarm',s2);}
 else if(logMode==='fault2')pushSim('sensor_fault',s2);
 else if(logMode==='normal')pushSim('state_change',{sensorId:0,sensorName:'系統',valid:true,calibrated:true,state:'normal',fault:0,delta:0});

 demoEvents=demoEvents.slice(0,25);
 renderEvents(demoEvents);
 renderDiagnostics(snapshot,false);
 state();
 renderFleetBoard();
}

function updateDemoFromSliders(opts={}){
 clearTimeout(remoteDemoConfirmTimer);
 remoteDemoConfirmTimer=null;
 const d1=Number($('demoSlider1').value),d2=Number($('demoSlider2').value);
 $('demoVal1').textContent=`${d1>0?'+':''}${d1.toFixed(1)}°`;
 $('demoVal2').textContent=`${d2>0?'+':''}${d2.toFixed(1)}°`;
 const {waiting,next}=holdClock.sample([d1,opts.fault2?null:d2],ALARM_THRESHOLD_DEG,alarmHoldNow());
 applyDemoState(d1,d2,{...opts,logMode:Number.isFinite(next)?null:opts.logMode,forceConfirming:waiting});
 if(Number.isFinite(next))remoteDemoConfirmTimer=setTimeout(()=>{
   if(demoMode&&!demoStale)updateDemoFromSliders(opts);
 },next);
}

function setRemoteDemoMode(next){
 holdClock.reset();demoMode=!!next;
 demoStale=false;
 clearTimeout(remoteDemoConfirmTimer);
 remoteDemoConfirmTimer=null;
 const btn=$('toggleDemoMode'),panel=$('demoPanel');
 btn.setAttribute('aria-pressed',String(demoMode));
 btn.textContent=demoMode?'結束免裝置試用':'免裝置試用';
 if(panel)panel.hidden=!demoMode;
 if(demoMode){
  clearTimeout(timer);
  savedRemoteRoadBeforeDemo={...currentRemoteRoad};
  savedRemoteRoadModeBeforeDemo=roadMode;
  demoTrend=[];demoEvents=[];lastKnownRemote=[null,null];unresolvedAlarms.clear();
  alarmMuted=false;alarmAudibleActive=false;alarmKey='';
  setRecalStage('模擬待命','demo');
  $('remoteMessage').textContent='免裝置試用中（模擬・未發送 LINE）：按「模擬前左鬆脫」測試確認倒數、車斗標亮、靜音與逾時保留警報。';
  updateDemoFromSliders({instant:true});
 }else{
  demoEvents=[];demoTrend=[];
  if(savedRemoteRoadBeforeDemo){
   currentRemoteRoad={...savedRemoteRoadBeforeDemo};
   savedRemoteRoadBeforeDemo=null;
   renderNearbyRoadUi();
  }
  if(savedRemoteRoadModeBeforeDemo!==null&&savedRemoteRoadModeBeforeDemo!==roadMode){
   roadMode=savedRemoteRoadModeBeforeDemo;
   ALARM_THRESHOLD_DEG=roadMode===1?5:3;
   buildDialGauge(document.getElementById('remoteAngleGauge1'),'remoteDial1',ALARM_THRESHOLD_DEG);
   buildDialGauge(document.getElementById('remoteAngleGauge2'),'remoteDial2',ALARM_THRESHOLD_DEG);
  }
  savedRemoteRoadModeBeforeDemo=null;
  clearProtectedData();
  $('remoteMessage').textContent=staticHost?'雲端暫時無法使用，將自動重試。也可按「立即重連／更新」。':'已關閉免裝置試用，正式設定與事件紀錄未受影響。';
  if(hasRemoteAuth()&&!staticHost)poll(++generation);else if(!backendReady)void initRemoteHostAndSession();
 }
}

$('toggleDemoMode')?.addEventListener('click',()=>setRemoteDemoMode(!demoMode));
$('exitRemoteDemoTop')?.addEventListener('click',()=>setRemoteDemoMode(false));

$('demoSlider1')?.addEventListener('input',()=>demoMode&&updateDemoFromSliders());
$('demoSlider2')?.addEventListener('input',()=>demoMode&&updateDemoFromSliders());
document.querySelectorAll('[data-demo]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  if(!demoMode)return;
  const mode=btn.dataset.demo;
  if(mode==='stale'){
   holdClock.reset();clearTimeout(remoteDemoConfirmTimer);demoStale=true;
   const oldTs=Date.now()-75000;
   if(snapshot){snapshot.receivedMs=oldTs;snapshot.stale=true;}
   if(lastKnownRemote[0])lastKnownRemote[0].at=oldTs;
   if(lastKnownRemote[1])lastKnownRemote[1].at=oldTs;
   renderDiagnostics(snapshot,true);
   state();
   return;
  }
  if(mode==='ack'){
   const target=demoEvents.find(e=>e.type==='alarm'&&e.ack_state==='unacknowledged');
   if(target){
    target.ack_state='acknowledged';
    target.ack_ms=Date.now();
    renderEvents(demoEvents);
    state();
    $('remoteMessage').textContent='已標記模擬警報為「已確認收到（模擬）」（不等於束帶已處理或警報已解除）。';
   }else{
    $('remoteMessage').textContent='請先按「模擬前左鬆脫」產生模擬警報，再測試人員確認。';
   }
   return;
  }
  if(mode==='normal'){$('demoSlider1').value='0.5';$('demoSlider2').value='-0.4';updateDemoFromSliders({logMode:'normal'});}
  else if(mode==='alarm1'){alarmEpisodeSeq++;unresolvedAlarms.delete(1);$('demoSlider1').value='8.5';$('demoSlider2').value='-0.4';updateDemoFromSliders({logMode:'alarm1'});}
  else if(mode==='alarm2'){alarmEpisodeSeq++;unresolvedAlarms.delete(2);$('demoSlider1').value='0.5';$('demoSlider2').value='-9.2';updateDemoFromSliders({logMode:'alarm2'});}
  else if(mode==='alarmBoth'){alarmEpisodeSeq++;unresolvedAlarms.clear();$('demoSlider1').value='8.5';$('demoSlider2').value='-9.2';updateDemoFromSliders({logMode:'alarmBoth'});}
  else if(mode==='fault2'){$('demoSlider1').value='0.5';$('demoSlider2').value='0';updateDemoFromSliders({fault2:true,logMode:'fault2'});}
 });
});

$('remoteEventFilter')?.addEventListener('change',()=>renderEvents(activeEvents()));
$('remoteSensorFilter')?.addEventListener('change',()=>renderEvents(activeEvents()));
$('recalConfirmCheck')?.addEventListener('change',()=>{state();});
$('recalTarget')?.addEventListener('change',updateRecalButtonState);
$('remoteControlKey')?.addEventListener('input',updateRecalButtonState);

function makeUuidV4(){
 if(crypto?.randomUUID)return crypto.randomUUID();
 const b=new Uint8Array(16);crypto.getRandomValues(b);
 b[6]=(b[6]&0x0f)|0x40;b[8]=(b[8]&0x3f)|0x80;
 const h=[...b].map(x=>x.toString(16).padStart(2,'0')).join('');
 return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}

async function pollRecalStatus(id,target,startedAt){
 if(!recalPending||recalPending.id!==id)return;
 try{
  const data=await(await get('commands')).json();
  const cmd=(data.commands||[]).find(c=>c.id===id);
  if(cmd&&cmd.state==='executed'){
   recalPending=null;
   if($('recalConfirmCheck'))$('recalConfirmCheck').checked=false;
   const who=target==='1'?'一號感知器':target==='2'?'二號感知器':'一號與二號感知器';
   setRecalStage('裝置已確認完成','ok');
   setRecalStatus(`裝置已確認完成：ESP32 已重設【${who}】基準值並存入 NVS`,'ok');
   updateRecalButtonState();
   clearTimeout(timer);poll(generation);
   return;
  }
  if(cmd&&(cmd.state==='failed'||cmd.state==='expired'||cmd.state==='cancelled')){
   recalPending=null;
   const detail=/E9$/.test(cmd.result)?'（請排除鬆脫、確認中或資料中斷）':/E8$/.test(cmd.result)?'（裝置未能保存基準）':cmd.result?`（裝置回覆：${cmd.result}）`:cmd.state==='expired'?'（逾時未確認）':'（裝置重啟取消）';
   setRecalStage('逾時或失敗','err');
   setRecalStatus(`遠端歸零失敗或逾時${detail}`,'err');
   updateRecalButtonState();
   return;
  }
 }catch{}
 if(Date.now()-startedAt>65000){
  recalPending=null;
  setRecalStage('逾時或失敗','err');
  setRecalStatus('等待裝置確認逾時（未確認完成），請檢查 4G 狀態','err');
  updateRecalButtonState();
  return;
 }
 recalPollTimer=setTimeout(()=>pollRecalStatus(id,target,startedAt),2000);
}

$('remoteRecalBtn')?.addEventListener('click',async()=>{
 if($('remoteRecalBtn').disabled)return;
 const target=$('recalTarget')?.value||'all';
 const who=target==='1'?'一號感知器':target==='2'?'二號感知器':'一號與二號感知器';

 if(demoMode){
  // Strict isolation: demo mode NEVER calls real API or real events
  if(target==='all'||target==='1')$('demoSlider1').value='0';
  if(target==='all'||target==='2')$('demoSlider2').value='0';
  if($('recalConfirmCheck'))$('recalConfirmCheck').checked=false;
  unresolvedAlarms.clear();
  updateDemoFromSliders();
  const now=Date.now();
  const sid=target==='1'?1:target==='2'?2:0;
  demoEvents.unshift({
   id:`demo-cal:${now}`,type:'calibration',uptime_ms:120000,occurred_epoch_ms:now,received_ms:now,historical:0,simulated:true,
   payload:JSON.stringify({sensorId:sid,sensorName:sensorNameOf(sid),sample:{sensorId:sid,valid:true,calibrated:true,state:'normal',fault:0,delta:0}}),
   line_state:null,line_delivery_state:'none',ack_state:'none',
  });
  demoEvents=demoEvents.slice(0,25);
  renderEvents(demoEvents);
  setRecalStage('模擬完成','demo');
  setRecalStatus(`模擬歸零完成：【${who}】已歸零為 0.0°（未呼叫實機控制）`,'ok');
  updateRecalButtonState();
  return;
 }

 const ctrlKey=($('remoteControlKey')?.value||'').trim();
 const authKey=/^[A-Za-z0-9_-]{32,128}$/.test(ctrlKey)?ctrlKey:token;
 if(!authKey){
  setRecalStage('拒絕執行','err');
  setRecalStatus('唯讀記住登入不可執行遠端歸零，請輸入控制金鑰或切換為金鑰登入','err');
  return;
 }
 const requestId=makeUuidV4();
 recalPending={id:requestId,target};
 updateRecalButtonState();
 setRecalStage('送出中','wait');
 setRecalStatus(`正在排入【${who}】遠端歸零命令…`,'wait');
 try{
  const r=await fetch(apiUrl(`/api/v1/devices/${encodeURIComponent(device)}/recalibrate`),{
   method:'POST',
   headers:{Authorization:'Bearer '+authKey,'Content-Type':'application/json'},
   credentials:API_CREDENTIALS,
   body:JSON.stringify({requestId,target}),
   signal:AbortSignal.timeout(8000),
  });
  const body=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(body.error||`HTTP ${r.status}`);
  if($('remoteControlKey')&&ctrlKey)$('remoteControlKey').value='';
  setRecalStage('已排隊','wait');
  setRecalStatus(`已排隊（等待裝置取得）：命令已寫入雲端佇列，尚未收到 ESP32 確認完成`,'wait');
  pollRecalStatus(requestId,target,Date.now());
 }catch(e){
  recalPending=null;
  setRecalStage('逾時或失敗','err');
  setRecalStatus(`遠端歸零命令失敗：${e.message}`,'err');
  updateRecalButtonState();
 }
});

$('remoteAckAlarm')?.addEventListener('click',()=>{
 alarmMuted=true;
 stopVoiceSpeech();
 state();
});

$('remoteSoundToggle')?.addEventListener('click',()=>{
 soundEnabled=!soundEnabled;
 const btn=$('remoteSoundToggle');
 if(btn){
  btn.textContent=soundEnabled?'提示音：開':'提示音：關';
  btn.setAttribute('aria-pressed',String(soundEnabled));
  if(soundEnabled)playAlarmBeep(4);
 }
});

$('remoteVoiceToggle')?.addEventListener('click',()=>{
 voiceEnabled=!voiceEnabled;
 const btn=$('remoteVoiceToggle');
 if(btn){
  btn.textContent=voiceEnabled?'語音：開':'語音：關';
  btn.setAttribute('aria-pressed',String(voiceEnabled));
 }
 if(voiceEnabled)speakAlarmChinese('遠端語音警報已開啟');
 else stopVoiceSpeech();
});

function setRemoteRoadMode(next){
 if(!demoMode){$('remoteMessage').textContent='實機模式由 ESP32 回報，請使用本機熱點或藍牙切換路況。';return;}
 roadMode=next===1?1:0;
 ALARM_THRESHOLD_DEG=roadMode===1?5:3;
 if(!demoMode){try{localStorage.setItem(ROAD_KEY,String(roadMode));}catch{}}
 buildDialGauge(document.getElementById('remoteAngleGauge1'),'remoteDial1',ALARM_THRESHOLD_DEG);
 buildDialGauge(document.getElementById('remoteAngleGauge2'),'remoteDial2',ALARM_THRESHOLD_DEG);
 if(demoMode)updateDemoFromSliders({instant:true});
 else state();
}
$('remoteRoadNormal')?.addEventListener('click',()=>setRemoteRoadMode(0));
$('remoteRoadRough')?.addEventListener('click',()=>setRemoteRoadMode(1));

$('remoteExportPreTrip')?.addEventListener('click',()=>{
 const now=new Date();
 const [s1,s2]=extractDualSensors(snapshot?.snapshot);
 const fmt=s=>s&&s.valid&&s.calibrated&&Number.isFinite(s.delta)?`${s.delta>=0?'+':''}${s.delta.toFixed(1)}° (${statusLabel(s.state)})`:!s?'尚無資料':!s.valid?'感知器異常':'未歸零';
 const lines=[
  'CargoAlert 4G 雲端出車前安檢紀錄（Pre-Trip Check）',
  `檢查時間：${now.toLocaleString('zh-TW',{hour12:false})}`,
  `模式：${demoMode?'免裝置試用（模擬・未發送）':device||'未登入'}`,
  `路況防震模式：${roadMode===1?'顛簸山路（5.0° / 1200ms）':'一般道路（3.0° / 800ms）'}`,
  `1. 感知器自檢：${$('rPtSensorsText')?.textContent||'—'}（#1 ${fmt(s1)} / #2 ${fmt(s2)}）`,
  `2. 束帶實體已檢查：${$('rPtPhysicalText')?.textContent||'—'}`,
  `3. 4G 回報：${$('rPtWanText')?.textContent||'—'}`,
  `4. LINE 通知：${$('rPtLineText')?.textContent||'—'}`,
  `總判定：${$('remotePreTripPill')?.textContent||'待檢查'}`,
 ];
 const url=URL.createObjectURL(new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/plain;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download=`CargoAlert-Remote-PreTrip-${now.toISOString().slice(0,10)}.txt`;a.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
});

const setupToggle=(btnId,inputId)=>{
 const btn=$(btnId),inp=$(inputId);
 if(!btn||!inp)return;
 btn.addEventListener('click',()=>{
  const isPass=inp.type==='password';
  inp.type=isPass?'text':'password';
  btn.textContent=isPass?'隱藏':'顯示';
  btn.setAttribute('aria-label',isPass?'隱藏金鑰':'顯示金鑰');
 });
};
setupToggle('toggleViewKey','remoteKey');
setupToggle('toggleControlKey','remoteControlKey');

async function setAsDefaultDevice(targetId,targetName='',targetToken=''){
 if(!targetId||staticHost||demoMode)return false;
 const resolvedName=targetName||(targetId===device?snapshot?.name:'')||deviceDirectory.find(x=>x.id===targetId)?.name||targetId;
 const isSameCookie=device===targetId&&authMode==='cookie';
 const effectiveToken=targetToken||(targetId===device?token:'')||realFleet.find(x=>x.id===targetId)?.token||'';
 if(!isSameCookie){
  if(!effectiveToken){
   switchingDevice=true;
   renderAuthUi();
   if($('remoteId'))$('remoteId').value=targetId;
   if($('remoteKey')){$('remoteKey').value='';$('remoteKey').focus();}
   if($('rememberDevice30d'))$('rememberDevice30d').checked=true;
   $('remoteMessage').textContent=`請輸入「${resolvedName}（${targetId}）」的查看金鑰以建立唯讀登入並設為預設裝置。`;
   remoteTabs.activate('monitor');
   return false;
  }
  const btn=$('setDefaultDeviceBtn');
  if(btn)btn.disabled=true;
  try{
   const r=await fetch(apiUrl('/api/v1/auth/view-session'),{
    method:'POST',
    headers:{Authorization:'Bearer '+effectiveToken,'Content-Type':'application/json'},
    credentials:API_CREDENTIALS,
    body:JSON.stringify({deviceId:targetId}),
    signal:AbortSignal.timeout(8000),
   });
   const body=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(r.status===401?'查看金鑰已失效，請重新輸入後再設為預設裝置':(body.error||`建立唯讀登入失敗（HTTP ${r.status}）`));
   defaultDevice=saveDefaultDevice({id:targetId,name:resolvedName});
   rememberDeviceInDirectory(targetId,resolvedName);
   if(device===targetId){
    authMode='cookie';token='';rememberExpiresMs=body.expiresMs||null;
    forgetSession();
   }
   renderAuthUi();
   renderFleetBoard();
   $('remoteMessage').textContent=`已將「${resolvedName}（${targetId}）」設為預設裝置（唯讀登入，不含控制權限）；之後開啟 4G 頁將直接顯示這台。`;
   return true;
  }catch(err){
   $('remoteMessage').textContent=err?.message||'無法設為預設裝置，請稍後再試。';
   renderAuthUi();
   return false;
  }
 }
 defaultDevice=saveDefaultDevice({id:targetId,name:resolvedName});
 rememberDeviceInDirectory(targetId,resolvedName);
 renderAuthUi();
 renderFleetBoard();
 $('remoteMessage').textContent=`已將「${resolvedName}（${targetId}）」設為預設裝置；之後開啟 4G 頁將直接顯示這台。`;
 return true;
}

$('setDefaultDeviceBtn')?.addEventListener('click',()=>{
 if(!hasRemoteAuth()||demoMode)return;
 void setAsDefaultDevice(device,snapshot?.name||device,token);
});

$('switchDeviceBtn')?.addEventListener('click',()=>{
 switchingDevice=true;
 renderAuthUi();
 if($('remoteId')){$('remoteId').value='';$('remoteId').focus();}
 if($('remoteKey'))$('remoteKey').value='';
 if($('rememberDevice30d'))$('rememberDevice30d').checked=false;
 $('remoteMessage').textContent='請輸入要臨時切換的裝置識別碼與查看金鑰（不會改動預設裝置）。';
});

async function forgetCurrentDevice(){
 const prevDevice=device;
 generation++;
 clearTimeout(timer);
 try{
  if(!staticHost){
   await fetch(apiUrl('/api/v1/auth/view-session'),{method:'DELETE',credentials:API_CREDENTIALS,signal:AbortSignal.timeout(6000)});
  }
 }catch{}
 if(defaultDevice&&defaultDevice.id===prevDevice){
  clearDefaultDevice();
  defaultDevice=null;
 }
 clearProtectedData();
 token='';authMode='none';rememberExpiresMs=null;device='';switchingDevice=false;
 forgetSession();
 cargoModel.load('default');
 if($('remoteId'))$('remoteId').value='';
 if($('remoteKey'))$('remoteKey').value='';
 if($('rememberDevice30d'))$('rememberDevice30d').checked=false;
 renderAuthUi();
 renderFleetBoard();
 $('remoteMessage').textContent='已忘記此裝置並撤銷後端唯讀登入，金鑰已自本頁清除。';
}
$('forgetDeviceBtn')?.addEventListener('click',()=>{void forgetCurrentDevice();});

$('remoteLogin').addEventListener('submit',async e=>{
 e.preventDefault();
 if(staticHost){
  $('remoteMessage').textContent='雲端暫時無法使用，將自動重試。也可按「立即重連／更新」。';
  return;
 }
 const id=$('remoteId').value.trim(),key=$('remoteKey').value.trim();
 const wantRemember=!!$('rememberDevice30d')?.checked;
 if(!/^[a-zA-Z0-9_-]{1,48}$/.test(id)||!/^[A-Za-z0-9_-]{32,128}$/.test(key)){
  $('remoteMessage').textContent='請檢查裝置識別碼與查看金鑰格式';return;
 }
 if(demoMode)setRemoteDemoMode(false);
 const submitBtn=$('remoteSubmitBtn');
 if(submitBtn)submitBtn.disabled=true;
 $('remoteMessage').textContent=wantRemember?'正在驗證金鑰並建立 30 天唯讀登入…':'正在驗證金鑰並讀取 4G 狀態…';
 try{
  if(wantRemember){
   const r=await fetch(apiUrl('/api/v1/auth/view-session'),{
    method:'POST',
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    credentials:API_CREDENTIALS,
    body:JSON.stringify({deviceId:id}),
    signal:AbortSignal.timeout(8000),
   });
   const body=await r.json().catch(()=>({}));
   if(!r.ok)throw Object.assign(Error(r.status===401?'裝置識別碼或查看金鑰不正確':body.error||`HTTP ${r.status}`),{status:r.status});
   generation++;
   clearTimeout(timer);
   clearProtectedData();
   device=id;token='';authMode='cookie';rememberExpiresMs=body.expiresMs||null;switchingDevice=false;
   rememberDeviceInDirectory(id,id);
   forgetSession();
   cargoModel.load(device);
   $('remoteKey').value='';
   if($('rememberDevice30d'))$('rememberDevice30d').checked=false;
   renderAuthUi();
   renderFleetBoard();
   $('remoteState').textContent='正在讀取雲端…';
   poll(generation);
  }else{
   // Verify first before saving to same-tab sessionStorage (DO NOT revoke existing remembered cookie or alter default device)
   const r=await fetch(apiUrl(`/api/v1/devices/${encodeURIComponent(id)}/status`),{
    headers:{Authorization:'Bearer '+key},
    credentials:API_CREDENTIALS,
    cache:'no-store',
    signal:AbortSignal.timeout(8000),
   });
   if(!r.ok)throw Object.assign(Error(r.status===401?'裝置識別碼或查看金鑰不正確':`雲端驗證失敗（HTTP ${r.status}）`),{status:r.status});
   const verifiedStatus=await r.json().catch(()=>null);
   const verifiedName=verifiedStatus?.name||id;
   generation++;
   clearTimeout(timer);
   clearProtectedData();
   device=id;token=key;authMode='bearer';rememberExpiresMs=null;switchingDevice=false;
   saveSession();
   upsertRealFleetEntry({id,name:verifiedName,token:key,statusData:verifiedStatus});
   rememberDeviceInDirectory(id,verifiedName);
   cargoModel.load(device);
   $('remoteKey').value='';
   renderAuthUi();
   renderFleetBoard();
   $('remoteState').textContent='正在讀取雲端…';
   poll(generation);
  }
 }catch(err){
  $('remoteMessage').textContent=err.message||'無法連線至 4G 雲端服務，請稍後再試。';
 }finally{
  if(submitBtn)submitBtn.disabled=staticHost;
 }
});

$('remoteLogout').addEventListener('click',()=>{
 generation++;clearProtectedData();token='';authMode='none';rememberExpiresMs=null;forgetSession();device='';switchingDevice=false;
 cargoModel.load('default');
 clearTimeout(timer);
 renderAuthUi();
 $('remoteMessage').textContent='已結束本次查看（若先前有勾選 30 天記住，請按「忘記此裝置」撤銷後端登入）。';
});

$('remoteCsv').addEventListener('click',async()=>{
 if(demoMode)return;
 try{
  const r=await get('events.csv?limit=1000'),blob=await r.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='CargoAlert-events.csv';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 }catch(e){$('remoteMessage').textContent=e.message;}
});

async function restoreRememberedCookieSession(attempt=1){
 if(staticHost||demoMode||hasRemoteAuth())return;
 try{
  const r=await fetch(apiUrl('/api/v1/auth/view-session'),{credentials:API_CREDENTIALS,cache:'no-store',signal:AbortSignal.timeout(6000)});
  if(r.ok){
   const data=await r.json();
   const decision=resolveInitialRemoteDevice({cookieSession:data,defaultDevice});
   if(decision.source==='cookie'){
    device=decision.deviceId;token='';authMode='cookie';rememberExpiresMs=decision.expiresMs||null;switchingDevice=false;
    rememberDeviceInDirectory(device,defaultDevice?.id===device?defaultDevice.name:device);
    if($('remoteId'))$('remoteId').value=device;
    cargoModel.load(device);
    renderAuthUi();
    renderFleetBoard();
    $('remoteMessage').textContent=decision.isDefault
     ?'已自動載入預設裝置（唯讀登入），正在讀取 4G 雲端…'
     :'已自動載入上次記住的裝置（唯讀登入），正在讀取 4G 雲端…';
    poll(++generation);
    return;
   }
  }
  if(r.status===401){
   const fallback=resolveInitialRemoteDevice({defaultDevice});
   if(fallback.source==='default_prefill'){
    if($('remoteId')&&!$('remoteId').value)$('remoteId').value=fallback.deviceId;
    $('remoteMessage').textContent=`預設裝置「${fallback.name}（${fallback.deviceId}）」尚未有有效唯讀登入，請輸入查看金鑰重新登入。`;
   }else{
    $('remoteMessage').textContent='尚未載入裝置資料。可輸入金鑰連接，或按「免裝置試用」。';
   }
   return;
  }
  throw Object.assign(Error(`HTTP ${r.status}`),{status:r.status});
 }catch{
  // Transient network error: DO NOT forget saved session; retry quietly!
  if(attempt<5){
   $('remoteMessage').textContent='暫時斷網，正在重試恢復登入狀態（未清除保存狀態）…';
   setTimeout(()=>void restoreRememberedCookieSession(attempt+1),2500);
  }else{
   $('remoteMessage').textContent='目前無法連線至雲端，恢復連線後將自動重試（未清除保存狀態）。';
  }
 }
}

let reconnectTimer,checkingHost=false,hostBackoff=3000;
async function initRemoteHostAndSession(){
 if(checkingHost||demoMode)return;
 clearTimeout(reconnectTimer);
 checkingHost=true;
 try{await checkHost();}finally{checkingHost=false;}
}
async function checkHost(){
 let healthOk=false,healthData=null;
 try{
  const r=await fetch(apiUrl('/api/v1/health'),{cache:'no-store',signal:AbortSignal.timeout(4000)});
  const ct=r.headers.get('content-type')||'';
  if(ct.includes('application/json')){
   const d=await r.json();
   if(d&&d.service==='CargoAlert'){
    healthOk=true;healthData=d;
   }
  }
 }catch{}

 if(!healthOk){
  reconnectTimer=setTimeout(()=>void initRemoteHostAndSession(),hostBackoff);
  hostBackoff=Math.min(30000,2*hostBackoff);
  if(demoMode)return;
  staticHost=true;backendReady=false;
  for(const id of ['remoteId','remoteKey','rememberDevice30d','remoteSubmitBtn']){
   if($(id))$(id).disabled=true;
  }
  renderAuthUi();
  $('remoteMessage').textContent='暫時無法連上雲端，系統將自動重試。可先使用「免裝置試用」。';
  state();
  return;
 }

 if(demoMode)return;
 hostBackoff=3000;
 backendReady=true;staticHost=false;
 for(const id of ['remoteId','remoteKey','rememberDevice30d','remoteSubmitBtn'])if($(id))$(id).disabled=false;
 if(healthData&&healthData.storageReady===false){
  $('remoteMessage').textContent='後端 Worker 已回應，但 D1 資料庫尚未完成連線／建表（storageReady=false）。';
 }

 // 1) Preserve same-tab auto-restore via sessionStorage
 try{
  const saved=JSON.parse(sessionStorage.getItem(SESSION_KEY)||'null');
  const sessionDecision=resolveInitialRemoteDevice({sessionEntry:saved,defaultDevice});
  if(sessionDecision.source==='session'){
   device=sessionDecision.deviceId;token=sessionDecision.token;authMode='bearer';switchingDevice=false;
   if($('remoteId'))$('remoteId').value=device;
   cargoModel.load(device);
   renderAuthUi();
   renderFleetBoard();
   $('remoteMessage').textContent='正在恢復同分頁 4G 連線，自動讀取雲端…';
   poll(++generation);
   return;
  }
 }catch{forgetSession();}

 // 2) Otherwise check 30-day Worker HttpOnly read-only cookie session
 renderAuthUi();
 await restoreRememberedCookieSession(1);
}

$('cloudRetry').addEventListener('click',()=>resume());
setInterval(state,1000);
state();
renderFleetBoard();
void initRemoteHostAndSession();

function resume(){
 if(demoMode)return;
 if(staticHost||!backendReady){void initRemoteHostAndSession();return;}
 if(!hasRemoteAuth()){void restoreRememberedCookieSession(1);return;}
 if(polling)return;
 clearTimeout(timer);poll(generation);
}
function recoverNetwork(){
 if(demoMode)return;
 stopStream();nextStream=0;
 if(polling){wanted=true;cancelStatusRead();}
 resume();
}
window.addEventListener('online',recoverNetwork);
window.addEventListener('pageshow',e=>{if(e.persisted)recoverNetwork();});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resume();});
