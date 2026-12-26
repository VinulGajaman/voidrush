import { expect, it } from 'vitest';
import { Matrix4, PerspectiveCamera, Quaternion, Vector3, Vector4 } from 'three/webgpu';
import { HANG, SHAPE, WIDE, lookBack } from '../src/car/rear';
import { MIRRORS } from '../src/car/show';

const EYES = new Vector3(-0.324, 0.79, -0.062), camera = new PerspectiveCamera((2 * Math.atan(Math.tan((WIDE * Math.PI) / 360) / SHAPE) * 180) / Math.PI, SHAPE, 0.6, 3500);
/** Where on the picture (-1 to 1) the driver sees the way behind through a point of a mirror. */
const seen = (p: Vector3, n: Vector3, turn: Quaternion, at: Vector3) => {
  const w = (v: Vector3) => v.clone().applyQuaternion(turn).add(at), d = p.clone().sub(EYES).normalize().reflect(n), lookup = lookBack(camera, w(HANG), turn, new Matrix4());
  const q = new Vector4(...w(p).sub(w(HANG)).add(d.clone().applyQuaternion(turn).multiplyScalar(22)).toArray(), 1).applyMatrix4(lookup); return { x: q.x / q.w, y: q.y / q.w, w: q.w, d };
};
const PLACES = [[0, 0.842, -0.394], [-0.96, 0.754, -0.683], [0.96, 0.754, -0.683]] as const, SIZE = [[0.12, 0.03], [0.09, 0.05], [0.09, 0.05]];

it('shows the way behind in every corner of the three mirrors, wherever the car points', () => {
  for (const turn of [new Quaternion(), new Quaternion().setFromAxisAngle(new Vector3(0.2, 1, 0.1).normalize(), 0.7)]) for (const at of [new Vector3(), new Vector3(3, 8, -900)])
    MIRRORS.forEach(([, n], i) => { for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) { const s = seen(new Vector3(PLACES[i][0] + u * SIZE[i][0], PLACES[i][1] + v * SIZE[i][1], PLACES[i][2]), n, turn, at); expect(s.d.z).toBeGreaterThan(0.5); expect(s.w).toBeGreaterThan(0); expect(Math.abs(s.x), `mirror ${i} ${u} ${v}`).toBeLessThan(0.97); expect(Math.abs(s.y), `mirror ${i} ${u} ${v}`).toBeLessThan(0.97); } });
});
it('is a mirror: what is behind on the left is seen on the left', () => {
  // The camera itself looks back, so on its picture the left side of the road lies on the right.
  const [, n] = MIRRORS[0], left = seen(new Vector3(-0.1, 0.842, -0.394), n, new Quaternion(), new Vector3()), right = seen(new Vector3(0.1, 0.842, -0.394), n, new Quaternion(), new Vector3());
  expect(left.d.x).toBeLessThan(right.d.x); expect(left.x).toBeGreaterThan(right.x);
});
