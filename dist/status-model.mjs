// Shared status vocabulary, formatting, official Worker URL helper, and LINE/Ack presentation helpers
// Used by both index.html (app.mjs) and remote.html (remote.mjs) for 100% consistent wording.

// No external legacy Worker link is hardcoded by default; static hosts use local demo mode cleanly.
export const OFFICIAL_WORKER_ORIGIN = '';

export function resolveOfficialRemoteUrl(origin = OFFICIAL_WORKER_ORIGIN) {
  if (typeof origin !== 'string') return '';
  const trimmed = origin.trim().replace(/\/+$/, '');
  if (!/^https:\/\/[a-zA-Z0-9.-]+(?::\d+)?$/.test(trimmed)) return '';
  return `${trimmed}/remote.html`;
}

export const SENSOR_STATUS_META = {
  no_data:      { label: '尚無資料',   short: '尚無資料', icon: '○' },
  normal:       { label: '正常',       short: '正常',     icon: '✓' },
  warning:      { label: '確認中',     short: '確認中',   icon: '!' },
  confirming:   { label: '確認中',     short: '確認中',   icon: '!' },
  alarm:        { label: '鬆脫',       short: '鬆脫',     icon: '▲' },
  sensor_error: { label: '感知器異常', short: '感知器異常', icon: '✕' },
  uncalibrated: { label: '未歸零',     short: '未歸零',   icon: '◎' },
  offline:      { label: '離線',       short: '離線',     icon: '–' },
  stale:        { label: '資料逾時',   short: '資料逾時', icon: '⏱' },
};

export const LINE_DELIVERY_META = {
  waiting:            { label: '等待發送',     tone: 'wait' },
  retrying:           { label: '自動重試中',   tone: 'warn' },
  not_configured:     { label: 'LINE 未設定',  tone: 'err' },
  expired:            { label: '事件已逾期',   tone: 'warn' },
  accepted:           { label: 'LINE 已受理',  tone: 'info' },
  failed:             { label: '發送失敗',     tone: 'err' },
  unknown:            { label: '結果未知',     tone: 'warn' },
  simulation_skipped: { label: '未外送（展示模式）', tone: 'demo' },
  device_owned:       { label: '裝置直發 LINE', tone: 'info' },
  none:               { label: '—',            tone: 'muted' },
};

export function statusBadgeText(code) {
  const m = SENSOR_STATUS_META[code] || SENSOR_STATUS_META.no_data;
  return `${m.icon} ${m.short}`;
}

export function statusLabel(code) {
  return (SENSOR_STATUS_META[code] || SENSOR_STATUS_META.no_data).label;
}

export function formatRelativeAge(ts, nowMs = Date.now()) {
  if (!Number.isFinite(ts) || ts <= 0) return '尚無資料';
  const sec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (sec <= 1) return '剛剛';
  if (sec < 60) return `${sec} 秒前`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  if (min < 60) return rem ? `${min} 分 ${rem} 秒前` : `${min} 分前`;
  const hr = Math.floor(min / 60);
  return `${hr} 小時 ${min % 60} 分前`;
}

export function formatHHMM(ts) {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatDateYMD(ts) {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}/${m}/${day}`;
}

export function formatStrapName(sensorId, locationLabel) {
  const num = sensorId === 1 ? '一號' : sensorId === 2 ? '二號' : `感知器 #${sensorId}`;
  const loc = (locationLabel || '').trim();
  return loc ? `${num}・${loc}束帶` : `${num}束帶`;
}

export function formatOverallAlarmLine(alarmingList, lastReportMs, nowMs = Date.now(), { unresolved = false, freshnessTag = '', muted = false } = {}) {
  const ago = formatRelativeAge(lastReportMs, nowMs);
  const names = alarmingList.map(a => formatStrapName(a.id, a.loc));
  const strapDesc = names.length ? `${names.join('、')}鬆脫` : '貨物束帶鬆脫';
  const muteTag = muted ? '・已靜音' : '';
  if (unresolved) {
    const tag = freshnessTag ? `（${freshnessTag}，最後回報 ${ago}）` : `（最後回報 ${ago}）`;
    return `${strapDesc}｜最後回報有鬆脫，目前狀態未知${muteTag}${tag}`;
  }
  return `${strapDesc}｜鬆脫中${muteTag}｜最後回報 ${ago}`;
}

export function describeLineDelivery(deliveryState, acceptedMs, httpCode) {
  const meta = LINE_DELIVERY_META[deliveryState] || LINE_DELIVERY_META.unknown;
  if (deliveryState === 'accepted') {
    const t = formatHHMM(acceptedMs);
    return {
      text: t ? `LINE 已受理 ${t}` : 'LINE 已受理',
      hint: '僅代表 LINE 平台受理請求，不等於已送達或已讀',
      tone: meta.tone,
    };
  }
  if (deliveryState === 'unknown') {
    return {
      text: '結果未知',
      hint: '請求逾時或傳輸結果不明，不代表未送達',
      tone: meta.tone,
    };
  }
  if (deliveryState === 'failed') {
    return {
      text: httpCode ? `發送失敗（HTTP ${httpCode}）` : '發送失敗',
      hint: 'LINE 明確拒絕或設定有誤，請檢查後端金鑰與收件者',
      tone: meta.tone,
    };
  }
  if (deliveryState === 'simulation_skipped') {
    return {
      text: '未外送（展示模式）',
      hint: '公開展示模式不呼叫實機，不外送外部推播',
      tone: meta.tone,
    };
  }
  if (deliveryState === 'retrying') {
    return {
      text: httpCode ? `自動重試中（上次 HTTP ${httpCode}）` : '自動重試中',
      hint: '暫時性網路或伺服器異常，系統將依退避時間重試同一事件',
      tone: meta.tone,
    };
  }
  if (deliveryState === 'not_configured') {
    return {
      text: 'LINE 未設定',
      hint: '後端缺少 LINE Token 或收件者設定，尚未外送',
      tone: meta.tone,
    };
  }
  if (deliveryState === 'expired') {
    return {
      text: '事件已逾期',
      hint: '補傳歷史事件超過推播時效（TTL），僅保留事件紀錄不補發 LINE',
      tone: meta.tone,
    };
  }
  if (deliveryState === 'waiting') {
    return {
      text: '等待發送',
      hint: '已排入雲端佇列等待傳送至 LINE',
      tone: meta.tone,
    };
  }
  if (deliveryState === 'device_owned') {
    const t = formatHHMM(acceptedMs);
    return {
      text: t ? `LINE 已受理 ${t}（裝置直發）` : '裝置直發 LINE',
      hint: '由 ESP32 直接推播；是否讀知以人員確認為準',
      tone: meta.tone,
    };
  }
  return { text: '—', hint: '', tone: 'muted' };
}

export function describeHumanAck(ackState, ackMs) {
  if (ackState === 'acknowledged') {
    const t = formatHHMM(ackMs);
    return {
      text: `已確認收到${t ? ' ' + t : ''}`,
      hint: '僅代表人員確認收到通知，不等於束帶已處理或警報已解除',
      tone: 'ok',
    };
  }
  if (ackState === 'unacknowledged') {
    return {
      text: '尚未確認',
      hint: '尚無人點選「我已收到」，不等於未送達',
      tone: 'wait',
    };
  }
  return { text: '—', hint: '', tone: 'muted' };
}

export function buildEventOneLiner({ locationLabel, sensorId, eventLabel, deliveryState, acceptedMs, ackState, ackMs, simulated = false }) {
  const strap = sensorId === 1 || sensorId === 2 ? `${locationLabel || (sensorId === 1 ? '前左' : '後右')}束帶${eventLabel}` : eventLabel;
  const parts = [strap];
  if (deliveryState && deliveryState !== 'none') {
    parts.push(describeLineDelivery(deliveryState, acceptedMs).text);
  }
  if (ackState === 'acknowledged' || ackState === 'unacknowledged') {
    parts.push(describeHumanAck(ackState, ackMs, { simulated }).text);
  }
  return parts.join('｜');
}
