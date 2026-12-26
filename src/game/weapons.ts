import * as THREE from "three";
import { G, add, bakeBones, bone } from "./build";
import type { Materials } from "./materials";
import type { WeaponId } from "./types";

export type GunModel = {
  group: THREE.Group;
  /** Local-space anchors (gun points down +z). */
  muzzle: THREE.Vector3;
  grip: THREE.Vector3;
  fore: THREE.Vector3;
  eject: THREE.Vector3;
  mag: THREE.Object3D;
  magRest: THREE.Vector3;
};

function rifle(mat: Materials): GunModel {
  const g = new THREE.Group();
  // receiver + rail
  add(G.rbox(0.058, 0.1, 0.36, 0.012), mat.gunmetal, g, 0, 0, 0);
  add(G.box(0.036, 0.016, 0.52), mat.polymer, g, 0, 0.058, 0.1);
  for (let i = 0; i < 11; i++) add(G.box(0.04, 0.008, 0.012), mat.gunmetal, g, 0, 0.068, -0.12 + i * 0.045);
  // handguard with vents
  add(G.rbox(0.062, 0.074, 0.3, 0.014), mat.polymer, g, 0, 0.004, 0.33);
  for (let i = 0; i < 5; i++) {
    add(G.box(0.066, 0.012, 0.03), mat.gunmetal, g, 0, 0.014, 0.23 + i * 0.05);
  }
  // barrel, gas block, muzzle brake
  add(G.cyl(0.013, 0.013, 0.26, 10), mat.steel, g, 0, 0.008, 0.6, Math.PI / 2);
  add(G.rbox(0.03, 0.04, 0.04, 0.006), mat.gunmetal, g, 0, 0.018, 0.52);
  add(G.cyl(0.021, 0.019, 0.08, 10), mat.gunmetal, g, 0, 0.008, 0.72, Math.PI / 2);
  add(G.box(0.05, 0.008, 0.012), mat.polymer, g, 0, 0.008, 0.71);
  add(G.box(0.05, 0.008, 0.012), mat.polymer, g, 0, 0.008, 0.735);
  // stock
  add(G.cyl(0.017, 0.017, 0.2, 8), mat.gunmetal, g, 0, 0.012, -0.27, Math.PI / 2);
  add(G.rbox(0.046, 0.12, 0.13, 0.012), mat.polymer, g, 0, -0.012, -0.37);
  add(G.rbox(0.05, 0.13, 0.022, 0.008), mat.rubber, g, 0, -0.012, -0.44);
  // pistol grip + trigger guard
  add(G.rbox(0.04, 0.12, 0.052, 0.01), mat.polymer, g, 0, -0.1, -0.085, 0.32);
  add(G.box(0.01, 0.008, 0.075), mat.gunmetal, g, 0, -0.092, -0.005);
  add(G.box(0.008, 0.035, 0.008), mat.steel, g, 0, -0.068, -0.02, 0.3);
  // optic
  add(G.rbox(0.04, 0.045, 0.085, 0.008), mat.gunmetal, g, 0, 0.098, 0.02);
  add(G.box(0.03, 0.03, 0.004), mat.ember, g, 0, 0.1, 0.064).castShadow = false;
  add(G.box(0.03, 0.03, 0.004), mat.glass, g, 0, 0.1, -0.024);
  // foregrip + side light
  add(G.rbox(0.03, 0.085, 0.034, 0.008), mat.polymer, g, 0, -0.07, 0.3);
  add(G.cyl(0.014, 0.014, 0.07, 8), mat.gunmetal, g, 0.042, 0.01, 0.4, Math.PI / 2);
  add(G.box(0.006, 0.014, 0.2), mat.ember, g, 0.031, 0.03, 0.02).castShadow = false;
  // charging handle + ejection port
  add(G.box(0.014, 0.014, 0.05), mat.steel, g, 0.034, 0.03, -0.1);
  add(G.box(0.004, 0.03, 0.07), mat.polymer, g, 0.03, 0.016, 0.06);
  const mag = bone(g, "mag", 0, -0.05, 0.1);
  add(G.rbox(0.034, 0.16, 0.06, 0.008), mat.gunmetal, mag, 0, -0.07, 0.008, -0.14);
  add(G.box(0.036, 0.016, 0.064), mat.polymer, mag, 0, -0.15, 0.02, -0.14);
  bakeBones(g);
  return {
    group: g,
    muzzle: new THREE.Vector3(0, 0.008, 0.78),
    grip: new THREE.Vector3(0, -0.1, -0.08),
    fore: new THREE.Vector3(0, -0.06, 0.3),
    eject: new THREE.Vector3(0.04, 0.02, 0.06),
    mag,
    magRest: mag.position.clone(),
  };
}

function shotgun(mat: Materials): GunModel {
  const g = new THREE.Group();
  add(G.rbox(0.064, 0.1, 0.3, 0.014), mat.gunmetal, g, 0, 0, 0);
  // barrel over magazine tube
  add(G.cyl(0.02, 0.02, 0.58, 12), mat.steel, g, 0, 0.022, 0.42, Math.PI / 2);
  add(G.cyl(0.018, 0.018, 0.46, 10), mat.gunmetal, g, 0, -0.022, 0.37, Math.PI / 2);
  add(G.cyl(0.024, 0.024, 0.03, 12), mat.gunmetal, g, 0, 0.022, 0.7, Math.PI / 2);
  add(G.rbox(0.03, 0.06, 0.03, 0.006), mat.gunmetal, g, 0, 0.0, 0.58);
  // heat shield
  add(G.cyl(0.027, 0.027, 0.3, 10, true), mat.polymer, g, 0, 0.026, 0.36, Math.PI / 2);
  // pump
  add(G.rbox(0.06, 0.056, 0.17, 0.016), mat.polymer, g, 0, -0.028, 0.3);
  for (let i = 0; i < 5; i++) add(G.box(0.064, 0.05, 0.008), mat.gunmetal, g, 0, -0.03, 0.24 + i * 0.03);
  // stock + grip
  add(G.rbox(0.048, 0.085, 0.24, 0.016), mat.rust, g, 0, -0.035, -0.28, 0.12);
  add(G.rbox(0.052, 0.13, 0.03, 0.01), mat.rubber, g, 0, -0.05, -0.41);
  add(G.rbox(0.042, 0.11, 0.05, 0.01), mat.rust, g, 0, -0.095, -0.1, 0.4);
  add(G.box(0.01, 0.008, 0.07), mat.gunmetal, g, 0, -0.085, -0.02);
  // bead sight + side saddle with spare shells
  add(G.sph(0.008, 6, 5), mat.ember, g, 0, 0.05, 0.68).castShadow = false;
  add(G.box(0.012, 0.05, 0.16), mat.polymer, g, -0.038, 0.01, 0.0);
  for (let i = 0; i < 5; i++) {
    add(G.cyl(0.011, 0.011, 0.05, 8), mat.hazardRed, g, -0.05, 0.016, -0.06 + i * 0.03);
    add(G.cyl(0.0115, 0.0115, 0.012, 8), mat.brass, g, -0.05, -0.012, -0.06 + i * 0.03);
  }
  const mag = bone(g, "mag", 0, -0.04, 0.06);
  add(G.box(0.03, 0.01, 0.1), mat.polymer, mag, 0, -0.012, 0);
  bakeBones(g);
  return {
    group: g,
    muzzle: new THREE.Vector3(0, 0.022, 0.74),
    grip: new THREE.Vector3(0, -0.095, -0.1),
    fore: new THREE.Vector3(0, -0.05, 0.3),
    eject: new THREE.Vector3(0.04, 0.02, 0.02),
    mag,
    magRest: mag.position.clone(),
  };
}

function smg(mat: Materials): GunModel {
  const g = new THREE.Group();
  add(G.rbox(0.054, 0.095, 0.34, 0.014), mat.gunmetal, g, 0, 0, 0.02);
  add(G.box(0.034, 0.014, 0.3), mat.polymer, g, 0, 0.054, 0.02);
  // ported shroud
  add(G.cyl(0.026, 0.026, 0.17, 12), mat.polymer, g, 0, 0.006, 0.27, Math.PI / 2);
  for (let i = 0; i < 4; i++) add(G.torus(0.027, 0.004, 4, 12), mat.steel, g, 0, 0.006, 0.21 + i * 0.04);
  add(G.cyl(0.012, 0.012, 0.06, 8), mat.steel, g, 0, 0.006, 0.38, Math.PI / 2);
  // grip, guard, stub stock
  add(G.rbox(0.038, 0.11, 0.048, 0.01), mat.polymer, g, 0, -0.095, -0.07, 0.25);
  add(G.box(0.01, 0.008, 0.07), mat.gunmetal, g, 0, -0.085, 0.0);
  add(G.cyl(0.01, 0.01, 0.2, 6), mat.steel, g, 0.02, 0.02, -0.24, Math.PI / 2);
  add(G.cyl(0.01, 0.01, 0.2, 6), mat.steel, g, -0.02, 0.02, -0.24, Math.PI / 2);
  add(G.rbox(0.06, 0.09, 0.02, 0.006), mat.rubber, g, 0, 0.005, -0.34);
  // reflex sight + glow strip
  add(G.rbox(0.034, 0.036, 0.05, 0.006), mat.gunmetal, g, 0, 0.082, 0.0);
  add(G.box(0.026, 0.024, 0.004), mat.neon, g, 0, 0.084, 0.026).castShadow = false;
  add(G.box(0.005, 0.012, 0.18), mat.neon, g, 0.029, 0.026, 0.04).castShadow = false;
  const mag = bone(g, "mag", 0, -0.045, 0.09);
  add(G.rbox(0.03, 0.22, 0.04, 0.006), mat.gunmetal, mag, 0, -0.1, 0);
  add(G.box(0.033, 0.014, 0.044), mat.polymer, mag, 0, -0.21, 0);
  bakeBones(g);
  return {
    group: g,
    muzzle: new THREE.Vector3(0, 0.006, 0.42),
    grip: new THREE.Vector3(0, -0.095, -0.07),
    fore: new THREE.Vector3(0, -0.16, 0.09),
    eject: new THREE.Vector3(0.036, 0.02, 0.04),
    mag,
    magRest: mag.position.clone(),
  };
}

export function createGun(id: WeaponId, mat: Materials): GunModel {
  return id === "shotgun" ? shotgun(mat) : id === "smg" ? smg(mat) : rifle(mat);
}
