import { BufferAttribute, BufferGeometry, CanvasTexture, Group, Matrix4, Mesh, Quaternion, SRGBColorSpace, Vector3, type Scene } from 'three/webgpu';
import type { Runner } from '../sim/runner';
import { headlamp, lampHere } from '../game/lamps';
import { layer } from '../game/layers';
import { moverVelocity } from '../game/metal';
import { Surface, T3, noise, type N } from '../game/surface';
import { now, sky } from '../game/weather';
import type { Moto } from './moto';
import { HEART } from './wreck';

const { attribute, fract, mix, normalGeometry, positionGeometry, saturate, smoothstep, step, texture, uniform, varying, vec2, vec3 } = T3;
const { asin, max, min, PI } = Math;

type Part = 'body' | 'steer' | 'slide' | 'front' | 'swing' | 'rear';
/** The line the bars turn round: a place on it and its direction. The fork slides along it. */
const HEAD = new Vector3(0, 1.0, -0.33), RAKE = new Vector3(0, 0.883, 0.469);
/** The bolt of the swing arm, and the axles. */
const PIVOT = new Vector3(0, 0.402, 0.12), FRONT = new Vector3(0, 0.352, -0.7175), REAR = new Vector3(0, 0.33, 0.7175), ARM = 0.6;
/** Springs at rest. */
const SAG = 0.07;

function parts(b: ArrayBuffer) {
  const v = new DataView(b), n = v.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) as Record<Part, [number, number]>, out = new Map<Part, BufferGeometry>(); let o = 4 + n;
  for (const [name, [k, i]] of Object.entries(head) as [Part, [number, number]][]) {
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(b, o, k * 3), 3)); o += k * 12;
    g.setAttribute('normal', new BufferAttribute(new Int8Array(b, o, k * 4), 4, true)); o += k * 4; g.setAttribute('paint', new BufferAttribute(new Uint8Array(b, o, k * 4), 4, true)); o += k * 4;
    g.setAttribute('kind', new BufferAttribute(new Uint8Array(b, o, k * 4), 4, true)); o += k * 4; g.setIndex(new BufferAttribute(new Uint16Array(b, o, i), 1)); o += i * 2 + ((-(i * 2) % 4) + 4) % 4; out.set(name, g);
  }
  return out;
}

/** How dirty the bike is, whether its lamp is on, and the picture on its small screen. */
const dirt = uniform(0.12), lit = uniform(0);
function matter(was: N, screen: CanvasTexture) {
  const m = new Surface(), c = varying(attribute('paint', 'vec4')), k = varying(attribute('kind', 'vec4')), p = positionGeometry, n = normalGeometry, base = T3.pow(c.rgb, vec3(2.2)), kind = k.z.mul(4).round();
  const a = noise(vec2(p.x.add(p.z), p.y).div(0.42)), b = noise(vec2(p.z.sub(p.x.mul(0.7)), p.y.add(p.x)).div(0.11)), up = saturate(n.y.mul(0.5).add(0.3)), low = smoothstep(1.15, 0.25, p.y);
  // Dust lies in the corners and on whatever looks up; mud is thrown at the lower half and dries at its edges.
  const dust = saturate(c.a.oneMinus().mul(0.9).add(up.mul(0.25)).add(a.x.sub(0.5).mul(0.5))).mul(dirt.mul(0.5).add(0.16)), splat = smoothstep(0, 0.12, a.y.mul(0.55).add(b.z.mul(0.45)).add(low.mul(0.34)).add(dirt.mul(0.42)).sub(1.0)).mul(step(0.18, dirt)), wet = saturate(now.soak.add(splat.mul(0.45)));
  const scratch = smoothstep(0.66, 0.74, noise(vec2(p.z.div(0.05), p.y.div(0.9))).x).mul(0.12), own = base.mul(mix(0.86, 1.06, b.x)).add(scratch.mul(base.add(0.05)));
  const uvS = vec2(p.x.div(0.134).add(0.5), p.y.sub(1.2865).div(0.076).add(0.5)), glass = step(kind.sub(2).abs(), 0.4), lamp = step(kind.sub(1).abs(), 0.4), tyre = step(kind.sub(3).abs(), 0.4);
  const ground = mix(vec3(0.14, 0.092, 0.05), vec3(0.05, 0.031, 0.018), splat);
  m.colorNode = mix(mix(own, ground, dust.mul(0.62)), ground, splat.max(tyre.mul(smoothstep(0.3, 0.75, a.z.add(dirt.mul(0.35)))).mul(0.75))).mul(c.a.mul(0.75).add(0.25));
  m.roughnessNode = mix(mix(k.x, 0.93, dust), mix(0.85, 0.28, wet), splat).mul(mix(1, 0.62, now.soak)); m.metalnessNode = k.y.mul(dust.mul(0.8).oneMinus()).mul(splat.oneMinus());
  m.aoNode = c.a;
  const picture = texture(screen, uvS), grid = mix(1, 0.82, step(0.5, fract(uvS.y.mul(110))));
  m.emissiveNode = (m.colorNode as N).mul(lampHere()).add(picture.rgb.mul(glass).mul(grid).mul(mix(0.85, 0.42, sky.lights))).add(vec3(0.95, 0.97, 1).mul(lamp).mul(lit).mul(5));
  m.mrtNode = moverVelocity(was); return m;
}

/** The rally bike as one sees it. */
export class BikeShow {
  readonly stage = new Group(); readonly body = new Group();
  private steer = new Group(); private fork = new Group(); private frontWheel = new Group(); private swing = new Group(); private rearWheel = new Group();
  private meshes: { mesh: Mesh; was: N; last: Matrix4 }[] = []; private canvas = document.createElement('canvas'); private map: CanvasTexture; private drawnAt = -9; private q = new Quaternion(); private v = new Vector3(); private wasOrigin = NaN;

  constructor(scene: Scene, data: ArrayBuffer) {
    this.canvas.width = 256; this.canvas.height = 146; this.map = new CanvasTexture(this.canvas); this.map.colorSpace = SRGBColorSpace; this.map.anisotropy = 4;
    scene.add(this.stage); this.stage.add(this.body); this.stage.visible = false; this.stage.name = 'bike'; const shapes = parts(data);
    const add = (name: Part, to: Group, at: Vector3) => { const was = uniform(new Matrix4()), mesh = new Mesh(shapes.get(name)!, matter(was, this.map)); mesh.name = `bike ${name}`; mesh.position.copy(at).negate(); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; layer(mesh, 'large'); to.add(mesh); this.meshes.push({ mesh, was, last: new Matrix4() }); };
    const zero = new Vector3(); this.steer.position.copy(HEAD); this.fork.position.copy(HEAD).negate(); this.body.add(this.steer, this.swing); this.steer.add(this.fork); this.frontWheel.position.copy(FRONT); this.fork.add(this.frontWheel); this.swing.position.copy(PIVOT); this.rearWheel.position.copy(REAR).sub(PIVOT); this.swing.add(this.rearWheel);
    add('body', this.body, zero); add('steer', this.steer, HEAD); add('slide', this.fork, zero); add('front', this.frontWheel, FRONT); add('swing', this.swing, PIVOT); add('rear', this.rearWheel, REAR);
    this.draw(null);
  }

  /** Where a place of the bike is in the world. `bars`: it turns with the handlebars. */
  spot(out: Vector3, x: number, y: number, z: number, bars = false) { out.set(x, y, z); if (bars) out.sub(HEAD).applyQuaternion(this.steer.quaternion).add(HEAD); return out.applyQuaternion(this.body.quaternion).add(this.body.position); }
  way(v: Vector3, bars = false) { if (bars) v.applyQuaternion(this.steer.quaternion); return v.applyQuaternion(this.body.quaternion); }

  /** Sets the bike and all its parts. `k` is how far the picture is between two steps. */
  update(r: Runner, originS: number, dt: number) {
    const dirtTrack = r.dirt, m = r.moto, next = dirtTrack && m && r.s < dirtTrack.s0 + dirtTrack.track.length + 60 ? dirtTrack : null; this.stage.visible = !!next; if (!next || !m) return;
    this.pose(m, next.s0, next.y0, originS, dt);
  }
  /** The bike that waits for somebody. */
  waits(s0: number, y0: number, stand: number, originS: number) {
    this.stage.visible = true; this.body.position.set(0, y0, originS - s0 - stand); this.body.quaternion.setFromAxisAngle(this.v.set(0, 0, 1), 0.17); this.steer.quaternion.setFromAxisAngle(RAKE, 0.42); this.fork.position.copy(HEAD).negate(); this.swing.quaternion.identity(); this.keep(originS); lit.value += ((sky.lights.value as number) > 0.3 ? 1 - (lit.value as number) : -(lit.value as number)); dirt.value = 0.12; this.shine();
  }
  /** Where the piece of the way begins on the picture. */
  readonly start = { y: 0, z: 0 };
  private pose(m: Moto, s0: number, y0: number, originS: number, dt: number) {
    this.start.y = y0; this.start.z = originS - s0;
    const e = this.q; this.body.position.set(m.x, y0 + m.y + SAG, originS - s0 - m.s);
    this.body.quaternion.setFromAxisAngle(this.v.set(0, 1, 0), -m.yaw).multiply(e.setFromAxisAngle(this.v.set(1, 0, 0), m.pitch)).multiply(e.setFromAxisAngle(this.v.set(0, 0, 1), -m.lean));
    if (m.phase === 'spill' && m.wreck) { const w = m.wreck.bike; this.body.quaternion.copy(w.q); this.body.position.copy(HEART).applyQuaternion(w.q).negate().add(w.p); this.body.position.y += y0; this.body.position.z += originS - s0; }
    this.steer.quaternion.setFromAxisAngle(RAKE, -m.bars); const f = max(-0.1, min(0.27, m.front)) - SAG, b = max(-0.1, min(0.27, m.rear)) - SAG;
    this.fork.position.copy(HEAD).negate().addScaledVector(RAKE, f / RAKE.y); this.swing.quaternion.setFromAxisAngle(this.v.set(1, 0, 0), -asin(max(-0.6, min(0.6, b / ARM))));
    this.frontWheel.quaternion.setFromAxisAngle(this.v.set(1, 0, 0), -(m.rollFront % (2 * PI))); this.rearWheel.quaternion.setFromAxisAngle(this.v.set(1, 0, 0), -(m.rollRear % (2 * PI)));
    dirt.value += (m.dirt - (dirt.value as number)) * min(1, 3 * dt); lit.value = m.revs > 0.1 ? 0.35 + 0.65 * min(1, (sky.lights.value as number) * 2) : 0; this.keep(originS); this.shine(); if (m.clock - this.drawnAt > 0.12 || m.clock < this.drawnAt) { this.drawnAt = m.clock; this.draw(m); }
  }
  /** The lamp lights the way as soon as it gets dark. */
  private shine() { headlamp.power.value = (lit.value as number) * (sky.lights.value as number); this.spot(headlamp.at.value, 0, 1.02, -0.62, true); this.way(headlamp.way.value.set(0, -0.1, -1).normalize(), true); }
  dark() { this.stage.visible = false; headlamp.power.value = 0; }
  private keep(originS: number) {
    // Where each part was in the picture before, so that it leaves no trace behind it.
    const shift = this.wasOrigin === this.wasOrigin ? originS - this.wasOrigin : 0; this.wasOrigin = originS; this.stage.updateMatrixWorld(true); for (const p of this.meshes) { p.was.value.copy(p.last); p.was.value.elements[14] += shift; p.last.copy(p.mesh.matrixWorld); }
  }

  /** Speed, gear, the engine and the way ahead. */
  private draw(m: Moto | null) {
    const c = this.canvas.getContext('2d')!, w = 256, h = 146; c.fillStyle = '#04070a'; c.fillRect(0, 0, w, h);
    // The way ahead, as on a roadbook: seen from above, the bike at the bottom.
    c.strokeStyle = '#ff8a1f'; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); if (m) { const { track } = m, x0 = track.mid(m.s); for (let k = 0; k <= 26; k++) { const d = k * 5, x = 58 + (track.mid(m.s + d) - x0 - m.u) * 5, y = 118 - d * 0.8; if (k) c.lineTo(x, y); else c.moveTo(x, y); } } else { c.moveTo(58, 118); c.lineTo(58, 14); } c.stroke();
    if (m) { const j = m.track.jumps.find((q) => q.lip > m.s && q.lip < m.s + 125); if (j) { const d = j.lip - m.s, x = 58 + (m.track.mid(j.lip) - m.track.mid(m.s) - m.u) * 5; c.fillStyle = j.open ? '#ff3b2f' : '#ffffff'; c.beginPath(); c.moveTo(x, 118 - d * 0.8 - 9); c.lineTo(x + 9, 118 - d * 0.8 + 6); c.lineTo(x - 9, 118 - d * 0.8 + 6); c.fill(); } }
    c.fillStyle = '#ffffff'; c.beginPath(); c.moveTo(58, 110); c.lineTo(67, 130); c.lineTo(58, 125); c.lineTo(49, 130); c.fill();
    c.textAlign = 'right'; c.fillStyle = '#ffffff'; c.font = '700 66px "Segoe UI", Arial, sans-serif'; c.fillText(String(Math.round((m?.speed ?? 0) * 3.6)), 240, 76); c.font = '600 17px "Segoe UI", Arial, sans-serif'; c.fillStyle = '#8fa0ab'; c.fillText('km/h', 240, 98); c.textAlign = 'left'; c.fillStyle = '#ff8a1f'; c.font = '700 24px "Segoe UI", Arial, sans-serif'; c.fillText(m ? String(m.gear) : 'N', 128, 99);
    const revs = m?.revs ?? 0; for (let k = 0; k < 14; k++) { c.fillStyle = k / 14 < revs ? (k > 10 ? '#ff3b2f' : '#ff8a1f') : '#1b2329'; c.fillRect(126 + k * 8.3, 116, 6, 16); } this.map.needsUpdate = true;
  }
  showAll() { this.stage.visible = true; }
}
