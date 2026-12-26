import * as THREE from "three";

export const SUN_DIR = new THREE.Vector3(-0.3, 0.72, 0.62).normalize();
export const FOG_COLOR = new THREE.Color(0x6a4733);

const SKY_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSun;
uniform float uEnv;
varying vec3 vDir;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p){ float a = 0.5; float s = 0.0; for (int i = 0; i < 5; i++) { s += noise(p) * a; p = p * 2.02 + 9.7; a *= 0.5; } return s; }

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.2, 1.0);
  // ash-choked gradient: ember horizon into a bruised zenith
  vec3 horizon = vec3(0.62, 0.27, 0.11);
  vec3 mid = vec3(0.21, 0.10, 0.075);
  vec3 zenith = vec3(0.035, 0.03, 0.045);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
  col = mix(col, zenith, smoothstep(0.18, 0.85, h));
  col = mix(col, vec3(0.05, 0.035, 0.03), smoothstep(0.0, -0.12, d.y));

  // sun behind the smoke
  float sd = max(dot(d, uSun), 0.0);
  col += vec3(1.0, 0.56, 0.22) * (pow(sd, 6.0) * 0.38 + pow(sd, 48.0) * 0.9);
  col += vec3(1.0, 0.86, 0.66) * smoothstep(0.9992, 0.9997, sd) * 3.0 * (1.0 - uEnv);

  // void rift glow over the gate (north, -z)
  float az = atan(d.x, -d.z);
  float rift = exp(-az * az * 7.0) * smoothstep(-0.05, 0.1, d.y) * exp(-h * 2.6);
  float pillar = exp(-az * az * 900.0) * smoothstep(0.0, 0.05, d.y) * exp(-h * 1.3);
  float flick = 0.85 + 0.15 * sin(uTime * 1.7 + h * 14.0);
  col += vec3(0.08, 0.72, 0.68) * (rift * 0.55 + pillar * 1.5 * flick);

  // drifting smoke banks
  vec2 cuv = d.xz / (abs(d.y) + 0.18);
  float c1 = fbm(cuv * 0.9 + vec2(uTime * 0.008, uTime * 0.004));
  float c2 = fbm(cuv * 2.3 - vec2(uTime * 0.013, 0.0) + 4.0);
  float cloud = smoothstep(0.42, 0.78, c1 * 0.65 + c2 * 0.35) * smoothstep(-0.02, 0.2, d.y);
  vec3 lit = mix(vec3(0.05, 0.04, 0.04), vec3(0.85, 0.36, 0.13), pow(sd, 3.0) * 0.8 + 0.12 * (1.0 - h));
  lit += vec3(0.03, 0.3, 0.29) * rift;
  col = mix(col, lit, cloud * 0.82);

  // a few stars through the gaps
  vec2 sp = d.xz / (d.y + 0.4) * 90.0;
  float star = step(0.9965, hash(floor(sp))) * smoothstep(0.35, 0.8, h) * (1.0 - cloud);
  col += vec3(0.7, 0.75, 0.9) * star * 0.5 * (1.0 - uEnv);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createSky(env = false) {
  const mat = new THREE.ShaderMaterial({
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
