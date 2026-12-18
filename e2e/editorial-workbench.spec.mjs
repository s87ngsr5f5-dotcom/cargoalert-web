import { test, expect } from '@playwright/test';

for (const path of ['/', '/remote.html']) {
  test(`editorial workbench palette, 4 KPIs, dual view, drawers and zero overflow on ${path}`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/api/**', (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/health')) {
        return route.fulfill({ json: { service: 'CargoAlert', storageReady: true } });
      }
      return route.fulfill({ status: 401, json: { authenticated: false } });
    });

    await page.goto(path);
    // 工作台總覽與 4 張統計卡已收納至「紀錄與設定」分頁，不再干擾首頁雙感知器與 3D 貨車主視覺
    await page.click('[data-tab-target="analytics"]');
    await expect(page.locator('#ewKpiStrip .ew-kpi-card')).toHaveCount(4);

    // Monitor and analytics share the same cool gray surface and blue active states.
    const palette = await page.evaluate(() => ({
      bodyBg: getComputedStyle(document.body).backgroundColor,
      headerBg: getComputedStyle(document.querySelector('.kh-brandbar')).backgroundColor,
      inactiveZoneBg: getComputedStyle(document.querySelector('[data-ew-zone="front"]')).backgroundColor,
      activeZoneBg: getComputedStyle(document.querySelector('[data-ew-zone="all"]')).backgroundColor,
      brandmarkBg: getComputedStyle(document.querySelector('.kh-brandbar .brandmark')).backgroundColor,
    }));
    expect(palette.bodyBg).toBe('rgb(244, 246, 250)');
    expect(palette.headerBg).toContain('255, 255, 255');
    expect(palette.inactiveZoneBg).toBe('rgb(255, 255, 255)');
    expect(palette.activeZoneBg).toBe('rgb(32, 92, 230)');
    expect(palette.brandmarkBg).toBe('rgb(32, 92, 230)');

    // 雙視角切換：總覽 -> 異常警示時間軸 -> 回到總覽
    await page.click('[data-ew-view="timeline"]');
    await expect(page.locator('#ewWorkbenchBody .ew-timeline-wrap')).toBeVisible();
    await page.click('[data-ew-view="overview"]');
    await expect(page.locator('#ewWorkbenchBody .ew-list-row').first()).toBeVisible();

    // 點擊任一監測點開啟右側深度詳情抽屜
    await page.locator('#ewWorkbenchBody .ew-list-row').first().click();
    await expect(page.locator('#ewDetailDrawer')).toBeVisible();
    await page.click('#ewDetailClose');
    await expect(page.locator('#ewDetailDrawer')).toBeHidden();

    // 點擊報頭「設定與閾值」開啟右側多分頁設定抽屜
    await page.click('#ewOpenSettingsBtn');
    await expect(page.locator('#ewSettingsDrawer')).toBeVisible();
    await page.click('[data-ew-stab="notify"]');
    await expect(page.locator('#ewSettingsContent')).toContainText('LINE');
    await page.click('[data-ew-stab="logs"]');
    await expect(page.locator('#ewSettingsContent')).toContainText('UTC+8');
    await page.click('#ewSettingsClose');
    await expect(page.locator('#ewSettingsDrawer')).toBeHidden();

    // 驗證零橫向溢出與零 JS 錯誤
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    expect(noOverflow).toBeTruthy();
    expect(errors).toEqual([]);
  });
}
