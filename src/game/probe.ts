import type { Level } from './power';

/** A picture's worth of the work a forest is: many reads of a picture, many sums, for a million dots. */
const CODE = `
@group(0) @binding(0) var t: texture_2d<f32>; @group(0) @binding(1) var s: sampler;
@vertex fn corner(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0); }
@fragment fn dot0(@builtin(position) p: vec4f) -> @location(0) vec4f {
  var c = vec4f(0.0); var a = p.xy / 1024.0;
  for (var i = 0; i < 48; i++) { let d = textureSampleLevel(t, s, a, 0.0); c = c * 0.93 + d; a = fract(a * 1.37 + d.xy * 0.21 + vec2f(sin(c.x), cos(c.y)) * 0.1); }
  return c * 0.05;
}`;

/** How many ms the graphics card needs for that work. The best of many tries: a card that slept needs a moment to wake up. */
export async function probe(device: GPUDevice, long = 160): Promise<number> {
  const own: { destroy(): void }[] = [], keep = <T extends { destroy(): void }>(x: T) => { own.push(x); return x; };
  try {
    const module = device.createShaderModule({ code: CODE }), pipeline = await device.createRenderPipelineAsync({ layout: 'auto', vertex: { module, entryPoint: 'corner' }, fragment: { module, entryPoint: 'dot0', targets: [{ format: 'rgba8unorm' }] } });
    const into = keep(device.createTexture({ size: [1024, 1024], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT })), from = keep(device.createTexture({ size: [256, 256], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }));
    device.queue.writeTexture({ texture: from }, Uint8Array.from({ length: 256 * 256 * 4 }, (_, i) => (i * 7919 + (i >> 5) * 104729) & 255), { bytesPerRow: 1024 }, [256, 256]);
    const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: from.createView() }, { binding: 1, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' }) }] });
    const view = into.createView(), began = performance.now(); let best = Infinity;
    for (let n = 0; n < 60 && (n < 4 || performance.now() - began < long); n++) {
      const e = device.createCommandEncoder(), p = e.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store' }] }); p.setPipeline(pipeline); p.setBindGroup(0, group); p.draw(3); p.end();
      const t = performance.now(); device.queue.submit([e.finish()]); await device.queue.onSubmittedWorkDone(); best = Math.min(best, performance.now() - t);
    }
    return best;
  } finally { for (const x of own) x.destroy(); }
}

/** The level a card that needs so many ms can begin with. A good gaming card of 2021 needs 4 to 5, the small chip inside a processor 27. */
export const levelOf = (ms: number): Level => (ms < 8 ? 3 : ms < 14 ? 2 : 1);
