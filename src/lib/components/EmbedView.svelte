<script lang="ts">
  import { RenderQueue } from '$/util/autoSync';
  import { TID } from '$/constants';
  import type { PanZoomState } from '$/util/panZoom';
  import { renderAndPlaceDiagram } from '$/util/renderView';
  import uniqueID from 'lodash-es/uniqueId';
  import type { EmbedSettings } from '$/util/embed';
  import { onDestroy } from 'svelte';

  // Standalone, props-driven diagram canvas for the /embed widget.
  // Must never import the editor's state singleton: no localStorage, no URL
  // rewriting, no analytics.
  let { settings, panZoomState }: { settings: EmbedSettings; panZoomState: PanZoomState } =
    $props();
  let container: HTMLDivElement;
  let error = $state<string>();
  const queue = new RenderQueue();

  $effect(() => {
    // Capture one set of inputs for the queued draw. A new hash invalidates the previous one.
    const current = settings;
    let active = true;
    const isCurrent = () => active && container?.isConnected;
    panZoomState.cancelPendingChanges();
    queue.schedule(async () => {
      try {
        const diagram = await renderAndPlaceDiagram({
          code: current.code,
          config: current.config,
          container,
          isCurrent,
          rough: current.rough,
          viewId: uniqueID('embed-graph-')
        });
        if (!isCurrent()) return;
        if (diagram) panZoomState.updateElement(diagram.graphDiv, current);
        error = undefined;
      } catch (cause) {
        if (!isCurrent()) return;
        console.error('嵌入图表绘制失败', cause);
        error = cause instanceof Error ? cause.message : String(cause);
      }
    });
    return () => {
      active = false;
      queue.cancel();
    };
  });

  onDestroy(() => panZoomState.destroy());
</script>

<div
  id="embed-view"
  style:background-color={settings.config.themeVariables?.background}
  class={['h-full w-full', settings.grid && `grid-bg-${settings.mode}`, error && 'opacity-50']}>
  <div id="embed-container" bind:this={container} class="h-full overflow-auto"></div>
</div>

{#if error}
  <div
    data-testid={TID.embedRenderError}
    class="pointer-events-none absolute bottom-2 left-2 max-w-[80%] rounded-md border border-red-400 bg-red-50 px-3 py-1.5 font-mono text-xs text-red-700 dark:bg-red-950 dark:text-red-300">
    {error}
  </div>
{/if}
