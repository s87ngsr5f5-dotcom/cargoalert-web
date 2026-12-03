import {connectionHelp} from './compatibility.mjs';
import {UUID,STATES,FAULTS,parseStatus,parseReply,isFresh,pruneEvents} from './protocol.mjs';
import {createAlerts} from './alerts.mjs?v=3.6';
import {EVENT_TYPES,eventType,normalizeEvents,eventsCSV} from './experience.mjs';
import {createCargoModel,initThemeToggle} from './cargo-model.mjs?v=3.6';
import {buildDialGauge,setDialGauge} from './dial-gauge.mjs?v=3.6';
import {createTrendChart} from './trend-chart.mjs?v=3.8';

const ROAD_KEY = 'cargoalert.roadmode.v1';
let roadMode = 0;
try { roadMode = localStorage.getItem(ROAD_KEY) === '1' ? 1 : 0; } catch {}
const alarmDegNow = () => roadMode === 1 ? 5 : 4;
const alarmHoldNow = () => roadMode === 1 ? 1200 : 800;

initThemeToggle('themeToggle');
buildDialGauge(document.getElementById('bleGauge1'), 'bleDial1', alarmDegNow());
buildDialGauge(document.getElementById('bleGauge2'), 'bleDial2', alarmDegNow());
const $=id=>document.getElementById(id), decoder=new TextDecoder(), encoder=new TextEncoder();
let device=null, statusChar=null, sensor1Char=null, sensor2Char=null, commandChar=null, replyChar=null;
let connected=false, busy=false, control=false, dualSupported=false, demoMode=false, demoStale=false;
let statusCombined=null, sensors=[null,null], lastAt=[0,0], lastCombined=0;
let lastKnown=[null,null], lastTrendPush=0;
let pending=null, session=0, suspended=false, wasStale=false, storageOK=true, events=[];
let lastKeys=['',''], nextCommandId=1, attempted=false;
const key='cargoalert.events.v1';
try { const stored=JSON.parse(localStorage.getItem(key)||'[]'); events=normalizeEvents(stored,Date.now()); }
catch { storageOK=false; }

let locSyncTimer = null;
async function sendBleSetting(text){
  if(!connected || !control || !commandChar || pending) return false;
  try {
    const bytes = encoder.encode(text);
    if(bytes.length > 48) return false;
    if(commandChar.writeValueWithResponse) await commandChar.writeValueWithResponse(bytes);
    else await commandChar.writeValue(bytes);
    return true;
  } catch { return false; }
}
function sanitizeBleLoc(text){
  return String(text || '').replace(/["\\<>\r\n\t]/g, '').trim().slice(0, 8) || '未標記';
}
async function syncSettingsToEsp32(){
  if(!connected || !control || !commandChar) return;
  const okM = await sendBleSetting(`MODE,${roadMode}`);
  const ok1 = await sendBleSetting(`LOC,1,${sanitizeBleLoc(cargoModel.formatLocation(1))}`);
  const ok2 = await sendBleSetting(`LOC,2,${sanitizeBleLoc(cargoModel.formatLocation(2))}`);
  const note = $('roadSyncNote');
  if(note && okM && ok1 && ok2){
    note.textContent = `已同步至 ESP32：${roadMode===1?'顛簸山路(5°/1200ms)':'一般道路(4°/800ms)'} · #1=${sanitizeBleLoc(cargoModel.formatLocation(1))}／#2=${sanitizeBleLoc(cargoModel.formatLocation(2))}`;
  }
}

const trendChart = createTrendChart({
  svgEl: $('trendSvg'),
  eventStripEl: $('trendEventStrip'),
  explainEl: $('trendExplain'),
  thresholdLabelEl: $('trendThrLabel'),
  onSelectEvent(ev) {
    $(`pickSensor${ev.sensorId}`)?.click();
  },
});
$('clearTrendBtn')?.addEventListener('click', () => trendChart.reset());

[1, 2].forEach(n => {
  const card = $(`bleCard${n}`);
  const focusTruck = () => {
    $(`pickSensor${n}`)?.click();
    $('cargoModelSection')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  card?.addEventListener('click', focusTruck);
  card?.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); focusTruck(); }
  });
});

let cargoModel = null;
function syncLocationBadges() {
  if (!cargoModel) return;
  const b1 = $('bleLoc1'), b2 = $('bleLoc2');
  if (b1) b1.textContent = cargoModel.formatLocation(1);
  if (b2) b2.textContent = cargoModel.formatLocation(2);
}

cargoModel = createCargoModel({
  containerId: 'cargoModelSection',
  onChange() {
    if (!cargoModel) return;
    syncLocationBadges();
    update();
    if(connected && control){
      clearTimeout(locSyncTimer);
      locSyncTimer = setTimeout(() => { void syncSettingsToEsp32(); }, 350);
    }
  },
  onSelectSensor(id) {
    $('bleCard1')?.classList.toggle('is-highlighted', id === 1);
    $('bleCard2')?.classList.toggle('is-highlighted', id === 2);
  },
});
syncLocationBadges();

function message(text, error=false){ $('message').textContent=text; $('message').classList.toggle('error',error); }
function calFeedback(text, error=false){ $('calFeedback').textContent=text; $('calFeedback').classList.toggle('error',error); }

function renderEvents(){
  $('events').replaceChildren();
  const filtered=filteredEvents();
  $('clearEvents').disabled=!events.length;
  $('exportEvents').disabled=!filtered.length;
  $('eventCount').textContent=`顯示 ${filtered.length} / ${events.length} 筆`;
  if(!filtered.length){
    const li=document.createElement('li'); li.className='empty-events';
    li.textContent=events.length?'此分類尚無事件，請切換其他分類。':'尚無事件。連線、狀態變化或重設基準時會產生紀錄。';
    $('events').append(li);
  }
  for(const e of filtered){
    const li=document.createElement('li'), time=document.createElement('time'), text=document.createElement('span'), type=document.createElement('span'), meta=document.createElement('small');
    time.textContent=new Date(e.at).toLocaleString('zh-TW',{hour12:false});
    time.dateTime=new Date(e.at).toISOString();
    text.textContent=e.text;
    type.className='event-type'; type.textContent=EVENT_TYPES[e.type]||e.type;
    meta.textContent=[e.state?`狀態：${STATES[e.state]||e.state}`:'',e.angle!==null?`角度：${e.angle>=0?'+':''}${e.angle.toFixed(1)}°`:''].filter(Boolean).join(' · ');
    li.append(type,time,text);
    if(meta.textContent) li.append(meta);
    $('events').append(li);
  }
}
function filteredEvents(){ const t=$('eventFilter').value; return t==='all'?events:events.filter(e=>e.type===t); }
function record(text, type=eventType(text), sample=null){
  const s = sample || statusCombined;
  events=normalizeEvents([{at:Date.now(),text,type,angle:s&&s.fault===0?s.angle:null,state:s?s.state:null},...events],Date.now());
  try{localStorage.setItem(key,JSON.stringify(events));}catch{storageOK=false;}
  renderEvents();
}
const alerts=createAlerts(record);

function bleToModelSample(id, s, fresh){
  if(!fresh || !s) return { sensorId: id, valid: false, calibrated: false, state: 'offline', delta: null, fault: 0 };
  const map = { N: 'normal', W: 'warning', T: 'confirming', A: 'alarm', E: 'sensor_error', U: 'uncalibrated' };
  return {
    sensorId: id,
    valid: s.fault === 0,
    calibrated: s.calibrated,
    state: s.fault ? 'sensor_error' : (map[s.state] || 'normal'),
    delta: s.angle,
    fault: s.fault,
  };
}

function renderBleSensor(idx, s, fresh){
  const n = idx + 1;
  const card = $(`bleCard${n}`), pill = $(`bleState${n}`), angleEl = $(`bleAngle${n}`);
  const svg = $(`bleGauge${n}`), subEl = $(`bleStatusText${n}`);
  const riskFill = $(`bleRiskFill${n}`), riskText = $(`bleRiskText${n}`);
  const staleTag = $(`bleStaleTag${n}`), lastSeenEl = $(`bleLastSeen${n}`);
  const dialPrefix = `bleDial${n}`;
  if(!svg) return;

  const fmtAgo = ts => {
    if(!ts) return '尚無資料';
    const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    const tstr = new Date(ts).toLocaleTimeString('zh-TW', { hour12: false });
    if(sec <= 2) return `${tstr}（剛剛）`;
    return `${tstr}（${sec} 秒前）`;
  };

  const setRisk = (deg, active) => {
    if(!riskFill || !riskText) return;
    const lim = alarmDegNow();
    if(!active || deg === null){ riskFill.setAttribute('width', '0'); riskFill.dataset.level = 'ok'; riskText.textContent = '—'; return; }
    const mag = Math.abs(deg), pct = Math.min(100, (mag / lim) * 100);
    riskFill.setAttribute('width', pct.toFixed(1));
    riskFill.dataset.level = mag >= lim ? 'alarm' : mag >= lim * 0.625 ? 'warn' : 'ok';
    riskText.textContent = `${mag.toFixed(1)}° / ${lim}°`;
  };

  // Record last valid known reading whenever fresh
  if(fresh && s && s.fault === 0 && s.calibrated && s.angle !== null){
    lastKnown[idx] = { angle: s.angle, state: s.state, at: lastAt[idx] || Date.now() };
  }
  const lk = lastKnown[idx];

  if((!connected && !demoMode) || !fresh){
    if(lk){
      const angleText = `${lk.angle >= 0 ? '+' : ''}${lk.angle.toFixed(1)}°`;
      card.dataset.state = 'stale';
      pill.dataset.state = 'stale';
      pill.textContent = (!connected && !demoMode) ? '已離線' : '資料過期';
      if(staleTag) staleTag.hidden = false;
      angleEl.textContent = angleText;
      subEl.textContent = '最後已知值（非即時）';
      if(lastSeenEl) lastSeenEl.textContent = `最後回報：${fmtAgo(lk.at)}`;
      setDialGauge(svg, dialPrefix, lk.angle, 'offline');
      setRisk(lk.angle, true);
      return;
    }
    card.dataset.state='offline'; pill.dataset.state='offline'; pill.textContent=(!connected && !demoMode)?'離線':'無訊號';
    if(staleTag) staleTag.hidden = true;
    angleEl.textContent='—'; subEl.textContent=n===1?'GPIO21/22':'GPIO25/26';
    if(lastSeenEl) lastSeenEl.textContent = '最後回報：尚無資料';
    setDialGauge(svg, dialPrefix, null, 'offline');
    setRisk(null, false);
    return;
  }
  if(staleTag) staleTag.hidden = true;
  if(!s){
    card.dataset.state='offline'; pill.dataset.state='offline'; pill.textContent=dualSupported?'讀取中':'未接';
    angleEl.textContent='—'; subEl.textContent=n===1?'GPIO21/22':'GPIO25/26';
    if(lastSeenEl) lastSeenEl.textContent = '最後回報：讀取中';
    setDialGauge(svg, dialPrefix, null, 'offline');
    setRisk(null, false);
    return;
  }
  const stMap = { N:'normal', W:'warning', T:'confirming', A:'alarm', E:'sensor_error', U:'uncalibrated' };
  const shortLabel = { N:'正常', W:'注意', T:'確認中', A:'鬆脫警報', E:'異常', U:'未校正' };
  const st = s.fault ? 'sensor_error' : !s.calibrated ? 'uncalibrated' : (stMap[s.state] || 'normal');
  const label = s.fault ? '異常' : !s.calibrated ? '未校正' : (shortLabel[s.state] || s.state);
  const validAngle = s.fault === 0 && s.calibrated && s.angle !== null;
  const angleText = validAngle ? `${s.angle >= 0 ? '+' : ''}${s.angle.toFixed(1)}°` : '—';

  card.dataset.state = st;
  pill.dataset.state = st;
  pill.textContent = label;
  angleEl.textContent = angleText;
  if(lastSeenEl) lastSeenEl.textContent = `最後回報：${fmtAgo(lastAt[idx])}`;
  setDialGauge(svg, dialPrefix, validAngle ? s.angle : null, validAngle ? st : 'offline');
  setRisk(s.angle, validAngle);

  if(!validAngle){
    subEl.textContent = s.fault ? (FAULTS[s.fault]||'感測異常') : '需重設基準';
    return;
  }
  subEl.textContent = st==='alarm' ? '鬆脫警報 · 貨車已標亮' : st==='confirming' ? `確認中 (${alarmHoldNow()}ms)` : '固定正常';
}

function renderRoadModeUi(){
  const lim = alarmDegNow(), hold = alarmHoldNow();
  $('roadNormal')?.setAttribute('aria-pressed', String(roadMode === 0));
  $('roadRough')?.setAttribute('aria-pressed', String(roadMode === 1));
  if($('roadModeBadge')) $('roadModeBadge').textContent = `${lim.toFixed(1)}° / ${hold}ms`;
  if($('bleMetricLimit1')) $('bleMetricLimit1').textContent = `門檻 ±${lim}°`;
  if($('bleMetricLimit2')) $('bleMetricLimit2').textContent = `門檻 ±${lim}°`;
  if($('bleRiskLimit1')) $('bleRiskLimit1').textContent = `門檻 ${lim}°`;
  if($('bleRiskLimit2')) $('bleRiskLimit2').textContent = `門檻 ${lim}°`;
  if($('thrNormalTxt')) $('thrNormalTxt').textContent = `變化 < ${lim}°`;
  if($('thrWarnTxt')) $('thrWarnTxt').textContent = `變化 ≥ ${lim}°，未滿 ${hold} ms`;
  if($('thrAlarmTxt')) $('thrAlarmTxt').textContent = `變化 ≥ ${lim}°，持續 ${hold} ms`;
  trendChart.setThreshold(lim, roadMode === 1 ? '顛簸山路' : '一般道路');
}

function renderPreTrip(s1, s2, fresh1, fresh2){
  const ok1 = !!(fresh1 && s1 && s1.fault === 0);
  const ok2 = !!(fresh2 && s2 && s2.fault === 0);
  const calOk = !!(ok1 && ok2 && s1.calibrated && s2.calibrated && s1.state === 'N' && s2.state === 'N');
  const alertOk = alerts.isAudioArmed();
  const setItem = (boxId, txtId, ok, txt) => {
    const b = $(boxId), t = $(txtId);
    if(b) b.dataset.ok = String(ok);
    if(t) t.textContent = txt;
  };
  setItem('ptS1', 'ptS1Text', ok1, ok1 ? `${cargoModel.formatLocation(1)} · 正常` : !fresh1 ? '未連線' : FAULTS[s1?.fault] || '異常');
  setItem('ptS2', 'ptS2Text', ok2, ok2 ? `${cargoModel.formatLocation(2)} · 正常` : !fresh2 ? '未連線' : FAULTS[s2?.fault] || '異常');
  setItem('ptCal', 'ptCalText', calOk, calOk ? `已歸零（< ${alarmDegNow()}°）` : (ok1 || ok2) ? '未歸零或超標' : '待資料');
  setItem('ptAlert', 'ptAlertText', alertOk, alertOk ? '已啟用' : '未啟用');
  const ready = ok1 && ok2 && calOk;
  const pill = $('preTripPill');
  if(pill){
    pill.dataset.ready = String(ready);
    pill.textContent = ready ? '安檢通過' : '待確認';
  }
  if($('ptSummary')){
    $('ptSummary').textContent = ready
      ? `可出車（${roadMode===1?'顛簸山路':'一般道路'} ${alarmDegNow()}° / ${alarmHoldNow()} ms）`
      : '雙側磁場正常且完成歸零後通過';
  }
}

function update(){
  const now = Date.now();
  const isLive = connected || demoMode;
  const fresh1 = demoMode ? (!!sensors[0] && !demoStale) : (connected && !suspended && !!sensors[0] && isFresh(lastAt[0], now));
  const fresh2 = demoMode ? (!!sensors[1] && !demoStale) : (connected && !suspended && !!sensors[1] && isFresh(lastAt[1], now));
  const anyFresh = fresh1 || fresh2 || (connected && !suspended && !!statusCombined && isFresh(lastCombined, now));
  const lastAny = Math.max(lastAt[0], lastAt[1], lastCombined);

  $('connectionText').textContent = demoMode ? '模擬運作中' : busy ? '連線中…' : connected ? (dualSupported ? '已連線 · 雙感知器' : '已連線 · 單感知器') : '未連線';
  $('connect').disabled = demoMode || busy || connected || !navigator.bluetooth || !isSecureContext;
  $('connect').textContent = busy ? '連線中…' : attempted && !connected ? '重新連接' : '連接裝置';
  $('connection').dataset.connected = String(isLive);
  $('disconnect').disabled = !connected && !busy;

  renderRoadModeUi();
  renderBleSensor(0, sensors[0], fresh1);
  renderBleSensor(1, sensors[1], fresh2);
  renderPreTrip(sensors[0], sensors[1], fresh1, fresh2);

  cargoModel.updateSensors([
    bleToModelSample(1, sensors[0], fresh1),
    bleToModelSample(2, sensors[1], fresh2),
  ], !anyFresh);

  if(anyFresh && now - lastTrendPush >= 550){
    lastTrendPush = now;
    trendChart.pushSample({
      ts: now,
      a1: fresh1 && sensors[0]?.fault === 0 && sensors[0]?.calibrated ? sensors[0].angle : null,
      a2: fresh2 && sensors[1]?.fault === 0 && sensors[1]?.calibrated ? sensors[1].angle : null,
      loc1: cargoModel.formatLocation(1),
      loc2: cargoModel.formatLocation(2),
      alarm1: Boolean(fresh1 && sensors[0]?.state === 'A'),
      alarm2: Boolean(fresh2 && sensors[1]?.state === 'A'),
    });
  }

  const s1 = sensors[0], s2 = sensors[1];
  const alarms = [];
  if(fresh1 && s1 && s1.fault===0 && s1.calibrated && s1.state==='A') alarms.push(`一號（${cargoModel.formatLocation(1)}）${s1.angle>=0?'+':''}${s1.angle.toFixed(1)}°`);
  if(fresh2 && s2 && s2.fault===0 && s2.calibrated && s2.state==='A') alarms.push(`二號（${cargoModel.formatLocation(2)}）${s2.angle>=0?'+':''}${s2.angle.toFixed(1)}°`);

  let overallCode = 'offline', overallText = '未連線', detailText = '連接 CargoAlert 或開啟展示模擬';
  if(isLive){
    if(!anyFresh){ overallCode='E'; overallText='資料逾時'; detailText='逾 3.5 秒無新封包，請確認裝置電源'; }
    else if(alarms.length){ overallCode='A'; overallText='束帶鬆脫警報'; detailText=`異常位置：${alarms.join('、')}`; }
    else if((fresh1 && s1?.fault) || (fresh2 && s2?.fault)){
      const bad = [];
      if(fresh1 && s1?.fault) bad.push(`一號：${FAULTS[s1.fault]}`);
      if(fresh2 && s2?.fault) bad.push(`二號：${FAULTS[s2.fault]}`);
      overallCode='E'; overallText='感測異常'; detailText=bad.join('；');
    } else if((fresh1 && s1?.state==='T') || (fresh2 && s2?.state==='T')){
      overallCode='T'; overallText='超標確認中'; detailText=`偏移達 ${alarmDegNow()}°，計時確認 ${alarmHoldNow()} ms`;
    } else if((fresh1 && !s1?.calibrated) || (fresh2 && !s2?.calibrated)){
      overallCode='U'; overallText='未校正基準'; detailText='拉緊雙側束帶後點選「重設基準值」';
    } else {
      overallCode='N'; overallText='雙側固定正常'; detailText=demoMode?'拖曳滑桿或模型節點測試警報與歸零':`門檻 ±${alarmDegNow()}° · ${alarmHoldNow()} ms 確認`;
    }
  }
  $('state').dataset.state = overallCode;
  $('state').textContent = overallText;
  $('stateDetail').textContent = detailText;
  $('liveBadge').textContent = demoMode ? '模擬中' : anyFresh ? '20 Hz 連線中' : connected ? '待資料' : '未連線';

  const calDesc = [];
  if(s1) calDesc.push(`一號 ${s1.calibrated?'已校正':'未校正'}`);
  if(s2) calDesc.push(`二號 ${s2.calibrated?'已校正':'未校正'}`);
  $('baseline').textContent = calDesc.length ? calDesc.join(' · ') : '未知';
  $('updated').textContent = lastAny ? new Date(lastAny).toLocaleTimeString('zh-TW',{hour12:false}) + (anyFresh?'':'（逾時）') : '無資料';

  const bothFault = isLive && (!s1 || s1.fault!==0) && (!s2 || s2.fault!==0);
  let baseReason = '';
  if(!isLive) baseReason = '請先連接裝置或開啟展示模擬';
  else if(!demoMode && !control) baseReason = '韌體不支援網頁校正指令';
  else if(pending) baseReason = '等待裝置回覆校正結果…';
  else if(!anyFresh) baseReason = '等待感測資料…';
  else if(bothFault) baseReason = '雙側感測異常，請檢查磁鐵位置';

  const canQuickCal = !baseReason;
  const reason = baseReason || (!$('tight').checked ? '勾選上方確認後可重設基準值' : '');

  if($('quickCalibrate')){
    $('quickCalibrate').disabled = !canQuickCal;
    $('quickCalibrate').textContent = pending ? '校正中…' : '重設基準值';
  }
  if($('headerCalibrate')){
    $('headerCalibrate').disabled = !canQuickCal;
    $('headerCalibrate').textContent = pending ? '校正中…' : '重設基準值';
  }
  $('calibrate').disabled = !!reason;
  $('calibrate').textContent = pending ? '校正中…' : '重設基準值';
  $('controlNote').textContent = reason || '就緒，點選「重設基準值」寫入雙側 0° 基準';
  $('controlNote').dataset.tone = reason ? '' : 'ok';

  if(connected && lastAny > 0 && !anyFresh && !wasStale){ alerts.unavailable(); record('感測資料過期：暫停顯示即時狀態。'); wasStale=true; }
  if(anyFresh) wasStale=false;
}

function acceptSensor(idx, value){
  try {
    const parsed = parseStatus(decoder.decode(value));
    sensors[idx] = parsed;
    lastAt[idx] = Date.now();
    suspended = false;
    const sk = `${parsed.state}:${parsed.fault}:${parsed.calibrated}`;
    if(sk !== lastKeys[idx]){
      const name = idx===0 ? `一號感知器（${cargoModel.formatLocation(1)}）` : `二號感知器（${cargoModel.formatLocation(2)}）`;
      record(`[${name}] ${parsed.fault ? '感測異常 · ' + FAULTS[parsed.fault] : STATES[parsed.state]}`, undefined, parsed);
      lastKeys[idx] = sk;
    }
    const nowMs = Date.now();
    const aS1 = sensors[0] && isFresh(lastAt[0], nowMs) ? sensors[0] : null;
    const aS2 = sensors[1] && isFresh(lastAt[1], nowMs) ? sensors[1] : null;
    if(connected) alerts.observeDual(aS1, aS2, cargoModel.formatLocation(1), cargoModel.formatLocation(2));
    update();
  } catch(e){
    message(e.message, true);
  }
}

function acceptCombined(value){
  try {
    const parsed = parseStatus(decoder.decode(value));
    statusCombined = parsed;
    lastCombined = Date.now();
    if(!dualSupported){
      sensors[0] = parsed;
      lastAt[0] = lastCombined;
      if(connected) alerts.observe(parsed);
    }
    update();
  } catch(e){
    message(e.message, true);
  }
}

function acceptReply(value){
  const reply = parseReply(decoder.decode(value));
  if(reply && pending && reply.id === pending.id && pending.session === session){
    clearTimeout(pending.timer);
    pending.resolve(reply.result);
  }
}

function cleanup(reason){
  alerts.reset();
  session++; connected=false; busy=false; control=false; dualSupported=false;
  sensors=[null,null]; statusCombined=null; lastAt=[0,0]; lastCombined=0; lastKeys=['',''];
  if(pending){
    clearTimeout(pending.timer);
    pending.reject(new Error('連線已中斷；校正結果未知。'));
    pending=null;
    calFeedback('連線已中斷，校正結果未知。', true);
  }
  statusChar=sensor1Char=sensor2Char=commandChar=replyChar=null;
  $('tight').checked=false;
  update(); message(reason);
}

async function connect(){
  if(busy||connected) return;
  alerts.reset(); attempted=true; busy=true; sensors=[null,null]; statusCombined=null; lastAt=[0,0]; lastCombined=0; lastKeys=['',''];
  $('calFeedback').textContent=''; update();
  message('請在藍牙選單選擇 CargoAlert。');
  const token = ++session;
  try {
    const chosen = await navigator.bluetooth.requestDevice({filters:[{services:[UUID.service]}]});
    if(token!==session) return;
    device = chosen;
    device.addEventListener('gattserverdisconnected',()=>{
      if(device===chosen && token===session){
        record('藍牙連線中斷。');
        cleanup('裝置已斷線；感測、蜂鳴器與 4G LINE 仍由 ESP32 獨立運作。');
      }
    },{once:true});
    const server = await device.gatt.connect();
    if(token!==session){ server.disconnect(); return; }
    const service = await server.getPrimaryService(UUID.service);
    const chars = await service.getCharacteristics();
    const byId = id => chars.find(c => c.uuid.toLowerCase() === id);

    statusChar = byId(UUID.status);
    sensor1Char = byId(UUID.sensor1);
    sensor2Char = byId(UUID.sensor2);
    commandChar = byId(UUID.command);
    replyChar = byId(UUID.reply);
    dualSupported = !!(sensor1Char && sensor2Char);
    control = !!(commandChar && replyChar);

    if(statusChar){
      statusChar.addEventListener('characteristicvaluechanged', e => { if(token===session) acceptCombined(e.target.value); });
      await statusChar.startNotifications();
      const init = await statusChar.readValue();
      if(init.byteLength) acceptCombined(init);
    }
    if(sensor1Char){
      sensor1Char.addEventListener('characteristicvaluechanged', e => { if(token===session) acceptSensor(0, e.target.value); });
      await sensor1Char.startNotifications();
      const v1 = await sensor1Char.readValue();
      if(v1.byteLength) acceptSensor(0, v1);
    }
    if(sensor2Char){
      sensor2Char.addEventListener('characteristicvaluechanged', e => { if(token===session) acceptSensor(1, e.target.value); });
      await sensor2Char.startNotifications();
      const v2 = await sensor2Char.readValue();
      if(v2.byteLength) acceptSensor(1, v2);
    }
    if(control){
      replyChar.addEventListener('characteristicvaluechanged', e => { if(token===session) acceptReply(e.target.value); });
      await replyChar.startNotifications();
    }
    if(token!==session){ server.disconnect(); return; }
    connected = true; busy = false; nextCommandId = 1 + Math.floor(Math.random()*9999);
    $('deviceName').textContent = device.name || 'CargoAlert';
    record(`已連接 ${device.name||'CargoAlert'}（${dualSupported?'雙感知器':'單感知器'}）。`, 'connection');
    message('');
    update();
    if(control) void syncSettingsToEsp32();
  } catch(e){
    if(token!==session) return;
    const cancelled = e.name === 'NotFoundError';
    const text = cancelled ? '已取消選擇裝置，可再次按「重新連接」。' : '連線失敗：' + e.message;
    cleanup(text); device?.gatt?.disconnect();
    record(cancelled?'取消選擇裝置。':'連線失敗。', 'connection');
    message(text, !cancelled);
  }
}

async function calibrate(force = false){
  if(!force && $('calibrate').disabled) return;
  if(demoMode){
    $('bleDemoS1').value = '0'; $('bleDemoS2').value = '0';
    $('tight').checked = false;
    applyBleDemo();
    record('展示模擬：雙側基準重設為 0.0°', 'calibration');
    calFeedback('模擬重設完成：雙側基準已歸零為 0.0°');
    return;
  }
  const id = nextCommandId, token = session;
  nextCommandId = nextCommandId % 9999 + 1;
  let resolve, reject;
  const answer = new Promise((r,j)=>{ resolve=r; reject=j; });
  answer.catch(()=>{});
  pending = { id, session: token, resolve, reject, timer: null };
  pending.timer = setTimeout(async()=>{
    if(!pending || pending.id!==id || token!==session) return;
    try { acceptReply(await replyChar.readValue()); } catch {}
    if(pending && pending.id===id) reject(new Error('未收到校正回覆，請確認裝置讀值'));
  }, 8000);
  update();
  calFeedback('傳送重設基準指令至 ESP32…');
  try {
    const bytes = encoder.encode(`CAL,${id}`);
    const write = commandChar.writeValueWithResponse ? commandChar.writeValueWithResponse(bytes) : commandChar.writeValue(bytes);
    await Promise.race([write, answer]);
    const result = await answer;
    if(token!==session) return;
    if(result === 'OK'){
      $('tight').checked = false;
      record('重設基準完成：雙側基準已寫入 NVS', 'calibration');
      calFeedback('重設基準完成：雙側基準已更新並存入 NVS');
    } else if(/^S([12])E([1-5])$/.test(result)){
      const [,sn,fc] = /^S([12])E([1-5])$/.exec(result);
      const msg = `部分重設未完成：${sn==='1'?'一號':'二號'}發生「${FAULTS[Number(fc)]||result}」（正常側已更新）`;
      record(msg, 'calibration');
      calFeedback(msg, true);
    } else if(result === 'LOCKED'){
      calFeedback('韌體為鎖定模式，請長按 GPIO27 或更新韌體', true);
    } else {
      calFeedback('重設失敗：' + result, true);
    }
  } catch(e){
    if(token===session){ calFeedback(e.message, true); record('重設基準結果未知：' + e.message, 'calibration'); }
  } finally {
    if(pending?.id===id){ clearTimeout(pending.timer); pending=null; }
    update();
  }
}

function applyBleDemo(){
  demoStale = false;
  const a1 = Number($('bleDemoS1').value), a2 = Number($('bleDemoS2').value);
  $('bleDemoV1').textContent = `${a1>=0?'+':''}${a1.toFixed(1)}°`;
  $('bleDemoV2').textContent = `${a2>=0?'+':''}${a2.toFixed(1)}°`;
  const lim = alarmDegNow();
  const mk = a => ({ state: Math.abs(a) >= lim ? 'A' : 'N', angle: a, fault: 0, calibrated: true });
  sensors = [mk(a1), mk(a2)];
  statusCombined = Math.abs(a2) > Math.abs(a1) ? sensors[1] : sensors[0];
  const ts = Date.now();
  lastAt = [ts, ts]; lastCombined = ts;
  lastTrendPush = ts;
  trendChart.pushSample({
    ts,
    a1, a2,
    loc1: cargoModel.formatLocation(1),
    loc2: cargoModel.formatLocation(2),
    alarm1: Math.abs(a1) >= lim,
    alarm2: Math.abs(a2) >= lim,
  });
  alerts.observeDual(sensors[0], sensors[1], cargoModel.formatLocation(1), cargoModel.formatLocation(2));
  update();
}
function setRoadMode(nextMode){
  roadMode = nextMode === 1 ? 1 : 0;
  try { localStorage.setItem(ROAD_KEY, String(roadMode)); } catch {}
  buildDialGauge(document.getElementById('bleGauge1'), 'bleDial1', alarmDegNow());
  buildDialGauge(document.getElementById('bleGauge2'), 'bleDial2', alarmDegNow());
  record(`切換防震動路況模式：${roadMode===1?'顛簸山路（5.0° / 1200ms）':'一般道路（4.0° / 800ms）'}。`, 'status');
  if(demoMode) applyBleDemo();
  else update();
  if(connected && control) void syncSettingsToEsp32();
}
$('roadNormal')?.addEventListener('click', ()=> setRoadMode(0));
$('roadRough')?.addEventListener('click', ()=> setRoadMode(1));
$('exportPreTrip')?.addEventListener('click', ()=>{
  const now = new Date();
  const s1 = sensors[0], s2 = sensors[1];
  const fmt = s => s && s.fault === 0 && s.calibrated && s.angle !== null ? `${s.angle>=0?'+':''}${s.angle.toFixed(1)}° (${STATES[s.state]||s.state})` : !s ? '未連線' : s.fault ? `異常(${FAULTS[s.fault]})` : '未校正';
  const lines = [
    'CargoAlert 出車前安全檢查紀錄（Pre-Trip Check）',
    `檢查時間：${now.toLocaleString('zh-TW',{hour12:false})}`,
    `檢查模式：${demoMode?'展示模擬':connected?'BLE 實體連線':'未連線'}`,
    `路況防震模式：${roadMode===1?'顛簸山路（5.0° / 1200ms / EMA 強化濾波）':'一般道路（4.0° / 800ms / EMA 標準濾波）'}`,
    `一號感知器（${cargoModel.formatLocation(1)}）：${fmt(s1)}`,
    `二號感知器（${cargoModel.formatLocation(2)}）：${fmt(s2)}`,
    `聲音／中文語音警報：${alerts.isAudioArmed()?'已啟用':'未啟用'}`,
    `總判定：${$('preTripPill')?.textContent || '未確認'}`,
  ];
  const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = `CargoAlert-PreTrip-${now.toISOString().slice(0,10)}.txt`; a.click();
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
  record('已匯出出車前安檢紀錄。', 'system');
});
$('bleDemoToggle')?.addEventListener('click', ()=>{
  demoMode = !demoMode;
  demoStale = false;
  $('bleDemoToggle').setAttribute('aria-pressed', String(demoMode));
  $('bleDemoToggle').textContent = demoMode ? '結束模擬' : '展示模擬';
  $('bleDemoPanel').hidden = !demoMode;
  if(demoMode){
    if(connected){ const c=device; cleanup('已切換至展示模擬'); c?.gatt?.disconnect(); }
    dualSupported = true;
    trendChart.seedDemoHistory(cargoModel.formatLocation(1), cargoModel.formatLocation(2));
    applyBleDemo();
    message('展示模擬中：可切換鬆脫情境、點選趨勢圖紅點查看超標組別，或測試資料過期');
  } else {
    alerts.reset(); sensors=[null,null]; statusCombined=null; lastAt=[0,0]; lastCombined=0;
    message('模擬已關閉，卡片保留最後已知值；點選「連接裝置」配對 ESP32');
    update();
  }
});
$('bleDemoS1')?.addEventListener('input', ()=> demoMode && applyBleDemo());
$('bleDemoS2')?.addEventListener('input', ()=> demoMode && applyBleDemo());
document.querySelectorAll('[data-bledemo]').forEach(btn => {
  btn.addEventListener('click', ()=>{
    if(!demoMode) return;
    const m = btn.dataset.bledemo;
    if(m==='stale'){
      demoStale = true;
      const oldTs = Date.now() - 12000;
      if(lastKnown[0]) lastKnown[0].at = oldTs;
      if(lastKnown[1]) lastKnown[1].at = oldTs;
      lastAt = [oldTs, oldTs]; lastCombined = oldTs;
      update();
      return;
    }
    if(m==='normal'){ $('bleDemoS1').value='0.4'; $('bleDemoS2').value='-0.3'; }
    else if(m==='alarm1'){ $('bleDemoS1').value='5.8'; $('bleDemoS2').value='-0.3'; }
    else if(m==='alarm2'){ $('bleDemoS1').value='0.4'; $('bleDemoS2').value='-6.4'; }
    else if(m==='both'){ $('bleDemoS1').value='5.8'; $('bleDemoS2').value='-6.4'; }
    applyBleDemo();
  });
});

function promptQuickCalibrate(){
  if($('tight')?.checked){
    void calibrate(true);
    return;
  }
  const dlg = $('calConfirmDialog');
  if(dlg && typeof dlg.showModal === 'function') dlg.showModal();
  else if(confirm('確認一號與二號束帶已拉緊，將目前角度重設為 0.0° 基準？')) void calibrate(true);
}

$('connect').addEventListener('click', connect);
$('disconnect').addEventListener('click', ()=>{ const c=device; cleanup('連線已中斷'); c?.gatt?.disconnect(); record('中斷藍牙連線','connection'); });
$('calibrate').addEventListener('click', ()=> void calibrate(false));
$('quickCalibrate')?.addEventListener('click', promptQuickCalibrate);
$('headerCalibrate')?.addEventListener('click', promptQuickCalibrate);
$('cancelCalDialog')?.addEventListener('click', ()=> $('calConfirmDialog')?.close());
$('confirmCalDialog')?.addEventListener('click', ()=>{
  $('calConfirmDialog')?.close();
  void calibrate(true);
});
$('tight').addEventListener('change', update);
$('eventFilter').addEventListener('change', renderEvents);
$('exportEvents').addEventListener('click', ()=>{
  const list=filteredEvents(); if(!list.length) return;
  const url=URL.createObjectURL(new Blob([eventsCSV(list)],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a'); a.href=url; a.download=`CargoAlert-events-${new Date().toISOString().slice(0,10)}.csv`; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  $('eventFeedback').textContent=`已匯出 ${list.length} 筆紀錄。`;
});
function clearEvents(){ events=[]; try{localStorage.removeItem(key);}catch{} renderEvents(); $('eventFeedback').textContent='已清除全部事件紀錄。'; }
$('clearEvents').addEventListener('click', ()=>{ if(!events.length) return; if(typeof $('clearDialog').showModal==='function') $('clearDialog').showModal(); else if(confirm('清除全部事件紀錄？')) clearEvents(); });
$('confirmClear').addEventListener('click', ()=>{ clearEvents(); $('clearDialog').close(); });
$('cancelClear').addEventListener('click', ()=>$('clearDialog').close());
document.addEventListener('visibilitychange', ()=>{ if(document.hidden){ alerts.unavailable(); suspended=true; update(); } else { suspended=false; update(); } });

const help = connectionHelp({secure:isSecureContext,bluetooth:!!navigator.bluetooth,userAgent:navigator.userAgent,platform:navigator.platform,touchPoints:navigator.maxTouchPoints});
$('compatibility').textContent = help.text;
$('iphoneHelp').hidden = !help.iphoneHelp;
$('copySiteAddress')?.addEventListener('click', async()=>{
  try{ await navigator.clipboard.writeText($('siteAddress').value); $('copyAddressResult').textContent='網址已複製。'; }
  catch{ $('copyAddressResult').textContent='請手動複製上方網址。'; }
});
renderEvents(); update();
setInterval(()=>{
  const trimmed=pruneEvents(events,Date.now());
  if(trimmed.length!==events.length){ events=trimmed; try{localStorage.setItem(key,JSON.stringify(events));}catch{} renderEvents(); }
  update();
}, 500);
