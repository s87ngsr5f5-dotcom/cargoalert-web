import { test, expect } from '@playwright/test';

const KEY_A = 'a'.repeat(43);
const KEY_B = 'b'.repeat(43);

function makeDeviceStatus({
  id,
  name,
  powered = true,
  stale = false,
  d1 = 0.2,
  d2 = -0.3,
  alarm1 = false,
  seq = 1,
}) {
  const now = Date.now();
  if (!powered) {
    return {
      serverMs: now,
      receivedMs: null,
      stale: true,
      staleSeconds: 60,
      deviceId: id,
      name,
      notificationOwner: 'device',
      remoteControlEnabled: true,
      recalibrateRequiresControlKey: true,
      snapshot: null,
      latestLineAlert: null,
    };
  }
  const receivedMs = stale ? now - 90000 : now;
  const s1State = alarm1 ? 'alarm' : 'normal';
  return {
    serverMs: now,
    receivedMs,
    stale,
    staleSeconds: 60,
    deviceId: id,
    name,
    displayState: alarm1 ? 'alarm' : 'normal',
    notificationOwner: 'device',
    remoteControlEnabled: true,
    recalibrateRequiresControlKey: true,
    latestLineAlert: alarm1
      ? {
          sensorId: 1,
          type: 'alarm',
          lineDeliveryState: 'accepted',
          acceptedMs: receivedMs,
          ackState: 'unacknowledged',
          ackMs: null,
        }
      : null,
    snapshot: {
      firmware: '4.1.0-dual-smart',
      bootId: (id === 'cargoalert-a' ? '1' : '2').repeat(32),
      seq,
      uptimeMs: 12000,
      networkMode: '4G',
      valid: true,
      calibrated: true,
      state: s1State,
      delta: d1,
      sensorId: 1,
      config: { roadMode: 0, alarmDeg: 3, normal10: 30, rough10: 50 },
      sensors: [
        { sensorId: 1, valid: true, calibrated: true, state: s1State, delta: d1, fault: 0 },
        { sensorId: 2, valid: true, calibrated: true, state: 'normal', delta: d2, fault: 0 },
      ],
      deviceStats: { hz1: 120, hz2: 118, uploaded: seq, failed: 0, reconnects: 0 },
    },
  };
}

test('default device A/B workflow, power-on auto update, read-only isolation and fleet preservation', async ({ context }) => {
  const errors = [];
  let cookieDevice = null;
  let cookieDeleted = 0;
  let limitCalls = 0;
  let recalCalls = 0;
  let lineTestCalls = 0;

  const stateA = { powered: true, stale: false, d1: 0.4, d2: -0.2, alarm1: false, seq: 1 };
  const stateB = { powered: true, stale: false, d1: 1.5, d2: -0.9, alarm1: false, seq: 1 };

  async function installRoutes(page) {
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/api/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname;
      const auth = req.headers().authorization || '';

      if (path.endsWith('/health')) {
        return route.fulfill({ json: { service: 'CargoAlert', storageReady: true } });
      }
      if (path.endsWith('/auth/view-session')) {
        if (req.method() === 'POST') {
          const body = req.postDataJSON() || {};
          if (body.deviceId === 'cargoalert-a' && auth === `Bearer ${KEY_A}`) {
            cookieDevice = 'cargoalert-a';
            return route.fulfill({ json: { authenticated: true, deviceId: cookieDevice, expiresMs: Date.now() + 86400000 * 30 } });
          }
          if (body.deviceId === 'cargoalert-b' && auth === `Bearer ${KEY_B}`) {
            cookieDevice = 'cargoalert-b';
            return route.fulfill({ json: { authenticated: true, deviceId: cookieDevice, expiresMs: Date.now() + 86400000 * 30 } });
          }
          return route.fulfill({ status: 401, json: { error: 'Unauthorized' } });
        }
        if (req.method() === 'DELETE') {
          cookieDeleted++;
          cookieDevice = null;
          return route.fulfill({ json: { ok: true } });
        }
        if (cookieDevice) {
          return route.fulfill({ json: { authenticated: true, deviceId: cookieDevice, expiresMs: Date.now() + 86400000 * 30 } });
        }
        return route.fulfill({ status: 401, json: { authenticated: false } });
      }

      const m = path.match(/\/api\/v1\/devices\/([^/]+)\/(.+)$/);
      if (m) {
        const [, devId, action] = m;
        const okBearer = (devId === 'cargoalert-a' && auth === `Bearer ${KEY_A}`) || (devId === 'cargoalert-b' && auth === `Bearer ${KEY_B}`);
        const okCookie = !auth && cookieDevice === devId;

        if (action === 'limits') {
          limitCalls++;
          return route.fulfill({ status: 401, json: { error: 'control key required' } });
        }
        if (action === 'recalibrate') {
          recalCalls++;
          return route.fulfill({ status: 401, json: { error: 'control key required' } });
        }
        if (action === 'line-test') {
          lineTestCalls++;
          return route.fulfill({ status: 401, json: { error: 'control key required' } });
        }
        if (!okBearer && !okCookie) {
          return route.fulfill({ status: 401, json: { error: 'Unauthorized' } });
        }
        if (action === 'live') {
          return route.fulfill({ status: 503, body: 'sse disabled in test' });
        }
        if (action === 'status') {
          const st = devId === 'cargoalert-a'
            ? makeDeviceStatus({ id: 'cargoalert-a', name: 'A 號貨車', ...stateA })
            : makeDeviceStatus({ id: 'cargoalert-b', name: 'B 號貨車', ...stateB });
          st.authMode = okCookie ? 'cookie' : 'bearer';
          return route.fulfill({ json: st });
        }
        if (action === 'events') return route.fulfill({ json: { events: [], notificationOwner: 'device' } });
        if (action === 'trend') return route.fulfill({ json: { points: [] } });
        if (action === 'metrics') return route.fulfill({ json: { uniqueReports: 1, notification: [] } });
        if (action === 'commands') return route.fulfill({ json: { commands: [] } });
      }
      return route.fulfill({ json: {} });
    });
  }

  // 1) 首次連線 A，設 A 為預設裝置（建立唯讀登入，不持久儲存金鑰）
  const page1 = await context.newPage();
  await installRoutes(page1);
  await page1.goto('/remote.html');
  await page1.fill('#remoteId', 'cargoalert-a');
  await page1.fill('#remoteKey', KEY_A);
  await page1.click('#remoteSubmitBtn');
  await expect(page1.locator('#remoteName')).toContainText('A 號貨車');
  await expect(page1.locator('#setDefaultDeviceBtn')).toHaveText('設為預設裝置');

  await page1.click('#setDefaultDeviceBtn');
  await expect(page1.locator('#remoteDefaultBadge')).toBeVisible();
  await expect(page1.locator('#setDefaultDeviceBtn')).toHaveText('已為預設裝置');
  await expect(page1.locator('#setDefaultDeviceBtn')).toBeDisabled();

  // 確認 localStorage 不含任何原始金鑰
  const lsDump1 = await page1.evaluate(() => JSON.stringify(localStorage));
  expect(lsDump1).not.toContain(KEY_A);
  expect(lsDump1).toContain('cargoalert-a');

  // 2) 唯讀登入權限檢查：不能歸零、不能發 LINE 測試、不能改角度
  await page1.locator('[data-tab-target="pretrip"]').click();
  await expect(page1.locator('#remoteRecalBtn')).toBeDisabled();
  await page1.locator('[data-tab-target="engineering"]').click();
  await expect(page1.locator('#remoteLineTest')).toBeDisabled();
  await page1.click('#limitPanel summary');
  await page1.fill('#limitRoad', '4.2');
  await page1.click('#limitSend');
  expect(limitCalls).toBe(0);
  expect(recalCalls).toBe(0);
  expect(lineTestCalls).toBe(0);

  // 先在 A 的控制金鑰欄位填入假文字，確認切去 B 時不會沿用
  await page1.fill('#remoteControlKey', 'x'.repeat(35));

  // 3) 臨時切換到 B，不得改掉預設 A、不得撤銷 A 的唯讀登入、不得沿用 A 的資料或權限
  await page1.locator('[data-tab-target="monitor"]').click();
  await page1.click('#switchDeviceBtn');
  await page1.fill('#remoteId', 'cargoalert-b');
  await page1.fill('#remoteKey', KEY_B);
  await page1.click('#remoteSubmitBtn');
  await expect(page1.locator('#remoteName')).toContainText('B 號貨車');
  await expect(page1.locator('#sensorAngle1')).toContainText('+1.5°');
  await expect(page1.locator('#remoteDefaultBadge')).toBeHidden();
  await expect(page1.locator('#setDefaultDeviceBtn')).toHaveText('設為預設裝置');
  await expect(page1.locator('#remoteControlKey')).toHaveValue('');
  expect(cookieDeleted).toBe(0);
  expect(cookieDevice).toBe('cargoalert-a');

  // 4) 關頁重開 -> sessionStorage 清空，仍自動回到預設裝置 A
  await page1.close();
  const page2 = await context.newPage();
  await installRoutes(page2);
  await page2.goto('/remote.html');
  await expect(page2.locator('#remoteName')).toContainText('A 號貨車');
  await expect(page2.locator('#remoteDefaultBadge')).toBeVisible();
  await expect(page2.locator('#sensorAngle1')).toContainText('+0.4°');
  await page2.close();

  // 5) 先開頁、後讓 A 通電 -> 免按連線、免重整自動更新兩顆感測器、警報與 LINE 狀態；斷電逾時留在 A 不把舊資料當正常
  stateA.powered = false;
  stateA.stale = true;
  const page3 = await context.newPage();
  await installRoutes(page3);
  await page3.goto('/remote.html');
  await expect(page3.locator('#remoteName')).toContainText('A 號貨車');
  await expect(page3.locator('#remoteState')).toHaveAttribute('data-state', 'no_data');
  await expect(page3.locator('#remoteDetail')).toContainText('等待裝置通電回報');

  // 模擬 A 通電並送出鬆脫警報回報（不重整、不按連線）
  stateA.powered = true;
  stateA.stale = false;
  stateA.d1 = 6.4;
  stateA.d2 = -0.3;
  stateA.alarm1 = true;
  stateA.seq = 2;

  await expect(page3.locator('#sensorAngle1')).toContainText('+6.4°', { timeout: 6000 });
  await expect(page3.locator('#sensorAngle2')).toContainText('-0.3°');
  await expect(page3.locator('#remoteState')).toHaveAttribute('data-state', 'alarm');
  await expect(page3.locator('#summaryLineDelivery')).toContainText('已受理');
  await expect(page3.locator('#summaryLineAck')).toContainText('尚未確認');

  // 模擬 A 斷電無新回報 -> 留在 A、顯示最後已知值、絕不顯示為正常
  stateA.stale = true;
  await expect(page3.locator('#remoteHeroFreshLine')).toContainText('最後已知值', { timeout: 6000 });
  await expect(page3.locator('#remoteName')).toContainText('A 號貨車');
  await expect(page3.locator('#remoteState')).not.toHaveAttribute('data-state', 'normal');

  // 6) 車隊總覽仍保留 A、B 兩台；可切到 B 並明確改設 B 為預設
  await page3.locator('[data-tab-target="fleet"]').click();
  await expect(page3.locator('#fleetTotal')).toHaveText('2');
  await expect(page3.locator('#fleetGrid')).toContainText('A 號貨車');
  await expect(page3.locator('#fleetGrid')).toContainText('B 號貨車');

  // 切到 B 並主動設為預設
  await page3.locator('[data-tab-target="monitor"]').click();
  await page3.click('#switchDeviceBtn');
  await page3.fill('#remoteId', 'cargoalert-b');
  await page3.fill('#remoteKey', KEY_B);
  await page3.click('#remoteSubmitBtn');
  await expect(page3.locator('#remoteName')).toContainText('B 號貨車');
  await page3.click('#setDefaultDeviceBtn');
  await expect(page3.locator('#remoteDefaultBadge')).toBeVisible();
  expect(cookieDevice).toBe('cargoalert-b');

  // 關頁重開確認改為預設顯示 B，且車隊總覽仍保留兩台
  await page3.close();
  const page4 = await context.newPage();
  await installRoutes(page4);
  await page4.goto('/remote.html');
  await expect(page4.locator('#remoteName')).toContainText('B 號貨車');
  await expect(page4.locator('#remoteDefaultBadge')).toBeVisible();
  await page4.locator('[data-tab-target="fleet"]').click();
  await expect(page4.locator('#fleetTotal')).toHaveText('2');
  await expect(page4.locator('#fleetGrid')).toContainText('A 號貨車');
  await expect(page4.locator('#fleetGrid')).toContainText('B 號貨車');

  const lsDumpFinal = await page4.evaluate(() => JSON.stringify(localStorage));
  expect(lsDumpFinal).not.toContain(KEY_A);
  expect(lsDumpFinal).not.toContain(KEY_B);
  expect(errors).toEqual([]);
});
