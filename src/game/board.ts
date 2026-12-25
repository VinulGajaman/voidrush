import { ONLINE } from '../maker';
import { best, runs, stored, type Run } from './settings';

/** One line of the list of the world. */
export interface Line { name: string; metres: number; style: number }
interface Me { name: string; code?: string }
/** What is sent if the server does not know better; the same rule stands in server/worker.ts. */
export const goodName = (name: string) => name.length >= 3 && name.length <= 16 && /^[A-Za-z0-9]+(?:[_-][A-Za-z0-9]+)*$/.test(name);
export const NAME_RULE = 'Use 3 to 16 letters or numbers. _ and - may stand between them';

class Refused extends Error { constructor(message: string, readonly status: number) { super(message); } }

/** Only a proper name and code ever reach the page, whoever wrote them into the store. */
const real = (me: Me | null): Me | null => me && typeof me.name === 'string' && goodName(me.name) ? { name: me.name, ...(typeof me.code === 'string' && /^[A-Z0-9 -]{12,20}$/i.test(me.code) ? { code: me.code } : {}) } : null;

/**
 * The player's name and the list of the world. Everything works without the internet too: the name is then only kept here,
 * and the best run waits until it can be sent.
 */
export class Board {
  /** Where the server is: next to the web game, or at its address for the .exe. Without one there is only the own list. */
  private at = import.meta.env.MODE === 'web' ? `${location.origin}/api/` : ONLINE ? `${ONLINE}/api/` : '';
  private pass: Promise<string> | null = null; private passAt = 0;
  me = real(stored<Me | null>('me', null));
  /** The best run the server knows of, and the place in the world it was worth; no place means further down than it counts. */
  sent = stored<{ metres: number; rank: number | null }>('sent', { metres: 0, rank: null });
  get online() { return !!this.at; }

  private async ask<T>(what: string, data?: object): Promise<T> {
    if (!this.at) throw new Refused('The leaderboard is not online yet', 0);
    let r: Response;
    try { r = await fetch(this.at + what, { method: data ? 'POST' : 'GET', body: data && JSON.stringify(data), signal: AbortSignal.timeout(8000) }); } catch { throw new Refused('No connection to the leaderboard', 0); }
    const known = r.headers.get('content-type')?.includes('json') ? await r.json() as T & { error?: string } : null;
    if (!r.ok || !known) throw new Refused(known?.error ?? 'No connection to the leaderboard', known ? r.status : 0);
    return known;
  }
  private keep(given: Me, sent = { metres: 0, rank: null as number | null }) { const me = real(given); if (!me) throw new Refused('No connection to the leaderboard', 0); stored('me', this.me = me, true); stored('sent', this.sent = sent, true); }

  /** A pass shows the server when somebody began to play. One lasts for a whole evening. */
  begin() {
    if (!this.at || (this.pass && Date.now() - this.passAt < 20 * 3600e3)) return;
    this.passAt = Date.now(); this.pass = this.ask<{ pass: string }>('start', {}).then((r) => r.pass); this.pass.catch(() => { this.pass = null; });
  }
  /** Takes a new name. Gives back what is wrong with it, or nothing when it is now the player's own. */
  async claim(name: string): Promise<string | null> {
    if (!goodName(name)) return NAME_RULE;
    try { this.keep(await this.ask<Me>('name', { name })); void this.send(); return null; }
    // Without the internet the name is kept here, and asked for once the server can be reached.
    catch (e) { if ((e as Refused).status) return (e as Refused).message; this.keep({ name }); return null; }
  }
  /** The same player on another device. */
  async back(name: string, code: string): Promise<string | null> {
    try { const p = await this.ask<{ name: string; metres: number }>('back', { name, code }); this.keep({ name: p.name, code }, { metres: p.metres, rank: null }); void this.send(); return null; }
    catch (e) { return (e as Refused).message; }
  }
  /** Sends the best run if the server does not have it yet. Gives back a sentence only if the player has to do something. */
  async send(): Promise<string | null> {
    if (!this.at || !this.me) return null;
    try {
      if (!this.me.code) { const { name } = this.me; this.keep(await this.ask<Me>('name', { name })); }
      if (best.distance <= this.sent.metres) return null;
      this.begin(); const pass = await this.pass, run = runs.find((r) => r.metres === best.distance);
      const { metres, rank } = await this.ask<{ metres: number; rank: number | null }>('run', { ...this.me, pass, metres: best.distance, style: run?.style ?? 0 });
      stored('sent', this.sent = { metres, rank }, true); return null;
    } catch (e) { const { status, message } = e as Refused; return status === 409 ? message : null; }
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
