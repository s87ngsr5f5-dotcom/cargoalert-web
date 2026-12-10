import {initRoadMap} from './road-minimap.mjs';
import {connectionHelp} from './compatibility.mjs';
import {UUID,STATES,FAULTS,parseStatus,parseReply,parseWanReply,isFresh,pruneEvents} from './protocol.mjs?v=6.3';
import {createAlerts} from './alerts.mjs?v=6.9';
import {EVENT_TYPES,eventType,normalizeEvents,eventsCSV} from './experience.mjs';
import {createCargoModel,initThemeToggle} from './cargo-model.mjs?v=7.0';
import {buildDialGauge,setDialGauge} from './dial-gauge.mjs?v=6.9';
import {createTrendChart} from './trend-chart.mjs?v=6.9';
import {DEMO_ROADS,buildMapsUrl,loadSavedRoad,saveRoad,locateNearbyRoad,initWorkspaceTabs} from './road-locator.mjs?v=6.5';
import {
  statusBadgeText,
  formatRelativeAge,
  formatStrapName,
  formatOverallAlarmLine,
  describeLineDelivery,
  describeHumanAck,
  buildEventOneLiner,
} from './status-model.mjs?v=6.8';

const ROAD_KEY = 'cargoalert.roadmode.v1';
let roadMode = 0;
try { roadMode = localStorage.getItem(ROAD_KEY) === '1' ? 1 : 0; } catch {}
const alarmDegNow = () => roadMode === 1 ? 5 : 3;
const alarmHoldNow = () => roadMode === 1 ? 1200 : 800;

initThemeToggle('themeToggle');
const workspaceTabs = initWorkspaceTabs({ menuSelector: '#workspaceMenu', defaultTab: 'monitor' });
let currentRoad = loadSavedRoad();
buildDialGauge(document.getElementById('bleGauge1'), 'bleDial1', alarmDegNow());
buildDialGauge(document.getElementById('bleGauge2'), 'bleDial2', alarmDegNow());

const $=id=>document.getElementById(id), decoder=new TextDecoder(), encoder=new TextEncoder();
let device=null, statusChar=null, sensor1Char=null, sensor2Char=null, commandChar=null, replyChar=null;
let connected=false, busy=false, control=false, dualSupported=false, demoMode=false, demoStale=false;
let statusCombined=null, sensors=[null,null], lastAt=[0,0], lastCombined=0;
let lastKnown=[null,null], lastTrendPush=0;
let pending=null, session=0, suspended=false, wasStale=false, storageOK=true;
let wanState=null, lineTestBusy=false, lineFeedbackText='';
let events=[], demoEvents=[];
let lastKeys=['',''], nextCommandId=1, attempted=false;
let bleAlarmMuted=false, bleAlarmEpisodeSeq=0, bleAlarmEpisodeKey='';
let savedRoadBeforeDemo=null, savedRoadModeBeforeDemo=null;
let demoConfirmTimer=null;
const unresolvedAlarms = new Map(); // sensorId -> { id, loc, angle, at, episodeId }

const key='cargoalert.events.v1';
try { const stored=JSON.parse(localStorage.getItem(key)||'[]'); events=normalizeEvents(stored,Date.now()); }
catch { storageOK=false; }

let locSyncTimer = null;
let bleWriteChain = Promise.resolve();
let lastBleWriteAt = 0;
async function sendBleSetting(text){
  if(demoMode || !connected || !control || !commandChar || pending) return false;
  const bytes = encoder.encode(text);
  if(bytes.length > 48) return false;
  // 串列佇列＋節流（>=120ms），避免塞爆深度 4 的 ESP32 webQueue 與 GATT 併發衝突
  const run = async () => {
    if(demoMode || !connected || !control || !commandChar || pending) return false;
    const waitMs = Math.max(0, 120 - (Date.now() - lastBleWriteAt));
    if(waitMs > 0) await new Promise(r => setTimeout(r, waitMs));
    try {
      if(commandChar.writeValueWithResponse) await commandChar.writeValueWithResponse(bytes);
      else await commandChar.writeValue(bytes);
      lastBleWriteAt = Date.now();
      return true;
    } catch { return false; }
  };
  const task = bleWriteChain.then(run, run);
  bleWriteChain = task.catch(() => false);
  return task;
}
function sanitizeBleLoc(text){
  return String(text || '').replace(/["\\<>\r\n\t]/g, '').trim().slice(0, 8) || '未標記';
}
async function syncRoadModeToEsp32(){
  if(demoMode || !connected || !control || !commandChar) return;
  const okM = await sendBleSetting(`MODE,${roadMode}`);
  const note = $('roadSyncNote');
  if(note && okM){
    note.textContent = `已同步至 ESP32：${roadMode===1?'顛簸山路(5°/1200ms)':'一般道路(3°/800ms)'} · #1=${sanitizeBleLoc(cargoModel.formatLocation(1))}／#2=${sanitizeBleLoc(cargoModel.formatLocation(2))}`;
  }
}
async function syncLocationsToEsp32(){
  if(demoMode || !connected || !control || !commandChar) return;
  const ok1 = await sendBleSetting(`LOC,1,${sanitizeBleLoc(cargoModel.formatLocation(1))}`);
  const ok2 = await sendBleSetting(`LOC,2,${sanitizeBleLoc(cargoModel.formatLocation(2))}`);
  const note = $('roadSyncNote');
  if(note && ok1 && ok2){
    note.textContent = `已同步束帶位置至 ESP32：#1=${sanitizeBleLoc(cargoModel.formatLocation(1))}／#2=${sanitizeBleLoc(cargoModel.formatLocation(2))}`;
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
    workspaceTabs.activate('truck');
    $(`pickSensor${n}`)?.click();
  };
  card?.addEventListener('click', focusTruck);
  card?.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); focusTruck(); }
  });
});

const updateRoadMap = initRoadMap($('bleRoadMap'));
let roadRevision = 0;
let lastFix = null;
function renderRoadLocatorUi(){
  roadRevision++;
  const label = demoMode ? '試用路段' : currentRoad.source === 'preset' ? '快選參考點' : currentRoad === lastFix ? '本次手機定位' : '上次紀錄位置';
  updateRoadMap(currentRoad,label);
  const input = $('bleRoadInput'), status = $('bleRoadStatus');
  $('bleLocateRoadBtn').textContent = demoMode ? '顯示示例位置' : '定位目前位置';
  if(input && input.value !== currentRoad.roadName) input.value = currentRoad.roadName || '';
  if(status){
    if(currentRoad.roadName){
      status.textContent = `記錄路段：${currentRoad.roadName}`;
    } else {
      status.textContent = '未設定路段；可偵測或快選常用路段。';
    }
  }
}
if($('bleRoadPreset')){
  for(const r of DEMO_ROADS){
    const opt = document.createElement('option');
    opt.value = r.roadName;
    opt.textContent = r.roadName;
    $('bleRoadPreset').append(opt);
  }
  $('bleRoadPreset').addEventListener('change', e => {
    const val = e.target.value;
    if(!val) return;
    const hit = DEMO_ROADS.find(r => r.roadName === val);
    currentRoad = { roadName: val, lat: hit?.lat ?? null, lng: hit?.lng ?? null, source: 'preset' };
    if(!demoMode) saveRoad(currentRoad);
    renderRoadLocatorUi();
  });
}
$('bleRoadInput')?.addEventListener('input', e => {
  const val = e.target.value.trim().slice(0, 64);
  currentRoad = { roadName: val, lat: null, lng: null, source: val ? 'manual' : 'none' };
  if(!demoMode) saveRoad(currentRoad);
  renderRoadLocatorUi();
});
$('bleLocateRoadBtn')?.addEventListener('click', async () => {
  const btn = $('bleLocateRoadBtn'), st = $('bleRoadStatus');
  if(btn) btn.disabled = true;
  if(st) st.textContent = '正在取得定位並轉換為附近路名…';
  try {
    if(demoMode){
      currentRoad = { ...DEMO_ROADS[0], source: 'preset' };
    } else {
      const revision = roadRevision;
      const fix = await locateNearbyRoad({ allowWorkerApi: true, persist: false });
      if(revision !== roadRevision) return;
      currentRoad = lastFix = fix;
      saveRoad(fix);
    }
    renderRoadLocatorUi();
  } catch (err) {
    if(st) st.textContent = err?.message || '無法偵測定位，請直接快選或輸入附近路名。';
  } finally {
    if(btn) btn.disabled = false;
  }
});
renderRoadLocatorUi();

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
    // Refresh location labels on unresolved alarms
    for (const [id, info] of unresolvedAlarms.entries()) {
      info.loc = cargoModel.formatLocation(id);
    }
    update();
    if(connected && control && !demoMode){
      clearTimeout(locSyncTimer);
      locSyncTimer = setTimeout(() => { void syncLocationsToEsp32(); }, 350);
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
function setCalStage(text, tone='muted'){
  const el = $('bleCalStagePill');
  if(el){ el.textContent = text; el.dataset.tone = tone; }
}

function activeEventSource(){ return demoMode ? demoEvents : events; }
function filteredEvents(){
  const list = activeEventSource();
  const t = $('eventFilter').value;
  return t === 'all' ? list : list.filter(e => e.type === t);
}

function renderEvents(){
  const list = activeEventSource();
  const filtered = filteredEvents();
  $('events').replaceChildren();
  $('clearEvents').disabled = !list.length;
  $('exportEvents').disabled = !filtered.length;
  $('eventCount').textContent = demoMode ? `模擬 ${filtered.length} / ${list.length} 筆` : `${filtered.length} / ${list.length} 筆`;
  const alarmCount = list.filter(e => e.type === 'alarm').length;
  workspaceTabs.setBadge('analytics', alarmCount ? `${alarmCount} 警報` : (list.length ? `${list.length}` : ''), alarmCount ? 'err' : 'info');
  if($('eventModeNote')){
    $('eventModeNote').textContent = demoMode
      ? '試用模擬事件（不發送 LINE、不寫入正式紀錄）'
      : '本機正式事件紀錄';
  }
  if(!filtered.length){
    const li=document.createElement('li'); li.className='empty-events';
    li.textContent = list.length
      ? '此分類無事件。'
      : demoMode ? '尚無模擬事件，可點選「模擬前左鬆脫」測試。' : '尚無事件紀錄。';
    $('events').append(li);
    return;
  }
  for(const e of filtered){
    const li=document.createElement('li');
    if(e.simulated) li.classList.add('is-simulated-event');
    const time=document.createElement('time'), text=document.createElement('span'), type=document.createElement('span'), meta=document.createElement('small');
    time.textContent=new Date(e.at).toLocaleString('zh-TW',{hour12:false});
    time.dateTime=new Date(e.at).toISOString();
    text.textContent=e.text;
    type.className='event-type';
    type.textContent = e.simulated ? `模擬・${EVENT_TYPES[e.type]||e.type}` : (EVENT_TYPES[e.type]||e.type);

    const metaParts = [];
    if(e.angle !== null && e.angle !== undefined) metaParts.push(`角度：${e.angle>=0?'+':''}${e.angle.toFixed(1)}°`);
    if(e.lineDeliveryState){
      const d = describeLineDelivery(e.lineDeliveryState, e.acceptedMs);
      metaParts.push(`LINE：${d.text}`);
    }
    if(e.ackState && e.ackState !== 'none'){
      const a = describeHumanAck(e.ackState, e.ackMs, { simulated: !!e.simulated });
      metaParts.push(`人員確認：${a.text}`);
    }
    meta.textContent = metaParts.join(' · ');
    li.append(type,time,text);
    if(e.roadName){
      const roadLine = document.createElement('div');
      roadLine.className = 'event-road-line';
      const roadSpan = document.createElement('span');
      roadSpan.textContent = `路段：${e.roadName}`;
      roadLine.append(roadSpan);
      const mapUrl = buildMapsUrl(e.lat, e.lng);
      if(mapUrl){
        const link = document.createElement('a');
        link.href = mapUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'event-map-link';
        link.textContent = '查看地圖';
        roadLine.append(link);
      }
      li.append(roadLine);
    }
    if(meta.textContent) li.append(meta);
    $('events').append(li);
  }
}

function record(text, type=eventType(text), sample=null){
  // Strict isolation: NEVER mix simulated demo events into real persistent events!
  if(demoMode) return;
  const s = sample || statusCombined;
  events=normalizeEvents([{at:Date.now(),text,type,angle:s&&s.fault===0?s.angle:null,state:s?s.state:null,roadName:currentRoad.roadName||'',lat:currentRoad.lat,lng:currentRoad.lng},...events],Date.now());
  try{localStorage.setItem(key,JSON.stringify(events));}catch{storageOK=false;}
  renderEvents();
}

function recordDemoEvent({ type, sensorId, angle, state, eventLabel, lineDeliveryState = null, ackState = 'none' }){
  const now = Date.now();
  const loc = sensorId ? cargoModel.formatLocation(sensorId) : '';
  const summary = buildEventOneLiner({
    locationLabel: loc,
    sensorId,
    eventLabel,
    deliveryState: lineDeliveryState,
    acceptedMs: null,
    ackState,
    ackMs: null,
    simulated: true,
  });
  demoEvents.unshift({
    id: `demo:${now}:${Math.random().toString(16).slice(2,6)}`,
    at: now,
    type,
    sensorId,
    locationLabel: loc,
    eventLabel,
    text: summary,
    angle: Number.isFinite(angle) ? angle : null,
    state,
    roadName: currentRoad.roadName || DEMO_ROADS[0].roadName,
    lat: currentRoad.lat ?? DEMO_ROADS[0].lat,
    lng: currentRoad.lng ?? DEMO_ROADS[0].lng,
    simulated: true,
    lineDeliveryState,
    acceptedMs: null,
    ackState,
    ackMs: null,
  });
  demoEvents = demoEvents.slice(0, 30);
  renderEvents();
}

const alerts=createAlerts(record, {
  onMuteChange(m){
    bleAlarmMuted = !!m;
    update();
  },
});

function bleToModelSample(id, s, fresh){
  const unresolved = unresolvedAlarms.get(id);
  if(!fresh || !s){
    if(unresolved){
      return { sensorId: id, valid: true, calibrated: true, state: 'alarm', delta: unresolved.angle, fault: 0, preserveOnStale: true };
    }
    return { sensorId: id, valid: false, calibrated: false, state: 'offline', delta: null, fault: 0 };
  }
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

function resolveBleSensorState(idx, s, fresh){
  const lk = lastKnown[idx];
  const isLive = connected || demoMode;
  if(!isLive){
    return lk ? 'offline' : 'no_data';
  }
  if(!fresh){
    return lk ? 'stale' : (connected ? 'stale' : 'no_data');
  }
  if(!s) return 'no_data';
  if(s.fault) return 'sensor_error';
  if(!s.calibrated) return 'uncalibrated';
  const stMap = { N:'normal', W:'confirming', T:'confirming', A:'alarm', E:'sensor_error', U:'uncalibrated' };
  return stMap[s.state] || 'normal';
}

function renderBleSensor(idx, s, fresh, nowMs){
  const n = idx + 1;
  const card = $(`bleCard${n}`), pill = $(`bleState${n}`), angleEl = $(`bleAngle${n}`);
  const svg = $(`bleGauge${n}`), subEl = $(`bleStatusText${n}`);
  const riskFill = $(`bleRiskFill${n}`), riskText = $(`bleRiskText${n}`);
  const staleTag = $(`bleStaleTag${n}`), lastSeenEl = $(`bleLastSeen${n}`);
  const dialPrefix = `bleDial${n}`;
  if(!svg) return;

  const setRisk = (deg, active) => {
    if(!riskFill || !riskText) return;
    const lim = alarmDegNow();
    if(!active || deg === null){ riskFill.setAttribute('width', '0'); riskFill.dataset.level = 'ok'; riskText.textContent = '—'; return; }
    const mag = Math.abs(deg), pct = Math.min(100, (mag / lim) * 100);
    riskFill.setAttribute('width', pct.toFixed(1));
    riskFill.dataset.level = mag >= lim ? 'alarm' : mag >= lim * 0.625 ? 'warn' : 'ok';
    riskText.textContent = `${mag.toFixed(1)}° / ${lim}°`;
  };

  if(fresh && s && s.fault === 0 && s.calibrated && s.angle !== null){
    lastKnown[idx] = { angle: s.angle, state: s.state, at: lastAt[idx] || nowMs };
  }
  const lk = lastKnown[idx];
  const st = resolveBleSensorState(idx, s, fresh);
  const unresolved = unresolvedAlarms.get(n);

  if(st === 'offline' || st === 'stale' || st === 'no_data'){
    if(lk){
      const angleText = `${lk.angle >= 0 ? '+' : ''}${lk.angle.toFixed(1)}°`;
      // NEVER display stale/offline reading as live normal; keep unresolved alarm highlighted if present
      const visualState = unresolved ? 'alarm' : st;
      card.dataset.state = visualState;
      pill.dataset.state = visualState;
      pill.textContent = unresolved ? `${statusBadgeText('alarm')}（${statusBadgeText(st)}）` : statusBadgeText(st);
      if(staleTag) staleTag.hidden = false;
      angleEl.textContent = angleText;
      subEl.textContent = unresolved ? '未解除警報・最後已知值（非即時）' : '最後已知值（非即時，不代表目前正常）';
      if(lastSeenEl) lastSeenEl.textContent = `最後回報：${formatRelativeAge(lk.at, nowMs)}`;
      setDialGauge(svg, dialPrefix, lk.angle, unresolved ? 'alarm' : 'offline');
      setRisk(lk.angle, true);
      return;
    }
    card.dataset.state = st;
    pill.dataset.state = st;
    pill.textContent = statusBadgeText(st);
    if(staleTag) staleTag.hidden = true;
    angleEl.textContent = '—';
    subEl.textContent = st === 'stale' ? '逾時未收到感測封包' : '尚未連線或尚未回報';
    if(lastSeenEl) lastSeenEl.textContent = '最後回報：尚無資料';
    setDialGauge(svg, dialPrefix, null, 'offline');
    setRisk(null, false);
    return;
  }

  if(staleTag) staleTag.hidden = true;
  const validAngle = s.fault === 0 && s.calibrated && s.angle !== null;
  const angleText = validAngle ? `${s.angle >= 0 ? '+' : ''}${s.angle.toFixed(1)}°` : '—';

  card.dataset.state = st;
  pill.dataset.state = st;
  pill.textContent = statusBadgeText(st);
  angleEl.textContent = angleText;
  if(lastSeenEl) lastSeenEl.textContent = `最後回報：${formatRelativeAge(lastAt[idx], nowMs)}`;
  setDialGauge(svg, dialPrefix, validAngle ? s.angle : null, validAngle ? st : 'offline');
  setRisk(s.angle, validAngle);

  if(!validAngle){
    subEl.textContent = s.fault ? `感知器異常：${FAULTS[s.fault]||'請檢查磁鐵與線路'}` : '尚未歸零，請至出車前安檢執行';
    return;
  }
  subEl.textContent = st === 'alarm'
    ? `${formatStrapName(n, cargoModel.formatLocation(n))}鬆脫`
    : st === 'confirming'
      ? `角度超標，確認中（${alarmHoldNow()} ms）`
      : '束帶張力正常';
}

function renderRoadModeUi(){
  const lim = alarmDegNow(), hold = alarmHoldNow();
  $('roadNormal')?.setAttribute('aria-pressed', String(roadMode === 0));
  $('roadRough')?.setAttribute('aria-pressed', String(roadMode === 1));
  if($('roadModeBadge')) $('roadModeBadge').textContent = `${lim.toFixed(1)}° / ${hold} ms`;
  if($('bleMetricLimit1')) $('bleMetricLimit1').textContent = `門檻 ±${lim}°`;
  if($('bleMetricLimit2')) $('bleMetricLimit2').textContent = `門檻 ±${lim}°`;
  if($('bleRiskLimit1')) $('bleRiskLimit1').textContent = `門檻 ${lim}°`;
  if($('bleRiskLimit2')) $('bleRiskLimit2').textContent = `門檻 ${lim}°`;
  if($('thrNormalTxt')) $('thrNormalTxt').textContent = `< ${lim}°`;
  if($('thrWarnTxt')) $('thrWarnTxt').textContent = `≥ ${lim}°，未滿 ${hold} ms`;
  if($('thrAlarmTxt')) $('thrAlarmTxt').textContent = `≥ ${lim}°，持續 ${hold} ms`;
  trendChart.setThreshold(lim, roadMode === 1 ? '顛簸山路' : '一般道路');
}

function renderPreTrip(s1, s2, fresh1, fresh2){
  const ok1 = !!(fresh1 && s1 && s1.fault === 0 && s1.state !== 'A');
  const ok2 = !!(fresh2 && s2 && s2.fault === 0 && s2.state !== 'A');
  const calOk = !!(ok1 && ok2 && s1.calibrated && s2.calibrated && s1.state === 'N' && s2.state === 'N');
  const physicalChecked = !!$('tight')?.checked;
  const anyAlarm = unresolvedAlarms.size > 0 || (fresh1 && s1?.state === 'A') || (fresh2 && s2?.state === 'A');

  const setItem = (boxId, txtId, ok, tone, txt) => {
    const b = $(boxId), t = $(txtId);
    if(b){ b.dataset.ok = String(ok); b.dataset.tone = tone; }
    if(t) t.textContent = txt;
  };

  // 1) 感知器自檢
  const sensorTone = anyAlarm ? 'err' : calOk ? 'ok' : (fresh1 || fresh2) ? 'warn' : 'muted';
  const sensorMsg = anyAlarm
    ? '鬆脫警報中（鎖定歸零）'
    : calOk
      ? `雙側正常且已歸零（< ${alarmDegNow()}°）`
      : (fresh1 || fresh2)
        ? '感測異常、確認中或尚未歸零'
        : (lastKnown[0] || lastKnown[1]) ? '裝置離線或逾時（最後已知值）' : '待連接裝置';
  setItem('ptSensors', 'ptSensorsText', calOk && !anyAlarm, sensorTone, sensorMsg);

  // 2) 束帶實體已檢查
  setItem('ptPhysical', 'ptPhysicalText', physicalChecked, physicalChecked ? 'ok' : 'warn',
    physicalChecked ? '已確認雙側束帶拉緊' : '待人工確認束帶拉緊');

  // 3) 4G 回報
  if(demoMode){
    setItem('ptWan', 'ptWanText', false, 'muted', '試用模式（未連 4G）');
  } else if(connected && wanState){
    const wanOk = wanState.net && wanState.clk;
    setItem('ptWan', 'ptWanText', wanOk, wanOk ? 'ok' : 'warn',
      wanOk ? '4G 連線與校時正常' : wanState.net ? '4G 已連線，等待校時' : '未偵測到 4G 連線');
  } else {
    setItem('ptWan', 'ptWanText', false, 'muted',
      connected ? '可按「更新 4G 狀態」查詢' : '待藍牙連線查詢');
  }

  // 4) LINE 通知
  if(demoMode){
    setItem('ptLine', 'ptLineText', false, 'muted', '試用模式不外送 LINE');
  } else if(connected && wanState){
    const lineOk = wanState.cfg && wanState.http === 200;
    const lineMsg = !wanState.cfg
      ? '尚未設定 LINE 金鑰'
      : wanState.http === 200
        ? 'LINE 平台已受理（HTTP 200）'
        : wanState.http > 0
          ? `最後回應 HTTP ${wanState.http}`
          : '金鑰已設定，可發送測試';
    setItem('ptLine', 'ptLineText', lineOk, lineOk ? 'ok' : wanState.cfg ? 'warn' : 'err', lineMsg);
  } else {
    setItem('ptLine', 'ptLineText', false, 'muted', '連線後可發送 4G LINE 測試');
  }

  const deviceSelfCheckOk = ok1 && ok2 && calOk && !anyAlarm;
  const localReady = deviceSelfCheckOk && physicalChecked && !demoMode;
  const pill = $('preTripPill');
  if(pill){
    pill.dataset.ready = String(localReady);
    pill.textContent = anyAlarm
      ? '▲ 警報中・禁止出車'
      : demoMode
        ? (deviceSelfCheckOk && physicalChecked ? '模擬檢核完成' : '模擬待檢查')
        : localReady
          ? '✓ 安檢通過'
          : deviceSelfCheckOk
            ? '待確認束帶'
            : '待檢查';
  }
  if($('ptSummary')){
    $('ptSummary').textContent = anyAlarm
      ? '鬆脫警報期間禁止歸零，請先停車檢查實體束帶。'
      : demoMode
        ? '本機試用模式，不連動實機控制與外部推播。'
        : localReady
          ? `雙側自檢與束帶確認完成（${roadMode===1?'顛簸山路':'一般道路'} ${alarmDegNow()}° / ${alarmHoldNow()} ms），可匯出安檢紀錄。`
          : deviceSelfCheckOk
            ? '讀值正常，請人工拉緊束帶後勾選確認。'
            : '出車前請確認感知器、實體束帶、4G 與 LINE 四項狀態。';
  }
}

function syncUnresolvedAlarms(s1, s2, fresh1, fresh2, nowMs){
  const check = (id, s, fresh) => {
    if(!fresh || !s) return; // NEVER auto-clear unresolved alarm on disconnect or timeout!
    if(s.fault === 0 && s.calibrated && s.state === 'A'){
      const prev = unresolvedAlarms.get(id);
      if(!prev){
        bleAlarmEpisodeSeq++;
        unresolvedAlarms.set(id, { id, loc: cargoModel.formatLocation(id), angle: s.angle, at: lastAt[id - 1] || nowMs, episodeId: bleAlarmEpisodeSeq });
      } else {
        prev.loc = cargoModel.formatLocation(id);
        prev.angle = s.angle;
        prev.at = lastAt[id - 1] || nowMs;
      }
    } else if(s.fault === 0 && s.calibrated && s.state === 'N'){
      unresolvedAlarms.delete(id);
    }
  };
  check(1, s1, fresh1);
  check(2, s2, fresh2);
}

function update(){
  const now = Date.now();
  const isLive = connected || demoMode;
  const fresh1 = demoMode ? (!!sensors[0] && !demoStale) : (connected && !suspended && !!sensors[0] && isFresh(lastAt[0], now));
  const fresh2 = demoMode ? (!!sensors[1] && !demoStale) : (connected && !suspended && !!sensors[1] && isFresh(lastAt[1], now));
  const anyFresh = fresh1 || fresh2 || (connected && !suspended && !!statusCombined && isFresh(lastCombined, now));
  const lastAny = Math.max(lastAt[0], lastAt[1], lastCombined, lastKnown[0]?.at || 0, lastKnown[1]?.at || 0);

  if($('demoFixedBanner')) $('demoFixedBanner').hidden = !demoMode;
  $('connectionText').textContent = demoMode ? '免裝置試用中（模擬資料）' : busy ? '藍牙連線中…' : connected ? (dualSupported ? '藍牙已連線 · 雙感知器' : '藍牙已連線 · 單感知器') : '未連線';
  $('connect').disabled = demoMode || busy || connected || !navigator.bluetooth || !isSecureContext;
  $('connect').textContent = busy ? '連線中…' : attempted && !connected ? '重新連接裝置' : '連接藍牙';
  $('connection').dataset.connected = String(isLive);
  $('disconnect').disabled = !connected && !busy;

  syncUnresolvedAlarms(sensors[0], sensors[1], fresh1, fresh2, now);
  renderRoadModeUi();
  renderBle4gUi();
  renderBleSensor(0, sensors[0], fresh1, now);
  renderBleSensor(1, sensors[1], fresh2, now);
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
  const liveAlarms = [];
  if(fresh1 && s1 && s1.fault===0 && s1.calibrated && s1.state==='A') liveAlarms.push({ id: 1, loc: cargoModel.formatLocation(1), angle: s1.angle });
  if(fresh2 && s2 && s2.fault===0 && s2.calibrated && s2.state==='A') liveAlarms.push({ id: 2, loc: cargoModel.formatLocation(2), angle: s2.angle });
  const activeAlarms = liveAlarms.length ? liveAlarms : [...unresolvedAlarms.values()];
  const isUnresolvedStale = !liveAlarms.length && activeAlarms.length > 0 && (!isLive || !anyFresh);

  let overallState = 'no_data', overallText = statusBadgeText('no_data'), detailText = '請連接藍牙裝置或開啟免裝置試用。';
  if(activeAlarms.length){
    overallState = 'alarm';
    overallText = statusBadgeText('alarm');
    detailText = formatOverallAlarmLine(activeAlarms, lastAny, now, {
      unresolved: isUnresolvedStale,
      freshnessTag: !isLive ? '裝置已離線' : '資料逾時',
      muted: bleAlarmMuted,
    });
  } else if(!isLive){
    if(lastAny > 0){
      overallState = 'offline';
      overallText = statusBadgeText('offline');
      detailText = `裝置已離線（最後回報 ${formatRelativeAge(lastAny, now)}），卡片僅顯示最後已知值。`;
    }
  } else if(!anyFresh){
    overallState = 'stale';
    overallText = statusBadgeText('stale');
    detailText = `資料逾時（最後回報 ${formatRelativeAge(lastAny, now)}），請確認裝置電源或連線。`;
  } else if((fresh1 && s1?.fault) || (fresh2 && s2?.fault)){
    const bad = [];
    if(fresh1 && s1?.fault) bad.push(`${formatStrapName(1, cargoModel.formatLocation(1))}：${FAULTS[s1.fault]}`);
    if(fresh2 && s2?.fault) bad.push(`${formatStrapName(2, cargoModel.formatLocation(2))}：${FAULTS[s2.fault]}`);
    overallState = 'sensor_error';
    overallText = statusBadgeText('sensor_error');
    detailText = `${bad.join('；')}｜最後回報 ${formatRelativeAge(lastAny, now)}`;
  } else if((fresh1 && s1?.state==='T') || (fresh2 && s2?.state==='T')){
    overallState = 'confirming';
    overallText = statusBadgeText('confirming');
    detailText = `偏移達 ${alarmDegNow()}°，確認中（${alarmHoldNow()} ms）｜最後回報 ${formatRelativeAge(lastAny, now)}`;
  } else if((fresh1 && !s1?.calibrated) || (fresh2 && !s2?.calibrated)){
    overallState = 'uncalibrated';
    overallText = statusBadgeText('uncalibrated');
    detailText = '尚未完成基準歸零，請至下方「出車前安檢」確認束帶拉緊後歸零。';
  } else {
    overallState = 'normal';
    overallText = statusBadgeText('normal');
    detailText = `雙側束帶固定正常｜最後回報 ${formatRelativeAge(lastAny, now)}${demoMode ? '（模擬資料）' : ''}`;
  }

  $('state').dataset.state = overallState;
  $('state').textContent = overallText;
  $('stateDetail').textContent = detailText;
  if($('overallStatusBar')) $('overallStatusBar').dataset.state = overallState;
  if($('heroFreshnessLine')){
    $('heroFreshnessLine').textContent = lastAny
      ? `最後回報：${formatRelativeAge(lastAny, now)}${!anyFresh && isLive ? '（資料逾時・最後已知值）' : !isLive ? '（裝置離線・最後已知值）' : demoMode ? '（本機展示中）' : '（即時連線中）'}`
      : '最後回報：尚無資料';
  }
  const badge = $('liveBadge');
  if(badge){
    badge.dataset.state = overallState;
    badge.textContent = demoMode ? (demoStale ? '⏱ 資料逾時' : '展示模式') : anyFresh ? '✓ 即時連線中' : connected ? '⏱ 資料逾時' : lastAny ? '– 已離線' : '○ 尚無資料';
  }

  // Persistent alarm banner (3 independent states: 束帶警報 / 網頁靜音 / LINE 確認)
  const banner = $('alarmBanner');
  if(banner && banner.dataset.test !== 'true'){
    if(activeAlarms.length){
      const epKey = activeAlarms.map(a => `${a.id}:${unresolvedAlarms.get(a.id)?.episodeId || 0}`).join(',');
      if(bleAlarmEpisodeKey !== epKey){
        bleAlarmEpisodeKey = epKey;
        bleAlarmMuted = false;
        alerts.clearMute();
      }
      banner.hidden = false;
      banner.dataset.unresolved = 'true';
      banner.dataset.muted = String(bleAlarmMuted);
      $('alarmTitle').textContent = formatOverallAlarmLine(activeAlarms, lastAny, now, {
        unresolved: isUnresolvedStale,
        freshnessTag: !isLive ? '目前離線' : '目前資料逾時',
        muted: bleAlarmMuted,
      });
      const angleDetails = activeAlarms.map(a => `${formatStrapName(a.id, a.loc)} ${a.angle>=0?'+':''}${a.angle.toFixed(1)}°`).join('；');
      $('alarmText').textContent = isUnresolvedStale
        ? `${angleDetails}。最後回報有鬆脫，目前狀態未知；斷線、逾時或靜音皆不會自動解除警報，請安全停車檢查實體束帶。`
        : `${angleDetails}，請安全停車檢查固定束帶。`;
      if($('bleChipAlarm')){
        $('bleChipAlarm').textContent = isUnresolvedStale
          ? `束帶警報：最後回報有鬆脫（目前狀態未知${bleAlarmMuted ? '・已靜音' : ''}）`
          : bleAlarmMuted ? '束帶警報：鬆脫中・已靜音' : '束帶警報：鬆脫中';
      }
      if($('bleChipMute')){
        $('bleChipMute').dataset.chip = bleAlarmMuted ? 'muted' : 'active';
        $('bleChipMute').textContent = bleAlarmMuted ? '網頁聲音：已靜音（警報未解除）' : '網頁聲音：未靜音';
      }
      if($('bleChipLine')){
        const latestSim = demoMode ? demoEvents.find(e => e.type === 'alarm') : null;
        if(demoMode && latestSim){
          const acked = latestSim.ackState === 'acknowledged';
          $('bleChipLine').dataset.chip = acked ? 'acked' : 'wait';
          $('bleChipLine').textContent = acked ? 'LINE 確認：已確認收到（不等於束帶已處理）' : 'LINE 確認：尚未確認';
        } else {
          $('bleChipLine').dataset.chip = 'wait';
          $('bleChipLine').textContent = 'LINE 確認：請於 4G 頁查看（藍牙頁不代發）';
        }
      }
      if($('ackAlarm')){
        $('ackAlarm').textContent = bleAlarmMuted ? '已靜音（僅停聲音）' : '僅靜音';
      }
    } else {
      banner.dataset.unresolved = 'false';
      banner.dataset.muted = 'false';
      banner.hidden = true;
      bleAlarmMuted = false;
      bleAlarmEpisodeKey = '';
      if($('ackAlarm')) $('ackAlarm').textContent = '僅靜音';
    }
  }

  const calDesc = [];
  if(s1) calDesc.push(`一號 ${s1.calibrated?'已歸零':'未歸零'}`);
  if(s2) calDesc.push(`二號 ${s2.calibrated?'已歸零':'未歸零'}`);
  $('baseline').textContent = calDesc.length ? calDesc.join(' · ') : '尚無資料';
  $('updated').textContent = lastAny ? `${new Date(lastAny).toLocaleTimeString('zh-TW',{hour12:false})}（${formatRelativeAge(lastAny, now)}）` : '尚無資料';

  // P1 Single formal calibration entry safety lock:
  // Block real calibration when offline, stale, sensor error, or alarm!
  const anyAlarmOrFault = activeAlarms.length > 0 || (fresh1 && s1?.fault) || (fresh2 && s2?.fault);
  let reason = '';
  if(!isLive) reason = '離線中禁止實機歸零，請先連接裝置';
  else if(!demoMode && !control) reason = '韌體不支援網頁校正指令';
  else if(pending) reason = '命令已送出，等待 ESP32 確認回覆…';
  else if(!anyFresh) reason = '資料逾時中禁止實機歸零，請等待恢復即時回報';
  else if(anyAlarmOrFault) reason = '警報或異常期間禁止歸零，請先停車檢查束帶';
  else if(!$('tight').checked) reason = '請先勾選確認束帶已拉緊，再執行歸零';

  $('calibrate').disabled = !!reason;
  $('calibrate').textContent = pending ? '等待裝置確認…' : demoMode ? '模擬重設基準（不控制實機）' : '重設基準值（寫入 0°）';
  $('controlNote').textContent = reason || (demoMode ? '模擬就緒（不呼叫實機控制）' : '就緒，點選後送出命令並等待 ESP32 確認');
  $('controlNote').dataset.tone = reason ? '' : 'ok';

  if(connected && lastAny > 0 && !anyFresh && !wasStale){
    alerts.unavailable();
    record('感測資料逾時：保留最後已知值，未清除未解除警報。');
    wasStale = true;
  }
  if(anyFresh) wasStale = false;
}

function acceptSensor(idx, value){
  try {
    const parsed = parseStatus(decoder.decode(value));
    sensors[idx] = parsed;
    lastAt[idx] = Date.now();
    suspended = false;
    const sk = `${parsed.state}:${parsed.fault}:${parsed.calibrated}`;
    if(sk !== lastKeys[idx]){
      const name = formatStrapName(idx + 1, cargoModel.formatLocation(idx + 1));
      record(`[${name}] ${parsed.fault ? '感知器異常 · ' + FAULTS[parsed.fault] : STATES[parsed.state]}`, undefined, parsed);
      lastKeys[idx] = sk;
    }
    const nowMs = Date.now();
    const aS1 = sensors[0] && isFresh(lastAt[0], nowMs) ? sensors[0] : null;
    const aS2 = sensors[1] && isFresh(lastAt[1], nowMs) ? sensors[1] : null;
    if(connected) alerts.observeDual(aS1, aS2, cargoModel.formatLocation(1), cargoModel.formatLocation(2), { demo: false });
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
      const sk = `${parsed.state}:${parsed.fault}:${parsed.calibrated}`;
      if(sk !== lastKeys[0]){
        const name = formatStrapName(1, cargoModel.formatLocation(1));
        record(`[${name}] ${parsed.fault ? '感知器異常 · ' + FAULTS[parsed.fault] : STATES[parsed.state]}`, undefined, parsed);
        lastKeys[0] = sk;
      }
      if(connected) alerts.observe(parsed);
    }
    update();
  } catch(e){
    message(e.message, true);
  }
}

function setBleLineFeedback(text, isError = false){
  lineFeedbackText = text || '';
  for(const id of ['bleLineFeedback', 'engLineFeedback']){
    const el = $(id);
    if(!el) continue;
    el.textContent = lineFeedbackText;
    el.dataset.error = String(!!isError);
  }
}

function renderBle4gUi(){
  const canControl = connected && control && !demoMode;
  const busyNow = lineTestBusy || !!pending;
  const btnDisabled = !canControl || busyNow;
  for(const id of ['bleLineTestBtn', 'engLineTestBtn']){
    const btn = $(id);
    if(!btn) continue;
    btn.disabled = btnDisabled;
    btn.textContent = lineTestBusy ? '正在命令 ESP32 發送 4G LINE…' : '透過 4G 發送 LINE 測試';
  }
  for(const id of ['bleWanRefreshBtn', 'engWanRefreshBtn']){
    const btn = $(id);
    if(btn) btn.disabled = btnDisabled;
  }

  let pillText = '未連線', pillTone = 'muted';
  if(demoMode){
    pillText = '展示模式（停用）';
  } else if(!connected){
    pillText = '未連線';
  } else if(!control){
    pillText = '韌體不支援';
    pillTone = 'warn';
  } else if(!wanState){
    pillText = '藍牙已連 · 待查詢';
    pillTone = 'muted';
  } else if(wanState.net && wanState.clk && wanState.cfg){
    pillText = wanState.http === 200 ? '4G 就緒 · LINE 200' : '4G 就緒 · 可發送';
    pillTone = 'ok';
  } else if(!wanState.cfg){
    pillText = '未設定 LINE 金鑰';
    pillTone = 'err';
  } else {
    pillText = wanState.net ? '4G 已連 · 等待校時' : '等待 4G SIM／網路';
    pillTone = 'warn';
  }
  for(const id of ['bleWanPill', 'engWanPill']){
    const p = $(id);
    if(p){ p.textContent = pillText; p.dataset.tone = pillTone; }
  }
  if($('engWanNet')) $('engWanNet').textContent = !connected ? '—' : !wanState ? '尚未查詢' : wanState.net ? '已連線' : '未連線（查 SIM／訊號）';
  if($('engWanClk')) $('engWanClk').textContent = !connected ? '—' : !wanState ? '尚未查詢' : wanState.clk ? '已校時' : '等待中';
  if($('engWanCfg')) $('engWanCfg').textContent = !connected ? '—' : !wanState ? '尚未查詢' : wanState.cfg ? '已設定' : '未設定';
  if($('engWanHttp')) $('engWanHttp').textContent = !connected ? '—' : !wanState ? '尚未查詢' : wanState.http > 0 ? `HTTP ${wanState.http}` : '尚未發送';

  if(!lineFeedbackText){
    const defaultMsg = demoMode
      ? '試用模式下不觸發 4G LINE 外送。'
      : connected
        ? '藍牙已連線，可透過 4G 發送 LINE 測試卡片。'
        : '連接藍牙後可透過 4G 發送 LINE 測試。';
    for(const id of ['bleLineFeedback', 'engLineFeedback']){
      const el = $(id);
      if(el){ el.textContent = defaultMsg; el.dataset.error = 'false'; }
    }
  }
}

async function queryWanStatus({ silent = false } = {}){
  if(demoMode || !connected || !control || !commandChar || pending) return false;
  if(!silent) setBleLineFeedback('正在向 ESP32 查詢 4G 網路與 LINE 狀態…');
  const ok = await sendBleSetting('WAN');
  if(!ok && !silent) setBleLineFeedback('查詢 4G 狀態失敗，請確認藍牙連線正常。', true);
  return ok;
}

async function sendBleLineTest(){
  if(demoMode){
    setBleLineFeedback('免裝置試用模式不透過 4G 外送真實 LINE 訊息。');
    return;
  }
  if(!connected || !control || !commandChar || pending || lineTestBusy) return;
  const id = nextCommandId, token = session;
  nextCommandId = nextCommandId % 9999 + 1;
  let resolve, reject;
  const answer = new Promise((r,j)=>{ resolve=r; reject=j; });
  answer.catch(()=>{});
  lineTestBusy = true;
  pending = { id, session: token, kind: 'line', resolve, reject, timer: null };
  pending.timer = setTimeout(async()=>{
    if(!pending || pending.id!==id || token!==session) return;
    try { acceptReply(await replyChar.readValue()); } catch {}
    if(pending && pending.id===id) reject(new Error('等待 ESP32 回覆逾時；若為舊版韌體請重新燒錄最新 ESP32 程式'));
  }, 8000);
  setBleLineFeedback('已透過藍牙送出 4G LINE 測試指令，等待 ESP32 回覆…');
  update();
  try {
    const bytes = encoder.encode(`LINE,${id}`);
    const write = commandChar.writeValueWithResponse ? commandChar.writeValueWithResponse(bytes) : commandChar.writeValue(bytes);
    await Promise.race([write, answer]);
    const result = await answer;
    if(token !== session) return;
    if(result === 'LINEOK'){
      setBleLineFeedback('ESP32 已透過 4G 排隊發送 LINE 測試訊息，請在手機 LINE 確認（約 3 秒後自動更新 HTTP 狀態）。');
      record('透過藍牙觸發 ESP32 執行 4G LINE 測試訊息（已排隊發送）。', 'notification');
      setTimeout(()=>{ if(token === session && connected) void queryWanStatus({ silent: true }); }, 3500);
    } else if(result === 'LINENET'){
      setBleLineFeedback('ESP32 已排隊 LINE 測試訊息，但 4G 網路尚未就緒（請確認 SIM 卡與 4G 訊號，連線後將自動補發）。', true);
      record('已排隊 4G LINE 測試，等待 ESP32 4G 網路就緒。', 'notification');
      setTimeout(()=>{ if(token === session && connected) void queryWanStatus({ silent: true }); }, 3500);
    } else if(result === 'LINECFG'){
      setBleLineFeedback('ESP32 尚未設定 LINE Token 或收件人 ID，請檢查韌體 secrets.h。', true);
      record('4G LINE 測試未發送：ESP32 未設定 LINE 金鑰。', 'notification');
    } else if(result === 'BAD'){
      setBleLineFeedback('ESP32 回覆不支援此指令（BAD）：請重新燒錄最新版 ESP32 韌體。', true);
    } else {
      setBleLineFeedback(`ESP32 回覆異常：${result}`, true);
    }
  } catch(e){
    if(token === session){
      setBleLineFeedback(e.message, true);
      record(`4G LINE 測試失敗：${e.message}`, 'notification');
    }
  } finally {
    lineTestBusy = false;
    if(pending?.id === id){ clearTimeout(pending.timer); pending = null; }
    update();
  }
}

function acceptReply(value){
  const raw = decoder.decode(value);
  const wan = parseWanReply(raw);
  if(wan){
    wanState = { ...wan, at: Date.now() };
    if(wan.http === 200){
      setBleLineFeedback('4G 狀態已更新：4G 網路正常，LINE 平台已受理（HTTP 200）。');
    } else if(wan.net && wan.clk){
      setBleLineFeedback('4G 狀態已更新：4G 網路與校時正常，可隨時按「透過 4G 發送 LINE 測試」。');
    } else if(!wan.cfg){
      setBleLineFeedback('4G 狀態已更新：ESP32 尚未設定 LINE 金鑰。', true);
    } else {
      setBleLineFeedback('4G 狀態已更新：ESP32 等待 4G 網路或 SIM 卡就緒中。', true);
    }
    update();
    return;
  }
  const reply = parseReply(raw);
  if(reply && pending && (reply.id === pending.id || (reply.id === 0 && reply.result === 'BAD')) && pending.session === session){
    clearTimeout(pending.timer);
    pending.resolve(reply.result);
  }
}

function cleanup(reason){
  alerts.unavailable();
  session++; connected=false; busy=false; control=false; dualSupported=false;
  wanState=null; lineTestBusy=false; lineFeedbackText='';
  sensors=[null,null]; statusCombined=null; lastAt=[0,0]; lastCombined=0; lastKeys=['',''];
  if(pending){
    clearTimeout(pending.timer);
    const wasLine = pending.kind === 'line';
    pending.reject(new Error(wasLine ? '連線已中斷；4G LINE 測試結果未知。' : '連線已中斷；裝置是否完成歸零未知。'));
    pending=null;
    if(!wasLine){
      setCalStage('逾時或失敗', 'err');
      calFeedback('連線已中斷，歸零結果未知。', true);
    }
  }
  statusChar=sensor1Char=sensor2Char=commandChar=replyChar=null;
  $('tight').checked=false;
  update(); message(reason);
}

async function connect(){
  if(busy||connected||demoMode) return;
  alerts.reset(); attempted=true; busy=true; sensors=[null,null]; statusCombined=null; lastAt=[0,0]; lastCombined=0; lastKeys=['',''];
  $('calFeedback').textContent=''; setCalStage('待命', 'muted'); update();
  message('請在藍牙選單選擇 CargoAlert。');
  const token = ++session;
  try {
    const chosen = await navigator.bluetooth.requestDevice({filters:[{services:[UUID.service]}]});
    if(token!==session) return;
    device = chosen;
    device.addEventListener('gattserverdisconnected',()=>{
      if(device===chosen && token===session){
        record('藍牙連線中斷（保留最後已知值與未解除警報）。', 'connection');
        cleanup('裝置已斷線；卡片保留最後已知值，感測、蜂鳴器與 4G LINE 仍由 ESP32 獨立運作。');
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
    if(control){
      // 連線後僅做唯讀狀態查詢，不自動連發 MODE/LOC 覆寫 ESP32 NVS Flash（使用者變更設定時才單筆送出）
      void queryWanStatus({ silent: true });
    }
  } catch(e){
    if(token!==session) return;
    const cancelled = e.name === 'NotFoundError';
    const text = cancelled ? '已取消選擇裝置，可再次按「重新連接裝置」。' : '連線失敗：' + e.message;
    cleanup(text); device?.gatt?.disconnect();
    record(cancelled?'取消選擇裝置。':'連線失敗。', 'connection');
    message(text, !cancelled);
  }
}

async function calibrate(){
  if($('calibrate').disabled) return;
  if(demoMode){
    // Demo mode NEVER calls real device commands or real persistent log!
    $('bleDemoS1').value = '0'; $('bleDemoS2').value = '0';
    $('tight').checked = false;
    unresolvedAlarms.clear();
    applyBleDemo();
    recordDemoEvent({ type: 'calibration', sensorId: 0, angle: 0, state: 'N', eventLabel: '雙側基準模擬歸零' });
    setCalStage('模擬完成', 'demo');
    calFeedback('模擬重設完成：雙側基準已歸零為 0.0°（展示模式未呼叫實機控制）。');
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
    if(pending && pending.id===id) reject(new Error('等待裝置確認逾時，歸零結果未知'));
  }, 8000);
  update();
  setCalStage('命令已送出', 'wait');
  calFeedback('命令已送出至 ESP32，等待裝置確認（未收到確認前不視為成功）…');
  try {
    const bytes = encoder.encode(`CAL,${id}`);
    const write = commandChar.writeValueWithResponse ? commandChar.writeValueWithResponse(bytes) : commandChar.writeValue(bytes);
    await Promise.race([write, answer]);
    const result = await answer;
    if(token!==session) return;
    if(result === 'OK'){
      $('tight').checked = false;
      setCalStage('裝置已確認', 'ok');
      record('重設基準完成：ESP32 已確認並寫入雙側 NVS 基準', 'calibration');
      calFeedback('裝置已確認：雙側基準已更新並存入 NVS');
    } else if(/^S([12])E([1-5])$/.test(result)){
      const [,sn,fc] = /^S([12])E([1-5])$/.exec(result);
      const msg = `部分歸零未完成：${sn==='1'?'一號':'二號'}發生「${FAULTS[Number(fc)]||result}」`;
      setCalStage('逾時或失敗', 'err');
      record(msg, 'calibration');
      calFeedback(msg, true);
    } else if(result === 'LOCKED'){
      setCalStage('逾時或失敗', 'err');
      calFeedback('韌體為鎖定模式，請長按實體鍵 GPIO27 或更新韌體', true);
    } else {
      setCalStage('逾時或失敗', 'err');
      calFeedback('重設失敗：' + result, true);
    }
  } catch(e){
    if(token===session){
      setCalStage('逾時或失敗', 'err');
      calFeedback(e.message, true);
      record('重設基準逾時或失敗：' + e.message, 'calibration');
    }
  } finally {
    if(pending?.id===id){ clearTimeout(pending.timer); pending=null; }
    update();
  }
}

function commitBleDemo({ a1, a2, lim, logScenario = null, forceConfirming = false }){
  const mk = (a, prev) => {
    if(Math.abs(a) < lim) return { state: 'N', angle: a, fault: 0, calibrated: true };
    if(forceConfirming && prev?.state !== 'A') return { state: 'T', angle: a, fault: 0, calibrated: true };
    return { state: 'A', angle: a, fault: 0, calibrated: true };
  };
  sensors = [mk(a1, sensors[0]), mk(a2, sensors[1])];
  statusCombined = Math.abs(a2) > Math.abs(a1) ? sensors[1] : sensors[0];
  const ts = Date.now();
  lastAt = [ts, ts]; lastCombined = ts;
  lastTrendPush = ts;
  const anyAlarm = sensors[0].state === 'A' || sensors[1].state === 'A';
  trendChart.pushSample({
    ts, a1, a2,
    loc1: cargoModel.formatLocation(1),
    loc2: cargoModel.formatLocation(2),
    alarm1: sensors[0].state === 'A',
    alarm2: sensors[1].state === 'A',
  });
  if(!forceConfirming){
    if(logScenario === 'alarm1'){
      recordDemoEvent({ type: 'alarm', sensorId: 1, angle: a1, state: 'A', eventLabel: '鬆脫', lineDeliveryState: 'simulation_skipped', ackState: 'unacknowledged' });
    } else if(logScenario === 'alarm2'){
      recordDemoEvent({ type: 'alarm', sensorId: 2, angle: a2, state: 'A', eventLabel: '鬆脫', lineDeliveryState: 'simulation_skipped', ackState: 'unacknowledged' });
    } else if(logScenario === 'both'){
      recordDemoEvent({ type: 'alarm', sensorId: 1, angle: a1, state: 'A', eventLabel: '鬆脫', lineDeliveryState: 'simulation_skipped', ackState: 'unacknowledged' });
      recordDemoEvent({ type: 'alarm', sensorId: 2, angle: a2, state: 'A', eventLabel: '鬆脫', lineDeliveryState: 'simulation_skipped', ackState: 'unacknowledged' });
    } else if(logScenario === 'normal'){
      recordDemoEvent({ type: 'status', sensorId: 0, angle: 0, state: 'N', eventLabel: '雙側束帶恢復正常' });
    }
  }
  alerts.observeDual(sensors[0], sensors[1], cargoModel.formatLocation(1), cargoModel.formatLocation(2), { demo: true });
  update();
  return anyAlarm;
}

function applyBleDemo({ logScenario = null, instant = false } = {}){
  demoStale = false;
  clearTimeout(demoConfirmTimer);
  demoConfirmTimer = null;
  const a1 = Number($('bleDemoS1').value);
  const a2 = Number($('bleDemoS2').value);
  $('bleDemoV1').textContent = `${a1>=0?'+':''}${a1.toFixed(1)}°`;
  $('bleDemoV2').textContent = `${a2>=0?'+':''}${a2.toFixed(1)}°`;
  const lim = alarmDegNow();
  const needsConfirm = !instant && (
    (Math.abs(a1) >= lim && sensors[0]?.state !== 'A') ||
    (Math.abs(a2) >= lim && sensors[1]?.state !== 'A')
  );
  if(needsConfirm){
    // 對齊實機狀態機：N → T（確認中 800/1200ms）→ A（鬆脫警報），中途回正即退回 N
    commitBleDemo({ a1, a2, lim, logScenario: null, forceConfirming: true });
    setDemoHint(`超標確認中（模擬實機持續 ${alarmHoldNow()} ms 防震判定）…`);
    demoConfirmTimer = setTimeout(() => {
      demoConfirmTimer = null;
      if(!demoMode || demoStale) return;
      const cur1 = Number($('bleDemoS1').value), cur2 = Number($('bleDemoS2').value);
      const curLim = alarmDegNow();
      const confirmed = commitBleDemo({ a1: cur1, a2: cur2, lim: curLim, logScenario, forceConfirming: false });
      if(confirmed){
        if(logScenario === 'alarm1'){
          setDemoHint(`已確認「${cargoModel.formatLocation(1)}」鬆脫（${cur1>=0?'+':''}${cur1.toFixed(1)}°）：上方紅色警示與 #1 儀表已同步顯示，可按「僅靜音」測試停聲留警。`);
        } else if(logScenario === 'alarm2'){
          setDemoHint(`已確認「${cargoModel.formatLocation(2)}」鬆脫（${cur2>=0?'+':''}${cur2.toFixed(1)}°）：上方紅色警示與 #2 儀表已同步顯示。`);
        } else if(logScenario === 'both'){
          setDemoHint('已確認雙側同時鬆脫：可按「僅靜音」確認聲音關閉但雙側紅色警報仍顯示。');
        }
        focusMobileAlarmView();
      }
    }, alarmHoldNow());
    return;
  }
  commitBleDemo({ a1, a2, lim, logScenario, forceConfirming: false });
}

function setRoadMode(nextMode){
  roadMode = nextMode === 1 ? 1 : 0;
  if(!demoMode){
    try { localStorage.setItem(ROAD_KEY, String(roadMode)); } catch {}
  }
  buildDialGauge(document.getElementById('bleGauge1'), 'bleDial1', alarmDegNow());
  buildDialGauge(document.getElementById('bleGauge2'), 'bleDial2', alarmDegNow());
  if(!demoMode) record(`切換防震路況模式：${roadMode===1?'顛簸山路（5.0° / 1200ms）':'一般道路（3.0° / 800ms）'}。`, 'status');
  if(demoMode) applyBleDemo({ instant: true });
  else update();
  if(connected && control && !demoMode) void syncRoadModeToEsp32();
}
$('roadNormal')?.addEventListener('click', ()=> setRoadMode(0));
$('roadRough')?.addEventListener('click', ()=> setRoadMode(1));

$('exportPreTrip')?.addEventListener('click', ()=>{
  const now = new Date();
  const s1 = sensors[0], s2 = sensors[1];
  const fmt = s => s && s.fault === 0 && s.calibrated && s.angle !== null ? `${s.angle>=0?'+':''}${s.angle.toFixed(1)}° (${STATES[s.state]||s.state})` : !s ? '尚無資料' : s.fault ? `感知器異常(${FAULTS[s.fault]})` : '未歸零';
  const lines = [
    'CargoAlert 出車前安全檢查紀錄（Pre-Trip Check）',
    `檢查時間：${now.toLocaleString('zh-TW',{hour12:false})}`,
    `檢查模式：${demoMode?'免裝置試用（模擬資料）':connected?'藍牙實體連線':'未連線'}`,
    `路況防震模式：${roadMode===1?'顛簸山路（5.0° / 1200ms）':'一般道路（3.0° / 800ms）'}`,
    `一號感知器（${cargoModel.formatLocation(1)}）：${fmt(s1)}`,
    `二號感知器（${cargoModel.formatLocation(2)}）：${fmt(s2)}`,
    `實體束帶已檢查勾選：${$('tight')?.checked ? '已勾選' : '未勾選'}`,
    `聲音／中文語音警報：${alerts.isAudioArmed()?'已啟用':'未啟用'}`,
    `總判定：${$('preTripPill')?.textContent || '待檢查'}`,
  ];
  const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = `CargoAlert-PreTrip-${now.toISOString().slice(0,10)}.txt`; a.click();
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
  if(!demoMode) record('已匯出出車前安檢紀錄。', 'system');
});

function setDemoHint(text){
  if($('bleDemoHint')) $('bleDemoHint').textContent = text;
}

function focusMobileAlarmView(){
  if(window.innerWidth <= 768){
    const target = $('alarmBanner') && !$('alarmBanner').hidden ? $('alarmBanner') : $('monitor');
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function setDemoMode(next){
  demoMode = !!next;
  demoStale = false;
  document.body.dataset.demo = String(demoMode);
  $('bleDemoToggle').setAttribute('aria-pressed', String(demoMode));
  $('bleDemoToggle').textContent = demoMode ? '結束免裝置試用' : '免裝置試用';
  $('bleDemoPanel').hidden = !demoMode;
  if($('demoFixedBanner')) $('demoFixedBanner').hidden = !demoMode;
  if(demoMode){
    if(connected){ const c=device; cleanup('已切換至免裝置試用'); c?.gatt?.disconnect(); }
    savedRoadBeforeDemo = { ...currentRoad };
    savedRoadModeBeforeDemo = roadMode;
    dualSupported = true;
    demoEvents = [];
    unresolvedAlarms.clear();
    lastKnown = [null, null];
    currentRoad = { ...DEMO_ROADS[0], source: 'preset' };
    renderRoadLocatorUi();
    setCalStage('模擬待命', 'demo');
    trendChart.seedDemoHistory(cargoModel.formatLocation(1), cargoModel.formatLocation(2));
    applyBleDemo();
    renderEvents();
    setDemoHint('已進入免裝置試用（不控實機、不發 LINE）：點「模擬前左鬆脫」查看上方紅色警示與前左偏移。');
    message('免裝置試用中（模擬資料・不發送 LINE）：按「模擬前左鬆脫」即可看到前左偏移、車斗標亮與模擬事件紀錄。');
    if(window.innerWidth <= 768){
      $('bleDemoPanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  } else {
    clearTimeout(demoConfirmTimer);
    demoConfirmTimer = null;
    unresolvedAlarms.clear();
    lastKnown = [null, null];
    demoEvents = [];
    alerts.reset();
    sensors=[null,null]; statusCombined=null; lastAt=[0,0]; lastCombined=0;
    if(savedRoadBeforeDemo){
      currentRoad = { ...savedRoadBeforeDemo };
      savedRoadBeforeDemo = null;
      renderRoadLocatorUi();
    }
    if(savedRoadModeBeforeDemo !== null && savedRoadModeBeforeDemo !== roadMode){
      roadMode = savedRoadModeBeforeDemo;
      buildDialGauge(document.getElementById('bleGauge1'), 'bleDial1', alarmDegNow());
      buildDialGauge(document.getElementById('bleGauge2'), 'bleDial2', alarmDegNow());
    }
    savedRoadModeBeforeDemo = null;
    setCalStage('待命', 'muted');
    message('已結束免裝置試用；正式設定與事件紀錄未受影響。');
    renderEvents();
    update();
  }
}

$('bleDemoToggle')?.addEventListener('click', ()=> setDemoMode(!demoMode));
$('exitBleDemoTop')?.addEventListener('click', ()=> setDemoMode(false));
$('bleDemoS1')?.addEventListener('input', ()=> demoMode && applyBleDemo());
$('bleDemoS2')?.addEventListener('input', ()=> demoMode && applyBleDemo());

document.querySelectorAll('[data-bledemo]').forEach(btn => {
  btn.addEventListener('click', ()=>{
    if(!demoMode) return;
    const m = btn.dataset.bledemo;
    if(m === 'stale'){
      clearTimeout(demoConfirmTimer);
      demoConfirmTimer = null;
      demoStale = true;
      const oldTs = Date.now() - 18000;
      if(lastKnown[0]) lastKnown[0].at = oldTs;
      if(lastKnown[1]) lastKnown[1].at = oldTs;
      lastAt = [oldTs, oldTs]; lastCombined = oldTs;
      recordDemoEvent({ type: 'status', sensorId: 0, angle: null, state: 'E', eventLabel: '模擬資料逾時（保留最後已知值與未解除警報）' });
      update();
      return;
    }
    if(m === 'ack'){
      const target = demoEvents.find(e => e.type === 'alarm' && e.ackState === 'unacknowledged');
      if(target){
        target.ackState = 'acknowledged';
        target.ackMs = Date.now();
        target.text = buildEventOneLiner({
          locationLabel: target.locationLabel,
          sensorId: target.sensorId,
          eventLabel: target.eventLabel || '鬆脫',
          deliveryState: target.lineDeliveryState,
          acceptedMs: target.acceptedMs,
          ackState: 'acknowledged',
          ackMs: target.ackMs,
          simulated: true,
        });
        renderEvents();
        update();
        setDemoHint('已標記模擬「我已收到」（不等於束帶已處理，鬆脫警報仍持續顯示）。');
        message('已標記模擬事件為「已確認收到（模擬）」（不等於束帶已處理或警報已解除）。');
      } else {
        setDemoHint('請先按「模擬前左鬆脫」產生模擬警報，再測試「我已收到」。');
        message('請先按「模擬前左鬆脫」產生模擬警報，再測試「我已收到」確認。');
      }
      return;
    }
    if(m==='normal'){
      $('bleDemoS1').value='0.4'; $('bleDemoS2').value='-0.3';
      applyBleDemo({ logScenario: 'normal' });
      setDemoHint('已恢復雙側正常，警報與紅色警示解除。');
    } else if(m==='alarm1'){
      bleAlarmEpisodeSeq++; unresolvedAlarms.delete(1);
      $('bleDemoS1').value='5.8'; $('bleDemoS2').value='-0.3';
      applyBleDemo({ logScenario: 'alarm1' });
      setDemoHint(`已模擬「${cargoModel.formatLocation(1)}」鬆脫（+5.8°）：上方紅色警示與 #1 儀表已同步顯示，可按「僅靜音」測試停聲留警。`);
      focusMobileAlarmView();
    } else if(m==='alarm2'){
      bleAlarmEpisodeSeq++; unresolvedAlarms.delete(2);
      $('bleDemoS1').value='0.4'; $('bleDemoS2').value='-6.4';
      applyBleDemo({ logScenario: 'alarm2' });
      setDemoHint(`已模擬「${cargoModel.formatLocation(2)}」鬆脫（-6.4°）：上方紅色警示與 #2 儀表已同步顯示。`);
      focusMobileAlarmView();
    } else if(m==='both'){
      bleAlarmEpisodeSeq++; unresolvedAlarms.clear();
      $('bleDemoS1').value='5.8'; $('bleDemoS2').value='-6.4';
      applyBleDemo({ logScenario: 'both' });
      setDemoHint('已模擬雙側同時鬆脫：可按「僅靜音」確認聲音關閉但雙側紅色警報仍顯示。');
      focusMobileAlarmView();
    }
  });
});

$('connect').addEventListener('click', connect);
$('disconnect').addEventListener('click', ()=>{ const c=device; cleanup('連線已中斷；卡片保留最後已知值。'); c?.gatt?.disconnect(); record('中斷藍牙連線','connection'); });
$('bleLineTestBtn')?.addEventListener('click', ()=> void sendBleLineTest());
$('engLineTestBtn')?.addEventListener('click', ()=> void sendBleLineTest());
$('bleWanRefreshBtn')?.addEventListener('click', ()=> void queryWanStatus());
$('engWanRefreshBtn')?.addEventListener('click', ()=> void queryWanStatus());
$('calibrate').addEventListener('click', ()=> void calibrate());
$('tight').addEventListener('change', update);
$('eventFilter').addEventListener('change', renderEvents);

$('exportEvents').addEventListener('click', ()=>{
  const list=filteredEvents(); if(!list.length) return;
  const url=URL.createObjectURL(new Blob([eventsCSV(list)],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a'); a.href=url; a.download=`CargoAlert-${demoMode?'demo-':''}events-${new Date().toISOString().slice(0,10)}.csv`; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  $('eventFeedback').textContent=`已匯出 ${list.length} 筆紀錄。`;
});

function clearEvents(){
  if(demoMode){ demoEvents = []; renderEvents(); $('eventFeedback').textContent = '已清除模擬事件紀錄。'; return; }
  events=[]; try{localStorage.removeItem(key);}catch{} renderEvents(); $('eventFeedback').textContent='已清除全部正式事件紀錄。';
}
$('clearEvents').addEventListener('click', ()=>{
  if(!activeEventSource().length) return;
  if(demoMode){ clearEvents(); return; }
  if(typeof $('clearDialog').showModal==='function') $('clearDialog').showModal();
  else if(confirm('清除全部正式事件紀錄？')) clearEvents();
});
$('confirmClear').addEventListener('click', ()=>{ clearEvents(); $('clearDialog').close(); });
$('cancelClear').addEventListener('click', ()=>$('clearDialog').close());
document.addEventListener('visibilitychange', ()=>{ if(document.hidden){ alerts.unavailable(); suspended=true; update(); } else { suspended=false; update(); } });

const help = connectionHelp({secure:isSecureContext,bluetooth:!!navigator.bluetooth,userAgent:navigator.userAgent,platform:navigator.platform,touchPoints:navigator.maxTouchPoints});
$('compatibility').textContent = help.text;
// Show alternative connection & hotspot steps whenever Web Bluetooth is unavailable (not only iOS!)
$('iphoneHelp').hidden = !(!navigator.bluetooth || !isSecureContext || help.iphoneHelp);
$('copySiteAddress')?.addEventListener('click', async()=>{
  try{ await navigator.clipboard.writeText($('siteAddress').value); $('copyAddressResult').textContent='網址已複製。'; }
  catch{ $('copyAddressResult').textContent='請手動複製上方網址。'; }
});

renderEvents(); update();
setInterval(()=>{
  const trimmed=pruneEvents(events,Date.now());
  if(trimmed.length!==events.length){ events=trimmed; try{localStorage.setItem(key,JSON.stringify(events));}catch{} if(!demoMode) renderEvents(); }
  update();
}, 1000);
