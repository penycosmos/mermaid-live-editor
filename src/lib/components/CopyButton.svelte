<script lang="ts">
  import { Button } from '$/components/ui/button';
  import { notify } from '$/util/notify';
  import { prefersReducedMotion } from 'svelte/motion';
  import { scale } from 'svelte/transition';
  import CheckIcon from 'lucide-svelte/icons/check';
  import CopyIcon from 'lucide-svelte/icons/copy';

  let { onclick, label = '复制' }: { onclick: () => Promise<void>; label?: string } = $props();

  let showCheckIcon = $state(false);
</script>

<Button
  class="dialog-copy"
  onclick={async () => {
    try {
      showCheckIcon = true;
      setTimeout(() => (showCheckIcon = false), 1000);
      await onclick();
    } catch {
      notify('复制失败');
    }
  }}>
  <div class="grid">
    {#key showCheckIcon}
      {@const Icon = showCheckIcon ? CheckIcon : CopyIcon}
      <span
        transition:scale={{ duration: prefersReducedMotion.current ? 0 : 150 }}
        class="col-start-1 row-start-1">
        <Icon />
      </span>
    {/key}
  </div>
  {label}
</Button>
