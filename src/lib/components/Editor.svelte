<script lang="ts">
  import { TID } from '$/constants';
  import { inputState, updateCode, updateConfig, validatedState } from '$/util/state.svelte';

  const { isMobile } = $props<{ isMobile: boolean }>();
  const editorModule = $derived(
    isMobile ? import('./MobileEditor.svelte') : import('./DesktopEditor.svelte')
  );
  const onUpdate = (text: string) => {
    if (inputState.editorMode === 'config') updateConfig(text);
    else updateCode(text);
  };
</script>

<div class="flex h-full min-h-0 flex-col">
  {#await editorModule}
    <p role="status" class="px-4 text-xs text-muted-foreground">正在加载编辑器…</p>
  {:then editor}
    <editor.default {onUpdate} />
  {:catch}
    <p role="alert" class="px-4 text-xs text-destructive">编辑器加载失败，请重新打开页面。</p>
  {/await}
  {#if validatedState.current.error}
    <output
      class="block max-h-[min(46%,11rem)] shrink-0 overflow-auto border-t border-destructive/20 bg-destructive/5 px-4 py-2 text-xs"
      name="mermaid-error"
      for="editor"
      data-testid={TID.errorContainer}>
      <span class="block pb-1 font-semibold text-destructive">
        {validatedState.current.editorMode === 'config' ? '配置格式有误' : '图表语法有误'}
      </span>
      <pre class="break-words whitespace-pre-wrap">{validatedState.current.error.toString()}</pre>
    </output>
  {/if}
</div>
