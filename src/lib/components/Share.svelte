<script lang="ts">
  import { buttonVariants } from '$/components/ui/button';
  import * as Dialog from '$/components/ui/dialog';
  import * as Tooltip from '$/components/ui/tooltip';
  import { Input } from '$/components/ui/input';
  import { Switch } from 'bits-ui';
  import { ToggleGroup } from '$/components/ui/toggle-group';
  import { MERMAID_LOOKS, MERMAID_THEMES, TID } from '$/constants';
  import { isDarkTheme, type EmbedMode } from '$/util/embed';
  import { EMBED_IFRAME_SANDBOX, buildEmbedSnippets, buildEmbedUrls } from '$/util/embedCode';
  import { silentlySanitizeConfig } from '$/util/sanitize';
  import { refreshLinks, urls, validatedState } from '$/util/state.svelte';
  import { copyToClipboard } from '$/util/util';
  import { base } from '$app/paths';
  import ChevronDown from 'lucide-svelte/icons/chevron-down';
  import Link2 from 'lucide-svelte/icons/link-2';
  import CopyButton from './CopyButton.svelte';

  let { tipOffset }: { tipOffset: number } = $props();
  const sanitizedConfig = $derived(silentlySanitizeConfig(validatedState.current.mermaid));
  const selects = [
    ['theme', '图表主题', MERMAID_THEMES],
    ['look', '图表风格', MERMAID_LOOKS]
  ] as const;
  const appearance = $state({ theme: 'default', look: 'classic' });
  let mode = $state<EmbedMode>('light');
  const toggles = [
    ['controls', '工具栏'],
    ['grid', '网格'],
    ['preview', '预览']
  ] as const;
  const switches = $state({ controls: true, grid: true, preview: false });
  let width = $state('100%');
  let height = $state('480');
  let format = $state<'iframe' | 'webComponent'>('iframe');

  // The expensive half (config sanitize + pako serialize) is independent of
  // width/height, so typing in the size inputs only re-runs the snippet strings.
  const embedUrls = $derived(
    buildEmbedUrls({
      code: validatedState.current.code,
      config: sanitizedConfig,
      controls: switches.controls,
      grid: switches.grid,
      host: window.location.origin + base,
      mode,
      ...appearance
    })
  );
  const snippets = $derived(buildEmbedSnippets(embedUrls, { height, width }));
  const snippet = $derived(snippets[format]);
</script>

<Dialog.Root
  onOpenChange={(open) => {
    if (!open) return;
    refreshLinks();
    appearance.theme = sanitizedConfig.theme ?? 'default';
    appearance.look = sanitizedConfig.look ?? 'classic';
    mode = (sanitizedConfig.darkMode ?? isDarkTheme(appearance.theme)) ? 'dark' : 'light';
  }}>
  <Tooltip.Root>
    <Tooltip.Trigger>
      {#snippet child({ props })}
        <Dialog.Trigger
          {...props}
          aria-label="本地链接与嵌入"
          class={buttonVariants({ variant: 'ghost', size: 'icon' })}><Link2 /></Dialog.Trigger>
      {/snippet}
    </Tooltip.Trigger>
    <Tooltip.Content strategy="fixed" side="bottom" sideOffset={tipOffset}>链接</Tooltip.Content>
  </Tooltip.Root>
  <Dialog.Content
    workspace
    class="max-w-xl"
    heading="本地链接与嵌入"
    icon={Link2}
    description="链接和嵌入仅适用于当前本地服务，图表内容不会上传。">
    <section class="grid gap-2">
      <h2 class="text-sm font-semibold">当前图表链接</h2>
      <div class="flex items-center gap-2">
        <Input
          type="url"
          readonly
          aria-label="当前图表链接"
          value={window.location.origin + urls.current.edit}
          onclick={(event) => event.currentTarget.select()} />
        <CopyButton
          label="复制链接"
          onclick={() => copyToClipboard(window.location.origin + refreshLinks().edit)} />
      </div>
    </section>
    <section class="mt-5 grid gap-3">
      <h2 class="text-sm font-semibold">本地嵌入</h2>
      <div class="grid grid-cols-[1.3fr_1fr] gap-3 sm:grid-cols-[1.7fr_1.35fr_1fr_1fr]">
        {#each selects as [key, label, choices] (key)}
          <label class="flex min-w-0 flex-col gap-1.5 text-xs">
            {label}
            <span class="relative">
              <select
                class="w-full appearance-none truncate pr-8 pl-3"
                bind:value={appearance[key]}>
                {#each choices as choice (choice)}
                  <option value={choice}>{choice}</option>
                {/each}
              </select>
              <ChevronDown
                class="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2"
                aria-hidden="true" />
            </span>
          </label>
        {/each}
        <label class="flex min-w-0 flex-col gap-1.5 text-xs">
          宽度 <Input bind:value={width} />
        </label>
        <label class="flex min-w-0 flex-col gap-1.5 text-xs">
          高度 <Input bind:value={height} />
        </label>
      </div>
      <div class="grid grid-cols-3 items-center gap-x-2 gap-y-1 sm:grid-cols-[auto_1fr_1fr_1fr]">
        <div class="col-span-full sm:col-span-1">
          <ToggleGroup bind:value={mode} options={{ light: '浅色', dark: '深色' }} />
        </div>
        {#each toggles as [key, label] (key)}
          <label class="dialog-switch flex min-h-11 items-center justify-center gap-1.5 text-xs">
            <Switch.Root bind:checked={switches[key]}>
              <Switch.Thumb />
            </Switch.Root>
            {label}
          </label>
        {/each}
      </div>
      {#if switches.preview}
        <iframe
          data-testid={TID.embedPreview}
          src={embedUrls.url}
          title="嵌入预览"
          class="h-52 w-full rounded-[var(--glass-radius)] border"
          sandbox={EMBED_IFRAME_SANDBOX}></iframe>
      {/if}
      <div class="flex items-center justify-between gap-2">
        <ToggleGroup bind:value={format} options={{ iframe: 'iframe', webComponent: '网页组件' }} />
        <CopyButton label="复制代码" onclick={() => copyToClipboard(snippet)} />
      </div>
      <textarea
        data-testid={TID.embedSnippet}
        aria-label="嵌入代码"
        readonly
        rows="4"
        class="w-full resize-none p-3 font-mono text-xs"
        value={snippet}></textarea>
    </section>
  </Dialog.Content>
</Dialog.Root>
