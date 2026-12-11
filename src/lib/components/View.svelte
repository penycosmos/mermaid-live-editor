<script lang="ts">
  import { PanZoomState } from '$/util/panZoom';
  import { renderAndPlaceDiagram } from '$/util/renderView';
  import {
    getCodeRevision,
    inputState,
    updateCodeStore,
    validatedState,
    waitForValidation
  } from '$/util/state.svelte';
  import { RenderQueue } from '$/util/autoSync';
  import uniqueID from 'lodash-es/uniqueId';
  import type { MermaidConfig } from 'mermaid';
  import { mode } from 'mode-watcher';
  import { onMount, tick } from 'svelte';

  let {
    panZoomState = new PanZoomState(),
    shouldShowGrid = true
  }: { panZoomState?: PanZoomState; shouldShowGrid?: boolean } = $props();
  let container: HTMLDivElement;
  let error = $state(false);
  let diagram: Awaited<ReturnType<typeof renderAndPlaceDiagram>>;
  const queue = new RenderQueue();
  let generation = 0;
  let slow = false;
  const validatedCode = $derived(validatedState.current.code);
  const validatedConfig = $derived(validatedState.current.mermaid);
  const validationError = $derived(validatedState.current.error);

  onMount(() => {
    panZoomState.onPanZoomChange = (pan, zoom) => updateCodeStore({ pan, zoom });
    return () => {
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
    if (!problem && code === checkedCode && mermaid === checkedConfig) {
      const draw = async () => {
        if (!isCurrent()) return;
        const start = performance.now();
        try {
          const scrollParent = container.parentElement?.parentElement;
          const scroll = scrollParent?.scrollTop;
          const next = await renderAndPlaceDiagram({
            code,
            config: JSON.parse(mermaid) as MermaidConfig,
            container,
            isCurrent,
            rough,
            viewId: uniqueID('graph-')
          });
          if (!isCurrent() || !next) return;
          diagram = next;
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
        } finally {
          slow = performance.now() - start > 150;
        }
      };
      queue.schedule(draw, slow ? 1000 : 0);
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
