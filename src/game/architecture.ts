import * as THREE from "three";
import { G, QuadBuilder, add } from "./build";
import type { Level } from "./level";
import type { Materials } from "./materials";
import {
  BAY_W,
  FACADE_BAYS,
  FACADE_FLOORS,
  FACADE_STYLES,
  FACADE_TILE_H,
  FACADE_TILE_W,
  FLOOR_H,
  GROUND_FLOOR_H,
  SHOP_OPEN,
  makeLabel,
  type FacadeStyle,
  type Rng,
} from "./textures";
import type { AABB } from "./types";

const bw = (b: AABB) => b.maxx - b.minx;
const bd = (b: AABB) => b.maxz - b.minz;
const bh = (b: AABB) => b.maxy - b.miny;

/**
 * A wall face seen from the street. `s` runs to the viewer's right along the wall, `y` is up and `d` comes out
 * of the wall towards the viewer, so everything hung on a facade can be written once and placed on any side.
 */
type Frame = { ox: number; oz: number; rx: number; rz: number; nx: number; nz: number };
type V3 = [number, number, number];
type Side = "+x" | "-x" | "+z" | "-z";

function frameOf(minx: number, maxx: number, minz: number, maxz: number, side: Side): { f: Frame; width: number } {
  if (side === "+x") return { f: { ox: maxx, oz: maxz, rx: 0, rz: -1, nx: 1, nz: 0 }, width: maxz - minz };
  if (side === "-x") return { f: { ox: minx, oz: minz, rx: 0, rz: 1, nx: -1, nz: 0 }, width: maxz - minz };
  if (side === "+z") return { f: { ox: minx, oz: maxz, rx: 1, rz: 0, nx: 0, nz: 1 }, width: maxx - minx };
  return { f: { ox: maxx, oz: minz, rx: -1, rz: 0, nx: 0, nz: -1 }, width: maxx - minx };
}

const toWorld = (f: Frame, p: V3): V3 => [f.ox + f.rx * p[0] + f.nx * p[2], p[1], f.oz + f.rz * p[0] + f.nz * p[2]];

/** Quad given in frame space, corners anticlockwise as the viewer sees them. */
function fq(qb: QuadBuilder, f: Frame, pts: V3[], n: V3, uv: number[][]) {
  qb.quad(
    pts.map((p) => toWorld(f, p)),
    [f.rx * n[0] + f.nx * n[2], n[1], f.rz * n[0] + f.nz * n[2]],
    uv,
  );
}

const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const vDir = new THREE.Vector3();
const vSide = new THREE.Vector3();
const vUp = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Square-section member between two frame-space points: `w` across (horizontal), `t` the other way. */
function beam(qb: QuadBuilder, f: Frame, p0: V3, p1: V3, w: number, t: number, uvS = 0.5, hideBack = false) {
  const a = toWorld(f, p0);
  const b = toWorld(f, p1);
  va.set(a[0], a[1], a[2]);
  vb.set(b[0], b[1], b[2]);
  vDir.subVectors(vb, va);
  const len = vDir.length();
  if (len < 1e-5) return;
  vDir.divideScalar(len);
  vSide.crossVectors(vDir, UP);
  if (vSide.lengthSq() < 1e-6) vSide.set(f.rx, 0, f.rz);
  vSide.normalize();
  vUp.crossVectors(vSide, vDir);
  const c = (end: number, i: number, j: number) => {
    const e = end ? vb : va;
    return [e.x + vSide.x * i * w * 0.5 + vUp.x * j * t * 0.5, e.y + vSide.y * i * w * 0.5 + vUp.y * j * t * 0.5, e.z + vSide.z * i * w * 0.5 + vUp.z * j * t * 0.5];
  };
  const L = len * uvS;
  const Wd = w * uvS;
  const T = t * uvS;
  const sd = [vSide.x, vSide.y, vSide.z];
  const up = [vUp.x, vUp.y, vUp.z];
  const dr = [vDir.x, vDir.y, vDir.z];
  const neg = (v: number[]) => [-v[0], -v[1], -v[2]];
  const uvLT = [
    [0, 0],
    [L, 0],
    [L, T],
    [0, T],
  ];
  const uvWL = [
    [0, 0],
    [Wd, 0],
    [Wd, L],
    [0, L],
  ];
  const uvTL = [
    [0, 0],
    [T, 0],
    [T, L],
    [0, L],
  ];
  const uvLW = [
    [0, 0],
    [L, 0],
    [L, Wd],
    [0, Wd],
  ];
  const uvWT = [
    [0, 0],
    [Wd, 0],
    [Wd, T],
    [0, T],
  ];
  const uvTW = [
    [0, 0],
    [T, 0],
    [T, Wd],
    [0, Wd],
  ];
  qb.quad([c(0, 1, -1), c(1, 1, -1), c(1, 1, 1), c(0, 1, 1)], sd, uvLT);
  // the face bedded against the wall is never seen
  if (!hideBack) qb.quad([c(0, -1, -1), c(0, -1, 1), c(1, -1, 1), c(1, -1, -1)], neg(sd), uvTL);
  qb.quad([c(0, -1, 1), c(0, 1, 1), c(1, 1, 1), c(1, -1, 1)], up, uvWL);
  qb.quad([c(0, -1, -1), c(1, -1, -1), c(1, 1, -1), c(0, 1, -1)], neg(up), uvLW);
  // thin bars butt into other members, so their ends are left open
  if (Math.max(w, t) < 0.07 && len > 0.3) return;
  qb.quad([c(1, -1, -1), c(1, -1, 1), c(1, 1, 1), c(1, 1, -1)], dr, uvTW);
  qb.quad([c(0, -1, -1), c(0, 1, -1), c(0, 1, 1), c(0, -1, 1)], neg(dr), uvWT);
}

/** Axis-aligned block in frame space. */
function block(qb: QuadBuilder, f: Frame, s0: number, s1: number, y0: number, y1: number, d0: number, d1: number, uvS = 0.4) {
  beam(qb, f, [s0, (y0 + y1) / 2, (d0 + d1) / 2], [s1, (y0 + y1) / 2, (d0 + d1) / 2], d1 - d0, y1 - y0, uvS, s1 > s0 && d0 <= 0.001);
}

type Builders = {
  fac: QuadBuilder[];
  shop: QuadBuilder;
  party: QuadBuilder;
  roofs: QuadBuilder;
  trim: QuadBuilder;
  iron: QuadBuilder;
  metal: QuadBuilder;
};

const PARTY_TILE = 6.4;

/** Upper storeys: wall, real window reveals and recessed glazing, all drawn from the facade atlas. */
function emitTower(qb: QuadBuilder, f: Frame, width: number, bays: number, floors: number, st: FacadeStyle, uOff: number, vOff: number) {
  const bayW = width / bays;
  const [x0, x1, y0, y1] = st.win;
  const D = st.depth;
  const du = D / bayW;
  const dv = D / FLOOR_H;
  for (let fl = 0; fl < floors; fl++) {
    const yb = GROUND_FLOOR_H + fl * FLOOR_H;
    for (let b = 0; b < bays; b++) {
      const S = (fx: number) => (b + fx) * bayW;
      const Y = (fy: number) => yb + fy * FLOOR_H;
      const U = (fx: number) => (uOff + b + fx) / FACADE_BAYS;
      const V = (fy: number) => (vOff + fl + fy) / FACADE_FLOORS;
      const rect = (ax: number, bx: number, ay: number, by: number, d: number) =>
        fq(
          qb,
          f,
          [
            [S(ax), Y(ay), d],
            [S(bx), Y(ay), d],
            [S(bx), Y(by), d],
            [S(ax), Y(by), d],
          ],
          [0, 0, 1],
          [
            [U(ax), V(ay)],
            [U(bx), V(ay)],
            [U(bx), V(by)],
            [U(ax), V(by)],
          ],
        );
      rect(0, 1, 0, y0, 0);
      rect(0, 1, y1, 1, 0);
      rect(0, x0, y0, y1, 0);
      rect(x1, 1, y0, y1, 0);
      rect(x0, x1, y0, y1, -D);
      // reveals borrow the strip of wall beside the opening, so courses carry round the corner
      fq(
        qb,
        f,
        [
          [S(x0), Y(y0), 0],
          [S(x0), Y(y0), -D],
          [S(x0), Y(y1), -D],
          [S(x0), Y(y1), 0],
        ],
        [1, 0, 0],
        [
          [U(x0), V(y0)],
          [U(x0 - du), V(y0)],
          [U(x0 - du), V(y1)],
          [U(x0), V(y1)],
        ],
      );
      fq(
        qb,
        f,
        [
          [S(x1), Y(y0), -D],
          [S(x1), Y(y0), 0],
          [S(x1), Y(y1), 0],
          [S(x1), Y(y1), -D],
        ],
        [-1, 0, 0],
        [
          [U(x1 + du), V(y0)],
          [U(x1), V(y0)],
          [U(x1), V(y1)],
          [U(x1 + du), V(y1)],
        ],
      );
      fq(
        qb,
        f,
        [
          [S(x0), Y(y0), 0],
          [S(x1), Y(y0), 0],
          [S(x1), Y(y0), -D],
          [S(x0), Y(y0), -D],
        ],
        [0, 1, 0],
        [
          [U(x0), V(y0)],
          [U(x1), V(y0)],
          [U(x1), V(y0 - dv)],
          [U(x0), V(y0 - dv)],
        ],
      );
      fq(
        qb,
        f,
        [
          [S(x0), Y(y1), -D],
          [S(x1), Y(y1), -D],
          [S(x1), Y(y1), 0],
          [S(x0), Y(y1), 0],
        ],
        [0, -1, 0],
        [
          [U(x0), V(y1 + dv)],
          [U(x1), V(y1 + dv)],
          [U(x1), V(y1)],
          [U(x0), V(y1)],
        ],
      );
    }
  }
}

/** Blank wall above the top windows: the parapet. Returns its height. */
function emitParapet(qb: QuadBuilder, f: Frame, width: number, bays: number, floors: number, st: FacadeStyle, uOff: number, vOff: number) {
  const fy0 = st.win[3] + 0.1;
  const hgt = (1 - fy0) * FLOOR_H;
  const top = GROUND_FLOOR_H + floors * FLOOR_H;
  const V = (fy: number) => (vOff + floors - 1 + fy) / FACADE_FLOORS;
  fq(
    qb,
    f,
    [
      [0, top, 0],
      [width, top, 0],
      [width, top + hgt, 0],
      [0, top + hgt, 0],
    ],
    [0, 0, 1],
    [
      [uOff / FACADE_BAYS, V(fy0)],
      [(uOff + bays) / FACADE_BAYS, V(fy0)],
      [(uOff + bays) / FACADE_BAYS, V(1)],
      [uOff / FACADE_BAYS, V(1)],
    ],
  );
  return hgt;
}

const SHOP_DEPTH = 0.34;

/** Ground floor: piers and fascia on the wall line, shopfronts set back between them. */
function emitShop(qb: QuadBuilder, f: Frame, width: number, bays: number, uOff: number) {
  const bayW = width / bays;
  const [x0, x1, top] = SHOP_OPEN;
  const D = SHOP_DEPTH;
  const du = D / bayW;
  const dv = D / GROUND_FLOOR_H;
  for (let b = 0; b < bays; b++) {
    const S = (fx: number) => (b + fx) * bayW;
    const Y = (fy: number) => fy * GROUND_FLOOR_H;
    const U = (fx: number) => (uOff + b + fx) / FACADE_BAYS;
    const rect = (ax: number, bx: number, ay: number, by: number, d: number) =>
      fq(
        qb,
        f,
        [
          [S(ax), Y(ay), d],
          [S(bx), Y(ay), d],
          [S(bx), Y(by), d],
          [S(ax), Y(by), d],
        ],
        [0, 0, 1],
        [
          [U(ax), ay],
          [U(bx), ay],
          [U(bx), by],
          [U(ax), by],
        ],
      );
    rect(0, x0, 0, top, 0);
    rect(x1, 1, 0, top, 0);
    rect(0, 1, top, 1, 0);
    rect(x0, x1, 0, top, -D);
    fq(
      qb,
      f,
      [
        [S(x0), 0, 0],
        [S(x0), 0, -D],
        [S(x0), Y(top), -D],
        [S(x0), Y(top), 0],
      ],
      [1, 0, 0],
      [
        [U(x0), 0],
        [U(x0 - du), 0],
        [U(x0 - du), top],
        [U(x0), top],
      ],
    );
    fq(
      qb,
      f,
      [
        [S(x1), 0, -D],
        [S(x1), 0, 0],
        [S(x1), Y(top), 0],
        [S(x1), Y(top), -D],
      ],
      [-1, 0, 0],
      [
        [U(x1 + du), 0],
        [U(x1), 0],
        [U(x1), top],
        [U(x1 + du), top],
      ],
    );
    fq(
      qb,
      f,
      [
        [S(x0), Y(top), -D],
        [S(x1), Y(top), -D],
        [S(x1), Y(top), 0],
        [S(x0), Y(top), 0],
      ],
      [0, -1, 0],
      [
        [U(x0), top + dv * 0.5],
        [U(x1), top + dv * 0.5],
        [U(x1), top + dv * 0.1],
        [U(x0), top + dv * 0.1],
      ],
    );
  }
}

/** Iron fire escape: a slatted landing at each floor, raked stairs between them and a drop ladder. */
function fireEscape(ib: QuadBuilder, f: Frame, sc: number, bayW: number, floors: number, st: FacadeStyle) {
  const half = bayW * 0.5 + bayW * (st.win[1] - st.win[0]) * 0.5 + 0.22;
  const s0 = sc - half;
  const s1 = sc + half;
  const dep = 1.1;
  const n = Math.min(floors, 6);
  const B = (p0: V3, p1: V3, w: number, t: number) => beam(ib, f, p0, p1, w, t);
  const deckY = (fl: number) => GROUND_FLOOR_H + fl * FLOOR_H + st.win[2] * FLOOR_H - 0.2;
  for (let fl = 0; fl < n; fl++) {
    const y = deckY(fl);
    B([s0, y, dep], [s1, y, dep], 0.05, 0.1);
    B([s0, y, 0.04], [s1, y, 0.04], 0.05, 0.1);
    B([s0, y, 0.04], [s0, y, dep], 0.05, 0.1);
    B([s1, y, 0.04], [s1, y, dep], 0.05, 0.1);
    for (let k = 1; k < 9; k++) {
      const d = 0.04 + (k * (dep - 0.04)) / 9;
      B([s0, y + 0.035, d], [s1, y + 0.035, d], 0.05, 0.02);
    }
    for (const s of [s0 + 0.08, s1 - 0.08]) B([s, y - 0.05, dep - 0.04], [s, y - 0.9, 0.03], 0.04, 0.04);
    const posts = 5;
    for (let k = 0; k < posts; k++) {
      const s = s0 + ((s1 - s0) * k) / (posts - 1);
      B([s, y, dep], [s, y + 1.02, dep], 0.035, 0.035);
    }
    for (const ry of [1.02, 0.56]) {
      B([s0, y + ry, dep], [s1, y + ry, dep], 0.04, 0.04);
      B([s0, y + ry, 0.04], [s0, y + ry, dep], 0.04, 0.04);
      B([s1, y + ry, 0.04], [s1, y + ry, dep], 0.04, 0.04);
    }
    if (fl < n - 1) {
      const dir = fl % 2 ? -1 : 1;
      const a = sc - dir * half * 0.66;
      const b = sc + dir * half * 0.66;
      const yT = deckY(fl + 1);
      for (const d of [dep - 0.08, dep - 0.6]) {
        B([a, y + 0.06, d], [b, yT + 0.02, d], 0.03, 0.15);
        B([a, y + 0.96, d], [b, yT + 0.92, d], 0.03, 0.03);
      }
      const treads = 11;
      for (let k = 0; k < treads; k++) {
        const t = (k + 0.5) / treads;
        B([a + (b - a) * t, y + 0.06 + (yT - y - 0.04) * t, dep - 0.6], [a + (b - a) * t, y + 0.06 + (yT - y - 0.04) * t, dep - 0.08], 0.2, 0.025);
      }
    }
  }
  // counterweighted drop ladder, left hanging half-way down
  const y0 = deckY(0);
  const ls = s0 + 0.32;
  for (const o of [-0.2, 0.2]) B([ls + o, y0 + 0.95, dep + 0.05], [ls + o, y0 - 2.3, dep + 0.05], 0.035, 0.035);
  for (let ry = y0 - 2.15; ry < y0 + 0.9; ry += 0.3) B([ls - 0.2, ry, dep + 0.05], [ls + 0.2, ry, dep + 0.05], 0.025, 0.025);
}

const BILLBOARDS: [string, string, string][] = [
  ["VOLT  ·  CHARGE UP", "#ffb347", "#150a04"],
  ["MERIDIAN TRANSIT", "#5ef2e0", "#041214"],
  ["NOODLE 24H", "#ff6f5e", "#160606"],
  ["HOTEL ASH  ·  VACANCY", "#ffd27a", "#120d04"],
];

export function buildBuildings(level: Level, mat: Materials, props: THREE.Group, r: Rng) {
  const B: Builders = {
    fac: mat.facades.map(() => new QuadBuilder()),
    shop: new QuadBuilder(),
    party: new QuadBuilder(),
    roofs: new QuadBuilder(),
    trim: new QuadBuilder(),
    iron: new QuadBuilder(),
    metal: new QuadBuilder(),
  };
  const walls = level.boxes.filter((b) => !b.deco && !b.cover && bh(b) >= 6);
  const buried = (x: number, z: number) => walls.some((w) => x > w.minx && x < w.maxx && z > w.minz && z < w.maxz);
  let billboards = 0;
  let escapes = 0;

  walls.forEach((b, bi) => {
    const alongZ = bd(b) >= bw(b);
    const len = alongZ ? bd(b) : bw(b);
    const start = alongZ ? b.minz : b.minx;
    // which face looks into the playable street
    const cxb = (b.minx + b.maxx) / 2;
    const czb = (b.minz + b.maxz) / 2;
    const inward: Side = alongZ ? (cxb < 0 ? "+x" : "-x") : czb > 0 ? "-z" : "+z";
    const outward: Side = alongZ ? (cxb < 0 ? "-x" : "+x") : czb > 0 ? "+z" : "-z";
    const endLo: Side = alongZ ? "-z" : "-x";
    const endHi: Side = alongZ ? "+z" : "+x";

    // split the block into individual buildings
    const segs: number[] = [];
    let t = 0;
    while (t < len - 0.01) {
      let seg = BAY_W * (2 + Math.floor(r() * 3));
      if (len - t - seg < BAY_W * 1.5) seg = len - t;
      segs.push(seg);
      t += seg;
    }
    t = 0;
    segs.forEach((seg, si) => {
      const floors = 2 + Math.floor(r() * 6) + (si % 3 === 0 ? 2 : 0);
      const top = GROUND_FLOOR_H + floors * FLOOR_H;
      const styleI = (bi + si) % B.fac.length;
      const st = FACADE_STYLES[styleI];
      const fb = B.fac[styleI];
      const a0 = start + t;
      const a1 = a0 + seg;
      const minx = alongZ ? b.minx : a0;
      const maxx = alongZ ? b.maxx : a1;
      const minz = alongZ ? a0 : b.minz;
      const maxz = alongZ ? a1 : b.maxz;
      const ruined = r() < 0.4;
      const uOff = Math.floor(r() * FACADE_BAYS);
      const vOff = Math.floor(r() * FACADE_FLOORS);

      const exposed = (side: Side) => {
        if (side === inward) return true;
        if (side === outward) return false;
        if (side === endLo && si !== 0) return false;
        if (side === endHi && si !== segs.length - 1) return false;
        const { f, width } = frameOf(minx, maxx, minz, maxz, side);
        const p = toWorld(f, [width / 2, 1, 0.6]);
        return !buried(p[0], p[2]) && Math.abs(p[0]) < 19 && p[2] > -110 && p[2] < 26;
      };

      for (const side of ["+x", "-x", "+z", "-z"] as Side[]) {
        const { f, width } = frameOf(minx, maxx, minz, maxz, side);
        if (!exposed(side)) {
          // party wall or back: plain brick
          const u0 = (f.rx * f.ox + f.rz * f.oz) / PARTY_TILE;
          fq(
            B.party,
            f,
            [
              [0, 0, 0],
              [width, 0, 0],
              [width, top, 0],
              [0, top, 0],
            ],
            [0, 0, 1],
            [
              [u0, 0],
              [u0 + width / PARTY_TILE, 0],
              [u0 + width / PARTY_TILE, top / PARTY_TILE],
              [u0, top / PARTY_TILE],
            ],
          );
          continue;
        }
        const main = side === inward;
        const bays = Math.max(1, Math.round(width / BAY_W));
        const bayW = width / bays;
        const [wx0, wx1, wy0, wy1] = st.win;
        emitShop(B.shop, f, width, bays, uOff);
        emitTower(fb, f, width, bays, floors, st, uOff, vOff);
        const par = emitParapet(fb, f, width, bays, floors, st, uOff, vOff);
        const roofTop = top + par;

        const place = (s: number, y: number, d: number, o: THREE.Object3D) => {
          const p = toWorld(f, [s, y, d]);
          o.position.set(p[0], p[1], p[2]);
          o.rotation.y = Math.atan2(f.nx, f.nz);
          props.add(o);
        };

        // --- stonework ---
        // moulded cornice over the shopfronts
        block(B.trim, f, -0.04, width + 0.04, GROUND_FLOOR_H - 0.16, GROUND_FLOOR_H - 0.04, 0, 0.14);
        block(B.trim, f, -0.06, width + 0.06, GROUND_FLOOR_H - 0.04, GROUND_FLOOR_H + 0.1, 0, 0.26);
        block(B.trim, f, -0.08, width + 0.08, GROUND_FLOOR_H + 0.1, GROUND_FLOOR_H + 0.2, 0, 0.36);
        // plinth blocks at the foot of each pier
        for (let k = 0; k <= bays; k++) {
          const s = k * bayW;
          const hw = bayW * SHOP_OPEN[0] + 0.03;
          block(B.trim, f, Math.max(0, s - hw), Math.min(width, s + hw), 0, 0.42, 0, 0.06);
        }
        if (st.kind === "panel") {
          // precast frame: fins between bays, a thin metal cap, bar sills
          for (let k = 0; k <= bays; k++) block(B.metal, f, k * bayW - 0.07, k * bayW + 0.07, GROUND_FLOOR_H + 0.2, roofTop, 0, 0.24, 0.5);
          block(B.metal, f, -0.08, width + 0.08, roofTop - 0.02, roofTop + 0.12, -0.3, 0.3, 0.5);
          for (let fl = 0; fl < floors; fl++) {
            const y = GROUND_FLOOR_H + fl * FLOOR_H;
            block(B.metal, f, 0, width, y + wy0 * FLOOR_H - 0.06, y + wy0 * FLOOR_H, -0.04, 0.1, 0.5);
            block(B.metal, f, 0, width, y + wy1 * FLOOR_H, y + wy1 * FLOOR_H + 0.06, -0.04, 0.08, 0.5);
          }
        } else {
          const brick = st.kind === "brick";
          // roof cornice, stepped out in three courses, on brackets
          const cy = top - 0.1;
          block(B.trim, f, -0.04, width + 0.04, cy, cy + 0.16, 0, 0.12);
          block(B.trim, f, -0.08, width + 0.08, cy + 0.16, cy + 0.34, 0, 0.3);
          block(B.trim, f, -0.12, width + 0.12, cy + 0.34, cy + 0.46, 0, 0.46);
          const step = brick ? 0.42 : bayW / 2;
          const bn = Math.max(2, Math.round(width / step));
          for (let k = 0; k <= bn; k++) {
            const s = (k * width) / bn;
            if (brick) block(B.trim, f, s - 0.07, s + 0.07, cy - 0.02, cy + 0.16, 0.1, 0.24);
            else {
              block(B.trim, f, s - 0.09, s + 0.09, cy - 0.34, cy + 0.16, 0, 0.2);
              block(B.trim, f, s - 0.09, s + 0.09, cy - 0.06, cy + 0.34, 0.2, 0.38);
            }
          }
          // coping along the parapet
          block(B.trim, f, -0.06, width + 0.06, roofTop, roofTop + 0.1, -0.34, 0.08);
          for (let fl = 0; fl < floors; fl++) {
            const y = GROUND_FLOOR_H + fl * FLOOR_H;
            // string course on the floor line
            if (fl > 0) block(B.trim, f, 0, width, y, y + (brick ? 0.17 : 0.29), 0, brick ? 0.05 : 0.07);
            for (let k = 0; k < bays; k++) {
              const sa = (k + wx0) * bayW;
              const sb = (k + wx1) * bayW;
              const ys = y + wy0 * FLOOR_H;
              const yh = y + wy1 * FLOOR_H;
              // sill with a drip nose
              block(B.trim, f, sa - 0.1, sb + 0.1, ys - 0.1, ys, -0.06, 0.11);
              if (!brick) {
                // moulded surround with a projecting hood
                block(B.trim, f, sa - 0.12, sa, ys, yh, 0, 0.05);
                block(B.trim, f, sb, sb + 0.12, ys, yh, 0, 0.05);
                block(B.trim, f, sa - 0.16, sb + 0.16, yh, yh + 0.14, 0, 0.07);
                block(B.trim, f, sa - 0.2, sb + 0.2, yh + 0.14, yh + 0.2, 0, 0.15);
              } else {
                // keystone in the soldier course
                block(B.trim, f, (sa + sb) / 2 - 0.09, (sa + sb) / 2 + 0.09, yh, yh + 0.24, 0, 0.05);
              }
            }
          }
          // corner piers
          const pw = 0.3;
          const pq = brick ? B.party : B.trim;
          const pS = brick ? 1 / PARTY_TILE : 0.4;
          block(pq, f, 0, pw, GROUND_FLOOR_H + 0.2, top - 0.1, 0, 0.09, pS);
          block(pq, f, width - pw, width, GROUND_FLOOR_H + 0.2, top - 0.1, 0, 0.09, pS);
          if (!brick)
            for (let y = GROUND_FLOOR_H + 0.5; y < top - 0.6; y += 0.9) {
              block(B.trim, f, 0, pw + 0.08, y, y + 0.4, 0.09, 0.13);
              block(B.trim, f, width - pw - 0.08, width, y, y + 0.4, 0.09, 0.13);
            }
        }

        // --- ironwork and services ---
        if (main && st.kind !== "panel" && floors >= 3 && bays >= 2 && escapes < 12 && r() < (st.kind === "brick" ? 0.8 : 0.4)) {
          const k = 1 + Math.floor(r() * (bays - 1));
          fireEscape(B.iron, f, k * bayW, bayW, floors, st);
          escapes++;
        }
        // rainwater pipe with a hopper head, strapped to the wall at the seam
        if (main) {
          const pipe = new THREE.Group();
          add(G.cyl(0.06, 0.06, roofTop - 0.5, 6), mat.rust, pipe, 0, (roofTop - 0.5) / 2, 0);
          add(G.box(0.3, 0.26, 0.22), mat.rust, pipe, 0, roofTop - 0.42, 0.02);
          add(G.cyl(0.06, 0.06, 0.34, 6), mat.rust, pipe, 0, 0.14, 0.12, 1.0);
          for (let y = 1.6; y < roofTop - 1; y += 2.8) add(G.box(0.22, 0.06, 0.16), mat.gunmetal, pipe, 0, y, -0.03);
          place(0.2, 0, 0.1, pipe);
        }
        // conduit run with junction boxes above the shopfronts
        if (main && r() < 0.55) {
          const y = GROUND_FLOOR_H + 0.42 + r() * 0.2;
          beam(B.metal, f, [0.5, y, 0.05], [width - 0.3, y, 0.05], 0.04, 0.04);
          for (let k = 1; k < bays; k += 2) {
            block(B.metal, f, k * bayW - 0.12, k * bayW + 0.12, y - 0.14, y + 0.14, 0, 0.1, 0.5);
            beam(B.metal, f, [k * bayW, y - 0.1, 0.05], [k * bayW, SHOP_OPEN[2] * GROUND_FLOOR_H + 0.3, 0.05], 0.03, 0.03);
          }
        }
        for (let k = 0; k < bays; k++) {
          const sc = (k + 0.5) * bayW;
          // window air conditioners perched on the sills
          for (let fl = 0; fl < Math.min(floors, 5); fl++) {
            if (r() < 0.14) {
              const ac = new THREE.Group();
              add(G.box(0.82, 0.46, 0.62), mat.steel, ac, 0, 0, 0.06);
              add(G.box(0.7, 0.34, 0.02), mat.gunmetal, ac, 0, 0, 0.38);
              for (let v = -2; v <= 2; v++) add(G.box(0.66, 0.012, 0.03), mat.steel, ac, 0, v * 0.06, 0.39);
              add(G.box(0.05, 0.36, 0.04), mat.rust, ac, 0.28, -0.3, 0.26, 0, 0, 0.5);
              add(G.box(0.05, 0.36, 0.04), mat.rust, ac, -0.28, -0.3, 0.26, 0, 0, -0.5);
              place(sc + (r() - 0.5) * 0.3, GROUND_FLOOR_H + fl * FLOOR_H + wy0 * FLOOR_H + 0.25, 0, ac);
            }
          }
          if (!main) continue;
          // awnings on a tube frame with a scalloped valance
          if (r() < 0.26) {
            const aw = new THREE.Group();
            const w = bayW * 0.86;
            const tilt = 0.42 + r() * 0.2;
            const cloth = add(G.box(w, 0.03, 1.3), mat.cloth, aw, 0, 0, 0.6, tilt);
            cloth.rotation.z = (r() - 0.5) * 0.1;
            const dropY = -Math.sin(tilt) * 0.65;
            const outZ = 0.6 + Math.cos(tilt) * 0.65;
            for (let v = 0; v < 7; v++) add(G.box(w / 7 - 0.02, 0.16 + (v % 2) * 0.03, 0.02), mat.cloth, aw, -w / 2 + (v + 0.5) * (w / 7), dropY - 0.1, outZ);
            add(G.cyl(0.02, 0.02, w, 6), mat.gunmetal, aw, 0, dropY, outZ, 0, 0, Math.PI / 2);
            for (const sx of [-1, 1]) {
              add(G.cyl(0.018, 0.018, 1.32, 6), mat.gunmetal, aw, sx * w * 0.48, -0.02, 0.6, Math.PI / 2 + tilt);
              add(G.cyl(0.016, 0.016, 1.2, 6), mat.gunmetal, aw, sx * w * 0.48, dropY - 0.2, outZ / 2, Math.PI / 2 - 0.28);
            }
            place(sc, SHOP_OPEN[2] * GROUND_FLOOR_H + 0.04, 0, aw);
          }
          // bulkhead lamp over the odd doorway
          if (r() < 0.16) {
            const lampG = new THREE.Group();
            add(G.rbox(0.26, 0.12, 0.16, 0.02, 1), mat.gunmetal, lampG, 0, 0, 0.08);
            add(G.box(0.2, 0.05, 0.1), mat.lampLens, lampG, 0, -0.07, 0.1).castShadow = false;
            place(sc, GROUND_FLOOR_H - 0.36, 0, lampG);
          }
        }
        // vertical blade sign on brackets
        if (main && r() < 0.5 && floors >= 3) {
          const teal = r() < 0.4;
          const words = ["HOTEL", "BAR", "CLINIC", "ARCADE", "TRANSIT", "NOODLE"];
          const word = words[Math.floor(r() * words.length)];
          const tex = makeLabel(word, teal ? "#5ef2e0" : "#ff9438", "#0b0b0d", 512, 128, true);
          tex.rotation = Math.PI / 2;
          tex.center.set(0.5, 0.5);
          const lit = r() < 0.75;
          const signMat = new THREE.MeshStandardMaterial({
            map: tex,
            emissiveMap: tex,
            emissive: 0xffffff,
            emissiveIntensity: lit ? 2.4 : 0.15,
            roughness: 0.5,
            metalness: 0.3,
          });
          const s = new THREE.Group();
          add(G.box(0.16, 3.7, 0.94), mat.gunmetal, s, 0, 0, 0.66);
          for (const sx of [-1, 1]) {
            // one face each way, so the lettering reads from both ends of the street
            const face = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 3.4), signMat);
            face.position.set(sx * 0.085, 0, 0.66);
            face.rotation.y = (sx * Math.PI) / 2;
            face.userData.keep = true;
            s.add(face);
          }
          for (const by of [1.5, -1.5]) {
            add(G.box(0.05, 0.05, 0.7), mat.gunmetal, s, 0, by, 0.3);
            add(G.box(0.03, 0.03, 0.62), mat.gunmetal, s, 0, by - 0.22, 0.3, 0.7);
          }
          add(G.cyl(0.012, 0.012, 1.1, 5), mat.rubber, s, 0, 2.2, 0.36, 1.0);
          s.rotation.z = (r() - 0.5) * 0.06;
          place(width * (0.3 + r() * 0.4), GROUND_FLOOR_H + 2.6, 0, s);
        }
        // rooftop hoarding facing the street
        if (main && !ruined && bays >= 3 && floors <= 6 && billboards < BILLBOARDS.length && r() < 0.5) {
          const [text, fg, bg] = BILLBOARDS[billboards++];
          const bwid = Math.min(width - 1, 8.4);
          const bhgt = 3.0;
          const tex = makeLabel(text, fg, bg, 1024, 384, true);
          const lit = billboards !== 3;
          const bm = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: lit ? 1.5 : 0.12, roughness: 0.6, metalness: 0.1 });
          const g = new THREE.Group();
          const face = new THREE.Mesh(new THREE.PlaneGeometry(bwid, bhgt), bm);
          face.position.set(0, 1.6 + bhgt / 2, 0.06);
          face.userData.keep = true;
          g.add(face);
          place(width / 2, roofTop, -0.5, g);
          const s0 = width / 2 - bwid / 2;
          const s1 = width / 2 + bwid / 2;
          block(B.iron, f, s0 - 0.08, s1 + 0.08, roofTop + 1.5, roofTop + 1.7 + bhgt, -0.56, -0.46);
          for (let k = 0; k <= 4; k++) {
            const s = s0 + ((s1 - s0) * k) / 4;
            beam(B.iron, f, [s, roofTop, -0.6], [s, roofTop + 1.7 + bhgt, -0.6], 0.1, 0.1);
            beam(B.iron, f, [s, roofTop, -2.2], [s, roofTop + 1.2 + bhgt, -0.66], 0.07, 0.07);
          }
          beam(B.iron, f, [s0, roofTop + 1.3, -0.4], [s1, roofTop + 1.3, -0.4], 0.5, 0.04);
          for (let k = 0; k < 4; k++) {
            const s = s0 + ((s1 - s0) * (k + 0.5)) / 4;
            beam(B.iron, f, [s, roofTop + 1.75 + bhgt, -0.5], [s, roofTop + 2.0 + bhgt, 0.5], 0.03, 0.03);
            const lampM = add(G.box(0.3, 0.06, 0.14), lit ? mat.lampLens : mat.polymer, new THREE.Group(), 0, 0, 0);
            lampM.castShadow = false;
            place(s, roofTop + 2.0 + bhgt, 0.5, lampM.parent!);
          }
        }
      }

      B.roofs.top(minx, maxx, minz, maxz, top, 0.2);

      // shell-struck upper storey: broken brick left standing above the roofline
      if (ruined) {
        const step = BAY_W / 2;
        for (const side of ["+x", "-x", "+z", "-z"] as Side[]) {
          const { f, width } = frameOf(minx, maxx, minz, maxz, side);
          let h0 = r() * FLOOR_H;
          for (let u = 0; u < width - 0.01; u += step) {
            const u1 = Math.min(width, u + step);
            const h1 = r() < 0.25 ? 0 : r() * FLOOR_H * 1.3;
            const uu = (f.rx * f.ox + f.rz * f.oz) / PARTY_TILE;
            fq(
              B.party,
              f,
              [
                [u, top, -0.12],
                [u1, top, -0.12],
                [u1, top + h1, -0.12],
                [u, top + h0, -0.12],
              ],
              [0, 0, 1],
              [
                [uu + u / PARTY_TILE, top / PARTY_TILE],
                [uu + u1 / PARTY_TILE, top / PARTY_TILE],
                [uu + u1 / PARTY_TILE, (top + h1) / PARTY_TILE],
                [uu + u / PARTY_TILE, (top + h0) / PARTY_TILE],
              ],
            );
            if (h1 > 1.2 && r() < 0.5) beam(B.iron, f, [u1, top + h1 - 0.3, -0.14], [u1 + (r() - 0.5) * 0.5, top + h1 + 0.5 + r() * 0.6, -0.2], 0.03, 0.03);
            h0 = h1;
          }
        }
      }

      // --- roofscape, kept near the street edge where it shows ---
      const { f: mf, width: mw } = frameOf(minx, maxx, minz, maxz, inward);
      const onRoof = (s: number, d: number, o: THREE.Object3D, ry = 0) => {
        const p = toWorld(mf, [s, top, d]);
        o.position.set(p[0], p[1], p[2]);
        o.rotation.y = Math.atan2(mf.nx, mf.nz) + ry;
        props.add(o);
      };
      if (r() < 0.55) {
        // timber water tank on a steel stand
        const tank = new THREE.Group();
        add(G.cyl(0.92, 0.98, 1.7, 16), mat.gunWood, tank, 0, 2.05, 0);
        for (const y of [1.4, 1.9, 2.4, 2.8]) add(G.torus(0.97 - (y - 1.4) * 0.03, 0.022, 4, 14), mat.rust, tank, 0, y, 0, Math.PI / 2);
        add(G.cone(1.02, 0.55, 16), mat.rust, tank, 0, 3.18, 0);
        add(G.box(2.0, 0.1, 0.12), mat.iron, tank, 0, 1.15, 0.6);
        add(G.box(2.0, 0.1, 0.12), mat.iron, tank, 0, 1.15, -0.6);
        for (const [lx, lz] of [
          [0.7, 0.6],
          [-0.7, 0.6],
          [0.7, -0.6],
          [-0.7, -0.6],
        ]) {
          add(G.box(0.09, 1.2, 0.09), mat.iron, tank, lx, 0.6, lz);
          add(G.box(0.04, 1.5, 0.04), mat.iron, tank, lx, 0.6, 0, lx > 0 ? 0.9 : -0.9, 0, 0);
        }
        for (const lx of [-0.14, 0.14]) add(G.box(0.03, 2.9, 0.03), mat.iron, tank, lx, 1.5, 1.02);
        for (let y = 0.3; y < 2.9; y += 0.3) add(G.box(0.3, 0.025, 0.025), mat.iron, tank, 0, y, 1.02);
        onRoof(mw * (0.25 + r() * 0.5), -1.6 - r() * 0.8, tank);
      }
      if (r() < 0.6) {
        // stair bulkhead with a steel door
        const hut = new THREE.Group();
        add(G.box(2.2, 2.3, 2.6), mat.partyWall, hut, 0, 1.15, 0);
        add(G.box(2.4, 0.12, 2.8), mat.trim, hut, 0, 2.36, 0, 0.08);
        add(G.box(0.86, 1.9, 0.06), mat.gunmetal, hut, 0.3, 0.97, 1.31);
        add(G.box(0.06, 0.12, 0.05), mat.steel, hut, 0.62, 1.0, 1.35);
        onRoof(mw * (0.2 + r() * 0.6), -3.6 - r() * 1.2, hut, (r() - 0.5) * 0.2);
      }
      const kit = 1 + Math.floor(r() * 3);
      for (let k = 0; k < kit; k++) {
        const pick = r();
        const g = new THREE.Group();
        if (pick < 0.4) {
          // packaged air handler with fan cowls
          add(G.box(1.6, 0.9, 1.0), mat.steel, g, 0, 0.6, 0);
          add(G.box(1.7, 0.12, 1.1), mat.gunmetal, g, 0, 0.1, 0);
          for (const fx of [-0.4, 0.4]) {
            add(G.cyl(0.32, 0.32, 0.1, 14), mat.gunmetal, g, fx, 1.08, 0);
            add(G.cyl(0.26, 0.26, 0.11, 14), mat.polymer, g, fx, 1.09, 0);
          }
          for (let v = 0; v < 6; v++) add(G.box(0.7, 0.03, 0.02), mat.gunmetal, g, 0.35, 0.36 + v * 0.09, 0.51);
          add(G.cyl(0.07, 0.07, 1.4, 8), mat.rust, g, -1.3, 0.2, 0, 0, 0, Math.PI / 2);
        } else if (pick < 0.7) {
          // vent stack with a rain cowl
          add(G.cyl(0.16, 0.18, 1.3, 10), mat.rust, g, 0, 0.65, 0);
          add(G.cone(0.3, 0.2, 10), mat.rust, g, 0, 1.5, 0);
          add(G.cyl(0.24, 0.24, 0.04, 10), mat.gunmetal, g, 0, 0.02, 0);
        } else {
          // dish on a mast
          add(G.cyl(0.03, 0.04, 1.6, 6), mat.gunmetal, g, 0, 0.8, 0);
          const dish = add(G.sph(0.5, 10, 6), mat.steel, g, 0, 1.6, 0.1, -0.9, 0, 0, 1, 0.28, 1);
          dish.rotation.y = r() * 2;
          add(G.cyl(0.012, 0.012, 0.5, 5), mat.gunmetal, g, 0, 1.75, 0.3, 0.7);
        }
        onRoof(mw * (0.1 + r() * 0.8), -0.9 - r() * 2.4, g, r() * 0.6);
      }
      if (r() < 0.5) {
        const ant = new THREE.Group();
        const hgt = 3 + r() * 5;
        add(G.cyl(0.03, 0.05, hgt, 6), mat.gunmetal, ant, 0, hgt / 2, 0);
        add(G.box(0.9, 0.03, 0.03), mat.gunmetal, ant, 0, hgt * 0.7, 0);
        add(G.box(0.6, 0.03, 0.03), mat.gunmetal, ant, 0, hgt * 0.85, 0);
        add(G.box(0.4, 0.03, 0.03), mat.gunmetal, ant, 0, hgt * 0.95, 0);
        for (const gx of [-1, 1]) add(G.cyl(0.006, 0.006, hgt * 0.9, 4), mat.rubber, ant, gx * 0.5, hgt * 0.35, 0, 0, 0, gx * 0.72);
        ant.rotation.z = (r() - 0.5) * 0.2;
        onRoof(mw * (0.1 + r() * 0.8), -1 - r() * 3, ant);
      }
      t += seg;
    });
  });

  // distant skyline ring: silhouettes that sell the scale of the dead city
  for (let i = 0; i < 64; i++) {
    const side = i % 2 ? 1 : -1;
    const z = 60 - r() * 220;
    const x = side * (38 + r() * 70);
    const w = 10 + r() * 16;
    const d = 10 + r() * 16;
    const floors = 6 + Math.floor(r() * 22);
    const top = GROUND_FLOOR_H + floors * FLOOR_H;
    const f = B.fac[i % B.fac.length];
    const cutA = r() * 8;
    const cutB = r() * 8;
    f.wallX(x + w / 2, z - d / 2, z + d / 2, 0, top - cutA, top - cutB, 1, FACADE_TILE_W, FACADE_TILE_H);
    f.wallX(x - w / 2, z - d / 2, z + d / 2, 0, top - cutA, top - cutB, -1, FACADE_TILE_W, FACADE_TILE_H);
    f.wallZ(z + d / 2, x - w / 2, x + w / 2, 0, top - cutB, top - cutB, 1, FACADE_TILE_W, FACADE_TILE_H);
    f.wallZ(z - d / 2, x - w / 2, x + w / 2, 0, top - cutA, top - cutA, -1, FACADE_TILE_W, FACADE_TILE_H);
    // a roof deck inside the broken parapet, so no tower is hollow against the sky
    B.roofs.top(x - w / 2, x + w / 2, z - d / 2, z + d / 2, top - Math.max(cutA, cutB) - 0.3, 0.2);
    if (floors > 11 && r() < 0.65) {
      // setback crown, and on some a mast with an aircraft beacon still burning
      const cw = w * (0.42 + r() * 0.2);
      const cd = d * (0.42 + r() * 0.2);
      const y0 = top - 9;
      const y1 = top + (2 + Math.floor(r() * 5)) * FLOOR_H;
      f.wallX(x + cw / 2, z - cd / 2, z + cd / 2, y0, y1, y1, 1, FACADE_TILE_W, FACADE_TILE_H);
      f.wallX(x - cw / 2, z - cd / 2, z + cd / 2, y0, y1, y1, -1, FACADE_TILE_W, FACADE_TILE_H);
      f.wallZ(z + cd / 2, x - cw / 2, x + cw / 2, y0, y1, y1, 1, FACADE_TILE_W, FACADE_TILE_H);
      f.wallZ(z - cd / 2, x - cw / 2, x + cw / 2, y0, y1, y1, -1, FACADE_TILE_W, FACADE_TILE_H);
      B.roofs.top(x - cw / 2, x + cw / 2, z - cd / 2, z + cd / 2, y1, 0.2);
      if (r() < 0.6) {
        const mh = 8 + r() * 14;
        add(G.box(0.5, mh, 0.5), mat.iron, props, x, y1 + mh / 2, z).castShadow = false;
        add(G.box(2.6, 0.3, 0.3), mat.iron, props, x, y1 + mh * 0.72, z).castShadow = false;
        add(G.box(1.6, 0.25, 0.25), mat.iron, props, x, y1 + mh * 0.86, z).castShadow = false;
        add(G.box(0.8, 0.8, 0.8), mat.ember, props, x, y1 + mh + 0.4, z).castShadow = false;
      }
    } else if (r() < 0.4) {
      const tx = x + (r() - 0.5) * w * 0.5;
      const tz = z + (r() - 0.5) * d * 0.5;
      const ty = top - Math.max(cutA, cutB);
      add(G.cyl(1.7, 1.8, 3.4, 10), mat.rust, props, tx, ty + 4.2, tz).castShadow = false;
      add(G.cone(1.9, 1.1, 10), mat.rust, props, tx, ty + 6.4, tz).castShadow = false;
      for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(G.box(0.2, 2.6, 0.2), mat.iron, props, tx + lx * 1.2, ty + 1.3, tz + lz * 1.2).castShadow = false;
    }
  }
  // tower cranes left standing over the unfinished blocks at either end of the street
  for (const [cx, cz, ry] of [
    [-22, -138, 0.25],
    [27, 54, 2.7],
  ]) {
    const cg = new THREE.Group();
    const H = 64;
    const m = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, rz = 0) => {
      add(geo, mat.iron, cg, x, y, z, rx, 0, rz).castShadow = false;
    };
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) m(G.box(0.36, H, 0.36), sx * 1.1, H / 2, sz * 1.1);
    for (let y = 2, k = 0; y < H; y += 3.2, k++) {
      const lean = k % 2 ? 0.6 : -0.6;
      m(G.box(2.2, 0.16, 0.16), 0, y, 1.1);
      m(G.box(2.2, 0.16, 0.16), 0, y, -1.1);
      m(G.box(3.9, 0.14, 0.14), 0, y + 1.6, 1.1, 0, lean * 1.6);
      m(G.box(0.14, 0.14, 3.9), 1.1, y + 1.6, 0, lean * 1.6);
    }
    // slewing unit, cab, apex
    m(G.box(3.2, 1.4, 3.2), 0, H + 0.7, 0);
    add(G.box(2.0, 2.2, 1.8), mat.gunmetal, cg, 1.6, H + 0.3, 2.2).castShadow = false;
    m(G.box(0.4, 9, 0.4), 0, H + 5.9, 0);
    // jib and counter-jib: three chords laced together
    const jib = 44;
    const back = 14;
    for (const [oy, oz] of [[3.4, 0], [1.6, -0.8], [1.6, 0.8]]) m(G.box(jib + back, 0.24, 0.24), (jib - back) / 2, H + oy, oz);
    for (let x = -back + 1, k = 0; x < jib; x += 2.2, k++) {
      m(G.box(0.12, 2.1, 0.12), x, H + 2.5, k % 2 ? 0.4 : -0.4, k % 2 ? 0.42 : -0.42, 0.5);
    }
    add(G.box(4, 2.4, 2.2), mat.concrete, cg, -back + 2.2, H + 0.4, 0).castShadow = false;
    // pendant ties from the apex
    const tie = (x1: number) => {
      const dx = x1;
      const dy = -6.6;
      const len = Math.hypot(dx, dy);
      m(G.box(len, 0.1, 0.1), x1 / 2, H + 10.4 + dy / 2, 0, 0, Math.atan2(dy, dx));
    };
    tie(jib * 0.72);
    tie(-back + 1);
    // trolley, fall and hook block
    m(G.box(1.4, 0.5, 1.4), jib * 0.6, H + 1.2, 0);
    m(G.box(0.07, 22, 0.07), jib * 0.6, H - 10, 0);
    add(G.box(0.9, 1.2, 0.5), mat.hazard, cg, jib * 0.6, H - 21.4, 0).castShadow = false;
    add(G.box(0.7, 0.7, 0.7), mat.ember, cg, 0, H + 10.8, 0).castShadow = false;
    cg.position.set(cx, 0, cz);
    cg.rotation.y = ry;
    props.add(cg);
  }
  for (let i = 0; i < 14; i++) {
    const x = -70 + i * 11 + r() * 5;
    const z = (i % 2 ? -150 : 58) - r() * 20;
    const w = 12 + r() * 10;
    const top = GROUND_FLOOR_H + (8 + Math.floor(r() * 18)) * FLOOR_H;
    const f = B.fac[i % B.fac.length];
    const cut = r() * 9;
    f.wallZ(z + 6, x - w / 2, x + w / 2, 0, top, top - cut, 1, FACADE_TILE_W, FACADE_TILE_H);
    f.wallZ(z - 6, x - w / 2, x + w / 2, 0, top - cut, top, -1, FACADE_TILE_W, FACADE_TILE_H);
    f.wallX(x + w / 2, z - 6, z + 6, 0, top, top - cut, 1, FACADE_TILE_W, FACADE_TILE_H);
    f.wallX(x - w / 2, z - 6, z + 6, 0, top - cut, top, -1, FACADE_TILE_W, FACADE_TILE_H);
    B.roofs.top(x - w / 2, x + w / 2, z - 6, z + 6, top - cut - 0.3, 0.2);
    // These close the view down the street, so they get what survives the haze: a torn
    // crown of bare columns and floor plates, and the few windows still burning.
    const face = i % 2 ? z + 6.06 : z - 6.06;
    for (let k = 0; k < 7; k++) {
      const ch = 2 + r() * 9;
      add(G.box(0.7, ch, 0.7), mat.concrete, props, x + (r() - 0.5) * (w - 1), top - cut * r() + ch / 2 - 0.5, z + (r() - 0.5) * 11).castShadow = false;
    }
    for (let k = 0; k < 3; k++) {
      const sw = w * (0.3 + r() * 0.45);
      add(G.box(sw, 0.4, 12), mat.concrete, props, x + (r() - 0.5) * (w - sw), top - cut * 0.5 + k * FLOOR_H, z).castShadow = false;
    }
    const bays = Math.max(2, Math.floor(w / BAY_W));
    const storeys = Math.floor((top - cut - GROUND_FLOOR_H) / FLOOR_H);
    for (let k = 0; k < 5 + Math.floor(r() * 9); k++) {
      const wx = x + (Math.floor(r() * bays) - bays / 2 + 0.5) * BAY_W;
      const wy = GROUND_FLOOR_H + (Math.floor(r() * storeys) + 0.5) * FLOOR_H;
      add(G.box(1.5, 1.8, 0.1), r() < 0.8 ? mat.lampLens : mat.shadeGlow, props, wx, wy, face).castShadow = false;
    }
  }

  const out = new THREE.Group();
  const mk = (qb: QuadBuilder, m: THREE.Material, cast = true) => {
    if (qb.empty) return;
    const mesh = new THREE.Mesh(qb.build(), m);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    out.add(mesh);
  };
  B.fac.forEach((f, i) => mk(f, mat.facades[i]));
  mk(B.shop, mat.storefront);
  mk(B.party, mat.partyWall);
  mk(B.trim, mat.trim);
  mk(B.iron, mat.iron);
  mk(B.metal, mat.gunmetal);
  mk(B.roofs, mat.roof, false);
  return out;
}
