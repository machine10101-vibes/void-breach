import * as THREE from "three";
import { G, add, bakeBones, bone, plate } from "./build";
import type { Materials } from "./materials";
import { makeLabel, makeSuitPlateSet } from "./textures";
import type { EnemyKind } from "./types";
import type { GunModel } from "./weapons";

/* ------------------------------------------------------------------ */
/* Vanguard exo-suit                                                   */
/* ------------------------------------------------------------------ */

type Arm = { upper: THREE.Group; lower: THREE.Group; shoulder: THREE.Vector3 };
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
const HIP_Y = 0.965;
const ROLL_Y = 0.6;
const THIGH = 0.42;
const SHIN = 0.39;

const sm = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const bump = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) * ((x - c) / w)));

/**
 * Vanguard-7: a lean human frame in a ribbed undersuit, with individually
 * sculpted ceramic plates strapped over each muscle group.
 */
export function createExoSuit(mat: Materials): PlayerRig {
  const group = new THREE.Group();
  const roll = bone(group, "roll", 0, ROLL_Y, 0);
  const hips = bone(roll, "hips", 0, HIP_Y - ROLL_Y, 0);
  // bone-white formed plate with its own per-piece trim texture
  const suit = makeSuitPlateSet(17, 512);
  const A = mat.armor.clone();
  A.color.setHex(0xebe7dd);
  A.map = suit.map ?? null;
  A.normalMap = suit.normalMap ?? null;
  A.roughnessMap = suit.roughnessMap ?? null;
  A.normalScale.set(1.1, 1.1);
  A.metalness = 0.16;
  A.roughness = 0.62;
  A.clearcoat = 0.3;
  const T = mat.armorTrim;
  const U = mat.undersuit;
  const P = mat.polymer;
  const HALF = Math.PI / 2;

  /* pelvis ------------------------------------------------------------ */
  add(G.sph(0.16, 16, 12), U, hips, 0, -0.03, 0, 0, 0, 0, 1.08, 0.76, 0.84);
  add(G.cyl(0.158, 0.165, 0.05, 18), P, hips, 0, 0.075, 0, 0, 0, 0, 1, 1, 0.82);
  add(G.cyl(0.161, 0.167, 0.012, 18), T, hips, 0, 0.075, 0, 0, 0, 0, 1, 1, 0.82);
  add(G.rbox(0.07, 0.048, 0.03, 0.01), mat.steel, hips, 0, 0.075, 0.134);
  add(G.box(0.03, 0.02, 0.008), mat.ember, hips, 0, 0.075, 0.151).castShadow = false;
  // codpiece and seat plate
  add(
    plate({ len: 0.16, r0: 0.168, r1: 0.1, arc: 1.5, sz: 0.84, thick: 0.012, segU: 10, bot: (u) => -0.03 * bump(u, 0, 0.45) + 0.02, shape: (u, v) => 0.006 * bump(u, 0, 0.14) + 0.006 * bump(v, 0.4, 0.3) }),
    A, hips, 0, 0.048, 0,
  );
  add(
    plate({ len: 0.13, r0: 0.17, r1: 0.15, arc: 2.3, center: Math.PI, sz: 0.84, thick: 0.011, bot: (u) => 0.035 * bump(u, 0, 0.22), shape: (u, v) => 0.008 * bump(Math.abs(u), 0.5, 0.3) * bump(v, 0.5, 0.4) }),
    A, hips, 0, 0.048, 0,
  );
  for (const s of [-1, 1]) {
    // tassets: hip guards hung from the belt so the thigh can swing under them
    add(
      plate({ len: 0.17, r0: 0.118, r1: 0.128, arc: 1.7, center: s * HALF, thick: 0.012, segU: 10, bot: (u) => 0.02 - 0.04 * bump(u, 0, 0.5), shape: (u, v) => 0.005 * bump(u, 0, 0.14) + 0.004 * sm(0.75, 1, v) }),
      A, hips, s * 0.095, 0.03, 0,
    );
    add(G.rbox(0.03, 0.03, 0.05, 0.008), T, hips, s * 0.205, 0.035, 0);
    add(G.rbox(0.07, 0.085, 0.04, 0.012), P, hips, s * 0.115, 0.03, 0.123, 0, s * 0.4, 0);
    add(G.rbox(0.072, 0.02, 0.042, 0.006), T, hips, s * 0.115, 0.062, 0.123, 0, s * 0.4, 0);
    add(G.rbox(0.07, 0.085, 0.04, 0.012), P, hips, s * 0.11, 0.03, -0.134, 0, s * -0.3, 0);
    add(G.rbox(0.072, 0.02, 0.042, 0.006), T, hips, s * 0.11, 0.062, -0.134, 0, s * -0.3, 0);
  }
  // frag grenades racked on the back of the belt
  for (const gx of [-0.034, 0.034]) {
    add(G.sph(0.028, 10, 8), mat.gunmetal, hips, gx, 0.035, -0.158, 0, 0, 0, 1, 1.2, 1);
    add(G.cyl(0.011, 0.011, 0.02, 6), mat.steel, hips, gx, 0.072, -0.158);
    add(G.torus(0.029, 0.004, 4, 10), mat.ember, hips, gx, 0.035, -0.158, HALF).castShadow = false;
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
  const swell = (v: number) => 0.04 * bump(v, 0.5, 0.42);
  // breastplate: pectoral forms, sternum channel, scooped neck and arm openings
  add(
    plate({
      len: 0.225, r0: 0.17, r1: 0.182, arc: 3.0, sz: 0.79, thick: 0.014, segU: 26, segV: 14,
      shape: (u, v) => swell(v) + 0.021 * bump(Math.abs(u), 0.4, 0.28) * bump(v, 0.44, 0.3) - 0.008 * bump(u, 0, 0.055) * sm(0.05, 0.25, v) + 0.005 * bump(v, 0.9, 0.07),
      top: (u) => -0.062 * bump(u, 0, 0.3) - 0.055 * sm(0.6, 1, Math.abs(u)),
      bot: (u) => 0.022 * bump(u, 0, 0.16) + 0.03 * sm(0.6, 1, Math.abs(u)),
    }),
    A, spine, 0, 0.455, 0,
  );
  // back plate: shoulder-blade forms either side of the spine channel
  add(
    plate({
      len: 0.235, r0: 0.17, r1: 0.18, arc: 3.0, center: Math.PI, sz: 0.77, thick: 0.014, segU: 26, segV: 14,
      shape: (u, v) => swell(v) + 0.015 * bump(Math.abs(u), 0.42, 0.28) * bump(v, 0.36, 0.3) - 0.007 * bump(u, 0, 0.07),
      top: (u) => -0.02 * bump(u, 0, 0.3) - 0.055 * sm(0.6, 1, Math.abs(u)),
      bot: (u) => 0.03 * sm(0.6, 1, Math.abs(u)) - 0.02 * bump(u, 0, 0.3),
    }),
    A, spine, 0, 0.455, 0,
  );
  // articulated abdominal lames, each overlapping the one below
  const lames: [number, number, number, number][] = [
    [0.232, 0.186, 0.168, 3.0],
    [0.172, 0.168, 0.158, 2.9],
    [0.112, 0.158, 0.16, 2.8],
  ];
  for (const [y, r0, r1, arc] of lames) {
    add(
      plate({ len: 0.076, r0, r1, arc, sz: 0.77, thick: 0.01, segV: 4, top: (u) => 0.016 * bump(u, 0, 0.3), bot: (u) => 0.014 * bump(u, 0, 0.3), shape: (u) => 0.004 * bump(u, 0, 0.1) }),
      A, spine, 0, y, 0,
    );
  }
  // kidney plates either side of the lumbar spine
  for (const s of [-1, 1]) {
    add(
      plate({ len: 0.16, r0: 0.184, r1: 0.16, arc: 1.15, center: Math.PI + s * 0.8, sz: 0.77, thick: 0.011, segU: 10, top: (u) => -0.02 * u * u, bot: (u) => 0.03 * u * u, shape: (u, v) => 0.005 * bump(v, 0.4, 0.35) }),
      A, spine, 0, 0.225, 0,
    );
  }
  // lumbar segments
  for (let i = 0; i < 4; i++) {
    add(G.rbox(0.07 - i * 0.004, 0.042, 0.03, 0.01), T, spine, 0, 0.2 - i * 0.052, -0.124 + i * 0.006);
    add(G.rbox(0.02, 0.02, 0.034, 0.005), mat.steel, spine, 0, 0.2 - i * 0.052, -0.127 + i * 0.006);
  }
  // chest core, unit bar, side closures
  add(G.cyl(0.024, 0.024, 0.016, 14), mat.ember, spine, 0, 0.392, 0.166, HALF - 0.1).castShadow = false;
  add(G.torus(0.029, 0.007, 6, 16), mat.steel, spine, 0, 0.392, 0.17, -0.1);
  add(G.box(0.06, 0.018, 0.008), mat.accent, spine, -0.098, 0.4, 0.158, -0.1, -0.5, 0);
  for (const s of [-1, 1]) {
    for (const y of [0.3, 0.36]) {
      add(G.rbox(0.014, 0.03, 0.1, 0.005), P, spine, s * 0.207, y, 0);
      add(G.rbox(0.016, 0.022, 0.03, 0.004), mat.steel, spine, s * 0.21, y, 0.01);
    }
    // feed hose from the pack round to the chest
    const hose = add(G.torus(0.14, 0.011, 6, 14, Math.PI * 0.75), U, spine, s * 0.06, 0.25, -0.02);
    hose.rotation.set(HALF, 0, s > 0 ? -0.3 : Math.PI * 0.25 + 0.3);
  }
  // gorget, neck seal and a standing rear collar
  add(G.torus(0.082, 0.028, 8, 18), T, spine, 0, 0.5, 0.0, HALF);
  add(G.torus(0.066, 0.012, 6, 16), U, spine, 0, 0.528, 0.0, HALF);
  add(
    plate({ len: 0.075, r0: 0.082, r1: 0.1, arc: 2.6, center: Math.PI, sz: 0.95, thick: 0.009, segV: 4, top: (u) => -0.03 * u * u }),
    A, spine, 0, 0.575, 0,
  );
  // compact life-support pack: the part the chase camera actually stares at
  add(G.rbox(0.21, 0.23, 0.08, 0.03), T, spine, 0, 0.365, -0.2);
  add(G.rbox(0.15, 0.16, 0.03, 0.014), A, spine, 0, 0.385, -0.247);
  add(G.rbox(0.19, 0.03, 0.07, 0.01), mat.gunmetal, spine, 0, 0.49, -0.2);
  add(G.box(0.075, 0.012, 0.01), mat.ember, spine, 0, 0.3, -0.243).castShadow = false;
  for (let i = -2; i <= 2; i++) add(G.box(0.01, 0.03, 0.008), mat.gunmetal, spine, i * 0.02, 0.273, -0.242);
  for (const s of [-1, 1]) {
    add(G.cyl(0.027, 0.02, 0.09, 10), mat.gunmetal, spine, s * 0.074, 0.232, -0.2, 0.12);
    add(G.torus(0.024, 0.005, 5, 10), mat.steel, spine, s * 0.074, 0.26, -0.197, HALF + 0.12);
    add(G.cyl(0.015, 0.015, 0.012, 8), mat.ember, spine, s * 0.074, 0.186, -0.206, 0.12).castShadow = false;
    add(G.rbox(0.02, 0.13, 0.055, 0.008), mat.gunmetal, spine, s * 0.114, 0.38, -0.205);
    add(G.cyl(0.018, 0.018, 0.05, 8), mat.steel, spine, s * 0.085, 0.5, -0.2, 0, 0, HALF);
    const strap = add(G.torus(0.118, 0.012, 5, 12, Math.PI * 0.9), P, spine, s * 0.105, 0.4, 0.0);
    strap.rotation.set(0, HALF, 0.15);
    // pauldron: a domed cap with a second lame beneath it
    add(
      plate({ len: 0.125, r0: 0.012, r1: 0.03, arc: 3.1, center: s * HALF, sz: 1.2, thick: 0.012, segU: 14, bot: (u) => 0.03 * u * u - 0.014, shape: (u, v) => 0.06 * Math.sqrt(v) + 0.005 * bump(u, 0, 0.1) * sm(0.2, 0.5, v) }),
      A, spine, s * 0.212, 0.518, 0, 0, 0, s * -0.12,
    );
    add(
      plate({ len: 0.07, r0: 0.086, r1: 0.094, arc: 2.3, center: s * HALF, sz: 1.15, thick: 0.01, segV: 4, bot: (u) => 0.022 * u * u - 0.012 }),
      A, spine, s * 0.214, 0.412, 0, 0, 0, s * -0.1,
    );
    add(G.cyl(0.012, 0.012, 0.01, 8), mat.steel, spine, s * 0.3, 0.44, 0.07, 0, 0, HALF);
    add(G.cyl(0.012, 0.012, 0.01, 8), mat.steel, spine, s * 0.3, 0.44, -0.07, 0, 0, HALF);
  }
  add(G.box(0.012, 0.06, 0.05), mat.accent, spine, -0.31, 0.445, 0, 0, 0, 0.2);
  add(G.cyl(0.004, 0.003, 0.24, 5), mat.gunmetal, spine, 0.09, 0.6, -0.21, -0.12);
  const tag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.1, 0.05),
    new THREE.MeshStandardMaterial({ map: makeLabel("V-07", "#2a2d33", null, 128, 64), transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }),
  );
  tag.position.set(0, 0.41, -0.2625);
  tag.rotation.y = Math.PI;
  tag.userData.keep = true;
  spine.add(tag);

  /* head -------------------------------------------------------------- */
  const head = bone(spine, "head", 0, 0.5, 0.008);
  add(G.cyl(0.048, 0.056, 0.1, 12), U, head, 0, 0.02, 0);
  add(G.sph(0.118, 24, 18), A, head, 0, 0.135, -0.004, 0, 0, 0, 0.94, 1.04, 1.1);
  add(G.sph(0.1, 20, 14), mat.gunmetal, head, 0, 0.126, 0.052, 0.1, 0, 0, 0.9, 0.84, 0.72);
  const visor = add(G.torus(0.095, 0.008, 6, 18, Math.PI * 0.62), mat.visor, head, 0, 0.15, 0.036);
  visor.rotation.set(HALF, 0, Math.PI * 0.19);
  visor.castShadow = false;
  // brow, jaw guard and flared neck guard
  add(
    plate({ len: 0.05, r0: 0.11, r1: 0.123, arc: 2.5, sz: 1.12, thick: 0.009, segV: 4, bot: (u) => -0.014 * bump(u, 0, 0.5) + 0.02 * sm(0.6, 1, Math.abs(u)) }),
    A, head, 0, 0.212, -0.004,
  );
  add(
    plate({ len: 0.07, r0: 0.106, r1: 0.078, arc: 2.7, sz: 1.12, thick: 0.01, segV: 5, top: (u) => 0.04 * sm(0.4, 1, Math.abs(u)) - 0.012, bot: (u) => 0.012 * u * u, shape: (u, v) => 0.007 * bump(u, 0, 0.16) + 0.004 * bump(v, 0.3, 0.3) }),
    A, head, 0, 0.09, -0.004,
  );
  add(
    plate({ len: 0.085, r0: 0.112, r1: 0.128, arc: 2.9, center: Math.PI, sz: 1.1, thick: 0.01, segV: 5, top: (u) => 0.02 * u * u, bot: (u) => 0.02 * u * u, shape: (u, v) => 0.004 * bump(v, 0.5, 0.2) }),
    A, head, 0, 0.1, -0.004,
  );
  add(G.rbox(0.026, 0.018, 0.21, 0.008), T, head, 0, 0.257, -0.012);
  add(G.rbox(0.05, 0.012, 0.012, 0.004), mat.gunmetal, head, 0, 0.062, 0.118, 0.3);
  add(G.rbox(0.05, 0.012, 0.012, 0.004), mat.gunmetal, head, 0, 0.044, 0.112, 0.3);
  for (const s of [-1, 1]) {
    add(G.cyl(0.032, 0.032, 0.026, 12), mat.steel, head, s * 0.108, 0.125, -0.008, 0, 0, HALF);
    add(G.cyl(0.018, 0.018, 0.032, 10), mat.gunmetal, head, s * 0.108, 0.125, -0.008, 0, 0, HALF);
    add(G.rbox(0.022, 0.04, 0.05, 0.008), mat.gunmetal, head, s * 0.074, 0.058, 0.098, 0, s * 0.5, 0);
    add(G.rbox(0.014, 0.05, 0.03, 0.005), T, head, s * 0.112, 0.175, -0.03, 0.3);
    add(G.box(0.006, 0.006, 0.03), mat.ember, head, s * 0.086, 0.215, 0.07, 0, s * 0.6, 0).castShadow = false;
  }
  add(G.box(0.04, 0.012, 0.01), mat.ember, head, 0, 0.13, -0.136).castShadow = false;
  add(G.cyl(0.004, 0.003, 0.14, 5), mat.gunmetal, head, 0.112, 0.25, -0.03, -0.15);

  /* arms -------------------------------------------------------------- */
  const mkArm = (s: number): Arm => {
    const shoulder = new THREE.Vector3(s * 0.232, 0.43, 0);
    const upper = bone(spine, s > 0 ? "armL" : "armR", shoulder.x, shoulder.y, shoulder.z);
    add(G.sph(0.062, 12, 10), U, upper, 0, 0, 0);
    add(G.cyl(0.056, 0.045, 0.26, 12), U, upper, 0, -0.16, 0);
    add(G.sph(0.05, 10, 8), U, upper, 0, -0.13, 0.01, 0, 0, 0, 1, 1.8, 1.05);
    add(
      plate({ len: 0.165, r0: 0.069, r1: 0.059, arc: 3.4, center: s * HALF, thick: 0.011, segU: 12, top: (u) => 0.022 - 0.035 * u * u, bot: (u) => 0.022 * u * u - 0.012 * bump(u, 0, 0.4), shape: (u, v) => 0.005 * bump(u, 0, 0.12) + 0.004 * bump(v, 0.4, 0.3) }),
      A, upper, 0, -0.065, 0,
    );
    add(G.cyl(0.05, 0.049, 0.014, 12), P, upper, 0, -0.255, 0);
    const lower = bone(upper, "fore", 0, -UPPER, 0);
    add(G.sph(0.047, 12, 8), U, lower, 0, 0, 0);
    add(G.sph(0.046, 12, 10), A, lower, 0, 0.0, -0.03, 0, 0, 0, 0.95, 1.15, 0.62);
    add(G.cyl(0.046, 0.035, 0.25, 12), U, lower, 0, -0.14, 0);
    // vambrace: flared at the elbow, ridged, open along the inside of the arm
    const vc = s * 2.0;
    add(
      plate({ len: 0.195, r0: 0.06, r1: 0.047, arc: 4.5, center: vc, thick: 0.01, segU: 18, top: (u) => 0.03 * bump(u, 0, 0.4) - 0.01, bot: (u) => 0.01 * u * u, shape: (u, v) => 0.008 * (1 - sm(0, 0.25, v)) + 0.005 * bump(u, 0, 0.11) + 0.003 * sm(0.85, 1, v) }),
      A, lower, 0, -0.05, 0,
    );
    add(G.box(0.02, 0.065, 0.006), mat.ember, lower, Math.sin(vc) * 0.059, -0.14, Math.cos(vc) * 0.059, 0, vc, 0).castShadow = false;
    add(G.cyl(0.043, 0.041, 0.022, 12), T, lower, 0, -0.262, 0);
    // glove: palm, knuckle guard, curled fingers and thumb
    const hy = -LOWER + 0.008;
    add(G.rbox(0.066, 0.07, 0.036, 0.014), P, lower, 0, hy, 0);
    add(G.rbox(0.058, 0.042, 0.012, 0.005), A, lower, 0, hy + 0.008, -0.022);
    add(G.rbox(0.064, 0.016, 0.02, 0.006), T, lower, 0, hy - 0.03, -0.014);
    for (let i = 0; i < 4; i++) {
      const fx = (i - 1.5) * 0.0165;
      add(G.rbox(0.0145, 0.04, 0.018, 0.006), P, lower, fx, hy - 0.048, 0.006, 0.7);
      add(G.rbox(0.0135, 0.032, 0.016, 0.005), P, lower, fx, hy - 0.062, 0.03, 1.9);
    }
    add(G.rbox(0.018, 0.045, 0.02, 0.007), P, lower, s * -0.04, hy - 0.012, 0.014, 0.5, 0, s * 0.5);
    return { upper, lower, shoulder };
  };
  const armL = mkArm(1);
  const armR = mkArm(-1);

  /* legs -------------------------------------------------------------- */
  const mkLeg = (s: number): Leg => {
    const thigh = bone(hips, s > 0 ? "legL" : "legR", s * 0.1, -0.05, 0);
    add(G.sph(0.1, 12, 10), U, thigh, 0, -0.01, 0);
    add(G.cyl(0.1, 0.068, 0.38, 14), U, thigh, 0, -0.21, 0);
    // cuisse: rises over the hip on the outside, cut away at the groin,
    // swells over the quad and comes to a point above the knee
    add(
      plate({
        len: 0.27, r0: 0.111, r1: 0.084, arc: 3.7, center: s * 0.3, thick: 0.013, segU: 22, segV: 12,
        top: (u) => 0.05 * sm(-0.3, 0.9, u * s) - 0.03 * sm(0.2, 1, -u * s),
        bot: (u) => 0.032 - 0.06 * bump(u, 0, 0.5),
        shape: (u, v) => 0.01 * bump(v, 0.32, 0.3) * bump(u, 0, 0.65) + 0.005 * bump(u, 0, 0.1) * sm(0.05, 0.3, v) + 0.003 * sm(0.88, 1, v),
      }),
      A, thigh, 0, -0.065, 0,
    );
    // hamstring plate
    add(
      plate({ len: 0.2, r0: 0.105, r1: 0.081, arc: 2.0, center: Math.PI, thick: 0.01, segU: 12, top: (u) => -0.025 * u * u, bot: (u) => 0.035 * u * u, shape: (u, v) => 0.007 * bump(v, 0.4, 0.35) * bump(u, 0, 0.6) }),
      A, thigh, 0, -0.11, 0,
    );
    add(G.cyl(0.101, 0.099, 0.018, 14), P, thigh, 0, -0.045, 0);
    add(G.rbox(0.03, 0.026, 0.024, 0.005), mat.steel, thigh, s * 0.07, -0.045, 0.072, 0, s * 0.75, 0);
    if (s < 0) {
      // sidearm holster on the right leg
      add(G.rbox(0.035, 0.16, 0.085, 0.012), P, thigh, s * 0.118, -0.205, 0.005);
      add(G.rbox(0.028, 0.05, 0.1, 0.01), mat.gunmetal, thigh, s * 0.122, -0.115, 0.012);
      add(G.rbox(0.03, 0.03, 0.03, 0.006), mat.steel, thigh, s * 0.122, -0.095, -0.03);
      add(G.rbox(0.04, 0.018, 0.09, 0.005), T, thigh, s * 0.118, -0.24, 0.005);
    } else {
      add(G.rbox(0.035, 0.09, 0.065, 0.012), P, thigh, s * 0.114, -0.21, 0.0);
      add(G.rbox(0.038, 0.02, 0.068, 0.005), T, thigh, s * 0.114, -0.175, 0.0);
    }
    const knee = bone(thigh, "knee", 0, -THIGH, 0);
    add(G.sph(0.068, 12, 8), U, knee, 0, 0, 0);
    // poleyn: domed cap with a centre keel, pivot discs either side
    add(
      plate({ len: 0.14, r0: 0.075, r1: 0.073, arc: 2.4, thick: 0.012, segU: 12, top: (u) => -0.032 * u * u, bot: (u) => 0.032 * u * u, shape: (u, v) => 0.021 * bump(u, 0, 0.55) * bump(v, 0.5, 0.38) + 0.006 * bump(u, 0, 0.12) }),
      A, knee, 0, 0.068, 0,
    );
    for (const k of [-1, 1]) {
      add(G.cyl(0.028, 0.028, 0.014, 12), T, knee, k * 0.068, 0, 0, 0, 0, HALF);
      add(G.cyl(0.011, 0.011, 0.02, 8), mat.steel, knee, k * 0.07, 0, 0, 0, 0, HALF);
    }
    add(G.cyl(0.066, 0.046, 0.34, 12), U, knee, 0, -0.19, 0);
    add(G.sph(0.062, 10, 8), U, knee, 0, -0.13, -0.024, 0, 0, 0, 0.95, 1.7, 0.9);
    // greave: peaked under the knee, a sharp shin crest, flared over the ankle
    add(
      plate({
        len: 0.285, r0: 0.079, r1: 0.064, arc: 3.5, thick: 0.013, segU: 22, segV: 12,
        top: (u) => 0.038 * bump(u, 0, 0.38) - 0.01,
        bot: (u) => -0.024 * bump(u, 0, 0.45) + 0.014 * u * u,
        shape: (u, v) => 0.012 * bump(u, 0, 0.12) * sm(0, 0.12, v) * (1 - 0.5 * v) + 0.007 * (1 - sm(0, 0.2, v)) + 0.005 * sm(0.8, 1, v) + 0.004 * bump(Math.abs(u), 0.7, 0.2) * bump(v, 0.3, 0.3),
      }),
      A, knee, 0, -0.07, 0,
    );
    // calf plate with an Achilles cut-out
    add(
      plate({ len: 0.21, r0: 0.089, r1: 0.065, arc: 2.5, center: Math.PI, thick: 0.011, segU: 14, top: (u) => -0.028 * u * u, bot: (u) => 0.06 * bump(u, 0, 0.45), shape: (u, v) => 0.013 * bump(v, 0.36, 0.3) * bump(u, 0, 0.7) }),
      A, knee, 0, -0.055, 0,
    );
    for (const k of [-1, 1]) add(G.rbox(0.012, 0.022, 0.04, 0.004), P, knee, k * 0.068, -0.15, -0.012);
    add(G.cyl(0.054, 0.06, 0.045, 12), T, knee, 0, -0.352, 0);
    const foot = bone(knee, "foot", 0, -SHIN, 0);
    add(G.sph(0.05, 10, 8), U, foot, 0, 0.0, 0);
    add(G.rbox(0.098, 0.07, 0.24, 0.03), T, foot, 0, -0.033, 0.05);
    add(G.sph(0.052, 14, 10), A, foot, 0, -0.04, 0.135, 0, 0, 0, 1.0, 0.64, 1.25);
    add(G.rbox(0.072, 0.018, 0.09, 0.008), A, foot, 0, 0.006, 0.065, 0.38);
    add(G.rbox(0.092, 0.06, 0.05, 0.02), A, foot, 0, -0.028, -0.064);
    for (const k of [-1, 1]) {
      add(G.cyl(0.024, 0.024, 0.012, 10), A, foot, k * 0.052, -0.004, -0.004, 0, 0, HALF);
      add(G.rbox(0.008, 0.016, 0.1, 0.003), P, foot, k * 0.05, -0.03, 0.06);
    }
    // sole: separate heel and forefoot blocks
    add(G.box(0.106, 0.02, 0.15), mat.rubber, foot, 0, -0.078, 0.098);
    add(G.box(0.1, 0.03, 0.07), mat.rubber, foot, 0, -0.073, -0.04);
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
function solveArm(arm: Arm, target: THREE.Vector3, pole: THREE.Vector3) {
  const s = arm.shoulder;
  const dir = v1.subVectors(target, s);
  let d = dir.length();
  dir.divideScalar(d || 1);
  d = Math.min(Math.max(d, 0.08), UPPER + LOWER - 0.004);
  const cosA = (UPPER * UPPER + d * d - LOWER * LOWER) / (2 * UPPER * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const perp = v2.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  const elbow = v3.copy(dir).multiplyScalar(UPPER * cosA).addScaledVector(perp, UPPER * sinA);
  arm.upper.quaternion.setFromUnitVectors(DOWN, v4.copy(elbow).normalize());
  const hand = v4.copy(dir).multiplyScalar(d).sub(elbow).normalize();
  q1.copy(arm.upper.quaternion).invert();
  hand.applyQuaternion(q1);
  arm.lower.quaternion.setFromUnitVectors(DOWN, hand);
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
    solveArm(rig.armR, v4.copy(rt), POLE_R);
    const lt = v1.copy(g.fore);
    if (mp > 0) lt.lerp(v2.copy(g.magRest).add(v3.set(0, -0.1 - mp * 0.16, 0)), Math.min(1, mp * 3));
    lt.applyQuaternion(gm.quaternion).add(gm.position);
    solveArm(rig.armL, v4.copy(lt), POLE_L);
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

function limb(parent: THREE.Object3D, name: string, x: number, y: number, z: number) {
  return bone(parent, name, x, y, z);
}

function buildHusk(m: Materials): Tpl {
  const S = m.shade;
  const Gl = m.shadeGlow;
  const group = new THREE.Group();
  const hips = limb(group, "hips", 0, 0.86, 0);
  add(G.rock(0.17, 2, 1, 0.22), S, hips, 0, 0, 0, 0, 0, 0, 1.1, 0.8, 0.9);
  const spine = limb(hips, "spine", 0, 0.08, 0);
  add(G.cap(0.085, 0.16, 8), S, spine, 0, 0.12, 0);
  add(G.rock(0.23, 4, 2, 0.24), S, spine, 0, 0.36, 0.01, 0, 0, 0, 1.02, 1.2, 0.84);
  // the wound the void pours out of
  add(G.sph(0.09, 10, 8), Gl, spine, 0.02, 0.36, 0.16, 0, 0, 0.3, 0.5, 1.5, 0.5).castShadow = false;
  for (let i = -2; i <= 2; i++) add(G.cap(0.014, 0.22, 4), S, spine, i * 0.05, 0.36, 0.185, 0, 0, 0.3 + i * 0.05);
  for (let i = 0; i < 5; i++) {
    add(G.cone(0.035, 0.26 + (i % 3) * 0.12, 5), S, spine, (i % 2 ? 0.05 : -0.05) * (i > 0 ? 1 : 0), 0.2 + i * 0.1, -0.2, -1.15 + i * 0.08, 0, 0);
  }
  for (const s of [-1, 1]) add(G.rock(0.11, 6 + s, 1, 0.3), S, spine, s * 0.23, 0.52, 0, 0, 0, 0);
  const head = limb(spine, "head", 0, 0.64, 0.07);
  add(G.rock(0.125, 8, 2, 0.14), S, head, 0, 0.08, 0.02, 0, 0, 0, 0.86, 1.0, 1.22);
  for (const s of [-1, 1]) {
    add(G.sph(0.024, 8, 6), Gl, head, s * 0.05, 0.09, 0.155, 0, 0, 0, 1.3, 0.7, 1).castShadow = false;
    add(G.cone(0.028, 0.2, 5), S, head, s * 0.08, 0.2, -0.06, -0.9, 0, s * -0.4);
  }
  const jaw = limb(head, "jaw", 0, 0.0, 0.02);
  add(G.rock(0.085, 9, 1, 0.2), S, jaw, 0, -0.03, 0.07, 0, 0, 0, 0.9, 0.42, 1.2);
  for (let i = -2; i <= 2; i++) add(G.cone(0.01, 0.045, 4), m.shadePlate, jaw, i * 0.025, 0.01, 0.15 - Math.abs(i) * 0.012);

  for (const s of [-1, 1]) {
    const n = s > 0 ? "aL" : "aR";
    const up = limb(spine, n, s * 0.26, 0.5, 0);
    add(G.cap(0.045, 0.3, 8), S, up, 0, -0.2, 0);
    const lo = limb(up, n + "2", 0, -0.4, 0);
    add(G.cap(0.038, 0.32, 8), S, lo, 0, -0.2, 0);
    add(G.cone(0.03, 0.26, 5), S, lo, s * 0.03, -0.06, -0.05, -2.5, 0, 0);
    add(G.rock(0.06, 12, 1, 0.25), S, lo, 0, -0.42, 0);
    for (let c = -1; c <= 1; c++) {
      add(G.cone(0.017, 0.26, 5), Gl, lo, c * 0.035, -0.56, 0.03, Math.PI - 0.25, 0, c * 0.2).castShadow = false;
    }
    const t = limb(hips, s > 0 ? "lL" : "lR", s * 0.12, -0.04, 0);
    add(G.cap(0.066, 0.28, 8), S, t, 0, -0.2, 0);
    const k = limb(t, (s > 0 ? "lL" : "lR") + "2", 0, -0.42, 0);
    add(G.cap(0.045, 0.3, 8), S, k, 0, -0.19, 0);
    add(G.cone(0.03, 0.16, 5), S, k, 0, 0.04, 0.06, 1.6, 0, 0);
    add(G.rock(0.075, 14, 1, 0.2), S, k, 0, -0.37, 0.07, 0, 0, 0, 0.9, 0.5, 1.9);
  }
  return { group: bakeBones(group) as THREE.Group, height: 1.72, headY: 1.38 };
}

function buildStalker(m: Materials): Tpl {
  const S = m.shade;
  const Gl = m.shadeGlow;
  const P = m.shadePlate;
  const group = new THREE.Group();
  const hips = limb(group, "hips", 0, 1.14, 0);
  add(G.rock(0.14, 3, 1, 0.2), S, hips, 0, 0, 0, 0, 0, 0, 1.1, 0.9, 0.9);
  const spine = limb(hips, "spine", 0, 0.06, 0);
  add(G.cap(0.085, 0.34, 8), S, spine, 0, 0.22, 0);
  add(G.rock(0.2, 5, 2, 0.2), S, spine, 0, 0.52, 0, 0, 0, 0, 1.0, 1.1, 0.8);
  add(G.rbox(0.26, 0.2, 0.05, 0.02), P, spine, 0, 0.54, 0.15, -0.1);
  // tattered mantle
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const len = 0.5 + (i % 3) * 0.16;
    const strip = add(G.box(0.12, len, 0.014), S, spine, Math.sin(a) * 0.2, 0.62 - len / 2, Math.cos(a) * 0.14 - 0.03);
    strip.rotation.set(Math.cos(a) * 0.22, a, 0);
  }
  for (const s of [-1, 1]) add(G.cone(0.07, 0.3, 5), P, spine, s * 0.25, 0.72, -0.02, 0, 0, s * -0.7);
  const head = limb(spine, "head", 0, 0.78, 0.04);
  add(G.rock(0.11, 7, 2, 0.12), S, head, 0, 0.08, 0, 0, 0, 0, 0.85, 1.15, 1.1);
  add(G.cone(0.1, 0.5, 6), P, head, 0, 0.3, -0.14, -0.75, 0, 0);
  add(G.sph(0.04, 10, 8), Gl, head, 0, 0.09, 0.115).castShadow = false;
  add(G.torus(0.05, 0.012, 5, 12), P, head, 0, 0.09, 0.11);
  limb(head, "jaw", 0, 0, 0);

  // left: thin claw arm
  const aL = limb(spine, "aL", 0.24, 0.62, 0);
  add(G.cap(0.036, 0.34, 8), S, aL, 0, -0.2, 0);
  const aL2 = limb(aL, "aL2", 0, -0.42, 0);
  add(G.cap(0.03, 0.36, 8), S, aL2, 0, -0.2, 0);
  for (let c = -1; c <= 1; c++) add(G.cone(0.014, 0.24, 5), Gl, aL2, c * 0.03, -0.5, 0.02, Math.PI - 0.2, 0, c * 0.22).castShadow = false;
  // right: crystal lance
  const aR = limb(spine, "aR", -0.24, 0.62, 0);
  add(G.cap(0.045, 0.26, 8), S, aR, 0, -0.17, 0);
  const aR2 = limb(aR, "aR2", 0, -0.36, 0);
  add(G.cyl(0.05, 0.075, 0.6, 6), P, aR2, 0, -0.3, 0);
  add(G.torus(0.075, 0.016, 5, 10), P, aR2, 0, -0.1, 0, Math.PI / 2);
  add(G.torus(0.062, 0.014, 5, 10), P, aR2, 0, -0.42, 0, Math.PI / 2);
  add(G.sph(0.045, 10, 8), Gl, aR2, 0, -0.62, 0).castShadow = false;
  for (let c = 0; c < 3; c++) {
    const a = (c / 3) * Math.PI * 2;
    add(G.cone(0.018, 0.3, 4), Gl, aR2, Math.cos(a) * 0.05, -0.72, Math.sin(a) * 0.05, Math.PI, 0, 0).castShadow = false;
  }
  for (const s of [-1, 1]) {
    const n = s > 0 ? "lL" : "lR";
    const t = limb(hips, n, s * 0.1, -0.04, 0);
    add(G.cap(0.055, 0.36, 8), S, t, 0, -0.25, 0);
    const k = limb(t, n + "2", 0, -0.54, 0);
    add(G.cap(0.036, 0.4, 8), S, k, 0, -0.26, 0);
    add(G.cone(0.03, 0.2, 5), P, k, 0, 0.03, 0.06, 1.5, 0, 0);
    add(G.rock(0.065, 15, 1, 0.2), S, k, 0, -0.52, 0.08, 0, 0, 0, 0.8, 0.5, 2.1);
  }
  return { group: bakeBones(group) as THREE.Group, height: 2.2, headY: 1.86 };
}

function buildBrute(m: Materials): Tpl {
  const S = m.shade;
  const Gl = m.shadeGlow;
  const P = m.shadePlate;
  const group = new THREE.Group();
  const hips = limb(group, "hips", 0, 0.98, 0);
  add(G.rock(0.34, 3, 1, 0.2), S, hips, 0, 0.02, 0, 0, 0, 0, 1.2, 0.8, 1.0);
  const spine = limb(hips, "spine", 0, 0.12, 0);
  add(G.rock(0.56, 5, 2, 0.2), S, spine, 0, 0.5, 0, 0, 0, 0, 1.25, 1.0, 0.95);
  // furnace behind a ribcage grill
  add(G.sph(0.24, 14, 10), Gl, spine, 0, 0.42, 0.37, 0, 0, 0, 1, 1.1, 0.45).castShadow = false;
  for (let i = -2; i <= 2; i++) add(G.cap(0.028, 0.44, 5), P, spine, i * 0.09, 0.42, 0.5 - Math.abs(i) * 0.03, 0.05, 0, i * 0.07);
  // carapace
  for (const s of [-1, 1]) {
    add(G.rock(0.34, 7 + s, 1, 0.3, false), P, spine, s * 0.62, 0.86, 0, 0, 0, s * -0.35, 1.2, 0.72, 1.25);
    add(G.cone(0.09, 0.42, 5), P, spine, s * 0.72, 1.14, -0.05, 0, 0, s * -0.5);
    add(G.cone(0.06, 0.3, 5), P, spine, s * 0.5, 1.16, -0.1, -0.2, 0, s * -0.3);
  }
  for (let i = 0; i < 4; i++) add(G.rock(0.24 - i * 0.03, 11 + i, 1, 0.3, false), P, spine, 0, 0.95 - i * 0.25, -0.44 + i * 0.03, 0, 0, 0, 1.4, 0.7, 0.7);
  const head = limb(spine, "head", 0, 0.98, 0.3);
  add(G.rock(0.19, 9, 2, 0.16), S, head, 0, 0.06, 0, 0, 0, 0, 1.0, 0.9, 1.1);
  add(G.rbox(0.3, 0.1, 0.22, 0.04), P, head, 0, 0.18, 0.02, 0.2);
  for (const s of [-1, 1]) {
    add(G.sph(0.03, 8, 6), Gl, head, s * 0.07, 0.07, 0.185).castShadow = false;
    add(G.cone(0.035, 0.18, 5), P, head, s * 0.11, -0.06, 0.17, 2.6, 0, s * 0.2);
  }
  const jaw = limb(head, "jaw", 0, -0.04, 0.02);
  add(G.rock(0.13, 10, 1, 0.2), S, jaw, 0, -0.04, 0.08, 0, 0, 0, 1.0, 0.4, 1.1);

  for (const s of [-1, 1]) {
    const n = s > 0 ? "aL" : "aR";
    const up = limb(spine, n, s * 0.7, 0.72, 0.04);
    add(G.cap(0.14, 0.3, 8), S, up, 0, -0.26, 0);
    const lo = limb(up, n + "2", 0, -0.56, 0);
    add(G.cap(0.17, 0.36, 8), S, lo, 0, -0.26, 0);
    add(G.rock(0.22, 16, 1, 0.26, false), P, lo, s * 0.04, -0.2, 0.02, 0, 0, 0, 1, 1.4, 1);
    add(G.rock(0.26, 17, 1, 0.24), S, lo, 0, -0.62, 0.02);
    for (let c = -1; c <= 1; c++) add(G.cone(0.05, 0.2, 5), Gl, lo, c * 0.12, -0.78, 0.1, Math.PI - 0.5, 0, 0).castShadow = false;
    const t = limb(hips, s > 0 ? "lL" : "lR", s * 0.26, -0.1, 0);
    add(G.cap(0.16, 0.2, 8), S, t, 0, -0.2, 0);
    add(G.rock(0.2, 18, 1, 0.26, false), P, t, s * 0.04, -0.16, 0.06);
    const k = limb(t, (s > 0 ? "lL" : "lR") + "2", 0, -0.42, 0);
    add(G.cap(0.13, 0.2, 8), S, k, 0, -0.2, 0);
    add(G.rock(0.19, 19, 1, 0.2), S, k, 0, -0.39, 0.08, 0, 0, 0, 1.0, 0.45, 1.5);
  }
  return { group: bakeBones(group) as THREE.Group, height: 2.45, headY: 1.95 };
}

function buildHarbinger(m: Materials): Tpl {
  const S = m.shade;
  const Gl = m.shadeGlow;
  const P = m.shadePlate;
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
    14,
  );
  add(robe, S, hips, 0, 0, 0, 0, 0, 0, 1, 1, 0.8);
  // trailing tendrils
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const t0 = limb(hips, `t${i}`, Math.cos(a) * 0.4, -0.7, Math.sin(a) * 0.3);
    add(G.cap(0.05, 0.5, 6), S, t0, 0, -0.3, 0);
    const t1 = limb(t0, `t${i}b`, 0, -0.6, 0);
    add(G.cap(0.035, 0.5, 6), S, t1, 0, -0.3, 0);
    add(G.cone(0.03, 0.4, 5), Gl, t1, 0, -0.75, 0, Math.PI, 0, 0).castShadow = false;
  }
  const spine = limb(hips, "spine", 0, 1.0, 0);
  add(G.rock(0.62, 5, 2, 0.2), S, spine, 0, 0.6, -0.05, 0, 0, 0, 1.25, 1.25, 0.78);
  // open ribcage around the core
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const rib = add(G.torus(0.42, 0.035, 5, 10, Math.PI * 0.62), P, spine, s * 0.05, 0.3 + i * 0.19, 0.12);
      rib.rotation.set(Math.PI / 2 - 0.2, 0, s > 0 ? -0.35 : Math.PI + 0.35 - Math.PI * 0.62);
    }
    add(G.rock(0.34, 7 + s, 1, 0.3, false), P, spine, s * 0.78, 1.16, -0.05, 0, 0, s * -0.3, 1.2, 0.7, 1.1);
    for (let i = 0; i < 3; i++) {
      add(G.cone(0.08 - i * 0.012, 1.2 - i * 0.22, 5), P, spine, s * (0.62 + i * 0.22), 1.66 - i * 0.14, -0.22, -0.35, 0, s * (-0.35 - i * 0.32));
    }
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
  add(G.sph(0.27, 14, 12), P, head, 0, 0.2, 0, 0, 0, 0, 0.8, 1.35, 0.92);
  add(G.cone(0.2, 0.5, 6), P, head, 0, -0.18, 0.06, Math.PI, 0, 0);
  for (let i = 0; i < 3; i++) add(G.box(0.2 - i * 0.04, 0.026, 0.03), Gl, head, 0, 0.3 - i * 0.1, 0.235 - i * 0.012).castShadow = false;
  for (let i = 0; i < 7; i++) {
    const a = ((i - 3) / 3) * 1.25;
    add(G.cone(0.05, 0.6 + (3 - Math.abs(i - 3)) * 0.16, 5), P, head, Math.sin(a) * 0.24, 0.62 + Math.cos(a) * 0.14, -0.06, -0.25, 0, -a * 0.7);
  }
  const halo = limb(head, "halo", 0, 0.42, -0.26);
  add(G.torus(0.7, 0.018, 5, 40), m.voidCore, halo).castShadow = false;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    add(G.cone(0.025, 0.24, 4), m.voidCore, halo, Math.cos(a) * 0.82, Math.sin(a) * 0.82, 0, 0, 0, a - Math.PI / 2).castShadow = false;
  }
  limb(head, "jaw", 0, 0, 0);

  const arm = (n: string, x: number, y: number, z: number, sc: number) => {
    const up = limb(spine, n, x, y, z);
    add(G.cap(0.09 * sc, 0.66 * sc, 8), S, up, 0, -0.42 * sc, 0);
    add(G.rock(0.15 * sc, 21, 1, 0.3, false), P, up, 0, -0.1 * sc, 0);
    const lo = limb(up, n + "2", 0, -0.86 * sc, 0);
    add(G.cap(0.065 * sc, 0.7 * sc, 8), S, lo, 0, -0.42 * sc, 0);
    add(G.rock(0.11 * sc, 22, 1, 0.25), S, lo, 0, -0.88 * sc, 0);
    for (let c = -2; c <= 1; c++) {
      add(G.cone(0.028 * sc, 0.5 * sc, 5), Gl, lo, (c + 0.5) * 0.07 * sc, -1.18 * sc, 0.03, Math.PI - 0.2, 0, (c + 0.5) * 0.16).castShadow = false;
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
  const skin = m.shade.clone();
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
