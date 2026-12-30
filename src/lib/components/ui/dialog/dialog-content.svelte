<script lang="ts">
  import { cn } from '$lib/utils.js';
  import { Dialog as DialogPrimitive } from 'bits-ui';
  import X from 'lucide-svelte/icons/x';
  import type { Snippet } from 'svelte';
  import './workspace-dialog.css';
  import Description from './dialog-description.svelte';

  let {
    class: className,
    heading,
    icon: Icon,
    description,
    workspace = false,
    children
  }: {
    class: string;
    heading: string;
    icon?: typeof X;
    description: string;
    workspace?: boolean;
    children: Snippet;
  } = $props();
</script>

{#snippet close()}
  <DialogPrimitive.Close
    class="absolute top-4 right-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-none disabled:pointer-events-none data-[state=open]:text-muted-foreground">
    <X class="size-4" />
    <span class="sr-only">关闭</span>
  </DialogPrimitive.Close>
{/snippet}

<DialogPrimitive.Portal>
  <DialogPrimitive.Overlay class={cn('t-scrim fixed inset-0 z-50', !workspace && 'bg-black/35')} />
  <DialogPrimitive.Content
    class={cn(
      'glass t-modal fixed top-[50%] left-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 p-6',
      workspace && 'workspace-dialog',
      className
    )}>
    <div class="flex flex-col space-y-1.5 text-center sm:text-left">
      <DialogPrimitive.Title
        class={cn(
          'text-lg leading-none font-semibold tracking-tight',
          Icon && 'flex items-center gap-2 text-xl'
        )}>
        {#if Icon}<Icon class="size-5" />{/if}{heading}
      </DialogPrimitive.Title>
      <Description>{description}</Description>
    </div>
    {#if workspace}
      {@render close()}
      <div class="dialog-body">
        {@render children()}
      </div>
    {:else}
      {@render children()}
      {@render close()}
    {/if}
  </DialogPrimitive.Content>
</DialogPrimitive.Portal>
