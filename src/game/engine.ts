import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { GameAudio } from "./audio";
import { animatePlayer, animateShade, setHandPose, createExoSuit, createShade, disposeShade, setPlayerGun, clearShadeTemplates, type EnemyRig, type PlayerRig } from "./characters";
import { collidePlayer, groundHeight, rayPillar, rayWorld, rayWorldHit, resolveCircleAabb, clamp } from "./collision";
import {
  Decals,
  Fires,
  LightPool,
  MuzzleFlash,
  Shells,
  Shockwaves,
  Tracers,
  createBarrierMesh,
  createBeam,
  createBolt,
  createDrop,
  createGrenade,
  createSlash,
  createSpawnRift,
} from "./fx";
import { buildLevel } from "./level";
import { shadeTime, makeMaterials, type Materials } from "./materials";
import { ParticleField } from "./particles";
import { loadSave, recordRun, writeSave, type SaveData } from "./save";
import { FOG_COLOR, SUN_DIR, createEnvironment, createSky } from "./sky";
import type { AABB, Barrier, ControlsProbe, EnemyKind, FloatNum, HudSnapshot, Phase, Quality, Rarity, WeaponId } from "./types";
import { createGun } from "./weapons";
import { buildWorld, createExplosiveBarrel, type World } from "./world";

const PLAYER_R = 0.38;
const PLAYER_H = 1.8;
const GRAVITY = 22;
const WALK = 5.4;
const SPRINT = 8.6;
const DODGE_SPEED = 13.5;
const DODGE_TIME = 0.46;
const DODGE_CD = 0.85;
const BASE_SENS = 0.00215;
const CAM_BOOM = 3.7;
const CAM_BOOM_ADS = 2.5;
const CAM_PIVOT_Y = 1.62;
const CAM_SHOULDER = 0.72;
const CAM_SHOULDER_ADS = 0.5;
const CAM_FOV = 64;
const CAM_FOV_ADS = 46;
const PITCH_MIN = -0.95;
const PITCH_MAX = 1.0;

type Tier = "low" | "medium" | "high";

type Weapon = {
  id: WeaponId;
  name: string;
  rarity: Rarity;
  dmg: number;
  pellets: number;
  rpm: number;
  mag: number;
  reserve: number;
  spread: number;
  range: number;
  reload: number;
  crit: number;
  kick: number;
  ammo: number;
};

type Enemy = {
  id: number;
  kind: EnemyKind;
  pack: string;
  x: number;
  y: number;
  z: number;
  hp: number;
  max: number;
  yaw: number;
  attackCd: number;
  alive: boolean;
  dying: number;
  dyingMax: number;
  flash: number;
  rig: EnemyRig;
  radius: number;
  speed: number;
  dmg: number;
  state: "chase" | "windup" | "attack";
  stateT: number;
  stateDur: number;
  mode: number;
  hitDone: boolean;
  kbX: number;
  kbZ: number;
  summoned: number;
  side: number;
  sideT: number;
  stuck: number;
  stuckT: number;
  aim: number;
  chargeCd: number;
  move: number;
  spawnT: number;
};

type Drop = {
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  vy: number;
  kind: "gold" | "health" | "weapon" | "ammo";
  weapon?: Weapon;
  amount: number;
  rarity: Rarity;
  age: number;
};

type Proj = {
  kind: "frag" | "bolt";
  mesh: THREE.Object3D;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  dmg: number;
  r: number;
};

type ExBarrel = { id: number; x: number; z: number; hp: number; alive: boolean; fuse: number; mesh: THREE.Object3D; box: AABB };
type Gate = { def: Barrier; mesh: THREE.Mesh; open: boolean; fade: number };

const BASE: Record<WeaponId, Omit<Weapon, "rarity" | "ammo">> = {
  ar: { id: "ar", name: "Vanguard ARX", dmg: 22, pellets: 1, rpm: 600, mag: 32, reserve: 192, spread: 0.012, range: 90, reload: 1.5, crit: 1.8, kick: 0.011 },
  shotgun: { id: "shotgun", name: "Spartan 12G", dmg: 13, pellets: 9, rpm: 82, mag: 6, reserve: 42, spread: 0.085, range: 22, reload: 1.9, crit: 1.3, kick: 0.045 },
  smg: { id: "smg", name: "Cinder SMG", dmg: 12, pellets: 1, rpm: 940, mag: 42, reserve: 252, spread: 0.03, range: 46, reload: 1.25, crit: 1.6, kick: 0.007 },
};
const RARITY_MULT: Record<Rarity, number> = { common: 1, magic: 1.16, rare: 1.34, legendary: 1.62 };

function baseWeapon(id: WeaponId, rarity: Rarity = "common"): Weapon {
  const b = BASE[id];
  return { ...b, rarity, dmg: b.dmg * RARITY_MULT[rarity], ammo: b.mag };
}

const AFFIXES: { name: string; apply: (w: Weapon) => void }[] = [
  { name: "Extended", apply: (w) => (w.mag = Math.round(w.mag * 1.3)) },
  { name: "Overclocked", apply: (w) => (w.rpm *= 1.14) },
  { name: "Quickdraw", apply: (w) => (w.reload *= 0.74) },
  { name: "Marksman", apply: (w) => ((w.spread *= 0.68), (w.crit += 0.35)) },
  { name: "Brutal", apply: (w) => (w.dmg *= 1.12) },
  { name: "Void-touched", apply: (w) => ((w.dmg *= 1.07), (w.crit += 0.2)) },
];

function rollWeapon(id: WeaponId, rarity: Rarity): Weapon {
  const w = baseWeapon(id, rarity);
  const n = rarity === "legendary" ? 2 : rarity === "common" ? 0 : 1;
  const pool = [...AFFIXES];
  const names: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
    a.apply(w);
    names.push(a.name);
  }
  w.dmg *= 0.96 + Math.random() * 0.1;
  w.name = `${names.join(" ")} ${BASE[id].name}`.trim();
  w.ammo = w.mag;
  return w;
}

function power(w: Weapon) {
  return ((w.dmg * w.pellets * w.rpm) / 60) * (1 + (w.crit - 1) * 0.25) * (1 + w.mag / (w.mag + (w.reload * w.rpm) / 60));
}

function enemyStats(kind: EnemyKind) {
  if (kind === "harbinger") return { hp: 2400, radius: 1.15, speed: 2.6, dmg: 30 };
  if (kind === "brute") return { hp: 460, radius: 0.85, speed: 2.9, dmg: 28 };
  if (kind === "stalker") return { hp: 130, radius: 0.42, speed: 4.2, dmg: 17 };
  return { hp: 82, radius: 0.42, speed: 5.4, dmg: 14 };
}

function radialDeadzone(x: number, y: number, dz = 0.16) {
  const m = Math.hypot(x, y);
  if (m < dz) return { x: 0, y: 0 };
  const scale = (m - dz) / (1 - dz) / m;
  return { x: x * scale, y: y * scale };
}

function angDelta(a: number, b: number) {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uHurt: { value: 0 }, uLow: { value: 0 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uHurt; uniform float uLow; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      // lens: slight chromatic fringe that grows toward the corners and when hit
      vec2 off = c * r2 * (0.012 + uHurt * 0.03);
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      // filmic contrast + a cool-shadow / warm-highlight split
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.14);
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col += (vec3(-0.012, 0.004, 0.02) * (1.0 - l) + vec3(0.02, 0.006, -0.016) * l);
      col = mix(vec3(l), col, 1.06 - uLow * 0.55);
      col *= 1.0 - r2 * (0.5 + uLow * 0.9);
      col.r += uLow * r2 * 0.5 + uHurt * r2 * 0.6;
      col += (hash(vUv * vec2(1920.0, 1080.0) + uTime) - 0.5) * 0.028;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export type GameHandle = {
  destroy: () => void;
  startMission: () => void;
  pause: () => void;
  resume: () => void;
  setMuted: (m: boolean) => void;
  setSensitivity: (s: number) => void;
  setQuality: (q: Quality) => void;
  setTouchMove: (x: number, y: number) => void;
  setTouchLook: (dx: number, dy: number) => void;
  setAction: (name: string, down: boolean) => void;
  pulse: (name: string) => void;
};

function loadImage(url: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function mountGame(canvas: HTMLCanvasElement, onHud: (h: HudSnapshot) => void): GameHandle {
  const level = buildLevel();
  const staticBoxes = level.boxes.slice();
  const audio = new GameAudio();
  const keys = new Set<string>();
  const prevKeys = new Set<string>();
  const qaKeys = { active: false, codes: [] as string[] };
  const touch = { mx: 0, my: 0, lookX: 0, lookY: 0 };
  const held = { fire: false, sprint: false, dodge: false, frag: false, overdrive: false, cleave: false, reload: false, ads: false };
  const params = new URLSearchParams(window.location.search);
  let qaZoom = 1;
  let qaView: number[] | null = null;
  const isMobile = window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 820;

  let save: SaveData = loadSave();
  let phase: Phase = "boot";
  let destroyed = false;
  let ready = false;
  let pendingStart = false;
  let god = false;

  // --- player state ---
  let yaw = 0;
  let pitch = 0;
  let recoilP = 0;
  let recoilY = 0;
  let bloom = 0;
  let px = level.spawn.x;
  let py = 0;
  let pz = level.spawn.z;
  let vy = 0;
  let velX = 0;
  let velZ = 0;
  let pushX = 0;
  let pushZ = 0;
  let grounded = true;
  let dodgeT = 0;
  let dodgeCd = 0;
  let dodgeDirX = 0;
  let dodgeDirZ = 0;
  let faceYaw = 0;
  let invuln = 0;
  let hp = 200;
  let maxHp = 200;
  let shield = 110;
  let maxShield = 110;
  let shieldCd = 0;
  let gold = 0;
  let kills = 0;
  let xp = 0;
  let pLevel = 1;
  let weaponIdx = 0;
  let weapons: Weapon[] = [baseWeapon("ar"), baseWeapon("shotgun", "magic"), baseWeapon("smg")];
  let fireCd = 0;
  let reloadT = 0;
  let reloadDur = 1;
  let swapT = 0;
  let kick = 0;
  let overdriveT = 0;
  let skillCd = { frag: 0, overdrive: 0, cleave: 0 };
  let trauma = 0;
  let hitFlash = 0;
  let hitAngle = 0;
  let hitDir = 0;
  let footT = 0;
  let deadT = -1;
  let objective = "";
  let hint = "";
  let banner: HudSnapshot["banner"] = null;
  let loot: HudSnapshot["loot"] = [];
  let lootId = 0;
  let enemyId = 0;
  let hudAcc = 0;
  let spawned = new Set<string>();
  let bossAlive = false;
  let combo = 0;
  let comboT = 0;
  let missionTime = 0;
  let hitMarker = 0;
  let hitCrit = false;
  let freeze = 0;
  let adsT = 0;
  let shots = 0;
  let hits = 0;
  let damageDealt = 0;
  let floaters: FloatNum[] = [];
  let floatId = 0;
  let lockLost = false;
  let emptyCd = 0;
  let recorded = false;
  let fps = 60;
  let slowT = 0;

  // --- renderer ---
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", stencil: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = FOG_COLOR.clone();
  scene.fog = new THREE.FogExp2(FOG_COLOR.getHex(), 0.0135);
  const camera = new THREE.PerspectiveCamera(CAM_FOV, 1, 0.12, 600);

  const hemi = new THREE.HemisphereLight(0xb08468, 0x3a2c24, 1.25);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffb880, 3.6);
  sun.castShadow = true;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 160;
  const SH = 30;
  sun.shadow.camera.left = -SH;
  sun.shadow.camera.right = SH;
  sun.shadow.camera.top = SH;
  sun.shadow.camera.bottom = -SH;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const rim = new THREE.DirectionalLight(0x35c9c0, 0.3);
  rim.position.set(6, 14, -40);
  scene.add(rim);

  const muzzleLight = new THREE.PointLight(0xffb060, 0, 12, 2);
  const overLight = new THREE.PointLight(0xff6a12, 0, 7, 2);
  const blastLight = new THREE.PointLight(0xff8a3a, 0, 22, 2);
  // a cool fill riding with the camera so the suit never drops to a silhouette
  const heroLight = new THREE.PointLight(0xc4d6ff, 3, 9, 2);
  scene.add(muzzleLight, overLight, blastLight, heroLight);

  const sky = createSky(false, isMobile);
  sky.mesh.scale.setScalar(400);
  scene.add(sky.mesh);

  const glow = new ParticleField("glow", isMobile ? 380 : 800);
  const smoke = new ParticleField("smoke", isMobile ? 160 : 360);
  scene.add(smoke.object, glow.object);

  let tier: Tier = "medium";
  let composer: EffectComposer | null = null;
  let grade: ShaderPass | null = null;
  let mat!: Materials;
  let world!: World;
  let playerRig!: PlayerRig;
  let tracers!: Tracers;
  let flash!: MuzzleFlash;
  let shells!: Shells;
  let decals!: Decals;
  let waves!: Shockwaves;
  let fires!: Fires;
  let lightPool!: LightPool;
  let beam!: THREE.Group;
  let slashMesh!: THREE.Mesh;
  let slashT = 0;
  const drone = new THREE.Group();
  const enemies: Enemy[] = [];
  const drops: Drop[] = [];
  const projs: Proj[] = [];
  const rifts: { mesh: THREE.Group; life: number }[] = [];
  const barrels: ExBarrel[] = [];
  const gates: Gate[] = [];

  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();
  const tmpV3 = new THREE.Vector3();
  const viewDir = new THREE.Vector3(0, 0, -1);
  const camPivot = new THREE.Vector3();
  let boomCur = CAM_BOOM;
  let camSnap = true;

  function resolveTier(): Tier {
    const forced = params.get("q");
    if (forced === "low" || forced === "medium" || forced === "high") return forced;
    if (save.quality !== "auto") return save.quality;
    return isMobile ? "low" : "high";
  }

  function applyTier(t: Tier) {
    tier = t;
    const dpr = window.devicePixelRatio || 1;
    renderer.setPixelRatio(Math.min(dpr, t === "high" ? 2 : t === "medium" ? 1.5 : 1.25));
    const size = t === "low" ? 1024 : 2048;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    composer?.dispose();
    composer = null;
    grade = null;
    if (t !== "low") {
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: t === "high" ? 4 : 2 });
      composer = new EffectComposer(renderer, rt);
      composer.addPass(new RenderPass(scene, camera));
      if (t === "high") {
        const ao = new GTAOPass(scene, camera, w, h);
        ao.blendIntensity = 0.9;
        ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 10 });
        composer.addPass(ao);
      }
      composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.42, 0.7, 0.86));
      composer.addPass(new OutputPass());
      grade = new ShaderPass(GradeShader);
      composer.addPass(grade);
    }
    resize();
  }

  function setupWorld(src: { ground: HTMLImageElement | null; wall: HTMLImageElement | null; metal: HTMLImageElement | null }) {
    mat = makeMaterials(src, isMobile ? 0.5 : 1);
    scene.environment = createEnvironment(renderer);
    scene.environmentIntensity = 0.95;
    world = buildWorld(level, mat);
    scene.add(world.root);

    playerRig = createExoSuit(mat);
    scene.add(playerRig.group);
    setPlayerGun(playerRig, createGun(weapons[0].id, mat));

    const dCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), mat.ember);
    const dShell = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.018, 6, 18), mat.steel);
    const dShell2 = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.018, 6, 18), mat.steel);
    dShell2.rotation.x = Math.PI / 2;
    drone.add(dCore, dShell, dShell2);
    drone.scale.setScalar(0.6);
    scene.add(drone);

    tracers = new Tracers(scene);
    flash = new MuzzleFlash(scene);
    shells = new Shells(scene, mat);
    shells.onBounce = () => audio.shell();
    decals = new Decals(scene);
    waves = new Shockwaves(scene);
    fires = new Fires(scene, world.fires);
    lightPool = new LightPool(scene, isMobile ? 2 : 4, world.lights);
    beam = createBeam();
    scene.add(beam);
    slashMesh = createSlash();
    scene.add(slashMesh);

    level.explosives.forEach(([x, z], i) => {
      const mesh = createExplosiveBarrel(mat);
      mesh.position.set(x, 0, z);
      mesh.rotation.y = i * 1.7;
      scene.add(mesh);
      const box: AABB = { minx: x - 0.33, maxx: x + 0.33, minz: z - 0.33, maxz: z + 0.33, miny: 0, maxy: 1.0, cover: false, deco: "barrel", id: i };
      barrels.push({ id: i, x, z, hp: 30, alive: true, fuse: -1, mesh, box });
    });
    for (const def of level.barriers) {
      const mesh = createBarrierMesh(def.x1 - def.x0);
      mesh.position.set((def.x0 + def.x1) / 2, 2.5, def.z);
      scene.add(mesh);
      gates.push({ def, mesh, open: false, fade: 1 });
    }
    resetBarrels();
    applyTier(resolveTier());
    ready = true;
    phase = "title";
    if (pendingStart) startMission();
    emitHud(true);
  }

  void Promise.all([loadImage("/art/ground.jpg"), loadImage("/art/wall.jpg"), loadImage("/art/metal.jpg")]).then(([ground, wall, metal]) => {
    if (destroyed) return;
    setupWorld({ ground, wall, metal });
  });

  function resetBarrels() {
    level.boxes.length = 0;
    level.boxes.push(...staticBoxes);
    for (const b of barrels) {
      b.alive = true;
      b.hp = 30;
      b.fuse = -1;
      b.mesh.visible = true;
      level.boxes.push(b.box);
    }
  }

  // --- helpers ---
  function forward() {
    return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
  }
  function rightV() {
    return { x: Math.cos(yaw), z: -Math.sin(yaw) };
  }
  function currentWeapon() {
    return weapons[weaponIdx];
  }
  function keySet() {
    return qaKeys.active ? new Set(qaKeys.codes) : keys;
  }
  function justPressed(code: string) {
    return keySet().has(code) && !prevKeys.has(code);
  }
  const tall = (b: AABB) => b.maxy - b.miny > 1.7 || b.miny > 1;

  function updateCamera(dt: number) {
    const p = clamp(pitch + recoilP, PITCH_MIN, PITCH_MAX);
    const y = yaw + recoilY;
    viewDir.set(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
    const r = rightV();
    let sh = THREE.MathUtils.lerp(CAM_SHOULDER, CAM_SHOULDER_ADS, adsT);
    const portrait = camera.aspect < 1;
    if (portrait) sh *= 0.5;
    const side = rayWorld(level.boxes, px, py + CAM_PIVOT_Y, pz, r.x, 0, r.z, sh + 0.3, tall);
    if (side !== null) sh = Math.max(0, side - 0.3);
    const roll = dodgeT > 0 ? Math.sin((1 - dodgeT / DODGE_TIME) * Math.PI) * 0.35 : 0;
    camPivot.set(px + r.x * sh, py + CAM_PIVOT_Y - roll, pz + r.z * sh);
    let want = THREE.MathUtils.lerp(CAM_BOOM, CAM_BOOM_ADS, adsT);
    // keep the lens above the street when looking up
    if (viewDir.y > 0.05) want = Math.min(want, (camPivot.y - (py + 0.28)) / viewDir.y);
    const hit = rayWorld(level.boxes, camPivot.x, camPivot.y, camPivot.z, -viewDir.x, -viewDir.y, -viewDir.z, want + 0.3, tall);
    if (hit !== null) want = Math.max(0.5, hit - 0.3);
    if (camSnap || want < boomCur) boomCur = want;
    else boomCur = THREE.MathUtils.damp(boomCur, want, 6, dt);
    camSnap = false;
    camera.position.copy(camPivot).addScaledVector(viewDir, -boomCur);
    camera.lookAt(tmpV.copy(camPivot).addScaledVector(viewDir, 30));
    if (qaView) {
      camera.position.set(px + qaView[0], qaView[1], pz + qaView[2]);
      camera.lookAt(px + qaView[3], qaView[4], pz + qaView[5]);
    }
    const shake = trauma * trauma;
    const nt = performance.now() * 0.06;
    camera.position.x += Math.sin(nt * 2.31) * shake * 0.14;
    camera.position.y += Math.cos(nt * 1.94) * shake * 0.12;
    camera.rotation.z += Math.sin(nt * 1.1) * shake * 0.025;
    const sprintFov = held.sprint || keySet().has("ShiftLeft") ? Math.min(1, Math.hypot(velX, velZ) / SPRINT) * 5 : 0;
    const targetFov = THREE.MathUtils.lerp(CAM_FOV + sprintFov, CAM_FOV_ADS, adsT) * (portrait ? 1.22 : 1) * qaZoom;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, 10 * dt);
      camera.updateProjectionMatrix();
    }
    if (playerRig) playerRig.group.visible = boomCur > 1.35;
  }

  function pushLoot(name: string, rarity: Rarity, quiet = false) {
    loot = [{ id: lootId++, name, rarity }, ...loot].slice(0, 5);
    if (!quiet) audio.pickup();
  }

  function pushFloat(text: string, x: number, y: number, z: number, color: FloatNum["color"]) {
    tmpV.set(x, y, z).project(camera);
    if (tmpV.z > 1) return;
    floaters.push({
      id: floatId++,
      text,
      x: (tmpV.x * 0.5 + 0.5) * 100 + (Math.random() - 0.5) * 3,
      y: (-tmpV.y * 0.5 + 0.5) * 100,
      color,
      life: 0.85,
    });
    if (floaters.length > 16) floaters.shift();
  }

  function rumble(ms: number, strong = 0.5) {
    const pads = navigator.getGamepads?.() ?? [];
    const p = pads[0] as (Gamepad & { vibrationActuator?: { playEffect: (t: string, o: object) => void } }) | null;
    void p?.vibrationActuator?.playEffect("dual-rumble", { duration: ms, strongMagnitude: strong, weakMagnitude: strong * 0.6 });
  }

  function spawnRift(x: number, z: number, big = false) {
    const mesh = createSpawnRift(mat);
    mesh.position.set(x, 0.05, z);
    if (big) mesh.scale.setScalar(2.4);
    scene.add(mesh);
    rifts.push({ mesh, life: 1.0 });
    audio.spawn();
    glow.burst(x, 0.6, z, big ? 40 : 18, 0x22d3ee, 3.6, 0.6, 0.07, 2);
    smoke.puff(x, 0.4, z, 0x0a2a2c, 1.2, 1.2, 0.6, 1.2);
  }

  function spawnEnemy(kind: EnemyKind, x: number, z: number, pack: string) {
    const st = enemyStats(kind);
    const rig = createShade(kind, mat);
    rig.group.position.set(x, 0, z);
    rig.group.scale.setScalar(0.01);
    scene.add(rig.group);
    enemies.push({
      id: enemyId++,
      kind,
      pack,
      x,
      y: 0,
      z,
      hp: st.hp,
      max: st.hp,
      yaw: Math.atan2(px - x, pz - z),
      attackCd: 0.7 + Math.random() * 0.8,
      alive: true,
      dying: 0,
      dyingMax: 1,
      flash: 0,
      rig,
      radius: st.radius,
      speed: st.speed * (0.92 + Math.random() * 0.16),
      dmg: st.dmg,
      state: "chase",
      stateT: 0,
      stateDur: 1,
      mode: 0,
      hitDone: false,
      kbX: 0,
      kbZ: 0,
      summoned: 0,
      side: Math.random() < 0.5 ? -1 : 1,
      sideT: 1 + Math.random() * 2,
      stuck: 0,
      stuckT: 0,
      aim: 0,
      chargeCd: 3 + Math.random() * 3,
      move: 0,
      spawnT: 0.45,
    });
    if (kind === "harbinger") bossAlive = true;
    spawnRift(x, z, kind === "harbinger");
  }

  function rollRarity(boost: number): Rarity {
    const r = Math.random() - boost;
    return r < 0.04 ? "legendary" : r < 0.17 ? "rare" : r < 0.45 ? "magic" : "common";
  }

  function dropAt(x: number, z: number, kind: Drop["kind"], rarity: Rarity, weapon?: Weapon, amount = 0) {
    const mesh = createDrop(kind, rarity, mat, weapon ? createGun(weapon.id, mat).group : undefined);
    const a = Math.random() * Math.PI * 2;
    const d = 0.3 + Math.random() * 0.7;
    const c = collidePlayer(level.boxes, x + Math.cos(a) * d, 0, z + Math.sin(a) * d, 0.3, 1);
    mesh.position.set(c.x, 0.8, c.z);
    scene.add(mesh);
    drops.push({ mesh, x: c.x, y: 0.8, z: c.z, vy: 3.5, kind, weapon, amount, rarity, age: 0 });
  }

  function rollDrop(x: number, z: number, kind: EnemyKind) {
    if (kind === "harbinger") {
      const ids: WeaponId[] = ["ar", "shotgun", "smg"];
      dropAt(x, z, "weapon", "legendary", rollWeapon(ids[Math.floor(Math.random() * 3)], "legendary"));
      for (let i = 0; i < 4; i++) dropAt(x, z, "gold", "common", undefined, 80 + Math.floor(Math.random() * 80));
      return;
    }
    const brute = kind === "brute";
    if (!brute && Math.random() > 0.5) return;
    const hurtBias = hp < maxHp * 0.5 ? 0.18 : 0;
    const lowAmmo = weapons.some((w) => w.reserve < BASE[w.id].reserve * 0.3) ? 0.15 : 0;
    const r = Math.random();
    if (r < (brute ? 0.4 : 0.13)) {
      const ids: WeaponId[] = ["ar", "shotgun", "smg"];
      const rar = rollRarity(brute ? 0.12 : 0);
      dropAt(x, z, "weapon", rar === "common" ? "magic" : rar, rollWeapon(ids[Math.floor(Math.random() * 3)], rar === "common" ? "magic" : rar));
    } else if (r < 0.3 + hurtBias) dropAt(x, z, "health", "magic");
    else if (r < 0.62 + hurtBias + lowAmmo) dropAt(x, z, "ammo", "common");
    else dropAt(x, z, "gold", "common", undefined, 30 + Math.floor(Math.random() * 60));
    if (brute) dropAt(x, z, "gold", "common", undefined, 60 + Math.floor(Math.random() * 60));
  }

  function showBanner(text: string, sub: string) {
    banner = { text, sub, t: 3 };
  }

  function killEnemy(e: Enemy) {
    if (e.dying > 0 || !e.alive) return;
    e.alive = false;
    e.hp = 0;
    e.dyingMax = e.dying = e.kind === "harbinger" ? 2.2 : e.kind === "brute" ? 0.9 : 0.6;
    kills++;
    comboT = 3;
    combo++;
    const xpGain = (e.kind === "harbinger" ? 900 : e.kind === "brute" ? 130 : e.kind === "stalker" ? 55 : 40) * (1 + Math.min(combo, 10) * 0.06);
    xp += xpGain;
    while (xp >= pLevel * 220) {
      xp -= pLevel * 220;
      pLevel++;
      maxHp += 14;
      hp = Math.min(maxHp, hp + 40);
      maxShield += 6;
      pushLoot(`Operator rank ${pLevel} · +damage`, "rare", true);
      audio.levelUp();
      glow.burst(px, py + 1.2, pz, 30, 0xffb060, 4, 0.7, 0.06, 2);
      waves.emit(px, 0.06, pz, 3, 0xff8a3a, 0.5);
    }
    gold += 10 + Math.floor(Math.random() * 20);
    audio.kill();
    freeze = Math.max(freeze, e.kind === "harbinger" ? 0.16 : e.kind === "brute" ? 0.07 : 0.035);
    trauma = Math.min(1, trauma + (e.kind === "harbinger" ? 0.7 : 0.14));
    const cy = e.y + e.rig.height * 0.55;
    glow.burst(e.x, cy, e.z, e.kind === "harbinger" ? 90 : 26, 0x2dd4bf, 6, 0.8, 0.07, -3, true);
    glow.burst(e.x, cy, e.z, 12, 0xc8fff8, 3.2, 0.4, 0.05, -1);
    for (let i = 0; i < (e.kind === "husk" ? 3 : 6); i++) smoke.puff(e.x, cy - 0.3, e.z, 0x05080a, 0.8, 1.3, 0.8, 1.6);
    decals.stamp(e.x, e.z, e.radius * 2.2, 26);
    pushFloat(combo > 1 ? `${combo}× KILL` : "KILL", e.x, e.y + e.rig.height + 0.3, e.z, "void");
    rollDrop(e.x, e.z, e.kind);
    if (e.kind === "harbinger") {
      bossAlive = false;
      for (const o of enemies) if (o.alive) killEnemy(o);
      phase = "victory";
      objective = "Harbinger down — Void Gate sealed";
      hint = "Ashfall Gate is yours";
      waves.emit(e.x, 0.1, e.z, 16, 0x22d3ee, 1.2);
      blastLight.color.setHex(0x22d3ee);
      blastLight.position.set(e.x, 3, e.z);
      blastLight.intensity = 260;
      document.exitPointerLock?.();
      finishRun(true);
    }
  }

  function damageEnemy(e: Enemy, dmg: number, hx: number, hz: number, hy: number, crit = false, bullet = false) {
    if (!e.alive) return;
    e.hp -= dmg;
    e.flash = 0.12;
    const kb = e.kind === "harbinger" ? 0.15 : e.kind === "brute" ? 0.8 : 2.6;
    e.kbX += hx * kb * Math.min(2, dmg / 25);
    e.kbZ += hz * kb * Math.min(2, dmg / 25);
    damageDealt += dmg;
    if (bullet) hits++;
    hitMarker = 0.16;
    hitCrit = crit || e.hp <= 0;
    if (crit) audio.crit();
    else audio.hit();
    glow.spray(e.x - hx * e.radius, hy, e.z - hz * e.radius, -hx, 0.25, -hz, crit ? 10 : 5, crit ? 0xc8fff8 : 0x5eead4, 5, 0.3, 0.035, true);
    pushFloat(`${Math.round(dmg)}`, e.x, hy + 0.4, e.z, crit ? "crit" : e.hp <= 0 ? "legendary" : "void");
    if (e.hp <= 0) killEnemy(e);
  }

  function hurtPlayer(dmg: number, sx?: number, sz?: number, quiet = false) {
    if (invuln > 0 || phase !== "playing" || god) return;
    let rest = dmg;
    if (shield > 0) {
      const s = Math.min(shield, rest);
      shield -= s;
      rest -= s;
      if (shield <= 0) {
        audio.shieldBreak();
        glow.burst(px, py + 1.2, pz, 24, 0x38bdf8, 4, 0.4, 0.05, -2);
      }
    }
    if (rest > 0) hp -= rest;
    shieldCd = 4;
    if (sx !== undefined && sz !== undefined) {
      const f = forward();
      const r = rightV();
      const dx = sx - px;
      const dz = sz - pz;
      hitAngle = Math.atan2(dx * r.x + dz * r.z, dx * f.x + dz * f.z);
      hitDir = 1;
    }
    if (!quiet) {
      hitFlash = 0.4;
      trauma = Math.min(1, trauma + 0.2 + Math.min(0.4, dmg / 60));
      audio.hurt();
      rumble(90, 0.7);
    } else hitFlash = Math.max(hitFlash, 0.2);
    combo = 0;
    if (hp <= 0) {
      hp = 0;
      phase = "dead";
      deadT = 0;
      hint = "Deploy again";
      document.exitPointerLock?.();
      finishRun(false);
    }
  }

  function finishRun(won: boolean) {
    if (recorded) return;
    recorded = true;
    save = recordRun(save, kills, missionTime, gold, won);
  }

  function muzzleWorld(out: THREE.Vector3) {
    const g = playerRig.gun;
    if (!g) return out.set(px, py + 1.4, pz);
    playerRig.group.updateWorldMatrix(true, true);
    return g.group.localToWorld(out.copy(g.muzzle));
  }

  function explode(x: number, y: number, z: number, dmg: number, r: number, hurtsPlayer = true) {
    trauma = Math.min(1, trauma + Math.max(0.15, 0.8 - Math.hypot(px - x, pz - z) * 0.03));
    freeze = Math.max(freeze, 0.05);
    audio.explode();
    rumble(160, 0.9);
    glow.burst(x, y + 0.3, z, 46, 0xff7a1a, 9, 0.6, 0.11, -5, true);
    glow.burst(x, y + 0.3, z, 22, 0xffe2b0, 5, 0.35, 0.16, -1);
    for (let i = 0; i < 10; i++) smoke.puff(x, y + 0.4 + Math.random(), z, i % 2 ? 0x16120f : 0x2a211b, 1.3 + Math.random(), 2.4, 1.6, 2.6);
    decals.stamp(x, z, r * 0.6);
    waves.emit(x, 0.08, z, r * 1.2, 0xffa050, 0.4);
    blastLight.color.setHex(0xff8a3a);
    blastLight.position.set(x, y + 1, z);
    blastLight.intensity = 320;
    for (const e of enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d < r + e.radius) damageEnemy(e, dmg * (1 - (d / (r + e.radius)) * 0.75), (e.x - x) / (d || 1), (e.z - z) / (d || 1), e.y + 1.1);
    }
    for (const b of barrels) {
      if (b.alive && b.fuse < 0 && Math.hypot(b.x - x, b.z - z) < r) b.fuse = 0.12 + Math.random() * 0.14;
    }
    const pd = Math.hypot(px - x, pz - z);
    if (hurtsPlayer && pd < r * 0.7) {
      hurtPlayer(36 * (1 - pd / r), x, z);
      pushX += ((px - x) / (pd || 1)) * 7;
      pushZ += ((pz - z) / (pd || 1)) * 7;
    }
  }

  function blowBarrel(b: ExBarrel) {
    if (!b.alive) return;
    b.alive = false;
    b.mesh.visible = false;
    const i = level.boxes.indexOf(b.box);
    if (i >= 0) level.boxes.splice(i, 1);
    explode(b.x, 0.5, b.z, 150, 4.6);
  }

  function fireWeapon() {
    const w = currentWeapon();
    if (reloadT > 0 || swapT > 0 || dodgeT > 0) return;
    if (w.ammo <= 0) {
      if (emptyCd <= 0) {
        audio.empty();
        emptyCd = 0.25;
      }
      startReload();
      return;
    }
    if (fireCd > 0) return;
    const od = overdriveT > 0;
    fireCd = 60 / (w.rpm * (od ? 1.35 : 1));
    w.ammo -= 1;
    shots += 1;
    audio.fire(w.id);
    const sg = w.id === "shotgun";
    trauma = Math.min(1, trauma + (sg ? 0.24 : 0.055));
    recoilP += w.kick * (1 - adsT * 0.35);
    recoilY += (Math.random() - 0.5) * w.kick * 0.7;
    kick = 1;
    muzzleLight.intensity = sg ? 60 : 34;
    rumble(sg ? 70 : 22, sg ? 0.8 : 0.3);

    const mz = muzzleWorld(tmpV3);
    muzzleLight.position.copy(mz);
    flash.show(mz, viewDir, sg ? 0.75 : 0.42);
    smoke.puff(mz.x, mz.y, mz.z, 0x6a625c, 0.16, 0.5, 0.5, 0.5);
    if (playerRig.gun) {
      const ej = playerRig.gun.group.localToWorld(tmpV.copy(playerRig.gun.eject));
      const r = rightV();
      shells.eject(ej, r.x * (2 + Math.random()) + velX, 2.4 + Math.random() * 1.2, r.z * (2 + Math.random()) + velZ, sg);
    }

    // hitscan from the lens, but starting level with the operator so nearby cover behind us is ignored
    const skip = Math.max(0, tmpV.set(px, py + 1.5, pz).sub(camera.position).dot(viewDir));
    const ox = camera.position.x + viewDir.x * skip;
    const oy = camera.position.y + viewDir.y * skip;
    const oz = camera.position.z + viewDir.z * skip;
    const moving = Math.min(1, Math.hypot(velX, velZ) / SPRINT);
    const spread = w.spread * (1 + bloom * 1.6 + moving * 0.9) * (1 - adsT * 0.6);
    bloom = Math.min(1, bloom + (sg ? 0.5 : 0.11));
    const dmgMul = (od ? 1.3 : 1) * (1 + (pLevel - 1) * 0.05);
    let anyHit = false;
    for (let p = 0; p < w.pellets; p++) {
      const d = tmpV2.copy(viewDir);
      d.x += (Math.random() + Math.random() - 1) * spread;
      d.y += (Math.random() + Math.random() - 1) * spread * 0.7;
      d.z += (Math.random() + Math.random() - 1) * spread;
      d.normalize();
      const wh = rayWorldHit(level.boxes, ox, oy, oz, d.x, d.y, d.z, w.range);
      let bestT = wh ? wh.t : w.range;
      let hit: Enemy | null = null;
      let hitY = 0;
      for (const e of enemies) {
        if (!e.alive || e.spawnT > 0.2) continue;
        const h = rayPillar(ox, oy, oz, d.x, d.y, d.z, e.x, e.z, e.radius + 0.08, e.y + 0.05, e.y + e.rig.height, bestT);
        if (h) {
          bestT = h.t;
          hit = e;
          hitY = h.y;
        }
      }
      const ex = ox + d.x * bestT;
      const ey = oy + d.y * bestT;
      const ez = oz + d.z * bestT;
      if (hit) {
        const crit = hitY > hit.y + hit.rig.headY;
        const fall = sg ? Math.max(0.35, 1 - bestT / w.range) : 1;
        damageEnemy(hit, w.dmg * dmgMul * fall * (crit ? w.crit : 1) * (0.9 + Math.random() * 0.2), d.x, d.z, hitY, crit, !anyHit);
        anyHit = true;
      } else if (wh) {
        if (wh.box.deco === "barrel") {
          const b = barrels[wh.box.id ?? -1];
          if (b) {
            b.hp -= w.dmg;
            glow.spray(ex, ey, ez, wh.nx, 0.4, wh.nz, 6, 0xffc070, 4, 0.25, 0.03, true);
            if (b.hp <= 0) blowBarrel(b);
          }
        } else {
          tmpV.set(wh.nx, wh.ny, wh.nz);
          decals.hole(tmpV3.set(ex, ey, ez), tmpV);
          glow.spray(ex, ey, ez, wh.nx, wh.ny + 0.3, wh.nz, 5, 0xffc880, 5, 0.22, 0.025, true);
          smoke.puff(ex + wh.nx * 0.1, ey, ez + wh.nz * 0.1, 0x7a7068, 0.22, 0.7, 0.4, 0.8);
          if (p === 0) audio.ricochet();
        }
      } else if (ey < 0.02 && d.y < 0) {
        // street
        const t = -oy / d.y;
        const gx = ox + d.x * t;
        const gz = oz + d.z * t;
        decals.hole(tmpV3.set(gx, 0, gz), tmpV.set(0, 1, 0));
        smoke.puff(gx, 0.1, gz, 0x7a7068, 0.24, 0.8, 0.9, 0.7);
        glow.spray(gx, 0.05, gz, 0, 1, 0, 3, 0xffc880, 3, 0.2, 0.025, true);
      }
      muzzleWorld(tmpV3);
      tracers.fire(tmpV3, tmpV.set(ex, Math.max(0.02, ey), ez), od ? 0xff9a4a : 0xffd9a0, sg ? 0.008 : 0.012, 0.06);
    }
    if (w.ammo <= 0) startReload();
  }

  function startReload() {
    const w = currentWeapon();
    if (reloadT > 0 || w.ammo >= w.mag || w.reserve <= 0) return;
    reloadDur = reloadT = w.reload * (overdriveT > 0 ? 0.7 : 1);
    audio.reload();
  }

  function finishReload() {
    const w = currentWeapon();
    const take = Math.min(w.mag - w.ammo, w.reserve);
    w.ammo += take;
    w.reserve -= take;
    reloadT = 0;
    audio.reloadDone();
  }

  function selectWeapon(i: number) {
    if (i === weaponIdx || i < 0 || i >= weapons.length || phase !== "playing") return;
    weaponIdx = i;
    reloadT = 0;
    swapT = 0.3;
    fireCd = Math.max(fireCd, 0.3);
    bloom = 0;
    swapGunMesh();
    audio.swap();
  }

  function swapGunMesh() {
    if (!playerRig) return;
    setPlayerGun(playerRig, createGun(currentWeapon().id, mat));
  }

  function throwFrag() {
    if (skillCd.frag > 0 || phase !== "playing") return;
    skillCd.frag = 8;
    audio.throwFrag();
    const mesh = createGrenade(mat);
    const r = rightV();
    const sx = px - r.x * 0.3 + viewDir.x * 0.5;
    const sy = py + 1.55;
    const sz = pz - r.z * 0.3 + viewDir.z * 0.5;
    mesh.position.set(sx, sy, sz);
    scene.add(mesh);
    projs.push({ kind: "frag", mesh, x: sx, y: sy, z: sz, vx: viewDir.x * 17 + velX * 0.5, vy: viewDir.y * 17 + 5.5, vz: viewDir.z * 17 + velZ * 0.5, life: 1.5, dmg: 170, r: 5.6 });
  }

  function overdrive() {
    if (skillCd.overdrive > 0 || phase !== "playing") return;
    skillCd.overdrive = 18;
    overdriveT = 6;
    audio.overdrive();
    glow.burst(px, py + 1.2, pz, 36, 0xff6a12, 4.5, 0.6, 0.06, 1);
    waves.emit(px, 0.06, pz, 3.4, 0xff6a12, 0.4);
    if (reloadT > 0) finishReload();
  }

  function cleave() {
    if (skillCd.cleave > 0 || phase !== "playing" || dodgeT > 0) return;
    skillCd.cleave = 7;
    audio.cleave();
    invuln = Math.max(invuln, 0.35);
    const f = forward();
    pushX += f.x * 12;
    pushZ += f.z * 12;
    slashT = 0.26;
    kick = 1;
    slashMesh.visible = true;
    slashMesh.position.set(px, py + 1.15, pz);
    slashMesh.rotation.set(0, Math.atan2(f.x, f.z) - Math.PI / 2, 0.18);
    glow.spray(px + f.x * 1.4, py + 1.2, pz + f.z * 1.4, f.x, 0.1, f.z, 26, 0xff8a2a, 7, 0.3, 0.04, true);
    trauma = Math.min(1, trauma + 0.3);
    let n = 0;
    for (const e of enemies) {
      if (!e.alive) continue;
      const dx = e.x - px;
      const dz = e.z - pz;
      const dist = Math.hypot(dx, dz);
      if (dist < 3.6 + e.radius && dx * f.x + dz * f.z > -0.4) {
        damageEnemy(e, 120 * (1 + (pLevel - 1) * 0.05), f.x, f.z, e.y + 1.2);
        e.kbX += f.x * 6;
        e.kbZ += f.z * 6;
        n++;
      }
    }
    if (n) shield = Math.min(maxShield, shield + 14 * n);
  }

  function pollPad() {
    const pads = navigator.getGamepads?.() ?? [];
    const p = pads[0];
    if (!p) return { mx: 0, my: 0, lx: 0, ly: 0, fire: false, ads: false, sprint: false };
    const l = radialDeadzone(p.axes[0] || 0, p.axes[1] || 0);
    const r = radialDeadzone(p.axes[2] || 0, p.axes[3] || 0);
    return {
      mx: l.x,
      my: -l.y,
      lx: r.x,
      ly: r.y,
      fire: (p.buttons[7]?.value ?? 0) > 0.4,
      ads: (p.buttons[6]?.value ?? 0) > 0.4,
      sprint: Boolean(p.buttons[10]?.pressed || p.buttons[4]?.pressed),
    };
  }

  function inputMove() {
    const k = keySet();
    let x = touch.mx;
    let y = touch.my;
    if (k.has("KeyW") || k.has("ArrowUp")) y += 1;
    if (k.has("KeyS") || k.has("ArrowDown")) y -= 1;
    if (k.has("KeyA") || k.has("ArrowLeft")) x -= 1;
    if (k.has("KeyD") || k.has("ArrowRight")) x += 1;
    const pad = pollPad();
    x += pad.mx;
    y += pad.my;
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    return { x, y };
  }

  function maybeSpawn() {
    for (const s of level.spawners) {
      if (spawned.has(s.id)) continue;
      if (pz > s.zTrigger) continue;
      spawned.add(s.id);
      objective = s.message;
      hint = s.id === "gate" ? "Break line of sight from the beam · dodge the nova" : "Clear the pack to drop the barrier";
      if (s.id === "gate") showBanner("VOID HARBINGER", "Kill it. Seal the gate.");
      for (const e of s.enemies) spawnEnemy(e.kind, e.x, e.z, s.id);
    }
    // sector barriers fall once their pack is gone
    for (const g of gates) {
      if (g.open) continue;
      if (spawned.has(g.def.after) && !enemies.some((e) => e.alive && e.pack === g.def.after)) {
        g.open = true;
        audio.sectorClear();
        showBanner("SECTOR CLEAR", "Barrier down — push forward");
        objective = "Advance to the Void Gate";
        hint = "Grab the drops, then push";
        shield = maxShield;
        for (let i = 0; i < 40; i++) {
          glow.spawn(g.def.x0 + Math.random() * (g.def.x1 - g.def.x0), Math.random() * 4.5, g.def.z, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, 0.9, 0.06, 0x2dd4bf, 1, 1);
        }
      }
    }
  }

  function moveEnemy(e: Enemy, dx: number, dz: number, speed: number, dt: number, floats = false) {
    let mx = dx;
    let mz = dz;
    if (e.stuckT > 0) {
      mx = dx * 0.25 - dz * e.side;
      mz = dz * 0.25 + dx * e.side;
      const m = Math.hypot(mx, mz) || 1;
      mx /= m;
      mz /= m;
    }
    const ox = e.x;
    const oz = e.z;
    e.x += mx * speed * dt;
    e.z += mz * speed * dt;
    collideEnemy(e, floats);
    const moved = Math.hypot(e.x - ox, e.z - oz);
    if (moved < speed * dt * 0.4) e.stuck += dt;
    else e.stuck = Math.max(0, e.stuck - dt * 2);
    if (e.stuck > 0.3 && e.stuckT <= 0) {
      e.stuckT = 0.8 + Math.random() * 0.5;
      e.side = Math.random() < 0.5 ? -1 : 1;
      e.stuck = 0;
    }
    e.move = THREE.MathUtils.damp(e.move, 1, 8, dt);
  }

  function collideEnemy(e: Enemy, floats = false) {
    for (const b of level.boxes) {
      if (floats && b.maxy - b.miny < 3) continue;
      if (b.miny > 2) continue;
      const hit = resolveCircleAabb(e.x, e.z, e.radius, b);
      if (hit) {
        e.x = hit.x;
        e.z = hit.z;
      }
    }
    // closed barriers pen the pack in
    for (const g of gates) {
      if (g.open) continue;
      if (e.z < g.def.z + e.radius && e.z > g.def.z - 2) e.z = g.def.z + e.radius;
    }
  }

  function setState(e: Enemy, s: Enemy["state"], dur: number, mode = e.mode) {
    e.state = s;
    e.stateT = e.stateDur = dur;
    e.mode = mode;
    e.hitDone = false;
  }

  function fireBolt(x: number, y: number, z: number, tx: number, ty: number, tz: number, speed: number, dmg: number) {
    const mesh = createBolt();
    mesh.position.set(x, y, z);
    scene.add(mesh);
    const dx = tx - x;
    const dy = ty - y;
    const dz = tz - z;
    const m = Math.hypot(dx, dy, dz) || 1;
    mesh.lookAt(tx, ty, tz);
    projs.push({ kind: "bolt", mesh, x, y, z, vx: (dx / m) * speed, vy: (dy / m) * speed, vz: (dz / m) * speed, life: 2.2, dmg, r: 0.55 });
    audio.bolt();
  }

  function updateEnemies(dt: number, frozen: boolean) {
    beam.visible = false;
    let nearby = 0;
    const now = performance.now() * 0.001;
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (e.dying > 0) {
        e.dying -= dt;
        const k = 1 - Math.max(0, e.dying) / e.dyingMax;
        animateShade(e.rig, { dt, t: now, move: 0, dist: 99, state: "chase", frac: 0, mode: 0, dying: k, seed: e.id });
        e.rig.group.position.y = e.y + (e.kind === "harbinger" ? -k * 1.2 : 0);
        e.rig.skin.emissiveIntensity = 2.2 + k * 14;
        e.rig.glow.emissiveIntensity = 4 + k * 12;
        if (Math.random() < 0.6) glow.spawn(e.x + (Math.random() - 0.5) * e.radius * 2, e.y + Math.random() * e.rig.height * (1 - k * 0.7), e.z + (Math.random() - 0.5) * e.radius * 2, (Math.random() - 0.5) * 2, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 2, 0.7, 0.05, 0x5eead4, 1, 1.5);
        if (e.kind === "harbinger" && Math.random() < 0.25) {
          waves.emit(e.x, 0.1 + Math.random() * 3, e.z, 3 + Math.random() * 5, 0x22d3ee, 0.5);
          trauma = Math.min(1, trauma + 0.08);
        }
        if (e.dying <= 0) {
          scene.remove(e.rig.group);
          disposeShade(e.rig);
          enemies.splice(i, 1);
        }
        continue;
      }
      if (!e.alive) continue;
      const st = e.kind;
      const dx = px - e.x;
      const dz = pz - e.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const nx = dx / dist;
      const nz = dz / dist;
      const rig = e.rig;

      if (e.spawnT > 0) {
        // clawing out of the rift
        e.spawnT -= dt;
        const k = 1 - Math.max(0, e.spawnT) / 0.45;
        rig.group.scale.setScalar(Math.max(0.01, k));
        rig.group.position.set(e.x, e.y - (1 - k) * 0.6, e.z);
        rig.group.rotation.y = e.yaw;
        animateShade(rig, { dt, t: now, move: 0, dist, state: "chase", frac: 0, mode: 0, dying: -1, seed: e.id });
        continue;
      }
      rig.group.scale.setScalar(1);

      if (!frozen) {
        nearby++;
        e.attackCd -= dt;
        e.chargeCd -= dt;
        e.stuckT -= dt;
        e.sideT -= dt;
        if (e.sideT <= 0) {
          e.side = -e.side;
          e.sideT = 1.6 + Math.random() * 2.4;
        }
        e.flash = Math.max(0, e.flash - dt);
        e.kbX *= Math.pow(0.02, dt);
        e.kbZ *= Math.pow(0.02, dt);
        if (Math.abs(e.kbX) + Math.abs(e.kbZ) > 0.05) {
          e.x += e.kbX * dt;
          e.z += e.kbZ * dt;
          collideEnemy(e, st === "harbinger");
        }
        e.move = THREE.MathUtils.damp(e.move, 0, 6, dt);
        let turn = 9;
        const wantYaw = Math.atan2(dx, dz);

        if (st === "husk") {
          if (e.state === "chase") {
            // fan out so the pack wraps the player instead of queueing
            const flank = dist > 2.5 ? e.side * Math.min(0.55, dist * 0.07) : 0;
            const c = Math.cos(flank);
            const s = Math.sin(flank);
            moveEnemy(e, nx * c - nz * s, nz * c + nx * s, e.speed, dt);
            if (dist < 3.4 && e.attackCd <= 0) {
              setState(e, "windup", 0.34);
              audio.growl();
            }
          } else if (e.state === "windup") {
            e.stateT -= dt;
            if (e.stateT <= 0) {
              setState(e, "attack", 0.32);
              e.kbX = nx * 12;
              e.kbZ = nz * 12;
            }
          } else {
            e.stateT -= dt;
            turn = 2;
            if (!e.hitDone && dist < e.radius + 1.0) {
              e.hitDone = true;
              hurtPlayer(e.dmg, e.x, e.z);
              pushX += nx * 3;
              pushZ += nz * 3;
            }
            if (e.stateT <= 0) {
              setState(e, "chase", 0);
              e.attackCd = 0.9 + Math.random() * 0.5;
            }
          }
        } else if (st === "stalker") {
          const los = rayWorld(level.boxes, e.x, 1.5, e.z, nx, 0, nz, dist, (b) => b.maxy > 1.5 && b.deco !== "barrel") === null;
          if (e.state === "chase") {
            const want = 11;
            let fwd = dist > want + 2 ? 1 : dist < 6.5 ? -0.9 : 0;
            if (!los) fwd = 1;
            const str = los ? e.side * 0.75 : e.side * 0.35;
            const mx = nx * fwd - nz * str;
            const mz = nz * fwd + nx * str;
            const mm = Math.hypot(mx, mz) || 1;
            moveEnemy(e, mx / mm, mz / mm, e.speed * (fwd < 0 ? 0.8 : 1), dt);
            if (los && dist < 22 && e.attackCd <= 0) {
              setState(e, "windup", 0.62);
              audio.charge();
            }
          } else if (e.state === "windup") {
            e.stateT -= dt;
            const k = 1 - e.stateT / e.stateDur;
            rig.glow.emissiveIntensity = 4 + k * 18;
            // sighting line: the tell to move
            tracers.fire(tmpV.set(e.x + nx * 0.6, 1.55, e.z + nz * 0.6), tmpV2.set(px, py + 1.2, pz), 0x2dd4bf, 0.004 + k * 0.006, 0.03);
            if (e.stateT <= 0) {
              const lead = dist / 26;
              fireBolt(e.x + nx * 0.7, 1.55, e.z + nz * 0.7, px + velX * lead * 0.7, py + 1.15, pz + velZ * lead * 0.7, 26, e.dmg);
              glow.burst(e.x + nx * 0.8, 1.55, e.z + nz * 0.8, 10, 0x5eead4, 3, 0.25, 0.05, 0);
              setState(e, "attack", 0.3);
            }
          } else {
            e.stateT -= dt;
            if (e.stateT <= 0) {
              setState(e, "chase", 0);
              e.attackCd = 1.5 + Math.random() * 0.9;
            }
          }
        } else if (st === "brute") {
          if (e.state === "chase") {
            moveEnemy(e, nx, nz, e.speed, dt);
            if (dist < 3.1 && e.attackCd <= 0) {
              setState(e, "windup", 0.62, 0);
              audio.growl(true);
            } else if (dist > 6.5 && dist < 16 && e.chargeCd <= 0 && rayWorld(level.boxes, e.x, 1, e.z, nx, 0, nz, dist) === null) {
              setState(e, "windup", 0.7, 1);
              e.aim = wantYaw;
              audio.growl(true);
            }
          } else if (e.state === "windup") {
            e.stateT -= dt;
            if (e.mode === 1) {
              turn = 3;
              e.aim = e.yaw;
              if (Math.random() < 0.5) smoke.puff(e.x, 0.2, e.z, 0x4a4038, 0.5, 0.8, 0.5, 1.4);
            }
            if (e.stateT <= 0) {
              if (e.mode === 0) {
                setState(e, "attack", 0.4, 0);
                const sx = e.x + Math.sin(e.yaw) * 1.5;
                const sz = e.z + Math.cos(e.yaw) * 1.5;
                glow.burst(sx, 0.2, sz, 30, 0x2dd4bf, 6, 0.4, 0.07, 3, true);
                for (let j = 0; j < 8; j++) smoke.puff(sx, 0.2, sz, 0x4a4038, 0.9, 1.2, 0.8, 3.4);
                decals.stamp(sx, sz, 2.6);
                waves.emit(sx, 0.07, sz, 4.2, 0x2dd4bf, 0.35);
                audio.slam();
                trauma = Math.min(1, trauma + Math.max(0, 0.5 - dist * 0.03));
                if (Math.hypot(px - sx, pz - sz) < 3.3 && grounded) {
                  hurtPlayer(e.dmg, e.x, e.z);
                  pushX += nx * 9;
                  pushZ += nz * 9;
                }
              } else {
                setState(e, "attack", 1.15, 1);
              }
            }
          } else {
            e.stateT -= dt;
            if (e.mode === 1) {
              // bull rush along the committed heading
              turn = 0;
              const cxs = Math.sin(e.aim);
              const czs = Math.cos(e.aim);
              const ox = e.x;
              const oz = e.z;
              e.x += cxs * 12.5 * dt;
              e.z += czs * 12.5 * dt;
              collideEnemy(e);
              e.move = 1;
              if (Math.random() < 0.7) smoke.puff(e.x, 0.15, e.z, 0x4a4038, 0.7, 0.9, 0.4, 1.6);
              if (Math.hypot(e.x - ox, e.z - oz) < 12.5 * dt * 0.5) {
                // hit a wall
                e.stateT = 0;
                trauma = Math.min(1, trauma + 0.25);
                audio.slam();
                smoke.puff(e.x, 1, e.z, 0x6a6058, 1.4, 1.4, 1, 3);
              }
              if (!e.hitDone && dist < e.radius + 0.9) {
                e.hitDone = true;
                hurtPlayer(e.dmg * 0.9, e.x, e.z);
                pushX += cxs * 13;
                pushZ += czs * 13;
              }
            }
            if (e.stateT <= 0) {
              e.attackCd = e.mode === 1 ? 1.2 : 1.5;
              if (e.mode === 1) e.chargeCd = 6 + Math.random() * 3;
              setState(e, "chase", 0);
            }
          }
        } else {
          // --- Harbinger ---
          const rage = e.hp < e.max * 0.3 ? 2 : e.hp < e.max * 0.6 ? 1 : 0;
          const coreY = e.y + 3.2;
          if (e.hp < e.max * 0.66 && e.summoned < 1) {
            e.summoned = 1;
            showBanner("THE GATE ANSWERS", "Reinforcements inbound");
            spawnEnemy("husk", e.x + 4, e.z + 2, "gate");
            spawnEnemy("husk", e.x - 4, e.z + 2, "gate");
            spawnEnemy("stalker", e.x, e.z + 4.5, "gate");
          }
          if (e.hp < e.max * 0.33 && e.summoned < 2) {
            e.summoned = 2;
            showBanner("HARBINGER ENRAGED", "Finish it");
            spawnEnemy("stalker", e.x + 5, e.z + 1, "gate");
            spawnEnemy("stalker", e.x - 5, e.z + 1, "gate");
            spawnEnemy("brute", e.x, e.z + 5, "gate");
          }
          e.y = 0.5 + Math.sin(now * 1.3 + e.id) * 0.22;
          if (e.state === "chase") {
            const want = 9;
            const fwd = dist > want + 1.5 ? 1 : dist < want - 3 ? -0.5 : 0;
            const mx = nx * fwd - nz * e.side * 0.55;
            const mz = nz * fwd + nx * e.side * 0.55;
            const mm = Math.hypot(mx, mz) || 1;
            moveEnemy(e, mx / mm, mz / mm, e.speed * (1 + rage * 0.2), dt, true);
            if (e.attackCd <= 0 && dist < 34) {
              if (dist < 5.5) setState(e, "windup", 0.95, 2);
              else if (e.mode !== 0) setState(e, "windup", 1.15 - rage * 0.15, 0);
              else setState(e, "windup", 0.7, 1);
              e.aim = wantYaw;
              audio.charge(true);
            }
          } else if (e.state === "windup") {
            e.stateT -= dt;
            const k = 1 - e.stateT / e.stateDur;
            if (e.mode === 0) {
              e.aim += clamp(angDelta(e.aim, wantYaw), -4 * dt, 4 * dt);
              drawBeam(e, coreY, dist, 0.03 + k * 0.03, 0.35, false, dt);
            } else if (e.mode === 2) {
              if (Math.random() < 0.8) {
                const a = Math.random() * Math.PI * 2;
                glow.spawn(e.x + Math.cos(a) * 7, 0.3, e.z + Math.sin(a) * 7, -Math.cos(a) * 9, 3, -Math.sin(a) * 9, 0.6, 0.06, 0x22d3ee, 0.5, 0);
              }
            }
            if (e.stateT <= 0) {
              if (e.mode === 0) {
                setState(e, "attack", 1.9 + rage * 0.4, 0);
                audio.beam();
              } else if (e.mode === 1) {
                setState(e, "attack", 0.5 + rage * 0.35, 1);
              } else {
                setState(e, "attack", 0.5, 2);
                waves.emit(e.x, 0.1, e.z, 8.5, 0x22d3ee, 0.55);
                waves.emit(e.x, 0.6, e.z, 7, 0xc8fff8, 0.45);
                glow.burst(e.x, 1, e.z, 60, 0x22d3ee, 12, 0.5, 0.08, 0, true);
                decals.stamp(e.x, e.z, 5);
                audio.slam();
                audio.explode();
                trauma = Math.min(1, trauma + 0.5);
                if (dist < 7.6) {
                  hurtPlayer(e.dmg * 1.15, e.x, e.z);
                  pushX += nx * 12;
                  pushZ += nz * 12;
                }
              }
            }
          } else {
            e.stateT -= dt;
            if (e.mode === 0) {
              turn = 0.9;
              const rate = (0.62 + rage * 0.16) * dt;
              e.aim += clamp(angDelta(e.aim, wantYaw), -rate, rate);
              drawBeam(e, coreY, dist, 0.13, 0.95, true, dt);
            } else if (e.mode === 1) {
              // staggered fan of bolts
              const total = 5 + rage * 2;
              const shot = Math.floor((1 - e.stateT / e.stateDur) * total);
              while (e.summoned >= 0 && (e as Enemy & { volley?: number }).volley !== shot && shot < total) {
                (e as Enemy & { volley?: number }).volley = shot;
                const a = wantYaw + (shot - (total - 1) / 2) * 0.13;
                fireBolt(e.x, coreY, e.z, e.x + Math.sin(a) * dist, py + 1.1, e.z + Math.cos(a) * dist, 21, e.dmg * 0.6);
              }
            }
            if (e.stateT <= 0) {
              (e as Enemy & { volley?: number }).volley = -1;
              const m = e.mode;
              setState(e, "chase", 0, m === 2 ? 1 : m);
              e.attackCd = 1.7 - rage * 0.35;
            }
          }
        }

        e.yaw += clamp(angDelta(e.yaw, wantYaw), -turn * dt, turn * dt);
      }

      rig.group.position.set(e.x, e.y, e.z);
      rig.group.rotation.y = e.yaw;
      const frac = e.state === "chase" ? 0 : 1 - Math.max(0, e.stateT) / (e.stateDur || 1);
      animateShade(rig, { dt, t: now, move: frozen ? 0 : e.move, dist, state: e.state, frac, mode: e.mode, dying: -1, seed: e.id });
      const pulse = 1 + Math.sin(now * 5 + e.id) * 0.15;
      if (!(st === "stalker" && e.state === "windup")) rig.glow.emissiveIntensity = (e.flash > 0 ? 16 : 4) * pulse;
      rig.skin.emissiveIntensity = (e.flash > 0 ? 9 : st === "harbinger" ? 3.4 : 2.2) * pulse;
      rig.skin.emissive.setHex(e.flash > 0 ? 0xc8fff8 : 0x2dd4bf);
    }

    // separation
    for (let i = 0; i < enemies.length; i++) {
      const a = enemies[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < enemies.length; j++) {
        const b = enemies[j];
        if (!b.alive) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz) || 0.001;
        const min = a.radius + b.radius + 0.15;
        if (d < min) {
          const push = (min - d) * 0.5;
          const wa = a.kind === "harbinger" || (a.kind === "brute" && b.kind !== "harbinger") ? 0.15 : 1;
          const wb = b.kind === "harbinger" || (b.kind === "brute" && a.kind !== "harbinger") ? 0.15 : 1;
          a.x -= (dx / d) * push * wa;
          a.z -= (dz / d) * push * wa;
          b.x += (dx / d) * push * wb;
          b.z += (dz / d) * push * wb;
        }
      }
    }
    audio.combat(Math.min(1, nearby / 6 + (bossAlive ? 0.5 : 0)));
  }

  /** Harbinger beam: sweeps the street at chest height; cover and the dodge both beat it. */
  function drawBeam(e: Enemy, coreY: number, dist: number, radius: number, opacity: number, live: boolean, dt: number) {
    const dxh = Math.sin(e.aim);
    const dzh = Math.cos(e.aim);
    const reach = Math.max(3, dist);
    tmpV.set(e.x + dxh * 0.6, coreY, e.z + dzh * 0.6);
    tmpV2.set(e.x + dxh * reach, 1.05, e.z + dzh * reach).sub(tmpV);
    const baseLen = tmpV2.length();
    tmpV2.divideScalar(baseLen);
    let len = baseLen * 1.6;
    const wh = rayWorldHit(level.boxes, tmpV.x, tmpV.y, tmpV.z, tmpV2.x, tmpV2.y, tmpV2.z, len);
    if (wh) len = wh.t;
    // floor
    if (tmpV2.y < 0) len = Math.min(len, (0.05 - tmpV.y) / tmpV2.y);
    const end = tmpV3.copy(tmpV).addScaledVector(tmpV2, len);
    beam.visible = true;
    beam.position.copy(tmpV).lerp(end, 0.5);
    beam.lookAt(end);
    beam.scale.set(radius, radius, len);
    ((beam.userData.core as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = opacity;
    ((beam.userData.outer as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = opacity * 0.35;
    if (!live) return;
    glow.burst(end.x, end.y + 0.1, end.z, 3, 0x5eead4, 5, 0.3, 0.06, 2, true);
    if (Math.random() < 0.4) smoke.puff(end.x, 0.2, end.z, 0x16302e, 0.5, 0.9, 1, 1);
    // closest approach to the operator's torso
    const cx = px - tmpV.x;
    const cy = py + 1.05 - tmpV.y;
    const cz = pz - tmpV.z;
    const t = clamp(cx * tmpV2.x + cy * tmpV2.y + cz * tmpV2.z, 0, len);
    const d = Math.hypot(cx - tmpV2.x * t, cy - tmpV2.y * t, cz - tmpV2.z * t);
    if (d < 0.75) hurtPlayer(46 * dt, e.x, e.z, true);
  }

  function updateProjs(dt: number) {
    for (let i = projs.length - 1; i >= 0; i--) {
      const p = projs[i];
      p.life -= dt;
      const ox = p.x;
      const oy = p.y;
      const oz = p.z;
      if (p.kind === "frag") p.vy -= 19 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const sp = Math.hypot(p.vx, p.vy, p.vz) || 1;
      const wall = rayWorldHit(level.boxes, ox, oy, oz, p.vx / sp, p.vy / sp, p.vz / sp, sp * dt + 0.1);
      if (p.kind === "frag") {
        p.mesh.rotation.x += dt * 9;
        p.mesh.rotation.z += dt * 5;
        let boom = p.life <= 0;
        if (wall) {
          // bounce off whatever face we struck
          p.x = wall.x + wall.nx * 0.12;
          p.y = wall.y + wall.ny * 0.12;
          p.z = wall.z + wall.nz * 0.12;
          const dot = p.vx * wall.nx + p.vy * wall.ny + p.vz * wall.nz;
          p.vx = (p.vx - 2 * dot * wall.nx) * 0.42;
          p.vy = (p.vy - 2 * dot * wall.ny) * 0.42;
          p.vz = (p.vz - 2 * dot * wall.nz) * 0.42;
          audio.shell();
          if (wall.box.deco === "barrel") boom = true;
        }
        if (p.y < 0.09) {
          p.y = 0.09;
          if (p.vy < -1.5) audio.shell();
          p.vy = Math.abs(p.vy) * 0.36;
          p.vx *= 0.62;
          p.vz *= 0.62;
        }
        for (const e of enemies) {
          if (e.alive && Math.hypot(e.x - p.x, e.z - p.z) < e.radius + 0.35 && p.y < e.y + e.rig.height) boom = true;
        }
        if (Math.random() < 0.5) smoke.puff(p.x, p.y, p.z, 0x8a8078, 0.1, 0.4, 0.1, 0.1);
        if (boom) {
          explode(p.x, Math.max(0.2, p.y), p.z, p.dmg * (1 + (pLevel - 1) * 0.05), p.r);
          scene.remove(p.mesh);
          projs.splice(i, 1);
          continue;
        }
        p.mesh.position.set(p.x, p.y, p.z);
      } else {
        p.mesh.position.set(p.x, p.y, p.z);
        glow.spawn(p.x, p.y, p.z, 0, 0, 0, 0.18, 0.05, 0x5eead4, 4, 0);
        const hitP = Math.hypot(p.x - px, p.y - (py + 1.05), p.z - pz) < p.r + (dodgeT > 0 ? -0.2 : 0.1);
        if (hitP || p.life <= 0 || wall || p.y < 0.05) {
          if (hitP) hurtPlayer(p.dmg, p.x - p.vx, p.z - p.vz);
          else if (wall?.box.deco === "barrel") {
            const b = barrels[wall.box.id ?? -1];
            if (b) blowBarrel(b);
          }
          glow.burst(p.x, p.y, p.z, 10, 0x5eead4, 3.5, 0.25, 0.05, 0, true);
          scene.remove(p.mesh);
          projs.splice(i, 1);
        }
      }
    }
  }

  function pickup(d: Drop) {
    if (d.kind === "health") {
      if (hp >= maxHp) return false;
      hp = Math.min(maxHp, hp + 55);
      pushLoot("Medi-gel +55", "magic");
      pushFloat("+55", px, py + 2, pz, "health");
    } else if (d.kind === "gold") {
      gold += d.amount;
      pushLoot(`${d.amount} scrap`, "common");
    } else if (d.kind === "ammo") {
      for (const w of weapons) w.reserve = Math.min(BASE[w.id].reserve * 2, w.reserve + Math.round(BASE[w.id].mag * 1.5));
      pushLoot("Ammo resupply", "common");
    } else if (d.weapon) {
      const slot = weapons.findIndex((w) => w.id === d.weapon!.id);
      const cur = weapons[slot];
      if (power(d.weapon) > power(cur) * 1.01) {
        const nw = { ...d.weapon, reserve: Math.max(cur.reserve, d.weapon.reserve) };
        weapons[slot] = nw;
        pushLoot(`Equipped · ${nw.name}`, nw.rarity);
        if (slot === weaponIdx) {
          reloadT = 0;
          swapGunMesh();
        }
        showBanner(nw.name.toUpperCase(), `${nw.rarity} ${nw.id === "ar" ? "assault rifle" : nw.id} · ${Math.round((power(nw) / power(cur) - 1) * 100)}% stronger`);
      } else {
        const scrap = d.weapon.rarity === "legendary" ? 240 : d.weapon.rarity === "rare" ? 120 : 60;
        gold += scrap;
        pushLoot(`Salvaged ${d.weapon.name} · ${scrap} scrap`, "common");
      }
    }
    return true;
  }

  function updateDrops(dt: number) {
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.age += dt;
      if (d.y > 0.42 || d.vy > 0) {
        d.vy -= 14 * dt;
        d.y = Math.max(0.42, d.y + d.vy * dt);
      }
      const dist = Math.hypot(d.x - px, d.z - pz);
      const wants = d.kind !== "health" || hp < maxHp;
      if (d.age > 0.4 && dist < 3.4 && wants) {
        // magnetise
        const pull = Math.min(1, (14 * dt) / (dist || 1));
        d.x += (px - d.x) * pull;
        d.z += (pz - d.z) * pull;
      }
      d.mesh.position.set(d.x, d.y + Math.sin(d.age * 2.4 + i) * 0.07, d.z);
      (d.mesh.userData.spin as THREE.Object3D).rotation.y += dt * 1.9;
      if (d.age > 0.4 && dist < 0.9 && pickup(d)) {
        glow.burst(d.x, d.y, d.z, 10, d.kind === "health" ? 0xf43f5e : 0xffd9a0, 2.5, 0.3, 0.04, 1);
        scene.remove(d.mesh);
        drops.splice(i, 1);
      }
    }
  }

  function objectiveDist() {
    const g = gates.find((x) => !x.open);
    const z = g ? g.def.z : level.gate.z + 6;
    return Math.max(0, pz - z);
  }

  function snapshot(): HudSnapshot {
    const w = currentWeapon();
    const boss = enemies.find((e) => e.kind === "harbinger" && (e.alive || e.dying > 0));
    const moving = Math.min(1, Math.hypot(velX, velZ) / SPRINT);
    return {
      phase,
      health: hp,
      maxHealth: maxHp,
      shield,
      maxShield,
      ammo: w.ammo,
      magSize: w.mag,
      reserve: w.reserve,
      weapon: w.id,
      weaponName: w.name,
      rarity: w.rarity,
      gold,
      kills,
      objective,
      hint,
      skills: [
        { id: "frag", key: "Q", name: "Frag", cd: skillCd.frag, max: 8, ready: skillCd.frag <= 0 },
        { id: "overdrive", key: "E", name: "Overdrive", cd: skillCd.overdrive, max: 18, ready: skillCd.overdrive <= 0 },
        { id: "cleave", key: "F", name: "Cleave", cd: skillCd.cleave, max: 7, ready: skillCd.cleave <= 0 },
      ],
      loot,
      reloading: reloadT > 0,
      overdrive: overdriveT > 0,
      sprinting: held.sprint || keySet().has("ShiftLeft") || keySet().has("ShiftRight"),
      ads: adsT > 0.4,
      boss: boss ? { name: "Void Harbinger", hp: Math.max(0, boss.hp), max: boss.max } : null,
      hitFlash,
      xp,
      xpNeed: pLevel * 220,
      level: pLevel,
      combo,
      missionTime,
      hitMarker,
      floating: floaters,
      slots: weapons.map((wp, i) => ({ id: wp.id, name: wp.name, rarity: wp.rarity, active: i === weaponIdx, ammo: wp.ammo, reserve: wp.reserve })),
      lockLost: lockLost && phase === "playing" && !isMobile,
      compass: yaw,
      muted: save.mute,
      lowAmmo: w.ammo <= Math.ceil(w.mag * 0.25),
      wave: objective,
      stats: { time: missionTime, kills, gold, xp, shots, hits, damageDealt },
      best: save.runs ? { kills: save.bestKills, time: save.bestTime, gold: save.bestGold, runs: save.runs } : null,
      sensitivity: save.sensitivity,
      spread: clamp((w.spread * 9 + bloom * 0.6 + moving * 0.3) * (1 - adsT * 0.6), 0, 1.6),
      crit: hitCrit,
      hitAngle,
      hitDir,
      hostiles: enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0),
      objDist: objectiveDist(),
      banner,
      quality: save.quality,
      activeQuality: tier,
      fps: Math.round(fps),
      dodgeReady: dodgeCd <= 0,
    };
  }

  function emitHud(force = false) {
    hudAcc += 1;
    if (force || hudAcc > 1) {
      hudAcc = 0;
      onHud(snapshot());
    }
  }

  function clearCombat() {
    for (const e of enemies) {
      scene.remove(e.rig.group);
      disposeShade(e.rig);
    }
    enemies.length = 0;
    for (const d of drops) scene.remove(d.mesh);
    drops.length = 0;
    for (const p of projs) scene.remove(p.mesh);
    projs.length = 0;
    for (const r of rifts) scene.remove(r.mesh);
    rifts.length = 0;
    glow.clear();
    smoke.clear();
    tracers.clear();
    shells.clear();
    decals.clear();
    waves.clear();
    beam.visible = false;
    slashMesh.visible = false;
    for (const g of gates) {
      g.open = false;
      g.fade = 1;
      g.mesh.visible = true;
    }
    resetBarrels();
  }

  function resetRun() {
    clearCombat();
    yaw = 0;
    pitch = 0;
    recoilP = recoilY = bloom = 0;
    px = level.spawn.x;
    py = 0;
    pz = level.spawn.z;
    vy = velX = velZ = pushX = pushZ = 0;
    grounded = true;
    dodgeT = dodgeCd = 0;
    invuln = 0;
    hp = maxHp = 200;
    shield = maxShield = 110;
    shieldCd = 0;
    gold = kills = xp = 0;
    pLevel = 1;
    weaponIdx = 0;
    weapons = [baseWeapon("ar"), baseWeapon("shotgun", "magic"), baseWeapon("smg")];
    fireCd = reloadT = swapT = kick = 0;
    overdriveT = 0;
    skillCd = { frag: 0, overdrive: 0, cleave: 0 };
    trauma = hitFlash = hitDir = 0;
    deadT = -1;
    combo = comboT = 0;
    missionTime = 0;
    hitMarker = 0;
    freeze = 0;
    adsT = 0;
    camSnap = true;
    shots = hits = damageDealt = 0;
    floaters = [];
    spawned = new Set();
    bossAlive = false;
    recorded = false;
    loot = [];
    banner = null;
    faceYaw = 0;
    playerRig.group.visible = true;
    swapGunMesh();
  }

  function ambience(dt: number, now: number) {
    const t = now * 0.001;
    sky.mat.uniforms.uTime.value = t;
    sky.mesh.position.copy(camera.position);
    world.portal.uniforms.uTime.value = t;
    world.gateRings[0].rotation.z += dt * 0.5;
    world.gateRings[1].rotation.z -= dt * 1.1;
    fires.update(t, camera);
    const fx = phase === "title" ? 0 : px;
    const fz = phase === "title" ? 0 : pz - 6;
    lightPool.update(dt, t, fx, fz, camera);
    for (const g of gates) {
      const u = (g.mesh.material as THREE.ShaderMaterial).uniforms;
      u.uTime.value = t;
      if (g.open && g.fade > 0) {
        g.fade = Math.max(0, g.fade - dt * 1.6);
        if (g.fade <= 0) g.mesh.visible = false;
      }
      u.uFade.value = g.fade * (0.55 + 0.45 * clamp(1 - (Math.abs(pz - g.def.z) - 6) / 30, 0.25, 1));
    }
    // ash drifting through the camera volume, embers off the fires, void motes near the gate
    const cx = camera.position.x;
    const cz = camera.position.z;
    if (Math.random() < 0.9) {
      smoke.spawn(cx + (Math.random() - 0.5) * 26, camera.position.y + 2 + Math.random() * 6, cz + (Math.random() - 0.5) * 26 - 5, 0.5 + Math.random() * 0.6, -0.5 - Math.random() * 0.5, 0.25, 5 + Math.random() * 3, 0.03 + Math.random() * 0.03, 0xb9b0a6, 0, 0);
    }
    if (Math.random() < 0.3) glow.mote(cx + (Math.random() - 0.5) * 22, Math.random() * 3, cz + (Math.random() - 0.5) * 22 - 4, 0xff7a1a, 0.03);
    for (const f of world.fires) {
      if (Math.abs(f.z - cz) > 34) continue;
      if (Math.random() < 0.22) glow.spawn(f.x + (Math.random() - 0.5) * 0.3, f.y + 0.4, f.z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 1.2, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 1.2, 1 + Math.random(), 0.025, 0xffa040, 0.6, 0.6);
      if (Math.random() < 0.1) smoke.puff(f.x, f.y + 1.2, f.z, 0x1a1512, 0.5, 3.2, 1.3, 0.5);
    }
    for (const s of world.smokes) {
      if (Math.random() < 0.2) smoke.puff(s.x, s.y, s.z, 0x100d0b, 1.0, 5, 1.8, 0.7);
    }
    if (Math.abs(level.gate.z - cz) < 70 && Math.random() < 0.7) {
      const a = Math.random() * Math.PI * 2;
      const rr = 3 + Math.random() * 3;
      glow.spawn(level.gate.x + Math.cos(a) * rr, 3.9 + Math.sin(a) * rr, level.gate.z + 0.5, -Math.cos(a) * 2.2, -Math.sin(a) * 2.2, 0.4, 1.3, 0.05, 0x22d3ee, 0, 0);
    }
    glow.update(dt);
    smoke.update(dt);
    tracers.update(dt);
    flash.update(dt);
    shells.update(dt);
    decals.update(dt);
    waves.update(dt);
    for (let i = rifts.length - 1; i >= 0; i--) {
      const r = rifts[i];
      r.life -= dt;
      r.mesh.rotation.y += dt * 4;
      const k = Math.max(0.01, Math.sin(Math.min(1, r.life) * Math.PI));
      r.mesh.scale.set(k * (r.mesh.scale.y > 1.5 ? 2.4 : 1), r.mesh.scale.y, k * (r.mesh.scale.y > 1.5 ? 2.4 : 1));
      if (r.life <= 0) {
        scene.remove(r.mesh);
        rifts.splice(i, 1);
      }
    }
    muzzleLight.intensity *= Math.pow(0.0001, dt);
    blastLight.intensity *= Math.pow(0.004, dt);
    if (slashT > 0) {
      slashT -= dt;
      slashMesh.rotation.y -= dt * 9;
      (slashMesh.material as THREE.ShaderMaterial).uniforms.uFade.value = Math.max(0, slashT / 0.26);
      if (slashT <= 0) slashMesh.visible = false;
    }
    for (const f of floaters) f.life -= dt;
    floaters = floaters.filter((f) => f.life > 0);
    if (banner) {
      banner.t -= dt;
      if (banner.t <= 0) banner = null;
    }
    hitDir = Math.max(0, hitDir - dt * 0.9);
    // sun shadow frustum follows the action, snapped to texels to stop shimmer
    const snap = (SH * 2) / sun.shadow.mapSize.x;
    const tx = Math.round(fx / snap) * snap;
    const tz = Math.round((fz - 4) / snap) * snap;
    sun.target.position.set(tx, 0, tz);
    sun.position.set(tx + SUN_DIR.x * 80, SUN_DIR.y * 80, tz + SUN_DIR.z * 80);
    if (grade) {
      grade.uniforms.uTime.value = t % 100;
      grade.uniforms.uHurt.value = Math.min(1, hitFlash * 2.5);
      grade.uniforms.uLow.value = phase === "playing" || phase === "dead" ? clamp(1 - hp / (maxHp * 0.35), 0, 1) : 0;
    }
  }

  function animateRig(dt: number, now: number) {
    const f = forward();
    const r = rightV();
    const sp = Math.hypot(velX, velZ);
    const k = keySet();
    const sprint = (held.sprint || k.has("ShiftLeft") || k.has("ShiftRight") || pollPad().sprint) && sp > WALK + 0.4;
    // the suit squares up to the camera heading; during a roll it turns into the dive
    const want = dodgeT > 0 ? Math.atan2(-dodgeDirX, -dodgeDirZ) : yaw;
    faceYaw += angDelta(faceYaw, want) * Math.min(1, dt * (dodgeT > 0 ? 30 : 16));
    playerRig.group.position.set(px, py, pz);
    playerRig.group.rotation.y = faceYaw + Math.PI;
    animatePlayer(playerRig, {
      dt,
      t: now * 0.001,
      speed: sp,
      fwd: sp > 0.3 ? (velX * f.x + velZ * f.z) / sp : 0,
      side: sp > 0.3 ? (velX * r.x + velZ * r.z) / sp : 0,
      sprint,
      pitch: pitch + recoilP,
      ads: adsT,
      kick,
      reload: reloadT > 0 ? 1 - reloadT / reloadDur : -1,
      dodge: dodgeT > 0 ? 1 - dodgeT / DODGE_TIME : -1,
      swap: swapT > 0 ? swapT / 0.3 : 0,
      dead: deadT,
      grounded,
    });
    const ang = now * 0.0014;
    drone.position.set(px + Math.cos(ang) * 0.35 - r.x * 0.85, py + 2.2 + Math.sin(now * 0.003) * 0.08, pz + Math.sin(ang) * 0.35 - r.z * 0.85);
    drone.rotation.set(ang * 2, ang * 3, 0);
    shadeTime.value = (now * 0.001) % 1000;
    heroLight.position.set(camera.position.x, camera.position.y + 0.8, camera.position.z);
    overLight.position.set(px, py + 1.4, pz);
    overLight.intensity = overdriveT > 0 ? 26 : 0;
    mat.visor.emissiveIntensity = overdriveT > 0 ? 7 : 3.2;
  }

  function step(dt: number) {
    const now = performance.now();
    if (!ready) return;
    ambience(dt, now);

    if (phase === "title" || phase === "boot") {
      // hero shot: the operator beside the downed dropship, the street falling away to the rift
      const t = now * 0.00012;
      px = level.spawn.x;
      pz = level.spawn.z;
      py = 0;
      velX = velZ = 0;
      yaw = 0;
      pitch = 0.05;
      faceYaw = 2.5 + Math.sin(t * 2) * 0.05;
      playerRig.group.visible = true;
      drone.visible = true;
      animateRig(dt, now);
      playerRig.group.rotation.y = faceYaw;
      const portrait = camera.aspect < 0.9;
      camera.position.set((portrait ? -0.4 : -2.1) + Math.sin(t) * 0.3, 1.5 + Math.sin(t * 0.7) * 0.06, (portrait ? 12.2 : 11.6) + Math.cos(t * 0.8) * 0.25);
      camera.lookAt(portrait ? 0.1 : 0.75, portrait ? 1.6 : 1.42, 0);
      if (Math.abs(camera.fov - 44) > 0.01) {
        camera.fov = 44;
        camera.updateProjectionMatrix();
      }
      emitHud();
      prevKeys.clear();
      for (const c of keySet()) prevKeys.add(c);
      return;
    }

    if (phase !== "playing") {
      if (phase === "dead" && deadT >= 0) deadT += dt;
      updateEnemies(dt, true);
      if (phase === "dead" || phase === "victory") {
        animateRig(dt, now);
        // slow orbit while the result card is up
        yaw += dt * 0.12;
        pitch = THREE.MathUtils.damp(pitch, -0.22, 2, dt);
        updateCamera(dt);
      }
      emitHud();
      prevKeys.clear();
      for (const c of keySet()) prevKeys.add(c);
      return;
    }

    const sim = freeze > 0 ? 0 : dt;
    freeze = Math.max(0, freeze - dt);
    missionTime += sim;
    comboT = Math.max(0, comboT - dt);
    if (comboT <= 0) combo = 0;
    hitMarker = Math.max(0, hitMarker - dt);
    emptyCd = Math.max(0, emptyCd - dt);

    const k = keySet();
    const pad = pollPad();
    const sensK = 1 - adsT * 0.45;
    yaw -= touch.lookX;
    pitch -= touch.lookY;
    touch.lookX = 0;
    touch.lookY = 0;
    yaw -= pad.lx * 2.8 * dt * save.sensitivity * sensK;
    pitch -= pad.ly * 2.2 * dt * save.sensitivity * sensK;
    pitch = clamp(pitch, PITCH_MIN, PITCH_MAX);
    recoilP = THREE.MathUtils.damp(recoilP, 0, 7, dt);
    recoilY = THREE.MathUtils.damp(recoilY, 0, 7, dt);
    bloom = Math.max(0, bloom - dt * 2.4);
    kick = Math.max(0, kick - dt * 9);
    swapT = Math.max(0, swapT - dt);

    if (justPressed("Digit1")) selectWeapon(0);
    if (justPressed("Digit2")) selectWeapon(1);
    if (justPressed("Digit3")) selectWeapon(2);
    if (justPressed("KeyR")) startReload();
    if (justPressed("KeyQ") || held.frag) throwFrag();
    if (justPressed("KeyE") || held.overdrive) overdrive();
    if (justPressed("KeyF") || held.cleave) cleave();
    const wantAds = (held.ads || k.has("ControlLeft") || pad.ads) && dodgeT <= 0;
    adsT = THREE.MathUtils.damp(adsT, wantAds ? 1 : 0, 12, dt);

    fireCd = Math.max(0, fireCd - dt);
    if (reloadT > 0) {
      reloadT -= dt;
      if (reloadT <= 0) finishReload();
    }
    skillCd.frag = Math.max(0, skillCd.frag - dt);
    skillCd.overdrive = Math.max(0, skillCd.overdrive - dt);
    skillCd.cleave = Math.max(0, skillCd.cleave - dt);
    overdriveT = Math.max(0, overdriveT - dt);
    invuln = Math.max(0, invuln - dt);
    trauma = Math.max(0, trauma - dt * 1.9);
    hitFlash = Math.max(0, hitFlash - dt);
    dodgeT = Math.max(0, dodgeT - dt);
    dodgeCd = Math.max(0, dodgeCd - dt);

    if (sim > 0) {
      const mv = inputMove();
      const wantSprint = (held.sprint || k.has("ShiftLeft") || k.has("ShiftRight") || pad.sprint) && mv.y > 0.2 && !wantAds;
      const firing = held.fire || k.has("Mouse0") || pad.fire;
      const sprint = wantSprint && !(firing && currentWeapon().ammo > 0);
      const speed = (sprint ? SPRINT : WALK) * (overdriveT > 0 ? 1.2 : 1) * (wantAds ? 0.62 : 1) * (reloadT > 0 ? 0.9 : 1);
      const f = forward();
      const r = rightV();
      let wishX = f.x * mv.y + r.x * mv.x;
      let wishZ = f.z * mv.y + r.z * mv.x;
      const wm = Math.hypot(wishX, wishZ);
      if (wm > 1) {
        wishX /= wm;
        wishZ /= wm;
      }
      if ((justPressed("Space") || held.dodge) && dodgeT <= 0 && dodgeCd <= 0 && grounded) {
        dodgeT = DODGE_TIME;
        dodgeCd = DODGE_CD;
        invuln = Math.max(invuln, 0.38);
        audio.dodge();
        if (wm > 0.15) {
          dodgeDirX = wishX / wm;
          dodgeDirZ = wishZ / wm;
        } else {
          dodgeDirX = f.x;
          dodgeDirZ = f.z;
        }
        for (let i = 0; i < 5; i++) smoke.puff(px, 0.15, pz, 0x6a6058, 0.4, 0.7, 0.3, 1.6);
      }
      held.dodge = false;
      if (dodgeT > 0) {
        wishX = dodgeDirX;
        wishZ = dodgeDirZ;
      }
      const ease = dodgeT > 0 ? 0.55 + 0.45 * Math.sin((dodgeT / DODGE_TIME) * Math.PI) : 1;
      const targetSp = dodgeT > 0 ? DODGE_SPEED * ease : speed;
      const accel = dodgeT > 0 ? 30 : grounded ? 16 : 4;
      velX += (wishX * targetSp - velX) * Math.min(1, accel * sim);
      velZ += (wishZ * targetSp - velZ) * Math.min(1, accel * sim);
      pushX *= Math.pow(0.004, sim);
      pushZ *= Math.pow(0.004, sim);
      const oldZ = pz;
      px += (velX + pushX) * sim;
      pz += (velZ + pushZ) * sim;
      const col = collidePlayer(level.boxes, px, py, pz, PLAYER_R, PLAYER_H);
      px = col.x;
      pz = col.z;
      for (const g of gates) {
        if (g.open) continue;
        const lim = g.def.z + 0.5;
        if (oldZ >= lim - 0.01 && pz < lim) {
          pz = lim;
          if (velZ < -1 && Math.random() < 0.3) glow.spawn(px + (Math.random() - 0.5), py + 0.5 + Math.random() * 1.4, g.def.z, 0, 0.5, 1.5, 0.4, 0.05, 0x2dd4bf, 1, 0);
          if (hint !== "Barrier holds until the sector is clear") hint = "Barrier holds until the sector is clear";
        }
      }
      const gh = groundHeight(level.boxes, px, pz, py);
      vy -= GRAVITY * sim;
      py += vy * sim;
      if (py <= gh) {
        py = gh;
        vy = 0;
        grounded = true;
      } else grounded = false;

      const hs = Math.hypot(velX, velZ);
      if (hs > 0.8 && grounded && dodgeT <= 0) {
        footT += sim * hs * 0.36;
        if (footT > 1) {
          footT = 0;
          audio.foot(sprint);
          smoke.puff(px, 0.06, pz, 0x7a7068, 0.18, 0.6, 0.15, 0.5);
        }
      }

      if (firing) fireWeapon();

      shieldCd -= sim;
      if (shieldCd <= 0 && shield < maxShield) {
        if (shield <= 0.01) audio.shieldUp();
        shield = Math.min(maxShield, shield + 32 * sim);
      }
      if (overdriveT > 0 && Math.random() < 0.5) glow.mote(px + (Math.random() - 0.5) * 0.7, py + 0.3 + Math.random() * 1.4, pz + (Math.random() - 0.5) * 0.7, 0xff6a12, 0.03);

      for (const b of barrels) {
        if (b.alive && b.fuse >= 0) {
          b.fuse -= sim;
          if (b.fuse <= 0) blowBarrel(b);
        }
      }
      maybeSpawn();
      updateEnemies(sim, false);
      updateProjs(sim);
      updateDrops(sim);
    }

    animateRig(dt, now);
    updateCamera(dt);

    prevKeys.clear();
    for (const c of keySet()) prevKeys.add(c);
    emitHud();
  }

  let last = performance.now();
  let acc = 0;
  const STEP = 1 / 60;

  function frame(now: number) {
    if (destroyed) return;
    requestAnimationFrame(frame);
    const raw = (now - last) / 1000;
    const dlt = Math.min(0.1, raw);
    last = now;
    if (raw > 0 && raw < 1) fps += (1 / raw - fps) * 0.05;
    acc += dlt;
    let n = 0;
    while (acc >= STEP && n < 5) {
      step(STEP);
      acc -= STEP;
      n++;
    }
    if (n === 5) acc = 0;
    if (!ready) return;
    // auto quality: step down if the machine cannot hold a playable frame rate
    if (save.quality === "auto" && !params.get("q") && phase === "playing") {
      if (fps < 33) slowT += dlt;
      else slowT = Math.max(0, slowT - dlt * 0.5);
      if (slowT > 4 && tier !== "low") {
        slowT = 0;
        applyTier(tier === "high" ? "medium" : "low");
      }
    }
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    composer?.setPixelRatio(renderer.getPixelRatio());
    composer?.setSize(w, h);
    const hp2 = h * renderer.getPixelRatio();
    glow.setViewport(hp2, camera.fov);
    smoke.setViewport(hp2, camera.fov);
  }

  const onKeyDown = (e: KeyboardEvent) => {
    keys.add(e.code);
    if (["Space", "KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(e.code)) e.preventDefault();
    if (e.code === "Escape" && phase === "playing") {
      phase = "paused";
      document.exitPointerLock?.();
      emitHud(true);
    }
    if (e.code === "KeyM") {
      save.mute = !save.mute;
      audio.setMuted(save.mute);
      writeSave(save);
      emitHud(true);
    }
  };
  const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
  const onBlur = () => {
    keys.clear();
    held.fire = held.ads = false;
  };
  const onMouse = (e: MouseEvent) => {
    if (document.pointerLockElement !== canvas || phase !== "playing") return;
    const s = BASE_SENS * save.sensitivity * (1 - adsT * 0.45);
    yaw -= e.movementX * s;
    pitch = clamp(pitch - e.movementY * s, PITCH_MIN, PITCH_MAX);
  };
  const onDown = (e: MouseEvent) => {
    if (phase === "playing" && document.pointerLockElement !== canvas && !isMobile) {
      lockPointer();
      return;
    }
    if (e.button === 0) held.fire = true;
    if (e.button === 2) held.ads = true;
  };
  const onUp = (e: MouseEvent) => {
    if (e.button === 0) held.fire = false;
    if (e.button === 2) held.ads = false;
  };
  const onWheel = (e: WheelEvent) => {
    if (phase !== "playing") return;
    e.preventDefault();
    selectWeapon((weaponIdx + (e.deltaY > 0 ? 1 : -1) + weapons.length) % weapons.length);
  };
  const onContext = (e: Event) => e.preventDefault();
  const onVis = () => {
    if (document.visibilityState === "visible") audio.resume();
    else {
      keys.clear();
      if (phase === "playing") {
        phase = "paused";
        emitHud(true);
      }
    }
  };
  const onLock = () => {
    lockLost = document.pointerLockElement !== canvas && phase === "playing";
    if (lockLost) held.fire = held.ads = false;
    emitHud(true);
  };

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  window.addEventListener("mousemove", onMouse);
  canvas.addEventListener("mousedown", onDown);
  window.addEventListener("mouseup", onUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", onContext);
  document.addEventListener("visibilitychange", onVis);
  document.addEventListener("pointerlockchange", onLock);
  window.addEventListener("resize", resize);
  canvas.style.touchAction = "none";

  const probe: ControlsProbe = {
    getYaw: () => yaw,
    getSpeed: () => Math.hypot(velX, velZ) || Math.hypot(inputMove().x, inputMove().y),
    setKeys: (codes: string[]) => {
      qaKeys.active = codes.length > 0;
      qaKeys.codes = codes;
    },
    setSteer: () => {},
    getPos: () => ({ x: px, z: pz, y: py }),
    getCam: () => ({
      x: camera.position.x,
      y: camera.position.y,
      z: camera.position.z,
      fov: camera.fov,
      dist: Math.hypot(camera.position.x - px, camera.position.y - py, camera.position.z - pz),
    }),
    teleport: (x, z, y) => {
      px = x;
      pz = z;
      velX = velZ = 0;
      if (y !== undefined) yaw = y;
      camSnap = true;
    },
    god: (on) => {
      god = on;
    },
    look: (y, p) => {
      yaw = y;
      pitch = p;
    },
    spawn: (kind, x, z) => spawnEnemy(kind, x, z, "qa"),
    zoom: (f) => {
      qaZoom = f;
    },
    view: (v) => {
      qaView = v;
    },
    hands: setHandPose,
    state: () => ({
      phase,
      hp,
      shield,
      tier,
      fps: Math.round(fps),
      kills,
      weapon: currentWeapon().name,
      ammo: currentWeapon().ammo,
      enemies: enemies.map((e) => ({ kind: e.kind, hp: Math.round(e.hp), x: +e.x.toFixed(1), z: +e.z.toFixed(1), state: e.state, alive: e.alive })),
      drops: drops.length,
      gates: gates.map((g) => g.open),
      barrels: barrels.filter((b) => b.alive).length,
      calls: renderer.info.render.calls,
      tris: renderer.info.render.triangles,
      viewDir: [viewDir.x, viewDir.y, viewDir.z],
    }),
  };
  window.__controlsTest = probe;

  function lockPointer() {
    if (isMobile) return;
    try {
      const p = canvas.requestPointerLock?.({ unadjustedMovement: true } as PointerLockOptions) as unknown as Promise<void> | undefined;
      p?.catch?.(() => {
        try {
          (canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {});
        } catch {
          /* no gesture yet */
        }
      });
    } catch {
      /* no gesture yet */
    }
  }

  function startMission() {
    audio.unlock();
    if (!ready) {
      pendingStart = true;
      return;
    }
    pendingStart = false;
    resetRun();
    phase = "playing";
    drone.visible = true;
    objective = "Advance to the Void Gate";
    hint = isMobile ? "Left stick move · drag to aim · Roll through attacks" : "WASD move · Mouse aim · RMB aim down sights · Space roll";
    showBanner("LEVEL 01 · ASHFALL GATE", "Clear each sector. Reach the rift.");
    lockPointer();
    updateCamera(1 / 60);
    emitHud(true);
  }

  audio.setMuted(save.mute);
  emitHud(true);

  return {
    destroy() {
      destroyed = true;
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("mousemove", onMouse);
      canvas.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContext);
      document.removeEventListener("visibilitychange", onVis);
      document.removeEventListener("pointerlockchange", onLock);
      window.removeEventListener("resize", resize);
      audio.dispose();
      glow.dispose();
      smoke.dispose();
      composer?.dispose();
      clearShadeTemplates();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry?.dispose();
      });
      renderer.dispose();
      if (window.__controlsTest === probe) delete window.__controlsTest;
    },
    startMission,
    pause() {
      if (phase === "playing") {
        phase = "paused";
        document.exitPointerLock?.();
        emitHud(true);
      }
    },
    resume() {
      if (phase === "paused") {
        phase = "playing";
        last = performance.now();
        lockPointer();
        emitHud(true);
      }
    },
    setMuted(m) {
      save.mute = m;
      audio.setMuted(m);
      writeSave(save);
      emitHud(true);
    },
    setSensitivity(s) {
      save.sensitivity = Math.min(2, Math.max(0.4, s));
      writeSave(save);
      emitHud(true);
    },
    setQuality(q) {
      save.quality = q;
      writeSave(save);
      slowT = 0;
      if (ready) applyTier(resolveTier());
      emitHud(true);
    },
    setTouchMove(x, y) {
      touch.mx = x;
      touch.my = y;
    },
    setTouchLook(dx, dy) {
      touch.lookX += dx * BASE_SENS * 1.25 * save.sensitivity * (1 - adsT * 0.45);
      touch.lookY += dy * BASE_SENS * 1.25 * save.sensitivity * (1 - adsT * 0.45);
    },
    setAction(name, down) {
      if (name === "fire") held.fire = down;
      if (name === "sprint") held.sprint = down;
      if (name === "ads") held.ads = down;
    },
    pulse(name) {
      if (phase !== "playing") return;
      if (name === "dodge") held.dodge = true;
      if (name === "frag") throwFrag();
      if (name === "cleave") cleave();
      if (name === "overdrive") overdrive();
      if (name === "reload") startReload();
      if (name === "w1") selectWeapon(0);
      if (name === "w2") selectWeapon(1);
      if (name === "w3") selectWeapon(2);
      if (name === "next") selectWeapon((weaponIdx + 1) % weapons.length);
    },
  };
}
