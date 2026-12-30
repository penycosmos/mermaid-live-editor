import type { MermaidConfig } from 'mermaid';
import { flowchartOutlines } from './diagramThemes';

// Only the render copy carries this flag. It does not enter Mermaid's JSON configuration.
export const automaticFlowchart = Symbol('automatic flowchart layout');

export function flowchartLayout(config: MermaidConfig, code: string): MermaidConfig {
  const result = { ...flowchartOutlines(config, code) };
  const directives = code.match(/^---[ \t]*\r?\n[\s\S]*?^---|%%\{[\s\S]*?\}%%/gm)?.join('\n') ?? '';
  // ELK's balanced placement averages four arrangements. Let network simplex
  // align chains while the router still owns all ports, obstacles and bends.
  const elk = config.elk;
  if (
    !elk?.preset &&
    !elk?.nodePlacementStrategy &&
    !elk?.nodePlacementAlignment &&
    !/\b(?:preset|nodePlacementStrategy|nodePlacementAlignment)['"]?\s*:/.test(directives)
  ) {
    result.elk = { ...elk, nodePlacementStrategy: 'NETWORK_SIMPLEX' };
    Object.defineProperty(result, automaticFlowchart, { value: true });
  }
  if (
    result.themeVariables?.dropShadow === undefined &&
    !/\bdropShadow['"]?\s*:/.test(directives)
  ) {
    result.themeVariables = { ...result.themeVariables, dropShadow: 'none' };
  }
  return result;
}

interface Point {
  x: number;
  y: number;
}

// Mermaid encodes the router's original vertices before drawing rounded turns
// and crossing arcs. Read these instead of guessing coordinates from path d.
function verticalRuns(root: Element) {
  const runs: { x: number; top: number; bottom: number }[] = [];
  for (const path of root.querySelectorAll(
    ':scope > .edgePaths > path.flowchart-link[data-points]'
  )) {
    try {
      const points: Point[] = JSON.parse(atob(path.getAttribute('data-points') ?? ''));
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i];
        if (a.x === b.x && a.y !== b.y) {
          runs.push({ x: a.x, top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) });
        }
      }
    } catch {
      // Other renderers may omit or encode their routing metadata differently.
      return [];
    }
  }
  return runs.sort((a, b) => a.x - b.x);
}

/** Keep centered subgraph titles unless an incoming line runs through the text. */
export function clearFlowchartTitles(svg: SVGSVGElement) {
  for (const root of svg.querySelectorAll('g.root')) clearTitlesInRoot(root);
}

function clearTitlesInRoot(root: Element) {
  const labels = root.querySelectorAll(':scope > .clusters > g.cluster > g.cluster-label');
  if (!labels.length) return;
  const runs = verticalRuns(root);
  for (const label of labels) {
    const frame = label.parentElement?.querySelector(':scope > rect');
    const origin = /^translate\(([-.\d]+)[, ]+([-.\d]+)\)$/.exec(
      label.getAttribute('transform') ?? ''
    );
    if (!frame || !origin) continue;
    const x = Number(origin[1]),
      y = Number(origin[2]);
    const left = Number(frame.getAttribute('x')),
      right = left + Number(frame.getAttribute('width'));
    const text = label.querySelector('foreignObject');
    // SVG text has no width attribute. Mermaid centers both label variants.
    const width = Number(text?.getAttribute('width')) || left + right - 2 * x;
    // SVG text is detached during layout and export. Reserve one default
    // Mermaid line (16px × 1.5) for each rendered row when HTML is disabled.
    const height =
      Number(text?.getAttribute('height')) ||
      Math.max(1, label.querySelectorAll('text > tspan.row').length) * 24;
    const crossings = runs.filter(
      (run) => run.top <= y + height && run.bottom >= y && run.x > left && run.x < right
    );
    if (!(width > 0) || !crossings.some((run) => run.x >= x && run.x <= x + width)) continue;

    const gap = 8;
    let start = left + gap;
    let nearest: number | undefined;
    for (const end of [...crossings.map((run) => run.x), right]) {
      if (end - gap - start >= width) {
        const candidate = Math.max(start, Math.min(x, end - gap - width));
        if (nearest === undefined || Math.abs(candidate - x) < Math.abs(nearest - x))
          nearest = candidate;
      }
      start = end + gap;
    }
    if (nearest !== undefined) label.setAttribute('transform', `translate(${nearest}, ${y})`);
  }
}
