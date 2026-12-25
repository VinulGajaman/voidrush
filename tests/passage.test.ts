import { expect, test } from 'vitest';
import { came, LEAD, REACH, wildAt } from '../src/game/passage';

const each = (f: (u: number) => void) => { for (let u = 0; u <= 104; u += 0.5) f(u); };

test('far ahead the passage still is what it was, and behind the runner it is what it will be', () => {
  for (const toWild of [true, false]) each((u) => {
    expect(wildAt(u, u - LEAD - 1, toWild)).toBeCloseTo(toWild ? 0 : 1);
    if (toWild ? u >= 34 : u <= 22) expect(wildAt(u, u + REACH, toWild)).toBeCloseTo(1);
    if (toWild ? u <= 2 : u >= 54) expect(wildAt(u, u + REACH, toWild)).toBeCloseTo(0);
  });
});

test('nothing jumps: one step forward changes a place only a little, and never back again', () => {
  for (const toWild of [true, false]) each((u) => { for (let eye = u - 30, was = wildAt(u, eye, toWild); eye < u + 10; eye += 0.1) { const is = wildAt(u, eye, toWild); expect(Math.abs(is - was)).toBeLessThan(0.02); expect(toWild ? is - was : was - is).toBeGreaterThanOrEqual(-1e-9); was = is; } });
});

test('the change is over before one stands in it', () => { each((u) => expect(came(u, u)).toBe(1)); });
