<script lang="ts">
  import type { Snippet } from 'svelte';

  import { Provider } from './ui/tooltip';

  let { children }: { children: Snippet } = $props();
</script>

<Provider delayDuration={200} disableHoverableContent>
  <div class="toolbar flex h-9 items-center justify-between gap-1">
    {@render children()}
  </div>
</Provider>
