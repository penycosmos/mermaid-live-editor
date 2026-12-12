import type { State } from '$/types';
import Hammer from 'hammerjs';
import type { Point } from 'mermaid/dist/types.js';
import panzoom from 'svg-pan-zoom';
type PanZoom = typeof panzoom;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 12;
const WHEEL_DURATION = 100;
const WHEEL_IDLE = 200;
export type WheelRenderMode = 'crisp' | 'smooth';

export class PanZoomState {
  private pzoom: PanZoom | undefined;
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
    pan: Point;
    restore: () => void;
    zoom: number;
  };
  private wheel?: {
    clientX: number;
    clientY: number;
    direction: number;
    lastFrame: number;
    lastInput: number;
    remaining: number;
    target: number;
  };
  private isDirty = false;
  private resizeObserver: ResizeObserver;

  public isPanEnabled: boolean;
  public onPanZoomChange?: (pan: Point, zoom: number) => void;

  constructor() {
    this.isPanEnabled = true;
    this.resizeObserver = new ResizeObserver(() => this.resize());
  }

  public updateElement(
    diagramView: SVGSVGElement,
    { pan, zoom, rough }: Partial<Pick<State, 'pan' | 'zoom' | 'rough'>>
  ) {
    this.destroy();
    if (!diagramView.isConnected) return;
    this.svg = diagramView;
    this.listeners = new AbortController();
    const signal = this.listeners.signal;
    const eventTarget = diagramView.parentElement ?? diagramView;
    const markChanged = () => {
      if (signal.aborted) return;
      this.isDirty = true;
      this.pendingChange = true;
    };
    let hammer: HammerManager | undefined;
    this.pzoom = panzoom(diagramView, {
      center: true,
      controlIconsEnabled: false,
      customEventsHandler: {
        haltEventListeners: ['touchstart', 'touchend', 'touchmove', 'touchleave', 'touchcancel'],
        init: (options) => {
          const instance = options.instance;
          let initialScale = 1;
          let pannedX = 0;
          let pannedY = 0;
          hammer = new Hammer(eventTarget);

          const resetPanned = () => {
            pannedX = 0;
            pannedY = 0;
          };
          const handlePan = (event: HammerInput) => {
            instance.panBy({ x: event.deltaX - pannedX, y: event.deltaY - pannedY });
            pannedX = event.deltaX;
            pannedY = event.deltaY;
          };

          hammer.get('pinch').set({ enable: true });
          if (!rough) hammer.on('hammer.input', this.handleMouseDrag);
          hammer.on('panstart panmove', (event) => {
            if (!rough && event.pointerType === 'mouse') return;
            if (event.type === 'panstart') {
              this.finishInteraction();
              resetPanned();
            }
            handlePan(event);
          });
          hammer.on('pinchstart pinchmove', (event) => {
            if (event.type === 'pinchstart') {
              this.finishInteraction();
              initialScale = instance.getZoom();
              resetPanned();
            }
            instance.zoomAtPoint(initialScale * event.scale, {
              x: event.center.x,
              y: event.center.y
            });
            handlePan(event);
          });
          eventTarget.addEventListener('touchmove', (event) => event.preventDefault(), {
            passive: false,
            signal
          });
        },
        destroy: function () {
          hammer?.destroy();
        }
      },
      // The library only uses EventTarget methods here; its typings require an SVGElement.
      eventsListenerElement: eventTarget as unknown as SVGElement,
      fit: true,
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
      onZoom: markChanged,
      panEnabled: true,
      zoomEnabled: true
    });

    this.pzoom.disableDblClickZoom();
    eventTarget.addEventListener('wheel', this.handleWheel as EventListener, {
      passive: false,
      signal
    });
    eventTarget.addEventListener('pointerdown', this.finishInteraction, { capture: true, signal });
    if (!rough) window.addEventListener('blur', this.finishInteraction, { signal });

    this.resizeObserver.disconnect();
    this.resizeObserver.observe(diagramView);

    if (pan && zoom && Number.isFinite(zoom) && Number.isFinite(pan.x) && Number.isFinite(pan.y)) {
      this.restorePanZoom(pan, zoom);
    } else {
      this.reset();
    }

    // we start out with both pan and zoom enabled so that the tool can auto position view refreshed
    // then set enable/disable pan based on state
    if (this.isPanEnabled) {
      this.pzoom.enablePan();
      this.pzoom.enableZoom();
    } else {
      this.pzoom.disableZoom();
      this.pzoom.disablePan();
    }

    if (pan === undefined && zoom === undefined) {
      this.reset();
    }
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
    if (event.isFinal) {
      this.finishInteraction();
      return;
    }

    // 平移整张图，避免逐帧重绘所有节点的阴影和文字。
    const pan = { x: this.dragStart.x + event.deltaX, y: this.dragStart.y + event.deltaY };
    this.beginPreview();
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
      this.zoomAtPointer(target, event);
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

  private applyWheelZoom(zoom: number, pointer: { clientX: number; clientY: number }) {
    if (this.renderMode === 'smooth') this.beginPreview();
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
    this.svg.style.transform = `matrix3d(${scale},0,0,0,0,${scale},0,0,0,0,1,0,${x},${y},0,1)`;
    this.isDirty = true;
    this.onPanZoomChange?.({ ...preview.pan }, preview.zoom);
  };

  private pointerInSvg({ clientX, clientY }: { clientX: number; clientY: number }) {
    const inverse = this.preview?.inverseScreen ?? this.svg?.getScreenCTM()?.inverse();
    if (!inverse || !this.svg) return;
    const point = this.svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    return point.matrixTransform(inverse);
  }

  private zoomAtPointer(zoom: number, pointer: { clientX: number; clientY: number }) {
    const point = this.pointerInSvg(pointer);
    if (point) this.pzoom?.zoomAtPoint(zoom, point);
  }

  private beginPreview() {
    if (this.preview || !this.svg || !this.pzoom) return;
    const svg = this.svg;
    const container = svg.parentElement;
    const matrix = svg.getScreenCTM();
    if (!container || !matrix) return;
    // shortcut: custom root transforms use vector updates; compose them if cached zoom is needed.
    const transform = getComputedStyle(svg).transform;
    if (transform && transform !== 'none') return;
    const { overflow, transform: inlineTransform, transformOrigin, willChange } = svg.style;
    const containerOverflow = container.style.overflow;
    const pan = this.pzoom.getPan();
    const zoom = this.pzoom.getZoom();
    this.preview = {
      basePan: pan,
      baseZoom: zoom,
      committing: false,
      inverseScreen: matrix.inverse(),
      pan,
      restore: () => {
        Object.assign(svg.style, {
          overflow,
          transform: inlineTransform,
          transformOrigin,
          willChange
        });
        container.style.overflow = containerOverflow;
      },
      zoom
    };
    container.style.overflow = 'hidden';
    svg.style.overflow = 'visible';
    svg.style.transformOrigin = '0 0';
    svg.style.willChange = 'transform';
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
    const previous = this.pzoom.getSizes();
    this.pzoom.resize();
    if (!this.isDirty) {
      this.reset();
    } else {
      const current = this.pzoom.getSizes();
      if (current.width !== previous.width || current.height !== previous.height) {
        // Preserve the user's zoom and center when a sidebar changes the viewport.
        this.pzoom.panBy({
          x: (current.width - previous.width) / 2,
          y: (current.height - previous.height) / 2
        });
      }
    }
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
    this.pzoom?.reset();
    // Zoom out a bit to avoid overlap with the toolbar
    this.pzoom?.zoom(0.875);
    this.isDirty = false;
  }
}
