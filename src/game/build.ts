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
  async ready() { while (this.waiting.length) await Promise.all(this.waiting.splice(0)); }
  /** From here on what is new is built at once again, so that it is never missing in a picture. */
  async stop() { await this.ready(); this.backend.createRenderPipeline = this.one; }
}
