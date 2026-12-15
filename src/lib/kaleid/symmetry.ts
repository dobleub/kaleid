export const TAU = Math.PI * 2;

export function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Fold an angle into the base wedge, reflecting odd sectors. */
export function foldAngle(theta: number, segments: number): number {
  const slice = TAU / segments;
  const a = mod(theta, TAU);
  const sector = Math.min(segments - 1, Math.floor(a / slice));
  let local = a - sector * slice;
  if (sector % 2 === 1) local = slice - local;
  return clamp(local, 0, slice);
}

export function sectorOf(theta: number, segments: number): number {
  const slice = TAU / segments;
  return Math.min(segments - 1, Math.floor(mod(theta, TAU) / slice));
}
