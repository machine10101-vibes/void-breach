import * as THREE from "three";
import { G, add } from "./build";
import type { Materials } from "./materials";
import { makeLabel, type Rng } from "./textures";

export type FurnitureKind =
  | "hydrant"
  | "bollard"
  | "bin"
  | "newsbox"
  | "bench"
  | "shelter"
  | "meter"
  | "sign"
  | "cabinet"
  | "vending"
  | "tree"
  | "sandbags"
  | "cone"
  | "barricade"
  | "pallets"
  | "tires"
  | "boxes"
  | "hoarding"
  | "scaffold"
  | "manhole"
  | "drain";

export type Furniture = { kind: FurnitureKind; x: number; z: number; ry: number };

/** Solid parts of each prop in its own space: [x, z, width, depth, height]. Anything not listed can be walked through. */
export const FOOTPRINTS: Partial<Record<FurnitureKind, [number, number, number, number, number][]>> = {
  hydrant: [[0, 0, 0.36, 0.36, 0.8]],
  bollard: [[0, 0, 0.24, 0.24, 0.95]],
  bin: [[0, 0, 0.62, 0.62, 1.0]],
  newsbox: [[0, 0, 0.52, 0.46, 1.15]],
  bench: [[0, 0, 1.7, 0.6, 0.85]],
  shelter: [
    [0, -0.62, 3.5, 0.14, 2.5],
    [-1.68, 0, 0.14, 1.3, 2.5],
  ],
  cabinet: [[0, 0, 1.0, 0.5, 1.5]],
  vending: [[0, 0, 1.0, 0.8, 1.9]],
  tree: [[0, 0, 1.3, 1.3, 0.6]],
  sandbags: [[0, 0, 2.5, 0.75, 0.95]],
  barricade: [[0, 0, 1.7, 0.5, 1.0]],
  pallets: [[0, 0, 1.25, 1.05, 0.5]],
  tires: [[0, 0, 0.75, 0.75, 0.9]],
  boxes: [[0, 0, 1.1, 0.9, 0.9]],
  hoarding: [[0, 0, 4.0, 0.3, 3.0]],
};

function hydrant(mat: Materials) {
  const g = new THREE.Group();
  const body = G.lathe(
    "hydrant",
    [
      [0.15, 0],
      [0.15, 0.06],
      [0.105, 0.09],
      [0.1, 0.5],
      [0.125, 0.53],
      [0.125, 0.58],
      [0.1, 0.6],
      [0.09, 0.68],
      [0.05, 0.76],
      [0.0, 0.78],
    ],
    12,
  );
  add(body, mat.hazardRed, g);
  add(G.cyl(0.035, 0.035, 0.05, 6), mat.steel, g, 0, 0.8, 0);
  for (const sx of [-1, 1]) {
    add(G.cyl(0.055, 0.055, 0.1, 8), mat.hazardRed, g, sx * 0.13, 0.42, 0, 0, 0, Math.PI / 2);
    add(G.cyl(0.065, 0.065, 0.03, 6), mat.steel, g, sx * 0.19, 0.42, 0, 0, 0, Math.PI / 2);
  }
  add(G.cyl(0.07, 0.07, 0.1, 8), mat.hazardRed, g, 0, 0.36, 0.13, Math.PI / 2);
  add(G.cyl(0.08, 0.08, 0.03, 6), mat.steel, g, 0, 0.36, 0.19, Math.PI / 2);
  for (let i = 0; i < 6; i++) add(G.box(0.02, 0.02, 0.02), mat.steel, g, Math.cos(i * 1.047) * 0.13, 0.07, Math.sin(i * 1.047) * 0.13);
  return g;
}

function bollard(mat: Materials) {
  const g = new THREE.Group();
  add(G.cyl(0.09, 0.1, 0.9, 10), mat.concrete, g, 0, 0.45, 0);
  add(G.sph(0.09, 10, 6), mat.concrete, g, 0, 0.9, 0);
  add(G.cyl(0.095, 0.095, 0.1, 10, true), mat.hazard, g, 0, 0.7, 0);
  add(G.cyl(0.14, 0.14, 0.04, 10), mat.gunmetal, g, 0, 0.02, 0);
  return g;
}

function bin(mat: Materials, r: Rng) {
  const g = new THREE.Group();
  add(G.cyl(0.28, 0.24, 0.86, 14, true), mat.gunmetal, g, 0, 0.5, 0);
  add(G.cyl(0.24, 0.24, 0.04, 14), mat.gunmetal, g, 0, 0.08, 0);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    add(G.box(0.02, 0.82, 0.03), mat.steel, g, Math.cos(a) * 0.275, 0.5, Math.sin(a) * 0.275, 0, -a, 0);
  }
  add(G.torus(0.285, 0.025, 6, 16), mat.steel, g, 0, 0.93, 0, Math.PI / 2);
  add(G.cyl(0.3, 0.3, 0.04, 14), mat.gunmetal, g, 0, 1.0, 0);
  add(G.cyl(0.22, 0.25, 0.1, 14), mat.polymer, g, 0, 0.94, 0);
  // rubbish heaped over the rim
  add(G.rock(0.2, 71, 1, 0.3, true), mat.polymer, g, 0.05, 0.98, 0.02, 0, r() * 3, 0, 1, 0.6, 1);
  add(G.box(0.16, 0.1, 0.12), mat.cardboard, g, -0.12, 1.02, 0.08, 0.4, r(), 0.3);
  return g;
}

function newsbox(mat: Materials, variant: number) {
  const g = new THREE.Group();
  const paint = mat.carPaint[variant % mat.carPaint.length];
  add(G.rbox(0.46, 0.7, 0.4, 0.03), paint, g, 0, 0.78, 0);
  add(G.box(0.1, 0.46, 0.1), mat.gunmetal, g, 0, 0.22, 0);
  add(G.box(0.4, 0.04, 0.36), mat.gunmetal, g, 0, 0.02, 0);
  add(G.box(0.36, 0.34, 0.02), mat.glass, g, 0, 0.84, 0.2);
  add(G.box(0.3, 0.26, 0.01), mat.paper, g, 0, 0.84, 0.185);
  add(G.box(0.2, 0.03, 0.03), mat.steel, g, 0, 0.62, 0.21);
  add(G.box(0.08, 0.12, 0.03), mat.steel, g, 0.14, 1.06, 0.2);
  return g;
}

function bench(mat: Materials) {
  const g = new THREE.Group();
  for (const sx of [-0.72, 0.72]) {
    add(G.box(0.06, 0.44, 0.5), mat.iron, g, sx, 0.22, 0);
    add(G.box(0.06, 0.5, 0.06), mat.iron, g, sx, 0.62, -0.24, -0.2);
    add(G.box(0.06, 0.05, 0.5), mat.iron, g, sx, 0.62, 0.02);
  }
  for (let i = 0; i < 4; i++) add(G.box(1.6, 0.04, 0.1), mat.gunWood, g, 0, 0.46, -0.18 + i * 0.125);
  for (let i = 0; i < 3; i++) add(G.box(1.6, 0.1, 0.035), mat.gunWood, g, 0, 0.58 + i * 0.13, -0.26 - i * 0.027, -0.2);
  return g;
}

function shelter(mat: Materials, variant: number) {
  const g = new THREE.Group();
  for (const sx of [-1.68, 1.68]) add(G.box(0.08, 2.5, 0.08), mat.gunmetal, g, sx, 1.25, -0.62);
  for (const sx of [-1.68, 1.68]) add(G.box(0.08, 2.5, 0.08), mat.gunmetal, g, sx, 1.25, 0.62);
  // roof with a shallow curve
  add(G.box(3.6, 0.06, 1.5), mat.gunmetal, g, 0, 2.52, 0, -0.05);
  add(G.box(3.5, 0.02, 1.4), mat.glass, g, 0, 2.48, 0, -0.05);
  // back glazing in three panes, one smashed out
  for (let i = 0; i < 3; i++) {
    if (i === variant % 3) {
      add(G.box(0.5, 0.4, 0.015), mat.glass, g, -1.3 + i * 1.12, 0.6, -0.62, 0, 0, 0.3);
      continue;
    }
    add(G.box(1.06, 1.8, 0.015), mat.glass, g, -1.12 + i * 1.12, 1.35, -0.62);
  }
  for (const y of [0.42, 2.28]) add(G.box(3.4, 0.05, 0.05), mat.gunmetal, g, 0, y, -0.62);
  // lit advertising panel at one end
  const tex = makeLabel(variant % 2 ? "VOLT" : "MERIDIAN", variant % 2 ? "#ffb347" : "#5ef2e0", "#0a0d10", 256, 512, true);
  const ad = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 1.3, roughness: 0.4, metalness: 0.1 });
  add(G.box(0.12, 1.9, 1.2), mat.gunmetal, g, -1.68, 1.3, 0);
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 1.76), ad);
    p.position.set(-1.68 + sx * 0.065, 1.3, 0);
    p.rotation.y = (sx * Math.PI) / 2;
    p.userData.keep = true;
    g.add(p);
  }
  // perch seat and timetable
  add(G.box(2.0, 0.05, 0.28), mat.gunWood, g, 0.4, 0.55, -0.42);
  for (const sx of [-0.5, 1.3]) add(G.box(0.05, 0.55, 0.05), mat.gunmetal, g, sx, 0.28, -0.42);
  add(G.box(0.4, 0.56, 0.02), mat.paper, g, 1.3, 1.5, -0.6);
  return g;
}

function meter(mat: Materials) {
  const g = new THREE.Group();
  add(G.cyl(0.03, 0.035, 1.05, 6), mat.steel, g, 0, 0.52, 0);
  add(G.rbox(0.15, 0.24, 0.1, 0.03, 1), mat.gunmetal, g, 0, 1.17, 0);
  add(G.cyl(0.075, 0.075, 0.1, 10), mat.gunmetal, g, 0, 1.29, 0, Math.PI / 2);
  add(G.box(0.1, 0.07, 0.01), mat.glass, g, 0, 1.28, 0.055);
  add(G.cyl(0.06, 0.06, 0.02, 8), mat.gunmetal, g, 0, 0.01, 0);
  return g;
}

function signPost(mat: Materials, variant: number) {
  const g = new THREE.Group();
  add(G.cyl(0.03, 0.03, 3.0, 6), mat.steel, g, 0, 1.5, 0);
  const texts: [string, string, string][] = [
    ["NO STANDING", "#e9e4d6", "#8a1c14"],
    ["CURFEW 2100", "#11100e", "#d8a02a"],
    ["EVAC ROUTE →", "#e9e4d6", "#14503a"],
    ["QUARANTINE", "#11100e", "#d8a02a"],
  ];
  const [t, fg, bg] = texts[variant % texts.length];
  const tex = makeLabel(t, fg, bg, 256, 96);
  const sm = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.3 });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.24), sm);
  plate.position.set(0, 2.6, 0.035);
  plate.userData.keep = true;
  g.add(plate);
  add(G.box(0.64, 0.26, 0.012), mat.steel, g, 0, 2.6, 0.02);
  // street-name blades
  add(G.box(0.8, 0.16, 0.015), mat.carPaint[3], g, 0.1, 2.92, 0, 0, 0.5, 0);
  add(G.box(0.8, 0.16, 0.015), mat.carPaint[3], g, -0.05, 2.74, 0, 0, -1.1, 0.04);
  g.rotation.z = ((variant % 3) - 1) * 0.05;
  return g;
}

function cabinet(mat: Materials) {
  const g = new THREE.Group();
  add(G.box(1.04, 0.1, 0.54), mat.concrete, g, 0, 0.05, 0);
  add(G.rbox(0.96, 1.36, 0.46, 0.02), mat.steel, g, 0, 0.78, 0);
  add(G.box(1.0, 0.04, 0.5), mat.gunmetal, g, 0, 1.47, 0);
  add(G.box(0.012, 1.26, 0.01), mat.gunmetal, g, 0, 0.78, 0.235);
  for (const sx of [-0.25, 0.25]) {
    for (let i = 0; i < 6; i++) add(G.box(0.3, 0.012, 0.012), mat.gunmetal, g, sx, 1.2 + i * 0.03, 0.235);
    add(G.box(0.03, 0.12, 0.02), mat.gunmetal, g, sx * 0.3, 0.8, 0.24);
  }
  add(G.box(0.26, 0.18, 0.006), mat.hazard, g, 0.26, 0.52, 0.236);
  return g;
}

function vending(mat: Materials, variant: number) {
  const g = new THREE.Group();
  add(G.rbox(0.96, 1.86, 0.76, 0.03), mat.gunmetal, g, 0, 0.95, 0);
  const tex = makeLabel(variant % 2 ? "VOLT" : "COLD DRINKS", variant % 2 ? "#ffb347" : "#5ef2e0", "#061014", 256, 448, true);
  const fm = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.3, metalness: 0.1 });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.2), fm);
  face.position.set(-0.13, 1.18, 0.386);
  face.userData.keep = true;
  g.add(face);
  add(G.box(0.64, 1.24, 0.02), mat.polymer, g, -0.13, 1.18, 0.372);
  add(G.box(0.2, 0.5, 0.02), mat.steel, g, 0.33, 1.3, 0.382);
  for (let i = 0; i < 4; i++) add(G.box(0.05, 0.03, 0.02), mat.polymer, g, 0.3 + (i % 2) * 0.07, 1.42 - Math.floor(i / 2) * 0.07, 0.395);
  add(G.box(0.6, 0.2, 0.03), mat.polymer, g, -0.13, 0.32, 0.38);
  add(G.box(0.9, 0.06, 0.7), mat.polymer, g, 0, 0.03, 0);
  return g;
}

/** A scorched street tree in a concrete planter: trunk, forking boughs and twigs, no leaves left. */
function tree(mat: Materials, r: Rng) {
  const g = new THREE.Group();
  add(G.rbox(1.3, 0.56, 1.3, 0.05, 1), mat.concrete, g, 0, 0.28, 0);
  add(G.box(1.1, 0.04, 1.1), mat.burnt, g, 0, 0.56, 0);
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  const grow = (base: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number) => {
    const tip = base.clone().addScaledVector(dir, len);
    const m = add(G.cyl(rad * 0.68, rad, len, depth > 1 ? 4 : 6), mat.burnt, g);
    m.position.copy(base).addScaledVector(dir, len / 2);
    q.setFromUnitVectors(up, dir);
    m.quaternion.copy(q);
    if (depth >= 4 || rad < 0.016) return;
    const kids = depth === 0 ? 3 : 2 + (r() < 0.4 ? 1 : 0);
    for (let k = 0; k < kids; k++) {
      const a = r() * Math.PI * 2;
      const spread = 0.35 + r() * 0.55;
      const nd = dir
        .clone()
        .multiplyScalar(Math.cos(spread))
        .add(new THREE.Vector3(Math.cos(a), 0.25, Math.sin(a)).multiplyScalar(Math.sin(spread)))
        .normalize();
      const at = base.clone().addScaledVector(dir, len * (0.55 + r() * 0.45));
      grow(k === 0 ? tip : at, nd, len * (0.6 + r() * 0.22), rad * (k === 0 ? 0.68 : 0.5), depth + 1);
    }
  };
  grow(new THREE.Vector3(0, 0.5, 0), new THREE.Vector3((r() - 0.5) * 0.14, 1, (r() - 0.5) * 0.14).normalize(), 1.9 + r() * 0.5, 0.11, 0);
  // root flare and a steel guard
  add(G.cone(0.2, 0.3, 7), mat.burnt, g, 0, 0.66, 0);
  for (let i = 0; i < 4; i++) add(G.box(0.025, 0.9, 0.025), mat.iron, g, Math.cos(i * 1.571 + 0.78) * 0.3, 1.0, Math.sin(i * 1.571 + 0.78) * 0.3);
  add(G.torus(0.3, 0.014, 4, 12), mat.iron, g, 0, 1.42, 0, Math.PI / 2);
  add(G.torus(0.3, 0.014, 4, 12), mat.iron, g, 0, 0.9, 0, Math.PI / 2);
  return g;
}

let bagGeo: THREE.BufferGeometry | null = null;
function sandbags(mat: Materials, r: Rng) {
  const g = new THREE.Group();
  if (!bagGeo) {
    bagGeo = new THREE.SphereGeometry(0.5, 8, 5);
    bagGeo.scale(0.6, 0.2, 0.34);
  }
  const rows = 4;
  for (let row = 0; row < rows; row++) {
    const n = 4 - (row > 2 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 0.6 + (row % 2 ? 0.3 : 0) - (row % 2 ? 0.15 : 0);
      for (const z of row < 2 ? [-0.17, 0.17] : [0]) {
        const b = add(bagGeo, mat.cloth, g, x + (r() - 0.5) * 0.06, 0.12 + row * 0.21, z + (r() - 0.5) * 0.05, (r() - 0.5) * 0.12, (r() - 0.5) * 0.3, (r() - 0.5) * 0.1);
        b.scale.set(1, 1 + r() * 0.2, 1);
      }
    }
  }
  return g;
}

function cone(mat: Materials, r: Rng) {
  const g = new THREE.Group();
  add(G.box(0.36, 0.03, 0.36), mat.polymer, g, 0, 0.015, 0);
  add(G.cyl(0.035, 0.14, 0.6, 10), mat.hazardRed, g, 0, 0.33, 0);
  add(G.cyl(0.078, 0.102, 0.12, 10, true), mat.steel, g, 0, 0.36, 0);
  if (r() < 0.35) {
    g.rotation.z = Math.PI / 2 - 0.1;
    g.position.y = 0.14;
  }
  return g;
}

function barricade(mat: Materials) {
  const g = new THREE.Group();
  for (const sx of [-0.7, 0.7])
    for (const sz of [-1, 1]) add(G.box(0.05, 1.04, 0.05), mat.steel, g, sx, 0.5, sz * 0.2, sz * 0.22);
  for (const y of [0.82, 0.48]) add(G.box(1.7, 0.2, 0.03), mat.hazard, g, 0, y, 0);
  add(G.cyl(0.07, 0.07, 0.08, 10), mat.ember, g, 0.6, 1.02, 0, Math.PI / 2).castShadow = false;
  add(G.box(0.14, 0.12, 0.1), mat.polymer, g, 0.6, 0.96, 0);
  return g;
}

function pallets(mat: Materials, r: Rng) {
  const g = new THREE.Group();
  const n = 2 + Math.floor(r() * 3);
  for (let p = 0; p < n; p++) {
    const pg = new THREE.Group();
    for (let i = 0; i < 6; i++) add(G.box(1.2, 0.022, 0.12), mat.gunWood, pg, 0, 0.13, -0.42 + i * 0.168);
    for (const z of [-0.42, 0, 0.42]) {
      add(G.box(1.2, 0.022, 0.1), mat.gunWood, pg, 0, 0.011, z);
      for (const x of [-0.54, 0, 0.54]) add(G.box(0.1, 0.09, 0.1), mat.gunWood, pg, x, 0.07, z);
    }
    pg.position.y = p * 0.145;
    pg.rotation.y = (r() - 0.5) * 0.24;
    g.add(pg);
  }
  return g;
}

function tires(mat: Materials, r: Rng) {
  const g = new THREE.Group();
  for (let i = 0; i < 4; i++) add(G.torus(0.24, 0.11, 6, 12), mat.rubber, g, (r() - 0.5) * 0.06, 0.11 + i * 0.215, (r() - 0.5) * 0.06, Math.PI / 2);
  add(G.torus(0.24, 0.11, 6, 12), mat.rubber, g, 0.52, 0.34, 0.1, 0.25, 0, 0.3);
  return g;
}

function boxes(mat: Materials, r: Rng) {
  const g = new THREE.Group();
  const card = mat.cardboard;
  for (const [x, y, z, s] of [
    [0, 0.25, 0, 0.5],
    [0.5, 0.2, 0.08, 0.4],
    [0.12, 0.7, 0.02, 0.4],
    [-0.42, 0.16, 0.2, 0.32],
  ]) {
    const b = add(G.box(s * 1.1, s, s * 0.9), card, g, x, y, z, 0, (r() - 0.5) * 0.8, 0);
    add(G.box(s * 1.12, 0.012, 0.05), mat.polymer, b, 0, s / 2, 0);
  }
  add(G.box(0.5, 0.012, 0.36), card, g, -0.1, 0.01, 0.6, 0, 0.5, 0);
  return g;
}

/** Corrugated site hoarding that seals an alley mouth. */
function hoarding(mat: Materials) {
  const g = new THREE.Group();
  add(G.box(4.0, 2.6, 0.05), mat.container, g, 0, 1.3, 0);
  for (const x of [-1.96, -0.66, 0.66, 1.96]) add(G.box(0.1, 2.9, 0.1), mat.iron, g, x, 1.45, -0.07);
  for (const y of [0.5, 2.2]) add(G.box(4.0, 0.08, 0.06), mat.iron, g, 0, y, -0.06);
  add(G.box(1.2, 0.5, 0.01), mat.hazard, g, -0.8, 1.6, 0.032);
  // razor wire: a loose coil along the top
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 96; i++) {
    const t = i / 96;
    const a = t * Math.PI * 2 * 9;
    pts.push(new THREE.Vector3(-2 + t * 4, 2.86 + Math.sin(a) * 0.2, Math.cos(a) * 0.2));
  }
  const coil = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 190, 0.01, 3), mat.steel);
  g.add(coil);
  return g;
}

/** Tube-and-clamp scaffold with boarded lifts, a ladder and torn debris netting. */
function scaffold(mat: Materials, r: Rng) {
  const g = new THREE.Group();
  const bays = 3;
  const bayL = 2.1;
  const depth = 1.25;
  const lifts = [2.4, 4.4];
  const L = bays * bayL;
  for (let i = 0; i <= bays; i++) {
    const x = -L / 2 + i * bayL;
    for (const z of [0.12, depth]) {
      add(G.cyl(0.028, 0.028, 5.6, 6), mat.steel, g, x, 2.8, z);
      add(G.box(0.16, 0.02, 0.16), mat.gunmetal, g, x, 0.01, z);
    }
    for (const y of [...lifts, 1.2, 3.4]) add(G.cyl(0.024, 0.024, depth, 6), mat.steel, g, x, y - 0.06, depth / 2 + 0.06, Math.PI / 2);
  }
  for (const y of lifts) {
    for (const z of [0.12, depth]) add(G.cyl(0.024, 0.024, L, 6), mat.steel, g, 0, y - 0.1, z, 0, 0, Math.PI / 2);
    for (let k = 0; k < 5; k++) add(G.box(L - 0.1, 0.04, 0.21), mat.gunWood, g, (r() - 0.5) * 0.1, y - 0.03, 0.2 + k * 0.225, 0, (r() - 0.5) * 0.02, 0);
    add(G.cyl(0.022, 0.022, L, 6), mat.steel, g, 0, y + 1.0, depth, 0, 0, Math.PI / 2);
    add(G.cyl(0.022, 0.022, L, 6), mat.steel, g, 0, y + 0.5, depth, 0, 0, Math.PI / 2);
    add(G.box(L, 0.15, 0.03), mat.gunWood, g, 0, y + 0.08, depth + 0.03);
  }
  // diagonal bracing
  for (let i = 0; i < bays; i++) {
    const x = -L / 2 + (i + 0.5) * bayL;
    const len = Math.hypot(bayL, 2.4);
    add(G.cyl(0.02, 0.02, len, 5), mat.steel, g, x, 1.2, depth + 0.03, 0, 0, (i % 2 ? 1 : -1) * Math.atan2(bayL, 2.4));
  }
  // ladder up to the first lift
  for (const lx of [-0.2, 0.2]) add(G.box(0.03, 2.8, 0.03), mat.steel, g, L / 2 - 0.5 + lx, 1.36, depth - 0.3, -0.16);
  for (let y = 0.3; y < 2.6; y += 0.3) add(G.box(0.4, 0.025, 0.025), mat.steel, g, L / 2 - 0.5, y, depth - 0.52 + y * 0.16);
  // debris netting, hanging in strips
  for (let i = 0; i < bays; i++) {
    if (r() < 0.3) continue;
    // each bay's sheet has split into strips of different lengths
    const strips = 3;
    for (let k = 0; k < strips; k++) {
      const top = 5.5;
      const bottom = 2.4 + r() * 2.2;
      const w = (bayL - 0.1) / strips;
      const net = add(G.box(w - 0.02, top - bottom, 0.006), mat.netting, g, -L / 2 + i * bayL + 0.05 + (k + 0.5) * w, (top + bottom) / 2, depth + 0.05, (r() - 0.5) * 0.08, 0, (r() - 0.5) * 0.03);
      net.castShadow = false;
    }
  }
  return g;
}

function manhole(mat: Materials) {
  const g = new THREE.Group();
  add(G.cyl(0.42, 0.42, 0.02, 14), mat.gunmetal, g, 0, 0.006, 0).castShadow = false;
  add(G.torus(0.39, 0.02, 3, 14), mat.rust, g, 0, 0.012, 0, Math.PI / 2).castShadow = false;
  for (let i = 0; i < 3; i++) add(G.torus(0.08 + i * 0.11, 0.009, 3, 12), mat.steel, g, 0, 0.018, 0, Math.PI / 2).castShadow = false;
  for (let i = 0; i < 8; i++) add(G.box(0.3, 0.012, 0.02), mat.steel, g, Math.cos(i * 0.785) * 0.2, 0.018, Math.sin(i * 0.785) * 0.2, 0, -i * 0.785, 0).castShadow = false;
  for (const sx of [-1, 1]) add(G.box(0.07, 0.01, 0.025), mat.polymer, g, sx * 0.3, 0.019, 0).castShadow = false;
  return g;
}

function drain(mat: Materials) {
  const g = new THREE.Group();
  add(G.box(0.34, 0.012, 0.9), mat.polymer, g, 0, 0.004, 0).castShadow = false;
  for (let i = 0; i < 9; i++) add(G.box(0.3, 0.02, 0.035), mat.gunmetal, g, 0, 0.012, -0.4 + i * 0.1).castShadow = false;
  for (const sx of [-1, 1]) add(G.box(0.03, 0.02, 0.9), mat.gunmetal, g, sx * 0.16, 0.012, 0).castShadow = false;
  return g;
}

export function createFurniture(kind: FurnitureKind, mat: Materials, r: Rng, i: number): THREE.Group {
  switch (kind) {
    case "hydrant":
      return hydrant(mat);
    case "bollard":
      return bollard(mat);
    case "bin":
      return bin(mat, r);
    case "newsbox":
      return newsbox(mat, i);
    case "bench":
      return bench(mat);
    case "shelter":
      return shelter(mat, i);
    case "meter":
      return meter(mat);
    case "sign":
      return signPost(mat, i);
    case "cabinet":
      return cabinet(mat);
    case "vending":
      return vending(mat, i);
    case "tree":
      return tree(mat, r);
    case "sandbags":
      return sandbags(mat, r);
    case "cone":
      return cone(mat, r);
    case "barricade":
      return barricade(mat);
    case "pallets":
      return pallets(mat, r);
    case "tires":
      return tires(mat, r);
    case "boxes":
      return boxes(mat, r);
    case "hoarding":
      return hoarding(mat);
    case "scaffold":
      return scaffold(mat, r);
    case "manhole":
      return manhole(mat);
    case "drain":
      return drain(mat);
  }
}
