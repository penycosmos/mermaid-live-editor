import type { State } from '$/types';
import Hammer from 'hammerjs';
import type { Point } from 'mermaid/dist/types.js';
import panzoom from 'svg-pan-zoom';
type Pointer = Pick<WheelEvent, 'clientX' | 'clientY'>;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 12;
const WHEEL_DURATION = 100;
const WHEEL_IDLE = 200;
export type WheelRenderMode = 'crisp' | 'smooth';

export class PanZoomState {
  private pzoom?: typeof panzoom;
  private svg?: SVGSVGElement;
  private listeners?: AbortController;
  private pendingChange = false;
  private frame?: number;
  private dragStart?: Point;
  private renderMode: WheelRenderMode = 'smooth';
  private preview?: {
    basePan: Point;
    baseZoom: number;
    committing: boolean;
    inverseScreen: SVGMatrix;
    mode: WheelRenderMode;
    pan: Point;
    restore: () => void;
    zoom: number;
  };
  private wheel?: Pointer & {
    direction: number;
    lastFrame: number;
    lastInput: number;
    remaining: number;
    target: number;
  };
  private isDirty = false;
  private readonly resizeObserver = new ResizeObserver(() => this.resize());

  constructor(private readonly dockInset = 0) {}

  public isPanEnabled = true;
  public onPanZoomChange?: (pan: Point, zoom: number) => void;

  public updateElement(
    diagramView: SVGSVGElement,
    { pan, zoom }: Partial<Pick<State, 'pan' | 'zoom' | 'rough'>>
  ) {
    this.destroy();
    if (!diagramView.isConnected) return;
    this.svg = diagramView;
    this.listeners = new AbortController();
    const signal = this.listeners.signal;
    const container = diagramView.parentElement;
    const eventTarget = container ?? diagramView;
    // 保持层叠上下文和裁切边界稳定，避免每次开始缩放都触发整页布局。
    if (container) {
      const containerOverflow = container.style.overflow;
      const { isolation, overflow } = diagramView.style;
      container.style.overflow = 'hidden';
      Object.assign(diagramView.style, { isolation: 'isolate', overflow: 'visible' });
      signal.addEventListener('abort', () => {
        container.style.overflow = containerOverflow;
        Object.assign(diagramView.style, { isolation, overflow });
      });
    }
    const markChanged = () => {
      if (signal.aborted) return;
      this.isDirty = true;
      this.pendingChange = true;
    };
    let hammer: HammerManager | undefined;
    this.pzoom = panzoom(diagramView, {
      customEventsHandler: {
        haltEventListeners: ['touchstart', 'touchend', 'touchmove', 'touchleave', 'touchcancel'],
        init: ({ instance }) => {
          let initialScale = 1;
          let previousX = 0;
          let previousY = 0;
          hammer = new Hammer(eventTarget);
          hammer.get('pinch').set({ enable: true });
          hammer.on('hammer.input', this.handleMouseDrag);
          hammer.on('panstart panmove pinchstart pinchmove', (event) => {
            const pinch = event.type.startsWith('pinch');
            if (!pinch && event.pointerType === 'mouse') return;
            if (event.type.endsWith('start')) {
              this.finishInteraction();
              if (pinch) initialScale = instance.getZoom();
              previousX = previousY = 0;
            }
            if (pinch) instance.zoomAtPoint(initialScale * event.scale, event.center);
            // Hammer reports cumulative deltas, including the center movement during pinch.
            instance.panBy({ x: event.deltaX - previousX, y: event.deltaY - previousY });
            previousX = event.deltaX;
            previousY = event.deltaY;
          });
          eventTarget.addEventListener('touchmove', (event) => event.preventDefault(), {
            passive: false,
            signal
          });
        },
        destroy: () => hammer?.destroy()
      },
      dblClickZoomEnabled: false,
      // The library only uses EventTarget methods here; its typings require an SVGElement.
      eventsListenerElement: eventTarget as unknown as SVGElement,
      maxZoom: MAX_ZOOM,
      minZoom: MIN_ZOOM,
      mouseWheelZoomEnabled: false,
      onPan: markChanged,
      onUpdatedCTM: () => {
        if (signal.aborted || !diagramView.isConnected || !this.pzoom) return;
        if (this.preview?.committing) this.clearPreview();
        if (!this.pendingChange) return;
        this.pendingChange = false;
        // Pan and zoom can both change several times before the SVG paints.
        this.onPanZoomChange?.(this.pzoom.getPan(), this.pzoom.getZoom());
      },
      onZoom: markChanged
    });

    eventTarget.addEventListener('wheel', this.handleWheel as EventListener, {
      passive: false,
      signal
    });
    eventTarget.addEventListener('pointerdown', this.finishInteraction, { capture: true, signal });
    window.addEventListener('blur', this.finishInteraction, { signal });

    this.resizeObserver.observe(diagramView);

    if (pan && zoom && Number.isFinite(zoom) && Number.isFinite(pan.x) && Number.isFinite(pan.y)) {
      this.restorePanZoom(pan, zoom);
    } else {
      this.reset();
    }

    // Position the initial view before disabling gestures.
    if (!this.isPanEnabled) {
      this.pzoom.disableZoom();
      this.pzoom.disablePan();
    }
    // 第二次适配会影响 SVG 矩阵的舍入，保持初始画面和分享链接中的坐标一致。
    if (pan === undefined && zoom === undefined) this.reset();
  }

  public cancelPendingChanges() {
    this.clearPreview();
    this.finishInteraction();
    this.pendingChange = false;
  }

  public get wheelRenderMode() {
    return this.renderMode;
  }

  public get isWheelZooming() {
    return !!this.wheel;
  }

  public setWheelRenderMode(mode: WheelRenderMode) {
    if (mode === this.renderMode) return;
    this.finishInteraction();
    this.renderMode = mode;
  }

  private finishInteraction = () => {
    if (this.frame !== undefined) {
      cancelAnimationFrame(this.frame);
      if (this.dragStart) this.showPreview();
    }
    this.frame = undefined;
    if (this.dragStart && this.isPanEnabled) this.pzoom?.enablePan();
    this.dragStart = undefined;
    this.wheel = undefined;
    this.commitPreview();
  };

  private handleMouseDrag = (event: HammerInput) => {
    if (event.pointerType !== 'mouse' || !this.isPanEnabled || !this.pzoom) return;
    if (event.isFirst) {
      // 鼠标由预览接管，避免同一次移动又触发原生 SVG 平移。
      this.pzoom.disablePan();
      this.dragStart = this.pzoom.getPan();
      return;
    }
    if (!this.dragStart) return;
    if (event.isFinal) return this.finishInteraction();

    // 平移整张图，避免逐帧重绘所有节点的阴影和文字。
    const pan = { x: this.dragStart.x + event.deltaX, y: this.dragStart.y + event.deltaY };
    this.beginPreview('smooth');
    if (!this.preview || this.preview.committing) {
      this.pzoom.pan(pan);
      return;
    }
    this.preview.pan = pan;
    if (this.frame === undefined) this.frame = requestAnimationFrame(this.showPreview);
  };

  private handleWheel = (event: WheelEvent) => {
    if (
      this.dragStart ||
      !this.isPanEnabled ||
      !this.pzoom ||
      !this.svg?.isConnected ||
      event.buttons
    )
      return;
    // Normalize pixel, line and page deltas to the same wheel step.
    const unit = [100, 3, 1][event.deltaMode];
    const steps = -event.deltaY / unit;
    if (!Number.isFinite(steps) || steps === 0) return;
    event.preventDefault();
    const from = this.preview?.zoom ?? this.pzoom.getZoom();
    const direction = Math.sign(steps);
    // Accumulate notches regardless of their timing; reverse from the current view.
    const base = this.wheel?.direction === direction ? this.wheel.target : from;
    const target = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, base * 1.1 ** steps));
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.finishInteraction();
      const point = this.pointerInSvg(event);
      if (point) this.pzoom.zoomAtPoint(target, point);
      return;
    }
    if (target === (this.wheel?.target ?? from)) return;
    const now = performance.now();
    const interval = this.wheel ? now - this.wheel.lastInput : 0;
    this.wheel = {
      clientX: event.clientX,
      clientY: event.clientY,
      direction,
      lastFrame: this.wheel?.lastFrame ?? now,
      lastInput: now,
      // 滚轮每格间隔较长时，让动画覆盖下一格，并留出少量时间应对输入抖动。
      remaining: Math.min(WHEEL_IDLE, Math.max(WHEEL_DURATION, interval * 1.25)),
      target
    };
    if (this.frame === undefined) this.frame = requestAnimationFrame(this.animateWheel);
  };

  private animateWheel = (timestamp: number) => {
    this.frame = undefined;
    const wheel = this.wheel;
    if (!wheel || !this.pzoom || !this.svg?.isConnected) {
      this.cancelPendingChanges();
      return;
    }
    // 滚轮事件可能晚于当前帧的时间戳。沿用上一帧计时，避免高频输入使进度反复归零。
    const elapsed = Math.max(0, timestamp - wheel.lastFrame);
    wheel.lastFrame = timestamp;
    if (wheel.remaining > 0 && elapsed > 0) {
      const progress = Math.min(1, elapsed / wheel.remaining);
      const from = this.preview?.zoom ?? this.pzoom.getZoom();
      const zoom =
        progress === 1 ? wheel.target : from * (wheel.target / from) ** (1 - (1 - progress) ** 3);
      if (zoom !== from) this.applyWheelZoom(zoom, wheel);
    }
    wheel.remaining -= elapsed;
    // 短暂停顿时保留预览，避免相邻两次滚动之间重绘整张图。
    if (wheel.remaining > 0 || (this.preview && timestamp - wheel.lastInput < WHEEL_IDLE)) {
      this.frame = requestAnimationFrame(this.animateWheel);
      return;
    }
    this.wheel = undefined;
    this.commitPreview();
  };

  private applyWheelZoom(zoom: number, pointer: Pointer) {
    this.beginPreview(this.renderMode);
    const point = this.pointerInSvg(pointer);
    if (point && this.preview && !this.preview.committing) {
      const preview = this.preview;
      const ratio = zoom / preview.zoom;
      preview.pan = {
        x: point.x + (preview.pan.x - point.x) * ratio,
        y: point.y + (preview.pan.y - point.y) * ratio
      };
      preview.zoom = zoom;
      this.showPreview();
    } else if (point) {
      this.pzoom?.zoomAtPoint(zoom, point);
    }
  }

  private showPreview = () => {
    this.frame = undefined;
    const preview = this.preview;
    if (!preview || !this.svg?.isConnected) return;
    const scale = preview.zoom / preview.baseZoom;
    const x = preview.pan.x - preview.basePan.x * scale;
    const y = preview.pan.y - preview.basePan.y * scale;
    // 二维变换让浏览器按当前倍率绘制矢量，只有流畅模式才复用合成层。
    this.svg.style.transform =
      preview.mode === 'crisp'
        ? `matrix(${scale},0,0,${scale},${x},${y})`
        : `matrix3d(${scale},0,0,0,0,${scale},0,0,0,0,1,0,${x},${y},0,1)`;
    this.isDirty = true;
    this.onPanZoomChange?.({ ...preview.pan }, preview.zoom);
  };

  private pointerInSvg({ clientX, clientY }: Pointer) {
    const inverse = this.preview?.inverseScreen ?? this.svg?.getScreenCTM()?.inverse();
    if (!inverse || !this.svg) return;
    const point = this.svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    return point.matrixTransform(inverse);
  }

  private beginPreview(mode: WheelRenderMode) {
    if (this.preview || !this.svg || !this.pzoom) return;
    const svg = this.svg;
    const matrix = svg.getScreenCTM();
    if (!svg.parentElement || !matrix) return;
    // shortcut: custom root transforms use vector updates; compose them if cached zoom is needed.
    const transform = getComputedStyle(svg).transform;
    if (transform && transform !== 'none') return;
    const { transform: inlineTransform, transformOrigin, willChange } = svg.style;
    const pan = this.pzoom.getPan();
    const zoom = this.pzoom.getZoom();
    this.preview = {
      basePan: pan,
      baseZoom: zoom,
      committing: false,
      inverseScreen: matrix.inverse(),
      mode,
      pan,
      restore: () => {
        Object.assign(svg.style, {
          transform: inlineTransform,
          transformOrigin,
          willChange
        });
      },
      zoom
    };
    Object.assign(svg.style, {
      transformOrigin: '0 0',
      willChange: mode === 'smooth' ? 'transform' : 'auto'
    });
  }

  private commitPreview() {
    const preview = this.preview;
    if (!preview || preview.committing || !this.pzoom) return;
    const pan = this.pzoom.getPan();
    const zoomChanged = preview.zoom !== this.pzoom.getZoom();
    if (!zoomChanged && preview.pan.x === pan.x && preview.pan.y === pan.y) {
      this.clearPreview();
      return;
    }
    preview.committing = true;
    if (zoomChanged) this.pzoom.zoom(preview.zoom);
    this.pzoom.pan(preview.pan);
    // The preview already published this camera; clear CSS only after the native SVG commit.
    this.pendingChange = false;
  }

  private clearPreview() {
    this.preview?.restore();
    this.preview = undefined;
  }

  public destroy() {
    this.cancelPendingChanges();
    this.listeners?.abort();
    this.listeners = undefined;
    this.resizeObserver.disconnect();
    this.svg = undefined;
    this.pzoom?.destroy();
    this.pzoom = undefined;
  }

  public restorePanZoom(pan: Point, zoom: number) {
    this.finishInteraction();
    if (!this.pzoom) {
      console.error('PanZoomState.restorePanZoom: pzoom is not initialized');
      return;
    }
    this.pzoom.zoom(zoom);
    this.pzoom.pan(pan);
  }

  public resize() {
    this.finishInteraction();
    if (!this.pzoom) return;
    const { width, height } = this.pzoom.getSizes();
    this.pzoom.resize();
    if (!this.isDirty) return this.reset();
    // Preserve the user's zoom and center when a sidebar changes the viewport.
    const current = this.pzoom.getSizes();
    const x = (current.width - width) / 2;
    const y = (current.height - height) / 2;
    if (x || y) this.pzoom.panBy({ x, y });
  }

  public zoomIn() {
    this.finishInteraction();
    this.pzoom?.zoomIn();
  }

  public zoomOut() {
    this.finishInteraction();
    this.pzoom?.zoomOut();
  }

  public reset() {
    this.finishInteraction();
    if (!this.pzoom) return;
    this.pzoom.reset();
    // Only auto-fit keeps the diagram clear of the floating toolbar.
    const height = this.pzoom.getSizes().height;
    const zoom = this.dockInset ? Math.min(0.875, 1 - (this.dockInset + 8) / height) : 0.875;
    this.pzoom.zoom(Math.max(MIN_ZOOM, zoom));
    if (this.dockInset) this.pzoom.panBy({ x: 0, y: -Math.min(this.dockInset / 2, height * 0.4) });
    this.isDirty = false;
  }
}
