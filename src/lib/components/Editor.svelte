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
    <div
      class="shrink-0 border-t border-destructive/20 bg-destructive/5 text-xs"
      data-testid={TID.errorContainer}>
      <p class="px-4 pt-3 font-semibold text-destructive">
        {validatedState.current.editorMode === 'config' ? '配置格式有误' : '图表语法有误'}
      </p>
      <output class="block max-h-36 overflow-auto p-4 pt-2" name="mermaid-error" for="editor"
        ><pre
          class="break-words whitespace-pre-wrap">{validatedState.current.error.toString()}</pre></output>
    </div>
  {/if}
</div>
