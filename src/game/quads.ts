import { InstancedBufferGeometry, PlaneGeometry } from 'three/webgpu';

/** One small flat square that is drawn many times: drops, dust, leaves, sparks. What each one is like comes in further lists. */
export function quads(size = 1, across = 1): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry(), quad = new PlaneGeometry(size, size, across, 1); g.setIndex(quad.index);
  for (const name of ['position', 'uv', 'normal']) g.setAttribute(name, quad.attributes[name]);
  return g;
}
