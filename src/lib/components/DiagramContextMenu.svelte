<script lang="ts">
  import { ContextMenu } from 'bits-ui';
  import type { Snippet } from 'svelte';
  import { notify } from '$/util/notify';
  import { inputState, refreshLinks, validatedState } from '$/util/state.svelte';
  import { copyToClipboard } from '$/util/util';
  import type Actions from './Actions.svelte';

  const {
    children,
    exportDiagram,
    reset
  }: {
    children: Snippet;
    exportDiagram: Actions['exportDiagram'];
    reset: () => void;
  } = $props();
  let menuContent: HTMLElement | null = $state(null);
  let keyboardNavigation = $state(false);
  const hasError = $derived(!!validatedState.current.error);
  const itemClass = $derived([
    'cursor-default rounded-sm px-2 py-1.5 outline-none not-data-disabled:hover:bg-accent not-data-disabled:hover:text-accent-foreground data-disabled:opacity-50 motion-safe:transition-colors',
    keyboardNavigation && 'data-highlighted:bg-accent data-highlighted:text-accent-foreground'
  ]);

  const copy = async (text: string, message: string) => {
    try {
      await copyToClipboard(text);
      notify(message);
    } catch {
      notify('无法写入剪贴板');
    }
  };

  const openFromKeyboard = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    event.preventDefault();
    keyboardNavigation = true;
    const trigger = event.currentTarget as HTMLElement;
    const { left, top } = trigger.getBoundingClientRect();
    trigger.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: left + 12,
        clientY: top + 12
      })
    );
  };
</script>

<ContextMenu.Root
  onOpenChange={(open) => {
    if (!open) keyboardNavigation = false;
  }}>
  <ContextMenu.Trigger
    class="h-full focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-ring"
    aria-label="图表画布"
    role="region"
    tabindex={0}
    onkeydown={openFromKeyboard}>
    {@render children()}
  </ContextMenu.Trigger>
  <ContextMenu.Portal>
    <ContextMenu.Content
      bind:ref={menuContent}
      onpointermove={() => (keyboardNavigation = false)}
      onkeydown={() => (keyboardNavigation = true)}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        menuContent?.focus({ preventScroll: true });
      }}
      class="z-50 min-w-40 rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-md outline-none">
      <ContextMenu.Item class={itemClass} onSelect={() => copy(inputState.code, '源码已复制')}
        >复制源码</ContextMenu.Item>
      <ContextMenu.Item
        class={itemClass}
        onSelect={() => copy(new URL(refreshLinks().edit, location.href).href, '本地链接已复制')}
        >复制本地链接</ContextMenu.Item>
      <ContextMenu.Separator class="my-1 h-px bg-border" />
      <ContextMenu.Item class={itemClass} disabled={hasError} onSelect={() => exportDiagram('png')}
        >保存 PNG</ContextMenu.Item>
      <ContextMenu.Item class={itemClass} disabled={hasError} onSelect={() => exportDiagram('svg')}
        >保存 SVG</ContextMenu.Item>
      <ContextMenu.Separator class="my-1 h-px bg-border" />
      <ContextMenu.Item class={itemClass} onSelect={reset}>适应画布</ContextMenu.Item>
    </ContextMenu.Content>
  </ContextMenu.Portal>
</ContextMenu.Root>
