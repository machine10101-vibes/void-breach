import type { AABB } from "./types";

export function clamp(v: number, a: number, b: number) {
  return v < a ? a : v > b ? b : v;
}

export function overlapY(feet: number, height: number, b: AABB, slop = 0.08) {
  const top = feet + height;
  return top > b.miny + slop && feet < b.maxy - slop;
}

export function resolveCircleAabb(
  cx: number,
  cz: number,
  r: number,
  b: AABB,
): { x: number; z: number } | null {
  const nx = clamp(cx, b.minx, b.maxx);
  const nz = clamp(cz, b.minz, b.maxz);
  const dx = cx - nx;
  const dz = cz - nz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return null;
  if (d2 < 1e-8) {
    const left = cx - b.minx + r;
    const right = b.maxx - cx + r;
    const near = cz - b.minz + r;
    const far = b.maxz - cz + r;
    const m = Math.min(left, right, near, far);
    if (m === left) return { x: b.minx - r, z: cz };
    if (m === right) return { x: b.maxx + r, z: cz };
    if (m === near) return { x: cx, z: b.minz - r };
    return { x: cx, z: b.maxz + r };
  }
  const d = Math.sqrt(d2);
  const push = (r - d) / d;
  return { x: cx + dx * push, z: cz + dz * push };
}

export function collidePlayer(
  boxes: AABB[],
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
) {
  let px = x;
  let pz = z;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!overlapY(y, height, b)) continue;
    const hit = resolveCircleAabb(px, pz, radius, b);
    if (hit) {
      px = hit.x;
      pz = hit.z;
    }
  }
  return { x: px, z: pz };
}

export function groundHeight(boxes: AABB[], x: number, z: number, feet: number, step = 0.55) {
  let y = 0;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (x < b.minx || x > b.maxx || z < b.minz || z > b.maxz) continue;
    if (b.maxy <= feet + step && b.maxy > y) y = b.maxy;
  }
  return y;
}

export function rayAabb(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  b: AABB,
  maxT: number,
): number | null {
  let tmin = 0;
  let tmax = maxT;
  const orig = [ox, oy, oz];
  const dir = [dx, dy, dz];
  const min = [b.minx, b.miny, b.minz];
  const max = [b.maxx, b.maxy, b.maxz];
  for (let i = 0; i < 3; i++) {
    const d = dir[i];
    if (Math.abs(d) < 1e-8) {
      if (orig[i] < min[i] || orig[i] > max[i]) return null;
      continue;
    }
    const inv = 1 / d;
    let t1 = (min[i] - orig[i]) * inv;
    let t2 = (max[i] - orig[i]) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = t1 > tmin ? t1 : tmin;
    tmax = t2 < tmax ? t2 : tmax;
    if (tmin > tmax) return null;
  }
  return tmin >= 0 ? tmin : tmax >= 0 ? 0 : null;
}

export function rayWorld(
  boxes: AABB[],
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxT: number,
  filter?: (b: AABB) => boolean,
) {
  let best = maxT;
  let hit = false;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (filter && !filter(b)) continue;
    const t = rayAabb(ox, oy, oz, dx, dy, dz, b, best);
    if (t !== null && t < best) {
      best = t;
      hit = true;
    }
  }
  return hit ? best : null;
}

/** Like rayWorld, but also reports which box was struck and the face normal. */
export function rayWorldHit(
  boxes: AABB[],
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxT: number,
) {
  let best = maxT;
  let box: AABB | null = null;
  for (let i = 0; i < boxes.length; i++) {
    const t = rayAabb(ox, oy, oz, dx, dy, dz, boxes[i], best);
    if (t !== null && t < best) {
      best = t;
      box = boxes[i];
    }
  }
  if (!box) return null;
  const hx = ox + dx * best;
  const hy = oy + dy * best;
  const hz = oz + dz * best;
  const d = [
    Math.abs(hx - box.minx),
    Math.abs(hx - box.maxx),
    Math.abs(hy - box.miny),
    Math.abs(hy - box.maxy),
    Math.abs(hz - box.minz),
    Math.abs(hz - box.maxz),
  ];
  let m = 0;
  for (let i = 1; i < 6; i++) if (d[i] < d[m]) m = i;
  const n = [
    [-1, 0, 0],
    [1, 0, 0],
    [0, -1, 0],
    [0, 1, 0],
    [0, 0, -1],
    [0, 0, 1],
  ][m];
  return { t: best, box, x: hx, y: hy, z: hz, nx: n[0], ny: n[1], nz: n[2] };
}

/**
 * Ray against an upright capsule-ish cylinder (enemy hit volume).
 * Returns the distance along the ray and the hit height, or null.
 */
export function rayPillar(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cz: number,
  r: number,
  y0: number,
  y1: number,
  maxT: number,
): { t: number; y: number } | null {
  const fx = ox - cx;
  const fz = oz - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-9) return null;
  const b = fx * dx + fz * dz;
  const c = fx * fx + fz * fz - r * r;
  const disc = b * b - a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  let t0 = (-b - sq) / a;
  const t1 = (-b + sq) / a;
  if (t1 < 0) return null;
  if (t0 < 0) t0 = 0;
  if (t0 > maxT) return null;
  const ya = oy + dy * t0;
  const yb = oy + dy * Math.min(t1, maxT);
  if (ya >= y0 && ya <= y1) return { t: t0, y: ya };
  // entering through the top or bottom cap
  if (ya > y1 && yb <= y1 && dy < 0) return { t: (y1 - oy) / dy, y: y1 };
  if (ya < y0 && yb >= y0 && dy > 0) return { t: (y0 - oy) / dy, y: y0 };
  return null;
}
