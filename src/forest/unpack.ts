import { layers } from './layers';

// Runs beside the game (see art.ts): one kind of pictures comes in, two big stacks go back.
onmessage = async (e: MessageEvent<[string, number, number, string]>) => {
  const [letter, count, size, base] = e.data, back = postMessage as (what: unknown, give?: Transferable[]) => void;
  try { const two = await layers(letter, count, size, base, () => back('one')); back(two, [two.color.buffer, two.detail.buffer]); } catch (x) { back({ missing: (x as Error).message }); }
};
