import { expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { play } from './play';
import { wristOf } from '../src/game/anatomy';
import { RECIPES } from '../src/sim/pieces';

/**
 * Not what a wrist can do at all, but what looks easy: no picture may be forced for longer than a blink, in any area, with any trick.
 * Hands that carry weight on a flat palm are pushed back further, as in life.
 */
const D = 180 / Math.PI, names = RECIPES.map((r) => r.name).filter((n) => n !== 'drive'), PARTS = 4;
const check = (areas: string[]) => {
  const w = { flex: 0, thumb: 0, turn: 0 }, a = new Vector3(), b = new Vector3(), bad: Record<string, string> = {}; let seen = 0;
  for (const area of areas) for (const habit of area === 'drive' ? [''] as const : ['', 'dive', 'flip'] as const) {
    const runs = [0, 0];
    play([area], { habit, seconds: area === 'drive' ? 22 : 13, until: (r) => !!r.drive && r.drive.phase === 'done' }, ({ r, arms, i, camera }) => {
      if (i < 20) return;
      arms.forEach((arm, n) => {
        seen++; wristOf(w, arm.root, arm.limbs.elbow, arm.limbs.wrist, arm.now, arm.side);
        const [bend, thumb, turn] = [w.flex * D, w.thumb * D, w.turn * D], flat = arm.grip > 0.5 && r.mode !== 'swing' && r.mode !== 'zip';
        // The twist of a nearly straight arm comes from the shoulder.
        const straight = a.copy(arm.limbs.elbow).sub(arm.root).angleTo(b.copy(arm.limbs.wrist).sub(arm.limbs.elbow)) * D < 32;
        const forced = bend > 34 || bend < (flat ? -84 : -50) || thumb > 24 || thumb < -36 || (!straight && (turn > 84 || turn < -72));
        runs[n] = forced ? runs[n] + 1 : 0;
        if (runs[n] > 3) bad[`${area} ${habit} ${r.mode}${r.drive ? ` ${r.drive.phase} ${r.drive.time.toFixed(1)}` : ''} ${arm.side > 0 ? 'right' : 'left'}`] = `bent ${bend.toFixed(0)}, thumb ${thumb.toFixed(0)}, turned ${turn.toFixed(0)}`;
        // A free hand high before the eyes, nearer than this, looks like a giant's.
        const near = a.copy(arm.limbs.wrist).sub(camera.position).length();
        if (arm.grip === 0 && r.mode === 'run' && near < 0.27) bad[`${area} ${habit} near`] = `${(near * 100).toFixed(0)} cm`;
      });
    });
  }
  expect(seen).toBeGreaterThan(500); expect(bad).toEqual({});
};
it('getting in, driving and getting out are easy for the arms', () => check(['drive']), 60000);
for (let p = 0; p < PARTS; p++) it(`every stunt is easy for the arms, part ${p + 1}`, () => check(names.filter((_, i) => i % PARTS === p)), 60000);
