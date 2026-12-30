import { defaultState, TID } from '$/constants';
import { serializeState } from '$/util/serde';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const code = `flowchart LR
  A["入库<br/>这里是决定节点宽度的多行中文标签"]
  B["结果<br/>这里是另一个决定节点宽度的标签"]
  A --> B`;

async function edit(page: Page, line: number, previous: string, replacement: string) {
  await page.getByRole('textbox', { name: 'Editor content', exact: true }).focus();
  const mac = await page.evaluate(() => navigator.userAgent.includes('Macintosh'));
  await page.keyboard.press(mac ? 'Meta+ArrowUp' : 'Control+Home');
  for (let i = 0; i < line; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press(mac ? 'Meta+ArrowRight' : 'End');
  const text = await page.evaluate(
    (index) => JSON.parse(localStorage.codeStore).code.split('\n')[index] as string,
    line
  );
  expect(text).toContain(previous);
  for (let i = text.indexOf(previous) + previous.length; i < text.length; i++)
    await page.keyboard.press('ArrowLeft');
  for (let remaining = previous.length; remaining > 0; remaining--)
    await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.insertText(replacement);
  await expect
    .poll(() =>
      page.evaluate((index) => JSON.parse(localStorage.codeStore).code.split('\n')[index], line)
    )
    .toBe(text.replace(previous, replacement));
}

for (const rough of [false, true]) {
  test(`${rough ? '手绘' : '普通'}模式逐个改字保留路径与视口，导出同步并在变宽时重排`, async ({
    page
  }) => {
    await page.goto(`/edit#${serializeState({ ...defaultState, code, rough })}`);
    const canvas = page.locator('#container > svg');
    await expect(canvas).toContainText('入库');
    const layouts = () => page.workers().filter((worker) => worker.url().includes('elk-worker'));
    expect(layouts()).toHaveLength(1);
    const worker = layouts()[0];
    await expect(canvas.locator('[data-editor-node]')).toHaveCount(0);
    await page.getByRole('button', { name: '代码编辑', exact: true }).click();
    await page.getByRole('button', { name: '放大', exact: true }).click();
    const viewport = canvas.locator('.svg-pan-zoom_viewport');
    await expect(viewport).toHaveAttribute('transform', /matrix/);
    const original = await canvas.elementHandle();
    if (!original) throw new Error('缺少图表');
    const paths = () =>
      canvas.locator('path').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('d')));
    const strokes = await paths();
    const matrix = await viewport.getAttribute('transform');
    await edit(page, 1, '入库', '写入');
    await expect(canvas).toContainText('写入');
    await edit(page, 2, '结果', '完成');
    await expect(canvas).toContainText('完成');
    expect(await original.evaluate((el) => el.isConnected)).toBe(true);
    expect(await paths()).toEqual(strokes);
    expect(await viewport.getAttribute('transform')).toEqual(matrix);

    await page.getByRole('button', { name: '展开顶部工具栏' }).click();
    await page.getByRole('button', { name: '导出', exact: true }).click();
    const pending = page.waitForEvent('download');
    await page.getByTestId(TID.downloadSVG).click();
    const source = await readFile(await (await pending).path(), 'utf8');
    expect(source).toContain('写入');
    expect(source).toContain('完成');
    expect(source).not.toMatch(/入库|结果|data-editor-node/);
    await page.keyboard.press('Escape');

    const wide = '这行变成主导宽度的超长文字'.repeat(4);
    await edit(page, 1, '写入', wide);
    await expect(canvas).toContainText(wide);
    expect(layouts()[0]).toBe(worker);
    expect(await original.evaluate((el) => el.isConnected)).toBe(false);
    await edit(page, 2, '完成', '坏"签');
    await expect(page.getByTestId(TID.errorContainer)).toBeVisible();
    await expect(canvas).toContainText('完成');
    await edit(page, 2, '坏"签', '修复');
    await expect(canvas).toContainText('修复');
    await edit(page, 0, 'flowchart', 'invalid');
    await expect(page.getByTestId(TID.errorContainer)).toBeVisible();
    await edit(page, 0, 'invalid', 'flowchart');
    await expect(canvas).toContainText(wide);
    await expect(page.getByTestId(TID.errorContainer)).toHaveCount(0);
  });
}

test('手绘画布按类别着色，拖动时整图移动，松手后再更新 SVG 坐标', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'diagramThemePreferences',
      JSON.stringify({ enabled: true, light: 'soft', dark: 'soft' })
    );
  });
  const state = { ...defaultState, code: code + '\n  class A,B sink', rough: true };
  await page.goto(`/edit#${serializeState(state)}`);
  const canvas = page.locator('#container > svg');
  const hatches = canvas.locator('path[stroke-width="2.8"]');
  await expect(hatches).toHaveCount(2);
  const fills = await hatches.evaluateAll((paths) =>
    paths.map((path) => getComputedStyle(path).stroke)
  );
  expect(fills[0]).toBe(fills[1]);
  const viewport = canvas.locator('.svg-pan-zoom_viewport');
  await expect(viewport).toHaveAttribute('transform', /matrix/);
  // 初始矩阵先由缩放库写入，随后 ResizeObserver 适配画布，下一帧才提交最终坐标。
  const original = await viewport.evaluate(async (element) => {
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return element.getAttribute('transform');
  });
  await page.mouse.move(900, 480);
  await page.mouse.down();
  await page.mouse.move(980, 540, { steps: 5 });
  await expect(canvas).not.toHaveCSS('transform', 'none');
  expect(await viewport.getAttribute('transform')).toBe(original);
  await page.mouse.up();
  await expect(canvas).toHaveCSS('transform', 'none');
  expect(await viewport.getAttribute('transform')).not.toBe(original);
});

test('布局 Worker 被禁用时回退到同一算法', async ({ page }) => {
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (options?.name === 'mermaid-layout')
          throw new DOMException('Worker disabled', 'SecurityError');
        super(url, options);
      }
    };
  });
  await page.goto(`/edit#${serializeState({ ...defaultState, code })}`);
  await expect(page.locator('#container .node')).toHaveCount(2);
  await expect(page.locator('#container .edgePaths path')).toHaveCount(1);
});
