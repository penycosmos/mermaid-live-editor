<script lang="ts">
  import { PanZoomState } from '$/util/panZoom';
  import { parse } from '$/util/mermaid';
  import { prepareDiagram, renderAndPlaceDiagram } from '$/util/renderView';
  import {
    attachPreviewValidator,
    getCodeRevision,
    inputState,
    reportPreviewTime,
    updateCodeStore,
    validatedState,
    waitForValidation
  } from '$/util/state.svelte';
  import { RenderQueue } from '$/util/autoSync';
  import uniqueID from 'lodash-es/uniqueId';
  import type { MermaidConfig, RenderResult } from 'mermaid';
  import { mode } from 'mode-watcher';
  import { onMount, tick, untrack } from 'svelte';

  let {
    panZoomState = new PanZoomState(),
    shouldShowGrid = true,
    onFrame
  }: { panZoomState?: PanZoomState; shouldShowGrid?: boolean; onFrame?: () => void } = $props();
  let container: HTMLDivElement;
  let background = $state<string>();
  // Normalize CSS colors so transparent, #0000 and rgba(..., 0) share the board grid.
  const hasBackground = $derived.by(() => {
    if (!background) return false;
    const style = document.createElement('span').style;
    style.color = background;
    return (
      !!style.color &&
      style.color !== 'transparent' &&
      !/^rgba\(.+, 0\)$| \/ 0\)$/.test(style.color)
    );
  });
  let error = $state(false);
  let diagram: Awaited<ReturnType<typeof renderAndPlaceDiagram>>;
  interface Displayed {
    code: string;
    sourceConfig: string;
    panZoom?: boolean;
    diagram: NonNullable<typeof diagram>;
  }
  let displayed: Displayed | undefined;
  let labelEdit: ReturnType<typeof planLabelEdit>;

  function editableDiagram() {
    if (
      displayed?.sourceConfig === inputState.mermaid &&
      displayed.diagram.rough === inputState.rough &&
      displayed.panZoom === inputState.panZoom &&
      displayed.diagram.graphDiv.isConnected &&
      !inputState.updateDiagram
    )
      return displayed;
  }

  function planLabelEdit(code: string) {
    const base = editableDiagram();
    if (!base) return;
    const edit = base.diagram.prepareLabel?.(base.code, code);
    if (edit) return { code, base, ...edit };
  }

  const queue = new RenderQueue();
  let generation = 0;
  let prepared:
    { code: string; config: string; sourceConfig: string; result: RenderResult } | undefined;
  const hasDiagramType = $derived(!!validatedState.current.diagramType);
  const validatedCode = $derived(validatedState.current.code);
  const validatedConfig = $derived(validatedState.current.mermaid);
  const validationError = $derived(validatedState.current.error);

  onMount(() => {
    const detach = attachPreviewValidator(
      async (code, config, sourceConfig) => {
        const key = JSON.stringify(config);
        const planned = labelEdit;
        labelEdit = undefined;
        // 自动主题写回配置时复用同一份绘制结果。
        if (prepared?.code === code && prepared.config === key) {
          prepared.sourceConfig = sourceConfig;
          return prepared.result.diagramType;
        }
        prepared = undefined;
        const current = () =>
          container?.isConnected && code === inputState.code && sourceConfig === inputState.mermaid;
        const started = performance.now();
        const edit =
          planned?.code === code && planned.base === editableDiagram()
            ? planned
            : planLabelEdit(code);
        if (edit && key === JSON.stringify(JSON.parse(sourceConfig))) {
          // 其余源码已通过整图校验。只复查独立声明，失败则用原文完整绘制以获取准确行号。
          const checked = await parse(`flowchart TD\n${edit.statement}`).catch(() => undefined);
          if (!current()) return;
          if (checked?.diagramType === edit.base.diagram.diagramType) {
            labelEdit = edit;
            return checked.diagramType;
          }
        }
        const result = await prepareDiagram(code, config, uniqueID('graph-'), current);
        if (!result) return;
        reportPreviewTime(performance.now() - started);
        if (current()) prepared = { code, config: key, sourceConfig, result };
        return result.diagramType;
      },
      (code) => {
        labelEdit = planLabelEdit(code);
        return !!labelEdit;
      }
    );
    panZoomState.onPanZoomChange = (pan, zoom) => {
      if (inputState.zoom === zoom && inputState.pan?.x === pan.x && inputState.pan.y === pan.y)
        return;
      onFrame?.();
      updateCodeStore({ pan, zoom }, panZoomState.isWheelZooming);
    };
    return () => {
      detach();
      displayed = undefined;
      labelEdit = undefined;
      prepared = undefined;
      panZoomState.destroy();
      panZoomState.onPanZoomChange = undefined;
    };
  });

  $effect(() => {
    const revision = getCodeRevision();
    const { code, mermaid, rough, panZoom } = inputState;
    const checkedCode = validatedCode;
    const checkedConfig = validatedConfig;
    const problem = validationError;
    const id = ++generation;
    const isCurrent = () =>
      id === generation &&
      container?.isConnected &&
      revision === getCodeRevision() &&
      mermaid === inputState.mermaid &&
      rough === inputState.rough &&
      panZoom === inputState.panZoom;
    // 复用画布时保留滚轮、拖动中已显示的视口。换图时由 updateElement 接管。
    if (!untrack(editableDiagram)) panZoomState.cancelPendingChanges();
    diagram = undefined;
    error = !!problem;
    if (hasDiagramType && !problem && code === checkedCode && mermaid === checkedConfig) {
      const draw = async () => {
        if (!isCurrent()) return;
        // 只在校验结果发布后更新文字，复用视口、笔迹和导出副本。
        const edit = labelEdit;
        labelEdit = undefined;
        if (edit?.code === code && edit.base === editableDiagram()) {
          edit.apply();
          displayed = { ...edit.base, code };
          diagram = edit.base.diagram;
          onFrame?.();
          return;
        }
        const result =
          prepared?.code === code && prepared.sourceConfig === mermaid
            ? prepared.result
            : undefined;
        try {
          const scrollParent = container.parentElement?.parentElement;
          const scroll = scrollParent?.scrollTop;
          const next = await renderAndPlaceDiagram({
            code,
            config: JSON.parse(mermaid) as MermaidConfig,
            container,
            isCurrent,
            prepared: result,
            rough,
            viewId: uniqueID('graph-')
          });
          if (!isCurrent() || !next) return;
          diagram = next;
          displayed = { code, sourceConfig: mermaid, panZoom, diagram: next };
          onFrame?.();
          background = next.background;
          if (panZoom) {
            try {
              panZoomState.updateElement(next.graphDiv, inputState);
            } catch (cause) {
              console.error('画布缩放初始化失败', cause);
            }
          } else panZoomState.destroy();
          if (scrollParent && scroll) scrollParent.scrollTop = scroll;
        } catch (cause) {
          if (isCurrent()) {
            error = true;
            console.error('图表绘制失败', cause);
          }
        }
      };
      queue.schedule(draw);
    }
    return () => {
      generation++;
      queue.cancel();
    };
  });

  export async function getExportDiagram() {
    let version;
    do {
      await waitForValidation();
      await tick();
      version = generation;
      await queue.flush();
    } while (version !== generation || waitForValidation());
    if (!diagram?.graphDiv.isConnected || error) throw new Error('当前图表尚未成功绘制');
    return diagram;
  }
</script>

<div
  id="view"
  class:has-background={hasBackground}
  style:background-color={background}
  style:--diagram-background={background}
  class={['h-full w-full', shouldShowGrid && `grid-bg-${mode.current}`, error && 'opacity-50']}>
  <div id="container" bind:this={container} class="h-full overflow-auto"></div>
</div>
