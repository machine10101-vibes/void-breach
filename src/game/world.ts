import * as THREE from "three";
import { G, QuadBuilder, add, bakeStatic, rng } from "./build";
import type { Level } from "./level";
import type { Materials } from "./materials";
import {
  BAY_W,
  FACADE_TILE_H,
  FACADE_TILE_W,
  FLOOR_H,
  GROUND_FLOOR_H,
  makeLabel,
  makeShaftSprite,
  type Rng,
} from "./textures";
import type { AABB } from "./types";

export type Emitter = {
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  range: number;
  flicker: number;
};

export type World = {
  root: THREE.Group;
  lights: Emitter[];
  fires: { x: number; y: number; z: number; s: number }[];
  smokes: { x: number; y: number; z: number }[];
  gate: THREE.Group;
  portal: THREE.ShaderMaterial;
  gateRings: THREE.Object3D[];
};

const cx = (b: AABB) => (b.minx + b.maxx) / 2;
const cz = (b: AABB) => (b.minz + b.maxz) / 2;
const bw = (b: AABB) => b.maxx - b.minx;
const bd = (b: AABB) => b.maxz - b.minz;
const bh = (b: AABB) => b.maxy - b.miny;

/* ------------------------------------------------------------------ */
/* Architecture                                                        */
/* ------------------------------------------------------------------ */

function buildBuildings(level: Level, mat: Materials, props: THREE.Group, r: Rng) {
  const fac = mat.facades.map(() => new QuadBuilder());
  const shop = new QuadBuilder();
  const roofs = new QuadBuilder();
  const walls = level.boxes.filter((b) => !b.deco && !b.cover && bh(b) >= 6);

  walls.forEach((b, bi) => {
    const alongZ = bd(b) >= bw(b);
    const len = alongZ ? bd(b) : bw(b);
    const start = alongZ ? b.minz : b.minx;
    // which face looks into the playable street
    const inward = alongZ ? (cx(b) < 0 ? 1 : -1) : cz(b) > 0 ? -1 : 1;
    let t = 0;
    let si = 0;
    while (t < len - 0.01) {
      let seg = BAY_W * (2 + Math.floor(r() * 3));
      if (len - t - seg < BAY_W * 1.5) seg = len - t;
      const floors = 2 + Math.floor(r() * 6) + (si % 3 === 0 ? 2 : 0);
      const top = GROUND_FLOOR_H + floors * FLOOR_H;
      const style = (bi + si) % fac.length;
      const f = fac[style];
      const a0 = start + t;
      const a1 = a0 + seg;
      const minx = alongZ ? b.minx : a0;
      const maxx = alongZ ? b.maxx : a1;
      const minz = alongZ ? a0 : b.minz;
      const maxz = alongZ ? a1 : b.maxz;
      const TU = FACADE_TILE_W;
      const TV = FACADE_TILE_H;
      // ground floor
      shop.wallX(maxx, minz, maxz, 0, GROUND_FLOOR_H, GROUND_FLOOR_H, 1, TU, GROUND_FLOOR_H);
      shop.wallX(minx, minz, maxz, 0, GROUND_FLOOR_H, GROUND_FLOOR_H, -1, TU, GROUND_FLOOR_H);
      shop.wallZ(maxz, minx, maxx, 0, GROUND_FLOOR_H, GROUND_FLOOR_H, 1, TU, GROUND_FLOOR_H);
      shop.wallZ(minz, minx, maxx, 0, GROUND_FLOOR_H, GROUND_FLOOR_H, -1, TU, GROUND_FLOOR_H);
      // tower
      f.wallX(maxx, minz, maxz, GROUND_FLOOR_H, top, top, 1, TU, TV, GROUND_FLOOR_H);
      f.wallX(minx, minz, maxz, GROUND_FLOOR_H, top, top, -1, TU, TV, GROUND_FLOOR_H);
      f.wallZ(maxz, minx, maxx, GROUND_FLOOR_H, top, top, 1, TU, TV, GROUND_FLOOR_H);
      f.wallZ(minz, minx, maxx, GROUND_FLOOR_H, top, top, -1, TU, TV, GROUND_FLOOR_H);
      roofs.top(minx, maxx, minz, maxz, top, 0.2);

      // shattered upper storey: a jagged curtain wall above the roofline
      if (r() < 0.6) {
        const step = BAY_W / 2;
        const jag = (u0: number, u1: number, draw: (p0: number, p1: number, h0: number, h1: number) => void) => {
          let h0 = r() * FLOOR_H;
          for (let u = u0; u < u1 - 0.01; u += step) {
            const h1 = r() < 0.25 ? 0 : r() * FLOOR_H * 1.3;
            draw(u, Math.min(u1, u + step), h0, h1);
            h0 = h1;
          }
        };
        jag(minz, maxz, (p0, p1, h0, h1) => {
          f.wallX(maxx, p0, p1, top, top + h0, top + h1, 1, TU, TV, GROUND_FLOOR_H);
          f.wallX(minx, p0, p1, top, top + h1 * 0.7, top + h0 * 0.7, -1, TU, TV, GROUND_FLOOR_H);
        });
        jag(minx, maxx, (p0, p1, h0, h1) => {
          f.wallZ(maxz, p0, p1, top, top + h0, top + h1, 1, TU, TV, GROUND_FLOOR_H);
          f.wallZ(minz, p0, p1, top, top + h1 * 0.7, top + h0 * 0.7, -1, TU, TV, GROUND_FLOOR_H);
        });
      }

      // --- dressing on the street-facing side ---
      const faceX = alongZ ? (inward > 0 ? maxx : minx) : 0;
      const faceZ = alongZ ? 0 : inward > 0 ? maxz : minz;
      const place = (along: number, y: number, out: number, o: THREE.Object3D) => {
        if (alongZ) {
          o.position.set(faceX + inward * out, y, along);
          o.rotation.y = inward > 0 ? Math.PI / 2 : -Math.PI / 2;
        } else {
          o.position.set(along, y, faceZ + inward * out);
          o.rotation.y = inward > 0 ? 0 : Math.PI;
        }
        props.add(o);
      };
      // cornice between the shopfronts and the tower, and one under the roofline
      for (const y of [GROUND_FLOOR_H, top]) {
        const c = new THREE.Group();
        add(G.box(seg + 0.3, 0.26, 0.5), mat.concreteDark, c, 0, 0.02, -0.02);
        add(G.box(seg + 0.1, 0.12, 0.34), mat.concreteDark, c, 0, -0.16, -0.06);
        place((a0 + a1) / 2, y, 0, c);
      }
      // drain pipe at the seam
      const pipe = new THREE.Group();
      add(G.cyl(0.07, 0.07, top - 0.2, 8), mat.rust, pipe, 0, top / 2, 0);
      for (let y = 2; y < top; y += 3.2) add(G.box(0.24, 0.08, 0.16), mat.gunmetal, pipe, 0, y, -0.04);
      place(a0 + 0.25, 0, 0.1, pipe);

      const bays = Math.round(seg / BAY_W);
      for (let k = 0; k < bays; k++) {
        const along = a0 + (k + 0.5) * BAY_W;
        // window AC units
        for (let fl = 0; fl < Math.min(floors, 4); fl++) {
          if (r() < 0.16) {
            const ac = new THREE.Group();
            add(G.rbox(0.9, 0.5, 0.5, 0.03), mat.steel, ac, 0, 0, 0.2);
            add(G.box(0.7, 0.32, 0.02), mat.gunmetal, ac, 0, 0, 0.46);
            add(G.box(0.06, 0.4, 0.4), mat.rust, ac, 0.3, -0.36, 0.14, 0, 0, 0.5);
            place(along + 0.3, GROUND_FLOOR_H + fl * FLOOR_H + FLOOR_H * 0.3, 0, ac);
          }
        }
        // awnings over some shopfronts
        if (r() < 0.26) {
          const aw = new THREE.Group();
          const cloth = add(G.box(BAY_W * 0.86, 0.03, 1.25), mat.cloth, aw, 0, 0, 0.56, 0.42 + r() * 0.2);
          cloth.rotation.z = (r() - 0.5) * 0.12;
          add(G.cyl(0.02, 0.02, 1.3, 6), mat.gunmetal, aw, -BAY_W * 0.4, -0.02, 0.56, Math.PI / 2 + 0.45);
          add(G.cyl(0.02, 0.02, 1.3, 6), mat.gunmetal, aw, BAY_W * 0.4, -0.02, 0.56, Math.PI / 2 + 0.45);
          place(along, 3.15, 0, aw);
        }
      }
      // vertical blade sign
      if (r() < 0.5 && floors >= 3) {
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
        add(G.box(0.14, 3.6, 0.9), mat.gunmetal, s, 0, 0, 0.62);
        const f1 = add(G.box(0.02, 3.4, 0.76), signMat, s, 0.08, 0, 0.62);
        const f2 = add(G.box(0.02, 3.4, 0.76), signMat, s, -0.08, 0, 0.62);
        f1.castShadow = f2.castShadow = false;
        add(G.box(0.06, 0.06, 0.7), mat.gunmetal, s, 0, 1.5, 0.3);
        add(G.box(0.06, 0.06, 0.7), mat.gunmetal, s, 0, -1.5, 0.3);
        s.rotation.z = (r() - 0.5) * 0.06;
        place(a0 + seg * (0.3 + r() * 0.4), GROUND_FLOOR_H + 2.6, 0, s);
      }
      // roof clutter
      const roofY = top;
      const rx = (minx + maxx) / 2;
      const rz = (minz + maxz) / 2;
      if (r() < 0.55) {
        const tank = new THREE.Group();
        add(G.cyl(0.9, 0.9, 1.6, 14), mat.rust, tank, 0, 1.7, 0);
        add(G.cone(0.95, 0.5, 14), mat.rust, tank, 0, 2.75, 0);
        for (const [lx, lz] of [
          [0.6, 0.6],
          [-0.6, 0.6],
          [0.6, -0.6],
          [-0.6, -0.6],
        ])
          add(G.box(0.08, 0.9, 0.08), mat.gunmetal, tank, lx, 0.45, lz);
        tank.position.set(rx + (r() - 0.5) * 1.5, roofY, rz + (r() - 0.5) * 2);
        props.add(tank);
      }
      if (r() < 0.5) {
        const ant = new THREE.Group();
        const hgt = 3 + r() * 5;
        add(G.cyl(0.03, 0.05, hgt, 6), mat.gunmetal, ant, 0, hgt / 2, 0);
        add(G.box(0.9, 0.03, 0.03), mat.gunmetal, ant, 0, hgt * 0.7, 0);
        add(G.box(0.6, 0.03, 0.03), mat.gunmetal, ant, 0, hgt * 0.85, 0);
        ant.position.set(rx + (r() - 0.5) * 2, roofY, rz + (r() - 0.5) * 3);
        ant.rotation.z = (r() - 0.5) * 0.2;
        props.add(ant);
      }
      t += seg;
      si++;
    }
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
    const f = fac[i % fac.length];
    const cutA = r() * 8;
    const cutB = r() * 8;
    f.wallX(x + w / 2, z - d / 2, z + d / 2, 0, top - cutA, top - cutB, 1, FACADE_TILE_W, FACADE_TILE_H);
    f.wallX(x - w / 2, z - d / 2, z + d / 2, 0, top - cutA, top - cutB, -1, FACADE_TILE_W, FACADE_TILE_H);
    f.wallZ(z + d / 2, x - w / 2, x + w / 2, 0, top - cutB, top - cutB, 1, FACADE_TILE_W, FACADE_TILE_H);
    f.wallZ(z - d / 2, x - w / 2, x + w / 2, 0, top - cutA, top - cutA, -1, FACADE_TILE_W, FACADE_TILE_H);
  }
  for (let i = 0; i < 14; i++) {
    const x = -70 + i * 11 + r() * 5;
    const z = (i % 2 ? -150 : 58) - r() * 20;
    const w = 12 + r() * 10;
    const top = GROUND_FLOOR_H + (8 + Math.floor(r() * 18)) * FLOOR_H;
    const f = fac[i % fac.length];
    const cut = r() * 9;
    f.wallZ(z + 6, x - w / 2, x + w / 2, 0, top, top - cut, 1, FACADE_TILE_W, FACADE_TILE_H);
    f.wallZ(z - 6, x - w / 2, x + w / 2, 0, top - cut, top, -1, FACADE_TILE_W, FACADE_TILE_H);
    f.wallX(x + w / 2, z - 6, z + 6, 0, top, top - cut, 1, FACADE_TILE_W, FACADE_TILE_H);
    f.wallX(x - w / 2, z - 6, z + 6, 0, top - cut, top, -1, FACADE_TILE_W, FACADE_TILE_H);
  }

  const out = new THREE.Group();
  const mk = (qb: QuadBuilder, m: THREE.Material, cast = true) => {
    if (qb.empty) return;
    const mesh = new THREE.Mesh(qb.build(), m);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    out.add(mesh);
  };
  fac.forEach((f, i) => mk(f, mat.facades[i]));
  mk(shop, mat.storefront);
  mk(roofs, mat.roof, false);
  return out;
}

/* ------------------------------------------------------------------ */
/* Props                                                               */
/* ------------------------------------------------------------------ */

function jerseyBarrier(len: number, depth: number, height: number, mat: Materials, r: Rng) {
  const g = new THREE.Group();
  const s = new THREE.Shape();
  const hw = depth / 2;
  s.moveTo(-hw, 0);
  s.lineTo(-hw, height * 0.1);
  s.lineTo(-hw * 0.52, height * 0.34);
  s.lineTo(-hw * 0.34, height);
  s.lineTo(hw * 0.34, height);
  s.lineTo(hw * 0.52, height * 0.34);
  s.lineTo(hw, height * 0.1);
  s.lineTo(hw, 0);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: len - 0.06, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.03, bevelSegments: 2 });
  geo.translate(0, 0, -(len - 0.06) / 2);
  geo.rotateY(Math.PI / 2);
  add(geo, mat.concrete, g);
  if (r() < 0.6) add(G.box(len * 0.5, 0.012, depth * 0.66), mat.hazard, g, (r() - 0.5) * len * 0.3, height + 0.006, 0);
  // lifting loops
  for (const sx of [-0.32, 0.32]) {
    const loop = add(G.torus(0.07, 0.014, 6, 12, Math.PI), mat.rust, g, sx * len, height, 0);
    loop.rotation.y = Math.PI / 2;
  }
  // chipped corners
  if (r() < 0.7) add(G.rock(0.16, 3, 0, 0.4, false), mat.concrete, g, len * 0.42, height * 0.2, hw * 0.9, r(), r(), r());
  return g;
}

function crate(w: number, h: number, d: number, mat: Materials, r: Rng) {
  const g = new THREE.Group();
  add(G.rbox(w, h, d, 0.03), mat.crate, g, 0, h / 2, 0);
  const p = 0.07;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) add(G.box(p, h + 0.02, p), mat.gunmetal, g, sx * (w / 2 - p / 3), h / 2, sz * (d / 2 - p / 3));
  add(G.box(w + 0.04, 0.07, d + 0.04), mat.gunmetal, g, 0, h - 0.02, 0);
  add(G.box(w + 0.04, 0.07, d + 0.04), mat.gunmetal, g, 0, 0.04, 0);
  for (const sz of [-1, 1]) {
    add(G.box(0.16, 0.1, 0.03), mat.steel, g, -w * 0.25, h - 0.12, sz * (d / 2 + 0.02));
    add(G.box(0.16, 0.1, 0.03), mat.steel, g, w * 0.25, h - 0.12, sz * (d / 2 + 0.02));
  }
  if (r() < 0.55) {
    const s = 0.62;
    const top = new THREE.Group();
    add(G.rbox(s, s * 0.7, s, 0.02), mat.crate, top, 0, s * 0.35, 0);
    add(G.box(s + 0.03, 0.05, s + 0.03), mat.gunmetal, top, 0, s * 0.7, 0);
    top.position.set((r() - 0.5) * (w - s), h, (r() - 0.5) * (d - s));
    top.rotation.y = r() * 1.2;
    g.add(top);
  }
  return g;
}

function container(w: number, h: number, d: number, mat: Materials, r: Rng) {
  const g = new THREE.Group();
  add(G.box(w - 0.08, h - 0.16, d - 0.08), mat.container, g, 0, h / 2, 0);
  const post = 0.14;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) add(G.box(post, h, post), mat.gunmetal, g, sx * (w / 2 - post / 2), h / 2, sz * (d / 2 - post / 2));
  for (const y of [post / 2, h - post / 2]) {
    for (const sx of [-1, 1]) add(G.box(post, post, d), mat.gunmetal, g, sx * (w / 2 - post / 2), y, 0);
    for (const sz of [-1, 1]) add(G.box(w, post, post), mat.gunmetal, g, 0, y, sz * (d / 2 - post / 2));
  }
  // door end with lock bars on whichever end is the short side
  const alongZ = d > w;
  const end = new THREE.Group();
  const span = alongZ ? w : d;
  for (const sx of [-0.28, -0.1, 0.1, 0.28]) add(G.cyl(0.025, 0.025, h - 0.3, 6), mat.steel, end, sx * span, 0, 0.02);
  add(G.box(span - 0.3, 0.05, 0.05), mat.steel, end, 0, -0.2, 0.04);
  add(G.box(0.02, h - 0.3, 0.02), mat.gunmetal, end, 0, 0, 0.01);
  end.position.set(alongZ ? 0 : w / 2, h / 2, alongZ ? d / 2 : 0);
  if (!alongZ) end.rotation.y = Math.PI / 2;
  g.add(end);
  {
    const tex = makeLabel("MERIDIAN FREIGHT", "#d8d0bc", null, 512, 96);
    const lm = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 });
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(alongZ ? d * 0.6 : w * 0.6, 0.5), lm);
    pl.userData.keep = true;
    if (alongZ) {
      pl.position.set(-w / 2 - 0.045 + 0.08, h * 0.7, 0);
      pl.rotation.y = -Math.PI / 2;
    } else {
      pl.position.set(0, h * 0.7, d / 2 - 0.035 + 0.08);
    }
    g.add(pl);
  }
  return g;
}

function pillar(w: number, h: number, mat: Materials, r: Rng) {
  const g = new THREE.Group();
  add(G.rbox(w * 0.9, h, w * 0.9, 0.08), mat.concrete, g, 0, h / 2, 0);
  add(G.rbox(w * 1.08, 0.4, w * 1.08, 0.04), mat.concrete, g, 0, 0.2, 0);
  add(G.rbox(w * 1.2, 0.36, w * 1.2, 0.04), mat.concrete, g, 0, h - 0.18, 0);
  add(G.box(w * 0.92, 0.26, w * 0.92), mat.hazard, g, 0, 1.05, 0);
  // exposed rebar where the corner sheared off
  const side = r() < 0.5 ? 1 : -1;
  add(G.rock(0.26, 5, 0, 0.45, false), mat.concreteDark, g, side * w * 0.44, h * 0.55, w * 0.44);
  for (let i = 0; i < 3; i++) add(G.cyl(0.014, 0.014, 0.5, 5), mat.rust, g, side * w * 0.4, h * 0.6 + i * 0.07, w * 0.4 + 0.1, 1.1 + r() * 0.5, 0, 0);
  return g;
}

function overpassDeck(b: AABB, mat: Materials) {
  const g = new THREE.Group();
  const w = bw(b);
  const d = bd(b);
  const h = bh(b);
  add(G.box(w + 1.6, h, d), mat.concrete, g, 0, h / 2, 0);
  add(G.box(w + 1.6, 0.03, d * 0.9), mat.concreteDark, g, 0, h + 0.015, 0);
  for (const sz of [-1, 1]) {
    // I-beam girders
    add(G.box(w + 1.6, 0.5, 0.12), mat.rust, g, 0, -0.25, sz * d * 0.32);
    add(G.box(w + 1.6, 0.06, 0.4), mat.rust, g, 0, -0.5, sz * d * 0.32);
    // guard rail
    add(G.box(w + 1.6, 0.34, 0.2), mat.concrete, g, 0, h + 0.17, sz * (d / 2 - 0.1));
    add(G.cyl(0.035, 0.035, w + 1.6, 8), mat.steel, g, 0, h + 0.86, sz * (d / 2 - 0.1), 0, 0, Math.PI / 2);
    for (let x = -w / 2; x <= w / 2 + 0.01; x += 1.25) add(G.cyl(0.03, 0.03, 0.56, 6), mat.steel, g, x, h + 0.6, sz * (d / 2 - 0.1));
  }
  // long girders tying the deck to the columns
  for (const sx of [-4.5, 4.5]) {
    add(G.box(0.5, 0.6, 12.4), mat.concrete, g, sx, 0.3, 0);
    add(G.box(0.7, 0.14, 12.4), mat.concreteDark, g, sx, 0.0, 0);
  }
  // overhead gantry sign facing the approach
  const tex = makeLabel("ASHFALL GATE  ▲  SECTOR 7", "#e9e4d6", "#11402f", 1024, 160);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(6.4, 1.0),
    new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.6, metalness: 0.2 }),
  );
  sign.position.set(0, -0.72, d / 2 + 0.14);
  sign.userData.keep = true;
  g.add(sign);
  add(G.box(6.6, 1.16, 0.08), mat.gunmetal, g, 0, -0.72, d / 2 + 0.08);
  add(G.box(0.08, 0.5, 0.08), mat.gunmetal, g, -2.6, -0.1, d / 2 + 0.06);
  add(G.box(0.08, 0.5, 0.08), mat.gunmetal, g, 2.6, -0.1, d / 2 + 0.06);
  // dangling cables
  for (const [x, len] of [
    [-3.4, 1.4],
    [1.2, 0.9],
    [3.9, 1.9],
  ])
    add(G.cyl(0.018, 0.018, len, 5), mat.rubber, g, x, -len / 2 - 0.5, -d / 2 + 0.3, 0.06, 0, 0.05);
  g.position.set(cx(b), b.miny, cz(b));
  return g;
}

let carProfile: { body: THREE.BufferGeometry; cabin: THREE.BufferGeometry } | null = null;
function carGeos() {
  if (carProfile) return carProfile;
  const body = new THREE.Shape();
  body.moveTo(-2.1, 0.4);
  body.lineTo(-2.12, 0.78);
  body.quadraticCurveTo(-2.1, 0.9, -1.9, 0.92);
  body.lineTo(1.0, 0.94);
  body.quadraticCurveTo(1.7, 0.9, 2.08, 0.76);
  body.lineTo(2.12, 0.46);
  body.lineTo(1.72, 0.3);
  body.lineTo(-1.76, 0.3);
  body.closePath();
  const cabin = new THREE.Shape();
  cabin.moveTo(-1.6, 0.9);
  cabin.lineTo(-1.2, 1.34);
  cabin.quadraticCurveTo(-0.4, 1.42, 0.3, 1.36);
  cabin.lineTo(1.02, 0.9);
  cabin.closePath();
  const ex = (s: THREE.Shape, depth: number, bevel: number) => {
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 8 });
    g.translate(0, 0, -depth / 2);
    return g;
  };
  carProfile = { body: ex(body, 1.62, 0.09), cabin: ex(cabin, 1.36, 0.07) };
  return carProfile;
}

function car(mat: Materials, r: Rng, variant: number) {
  const g = new THREE.Group();
  const burnt = variant % 3 === 2;
  const paint = burnt ? mat.burnt : mat.carPaint[variant % mat.carPaint.length];
  const { body, cabin } = carGeos();
  add(body, paint, g);
  add(cabin, burnt ? mat.burnt : mat.glass, g);
  // roof skin + pillars over the glasshouse
  add(G.rbox(1.5, 0.05, 1.3, 0.02), paint, g, -0.45, 1.4, 0);
  for (const sz of [-1, 1]) {
    add(G.box(0.07, 0.52, 0.06), paint, g, -0.34, 1.14, sz * 0.74);
    add(G.box(0.08, 0.6, 0.06), paint, g, 0.66, 1.13, sz * 0.74, 0, 0, 1.0);
    add(G.box(0.08, 0.6, 0.06), paint, g, -1.4, 1.12, sz * 0.74, 0, 0, -0.74);
    // sills + door seams + handles + mirrors
    add(G.box(3.1, 0.06, 0.03), mat.gunmetal, g, 0, 0.36, sz * 0.9);
    add(G.box(0.015, 0.5, 0.02), mat.polymer, g, -0.34, 0.66, sz * 0.905);
    add(G.box(0.015, 0.5, 0.02), mat.polymer, g, 0.68, 0.66, sz * 0.905);
    add(G.box(0.14, 0.03, 0.03), mat.steel, g, -0.1, 0.82, sz * 0.91);
    add(G.rbox(0.12, 0.09, 0.16, 0.02), paint, g, 0.82, 0.98, sz * 0.96);
    // lights
    add(G.rbox(0.06, 0.12, 0.34, 0.02), burnt ? mat.burnt : mat.steel, g, 2.1, 0.7, sz * 0.58);
    add(G.rbox(0.05, 0.1, 0.36, 0.02), burnt ? mat.burnt : mat.hazardRed, g, -2.12, 0.74, sz * 0.56);
  }
  // bumpers, grille, plate
  add(G.rbox(0.16, 0.2, 1.74, 0.04), mat.polymer, g, 2.1, 0.44, 0);
  add(G.rbox(0.16, 0.2, 1.74, 0.04), mat.polymer, g, -2.1, 0.44, 0);
  add(G.box(0.04, 0.16, 0.8), mat.gunmetal, g, 2.14, 0.66, 0);
  // wheels
  const missing = Math.floor(r() * 5);
  let wi = 0;
  for (const wx of [-1.32, 1.36]) {
    for (const sz of [-1, 1]) {
      // dark wheel well
      add(G.cyl(0.4, 0.4, 0.3, 14), mat.polymer, g, wx, 0.42, sz * 0.7, Math.PI / 2);
      if (wi++ === missing) {
        add(G.cyl(0.12, 0.12, 0.2, 10), mat.rust, g, wx, 0.36, sz * 0.78, Math.PI / 2);
        continue;
      }
      add(G.cyl(0.34, 0.34, 0.24, 18), mat.rubber, g, wx, 0.34, sz * 0.8, Math.PI / 2);
      add(G.cyl(0.21, 0.21, 0.25, 12), burnt ? mat.rust : mat.steel, g, wx, 0.34, sz * 0.81, Math.PI / 2);
      add(G.cyl(0.06, 0.06, 0.27, 8), mat.gunmetal, g, wx, 0.34, sz * 0.81, Math.PI / 2);
    }
  }
  if (variant % 2 === 0) {
    // sprung hood
    add(G.rbox(1.0, 0.04, 1.5, 0.02), paint, g, 1.4, 1.14, 0, 0, 0, 0.5);
  }
  g.rotation.z = missing < 4 ? (missing < 2 ? 0.035 : -0.035) : 0;
  return g;
}

function lamp(mat: Materials, toward: number, working: boolean) {
  const g = new THREE.Group();
  add(G.cyl(0.16, 0.2, 0.5, 10), mat.gunmetal, g, 0, 0.25, 0);
  add(G.cyl(0.065, 0.1, 5.6, 10), mat.steel, g, 0, 2.8, 0);
  const arc = add(G.torus(1.0, 0.05, 6, 10, Math.PI / 2), mat.steel, g, toward * 1.0, 5.55, 0);
  arc.rotation.y = toward > 0 ? Math.PI : 0;
  add(G.rbox(0.8, 0.12, 0.3, 0.04), mat.gunmetal, g, toward * 1.3, 6.52, 0);
  const lens = add(G.box(0.56, 0.03, 0.2), working ? mat.lampLens : mat.polymer, g, toward * 1.34, 6.45, 0);
  lens.castShadow = false;
  // service box + a tattered notice
  add(G.rbox(0.2, 0.34, 0.14, 0.02), mat.gunmetal, g, 0, 1.3, 0.12);
  return g;
}

function fireDrum(mat: Materials) {
  const g = new THREE.Group();
  add(G.cyl(0.3, 0.29, 0.88, 16, true), mat.rust, g, 0, 0.44, 0);
  for (const y of [0.04, 0.3, 0.6, 0.86]) add(G.torus(0.3, 0.018, 5, 16), mat.rust, g, 0, y, 0, Math.PI / 2);
  add(G.cyl(0.27, 0.27, 0.04, 12), mat.ember, g, 0, 0.62, 0).castShadow = false;
  for (let i = 0; i < 4; i++) add(G.box(0.05, 0.5, 0.07), mat.burnt, g, Math.cos(i * 1.7) * 0.12, 0.8, Math.sin(i * 1.7) * 0.12, 0.3 * Math.cos(i), 0, 0.3 * Math.sin(i * 2));
  return g;
}

export function createExplosiveBarrel(mat: Materials) {
  const g = new THREE.Group();
  add(G.cyl(0.33, 0.33, 0.95, 18), mat.hazardRed, g, 0, 0.5, 0);
  for (const y of [0.05, 0.36, 0.66, 0.96]) add(G.torus(0.335, 0.02, 5, 18), mat.gunmetal, g, 0, y, 0, Math.PI / 2);
  add(G.cyl(0.33, 0.33, 0.02, 18), mat.gunmetal, g, 0, 0.985, 0);
  add(G.cyl(0.04, 0.04, 0.05, 8), mat.steel, g, 0.18, 1.0, 0.05);
  add(G.cyl(0.336, 0.336, 0.2, 18, true), mat.hazard, g, 0, 0.5, 0);
  return bakeStatic(g);
}

function rubble(mat: Materials, r: Rng) {
  const g = new THREE.Group();
  const n = 7 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) {
    const s = 0.16 + r() * 0.5;
    const a = r() * Math.PI * 2;
    const d = r() * 1.3;
    add(G.rock(s, 1 + (i % 5), 1, 0.38, false), i % 3 ? mat.concrete : mat.concreteDark, g, Math.cos(a) * d, s * 0.38, Math.sin(a) * d, r() * 3, r() * 3, r() * 3, 1, 0.6 + r() * 0.5, 1);
  }
  // a broken slab and twisted rebar
  add(G.box(1.5, 0.16, 0.9), mat.concrete, g, 0.2, 0.22, -0.1, 0.22, r() * 3, 0.12);
  for (let i = 0; i < 4; i++) add(G.cyl(0.016, 0.016, 0.9 + r() * 0.8, 5), mat.rust, g, (r() - 0.5) * 1.4, 0.4, (r() - 0.5) * 1.4, 0.5 + r(), r() * 3, 0.4 * r());
  return g;
}

function dropship(mat: Materials) {
  const g = new THREE.Group();
  // fuselage
  const hull = G.lathe(
    "dropship",
    [
      [0.0, -3.4],
      [0.5, -3.2],
      [1.0, -2.4],
      [1.25, -1.0],
      [1.25, 1.6],
      [1.0, 2.7],
      [0.55, 3.3],
      [0.0, 3.45],
    ],
    18,
  );
  const body = add(hull, mat.armor, g, 0, 1.25, 0, 0, 0, Math.PI / 2);
  body.scale.set(1, 1, 0.86);
  add(G.rbox(4.2, 0.5, 2.0, 0.1), mat.armorTrim, g, 0, 0.3, 0);
  // canopy
  add(G.sph(0.82, 16, 12), mat.glass, g, 2.35, 1.55, 0, 0, 0, 0, 1.5, 0.8, 0.95);
  // stripe + hull number
  add(G.box(1.2, 0.5, 2.18), mat.accent, g, -0.6, 1.5, 0);
  // stub wings + engine nacelles
  for (const sz of [-1, 1]) {
    const wing = add(G.rbox(1.7, 0.16, 2.2, 0.05), mat.armor, g, -0.4, 1.9, sz * 1.9, sz * -0.12);
    wing.rotation.x = sz * (sz > 0 ? -0.12 : 0.34);
    const nx = -0.4;
    const ny = sz > 0 ? 2.05 : 1.45;
    add(G.cyl(0.52, 0.46, 1.5, 16), mat.steel, g, nx, ny, sz * 2.9, 0, 0, Math.PI / 2);
    add(G.cyl(0.4, 0.44, 0.2, 16), sz > 0 ? mat.ember : mat.burnt, g, nx - 0.76, ny, sz * 2.9, 0, 0, Math.PI / 2).castShadow = false;
    add(G.torus(0.52, 0.05, 6, 16), mat.gunmetal, g, nx + 0.74, ny, sz * 2.9, 0, Math.PI / 2);
  }
  // tail boom + fins
  add(G.cyl(0.5, 0.2, 2.6, 10), mat.armor, g, -4.0, 1.7, 0, 0, 0, Math.PI / 2 - 0.12);
  add(G.box(1.2, 1.3, 0.1), mat.armor, g, -4.8, 2.5, 0, 0, 0, -0.5);
  add(G.box(0.8, 0.08, 1.9), mat.armorTrim, g, -4.9, 2.0, 0);
  // open side hatch and ramp
  add(G.box(1.5, 1.2, 0.08), mat.polymer, g, 0.6, 1.2, 1.09);
  add(G.box(1.5, 0.08, 1.4), mat.armorTrim, g, 0.6, 0.3, 1.7, 0.35);
  // torn plating
  add(G.box(1.1, 0.06, 0.9), mat.burnt, g, 2.6, 0.2, -1.6, 0.3, 0.6, 0.2);
  add(G.box(0.7, 0.05, 1.3), mat.burnt, g, -2.4, 0.12, 1.9, 0.1, 1.0, -0.2);
  // running lights
  add(G.sph(0.06, 8, 6), mat.ember, g, 3.2, 1.2, 0).castShadow = false;
  add(G.sph(0.05, 8, 6), mat.neon, g, -4.9, 3.1, 0).castShadow = false;
  const tex = makeLabel("V-07", "#e8e2d2", null, 256, 128);
  const lm = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  const num = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.5), lm);
  num.position.set(1.0, 1.55, 1.085);
  num.userData.keep = true;
  g.add(num);
  g.rotation.set(0.06, 0, 0.09);
  return g;
}

function dumpster(mat: Materials) {
  const g = new THREE.Group();
  add(G.rbox(1.7, 1.0, 0.9, 0.04), mat.container, g, 0, 0.62, 0);
  add(G.box(1.76, 0.06, 0.96), mat.polymer, g, 0, 1.2, -0.08, -0.25);
  for (const sx of [-0.7, 0.7]) add(G.cyl(0.07, 0.07, 0.06, 8), mat.rubber, g, sx, 0.07, 0.35, 0, 0, Math.PI / 2);
  return g;
}

function trafficLight(mat: Materials, toward: number) {
  const g = new THREE.Group();
  add(G.cyl(0.07, 0.1, 5.2, 8), mat.gunmetal, g, 0, 2.6, 0);
  add(G.cyl(0.05, 0.05, 3.4, 8), mat.gunmetal, g, toward * 1.7, 5.1, 0, 0, 0, Math.PI / 2);
  const head = new THREE.Group();
  add(G.rbox(0.3, 0.9, 0.26, 0.04), mat.polymer, head, 0, 0, 0);
  add(G.sph(0.09, 10, 8), mat.hazardRed, head, 0, 0.27, 0.12);
  add(G.sph(0.09, 10, 8), mat.polymer, head, 0, 0, 0.12);
  add(G.sph(0.09, 10, 8), mat.polymer, head, 0, -0.27, 0.12);
  head.position.set(toward * 3.2, 4.6, 0);
  head.rotation.z = toward * 0.25;
  g.add(head);
  return g;
}

function crystalCluster(mat: Materials, r: Rng, scale: number) {
  const g = new THREE.Group();
  const n = 4 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) {
    const hgt = (0.5 + r() * 1.6) * scale;
    const rad = (0.08 + r() * 0.16) * scale;
    const a = r() * Math.PI * 2;
    const lean = r() * 0.7;
    const c = add(G.cone(1, 1, 5), mat.crystal, g, Math.cos(a) * rad * 1.6, hgt * 0.42, Math.sin(a) * rad * 1.6, Math.cos(a) * lean, 0, -Math.sin(a) * lean);
    c.scale.set(rad, hgt, rad);
    c.castShadow = false;
  }
  add(G.rock(0.3 * scale, 9, 1, 0.4, false), mat.shade, g, 0, 0.08, 0);
  return g;
}

/* ------------------------------------------------------------------ */
/* Void gate                                                           */
/* ------------------------------------------------------------------ */

function portalShader() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpen: { value: 1 } },
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uOpen; varying vec2 vUv;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5; float s = 0.0; for (int i = 0; i < 5; i++){ s += noise(p)*a; p = p*2.1+3.1; a *= 0.5; } return s; }
      void main(){
        vec2 uv = vUv - 0.5;
        float r = length(uv) * 2.0;
        float a = atan(uv.y, uv.x);
        float twist = a + r * 3.5 - uTime * 0.55;
        vec2 q = vec2(cos(twist), sin(twist)) * (r * 2.2 + 0.4) + vec2(0.0, uTime * 0.2);
        float n = fbm(q * 1.7);
        float n2 = fbm(q * 4.0 - uTime * 0.35);
        float arms = pow(n, 1.5) * 1.7 + n2 * 0.35;
        float edge = smoothstep(1.0, 0.82, r);
        float rim = smoothstep(0.62, 0.98, r) * edge;
        float core = smoothstep(0.5, 0.0, r);
        vec3 deep = vec3(0.0, 0.03, 0.06);
        vec3 teal = vec3(0.1, 0.95, 0.88);
        vec3 hot = vec3(1.0, 0.45, 0.1);
        vec3 col = mix(deep, teal, arms * (0.35 + rim));
        col = mix(col, hot, pow(n2, 3.0) * rim * 1.4);
        col += teal * rim * 1.6;
        col = mix(col, vec3(0.0), core * 0.85);
        col += vec3(0.6, 1.0, 0.98) * pow(max(0.0, 1.0 - abs(r - 0.28) * 9.0), 3.0) * (0.5 + 0.5 * sin(uTime * 3.0)) * 0.4;
        gl_FragColor = vec4(col * (0.4 + 0.9 * uOpen), edge * (0.55 + 0.45 * uOpen));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function voidGate(mat: Materials, r: Rng) {
  const g = new THREE.Group();
  const stat = new THREE.Group();
  const R = 3.3;
  const cy = 3.9;
  // stepped dais
  add(G.cyl(5.4, 5.8, 0.22, 10), mat.concreteDark, stat, 0, 0.11, 0);
  add(G.cyl(4.4, 4.7, 0.22, 10), mat.concreteDark, stat, 0, 0.33, 0);
  // arch of fused obsidian blocks
  const N = 18;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + 0.1;
    const s = 0.62 + r() * 0.26;
    const blk = add(G.rock(s, 20 + (i % 6), 1, 0.32, false), mat.shade, stat, Math.cos(a) * R, cy + Math.sin(a) * R, 0, r(), r(), a);
    blk.scale.set(1, 1.25, 0.9);
    if (i % 3 === 0) {
      const spike = add(G.cone(0.2, 1.5 + r() * 1.3, 5), mat.shade, stat, Math.cos(a) * (R + 0.9), cy + Math.sin(a) * (R + 0.9), 0, 0, 0, a - Math.PI / 2);
      spike.scale.z = 0.7;
    }
  }
  // old human containment pylons + hazard skirts
  for (const sx of [-1, 1]) {
    add(G.rbox(1.1, 6.4, 1.1, 0.06), mat.metal, stat, sx * 4.9, 3.2, 0.3);
    add(G.box(1.14, 0.5, 1.14), mat.hazard, stat, sx * 4.9, 1.2, 0.3);
    add(G.rbox(1.4, 0.5, 1.4, 0.05), mat.gunmetal, stat, sx * 4.9, 0.25, 0.3);
    add(G.rbox(1.3, 0.4, 1.3, 0.05), mat.gunmetal, stat, sx * 4.9, 6.5, 0.3);
    const strip = add(G.box(0.1, 4.4, 0.06), mat.neon, stat, sx * 4.9, 3.6, 0.87);
    strip.castShadow = false;
    // containment arm reaching for the ring
    add(G.box(1.5, 0.22, 0.3), mat.steel, stat, sx * 4.0, 5.9, 0.3, 0, 0, sx * 0.5);
    add(G.cyl(0.05, 0.05, 2.2, 6), mat.rubber, stat, sx * 4.3, 2.2, 0.9, 0.2, 0, sx * 0.3);
  }
  const baked = bakeStatic(stat);
  g.add(baked);
  // inner rings (animated) + portal membrane
  const ring1 = new THREE.Mesh(G.torus(R - 0.5, 0.07, 8, 64), mat.voidCore);
  ring1.position.y = cy;
  g.add(ring1);
  const ring2 = new THREE.Mesh(G.torus(R - 0.95, 0.04, 6, 48, Math.PI * 1.5), mat.voidCore);
  ring2.position.y = cy;
  g.add(ring2);
  const portal = portalShader();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(R - 0.2, 48), portal);
  disc.position.set(0, cy, -0.05);
  g.add(disc);
  return { g, portal, rings: [ring1, ring2] };
}

/* ------------------------------------------------------------------ */
/* Assembly                                                            */
/* ------------------------------------------------------------------ */

export function buildWorld(level: Level, mat: Materials): World {
  const r = rng(20172);
  const root = new THREE.Group();
  const lights: Emitter[] = [];
  const fires: World["fires"] = [];
  const smokes: World["smokes"] = [];

  // ground: UVs in world metres so the street shader and tiling line up
  const gg = new THREE.PlaneGeometry(260, 300, 1, 1);
  gg.rotateX(-Math.PI / 2);
  gg.translate(0, 0, -44);
  const gp = gg.attributes.position as THREE.BufferAttribute;
  const gu = gg.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < gp.count; i++) gu.setXY(i, gp.getX(i), gp.getZ(i));
  const ground = new THREE.Mesh(gg, mat.ground);
  ground.receiveShadow = true;
  root.add(ground);

  const props = new THREE.Group();
  root.add(buildBuildings(level, mat, props, r));

  let carN = 0;
  for (const b of level.boxes) {
    const x = cx(b);
    const z = cz(b);
    let o: THREE.Object3D | null = null;
    if (b.deco === "cover") o = jerseyBarrier(bw(b), bd(b), bh(b), mat, r);
    else if (b.deco === "crate") o = crate(bw(b), bh(b), bd(b), mat, r);
    else if (b.deco === "container") o = container(bw(b), bh(b), bd(b), mat, r);
    else if (b.deco === "pillar") o = pillar(bw(b), bh(b), mat, r);
    else if (b.deco === "car") {
      o = car(mat, r, carN++);
      o.rotation.y = (r() - 0.5) * 0.16 + (carN % 2 ? Math.PI : 0);
    } else if (b.deco === "deck") {
      props.add(overpassDeck(b, mat));
      continue;
    } else if (b.deco === "wreck") {
      o = dropship(mat);
      o.rotation.y = 0.1;
      smokes.push({ x: x - 0.4, y: 2.4, z: z + 2.9 });
      lights.push({ x: x - 1.4, y: 2.0, z: z + 3.2, color: 0xff7a2a, intensity: 14, range: 9, flicker: 0.5 });
      fires.push({ x: x - 1.3, y: 1.9, z: z + 2.9, s: 0.9 });
    }
    if (o) {
      o.position.x = x;
      o.position.z = z;
      props.add(o);
    }
  }

  level.lamps.forEach(([x, z], i) => {
    const toward = x < 0 ? 1 : -1;
    const working = i % 4 !== 2;
    const l = lamp(mat, toward, working);
    l.position.set(x, 0, z);
    l.rotation.z = (r() - 0.5) * 0.06;
    props.add(l);
    if (working)
      lights.push({ x: x + toward * 1.34, y: 6.2, z, color: 0xffa860, intensity: 60, range: 17, flicker: i % 3 === 1 ? 0.35 : 0.04 });
  });
  for (const [x, z] of level.barrels) {
    const d = fireDrum(mat);
    d.position.set(x, 0, z);
    d.rotation.y = r() * 6;
    props.add(d);
    fires.push({ x, y: 0.82, z, s: 0.62 });
    lights.push({ x, y: 1.35, z, color: 0xff7a2a, intensity: 10, range: 8, flicker: 0.55 });
  }
  for (const [x, z] of level.rubble) {
    const rb = rubble(mat, r);
    rb.position.set(x, 0, z);
    rb.rotation.y = r() * 6;
    props.add(rb);
  }

  // street furniture hugging the walls
  const furniture: [THREE.Object3D, number, number, number][] = [
    [dumpster(mat), -16.6, -18, Math.PI / 2],
    [dumpster(mat), 16.9, -24, -Math.PI / 2],
    [dumpster(mat), -7.2, -42.5, Math.PI / 2],
    [dumpster(mat), 12.1, -66, -Math.PI / 2],
    [trafficLight(mat, 1), -7.4, -10.6, 0],
    [trafficLight(mat, -1), 7.4, -45.4, 0],
  ];
  for (const [o, x, z, ry] of furniture) {
    o.position.set(x, 0, z);
    o.rotation.y = ry;
    props.add(o);
  }
  // trash bags + scattered slabs
  for (let i = 0; i < 26; i++) {
    const side = r() < 0.5 ? -1 : 1;
    const z = 20 - r() * 124;
    const half = z > -10 ? 17 : z > -60 ? 7.3 : z > -84 ? 12.2 : 15;
    const bag = add(G.rock(0.3 + r() * 0.16, 30 + (i % 4), 1, 0.25, true), mat.polymer, props, side * (half - r() * 0.5), 0.2, z, 0, r() * 6, 0, 1, 0.75, 1);
    bag.castShadow = true;
  }
  // sagging cables strung across the canyon
  for (const [z, x0, x1, y] of [
    [-16, -8, 8, 8.4],
    [-27, -8, 8, 10.2],
    [-36, -8, 8, 7.6],
    [-67, -13, 13, 9.4],
    [-80, -13, 13, 8.2],
    [-2, -18, 18, 11.5],
  ]) {
    const pts: THREE.Vector3[] = [];
    const sag = 1.2 + r() * 1.6;
    const dz = (r() - 0.5) * 5;
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      pts.push(new THREE.Vector3(x0 + (x1 - x0) * t, y - Math.sin(t * Math.PI) * sag, z + dz * t));
    }
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.025, 4), mat.rubber);
    tube.castShadow = false;
    props.add(tube);
  }

  // void corruption thickens toward the gate
  for (let i = 0; i < 38; i++) {
    const t = Math.pow(r(), 0.55);
    const z = -30 - t * 79;
    const half = z > -60 ? 7.6 : z > -84 ? 12.6 : 15.6;
    const wallHug = r() < 0.6;
    const x = wallHug ? (r() < 0.5 ? -1 : 1) * (half - r() * 0.4) : (r() - 0.5) * half * 1.7;
    if (!wallHug && Math.abs(x) < 3.2) continue;
    const c = crystalCluster(mat, r, 0.5 + t * 1.1);
    c.position.set(x, 0, z);
    c.rotation.y = r() * 6;
    props.add(c);
  }
  for (const [x, z, s] of [
    [-6.5, -106, 2.2],
    [6.8, -105.6, 2.4],
    [-9.5, -108, 1.8],
    [9.6, -108.2, 1.6],
  ]) {
    const c = crystalCluster(mat, r, s);
    c.position.set(x, 0, z);
    props.add(c);
  }

  bakeStatic(props, root);

  // lamp light shafts (additive cones, not baked)
  const shaftTex = makeShaftSprite();
  const shaftMat = new THREE.MeshBasicMaterial({
    map: shaftTex,
    color: 0xffa860,
    transparent: true,
    opacity: 0.11,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  for (const l of lights) {
    if (l.y < 5) continue;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 6.2, 20, 1, true), shaftMat);
    cone.position.set(l.x, 3.2, l.z);
    cone.renderOrder = 5;
    root.add(cone);
  }

  const gate = voidGate(mat, r);
  gate.g.position.set(level.gate.x, 0, level.gate.z);
  root.add(gate.g);
  lights.push({ x: level.gate.x, y: 4.2, z: level.gate.z + 2.5, color: 0x22d3ee, intensity: 90, range: 34, flicker: 0.12 });

  return { root, lights, fires, smokes, gate: gate.g, portal: gate.portal, gateRings: gate.rings };
}
