// Interactive Dual-Sensor Angle Trend Chart with Road Threshold & Clickable Alarm Events
const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, text = '') {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text) node.textContent = text;
  return node;
}

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString('zh-TW', { hour12: false });
}

export function createTrendChart({
  svgEl,
  eventStripEl,
  explainEl,
  thresholdLabelEl,
  onSelectEvent,
}) {
  const MAX_POINTS = 48;
  let points = []; // { ts, a1, a2, thr }
  let events = []; // { id, ts, sensorId, loc, angle, thr, modeLabel }
  let selectedEventId = null;
  let currentThreshold = 3.0;
  let currentModeLabel = '一般道路';
  let nextEventId = 1;
  let prevAlarm = [false, false];

  function reset() {
    points = [];
    events = [];
    selectedEventId = null;
    prevAlarm = [false, false];
    render();
  }

  function setThreshold(deg, modeLabel) {
    currentThreshold = deg;
    currentModeLabel = modeLabel || (deg >= 5 ? '顛簸山路' : '一般道路');
    if (thresholdLabelEl) {
      thresholdLabelEl.textContent = `門檻 ${currentThreshold.toFixed(1)}°（${currentModeLabel}）`;
    }
    render();
  }

  function pushSample({ ts = Date.now(), a1 = null, a2 = null, loc1 = '前左', loc2 = '後右', alarm1 = false, alarm2 = false }) {
    points.push({ ts, a1, a2, thr: currentThreshold });
    if (points.length > MAX_POINTS) {
      const droppedTs = points[0].ts;
      points.shift();
      events = events.filter(ev => ev.ts >= droppedTs);
      if (selectedEventId && !events.some(ev => ev.id === selectedEventId)) {
        selectedEventId = events.length ? events[events.length - 1].id : null;
      }
    }

    // Record rising-edge alarm events
    const check = (idx, isAlarm, angle, loc) => {
      if (isAlarm && !prevAlarm[idx] && angle !== null) {
        const ev = {
          id: nextEventId++,
          ts,
          sensorId: idx + 1,
          loc,
          angle,
          thr: currentThreshold,
          modeLabel: currentModeLabel,
        };
        events.push(ev);
        if (events.length > 12) events.shift();
        selectedEventId = ev.id;
      }
      prevAlarm[idx] = Boolean(isAlarm);
    };
    check(0, alarm1, a1, loc1);
    check(1, alarm2, a2, loc2);

    render();
  }

  function seedDemoHistory(loc1 = '前左', loc2 = '後右') {
    reset();
    const now = Date.now();
    // 14-point realistic baseline including a brief pothole bump (2.2° < threshold, no alarm)
    const seq = [
      [0.2, -0.1], [0.3, -0.2], [0.5, -0.3], [0.4, -0.2],
      [2.2, -1.5], [1.1, -0.6], [0.5, -0.3], [0.3, -0.2],
      [0.6, -0.4], [0.4, -0.3], [0.5, -0.2], [0.6, -0.4],
    ];
    seq.forEach(([a1, a2], i) => {
      const ts = now - (seq.length - i) * 1500;
      points.push({ ts, a1, a2, thr: currentThreshold });
    });
    render();
  }

  function selectEvent(id) {
    selectedEventId = id;
    render();
    const ev = events.find(e => e.id === id);
    if (ev && onSelectEvent) onSelectEvent(ev);
  }

  function renderExplain() {
    if (!explainEl) return;
    if (!events.length) {
      explainEl.dataset.hasEvent = 'false';
      explainEl.innerHTML =
        '<span class="trend-explain-empty">尚無鬆脫事件。連線或開啟展示模擬觸發鬆脫後，點選圖上紅點即可查看是哪一組超過門檻。</span>';
      return;
    }
    const ev = events.find(e => e.id === selectedEventId) || events[events.length - 1];
    selectedEventId = ev.id;
    explainEl.dataset.hasEvent = 'true';
    const mag = Math.abs(ev.angle).toFixed(1);
    const signed = `${ev.angle >= 0 ? '+' : ''}${ev.angle.toFixed(1)}°`;
    const who = ev.sensorId === 1 ? '一號感知器 #1' : '二號感知器 #2';
    const chipCls = ev.sensorId === 1 ? 's1' : 's2';
    explainEl.innerHTML = `
      <div class="trend-explain-row">
        <span class="sensor-chip ${chipCls}">${who}</span>
        <span class="loc-badge">${ev.loc}</span>
        <strong class="trend-explain-title">超過 ${ev.modeLabel}門檻 ${ev.thr.toFixed(1)}°</strong>
        <span class="trend-explain-time">${fmtTime(ev.ts)}</span>
      </div>
      <p class="trend-explain-desc">實測偏轉 <strong>${signed}</strong>（絕對值 ${mag}° ≥ 門檻 ${ev.thr.toFixed(1)}°），系統同步觸發蜂鳴器、貨車標亮與遠端警報。</p>
    `;
  }

  function renderEventStrip() {
    if (!eventStripEl) return;
    eventStripEl.innerHTML = '';
    if (!events.length) {
      const span = document.createElement('span');
      span.className = 'trend-strip-empty';
      span.textContent = '無警報標記';
      eventStripEl.appendChild(span);
      return;
    }
    events.slice(-6).forEach(ev => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `trend-event-pill${ev.id === selectedEventId ? ' is-selected' : ''}`;
      btn.dataset.sensor = String(ev.sensorId);
      btn.setAttribute('aria-pressed', String(ev.id === selectedEventId));
      btn.textContent = `${fmtTime(ev.ts)} · #${ev.sensorId} ${ev.loc} (${Math.abs(ev.angle).toFixed(1)}°)`;
      btn.addEventListener('click', () => selectEvent(ev.id));
      eventStripEl.appendChild(btn);
    });
  }

  function render() {
    if (!svgEl) return;
    svgEl.innerHTML = '';

    const W = 720, H = 220;
    const L = 44, R = 696, T = 18, B = 186;
    const plotW = R - L, plotH = B - T;

    let maxDeg = Math.max(8, currentThreshold + 3);
    for (const p of points) {
      if (p.a1 !== null) maxDeg = Math.max(maxDeg, Math.ceil(Math.abs(p.a1) + 1.5));
      if (p.a2 !== null) maxDeg = Math.max(maxDeg, Math.ceil(Math.abs(p.a2) + 1.5));
    }
    maxDeg = Math.min(18, Math.ceil(maxDeg / 2) * 2);

    const yFor = deg => B - (Math.min(maxDeg, Math.max(0, deg)) / maxDeg) * plotH;
    const xForIdx = idx => {
      if (points.length <= 1) return L + plotW * 0.5;
      return L + (idx / (points.length - 1)) * plotW;
    };

    // Gridlines & Y labels
    const yStep = maxDeg <= 10 ? 2 : 4;
    for (let v = 0; v <= maxDeg; v += yStep) {
      const y = yFor(v);
      svgEl.appendChild(el('line', { x1: L, y1: y, x2: R, y2: y, class: 'trend-grid' }));
      svgEl.appendChild(el('text', { x: L - 8, y: y + 4, 'text-anchor': 'end', class: 'trend-axis-txt' }, `${v}°`));
    }

    // Danger zone tint above threshold
    const yThr = yFor(currentThreshold);
    svgEl.appendChild(el('rect', {
      x: L, y: T, width: plotW, height: Math.max(0, yThr - T),
      class: 'trend-danger-zone',
    }));

    // Threshold dashed line + right label
    svgEl.appendChild(el('line', {
      x1: L, y1: yThr, x2: R, y2: yThr,
      class: 'trend-thr-line',
    }));
    svgEl.appendChild(el('text', {
      x: R - 4, y: Math.max(T + 12, yThr - 6),
      'text-anchor': 'end',
      class: 'trend-thr-txt',
    }, `${currentModeLabel}門檻 ${currentThreshold.toFixed(1)}°`));

    if (!points.length) {
      svgEl.appendChild(el('text', {
        x: (L + R) / 2, y: (T + B) / 2 + 4,
        'text-anchor': 'middle',
        class: 'trend-empty-txt',
      }, '連線 ESP32 或點選「展示模擬」即時繪製雙感知器角度趨勢'));
      renderEventStrip();
      renderExplain();
      return;
    }

    // Helper to build polyline path for sensor 1 or 2
    const buildPath = key => {
      let d = '';
      points.forEach((p, idx) => {
        if (p[key] === null) return;
        const x = xForIdx(idx).toFixed(1);
        const y = yFor(Math.abs(p[key])).toFixed(1);
        d += d ? ` L ${x} ${y}` : `M ${x} ${y}`;
      });
      return d;
    };

    const d1 = buildPath('a1');
    const d2 = buildPath('a2');
    if (d1) svgEl.appendChild(el('path', { d: d1, class: 'trend-line s1' }));
    if (d2) svgEl.appendChild(el('path', { d: d2, class: 'trend-line s2' }));

    // X-axis time ticks (start, mid, end)
    const tickIdxs = points.length >= 3 ? [0, Math.floor((points.length - 1) / 2), points.length - 1] : [0];
    tickIdxs.forEach(idx => {
      svgEl.appendChild(el('text', {
        x: xForIdx(idx), y: B + 18,
        'text-anchor': idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle',
        class: 'trend-axis-txt',
      }, fmtTime(points[idx].ts)));
    });

    // Plot clickable alarm event markers
    events.forEach(ev => {
      // Find closest sample index by timestamp
      let bestIdx = 0, bestDiff = Infinity;
      points.forEach((p, i) => {
        const diff = Math.abs(p.ts - ev.ts);
        if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
      });
      const cx = xForIdx(bestIdx);
      const cy = yFor(Math.abs(ev.angle));
      const isSel = ev.id === selectedEventId;

      if (isSel) {
        svgEl.appendChild(el('line', {
          x1: cx, y1: T, x2: cx, y2: B,
          class: 'trend-cursor-line',
        }));
      }

      const g = el('g', {
        class: `trend-event-dot${isSel ? ' is-selected' : ''}`,
        tabindex: '0',
        role: 'button',
        'aria-label': `警報事件：${ev.sensorId === 1 ? '一號' : '二號'}感知器 ${ev.loc} ${Math.abs(ev.angle).toFixed(1)}°`,
      });
      g.appendChild(el('circle', { cx, cy, r: isSel ? 13 : 10, class: 'trend-event-halo' }));
      g.appendChild(el('circle', { cx, cy, r: isSel ? 7 : 5.5, class: `trend-event-core s${ev.sensorId}` }));
      g.appendChild(el('text', { x: cx, y: cy - 12, 'text-anchor': 'middle', class: 'trend-event-lbl' }, `#${ev.sensorId}`));
      g.addEventListener('click', () => selectEvent(ev.id));
      g.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectEvent(ev.id); }
      });
      svgEl.appendChild(g);
    });

    renderEventStrip();
    renderExplain();
  }

  return { reset, setThreshold, pushSample, seedDemoHistory, selectEvent, render };
}
