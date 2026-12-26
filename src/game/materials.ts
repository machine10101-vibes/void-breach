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
  normalFromImage,
  type FacadeStyle,
} from "./textures";

type Img = HTMLImageElement;
export type SourceImages = { ground: Img | null; wall: Img | null; metal: Img | null };

export type Materials = {
  ground: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  facades: THREE.MeshStandardMaterial[];
  storefront: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  rust: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  gunmetal: THREE.MeshStandardMaterial;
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
        float vbMacro = vbFbm(vbP * 0.06);
        float vbRoad = 1.0 - smoothstep(3.42, 3.5, abs(vbP.x));
        float vbPud = smoothstep(0.55, 0.63, vbFbm(vbP * 0.19 + 31.0)) * (0.45 + 0.55 * vbRoad);
        diffuseColor.rgb *= mix(0.55, 1.15, vbMacro);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.4, 0.4, 0.43), vbRoad);
        float vbWear = smoothstep(0.3, 0.62, vbFbm(vbP * 2.1 + 5.0));
        float vbDash = step(0.45, fract(vbP.y / 4.6));
        float vbCenter = (1.0 - smoothstep(0.07, 0.1, abs(vbP.x))) * vbDash;
        float vbEdge = 1.0 - smoothstep(0.05, 0.08, abs(abs(vbP.x) - 3.05));
        float vbPaint = max(vbCenter, vbEdge) * vbWear * vbRoad;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.53, 0.4), vbPaint * 0.85);
        vec2 vbPf = abs(fract(vbP / 1.5) - 0.5);
        float vbSeam = (1.0 - vbRoad) * smoothstep(0.482, 0.5, max(vbPf.x, vbPf.y));
        diffuseColor.rgb *= 1.0 - vbSeam * 0.6;
        float vbCurb = 1.0 - smoothstep(0.1, 0.16, abs(abs(vbP.x) - 3.62));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.35 + 0.02, vbCurb * 0.6);
        float vbAsh = smoothstep(0.5, 0.8, vbFbm(vbP * 0.42 + 80.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.19, 0.18), vbAsh * 0.35);
        diffuseColor.rgb *= mix(1.0, 0.3, vbPud);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor * mix(1.0, 0.86, vbRoad), 0.09, vbPud);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `vec3 vbN0 = normal;
        #include <normal_fragment_maps>
        normal = normalize(mix(normal, vbN0, vbPud * 0.96));`,
      );
  };
  mat.customProgramCacheKey = () => "vb-ground";
}

const FACADE_STYLES: FacadeStyle[] = [
  { seed: 11, tint: "#a79c8f", frame: "#2b2925", lit: 0.13, band: true },
  { seed: 23, tint: "#8f6a56", frame: "#1d1a18", lit: 0.1, band: false },
  { seed: 37, tint: "#75808a", frame: "#30343a", lit: 0.16, band: true },
];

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
  const polymer = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.72, metalness: 0.08 });
  const gunSteelSet = makeGunSteelSet(61, S(256));
  const gunSteel = new THREE.MeshStandardMaterial({
    color: 0x8b9098,
    map: gunSteelSet.map,
    normalMap: gunSteelSet.normalMap,
    normalScale: new THREE.Vector2(0.3, 0.3),
    roughnessMap: gunSteelSet.roughnessMap,
    roughness: 1,
    metalness: 0.82,
    envMapIntensity: 1.4,
  });
  const gunPolySet = makeGunPolymerSet(67, S(256));
  const gunPolymer = new THREE.MeshStandardMaterial({
    color: 0x4a4b4f,
    map: gunPolySet.map,
    normalMap: gunPolySet.normalMap,
    roughnessMap: gunPolySet.roughnessMap,
    roughness: 1,
    metalness: 0.04,
  });
  const woodSet = makeWoodSet(71, S(256));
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
    color: 0x2a2d33,
    roughness: 0.45,
    metalness: 0.7,
    roughnessMap: armorSet.roughnessMap,
  });
  const undersuit = new THREE.MeshStandardMaterial({
    color: 0x1d1f24,
    roughness: 0.82,
    metalness: 0.12,
    normalMap: makeCorrugated(S(128), 10).normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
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
  const boneSet = makeBoneSet(53, S(256));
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

  const hazardTex = makeHazardStripes(S(128));
  const hazard = new THREE.MeshStandardMaterial({ map: hazardTex, roughness: 0.7, metalness: 0.25 });
  hazard.userData.uvScale = 2.2;

  return {
    ground,
    concrete,
    concreteDark,
    facades,
    storefront,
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
    carPaint: [0x6f1f17, 0x2b3a4a, 0x8c8a82, 0x3d4a2e].map(
      (c) =>
        new THREE.MeshStandardMaterial({
          color: c,
          roughness: 0.46,
          metalness: 0.62,
          roughnessMap: armorSet.roughnessMap,
          normalMap: armorSet.normalMap,
          normalScale: new THREE.Vector2(0.12, 0.12),
        }),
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
