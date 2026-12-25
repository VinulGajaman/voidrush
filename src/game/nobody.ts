import { Vector3 } from 'three/webgpu';
import type { Guard } from './guard';

/** Takes the place of the guard while he is set aside: nobody follows, nobody catches. */
export class Nobody implements Pick<Guard, 'onSound' | 'x' | 'y' | 's' | 'threat' | 'shoulder' | 'eyes' | 'visible' | 'comes' | 'arrived' | 'showAll' | 'reset' | 'open' | 'follow' | 'press' | 'canGrab' | 'grab' | 'corner' | 'seize' | 'update'> {
  onSound: Guard['onSound'] = () => {};
  x = 0; y = 0; s = -99; threat = 0; visible = false; readonly comes = false; readonly arrived = false;
  readonly shoulder = new Vector3(); readonly eyes = new Vector3();
  showAll() {} reset() {} open() {} follow() {} press() {} canGrab() { return false; } grab() {} corner() {} seize() {} update() {}
}
