import type { WebGPURenderer } from 'three/webgpu';
import { budgetOf } from './adapt';

/** Where a card cannot be timed: what it may need, from the time between two pictures, the work of the processor and the beat of the screen. In ms. A picture in time says only that there is room. */
export const guess = (gap: number, own: number, beat: number) => (gap > beat * 1.4 && gap > 18 && gap < 250 && own < gap * 0.7 ? gap * 0.92 : budgetOf(beat) * 0.55);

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
