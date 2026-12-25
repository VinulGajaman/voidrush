import type { InstancedMesh, Object3D, WebGPURenderer } from 'three/webgpu';

/**
 * Three.js works through every value of every object for every step of every picture, 400 times and more, even when nothing has
 * changed. For a forest that was most of the processor's work. A calm object stands still, and everything that does change in its
 * material (time, wind, sun, lamps) belongs to all objects together. So these values are renewed once for each material and step,
 * and the object itself only when its list of copies is a new one.
 */
const NONE = 0, SHARED = 1, FULL = 2;
interface Drawn { object: Object3D & Partial<InstancedMesh>; getMonitor(): object; getNodeBuilderState(): object }
interface Nodes { needsRefresh(o: Drawn): number; getNodeFrameForRender(o: Drawn): { renderId: number } }

/** Marks an object that does not move, whose material has no values of its own that change. */
export function calm(o: Object3D) { o.userData.calm = true; return o; }

let epoch = 0;
/** The size of the picture has changed, and with it pictures that the materials look into: everything is bound anew. */
export const stir = () => { epoch++; };

export function calmDown(renderer: WebGPURenderer) {
  const nodes = (renderer as unknown as { _nodes: Nodes })._nodes, all = nodes.needsRefresh.bind(nodes);
  const known = new WeakMap<object, { list: number; epoch: number; more: number; left: number }>(), shared = new WeakMap<object, number>();
  nodes.needsRefresh = (o) => {
    if (!o.object.userData.calm) return all(o);
    const list = o.object.instanceMatrix?.version ?? 0, id = nodes.getNodeFrameForRender(o).renderId, state = o.getNodeBuilderState(); let k = known.get(o);
    if (!k) known.set(o, (k = { list, epoch, more: 3, left: 0 }));
    let whole = k.more > 0 || k.list !== list; if (k.more > 0) k.more--; k.list = list;
    if (k.epoch !== epoch) { k.epoch = epoch; k.more = 3; whole = true; }
    // To be safe, one picture in about two seconds in full; not all objects in the same one.
    if (--k.left < 0) { k.left = 90 + (o.object.id * 37) % 60; whole = true; }
    if (whole) { shared.set(state, id); return FULL; }
    if (shared.get(state) !== id) { shared.set(state, id); return SHARED; }
    return NONE;
  };
}
