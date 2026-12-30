import { defaultState, TID } from '$/constants';
import type { State } from '$/types';
import { deserializeState, serializeState } from '$/util/serde';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const providedDiagram = readFileSync(
  new URL('./fixtures/largeFlowchart.mmd', import.meta.url),
  'utf8'
);
const generatedDiagram = (count: number) =>
  'flowchart TB\n' +
  Array.from(
    { length: count },
    (_, i) =>
      `N${i}["Operator ${i}<br/>处理步骤 ${i}<br/>stage-${i}"]` +
      (i ? `\nN${Math.floor((i - 1) / 3)} --> N${i}` : '')
  ).join('\n');

const storedState = (page: Page): Promise<State> =>
  page.evaluate(() => {
    const { viewportId, ...document } = JSON.parse(localStorage.getItem('codeStore') ?? '{}');
    const { id, ...viewport } = JSON.parse(localStorage.getItem('diagramViewport') ?? '{}');
    return viewportId && id === viewportId ? { ...document, ...viewport } : document;
  });

const expectSavedPreview = async (
  page: Page,
  initial: State,
  { a, e, f }: Pick<DOMMatrix, 'a' | 'e' | 'f'>,
  dx = 0,
  dy = 0
) => {
  if (!initial.pan || !initial.zoom) throw new Error('缺少初始画布位置');
  await expect
    .poll(() => storedState(page))
    .toMatchObject({
      zoom: expect.closeTo(initial.zoom * a, 5),
      pan: {
        x: expect.closeTo(initial.pan.x * a + e + dx, 2),
        y: expect.closeTo(initial.pan.y * a + f + dy, 2)
      }
    });
};

test('缩放后立即刷新能恢复尚未写入链接的位置', async ({ page }) => {
  await page.goto('/edit');
  await expect(page.locator('.svg-pan-zoom_viewport')).toBeVisible();
  await expect(page).toHaveURL(/#pako:/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(async () => {
    const target = document.querySelector('#container');
    if (!target) throw new Error('未找到画布');
    target.dispatchEvent(
      new WheelEvent('wheel', { bubbles: true, deltaY: -300, clientX: 500, clientY: 300 })
    );
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const viewport = JSON.parse(localStorage.getItem('diagramViewport') ?? '{}');
    sessionStorage.setItem('位置快照', JSON.stringify(viewport));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect
    .poll(() =>
      page.evaluate(
        () => (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).type
      )
    )
    .toBe('reload');
  await expect(page.locator('.svg-pan-zoom_viewport')).toBeVisible();
  const expected = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem('位置快照') ?? '{}')
  );
  expect(expected.zoom).toBeGreaterThan(1);
  expect((await storedState(page)).zoom).toBeCloseTo(expected.zoom, 6);
  expect((await storedState(page)).pan).toEqual(expected.pan);
});

test('滚轮动画中刷新能恢复离开页面前的预览位置', async ({ page }) => {
  await page.goto('/edit');
  await expect(page.locator('.svg-pan-zoom_viewport')).toBeVisible();
  await expect(page).toHaveURL(/#pako:/);
  const initial = await storedState(page);
  await page.locator('#container > svg').evaluate(async (element) => {
    const svg = element as SVGSVGElement;
    window.addEventListener('pagehide', () => {
      sessionStorage.setItem('刷新前的画面', JSON.stringify(new DOMMatrix(svg.style.transform)));
    });
    svg.dispatchEvent(
      new WheelEvent('wheel', { bubbles: true, deltaY: -500, clientX: 500, clientY: 300 })
    );
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  await page.reload();
  await expect(page.locator('.svg-pan-zoom_viewport')).toBeVisible();
  const visible = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem('刷新前的画面') ?? '{}')
  );
  expect(visible.a).toBeGreaterThan(1);
  await expectSavedPreview(page, initial, visible);
});

test('画布工具栏在悬停和聚焦时显示说明', async ({ page }) => {
  await page.goto('/edit');
  for (const [role, name, description] of [
    ['button', '适应画布', '适应画布'],
    ['button', '缩小', '缩小'],
    ['button', '放大', '放大'],
    ['button', '缩放显示模式', '切换为清晰优先：缩放过程中保持矢量清晰度'],
    ['button', '全屏查看', '全屏查看'],
    ['button', '代码编辑', '代码编辑'],
    ['button', '图表模板', '图表模板'],
    ['button', '图表主题', '图表主题'],
    ['button', '本地历史', '本地历史'],
    ['button', '手绘风格', '手绘风格'],
    ['button', '背景网格', '背景网格']
  ] as const) {
    await page.getByRole(role, { name, exact: true }).hover();
    const tooltip = page.getByRole('tooltip', { name: description, exact: true });
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveAttribute('data-side', 'top');
    await expect(page.locator('[role="tooltip"]:not([data-state="closed"])')).toHaveCount(1);
  }

  await page.mouse.move(0, 0);
  const fit = page.getByRole('button', { name: '适应画布', exact: true });
  const tooltip = page.getByRole('tooltip', { name: '适应画布', exact: true });
  await fit.focus();
  await expect(tooltip).toHaveText('适应画布');
  await expect(fit).toHaveAttribute('aria-describedby', (await tooltip.getAttribute('id')) ?? '');

  for (const name of ['手绘风格', '背景网格']) {
    const button = page.getByRole('button', { name, exact: true });
    const pressed = await button.getAttribute('aria-pressed');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', pressed === 'true' ? 'false' : 'true');
  }

  await page.goto('/embed');
  await page.getByRole('button', { name: '适应画布', exact: true }).hover();
  await expect(tooltip).toHaveText('适应画布');
  await expect(tooltip).toHaveAttribute('data-side', 'bottom');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/edit');
  await page.getByRole('button', { name: '缩放显示模式', exact: true }).hover();
  const modeTooltip = page.getByRole('tooltip', { name: /切换为清晰优先/ });
  await expect(modeTooltip).toBeVisible();
  const bounds = await modeTooltip.boundingBox();
  if (!bounds) throw new Error('未找到提示区域');
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
});

test('smooth preview hands its visible viewport to a mouse drag on the fixed canvas', async ({
  page
}) => {
  await page.goto(`/edit#${serializeState({ ...defaultState, code: generatedDiagram(100) })}`);
  await expect(page.locator('#view .node')).toHaveCount(100, { timeout: 15_000 });
  await expect(page.getByRole('button', { name: '缩放显示模式', exact: true })).toHaveText(
    '流畅优先'
  );
  const container = page.locator('#container');
  const box = await container.boundingBox();
  if (!box) throw new Error('Canvas is missing');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  const initial = await storedState(page);
  await container.evaluate(
    async (element, point) => {
      element.addEventListener(
        'pointerdown',
        () => {
          const svg = element.querySelector('svg');
          if (!svg?.style.transform) throw new Error('拖拽前缺少预览');
          element.setAttribute(
            'data-before-drag',
            JSON.stringify(new DOMMatrix(svg.style.transform))
          );
        },
        { capture: true, once: true }
      );
      element.dispatchEvent(
        new WheelEvent('wheel', { deltaY: 500, clientX: point.x, clientY: point.y })
      );
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    },
    { x, y }
  );
  await page.mouse.down();
  await page.mouse.move(x + 100, y + 80, { steps: 5 });
  await page.mouse.up();
  const before = JSON.parse((await container.getAttribute('data-before-drag')) ?? '{}');
  await expectSavedPreview(page, initial, before, 100, 80);
  await expect
    .poll(() =>
      page.locator('#container > svg').evaluate((svg) => (svg as SVGSVGElement).style.transform)
    )
    .toBe('');
});

test('switching rendering modes during zoom preserves the visible viewport', async ({ page }) => {
  await page.goto(`/edit#${serializeState({ ...defaultState, code: generatedDiagram(100) })}`);
  await expect(page.locator('#view .node')).toHaveCount(100, { timeout: 15_000 });
  const mode = page.getByRole('button', { name: '缩放显示模式', exact: true });
  await expect(mode).toHaveText('流畅优先');
  const initial = await storedState(page);
  const visible = await mode.evaluate(async (button) => {
    const svg = document.querySelector<SVGSVGElement>('#container > svg');
    if (!svg) throw new Error('SVG is missing');
    const box = svg.getBoundingClientRect();
    svg.dispatchEvent(
      new WheelEvent('wheel', {
        bubbles: true,
        deltaY: -500,
        clientX: box.x + box.width / 2,
        clientY: box.y + box.height / 2
      })
    );
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    if (!svg.style.transform) throw new Error('切换前缺少预览');
    const { a, e, f } = new DOMMatrix(svg.style.transform);
    (button as HTMLButtonElement).click();
    return { a, e, f };
  });
  await expect(mode).toHaveText('清晰优先');
  await expect
    .poll(() =>
      page.locator('#container > svg').evaluate((svg) => (svg as SVGSVGElement).style.transform)
    )
    .toBe('');
  await expectSavedPreview(page, initial, visible);
  const { zoom } = await storedState(page);
  if (zoom === undefined) throw new Error('未保存缩放倍数');
  await page.getByRole('button', { name: '放大', exact: true }).click();
  await expect.poll(async () => (await storedState(page)).zoom).toBeCloseTo(zoom * 1.1, 6);
});

for (const renderMode of ['crisp', 'smooth']) {
  for (const [name, code, count] of [
    ['provided diagram', providedDiagram, 164],
    ['100 nodes', generatedDiagram(100), 100],
    ['200 nodes', generatedDiagram(200), 200]
  ] as const) {
    test(`${renderMode}, ${name}: pan and zoom preserve the SVG and saved viewport`, async ({
      page
    }) => {
      await page.goto(`/edit#${serializeState({ ...defaultState, code })}`);
      const nodes = page.locator('#view .node');
      await expect(nodes).toHaveCount(count, { timeout: 15_000 });
      const modeButton = page.getByRole('button', { name: '缩放显示模式', exact: true });
      await expect(modeButton).toHaveText('流畅优先');
      if (renderMode === 'crisp') await modeButton.click();
      await page.getByRole('button', { name: '代码编辑', exact: true }).click();
      await page.getByRole('button', { name: '适应画布', exact: true }).click();
      await expect.poll(async () => (await storedState(page)).zoom).toBeCloseTo(0.875);
      const originalSvg = await page.locator('#view svg').elementHandle();
      if (!originalSvg) throw new Error('SVG is missing');
      const before = await storedState(page);
      const canvas = await page.locator('#view').boundingBox();
      if (!canvas) throw new Error('Canvas is missing');
      const x = canvas.x + canvas.width / 2;
      const y = canvas.y + canvas.height / 2;
      const viewport = page.locator('#view .svg-pan-zoom_viewport');
      const initialTransform = await viewport.getAttribute('transform');
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 120, y + 80, { steps: 20 });
      // 拖拽时整图移动，松手后才更新内部 SVG。
      await expect.poll(async () => (await storedState(page)).pan).not.toEqual(before.pan);
      await expect(page.locator('#container > svg')).not.toHaveCSS('transform', 'none');
      expect(await viewport.getAttribute('transform')).toBe(initialTransform);
      await page.mouse.up();
      await expect(page.locator('#container > svg')).toHaveCSS('transform', 'none');
      expect(await viewport.getAttribute('transform')).not.toBe(initialTransform);
      await page.mouse.wheel(0, -120);
      await expect
        .poll(async () => (await storedState(page)).zoom ?? 0)
        .toBeCloseTo(0.875 * 1.1 ** 1.2, 6);

      const wheelZoom = (await storedState(page)).zoom ?? 0;
      await page.getByRole('button', { name: '放大', exact: true }).click();
      await expect.poll(async () => (await storedState(page)).zoom ?? 0).toBeGreaterThan(wheelZoom);
      await page.getByRole('button', { name: '缩小', exact: true }).click();
      await expect.poll(async () => (await storedState(page)).zoom ?? 0).toBeCloseTo(wheelZoom);
      const saved = await storedState(page);
      if (!saved.pan || !saved.zoom) throw new Error('Saved viewport is missing');
      const savedPan = {
        x: expect.closeTo(saved.pan.x, 2),
        y: expect.closeTo(saved.pan.y, 2)
      };
      expect(saved.code).toBe(code);
      expect(saved.mermaid).toBe(before.mermaid);
      expect(await originalSvg.evaluate((svg) => svg.isConnected)).toBe(true);

      await expect.poll(() => deserializeState(new URL(page.url()).hash.slice(1))).toEqual(saved);
      await page.getByRole('button', { name: '展开顶部工具栏' }).click();
      await page.getByRole('button', { name: '本地链接与嵌入', exact: true }).click();
      const shared = new URL(
        await page.getByRole('dialog').locator('input[type="url"]').inputValue()
      );
      expect(deserializeState(shared.hash.slice(1))).toEqual(saved);
      await page.reload();
      await expect(nodes).toHaveCount(count, { timeout: 15_000 });
      await expect(modeButton).toHaveText('流畅优先');
      await expect.poll(async () => (await storedState(page)).zoom).toBeCloseTo(saved.zoom);
      await expect.poll(async () => (await storedState(page)).pan).toEqual(savedPan);
      await expect
        .poll(() =>
          page.locator('.svg-pan-zoom_viewport').evaluate((viewport) => {
            const matrix = (viewport as SVGGElement).transform.baseVal.consolidate()?.matrix;
            return matrix ? { x: matrix.e, y: matrix.f } : undefined;
          })
        )
        .toEqual(savedPan);
      await page.getByRole('button', { name: '适应画布', exact: true }).click();
      await expect.poll(async () => (await storedState(page)).zoom).toBeCloseTo(0.875);
    });
  }
}

test.describe('high DPI wheel zoom', () => {
  test.use({ viewport: { width: 2304, height: 1296 }, deviceScaleFactor: 2 });

  test('清晰模式的中间帧与同一位置、同一倍率的原生 SVG 一致', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 780 });
    const start = new Date();
    await page.clock.install({ time: start });
    const code = 'flowchart LR\nA[开始] --> B[节点 A1] --> C[完成]';
    await page.goto(`/edit#${serializeState({ ...defaultState, code, grid: false })}`);
    const svg = page.locator('#container > svg');
    await expect(svg).toContainText('节点 A1');
    await page.getByRole('button', { name: '缩放显示模式' }).click();
    await page.evaluate(() => document.fonts.ready);
    await page.clock.pauseAt(new Date(start.getTime() + 60_000));
    const clip = await svg.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const clientX = Math.round(box.x + box.width / 2);
      const clientY = Math.round(box.y + box.height / 2);
      element.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, deltaY: -700, clientX, clientY })
      );
      return { x: clientX - 300, y: clientY - 150, width: 600, height: 300 };
    });
    await page.clock.runFor(48);
    await expect(svg).not.toHaveCSS('transform', 'none');
    const during = await page.screenshot({ clip });
    // 失焦会立即提交当前画面，不会继续放大到目标倍率。
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.clock.runFor(48);
    await expect(svg).toHaveCSS('transform', 'none');
    expect(during.equals(await page.screenshot({ clip }))).toBe(true);
  });

  for (const [route, renderMode] of [
    ['view', 'smooth'],
    ['embed', 'crisp'],
    ['edit', 'crisp'],
    ['edit', 'smooth'],
    ['embed', 'smooth']
  ]) {
    test(`${route}, ${renderMode}: smoothly zooms around the pointer without moving its anchor`, async ({
      page
    }) => {
      await page.goto(
        `/${route}#${serializeState({ ...defaultState, code: generatedDiagram(100) })}`
      );
      const viewport = page.locator('.svg-pan-zoom_viewport');
      await expect(viewport).toBeVisible({ timeout: 15_000 });
      if (renderMode === 'crisp')
        await page.getByRole('button', { name: '缩放显示模式', exact: true }).click();
      await page.evaluate(async () => {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      });
      const before = await viewport.evaluate((element) => {
        const group = element as SVGGElement;
        const svg = group.ownerSVGElement;
        const matrix = group.getScreenCTM();
        if (!svg || !matrix) throw new Error('SVG coordinates are missing');
        const box = svg.getBoundingClientRect();
        const screen = new DOMPoint(
          Math.round(box.x + box.width * 0.7),
          Math.round(box.y + box.height * 0.6)
        );
        const anchor = screen.matrixTransform(matrix.inverse());
        const samples: number[] = [];
        const observer = new MutationObserver(() => {
          const current = group.getScreenCTM();
          if (!current) throw new Error('SVG coordinates are missing');
          const point = anchor.matrixTransform(current);
          const drift = Math.hypot(point.x - screen.x, point.y - screen.y);
          group.dataset.maxDrift = String(Math.max(Number(group.dataset.maxDrift ?? 0), drift));
          samples.push(current.a);
          group.dataset.zoomSamples = JSON.stringify(samples);
        });
        observer.observe(svg, {
          attributes: true,
          subtree: true,
          attributeFilter: ['transform', 'style']
        });
        return {
          anchor: { x: anchor.x, y: anchor.y },
          scale: matrix.a,
          x: screen.x,
          y: screen.y
        };
      });
      const scale = () =>
        viewport.evaluate((element) => (element as SVGGElement).getScreenCTM()?.a ?? 0);
      await page.mouse.move(before.x, before.y);
      // Chromium's emulated high-DPI wheel input is converted to CSS pixels.
      const wheelDelta = 100 * (await page.evaluate(() => devicePixelRatio));
      await page.mouse.wheel(0, -wheelDelta);
      await expect.poll(async () => (await scale()) / before.scale).toBeCloseTo(1.1, 6);
      await expect
        .poll(() =>
          viewport.evaluate((element) => (element as SVGGElement).ownerSVGElement?.style.transform)
        )
        .toBe('');
      const after = await viewport.evaluate((element, anchor) => {
        const group = element as SVGGElement;
        const matrix = group.getScreenCTM();
        if (!matrix) throw new Error('SVG coordinates are missing');
        const point = new DOMPoint(anchor.x, anchor.y).matrixTransform(matrix);
        return {
          x: point.x,
          y: point.y,
          maxDrift: Number(group.dataset.maxDrift),
          samples: JSON.parse(group.dataset.zoomSamples ?? '[]') as number[]
        };
      }, before.anchor);
      expect(after.x).toBeCloseTo(before.x, 2);
      expect(after.y).toBeCloseTo(before.y, 2);
      expect(after.maxDrift).toBeLessThanOrEqual(0.1);
      expect(
        after.samples.filter((value) => value > before.scale && value < before.scale * 1.099)
      ).not.toHaveLength(0);
      await page.mouse.wheel(0, wheelDelta);
      await expect.poll(async () => (await scale()) / before.scale).toBeCloseTo(1, 6);
      if (route === 'embed')
        expect(await page.evaluate(() => localStorage.getItem('codeStore'))).toBeNull();
    });
  }
});

for (const renderMode of ['crisp', 'smooth']) {
  test(`${renderMode}: restoring the same diagram during zoom keeps the restored viewport`, async ({
    page
  }) => {
    const state = { ...defaultState, code: generatedDiagram(10), mermaid: '{"theme":"forest"}' };
    const restored = { ...state, pan: { x: 40, y: 60 }, zoom: 2 };
    await page.addInitScript((state) => {
      localStorage.setItem(
        'manualHistoryStore',
        JSON.stringify([{ id: 'zoom-restore', name: 'Viewport', type: 'manual', time: 1, state }])
      );
    }, restored);
    await page.goto(`/edit#${serializeState(state)}`);
    await expect(page.locator('.svg-pan-zoom_viewport')).toBeVisible({ timeout: 15_000 });
    if (renderMode === 'crisp')
      await page.getByRole('button', { name: '缩放显示模式', exact: true }).click();
    await page.getByRole('button', { name: '本地历史', exact: true }).click();
    const restore = page.getByRole('button', { name: '恢复此版本' }).first();
    await expect(restore).toBeVisible();
    await restore.evaluate(async (button) => {
      const svg = document.querySelector('#view svg');
      if (!svg) throw new Error('SVG is missing');
      svg.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, deltaY: -500, clientX: 900, clientY: 500 })
      );
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      (button as HTMLButtonElement).click();
    });
    await expect.poll(async () => (await storedState(page)).zoom).toBeCloseTo(2, 6);
    await expect.poll(async () => (await storedState(page)).pan).toEqual(restored.pan);
    await expect
      .poll(() =>
        page.locator('.svg-pan-zoom_viewport').evaluate((element) => {
          const matrix = (element as SVGGElement).transform.baseVal.getItem(0).matrix;
          return { x: matrix.e, y: matrix.f };
        })
      )
      .toEqual(restored.pan);
    await expect
      .poll(() => deserializeState(new URL(page.url()).hash.slice(1)).zoom)
      .toBeCloseTo(2, 6);
  });

  test(`${renderMode}: export interrupts wheel animation and restores an interactive canvas`, async ({
    page
  }) => {
    await page.goto(`/edit#${serializeState({ ...defaultState, code: generatedDiagram(10) })}`);
    await expect(page.locator('.svg-pan-zoom_viewport')).toBeVisible({ timeout: 15_000 });
    if (renderMode === 'crisp')
      await page.getByRole('button', { name: '缩放显示模式', exact: true }).click();
    await page.getByRole('button', { name: '展开顶部工具栏' }).click();
    await page.getByRole('button', { name: '导出', exact: true }).click();
    const download = page.waitForEvent('download');
    await page.getByTestId(TID.downloadSVG).evaluate(async (button) => {
      const svg = document.querySelector('#view svg');
      if (!svg) throw new Error('SVG is missing');
      svg.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, deltaY: -500, clientX: 900, clientY: 500 })
      );
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      (button as HTMLButtonElement).click();
    });
    expect((await download).suggestedFilename()).toMatch(/\.svg$/);
    await page.keyboard.press('Escape');
    await expect(page.locator('.svg-pan-zoom_viewport')).toBeVisible();
    await page.getByRole('button', { name: '适应画布', exact: true }).click();
    await expect.poll(async () => (await storedState(page)).zoom).toBeCloseTo(0.875, 6);
    await page.getByRole('button', { name: '放大', exact: true }).click();
    await expect.poll(async () => (await storedState(page)).zoom).toBeCloseTo(0.875 * 1.1, 6);
  });
}

test('触屏单指拖拽与双指缩放可连续操作', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/edit');
  await expect(page.locator('.svg-pan-zoom_viewport')).toBeVisible();
  const before = await storedState(page);
  const session = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...xs: number[]) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: xs.map((x, id) => ({ id, x, y: 320 }))
    });
  await touch('touchStart', 120);
  await touch('touchMove', 145);
  await touch('touchMove', 180);
  await touch('touchEnd');
  await expect
    .poll(async () => (await storedState(page)).pan?.x)
    .toBeCloseTo((before.pan?.x ?? 0) + 60);
  await touch('touchStart', 150, 250);
  await touch('touchMove', 130, 270);
  await touch('touchMove', 100, 300);
  await touch('touchEnd');
  await expect.poll(async () => (await storedState(page)).zoom).toBeCloseTo((before.zoom ?? 0) * 2);
});
