// CargoAlert v6.1 — Nearby Road Locator (Human-readable Taiwan Road Names, Never Raw Coords)
// & Lightweight Workspace Tab Menu Controller
import {apiUrl} from './api-base.mjs?v=6.5';

export const DEMO_ROADS = [
  { roadName: '國道 1 號 台中交流道（臺灣大道）附近', lat: 24.1788, lng: 120.6352 },
  { roadName: '國道 3 號 霧峰交流道附近', lat: 24.0605, lng: 120.6845 },
  { roadName: '台 74 線 崇德匝道附近', lat: 24.1972, lng: 120.6865 },
  { roadName: '國道 1 號 桃園南崁交流道附近', lat: 25.0391, lng: 121.2986 },
  { roadName: '國道 1 號 新竹光復路交流道附近', lat: 24.7975, lng: 121.0082 },
  { roadName: '國道 1 號 彰化交流道附近', lat: 24.0668, lng: 120.5204 },
  { roadName: '國道 1 號 台南永康交流道附近', lat: 23.0448, lng: 120.2543 },
  { roadName: '國道 1 號 高雄岡山交流道附近', lat: 22.7931, lng: 120.3264 },
];

const TW_LANDMARKS = [
  ...DEMO_ROADS,
  { roadName: '國道 1 號 台北重慶北路交流道附近', lat: 25.0835, lng: 121.5128 },
  { roadName: '國道 1 號 嘉義交流道附近', lat: 23.4961, lng: 120.4152 },
  { roadName: '國道 1 號 高雄中正交流道附近', lat: 22.6284, lng: 120.3358 },
  { roadName: '國道 5 號 宜蘭交流道附近', lat: 24.7568, lng: 121.7736 },
];

const ROAD_STORAGE_KEY = 'cargoalert.road.v1';

export function buildMapsUrl(lat, lng) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return '';
  return `https://www.google.com/maps?q=${lat.toFixed(5)},${lng.toFixed(5)}`;
}

export function fallbackNearbyRoad(lat, lng) {
  let best = null;
  let bestDist = Infinity;
  for (const item of TW_LANDMARKS) {
    const d = Math.hypot(lat - item.lat, lng - item.lng);
    if (d < bestDist) {
      bestDist = d;
      best = item;
    }
  }
  if (best && bestDist <= 0.45) return best.roadName;
  return '目前行駛路段附近';
}

export function loadSavedRoad() {
  try {
    const raw = JSON.parse(localStorage.getItem(ROAD_STORAGE_KEY) || 'null');
    if (raw && typeof raw.roadName === 'string' && raw.roadName.trim()) {
      return {
        roadName: raw.roadName.trim().slice(0, 64),
        lat: typeof raw.lat === 'number' ? raw.lat : null,
        lng: typeof raw.lng === 'number' ? raw.lng : null,
        source: raw.source || 'manual',
      };
    }
  } catch {}
  return { roadName: '', lat: null, lng: null, source: 'none' };
}

export function saveRoad(info) {
  try {
    if (!info || !info.roadName) {
      localStorage.removeItem(ROAD_STORAGE_KEY);
      return;
    }
    localStorage.setItem(ROAD_STORAGE_KEY, JSON.stringify({
      roadName: String(info.roadName).trim().slice(0, 64),
      lat: typeof info.lat === 'number' ? +info.lat.toFixed(6) : null,
      lng: typeof info.lng === 'number' ? +info.lng.toFixed(6) : null,
      source: info.source || 'manual',
    }));
  } catch {}
}

/**
 * Request browser geolocation and resolve it to a human-readable nearby road name
 * (never presenting raw decimal coordinates as the primary label).
 */
export async function locateNearbyRoad({ allowWorkerApi = true, persist = true } = {}) {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('此瀏覽器不支援定位，請改用下方快選或手動輸入附近路名');
  }
  const pos = await new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 30000,
    });
  }).catch(err => {
    if (err?.code === 1) throw new Error('未授權定位權限，可改由下方快選或輸入附近路名');
    throw new Error('無法取得定位訊號（室內常見），可改由下方快選或輸入附近路名');
  });

  const lat = Number(pos.coords.latitude);
  const lng = Number(pos.coords.longitude);
  let roadName = '';
  let source = 'fallback';

  if (allowWorkerApi) {
    try {
      const res = await fetch(apiUrl(`/api/v1/geocode?lat=${encodeURIComponent(lat.toFixed(5))}&lng=${encodeURIComponent(lng.toFixed(5))}`), {
        cache: 'no-store',
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('application/json')) {
          const j = await res.json();
          if (j?.ok && typeof j.roadName === 'string' && j.roadName.trim()) {
            roadName = j.roadName.trim();
            source = j.source || 'geocode';
          }
        }
      }
    } catch {}
  }

  if (!roadName) roadName = fallbackNearbyRoad(lat, lng);
  const info = { roadName, lat, lng, source };
  if (persist) saveRoad(info);
  return info;
}

/**
 * Manage workspace menu tabs so each functional module has a dedicated clean view
 * instead of stacking all widgets vertically on one long page.
 */
export function initWorkspaceTabs({ menuSelector = '#workspaceMenu', defaultTab = 'monitor', onSwitch } = {}) {
  const menu = document.querySelector(menuSelector);
  if (!menu) return { activate() {}, current: () => defaultTab, setBadge() {} };
  const buttons = [...menu.querySelectorAll('[data-tab-target]')];
  const panels = [...document.querySelectorAll('[data-tab-panel]')];
  let activeId = defaultTab;

  const TAB_ALIASES = { truck: 'monitor', engineering: 'analytics', pretrip: 'pair' };
  function resolveTabId(rawId) {
    if (buttons.some(b => b.dataset.tabTarget === rawId)) return rawId;
    const alias = TAB_ALIASES[rawId];
    if (alias && buttons.some(b => b.dataset.tabTarget === alias)) return alias;
    return defaultTab;
  }

  function activate(tabId, { scrollTop = false } = {}) {
    tabId = resolveTabId(tabId);
    activeId = tabId;
    for (const btn of buttons) {
      const isMatch = btn.dataset.tabTarget === tabId;
      btn.setAttribute('aria-selected', String(isMatch));
      btn.tabIndex = isMatch ? 0 : -1;
      btn.classList.toggle('is-active', isMatch);
    }
    for (const panel of panels) {
      const isMatch = panel.dataset.tabPanel === tabId;
      panel.hidden = !isMatch;
      panel.classList.toggle('is-active-panel', isMatch);
    }
    onSwitch?.(tabId);
    if (scrollTop) {
      menu.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  for (const btn of buttons) {
    btn.addEventListener('click', () => activate(btn.dataset.tabTarget));
    btn.addEventListener('keydown', event => {
      const index = buttons.indexOf(btn);
      const offsets = {ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1};
      let next;
      if (event.key === 'Home') next = buttons[0];
      else if (event.key === 'End') next = buttons[buttons.length - 1];
      else if (event.key in offsets) next = buttons[(index + offsets[event.key] + buttons.length) % buttons.length];
      else return;
      event.preventDefault();
      activate(next.dataset.tabTarget);
      next.focus();
    });
  }

  function setBadge(tabId, text, tone = 'info') {
    const resolvedId = resolveTabId(tabId);
    const btn = buttons.find(b => b.dataset.tabTarget === resolvedId);
    const badge = btn?.querySelector('.tab-badge');
    if (!badge) return;
    if (!text) {
      badge.hidden = true;
      badge.textContent = '';
      badge.removeAttribute('title');btn.removeAttribute('aria-description');
      badge.removeAttribute('data-tone');
    } else {
      badge.hidden = false;
      // A count fits the narrow navigation rail; retain the full alarm text for hover and assistive technology.
      const alarm=String(text).match(/^(\d+)\s*(警報|異常)$/);
      badge.textContent=alarm?(Number(alarm[1])>99?'99+':alarm[1]):text;
      badge.title=String(text);
      btn.setAttribute('aria-description',String(text));
      badge.dataset.tone = tone;
    }
  }

  activate(defaultTab);
  return {
    activate,
    current: () => activeId,
    setBadge,
  };
}
