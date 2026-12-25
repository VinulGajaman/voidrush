import type { Moto } from './moto';

/** Engine speeds, in turns a minute, at which the motor is made; between two of them both are heard. */
const TURNS = [1500, 2500, 3800, 5400, 7200, 9000];
/** Pipe, box and bones of the machine: what rings when one cylinder fires. Tone, sharpness, loudness. */
const RINGS = [[88, 2.2, 1.15], [176, 4, 0.9], [342, 5, 0.55], [610, 5, 0.34], [1180, 4, 0.17], [2300, 2.5, 0.07]];

/** One big cylinder: a hard thump every second turn, none exactly like the one before. The end of the loop runs into its beginning. */
function thumper(ctx: BaseAudioContext, turns: number) {
  const rate = ctx.sampleRate, beats = Math.max(12, Math.round(turns / 120)), gap = (120 / turns) * rate, long = Math.round(beats * gap), buffer = ctx.createBuffer(1, long, rate), out = buffer.getChannelData(0), push = new Float32Array(long);
  let seed = turns; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let k = 0; k < beats; k++) {
    const at = Math.round(k * gap + gap * 0.012 * rnd()), hard = 1 + 0.16 * rnd(), rise = rate * 0.0011;
    for (let n = 0; n < rate * 0.011; n++) { const t = n / rise, i = (((at + n) % long) + long) % long; push[i] += hard * (t * Math.exp(1 - t) + 0.34 * rnd() * Math.exp(-n / (rate * 0.0034))); }
    // Between two thumps: the breath through the carburettor and the ticking valves.
    for (let n = 0; n < rate * 0.004; n++) { const i = (((at + Math.round(gap * 0.52) + n) % long) + long) % long; push[i] += 0.13 * rnd() * Math.exp(-n / (rate * 0.0013)); }
  }
  for (const [f, q, k] of RINGS) {
    const w = (2 * Math.PI * f) / rate, a = Math.sin(w) / (2 * q), b0 = a / (1 + a), a1 = (-2 * Math.cos(w)) / (1 + a), a2 = (1 - a) / (1 + a); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    // Twice round: the first time only lets it ring in.
    for (let turn = 0; turn < 2; turn++) for (let i = 0; i < long; i++) { const x = push[i], y = b0 * (x - x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; if (turn) out[i] += k * y * 4; }
  }
  let sum = 0; for (let i = 0; i < long; i++) { out[i] = Math.tanh(out[i] * 1.7); sum += out[i] * out[i]; } const k = 0.2 / Math.sqrt(sum / long); for (let i = 0; i < long; i++) out[i] *= k;
  return buffer;
}

/** What the rally bike sounds like to the one who rides it. */
export class Motor {
  private loops: { src: AudioBufferSourceNode; gain: GainNode }[]; private tone: BiquadFilterNode; private level: GainNode;
  constructor(private ctx: AudioContext, to: AudioNode) {
    this.level = new GainNode(ctx, { gain: 0 }); this.tone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1500, Q: 0.5 }); this.tone.connect(this.level).connect(to);
    this.loops = TURNS.map((t) => { const src = new AudioBufferSourceNode(ctx, { buffer: thumper(ctx, t), loop: true }), gain = new GainNode(ctx, { gain: 0 }); src.connect(gain).connect(this.tone); src.start(); return { src, gain }; });
  }
  update(m: Moto | null, slow: number) {
    const t = this.ctx.currentTime, to = (p: AudioParam, v: number, time: number) => p.setTargetAtTime(v, t, time), runs = m && m.revs > 0.05; to(this.level.gain, runs ? 0.34 + 0.4 * m.gas : 0, runs ? 0.05 : 0.12); if (!m) return;
    const turns = 1350 + 7700 * m.revs;
    this.loops.forEach((x, i) => { const at = Math.log(turns), here = Math.log(TURNS[i]), side = at < here ? (i ? (here - at) / (here - Math.log(TURNS[i - 1])) : 0) : i < TURNS.length - 1 ? (at - here) / (Math.log(TURNS[i + 1]) - here) : 0; to(x.gain.gain, runs ? Math.cos((Math.min(1, side) * Math.PI) / 2) : 0, 0.03); to(x.src.playbackRate, (turns / TURNS[i]) * (1 - 0.45 * slow), 0.025); });
    // An open throttle barks; a closed one only hums.
    to(this.tone.frequency, (700 + 2100 * m.gas + 900 * m.revs) * (1 - 0.55 * slow), 0.05);
  }
}
