import { Vector3 } from 'three/webgpu';

/** The driver has set the wheel lower than it was built, so that the forearms reach forward to it and do not climb up from below: that keeps the wrists straight. */
export const LOW = new Vector3(0, -0.055, -0.012);
/** The way the steering column points, from the wheel to the driver. */
export const COLUMN = new Vector3(0, 0.38, 0.925).normalize();
