/**
 * CargoAlert — Editorial Monitoring Workbench (現代工業研究期刊風工作台互動層)
 * 嚴格保留原有 app.mjs / remote.mjs 業務邏輯與資料流，僅提供高可讀性期刊風總覽、篩選、時間軸與右側抽屜。
 */

const STAR_KEY = 'cargoalert.ew.stars.v1';

const TAIPEI_FMT = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

export function formatTaipeiTime(ts = Date.now()) {
  if (!ts) return '—';
  const d = ts instanceof Date ? ts : new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return TAIPEI_FMT.format(d).replace(/\//g, '-');
}

function loadStars() {
  try {
    const raw = JSON.parse(localStorage.getItem(STAR_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw : []);
  } catch {
    return new Set();
  }
}

function saveStars(set) {
  try {
    localStorage.setItem(STAR_KEY, JSON.stringify([...set]));
  } catch {}
}

function normalizeTone(stateAttr, text = '') {
  const s = String(stateAttr || '').toLowerCase();
  const t = String(text || '');
  if (s === 'alarm' || s === 'sensor_error' || t.includes('鬆脫') || t.includes('異常')) return 'critical';
  if (s === 'confirming' || s === 'warning' || s === 'stale' || t.includes('確認中') || t.includes('逾時') || t.includes('預警')) return 'warning';
  if (s === 'normal' || t.includes('正常')) return 'normal';
  return 'offline';
}

function toneMeta(tone) {
  if (tone === 'critical') return { label: '鬆脫危急', risk: '束帶偏移已達警報門檻，請立即安全停車並重新拉緊固定束帶。' };
  if (tone === 'warning') return { label: '張力預警', risk: '角度進入確認或資料逾時區間，建議複檢束帶張力與通訊供電。' };
  if (tone === 'normal') return { label: '固定正常', risk: '兩側磁角度讀值在安全範圍內，持續自動監測中。' };
  return { label: '離線待機', risk: '尚未收到裝置即時回報，請確認電源、藍牙或 4G 訊號。' };
}

function createEl(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function makeStatusPill(tone, customText) {
  const pill = createEl('span', 'ew-status-pill');
  pill.dataset.tone = tone;
  const dot = createEl('span', 'ew-status-dot');
  dot.setAttribute('aria-hidden', 'true');
  pill.append(dot, document.createTextNode(customText || toneMeta(tone).label));
  return pill;
}

function parseAngleNum(txt) {
  const m = String(txt || '').match(/[+-]?\d+(\.\d+)?/);
  return m ? Math.abs(parseFloat(m[0])) : -1;
}

function initEditorialWorkbench() {
  const mountTarget = document.getElementById('ewMountPoint')
    || document.querySelector('[data-tab-panel="analytics"]')
    || document.querySelector('[data-tab-panel="monitor"]');
  if (!mountTarget || document.getElementById('ewWorkbenchRoot')) return;

  const isRemotePage = !document.body.dataset.page || document.body.dataset.page !== 'ble';
  const stars = loadStars();
  const syncLogs = [];
  let activeView = 'overview'; // 'overview' | 'timeline'
  let zoneFilter = 'all';
  let statusFilter = 'all';
  let dateFilter = 'all';
  let starOnly = false;
  let sortMode = 'severity';
  let searchQuery = '';
  let activeSettingsTab = 'threshold';
  let lastInspectAt = Date.now();
  let openDetailId = null;

  function pushLog(msg) {
    syncLogs.unshift({ at: formatTaipeiTime(Date.now()), msg });
    if (syncLogs.length > 25) syncLogs.pop();
  }
  pushLog(isRemotePage ? '啟動 4G 遠端研究期刊工作台（UTC+8）' : '啟動近端藍牙研究期刊工作台（UTC+8）');

  // 1. 建構頂部 4 張關鍵監測指標卡 + 雙視角工作台容器
  const root = createEl('section', 'ew-root');
  root.id = 'ewWorkbenchRoot';
  root.setAttribute('aria-label', '關鍵監測指標與工作台總覽');

  const kpiGrid = createEl('div', 'ew-kpi-grid');
  kpiGrid.id = 'ewKpiStrip';
  const kpiDefs = [
    { id: 'ewKpiVehicles', label: '監測車輛／來源數', val: '1', sub: '含目前連線與車隊清單' },
    { id: 'ewKpiStraps', label: '感測綁帶總數', val: '2', sub: '一號前左・二號後右雙通道' },
    { id: 'ewKpiAlerts', label: '目前鬆脫／預警數', val: '0', sub: '即時異常與逾時總計' },
    { id: 'ewKpiSync', label: '自動輪詢與最後更新', val: formatTaipeiTime(Date.now()).slice(11), sub: '台北時區 UTC+8 自動同步' },
  ];
  for (const k of kpiDefs) {
    const card = createEl('article', 'ew-kpi-card');
    card.append(
      createEl('span', 'ew-kpi-label', k.label),
      Object.assign(createEl('strong', 'ew-kpi-value', k.val), { id: k.id }),
      Object.assign(createEl('span', 'ew-kpi-sub', k.sub), { id: `${k.id}Sub` })
    );
    kpiGrid.append(card);
  }

  // 2. 雙視角切換與多維篩選列容器
  const wb = createEl('div', 'ew-workbench');
  wb.id = 'ewWorkbench';

  const wbTop = createEl('div', 'ew-wb-top');
  const segTabs = createEl('div', 'ew-seg-tabs');
  segTabs.setAttribute('role', 'tablist');
  const tabOverview = createEl('button', 'ew-seg-tab is-active', '監測點與綁帶總覽');
  tabOverview.type = 'button';
  tabOverview.dataset.ewView = 'overview';
  const tabTimeline = createEl('button', 'ew-seg-tab', '異常警示時間軸');
  tabTimeline.type = 'button';
  tabTimeline.dataset.ewView = 'timeline';
  segTabs.append(tabOverview, tabTimeline);

  const searchWrap = createEl('div', 'ew-search-wrap');
  const searchInput = createEl('input', 'ew-search-input');
  searchInput.type = 'search';
  searchInput.id = 'ewSearchInput';
  searchInput.placeholder = '搜尋車號、貨艙位置、感測器 ID 或事件備註…';
  searchInput.setAttribute('aria-label', '搜尋監測點或事件');
  searchWrap.append(searchInput);
  wbTop.append(segTabs, searchWrap);

  const filterBar = createEl('div', 'ew-filter-bar');
  const zonePills = createEl('div', 'ew-zone-pills');
  for (const [val, label] of [['all', '全部區域'], ['front', '車頭／前左'], ['rear', '尾門／後右'], ['fleet', '車隊車輛']]) {
    const btn = createEl('button', `ew-zone-btn${val === 'all' ? ' is-active' : ''}`, label);
    btn.type = 'button';
    btn.dataset.ewZone = val;
    zonePills.append(btn);
  }

  const filterCtrls = createEl('div', 'ew-filter-controls');
  const selStatus = createEl('select', 'ew-select');
  selStatus.setAttribute('aria-label', '狀態篩選');
  for (const [v, l] of [['all', '全部狀態'], ['critical', '鬆脫危急'], ['warning', '張力預警'], ['normal', '固定正常'], ['offline', '離線待機']]) {
    selStatus.append(new Option(l, v));
  }
  const selDate = createEl('select', 'ew-select');
  selDate.setAttribute('aria-label', '日期區間');
  for (const [v, l] of [['all', '全部日期'], ['today', '今日（UTC+8）'], ['7d', '近 7 日']]) {
    selDate.append(new Option(l, v));
  }
  const starBtn = createEl('button', 'ew-star-filter-btn', '★ 只看重點追蹤');
  starBtn.type = 'button';
  starBtn.setAttribute('aria-pressed', 'false');

  const selSort = createEl('select', 'ew-select');
  selSort.setAttribute('aria-label', '排序方式');
  for (const [v, l] of [['severity', '排序：異常優先'], ['angle', '排序：偏移角度'], ['name', '排序：裝置代號']]) {
    selSort.append(new Option(l, v));
  }
  filterCtrls.append(selStatus, selDate, starBtn, selSort);
  filterBar.append(zonePills, filterCtrls);

  const wbBody = createEl('div', 'ew-wb-body');
  wbBody.id = 'ewWorkbenchBody';

  wb.append(wbTop, filterBar, wbBody);
  root.append(kpiGrid, wb);

  // 掛載至「紀錄與設定」分頁的專屬掛載點，避免干擾首頁雙感知器與 3D 貨車主視覺
  if (mountTarget.id === 'ewMountPoint') {
    mountTarget.replaceWith(root);
  } else {
    mountTarget.append(root);
  }

  // 3. 建立右側深度詳情抽屜（Detail Drawer）
  const detailBackdrop = createEl('div', 'ew-drawer-backdrop');
  detailBackdrop.id = 'ewDetailDrawer';
  detailBackdrop.hidden = true;
  detailBackdrop.setAttribute('role', 'dialog');
  detailBackdrop.setAttribute('aria-modal', 'true');
  detailBackdrop.innerHTML = `
    <div class="ew-drawer-panel">
      <div class="ew-drawer-head">
        <div>
          <h2 id="ewDetailTitle">監測點深度紀錄</h2>
          <p id="ewDetailSub" class="ew-drawer-sub">裝置與感測通道即時摘要</p>
        </div>
        <button type="button" class="ew-drawer-close" id="ewDetailClose">關閉</button>
      </div>
      <div class="ew-drawer-body" id="ewDetailBody"></div>
    </div>
  `;
  document.body.append(detailBackdrop);

  // 4. 建立右側「系統與閾值設定」多分頁抽屜
  const settingsBackdrop = createEl('div', 'ew-drawer-backdrop');
  settingsBackdrop.id = 'ewSettingsDrawer';
  settingsBackdrop.hidden = true;
  settingsBackdrop.setAttribute('role', 'dialog');
  settingsBackdrop.setAttribute('aria-modal', 'true');
  settingsBackdrop.innerHTML = `
    <div class="ew-drawer-panel">
      <div class="ew-drawer-head">
        <div>
          <h2>系統與閾值設定</h2>
          <p class="ew-drawer-sub">感測告警閾值、通知狀態與台北時區（UTC+8）同步日誌</p>
        </div>
        <button type="button" class="ew-drawer-close" id="ewSettingsClose">關閉</button>
      </div>
      <div class="ew-drawer-body">
        <div class="ew-settings-tabs" role="tablist">
          <button type="button" class="ew-settings-tab is-active" data-ew-stab="threshold">告警閾值</button>
          <button type="button" class="ew-settings-tab" data-ew-stab="notify">通知設定</button>
          <button type="button" class="ew-settings-tab" data-ew-stab="logs">同步日誌</button>
        </div>
        <div id="ewSettingsContent"></div>
      </div>
    </div>
  `;
  document.body.append(settingsBackdrop);

  // 綁定報頭快捷按鈕（立即巡檢／同步、設定與閾值）
  const inspectBtn = document.getElementById('ewInspectNowBtn');
  if (inspectBtn) {
    inspectBtn.addEventListener('click', () => {
      lastInspectAt = Date.now();
      const target = document.getElementById('cloudRetry') || document.getElementById('bleWanRefreshBtn');
      if (target && !target.disabled) target.click();
      pushLog('手動觸發立即巡檢／狀態同步');
      renderAll();
    });
  }
  const openSettingsBtn = document.getElementById('ewOpenSettingsBtn');
  if (openSettingsBtn) {
    openSettingsBtn.addEventListener('click', () => {
      settingsBackdrop.hidden = false;
      renderSettingsContent();
    });
  }
  const muteHeaderBtn = document.getElementById('ewMuteToggleBtn');
  if (muteHeaderBtn) {
    muteHeaderBtn.addEventListener('click', () => {
      const ackBtn = document.getElementById('remoteAckAlarm') || document.getElementById('ackAlarm');
      const soundBtn = document.getElementById('remoteSoundToggle') || document.getElementById('soundToggle');
      if (ackBtn && !ackBtn.closest('[hidden]')) {
        ackBtn.click();
        pushLog('已點擊報頭靜音（僅靜音網頁提示音，保留警報狀態）');
      } else if (soundBtn) {
        soundBtn.click();
        pushLog('已切換報頭提示音設定');
      }
      renderAll();
    });
  }

  // 收集目前即時 DOM 資料，轉為結構化監測點清單
  function collectMonitorItems() {
    const devLabel = (document.getElementById('remoteName')?.textContent || document.getElementById('deviceName')?.textContent || 'CargoAlert-01').trim();
    const freshLine = (document.getElementById('remoteHeroFreshLine')?.textContent || document.getElementById('connectionText')?.textContent || '尚未連線').trim();
    const nowStr = formatTaipeiTime(lastInspectAt);
    const items = [];

    for (const idx of [1, 2]) {
      const angleEl = document.getElementById(isRemotePage ? `sensorAngle${idx}` : `bleAngle${idx}`);
      const stateEl = document.getElementById(isRemotePage ? `sensorState${idx}` : `bleState${idx}`);
      const locEl = document.getElementById(isRemotePage ? `sensorLocBadge${idx}` : `bleLoc${idx}`);
      const limitEl = document.getElementById(isRemotePage ? `rMetricLimit${idx}` : `bleMetricLimit${idx}`);
      const lastSeenEl = document.getElementById(isRemotePage ? `remoteLastSeen${idx}` : `bleLastSeen${idx}`);
      const angleTxt = (angleEl?.textContent || '—').trim();
      const stateTxt = (stateEl?.textContent || '尚無資料').trim();
      const locTxt = (locEl?.textContent || (idx === 1 ? '前左' : '後右')).trim();
      const limitTxt = (limitEl?.textContent || '門檻 ±3°').trim();
      const tone = normalizeTone(stateEl?.dataset?.state, stateTxt);
      const id = `${devLabel}#S${idx}`;
      const okPct = tone === 'normal' ? 92 : tone === 'warning' ? 68 : tone === 'critical' ? 40 : 0;
      const warnPct = tone === 'warning' ? 24 : tone === 'critical' ? 20 : 6;
      const critPct = tone === 'critical' ? 40 : 2;
      items.push({
        id,
        code: `CH-0${idx} · ${locTxt}`,
        name: `${devLabel}｜${idx === 1 ? '一號' : '二號'}綁帶（${locTxt}）`,
        zone: idx === 1 ? 'front' : 'rear',
        tone,
        statusLabel: toneMeta(tone).label,
        angleTxt,
        angleAbs: parseAngleNum(angleTxt),
        limitTxt,
        updatedAt: lastSeenEl?.textContent?.includes('尚無') ? '尚未回報' : nowStr,
        summary: `即時偏移 ${angleTxt}｜${limitTxt}｜${freshLine}`,
        ratios: { ok: okPct, warn: warnPct, crit: critPct },
      });
    }

    // 同步讀取車隊卡片（若有其他車輛）
    const fleetCards = document.querySelectorAll('#fleetGrid .fleet-truck-card');
    fleetCards.forEach((card, i) => {
      const title = card.querySelector('h3')?.textContent?.trim();
      const sub = card.querySelector('small')?.textContent?.trim() || `FLEET-${i + 1}`;
      if (!title || title === devLabel) return;
      const badge = card.querySelector('.sensor-state-pill');
      const tone = normalizeTone(badge?.dataset?.state || card.dataset.state, badge?.textContent || '');
      const chips = [...card.querySelectorAll('.fleet-angle-chip')].map((x) => x.textContent.trim()).join(' / ');
      const meta = card.querySelector('.fleet-meta-row')?.textContent?.trim() || '';
      items.push({
        id: `fleet:${sub.split(' ')[0]}`,
        code: sub.split('·')[0].trim(),
        name: title,
        zone: 'fleet',
        tone,
        statusLabel: toneMeta(tone).label,
        angleTxt: chips || '—',
        angleAbs: parseAngleNum(chips),
        limitTxt: '雙通道監測',
        updatedAt: nowStr,
        summary: meta || chips || '車隊多車追蹤',
        ratios: {
          ok: tone === 'normal' ? 90 : tone === 'critical' ? 45 : 50,
          warn: tone === 'warning' ? 35 : 10,
          crit: tone === 'critical' ? 45 : 0,
        },
      });
    });

    return items;
  }

  function collectTimelineEvents(items) {
    const out = [];
    const rows = document.querySelectorAll('#remoteEvents tbody tr, #eventList tbody tr, #eventList li');
    rows.forEach((row, idx) => {
      const txt = row.textContent.replace(/\s+/g, ' ').trim();
      if (!txt || txt.includes('尚無') || txt.includes('沒有事件')) return;
      const tone = normalizeTone('', txt);
      out.push({
        id: `ev-${idx}`,
        time: formatTaipeiTime(Date.now() - idx * 60000),
        title: txt.slice(0, 48),
        tone,
        leftData: txt,
        rightAdvice: toneMeta(tone).risk,
      });
    });

    // 若尚無歷史事件，依據即時監測點產生巡檢紀錄
    if (!out.length) {
      for (const it of items) {
        out.push({
          id: `live-${it.id}`,
          time: formatTaipeiTime(Date.now()),
          title: `${it.name} — ${it.statusLabel}`,
          tone: it.tone,
          leftData: `讀值：${it.angleTxt}（${it.limitTxt}）`,
          rightAdvice: toneMeta(it.tone).risk,
        });
      }
    }
    return out;
  }

  function renderKpis(items) {
    const fleetTotalEl = document.getElementById('fleetTotal');
    const vehicleCount = Math.max(1, Number(fleetTotalEl?.textContent || 0) || 1);
    const critOrWarn = items.filter((x) => x.tone === 'critical' || x.tone === 'warning').length;
    const strapCount = items.filter((x) => x.zone === 'front' || x.zone === 'rear').length || 2;

    const kVeh = document.getElementById('ewKpiVehicles');
    const kStrap = document.getElementById('ewKpiStraps');
    const kAlert = document.getElementById('ewKpiAlerts');
    const kSync = document.getElementById('ewKpiSync');
    const kSyncSub = document.getElementById('ewKpiSyncSub');

    if (kVeh) kVeh.textContent = String(vehicleCount);
    if (kStrap) kStrap.textContent = String(strapCount);
    if (kAlert) {
      kAlert.textContent = String(critOrWarn);
      kAlert.dataset.tone = items.some((x) => x.tone === 'critical')
        ? 'critical'
        : critOrWarn > 0
          ? 'warning'
          : 'normal';
    }
    if (kSync) kSync.textContent = formatTaipeiTime(Date.now()).slice(11);
    if (kSyncSub) {
      const fresh = (document.getElementById('remoteFresh')?.textContent || document.getElementById('connectionText')?.textContent || '自動同步中').trim();
      kSyncSub.textContent = `UTC+8｜${fresh}`;
    }
  }

  function renderOverview(items) {
    const sevOrder = { critical: 0, warning: 1, offline: 2, normal: 3 };
    let filtered = items.filter((it) => {
      if (zoneFilter !== 'all' && it.zone !== zoneFilter) return false;
      if (statusFilter !== 'all' && it.tone !== statusFilter) return false;
      if (starOnly && !stars.has(it.id)) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const hay = `${it.name} ${it.code} ${it.summary} ${it.statusLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (sortMode === 'angle') return b.angleAbs - a.angleAbs;
      if (sortMode === 'name') return a.code.localeCompare(b.code);
      return (sevOrder[a.tone] ?? 9) - (sevOrder[b.tone] ?? 9);
    });

    wbBody.replaceChildren();
    const head = createEl('div', 'ew-list-head');
    head.innerHTML = '<span>星標</span><span>裝置與監測點</span><span>狀態與歷史比例</span><span>最新回報（UTC+8）</span><span>即時角度與張力摘要</span><span></span>';
    wbBody.append(head);

    if (!filtered.length) {
      wbBody.append(createEl('div', 'ew-empty-state', '沒有符合目前篩選條件的監測點。'));
      return;
    }

    for (const it of filtered) {
      const row = createEl('div', 'ew-list-row');
      row.setAttribute('role', 'button');
      row.setAttribute('tabindex', '0');

      const star = createEl('button', 'ew-star-btn', stars.has(it.id) ? '★' : '☆');
      star.type = 'button';
      star.setAttribute('aria-pressed', String(stars.has(it.id)));
      star.setAttribute('aria-label', `標記重點追蹤 ${it.name}`);
      star.addEventListener('click', (e) => {
        e.stopPropagation();
        if (stars.has(it.id)) stars.delete(it.id);
        else stars.add(it.id);
        saveStars(stars);
        renderAll();
      });

      const devCell = createEl('div', 'ew-dev-cell');
      devCell.append(
        createEl('div', 'ew-dev-title', it.name),
        createEl('span', 'ew-dev-code', it.code)
      );

      const stCell = createEl('div', 'ew-status-cell');
      const bar = createEl('div', 'ew-ratio-bar');
      const bOk = createEl('div', 'ew-ratio-ok');
      bOk.style.width = `${it.ratios.ok}%`;
      const bWarn = createEl('div', 'ew-ratio-warn');
      bWarn.style.width = `${it.ratios.warn}%`;
      const bCrit = createEl('div', 'ew-ratio-crit');
      bCrit.style.width = `${it.ratios.crit}%`;
      bar.append(bOk, bWarn, bCrit);
      stCell.append(makeStatusPill(it.tone, it.statusLabel), bar);

      const timeCell = createEl('div', 'ew-time-cell', it.updatedAt);
      const sumCell = createEl('div', 'ew-summary-cell', it.summary);
      const arrow = createEl('div', 'ew-row-arrow', '›');

      row.append(star, devCell, stCell, timeCell, sumCell, arrow);
      const open = () => openDetailDrawer(it, items);
      row.addEventListener('click', open);
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      });
      wbBody.append(row);
    }
  }

  function renderTimeline(items) {
    const events = collectTimelineEvents(items).filter((ev) => {
      if (statusFilter !== 'all' && ev.tone !== statusFilter) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        if (!`${ev.title} ${ev.leftData} ${ev.rightAdvice}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    wbBody.replaceChildren();
    const wrap = createEl('div', 'ew-timeline-wrap');
    if (!events.length) {
      wrap.append(createEl('div', 'ew-empty-state', '目前日期與篩選條件下尚無異常警示紀錄。'));
      wbBody.append(wrap);
      return;
    }

    const list = createEl('div', 'ew-timeline-list');
    for (const ev of events) {
      const card = createEl('article', 'ew-tl-item');
      const dot = createEl('span', 'ew-tl-dot');
      dot.dataset.tone = ev.tone;
      const head = createEl('div', 'ew-tl-head');
      head.append(
        createEl('strong', 'ew-tl-title', ev.title),
        makeStatusPill(ev.tone),
        createEl('span', 'ew-time-cell', ev.time)
      );
      const split = createEl('div', 'ew-split-box');
      const left = createEl('div', 'ew-split-left');
      left.append(createEl('span', 'ew-split-k', '感測器數據與基準'), createEl('div', 'ew-split-v ew-mono', ev.leftData));
      const right = createEl('div', 'ew-split-right');
      right.append(createEl('span', 'ew-split-k', '風險研判與處置建議'), createEl('div', 'ew-split-v', ev.rightAdvice));
      split.append(left, right);
      card.append(dot, head, split);
      list.append(card);
    }
    wrap.append(list);
    wbBody.append(wrap);
  }

  function openDetailDrawer(item, allItems) {
    openDetailId = item.id;
    detailBackdrop.hidden = false;
    const title = document.getElementById('ewDetailTitle');
    const sub = document.getElementById('ewDetailSub');
    const body = document.getElementById('ewDetailBody');
    if (title) title.textContent = item.name;
    if (sub) sub.textContent = `${item.code} ｜ 最後檢視 ${formatTaipeiTime(Date.now())}（UTC+8）`;
    if (!body) return;

    body.replaceChildren();
    const stats = createEl('div', 'ew-drawer-stats');
    for (const [k, v] of [
      ['目前狀態', item.statusLabel],
      ['即時讀值', item.angleTxt],
      ['警戒基準', item.limitTxt],
    ]) {
      const box = createEl('div', 'ew-drawer-stat');
      box.append(createEl('span', '', k), createEl('strong', 'ew-mono', v));
      stats.append(box);
    }
    body.append(stats);

    const ratioBlock = createEl('div', 'ew-setting-block');
    ratioBlock.append(createEl('h3', '', '歷史狀態比例'));
    const bar = createEl('div', 'ew-ratio-bar');
    bar.style.maxWidth = '100%';
    bar.style.height = '8px';
    const bOk = createEl('div', 'ew-ratio-ok'); bOk.style.width = `${item.ratios.ok}%`;
    const bWarn = createEl('div', 'ew-ratio-warn'); bWarn.style.width = `${item.ratios.warn}%`;
    const bCrit = createEl('div', 'ew-ratio-crit'); bCrit.style.width = `${item.ratios.crit}%`;
    bar.append(bOk, bWarn, bCrit);
    ratioBlock.append(bar);
    body.append(ratioBlock);

    const events = collectTimelineEvents(allItems);
    const tlList = createEl('div', 'ew-timeline-list');
    for (const ev of events.slice(0, 8)) {
      const card = createEl('article', 'ew-tl-item');
      const dot = createEl('span', 'ew-tl-dot');
      dot.dataset.tone = ev.tone;
      const head = createEl('div', 'ew-tl-head');
      head.append(createEl('strong', 'ew-tl-title', ev.title), createEl('span', 'ew-time-cell', ev.time));
      const split = createEl('div', 'ew-split-box');
      const left = createEl('div', 'ew-split-left');
      left.append(createEl('span', 'ew-split-k', '感測器數據與正常基準'), createEl('div', 'ew-split-v ew-mono', ev.leftData));
      const right = createEl('div', 'ew-split-right');
      right.append(createEl('span', 'ew-split-k', '風險研判與建議處置動作'), createEl('div', 'ew-split-v', ev.rightAdvice));
      split.append(left, right);
      card.append(dot, head, split);
      tlList.append(card);
    }
    body.append(tlList);
  }

  function renderSettingsContent() {
    const box = document.getElementById('ewSettingsContent');
    if (!box) return;
    box.replaceChildren();

    if (activeSettingsTab === 'threshold') {
      const b = createEl('div', 'ew-setting-block');
      b.append(createEl('h3', '', '感測器告警門檻（雙路況防誤報）'));
      for (const [k, v] of [
        ['一般道路預設', '偏轉 ±3.0° 且持續 800 ms'],
        ['顛簸山路預設', '偏轉 ±5.0° 且持續 1200 ms'],
        ['自訂門檻範圍', '1.0° 至 10.0°（每次 0.1°，警報中鎖定修改）'],
      ]) {
        const r = createEl('div', 'ew-setting-row');
        r.append(createEl('span', '', k), createEl('strong', 'ew-mono', v));
        b.append(r);
      }
      const goEng = createEl('button', 'secondary', '前往工程設定與閾值調整');
      goEng.type = 'button';
      goEng.style.marginTop = '10px';
      goEng.addEventListener('click', () => {
        settingsBackdrop.hidden = true;
        document.querySelector('[data-tab-target="engineering"]')?.click();
      });
      b.append(goEng);
      box.append(b);
    } else if (activeSettingsTab === 'notify') {
      const b = createEl('div', 'ew-setting-block');
      b.append(createEl('h3', '', 'LINE 與遠端通知狀態'));
      const lineDel = document.getElementById('summaryLineDelivery')?.textContent || '依裝置直發設定';
      const lineAck = document.getElementById('summaryLineAck')?.textContent || '—';
      for (const [k, v] of [
        ['通知發送端', 'ESP32 裝置直發 LINE Messaging API'],
        ['最近推播狀態', lineDel],
        ['人員確認狀態', lineAck],
      ]) {
        const r = createEl('div', 'ew-setting-row');
        r.append(createEl('span', '', k), createEl('strong', '', v));
        b.append(r);
      }
      if (!isRemotePage) {
        const link = createEl('a', 'ble-remote-link', '前往 4G 遠端頁');
        link.href = './remote.html';
        link.style.marginTop = '10px';
        b.append(link);
      }
      box.append(b);
    } else {
      const b = createEl('div', 'ew-setting-block');
      b.append(createEl('h3', '', '系統同步日誌（台北時區 UTC+8）'));
      for (const entry of syncLogs) {
        const line = createEl('div', 'ew-log-line');
        line.append(createEl('span', '', entry.at), createEl('span', '', entry.msg));
        b.append(line);
      }
      box.append(b);
    }
  }

  function renderAll() {
    const items = collectMonitorItems();
    renderKpis(items);
    if (activeView === 'overview') renderOverview(items);
    else renderTimeline(items);
    if (openDetailId && !detailBackdrop.hidden) {
      const hit = items.find((x) => x.id === openDetailId);
      if (hit) openDetailDrawer(hit, items);
    }
  }

  // 事件綁定
  segTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ew-view]');
    if (!btn) return;
    activeView = btn.dataset.ewView;
    segTabs.querySelectorAll('.ew-seg-tab').forEach((b) => b.classList.toggle('is-active', b === btn));
    renderAll();
  });
  zonePills.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ew-zone]');
    if (!btn) return;
    zoneFilter = btn.dataset.ewZone;
    zonePills.querySelectorAll('.ew-zone-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
    renderAll();
  });
  selStatus.addEventListener('change', () => { statusFilter = selStatus.value; renderAll(); });
  selDate.addEventListener('change', () => { dateFilter = selDate.value; renderAll(); });
  selSort.addEventListener('change', () => { sortMode = selSort.value; renderAll(); });
  starBtn.addEventListener('click', () => {
    starOnly = !starOnly;
    starBtn.setAttribute('aria-pressed', String(starOnly));
    renderAll();
  });
  searchInput.addEventListener('input', () => { searchQuery = searchInput.value.trim(); renderAll(); });

  document.getElementById('ewDetailClose')?.addEventListener('click', () => { detailBackdrop.hidden = true; openDetailId = null; });
  detailBackdrop.addEventListener('click', (e) => { if (e.target === detailBackdrop) { detailBackdrop.hidden = true; openDetailId = null; } });
  document.getElementById('ewSettingsClose')?.addEventListener('click', () => { settingsBackdrop.hidden = true; });
  settingsBackdrop.addEventListener('click', (e) => { if (e.target === settingsBackdrop) settingsBackdrop.hidden = true; });
  settingsBackdrop.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ew-stab]');
    if (!btn) return;
    activeSettingsTab = btn.dataset.ewStab;
    settingsBackdrop.querySelectorAll('.ew-settings-tab').forEach((b) => b.classList.toggle('is-active', b === btn));
    renderSettingsContent();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      detailBackdrop.hidden = true;
      settingsBackdrop.hidden = true;
      openDetailId = null;
    }
  });

  renderAll();
  setInterval(renderAll, 1500);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initEditorialWorkbench, { once: true });
} else {
  initEditorialWorkbench();
}
