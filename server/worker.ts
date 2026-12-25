// The server of the leaderboard: a Cloudflare Worker with a D1 database. The game itself is plain files next to it.
//   POST /api/name  { name, code }                a new player      → { name, code }   (asking again with the same code is fine: an answer may get lost)
//   POST /api/back  { name, code }                the same player on another device → { name, metres, rank }
//   POST /api/start { }                           a pass that tells when somebody began to play → { pass }
//   POST /api/run   { name, code, pass, metres, style }  a new best run → { metres, rank }
//   GET  /api/top                                 the best hundred  → { top: [{ name, metres, style }] }

interface Statement { bind(...values: unknown[]): Statement; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }>; run(): Promise<{ meta: { changes: number } }> }
export interface Env {
  DB: { prepare(sql: string): Statement };
  /** Cloudflare counts how often one place asks; without it (on this computer) nobody is slowed down. */
  CALM?: { limit(what: { key: string }): Promise<{ success: boolean }> };
}
interface Player { id: number; name: string; code: string; metres: number }

/** How many places the list shows, up to which rank is counted, names from one place in a day, and the longest a pass is good for. */
const TOP = 100, COUNTED = 200, LONGEST = 600, NAMES = 20, PASS_LASTS = 24 * 3600e3;
/** Nobody can be faster than this for a whole run, in metres for every second; the first metres are free. */
const FASTEST = 45, FREE = 300;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** 3 to 16 letters, numbers and single _ or - between them. */
export const goodName = (name: unknown): name is string => typeof name === 'string' && name.length >= 3 && name.length <= 16 && /^[A-Za-z0-9]+(?:[_-][A-Za-z0-9]+)*$/.test(name);
const BAD = /fuck|shit|cunt|nigg|faggot|hitler|nazi|rape|porn|whore|bitch|admin|moderator|voidrush/;
const rude = (name: string) => BAD.test(name.toLowerCase().replace(/[_-]/g, '').replace(/0/g, 'o').replace(/[1!]/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's'));

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const bytes = (s: string) => new TextEncoder().encode(s);
const sign = async (secret: string, text: string) => hex(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), bytes(text)));
/** Compares without telling by its speed how much was right. */
const same = (a: string, b: string) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % Math.max(1, b.length)); return d === 0; };

/** The downloaded game calls from here. Pages of other people may not use the server through their visitors. */
const APP = 'app://game', DOOR = { 'access-control-allow-origin': APP, vary: 'Origin' };

/** `wait`: the same would be believed after so many seconds. */
class Refusal extends Error { status: number; wait?: number; constructor(status: number, message: string, wait?: number) { super(message); this.status = status; this.wait = wait; } }
const answer = (body: unknown, status = 200, keep = 0) => new Response(JSON.stringify(body), { status, headers: {
  'content-type': 'application/json', 'cache-control': keep ? `public, max-age=${keep}` : 'no-store', ...DOOR, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" } });

let known: string | null = null;
/** Everybody sees the same list: the database is asked for it once a minute, not by every player. */
let list: { at: number; top: unknown[] } | null = null; const FRESH = 60e3;
/** Made by the database itself the first time it is needed, so that nobody has to set or keep it. */
async function secretOf(env: Env) {
  if (known) return known;
  await env.DB.prepare('INSERT OR IGNORE INTO secret (id, value) VALUES (1, ?)').bind(hex(crypto.getRandomValues(new Uint8Array(32)).buffer)).run();
  return (known = (await env.DB.prepare('SELECT value FROM secret WHERE id = 1').first<{ value: string }>())!.value);
}
/** For tests: another database has another secret. */
export const forget = () => { known = null; list = null; };

async function body(req: Request): Promise<Record<string, unknown>> {
  if (Number(req.headers.get('content-length') ?? 0) > LONGEST) throw new Refusal(413, 'Too much');
  // The length may be a lie: reading stops as soon as it is too much.
  const reader = req.body?.getReader(), read = new TextDecoder(); let text = '', size = 0;
  if (reader) for (let part = await reader.read(); !part.done; part = await reader.read()) { if ((size += part.value.length) > LONGEST) { await reader.cancel(); throw new Refusal(413, 'Too much'); } text += read.decode(part.value, { stream: true }); }
  try { const v: unknown = JSON.parse(text || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>; } catch { /* below */ }
  throw new Refusal(400, 'Not understood');
}
const bare = (code: unknown) => (typeof code === 'string' ? code.toUpperCase().replace(/[^A-Z0-9]/g, '') : '');
/** The player who knows the code. The answer never tells whether the name or the code was wrong. */
async function player(env: Env, b: Record<string, unknown>): Promise<Player> {
  const code = bare(b.code);
  const p = goodName(b.name) && code ? await env.DB.prepare('SELECT id, name, code, metres FROM players WHERE name = ?').bind(b.name).first<Player>() : null;
  if (!p || !same(p.code, await sign(await secretOf(env), `code ${code}`))) throw new Refusal(403, 'Name and code do not belong together');
  return p;
}
/** The place in the world of somebody who came so far; null: further down than is counted. */
async function rankOf(env: Env, metres: number) {
  const above = await env.DB.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM players WHERE metres > ? LIMIT ?)').bind(metres, COUNTED).first<{ n: number }>();
  return above!.n < COUNTED ? above!.n + 1 : null;
}
const whole = (v: unknown, most: number) => { if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > most) throw new Refusal(400, 'Not a possible run'); return v; };

/** One home: with the new long addresses it has billions of them, all with the same first half. */
export const home = (ip: string) => {
  if (!ip.includes(':')) return ip;
  const [a, b] = ip.toLowerCase().split('::'), left = a ? a.split(':') : [], right = b ? b.split(':') : [];
  const all = b === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':');
};

async function newName(env: Env, req: Request, now: number) {
  const { name, code: wish } = await body(req), own = bare(wish), brought = own.length === 12 && [...own].every((x) => LETTERS.includes(x));
  if (!goodName(name)) throw new Refusal(400, 'Use 3 to 16 letters or numbers');
  if (rude(name)) throw new Refusal(400, 'Please choose another name');
  // Somebody who asks again, because the answer got lost or somebody else has played in between, is not a new player.
  if (brought) { const p = await player(env, { name, code: own }).catch(() => null); if (p) return answer({ name: p.name, code: own.replace(/(.{4})(?=.)/g, '$1-'), metres: p.metres, rank: await rankOf(env, p.metres) }); }
  const secret = await secretOf(env), day = Math.floor(now / 864e5), place = (await sign(secret, `place ${day} ${home(req.headers.get('cf-connecting-ip') ?? '')}`)).slice(0, 24);
  const gate = await env.DB.prepare('SELECT names FROM gate WHERE place = ? AND day = ?').bind(place, day).first<{ names: number }>();
  if (gate && gate.names >= NAMES) throw new Refusal(429, 'Too many new names today. Try again tomorrow');
  const code = brought ? own : [...crypto.getRandomValues(new Uint8Array(12))].map((x) => LETTERS[x % 32]).join('');
  // The database decides: of two who ask at the same moment only one gets it.
  const { meta } = await env.DB.prepare('INSERT OR IGNORE INTO players (name, code, made) VALUES (?, ?, ?)').bind(name, await sign(secret, `code ${code}`), now).run();
  if (!meta.changes) throw new Refusal(409, 'This name is already taken');
  await env.DB.prepare('INSERT INTO gate (place, day, names) VALUES (?, ?, 1) ON CONFLICT (place, day) DO UPDATE SET names = names + 1').bind(place, day).run();
  if (!gate) await env.DB.prepare('DELETE FROM gate WHERE day < ?').bind(day).run();
  return answer({ name, code: code.replace(/(.{4})(?=.)/g, '$1-') });
}

async function newRun(env: Env, req: Request, now: number) {
  const b = await body(req), metres = whole(b.metres, 1e6), style = whole(b.style, 1e8), [from, mark] = String(b.pass ?? '').split('.');
  if (!mark || !/^\d{12,14}$/.test(from) || !same(mark, await sign(await secretOf(env), `pass ${from}`))) throw new Refusal(403, 'Not a possible run');
  const played = (now - Number(from)) / 1000; if (played * 1000 > PASS_LASTS) throw new Refusal(403, 'This run began too long ago');
  if (metres > FREE + FASTEST * played) throw new Refusal(403, 'Not a possible run', Math.ceil((metres - FREE) / FASTEST - played));
  const p = await player(env, b);
  // Only what is better is written.
  if (metres > p.metres) { await env.DB.prepare('UPDATE players SET metres = ?, style = ?, ran = ? WHERE id = ? AND metres < ?').bind(metres, style, now, p.id, metres).run(); list = null; }
  const best = Math.max(metres, p.metres); return answer({ metres: best, rank: await rankOf(env, best) });
}

export async function handle(req: Request, env: Env, now = Date.now()): Promise<Response> {
  const { pathname, origin } = new URL(req.url), what = `${req.method} ${pathname}`, from = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...DOOR, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, POST', 'access-control-max-age': '86400' } });
  try {
    if (from && from !== origin && from !== APP) throw new Refusal(403, 'Only the game may ask');
    if (req.method === 'POST' && env.CALM && !(await env.CALM.limit({ key: home(req.headers.get('cf-connecting-ip') ?? '') })).success) throw new Refusal(429, 'Too many at once. Wait a minute');
    if (what === 'GET /api/top') {
      if (!list || now - list.at > FRESH) list = { at: now, top: (await env.DB.prepare('SELECT name, metres, style FROM players WHERE metres > 0 ORDER BY metres DESC, ran LIMIT ?').bind(TOP).all()).results };
      return answer({ top: list.top }, 200, 20);
    }
    if (what === 'POST /api/start') return answer({ pass: `${now}.${await sign(await secretOf(env), `pass ${now}`)}` });
    if (what === 'POST /api/name') return await newName(env, req, now);
    if (what === 'POST /api/back') { const { name, metres } = await player(env, await body(req)); return answer({ name, metres, rank: await rankOf(env, metres) }); }
    if (what === 'POST /api/run') return await newRun(env, req, now);
    return answer({ error: 'Not found' }, 404);
  } catch (e) {
    if (e instanceof Refusal) return answer({ error: e.message, wait: e.wait }, e.status);
    console.error(e); return answer({ error: 'The leaderboard rests for a moment. Try again later' }, 503);
  }
}

export default { fetch: (req: Request, env: Env) => handle(req, env) };
