import { Motor } from '../bike/sound';
import type { Runner } from '../sim/runner';
import type { SimEvent } from '../sim/types';
import { shared } from './surface';
import { settings } from './settings';
import city from './sounds.json';
import forest from '../forest/sounds.json';

/** Where every sound lies: those of the forest are in a file of their own, which only the forest loads. */
const places = { ...city, ...forest };
type Name = keyof typeof places;
/** What the feet are on, and what is around them. */
export type Ground = 'roof' | 'metal' | 'room' | 'wood' | 'soil';
interface How { gain?: number; rate?: number; delay?: number; pan?: number; top?: number; length?: number }

/** Recorded sounds, all in one file (see sound/bake.py). Soft ones: a run lasts many minutes. */
export class Sound {
  /** For checks: everything goes here instead of to the loudspeakers. */
  recorder: MediaStreamAudioDestinationNode | null = null;
  ground: Ground = 'roof';
  /** How near the train is, 0 to 1. */
  train = 0; private railAt = 0;
  /** How near the helicopter is, 0 to 1. */
  rotor = 0;
  /** How hard it rains, 0 to 1. */
  rain = 0;
  /** The forest round the runner: how near falling and running water is and on which side, and how dark it is. Null in the city. */
  share = 1; /** How deep in the passage between the worlds. */ hall = 0;
  woods: { fall: number; river: number; pan: number; dark: number; cave: number } | null = null;
  private nature: AudioBuffer | null = null; private voices: Record<'birds' | 'river' | 'fall' | 'crickets', { gain: GainNode; tone: BiquadFilterNode; ear?: StereoPannerNode }[]> | null = null; private asked = false; private callAt = 0; private below!: GainNode;
  /** Reads the sounds of the forest and lets its loops run; nothing is heard before `woods` is set. */
  private grow() {
    const ctx = this.ctx; if (!ctx || this.asked) return; this.asked = true;
    void fetch('art/forest/forest.ogg').then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((b) => {
      this.nature = b; const wide = (name: 'birds' | 'river' | 'fall' | 'crickets', top: number) => [-1, 1].map((ear) => { const part = places[name][0] as [number, number], l = this.loop(b, top, part, ear > 0 ? part[1] * 0.46 : 0), side = new StereoPannerNode(ctx, { pan: ear * 0.75 }); l.gain.disconnect(); l.gain.connect(side).connect(this.muffle); return { ...l, ear: side }; });
      this.voices = { birds: wide('birds', 9000), river: wide('river', 5000), fall: wide('fall', 4000), crickets: wide('crickets', 7000) };
    }).catch(() => console.warn('forest.ogg could not be read'));
  }
  /** A bird close by. */
  call(pan: number, near: number) { if (this.woods && this.ctx && this.ctx.currentTime > this.callAt) { this.callAt = this.ctx.currentTime + 3 + 5 * Math.random(); this.play('call', { gain: 0.3 * near * (1 - 0.8 * this.rain), pan, top: 5200 }); } }
  /** Straight through a curtain of falling water. */
  drench() { if (!this.ctx) return; this.play('splash', { gain: 1, rate: 0.72 }); this.play('splash', { gain: 0.8, rate: 0.95, delay: 0.05, pan: 0.4 }); this.play('puddle', { gain: 0.8, rate: 0.8, delay: 0.03, pan: -0.4 }); this.breathe(true, 0.2); for (let i = 0; i < 5; i++) this.play('puddle', { gain: 0.2 - 0.03 * i, rate: 1.4 + 0.5 * Math.random(), delay: 0.35 + 0.16 * i, pan: Math.random() - 0.5 }); }
  private ctx: AudioContext | null = null;
  private clips: AudioBuffer | null = null; private breath: AudioBuffer | null = null; private hiss!: AudioBuffer;
  private master!: GainNode; private muffle!: BiquadFilterNode; private dry!: GainNode; private echo!: GainNode;
  private wind: { gain: GainNode; tone: BiquadFilterNode } | null = null;
  /** The air that tears at a flyer, one for each ear, and the cloth of the wings. */
  private roar: { gain: GainNode; tone: BiquadFilterNode }[] = []; private flap: { gain: GainNode; tone: BiquadFilterNode; src: AudioBufferSourceNode } | null = null;
  private shower: { gain: GainNode; tone: BiquadFilterNode } | null = null;
  private scrape!: { gain: GainNode; tone: BiquadFilterNode }; private rumble!: { gain: GainNode; tone: BiquadFilterNode }; private chop!: { gain: GainNode; tone: BiquadFilterNode }; private whirr!: { gain: GainNode; tone: BiquadFilterNode };
  /** The car: its engine at six speeds that melt into each other, tyres that slide, the road under them and gas that burns. */
  private engine: { src: AudioBufferSourceNode; gain: GainNode }[] = []; private squeal: { gain: GainNode; tone: BiquadFilterNode } | null = null; private motor!: BiquadFilterNode; private road!: { gain: GainNode; tone: BiquadFilterNode }; private jet!: { gain: GainNode; tone: BiquadFilterNode };
  private bike: Motor | null = null;
  /** Whether the car is heard from outside. */
  outside = false;
  private music!: HTMLAudioElement; private score!: { gain: GainNode; tone: BiquadFilterNode };
  private last = new Map<Name, number>();
  private effort = 0.2; private strides = 0; private lung = 0; private inhaling = false; private beatAt = 0; private held = false; private slice = 0; private bright = 0;

  /** Browsers only allow sound after a key or click. */
  start(silent = false) {
    this.held = false;
    if (this.ctx) { void this.ctx.resume(); void this.music.play().catch(() => {}); return; }
    const ctx = (this.ctx = new AudioContext()), read = (file: string) => fetch(`art/${file}`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b));
    void read('breath.wav').then((b) => { this.breath = b; }).catch(() => console.warn('breath.wav could not be read'));
    void read('sounds.ogg').then((b) => { this.clips = b; this.wind = this.loop(b, 500, places.wind[0] as [number, number]); this.shower = this.loop(b, 5000, places.rain[0] as [number, number]); this.squeal = this.loop(b, 3000, places.squeal[0] as [number, number]); this.flap = this.loop(b, 2400, places.flap[0] as [number, number]);
      this.roar = [-1, 1].map((ear) => { const l = this.loop(b, 700, places.roar[0] as [number, number], ear > 0 ? 4.1 : 0); l.gain.disconnect(); l.gain.connect(new StereoPannerNode(ctx, { pan: ear * 0.8 })).connect(this.muffle); return l; });
      this.engine = places.engine.map(([from, long]) => { const src = new AudioBufferSourceNode(ctx, { buffer: b, loop: true, loopStart: from, loopEnd: from + long }), gain = new GainNode(ctx, { gain: 0 }); src.connect(gain).connect(this.motor); src.start(0, from); return { src, gain }; }); }).catch(() => console.warn('sounds.ogg could not be read'));
    // Pink noise, like surf: every octave equally loud. White noise is what hurts the ear.
    this.hiss = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = this.hiss.getChannelData(0);
    for (let i = 0, a = 0, b = 0, c = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; a = 0.99765 * a + w * 0.099; b = 0.963 * b + w * 0.2965; c = 0.57 * c + w * 1.0527; d[i] = (a + b + c + w * 0.1848) * 0.12; }

    this.muffle = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 15000, Q: 0.4 });
    this.master = new GainNode(ctx, { gain: 0 });
    const soft = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 5000, gain: -2.5 }), limit = new DynamicsCompressorNode(ctx, { threshold: -18, ratio: 9, knee: 14, attack: 0.002, release: 0.18 });
    this.muffle.connect(soft).connect(this.master).connect(limit);
    if (silent) limit.connect((this.recorder = ctx.createMediaStreamDestination())); else limit.connect(ctx.destination);

    // Houses and rooms throw a little of every sound back.
    this.dry = new GainNode(ctx); this.dry.connect(this.muffle);
    const space = ctx.createBuffer(2, ctx.sampleRate * 1.3, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const s = space.getChannelData(ch); let low = 0; for (let i = 0; i < s.length; i++) { const t = i / ctx.sampleRate; low += (Math.random() * 2 - 1 - low) * (0.32 * Math.exp(-2.2 * t) + 0.03); s[i] = low * Math.exp(-5.2 * t) * Math.min(1, t / 0.012); } }
    this.echo = new GainNode(ctx, { gain: 0.2 });
    this.dry.connect(this.echo).connect(new ConvolverNode(ctx, { buffer: space })).connect(this.muffle);

    this.motor = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1200, Q: 0.4 }); this.motor.connect(this.dry); this.bike = new Motor(ctx, this.dry, read('bike.ogg')); this.road = this.loop(this.hiss, 260); this.jet = this.loop(this.hiss, 1600);
    this.scrape = this.loop(this.hiss, 700); this.whirr = this.loop(this.hiss, 480); this.rumble = this.loop(this.hiss, 190); this.chop = this.loop(this.hiss, 420);
    // The blades cut the air: thirteen soft beats a second.
    const beat = new GainNode(ctx, { gain: 0.45 }), pulse = new OscillatorNode(ctx, { type: 'triangle', frequency: 13 });
    this.chop.gain.disconnect(); this.chop.gain.connect(beat).connect(this.muffle); pulse.connect(new GainNode(ctx, { gain: 0.55 })).connect(beat.gain); pulse.start();
    this.below = this.loop(this.hiss, 150).gain; this.below.gain.value = 0.16; // the city, far below

    this.music = new Audio('art/music.ogg');
    this.music.loop = true;
    this.score = { gain: new GainNode(ctx, { gain: 0 }), tone: new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 900, Q: 0.3 }) };
    ctx.createMediaElementSource(this.music).connect(new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 130, gain: -5 })).connect(this.score.tone).connect(this.score.gain).connect(this.master);
    void this.music.play().catch(() => {});
  }

  pause() { if (!this.ctx) return; this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); this.music.pause(); }
  /** Nothing at all, while a film plays. */
  quiet() { this.pause(); if (this.ctx) setTimeout(() => { if (this.music.paused) void this.ctx!.suspend(); }, 200); }
  resume() { if (this.ctx?.state === 'suspended') void this.ctx.resume(); if (this.ctx) void this.music.play().catch(() => {}); }

  private loop(buffer: AudioBuffer, frequency: number, part?: [number, number], later = 0) {
    const ctx = this.ctx!, src = new AudioBufferSourceNode(ctx, { buffer, loop: true }), tone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency, Q: 0.3 }), gain = new GainNode(ctx, { gain: 0 });
    if (part) { src.loopStart = part[0]; src.loopEnd = part[0] + part[1]; }
    src.connect(tone).connect(gain).connect(this.muffle);
    src.start(0, part ? part[0] + later : Math.random() * 3);
    return { gain, tone, src };
  }

  /** Plays one of the recordings of this kind, never the same one twice in a row and never quite alike. */
  play(name: Name, { gain = 1, rate = 1, delay = 0, pan = 0, top = 0, length = 9 }: How = {}) {
    const clips = name in forest ? this.nature : this.clips; if (!clips || gain < 0.004) return;
    const ctx = this.ctx!, list = places[name], n = list.length;
    let i = Math.floor(Math.random() * n);
    if (n > 1 && i === this.last.get(name)) i = (i + 1) % n;
    this.last.set(name, i);
    const src = new AudioBufferSourceNode(ctx, { buffer: clips, playbackRate: rate * (0.95 + 0.1 * Math.random()) }), out = new GainNode(ctx, { gain: gain * (0.88 + 0.24 * Math.random()) });
    let end: AudioNode = src.connect(out);
    if (top) end = end.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: top, Q: 0.3 }));
    if (pan) end = end.connect(new StereoPannerNode(ctx, { pan }));
    end.connect(this.dry);
    src.start(ctx.currentTime + delay, list[i][0], Math.min(length, list[i][1]));
  }

  /** One foot on the floor. */
  private foot(gain: number, pan = 0, delay = 0) {
    if (this.ground === 'soil') { this.play('soil', { gain: gain * 1.05, pan, delay }); if (this.rain > 0.3) this.play('mud', { gain: gain * 0.3 * this.rain, pan, delay: delay + 0.02 }); else if (Math.random() < 0.3) this.play('leaves', { gain: gain * 0.35, pan, delay }); } else
    if (this.ground === 'metal') { this.play('steel', { gain: gain * 0.8, pan, delay }); this.play('step', { gain: gain * 0.5, pan, delay }); } else if (this.ground === 'wood') { this.play('hand', { gain: gain * 0.8, rate: 0.6, pan, delay, top: 1500 }); this.play('step', { gain: gain * 0.6, rate: 0.8, pan, delay, top: 1300 }); } else if (this.ground === 'room') this.play('step', { gain: gain * 0.8, rate: 0.9, pan, delay, top: 1100 });
    else { this.play('step', { gain, pan, delay }); this.play('grit', { gain: gain * 0.42, pan, delay: delay + 0.012 }); }
  }

  event(e: SimEvent, speed = 9) {
    if (!this.ctx) return;
    switch (e.type) {
      case 'step': this.foot(0.5 + 0.03 * Math.min(13, speed), e.foot ? 0.14 : -0.14); break;
      case 'jump':
        this.effort = Math.min(1, this.effort + 0.06);
        this.foot(0.75); this.play('whoosh', { gain: 0.3, rate: 1.7, delay: 0.04, length: 0.9 });
        if (e.kind === 'leap') { this.held = true; this.breathe(true, 0.16); this.play('whoosh', { gain: 0.8, rate: 0.9, delay: 0.1 }); }
        break;
      case 'land': {
        const hard = Math.min(1, e.drop / 7);
        this.foot(0.9); this.foot(0.7, 0.12, 0.035);
        this.play('land', { gain: 0.26 + 0.55 * hard, rate: 1.08 - 0.2 * hard });
        if (e.roll) { this.play('hand', { gain: 0.45, delay: 0.03 }); this.play('body', { gain: 0.6, delay: 0.16, rate: 0.9 }); this.play('body', { gain: 0.35, delay: 0.34, rate: 0.8 }); this.play('grit', { gain: 0.4, delay: 0.24 }); this.play('whoosh', { gain: 0.35, rate: 1.5, length: 1 }); }
        if (this.held || e.drop > 4) this.breathe(false, 0.2);
        this.held = false;
        break;
      }
      case 'stumble': this.play('body', { gain: 0.8 }); this.foot(0.9, 0, 0.09); this.play('grit', { gain: 0.6, delay: 0.05 }); this.breathe(false, 0.16); break;
      case 'slide': this.play('body', { gain: 0.45, rate: 0.95 }); this.play('grit', { gain: 0.6 }); break;
      case 'vault': case 'climb': this.play('hand', { gain: 0.8 }); this.play('whoosh', { gain: 0.25, rate: 1.8, delay: 0.05, length: 0.7 }); break;
      case 'grab': this.play('hand', { gain: 0.9 }); this.play('hand', { gain: 0.6, delay: 0.04, pan: 0.2 }); this.play('body', { gain: 0.45, delay: 0.09 }); break;
      case 'wall': this.foot(0.8, e.side * 0.35); this.play('hand', { gain: 0.35, pan: e.side * 0.4 }); break;
      case 'swing': this.play('hand', { gain: 0.6 }); this.play('pipe', { gain: 0.6 }); this.play('whoosh', { gain: 0.5, delay: 0.1 }); break;
      case 'rope': this.play('hand', { gain: 0.8 }); this.play('hand', { gain: 0.5, delay: 0.06, rate: 0.9 }); this.play('whoosh', { gain: 0.6, delay: 0.1, rate: 0.85 }); break;
      case 'zip': case 'heli': this.play('hand', { gain: 0.5 }); this.play('pipe', { gain: 0.7, rate: 1.15 }); break;
      case 'glass':
        this.play('pane', { gain: 1.05 }); this.play('body', { gain: 0.5 });
        // The splinters come down after it, here and there.
        for (let k = 0; k < 3; k++) this.play('shards', { gain: 0.32 * (1 - k * 0.2), delay: 0.5 + k * 0.24 + 0.1 * Math.random(), pan: Math.random() * 1.4 - 0.7, rate: 0.85 + 0.25 * Math.random() });
        break;
      case 'mantle': this.play('hand', { gain: 0.5 }); this.play('grit', { gain: 0.4, delay: 0.12 }); this.breathe(false, 0.12); this.effort = Math.min(1, this.effort + 0.15); break;
      case 'car': this.carEvent(e); break;
      case 'bike': this.bikeEvent(e); break;
      case 'wing': this.wingEvent(e); break;
      case 'near': this.play('whoosh', { gain: 0.6, rate: 1.9, length: 0.8 }); break;
      case 'flip': case 'circle': this.play('whoosh', { gain: 0.6, rate: 1.25 }); break;
      case 'dead': this.held = false; if (e.cause === 'hit') { this.play('land', { gain: 1.1, rate: 0.8 }); this.play('body', { gain: 0.9, delay: 0.05 }); } else this.play('whoosh', { gain: 0.9, rate: 0.7 }); break;
    }
  }

  /** Big things: steel that gives way, a billboard that lands, planks that break. */
  noise(what: 'creak' | 'crash' | 'crack', k: number) {
    if (!this.ctx) return;
    if (what === 'creak') for (let i = 0; i < 3; i++) this.play('pipe', { gain: 0.35 * k, rate: 0.42 + 0.1 * i, delay: i * 0.33, top: 900 });
    else if (what === 'crash') {
      this.play('land', { gain: 1.2 * k, rate: 0.5 }); this.play('body', { gain: 1.1 * k, rate: 0.5 }); this.play('steel', { gain: 0.9 * k, rate: 0.55, top: 2600 }); this.play('pipe', { gain: 0.6 * k, rate: 0.5, delay: 0.05, top: 1800 });
      this.play('land', { gain: 0.5 * k, rate: 0.6, delay: 0.24 }); this.play('grit', { gain: 0.7 * k, rate: 0.7, delay: 0.12 });
    } else for (let i = 0; i < 9; i++) { this.play('hand', { gain: (0.95 - i * 0.07) * k, rate: 0.5 + 0.4 * Math.random(), delay: i * 0.085 + 0.04 * Math.random(), pan: Math.random() * 0.8 - 0.4, top: 2600 }); if (i % 3 === 0) this.play('body', { gain: 0.5 * k, rate: 0.7, delay: i * 0.1 }); }
  }

  /** Big things in the forest: a trunk that breaks and falls, something heavy that lands, rocks on their way down, a hundred small wings. */
  wood(what: 'timber' | 'thud' | 'rumble' | 'bats', k: number, pan: number) {
    if (!this.ctx) return; const r = () => Math.random();
    if (what === 'timber') { for (let i = 0; i < 12; i++) this.play('hand', { gain: (0.35 + 0.65 * r()) * k, rate: 0.38 + 0.5 * r(), delay: 0.1 * i + 0.09 * r() + (i > 7 ? 0.5 : 0), pan: pan * (1 - i / 14), top: 1900 + 1400 * r() }); this.play('debris', { gain: 0.5 * k, rate: 0.45, pan, top: 1500 }); this.play('whoosh', { gain: 0.7 * k, rate: 0.42, delay: 1.1, pan: pan * 0.5, top: 1600 }); }
    else if (what === 'thud') { this.play('thunder', { gain: 0.75 * k, rate: 1.7, top: 700, length: 1.6 }); this.play('land', { gain: 1.2 * k, rate: 0.42, pan }); this.play('body', { gain: 1.1 * k, rate: 0.45, pan }); this.play('debris', { gain: 0.55 * k, rate: 0.6, delay: 0.05, pan, top: 2600 }); for (let i = 0; i < 5; i++) this.play('hand', { gain: 0.5 * k * r(), rate: 0.5 + 0.5 * r(), delay: 0.12 + 0.35 * r(), pan: r() - 0.5, top: 2600 }); }
    else if (what === 'rumble') { this.play('thunder', { gain: 0.5 * k, rate: 1.25, top: 520, length: 3, pan }); for (let i = 0; i < 7; i++) this.play('land', { gain: (0.25 + 0.4 * r()) * k, rate: 0.4 + 0.2 * r(), delay: 0.22 * i + 0.15 * r(), pan: pan * (1 - i / 9), top: 1200 }); this.play('debris', { gain: 0.4 * k, rate: 0.55, delay: 0.3, pan, top: 1800 }); }
    else for (let i = 0; i < 16; i++) this.play('flap', { gain: 0.16 + 0.22 * r(), rate: 2.1 + 1.1 * r(), delay: 0.07 * i + 0.06 * r(), pan: 1.4 * r() - 0.7 });
  }

  /** What the guard behind does. `near` 0 to 1; `side` is where he is, -1 left to 1 right. */
  guard(what: 'step' | 'land' | 'hey' | 'stop' | 'leap', near: number, side: number) {
    if (!this.ctx || near < 0.05) return;
    const top = 1500 + 5000 * near, pan = side * 0.7;
    if (what === 'step') { this.play('step', { gain: 0.42 * near * near, rate: 0.86, pan, top }); this.play('steel', { gain: 0.1 * near * near, rate: 1.5, pan, top: 2800, length: 0.12 }); }
    else if (what === 'land') { this.play('land', { gain: 0.4 * near, rate: 0.9, pan, top }); this.play('steel', { gain: 0.22 * near, rate: 0.9, pan, delay: 0.02, top: 2600 }); }
    else if (what === 'leap') this.play('whoosh', { gain: 0.25 * near, rate: 1.5, pan, length: 0.7 });
    else this.play(what, { gain: 0.45 + 0.75 * near, pan, top: 2500 + 6000 * near });
  }

  /** A foot in water or mud. */
  splash(k: number, mud: boolean) {
    if (!this.ctx) return;
    if (mud) this.play('mud', { gain: 0.6 * k });
    else { this.play('puddle', { gain: 0.65 * k }); if (k > 0.4) this.play('splash', { gain: 0.6 * k }); }
  }
  /** `loud` 0 to 1: how near the lightning was. Far thunder has lost its high tones. */
  thunder(delay: number, loud: number) { if (this.ctx) this.play('thunder', { gain: 0.28 + 0.55 * loud, delay, rate: 0.82 + 0.22 * loud, top: 500 + 2600 * loud * loud, length: 12, pan: Math.random() - 0.5 }); }

  /** Pigeons take off: many soft beats that grow quiet. */
  flock() { if (this.ctx) for (let i = 0; i < 26; i++) this.play('wings', { gain: 0.42 * (1 - i / 28), rate: 2.4 + Math.random(), delay: 0.03 + i * 0.052 + 0.03 * Math.random(), pan: Math.random() * 1.6 - 0.8, length: 0.2 }); }

  /** One of the recorded breaths, softly. Breathing in is higher and thinner than breathing out. */
  private breathe(inward: boolean, volume: number) {
    if (!this.breath) return;
    const ctx = this.ctx!, t = ctx.currentTime, long = 0.62;
    this.slice = (this.slice + 1 + Math.floor(Math.random() * 2)) % 3;
    const src = new AudioBufferSourceNode(ctx, { buffer: this.breath, playbackRate: (inward ? 1.22 : 0.94) * (0.95 + 0.1 * Math.random()) });
    const tone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: inward ? 3400 : 2300, Q: 0.3 }), thin = new BiquadFilterNode(ctx, { type: 'highpass', frequency: inward ? 420 : 200 }), gain = new GainNode(ctx, { gain: 0 });
    gain.gain.linearRampToValueAtTime(volume, t + 0.12);
    gain.gain.linearRampToValueAtTime(0, t + long);
    src.connect(tone).connect(thin).connect(gain).connect(this.muffle);
    src.start(t, this.slice, long);
    this.lung = 0;
  }

  private heart() {
    const ctx = this.ctx!, t = ctx.currentTime;
    for (const [d, v] of [[0, 0.3], [0.17, 0.2]]) {
      const osc = new OscillatorNode(ctx, { frequency: 56 }), gain = new GainNode(ctx, { gain: 0 });
      gain.gain.setValueAtTime(0, t + d); gain.gain.linearRampToValueAtTime(v, t + d + 0.02); gain.gain.exponentialRampToValueAtTime(0.0005, t + d + 0.2);
      osc.connect(gain).connect(this.master); osc.start(t + d); osc.stop(t + d + 0.22);
    }
  }

  /** What is left of the nitro burns off in the exhaust. */
  bang() { const k = this.outside ? 1 : 0.6; this.play('land', { gain: 0.75 * k, rate: 2.1 + 0.7 * Math.random(), length: 0.16 }); this.play('crash', { gain: 0.22 * k, rate: 1.9 + 0.5 * Math.random(), length: 0.09 }); }
  private bikeEvent(e: Extract<SimEvent, { type: 'bike' }>) {
    const rnd = Math.random, k = Math.min(1.2, e.k);
    switch (e.what) {
      case 'on': this.play('hand', { gain: 0.45 }); this.play('body', { gain: 0.4, rate: 0.9, delay: 0.55 }); break;
      case 'kick': this.play('latch', { gain: 0.6, rate: 0.8 }); this.play('land', { gain: 0.35, rate: 1.7, length: 0.14, delay: 0.08 }); break;
      case 'air': this.play('whoosh', { gain: 0.3 + 0.2 * Math.min(1, e.k / 2), rate: 0.85 }); break;
      case 'trick': this.play('whoosh', { gain: 0.6, rate: 1.05 }); this.breathe(true, 0.2); break;
      case 'land': this.play('land', { gain: 0.35 + 0.7 * k, rate: 0.72 }); this.play('grit', { gain: 0.3 + 0.35 * k, delay: 0.02 }); if (k > 0.5) { this.play('steel', { gain: 0.16 * k, rate: 0.75, top: 1500 }); this.breathe(false, 0.2); } break;
      case 'bump': this.play('land', { gain: 0.5 + 0.4 * k, rate: 0.85 }); this.play('steel', { gain: 0.2 * k, rate: 1, top: 2200 }); break;
      case 'mud': this.play('mud', { gain: 0.6 * k }); this.play('mud', { gain: 0.45 * k, rate: 0.8, delay: 0.12, pan: 0.3 }); break;
      case 'splash': this.play('splash', { gain: 0.8 * k, rate: 0.85 }); this.play('puddle', { gain: 0.6 * k, rate: 0.8, delay: 0.04 }); break;
      case 'near': this.play('whoosh', { gain: 0.6, rate: 1.5, length: 0.8, pan: Math.sign(e.x) * 0.5 }); break;
      case 'hop': this.play('body', { gain: 0.35, rate: 1.1 }); break;
      case 'brush': for (let i = 0; i < 3; i++) this.play('grit', { gain: 0.24, rate: 1.4 + 0.5 * rnd(), delay: 0.05 * i, pan: rnd() - 0.5 }); break;
      case 'spill': this.play('crash', { gain: 0.8, rate: 0.8, top: 5000 }); this.play('land', { gain: 1.1, rate: 0.62 }); this.play('steel', { gain: 0.4, rate: 0.8, delay: 0.2 }); this.play('grit', { gain: 0.8, delay: 0.3 }); this.play('body', { gain: 1, rate: 0.8, delay: 0.5 }); break;
      case 'clatter': this.play('crash', { gain: 0.42 * k, rate: 0.95 + 0.3 * rnd(), top: 4200 }); this.play('land', { gain: 0.6 * k, rate: 0.7 }); this.play('steel', { gain: 0.25 * k, rate: 0.7 + 0.5 * rnd(), delay: 0.04 }); this.play('grit', { gain: 0.4 * k, delay: 0.05 }); break;
      case 'stop': this.play('grit', { gain: 0.6, rate: 0.8 }); this.play('grit', { gain: 0.45, rate: 0.7, delay: 0.3 }); break;
      case 'off': this.play('body', { gain: 0.4 }); this.play('hand', { gain: 0.3, delay: 0.2 }); break;
    }
  }
  private carEvent(e: Extract<SimEvent, { type: 'car' }>) {
    const rnd = Math.random;
    switch (e.what) {
      case 'open': this.play('hand', { gain: 0.4 }); this.play('latch', { gain: 0.9, delay: 0.06 }); this.play('whoosh', { gain: 0.22, rate: 1.3, delay: 0.12, length: 0.7 }); break;
      case 'sit': this.play('body', { gain: 0.6, rate: 0.85 }); break;
      case 'shut': this.play('door', { gain: 0.95 }); break;
      case 'start': this.play('button', { gain: 0.9 }); break;
      case 'nitro': this.play('whoosh', { gain: 0.9, rate: 0.75, length: 1.4 }); this.play('land', { gain: 0.5, rate: 0.6 }); break;
      case 'near': this.play('whoosh', { gain: 0.85, rate: 1.5, length: 0.9 }); break;
      case 'air': this.play('whoosh', { gain: 0.35, rate: 0.8 }); break;
      case 'land': this.play('land', { gain: 0.5 + 0.7 * e.k, rate: 0.7 }); if (e.k > 0.5) { this.play('crash', { gain: 0.35 * e.k, rate: 0.8, top: 1600 }); this.play('grit', { gain: 0.6, delay: 0.03 }); } break;
      case 'hit': { const k = Math.min(1.2, e.k / 9); if (k > 0.55) this.play('wreck', { gain: 0.45 + 0.35 * k, rate: 1.12 - 0.12 * k, top: 6500 }); else this.play('crash', { gain: 0.35 + 0.7 * k, rate: 0.85 - 0.25 * k }); this.play('land', { gain: 0.5 + 0.5 * k, rate: 0.65 }); if (k > 0.45) { this.play('debris', { gain: 0.8 * k, delay: 0.12 + 0.1 * rnd() }); } break; }
      case 'scrape': this.play('grit', { gain: 0.25 + 0.3 * e.k, rate: 1.2 + 0.5 * rnd() }); if (rnd() < 0.3) this.play('steel', { gain: 0.25 * e.k, rate: 1.4 }); break;
      case 'barrel': this.play('crash', { gain: 0.3, rate: 1.35, top: 2600 }); this.play('debris', { gain: 0.4, delay: 0.1 }); break;
      case 'glass': this.play('pane', { gain: 1.1, rate: 0.92 }); this.play('shards', { gain: 0.5, delay: 0.1 }); this.play('shards', { gain: 0.6, delay: 0.45, pan: 0.4 }); this.play('land', { gain: 0.7, rate: 0.8 }); break;
      case 'wreck': this.play('wreck', { gain: 1.25, rate: 0.9 }); for (let i = 0; i < 3; i++) this.play('debris', { gain: 0.5 - 0.12 * i, delay: 0.7 + 0.5 * i + 0.3 * rnd(), pan: rnd() - 0.5 }); break;
      case 'over': break;
    }
  }

  private wingEvent(e: SimEvent & { type: 'wing' }) {
    const side = Math.max(-0.6, Math.min(0.6, e.x / 12));
    switch (e.what) {
      case 'off': this.breathe(true, 0.2); this.play('whoosh', { gain: 0.5, rate: 0.75 }); break;
      case 'spread': this.play('fill', { gain: 0.95 }); break;
      case 'near': this.play('whoosh', { gain: 0.55 + 0.35 * Math.min(1, e.k), rate: 1.25, length: 0.9, pan: side }); this.play('land', { gain: 0.16, rate: 0.55, pan: side, top: 700 }); break;
      case 'lift': this.play('fill', { gain: 0.5, rate: 0.75, top: 1400 }); break;
      case 'flare': this.play('fill', { gain: 0.55, rate: 0.9 }); break;
      case 'chute': this.play('fill', { gain: 1.15, rate: 0.72 }); this.play('whoosh', { gain: 0.5, rate: 0.7, delay: 0.06 }); break;
      case 'hit': this.play('land', { gain: 1.2, rate: 0.62 }); this.play('body', { gain: 1, rate: 0.8 }); break;
      case 'down': this.play('fill', { gain: 0.3, rate: 1.2 }); break;
    }
  }

  /** `dt` is game time; `scale` is how slow time is running. */
  update(r: Runner, rush: number, scale: number, dt: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime, slow = Math.max(0, (1 - scale) / 0.7), to = (p: AudioParam, v: number, time: number) => p.setTargetAtTime(v, t, time);
    to(this.master.gain, settings.volume, 0.08);
    to(this.muffle.frequency, 15000 * 0.05 ** slow, 0.07);
    to(this.echo.gain, this.ground === 'room' ? 0.75 : Math.max(0.65 * this.hall, this.woods ? 0.1 + 0.6 * this.woods.cave * this.share : 0.2), 0.1);
    const air = r.mode === 'air' || r.mode === 'dead' ? 1 : r.mode === 'zip' || r.mode === 'swing' ? 0.5 : 0, speed = Math.min(1.6, Math.hypot(r.vs, r.vy) / 13), inside = this.ground === 'room' ? 0.25 : 1;
    if (this.wind) { to(this.wind.gain.gain, (0.12 + 0.5 * rush * rush + 0.55 * air * speed) * shared.gust.value * inside, 0.2); to(this.wind.tone.frequency, (350 + 1100 * speed) * (1 - 0.4 * slow), 0.2); }
    // Flying. Loudness grows with the square of the speed and the roar gets brighter, but never sharp: what hisses is left out. The ear that
    // leads into a turn hears more of it. A pull up presses, walls close by throw the sound back, and cloth that is not full beats loudest.
    const f = r.mode === 'fly' ? r.flight : null, q = f ? Math.min(1.5, (f.speed / 40) ** 2) : 0, close = f ? Math.max(0, 1 - f.gap / 7) : 0, press = f ? Math.max(0, Math.min(1.6, f.load - 1)) : 0;
    this.roar.forEach((x, i) => { const turn = f ? (i ? 1 : -1) * f.wish : 0; to(x.gain.gain, (0.1 * (f ? 1 : 0) + 0.52 * q) * (1 + 0.22 * turn) * (1 + 0.16 * press), 0.09); to(x.tone.frequency, (320 + 1250 * q + 850 * close + 260 * turn) * (1 - 0.6 * slow), 0.09); });
    if (this.flap) { to(this.flap.gain.gain, f ? Math.min(0.62, (0.16 + 0.34 * q) * (1.5 - 0.75 * f.full + 0.35 * press + 0.3 * Math.abs(f.wish) + 0.8 * f.chute)) * (f.time > 0.5 ? 1 : 0.2) : 0, 0.07); to(this.flap.src.playbackRate, (0.72 + 0.42 * q) * (1 - 0.45 * slow), 0.08); to(this.flap.tone.frequency, (900 + 1100 * q) * (1 - 0.6 * slow), 0.1); }
    if (f && this.wind) to(this.wind.gain.gain, 0.12 * shared.gust.value, 0.2);
    // The car. The engine is heard through the floor inside and with all its edges outside; between two of its loops both are heard.
    const d = r.mode === 'car' || r.cause === 'crash' ? r.drive : null, on = d && d.revs > 0.03 ? 1 : 0, rpm = Math.max(820, (d?.revs ?? 0) * 8300), low = [950, 1900, 3200, 4800, 6500, 8200], throttle = d ? Math.max(d.car.pull, 0.25) : 0;
    this.engine.forEach((x, i) => {
      const at = Math.log(rpm), here = Math.log(low[i]), side = at < here ? (i ? (here - at) / (here - Math.log(low[i - 1])) : 0) : i < 5 ? (at - here) / (Math.log(low[i + 1]) - here) : 0;
      to(x.gain.gain, on * Math.cos(Math.min(1, side) * Math.PI / 2) * (0.3 + 0.55 * throttle + 0.2 * (d?.burn ?? 0)) * (this.outside ? 1.1 : 0.85), 0.035); to(x.src.playbackRate, (rpm / low[i]) * (1 - 0.45 * slow), 0.03);
    });
    to(this.motor.frequency, (this.outside ? 6500 : 900 + 1500 * throttle + 700 * (d?.revs ?? 0)) * (1 - 0.55 * slow), 0.08);
    const drives = d ? Math.min(1.3, d.speed / 60) : 0, down = d && d.car.down ? 1 : 0, slip = d ? Math.max(...d.car.wheels.map((w) => (w.down ? w.slip : 0))) : 0;
    to(this.road.gain.gain, 0.5 * drives * down, 0.06); to(this.road.tone.frequency, 160 + 420 * drives, 0.1);
    to(this.jet.gain.gain, 0.55 * (d?.burn ?? 0), 0.06); to(this.jet.tone.frequency, (900 + 1700 * (d?.burn ?? 0)) * (1 - 0.5 * slow), 0.08);
    // The rally bike: its motor, knobs that hum on the earth, mud that sucks at them, water that hisses off the wheels.
    const b = r.mode === 'bike' || r.cause === 'spill' ? r.moto : null; this.bike?.update(b, slow);
    if (b) { const v = Math.min(1.3, b.v / 24), mud = b.down ? b.track.mud(b.s) : 0, wet = b.down ? Math.min(1, b.track.water(b.s) * 4) : 0, on = b.down ? 1 : 0; to(this.road.gain.gain, on * v * (0.3 + 0.3 * mud + 0.1 * Math.abs(b.lean)), 0.05); to(this.road.tone.frequency, (230 + 420 * v) * (1 - 0.45 * mud) * (1 - 0.4 * slow), 0.08); to(this.jet.gain.gain, 0.5 * wet * v, 0.05); to(this.jet.tone.frequency, 1500 + 1500 * v, 0.08); if (this.wind) { to(this.wind.gain.gain, (0.06 + 0.42 * v * v) * (0.8 + 0.4 * shared.gust.value), 0.12); to(this.wind.tone.frequency, (300 + 850 * v) * (1 - 0.4 * slow), 0.12); } }
    if (this.squeal) to(this.squeal.gain.gain, down * (1 - 0.65 * this.rain) * Math.min(0.5, Math.max(0, (slip - 3.2) / 12)), 0.05);
    // The wind presses on the windows; every gust is heard, and the open door lets it in.
    if (d && this.wind) { to(this.wind.gain.gain, (0.05 + 0.3 * drives * drives + 0.035 * Math.abs(d.gale) * drives + 0.25 * d.door) * (0.8 + 0.4 * shared.gust.value), 0.12); to(this.wind.tone.frequency, (300 + 900 * drives + 40 * Math.abs(d.gale)) * (1 - 0.4 * slow), 0.12); }
    // The forest. Wind goes through the tops of the trees, birds are silent in the rain and at night, and then the crickets begin.
    const w = this.woods; if (w) this.grow(); const share = w ? this.share : 0; to(this.below.gain, 0.16 - 0.09 * share, 0.5);
    if (this.voices) {
      const v = this.voices, on2 = w ? share * (1 - 0.55 * Math.max(w.cave, this.hall)) : 0, bend = 1 - 0.5 * slow, set = (list: { gain: GainNode; tone: BiquadFilterNode }[], left: number, right: number, top: number) => list.forEach((x, i) => { to(x.gain.gain, i ? right : left, 0.3); to(x.tone.frequency, top * bend, 0.2); });
      const bird = 0.62 * on2 * (1 - (w?.dark ?? 1)) * (1 - 0.75 * this.rain), night = 0.75 * on2 * (w?.dark ?? 0) * (1 - this.rain), fall = share * (w?.fall ?? 0), river = share * (w?.river ?? 0), p = w?.pan ?? 0;
      set(v.birds, bird, bird, 8500); set(v.crickets, night, night, 6500); set(v.fall, 1.15 * fall * (1 - 0.45 * p), 1.15 * fall * (1 + 0.45 * p), 700 + 3600 * fall); set(v.river, 0.55 * river, 0.55 * river, 900 + 3600 * river);
      if (w && w.dark > 0.6 && t > this.callAt) { if (this.callAt) this.play('owl', { gain: 0.16 * (1 - this.rain), pan: Math.random() * 1.6 - 0.8, top: 1500, rate: 0.95 + 0.1 * Math.random() }); this.callAt = t + 14 + 22 * Math.random(); }
    }
    // On a ceiling the same rain is a dull drumming.
    if (this.shower) { to(this.shower.gain.gain, 0.36 * this.rain * (this.ground === 'room' ? 0.5 : 1), 0.25); to(this.shower.tone.frequency, (this.ground === 'room' ? 650 : 4200) * (1 - 0.6 * slow), 0.15); }
    to(this.scrape.gain.gain, r.mode === 'slide' ? (this.ground === 'metal' ? 0.32 : 0.42) * Math.min(1, speed) : 0, 0.05); to(this.scrape.tone.frequency, this.ground === 'metal' ? 1500 : 900, 0.05);
    to(this.whirr.gain.gain, r.mode === 'zip' && !r.zip?.heli ? 0.2 : 0, 0.06); to(this.whirr.tone.frequency, 300 + 700 * speed, 0.1);

    to(this.rumble.gain.gain, 0.85 * this.train ** 2, 0.2); to(this.rumble.tone.frequency, (130 + 170 * this.train) * (1 - 0.4 * slow), 0.2);
    to(this.chop.gain.gain, 1.1 * this.rotor ** 2, 0.15); to(this.chop.tone.frequency, (240 + 420 * this.rotor) * (1 - 0.4 * slow), 0.15);
    // Wheels over the joints of the rails: two and two.
    if (this.train > 0.3 && t > this.railAt) { this.railAt = t + 0.78 / Math.max(scale, 0.3); for (const d of [0, 0.13]) this.play('steel', { gain: 0.2 * this.train, rate: 0.5, delay: d, top: 700 }); }

    // Music opens up with speed and in the air, and draws back when time slows down.
    const open = r.mode === 'dead' ? 0 : Math.min(1, 0.25 + 0.55 * rush + (r.leaping ? 0.5 : f ? 0.25 : 0.2 * air));
    this.bright += (open - this.bright) * (1 - Math.exp(-dt * 0.9));
    to(this.score.tone.frequency, 500 * 16 ** (this.bright * (1 - 0.65 * slow)), 0.15);
    to(this.score.gain.gain, settings.music * settings.volume * 1.7 * (0.75 + 0.35 * this.bright) * (1 - 0.3 * slow), 0.25);

    // Only a tired runner is heard breathing, two steps in and two steps out; and nobody breathes during the big leap.
    this.effort += ((r.vs > 1 ? 0.2 + 0.55 * rush : 0.3) - this.effort) * Math.min(1, dt * 0.12);
    if (!this.held && r.mode !== 'dead') {
      this.lung += dt;
      if ((r.stride - this.strides >= 2 && this.lung > 0.5) || this.lung > 1.1) {
        this.strides = r.stride; this.lung = 0; this.inhaling = !this.inhaling;
        const tired = Math.max(0, (this.effort - 0.5) / 0.5);
        if (tired > 0.05) this.breathe(this.inhaling, 0.13 * tired);
      }
    }
    if (slow > 0.5 && t > this.beatAt) { this.beatAt = t + 0.8; this.heart(); }
  }
}
