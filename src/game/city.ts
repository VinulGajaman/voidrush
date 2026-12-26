import {
  BufferGeometry, Color, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion, Scene, Vector3, BoxGeometry,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Course } from '../sim/course';
import type { Soar } from '../sim/types';
import { DROP } from '../wing/route';
import type { Art } from './assets';
import { Boxes, boxLook, packed, styleOf } from './boxes';
import { layer } from './layers';
import { inMirror } from './mirror';
import { inRear } from '../car/rear';
import { cityMaterial, wallTint } from './materials';
import { Surface, T3, bend, f1, noise, photo, plane, shared, stillVelocity, waveTexture, grey, type N } from './surface';
import { now, sky } from './weather';
const { abs, attribute, float, floor, fract, max, mix, normalLocal, positionLocal, positionWorld, sin, smoothstep, step, texture, vec2, vec3, exp, fwidth, normalWorldGeometry } = T3;

const CELL = 30, CELLS = 18, BACK = 2;
/** Distance of each row of houses from the middle; the sea is on the left. */
const LANES = [-83, -56, -28, 28, 56, 84, 114, 146, 180, 216];
/** Cells that go on behind the detailed ones, up to 1.6 km away. */
const BEYOND = 37;
/** Cells that stay behind in simple shapes, for whoever looks back. */
const PAST = 20;
/** The rows from the middle outward. */
const ORDER = LANES.map((_, i) => i).sort((a, b) => Math.abs(LANES[a]) - Math.abs(LANES[b]));
const PARTS = 13, FAR = 170, SKYLINE = 100, AHEAD = 60, SHORE = -112;
const CARS = 44, TREES = 60;
/** Cells whose fronts get real depth. */
const RELIEF = 9;
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

type House = ReturnType<City['house']>;
/** Everything around the course: houses, streets with cars and trees, the beach and the sea. */
export class City {
  streetY = -62;
  private houses: Boxes; private relief: Boxes; private beyond: Boxes; private far: Boxes; private skyline: Boxes;
  private street: Mesh; private sea: Mesh; private beach: Mesh;
  private cars: InstancedMesh; private trees: InstancedMesh;
  private farAt = NaN; private first = NaN;
  private level = new Map<number, number>();
  private m = new Matrix4(); private p = new Vector3(); private k = new Vector3(1, 1, 1); private q = new Quaternion();
  private back = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
  private clock = 0;

  constructor(scene: Scene, art: Art) {
    const skin = cityMaterial(art);
    this.houses = new Boxes(CELLS * LANES.length * PARTS, skin, 0.05);
    this.relief = new Boxes(9000, reliefMaterial(art), 0);
    this.far = new Boxes(FAR * 4, cityMaterial(art, true), 0.05);
    this.beyond = new Boxes((BEYOND + PAST) * LANES.length * 2, cityMaterial(art, true), 0.05);
    this.skyline = new Boxes(SKYLINE * 4, cityMaterial(art, true), 0.05);
    for (const b of [this.beyond, this.far, this.skyline]) b.mesh.castShadow = b.mesh.receiveShadow = false;
    this.street = new Mesh(new PlaneGeometry(620, 1700).rotateX(-Math.PI / 2).translate(198, 0, 0), streetMaterial(art));
    this.beach = new Mesh(new PlaneGeometry(40, 1700, 1, 1).rotateX(-Math.PI / 2), beachMaterial(art));
    this.sea = new Mesh(new PlaneGeometry(9000, 14000).rotateX(-Math.PI / 2).translate(-4500, 0, 0), seaMaterial());
    for (const m of [this.street, this.beach, this.sea]) { m.receiveShadow = m !== this.sea; m.frustumCulled = false; scene.add(m); }
    this.cars = new InstancedMesh(carGeometry(), carMaterial(), CARS);
    this.trees = new InstancedMesh(treeGeometry(), treeMaterial(), TREES);
    for (const m of [this.cars, this.trees]) { m.frustumCulled = false; m.receiveShadow = true; scene.add(m); }
    const paint = [0xb9bcbe, 0x20262c, 0x8a2a1c, 0xd9dad8, 0x2c4a5c, 0x6d6f70, 0xcfa53a];
    for (let i = 0; i < CARS; i++) this.cars.setColorAt(i, new Color(paint[Math.floor(hash(i * 3.3) * paint.length)]));
    // What is near is drawn first, so that the card can skip whatever it hides.
    [this.cars, this.trees, this.relief.mesh, this.houses.mesh, this.beyond.mesh, this.far.mesh, this.skyline.mesh, this.street, this.beach, this.sea].forEach((o, i) => { o.renderOrder = 1 + i * 0.5; });
    layer(this.houses.mesh, 'large');
    layer(this.relief.mesh, 'small');
    inMirror(this.houses.mesh, this.beyond.mesh, this.far.mesh, this.skyline.mesh, this.sea); inRear(this.houses.mesh, this.beyond.mesh, this.far.mesh, this.skyline.mesh, this.sea, this.street);
    scene.add(this.houses.mesh, this.relief.mesh, this.beyond.mesh, this.far.mesh, this.skyline.mesh);
  }

  /** The flight that has begun: from here on the houses go down along its way, and the street lies far below. */
  private gone: Soar | null = null;
  deep(f: Soar) { this.gone = f; this.level.clear(); this.first = NaN; this.streetY = f.y0 - DROP - 62; }

  reset(y = -62) { this.gone = null; this.level.clear(); this.farAt = this.first = NaN; this.streetY = y; }

  update(course: Course, s: number, y: number, originS: number, moved: boolean, dt: number) {
    this.clock += dt;
    // The ground follows the climb of the course so slowly that nobody sees it.
    const falls = this.gone && s < this.gone.s0 + this.gone.route.length;
    if (!falls) this.streetY += (y - 62 - this.streetY) * Math.min(1, dt * 0.12);
    const z = -(s - originS), g = this.streetY;
    this.drawHouses(course, s, originS, moved);
    this.street.position.set(0, g, Math.round(z / 30) * 30);
    this.beach.position.set(SHORE - 14, g - 0.6, Math.round(z / 30) * 30);
    this.sea.position.set(SHORE - 6, g - 2.2, Math.round(z / 24) * 24);
    for (let i = 0; i < CARS; i++) {
      const lane = i % 4, away = lane % 2 === 0, x = [12.6, 15.4, -15.4, -12.6][lane], speed = (away ? 1 : -1) * (9 + 5 * hash(i));
      const loop = 520, at = hash(i * 7.7) * loop + this.clock * speed, w = (((at - s + 90) % loop) + loop) % loop - 90;
      this.cars.setMatrixAt(i, this.m.compose(this.p.set(x, g + 0.02, z - w), away ? this.q.identity() : this.back, this.k.set(1, 1, 1)));
    }
    this.cars.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < TREES; i++) {
      const loop = (TREES / 2) * 15, at = (i >> 1) * 15 + 7, w = (((at - s + 60) % loop) + loop) % loop - 60, size = 0.8 + 0.5 * hash(i * 1.9);
      this.trees.setMatrixAt(i, this.m.compose(this.p.set((i % 2 ? 1 : -1) * 18.2, g, z - w), this.q.identity(), this.k.setScalar(size)));
    }
    this.trees.instanceMatrix.needsUpdate = true;
  }

  /** Size and place of one house, always the same for the same cell and row. */
  house(seed: number, cell: number, lane: number, y: number, originS: number) {
    const middle = LANES[lane], r = (k: number) => hash(cell * 31.7 + lane * 7.3 + k * 3.1 + (seed % 997));
    const row = Math.abs(middle) < 30 ? 0 : 1, sea = middle < 0;
    const width = 17 + 6 * r(1), depth = 20 + 5 * r(2), x = middle + (row ? 0 : Math.sign(middle) * 0.5) + (r(3) - 0.5) * 2, zc = -((cell + 0.5) * CELL - originS);
    const high = r(4) < (sea ? 0.08 : row ? 0.2 : 0.16);
    const top = y + (high ? 6 + 22 * r(5) : -5 - (sea ? 30 : 24) * r(5)) + (middle > 100 ? 10 * r(8) : 0);
    return { r, x, zc, width, depth, top, base: Math.min(y - 120, this.streetY - 2), look: r(6) * 50 + 1, tone: 0.86 + 0.2 * r(7), x0: x - width / 2, x1: x + width / 2, z0: zc - depth / 2, z1: zc + depth / 2, upper: r(14) < 0.45 ? 3.3 * Math.ceil(r(15) * 3) + 1.6 : 0 };
  }

  /**
   * Real depth on the fronts that can be seen from the course: a ledge at every floor, pillars between the windows, balconies.
   * They stand exactly where the painted windows leave room for them. `far` leaves out what is too small to see.
   */
  private dressFront(house: House, middle: number, far: boolean, skip = 0) {
    const h = skip ? { ...house, top: house.top - skip * 3.3 } : house;
    const [h1, h2, h3, h4] = styleOf(h.look), glassy = h3 > 0.8, ribbon = h3 > 0.66 && !glassy, storey = 3.3, tone = h.tone;
    const faces = [{ along: 'z', at: middle > 0 ? h.x0 : h.x1, out: middle > 0 ? -1 : 1, a: h.z0, b: h.z1 }, { along: 'x', at: h.z1, out: 1, a: h.x0, b: h.x1 }] as const;
    const floors = skip ? 19 : far ? 9 : 13, high = 0.92 * (0.72 + 0.23 * h4), style = packed(h.look);
    for (const f of faces) {
      const width = f.b - f.a, bays = Math.max(1, Math.floor(width / (2.3 + 1.6 * h1))), bay = width / bays, bottom = h.top - 1.5 - storey * floors;
      /** A box on this front: from `u0` to `u1` along it, standing out by `d`. `kind` 0 stone, 1 dark metal, 2 glass rail. */
      const put = (u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, kind = 0) => {
        const n0 = f.at + f.out * d0, n1 = f.at + f.out * d1, lo = Math.min(n0, n1), hi = Math.max(n0, n1);
        if (f.along === 'z') this.relief.add(lo, hi, y0, y1, f.a + u0, f.a + u1, h.look, kind, tone, style); else this.relief.add(f.a + u0, f.a + u1, y0, y1, lo, hi, h.look, kind, tone, style);
      };
      if (glassy) { for (let k = 0; k <= bays; k++) put(k * bay - 0.05, k * bay + 0.05, bottom, h.top - 0.8, 0, 0.16, 1); continue; }
      const step = ribbon ? 1 : h3 < 0.4 ? 4 : 1;
      for (let k = 0; k <= floors; k += step) put(-0.1, width + 0.1, h.top - 1.5 - k * storey - 0.13, h.top - 1.5 - k * storey + 0.13, 0, ribbon ? 0.22 : 0.14);
      if (ribbon) continue;
      const pillars = h2 > 0.35, open = h1 > 0.42 && !far;
      if (pillars) for (let k = 0; k <= bays; k++) { const w = Math.min(0.26, bay * 0.5 - (0.24 + 0.12 * h2) * bay - 0.05); if (w > 0.08) put(k * bay - w, k * bay + w, bottom, h.top - 0.8, 0, 0.2); }
      for (let k = 0; k < bays; k++) for (let n = 0; n < floors; n++) {
        const u = (k + 0.5) * bay, sill = h.top - 1.5 - (n + 0.5) * storey - high;
        if (open && (k + Math.floor(h4 * 32)) % 3 === 0) {
          // A balcony: floor, a rail in front and one at each side.
          const w = bay * 0.44, y = sill - 0.35, rail = h2 > 0.6 ? 0 : 1;
          put(u - w, u + w, y - 0.14, y, 0, 1.15);
          if (rail) { put(u - w, u + w, y + 0.95, y + 1.0, 1.08, 1.14, 1); for (let r = 0; r <= 6; r++) put(u - w + (r / 6) * (2 * w - 0.04), u - w + (r / 6) * (2 * w - 0.04) + 0.04, y, y + 0.95, 1.09, 1.13, 1); }
          else put(u - w, u + w, y, y + 0.95, 1.04, 1.15);
          put(u - w, u - w + 0.05, y, y + 0.98, 0, 1.1, rail); put(u + w - 0.05, u + w, y, y + 0.98, 0, 1.1, rail);
        } else if (!far && n < 9) put(u - (0.24 + 0.12 * h2) * bay - 0.1, u + (0.24 + 0.12 * h2) * bay + 0.1, sill - 0.1, sill, 0, 0.18);
      }
    }
  }

  /**
   * The course is only known a little way ahead, so the height of far cells is a guess. It is corrected in steps too small to
   * see from there, and stays fixed once a cell is near.
   */
  private levels(course: Course, first: number) {
    for (const cell of this.level.keys()) if (cell < first - PAST) this.level.delete(cell);
    for (let cell = first; cell < first + CELLS + BEYOND; cell++) {
      const at = (cell + 0.5) * CELL, y = course.levelAt(at, this.gone), now = this.level.get(cell), away = cell - first;
      if (now === undefined) this.level.set(cell, y);
      else if (away >= CELLS) { const most = 0.03 * away; this.level.set(cell, now + Math.max(-most, Math.min(most, y - now))); }
    }
  }

  private drawHouses(course: Course, s: number, originS: number, moved: boolean) {
    const first = Math.floor(s / CELL) - BACK;
    if (first !== this.first || moved) {
      if (first !== this.first) this.levels(course, first);
      this.first = first;
      let i = 0;
      for (let cell = first; cell < first + CELLS; cell++) {
        for (const lane of ORDER) {
          const middle = LANES[lane], h = this.house(course.seed, cell, lane, this.level.get(cell)!, originS), { r, x, zc, width, depth, top, x0, x1, z0, z1 } = h, wall = 1.0, t = 0.28, style = packed(h.look);
          const box = (a0: number, a1: number, y0: number, y1: number, c0: number, c1: number, blank = 1, shade = h.tone) => { if (a1 > a0 && y1 > y0) this.houses.set(i++, a0, a1, y0, y1, c0, c1, h.look, blank, shade, style); };
          box(x0, x1, h.base, top, z0, z1, 0);
          box(x0, x0 + t, top, top + wall, z0, z1); box(x1 - t, x1, top, top + wall, z0, z1);
          box(x0 + t, x1 - t, top, top + wall, z0, z0 + t); box(x0 + t, x1 - t, top, top + wall, z1 - t, z1);
          // Lift house, plant and a smaller upper part break up the roof line.
          const cx = x + (r(9) - 0.5) * width * 0.4, cz = zc + (r(10) - 0.5) * depth * 0.4;
          box(cx - 2.2, cx + 2.2, top, top + 2.8 + r(11), cz - 1.8, cz + 1.8);
          const ex = x + (r(12) - 0.5) * width * 0.6, ez = zc + (r(13) - 0.5) * depth * 0.6;
          box(ex - 1.5, ex + 1.5, top, top + 1.2, ez - 0.8, ez + 0.8, 1, 0.75);
          if (h.upper) box(x0 + 3, x1 - 3, top, top + h.upper, z0 + 3, z1 - 4, 0); else box(x, x, top, top, zc, zc);
          // A cornice, and fronts that step forward, so that no house is only a box.
          const c = 0.35 + 0.3 * r(20);
          if (r(21) < 0.7) box(x0 - c, x1 + c, top - 0.75, top - 0.2, z0 - c, z1 + c); else box(x, x, top, top, zc, zc);
          const front = middle > 0 ? x0 : x1, out = 0.9 + 0.9 * r(22), half = 1.7 + 1.2 * r(23), shift = depth * (0.2 + 0.08 * r(24));
          for (const sign of [-1, 1]) {
            if (r(25) < 0.55) box(front - out, front + out, h.base, top - (r(26) < 0.5 ? 1 : 4.4), zc + sign * shift - half, zc + sign * shift + half, 0, h.tone * 0.97);
            else box(x, x, top, top, zc, zc);
          }
          // A water tank or a chimney stack.
          const tx = x + (r(27) - 0.5) * width * 0.55, tz = zc + (r(28) - 0.5) * depth * 0.55, big = r(29) < 0.5;
          box(tx - (big ? 1.4 : 0.45), tx + (big ? 1.4 : 0.45), top + (big ? 1.2 : 0), top + (big ? 3.6 : 2.6), tz - (big ? 1.4 : 0.8), tz + (big ? 1.4 : 0.8), 1, big ? 0.6 : 0.8);
          const px = x + (r(16) - 0.5) * width * 0.7, pz = zc + (r(17) - 0.5) * depth * 0.7;
          box(px - 0.06, px + 0.06, top, top + 3 + 4 * r(18), pz - 0.06, pz + 0.06, 1, 0.5);
        }
      }
      this.relief.count = 0;
      for (let cell = first; cell < first + RELIEF; cell++) for (const lane of ORDER) if (Math.abs(LANES[lane]) < 90) {
        // In the canyon the eyes are far below the roofs, so the depth has to be down there, on the two rows that can be seen.
        const h = this.house(course.seed, cell, lane, this.level.get(cell)!, originS), f = this.gone, at = (cell + 0.5) * CELL - (f?.s0 ?? 0), way = f && at > 0 && at < f.route.length ? f.y0 + f.route.y(at) : NaN, skip = way < h.top - 40 ? Math.floor((h.top - way - 32) / 3.3) : 0;
        if (skip && Math.abs(LANES[lane]) > 30) continue;
        this.dressFront(h, LANES[lane], cell - first > 5, skip);
      }
      this.relief.done();
      this.houses.count = i;
      this.houses.done();
      // Further away the same houses go on in simple shapes, so nothing appears out of nowhere.
      let n = 0;
      for (let cell = first - PAST; cell < first + CELLS + BEYOND; cell++) for (const lane of ORDER) {
        if (cell === first) cell += CELLS;
        const h = this.house(course.seed, cell, lane, this.level.get(cell) ?? this.level.get(first)!, originS);
        this.beyond.set(n++, h.x0, h.x1, h.base, h.top + 0.8, h.z0, h.z1, h.look, 0, h.tone, packed(h.look));
        if (h.upper) this.beyond.set(n++, h.x0 + 3, h.x1 - 3, h.top, h.top + h.upper, h.z0 + 3, h.z1 - 4, h.look, 0, h.tone, packed(h.look));
      }
      this.beyond.count = n;
      this.beyond.done();
    }
    // Both groups of towers are built round height 0 and follow the slow climb of the street as a whole.
    this.far.mesh.position.y = this.skyline.mesh.position.y = this.streetY;
    // Too far away to come closer: the skyline ahead travels along.
    this.skyline.mesh.position.z = -(s - originS);
    const farCell = Math.floor(s / 120);
    if (farCell === this.farAt && !moved) return;
    this.farAt = farCell;
    const tower = (to: Boxes, i: number, k: number, x: number, z: number) => {
      const size = 24 + 26 * hash(k * 9.1), up = 5 + (to === this.skyline ? 190 : 125) * hash(k * 4.7) ** 2.2, look = hash(k) * 50 + 1, style = packed(look), tall = up > 38;
      // Tall towers step back toward the top and end in a spire, like the old skyscrapers.
      const part = (n: number, half: number, y0: number, y1: number, blank = 0) => to.set(i * 4 + n, x - half, x + half, y0, y1, z - half, z + half, look, blank, 0.9, style);
      part(0, size / 2, -40, 45 + up * (tall ? 0.55 : 1));
      part(1, tall ? size * 0.37 : 0, 0, tall ? 45 + up * 0.82 : 0);
      part(2, tall ? size * 0.23 : 0, 0, tall ? 45 + up : 0);
      part(3, tall ? 0.7 : 0, 0, tall ? 45 + up + 9 + 22 * hash(k * 3.3) : 0, 1);
    };
    for (let i = 0; i < FAR; i++) {
      // Towers behind the near city, thinning out toward the coast.
      const loop = 2400, at = hash(i * 5.1) * loop, w = (((at - farCell * 120 + 200) % loop) + loop) % loop - 200;
      tower(this.far, i, i, 250 + hash(i * 2.3) ** 1.3 * 900, -(farCell * 120 + w - originS));
    }
    this.far.count = FAR * 4;
    this.far.done();
    if (this.skyline.count) return;
    for (let i = 0; i < SKYLINE; i++) tower(this.skyline, i, i + 500, i < AHEAD ? -80 + 900 * hash(i * 2.9) : -60 + 1100 * hash(i * 2.9), i < AHEAD ? -1300 - 1000 * hash(i * 6.3) : 750 + 900 * hash(i * 6.3));
    this.skyline.count = SKYLINE * 4;
    this.skyline.done();
  }
}

/** Stone ledges and pillars take the colour of their house; look.y: 1 dark metal. */
function reliefMaterial(art: Art) {
  const f = plane(), stone = photo(art.maps.plaster, f.uv, 3), metal = step(0.5, boxLook.y), tint = wallTint(), dirt = noise(vec2(f.uv.x.div(3), f.uv.y.div(40)));
  const m = new Surface();
  m.colorNode = mix(tint.mul(grey(stone.color).mul(1.3).add(0.3)).mul(mix(0.6, 1.05, dirt.w)), vec3(0.045, 0.05, 0.055), metal).mul(boxLook.z);
  m.colorNode = (m.colorNode as N).mul(mix(1, 0.7, now.soak)); m.roughnessNode = mix(f1(0.88), f1(0.45), metal).mul(mix(1, 0.6, now.soak));
  m.normalNode = bend(stone.normal.mul(0.5).mul(metal.oneMinus()), f);
  m.mrtNode = stillVelocity();
  return m;
}

function streetMaterial(art: Art) {
  const p = positionWorld, m = new Surface(), x = abs(p.x), uv = vec2(p.x, p.z), stone = photo(art.maps.gravel, uv, 4), spots = noise(uv.div(30));
  // Road from 10.5 to 17.5 on both sides, a cross street in every 30 m cell.
  const cross = abs(fract(p.z.div(30)).sub(0.5)).mul(30), crossRoad = smoothstep(3.1, 3.0, cross.sub(0).min(float(15).sub(cross))).mul(step(10, x));
  const cellEdge = float(15).sub(cross), street = max(step(10.5, x).mul(step(x, 17.5)), step(cellEdge, 3)).toVar();
  const w = max(fwidth(p.x), fwidth(p.z)), line = (d: N, half: number) => smoothstep(half, float(half).sub(w).min(half - 0.02), abs(d));
  const dash = line(x.sub(14), 0.09).mul(step(0.45, fract(p.z.div(6)))).mul(step(3, cellEdge));
  const zebra = step(0.5, fract(p.x.div(1.2))).mul(step(3.6, cellEdge)).mul(step(cellEdge, 6.2)).mul(step(10.8, x)).mul(step(x, 17.2));
  const side = line(x.sub(10.7), 0.06).add(line(x.sub(17.3), 0.06)).mul(step(3, cellEdge));
  const asphalt = vec3(0.075, 0.078, 0.083).mul(grey(stone.color).mul(1.6).add(0.45)).mul(mix(0.75, 1.15, spots.x)), pave = vec3(0.34, 0.33, 0.31).mul(grey(stone.color).mul(1.2).add(0.5));
  const lawn = step(0.8, noise(floor(vec2(p.x, p.z.sub(shared.origin)).div(30)).mul(0.37)).x).mul(step(20, x));
  m.colorNode = mix(mix(pave, vec3(0.07, 0.11, 0.035), lawn), asphalt, street).add(max(max(dash, zebra), side).mul(0.5).mul(mix(0.6, 1, spots.y))).add(crossRoad.mul(0)).mul(mix(1, 0.6, now.soak));
  m.roughnessNode = mix(mix(f1(0.9), mix(0.85, 0.32, step(0.55, spots.z)), street), 0.16, now.soak.mul(0.85));
  // Street lamps stand between the trees on both sides and paint warm rings on the ground.
  const ring = vec2(x.sub(18.2), fract(p.z.sub(shared.origin).div(30)).sub(0.5).mul(30)).length();
  m.emissiveNode = (m.colorNode as N).mul(vec3(1, 0.62, 0.28)).mul(exp(ring.mul(ring).mul(-0.018)).mul(3.4).add(0.12)).mul(smoothstep(0.25, 0.9, sky.lights));
  m.normalNode = bend(stone.normal.mul(0.5), { t: vec3(1, 0, 0), b: vec3(0, 0, 1) });
  m.mrtNode = stillVelocity();
  return m;
}

function beachMaterial(art: Art) {
  const p = positionWorld, m = new Surface(), stone = photo(art.maps.gravel, p.xz, 4), n = noise(p.xz.div(40));
  const wet = smoothstep(SHORE - 4, SHORE - 12, p.x.add(n.x.mul(5)));
  m.colorNode = mix(vec3(0.62, 0.5, 0.34), vec3(0.27, 0.21, 0.14), wet).mul(grey(stone.color).add(0.5));
  m.roughnessNode = mix(f1(0.95), f1(0.35), wet);
  m.mrtNode = stillVelocity();
  return m;
}

function seaMaterial() {
  const p = positionWorld, m = new Surface(), t = shared.time, far = p.distance(shared.eye);
  // Each layer of waves lies at its own angle and is bent a little, so that the repeating never lines up into a grid.
  const at = vec2(p.x, p.z.sub(shared.origin)), bent = at.add(noise(at.div(700)).xy.sub(0.5).mul(90));
  const w = (size: number, turn: number, dx: number, dz: number) => {
    const c = Math.cos(turn), s = Math.sin(turn), g = texture(waveTexture, vec2(bent.dot(vec2(c, s)), bent.dot(vec2(-s, c))).div(size).add(vec2(dx, dz).mul(t))).xy.sub(0.5);
    return vec2(g.dot(vec2(c, -s)), g.dot(vec2(s, c)));
  };
  const small = w(9, 0.5, 0.035, 0.05).add(w(14, -0.9, -0.04, 0.03)), wide = w(61, 0.32, 0.012, 0.016).add(w(97, -0.55, 0.009, -0.007)).add(w(233, 1.1, 0.004, 0.003)).mul(0.75);
  const slope = small.mul(exp(far.mul(-0.003))).mul(0.5).add(wide.mul(0.42)), n = noise(at.div(80));
  const reach = p.x.sub(SHORE - 14).negate(), surf = reach.sub(n.y.mul(8)).sub(sin(t.mul(0.35).add(n.x.mul(6))).mul(2.5));
  const swash = smoothstep(4, 0, surf), breaker = smoothstep(0.8, 1, sin(reach.mul(0.34).add(t.mul(0.55)).add(n.z.mul(5)))).mul(smoothstep(42, 6, reach));
  const foam = max(swash, breaker.mul(0.85)).mul(smoothstep(0.25, 0.7, noise(at.div(7).add(t.mul(0.02))).z));
  m.colorNode = mix(mix(vec3(0.07, 0.25, 0.26), vec3(0.008, 0.045, 0.065), smoothstep(0, 70, reach)), vec3(0.85, 0.9, 0.92), foam);
  m.roughnessNode = mix(mix(f1(0.09), f1(0.3), smoothstep(150, 2500, far)), f1(0.9), foam);
  m.normalNode = bend(slope.mul(mix(1, 0.16, smoothstep(150, 2200, far))), { t: vec3(1, 0, 0), b: vec3(0, 0, 1) });
  m.mrtNode = stillVelocity();
  return m;
}

function carGeometry() {
  const box = (w: number, h: number, l: number, y: number, z: number, glass: number, taper = 1) => {
    const g = new BoxGeometry(w, h, l, 1, 1, 1).translate(0, y, z), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > y) { p.setX(i, p.getX(i) * (taper < 1 ? 0.84 : 0.97)); p.setZ(i, z + (p.getZ(i) - z) * taper); }
    g.computeVertexNormals();
    const flag = new Float32Array(p.count).fill(glass);
    g.setAttribute('glass', new (p.constructor as any)(flag, 1));
    return g as BufferGeometry;
  };
  return mergeGeometries([box(1.8, 0.62, 4.3, 0.62, 0, 0), box(1.62, 0.55, 2.3, 1.2, 0.15, 1, 0.66), box(1.45, 0.06, 1.5, 1.5, 0.15, 0),
    box(1.84, 0.5, 0.62, 0.32, -1.35, 2), box(1.84, 0.5, 0.62, 0.32, 1.35, 2),
    ...[-0.62, 0.62].flatMap((x) => [box(0.42, 0.18, 0.06, 0.68, -2.16, 3).translate(x, 0, 0), box(0.42, 0.14, 0.06, 0.74, 2.16, 4).translate(x, 0, 0)])])!;
}
function carMaterial() {
  const m = new Surface(), kind = attribute('glass', 'float'), glass = step(0.5, kind).mul(step(kind, 1.5)), tyre = step(1.5, kind).mul(step(kind, 2.5)), head = step(2.5, kind).mul(step(kind, 3.5)), tail = step(3.5, kind);
  m.emissiveNode = vec3(1, 0.9, 0.72).mul(head).mul(26).add(vec3(1, 0.05, 0.02).mul(tail).mul(9)).mul(smoothstep(0.25, 0.7, sky.lights));
  m.colorNode = mix(mix(T3.materialColor, vec3(0.03, 0.04, 0.05), glass), vec3(0.02), tyre);
  m.roughnessNode = mix(f1(0.22), f1(0.9), tyre);
  m.mrtNode = stillVelocity();
  return m;
}

function treeGeometry() {
  const blobs: BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4, r = i ? 1.25 : 0, size = 1.7 - 0.09 * i;
    const g = new IcosahedronGeometry(size, 1).translate(Math.cos(a) * r, 5 + (i ? 0.9 * Math.sin(i * 1.7) : 0.8), Math.sin(a) * r);
    blobs.push(g);
  }
  blobs.push(new BoxGeometry(0.28, 4, 0.28).toNonIndexed().translate(0, 2, 0));
  return mergeGeometries(blobs)!;
}
function treeMaterial() {
  const m = new Surface(), p = positionWorld, n = noise(p.xz.add(p.y).div(3)), fine = noise(p.xy.add(p.z).div(1.2)), leaf = smoothstep(3.2, 3.6, positionLocal.y);
  m.colorNode = mix(vec3(0.09, 0.06, 0.04), mix(vec3(0.03, 0.065, 0.014), vec3(0.12, 0.19, 0.04), n.z), 1).mul(mix(0.45, 1.2, fine.w));
  const sway = sin(shared.time.mul(1.7).add(positionLocal.x)).mul(0.05);
  m.positionNode = positionLocal.add(normalLocal.mul(noise(positionLocal.xz.add(positionLocal.y.mul(0.7)).div(4)).z.sub(0.5)).mul(0.9).mul(leaf.max(0))).add(vec3(sway, 0, 0));
  m.roughnessNode = f1(0.9);
  m.normalNode = bend(fine.zw.sub(0.5).mul(1.6), { t: vec3(1, 0, 0), b: vec3(0, 0, -1) }, normalWorldGeometry);
  m.mrtNode = stillVelocity();
  return m;
}
