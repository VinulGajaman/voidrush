import { Vector3 } from 'three/webgpu';

const { abs, min, max, floor, sin, sqrt } = Math;
/** The grid of points that a body is bent with: across, up and along the car. */
export const GX = 5, GY = 3, GZ = 9, NODES = GX * GY * GZ;
type Face = 'front' | 'back' | 'left' | 'right' | 'top';
/** How deep each side can be pushed in before the cage round the people stops it, as a share of the car's length, width or height. */
const DEEP: Record<Face, [axis: 0 | 1 | 2, share: number]> = { front: [2, 0.17], back: [2, 0.15], left: [0, 0.17], right: [0, 0.17], top: [1, 0.2] };
/** Newton for a car of 1400 kg: what it takes to begin to fold the sheet metal, and how much more with every metre. After crash tests: the nose is soft, then gets harder. */
const HARD: Record<Face, [number, number]> = { front: [230e3, 950e3], back: [190e3, 750e3], left: [130e3, 900e3], right: [130e3, 900e3], top: [90e3, 500e3] };
/** The same car always folds in its own way. */
const own = (i: number, k: number) => { const v = sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - floor(v); };
const q = new Vector3(), rel = new Vector3(), side = new Vector3(), got = new Vector3();

/**
 * What crashes have done to the body of one car. Metal that has given way does not come back: every blow bends the grid a little more,
 * and everything that is drawn or touched of the car follows it. Places are those of the model: y from the ground, -z is the front.
 */
export class Crush {
  /** For every point where it has been pushed to (metres), and how crumpled the metal is there, 0 to 1. */
  readonly grid = new Float32Array(NODES * 4);
  /** How far each side is pushed in. */
  readonly into: Record<Face, number> = { front: 0, back: 0, left: 0, right: 0, top: 0 };
  /** Goes up with every blow, so that the picture knows when to look again. */
  version = 0;
  constructor(readonly w: number, readonly h: number, readonly l: number, private seed = 1) {}
  get hurt() { return this.version > 0; }
  /** How broken the glass is: windshield, left, right, rear. 0 is whole, above a half the panes at the sides are gone. */
  readonly glass = [0, 0, 0, 0];
  private crack(i: number, k: number) { this.glass[i] = min(1, this.glass[i] + k); }
  clear() { this.glass.fill(0); this.grid.fill(0); for (const k of Object.keys(this.into) as Face[]) this.into[k] = 0; this.version = 0; }

  /** Which side a push along `dir` (into the car) meets. */
  face(dir: Vector3): Face { const x = abs(dir.x), y = abs(dir.y), z = abs(dir.z) * 1.02; return z >= x && z >= y ? (dir.z > 0 ? 'front' : 'back') : x >= y ? (dir.x > 0 ? 'left' : 'right') : 'top'; }
  room(f: Face) { const [axis, share] = DEEP[f], long = axis === 2 ? this.l : axis === 0 ? this.w : this.h; return max(0, long * share - this.into[f]); }
  /** The most this side can push back with now. */
  force(f: Face, mass: number) { const [a, b] = HARD[f]; return ((a + b * this.into[f]) * mass) / 1400; }

  /** Pushes the body in by `deep` metres at `at`, along `dir`. `wide` is how broad the thing is that hits it. */
  hit(at: Vector3, dir: Vector3, deep: number, wide = 0.5) {
    const f = this.face(dir); // The floor is one stiff box: it does not fold.
    if (deep < 0.004 || (f === 'top' && dir.y > 0)) return; const { w, h, l, grid } = this, long = f === 'front' || f === 'back' ? 0.3 * l : f === 'top' ? 0.7 * h : 0.42 * w;
    this.into[f] += min(this.room(f), deep); this.version++;
    if (f === 'front') this.crack(0, deep * 1.7); else if (f === 'back') this.crack(3, deep * 2.6); else if (f === 'top') for (let i = 0; i < 4; i++) this.crack(i, deep * 4); else { this.crack(f === 'left' ? 1 : 2, deep * 4.5); this.crack(0, deep); }
    for (let i = 0; i < NODES; i++) {
      const ix = i % GX, iy = floor(i / GX) % GY, iz = floor(i / (GX * GY)), o = i * 4;
      q.set((ix / (GX - 1) - 0.5) * w, (iy / (GY - 1)) * h, (iz / (GZ - 1) - 0.5) * l);
      // How far inside the car this point lies behind the place that was hit, and how far beside it.
      rel.copy(q).sub(at); const behind = rel.dot(dir), beside = side.copy(rel).addScaledVector(dir, -behind); if (f !== 'top') beside.y *= 0.45;
      const off = beside.length(), near = 1 - min(1, max(0, (off - wide) / 0.62)), share = near * near * (3 - 2 * near); if (share <= 0) continue;
      const depth = max(0, 1 - max(0, behind) / long); if (depth <= 0) continue;
      // The cage round the people is stiff: there the metal gives way least.
      const cage = abs(q.z) < 0.2 * l && f !== 'left' && f !== 'right' ? 0.4 : 1, luck = 0.72 + 0.56 * own(i, this.seed);
      const go = deep * share * depth * cage * luck;
      got.copy(dir).multiplyScalar(go);
      // What is pressed together has to go somewhere: the bonnet folds up, the sides bulge out.
      if (f === 'front' || f === 'back') { got.y += go * (iy === 2 ? 0.55 : iy === 1 ? 0.2 : -0.06) * (depth < 0.95 ? 1 : 0.35); got.x += go * 0.22 * (ix / (GX - 1) - 0.5) * 2 * (own(i, 7) - 0.2); }
      else if (f === 'top') got.x += go * 0.3 * (ix / (GX - 1) - 0.5) * 2; else { got.z += go * 0.35 * (own(i, 3) - 0.5); got.y += go * 0.15 * (own(i, 5) - 0.4); }
      grid[o] += got.x; grid[o + 1] += got.y; grid[o + 2] += got.z; grid[o + 3] = min(1, grid[o + 3] + (share * (0.35 + 0.65 * depth) * deep) / 0.32);
      // No fold is deeper than the car allows.
      const mx = 0.24 * w, my = 0.34 * h, mz = 0.19 * l; grid[o] = max(-mx, min(mx, grid[o])); grid[o + 1] = max(-my, min(0.3 * h, grid[o + 1])); grid[o + 2] = max(-mz, min(mz, grid[o + 2]));
    }
  }
  /** How far a point of the body has been moved. */
  moved(out: Vector3, x: number, y: number, z: number) {
    out.set(0, 0, 0); if (!this.version) return out; const { grid } = this;
    const gx = min(1, max(0, x / this.w + 0.5)) * (GX - 1), gy = min(1, max(0, y / this.h)) * (GY - 1), gz = min(1, max(0, z / this.l + 0.5)) * (GZ - 1), ix = min(GX - 2, floor(gx)), iy = min(GY - 2, floor(gy)), iz = min(GZ - 2, floor(gz)), fx = gx - ix, fy = gy - iy, fz = gz - iz;
    for (let k = 0; k < 8; k++) { const a = k & 1, b = (k >> 1) & 1, c = k >> 2, o = (ix + a + GX * (iy + b + GY * (iz + c))) * 4, s = (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (c ? fz : 1 - fz); out.x += grid[o] * s; out.y += grid[o + 1] * s; out.z += grid[o + 2] * s; }
    return out;
  }
  /** How deep a blow of this speed goes when something hard hits only a small part of the body, as when it rolls over the road. */
  static dent(speed: number, mass: number) { return min(0.24, max(0, speed - 1.6) * sqrt(mass / 1400) * 0.026); }
}
