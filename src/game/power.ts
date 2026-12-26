import { saveSettings, settings } from './settings';

/** 3: everything. 2: a slightly smaller picture. 1: for small computers, without the costly shading. */
export type Level = 1 | 2 | 3;
/** The size in lines each level is drawn at; the screen makes it larger. */
const LINES: Record<Level, number> = { 1: 720, 2: 900, 3: 1080 };
const FIXED: Record<string, Level> = { best: 3, balanced: 2, fast: 1 };

/** How much the graphics card is asked to do. On 'auto' the game finds out by itself and remembers it for the next time. */
export const power = {
  level: 3 as Level, auto: false,
  /** What was there when the game started: shadows and shading are only made once. */
  start(only: string | null) {
    this.auto = !only && settings.graphics === 'auto'; this.level = only ? (Number(only) as Level) : FIXED[settings.graphics] ?? settings.power;
    return this.level;
  },
  get lines() { return LINES[this.level]; },
  get shadow() { return this.level === 1 ? 1024 : 2048; },
  /** How well surfaces seen edge-on keep their drawing. On a small picture two steps look like eight and cost far less. */
  get grip() { return this.level === 1 ? 2 : 8; },
  /** Fine shapes in their light copies: on this size of picture nobody sees a difference, and they are a third of the work. */
  get light() { return this.level === 1; },
  /** Plants change to their simple shape, and small ones end, at this share of the full distance. */
  get reach() { return [0, 0.55, 0.78, 1][this.level]; },
  /** The player chose something else. True when the size changes. */
  chosen() { this.auto = settings.graphics === 'auto'; const l = FIXED[settings.graphics] ?? settings.power; if (l === this.level) return false; this.level = l; return true; },
  /** The graphics card gave up: next time a little less is asked of it. */
  gaveUp() { if (settings.graphics === 'auto' && settings.power > 1) { settings.power = (settings.power - 1) as Level; saveSettings(); } },
  slow: 0, fast: 0,
  /** `bottom`, `top`: the inner size already is as small, or as large, as it gets. True when the level has changed. */
  update(gpu: number, bottom: boolean, top: boolean, dt: number) {
    if (!this.auto) return false;
    this.slow = bottom && gpu > 15 ? this.slow + dt : 0; this.fast = top && gpu < 5 ? this.fast + dt : 0;
    if (this.slow > 2 && this.level > 1) this.level = (this.level - 1) as Level; else if (this.fast > 25 && this.level < 3) this.level = (this.level + 1) as Level; else return false;
    this.slow = this.fast = 0; settings.power = this.level; saveSettings(); return true;
  },
};
