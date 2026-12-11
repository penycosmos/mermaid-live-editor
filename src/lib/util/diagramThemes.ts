import type { MermaidConfig } from 'mermaid';
import { darkVariantOf, getDefaultTheme } from './mermaid';

export const diagramThemes = [
  { id: 'soft', name: '柔和彩色', description: '低饱和底色，流程图自动分色' },
  { id: 'catppuccin', name: 'Catppuccin', description: '拿铁浅色与摩卡深色' },
  { id: 'one', name: 'One', description: 'One Light 与 One Dark Pro' },
  { id: 'solarized', name: 'Solarized', description: '暖沙浅色与蓝绿深色' }
] as const;

export type DiagramThemeId = (typeof diagramThemes)[number]['id'];
export type DiagramMode = 'light' | 'dark';
interface ThemePreferences {
  light: DiagramThemeId | 'default';
  dark: DiagramThemeId | 'default';
  enabled: boolean;
}

export const normalizeThemePreferences = (value: unknown): ThemePreferences => {
  // 旧版将卡片选择暂存在 pending 中。
  type Saved = Partial<ThemePreferences> & {
    pending?: Partial<Record<DiagramMode, DiagramThemeId>>;
  };
  const saved = value && typeof value === 'object' ? (value as Saved) : {};
  const valid = (id: unknown) => diagramThemes.find((theme) => theme.id === id)?.id;
  return {
    dark: valid(saved.pending?.dark) ?? valid(saved.dark) ?? 'default',
    enabled: saved.enabled === true,
    light: valid(saved.pending?.light) ?? valid(saved.light) ?? 'default'
  };
};

const palettes = {
  catppuccin: {
    light: { background: '#eff1f5', text: '#4c4f69', accents: ['#1e66f5', '#8839ef', '#179299'] },
    dark: { background: '#1e1e2e', text: '#cdd6f4', accents: ['#89b4fa', '#cba6f7', '#94e2d5'] }
  },
  one: {
    light: { background: '#fafafa', text: '#383a42', accents: ['#4078f2', '#a626a4', '#50a14f'] },
    dark: { background: '#282c34', text: '#abb2bf', accents: ['#61afef', '#c678dd', '#98c379'] }
  },
  solarized: {
    light: { background: '#fdf6e3', text: '#586e75', accents: ['#268bd2', '#b58900', '#2aa198'] },
    dark: { background: '#002b36', text: '#93a1a1', accents: ['#268bd2', '#b58900', '#2aa198'] }
  }
} as const;

export const diagramColors = {
  light: { background: '#F4F6F8', text: '#202936', label: '#F8FAFC' },
  dark: { background: '#11171B', text: '#E6EDF1', label: '#1D2931' }
} as const;

export const paletteColors = (id: DiagramThemeId, mode: DiagramMode) =>
  id === 'soft' ? diagramColors[mode] : palettes[id][mode];

const softNodeColor = (index: number, mode: DiagramMode): string =>
  mode === 'dark'
    ? `hsl(${index * 137.508} 20% ${34 + (index % 3)}%)`
    : `hsl(${index * 137.508} 45% ${94 - (index % 3) * 0.7}%)`;

export const paletteNodeColor = (id: DiagramThemeId, mode: DiagramMode, index: number) => {
  if (id === 'soft') return softNodeColor(index + 1, mode);
  const { background, accents } = palettes[id][mode];
  return `color-mix(in srgb, ${accents[index]} 18%, ${background})`;
};

/** Replace appearance only; layout, look and diagram-specific options stay intact. */
export const resolveDiagramTheme = (
  config: MermaidConfig,
  id: DiagramThemeId | 'default',
  mode: DiagramMode,
  diagramType: string
): MermaidConfig => {
  const next = JSON.parse(JSON.stringify(config)) as MermaidConfig;
  const clear = (object: Record<string, unknown>) => {
    delete object.theme;
    delete object.themeVariables;
    delete object.themeCSS;
    delete object.darkMode;
  };
  clear(next as Record<string, unknown>);
  for (const section of Object.values(next)) {
    if (section && typeof section === 'object' && !Array.isArray(section)) clear(section);
  }
  const dark = mode === 'dark';
  const baseTheme = getDefaultTheme(diagramType);
  const colors = diagramColors[mode];
  next.theme = (dark ? darkVariantOf(baseTheme) : baseTheme) as MermaidConfig['theme'];
  next.darkMode = dark;
  next.themeVariables = { background: colors.background };
  if (id === 'soft') {
    next.themeVariables = {
      ...next.themeVariables,
      edgeLabelBackground: colors.label,
      nodeTextColor: colors.text,
      primaryTextColor: colors.text,
      textColor: colors.text
    };
    if (diagramType.startsWith('flowchart')) {
      const fill = dark
        ? 'hsl(calc(sibling-index() * 137.508) 20% calc(34% + mod(sibling-index(), 3) * 1%))'
        : 'hsl(calc(sibling-index() * 137.508) 45% calc(94% - mod(sibling-index(), 3) * 0.7%))';
      // 浏览器无法计算节点色相时沿用原生配色。
      next.themeCSS = `@supports (fill: ${fill}) {
        .node { fill: ${fill} !important; }
        .node .label-container, .node .label-container path { fill: inherit !important; }
      }`;
    }
  } else if (id !== 'default') {
    const { background, text, accents } = palettes[id][mode];
    next.theme = 'base';
    next.themeVariables = {
      actorBkg: background,
      actorBorder: accents[0],
      actorTextColor: text,
      background,
      darkMode: dark,
      lineColor: text,
      pie1: accents[0],
      pie2: accents[1],
      pie3: accents[2],
      primaryBorderColor: accents[0],
      primaryColor: background,
      primaryTextColor: text,
      secondaryBorderColor: accents[1],
      secondaryColor: background,
      secondaryTextColor: text,
      signalColor: text,
      signalTextColor: text,
      tertiaryBorderColor: accents[2],
      tertiaryColor: background,
      tertiaryTextColor: text,
      textColor: text
    };
    if (diagramType.startsWith('flowchart')) {
      const rules = accents.map(
        (_, i) =>
          `.node:nth-child(3n + ${i + 1}) { fill: ${paletteNodeColor(id, mode, i)} !important; }`
      );
      next.themeCSS =
        rules.join('\n') +
        '\n.node .label-container, .node .label-container path { fill: inherit !important; }';
    }
  }
  return next;
};
