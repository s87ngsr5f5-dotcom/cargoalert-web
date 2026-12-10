// CargoAlert v4.0 Studio-Grade 3.5T Commercial Flatbed Truck Model
// Photorealistic 3/4 Isometric + Top-Down Fuso Canter / Hino 300 Flatbed with
// studio floor lighting, soft ambient shadows, diamond-plate steel deck, wood pallets,
// multi-crate industrial cargo, ratchet tensioner buckles, and zero-overlap callouts.

const ISO_OX = 112, ISO_OY = 312;
const UX = 0.84, UY = -0.35;
const VX = 0.78, VY = 0.42;
const ZY = -0.90;

function iso(u, v, z) {
  return [
    +(ISO_OX + u * UX + v * VX).toFixed(1),
    +(ISO_OY + u * UY + v * VY + z * ZY).toFixed(1),
  ];
}
function isoPts(arr) {
  return arr.map(([u, v, z]) => iso(u, v, z).join(',')).join(' ');
}

function isoCircleUZ(u0, v0, z0, r, steps = 32, startDeg = 0, endDeg = 360) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((startDeg + (endDeg - startDeg) * (i / steps)) * Math.PI) / 180;
    pts.push(iso(u0 + r * Math.cos(a), v0, z0 + r * Math.sin(a)));
  }
  return pts;
}

// Zero-collision 3D pin coordinates on cargo shoulders, headboard, tailgate & side hooks
const C_FC = iso(104, 18, 122);  // Left-top of steel headboard
const C_FL = iso(144, 16, 88);   // Front-left cargo shoulder strap
const C_ML = iso(214, 16, 88);   // Mid-left cargo shoulder strap
const C_RL = iso(298, 16, 88);   // Rear-left cargo shoulder strap
const C_FR = iso(144, 124, 62);  // Front-right flatbed rail hook
const C_MR = iso(208, 124, 62);  // Mid-right flatbed rail hook
const C_RR = iso(298, 124, 62);  // Rear-right flatbed rail hook
const C_RC = iso(336, 62, 65);   // Rear tailgate top center

export const MODEL_SLOTS = [
  { id: 'front-left',   label: '前左', truck: { x: 194, y: 178, strap: 'h-front', side: 'left'   }, cargo: { x: C_FL[0], y: C_FL[1], strap: 'c-front', side: 'top-left'     } },
  { id: 'front-center', label: '前中', truck: { x: 300, y: 152, strap: 'v-front', side: 'top'    }, cargo: { x: C_FC[0], y: C_FC[1], strap: 'c-top-f', side: 'top-left'     } },
  { id: 'front-right',  label: '前右', truck: { x: 406, y: 178, strap: 'h-front', side: 'right'  }, cargo: { x: C_FR[0], y: C_FR[1], strap: 'c-front', side: 'bottom-right' } },
  { id: 'mid-left',     label: '中左', truck: { x: 194, y: 248, strap: 'h-mid',   side: 'left'   }, cargo: { x: C_ML[0], y: C_ML[1], strap: 'c-mid',   side: 'top-left'     } },
  { id: 'mid-right',    label: '中右', truck: { x: 406, y: 248, strap: 'h-mid',   side: 'right'  }, cargo: { x: C_MR[0], y: C_MR[1], strap: 'c-mid',   side: 'bottom-right' } },
  { id: 'rear-left',    label: '後左', truck: { x: 194, y: 318, strap: 'h-rear',  side: 'left'   }, cargo: { x: C_RL[0], y: C_RL[1], strap: 'c-rear',  side: 'top-left'     } },
  { id: 'rear-center',  label: '後尾', truck: { x: 300, y: 348, strap: 'v-rear',  side: 'bottom' }, cargo: { x: C_RC[0], y: C_RC[1], strap: 'c-top-r', side: 'tail'         } },
  { id: 'rear-right',   label: '後右', truck: { x: 406, y: 318, strap: 'h-rear',  side: 'right'  }, cargo: { x: C_RR[0], y: C_RR[1], strap: 'c-rear',  side: 'bottom-right' } },
];

export const PRESETS = {
  diagonal: { name: '對角固定', s1: 'front-left',   s2: 'rear-right'  },
  front:    { name: '前側雙綁', s1: 'front-left',   s2: 'front-right' },
  left:     { name: '左側雙綁', s1: 'front-left',   s2: 'rear-left'   },
  center:   { name: '前後軸向', s1: 'front-center', s2: 'rear-center' },
};

const STORAGE_PREFIX = 'cargoalert.model.layout.v1.';
const THEME_KEY = 'cargoalert.theme.v2';
const SVG_NS = 'http://www.w3.org/2000/svg';
const VB_W = 600, VB_H = 420;

function el(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== null) node.textContent = text;
  return node;
}

export function initThemeToggle(btnId = 'themeToggle') {
  const apply = theme => {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolved === 'dark' ? '#12161B' : '#E9ECEF');
    const btn = document.getElementById(btnId);
    if (btn) {
      const dark = resolved === 'dark';
      const lightOpt = btn.querySelector('[data-theme-opt="light"]');
      const darkOpt = btn.querySelector('[data-theme-opt="dark"]');
      if (lightOpt && darkOpt) {
        lightOpt.classList.toggle('is-active', !dark);
        darkOpt.classList.toggle('is-active', dark);
      } else {
        btn.textContent = dark ? '切換淺色' : '切換深色';
      }
      btn.setAttribute('aria-pressed', String(dark));
      btn.setAttribute('aria-label', dark ? '淺色 深色 主題切換，目前為深色主題' : '淺色 深色 主題切換，目前為淺色主題');
    }
  };
  let saved = 'light';
  try { saved = localStorage.getItem(THEME_KEY) || 'light'; } catch {}
  apply(saved);
  document.getElementById(btnId)?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, next); } catch {}
    apply(next);
  });
}

export function slotById(id) {
  return MODEL_SLOTS.find(s => s.id === id) || MODEL_SLOTS[0];
}

export function createCargoModel({ containerId, onChange, onSelectSensor } = {}) {
  let deviceKey = 'default';
  let activeSensor = 1;
  let draggingSensor = 0;
  let hoverSlotId = '';
  const isMobileViewport = () => typeof window !== 'undefined' && Number.isFinite(window.innerWidth) && window.innerWidth <= 768;
  let cargo3dRequested = false;
  let config = {
    view: 'truck',
    s1: 'front-left',
    s2: 'rear-right',
    note1: '',
    note2: '',
  };
  let liveSensors = [
    { sensorId: 1, valid: false, calibrated: false, state: 'offline', delta: null, fault: 0 },
    { sensorId: 2, valid: false, calibrated: false, state: 'offline', delta: null, fault: 0 },
  ];
  let liveStale = true;

  function load(devId) {
    deviceKey = devId || 'default';
    config.view = 'truck';
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_PREFIX + deviceKey) || 'null');
      if (saved && typeof saved === 'object') {
        if ((saved.view === 'truck' || saved.view === 'cargo') && !(isMobileViewport() && !cargo3dRequested && saved.view === 'cargo')) {
          config.view = saved.view;
        }
        if (MODEL_SLOTS.some(s => s.id === saved.s1)) config.s1 = saved.s1;
        if (MODEL_SLOTS.some(s => s.id === saved.s2) && saved.s2 !== config.s1) config.s2 = saved.s2;
        if (typeof saved.note1 === 'string') config.note1 = saved.note1.slice(0, 20);
        if (typeof saved.note2 === 'string') config.note2 = saved.note2.slice(0, 20);
      }
    } catch {}
    render();
    onChange?.(getPlacementInfo());
  }

  function save() {
    try { localStorage.setItem(STORAGE_PREFIX + deviceKey, JSON.stringify(config)); } catch {}
  }

  function getPlacementInfo() {
    const p1 = slotById(config.s1), p2 = slotById(config.s2);
    return {
      view: config.view,
      activeSensor,
      1: { slotId: p1.id, label: p1.label, note: config.note1.trim() },
      2: { slotId: p2.id, label: p2.label, note: config.note2.trim() },
    };
  }

  function formatLocation(sensorId) {
    const info = getPlacementInfo()[sensorId];
    if (!info) return '';
    return info.note ? `${info.label}·${info.note}` : info.label;
  }

  function placeSensor(sensorId, slotId) {
    if (!MODEL_SLOTS.some(s => s.id === slotId)) return;
    if (sensorId === 1) {
      if (config.s2 === slotId) config.s2 = config.s1;
      config.s1 = slotId;
    } else {
      if (config.s1 === slotId) config.s1 = config.s2;
      config.s2 = slotId;
    }
    save();
    render();
    onChange?.(getPlacementInfo());
  }

  function setView(view) {
    if (view !== 'truck' && view !== 'cargo') return;
    if (view === 'cargo') cargo3dRequested = true;
    config.view = view;
    save();
    render();
  }

  function setActiveSensor(id) {
    activeSensor = id === 2 ? 2 : 1;
    render();
    onSelectSensor?.(activeSensor);
  }

  function applyPreset(presetKey) {
    const p = PRESETS[presetKey];
    if (!p) return;
    config.s1 = p.s1;
    config.s2 = p.s2;
    save();
    render();
    onChange?.(getPlacementInfo());
  }

  function setNote(sensorId, value) {
    const clean = String(value || '').slice(0, 20);
    if (sensorId === 1) config.note1 = clean;
    else config.note2 = clean;
    save();
    onChange?.(getPlacementInfo());
  }

  function sensorVisualState(s) {
    if (!s) return 'offline';
    if (s.preserveOnStale && s.state === 'alarm') return 'alarm';
    if (liveStale) return 'offline';
    if (!s.valid || s.fault) return 'sensor_error';
    if (!s.calibrated) return 'uncalibrated';
    return s.state || 'normal';
  }

  function strapStateFor(strapKey) {
    const states = [];
    for (const [idx, slotId] of [[0, config.s1], [1, config.s2]]) {
      const slot = slotById(slotId);
      const key = config.view === 'truck' ? slot.truck.strap : slot.cargo.strap;
      if (key === strapKey) states.push(sensorVisualState(liveSensors[idx]));
    }
    if (!states.length) return 'idle';
    if (states.includes('alarm')) return 'alarm';
    if (states.includes('confirming') || states.includes('warning')) return 'confirming';
    if (states.includes('sensor_error')) return 'sensor_error';
    if (states.includes('normal')) return 'normal';
    return 'standby';
  }

  function clientToSvg(svg, clientX, clientY) {
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: ((clientX - rect.left) / rect.width) * VB_W,
      y: ((clientY - rect.top) / rect.height) * VB_H,
    };
  }

  function nearestSlot(x, y, viewName) {
    let best = null, bestD = 9999;
    for (const s of MODEL_SLOTS) {
      const pt = viewName === 'truck' ? s.truck : s.cargo;
      const d = Math.hypot(pt.x - x, pt.y - y);
      if (d < bestD) { bestD = d; best = s; }
    }
    return bestD <= 68 ? best : null;
  }

  function attachDragHandlers(svg, viewName) {
    const finishDrag = () => {
      if (!draggingSensor) return;
      const sId = draggingSensor;
      const target = hoverSlotId;
      draggingSensor = 0;
      hoverSlotId = '';
      if (target) placeSensor(sId, target);
      else render();
    };
    svg.addEventListener('pointermove', evt => {
      if (!draggingSensor) return;
      const p = clientToSvg(svg, evt.clientX, evt.clientY);
      const near = nearestSlot(p.x, p.y, viewName);
      const nextId = near ? near.id : '';
      if (nextId !== hoverSlotId) {
        hoverSlotId = nextId;
        svg.querySelectorAll('.cm-slot').forEach(g => {
          g.classList.toggle('cm-drop-target', g.dataset.slot === hoverSlotId);
        });
      }
    });
    svg.addEventListener('pointerup', finishDrag);
    svg.addEventListener('pointercancel', finishDrag);
  }

  function appendDefs(svg) {
    const defs = el('defs');

    // Soft studio ambient occlusion shadow & headlamp glow filters
    const softShadow = el('filter', { id: 'cmSoftShadow', x: '-15%', y: '-15%', width: '130%', height: '130%' });
    softShadow.append(el('feGaussianBlur', { stdDeviation: '6.5' }));
    const tightShadow = el('filter', { id: 'cmTightShadow', x: '-12%', y: '-12%', width: '124%', height: '124%' });
    tightShadow.append(el('feGaussianBlur', { stdDeviation: '2.4' }));
    const lampGlow = el('filter', { id: 'cmLampGlow', x: '-40%', y: '-40%', width: '180%', height: '180%' });
    lampGlow.append(el('feGaussianBlur', { stdDeviation: '2.8', result: 'blur' }));
    const merge = el('feMerge');
    merge.append(el('feMergeNode', { in: 'blur' }), el('feMergeNode', { in: 'SourceGraphic' }));
    lampGlow.append(merge);
    defs.append(softShadow, tightShadow, lampGlow);

    // Studio stage radial backdrop (graphite-navy #0B111B) + fine technical grid ONLY on truck diagram
    const stageBg = el('radialGradient', { id: 'cmStageBg', cx: '50%', cy: '44%', r: '65%' });
    stageBg.append(
      el('stop', { offset: '0%', 'stop-color': '#132033' }),
      el('stop', { offset: '62%', 'stop-color': '#0D1523' }),
      el('stop', { offset: '100%', 'stop-color': '#0B111B' }),
    );
    defs.append(stageBg);

    const fineGrid = el('pattern', { id: 'cmTruckFineGrid', width: 20, height: 20, patternUnits: 'userSpaceOnUse' });
    fineGrid.append(
      el('path', { d: 'M 20 0 L 0 0 0 20', fill: 'none', stroke: 'rgba(148, 184, 224, 0.065)', 'stroke-width': 0.8 }),
    );
    defs.append(fineGrid);

    // Diamond-plate steel flatbed deck pattern
    const diamond = el('pattern', { id: 'cmDiamondPlate', width: 10, height: 10, patternUnits: 'userSpaceOnUse' });
    diamond.append(
      el('rect', { width: 10, height: 10, fill: '#262b32' }),
      el('path', { d: 'M2 5 L4 3 M6 8 L8 6 M2 9 L4 7 M6 3 L8 1', stroke: 'rgba(255,255,255,0.09)', 'stroke-width': 0.9, 'stroke-linecap': 'round' }),
    );
    defs.append(diamond);

    // Pearl-white commercial cab automotive paint (realistic specular ramp)
    const cabRoof = el('linearGradient', { id: 'cabRoof', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
    cabRoof.append(
      el('stop', { offset: '0%', 'stop-color': '#ffffff' }),
      el('stop', { offset: '42%', 'stop-color': '#edf0f4' }),
      el('stop', { offset: '82%', 'stop-color': '#cfd6df' }),
      el('stop', { offset: '100%', 'stop-color': '#b6bfc9' }),
    );
    const cabFront = el('linearGradient', { id: 'cabFront', x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
    cabFront.append(
      el('stop', { offset: '0%', 'stop-color': '#f5f7fa' }),
      el('stop', { offset: '48%', 'stop-color': '#dce1e8' }),
      el('stop', { offset: '86%', 'stop-color': '#b3bcc7' }),
      el('stop', { offset: '100%', 'stop-color': '#8c96a3' }),
    );
    const cabSide = el('linearGradient', { id: 'cabSide', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
    cabSide.append(
      el('stop', { offset: '0%', 'stop-color': '#e2e6ec' }),
      el('stop', { offset: '45%', 'stop-color': '#c7ced8' }),
      el('stop', { offset: '78%', 'stop-color': '#9ea7b4' }),
      el('stop', { offset: '100%', 'stop-color': '#7e8896' }),
    );
    defs.append(cabRoof, cabFront, cabSide);

    // Taiwanese commercial steel-blue drop-side flatbed panels
    const railSide = el('linearGradient', { id: 'railSide', x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
    railSide.append(
      el('stop', { offset: '0%', 'stop-color': '#35668c' }),
      el('stop', { offset: '48%', 'stop-color': '#234c6b' }),
      el('stop', { offset: '100%', 'stop-color': '#16334a' }),
    );
    const railFar = el('linearGradient', { id: 'railFar', x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
    railFar.append(
      el('stop', { offset: '0%', 'stop-color': '#1d3f59' }),
      el('stop', { offset: '100%', 'stop-color': '#112738' }),
    );
    defs.append(railSide, railFar);

    // Tinted laminated windshield with crisp sky reflection band
    const glassGrad = el('linearGradient', { id: 'glassGrad', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
    glassGrad.append(
      el('stop', { offset: '0%', 'stop-color': '#0c1218' }),
      el('stop', { offset: '30%', 'stop-color': '#1b2836' }),
      el('stop', { offset: '44%', 'stop-color': '#496780' }),
      el('stop', { offset: '50%', 'stop-color': '#7a9bb5' }),
      el('stop', { offset: '58%', 'stop-color': '#182430' }),
      el('stop', { offset: '100%', 'stop-color': '#080d12' }),
    );
    defs.append(glassGrad);

    // Headlight beam cone (top-down)
    const beamGrad = el('linearGradient', { id: 'beamGrad', x1: '0%', y1: '100%', x2: '0%', y2: '0%' });
    beamGrad.append(
      el('stop', { offset: '0%', 'stop-color': '#fff6d6', 'stop-opacity': '0.32' }),
      el('stop', { offset: '100%', 'stop-color': '#fff6d6', 'stop-opacity': '0' }),
    );
    defs.append(beamGrad);

    // Steel bed deck gradient
    const bedDeck = el('linearGradient', { id: 'bedDeck', x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
    bedDeck.append(
      el('stop', { offset: '0%', 'stop-color': '#1e2228' }),
      el('stop', { offset: '50%', 'stop-color': '#2b3038' }),
      el('stop', { offset: '100%', 'stop-color': '#1a1d22' }),
    );
    defs.append(bedDeck);

    // Natural corrugated kraft cardboard & timber crate shading
    const crateTop = el('linearGradient', { id: 'crateTop', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
    crateTop.append(
      el('stop', { offset: '0%', 'stop-color': '#e2c290' }),
      el('stop', { offset: '55%', 'stop-color': '#cfa56a' }),
      el('stop', { offset: '100%', 'stop-color': '#b88b4f' }),
    );
    const crateSideL = el('linearGradient', { id: 'crateSideL', x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
    crateSideL.append(
      el('stop', { offset: '0%', 'stop-color': '#a87d47' }),
      el('stop', { offset: '100%', 'stop-color': '#7d592c' }),
    );
    const crateSideR = el('linearGradient', { id: 'crateSideR', x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
    crateSideR.append(
      el('stop', { offset: '0%', 'stop-color': '#8f6736' }),
      el('stop', { offset: '100%', 'stop-color': '#63431e' }),
    );
    const woodCrateTop = el('linearGradient', { id: 'woodCrateTop', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
    woodCrateTop.append(
      el('stop', { offset: '0%', 'stop-color': '#d9bc8c' }),
      el('stop', { offset: '100%', 'stop-color': '#b4925e' }),
    );
    defs.append(crateTop, crateSideL, crateSideR, woodCrateTop);

    // Brushed aluminum fuel tank, steel rim & rubber tire gradients
    const metalCyl = el('linearGradient', { id: 'metalCyl', x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
    metalCyl.append(
      el('stop', { offset: '0%', 'stop-color': '#e4e8ee' }),
      el('stop', { offset: '35%', 'stop-color': '#a8b1bc' }),
      el('stop', { offset: '70%', 'stop-color': '#6c7580' }),
      el('stop', { offset: '100%', 'stop-color': '#434a52' }),
    );
    const tireGrad = el('linearGradient', { id: 'tireGrad', x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
    tireGrad.append(
      el('stop', { offset: '0%', 'stop-color': '#0b0c0e' }),
      el('stop', { offset: '50%', 'stop-color': '#272b31' }),
      el('stop', { offset: '100%', 'stop-color': '#0b0c0e' }),
    );
    const rimGrad = el('radialGradient', { id: 'rimGrad', cx: '38%', cy: '32%', r: '68%' });
    rimGrad.append(
      el('stop', { offset: '0%', 'stop-color': '#eef2f6' }),
      el('stop', { offset: '55%', 'stop-color': '#b0b8c2' }),
      el('stop', { offset: '100%', 'stop-color': '#6b737d' }),
    );
    defs.append(metalCyl, tireGrad, rimGrad);

    svg.append(defs);
  }

  function appendHud(svg) {
    const s1St = sensorVisualState(liveSensors[0]);
    const s2St = sensorVisualState(liveSensors[1]);
    const anyAlarm = s1St === 'alarm' || s2St === 'alarm';
    const anyOnline = !liveStale && (liveSensors[0]?.valid || liveSensors[1]?.valid);
    const hudCls = anyAlarm ? 'cm-hud-alarm' : anyOnline ? 'cm-hud-ok' : 'cm-status-hud';
    const hudTxt = anyAlarm ? '鬆脫警報' : anyOnline ? '監測中' : '待命';
    svg.append(el('rect', { x: 14, y: 12, width: 84, height: 24, rx: 12, class: hudCls }));
    svg.append(el('text', { x: 56, y: 28, class: 'cm-hud-txt', 'text-anchor': 'middle' }, hudTxt));
  }

  // ===== VIEW 1: REALISTIC 3.5T COMMERCIAL FLATBED TRUCK (TOP-DOWN) =====
  function buildTruckSvg() {
    const svg = el('svg', {
      viewBox: `0 0 ${VB_W} ${VB_H}`,
      class: 'cargo-model-svg',
      role: 'img',
      'aria-label': '貨車俯視圖感知器配置模型',
    });

    appendDefs(svg);
    svg.append(el('rect', { x: 0, y: 0, width: VB_W, height: VB_H, rx: 12, fill: 'url(#cmStageBg)' }));
    svg.append(el('rect', { x: 0, y: 0, width: VB_W, height: VB_H, rx: 12, fill: 'url(#cmTruckFineGrid)' }));

    // Subtle concrete loading-bay parking markings
    svg.append(el('rect', { x: 150, y: 32, width: 300, height: 364, rx: 8, fill: 'none', stroke: 'rgba(255,255,255,0.06)', 'stroke-width': 1.5, 'stroke-dasharray': '10 8' }));
    appendHud(svg);

    svg.append(el('text', { x: 300, y: 24, class: 'cm-dir-label', 'text-anchor': 'middle' }, '▲ 車頭方向'));
    svg.append(el('text', { x: 300, y: 408, class: 'cm-dir-label', 'text-anchor': 'middle' }, '車尾'));

    const truck = el('g');

    // Soft blurred ground ambient shadow
    truck.append(el('rect', { x: 186, y: 48, width: 232, height: 342, rx: 26, fill: 'rgba(0,0,0,0.62)', filter: 'url(#cmSoftShadow)' }));
    truck.append(el('polygon', { points: '216,44 198,8 250,8 242,44', fill: 'url(#beamGrad)' }));
    truck.append(el('polygon', { points: '358,44 350,8 402,8 384,44', fill: 'url(#beamGrad)' }));

    // Tires (Front single steer + Rear dual drive wheels with realistic tread)
    const drawTire = (x, y, w, h) => {
      truck.append(el('rect', { x, y, width: w, height: h, rx: 4, fill: 'url(#tireGrad)', stroke: '#3a4048', 'stroke-width': 1 }));
      for (let ty = y + 6; ty < y + h - 4; ty += 6) {
        truck.append(el('line', { x1: x + 1.5, y1: ty, x2: x + w - 1.5, y2: ty, stroke: 'rgba(255,255,255,0.12)', 'stroke-width': 1.2 }));
      }
    };
    drawTire(182, 74, 15, 44);
    drawTire(403, 74, 15, 44);
    drawTire(174, 272, 11, 54);
    drawTire(186, 272, 11, 54);
    drawTire(403, 272, 11, 54);
    drawTire(415, 272, 11, 54);

    // Side underrun safety bars & brushed aluminum fuel tank
    truck.append(el('rect', { x: 184, y: 170, width: 6, height: 88, rx: 2, fill: '#6c7580', stroke: '#9aa3ad', 'stroke-width': 0.8 }));
    truck.append(el('rect', { x: 410, y: 170, width: 6, height: 88, rx: 2, fill: '#6c7580', stroke: '#9aa3ad', 'stroke-width': 0.8 }));
    truck.append(el('rect', { x: 404, y: 190, width: 12, height: 42, rx: 3, fill: 'url(#metalCyl)', stroke: '#2c3138', 'stroke-width': 1 }));

    // Dual-arm commercial side mirrors
    truck.append(el('path', { d: 'M198 66 L172 55 L170 63 L182 70', fill: 'none', stroke: '#5a626c', 'stroke-width': 2.4, 'stroke-linecap': 'round' }));
    truck.append(el('rect', { x: 162, y: 49, width: 11, height: 22, rx: 3, fill: '#191c21', stroke: '#8c95a0', 'stroke-width': 1.1 }));
    truck.append(el('path', { d: 'M402 66 L428 55 L430 63 L418 70', fill: 'none', stroke: '#5a626c', 'stroke-width': 2.4, 'stroke-linecap': 'round' }));
    truck.append(el('rect', { x: 427, y: 49, width: 11, height: 22, rx: 3, fill: '#191c21', stroke: '#8c95a0', 'stroke-width': 1.1 }));

    // Front Bumper + Matte Grille + LED Headlamps
    truck.append(el('path', { d: 'M208 42 Q300 33 392 42 L398 54 Q300 47 202 54 Z', fill: '#1b1e24', stroke: '#5a626c', 'stroke-width': 1.2 }));
    truck.append(el('rect', { x: 256, y: 40, width: 88, height: 7, rx: 3, fill: '#0f1114', stroke: '#3c424a', 'stroke-width': 1 }));
    truck.append(el('line', { x1: 264, y1: 43.5, x2: 336, y2: 43.5, stroke: '#aeb6c0', 'stroke-width': 1.1 }));
    truck.append(el('rect', { x: 214, y: 42, width: 28, height: 8, rx: 3, fill: '#fff8d6', stroke: '#d6b45a', 'stroke-width': 0.9, filter: 'url(#cmLampGlow)' }));
    truck.append(el('rect', { x: 204, y: 45, width: 9, height: 6, rx: 2, fill: '#e88b25' }));
    truck.append(el('rect', { x: 358, y: 42, width: 28, height: 8, rx: 3, fill: '#fff8d6', stroke: '#d6b45a', 'stroke-width': 0.9, filter: 'url(#cmLampGlow)' }));
    truck.append(el('rect', { x: 387, y: 45, width: 9, height: 6, rx: 2, fill: '#e88b25' }));

    // Sculpted Pearl-White Commercial Cab Body
    truck.append(el('path', {
      d: 'M202 56 Q204 45 224 44 L376 44 Q396 45 398 56 L402 124 Q402 132 392 132 L208 132 Q198 132 198 124 Z',
      fill: 'url(#cabRoof)', stroke: '#7a838e', 'stroke-width': 1.5,
    }));
    // Roof rib stampings & wind deflector crease
    truck.append(el('rect', { x: 222, y: 80, width: 156, height: 42, rx: 10, fill: 'rgba(255,255,255,0.42)', stroke: '#aeb6c2', 'stroke-width': 1 }));
    for (const rx of [252, 276, 300, 324, 348]) {
      truck.append(el('line', { x1: rx, y1: 86, x2: rx, y2: 116, stroke: 'rgba(100,110,124,0.22)', 'stroke-width': 2, 'stroke-linecap': 'round' }));
    }

    // Panoramic Windshield + Interior Silhouette + Wipers
    truck.append(el('path', { d: 'M216 58 Q300 48 384 58 L376 82 Q300 75 224 82 Z', fill: 'url(#glassGrad)', stroke: '#101318', 'stroke-width': 2 }));
    truck.append(el('path', { d: 'M232 61 Q264 57 288 60 L278 74 Q256 72 228 74 Z', fill: 'rgba(255,255,255,0.14)' }));
    truck.append(el('line', { x1: 244, y1: 60, x2: 280, y2: 65, stroke: '#0c0e12', 'stroke-width': 2, 'stroke-linecap': 'round' }));
    truck.append(el('line', { x1: 312, y1: 60, x2: 348, y2: 65, stroke: '#0c0e12', 'stroke-width': 2, 'stroke-linecap': 'round' }));
    truck.append(el('path', { d: 'M203 78 L213 84 L213 114 L203 118 Z', fill: '#1a2029', opacity: 0.78 }));
    truck.append(el('path', { d: 'M397 78 L387 84 L387 114 L397 118 Z', fill: '#1a2029', opacity: 0.78 }));
    truck.append(el('rect', { x: 246, y: 127, width: 108, height: 4, rx: 2, fill: '#22262e' }));

    // Steel Headboard Rack (龍門架)
    truck.append(el('rect', { x: 188, y: 136, width: 224, height: 9, rx: 2.5, fill: '#2c323b', stroke: '#8b94a0', 'stroke-width': 1.3 }));
    for (const bx of [214, 256, 300, 344, 386]) {
      truck.append(el('rect', { x: bx - 3, y: 135, width: 6, height: 11, rx: 1, fill: '#adb5bf' }));
    }

    // Diamond-Plate Flatbed Deck & Steel-Blue Side Rails with Hinge Latches
    truck.append(el('rect', { x: 188, y: 145, width: 224, height: 224, rx: 6, fill: 'url(#cmDiamondPlate)', stroke: '#6c7a88', 'stroke-width': 2 }));
    truck.append(el('rect', { x: 188, y: 145, width: 10, height: 224, rx: 2, fill: '#244d6e', stroke: '#6f97b5', 'stroke-width': 1.1 }));
    truck.append(el('rect', { x: 402, y: 145, width: 10, height: 224, rx: 2, fill: '#244d6e', stroke: '#6f97b5', 'stroke-width': 1.1 }));
    for (let px = 212; px <= 388; px += 16) {
      truck.append(el('line', { x1: px, y1: 149, x2: px, y2: 365, stroke: 'rgba(255,255,255,0.06)', 'stroke-width': 1 }));
    }

    // Cargo Crates on Wooden Pallets (with wood slats, corner guards, packing tape & manifest label)
    const drawCrate = (x, y, w, h, label) => {
      // Pallet shadow + slats
      truck.append(el('rect', { x: x - 4, y: y - 2, width: w + 10, height: h + 8, rx: 3, fill: 'rgba(0,0,0,0.42)', filter: 'url(#cmTightShadow)' }));
      truck.append(el('rect', { x: x - 5, y: y - 4, width: w + 10, height: h + 8, rx: 3, fill: '#573d24', stroke: '#7c5b3b', 'stroke-width': 1 }));
      for (let sy = y; sy < y + h; sy += 14) {
        truck.append(el('line', { x1: x - 5, y1: sy, x2: x + w + 5, y2: sy, stroke: 'rgba(30,18,8,0.45)', 'stroke-width': 1 }));
      }
      // Corrugated box body
      truck.append(el('rect', { x, y, width: w, height: h, rx: 4, fill: 'url(#crateTop)', stroke: '#e8cfa6', 'stroke-width': 1.2 }));
      // Packing tape strip & seam
      truck.append(el('rect', { x, y: y + h / 2 - 5, width: w, height: 10, fill: 'rgba(255,244,218,0.34)' }));
      truck.append(el('line', { x1: x, y1: y + h / 2, x2: x + w, y2: y + h / 2, stroke: 'rgba(84,56,26,0.42)', 'stroke-width': 1 }));
      // Corner protectors
      for (const [cx, cy] of [[x, y], [x + w - 9, y], [x, y + h - 9], [x + w - 9, y + h - 9]]) {
        truck.append(el('rect', { x: cx, y: cy, width: 9, height: 9, rx: 1.5, fill: '#2a2e35', opacity: 0.72 }));
      }
      // Shipping manifest label with barcode lines
      truck.append(el('rect', { x: x + 14, y: y + 10, width: 34, height: 16, rx: 1.5, fill: 'rgba(250,250,248,0.88)' }));
      truck.append(el('line', { x1: x + 18, y1: y + 14, x2: x + 44, y2: y + 14, stroke: '#2b3138', 'stroke-width': 1.5 }));
      truck.append(el('line', { x1: x + 18, y1: y + 18, x2: x + 36, y2: y + 18, stroke: '#626b75', 'stroke-width': 1.1 }));
      truck.append(el('line', { x1: x + 18, y1: y + 22, x2: x + 42, y2: y + 22, stroke: '#2b3138', 'stroke-width': 2, 'stroke-dasharray': '2 1.5' }));
      truck.append(el('text', { x: x + w / 2, y: y + h / 2 + 4, class: 'cm-crate-lbl', 'text-anchor': 'middle' }, label));
    };
    drawCrate(218, 170, 164, 72, '前段貨物');
    drawCrate(218, 256, 164, 76, '後段貨物');

    // Industrial Ratchet Straps + Steel Ratchet Tensioners
    const straps = [
      { key: 'h-front', x1: 190, y1: 178, x2: 410, y2: 178, rx: 292, ry: 173 },
      { key: 'h-mid',   x1: 190, y1: 248, x2: 410, y2: 248, rx: 292, ry: 243 },
      { key: 'h-rear',  x1: 190, y1: 318, x2: 410, y2: 318, rx: 292, ry: 313 },
      { key: 'v-front', x1: 300, y1: 152, x2: 300, y2: 248, rx: 296, ry: 196 },
      { key: 'v-rear',  x1: 300, y1: 248, x2: 300, y2: 348, rx: 296, ry: 294 },
    ];
    for (const st of straps) {
      const stState = strapStateFor(st.key);
      if (stState === 'idle' && (st.key === 'v-front' || st.key === 'v-rear')) continue;
      truck.append(el('line', { x1: st.x1, y1: st.y1, x2: st.x2, y2: st.y2, class: `cm-strap cm-strap-${stState}` }));
      if (stState !== 'idle') {
        truck.append(el('rect', { x: st.rx, y: st.ry, width: 16, height: 10, rx: 2, class: 'cm-ratchet' }));
        truck.append(el('line', { x1: st.rx + 4, y1: st.ry + 5, x2: st.rx + 12, y2: st.ry + 5, stroke: '#15181e', 'stroke-width': 1.6 }));
      }
    }

    // Rear Bumper + Multi-Chamber Tail Light Clusters + Plate
    truck.append(el('rect', { x: 188, y: 366, width: 224, height: 15, rx: 3, fill: '#1c2026', stroke: '#6c7580', 'stroke-width': 1.2 }));
    truck.append(el('rect', { x: 194, y: 369, width: 22, height: 7, rx: 1.5, class: 'cm-taillight' }));
    truck.append(el('rect', { x: 218, y: 369, width: 10, height: 7, rx: 1.5, fill: '#e89b2d' }));
    truck.append(el('rect', { x: 230, y: 369, width: 8, height: 7, rx: 1.5, fill: '#edf1f5' }));
    truck.append(el('rect', { x: 384, y: 369, width: 22, height: 7, rx: 1.5, class: 'cm-taillight' }));
    truck.append(el('rect', { x: 372, y: 369, width: 10, height: 7, rx: 1.5, fill: '#e89b2d' }));
    truck.append(el('rect', { x: 362, y: 369, width: 8, height: 7, rx: 1.5, fill: '#edf1f5' }));
    truck.append(el('rect', { x: 280, y: 370, width: 40, height: 6, rx: 1, fill: '#f1f3f6' }));

    svg.append(truck);
    appendSlotMarkers(svg, 'truck');
    attachDragHandlers(svg, 'truck');
    return svg;
  }

  // ===== VIEW 2: STUDIO-GRADE 3/4 COMMERCIAL FLATBED TRUCK (FUSO CANTER / HINO 300) =====
  function buildCargoSvg() {
    const svg = el('svg', {
      viewBox: `0 0 ${VB_W} ${VB_H}`,
      class: 'cargo-model-svg',
      role: 'img',
      'aria-label': '3D 立體貨車感知器配置模型',
    });

    appendDefs(svg);
    svg.append(el('rect', { x: 0, y: 0, width: VB_W, height: VB_H, rx: 12, fill: 'url(#cmStageBg)' }));
    svg.append(el('rect', { x: 0, y: 0, width: VB_W, height: VB_H, rx: 12, fill: 'url(#cmTruckFineGrid)' }));
    appendHud(svg);
    svg.append(el('text', { x: 300, y: 24, class: 'cm-dir-label', 'text-anchor': 'middle' }, '3.5T 貨車 3D 實景模型'));

    const g = el('g');

    // Subtle asphalt road surface & parking-bay line beneath truck
    g.append(el('polygon', {
      points: isoPts([[-48, -22, -1], [420, -22, -1], [420, 152, -1], [-48, 152, -1]]),
      fill: 'rgba(18, 21, 26, 0.72)',
      stroke: 'rgba(255, 255, 255, 0.06)',
      'stroke-width': 1,
    }));
    // Faint white road lane guide line
    g.append(el('line', {
      x1: iso(-36, 142, -0.8)[0], y1: iso(-36, 142, -0.8)[1],
      x2: iso(398, 142, -0.8)[0], y2: iso(398, 142, -0.8)[1],
      stroke: 'rgba(255,255,255,0.1)', 'stroke-width': 2, 'stroke-dasharray': '14 10',
    }));

    const drawBox = (u0, u1, v0, v1, z0, z1, fills, stroke = '#4a525c', sw = 1.1) => {
      g.append(el('polygon', { points: isoPts([[u0, v0, z0], [u0, v1, z0], [u0, v1, z1], [u0, v0, z1]]), fill: fills.front, stroke, 'stroke-width': sw, 'stroke-linejoin': 'round' }));
      g.append(el('polygon', { points: isoPts([[u0, v1, z0], [u1, v1, z0], [u1, v1, z1], [u0, v1, z1]]), fill: fills.side, stroke, 'stroke-width': sw, 'stroke-linejoin': 'round' }));
      g.append(el('polygon', { points: isoPts([[u0, v0, z1], [u1, v0, z1], [u1, v1, z1], [u0, v1, z1]]), fill: fills.top, stroke, 'stroke-width': sw, 'stroke-linejoin': 'round' }));
    };

    const drawWheel3D = (u0, vOuter, width, z0, R, isDual = false) => {
      const tirePoly = (pts) => pts.map(p => p.join(',')).join(' ');
      const vInner = vOuter - width;

      // Grounded tire contact shadow
      g.append(el('polygon', {
        points: isoPts([[u0 - R * 0.95, vInner - 5, 0], [u0 + R * 1.0, vInner - 5, 0], [u0 + R * 1.0, vOuter + 4, 0], [u0 - R * 0.95, vOuter + 4, 0]]),
        fill: 'rgba(0,0,0,0.68)', filter: 'url(#cmTightShadow)',
      }));

      // Tire tread barrel with alternating rubber segments
      const backPts = isoCircleUZ(u0, vInner, z0, R, 32);
      const frontPts = isoCircleUZ(u0, vOuter, z0, R, 32);
      for (let i = 0; i < backPts.length - 1; i++) {
        g.append(el('polygon', {
          points: tirePoly([backPts[i], backPts[i + 1], frontPts[i + 1], frontPts[i]]),
          fill: i % 2 === 0 ? '#111418' : '#181c22', stroke: '#0c0e11', 'stroke-width': 0.4,
        }));
      }

      // Rubber sidewall + shoulder bevel + metallic steel wheel rim
      g.append(el('polygon', { points: tirePoly(frontPts), fill: '#1a1e24', stroke: '#3a4049', 'stroke-width': 1.2 }));
      g.append(el('polygon', { points: tirePoly(isoCircleUZ(u0, vOuter + 0.2, z0, R * 0.80, 28)), fill: '#22272f', stroke: '#323842', 'stroke-width': 0.9 }));
      g.append(el('polygon', { points: tirePoly(isoCircleUZ(u0, vOuter + 0.4, z0, R * 0.58, 24)), fill: 'url(#rimGrad)', stroke: '#4c535e', 'stroke-width': 1.2 }));
      if (isDual) {
        // Deep-dish dual rear truck wheel cavity
        g.append(el('polygon', { points: tirePoly(isoCircleUZ(u0, vOuter - 2.6, z0, R * 0.40, 20)), fill: '#4e5661', stroke: '#262b32', 'stroke-width': 1.1 }));
      } else {
        g.append(el('polygon', { points: tirePoly(isoCircleUZ(u0, vOuter + 0.6, z0, R * 0.36, 20)), fill: '#9aa3ae', stroke: '#474f59', 'stroke-width': 1 }));
      }
      // Ventilated rim cooling holes + axle hub cap + 6 lug nuts
      for (let k = 0; k < 6; k++) {
        const ang = ((k * 60 + 30) * Math.PI) / 180;
        const [vx, vy] = iso(u0 + R * 0.44 * Math.cos(ang), vOuter + 0.6, z0 + R * 0.44 * Math.sin(ang));
        g.append(el('circle', { cx: vx, cy: vy, r: 1.7, fill: '#1e2228' }));
      }
      g.append(el('polygon', { points: tirePoly(isoCircleUZ(u0, vOuter + 1.2, z0, R * 0.19, 16)), fill: '#2c323b', stroke: '#dce2ea', 'stroke-width': 0.9 }));
      for (let k = 0; k < 6; k++) {
        const ang = (k * 60 * Math.PI) / 180;
        const [lx, ly] = iso(u0 + R * 0.27 * Math.cos(ang), vOuter + 1.0, z0 + R * 0.27 * Math.sin(ang));
        g.append(el('circle', { cx: lx, cy: ly, r: 1.1, fill: '#111418' }));
      }
    };

    // 1. Soft Blurred Ambient Ground Shadow beneath whole vehicle
    g.append(el('polygon', {
      points: isoPts([[-8, -8, 0], [348, -8, 0], [348, 138, 0], [-8, 138, 0]]),
      fill: 'rgba(0,0,0,0.68)', filter: 'url(#cmSoftShadow)',
    }));

    // 2. Far-Side Wheels (peeking naturally beneath axles)
    drawWheel3D(52, 22, 16, 21, 21, false);
    drawWheel3D(258, 24, 18, 23, 23, true);

    // 3. Far-Side Twin-Arm Mirror
    g.append(el('polyline', { points: isoPts([[18, 4, 80], [18, -11, 80], [20, -11, 102], [20, 6, 102]]), fill: 'none', stroke: '#5a626c', 'stroke-width': 2.1, 'stroke-linejoin': 'round' }));
    g.append(el('polygon', { points: isoPts([[16, -13, 83], [22, -13, 83], [22, -13, 101], [16, -13, 101]]), fill: '#1b1e24', stroke: '#8c95a0', 'stroke-width': 1.1 }));

    // 4. Longitudinal Steel Chassis Frame Rail + Leaf Spring + Exhaust Pipe + Spare Tire Hint
    drawBox(88, 336, 16, 108, 22, 42, { front: '#12151a', side: '#1b1f26', top: '#242932' }, '#383f49', 1);
    g.append(el('polyline', { points: isoPts([[210, 102, 20], [285, 114, 18], [295, 122, 16]]), fill: 'none', stroke: '#7a828c', 'stroke-width': 3.4, 'stroke-linecap': 'round' }));

    // 5. Rear Drop-Side Flatbed Deck (Diamond-Plate Steel Texture)
    drawBox(108, 338, 0, 124, 42, 48, { front: '#1c2026', side: '#232830', top: 'url(#cmDiamondPlate)' }, '#555e6a', 1.2);
    for (let pv = 16; pv < 118; pv += 18) {
      const p1 = iso(112, pv, 48.2), p2 = iso(334, pv, 48.2);
      g.append(el('line', { x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], stroke: 'rgba(255,255,255,0.08)', 'stroke-width': 1 }));
    }

    // Far-Side Steel-Blue Drop Wall & Rear Tailgate with Corner Posts
    drawBox(108, 338, 0, 4, 48, 64, { front: '#16354d', side: 'url(#railFar)', top: '#437499' }, '#6c95b3', 1.1);
    drawBox(334, 338, 0, 124, 48, 64, { front: '#1b415e', side: '#245275', top: '#437499' }, '#6c95b3', 1.1);

    // 6. Industrial Timber Pallets & Multi-Crate Strapped Freight
    const drawCargoPallet = (u0, u1, labelU, label, hasTopSubBox = false) => {
      // Wooden pallet base with forklift openings
      drawBox(u0 - 3, u1 + 3, 18, 106, 48, 54, { front: '#52391f', side: '#664829', top: '#7a5936' }, '#8f6c47', 1);
      g.append(el('polygon', { points: isoPts([[u0 + 10, 106.2, 49], [u0 + 28, 106.2, 49], [u0 + 28, 106.2, 52.2], [u0 + 10, 106.2, 52.2]]), fill: '#1a120a' }));
      g.append(el('polygon', { points: isoPts([[u1 - 28, 106.2, 49], [u1 - 10, 106.2, 49], [u1 - 10, 106.2, 52.2], [u1 - 28, 106.2, 52.2]]), fill: '#1a120a' }));
      // Main heavy corrugated cargo crate
      drawBox(u0, u1, 20, 104, 54, 88, { front: 'url(#crateSideL)', side: 'url(#crateSideR)', top: 'url(#crateTop)' }, '#e5ca9e', 1.1);
      // Horizontal crate reinforcement rib & packing tape
      g.append(el('polygon', { points: isoPts([[u0, 56, 88.2], [u1, 56, 88.2], [u1, 68, 88.2], [u0, 68, 88.2]]), fill: 'rgba(255,244,218,0.34)' }));
      g.append(el('line', {
        x1: iso(u0, 62, 88.3)[0], y1: iso(u0, 62, 88.3)[1],
        x2: iso(u1, 62, 88.3)[0], y2: iso(u1, 62, 88.3)[1],
        stroke: 'rgba(84,56,26,0.42)', 'stroke-width': 1,
      }));
      // Side white shipping manifest label + barcode lines
      g.append(el('polygon', { points: isoPts([[u0 + 8, 104.2, 67], [u0 + 30, 104.2, 67], [u0 + 30, 104.2, 80], [u0 + 8, 104.2, 80]]), fill: 'rgba(250,250,248,0.88)' }));
      g.append(el('line', {
        x1: iso(u0 + 11, 104.4, 76)[0], y1: iso(u0 + 11, 104.4, 76)[1],
        x2: iso(u0 + 27, 104.4, 76)[0], y2: iso(u0 + 27, 104.4, 76)[1],
        stroke: '#262b32', 'stroke-width': 1.4,
      }));
      g.append(el('line', {
        x1: iso(u0 + 11, 104.4, 72)[0], y1: iso(u0 + 11, 104.4, 72)[1],
        x2: iso(u0 + 24, 104.4, 72)[0], y2: iso(u0 + 24, 104.4, 72)[1],
        stroke: '#6c7580', 'stroke-width': 1.1,
      }));
      // Optional realistic side wooden slat / corner guard
      if (hasTopSubBox) {
        g.append(el('polyline', { points: isoPts([[u0 + 2, 104.2, 54], [u0 + 2, 104.2, 88], [u1 - 2, 104.2, 88], [u1 - 2, 104.2, 54]]), fill: 'none', stroke: 'rgba(72,46,20,0.42)', 'stroke-width': 1.8 }));
      }
      const [lx, ly] = iso(labelU, 66, 88.5);
      g.append(el('text', { x: lx, y: ly + 4, class: 'cm-crate-lbl', 'text-anchor': 'middle' }, label));
    };
    drawCargoPallet(232, 316, 260, '後段貨物', true);
    drawCargoPallet(124, 208, 178, '前段貨物', false);

    // 7. Near-Side Drop-Side Steel Wall + Stamped Vertical Ribs + Hinge Latches + DOT Stripes
    drawBox(108, 338, 120, 124, 48, 64, { front: '#18374f', side: 'url(#railSide)', top: '#578cb3' }, '#7aa6c4', 1.2);
    for (let ru = 136; ru <= 316; ru += 30) {
      const p1 = iso(ru, 124.2, 49.5), p2 = iso(ru, 124.2, 63);
      g.append(el('line', { x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], stroke: 'rgba(170,210,238,0.28)', 'stroke-width': 1.8 }));
      // Steel drop-side hinge clasp along bottom rail
      g.append(el('polygon', {
        points: isoPts([[ru - 2, 124.4, 46.5], [ru + 2, 124.4, 46.5], [ru + 2, 124.4, 50], [ru - 2, 124.4, 50]]),
        fill: '#9aa4b0', stroke: '#232830', 'stroke-width': 0.6,
      }));
    }
    // Red/white reflective DOT safety chevron strip along lower bed sill
    for (let su = 116; su < 332; su += 24) {
      g.append(el('polygon', {
        points: isoPts([[su, 124.3, 43], [su + 11, 124.3, 43], [su + 11, 124.3, 46.8], [su, 124.3, 46.8]]),
        fill: ((su / 24) | 0) % 2 === 0 ? '#d93d44' : '#eef1f5',
      }));
    }
    // Side amber marker light & rear LED brake/tail lamp
    g.append(el('polygon', { points: isoPts([[180, 124.4, 43.5], [190, 124.4, 43.5], [190, 124.4, 46.5], [180, 124.4, 46.5]]), fill: '#f29f24' }));
    g.append(el('polygon', { points: isoPts([[320, 124.4, 43], [336, 124.4, 43], [336, 124.4, 47.5], [320, 124.4, 47.5]]), class: 'cm-taillight' }));

    // 8. Under-Bed Rear Wheel Arch, Rubber Mudflap, Dual Tire, Brushed Aluminum Fuel Tank & Underrun Guard
    g.append(el('polyline', { points: isoPts([[226, 123, 28], [236, 123, 42], [280, 123, 42], [292, 123, 26]]), fill: 'none', stroke: '#12151a', 'stroke-width': 5, 'stroke-linecap': 'round' }));
    g.append(el('polygon', { points: isoPts([[286, 108, 12], [288, 123, 12], [288, 123, 30], [286, 108, 30]]), fill: '#15181e', stroke: '#3a4048', 'stroke-width': 0.9 }));
    drawWheel3D(258, 121, 20, 23, 23, true);
    // Brushed aluminum fuel tank with retaining straps
    drawBox(152, 206, 108, 122, 18, 36, { front: '#7e8792', side: 'url(#metalCyl)', top: '#c4ccd6' }, '#3d444d', 1.1);
    for (const fu of [166, 192]) {
      g.append(el('polyline', { points: isoPts([[fu, 108, 36.2], [fu, 122.2, 36.2], [fu, 122.2, 18]]), fill: 'none', stroke: '#232830', 'stroke-width': 1.8 }));
    }
    // Dual tubular side underrun guard rails
    for (const gz of [20, 29]) {
      const p1 = iso(104, 122.5, gz), p2 = iso(220, 122.5, gz);
      g.append(el('line', { x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], stroke: '#aeb6c0', 'stroke-width': 3.2, 'stroke-linecap': 'round' }));
    }

    // 9. Tubular Steel Headboard Rack (龍門架 behind Cab)
    g.append(el('polyline', { points: isoPts([[104, 2, 48], [104, 2, 122], [104, 122, 122], [104, 122, 48]]), fill: 'none', stroke: '#aeb7c2', 'stroke-width': 4, 'stroke-linejoin': 'round' }));
    g.append(el('polyline', { points: isoPts([[104, 2, 92], [104, 122, 92]]), fill: 'none', stroke: '#7d8792', 'stroke-width': 2.1 }));
    g.append(el('polyline', { points: isoPts([[104, 38, 48], [104, 38, 122]]), fill: 'none', stroke: '#7d8792', 'stroke-width': 1.9 }));
    g.append(el('polyline', { points: isoPts([[104, 86, 48], [104, 86, 122]]), fill: 'none', stroke: '#7d8792', 'stroke-width': 1.9 }));

    // 10. SCULPTED PEARL-WHITE COMMERCIAL CAB-OVER BODY (Fuso Canter / Hino 300 Profile)
    g.append(el('polygon', { points: isoPts([[94, 6, 24], [94, 118, 24], [94, 118, 114], [94, 6, 114]]), fill: '#8b94a0', stroke: '#555e69', 'stroke-width': 1.1 }));

    const cabSpine = [
      [10, 26], [6, 36], [5, 58], [9, 68],
      [27, 112], [32, 118], [40, 120],
      [88, 120], [94, 115],
    ];
    for (let i = 0; i < cabSpine.length - 1; i++) {
      const [uA, zA] = cabSpine[i];
      const [uB, zB] = cabSpine[i + 1];
      const fill = zA >= 115 ? 'url(#cabRoof)' : i < 3 ? 'url(#cabFront)' : '#dce1e8';
      g.append(el('polygon', {
        points: isoPts([[uA, 6, zA], [uA, 118, zA], [uB, 118, zB], [uB, 6, zB]]),
        fill, stroke: fill, 'stroke-width': 0.8, 'stroke-linejoin': 'round',
      }));
    }
    g.append(el('polyline', { points: isoPts(cabSpine.map(([u, z]) => [u, 6, z])), fill: 'none', stroke: '#7a838e', 'stroke-width': 1.4, 'stroke-linejoin': 'round' }));
    g.append(el('polyline', { points: isoPts([[94, 6, 115], [94, 118, 115]]), fill: 'none', stroke: '#8c95a0', 'stroke-width': 1.3 }));

    // Roof Air Fairing & Amber Cab Clearance Marker Lights
    g.append(el('polygon', { points: isoPts([[44, 16, 120.5], [84, 16, 120.5], [84, 108, 120.5], [44, 108, 120.5]]), fill: 'rgba(255,255,255,0.38)', stroke: '#b0b8c4', 'stroke-width': 1 }));
    for (const rv of [22, 62, 102]) {
      const [lx, ly] = iso(31, rv, 118.2);
      g.append(el('circle', { cx: lx, cy: ly, r: 1.8, fill: '#f5a623' }));
    }

    // Deep Recessed Front Wheel Well Cavity
    const wellPts = isoCircleUZ(52, 118, 21, 24, 18, 0, 180);
    g.append(el('polygon', { points: wellPts.map(p => p.join(',')).join(' '), fill: '#090b0e', stroke: '#2c323b', 'stroke-width': 1.4 }));

    // Sculpted Near-Side Cab Skin + Wheel Arch Cutout
    const cabRightSide = [
      ...cabSpine,
      [94, 24],
      [76, 24],
      ...Array.from({ length: 13 }, (_, k) => {
        const ang = (k / 12) * Math.PI;
        return [+(52 + 24 * Math.cos(ang)).toFixed(1), +(21 + 24 * Math.sin(ang)).toFixed(1)];
      }),
      [28, 24],
      [10, 26],
    ];
    g.append(el('polygon', { points: isoPts(cabRightSide.map(([u, z]) => [u, 118, z])), fill: 'url(#cabSide)', stroke: '#6d7682', 'stroke-width': 1.4, 'stroke-linejoin': 'round' }));
    // Black rubber fender arch lip
    g.append(el('polyline', {
      points: isoPts(Array.from({ length: 13 }, (_, k) => {
        const ang = (k / 12) * Math.PI;
        return [+(52 + 24.8 * Math.cos(ang)).toFixed(1), 118.4, +(21 + 24.8 * Math.sin(ang)).toFixed(1)];
      })),
      fill: 'none', stroke: '#1b1e24', 'stroke-width': 3.4, 'stroke-linecap': 'round',
    }));

    // Panoramic Windshield + Interior Cabin Depth (Seats & Steering Wheel Hint) + Wipers
    g.append(el('polygon', { points: isoPts([[11, 13, 71], [11, 111, 71], [27, 111, 110], [27, 13, 110]]), fill: '#0d1015', stroke: '#0a0c10', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    g.append(el('polygon', { points: isoPts([[12.5, 16, 73], [12.5, 108, 73], [26, 108, 108], [26, 16, 108]]), fill: 'url(#glassGrad)' }));
    // Subtle cabin seat headrest silhouettes inside windshield
    g.append(el('polygon', { points: isoPts([[19, 26, 78], [19, 44, 78], [22, 44, 94], [22, 26, 94]]), fill: 'rgba(10,13,18,0.45)' }));
    g.append(el('polygon', { points: isoPts([[19, 76, 78], [19, 94, 78], [22, 94, 94], [22, 76, 94]]), fill: 'rgba(10,13,18,0.45)' }));
    // Diagonal sky reflection streak
    g.append(el('polygon', { points: isoPts([[14, 24, 75], [14, 42, 75], [25, 58, 106], [25, 42, 106]]), fill: 'rgba(255,255,255,0.11)' }));
    g.append(el('polyline', { points: isoPts([[12.5, 32, 74], [17, 56, 84]]), fill: 'none', stroke: '#0a0c10', 'stroke-width': 2.1, 'stroke-linecap': 'round' }));
    g.append(el('polyline', { points: isoPts([[12.5, 76, 74], [17, 100, 84]]), fill: 'none', stroke: '#0a0c10', 'stroke-width': 2.1, 'stroke-linecap': 'round' }));

    // Characteristic Stepped Door Window + Door Seam + Footstep + Handle + Fleet Accent Line
    g.append(el('polygon', { points: isoPts([[17, 118.2, 68], [52, 118.2, 68], [56, 118.2, 73], [84, 118.2, 73], [84, 118.2, 109], [31, 118.2, 109]]), fill: '#0e131a', stroke: '#1f252e', 'stroke-width': 1.3, 'stroke-linejoin': 'round' }));
    g.append(el('polygon', { points: isoPts([[19, 118.4, 70], [51, 118.4, 70], [55, 118.4, 75], [81, 118.4, 75], [81, 118.4, 106], [32, 118.4, 106]]), fill: 'url(#glassGrad)' }));
    g.append(el('polyline', { points: isoPts([[29, 118.3, 25], [29, 118.3, 68], [17, 118.3, 68]]), fill: 'none', stroke: '#626b75', 'stroke-width': 1.1 }));
    g.append(el('polyline', { points: isoPts([[86, 118.3, 25], [86, 118.3, 111]]), fill: 'none', stroke: '#626b75', 'stroke-width': 1.1 }));
    g.append(el('polygon', { points: isoPts([[72, 118.5, 58], [82, 118.5, 58], [82, 118.5, 62], [72, 118.5, 62]]), fill: '#1b1f26' }));
    g.append(el('polygon', { points: isoPts([[20, 118.4, 25], [32, 118.4, 25], [32, 118.4, 33], [20, 118.4, 33]]), fill: '#22272f', stroke: '#555e6a', 'stroke-width': 0.9 }));
    g.append(el('polygon', { points: isoPts([[8, 118.4, 48], [86, 118.4, 48], [86, 118.4, 51.5], [8, 118.4, 51.5]]), fill: '#2a5a7f' }));

    // Matte Black Radiator Grille + Chrome Horizontal Bars + Emblem
    g.append(el('polygon', { points: isoPts([[5.5, 32, 42], [5.5, 92, 42], [6.5, 92, 57], [6.5, 32, 57]]), fill: '#12151a', stroke: '#4c545e', 'stroke-width': 1.1 }));
    for (const [gz, gu] of [[46, 5.6], [51, 5.9]]) {
      const p1 = iso(gu, 35, gz), p2 = iso(gu, 89, gz);
      g.append(el('line', { x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], stroke: '#cfd6df', 'stroke-width': 1.4 }));
    }
    const [emX, emY] = iso(6.1, 62, 54);
    g.append(el('circle', { cx: emX, cy: emY, r: 3.1, fill: '#f2f5f8', stroke: '#4c545e', 'stroke-width': 0.8 }));

    // Crystal Multi-Reflector Headlights + Crisp White LED DRL + Amber Corner Turn Lamp
    g.append(el('polygon', { points: isoPts([[5.5, 10, 41], [5.5, 29, 41], [6.5, 29, 55], [6.5, 10, 55]]), fill: '#fff8d4', stroke: '#a68f42', 'stroke-width': 1, filter: 'url(#cmLampGlow)' }));
    g.append(el('polygon', { points: isoPts([[5.5, 95, 41], [5.5, 114, 41], [6.5, 114, 55], [6.5, 95, 55]]), fill: '#fff8d4', stroke: '#a68f42', 'stroke-width': 1, filter: 'url(#cmLampGlow)' }));
    g.append(el('polyline', { points: isoPts([[5.3, 11, 42], [5.3, 28, 42]]), fill: 'none', stroke: '#ffffff', 'stroke-width': 2 }));
    g.append(el('polyline', { points: isoPts([[5.3, 96, 42], [5.3, 113, 42]]), fill: 'none', stroke: '#ffffff', 'stroke-width': 2 }));
    g.append(el('polygon', { points: isoPts([[5.5, 118.3, 41], [14, 118.3, 41], [14, 118.3, 52], [5.5, 118.3, 52]]), fill: '#e88b25', stroke: '#9c5608', 'stroke-width': 0.9 }));

    // Wraparound Charcoal Front Bumper + Lower Air Dam + Fog Lamps + Taiwanese License Plate
    drawBox(1, 12, 4, 120, 15, 29, { front: '#181c22', side: '#22272f', top: '#353c46' }, '#5a636e', 1.2);
    g.append(el('polygon', { points: isoPts([[0.7, 36, 17.5], [0.7, 88, 17.5], [0.7, 88, 22], [0.7, 36, 22]]), fill: '#0b0d10' }));
    g.append(el('polygon', { points: isoPts([[0.7, 13, 18.5], [0.7, 25, 18.5], [0.7, 25, 24], [0.7, 13, 24]]), fill: '#ffe896' }));
    g.append(el('polygon', { points: isoPts([[0.7, 99, 18.5], [0.7, 111, 18.5], [0.7, 111, 24], [0.7, 99, 24]]), fill: '#ffe896' }));
    g.append(el('polygon', { points: isoPts([[0.6, 47, 22.5], [0.6, 77, 22.5], [0.6, 77, 28], [0.6, 47, 28]]), fill: '#f3f5f8', stroke: '#4c545e', 'stroke-width': 0.8 }));

    // Near-Side Mirror
    g.append(el('polyline', { points: isoPts([[20, 118, 76], [19, 132, 76], [21, 132, 102], [22, 118, 102]]), fill: 'none', stroke: '#626b75', 'stroke-width': 2.1, 'stroke-linejoin': 'round' }));
    g.append(el('polygon', { points: isoPts([[16, 130, 80], [24, 130, 80], [24, 130, 100], [16, 130, 100]]), fill: '#181c22', stroke: '#9aa4b0', 'stroke-width': 1.1 }));

    // 11. Front Near-Side Steer Tire (tucked inside cab wheel arch)
    drawWheel3D(52, 116, 16, 21, 21, false);

    // 12. Heavy-Duty Ratchet Straps Over Cargo + Metallic Ratchet Buckles
    const isoStraps = [
      { key: 'c-front', pts: [[144, 0, 58], [144, 16, 88], [144, 20, 88.5], [144, 104, 88.5], [144, 124, 62], [144, 124, 52]], buckle: [144, 124.5, 57] },
      { key: 'c-mid',   pts: [[214, 0, 58], [214, 16, 88], [214, 20, 88.5], [214, 104, 88.5], [208, 124, 62], [208, 124, 52]], buckle: [208, 124.5, 57] },
      { key: 'c-rear',  pts: [[298, 0, 58], [298, 16, 88], [298, 20, 88.5], [298, 104, 88.5], [298, 124, 62], [298, 124, 52]], buckle: [298, 124.5, 57] },
      { key: 'c-top-f', pts: [[104, 18, 122], [124, 58, 89], [208, 58, 89]], buckle: null },
      { key: 'c-top-r', pts: [[232, 62, 89], [316, 62, 89], [336, 62, 65]], buckle: null },
    ];
    for (const st of isoStraps) {
      const stState = strapStateFor(st.key);
      if (stState === 'idle' && (st.key === 'c-top-f' || st.key === 'c-top-r')) continue;
      // If strap is in alarm state, add slight slack drop on the near-side run
      const pts = stState === 'alarm' && st.pts.length === 6
        ? [st.pts[0], st.pts[1], st.pts[2], [st.pts[3][0], st.pts[3][1] + 3, st.pts[3][2] - 2.5], st.pts[4], st.pts[5]]
        : st.pts;
      g.append(el('polyline', {
        points: isoPts(pts),
        fill: 'none',
        'stroke-linejoin': 'round',
        class: `cm-strap cm-strap-${stState}`,
      }));
      if (st.buckle && stState !== 'idle') {
        const [bx, by] = iso(st.buckle[0], st.buckle[1], st.buckle[2]);
        g.append(el('rect', { x: bx - 5, y: by - 4, width: 10, height: 8, rx: 1.5, class: 'cm-ratchet' }));
      }
    }

    svg.append(g);
    appendSlotMarkers(svg, 'cargo');
    attachDragHandlers(svg, 'cargo');
    return svg;
  }

  // ===== SHARED SLOT PINS + NON-CROSSING PERIMETER CALLOUT HUD CARDS =====
  function appendSlotMarkers(svg, viewName) {
    const occupiedCallouts = [];

    for (const slot of MODEL_SLOTS) {
      const pt = viewName === 'truck' ? slot.truck : slot.cargo;
      const occupant = config.s1 === slot.id ? 1 : config.s2 === slot.id ? 2 : 0;
      const sensor = occupant ? liveSensors[occupant - 1] : null;
      const st = occupant ? sensorVisualState(sensor) : 'empty';

      const g = el('g', {
        class: `cm-slot cm-slot-${st}${occupant ? ` cm-sensor-${occupant}` : ''}${occupant === activeSensor ? ' cm-active-editing' : ''}`,
        'data-slot': slot.id,
        tabindex: '0',
        role: 'button',
        'aria-label': occupant ? `${slot.label} #${occupant}` : `${slot.label} 空位`,
      });

      g.addEventListener('pointerdown', evt => {
        if (occupant) {
          draggingSensor = occupant;
          activeSensor = occupant;
          onSelectSensor?.(occupant);
          evt.preventDefault();
        }
      });
      g.addEventListener('click', () => {
        if (!occupant || occupant !== activeSensor) placeSensor(activeSensor, slot.id);
        else onSelectSensor?.(occupant);
      });
      g.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); placeSensor(activeSensor, slot.id); }
      });

      if (occupant) {
        if (st === 'alarm' || st === 'confirming') {
          g.append(el('circle', { cx: pt.x, cy: pt.y, r: 22, class: `cm-pulse cm-pulse-${st}` }));
        }
        g.append(el('circle', { cx: pt.x, cy: pt.y, r: 14.5, class: 'cm-node-bg' }));
        g.append(el('text', { x: pt.x, y: pt.y + 4.5, class: 'cm-node-num', 'text-anchor': 'middle' }, `#${occupant}`));
        occupiedCallouts.push({ occupant, slot, pt, sensor, st });
      } else {
        g.append(el('circle', { cx: pt.x, cy: pt.y, r: 9, class: 'cm-empty-dot' }));
        g.append(el('text', { x: pt.x, y: pt.y + 3.5, class: 'cm-empty-plus', 'text-anchor': 'middle' }, '+'));

        let lx = pt.x, ly = pt.y + 4;
        if (viewName === 'truck') {
          lx = pt.side === 'left' ? pt.x - 21 : pt.side === 'right' ? pt.x + 21 : pt.x + 24;
          ly = pt.y + 4;
        } else {
          if (pt.side === 'top-left') { lx = pt.x - 10; ly = pt.y - 14; }
          else if (pt.side === 'tail') { lx = pt.x + 24; ly = pt.y - 6; }
          else { lx = pt.x + 14; ly = pt.y + 20; }
        }
        g.append(el('text', { x: lx, y: ly, class: 'cm-empty-label', 'text-anchor': 'middle' }, slot.label));
      }

      svg.append(g);
    }

    // Place Callout Cards symmetrically in Open Perimeter Corners so leader lines NEVER cross
    const cardW = 116, cardH = 44;
    const placedBoxes = [];
    const overlaps = (ax, ay) => placedBoxes.some(b =>
      ax < b.x + cardW + 12 && ax + cardW + 12 > b.x &&
      ay < b.y + cardH + 12 && ay + cardH + 12 > b.y,
    );

    if (viewName === 'cargo' && occupiedCallouts.length === 2) {
      const sorted = [...occupiedCallouts].sort((a, b) => a.pt.x - b.pt.x);
      const [leftPin, rightPin] = sorted;
      leftPin._pos = leftPin.pt.side === 'bottom-right' ? [18, 356] : [18, 52];
      rightPin._pos = rightPin.pt.side === 'bottom-right' ? [466, 336] : [466, 46];
    }

    occupiedCallouts.sort((a, b) => a.occupant - b.occupant);

    for (const c of occupiedCallouts) {
      const { occupant, slot, pt, sensor, st } = c;
      let bx, by;

      if (c._pos) {
        [bx, by] = c._pos;
      } else if (viewName === 'truck') {
        if (pt.side === 'left') {
          bx = 34; by = Math.max(46, Math.min(VB_H - cardH - 14, pt.y - cardH / 2));
        } else if (pt.side === 'right') {
          bx = VB_W - cardW - 34; by = Math.max(46, Math.min(VB_H - cardH - 14, pt.y - cardH / 2));
        } else if (pt.side === 'top') {
          bx = VB_W - cardW - 34; by = 52;
        } else {
          bx = VB_W - cardW - 34; by = 344;
        }
        if (overlaps(bx, by)) by = by > 200 ? by - 58 : by + 58;
      } else {
        bx = pt.side === 'bottom-right' ? 466 : pt.x < 300 ? 18 : 466;
        by = pt.side === 'bottom-right' ? 336 : 48;
      }

      bx = Math.max(12, Math.min(VB_W - cardW - 12, bx));
      by = Math.max(38, Math.min(VB_H - cardH - 12, by));
      placedBoxes.push({ x: bx, y: by });

      const anchorX = bx + cardW / 2 < pt.x ? bx + cardW : bx;
      const anchorY = by + cardH / 2;
      svg.append(el('line', {
        x1: anchorX, y1: anchorY,
        x2: pt.x, y2: pt.y,
        class: `cm-leader cm-leader-${st}`,
      }));

      const hasAngle = (!liveStale || sensor?.preserveOnStale) && sensor?.valid && sensor?.calibrated && Number.isFinite(sensor.delta);
      const bigVal = hasAngle ? `${sensor.delta > 0 ? '+' : ''}${sensor.delta.toFixed(1)}°`
                   : st === 'sensor_error' ? '異常'
                   : st === 'uncalibrated' ? '未校正'
                   : '—';
      const sub = (liveStale && sensor?.preserveOnStale && st === 'alarm') ? `${slot.label} · 逾時鬆脫`
                : st === 'alarm' ? `${slot.label} · 鬆脫`
                : st === 'confirming' ? `${slot.label} · 確認`
                : slot.label;

      const cardG = el('g', { class: 'cm-callout-card' });
      cardG.append(el('rect', { x: bx, y: by, width: cardW, height: cardH, rx: 10, class: `cm-callout cm-callout-${st}` }));
      cardG.append(el('text', { x: bx + cardW / 2, y: by + 15, class: 'cm-callout-title', 'text-anchor': 'middle' }, `#${occupant} ${sub}`));
      cardG.append(el('text', { x: bx + cardW / 2, y: by + 35, class: 'cm-callout-big', 'text-anchor': 'middle' }, bigVal));
      svg.append(cardG);
    }
  }

  function render() {
    const root = document.getElementById(containerId);
    if (!root) return;
    const canvas = root.querySelector('#cargoModelCanvas');
    const use3d = config.view === 'cargo' && (!isMobileViewport() || cargo3dRequested);
    if (canvas) canvas.replaceChildren(use3d ? buildCargoSvg() : buildTruckSvg());

    root.querySelector('#pickSensor1')?.setAttribute('aria-pressed', String(activeSensor === 1));
    root.querySelector('#pickSensor2')?.setAttribute('aria-pressed', String(activeSensor === 2));
    root.querySelector('#viewTruck')?.setAttribute('aria-pressed', String(!use3d));
    root.querySelector('#viewCargo')?.setAttribute('aria-pressed', String(use3d));

    const sel1 = root.querySelector('#slotSelect1'), sel2 = root.querySelector('#slotSelect2');
    if (sel1) sel1.value = config.s1;
    if (sel2) sel2.value = config.s2;

    const note1 = root.querySelector('#noteInput1'), note2 = root.querySelector('#noteInput2');
    if (note1 && document.activeElement !== note1) note1.value = config.note1;
    if (note2 && document.activeElement !== note2) note2.value = config.note2;

    const hint = root.querySelector('#modelPlacementHint');
    if (hint) hint.textContent = '拖曳 #1／#2 或點擊「＋」調整位置';
  }

  function bindControls() {
    const root = document.getElementById(containerId);
    if (!root) return;
    const sel1 = root.querySelector('#slotSelect1'), sel2 = root.querySelector('#slotSelect2');
    if (sel1 && !sel1.options.length) {
      for (const s of MODEL_SLOTS) {
        const o1 = document.createElement('option'); o1.value = s.id; o1.textContent = s.label; sel1.append(o1);
        const o2 = document.createElement('option'); o2.value = s.id; o2.textContent = s.label; sel2.append(o2);
      }
    }
    root.querySelector('#pickSensor1')?.addEventListener('click', () => setActiveSensor(1));
    root.querySelector('#pickSensor2')?.addEventListener('click', () => setActiveSensor(2));
    root.querySelector('#viewTruck')?.addEventListener('click', () => setView('truck'));
    root.querySelector('#viewCargo')?.addEventListener('click', () => setView('cargo'));
    sel1?.addEventListener('change', e => placeSensor(1, e.target.value));
    sel2?.addEventListener('change', e => placeSensor(2, e.target.value));
    root.querySelector('#noteInput1')?.addEventListener('input', e => setNote(1, e.target.value));
    root.querySelector('#noteInput2')?.addEventListener('input', e => setNote(2, e.target.value));
    root.querySelectorAll('[data-preset]').forEach(btn => {
      btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
    });
  }

  function updateSensors(sensors, stale) {
    liveSensors = [
      sensors?.[0] || { sensorId: 1, valid: false, calibrated: false, state: 'offline', delta: null, fault: 0 },
      sensors?.[1] || { sensorId: 2, valid: false, calibrated: false, state: 'offline', delta: null, fault: 0 },
    ];
    liveStale = !!stale;
    render();
  }

  bindControls();
  load('default');

  return { load, updateSensors, getPlacementInfo, formatLocation, setActiveSensor, placeSensor, applyPreset };
}
