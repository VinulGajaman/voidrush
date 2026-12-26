import type { Input } from '../sim/types';

const LEFT = ['KeyA', 'ArrowLeft'], RIGHT = ['KeyD', 'ArrowRight'], UP = ['KeyW', 'ArrowUp'];
const DOWN = ['KeyS', 'ArrowDown', 'ShiftLeft', 'ShiftRight'];

/** Keyboard and mouse. Presses are kept until a simulation step has used them, so none is lost in slow motion. */
export class Controls {
  readonly input: Input = { steer: 0, jump: false, down: false, up: false };
  lookX = 0;
  lookY = 0;
  /** B or the middle mouse button is held: look back over the shoulder. */
  get back() { return this.held.has('KeyB') || this.held.has('Mouse1'); }
  /** At the wheel and in the air the keys work as long as they are held. */
  driving = false;
  /** A run is going on: the mouse belongs to the game. */
  free = false;
  onKey: (code: string) => void = () => {};
  private held = new Set<string>();
  /** The side that was pressed last. Whoever changes from one key to the other has both down for a moment: then the new one counts. */
  private newest = 0;

  constructor(canvas: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code) && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLButtonElement)) e.preventDefault();
      if (e.repeat) {
        // Space held down from a fall must not press the focused button.
        if (e.code === 'Space') e.preventDefault();
        return;
      }
      this.held.add(e.code); if (LEFT.includes(e.code)) this.newest = -1; else if (RIGHT.includes(e.code)) this.newest = 1;
      if (e.code === 'Space') this.input.jump = true;
      if (DOWN.includes(e.code)) this.input.down = true;
      this.onKey(e.code);
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    canvas.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); this.held.add('Mouse1'); } });
    addEventListener('mouseup', (e) => { if (e.button === 1) this.held.delete('Mouse1'); });
    addEventListener('blur', () => this.clear());
    // Should the browser keep the mouse for itself, looking round still works as far as the window goes.
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas && !this.free) return;
      this.lookX += e.movementX;
      this.lookY += e.movementY;
    });
  }

  read(): Input {
    const any = (keys: string[]) => keys.some((k) => this.held.has(k));
    const left = any(LEFT), right = any(RIGHT); this.input.steer = left && right ? this.newest : Number(right) - Number(left);
    this.input.up = any(UP) || (this.driving && this.held.has('Space')); if (this.driving) this.input.down = any(DOWN);
    return this.input;
  }
  get steer() { return this.input.steer; }
  get up() { return this.input.up; }
  get jumping() { return this.held.has('Space'); }
  get sinking() { return DOWN.some((k) => this.held.has(k)); }
  /** Call after each step. */
  used() { this.input.jump = this.input.down = false; }
  clear() { this.held.clear(); this.used(); this.lookX = this.lookY = 0; }
}
