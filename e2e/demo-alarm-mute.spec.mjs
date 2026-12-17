import { test, expect } from '@playwright/test';

async function guardExternalRequests(page) {
  const externalRequests = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (
      url.startsWith('http://127.0.0.1:') ||
      url.startsWith('http://localhost:') ||
      url.startsWith('data:') ||
      url.startsWith('blob:')
    ) {
      return route.continue();
    }
    externalRequests.push(url);
    return route.abort();
  });
  return externalRequests;
}

test('免裝置試用完整流程：首屏入口、先確認中(800ms)再轉鬆脫、角度位置顯示、僅靜音留警與儲存隔離', async ({ page }, testInfo) => {
  const externalRequests = await guardExternalRequests(page);
  await page.goto('/');

  // 1. 確認無水平溢出，且首屏可直接看到「免裝置試用」與兩處感測器資訊
  const overflowBefore = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflowBefore).toBe(false);

  const demoBtn = page.getByRole('button', { name: '免裝置試用' });
  await expect(demoBtn).toBeVisible();
  await expect(page.locator('#bleCard1')).toBeVisible();
  await expect(page.locator('#bleCard2')).toBeVisible();

  if (testInfo.project.name === 'mobile-chromium') {
    const vpHeight = page.viewportSize().height;
    const demoBox = await demoBtn.boundingBox();
    expect(demoBox).not.toBeNull();
    expect(demoBox.y + demoBox.height).toBeLessThanOrEqual(vpHeight);
    expect(demoBox.height).toBeGreaterThanOrEqual(44);
  }

  // 記錄試用前 localStorage，驗證模擬操作不會污染實機設定
  const storageBefore = await page.evaluate(() => ({ ...localStorage }));

  // 2. 進入「免裝置試用」模擬模式
  await demoBtn.click();
  await expect(page.locator('#demoFixedBanner')).toBeVisible();
  await expect(page.locator('#bleDemoPanel')).toBeVisible();

  // 3. 觸發「模擬前左鬆脫」→ 先進入實機一致的 confirming（確認中），滿 800ms 後轉為 alarm
  await page.getByRole('button', { name: '模擬前左鬆脫' }).click();
  await expect(page.locator('#bleCard1')).toHaveAttribute('data-state', 'confirming');

  const alarmBanner = page.locator('#alarmBanner');
  await expect(alarmBanner).toBeVisible({ timeout: 3000 });
  await expect(alarmBanner).toHaveAttribute('data-unresolved', 'true');
  await expect(alarmBanner).toHaveAttribute('data-muted', 'false');
  await expect(page.locator('#alarmTitle')).toContainText('前左');
  await expect(page.locator('#bleLoc1')).toContainText('前左');
  await expect(page.locator('#bleAngle1')).toContainText('+5.8°');
  await expect(page.locator('#bleChipAlarm')).toContainText('鬆脫中');
  await expect(page.locator('#bleChipMute')).toContainText('網頁聲音：未靜音');
  await expect(page.locator('#bleCard1')).toHaveAttribute('data-state', 'alarm');
  await expect(page.locator('#bleCard2')).toHaveAttribute('data-state', 'normal');
  await expect(page.locator('#overallStatusBar')).toHaveAttribute('data-state', 'alarm');

  // 確認警報期間「重設基準值（歸零）」按鈕保持禁止
  await expect(page.locator('#calibrate')).toBeDisabled();

  // 4. 點選「僅靜音」
  await page.getByRole('button', { name: '僅靜音' }).click();

  // 5. 確認網頁聲音已靜音，且紅色鬆脫警報與前左位置仍持續顯示
  await expect(alarmBanner).toBeVisible();
  await expect(alarmBanner).toHaveAttribute('data-unresolved', 'true');
  await expect(alarmBanner).toHaveAttribute('data-muted', 'true');
  await expect(page.locator('#bleChipMute')).toHaveAttribute('data-chip', 'muted');
  await expect(page.locator('#bleChipMute')).toContainText('網頁聲音：已靜音（警報未解除）');
  await expect(page.locator('#ackAlarm')).toContainText('已靜音（僅停聲音）');
  await expect(page.locator('#bleChipAlarm')).toContainText('鬆脫中');
  await expect(page.locator('#alarmTitle')).toContainText('前左');
  await expect(page.locator('#bleCard1')).toHaveAttribute('data-state', 'alarm');
  await expect(page.locator('#overallStatusBar')).toHaveAttribute('data-state', 'alarm');

  // 驗證靜音後橫幅仍維持紅色邊框警示（不會退成黃色）
  const mutedBorderColor = await alarmBanner.evaluate((el) => getComputedStyle(el).borderLeftColor);
  expect(mutedBorderColor).toBe('rgb(185, 28, 28)');

  // 驗證橫幅未發生手機版 320px 垂直空白撐爆與零水平溢出
  const bannerBox = await alarmBanner.boundingBox();
  expect(bannerBox.height).toBeLessThan(300);
  const overflowAlarm = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflowAlarm).toBe(false);

  // 6. 結束試用並確認 localStorage 與外部請求皆零污染
  await page.locator('#exitBleDemoTop').click();
  await expect(page.locator('#demoFixedBanner')).toBeHidden();
  await expect(alarmBanner).toBeHidden();
  const storageAfter = await page.evaluate(() => ({ ...localStorage }));
  expect(storageAfter).toEqual(storageBefore);
  expect(externalRequests).toEqual([]);
});

test('remote.html 首次載入即遇 stale 鬆脫快照：保留紅色未解除警報、最後角度與裝置直發失敗摘要', async ({ page }) => {
  const now = Date.now();
  const staleAt = now - 95_000;
  const mockStatus = {
    deviceId: 'cargoalert-01',
    name: '國道救星 1 號貨車',
    simulation: false,
    receivedMs: staleAt,
    deviceReportedAt: staleAt,
    deviceDataAgeMs: 95_000,
    serverMs: now,
    staleSeconds: 60,
    stale: true,
    displayState: 'stale',
    notificationOwner: 'device',
    latestLineAlert: null,
    latestLineAlerts: [],
    latestAckMs: null,
    remoteControlEnabled: false,
    snapshot: {
      sensorId: 1, sensorCount: 2, uptimeMs: 120000, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: 6.2,
      config: { roadMode: 1, alarmDeg: 5.0, alarmHoldMs: 1200 },
      sensors: [
        { sensorId: 1, sensorName: '一號感知器', locationLabel: '前左', uptimeMs: 120000, valid: true, calibrated: true, state: 'alarm', fault: 0, delta: 6.2 },
        { sensorId: 2, sensorName: '二號感知器', locationLabel: '後右', uptimeMs: 120000, valid: true, calibrated: true, state: 'normal', fault: 0, delta: -0.3 },
      ],
      line: { phase: 'failed', http: 401, attempts: 1, transportError: 0, tlsError: 0, tlsFlags: 0, socketError: 0, configured: true, networkReady: true, clockReady: true, pending: false },
    },
  };

  await page.route('**/*', (route) => {
    const u = route.request().url();
    if (u.includes('/api/v1/health')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ service: 'CargoAlert', api: 1, storageReady: true, deviceConfigurationReady: true }) });
    }
    if (u.includes('/api/v1/auth/view-session')) {
      return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'no session' }) });
    }
    if (u.includes('/api/v1/devices/cargoalert-01/status')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockStatus) });
    }
    if (u.includes('/api/v1/devices/cargoalert-01/events')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ events: [], notificationOwner: 'device' }) });
    }
    if (u.includes('/api/v1/devices/cargoalert-01/trend')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ points: [] }) });
    }
    if (u.startsWith('http://127.0.0.1:') || u.startsWith('http://localhost:') || u.startsWith('data:') || u.startsWith('blob:')) {
      return route.continue();
    }
    return route.abort();
  });

  await page.goto('/remote.html');
  await page.locator('#remoteId').fill('cargoalert-01');
  await page.locator('#remoteKey').fill('t'.repeat(40));
  await page.locator('#remoteSubmitBtn').click();

  // 即使首次載入即 stale: true，也必須完整還原未解除鬆脫警報與最後已知角度 +6.2°
  await expect(page.locator('#remoteAlarmBanner')).toBeVisible();
  await expect(page.locator('#sensorCard1')).toHaveAttribute('data-state', 'alarm');
  await expect(page.locator('#sensorAngle1')).toContainText('+6.2°');
  await expect(page.locator('#remoteOverallBar')).toHaveAttribute('data-state', 'alarm');
  // 裝置直發失敗狀態須直接透出在首屏摘要
  await expect(page.locator('#summaryLineDelivery')).toContainText('裝置直發失敗（HTTP 401）');
});

test('既有功能入口保留：三步驟分頁、首屏同屏 3D 貨車與波形、連線安檢、工程診斷、深淺色切換與 remote.html 路徑', async ({ page }) => {
  await guardExternalRequests(page);
  await page.goto('/');

  // 步驟 1（首頁）：雙感知器、車斗視覺與即時波形同屏可見
  await expect(page.locator('#bleCard1')).toBeVisible();
  await expect(page.locator('#cargoModelSection')).toBeVisible();
  await expect(page.locator('#trendChartBox')).toBeVisible();

  // 步驟 2（連線與安檢）：藍牙配對、出車前安檢歸零與路段定位完整保留
  await page.getByRole('tab', { name: /連線與安檢/ }).click();
  await expect(page.locator('#connect')).toBeVisible();
  await expect(page.locator('#preTripSection')).toBeVisible();
  await expect(page.locator('#bleLocation')).toBeVisible();

  // 步驟 3（紀錄與設定）：事件紀錄、路況門檻、4G LINE 測試與硬體診斷完整保留（消除重複按鈕）
  await page.getByRole('tab', { name: /紀錄與設定/ }).click();
  await expect(page.locator('[data-tab-panel="analytics"]')).toBeVisible();
  await expect(page.locator('#events-section')).toBeVisible();
  await expect(page.locator('#engLineTestBtn')).toBeVisible();
  await expect(page.locator('#engWanRefreshBtn')).toBeVisible();
  await expect(page.locator('#bleDiagDetails')).toBeVisible();

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await page.goto('/remote.html');
  await expect(page.locator('#sensorCard1')).toBeVisible();
  await expect(page.locator('#sensorCard2')).toBeVisible();
  await expect(page.locator('#cargoModelSection')).toBeVisible();
  await expect(page.locator('#remoteWaveformCard')).toBeVisible();
  await expect(page.locator('#remoteWorkspaceMenu')).toBeVisible();
});
