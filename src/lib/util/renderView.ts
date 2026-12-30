import type { MermaidConfig, RenderResult } from 'mermaid';
import { groupFlowchartColors } from './diagramThemes';
import { flowchartLabels } from './flowchartLabel';
import { clearFlowchartTitles, flowchartLayout } from './flowchartLayout';
import { loadIconFonts } from './iconFonts';
import { detectDiagramType, render as renderDiagram } from './mermaid';
import { keepDiagramLocal } from './offline';

function readSvg(markup: string) {
  const template = document.createElement('template');
  template.innerHTML = markup;
  const svg = template.content.querySelector('svg');
  if (!svg) throw new Error('未找到图表');
  return svg;
}

const cornerRadius = 12;

function roundFlowchartShapes(svg: SVGSVGElement) {
  for (const rect of svg.querySelectorAll('.node > rect.basic.label-container, .cluster > rect')) {
    if (!Number(rect.getAttribute('rx')) && !Number(rect.getAttribute('ry'))) {
      rect.setAttribute('rx', String(cornerRadius));
      rect.setAttribute('ry', String(cornerRadius));
    }
  }
  // Mermaid's decision polygon starts at the bottom and is translated into place.
  // Check all four vertices to exclude slanted input/output and trapezoid nodes.
  for (const polygon of svg.querySelectorAll('.node > polygon.label-container')) {
    const points = polygon
      .getAttribute('points')
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);
    if (!points || points.length !== 8) continue;
    const [half] = points;
    const diamond = [half, 0, 2 * half, -half, half, -2 * half, 0, -half];
    if (!(half > 0) || !points.every((point, i) => point === diamond[i])) continue;

    // Sample the four arcs on the original polygon so themeCSS selectors keep
    // matching. Keep each tip fixed and the diagonal offset below the arrow margin.
    const radius = Math.min(cornerRadius / 2, half / 2);
    const rounded: string[] = [];
    for (const [dx, dy] of [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0]
    ]) {
      for (let i = -6; i <= 6; i++) {
        const angle = (i * Math.PI) / 24;
        const along = radius * Math.sin(angle);
        const out = half - radius + radius * Math.cos(angle);
        const x = half + out * dx + along * dy;
        const y = -half + out * dy - along * dx;
        rounded.push(`${+x.toFixed(3)},${+y.toFixed(3)}`);
      }
    }
    polygon.setAttribute('points', rounded.join(' '));
  }
}

function diagramSvg(markup: string, diagramType: string) {
  const svg = readSvg(markup);
  if (diagramType.startsWith('flowchart')) {
    clearFlowchartTitles(svg);
    groupFlowchartColors(svg);
    svg.querySelector('style')?.append(`
      svg[aria-roledescription^="flowchart"] .edgeLabel,
      svg[aria-roledescription^="flowchart"] .edgeLabel :is(.labelBkg, span, p, rect) { background: transparent !important; }
      svg[aria-roledescription^="flowchart"] .edgeLabel rect.background { fill: none !important; stroke: none !important; }
    `);
    // 节点标签沿用 Mermaid 测量好的画幅，手绘转换后也保留这份排版。
    for (const label of svg.querySelectorAll<HTMLElement>('g.node .label foreignObject > div')) {
      const width = Number(label.parentElement?.getAttribute('width'));
      if (!(width > 0)) continue;
      label.style.setProperty('width', `${width}px`, 'important');
      label.style.setProperty('max-width', 'none', 'important');
      // 手绘转换只复制 foreignObject，不保留外层 g 的节点 ID。
      const id = label.closest('g.node')?.id.match(/-flowchart-([\w-]+)-\d+$/)?.[1];
      if (id) label.parentElement?.setAttribute('data-editor-node', id);
    }
    roundFlowchartShapes(svg);
  }
  return svg;
}

export async function prepareDiagram(
  code: string,
  config: MermaidConfig,
  id: string,
  isCurrent: () => boolean
) {
  await loadIconFonts(code);
  if (!isCurrent()) return;
  const start = performance.now();
  const appearance = detectDiagramType(code, config)?.startsWith('flowchart')
    ? flowchartLayout(config, code)
    : config;
  const result = await renderDiagram(appearance, code, id, isCurrent);
  // 大图的序列化已经占用一帧时，先处理等待中的输入，再解析、清理和挂载 SVG。
  if (result && performance.now() - start > 16 && isCurrent()) {
    await yieldToInput();
  }
  if (isCurrent()) return result;
}

const yieldToInput = () =>
  globalThis.scheduler?.yield?.() ?? new Promise<void>((resolve) => setTimeout(resolve, 0));

function normalizeSketchPaints(svg: SVGSVGElement) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return;

  const colors = new Map<string, { rgb: string; alpha: number }>();
  const updates: (() => void)[] = [];
  for (const element of svg.querySelectorAll<SVGElement>(
    'path, rect, circle, ellipse, line, polygon, polyline, stop'
  )) {
    const style = getComputedStyle(element);
    for (const property of element.localName === 'stop' ? ['stop-color'] : ['fill', 'stroke']) {
      const color = style.getPropertyValue(property);
      // 手绘库无法识别 color-mix() 计算后的 color(srgb …) 等颜色。
      if (!/^(?:color|oklab|oklch|lab|lch)\(/.test(color)) continue;
      let converted = colors.get(color);
      if (!converted) {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [r, g, b, opacity] = context.getImageData(0, 0, 1, 1).data;
        converted = { rgb: `rgb(${r}, ${g}, ${b})`, alpha: opacity / 255 };
        colors.set(color, converted);
      }
      const { rgb, alpha } = converted;
      const opacity = style.getPropertyValue(`${property}-opacity`);
      updates.push(() => {
        if (property === 'stop-color') {
          element.setAttribute(property, rgb);
        } else {
          element.style.setProperty(property, rgb, 'important');
          if (alpha < 1) {
            element.style.setProperty(
              `${property}-opacity`,
              String(Number(opacity || '1') * alpha),
              'important'
            );
          }
        }
      });
    }
  }
  updates.forEach((update) => update());
}

function keepSketchLabelsReadable(svg: SVGSVGElement, background: string) {
  // 留出字形周围的空隙，避免排线和连线穿过文字。
  const labels = ':is(g.node, g.edgeLabel, .cluster-label)';
  for (const label of svg.querySelectorAll<HTMLElement>(`${labels} foreignObject > div`)) {
    label.style.webkitTextStroke = `3px ${background}`;
    label.style.paintOrder = 'stroke fill';
  }
  for (const label of svg.querySelectorAll<SVGTextElement>(`${labels} text`)) {
    label.style.stroke = background;
    label.style.strokeWidth = '3px';
    label.style.strokeLinejoin = 'round';
    label.style.paintOrder = 'stroke fill';
  }
}

function useOpenArrowheads(svg: SVGSVGElement) {
  // 两条长 10 的边在箭尖相交，夹角为 60°。
  const tipX = 1 + 5 * Math.sqrt(3);
  const arrowMarker =
    /-(?:(?:point|barb|dependency|openArrow)(?:Start|End)|arrowhead|arrowend|filled-head)(?:-margin)?(?:_|$)/;
  const paints = new Map<SVGMarkerElement, string>();
  for (const marker of svg.querySelectorAll('marker')) {
    if (!arrowMarker.test(marker.id)) continue;
    const shape = marker.firstElementChild;
    if (!shape) continue;
    const { fill, stroke } = getComputedStyle(shape);
    paints.set(marker, fill === 'none' ? stroke : fill);
  }
  // 统一读完样式再替换箭头，避免每个 marker 都触发一次样式重算。
  for (const [marker, color] of paints) {
    const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    arrow.setAttribute('d', `M 1 1 L ${tipX} 6 L 1 11`);
    arrow.style.setProperty('fill', 'none', 'important');
    arrow.style.setProperty('stroke', color, 'important');
    arrow.style.strokeWidth = '1.4';
    marker.replaceChildren(arrow);
    marker.removeAttribute('viewBox');
    marker.setAttribute('refX', String(tipX));
    marker.setAttribute('refY', '6');
    marker.setAttribute('markerWidth', '12');
    marker.setAttribute('markerHeight', '12');
    marker.setAttribute('markerUnits', 'userSpaceOnUse');
    marker.setAttribute('orient', 'auto-start-reverse');
  }
  return [...paints.keys()];
}

export const renderAndPlaceDiagram = async (options: {
  code: string;
  config: MermaidConfig;
  container: HTMLDivElement;
  rough: boolean;
  viewId: string;
  prepared?: RenderResult;
  isCurrent: () => boolean;
}) => {
  const { code, config, container, rough, viewId, prepared, isCurrent } = options;
  if (!isCurrent()) return;
  const result = prepared ?? (await prepareDiagram(code, config, viewId, isCurrent));
  if (!result?.svg || !isCurrent()) return;
  const { svg, bindFunctions, diagramType } = result;
  const background = config.themeVariables?.background as string | undefined;
  const started = performance.now();
  let graphDiv = diagramSvg(svg, diagramType);
  keepDiagramLocal(graphDiv);
  let sketchMarkup: string | undefined;

  if (rough) {
    const { Svg2Roughjs } = await import('svg2roughjs');
    if (!isCurrent()) return;
    // 手绘转换需要浏览器测量文字，先在屏幕外完成，再一次替换画布。
    const staging = document.createElement('div');
    staging.style.cssText =
      'position:absolute;left:-200vw;top:0;width:100%;height:100%;pointer-events:none';
    staging.inert = true;
    staging.append(graphDiv);
    container.append(staging);
    try {
      useOpenArrowheads(graphDiv);
      normalizeSketchPaints(graphDiv);
      if (diagramType.startsWith('flowchart')) {
        // 圆形端点保留外轮廓，避免小圆被排线漏掉。
        for (const circle of graphDiv.querySelectorAll<SVGCircleElement>(
          'marker > circle.arrowMarkerPath'
        )) {
          const { fill, strokeWidth } = getComputedStyle(circle);
          if (fill !== 'none' && strokeWidth === '0px') circle.style.strokeWidth = '1px';
        }
        let canvasColor = background;
        for (
          let surface: HTMLElement | null = container;
          !canvasColor && surface;
          surface = surface.parentElement
        ) {
          const color = getComputedStyle(surface).backgroundColor;
          if (color !== 'rgba(0, 0, 0, 0)') canvasColor = color;
        }
        if (canvasColor) keepSketchLabelsReadable(graphDiv, canvasColor);
      }
      const renderer = new Svg2Roughjs(staging);
      renderer.fontFamily = null;
      renderer.randomize = false;
      renderer.roughConfig = {
        disableMultiStrokeFill: true,
        fillWeight: 2.8,
        hachureAngle: -55,
        hachureGap: 5,
        preserveVertices: true
      };
      renderer.svg = graphDiv;
      if (performance.now() - started > 16) {
        await yieldToInput();
        if (!isCurrent()) return;
      }
      const sketch = await renderer.sketch();
      if (!isCurrent()) return;
      if (!(sketch instanceof SVGSVGElement)) throw new Error('未生成手绘图');
      sketch.setAttribute(
        'viewBox',
        `0 0 ${sketch.getAttribute('width')} ${sketch.getAttribute('height')}`
      );
      sketch.setAttribute('id', 'graph-div');
      sketch.setAttribute('width', '100%');
      graphDiv = sketch;
      // 手绘路径含随机值，导出沿用这次生成的笔迹。
      sketchMarkup = sketch.outerHTML;
    } finally {
      staging.remove();
    }
  }
  graphDiv.setAttribute('height', '100%');
  graphDiv.style.maxWidth = '100%';
  const labels = flowchartLabels(graphDiv);
  container.replaceChildren(graphDiv);
  const arrowheads = rough ? [] : useOpenArrowheads(graphDiv);
  if (!rough) bindFunctions?.(graphDiv);
  const copy = () => {
    if (sketchMarkup) return labels.copy(readSvg(sketchMarkup));
    const original = diagramSvg(svg, diagramType);
    for (const marker of arrowheads) {
      original.getElementById(marker.id)?.replaceWith(marker.cloneNode(true));
    }
    return labels.copy(original);
  };
  return {
    background,
    copy,
    diagramType,
    graphDiv,
    prepareLabel: diagramType === 'flowchart-v2' ? labels.prepare : undefined,
    rough
  };
};
