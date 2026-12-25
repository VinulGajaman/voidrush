import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, Vector3, type Quaternion, type Scene } from 'three/webgpu';
import type { Runner } from '../sim/runner';
import { ambient } from '../game/limbs';
import { Surface, T3, f1, noise, shared, type N } from '../game/surface';
const { Fn, abs, attribute, cross, float, fract, mix, normalize, saturate, select, sin, smoothstep, step, uniform, varying, vec2, vec3, normalView, positionViewDirection, transformNormalToView, faceDirection } = T3;

/** Points along the arm and from the arm to the hem. */
const LONG = 40, WIDE = 22, RIBS = 6;

/** The cloth between one arm and the body, filled with air through its front edge. Every point follows arm, hip and wind in the shader. */
class Wing {
  readonly mesh: Mesh;
  readonly shoulder = uniform(new Vector3()); readonly elbow = uniform(new Vector3()); readonly wrist = uniform(new Vector3());
  readonly hip = uniform(new Vector3()); readonly back = uniform(new Vector3(0, 0, 1)); readonly up = uniform(new Vector3(0, 1, 0)); readonly out = uniform(new Vector3(1, 0, 0));

  constructor(scene: Scene, side: number, fill: N, wind: N, open: N) {
    const at = new Float32Array((LONG + 1) * (WIDE + 1) * 2), none = new Float32Array((LONG + 1) * (WIDE + 1) * 3), index: number[] = [];
    for (let i = 0; i <= LONG; i++) for (let j = 0; j <= WIDE; j++) { const n = i * (WIDE + 1) + j; at.set([i / LONG, j / WIDE], n * 2); if (i < LONG && j < WIDE) index.push(n, n + 1, n + WIDE + 1, n + 1, n + WIDE + 2, n + WIDE + 1); }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(none, 3)); g.setAttribute('normal', new BufferAttribute(none.slice(), 3)); g.setAttribute('cloth', new BufferAttribute(at, 2)); g.setIndex(index);
    const { shoulder, elbow, wrist, hip, back, up, out } = this, t = shared.time, uv: N = attribute('cloth', 'vec2');
    const spot = (u: N, cut: N): N => {
      // Until the air fills it, the cloth lies bundled along the arm.
      const v = cut.mul(open), arm = select(u.lessThan(0.5), mix(shoulder, elbow, u.mul(2)), mix(elbow, wrist, u.mul(2).sub(1)));
      // The arm sits inside the wing: its front edge lies before the arm. The hem runs from the hip to a tip outside the hand, cut in a hollow curve.
      const front = arm.sub(back.mul(mix(0.075, 0.05, u))), hem = mix(hip, wrist.add(back.mul(0.34)).add(out.mul(0.13)), u.pow(0.8)).sub(back.mul(sin(u.mul(Math.PI)).mul(0.05)));
      const rib = abs(sin(u.mul(Math.PI * RIBS))), blunt = v.mul(v.mul(-0.55).sub(0.4)).add(v.max(1e-4).sqrt().mul(0.95)).max(0);
      // The skin rises steeply over the front edge like the back of a real wing. Between the ribs the air blows it up into long cushions; the hem is loose and beats.
      const high = blunt.mul(mix(0.27, 0.17, u)).add(blunt.mul(rib.pow(0.55)).mul(0.036).mul(fill)), loose = v.pow(1.6), ends = smoothstep(0, 0.2, u).mul(smoothstep(1, 0.9, u).mul(0.6).add(0.4));
      const beat = sin(v.mul(15).sub(t.mul(71)).add(u.mul(7)).add(side)).mul(0.6).add(sin(v.mul(27).sub(t.mul(113)).sub(u.mul(12))).mul(0.32)).add(sin(u.mul(21).add(t.mul(47)).add(v.mul(6)).add(side * 2)).mul(0.4));
      const skin = sin(v.mul(38).sub(t.mul(137)).add(u.mul(31))).mul(sin(u.mul(57).add(t.mul(83)))).mul(0.0011), flap = beat.mul(loose).mul(ends).mul(mix(1.7, 0.7, fill)).mul(0.012).add(skin).mul(wind);
      return mix(front, hem, v).add(up.mul(high.add(flap).sub(0.045)));
    };
    const m = new Surface({ side: DoubleSide }), e = 0.012, normal = varying(vec3(0, 1, 0), 'vWingNormal' + (side > 0 ? 'R' : 'L')) as N, place = varying(uv, 'vWingUv' + (side > 0 ? 'R' : 'L')) as N;
    m.positionNode = Fn(() => { const u = uv.x, v = uv.y, p = spot(u, v).toVar(); normal.assign(cross(spot(u, v.add(e)).sub(p), spot(u.add(e), v).sub(p)).mul(side)); return p; })();
    const c = (hex: number) => { const k = new Color(hex); return vec3(k.r, k.g, k.b); }, u = place.x, v = place.y;
    const weave = sin(u.mul(900)).mul(sin(v.mul(760))).mul(0.5).add(0.5), worn = noise(place.mul(1.7)), fine = noise(place.mul(vec2(3, 9))), ribAt = abs(fract(u.mul(RIBS).add(0.5)).sub(0.5));
    // Dark ripstop with one signal coloured panel and a pale hem; sewn ribs.
    const panel = step(0.62, u.sub(v.mul(0.16))).mul(step(u.sub(v.mul(0.16)), 0.79)), seam = smoothstep(0.035, 0.012, ribAt).max(smoothstep(0.965, 0.98, v)), net = smoothstep(0.46, 0.49, abs(fract(u.mul(70)).sub(0.5))).max(smoothstep(0.46, 0.49, abs(fract(v.mul(56)).sub(0.5))));
    let tone = mix(mix(c(0x23282e), c(0xb8441a), panel), c(0x0d0e10), smoothstep(0.9, 0.93, v).mul(0.8));
    tone = tone.mul(mix(0.82, 1.14, worn.y)).mul(mix(0.94, 1.05, weave)).mul(net.mul(0.16).add(1)).mul(mix(1, 0.5, seam));
    m.colorNode = tone;
    const n = normalize(transformNormalToView(normal)).mul(faceDirection), rim = float(1).sub(saturate(normalView.dot(positionViewDirection)));
    // Small creases between the seams. Thin cloth lets some light through.
    m.normalNode = normalize(n.add(vec3(fine.x.sub(0.5), fine.y.sub(0.5), 0).mul(0.34)));
    m.emissiveNode = ambient(tone).mul(1.25).add(tone.mul(rim.pow(3)).mul(0.05));
    m.roughnessNode = f1(0.62);
    this.mesh = new Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.visible = false;
    scene.add(this.mesh);
  }
}

/** Both wings of the suit. Folded against the body, and not drawn, until the feet have left the edge. */
export class Wings {
  private fill = uniform(0); private wind = uniform(0); private open = uniform(0);
  private left: Wing; private right: Wing; private v = new Vector3();
  constructor(scene: Scene) { this.left = new Wing(scene, -1, this.fill, this.wind, this.open); this.right = new Wing(scene, 1, this.fill, this.wind, this.open); }
  get meshes() { return [this.left.mesh, this.right.mesh]; }
  showAll() { this.left.mesh.visible = this.right.mesh.visible = true; }

  update(r: Runner, dt: number) {
    const f = r.mode === 'fly' ? r.flight : r.smashed; this.left.mesh.visible = this.right.mesh.visible = !!f && f.time > 0.5;
    if (!f) { this.fill.value = this.open.value = 0; return; }
    const k = Math.min(1, Math.max(0, (f.time - 0.5) / 0.6)); this.open.value = 0.12 + 0.88 * k * k * (3 - 2 * k);
    const flat = r.smashed ? 0.15 : 1 - 0.75 * f.chute; this.fill.value += (Math.min(1, f.full * 1.05) * flat - this.fill.value) * (1 - Math.exp(-14 * dt)); this.wind.value = Math.min(1.5, (f.speed / 36) ** 1.5) + f.chute * 0.4;
  }
  /** Where the arm is, in the world; everything is kept relative to the eyes, with which the mesh travels. */
  arm(side: number, eye: Vector3, shoulder: Vector3, elbow: Vector3, wrist: Vector3, body: Quaternion, hand: Quaternion) {
    const w = side > 0 ? this.right : this.left; if (!w.mesh.visible) return;
    w.mesh.position.copy(eye); w.up.value.set(0, 1, 0).applyQuaternion(body); w.back.value.set(0, 0, 1).applyQuaternion(body);
    const low = this.v.copy(w.up.value).multiplyScalar(0), to = (u: { value: Vector3 }, p: Vector3) => u.value.copy(p).sub(eye).add(low);
    to(w.shoulder, shoulder); to(w.elbow, elbow); to(w.wrist, wrist); void hand;
    w.out.value.set(side, 0, 0).applyQuaternion(body); w.hip.value.set(side * 0.17, -0.3, 0.78).applyQuaternion(body);
  }
}
