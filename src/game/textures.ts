import * as THREE from "three";

/**
 * Procedural texture kit. Everything here is drawn at runtime on canvases so
 * the game ships resolution-independent surface detail (normal, roughness and
 * emissive maps) without extra downloads.
 */

export type Rng = () => number;

export function rng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable value noise. */
export class TileNoise {
  private p = new Uint8Array(512);
  constructor(seed: number) {
    const r = rng(seed);
    const base = new Uint8Array(256);
    for (let i = 0; i < 256; i++) base[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = base[i];
      base[i] = base[j];
      base[j] = t;
    }
    for (let i = 0; i < 512; i++) this.p[i] = base[i & 255];
  }
  private h(ix: number, iy: number, period: number) {
    const x = ((ix % period) + period) % period;
    const y = ((iy % period) + period) % period;
    return this.p[this.p[x & 255] + (y & 255)] / 255;
  }
  value(x: number, y: number, period: number) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = this.h(ix, iy, period);
    const b = this.h(ix + 1, iy, period);
    const c = this.h(ix, iy + 1, period);
    const d = this.h(ix + 1, iy + 1, period);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  /** x,y in 0..1 tile space. */
  fbm(x: number, y: number, base: number, oct: number) {
    let amp = 0.5;
    let sum = 0;
    let norm = 0;
    let f = base;
    for (let o = 0; o < oct; o++) {
      sum += this.value(x * f, y * f, f) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  }
}

export function mkCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

type TexOpts = { srgb?: boolean; repeat?: [number, number]; clamp?: boolean };

export function canvasTex(c: HTMLCanvasElement, o: TexOpts = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = o.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (o.repeat) t.repeat.set(o.repeat[0], o.repeat[1]);
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Sobel a grayscale canvas (red channel = height) into a tangent-space normal map. */
export function normalFromCanvas(src: HTMLCanvasElement, strength: number, o: TexOpts = {}) {
  const w = src.width;
  const h = src.height;
  const sctx = src.getContext("2d", { willReadFrequently: true })!;
  const sd = sctx.getImageData(0, 0, w, h).data;
  const out = mkCanvas(w, h);
  const octx = out.getContext("2d")!;
  const od = octx.createImageData(w, h);
  const d = od.data;
  const H = (x: number, y: number) => sd[(((y + h) % h) * w + ((x + w) % w)) * 4];
  const k = strength / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx =
        (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1)) * k;
      const dy =
        (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1)) * k;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * w + x) * 4;
      d[i] = (-dx * inv * 0.5 + 0.5) * 255;
      d[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
      d[i + 2] = (inv * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  octx.putImageData(od, 0, 0);
  return canvasTex(out, o);
}

type Img = CanvasImageSource & { width: number; height: number };

/** Derive a normal map from the luminance of a photo texture. */
export function normalFromImage(img: Img, size: number, strength: number, o: TexOpts = {}) {
  const c = mkCanvas(size, size);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.filter = "grayscale(1) contrast(1.25)";
  g.drawImage(img, 0, 0, size, size);
  return normalFromCanvas(c, strength, o);
}

function fillNoise(c: HTMLCanvasElement, fn: (u: number, v: number) => number) {
  const g = c.getContext("2d")!;
  const id = g.createImageData(c.width, c.height);
  const d = id.data;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const v = Math.max(0, Math.min(1, fn(x / c.width, y / c.height))) * 255;
      const i = (y * c.width + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
  }
  g.putImageData(id, 0, 0);
}

export type SurfaceSet = {
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  emissiveMap?: THREE.Texture;
};

/* ------------------------------------------------------------------ */
/* Building facades                                                    */
/* ------------------------------------------------------------------ */

export const FACADE_BAYS = 8;
export const FACADE_FLOORS = 4;
export const BAY_W = 3.2;
export const FLOOR_H = 3.4;
export const FACADE_TILE_W = FACADE_BAYS * BAY_W;
export const FACADE_TILE_H = FACADE_FLOORS * FLOOR_H;
export const GROUND_FLOOR_H = 4;

export type FacadeStyle = {
  seed: number;
  tint: string;
  frame: string;
  lit: number;
  band: boolean;
};

export function makeFacade(style: FacadeStyle, wallImg: Img | null, scale: number): SurfaceSet {
  const W = Math.round(2048 * scale);
  const Hh = Math.round(1024 * scale);
  const r = rng(style.seed);
  const bw = W / FACADE_BAYS;
  const fh = Hh / FACADE_FLOORS;

  const alb = mkCanvas(W, Hh);
  const a = alb.getContext("2d")!;
  const hgt = mkCanvas(W, Hh);
  const h = hgt.getContext("2d")!;
  const emi = mkCanvas(W, Hh);
  const e = emi.getContext("2d")!;
  const rgh = mkCanvas(W / 2, Hh / 2);
  const q = rgh.getContext("2d")!;
  q.scale(0.5, 0.5);

  // base wall
  if (wallImg) {
    for (let x = 0; x < W; x += Hh) a.drawImage(wallImg, x, 0, Hh, Hh);
    h.filter = "grayscale(1) contrast(0.5) brightness(0.92)";
    for (let x = 0; x < W; x += Hh) h.drawImage(wallImg, x, 0, Hh, Hh);
    h.filter = "none";
  } else {
    a.fillStyle = "#77716a";
    a.fillRect(0, 0, W, Hh);
    h.fillStyle = "#808080";
    h.fillRect(0, 0, W, Hh);
  }
  a.globalCompositeOperation = "multiply";
  a.fillStyle = style.tint;
  a.fillRect(0, 0, W, Hh);
  a.globalCompositeOperation = "source-over";
  e.fillStyle = "#000";
  e.fillRect(0, 0, W, Hh);
  q.fillStyle = "rgb(0,235,0)";
  q.fillRect(0, 0, W, Hh);

  // floor slabs + bay seams
  for (let f = 0; f < FACADE_FLOORS; f++) {
    const y = f * fh;
    if (style.band) {
      a.fillStyle = "rgba(20,18,16,0.38)";
      a.fillRect(0, y, W, fh * 0.1);
      h.fillStyle = "rgba(210,210,210,0.9)";
      h.fillRect(0, y, W, fh * 0.1);
      a.fillStyle = "rgba(0,0,0,0.35)";
      a.fillRect(0, y + fh * 0.1, W, 3 * scale);
    } else {
      a.fillStyle = "rgba(0,0,0,0.4)";
      a.fillRect(0, y, W, 3 * scale);
      h.fillStyle = "rgba(40,40,40,0.9)";
      h.fillRect(0, y, W, 4 * scale);
    }
  }
  for (let b = 0; b < FACADE_BAYS; b++) {
    a.fillStyle = "rgba(0,0,0,0.32)";
    a.fillRect(b * bw, 0, 2.5 * scale, Hh);
    h.fillStyle = "rgba(40,40,40,0.9)";
    h.fillRect(b * bw, 0, 4 * scale, Hh);
  }

  // windows
  const wx0 = bw * 0.2;
  const ww = bw * 0.6;
  const wy0 = fh * 0.24;
  const wh = fh * 0.52;
  const fr = Math.max(2, 7 * scale);
  for (let f = 0; f < FACADE_FLOORS; f++) {
    for (let b = 0; b < FACADE_BAYS; b++) {
      const x = b * bw + wx0;
      const y = f * fh + wy0;
      const roll = r();
      // recess + frame
      h.fillStyle = "rgb(235,235,235)";
      h.fillRect(x - fr, y - fr, ww + fr * 2, wh + fr * 2);
      h.fillStyle = "rgb(30,30,30)";
      h.fillRect(x, y, ww, wh);
      a.fillStyle = style.frame;
      a.fillRect(x - fr, y - fr, ww + fr * 2, wh + fr * 2);
      q.fillStyle = "rgb(0,120,0)";
      q.fillRect(x - fr, y - fr, ww + fr * 2, wh + fr * 2);

      const lit = roll < style.lit;
      const cold = lit && r() < 0.22;
      const boarded = !lit && roll > 0.86;
      const broken = !lit && !boarded && roll > 0.62;

      if (boarded) {
        const planks = 5;
        for (let i = 0; i < planks; i++) {
          const py = y + (i * wh) / planks;
          const shade = 58 + r() * 40;
          a.fillStyle = `rgb(${shade + 22},${shade + 6},${shade - 12})`;
          a.fillRect(x, py + 1, ww, wh / planks - 2);
          h.fillStyle = `rgb(${150 + r() * 50},0,0)`;
          h.fillRect(x, py + 1, ww, wh / planks - 2);
        }
        q.fillStyle = "rgb(0,225,0)";
        q.fillRect(x, y, ww, wh);
      } else {
        const g = a.createLinearGradient(x, y, x + ww, y + wh);
        g.addColorStop(0, "#0b1116");
        g.addColorStop(0.5, "#161f27");
        g.addColorStop(1, "#06090c");
        a.fillStyle = g;
        a.fillRect(x, y, ww, wh);
        // sky reflection streak
        a.fillStyle = "rgba(170,120,80,0.10)";
        a.beginPath();
        a.moveTo(x + ww * 0.1, y + wh);
        a.lineTo(x + ww * 0.45, y);
        a.lineTo(x + ww * 0.7, y);
        a.lineTo(x + ww * 0.35, y + wh);
        a.fill();
        q.fillStyle = "rgb(0,36,0)";
        q.fillRect(x, y, ww, wh);
        if (lit) {
          const c1 = cold ? [70, 225, 215] : [255, 168, 78];
          const c2 = cold ? [18, 90, 96] : [150, 62, 14];
          const lg = e.createLinearGradient(x, y, x, y + wh);
          lg.addColorStop(0, `rgb(${c1[0]},${c1[1]},${c1[2]})`);
          lg.addColorStop(1, `rgb(${c2[0]},${c2[1]},${c2[2]})`);
          e.fillStyle = lg;
          e.fillRect(x, y, ww, wh);
          // blinds / interior silhouettes
          e.fillStyle = "rgba(0,0,0,0.42)";
          const slats = 3 + Math.floor(r() * 9);
          const cover = 0.2 + r() * 0.7;
          for (let i = 0; i < slats; i++) e.fillRect(x, y + (i / slats) * wh * cover, ww, (wh * cover) / slats / 2.2);
          if (r() < 0.6) {
            e.fillStyle = "rgba(0,0,0,0.75)";
            const sx = x + r() * ww * 0.6;
            e.fillRect(sx, y + wh * (0.55 + r() * 0.2), ww * (0.15 + r() * 0.3), wh * 0.5);
          }
          a.fillStyle = cold ? "rgba(60,200,190,0.5)" : "rgba(230,140,60,0.5)";
          a.fillRect(x, y, ww, wh);
        }
        if (broken) {
          a.fillStyle = "#020304";
          a.beginPath();
          const cx = x + ww * (0.3 + r() * 0.4);
          const cy = y + wh * (0.3 + r() * 0.4);
          const n = 9;
          for (let i = 0; i < n; i++) {
            const ang = (i / n) * Math.PI * 2;
            const rad = (i % 2 ? 0.2 : 0.5) * (0.6 + r() * 0.7) * Math.min(ww, wh);
            const px = Math.max(x, Math.min(x + ww, cx + Math.cos(ang) * rad));
            const py = Math.max(y, Math.min(y + wh, cy + Math.sin(ang) * rad));
            if (i === 0) a.moveTo(px, py);
            else a.lineTo(px, py);
          }
          a.fill();
          // soot rising from the frame
          const sg = a.createLinearGradient(0, y - fh * 0.3, 0, y);
          sg.addColorStop(0, "rgba(0,0,0,0)");
          sg.addColorStop(1, "rgba(0,0,0,0.6)");
          a.fillStyle = sg;
          a.fillRect(x - fr, y - fh * 0.3, ww + fr * 2, fh * 0.3);
        }
        // mullions
        a.fillStyle = style.frame;
        const mull = Math.max(1.5, 4 * scale);
        a.fillRect(x + ww / 2 - mull / 2, y, mull, wh);
        a.fillRect(x, y + wh * 0.36, ww, mull);
        h.fillStyle = "rgb(215,215,215)";
        h.fillRect(x + ww / 2 - mull / 2, y, mull, wh);
        h.fillRect(x, y + wh * 0.36, ww, mull);
        e.fillStyle = "#000";
        e.fillRect(x + ww / 2 - mull / 2, y, mull, wh);
        e.fillRect(x, y + wh * 0.36, ww, mull);
      }
      // sill + grime streaks
      a.fillStyle = "rgba(190,180,165,0.35)";
      a.fillRect(x - fr * 2, y + wh + fr, ww + fr * 4, fr * 1.4);
      h.fillStyle = "rgb(250,250,250)";
      h.fillRect(x - fr * 2, y + wh + fr, ww + fr * 4, fr * 1.4);
      const streaks = 3 + Math.floor(r() * 5);
      for (let i = 0; i < streaks; i++) {
        const sx = x - fr + r() * (ww + fr * 2);
        const len = fh * (0.12 + r() * 0.3);
        const sg = a.createLinearGradient(0, y + wh + fr * 2.4, 0, y + wh + fr * 2.4 + len);
        sg.addColorStop(0, `rgba(12,9,6,${0.3 + r() * 0.35})`);
        sg.addColorStop(1, "rgba(12,9,6,0)");
        a.fillStyle = sg;
        a.fillRect(sx, y + wh + fr * 2.4, (2 + r() * 7) * scale, len);
      }
    }
  }
  // large stains and soot
  for (let i = 0; i < 26; i++) {
    const x = r() * W;
    const y = r() * Hh;
    const rad = (30 + r() * 150) * scale;
    const g = a.createRadialGradient(x, y, 0, x, y, rad);
    const dark = r() < 0.75;
    g.addColorStop(0, dark ? `rgba(8,6,5,${0.14 + r() * 0.2})` : `rgba(160,140,120,${0.06 + r() * 0.08})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    a.fillStyle = g;
    a.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // bullet pocks
  for (let i = 0; i < 90; i++) {
    const x = r() * W;
    const y = r() * Hh;
    const rad = (1.5 + r() * 4) * scale;
    a.fillStyle = "rgba(0,0,0,0.6)";
    a.beginPath();
    a.arc(x, y, rad, 0, Math.PI * 2);
    a.fill();
    h.fillStyle = "rgb(0,0,0)";
    h.beginPath();
    h.arc(x, y, rad, 0, Math.PI * 2);
    h.fill();
  }

  return {
    map: canvasTex(alb, { srgb: true }),
    normalMap: normalFromCanvas(hgt, 2.4),
    emissiveMap: canvasTex(emi, { srgb: true }),
    roughnessMap: canvasTex(rgh),
  };
}

const SHOP_NAMES = ["MERIDIAN", "NOODLE 24H", "PHARMA+", "TRANSIT 7", "VOLT CAFE", "ARMS DEPOT", "KIOSK", "HOTEL ASH"];

export function makeStorefront(seed: number, wallImg: Img | null, scale: number): SurfaceSet {
  const W = Math.round(2048 * scale);
  const Hh = Math.round(512 * scale);
  const r = rng(seed);
  const bw = W / FACADE_BAYS;
  const alb = mkCanvas(W, Hh);
  const a = alb.getContext("2d")!;
  const hgt = mkCanvas(W, Hh);
  const h = hgt.getContext("2d")!;
  const emi = mkCanvas(W, Hh);
  const e = emi.getContext("2d")!;
  const rgh = mkCanvas(W / 2, Hh / 2);
  const q = rgh.getContext("2d")!;
  q.scale(0.5, 0.5);

  if (wallImg) for (let x = 0; x < W; x += Hh) a.drawImage(wallImg, x, 0, Hh, Hh);
  else {
    a.fillStyle = "#6c665f";
    a.fillRect(0, 0, W, Hh);
  }
  a.globalCompositeOperation = "multiply";
  a.fillStyle = "#8d857b";
  a.fillRect(0, 0, W, Hh);
  a.globalCompositeOperation = "source-over";
  h.fillStyle = "#909090";
  h.fillRect(0, 0, W, Hh);
  e.fillStyle = "#000";
  e.fillRect(0, 0, W, Hh);
  q.fillStyle = "rgb(0,230,0)";
  q.fillRect(0, 0, W, Hh);

  // canvas y=0 is the top of the ground floor
  const fascia = Hh * 0.2;
  a.fillStyle = "rgba(14,13,13,0.78)";
  a.fillRect(0, 0, W, fascia);
  h.fillStyle = "rgb(200,200,200)";
  h.fillRect(0, 0, W, fascia);
  h.fillStyle = "rgb(60,60,60)";
  h.fillRect(0, fascia, W, 4 * scale);

  for (let b = 0; b < FACADE_BAYS; b++) {
    const x0 = b * bw;
    const kind = r();
    const ox = x0 + bw * 0.08;
    const ow = bw * 0.84;
    const oy = fascia + Hh * 0.06;
    const oh = Hh - oy;
    // pier
    h.fillStyle = "rgb(225,225,225)";
    h.fillRect(x0, 0, bw * 0.06, Hh);
    a.fillStyle = "rgba(0,0,0,0.25)";
    a.fillRect(x0 + bw * 0.06, 0, 2 * scale, Hh);

    if (kind < 0.55) {
      // roller shutter
      const base = 62 + r() * 40;
      a.fillStyle = `rgb(${base},${base + 2},${base + 6})`;
      a.fillRect(ox, oy, ow, oh);
      const slat = Math.max(3, 9 * scale);
      for (let y = oy; y < Hh; y += slat) {
        a.fillStyle = "rgba(0,0,0,0.42)";
        a.fillRect(ox, y, ow, slat * 0.3);
        a.fillStyle = "rgba(255,255,255,0.07)";
        a.fillRect(ox, y + slat * 0.3, ow, slat * 0.25);
        h.fillStyle = "rgb(70,70,70)";
        h.fillRect(ox, y, ow, slat * 0.35);
        h.fillStyle = "rgb(190,190,190)";
        h.fillRect(ox, y + slat * 0.35, ow, slat * 0.65);
      }
      q.fillStyle = "rgb(0,110,0)";
      q.fillRect(ox, oy, ow, oh);
      // rust bleed
      for (let i = 0; i < 6; i++) {
        const sx = ox + r() * ow;
        const g = a.createLinearGradient(0, oy, 0, Hh);
        g.addColorStop(0, "rgba(120,58,22,0)");
        g.addColorStop(0.6 + r() * 0.3, `rgba(120,58,22,${0.2 + r() * 0.35})`);
        g.addColorStop(1, "rgba(60,30,12,0.5)");
        a.fillStyle = g;
        a.fillRect(sx, oy, (6 + r() * 26) * scale, oh);
      }
      if (r() < 0.6) {
        // hazard tape X
        a.strokeStyle = "rgba(232,150,20,0.75)";
        a.lineWidth = 9 * scale;
        a.beginPath();
        a.moveTo(ox, oy + oh * 0.1);
        a.lineTo(ox + ow, oy + oh * 0.9);
        a.moveTo(ox + ow, oy + oh * 0.15);
        a.lineTo(ox, oy + oh * 0.85);
        a.stroke();
      }
    } else if (kind < 0.8) {
      // dark doorway with a door frame
      a.fillStyle = "#050506";
      a.fillRect(ox + ow * 0.2, oy, ow * 0.6, oh);
      h.fillStyle = "rgb(20,20,20)";
      h.fillRect(ox + ow * 0.2, oy, ow * 0.6, oh);
      a.strokeStyle = "#2c2a28";
      a.lineWidth = 8 * scale;
      a.strokeRect(ox + ow * 0.2, oy, ow * 0.6, oh + 10);
      h.strokeStyle = "rgb(235,235,235)";
      h.lineWidth = 8 * scale;
      h.strokeRect(ox + ow * 0.2, oy, ow * 0.6, oh + 10);
      if (r() < 0.5) {
        const g = e.createLinearGradient(0, oy, 0, Hh);
        g.addColorStop(0, "rgba(30,140,130,0.0)");
        g.addColorStop(1, "rgba(30,170,160,0.5)");
        e.fillStyle = g;
        e.fillRect(ox + ow * 0.22, oy, ow * 0.56, oh);
      }
    } else {
      // shop window: dark glass with poster shapes
      const g = a.createLinearGradient(ox, oy, ox + ow, Hh);
      g.addColorStop(0, "#0a1014");
      g.addColorStop(1, "#141b20");
      a.fillStyle = g;
      a.fillRect(ox, oy, ow, oh * 0.82);
      h.fillStyle = "rgb(40,40,40)";
      h.fillRect(ox, oy, ow, oh * 0.82);
      q.fillStyle = "rgb(0,30,0)";
      q.fillRect(ox, oy, ow, oh * 0.82);
      a.strokeStyle = "#26282a";
      a.lineWidth = 7 * scale;
      a.strokeRect(ox, oy, ow, oh * 0.82);
      for (let i = 0; i < 3; i++) {
        a.fillStyle = `rgba(${120 + r() * 110},${90 + r() * 70},${60 + r() * 60},0.32)`;
        a.fillRect(ox + r() * ow * 0.7, oy + r() * oh * 0.4, ow * (0.12 + r() * 0.16), oh * (0.2 + r() * 0.2));
      }
      // cracks
      a.strokeStyle = "rgba(200,220,230,0.3)";
      a.lineWidth = 1.2 * scale;
      const cx = ox + ow * r();
      const cy = oy + oh * 0.4 * r() + oh * 0.2;
      for (let i = 0; i < 7; i++) {
        a.beginPath();
        a.moveTo(cx, cy);
        a.lineTo(cx + (r() - 0.5) * ow * 0.9, cy + (r() - 0.5) * oh * 0.9);
        a.stroke();
      }
    }
    // signage on the fascia
    if (r() < 0.72) {
      const name = SHOP_NAMES[Math.floor(r() * SHOP_NAMES.length)];
      const on = r() < 0.55;
      const col = r() < 0.3 ? "#39e6d4" : "#ff8a2a";
      const fs = fascia * 0.56;
      a.font = `700 ${fs}px "Barlow Condensed", "Arial Narrow", sans-serif`;
      a.textBaseline = "middle";
      a.textAlign = "center";
      a.fillStyle = on ? col : "rgba(150,145,135,0.55)";
      a.fillText(name, x0 + bw * 0.52, fascia * 0.54, bw * 0.8);
      if (on) {
        e.font = a.font;
        e.textBaseline = "middle";
        e.textAlign = "center";
        e.shadowColor = col;
        e.shadowBlur = 18 * scale;
        e.fillStyle = col;
        e.fillText(name, x0 + bw * 0.52, fascia * 0.54, bw * 0.8);
        e.shadowBlur = 0;
      }
    }
  }
  // ground grime
  const gg = a.createLinearGradient(0, Hh * 0.72, 0, Hh);
  gg.addColorStop(0, "rgba(10,8,6,0)");
  gg.addColorStop(1, "rgba(10,8,6,0.72)");
  a.fillStyle = gg;
  a.fillRect(0, Hh * 0.72, W, Hh * 0.28);

  return {
    map: canvasTex(alb, { srgb: true }),
    normalMap: normalFromCanvas(hgt, 2.2),
    emissiveMap: canvasTex(emi, { srgb: true }),
    roughnessMap: canvasTex(rgh),
  };
}

/* ------------------------------------------------------------------ */
/* Hard-surface + organic sets                                         */
/* ------------------------------------------------------------------ */

/** Painted armor plating: panel lines, bolts, edge wear and scratches. */
export function makeArmorSet(seed: number, size: number): SurfaceSet {
  const r = rng(seed);
  const n = new TileNoise(seed + 3);
  const alb = mkCanvas(size, size);
  const a = alb.getContext("2d")!;
  const hgt = mkCanvas(size, size);
  const h = hgt.getContext("2d")!;
  const rgh = mkCanvas(size, size);
  fillNoise(alb, (u, v) => 0.78 + n.fbm(u, v, 4, 5) * 0.22);
  fillNoise(rgh, (u, v) => 0.4 + n.fbm(u + 0.3, v, 6, 4) * 0.32);
  const q = rgh.getContext("2d")!;
  h.fillStyle = "#808080";
  h.fillRect(0, 0, size, size);
  const cell = size / 4;
  h.strokeStyle = "rgb(20,20,20)";
  h.lineWidth = Math.max(2, size / 170);
  a.strokeStyle = "rgba(0,0,0,0.55)";
  a.lineWidth = Math.max(1.5, size / 240);
  for (let i = 0; i <= 4; i++) {
    for (const ctx of [h, a]) {
      ctx.beginPath();
      ctx.moveTo(i * cell, 0);
      ctx.lineTo(i * cell, size);
      ctx.moveTo(0, i * cell);
      ctx.lineTo(size, i * cell);
      ctx.stroke();
    }
  }
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      if (r() < 0.45) {
        const ix = x * cell + cell * 0.2;
        const iy = y * cell + cell * 0.2;
        const iw = cell * (0.3 + r() * 0.3);
        const ih = cell * (0.2 + r() * 0.4);
        h.fillStyle = r() < 0.5 ? "rgb(160,160,160)" : "rgb(96,96,96)";
        h.fillRect(ix, iy, iw, ih);
        a.strokeStyle = "rgba(0,0,0,0.3)";
        a.strokeRect(ix, iy, iw, ih);
      }
      for (const [bx, by] of [
        [0.1, 0.1],
        [0.9, 0.1],
        [0.1, 0.9],
        [0.9, 0.9],
      ]) {
        const cx = (x + bx) * cell;
        const cy = (y + by) * cell;
        h.fillStyle = "rgb(230,230,230)";
        h.beginPath();
        h.arc(cx, cy, size / 110, 0, Math.PI * 2);
        h.fill();
        a.fillStyle = "rgba(0,0,0,0.35)";
        a.beginPath();
        a.arc(cx, cy, size / 100, 0, Math.PI * 2);
        a.fill();
      }
    }
  }
  // scratches: bright in albedo, smoother in roughness
  for (let i = 0; i < 150; i++) {
    const x = r() * size;
    const y = r() * size;
    const len = (6 + r() * 60) * (size / 512);
    const ang = r() * Math.PI;
    a.strokeStyle = `rgba(235,225,210,${0.1 + r() * 0.35})`;
    a.lineWidth = 0.6 + r() * 1.2;
    a.beginPath();
    a.moveTo(x, y);
    a.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    a.stroke();
    q.strokeStyle = "rgba(40,40,40,0.5)";
    q.lineWidth = 1;
    q.beginPath();
    q.moveTo(x, y);
    q.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    q.stroke();
  }
  // grime
  for (let i = 0; i < 20; i++) {
    const x = r() * size;
    const y = r() * size;
    const rad = (20 + r() * 80) * (size / 512);
    const g = a.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(0,0,0,${0.12 + r() * 0.2})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    a.fillStyle = g;
    a.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  return {
    map: canvasTex(alb, { srgb: true }),
    normalMap: normalFromCanvas(hgt, 1.6),
    roughnessMap: canvasTex(rgh),
  };
}

/**
 * Forged steel plate for the Vanguard suit. Laid out per plate (UV 0..1 is one
 * piece of armour): a worn bright rolled edge, a grimy crease inside it, a row
 * of rivets, hammer marks, grinding streaks, scratches and creeping rust.
 */
export function makeSuitPlateSet(seed: number, size: number): SurfaceSet {
  const r = rng(seed);
  const n = new TileNoise(seed + 7);
  const alb = mkCanvas(size, size);
  const a = alb.getContext("2d")!;
  const hgt = mkCanvas(size, size);
  const h = hgt.getContext("2d")!;
  const rgh = mkCanvas(size, size);
  // grinding streaks run along the plate; darker oxide blooms sit over them
  fillNoise(alb, (u, v) => 0.66 + (n.fbm(u, v * 0.1, 30, 3) - 0.5) * 0.2 + (n.fbm(u, v, 3, 4) - 0.5) * 0.3);
  fillNoise(rgh, (u, v) => 0.36 + (n.fbm(u, v * 0.1, 30, 3) - 0.5) * 0.18 + n.fbm(u + 0.3, v, 5, 4) * 0.3);
  fillNoise(hgt, (u, v) => 0.5 + (n.fbm(u, v, 9, 3) - 0.5) * 0.12 + (n.fbm(u, v * 0.1, 30, 2) - 0.5) * 0.05);
  const q = rgh.getContext("2d")!;
  // cool steel tint
  a.globalCompositeOperation = "multiply";
  a.fillStyle = "rgb(226,232,240)";
  a.fillRect(0, 0, size, size);
  a.globalCompositeOperation = "source-over";
  // hammer marks
  for (let i = 0; i < 46; i++) {
    const x = r() * size;
    const y = r() * size;
    const rad = (10 + r() * 26) * (size / 512);
    const up = r() < 0.4;
    const g = h.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, up ? "rgba(190,190,190,0.5)" : "rgba(60,60,60,0.55)");
    g.addColorStop(1, "rgba(128,128,128,0)");
    h.fillStyle = g;
    h.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const m = size * 0.075;
  const frame = (ctx: CanvasRenderingContext2D, inset: number, w: number, style: string) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.strokeRect(inset, inset, size - inset * 2, size - inset * 2);
  };
  // rolled edge: raised, polished bright by wear
  frame(h, m * 0.4, m * 0.8, "rgb(205,205,205)");
  frame(a, m * 0.4, m * 0.8, "rgba(236,240,246,0.42)");
  frame(q, m * 0.4, m * 0.8, "rgba(40,40,40,0.6)");
  // crease behind the roll where dirt and oil collect
  frame(h, m * 0.95, size / 110, "rgb(26,26,26)");
  frame(a, m * 0.98, size / 90, "rgba(14,12,10,0.7)");
  frame(a, m * 1.25, size / 40, "rgba(30,24,18,0.22)");
  // rivets
  const per = 7;
  const rv = (x: number, y: number) => {
    const g = h.createRadialGradient(x, y, 0, x, y, size / 58);
    g.addColorStop(0, "rgb(250,250,250)");
    g.addColorStop(0.7, "rgb(200,200,200)");
    g.addColorStop(1, "rgba(128,128,128,0)");
    h.fillStyle = g;
    h.fillRect(x - size / 50, y - size / 50, size / 25, size / 25);
    a.fillStyle = "rgba(12,12,14,0.5)";
    a.beginPath();
    a.arc(x, y + size / 300, size / 62, 0, Math.PI * 2);
    a.fill();
    a.fillStyle = "rgba(225,230,238,0.55)";
    a.beginPath();
    a.arc(x - size / 500, y - size / 500, size / 110, 0, Math.PI * 2);
    a.fill();
  };
  const ri = m * 1.75;
  for (let i = 0; i <= per; i++) {
    const t = ri + ((size - ri * 2) * i) / per;
    rv(t, ri);
    rv(t, size - ri);
    if (i > 0 && i < per) {
      rv(ri, t);
      rv(size - ri, t);
    }
  }
  // scratches and gouges down to bright metal
  for (let i = 0; i < 170; i++) {
    const x = r() * size;
    const y = r() * size;
    const len = (4 + r() * r() * 110) * (size / 512);
    const ang = r() < 0.6 ? Math.PI / 2 + (r() - 0.5) * 0.7 : r() * Math.PI;
    const deep = r() < 0.2;
    a.strokeStyle = deep ? `rgba(18,18,20,${0.3 + r() * 0.3})` : `rgba(240,244,250,${0.12 + r() * 0.35})`;
    a.lineWidth = 0.5 + r() * (deep ? 1.6 : 1.0);
    a.beginPath();
    a.moveTo(x, y);
    a.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    a.stroke();
    if (deep) {
      h.strokeStyle = "rgb(48,48,48)";
      h.lineWidth = 1.4;
      h.beginPath();
      h.moveTo(x, y);
      h.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      h.stroke();
    }
    q.strokeStyle = deep ? "rgba(200,200,200,0.4)" : "rgba(30,30,30,0.5)";
    q.lineWidth = 1;
    q.beginPath();
    q.moveTo(x, y);
    q.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    q.stroke();
  }
  // rust and soot creeping in from the lower edge and the crease
  for (let i = 0; i < 34; i++) {
    const edge = r() < 0.6;
    const x = edge ? (r() < 0.5 ? r() * m * 2.4 : size - r() * m * 2.4) : r() * size;
    const y = edge ? r() * size : size * (0.55 + r() * 0.45);
    const rad = (12 + r() * 46) * (size / 512);
    const rust = r() < 0.55;
    const g = a.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, rust ? `rgba(112,58,28,${0.22 + r() * 0.3})` : `rgba(16,14,12,${0.2 + r() * 0.3})`);
    g.addColorStop(1, rust ? "rgba(112,58,28,0)" : "rgba(16,14,12,0)");
    a.fillStyle = g;
    a.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    const g2 = q.createRadialGradient(x, y, 0, x, y, rad);
    g2.addColorStop(0, "rgba(235,235,235,0.5)");
    g2.addColorStop(1, "rgba(235,235,235,0)");
    q.fillStyle = g2;
    q.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  return {
    map: canvasTex(alb, { srgb: true, clamp: true }),
    normalMap: normalFromCanvas(hgt, 2.2, { clamp: true }),
    roughnessMap: canvasTex(rgh, { clamp: true }),
  };
}

/** Tileable cellular field: [distance to nearest cell centre, closeness to a cell border, cell id]. */
function cellField(size: number, cells: number, seed: number) {
  const r = rng(seed);
  const px = new Float32Array(cells * cells);
  const py = new Float32Array(cells * cells);
  for (let i = 0; i < cells * cells; i++) {
    px[i] = r();
    py[i] = r();
  }
  const f1 = new Float32Array(size * size);
  const edge = new Float32Array(size * size);
  const id = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * cells;
      const v = (y / size) * cells;
      const cx = Math.floor(u);
      const cy = Math.floor(v);
      let a = 9;
      let b = 9;
      let who = 0;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const gx = (((cx + i) % cells) + cells) % cells;
          const gy = (((cy + j) % cells) + cells) % cells;
          const k = gy * cells + gx;
          const d = Math.hypot(cx + i + px[k] - u, cy + j + py[k] - v);
          if (d < a) {
            b = a;
            a = d;
            who = k;
          } else if (d < b) b = d;
        }
      }
      const o = y * size + x;
      f1[o] = a;
      edge[o] = b - a;
      id[o] = (who * 0.61803) % 1;
    }
  }
  const at = (arr: Float32Array) => (u: number, v: number) =>
    arr[(Math.min(size - 1, Math.round(v * size)) % size) * size + (Math.min(size - 1, Math.round(u * size)) % size)];
  return { f1: at(f1), edge: at(edge), id: at(id) };
}

/**
 * Shade hide: overlapping scutes of wet black hide, pored and scarred, split
 * by deep fissures. The void light shows only where the fissures run deepest.
 */
export function makeShadeSkin(seed: number, size: number): SurfaceSet {
  const n = new TileNoise(seed);
  const m = new TileNoise(seed + 11);
  const big = cellField(size, 7, seed + 3);
  const fine = cellField(size, 26, seed + 5);
  const hgt = mkCanvas(size, size);
  const emi = mkCanvas(size, size);
  const rgh = mkCanvas(size, size);
  const alb = mkCanvas(size, size);
  const warp = (u: number, v: number): [number, number] => [
    (u + (m.fbm(u, v, 4, 3) - 0.5) * 0.05 + 1) % 1,
    (v + (m.fbm(u + 0.5, v + 0.2, 4, 3) - 0.5) * 0.05 + 1) % 1,
  ];
  const vein = (u: number, v: number) => {
    const wu = u + (m.fbm(u, v, 3, 3) - 0.5) * 0.22;
    const wv = v + (m.fbm(u + 0.5, v + 0.2, 3, 3) - 0.5) * 0.22;
    const a = 1 - Math.abs(n.fbm(wu, wv, 4, 3) * 2 - 1);
    return Math.pow(a, 16);
  };
  // 1 inside a scute, 0 in the fissure between two
  const scute = (u: number, v: number) => {
    const [wu, wv] = warp(u, v);
    return Math.min(1, big.edge(wu, wv) * 7);
  };
  const scale = (u: number, v: number) => {
    const [wu, wv] = warp(u, v);
    return Math.min(1, fine.edge(wu, wv) * 5);
  };
  // the light only breaks through in patches
  const lit = (u: number, v: number) => Math.max(0, Math.min(1, (m.fbm(u + 0.3, v + 0.6, 3, 2) - 0.6) * 5));
  fillNoise(hgt, (u, v) => {
    const sc = scute(u, v);
    const [wu, wv] = warp(u, v);
    const domed = Math.pow(sc, 0.5) * (0.75 + big.id(wu, wv) * 0.25);
    return 0.12 + domed * 0.46 + Math.pow(scale(u, v), 0.6) * 0.16 + n.fbm(u, v, 24, 3) * 0.14 - vein(u, v) * 0.25 - Math.pow(m.fbm(u, v, 40, 2), 3) * 0.3;
  });
  fillNoise(emi, (u, v) => {
    const crack = Math.pow(1 - scute(u, v), 9);
    return Math.min(1, crack * lit(u, v) * 1.1 + vein(u, v) * 0.9 * lit(u + 0.4, v + 0.1));
  });
  fillNoise(rgh, (u, v) => {
    const sc = scute(u, v);
    // slick on the crown of each scute, dry and crusted in the cracks
    return 0.82 - sc * 0.42 + (n.fbm(u + 0.2, v + 0.7, 10, 3) - 0.5) * 0.3 + (1 - scale(u, v)) * 0.12;
  });
  fillNoise(alb, (u, v) => {
    const [wu, wv] = warp(u, v);
    const sc = scute(u, v);
    return 0.3 + sc * 0.3 + big.id(wu, wv) * 0.16 + (m.fbm(u, v, 8, 4) - 0.5) * 0.3 + scale(u, v) * 0.1 - vein(u, v) * 0.2;
  });
  return {
    map: canvasTex(alb, { srgb: true }),
    normalMap: normalFromCanvas(hgt, 3.0),
    emissiveMap: canvasTex(emi, { srgb: true }),
    roughnessMap: canvasTex(rgh),
  };
}

/** Shade carapace: layered horn with growth ridges, pitting and chipped pale edges. */
export function makeChitinSet(seed: number, size: number): SurfaceSet {
  const n = new TileNoise(seed);
  const m = new TileNoise(seed + 5);
  const pits = cellField(size, 18, seed + 9);
  const hgt = mkCanvas(size, size);
  const rgh = mkCanvas(size, size);
  const alb = mkCanvas(size, size);
  // growth bands run across the plate, wandering like the rings of a shell
  const band = (u: number, v: number) => {
    const w = v + (n.fbm(u, v, 3, 3) - 0.5) * 0.16;
    return 0.5 + 0.5 * Math.sin(w * Math.PI * 2 * 11);
  };
  const pit = (u: number, v: number) => Math.max(0, 1 - pits.f1(u, v) * 5) * (m.fbm(u, v, 6, 2) > 0.52 ? 1 : 0);
  fillNoise(hgt, (u, v) => 0.4 + Math.pow(band(u, v), 2.2) * 0.3 + n.fbm(u, v, 20, 3) * 0.16 - pit(u, v) * 0.35 - Math.pow(m.fbm(u, v * 0.2, 28, 2), 4) * 0.5);
  fillNoise(rgh, (u, v) => 0.38 + (1 - band(u, v)) * 0.28 + pit(u, v) * 0.3 + (n.fbm(u + 0.4, v, 8, 3) - 0.5) * 0.25);
  fillNoise(alb, (u, v) => 0.34 + Math.pow(band(u, v), 3) * 0.34 + (m.fbm(u, v, 5, 4) - 0.5) * 0.32 - pit(u, v) * 0.25 + Math.pow(n.fbm(u, v, 30, 2), 5) * 1.4);
  return {
    map: canvasTex(alb, { srgb: true }),
    normalMap: normalFromCanvas(hgt, 3.4),
    roughnessMap: canvasTex(rgh),
  };
}

/** Old bone: long grain, hairline cracks, grime packed into the low spots. */
export function makeBoneSet(seed: number, size: number): SurfaceSet {
  const n = new TileNoise(seed);
  const m = new TileNoise(seed + 2);
  const hgt = mkCanvas(size, size);
  const rgh = mkCanvas(size, size);
  const alb = mkCanvas(size, size);
  const crack = (u: number, v: number) => Math.pow(1 - Math.abs(m.fbm(u, v * 0.35, 5, 3) * 2 - 1), 22);
  fillNoise(hgt, (u, v) => 0.5 + (n.fbm(u, v * 0.12, 26, 3) - 0.5) * 0.4 + (n.fbm(u, v, 14, 2) - 0.5) * 0.2 - crack(u, v) * 0.5);
  fillNoise(rgh, (u, v) => 0.5 + (n.fbm(u, v, 6, 3) - 0.5) * 0.4 + crack(u, v) * 0.3);
  fillNoise(alb, (u, v) => 0.72 + (n.fbm(u, v * 0.12, 26, 3) - 0.5) * 0.22 - Math.max(0, m.fbm(u + 0.2, v, 3, 4) - 0.48) * 1.5 - crack(u, v) * 0.5);
  return {
    map: canvasTex(alb, { srgb: true }),
    normalMap: normalFromCanvas(hgt, 2.4),
    roughnessMap: canvasTex(rgh),
  };
}

/** Parkerized gun steel: matte phosphate grain, holster wear polished through on the high spots, fine scratches. */
export function makeGunSteelSet(seed: number, size: number): SurfaceSet {
  const r = rng(seed);
  const n = new TileNoise(seed);
  const m = new TileNoise(seed + 4);
  const alb = mkCanvas(size, size);
  const hgt = mkCanvas(size, size);
  const rgh = mkCanvas(size, size);
  const worn = (u: number, v: number) => Math.max(0, Math.min(1, (m.fbm(u, v, 4, 4) - 0.56) * 5));
  fillNoise(alb, (u, v) => 0.5 + (n.fbm(u, v, 64, 2) - 0.5) * 0.06 + (m.fbm(u + 0.3, v, 6, 3) - 0.5) * 0.12 + worn(u, v) * 0.36);
  fillNoise(rgh, (u, v) => 0.66 + (n.fbm(u, v, 48, 2) - 0.5) * 0.2 - worn(u, v) * 0.36);
  fillNoise(hgt, (u, v) => 0.5 + (n.fbm(u, v, 96, 2) - 0.5) * 0.1);
  const a = alb.getContext("2d")!;
  const q = rgh.getContext("2d")!;
  for (let i = 0; i < 110; i++) {
    const x = r() * size;
    const y = r() * size;
    const len = (3 + r() * r() * 70) * (size / 256);
    const ang = (r() - 0.5) * 0.5 + (r() < 0.5 ? 0 : Math.PI / 2);
    for (const [ctx, style] of [
      [a, `rgba(215,220,228,${0.1 + r() * 0.3})`],
      [q, "rgba(60,60,60,0.5)"],
    ] as const) {
      ctx.strokeStyle = style;
      ctx.lineWidth = 0.6 + r() * 0.7;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();
    }
  }
  return { map: canvasTex(alb, { srgb: true }), normalMap: normalFromCanvas(hgt, 0.8), roughnessMap: canvasTex(rgh) };
}

/** Moulded weapon polymer: fine pebbled grain with shiny rub marks. */
export function makeGunPolymerSet(seed: number, size: number): SurfaceSet {
  const n = new TileNoise(seed);
  const m = new TileNoise(seed + 6);
  const cells = cellField(size, 64, seed + 2);
  const alb = mkCanvas(size, size);
  const hgt = mkCanvas(size, size);
  const rgh = mkCanvas(size, size);
  const rub = (u: number, v: number) => Math.max(0, Math.min(1, (m.fbm(u, v, 3, 3) - 0.58) * 6));
  fillNoise(hgt, (u, v) => 0.3 + Math.min(1, cells.edge(u, v) * 3) * 0.5 + (n.fbm(u, v, 60, 2) - 0.5) * 0.2);
  fillNoise(alb, (u, v) => 0.5 + (m.fbm(u + 0.1, v, 7, 3) - 0.5) * 0.24 + rub(u, v) * 0.2 - (1 - Math.min(1, cells.edge(u, v) * 3)) * 0.12);
  fillNoise(rgh, (u, v) => 0.78 + (n.fbm(u, v, 30, 2) - 0.5) * 0.16 - rub(u, v) * 0.34);
  return { map: canvasTex(alb, { srgb: true }), normalMap: normalFromCanvas(hgt, 1.0), roughnessMap: canvasTex(rgh) };
}

/** Oiled walnut: long wandering grain, dark pores, handling shine. */
export function makeWoodSet(seed: number, size: number): SurfaceSet {
  const n = new TileNoise(seed);
  const m = new TileNoise(seed + 3);
  const alb = mkCanvas(size, size);
  const hgt = mkCanvas(size, size);
  const rgh = mkCanvas(size, size);
  const grain = (u: number, v: number) => {
    const w = v + (m.fbm(u * 0.25, v, 3, 2) - 0.5) * 0.22;
    return 0.5 + 0.5 * Math.sin(w * Math.PI * 2 * 7 + n.fbm(u * 0.3, v, 6, 2) * 2);
  };
  const pore = (u: number, v: number) => Math.pow(n.fbm(u * 0.12, v, 70, 2), 4);
  fillNoise(alb, (u, v) => 0.44 + grain(u, v) * 0.28 + (m.fbm(u * 0.3, v, 6, 3) - 0.5) * 0.16 - pore(u, v) * 1.2);
  fillNoise(hgt, (u, v) => 0.5 + grain(u, v) * 0.12 - pore(u, v) * 1.4);
  fillNoise(rgh, (u, v) => 0.4 + (1 - grain(u, v)) * 0.14 + pore(u, v) * 1.2 + (m.fbm(u + 0.6, v, 4, 2) - 0.5) * 0.2);
  return { map: canvasTex(alb, { srgb: true }), normalMap: normalFromCanvas(hgt, 1.5), roughnessMap: canvasTex(rgh) };
}

/** Corrugated sheet (containers, shutters). */
export function makeCorrugated(size: number, ribs: number): SurfaceSet {
  const hgt = mkCanvas(size, size);
  fillNoise(hgt, (u) => 0.5 + Math.sin(u * Math.PI * 2 * ribs) * 0.42);
  return { normalMap: normalFromCanvas(hgt, 2.6) };
}

/** Olive ordnance crate face with stencil + frame. */
export function makeCrateSet(seed: number, size: number, metalImg: Img | null): SurfaceSet {
  const r = rng(seed);
  const alb = mkCanvas(size, size);
  const a = alb.getContext("2d")!;
  const hgt = mkCanvas(size, size);
  const h = hgt.getContext("2d")!;
  if (metalImg) a.drawImage(metalImg, 0, 0, size, size);
  a.globalCompositeOperation = "multiply";
  a.fillStyle = "#7d8a5c";
  a.fillRect(0, 0, size, size);
  a.globalCompositeOperation = "source-over";
  a.fillStyle = "rgba(58,68,44,0.72)";
  a.fillRect(0, 0, size, size);
  h.fillStyle = "#707070";
  h.fillRect(0, 0, size, size);
  const f = size * 0.085;
  // frame
  h.fillStyle = "rgb(225,225,225)";
  h.fillRect(0, 0, size, f);
  h.fillRect(0, size - f, size, f);
  h.fillRect(0, 0, f, size);
  h.fillRect(size - f, 0, f, size);
  a.fillStyle = "rgba(20,24,16,0.55)";
  a.fillRect(0, 0, size, f);
  a.fillRect(0, size - f, size, f);
  a.fillRect(0, 0, f, size);
  a.fillRect(size - f, 0, f, size);
  // ribs
  for (let i = 1; i < 5; i++) {
    const x = f + ((size - f * 2) * i) / 5;
    h.fillStyle = "rgb(40,40,40)";
    h.fillRect(x - size * 0.008, f, size * 0.016, size - f * 2);
    a.fillStyle = "rgba(0,0,0,0.35)";
    a.fillRect(x - size * 0.006, f, size * 0.012, size - f * 2);
  }
  // corner bolts
  for (const [bx, by] of [
    [f / 2, f / 2],
    [size - f / 2, f / 2],
    [f / 2, size - f / 2],
    [size - f / 2, size - f / 2],
  ]) {
    h.fillStyle = "#fff";
    h.beginPath();
    h.arc(bx, by, f * 0.22, 0, Math.PI * 2);
    h.fill();
  }
  // stencil
  a.fillStyle = "rgba(226,218,190,0.78)";
  a.font = `700 ${size * 0.13}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  a.textAlign = "center";
  a.fillText("VANGUARD", size / 2, size * 0.42);
  a.font = `700 ${size * 0.085}px "IBM Plex Mono", monospace`;
  a.fillText(`ORD-${10 + Math.floor(r() * 89)} · 5.56`, size / 2, size * 0.56);
  // hazard stripe
  a.save();
  a.beginPath();
  a.rect(f, size * 0.72, size - f * 2, size * 0.1);
  a.clip();
  for (let x = -size; x < size * 2; x += size * 0.1) {
    a.fillStyle = "rgba(232,150,20,0.8)";
    a.beginPath();
    a.moveTo(x, size * 0.82);
    a.lineTo(x + size * 0.05, size * 0.82);
    a.lineTo(x + size * 0.13, size * 0.72);
    a.lineTo(x + size * 0.08, size * 0.72);
    a.fill();
  }
  a.restore();
  // wear
  for (let i = 0; i < 90; i++) {
    a.strokeStyle = `rgba(200,195,180,${0.1 + r() * 0.3})`;
    a.lineWidth = 0.6 + r() * 1.6;
    const x = r() * size;
    const y = r() * size;
    a.beginPath();
    a.moveTo(x, y);
    a.lineTo(x + (r() - 0.5) * size * 0.14, y + (r() - 0.5) * size * 0.14);
    a.stroke();
  }
  return { map: canvasTex(alb, { srgb: true }), normalMap: normalFromCanvas(hgt, 2.2) };
}

/* ------------------------------------------------------------------ */
/* Sprites + decals                                                    */
/* ------------------------------------------------------------------ */

export function makeGlowSprite(size = 128) {
  const c = mkCanvas(size, size);
  const g = c.getContext("2d")!;
  const k = size / 2;
  const grd = g.createRadialGradient(k, k, 0, k, k, k);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.18, "rgba(255,255,255,0.72)");
  grd.addColorStop(0.5, "rgba(255,255,255,0.16)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return canvasTex(c, { clamp: true, srgb: true });
}

export function makeSmokeSprite(seed: number, size = 128) {
  const n = new TileNoise(seed);
  const c = mkCanvas(size, size);
  const g = c.getContext("2d")!;
  const id = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const dx = u - 0.5;
      const dy = v - 0.5;
      const d = Math.sqrt(dx * dx + dy * dy) * 2;
      const nz = n.fbm(u, v, 4, 4);
      const al = Math.max(0, 1 - d - (1 - nz) * 0.55) * 1.9;
      const i = (y * size + x) * 4;
      const sh = 190 + nz * 65;
      id.data[i] = id.data[i + 1] = id.data[i + 2] = sh;
      id.data[i + 3] = Math.min(255, al * al * 255);
    }
  }
  g.putImageData(id, 0, 0);
  return canvasTex(c, { clamp: true, srgb: true });
}

export function makeFlashSprite(size = 256) {
  const c = mkCanvas(size, size);
  const g = c.getContext("2d")!;
  const k = size / 2;
  g.translate(k, k);
  const core = g.createRadialGradient(0, 0, 0, 0, 0, k * 0.5);
  core.addColorStop(0, "rgba(255,255,255,1)");
  core.addColorStop(0.3, "rgba(255,236,190,0.9)");
  core.addColorStop(1, "rgba(255,150,40,0)");
  g.fillStyle = core;
  g.fillRect(-k, -k, size, size);
  const r = rng(7);
  for (let i = 0; i < 7; i++) {
    g.save();
    g.rotate((i / 7) * Math.PI * 2 + r() * 0.5);
    const len = k * (0.6 + r() * 0.38);
    const grd = g.createLinearGradient(0, 0, len, 0);
    grd.addColorStop(0, "rgba(255,245,215,0.95)");
    grd.addColorStop(1, "rgba(255,140,30,0)");
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(0, -k * 0.09);
    g.lineTo(len, 0);
    g.lineTo(0, k * 0.09);
    g.fill();
    g.restore();
  }
  return canvasTex(c, { clamp: true, srgb: true });
}

/** Vertical falloff used on light-shaft cones. */
export function makeShaftSprite() {
  const c = mkCanvas(8, 128);
  const g = c.getContext("2d")!;
  const grd = g.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0, "rgba(255,255,255,0)");
  grd.addColorStop(0.5, "rgba(255,255,255,0.25)");
  grd.addColorStop(1, "rgba(255,255,255,1)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 8, 128);
  return canvasTex(c, { clamp: true, srgb: true });
}

export function makeScorchDecal(seed: number, size = 256) {
  const n = new TileNoise(seed);
  const c = mkCanvas(size, size);
  const g = c.getContext("2d")!;
  const id = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const dx = u - 0.5;
      const dy = v - 0.5;
      const ang = Math.atan2(dy, dx);
      const d = Math.sqrt(dx * dx + dy * dy) * 2;
      const streak = n.value((ang / (Math.PI * 2) + 0.5) * 24, 0.5, 24) * 0.35;
      const nz = n.fbm(u, v, 6, 4) * 0.4;
      const al = Math.max(0, 1 - d - streak * d - nz * 0.6);
      const i = (y * size + x) * 4;
      id.data[i] = 8;
      id.data[i + 1] = 7;
      id.data[i + 2] = 7;
      id.data[i + 3] = Math.min(255, Math.pow(al, 0.7) * 300);
    }
  }
  g.putImageData(id, 0, 0);
  return canvasTex(c, { clamp: true, srgb: true });
}

export function makeBulletHoleDecal(size = 64) {
  const c = mkCanvas(size, size);
  const g = c.getContext("2d")!;
  const k = size / 2;
  const grd = g.createRadialGradient(k, k, 0, k, k, k);
  grd.addColorStop(0, "rgba(0,0,0,1)");
  grd.addColorStop(0.22, "rgba(0,0,0,0.95)");
  grd.addColorStop(0.34, "rgba(40,34,28,0.7)");
  grd.addColorStop(0.6, "rgba(20,17,14,0.3)");
  grd.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const r = rng(3);
  g.strokeStyle = "rgba(0,0,0,0.6)";
  for (let i = 0; i < 6; i++) {
    const ang = r() * Math.PI * 2;
    g.lineWidth = 0.6 + r();
    g.beginPath();
    g.moveTo(k + Math.cos(ang) * k * 0.2, k + Math.sin(ang) * k * 0.2);
    g.lineTo(k + Math.cos(ang) * k * (0.45 + r() * 0.4), k + Math.sin(ang) * k * (0.45 + r() * 0.4));
    g.stroke();
  }
  return canvasTex(c, { clamp: true, srgb: true });
}

export function makeRingSprite(size = 256) {
  const c = mkCanvas(size, size);
  const g = c.getContext("2d")!;
  const k = size / 2;
  const grd = g.createRadialGradient(k, k, k * 0.55, k, k, k);
  grd.addColorStop(0, "rgba(255,255,255,0)");
  grd.addColorStop(0.78, "rgba(255,255,255,0.9)");
  grd.addColorStop(0.9, "rgba(255,255,255,0.35)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return canvasTex(c, { clamp: true, srgb: true });
}

/** Text plate, used for hull numbers, signs and hazard placards. */
export function makeLabel(text: string, fg: string, bg: string | null, w = 256, hgt = 128, glow = false) {
  const c = mkCanvas(w, hgt);
  const g = c.getContext("2d")!;
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, hgt);
  }
  g.font = `800 ${hgt * 0.7}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  if (glow) {
    g.shadowColor = fg;
    g.shadowBlur = hgt * 0.16;
  }
  g.fillStyle = fg;
  g.fillText(text, w / 2, hgt * 0.54, w * 0.92);
  return canvasTex(c, { clamp: true, srgb: true });
}

export function makeHazardStripes(size = 128) {
  const c = mkCanvas(size, size);
  const g = c.getContext("2d")!;
  g.fillStyle = "#161412";
  g.fillRect(0, 0, size, size);
  g.fillStyle = "#d98a12";
  for (let x = -size; x < size * 2; x += size / 2) {
    g.beginPath();
    g.moveTo(x, size);
    g.lineTo(x + size / 4, size);
    g.lineTo(x + size / 4 + size, 0);
    g.lineTo(x + size, 0);
    g.fill();
  }
  const r = rng(5);
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(20,16,12,${r() * 0.5})`;
    g.fillRect(r() * size, r() * size, r() * 14, r() * 5);
  }
  return canvasTex(c, { srgb: true });
}
