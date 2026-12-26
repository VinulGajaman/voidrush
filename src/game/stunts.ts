import { quads } from './quads';
import {
  BoxGeometry, CanvasTexture, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicNodeMaterial,
  PlaneGeometry, SRGBColorSpace, Vector3, Vector4, type BufferGeometry, type Scene,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Course } from '../sim/course';
import type { Runner } from '../sim/runner';
import type { Box, SimEvent, Zip } from '../sim/types';
import type { Art } from './assets';
import type { Boxes } from './boxes';
import type { View } from './camera';
import { layer } from './layers';
import { Heli } from './heli';
import { KIND } from './materials';
import { DARK, STEEL, YELLOW, moverVelocity, paintwork, part, type Paint } from './metal';
import { Ruin } from './ruin';
import { Surface, T3, noise, shared, stillVelocity } from './surface';
import { sky } from './weather';
const { attribute, cameraWorldMatrix, cos, exp, float, instanceIndex, mix, positionGeometry, sin, smoothstep, step, texture, uniform, uv, varying, vec2, vec3, vec4 } = T3;

const PLANKS = 90, CARS = 8, CAR = 12.5, DUST = 44;
/** The billboard starts to lean when the runner is this far before its foot, and lies across the gap this far before it. */
const LEANS = 27, LIES = 4.6;

/** One wagon, its roof at height 0 and its front end at z = 0. */
function wagon() {
  const L = CAR - 0.5, out: BufferGeometry[] = [], body: Paint = [0.62, 0.64, 0.65, 0.35, 0.7, 0], red: Paint = [0.4, 0.045, 0.03, 0.4, 0.2, 0], glass: Paint = [0.02, 0.026, 0.032, 0.08, 0.6, 0];
  out.push(part(-1.6, 1.6, -3.3, -0.06, 0, L, body), part(-1.45, 1.45, -0.06, -0.012, 0.1, L - 0.1, [0.33, 0.345, 0.36, 0.6, 0.5, 0]));
  for (let k = 0; k <= 9; k++) out.push(part(-1.45, 1.45, -0.012, 0.004, 0.35 + (k * (L - 0.8)) / 9, 0.41 + (k * (L - 0.8)) / 9, STEEL));
  for (const s of [-1, 1]) {
    const at = (a: number, b: number): [number, number] => (s > 0 ? [a, b] : [-b, -a]);
    out.push(part(...at(1.595, 1.612), -2.05, -0.95, 0.5, L - 0.5, glass), part(...at(1.59, 1.615), -2.55, -2.3, 0, L, red), part(...at(1.36, 1.5), -0.06, 0.05, 0.1, L - 0.1, STEEL));
    for (let k = 0; k < 4; k++) out.push(part(...at(1.6, 1.62), -2.9, -0.7, 1.4 + k * 2.75, 1.5 + k * 2.75, STEEL));
    for (const z of [2, L - 2]) out.push(part(...at(0.95, 1.25), -3.75, -3.2, z - 0.9, z + 0.9, DARK));
  }
  // Air vents, low enough to run between, and the bellows to the next wagon.
  for (const z of [2.6, 8.4]) for (const s of [-1, 1]) out.push(part(s > 0 ? 0.82 : -1.28, s > 0 ? 1.28 : -0.82, -0.05, 0.13, z, z + 1.3, [0.42, 0.44, 0.45, 0.55, 0.5, 0]));
  out.push(part(-1.3, 1.3, -3.1, -0.05, L - 0.02, CAR + 0.02, DARK));
  return mergeGeometries(out)!;
}

/** A rolling gate of slats, hanging down from height 0 to -2.05. */
function shutter() {
  const out: BufferGeometry[] = [];
  for (let k = 0; k < 12; k++) out.push(part(-1.7, 1.7, -0.165 * (k + 1), -0.165 * k - 0.02, -0.03, 0.03 + (k % 2) * 0.012, [0.5, 0.52, 0.53, 0.45, 0.7, 0]));
  out.push(part(-1.7, 1.7, -1.98, 0, -0.025, 0.015, STEEL), part(-1.7, 1.7, -2.05, -1.96, -0.05, 0.05, YELLOW));
  return mergeGeometries(out)!;
}

/** The picture on the billboard; it is read once standing and once more while running over it. */
function poster() {
  const c = document.createElement('canvas'), w = (c.width = 512), h = (c.height = 2048), g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, h);
  for (const [k, v] of [[0, '#10222e'], [0.45, '#2d5460'], [0.72, '#c5794a'], [1, '#ecc078']] as const) sky.addColorStop(k, v);
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  g.fillStyle = '#f4e3c0'; g.beginPath(); g.arc(w * 0.5, h * 0.79, 150, 0, 7); g.fill();
  g.fillStyle = '#0c161c';
  for (let i = 0; i < 9; i++) { const top = h * (0.8 + 0.09 * Math.abs(Math.sin(i * 2.7))); g.fillRect(i * 58 - 4, top, 54, h - top); }
  g.fillStyle = '#f2efe6'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 500px "Bahnschrift", "DIN Alternate", "Arial Narrow", sans-serif';
  'RUN'.split('').forEach((l, i) => g.fillText(l, w / 2, 300 + i * 440, 440));
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
  return t;
}

/** The parts of the course that move by themselves: a billboard that falls, a bridge that breaks, a train, gates that close. */
export class Stunts {
  /** In the forest: the billboard is a tree and steel is wood, and both are drawn there. */
  wild = false;
  /** Something big has happened: which sound, and how strong. */
  onNoise: (what: 'creak' | 'crash' | 'crack', strength: number) => void = () => {};
  private m = new Matrix4(); private turn = new Matrix4();
  private panel: { board: Mesh; face: Mesh; was: { value: Matrix4 } }; private board: Box | null = null; private said = 0;
  private train: InstancedMesh; private trainWas: { value: Matrix4 }; private rails: Box | null = null;
  private gates: { mesh: Mesh; was: { value: Matrix4 }; box: Box | null }[] = [];
  private bridge: Mesh; private bridgeBox: Box | null = null; private bridgeEnd = 0;
  /** When the bridge broke, where the runner is on it, how long its firm part is, and the length of a step in it. */
  private broke = uniform(new Vector4(1e6, 0, 13, 0.3));
  private zips: readonly Zip[] = []; private tall: number[] = [];
  private heli: Heli; private ruin: Ruin;
  private dust: Mesh; private burst = uniform(new Vector4(0, -1e4, 0, -99)); private spread = uniform(new Vector3(2, 0.2, 8)); private pale = uniform(0); private earth = uniform(0);

  constructor(scene: Scene, art: Art) {
    const add = (o: Mesh, size: 'large' | 'small' = 'large') => { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.visible = false; layer(o, size); scene.add(o); return o; };
    // The billboard stands on its lower edge and falls away from the runner; its picture ends up on top.
    const was = uniform(new Matrix4()), out: BufferGeometry[] = [part(-1.7, 1.7, 0, 16.2, -0.2, 0.1, STEEL)];
    for (const x of [-1.7, 1.6]) out.push(part(x, x + 0.1, 0, 16.2, 0.1, 0.122, YELLOW));
    for (let k = 0; k < 9; k++) out.push(part(-1.6, 1.6, 0.4 + k * 1.9, 0.52 + k * 1.9, -0.34, -0.2, STEEL));
    for (const x of [-1.2, 1.1]) out.push(part(x, x + 0.1, 0, 16.2, -0.42, -0.3, STEEL));
    const picture = new Surface(), read = texture(poster(), uv()), scuff = noise(positionGeometry.xy.div(5)), torn = smoothstep(0.86, 0.9, scuff.z.mul(0.5).add(noise(positionGeometry.xy.div(1.7)).w.mul(0.5)));
    picture.colorNode = mix(read.rgb.mul(mix(0.62, 0.95, scuff.x)), vec3(0.23, 0.24, 0.25), torn); picture.roughnessNode = mix(0.5, 0.8, scuff.y);
    // Spotlights at its foot light the billboard after dark.
    picture.emissiveNode = read.rgb.mul(vec3(1, 0.8, 0.56)).mul(smoothstep(1.1, 0, uv().y).mul(1.1).add(0.28)).mul(torn.oneMinus()).mul(smoothstep(0.2, 0.8, sky.lights)); picture.mrtNode = moverVelocity(was);
    this.panel = { board: add(new Mesh(mergeGeometries(out)!, paintwork(art, was))), face: add(new Mesh(new PlaneGeometry(3.2, 16.1).translate(0, 8.1, 0.118), picture)), was };
    this.panel.face.castShadow = false;

    this.trainWas = uniform(new Matrix4());
    this.train = add(new InstancedMesh(wagon(), paintwork(art, this.trainWas), CARS) as unknown as Mesh) as unknown as InstancedMesh;
    for (let i = 0; i < CARS; i++) this.train.setMatrixAt(i, this.m.makeTranslation(0, 0, -(i + 1) * CAR));

    for (let i = 0; i < 4; i++) { const w = uniform(new Matrix4()); this.gates.push({ mesh: add(new Mesh(shutter(), paintwork(art, w)), 'small'), was: w, box: null }); }

    // Planks: which one it is decides where it lies, when it breaks and how it tumbles.
    const g = new InstancedBufferGeometry(), wood = new BoxGeometry(2.4, 0.05, 0.27);
    g.setIndex(wood.index); for (const n of ['position', 'normal', 'uv']) g.setAttribute(n, wood.attributes[n]);
    g.setAttribute('chance', new InstancedBufferAttribute(Float32Array.from({ length: PLANKS * 4 }, (_, i) => Math.abs(Math.sin(i * 91.7 + 3.1) * 4375.85) % 1), 4));
    g.instanceCount = PLANKS;
    const rnd = attribute('chance', 'vec4'), long = float(instanceIndex).add(0.5).mul(this.broke.w), firm = step(long, this.broke.z), since = shared.time.sub(this.broke.x);
    // The far end goes first, beginning at the break; what lies behind the runner follows them down.
    const ahead = since.sub(0.1).sub(long.sub(this.broke.z).mul(0.075)).sub(rnd.x.mul(0.22)).max(0), behind = this.broke.y.sub(long).sub(1.7).sub(rnd.x.mul(1.1)).div(9).max(0).mul(step(0, since));
    const t = mix(ahead, behind, firm), spin = mix(-4.5, 4.5, rnd.y).mul(t), roll = mix(-2, 2, rnd.z).mul(t), c = cos(spin), s = sin(spin);
    const p = positionGeometry, q = vec3(p.x.mul(mix(0.93, 1.04, rnd.w)), p.y.mul(c).sub(p.z.mul(s)), p.y.mul(s).add(p.z.mul(c)));
    const near = exp(long.sub(this.broke.y).div(1.6).pow(2).negate()), shake = near.mul(sin(shared.time.mul(38).add(rnd.x.mul(6)))).mul(0.006).sub(near.mul(0.018)).mul(step(0, since));
    const board = new Surface();
    board.positionNode = vec3(q.x.add(rnd.w.sub(0.5).mul(0.12)), q.y.add(q.x.mul(roll.mul(0.5))).sub(0.028).add(shake).sub(t.mul(t).mul(9.3)), q.z.sub(long).add(t.mul(rnd.z.sub(0.6)).mul(1.6)));
    const line = noise(vec2(p.x.div(2.4).add(rnd.x.mul(7)), p.z.div(0.5).add(rnd.y))), knots = noise(vec2(p.x.div(0.9).add(rnd.z), p.z.div(0.7)));
    const age = varying(rnd.y), grain = varying(line);
    board.colorNode = mix(vec3(0.2, 0.15, 0.1), vec3(0.34, 0.29, 0.23), age).mul(mix(0.6, 1.15, noise(vec2(varying(p.x).div(3).add(age.mul(9)), varying(p.z).div(0.35))).w)).mul(mix(0.85, 1.05, grain.x)).mul(mix(0.8, 1, varying(knots.x)));
    board.roughnessNode = float(0.92); board.mrtNode = stillVelocity();
    this.bridge = add(new Mesh(g, board), 'small');

    this.heli = new Heli(scene); this.ruin = new Ruin(scene, art);
    this.ruin.onNoise = (what, k) => this.onNoise(what, k); this.ruin.onDust = (...at) => this.puff(...at);
    this.dust = this.cloud(); scene.add(this.dust);
  }

  /** Dust that a heavy thing throws up all along where it lands. */
  private cloud() {
    const g = quads();
    g.setAttribute('chance', new InstancedBufferAttribute(Float32Array.from({ length: DUST * 4 }, (_, i) => Math.abs(Math.sin(i * 57.3 + 1.7) * 4375.85) % 1), 4));
    g.instanceCount = DUST;
    const s = attribute('chance', 'vec4'), age = shared.time.sub(this.burst.w), life = age.div(mix(1.1, 2.4, s.w)).clamp(0, 1), side = step(0.5, s.x).mul(2).sub(1), out = float(1).sub(exp(age.max(0).mul(-3.2)));
    const right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, up = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
    const at = this.burst.xyz.add(vec3(side.mul(this.spread.x.add(out.mul(mix(0.4, 2.6, s.y)))), out.mul(mix(0.1, 0.9, s.w)).add(this.spread.y), s.z.sub(0.5).mul(2).mul(this.spread.z))).add(vec3(shared.wind.x, 0, shared.wind.y).mul(age.max(0)).mul(0.12));
    const size = mix(0.5, 2.6, life.pow(0.5)).mul(mix(0.6, 1.2, s.y)).mul(step(0, age)).mul(step(life, 0.999)), m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    m.positionNode = at.add(right.mul(positionGeometry.x.mul(size))).add(up.mul(positionGeometry.y.mul(size)));
    const seed = varying(s.z), k = varying(life), q = uv().sub(0.5), near = varying(at.distance(shared.eye)), wisp = noise(uv().mul(0.24).add(vec2(seed, seed.mul(7).add(k.mul(0.08))))).z;
    m.colorNode = mix(mix(vec3(0.2, 0.2, 0.21), vec3(0.62, 0.52, 0.42), smoothstep(0.35, -0.4, q.x.add(q.y.mul(-0.5)))), vec3(0.42, 0.46, 0.48), this.pale).mul(mix(vec3(1), vec3(0.2, 0.165, 0.115), this.earth)).mul(sky.air).add(vec3(0.05, 0.032, 0.016).mul(sky.lights.mul(0.5)));
    m.opacityNode = smoothstep(0.5, 0.05, q.length()).mul(smoothstep(0.2, 0.75, wisp)).mul(smoothstep(0, 0.08, k)).mul(k.oneMinus()).mul(mix(0.6, 0.34, this.pale)).mul(smoothstep(0.8, 3.5, near));
    m.mrtNode = stillVelocity();
    const mesh = new Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = 19;
    return mesh;
  }
  puff(x: number, y: number, z: number, wide: number, long: number, pale = 0) { this.pale.value = pale; this.earth.value = this.wild ? 1 : 0; this.burst.value.set(x, y, z, shared.time.value); this.spread.value.set(wide, 0.1, long); }

  reset() { this.board = this.rails = this.bridgeBox = null; this.said = 0; this.broke.value.x = 1e6; this.burst.value.set(0, -1e4, 0, -99); this.heli.reset(); this.ruin.reset(); }
  moved(shift: number) { this.burst.value.z += shift; this.heli.moved(shift); }
  showAll() { this.heli.showAll(); this.ruin.showAll(); for (const o of [this.panel.board, this.panel.face, this.train, this.bridge, ...this.gates.map((g) => g.mesh)]) o.visible = true; }

  /** The course has changed: finds the next stunts and builds what stands still around them. */
  draw(course: Course, o: number, things: Boxes, marks: Boxes) {
    let gate = 0;
    for (const g of this.gates) g.box = null;
    const steel = (x0: number, x1: number, y0: number, y1: number, s0: number, s1: number) => this.wild ? 0 : things.add(x0, x1, y0, y1, o - s1, o - s0, 1, KIND.beam, y0 - 9);
    for (const b of course.boxes) {
      const x = (b.x0 + b.x1) / 2, y = b.y1;
      if (b.look === 'gate' && gate < this.gates.length) {
        this.gates[gate++].box = b;
        // Rails at both sides, a box for the drum and two lamps.
        for (const e of [b.x0 - 0.06, b.x1 - 0.06]) steel(e, e + 0.12, b.y0 - 0.95, b.y1, b.s0 - 0.12, b.s1 + 0.12);
        steel(b.x0 - 0.2, b.x1 + 0.2, b.y1 - 0.08, b.y1 + 0.34, b.s0 - 0.34, b.s0 - 0.1);
        for (const e of [b.x0 - 0.42, b.x1 + 0.3]) marks.add(e, e + 0.12, b.y1 - 0.5, b.y1 - 0.32, o - b.s0 + 0.12, o - b.s0 + 0.24);
      } else if (b.look === 'girder') {
        // An I-beam: two flanges and the web between them, on cross bars that hang from cables.
        steel(b.x0, b.x1, y - 0.045, y, b.s0, b.s1); steel(x - 0.035, x + 0.035, b.y0, y - 0.045, b.s0, b.s1); steel(b.x0, b.x1, b.y0, b.y0 + 0.045, b.s0, b.s1);
        for (const e of [b.x0, b.x1 - 0.04]) marks.add(e, e + 0.04, y - 0.05, y + 0.004, o - b.s1, o - b.s0);
        const side = x === 0 && Math.round(b.s0) % 2 ? -1 : 1, up = y + 15;
        for (const s of [b.s0 + (b.s1 - b.s0) * 0.3, b.s0 + (b.s1 - b.s0) * 0.7]) {
          steel(x - 1.5, x + 1.5, b.y0 - 0.16, b.y0, s - 0.08, s + 0.08);
          for (const e of [-1.45, 1.42]) steel(x + e, x + e + 0.035, b.y0 - 0.1, up, s - 0.018, s + 0.018);
        }
        const m = (b.s0 + b.s1) / 2, a = side * 8.6;
        steel(Math.min(-side * 2, a), Math.max(-side * 2, a), up, up + 0.16, m - 0.4, m - 0.25); steel(Math.min(-side * 2, a), Math.max(-side * 2, a), up, up + 0.16, m + 0.25, m + 0.4); steel(Math.min(-side * 2, a), Math.max(-side * 2, a), up + 0.9, up + 1, m - 0.05, m + 0.05);
        steel(-1.7, 1.7, up - 0.1, up + 0.1, b.s0 + (b.s1 - b.s0) * 0.28, b.s0 + (b.s1 - b.s0) * 0.72);
        steel(a - 0.4, a + 0.4, y - 80, up + 2.5, m - 0.4, m + 0.4);
      } else if (b.look === 'gantry') {
        steel(b.x0 + 1.6, b.x1 - 1.6, b.y0 + 0.02, b.y0 + 0.2, b.s0, b.s1); steel(b.x0 + 1.6, b.x1 - 1.6, b.y1 - 0.15, b.y1, b.s0, b.s1);
        for (let k = 0; k < 8; k++) { const e = b.x0 + 1.7 + k * 1.12; steel(e, e + 0.08, b.y0, b.y1, b.s0 + 0.2, b.s0 + 0.3); }
        for (const e of [b.x0 + 1.3, b.x1 - 1.6]) steel(e, e + 0.3, b.y0 - 6, b.y1 + 0.1, b.s0 + 0.1, b.s0 + 0.45);
        for (const e of [-0.95, 0.35]) steel(e, e + 0.6, b.y0 + 0.2, b.y1 - 0.15, b.s0 - 0.12, b.s0 + 0.1);
        marks.add(b.x0 + 1.6, b.x1 - 1.6, b.y0 - 0.006, b.y0 + 0.12, o - b.s0 - 0.03, o - b.s0 + 0.01);
      } else if (b.look === 'train') {
        // The viaduct it runs on, and the dark mouths in both houses.
        const low = b.y0 - 0.3;
        things.add(-2.6, 2.6, low - 0.9, low, o - b.s1, o - b.s0, 7, KIND.wall, low - 60);
        for (const e of [-2.6, 2.4]) things.add(e, e + 0.2, low, low + 0.75, o - b.s1, o - b.s0, 7, KIND.wall, low - 60);
        for (const e of [-0.78, 0.7]) steel(e, e + 0.08, low, low + 0.14, b.s0, b.s1);
        for (let s = b.s0 + 8; s < b.s1 - 4; s += 17) { things.add(-1.5, 1.5, low - 70, low - 0.9, o - s - 1, o - s, 7, KIND.wall, low - 60); }
        for (const s of [b.s0, b.s1]) { const f = s === b.s0 ? 1 : -1, z = o - s - f * 0.02; things.add(-2.15, 2.15, low, b.y1 + 0.5, Math.min(z, z + f * 0.03), Math.max(z, z + f * 0.03), 1, KIND.beam, -1e4); for (const e of [-2.4, 2.15]) steel(e, e + 0.25, low, b.y1 + 0.6, Math.min(s, s + f * 0.12), Math.max(s, s + f * 0.12)); steel(-2.4, 2.4, b.y1 + 0.48, b.y1 + 0.66, Math.min(s, s + f * 0.12), Math.max(s, s + f * 0.12)); }
      } else if (b.look === 'plank') {
        const end = Math.min(...course.boxes.filter((f) => f.look === 'floor' && f.s0 > b.s1).map((f) => f.s0), b.s1 + 9);
        for (const e of [b.x0 + 0.12, b.x1 - 0.22]) steel(e, e + 0.1, y - 0.22, y - 0.06, b.s0, b.s1 - 0.15);
        for (const e of [b.x0 - 0.05, b.x1]) { steel(e, e + 0.05, y - 0.2, y + 1.05, b.s0 - 0.1, b.s0); steel(e, e + 0.05, y - 0.2, y + 1.05, end, end + 0.1); for (let s = b.s0 + 2.2; s < b.s1; s += 2.2) steel(e + 0.01, e + 0.04, y - 0.2, y + 0.98, s, s + 0.03); steel(e + 0.012, e + 0.038, y + 0.95, y + 0.98, b.s0, b.s1 - 0.1); }
        if (b !== this.bridgeBox && !(this.bridgeBox && course.boxes.includes(this.bridgeBox))) { this.bridgeBox = b; this.broke.value.set(1e6, 0, b.s1 - b.s0, 0.3); this.bridgeEnd = end; (this.bridge.geometry as InstancedBufferGeometry).instanceCount = Math.min(PLANKS, Math.floor((end - b.s0) / 0.3)); }
      }
    }
    this.tall = [...course.boxes.filter((b) => b.look === 'ceiling' || b.look === 'girder' || b.look === 'panel' || b.look === 'bricks').map((b) => b.s0), ...course.bars.filter((b) => b.rope).map((b) => b.s), ...course.zips.filter((z) => z.heli).map((z) => z.s0), ...course.rides.flatMap((q) => Array.from({ length: Math.ceil(q.road.length / 150) + 1 }, (_, k) => q.s0 + 150 * k))];
    this.zips = course.zips; this.ruin.draw(course, o, things, steel);
    if (!course.boxes.includes(this.board!)) { this.board = course.boxes.find((b) => b.look === 'panel') ?? null; this.said = 0; }
    if (!course.boxes.includes(this.bridgeBox!)) this.bridgeBox = null;
    this.rails = course.boxes.find((b) => b.look === 'train') ?? null;
    // Under the billboard's foot, where its hinge is.
    for (const b of course.boxes) if (b.look === 'panel') { steel(-1.9, 1.9, b.y1 - 0.12, b.y1 + 0.02, b.s0 - 0.12, b.s0 + 0.02); for (const e of [-1.9, 1.8]) steel(e, e + 0.1, b.y1 - 0.12, b.y1 + 0.5, b.s0 - 0.5, b.s0); }
  }

  event(e: SimEvent, o: number) {
    // Fine glass powder hangs in the air where the body went through.
    if (e.type === 'glass') this.puff(e.x, e.y + 0.7, o - e.s - 2.6, 0.3, 1.6, 1);
    if (e.type !== 'plank' || !this.bridgeBox || this.broke.value.x < 1e5) return;
    this.broke.value.x = shared.time.value;
    this.puff(0, this.bridgeBox.y1 - 0.4, o - (this.bridgeBox.s1 + this.bridgeEnd) / 2, 0.6, (this.bridgeEnd - this.bridgeBox.s1) / 2);
    this.onNoise('crack', 1);
  }

  /** How far the billboard has fallen, in radians, when the runner is at `s`. Slowly at first, like every tall thing that tips over. */
  tipped(b: Box, s: number) {
    const k = Math.min(1, Math.max(0, (s - (b.s0 - LEANS)) / (LEANS - LIES))), after = Math.max(0, s - (b.s0 - LIES));
    return (Math.PI / 2) * (0.04 * k + 0.96 * k ** 5) - 0.02 * Math.abs(Math.sin(after * 1.5)) * Math.exp(-after * 0.9);
  }

  /** `dt` is game time. */
  update(r: Runner, view: View, o: number, dt: number) {
    const near = (b: Box | null, ahead: number) => !!b && b.s0 < view.s + ahead && b.s1 > view.s - 14, { panel, gates } = this;
    const board = this.board, seen = near(board, 150);
    panel.board.visible = panel.face.visible = seen && !this.wild;
    if (seen && board) {
      const at = (s: number, out: Matrix4) => out.makeTranslation(0, board.y1 - 0.12, o - board.s0).multiply(this.turn.makeRotationX(-this.tipped(board, s)));
      at(view.s - r.vs * dt, panel.was.value); at(view.s, this.m);
      for (const mesh of [panel.board, panel.face]) { mesh.matrixAutoUpdate = false; mesh.matrix.copy(this.m); }
      if (this.said === 0 && view.s > board.s0 - LEANS + 4) { this.said = 1; this.onNoise('creak', 0.8); }
      if (this.said === 1 && view.s > board.s0 - LIES) { this.said = 2; this.onNoise('crash', 1); this.puff(0, board.y1 - 0.1, o - board.s1 + 0.6, 1.4, 1.6); }
    }
    this.heli.update(this.zips, r, view, o, dt, !this.tall.some((s) => s > view.s - 45 && s < view.s + 170), this.wild); this.ruin.update(r, view, o, dt);
    this.train.visible = near(this.rails, 200);
    if (this.rails && this.train.visible) {
      const speed = this.rails.moves!, at = (r.time * speed) % CAR, z = o - (this.rails.s0 - CAR + at);
      this.train.position.set(0, this.rails.y1, z); this.trainWas.value.makeTranslation(0, this.rails.y1, z + speed * dt);
    }
    for (const g of gates) {
      g.mesh.visible = near(g.box, 90);
      if (!g.box || !g.mesh.visible) continue;
      const b = g.box, low = (s: number) => { const k = Math.min(1, Math.max(0, (s - b.s0 + 19) / 16)); return b.y0 + (b.y1 - b.y0) * 0.9 * (1 - k); };
      const at = (s: number, out: Matrix4) => out.makeTranslation((b.x0 + b.x1) / 2, b.y1, o - (b.s0 + b.s1) / 2).multiply(this.turn.makeScale(1, (b.y1 - low(s)) / 2.05, 1));
      at(view.s - r.vs * dt, g.was.value); g.mesh.matrixAutoUpdate = false; at(view.s, g.mesh.matrix);
    }
    const bridge = this.bridgeBox;
    this.bridge.visible = near(bridge, 100);
    if (bridge) { this.bridge.position.set(0, bridge.y1, o - bridge.s0); this.broke.value.y = view.s - bridge.s0; }
  }

  /** How loud the helicopter is, 0 to 1. */
  get rotor() { return this.heli.loud; }
  /** How loud the train is where the runner is, 0 to 1. */
  loud(s: number) { const b = this.rails; return b ? Math.max(0, 1 - Math.max(b.s0 - s, s - b.s1, 0) / 30) : 0; }
}
