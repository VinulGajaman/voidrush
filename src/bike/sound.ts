import type { Moto } from './moto';
import { CLOSED, OPEN } from './turns';

type Loop = { src: AudioBufferSourceNode; gain: GainNode; at: number };
type Row = readonly (readonly [number, number, number])[];

/** What the rally bike sounds like to the one who rides it: a real trail bike (sound/bike.py), once with the throttle open and once closed. */
export class Motor {
  private rows: { open: Loop[]; closed: Loop[] } | null = null; private tone: BiquadFilterNode; private level: GainNode; private pull = 0; private clock = 0;
  constructor(private ctx: AudioContext, to: AudioNode, recording: Promise<AudioBuffer>) {
    this.level = new GainNode(ctx, { gain: 0 }); this.tone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 3000, Q: 0.4 }); this.tone.connect(this.level).connect(to);
    const row = (buffer: AudioBuffer, list: Row): Loop[] => list.map(([thumps, from, long], i) => {
      const src = new AudioBufferSourceNode(ctx, { buffer, loop: true, loopStart: from, loopEnd: from + long }), gain = new GainNode(ctx, { gain: 0 }); src.connect(gain).connect(this.tone); src.start(0, from + long * ((i * 0.37) % 1)); return { src, gain, at: Math.log(thumps) };
    });
    recording.then((b) => { this.rows = { open: row(b, OPEN), closed: row(b, CLOSED) }; }).catch(() => console.warn('bike.ogg could not be read'));
  }
  update(m: Moto | null, slow: number) {
    const t = this.ctx.currentTime, to = (p: AudioParam, v: number, time: number) => p.setTargetAtTime(v, t, time), runs = !!m && m.revs > 0.05; to(this.level.gain, runs ? 0.5 + 0.42 * m.gas : 0, runs ? 0.05 : 0.12); if (!m || !this.rows) return;
    // A cold single never turns quite evenly. Between two loops both are heard, and so are both rows while the throttle opens or closes.
    this.clock += 1 / 60; const c = this.clock, thumps = (31 + 88 * m.revs) * (1 + 0.012 * Math.sin(c * 5.3) + 0.009 * Math.sin(c * 13.1 + 1)), at = Math.log(thumps); this.pull += (Math.min(1, m.gas * 1.25) - this.pull) * 0.16;
    for (const [row, share] of [[this.rows.open, Math.sin((this.pull * Math.PI) / 2)], [this.rows.closed, Math.cos((this.pull * Math.PI) / 2)]] as const) row.forEach((x, i) => {
      const side = at < x.at ? (i ? (x.at - at) / (x.at - row[i - 1].at) : 0) : i < row.length - 1 ? (at - x.at) / (row[i + 1].at - x.at) : 0;
      to(x.gain.gain, runs ? share * Math.cos((Math.min(1, side) * Math.PI) / 2) : 0, 0.03); to(x.src.playbackRate, Math.exp(at - x.at) * (1 - 0.45 * slow), 0.025);
    });
    // An open throttle barks; a closed one only rattles along.
    to(this.tone.frequency, (3200 + 6500 * this.pull + 1800 * m.revs) * (1 - 0.6 * slow), 0.05);
  }
}
