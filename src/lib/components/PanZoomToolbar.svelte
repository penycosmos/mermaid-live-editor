<script lang="ts">
  import FloatingToolbar from '$/components/FloatingToolbar.svelte';
  import { Button } from '$/components/ui/button';
  import { Separator } from '$/components/ui/separator';
  import * as Tooltip from '$/components/ui/tooltip';
  import WheelMode from './WheelMode.svelte';
  import type { PanZoomState } from '$/util/panZoom';
  import FocusToggle from './FocusToggle.svelte';
  import Scan from 'lucide-svelte/icons/scan';
  import ZoomIn from 'lucide-svelte/icons/zoom-in';
  import ZoomOut from 'lucide-svelte/icons/zoom-out';

  const tools = [
    { action: 'reset', label: '适应画布', icon: Scan },
    { action: 'zoomOut', label: '缩小', icon: ZoomOut },
    { action: 'zoomIn', label: '放大', icon: ZoomIn }
  ] as const;

  let {
    focusView = false,
    onFocusView,
    panZoomState
  }: {
    focusView?: boolean;
    onFocusView?: (button: HTMLElement) => void;
    panZoomState: PanZoomState;
  } = $props();

  const orderedTools = $derived(onFocusView ? [...tools].reverse() : tools);
</script>

{#snippet controls()}
  {#each orderedTools as { action, label, icon: Icon } (action)}
    <Tooltip.Root>
      <Tooltip.Trigger onclick={() => panZoomState[action]()}>
        {#snippet child({ props })}
          <Button {...props} variant="ghost" size="icon" aria-label={label}><Icon /></Button>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip.Root>
    {#if onFocusView}
      {#if action === 'zoomOut'}<Separator />{/if}
    {:else if action !== 'zoomOut'}
      <Separator orientation="vertical" />
    {/if}
  {/each}
{/snippet}

<FloatingToolbar>
  {#if onFocusView}
    <div class="zoom-controls flex flex-col items-center" inert={focusView}>
      {@render controls()}
    </div>
    <FocusToggle active={focusView} ontoggle={onFocusView} />
  {:else}
    {@render controls()}
    <WheelMode {panZoomState} />
  {/if}
</FloatingToolbar>
