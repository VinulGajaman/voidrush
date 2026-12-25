import { BufferAttribute, BufferGeometry, DoubleSide, InstancedMesh, Matrix4, MeshBasicNodeMaterial, Quaternion, Vector3, type Scene } from 'three/webgpu';
import type { Runner } from '../sim/runner';
import { T3, shared, stillVelocity, type N } from '../game/surface';
import { sky } from '../game/weather';
import { EDGE, type Gate } from './route';
const { attribute, fract, instanceIndex, float, positionWorld, smoothstep, uniform, varying, vec3 } = T3;

/** Metres from one arrow of the line to the next, how many there are, and how many frames round openings. */
const EVERY = 9, ARROWS = 22, FRAMES = 2;
/** How far the arrows are tipped up toward the pilot, so that he sees their face and not their edge. */
const TIPPED = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.62);

/** A flat shape out of quads; `edge` runs 0 to 1 across each of them, for soft borders. */
function flat(quads: number[][]) {
  const g = new BufferGeometry(), p: number[] = [], e: number[] = [], index: number[] = [];
  for (const q of quads) { const n = p.length / 3; for (let i = 0; i < 4; i++) { p.push(q[i * 3], q[i * 3 + 1], q[i * 3 + 2]); e.push(i === 0 || i === 1 ? 0 : 1); } index.push(n, n + 1, n + 2, n, n + 2, n + 3); }
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setAttribute('edge', new BufferAttribute(new Float32Array(e), 1)); g.setIndex(index); return g;
}

/**
 * Shows the pilot the way: arrows of light that lie in the air along the best line, over what has to be flown over and under what has to be
 * flown under, and a frame of light in every opening. They hang still in the world, so the eyes read height and distance from them.
 */
export class Guide {
  private arrows: InstancedMesh; private frames: InstancedMesh; private shown = uniform(0); private on = 0; private at = uniform(0);
  private m = new Matrix4(); private p = new Vector3(); private to = new Vector3(); private q = new Quaternion(); private k = new Vector3(1, 1, 1); private up = new Vector3(0, 1, 0); private spot = { x: 0, y: 0 };

  constructor(scene: Scene) {
    const paint = (frame: boolean) => {
      const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, fog: false }), far = positionWorld.sub(shared.eye).length(), e = attribute('edge', 'float');
      const soft: N = smoothstep(0, 0.22, e.min(e.oneMinus())), run = varying(fract(this.at.add(float(instanceIndex)).div(6).sub(shared.time.mul(1.7))));
      const glow = frame ? float(1.5) : run.pow(4).mul(1.6).add(0.75);
      m.colorNode = (frame ? vec3(0.75, 1, 0.9) : vec3(0.05, 1, 0.62)).mul(glow).mul(sky.exposure.reciprocal()).mul(0.95);
      m.opacityNode = soft.mul(this.shown).mul(smoothstep(frame ? 4 : 10, frame ? 20 : 24, far)).mul(smoothstep(frame ? 260 : 200, frame ? 170 : 110, far)).mul(0.85);
      m.mrtNode = stillVelocity(); return m;
    };
    // An arrow as wide as two arms, that points along the way; seen from behind it is a V lying on its side in the air.
    const w = 1.9, d = 1.5, t = 0.55, arrow = flat([[0, 0, -d, 0, 0, -d + t * 1.7, -w, 0, d * 0.35 + t, -w, 0, d * 0.35], [0, 0, -d, 0, 0, -d + t * 1.7, w, 0, d * 0.35 + t, w, 0, d * 0.35]]);
    // A frame of one by one metre: corners only, so that it never covers what is behind it. It is stretched to its opening.
    const c = 0.5, b = 0.5 - 0.045, l = 0.26, corner = (x: number, y: number) => [[x * c, y * c, 0, x * l, y * c, 0, x * l, y * b, 0, x * c, y * b, 0], [x * c, y * c, 0, x * c, y * l, 0, x * b, y * l, 0, x * b, y * c, 0]];
    const frame = flat([[-1, -1], [-1, 1], [1, -1], [1, 1]].flatMap(([x, y]) => corner(x, y)));
    // The border quads run along their first edge, so soft edges lie across them.
    this.arrows = new InstancedMesh(arrow, paint(false), ARROWS); this.frames = new InstancedMesh(frame, paint(true), FRAMES);
    for (const m of [this.arrows, this.frames]) { m.frustumCulled = false; m.renderOrder = 15; m.count = 0; m.visible = false; scene.add(m); }
  }
  reset() { this.on = 0; this.shown.value = 0; this.arrows.visible = this.frames.visible = false; }

  update(r: Runner, originS: number, dt: number) {
    const f = r.mode === 'fly' ? r.flight : null, soar = r.soar, goal = f && f.time > 0.5 && f.phase !== 'hit' ? 1 : 0;
    this.on += (goal - this.on) * (1 - Math.exp(-(goal ? 2.2 : 6) * dt)); const show = this.on > 0.02 && !!soar && !!r.flight;
    this.arrows.visible = this.frames.visible = show; if (!show) return;
    const { route } = r.flight!, s = r.s - soar!.s0, first = Math.max(Math.ceil((s - 4) / EVERY), Math.ceil((EDGE + 24) / EVERY)), last = route.roof + 4; let n = 0;
    this.shown.value = this.on; this.at.value = first % 6;
    for (let k = first; n < ARROWS && k * EVERY < last; k++) {
      const a = k * EVERY, o = this.spot; route.line(a + 1, o); this.to.set(o.x, o.y + soar!.y0, originS - soar!.s0 - a - 1); route.line(a, o); this.p.set(o.x, o.y + soar!.y0, originS - soar!.s0 - a);
      this.m.lookAt(this.p, this.to, this.up); this.q.setFromRotationMatrix(this.m).multiply(TIPPED); this.arrows.setMatrixAt(n++, this.m.compose(this.p, this.q, this.k.set(1, 1, 1)));
    }
    this.arrows.count = n; this.arrows.instanceMatrix.needsUpdate = true; n = 0;
    for (const g of route.gates as Gate[]) { if (g.s < s - 2 || n >= FRAMES) continue; const o = this.spot; route.line(g.s, o); this.frames.setMatrixAt(n++, this.m.compose(this.p.set(o.x, o.y + soar!.y0, originS - soar!.s0 - g.s + 3), this.q.identity(), this.k.set(Math.min(8, g.w - 1.4), Math.min(6, g.h - 1), 1))); }
    this.frames.count = n; this.frames.instanceMatrix.needsUpdate = true;
  }
}
