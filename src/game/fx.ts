import * as THREE from "three";
import { G, add, bakeStatic } from "./build";
import type { Materials } from "./materials";
import { makeBulletHoleDecal, makeFlashSprite, makeGlowSprite, makeRingSprite, makeScorchDecal } from "./textures";
import type { Rarity } from "./types";
import type { Emitter } from "./world";

const Z = new THREE.Vector3(0, 0, 1);
const tmp = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const tmpS = new THREE.Vector3();

/* Tracers -------------------------------------------------------------- */

export class Tracers {
  private pool: { m: THREE.Mesh; life: number; max: number }[] = [];
  private next = 0;
  constructor(scene: THREE.Scene, n = 28) {
    const geo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
    geo.rotateX(Math.PI / 2);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
      );
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.pool.push({ m, life: 0, max: 1 });
    }
  }
  fire(from: THREE.Vector3, to: THREE.Vector3, color = 0xffd9a0, width = 0.012, life = 0.07) {
    const t = this.pool[this.next];
    this.next = (this.next + 1) % this.pool.length;
    const len = from.distanceTo(to);
    if (len < 0.3) return;
    t.m.position.copy(from).lerp(to, 0.5);
    t.m.quaternion.setFromUnitVectors(Z, tmp.subVectors(to, from).divideScalar(len));
    t.m.scale.set(width, width, len);
    (t.m.material as THREE.MeshBasicMaterial).color.setHex(color);
    t.m.visible = true;
    t.life = t.max = life;
  }
  update(dt: number) {
    for (const t of this.pool) {
      if (t.life <= 0) continue;
      t.life -= dt;
      if (t.life <= 0) t.m.visible = false;
      else (t.m.material as THREE.MeshBasicMaterial).opacity = (t.life / t.max) * 0.9;
    }
  }
  clear() {
    for (const t of this.pool) {
      t.life = 0;
      t.m.visible = false;
    }
  }
}

/* Muzzle flash --------------------------------------------------------- */

export class MuzzleFlash {
  group = new THREE.Group();
  private life = 0;
  private mat: THREE.MeshBasicMaterial;
  constructor(scene: THREE.Scene) {
    this.mat = new THREE.MeshBasicMaterial({
      map: makeFlashSprite(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mat);
    this.group.add(face);
    for (const r of [0, Math.PI / 2]) {
      const g = new THREE.PlaneGeometry(1.5, 0.55);
      g.translate(0.55, 0, 0);
      const p = new THREE.Mesh(g, this.mat);
      p.rotation.set(r, -Math.PI / 2, 0, "YXZ");
      this.group.add(p);
    }
    this.group.visible = false;
    scene.add(this.group);
  }
  show(pos: THREE.Vector3, dir: THREE.Vector3, scale: number) {
    this.group.position.copy(pos);
    this.group.quaternion.setFromUnitVectors(Z, dir);
    this.group.rotateZ(Math.random() * Math.PI);
    this.group.scale.setScalar(scale * (0.8 + Math.random() * 0.5));
    this.group.visible = true;
    this.life = 0.045;
    this.mat.opacity = 1;
  }
  update(dt: number) {
    if (this.life <= 0) return;
    this.life -= dt;
    this.mat.opacity = Math.max(0, this.life / 0.045);
    if (this.life <= 0) this.group.visible = false;
  }
}

/* Shell casings -------------------------------------------------------- */

type Shell = { x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; spin: number; life: number; red: boolean };

export class Shells {
  private mesh: THREE.InstancedMesh;
  private list: Shell[] = [];
  private n: number;
  onBounce: (() => void) | null = null;
  constructor(scene: THREE.Scene, mat: Materials, n = 48) {
    this.n = n;
    const geo = new THREE.CylinderGeometry(0.008, 0.008, 0.032, 6);
    this.mesh = new THREE.InstancedMesh(geo, mat.brass, n);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    scene.add(this.mesh);
  }
  eject(pos: THREE.Vector3, vx: number, vy: number, vz: number, big = false) {
    if (this.list.length >= this.n) this.list.shift();
    this.list.push({ x: pos.x, y: pos.y, z: pos.z, vx, vy, vz, rx: Math.random() * 6, ry: Math.random() * 6, spin: 14 + Math.random() * 16, life: 5, red: big });
  }
  update(dt: number) {
    let i = 0;
    for (const s of this.list) {
      s.life -= dt;
      if (s.y > 0.012 || s.vy > 0) {
        s.vy -= 16 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        s.rx += s.spin * dt;
        if (s.y <= 0.012) {
          s.y = 0.012;
          if (Math.abs(s.vy) > 1.2) {
            s.vy *= -0.38;
            s.vx *= 0.5;
            s.vz *= 0.5;
            this.onBounce?.();
          } else {
            s.vy = 0;
            s.vx = s.vz = 0;
            s.rx = Math.PI / 2;
          }
        }
      }
      tmpQ.setFromEuler(new THREE.Euler(s.rx, s.ry, 0));
      const sc = s.red ? 1.9 : 1;
      tmpM.compose(tmp.set(s.x, s.y, s.z), tmpQ, tmpS.set(sc, sc * (s.life < 0.5 ? s.life * 2 : 1), sc));
      this.mesh.setMatrixAt(i++, tmpM);
    }
    this.list = this.list.filter((s) => s.life > 0);
    this.mesh.count = Math.min(i, this.list.length);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() {
    this.list.length = 0;
    this.mesh.count = 0;
  }
}

/* Decals --------------------------------------------------------------- */

export class Decals {
  private holes: THREE.InstancedMesh;
  private hi = 0;
  private hn = 0;
  private scorch: { m: THREE.Mesh; life: number }[] = [];
  private scorchMat: THREE.MeshBasicMaterial;
  private scene: THREE.Scene;
  private scorchGeo: THREE.PlaneGeometry;
  constructor(scene: THREE.Scene, max = 96) {
    this.scene = scene;
    const hm = new THREE.MeshBasicMaterial({
      map: makeBulletHoleDecal(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.holes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), hm, max);
    this.holes.count = 0;
    this.holes.frustumCulled = false;
    scene.add(this.holes);
    this.scorchMat = new THREE.MeshBasicMaterial({
      map: makeScorchDecal(12),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.scorchGeo = new THREE.PlaneGeometry(2, 2);
    this.scorchGeo.rotateX(-Math.PI / 2);
  }
  hole(p: THREE.Vector3, n: THREE.Vector3, size = 0.11) {
    const max = this.holes.instanceMatrix.count;
    tmpQ.setFromUnitVectors(Z, n);
    tmpQ.multiply(new THREE.Quaternion().setFromAxisAngle(Z, Math.random() * 6));
    const s = size * (0.7 + Math.random() * 0.7);
    tmpM.compose(tmp.copy(p).addScaledVector(n, 0.012), tmpQ, tmpS.set(s, s, s));
    this.holes.setMatrixAt(this.hi, tmpM);
    this.hi = (this.hi + 1) % max;
    this.hn = Math.min(max, this.hn + 1);
    this.holes.count = this.hn;
    this.holes.instanceMatrix.needsUpdate = true;
  }
  stamp(x: number, z: number, r: number, life = 40) {
    let s = this.scorch.find((c) => c.life <= 0);
    if (!s) {
      if (this.scorch.length >= 20) s = this.scorch.reduce((a, b) => (a.life < b.life ? a : b));
      else {
        const m = new THREE.Mesh(this.scorchGeo, this.scorchMat.clone());
        m.renderOrder = 1;
        this.scene.add(m);
        s = { m, life: 0 };
        this.scorch.push(s);
      }
    }
    s.life = life;
    s.m.position.set(x, 0.02 + Math.random() * 0.01, z);
    s.m.rotation.y = Math.random() * 6;
    s.m.scale.setScalar(r);
    s.m.visible = true;
  }
  update(dt: number) {
    for (const s of this.scorch) {
      if (s.life <= 0) continue;
      s.life -= dt;
      (s.m.material as THREE.MeshBasicMaterial).opacity = Math.min(0.9, s.life * 0.3);
      if (s.life <= 0) s.m.visible = false;
    }
  }
  clear() {
    this.hi = this.hn = 0;
    this.holes.count = 0;
    for (const s of this.scorch) {
      s.life = 0;
      s.m.visible = false;
    }
  }
}

/* Shockwaves ----------------------------------------------------------- */

export class Shockwaves {
  private pool: { m: THREE.Mesh; life: number; max: number; r: number }[] = [];
  constructor(scene: THREE.Scene, n = 8) {
    const tex = makeRingSprite();
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }),
      );
      m.visible = false;
      m.renderOrder = 6;
      scene.add(m);
      this.pool.push({ m, life: 0, max: 1, r: 1 });
    }
  }
  emit(x: number, y: number, z: number, r: number, color: number, life = 0.45) {
    const s = this.pool.find((p) => p.life <= 0) ?? this.pool[0];
    s.m.position.set(x, y, z);
    (s.m.material as THREE.MeshBasicMaterial).color.setHex(color);
    s.life = s.max = life;
    s.r = r;
    s.m.visible = true;
    s.m.scale.setScalar(0.1);
  }
  update(dt: number) {
    for (const s of this.pool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      const k = 1 - Math.max(0, s.life) / s.max;
      s.m.scale.setScalar(0.2 + s.r * (1 - (1 - k) * (1 - k)));
      (s.m.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.9;
      if (s.life <= 0) s.m.visible = false;
    }
  }
  clear() {
    for (const s of this.pool) {
      s.life = 0;
      s.m.visible = false;
    }
  }
}

/* Fire ----------------------------------------------------------------- */

const FIRE_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying float vSeed;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5; float s = 0.0; for (int i = 0; i < 4; i++){ s += noise(p)*a; p = p*2.1+1.7; a *= 0.5; } return s; }
void main(){
  vec2 uv = vUv;
  float t = uTime * 1.9 + vSeed * 10.0;
  float n = fbm(vec2(uv.x * 3.2 + vSeed * 7.0, uv.y * 2.6 - t));
  float n2 = fbm(vec2(uv.x * 7.0 - vSeed, uv.y * 5.0 - t * 1.6));
  float x = (uv.x - 0.5) * 2.0;
  x += (n - 0.5) * 0.7 * uv.y;
  float shape = 1.0 - abs(x) / mix(0.85, 0.12, pow(uv.y, 0.8));
  float flame = clamp(shape, 0.0, 1.0) * (1.0 - uv.y * uv.y) * smoothstep(0.0, 0.1, uv.y);
  flame *= 0.55 + n * 0.9 + n2 * 0.35;
  float a = smoothstep(0.22, 0.6, flame);
  vec3 col = mix(vec3(1.0, 0.24, 0.02), vec3(1.0, 0.72, 0.2), smoothstep(0.4, 0.9, flame));
  col = mix(col, vec3(1.0, 0.95, 0.75), smoothstep(0.85, 1.2, flame));
  gl_FragColor = vec4(col * a * 2.4, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Fires {
  private meshes: THREE.Mesh[] = [];
  private mat: THREE.ShaderMaterial;
  constructor(scene: THREE.Scene, list: { x: number; y: number; z: number; s: number }[]) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float seed;
        varying vec2 vUv; varying float vSeed;
        void main(){ vUv = uv; vSeed = seed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: FIRE_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    list.forEach((f, i) => {
      const g = new THREE.PlaneGeometry(f.s * 1.5, f.s * 2.4);
      g.translate(0, f.s * 1.2, 0);
      g.setAttribute("seed", new THREE.BufferAttribute(new Float32Array(4).fill((i * 0.37) % 1), 1));
      const m = new THREE.Mesh(g, this.mat);
      m.position.set(f.x, f.y, f.z);
      m.renderOrder = 7;
      scene.add(m);
      this.meshes.push(m);
    });
  }
  update(t: number, cam: THREE.Camera) {
    this.mat.uniforms.uTime.value = t;
    for (const m of this.meshes) m.rotation.y = Math.atan2(cam.position.x - m.position.x, cam.position.z - m.position.z);
  }
}

/* Dynamic light pool ---------------------------------------------------- */

/**
 * The level has ~20 light sources but forward shading pays for every light on
 * every pixel, so a fixed set of point lights is re-assigned to whichever
 * emitters are closest to the action each frame.
 */
export class LightPool {
  private lights: THREE.PointLight[] = [];
  private cur: (Emitter | null)[] = [];
  private fade: number[] = [];
  private glow: THREE.InstancedMesh;
  constructor(scene: THREE.Scene, n: number, private emitters: Emitter[]) {
    for (let i = 0; i < n; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 2);
      scene.add(l);
      this.lights.push(l);
      this.cur.push(null);
      this.fade.push(0);
    }
    // every emitter also gets a cheap camera-facing halo so distant lamps still read as lit
    const mat = new THREE.MeshBasicMaterial({ map: makeGlowSprite(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, emitters.length);
    this.glow.frustumCulled = false;
    this.glow.renderOrder = 6;
    emitters.forEach((e, i) => this.glow.setColorAt(i, new THREE.Color(e.color)));
    scene.add(this.glow);
  }
  update(dt: number, t: number, fx: number, fz: number, cam: THREE.Camera) {
    const sorted = this.emitters
      .map((e) => ({ e, d: (e.x - fx) * (e.x - fx) + (e.z - fz) * (e.z - fz) - e.range * e.range * 0.5 }))
      .sort((a, b) => a.d - b.d)
      .slice(0, this.lights.length)
      .map((s) => s.e);
    for (let i = 0; i < this.lights.length; i++) {
      const c = this.cur[i];
      if (c && sorted.includes(c)) continue;
      // fade out, then swap to an unassigned emitter
      this.fade[i] = Math.max(0, this.fade[i] - dt * 3);
      if (this.fade[i] <= 0) this.cur[i] = sorted.find((e) => !this.cur.includes(e)) ?? null;
    }
    for (let i = 0; i < this.lights.length; i++) {
      const c = this.cur[i];
      const l = this.lights[i];
      if (!c) {
        l.intensity = 0;
        continue;
      }
      if (sorted.includes(c)) this.fade[i] = Math.min(1, this.fade[i] + dt * 3);
      const fl = 1 - c.flicker * (0.5 + 0.5 * Math.sin(t * 13 + c.x * 3.1) * Math.sin(t * 7.3 + c.z)) * (c.flicker > 0.3 && Math.sin(t * 1.7 + c.x) > 0.92 ? 3 : 1);
      l.color.setHex(c.color);
      l.position.set(c.x, c.y, c.z);
      l.distance = c.range;
      l.intensity = c.intensity * this.fade[i] * Math.max(0, fl);
    }
    this.emitters.forEach((e, i) => {
      const s = Math.sqrt(e.intensity) * 0.32 * (1 - e.flicker * 0.3 * Math.sin(t * 11 + e.x));
      tmpM.compose(tmp.set(e.x, e.y, e.z), cam.quaternion, tmpS.set(s, s, s));
      this.glow.setMatrixAt(i, tmpM);
    });
    this.glow.instanceMatrix.needsUpdate = true;
  }
}

/* Sector barrier -------------------------------------------------------- */

export function createBarrierMesh(width: number) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFade: { value: 1 }, uW: { value: width } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uFade; uniform float uW; varying vec2 vUv;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        vec2 p = vec2(vUv.x * uW, vUv.y * 5.0) * 1.6;
        // hex lattice: thin bright cell borders, almost clear interiors
        vec2 q = vec2(p.x * 1.1547, p.y + p.x * 0.57735);
        vec2 pi = floor(q); vec2 pf = fract(q);
        float v = mod(pi.x + pi.y, 3.0);
        float ca = step(1.0, v); float cb = step(2.0, v);
        vec2 ma = step(pf.xy, pf.yx);
        float e = dot(ma, 1.0 - pf.yx + ca * (pf.x + pf.y - 1.0) + cb * (pf.yx - 2.0 * pf.xy));
        float line = 1.0 - smoothstep(0.0, 0.07, e);
        float flick = step(0.93, hash(pi + floor(uTime * 2.0)));
        float sweep = pow(0.5 + 0.5 * sin(vUv.y * 9.0 - uTime * 2.2 + vUv.x * 3.0), 6.0);
        float edge = pow(1.0 - vUv.y, 5.0) * 1.2 + pow(vUv.y, 10.0) * 0.5;
        float a = (line * (0.35 + sweep * 0.5) + flick * 0.12 + edge * 0.6 + 0.035) * uFade;
        gl_FragColor = vec4(vec3(0.12, 0.95, 0.88) * a * 1.3, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, 5), mat);
  m.renderOrder = 7;
  return m;
}

/* Small dynamic props ---------------------------------------------------- */

export function rarityColor(r: Rarity) {
  return r === "legendary" ? 0xfb923c : r === "rare" ? 0xc4b5fd : r === "magic" ? 0x60a5fa : 0xd6d3d1;
}

export function createDrop(kind: "gold" | "health" | "weapon" | "ammo", rarity: Rarity, mat: Materials, gun?: THREE.Object3D) {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  g.add(spin);
  const col = kind === "health" ? 0xf43f5e : kind === "ammo" ? 0xfbbf24 : kind === "gold" ? 0xe7c27a : rarityColor(rarity);
  if (kind === "weapon" && gun) {
    gun.scale.setScalar(1.25);
    gun.rotation.set(0, 0, 0.35);
    spin.add(gun);
  } else if (kind === "health") {
    const b = new THREE.Group();
    add(G.cyl(0.09, 0.09, 0.22, 12), mat.steel, b, 0, 0, 0);
    add(G.cyl(0.092, 0.092, 0.1, 12), mat.hazardRed, b, 0, 0, 0);
    add(G.cyl(0.05, 0.05, 0.05, 8), mat.gunmetal, b, 0, 0.13, 0);
    spin.add(bakeStatic(b));
  } else if (kind === "ammo") {
    const b = new THREE.Group();
    add(G.rbox(0.26, 0.16, 0.16, 0.02), mat.crate, b, 0, 0, 0);
    add(G.box(0.27, 0.03, 0.17), mat.gunmetal, b, 0, 0.08, 0);
    for (let i = -1; i <= 1; i++) add(G.cyl(0.014, 0.014, 0.06, 6), mat.brass, b, i * 0.06, 0.12, 0);
    spin.add(bakeStatic(b));
  } else {
    const b = new THREE.Group();
    for (let i = 0; i < 4; i++) add(G.cyl(0.07 - i * 0.008, 0.07 - i * 0.008, 0.02, 8), mat.brass, b, (i % 2) * 0.03, i * 0.024 - 0.03, (i % 3) * 0.02, 0.1 * i, i, 0);
    spin.add(bakeStatic(b));
  }
  spin.traverse((o) => {
    o.castShadow = false;
  });
  const beamMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: kind === "weapon" ? 0.5 : 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.05, kind === "weapon" ? 3.4 : 1.4, 6, 1, true), beamMat);
  beam.position.y = kind === "weapon" ? 1.7 : 0.7;
  g.add(beam);
  const halo = new THREE.Mesh(new THREE.CircleGeometry(0.42, 20), new THREE.MeshBasicMaterial({ color: col, map: makeGlowSprite(64), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = -0.22;
  g.add(halo);
  g.userData.spin = spin;
  return g;
}

export function createGrenade(mat: Materials) {
  const g = new THREE.Group();
  add(G.sph(0.075, 12, 10), mat.gunmetal, g, 0, 0, 0, 0, 0, 0, 1, 1.2, 1);
  add(G.cyl(0.03, 0.03, 0.05, 8), mat.steel, g, 0, 0.1, 0);
  add(G.torus(0.076, 0.008, 4, 12), mat.ember, g, 0, 0, 0, Math.PI / 2).castShadow = false;
  return g;
}

export function createBolt() {
  const g = new THREE.Group();
  const core = new THREE.Mesh(G.sph(0.09, 8, 8), new THREE.MeshBasicMaterial({ color: 0xc8fff8 }));
  g.add(core);
  const tail = new THREE.Mesh(
    G.cone(0.08, 0.7, 6),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  tail.rotation.x = -Math.PI / 2;
  tail.position.z = -0.36;
  g.add(tail);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlowSprite(64), color: 0x2dd4bf, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  halo.scale.setScalar(0.9);
  g.add(halo);
  return g;
}

export function createBeam() {
  const g = new THREE.Group();
  const geo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
  geo.rotateX(Math.PI / 2);
  const core = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xeafffd, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  const outer = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x19d3c5, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  outer.scale.set(2.2, 2.2, 1);
  g.add(core, outer);
  g.visible = false;
  g.userData.core = core;
  g.userData.outer = outer;
  return g;
}

export function createSlash() {
  const geo = new THREE.RingGeometry(1.2, 2.6, 24, 1, -Math.PI * 0.42, Math.PI * 0.84);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i));
    uv.setXY(i, (r - 1.2) / 1.4, 0.5);
  }
  const mat = new THREE.ShaderMaterial({
    uniforms: { uFade: { value: 1 } },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uFade; varying vec2 vUv;
      void main(){ float a = pow(vUv.x, 2.5) * uFade; gl_FragColor = vec4(vec3(1.0, 0.5, 0.12) * a * 3.0 + vec3(1.0) * pow(vUv.x, 12.0) * uFade, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.visible = false;
  return m;
}

export function createSpawnRift(mat: Materials) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(G.torus(0.8, 0.045, 8, 28), mat.voidCore);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.78, 24),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, map: makeGlowSprite(64), transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  disc.rotation.x = -Math.PI / 2;
  g.add(disc);
  const col = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.7, 2.6, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x1fd6c8, transparent: true, opacity: 0.07, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  col.position.y = 1.3;
  g.add(col);
  return g;
}
