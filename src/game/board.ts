import { ONLINE } from '../maker';
import { best, forgetRuns, reached, runs, stored, type Run } from './settings';

/** One line of the list of the world. */
export interface Line { name: string; metres: number; style: number }
/** Without a code the server does not know the name yet. */
interface Me { name: string; code?: string }
/** The best run the server knows of, and its place in the world: null is further down than it counts, and nothing means that nobody has said. */
interface Sent { metres: number; rank?: number | null }
/** What is sent if the server does not know better; the same rule stands in server/worker.ts. */
export const goodName = (name: string) => name.length >= 3 && name.length <= 16 && /^[A-Za-z0-9]+(?:[_-][A-Za-z0-9]+)*$/.test(name);
export const NAME_RULE = 'Use 3 to 16 letters or numbers. _ and - may stand between them';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', HOUR = 3600e3;

/** `status` 0: nobody answered. `wait`: the server would believe the same after so many seconds. */
class Refused extends Error { constructor(message: string, readonly status: number, readonly wait?: number) { super(message); } }
const SILENT = 'No connection to the leaderboard';

/** However it was typed. */
const written = (code: unknown) => { const c = typeof code === 'string' ? code.toUpperCase().replace(/[^A-Z0-9]/g, '') : ''; return c.length === 12 ? c.replace(/(.{4})(?=.)/g, '$1-') : undefined; };
/** Only a proper name and code ever reach the page, whoever wrote them into the store. */
const real = (me: Me | null): Me | null => { if (!me || typeof me.name !== 'string' || !goodName(me.name)) return null; const code = written(me.code); return { name: me.name, ...(code && { code }) }; };
const sane = (s: Sent | null): Sent => (s && Number.isFinite(s.metres) ? { metres: s.metres, rank: s.rank === null || Number.isInteger(s.rank) ? s.rank : undefined } : { metres: 0 });

/**
 * The player's name and the list of the world. Everything works without the internet too: the name is then only kept here,
 * and the best run waits until it can be sent.
 */
export class Board {
  /** Where the server is: next to the web game, or at its address for the .exe. Without one there is only the own list. */
  private at = import.meta.env.MODE === 'web' ? `${location.origin}/api/` : ONLINE ? `${ONLINE}/api/` : '';
  private pass: Promise<string> | null = null; private passAt = 0;
  me = real(stored<Me | null>('me', null));
  sent = sane(stored<Sent | null>('sent', null));
  /** `turn` goes up when another player plays here, `asks` with every question for a name: answers to the one before count no more. */
  private turn = 0; private asks = 0;
  private sending: Promise<string | null> | null = null; private timer: ReturnType<typeof setTimeout> | undefined; private due = Infinity; private tries = 0;
  constructor() { globalThis.addEventListener?.('storage', () => this.look()); }
  /** Another window of the game may have sent something, or somebody else may play there now. */
  private look() { const was = this.me?.name; this.me = real(stored('me', this.me)); this.sent = sane(stored('sent', this.sent)); if (this.me?.name !== was) this.turn++; reached(0); }
  get online() { return !!this.at; }
  /** Whether the best run is not on the list of the world yet. */
  get waits() { return !!this.at && best.distance > this.sent.metres; }

  private async ask<T>(what: string, data?: object): Promise<T> {
    if (!this.at) throw new Refused('The leaderboard is not online yet', 0);
    let r: Response, known: T & { error?: string; wait?: number } | null;
    try { r = await fetch(this.at + what, { method: data ? 'POST' : 'GET', body: data && JSON.stringify(data), signal: AbortSignal.timeout(8000) }); known = r.headers.get('content-type')?.includes('json') ? await r.json() : null; } catch { throw new Refused(SILENT, 0); }
    if (!r.ok || !known) throw new Refused(known?.error ?? SILENT, known ? r.status : 0, known?.wait);
    return known;
  }
  /** `other`: the runs so far belong to the one before, even if that name was never confirmed. */
  private keep(given: Me, sent: Sent = { metres: 0 }, other = false) {
    this.look(); const me = real(given), was = this.me; if (!me) throw new Refused(SILENT, 0);
    if (was && was.name.toLowerCase() !== me.name.toLowerCase()) {
      this.turn++;
      // A best run that is still on its way is not forgotten with its player.
      if (was.code && this.waits) stored('owed', [...this.owed().filter((o) => o.name !== was.name), { ...was, metres: best.distance, style: this.style() }], true);
      if (was.code || other) forgetRuns();
    }
    stored('me', this.me = me, true); stored('sent', this.sent = sane(sent), true); if (me.code) this.remember(me.name, me.code);
  }
  private style() { return runs.find((r) => r.metres === best.distance)?.style ?? 0; }
  /** Best runs of others who played here, which the server does not have yet. */
  private owed(): (Me & { metres: number; style: number })[] { const o = stored<unknown>('owed', []); return Array.isArray(o) ? o.filter((x) => real(x)?.code && Number.isInteger(x.metres) && Number.isInteger(x.style)) : []; }
  /** The codes of all names of this device: whoever has played here may come back without typing one. */
  private codes() { const c = stored<Record<string, unknown> | null>('codes', null); return c && typeof c === 'object' && !Array.isArray(c) ? c : {}; }
  private remember(name: string, code: string) { stored('codes', { ...this.codes(), [`${name.toLowerCase()}`]: code }, true); }
  /** The code for a new name is made here and kept before anybody is asked: if the answer gets lost, the name is not. */
  private codeFor(name: string): string {
    const codes = this.codes(), code = Object.hasOwn(codes, name.toLowerCase()) ? written(codes[name.toLowerCase()]) : undefined; if (code) return code;
    const made = written([...crypto.getRandomValues(new Uint8Array(12))].map((x) => LETTERS[x % 32]).join(''))!; this.remember(name, made); return made;
  }

  /** A pass shows the server when somebody began to play. One is good for 24 hours; a run begins with one that has some of them left. */
  begin(hours = 16) {
    const fresh = (at: number) => { const age = Date.now() - at; return age >= 0 && age < hours * HOUR; };
    if (!this.at || (this.pass && fresh(this.passAt))) return;
    const had = stored<{ pass: string; at: number } | null>('pass', null); if (!this.pass && had && typeof had.pass === 'string' && fresh(had.at)) { this.pass = Promise.resolve(had.pass); this.passAt = had.at; return; }
    const at = this.passAt = Date.now(), pass = this.pass = this.ask<{ pass: string }>('start', {}).then((r) => { stored('pass', { pass: r.pass, at }, true); return r.pass; }); pass.catch(() => { if (this.pass === pass) this.pass = null; });
  }
  /** Somebody who may have played before, here or elsewhere: their best run comes along. */
  private welcome(me: Me, sent: Sent, other = false) { this.keep(me, sent, other); reached(Math.max(this.sent.metres, ...this.owed().filter((o) => o.name === me.name).map((o) => o.metres))); }
  /** Takes a new name. Gives back what is wrong with it, or nothing when it is now the player's own. */
  async claim(name: string): Promise<string | null> {
    if (!goodName(name)) return NAME_RULE; this.look(); if (this.me?.code && this.me.name === name) return null;
    const ask = ++this.asks;
    try { const p = await this.ask<Me & Sent>('name', { name, code: this.codeFor(name) }); if (ask !== this.asks) return null; this.welcome(p, p); }
    catch (e) {
      if (ask !== this.asks) return null; if ((e as Refused).status) return (e as Refused).message;
      // Without the internet a first name is kept here, and asked for once the server can be reached. One that is sure is not given up for it.
      if (this.me?.code) return `${SILENT}. Without it only ${this.me.name} can play here`; this.keep({ name });
    }
    void this.send(); return null;
  }
  /** The same player on another device. */
  async back(name: string, code: string): Promise<string | null> {
    const ask = ++this.asks;
    try { const p = await this.ask<{ name: string } & Sent>('back', { name, code }); if (ask !== this.asks) return null; this.welcome({ name: p.name, code }, p, true); void this.send(); return null; }
    catch (e) { return (e as Refused).message; }
  }
  /** The question for a name was left: whatever is still answered, the player stays who it is. */
  stay() { this.asks++; }

  /** Sends the best run if the server does not have it yet, and tries again by itself if that fails. Gives back a sentence only if the player has to do something. */
  send(): Promise<string | null> { return this.sending ??= this.sendAll().finally(() => { this.sending = null; }); }
  /** Tries again after so many seconds, or earlier if that was planned already. */
  private again(seconds: number) {
    const due = Date.now() + seconds * 1000; if (due >= this.due) return; clearTimeout(this.timer); this.due = due;
    this.timer = setTimeout(() => { this.due = Infinity; void this.send(); }, seconds * 1000);
  }
  /** When a run that was not taken may be sent again; the longer nobody answers, the rarer. */
  private later(e: Refused) {
    if (e.message === 'This run began too long ago') { this.pass = null; stored('pass', null, true); }
    this.again(e.wait ? e.wait + 1 : Math.min(30, 2 ** this.tries++) * 60);
  }
  private async post(who: Me, metres: number, style: number) { this.begin(23.9); return this.ask<Sent>('run', { ...who, pass: await this.pass, metres, style }); }
  private async sendAll(): Promise<string | null> {
    if (!this.at) return null; clearTimeout(this.timer); this.due = Infinity;
    for (const o of this.owed()) {
      const done = () => stored('owed', this.owed().filter((x) => x.name !== o.name), true);
      try { await this.post({ name: o.name, code: o.code }, o.metres, o.style); done(); } catch (e) { const r = e as Refused; if (r.status === 400 || r.message.startsWith('Name and code')) done(); else this.later(r); }
    }
    // Again if the player or the best run has changed in the meantime, but not for ever.
    for (let round = 0; round < 6; round++) {
      this.look(); const me = this.me, turn = this.turn, gone = () => turn !== this.turn || real(stored('me', this.me))?.name !== me!.name; let naming = false;
      if (!me) return null;
      try {
        if (!me.code) { naming = true; const given = await this.ask<Me & Sent>('name', { name: me.name, code: this.codeFor(me.name) }); if (gone()) continue; this.welcome(given, given); continue; }
        if (!this.waits) { this.tries = 0; return null; }
        const sent = await this.post(me, best.distance, this.style()); if (gone()) continue;
        stored('sent', this.sent = sane(sent), true); reached(sent.metres);
      } catch (e) {
        if (gone()) continue; const r = e as Refused;
        // The server knows neither this code nor, perhaps, this name: it is asked for anew, and whether it is still free shows then.
        if (r.message.startsWith('Name and code')) { this.keep({ name: me.name }); continue; }
        if (r.status === 409 || r.status === 400) return naming ? r.message : null;
        this.later(r); return null;
      }
    }
    this.again(300); return null;
  }
  /** The best of the world, the player among them even if the list was made a moment ago. */
  async top(): Promise<Line[]> {
    const { top } = await this.ask<{ top: Line[] }>('top'), me = this.me, mine = me?.code ? this.sent.metres : 0;
    const list = top.filter((l) => l.name !== me?.name || l.metres >= mine); if (me && mine && !list.some((l) => l.name === me.name) && (list.length < 100 || mine > list.at(-1)!.metres)) list.push({ name: me.name, metres: mine, style: 0 });
    return list.sort((a, b) => b.metres - a.metres).slice(0, 100);
  }
  /** The best runs on this device. */
  own(): Run[] { return runs; }
}
