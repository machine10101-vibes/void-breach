import * as THREE from "three";
import { G, add, bakeBones, bone, flat } from "./build";
import type { Materials } from "./materials";
import { makeLabel } from "./textures";
import type { WeaponId } from "./types";

export type GunModel = {
  group: THREE.Group;
  /** Local-space anchors (gun points down +z). */
  muzzle: THREE.Vector3;
  grip: THREE.Vector3;
  /** Bottom-centre of what the support hand cups, or the centre of an upright it wraps when `foreSide`. */
  fore: THREE.Vector3;
  foreSide?: boolean;
  eject: THREE.Vector3;
  mag: THREE.Object3D;
  magRest: THREE.Vector3;
};

type P2 = [number, number];
const HP = Math.PI / 2;
const profiles = new Map<string, THREE.BufferGeometry>();

/**
 * A part cut from plate: its side profile ([z, y] points, gun pointing +z)
 * extruded to a width, with chamfered edges and optional lightening cuts.
 */
function prof(key: string, pts: P2[], width: number, bevel = 0.003, holes: P2[][] = []) {
  let g = profiles.get(key);
  if (g) return g;
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
  const depth = Math.max(0.001, width - bevel * 2);
  g = new THREE.ExtrudeGeometry(shape, { depth, steps: 1, curveSegments: 4, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-HP);
  // extrusion UVs are in metres: tile the finish about every 14 cm
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 7, uv.getY(i) * 7);
  profiles.set(key, g);
  return g;
}

/** Roll-marks struck into the side of a receiver. `x` is the face it sits on; its sign picks the side. */
function rollmark(g: THREE.Object3D, text: string, x: number, y: number, z: number, w: number, h: number) {
  const px = 512;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({
      map: makeLabel(text, "#c4c8cf", null, px, Math.max(16, Math.round((px * h) / w))),
      transparent: true,
      opacity: 0.62,
      roughness: 0.4,
      metalness: 0.6,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  m.position.set(x + Math.sign(x) * 0.0006, y, z);
  m.rotation.y = Math.sign(x) * HP;
  m.userData.keep = true;
  m.castShadow = false;
  g.add(m);
}

/** Round part lying along the barrel axis, front radius first. */
function tube(g: THREE.Object3D, mat: THREE.Material, rFront: number, rBack: number, z0: number, z1: number, y: number, x = 0, seg = 12, faceted = false) {
  const geo = G.cyl(rFront, rBack, z1 - z0, seg);
  return add(faceted ? flat(geo) : geo, mat, g, x, y, (z0 + z1) / 2, HP);
}

/** Cross pin / button through or on the side of the gun. */
function pin(g: THREE.Object3D, mat: THREE.Material, y: number, z: number, r: number, len: number, x = 0) {
  return add(G.cyl(r, r, len, 8), mat, g, x, y, z, 0, 0, HP);
}

/** Accessory rail: a dovetail base with evenly cut recoil slots. */
function rail(g: THREE.Object3D, mat: THREE.Material, z0: number, z1: number, y: number, w = 0.021) {
  add(G.box(w * 0.78, 0.006, z1 - z0), mat, g, 0, y, (z0 + z1) / 2);
  const n = Math.floor((z1 - z0) / 0.0104);
  for (let i = 0; i < n; i++) add(G.box(w, 0.0052, 0.0056), mat, g, 0, y + 0.0054, z0 + 0.0052 + i * 0.0104);
}

/** Vent holes drilled around a shroud whose axis runs along z. */
function vents(g: THREE.Object3D, mat: THREE.Material, angles: number[], r: number, y: number, z0: number, step: number, n: number, hole: number) {
  for (const a of angles) {
    for (let i = 0; i < n; i++) add(G.cyl(hole, hole, 0.002, 8), mat, g, Math.sin(a) * r, y + Math.cos(a) * r, z0 + i * step, 0, 0, -a);
  }
}

function trigger(g: THREE.Object3D, mat: THREE.Material, z: number, y: number) {
  add(prof("trigger", [[-0.006, 0], [0.004, 0], [0, -0.02], [0.006, -0.036], [0, -0.038], [-0.009, -0.021]], 0.007, 0.001), mat, g, 0, y, z);
}

function glow(m: THREE.Mesh) {
  m.castShadow = false;
  return m;
}

/** Gas-operated carbine: free-float handguard, holographic sight, collapsible stock. */
function rifle(mat: Materials): GunModel {
  const g = new THREE.Group();
  const MS = mat.gunSteel;
  const PO = mat.gunPolymer;
  const D = mat.gunDark;
  const ST = mat.steel;
  const BY = 0.024;
  // upper and lower receivers
  add(prof("ar-up", [[-0.19, 0], [0.17, 0], [0.17, 0.05], [0.16, 0.054], [-0.16, 0.054], [-0.19, 0.04]], 0.05, 0.004), MS, g);
  add(prof("ar-lo", [[-0.19, 0.002], [0.165, 0.002], [0.16, -0.066], [0.05, -0.08], [0.04, -0.036], [-0.045, -0.036], [-0.06, -0.046], [-0.13, -0.046], [-0.19, -0.028]], 0.046, 0.004), MS, g);
  add(G.box(0.051, 0.002, 0.34), D, g, 0, 0.001, -0.01);
  rail(g, MS, -0.15, 0.47, 0.057);
  rollmark(g, "VANGUARD ARX-7", 0.025, 0.04, 0.11, 0.07, 0.01);
  rollmark(g, "CAL 5.56  SN 07-4471", 0.025, 0.027, 0.11, 0.07, 0.007);
  rollmark(g, "ARX-7", -0.025, 0.04, -0.09, 0.034, 0.01);
  rollmark(g, "SAFE  SEMI  AUTO", -0.023, -0.014, -0.1, 0.05, 0.006);
  // right side: ejection port with the bolt carrier showing, open dust cover, brass deflector
  add(G.box(0.002, 0.022, 0.075), D, g, -0.0255, 0.03, 0.05);
  add(G.box(0.002, 0.015, 0.052), ST, g, -0.0262, 0.031, 0.042);
  for (let i = 0; i < 4; i++) add(G.box(0.0024, 0.015, 0.003), D, g, -0.0263, 0.031, 0.024 + i * 0.008);
  add(G.box(0.003, 0.022, 0.075), MS, g, -0.031, 0.01, 0.05, 0, 0, -0.5);
  add(G.box(0.012, 0.016, 0.014), MS, g, -0.027, 0.03, -0.002, 0, 0.5, 0);
  tube(g, MS, 0.0075, 0.0075, -0.165, -0.135, 0.03, -0.029, 8);
  tube(g, ST, 0.009, 0.009, -0.172, -0.165, 0.03, -0.029, 8);
  pin(g, PO, -0.022, 0.02, 0.006, 0.004, -0.0245);
  // left side: selector, bolt release
  pin(g, ST, -0.014, -0.075, 0.007, 0.004, 0.0245);
  add(G.box(0.003, 0.005, 0.02), ST, g, 0.027, -0.014, -0.065);
  add(G.box(0.003, 0.022, 0.011), MS, g, 0.0245, -0.01, 0.034);
  add(G.box(0.004, 0.012, 0.014), MS, g, 0.0262, 0.0, 0.034);
  // pins and the charging handle
  pin(g, ST, -0.012, -0.165, 0.0042, 0.05);
  pin(g, ST, -0.014, 0.145, 0.0042, 0.05);
  pin(g, ST, -0.02, -0.02, 0.0026, 0.048);
  pin(g, ST, -0.012, -0.04, 0.0026, 0.048);
  add(G.box(0.054, 0.008, 0.02), MS, g, 0, 0.044, -0.198);
  add(G.box(0.012, 0.01, 0.026), MS, g, 0.024, 0.044, -0.2);
  // grip, trigger guard, trigger
  add(prof("ar-grip", [[-0.055, -0.04], [-0.105, -0.04], [-0.125, -0.07], [-0.155, -0.165], [-0.11, -0.175], [-0.085, -0.1], [-0.06, -0.06]], 0.034, 0.006), PO, g);
  add(G.box(0.036, 0.004, 0.05), D, g, 0, -0.176, -0.133, 0.2);
  add(prof("ar-guard", [[-0.06, -0.04], [0.042, -0.04], [0.042, -0.092], [-0.05, -0.098], [-0.06, -0.09]], 0.012, 0.0015, [[[-0.052, -0.046], [0.034, -0.046], [0.034, -0.086], [-0.048, -0.09]]]), MS, g);
  trigger(g, ST, -0.012, -0.045);
  // free-float handguard: octagonal, slotted for accessories
  add(flat(G.cyl(0.033, 0.033, 0.3, 8)), MS, g, 0, BY, 0.32, HP, Math.PI / 8, 0);
  add(flat(G.cyl(0.0345, 0.0345, 0.01, 8)), ST, g, 0, BY, 0.469, HP, Math.PI / 8, 0);
  tube(g, ST, 0.0355, 0.0355, 0.17, 0.186, BY, 0, 12, true);
  for (let i = 0; i < 6; i++) {
    const z = 0.205 + i * 0.045;
    for (const s of [-1, 1]) {
      add(G.box(0.002, 0.008, 0.03), D, g, s * 0.0312, BY, z);
      add(G.box(0.002, 0.008, 0.03), D, g, s * 0.0222, BY + 0.0222, z, 0, 0, s * (Math.PI / 4));
      add(G.box(0.002, 0.008, 0.03), D, g, s * 0.0222, BY - 0.0222, z, 0, 0, s * (-Math.PI / 4));
    }
    add(G.box(0.008, 0.002, 0.03), D, g, 0, BY - 0.0312, z);
  }
  for (const s of [-1, 1]) glow(add(G.box(0.002, 0.0035, 0.2), mat.ember, g, s * 0.0313, BY + 0.0085, 0.32));
  // barrel: stepped profile with a gas block, three-port muzzle brake
  add(G.lathe("ar-barrel", [[0.011, 0], [0.011, 0.31], [0.0165, 0.312], [0.0165, 0.345], [0.0095, 0.347], [0.0095, 0.5], [0.0118, 0.502], [0.0118, 0.52]], 12), ST, g, 0, BY, 0.17, HP);
  add(G.box(0.016, 0.016, 0.03), MS, g, 0, BY + 0.016, 0.499);
  tube(g, ST, 0.004, 0.004, 0.46, 0.5, BY + 0.024, 0, 6);
  add(G.lathe("ar-brake", [[0.0118, 0], [0.016, 0.004], [0.016, 0.062], [0.0128, 0.068]], 10), MS, g, 0, BY, 0.69, HP);
  for (let i = 0; i < 3; i++) add(G.box(0.034, 0.008, 0.009), D, g, 0, BY, 0.706 + i * 0.016);
  tube(g, D, 0.0075, 0.0075, 0.757, 0.7595, BY, 0, 10);
  // collapsible stock on its buffer tube
  tube(g, MS, 0.0155, 0.0155, -0.41, -0.19, 0.026, 0, 12);
  tube(g, ST, 0.021, 0.021, -0.208, -0.196, 0.026, 0, 12, true);
  add(G.box(0.03, 0.05, 0.006), MS, g, 0, 0.012, -0.193);
  add(
    prof("ar-stock", [[-0.25, 0.05], [-0.44, 0.05], [-0.455, 0.035], [-0.455, -0.085], [-0.435, -0.095], [-0.38, -0.055], [-0.3, -0.012], [-0.25, 0]], 0.042, 0.005, [[[-0.425, -0.06], [-0.425, -0.005], [-0.345, -0.005]]]),
    PO, g,
  );
  add(G.rbox(0.044, 0.142, 0.014, 0.004), mat.rubber, g, 0, -0.022, -0.463);
  for (let i = 0; i < 6; i++) add(G.box(0.046, 0.004, 0.016), D, g, 0, 0.03 - i * 0.022, -0.463);
  add(G.box(0.02, 0.008, 0.05), MS, g, 0, -0.008, -0.285, 0.15);
  add(G.torus(0.009, 0.0022, 4, 8), ST, g, 0.023, 0.005, -0.435, 0, HP, 0);
  // holographic sight: hooded window with a lit reticle
  add(G.rbox(0.03, 0.014, 0.075, 0.003), MS, g, 0, 0.07, 0.01);
  for (const s of [-1, 1]) add(G.box(0.004, 0.042, 0.056), MS, g, s * 0.019, 0.096, 0.012);
  add(G.box(0.042, 0.004, 0.056), MS, g, 0, 0.118, 0.012);
  add(G.box(0.034, 0.036, 0.0015), mat.glass, g, 0, 0.097, 0.036);
  add(G.box(0.034, 0.036, 0.0015), mat.glass, g, 0, 0.097, -0.012);
  glow(add(G.torus(0.0045, 0.0009, 4, 12), mat.ember, g, 0, 0.097, 0.0372));
  glow(add(G.box(0.0014, 0.0014, 0.001), mat.ember, g, 0, 0.097, 0.0372));
  pin(g, ST, 0.086, 0.0, 0.007, 0.008, -0.025);
  tube(g, ST, 0.006, 0.006, 0.045, 0.053, 0.075, 0.008, 8);
  // folded back-up sights, laser, light, angled foregrip
  for (const z of [-0.128, 0.446]) {
    add(G.rbox(0.02, 0.01, 0.034, 0.002), MS, g, 0, 0.068, z);
    add(G.box(0.012, 0.004, 0.026), ST, g, 0, 0.075, z);
  }
  add(G.rbox(0.022, 0.016, 0.046, 0.003), PO, g, 0, 0.073, 0.37);
  glow(add(G.box(0.006, 0.006, 0.001), mat.ember, g, 0.004, 0.074, 0.3935));
  add(G.box(0.012, 0.014, 0.03), MS, g, 0.037, BY, 0.4);
  tube(g, MS, 0.012, 0.012, 0.365, 0.43, BY, 0.048, 10);
  tube(g, ST, 0.0155, 0.0135, 0.43, 0.446, BY, 0.048, 10);
  tube(g, mat.glass, 0.012, 0.012, 0.446, 0.4475, BY, 0.048, 10);
  tube(g, mat.rubber, 0.01, 0.01, 0.358, 0.365, BY, 0.048, 8);
  add(prof("ar-fore", [[0.25, -0.006], [0.345, -0.006], [0.33, -0.05], [0.305, -0.098], [0.278, -0.098], [0.272, -0.05]], 0.03, 0.006), PO, g);
  const mag = bone(g, "mag", 0, -0.05, 0.1);
  add(prof("ar-mag", [[-0.03, 0.02], [0.03, 0.02], [0.034, -0.06], [0.045, -0.12], [0.058, -0.165], [-0.004, -0.18], [-0.015, -0.13], [-0.026, -0.06]], 0.024, 0.003), MS, mag);
  for (let i = 0; i < 3; i++) add(G.box(0.026, 0.003, 0.052), D, mag, 0, -0.07 - i * 0.03, 0.006 + i * 0.009, -0.18);
  add(G.rbox(0.03, 0.012, 0.072, 0.003), PO, mag, 0, -0.177, 0.028, -0.237);
  bakeBones(g);
  return {
    group: g,
    muzzle: new THREE.Vector3(0, BY, 0.775),
    grip: new THREE.Vector3(0, -0.105, -0.105),
    fore: new THREE.Vector3(0, BY - 0.034, 0.212),
    eject: new THREE.Vector3(-0.04, 0.03, 0.05),
    mag,
    magRest: mag.position.clone(),
  };
}

/** Pump-action shotgun: walnut furniture, vented rib, perforated heat shield, shell saddle. */
function shotgun(mat: Materials): GunModel {
  const g = new THREE.Group();
  const MS = mat.gunSteel;
  const PO = mat.gunPolymer;
  const W = mat.gunWood;
  const D = mat.gunDark;
  const ST = mat.steel;
  const BY = 0.024;
  add(prof("sg-rc", [[-0.17, 0.03], [-0.15, 0.05], [0.15, 0.05], [0.15, -0.045], [0.02, -0.05], [-0.07, -0.05], [-0.11, -0.03], [-0.17, -0.012]], 0.05, 0.005), MS, g);
  rollmark(g, "SPARTAN 12G", 0.025, 0.03, -0.085, 0.06, 0.011);
  rollmark(g, "12 GA  76 MM  SN 12-0933", 0.025, 0.016, -0.085, 0.07, 0.007);
  rollmark(g, "SPARTAN 12G", -0.025, -0.03, -0.02, 0.06, 0.011);
  // barrel over the magazine tube, tied together by a clamp
  add(G.lathe("sg-barrel", [[0.0185, 0], [0.0185, 0.55], [0.021, 0.552], [0.021, 0.575]], 14), MS, g, 0, BY, 0.15, HP);
  tube(g, D, 0.0155, 0.0155, 0.7252, 0.727, BY, 0, 12);
  tube(g, MS, 0.017, 0.017, 0.15, 0.62, -0.02, 0, 12);
  tube(g, ST, 0.0195, 0.0195, 0.618, 0.648, -0.02, 0, 12, true);
  add(G.rbox(0.016, 0.074, 0.018, 0.004), MS, g, 0, 0.002, 0.585);
  pin(g, ST, 0.002, 0.585, 0.004, 0.02);
  // vented sighting rib, bead, ghost-ring rear sight
  add(G.box(0.008, 0.003, 0.52), MS, g, 0, BY + 0.0285, 0.44);
  for (let i = 0; i < 9; i++) add(G.box(0.004, 0.009, 0.01), MS, g, 0, BY + 0.0225, 0.19 + i * 0.062);
  glow(add(G.sph(0.0045, 6, 5), mat.ember, g, 0, BY + 0.034, 0.69));
  add(G.rbox(0.024, 0.012, 0.032, 0.003), MS, g, 0, 0.056, -0.1);
  add(G.torus(0.008, 0.0022, 5, 10), ST, g, 0, 0.071, -0.1);
  for (const s of [-1, 1]) add(G.box(0.003, 0.02, 0.02), MS, g, s * 0.012, 0.068, -0.1);
  // perforated heat shield
  add(G.cyl(0.0265, 0.0265, 0.28, 12, true), MS, g, 0, BY + 0.003, 0.33, HP);
  vents(g, D, [-1.25, -0.42, 0.42, 1.25], 0.0268, BY + 0.003, 0.212, 0.034, 8, 0.0048);
  // pump: ribbed forend on steel action bars
  add(prof("sg-pump", [[0.2, 0], [0.4, 0], [0.405, -0.02], [0.4, -0.058], [0.21, -0.058], [0.195, -0.04]], 0.056, 0.008), W, g);
  for (let i = 0; i < 7; i++) add(G.box(0.0575, 0.032, 0.004), D, g, 0, -0.032, 0.228 + i * 0.026);
  for (const s of [-1, 1]) add(G.box(0.003, 0.008, 0.08), ST, g, s * 0.0245, -0.012, 0.17);
  // one-piece walnut stock with a pistol grip, spacer and recoil pad
  add(
    prof("sg-stock", [[-0.15, 0.035], [-0.24, 0.03], [-0.42, 0.012], [-0.42, -0.11], [-0.39, -0.115], [-0.25, -0.06], [-0.19, -0.06], [-0.165, -0.1], [-0.15, -0.165], [-0.105, -0.17], [-0.09, -0.11], [-0.075, -0.05], [-0.15, -0.03]], 0.042, 0.009),
    W, g,
  );
  for (const s of [-1, 1]) add(G.box(0.002, 0.058, 0.03), D, g, s * 0.0213, -0.118, -0.128, 0.28);
  add(G.box(0.043, 0.124, 0.004), D, g, 0, -0.049, -0.422);
  add(G.rbox(0.044, 0.126, 0.02, 0.006), mat.rubber, g, 0, -0.049, -0.434);
  add(G.box(0.04, 0.006, 0.05), ST, g, 0, -0.171, -0.127, 0.1);
  // trigger group
  add(prof("sg-guard", [[-0.075, -0.046], [0.02, -0.046], [0.02, -0.088], [-0.065, -0.094]], 0.01, 0.0015, [[[-0.066, -0.053], [0.013, -0.053], [0.013, -0.081], [-0.058, -0.086]]]), MS, g);
  trigger(g, ST, -0.02, -0.05);
  pin(g, ST, -0.04, 0.004, 0.0045, 0.054);
  pin(g, ST, -0.018, 0.07, 0.0034, 0.052);
  pin(g, ST, -0.018, -0.04, 0.0034, 0.052);
  // ejection port with the bolt showing, loading port underneath
  add(G.box(0.002, 0.024, 0.085), D, g, -0.0255, 0.026, 0.03);
  add(G.box(0.002, 0.017, 0.055), ST, g, -0.0262, 0.026, 0.018);
  add(G.box(0.032, 0.002, 0.095), D, g, 0, -0.048, 0.085);
  // shell saddle on the left of the receiver
  add(G.box(0.006, 0.042, 0.175), PO, g, 0.028, 0.012, 0);
  add(G.box(0.014, 0.012, 0.17), PO, g, 0.037, 0.014, 0);
  for (let i = 0; i < 5; i++) {
    const z = -0.066 + i * 0.033;
    add(G.cyl(0.0105, 0.0105, 0.04, 10), mat.hazardRed, g, 0.04, 0.02, z);
    add(G.cyl(0.0098, 0.0105, 0.004, 10), D, g, 0.04, 0.042, z);
    add(G.cyl(0.0108, 0.0108, 0.014, 10), mat.brass, g, 0.04, -0.007, z);
    add(G.cyl(0.0118, 0.0118, 0.003, 10), mat.brass, g, 0.04, -0.0155, z);
  }
  // sling swivels
  add(G.torus(0.009, 0.0022, 4, 8), ST, g, 0, -0.122, -0.36, 0, HP, 0);
  add(G.torus(0.009, 0.0022, 4, 8), ST, g, 0, -0.046, 0.633, 0, HP, 0);
  // the shell being fed during a reload
  const mag = bone(g, "mag", 0, -0.04, 0.06);
  add(G.cyl(0.0105, 0.0105, 0.04, 10), mat.hazardRed, mag, 0, 0.014, 0.012, HP);
  add(G.cyl(0.0108, 0.0108, 0.014, 10), mat.brass, mag, 0, 0.014, -0.015, HP);
  bakeBones(g);
  return {
    group: g,
    muzzle: new THREE.Vector3(0, BY, 0.74),
    grip: new THREE.Vector3(0, -0.105, -0.125),
    fore: new THREE.Vector3(0, -0.06, 0.28),
    eject: new THREE.Vector3(-0.04, 0.026, 0.03),
    mag,
    magRest: mag.position.clone(),
  };
}

/** Compact SMG: vented barrel shroud, skeleton stock, reflex sight, stick magazine. */
function smg(mat: Materials): GunModel {
  const g = new THREE.Group();
  const MS = mat.gunSteel;
  const PO = mat.gunPolymer;
  const D = mat.gunDark;
  const ST = mat.steel;
  const BY = 0.018;
  add(prof("smg-up", [[-0.17, 0.002], [-0.17, 0.04], [-0.155, 0.05], [0.2, 0.05], [0.2, -0.014], [-0.15, -0.014]], 0.046, 0.004), MS, g);
  rollmark(g, "CINDER SMG-9", 0.023, 0.04, -0.105, 0.06, 0.009);
  rollmark(g, "9 MM  SN 09-2278", 0.023, 0.028, -0.105, 0.055, 0.006);
  rollmark(g, "CINDER SMG-9", -0.023, 0.04, -0.105, 0.06, 0.009);
  add(
    prof("smg-lo", [[-0.13, -0.012], [0.135, -0.012], [0.135, -0.078], [0.05, -0.078], [0.045, -0.046], [-0.035, -0.046], [-0.05, -0.075], [-0.06, -0.165], [-0.105, -0.16], [-0.1, -0.09], [-0.115, -0.045], [-0.13, -0.03]], 0.04, 0.005),
    PO, g,
  );
  rail(g, MS, -0.13, 0.19, 0.053);
  add(prof("smg-guard", [[-0.05, -0.04], [0.05, -0.04], [0.05, -0.088], [-0.052, -0.093]], 0.01, 0.0015, [[[-0.04, -0.05], [0.042, -0.05], [0.042, -0.08], [-0.04, -0.084]]]), MS, g);
  trigger(g, ST, -0.008, -0.048);
  // vented shroud, barrel and slotted compensator
  tube(g, MS, 0.024, 0.024, 0.2, 0.36, BY, 0, 12);
  vents(g, D, [-2.2, -1.1, 0, 1.1, 2.2], 0.0243, BY, 0.225, 0.036, 4, 0.0058);
  tube(g, ST, 0.026, 0.026, 0.356, 0.366, BY, 0, 12, true);
  tube(g, ST, 0.0105, 0.0105, 0.36, 0.41, BY, 0, 10);
  tube(g, MS, 0.0145, 0.0145, 0.405, 0.442, BY, 0, 8, true);
  for (let i = 0; i < 2; i++) add(G.box(0.008, 0.006, 0.008), D, g, 0, BY + 0.0125, 0.416 + i * 0.014);
  tube(g, D, 0.007, 0.007, 0.4422, 0.444, BY, 0, 10);
  // left: charging handle in its slot, selector. right: ejection port
  add(G.box(0.002, 0.007, 0.13), D, g, 0.0235, 0.032, 0.1);
  pin(g, ST, 0.032, 0.14, 0.007, 0.02, 0.032);
  pin(g, ST, -0.03, -0.085, 0.006, 0.004, 0.0215);
  add(G.box(0.003, 0.004, 0.016), ST, g, 0.0235, -0.03, -0.076);
  add(G.box(0.002, 0.02, 0.062), D, g, -0.0235, 0.026, 0.04);
  add(G.box(0.002, 0.014, 0.042), ST, g, -0.0242, 0.026, 0.032);
  pin(g, PO, -0.03, 0.04, 0.006, 0.004, -0.0215);
  pin(g, ST, -0.004, -0.14, 0.004, 0.048);
  pin(g, ST, -0.004, 0.17, 0.004, 0.048);
  for (const s of [-1, 1]) glow(add(G.box(0.002, 0.004, 0.14), mat.neon, g, s * 0.0236, 0.006, 0.07));
  add(G.box(0.042, 0.004, 0.046), D, g, 0, -0.166, -0.082, 0.1);
  // folding skeleton stock on a hinge
  add(G.cyl(0.008, 0.008, 0.044, 8), ST, g, 0, 0.018, -0.174);
  add(
    prof("smg-stock", [[-0.175, 0.04], [-0.345, 0.04], [-0.365, 0.025], [-0.365, -0.08], [-0.345, -0.088], [-0.33, -0.06], [-0.175, 0]], 0.02, 0.003, [[[-0.2, 0.027], [-0.34, 0.027], [-0.345, -0.045], [-0.32, -0.045], [-0.2, 0.012]]]),
    MS, g,
  );
  add(G.rbox(0.03, 0.128, 0.012, 0.004), mat.rubber, g, 0, -0.022, -0.371);
  // reflex sight and a hooded front post
  add(G.rbox(0.028, 0.01, 0.046, 0.002), MS, g, 0, 0.064, -0.02);
  for (const s of [-1, 1]) add(G.box(0.003, 0.032, 0.006), MS, g, s * 0.0155, 0.084, -0.002);
  add(G.box(0.034, 0.003, 0.006), MS, g, 0, 0.1005, -0.002);
  add(G.box(0.028, 0.03, 0.0015), mat.glass, g, 0, 0.084, -0.002);
  glow(add(G.box(0.003, 0.003, 0.001), mat.neon, g, 0, 0.084, -0.0008));
  glow(add(G.box(0.006, 0.004, 0.004), mat.neon, g, 0, 0.071, -0.036));
  add(G.rbox(0.02, 0.008, 0.02, 0.002), MS, g, 0, 0.063, 0.172);
  add(G.box(0.003, 0.018, 0.003), ST, g, 0, 0.074, 0.172);
  for (const s of [-1, 1]) add(G.box(0.003, 0.022, 0.014), MS, g, s * 0.009, 0.076, 0.172);
  add(G.torus(0.009, 0.0022, 4, 8), ST, g, 0.022, 0.03, -0.16, 0, HP, 0);
  const mag = bone(g, "mag", 0, -0.045, 0.09);
  add(prof("smg-mag", [[-0.021, 0.02], [0.021, 0.02], [0.023, -0.2], [-0.019, -0.205]], 0.022, 0.003), MS, mag);
  for (let i = 0; i < 4; i++) {
    for (const s of [-1, 1]) add(G.cyl(0.0035, 0.0035, 0.002, 6), D, mag, s * 0.0112, -0.07 - i * 0.03, 0.002, 0, 0, HP);
  }
  add(G.rbox(0.028, 0.012, 0.052, 0.003), PO, mag, 0, -0.208, 0.002);
  bakeBones(g);
  return {
    group: g,
    muzzle: new THREE.Vector3(0, BY, 0.455),
    grip: new THREE.Vector3(0, -0.1, -0.078),
    fore: new THREE.Vector3(0, -0.135, 0.09),
    foreSide: true,
    eject: new THREE.Vector3(-0.036, 0.026, 0.04),
    mag,
    magRest: mag.position.clone(),
  };
}

export function createGun(id: WeaponId, mat: Materials): GunModel {
  return id === "shotgun" ? shotgun(mat) : id === "smg" ? smg(mat) : rifle(mat);
}
