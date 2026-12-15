<script lang="ts">
  import FloatingToolbar from '$/components/FloatingToolbar.svelte';
  import { Button } from '$/components/ui/button';
  import { Separator } from '$/components/ui/separator';
  import * as Tooltip from '$/components/ui/tooltip';
  import type { PanZoomState, WheelRenderMode } from '$/util/panZoom';
  import { Maximize2, Scan, ZoomIn, ZoomOut } from 'lucide-svelte';

  const tools = [
    { action: 'reset', label: '适应画布', icon: Scan },
    { action: 'zoomOut', label: '缩小', icon: ZoomOut },
    { action: 'zoomIn', label: '放大', icon: ZoomIn }
  ] as const;

  let {
    fullScreenHref,
    getFullScreenHref,
    panZoomState
  }: {
    /** When set, shows a "全屏查看" button linking here. Omit for store-free embeds. */
    fullScreenHref?: string;
    getFullScreenHref?: () => string;
    panZoomState: PanZoomState;
  } = $props();

  const refreshHref = (event: Event) => {
    if (getFullScreenHref && event.currentTarget instanceof HTMLAnchorElement) {
      event.currentTarget.href = getFullScreenHref();
    }
  };

  let renderMode: WheelRenderMode = $derived(panZoomState.wheelRenderMode);
</script>

<FloatingToolbar>
  {#each tools as { action, label, icon: Icon } (action)}
    <Tooltip.Root>
      <Tooltip.Trigger onclick={() => panZoomState[action]()}>
        {#snippet child({ props })}
          <Button {...props} variant="ghost" size="icon" aria-label={label}><Icon /></Button>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip.Root>
    {#if action !== 'zoomOut'}<Separator orientation="vertical" />{/if}
  {/each}
  <Tooltip.Root>
    <Tooltip.Trigger
      onclick={() => {
        renderMode = renderMode === 'crisp' ? 'smooth' : 'crisp';
        panZoomState.setWheelRenderMode(renderMode);
      }}>
      {#snippet child({ props })}
        <Button
          {...props}
          variant="ghost"
          size="sm"
          class="shrink-0 px-2"
          aria-label="缩放显示模式"
          aria-pressed={renderMode === 'smooth'}>
          {renderMode === 'crisp' ? '清晰优先' : '流畅优先'}
        </Button>
      {/snippet}
    </Tooltip.Trigger>
    <Tooltip.Content class="max-w-72">
      {renderMode === 'crisp'
        ? '切换为流畅优先：缩放时文字可能暂时变软，停止后恢复清晰'
        : '切换为清晰优先：缩放过程中保持矢量清晰度'}
    </Tooltip.Content>
  </Tooltip.Root>
  {#if fullScreenHref}
    <Separator orientation="vertical" />
    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet child({ props })}
          <Button
            {...props}
            variant="ghost"
            size="icon"
            aria-label="全屏查看"
            href={fullScreenHref}
            onclick={refreshHref}
            onauxclick={refreshHref}
            oncontextmenu={refreshHref}
            target="_blank">
            <Maximize2 />
          </Button>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content>全屏查看</Tooltip.Content>
    </Tooltip.Root>
  {/if}
</FloatingToolbar>
