# Set aside, not deleted

These parts were taken out of the game on 24 December 2026, because the story changes. They can come back at any time.

- `film/film.mp4`: the intro film (lab, bed, window). Put back: `node scripts/extras.cjs intro on`
- `art/guard.glb`: the security guard. Put back: `node scripts/extras.cjs guard on`
- `film/menu.mp4`: the old video behind the main menu. The menu now shows the live game.

After putting something back, build the game again: `npx vite build`, then `node scripts/package.cjs`.
The scenes the film was made from are still in `film`, `blender` and `art`; the guard's code is `src/game/guard.ts`.

`old/`: the first opening with the credit "Developed by Vinul Gajaman" (`open-with-name.mp4`) and the script that made it (`open.py`). Replaced by the new logo intro on 25 December 2026.
