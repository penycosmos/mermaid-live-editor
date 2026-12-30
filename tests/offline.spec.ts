import { defaultState, TID } from '$/constants';
import { serializeState } from '$/util/serde';
import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const appOrigin = `http://localhost:${process.env.PLAYWRIGHT_PORT ?? '3000'}`;

const code = 'flowchart LR\n  A[本地图表] --> B[离线使用]';

// Block and record attempted network access, including popups and worker traffic.
const auditNetwork = async (page: Page) => {
  const external: string[] = [];
  await page.context().route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== appOrigin) {
      external.push(url.href);
      await route.abort();
    } else await route.continue();
  });
  return external;
};

test('canvas-first workspace keeps all panels usable and local', async ({ page }) => {
  const external = await auditNetwork(page);
  await page.goto('/edit?gist=https://outside.invalid/gist&code=https://outside.invalid/source');
  await expect(page.locator('#view svg')).toBeVisible();
  const fullCanvasWidth = (await page.locator('#view').boundingBox())?.width;
  await expect(page.locator('.monaco-editor')).toHaveCount(0);
  await page.getByRole('button', { name: '代码编辑', exact: true }).click();
  await expect(page.locator('.monaco-editor')).toBeVisible();
  const vertical = page.locator('.monaco-editor .scrollbar.vertical .slider').first();
  const horizontal = page.locator('.monaco-editor .scrollbar.horizontal .slider').first();
  await expect(vertical).toHaveCSS('width', '6px');
  await expect(horizontal).toHaveCSS('height', '6px');
  for (const slider of [horizontal, vertical])
    await expect(slider).toHaveCSS('border-radius', '999px');
  const editor = await page.locator('.monaco-editor').boundingBox();
  expect(editor?.height).toBeGreaterThan(400);
  await expect
    .poll(async () => {
      const nodes = await page.locator('#view .nodes').boundingBox();
      const viewport = await page.locator('#view').boundingBox();
      return (
        !!nodes &&
        !!viewport &&
        nodes.x >= viewport.x &&
        nodes.x + nodes.width <= viewport.x + viewport.width
      );
    })
    .toBe(true);
  await page.getByRole('button', { name: '图表模板', exact: true }).click();
  await page.getByRole('button', { name: '流程图', exact: true }).click();
  await expect(page.locator('#view svg')).toBeVisible();
  await page.getByRole('button', { name: '本地历史', exact: true }).click();
  await expect(page.getByRole('tab', { name: '时间线' })).toBeVisible();
  await page.getByRole('button', { name: '收起侧栏' }).click();
  await expect(page.locator('.monaco-editor')).toBeHidden();
  await expect
    .poll(async () => (await page.locator('#view').boundingBox())?.width)
    .toBe(fullCanvasWidth);
  await page.getByRole('button', { name: '展开顶部工具栏' }).click();
  await page.getByRole('button', { name: '本地链接与嵌入' }).click();
  await expect(page.getByTestId(TID.embedSnippet)).toHaveValue(new RegExp(`${appOrigin}/embed`));
  await page.keyboard.press('Escape');
  const hrefs = await page
    .locator('a[href]')
    .evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href));
  expect(hrefs.every((href) => href.startsWith(`${appOrigin}/`))).toBe(true);
  expect(external).toEqual([]);
});

test('opens and saves mmd source, preserves config and backs up the previous diagram', async ({
  page
}) => {
  await page.addInitScript((state) => localStorage.setItem('codeStore', JSON.stringify(state)), {
    ...defaultState,
    mermaid: '{"theme":"forest"}'
  });
  const external = await auditNetwork(page);
  await page.goto('/edit');
  await expect(page.locator('#view svg')).toBeVisible();
  await page
    .getByTestId('source-file-input')
    .setInputFiles({ name: '本地图表.mmd', mimeType: 'text/plain', buffer: Buffer.from(code) });
  await expect(page.locator('#view')).toContainText('本地图表');
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('codeStore') ?? '{}'));
  expect(state.code).toBe(code);
  expect(JSON.parse(state.mermaid).theme).toBe('forest');
  const previous = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('autoHistoryStore') ?? '[]')
  );
  expect(
    previous.some((entry: { state: { code: string } }) => entry.state.code === defaultState.code)
  ).toBe(true);
  await page.getByRole('button', { name: '展开顶部工具栏' }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: '保存源码', exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('本地图表.mmd');
  const path = await download.path();
  expect(await readFile(path ?? '', 'utf8')).toBe(code);
  await page.getByTestId('source-file-input').setInputFiles({
    name: 'wrong.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not imported')
  });
  await expect(page.getByText('请选择 .mmd 源码文件')).toBeVisible();
  await expect(page.locator('#view')).toContainText('本地图表');
  await page.getByRole('button', { name: '新建图表' }).click();
  const backups = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('autoHistoryStore') ?? '[]')
  );
  expect(backups[0].state.code).toBe(code);
  expect(external).toEqual([]);
});

test('blocks external content and navigation while keeping the original source', async ({
  page
}) => {
  const external = await auditNetwork(page);
  const source =
    'flowchart TD\n  A["<img src=\'https://outside.invalid/image.png\'/>保留文字"] --> B[本地]\n  click B "https://outside.invalid/link"';
  const state = {
    ...defaultState,
    code: source,
    mermaid: JSON.stringify({
      securityLevel: 'loose',
      secure: [],
      themeCSS:
        '@import "https://outside.invalid/style.css"; .node {fill:url(https://outside.invalid/paint)}'
    })
  };
  await page.goto(`/edit#${serializeState(state)}`);
  await expect(page.locator('#view svg')).toBeVisible();
  await expect(page.locator('#view')).toContainText('保留文字');
  await expect(
    page.locator(
      '#view a[href*="outside.invalid"], #view [src*="outside.invalid"], #view [href*="outside.invalid"]'
    )
  ).toHaveCount(0);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('codeStore') ?? '{}'));
  expect(stored.code).toBe(source);
  expect(JSON.parse(stored.mermaid).securityLevel).toBe('loose');
  await page.locator('#view').getByText('本地', { exact: true }).click();
  expect(page.context().pages()).toHaveLength(1);
  expect(external).toEqual([]);
});

test('预览按图表内容加载本地图标字体', async ({ page }) => {
  const loadedFonts = () =>
    page.evaluate(() =>
      Array.from(document.fonts)
        .filter((face) => face.status === 'loaded' && face.family.includes('Font Awesome 7'))
        .map((face) => [face.family.replaceAll('"', ''), face.weight])
    );
  await page.goto(`/embed#code:${encodeURIComponent(code)}`);
  await expect(page.locator('#embed-container .node')).toHaveCount(2);
  expect(await loadedFonts()).toEqual([]);
  await page.goto(`/embed#code:${encodeURIComponent('flowchart LR\n A[fa:fa-car 汽车]')}`);
  await expect(page.locator('#embed-container .fa-car')).toBeVisible();
  expect(await loadedFonts()).toEqual([['Font Awesome 7 Free', '900']]);
});

test('exports a self-contained SVG with local icon fonts', async ({ page }, testInfo) => {
  const external = await auditNetwork(page);
  await page.goto('/edit');
  await expect(page.locator('#view svg')).toBeVisible();
  await page.getByRole('button', { name: '展开顶部工具栏' }).click();
  await page.getByRole('button', { name: '导出', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByTestId(TID.downloadSVG).click();
  const exported = await pending;
  await exported.saveAs(testInfo.outputPath('offline-icons.svg'));
  const path = await exported.path();
  const svg = await readFile(path ?? '', 'utf8');
  expect(svg).toContain('data:font/woff2;base64,');
  expect(svg).not.toContain('<?xml-stylesheet');
  expect(svg).not.toContain('cdnjs.cloudflare.com');
  expect(svg).not.toMatch(/url\(["']?(?:https?:)?\/\//);
  const png = page.waitForEvent('download');
  await page.getByTestId(TID.downloadPNG).click();
  await (await png).saveAs(testInfo.outputPath('offline-icons.png'));
  expect(external).toEqual([]);
});

for (const [name, source] of [
  ['flowchart', code],
  ['sequence', 'sequenceDiagram\n  Alice->>Bob: 离线消息'],
  ['er', 'erDiagram\n  USER ||--o{ ORDER : owns'],
  ['mindmap', 'mindmap\n  root((离线))\n    编辑\n    导出'],
  ['zenuml', 'zenuml\n  Client.call() { Service.work() }']
]) {
  test(`renders ${name} offline in the standalone embed`, async ({ page }) => {
    const external = await auditNetwork(page);
    await page.goto(`/embed#${serializeState({ ...defaultState, code: source })}`);
    await expect(page.locator('#embed-container > svg')).toBeVisible();
    await expect(page.getByTestId(TID.embedRenderError)).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('codeStore'))).toBeNull();
    expect(external).toEqual([]);
  });
}

const expectGlassOpacity = async (page: Page) => {
  const layers = page.locator('.workspace .glass');
  const { configured, actual } = await layers.evaluateAll((elements) => {
    const token = getComputedStyle(document.documentElement).getPropertyValue('--glass-opacity');
    // Use the browser's CSS color parser to handle both rgba() and color(srgb ...).
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) throw new Error('无法读取玻璃颜色');
    return {
      configured: parseFloat(token) / 100,
      actual: elements.map((element) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = getComputedStyle(element).backgroundColor;
        ctx.fillRect(0, 0, 1, 1);
        return ctx.getImageData(0, 0, 1, 1).data[3] / 255;
      })
    };
  });
  expect(actual).toHaveLength(7);
  expect(configured).toBeGreaterThanOrEqual(0.05);
  expect(configured).toBeLessThanOrEqual(0.8);
  for (const opacity of actual) expect(opacity).toBeCloseTo(configured, 2);
};

test('明暗主题下三侧留空，悬浮玻璃共享画板，导出入口静止时不铺底', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto('/edit');
  await expect(page.locator('#view .nodes')).toBeVisible();
  const board = page.locator('.workspace');
  await page.getByRole('button', { name: '展开顶部工具栏' }).click();
  const trigger = page.getByRole('button', { name: '导出', exact: true });
  for (const color of ['rgb(245, 249, 255)', 'rgb(17, 22, 36)']) {
    await expect(board).toHaveCSS('background-color', color);
    const edges = board.locator('header, nav, footer');
    await expect(edges).toHaveCount(3);
    for (const edge of await edges.all()) {
      await expect(edge).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(edge).toHaveCSS('backdrop-filter', 'none');
      await expect(edge).toHaveCSS('box-shadow', 'none');
    }
    const glass = board.locator('header .glass, .zoom-dock, footer .glass');
    await expect(glass).toHaveCount(6);
    await expect(board.locator('header .glass:has(button)')).toHaveCount(1);
    await expect(board.locator('.brand-toggle')).toHaveCount(1);
    await expect(board.locator('.brand-actions button')).toHaveCount(6);
    await expect(board.locator('.canvas-dock button')).toHaveCount(6);
    await expect(board.locator('.zoom-dock :is(button, a)')).toHaveCount(4);
    await expect(board.locator('.canvas-dock')).toHaveCSS('height', '56px');
    await expect(board.locator('.mode-readout')).toHaveCSS('height', '40px');
    await expect(board.locator('.mode-readout button')).toHaveCSS('height', '44px');
    await expect(board.locator('.brand-mark')).toHaveCSS('width', '34px');
    for (const surface of await glass.all()) {
      await expect(surface).toHaveCSS('backdrop-filter', /blur\(16px\)/);
      await expect(surface).toHaveCSS('border-radius', '18px');
      await expect(surface).toHaveCSS('background-image', 'none');
    }
    await expectGlassOpacity(page);
    await expect(trigger).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const buttons = board.locator(':is(header, .zoom-dock, footer) :is(button, a)');
    await expect(buttons).toHaveCount(19);
    const hover = color === 'rgb(245, 249, 255)' ? 'rgb(230, 239, 255)' : 'rgb(50, 69, 101)';
    for (const button of await buttons.all()) {
      await button.hover();
      if (await button.evaluate((el) => !!el.closest('.canvas-dock'))) {
        await expect(button).toHaveText('');
        await expect(button.locator('svg')).toBeVisible();
        await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        const fill = await button.evaluate((el) => {
          const style = getComputedStyle(el, '::before');
          return [style.backgroundColor, style.width, style.height, style.borderRadius];
        });
        expect(fill).toEqual([hover, '36px', '36px', '18px']);
      } else {
        await expect(button).toHaveCSS('background-color', hover);
        await expect(button).toHaveCSS('border-radius', '18px');
      }
    }
    await trigger.hover();
    await expect(trigger).toHaveCSS('background-color', hover);
    await expect(trigger).toHaveCSS('box-shadow', 'none');
    const grid = page.getByRole('button', { name: '背景网格', exact: true });
    await grid.click();
    await expect(board).toHaveCSS('background-image', 'none');
    await grid.click();
    await expect(board).toHaveCSS('background-image', /^radial-gradient/);
    await page.getByTestId(TID.themeToggleButton).click();
  }
});

test('工具坞同组相邻选中项共享直边，跨组独立圆角且无竖线', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/edit');
  const dock = page.locator('.rail-tools');
  const press = async (name: string) => {
    await dock.getByRole('button', { name, exact: true }).click();
    await page.mouse.move(0, 0);
  };
  const checkNoDivider = async () => {
    const lines = await dock.locator('button').evaluateAll((buttons) =>
      buttons.flatMap((button) => {
        const line = getComputedStyle(button, '::after');
        return line.content === 'none'
          ? []
          : [[button.getAttribute('aria-label'), line.left, line.width, line.height]];
      })
    );
    expect(lines).toEqual([]);
  };
  const fills = () =>
    dock.evaluate((el) => {
      const slider = getComputedStyle(el, '::before');
      const buttons = [...el.querySelectorAll('button')];
      return buttons.slice(-3).map((button, index) => {
        const rect = button.getBoundingClientRect();
        const style = index === 0 ? slider : getComputedStyle(button, '::before');
        const left =
          index === 0
            ? el.getBoundingClientRect().left + new DOMMatrix(slider.transform).m41
            : rect.left;
        const start = left + parseFloat(style.left);
        return {
          start,
          end: start + parseFloat(style.width),
          corners: style.borderRadius,
          fill: style.backgroundColor
        };
      });
    });
  await checkNoDivider();
  await press('手绘风格');
  const [, rough, grid] = await fills();
  expect(rough.end).toBe(grid.start);
  expect(rough.corners).toBe('18px 0px 0px 18px');
  expect(grid.corners).toBe('0px 18px 18px 0px');
  expect(rough.fill).toBe(grid.fill);
  await press('本地历史');
  const [history, middle, last] = await fills();
  expect(middle.start - history.end).toBe(8);
  expect(history.corners).toBe('18px');
  const groupBoundary = await dock
    .getByRole('button', { name: '手绘风格' })
    .evaluate((el) => el.getBoundingClientRect().left);
  expect(groupBoundary).toBe((history.end + middle.start) / 2);
  expect(history.fill).toBe(middle.fill);
  expect(middle.corners).toBe('18px 0px 0px 18px');
  expect(middle.end).toBe(last.start);
  await checkNoDivider();
  await press('背景网格');
  const [isolatedHistory, isolatedRough] = await fills();
  expect(isolatedRough.start - isolatedHistory.end).toBe(8);
  expect(isolatedHistory.corners).toBe('18px');
  expect(isolatedRough.corners).toBe('18px');
  await press('手绘风格');
  expect((await fills())[0].corners).toBe('18px');
  await checkNoDivider();
});

test('编辑器与浏览器使用同一版本的潮汐图标', async ({ page }) => {
  await page.goto('/edit');
  const brand = page.locator('img.brand-mark');
  await expect(brand).toBeVisible();
  const src = await brand.evaluate((img: HTMLImageElement) => img.src);
  expect(src).toMatch(/\/favicon\.svg\?v=tidal$/);
  expect(await page.locator('link[rel=icon]').evaluate((link: HTMLLinkElement) => link.href)).toBe(
    src
  );
  expect(await brand.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

test('红节点平移到代码面板下方时，编辑区透出红色', async ({ page }) => {
  const code = 'flowchart LR\n A[Left] --> B[Red]\n style B fill:#ff0000';
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto(`/edit#${serializeState({ ...defaultState, code })}`);
  await expect(page.locator('#view .node')).toHaveCount(2);
  await page.getByRole('button', { name: '代码编辑', exact: true }).click();
  await expect(page.locator('.monaco-editor')).toBeVisible();
  const editor = await page.locator('.monaco-editor').boundingBox();
  const node = await page.locator('#view .node').last().boundingBox();
  if (!editor || !node) throw new Error('缺少编辑区或红节点');
  const x = Math.round(editor.x + editor.width / 2);
  const y = Math.round(editor.y + editor.height / 2);
  const redness = async () => {
    const png = await page.screenshot({ clip: { x, y, width: 24, height: 24 } });
    return page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const ctx = document.createElement('canvas').getContext('2d');
      if (!ctx) throw new Error('无法读取面板像素');
      ctx.drawImage(image, 0, 0, 1, 1);
      const [r, g] = ctx.getImageData(0, 0, 1, 1).data;
      return r - g;
    }, png.toString('base64'));
  };
  const before = await redness();
  await page.mouse.move(node.x + node.width / 2, node.y + node.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 10 });
  await page.mouse.up();
  await expect.poll(redness).toBeGreaterThan(before + 30);
});

test('透明画布仅用全局网格，自定义底色沿用同一玻璃透明度', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const view = page.locator('#view');
  const open = async (background: string) => {
    const mermaid = JSON.stringify({ themeVariables: { background } });
    await page.goto(
      `/edit?background=${encodeURIComponent(background)}#${serializeState({ ...defaultState, mermaid })}`
    );
    await expect(view.locator('.nodes')).toBeVisible();
  };
  for (const color of ['transparent', '#0000', 'rgba(255, 0, 0, 0)']) {
    await open(color);
    await expect(page.locator('.workspace')).toHaveCSS('background-image', /^radial-gradient/);
    await expect(view).toHaveCSS('background-image', 'none');
    await expectGlassOpacity(page);
  }
  await open('#fafafa');
  await expectGlassOpacity(page);
  await open('#000');
  await expect(view).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expectGlassOpacity(page);
  await open('#fff');
  await page.getByRole('button', { name: '展开顶部工具栏' }).click();
  await page.getByTestId(TID.themeToggleButton).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(view).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expectGlassOpacity(page);
});

test('fits narrow screens, supports dark mode and independently scrolling code', async ({
  page
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/edit');
  await expect(page.locator('#view svg')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: '展开顶部工具栏' }).click();
  const brand = await page.locator('.brand-mark').boundingBox();
  const firstAction = await page.getByRole('button', { name: '新建图表' }).boundingBox();
  expect(firstAction?.x).toBeGreaterThan((brand?.x ?? 0) + (brand?.width ?? 0));
  const fill = () =>
    page
      .locator('#view .node rect')
      .first()
      .evaluate((element) => getComputedStyle(element).fill);
  const lightFill = await fill();
  await page.getByTestId(TID.themeToggleButton).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect.poll(fill).not.toBe(lightFill);
  await page.screenshot({ path: testInfo.outputPath('mobile-dark.png') });
  await page.getByRole('button', { name: '代码编辑', exact: true }).click();
  await expect(page.locator('.cm-editor')).toBeVisible();
  expect((await page.locator('.cm-editor').boundingBox())?.height).toBeGreaterThan(500);
  const gutter = page.locator('.cm-gutters');
  await expect(gutter).toHaveCSS('background-color', 'rgb(28, 28, 28)');
  await page.getByTestId(TID.themeToggleButton).click();
  await expect(gutter).toHaveCSS('background-color', 'rgb(245, 245, 245)');
  await page.getByRole('button', { name: '收起侧栏' }).click();
  await expect(page.locator('.cm-editor')).toBeHidden();
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(page.getByRole('heading', { level: 1, name: /Mermaid/ })).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('列表滚动条可拖动，移开后在内容区内也会淡出', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 680 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/edit');
  await page.evaluate((state) => {
    for (const type of ['manual', 'auto']) {
      const entries = Array.from({ length: 24 }, (_, i) => ({
        type,
        state,
        id: type + i,
        name: '示例 ' + i,
        time: Date.now() - i * 60000
      }));
      localStorage.setItem(type + 'HistoryStore', JSON.stringify(entries));
    }
  }, defaultState);
  await page.reload();
  const list = page.locator('.panel-content .overflow-auto:visible');
  for (const name of ['图表模板', '图表主题', '本地历史', '时间线']) {
    await page.getByRole(name === '时间线' ? 'tab' : 'button', { name, exact: true }).click();
    await list.evaluate((el) => el.scrollTo(0, 0));
    await list.hover();
    const box = await list.boundingBox();
    if (!box) throw new Error('缺少滚动列表');
    const x = box.x + box.width - 7;
    await page.mouse.move(x, box.y + 20);
    await expect(list).toHaveCSS('--thumb-alpha', '1');
    const hoverColor = await list.evaluate((el) => {
      const sample = document.createElement('span').style;
      sample.color = getComputedStyle(el).getPropertyValue('--thumb-hover');
      return sample.color;
    });
    expect(hoverColor).toBe('rgba(126, 126, 126, 0.7)');
    await page.mouse.move(x - 120, box.y + 20);
    await expect(list).toHaveCSS('transition-duration', '0.8s');
    await expect(list).toHaveCSS('--thumb-alpha', '0');
    await page.mouse.move(x, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(x, box.y + box.height - 2, { steps: 10 });
    await page.mouse.up();
    await expect
      .poll(() => list.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
      .toBeLessThanOrEqual(1);
  }
});

for (const width of [1280, 390]) {
  test(`代码和配置滚到底保留面板圆角空间（宽 ${width}）`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const code = 'flowchart LR\n A-->B\n' + '%% long line\n'.repeat(130) + '%% END';
    const mermaid = JSON.stringify(
      Object.fromEntries(Array.from({ length: 100 }, (_, i) => ['test' + i, i])),
      null,
      2
    );
    await page.goto(`/edit#${serializeState({ ...defaultState, code, mermaid })}`);
    await page.getByRole('button', { name: '代码编辑', exact: true }).click();
    const mobile = width < 768;
    const editor = page.locator(mobile ? '.cm-scroller' : '.monaco-editor').first();
    const panel = page.locator('.panel-drawer');
    const radius = await panel.evaluate((el) => parseFloat(getComputedStyle(el).borderRadius));
    for (const name of ['图表代码', '渲染配置']) {
      await page.getByRole('tab', { name }).click();
      const track = mobile ? editor : editor.locator('.scrollbar.vertical .slider').first();
      await editor.hover();
      if (mobile) {
        await page.mouse.wheel(0, 30000);
      } else {
        // Monaco bounds the distance per wheel event. Drag the actual thumb to the end.
        await expect(track).toBeVisible();
        const thumb = await track.boundingBox();
        const bounds = await panel.boundingBox();
        if (!thumb || !bounds) throw new Error('缺少编辑器滚动条');
        const x = thumb.x + thumb.width / 2;
        await page.mouse.move(x, thumb.y + thumb.height / 2);
        await expect(track).toHaveCSS('background-color', 'rgba(126, 126, 126, 0.7)');
        await page.mouse.down();
        await page.mouse.move(x, bounds.y + bounds.height, { steps: 10 });
        await page.mouse.up();
      }
      const line = editor.locator(mobile ? '.cm-line' : '.view-line').last();
      await expect(line).toContainText(name === '图表代码' ? 'END' : '}');
      await expect(line).toBeInViewport();
      await expect
        .poll(() =>
          track.evaluate((el) => {
            const panel = el.closest('.panel-drawer');
            if (!panel) throw new Error('缺少侧栏');
            return panel.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom;
          })
        )
        .toBeCloseTo(radius, 0);
    }
  });
}

test('减少动态时工具栏与编辑页签的滑块无过渡', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/edit');
  await page.getByRole('button', { name: '代码编辑', exact: true }).click();
  await page.getByRole('tab', { name: '渲染配置' }).click();
  for (const selector of ['.rail-tools', '.editor-tabs']) {
    const duration = await page
      .locator(selector)
      .evaluate((element) => getComputedStyle(element, '::before').transitionDuration);
    expect(duration).toBe('0s');
  }
});

test('减少动态后刷新仍保留默认图表的布局尺寸', async ({ page }) => {
  const bounds = () =>
    page.locator('#view .nodes').evaluate(async (nodes: SVGGElement) => {
      await document.fonts.ready;
      const { width, height } = nodes.getBBox();
      return { width, height };
    });
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 }
  ]) {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/edit');
    const normal = await bounds();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    const reduced = await bounds();
    expect(reduced.width).toBeCloseTo(normal.width, 0);
    expect(reduced.height).toBeCloseTo(normal.height, 0);
  }
});

test('链接与导出弹窗保持画板原色，窄屏键盘和外部点击可操作', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/edit');
  await page.getByRole('button', { name: '展开顶部工具栏' }).click();
  for (const name of ['本地链接与嵌入', '导出']) {
    const trigger = page.getByRole('button', { name, exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[data-dialog-overlay]')).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)'
    );
    await expect(dialog).toHaveCSS(
      'background-color',
      await page.locator('.brand-tools').evaluate((el) => getComputedStyle(el).backgroundColor)
    );
    const close = dialog.getByRole('button', { name: '关闭', exact: true });
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS('width', '44px');
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    if (name === '导出') {
      await dialog.getByRole('radio', { name: '指定宽度' }).click();
      const size = dialog.getByRole('spinbutton', { name: '导出尺寸' });
      const width = Number(await size.inputValue());
      await dialog.getByRole('button', { name: '增大尺寸' }).click();
      await expect(size).toHaveValue(String(width + 1));
      await dialog.getByRole('button', { name: '减小尺寸' }).click();
      await expect(size).toHaveValue(String(width));
    } else {
      await expect(dialog.getByRole('button', { name: '复制链接' })).toBeVisible();
      await expect(dialog.getByRole('button', { name: '复制代码' })).toBeVisible();
    }
    expect(
      await dialog.locator('.dialog-body').evaluate((el) => el.scrollWidth - el.clientWidth)
    ).toBe(0);
    await page.mouse.click(4, 80);
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
});
