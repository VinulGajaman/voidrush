import type { WebGPURenderer } from 'three/webgpu';

interface Timer { begin: bigint | null; finish: bigint | null; lost: boolean; promise: Promise<unknown> }
interface Backend { beginTimer(): Timer | null; endTimer(t: Timer | null): Promise<unknown> }

/**
 * How long the graphics card really works on a picture, in ms. The timer of Three.js counts from the first step to the last, with
 * all the waiting for the processor in between: a busy processor then looks like a slow graphics card, and making the picture
 * smaller does not help at all. Here every step counts by itself.
 */
export class Clock {
  private timer: Timer | null = null;
  constructor(private renderer: WebGPURenderer) {}
  begin() {
    const t = (this.timer = (this.renderer.backend as unknown as Backend).beginTimer()); if (!t) return; const all = { sum: 0n }; this.all = all; let from = 0n;
    // Each step hands in its begin and its end; with nothing to compare to, every one is handed in.
    Object.defineProperty(t, 'begin', { get: () => null, set: (v: bigint | null) => { if (v !== null) from = v; } });
    Object.defineProperty(t, 'finish', { get: () => null, set: (v: bigint | null) => { if (v !== null && v > from) all.sum += v - from; } });
  }
  private all = { sum: 0n };
  /** Null when nothing could be measured. */
  async end() {
    const t = this.timer, all = this.all; this.timer = null; if (!t) return null;
    await (this.renderer.backend as unknown as Backend).endTimer(t); return t.lost || !all.sum ? null : Number(all.sum) / 1e6;
  }
}
