import { describe, expect, it, vi } from 'vitest';
import {
  defaultState,
  inputState,
  replaceInputState,
  selectDiagramTheme,
  themePreferences,
  toggleDarkTheme,
  updateCode,
  updateConfig,
  validatedState
} from './state.svelte';

const settled = () =>
  vi.waitFor(
    () => {
      expect(validatedState.current.code).toBe(inputState.code);
      expect(validatedState.current.mermaid).toBe(inputState.mermaid);
    },
    { timeout: 10_000 }
  );
const config = () => JSON.parse(inputState.mermaid);

describe('主题配色应用', () => {
  it('选择卡片后立即更新配色并保留布局', async () => {
    toggleDarkTheme(false);
    replaceInputState({
      ...defaultState,
      mermaid: JSON.stringify({ layout: 'elk', themeCSS: '.node { fill: red; }' })
    });
    await settled();
    expect(config().themeCSS).toContain('red');
    selectDiagramTheme('light', 'soft');
    await settled();
    expect(config()).toMatchObject({ layout: 'elk', theme: 'redux-color' });
    expect(config().themeCSS).toContain('sibling-index()');
    selectDiagramTheme('dark', 'catppuccin');
    await settled();
    expect(config().themeVariables.background).toBe('#1e1e2e');
    expect(themePreferences.current).toMatchObject({
      light: 'soft',
      dark: 'catppuccin',
      enabled: true
    });
    toggleDarkTheme(false);
    await settled();
    expect(config().themeCSS).toContain('sibling-index()');
    expect(JSON.parse(localStorage.getItem('diagramThemePreferences') ?? '{}').light).toBe('soft');
  });

  it('编辑或替换图表时只沿用已应用的配色', async () => {
    selectDiagramTheme('dark', 'soft');
    selectDiagramTheme('light', 'one');
    await settled();
    expect(config().darkMode).toBe(false);
    replaceInputState({ ...defaultState });
    await settled();
    expect(config().themeVariables.background).toBe('#fafafa');
    updateCode('pie\n "A": 1');
    await settled();
    expect(config().theme).toBe('base');
    expect(config().themeCSS).toBeUndefined();
  });

  it('只读页面保留图表快照的外观', async () => {
    toggleDarkTheme(false, false);
    updateConfig('{"theme":"redux-dark-color","themeCSS":"snapshot"}');
    await settled();
    expect(config().themeCSS).toBe('snapshot');
    toggleDarkTheme(false);
    await settled();
    expect(config().themeCSS).not.toBe('snapshot');
  });

  it('选择配色后保留有语法错误的草稿，修复配置后应用', async () => {
    updateConfig('{ broken');
    await settled();
    selectDiagramTheme('dark', 'solarized');
    expect(inputState.mermaid).toBe('{ broken');
    updateConfig('{}');
    await settled();
    expect(config().themeVariables.background).toBe('#002b36');
  });
});
