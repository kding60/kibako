/** Whether a pane is worth drawing again: one behind another tab waits until it is looked at. */
export class Redraw {
  private latest = 0;
  private drawn = false;
  /** Something changed while the pane was out of sight. */
  stale = false;

  /** Starts a drawing; null when it can wait. The function says whether this is still the newest one. */
  start(pane: HTMLElement): (() => boolean) | null {
    if (this.drawn && !pane.isShown()) {
      this.stale = true;
      return null;
    }
    this.latest += 1;
    const run = this.latest;
    return () => {
      if (run !== this.latest) return false;
      this.drawn = true;
      this.stale = false;
      return true;
    };
  }

  /** The pane is gone: nothing that was started may finish. */
  stop(): void {
    this.latest += 1;
  }
}
