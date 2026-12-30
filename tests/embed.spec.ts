import { defaultState, TID } from '$/constants';
import type { State } from '$/types';
import { serializeState } from '$/util/serde';
import { expect, test as base, type Page } from '@playwright/test';
import { test as editorTest } from './test';

const embedHash = (state: Partial<State>): string => serializeState({ ...defaultState, ...state });

const failOnDialog = (page: Page): void => {
  page.on('dialog', (dialog) => {
    throw new Error(`Unexpected dialog on /embed: ${dialog.message()}`);
  });
};

base.describe('Embed page', () => {
  base('should render a diagram from the URL hash with footer links', async ({ page }) => {
    failOnDialog(page);
    await page.goto(`/embed#${embedHash({ code: 'graph TD\n  A[Hello embed] --> B[World]' })}`);
    await expect(page.locator('#embed-container svg')).toBeVisible();
    await expect(page.locator('#embed-view')).toContainText('Hello embed');
    await expect(page.getByTestId(TID.embedFooter)).toBeVisible();
    await expect(page.getByTestId(TID.embedEditLink)).toHaveAttribute('href', /\/edit#pako:/);
  });

  base('嵌入组件保留缩进、覆盖链接源码并沿用同源限制', async ({ page, baseURL }) => {
    await page.setContent(`
      <script src="${baseURL}/embed.js"></script>
      <mermaid-embed src="${baseURL}/embed#code:old" controls="0" width="640">
        graph TD
          A[中文] --> B
      </mermaid-embed>
      <mermaid-embed src="https://example.invalid/embed"></mermaid-embed>`);
    const frame = page.locator('mermaid-embed iframe');
    await expect(page.frameLocator('iframe').locator('#embed-view')).toContainText('中文');
    await expect(frame).toHaveCount(1);
    await expect(frame).toHaveCSS('width', '640px');
    const url = new URL((await frame.getAttribute('src')) ?? '');
    expect(decodeURIComponent(url.hash)).toBe('#code:graph TD\n  A[中文] --> B');
    expect(url.search).toBe('?controls=0');
  });

  base('切换嵌入链接后清除旧错误，保持编辑器存储隔离', async ({ page }) => {
    await page.goto('/embed#code:invalid');
    const error = page.getByTestId(TID.embedRenderError);
    await expect(error).toBeVisible();
    await page.evaluate(() => {
      location.hash = 'code:' + encodeURIComponent('graph TD\n A[已恢复]');
    });
    await expect(page.locator('#embed-view')).toContainText('已恢复');
    await expect(error).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('codeStore'))).toBeNull();
  });

  base('should hide the toolbar and mode toggle with ?controls=0', async ({ page }) => {
    failOnDialog(page);
    await page.goto('/embed?controls=0');
    await expect(page.locator('#embed-container svg')).toBeVisible();
    await expect(page.getByTestId(TID.embedToolbar)).toHaveCount(0);
    await expect(page.getByTestId(TID.embedModeToggle)).toHaveCount(0);
  });

  base('should apply and toggle dark mode', async ({ page }) => {
    failOnDialog(page);
    await page.goto('/embed?mode=dark');
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.getByTestId(TID.embedModeToggle).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });

  base('should show an error card for a malformed hash', async ({ page }) => {
    failOnDialog(page);
    await page.goto('/embed#pako:garbage');
    await expect(page.getByTestId(TID.embedErrorCard)).toBeVisible();
    await expect(page.locator('#embed-container svg')).toHaveCount(0);
  });

  base('should silently strip unsafe config and stay isolated', async ({ page }) => {
    failOnDialog(page);
    await page.goto(
      `/embed#${embedHash({
        code: 'graph TD\n  S[Sanitized]',
        mermaid: JSON.stringify({
          securityLevel: 'loose',
          themeVariables: { nodeBorder: '<script>alert(1)</script>' }
        })
      })}`
    );
    await expect(page.locator('#embed-view')).toContainText('Sanitized');
    const codeStore = await page.evaluate(() => localStorage.getItem('codeStore'));
    expect(codeStore).toBeNull();
  });

  base('should serve the web component loader at /embed.js', async ({ page }) => {
    const response = await page.request.get('/embed.js');
    expect(response.status()).toBe(200);
    const body = await response.text();
    expect(body).toContain('mermaid-embed');
    expect(body).toContain(
      'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox'
    );
  });

  base('should render inside the sandboxed iframe the snippets use', async ({ page, baseURL }) => {
    failOnDialog(page);
    const embedSrc = `/embed#code:${encodeURIComponent('graph TD\n  A[Sandboxed]-->B')}`;
    await page.setContent(
      `<!doctype html><iframe id="embed" title="embed"
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        src="${baseURL}${embedSrc}"
        style="width:800px;height:500px;border:0"></iframe>`
    );
    const frame = page.frameLocator('#embed');
    await expect(frame.locator('#embed-container svg')).toBeVisible({ timeout: 20_000 });
    await expect(frame.locator('#embed-view')).toContainText('Sandboxed');
    // Code-level isolation: the embed document must not write the editor store.
    const codeStore = await frame.locator('html').evaluate(() => localStorage.getItem('codeStore'));
    expect(codeStore).toBeNull();
  });

  base('should load #code: hashes from the web component path', async ({ page }) => {
    failOnDialog(page);
    await page.goto(
      `/embed?theme=forest#code:${encodeURIComponent('graph TD\n  A[HashCode]-->B')}`
    );
    await expect(page.locator('#embed-view')).toContainText('HashCode');
  });
});

editorTest.describe('Share dialog embed section', () => {
  editorTest('should only offer the live editor link and the embed', async ({ editPage, page }) => {
    void editPage;
    await page.getByRole('button', { name: '展开顶部工具栏' }).click();
    await page.getByRole('button', { name: '本地链接与嵌入' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: '当前图表链接' })).toBeVisible();
    await expect(dialog.getByRole('heading', { name: '本地嵌入' })).toBeVisible();
    // The Mermaid Chart Playground is retired and must not be offered any more.
    await expect(dialog).not.toContainText('Playground');
  });

  editorTest('should offer iframe and web component snippets', async ({ editPage, page }) => {
    void editPage;
    await page.getByRole('button', { name: '展开顶部工具栏' }).click();
    await page.getByRole('button', { name: '本地链接与嵌入' }).click();
    const snippet = page.getByTestId(TID.embedSnippet);
    await expect(snippet).toBeVisible();
    await expect(snippet).toHaveValue(/\/embed\?.*#pako:/);
    await expect(snippet).toHaveValue(/<iframe/);
    await expect(snippet).toHaveValue(/sandbox="allow-scripts allow-same-origin/);
    await page.getByRole('radio', { name: '网页组件' }).click();
    await expect(snippet).toHaveValue(/<mermaid-embed/);
  });
});

base('分享设置同步到预览、网页组件和 iframe', async ({ page }) => {
  await page.goto('/edit');
  await expect(page.locator('#view svg')).toBeVisible();
  await page.getByRole('button', { name: '展开顶部工具栏' }).click();
  await page.getByRole('button', { name: '本地链接与嵌入' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('图表主题').selectOption('forest');
  await dialog.getByLabel('图表风格').selectOption('neo');
  await dialog.getByRole('radio', { name: '深色' }).click();
  for (const name of ['工具栏', '网格', '预览']) {
    await dialog.getByRole('switch', { name }).click();
  }
  const preview = dialog.getByTestId(TID.embedPreview);
  await expect(preview.contentFrame().locator('#embed-view svg')).toBeVisible();
  const query = 'theme=forest&look=neo&mode=dark&controls=0&grid=0';
  expect(await preview.getAttribute('src')).toContain(query);
  const snippet = dialog.getByTestId(TID.embedSnippet);
  expect(await snippet.inputValue()).toContain(query);
  await dialog.getByRole('radio', { name: '网页组件' }).click();
  expect(await snippet.inputValue()).toContain(query);
});
