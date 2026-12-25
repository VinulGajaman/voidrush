import type { WebGPURenderer } from 'three/webgpu';
import type { Game } from '../main';
import type { Bot } from '../sim/bot';
import type { Controls } from './input';
import type { Picture } from './picture';

const FPS = 60;
type Keep = { keep(name: string, bytes: Uint8Array): Promise<void> };

/**
 * &reel=<shot>|<shot>…: films the game for a trailer, every picture exactly 1/60 s after the last one, however long it takes to draw.
 * A shot is name;areas (a,b or -);weather;seed;from which metre, or the state it waits for;seconds;words (flip, dive, chase, outside).
 * Next to the film stands what happened and when, for the sound.
 */
export async function reel(game: Game, renderer: WebGPURenderer, look: Picture, controls: Controls, query: URLSearchParams, states: Record<string, (r: Game['runner']) => boolean>) {
  const shell = window.shell as unknown as Keep, device = (renderer.backend as unknown as { device: GPUDevice }).device, canvas = renderer.domElement, done: unknown[] = [];
  // Drawn larger than it is kept: that makes thin lines clean.
  const small = new OffscreenCanvas(1920, 1080).getContext('2d', { alpha: false })!; small.imageSmoothingQuality = 'high';
  // &wide=1920&scale=0.85: exactly what a player sees.
  const WIDE = Number(query.get('wide') ?? 2560), HIGH = (WIDE * 9) / 16;
  renderer.setPixelRatio(1); renderer.setSize(WIDE, HIGH, false); look.setScale(Number(query.get('scale') ?? 1)); game.camera.aspect = WIDE / HIGH;
  // The arrows of the flight are for players, not for a film.
  const { guide } = game.world as unknown as { guide: { update(): void; reset(): void } }; guide.reset(); guide.update = () => {};
  for (const line of query.get('reel')!.split('|')) {
    const [name, areas, weather, seed, from, seconds, words = ''] = line.split(';'), events: [number, string, number, number][] = [], bits: Uint8Array[] = [];
    game.only = areas === '-' ? undefined : areas.split(','); game.world.weather.choose(weather, true);
    game.seat.outside = words.includes('outside'); game.begin(Number(seed), true); if (game.bot) game.bot.habit = (/flip|dive/.exec(words)?.[0] ?? null) as Bot['habit'];
    const pace = Number(/x([\d.]+)/.exec(words ?? '')?.[1] ?? 1);   // x0.4: a high-speed camera, 40 % of the speed
    let n = -1, wrong = ''; const start = Number(from), begun = start === start ? () => game.runner.s >= start : () => (Object.hasOwn(states, from) ? states[from] : (r: Game['runner']) => r.mode === from)(game.runner);
    game.onEvent = (e) => { if (n >= 0) { const what = e as { type: string; what?: string; k?: number; x?: number }; events.push([n, what.type + (what.what ? ':' + what.what : ''), +(what.k ?? 0).toFixed(2), +(what.x ?? 0).toFixed(1)]); } };
    const film = new VideoEncoder({ output: (c) => { const b = new Uint8Array(c.byteLength); c.copyTo(b); bits.push(b); }, error: (e) => { wrong = String(e); } });
    film.configure({ codec: 'avc1.640034', width: 1920, height: 1080, framerate: FPS, bitrate: 90e6, latencyMode: 'quality', hardwareAcceleration: 'prefer-hardware', avc: { format: 'annexb' } });
    const track: number[][] = [];
    for (let warm = 0; n < Number(seconds) * FPS && game.runner.time < 160 && game.runner.mode !== 'dead' && !wrong;) {
      game.frame((n < 0 ? 1 : pace) / FPS, controls);
      if (n < 0 && !begun()) { if (game.runner.s < start - 6) continue; if (start !== start && warm++ % 6) continue; }
      else n++;
      // &blink=1: the size of the picture changes all the time, which nobody may notice.
      if (query.has('blink') && n > 0 && n % 5 === 0) look.setScale(n % 2 ? 0.75 : 0.85);
      look.lens.update(WIDE / HIGH); game.reflect((n < 0 ? 1 : pace) / FPS); look.render((n < 0 ? 1 : pace) / FPS, game.head.rush, game.jumped, game.slow, game.seat.filmed);
      if (n >= 0) {
        small.drawImage(canvas, 0, 0, 1920, 1080);
        const frame = new VideoFrame(small.canvas, { timestamp: Math.round((n * 1e6) / FPS), duration: Math.round(1e6 / FPS) }); film.encode(frame, { keyFrame: n % 30 === 0 }); frame.close();
        track.push([+game.runner.s.toFixed(2), +game.slow.toFixed(2)]);
      }
      await device.queue.onSubmittedWorkDone(); while (film.encodeQueueSize > 6) await new Promise((go) => setTimeout(go, 1));
    }
    if (!wrong) { await film.flush(); film.close(); }
    const all = new Uint8Array(bits.reduce((a, b) => a + b.length, 0)); let at = 0; for (const b of bits) { all.set(b, at); at += b.length; }
    await shell.keep(`${name}.h264`, all); done.push({ name, frames: n + 1, wrong, mode: game.runner.mode, cause: game.runner.cause, events, track });
  }
  return { done };
}
