<script lang="ts">
  import { Separator } from 'bits-ui';

  let { orientation = 'horizontal' }: Pick<Separator.RootProps, 'orientation'> = $props();
</script>

<Separator.Root
  {orientation}
  class={[
    'shrink-0 rounded border',
    orientation === 'horizontal' ? 'h-px w-full' : 'min-h-6 w-0'
  ]} />
