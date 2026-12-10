// Interactive Dual-Sensor Angle Trend Chart with Road Threshold & Clickable Alarm Events
const SVG_NS = 'http://www.w3.org/2000/svg';
const FONT_STACK = '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans TC", sans-serif';

export function getWaveformPalette(isLight) {
  if (isLight) {
    return {
      plotBg: '#FAFBFD',
      plotBorder: '#E2E8F0',
      safeFill: 'rgba(16, 185, 129, 0.08)',
      safeStroke: 'rgba(16, 185, 129, 0.22)',
      safeText: '#0F766E',
      gridH: '#E8EEF4',
      gridV: '#EEF3F8',
      zeroLine: '#94A3B8',
      axisText: '#64748B',
      axisZeroText: '#334155',
      thrLine: '#F43F5E',
      thrBadgeBg: '#FFF1F2',
      thrBadgeBorder: '#FECDD3',
      thrBadgeText: '#BE123C',
      s1: '#0071E3',
      s1GradTop: '0.18',
      s2: '#8B5CF6',
      s2GradTop: '0.14',
      dotStroke: '#FFFFFF',
      alarmCore: '#E11D48',
      alarmHalo: 'rgba(225, 29, 72, 0.20)',
      alarmHaloSel: 'rgba(225, 29, 72, 0.34)',
      alarmLabelBg: '#FFF1F2',
      alarmLabelBorder: '#FDA4AF',
      alarmLabelText: '#9F1239',
      cursorLine: 'rgba(244, 63, 94, 0.45)',
      emptyBg: '#FFFFFF',
      emptyBorder: '#CBD5E1',
      emptyTitle: '#1E293B',
      emptySub: '#64748B',
      emptyAccent: '#0D9488',
    };
  }
  return {
    plotBg: '#0B1220',
    plotBorder: 'rgba(148, 163, 184, 0.20)',
    safeFill: 'rgba(20, 184, 166, 0.10)',
    safeStroke: 'rgba(45, 212, 191, 0.22)',
    safeText: '#5EEAD4',
    gridH: 'rgba(148, 163, 184, 0.13)',
    gridV: 'rgba(148, 163, 184, 0.08)',
    zeroLine: 'rgba(148, 163, 184, 0.38)',
    axisText: '#94A3B8',
    axisZeroText: '#E2E8F0',
    thrLine: '#FB7185',
    thrBadgeBg: 'rgba(244, 63, 94, 0.16)',
    thrBadgeBorder: 'rgba(251, 113, 133, 0.44)',
    thrBadgeText: '#FDA4AF',
    s1: '#38BDF8',
    s1GradTop: '0.24',
    s2: '#A78BFA',
    s2GradTop: '0.20',
    dotStroke: '#0B1220',
    alarmCore: '#FB7185',
    alarmHalo: 'rgba(251, 113, 133, 0.24)',
    alarmHaloSel: 'rgba(251, 113, 133, 0.40)',
    alarmLabelBg: 'rgba(159, 18, 57, 0.85)',
    alarmLabelBorder: 'rgba(251, 113, 133, 0.55)',
    alarmLabelText: '#FFE4E6',
    cursorLine: 'rgba(251, 113, 133, 0.52)',
    emptyBg: 'rgba(15, 23, 42, 0.90)',
    emptyBorder: 'rgba(148, 163, 184, 0.24)',
    emptyTitle: '#E2E8F0',
    emptySub: '#94A3B8',
    emptyAccent: '#2DD4BF',
  };
}

function isLightTheme() {
  return typeof document !== 'undefined' && document.documentElement?.dataset?.theme === 'light';
}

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
        '<span class="trend-explain-empty">尚無鬆脫事件；觸發警報後可點選紅點查看超標感知器。</span>';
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
        <strong class="trend-explain-title">達 ${ev.modeLabel}門檻 ${ev.thr.toFixed(1)}°</strong>
        <span class="trend-explain-time">${fmtTime(ev.ts)}</span>
      </div>
      <p class="trend-explain-desc">偏轉 <strong>${signed}</strong>（${mag}° ≥ ${ev.thr.toFixed(1)}°），已觸發蜂鳴器、車斗標亮與 LINE 警報。</p>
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

    const pal = getWaveformPalette(isLightTheme());
    const W = 720, H = 236;
    svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const L = 48, R = 700, T = 18, B = 200;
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

    // SVG defs: plot clipPath + soft vertical area gradients
    const defs = el('defs');
    const clip = el('clipPath', { id: 'wf-plot-clip' });
    clip.appendChild(el('rect', { x: L, y: T, width: plotW, height: plotH, rx: 8 }));
    defs.appendChild(clip);

    const mkGrad = (id, color, topOp) => {
      const g = el('linearGradient', { id, x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
      g.appendChild(el('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': topOp }));
      g.appendChild(el('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0' }));
      return g;
    };
    defs.appendChild(mkGrad('wf-grad-s1', pal.s1, pal.s1GradTop));
    defs.appendChild(mkGrad('wf-grad-s2', pal.s2, pal.s2GradTop));
    svgEl.appendChild(defs);

    // Clean oscilloscope plot frame
    svgEl.appendChild(el('rect', {
      x: L, y: T, width: plotW, height: plotH, rx: 8,
      fill: pal.plotBg,
      stroke: pal.plotBorder,
      'stroke-width': 1,
      class: 'wf-plot-bg',
    }));

    const plotLayer = el('g', { 'clip-path': 'url(#wf-plot-clip)' });

    // Soft teal safe zone band (0° to threshold) — replaces harsh pink danger block
    const yThr = yFor(currentThreshold);
    const safeH = Math.max(0, B - yThr);
    plotLayer.appendChild(el('rect', {
      x: L, y: yThr, width: plotW, height: safeH,
      fill: pal.safeFill,
      class: 'wf-safe-band',
    }));

    // Subtle vertical time-division guides
    for (let i = 1; i <= 4; i++) {
      const vx = L + (plotW * i) / 5;
      plotLayer.appendChild(el('line', {
        x1: vx.toFixed(1), y1: T, x2: vx.toFixed(1), y2: B,
        stroke: pal.gridV,
        'stroke-width': 1,
        'stroke-dasharray': '3 3',
        class: 'wf-grid-v',
      }));
    }

    // Horizontal gridlines & crisp tabular-nums Y-axis labels
    const yStep = maxDeg <= 10 ? 2 : 4;
    for (let v = 0; v <= maxDeg; v += yStep) {
      const y = yFor(v);
      const isZero = v === 0;
      plotLayer.appendChild(el('line', {
        x1: L, y1: y.toFixed(1), x2: R, y2: y.toFixed(1),
        stroke: isZero ? pal.zeroLine : pal.gridH,
        'stroke-width': isZero ? 1.25 : 1,
        class: isZero ? 'wf-axis-zero' : 'wf-grid-h',
      }));
      svgEl.appendChild(el('text', {
        x: L - 10, y: (y + 4).toFixed(1),
        'text-anchor': 'end',
        fill: isZero ? pal.axisZeroText : pal.axisText,
        'font-size': isZero ? 11.5 : 11,
        'font-weight': isZero ? 700 : 500,
        'font-family': FONT_STACK,
        style: 'font-variant-numeric: tabular-nums;',
        class: 'wf-axis-txt',
      }, `${v}°`));
    }

    // Subtle inline safe-zone label
    if (safeH >= 20) {
      plotLayer.appendChild(el('text', {
        x: L + 10, y: (B - 7).toFixed(1),
        fill: pal.safeText,
        'fill-opacity': 0.85,
        'font-size': 10,
        'font-weight': 600,
        'font-family': FONT_STACK,
        style: 'font-variant-numeric: tabular-nums; letter-spacing: 0.02em;',
        class: 'wf-safe-txt',
      }, `安全區 ±${currentThreshold.toFixed(0)}°`));
    }

    // Refined coral-rose dashed threshold line
    plotLayer.appendChild(el('line', {
      x1: L, y1: yThr.toFixed(1), x2: R, y2: yThr.toFixed(1),
      stroke: pal.thrLine,
      'stroke-width': 1.5,
      'stroke-dasharray': '5 4',
      class: 'wf-thr-line',
    }));

    svgEl.appendChild(plotLayer);

    // Compact threshold pill badge
    const thrLabel = `${currentModeLabel}門檻 ${currentThreshold.toFixed(1)}°`;
    const badgeW = Math.max(114, thrLabel.length * 10 + 18);
    const badgeH = 21;
    const badgeX = R - badgeW - 8;
    const badgeY = Math.max(T + 5, yThr - badgeH - 5);
    svgEl.appendChild(el('rect', {
      x: badgeX, y: badgeY, width: badgeW, height: badgeH, rx: 10.5,
      fill: pal.thrBadgeBg,
      stroke: pal.thrBadgeBorder,
      'stroke-width': 1,
      class: 'wf-thr-badge',
    }));
    svgEl.appendChild(el('text', {
      x: badgeX + badgeW / 2, y: badgeY + 14.5,
      'text-anchor': 'middle',
      fill: pal.thrBadgeText,
      'font-size': 10.5,
      'font-weight': 700,
      'font-family': FONT_STACK,
      style: 'font-variant-numeric: tabular-nums;',
      class: 'wf-thr-txt',
    }, thrLabel));

    if (!points.length) {
      const boxW = 336, boxH = 52;
      const boxX = (L + R - boxW) / 2;
      const boxY = (T + B - boxH) / 2 - 4;
      const emptyG = el('g', { class: 'wf-empty-group' });
      emptyG.appendChild(el('rect', {
        x: boxX, y: boxY, width: boxW, height: boxH, rx: 12,
        fill: pal.emptyBg,
        stroke: pal.emptyBorder,
        'stroke-width': 1,
        'fill-opacity': 0.94,
        class: 'wf-empty-card',
      }));
      // Minimal oscilloscope waveform glyph
      const iconX = boxX + 20, iconY = boxY + boxH / 2;
      emptyG.appendChild(el('circle', {
        cx: iconX, cy: iconY, r: 4,
        fill: pal.emptyAccent,
        'fill-opacity': 0.22,
      }));
      emptyG.appendChild(el('circle', {
        cx: iconX, cy: iconY, r: 2.2,
        fill: pal.emptyAccent,
      }));
      emptyG.appendChild(el('path', {
        d: `M ${iconX + 8} ${iconY} L ${iconX + 13} ${iconY} L ${iconX + 16} ${iconY - 6} L ${iconX + 20} ${iconY + 5} L ${iconX + 23} ${iconY} L ${iconX + 28} ${iconY}`,
        fill: 'none',
        stroke: pal.emptyAccent,
        'stroke-width': 1.6,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }));
      emptyG.appendChild(el('text', {
        x: boxX + 58, y: boxY + 23,
        fill: pal.emptyTitle,
        'font-size': 12.5,
        'font-weight': 700,
        'font-family': FONT_STACK,
        class: 'wf-empty-title',
      }, '待命監測中 · 尚無回報資料'));
      emptyG.appendChild(el('text', {
        x: boxX + 58, y: boxY + 40,
        fill: pal.emptySub,
        'font-size': 11,
        'font-weight': 500,
        'font-family': FONT_STACK,
        class: 'wf-empty-sub',
      }, '連接裝置或開啟試用後即時繪製雙通道波形'));
      svgEl.appendChild(emptyG);
      renderEventStrip();
      renderExplain();
      return;
    }

    // Helper to build polyline path + gradient area fill + latest point + peak point
    const buildSeries = key => {
      let d = '', area = '';
      let firstX = null, lastPt = null, peakPt = null;
      points.forEach((p, idx) => {
        if (p[key] === null) return;
        const mag = Math.abs(p[key]);
        const x = xForIdx(idx);
        const y = yFor(mag);
        const xs = x.toFixed(1), ys = y.toFixed(1);
        if (!d) {
          d = `M ${xs} ${ys}`;
          firstX = xs;
        } else {
          d += ` L ${xs} ${ys}`;
        }
        lastPt = { x, y, val: p[key], mag };
        if (!peakPt || mag > peakPt.mag) peakPt = { x, y, val: p[key], mag };
      });
      if (d && firstX !== null && lastPt) {
        area = `${d} L ${lastPt.x.toFixed(1)} ${B} L ${firstX} ${B} Z`;
      }
      return { d, area, lastPt, peakPt };
    };

    const s1 = buildSeries('a1');
    const s2 = buildSeries('a2');
    const dataLayer = el('g', { 'clip-path': 'url(#wf-plot-clip)' });

    if (s1.area) dataLayer.appendChild(el('path', { d: s1.area, fill: 'url(#wf-grad-s1)', class: 'wf-area s1' }));
    if (s2.area) dataLayer.appendChild(el('path', { d: s2.area, fill: 'url(#wf-grad-s2)', class: 'wf-area s2' }));
    if (s1.d) {
      dataLayer.appendChild(el('path', {
        d: s1.d, fill: 'none', stroke: pal.s1,
        'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        class: 'wf-line s1',
      }));
    }
    if (s2.d) {
      dataLayer.appendChild(el('path', {
        d: s2.d, fill: 'none', stroke: pal.s2,
        'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        class: 'wf-line s2',
      }));
    }
    svgEl.appendChild(dataLayer);

    // Live endpoint indicators (double-ring beacon)
    const drawLiveDot = (pt, color, cls) => {
      if (!pt) return;
      svgEl.appendChild(el('circle', {
        cx: pt.x.toFixed(1), cy: pt.y.toFixed(1), r: 7.5,
        fill: color, 'fill-opacity': 0.20,
      }));
      svgEl.appendChild(el('circle', {
        cx: pt.x.toFixed(1), cy: pt.y.toFixed(1), r: 4,
        fill: color, stroke: pal.dotStroke, 'stroke-width': 1.8,
        class: `wf-live-dot ${cls}`,
      }));
    };
    drawLiveDot(s1.lastPt, pal.s1, 's1');
    drawLiveDot(s2.lastPt, pal.s2, 's2');

    // X-axis time ticks (start, mid, end)
    const tickIdxs = points.length >= 3 ? [0, Math.floor((points.length - 1) / 2), points.length - 1] : [0];
    tickIdxs.forEach(idx => {
      svgEl.appendChild(el('text', {
        x: xForIdx(idx).toFixed(1), y: B + 21,
        'text-anchor': idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle',
        fill: pal.axisText,
        'font-size': 10.5,
        'font-weight': 500,
        'font-family': FONT_STACK,
        style: 'font-variant-numeric: tabular-nums;',
        class: 'wf-axis-txt',
      }, fmtTime(points[idx].ts)));
    });

    // Plot clickable alarm event markers with crisp peak callout
    events.forEach(ev => {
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
          x1: cx.toFixed(1), y1: T, x2: cx.toFixed(1), y2: B,
          stroke: pal.cursorLine,
          'stroke-width': 1.25,
          'stroke-dasharray': '3 3',
          class: 'wf-cursor-line',
        }));
      }

      const g = el('g', {
        class: `trend-event-dot${isSel ? ' is-selected' : ''}`,
        tabindex: '0',
        role: 'button',
        'aria-label': `警報事件：${ev.sensorId === 1 ? '一號' : '二號'}感知器 ${ev.loc} ${Math.abs(ev.angle).toFixed(1)}°`,
      });
      g.appendChild(el('circle', {
        cx: cx.toFixed(1), cy: cy.toFixed(1), r: isSel ? 12.5 : 9.5,
        fill: isSel ? pal.alarmHaloSel : pal.alarmHalo,
        class: 'wf-event-halo',
      }));
      g.appendChild(el('circle', {
        cx: cx.toFixed(1), cy: cy.toFixed(1), r: isSel ? 5.8 : 4.6,
        fill: pal.alarmCore,
        stroke: pal.dotStroke,
        'stroke-width': 2,
        class: `wf-event-core s${ev.sensorId}`,
      }));

      // Crisp pill annotation on selected or compact tag on others
      const lblText = isSel ? `#${ev.sensorId} ${Math.abs(ev.angle).toFixed(1)}°` : `#${ev.sensorId}`;
      const lblW = isSel ? 54 : 26;
      const lblH = 17;
      const lblX = Math.max(L + 4, Math.min(R - lblW - 4, cx - lblW / 2));
      const lblY = cy - lblH - 9 < T + 2 ? cy + 10 : cy - lblH - 9;
      g.appendChild(el('rect', {
        x: lblX.toFixed(1), y: lblY.toFixed(1), width: lblW, height: lblH, rx: 8.5,
        fill: pal.alarmLabelBg,
        stroke: pal.alarmLabelBorder,
        'stroke-width': 1,
      }));
      g.appendChild(el('text', {
        x: (lblX + lblW / 2).toFixed(1), y: (lblY + 12).toFixed(1),
        'text-anchor': 'middle',
        fill: pal.alarmLabelText,
        'font-size': 10,
        'font-weight': 700,
        'font-family': FONT_STACK,
        style: 'font-variant-numeric: tabular-nums;',
        class: 'wf-event-lbl',
      }, lblText));

      g.addEventListener('click', () => selectEvent(ev.id));
      g.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectEvent(ev.id); }
      });
      svgEl.appendChild(g);
    });

    renderEventStrip();
    renderExplain();
  }

  // Re-render automatically when light/dark theme toggles
  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.documentElement) {
    const themeObs = new MutationObserver(() => render());
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  return { reset, setThreshold, pushSample, seedDemoHistory, selectEvent, render };
}
