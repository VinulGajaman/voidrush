import { BoxGeometry, BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type Material } from 'three/webgpu';
import { T3, type N } from './surface';
const { attribute, positionGeometry, varying, vec3, min } = T3;

/** A box whose edges are rounded by the same few centimetres whatever its size: 8 corners of 3 points each. */
function geometry() {
  const corner: number[] = [], inset: number[] = [], normal: number[] = [], index: number[] = [];
  const id = (sx: number, sy: number, sz: number, axis: number) => (((sx + 1) / 2) * 4 + ((sy + 1) / 2) * 2 + (sz + 1) / 2) * 3 + axis;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) for (let axis = 0; axis < 3; axis++) {
    const s = [sx, sy, sz];
    corner.push(sx, sy, sz);
    for (let k = 0; k < 3; k++) { inset.push(k === axis ? 0 : s[k]); normal.push(k === axis ? s[k] : 0); }
  }
  const at = (i: number) => [0, 1, 2].map((k) => corner[i * 3 + k] - inset[i * 3 + k] * 0.1);
  const tri = (a: number, b: number, c: number) => {
    const [p, q, r] = [at(a), at(b), at(c)], u = q.map((v, i) => v - p[i]), w = r.map((v, i) => v - p[i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const out = n[0] * (p[0] + q[0] + r[0]) + n[1] * (p[1] + q[1] + r[1]) + n[2] * (p[2] + q[2] + r[2]);
    if (out > 0) index.push(a, b, c); else index.push(a, c, b);
  };
  const quad = (a: number, b: number, c: number, d: number) => { tri(a, b, c); tri(a, c, d); };
  const make = (axis: number, u: number, v: number, sa: number, su: number, sv: number, which: number) => {
    const s = [0, 0, 0]; s[axis] = sa; s[u] = su; s[v] = sv; return id(s[0], s[1], s[2], which);
  };
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    for (const sa of [-1, 1]) quad(make(axis, u, v, sa, -1, -1, axis), make(axis, u, v, sa, 1, -1, axis), make(axis, u, v, sa, 1, 1, axis), make(axis, u, v, sa, -1, 1, axis));
    // The edges that run along this axis.
    for (const su of [-1, 1]) for (const sv of [-1, 1]) quad(make(axis, u, v, -1, su, sv, u), make(axis, u, v, 1, su, sv, u), make(axis, u, v, 1, su, sv, v), make(axis, u, v, -1, su, sv, v));
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) tri(id(sx, sy, sz, 0), id(sx, sy, sz, 1), id(sx, sy, sz, 2));
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(corner), 3));
  g.setAttribute('inset', new BufferAttribute(new Float32Array(inset), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setIndex(index);
  return g;
}

/** A plain cube for small parts that are only seen from some way off: a quarter of the corners. */
function cube() {
  const from = new BoxGeometry(2, 2, 2), g = new InstancedBufferGeometry(), n = from.attributes.position.count;
  g.setAttribute('position', from.attributes.position); g.setAttribute('normal', from.attributes.normal);
  g.setAttribute('inset', new BufferAttribute(new Float32Array(n * 3), 3));
  g.setIndex(from.index);
  return g;
}
const fraction = (v: number) => v - Math.floor(v);
/** Four numbers from 0 to 1 that decide how a house looks, the same for the picture and for the parts that are built onto it. */
export const styleOf = (seed: number) => [1, 2, 3, 4].map((k) => (Math.floor(fraction(Math.sin(seed * 91.7 + k * 37.3) * 4375.85) * 32) + 0.5) / 32) as [number, number, number, number];
export const packed = (seed: number) => styleOf(seed).reduce((sum, h, k) => sum + Math.floor(h * 32) * 32 ** k, 0);
/** Shader inputs of a box: its half size, four free numbers, and the place on it measured from its middle. */
// Not blended between corners: the random numbers made from them change completely with the smallest rounding error.
export const boxHalf: N = varying(attribute('half', 'vec3'), 'vBoxHalf').setInterpolation('flat');
export const boxLook: N = varying(attribute('look', 'vec4'), 'vBoxLook').setInterpolation('flat');
const place = (bevel: number) => {
  const half = attribute('half', 'vec3'), round = min(bevel, min(half.x, min(half.y, half.z)).mul(0.45));
  return positionGeometry.mul(half).sub(attribute('inset', 'vec3').mul(round));
};
export const boxPlace: N = varying(vec3(place(0.03)), 'vBoxPlace');

/** Many boxes of any size in one draw call. */
export class Boxes {
  readonly mesh: Mesh;
  private geo: InstancedBufferGeometry;
  private center: InstancedBufferAttribute; private half: InstancedBufferAttribute; private look: InstancedBufferAttribute;
  count = 0;
  /** Where the corners of the boxes are, for a second material on the same boxes. */
  readonly place: N;

  constructor(readonly max: number, material: Material & { positionNode?: N }, bevel = 0.03) {
    this.geo = bevel > 0 ? geometry() : cube();
    const make = (name: string, n: number) => {
      const a = new InstancedBufferAttribute(new Float32Array(max * n), n);
      a.setUsage(DynamicDrawUsage);
      this.geo.setAttribute(name, a);
      return a;
    };
    this.center = make('center', 3); this.half = make('half', 3); this.look = make('look', 4);
    material.positionNode = this.place = place(bevel).add(attribute('center', 'vec3'));
    this.mesh = new Mesh(this.geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.geo.instanceCount = 0;
  }
  /** Sets one box. `z0` is the near end of the drawing axis, so it is smaller than `z1`. */
  set(i: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, a = 0, b = 0, c = 0, d = 0) {
    if (i >= this.max) return;
    this.center.setXYZ(i, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.half.setXYZ(i, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2);
    this.look.setXYZW(i, a, b, c, d);
  }
  add(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, a = 0, b = 0, c = 0, d = 0) {
    this.set(this.count, x0, x1, y0, y1, z0, z1, a, b, c, d);
    if (this.count < this.max) this.count++;
  }
  done() {
    this.geo.instanceCount = this.count;
    for (const a of [this.center, this.half, this.look]) a.needsUpdate = true;
  }
}
