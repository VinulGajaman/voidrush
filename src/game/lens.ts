import { AddEquation, CustomBlending, DoubleSide, DynamicDrawUsage, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NodeMaterial, OneFactor, OrthographicCamera, PlaneGeometry, Quaternion, RenderTarget, Scene, Vector3, type PerspectiveCamera, type WebGPURenderer } from 'three/webgpu';
import { Drops, MOST, type Air } from './drops';
import { settings } from './settings';
import { T3, noise, type N } from './surface';
import { sky } from './weather';
const { Fn, If, attribute, clamp, dot, float, length, max, mix, normalize, positionGeometry, saturate, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4 } = T3;

/** The water on the glass as a small picture of its own: how thick it is, where it is, and where mud is. */
const W = 1120, H = 630, film = new RenderTarget(W, H, { type: HalfFloatType, depthBuffer: false });
const active = uniform(0), shape = uniform(16 / 9);

/** Water drops and mud on the glass in front of the eyes. */
export class Lens {
  readonly drops = new Drops();
  private scene = new Scene(); private camera = new OrthographicCamera(-1, 1, 0.5, -0.5, -1, 1);
  private where: InstancedBufferAttribute; private what: InstancedBufferAttribute; private grid = new InstancedBufferGeometry();
  private first = 90; private known = false;
  private facing = new Quaternion(); private spin = new Vector3(); private v = new Vector3(); private q = new Quaternion();
  private air: Air = { x: 0, y: 0, z: 0 }; private jerk = { x: 0, y: 0 };

  constructor() {
    const g = this.grid, quad = new PlaneGeometry(2, 2); g.setIndex(quad.index);
    for (const name of ['position', 'uv', 'normal']) g.setAttribute(name, quad.attributes[name]);
    const make = (name: string) => { const a = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4); a.setUsage(DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.where = make('dropAt'); this.what = make('dropKind'); g.instanceCount = 1;
    const at = attribute('dropAt', 'vec4'), kind = attribute('dropKind', 'vec4'), r = kind.x;
    // Each drop is drawn with its wet trail: round in front, thinner and thinner behind.
    const way = at.xy.sub(at.zw).add(vec2(2e-4, 0)), long = length(way).max(1e-5), along = way.div(long), across = vec2(along.y.negate(), along.x);
    const p = varying(vec2(positionGeometry.x.mul(long.mul(0.5).add(r.mul(1.15))), positionGeometry.y.mul(r).mul(1.15))), far = varying(long), size = varying(r), mud = varying(kind.y), left = varying(kind.z);
    const m = new NodeMaterial(), here = at.xy.add(at.zw).mul(0.5).add(along.mul(p.x)).add(across.mul(p.y));
    m.positionNode = vec3(here.x, here.y.negate(), 0);
    m.fragmentNode = Fn(() => {
      const t = saturate(p.x.div(far).add(0.5)), tail = mix(1, 0.15, smoothstep(0.3, 3.2, far.div(size.max(1e-5)))), wide = size.mul(mix(tail, 1, t.mul(t))).max(1e-5), d = length(vec2(p.x.sub(clamp(p.x, far.mul(-0.5), far.mul(0.5))), p.y)).div(wide), dome = saturate(d.mul(d).oneMinus());
      return vec4(dome.mul(wide).mul(mud.oneMinus()), dome.mul(mud.oneMinus()), smoothstep(0, 0.7, dome).mul(mud).mul(left), 0);
    })();
    m.side = DoubleSide; m.transparent = true; m.depthTest = m.depthWrite = false; m.blending = CustomBlending; m.blendEquation = AddEquation; m.blendSrc = m.blendDst = OneFactor; m.toneMapped = false;
    const mesh = new Mesh(g, m); mesh.frustumCulled = false; this.scene.add(mesh);
  }

  splash(strength: number, mud: boolean) { if (settings.lens) this.drops.splash(strength, mud); }
  rain() { if (settings.lens) this.drops.rain(); }
  drench() { if (settings.lens) this.drops.drench(); }
  reset() { this.drops.list.length = 0; this.known = false; }
  update(aspect: number) { shape.value = aspect; }

  /** Moves the water on. `vx, vy, vz` is how fast the eyes travel through the world, in metres a second. */
  move(dt: number, camera: PerspectiveCamera, vx: number, vy: number, vz: number) {
    if (dt <= 0) return;
    const q = this.q.copy(camera.quaternion), back = q.clone().invert();
    // The head's change of turning throws the drops the other way, like in a car that swerves.
    const turn = this.facing.clone().invert().multiply(q), sign = turn.w < 0 ? -2 : 2, wx = (turn.x * sign) / dt, wy = (turn.y * sign) / dt;
    if (this.known) {
      const jx = (wy - this.spin.y) / dt, jy = (wx - this.spin.x) / dt, soft = 1 - Math.exp(-dt / 0.03), most = 5;
      this.jerk.x += (Math.max(-most, Math.min(most, jx * 0.02)) - this.jerk.x) * soft; this.jerk.y += (Math.max(-most, Math.min(most, jy * 0.02)) - this.jerk.y) * soft;
    }
    this.spin.set(wx, wy, 0); this.facing.copy(q); this.known = true;
    const v = this.v.set(vx, vy, vz).applyQuaternion(back), soft = 1 - Math.exp(-dt / 0.05), a = this.air;
    a.x += (-v.x - a.x) * soft; a.y += (v.y - a.y) * soft; a.z += (-v.z - a.z) * soft;
    v.set(0, -1, 0).applyQuaternion(back);
    this.drops.step(dt, a, { x: v.x, y: -v.y }, this.jerk, shape.value);
  }

  /** Paints the drops into their own picture. */
  draw(renderer: WebGPURenderer) {
    const list = this.drops.list, n = list.length; active.value = n ? 1 : 0;
    if (!n && this.first-- <= 0) return;
    const { where, what } = this;
    for (let i = 0; i < Math.max(1, n); i++) { const d = list[i]; if (!d) { where.setXYZW(0, 9, 9, 9, 9); what.setXYZW(0, 0, 0, 0, 0); break; } where.setXYZW(i, d.x, d.y, d.tx, d.ty); what.setXYZW(i, d.r, d.mud ? 1 : 0, d.mud ? Math.min(1, Math.max(0, d.stay + 0.4 - d.age) * 2.5) : 1, 0); }
    this.grid.instanceCount = Math.max(1, n); where.needsUpdate = what.needsUpdate = true;
    const c = this.camera; if (c.right !== shape.value / 2) { c.right = shape.value / 2; c.left = -c.right; c.updateProjectionMatrix(); }
    const before = renderer.getRenderTarget(); renderer.setRenderTarget(film); renderer.render(this.scene, c); renderer.setRenderTarget(before);
  }

  /** Bends `read(uv)`, the finished light, through the water. */
  static see(read: (uv: N) => N, screen: N): N {
    return Fn(() => {
      const shift = vec2(0).toVar(), dirt = float(0).toVar(), gleam = float(0).toVar(), dark = float(1).toVar();
      If(active.greaterThan(0.5), () => {
        // Outlines are never quite round.
        const flat = screen.sub(0.5).mul(vec2(shape, 1)), at = screen.add(vec2(sin(flat.y.mul(97).add(sin(flat.x.mul(41)).mul(2))), sin(flat.x.mul(89).add(sin(flat.y.mul(37)).mul(2)))).mul(0.0009)).toVar(), look = (x: number, y: number) => texture(film.texture, at.add(vec2(x / W, y / H))).level(0);
        const c = look(0, 0).toVar(), l = look(-1, 0).x, r = look(1, 0).x, u = look(0, -1).x, d = look(0, 1).x;
        const slope = vec2(r.sub(l), d.sub(u)).mul(H / 2).toVar(), steep = length(slope).toVar(); slope.mulAssign(float(2).div(max(steep, 2)));
        const water = smoothstep(0.06, 0.3, c.y).toVar();
        // A drop is a small, strong lens: it shows the picture upside down and wide.
        shift.assign(slope.mul(-0.047).mul(water));
        const n = normalize(vec3(slope.mul(0.62), 1));
        gleam.assign(water.mul(saturate(dot(n, normalize(vec3(-0.42, -0.62, 0.72)))).pow(38)));
        dark.assign(float(1).sub(water.mul(smoothstep(0.9, 2, steep)).mul(0.34)));
        const torn = noise(flat.mul(1.6)).w; dirt.assign(smoothstep(0.25, 0.7, c.z.mul(torn.mul(0.9).add(0.55))));
      });
      const c = read(screen.add(shift.div(vec2(shape, 1)))).toVar(), soil = noise(screen.mul(vec2(shape, 1)).mul(2.3)).w;
      // Even over something black a drop holds a little light.
      c.assign(c.mul(dark).add(sky.air.max(0.09).mul(gleam.mul(0.55).add(shift.length().mul(2.2).min(0.09)))));
      return mix(c, c.mul(0.45).add(mix(vec3(0.05, 0.032, 0.018), vec3(0.11, 0.072, 0.042), soil).mul(sky.air.max(0.12).min(1))), dirt.mul(0.8));
    })();
  }
}
