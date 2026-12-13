import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DEVICE_KEY,
  DEVICE_DIRECTORY_KEY,
  loadDefaultDevice,
  saveDefaultDevice,
  clearDefaultDevice,
  loadDeviceDirectory,
  upsertDeviceDirectory,
  resolveInitialRemoteDevice,
} from '../dist/default-device.mjs';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    dump: () => Object.fromEntries(map.entries()),
  };
}

test('default device and directory storage never persist raw tokens or keys', () => {
  const storage = makeMemoryStorage();
  const secretKey = 's'.repeat(43);

  const saved = saveDefaultDevice(
    { id: 'cargoalert-a', name: 'A 號貨車', token: secretKey, controlKey: 'c'.repeat(43) },
    storage
  );
  assert.deepEqual(saved, { id: 'cargoalert-a', name: 'A 號貨車' });
  assert.deepEqual(loadDefaultDevice(storage), { id: 'cargoalert-a', name: 'A 號貨車' });

  upsertDeviceDirectory({ id: 'cargoalert-a', name: 'A 號貨車', token: secretKey }, storage);
  upsertDeviceDirectory({ id: 'cargoalert-b', name: 'B 號貨車', key: 'k'.repeat(43) }, storage);

  const rawDump = JSON.stringify(storage.dump());
  assert.equal(rawDump.includes(secretKey), false);
  assert.equal(rawDump.includes('c'.repeat(43)), false);
  assert.equal(rawDump.includes('k'.repeat(43)), false);

  const dir = loadDeviceDirectory(storage);
  assert.deepEqual(dir, [
    { id: 'cargoalert-a', name: 'A 號貨車' },
    { id: 'cargoalert-b', name: 'B 號貨車' },
  ]);

  clearDefaultDevice(storage);
  assert.equal(loadDefaultDevice(storage), null);
  assert.equal(storage.getItem(DEFAULT_DEVICE_KEY), null);
  assert.ok(storage.getItem(DEVICE_DIRECTORY_KEY));
});

test('resolveInitialRemoteDevice restores default device via read-only cookie after reopening tab', () => {
  const defaultDevice = { id: 'cargoalert-a', name: 'A 號貨車' };

  // 關頁重開（無 sessionEntry）且唯讀登入有效 -> 直接顯示預設裝置 A
  const reopen = resolveInitialRemoteDevice({
    sessionEntry: null,
    cookieSession: { authenticated: true, deviceId: 'cargoalert-a', expiresMs: Date.now() + 86400000 },
    defaultDevice,
  });
  assert.equal(reopen.source, 'cookie');
  assert.equal(reopen.deviceId, 'cargoalert-a');
  assert.equal(reopen.authMode, 'cookie');
  assert.equal(reopen.isDefault, true);

  // 同分頁內臨時切換到 B 後重整 -> 維持同分頁 B，且不把 B 標為預設
  const sameTab = resolveInitialRemoteDevice({
    sessionEntry: { device: 'cargoalert-b', token: 'b'.repeat(43) },
    cookieSession: { authenticated: true, deviceId: 'cargoalert-a' },
    defaultDevice,
  });
  assert.equal(sameTab.source, 'session');
  assert.equal(sameTab.deviceId, 'cargoalert-b');
  assert.equal(sameTab.isDefault, false);

  // 無有效唯讀登入時僅預填預設裝置 ID，不繞過登入
  const expired = resolveInitialRemoteDevice({
    sessionEntry: null,
    cookieSession: null,
    defaultDevice,
  });
  assert.equal(expired.source, 'default_prefill');
  assert.equal(expired.deviceId, 'cargoalert-a');
  assert.equal(expired.authMode, 'none');
});
