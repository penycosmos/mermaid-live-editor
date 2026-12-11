import type { MermaidConfig, RenderResult } from 'mermaid';
import { loadIconFonts } from './iconFonts';
import { render as renderDiagram } from './mermaid';
import { keepDiagramLocal } from './offline';

function readSvg(markup: string) {
  const template = document.createElement('template');
  template.innerHTML = markup;
  const svg = template.content.querySelector('svg');
  if (!svg) throw new Error('未找到图表');
  return svg;
}

function diagramSvg(markup: string, diagramType: string) {
  const svg = readSvg(markup);
  if (diagramType.startsWith('flowchart')) {
    svg.querySelector('style')?.append(`
      svg[aria-roledescription^="flowchart"] .edgeLabel,
      svg[aria-roledescription^="flowchart"] .edgeLabel :is(.labelBkg, span, p, rect) { background: transparent !important; }
      svg[aria-roledescription^="flowchart"] .edgeLabel rect.background { fill: none !important; stroke: none !important; }
    `);
    for (const rect of svg.querySelectorAll('.node > rect.basic.label-container')) {
      if (!Number(rect.getAttribute('rx')) && !Number(rect.getAttribute('ry'))) {
        rect.setAttribute('rx', '12');
        rect.setAttribute('ry', '12');
      }
    }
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
  if (isCurrent()) return renderDiagram(config, code, id);
}

export const renderAndPlaceDiagram = async ({
  code,
  config,
  container,
  rough,
  viewId,
  prepared,
  isCurrent
}: {
  code: string;
  config: MermaidConfig;
  container: HTMLDivElement;
  rough: boolean;
  viewId: string;
  prepared?: RenderResult;
  isCurrent: () => boolean;
}) => {
  if (!isCurrent()) return;
  const result = prepared ?? (await prepareDiagram(code, config, viewId, isCurrent));
  if (!result?.svg || !isCurrent()) return;
  const { svg, bindFunctions, diagramType } = result;
  let graphDiv = diagramSvg(svg, diagramType);
  keepDiagramLocal(graphDiv);
  let copy = () => diagramSvg(svg, diagramType);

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
      const renderer = new Svg2Roughjs(staging);
      renderer.svg = graphDiv;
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
      const markup = sketch.outerHTML;
      copy = () => readSvg(markup);
    } finally {
      staging.remove();
    }
  }
  graphDiv.setAttribute('height', '100%');
  graphDiv.style.maxWidth = '100%';
  container.replaceChildren(graphDiv);
  if (!rough) bindFunctions?.(graphDiv);
  return {
    graphDiv,
    copy,
    rough,
    background: config.themeVariables?.background as string | undefined
  };
};
