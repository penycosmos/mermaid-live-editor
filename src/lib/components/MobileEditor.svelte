<script lang="ts">
  import type { EditorProps } from '$/types';
  import { inputState } from '$/util/state.svelte';
  import { json } from '@codemirror/lang-json';
  import { markdown } from '@codemirror/lang-markdown';
  import { yamlFrontmatter } from '@codemirror/lang-yaml';
  import { Compartment, EditorState } from '@codemirror/state';
  import { EditorView } from '@codemirror/view';
  import { vsCodeDark } from '@fsegurai/codemirror-theme-vscode-dark';
  import { vsCodeLight } from '@fsegurai/codemirror-theme-vscode-light';
  import { basicSetup } from 'codemirror';
  import { mode } from 'mode-watcher';
  import { onMount, untrack } from 'svelte';

  let editorView = $state.raw<EditorView>();
  let editorContainer: HTMLDivElement;
  let currentText = '';
  let activeMode = inputState.editorMode ?? 'code';
  const documents: Partial<Record<typeof activeMode, EditorState>> = {};
  const themeCompartment = new Compartment();

  const { onUpdate }: EditorProps = $props();

  const applyTheme = () =>
    editorView?.dispatch({
      effects: themeCompartment.reconfigure(mode.current === 'dark' ? vsCodeDark : vsCodeLight)
    });
  $effect(applyTheme);

  const createDocument = (text: string, isConfig: boolean) =>
    EditorState.create({
      doc: text,
      extensions: [
        basicSetup,
        isConfig ? json() : yamlFrontmatter({ content: markdown() }),
        themeCompartment.of([]),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          const text = update.state.doc.toString();
          if (text === currentText) return;
          currentText = text;
          onUpdate(text);
        }),
        EditorView.theme({
          '&.cm-focused': { outline: 'none' },
          '&.cm-editor': { height: '100%' },
          '&.cm-scroller': { overflow: 'auto' }
        })
      ]
    });

  onMount(() => {
    const { code, mermaid } = inputState;
    currentText = activeMode === 'code' ? code : mermaid;
    editorView = new EditorView({
      state: createDocument(currentText, activeMode === 'config'),
      parent: editorContainer
    });

    return () => editorView?.destroy();
  });

  $effect(() => {
    const { editorMode = 'code', code, mermaid } = inputState;
    const text = editorMode === 'code' ? code : mermaid;
    if (!editorView) return;
    if (activeMode !== editorMode) {
      documents[activeMode] = editorView.state;
      activeMode = editorMode;
      editorView.setState(documents[editorMode] ?? createDocument(text, editorMode === 'config'));
      untrack(applyTheme);
    }
    currentText = text;
    if (editorView.state.doc.toString() !== text) {
      editorView.dispatch({
        changes: { from: 0, to: editorView.state.doc.length, insert: text }
      });
    }
  });
</script>

<div bind:this={editorContainer} class="min-h-0 flex-1"></div>
