import { BASICS, type Cap, type Lesson } from '../sim/lesson';
import type { Input } from '../sim/types';

const CAPS: Cap[] = ['W', 'A', 'S', 'D', 'Space'], MOVES = CAPS.map((c) => c.toLowerCase());
/** Seconds until "Now run" is gone. */
const GOODBYE = 3.2;

/**
 * The little keyboard of the first run. It lies where the hand lies: the key that is needed is made of light and goes down again and again until
 * the player presses the real one; then it breaks. Only classes and transforms are changed, and only when something is different.
 */
export class Coach {
  private box = document.getElementById('coach')!; private title: HTMLElement; private text: HTMLElement; private steps: HTMLElement; private skip: HTMLElement; private caps: HTMLElement[]; private bars: HTMLElement[];
  private version = -1; private shown = false; private broken = false; private down = 0; private held = -1; private known = -1; private bye = 0; private schooling = false;

  constructor() {
    this.box.innerHTML = `<div class="board">${CAPS.map((c, i) => `<div class="cap ${MOVES[i]}"><i></i><b>${c}</b><u></u>${'<s></s>'.repeat(6)}</div>`).join('')}</div>
      <div class="say"><strong></strong><span></span></div><ol>${BASICS.map(() => '<li></li>').join('')}</ol><p class="skip"><kbd>Enter</kbd>Skip the lesson</p>`;
    const one = (q: string) => this.box.querySelector<HTMLElement>(q)!;
    this.title = one('strong'); this.text = one('.say span'); this.steps = one('ol'); this.skip = one('.skip'); this.caps = [...this.box.querySelectorAll<HTMLElement>('.cap')]; this.bars = [...this.box.querySelectorAll<HTMLElement>('u')];
  }
  /** Gone at once: another run, or the menu. */
  clear() { this.version = -1; this.bye = 0; this.shown = this.broken = false; this.held = -1; this.box.className = ''; this.schooling = false; }

  /** `pressed`: the keys that are down on the real keyboard. */
  update(lesson: Lesson | null, pressed: Pick<Input, 'steer' | 'up'> & { jumping: boolean; sinking: boolean }, dt: number) {
    if (!lesson) { if (this.shown) this.clear(); if (this.bye > 0 && (this.bye -= dt) <= 0) this.box.classList.remove('on'); return; }
    const { task } = lesson;
    if (lesson.version !== this.version) {
      this.version = lesson.version;
      if (task) {
        this.title.textContent = task.title; this.text.textContent = task.text;
        for (const [i, c] of CAPS.entries()) { this.caps[i].classList.toggle('due', task.caps.includes(c)); this.caps[i].classList.toggle('hold', !!task.hold); }
        this.bye = 0; this.box.classList.remove('bye');
      }
      const broken = !!task && lesson.done >= 0; if (broken !== this.broken) this.box.classList.toggle('broken', (this.broken = broken));
      if (!!task !== this.shown) this.box.classList.toggle('on', (this.shown = !!task));
    }
    if (this.shown) {
      const bits = (pressed.up ? 1 : 0) | (pressed.steer < 0 ? 2 : 0) | (pressed.sinking ? 4 : 0) | (pressed.steer > 0 ? 8 : 0) | (pressed.jumping ? 16 : 0);
      if (bits !== this.down) { for (let i = 0; i < 5; i++) if (((bits ^ this.down) >> i) & 1) this.caps[i].classList.toggle('down', !!((bits >> i) & 1)); this.down = bits; }
      const held = Math.round(lesson.held * 50) / 50; if (held !== this.held) { this.held = held; for (const b of this.bars) b.style.transform = `scaleX(${held})`; }
    }
    if (lesson.progress !== this.known) { this.known = lesson.progress; for (let i = 0; i < BASICS.length; i++) this.steps.children[i].classList.toggle('known', lesson.known.has(BASICS[i])); }
    if (lesson.school !== this.schooling) { this.schooling = lesson.school; this.steps.classList.toggle('on', this.schooling); this.skip.classList.toggle('on', this.schooling); }
    if (lesson.finished) { lesson.finished = false; this.title.textContent = 'Now run'; this.text.textContent = 'That was everything you need. How far do you get?'; this.bye = GOODBYE; this.box.classList.remove('broken'); this.box.classList.add('on', 'bye'); this.shown = this.broken = false; }
    else if (this.bye > 0 && (this.bye -= dt) <= 0) this.box.classList.remove('on');
  }
}
