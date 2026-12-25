/**
 * How water behaves on a pane of glass that is carried along by a running person. Places are measured in heights of the picture from its
 * middle, `y` down. A drop sticks to the glass until something pulls harder than its rim can hold; then it slips, is braked by its own
 * thin film, leaves small beads behind, and swallows whatever it meets. Three things pull: its weight, the air that streams from the middle
 * of the pane toward the rim, and the jerk of the head.
 */
export interface Drop { x: number; y: number; vx: number; vy: number; /** Radius. */ r: number; mud: boolean; /** How well this spot of glass holds it. */ hold: number; seed: number; age: number; /** Way since the last bead. */ way: number; /** The end of its wet trail. */ tx: number; ty: number; stay: number }
export interface Air { /** Speed of the air against the glass in metres a second: right, down, and into the face. */ x: number; y: number; z: number }
const { hypot, min, max, exp, random, cbrt, sin, cos, sqrt, PI } = Math;
export const MOST = 200;
/** A drop of this radius just begins to run down a still, upright pane. */
const HOLDS = 0.019, BIGGEST = 0.017;

export class Drops {
  readonly list: Drop[] = [];
  private clock = 0;

  add(x: number, y: number, r: number, mud = false, vx = 0, vy = 0, stay = 9) {
    if (this.list.length >= MOST) { if (r < 0.006) return; let k = 0; for (let i = 1; i < this.list.length; i++) if (this.list[i].r < this.list[k].r) k = i; this.list.splice(k, 1); }
    this.list.push({ x, y, vx, vy, r, mud, hold: 0.65 + 0.7 * random(), seed: random(), age: 0, way: 0, tx: x, ty: y, stay });
  }

  /** Water thrown up by feet or the body comes from below; `strength` 0 to 1. What reaches the eyes is spray: a few beads of a millimetre or two, hardly ever a bigger one, gone after a moment. */
  splash(strength: number, mud: boolean) {
    const hits = max(mud ? 0 : 1, Math.round(strength * (mud ? 2.4 : 5)));
    for (let i = 0; i < hits; i++) {
      const a = random() * 2 * PI, far = 0.24 + 0.34 * sqrt(random()), x = cos(a) * far * 1.6, y = Math.abs(sin(a)) * far * (random() < 0.7 ? 1 : -1), r = mud ? 0.008 + 0.018 * random() ** 2 * (0.4 + strength) : 0.0028 + 0.0075 * random() ** 3 * (0.4 + strength);
      this.add(x, y, r, mud, 0, mud ? 0 : -0.5 * strength * random(), mud ? 1.4 + random() : 1 + 1.8 * random());
      for (let n = mud ? 2 : 2.2 * strength * random(); n > 0; n--) { const b = random() * 2 * PI, d = r * (1.3 + 3.5 * random()); this.add(x + cos(b) * d, y + sin(b) * d, r * (mud ? 0.1 + 0.22 * random() : 0.5 + 0.3 * random()), mud, 0, 0, 0.6 + 0.9 * random()); }
    }
  }
  /** The head goes through falling water: for a moment the eyes swim, then it runs off quickly. */
  drench() { for (let i = 0; i < 34; i++) this.add((random() - 0.5) * 1.8, random() - 0.4, 0.004 + 0.021 * random() ** 2.4, false, (random() - 0.5) * 0.3, -0.5 - 0.7 * random(), 0.45 + 1.1 * random() ** 2); }
  /** One raindrop, anywhere. */
  rain() { this.add((random() - 0.5) * 1.8, random() - 0.5, 0.0028 + 0.0072 * random() ** 3, false, 0, 0, 1.2 + 2 * random()); }

  /** `pull` is the weight along the glass (1 is all of it, right and down), `jerk` the head's change of turning, pushed against the drops. */
  step(dt: number, air: Air, pull: { x: number; y: number }, jerk: { x: number; y: number }, aspect = 16 / 9) {
    const all = this.list; if (!all.length) return;
    for (let left = min(dt, 0.1); left > 1e-5; left -= 1 / 120) this.part(min(left, 1 / 120), air, pull, jerk, aspect);
  }
  private part(dt: number, air: Air, pull: { x: number; y: number }, jerk: { x: number; y: number }, aspect: number) {
    const all = this.list, clock = (this.clock += dt), into = max(0, air.z), count = all.length;
    for (let i = 0; i < count; i++) {
      const d = all[i]; d.age += dt;
      const big = d.r / HOLDS;
      // Air meets the middle of the pane and runs off to all sides, faster toward the rim; there it flutters.
      const far = hypot(d.x, d.y), out = into * min(1, 0.12 + far * 1.35) / max(far, 1e-3), flutter = 1 + 0.28 * sin(clock * (31 + 23 * d.seed) + d.seed * 40);
      const ax = d.x * out + air.x * 0.55, ay = d.y * out + air.y * 0.55, push = (hypot(ax, ay) / 38) * flutter;
      let fx = (pull.x * big + ax * push) * big + jerk.x * big * big, fy = (pull.y * big + ay * push) * big + jerk.y * big * big;
      // Glass is never quite even, so a running drop wanders.
      const wander = 0.5 * sin(d.seed * 90 + (d.x + d.y * 1.7) * 60) + 0.3 * sin(d.seed * 50 + (d.y - d.x) * 140), force = hypot(fx, fy), side = force * wander * 0.55; const nx = -fy / max(force, 1e-6), ny = fx / max(force, 1e-6); fx += nx * side; fy += ny * side;
      const speed = hypot(d.vx, d.vy), holds = d.hold * (speed > 0.02 ? 0.55 : 1) * (d.mud ? 3.2 : 1), total = hypot(fx, fy), slip = max(0, total - holds), k = 1 - exp(-dt / (0.035 + 0.05 * big));
      const go = min(2.6, 0.34 * slip) / max(total, 1e-6);
      d.vx += (fx * go - d.vx) * k; d.vy += (fy * go - d.vy) * k; if (slip === 0 && speed < 0.012) d.vx = d.vy = 0;
      const mx = d.vx * dt, my = d.vy * dt, step = hypot(mx, my); d.x += mx; d.y += my; d.way += step;
      // The film behind a running drop draws together into beads.
      if (!d.mud && d.r > 0.006 && d.way > d.r * (1.4 + 2.2 * d.seed)) {
        const bead = d.r * (0.13 + 0.2 * random()); d.way = 0;
        this.add(d.tx + (random() - 0.5) * d.r * 0.7, d.ty + (random() - 0.5) * d.r * 0.7, bead, false, 0, 0, 0.5 + 1.1 * random());
        d.r = cbrt(max(1e-9, d.r ** 3 - bead ** 3 * 1.6));
      }
      const lag = 1 - exp(-dt / 0.075); d.tx += (d.x - d.tx) * lag; d.ty += (d.y - d.ty) * lag;
      // Wind dries the glass.
      d.r -= dt * (0.0006 + 0.0007 * (into / 10)) * (d.age > d.stay ? 9 : 1);
    }
    // Drops that touch become one, which is heavier and therefore often runs off at once.
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j]; if (a.mud !== b.mud || a.r <= 0 || b.r <= 0) continue;
      const reach = (a.r + b.r) * 0.82, dx = a.x - b.x, dy = a.y - b.y; if (dx > reach || dx < -reach || dx * dx + dy * dy > reach * reach) continue;
      const [to, from] = a.r >= b.r ? [a, b] : [b, a], m = to.r ** 3, n = from.r ** 3, k = n / (m + n);
      to.x += (from.x - to.x) * k; to.y += (from.y - to.y) * k; to.vx += (from.vx - to.vx) * k; to.vy += (from.vy - to.vy) * k; to.r = min(BIGGEST, cbrt(m + n)); to.stay = max(to.stay, from.stay); from.r = 0;
    }
    for (let i = all.length - 1; i >= 0; i--) { const d = all[i]; if (d.r < 0.0012 || Math.abs(d.tx) > aspect / 2 + 0.08 || Math.abs(d.ty) > 0.58) { all[i] = all[all.length - 1]; all.pop(); } }
  }
}
