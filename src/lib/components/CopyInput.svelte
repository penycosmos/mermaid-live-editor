<script lang="ts">
  import CopyButton from '$/components/CopyButton.svelte';
  import { Input } from '$/components/ui/input';
  import type { InputType } from '$/types';
  import { copyToClipboard } from '$/util/util';

  let {
    value,
    getValue = () => value,
    label = 'Copy',
    type = 'url',
    testID
  }: {
    value: string;
    getValue?: () => string;
    label?: string;
    type?: InputType;
    testID?: string;
  } = $props();
</script>

<div class="flex w-full items-center gap-2">
  <Input
    {type}
    {value}
    data-testid={testID}
    onclick={(event) => {
      event.currentTarget.setSelectionRange(0, event.currentTarget.value.length);
    }} />

  <CopyButton onclick={() => copyToClipboard(getValue())} {label} />
</div>
