/** Choices the player can make; kept between sessions. */
export interface Settings {
  shake: number; bob: number; roll: number; look: number; volume: number; music: number;
  /** How bright the picture is; 1 is as it was made. */
  light: number;
  /** The step of the picture size that fitted this computer last time. */
  scale: number;
  calmFlips: boolean; slowMotion: boolean; lens: boolean;
  /** 'auto', 'best', 'balanced' or 'fast', and the level that 'auto' has found. */
  graphics: string; power: 1 | 2 | 3;
  /** The graphics card that was found for, and whether even the lowest level had to become smaller. */
  card: string; small: boolean;
  /** 'auto', or the name of the only weather. */
  weather: string;
  /** Where the runs begin. */
  map: 'city' | 'forest';
  /** The film of how it began has been watched. */
  filmSeen: boolean;
}

const DEFAULTS: Settings = { shake: 1, bob: 1, roll: 1, look: 1, volume: 0.8, music: 0.5, light: 1, scale: 5, calmFlips: false, slowMotion: true, lens: true, graphics: 'auto', power: 3, card: '', small: false, weather: 'auto', map: 'city', filmSeen: false };

const read = <T,>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return fallback; }
};
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private window */ } };

/** What was kept counts only where it is of the right kind. */
const kept = read<Record<string, unknown>>('settings', {}) ?? {};
export const settings = Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, typeof kept[k] === typeof v && (typeof v !== 'string' || /^\w{1,16}$/.test(kept[k] as string)) && (typeof v !== 'number' || Number.isFinite(kept[k])) ? kept[k] : v])) as unknown as Settings;
export const saveSettings = () => write('settings', settings);

const far = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
export const best = { distance: far(read<unknown>('best', 0)) };
/** Whoever has come so far has learned it already. */
const PLAYED = 600;
/** What was learned since the start, also where nothing can be kept. */
let taught: string[] | null = null;
/** The moves this player knows from the first run; null: this is somebody who has played before there were lessons. */
export const learned = () => { const list = taught ?? read<unknown>('learned', null); return Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string') : best.distance >= PLAYED ? null : []; };
export const learn = (list: Iterable<string>) => write('learned', taught = [...list]);
/** Reads what is kept under a name, or keeps something new there. */
export const stored = <T,>(key: string, value: T, keep = false): T => { if (keep) { write(key, value); return value; } return read(key, value); };
export interface Run { metres: number; style: number; day: number }
const listed = (v: unknown): Run[] => (Array.isArray(v) ? v.filter((r) => r && [r.metres, r.style, r.day].every(Number.isFinite)) : []);
/** The ten best runs on this device, the best first. */
export const runs: Run[] = listed(read<unknown>('runs', []));
/** Another window of the game may have written something since. */
const look = () => { best.distance = far(read<unknown>('best', best.distance)); runs.splice(0, runs.length, ...listed(read<unknown>('runs', runs))); };
/** The player is known to have come so far, here or on another device. */
export function reached(distance: number): boolean { look(); if (distance <= best.distance) return false; write('best', best.distance = distance); return true; }
export function reportDistance(distance: number, style = 0): boolean {
  look(); runs.push({ metres: distance, style, day: Date.now() }); runs.sort((a, b) => b.metres - a.metres); runs.length = Math.min(10, runs.length); write('runs', runs);
  return reached(distance);
}
/** Somebody else plays here now: the runs so far are not theirs. */
export function forgetRuns() { taught = null; try { localStorage.removeItem('learned'); } catch { /* private window */ } write('best', best.distance = 0); runs.length = 0; write('runs', runs); }
