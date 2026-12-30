<script lang="ts">
  import { notify } from '$lib/util/notify';
  import { snapshotForSave } from '$lib/util/state.svelte';
  import { downloadFile } from '$lib/util/util';
  import dayjs from 'dayjs';
  import Bookmark from 'lucide-svelte/icons/bookmark';
  import Download from 'lucide-svelte/icons/download';
  import History from 'lucide-svelte/icons/history';
  import Save from 'lucide-svelte/icons/save';
  import Trash2 from 'lucide-svelte/icons/trash-2';
  import Upload from 'lucide-svelte/icons/upload';
  import * as Tooltip from '../ui/tooltip';
  import {
    addManualEntry,
    clearActive,
    historyState,
    restoreEntries,
    setMode
  } from './historyState.svelte';

  const tabs = [
    { id: 'manual', label: '收藏', icon: Bookmark },
    { id: 'auto', label: '时间线', icon: History }
  ] as const;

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
</script>

{#snippet action(id: string, label: string, Icon: typeof Save, onclick: () => void)}
  <Tooltip.Root>
    <Tooltip.Trigger {id} aria-label={label} {onclick}><Icon size={16} /></Tooltip.Trigger>
    <Tooltip.Content strategy="fixed">{label}</Tooltip.Content>
  </Tooltip.Root>
{/snippet}

<Tooltip.Provider delayDuration={200} disableHoverableContent ignoreNonKeyboardFocus>
  <div role="tablist" aria-label="历史分类" class="history-tabs flex">
    {#each tabs as { id, label, icon: Icon } (id)}
      <Tooltip.Root>
        <Tooltip.Trigger
          role="tab"
          aria-label={label}
          aria-selected={historyState.mode === id}
          class={historyState.mode === id ? 'editor-tab active' : 'editor-tab'}
          onclick={() => setMode(id)}><Icon size={16} /></Tooltip.Trigger>
        <Tooltip.Content strategy="fixed">{label}</Tooltip.Content>
      </Tooltip.Root>
    {/each}
  </div>
  <div class="history-tools flex flex-wrap">
    <input
      hidden
      type="file"
      accept="application/json"
      bind:this={backupInput}
      onchange={uploadHistory} />
    {@render action('uploadHistory', '导入历史备份', Upload, () => backupInput.click())}
    {#if historyState.entries.length}
      {@render action('downloadHistory', '导出历史备份', Download, downloadHistory)}
    {/if}
    {@render action('saveHistory', '收藏当前图表', Save, saveHistory)}
    {@render action('clearHistory', '清空当前列表', Trash2, clearAll)}
  </div>
</Tooltip.Provider>
