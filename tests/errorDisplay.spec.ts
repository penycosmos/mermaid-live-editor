import { expect, test } from './test';

test('shows a local syntax error without any online repair actions', async ({ editPage, page }) => {
  await editPage.clearEditor();
  await editPage.typeInEditor('not a diagram');
  await expect(page.getByTestId('error-container')).toContainText('图表语法有误');
  await expect(page.getByRole('link', { name: /AI|Repair/ })).toHaveCount(0);
});

test('shows JSON errors locally in the config tab', async ({ editPage, page }) => {
  await editPage.setEditorMode('Config');
  await editPage.clearEditor();
  await editPage.typeInEditor('{ invalid');
  await expect(page.getByTestId('error-container')).toContainText('配置格式有误');
});

for (const [width, height, invalid] of [
  [667, 375, 'flowchart TD\n A-->]'],
  [844, 390, 'flowchart TD\n A[abc --> B(']
] as const) {
  test(`横屏 ${width}×${height} 可滚动查看错误并直接修正代码`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/edit');
    await page.getByRole('button', { name: '代码编辑', exact: true }).click();
    const editor = page.locator('.cm-editor, .monaco-editor').first();
    const replace = async (code: string) => {
      await editor.click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.insertText(code);
    };
    await replace(invalid);
    const details = page.getByTestId('error-container');
    await expect(details).toContainText('图表语法有误');
    expect((await editor.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    const controls = page.locator('.code-tab, button[title="收起侧栏"]');
    await expect(controls).toHaveCount(3);
    for (const control of await controls.all()) {
      expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    await details.hover();
    await page.mouse.wheel(0, 2000);
    await expect
      .poll(() =>
        details.evaluate((element) => {
          const panel = element.closest('#workspace-panel');
          const lastLine = element.querySelector('pre');
          return (
            !!panel &&
            !!lastLine &&
            lastLine.getBoundingClientRect().bottom <= panel.getBoundingClientRect().bottom &&
            element.scrollTop + element.clientHeight >= element.scrollHeight - 1
          );
        })
      )
      .toBe(true);
    await replace('flowchart TD\n A-->B');
    await expect(details).toHaveCount(0);
    await expect(page.locator('.syntax-status')).toContainText('语法通过');
  });
}
