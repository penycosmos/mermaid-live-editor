<script lang="ts">
  import { asset } from '$app/paths';
  import Actions from '$/components/Actions.svelte';
  import GlassLens from '$/components/GlassLens.svelte';
  import Editor from '$/components/Editor.svelte';
  import DiagramContextMenu from '$/components/DiagramContextMenu.svelte';
  import DiagramThemes from '$/components/DiagramThemes.svelte';
  import History from '$/components/History/History.svelte';
  import HistoryTools from '$/components/History/HistoryTools.svelte';
  import { addAutoEntry, startAutoSave } from '$/components/History/historyState.svelte';
  import Preset from '$/components/Preset.svelte';
  import Share from '$/components/Share.svelte';
  import ThemeIcon from '$/components/ThemeIcon.svelte';
  import View from '$/components/View.svelte';
  import PanZoomToolbar from '$/components/PanZoomToolbar.svelte';
  import WheelMode from '$/components/WheelMode.svelte';
  import * as Tooltip from '$/components/ui/tooltip';
  import SyncRoughToolbar from '$/components/SyncRoughToolbar.svelte';
  import { Button, buttonVariants } from '$/components/ui/button';
  import { PaneGroup, Pane, PaneResizer } from 'paneforge';
  import { DIAGRAM_LABELS, TID } from '$/constants';
  import { detectDiagramType } from '$/util/mermaid';
  import { panelScrollbars } from '$/util/panelScrollbars';
  import { PanZoomState } from '$/util/panZoom';
  import {
    defaultState,
    getCodeRevision,
    inputState,
    themePreferences,
    useManualConfig,
    replaceInputState,
    replaceCode,
    updateCodeStore,
    validatedState
  } from '$/util/state.svelte';
  import { downloadFile, initHandler } from '$/util/util';
  import { notify } from '$/util/notify';
  import { userPrefersMode, setMode } from 'mode-watcher';
  import { onDestroy, onMount, tick } from 'svelte';
  import { prefersReducedMotion } from 'svelte/motion';
  import { MediaQuery } from 'svelte/reactivity';
  import Code2 from 'lucide-svelte/icons/code-2';
  import Palette from 'lucide-svelte/icons/palette';
  import LayoutTemplate from 'lucide-svelte/icons/layout-template';
  import HistoryIcon from 'lucide-svelte/icons/history';
  import FolderOpen from 'lucide-svelte/icons/folder-open';
  import FilePlus2 from 'lucide-svelte/icons/file-plus-2';
  import Save from 'lucide-svelte/icons/save';
  import X from 'lucide-svelte/icons/x';
  import ShieldCheck from 'lucide-svelte/icons/shield-check';
  import Check from 'lucide-svelte/icons/check';
  import AlertCircle from 'lucide-svelte/icons/alert-circle';

  const nextModes = { system: 'dark', dark: 'light', light: 'system' } as const;
  const modeNames = { system: '跟随系统', dark: '深色主题', light: '浅色主题' };
  const nextMode = $derived(nextModes[userPrefersMode.current]);
  const themeHint = $derived(
    `当前为${modeNames[userPrefersMode.current]}，切换为${modeNames[nextMode]}`
  );

  type Panel = (typeof panels)[number]['id'];
  let panel = $state<Panel | null>(null);
  let panelOpen = $state(false);
  let panelSize = $state(30);
  let editorOpened = $state(false);
  const showPanel = (id: Panel) => {
    panel = id;
    panelOpen = true;
    if (id === 'code') editorOpened = true;
  };
  const closePanel = () => {
    document.querySelector<HTMLButtonElement>('.rail-button[aria-pressed="true"]')?.focus();
    panelOpen = false;
  };
  // After a modal closes, rotation may only emit resize for an intermediate viewport.
  const compactLayout = new MediaQuery('(width < 48rem)');
  const isMobile = $derived(compactLayout.current);
  // On narrow screens allow room for the filename and the footer readouts.
  const tipOffset = $derived(isMobile ? 34 : 4);
  const dockTipOffset = $derived(isMobile ? 64 : 4);
  let folded = $state(true);
  let focusView = $state(false);
  const toggleHeader = (event: MouseEvent) => {
    folded = !folded;
    if (prefersReducedMotion.current || !(event.currentTarget instanceof HTMLElement)) return;
    event.currentTarget.animate([{ scale: 0.86 }, { scale: 1.08, offset: 0.55 }, { scale: 1 }], {
      duration: 360,
      easing: 'ease-out'
    });
  };
  const toggleFocus = async (button: HTMLElement) => {
    focusView = !focusView;
    if (focusView) return;
    await tick();
    if (isMobile && panelOpen) {
      document.querySelector<HTMLButtonElement>('.rail-button[aria-pressed="true"]')?.focus();
    } else {
      button.focus({ preventScroll: true });
    }
  };
  let fileInput: HTMLInputElement;
  let fileReadId = 0;
  const defaultName = '未命名图表.mmd';
  let fileName = $state(defaultName);
  let diagramView: View;
  let actions: Actions;
  const panZoomState = new PanZoomState();
  const panels = [
    { id: 'code', title: '代码编辑', icon: Code2 },
    { id: 'templates', title: '图表模板', icon: LayoutTemplate },
    { id: 'themes', title: '图表主题', icon: Palette },
    { id: 'history', title: '本地历史', icon: HistoryIcon }
  ] as const;
  const panelIndex = $derived(panels.findIndex((item) => item.id === panel));

  const frameWindow = 500;
  let fps = $state(0);
  let frameCount = 0;
  let lastFrame = -1;
  let frameTimer: number | undefined;

  const resetFrameRate = () => {
    window.clearInterval(frameTimer);
    frameTimer = undefined;
    frameCount = 0;
    fps = 0;
  };

  const countFrame = () => {
    // 图表替换和视口调整可能在同一帧完成，只计一次。
    const time = document.timeline.currentTime;
    if (document.hidden || typeof time !== 'number' || time === lastFrame) return;
    if (frameTimer !== undefined && time - lastFrame >= frameWindow) resetFrameRate();
    lastFrame = time;
    if (frameTimer !== undefined) {
      frameCount++;
      return;
    }
    // 首帧只记录起点，短暂拖拽结束后的静止时间不计入帧率。
    let start = time;
    frameTimer = window.setInterval(() => {
      if (!frameCount) return resetFrameRate();
      fps = Math.round((frameCount * 1000) / (lastFrame - start));
      start = lastFrame;
      frameCount = 0;
    }, frameWindow);
  };

  const newDiagram = () => {
    addAutoEntry();
    replaceInputState({ ...defaultState });
    fileName = defaultName;
    showPanel('code');
  };
  const openFile = async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const readId = ++fileReadId;
    const revision = getCodeRevision();
    const isCurrent = () => readId === fileReadId && revision === getCodeRevision();
    try {
      if (!/\.mmd$/i.test(file.name)) throw new Error('请选择 .mmd 源码文件');
      const code = await file.text();
      if (!isCurrent()) return;
      replaceCode(code);
      fileName = file.name;
      showPanel('code');
    } catch (error) {
      if (isCurrent())
        notify(error instanceof Error ? error.message : '读取文件失败，当前图表已保留');
    } finally {
      if (readId === fileReadId) fileInput.value = '';
    }
  };
  const saveSource = () =>
    downloadFile(fileName, new Blob([inputState.code], { type: 'text/plain;charset=utf-8' }));

  const fileActions = [
    { name: '新建图表', label: '新建', icon: FilePlus2, onclick: newDiagram },
    { name: '打开文件', label: '打开', icon: FolderOpen, onclick: () => fileInput.click() },
    { name: '保存源码', label: '保存源码', icon: Save, onclick: saveSource }
  ];

  const pasteDiagram = (event: ClipboardEvent) => {
    if (focusView || event.defaultPrevented || !(event.target instanceof Element)) return;
    if (event.target !== document.body && !event.target.closest('.canvas-shell')) return;
    if (event.target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])'))
      return;
    const code = event.clipboardData?.getData('text/plain');
    if (!code || !detectDiagramType(code, {})) return;
    event.preventDefault();
    if (code === inputState.code) return;
    replaceCode(code);
    fileName = defaultName;
  };

  onMount(initHandler);
  onMount(startAutoSave);
  onDestroy(resetFrameRate);
  onDestroy(() => fileReadId++);
</script>

<svelte:window onpaste={pasteDiagram} />
<svelte:document onvisibilitychange={resetFrameRate} />

<div
  class="t-page workspace flex h-full flex-col overflow-clip"
  class:focus-view={focusView}
  class:show-grid={validatedState.current.grid}>
  <GlassLens />
  <header
    inert={focusView}
    class:folded
    class="workspace-header pointer-events-none relative z-10 flex shrink-0 items-center">
    <div class="glass brand-tools pointer-events-auto grid min-w-0 items-center">
      <h1 class="sr-only">Mermaid 离线编辑器</h1>
      <button
        class="brand-toggle grid size-11 place-items-center"
        aria-label={folded ? '展开顶部工具栏' : '收起顶部工具栏'}
        aria-expanded={!folded}
        aria-controls="file-actions"
        onclick={toggleHeader}>
        <img class="brand-mark" src={`${asset('/favicon.svg')}?v=tidal`} alt="" draggable="false" />
      </button>
      <div class="brand-reveal" inert={folded} id="file-actions">
        <div class="brand-actions flex items-center">
          <p
            class="hidden max-w-60 truncate px-3 text-[15px] font-semibold md:block"
            title={fileName}>
            {fileName}
          </p>
          <span class="mx-1 hidden h-5 w-px shrink-0 bg-border md:block"></span>
          <Tooltip.Provider delayDuration={200} disableHoverableContent ignoreNonKeyboardFocus>
            {#each fileActions as { name, label, icon: Icon, onclick } (name)}
              <Tooltip.Root>
                <Tooltip.Trigger
                  {onclick}
                  aria-label={name}
                  class={buttonVariants({ variant: 'ghost', size: 'icon' })}
                  ><Icon /></Tooltip.Trigger>
                <Tooltip.Content strategy="fixed" side="bottom" sideOffset={tipOffset}
                  >{label}</Tooltip.Content>
              </Tooltip.Root>
            {/each}
            <Tooltip.Root>
              <Tooltip.Trigger
                class={buttonVariants({ variant: 'ghost', size: 'icon' })}
                data-testid={TID.themeToggleButton}
                aria-label={themeHint}
                onclick={() => setMode(nextMode)}><ThemeIcon /></Tooltip.Trigger>
              <Tooltip.Content strategy="fixed" side="bottom" sideOffset={tipOffset}
                >{themeHint}</Tooltip.Content>
            </Tooltip.Root>
            <Share {tipOffset} />
            <Actions
              {tipOffset}
              bind:this={actions}
              getDiagram={() => diagramView.getExportDiagram()} />
          </Tooltip.Provider>
        </div>
      </div>
    </div>
    <div class="glass local-note max-w-full text-xs" inert={folded}>
      <span class="hidden items-center gap-1.5 md:flex"
        ><ShieldCheck size={15} />数据仅保存在本机</span>
      <span class="block truncate md:hidden">{fileName}</span>
    </div>
    <input
      class="hidden"
      type="file"
      accept=".mmd"
      bind:this={fileInput}
      onchange={openFile}
      data-testid="source-file-input"
      aria-label="打开 Mermaid 源码" />
  </header>

  <div class="relative min-h-0 min-w-0 flex-1">
    <PaneGroup direction="horizontal" class="flex h-full w-full">
      <Pane
        order={0}
        defaultSize={panelSize}
        minSize={22}
        maxSize={55}
        onResize={(size) => (panelSize = size)}
        class={`glass panel-drawer z-10 ${isMobile ? 'panel-mobile inset-0' : 'panel-desktop'}`}
        style={`--panel-size: calc((100% - 1px) * ${panelSize / 100})`}
        inert={!panelOpen}>
        <aside inert={focusView} id="workspace-panel" class="flex h-full min-h-0 flex-col">
          {@render panelContent()}
        </aside>
      </Pane>
      <PaneResizer
        aria-label="调整侧栏宽度"
        class="panel-divider relative z-20 hidden w-px items-center justify-center after:absolute after:inset-y-0 after:left-1/2 after:w-3 after:-translate-x-1/2 focus-visible:outline-none md:flex"
        disabled={isMobile || !panelOpen || focusView}
        inert={isMobile || !panelOpen || focusView} />
      <Pane order={1} minSize={35} class="canvas-pane min-w-0">{@render canvas()}</Pane>
    </PaneGroup>
  </div>
  <footer
    inert={focusView}
    class="workspace-footer pointer-events-none z-20 grid shrink-0 items-center text-xs text-muted-foreground">
    <div class="glass readout pointer-events-auto">
      <button
        class="t-press syntax-status flex flex-col items-center justify-center gap-1"
        onclick={() => showPanel('code')}
        aria-label={validatedState.current.error ? '查看图表错误' : '查看图表代码'}>
        <span class="flex items-center gap-1 font-medium text-foreground">
          {#if validatedState.current.error}
            <AlertCircle size={15} class="text-destructive" />查看错误
          {:else}
            <Check size={16} strokeWidth={2.5} class="syntax-ok text-accent" />语法通过
          {/if}
        </span>
        <span class="max-w-full truncate">
          {DIAGRAM_LABELS[validatedState.current.diagramType ?? ''] ?? 'Mermaid 图表'} · {inputState.code.split(
            '\n'
          ).length} 行
        </span>
      </button>
    </div>
    <nav aria-label="工作区工具" class="tool-rail pointer-events-auto">
      <div class="glass canvas-dock flex items-center justify-center p-1">
        <Tooltip.Provider delayDuration={200} disableHoverableContent ignoreNonKeyboardFocus>
          <div class="rail-tools relative flex" style:--slot={Math.max(0, panelIndex)}>
            {#each panels as item (item.id)}
              <Tooltip.Root>
                <Tooltip.Trigger
                  class="rail-button"
                  aria-label={item.title}
                  aria-pressed={panelOpen && panel === item.id}
                  onclick={() =>
                    panelOpen && panel === item.id ? closePanel() : showPanel(item.id)}>
                  <item.icon size={18} />
                </Tooltip.Trigger>
                <Tooltip.Content strategy="fixed" sideOffset={dockTipOffset}
                  >{item.title}</Tooltip.Content>
              </Tooltip.Root>
            {/each}
            <SyncRoughToolbar tipOffset={dockTipOffset} />
          </div>
        </Tooltip.Provider>
      </div>
    </nav>
    <div class="glass readout mode-readout pointer-events-auto flex items-center justify-self-end">
      <Tooltip.Provider delayDuration={200} disableHoverableContent
        ><WheelMode {panZoomState} /></Tooltip.Provider>
      <span class="h-5 w-px bg-border"></span>
      {@render frameRate()}
    </div>
  </footer>
</div>

{#snippet panelContent()}
  <div
    class:editor-heading={panel === 'code'}
    class:history-heading={panel === 'history'}
    class="flex h-14 shrink-0 items-center justify-between border-b pr-2 pl-4">
    {#key panel}<h2 class="text-sm font-semibold">{panels[panelIndex]?.title}</h2>{/key}
    {#if panel === 'code'}
      <div
        role="tablist"
        aria-label="编辑内容"
        class="editor-tabs relative grid min-w-0 grid-cols-2 rounded-lg bg-muted p-1">
        {#each [['code', '图表代码'], ['config', '渲染配置']] as [id, label] (id)}
          <button
            role="tab"
            aria-selected={validatedState.current.editorMode === id}
            class="code-tab relative h-11 rounded-md text-xs font-medium"
            onclick={() => updateCodeStore({ editorMode: id as 'code' | 'config' })}
            >{label}</button>
        {/each}
      </div>
    {:else if panel === 'history'}
      <HistoryTools />
    {/if}
    <Button variant="ghost" size="icon" class="size-11" title="收起侧栏" onclick={closePanel}
      ><X size={16} /></Button>
  </div>
  <div class="panel-content min-h-0 flex-1" {@attach panelScrollbars}>
    {#if editorOpened}
      <div
        class="flex h-full min-h-0 flex-col"
        style={panel === 'code' ? undefined : 'display: none'}>
        {#if validatedState.current.editorMode === 'config'}
          {@const manual = themePreferences.current.manual}
          <div
            class="config-hint flex items-center justify-between gap-2 px-4 pt-2 text-xs text-muted-foreground">
            {#if manual}
              已启用手动配色。
            {:else if themePreferences.current.enabled}
              主题会覆盖手动修改的配色。
            {:else}
              默认配色跟随明暗外观。
            {/if}
            <Button
              variant="outline"
              size="sm"
              class="h-11 md:h-8"
              onclick={manual ? () => showPanel('themes') : useManualConfig}
              >{manual ? '选择主题' : '改用手动配置'}</Button>
          </div>
        {/if}
        <div class="editor-body min-h-0 flex-1"><Editor {isMobile} /></div>
      </div>
    {/if}
    {#if panel === 'templates'}
      <Preset />
    {:else if panel === 'themes'}
      <DiagramThemes />
    {:else if panel === 'history'}
      <History />
    {/if}
  </div>
{/snippet}

{#snippet frameRate()}
  <span
    class="frame-rate flex items-center justify-center gap-1 text-xs tabular-nums select-none"
    title="画布帧率，每半秒更新一次，静止时为 0">
    <span class="font-medium text-foreground">{fps}</span>
    <span class="text-[10px] text-muted-foreground">FPS</span>
  </span>
{/snippet}

{#snippet canvas()}
  <div class="canvas-shell relative h-full" inert={!focusView && isMobile && panelOpen}>
    <DiagramContextMenu
      disabled={focusView}
      exportDiagram={(format) => actions.exportDiagram(format)}
      reset={() => panZoomState.reset()}>
      <View bind:this={diagramView} {panZoomState} shouldShowGrid={false} onFrame={countFrame} />
    </DiagramContextMenu>
    <div class="zoom-position fixed">
      <div class="glass zoom-dock p-1">
        <PanZoomToolbar {panZoomState} {focusView} onFocusView={toggleFocus} />
      </div>
    </div>
  </div>
{/snippet}
