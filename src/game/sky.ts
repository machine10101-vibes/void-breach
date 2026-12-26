import * as THREE from "three";

export const SUN_DIR = new THREE.Vector3(-0.3, 0.72, 0.62).normalize();
export const FOG_COLOR = new THREE.Color(0x6a4733);

const SKY_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSun;
uniform float uEnv;
varying vec3 vDir;

// where the rift punches through the cloud deck, on the deck's projection plane (north, ~24 degrees up)
const vec2 EYE = vec2(0.0, -1.67);
const mat2 OCT_ROT = mat2(0.8, 0.6, -0.6, 0.8);

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p){ float a = 0.5; float s = 0.0; for (int i = 0; i < SKY_OCT; i++) { s += noise(p) * a; p = OCT_ROT * p * 2.02 + 9.7; a *= 0.5; } return s; }
mat2 rot2(float a){ float c = cos(a); float s = sin(a); return mat2(c, s, -s, c); }

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float hc = clamp(h, 0.0, 1.0);
  float sd = max(dot(d, uSun), 0.0);
  float az = atan(d.x, -d.z);
  vec2 hd = normalize(d.xz + vec2(1e-5));
  float live = 1.0 - uEnv;

  // ash-choked air: ember horizon into a bruised zenith, hotter under the sun, colder toward the rift
  vec3 horizon = vec3(0.62, 0.27, 0.11);
  vec3 mid = vec3(0.21, 0.10, 0.075);
  vec3 zenith = vec3(0.035, 0.03, 0.045);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, hc));
  col = mix(col, zenith, smoothstep(0.18, 0.85, hc));
  float toSun = dot(hd, normalize(uSun.xz));
  col *= mix(1.0, mix(0.66, 1.3, smoothstep(-0.7, 1.0, toSun)), exp(-hc * 3.5));
  // the city still burning along the skyline
  float fires = smoothstep(0.58, 0.9, noise(hd * 5.5 + 2.7)) * exp(-hc * 15.0);
  col += vec3(1.0, 0.4, 0.09) * fires * (0.4 + 0.12 * sin(uTime * 2.3 + az * 31.0) * live);
  col = mix(col, vec3(0.05, 0.035, 0.03), smoothstep(0.0, -0.12, h));

  // stars in the gaps, the sun as a dull red coin with a corona and shafts through the smoke
  vec2 sp = d.xz / (hc + 0.4) * 230.0;
  vec2 sc = floor(sp);
  float sid = hash(sc);
  vec2 so = fract(sp) - 0.5 - (vec2(hash(sc + 3.1), hash(sc + 7.3)) - 0.5) * 0.6;
  float star = step(0.986, sid) * smoothstep(0.17, 0.02, length(so)) * smoothstep(0.3, 0.75, hc) * (0.6 + 0.4 * sin(uTime * (1.0 + sid * 3.0) + sid * 90.0));
  col += vec3(0.7, 0.75, 0.9) * star * 0.9 * live;
  col += vec3(1.0, 0.56, 0.22) * (pow(sd, 6.0) * 0.34 + pow(sd, 40.0) * 0.6);
  vec3 sx = normalize(cross(uSun, vec3(0.0, 1.0, 0.0)));
  vec3 sy = cross(sx, uSun);
  float sa = atan(dot(d, sy), dot(d, sx));
  float shafts = noise(vec2(sa * 5.0, uTime * 0.03)) * noise(vec2(sa * 13.0 + 4.0, 1.7 - uTime * 0.02));
  col += vec3(1.0, 0.52, 0.2) * shafts * pow(sd, 9.0) * 0.75;
  float disc = smoothstep(0.99935, 0.9997, sd);
  col += vec3(1.0, 0.62, 0.34) * disc * 3.2 * live;

  // the rift: a wash on the northern air, and the pillar climbing to the eye of the storm
  float rift = exp(-az * az * 5.0) * smoothstep(-0.05, 0.1, h) * exp(-hc * 3.4);
  float pillar = exp(-az * az * 900.0) * smoothstep(0.0, 0.05, h) * (1.0 - smoothstep(0.37, 0.45, h));
  float flick = 0.85 + 0.15 * sin(uTime * 1.7 + hc * 14.0) + 0.2 * noise(vec2(hc * 60.0 - uTime * 2.0, 3.0));
  col += vec3(0.08, 0.72, 0.68) * (rift * 0.3 + pillar * 1.5 * flick);

  // the cloud deck, projected on a plane overhead and wound once into a spiral around the eye
  vec2 uv = d.xz / (hc + 0.14);
  vec2 wind = vec2(uTime * 0.011, uTime * 0.004);
  vec2 rv = uv - EYE;
  float rr = length(rv);
  float vort = exp(-rr * 1.3);
  vec2 cu = EYE + rot2(2.3 * exp(-rr * 1.3)) * rv;
  vec2 q = cu * 0.85 + wind;
  float w1 = fbm(q * 1.5 + 3.1);
  vec2 warp = vec2(w1, -w1) * 0.7;
  float base = fbm(q + warp);
  #ifdef SKY_LITE
  float det = fbm(cu * 3.2 - wind * 2.0 + w1);
  #else
  // the fine structure turns about the eye; two phases cross-fade so the winding never piles up
  float turn = 1.8 * exp(-rr * 1.3);
  float ph = fract(uTime / 36.0);
  vec2 ce = cu - EYE;
  float dA = fbm((EYE + rot2((ph - 0.5) * turn) * ce) * 3.2 - wind * 2.0 + w1);
  float dB = fbm((EYE + rot2((fract(ph + 0.5) - 0.5) * turn) * ce) * 3.2 - wind * 2.0 + w1 + 5.3);
  float det = mix(dA, dB, abs(ph * 2.0 - 1.0));
  #endif
  float arms = sin(atan(rv.y, rv.x) * 3.0 - log(rr + 0.05) * 5.0 + uTime * 0.1);
  float dens = base * 0.58 + det * 0.42 + vort * (0.05 + 0.13 * arms);
  float cov = mix(0.46, 0.4, vort);
  float eyeHole = smoothstep(0.12, 0.34, rr);
  float cloud = smoothstep(cov, cov + 0.15, dens) * eyeHole * smoothstep(0.0, 0.14, h);

  // inside the eye: the void itself, and the light pouring out of it
  float aboveN = smoothstep(0.03, 0.12, h);
  col = mix(col, vec3(0.02, 0.0, 0.05), (1.0 - eyeHole) * aboveN * 0.92);
  col += vec3(0.3, 1.0, 0.95) * exp(-rr * rr * 95.0) * 0.9 * aboveN;

  // light the deck: shadowed away from the sun, rimmed toward it, lit from below by fires and the rift
  #ifdef SKY_LITE
  float lit = clamp(0.5 + (det - 0.5) * 1.6, 0.0, 1.0);
  #else
  float toward = fbm(q + warp + normalize(uSun.xz) * 0.16);
  float lit = clamp(0.5 + (base - toward) * 2.6, 0.0, 1.0);
  #endif
  float thick = max(smoothstep(cov + 0.03, cov + 0.28, dens), 0.75 * exp(-(rr - 0.62) * (rr - 0.62) * 9.0));
  vec3 sunTint = vec3(1.0, 0.46, 0.17);
  vec3 ccol = mix(vec3(0.16, 0.085, 0.065), vec3(0.035, 0.028, 0.03), thick);
  ccol += sunTint * lit * (1.0 - thick * 0.7) * (0.22 + 0.78 * pow(sd, 2.0)) * 0.55;
  ccol += sunTint * cloud * (1.0 - cloud) * 4.0 * pow(sd, 5.0) * 1.3;
  ccol += vec3(0.55, 0.2, 0.06) * exp(-hc * 5.0) * (0.45 + 0.55 * det);
  ccol += vec3(0.04, 0.5, 0.5) * exp(-rr * 2.4) * (0.25 + 0.75 * lit) * 0.55;
  float wall = (rr - 0.33) * 9.0;
  ccol += vec3(0.2, 0.9, 0.85) * exp(-wall * wall) * (0.55 + 0.45 * arms) * 0.85;
  // void lightning walking around the storm
  float tick = floor(uTime * 2.5);
  float strike = step(0.84, hash(vec2(tick, 3.7))) * live;
  vec2 lp = EYE + (vec2(hash(vec2(tick, 1.1)), hash(vec2(tick, 2.2))) - 0.5) * vec2(3.2, 2.0);
  ccol += vec3(0.5, 1.0, 0.95) * strike * exp(-length(uv - lp) * 2.4) * (0.55 + 0.45 * sin(uTime * 70.0)) * (0.3 + 0.7 * det);
  col = mix(col, ccol, cloud * 0.93);

  // smoke columns standing off the skyline, bent over by the wind
  float cols = 0.0;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float da = az - (fi * 1.31 - 2.5 + hash(vec2(fi, 7.0)) * 0.5) - (0.35 + 0.3 * hash(vec2(fi, 9.0))) * hc;
    da = atan(sin(da), cos(da));
    float wd = 0.03 + hc * 0.34;
    cols += exp(-da * da / (wd * wd));
  }
  cols = clamp(cols, 0.0, 1.0) * smoothstep(0.42, 0.06, hc) * smoothstep(0.0, 0.03, h);
  #ifdef SKY_LITE
  float pn = noise(vec2(hd.x * 9.0 + hd.y * 6.0 - uTime * 0.02, hc * 14.0 - uTime * 0.09));
  #else
  float pn = fbm(vec2(hd.x * 9.0 + hd.y * 6.0 - uTime * 0.02, hc * 14.0 - uTime * 0.09));
  #endif
  float plume = cols * smoothstep(0.28, 0.62, pn + cols * 0.22);
  vec3 pcol = mix(vec3(0.5, 0.19, 0.06), vec3(0.035, 0.028, 0.028), smoothstep(0.0, 0.13, hc));
  pcol += sunTint * pow(sd, 3.0) * 0.12;
  col = mix(col, pcol, plume * 0.86);

  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) * 0.006 * live;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** `lite` trims the cloud noise for phones. */
export function createSky(env = false, lite = false) {
  const mat = new THREE.ShaderMaterial({
    defines: lite ? { SKY_OCT: 3, SKY_LITE: 1 } : { SKY_OCT: 5 },
    uniforms: { uTime: { value: 0 }, uSun: { value: SUN_DIR }, uEnv: { value: env ? 1 : 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: !env,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, mat };
}

/** Bake the sky into a prefiltered environment so metal, glass and puddles reflect it. */
export function createEnvironment(renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  const { mesh, mat } = createSky(true);
  mesh.scale.setScalar(50);
  scene.add(mesh);
  // a dim floor so reflections on the underside are not sky-bright
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(60, 24),
    new THREE.MeshBasicMaterial({ color: 0x120d0a, side: THREE.DoubleSide }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -4;
  scene.add(floor);
  const rt = pmrem.fromScene(scene, 0.03, 0.1, 200);
  pmrem.dispose();
  mat.dispose();
  mesh.geometry.dispose();
  return rt.texture;
}
