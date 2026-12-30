import type { ElkNode } from 'elkjs/lib/elk-api.js';
import mermaid from 'mermaid';
import { expect, it, vi } from 'vitest';
import Layout, { prioritizeStraightEdges } from './elk';
import { flowchartLayout } from './flowchartLayout';
import { prepareDiagram, renderAndPlaceDiagram } from './renderView';

it('defaults to compact ELK placement and removes default Neo shadows without persisting either', () => {
  const config = { elk: { mergeEdges: true }, themeVariables: { nodeBorder: '#a00' } };
  expect(flowchartLayout(config, 'flowchart TD')).toEqual({
    elk: { mergeEdges: true, nodePlacementStrategy: 'NETWORK_SIMPLEX' },
    themeVariables: { nodeBorder: '#a00', dropShadow: 'none' }
  });
  expect(config.elk).not.toHaveProperty('nodePlacementStrategy');
  expect(config.themeVariables).not.toHaveProperty('dropShadow');
});

it('preserves explicit presets, placement and shadows, including authored overrides', () => {
  const themeVariables = { dropShadow: 'drop-shadow(1px 1px 2px red)' };
  for (const elk of [
    { preset: 'legacy' },
    { nodePlacementStrategy: 'SIMPLE' },
    { nodePlacementAlignment: 'LEFTUP' }
  ] as const) {
    expect(flowchartLayout({ elk, themeVariables }, 'flowchart TD')).toMatchObject({
      themeVariables
    });
    expect(flowchartLayout({ elk }, 'flowchart TD').elk).toEqual(elk);
  }
  for (const code of [
    '---\nconfig:\n  elk:\n    preset: legacy\n  themeVariables:\n    dropShadow: none\n---\nflowchart TD',
    '%%{init: {"elk":{"nodePlacementAlignment":"NONE"},"themeVariables":{"dropShadow":"none"}}}%%\nflowchart TD'
  ]) {
    const config = flowchartLayout({}, code);
    expect(config.elk).toBeUndefined();
    expect(config.themeVariables).not.toHaveProperty('dropShadow');
  }
});

it('moves only obstructed group titles to the closest free slot, preserving all edges and copies', async () => {
  const path = (x: number) =>
    `<path class="flowchart-link" data-points="${btoa(
      JSON.stringify([
        { x, y: 0 },
        { x, y: 100 }
      ])
    )}" d="M${x},0L${x},100"/>`;
  const title = (y: number, width: number) =>
    `<g class="cluster"><rect x="0" width="200"/><g class="cluster-label" transform="translate(${100 - width / 2}, ${y})"><foreignObject width="${width}" height="20"/></g></g>`;
  const svg = `<svg><g class="root"><g class="edgePaths">${path(120)}${path(45)}</g><g class="clusters">${title(10, 50)}${title(160, 50)}${title(60, 120)}</g></g></svg>`;
  const drawing = await renderAndPlaceDiagram({
    code: 'flowchart TD',
    config: {},
    container: document.createElement('div'),
    isCurrent: () => true,
    prepared: { diagramType: 'flowchart-v2', svg },
    rough: false,
    viewId: 'test'
  });
  if (!drawing) throw new Error('没有绘制结果');
  for (const root of [drawing.graphDiv, drawing.copy()]) {
    expect(
      [...root.querySelectorAll('.cluster-label')].map((label) => label.getAttribute('transform'))
    ).toEqual(['translate(62, 10)', 'translate(75, 160)', 'translate(40, 60)']);
    expect([...root.querySelectorAll('path')].map((path) => path.getAttribute('d'))).toEqual([
      'M120,0L120,100',
      'M45,0L45,100'
    ]);
  }
});

it.each([true, false])(
  'keeps the title clear in preview and export with htmlLabels=%s',
  async (htmlLabels) => {
    const label = htmlLabels
      ? '<foreignObject width="50" height="20" />'
      : '<text><tspan class="row">Group</tspan></text>';
    const points = btoa(
      JSON.stringify([
        { x: 100, y: 20 },
        { x: 100, y: 90 }
      ])
    );
    const svg = `<svg><g class="root"><g class="edgePaths"><path class="flowchart-link" data-points="${points}"/></g><g class="clusters"><g class="cluster"><rect x="0" width="200"/><g class="cluster-label" transform="translate(75, 10)">${label}</g></g></g></g></svg>`;
    const drawing = await renderAndPlaceDiagram({
      code: 'flowchart TD',
      config: { htmlLabels },
      container: document.createElement('div'),
      isCurrent: () => true,
      prepared: { diagramType: 'flowchart-v2', svg },
      rough: false,
      viewId: 'test'
    });
    if (!drawing) throw new Error('没有绘制结果');
    for (const root of [drawing.graphDiv, drawing.copy()]) {
      expect(root.querySelector('.cluster-label')?.getAttribute('transform')).toBe(
        'translate(42, 10)'
      );
    }
  }
);

it('aligns unequal branches through ELK instead of dragging individual path endpoints', async () => {
  const { default: Elk } = await import('elkjs/lib/elk.bundled');
  const graph = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'elk.layered',
      'elk.direction': 'DOWN',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX'
    },
    children: [120, 160, 100, 140, 80, 120, 160].map((width, index) => ({
      id: String(index),
      width,
      height: 40
    })),
    edges: ['01', '02', '03', '14', '35', '26'].map((id) => ({
      id,
      sources: [id[0]],
      targets: [id[1]]
    }))
  };
  prioritizeStraightEdges(graph);
  const result: ElkNode = await new Elk().layout(graph);
  const center = (id: string) => {
    const node = result.children?.find((n) => n.id === id);
    if (node?.x === undefined || !node.width) throw new Error('Missing node ' + id);
    return node.x + node.width / 2;
  };
  for (const id of ['14', '35', '26']) {
    const section = result.edges?.find((e) => e.id === id)?.sections?.[0];
    if (!section) throw new Error('Missing edge ' + id);
    expect(section.startPoint.x).toBe(center(id[0]));
    expect(section.endPoint.x).toBe(section.startPoint.x);
    expect(section.endPoint.x).toBe(center(id[1]));
    expect(section.bendPoints ?? []).toEqual([]);
  }
});

it('leaves explicit settings, labels and loops under router control', () => {
  const edges = [
    {
      id: 'ab',
      sources: ['a'],
      targets: ['b'],
      layoutOptions: { 'elk.layered.priority.straightness': '1' }
    },
    { id: 'bc', sources: ['b'], targets: ['c'], labels: [{ text: 'callback' }] },
    { id: 'cc', sources: ['c'], targets: ['c'] },
    { id: 'de', sources: ['d'], targets: ['e'] }
  ];
  const graph = {
    id: 'root',
    edges,
    layoutOptions: {
      'elk.algorithm': 'elk.layered',
      'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF'
    }
  };
  const original = structuredClone(edges);
  prioritizeStraightEdges(graph);
  expect(edges).toEqual(original);
  graph.layoutOptions['elk.layered.nodePlacement.strategy'] = 'NETWORK_SIMPLEX';
  prioritizeStraightEdges(graph);
  expect(edges.slice(0, 3)).toEqual(original.slice(0, 3));
  expect(edges[3].layoutOptions).toBeDefined();
});

it('opts in only during automatic flowchart placement, even when graph options are identical', async () => {
  const flow = 'flowchart TD\n A --> B';
  const runs: boolean[] = [];
  const render = vi.spyOn(mermaid, 'render').mockImplementation(async () => {
    const graph: ElkNode = {
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'elk.layered',
        'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX'
      },
      children: ['a', 'b'].map((id) => ({ id, width: 80, height: 40 })),
      edges: [{ id: 'ab', sources: ['a'], targets: ['b'] }]
    };
    await new Layout().layout(graph);
    runs.push(Boolean(graph.edges?.[0].layoutOptions));
    return { diagramType: 'flowchart', svg: '<svg/>' };
  });
  try {
    for (const [code, config] of [
      [flow, {}],
      [flow, { elk: { preset: 'modelOrder' } }],
      [flow, { elk: { preset: 'depthFirst' } }],
      [flow, { elk: { nodePlacementStrategy: 'NETWORK_SIMPLEX' } }],
      [flow, { elk: { straightenEdges: false } }],
      ['classDiagram\n A --> B', { elk: { nodePlacementStrategy: 'NETWORK_SIMPLEX' } }],
      [flow, {}]
    ] as const)
      await prepareDiagram(code, config, 'root', () => true);
    expect(runs).toEqual([true, false, false, false, false, false, true]);
  } finally {
    render.mockRestore();
  }
});
