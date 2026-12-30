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
  manual?: true;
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
    ...(saved.enabled === false && saved.manual === true && { manual: true as const }),
    light: valid(saved.pending?.light) ?? valid(saved.light) ?? 'default'
  };
};

const palettes = {
  catppuccin: {
    light: {
      background: '#eff1f5',
      text: '#4c4f69',
      accents: ['#1e66f5', '#8839ef', '#179299', '#40a02b', '#df8e1d', '#d20f39']
    },
    dark: {
      background: '#1e1e2e',
      text: '#cdd6f4',
      accents: ['#89b4fa', '#cba6f7', '#94e2d5', '#a6e3a1', '#f9e2af', '#f38ba8']
    }
  },
  one: {
    light: {
      background: '#fafafa',
      text: '#383a42',
      accents: ['#4078f2', '#a626a4', '#50a14f', '#0184bc', '#986801', '#e45649']
    },
    dark: {
      background: '#282c34',
      text: '#abb2bf',
      accents: ['#61afef', '#c678dd', '#98c379', '#56b6c2', '#e5c07b', '#e06c75']
    }
  },
  solarized: {
    light: {
      background: '#fdf6e3',
      text: '#586e75',
      accents: ['#268bd2', '#b58900', '#2aa198', '#859900', '#6c71c4', '#dc322f']
    },
    dark: {
      background: '#002b36',
      text: '#93a1a1',
      accents: ['#268bd2', '#b58900', '#2aa198', '#859900', '#6c71c4', '#dc322f']
    }
  }
} as const;

// 保留旧版六种算子的色序，同时支持不带 op 前缀的类名。
const operatorClasses = [
  ['opSource', 'source'],
  ['opProcess', 'process'],
  ['opAsync', 'async'],
  ['opSink', 'sink'],
  ['opFlatMap', 'flatMap'],
  ['opFilter', 'filter']
];
const classColor = 'data-class-color';
const automaticNode = `.node:where(:not([${classColor}]))`;
const internalClasses = new Set(['node', 'default', 'clickable']);

/** Apply the editor's outline only at render time, including diagrams saved with older palettes. */
export function flowchartOutlines(config: MermaidConfig, code: string): MermaidConfig {
  const theme = config.flowchart?.theme ?? config.theme ?? getDefaultTheme('flowchart');
  const vars = config.themeVariables ?? {};
  if (typeof vars !== 'object') return config;
  // Mermaid's own inline theme and paint overrides take precedence over the editor.
  for (const [directive] of code.matchAll(/^---[ \t]*\r?\n[\s\S]*?^---|%%\{[\s\S]*?\}%%/gm)) {
    if (
      /\b(?:theme|nodeBorder|useGradient|gradientStart|gradientStop|primaryBorderColor|secondaryBorderColor)['"]?\s*:/.test(
        directive
      )
    )
      return config;
  }
  if (['nodeBorder', 'useGradient', 'gradientStart', 'gradientStop'].some((key) => key in vars))
    return config;
  // The editor's base palettes supply two accents for other shapes. Neo would
  // otherwise use them as the endpoints of a gradient on every node.
  const palette =
    theme === 'base' &&
    typeof config.themeCSS === 'string' &&
    config.themeCSS.includes(classColor) &&
    Object.values(palettes).some((colors) => {
      const { accents } = colors[config.darkMode ? 'dark' : 'light'];
      return vars.primaryBorderColor === accents[0] && vars.secondaryBorderColor === accents[1];
    });
  if (
    !palette &&
    ((theme !== 'redux-color' && theme !== 'redux-dark-color') ||
      'primaryBorderColor' in vars ||
      'secondaryBorderColor' in vars)
  )
    return config;
  const dark = palette ? config.darkMode : theme === 'redux-dark-color';
  return {
    ...config,
    themeVariables: { ...vars, nodeBorder: dark ? '#a6a6a6' : '#626262', useGradient: false }
  };
}

export function groupFlowchartColors(svg: SVGSVGElement) {
  // 仅编辑器自动配色使用分类。读取 Mermaid 解析后的类名，兼容 class 语句和 ::: 简写。
  if (!svg.querySelector('style')?.textContent?.includes(classColor)) return;
  const used = new Set<number>();
  const custom = new Map<string, SVGGElement[]>();
  for (const node of svg.querySelectorAll<SVGGElement>('g.node')) {
    const names = [...node.classList].filter((name) => !internalClasses.has(name));
    if (!names.length) continue;
    const slot = operatorClasses.findIndex((aliases) =>
      names.some((name) => aliases.includes(name))
    );
    if (slot >= 0) {
      used.add(slot);
      node.setAttribute(classColor, String(slot));
    } else {
      const group = custom.get(names[0]) ?? [];
      group.push(node);
      custom.set(names[0], group);
    }
  }
  // 自定义类按名称分配剩余颜色，避免节点顺序或布局方向影响配色。
  let next = 0;
  for (const name of [...custom.keys()].sort()) {
    while (used.has(next)) next++;
    const slot = String(next++ % operatorClasses.length);
    for (const node of custom.get(name) ?? []) node.setAttribute(classColor, slot);
  }
}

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
        ${automaticNode} { fill: ${fill} !important; }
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
      const rules = accents
        .slice(0, 3)
        .map(
          (_, i) =>
            `${automaticNode}:nth-child(3n + ${i + 1}) { fill: ${paletteNodeColor(id, mode, i)} !important; }`
        );
      next.themeCSS =
        rules.join('\n') +
        '\n.node .label-container, .node .label-container path { fill: inherit !important; }';
    }
  }
  if (id !== 'default' && diagramType.startsWith('flowchart')) {
    const rules = operatorClasses.map(
      (_, i) => `.node[${classColor}="${i}"] { fill: ${paletteNodeColor(id, mode, i)} !important; }`
    );
    next.themeCSS += `\n${rules.join('\n')}`;
    if (id === 'soft') {
      // 分类色也能在不支持 sibling-index() 的浏览器中应用。
      const node = `.node:where([${classColor}])`;
      next.themeCSS += `\n${node} .label-container, ${node} .label-container path { fill: inherit !important; }`;
    }
  }
  return next;
};
