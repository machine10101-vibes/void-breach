import * as THREE from "three";
import {
  makeArmorSet,
  makeCorrugated,
  makeCrateSet,
  makeFacade,
  makeHazardStripes,
  makeShadeSkin,
  makeChitinSet,
  makeBoneSet,
  makeGunSteelSet,
  makeGunPolymerSet,
  makeWoodSet,
  makeStorefront,
  makeBrickWall,
  makePolymerSet,
  makeWeaveSet,
  type SurfaceSet,
  FACADE_STYLES,
  normalFromImage,
} from "./textures";

type Img = HTMLImageElement;
export type SourceImages = { ground: Img | null; wall: Img | null; metal: Img | null };

export type Materials = {
  ground: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  facades: THREE.MeshStandardMaterial[];
  storefront: THREE.MeshStandardMaterial;
  /** Plain brick for party walls and building backs. */
  partyWall: THREE.MeshStandardMaterial;
  /** Dressed stone: sills, lintels, cornices, copings. */
  trim: THREE.MeshStandardMaterial;
  /** Painted ironwork: fire escapes, railings, brackets. */
  iron: THREE.MeshStandardMaterial;
  paper: THREE.MeshStandardMaterial;
  cardboard: THREE.MeshStandardMaterial;
  /** Scaffold debris netting. */
  netting: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  rust: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  gunmetal: THREE.MeshStandardMaterial;
  /** 1 on desktop, 0.5 on phones: scales every generated texture. */
  texScale: number;
  polymer: THREE.MeshStandardMaterial;
  gunSteel: THREE.MeshStandardMaterial;
  gunPolymer: THREE.MeshStandardMaterial;
  gunWood: THREE.MeshStandardMaterial;
  gunDark: THREE.MeshStandardMaterial;
  armor: THREE.MeshPhysicalMaterial;
  armorTrim: THREE.MeshStandardMaterial;
  undersuit: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  visor: THREE.MeshStandardMaterial;
  ember: THREE.MeshStandardMaterial;
  neon: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  carPaint: THREE.MeshStandardMaterial[];
  burnt: THREE.MeshStandardMaterial;
  crate: THREE.MeshStandardMaterial;
  container: THREE.MeshStandardMaterial;
  hazard: THREE.MeshStandardMaterial;
  hazardRed: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
  shade: THREE.MeshStandardMaterial;
  shadePlate: THREE.MeshStandardMaterial;
  shadeBone: THREE.MeshStandardMaterial;
  shadeGlow: THREE.MeshStandardMaterial;
  voidCore: THREE.MeshStandardMaterial;
  crystal: THREE.MeshStandardMaterial;
  lampLens: THREE.MeshStandardMaterial;
};

const baseTex = new Map<Img, THREE.Texture>();
function photo(img: Img | null, repeat = 1) {
  if (!img) return null;
  let b = baseTex.get(img);
  if (!b) {
    b = new THREE.Texture(img);
    b.colorSpace = THREE.SRGBColorSpace;
    b.wrapS = b.wrapT = THREE.RepeatWrapping;
    b.anisotropy = 8;
    baseTex.set(img, b);
  }
  const t = b.clone();
  t.repeat.set(repeat, repeat);
  t.needsUpdate = true;
  return t;
}

const GROUND_GLSL = /* glsl */ `
float vbHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vbNoise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(vbHash(i), vbHash(i + vec2(1.0, 0.0)), f.x), mix(vbHash(i + vec2(0.0, 1.0)), vbHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float vbFbm(vec2 p){ float a = 0.5; float s = 0.0; for (int i = 0; i < 4; i++) { s += vbNoise(p) * a; p = p * 2.03 + 17.0; a *= 0.5; } return s; }
`;

/** Street surface: asphalt lane, worn paint, pavers, macro grime and reflective puddles, all in world space. */
function groundShader(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vbW;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvbW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vbW;\n${GROUND_GLSL}`)
      .replace(
        "#include <map_fragment>",
        /* glsl */ `#include <map_fragment>
        vec2 vbP = vbW.xz;
        float vbAx = abs(vbP.x);
        float vbMacro = vbFbm(vbP * 0.06);
        float vbRoad = 1.0 - smoothstep(3.42, 3.5, vbAx);
        float vbWalk = smoothstep(3.74, 3.8, vbAx);
        float vbPud = smoothstep(0.55, 0.63, vbFbm(vbP * 0.19 + 31.0)) * (0.45 + 0.55 * vbRoad);
        diffuseColor.rgb *= mix(0.55, 1.15, vbMacro);
        // carriageway: dark binder, pale aggregate, resurfaced patches with tarred edges
        vec3 vbTar = diffuseColor.rgb * vec3(0.4, 0.4, 0.43) * (0.86 + 0.28 * vbNoise(vbP * 46.0));
        vec2 vbCell = floor(vbP / vec2(3.4, 5.2));
        vec2 vbCf = fract(vbP / vec2(3.4, 5.2));
        float vbCh = vbHash(vbCell);
        vec2 vbLo = vec2(0.12, 0.1) + 0.2 * vec2(vbHash(vbCell + 3.1), vbHash(vbCell + 7.7));
        vec2 vbHi = vbLo + vec2(0.3, 0.25) + 0.3 * vec2(vbHash(vbCell + 1.3), vbHash(vbCell + 5.9));
        vec2 vbIn = step(vbLo, vbCf) * step(vbCf, vbHi);
        float vbPatch = vbIn.x * vbIn.y * step(0.62, vbCh);
        vec2 vbPe = min(abs(vbCf - vbLo), abs(vbCf - vbHi)) * vec2(3.4, 5.2);
        float vbPatchEdge = vbPatch * (1.0 - smoothstep(0.02, 0.07, min(vbPe.x, vbPe.y)));
        vbTar = mix(vbTar, vbTar * (0.6 + 0.5 * vbHash(vbCell + 9.0)), vbPatch);
        vbTar *= 1.0 - vbPatchEdge * 0.6;
        // tyre polish along the wheel tracks, and oil dropped where traffic queued
        float vbTrack = smoothstep(0.55, 0.0, abs(abs(vbP.x) - 1.55)) * smoothstep(0.3, 0.7, vbNoise(vec2(vbP.x * 3.0, vbP.y * 0.09)));
        vbTar *= 1.0 - vbTrack * 0.22;
        float vbSkid = smoothstep(0.76, 0.84, vbNoise(vec2(vbP.x * 5.5, vbP.y * 0.11 + 4.0))) * smoothstep(0.5, 0.75, vbFbm(vbP * 0.21 + 60.0));
        vbTar *= 1.0 - vbSkid * 0.5;
        float vbOil = smoothstep(0.7, 0.8, vbFbm(vbP * 0.8 + 120.0)) * smoothstep(1.6, 0.4, vbAx);
        vbTar *= 1.0 - vbOil * 0.55;
        diffuseColor.rgb = mix(diffuseColor.rgb, vbTar, vbRoad);
        // cracks: fine crazing everywhere, a few that have been run with sealant
        float vbCrN = vbFbm(vbP * 0.55 + 13.0);
        float vbCrack = (1.0 - smoothstep(0.0, 0.012, abs(vbCrN - 0.5))) * smoothstep(0.42, 0.6, vbFbm(vbP * 0.12 + 9.0));
        float vbSeal = (1.0 - smoothstep(0.0, 0.02, abs(vbFbm(vbP * 0.23 + 71.0) - 0.47))) * vbRoad;
        diffuseColor.rgb *= 1.0 - vbCrack * 0.62;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), vbSeal * 0.85);
        // markings, worn through where tyres cross them
        float vbWear = smoothstep(0.3, 0.62, vbFbm(vbP * 2.1 + 5.0)) * (1.0 - vbCrack);
        float vbDash = step(0.45, fract(vbP.y / 4.6));
        float vbCenter = (1.0 - smoothstep(0.07, 0.1, vbAx)) * vbDash;
        float vbEdge = 1.0 - smoothstep(0.05, 0.08, abs(vbAx - 3.05));
        float vbZebra = 0.0;
        float vbStop = 0.0;
        for (int i = 0; i < 4; i++) {
          float zc = i == 0 ? -10.6 : i == 1 ? -38.6 : i == 2 ? -64.4 : -87.4;
          float dz = vbP.y - zc;
          vbZebra = max(vbZebra, (1.0 - smoothstep(1.3, 1.34, abs(dz))) * step(0.5, fract(vbP.x / 0.92 + 0.25)) * step(vbAx, 3.2));
          vbStop = max(vbStop, (1.0 - smoothstep(0.16, 0.19, abs(dz - 2.3))) * step(vbAx, 3.0));
        }
        float vbPaint = max(max(vbCenter, vbEdge) * (1.0 - vbZebra), max(vbZebra, vbStop)) * vbWear * vbRoad;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.56, 0.44), vbPaint * 0.85);
        // pavement: flags of slightly different stone, open joints, the odd cracked slab, trodden gum
        vec2 vbSlab = floor(vbP / 1.5);
        vec2 vbPf = abs(fract(vbP / 1.5) - 0.5);
        float vbSh = vbHash(vbSlab + 2.0);
        diffuseColor.rgb *= mix(1.0, 0.8 + 0.34 * vbSh, vbWalk);
        float vbSeam = vbWalk * smoothstep(0.482, 0.5, max(vbPf.x, vbPf.y));
        diffuseColor.rgb *= 1.0 - vbSeam * 0.66;
        vec2 vbSf = fract(vbP / 1.5) - 0.5;
        float vbBroke = step(0.84, vbSh) * (1.0 - smoothstep(0.0, 0.014, abs(vbSf.x * (vbSh - 0.4) * 2.4 + vbSf.y - 0.1 + 0.05 * vbNoise(vbP * 6.0))));
        diffuseColor.rgb *= 1.0 - vbBroke * vbWalk * 0.6;
        float vbGum = smoothstep(0.83, 0.86, vbNoise(vbP * 13.0)) * smoothstep(0.5, 0.6, vbNoise(vbP * 1.7 + 8.0));
        diffuseColor.rgb *= 1.0 - vbGum * vbWalk * 0.4;
        // kerbstones with a joint every 1.2 m, and a gutter that holds the dirt
        float vbCurb = (1.0 - smoothstep(3.74, 3.8, vbAx)) * smoothstep(3.42, 3.5, vbAx);
        float vbCj = 1.0 - smoothstep(0.0, 0.02, abs(fract(vbP.y / 1.2) - 0.5));
        vec3 vbStone = vec3(0.4, 0.385, 0.36) * (0.8 + 0.4 * vbHash(vec2(floor(vbP.y / 1.2), sign(vbP.x)))) * (0.85 + 0.3 * vbNoise(vbP * 22.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vbStone * (1.0 - vbCj * 0.7), vbCurb);
        float vbGutter = (1.0 - smoothstep(0.0, 0.42, 3.46 - vbAx)) * vbRoad;
        diffuseColor.rgb *= 1.0 - vbGutter * (0.45 + 0.3 * vbNoise(vec2(vbP.x * 2.0, vbP.y * 0.7)));
        float vbAsh = smoothstep(0.5, 0.8, vbFbm(vbP * 0.42 + 80.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.19, 0.18), vbAsh * 0.35);
        diffuseColor.rgb *= mix(1.0, 0.3, vbPud);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = roughnessFactor * mix(1.0, 0.86, vbRoad);
        roughnessFactor = mix(roughnessFactor, 0.34, max(vbOil * vbRoad, vbSeal) * 0.8);
        roughnessFactor = mix(roughnessFactor, 0.6, vbPaint * 0.6);
        roughnessFactor = mix(roughnessFactor, 0.09, vbPud);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `vec3 vbN0 = normal;
        #include <normal_fragment_maps>
        normal = normalize(mix(normal, vbN0, vbPud * 0.96));
        // the kerb face catches light from the road side, so the step reads without real height
        float vbFace = (1.0 - smoothstep(3.5, 3.58, vbAx)) * smoothstep(3.44, 3.5, vbAx);
        vec3 vbKn = normalize((viewMatrix * vec4(-sign(vbP.x) * 0.85, 0.5, 0.0, 0.0)).xyz);
        normal = normalize(mix(normal, vbKn, vbFace));`,
      );
  };
  mat.customProgramCacheKey = () => "vb-ground-2";
}

/**
 * Weathering for anything that has stood in the street since the fall: ash settled on every
 * upward face, road grime climbing from the ground, and rain streaks down the sides.
 */
export function weatherShader(mat: THREE.MeshStandardMaterial, amount = 1) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWeather = { value: amount };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vbWp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvbWp = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        varying vec3 vbWp;
        uniform float uWeather;
        float vbwHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vbwNoise(vec2 p){
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(vbwHash(i), vbwHash(i + vec2(1.0, 0.0)), f.x), mix(vbwHash(i + vec2(0.0, 1.0)), vbwHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `#include <normal_fragment_maps>
        {
          vec3 vbWn = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
          float vbBlot = vbwNoise(vbWp.xz * 2.3) * 0.6 + vbwNoise(vbWp.xz * 9.0 + 3.0) * 0.4;
          float vbAsh = smoothstep(0.45, 0.92, vbWn.y) * smoothstep(0.2, 0.62, vbBlot) * uWeather;
          float vbSide = 1.0 - abs(vbWn.y);
          float vbAlong = dot(vbWp.xz, vec2(vbWn.z, -vbWn.x));
          float vbRun = smoothstep(0.55, 0.9, vbwNoise(vec2(vbAlong * 9.0, vbWp.y * 0.7))) * vbSide * uWeather;
          float vbMud = (1.0 - smoothstep(0.02, 0.6, vbWp.y)) * (0.45 + 0.55 * vbwNoise(vec2(vbAlong * 4.0, vbWp.y * 6.0))) * vbSide * uWeather;
          diffuseColor.rgb *= 1.0 - vbRun * 0.3;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.095, 0.08), vbMud * 0.75);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.3, 0.26), vbAsh * 0.72);
          float vbDull = max(vbAsh, max(vbMud, vbRun * 0.6));
          roughnessFactor = mix(roughnessFactor, 0.96, vbDull * 0.85);
          metalnessFactor *= 1.0 - vbDull * 0.85;
        }`,
      );
  };
  mat.customProgramCacheKey = () => "vb-weather";
  return mat;
}

/** Shared clock for the Shades' void light. */
export const shadeTime = { value: 0 };

/**
 * Shade hide: void light crawls along the fissures, the wet scutes take an oily violet cast at
 * glancing angles, and a thin teal rim separates the body from a dark street.
 */
export function shadeShader(mat: THREE.MeshStandardMaterial, rim = 1) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uVoidT = shadeTime;
    sh.uniforms.uRim = { value: rim };
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uVoidT;\nuniform float uRim;")
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
        {
          float vbF = pow(1.0 - saturate(dot(nonPerturbedNormal, normalize(vViewPosition))), 4.0);
          #ifdef USE_EMISSIVEMAP
            float vbFlow = 0.58 + 0.42 * sin(vEmissiveMapUv.x * 31.0 + vEmissiveMapUv.y * 23.0 - uVoidT * 2.6);
            totalEmissiveRadiance *= vbFlow;
          #endif
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.06, 0.2), vbF * 0.4 * uRim);
          totalEmissiveRadiance += vec3(0.03, 0.36, 0.42) * vbF * 0.3 * uRim;
        }`,
      );
  };
  mat.customProgramCacheKey = () => "vb-shade-2";
  return mat;
}

export function makeMaterials(src: SourceImages, texScale: number): Materials {
  const S = (n: number) => Math.max(128, Math.round(n * texScale));
  const groundMap = photo(src.ground, 0.22);
  const groundNrm = src.ground ? normalFromImage(src.ground, S(1024), 2.6, { repeat: [0.22, 0.22] }) : null;
  const metalNrm = src.metal ? normalFromImage(src.metal, S(1024), 2.2) : null;
  const wallNrm = src.wall ? normalFromImage(src.wall, S(1024), 2.4) : null;

  // The ground plane's UVs are remapped to world metres, so `repeat` here is tiles-per-metre.
  const ground = new THREE.MeshStandardMaterial({
    color: 0x9a948c,
    map: groundMap,
    normalMap: groundNrm,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.93,
    metalness: 0.0,
    envMapIntensity: 1.25,
  });
  groundShader(ground);

  const concrete = new THREE.MeshStandardMaterial({
    color: 0xa39c93,
    map: photo(src.ground),
    normalMap: src.ground ? normalFromImage(src.ground, S(512), 2.4) : null,
    roughness: 0.9,
    metalness: 0.02,
  });
  concrete.userData.uvScale = 0.4;
  const concreteDark = new THREE.MeshStandardMaterial({
    color: 0x6f6a64,
    map: photo(src.wall),
    normalMap: wallNrm,
    roughness: 0.92,
    metalness: 0.03,
  });
  concreteDark.userData.uvScale = 0.3;

  const facades = FACADE_STYLES.map((st) => {
    const set = makeFacade(st, src.wall, texScale);
    return new THREE.MeshStandardMaterial({
      ...set,
      emissive: 0xffffff,
      emissiveIntensity: 1.5,
      roughness: 1,
      metalness: 0.04,
      normalScale: new THREE.Vector2(1.3, 1.3),
      side: THREE.DoubleSide,
    });
  });
  const storefront = new THREE.MeshStandardMaterial({
    ...makeStorefront(71, src.wall, texScale),
    emissive: 0xffffff,
    emissiveIntensity: 1.9,
    roughness: 1,
    metalness: 0.06,
    normalScale: new THREE.Vector2(1.3, 1.3),
  });
  const brickSet = makeBrickWall(83, S(1024), src.wall);
  const partyWall = new THREE.MeshStandardMaterial({
    ...brickSet,
    color: 0xb0a59a,
    roughness: 0.96,
    metalness: 0.02,
    normalScale: new THREE.Vector2(1.2, 1.2),
    side: THREE.DoubleSide,
  });
  const trim = new THREE.MeshStandardMaterial({
    color: 0x9c958a,
    map: photo(src.ground),
    normalMap: src.ground ? normalFromImage(src.ground, S(512), 1.6) : null,
    roughness: 0.88,
    metalness: 0.02,
  });
  const iron = new THREE.MeshStandardMaterial({
    color: 0x2a2623,
    map: photo(src.metal),
    roughness: 0.74,
    metalness: 0.55,
  });
  const roof = new THREE.MeshStandardMaterial({ color: 0x3a3632, map: photo(src.ground), roughness: 1, metalness: 0 });

  const metal = new THREE.MeshStandardMaterial({
    color: 0x9c968c,
    map: photo(src.metal),
    normalMap: metalNrm,
    roughness: 0.52,
    metalness: 0.78,
  });
  metal.userData.uvScale = 0.5;
  const rust = new THREE.MeshStandardMaterial({
    color: 0xa86a44,
    map: photo(src.metal),
    normalMap: metalNrm,
    roughness: 0.78,
    metalness: 0.4,
  });
  rust.userData.uvScale = 0.5;

  const armorSet = makeArmorSet(5, S(512));
  const steel = new THREE.MeshStandardMaterial({
    color: 0x8d9299,
    roughness: 0.34,
    metalness: 0.92,
    normalMap: armorSet.normalMap,
    normalScale: new THREE.Vector2(0.4, 0.4),
  });
  const gunmetal = new THREE.MeshStandardMaterial({
    color: 0x23262b,
    roughness: 0.38,
    metalness: 0.85,
    roughnessMap: armorSet.roughnessMap,
  });
  const tiled = (set: SurfaceSet, n: number) => {
    for (const t of [set.map, set.normalMap, set.roughnessMap]) t?.repeat.set(n, n);
    return set;
  };
  const polySet = tiled(makePolymerSet(31, S(256)), 2);
  const polymer = new THREE.MeshStandardMaterial({
    color: 0x24262b,
    map: polySet.map,
    normalMap: polySet.normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughnessMap: polySet.roughnessMap,
    roughness: 1,
    metalness: 0.08,
  });
  const gunSteelSet = makeGunSteelSet(61, S(512));
  const gunSteel = new THREE.MeshStandardMaterial({
    color: 0x8b9098,
    map: gunSteelSet.map,
    normalMap: gunSteelSet.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: gunSteelSet.roughnessMap,
    roughness: 1,
    metalness: 0.82,
    envMapIntensity: 1.4,
  });
  const gunPolySet = makeGunPolymerSet(67, S(512));
  const gunPolymer = new THREE.MeshStandardMaterial({
    color: 0x4a4b4f,
    map: gunPolySet.map,
    normalMap: gunPolySet.normalMap,
    roughnessMap: gunPolySet.roughnessMap,
    roughness: 1,
    metalness: 0.04,
  });
  const woodSet = makeWoodSet(71, S(512));
  const gunWood = new THREE.MeshStandardMaterial({
    color: 0x9a5a32,
    map: woodSet.map,
    normalMap: woodSet.normalMap,
    roughnessMap: woodSet.roughnessMap,
    roughness: 1,
    metalness: 0,
  });
  const gunDark = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.9, metalness: 0.2 });

  const armor = new THREE.MeshPhysicalMaterial({
    color: 0x9aa1ab,
    map: armorSet.map,
    normalMap: armorSet.normalMap,
    roughnessMap: armorSet.roughnessMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.6,
    metalness: 0.45,
    clearcoat: 0.35,
    clearcoatRoughness: 0.35,
    envMapIntensity: 1.35,
  });
  const armorTrim = new THREE.MeshStandardMaterial({
    color: 0x41454d,
    map: armorSet.map,
    normalMap: armorSet.normalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughness: 0.5,
    metalness: 0.72,
    roughnessMap: armorSet.roughnessMap,
  });
  const weaveSet = tiled(makeWeaveSet(29, S(256)), 6);
  const undersuit = new THREE.MeshStandardMaterial({
    color: 0x484d58,
    map: weaveSet.map,
    normalMap: weaveSet.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: weaveSet.roughnessMap,
    roughness: 1,
    metalness: 0.1,
  });
  const accent = new THREE.MeshStandardMaterial({
    color: 0xc8520a,
    map: armorSet.map,
    roughness: 0.5,
    metalness: 0.45,
    roughnessMap: armorSet.roughnessMap,
  });

  const shadeSet = makeShadeSkin(91, S(512));
  const shade = new THREE.MeshStandardMaterial({
    color: 0x2a2c36,
    map: shadeSet.map,
    normalMap: shadeSet.normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: shadeSet.roughnessMap,
    emissiveMap: shadeSet.emissiveMap,
    emissive: 0x2dd4bf,
    emissiveIntensity: 2.2,
    roughness: 1.0,
    metalness: 0.3,
    envMapIntensity: 1.5,
  });
  shadeShader(shade);
  const chitinSet = makeChitinSet(47, S(512));
  const shadePlate = new THREE.MeshStandardMaterial({
    color: 0x6d6a72,
    map: chitinSet.map,
    normalMap: chitinSet.normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: chitinSet.roughnessMap,
    roughness: 0.9,
    metalness: 0.35,
    envMapIntensity: 1.3,
  });
  shadeShader(shadePlate, 0.7);
  const boneSet = makeBoneSet(53, S(512));
  const shadeBone = new THREE.MeshStandardMaterial({
    color: 0xd9cfb4,
    map: boneSet.map,
    normalMap: boneSet.normalMap,
    roughnessMap: boneSet.roughnessMap,
    roughness: 0.9,
    metalness: 0.02,
  });

  const container = new THREE.MeshStandardMaterial({
    color: 0x7a3f2a,
    map: photo(src.metal),
    normalMap: makeCorrugated(S(256), 14).normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 0.7,
    metalness: 0.45,
  });
  container.userData.uvScale = 0.5;
  weatherShader(container);
  weatherShader(concrete, 0.8);

  const hazardTex = makeHazardStripes(S(128));
  const hazard = new THREE.MeshStandardMaterial({ map: hazardTex, roughness: 0.7, metalness: 0.25 });
  hazard.userData.uvScale = 2.2;

  return {
    ground,
    concrete,
    concreteDark,
    facades,
    storefront,
    partyWall,
    trim,
    iron,
    paper: new THREE.MeshStandardMaterial({ color: 0xb9b3a2, roughness: 0.95, metalness: 0 }),
    cardboard: new THREE.MeshStandardMaterial({ color: 0x8a6a48, map: photo(src.ground), roughness: 0.95, metalness: 0 }),
    netting: new THREE.MeshStandardMaterial({ color: 0x3d5a48, roughness: 1, metalness: 0, transparent: true, opacity: 0.62, side: THREE.DoubleSide }),
    roof,
    metal,
    rust,
    steel,
    gunmetal,
    polymer,
    gunSteel,
    gunPolymer,
    gunWood,
    gunDark,
    texScale,
    armor,
    armorTrim,
    undersuit,
    accent,
    visor: new THREE.MeshStandardMaterial({
      color: 0x2a1206,
      emissive: 0xff6a12,
      emissiveIntensity: 3.2,
      roughness: 0.12,
      metalness: 0.4,
    }),
    ember: new THREE.MeshStandardMaterial({
      color: 0x1a0c04,
      emissive: 0xff6a12,
      emissiveIntensity: 2.6,
      roughness: 0.4,
      metalness: 0.2,
    }),
    neon: new THREE.MeshStandardMaterial({
      color: 0x041014,
      emissive: 0x2dd4bf,
      emissiveIntensity: 3.0,
      roughness: 0.3,
      metalness: 0.1,
    }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x0e0e10, roughness: 0.94, metalness: 0.02 }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x1a242b,
      roughness: 0.06,
      metalness: 0.9,
      transparent: true,
      opacity: 0.72,
      envMapIntensity: 1.6,
    }),
    carPaint: [0x6f1f17, 0x2b3a4a, 0x8c8a82, 0x3d4a2e].map((c) =>
      weatherShader(
        new THREE.MeshStandardMaterial({
          color: c,
          roughness: 0.46,
          metalness: 0.62,
          roughnessMap: armorSet.roughnessMap,
          normalMap: armorSet.normalMap,
          normalScale: new THREE.Vector2(0.12, 0.12),
        }),
      ),
    ),
    burnt: new THREE.MeshStandardMaterial({
      color: 0x1d1814,
      map: photo(src.metal),
      normalMap: metalNrm,
      roughness: 0.9,
      metalness: 0.35,
    }),
    crate: new THREE.MeshStandardMaterial({ ...makeCrateSet(13, S(512), src.metal), roughness: 0.62, metalness: 0.45 }),
    container,
    hazard,
    hazardRed: new THREE.MeshStandardMaterial({ color: 0x9c1f14, roughness: 0.5, metalness: 0.55, roughnessMap: armorSet.roughnessMap }),
    brass: new THREE.MeshStandardMaterial({ color: 0xc9973a, roughness: 0.3, metalness: 1 }),
    cloth: new THREE.MeshStandardMaterial({ color: 0x4a2f22, roughness: 1, metalness: 0, side: THREE.DoubleSide }),
    shade,
    shadePlate,
    shadeBone,
    shadeGlow: new THREE.MeshStandardMaterial({
      color: 0x041014,
      emissive: 0x2dd4bf,
      emissiveIntensity: 4,
      roughness: 0.22,
      metalness: 0.08,
    }),
    voidCore: new THREE.MeshStandardMaterial({
      color: 0x02040a,
      emissive: 0x22d3ee,
      emissiveIntensity: 4.6,
      roughness: 0.18,
      metalness: 0,
    }),
    crystal: new THREE.MeshStandardMaterial({
      color: 0x0a2a30,
      emissive: 0x1fd6c8,
      emissiveIntensity: 1.5,
      roughness: 0.08,
      metalness: 0.3,
      flatShading: true,
      envMapIntensity: 2,
    }),
    lampLens: new THREE.MeshStandardMaterial({
      color: 0x2a1808,
      emissive: 0xffa04a,
      emissiveIntensity: 5,
      roughness: 0.3,
    }),
  };
}
