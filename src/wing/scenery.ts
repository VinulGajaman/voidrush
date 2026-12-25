import { DoubleSide, Mesh, MeshBasicNodeMaterial, PlaneGeometry, type Scene } from 'three/webgpu';
import type { Course } from '../sim/course';
import type { Soar } from '../sim/types';
import { packed, type Boxes } from '../game/boxes';
import { KIND } from '../game/materials';
import { T3, stillVelocity } from '../game/surface';
import { sky } from '../game/weather';
import { EDGE, HALL, type Solid } from './route';
const { smoothstep, uniform, uv, vec3, mix } = T3;

const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
/** Storeys of a tower that get real ledges, above and below the way. */
const NEAR = 26, STOREY = 3.3;

/** Everything a flight passes that is not simply a house of the city, and the bright window at the end of the corridor. */
export class Scenery {
  private window: Mesh; private bright = uniform(1);
  /** The flight that has begun, or that is only a few steps away. */
  gone: Soar | null = null;

  constructor(scene: Scene) {
    // Out of the dark corridor the eyes see only light behind the glass; close to it they get used to it.
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }), p = uv();
    m.colorNode = mix(vec3(1, 0.93, 0.84), vec3(0.82, 0.92, 1), p.y).mul(sky.air.max(0.05).mul(2.6));
    m.opacityNode = this.bright.mul(mix(1, 0.94, smoothstep(0.2, 0.9, p.y)));
    m.mrtNode = stillVelocity();
    this.window = new Mesh(new PlaneGeometry(1, 1), m); this.window.visible = false; this.window.renderOrder = 14; this.window.frustumCulled = false;
    scene.add(this.window);
  }

  showAll() { this.window.visible = true; }
  reset() { this.gone = null; this.window.visible = false; }

  /** True in the moment in which the city behind the window has to become the deep one. */
  update(course: Course, s: number, originS: number) {
    let next: Soar | null = null, turned = false;
    for (const f of course.soars) { if (s < f.s0 + EDGE + 2) next ??= f; if (f !== this.gone && s > f.s0 + HALL.a + 5) { this.gone = f; turned = true; } }
    const far = next ? next.s0 + EDGE - s : 99, open = Math.min(1, Math.max(0, (far - 5) / 13));
    this.window.visible = !!next && far < 90 && open > 0; this.bright.value = open * open * (3 - 2 * open);
    if (next) { this.window.position.set(0, next.y0 + 1.7, originS - (next.s0 + EDGE + 0.1)); this.window.scale.set(11, 3.5, 1); }
    return turned;
  }

  draw(course: Course, o: number, roofs: Boxes, things: Boxes, marks: Boxes) {
    for (const f of course.soars) {
      const at = (b: Solid) => [b.x0, b.x1, f.y0 + b.y0, f.y0 + b.y1, o - f.s0 - b.s1, o - f.s0 - b.s0] as const;
      const put = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, kind: number = KIND.beam, paint = 1) => things.add(Math.min(x0, x1), Math.max(x0, x1), y0, y1, z0, z1, paint, kind, y0 - 9);
      for (const b of f.route.solids) {
        const [x0, x1, y0, y1, z0, z1] = at(b), way = f.y0 + f.route.y((b.s0 + b.s1) / 2), seed = hash(b.s0 * 1.7 + b.x0) * 50 + 1;
        if (b.kind === 'tower' || b.kind === 'wall' || b.kind === 'deck') {
          roofs.add(x0, x1, y0, y1, z0, z1, seed, 0, 0, packed(b.kind === 'tower' ? seed : hash(f.s0) * 50 + 1));
          if (b.kind === 'wall') continue;
          // Ledges at every storey near the way, so that the front has depth when it rushes past.
          const from = Math.max(y0, way - NEAR), to = Math.min(y1, way + NEAR), out = 0.22;
          for (let y = y1 - STOREY * Math.ceil((y1 - from) / STOREY); y <= to; y += STOREY) if (y > y0 + 0.2) { put(x0 - out, x1 + out, y - 0.14, y + 0.14, z1, z1 + out, KIND.wall, 3); if (b.kind === 'tower') { put(x0 - out, x0, y - 0.14, y + 0.14, z0, z1 + out, KIND.wall, 3); put(x1, x1 + out, y - 0.14, y + 0.14, z0, z1 + out, KIND.wall, 3); } }
          if (b.kind === 'tower') { put(x0 - 0.3, x1 + 0.3, y1, y1 + 0.9, z0 - 0.3, z0, KIND.wall, 3); put(x0 - 0.3, x1 + 0.3, y1, y1 + 0.9, z1, z1 + 0.3, KIND.wall, 3); for (const [a, c] of [[x0 - 0.3, x0], [x1, x1 + 0.3]]) put(a, c, y1, y1 + 0.9, z0, z1, KIND.wall, 3); }
        } else if (b.kind === 'walk') {
          // A bridge of steel and glass between two houses: floor and roof, frames, rails, and light in its ceiling.
          put(x0, x1, y0, y0 + 0.45, z0, z1, KIND.box); put(x0, x1, y1 - 0.4, y1, z0, z1, KIND.box); put(x0, x1, y1 - 0.46, y1 - 0.4, (z0 + z1) / 2 - 0.35, (z0 + z1) / 2 + 0.35, KIND.lamp);
          for (const z of [z0, z1 - 0.16]) {
            for (let x = x0; x < x1; x += 2.95) put(x, x + 0.14, y0 + 0.45, y1 - 0.4, z, z + 0.16);
            put(x0, x1, y0 + 1.5, y0 + 1.58, z, z + 0.1); put(x0, x1, y0 + 2.9, y0 + 2.98, z, z + 0.1);
          }
        } else if (b.kind === 'mast') {
          for (const x of [x0, x1 - 0.22]) for (const z of [z0, z1 - 0.22]) put(x, x + 0.22, y0, y1 + 6, z, z + 0.22);
          for (let y = Math.max(y0, way - 40); y < y1 + 6; y += 1.9) { put(x0, x1, y, y + 0.1, z1 - 0.16, z1 - 0.06); put(x0, x1, y, y + 0.1, z0 + 0.06, z0 + 0.16); put(x0 + 0.06, x0 + 0.16, y, y + 0.1, z0, z1); put(x1 - 0.16, x1 - 0.06, y, y + 0.1, z0, z1); }
        } else if (b.kind === 'jib') {
          for (const z of [z0, z1 - 0.2]) put(x0, x1, y0, y0 + 0.2, z, z + 0.2); put(x0, x1, y1 - 0.2, y1, (z0 + z1) / 2 - 0.1, (z0 + z1) / 2 + 0.1);
          for (let x = x0; x < x1; x += 1.6) { put(x, x + 0.09, y0, y1, (z0 + z1) / 2 - 0.05, (z0 + z1) / 2 + 0.05); put(x, x + 0.09, y0 + 0.05, y0 + 0.15, z0, z1); }
          marks.add(x0, x1, y0 - 0.02, y0 + 0.02, z1 - 0.2, z1 + 0.01);
        } else if (b.kind === 'load') {
          // Steel beams on two chains.
          const w = (z1 - z0) / 4; for (let k = 0; k < 4; k++) for (const y of [y0, y0 + 0.85]) put(x0, x1, y, y + 0.72, z0 + k * w + 0.04, z0 + (k + 1) * w - 0.04, KIND.box);
          for (const x of [x0 + 0.5, x1 - 0.56]) put(x, x + 0.06, y1, y1 + 8, (z0 + z1) / 2 - 0.03, (z0 + z1) / 2 + 0.03);
        } else if (b.kind === 'pillar') put(x0, x1, y0, y1, z0, z1, KIND.inner);
      }
      // The floor of the house the flight goes through: carpet, ceiling with lamps, desks along the sides.
      for (let k = 0; k + 1 < f.route.sheets.length; k += 2) {
        const p = f.route.sheets[k], q = f.route.sheets[k + 1], y = f.y0 + p.y0, top = f.y0 + p.y1, z0 = o - f.s0 - q.s, z1 = o - f.s0 - p.s, mid = (p.x0 + p.x1) / 2;
        put(p.x0, p.x1, y, y + 0.05, z0, z1, KIND.carpet); put(p.x0, p.x1, top - 0.06, top, z0, z1, KIND.ceiling);
        for (const x of [p.x0 + 3.4, p.x1 - 3.8]) put(x, x + 0.4, top - 0.11, top - 0.06, z0 + 1, z1 - 1, KIND.lamp);
        for (const side of [-1, 1]) for (let n = 0; n < 9; n++) {
          const z = z1 - 3 - n * 4.3, x = mid + side * 5.6; if (z < z0 + 2) break;
          put(x - 1.3, x + 1.3, y + 0.7, y + 0.76, z - 0.8, z, KIND.wood); for (const e of [-1.24, 1.18]) put(x + e, x + e + 0.06, y, y + 0.7, z - 0.74, z - 0.06);
          put(x - 0.35, x + 0.35, y + 0.88, y + 1.3, z - 0.5, z - 0.46); put(x - 0.25, x + 0.25, y + 0.42, y + 0.5, z + 0.3, z + 0.8); put(x - 0.24, x + 0.24, y + 0.55, y + 1.05, z + 0.76, z + 0.82);
        }
        for (const z of [z0, z1]) for (let x = p.x0; x <= p.x1; x += (p.x1 - p.x0) / 6) put(x - 0.05, x + 0.05, y, top, z - 0.06, z + 0.06);
      }
    }
  }
}
