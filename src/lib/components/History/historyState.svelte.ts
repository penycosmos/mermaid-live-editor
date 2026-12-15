import type { HistoryEntry, HistoryType, State } from '$lib/types';
import { persisted, readJSON } from '$lib/util/persist.svelte';
import { inputState } from '$lib/util/state.svelte';
import { SvelteSet } from 'svelte/reactivity';

import { v4 as uuidV4 } from 'uuid';

const MAX_AUTO_HISTORY_LENGTH = 30;
const AUTO_SAVE_INTERVAL = 60_000;

const slots = {
  auto: persisted<HistoryEntry[]>('autoHistoryStore', []),
  manual: persisted<HistoryEntry[]>('manualHistoryStore', [])
};
const mode = persisted<HistoryType>('autoHistoryMode', 'manual');

// Loader entries are in-memory, so a persisted 'loader' mode is empty after reload.
if (!['auto', 'manual'].includes(mode.value)) {
  mode.value = 'manual';
}

const active = $derived(slots[mode.value]);

export const historyState = {
  get entries(): HistoryEntry[] {
    return active.value;
  },
  get mode(): HistoryType {
    return mode.value;
  }
};

export const setMode = (next: HistoryType): void => {
  mode.value = next;
};

// Dedup key: only the fields that define the diagram, so volatile/view-only
// fields (renderCount, pan/zoom, …) don't count as a change.
export const stateKey = (state: State): string =>
  JSON.stringify({ code: state.code, mermaid: state.mermaid });

// Only the newest entry participates in deduplication.
const addEntry = (state: State, type: HistoryType): boolean => {
  const slot = slots[type];
  const entries = slot.value;
  if (entries.length && stateKey(entries[0].state) === stateKey(state)) return false;
  const entry = {
    id: uuidV4(),
    name: `图表 ${new Date().toLocaleString('zh-CN')}`,
    state,
    time: Date.now(),
    type
  };
  const previous = type === 'auto' ? entries.slice(0, MAX_AUTO_HISTORY_LENGTH - 1) : entries;
  slot.value = [entry, ...previous];
  return true;
};

export const addManualEntry = (state: State) => addEntry(state, 'manual');
export const addAutoEntry = (state: State = $state.snapshot(inputState)) => addEntry(state, 'auto');

export const removeEntry = (id: string) => {
  active.value = active.value.filter((entry) => entry.id !== id);
};

export const renameEntry = (id: string, name: string) => {
  const trimmed = name.trim();
  if (!trimmed) return;
  active.value = active.value.map((entry) =>
    entry.id === id ? { ...entry, name: trimmed } : entry
  );
};

export const clearActive = () => {
  active.value = [];
};

const validateEntry = (entry: unknown): entry is HistoryEntry => {
  if (!entry || typeof entry !== 'object') return false;
  const value = entry as Partial<HistoryEntry>;
  return (
    (value.type === 'auto' || value.type === 'manual') &&
    typeof value.time === 'number' &&
    Number.isFinite(value.time) &&
    typeof value.state?.code === 'string' &&
    typeof value.state.mermaid === 'string' &&
    (value.id === undefined || typeof value.id === 'string')
  );
};

export interface RestoreResult {
  restored: number;
  invalid: number;
  duplicates: number;
}

// Routes each uploaded entry to the store matching its own type, skipping ids
// that already exist.
export const restoreEntries = (data: unknown): RestoreResult => {
  if (!Array.isArray(data)) throw new Error('历史备份必须是列表');
  const valid = data.filter(validateEntry);
  const invalid = data.length - valid.length;
  let restored = 0;

  for (const type of ['auto', 'manual'] as const) {
    const slot = slots[type];
    const incoming = valid.filter((entry) => entry.type === type);
    if (!incoming.length) continue;
    const ids = new SvelteSet(slot.value.map(({ id }) => id));
    const entries = [...slot.value];
    for (const entry of incoming) {
      const id = entry.id || uuidV4();
      if (ids.has(id)) continue;
      ids.add(id);
      entries.push({ ...entry, id });
      restored++;
    }
    slot.value = entries.sort((a, b) => b.time - a.time);
  }
  const duplicates = valid.length - restored;
  return { restored, invalid, duplicates };
};

const setIDs = (entries: HistoryEntry[]): HistoryEntry[] =>
  entries.map((entry) => (entry.id ? entry : { ...entry, id: uuidV4() }));

// One-time migration: re-reads localStorage so entries written by an older
// version get ids, then persists and updates the reactive state.
export const injectHistoryIDs = (): void => {
  slots.auto.value = setIDs(readJSON<HistoryEntry[]>('autoHistoryStore', []));
  slots.manual.value = setIDs(readJSON<HistoryEntry[]>('manualHistoryStore', []));
};

let autoSaveTimer: ReturnType<typeof setInterval> | undefined;

// Idempotent; returns the stop function for use as a lifecycle cleanup.
export const startAutoSave = (): (() => void) => {
  autoSaveTimer ??= setInterval(() => addAutoEntry(), AUTO_SAVE_INTERVAL);
  return stopAutoSave;
};

export const stopAutoSave = (): void => {
  clearInterval(autoSaveTimer);
  autoSaveTimer = undefined;
};
