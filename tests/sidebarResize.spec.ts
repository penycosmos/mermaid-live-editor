import { expect, test } from '@playwright/test';

test('sidebar divider follows the mouse in both directions after opening and reopening', async ({
  page
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/edit');
  await expect(page.locator('#view svg')).toBeVisible({ timeout: 15_000 });
  const code = page.getByRole('button', { name: '代码编辑', exact: true });
  await code.click();
  const sidebar = page.locator('#workspace-panel');
  const divider = page.getByRole('separator', { name: '调整侧栏宽度' });
  for (const panel of ['代码编辑', '图表模板', '图表主题', '本地历史', '重新打开']) {
    if (panel === '重新打开') {
      await page.getByRole('button', { name: '收起侧栏' }).click();
      await code.click();
    } else if (panel !== '代码编辑') {
      await page.getByRole('button', { name: panel, exact: true }).click();
    }
    await divider.hover();
    const line = await divider.evaluate((element) => {
      const style = getComputedStyle(element, '::before');
      return {
        inset: (element.clientHeight - parseFloat(style.height)) / 2,
        width: parseFloat(style.width)
      };
    });
    const radius = await page
      .locator('.panel-desktop')
      .evaluate((element) => parseFloat(getComputedStyle(element).borderRadius));
    expect(line.inset).toBe(radius);
    expect(line.width).toBe(2);
    for (const [distance, grabOffset] of [
      [-80, -4],
      [120, 0],
      [-40, 4]
    ]) {
      const before = await sidebar.boundingBox();
      const handle = await divider.boundingBox();
      const canvas = await page.locator('#view').boundingBox();
      if (!before || !handle || !canvas) throw new Error('Workspace layout is missing');
      const x = handle.x + handle.width / 2 + grabOffset;
      const y = handle.y + handle.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + distance, y, { steps: 10 });
      await page.mouse.up();
      await expect
        .poll(async () =>
          Math.abs(((await sidebar.boundingBox())?.width ?? NaN) - before.width - distance)
        )
        .toBeLessThan(2);
      expect(
        Math.abs(((await divider.boundingBox())?.x ?? NaN) - handle.x - distance)
      ).toBeLessThan(2);
      expect(
        Math.abs(
          ((await page.locator('#view').boundingBox())?.width ?? NaN) - canvas.width + distance
        )
      ).toBeLessThan(2);
    }
  }
});

test('工具栏悬浮在完整画布上，面板开合不留下占位', async ({ page }) => {
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
    { width: 667, height: 375 },
    { width: 568, height: 320 }
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/edit');
    await expect(page.locator('#view .nodes')).toBeVisible();
    const shell = page.locator('.canvas-shell');
    const view = page.locator('#view');
    await expect.poll(() => view.boundingBox()).toEqual(await shell.boundingBox());
    const dock = await page.locator('.canvas-dock').boundingBox();
    const bounds = await view.boundingBox();
    if (!bounds || !dock) throw new Error('缺少画布或工具栏');
    expect(dock.y).toBeGreaterThan(bounds.y + bounds.height);
    expect(dock.x + dock.width / 2).toBeCloseTo(viewport.width / 2, 0);
    const zoom = await page.locator('.zoom-dock').boundingBox();
    if (!zoom) throw new Error('缺少缩放工具');
    expect(zoom.x).toBeGreaterThanOrEqual(bounds.x + bounds.width);
    expect(zoom.x + zoom.width).toBeLessThanOrEqual(viewport.width);
    expect(zoom.y + zoom.height / 2).toBeCloseTo(viewport.height / 2, 0);
    const mode = await page.locator('.mode-readout').boundingBox();
    if (!mode) throw new Error('缺少帧率工具');
    expect(zoom.x + zoom.width).toBeCloseTo(mode.x + mode.width, 0);
    expect(zoom.y + zoom.height).toBeLessThanOrEqual(mode.y);
    expect(
      await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('#view'), {
        x: bounds.x + 8,
        y: bounds.y + bounds.height - 4
      })
    ).toBe(true);

    for (const label of ['代码编辑', '图表模板', '图表主题', '本地历史']) {
      const tool = page.getByRole('button', { name: label, exact: true });
      await tool.click();
      await expect(page.locator('#workspace-panel h2')).toHaveText(label);
      await expect(page.locator('#workspace-panel')).toBeVisible();
    }
    await page.getByRole('button', { name: '收起侧栏' }).click();
    await expect(page.locator('#workspace-panel')).toBeHidden();
    await expect.poll(() => view.boundingBox()).toEqual(bounds);
    await expect.poll(() => page.locator('.zoom-dock').boundingBox()).toEqual(zoom);
  }
});

test('跨过手机断点时保留同一个画布并适配当前可用范围', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/edit');
  const nodes = page.locator('#view .nodes');
  await expect(nodes).toBeVisible();
  await page.getByRole('button', { name: '展开顶部工具栏' }).click();
  const original = await nodes.elementHandle();
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 844, height: 390 }
  ]) {
    await page.setViewportSize(viewport);
    await expect
      .poll(async () =>
        nodes.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const frame = document.querySelector('#view')?.getBoundingClientRect();
          return (
            !!frame &&
            rect.top >= frame.top &&
            rect.bottom <= frame.bottom &&
            rect.left >= frame.left &&
            rect.right <= frame.right
          );
        })
      )
      .toBe(true);
    expect(await original?.evaluate((node) => node.isConnected)).toBe(true);
    const controls = page.locator('.workspace :is(button, a):visible');
    await expect(controls).toHaveCount(19);
    expect(
      await controls.evaluateAll((elements) =>
        elements.every((element) => {
          const r = element.getBoundingClientRect();
          return (
            r.width >= 44 &&
            r.height >= 44 &&
            r.x >= 0 &&
            r.right <= innerWidth &&
            r.y >= 0 &&
            r.bottom <= innerHeight
          );
        })
      )
    ).toBe(true);
  }
});
