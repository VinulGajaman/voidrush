// @ts-expect-error The game itself never uses node, so its types are not installed.
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { asked } from '../src/game/query';

it('plays as always when another site has hung something onto the link', () => { expect(asked('?fbclid=abc&utm_source=x&gclid=1&ref=y').size).toBe(0); expect(asked('').size).toBe(0); expect(asked('?fbclid=abc&map=forest').toString()).toBe('map=forest'); });
it('knows every check there is', () => {
  const names = new Set<string>(); for (const f of readdirSync('src', { recursive: true }) as string[]) if (f.endsWith('.ts')) for (const m of (readFileSync(`src/${f}`, 'utf8') as string).matchAll(/\bquery\.(?:has|get)\('([^']+)'\)/g)) names.add(m[1]);
  expect(names.size).toBeGreaterThan(20); for (const n of names) expect(asked(`?${n}=1`).get(n), n).toBe('1');
});
