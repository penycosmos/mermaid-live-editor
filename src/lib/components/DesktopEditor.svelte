<script lang="ts">
  import type { EditorProps } from '$/types';
  import { initEditor } from '$lib/util/monacoExtra';
  import { mode } from 'mode-watcher';
  import * as monaco from 'monaco-editor';
  import monacoEditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
  import monacoJsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
  import { onMount } from 'svelte';
  import { inputState, validatedState } from '$/util/state.svelte';
  import './monaco-icons.css';

  const { onUpdate }: EditorProps = $props();

  let divElement: HTMLDivElement | undefined = $state();
  let editor: monaco.editor.IStandaloneCodeEditor | undefined;
  let editorOptions = {
    minimap: {
      enabled: false
    },
    overviewRulerLanes: 0,
    glyphMargin: false,
    lineNumbersMinChars: 4
  } satisfies monaco.editor.IStandaloneEditorConstructionOptions;
  let currentText = '';
  let isUpdatingFromState = false;
  const applyEditorTheme = (currentMode: typeof mode.current) => {
    if (!editor) return;
    monaco.editor.setTheme(`mermaid${currentMode === 'dark' ? '-dark' : ''}`);
    divElement?.classList.toggle('mermaid-dark', currentMode === 'dark');
  };

  $effect(() => {
    applyEditorTheme(mode.current);
  });

  const jsonModel = monaco.editor.createModel(
    inputState.mermaid,
    'json',
    monaco.Uri.parse('internal://config.json')
  );
  const mermaidModel = monaco.editor.createModel(
    inputState.code,
    'mermaid',
    monaco.Uri.parse('internal://mermaid.mmd')
  );

  onMount(() => {
    self.MonacoEnvironment = {
      getWorker(_, label) {
        if (label === 'json') {
          return new monacoJsonWorker();
        }
        return new monacoEditorWorker();
      }
    };

    if (!divElement) {
      throw new Error('divEl is undefined');
    }

    monaco.json.jsonDefaults.setDiagnosticsOptions({
      validate: true,
      enableSchemaRequest: false
    });

    initEditor(monaco);
    editor = monaco.editor.create(divElement, editorOptions);

    editor.onDidChangeModelContent(({ isFlush }) => {
      const newText = editor?.getValue();
      if (newText === undefined || currentText === newText || isFlush || isUpdatingFromState) {
        return;
      }
      currentText = newText;
      onUpdate(currentText);
    });

    applyEditorTheme(mode.current);

    const resizeObserver = new ResizeObserver((entries) => {
      editor?.layout({
        height: entries[0].contentRect.height,
        width: entries[0].contentRect.width
      });
    });

    if (divElement.parentElement) {
      resizeObserver.observe(divElement);
    }

    return () => {
      resizeObserver.disconnect();
      jsonModel.dispose();
      mermaidModel.dispose();
      editor?.dispose();
    };
  });

  $effect(() => {
    const { editorMode = 'code', code, mermaid } = inputState;
    if (!editor) {
      return;
    }

    const model = editorMode === 'code' ? mermaidModel : jsonModel;

    if (editor.getModel()?.id !== model.id) {
      editor.setModel(model);
    }

    // Update editor text if it's different
    const newText = editorMode === 'code' ? code : mermaid;
    if (newText !== model.getValue()) {
      isUpdatingFromState = true;
      try {
        editor.setScrollTop(0);
        editor.pushUndoStop();
        editor.executeEdits('updateCode', [
          {
            range: model.getFullModelRange(),
            text: newText
          }
        ]);
        editor.pushUndoStop();
      } finally {
        isUpdatingFromState = false;
      }
    }
    currentText = newText;
  });

  const markers = $derived(validatedState.current.errorMarkers);
  const checkedCode = $derived(validatedState.current.code);
  const checkedConfig = $derived(validatedState.current.mermaid);
  $effect(() => {
    const model = inputState.editorMode === 'config' ? jsonModel : mermaidModel;
    const current = checkedCode === inputState.code && checkedConfig === inputState.mermaid;
    monaco.editor.setModelMarkers(model, 'mermaid', current ? markers : []);
  });
</script>

<div class="editor-frame relative h-full min-h-0 grow overflow-hidden">
  <div bind:this={divElement} id="editor" class="h-full w-full"></div>
</div>

<style>
  .editor-frame:has(:global(.context-view .workbench-hover.compact)) {
    overflow: visible;
  }

  /* 分栏组件以内联样式裁切内容，按钮提示出现时允许它越过边界。 */
  :global([data-pane]:has(#editor .context-view .workbench-hover.compact)),
  :global([data-pane-group]:has(#editor .context-view .workbench-hover.compact)) {
    overflow: visible !important;
  }

  .editor-frame :global(.context-view:has(.workbench-hover.compact)) {
    min-width: max-content;
    pointer-events: none;
  }

  .editor-frame
    :global(
      .find-widget
        :is(
          .codicon-find-previous-match,
          .codicon-find-next-match,
          .codicon-find-selection,
          .codicon-widget-close
        )
    ) {
    width: 20px;
    height: 20px;
    padding: 0;
  }

  .editor-frame :global(.find-widget .codicon-find-selection) {
    display: grid;
    margin-left: 3px;
    place-items: center;
  }

  .editor-frame :global(.find-widget > .button.codicon-widget-close) {
    /* 查找行从顶部 3px 开始，高 25px。 */
    top: 5.5px;
    right: 6px;
  }
</style>
