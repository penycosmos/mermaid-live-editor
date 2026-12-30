import { DIAGRAM_LABELS } from '$/constants';
import { diagramData } from '@mermaid-js/examples';
import tidyTreeLayouts from '@mermaid-js/layout-tidy-tree';
import zenuml from '@mermaid-js/mermaid-zenuml';
import type { MermaidConfig, RenderResult } from 'mermaid';
import mermaid from 'mermaid';
import { silentlySanitizeConfig } from './sanitize';

// ELK ships bundled with mermaid 12 and is registered automatically.
mermaid.registerLayoutLoaders(tidyTreeLayouts);
const init = mermaid.registerExternalDiagrams([zenuml]);

// ELK 回调不携带画布 ID。只有能唯一确定请求时才提前中止，其他情况仍在上屏前检查。
const pending = new Map<string, { isCurrent: () => boolean; config: MermaidConfig }>();
const superseded = new Error('图表已更新');

export function checkLayoutRevision() {
  if (pending.size === 1) {
    for (const { isCurrent, config } of pending.values()) {
      if (!isCurrent()) throw superseded;
      return config;
    }
  }
}

export const render = async (
  config: MermaidConfig,
  code: string,
  id: string,
  isCurrent: () => boolean
): Promise<RenderResult | undefined> => {
  await init;
  if (!isCurrent()) return;
  const renderConfig = silentlySanitizeConfig(config);

  // Should be able to call this multiple times without any issues.
  mermaid.initialize({
    ...renderConfig,
    dompurifyConfig: undefined,
    secure: [...(defaultMermaidConfig.secure ?? []), 'dompurifyConfig'],
    securityLevel: 'strict',
    suppressErrorRendering: true,
    // Apply before label measurement and embed in the SVG, independently of the theme.
    themeCSS: `${renderConfig.themeCSS ?? ''}
      .node .label div { max-width: none !important; width: max-content !important; white-space: nowrap !important; }`
  });
  // 显式传入容器会被 Mermaid 写入默认字体。保留原有继承关系，在 app.css 隐藏测量副本。
  pending.set(id, { isCurrent, config });
  try {
    return await mermaid.render(id, code);
  } catch (error) {
    if (error !== superseded) throw error;
  } finally {
    pending.delete(id);
  }
};

export const detectDiagramType = (code: string, config: MermaidConfig) => {
  try {
    return mermaid.detectType(code, config);
  } catch {
    // 完整绘制会返回具体的语法错误，类型提示仅用于预选主题。
    return undefined;
  }
};

export const parse = (code: string) => mermaid.parse(code);

/**
 * @see https://mermaid.js.org/config/schema-docs/config.html
 */
export const defaultMermaidConfig = mermaid.mermaidAPI.defaultConfig ?? {};

// Detector ids (what `mermaid.parse` reports as diagramType) whose config
// section is named differently. Every other id shares its section's name, and
// ids without a section at all (wardley, zenuml) use the global defaults.
const CONFIG_SECTION_ALIASES: Record<string, string> = {
  classDiagram: 'class',
  'flowchart-elk': 'flowchart',
  'flowchart-v2': 'flowchart',
  railroadAbnf: 'railroad',
  railroadEbnf: 'railroad',
  railroadPeg: 'railroad',
  stateDiagram: 'state',
  xychart: 'xyChart'
};

const themeOfSection = (section: unknown): string | undefined => {
  if (
    section &&
    typeof section === 'object' &&
    'theme' in section &&
    typeof section.theme === 'string'
  )
    return section.theme;
};

const globalDefaultTheme: string = defaultMermaidConfig.theme ?? 'default';

/** Mermaid's own default theme for a diagram type: its config section's, else the global one. */
export const getDefaultTheme = (diagramType: string): string => {
  const key = CONFIG_SECTION_ALIASES[diagramType] ?? diagramType;
  const section = (defaultMermaidConfig as Record<string, unknown>)[key];
  return themeOfSection(section) ?? globalDefaultTheme;
};

/** Dark counterpart of a default theme: redux themes have -dark variants, anything else uses `dark`. */
export const darkVariantOf = (theme: string): string => {
  if (theme.includes('dark')) return theme;
  return theme.startsWith('redux') ? theme.replace('redux', 'redux-dark') : 'dark';
};

// Every theme the editor may set on its own: the global default, each config
// section's default and their dark variants. Anything else is the user's choice.
const defaults = [globalDefaultTheme, ...Object.values(defaultMermaidConfig).map(themeOfSection)];
const managedThemes = new Set(
  defaults.flatMap((theme) => (theme ? [theme, darkVariantOf(theme)] : []))
);

/** Whether the editor may replace this theme (a missing theme counts as managed). */
export const isManagedTheme = (theme: unknown): boolean =>
  theme === undefined || (typeof theme === 'string' && managedThemes.has(theme));

type DiagramDefinition = (typeof diagramData)[number];

export type SampleExample = DiagramDefinition['examples'][number];

const sampleName = (name: string) => name.replace(/ (Diagram|Chart|Graph)/, '');

export const sampleLabels = Object.fromEntries(
  diagramData.map(({ name, id }) => [sampleName(name), DIAGRAM_LABELS[id]])
);

export const getSampleDiagrams = (): Record<string, SampleExample[]> => {
  const samples: Record<string, SampleExample[]> = {};
  for (const { name, examples } of diagramData) {
    if (!name || !examples?.length) continue;
    // The default example comes first, so it is loaded when clicking the
    // diagram name and shown at the top of the example dropdown.
    samples[sampleName(name)] = [...examples].sort(
      (a, b) => Number(b.isDefault ?? false) - Number(a.isDefault ?? false)
    );
  }
  return samples;
};
