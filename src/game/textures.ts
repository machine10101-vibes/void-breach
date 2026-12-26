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
 * Formed ceramic plate for the Vanguard suit. Laid out per plate (UV 0..1 is one
 * piece of armour), so the trim groove, raised lip and worn rim follow each
 * plate's own outline.
 */
export function makeSuitPlateSet(seed: number, size: number): SurfaceSet {
  const r = rng(seed);
  const n = new TileNoise(seed + 7);
  const alb = mkCanvas(size, size);
  const a = alb.getContext("2d")!;
  const hgt = mkCanvas(size, size);
  const h = hgt.getContext("2d")!;
  const rgh = mkCanvas(size, size);
  fillNoise(alb, (u, v) => 0.84 + n.fbm(u, v, 4, 5) * 0.16 - Math.max(0, v - 0.55) * 0.14);
  fillNoise(rgh, (u, v) => 0.4 + n.fbm(u + 0.3, v, 6, 4) * 0.28 + Math.max(0, v - 0.6) * 0.3);
  const q = rgh.getContext("2d")!;
  h.fillStyle = "#808080";
  h.fillRect(0, 0, size, size);
  const rr = (ctx: CanvasRenderingContext2D, m: number, rad: number) => {
    const w = size - m * 2;
    ctx.beginPath();
    ctx.moveTo(m + rad, m);
    ctx.arcTo(m + w, m, m + w, m + w, rad);
    ctx.arcTo(m + w, m + w, m, m + w, rad);
    ctx.arcTo(m, m + w, m, m, rad);
    ctx.arcTo(m, m, m + w, m, rad);
    ctx.closePath();
  };
  const m = size * 0.085;
  // rim: bare, darker alloy where the paint has rubbed through
  a.strokeStyle = "rgba(52,50,48,0.5)";
  a.lineWidth = m * 0.55;
  a.strokeRect(m * 0.27, m * 0.27, size - m * 0.54, size - m * 0.54);
  q.strokeStyle = "rgba(50,50,50,0.7)";
  q.lineWidth = m * 0.55;
  q.strokeRect(m * 0.27, m * 0.27, size - m * 0.54, size - m * 0.54);
  // raised lip, then the recessed trim groove inside it
  rr(h, m * 0.7, size * 0.07);
  h.strokeStyle = "rgb(176,176,176)";
  h.lineWidth = size / 46;
  h.stroke();
  for (const ctx of [h, a]) {
    rr(ctx, m, size * 0.06);
    ctx.strokeStyle = ctx === h ? "rgb(24,24,24)" : "rgba(8,8,10,0.72)";
    ctx.lineWidth = ctx === h ? size / 100 : size / 150;
    ctx.stroke();
  }
  // break line and an inset panel across the lower third
  for (const ctx of [h, a]) {
    ctx.strokeStyle = ctx === h ? "rgb(40,40,40)" : "rgba(8,8,10,0.55)";
    ctx.lineWidth = ctx === h ? size / 130 : size / 200;
    ctx.beginPath();
    ctx.moveTo(m, size * 0.66);
    ctx.lineTo(size * 0.36, size * 0.66);
    ctx.lineTo(size * 0.42, size * 0.71);
    ctx.lineTo(size * 0.58, size * 0.71);
    ctx.lineTo(size * 0.64, size * 0.66);
    ctx.lineTo(size - m, size * 0.66);
    ctx.stroke();
  }
  h.fillStyle = "rgb(104,104,104)";
  h.fillRect(size * 0.3, size * 0.76, size * 0.4, size * 0.09);
  a.strokeStyle = "rgba(8,8,10,0.4)";
  a.lineWidth = size / 220;
  a.strokeRect(size * 0.3, size * 0.76, size * 0.4, size * 0.09);
  // cooling slots
  for (let i = 0; i < 4; i++) {
    const x = size * (0.36 + i * 0.075);
    h.fillStyle = "rgb(30,30,30)";
    h.fillRect(x, size * 0.78, size * 0.045, size * 0.05);
    a.fillStyle = "rgba(6,6,8,0.85)";
    a.fillRect(x, size * 0.78, size * 0.045, size * 0.05);
  }
  // fasteners at the groove corners
  for (const [bx, by] of [
    [0.15, 0.15],
    [0.85, 0.15],
    [0.15, 0.6],
    [0.85, 0.6],
  ]) {
    h.fillStyle = "rgb(215,215,215)";
    h.beginPath();
    h.arc(bx * size, by * size, size / 80, 0, Math.PI * 2);
    h.fill();
    h.fillStyle = "rgb(70,70,70)";
    h.beginPath();
    h.arc(bx * size, by * size, size / 190, 0, Math.PI * 2);
    h.fill();
    a.fillStyle = "rgba(30,30,34,0.5)";
    a.beginPath();
    a.arc(bx * size, by * size, size / 72, 0, Math.PI * 2);
    a.fill();
  }
  // chips along the rim
  for (let i = 0; i < 260; i++) {
    const t = r() * size;
    const d = r() * r() * m * 1.5;
    const side = Math.floor(r() * 4);
    const x = side === 0 ? d : side === 1 ? size - d : t;
    const y = side === 2 ? d : side === 3 ? size - d : t;
    const rad = (1 + r() * 4) * (size / 512);
    a.fillStyle = `rgba(48,46,44,${0.35 + r() * 0.45})`;
    a.beginPath();
    a.ellipse(x, y, rad * (1 + r() * 2), rad, r() * 3, 0, Math.PI * 2);
    a.fill();
    h.fillStyle = "rgb(100,100,100)";
    h.fill();
  }
  // scratches: paint scored through to primer, slightly glossier
  for (let i = 0; i < 110; i++) {
    const x = r() * size;
    const y = r() * size;
    const len = (5 + r() * 50) * (size / 512);
    const ang = r() * Math.PI;
    a.strokeStyle = r() < 0.6 ? `rgba(70,68,66,${0.12 + r() * 0.3})` : `rgba(255,252,244,${0.15 + r() * 0.3})`;
    a.lineWidth = 0.6 + r() * 1.1;
    a.beginPath();
    a.moveTo(x, y);
    a.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    a.stroke();
    q.strokeStyle = "rgba(40,40,40,0.45)";
    q.lineWidth = 1;
    q.beginPath();
    q.moveTo(x, y);
    q.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    q.stroke();
  }
  // soot and dust worked into the lower edges
  for (let i = 0; i < 16; i++) {
    const x = r() * size;
    const y = size * (0.45 + r() * 0.55);
    const rad = (20 + r() * 70) * (size / 512);
    const g = a.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(30,24,18,${0.1 + r() * 0.2})`);
    g.addColorStop(1, "rgba(30,24,18,0)");
    a.fillStyle = g;
    a.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  return {
    map: canvasTex(alb, { srgb: true, clamp: true }),
    normalMap: normalFromCanvas(hgt, 1.8, { clamp: true }),
    roughnessMap: canvasTex(rgh, { clamp: true }),
  };
}

/** Shade carapace: cracked obsidian with glowing veins. */
export function makeShadeSkin(seed: number, size: number): SurfaceSet {
  const n = new TileNoise(seed);
  const m = new TileNoise(seed + 11);
  const hgt = mkCanvas(size, size);
  const emi = mkCanvas(size, size);
  const rgh = mkCanvas(size, size);
  const alb = mkCanvas(size, size);
  const vein = (u: number, v: number) => {
    const wu = u + (m.fbm(u, v, 3, 3) - 0.5) * 0.22;
    const wv = v + (m.fbm(u + 0.5, v + 0.2, 3, 3) - 0.5) * 0.22;
    const a = 1 - Math.abs(n.fbm(wu, wv, 4, 3) * 2 - 1);
    return Math.pow(a, 14);
  };
  fillNoise(hgt, (u, v) => {
    const ve = vein(u, v);
    return 0.35 + n.fbm(u, v, 8, 5) * 0.55 - ve * 0.5 + Math.pow(m.fbm(u, v, 16, 3), 2) * 0.25;
  });
  fillNoise(emi, (u, v) => Math.min(1, vein(u, v) * 2.4));
  fillNoise(rgh, (u, v) => 0.25 + n.fbm(u + 0.2, v + 0.7, 8, 4) * 0.5);
  fillNoise(alb, (u, v) => 0.45 + m.fbm(u, v, 6, 4) * 0.55 - vein(u, v) * 0.3);
  // roughness lives in G
  return {
    map: canvasTex(alb, { srgb: true }),
    normalMap: normalFromCanvas(hgt, 3.2),
    emissiveMap: canvasTex(emi, { srgb: true }),
    roughnessMap: canvasTex(rgh),
  };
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
