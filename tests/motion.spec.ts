import { expect, test } from '@playwright/test';

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe(`工作区动效 ${reducedMotion}`, () => {
    test.use({ contextOptions: { reducedMotion } });

    test('卡片、弹窗、侧栏和独立查看页遵循系统偏好', async ({ page }) => {
      const reduced = reducedMotion === 'reduce';
      await page.goto('/edit');
      await expect(page.locator('#view svg')).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('.workspace')).toHaveCSS(
        'animation-name',
        reduced ? 'none' : 'page-fade'
      );

      await page.getByRole('button', { name: '图表主题', exact: true }).click();
      const card = page.getByRole('button', { name: '亮色主题：柔和彩色' });
      await expect(page.locator('.panel-content > div:visible')).toHaveCSS(
        'animation-name',
        reduced ? 'none' : 'panel-reveal'
      );
      await card.hover();
      await expect(card).toHaveCSS('scale', reduced ? 'none' : '1.015');
      await page.mouse.down();
      await expect(card).toHaveCSS('scale', reduced ? 'none' : '0.97');
      await page.mouse.up();
      await expect(card).toHaveAttribute('aria-pressed', 'true');

      await page.getByRole('button', { name: '展开顶部工具栏' }).click();
      const trigger = page.getByRole('button', { name: '导出', exact: true });
      await trigger.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toHaveCSS('opacity', '1');
      for (const surface of [dialog, page.locator('[data-dialog-overlay]')]) {
        const duration = await surface.evaluate((el) =>
          parseFloat(getComputedStyle(el).transitionDuration)
        );
        if (reduced) expect(duration).toBeLessThan(0.001);
        else expect(duration).toBe(0.25);
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();

      const view = await page.context().newPage();
      await view.goto('/view');
      await expect(view.locator('#view svg')).toBeVisible({ timeout: 15_000 });
      await expect(view.locator('.t-page')).toHaveCSS(
        'animation-name',
        reduced ? 'none' : 'page-fade'
      );
    });

    test('徽标常驻动效和收展，原地全屏支持边缘和键盘恢复', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 820 });
      await page.goto('/edit');
      const graph = page.locator('.svg-pan-zoom_viewport');
      await expect(graph).toBeVisible();
      const toggle = page.locator('.brand-toggle');
      const mark = toggle.locator('.brand-mark');
      const reduced = reducedMotion === 'reduce';
      await expect(mark).toHaveCSS('animation-name', reduced ? 'none' : 'brand-float');
      if (!reduced) await expect(mark).toHaveCSS('animation-iteration-count', 'infinite');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('.brand-actions')).toBeHidden();
      await toggle.hover();
      await expect(mark).toHaveCSS('scale', reduced ? 'none' : '1.1');
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('.brand-actions')).toBeVisible();
      await toggle.click();
      await page.mouse.move(600, 300);
      await expect(page.locator('.brand-tools')).toHaveCSS('width', '52px');
      await expect(page.locator('.local-note')).toBeHidden();
      await expect(page.locator('.brand-actions')).toBeHidden();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(mark).toHaveCSS('animation-name', reduced ? 'none' : 'brand-float');
      await toggle.press('Enter');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByRole('button', { name: '导出', exact: true })).toBeInViewport({
        ratio: 1
      });
      const enter = page.getByRole('button', { name: '全屏查看' });
      const restore = page.getByRole('button', { name: '退出全屏' });
      const rail = page.locator('.zoom-position');
      const centerOf = (selector: string) =>
        page.locator(selector).evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return [rect.x + rect.width / 2, rect.y + rect.height / 2];
        });
      const start = await centerOf('.focus-toggle');
      const middle = await centerOf('.zoom-position');
      expect(start[1]).toBeGreaterThan(middle[1]);
      const trigger = await enter.elementHandle();
      const matrix = await graph.getAttribute('transform');
      await enter.click();
      if (!reduced) {
        await expect(restore).toBeVisible();
        await expect.poll(() => centerOf('.focus-toggle')).toEqual(middle);
        await expect(restore.locator('svg').last()).toHaveCSS('opacity', '1');
      }
      await expect(rail).toBeHidden();
      const motion = (selector: string) =>
        page.locator(selector).evaluate((el) => {
          const style = getComputedStyle(el);
          return [
            style.transitionProperty,
            style.transitionDuration,
            style.transitionTimingFunction,
            style.transitionDelay
          ];
        });
      const railMotion = await motion('.zoom-position');
      expect(railMotion).toEqual(await motion('.workspace-header'));
      expect(railMotion).toEqual(await motion('.workspace-footer'));
      if (!reduced) expect(railMotion[1]).toBe('0.62s, 0.48s, 0s');
      await expect(page.locator('.workspace :is(button,a):visible')).toHaveCount(0);
      if (!reduced) await expect(mark).toHaveCSS('animation-play-state', 'paused');
      await page.mouse.move(1270, 400);
      await expect(restore).toBeInViewport({ ratio: 1 });
      await expect.poll(() => centerOf('.focus-toggle')).toEqual(middle);
      expect(await trigger?.evaluate((el) => el === document.querySelector('.focus-toggle'))).toBe(
        true
      );
      await expect(page.locator('.workspace :is(button,a):visible')).toHaveCount(1);
      await expect(graph).toHaveAttribute('transform', matrix ?? '');
      const tip = page.getByRole('tooltip', { name: '退出全屏', exact: true });
      await restore.hover();
      await expect(tip).toBeVisible();
      await expect(tip).toHaveAttribute('data-side', 'left');
      const buttonBounds = await restore.boundingBox();
      const tipBounds = await tip.boundingBox();
      if (!buttonBounds || !tipBounds) throw new Error('未找到退出按钮与提示');
      expect(tipBounds.x + tipBounds.width).toBeLessThan(buttonBounds.x);
      await page.mouse.move(middle[0], middle[1] + 90);
      await expect(tip).toBeHidden();
      await expect(rail).toBeHidden();
      expect(await motion('.zoom-position')).toEqual(railMotion);
      await page.mouse.move(1274, 400);
      await expect.poll(() => centerOf('.focus-toggle')).toEqual(middle);
      await restore.click();
      await expect(enter).toBeFocused();
      await expect.poll(() => centerOf('.focus-toggle')).toEqual(start);
      await expect(enter.locator('svg').first()).toHaveCSS('opacity', '1');
      await page.getByRole('button', { name: '本地历史' }).click();
      await expect(page.locator('.history-heading')).toBeVisible();
      await enter.press('Enter');
      await expect(page.locator('.history-heading')).toBeHidden();
      await page.keyboard.press('Tab');
      await expect(restore).toBeFocused();
      await expect(tip).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(tip).toBeHidden();
      await expect(enter).toBeFocused();
      await expect(page.locator('.history-heading')).toBeVisible();
    });
  });
}
