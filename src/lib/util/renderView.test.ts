import { expect, it, vi } from 'vitest';
import * as iconFonts from './iconFonts';
import { render } from './mermaid';
import { renderAndPlaceDiagram } from './renderView';

vi.mock('./mermaid', () => ({ render: vi.fn() }));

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
