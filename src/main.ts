import { gripPatterns, shared } from './game/surface';
import { asked as askedFor } from './game/query';
import { type Camera, type Material, type Object3D, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGPURenderer } from 'three/webgpu';
import { Adapt, Beat, budgetOf, slowestOf } from './game/adapt';
import { calmDown, stir } from './game/calm';
import { Clock, guess } from './game/clock';
import { Builder } from './game/build';
import { loadArt, type Art } from './game/assets';
import { Picture } from './game/picture';
import { Mirror } from './game/mirror';
import { HANG, Rear } from './car/rear';
import { Sound } from './game/audio';
import { Body } from './game/body';
import { Head, type View } from './game/camera';
import { GUARD, INTRO } from './extras';
import { CATCH, Guard } from './game/guard';
import { Nobody } from './game/nobody';
import { Controls } from './game/input';
import { Score } from './game/score';
import { learn, learned, reportDistance, saveSettings, settings } from './game/settings';
import { Coach } from './game/coach';
import { Board } from './game/board';
import { power } from './game/power';
import { levelOf, probe } from './game/probe';
import { Ui } from './game/ui';
import { Cinema } from './game/cinema';
import { World } from './game/world';
import { Seat } from './car/seat';
import { Bot } from './sim/bot';
import { Lesson, lessonsFor, TASKS } from './sim/lesson';
import { Course, type CourseOptions, type MapName } from './sim/course';
import { Runner } from './sim/runner';
import { readySky } from './game/air';
import { sky } from './game/weather';
import { TimeFlow } from './sim/timeflow';
import type { SimEvent } from './sim/types';

/** When the runner turns round and goes. */
const GO = 2.15;
/** A visit to one of the worlds in a run through both: seconds until its ride, and metres of running after it. */
const VISIT = { run: 24, after: 170 };
const NO_GPU = 'This game needs WebGPU. Please use the game window, or an up-to-date Chrome or Edge on a PC.';
type State = 'title' | 'play' | 'pause' | 'over' | 'film' | 'travel';

/** One run and everything that shows it. */
export class Game {
  readonly camera = new PerspectiveCamera(63, 16 / 9, 0.05, 6500);
  readonly scene = new Scene();
  readonly world: World;
  readonly head = new Head();
  readonly body: Body;
  readonly guard: Guard | Nobody;
  readonly seat: Seat;
  readonly mirror = new Mirror(); private rear = new Rear();
  readonly flow = new TimeFlow();
  /** 0 to 1: how much time stands still. */
  get slow() { return Math.min(1.25, (1 - this.flow.scale) / 0.7); }
  readonly sound = new Sound();
  score = new Score();
  /** Teaches the moves, while there is still something to learn. */
  lesson: Lesson | null = null;
  /** The moves the player knows; null: all of them. */
  known: string[] | null = null; onLearned: (known: Iterable<string>) => void = () => {};
  course!: Course;
  runner!: Runner;
  bot: Bot | null = null;
  onEvent: (e: SimEvent) => void = () => {};
  onSplash: (strength: number, mud: boolean) => void = () => {};
  /** Rain hits the glass. */
  onDrop: () => void = () => {};
  /** Straight through falling water. */
  onDrench: () => void = () => {}; private wired = false;
  /** Out of the rain: the glass before the eyes dries. */
  onDry: () => void = () => {};
  /** How the eyes travel, for the water on the glass: seconds and metres a second. */
  onTravel: (dt: number, x: number, y: number, z: number) => void = () => {};
  private was = { x: 0, y: 0, s: 0 };
  /** The origin has just jumped, so movement on the picture cannot be trusted once. */
  jumped = false;
  /** Metres when the run ended; falling on afterwards does not count. */
  distance = 0;
  private cut = true;
  readonly view: View = { x: 0, y: 0, s: 0, angle: 0 };

  constructor(readonly art: Art, private renderer: WebGPURenderer) {
    this.world = new World(this.scene, art, renderer);
    this.seat = this.head.seat = new Seat(this.world.show, art.wheel, art.door); this.world.show.onPop = () => this.sound.bang();
    this.body = new Body(this.scene, art, this.seat);
    this.guard = GUARD ? new Guard(this.scene, art) : new Nobody();
    this.guard.onSound = (what, near, side) => this.sound.guard(what, near, side);
    this.world.areas.onFlock = () => this.sound.flock();
    this.world.stunts.onNoise = (what, k) => { this.sound.noise(what, k); if (what !== 'creak') this.head.jolt(what === 'crash' ? 0.75 : 0.3); if (what === 'crash') this.flow.scene('glass', 0.6); };
    this.world.weather.onThunder = (delay, loud) => this.sound.thunder(delay, loud);
    this.world.water.onSplash = (k, mud) => { this.sound.splash(k, mud); this.onSplash(k, mud); };
  }

  /** Checks can ask for certain areas only. */
  only: string[] | undefined; dirt: CourseOptions['dirt'];

  /** Seconds since the opening began, or -1. While it lasts the runner stands and looks back. */
  opening = -1;
  /** The guard calls and starts to run; only then the runner turns round and goes. `from` leaves out the first seconds. */
  open(from = 0) {
    this.opening = from; this.runner.vs = 0; this.head.startBack(); this.guard.open(this.runner, 5.6, from); this.world.back = true;
  }

  /** From a standing start, eyes ahead. */
  go() { this.runner.vs = 0.6; }

  /** Straight out of the film: both are already running, the guard calls, and the runner looks back once. */
  follow() { this.running = 1.75; this.runner.vs = this.runner.cruise; this.head.startRun(this.runner.cruise); this.guard.follow(this.runner); }
  private running = 0; private rode = false;
  /** Checks let him catch the one who plays by itself, too. */
  catching = false;

  /** How dark it is before the eyes, 0 to 1: his hand closes over them. */
  get dark() { const r = this.runner; if (r.cause === 'caught') return Math.max(0, Math.min(1, (r.modeTime - CATCH.dark) / 0.3)); if (r.cause !== 'hit') return 0;
    // The blow makes it black for a blink. Where nobody can come up from behind it stays black.
    return Math.max(r.modeTime < 0.09 ? r.modeTime * 7.5 : 0, this.guard.comes ? 0 : Math.min(1, Math.max(0, r.modeTime - (r.smashed ? 0.62 : 0.45)) / 0.5)); }

  /** A run through both worlds: how many it has seen, the one that comes next, and where the one went over into the other. */
  tour = false; tours = false; hop: number | undefined; visits = 0; private next: Course | null = null; private seed = 1;
  /** The rides take turns, so that every visit brings another one. */
  private visit(map: MapName, n: number, time: number): CourseOptions {
    const flies = ((n >> 1) + (map === 'forest' ? this.seed % 2 : 0)) % 2 === 1, at = time + VISIT.run, never = Infinity;
    return { map, stay: this.hop, visit: VISIT.after, drive: flies ? never : at, fly: flies ? at : never };
  }
  /** The other world is made ready behind the scenes, and just inside the passage the run goes over into it. */
  private pass() {
    const { exit } = this.course, r = this.runner; if (!exit || !this.tour) return;
    // One thing in one picture: the new course now, its land from the next picture on.
    if (!this.next) { const map = this.course.map === 'city' ? 'forest' : 'city'; const T0 = performance.now(); this.next = new Course(this.seed + 7919 * (this.visits + 1), { ...this.visit(map, this.visits + 1, r.time + (exit.s - r.s) / Math.max(8, r.vs)), from: { s: exit.s, y: exit.y, time: r.time } }); console.info(`T course ${performance.now() - T0}`); return; }
    this.world.prepare(this.next, exit.turn);
    if (r.s < exit.turn || r.mode === 'dead') return;
    this.visits++; this.course = this.next; this.next = null; r.cross(this.course); this.lesson?.enter(this.course); if (this.bot) this.bot = new Bot(this.course); this.world.cross(this.course.map, exit.y);
  }

  private told = -1;
  /** What is heard while the town turns into forest or the forest into town: both worlds at once, and stone and wood that move. */
  private passing(s: number) {
    const { passage, forest, map } = this.world, share = passage ? passage.blend : map === 'forest' ? 1 : 0, u = passage ? passage.way(this.course, s) : -1; this.sound.share = share; this.sound.woods = forest && share > 0.01 ? forest.heard : null;
    this.sound.hall = passage ? passage.inside(this.course, s) : 0; if (u < 0) { this.told = -1; return; }
    const step = Math.floor(u / 6.5); if (step === this.told) return; this.told = step; const side = step % 2 ? 0.6 : -0.6;
    if (step > 9) return; this.sound.wood(step % 3 === 1 ? 'timber' : 'rumble', step % 3 === 1 ? 0.3 : 0.36, side); this.sound.play('leaves', { gain: 0.4, rate: 0.7, pan: -side });
    // Where it opens, time slows down for a moment.
    if (step === 6) this.flow.scene('blend', 1.5);
  }

  begin(seed: number, automatic: boolean, tour = false) {
    tour ||= this.tours; this.tour = tour; this.visits = 0; this.next = null; this.seed = seed;
    const known = automatic ? null : this.known, school = known ? lessonsFor(this.world.map, new Set(known)) : undefined;
    this.course = new Course(seed, tour ? { ...this.visit(this.world.map, 0, 0), only: this.only, school } : { only: this.only, school, dirt: this.dirt, map: this.world.map, drive: automatic && this.world.map === 'city' ? 13 : undefined }); this.seat.tour = automatic;
    this.runner = new Runner(this.course);
    this.bot = automatic ? new Bot(this.course) : null;
    this.lesson = known ? new Lesson(this.course, known) : null; if (this.lesson?.over) this.lesson = null; const { lesson } = this; if (lesson) lesson.onLearned = () => this.onLearned(lesson.known);
    this.score = new Score();
    this.flow.reset();
    this.world.reset();
    this.head.reset(); this.seat.reset();
    this.guard.reset(); this.opening = -1; this.running = 0;
    this.distance = 0;
    this.cut = true;
  }

  /** Nothing moves any more, but the picture is still drawn. */
  still() { this.jumped = false; this.world.look(this.camera, 0, true); }

  /** The mirrored world in the water, drawn before the picture itself. */
  reflect(dt: number, always = false) { if (this.world.map === 'forest') return; this.mirror.draw(this.renderer, this.scene, this.camera, this.course, this.view.s, this.view.y, this.world.originS, dt, always); const { seat, world: { show } } = this; if (always || (seat.active && seat.shot !== 'rear')) this.rear.draw(this.renderer, this.scene, show.spot(this.hung, HANG.x, HANG.y, HANG.z), show.body.quaternion, always); else this.rear.rest(); }
  private hung = new Vector3();

  /** Moves everything on by one picture. */
  frame(dt: number, controls: Controls) {
    const { runner: r, flow, view } = this; let course = this.course;
    const { lesson } = this; flow.enabled = settings.slowMotion && !lesson?.school;
    if (this.opening >= 0) {
      this.opening += dt;
      // Who presses jump or up wants to run at once.
      if (controls.input.jump || controls.read().up) this.opening = Math.max(this.opening, GO);
      if (this.opening >= GO) { this.opening = -1; r.vs = 0.6; } else controls.used();
    }
    controls.driving = r.mode === 'car' || r.mode === 'fly' || r.mode === 'bike';
    const pace = lesson && this.opening < 0 ? lesson.look(r, controls.read(), Math.min(dt, 0.1), controls) : 1;
    for (let n = this.opening >= 0 ? 0 : flow.advance(dt, pace); n > 0; n--) {
      course.update(r.s, r.time);
      const keys = this.bot ? this.bot.play(r) : lesson ? lesson.step(r, controls.read()) : controls.read(); if (!keys) { flow.hold(); break; }
      r.step(keys);
      controls.used();
    }
    for (const e of r.events) this.react(e);
    r.events.length = 0; this.pass(); course = this.course;
    if (flow.scale < 0.95 && r.mode === 'air' && r.vy < 0 && r.predictLanding().time < 0.16) flow.release();

    const k = flow.blend, game = Math.min(dt, 0.1) * flow.scale;
    view.x = r.px + (r.x - r.px) * k;
    view.y = r.py + (r.y - r.py) * k;
    view.s = r.ps + (r.s - r.ps) * k;
    view.angle = r.pangle + (r.angle - r.pangle) * k;
    const before = this.world.originS, head = this.head, caught = r.cause === 'caught';
    if (this.running > 0) this.running -= dt;
    head.wantsBack = this.opening >= 0 || (this.running > 0 && this.running < 1.6) || controls.back || (caught && r.modeTime > 0.34); head.chaser.x = this.guard.x - view.x; head.chaser.behind = view.s - this.guard.s; head.chaser.up = this.guard.y - view.y + (caught ? 0.47 : 0);
    this.world.back = head.wantsBack || head.over > 0.02;
    this.world.update(course, view.s, view.y, game); this.world.show.update(course, r, this.world.originS, k, game); this.seat.back = controls.back;
    const saddle = (this.head.saddle = this.body.saddle = this.world.map === 'forest' ? this.world.forest!.saddle : null); this.world.forest?.ride(course, r, this.world.originS, game); if (r.mode === 'bike' && r.moto && r.dirt) this.world.water.bike(r.moto, r.dirt.y0, r.dirt.s0, this.world.originS, game);
    this.head.update(this.camera, r, view, this.world.originS, game, dt, controls.lookX, controls.lookY);
    controls.lookX = controls.lookY = 0;
    if (this.seat.cut || saddle?.cut) this.cut = true;
    this.jumped = this.cut || this.world.originS !== before;
    this.world.play(course, r, view, game);
    this.world.look(this.camera, this.world.originS - before, this.cut, game);
    this.cut = false;
    if (caught || this.guard.canGrab(r)) {
      // Where his hands have to go: the left shoulder, and later the eyes.
      const { eye } = this.head, p = this.camera.position, o = this.world.originS;
      this.guard.shoulder.set(eye.x - view.x - 0.19, eye.y - view.y - 0.19, o - eye.z - view.s - 0.05); this.guard.eyes.set(p.x - view.x + 0.03, p.y - view.y - 0.07, o - p.z - view.s - 0.15);
      if (!caught && (!this.bot || this.catching)) { r.caught(); this.guard.grab(); }
    }
    if (r.cause === 'hit' && this.guard.arrived) { r.caught(); this.guard.seize(r); }
    // He is left behind when the car goes, and has to find the runner again afterwards.
    const rides = (this.seat.active && r.drive!.clock > 3) || r.mode === 'fly' || !!saddle?.active; if (rides) { this.guard.visible = false; this.rode = true; } else if (this.rode) { this.rode = false; this.guard.reset(); }
    if (!rides) this.guard.update(r, view, this.world.originS, this.opening >= 0 ? Math.min(dt, 0.1) : game, head.over);
    this.body.visible = !this.seat.active || this.seat.within; this.body.update(r, view, this.head, this.world.originS, game);
    this.world.water.update(r, this.world.originS, game);
    // Now and then a raindrop hits the glass in front of the eyes, more often when running into it.
    if (this.seat.active) { this.world.water.sheltered = true; if (this.seat.drive!.clock > 1.4) this.onDry(); } shared.cab.value += ((this.seat.within ? 1 : 0) - shared.cab.value) * 0.08; this.world.rain.cabin.value = this.seat.within && this.seat.drive!.clock > 1.2 ? 1 : 0;
    const rain = this.world.water.sheltered ? 0 : sky.rain.value;
    for (let hits = rain * game * (4 + 8 * this.head.rush); hits > 0; hits--) if (Math.random() < hits) this.onDrop();
    const w = this.was; if (game > 0 && !this.seat.active) this.onTravel(game, (view.x - w.x) / game, (view.y - w.y) / game, -(view.s - w.s) / game);
    w.x = view.x; w.y = view.y; w.s = view.s;
    this.sound.rain = sky.rain.value; const woods = this.world.map === 'forest' ? this.world.forest! : null; this.passing(view.s);
    if (woods && !this.wired) { this.wired = true; woods.onDrench = () => { this.sound.drench(); this.onDrench(); this.flow.scene('water', 1.05); };
      woods.moments.onNoise = (what, k, pan) => { this.sound.wood(what, k, pan); if (what === 'thud') this.head.jolt(0.6 * k); else if (what === 'rumble') this.head.jolt(0.22); }; woods.moments.onScene = (what) => this.flow.scene(what, what === 'bats' ? 1 : 1.2); woods.moments.onStrike = () => this.world.weather.strike(); woods.life.onCall = (pan, near) => this.sound.call(pan, near); }
    this.sound.ground = this.world.ground; this.sound.train = this.world.stunts.loud(view.s); this.sound.rotor = this.world.stunts.rotor;
    this.sound.outside = this.seat.show.out; this.sound.update(r, this.head.rush, flow.scale, game);
  }

  private react(e: SimEvent) {
    this.world.water.event(e, this.runner, this.world.originS);
    this.world.areas.event(e, this.runner, this.world.originS);
    this.world.stunts.event(e, this.world.originS);
    this.head.event(e); this.seat.event(e, this.runner); this.world.forest?.saddle.event(e); this.world.show.event(e, this.runner);
    this.sound.event(e, this.runner.vs);
    if (e.type !== 'car' || e.what !== 'air' || (this.runner.drive && this.runner.drive.road.open(this.runner.drive.s + 12))) this.score.add(e);
    // Every mistake lets him come closer, every good move shakes him off a little.
    if (e.type === 'stumble') this.guard.press(0.58); else if (e.type === 'slip') this.guard.press(0.35); else if (e.type === 'land' && e.heavy) this.guard.press(0.4); else if (e.type === 'flip' || (e.type === 'jump' && e.kind === 'leap')) this.guard.press(-0.12);
    if (e.type === 'dead' && !this.distance) this.distance = this.runner.s;
    if (e.type === 'dead' && e.cause === 'hit') { this.guard.corner(this.runner); this.flow.release(); this.flow.slowDown('stunt', 0.55, 0.22); }
    // Slow scenes come by chance, so that they stay special.
    if (e.type === 'jump' && e.kind === 'leap') this.flow.scene('leap', 1.1);
    else if (e.type === 'jump' && e.kind === 'dive') this.flow.scene('dive', 0.6);
    else if (e.type === 'flip') this.flow.scene(e.big ? 'bigFlip' : 'flip', e.big ? 1 : 0.7);
    else if (e.type === 'land' && e.roll) this.flow.scene('roll', 0.8);
    else if (e.type === 'swing' || e.type === 'wall' || e.type === 'vault' || e.type === 'slide' || e.type === 'zip' || e.type === 'rope') this.flow.scene(e.type, 0.65);
    if (e.type === 'glass') this.flow.scene('glass', 1.2);
    if (e.type === 'train' || e.type === 'plank' || e.type === 'heli' || e.type === 'slab') this.flow.scene('leap', 0.8);
    if (e.type === 'near') this.flow.slowDown('near', 0.5);
    if (e.type === 'wing') { if (e.what === 'spread') this.flow.scene('leap', 0.8); else if (e.what === 'near') this.flow.slowDown('near', 0.45, 0.42); else if (e.what === 'chute' || e.what === 'hit') this.flow.release(); }
    if (e.type === 'bike') {
      if (e.what === 'air' && e.k > 1.05) this.flow.drive('air'); else if (e.what === 'land' || e.what === 'bump') this.flow.release(); else if (e.what === 'near') this.flow.drive('near'); else if (e.what === 'spill') this.flow.drive('wreck'); else if (e.what === 'splash') this.flow.scene('water', 0.8);
      const z = this.world.originS - e.s; if (e.what === 'land' && e.k > 0.25) { this.world.water.burst(e.x, e.y + 0.05, z - 0.5, Math.min(1, e.k), this.runner.vs); this.world.stunts.puff(e.x, e.y + 0.1, z - 1.2, 0.5, 0.9); }
      if (e.what === 'clatter') { this.world.water.burst(e.x, e.y + 0.05, z, Math.min(1, e.k), 3); if (e.k > 0.45) this.world.stunts.puff(e.x, e.y + 0.1, z, 0.6, 0.8); } if (e.what === 'bump' && this.runner.mode === 'dead') { this.world.water.burst(e.x, e.y - 0.2, z - 0.5, Math.min(1, e.k), 5); this.onSplash(0.35, true); }
      if (e.what === 'mud') this.onSplash(0.4 * Math.min(1, e.k), true); else if (e.what === 'splash') this.onSplash(0.55 * Math.min(1, e.k), false); else if (e.what === 'spill') { this.onSplash(0.5, true); this.world.stunts.puff(e.x, e.y + 0.2, z - 1.5, 0.8, 1.4); }
    }
    if (e.type === 'car' && this.runner.drive) {
      const d = this.runner.drive;
      if (e.what === 'air') { if (d.road.open(d.s + 12)) this.flow.drive('air'); } else if (e.what === 'land') this.flow.release();
      else if (e.what === 'glass' || e.what === 'wreck' || e.what === 'near') this.flow.drive(e.what); else if (e.what === 'hit' && e.k > 6) this.flow.drive('hit');
    }
    this.onEvent(e);
  }
}

async function main() {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const board = new Board(); void board.send();
  const ui = new Ui(board);
  const query = askedFor(location.search);
  const missing = (e: unknown) => ui.message('A game file is missing', window.shell ? `The file "${(e as Error).message}" is missing or damaged. Please copy the whole game folder again.` : `The file "${(e as Error).message}" did not arrive. Check the connection and try again.`, window.shell ? undefined : ['reload', 'Try again']);
  if (!window.shell && matchMedia('(hover: none) and (pointer: coarse)').matches) { ui.message('Made for a keyboard', 'VOIDRUSH is played on a computer, with Chrome or Edge. Open this page there.'); return; }
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) { ui.message('No WebGPU', NO_GPU); return; }

  const renderer = new WebGPURenderer({
    canvas, antialias: false, powerPreference: 'high-performance',
    // The surfaces read more pictures at once than the default allows.
    requiredLimits: { maxSampledTexturesPerShaderStage: Math.min(32, adapter.limits.maxSampledTexturesPerShaderStage) },
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  await renderer.init(); if (!query.has('restless')) calmDown(renderer);

  // &level=<1 to 3>: checks of the smaller levels.
  const { vendor, architecture } = adapter.info ?? { vendor: '', architecture: '' }, card = `${vendor}${architecture}`.replace(/\W/g, '').slice(0, 16) || 'unknown', only = query.get('level') ?? (query.size && !query.has('trace') ? '3' : null);
  // A card that cannot be timed while playing is tested every time. A test that fails says nothing.
  const { device: chip } = renderer.backend as unknown as { device: GPUDevice }, clocked = chip.features.has('timestamp-query'); let tested = 0;
  if (!only && settings.graphics === 'auto' && (query.has('probe') || !clocked || !power.knows(card))) { tested = await probe(chip).catch(() => 0); if (tested > 0.1) power.meet(card, levelOf(tested)); }
  const level = power.start(only); gripPatterns();
  const cinema = new Cinema(), films = !query.size || query.has('cinema'), builder = new Builder(renderer);
  let art: Art;
  ui.loading(0);
  try {
    // While the files are on their way, the slowest programs are built already.
    const light = readySky(renderer, builder); art = await loadArt((part) => ui.loading(part * 0.7)); if (films) void cinema.prepare('film/open.mp4').catch(() => {}); await light;
  } catch (e) {
    missing(e);
    return;
  }
  const game = new Game(art, renderer), controls = new Controls(canvas);
  const picture = new Picture(renderer, game.scene, game.camera, new Set([...(query.get('without') ?? '').split(','), ...(level === 1 ? ['ao', 'rays', 'steps'] : [])]));
  game.onSplash = (k, mud) => picture.lens.splash(k, mud); game.onDrop = () => picture.lens.rain(); game.onDrench = () => picture.lens.drench();
  game.onDry = () => picture.lens.reset();
  game.onTravel = (dt, x, y, z) => { if (Math.abs(z) < 60) picture.lens.move(dt, game.camera, x, y, z); };
  // The size that fitted last time is where the next start begins.
  const adapt = new Adapt(query.size && !query.has('trace') ? undefined : settings.scale), beat = new Beat().listen(); if (!adapt.highest) picture.setScale(adapt.scale);
  const coach = new Coach(); game.known = learned(); game.onLearned = (known) => learn(game.known = [...known]);
  let state: State = 'title';
  // &weather=<name>: only this one; &weather=auto,<seconds>: so long after morning.
  const [asked, since] = (query.get('weather') ?? (query.size ? 'evening' : settings.weather)).split(',');
  game.world.weather.choose(asked, true);
  const fit = () => {
    // The budget is for 1080p at most, so bigger screens are drawn at that size and scaled up.
    renderer.setPixelRatio(Math.min(devicePixelRatio, power.lines / innerHeight));
    renderer.setSize(innerWidth, innerHeight, false);
    game.camera.aspect = innerWidth / innerHeight;
    game.world.air.viewChanged(); stir();
  };
  // A paused game draws nothing by itself, and a new size clears the picture.
  addEventListener('resize', () => { fit(); if (state === 'pause') { game.still(); picture.render(1 / 60, 0, true); } });
  fit();

  const place = (query.get('map') ?? (query.size ? 'city' : settings.map)) === 'forest' ? 'forest' as const : 'city' as const;
  try { await game.world.enter(place, (part) => ui.loading(0.7 + 0.05 * part)); } catch (e) { missing(e); return; }
  game.world.weather.choose(asked, true);
  game.begin(Number(query.get('seed') ?? 4), true);
  game.frame(0, controls);
  ui.loading(0.75);
  const device = (renderer.backend as unknown as { device: GPUDevice }).device, made = new Set<string>(), reached = new Map<MapName, number>();
  /** The film ends, and what is made ready behind it has to make room for the menu; it goes on from there when it is needed. */
  let leave = false, left = new Promise<void>(() => {}), behind = false;
  /** A few hidden seconds of play, so that nothing is left to prepare once the picture is shown. */
  const warm = async (from: number, seed: number) => {
    const map = game.world.map, first = reached.get(map) ?? 0, part = 1 - from; builder.start();
    ui.loading(from + part * 0.42, 6); await new Promise((go) => setTimeout(go, 40));
    for (let i = 0; i < 300; i++) {
      game.frame(1 / 60, controls);
      if (i > 6 && (i % 5 || i < first)) continue;
      if (i < 6) { game.world.look(game.camera, 0, true); game.world.showAll(game.scene); game.guard.showAll(); game.body.wings.showAll(); }
      picture.lens.update(game.camera.aspect);
      game.reflect(1 / 60, i < 30);
      picture.render(1 / 60, game.head.rush, game.jumped);
      // Half of the way is the programs of the first pictures, the other half the pictures after them.
      if (i < 30) await Promise.race([builder.ready((k) => { if (i === 0) ui.loading(from + part * (0.42 + 0.08 * k)); }), left]); await device.queue.onSubmittedWorkDone();
      if (i >= 6) ui.loading(from + part * (0.5 + 0.5 * (i / 300)));
      if (leave) { reached.set(map, i); builder.leave(); return; }
      // Behind the film nobody is in a hurry, but the film has to stay smooth.
      if (behind || i % 25 === 0) await new Promise((go) => setTimeout(go, behind ? 8 : 0));
    }
    await Promise.race([builder.stop(), left]); if (leave) { reached.set(map, 299); builder.leave(); return; }
    made.add(map); picture.lens.reset();
    game.begin(seed, true);
  };
  /** With both worlds there, the passage between them has to be drawn once in the town as well: its shadows are other programs there. */
  const join = async () => {
    if (made.has('both')) return; await game.world.enter('city', () => {}); game.begin(4, true); builder.start();
    for (let i = 0; i < 8; i++) { game.frame(1 / 60, controls); game.world.look(game.camera, 0, true); game.world.showAll(game.scene); game.reflect(1 / 60, true); picture.render(1 / 60, 0, true); await Promise.race([builder.ready(), left]); await device.queue.onSubmittedWorkDone(); if (leave) { builder.leave(); return; } }
    await builder.stop(); made.add('both'); picture.lens.reset(); game.begin(4, true);
  };
  await warm(0.75, Number(query.get('seed') ?? 4));
  game.world.weather.choose(asked, true);
  if (since) game.world.weather.skip(Number(since));
  game.begin(Number(query.get('seed') ?? 4), true);
  for (let i = 0; i < 4; i++) { game.frame(1 / 60, controls); picture.render(); await device.queue.onSubmittedWorkDone(); }
  // &tour: checks run through both worlds.
  if (query.has('tour')) { const other = place === 'city' ? 'forest' : 'city'; await game.world.enter(other, () => {}); game.begin(4, true); game.frame(0, controls); await warm(0.9, 4); await join(); await game.world.enter(place, () => {}); game.world.weather.choose(asked, true); game.tours = true; if (query.has('hop')) game.hop = Number(query.get('hop')); }
  const loaded = Math.round(performance.now());

  if (window.shell && (query.has('bench') || query.has('cost') || query.has('shots') || query.has('film') || query.has('hear') || query.has('studio') || query.has('reel'))) {
    ui.ready(); if (query.has('film') || query.has('shots')) ui.clear();
    const { check } = await import('./game/check');
    window.shell.report({ loaded, ...(await check(game, renderer, picture, controls, ui, query) as object) });
    return;
  }

  let night = films ? 1 : 0, opened = false, before: State = 'title', overFor = 0, last = performance.now(), lost = false;
  // A moment later, because the Escape press that continues the game would also release the mouse again.
  // It can be refused; the game works without it.
  // Browsers give the mouse only to somebody who has just clicked or pressed a key, and going to the whole screen uses that up. So it is asked
  // for first of all, before the whole screen and the loading, and now and then again; if it is still refused, the next click asks once more.
  let asking = 0;
  const grabMouse = (more = 5) => { clearTimeout(asking); asking = window.setTimeout(() => {
    if ((state !== 'play' && state !== 'travel') || document.pointerLockElement) return;
    Promise.resolve(canvas.requestPointerLock()).catch(() => { if (more) grabMouse(more - 1); });
  }, more === 5 ? 250 : 500); };
  addEventListener('pointerdown', () => { if (state === 'play' && !document.pointerLockElement) grabMouse(); });
  // In a browser the whole screen belongs to the game: Chrome shows pictures more evenly there. The .exe already has it.
  const wide = (mouse = true) => { if (mouse && !document.pointerLockElement) try { Promise.resolve(canvas.requestPointerLock()).catch(() => {}); } catch { /* It is asked for again. */ } if (!window.shell && !document.fullscreenElement) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); };
  /** The film of how it began. Everything for the run is made ready behind it, so that one goes over into the other. */
  const watch = async () => {
    if (state === 'film') return;
    state = 'film'; wide(false); ui.clear(); ui.bare(true); controls.clear(); game.sound.quiet();
    await cinema.play('film/film.mp4', settings.volume, () => {
      game.world.weather.choose('evening', true); game.begin((Math.random() * 2 ** 31) | 0, false); game.frame(0, controls); picture.lens.reset(); picture.render(1 / 60, 0, true);
    });
    settings.filmSeen = true; saveSettings(); ui.bare(false);
    game.sound.start(); controls.clear(); game.follow(); game.world.weather.choose(settings.weather === 'auto' ? 'auto' : settings.weather); opened = true;
    ui.newRun(); ui.clear(); last = performance.now(); state = 'play'; grabMouse();
  };
  /** Fetches a world and makes everything in it ready, once. */
  const ready = async (to: MapName) => {
    await game.world.enter(to, (part) => ui.loading(0.4 * part)); if (made.has(to)) return;
    game.world.weather.choose(settings.weather, true); game.begin(4, true); game.frame(0, controls); await warm(0.4, 4);
  };
  /** Both worlds and the passage between them. */
  const readyAll = async () => { for (const to of ['forest', 'city'] as const) if (!made.has(to)) { await ready(to); if (leave) return; } await join(); };
  /** What Start and Run again begin: a run through both worlds, or in the one that is shown. */
  let both = false;
  /** The first pictures of a run in the forest take longer, because everything near is planted anew. They pass in the dark. */
  const settle = async () => {
    state = 'travel'; night = 1; ui.dark(1);
    for (let i = 0; i < 3; i++) { game.frame(0, controls); picture.render(1 / 60, 0, true); await device.queue.onSubmittedWorkDone(); }
    picture.lens.reset(); controls.clear(); last = performance.now(); state = 'play'; grabMouse();
  };
  /** How far the runner has come, and for a run that is ended by hand: it counts like any other. */
  const far = () => { const r = game.runner; return Math.max(0, Math.floor(r.mode === 'dead' ? game.distance : r.s)); };
  const count = () => { if ((state === 'play' || state === 'pause') && far()) { reportDistance(far(), game.score.points); void board.send(); } };
  addEventListener('pagehide', (e) => { if (!e.persisted) count(); });
  const start = () => {
    if (INTRO && films && !settings.filmSeen) { void watch(); return; }
    if (state === 'title') night = 1;
    count();
    // The server believes a run only if it has heard when it began.
    board.begin();
    wide();
    game.sound.start();
    controls.clear();
    // Who has just signed in with a name from another device may know it all.
    game.known = learned();
    if (both && game.world.map !== 'city') void game.world.enter('city', () => {});
    game.begin((Math.random() * 2 ** 31) | 0, false, both);
    // The whole opening once; after that only the call and the start.
    if (GUARD) game.open(opened ? 0.72 : 0); else game.go();
    opened = true;
    picture.lens.reset();
    ui.newRun(); coach.clear();
    ui.clear();
    if (game.world.map === 'forest') { void settle(); return; }
    state = 'play';
    grabMouse();
  };
  /** Goes to another place, or starts right away where one already is. */
  const travel = async (to: MapName | 'both') => {
    if (state === 'travel') return; both = to === 'both';
    if (to === 'both' ? !made.has('both') : game.world.map !== to) {
      state = 'travel'; wide(); grabMouse(); game.sound.quiet(); ui.travel(true);
      await new Promise((go) => setTimeout(go, 60));
      try { if (to === 'both') await readyAll(); else await ready(to); } catch (e) { document.exitPointerLock(); state = 'title'; missing(e); return; }
      game.world.weather.choose(settings.weather, true); if (to !== 'both') { settings.map = to; saveSettings(); } ui.travel(false); last = performance.now(); state = 'title'; night = 1;
    }
    start();
  };
  const pause = () => {
    if (state !== 'play' || tracing) return;
    state = 'pause';
    controls.clear();
    game.sound.pause();
    document.exitPointerLock();
    ui.paused();
  };
  const resume = () => {
    wide(false);
    controls.clear();
    ui.clear();
    state = 'play';
    game.sound.resume();
    grabMouse();
  };
  const back = () => { state = before; if (state === 'pause') ui.paused(); else if (state === 'over') ui.over(...ended); else { state = 'title'; ui.title(); } };
  /** Whether the name was asked for, and what was wished before that. */
  let greeted = false, wish: 'play' | 'city' | 'forest' | null = null;
  /** Which page lies over the menu, if any. */
  let page = false, ended: Parameters<typeof ui.over>;
  const home = () => { count(); state = 'title'; night = 1; game.sound.quiet(); game.begin((Math.random() * 1e6) | 0, true); ui.title(); };
  ui.onAction = (a) => {
    const turn = a === 'settings' || a === 'controls' || a === 'credits' || a === 'map' || a === 'board' || a === 'name' || a === 'mine'; if (turn && !page) before = state; page = turn;
    // The key that was hammered in the fall must not press the button either.
    // Before the first run the player says who it is; whoever does not want to is not greeted again until the next time.
    if ((a === 'play' || a === 'city' || a === 'forest') && !board.me && !greeted && (!query.size || tracing)) { greeted = page = true; before = 'title'; wish = a; ui.name(() => { const w = wish!; wish = null; ui.onAction(w); }); }
    else if (a === 'later') { board.stay(); const w = wish; wish = null; if (w) ui.onAction(w); else ui.leaders(); }
    else if (a === 'name' || a === 'mine') ui.name(() => { const w = wish; wish = null; if (w) ui.onAction(w); else ui.leaders(); }, a === 'mine');
    else if (a === 'board') { wish = null; ui.leaders(); }
    else if (a === 'start') { if (state !== 'over' || overFor > 0.35) start(); }
    else if (a === 'city' || a === 'forest') { page = false; void travel(a); } else if (a === 'play') { page = false; void travel('both'); }
    // Everything from the beginning once more, in a new run.
    else if (a === 'learn') { learn(game.known = []); page = false; if (before === 'title') ui.onAction('play'); else start(); }
    else if (a === 'film') void watch();
    else if (a === 'resume') resume();
    else if (a === 'settings') ui.settings(); else if (a === 'controls') ui.controls(); else if (a === 'credits') ui.credits(); else if (a === 'map') ui.maps(settings.map);
    else if (a === 'menu') home();
    else if (a === 'reload') location.reload();
    else if (a === 'back') { board.stay(); if (power.chosen()) fit(); game.world.weather.choose(settings.weather); back(); }
    else window.shell?.quit();
  };
  controls.onKey = (code) => {
    if (code === 'KeyC' && state === 'play') game.seat.outside = !game.seat.outside;
    if (state === 'film' || state === 'travel') return;
    if (page) { if (code === 'Escape') { board.stay(); page = false; if (power.chosen()) fit(); game.world.weather.choose(settings.weather); back(); } return; }
    if (state === 'play') { if (code === 'Escape' || code === 'KeyP') pause(); else if (code === 'KeyR') start(); else if (code === 'Enter' && game.lesson?.school) game.lesson.skip(); return; }
    if (state === 'pause' && code === 'Escape') { resume(); return; }
    // A key still held from the fall must not start the next run at once.
    if ((code === 'Space' || code === 'KeyR') && !document.activeElement?.closest('.menu button:not([data-do="start"]):not([data-do="resume"]):not([data-do="play"]):not([data-do="map"])') && (state !== 'over' || overFor > 0.35)) {
      if (state === 'pause' && code === 'Space') resume(); else start();
    }
  };
  addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) pause(); });
  renderer.onDeviceLost = () => { lost = true; power.gaveUp(); document.exitPointerLock(); ui.message('The graphics card stopped', 'Your best runs are safe. Start the game again to go on.', ['reload', 'Start again']); };

  const timer = new Clock(renderer);
  let gpu = 6, timed = false, wasPage = false, tick = 1000 / 60;
  // &trace=<seconds>: writes down every picture from the first one of the menu on.
  const tracing = window.shell && query.has('trace') ? Number(query.get('trace')) : 0, trace: number[][] = [], memory: number[][] = [], late: string[] = [], t00 = performance.now();
  // Every shader should be there before the run begins: the check writes down which one was not.
  if (tracing) {
    const back = renderer.backend as unknown as { createRenderPipeline(o: { object: Object3D; material: Material; camera: Camera; geometry: { type: string } }, p: unknown): void }, make = back.createRenderPipeline;
    back.createRenderPipeline = function (o, p) { let up: Object3D | null = o.object, name = ''; while (up) { name += `${up.type}:${up.name}/`; up = up.parent; } late.push(`${((performance.now() - t00) / 1000).toFixed(1)} s ${game.runner.s.toFixed(0)} m ${name} ${o.material.type}:${o.material.name} ${o.geometry.type} ${o.camera.type}`); make.call(this, o, p); };
  }
  const snaps = (query.get('snap') ?? '').split(',').filter(Boolean).map(Number); let shots = 0;
  const programs = (renderer as unknown as { _pipelines: { caches: Map<string, unknown> } })._pipelines.caches;
  // The name first, then the menu comes out of the dark. Nothing of the loading is ever seen.
  // Behind the film the other world is made ready as far as it goes, so that nobody has to wait for it after the menu.
  if (films) {
    state = 'film'; let free = () => {}; left = new Promise((go) => { free = go; });
    const work = (async () => { try { await Promise.race([game.world.ahead(), left]); if (leave) return; behind = true; await readyAll(); } catch { /* It is asked for again when it is needed. */ } })();
    await cinema.play('film/open.mp4', settings.volume, () => ui.ready()); leave = true; free(); await work;
    leave = behind = false; left = new Promise(() => {}); ui.ready(); state = 'title';
    await game.world.enter(place, () => {}); game.world.weather.choose(asked, true); game.begin(Number(query.get('seed') ?? 4), true); picture.lens.reset();
  } else ui.ready();
  ui.title();
  if (films) { if (INTRO) cinema.prepare('film/film.mp4'); ui.dark(1); }
  // &trace=…&self=<seed>: the self-driver plays the game itself, with all that a player sees.
  if (tracing && query.has('self')) { game.only = query.get('only')?.split(','); game.begin(Number(query.get('self')), true); game.seat.tour = false; ui.newRun(); ui.clear(); await settle(); }
  // &trace=…&pupil=<seed>: somebody who has never played, and after a moment does what the screen says; &knows=<all but these>.
  if (tracing && query.has('pupil')) {
    const wants = query.get('knows')?.split(','); game.only = query.get('only')?.split(','); game.known = wants ? Object.keys(TASKS).filter((k) => !wants.includes(k)) : []; game.onLearned = (known) => { game.known = [...known]; };
    game.begin(Number(query.get('pupil')), false); game.go(); ui.newRun(); ui.clear(); await settle(); let key = '', seen = 0, id = '';
    const send = (type: string, code: string) => dispatchEvent(new KeyboardEvent(type, { code })), codes: Record<string, string> = { Space: 'Space', W: 'KeyW', A: 'KeyA', S: 'KeyS', D: 'KeyD' };
    setInterval(() => { const l = game.lesson, t = l?.task && l.done < 0 ? l.task : null; if (t?.id !== id) { id = t?.id ?? ''; seen = 0; if (key) { send('keyup', key); key = ''; } } if (!t) return; if (++seen === 24) send('keydown', (key = codes[t.caps.at(-1)!])); }, 50);
  }
  const heard = (tick = beat.find()); adapt.budget = budgetOf(heard); adapt.slowest = slowestOf(heard); if (query.has('trace')) console.info('budget', adapt.budget.toFixed(2));
  last = performance.now();
  renderer.setAnimationLoop(() => {
    const run = state === 'play' || state === 'travel'; if (run !== controls.free) { controls.free = run; document.body.classList.toggle('run', run); }
    const now = performance.now(), dt = (now - last) / 1000;
    // Behind a page the picture is a blur: half as many of it leave the page itself quick.
    if (page && dt < 0.028 && night === 0) return;
    last = now;
    if (lost) return;
    // Behind the title the game plays by itself.
    if (state === 'pause' || state === 'film' || state === 'travel') return;
    // Behind the results the fall stops, before the street comes.
    if (state === 'over' && game.runner.vy < 0) game.still(); else game.frame(dt, controls); const t1 = performance.now();
    const r = game.runner, metres = far();
    if (state === 'play') {
      const piece = game.course.placed.find((p) => r.s < p.s1); ui.update(metres, game.score, piece, game.slow, dt, !!piece && !!game.lesson?.explains(piece)); coach.update(game.lesson, controls, dt); if (game.lesson?.gone) game.lesson = null;
      const d = r.mode === 'car' ? r.drive : null; const f = r.mode === 'fly' ? r.flight : r.mode === 'bike' ? r.moto : null; ui.drive(Math.round((f?.speed ?? d?.speed ?? 0) * 3.6), d?.nitro ?? 0, (d?.burn ?? 0) > 0.3, d?.phase === 'drive' || !!f, !!f);
      if (r.mode === 'dead' && r.modeTime > (r.cause === 'fall' ? 1.1 : r.cause === 'caught' ? CATCH.over : game.guard.comes ? 9 : 1.15)) {
        state = 'over';
        overFor = 0;
        document.exitPointerLock();
        const record = reportDistance(metres, game.score.points); ended = [metres, game.score, r.cause!, record, board.send()]; ui.over(...ended);
      }
    } else {
      overFor += dt;
      if (r.mode === 'dead' && state === 'title' && ((r.cause !== 'crash' && r.cause !== 'spill') || r.modeTime > 3)) { game.begin((Math.random() * 1e6) | 0, true); night = 1; }
    }
    ui.danger(state === 'play' && r.mode !== 'dead' ? game.guard.threat : 0, now / 1000);
    // His hand closes over the eyes; a new run opens them again.
    night = Math.max(r.cause === 'caught' ? game.dark * (state === 'over' ? 0.78 : 1) : 0, night - dt / 0.9); ui.dark(night);
    // Who falls dissolves before the street comes, and the next run appears out of the same ash.
    const going = r.mode === 'dead' && r.cause === 'fall' && r.modeTime > 0.25, gone = picture.gone;
    gone.value = Math.max(0, Math.min(1, gone.value + (going ? dt / 0.75 : -dt / 0.9)));
    picture.lens.update(game.camera.aspect); const t2 = performance.now();
    timer.begin();
    game.reflect(dt);
    picture.render(dt, game.head.rush, game.jumped, state === 'title' ? Math.max(0.35, game.slow) : game.slow, game.seat.filmed);
    const gap = dt * 1000, own = performance.now() - now, paged = wasPage; wasPage = page; void timer.end().then((ms) => { if (ms) { timed = true; gpu += (ms - gpu) * 0.06; } else if (!timed && !page && !paged) gpu += (guess(gap, own, tick) - gpu) * 0.06; });
    if (adapt.update(gpu, dt)) { picture.setScale(adapt.scale); if (timed) { settings.scale = Math.max(2, adapt.index); saveSettings(); } }
    if (power.update(gpu, adapt.lowest, adapt.highest, dt, timed)) fit();
    if (tracing) {
      if (trace.length % 1500 === 0) { const m = renderer.info.memory as unknown as { geometries: number; textures: number }; memory.push([Math.round((now - t00) / 1000), Math.round(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1e6), m.geometries, m.textures, programs.size]); }
      trace.push([now - t00, dt * 1000, performance.now() - now, r.s, programs.size, adapt.scale, gpu, t1 - now, t2 - t1, performance.now() - t2].map((x) => +x.toFixed(2)));
      // &snap=<seconds>,<seconds>…: pictures of what is seen then, menu and all.
      if (snaps.length && now - t00 > snaps[0] * 1000) { snaps.shift(); void window.shell!.shot(`s${String(shots++).padStart(2, '0')}`); }
      if (now - t00 > tracing * 1000) window.shell!.report({ loaded, trace, memory, late, card, tested, level });
    }
  });
}

void main();
