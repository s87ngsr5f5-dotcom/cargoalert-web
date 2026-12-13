/**
 * 預設裝置與多裝置目錄儲存工具（僅保存裝置識別碼與名稱，絕不持久化任何金鑰）
 */

export const DEFAULT_DEVICE_KEY = 'cargoalert-default-device-v1';
export const DEVICE_DIRECTORY_KEY = 'cargoalert-device-directory-v1';

const DEVICE_ID_RE = /^[a-zA-Z0-9_-]{1,48}$/;

export function isValidDeviceId(id) {
  return typeof id === 'string' && DEVICE_ID_RE.test(id.trim());
}

/**
 * 僅保留安全的裝置識別碼與顯示名稱，強制剝離任何金鑰欄位
 */
export function sanitizeDeviceMeta(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const id = typeof entry.id === 'string' ? entry.id.trim() : '';
  if (!isValidDeviceId(id)) return null;
  const rawName = typeof entry.name === 'string' ? entry.name.trim().slice(0, 64) : '';
  return { id, name: rawName || id };
}

export function loadDefaultDevice(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(DEFAULT_DEVICE_KEY);
    if (!raw) return null;
    return sanitizeDeviceMeta(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveDefaultDevice(entry, storage = globalThis.localStorage) {
  const clean = sanitizeDeviceMeta(entry);
  if (!clean) return null;
  try {
    storage?.setItem(DEFAULT_DEVICE_KEY, JSON.stringify(clean));
  } catch {}
  return clean;
}

export function clearDefaultDevice(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(DEFAULT_DEVICE_KEY);
  } catch {}
}

export function loadDeviceDirectory(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(DEVICE_DIRECTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const out = [];
    for (const item of parsed) {
      const clean = sanitizeDeviceMeta(item);
      if (clean && !seen.has(clean.id)) {
        seen.add(clean.id);
        out.push(clean);
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function upsertDeviceDirectory(entry, storage = globalThis.localStorage) {
  const clean = sanitizeDeviceMeta(entry);
  if (!clean) return loadDeviceDirectory(storage);
  const list = loadDeviceDirectory(storage);
  const idx = list.findIndex((item) => item.id === clean.id);
  if (idx >= 0) {
    list[idx] = { id: clean.id, name: clean.name !== clean.id ? clean.name : list[idx].name };
  } else {
    list.push(clean);
  }
  try {
    storage?.setItem(DEVICE_DIRECTORY_KEY, JSON.stringify(list));
  } catch {}
  return list;
}

/**
 * 決定正式 4G 頁啟動時要顯示的裝置：
 * 1. 同分頁重整（sessionStorage 有有效暫存）優先恢復目前分頁
 * 2. 新開／重開分頁時，若後端唯讀登入有效，優先直接顯示（並標註是否為預設裝置）
 * 3. 無有效登入但有設預設裝置時，回傳 prefill 供表單預填
 */
export function resolveInitialRemoteDevice({ sessionEntry = null, cookieSession = null, defaultDevice = null } = {}) {
  const cleanDefault = sanitizeDeviceMeta(defaultDevice);
  if (
    sessionEntry &&
    isValidDeviceId(sessionEntry.device) &&
    typeof sessionEntry.token === 'string' &&
    /^[A-Za-z0-9_-]{32,128}$/.test(sessionEntry.token)
  ) {
    return {
      source: 'session',
      deviceId: sessionEntry.device.trim(),
      authMode: 'bearer',
      token: sessionEntry.token,
      isDefault: !!cleanDefault && cleanDefault.id === sessionEntry.device.trim(),
    };
  }
  if (cookieSession && cookieSession.authenticated && isValidDeviceId(cookieSession.deviceId)) {
    const cid = cookieSession.deviceId.trim();
    return {
      source: 'cookie',
      deviceId: cid,
      authMode: 'cookie',
      expiresMs: cookieSession.expiresMs || null,
      isDefault: !!cleanDefault && cleanDefault.id === cid,
      defaultMismatch: !!cleanDefault && cleanDefault.id !== cid ? cleanDefault : null,
    };
  }
  if (cleanDefault) {
    return {
      source: 'default_prefill',
      deviceId: cleanDefault.id,
      name: cleanDefault.name,
      authMode: 'none',
      isDefault: true,
    };
  }
  return { source: 'none', deviceId: '', authMode: 'none', isDefault: false };
}
