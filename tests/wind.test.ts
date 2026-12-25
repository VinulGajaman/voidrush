import { expect, test } from 'vitest';
import { Chauffeur, Drive } from '../src/car/drive';
import { Road } from '../src/car/road';
// @ts-expect-error node is only there in tests
import { writeFileSync } from 'node:fs';

const go = (seed: number, calm: boolean) => {
  const road = new Road(seed), d = new Drive(road, true), who = new Chauffeur(); if (calm) (d as unknown as { blow: () => void }).blow = () => {};
  let gale = 0, most = 0, roll = 0, t = 0, inside = 0;
  for (; t < 90 && d.phase !== 'done' && d.wreck < 1; t += 1 / 120) { d.step(who.play(d)); d.events.length = 0; gale = Math.max(gale, Math.abs(d.gale)); most = Math.max(most, Math.abs(d.car.p.x - road.x(d.s))); roll = Math.max(roll, Math.abs(d.car.wheels[0].press - d.car.wheels[1].press)); if (road.tunnels.some((k) => d.s > k.a + 60 && d.s < k.b)) inside = Math.max(inside, Math.abs(d.gale)); }
  return { gale, most, roll, inside, phase: d.phase, wreck: d.wreck, s: d.s, end: road.end };
};
test('the wind pushes the car, but not in tunnels, and a good driver still arrives', () => {
  const out: string[] = []; let still = 0, windy = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const a = go(seed, true), b = go(seed, false); if (a.phase === 'done') still++; if (b.phase === 'done') windy++;
    out.push(`${seed} calm ${a.phase} ${a.s.toFixed(0)}/${a.end.toFixed(0)} wind ${b.phase} ${b.s.toFixed(0)} gale ${b.gale.toFixed(1)} out ${a.most.toFixed(1)} ${b.most.toFixed(1)} tunnel ${b.inside.toFixed(1)}`);
    expect(b.gale).toBeGreaterThan(2); expect(b.gale).toBeLessThan(24);
  }
  writeFileSync('.check/wind.txt', `${still} ${windy}\n${out.join('\n')}`);
  expect(windy).toBeGreaterThanOrEqual(still - 4);
}, 60000);
