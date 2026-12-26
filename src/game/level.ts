import { FOOTPRINTS, type Furniture } from "./streetprops";
import type { AABB, Barrier, Spawner } from "./types";

function box(
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  y = 0,
  cover = false,
  deco?: AABB["deco"],
): AABB {
  return {
    minx: x - w / 2,
    maxx: x + w / 2,
    minz: z - d / 2,
    maxz: z + d / 2,
    miny: y,
    maxy: y + h,
    cover,
    deco,
  };
}

export function buildLevel() {
  const boxes: AABB[] = [];
  const add = (...b: AABB[]) => boxes.push(...b);

  add(box(-22, -2, 8, 56, 8), box(22, -2, 8, 56, 8), box(0, 28, 52, 6, 8));

  add(
    box(-4.5, 4, 2.4, 0.7, 0.9, 0, true, "cover"),
    box(5.2, 2.5, 2.6, 0.8, 0.9, 0, true, "cover"),
    box(0.2, -2, 4.3, 1.85, 1.4, 0, true, "car"),
    box(-8, -4, 1.4, 1.4, 1.2, 0, true, "crate"),
    box(8.5, -5, 1.4, 1.4, 1.2, 0, true, "crate"),
    box(-6.2, 8, 1.5, 1.5, 1.1, 0, true, "crate"),
  );

  add(
    box(-11, 13, 7, 3.2, 2.4, 0, true, "wreck"),
    box(13, 4, 2.5, 6, 2.6, 0, true, "container"),
    box(-9.2, -84.4, 6, 2.5, 2.6, 0, true, "container"),
  );

  add(box(-11, -28, 6, 36, 7), box(11, -28, 6, 36, 7));
  for (const z of [-12, -18, -24, -32, -38]) {
    add(box(-3.2, z, 2.2, 0.7, 0.88, 0, true, "cover"));
    add(box(3.4, z - 2, 2.4, 0.8, 0.88, 0, true, "cover"));
  }
  add(
    box(-1.2, -16, 4.3, 1.85, 1.4, 0, true, "car"),
    box(1.6, -29, 4.3, 1.85, 1.4, 0, true, "car"),
    box(-2.6, -35, 1.5, 1.5, 1.3, 0, true, "crate"),
    box(4.2, -21, 1.4, 1.4, 1.1, 0, true, "crate"),
  );

  add(
    box(-12, -52, 8, 22, 8),
    box(12, -52, 8, 22, 8),
    box(-4.5, -48, 1.2, 1.2, 4.2, 0, false, "pillar"),
    box(4.5, -48, 1.2, 1.2, 4.2, 0, false, "pillar"),
    box(-4.5, -58, 1.2, 1.2, 4.2, 0, false, "pillar"),
    box(4.5, -58, 1.2, 1.2, 4.2, 0, false, "pillar"),
    box(0, -53, 10, 4, 0.5, 3.6, false, "deck"),
    box(-3, -50, 2.4, 0.8, 0.9, 0, true, "cover"),
    box(3.2, -56, 2.6, 0.8, 0.9, 0, true, "cover"),
    box(0, -53.6, 4.3, 1.85, 1.4, 0, true, "car"),
  );

  add(
    box(-18, -74, 10, 28, 8),
    box(18, -74, 10, 28, 8),
    box(-6, -68, 2.8, 0.8, 0.9, 0, true, "cover"),
    box(6, -70, 2.8, 0.8, 0.9, 0, true, "cover"),
    box(0, -76, 4.3, 1.85, 1.4, 0, true, "car"),
    box(-5, -80, 1.6, 1.6, 1.4, 0, true, "crate"),
    box(5.4, -80, 1.6, 1.6, 1.4, 0, true, "crate"),
    box(-3.5, -72, 1.5, 1.5, 1.2, 0, true, "crate"),
  );

  add(
    box(-20, -98, 8, 28, 9),
    box(20, -98, 8, 28, 9),
    box(0, -112, 48, 6, 9),
    box(-8, -92, 2.6, 0.9, 0.95, 0, true, "cover"),
    box(8, -92, 2.6, 0.9, 0.95, 0, true, "cover"),
    box(-6, -102, 2.4, 0.8, 0.9, 0, true, "cover"),
    box(6, -102, 2.4, 0.8, 0.9, 0, true, "cover"),
    box(0, -96, 1.8, 1.8, 1.6, 0, true, "crate"),
    box(-10, -104, 2.2, 0.8, 0.9, 0, true, "cover"),
    box(10, -104, 2.2, 0.8, 0.9, 0, true, "cover"),
  );

  // Street furniture. `ry` turns the prop so its front faces the street: PI/2 against the west walls, -PI/2 against the east.
  const W = Math.PI / 2;
  const E = -Math.PI / 2;
  const furniture: Furniture[] = [
    // plaza
    { kind: "shelter", x: 16.9, z: 15.5, ry: E },
    { kind: "vending", x: -17.4, z: -1.5, ry: W },
    { kind: "newsbox", x: -17.5, z: -3.4, ry: W },
    { kind: "newsbox", x: -17.5, z: -4.1, ry: W },
    { kind: "bench", x: 17.5, z: 9.6, ry: E },
    { kind: "bench", x: -17.5, z: 19.5, ry: W },
    { kind: "tree", x: -14.6, z: 21.6, ry: 0 },
    { kind: "tree", x: 14.6, z: 21.6, ry: 0 },
    { kind: "tree", x: 15.2, z: -6.6, ry: 0 },
    { kind: "tree", x: -15.2, z: 6.4, ry: 0 },
    { kind: "sandbags", x: -9.4, z: 20.6, ry: 0 },
    { kind: "sandbags", x: 9.8, z: 19.4, ry: 0 },
    { kind: "barricade", x: 4.6, z: 21.6, ry: 0 },
    { kind: "pallets", x: -17.2, z: 9.4, ry: W },
    { kind: "tires", x: 17.3, z: -2.6, ry: 0 },
    { kind: "bin", x: 17.5, z: 12.2, ry: 0 },
    { kind: "hydrant", x: -4.0, z: 14.6, ry: W },
    { kind: "cabinet", x: 2.4, z: 24.6, ry: Math.PI },
    { kind: "boxes", x: -3.2, z: 24.2, ry: Math.PI },
    { kind: "bollard", x: 9.2, z: -9.4, ry: 0 },
    { kind: "bollard", x: 10.6, z: -9.4, ry: 0 },
    { kind: "bollard", x: -9.2, z: -9.4, ry: 0 },
    { kind: "bollard", x: -10.6, z: -9.4, ry: 0 },
    { kind: "hoarding", x: -16, z: -14.5, ry: 0 },
    { kind: "hoarding", x: 16, z: -14.5, ry: 0 },
    { kind: "sign", x: -3.9, z: -9.2, ry: 0 },
    { kind: "sign", x: 3.9, z: 9.5, ry: Math.PI },
    { kind: "cone", x: -5.4, z: 0.6, ry: 0 },
    { kind: "cone", x: 3.1, z: -0.4, ry: 0 },
    { kind: "cone", x: 2.6, z: -3.6, ry: 0 },
    // boulevard
    { kind: "scaffold", x: 8, z: -23.6, ry: E },
    { kind: "bin", x: -7.5, z: -13.6, ry: 0 },
    { kind: "cabinet", x: -7.62, z: -34.2, ry: W },
    { kind: "boxes", x: -7.3, z: -24.6, ry: W },
    { kind: "pallets", x: 7.3, z: -39.2, ry: E },
    { kind: "tree", x: -7.1, z: -16.6, ry: 0 },
    { kind: "tree", x: 7.1, z: -36.2, ry: 0 },
    { kind: "hydrant", x: 3.95, z: -17.2, ry: E },
    { kind: "newsbox", x: 7.55, z: -15.6, ry: E },
    { kind: "meter", x: -3.8, z: -15, ry: W },
    { kind: "meter", x: -3.8, z: -21.4, ry: W },
    { kind: "meter", x: -3.8, z: -27.6, ry: W },
    { kind: "meter", x: -3.8, z: -40, ry: W },
    { kind: "meter", x: 3.8, z: -11.8, ry: E },
    { kind: "meter", x: 3.8, z: -24.6, ry: E },
    { kind: "meter", x: 3.8, z: -30.6, ry: E },
    { kind: "meter", x: 3.8, z: -36.8, ry: E },
    { kind: "sign", x: 3.9, z: -43.6, ry: 0 },
    { kind: "cone", x: -1.8, z: -19.4, ry: 0 },
    { kind: "cone", x: 2.4, z: -26.8, ry: 0 },
    // overpass
    { kind: "tires", x: -7.3, z: -55.4, ry: 0 },
    { kind: "barricade", x: 6.9, z: -52.2, ry: E },
    { kind: "boxes", x: 7.3, z: -60.6, ry: E },
    { kind: "cone", x: -2.2, z: -45.4, ry: 0 },
    { kind: "cone", x: 1.9, z: -60.4, ry: 0 },
    // atrium
    { kind: "shelter", x: -11.9, z: -72.6, ry: W },
    { kind: "vending", x: 12.4, z: -64.4, ry: E },
    { kind: "bench", x: 12.5, z: -77.4, ry: E },
    { kind: "bin", x: -12.5, z: -64.6, ry: 0 },
    { kind: "tree", x: 11.9, z: -84.6, ry: 0 },
    { kind: "tree", x: -11.9, z: -66.6, ry: 0 },
    { kind: "hydrant", x: -3.95, z: -70.4, ry: W },
    { kind: "cabinet", x: 12.62, z: -80.6, ry: E },
    { kind: "sandbags", x: 9.6, z: -62.2, ry: 0 },
    { kind: "pallets", x: -12.2, z: -80.2, ry: W },
    { kind: "sign", x: -3.9, z: -62.6, ry: 0 },
    // gate approach
    { kind: "sandbags", x: -13.4, z: -87.4, ry: 0 },
    { kind: "sandbags", x: 13.4, z: -87.4, ry: 0 },
    { kind: "barricade", x: -14.6, z: -96.2, ry: W },
    { kind: "tires", x: 15.3, z: -100.6, ry: 0 },
    { kind: "boxes", x: 15.2, z: -89.6, ry: E },
    { kind: "hydrant", x: 4.0, z: -95.6, ry: E },
    // ironwork set into the road
    { kind: "manhole", x: 1.3, z: 5.2, ry: 0.3 },
    { kind: "manhole", x: -1.1, z: -25.4, ry: 1.1 },
    { kind: "manhole", x: 1.2, z: -44.2, ry: 0.6 },
    { kind: "manhole", x: -1.6, z: -69.4, ry: 2.0 },
    { kind: "manhole", x: 1.0, z: -90.2, ry: 0.2 },
    { kind: "manhole", x: -9.5, z: 9.2, ry: 0.9 },
    { kind: "drain", x: -3.36, z: 0.4, ry: 0 },
    { kind: "drain", x: 3.36, z: -8.2, ry: 0 },
    { kind: "drain", x: -3.36, z: -22.6, ry: 0 },
    { kind: "drain", x: 3.36, z: -34.4, ry: 0 },
    { kind: "drain", x: -3.36, z: -67.6, ry: 0 },
    { kind: "drain", x: 3.36, z: -91.4, ry: 0 },
  ];
  // the two dumpsters that sit on the pavement
  boxes.push({ ...box(-7.2, -42.5, 1.0, 1.8, 1.25), deco: "wall" }, { ...box(12.1, -66, 1.0, 1.8, 1.25), deco: "wall" });
  for (const f of furniture) {
    const s = Math.sin(f.ry);
    const c = Math.cos(f.ry);
    for (const [lx, lz, w, d, h] of FOOTPRINTS[f.kind] ?? []) {
      const turned = Math.abs(s) > 0.5;
      boxes.push({ ...box(f.x + lx * c + lz * s, f.z - lx * s + lz * c, turned ? d : w, turned ? w : d, h), deco: "wall" });
    }
  }

  const spawners: Spawner[] = [
    {
      id: "plaza",
      zTrigger: 7,
      message: "Shade contact — plaza",
      enemies: [
        { kind: "husk", x: -5, z: -6 },
        { kind: "husk", x: 6, z: -7 },
        { kind: "husk", x: 0, z: -9 },
        { kind: "husk", x: -3, z: -11 },
      ],
    },
    {
      id: "street",
      zTrigger: -14,
      message: "Boulevard ambush",
      enemies: [
        { kind: "husk", x: -3, z: -22 },
        { kind: "husk", x: 3.5, z: -24 },
        { kind: "stalker", x: -2, z: -30 },
        { kind: "stalker", x: 3, z: -33 },
        { kind: "husk", x: 0, z: -28 },
        { kind: "husk", x: 2, z: -36 },
      ],
    },
    {
      id: "overpass",
      zTrigger: -42,
      message: "Hold the overpass",
      enemies: [
        { kind: "stalker", x: -3, z: -50 },
        { kind: "stalker", x: 3, z: -52 },
        { kind: "husk", x: 0, z: -48 },
        { kind: "brute", x: 0, z: -58 },
        { kind: "husk", x: -2.5, z: -56 },
        { kind: "husk", x: 2.8, z: -55 },
      ],
    },
    {
      id: "atrium",
      zTrigger: -64,
      message: "Atrium — heavy units",
      enemies: [
        { kind: "brute", x: -4, z: -74 },
        { kind: "brute", x: 5, z: -76 },
        { kind: "husk", x: -2, z: -70 },
        { kind: "husk", x: 2, z: -80 },
        { kind: "stalker", x: 0, z: -78 },
        { kind: "stalker", x: -5, z: -82 },
      ],
    },
    {
      id: "gate",
      zTrigger: -86,
      message: "Void Gate — kill the Harbinger",
      enemies: [
        { kind: "harbinger", x: 0, z: -102 },
        { kind: "husk", x: -6, z: -98 },
        { kind: "husk", x: 6, z: -98 },
        { kind: "stalker", x: -4, z: -104 },
        { kind: "stalker", x: 4, z: -104 },
        { kind: "brute", x: 0, z: -93.6 },
      ],
    },
  ];

  return {
    name: "Ashfall Gate",
    spawn: { x: 0, y: 0, z: 8 },
    boxes,
    spawners,
    furniture,
    lamps: [
      [-12, 2],
      [12, -5],
      [-7, -20],
      [7, -32],
      [-7, -45],
      [11.8, -70],
      [-11.8, -79],
      [-13, -93],
      [13, -93],
    ] as [number, number][],
    rubble: [
      [-6, 6],
      [7, 5],
      [-5, -14],
      [4.5, -20],
      [-4, -36],
      [5, -46],
      [-6, -66],
      [6, -84],
      [-7, -100],
      [3, -8],
      [-4.5, -62],
      [-15, -6],
      [15, 10],
      [9, -98],
    ] as [number, number][],
    /** Burning oil drums: light + atmosphere, no collision. */
    barrels: [
      [-7.2, 3],
      [7.4, -12],
      [-6.8, -29],
      [6.5, -47],
      [-7, -69],
      [7.2, -90],
    ] as [number, number][],
    /** Volatile fuel barrels: shoot them to detonate. */
    explosives: [
      [-2.6, -8.2],
      [4.4, -10.5],
      [-5.6, -21],
      [5.4, -31],
      [-0.6, -37.5],
      [-6.2, -51.5],
      [6.4, -58],
      [-8.5, -75.5],
      [8.2, -72],
      [2.8, -80.6],
      [-11.5, -96.5],
      [11.5, -99],
      [3.5, -90.5],
    ] as [number, number][],
    /** Void barriers hold each sector shut until its pack is dead. */
    barriers: [
      { z: -13, x0: -8, x1: 8, after: "plaza" },
      { z: -41, x0: -8, x1: 8, after: "street" },
      { z: -62, x0: -8, x1: 8, after: "overpass" },
      { z: -85, x0: -13, x1: 13, after: "atrium" },
    ] as Barrier[],
    gate: { x: 0, z: -107.4 },
  };
}

export type Level = ReturnType<typeof buildLevel>;
