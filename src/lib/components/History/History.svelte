<script lang="ts">
  import type { State } from '$lib/types';
  import { notify } from '$lib/util/notify';
  import { serializeState } from '$lib/util/serde';
  import { downloadFile } from '$lib/util/util';
  import { replaceInputState, snapshotForSave } from '$lib/util/state.svelte';

  import dayjs from 'dayjs';
  import dayjsRelativeTime from 'dayjs/plugin/relativeTime';
  import 'dayjs/locale/zh-cn';
  import {
    Bookmark,
    Trash2,
    Download,
    Pencil,
    Save,
    RotateCcw,
    Upload,
    History,
    ExternalLink
  } from 'lucide-svelte';
  import { Button } from '../ui/button';
  import { Separator } from '../ui/separator';
  import {
    addAutoEntry,
    addManualEntry,
    clearActive,
    historyState,
    removeEntry,
    renameEntry,
    restoreEntries,
    setMode
  } from './historyState.svelte';

  dayjs.extend(dayjsRelativeTime);
  dayjs.locale('zh-cn');

  const tabs = [
    { id: 'manual', label: '收藏', icon: Bookmark },
    { id: 'auto', label: '时间线', icon: History }
  ] as const;

  // Inline rename state for a single entry.
  let editingId: string | null = $state(null);
  let editValue = $state('');

  const commitRename = () => {
    if (editingId !== null) renameEntry(editingId, editValue);
    editingId = null;
  };

  const emptyMessage = $derived(
    historyState.mode === 'auto'
      ? '暂无自动历史。\n每分钟自动保存一次，最多保留 30 条。'
      : '暂无收藏。\n点击保存按钮，收藏当前图表。'
  );

  const downloadHistory = () =>
    downloadFile(
      `mermaid-history-${dayjs().format('YYYY-MM-DD-HHmmss')}.json`,
      new Blob([JSON.stringify(historyState.entries)], { type: 'application/json' })
    );

  let backupInput: HTMLInputElement;
  const uploadHistory = async () => {
    const file = backupInput.files?.[0];
    if (!file) return;
    backupInput.value = '';
    try {
      const { restored, invalid, duplicates } = restoreEntries(JSON.parse(await file.text()));
      notify(`已恢复 ${restored} 条，重复 ${duplicates} 条，无效 ${invalid} 条`);
    } catch {
      notify('无法读取历史备份，请选择有效的 JSON 文件');
    }
  };

  const saveHistory = async () => {
    if (!addManualEntry(await snapshotForSave())) notify('当前图表已收藏');
  };

  const clearAll = () => {
    if (confirm('确定清空当前列表？')) clearActive();
  };

  const restoreHistoryItem = (state: State): void => {
    addAutoEntry();
    replaceInputState({ ...state, updateDiagram: true });
  };

  // Absolute editor URL for an entry, so the link can be opened in a new tab or copied.
  const entryUrl = (state: State): string =>
    `${window.location.origin}${window.location.pathname}#${serializeState(state)}`;

  // Serialize each entry's URL once per change rather than per row on every render.
  const entriesWithUrl = $derived(
    historyState.entries.map((entry) => ({ ...entry, openUrl: entryUrl(entry.state) }))
  );
</script>

{#snippet action(title: string, Icon: typeof Save, onclick: () => void, id?: string)}
  <Button
    {title}
    {id}
    {onclick}
    size="icon"
    variant="ghost"
    class={Icon === Trash2 ? 'hover:text-destructive' : undefined}>
    <Icon />
  </Button>
{/snippet}

<div class="flex h-full min-h-0 flex-col [&_.history-actions_svg]:size-4">
  <div role="tablist" aria-label="历史分类" class="flex shrink-0 gap-1 border-b px-3 py-2">
    {#each tabs as { id, label, icon: Icon } (id)}
      <button
        role="tab"
        aria-selected={historyState.mode === id}
        class="editor-tab rounded-md px-3 py-1.5 text-xs"
        class:active={historyState.mode === id}
        onclick={() => setMode(id)}>
        <Icon class="mr-1 inline size-3.5" />{label}
      </button>
    {/each}
  </div>
  <div class="shrink-0 border-b px-3 py-2">
    <div class="history-actions flex items-center gap-2">
      <input
        hidden
        type="file"
        accept="application/json"
        bind:this={backupInput}
        onchange={uploadHistory} />
      {@render action('导入历史备份', Upload, () => backupInput.click(), 'uploadHistory')}
      {#if historyState.entries.length}
        {@render action('导出历史备份', Download, downloadHistory, 'downloadHistory')}
      {/if}
      <Separator orientation="vertical" />
      {@render action('收藏当前图表', Save, saveHistory, 'saveHistory')}
      {@render action('清空当前列表', Trash2, clearAll, 'clearHistory')}
    </div>
  </div>
  <ul class="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4" id="historyList">
    {#each entriesWithUrl as { id, state, time, name, openUrl } (id)}
      <li class="flex flex-col gap-2">
        <div class="flex items-center justify-between">
          <div class="flex min-w-0 flex-1 flex-col">
            <div class="flex min-w-0 items-center gap-1 overflow-hidden">
              {#if editingId === id}
                <input
                  class="min-w-0 flex-1 rounded border px-1 text-sm"
                  bind:value={editValue}
                  aria-label="重命名记录"
                  onkeydown={(event) => {
                    if (event.key === 'Enter') commitRename();
                    else if (event.key === 'Escape') editingId = null;
                  }}
                  onblur={commitRename} />
              {:else}
                <span class="min-w-0 truncate" title={name}>{name}</span>

                <button
                  type="button"
                  class="shrink-0 opacity-50 hover:opacity-100"
                  title="重命名"
                  onclick={() => {
                    editingId = id;
                    editValue = name ?? '';
                  }}>
                  <Pencil class="size-3.5" />
                </button>
              {/if}
            </div>
            <span class="text-xs whitespace-nowrap text-primary-foreground/30">
              {new Date(time).toLocaleString()}
            </span>
          </div>

          <div class="history-actions flex items-center gap-2">
            <span class="text-sm whitespace-nowrap text-primary-foreground/50">
              {dayjs(time).fromNow()}
            </span>
            <Button
              href={openUrl}
              target="_blank"
              rel="noopener"
              size="icon"
              variant="ghost"
              title="在新标签页打开">
              <ExternalLink />
            </Button>
            {@render action('恢复此版本', RotateCcw, () => restoreHistoryItem(state))}
            {@render action('删除此版本', Trash2, () => removeEntry(id))}
          </div>
        </div>
        <Separator />
      </li>
    {:else}
      <li class="px-2 py-8 text-center text-xs leading-6 whitespace-pre-line text-muted-foreground">
        {emptyMessage}
      </li>
    {/each}
  </ul>
</div>
