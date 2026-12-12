<script lang="ts">
  import { PanZoomState } from '$/util/panZoom';
  import { prepareDiagram, renderAndPlaceDiagram } from '$/util/renderView';
  import {
    attachPreviewValidator,
    getCodeRevision,
    inputState,
    reportPreviewTime,
    updateCodeStore,
    validatedState,
    waitForValidation
  } from '$/util/state.svelte';
  import { RenderQueue } from '$/util/autoSync';
  import uniqueID from 'lodash-es/uniqueId';
  import type { MermaidConfig, RenderResult } from 'mermaid';
  import { mode } from 'mode-watcher';
  import { onMount, tick } from 'svelte';

  let {
    panZoomState = new PanZoomState(),
    shouldShowGrid = true,
    onFrame
  }: { panZoomState?: PanZoomState; shouldShowGrid?: boolean; onFrame?: () => void } = $props();
  let container: HTMLDivElement;
  let background = $state<string>();
  let error = $state(false);
  let diagram: Awaited<ReturnType<typeof renderAndPlaceDiagram>>;
  const queue = new RenderQueue();
  let generation = 0;
  let prepared:
    { code: string; config: string; sourceConfig: string; result: RenderResult } | undefined;
  const hasDiagramType = $derived(!!validatedState.current.diagramType);
  const validatedCode = $derived(validatedState.current.code);
  const validatedConfig = $derived(validatedState.current.mermaid);
  const validationError = $derived(validatedState.current.error);

  onMount(() => {
    const detach = attachPreviewValidator(async (code, config, sourceConfig) => {
      const key = JSON.stringify(config);
      // 自动主题写回配置时复用同一份绘制结果。
      if (prepared?.code === code && prepared.config === key) {
        prepared.sourceConfig = sourceConfig;
        return prepared.result.diagramType;
      }
      prepared = undefined;
      const current = () =>
        container?.isConnected && code === inputState.code && sourceConfig === inputState.mermaid;
      const started = performance.now();
      const result = await prepareDiagram(code, config, uniqueID('graph-'), current);
      if (!result) return;
      reportPreviewTime(performance.now() - started);
      if (current()) prepared = { code, config: key, sourceConfig, result };
      return result.diagramType;
    });
    panZoomState.onPanZoomChange = (pan, zoom) => {
      if (inputState.zoom === zoom && inputState.pan?.x === pan.x && inputState.pan.y === pan.y)
        return;
      onFrame?.();
      updateCodeStore({ pan, zoom }, panZoomState.isWheelZooming);
    };
    return () => {
      detach();
      prepared = undefined;
      panZoomState.destroy();
      panZoomState.onPanZoomChange = undefined;
    };
  });

  $effect(() => {
    const revision = getCodeRevision();
    const { code, mermaid, rough, panZoom } = inputState;
    const checkedCode = validatedCode;
    const checkedConfig = validatedConfig;
    const problem = validationError;
    const id = ++generation;
    const isCurrent = () =>
      id === generation &&
      container?.isConnected &&
      revision === getCodeRevision() &&
      mermaid === inputState.mermaid &&
      rough === inputState.rough &&
      panZoom === inputState.panZoom;
    panZoomState.cancelPendingChanges();
    diagram = undefined;
    error = !!problem;
    if (hasDiagramType && !problem && code === checkedCode && mermaid === checkedConfig) {
      const draw = async () => {
        if (!isCurrent()) return;
        const result =
          prepared?.code === code && prepared.sourceConfig === mermaid
            ? prepared.result
            : undefined;
        prepared = undefined;
        try {
          const scrollParent = container.parentElement?.parentElement;
          const scroll = scrollParent?.scrollTop;
          const next = await renderAndPlaceDiagram({
            code,
            config: JSON.parse(mermaid) as MermaidConfig,
            container,
            isCurrent,
            prepared: result,
            rough,
            viewId: uniqueID('graph-')
          });
          if (!isCurrent() || !next) return;
          diagram = next;
          onFrame?.();
          background = next.background;
          if (panZoom) {
            try {
              panZoomState.updateElement(next.graphDiv, inputState);
            } catch (cause) {
              console.error('画布缩放初始化失败', cause);
            }
          } else panZoomState.destroy();
          if (scrollParent && scroll) scrollParent.scrollTop = scroll;
        } catch (cause) {
          if (isCurrent()) {
            error = true;
            console.error('图表绘制失败', cause);
          }
        }
      };
      queue.schedule(draw);
    }
    return () => {
      generation++;
      queue.cancel();
    };
  });

  export async function getExportDiagram() {
    let version;
    do {
      await waitForValidation();
      await tick();
      version = generation;
      await queue.flush();
    } while (version !== generation || waitForValidation());
    if (!diagram?.graphDiv.isConnected || error) throw new Error('当前图表尚未成功绘制');
    return diagram;
  }
</script>

<div
  id="view"
  style:background-color={background}
  class={['h-full w-full', shouldShowGrid && `grid-bg-${mode.current}`, error && 'opacity-50']}>
  <div id="container" bind:this={container} class="h-full overflow-auto"></div>
</div>

<style>
  .grid-bg-light {
    background-size: 30px 30px;
    background-image: radial-gradient(circle, #e4e4e48c 2px, #0000 2px);
  }

  .grid-bg-dark {
    background-size: 30px 30px;
    background-image: radial-gradient(circle, #46464646 2px, #0000 2px);
  }
</style>
