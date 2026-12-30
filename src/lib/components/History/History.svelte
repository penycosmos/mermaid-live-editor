<script lang="ts">
  import type { State } from '$lib/types';
  import { serializeState } from '$lib/util/serde';
  import { replaceInputState } from '$lib/util/state.svelte';

  import dayjs from 'dayjs';
  import dayjsRelativeTime from 'dayjs/plugin/relativeTime';
  import 'dayjs/locale/zh-cn';
  import Trash2 from 'lucide-svelte/icons/trash-2';
  import Pencil from 'lucide-svelte/icons/pencil';
  import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
  import ExternalLink from 'lucide-svelte/icons/external-link';
  import { Button } from '../ui/button';
  import { Separator } from '../ui/separator';
  import { addAutoEntry, historyState, removeEntry, renameEntry } from './historyState.svelte';

  dayjs.extend(dayjsRelativeTime);
  dayjs.locale('zh-cn');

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

{#snippet action(title: string, Icon: typeof Trash2, onclick: () => void)}
  <Button
    {title}
    {onclick}
    size="icon"
    variant="ghost"
    class={Icon === Trash2 ? 'hover:text-destructive' : undefined}>
    <Icon />
  </Button>
{/snippet}

<div class="flex h-full min-h-0 flex-col [&_.history-actions_svg]:size-4">
  <ul class="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4" id="historyList">
    {#each entriesWithUrl as { id, state, time, name, openUrl } (id)}
      <li class="flex flex-col gap-2">
        <div class="history-entry flex items-center justify-between">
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
