import { describe, expect, it } from 'vitest';
import type { WebGPURenderer } from 'three/webgpu';
import { calmDown, stir } from '../src/game/calm';

const NONE = 0, SHARED = 1, FULL = 2;
let ids = 0;
function world() {
  let render = 0, asked = 0;
  const nodes = { needsRefresh: (_: unknown) => { asked++; return FULL; }, getNodeFrameForRender: () => ({ renderId: render }) };
  calmDown({ _nodes: nodes } as unknown as WebGPURenderer);
  const thing = (material: object, calm = true) => ({ object: { id: ids++, userData: { calm }, instanceMatrix: { version: 1 } }, getNodeBuilderState: () => material });
  return { nodes, thing, next: () => { render++; }, asked: () => asked };
}
const settle = (w: ReturnType<typeof world>, ...things: unknown[]) => { for (let i = 0; i < 6; i++) { w.next(); for (const t of things) w.nodes.needsRefresh(t); } };

describe('things that stand still', () => {
  it('cost nothing but what they share, and that once for each material and step', () => {
    const w = world(), m = {}, a = w.thing(m), b = w.thing(m), other = w.thing({}); settle(w, a, b, other);
    w.next(); expect([a, b, other].map((t) => w.nodes.needsRefresh(t))).toEqual([SHARED, NONE, SHARED]);
    w.next(); expect([b, a].map((t) => w.nodes.needsRefresh(t))).toEqual([SHARED, NONE]);
  });
  it('are renewed in full at first, when their list of copies is new, and when the picture has a new size', () => {
    const w = world(), a = w.thing({}); expect(w.nodes.needsRefresh(a)).toBe(FULL); settle(w, a);
    w.next(); expect(w.nodes.needsRefresh(a)).toBe(SHARED);
    a.object.instanceMatrix.version++; w.next(); expect(w.nodes.needsRefresh(a)).toBe(FULL); w.next(); expect(w.nodes.needsRefresh(a)).toBe(SHARED);
    stir(); w.next(); expect(w.nodes.needsRefresh(a)).toBe(FULL);
  });
  it('are renewed now and then all the same, and not all in one picture', () => {
    const w = world(), all = Array.from({ length: 40 }, () => w.thing({})); settle(w, ...all); let most = 0; const seen = new Set<unknown>();
    for (let i = 0; i < 160; i++) { w.next(); let full = 0; for (const t of all) if (w.nodes.needsRefresh(t) === FULL) { full++; seen.add(t); } most = Math.max(most, full); }
    expect(seen.size).toBe(40); expect(most).toBeLessThan(15);
  });
  it('leaves everything that moves to Three.js', () => {
    const w = world(), a = w.thing({}, false); settle(w, a); expect(w.asked()).toBe(6);
  });
});
