<script lang="ts">
  import { cn } from '$lib/utils.js';
  import { Dialog as DialogPrimitive } from 'bits-ui';
  import X from 'lucide-svelte/icons/x';
  import type { Snippet } from 'svelte';
  import Description from './dialog-description.svelte';

  let {
    class: className,
    heading,
    icon: Icon,
    description,
    children
  }: {
    class: string;
    heading: string;
    icon?: typeof X;
    description: string;
    children: Snippet;
  } = $props();
</script>

<DialogPrimitive.Portal>
  <DialogPrimitive.Overlay
    class="fixed inset-0 z-50 bg-black/80 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
  <DialogPrimitive.Content
    class={cn(
      'fixed top-[50%] left-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-lg',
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
    {@render children()}
    <DialogPrimitive.Close
      class="absolute top-4 right-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-none disabled:pointer-events-none data-[state=open]:text-muted-foreground">
      <X class="size-4" />
      <span class="sr-only">关闭</span>
    </DialogPrimitive.Close>
  </DialogPrimitive.Content>
</DialogPrimitive.Portal>
