<script lang="ts" generics="T extends string">
  import { ToggleGroup } from 'bits-ui';
  import { toggleVariants } from '../toggle';

  let { value = $bindable(), options }: { value: T; options: Record<T, string> } = $props();
</script>

<ToggleGroup.Root
  type="single"
  class="flex items-center justify-center gap-1"
  {value}
  onValueChange={(next) => {
    // Clicking the selected choice must not clear the setting.
    if (Object.hasOwn(options, next)) value = next as T;
  }}>
  {#each Object.entries(options) as [key, label] (key)}
    <ToggleGroup.Item value={key} class={toggleVariants({ variant: 'outline' })}>
      {label}
    </ToggleGroup.Item>
  {/each}
</ToggleGroup.Root>
