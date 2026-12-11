import { expect, test } from './test';

test.describe('Test themes', () => {
  test.describe('Test color scheme preference', () => {
    test('should respect prefers-color-scheme light', async ({ page, editPage }) => {
      // Test light mode
      await page.emulateMedia({ colorScheme: 'light' });
      await editPage.start();
      await editPage.checkTheme('light');
    });

    test('should respect prefers-color-scheme dark', async ({ page, editPage }) => {
      // Test dark mode
      await page.emulateMedia({ colorScheme: 'dark' });
      await editPage.start();
      await editPage.checkTheme('dark');
    });

    test('三次点击循环回到系统外观，每次都显示对应的矢量图标与动效', async ({ editPage, page }) => {
      const toggle = page.getByRole('button', { name: /当前为.*切换为/ });
      for (const [name, icon] of [
        ['深色主题', 'moon'],
        ['浅色主题', 'sun'],
        ['跟随系统', 'monitor']
      ]) {
        await editPage.toggleTheme();
        await expect(toggle).toHaveAttribute('title', new RegExp(`当前为${name}`));
        const graphic = toggle.locator(`svg.lucide-${icon}`);
        await expect(graphic).toBeVisible();
        await expect(graphic.locator('..')).not.toHaveCSS('animation-name', 'none');
      }
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await editPage.toggleTheme();
      await expect(toggle.locator('span.theme-icon')).toHaveCSS('animation-name', 'none');
    });
  });
});
