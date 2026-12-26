import * as THREE from "three";
import { G, add, bakeBones, bone, flat, plate, type PlateOpts } from "./build";
import type { Materials } from "./materials";
import { shadeShader } from "./materials";
import { makeLabel, makeSuitPlateSet } from "./textures";
import type { EnemyKind } from "./types";
import type { GunModel } from "./weapons";

/* ------------------------------------------------------------------ */
/* Vanguard exo-suit                                                   */
/* ------------------------------------------------------------------ */

type Arm = { upper: THREE.Group; lower: THREE.Group; hand: THREE.Group; shoulder: THREE.Vector3 };
type Leg = { thigh: THREE.Group; knee: THREE.Group; foot: THREE.Group };

export type PlayerRig = {
  group: THREE.Group;
  roll: THREE.Group;
  hips: THREE.Group;
  spine: THREE.Group;
  head: THREE.Group;
  armL: Arm;
  armR: Arm;
  legL: Leg;
  legR: Leg;
  gunMount: THREE.Group;
  gun: GunModel | null;
  phase: number;
  legYaw: number;
  move: number;
};

export type PlayerAnim = {
  dt: number;
  t: number;
  speed: number;
  /** Velocity in the facing frame, each -1..1. */
  fwd: number;
  side: number;
  sprint: boolean;
  pitch: number;
  ads: number;
  kick: number;
  /** 0..1 progress, or -1 when idle. */
  reload: number;
  dodge: number;
  swap: number;
  dead: number;
  grounded: boolean;
};

const UPPER = 0.32;
const LOWER = 0.32;
/** Elbow to wrist; the gauntlet turns on its own joint past this. */
const WRIST = 0.285;
const HIP_Y = 0.965;
const ROLL_Y = 0.6;
const THIGH = 0.42;
const SHIN = 0.39;

const sm = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Linear peak: 1 at c, falling to 0 at c ± w. */
const tri = (x: number, c: number, w: number) => Math.max(0, 1 - Math.abs(x - c) / w);
/** Piecewise-linear profile through [x, y] points. */
const prof = (x: number, pts: [number, number][]) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return pts[pts.length - 1][1];
};
/** Hard-edged plate: flat facets between the listed creases. */
const pl = (o: PlateOpts) => plate({ flat: true, ...o });

/**
 * Vanguard-7: a lean human frame in a ribbed undersuit, wearing plate armour
 * built the way steel is actually worked: flat facets meeting at hard creases,
 * overlapping lames at every joint, bolted and strapped on.
 */
export function createExoSuit(mat: Materials): PlayerRig {
  const group = new THREE.Group();
  const roll = bone(group, "roll", 0, ROLL_Y, 0);
  const hips = bone(roll, "hips", 0, HIP_Y - ROLL_Y, 0);
  // forged steel with its own per-piece wear texture
  const suit = makeSuitPlateSet(17, mat.texScale < 1 ? 512 : 1024);
  const A = mat.armor.clone();
  A.color.setHex(0xf4f7fc);
  A.map = suit.map ?? null;
  A.normalMap = suit.normalMap ?? null;
  A.roughnessMap = suit.roughnessMap ?? null;
  A.normalScale.set(1.0, 1.0);
  A.metalness = 0.7;
  A.roughness = 1.0;
  A.clearcoat = 0;
  A.envMapIntensity = 2.0;
  // the same steel carrying painted unit markings
  const marked = (set: { map?: THREE.Texture; roughnessMap?: THREE.Texture }) => {
    const m = A.clone();
    m.map = set.map ?? null;
    m.roughnessMap = set.roughnessMap ?? null;
    return m;
  };
  const AS = marked(suit.stripe);
  const AB = marked(suit.bar);
  const T = mat.armorTrim;
  const U = mat.undersuit;
  const P = mat.polymer;
  const HALF = Math.PI / 2;
  const TAU = Math.PI * 2;
  /** Hex bolt standing off a surface that faces angle `a` around the y axis. */
  const stud = (parent: THREE.Object3D, a: number, r: number, y: number, cx = 0, cz = 0, size = 0.0075) =>
    add(flat(G.cyl(size, size, 0.007, 6)), mat.steel, parent, cx + Math.sin(a) * r, y, cz + Math.cos(a) * r, HALF, 0, -a);

  /* pelvis ------------------------------------------------------------ */
  add(G.sph(0.16, 16, 12), U, hips, 0, -0.03, 0, 0, 0, 0, 1.08, 0.76, 0.84);
  add(flat(G.cyl(0.158, 0.165, 0.05, 12)), P, hips, 0, 0.075, 0, 0, 0, 0, 1, 1, 0.82);
  add(flat(G.cyl(0.161, 0.167, 0.012, 12)), T, hips, 0, 0.075, 0, 0, 0, 0, 1, 1, 0.82);
  add(G.rbox(0.07, 0.048, 0.03, 0.004), mat.steel, hips, 0, 0.075, 0.134);
  add(G.box(0.03, 0.02, 0.008), mat.ember, hips, 0, 0.075, 0.151).castShadow = false;
  // fauld: keeled front plate and a split seat plate
  add(
    pl({ len: 0.16, r0: 0.168, r1: 0.1, arc: 1.5, sz: 0.84, thick: 0.012, u: [-0.5, 0, 0.5], v: [0.45], bot: (u) => 0.02 - 0.035 * tri(u, 0, 0.6), shape: (u) => 0.012 * tri(u, 0, 0.6) }),
    A, hips, 0, 0.048, 0,
  );
  add(
    pl({ len: 0.13, r0: 0.17, r1: 0.15, arc: 2.3, center: Math.PI, sz: 0.84, thick: 0.011, u: [-0.5, 0, 0.5], v: [0.5], bot: (u) => 0.035 * tri(u, 0, 0.5), shape: (u) => 0.008 * tri(Math.abs(u), 0.5, 0.5) }),
    A, hips, 0, 0.048, 0,
  );
  for (const s of [-1, 1]) {
    // tassets: two overlapping lames hung from the belt so the thigh swings under them
    add(
      pl({ len: 0.085, r0: 0.112, r1: 0.126, arc: 1.7, center: s * HALF, thick: 0.011, u: [-0.5, 0, 0.5], v: [0.5], bot: (u) => 0.016 - 0.032 * tri(u, 0, 0.7), shape: (u) => 0.006 * tri(u, 0, 0.5) }),
      A, hips, s * 0.095, -0.045, 0,
    );
    add(
      pl({ len: 0.095, r0: 0.12, r1: 0.128, arc: 1.8, center: s * HALF, thick: 0.012, u: [-0.5, 0, 0.5], v: [0.5], bot: (u) => 0.012 - 0.024 * tri(u, 0, 0.7), shape: (u) => 0.007 * tri(u, 0, 0.5) }),
      A, hips, s * 0.095, 0.034, 0,
    );
    for (const k of [-0.55, 0.55]) stud(hips, s * HALF + k, 0.127, 0.012, s * 0.095);
    add(G.rbox(0.07, 0.085, 0.04, 0.006), P, hips, s * 0.115, 0.03, 0.123, 0, s * 0.4, 0);
    add(G.rbox(0.072, 0.02, 0.042, 0.004), T, hips, s * 0.115, 0.062, 0.123, 0, s * 0.4, 0);
    add(G.rbox(0.07, 0.085, 0.04, 0.006), P, hips, s * 0.11, 0.03, -0.134, 0, s * -0.3, 0);
    add(G.rbox(0.072, 0.02, 0.042, 0.004), T, hips, s * 0.11, 0.062, -0.134, 0, s * -0.3, 0);
  }
  // frag canisters racked on the back of the belt
  for (const gx of [-0.034, 0.034]) {
    add(flat(G.cyl(0.024, 0.024, 0.062, 8)), mat.gunmetal, hips, gx, 0.035, -0.158);
    add(flat(G.cyl(0.011, 0.011, 0.02, 6)), mat.steel, hips, gx, 0.076, -0.158);
    add(G.box(0.05, 0.008, 0.006), mat.ember, hips, gx, 0.035, -0.183).castShadow = false;
  }

  /* torso ------------------------------------------------------------- */
  const spine = bone(hips, "spine", 0, 0.1, 0);
  const torso = G.lathe("vg-torso2", [
    [0.146, -0.02],
    [0.138, 0.07],
    [0.146, 0.15],
    [0.178, 0.25],
    [0.204, 0.34],
    [0.2, 0.41],
    [0.15, 0.465],
    [0.074, 0.5],
    [0.054, 0.53],
  ], 22);
  add(torso, U, spine, 0, 0, 0, 0, 0, 0, 1, 1, 0.74);
  for (const s of [-1, 1]) add(G.cap(0.048, 0.11, 8), U, spine, s * 0.115, 0.458, -0.012, 0, 0, s * 1.15);
  const swell = (v: number) => prof(v, [[0, 0], [0.2, 0.03], [0.52, 0.042], [0.82, 0.024], [1, 0.008]]);
  // breastplate: a centre keel with flat planes breaking away over each pectoral
  add(
    pl({
      len: 0.225, r0: 0.17, r1: 0.182, arc: 3.0, sz: 0.79, thick: 0.014,
      u: [-0.74, -0.42, 0, 0.42, 0.74], v: [0.2, 0.52, 0.82],
      shape: (u, v) => swell(v) + 0.016 * tri(u, 0, 0.74) * prof(v, [[0, 0.4], [0.52, 1], [1, 0.5]]),
      top: (u) => -0.062 * tri(u, 0, 0.42) - 0.055 * sm(0.6, 1, Math.abs(u)),
      bot: (u) => 0.024 * tri(u, 0, 0.42) + 0.03 * sm(0.6, 1, Math.abs(u)),
    }),
    A, spine, 0, 0.455, 0,
  );
  // back plate: flat shoulder-blade planes either side of a spine channel
  add(
    pl({
      len: 0.235, r0: 0.17, r1: 0.18, arc: 3.0, center: Math.PI, sz: 0.77, thick: 0.014,
      u: [-0.72, -0.36, 0, 0.36, 0.72], v: [0.2, 0.52, 0.82],
      shape: (u, v) => swell(v) + 0.014 * tri(Math.abs(u), 0.36, 0.36) * prof(v, [[0, 0.5], [0.4, 1], [1, 0.3]]),
      top: (u) => -0.02 * tri(u, 0, 0.36) - 0.055 * sm(0.6, 1, Math.abs(u)),
      bot: (u) => 0.03 * sm(0.6, 1, Math.abs(u)) - 0.02 * tri(u, 0, 0.36),
    }),
    A, spine, 0, 0.455, 0,
  );
  // articulated abdominal lames, each a chevron overlapping the one below
  const lames: [number, number, number, number][] = [
    [0.232, 0.186, 0.168, 3.0],
    [0.172, 0.168, 0.158, 2.9],
    [0.112, 0.158, 0.16, 2.8],
  ];
  for (const [y, r0, r1, arc] of lames) {
    add(
      pl({ len: 0.076, r0, r1, arc, sz: 0.77, thick: 0.01, u: [-0.55, 0, 0.55], v: [0.5], top: (u) => 0.018 * tri(u, 0, 0.55), bot: (u) => 0.016 * tri(u, 0, 0.55), shape: (u) => 0.007 * tri(u, 0, 0.55) }),
      A, spine, 0, y, 0,
    );
    for (const k of [-1, 1]) stud(spine, k * 1.1, (r0 + 0.004) * 0.9, y - 0.03, 0, 0, 0.006);
  }
  // kidney plates either side of the lumbar spine
  for (const s of [-1, 1]) {
    add(
      pl({ len: 0.16, r0: 0.184, r1: 0.16, arc: 1.15, center: Math.PI + s * 0.8, sz: 0.77, thick: 0.011, u: [0], v: [0.5], top: (u) => -0.02 * Math.abs(u), bot: (u) => 0.03 * Math.abs(u), shape: (u) => 0.005 * tri(u, 0, 1) }),
      A, spine, 0, 0.225, 0,
    );
  }
  // lumbar segments
  for (let i = 0; i < 4; i++) {
    add(G.rbox(0.07 - i * 0.004, 0.042, 0.03, 0.004), T, spine, 0, 0.2 - i * 0.052, -0.124 + i * 0.006);
    add(G.rbox(0.02, 0.02, 0.034, 0.003), mat.steel, spine, 0, 0.2 - i * 0.052, -0.127 + i * 0.006);
  }
  // chest core in a hex bezel, unit bar, bolt line, side closures
  add(flat(G.cyl(0.022, 0.022, 0.016, 6)), mat.ember, spine, 0, 0.352, 0.174, HALF - 0.08).castShadow = false;
  add(flat(G.torus(0.029, 0.008, 4, 6)), mat.steel, spine, 0, 0.352, 0.178, -0.08);
  add(G.box(0.055, 0.016, 0.008), mat.accent, spine, -0.098, 0.392, 0.158, -0.1, -0.5, 0);
  for (const k of [-1, 1]) {
    stud(spine, k * 0.62, 0.196, 0.405);
    stud(spine, k * 0.95, 0.186, 0.375);
    stud(spine, k * 0.5, 0.2, 0.27);
  }
  for (const s of [-1, 1]) {
    for (const y of [0.3, 0.36]) {
      add(G.rbox(0.014, 0.03, 0.1, 0.003), P, spine, s * 0.207, y, 0);
      add(G.rbox(0.016, 0.022, 0.03, 0.003), mat.steel, spine, s * 0.21, y, 0.01);
    }
    // feed hose from the pack round to the chest
    const hose = add(G.torus(0.14, 0.011, 6, 14, Math.PI * 0.75), U, spine, s * 0.06, 0.25, -0.02);
    hose.rotation.set(HALF, 0, s > 0 ? -0.3 : Math.PI * 0.25 + 0.3);
  }
  // yoke: a keeled plate closing the gap between breastplate and collar
  add(
    pl({ len: 0.075, r0: 0.113, r1: 0.176, arc: 2.5, sz: 0.8, thick: 0.01, u: [-0.5, 0, 0.5], v: [0.5], top: (u) => -0.012 * tri(u, 0, 0.5), shape: (u) => 0.008 * tri(u, 0, 0.5) }),
    A, spine, 0, 0.497, 0,
  );
  for (const k of [-0.7, 0.7]) stud(spine, k, 0.15, 0.452, 0, 0, 0.006);
  // gorget: an eight-sided collar, with a standing guard at the back of the neck
  add(
    pl({ len: 0.06, r0: 0.07, r1: 0.108, arc: TAU * 0.999, center: Math.PI, sz: 0.95, thick: 0.009, u: [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75], v: [0.5] }),
    T, spine, 0, 0.535, 0,
  );
  add(
    pl({ len: 0.075, r0: 0.084, r1: 0.102, arc: 2.6, center: Math.PI, sz: 0.95, thick: 0.009, u: [-0.5, 0, 0.5], v: [0.5], top: (u) => -0.03 * Math.abs(u) }),
    A, spine, 0, 0.578, 0,
  );
  // life-support pack: the part the chase camera actually stares at. A wedge-profiled housing
  // carrying two armoured blades either side of a finned heat exchanger.
  const packProfile = new THREE.Shape();
  (
    [
      [0, 0.235],
      [0.052, 0.235],
      [0.078, 0.262],
      [0.094, 0.33],
      [0.094, 0.46],
      [0.07, 0.507],
      [0, 0.507],
    ] as [number, number][]
  ).forEach(([d, y], i) => (i ? packProfile.lineTo(d, y) : packProfile.moveTo(d, y)));
  const packGeo = new THREE.ExtrudeGeometry(packProfile, { depth: 0.19, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1 });
  packGeo.translate(0, 0, -0.095);
  packGeo.rotateY(HALF);
  add(packGeo, T, spine, 0, 0, -0.152);
  const PZ = -0.248;
  for (const s of [-1, 1]) {
    add(G.rbox(0.062, 0.128, 0.014, 0.004), A, spine, s * 0.06, 0.395, PZ - 0.004);
    add(G.box(0.05, 0.006, 0.004), mat.gunmetal, spine, s * 0.06, 0.37, PZ - 0.012);
    for (const [bx, by] of [[-0.022, 0.05], [0.022, 0.05], [-0.022, -0.05], [0.022, -0.05]]) stud(spine, Math.PI, -PZ + 0.012, 0.395 + by, s * 0.06 + bx, 0, 0.005);
    // latch dogs holding the blades down
    add(G.rbox(0.016, 0.022, 0.012, 0.003), mat.steel, spine, s * 0.096, 0.43, PZ + 0.004);
    add(G.rbox(0.016, 0.022, 0.012, 0.003), mat.steel, spine, s * 0.096, 0.36, PZ + 0.004);
  }
  // heat exchanger: a lit core seen through a stack of fins
  add(G.box(0.044, 0.136, 0.006), mat.gunmetal, spine, 0, 0.395, PZ + 0.002);
  add(G.box(0.022, 0.124, 0.006), mat.ember, spine, 0, 0.395, PZ - 0.002).castShadow = false;
  for (let i = 0; i < 9; i++) add(G.box(0.042, 0.005, 0.016), mat.gunmetal, spine, 0, 0.339 + i * 0.014, PZ - 0.008, 0.35);
  for (const s of [-1, 1]) add(G.box(0.004, 0.136, 0.018), mat.steel, spine, s * 0.023, 0.395, PZ - 0.007);
  // bedroll tube across the top, strapped down
  add(flat(G.cyl(0.03, 0.03, 0.184, 10)), mat.gunmetal, spine, 0, 0.512, -0.198, 0, 0, HALF);
  for (const s of [-1, 1]) {
    add(flat(G.cyl(0.033, 0.033, 0.012, 10)), mat.steel, spine, s * 0.094, 0.512, -0.198, 0, 0, HALF);
    add(flat(G.cyl(0.0315, 0.0315, 0.016, 10)), P, spine, s * 0.05, 0.512, -0.198, 0, 0, HALF);
  }
  // intake louvres on the lower slope
  for (let i = -3; i <= 3; i++) add(G.box(0.012, 0.05, 0.008), mat.gunmetal, spine, i * 0.02, 0.297, -0.24, 0.24);
  add(G.box(0.15, 0.006, 0.01), mat.steel, spine, 0, 0.328, -0.246);
  for (const s of [-1, 1]) {
    // exhaust cans
    add(flat(G.cyl(0.027, 0.02, 0.09, 8)), mat.gunmetal, spine, s * 0.074, 0.222, -0.2, 0.12);
    add(flat(G.torus(0.024, 0.005, 4, 8)), mat.steel, spine, s * 0.074, 0.25, -0.197, HALF + 0.12);
    add(flat(G.cyl(0.015, 0.015, 0.012, 8)), mat.ember, spine, s * 0.074, 0.176, -0.206, 0.12).castShadow = false;
    // cell rack on each flank
    add(G.rbox(0.02, 0.14, 0.055, 0.004), mat.gunmetal, spine, s * 0.106, 0.39, -0.205);
    for (let i = 0; i < 3; i++) {
      add(flat(G.cyl(0.015, 0.015, 0.026, 8)), mat.steel, spine, s * 0.124, 0.345 + i * 0.045, -0.205, 0, 0, HALF);
      add(flat(G.cyl(0.009, 0.009, 0.03, 6)), mat.ember, spine, s * 0.126, 0.345 + i * 0.045, -0.205, 0, 0, HALF).castShadow = false;
    }
    // umbilical up to the helmet
    const cord = add(G.torus(0.075, 0.007, 5, 10, Math.PI * 0.6), U, spine, s * 0.04, 0.505, -0.13);
    cord.rotation.set(0, HALF, 0.5);
    const strap = add(G.torus(0.118, 0.012, 5, 12, Math.PI * 0.9), P, spine, s * 0.105, 0.4, 0.0);
    strap.rotation.set(0, HALF, 0.15);
    // pauldron: a faceted cap over two sliding lames
    add(
      pl({ len: 0.06, r0: 0.08, r1: 0.09, arc: 2.2, center: s * HALF, sz: 1.15, thick: 0.01, u: [-0.5, 0, 0.5], v: [0.5], bot: (u) => 0.02 * Math.abs(u) - 0.01, shape: (u) => 0.005 * tri(u, 0, 0.5) }),
      A, spine, s * 0.216, 0.385, 0, 0, 0, s * -0.08,
    );
    add(
      pl({ len: 0.065, r0: 0.084, r1: 0.096, arc: 2.5, center: s * HALF, sz: 1.15, thick: 0.01, u: [-0.5, 0, 0.5], v: [0.5], bot: (u) => 0.022 * Math.abs(u) - 0.012, shape: (u) => 0.006 * tri(u, 0, 0.5) }),
      A, spine, s * 0.214, 0.428, 0, 0, 0, s * -0.1,
    );
    add(
      pl({
        len: 0.125, r0: 0.012, r1: 0.03, arc: 3.1, center: s * HALF, sz: 1.2, thick: 0.012,
        u: [-0.62, -0.24, 0.24, 0.62], v: [0.3, 0.66],
        bot: (u) => 0.03 * Math.abs(u) - 0.014,
        shape: (u, v) => prof(v, [[0, 0], [0.3, 0.046], [0.66, 0.063], [1, 0.068]]) + 0.006 * tri(u, 0, 0.5) * sm(0.2, 0.6, v),
      }),
      AS, spine, s * 0.212, 0.518, 0, 0, 0, s * -0.12,
    );
    for (const k of [-0.9, 0.9]) stud(spine, s * HALF + k, 0.106, 0.425, s * 0.214, 0, 0.007);
  }
  add(G.box(0.012, 0.06, 0.05), mat.accent, spine, -0.312, 0.45, 0, 0, 0, 0.2);
  add(G.cyl(0.004, 0.003, 0.24, 5), mat.gunmetal, spine, 0.09, 0.6, -0.21, -0.12);
  const tag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.05, 0.025),
    new THREE.MeshStandardMaterial({ map: makeLabel("V-07", "#0c0d10", null, 128, 64), transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }),
  );
  tag.position.set(0.06, 0.43, -0.2598);
  tag.rotation.y = Math.PI;
  tag.userData.keep = true;
  spine.add(tag);

  /* head -------------------------------------------------------------- */
  const head = bone(spine, "head", 0, 0.5, 0.008);
  add(G.cyl(0.048, 0.056, 0.1, 12), U, head, 0, 0.02, 0);
  // skull: ten flat facets rising to a crown, cut high across the face
  const dome = (v: number) => prof(v, [[0, 0], [0.18, 0.045], [0.42, 0.05], [0.72, 0.03], [1, 0.004]]);
  const hem = (u: number) => 0.058 * sm(0.42, 0.24, Math.abs(u)) - 0.03 * sm(0.55, 0.85, Math.abs(u));
  const ring = [-0.8, -0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.8];
  add(
    pl({ len: 0.15, r0: 0.012, r1: 0.118, arc: TAU * 0.999, sx: 0.94, sz: 1.1, thick: 0.008, u: ring, v: [0.18, 0.42, 0.72], shape: (_u, v) => dome(v), bot: hem }),
    A, head, 0, 0.262, -0.004,
  );
  // crest strips riveted over the front and rear seams
  for (const c of [0, Math.PI]) {
    add(
      pl({ len: 0.15, r0: 0.016, r1: 0.122, arc: 0.24, center: c, sx: 0.94, sz: 1.1, thick: 0.004, u: [0], v: [0.18, 0.42, 0.72], shape: (_u, v) => dome(v), bot: () => (c ? -0.03 : 0.058) }),
      T, head, 0, 0.263, -0.004,
    );
  }
  // recessed face: keeled plate, visor slit, brow brim, jaw and cheek guard
  const keel = (u: number) => 0.014 * tri(u, 0, 0.55);
  add(
    pl({ len: 0.135, r0: 0.1, r1: 0.086, arc: 1.95, sz: 1.12, thick: 0.006, u: [-0.55, 0, 0.55], v: [0.5], shape: keel }),
    mat.gunmetal, head, 0, 0.198, -0.004,
  );
  add(
    pl({ len: 0.026, r0: 0.102, r1: 0.1, arc: 1.75, sz: 1.12, thick: 0.003, u: [-0.55, 0, 0.55], v: [0.5], shape: keel }),
    mat.visor, head, 0, 0.167, -0.004,
  ).castShadow = false;
  add(
    pl({ len: 0.036, r0: 0.119, r1: 0.131, arc: 1.6, sz: 1.1, thick: 0.008, u: [-0.5, 0, 0.5], v: [0.5], bot: (u) => 0.014 * Math.abs(u), shape: (u) => 0.004 * tri(u, 0, 0.5) }),
    A, head, 0, 0.2, -0.004,
  );
  add(
    pl({
      len: 0.088, r0: 0.109, r1: 0.082, arc: 2.9, sz: 1.12, thick: 0.01,
      u: [-0.62, -0.26, 0, 0.26, 0.62], v: [0.5],
      top: (u) => 0.05 * sm(0.26, 0.9, Math.abs(u)) - 0.012,
      bot: (u) => 0.012 * Math.abs(u),
      shape: (u) => 0.012 * tri(u, 0, 0.26),
    }),
    A, head, 0, 0.108, -0.004,
  );
  add(
    pl({ len: 0.075, r0: 0.116, r1: 0.136, arc: 2.8, center: Math.PI, sz: 1.1, thick: 0.01, u: [-0.5, 0, 0.5], v: [0.5], top: (u) => 0.016 * Math.abs(u), bot: (u) => 0.02 * Math.abs(u) }),
    A, head, 0, 0.104, -0.004,
  );
  for (const s of [-1, 1]) {
    // breather slots, hinge bolts, ear housings
    for (let i = 0; i < 3; i++) add(G.box(0.004, 0.022, 0.006), mat.gunmetal, head, s * (0.034 + i * 0.012), 0.062, 0.117 - i * 0.004, 0, s * 0.35, 0);
    add(flat(G.cyl(0.03, 0.03, 0.022, 6)), mat.steel, head, s * 0.111, 0.142, -0.008, 0, 0, HALF);
    add(flat(G.cyl(0.016, 0.016, 0.03, 6)), mat.gunmetal, head, s * 0.112, 0.142, -0.008, 0, 0, HALF);
    add(G.rbox(0.012, 0.05, 0.03, 0.003), T, head, s * 0.114, 0.185, -0.035, 0.3);
    stud(head, s * 1.05, 0.126, 0.09, 0, -0.004, 0.007);
    add(G.box(0.006, 0.006, 0.026), mat.ember, head, s * 0.07, 0.196, 0.112, 0, s * 0.6, 0).castShadow = false;
  }
  add(G.box(0.04, 0.012, 0.01), mat.ember, head, 0, 0.13, -0.138).castShadow = false;
  add(G.cyl(0.004, 0.003, 0.14, 5), mat.gunmetal, head, 0.114, 0.25, -0.03, -0.15);

  /* hands ------------------------------------------------------------- */
  /**
   * Gauntlet in wrist space: fingers run down -y, the palm faces +z and the thumb sits on
   * the body's outer edge. Each hand is modelled closed on its job: the right around a pistol
   * grip with the index laid along the frame, the left cupped under a handguard.
   */
  const mkHand = (hand: THREE.Object3D, s: number) => {
    const trigger = s < 0;
    const X = new THREE.Vector3();
    const Y = new THREE.Vector3();
    const Z = new THREE.Vector3();
    const O = new THREE.Vector3();
    const basis = new THREE.Matrix4();
    /** Place geometry so its -y axis runs p0 to p1 and its -z axis faces `back`. */
    const seg = (geo: THREE.BufferGeometry, m: THREE.Material, p0: THREE.Vector3, p1: THREE.Vector3, back: THREE.Vector3, along = 0.5, lift = 0) => {
      Y.subVectors(p0, p1).normalize();
      Z.copy(back).multiplyScalar(-1);
      Z.addScaledVector(Y, -Z.dot(Y)).normalize();
      X.crossVectors(Y, Z);
      basis.makeBasis(X, Y, Z);
      const mesh = new THREE.Mesh(geo, m);
      mesh.quaternion.setFromRotationMatrix(basis);
      mesh.position.lerpVectors(p0, p1, along).addScaledVector(Z, -lift);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      hand.add(mesh);
      return mesh;
    };
    /** One phalanx: gloved core, a three-facet steel lame over the back, a dark joint. */
    const phalanx = (p0: THREE.Vector3, p1: THREE.Vector3, back: THREE.Vector3, w: number, tip: boolean) => {
      const len = p0.distanceTo(p1);
      const t = w * 0.9;
      seg(G.rbox(w, len + (tip ? 0.004 : 0.003), t, tip ? 0.006 : 0.0035, 1), P, p0, p1, back, tip ? 0.52 : 0.5);
      const r = w * 0.57;
      const lame = flat(new THREE.CylinderGeometry(r * (tip ? 0.8 : 0.96), r, len * (tip ? 0.86 : 0.74), 3, 1, false, HALF, Math.PI));
      seg(lame, A, p0, p1, back, tip ? 0.5 : 0.46, t / 2 + 0.0035 - r * 0.72).scale.set(1, 1, 0.72);
      add(G.sph(w * 0.52, 7, 5), T, hand, p0.x, p0.y, p0.z);
    };

    // palm: one outline cut from the glove, thicker toward the heel of the thumb
    const outline: [number, number][] = [[-0.027, 0.006], [0.027, 0.006], [0.039, -0.02], [0.042, -0.05], [0.04, -0.088], [-0.038, -0.083], [-0.04, -0.05], [-0.034, -0.02]];
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x * s, y)));
    const palm = new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 1, steps: 1 });
    palm.translate(0, 0, -0.01);
    const puv = palm.getAttribute("uv");
    for (let i = 0; i < puv.count; i++) puv.setXY(i, puv.getX(i) * 9, puv.getY(i) * 9);
    add(palm, P, hand, 0, 0, 0);
    add(G.sph(0.017, 9, 7), P, hand, s * 0.028, -0.032, 0.011, 0, 0, 0, 1, 1.45, 0.7);
    add(G.rbox(0.052, 0.036, 0.005, 0.002, 1), T, hand, s * -0.004, -0.058, 0.0155);

    // cuff, three lames over the back of the hand, a knuckle plate with four spikes
    add(
      pl({ len: 0.04, r0: 0.049, r1: 0.039, arc: 4.4, center: Math.PI, thick: 0.007, u: [-0.62, -0.22, 0.22, 0.62], v: [0.6], top: (u) => 0.012 * tri(u, 0, 0.5), bot: (u) => 0.006 * Math.abs(u), shape: (u) => 0.004 * tri(u, 0, 0.22) }),
      A, hand, 0, 0.03, 0,
    );
    add(flat(G.cyl(0.0405, 0.039, 0.008, 8)), T, hand, 0, -0.012, 0);
    for (let k = 0; k < 3; k++) {
      add(
        pl({ len: 0.035, r0: 0.042 + k * 0.003, r1: 0.045 + k * 0.002, arc: 1.95, center: Math.PI, thick: 0.006, u: [-0.55, 0, 0.55], v: [0.7], bot: (u) => 0.007 * tri(u, 0, 0.55), shape: (u) => 0.003 * tri(u, 0, 0.55) }),
        A, hand, 0, 0.002 - k * 0.026, 0.0235 - (2 - k) * 0.0022,
      );
    }
    add(
      pl({ len: 0.024, r0: 0.051, r1: 0.05, arc: 1.9, center: Math.PI, thick: 0.007, u: [-0.72, -0.25, 0.25, 0.72], v: [0.5], bot: (u) => 0.004 * Math.abs(Math.sin(u * Math.PI * 2)), shape: (_u, v) => 0.003 * tri(v, 0.5, 0.5) }),
      AB, hand, 0, -0.07, 0.027,
    );
    stud(hand, Math.PI - 0.62, 0.046, -0.012, 0, 0.0235, 0.005);
    stud(hand, Math.PI + 0.62, 0.046, -0.012, 0, 0.0235, 0.005);

    // fingers: index to little, each with its own curl (cumulative angle at each joint)
    const fx = [0.029, 0.0098, -0.0096, -0.0272];
    const fy = [-0.086, -0.09, -0.087, -0.08];
    const lens = [[0.04, 0.025, 0.021], [0.044, 0.029, 0.022], [0.041, 0.027, 0.021], [0.032, 0.021, 0.019]];
    const wid = [0.0176, 0.018, 0.0172, 0.0154];
    const splay = [0.07, 0.02, -0.03, -0.09];
    const wrapR = [[0.87, 2.18, 3.23], [0.87, 2.18, 3.23], [0.9, 2.22, 3.25], [0.96, 2.3, 3.3]];
    const curl = trigger ? [[0.12, 0.34, 0.6], wrapR[1], wrapR[2], wrapR[3]] : [[0.7, 1.6, 2.1], [0.78, 1.66, 2.12], [0.8, 1.7, 2.16], [0.84, 1.76, 2.2]];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const back = new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      a.set(s * fx[i], fy[i], 0.001);
      add(flat(G.cone(0.0082, 0.011, 4)), mat.steel, hand, a.x, a.y + 0.004, -0.0235, -HALF, 0, 0);
      for (let j = 0; j < 3; j++) {
        const th = curl[i][j];
        const len = lens[i][j];
        b.set(a.x + s * splay[i] * len * Math.max(0, Math.cos(th)), a.y - Math.cos(th) * len, a.z + Math.sin(th) * len);
        back.set(0, -Math.sin(th), -Math.cos(th));
        phalanx(a, b, back, wid[i] * (1 - j * 0.06), j === 2);
        a.copy(b);
      }
    }

    // thumb: over the backstrap and forward along the far side, or up the near side of the handguard
    const path: [number, number, number][] = trigger
      ? [[0.035, -0.026, 0.006], [0.043, -0.035, 0.041], [0.043, -0.063, 0.064], [0.04, -0.09, 0.067]]
      : [[0.035, -0.026, 0.006], [0.056, -0.038, 0.03], [0.08, -0.044, 0.046], [0.103, -0.047, 0.052]];
    const hollow = trigger ? O.set(0, -0.075, 0.031) : O.set(0, -0.082, 0.045);
    const tw = [0.0215, 0.0195, 0.018];
    for (let j = 0; j < 3; j++) {
      a.set(s * path[j][0], path[j][1], path[j][2]);
      b.set(s * path[j + 1][0], path[j + 1][1], path[j + 1][2]);
      back.set(s * 0.02, (a.y + b.y) / 2 - hollow.y, (a.z + b.z) / 2 - hollow.z);
      phalanx(a, b, back, tw[j], j === 2);
    }
  };

  /* arms -------------------------------------------------------------- */
  const mkArm = (s: number): Arm => {
    const shoulder = new THREE.Vector3(s * 0.232, 0.43, 0);
    const upper = bone(spine, s > 0 ? "armL" : "armR", shoulder.x, shoulder.y, shoulder.z);
    add(G.sph(0.062, 12, 10), U, upper, 0, 0, 0);
    add(G.cyl(0.056, 0.045, 0.26, 12), U, upper, 0, -0.16, 0);
    add(G.sph(0.05, 10, 8), U, upper, 0, -0.13, 0.01, 0, 0, 0, 1, 1.8, 1.05);
    // rerebrace
    add(
      pl({ len: 0.165, r0: 0.069, r1: 0.059, arc: 3.4, center: s * HALF, thick: 0.011, u: [-0.55, 0, 0.55], v: [0.5], top: (u) => 0.022 - 0.035 * Math.abs(u), bot: (u) => 0.022 * Math.abs(u) - 0.012 * tri(u, 0, 0.55), shape: (u) => 0.007 * tri(u, 0, 0.55) }),
      A, upper, 0, -0.065, 0,
    );
    stud(upper, s * HALF - 0.9, 0.068, -0.1);
    stud(upper, s * HALF + 0.9, 0.068, -0.1);
    add(flat(G.cyl(0.05, 0.049, 0.014, 8)), P, upper, 0, -0.255, 0);
    const lower = bone(upper, "fore", 0, -UPPER, 0);
    add(G.sph(0.047, 12, 8), U, lower, 0, 0, 0);
    // couter: a pointed elbow cop
    add(
      pl({ len: 0.095, r0: 0.05, r1: 0.05, arc: 2.3, center: Math.PI, thick: 0.009, u: [-0.5, 0, 0.5], v: [0.5], top: (u) => -0.02 * Math.abs(u), bot: (u) => 0.02 * Math.abs(u), shape: (u, v) => 0.02 * tri(u, 0, 1) * tri(v, 0.5, 0.5) }),
      A, lower, 0, 0.048, 0,
    );
    add(G.cyl(0.046, 0.035, 0.25, 12), U, lower, 0, -0.14, 0);
    // vambrace: flared at the elbow, keeled, open along the inside of the arm
    const vc = s * 2.0;
    add(
      pl({
        len: 0.195, r0: 0.06, r1: 0.047, arc: 4.5, center: vc, thick: 0.01,
        u: [-0.7, -0.36, 0, 0.36, 0.7], v: [0.22, 0.86],
        top: (u) => 0.03 * tri(u, 0, 0.7) - 0.01,
        bot: (u) => 0.01 * Math.abs(u),
        shape: (u, v) => prof(v, [[0, 0.009], [0.22, 0.002], [0.86, 0], [1, 0.004]]) + 0.007 * tri(u, 0, 0.36),
      }),
      s > 0 ? AB : A, lower, 0, -0.05, 0,
    );
    add(G.box(0.02, 0.065, 0.006), mat.ember, lower, Math.sin(vc + s * 0.5) * 0.058, -0.14, Math.cos(vc + s * 0.5) * 0.058, 0, vc + s * 0.5, 0).castShadow = false;
    stud(lower, vc - 1.1, 0.056, -0.085, 0, 0, 0.006);
    stud(lower, vc + 1.1, 0.056, -0.085, 0, 0, 0.006);
    add(flat(G.cyl(0.043, 0.041, 0.022, 8)), T, lower, 0, -0.262, 0);
    // wrist joint, then an articulated gauntlet already closed around what it holds
    add(G.sph(0.035, 10, 8), U, lower, 0, -WRIST + 0.004, 0);
    const hand = bone(lower, "hand", 0, -WRIST, 0);
    mkHand(hand, s);
    return { upper, lower, hand, shoulder };
  };
  const armL = mkArm(1);
  const armR = mkArm(-1);

  /* legs -------------------------------------------------------------- */
  const mkLeg = (s: number): Leg => {
    const thigh = bone(hips, s > 0 ? "legL" : "legR", s * 0.1, -0.05, 0);
    add(G.sph(0.1, 12, 10), U, thigh, 0, -0.01, 0);
    add(G.cyl(0.1, 0.068, 0.38, 14), U, thigh, 0, -0.21, 0);
    // cuisse: five flat planes meeting on a keel down the front of the thigh,
    // high on the outside of the hip and drawn to a point above the knee
    add(
      pl({
        len: 0.27, r0: 0.111, r1: 0.084, arc: 3.7, center: s * 0.3, thick: 0.013,
        u: [-0.66, -0.3, 0, 0.3, 0.66], v: [0.3, 0.76],
        top: (u) => 0.05 * sm(-0.3, 0.9, u * s) - 0.03 * sm(0.2, 1, -u * s),
        bot: (u) => 0.032 - 0.06 * tri(u, 0, 0.66),
        shape: (u, v) => 0.013 * tri(u, 0, 0.66) * prof(v, [[0, 0.5], [0.3, 1], [0.76, 0.8], [1, 0.4]]),
      }),
      A, thigh, 0, -0.065, 0,
    );
    // hamstring plate
    add(
      pl({ len: 0.2, r0: 0.105, r1: 0.081, arc: 2.0, center: Math.PI, thick: 0.01, u: [-0.5, 0, 0.5], v: [0.4], top: (u) => -0.025 * Math.abs(u), bot: (u) => 0.035 * Math.abs(u), shape: (u, v) => 0.006 * tri(u, 0, 0.5) * tri(v, 0.4, 0.6) }),
      A, thigh, 0, -0.11, 0,
    );
    for (const k of [-1.25, 1.25]) {
      stud(thigh, s * 0.3 + k, 0.112, -0.1);
      stud(thigh, s * 0.3 + k, 0.097, -0.25);
    }
    add(flat(G.cyl(0.101, 0.099, 0.018, 10)), P, thigh, 0, -0.045, 0);
    add(G.rbox(0.03, 0.026, 0.024, 0.003), mat.steel, thigh, s * 0.07, -0.045, 0.072, 0, s * 0.75, 0);
    if (s < 0) {
      // sidearm holster on the right leg
      add(G.rbox(0.035, 0.16, 0.085, 0.006), P, thigh, s * 0.118, -0.205, 0.005);
      add(G.rbox(0.028, 0.05, 0.1, 0.005), mat.gunmetal, thigh, s * 0.122, -0.115, 0.012);
      add(G.rbox(0.03, 0.03, 0.03, 0.004), mat.steel, thigh, s * 0.122, -0.095, -0.03);
      add(G.rbox(0.04, 0.018, 0.09, 0.004), T, thigh, s * 0.118, -0.24, 0.005);
    } else {
      add(G.rbox(0.035, 0.09, 0.065, 0.006), P, thigh, s * 0.114, -0.21, 0.0);
      add(G.rbox(0.038, 0.02, 0.068, 0.004), T, thigh, s * 0.114, -0.175, 0.0);
    }
    const knee = bone(thigh, "knee", 0, -THIGH, 0);
    add(G.sph(0.068, 12, 8), U, knee, 0, 0, 0);
    // poleyn: a pyramid-pointed cop with a sliding lame above and below
    add(
      pl({ len: 0.045, r0: 0.079, r1: 0.076, arc: 2.2, thick: 0.009, u: [0], v: [0.5], top: (u) => -0.012 * Math.abs(u), shape: (u) => 0.005 * tri(u, 0, 1) }),
      A, knee, 0, 0.1, 0,
    );
    add(
      pl({ len: 0.045, r0: 0.076, r1: 0.079, arc: 2.2, thick: 0.009, u: [0], v: [0.5], bot: (u) => 0.012 * Math.abs(u), shape: (u) => 0.005 * tri(u, 0, 1) }),
      A, knee, 0, -0.05, 0,
    );
    add(
      pl({ len: 0.13, r0: 0.076, r1: 0.076, arc: 2.5, thick: 0.012, u: [-0.5, 0, 0.5], v: [0.5], top: (u) => -0.03 * Math.abs(u), bot: (u) => 0.03 * Math.abs(u), shape: (u, v) => 0.03 * tri(u, 0, 1) * tri(v, 0.5, 0.5) + 0.004 }),
      A, knee, 0, 0.064, 0,
    );
    for (const k of [-1, 1]) {
      add(flat(G.cyl(0.028, 0.028, 0.014, 6)), T, knee, k * 0.07, 0, 0, 0, 0, HALF);
      add(flat(G.cyl(0.011, 0.011, 0.02, 6)), mat.steel, knee, k * 0.072, 0, 0, 0, 0, HALF);
    }
    add(G.cyl(0.066, 0.046, 0.34, 12), U, knee, 0, -0.19, 0);
    add(G.sph(0.062, 10, 8), U, knee, 0, -0.13, -0.024, 0, 0, 0, 0.95, 1.7, 0.9);
    // greave: peaked under the knee, flat planes off a sharp shin crest,
    // kicked out over the ankle
    add(
      pl({
        len: 0.285, r0: 0.079, r1: 0.064, arc: 3.5, thick: 0.013,
        u: [-0.62, -0.22, 0, 0.22, 0.62], v: [0.15, 0.55, 0.86],
        top: (u) => 0.04 * tri(u, 0, 0.62) - 0.012,
        bot: (u) => 0.014 * Math.abs(u) - 0.024 * tri(u, 0, 0.62),
        shape: (u, v) => 0.014 * tri(u, 0, 0.62) * (1 - 0.4 * v) + prof(v, [[0, 0.009], [0.15, 0.002], [0.86, 0], [1, 0.007]]),
      }),
      AB, knee, 0, -0.07, 0,
    );
    // calf plate with an Achilles cut-out
    add(
      pl({ len: 0.21, r0: 0.089, r1: 0.065, arc: 2.5, center: Math.PI, thick: 0.011, u: [-0.55, 0, 0.55], v: [0.36, 0.76], top: (u) => -0.028 * Math.abs(u), bot: (u) => 0.06 * tri(u, 0, 0.55), shape: (u, v) => 0.012 * tri(v, 0.36, 0.5) * tri(u, 0, 1) }),
      A, knee, 0, -0.055, 0,
    );
    for (const k of [-1, 1]) {
      add(G.rbox(0.012, 0.022, 0.04, 0.003), P, knee, k * 0.068, -0.15, -0.012);
      add(G.rbox(0.014, 0.014, 0.018, 0.002), mat.steel, knee, k * 0.07, -0.15, -0.012);
      stud(knee, k * 1.25, 0.071, -0.3, 0, 0, 0.006);
    }
    add(flat(G.cyl(0.054, 0.06, 0.045, 8)), T, knee, 0, -0.352, 0);
    const foot = bone(knee, "foot", 0, -SHIN, 0);
    add(G.sph(0.05, 10, 8), U, foot, 0, 0.0, 0);
    // sabaton: boxed heel, three overlapping lames over the instep, squared toe cap
    add(G.rbox(0.098, 0.07, 0.24, 0.012), T, foot, 0, -0.033, 0.05);
    add(G.rbox(0.104, 0.05, 0.085, 0.006), A, foot, 0, -0.042, 0.128);
    add(G.rbox(0.1, 0.012, 0.06, 0.003), A, foot, 0, -0.008, 0.118, 0.3);
    add(G.rbox(0.094, 0.012, 0.055, 0.003), A, foot, 0, 0.004, 0.08, 0.5);
    add(G.rbox(0.086, 0.012, 0.05, 0.003), A, foot, 0, 0.022, 0.05, 0.75);
    add(G.rbox(0.1, 0.064, 0.05, 0.006), A, foot, 0, -0.028, -0.066);
    for (const k of [-1, 1]) {
      add(flat(G.cyl(0.022, 0.022, 0.012, 6)), A, foot, k * 0.053, -0.004, -0.004, 0, 0, HALF);
      add(G.rbox(0.008, 0.016, 0.1, 0.002), P, foot, k * 0.051, -0.03, 0.03);
    }
    // sole: separate heel and forefoot blocks
    add(G.box(0.108, 0.02, 0.15), mat.rubber, foot, 0, -0.078, 0.098);
    add(G.box(0.102, 0.03, 0.07), mat.rubber, foot, 0, -0.073, -0.04);
    add(G.box(0.088, 0.012, 0.07), mat.rubber, foot, 0, -0.068, 0.0);
    return { thigh, knee, foot };
  };
  const legL = mkLeg(1);
  const legR = mkLeg(-1);

  const gunMount = bone(spine, "gunMount", -0.16, 0.33, 0.3);
  bakeBones(group);
  return { group, roll, hips, spine, head, armL, armR, legL, legR, gunMount, gun: null, phase: 0, legYaw: 0, move: 0 };
}

export function setPlayerGun(rig: PlayerRig, gun: GunModel) {
  if (rig.gun) rig.gunMount.remove(rig.gun.group);
  rig.gun = gun;
  rig.gunMount.add(gun.group);
}

const DOWN = new THREE.Vector3(0, -1, 0);
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const v4 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const e1 = new THREE.Euler();

/** Analytic two-bone IK in the parent (spine) space. */
function solveArm(arm: Arm, target: THREE.Vector3, pole: THREE.Vector3, fore = LOWER) {
  const s = arm.shoulder;
  const dir = v1.subVectors(target, s);
  let d = dir.length();
  dir.divideScalar(d || 1);
  d = Math.min(Math.max(d, 0.08), UPPER + fore - 0.004);
  const cosA = (UPPER * UPPER + d * d - fore * fore) / (2 * UPPER * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const perp = v2.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  const elbow = v3.copy(dir).multiplyScalar(UPPER * cosA).addScaledVector(perp, UPPER * sinA);
  arm.upper.quaternion.setFromUnitVectors(DOWN, v4.copy(elbow).normalize());
  const hand = v4.copy(dir).multiplyScalar(d).sub(elbow).normalize();
  q1.copy(arm.upper.quaternion).invert();
  hand.applyQuaternion(q1);
  arm.lower.quaternion.setFromUnitVectors(DOWN, hand);
}

/** A hand's orientation on the weapon, from where its fingers point and its palm faces (gun space). */
function gripQuat(fingers: [number, number, number], palm: [number, number, number]) {
  const y = new THREE.Vector3(...fingers).normalize().multiplyScalar(-1);
  const z = new THREE.Vector3(...palm);
  z.addScaledVector(y, -z.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}
/** Hand poses, with the point inside each closed hand that sits on the weapon (wrist space). */
export const HANDS = {
  gripR: gripQuat([0.12, -0.42, 0.9], [1, 0, -0.1]),
  holdR: new THREE.Vector3(0.024, -0.075, 0.031),
  gripL: gripQuat([-0.8, 0.05, 0.6], [-0.25, 1, 0]),
  holdL: new THREE.Vector3(0, -0.082, 0.018),
  // support hand wrapped around an upright (a magazine) instead of cupped under a handguard
  sideL: gripQuat([-0.35, -0.12, 0.9], [-1, 0, -0.25]),
  holdSideL: new THREE.Vector3(0, -0.084, 0.034),
};
/** QA: re-pose a hand on the weapon without a rebuild. */
type V3 = [number, number, number];
export function setHandPose(o: { fr?: V3; pr?: V3; hr?: V3; fl?: V3; pl?: V3; hl?: V3; fs?: V3; ps?: V3; hs?: V3 }) {
  if (o.fs && o.ps) HANDS.sideL.copy(gripQuat(o.fs, o.ps));
  if (o.hs) HANDS.holdSideL.set(...o.hs);
  if (o.fr && o.pr) HANDS.gripR.copy(gripQuat(o.fr, o.pr));
  if (o.fl && o.pl) HANDS.gripL.copy(gripQuat(o.fl, o.pl));
  if (o.hr) HANDS.holdR.set(...o.hr);
  if (o.hl) HANDS.holdL.set(...o.hl);
}
const q2 = new THREE.Quaternion();
const q3 = new THREE.Quaternion();
const v5 = new THREE.Vector3();

/** Reach for a point on the weapon and turn the gauntlet to lie on it. */
function placeHand(arm: Arm, at: THREE.Vector3, gun: THREE.Quaternion, grip: THREE.Quaternion, hold: THREE.Vector3, pole: THREE.Vector3) {
  q2.multiplyQuaternions(gun, grip);
  v5.copy(hold).applyQuaternion(q2);
  solveArm(arm, v4.copy(at).sub(v5), pole, WRIST);
  q3.multiplyQuaternions(arm.upper.quaternion, arm.lower.quaternion).invert();
  arm.hand.quaternion.multiplyQuaternions(q3, q2);
}

const POLE_R = new THREE.Vector3(-0.7, -1, -0.35);
const POLE_L = new THREE.Vector3(0.55, -1, -0.15);
const damp = THREE.MathUtils.damp;
const lerp = THREE.MathUtils.lerp;

export function animatePlayer(rig: PlayerRig, a: PlayerAnim) {
  const { dt } = a;
  const moving = a.speed > 0.5 && a.grounded && a.dodge < 0;
  rig.move = damp(rig.move, moving ? Math.min(1, a.speed / 5) : 0, 10, dt);
  const back = a.fwd < -0.25;
  let wantYaw = moving ? Math.atan2(back ? a.side : -a.side, Math.abs(a.fwd) + 0.001) : 0;
  wantYaw = THREE.MathUtils.clamp(wantYaw, -1.0, 1.0);
  rig.legYaw = damp(rig.legYaw, wantYaw, 9, dt);
  rig.phase += a.speed * dt * (a.sprint ? 1.55 : 1.9) * (back ? -1 : 1);
  const m = rig.move;
  const ph = rig.phase;
  const amp = (a.sprint ? 0.95 : 0.62) * m;

  const leg = (l: Leg, p: number) => {
    const sw = Math.sin(p);
    l.thigh.rotation.x = -sw * amp - 0.1 * m - (a.sprint ? 0.12 * m : 0);
    const bend = Math.max(0, Math.cos(p)) * amp * 1.5 + 0.16 * m + 0.05;
    l.knee.rotation.x = bend;
    l.foot.rotation.x = -l.thigh.rotation.x - bend + Math.max(0, -sw) * 0.3 * m;
  };
  leg(rig.legL, ph);
  leg(rig.legR, ph + Math.PI);

  const lean = (a.sprint ? 0.26 : 0.07) * m * (back ? -0.6 : 1);
  rig.hips.rotation.set(lean, rig.legYaw, Math.sin(ph) * 0.04 * m);
  rig.hips.position.y = HIP_Y - ROLL_Y - 0.03 * m + Math.cos(ph * 2) * 0.028 * m - 0.02;
  const breathe = Math.sin(a.t * 1.6) * 0.008;

  // upper body keeps the weapon on target while the hips follow the feet
  const sprintPose = a.sprint && m > 0.5 && a.ads < 0.2 && a.kick < 0.05 && a.reload < 0 ? 1 : 0;
  const sp = (rig.gunMount.userData.sp = damp((rig.gunMount.userData.sp as number) ?? 0, sprintPose, 9, dt));
  rig.spine.rotation.set(-a.pitch * 0.5 * (1 - sp * 0.6) - lean * 0.5 + breathe, -rig.legYaw - 0.36 * (1 - sp), -Math.sin(ph) * 0.05 * m);
  rig.head.rotation.set(-a.pitch * 0.32, 0.36 * (1 - sp) * 0.8, 0);

  // weapon pose in spine space
  const gm = rig.gunMount;
  const rl = a.reload >= 0 ? Math.sin(Math.min(1, a.reload) * Math.PI) : 0;
  const sw = a.swap > 0 ? Math.sin(a.swap * Math.PI) : 0;
  gm.position.set(
    lerp(-0.16, -0.05, sp) + a.ads * 0.03,
    lerp(0.33, 0.2, sp) + a.ads * 0.07 - sw * 0.22 + Math.sin(ph * 2) * 0.008 * m,
    lerp(0.3, 0.26, sp) - a.kick * 0.055,
  );
  e1.set(-a.pitch * 0.42 * (1 - sp) + sp * 0.55 - a.kick * 0.09 - rl * 0.55 + sw * 0.9, 0.44 * (1 - sp) + sp * 1.0 - a.ads * 0.06, -rl * 0.35);
  gm.quaternion.setFromEuler(e1);

  if (rig.gun) {
    const g = rig.gun;
    // magazine drops out and comes back during a reload
    const mp = a.reload >= 0 ? Math.sin(Math.min(1, Math.max(0, (a.reload - 0.15) / 0.6)) * Math.PI) : 0;
    g.mag.position.copy(g.magRest);
    g.mag.position.y -= mp * 0.16;
    const rt = v1.copy(g.grip).applyQuaternion(gm.quaternion).add(gm.position);
    placeHand(rig.armR, rt, gm.quaternion, HANDS.gripR, HANDS.holdR, POLE_R);
    const lt = v1.copy(g.fore);
    if (mp > 0) lt.lerp(v2.copy(g.magRest).add(v3.set(0, -0.1 - mp * 0.16, 0)), Math.min(1, mp * 3));
    lt.applyQuaternion(gm.quaternion).add(gm.position);
    placeHand(rig.armL, lt, gm.quaternion, g.foreSide ? HANDS.sideL : HANDS.gripL, g.foreSide ? HANDS.holdSideL : HANDS.holdL, POLE_L);
  }

  // dodge roll / death tumble
  if (a.dead >= 0) {
    const k = Math.min(1, a.dead / 0.7);
    const ease = 1 - (1 - k) * (1 - k);
    rig.roll.rotation.x = -ease * 1.5;
    rig.roll.position.y = lerp(ROLL_Y, 0.2, ease);
    rig.legL.knee.rotation.x = 0.5 * ease;
    rig.legR.thigh.rotation.x = -0.5 * ease;
    rig.legR.knee.rotation.x = 0.9 * ease;
    rig.spine.rotation.x = 0.1;
  } else if (a.dodge >= 0) {
    const k = a.dodge;
    const tuck = Math.sin(k * Math.PI);
    rig.roll.rotation.x = k * Math.PI * 2;
    rig.roll.position.y = ROLL_Y - 0.22 * tuck;
    rig.hips.rotation.set(0, 0, 0);
    rig.spine.rotation.set(0.7 * tuck, 0, 0);
    rig.head.rotation.set(0.5 * tuck, 0, 0);
    for (const l of [rig.legL, rig.legR]) {
      l.thigh.rotation.x = -1.7 * tuck;
      l.knee.rotation.x = 2.1 * tuck;
      l.foot.rotation.x = 0.2;
    }
  } else {
    rig.roll.rotation.x = damp(rig.roll.rotation.x > Math.PI ? 0 : rig.roll.rotation.x, 0, 14, dt);
    rig.roll.position.y = damp(rig.roll.position.y, ROLL_Y - (a.grounded ? 0 : 0.0), 14, dt);
  }
}

/* ------------------------------------------------------------------ */
/* The Shade                                                           */
/* ------------------------------------------------------------------ */

export type EnemyRig = {
  group: THREE.Group;
  kind: EnemyKind;
  skin: THREE.MeshStandardMaterial;
  glow: THREE.MeshStandardMaterial;
  b: Record<string, THREE.Object3D>;
  phase: number;
  height: number;
  headY: number;
  pose: number;
};

export type ShadeAnim = {
  dt: number;
  t: number;
  /** 0..1 locomotion blend. */
  move: number;
  dist: number;
  state: "chase" | "windup" | "attack";
  /** 0..1 progress through the current windup / attack. */
  frac: number;
  /** Which attack the boss is telegraphing. */
  mode: number;
  /** 0..1 death progress, or -1. */
  dying: number;
  seed: number;
};

type Tpl = { group: THREE.Group; height: number; headY: number };
const templates = new Map<EnemyKind, Tpl>();
const HP = Math.PI / 2;
const gs = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) * ((x - c) / w)));

function limb(parent: THREE.Object3D, name: string, x: number, y: number, z: number) {
  return bone(parent, name, x, y, z);
}

/** Muscle-shaped limb segment hanging from y = 0 to y = -len: root, belly, tendon. */
function sinew(len: number, r0: number, belly: number, r1: number, at = 0.33, seg = 10) {
  return G.lathe(
    `sn:${len}:${r0}:${belly}:${r1}:${at}`,
    [
      [0.001, -len * 1.03],
      [r1 * 0.75, -len],
      [r1, -len * 0.92],
      [r1 + (belly - r1) * 0.35, -len * (at + (0.92 - at) * 0.55)],
      [belly, -len * at],
      [r0, -len * 0.07],
      [r0 * 0.8, 0],
      [0.001, len * 0.03],
    ],
    seg,
  );
}

const talons = new Map<string, THREE.BufferGeometry>();
/** Hooked claw / horn: base at the origin, hanging down -y and curling toward +z. */
function talon(len: number, r: number, hook = 0.3) {
  const key = `${len}:${r}:${hook}`;
  let g = talons.get(key);
  if (!g) {
    g = new THREE.ConeGeometry(r, len, 6, 5);
    g.rotateX(Math.PI);
    g.translate(0, -len / 2, 0);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const t = -p.getY(i) / len;
      p.setZ(i, p.getZ(i) + hook * len * t * t);
    }
    g.computeVertexNormals();
    talons.set(key, g);
  }
  return g;
}

/** A rib: an arc around the y axis from angle a0 (the flank) to a1 (toward the sternum), mirrored by side. */
function rib(parent: THREE.Object3D, mat: THREE.Material, R: number, tube: number, a0: number, a1: number, y: number, z: number, s: number, droop = 0.25, flatten = 1) {
  const mesh = add(G.torus(R, tube, 5, 10, a1 - a0), mat, parent, 0, y, z);
  mesh.rotation.set(HP + droop, 0, s > 0 ? a0 : Math.PI - a1);
  mesh.scale.set(1, flatten, 1);
  return mesh;
}

/** A row of teeth across the mouth, uneven and slightly bowed. */
function teeth(parent: THREE.Object3D, mat: THREE.Material, n: number, w: number, y: number, z: number, len: number, up: boolean, bow = 0.03) {
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * 2 - 1;
    const l = len * (0.55 + ((i * 7) % 4) * 0.15);
    add(G.cone(len * 0.2, l, 4), mat, parent, t * w, y + (up ? l / 2 : -l / 2), z - t * t * bow, up ? 0 : Math.PI, 0, t * -0.2);
  }
}

/** Vertebrae with dorsal spines raked back and up. */
function dorsal(parent: THREE.Object3D, mat: THREE.Material, n: number, y0: number, dy: number, z: (i: number) => number, w: number, spike: (i: number) => number) {
  for (let i = 0; i < n; i++) {
    const y = y0 + i * dy;
    add(G.rbox(w, w * 0.8, w * 0.9, w * 0.25), mat, parent, 0, y, z(i));
    const len = spike(i);
    if (len > 0) add(G.cone(w * 0.36, len, 4), mat, parent, 0, y + len * 0.18, z(i) - len * 0.46, -1.2);
  }
}

function glow(mesh: THREE.Mesh) {
  mesh.castShadow = false;
  return mesh;
}

/** Husk: what is left of a person. Starved frame, ribs through the hide, a torn-open chest. */
function buildHusk(m: Materials): Tpl {
  const S = m.shade;
  const Gl = m.shadeGlow;
  const B = m.shadeBone;
  const group = new THREE.Group();
  const hips = limb(group, "hips", 0, 0.86, 0);
  add(G.rock(0.15, 2, 2, 0.14), S, hips, 0, 0, 0, 0, 0, 0, 1.12, 0.78, 0.9);
  for (const s of [-1, 1]) {
    // hip bones standing out under the skin
    add(G.rock(0.062, 3 + s, 1, 0.22), B, hips, s * 0.135, 0.05, 0.04, 0, 0, s * 0.5, 0.8, 1.35, 0.7);
    add(G.cap(0.012, 0.1, 4), S, hips, s * 0.07, -0.02, 0.105, 0.2, 0, s * 0.5);
  }
  add(G.cone(0.025, 0.14, 5), B, hips, 0, -0.03, -0.15, -2.3);
  const spine = limb(hips, "spine", 0, 0.08, 0);
  // wasted waist: skin drawn tight over the column
  add(sinew(0.3, 0.14, 0.085, 0.12, 0.55), S, spine, 0, 0.3, 0, 0, 0, 0, 1.1, 1, 0.8);
  add(G.rock(0.2, 4, 2, 0.12), S, spine, 0, 0.39, 0, 0, 0, 0, 1.08, 1.12, 0.84);
  for (let i = 0; i < 5; i++) {
    for (const s of [-1, 1]) rib(spine, B, 0.226 - i * 0.012, 0.011, 0.2, 1.34 - i * 0.07, 0.52 - i * 0.052, 0, s, 0.3, 0.87);
  }
  add(G.rbox(0.035, 0.2, 0.022, 0.008), B, spine, 0, 0.43, 0.188, -0.12);
  // the wound the void pours out of, with strands of flesh still stretched across it
  glow(add(G.sph(0.085, 10, 8), Gl, spine, 0.03, 0.3, 0.135, 0, 0, 0.3, 0.55, 1.3, 0.45));
  for (let i = -2; i <= 2; i++) add(G.cap(0.008, 0.16, 4), S, spine, 0.03 + i * 0.04, 0.3, 0.172, 0, 0, 0.3 + i * 0.09);
  for (const s of [-1, 1]) {
    add(G.cyl(0.011, 0.015, 0.2, 5), B, spine, s * 0.13, 0.575, 0.075, 0, 0, s * 1.4);
    add(G.rock(0.082, 6 + s, 1, 0.22), S, spine, s * 0.245, 0.53, 0);
    add(G.cone(0.026, 0.15, 5), B, spine, s * 0.275, 0.62, -0.02, -0.3, 0, s * -0.45);
    add(G.rock(0.1, 9 + s, 1, 0.2), S, spine, s * 0.11, 0.48, -0.1, 0, 0, 0, 1.1, 1.3, 0.6);
  }
  dorsal(spine, B, 7, 0.1, 0.075, (i) => -0.135 - Math.sin((i / 6) * Math.PI) * 0.05, 0.045, (i) => 0.1 + ((i * 5) % 3) * 0.06 + (i > 2 && i < 6 ? 0.08 : 0));
  // neck: cords standing out
  add(G.cyl(0.04, 0.052, 0.14, 8), S, spine, 0, 0.62, 0.035, 0.35);
  for (const s of [-1, 1]) add(G.cap(0.008, 0.14, 4), S, spine, s * 0.035, 0.61, 0.078, 0.4, 0, s * 0.22);
  const head = limb(spine, "head", 0, 0.64, 0.07);
  add(G.rock(0.112, 8, 2, 0.08), S, head, 0, 0.1, -0.005, 0, 0, 0, 0.9, 1.0, 1.2);
  add(G.rbox(0.17, 0.034, 0.05, 0.014), B, head, 0, 0.122, 0.112, 0.3);
  add(G.rbox(0.03, 0.06, 0.03, 0.01), B, head, 0, 0.075, 0.128, -0.15);
  for (const s of [-1, 1]) {
    add(G.sph(0.03, 8, 6), S, head, s * 0.05, 0.088, 0.112, 0, 0, 0, 1.1, 0.9, 0.6);
    glow(add(G.sph(0.014, 8, 6), Gl, head, s * 0.05, 0.088, 0.131));
    add(G.rock(0.035, 11 + s, 1, 0.2), B, head, s * 0.084, 0.052, 0.088, 0, 0, 0, 0.7, 0.8, 1.2);
    add(G.cone(0.024, 0.17, 5), B, head, s * 0.075, 0.2, -0.07, -0.95, 0, s * -0.35);
  }
  teeth(head, B, 7, 0.05, 0.032, 0.14, 0.04, false);
  const jaw = limb(head, "jaw", 0, 0.0, 0.02);
  add(G.rock(0.08, 9, 1, 0.16), S, jaw, 0, -0.035, 0.06, 0, 0, 0, 0.9, 0.4, 1.25);
  add(G.rbox(0.13, 0.022, 0.03, 0.008), B, jaw, 0, -0.022, 0.125);
  teeth(jaw, B, 6, 0.045, -0.012, 0.132, 0.038, true);

  for (const s of [-1, 1]) {
    const n = s > 0 ? "aL" : "aR";
    const up = limb(spine, n, s * 0.26, 0.5, 0);
    add(sinew(0.4, 0.05, 0.056, 0.034, 0.3), S, up);
    add(G.cap(0.009, 0.3, 4), S, up, 0, -0.2, 0.042);
    const lo = limb(up, n + "2", 0, -0.4, 0);
    add(G.rock(0.042, 12 + s, 1, 0.2), B, lo, 0, 0, -0.012);
    add(G.cone(0.02, 0.13, 4), B, lo, 0, 0.035, -0.06, -1.0);
    add(sinew(0.4, 0.04, 0.05, 0.026, 0.28), S, lo);
    add(G.cone(0.014, 0.3, 4), B, lo, 0, -0.17, -0.036, 0, 0, 0, 1, 1, 0.6);
    glow(add(G.sph(0.012, 6, 5), Gl, lo, s * 0.03, -0.12, 0.03));
    glow(add(G.sph(0.009, 6, 5), Gl, lo, s * 0.02, -0.25, 0.025));
    // long hand: four fingers ending in hooked bone
    add(G.rock(0.055, 12, 1, 0.2), S, lo, 0, -0.43, 0, 0, 0, 0, 1, 1.1, 0.6);
    glow(add(G.sph(0.018, 6, 5), Gl, lo, 0, -0.42, -0.03, 0, 0, 0, 1.4, 1, 0.5));
    for (let c = 0; c < 4; c++) {
      const fx = (c - 1.5) * 0.026;
      add(G.cap(0.011, 0.06, 5), S, lo, fx, -0.5, 0.012, 0.25, 0, (c - 1.5) * 0.08);
      add(G.sph(0.013, 6, 5), B, lo, fx, -0.535, 0.02);
      add(talon(0.17 - Math.abs(c - 1.5) * 0.02, 0.013, 0.32), B, lo, fx, -0.54, 0.022, 0.1, 0, (c - 1.5) * 0.1);
    }
    add(talon(0.11, 0.012, 0.3), B, lo, s * -0.05, -0.44, 0.03, 0.5, 0, s * 0.6);

    const ln = s > 0 ? "lL" : "lR";
    const t = limb(hips, ln, s * 0.12, -0.04, 0);
    add(sinew(0.42, 0.075, 0.08, 0.048, 0.3), S, t);
    add(G.cap(0.01, 0.3, 4), S, t, s * 0.03, -0.22, 0.058, 0.08);
    const k = limb(t, ln + "2", 0, -0.42, 0);
    add(G.rock(0.048, 14 + s, 1, 0.18), B, k, 0, 0, 0.035, 0, 0, 0, 1, 1.2, 0.7);
    add(sinew(0.38, 0.05, 0.052, 0.03, 0.25), S, k);
    add(G.sph(0.045, 8, 6), S, k, 0, -0.12, -0.03, 0, 0, 0, 0.9, 1.8, 0.8);
    add(G.cone(0.012, 0.28, 4), B, k, 0, -0.18, 0.036, Math.PI, 0, 0, 1, 1, 0.6);
    add(G.rock(0.07, 14, 1, 0.16), S, k, 0, -0.375, 0.06, 0, 0, 0, 0.85, 0.5, 1.8);
    for (let c = -1; c <= 1; c++) add(talon(0.1, 0.016, 0.35), B, k, c * 0.035, -0.385, 0.16, -HP + 0.25, Math.PI, 0);
    add(G.cone(0.018, 0.09, 4), B, k, 0, -0.35, -0.06, -2.0);
  }
  return { group: bakeBones(group) as THREE.Group, height: 1.72, headY: 1.38 };
}

/** Stalker: a tall carapaced marksman. One arm has grown into a crystal lance. */
function buildStalker(m: Materials): Tpl {
  const S = m.shade;
  const Gl = m.shadeGlow;
  const P = m.shadePlate;
  const B = m.shadeBone;
  const group = new THREE.Group();
  const ridged = (n: number, amp: number) => (u: number, v: number) => amp * Math.abs(Math.sin(v * Math.PI * n)) + amp * 1.6 * gs(u, 0, 0.16);
  const hips = limb(group, "hips", 0, 1.14, 0);
  add(G.rock(0.13, 3, 2, 0.14), S, hips, 0, 0, 0, 0, 0, 0, 1.1, 0.9, 0.9);
  for (const s of [-1, 1]) {
    add(plate({ len: 0.22, r0: 0.1, r1: 0.085, arc: 2.0, center: s * HP, segV: 9, thick: 0.014, bot: (u) => 0.04 * u * u - 0.03, shape: ridged(3, 0.006) }), P, hips, s * 0.055, 0.09, 0);
  }
  const spine = limb(hips, "spine", 0, 0.06, 0);
  // long abdomen: bare belly in front, overlapping bands of shell behind
  add(sinew(0.42, 0.11, 0.078, 0.1, 0.5), S, spine, 0, 0.42, 0, 0, 0, 0, 1, 1, 0.85);
  for (let i = 0; i < 4; i++) {
    add(plate({ len: 0.1, r0: 0.094, r1: 0.112, arc: 3.7, center: Math.PI, sz: 0.88, segV: 5, thick: 0.012, bot: (u) => 0.03 * u * u, shape: (u) => 0.014 * gs(u, 0, 0.14) }), P, spine, 0, 0.14 + i * 0.076, 0);
    add(G.cone(0.014, 0.09, 4), B, spine, 0, 0.11 + i * 0.076, -0.135, -1.3);
  }
  for (let i = 0; i < 3; i++) glow(add(G.sph(0.013 - i * 0.002, 6, 5), Gl, spine, 0, 0.3 - i * 0.07, 0.076 - i * 0.004));
  // thorax under a keeled breast shell and a ridged back shell
  add(G.rock(0.19, 5, 2, 0.12), S, spine, 0, 0.53, 0, 0, 0, 0, 1.0, 1.1, 0.8);
  add(
    plate({ len: 0.3, r0: 0.2, r1: 0.15, arc: 2.7, sz: 0.86, segU: 18, segV: 14, thick: 0.016, top: (u) => -0.06 * gs(u, 0, 0.35), bot: (u) => 0.05 * u * u - 0.05 * gs(u, 0, 0.3), shape: (u, v) => 0.03 * gs(u, 0, 0.15) * (1 - v * 0.5) + 0.007 * Math.abs(Math.sin(v * Math.PI * 4)) }),
    P, spine, 0, 0.72, 0,
  );
  add(
    plate({ len: 0.32, r0: 0.2, r1: 0.16, arc: 2.9, center: Math.PI, sz: 0.86, segU: 18, segV: 14, thick: 0.016, bot: (u) => 0.06 * u * u - 0.04, shape: (u, v) => 0.028 * gs(u, 0, 0.12) + 0.014 * gs(Math.abs(u), 0.5, 0.2) * gs(v, 0.35, 0.3) + 0.006 * Math.abs(Math.sin(v * Math.PI * 4)) }),
    P, spine, 0, 0.73, 0,
  );
  for (const s of [-1, 1]) {
    // shoulder shell with bone spurs
    add(plate({ len: 0.17, r0: 0.02, r1: 0.04, arc: 3.2, center: s * HP, sz: 1.15, segV: 9, thick: 0.014, bot: (u) => 0.04 * u * u, shape: (u, v) => 0.085 * Math.sqrt(v) + 0.006 * Math.abs(Math.sin(v * Math.PI * 3)) }), P, spine, s * 0.225, 0.76, 0, 0, 0, s * -0.3);
    add(G.cone(0.032, 0.3, 5), B, spine, s * 0.3, 0.82, -0.03, -0.2, 0, s * -0.75);
    add(G.cone(0.02, 0.17, 5), B, spine, s * 0.33, 0.72, 0.03, 0.2, 0, s * -1.15);
  }
  // tattered mantle hanging from the shoulders, open over the chest
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + 0.28;
    if (Math.cos(a) > 0.55) continue;
    const len = 0.42 + (i % 3) * 0.16;
    const w = 0.1 + (i % 2) * 0.04;
    const strip = add(G.box(w, len, 0.012), S, spine, Math.sin(a) * 0.2, 0.64 - len / 2, Math.cos(a) * 0.15 - 0.03);
    strip.rotation.set(Math.cos(a) * 0.2, a, 0);
    const rag = add(G.cone(w * 0.5, len * 0.45, 3), S, spine, Math.sin(a) * 0.212, 0.64 - len * 1.21, Math.cos(a) * 0.16 - 0.03 - Math.cos(a) * 0.04);
    rag.rotation.set(Math.PI + Math.cos(a) * 0.2, a, 0);
    rag.scale.set(1, 1, 0.15);
  }
  for (let i = 0; i < 3; i++) add(G.cyl(0.046 - i * 0.004, 0.052 - i * 0.004, 0.045, 8), P, spine, 0, 0.71 + i * 0.042, 0.012 + i * 0.012, 0.25);
  const head = limb(spine, "head", 0, 0.78, 0.04);
  add(G.rock(0.105, 7, 2, 0.08), S, head, 0, 0.08, 0, 0, 0, 0, 0.82, 1.1, 1.15);
  // swept-back crest with a row of fins, horns curling behind
  add(G.cone(0.1, 0.5, 6), P, head, 0, 0.3, -0.14, -0.75, 0, 0);
  for (let i = 0; i < 4; i++) add(G.cone(0.02, 0.1 + i * 0.02, 4), B, head, 0, 0.22 + i * 0.075, 0.0 - i * 0.085, -0.3, 0, 0, 0.5, 1, 1);
  add(G.rbox(0.11, 0.05, 0.03, 0.012), P, head, 0, 0.158, 0.098, -0.4);
  for (const s of [-1, 1]) {
    add(talon(0.3, 0.022, 0.35), B, head, s * 0.075, 0.14, -0.05, Math.PI - 0.9, 0, s * -0.25);
    glow(add(G.sph(0.012, 6, 5), Gl, head, s * 0.052, 0.125, 0.095));
    glow(add(G.sph(0.009, 6, 5), Gl, head, s * 0.068, 0.07, 0.082));
    add(talon(0.13, 0.014, 0.45), B, head, s * 0.04, 0.01, 0.085, -0.35, 0, s * 0.3);
  }
  glow(add(G.sph(0.04, 10, 8), Gl, head, 0, 0.09, 0.115));
  add(G.torus(0.05, 0.013, 5, 12), P, head, 0, 0.09, 0.11);
  limb(head, "jaw", 0, 0, 0);

  // left: thin claw arm
  const aL = limb(spine, "aL", 0.24, 0.62, 0);
  add(sinew(0.42, 0.04, 0.044, 0.028, 0.3), S, aL);
  const aL2 = limb(aL, "aL2", 0, -0.42, 0);
  add(G.rock(0.036, 31, 1, 0.2), P, aL2, 0, 0, -0.012);
  add(G.cone(0.018, 0.14, 4), B, aL2, 0, 0.04, -0.065, -1.0);
  add(sinew(0.42, 0.032, 0.038, 0.022, 0.3), S, aL2);
  add(G.rock(0.04, 32, 1, 0.2), S, aL2, 0, -0.44, 0, 0, 0, 0, 1, 1.1, 0.6);
  for (let c = -1; c <= 1; c++) {
    add(G.cap(0.009, 0.06, 4), S, aL2, c * 0.028, -0.5, 0.01, 0.2, 0, c * 0.15);
    add(talon(0.26, 0.013, 0.3), B, aL2, c * 0.032, -0.53, 0.018, 0.1, 0, c * 0.2);
    glow(add(G.sph(0.012, 6, 5), Gl, aL2, c * 0.03, -0.53, 0.02));
  }
  // right: the lance, sheathed in overlapping shell and fed by a bright conduit
  const aR = limb(spine, "aR", -0.24, 0.62, 0);
  add(sinew(0.36, 0.05, 0.058, 0.042, 0.3), S, aR);
  const aR2 = limb(aR, "aR2", 0, -0.36, 0);
  add(G.cyl(0.05, 0.075, 0.6, 6), P, aR2, 0, -0.3, 0);
  for (let i = 0; i < 3; i++) {
    add(plate({ len: 0.2, r0: 0.06 + i * 0.008, r1: 0.076 + i * 0.008, arc: 4.4, center: Math.PI, segV: 6, thick: 0.012, bot: (u) => 0.03 - 0.06 * gs(u, 0, 0.4), shape: (u) => 0.012 * gs(u, 0, 0.14) }), P, aR2, 0, -0.03 - i * 0.165, 0);
  }
  glow(add(G.box(0.012, 0.5, 0.008), Gl, aR2, 0, -0.3, 0.066, -0.045));
  add(G.torus(0.075, 0.016, 5, 10), P, aR2, 0, -0.1, 0, HP);
  add(G.torus(0.062, 0.014, 5, 10), P, aR2, 0, -0.42, 0, HP);
  glow(add(G.sph(0.045, 10, 8), Gl, aR2, 0, -0.62, 0));
  glow(add(G.cone(0.032, 0.44, 5), Gl, aR2, 0, -0.84, 0, Math.PI));
  for (let c = 0; c < 3; c++) {
    const a = (c / 3) * Math.PI * 2;
    add(talon(0.3, 0.02, 0.14), B, aR2, Math.sin(a) * 0.062, -0.58, Math.cos(a) * 0.062, 0, a + Math.PI, 0);
    glow(add(G.cone(0.012, 0.2, 4), Gl, aR2, Math.sin(a + 1.05) * 0.045, -0.72, Math.cos(a + 1.05) * 0.045, Math.PI, 0, 0));
  }
  for (const s of [-1, 1]) {
    const n = s > 0 ? "lL" : "lR";
    const t = limb(hips, n, s * 0.1, -0.04, 0);
    add(sinew(0.54, 0.06, 0.066, 0.04, 0.28), S, t);
    add(plate({ len: 0.26, r0: 0.072, r1: 0.056, arc: 2.7, center: s * 0.4, segV: 8, thick: 0.012, bot: (u) => 0.03 - 0.06 * gs(u, 0, 0.4), shape: ridged(3, 0.004) }), P, t, 0, -0.04, 0);
    const k = limb(t, n + "2", 0, -0.54, 0);
    add(G.rock(0.045, 15 + s, 1, 0.2), P, k, 0, 0, 0.02);
    add(G.cone(0.026, 0.2, 5), B, k, 0, 0.05, 0.075, 1.2);
    add(sinew(0.5, 0.04, 0.046, 0.026, 0.25), S, k);
    add(G.cone(0.011, 0.34, 4), B, k, 0, -0.22, 0.03, Math.PI, 0, 0, 1, 1, 0.6);
    add(G.rock(0.06, 15, 1, 0.16), S, k, 0, -0.52, 0.07, 0, 0, 0, 0.8, 0.5, 2.0);
    for (const c of [-1, 1]) add(talon(0.13, 0.016, 0.35), B, k, c * 0.028, -0.53, 0.17, -HP + 0.25, Math.PI, 0);
    add(G.cone(0.016, 0.1, 4), B, k, 0, -0.49, -0.05, -2.0);
  }
  return { group: bakeBones(group) as THREE.Group, height: 2.2, headY: 1.86 };
}

/** Brute: a furnace caged in bone, carried on slabs of muscle under a ridged shell. */
function buildBrute(m: Materials): Tpl {
  const S = m.shade;
  const Gl = m.shadeGlow;
  const P = m.shadePlate;
  const B = m.shadeBone;
  const group = new THREE.Group();
  const ridge = (n: number, amp: number) => (u: number, v: number) => amp * Math.abs(Math.sin(v * Math.PI * n)) + amp * 2 * gs(u, 0, 0.14);
  const hips = limb(group, "hips", 0, 0.98, 0);
  add(G.rock(0.34, 3, 2, 0.12), S, hips, 0, 0.02, 0, 0, 0, 0, 1.2, 0.8, 1.0);
  add(plate({ len: 0.36, r0: 0.4, r1: 0.3, arc: 1.3, segV: 9, thick: 0.03, bot: (u) => 0.1 * u * u - 0.06, shape: ridge(3, 0.012) }), P, hips, 0, 0.14, 0);
  add(plate({ len: 0.3, r0: 0.4, r1: 0.34, arc: 1.7, center: Math.PI, segV: 8, thick: 0.03, bot: (u) => 0.08 * u * u - 0.04, shape: ridge(3, 0.012) }), P, hips, 0, 0.14, 0);
  const spine = limb(hips, "spine", 0, 0.12, 0);
  add(G.rock(0.56, 5, 2, 0.12), S, spine, 0, 0.5, 0, 0, 0, 0, 1.25, 1.0, 0.95);
  for (const s of [-1, 1]) {
    // slabs of muscle over the chest, flanks and neck
    add(G.rock(0.3, 23 + s, 2, 0.1), S, spine, s * 0.3, 0.76, 0.3, 0, 0, 0, 1.1, 0.8, 0.7);
    add(G.rock(0.2, 26 + s, 1, 0.12), S, spine, s * 0.52, 0.34, 0.2, 0, 0, 0, 0.8, 1.4, 1.0);
    add(G.rock(0.24, 29 + s, 1, 0.12), S, spine, s * 0.3, 1.0, 0.02, 0, 0, s * 0.5, 1.3, 0.75, 1.0);
  }
  // furnace behind a cage of rib bone
  glow(add(G.sph(0.24, 14, 10), Gl, spine, 0, 0.42, 0.37, 0, 0, 0, 1, 1.1, 0.45));
  for (let i = 0; i < 4; i++) {
    for (const s of [-1, 1]) rib(spine, B, 0.565 - i * 0.012, 0.032, 0.7, 1.42 - i * 0.03, 0.62 - i * 0.12, 0.01, s, 0.16);
  }
  add(G.rbox(0.09, 0.3, 0.05, 0.02), B, spine, 0, 0.74, 0.53, -0.12);
  for (const s of [-1, 1]) {
    // shoulder shell over the deltoid, crowned with bone spikes
    add(G.rock(0.3, 7 + s, 1, 0.15), S, spine, s * 0.62, 0.84, 0, 0, 0, 0, 1.1, 0.75, 1.15);
    add(
      plate({ len: 0.38, r0: 0.03, r1: 0.14, arc: 3.4, center: s * HP, segU: 16, segV: 14, thick: 0.03, bot: (u) => 0.1 * u * u, shape: (u, v) => 0.3 * Math.sqrt(v) + 0.022 * Math.abs(Math.sin(v * Math.PI * 3.5)) + 0.03 * gs(u, 0, 0.12) * v }),
      P, spine, s * 0.6, 1.15, 0, 0, 0, s * -0.32,
    );
    add(G.cone(0.08, 0.42, 5), B, spine, s * 0.74, 1.2, -0.05, 0, 0, s * -0.5);
    add(G.cone(0.055, 0.3, 5), B, spine, s * 0.5, 1.22, -0.1, -0.2, 0, s * -0.3);
    add(G.cone(0.05, 0.26, 5), B, spine, s * 0.92, 1.0, 0.1, 0.3, 0, s * -0.95);
  }
  // back: overlapping bands of shell
  const bands: [number, number, number][] = [
    [0.98, 0.42, 0.6],
    [0.74, 0.55, 0.64],
    [0.5, 0.6, 0.6],
    [0.26, 0.56, 0.44],
  ];
  for (const [y, r0, r1] of bands) {
    add(plate({ len: 0.32, r0, r1, arc: 2.3, center: Math.PI, sx: 1.2, sz: 0.97, segU: 16, segV: 8, thick: 0.03, bot: (u) => 0.08 * u * u - 0.03, shape: ridge(2, 0.014) }), P, spine, 0, y, 0);
  }
  dorsal(spine, B, 5, 0.2, 0.2, (i) => -0.56 - Math.sin((i / 4) * Math.PI) * 0.1, 0.11, (i) => 0.22 + (i % 2) * 0.12);
  const head = limb(spine, "head", 0, 0.98, 0.3);
  add(G.rock(0.19, 9, 2, 0.1), S, head, 0, 0.06, 0, 0, 0, 0, 1.0, 0.9, 1.1);
  // skull shell pulled low over the eyes
  add(
    plate({ len: 0.17, r0: 0.03, r1: 0.1, arc: Math.PI * 1.999, sz: 1.12, segU: 18, segV: 9, thick: 0.02, bot: (u) => -0.05 * gs(Math.abs(u), 1, 0.4), shape: (u, v) => 0.115 * Math.sqrt(v) + 0.012 * gs(u, 0, 0.1) }),
    P, head, 0, 0.275, 0,
  );
  for (const s of [-1, 1]) {
    glow(add(G.sph(0.028, 8, 6), Gl, head, s * 0.075, 0.065, 0.192));
    glow(add(G.sph(0.016, 6, 5), Gl, head, s * 0.135, 0.09, 0.15));
    add(G.cone(0.04, 0.22, 5), B, head, s * 0.16, 0.2, -0.05, -0.5, 0, s * -0.7);
  }
  teeth(head, B, 8, 0.1, 0.0, 0.2, 0.05, false, 0.05);
  const jaw = limb(head, "jaw", 0, -0.04, 0.02);
  add(G.rock(0.13, 10, 1, 0.16), S, jaw, 0, -0.04, 0.08, 0, 0, 0, 1.0, 0.4, 1.1);
  add(G.rbox(0.22, 0.04, 0.05, 0.015), B, jaw, 0, -0.03, 0.2);
  teeth(jaw, B, 7, 0.085, -0.015, 0.205, 0.06, true, 0.05);
  for (const s of [-1, 1]) add(talon(0.24, 0.036, 0.4), B, jaw, s * 0.125, -0.03, 0.16, -2.55, 0, s * 0.2);

  for (const s of [-1, 1]) {
    const n = s > 0 ? "aL" : "aR";
    const up = limb(spine, n, s * 0.7, 0.72, 0.04);
    add(sinew(0.56, 0.16, 0.19, 0.13, 0.36), S, up);
    add(G.rock(0.12, 33 + s, 1, 0.12), S, up, 0, -0.22, 0.09, 0, 0, 0, 0.9, 1.5, 0.8);
    const lo = limb(up, n + "2", 0, -0.56, 0);
    add(G.rock(0.15, 16 + s, 1, 0.2), P, lo, 0, 0, -0.05);
    add(G.cone(0.05, 0.26, 5), B, lo, 0, 0.06, -0.2, -1.1);
    add(sinew(0.6, 0.15, 0.2, 0.17, 0.4), S, lo);
    // banded shell down the back of the forearm
    for (let i = 0; i < 3; i++) {
      add(plate({ len: 0.24, r0: 0.19 + i * 0.012, r1: 0.22 + i * 0.012, arc: 3.6, center: Math.PI - s * 0.5, segV: 6, thick: 0.026, bot: (u) => 0.03 - 0.07 * gs(u, 0, 0.4), shape: ridge(2, 0.01) }), P, lo, 0, -0.03 - i * 0.165, 0);
    }
    add(G.rock(0.25, 17, 2, 0.12), S, lo, 0, -0.62, 0.02);
    glow(add(G.box(0.34, 0.03, 0.04), Gl, lo, 0, -0.68, 0.2));
    for (let c = 0; c < 4; c++) add(G.rock(0.062, 40 + c, 1, 0.2), B, lo, (c - 1.5) * 0.105, -0.76, 0.17);
    for (let c = -1; c <= 1; c++) add(talon(0.24, 0.05, 0.3), B, lo, c * 0.12, -0.8, 0.1, 0.35);
    const ln = s > 0 ? "lL" : "lR";
    const t = limb(hips, ln, s * 0.26, -0.1, 0);
    add(sinew(0.42, 0.19, 0.2, 0.14, 0.35), S, t);
    add(plate({ len: 0.3, r0: 0.215, r1: 0.17, arc: 2.8, center: s * 0.5, segV: 9, thick: 0.026, bot: (u) => 0.04 - 0.08 * gs(u, 0, 0.4), shape: ridge(3, 0.01) }), P, t, 0, -0.03, 0);
    const k = limb(t, ln + "2", 0, -0.42, 0);
    add(G.rock(0.13, 18 + s, 1, 0.2), P, k, 0, 0.02, 0.08);
    add(G.cone(0.045, 0.2, 5), B, k, 0, 0.08, 0.17, 1.1);
    add(sinew(0.36, 0.14, 0.15, 0.1, 0.3), S, k);
    add(G.rock(0.19, 19, 1, 0.16), S, k, 0, -0.39, 0.08, 0, 0, 0, 1.0, 0.45, 1.5);
    for (let c = -1; c <= 1; c++) add(talon(0.16, 0.045, 0.3), B, k, c * 0.1, -0.41, 0.3, -HP + 0.3, Math.PI, 0);
  }
  return { group: bakeBones(group) as THREE.Group, height: 2.45, headY: 1.95 };
}

/** Harbinger: a masked priest-thing in a robe of hide and shell, four-armed, crowned. */
function buildHarbinger(m: Materials): Tpl {
  const S = m.shade;
  const Gl = m.shadeGlow;
  const P = m.shadePlate;
  const B = m.shadeBone;
  const group = new THREE.Group();
  const hips = limb(group, "hips", 0, 1.6, 0);
  const robe = G.lathe(
    "harb-robe",
    [
      [0.03, -1.5],
      [0.2, -1.2],
      [0.5, -0.7],
      [0.74, -0.1],
      [0.66, 0.5],
      [0.5, 0.95],
      [0.42, 1.15],
    ],
    18,
  );
  add(robe, S, hips, 0, 0, 0, 0, 0, 0, 1, 1, 0.8);
  // tabard of long shell strips hung from a girdle of bone
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.31;
    const len = 0.7 + (i % 3) * 0.25;
    add(
      plate({ len, r0: 0.72, r1: 0.76 - len * 0.27, arc: 0.52, center: a, sz: 0.8, segU: 5, segV: 12, thick: 0.02, bot: (u) => 0.14 * Math.abs(u) - 0.08, shape: (u, v) => 0.11 * Math.sin(Math.PI * v) * (len / 1.2) + 0.014 * Math.abs(Math.sin(v * 12)) + 0.02 * gs(u, 0, 0.2) }),
      P, hips, 0, 0.3, 0,
    );
    add(G.rock(0.07, 50 + i, 1, 0.2), B, hips, Math.sin(a) * 0.74, 0.3, Math.cos(a) * 0.59);
  }
  add(G.torus(0.72, 0.035, 5, 28), B, hips, 0, 0.32, 0, HP, 0, 0, 1, 0.8, 1);
  dorsal(hips, B, 6, -0.1, 0.2, (i) => -0.6 + i * 0.03, 0.11, (i) => 0.25 + (i % 2) * 0.12);
  // trailing tendrils, ringed and barbed
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const t0 = limb(hips, `t${i}`, Math.cos(a) * 0.4, -0.7, Math.sin(a) * 0.3);
    add(sinew(0.6, 0.06, 0.055, 0.04, 0.3, 7), S, t0);
    add(G.torus(0.05, 0.014, 4, 8), P, t0, 0, -0.3, 0, HP);
    const t1 = limb(t0, `t${i}b`, 0, -0.6, 0);
    add(sinew(0.56, 0.04, 0.04, 0.022, 0.3, 7), S, t1);
    add(G.torus(0.04, 0.012, 4, 8), P, t1, 0, 0, 0, HP);
    add(talon(0.14, 0.014, 0.5), B, t1, 0, -0.3, 0.03, 0, i);
    glow(add(talon(0.4, 0.03, 0.25), Gl, t1, 0, -0.55, 0, 0, i * 1.3));
  }
  const spine = limb(hips, "spine", 0, 1.0, 0);
  add(G.rock(0.62, 5, 2, 0.14), S, spine, 0, 0.6, -0.05, 0, 0, 0, 1.25, 1.25, 0.78);
  // open ribcage around the core
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const r = add(G.torus(0.42 - Math.abs(i - 2) * 0.02, 0.034, 5, 12, Math.PI * 0.62), B, spine, s * 0.05, 0.24 + i * 0.17, 0.12);
      r.rotation.set(HP - 0.2, 0, s > 0 ? -0.35 : Math.PI + 0.35 - Math.PI * 0.62);
    }
    add(G.rock(0.34, 7 + s, 1, 0.3, false), P, spine, s * 0.78, 1.16, -0.05, 0, 0, s * -0.3, 1.2, 0.7, 1.1);
    add(plate({ len: 0.3, r0: 0.04, r1: 0.16, arc: 3.2, center: s * HP, segV: 10, thick: 0.03, bot: (u) => 0.1 * u * u, shape: (u, v) => 0.3 * Math.sqrt(v) + 0.02 * Math.abs(Math.sin(v * Math.PI * 3)) }), P, spine, s * 0.78, 1.44, -0.05, 0, 0, s * -0.3);
    for (let i = 0; i < 3; i++) {
      add(G.cone(0.08 - i * 0.012, 1.2 - i * 0.22, 5), B, spine, s * (0.62 + i * 0.22), 1.66 - i * 0.14, -0.22, -0.35, 0, s * (-0.35 - i * 0.32));
    }
  }
  add(G.rbox(0.1, 0.36, 0.06, 0.02), B, spine, 0, 1.12, 0.46, 0.25);
  // layered mantle across the shoulders, open at the throat
  for (let i = 0; i < 3; i++) {
    add(
      plate({ len: 0.24, r0: 0.3 + i * 0.15, r1: 0.5 + i * 0.17, arc: 4.3, center: Math.PI, sz: 0.8, segU: 22, segV: 7, thick: 0.03, bot: (u) => 0.06 * Math.sin(u * 9) * 0.3 - 0.02, shape: (u, v) => 0.016 * Math.abs(Math.sin(u * 14)) * v + 0.03 * gs(u, 0, 0.08) }),
      P, spine, 0, 1.42 - i * 0.1, -0.04,
    );
  }
  const core = limb(spine, "core", 0, 0.62, 0.36);
  const coreMesh = add(G.ico(0.3, 1), m.voidCore, core);
  coreMesh.castShadow = false;
  coreMesh.userData.keep = true;
  const ring = limb(spine, "ring", 0, 0.62, 0.2);
  add(G.torus(1.02, 0.035, 6, 48), m.voidCore, ring).castShadow = false;
  const ring2 = limb(spine, "ring2", 0, 0.62, 0.2);
  add(G.torus(1.2, 0.02, 5, 48, Math.PI * 1.6), m.voidCore, ring2).castShadow = false;

  const head = limb(spine, "head", 0, 1.5, 0.12);
  // a mask of old bone under a cowl of shell
  add(G.sph(0.27, 18, 14), B, head, 0, 0.2, 0, 0, 0, 0, 0.8, 1.35, 0.92);
  add(G.cone(0.2, 0.5, 6), B, head, 0, -0.18, 0.06, Math.PI, 0, 0);
  add(G.rbox(0.36, 0.06, 0.08, 0.025), B, head, 0, 0.4, 0.2, 0.3);
  add(
    plate({ len: 0.66, r0: 0.03, r1: 0.2, arc: 4.5, center: Math.PI, sx: 0.86, segU: 20, segV: 12, thick: 0.025, bot: (u) => 0.16 * u * u - 0.1, shape: (u, v) => 0.12 * Math.sqrt(v) + 0.012 * Math.abs(Math.sin(v * Math.PI * 5)) + 0.02 * gs(u, 0, 0.08) }),
    P, head, 0, 0.6, -0.01,
  );
  for (let i = 0; i < 3; i++) glow(add(G.box(0.2 - i * 0.04, 0.026, 0.03), Gl, head, 0, 0.3 - i * 0.1, 0.235 - i * 0.012));
  for (const s of [-1, 1]) {
    add(talon(0.3, 0.03, 0.4), B, head, s * 0.12, -0.02, 0.14, -0.3, 0, s * 0.3);
    glow(add(G.sph(0.02, 6, 5), Gl, head, s * 0.15, 0.36, 0.17));
  }
  for (let i = 0; i < 7; i++) {
    const a = ((i - 3) / 3) * 1.25;
    add(G.cone(0.05, 0.6 + (3 - Math.abs(i - 3)) * 0.16, 5), P, head, Math.sin(a) * 0.24, 0.62 + Math.cos(a) * 0.14, -0.06, -0.25, 0, -a * 0.7);
  }
  const halo = limb(head, "halo", 0, 0.42, -0.26);
  add(G.torus(0.7, 0.018, 5, 40), m.voidCore, halo).castShadow = false;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    add(G.cone(0.025, 0.24, 4), m.voidCore, halo, Math.cos(a) * 0.82, Math.sin(a) * 0.82, 0, 0, 0, a - HP).castShadow = false;
  }
  limb(head, "jaw", 0, 0, 0);

  const arm = (n: string, x: number, y: number, z: number, sc: number) => {
    const up = limb(spine, n, x, y, z);
    add(sinew(0.86 * sc, 0.1 * sc, 0.115 * sc, 0.07 * sc, 0.3), S, up);
    add(G.rock(0.15 * sc, 21, 1, 0.3, false), P, up, 0, -0.1 * sc, 0);
    const lo = limb(up, n + "2", 0, -0.86 * sc, 0);
    add(G.rock(0.09 * sc, 24, 1, 0.2), P, lo, 0, 0, -0.02 * sc);
    add(G.cone(0.04 * sc, 0.3 * sc, 5), B, lo, 0, 0.08 * sc, -0.14 * sc, -1.0);
    add(sinew(0.86 * sc, 0.075 * sc, 0.088 * sc, 0.05 * sc, 0.28), S, lo);
    for (let i = 0; i < 2; i++) {
      add(plate({ len: 0.26 * sc, r0: (0.088 + i * 0.008) * sc, r1: (0.1 + i * 0.008) * sc, arc: 3.8, center: Math.PI, segV: 6, thick: 0.014 * sc, bot: (u) => (0.03 - 0.07 * gs(u, 0, 0.4)) * sc, shape: (u) => 0.012 * sc * gs(u, 0, 0.14) }), P, lo, 0, (-0.1 - i * 0.2) * sc, 0);
    }
    add(G.rock(0.11 * sc, 22, 1, 0.2), S, lo, 0, -0.88 * sc, 0, 0, 0, 0, 1, 1.1, 0.7);
    for (let c = -2; c <= 1; c++) {
      const fx = (c + 0.5) * 0.07 * sc;
      add(G.cap(0.022 * sc, 0.16 * sc, 5), S, lo, fx, -1.04 * sc, 0.02 * sc, 0.15, 0, (c + 0.5) * 0.14);
      add(G.sph(0.028 * sc, 6, 5), B, lo, fx * 1.1, -1.14 * sc, 0.035 * sc);
      glow(add(talon(0.44 * sc, 0.028 * sc, 0.3), Gl, lo, fx * 1.1, -1.15 * sc, 0.035 * sc, 0.1, 0, (c + 0.5) * 0.16));
    }
  };
  arm("aL", 0.8, 1.1, 0, 1);
  arm("aR", -0.8, 1.1, 0, 1);
  arm("bL", 0.6, 0.5, 0.1, 0.72);
  arm("bR", -0.6, 0.5, 0.1, 0.72);

  const orbit = limb(group, "orbit", 0, 2.6, 0);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const sh = add(G.octa(0.16), m.crystal, orbit, Math.cos(a) * 2.0, Math.sin(i * 2.4) * 0.7, Math.sin(a) * 2.0, i, i * 2, 0, 0.6, 1.9, 0.6);
    sh.castShadow = false;
  }
  const tpl = bakeBones(group) as THREE.Group;
  return { group: tpl, height: 4.6, headY: 3.9 };
}

function template(kind: EnemyKind, m: Materials) {
  let t = templates.get(kind);
  if (!t) {
    t = kind === "harbinger" ? buildHarbinger(m) : kind === "brute" ? buildBrute(m) : kind === "stalker" ? buildStalker(m) : buildHusk(m);
    templates.set(kind, t);
  }
  return t;
}

export function clearShadeTemplates() {
  templates.clear();
}

export function createShade(kind: EnemyKind, m: Materials): EnemyRig {
  const t = template(kind, m);
  const group = t.group.clone(true);
  const skin = shadeShader(m.shade.clone());
  const glow = m.shadeGlow.clone();
  const core = m.voidCore.clone();
  const b: Record<string, THREE.Object3D> = {};
  group.traverse((o) => {
    if (o.name) b[o.name] = o;
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.material === m.shade) mesh.material = skin;
    else if (mesh.material === m.shadeGlow) mesh.material = glow;
    else if (mesh.material === m.voidCore) mesh.material = core;
  });
  if (kind === "harbinger") skin.emissiveIntensity = 3.4;
  group.userData.coreMat = core;
  return { group, kind, skin, glow, b, phase: Math.random() * 6, height: t.height, headY: t.headY, pose: 0 };
}

export function disposeShade(rig: EnemyRig) {
  rig.skin.dispose();
  rig.glow.dispose();
  (rig.group.userData.coreMat as THREE.Material | undefined)?.dispose();
}

function rx(o: THREE.Object3D | undefined, x: number, y = 0, z = 0) {
  if (o) o.rotation.set(x, y, z);
}

export function animateShade(rig: EnemyRig, a: ShadeAnim) {
  const b = rig.b;
  const { t, dt } = a;
  const m = a.move;
  const wind = a.state === "windup" ? a.frac : 0;
  const hit = a.state === "attack" ? 1 - a.frac : 0;
  rig.pose = damp(rig.pose, a.state === "chase" ? 0 : 1, 14, dt);
  const s = a.seed;

  if (rig.kind === "husk") {
    rig.phase += dt * (4 + m * 9);
    const p = rig.phase;
    const amp = 0.25 + m * 0.75;
    rx(b.hips, 0.12 + m * 0.16 - wind * 0.25 + hit * 0.4, 0, Math.sin(p) * 0.06);
    b.hips.position.y = 0.86 - wind * 0.2 + Math.abs(Math.cos(p)) * 0.05 * m;
    rx(b.spine, 0.42 + Math.sin(t * 2.3 + s) * 0.05 - wind * 0.3 + hit * 0.5, Math.sin(p) * 0.12 * m);
    rx(b.head, -0.42 + Math.sin(t * 5 + s) * 0.08 + wind * 0.25, Math.sin(t * 3.1 + s) * 0.18, Math.sin(t * 7 + s) * 0.05);
    rx(b.jaw, 0.25 + Math.abs(Math.sin(t * 9 + s)) * 0.3 + wind * 0.5);
    for (const [n, o] of [
      ["L", 0],
      ["R", Math.PI],
    ] as const) {
      const sw = Math.sin(p + o);
      rx(b["l" + n], -sw * 0.85 * amp - 0.2, 0, 0);
      rx(b["l" + n + "2"], Math.max(0, Math.cos(p + o)) * 1.2 * amp + 0.35);
      const reach = -1.05 - m * 0.3 + sw * 0.35 * amp;
      rx(b["a" + n], lerp(reach, 0.9, wind) - hit * 2.6, 0, (n === "L" ? 1 : -1) * (0.25 + wind * 0.5));
      rx(b["a" + n + "2"], -0.5 - wind * 0.9 + hit * 0.4);
    }
  } else if (rig.kind === "stalker") {
    rig.phase += dt * (2.5 + m * 6);
    const p = rig.phase;
    const amp = 0.15 + m * 0.6;
    rx(b.hips, 0.05, 0, Math.sin(p) * 0.04);
    b.hips.position.y = 1.14 + Math.sin(t * 1.8 + s) * 0.02 - wind * 0.06;
    rx(b.spine, 0.14 + Math.sin(t * 1.5 + s) * 0.04 - hit * 0.2, -0.25);
    rx(b.head, -0.1, 0.25 + Math.sin(t * 0.9 + s) * 0.1, 0);
    rx(b.lL, -Math.sin(p) * 0.6 * amp - 0.15);
    rx(b.lL2, Math.max(0, Math.cos(p)) * 0.9 * amp + 0.3);
    rx(b.lR, Math.sin(p) * 0.6 * amp - 0.15);
    rx(b.lR2, Math.max(0, -Math.cos(p)) * 0.9 * amp + 0.3);
    rx(b.aL, 0.2 + Math.sin(p) * 0.3 * amp, 0, 0.2);
    rx(b.aL2, -0.5);
    // the lance levels at the target; it trembles while it charges and bucks on release
    const aim = lerp(-0.5, -1.5, Math.min(1, rig.pose + (a.dist < 16 ? 0.7 : 0)));
    rx(b.aR, aim + wind * Math.sin(t * 60) * 0.02 + hit * 0.5, 0.25, 0);
    rx(b.aR2, -0.12 - hit * 0.3);
  } else if (rig.kind === "brute") {
    rig.phase += dt * (1.5 + m * 4.4);
    const p = rig.phase;
    const amp = 0.2 + m * 0.6;
    const slam = a.state === "attack" ? 1 : 0;
    rx(b.hips, 0.1 + slam * 0.35 - wind * 0.2, 0, Math.sin(p) * 0.09 * amp);
    b.hips.position.y = 0.98 + Math.abs(Math.sin(p)) * 0.06 * m - slam * 0.18;
    rx(b.spine, 0.3 + Math.sin(t * 1.3 + s) * 0.03 - wind * 0.55 + slam * 0.6, Math.sin(p) * 0.1 * amp);
    rx(b.head, -0.25 + wind * 0.3, Math.sin(t * 0.8 + s) * 0.15, 0);
    rx(b.jaw, 0.1 + wind * 0.6 + Math.abs(Math.sin(t * 2 + s)) * 0.1);
    for (const [n, o] of [
      ["L", 0],
      ["R", Math.PI],
    ] as const) {
      const sw = Math.sin(p + o);
      const side = n === "L" ? 1 : -1;
      rx(b["l" + n], -sw * 0.6 * amp - 0.1);
      rx(b["l" + n + "2"], Math.max(0, Math.cos(p + o)) * 0.8 * amp + 0.2);
      rx(b["a" + n], slam ? -0.85 : lerp(-0.15 + sw * 0.4 * amp, -2.7, wind), 0, side * (0.3 - wind * 0.15));
      rx(b["a" + n + "2"], -0.35 - wind * 0.5 + slam * 0.2);
    }
  } else {
    // Harbinger: drifts, breathes, conducts
    rig.phase += dt;
    const p = rig.phase;
    const beam = a.mode === 0;
    const nova = a.mode === 2;
    const cast = a.state === "chase" ? 0 : 1;
    rx(b.hips, 0.06 + Math.sin(p * 0.7) * 0.03 + (nova ? -wind * 0.25 + hit * 0.3 : 0), 0, Math.sin(p * 0.5) * 0.03);
    rx(b.spine, 0.08 + Math.sin(p * 0.9) * 0.03 - (beam ? wind * 0.12 : 0));
    rx(b.head, -0.05 + Math.sin(p * 0.6) * 0.06, Math.sin(p * 0.4) * 0.12, 0);
    const up = rig.pose * cast;
    for (const side of [1, -1]) {
      const n = side > 0 ? "L" : "R";
      const sway = Math.sin(p * 0.8 + side) * 0.12;
      if (beam) rx(b["a" + n], lerp(-0.5 + sway, -1.45, up), side * -0.4 * up, side * lerp(0.5, 0.15, up));
      else if (nova) rx(b["a" + n], lerp(-0.5 + sway, -2.9, wind) + hit * 2.2, 0, side * lerp(0.5, 0.9, up));
      else rx(b["a" + n], lerp(-0.5 + sway, -1.9, up), 0, side * lerp(0.5, 1.2, up));
      rx(b["a" + n + "2"], -0.55 - up * 0.3 + Math.sin(p * 1.1 + side) * 0.1);
      rx(b["b" + n], -0.9 + Math.sin(p * 1.2 + side * 2) * 0.18 - up * 0.4, 0, side * 0.3);
      rx(b["b" + n + "2"], -0.9 + Math.sin(p * 1.4 + side) * 0.2);
    }
    for (let i = 0; i < 6; i++) {
      rx(b[`t${i}`], Math.sin(p * 1.3 + i * 1.1) * 0.22 + m * 0.5, 0, Math.cos(p * 1.1 + i * 0.7) * 0.22);
      rx(b[`t${i}b`], Math.sin(p * 1.7 + i * 1.3) * 0.35 + m * 0.4, 0, Math.cos(p * 1.5 + i) * 0.3);
    }
    b.ring.rotation.set(Math.PI / 2 + Math.sin(p * 0.5) * 0.3, p * 0.9, 0);
    b.ring2.rotation.set(Math.PI / 2 + 0.6, 0, -p * 1.4);
    b.core.rotation.set(p * 1.3, p * 1.9, 0);
    b.core.scale.setScalar(1 + Math.sin(p * 6) * 0.05 + wind * 0.35);
    b.halo.rotation.z = p * 0.35;
    b.orbit.rotation.y = p * (0.7 + cast * 1.6);
    b.orbit.position.y = 2.6 + Math.sin(p) * 0.2;
  }

  if (a.dying >= 0) {
    // the body folds in on the wound and is pulled apart
    const k = a.dying;
    const sq = 1 - k * k;
    rig.group.scale.set(Math.max(0.02, sq * (1 + k * 0.3)), Math.max(0.02, 1 - k * 0.85), Math.max(0.02, sq * (1 + k * 0.3)));
    rx(b.spine, 0.9 * k + 0.3, 0, 0);
    rx(b.head, 0.6 * k, 0, 0);
  }
}
