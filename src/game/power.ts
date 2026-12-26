import { saveSettings, settings } from './settings';

/** 3: everything. 2: a slightly smaller picture. 1: for small computers, without the costly shading. */
export type Level = 1 | 2 | 3;
/** The size in lines each level is drawn at; the screen makes it larger. */
const LINES: Record<Level, number> = { 1: 720, 2: 900, 3: 1080 };
/** Where even the lowest level is too much. */
const SMALL = 600;
const FIXED: Record<string, Level> = { best: 3, balanced: 2, fast: 1 };

/** How much the graphics card is asked to do. On 'auto' the game finds out by itself and remembers it for the next time. */
export const power = {
  level: 3 as Level, auto: false,
  /** What was there when the game started: shadows and shading are only made once. */
  start(only: string | null) {
    this.auto = !only && settings.graphics === 'auto'; this.level = only ? (Number(only) as Level) : FIXED[settings.graphics] ?? settings.power;
    return this.level;
  },
  get lines() { return this.level === 1 && this.auto && settings.small ? SMALL : LINES[this.level]; },
  /** Is this card known already? If not, it is tested before anything is made, so that the first run is not the worst one. */
  knows(card: string) { return settings.graphics !== 'auto' || settings.card === card; },
  /** `level`: what a short test of the card says. */
  meet(card: string, level: Level) {
    settings.power = settings.card ? level : (Math.min(level, settings.power) as Level); settings.card = card; settings.small = false; settings.scale = Math.min(settings.scale, [0, 0, 4, 5][settings.power]); if (level === 3 && settings.power === 3) settings.scale = 5; saveSettings();
  },
  get shadow() { return this.level === 1 ? 1024 : 2048; },
  /** How well surfaces seen edge-on keep their drawing. On a small picture two steps look like eight and cost far less. */
  get grip() { return this.level === 1 ? 2 : 8; },
  /** Fine shapes in their light copies: on this size of picture nobody sees a difference, and they are a third of the work. */
  get light() { return this.level === 1; },
  /** Plants change to their simple shape, and small ones end, at this share of the full distance. */
  get reach() { return [0, 0.55, 0.78, 1][this.level]; },
  /** The player chose something else. True when the size changes. */
  chosen() { const { lines, level } = this; this.auto = settings.graphics === 'auto'; this.level = FIXED[settings.graphics] ?? settings.power; return this.level !== level || this.lines !== lines; },
  /** The graphics card gave up: next time a little less is asked of it. */
  gaveUp() { if (settings.graphics === 'auto' && settings.power > 1) { settings.power = (settings.power - 1) as Level; saveSettings(); } },
  slow: 0, fast: 0,
  /**
   * `bottom`, `top`: the inner size already is as small, or as large, as it gets. True when the level has changed.
   * What was only guessed, because the card cannot be `timed`, counts for this time and is not remembered: it may have been a screen that shows few pictures.
   */
  update(gpu: number, bottom: boolean, top: boolean, dt: number, timed = true) {
    if (!this.auto) return false;
    this.slow = bottom && gpu > 15 ? this.slow + dt : 0; this.fast = top && gpu < 5 ? this.fast + dt : 0;
    const least = this.level === 1;
    if (least && settings.small && this.fast > 25) settings.small = false; else if (least && timed && !settings.small && this.slow > 3 && gpu > 30) settings.small = true;
    else if (this.slow > 2 && !least) this.level = (this.level - 1) as Level; else if (this.fast > 25 && this.level < 3) this.level = (this.level + 1) as Level; else return false;
    this.slow = this.fast = 0; if (timed) { settings.power = this.level; saveSettings(); } return true;
  },
};
