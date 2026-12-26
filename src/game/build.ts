import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { rng } from "./textures";

/** Geometry cache: primitives are shared between every mesh that asks for the same shape. */
const cache = new Map<string, THREE.BufferGeometry>();
function cached<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = cache.get(key);
  if (!g) {
    g = make();
    cache.set(key, g);
  }
  return g as T;
}
const k = (...n: (number | string)[]) => n.map((v) => (typeof v === "number" ? v.toFixed(3) : v)).join(":");

export const G = {
  box: (w: number, h: number, d: number) => cached(k("b", w, h, d), () => new THREE.BoxGeometry(w, h, d)),
  rbox: (w: number, h: number, d: number, r = 0.02, seg = 2) =>
    cached(k("rb", w, h, d, r, seg), () => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2))),
  cyl: (rt: number, rb: number, h: number, seg = 16, open = false) =>
    cached(k("c", rt, rb, h, seg, open ? 1 : 0), () => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open)),
  cap: (r: number, len: number, seg = 12) =>
    cached(k("cp", r, len, seg), () => new THREE.CapsuleGeometry(r, len, 6, seg)),
  sph: (r: number, ws = 16, hs = 12) => cached(k("s", r, ws, hs), () => new THREE.SphereGeometry(r, ws, hs)),
  cone: (r: number, h: number, seg = 10) => cached(k("cn", r, h, seg), () => new THREE.ConeGeometry(r, h, seg)),
  torus: (r: number, t: number, rs = 10, ts = 32, arc = Math.PI * 2) =>
    cached(k("t", r, t, rs, ts, arc), () => new THREE.TorusGeometry(r, t, rs, ts, arc)),
  ico: (r: number, detail = 0) => cached(k("i", r, detail), () => new THREE.IcosahedronGeometry(r, detail)),
  octa: (r: number) => cached(k("o", r), () => new THREE.OctahedronGeometry(r, 0)),
  /** Noise-displaced icosphere: rocks, carapace, organic lumps. */
  rock: (r: number, seed: number, detail = 1, jag = 0.3, smooth = true) =>
    cached(k("rk", r, seed, detail, jag, smooth ? 1 : 0), () => makeRock(r, seed, detail, jag, smooth)),
  lathe: (key: string, pts: [number, number][], seg = 20) =>
    cached("l:" + key + ":" + seg, () => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg)),
};

function hash3(x: number, y: number, z: number, seed: number) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 13.37) * 43758.5453;
  return s - Math.floor(s);
}

function makeRock(r: number, seed: number, detail: number, jag: number, smooth: boolean) {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(r, detail);
  g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = v.clone().normalize();
    const q = 2.2;
    const d =
      hash3(Math.round(n.x * q), Math.round(n.y * q), Math.round(n.z * q), seed) * 0.6 +
      hash3(Math.round(n.x * 9), Math.round(n.y * 9), Math.round(n.z * 9), seed + 1) * 0.4;
    v.multiplyScalar(1 + (d - 0.5) * 2 * jag);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  if (!smooth) g = g.toNonIndexed();
  g.computeVertexNormals();
  // spherical UVs so textures still wrap sensibly
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    uv[i * 2] = Math.atan2(v.z, v.x) / (Math.PI * 2) + 0.5;
    uv[i * 2 + 1] = Math.asin(Math.max(-1, Math.min(1, v.y))) / Math.PI + 0.5;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

export function add(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  parent: THREE.Object3D,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  if (sx !== 1 || sy !== 1 || sz !== 1) m.scale.set(sx, sy, sz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function bone(parent: THREE.Object3D, name: string, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function prep(geo: THREE.BufferGeometry, m: THREE.Matrix4) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes)) {
    if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  g.applyMatrix4(m);
  if (m.determinant() < 0) {
    for (const name of ["position", "normal", "uv"]) {
      const a = g.attributes[name] as THREE.BufferAttribute;
      const n = a.itemSize;
      const arr = a.array as Float32Array;
      for (let i = 0; i < a.count; i += 3) {
        for (let c = 0; c < n; c++) {
          const t = arr[(i + 1) * n + c];
          arr[(i + 1) * n + c] = arr[(i + 2) * n + c];
          arr[(i + 2) * n + c] = t;
        }
      }
    }
  }
  g.morphAttributes = {};
  return g;
}

/** Project UVs from world-space position so tiling textures keep a constant texel density. */
export function boxUV(g: THREE.BufferGeometry, scale: number) {
  const p = g.attributes.position as THREE.BufferAttribute;
  const n = g.attributes.normal as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, p.getX(i) * scale, p.getZ(i) * scale);
    else if (ax >= az) uv.setXY(i, p.getZ(i) * scale, p.getY(i) * scale);
    else uv.setXY(i, p.getX(i) * scale, p.getY(i) * scale);
  }
  uv.needsUpdate = true;
}

function mergeBucket(list: { geo: THREE.BufferGeometry; m: THREE.Matrix4 }[]) {
  const parts = list.map((l) => prep(l.geo, l.m));
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (parts.length > 1) for (const p of parts) p.dispose();
  return merged;
}

/**
 * Collapse a prop hierarchy into one mesh per material (in the root's local
 * space). Lights, sprites and anything flagged `userData.keep` survive as-is.
 */
export function bakeStatic(root: THREE.Object3D, into?: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<string, { mat: THREE.Material; cast: boolean; list: { geo: THREE.BufferGeometry; m: THREE.Matrix4 }[] }>();
  const keep: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o === root) return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !mesh.userData.keep && !(mesh as unknown as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(mesh.material)) {
      const mat = mesh.material as THREE.Material;
      const key = mat.uuid + (mesh.castShadow ? "c" : "n");
      let b = buckets.get(key);
      if (!b) {
        b = { mat, cast: mesh.castShadow, list: [] };
        buckets.set(key, b);
      }
      b.list.push({ geo: mesh.geometry, m: new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld) });
    } else if (!(o as THREE.Group).isGroup || o.userData.keep) {
      let p = o.parent;
      let nested = false;
      while (p && p !== root) {
        if (keep.includes(p)) nested = true;
        p = p.parent;
      }
      if (!nested) keep.push(o);
    }
  });
  const out = into ?? new THREE.Group();
  if (!into) {
    out.position.copy(root.position);
    out.quaternion.copy(root.quaternion);
    out.scale.copy(root.scale);
  }
  const toOut = into ? root.matrixWorld : null;
  for (const b of buckets.values()) {
    const geo = mergeBucket(b.list);
    if (toOut) geo.applyMatrix4(toOut);
    const s = b.mat.userData.uvScale as number | undefined;
    if (s) boxUV(geo, s);
    const m = new THREE.Mesh(geo, b.mat);
    m.castShadow = b.cast;
    m.receiveShadow = true;
    out.add(m);
  }
  for (const o of keep) {
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    if (toOut) m.premultiply(toOut);
    o.removeFromParent();
    m.decompose(o.position, o.quaternion, o.scale);
    out.add(o);
  }
  return out;
}

/** Merge each bone's direct meshes per material so a rig costs a few draws per joint. */
export function bakeBones(root: THREE.Object3D) {
  const visit = (g: THREE.Object3D) => {
    const meshes: THREE.Mesh[] = [];
    for (const c of [...g.children]) {
      const m = c as THREE.Mesh;
      if (m.isMesh && !m.userData.keep && !Array.isArray(m.material)) meshes.push(m);
      else visit(c);
    }
    if (meshes.length < 2) return;
    const buckets = new Map<THREE.Material, THREE.Mesh[]>();
    for (const m of meshes) {
      const mat = m.material as THREE.Material;
      const l = buckets.get(mat);
      if (l) l.push(m);
      else buckets.set(mat, [m]);
    }
    for (const [mat, list] of buckets) {
      if (list.length < 2) continue;
      const geo = mergeBucket(
        list.map((m) => {
          m.updateMatrix();
          return { geo: m.geometry, m: m.matrix.clone() };
        }),
      );
      for (const m of list) g.remove(m);
      const merged = new THREE.Mesh(geo, mat);
      merged.castShadow = true;
      merged.receiveShadow = true;
      g.add(merged);
    }
  };
  visit(root);
  return root;
}

/** Hand-rolled quad soup for the big architectural shells. */
export class QuadBuilder {
  private p: number[] = [];
  private n: number[] = [];
  private u: number[] = [];

  quad(v: number[][], nrm: number[], uv: number[][]) {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.p.push(v[i][0], v[i][1], v[i][2]);
      this.n.push(nrm[0], nrm[1], nrm[2]);
      this.u.push(uv[i][0], uv[i][1]);
    }
  }

  tri(v: number[][], nrm: number[], uv: number[][]) {
    for (let i = 0; i < 3; i++) {
      this.p.push(v[i][0], v[i][1], v[i][2]);
      this.n.push(nrm[0], nrm[1], nrm[2]);
      this.u.push(uv[i][0], uv[i][1]);
    }
  }

  /** Wall on a constant-x plane facing `dir` (±1). y1a/y1b allow a sloped top edge. */
  wallX(x: number, z0: number, z1: number, y0: number, y1a: number, y1b: number, dir: number, tu: number, tv: number, vBase = 0) {
    const U = (z: number) => (-dir * z) / tu;
    const V = (y: number) => (y - vBase) / tv;
    const a = dir > 0 ? z1 : z0;
    const b = dir > 0 ? z0 : z1;
    const ya = dir > 0 ? y1b : y1a;
    const yb = dir > 0 ? y1a : y1b;
    this.quad(
      [
        [x, y0, a],
        [x, y0, b],
        [x, yb, b],
        [x, ya, a],
      ],
      [dir, 0, 0],
      [
        [U(a), V(y0)],
        [U(b), V(y0)],
        [U(b), V(yb)],
        [U(a), V(ya)],
      ],
    );
  }

  /** Wall on a constant-z plane facing `dir` (±1). */
  wallZ(z: number, x0: number, x1: number, y0: number, y1a: number, y1b: number, dir: number, tu: number, tv: number, vBase = 0) {
    const U = (x: number) => (dir * x) / tu;
    const V = (y: number) => (y - vBase) / tv;
    const a = dir > 0 ? x0 : x1;
    const b = dir > 0 ? x1 : x0;
    const ya = dir > 0 ? y1a : y1b;
    const yb = dir > 0 ? y1b : y1a;
    this.quad(
      [
        [a, y0, z],
        [b, y0, z],
        [b, yb, z],
        [a, ya, z],
      ],
      [0, 0, dir],
      [
        [U(a), V(y0)],
        [U(b), V(y0)],
        [U(b), V(yb)],
        [U(a), V(ya)],
      ],
    );
  }

  top(minx: number, maxx: number, minz: number, maxz: number, y: number, s: number) {
    this.quad(
      [
        [minx, y, maxz],
        [maxx, y, maxz],
        [maxx, y, minz],
        [minx, y, minz],
      ],
      [0, 1, 0],
      [
        [minx * s, maxz * s],
        [maxx * s, maxz * s],
        [maxx * s, minz * s],
        [minx * s, minz * s],
      ],
    );
  }

  get empty() {
    return this.p.length === 0;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(this.u), 2));
    g.computeBoundingSphere();
    return g;
  }
}

export { rng };

export type PlateOpts = {
  /** Length along the limb; the plate hangs from y = 0 down to y = -len. */
  len: number;
  /** Radius at the top and bottom edge. */
  r0: number;
  r1: number;
  /** Angular span in radians, centred on `center` (0 = front / +z, PI/2 = +x). */
  arc: number;
  center?: number;
  sx?: number;
  sz?: number;
  thick?: number;
  segU?: number;
  segV?: number;
  /** Extra radius in metres at (u, v): u runs -1..1 across the arc, v runs 0..1 down the plate. */
  shape?: (u: number, v: number) => number;
  /** Height offsets that contour the top and bottom edges. */
  top?: (u: number) => number;
  bot?: (u: number) => number;
  /** Explicit crease positions (u in -1..1, v in 0..1): the surface is flat between them. */
  u?: number[];
  v?: number[];
  /** Hard-edged facets with a single chamfer instead of a rolled edge. */
  flat?: boolean;
};

/**
 * Sculpted armour plate: a curved shell wrapped around a limb whose surface
 * and outline are free-form, with a rolled edge that tucks back to the body
 * so it reads as a solid formed plate rather than a sleeve.
 */
export function plate(o: PlateOpts) {
  const center = o.center ?? 0;
  const sx = o.sx ?? 1;
  const sz = o.sz ?? 1;
  const thick = o.thick ?? 0.012;
  const nu = o.segU ?? 16;
  const nv = o.segV ?? 10;
  const rAvg = Math.max(0.01, (o.r0 + o.r1) / 2 + 0.02);
  const eu = Math.min(0.28, (thick * 1.5) / ((o.arc / 2) * rAvg)) / 2;
  const ev = Math.min(0.28, (thick * 1.5) / o.len);
  const samples = (n: number, e: number) => {
    const out = [0, e * 0.3, e * 0.65, e];
    for (let i = 1; i < n; i++) out.push(e + ((1 - 2 * e) * i) / n);
    out.push(1 - e, 1 - e * 0.65, 1 - e * 0.3, 1);
    return out;
  };
  const creased = (list: number[] | undefined, n: number, e: number) => {
    if (!list && !o.flat) return samples(n, e);
    const inner = list ?? Array.from({ length: n + 1 }, (_, i) => i / n);
    return [0, e, ...inner.filter((t) => t > e * 1.6 && t < 1 - e * 1.6), 1 - e, 1];
  };
  const us = creased(o.u?.map((x) => (x + 1) / 2), nu, eu);
  const vs = creased(o.v, nv, ev);
  // quarter-round edge profile
  const roll = (t: number, e: number) => {
    const x = Math.min(1, Math.min(t, 1 - t) / e);
    return 1 - Math.sqrt(Math.max(0, 1 - (1 - x) * (1 - x)));
  };
  const pos: number[] = [];
  const uv: number[] = [];
  for (const tu of us) {
    const u = tu * 2 - 1;
    const a = center + (u * o.arc) / 2;
    const yT = o.top ? o.top(u) : 0;
    const yB = -o.len + (o.bot ? o.bot(u) : 0);
    for (const v of vs) {
      const drop = thick * Math.max(roll(tu, eu), roll(v, ev));
      const r = Math.max(0.001, o.r0 + (o.r1 - o.r0) * v + (o.shape ? o.shape(u, v) : 0) - drop);
      pos.push(Math.sin(a) * r * sx, yT + (yB - yT) * v, Math.cos(a) * r * sz);
      uv.push(tu, 1 - v);
    }
  }
  const idx: number[] = [];
  const NV = vs.length;
  for (let i = 0; i < us.length - 1; i++) {
    for (let j = 0; j < NV - 1; j++) {
      const a = i * NV + j;
      const b = a + 1;
      const c = a + NV;
      const d = c + 1;
      idx.push(a, b, c, c, b, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  if (o.flat) {
    // one normal per quad, so each facet reads as a single flat plane of metal
    const f = g.toNonIndexed();
    f.computeVertexNormals();
    const nr = f.getAttribute("normal") as THREE.BufferAttribute;
    for (let i = 0; i < nr.count; i += 6) {
      let x = nr.getX(i) + nr.getX(i + 3);
      let y = nr.getY(i) + nr.getY(i + 3);
      let z = nr.getZ(i) + nr.getZ(i + 3);
      const l = Math.hypot(x, y, z) || 1;
      x /= l;
      y /= l;
      z /= l;
      for (let k = 0; k < 6; k++) nr.setXYZ(i + k, x, y, z);
    }
    g.dispose();
    return f;
  }
  g.computeVertexNormals();
  return g;
}

const flatCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
/** Faceted copy of a geometry: every triangle gets its own normal. */
export function flat(geo: THREE.BufferGeometry) {
  let f = flatCache.get(geo);
  if (!f) {
    f = geo.index ? geo.toNonIndexed() : geo.clone();
    f.computeVertexNormals();
    flatCache.set(geo, f);
  }
  return f;
}
