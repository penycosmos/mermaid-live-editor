import { expect, test, type Page } from '@playwright/test';
import { cmd } from './utils';

const storedText = (page: Page, field: 'code' | 'mermaid'): Promise<string> =>
  page.evaluate((field) => JSON.parse(localStorage.getItem('codeStore') ?? '{}')[field], field);

test('桌面查找按钮对齐，单行提示露出侧栏边界且不遮挡按钮', async ({ page }) => {
  await page.setViewportSize({ width: 1050, height: 900 });
  await page.goto('/edit');
  await page.getByRole('button', { name: '代码编辑', exact: true }).click();
  await page.getByRole('textbox', { name: 'Editor content', exact: true }).focus();
  const modifier = await page.evaluate(() =>
    navigator.userAgent.includes('Macintosh') ? 'Meta' : 'Control'
  );
  await page.keyboard.press(`${modifier}+f`);

  const find = page.locator('#editor .find-widget.visible');
  await expect(find).toBeVisible();

  const actions = find.getByLabel(/^(Previous Match|Next Match|Find in Selection|Close)/);
  await expect(actions).toHaveCount(4);
  const icons = await actions.evaluateAll((buttons) =>
    buttons.map((button) => getComputedStyle(button, '::before').maskImage)
  );
  for (const icon of icons) expect(icon).toContain('data:image/svg+xml,');
  expect(new Set(icons).size).toBe(4);
  await expect
    .poll(() =>
      actions.evaluateAll((buttons) => {
        const bounds = buttons.map((button) => button.getBoundingClientRect());
        const gap = bounds[1].left - bounds[0].right;
        return bounds.every(
          ({ left, top, width, height }, index) =>
            top === bounds[0].top &&
            width === bounds[0].width &&
            height === bounds[0].height &&
            (index === 0 || Math.abs(left - bounds[index - 1].right - gap) < 0.5)
        );
      })
    )
    .toBe(true);

  for (const label of ['Toggle Replace', 'Find in Selection', 'Close']) {
    const button = find.getByLabel(new RegExp(`^${label}`));
    await button.hover();
    const tooltip = page.locator('#editor .workbench-hover.compact').filter({ hasText: label });
    await expect(tooltip).toBeVisible();
    const lines = await tooltip.locator('.hover-contents').evaluate((contents) => {
      const range = document.createRange();
      range.selectNodeContents(contents);
      return new Set(Array.from(range.getClientRects(), ({ top }) => top)).size;
    });
    expect(lines).toBe(1);
    const tooltipBounds = await tooltip.boundingBox();
    const buttonBounds = await button.boundingBox();
    if (!tooltipBounds || !buttonBounds) throw new Error('找不到提示或按钮的位置');
    expect(tooltipBounds.y + tooltipBounds.height).toBeLessThan(buttonBounds.y);
    await expect
      .poll(() =>
        button.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          return element.contains(
            document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
          );
        })
      )
      .toBe(true);
    const visibleAbovePanel = await tooltip.evaluate((element: HTMLElement) => {
      const bounds = element.getBoundingClientRect();
      // 临时启用命中检测，确认提示确实画在面板上方。
      const previous = element.style.pointerEvents;
      element.style.pointerEvents = 'auto';
      try {
        return element.contains(
          document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + 4)
        );
      } finally {
        element.style.pointerEvents = previous;
      }
    });
    expect(visibleAbovePanel).toBe(true);
    await page.mouse.move(0, 0);
    await expect(tooltip).toBeHidden();
  }
});

for (const mobile of [false, true]) {
  for (const field of ['code', 'mermaid'] as const) {
    test(`${mobile ? 'mobile' : 'desktop'} ${field} preserves undo across sidebar changes`, async ({
      page
    }) => {
      // 桌面浏览器配置模拟 Windows，手机编辑器使用宿主系统的快捷键。
      const modifier = mobile ? cmd : 'Control';
      const documentEnd = modifier === 'Meta' ? 'Meta+ArrowDown' : 'Control+End';
      await page.setViewportSize({ width: mobile ? 390 : 1280, height: 900 });
      await page.goto('/edit');
      await expect(page.locator('#view svg')).toBeVisible();
      const openCode = page.getByRole('button', { name: '代码编辑', exact: true });
      await openCode.click();
      if (field === 'mermaid') await page.getByRole('tab', { name: '渲染配置' }).click();
      const editor = mobile
        ? page.locator('.cm-content')
        : page.getByRole('textbox', { name: 'Editor content', exact: true });
      const editorRoot = page.locator(mobile ? '.cm-editor' : '.monaco-editor');
      await expect(editorRoot).toBeVisible();
      const original = await storedText(page, field);
      await editor.focus();
      // Loading a document must not become an undoable user edit.
      await page.keyboard.press(`${modifier}+z`);
      await expect.poll(() => storedText(page, field)).toBe(original);
      await page.keyboard.press(documentEnd);
      await page.keyboard.type(' ');
      await expect.poll(() => storedText(page, field)).toBe(`${original} `);
      for (const nextPanel of ['收起侧栏', '本地历史', '图表模板']) {
        await page.getByRole('button', { name: nextPanel, exact: true }).click();
        await expect(editorRoot).toBeHidden();
        await openCode.click();
        await expect(editorRoot).toBeVisible();
        await editor.focus();
        await page.keyboard.press(`${modifier}+z`);
        await expect.poll(() => storedText(page, field)).toBe(original);
        await page.keyboard.press(`${modifier}+Shift+z`);
        await expect.poll(() => storedText(page, field)).toBe(`${original} `);
      }
      const otherField = field === 'code' ? 'mermaid' : 'code';
      const otherOriginal = await storedText(page, otherField);
      await page.getByRole('tab', { name: field === 'code' ? '渲染配置' : '图表代码' }).click();
      await editor.focus();
      await page.keyboard.press(documentEnd);
      await page.keyboard.type('  ');
      await expect.poll(() => storedText(page, otherField)).toBe(`${otherOriginal}  `);
      await page.getByRole('tab', { name: field === 'code' ? '图表代码' : '渲染配置' }).click();
      await editor.focus();
      await page.keyboard.press(`${modifier}+z`);
      await expect.poll(() => storedText(page, field)).toBe(original);
      expect(await storedText(page, otherField)).toBe(`${otherOriginal}  `);
    });
  }
}

test('Monaco 高亮 C4 关键字、关系和中文参数', async ({ page }) => {
  const code =
    'C4Context\nPerson(用户, "用户")\nSystem_Ext(服务, "系统")\nRel_R(用户, 服务, "访问")';
  const hash = Buffer.from(JSON.stringify({ code, mermaid: '{}' })).toString('base64url');
  await page.goto(`/edit#${hash}`);
  await page.getByRole('button', { name: '代码编辑', exact: true }).click();
  const lines = page.locator('#editor .view-lines');
  const token = (text: string) => lines.getByText(text, { exact: true }).first();
  await expect(token('Person')).toHaveCSS('color', 'rgb(100, 150, 150)');
  await expect(token('System_Ext')).toHaveCSS('color', 'rgb(100, 150, 150)');
  await expect(token('Rel_R')).toHaveCSS('color', 'rgb(100, 150, 150)');
  await expect(token('用户')).toHaveCSS('color', 'rgb(170, 133, 0)');
});
