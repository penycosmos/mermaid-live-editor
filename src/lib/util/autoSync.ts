// 每个画布只保留正在绘制的一版和最新的待绘版本。
export class RenderQueue {
  private next?: () => Promise<void>;
  private running?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;

  schedule(draw: () => Promise<void>, delay = 0) {
    this.cancel();
    this.next = draw;
    if (delay) this.timer = setTimeout(() => this.flush(), delay);
    else void this.flush();
  }

  cancel() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.next = undefined;
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.next && !this.running) {
      this.running = Promise.resolve().then(async () => {
        try {
          while (this.next && this.timer === undefined) {
            const draw = this.next;
            this.next = undefined;
            await draw();
          }
        } finally {
          this.running = undefined;
        }
      });
    }
    return this.running;
  }
}
