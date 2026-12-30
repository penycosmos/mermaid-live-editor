<script lang="ts">
  import EmbedView from '$/components/EmbedView.svelte';
  import PanZoomToolbar from '$/components/PanZoomToolbar.svelte';
  import { Button } from '$/components/ui/button';
  import { TID } from '$/constants';
  import {
    buildEditUrl,
    resolveEmbedSettings,
    serializeEmbedState,
    toggleMode,
    type ResolvedEmbed
  } from '$/util/embed';
  import { PanZoomState } from '$/util/panZoom';
  import { resolve } from '$app/paths';
  import DarkModeIcon from 'lucide-svelte/icons/moon';
  import LightModeIcon from 'lucide-svelte/icons/sun';

  const panZoomState = new PanZoomState();
  const fromLocation = () => resolveEmbedSettings(new URL(location.href));
  let resolved = $state.raw<ResolvedEmbed>(fromLocation());
  const settings = $derived(resolved.settings);

  // Local to this document, independent of the editor's theme store.
  $effect(() => {
    if (settings) document.documentElement.classList.toggle('dark', settings.mode === 'dark');
  });
</script>

<svelte:window onhashchange={() => (resolved = fromLocation())} />

<svelte:head>
  <title>Mermaid 离线图表</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<div class="flex h-dvh flex-col bg-background text-foreground">
  <div class="relative min-h-0 flex-1">
    {#if resolved.error}
      <div class="flex h-full items-center justify-center p-4">
        <div
          data-testid={TID.embedErrorCard}
          class="max-w-md rounded-lg border bg-card p-4 text-center text-sm text-card-foreground shadow-sm">
          <p>{resolved.error}</p>
          <p class="mt-2 text-muted-foreground">
            请检查链接是否完整，或
            <a class="underline" href={resolve('/edit', {})}>新建图表</a>.
          </p>
        </div>
      </div>
    {:else if settings}
      <EmbedView {settings} {panZoomState} />

      {#if settings.controls}
        <div class="absolute top-2 right-2" data-testid={TID.embedToolbar}>
          <PanZoomToolbar {panZoomState} />
        </div>
        <Button
          data-testid={TID.embedModeToggle}
          class="absolute top-2 left-2"
          variant="ghost"
          size="icon"
          title="切换明暗主题"
          onclick={() => {
            if (settings) resolved = { settings: toggleMode(settings) };
          }}>
          {#if settings.mode === 'dark'}
            <LightModeIcon />
          {:else}
            <DarkModeIcon />
          {/if}
        </Button>
      {/if}
    {/if}
  </div>

  {#if settings}
    {@const serialized = serializeEmbedState(settings)}
    <footer
      data-testid={TID.embedFooter}
      class="flex items-center justify-between gap-2 border-t bg-card px-3 py-1.5 text-xs">
      <span class="text-muted-foreground">Mermaid 离线图表</span>

      <div class="flex items-center gap-3">
        <a
          data-testid={TID.embedEditLink}
          href={buildEditUrl(serialized, window.location.origin + resolve('/edit', {}))}
          target="_blank"
          rel="noreferrer noopener"
          class="text-muted-foreground hover:text-foreground">
          编辑图表
        </a>
      </div>
    </footer>
  {/if}
</div>
