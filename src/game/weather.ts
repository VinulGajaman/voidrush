import { Vector3 } from 'three/webgpu';
import { T3 } from './surface';
const { uniform, renderGroup } = T3;

type V = readonly [number, number, number];
/**
 * How one kind of light and weather looks. Colours are light, not paint. A mood without a `beam` has neither sun nor moon:
 * that is when the light may change its place in the sky without anybody seeing it.
 */
export interface Mood {
  /** Degrees to the left of straight ahead and above the horizon. */
  side: number; up: number; moon: number;
  beam: V;
  /** The sky photo as a light: its tint, and even light from everywhere. */
  dome: V; even: V; bounce: V;
  /** What the sky itself looks like. */
  photo: V; cover: number; cloudDark: V; cloudLit: V; lining: V; glare: V; stars: number;
  hazeCool: V; hazeWarm: V; hazeFlat: V; flat: number; hazeGlow: V; /** Mist that shines where the path leads, below the light. */ ahead: V; thick: number; mist: number;
  /** How much light a town throws up into the haze. */
  town: number;
  /** 1 below trees, where mist lies on the ground and wooded ridges stand behind the land. */
  woods: number;
  /** Lit windows, street and roof lamps. */
  lights: number;
  rain: number; storm: number; wind: number;
  /** Light on dust, smoke and drops. */
  air: V;
  exposure: number; rays: V; shadows: V; brights: V; colour: number;
}

const EVENING: Mood = {
  side: 47, up: 17, moon: 0, beam: [18.4, 13.8, 7.6], dome: [1, 0.98, 1], even: [0, 0, 0], bounce: [0.6, 0.6, 0.6],
  photo: [1, 1, 1], cover: 0, cloudDark: [0.13, 0.155, 0.19], cloudLit: [0.36, 0.265, 0.21], lining: [0.95, 0.62, 0.36], glare: [1, 0.84, 0.6], stars: 0,
  hazeCool: [0.27, 0.335, 0.42], hazeWarm: [0.55, 0.395, 0.29], hazeFlat: [0.3, 0.3, 0.32], flat: 0, hazeGlow: [0.19, 0.13, 0.072], ahead: [0, 0, 0], thick: 1.5, mist: 1.8,
  town: 1, woods: 0, lights: 0.16, rain: 0, storm: 0, wind: 1, air: [1, 1, 1],
  exposure: 0.72, rays: [0.46, 0.31, 0.18], shadows: [0.72, 0.97, 1.19], brights: [1.07, 1, 0.89], colour: 0.72,
};
export const MOODS = {
  evening: EVENING,
  /** Low pale gold through ground mist. */
  morning: { ...EVENING, side: -38, up: 12, beam: [16.5, 12.2, 8.2], dome: [0.95, 0.98, 1.08], bounce: [0.62, 0.62, 0.66],
    photo: [1.12, 1.02, 1.02], cover: -0.12, cloudDark: [0.27, 0.27, 0.33], cloudLit: [0.62, 0.45, 0.38], lining: [0.9, 0.66, 0.46],
    hazeCool: [0.36, 0.4, 0.5], hazeWarm: [0.72, 0.52, 0.38], hazeGlow: [0.3, 0.19, 0.11], thick: 3.1, mist: 3.4, lights: 0.12, wind: 0.6,
    exposure: 0.84, rays: [0.6, 0.41, 0.25], shadows: [0.8, 0.95, 1.12], brights: [1.07, 0.99, 0.9], colour: 0.74 },
  /** High sun, clear air, deep shadows. */
  day: { ...EVENING, side: -34, up: 31, beam: [19.6, 16.4, 11.8], dome: [0.8, 0.94, 1.12], bounce: [0.78, 0.8, 0.84],
    photo: [0.9, 1.05, 1.22], cover: -0.05, cloudDark: [0.3, 0.33, 0.38], cloudLit: [0.6, 0.58, 0.55], lining: [0.7, 0.66, 0.6], glare: [0.9, 0.86, 0.76],
    hazeCool: [0.33, 0.42, 0.52], hazeWarm: [0.46, 0.45, 0.42], hazeGlow: [0.08, 0.075, 0.06], thick: 1.05, mist: 1.1, lights: 0.04,
    exposure: 0.68, rays: [0.28, 0.23, 0.16], shadows: [0.74, 0.97, 1.17], brights: [1.05, 1, 0.92], colour: 0.76 },
  /** A storm by day: heavy clouds, no shadows, grey curtains between the houses. */
  rain: { ...EVENING, beam: [0, 0, 0], dome: [0, 0, 0], even: [0.42, 0.48, 0.55], bounce: [0.34, 0.37, 0.4],
    photo: [0.35, 0.4, 0.46], cover: 0.62, cloudDark: [0.07, 0.082, 0.098], cloudLit: [0.235, 0.262, 0.29], lining: [0, 0, 0], glare: [0, 0, 0],
    hazeFlat: [0.17, 0.2, 0.232], flat: 1, hazeGlow: [0, 0, 0], thick: 4.6, mist: 3, lights: 0.42, rain: 1, storm: 1, wind: 1.9, air: [0.42, 0.47, 0.53],
    exposure: 1.42, rays: [0, 0, 0], shadows: [0.76, 0.96, 1.16], brights: [0.97, 1, 1.03], colour: 0.56 },
  /** The blue hour. */
  dusk: { ...EVENING, beam: [0, 0, 0], dome: [0.2, 0.25, 0.42], even: [0.05, 0.063, 0.098], bounce: [0.12, 0.15, 0.24],
    photo: [0.3, 0.27, 0.36], cover: -0.03, cloudDark: [0.04, 0.05, 0.085], cloudLit: [0.17, 0.085, 0.085], lining: [0.12, 0.05, 0.04], glare: [0.1, 0.04, 0.02], stars: 0.35,
    hazeCool: [0.06, 0.08, 0.14], hazeWarm: [0.26, 0.14, 0.11], hazeFlat: [0.06, 0.075, 0.12], flat: 0.35, hazeGlow: [0.05, 0.02, 0.01], thick: 2, mist: 2.2, lights: 0.85, air: [0.13, 0.15, 0.24],
    exposure: 1.72, rays: [0, 0, 0], shadows: [0.82, 0.96, 1.13], brights: [1.06, 0.99, 0.94], colour: 0.74 },
  /** Moonlight above a lit city. */
  night: { ...EVENING, up: 23, moon: 1, beam: [1.02, 1.22, 1.56], dome: [0.055, 0.068, 0.095], even: [0.042, 0.047, 0.058], bounce: [0.09, 0.088, 0.092],
    photo: [0.042, 0.05, 0.068], cover: -0.02, cloudDark: [0.017, 0.018, 0.022], cloudLit: [0.062, 0.064, 0.074], lining: [0.13, 0.145, 0.175], glare: [0.11, 0.14, 0.2], stars: 1,
    hazeCool: [0.02, 0.022, 0.029], hazeWarm: [0.03, 0.031, 0.036], hazeFlat: [0.029, 0.027, 0.029], flat: 0.8, hazeGlow: [0.012, 0.016, 0.024], thick: 1.8, mist: 2.2, lights: 1, air: [0.07, 0.077, 0.097],
    exposure: 2.2, rays: [0.025, 0.033, 0.05], shadows: [0.88, 0.98, 1.09], brights: [1.05, 1, 0.93], colour: 0.86 },
  /** Lamps in the rain, and their light again in every wet floor. */
  nightRain: { ...EVENING, beam: [0, 0, 0], dome: [0, 0, 0], even: [0.155, 0.168, 0.198], bounce: [0.16, 0.16, 0.18],
    photo: [0.024, 0.028, 0.037], cover: 0.6, cloudDark: [0.019, 0.019, 0.023], cloudLit: [0.058, 0.051, 0.05], lining: [0, 0, 0], glare: [0, 0, 0],
    hazeFlat: [0.04, 0.037, 0.039], flat: 1, hazeGlow: [0, 0, 0], thick: 3.6, mist: 3, lights: 1, rain: 0.9, storm: 0.7, wind: 1.7, air: [0.108, 0.115, 0.138],
    exposure: 2.35, rays: [0, 0, 0], shadows: [0.87, 0.98, 1.09], brights: [1.05, 1, 0.95], colour: 0.86 },
} satisfies Record<string, Mood>;
export type MoodName = keyof typeof MOODS;

/** The same hours below trees: the light is green and even, mist stands between the trunks, and no town shines. */
const wood = (m: Mood, w: Partial<Mood>, open = 1.9): Mood => {
  // The eyes open for the shade; the sun on a few leaves and the sky between the crowns stay bright, but no more than that.
  const all = { ...m, town: 0, woods: 1, ...w }, less = (v: V, k: number): V => [v[0] * k, v[1] * k, v[2] * k];
  return { ...all, exposure: all.exposure * open, beam: less(all.beam, 0.62), photo: less(all.photo, 0.62), cloudDark: less(all.cloudDark, 0.62), cloudLit: less(all.cloudLit, 0.62), hazeFlat: less(all.hazeFlat, 0.66), hazeGlow: less(all.hazeGlow, 0.62), hazeCool: less(all.hazeCool, 0.62), hazeWarm: less(all.hazeWarm, 0.62), rays: less(all.rays, 0.62), even: less(all.even, 1.5), bounce: less(all.bounce, 1.35), shadows: w.shadows ?? [0.86, 1, 1.02], colour: w.colour ?? 0.86 };
};
export const WOOD_MOODS: Record<MoodName, Mood> = {
  morning: wood(MOODS.morning, { side: -15, up: 23, beam: [19, 14.4, 9], dome: [0.36, 0.42, 0.36], even: [0.55, 0.66, 0.44], bounce: [0.72, 0.84, 0.44], photo: [1.0, 1.15, 1.4], cover: 0.04, cloudDark: [0.6, 0.56, 0.52], cloudLit: [1.5, 1.2, 0.9], glare: [2.6, 1.9, 1.1], hazeFlat: [0.34, 0.33, 0.2], flat: 0.7, hazeGlow: [0.85, 0.62, 0.3], thick: 4.6, mist: 2.2, wind: 0.5, exposure: 1.36, lights: 0, rays: [0.62, 0.46, 0.26], colour: 1.06, shadows: [0.92, 1, 0.95], brights: [1.06, 1, 0.88] }),
  day: wood(MOODS.day, { side: 13, up: 33, beam: [17.5, 16, 11.6], dome: [0.38, 0.47, 0.46], even: [0.56, 0.7, 0.5], bounce: [0.72, 0.88, 0.46], photo: [0.85, 1.2, 1.75], cover: -0.12, cloudDark: [0.7, 0.8, 0.94], cloudLit: [1.4, 1.42, 1.42], glare: [2.6, 2.3, 1.7], hazeFlat: [0.2, 0.3, 0.32], flat: 0.75, hazeGlow: [0.42, 0.4, 0.26], thick: 3, mist: 1.5, exposure: 1.36, lights: 0, rays: [0.5, 0.46, 0.34], colour: 1.08, shadows: [0.92, 1, 0.95], brights: [1.05, 1, 0.9] }),
  // Rain in the wood: the open sky ahead makes the mist shine, the trunks stand dark before it and the wet green is deep. The light from ahead is weak and wide, so nothing looks sunny.
  rain: wood(MOODS.rain, { side: 9, up: 40, beam: [3.5, 4.1, 3.9], dome: [0.05, 0.06, 0.06], even: [0.56, 0.7, 0.62], bounce: [0.5, 0.62, 0.42], photo: [0.9, 1, 1], cloudDark: [0.42, 0.47, 0.48], cloudLit: [0.95, 1.03, 1.02], hazeFlat: [0.36, 0.45, 0.415], hazeGlow: [0.5, 0.6, 0.53], ahead: [0.22, 0.265, 0.235], thick: 6.4, mist: 3.4, air: [0.55, 0.62, 0.62], exposure: 1.66, lights: 0.4, rays: [0.12, 0.14, 0.125], colour: 1.04, shadows: [0.84, 1, 1.02], brights: [0.98, 1, 0.98] }),
  evening: wood(MOODS.evening, { side: 15, up: 24, beam: [19, 13, 6.8], dome: [0.36, 0.38, 0.38], even: [0.62, 0.68, 0.5], bounce: [0.86, 0.88, 0.5], photo: [1.2, 1.1, 1.0], cover: 0.03, cloudDark: [0.46, 0.42, 0.42], cloudLit: [1.3, 0.85, 0.5], glare: [2.6, 1.6, 0.75], hazeFlat: [0.3, 0.235, 0.13], flat: 0.66, hazeGlow: [0.95, 0.54, 0.2], thick: 4, mist: 2.2, exposure: 1.42, lights: 0.1, rays: [0.75, 0.45, 0.19], colour: 1.04, shadows: [0.93, 0.99, 0.97], brights: [1.08, 1, 0.84] }),
  dusk: wood(MOODS.dusk, { side: 12, up: 34, photo: [0.42, 0.38, 0.48], dome: [0.1, 0.13, 0.21], even: [0.19, 0.24, 0.34], bounce: [0.22, 0.28, 0.34], thick: 7.5, hazeFlat: [0.13, 0.18, 0.25], flat: 0.8, hazeGlow: [0.09, 0.08, 0.1], ahead: [0.085, 0.08, 0.1], exposure: 2.25, lights: 0.85, colour: 0.96 }),
  // The moon stands ahead: a silver edge on every leaf and trunk, blue mist that shines behind them, and warm lamps in between.
  night: wood(MOODS.night, { side: 12, up: 34, beam: [2.7, 3.7, 5], dome: [0.05, 0.068, 0.1], even: [0.145, 0.198, 0.265], bounce: [0.17, 0.225, 0.285], photo: [0.09, 0.115, 0.165], glare: [0.3, 0.38, 0.5], hazeFlat: [0.052, 0.08, 0.115], hazeGlow: [0.115, 0.165, 0.225], ahead: [0.045, 0.068, 0.094], thick: 7.5, mist: 3, exposure: 2.7, rays: [0.1, 0.145, 0.21], colour: 0.98, shadows: [0.84, 0.99, 1.1], brights: [1.03, 1, 0.95] }),
  nightRain: wood(MOODS.nightRain, { moon: 1, side: 9, up: 36, photo: [0.03, 0.042, 0.06], cloudDark: [0.026, 0.036, 0.05], cloudLit: [0.066, 0.09, 0.12], beam: [1.3, 1.8, 2.35], even: [0.185, 0.25, 0.325], bounce: [0.17, 0.225, 0.28], hazeFlat: [0.066, 0.098, 0.132], hazeGlow: [0.075, 0.105, 0.14], ahead: [0.034, 0.05, 0.07], thick: 8.5, exposure: 2.9, colour: 0.98, shadows: [0.84, 0.99, 1.1] }),
};

/** What comes after what, and for how many seconds it stays. */
export const PROGRAM: readonly (readonly [MoodName, number])[] = [['morning', 26], ['day', 24], ['rain', 34], ['evening', 28], ['dusk', 9], ['night', 30], ['nightRain', 32]];
/** Seconds from one mood to the next. */
export const BLEND = 16;

const keys = Object.keys(EVENING) as (keyof Mood)[];
/** Every value of the present mood, for the shaders. */
export const sky = Object.fromEntries(keys.map((k) => [k, uniform(typeof EVENING[k] === 'number' ? EVENING[k] : new Vector3(...(EVENING[k] as V)))])) as Record<keyof Mood, any>;
// One copy for the whole picture. A copy for every object would have to be sent hundreds of times while the light changes.
for (const u of Object.values(sky)) u.setGroup(renderGroup);
/** Eyes get used to the dark between the houses: how much brighter they see there. */
export const eyes = { gain: 1 };
/** Where the light comes from. */
export const SUN = new Vector3();
/** `turn`: how far the sky photo is turned to keep its bright side at the sun. `soak`: how wet the world is. `flash`: lightning. */
export const now = { sun: uniform(SUN), turn: uniform(0), soak: uniform(0), flash: uniform(0) };
for (const u of Object.values(now)) (u as any).setGroup(renderGroup);

const lit = (m: Mood) => m.beam[0] + m.beam[1] + m.beam[2] > 0.001;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** The mood `k` of the way from `a` to `b`. The light only jumps to another place in the sky while it is out. */
export function between(a: Mood, b: Mood, k: number): Mood {
  const out = Object.fromEntries(keys.map((key) => { const p = a[key], q = b[key]; return [key, typeof p === 'number' ? mix(p, q as number, k) : p.map((v, i) => mix(v, (q as V)[i], k))]; })) as unknown as Mood;
  const la = lit(a), lb = lit(b), jump = la && lb && a.moon !== b.moon, from = la && (!lb || (jump && k < 0.5)) ? a : b;
  if (la && lb && !jump) return out;
  const dim = jump ? Math.abs(1 - 2 * k) : 1;
  return { ...out, side: from.side, up: from.up, moon: from.moon, beam: out.beam.map((v) => v * dim) as unknown as V, glare: out.glare.map((v) => v * dim) as unknown as V };
}

/** The light and the weather go on changing from run to run. */
export class Weather {
  mood: Mood = { ...MOODS.morning };
  /** Thunder follows its lightning after so many seconds, this loud. */
  /** Lightning right here and now. */
  strike() { this.bolt = 9; this.struck = this.clock; this.power = 1; this.onThunder(0.08, 1); }
  onThunder: (delay: number, loud: number) => void = () => {};

  /** The same hour over the roofs and below the trees. */
  private pair = [MOODS, WOOD_MOODS].map((book) => ({ book, from: book.morning, to: book.morning, now: book.morning }));
  private at = 0; private t = 0; private long = BLEND; private chosen = 'auto';
  private bolt = 6; private struck = -9; private clock = 0; private power = 1;

  /** 0 over the roofs, 1 below the trees, and anything between on the way from one to the other. */
  private under = 0;
  get wood() { return this.under; }
  set wood(k: number) { if (k === this.under) return; this.under = k; this.mix(); this.show(); }
  get wild() { return this.under > 0.5; }
  set wild(w: boolean) { this.wood = w ? 1 : 0; }
  private mix() { const [a, b] = this.pair, k = this.under; this.mood = k <= 0 ? a.now : k >= 1 ? b.now : between(a.now, b.now, k); }

  constructor() { this.show(); }

  private go(to: MoodName, long: number) { for (const p of this.pair) { p.from = p.now; p.to = p.book[to]; } this.t = 0; this.long = long; }
  /** `auto` or the name of a mood. `at once` skips the change and leaves the world as wet as it would be by then. */
  choose(name: string, atOnce = false) {
    if (name === this.chosen && !atOnce) return;
    this.chosen = name;
    const i = PROGRAM.findIndex((p) => p[0] === name);
    if (name in MOODS) { if (i >= 0) this.at = i; this.go(name as MoodName, 3); }
    if (!atOnce) return;
    if (!(name in MOODS)) { this.at = 0; this.go('morning', 3); }
    this.t = this.long; for (const p of this.pair) p.now = p.to; this.mix(); now.soak.value = this.mood.rain > 0 ? 1 : 0;
    this.show();
  }
  /** For checks: begins the changes so many seconds after morning. */
  skip(seconds: number) { for (let t = 0; t < seconds; t += 0.1) this.update(0.1); }

  update(dt: number) {
    this.clock += dt; this.t += dt;
    if (this.chosen === 'auto' && this.t > this.long + PROGRAM[this.at][1]) { this.at = (this.at + 1) % PROGRAM.length; this.go(PROGRAM[this.at][0], BLEND); }
    if (this.t - dt <= this.long) { const k = Math.min(1, this.t / this.long); for (const p of this.pair) p.now = k === 1 ? p.to : between(p.from, p.to, k * k * (3 - 2 * k)); this.mix(); }
    const { rain, storm } = this.mood, soak = now.soak;
    // Floors are wet within seconds and stay so for the better part of a minute after the last drop.
    soak.value = Math.max(0, Math.min(1, soak.value + (rain > 0.08 ? rain / 9 : -1 / 50) * dt));
    if (storm > 0.55 && (this.bolt -= dt) < 0) {
      this.bolt = 9 + 13 * Math.random(); this.struck = this.clock; this.power = 0.45 + 0.55 * Math.random();
      this.onThunder(0.5 + 2.6 * (1 - this.power) + 0.4 * Math.random(), this.power);
    }
    // One stroke and a weaker one after it; more flicker than that is unpleasant for the eyes.
    const age = this.clock - this.struck;
    now.flash.value = age < 1 ? this.power * storm * (Math.exp(-age * 9) + (age > 0.17 ? 0.6 * Math.exp(-(age - 0.17) * 7) : 0)) : 0;
    this.show();
  }

  private show() {
    const m = this.mood;
    for (const k of keys) { const v = m[k]; if (typeof v === 'number') sky[k].value = v; else sky[k].value.set(v[0], v[1], v[2]); }
    const a = (m.side * Math.PI) / 180, h = (m.up * Math.PI) / 180;
    SUN.set(-Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h));
    now.turn.value = (m.side - EVENING.side) / 360;
  }
}
