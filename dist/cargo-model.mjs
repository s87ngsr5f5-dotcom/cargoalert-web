// Overlay coordinates in the 1536 x 1024 transparent perspective artwork.
const cargoPoint=(x,y)=>[60+x*0.3125,55+y*0.3125];
const C_FC=cargoPoint(554,344), C_FL=cargoPoint(695,279), C_FR=cargoPoint(902,545);
const C_ML=cargoPoint(859,198), C_MR=cargoPoint(1060,463);
const C_RL=cargoPoint(1020,125), C_RR=cargoPoint(1230,371), C_RC=cargoPoint(1390,197);

export const MODEL_SLOTS = [
  { id: 'front-left',   label: '前左', truck: { x: 239, y: 194, strap: 'h-front', side: 'left'   }, cargo: { x: C_FL[0], y: C_FL[1], strap: 'c-front', side: 'top-left'     } },
  { id: 'front-center', label: '前中', truck: { x: 300, y: 153, strap: 'v-front', side: 'top'    }, cargo: { x: C_FC[0], y: C_FC[1], strap: 'c-top-f', side: 'top-left'     } },
  { id: 'front-right',  label: '前右', truck: { x: 361, y: 194, strap: 'h-front', side: 'right'  }, cargo: { x: C_FR[0], y: C_FR[1], strap: 'c-front', side: 'bottom-right' } },
  { id: 'mid-left',     label: '中左', truck: { x: 239, y: 261, strap: 'h-mid',   side: 'left'   }, cargo: { x: C_ML[0], y: C_ML[1], strap: 'c-mid',   side: 'top-left'     } },
  { id: 'mid-right',    label: '中右', truck: { x: 361, y: 261, strap: 'h-mid',   side: 'right'  }, cargo: { x: C_MR[0], y: C_MR[1], strap: 'c-mid',   side: 'bottom-right' } },
  { id: 'rear-left',    label: '後左', truck: { x: 239, y: 330, strap: 'h-rear',  side: 'left'   }, cargo: { x: C_RL[0], y: C_RL[1], strap: 'c-rear',  side: 'top-left'     } },
  { id: 'rear-center',  label: '後尾', truck: { x: 300, y: 373, strap: 'v-rear',  side: 'bottom' }, cargo: { x: C_RC[0], y: C_RC[1], strap: 'c-top-r', side: 'tail'         } },
  { id: 'rear-right',   label: '後右', truck: { x: 361, y: 330, strap: 'h-rear',  side: 'right'  }, cargo: { x: C_RR[0], y: C_RR[1], strap: 'c-rear',  side: 'bottom-right' } },
];

export const PRESETS = {
  diagonal: { name: '對角固定', s1: 'front-left',   s2: 'rear-right'  },
  front:    { name: '前側雙綁', s1: 'front-left',   s2: 'front-right' },
  left:     { name: '左側雙綁', s1: 'front-left',   s2: 'rear-left'   },
  center:   { name: '前後軸向', s1: 'front-center', s2: 'rear-center' },
};

const STORAGE_PREFIX = 'cargoalert.model.layout.v1.';
const THEME_KEY = 'cargoalert.theme.v4';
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
    if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0D1117' : '#F5F5F5');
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

  function strapStateFor(strapKey, view) {
    const states = [];
    for (const [idx, slotId] of [[0, config.s1], [1, config.s2]]) {
      const slot = slotById(slotId);
      const key = slot[view].strap;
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

    // Photorealistic top-down 3.5T flatbed truck with twin plywood crates (live SVG pins & straps overlay)
    svg.append(el('image', {
      href: new URL('./assets/truck-top.png', import.meta.url).href,
      x: 218, y: 31, width: 164, height: 360, preserveAspectRatio: 'xMidYMid meet', 'pointer-events': 'none',
    }));
    const straps = [
      ['h-front',239,194,361,194], ['h-mid',239,261,361,261],
      ['h-rear',239,330,361,330], ['v-front',300,153,300,261],
      ['v-rear',300,261,300,373],
    ];
    for (const [key,x1,y1,x2,y2] of straps) {
      const state = strapStateFor(key,'truck');
      if (state === 'idle') continue;
      const band = el('g', { 'pointer-events':'none' });
      const ends = {x1,y1,x2,y2};
      band.append(el('line', {...ends,stroke:'#402b1c','stroke-width':5.5}));
      band.append(el('line', {...ends,class: 'cm-strap cm-strap-' + state}));
      band.append(el('line', {...ends,stroke:'#fff4cc','stroke-width':0.65,'stroke-dasharray':'2 2'}));
      const x = x1 === x2 ? x1 : x2 - 16;
      const y = y1 === y2 ? y1 : y1 + 22;
      band.append(el('rect', {x:x-4,y:y-3.5,width:8,height:7,rx:1,fill:'#dbe1df',stroke:'#404846','stroke-width':1}));
      band.append(el('path', {d:'M'+(x-2)+' '+y+'h4',stroke:'#535651','stroke-width':1.6}));
      svg.append(band);
    }
    appendSlotMarkers(svg, 'truck');
    attachDragHandlers(svg, 'truck');
    return svg;
  }

  // Perspective view uses the same two cargo locations as the plan view.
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

    svg.append(el('image', {
      href: new URL('./assets/truck-perspective.webp',import.meta.url).href,
      x:60,y:55,width:480,height:320,'pointer-events':'none',class:'cm-truck-photo'
    }));
    const paths=[
      ['c-front',[C_FL,cargoPoint(901,431),C_FR]],
      ['c-mid',[C_ML,cargoPoint(1060,350),C_MR]],
      ['c-rear',[C_RL,cargoPoint(1230,260),C_RR]],
      ['c-top-f',[C_FC,cargoPoint(664,420),cargoPoint(923,291)]],
      ['c-top-r',[cargoPoint(990,259),cargoPoint(1259,126),C_RC]]
    ];
    for(const [key,path] of paths){
      const state=strapStateFor(key,'cargo');
      if(state==='idle')continue;
      const attrs={points:path.map(pt=>pt.join(',')).join(' '),fill:'none','pointer-events':'none','stroke-linejoin':'round'};
      svg.append(el('polyline',{...attrs,stroke:'#392405','stroke-opacity':.65,'stroke-width':6}));
      svg.append(el('polyline',{...attrs,class:'cm-strap cm-strap-'+state}));
      svg.append(el('polyline',{...attrs,stroke:'#fff','stroke-opacity':.6,'stroke-width':.75,'stroke-dasharray':'2 2'}));
    }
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

      g.append(el('circle',{cx:pt.x,cy:pt.y,r:19,fill:'transparent','pointer-events':'all'}));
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
          if (pt.side === 'top-left') { lx = pt.x - 14; ly = pt.y - 16; }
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
      leftPin._pos = [18, 56];
      rightPin._pos = [466, 348];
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
        x1: anchorX, y1: anchorY, 'pointer-events':'none',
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
