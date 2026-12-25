import type { SimEvent } from '../sim/types';

const POINTS: Record<string, [number, string]> = {
  vault: [50, 'Vault'], slide: [40, 'Slide'], wall: [80, 'Wall run'], mantle: [60, 'Climb'], swing: [80, 'Swing'],
  zip: [120, 'Zipline'], heli: [220, 'Helicopter ride'], wreck: [150, 'Through the wall'], slab: [150, 'Falling roof'], rope: [110, 'Rope swing'], glass: [160, 'Through the glass'],
  panel: [120, 'Billboard run'], plank: [130, 'Breaking bridge'], train: [180, 'On the train'], girder: [110, 'Balance'],
  circle: [150, 'Full circle'], 'flip:front': [120, 'Front flip'], 'flip:back': [140, 'Back flip'], 'flip:left': [140, 'Side flip'], 'flip:right': [140, 'Side flip'], near: [60, 'Close one'],
  'car:near': [80, 'Close pass'], 'car:air': [180, 'Big jump'], 'car:glass': [250, 'Through the tower'],
  'bike:go': [150, 'Rally bike'], 'bike:near': [80, 'Close pass'], 'bike:trick': [200, 'Bike trick'], 'bike:splash': [60, 'Through the stream'],
  'wing:off': [250, 'Wingsuit'], 'wing:near': [120, 'Close flight'], 'wing:lift': [80, 'Warm air'], 'wing:down': [250, 'Perfect landing'],
  'jump:slide': [90, 'Slide jump'], 'jump:dive': [150, 'Dive'], 'jump:wall': [90, 'Wall kick'], 'jump:leap': [200, 'Building leap'],
};

/** Style points for linking different moves. A stumble or a slip ends the chain. */
export class Score {
  points = 0;
  chain = 0;
  label = '';
  /** Goes up whenever there is something new to show. */
  version = 0;
  private last = '';

  add(e: SimEvent) {
    if (e.type === 'stumble' || e.type === 'slip') { this.chain = 0; this.last = ''; return; }
    if (e.type === 'car' && (e.what === 'hit' || e.what === 'wreck')) { this.chain = 0; this.last = ''; return; }
    if (e.type === 'bike' && (e.what === 'bump' || e.what === 'spill')) { this.chain = 0; this.last = ''; return; }
    const key = e.type === 'car' || e.type === 'wing' || e.type === 'bike' ? `${e.type}:${e.what}` : e.type === 'jump' || e.type === 'flip' ? `${e.type}:${e.kind}` : e.type;
    const move = POINTS[key];
    if (!move) return;
    // Repeating one move does not build a chain.
    if (key !== this.last) this.chain = Math.min(10, this.chain + 1);
    this.last = key;
    this.points += move[0] * (e.type === 'flip' && e.big ? 2 : 1) * Math.max(1, this.chain);
    this.label = e.type === 'bike' && e.what === 'trick' && e.k === 1 ? 'Backflip' : move[1];
    this.version++;
  }
}
