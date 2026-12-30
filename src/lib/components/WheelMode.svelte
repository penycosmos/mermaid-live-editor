<script lang="ts">
  import { Button } from '$/components/ui/button';
  import * as Tooltip from '$/components/ui/tooltip';
  import type { PanZoomState, WheelRenderMode } from '$/util/panZoom';

  let { panZoomState }: { panZoomState: PanZoomState } = $props();
  let renderMode: WheelRenderMode = $derived(panZoomState.wheelRenderMode);
</script>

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
