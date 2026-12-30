<script lang="ts">
  import { buttonVariants } from '$/components/ui/button';
  import * as Tooltip from '$/components/ui/tooltip';
  import Maximize2 from 'lucide-svelte/icons/maximize-2';
  import Minimize2 from 'lucide-svelte/icons/minimize-2';
  import { tick } from 'svelte';
  import { prefersReducedMotion } from 'svelte/motion';

  let { active, ontoggle }: { active: boolean; ontoggle: (button: HTMLElement) => void } = $props();
  let button: HTMLButtonElement;
  let revealed = $state(false);
  let overButton = false;
  let arriving = $state(false);
  let showTip = $state(false);
  const label = $derived(active ? '退出全屏' : '全屏查看');

  $effect(() => {
    if (!active || prefersReducedMotion.current) {
      arriving = false;
      return;
    }
    // Finish the trip to the middle, then linger before tucking into the edge.
    const timer = window.setTimeout(() => (arriving = false), 1450);
    return () => window.clearTimeout(timer);
  });

  const toggle = () => {
    showTip = false;
    revealed = false;
    overButton = false;
    arriving = !active && !prefersReducedMotion.current;
    ontoggle(button);
  };
  const trackEdge = (event: PointerEvent) => {
    if (!active || event.pointerType !== 'mouse' || event.buttons) return;
    const distance = document.documentElement.clientWidth - event.clientX;
    // A moving button crosses the pointer at the edge. Keep the approach open
    // until the pointer reaches the button, then hide as soon as it leaves.
    const approaching = revealed && !overButton && distance <= 104;
    overButton = distance > 28 && event.target instanceof Node && button.contains(event.target);
    revealed = distance <= 28 || approaching || overButton;
    if (!revealed) showTip = false;
  };
  const revealOnTap = (event: MouseEvent) => {
    if (!active || (event instanceof PointerEvent && event.pointerType === 'mouse')) return;
    if (event.target instanceof Element && event.target.closest('#view')) revealed = true;
  };
  const handleKey = async (event: KeyboardEvent) => {
    if (!active) return;
    if (event.key === 'Escape') toggle();
    if (event.key === 'Tab' && !revealed) {
      event.preventDefault();
      revealed = true;
      await tick();
      button?.focus({ preventScroll: true });
      showTip = true;
    }
  };
</script>

<svelte:window onpointermove={trackEdge} onclick={revealOnTap} onkeydown={handleKey} />

<Tooltip.Root ignoreNonKeyboardFocus bind:open={showTip}>
  <Tooltip.Trigger onclick={toggle} onpointerenter={trackEdge}>
    {#snippet child({ props })}
      <button
        {...props}
        bind:this={button}
        class={buttonVariants({ variant: 'ghost', size: 'icon', class: 'focus-toggle' })}
        data-parked={active && !revealed && !arriving}
        aria-keyshortcuts={active ? 'Escape' : undefined}
        aria-label={label}>
        <Maximize2 /><Minimize2 />
      </button>
    {/snippet}
  </Tooltip.Trigger>
  <Tooltip.Content
    class={active ? 'focus-exit-tip pointer-events-none data-[state=closed]:invisible' : undefined}
    side={active ? 'left' : 'top'}
    updatePositionStrategy="always"
    strategy="fixed">{label}</Tooltip.Content>
</Tooltip.Root>
