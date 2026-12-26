import type { Object3D } from 'three/webgpu';

// Layer 0 is what the eye sees. The others say which of the three shadow areas (near, middle, far) a thing is drawn into.
const LARGE = 1, SMALL = 2, BODY = 3, MIRROR = 4, REAR = 5;
export const LAYER = { shadows: [(1 << LARGE) | (1 << SMALL) | (1 << BODY), (1 << LARGE) | (1 << SMALL), 1 << LARGE], mirror: 1 << MIRROR, mirrorAt: MIRROR, rear: 1 << REAR, rearAt: REAR };

export function layer(o: Object3D, kind: 'large' | 'small' | 'body' | 'unseen') {
  if (kind === 'unseen') { o.layers.set(BODY); return; }
  o.layers.set(0);
  o.layers.enable({ large: LARGE, small: SMALL, body: BODY }[kind]);
}
