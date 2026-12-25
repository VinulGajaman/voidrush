import { W, block, flow, recipe, renamed, roof, RECIPES, type Recipe } from './pieces';
import type { Box, Cue } from './types';

// The trail through the forest. Most of it asks for the same moves as the roofs, on other things: logs to vault, trunks to slide
// under, rock faces to run along, vines to swing on. `as` tells the drawing code what a box is here.

/** Under a leaning giant, into the hollow of a fallen one, and out at its other end. */
const hollow = recipe('hollow', 2, () => 62, 0, (v, r) => {
  const a = r.at(18, 16, 22), b = a + r.at(20, 16, 26), low = r.is(0.6);
  return {
    length: b + 20,
    boxes: [
      roof(0, b + 20), block(-W, -1.75, 0, 3.1, a, b, { as: 'hollow' }), block(1.75, W, 0, 3.1, a, b, { as: 'hollow' }), block(-W, W, 3.1, 4.3, a, b, { look: 'beam', as: 'hollow' }),
      ...(low ? [block(-1.75, 1.75, 0.95, 3.1, a + 9, a + 9.7, { look: 'beam', as: 'roots' })] : [block(-1.75, 1.75, 0, 0.8, a + 9, a + 9.7, { as: 'log' })]),
    ],
    cues: [{ s: 1, x: 0 }, low ? { s: a + 8.7 - 0.25 * v, press: 'down' } : { s: a + 8.7 - 0.12 * v, press: 'jump' }],
  };
});

/** Through the curtain of a waterfall, along the dark passage behind it, and out through a second one. */
const falls = recipe('falls', 2, () => 66, 0, (v, r) => {
  const a = r.at(22, 20, 25), b = a + r.at(18, 15, 22), x = r.at(0, -1.2, 1.2);
  return {
    length: b + 22,
    boxes: [
      roof(0, b + 22), block(-W, x - 2.3, 0, 4.2, a, b, { look: 'wall', as: 'cave' }), block(x + 2.3, W, 0, 4.2, a, b, { look: 'wall', as: 'cave' }), block(-W, W, 4.2, 9.5, a, b, { look: 'ceiling', as: 'cave' }),
      block(-W, W, 0, r.at(0.85, 0.75, 0.9), a + 9, a + 9.8, { as: 'log' }),
    ],
    cues: [{ s: 1, x }, { s: a + 8.7 - 0.12 * v, press: 'jump' }, { s: b + 2, x: 0 }],
  };
});

/** Rocks in a wide stream: from one to the next, never into the water. */
const stones = recipe('stones', 4, () => 60, 0, (v, r) => {
  const n = r.plain ? 2 : 2 + r.of(2), boxes: Box[] = [roof(0, 15)], cues: Cue[] = [{ s: 1, x: 0 }, { s: 14.7, press: 'jump' }];
  let s = 15;
  for (let k = 0; k < n; k++) { const a = s + r.at(0.44, 0.4, 0.48) * v, b = a + r.at(5.4, 4.6, 6.4), w = r.at(1.7, 1.5, 2.1), y = r.at(-0.2, -0.35, -0.1); boxes.push(block(-w, w, y - 9, y, a, b, { as: 'stone' })); cues.push({ s: b - 0.3, press: 'jump' }); s = b; }
  const on = s + r.at(0.42, 0.38, 0.45) * v; boxes.push(roof(on, on + 24, -0.2));
  return { rise: -0.2, length: on + 24, boxes, cues };
});

/** Trees bend over the trail from both sides until their branches meet: a green tunnel with things in the way. */
const arbor = recipe('arbor', 1, () => 80, 0, (v, r) => {
  const f = flow(v, r, 24, 0, r.plain ? 2 : 2 + r.of(2)), end = f.end + 20;
  return { length: end, boxes: [roof(0, end), ...f.boxes], cues: f.cues };
}, false);

/** A giant beside the trail gives way and falls right across it. There is just room to slide under it. */
const timber = recipe('timber', 3, () => 72, 0, (v, r) => {
  const a = r.at(45, 43, 49);
  return { length: a + 26, boxes: [roof(0, a + 26), block(-W, W, 0.95, 2.35, a, a + 1.4, { look: 'beam', as: 'timber' })], cues: [{ s: 1, x: 0 }, { s: a - 0.3 - 0.25 * v, press: 'down' }] };
});

/** The slope above lets go: two boulders come to rest on the trail, two more fly over it. */
const rockslide = recipe('rockslide', 3, () => 122, 0, (_v, r) => {
  const a = r.at(54, 52, 57), b = a + r.at(18, 16.5, 21), w = r.at(3, 2.8, 3.3), q = r.at(2.8, 2.7, 3.2), h = r.at(2.4, 2.2, 2.7), g = r.at(2.3, 2.2, 2.6);
  return {
    length: b + 40,
    boxes: [roof(0, b + 40), block(-0.4 - w, -0.4, 0, h, a, a + w * 0.92, { as: 'boulder' }), block(0.4, 0.4 + q, 0, g, b, b + q * 0.92, { as: 'boulder' })],
    cues: [{ s: 4, x: 1.9 }, { s: a + w + 1, x: -1.9 }, { s: b + q + 4, x: 0 }],
  };
});

/** The trunk of a dead tree leans over the gorge; it tips over just in time. */
const by = (name: string) => RECIPES.find((r) => r.name === name)!;
// What a run has not shown for long comes in this order, so the great moments stand first.
export const WOODS: readonly Recipe[] = [
  timber, rockslide, falls, arbor, hollow, stones,
  renamed(by('hurdles'), 'logs'), renamed(by('ducts'), 'under'), renamed(by('incline'), 'hill'), renamed(by('drop'), 'cliff'), renamed(by('wallrun'), 'rockwall'), renamed(by('slant'), 'mudslide'),
  renamed(by('climb'), 'ledges'), renamed(by('ledge'), 'overhang'), renamed(by('bars'), 'branch'), renamed(by('rope'), 'vine'), renamed(by('zipline'), 'cable'), renamed(by('dive'), 'gapdive'),
  renamed(by('billboard'), 'falling'), renamed(by('planks'), 'oldbridge'), renamed(by('girder'), 'balance'), by('leap'),
];
