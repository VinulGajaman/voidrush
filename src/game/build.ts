import type { WebGPURenderer } from 'three/webgpu';

interface Backend { createRenderPipeline(object: unknown, promises: Promise<unknown>[] | null): void }

/**
 * Lets the graphics card's program build many shaders side by side while the game loads, instead of one after the other.
 * What is not ready yet is simply not drawn, so nothing may be shown until `ready` has been waited for. (The light of the sky, worked
 * out only once, is made before: see src/game/air.ts.)
 */
export class Builder {
  private waiting: Promise<unknown>[] = []; private backend: Backend; private one: Backend['createRenderPipeline'];
  constructor(renderer: WebGPURenderer) { this.backend = renderer.backend as unknown as Backend; this.one = this.backend.createRenderPipeline; }
  start() {
    this.backend.createRenderPipeline = (o, promises) => this.one.call(this.backend, o, promises ?? this.waiting);
  }
  /** `progress` hears how much of what is waited for is there. */
  async ready(progress?: (part: number) => void) {
    while (this.waiting.length) { const all = this.waiting.splice(0); let done = 0; await Promise.all(all.map((p) => p.then(() => progress?.(++done / all.length)))); }
  }
  /** Stops without waiting: what is still being built is there a little later. */
  leave() { this.backend.createRenderPipeline = this.one; }
  /** From here on what is new is built at once again, so that it is never missing in a picture. */
  async stop() { await this.ready(); this.backend.createRenderPipeline = this.one; }
}
