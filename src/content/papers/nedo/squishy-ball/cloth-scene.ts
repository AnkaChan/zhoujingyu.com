// examples/configs/cloth_sphere.yaml (LearnedClothOptimizer), with three layers.
export const CLOTH_LAYERS = 3;
export const CLOTH_GRID = 31;
export const CLOTH_SIDE = 1.1;
export const CLOTH_GAP = 0.008;
export const CLOTH_CLEARANCE = 0.1;
export const SPHERE_RADIUS = 0.2;
export const GROUND_SIDE = 3.6;
export const GROUND_THICKNESS = 0.1;
export const SPIN_START = 1;
export const SPIN_DURATION = 2;
export const CLOTH_END_TIME = SPIN_START + SPIN_DURATION + 2;

export function sphereAngle(time: number): number {
    const t = Math.max(0, Math.min(1, (time - SPIN_START) / SPIN_DURATION));
    return 2 * Math.PI * t ** 3 * (10 + t * (-15 + 6 * t));
}
