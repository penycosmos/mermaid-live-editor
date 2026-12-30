<script lang="ts">
  import { Toaster as Sonner, type ToasterProps as SonnerProps } from 'svelte-sonner';
  import { mode } from 'mode-watcher';
  import CircleAlert from 'lucide-svelte/icons/circle-alert';
  import CircleCheck from 'lucide-svelte/icons/circle-check';
  import Info from 'lucide-svelte/icons/info';
  import LoaderCircle from 'lucide-svelte/icons/loader-circle';
  import TriangleAlert from 'lucide-svelte/icons/triangle-alert';
  import X from 'lucide-svelte/icons/x';

  let restProps: SonnerProps = $props();
</script>

<Sonner
  theme={mode.current}
  class="toaster group"
  toastOptions={{
    classes: {
      toast:
        'group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg',
      description: 'group-[.toast]:text-muted-foreground',
      actionButton: 'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
      cancelButton: 'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground'
    }
  }}
  {...restProps}>
  {#snippet successIcon()}<CircleCheck size={16} />{/snippet}
  {#snippet errorIcon()}<CircleAlert size={16} />{/snippet}
  {#snippet warningIcon()}<TriangleAlert size={16} />{/snippet}
  {#snippet infoIcon()}<Info size={16} />{/snippet}
  {#snippet loadingIcon()}<LoaderCircle size={16} class="motion-safe:animate-spin" />{/snippet}
  {#snippet closeIcon()}<X size={14} />{/snippet}
</Sonner>
