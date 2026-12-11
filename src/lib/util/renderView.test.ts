import { expect, it, vi } from 'vitest';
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
