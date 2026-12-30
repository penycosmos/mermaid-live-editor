import { describe, expect, it } from 'vitest';
import { flowchartOutlines, normalizeThemePreferences, resolveDiagramTheme } from './diagramThemes';

describe('diagram themes', () => {
  it('renders neutral node outlines in the default and editor presets without changing stored colors', () => {
    for (const mode of ['light', 'dark'] as const) {
      for (const id of ['default', 'soft', 'one', 'solarized', 'catppuccin'] as const) {
        const config = resolveDiagramTheme({}, id, mode, 'flowchart-v2');
        expect(flowchartOutlines(config, 'flowchart LR').themeVariables).toEqual({
          ...config.themeVariables,
          nodeBorder: mode === 'dark' ? '#a6a6a6' : '#626262',
          useGradient: false
        });
        expect(config.themeVariables).not.toHaveProperty('nodeBorder');
      }
    }
  });

  it('keeps neutral outlines when a directive changes only the font', () => {
    const config = resolveDiagramTheme({}, 'one', 'light', 'flowchart-v2');
    for (const directive of [
      '---\nconfig:\n  themeVariables:\n    fontSize: 18px\n---',
      '%%{init: {"themeVariables":{"fontSize":"18px"}}}%%'
    ]) {
      expect(flowchartOutlines(config, directive + '\nflowchart TD').themeVariables).toMatchObject({
        nodeBorder: '#626262',
        useGradient: false
      });
    }
  });

  it('respects explicit themes, directives and stroke overrides', () => {
    for (const config of [
      { theme: 'forest' },
      { theme: 'base' },
      { flowchart: { theme: 'forest' } },
      { themeVariables: { nodeBorder: '#03a' } },
      { themeVariables: { primaryBorderColor: '#b34' } },
      { themeVariables: { useGradient: true } }
    ] as const)
      expect(flowchartOutlines(config, 'flowchart LR')).toBe(config);
    const config = { theme: 'redux-color' } as const;
    for (const code of [
      '---\nconfig:\n  theme: forest\n---\nflowchart TD',
      '%%{init: {"themeVariables":{"nodeBorder":"#03a"}}}%%\nflowchart LR'
    ])
      expect(flowchartOutlines(config, code)).toBe(config);
  });

  it('normalizes missing, corrupt and unknown saved preferences', () => {
    for (const value of [null, 'broken', { light: 'missing', dark: 3, enabled: 'yes' }])
      expect(normalizeThemePreferences(value)).toEqual({
        light: 'default',
        dark: 'default',
        enabled: false
      });
    expect(normalizeThemePreferences({ light: 'soft', dark: 'default', enabled: true })).toEqual({
      light: 'soft',
      dark: 'default',
      enabled: true
    });
  });

  it('读取旧版暂存的配色，忽略无法识别的选择', () => {
    expect(
      normalizeThemePreferences({
        light: 'soft',
        dark: 'one',
        enabled: true,
        pending: { light: 'solarized', dark: 'unknown' }
      })
    ).toEqual({ light: 'solarized', dark: 'one', enabled: true });
  });

  it('replaces old appearance without mutating layout or the original config', () => {
    const config = {
      flowchart: { nodeSpacing: 80, theme: 'forest' },
      htmlLabels: true,
      layout: 'elk',
      look: 'classic',
      theme: 'forest',
      themeCSS: '.node { fill: red; }',
      themeVariables: { fontSize: '20px' }
    } as const;
    const next = resolveDiagramTheme(config, 'soft', 'dark', 'flowchart-v2');
    expect(next).toMatchObject({
      darkMode: true,
      flowchart: { nodeSpacing: 80 },
      htmlLabels: true,
      layout: 'elk',
      look: 'classic',
      theme: 'redux-dark-color',
      themeVariables: { edgeLabelBackground: '#1D2931', nodeTextColor: '#E6EDF1' }
    });
    expect(next.flowchart).not.toHaveProperty('theme');
    expect(next.themeVariables).not.toHaveProperty('fontSize');
    expect(next.themeCSS).toContain('@supports');
    expect(config.flowchart.theme).toBe('forest');
    expect(resolveDiagramTheme(next, 'soft', 'dark', 'flowchart-v2')).toEqual(next);
  });

  it('uses native themes for other diagram types and removes flowchart CSS on type changes', () => {
    const flow = resolveDiagramTheme({}, 'soft', 'light', 'flowchart-v2');
    const pie = resolveDiagramTheme(flow, 'soft', 'dark', 'pie');
    expect(pie.theme).toBe('dark');
    expect(pie.themeCSS).toBeUndefined();
    expect(resolveDiagramTheme(flow, 'default', 'light', 'flowchart-v2').themeCSS).toBeUndefined();
  });
});
