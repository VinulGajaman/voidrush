import { MAKER } from '../maker';
import { GUARD, INTRO } from '../extras';
import { best, saveSettings, settings, type Run, type Settings } from './settings';
import { NAME_RULE, type Board, type Line as Entry } from './board';
import { PACKED } from './files';
import type { Score } from './score';

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;

const CONTROLS: [string[], string][] = [
  [['A', 'D'], 'Steer. Hold toward a wall to run along it'],
  [['Space'], 'Jump, climb, pull up, let go of a bar'],
  [['Space', 'Space'], 'Front flip. With A or D a side flip, with W a back flip'],
  [['S'], 'Slide. In the air, dive and roll'],
  [['W'], 'Swing all the way round a bar'],
  [['B'], GUARD ? 'Hold to look back at the guard' : 'Hold to look back'],
  [['W', 'Space'], 'In the car: hold for nitro. Jumps and close passes fill it up'],
  [['S'], 'In the car: brake. Together with A or D the tail slides'],
  [['C'], 'In the car: see it from outside'],
  [['A', 'D', 'W', 'S'], 'In the air: fly left, right, higher, lower. Landing goes by itself'],
  [['Esc'], 'Pause'],
];

const HINTS: Record<string, string> = {
  drive: 'A and D to steer, hold W for nitro, S to brake. Jumps and close passes refill the nitro',
  ride: 'The rally bike is yours. A and D to steer, W for full throttle, S to brake. Space hops over logs, and Space in the air does a trick',
  fly: 'Dead end! Keep running, you jump by yourself. Then follow the arrows of light: A and D to steer, W to rise, S to sink',
  hurdles: 'Space to vault and jump', ducts: 'S to slide under', wallrun: 'Space, then hold D to run on the wall. Space to kick off',
  climb: 'Space at the wall to climb, Space again to pull up', ledge: 'On the ledge, hold D to move along. Space to pull up',
  bars: 'Space to reach the bar, then Space to fly off. Hold W for a full circle', dive: 'Space, then S in the air to dive through',
  drop: 'Run off the edge: you land on your hands and roll. Space in the air adds a flip', leap: 'Space at the very edge',
  slant: 'Steep roof: you slide by yourself. Space before the end', incline: 'Up and over. Space at the edge', zipline: 'Space to reach the cable, Space to let go',
  breach: 'Space to reach the cable. It goes right through the window', rope: 'Space to reach the rope, Space again to fly off', office: 'Jump straight through the window',
  billboard: 'Keep running. The billboard comes down just in time, stay in the middle', planks: 'The bridge breaks! Space at its end', train: 'Drop onto the train. S under the signals, Space up to the roof',
  girder: 'Stay on the steel. Space over the gap', gates: 'The gate is closing. S to slide through',
  logs: 'Space to vault the logs', under: 'S to slide under the fallen tree', hill: 'Up the hill and over', cliff: 'Run off the edge: you land on your hands and roll. Space in the air adds a flip',
  rockwall: 'Space, then hold D to run along the rock. Space to kick off', mudslide: 'Mud! You slide by yourself. Space before the end', ledges: 'Space to climb from rock to rock', overhang: 'On the ledge, hold D to move along. Space to pull up',
  branch: 'Space to reach the branch, then Space to fly off', vine: 'Space to reach the vine, Space again to fly off', cable: 'Space to reach the cable, Space to let go', gapdive: 'Space, then S in the air to dive through the gap',
  falling: 'Keep running. The old giant falls just in time and becomes your bridge', oldbridge: 'The old bridge breaks! Space at its end', balance: 'Stay in the middle of the trunk. Space over the gap', hollow: 'Straight through the hollow giant. S to slide under the roots',
  falls: 'Run right through the waterfall', stones: 'Space from stone to stone', arbor: 'Through the tunnel of trees',
  heli: 'Space to grab the handle under the helicopter', wreck: 'Keep running straight: the ball opens the wall for you', collapse: 'The roof is falling! Stay in the middle, Space over the hole',
};

/** All that is left to say where the lesson explains the keys. */
const BRIEF: Record<string, string> = { fly: 'Dead end! Keep running, you jump by yourself' };

export type Action = 'film' | 'board' | 'name' | 'mine' | 'later' | 'reload' | 'play' | 'map' | 'start' | 'city' | 'forest' | 'resume' | 'learn' | 'settings' | 'controls' | 'credits' | 'back' | 'menu' | 'quit';
/** A line of the menu: what it does, its name, and what is said about it at the foot of the picture. */
type Line = [Action, string, string];

export class Ui {
  onAction: (a: Action) => void = () => {};
  private screen = $('screen'); private about: HTMLElement | null = null; private ears: AudioContext | null = null; private hud = $('hud'); private hint = $('hint'); private style = $('style');
  private distance = $('distance').firstElementChild as HTMLElement;
  private flash = $('flash'); private car = $('car'); private speedShown = -1; private gasShown = -1;
  private cover = $('cover'); private night = $('dark'); private edge = $('danger'); private shownNight = 0; private shownEdge = 0;
  private shownMetres = -1; private shownScore = 0; private styleLeft = 0;
  private seen = new Map<string, number>(); private piece = -1;

  constructor(private board: Board) {
    this.screen.addEventListener('submit', (e) => { e.preventDefault(); void this.sendName(e.target as HTMLFormElement); });
    this.screen.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-do]')?.dataset.do;
      if (a) { this.tick(1); this.onAction(a as Action); }
    });
    this.screen.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement | HTMLSelectElement, key = el.name as keyof Settings;
      if (!(key in settings)) return;
      Object.assign(settings, { [key]: el.type === 'checkbox' ? el.checked : el instanceof HTMLSelectElement ? el.value : Number(el.value) });
      if (el.type === 'range') this.fill(el);
      saveSettings();
    });
    // The mouse and the keys move the same mark.
    this.screen.addEventListener('pointerover', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('.menu button'); if (b && b !== document.activeElement) b.focus({ preventScroll: true }); const p = (e.target as HTMLElement).closest<HTMLElement>('.place'); if (p && p !== document.activeElement) { p.focus({ preventScroll: true }); this.tick(0); } });
    this.screen.addEventListener('focusin', (e) => {
      const p = (e.target as HTMLElement).closest<HTMLElement>('.place'); if (p) { this.screen.querySelector('.place.on')?.classList.remove('on'); p.classList.add('on'); }
      const b = (e.target as HTMLElement).closest<HTMLElement>('.menu button'); if (!b || b.classList.contains('on')) return;
      this.mark(b); this.tick(0);
    });
    addEventListener('keydown', (e) => {
      if (!this.screen.firstChild || !e.code.startsWith('Arrow')) return;
      const side = e.code === 'ArrowLeft' || e.code === 'ArrowRight'; if (side && !(document.activeElement as HTMLElement)?.closest('.places')) return;
      if ((document.activeElement as HTMLInputElement)?.type === 'text' && side) return;
      const all = [...this.screen.querySelectorAll<HTMLElement>('button, input, select')], i = all.indexOf(document.activeElement as HTMLElement);
      if (document.activeElement instanceof HTMLSelectElement) return;
      e.preventDefault(); const to = all[(i + (e.code === 'ArrowDown' || e.code === 'ArrowRight' ? 1 : all.length - 1) + (i < 0 && e.code === 'ArrowUp' ? 1 : 0)) % all.length]; to?.focus(); if (to?.closest('.menu')) this.mark(to);
    });
  }
  private mark(b: HTMLElement) {
    this.screen.querySelector('.menu .on')?.classList.remove('on'); b.classList.add('on');
    if (this.about) { this.about.textContent = b.dataset.about ?? ''; this.about.getAnimations().forEach((x) => x.cancel()); if (!matchMedia('(prefers-reduced-motion: reduce)').matches) this.about.animate([{ opacity: 0 }, { opacity: 1 }], 220); }
  }
  private fill(el: HTMLInputElement) {
    const k = (Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min)); el.style.setProperty('--at', `${k * 100}%`);
    const out = el.parentElement!.querySelector('output'); if (out) out.textContent = `${Math.round((Number(el.value) / (el.max === '1' ? 1 : 1)) * 100)}%`;
  }
  /** A small soft sound, like a finger nail on glass. */
  private tick(kind: 0 | 1) {
    if (settings.volume <= 0 || !navigator.userActivation?.hasBeenActive) return;
    const c = (this.ears ??= new AudioContext()), t = c.currentTime + 0.005, g = c.createGain(); g.connect(c.destination);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime((kind ? 0.045 : 0.014) * settings.volume, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + (kind ? 0.5 : 0.09));
    for (const [f, much] of kind ? [[660, 1], [990, 0.5], [1975, 0.22]] : [[1240, 1], [2790, 0.3]]) { const o = c.createOscillator(), m = c.createGain(); o.frequency.value = f; m.gain.value = much; o.connect(m).connect(g); o.start(t); o.stop(t + 0.6); }
  }

  private show(html: string, kind: 'title' | 'page' | 'pause' | 'over' = 'page') {
    this.hud.hidden = true;
    this.screen.className = kind;
    this.screen.innerHTML = html;
    this.about = this.screen.querySelector('.about');
    this.screen.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((el) => this.fill(el));
    const first = this.screen.querySelector<HTMLElement>('.menu button, button'); if (first?.closest('.menu')) this.mark(first); first?.focus({ preventScroll: true });
  }
  private menu(lines: Line[]) {
    if (window.shell) lines.push(['quit', 'Quit', 'Back to the desktop']);
    return `<nav class="menu">${lines.map(([a, name, about], i) => `<button data-do="${a}" data-about="${about}" style="--i:${i}"><span>${name}</span></button>`).join('')}</nav><p class="about"></p>`;
  }
  clear() { this.screen.replaceChildren(); this.hud.hidden = false; }

  /** Name, LinkedIn and email of the maker, small, below everything. */
  private maker() {
    const { name, linkedin, email } = MAKER, short = linkedin.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
    return `<footer class="made"><b>${name}</b>${linkedin ? `<a href="${linkedin}" target="_blank" rel="noopener">${short}</a>` : ''}${email ? `<a href="mailto:${email}" target="_blank">${email}</a>` : ''}</footer>`;
  }
  title() {
    const film: Line[] = INTRO ? [['film', 'Watch the intro', 'How it all began']] : [];
    this.show(`<img class="name" src="${import.meta.env.BASE_URL}logo.svg" alt="VOIDRUSH">${this.menu([['play', 'Play', 'City and forest in one run'], ['map', 'Map', 'Choose where you run'], ['board', 'Leaderboard', 'Who ran furthest'], ...film, ['controls', 'Controls', 'Every move and its key'], ['settings', 'Settings', 'Sound, camera and weather'], ['credits', 'Credits', 'Who and what made this game']])}
      ${best.distance ? `<div class="record"><b>${best.distance}</b><span>m</span><em>${this.board.me ? `Best run of ${this.board.me.name}` : 'Your best run'}</em></div>` : ''}${this.maker()}`, 'title');
  }
  paused() {
    this.show(`<h1>Paused</h1>${this.menu([['resume', 'Keep running', 'Right where you stopped'], ['start', 'Start over', 'A new run from the beginning'], ['controls', 'Controls', 'Every move and its key'], ['settings', 'Settings', 'Sound, camera and weather'], ['menu', 'Main menu', 'End this run']])}`, 'pause');
  }
  over(metres: number, score: Score, cause: string, record: boolean, sends?: Promise<unknown>) {
    this.show(`<p class="cause">${cause === 'fall' ? 'You fell' : cause === 'crash' ? 'You wrecked the car' : cause === 'spill' ? 'The bike threw you off' : cause === 'caught' ? 'The guard caught you' : 'You ran into it'}</p>
      <div class="far"><b>${metres}</b><span>m</span></div>
      <dl class="sums"><div class="${record ? 'new' : ''}"><dt>${record ? 'New best' : 'Best run'}</dt><dd>${record ? 'Further than ever' : `${best.distance} m`}</dd></div><div><dt>Style</dt><dd>${score.points}</dd></div><div id="place" hidden><dt>In the world</dt><dd></dd></div></dl>
      ${this.menu([['start', 'Run again', 'A new run from the beginning'], ['board', 'Leaderboard', 'Who ran furthest'], ['settings', 'Settings', 'Sound, camera and weather'], ['menu', 'Main menu', 'Back to the start']])}`, 'over');
    // Only what the server has just said about this very run; an older place may long be somebody else's.
    const place = $('place'); if (record) void sends?.then(() => { const { board } = this, { rank } = board.sent; if (rank === undefined || board.waits || !board.me?.code || !place.isConnected) return; place.hidden = false; place.lastElementChild!.textContent = rank ? `Place ${rank}` : 'Below place 200'; });
  }
  controls() {
    this.show(`<h1>Controls</h1><dl class="keys">${CONTROLS.map(([keys, text]) => `<dt>${keys.map((k) => `<kbd>${k}</kbd>`).join('')}</dt><dd>${text}</dd>`).join('')}</dl><div class="ways foot"><button class="go" data-do="learn">Practise them in a run</button>${BACK}</div>`);
    this.screen.querySelector<HTMLElement>('.back')?.focus({ preventScroll: true });
  }
  /** What happens once the player has a name. */
  private named: () => void = () => {};
  /** Asks for the name; `mine`: for one that exists already. */
  name(then: () => void, mine = false) {
    this.named = then;
    this.show(`<h1>${mine ? 'Use your name here' : 'What is your name?'}</h1><p>${mine ? 'Your code is on the Leaderboard page of the device where you chose the name.' : 'It stands next to your best run on the leaderboard. Nobody else can have the same one.'}</p>
      <form class="who" data-mine="${mine ? 1 : ''}" autocomplete="off"><label for="who">Name</label><input id="who" name="who" type="text" maxlength="16" spellcheck="false" autocapitalize="off" aria-describedby="wrong" value="${this.board.me?.code && !mine ? '' : this.board.me?.name ?? ''}">
      ${mine ? '<label for="code">Code</label><input id="code" name="code" type="text" maxlength="20" spellcheck="false" placeholder="ABCD-EFGH-JKLM">' : ''}<p id="wrong" role="alert"></p>
      <div class="ways"><button type="submit" class="go">${mine ? 'Use this name' : 'Take this name'}</button>${this.board.online ? `<button type="button" data-do="${mine ? 'name' : 'mine'}">${mine ? 'Choose a new name' : 'I have a name already'}</button>` : ''}<button type="button" data-do="later">Not now</button></div></form>`);
    this.screen.querySelector<HTMLInputElement>('#who')!.focus();
  }
  private async sendName(form: HTMLFormElement) {
    const go = form.querySelector<HTMLButtonElement>('.go'), who = form.querySelector<HTMLInputElement>('#who'), wrong = $('wrong'); if (!go || !who || go.disabled) return;
    const code = form.querySelector<HTMLInputElement>('#code')?.value.trim(); go.disabled = true; wrong.textContent = '';
    const bad = code !== undefined ? (code ? await this.board.back(who.value.trim(), code) : 'Type the code too') : await this.board.claim(who.value.trim());
    if (!form.isConnected) return; go.disabled = false;
    if (bad) { wrong.textContent = bad === NAME_RULE ? NAME_RULE : bad; who.focus(); who.select(); return; }
    this.tick(1); this.named();
  }
  /** Everybody's furthest run as a line of light: the longest reaches across. */
  private track(rows: { who: string; metres: number; mine: boolean }[]) {
    const far = rows[0]?.metres || 1, list = document.createElement('ol'); list.className = 'track';
    for (const [i, { who, metres, mine }] of rows.entries()) {
      const li = document.createElement('li'); if (mine) li.className = 'mine'; li.style.setProperty('--far', String(metres / far)); li.style.setProperty('--i', String(Math.min(i, 14)));
      for (const [tag, text] of [['i', String(i + 1)], ['b', who], ['span', `${metres.toLocaleString('en')} m`]]) li.append(Object.assign(document.createElement(tag), { textContent: text })); list.append(li);
    }
    return list;
  }
  leaders() {
    const { me, online } = this.board, date = (r: Run) => new Date(r.day).toLocaleDateString('en', { day: 'numeric', month: 'long' }), m = (v: number) => `${v.toLocaleString('en')} m`;
    this.show(`<h1>Leaderboard</h1><div class="leaders"><section id="world" aria-live="polite"><p>${online ? 'Asking who ran furthest…' : ''}</p></section><aside>
      ${me ? `<h2>${me.name}</h2><p id="far">${best.distance ? `Best run ${m(best.distance)}` : 'No run yet'}</p>${me.code ? `<p class="code">Your code. With it you play under this name on another device, so write it down<b tabindex="0">${me.code}</b></p><button class="link" data-do="name">Somebody else plays</button>` : ''}` : `<h2>No name yet</h2><p>Choose one to be on the list.</p><button class="link" data-do="name">Choose a name</button>`}</aside></div>${BACK}`); if (me) this.screen.querySelector<HTMLElement>('.back')?.focus();
    const world = $('world'), own = this.board.own(), alone = (why: string) => { world.replaceChildren(Object.assign(document.createElement('p'), { textContent: own.length ? `${why}. These are your own best runs` : `${why}. Run once and your best runs stand here` }), this.track(own.map((r) => ({ who: date(r), metres: r.metres, mine: r === own[0] })))); };
    if (!online) { alone('The world list is not online yet'); return; }
    void this.board.send().then((bad) => { if (bad && world.isConnected) { this.name(() => this.leaders()); $('wrong').textContent = bad; throw 0; } return this.board.top(); }).then((top: Entry[]) => {
      if (!world.isConnected) return;
      const me = this.board.me, at = top.findIndex((l) => l.name === me?.name), mine = Math.max(best.distance, top[at]?.metres ?? 0);
      if (me && mine) $('far').textContent = `Best run ${m(mine)}${this.board.waits ? '. It goes to the world list by itself in a while' : at >= 0 ? `, place ${at + 1} in the world` : ', below place 100 in the world'}`;
      if (!top.length) world.replaceChildren(Object.assign(document.createElement('p'), { textContent: 'Nobody is on the list yet. The first place is free' })); else world.replaceChildren(this.track(top.map((l) => ({ who: l.name, metres: l.metres, mine: l.name === me?.name }))));
      world.querySelector('.mine')?.scrollIntoView({ block: 'nearest' });
    }).catch((e) => { if (e !== 0 && world.isConnected) alone((e as Error).message); });
  }
  /** Both places as two halves of one broken pane; the one the mark is on opens wider. */
  maps(now: 'city' | 'forest') {
    const half = (a: 'city' | 'forest', name: string, about: string) => `<button class="place ${a}" data-do="${a}"><img src="${import.meta.env.BASE_URL}art/map-${a}.${PACKED ? 'avif' : 'jpg'}" alt=""><span><b>${name}</b><em>${about}</em></span></button>`;
    this.show(`<h1>Map</h1><div class="places">${half('city', 'City', 'Rooftops, a supercar and wingsuit flights between towers')}${half('forest', 'Forest', 'Giant trees, waterfalls, a rally bike and a wingsuit valley')}</div>${BACK}`);
    const mine = this.screen.querySelector<HTMLElement>(`.place.${now}`)!; mine.classList.add('on'); mine.focus({ preventScroll: true });
  }
  credits() {
    this.show(`<h1>Credits</h1><div class="credits"><p class="maker">Developed by Vinul Gajaman</p>
      <h2>Bodies and movement</h2><p>Hands: Human Base Meshes by Blender Studio, CC0. Sleeves: “FPS Arms” by bamenwo05, CC BY 4.0, changed. ${GUARD ? 'Guard: “Modern Soldier” by Blue-Spirit, CC BY 4.0, changed.' : ''} The movements used in this project were obtained from mocap.cs.cmu.edu, created with funding from NSF EIA-0196217.</p>
      <h2>Places</h2><p>Sky, surfaces, cloth, rocks, leaves and plants: Poly Haven, CC0. Trees and maple leaves: made for this game.${INTRO ? ' Intro film: “Hospital operating room” by Chenchanchong, “Articulated Robot” by abd_3d and “Realistic Medical Equipment and Accessories Set” by daonware, all CC BY 4.0, changed.' : ''}</p>
      <h2>Cars and bike</h2><p>Supercar: “Prototype Hypercar” by Capocchixxx, CC BY 4.0, changed. Traffic: “Kiri '10”, “Urban '10”, “Compact '07” and “LCT 3000 '07”${GUARD ? " and “Urban '10 Cop Enforcer”" : ''} by Daniel Zhabotinsky, CC BY 4.0, changed. Rally bike: by luisjaime0235 on Sketchfab, CC BY 4.0, changed.</p>
      <h2>Sound</h2><p>Forest: “Park ambiences” from OpenGameArt and “Ambient Bird Sounds” by isaiah658, CC0. Music: “Steller Dreams” by Synth-thetic, CC0.${GUARD ? " Guard's voice: Legnalegna55 and Grubzyy, CC0." : ''} Footsteps: collected by congusbongus from recordings by swuing, ceberation, Eelke and EminYILDIRIM, CC BY 3.0, changed, and Ali_6868, CC0. Rain: Ylmir, CC0. Thunder: WuxiaScrub, CC0. Tyres: audible-edge, CC BY 3.0, changed. Bike: “Honda CRM 250” by martian on freesound.org, CC0. Car engine: worked out for this game. Other sounds: rubberduck, Till Behrend and others, CC0.</p></div>${BACK}`);
  }
  settings() {
    const slider = (name: keyof Settings, label: string, top = 1.5, low = 0) =>
      `<div class="row"><label for="${name}">${label}</label><input type="range" id="${name}" name="${name}" min="${low}" max="${top}" step="0.05" value="${settings[name]}"><output for="${name}"></output></div>`;
    const box = (name: keyof Settings, label: string) =>
      `<div class="row"><label for="${name}">${label}</label><input type="checkbox" role="switch" id="${name}" name="${name}" ${settings[name] ? 'checked' : ''}></div>`;
    const skies = [['auto', 'Changes by itself'], ['morning', 'Morning'], ['day', 'Day'], ['rain', 'Rain and storm'], ['evening', 'Evening'], ['dusk', 'Blue hour'], ['night', 'Night'], ['nightRain', 'Night rain']];
    const weather = `<div class="row"><label for="weather">Weather</label><select id="weather" name="weather">${skies.map(([v, t]) => `<option value="${v}" ${settings.weather === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
    const looks = [['auto', 'Fits by itself'], ['best', 'Best picture'], ['balanced', 'Balanced'], ['fast', 'Fast']];
    const graphics = `<div class="row"><label for="graphics">Graphics</label><select id="graphics" name="graphics" title="Shadows change the next time the game starts">${looks.map(([v, t]) => `<option value="${v}" ${settings.graphics === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
    this.show(`<h1>Settings</h1><form>
      <fieldset><legend>Sound</legend>${slider('volume', 'Volume', 1)}${slider('music', 'Music', 1)}</fieldset>
      <fieldset><legend>World</legend>${graphics}${slider('light', 'Brightness', 1.5, 0.7)}${weather}${box('slowMotion', 'Slow motion')}${box('lens', 'Water and mud on the screen')}</fieldset>
      <fieldset><legend>Camera</legend>${slider('look', 'Mouse speed', 3)}${slider('shake', 'Shake')}${slider('bob', 'Head bob')}${slider('roll', 'Lean')}${box('calmFlips', 'Calm flips, the view stays level')}</fieldset></form>${BACK}`);
  }
  /** `glide`: seconds in which the bar goes there by itself, also while the game itself is busy and cannot move it. */
  loading(part: number, glide = 0) {
    const bar = this.cover.querySelector<HTMLElement>('i')!.style; bar.transition = `transform ${glide || 0.25}s ${glide ? 'cubic-bezier(0.1, 0.5, 0.5, 1)' : 'ease-out'}`; bar.transform = `scaleX(${part})`;
  }
  /** Everything goes dark while another place is made ready. */
  travel(on: boolean) { this.cover.hidden = !on; if (on) { this.clear(); this.hud.hidden = true; this.loading(0); } }
  /** The game can be shown. */
  ready() { this.cover.hidden = true; }
  /** Nothing of the menu or the numbers over a film. */
  bare(on: boolean) { this.hud.hidden = on; }
  /** 0 to 1: how dark it is before the eyes. */
  dark(k: number) { if (Math.abs(k - this.shownNight) < 0.004 && k !== 0 && k !== 1) return; if (k === this.shownNight) return; this.shownNight = k; this.night.style.opacity = String(k); }
  /** The rim of the picture beats red while the guard is close. */
  danger(threat: number, time: number) {
    const k = Math.max(0, Math.min(1, (threat - 0.3) / 0.7)), beat = 0.72 + 0.28 * Math.sin(time * (7 + 5 * k)), o = Math.round(k * beat * 50) / 50;
    if (o !== this.shownEdge) { this.shownEdge = o; this.edge.style.opacity = String(o); }
  }
  message(title: string, text: string, go?: [Action, string]) { this.cover.hidden = true; this.show(`<h1>${title}</h1><p>${text}</p>${go ? `<div class="ways"><button class="go" data-do="${go[0]}">${go[1]}</button></div>` : ''}`); }

  /** Seconds until the hint of a long area goes away by itself. */
  private hintLeft = 0;
  newRun() { this.shownMetres = -1; this.shownScore = 0; this.styleLeft = 0; this.piece = -1; this.hint.classList.remove('on'); this.style.classList.remove('on'); }

  /** Speed and nitro, only at the wheel. */
  drive(kmh: number, gas: number, burns: boolean, on: boolean, flies = false) {
    this.car.classList.toggle('on', on); this.car.classList.toggle('flies', on && flies); if (!on) return;
    if (kmh !== this.speedShown) this.car.querySelector('b')!.textContent = String((this.speedShown = kmh));
    const g = Math.round(gas * 100) / 100; if (g !== this.gasShown) { this.gasShown = g; this.car.querySelector<HTMLElement>('i')!.style.transform = `scaleX(${g})`; }
    this.car.classList.toggle('burns', burns);
  }

  update(metres: number, score: Score, piece: { id: number; name: string; mirrored: boolean } | undefined, slow: number, dt: number, taught = false) {
    if (metres !== this.shownMetres) this.distance.textContent = String((this.shownMetres = metres));
    if (score.version !== this.shownScore) {
      this.shownScore = score.version;
      this.styleLeft = 1.4;
      this.style.replaceChildren(score.label);
      if (score.chain > 1) this.style.append(Object.assign(document.createElement('em'), { textContent: `${score.chain} in a row` }));
      this.style.classList.add('on');
    } else if (this.styleLeft > 0 && (this.styleLeft -= dt) <= 0) this.style.classList.remove('on');
    if (piece && piece.id !== this.piece) {
      this.piece = piece.id;
      const times = this.seen.get(piece.name) ?? 0, plain = taught ? BRIEF[piece.name] : HINTS[piece.name], text = piece.mirrored ? plain?.replace('hold D', 'hold A') : plain;
      this.seen.set(piece.name, times + 1);
      if (text && times < 2) this.hint.textContent = text;
      this.hint.classList.toggle('on', !!text && times < 2); this.hintLeft = 9;
    } else if (this.hintLeft > 0 && (this.hintLeft -= dt) <= 0) this.hint.classList.remove('on');
    this.flash.style.opacity = String(0.55 * Math.min(1, slow));
  }
}

const BACK = '<button class="back" data-do="back"><kbd>Esc</kbd>Back</button>';

declare global {
  interface Window { shell?: { quit(): void; report(result: unknown): void; shot(name: string): Promise<void> } }
}
