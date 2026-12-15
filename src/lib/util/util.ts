import { applyMigrations } from './migrations.svelte';
import {
  initURLSubscription,
  loadStateFromURL,
  updateCodeStore,
  verifyState
} from './state.svelte';

export { loadStateFromURL };

export const syncDiagram = (): void => updateCodeStore({ updateDiagram: true });

export const initHandler = (): void => {
  applyMigrations();
  loadStateFromURL();
  syncDiagram();
  initURLSubscription();
  verifyState();
};

export const formatJSON = (data: unknown): string => JSON.stringify(data, undefined, 2);
export function downloadFile(name: string, blob: Blob) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = name;
  try {
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export const copyToClipboard = async (text: string) => {
  try {
    return await navigator.clipboard.writeText(text);
  } catch {
    // Fallback for contexts without Clipboard API access.
  }

  const textArea = document.createElement('textarea');
  textArea.value = text;
  textArea.style.cssText = 'position:fixed;left:-999999px;top:-999999px';
  document.body.append(textArea);

  try {
    textArea.focus();
    textArea.select();
    // The deprecated but widely supported method
    document.execCommand('copy');
  } catch (error) {
    console.error('Failed to copy:', error);
    throw error;
  } finally {
    textArea.remove();
  }
};
