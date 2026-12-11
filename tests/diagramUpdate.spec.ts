import { expect, test } from './test';

test.describe('Auto sync tests', () => {
  test('should automatically defer rendering when complex diagrams are edited', async ({
    editPage
  }) => {
    test.slow(); // Complex diagram rendering can be slow under parallel load
    // Wait for the default diagram to fully render before typing
    await editPage.checkTextInView('Christmas');
    await editPage.typeInEditor(
      `
A & B & C & D & E --> F & G & H & I & J & K
A & B & C & D & E --> F & G & H & I & J & K
A & B & C & D & E --> F & G & H & I & J & K
A & B & C & D & E --> F & G & H & I & J & K
A & B & C & D & E --> F & G & H & I & J & K
A & B & C & D & E --> F & G & H & I & J & K
A & B & C & D & E --> F & G & H & I & J & K
A & B & C & D & E --> F & G & H & I & J & K & LongTest`
    );
    await editPage.checkTextNotInView('LongTest');
    await editPage.checkTextInView('LongTest');
  });

  test('supports commenting code out/in', async ({ editPage }) => {
    await editPage.toggleComment('fa-car');
    await editPage.checkTextNotInView('Car');
    await editPage.toggleComment('fa-car');
    await editPage.checkTextInView('Car');
  });

  test('supports editing code when code is incorrect', async ({ editPage }) => {
    test.slow(); // Error display has a 5s debounce; rendering pipeline adds more delay under load
    await editPage.start(
      '/edit#pako:eNpljjEKwzAMRa8SNOcEnlt6gK5eVFvYJsgOqkwpIXevg9smEE1PnyfxF3DFExgISW-CczQ2D21cYU7a-SGYXRwyvTp9jUhuKlVP-eHy7zA-leQsMEmg_QOM0BLG5FujZVMsaCQmC6ahR5ks2Lw2r84ela4-aREwKpVGwKrl_s7ut3fnkjAIcg_XDzuaUhs'
    );
    // Wait for the gitGraph code to load in the editor before typing
    await editPage.checkInEditor('gitGraph');
    await editPage.typeInEditor('branch test', { bottom: true, newline: true });
    await editPage.checkTextNotInView('test');
    await editPage.checkInEditor('branch test');
    await editPage.checkError('Error: Trying to checkout branch which is not yet created.');
  });

  test('should update diagram after entire text is removed', async ({ editPage, page }) => {
    await editPage.clearEditor();
    await page.keyboard.insertText('graph LR\n    A-->Bike');
    await editPage.checkTextInView('Bike');
  });
});

test('画布粘贴 Mermaid 后替换并备份旧图，普通文本和编辑器粘贴各自处理', async ({
  editPage,
  page
}) => {
  const canvas = page.getByRole('region', { name: '图表画布' });
  const paste = (target: typeof canvas, text: string) =>
    target.evaluate((element, value) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', value);
      return element.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData })
      );
    }, text);
  await editPage.checkTextInView('Christmas');
  await expect(await paste(canvas, '这是一段普通文本')).toBe(true);
  await editPage.checkTextInView('Christmas');
  const code = 'flowchart LR\n订单 --> 支付';
  await expect(await paste(editPage.editor, code)).toBe(true);
  await expect(await paste(canvas, code)).toBe(false);
  await editPage.checkTextInView('订单');
  await editPage.checkTextNotInView('Christmas');
  await expect(
    editPage.editor.locator('.view-line span').getByText('订单', { exact: true })
  ).toBeVisible();
  const backup = await page.evaluate(() => localStorage.getItem('autoHistoryStore'));
  expect(backup).toContain('Christmas');
});

test('画布右键菜单支持键盘操作、复制源码和导出 SVG', async ({ editPage, page }) => {
  await editPage.checkTextInView('Christmas');
  const canvas = page.getByRole('region', { name: '图表画布' });
  await canvas.press('Shift+F10');
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect.poll(() => menu.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Home');
  await expect(menu.getByRole('menuitem', { name: '复制源码' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain('Christmas');
  await canvas.click({ button: 'right' });
  const download = page.waitForEvent('download');
  await menu.getByRole('menuitem', { name: '保存 SVG' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.svg$/);
});

test('模板库可离线渲染泳道图', async ({ editPage, page }) => {
  await editPage.loadSampleDiagram('Swimlane');
  await expect(page.locator('#view svg[aria-roledescription="swimlane"]')).toBeVisible();
  await expect(page.locator('footer')).toContainText('泳道图');
});
