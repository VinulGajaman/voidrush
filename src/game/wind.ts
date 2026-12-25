import { quads } from './quads';
import { BufferAttribute, BufferGeometry, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, type Scene } from 'three/webgpu';
import { T3, shared, stillVelocity } from './surface';
import { sky } from './weather';
const { abs, attribute, cameraWorldMatrix, cos, float, mix, mod, positionGeometry, sin, smoothstep, step, uv, varying, vec3 } = T3;

const MOTES = 260, LEAVES = 34, BIRDS = 26;
/** The box that is filled with dust round the eyes. Its size divides the 240 m of an origin jump, so nothing ever jumps. */
const BOX = [24, 12, 24];

/** Dust and dry leaves carried by the wind, and birds in the distance. */
export class Wind {
  constructor(scene: Scene) {
    const n = MOTES + LEAVES, seed = new Float32Array(n * 4), leaf = new Float32Array(n);
    let k = 5;
    const rnd = () => { k = (k * 16807) % 2147483647; return k / 2147483647; };
    for (let i = 0; i < n * 4; i++) seed[i] = rnd();
    leaf.fill(1, MOTES);
    const g = quads();
    g.setAttribute('seed', new InstancedBufferAttribute(seed, 4));
    g.setAttribute('leaf', new InstancedBufferAttribute(leaf, 1));
    g.instanceCount = n;

    const s = attribute('seed', 'vec4'), isLeaf = attribute('leaf', 'float'), t = shared.time, box = vec3(...BOX), eye = shared.eye;
    const air = vec3(shared.wind.x, 0, shared.wind.y).mul(t).mul(mix(0.55, 1.15, s.w));
    const swirl = vec3(sin(t.mul(1.3).add(s.x.mul(40))), sin(t.mul(0.9).add(s.y.mul(50))), cos(t.mul(1.1).add(s.z.mul(45)))).mul(mix(0.25, 0.7, isLeaf));
    const fall = vec3(0, t.mul(-0.22).mul(isLeaf), 0);
    const near = mod(s.xyz.mul(box).add(air).add(swirl).add(fall).sub(eye).add(box.mul(0.5)), box).sub(box.mul(0.5)), at = near.add(eye);
    const right = cameraWorldMatrix.mul(T3.vec4(1, 0, 0, 0)).xyz, up = cameraWorldMatrix.mul(T3.vec4(0, 1, 0, 0)).xyz;
    const size = mix(mix(0.004, 0.011, s.w), mix(0.025, 0.05, s.w), isLeaf), a = t.mul(mix(2, 6, s.x)).add(s.y.mul(6)), q = positionGeometry.mul(size);
    // A leaf tumbles, so it is wide at one moment and thin at the next.
    const wide = mix(1, cos(a), isLeaf), tilt = mix(0, sin(a.mul(0.7)), isLeaf);
    const dust = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, fog: false });
    dust.positionNode = at.add(right.mul(q.x.mul(wide))).add(up.mul(q.y.mul(mix(1, 0.6, isLeaf)).add(q.x.mul(tilt))));
    const d = varying(near.length()), kind = varying(isLeaf), tone = varying(s.z), round = float(1).sub(smoothstep(mix(0.05, 0.4, kind), 0.5, uv().sub(0.5).length()));
    dust.colorNode = mix(vec3(1.5, 1.25, 0.95), mix(vec3(0.3, 0.17, 0.06), vec3(0.34, 0.31, 0.12), tone), kind).mul(sky.air);
    // Rain washes the dust out of the air.
    dust.opacityNode = round.mul(mix(sky.rain.oneMinus().mul(0.4), 0.95, kind)).mul(smoothstep(0.5, 1.4, d)).mul(smoothstep(12, 8, d));
    dust.mrtNode = stillVelocity();
    const motes = new Mesh(g, dust);
    motes.frustumCulled = false;
    motes.renderOrder = 20;

    // Birds: two wings each, circling far ahead over the sea.
    const b = new InstancedBufferGeometry(), wing = new BufferGeometry();
    wing.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, -0.16, 0, 0, 0.2, -0.62, 0, 0.1, 0, 0, 0.2, 0, 0, -0.16, 0.62, 0, 0.1]), 3));
    b.setAttribute('position', wing.attributes.position);
    b.setAttribute('seed', new InstancedBufferAttribute(seed.slice(0, BIRDS * 4), 4));
    b.instanceCount = BIRDS;
    const turn = t.mul(0.13).add(s.x.mul(1.6)).add(step(0.5, s.w).mul(3)), radius = mix(38, 80, s.y);
    const home = eye.add(vec3(-70, 26, -190)).add(vec3(cos(turn).mul(radius), s.z.mul(16).add(sin(t.mul(0.4).add(s.w.mul(9))).mul(2)), sin(turn).mul(radius)));
    const flap = sin(t.mul(mix(7, 10, s.w)).add(s.x.mul(20))).mul(smoothstep(-0.5, 0.4, sin(t.mul(0.6).add(s.y.mul(12))))), p = positionGeometry.mul(1.5);
    const lift = abs(p.x).mul(flap.mul(0.7).add(0.15)), side = vec3(cos(turn), 0, sin(turn)), way = vec3(sin(turn).negate(), 0, cos(turn));
    const dark = new MeshBasicNodeMaterial({ side: DoubleSide });
    dark.positionNode = home.add(side.mul(p.x)).add(way.mul(p.z)).add(vec3(0, lift, 0));
    dark.colorNode = vec3(0.09, 0.1, 0.12).mul(sky.air);
    dark.mrtNode = stillVelocity();
    const birds = new Mesh(b, dark);
    birds.frustumCulled = false;
    scene.add(motes, birds);
  }
}

/** How strong the wind is right now, about 0.4 to 1.6. What is seen and what is heard both follow it. */
export const gustAt = (t: number) => 1 + 0.34 * Math.sin(t * 0.43) + 0.2 * Math.sin(t * 1.13 + 2) + 0.1 * Math.sin(t * 2.9 + 1);
