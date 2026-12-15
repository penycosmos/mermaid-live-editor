<script lang="ts">
  import FloatingToolbar from '$/components/FloatingToolbar.svelte';
  import { Toggle } from 'bits-ui';
  import { toggleVariants } from '$/components/ui/toggle';
  import * as Tooltip from '$/components/ui/tooltip';
  import { defaultState, inputState, updateCodeStore } from '$/util/state.svelte';
  import { Grid3x3, PenLine } from 'lucide-svelte';

  if (inputState.grid === undefined) {
    // Handle cases where old states were saved without grid option
    updateCodeStore({ grid: defaultState.grid });
  }
  const toggles = [
    { key: 'rough', label: '手绘风格', icon: PenLine },
    { key: 'grid', label: '背景网格', icon: Grid3x3 }
  ] as const;
</script>

<FloatingToolbar>
  {#each toggles as { key, label, icon: Icon } (key)}
    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet child({ props })}
          <Toggle.Root
            {...props}
            bind:pressed={
              () => inputState[key] ?? defaultState[key],
              (value) => updateCodeStore({ [key]: value })
            }
            class={toggleVariants({ size: 'sm' })}
            aria-label={label}>
            <Icon />
          </Toggle.Root>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip.Root>
  {/each}
</FloatingToolbar>
