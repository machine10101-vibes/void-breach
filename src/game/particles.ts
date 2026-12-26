import * as THREE from "three";
import { makeGlowSprite, makeSmokeSprite } from "./textures";

type P = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  size: number;
  grow: number;
  r: number;
  g: number;
  b: number;
  drag: number;
  gy: number;
  bounce: boolean;
};

/**
 * GPU point-sprite pool. Two instances are used: an additive one for sparks,
 * embers and void energy, and an alpha-blended one for smoke, dust and ash.
 */
export class ParticleField {
  object: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private siz: Float32Array;
  private list: P[] = [];
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  private max: number;
  private smoke: boolean;

  constructor(kind: "glow" | "smoke", max = 700) {
    this.max = max;
    this.smoke = kind === "smoke";
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.siz = new Float32Array(max);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("pcolor", new THREE.BufferAttribute(this.col, 4));
    this.geo.setAttribute("size", new THREE.BufferAttribute(this.siz, 1));
    this.geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTex: { value: this.smoke ? makeSmokeSprite(4) : makeGlowSprite() },
        uScale: { value: 600 },
      },
      vertexShader: /* glsl */ `
        attribute float size;
        attribute vec4 pcolor;
        varying vec4 vColor;
        uniform float uScale;
        void main() {
          vColor = pcolor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(size * uScale / max(0.3, -mv.z), 1.0, 420.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: this.smoke
        ? /* glsl */ `
        uniform sampler2D uTex;
        varying vec4 vColor;
        void main() {
          vec4 t = texture2D(uTex, gl_PointCoord);
          float a = t.a * vColor.a;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor.rgb * t.rgb, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
        : /* glsl */ `
        uniform sampler2D uTex;
        varying vec4 vColor;
        void main() {
          float a = texture2D(uTex, gl_PointCoord).a * vColor.a;
          if (a < 0.02) discard;
          gl_FragColor = vec4(vColor.rgb * a * 2.2, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      blending: this.smoke ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.object = new THREE.Points(this.geo, this.mat);
    this.object.frustumCulled = false;
    this.object.renderOrder = this.smoke ? 8 : 9;
  }

  setViewport(heightPx: number, fovDeg: number) {
    this.mat.uniforms.uScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    color: number,
    drag = 1.8,
    gy = -4,
    grow = 0,
    bounce = false,
  ) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({
      x,
      y,
      z,
      vx,
      vy,
      vz,
      life,
      max: life,
      size,
      grow,
      r: ((color >> 16) & 255) / 255,
      g: ((color >> 8) & 255) / 255,
      b: (color & 255) / 255,
      drag,
      gy,
      bounce,
    });
  }

  burst(x: number, y: number, z: number, n: number, color: number, speed: number, life: number, size: number, gy = -6, bounce = false) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.acos(2 * Math.random() - 1);
      const s = speed * (0.35 + Math.random());
      this.spawn(
        x,
        y,
        z,
        Math.sin(e) * Math.cos(a) * s,
        Math.cos(e) * s,
        Math.sin(e) * Math.sin(a) * s,
        life * (0.55 + Math.random() * 0.7),
        size * (0.6 + Math.random() * 0.8),
        color,
        2.2,
        gy,
        0,
        bounce,
      );
    }
  }

  spray(x: number, y: number, z: number, dx: number, dy: number, dz: number, n: number, color: number, speed: number, life: number, size: number, bounce = false) {
    for (let i = 0; i < n; i++) {
      this.spawn(
        x,
        y,
        z,
        dx * speed + (Math.random() - 0.5) * speed * 0.6,
        dy * speed + (Math.random() - 0.5) * speed * 0.6,
        dz * speed + (Math.random() - 0.5) * speed * 0.6,
        life * (0.5 + Math.random() * 0.6),
        size,
        color,
        3.2,
        bounce ? -12 : -2,
        0,
        bounce,
      );
    }
  }

  /** Slow rising mote: embers, void dust. */
  mote(x: number, y: number, z: number, color: number, size = 0.05) {
    this.spawn(x, y, z, (Math.random() - 0.5) * 0.5, 0.25 + Math.random() * 0.5, (Math.random() - 0.5) * 0.5, 2.6 + Math.random() * 2.4, size * (0.6 + Math.random() * 0.8), color, 0.4, 0.12);
  }

  /** Billowing puff (smoke layer). */
  puff(x: number, y: number, z: number, color: number, size: number, life: number, rise = 0.8, spread = 0.5) {
    this.spawn(
      x + (Math.random() - 0.5) * spread * 0.4,
      y,
      z + (Math.random() - 0.5) * spread * 0.4,
      (Math.random() - 0.5) * spread,
      rise * (0.6 + Math.random() * 0.7),
      (Math.random() - 0.5) * spread,
      life * (0.7 + Math.random() * 0.6),
      size,
      color,
      1.2,
      0.05,
      size * 1.4,
    );
  }

  update(dt: number) {
    const live: P[] = [];
    let i = 0;
    for (const p of this.list) {
      p.life -= dt;
      if (p.life <= 0) continue;
      const dr = Math.max(0, 1 - p.drag * dt);
      p.vx *= dr;
      p.vz *= dr;
      p.vy += p.gy * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.bounce && p.y < 0.03 && p.vy < 0) {
        p.y = 0.03;
        p.vy *= -0.35;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
      live.push(p);
      const k = i * 3;
      this.pos[k] = p.x;
      this.pos[k + 1] = p.y;
      this.pos[k + 2] = p.z;
      const age = 1 - p.life / p.max;
      const fade = this.smoke ? Math.min(1, age * 6) * Math.pow(1 - age, 1.3) : Math.min(1, p.life / Math.min(0.3, p.max));
      const c = i * 4;
      this.col[c] = p.r;
      this.col[c + 1] = p.g;
      this.col[c + 2] = p.b;
      this.col[c + 3] = fade;
      this.siz[i] = this.smoke ? p.size + p.grow * age : p.size * (0.5 + 0.5 * fade);
      i++;
    }
    this.list = live;
    this.geo.setDrawRange(0, i);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.pcolor as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.size as THREE.BufferAttribute).needsUpdate = true;
  }

  clear() {
    this.list.length = 0;
    this.geo.setDrawRange(0, 0);
  }

  dispose() {
    this.geo.dispose();
    (this.mat.uniforms.uTex.value as THREE.Texture | undefined)?.dispose();
    this.mat.dispose();
  }
}
