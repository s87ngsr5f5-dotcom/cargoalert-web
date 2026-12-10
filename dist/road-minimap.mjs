import {buildMapsUrl} from './road-locator.mjs?v=6.5';

const SVG = 'http://www.w3.org/2000/svg';
const TILE = 256;

export function initRoadMap(root) {
  if (!root) return () => {};
  const tiles = root.querySelector('svg');
  const caption = root.querySelector('[data-map-caption]');
  const mapLink = root.querySelector('[data-map-link]');
  const offline = root.querySelector('[data-map-offline]');
  const zoomInBtn = root.querySelector('[data-map-zoom="in"]');
  const zoomOutBtn = root.querySelector('[data-map-zoom="out"]');
  let point = null;
  let visible = false;
  let zoom = 15;
  let lastLayout = '';

  function draw() {
    if (!tiles) return;
    const width = tiles.clientWidth, height = tiles.clientHeight;
    if (!visible || !point || !width || !height) return;
    const key = [point.lat, point.lng, width, height, zoom].join('/');
    if (key === lastLayout) return;
    lastLayout = key;
    if (offline) offline.hidden = true;
    const grid = 2 ** zoom;
    const latitude = Math.max(-85.0511, Math.min(85.0511, point.lat)) * Math.PI / 180;
    const left = (point.lng + 180) / 360 * grid * TILE - width / 2;
    const top = (1 - Math.asinh(Math.tan(latitude)) / Math.PI) / 2 * grid * TILE - height / 2;
    const fragment = document.createDocumentFragment();
    for (let y = Math.max(0, Math.floor(top / TILE)); y < Math.min(grid, Math.ceil((top + height) / TILE)); y++) {
      for (let x = Math.floor(left / TILE); x < Math.ceil((left + width) / TILE); x++) {
        const tx = ((x % grid) + grid) % grid;
        const tile = document.createElementNS(SVG, 'image');
        tile.setAttribute('x', Math.round(x * TILE - left));
        tile.setAttribute('y', Math.round(y * TILE - top));
        tile.setAttribute('width', TILE);
        tile.setAttribute('height', TILE);
        let triedFallback = false;
        tile.addEventListener('error', () => {
          if (!triedFallback && tile.isConnected) {
            triedFallback = true;
            tile.setAttribute('href', `https://a.basemaps.cartocdn.com/rastertiles/voyager/${zoom}/${tx}/${y}.png`);
          } else if (tile.isConnected && offline) {
            offline.hidden = false;
          }
        });
        tile.setAttribute('href', `https://tile.openstreetmap.org/${zoom}/${tx}/${y}.png`);
        fragment.append(tile);
      }
    }
    tiles.replaceChildren(fragment);
  }

  zoomInBtn?.addEventListener('click', () => {
    if (zoom < 17) { zoom++; lastLayout = ''; draw(); }
  });
  zoomOutBtn?.addEventListener('click', () => {
    if (zoom > 12) { zoom--; lastLayout = ''; draw(); }
  });

  if (tiles) new ResizeObserver(draw).observe(tiles);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; draw(); }).observe(root);
  window.addEventListener('online', () => { lastLayout = ''; draw(); });

  return function update(road, label) {
    point = road && Number.isFinite(road.lat) && Number.isFinite(road.lng) &&
      Math.abs(road.lat) <= 85.0511 && Math.abs(road.lng) <= 180 ? road : null;
    root.dataset.located = String(Boolean(point));
    if (mapLink) mapLink.hidden = !point;
    if (caption) {
      caption.textContent = point ? `${label} · ${road.roadName}` :
        road?.roadName ? '手動路名尚無座標，請定位或快選路段。' : '定位或選擇常用路段，即可查看附近街道地圖。';
    }
    if (point) {
      if (mapLink) mapLink.href = buildMapsUrl(point.lat, point.lng);
      draw();
    } else {
      lastLayout = '';
      tiles?.replaceChildren();
      mapLink?.removeAttribute('href');
      if (offline) offline.hidden = true;
    }
  };
}
