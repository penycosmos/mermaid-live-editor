import Elk, { type ElkNode } from 'elkjs/lib/elk-api.js';
import workerUrl from 'elkjs/lib/elk-worker.min.js?url';
import mermaid from 'mermaid';
import { automaticFlowchart } from './flowchartLayout';
import { checkLayoutRevision } from './mermaid';

// Mermaid 每次绘图都会创建一个 ELK 实例。共享一个本地 Worker，保留已加载的布局算法。
function startWorker() {
  const worker = new Worker(workerUrl, { name: 'mermaid-layout' });
  return { worker, engine: new Elk({ workerFactory: () => worker }) };
}
let background: ReturnType<typeof startWorker> | undefined;
let unavailable = false;

// Mermaid 的相交点、曲线等绘制回调不能跨线程传递。保留原对象供后续绘制使用。
function withoutCallbacks<T extends object>(item: T): T {
  return Object.fromEntries(
    Object.entries(item).filter(([, value]) => typeof value !== 'function')
  ) as T;
}

function layoutData(node: ElkNode): ElkNode {
  const copy = withoutCallbacks(node);
  if (node.children) copy.children = node.children.map(layoutData);
  if (node.edges) copy.edges = node.edges.map(withoutCallbacks);
  return copy;
}

async function layout(graph: ElkNode) {
  if (!unavailable) {
    try {
      const { worker, engine } = (background ??= startWorker());
      const failure = Promise.withResolvers<never>();
      worker.addEventListener('error', failure.reject);
      worker.addEventListener('messageerror', failure.reject);
      try {
        return await Promise.race([engine.layout(layoutData(graph)), failure.promise]);
      } finally {
        worker.removeEventListener('error', failure.reject);
        worker.removeEventListener('messageerror', failure.reject);
      }
    } catch (cause) {
      // 图表本身的布局错误直接交给 Mermaid，不重复执行或关闭后续图表的后台布局。
      if (background && !(cause instanceof Event) && !(cause instanceof DOMException)) throw cause;
      background?.worker.terminate();
      background = undefined;
      unavailable = true;
      console.warn('后台布局不可用，改用本地主线程布局', cause);
    }
  }
  const { default: BundledElk } = await import('elkjs/lib/elk.bundled');
  return new BundledElk().layout(graph);
}

// Let ELK choose positions and route around obstacles. Moving SVG paths after
// layout would disconnect their ports, labels and crossing markers.
export function prioritizeStraightEdges(graph: ElkNode) {
  if (
    graph.layoutOptions?.['elk.algorithm'] !== 'elk.layered' ||
    graph.layoutOptions['elk.layered.nodePlacement.strategy'] !== 'NETWORK_SIMPLEX' ||
    !graph.edges
  )
    return;

  const incoming = new Map<string, number>();
  const outgoing = new Map<string, number>();
  for (const { sources, targets } of graph.edges) {
    for (const id of sources) outgoing.set(id, (outgoing.get(id) ?? 0) + 1);
    for (const id of targets) incoming.set(id, (incoming.get(id) ?? 0) + 1);
  }
  for (const edge of graph.edges) {
    const { sources, targets } = edge;
    if (
      sources.length !== 1 ||
      targets.length !== 1 ||
      sources[0] === targets[0] ||
      edge.labels?.some((label) => label.text) ||
      edge.layoutOptions
    )
      continue;
    // A chain should outweigh both arms of a fork. Leave crowded ports and
    // labeled edges at ELK's default, so they retain room for routing.
    const degree = (outgoing.get(sources[0]) ?? 1) + (incoming.get(targets[0]) ?? 1);
    if (degree <= 3) {
      edge.layoutOptions = { 'elk.layered.priority.straightness': degree === 2 ? '12' : '3' };
    }
  }
}

export default class Layout {
  async layout(graph: ElkNode) {
    const config = checkLayoutRevision();
    if (
      config &&
      automaticFlowchart in config &&
      mermaid.mermaidAPI.getConfig().elk?.straightenEdges !== false
    )
      prioritizeStraightEdges(graph);
    const result = await layout(graph);
    // 计算期间可能已继续输入，此时跳过整张旧图的路径绘制、序列化和清理。
    checkLayoutRevision();
    return result;
  }
}
