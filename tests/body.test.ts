import { describe, expect, it } from 'vitest';
import { Bone, BufferGeometry, Float32BufferAttribute, Group, Matrix4, MeshStandardMaterial, Quaternion, Scene, Skeleton, SkinnedMesh, Texture, Vector3 } from 'three/webgpu';
import type { Art } from '../src/game/assets';
import { Suit } from '../src/game/suit';

const ARM = (s: number) => new Vector3(0.8 * s, -0.49, -0.35).normalize();
/** The suit's skeleton without its cloth. */
function bare() {
  const at: Record<string, Vector3> = { pelvis: new Vector3(0, -0.76, 0.12), belly: new Vector3(0, -0.56, 0.1), chest: new Vector3(0, -0.2, 0.07) };
  for (const [S, s] of [['L', -1], ['R', 1]] as const) {
    const a = new Vector3(0.19 * s, -0.23, 0.06), h = new Vector3(0.1 * s, -0.76, 0.12);
    for (const n of ['cap', 'arm', 'upper']) at[n + S] = a;
    at['fore' + S] = a.clone().addScaledVector(ARM(s), 0.331);
    for (const n of ['hip', 'thigh']) at[n + S] = h;
    at['shin' + S] = h.clone().setY(-1.2); at['foot' + S] = h.clone().setY(-1.64);
  }
  const names = Object.keys(at), g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([0, 0, 0], 3));
  const mesh = new SkinnedMesh(g, new MeshStandardMaterial());
  mesh.bind(new Skeleton(names.map((n) => Object.assign(new Bone(), { name: n })), names.map((n) => new Matrix4().makeTranslation(at[n].clone().negate()))), new Matrix4());
  const maps = { color: new Texture(), detail: new Texture(), layer: -1 }, group = new Group().add(mesh);
  const suit = new Suit(new Scene(), { suit: group, maps: { plaster: maps } } as unknown as Art);
  const limb = (suit as unknown as { limb: { meshes: SkinnedMesh[] } }).limb.meshes[0].skeleton;
  /** Where a point of the resting suit is after a joint has moved. */
  const moved = (bone: string, p: Vector3) => { const i = limb.bones.findIndex((b) => b.name === bone); return p.clone().applyMatrix4(new Matrix4().multiplyMatrices(limb.bones[i].matrixWorld, limb.boneInverses[i])); };
  return { suit, at, moved };
}

describe('the suit', () => {
  it('keeps sleeves on the arms and trousers on the legs in every pose', () => {
    const { suit, at, moved } = bare(), turn = new Quaternion();
    for (let n = 0; n < 60; n++) {
      const r = (k: number) => Math.sin(n * 7.3 + k * 3.1), side = n % 2 ? 1 : -1, S = side > 0 ? 'R' : 'L';
      const chest = new Quaternion(r(1), r(2), r(3), 2 + r(4)).normalize(), root = new Vector3(r(5), r(6), r(7));
      const d1 = new Vector3(r(8), r(9), r(10)).normalize(), d2 = d1.clone().add(new Vector3(r(11), r(12), r(13)).multiplyScalar(0.8)).normalize();
      const bend = new Vector3(r(14), r(15), r(16)).normalize();
      const elbow = root.clone().addScaledVector(d1, 0.331), wrist = elbow.clone().addScaledVector(d2, 0.262);
      suit.arm(side, chest, root, elbow, wrist, bend, turn);
      const rest = at['cap' + S], restElbow = at['fore' + S], restWrist = restElbow.clone().addScaledVector(ARM(side), 0.262);
      for (const b of ['cap', 'arm', 'upper']) expect(moved(b + S, rest).distanceTo(root), b).toBeLessThan(1e-4);
      for (const b of ['arm', 'upper', 'fore']) expect(moved(b + S, restElbow).distanceTo(elbow), b).toBeLessThan(1e-4);
      expect(moved('fore' + S, restWrist).distanceTo(wrist)).toBeLessThan(1e-4);
      const knee = root.clone().addScaledVector(d1, 0.44), ankle = knee.clone().addScaledVector(d2, 0.44);
      suit.leg(side, chest, root, knee, ankle, bend, turn);
      for (const b of ['hip', 'thigh']) expect(moved(b + S, at['hip' + S]).distanceTo(root), b).toBeLessThan(1e-4);
      for (const b of ['thigh', 'shin']) expect(moved(b + S, at['shin' + S]).distanceTo(knee), b).toBeLessThan(1e-4);
      expect(moved('shin' + S, at['foot' + S]).distanceTo(ankle)).toBeLessThan(1e-4);
    }
  });
});

describe('the suit model', () => {
  it('has every point held by joints of its own part only', () => {
    // @ts-expect-error node is only there in tests
    return import('node:fs').then(({ readFileSync }) => {
      const b: Uint8Array & { readUInt32LE(n: number): number; toString(e: string, a: number, z: number): string } = readFileSync('public/art/suit.glb');
      const length = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + length)), start = b.byteOffset + 28 + length;
      const read = (i: number) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], at = start + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), n = a.count * ({ VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type]; const raw = b.buffer.slice(at, at + n * (a.componentType === 5126 ? 4 : 1)); return a.componentType === 5126 ? new Float32Array(raw) : new Uint8Array(raw); };
      const at = j.meshes[0].primitives[0].attributes, P = read(at.POSITION), J = read(at.JOINTS_0), W = read(at.WEIGHTS_0), names = j.skins[0].joints.map((n: number) => j.nodes[n].name) as string[];
      let wrong = 0;
      for (let i = 0; i < P.length / 3; i++) for (let k = 0; k < 4; k++) {
        const w = W[i * 4 + k], n = names[J[i * 4 + k]], x = P[i * 3], y = P[i * 3 + 1];
        if (w < 0.02) continue;
        if (Math.abs(x) > 0.42 && !/^(upper|fore|arm)/.test(n)) wrong++;
        if (y < -1.1 && !/^(thigh|shin|foot)/.test(n)) wrong++;
        if (Math.abs(x) > 0.05 && /[LR]$/.test(n) && (n.endsWith('R') ? x < 0 : x > 0)) wrong++;
      }
      expect(wrong).toBe(0);
    });
  });
});
