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
