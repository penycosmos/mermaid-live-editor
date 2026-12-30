import { expect, it, vi } from 'vitest';
import * as iconFonts from './iconFonts';
import { render } from './mermaid';
import { renderAndPlaceDiagram } from './renderView';

vi.mock('./mermaid', () => ({
  render: vi.fn(),
  detectDiagramType: () => 'flowchart-v2',
  getDefaultTheme: () => 'redux-color'
}));

it('流程图预览与导出保留判断框锚点、样式和非判断图形，只给未指定圆角的子图补圆角', async () => {
  const svg = `<svg>
    <g class="cluster"><rect/><g class="cluster"><rect/><g class="cluster"><rect rx="7"/></g></g></g>
    <g class="node"><polygon class="label-container" points="85.5,0 171,-85.5 85.5,-171 0,-85.5" transform="translate(-85, 85.5)" style="stroke: red !important"/></g>
    <g class="node"><polygon class="label-container" points="-18,0 150,0 168,-36 0,-36"/></g>
    <path class="flowchart-link" d="M0,-100L0,-89.5"/>
  </svg>`;
  const drawing = await renderAndPlaceDiagram({
    code: 'flowchart LR',
    config: {},
    container: document.createElement('div'),
    isCurrent: () => true,
    prepared: { diagramType: 'flowchart-v2', svg },
    rough: false,
    viewId: 'sample'
  });
  if (!drawing) throw new Error('缺少绘制结果');
  for (const root of [drawing.graphDiv, drawing.copy()]) {
    expect([...root.querySelectorAll('.cluster > rect')].map((r) => r.getAttribute('rx'))).toEqual([
      '12',
      '12',
      '7'
    ]);
    const decision = root.querySelector<SVGPolygonElement>('.node > polygon');
    if (!decision) throw new Error('缺少圆角判断框');
    expect(decision.matches('.node rect')).toBe(false);
    expect(decision.matches('.node polygon')).toBe(true);
    expect(decision.getAttribute('transform')).toBe('translate(-85, 85.5)');
    expect(decision.style.stroke).toBe('red');
    const points = decision.getAttribute('points')?.split(' ') ?? [];
    expect(points.length).toBeGreaterThan(4);
    expect(points).toEqual(expect.arrayContaining(['85.5,0', '171,-85.5', '85.5,-171', '0,-85.5']));
    expect(root.querySelectorAll('polygon')[1]?.getAttribute('points')).toBe(
      '-18,0 150,0 168,-36 0,-36'
    );
    expect(root.querySelector('.flowchart-link')?.getAttribute('d')).toBe('M0,-100L0,-89.5');
  }
});

it('绘制途中被替换的版本不能写入画布', async () => {
  const result = Promise.withResolvers<Awaited<ReturnType<typeof render>>>();
  vi.mocked(render).mockReturnValueOnce(result.promise);
  const container = document.createElement('div');
  container.textContent = '上一次预览';
  let current = true;
  const drawing = renderAndPlaceDiagram({
    code: 'flowchart TD\n A --> B',
    config: {},
    container,
    isCurrent: () => current,
    rough: false,
    viewId: 'graph-1'
  });
  await vi.waitFor(() => expect(render).toHaveBeenCalledOnce());
  current = false;
  result.resolve({ diagramType: 'flowchart', svg: '<svg id="graph-1"></svg>' });
  expect(await drawing).toBeUndefined();
  expect(container.textContent).toBe('上一次预览');
});

it('已校验的绘制结果直接上屏', async () => {
  const calls = vi.mocked(render).mock.calls.length;
  const container = document.createElement('div');
  await renderAndPlaceDiagram({
    code: 'flowchart TD\n A --> B',
    config: {},
    container,
    isCurrent: () => true,
    prepared: { diagramType: 'flowchart', svg: '<svg id="prepared"></svg>' },
    rough: false,
    viewId: 'unused'
  });
  expect(container.querySelector('#prepared')).toBeTruthy();
  expect(render).toHaveBeenCalledTimes(calls);
});

it('等待字体期间切换文档会跳过旧图的排版', async () => {
  const fonts = Promise.withResolvers<undefined>();
  vi.spyOn(iconFonts, 'loadIconFonts').mockReturnValueOnce(fonts.promise);
  const calls = vi.mocked(render).mock.calls.length;
  let current = true;
  const pending = renderAndPlaceDiagram({
    code: 'flowchart TD\n A[fa:fa-car]',
    config: {},
    container: document.createElement('div'),
    isCurrent: () => current,
    rough: false,
    viewId: '旧图'
  });
  current = false;
  fonts.resolve(undefined);
  expect(await pending).toBeUndefined();
  expect(render).toHaveBeenCalledTimes(calls);
  vi.restoreAllMocks();
});
