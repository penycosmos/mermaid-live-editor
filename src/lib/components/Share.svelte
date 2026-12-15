<script lang="ts">
  import { buttonVariants } from '$/components/ui/button';
  import * as Dialog from '$/components/ui/dialog';
  import { Input } from '$/components/ui/input';
  import { Separator } from '$/components/ui/separator';
  import { Switch } from 'bits-ui';
  import { ToggleGroup } from '$/components/ui/toggle-group';
  import { MERMAID_LOOKS, MERMAID_THEMES, TID } from '$/constants';
  import { isDarkTheme, type EmbedMode } from '$/util/embed';
  import { EMBED_IFRAME_SANDBOX, buildEmbedSnippets, buildEmbedUrls } from '$/util/embedCode';
  import { silentlySanitizeConfig } from '$/util/sanitize';
  import { refreshLinks, urls, validatedState } from '$/util/state.svelte';
  import { copyToClipboard } from '$/util/util';
  import { base } from '$app/paths';
  import { Code2 as CodeIcon, Link2, Share2 as ShareIcon, Workflow } from 'lucide-svelte';
  import CopyButton from './CopyButton.svelte';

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
  <Dialog.Trigger
    class={buttonVariants({ variant: 'ghost', size: 'icon' })}
    title="本地链接与嵌入"
    aria-label="本地链接与嵌入"><Link2 /></Dialog.Trigger>
  <Dialog.Content
    class="max-h-[90vh] overflow-y-auto sm:max-w-xl"
    heading="本地链接与嵌入"
    icon={ShareIcon}
    description="链接和嵌入仅适用于当前本地服务。">
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-2">
        <h2 class="flex items-center gap-2">
          <Workflow class="size-5" aria-hidden="true" />
          当前图表链接
        </h2>
        <div class="flex w-full items-center gap-2">
          <Input
            type="url"
            value={window.location.origin + urls.current.edit}
            onclick={(event) => event.currentTarget.select()} />
          <CopyButton
            label="Copy"
            onclick={() => copyToClipboard(window.location.origin + refreshLinks().edit)} />
        </div>
        <Dialog.Description>图表内容保存在链接中，不会上传至外部服务。</Dialog.Description>
      </div>
      <Separator />
      <div class="flex flex-col gap-3">
        <h2 class="flex items-center gap-2">
          <CodeIcon class="size-5" />
          本地嵌入
        </h2>
        <Dialog.Description>在本地页面中嵌入可交互的图表。</Dialog.Description>
        <div class="grid grid-cols-2 gap-3">
          {#each selects as [key, label, choices] (key)}
            <label class="flex flex-col gap-1 text-sm">
              {label}
              <select
                bind:value={appearance[key]}
                class="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground">
                {#each choices as choice (choice)}
                  <option value={choice}>{choice}</option>
                {/each}
              </select>
            </label>
          {/each}
          <label class="flex flex-col gap-1 text-sm">
            宽度
            <Input bind:value={width} />
          </label>
          <label class="flex flex-col gap-1 text-sm">
            高度
            <Input bind:value={height} />
          </label>
        </div>
        <div class="flex flex-wrap items-center gap-4">
          <ToggleGroup bind:value={mode} options={{ light: '浅色', dark: '深色' }} />
          {#each toggles as [key, label] (key)}
            <label class="flex items-center gap-2 text-sm">
              <Switch.Root
                bind:checked={switches[key]}
                class="peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent shadow-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-accent data-[state=unchecked]:bg-slate-700">
                <Switch.Thumb
                  class="pointer-events-none block size-4 rounded-full bg-background shadow-lg ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0" />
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
            class="h-52 w-full rounded-lg border"
            sandbox={EMBED_IFRAME_SANDBOX}></iframe>
        {/if}
        <div class="flex items-start gap-2">
          <div class="flex min-w-0 flex-1 flex-col gap-2">
            <ToggleGroup
              bind:value={format}
              options={{ iframe: 'iframe', webComponent: '网页组件' }} />
            <textarea
              data-testid={TID.embedSnippet}
              readonly
              rows="4"
              class="w-full rounded-md border border-input bg-background p-2 font-mono text-xs text-foreground"
              value={snippet}></textarea>
          </div>
          <CopyButton onclick={() => copyToClipboard(snippet)} />
        </div>
      </div>
    </div>
  </Dialog.Content>
</Dialog.Root>
