/** Plays a film over the whole window. Any key asks first, a second one (or a click on the words) skips it. */
export class Cinema {
  private stage = document.getElementById('cinema')!;
  private hint = this.stage.querySelector('p')!;
  /** Films are kept whole in memory. Read bit by bit from the game's own files they could break off in the middle, above all the second time. */
  private films = new Map<string, Promise<string>>();

  /** Loads a film ahead, so that it starts at once. */
  prepare(src: string) {
    let film = this.films.get(src);
    if (!film) { film = fetch(import.meta.env.BASE_URL + src).then(async (r) => { if (!r.ok) throw new Error(`${src}: ${r.status}`); return URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'video/mp4' })); }); film.catch(() => this.films.delete(src)); this.films.set(src, film); }
    return film;
  }
  /** `behind` runs once the film covers everything; the promise ends when the film is over, skipped or cannot be played. */
  async play(src: string, volume: number, behind: () => void): Promise<void> {
    const { stage, hint } = this, v = document.createElement('video'); v.playsInline = true; v.disablePictureInPicture = true; v.volume = Math.min(1, volume);
    stage.querySelector('video')?.remove(); stage.prepend(v); stage.hidden = false; stage.classList.remove('leaving'); hint.classList.remove('on');
    await new Promise<void>((done) => {
      let over = false, asked = 0, ran = false;
      const run = () => { if (!ran) { ran = true; behind(); } };
      const end = () => { if (over) return; over = true; document.body.classList.remove('asks'); for (const [t, f] of ears) removeEventListener(t, f as EventListener); run(); done(); };
      const leave = () => { if (over || stage.classList.contains('leaving')) return; stage.classList.add('leaving'); const from = v.volume, t0 = performance.now(), soft = setInterval(() => { const k = Math.min(1, (performance.now() - t0) / 350); v.volume = from * (1 - k); if (k === 1) { clearInterval(soft); end(); } }, 16); };
      const ask = (e: Event) => {
        const key = (e as KeyboardEvent).code; if ((e as KeyboardEvent).repeat || /^(Alt|Control|Shift|Meta|F\d)/.test(key ?? '')) return; e.preventDefault();
        if (v.paused && !v.ended) { void v.play().catch(() => {}); return; }
        const now = performance.now(); if (now - asked < 3500 && now - asked > 120) { leave(); return; }
        asked = now; hint.classList.add('on'); setTimeout(() => { if (performance.now() - asked > 3400) hint.classList.remove('on'); }, 3500);
      };
      const away = () => { if (!over) v.pause(); }, home = () => { if (!over) void v.play().catch(() => {}); };
      const ears: [string, unknown][] = [['keydown', ask], ['pointerdown', ask], ['blur', away], ['focus', home]];
      for (const [t, f] of ears) addEventListener(t, f as EventListener);
      v.addEventListener('ended', end);
      v.addEventListener('error', end);
      // A browser allows sound only after a first click: the loading screen asks for it (`asks`), as it still lies over the film.
      // Only once the film is really on the screen may the game work behind it.
      v.addEventListener('playing', () => setTimeout(run, 250), { once: true });
      this.prepare(src).then((url) => { v.src = url; return v.play(); }).catch((e: Error) => { if (e.name === 'NotAllowedError') { document.body.classList.add('asks'); v.addEventListener('playing', () => document.body.classList.remove('asks'), { once: true }); } else if (e.name !== 'AbortError') end(); });
    });
    stage.hidden = true; v.pause(); v.removeAttribute('src'); v.load(); v.remove(); hint.textContent = SKIP;
  }
}
const SKIP = 'Press again to skip';
