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

export type FacadeKind = "stucco" | "brick" | "panel";
export type FacadeStyle = {
  seed: number;
  kind: FacadeKind;
  tint: string;
  frame: string;
  lit: number;
  /** Window opening inside one bay × floor cell: [x0, x1, y0, y1] as fractions, y measured up from the floor line. */
  win: [number, number, number, number];
  /** How far the glass sits behind the wall face, metres. */
  depth: number;
};

export const FACADE_STYLES: FacadeStyle[] = [
  { seed: 11, kind: "stucco", tint: "#b3a797", frame: "#2b2925", lit: 0.13, win: [0.22, 0.78, 0.25, 0.77], depth: 0.2 },
  { seed: 23, kind: "brick", tint: "#9a5c42", frame: "#1b1917", lit: 0.1, win: [0.27, 0.73, 0.2, 0.8], depth: 0.24 },
  { seed: 37, kind: "panel", tint: "#7f8a93", frame: "#30343a", lit: 0.16, win: [0.1, 0.9, 0.3, 0.8], depth: 0.3 },
];

/** Shopfront opening inside one ground-floor bay: [x0, x1, top] as fractions, top measured up from the pavement. */
export const SHOP_OPEN: [number, number, number] = [0.08, 0.92, 0.74];

type Ctx = CanvasRenderingContext2D;
const hexRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const rgb = (r: number, g: number, b: number) =>
  `rgb(${Math.max(0, Math.min(255, r)) | 0},${Math.max(0, Math.min(255, g)) | 0},${Math.max(0, Math.min(255, b)) | 0})`;
const grey = (v: number) => rgb(v, v, v);

/** Running-bond brickwork with per-brick colour drift. `h` receives the matching height field. */
function drawBricks(a: Ctx, h: Ctx | null, x0: number, y0: number, w: number, hh: number, course: number, len: number, base: [number, number, number], r: Rng) {
  a.fillStyle = rgb(base[0] * 0.5 + 34, base[1] * 0.5 + 34, base[2] * 0.5 + 34);
  a.fillRect(x0, y0, w, hh);
  if (h) {
    h.fillStyle = grey(92);
    h.fillRect(x0, y0, w, hh);
  }
  const gap = Math.max(0.8, course * 0.17);
  let row = 0;
  for (let y = y0; y < y0 + hh - 0.01; y += course, row++) {
    const off = row % 2 ? len / 2 : 0;
    for (let x = x0 - off; x < x0 + w; x += len) {
      const k = 0.7 + r() * 0.46 - (r() < 0.07 ? 0.3 : 0);
      const warm = (r() - 0.5) * 22;
      const bx = Math.max(x0, x + gap / 2);
      const bwid = Math.min(x0 + w, x + len - gap / 2) - bx;
      if (bwid <= 0) continue;
      a.fillStyle = rgb(base[0] * k + warm, base[1] * k, base[2] * k - warm * 0.5);
      a.fillRect(bx, y + gap / 2, bwid, course - gap);
      if (h) {
        h.fillStyle = grey(168 + r() * 56);
        h.fillRect(bx, y + gap / 2, bwid, course - gap);
      }
    }
  }
}

/** Photo grain laid over a painted base so flat fills pick up real pitting and staining. */
function grain(a: Ctx, img: Img | null, W: number, H: number, alpha: number) {
  if (!img) return;
  a.save();
  a.globalAlpha = alpha;
  a.globalCompositeOperation = "overlay";
  const s = Math.min(H, W);
  for (let x = 0; x < W; x += s) for (let y = 0; y < H; y += s) a.drawImage(img, x, y, s, s);
  a.restore();
}

function streak(a: Ctx, x: number, y: number, w: number, len: number, col: string, alpha: number) {
  const g = a.createLinearGradient(0, y, 0, y + len);
  g.addColorStop(0, col.replace("A", String(alpha)));
  g.addColorStop(1, col.replace("A", "0"));
  a.fillStyle = g;
  a.fillRect(x, y, w, len);
}

/** One glazed opening: frame, sashes, glass, and whatever is going on behind it. */
function paintWindow(a: Ctx, h: Ctx, e: Ctx, q: Ctx, x: number, y: number, w: number, hh: number, st: FacadeStyle, r: Rng, scale: number) {
  const roll = r();
  const lit = roll < st.lit;
  const cold = lit && r() < 0.22;
  const boarded = !lit && roll > 0.88;
  const broken = !lit && !boarded && roll > 0.64;
  const fr = Math.max(2, 6.5 * scale);
  a.fillStyle = st.frame;
  a.fillRect(x, y, w, hh);
  h.fillStyle = grey(150);
  h.fillRect(x, y, w, hh);
  q.fillStyle = "rgb(0,140,0)";
  q.fillRect(x, y, w, hh);
  e.fillStyle = "#000";
  e.fillRect(x, y, w, hh);
  const gx = x + fr;
  const gy = y + fr;
  const gw = w - fr * 2;
  const gh = hh - fr * 2;
  h.fillStyle = grey(96);
  h.fillRect(gx, gy, gw, gh);

  if (boarded) {
    const planks = 5 + Math.floor(r() * 2);
    const open = r() < 0.4 ? 1 : 0;
    a.fillStyle = "#050607";
    a.fillRect(gx, gy, gw, gh);
    for (let i = open; i < planks; i++) {
      const py = gy + (i * gh) / planks;
      const shade = 60 + r() * 44;
      const skew = (r() - 0.5) * 3 * scale;
      a.fillStyle = rgb(shade + 24, shade + 8, shade - 12);
      a.fillRect(gx - fr * 0.6, py + 1 + skew, gw + fr * 1.2, gh / planks - 2);
      a.fillStyle = "rgba(0,0,0,0.22)";
      for (let k = 0; k < 4; k++) a.fillRect(gx + r() * gw * 0.8, py + 1 + skew + r() * (gh / planks - 3), gw * (0.1 + r() * 0.3), 1);
      a.fillStyle = "rgba(20,18,16,0.8)";
      for (const nx of [0.06, 0.94]) a.fillRect(gx + gw * nx - scale, py + gh / planks / 2 + skew - scale, 2 * scale, 2 * scale);
      h.fillStyle = grey(180 + r() * 40);
      h.fillRect(gx - fr * 0.6, py + 1 + skew, gw + fr * 1.2, gh / planks - 2);
    }
    q.fillStyle = "rgb(0,228,0)";
    q.fillRect(gx, gy, gw, gh);
    return;
  }

  const g = a.createLinearGradient(gx, gy, gx + gw * 0.4, gy + gh);
  g.addColorStop(0, "#0a1015");
  g.addColorStop(0.55, "#1a252e");
  g.addColorStop(1, "#070a0d");
  a.fillStyle = g;
  a.fillRect(gx, gy, gw, gh);
  q.fillStyle = "rgb(0,34,0)";
  q.fillRect(gx, gy, gw, gh);
  if (!lit && r() < 0.5) {
    // drawn curtains or a blind, barely visible in the dark room
    a.fillStyle = `rgba(${150 + r() * 60},${140 + r() * 50},${120 + r() * 40},0.16)`;
    if (r() < 0.5) a.fillRect(gx, gy, gw, gh * (0.3 + r() * 0.6));
    else {
      const cw = gw * (0.18 + r() * 0.2);
      a.fillRect(gx, gy, cw, gh);
      a.fillRect(gx + gw - cw, gy, cw, gh);
    }
  }
  // sky caught in the glass
  a.fillStyle = "rgba(190,130,90,0.11)";
  for (const [p0, p1] of [
    [0.08, 0.3],
    [0.42, 0.52],
  ]) {
    a.beginPath();
    a.moveTo(gx + gw * p0, gy + gh);
    a.lineTo(gx + gw * (p0 + 0.3), gy);
    a.lineTo(gx + gw * (p1 + 0.3), gy);
    a.lineTo(gx + gw * p1, gy + gh);
    a.fill();
  }
  if (lit) {
    const c1 = cold ? [96, 232, 222] : [255, 186, 104];
    const c2 = cold ? [16, 78, 86] : [128, 52, 14];
    e.save();
    e.beginPath();
    e.rect(gx, gy, gw, gh);
    e.clip();
    const lg = e.createLinearGradient(0, gy, 0, gy + gh);
    lg.addColorStop(0, rgb(c1[0] * 0.78, c1[1] * 0.78, c1[2] * 0.78));
    lg.addColorStop(1, rgb(c2[0], c2[1], c2[2]));
    e.fillStyle = lg;
    e.fillRect(gx, gy, gw, gh);
    // the lamp itself
    const lx = gx + gw * (0.25 + r() * 0.5);
    const ly = gy + gh * (0.05 + r() * 0.2);
    const rg = e.createRadialGradient(lx, ly, 0, lx, ly, gh * 0.55);
    rg.addColorStop(0, rgb(c1[0] + 30, c1[1] + 40, c1[2] + 60));
    rg.addColorStop(1, "rgba(0,0,0,0)");
    e.fillStyle = rg;
    e.fillRect(gx, gy, gw, gh);
    // room: a doorway or wardrobe on the back wall, a shelf, something on the sill
    e.fillStyle = "rgba(0,0,0,0.42)";
    if (r() < 0.7) e.fillRect(gx + gw * r() * 0.6, gy + gh * 0.28, gw * (0.16 + r() * 0.16), gh);
    if (r() < 0.6) {
      const sy = gy + gh * (0.34 + r() * 0.2);
      e.fillRect(gx + gw * 0.1, sy, gw * 0.8, Math.max(1, 2 * scale));
      for (let k = 0; k < 6; k++) e.fillRect(gx + gw * (0.12 + r() * 0.7), sy - gh * (0.04 + r() * 0.07), gw * (0.03 + r() * 0.05), gh * 0.11);
    }
    e.fillStyle = "rgba(0,0,0,0.8)";
    if (r() < 0.55) e.fillRect(gx + r() * gw * 0.7, gy + gh * (0.72 + r() * 0.12), gw * (0.1 + r() * 0.25), gh * 0.3);
    // dressing
    const dress = r();
    if (dress < 0.42) {
      const cover = 0.25 + r() * 0.75;
      const slats = Math.max(4, Math.round((gh * cover) / (3.2 * scale)));
      e.fillStyle = "rgba(0,0,0,0.5)";
      for (let i = 0; i < slats; i++) e.fillRect(gx, gy + (i / slats) * gh * cover, gw, (gh * cover) / slats / 2);
    } else if (dress < 0.8) {
      for (const side of [0, 1]) {
        const cw = gw * (0.12 + r() * 0.24);
        const cx0 = side ? gx + gw - cw : gx;
        e.fillStyle = "rgba(0,0,0,0.42)";
        e.fillRect(cx0, gy, cw, gh);
        e.fillStyle = "rgba(0,0,0,0.3)";
        for (let k = 0; k < 5; k++) e.fillRect(cx0 + (k + 0.3) * (cw / 5), gy, Math.max(1, cw / 14), gh);
      }
    }
    e.restore();
    a.fillStyle = cold ? "rgba(60,200,190,0.5)" : "rgba(230,140,60,0.5)";
    a.fillRect(gx, gy, gw, gh);
  }
  if (broken) {
    const cx = gx + gw * (0.3 + r() * 0.4);
    const cy = gy + gh * (0.3 + r() * 0.4);
    const n = 11;
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const rad = (i % 2 ? 0.18 : 0.5) * (0.6 + r() * 0.8) * Math.min(gw, gh);
      pts.push([Math.max(gx, Math.min(gx + gw, cx + Math.cos(ang) * rad)), Math.max(gy, Math.min(gy + gh, cy + Math.sin(ang) * rad))]);
    }
    a.fillStyle = "#020304";
    a.beginPath();
    pts.forEach(([px, py], i) => (i ? a.lineTo(px, py) : a.moveTo(px, py)));
    a.fill();
    q.fillStyle = "rgb(0,240,0)";
    q.beginPath();
    pts.forEach(([px, py], i) => (i ? q.lineTo(px, py) : q.moveTo(px, py)));
    q.fill();
    // cracks running out from the hole
    a.strokeStyle = "rgba(190,210,220,0.34)";
    a.lineWidth = Math.max(0.8, 1.1 * scale);
    for (let i = 0; i < n; i += 2) {
      a.beginPath();
      a.moveTo(pts[i][0], pts[i][1]);
      a.lineTo(Math.max(gx, Math.min(gx + gw, pts[i][0] + (pts[i][0] - cx) * 0.7)), Math.max(gy, Math.min(gy + gh, pts[i][1] + (pts[i][1] - cy) * 0.7)));
      a.stroke();
    }
  }
  // sashes
  const mull = Math.max(1.5, 3.6 * scale);
  const bars: [number, number, number, number][] = [];
  if (st.kind === "brick") {
    bars.push([gx, gy + gh * 0.5 - mull * 0.7, gw, mull * 1.4]);
    bars.push([gx + gw / 2 - mull / 2, gy, mull, gh * 0.5]);
  } else if (st.kind === "stucco") {
    bars.push([gx + gw / 2 - mull / 2, gy, mull, gh]);
    bars.push([gx, gy + gh * 0.3, gw, mull]);
  } else {
    for (const p of [0.25, 0.5, 0.75]) bars.push([gx + gw * p - mull / 2, gy, mull, gh]);
    bars.push([gx, gy + gh * 0.72, gw, mull]);
  }
  for (const [bx, by, bwid, bh] of bars) {
    a.fillStyle = st.frame;
    a.fillRect(bx, by, bwid, bh);
    h.fillStyle = grey(150);
    h.fillRect(bx, by, bwid, bh);
    e.fillStyle = "#000";
    e.fillRect(bx, by, bwid, bh);
    q.fillStyle = "rgb(0,140,0)";
    q.fillRect(bx, by, bwid, bh);
  }
  // the head of the opening throws a shadow down the glass; dirt gathers on the bottom rail
  const sh = a.createLinearGradient(0, y, 0, y + hh * 0.22);
  sh.addColorStop(0, "rgba(0,0,0,0.6)");
  sh.addColorStop(1, "rgba(0,0,0,0)");
  a.fillStyle = sh;
  a.fillRect(x, y, w, hh * 0.22);
  const dg = a.createLinearGradient(0, gy + gh * 0.8, 0, gy + gh);
  dg.addColorStop(0, "rgba(70,58,44,0)");
  dg.addColorStop(1, "rgba(70,58,44,0.3)");
  a.fillStyle = dg;
  a.fillRect(gx, gy + gh * 0.8, gw, gh * 0.2);
}

export function makeFacade(style: FacadeStyle, wallImg: Img | null, scale: number): SurfaceSet {
  const W = Math.round(2048 * scale);
  const Hh = Math.round(1024 * scale);
  const r = rng(style.seed);
  const bw = W / FACADE_BAYS;
  const fh = Hh / FACADE_FLOORS;
  const tint = hexRgb(style.tint);

  const alb = mkCanvas(W, Hh);
  const a = alb.getContext("2d")!;
  const hgt = mkCanvas(W, Hh);
  const h = hgt.getContext("2d")!;
  const emi = mkCanvas(W, Hh);
  const e = emi.getContext("2d")!;
  const rgh = mkCanvas(W / 2, Hh / 2);
  const q = rgh.getContext("2d")!;
  q.scale(0.5, 0.5);

  e.fillStyle = "#000";
  e.fillRect(0, 0, W, Hh);
  q.fillStyle = "rgb(0,236,0)";
  q.fillRect(0, 0, W, Hh);

  const [wx0f, wx1f, wy0f, wy1f] = style.win;
  const wx0 = bw * wx0f;
  const ww = bw * (wx1f - wx0f);
  const wy0 = fh * (1 - wy1f);
  const wh = fh * (wy1f - wy0f);
  const course = fh / 40;

  // --- the wall itself ---
  if (style.kind === "brick") {
    drawBricks(a, h, 0, 0, W, Hh, course, bw / 13, tint, r);
    grain(a, wallImg, W, Hh, 0.5);
    for (let f = 0; f < FACADE_FLOORS; f++) {
      // stone string course on each floor line
      const y = f * fh;
      a.fillStyle = "#8b8378";
      a.fillRect(0, y, W, course * 2);
      a.fillStyle = "rgba(0,0,0,0.35)";
      a.fillRect(0, y + course * 2, W, Math.max(1, 2 * scale));
      for (let x = 0; x < W; x += bw / 2.5) a.fillRect(x + r() * 6 * scale, y, Math.max(1, 1.5 * scale), course * 2);
      h.fillStyle = grey(235);
      h.fillRect(0, y, W, course * 2);
      for (let b = 0; b < FACADE_BAYS; b++) {
        // soldier-course lintel over each opening
        const lx = b * bw + wx0 - course * 2;
        const ly = y + wy0 - course * 2.6;
        const n = Math.ceil((ww + course * 4) / course);
        for (let i = 0; i < n; i++) {
          const k = 0.62 + r() * 0.34;
          a.fillStyle = rgb(tint[0] * k, tint[1] * k, tint[2] * k);
          a.fillRect(lx + i * course + 0.5, ly, course - 1, course * 2.6 - 1);
          h.fillStyle = grey(205 + r() * 40);
          h.fillRect(lx + i * course + 0.5, ly, course - 1, course * 2.6 - 1);
        }
      }
    }
  } else if (style.kind === "stucco") {
    a.fillStyle = style.tint;
    a.fillRect(0, 0, W, Hh);
    h.fillStyle = grey(150);
    h.fillRect(0, 0, W, Hh);
    if (wallImg) {
      a.save();
      a.globalCompositeOperation = "multiply";
      a.globalAlpha = 0.7;
      for (let x = 0; x < W; x += Hh) a.drawImage(wallImg, x, 0, Hh, Hh);
      a.restore();
      a.fillStyle = "rgba(190,178,160,0.3)";
      a.fillRect(0, 0, W, Hh);
      h.save();
      h.globalAlpha = 0.28;
      h.filter = "grayscale(1)";
      for (let x = 0; x < W; x += Hh) h.drawImage(wallImg, x, 0, Hh, Hh);
      h.restore();
    }
    // render has fallen away in places, showing the brick behind
    for (let i = 0; i < 9; i++) {
      const px = r() * W;
      const py = r() * Hh;
      const rad = (26 + r() * 70) * scale;
      const path = () => {
        a.beginPath();
        h.beginPath();
        for (let k = 0; k < 12; k++) {
          const ang = (k / 12) * Math.PI * 2;
          const rr = rad * (0.55 + r() * 0.6);
          const vx = px + Math.cos(ang) * rr * 1.5;
          const vy = py + Math.sin(ang) * rr;
          if (k) {
            a.lineTo(vx, vy);
            h.lineTo(vx, vy);
          } else {
            a.moveTo(vx, vy);
            h.moveTo(vx, vy);
          }
        }
        a.closePath();
        h.closePath();
      };
      a.save();
      h.save();
      path();
      a.clip();
      h.clip();
      drawBricks(a, h, px - rad * 2, Math.floor((py - rad * 1.3) / course) * course, rad * 4, rad * 2.6, course, bw / 13, [132, 78, 58], r);
      a.fillStyle = "rgba(0,0,0,0.22)";
      a.fillRect(px - rad * 2, py - rad * 1.3, rad * 4, rad * 2.6);
      h.fillStyle = "rgba(0,0,0,0.5)";
      h.fillRect(px - rad * 2, py - rad * 1.3, rad * 4, rad * 2.6);
      a.restore();
      h.restore();
    }
    // hairline cracks
    a.strokeStyle = "rgba(18,14,10,0.6)";
    h.strokeStyle = grey(40);
    a.lineWidth = h.lineWidth = Math.max(0.8, 1.2 * scale);
    for (let i = 0; i < 16; i++) {
      let px = r() * W;
      let py = r() * Hh;
      a.beginPath();
      h.beginPath();
      a.moveTo(px, py);
      h.moveTo(px, py);
      for (let k = 0; k < 9; k++) {
        px += (r() - 0.5) * 26 * scale;
        py += (4 + r() * 22) * scale;
        a.lineTo(px, py);
        h.lineTo(px, py);
      }
      a.stroke();
      h.stroke();
    }
    for (let f = 0; f < FACADE_FLOORS; f++) {
      const y = f * fh;
      a.fillStyle = "rgba(24,21,18,0.34)";
      a.fillRect(0, y, W, fh * 0.085);
      h.fillStyle = grey(232);
      h.fillRect(0, y, W, fh * 0.085);
      a.fillStyle = "rgba(0,0,0,0.4)";
      a.fillRect(0, y + fh * 0.085, W, 3 * scale);
    }
  } else {
    // precast panels: one per bay and floor, with open joints and form-tie holes
    a.fillStyle = style.tint;
    a.fillRect(0, 0, W, Hh);
    h.fillStyle = grey(170);
    h.fillRect(0, 0, W, Hh);
    for (let f = 0; f < FACADE_FLOORS; f++)
      for (let b = 0; b < FACADE_BAYS; b++) {
        const k = 0.86 + r() * 0.22;
        a.fillStyle = rgb(tint[0] * k, tint[1] * k, tint[2] * k);
        a.fillRect(b * bw, f * fh, bw, fh);
        // spandrel under the glazing reads a shade darker
        a.fillStyle = "rgba(20,24,28,0.22)";
        a.fillRect(b * bw + wx0, f * fh + wy0 + wh, ww, fh - wy0 - wh);
      }
    grain(a, wallImg, W, Hh, 0.42);
    const jw = Math.max(2, 4 * scale);
    for (let f = 0; f < FACADE_FLOORS; f++) {
      a.fillStyle = "rgba(4,5,6,0.8)";
      a.fillRect(0, f * fh, W, jw);
      h.fillStyle = grey(30);
      h.fillRect(0, f * fh, W, jw);
    }
    for (let b = 0; b < FACADE_BAYS; b++) {
      a.fillStyle = "rgba(4,5,6,0.8)";
      a.fillRect(b * bw, 0, jw, Hh);
      h.fillStyle = grey(30);
      h.fillRect(b * bw, 0, jw, Hh);
      for (let f = 0; f < FACADE_FLOORS; f++)
        for (const [tx, ty] of [
          [0.04, 0.08],
          [0.96, 0.08],
          [0.04, 0.92],
          [0.96, 0.92],
          [0.5, 0.1],
          [0.5, 0.92],
        ]) {
          a.fillStyle = "rgba(0,0,0,0.6)";
          a.beginPath();
          a.arc(b * bw + bw * tx + jw / 2, f * fh + fh * ty, 2.6 * scale, 0, Math.PI * 2);
          a.fill();
          h.fillStyle = grey(20);
          h.beginPath();
          h.arc(b * bw + bw * tx + jw / 2, f * fh + fh * ty, 2.6 * scale, 0, Math.PI * 2);
          h.fill();
        }
    }
  }

  // --- openings ---
  for (let f = 0; f < FACADE_FLOORS; f++) {
    for (let b = 0; b < FACADE_BAYS; b++) {
      const x = b * bw + wx0;
      const y = f * fh + wy0;
      paintWindow(a, h, e, q, x, y, ww, wh, style, r, scale);
      // rain tracks off the sill, and rust where the fixings weep
      const streaks = 4 + Math.floor(r() * 6);
      for (let i = 0; i < streaks; i++) {
        const sx = x + r() * ww;
        streak(a, sx, y + wh, (2 + r() * 7) * scale, fh * (0.1 + r() * 0.28), "rgba(12,9,6,A)", 0.28 + r() * 0.36);
      }
      for (const sx of [x - 2 * scale, x + ww]) streak(a, sx, y + wh, 3 * scale, fh * (0.12 + r() * 0.2), "rgba(20,14,8,A)", 0.5);
      if (r() < 0.2) streak(a, x + r() * ww, y + wh, (5 + r() * 9) * scale, fh * (0.2 + r() * 0.3), "rgba(120,58,22,A)", 0.45);
      // soot licking up from the burnt-out ones
      if (r() < 0.12) {
        const sg = a.createLinearGradient(0, y - fh * 0.4, 0, y);
        sg.addColorStop(0, "rgba(0,0,0,0)");
        sg.addColorStop(1, "rgba(0,0,0,0.72)");
        a.fillStyle = sg;
        a.fillRect(x - ww * 0.1, y - fh * 0.4, ww * 1.2, fh * 0.4);
      }
    }
  }
  // long water stains running down from the floor lines
  for (let i = 0; i < 46; i++) {
    const x = r() * W;
    const y = Math.floor(r() * FACADE_FLOORS) * fh;
    streak(a, x, y, (3 + r() * 16) * scale, fh * (0.3 + r() * 0.9), r() < 0.75 ? "rgba(10,8,6,A)" : "rgba(200,190,170,A)", 0.1 + r() * 0.2);
  }
  // large stains and soot
  for (let i = 0; i < 30; i++) {
    const x = r() * W;
    const y = r() * Hh;
    const rad = (30 + r() * 150) * scale;
    const g = a.createRadialGradient(x, y, 0, x, y, rad);
    const dark = r() < 0.75;
    g.addColorStop(0, dark ? `rgba(8,6,5,${0.14 + r() * 0.22})` : `rgba(170,150,128,${0.06 + r() * 0.08})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    a.fillStyle = g;
    a.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // bullet pocks with a pale spall ring
  for (let i = 0; i < 70; i++) {
    const x = r() * W;
    const y = r() * Hh;
    const rad = (1.0 + r() * 2.4) * scale;
    a.fillStyle = "rgba(190,180,165,0.24)";
    a.beginPath();
    a.arc(x, y, rad * 1.7, 0, Math.PI * 2);
    a.fill();
    a.fillStyle = "rgba(0,0,0,0.7)";
    a.beginPath();
    a.arc(x, y, rad, 0, Math.PI * 2);
    a.fill();
    h.fillStyle = "rgb(0,0,0)";
    h.beginPath();
    h.arc(x, y, rad * 1.3, 0, Math.PI * 2);
    h.fill();
  }

  return {
    map: canvasTex(alb, { srgb: true }),
    normalMap: normalFromCanvas(hgt, style.kind === "brick" ? 2.0 : style.kind === "stucco" ? 1.5 : 2.4),
    emissiveMap: canvasTex(emi, { srgb: true }),
    roughnessMap: canvasTex(rgh),
  };
}

/** Plain brick for party walls and the backs of buildings. Tiles every 6.4 m. */
export function makeBrickWall(seed: number, size: number, wallImg: Img | null): SurfaceSet {
  const r = rng(seed);
  const alb = mkCanvas(size, size);
  const a = alb.getContext("2d")!;
  const hgt = mkCanvas(size, size);
  const h = hgt.getContext("2d")!;
  drawBricks(a, h, 0, 0, size, size, size / 76, size / 26, [118, 76, 60], r);
  grain(a, wallImg, size, size, 0.55);
  for (let i = 0; i < 26; i++) streak(a, r() * size, r() * size, (4 + r() * 30) * (size / 1024), size * (0.15 + r() * 0.5), "rgba(8,6,5,A)", 0.12 + r() * 0.22);
  for (let i = 0; i < 12; i++) {
    const x = r() * size;
    const y = r() * size;
    const rad = size * (0.05 + r() * 0.16);
    const g = a.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, r() < 0.6 ? "rgba(6,5,4,0.3)" : "rgba(196,186,170,0.16)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    a.fillStyle = g;
    a.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  return { map: canvasTex(alb, { srgb: true }), normalMap: normalFromCanvas(hgt, 2.0) };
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

  // ashlar cladding on the piers and behind everything else
  drawBricks(a, h, 0, 0, W, Hh, Hh / 13, bw / 5, [124, 116, 106], r);
  grain(a, wallImg, W, Hh, 0.55);
  e.fillStyle = "#000";
  e.fillRect(0, 0, W, Hh);
  q.fillStyle = "rgb(0,230,0)";
  q.fillRect(0, 0, W, Hh);

  // canvas y=0 is the top of the ground floor
  const fascia = Hh * 0.2;
  a.fillStyle = "#121212";
  a.fillRect(0, 0, W, fascia);
  h.fillStyle = grey(205);
  h.fillRect(0, 0, W, fascia);
  q.fillStyle = "rgb(0,150,0)";
  q.fillRect(0, 0, W, fascia);
  for (const [fy, fhh] of [
    [0, 0.07],
    [0.9, 0.1],
  ]) {
    a.fillStyle = "#2a2927";
    a.fillRect(0, fascia * fy, W, fascia * fhh);
    h.fillStyle = grey(245);
    h.fillRect(0, fascia * fy, W, fascia * fhh);
  }
  h.fillStyle = grey(50);
  h.fillRect(0, fascia, W, 4 * scale);

  const [ox0, ox1, otop] = SHOP_OPEN;
  for (let b = 0; b < FACADE_BAYS; b++) {
    const x0 = b * bw;
    const kind = r();
    const ox = x0 + bw * ox0;
    const ow = bw * (ox1 - ox0);
    const oy = Hh * (1 - otop);
    const oh = Hh - oy;

    if (kind < 0.5) {
      // roller shutter: housing, guide rails, slats, bottom bar and lock
      const base = 66 + r() * 40;
      a.fillStyle = rgb(base, base + 2, base + 6);
      a.fillRect(ox, oy, ow, oh);
      const slat = Math.max(3, 8 * scale);
      for (let y = oy + oh * 0.08; y < Hh; y += slat) {
        a.fillStyle = "rgba(0,0,0,0.45)";
        a.fillRect(ox, y, ow, slat * 0.3);
        a.fillStyle = "rgba(255,255,255,0.08)";
        a.fillRect(ox, y + slat * 0.3, ow, slat * 0.25);
        h.fillStyle = grey(60);
        h.fillRect(ox, y, ow, slat * 0.35);
        h.fillStyle = grey(185);
        h.fillRect(ox, y + slat * 0.35, ow, slat * 0.65);
      }
      a.fillStyle = "#2c2d30";
      a.fillRect(ox, oy, ow, oh * 0.08);
      h.fillStyle = grey(235);
      h.fillRect(ox, oy, ow, oh * 0.08);
      for (const gx of [ox, ox + ow - bw * 0.022]) {
        a.fillStyle = "#1f2022";
        a.fillRect(gx, oy, bw * 0.022, oh);
        h.fillStyle = grey(240);
        h.fillRect(gx, oy, bw * 0.022, oh);
      }
      a.fillStyle = "#3a3b3d";
      a.fillRect(ox, Hh - oh * 0.045, ow, oh * 0.045);
      h.fillStyle = grey(240);
      h.fillRect(ox, Hh - oh * 0.045, ow, oh * 0.045);
      a.fillStyle = "#8d7a3a";
      a.fillRect(ox + ow * 0.5 - 4 * scale, Hh - oh * 0.075, 8 * scale, 9 * scale);
      q.fillStyle = "rgb(0,105,0)";
      q.fillRect(ox, oy, ow, oh);
      // dents
      for (let i = 0; i < 3; i++) {
        const dx = ox + r() * ow;
        const dy = oy + oh * (0.2 + r() * 0.7);
        const rad = (14 + r() * 26) * scale;
        const g = h.createRadialGradient(dx, dy, 0, dx, dy, rad);
        g.addColorStop(0, "rgba(0,0,0,0.6)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        h.fillStyle = g;
        h.fillRect(dx - rad, dy - rad, rad * 2, rad * 2);
      }
      // rust bleed
      for (let i = 0; i < 7; i++) {
        const sx = ox + r() * ow;
        const g = a.createLinearGradient(0, oy, 0, Hh);
        g.addColorStop(0, "rgba(120,58,22,0)");
        g.addColorStop(0.6 + r() * 0.3, `rgba(120,58,22,${0.2 + r() * 0.35})`);
        g.addColorStop(1, "rgba(60,30,12,0.5)");
        a.fillStyle = g;
        a.fillRect(sx, oy, (6 + r() * 26) * scale, oh);
      }
      const mark = r();
      if (mark < 0.42) {
        // sprayed tag
        a.save();
        a.beginPath();
        a.rect(ox, oy, ow, oh);
        a.clip();
        a.lineCap = "round";
        a.lineJoin = "round";
        const cols = ["rgba(214,210,200,0.8)", "rgba(60,200,188,0.75)", "rgba(210,70,110,0.75)", "rgba(232,150,40,0.8)"];
        for (let t = 0; t < 2; t++) {
          a.strokeStyle = cols[Math.floor(r() * cols.length)];
          a.lineWidth = (4 + r() * 5) * scale;
          let px = ox + ow * (0.12 + r() * 0.2);
          let py = oy + oh * (0.35 + r() * 0.3);
          a.beginPath();
          a.moveTo(px, py);
          for (let k = 0; k < 7; k++) {
            const nx = px + ow * (0.06 + r() * 0.1);
            const ny = oy + oh * (0.3 + r() * 0.45);
            a.quadraticCurveTo(px + (r() - 0.5) * ow * 0.2, py + (r() - 0.5) * oh * 0.5, nx, ny);
            if (r() < 0.3) streak(a, nx - 2 * scale, ny, 3 * scale, oh * (0.06 + r() * 0.12), "rgba(210,206,196,A)", 0.5);
            px = nx;
            py = ny;
          }
          a.stroke();
        }
        a.restore();
      } else if (mark < 0.72) {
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
    } else if (kind < 0.74) {
      // entrance: tiled reveal, a door with a glazed panel, transom and intercom
      a.fillStyle = "#2b2a28";
      a.fillRect(ox, oy, ow, oh);
      h.fillStyle = grey(120);
      h.fillRect(ox, oy, ow, oh);
      const tile = Math.max(4, 14 * scale);
      a.fillStyle = "rgba(0,0,0,0.3)";
      h.fillStyle = grey(70);
      for (let x = ox; x < ox + ow; x += tile) {
        a.fillRect(x, oy, 1, oh);
        h.fillRect(x, oy, 1.5, oh);
      }
      for (let y = oy; y < Hh; y += tile) {
        a.fillRect(ox, y, ow, 1);
        h.fillRect(ox, y, ow, 1.5);
      }
      const dw = ow * 0.42;
      const dx = ox + ow * (0.2 + r() * 0.18);
      const dy = oy + oh * 0.16;
      const dh = Hh - dy;
      // transom with the street number
      a.fillStyle = "#0b1013";
      a.fillRect(dx, oy + oh * 0.03, dw, oh * 0.11);
      a.fillStyle = "rgba(210,200,180,0.75)";
      a.font = `700 ${oh * 0.085}px "Barlow Condensed", "Arial Narrow", sans-serif`;
      a.textAlign = "center";
      a.textBaseline = "middle";
      a.fillText(String(100 + Math.floor(r() * 880)), dx + dw / 2, oy + oh * 0.09);
      const door = r() < 0.5 ? [58, 64, 70] : [86, 52, 34];
      a.fillStyle = rgb(door[0], door[1], door[2]);
      a.fillRect(dx, dy, dw, dh);
      h.fillStyle = grey(190);
      h.fillRect(dx, dy, dw, dh);
      q.fillStyle = "rgb(0,120,0)";
      q.fillRect(dx, dy, dw, dh);
      a.strokeStyle = "#141414";
      h.strokeStyle = grey(250);
      a.lineWidth = h.lineWidth = 5 * scale;
      a.strokeRect(dx, dy, dw, dh + 10);
      h.strokeRect(dx, dy, dw, dh + 10);
      // glazed upper panel, sometimes with the hall light still on
      const px = dx + dw * 0.16;
      const pw = dw * 0.68;
      const py = dy + dh * 0.08;
      const ph = dh * 0.36;
      a.fillStyle = "#0a0f12";
      a.fillRect(px, py, pw, ph);
      h.fillStyle = grey(120);
      h.fillRect(px, py, pw, ph);
      q.fillStyle = "rgb(0,30,0)";
      q.fillRect(px, py, pw, ph);
      if (r() < 0.45) {
        const teal = r() < 0.5;
        const g = e.createLinearGradient(0, py, 0, py + ph);
        g.addColorStop(0, teal ? "rgb(40,190,176)" : "rgb(230,150,70)");
        g.addColorStop(1, teal ? "rgb(10,60,60)" : "rgb(90,40,12)");
        e.fillStyle = g;
        e.fillRect(px, py, pw, ph);
        e.fillStyle = "rgba(0,0,0,0.6)";
        for (let k = 1; k < 4; k++) e.fillRect(px, py + (ph * k) / 4, pw, 2 * scale);
      }
      // lower panels, kick plate, handle
      a.fillStyle = "rgba(0,0,0,0.3)";
      h.fillStyle = grey(140);
      for (const lx of [0.16, 0.54]) {
        a.fillRect(dx + dw * lx, dy + dh * 0.52, dw * 0.3, dh * 0.3);
        h.fillRect(dx + dw * lx, dy + dh * 0.52, dw * 0.3, dh * 0.3);
      }
      a.fillStyle = "#77736a";
      a.fillRect(dx, Hh - dh * 0.1, dw, dh * 0.1);
      a.fillRect(dx + dw * 0.84, dy + dh * 0.44, dw * 0.06, dh * 0.12);
      h.fillStyle = grey(255);
      h.fillRect(dx + dw * 0.84, dy + dh * 0.44, dw * 0.06, dh * 0.12);
      // intercom
      const ix = dx + dw + ow * 0.06;
      a.fillStyle = "#5b5c5c";
      a.fillRect(ix, oy + oh * 0.4, ow * 0.08, oh * 0.16);
      h.fillStyle = grey(235);
      h.fillRect(ix, oy + oh * 0.4, ow * 0.08, oh * 0.16);
      a.fillStyle = "#101010";
      for (let k = 0; k < 4; k++) a.fillRect(ix + ow * 0.015, oy + oh * (0.42 + k * 0.035), ow * 0.05, oh * 0.018);
      e.fillStyle = "rgb(200,40,20)";
      e.fillRect(ix + ow * 0.03, oy + oh * 0.405, 3 * scale, 3 * scale);
    } else {
      // shop window over a tiled stall riser
      const gh = oh * 0.8;
      a.fillStyle = "#3b3936";
      a.fillRect(ox, oy + gh, ow, oh - gh);
      h.fillStyle = grey(200);
      h.fillRect(ox, oy + gh, ow, oh - gh);
      const tile = Math.max(4, 11 * scale);
      a.fillStyle = "rgba(0,0,0,0.4)";
      for (let x = ox; x < ox + ow; x += tile) a.fillRect(x, oy + gh, 1, oh - gh);
      for (let y = oy + gh; y < Hh; y += tile) a.fillRect(ox, y, ow, 1);
      const g = a.createLinearGradient(ox, oy, ox + ow, oy + gh);
      g.addColorStop(0, "#0a1014");
      g.addColorStop(1, "#161d22");
      a.fillStyle = g;
      a.fillRect(ox, oy, ow, gh);
      h.fillStyle = grey(110);
      h.fillRect(ox, oy, ow, gh);
      q.fillStyle = "rgb(0,30,0)";
      q.fillRect(ox, oy, ow, gh);
      const open = r() < 0.4;
      if (open) {
        // somebody left the display lights on
        const teal = r() < 0.4;
        e.save();
        e.beginPath();
        e.rect(ox, oy, ow, gh);
        e.clip();
        const lg = e.createLinearGradient(0, oy, 0, oy + gh);
        lg.addColorStop(0, teal ? "rgb(26,92,88)" : "rgb(104,66,32)");
        lg.addColorStop(0.6, teal ? "rgb(12,48,48)" : "rgb(58,31,13)");
        lg.addColorStop(1, teal ? "rgb(4,18,20)" : "rgb(20,9,4)");
        e.fillStyle = lg;
        e.fillRect(ox, oy, ow, gh);
        // strip lights over each shelf, stock in silhouette beneath them
        for (let s = 1; s <= 3; s++) {
          const sy = oy + (gh * s) / 4;
          const sg = e.createLinearGradient(0, sy - gh * 0.24, 0, sy - gh * 0.12);
          sg.addColorStop(0, teal ? "rgba(140,255,240,0.3)" : "rgba(255,214,150,0.3)");
          sg.addColorStop(1, "rgba(0,0,0,0)");
          e.fillStyle = sg;
          e.fillRect(ox, sy - gh * 0.24, ow, gh * 0.12);
          e.fillStyle = "rgba(0,0,0,0.78)";
          e.fillRect(ox, sy, ow, 4 * scale);
          for (let k = 0; k < 16; k++) {
            const iw = ow * (0.025 + r() * 0.05);
            const ih = gh * (0.05 + r() * 0.11);
            e.fillRect(ox + r() * (ow - iw), sy - ih, iw, ih);
          }
        }
        e.fillStyle = "rgba(0,0,0,0.7)";
        e.fillRect(ox + ow * (0.1 + r() * 0.5), oy + gh * 0.55, ow * 0.3, gh * 0.45);
        // the room falls away into shadow at the sides
        for (const [v0, v1] of [
          [ox, ox + ow * 0.3],
          [ox + ow, ox + ow * 0.7],
        ]) {
          const vg = e.createLinearGradient(v0, 0, v1, 0);
          vg.addColorStop(0, "rgba(0,0,0,0.75)");
          vg.addColorStop(1, "rgba(0,0,0,0)");
          e.fillStyle = vg;
          e.fillRect(Math.min(v0, v1), oy, ow * 0.3, gh);
        }
        e.restore();
        a.fillStyle = teal ? "rgba(60,180,170,0.4)" : "rgba(210,140,70,0.4)";
        a.fillRect(ox, oy, ow, gh);
      } else {
        for (let i = 0; i < 3; i++) {
          a.fillStyle = `rgba(${120 + r() * 110},${90 + r() * 70},${60 + r() * 60},0.3)`;
          a.fillRect(ox + r() * ow * 0.7, oy + r() * gh * 0.4, ow * (0.12 + r() * 0.16), gh * (0.2 + r() * 0.24));
        }
      }
      // a notice taped inside the glass
      a.fillStyle = "rgba(214,206,186,0.82)";
      const nx = ox + ow * (0.1 + r() * 0.6);
      const ny = oy + gh * (0.3 + r() * 0.3);
      a.fillRect(nx, ny, ow * 0.16, gh * 0.17);
      a.fillStyle = "rgba(160,30,20,0.85)";
      a.font = `800 ${gh * 0.07}px "Barlow Condensed", "Arial Narrow", sans-serif`;
      a.textAlign = "center";
      a.textBaseline = "middle";
      a.fillText(open ? "OPEN" : "CLOSED", nx + ow * 0.08, ny + gh * 0.085, ow * 0.15);
      e.fillStyle = "rgba(0,0,0,0.85)";
      e.fillRect(nx, ny, ow * 0.16, gh * 0.17);
      // frame and mullions
      const fw = 6 * scale;
      for (const fx of [ox, ox + ow / 3 - fw / 2, ox + (ow * 2) / 3 - fw / 2, ox + ow - fw]) {
        a.fillStyle = "#232527";
        a.fillRect(fx, oy, fw, gh);
        h.fillStyle = grey(245);
        h.fillRect(fx, oy, fw, gh);
        e.fillStyle = "#000";
        e.fillRect(fx, oy, fw, gh);
      }
      for (const fy of [oy, oy + gh - fw]) {
        a.fillStyle = "#232527";
        a.fillRect(ox, fy, ow, fw);
        h.fillStyle = grey(245);
        h.fillRect(ox, fy, ow, fw);
        e.fillStyle = "#000";
        e.fillRect(ox, fy, ow, fw);
      }
      // cracks
      a.strokeStyle = "rgba(200,220,230,0.3)";
      a.lineWidth = 1.2 * scale;
      const cx = ox + ow * r();
      const cy = oy + gh * 0.4 * r() + gh * 0.2;
      for (let i = 0; i < 7; i++) {
        a.beginPath();
        a.moveTo(cx, cy);
        a.lineTo(Math.max(ox, Math.min(ox + ow, cx + (r() - 0.5) * ow * 0.9)), Math.max(oy, Math.min(oy + gh, cy + (r() - 0.5) * gh * 0.9)));
        a.stroke();
      }
    }
    // shadow thrown by the head of the opening
    const sh = a.createLinearGradient(0, oy, 0, oy + oh * 0.16);
    sh.addColorStop(0, "rgba(0,0,0,0.62)");
    sh.addColorStop(1, "rgba(0,0,0,0)");
    a.fillStyle = sh;
    a.fillRect(ox, oy, ow, oh * 0.16);

    // flyposters pasted on the pier
    const pcx = x0;
    for (let i = 0; i < 2; i++) {
      if (r() < 0.45) continue;
      const pw = bw * (0.07 + r() * 0.05);
      const ph = pw * (1.25 + r() * 0.3);
      const px = pcx - pw / 2 + (r() - 0.5) * bw * 0.03;
      const py = Hh * (0.42 + r() * 0.28);
      const tone = 150 + r() * 60;
      for (const wrapX of [px, px + W]) {
        a.save();
        a.translate(wrapX + pw / 2, py + ph / 2);
        a.rotate((r() - 0.5) * 0.12);
        a.fillStyle = rgb(tone, tone - 8, tone - 26);
        a.fillRect(-pw / 2, -ph / 2, pw, ph);
        a.fillStyle = ["rgba(150,40,30,0.8)", "rgba(30,90,110,0.8)", "rgba(20,20,20,0.8)"][Math.floor(r() * 3)];
        a.fillRect(-pw / 2 + pw * 0.1, -ph / 2 + ph * 0.1, pw * 0.8, ph * 0.34);
        a.fillStyle = "rgba(20,20,20,0.6)";
        for (let k = 0; k < 4; k++) a.fillRect(-pw / 2 + pw * 0.1, -ph / 2 + ph * (0.52 + k * 0.1), pw * (0.4 + r() * 0.4), ph * 0.04);
        a.restore();
      }
    }

    // signage on the fascia
    if (r() < 0.74) {
      const name = SHOP_NAMES[Math.floor(r() * SHOP_NAMES.length)];
      const on = r() < 0.55;
      const col = r() < 0.3 ? "#39e6d4" : "#ff8a2a";
      const fs = fascia * 0.54;
      // sign box
      a.fillStyle = "#0a0a0b";
      a.fillRect(x0 + bw * 0.1, fascia * 0.14, bw * 0.84, fascia * 0.7);
      h.fillStyle = grey(245);
      h.fillRect(x0 + bw * 0.1, fascia * 0.14, bw * 0.84, fascia * 0.7);
      h.fillStyle = grey(215);
      h.fillRect(x0 + bw * 0.1 + 3 * scale, fascia * 0.14 + 3 * scale, bw * 0.84 - 6 * scale, fascia * 0.7 - 6 * scale);
      a.font = `700 ${fs}px "Barlow Condensed", "Arial Narrow", sans-serif`;
      a.textBaseline = "middle";
      a.textAlign = "center";
      a.fillStyle = on ? col : "rgba(150,145,135,0.55)";
      a.fillText(name, x0 + bw * 0.52, fascia * 0.5, bw * 0.78);
      if (on) {
        e.font = a.font;
        e.textBaseline = "middle";
        e.textAlign = "center";
        e.shadowColor = col;
        e.shadowBlur = 18 * scale;
        e.fillStyle = col;
        e.fillText(name, x0 + bw * 0.52, fascia * 0.5, bw * 0.78);
        e.shadowBlur = 0;
      }
    }
  }
  // splash-back and street grime along the foot of the wall
  const gg = a.createLinearGradient(0, Hh * 0.7, 0, Hh);
  gg.addColorStop(0, "rgba(10,8,6,0)");
  gg.addColorStop(1, "rgba(10,8,6,0.74)");
  a.fillStyle = gg;
  a.fillRect(0, Hh * 0.7, W, Hh * 0.3);
  for (let i = 0; i < 40; i++) streak(a, r() * W, fascia, (3 + r() * 12) * scale, Hh * (0.1 + r() * 0.4), "rgba(8,6,5,A)", 0.14 + r() * 0.2);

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
export type SuitPlateSet = SurfaceSet & {
  /** Same plate with a chipped ember band painted across it. */
  stripe: SurfaceSet;
  /** Same plate with a worn white unit bar. */
  bar: SurfaceSet;
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function makeSuitPlateSet(seed: number, size: number): SuitPlateSet {
  const r = rng(seed);
  const n = new TileNoise(seed + 7);
  const alb = mkCanvas(size, size);
  const a = alb.getContext("2d")!;
  const hgt = mkCanvas(size, size);
  const h = hgt.getContext("2d")!;
  const rgh = mkCanvas(size, size);
  const q = rgh.getContext("2d")!;
  const K = size / 512;
  const m = size * 0.075;
  // Ground steel: long grinding streaks under a fine tooth, mottled by oxide, tempered slightly
  // blue in places and straw in others. The rolled edge is worn bright, unevenly.
  const ia = a.createImageData(size, size);
  const ih = h.createImageData(size, size);
  const iq = q.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const brush = n.fbm(u, v * 0.05, 96, 2) - 0.5;
      const mott = n.fbm(u, v, 4, 4) - 0.5;
      const fine = n.fbm(u, v, 72, 2) - 0.5;
      const tint = n.fbm(u + 0.37, v + 0.11, 2, 3);
      const d = Math.min(x, y, size - 1 - x, size - 1 - y);
      const wear = smooth(m * 1.5, m * 0.15, d + (mott + fine * 0.7) * m * 2.2);
      const pit = smooth(0.8, 0.9, n.fbm(u + 0.6, v + 0.2, 52, 2)) * smooth(0.05, 0.25, mott + 0.1);
      const L = 0.63 + brush * 0.17 + mott * 0.24 + fine * 0.06 + wear * 0.22 - pit * 0.15;
      const i = (y * size + x) * 4;
      ia.data[i] = Math.max(0, Math.min(255, L * (0.9 + tint * 0.09) * 255));
      ia.data[i + 1] = Math.max(0, Math.min(255, L * (0.925 + tint * 0.035) * 255));
      ia.data[i + 2] = Math.max(0, Math.min(255, L * (1.0 - tint * 0.11) * 255));
      ia.data[i + 3] = 255;
      const hv = 0.5 + brush * 0.035 + fine * 0.05 + mott * 0.07 - pit * 0.1;
      ih.data[i] = ih.data[i + 1] = ih.data[i + 2] = Math.max(0, Math.min(255, hv * 255));
      ih.data[i + 3] = 255;
      const rv = 0.42 + brush * 0.16 + (mott + 0.5) * 0.2 + fine * 0.1 - wear * 0.24 + pit * 0.3;
      iq.data[i] = iq.data[i + 1] = iq.data[i + 2] = Math.max(0, Math.min(255, rv * 255));
      iq.data[i + 3] = 255;
    }
  }
  a.putImageData(ia, 0, 0);
  h.putImageData(ih, 0, 0);
  q.putImageData(iq, 0, 0);
  // planishing marks left by the hammer
  for (let i = 0; i < 70; i++) {
    const x = r() * size;
    const y = r() * size;
    const rad = (8 + r() * 24) * K;
    const up = r() < 0.4;
    const g = h.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, up ? "rgba(186,186,186,0.45)" : "rgba(66,66,66,0.5)");
    g.addColorStop(1, "rgba(128,128,128,0)");
    h.fillStyle = g;
    h.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const frame = (ctx: CanvasRenderingContext2D, inset: number, w: number, style: string) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.strokeRect(inset, inset, size - inset * 2, size - inset * 2);
  };
  // rolled edge, then the crease behind it where dirt and oil collect
  frame(h, m * 0.4, m * 0.8, "rgb(206,206,206)");
  frame(h, m * 0.12, m * 0.22, "rgb(150,150,150)");
  frame(a, m * 0.4, m * 0.8, "rgba(236,240,246,0.14)");
  frame(h, m * 0.95, size / 110, "rgb(24,24,24)");
  frame(a, m * 0.98, size / 90, "rgba(12,10,9,0.78)");
  frame(a, m * 1.22, size / 46, "rgba(26,20,15,0.28)");
  frame(a, m * 1.6, size / 24, "rgba(26,20,15,0.1)");
  frame(q, m * 1.05, size / 60, "rgba(225,225,225,0.7)");
  // rivets: domed heads sat in a shadowed seat, each weeping a little rust downward
  const per = 7;
  const rv = (x: number, y: number) => {
    const rr = size / 56;
    if (r() < 0.6) {
      const len = (10 + r() * 34) * K;
      const dg = a.createLinearGradient(0, y, 0, y + len);
      dg.addColorStop(0, `rgba(96,50,24,${0.25 + r() * 0.25})`);
      dg.addColorStop(1, "rgba(96,50,24,0)");
      a.fillStyle = dg;
      a.fillRect(x - rr * 0.5, y, rr * (0.7 + r() * 0.6), len);
      q.fillStyle = "rgba(230,230,230,0.35)";
      q.fillRect(x - rr * 0.5, y, rr, len * 0.7);
    }
    a.fillStyle = "rgba(8,8,10,0.62)";
    a.beginPath();
    a.arc(x, y + rr * 0.18, rr * 1.12, 0, Math.PI * 2);
    a.fill();
    const g = h.createRadialGradient(x, y, 0, x, y, rr * 1.05);
    g.addColorStop(0, "rgb(252,252,252)");
    g.addColorStop(0.62, "rgb(214,214,214)");
    g.addColorStop(0.9, "rgb(60,60,60)");
    g.addColorStop(1, "rgba(60,60,60,0)");
    h.fillStyle = g;
    h.fillRect(x - rr * 1.2, y - rr * 1.2, rr * 2.4, rr * 2.4);
    const ag = a.createRadialGradient(x - rr * 0.3, y - rr * 0.35, 0, x, y, rr * 0.9);
    ag.addColorStop(0, "rgba(240,244,250,0.9)");
    ag.addColorStop(0.5, "rgba(150,156,166,0.85)");
    ag.addColorStop(1, "rgba(60,62,68,0.8)");
    a.fillStyle = ag;
    a.beginPath();
    a.arc(x, y, rr * 0.82, 0, Math.PI * 2);
    a.fill();
    q.fillStyle = "rgba(70,70,70,0.8)";
    q.beginPath();
    q.arc(x, y, rr * 0.8, 0, Math.PI * 2);
    q.fill();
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
  // Wear. Hairlines in swarms where something has dragged across the plate, a few deep gouges
  // with a bright floor and a raised burr, and nicks hammered into the edge roll.
  const stroke = (ctx: CanvasRenderingContext2D, x: number, y: number, ang: number, len: number, bend: number) => {
    const ex = x + Math.cos(ang) * len;
    const ey = y + Math.sin(ang) * len;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo((x + ex) / 2 - Math.sin(ang) * bend, (y + ey) / 2 + Math.cos(ang) * bend, ex, ey);
    ctx.stroke();
  };
  for (let s = 0; s < 26; s++) {
    const cx = r() * size;
    const cy = r() * size;
    const base = r() < 0.55 ? Math.PI / 2 + (r() - 0.5) * 0.8 : r() * Math.PI;
    const count = 6 + Math.floor(r() * 22);
    const spread = (8 + r() * 50) * K;
    for (let i = 0; i < count; i++) {
      const x = cx + (r() - 0.5) * spread * 2;
      const y = cy + (r() - 0.5) * spread * 2;
      const len = (6 + r() * r() * 120) * K;
      const ang = base + (r() - 0.5) * 0.22;
      a.strokeStyle = `rgba(238,243,250,${0.06 + r() * 0.26})`;
      a.lineWidth = (0.35 + r() * 0.7) * K;
      stroke(a, x, y, ang, len, (r() - 0.5) * len * 0.08);
      q.strokeStyle = "rgba(34,34,34,0.4)";
      q.lineWidth = 0.8 * K;
      stroke(q, x, y, ang, len, 0);
    }
  }
  for (let i = 0; i < 16; i++) {
    const x = r() * size;
    const y = r() * size;
    const len = (14 + r() * 90) * K;
    const ang = r() * Math.PI;
    const bend = (r() - 0.5) * len * 0.2;
    const w = (1.1 + r() * 1.6) * K;
    h.strokeStyle = "rgb(196,196,196)";
    h.lineWidth = w * 2.2;
    stroke(h, x, y, ang, len, bend);
    h.strokeStyle = "rgb(30,30,30)";
    h.lineWidth = w;
    stroke(h, x, y, ang, len, bend);
    a.strokeStyle = `rgba(14,14,16,${0.5 + r() * 0.3})`;
    a.lineWidth = w * 1.5;
    stroke(a, x, y + K, ang, len, bend);
    a.strokeStyle = "rgba(246,249,253,0.85)";
    a.lineWidth = w * 0.6;
    stroke(a, x, y, ang, len, bend);
    q.strokeStyle = "rgba(20,20,20,0.7)";
    q.lineWidth = w;
    stroke(q, x, y, ang, len, bend);
  }
  for (let i = 0; i < 34; i++) {
    const side = Math.floor(r() * 4);
    const t = r() * size;
    const e = m * (0.15 + r() * 0.6);
    const x = side === 0 ? e : side === 1 ? size - e : t;
    const y = side === 2 ? e : side === 3 ? size - e : t;
    const rad = (2 + r() * 5) * K;
    h.fillStyle = "rgb(70,70,70)";
    h.beginPath();
    h.ellipse(x, y, rad, rad * (0.5 + r()), r() * 3, 0, Math.PI * 2);
    h.fill();
    a.fillStyle = "rgba(244,247,252,0.7)";
    a.beginPath();
    a.ellipse(x, y, rad * 0.8, rad * 0.5, r() * 3, 0, Math.PI * 2);
    a.fill();
  }
  // rust and soot creeping in from the crease and the lower part of the plate
  for (let i = 0; i < 44; i++) {
    const edge = r() < 0.65;
    const x = edge ? (r() < 0.5 ? r() * m * 2.6 : size - r() * m * 2.6) : r() * size;
    const y = edge ? r() * size : size * (0.5 + r() * 0.5);
    const rad = (10 + r() * 44) * K;
    const rust = r() < 0.5;
    const al = 0.16 + r() * 0.26;
    const g = a.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, rust ? `rgba(118,60,28,${al})` : `rgba(14,12,11,${al})`);
    g.addColorStop(0.6, rust ? `rgba(98,52,26,${al * 0.5})` : `rgba(14,12,11,${al * 0.5})`);
    g.addColorStop(1, rust ? "rgba(98,52,26,0)" : "rgba(14,12,11,0)");
    a.fillStyle = g;
    a.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    const g2 = q.createRadialGradient(x, y, 0, x, y, rad);
    g2.addColorStop(0, "rgba(236,236,236,0.5)");
    g2.addColorStop(1, "rgba(236,236,236,0)");
    q.fillStyle = g2;
    q.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const normalMap = normalFromCanvas(hgt, 2.4, { clamp: true });
  // Painted markings: enamel laid over the steel, then chipped back along its edges and wherever
  // the plate has been struck.
  const marked = (paint: (c: CanvasRenderingContext2D) => void): SurfaceSet => {
    const layer = mkCanvas(size, size);
    const l = layer.getContext("2d")!;
    paint(l);
    l.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 260; i++) {
      const x = r() * size;
      const y = r() * size;
      const rad = (1 + r() * r() * 9) * K;
      l.fillStyle = `rgba(0,0,0,${0.6 + r() * 0.4})`;
      l.beginPath();
      l.ellipse(x, y, rad, rad * (0.4 + r() * 0.8), r() * 3, 0, Math.PI * 2);
      l.fill();
    }
    l.strokeStyle = "rgba(0,0,0,0.9)";
    for (let i = 0; i < 70; i++) {
      l.lineWidth = (0.5 + r() * 1.8) * K;
      stroke(l, r() * size, r() * size, r() * Math.PI, (10 + r() * 90) * K, (r() - 0.5) * 8 * K);
    }
    // nothing survives on the rolled edge
    l.lineWidth = m * 2.3;
    l.strokeRect(0, 0, size, size);
    l.globalCompositeOperation = "source-over";
    const map = mkCanvas(size, size);
    const mc = map.getContext("2d")!;
    mc.drawImage(alb, 0, 0);
    mc.globalAlpha = 0.9;
    mc.drawImage(layer, 0, 0);
    // the grain of the steel still reads through the paint
    mc.globalAlpha = 0.28;
    mc.globalCompositeOperation = "multiply";
    mc.drawImage(alb, 0, 0);
    mc.globalAlpha = 1;
    mc.globalCompositeOperation = "source-over";
    const rough = mkCanvas(size, size);
    const rc = rough.getContext("2d")!;
    rc.drawImage(rgh, 0, 0);
    l.globalCompositeOperation = "source-in";
    l.fillStyle = "rgb(168,168,168)";
    l.fillRect(0, 0, size, size);
    rc.globalAlpha = 0.85;
    rc.drawImage(layer, 0, 0);
    return { map: canvasTex(map, { srgb: true, clamp: true }), normalMap, roughnessMap: canvasTex(rough, { clamp: true }) };
  };
  const stripe = marked((c) => {
    c.fillStyle = "#b8480c";
    c.fillRect(0, size * 0.3, size, size * 0.2);
    c.fillStyle = "#1a1b1e";
    c.fillRect(0, size * 0.535, size, size * 0.03);
  });
  const bar = marked((c) => {
    c.fillStyle = "#cfcabb";
    c.fillRect(0, size * 0.58, size, size * 0.1);
    c.fillRect(0, size * 0.705, size, size * 0.025);
    c.fillStyle = "#1a1b1e";
    for (let i = 0; i < 9; i++) c.fillRect(size * (0.12 + i * 0.09), size * 0.58, size * 0.012, size * 0.1);
  });
  return {
    map: canvasTex(alb, { srgb: true, clamp: true }),
    normalMap,
    roughnessMap: canvasTex(rgh, { clamp: true }),
    stripe,
    bar,
  };
}

/** Undersuit: a tight ballistic weave, quilted into panels by stitched seams. Tileable. */
export function makeWeaveSet(seed: number, size: number): SurfaceSet {
  const n = new TileNoise(seed);
  const alb = mkCanvas(size, size);
  const hgt = mkCanvas(size, size);
  const rgh = mkCanvas(size, size);
  const a = alb.getContext("2d")!;
  const h = hgt.getContext("2d")!;
  const q = rgh.getContext("2d")!;
  const ia = a.createImageData(size, size);
  const ih = h.createImageData(size, size);
  const iq = q.createImageData(size, size);
  const T = Math.max(24, Math.round(size / 8));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const fu = u * T;
      const fv = v * T;
      const iu = Math.floor(fu);
      const iv = Math.floor(fv);
      const cu = Math.abs(fu - iu - 0.5) * 2;
      const cv = Math.abs(fv - iv - 0.5) * 2;
      // 2/2 twill: the float steps one thread sideways on every row
      const over = ((iu + iv) & 3) < 2;
      const thread = over ? (1 - cv * cv) * (1 - 0.3 * cu * cu) : (1 - cu * cu) * (1 - 0.3 * cv * cv);
      // quilting: hexagonal pads between stitched channels
      const hx = u * 4;
      const hy = v * 4 * 1.1547 + (Math.floor(hx) & 1) * 0.5;
      const px = Math.abs(hx - Math.floor(hx) - 0.5);
      const py = Math.abs(hy - Math.floor(hy) - 0.5);
      const edge = Math.max(px * 1.0, py * 0.9 + px * 0.5);
      const seam = smooth(0.4, 0.47, edge);
      const pad = 1 - smooth(0.1, 0.46, edge);
      const fuzz = n.fbm(u, v, 48, 2) - 0.5;
      const worn = n.fbm(u, v, 3, 3);
      const L = 0.42 + thread * 0.3 + fuzz * 0.16 + worn * 0.2 - seam * 0.22 + pad * 0.04;
      const hv = 0.36 + thread * 0.24 + pad * 0.09 - seam * 0.16 + fuzz * 0.04;
      const rv = 0.72 + fuzz * 0.12 - worn * 0.12 + seam * 0.12;
      const i = (y * size + x) * 4;
      ia.data[i] = ia.data[i + 1] = ia.data[i + 2] = Math.max(0, Math.min(255, L * 255));
      ih.data[i] = ih.data[i + 1] = ih.data[i + 2] = Math.max(0, Math.min(255, hv * 255));
      iq.data[i] = iq.data[i + 1] = iq.data[i + 2] = Math.max(0, Math.min(255, rv * 255));
      ia.data[i + 3] = ih.data[i + 3] = iq.data[i + 3] = 255;
    }
  }
  a.putImageData(ia, 0, 0);
  h.putImageData(ih, 0, 0);
  q.putImageData(iq, 0, 0);
  return { map: canvasTex(alb, { srgb: true }), normalMap: normalFromCanvas(hgt, 2.6), roughnessMap: canvasTex(rgh) };
}

/** Moulded polymer: a fine spark-eroded stipple with scuffs polished into it. Tileable. */
export function makePolymerSet(seed: number, size: number): SurfaceSet {
  const n = new TileNoise(seed);
  const hgt = mkCanvas(size, size);
  const rgh = mkCanvas(size, size);
  const alb = mkCanvas(size, size);
  fillNoise(hgt, (u, v) => 0.5 + (n.fbm(u, v, 110, 2) - 0.5) * 0.55 + (n.fbm(u, v, 6, 3) - 0.5) * 0.1);
  fillNoise(rgh, (u, v) => 0.66 + (n.fbm(u, v, 110, 2) - 0.5) * 0.2 - smooth(0.55, 0.75, n.fbm(u + 0.4, v, 5, 4)) * 0.3);
  fillNoise(alb, (u, v) => 0.72 + (n.fbm(u, v, 5, 4) - 0.5) * 0.36 + (n.fbm(u, v, 90, 2) - 0.5) * 0.1);
  return { map: canvasTex(alb, { srgb: true }), normalMap: normalFromCanvas(hgt, 1.6), roughnessMap: canvasTex(rgh) };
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
  const a = alb.getContext("2d")!;
  const h = hgt.getContext("2d")!;
  const q = rgh.getContext("2d")!;
  const ia = a.createImageData(size, size);
  const ih = h.createImageData(size, size);
  const iq = q.createImageData(size, size);
  const K = size / 256;
  // Phosphated steel: a matt grey tooth over faint machining lines, rubbed through to bright
  // metal in small clustered patches where hands and slings bear on it.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const tooth = n.fbm(u, v, 120, 2) - 0.5;
      const mach = n.fbm(u * 0.03, v, 128, 1) - 0.5;
      const cloud = m.fbm(u + 0.3, v, 5, 3) - 0.5;
      const worn = smooth(0.64, 0.8, m.fbm(u, v, 9, 3)) * smooth(0.5, 0.68, m.fbm(u + 0.5, v + 0.2, 3, 2));
      const pit = smooth(0.82, 0.92, n.fbm(u + 0.2, v + 0.7, 60, 2));
      const L = 0.44 + tooth * 0.07 + mach * 0.05 + cloud * 0.1 + worn * 0.22 - pit * 0.1;
      const i = (y * size + x) * 4;
      ia.data[i] = Math.max(0, Math.min(255, L * 0.96 * 255));
      ia.data[i + 1] = Math.max(0, Math.min(255, L * 0.985 * 255));
      ia.data[i + 2] = Math.max(0, Math.min(255, L * 1.03 * 255));
      const hv = 0.5 + tooth * 0.12 + mach * 0.05 - pit * 0.16 - worn * 0.04;
      ih.data[i] = ih.data[i + 1] = ih.data[i + 2] = Math.max(0, Math.min(255, hv * 255));
      const rv = 0.68 + tooth * 0.14 + cloud * 0.1 - worn * 0.36 + pit * 0.1;
      iq.data[i] = iq.data[i + 1] = iq.data[i + 2] = Math.max(0, Math.min(255, rv * 255));
      ia.data[i + 3] = ih.data[i + 3] = iq.data[i + 3] = 255;
    }
  }
  a.putImageData(ia, 0, 0);
  h.putImageData(ih, 0, 0);
  q.putImageData(iq, 0, 0);
  for (let i = 0; i < 260; i++) {
    const x = r() * size;
    const y = r() * size;
    const len = (3 + r() * r() * 70) * K;
    const ang = (r() - 0.5) * 0.5 + (r() < 0.5 ? 0 : Math.PI / 2);
    for (const [ctx, style] of [
      [a, `rgba(215,220,228,${0.06 + r() * 0.26})`],
      [q, "rgba(60,60,60,0.45)"],
    ] as const) {
      ctx.strokeStyle = style;
      ctx.lineWidth = (0.4 + r() * 0.5) * K;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();
    }
  }
  // dings: a bright crater with a dark lee side
  for (let i = 0; i < 40; i++) {
    const x = r() * size;
    const y = r() * size;
    const rad = (0.8 + r() * 2.2) * K;
    a.fillStyle = "rgba(10,10,12,0.6)";
    a.beginPath();
    a.arc(x + rad * 0.3, y + rad * 0.3, rad, 0, Math.PI * 2);
    a.fill();
    a.fillStyle = "rgba(226,230,238,0.8)";
    a.beginPath();
    a.arc(x, y, rad * 0.7, 0, Math.PI * 2);
    a.fill();
    h.fillStyle = "rgb(60,60,60)";
    h.beginPath();
    h.arc(x, y, rad, 0, Math.PI * 2);
    h.fill();
  }
  return { map: canvasTex(alb, { srgb: true }), normalMap: normalFromCanvas(hgt, 1.0), roughnessMap: canvasTex(rgh) };
}

/** Moulded weapon polymer: fine pebbled grain with shiny rub marks. */
export function makeGunPolymerSet(seed: number, size: number): SurfaceSet {
  const n = new TileNoise(seed);
  const m = new TileNoise(seed + 6);
  const cells = cellField(size, Math.round(size / 4), seed + 2);
  const alb = mkCanvas(size, size);
  const hgt = mkCanvas(size, size);
  const rgh = mkCanvas(size, size);
  const rub = (u: number, v: number) => Math.max(0, Math.min(1, (m.fbm(u, v, 3, 3) - 0.58) * 6));
  fillNoise(hgt, (u, v) => 0.3 + Math.min(1, cells.edge(u, v) * 3) * 0.5 + (n.fbm(u, v, 60, 2) - 0.5) * 0.2);
  fillNoise(alb, (u, v) => 0.52 + (m.fbm(u + 0.1, v, 7, 3) - 0.5) * 0.1 + rub(u, v) * 0.16 - (1 - Math.min(1, cells.edge(u, v) * 3)) * 0.12);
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
