// How the goo holds itself as each creature. A pose is a list of rounds (x, y,
// radius) that the goo's own rounds pour into, drawn facing right, with 0, 0 on
// the ground under the middle of the body and y pointing down.
export type Spot = [x: number, y: number];
export type Round = [x: number, y: number, radius: number];

export type Mood = {
  time: number;
  // How far through its walk it is, and how much it is walking, 0 to 1.
  stride: number;
  walk: number;
  // Each 0 to 1.
  sit: number;
  sleep: number;
  headDown: number;
  hide: number;
  crouch: number;
  leap: number;
  wing: number;
  dive: number;
  // How fast it is falling, in pixels a second.
  fall: number;
  stalking: boolean;
  // Which way it looks, -1 to 1.
  look: { x: number; y: number };
};

export type Pose = {
  rounds: Round[];
  eyes: Spot[];
  mouth: Spot;
  nose?: Spot;
  // Parts drawn in characters over the goo.
  shell?: Spot;
  muzzle?: Spot;
  tips?: Spot[];
  mane?: Spot[];
  tail?: Spot[];
  horn?: Spot[];
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const blend = (a: Round, b: Round, t: number): Round => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
const count = (n: number) => Array.from({ length: n }, (_, i) => i);
const steps = (n: number) => count(n).map((i) => i + 1);
const lower = (rounds: Round[], by: number) =>
  rounds.map(([x, y, r]): Round => [x, y * (1 - by), r]);

// The cat's body, which the fox shares: standing, sitting, or curled up.
function feline(mood: Mood) {
  const { sit, sleep, walk, stride, headDown, look } = mood;
  const standing: Round[] = [
    [-17, -27, 13],
    [0, -28, 12],
    [16, -29, 13],
    [30, -47, 15.5],
  ];
  const sitting: Round[] = [
    [-9, -15, 16],
    [-3, -26, 14],
    [6, -36, 12],
    [13, -57, 15.5],
  ];
  const curled: Round[] = [
    [-14, -13, 14],
    [-1, -14, 14.5],
    [11, -12, 12],
    [23, -15, 14.5],
  ];
  const bob = Math.sin(stride * 2) * 1.4 * walk;
  const body = standing.map((round, i): Round => {
    const [x, y, r] = blend(blend(round, sitting[i], sit), curled[i], sleep);
    return [x, y + bob, r];
  });
  const [x, y, r] = body[3];
  const head: Round = [x + headDown * 7 + look.x * 3, y + headDown * 24 + look.y * 5, r];
  body[3] = head;

  const feet: { x: number; phase: number; sit: Round; sleep: Round }[] = [
    { x: 17, phase: 0, sit: [14, -4.5, 5], sleep: [14, -5, 5] },
    { x: 13, phase: 3.14, sit: [9, -4.5, 5], sleep: [7, -5, 5] },
    { x: -17, phase: 3.3, sit: [1, -4.5, 5], sleep: [-3, -5, 5] },
    { x: -21, phase: 0.2, sit: [-6, -4.5, 5], sleep: [-12, -5, 5] },
  ];
  const legs = feet.flatMap((leg, i): Round[] => {
    const moving = walk * (1 - sit) * (1 - sleep);
    const reach = mood.leap * (i < 2 ? 11 : -12);
    const step: Round = [
      leg.x + Math.sin(stride + leg.phase) * 9 * moving + reach,
      -4.5 - Math.max(0, Math.cos(stride + leg.phase)) * 6 * moving - mood.leap * 4,
      5,
    ];
    const foot = blend(blend(step, leg.sit, sit), leg.sleep, sleep);
    const hip = i < 2 ? body[2] : body[0];
    return [
      [lerp(hip[0] + (i % 2 ? -2 : 3), foot[0], 0.55), lerp(hip[1], foot[1], 0.55), 5.2],
      foot,
    ];
  });
  return { body, head, legs };
}

function cat(mood: Mood): Pose {
  const { time, sit, sleep } = mood;
  const { body, head, legs } = feline(mood);
  const [hx, hy] = head;
  const tail = steps(6).map((t): Round => {
    const sway = Math.sin(time * (mood.stalking ? 6 : 2.2) - t * 0.55) * t * 0.9;
    const up: Round = [-27 - t * 4.1 + sway * 0.4, -31 - t * t * 0.8 + sway * 0.7, 5 - t * 0.12];
    const curl = t > 3 ? (t - 3) * 3.4 + sway * 0.6 : 0;
    const down: Round = [-20 - t * 4.4, -6 - curl, 4.9 - t * 0.12];
    return blend(blend(up, down, sit), [-24 + t * 7, -5, 4.2], sleep);
  });
  const ear = (x: number, side: number): Round[] => [
    [hx + x, hy - 13, 5.4],
    [hx + x + side * 1.5, hy - 18.5, 3.4],
    [hx + x + side * 2.4, hy - 23, 1.7],
  ];
  return {
    rounds: [...body, ...legs, ...tail, ...ear(-9, -1), ...ear(8, 1)],
    eyes: [
      [hx - 3, hy - 2],
      [hx + 9, hy - 2],
    ],
    nose: [hx + 3.5, hy + 5],
    mouth: [hx + 10, hy + 4],
  };
}

function bunny({ time, leap, fall, headDown, look }: Mood): Pose {
  const tilt = Math.max(-1, Math.min(1, -fall / 300)) * leap;
  const hx = 19 + leap * 4 + look.x * 3 + headDown * 5;
  const hy = -37 - leap * 2 + headDown * 17 + look.y * 4;
  const ear = (x: number, phase: number) =>
    steps(4).map((t): Round => {
      const back = 0.25 + leap * 0.75 + headDown * 0.3 + Math.sin(time * 1.7 + phase) * 0.08;
      const r = t === 4 ? 3.2 : 4.3;
      return [hx + x - Math.sin(back) * t * 7.6, hy - 9 - Math.cos(back) * t * 7.6, r];
    });
  return {
    rounds: [
      [-10 - leap * 4, -18 - tilt * 4, 17 + Math.sin(time * 3) * 0.5],
      [4, -20, 14],
      [hx, hy, 13.5],
      [hx + 4, hy + 5, 9],
      [-28 - leap * 4, -19 - tilt * 5, 6.5],
      [-9 - leap * 13, -6 + leap * 2, 6.5],
      [1 - leap * 20, -4 + leap * 3, 4.6],
      [-14 - leap * 10, -9, 7],
      [13 + leap * 9, -9 - leap * 2, 4.6],
      [16 + leap * 12, -4 - leap * 3, 4.2],
      [9 + leap * 8, -4 - leap * 2, 4],
      ...ear(-5, 0),
      ...ear(4, 1),
    ],
    eyes: [
      [hx - 1, hy - 1],
      [hx + 9, hy - 1],
    ],
    nose: [hx + 5, hy + 5 + (Math.sin(time * 9) > 0.6 ? -1 : 0)],
    mouth: [hx + 11, hy + 5],
  };
}

function frog({ time, leap, crouch, look }: Mood): Pose {
  const breath = Math.sin(time * 2.6) * (1 - leap);
  const hx = 12 + look.x * 2;
  const hy = -20 + crouch * 5 + look.y * 2;
  return {
    rounds: [
      [-12, -13 + crouch * 2, 12],
      [2, -14 + crouch * 2, 13.5 + breath * 0.5],
      [hx - 5, hy, 12],
      [hx + 8, hy + 1, 11.5 + Math.max(0, breath) * 1.5],
      [hx - 10, hy - 18, 7.4],
      [hx + 10, hy - 18, 7.4],
      [-19 - leap * 6, -11, 9.5],
      [-9 - leap * 18, -4 - leap * 2, 4.6],
      [-17 - leap * 20, -3.5, 4.4],
      [-24 - leap * 17, -3.5, 3.6],
      [14 + leap * 8, -8, 4.6],
      [17 + leap * 12, -4 - leap * 3, 4.2],
      [23 + leap * 11, -3.5 - leap * 3, 3.4],
      [8 + leap * 8, -4 - leap * 2, 4],
    ],
    eyes: [
      [hx - 10, hy - 19],
      [hx + 10, hy - 19],
    ],
    mouth: [hx + 1, hy + 2],
  };
}

function snail({ time, walk, hide, headDown, look }: Mood): Pose {
  const out = 1 - hide;
  const wave = (t: number) => Math.sin(time * 4 - t) * walk;
  const stretch = 1 + 0.06 * Math.sin(time * 4) * walk;
  const foot = count(8).map((t): Round => {
    const x = lerp(-6, -34 + t * 8.6, 0.25 + 0.75 * out) * stretch;
    return [x, -6 + wave(t), t === 0 ? 3.6 : 6.4];
  });
  const hx = lerp(6, 35, out) + look.x * 2;
  const hy = lerp(-14, -27, out) + look.y * 3 + headDown * 12;
  const stalk = (x: number, phase: number) =>
    steps(3).map((t): Round => [
      hx + x * t * 0.42 + Math.sin(time * 1.6 + phase) * t * 0.5 + look.x * t * 1.3,
      hy - 5 - t * 6.6 * out + look.y * t,
      t === 3 ? 4.6 * out + 0.5 : 2.4,
    ]);
  const near = stalk(-7, 0);
  const far = stalk(12, 2);
  const shellY = -29 + wave(2) * 0.6;
  return {
    rounds: [
      [-7, shellY, 21],
      [-13, -22, 16],
      ...foot,
      [lerp(4, 26, out), lerp(-12, -13, out), 7],
      [lerp(5, 32, out), lerp(-13, -20, out), 7],
      [hx, hy, 8.5],
      ...near,
      ...far,
    ],
    eyes:
      out > 0.6
        ? [
            [near[2][0], near[2][1]],
            [far[2][0], far[2][1]],
          ]
        : [],
    mouth: [hx + 8, hy + 3],
    shell: [-7, shellY - 1],
  };
}

function dragon({ time, stride, walk, wing, sit, sleep, headDown, look }: Mood): Pose {
  const breath = Math.sin(time * 2) * 0.6;
  const lift = wing * Math.sin(time * 9 + 1) * 2.5;
  const hx = 29 + look.x * 3 + headDown * 4;
  const hy = -51 + look.y * 5 + headDown * 14 - sit * (1 - wing) * 2;
  const neck = (t: number, r: number): Round => [lerp(13, hx - 4, t), lerp(-27, hy + 6, t), r];
  const legs = [
    { x: 12, phase: 0 },
    { x: -13, phase: 3.14 },
  ].flatMap(({ x, phase }): Round[] => {
    const moving = walk * (1 - wing);
    const near = stride + phase;
    const far = near + 3.14;
    const fx = x + Math.sin(near) * 8 * moving - wing * 9;
    const fy = -4.5 - Math.max(0, Math.cos(near)) * 5 * moving - wing * 2;
    return [
      [lerp(x - 2, fx, 0.5), -11, 6.6],
      [fx, fy, 5.4],
      [fx + 6 - wing * 3, fy + 1, 3.6],
      [
        x + Math.sin(far) * 8 * moving - 4 - wing * 8,
        -5 - Math.max(0, Math.cos(far)) * 5 * moving,
        4.8,
      ],
    ];
  });
  const tail = steps(6).map((t): Round => {
    const rise = t > 3 ? (t - 3) ** 2 * 1.5 : 0;
    return [
      -18 - t * 6.6,
      -17 + Math.sin(time * 2.2 - t * 0.6) * t * 0.8 - rise + t * 1.2,
      9.2 - t,
    ];
  });
  const [ex, ey] = tail[5];
  const flying = wing > 0;
  const beat = flying ? Math.sin(time * 15) * 0.85 + 0.35 : 1.05 + Math.sin(time * 1.4) * 0.05;
  const span = lerp(6, 10.5, wing);
  const fan = (x: number, size: number, turn: number) =>
    steps(5).flatMap((t): Round[] => {
      const wx = x - Math.cos(beat + turn) * t * span * size - (flying ? 0 : t * 1.2);
      const wy = -33 - Math.sin(beat + turn) * t * span * size;
      if (t < 2) return [[wx, wy, 5]];
      return [
        [wx, wy, 4.6],
        [wx - 6 + t * 0.4, wy + 8 * size, 5.6 - t * 0.35],
      ];
    });
  const rounds: Round[] = [
    [-12, -21 + breath, 13],
    [1, -21 + breath, 13.5],
    [11, -26, 10.5],
    neck(0.3, 8),
    neck(0.7, 7.4),
    [hx, hy, 11.5],
    [hx + 10, hy + 4, 8],
    [hx - 6, hy - 12, 3.4],
    [hx - 10, hy - 18, 2.3],
    [hx + 3, hy - 12, 3.4],
    [hx + 1, hy - 19, 2.3],
    ...legs,
    ...tail,
    [ex - 6, ey - 6, 4],
    [ex - 7, ey + 4, 4],
    [ex - 11, ey - 1, 3],
    ...fan(3, 1, 0),
    ...(wing > 0.3 ? fan(9, 0.8, 0.3) : []),
  ];
  return {
    rounds: lower(rounds, sleep * 0.36).map(([x, y, r]): Round => [x, y + lift, r]),
    eyes: [
      [hx - 1, hy - 2],
      [hx + 9, hy - 2],
    ],
    mouth: [hx + 18, hy + 6],
  };
}

function unicorn({ time, stride, walk, leap, sleep, headDown, look }: Mood): Pose {
  const gallop = stride * 0.8;
  const bob = Math.sin(gallop * 2) * 1.6 * walk;
  const hx = 31 + look.x * 2 + headDown * 7;
  const hy = -66 + look.y * 3 + headDown * 27 + bob;
  const legs = [
    { x: 15, phase: 0 },
    { x: 10, phase: 2.6 },
    { x: -15, phase: 3.3 },
    { x: -20, phase: 0.5 },
  ].flatMap(({ x, phase }, i): Round[] => {
    const swing = Math.sin(gallop + phase) * 12 * walk + leap * (i < 2 ? 17 : -17);
    const up = Math.max(0, Math.cos(gallop + phase)) * 8 * walk + leap * 9;
    return [
      [x + swing * 0.25, -27 + bob, 6],
      [x + swing * 0.6 + up * (i < 2 ? 0.3 : -0.2), -15.5 - up * 0.5, 5.1],
      [x + swing, -5 - up, 5],
    ];
  });
  const mane = count(6).map((t): Spot => [
    lerp(hx - 8, 9, t / 5) + Math.sin(time * 3 - t) * 1.2 * (1 + walk) - walk * t * 0.9,
    lerp(hy - 9, -46 + bob, t / 5),
  ]);
  const tail = count(6).map((t): Spot => [
    -29 - t * (1.8 + walk * 2.6 + leap * 3),
    -42 +
      bob +
      t * t * (1.35 - walk * 0.7 - leap * 0.8) +
      Math.sin(time * 3 - t * 0.7) * (1 + t * 0.4),
  ]);
  const horn: Spot[] = [
    [hx + 5, hy - 11],
    [hx + 8, hy - 17.5],
    [hx + 11, hy - 24],
    [hx + 14, hy - 30.5],
  ];
  const low = sleep * 0.42;
  const settle = (spots: Spot[]) => spots.map(([x, y]): Spot => [x, y * (1 - low)]);
  return {
    rounds: lower(
      [
        [-17, -39 + bob, 12.5],
        [-2, -39 + bob, 11.5],
        [13, -41 + bob, 12],
        [lerp(18, hx - 4, 0.25), lerp(-48, hy + 6, 0.3), 9.4],
        [lerp(18, hx - 4, 0.7), lerp(-48, hy + 6, 0.75), 8.2],
        [hx, hy, 9.8],
        [hx + 7, hy + 4, 7.4],
        [hx + 13, hy + 8, 6],
        [hx - 5, hy - 10, 3.4],
        [hx - 6, hy - 15, 2.2],
        [...horn[0], 2.8],
        [...horn[1], 2.3],
        ...legs,
        ...tail.slice(0, 5).map(([x, y], i): Round => [x, y, 4.4 - i * 0.3]),
      ],
      low,
    ),
    eyes: settle([[hx + 3, hy - 1]]),
    mouth: [hx + 14, hy + 9],
    mane: settle(mane),
    tail: settle(tail),
    horn: settle(horn),
  };
}

function fox(mood: Mood): Pose {
  const { time, sit, sleep, walk } = mood;
  const { body, head, legs } = feline(mood);
  const [hx, hy] = head;
  body[3] = [hx, hy, 14];
  const x = lerp(lerp(-24, -15, sit), -20, sleep);
  const y = lerp(lerp(-28, -17, sit), -10, sleep);
  const first = lerp(lerp(1.45, 1.3, sit), 2.3, sleep);
  const apart = lerp(lerp(0.225, 0.235, sit), 0.1, sleep);
  const reach = lerp(15.5, 11, sleep);
  const tails = count(9).map((i) => {
    const angle = first + i * apart + Math.sin(time * 1.7 + i * 0.5) * 0.05 * (1 + walk);
    return [4, 4.4, 3.6].map((r, t): Round => {
      const far = 8 + (t + 1) * reach;
      return [x + Math.cos(angle) * far, y - Math.sin(angle) * far, r];
    });
  });
  const ear = (dx: number, side: number): Round[] => [
    [hx + dx, hy - 13, 5.6],
    [hx + dx + side * 2.5, hy - 22, 3.2],
  ];
  return {
    rounds: [
      ...body,
      [hx + 12, hy + 5, 6.6],
      ...legs,
      ...ear(-8, -1),
      ...ear(7, 1),
      ...tails.flat(),
    ],
    eyes: [
      [hx - 2, hy - 2],
      [hx + 9, hy - 2],
    ],
    mouth: [hx + 10, hy + 4],
    muzzle: [hx + 17, hy + 5],
    tips: tails.map(([, , [tx, ty]]): Spot => [tx, ty]),
  };
}

function nessie({ time, stride, walk, dive, headDown, look }: Mood): Pose {
  const roll = time * 2.4 + stride;
  const hx = 34 + look.x * 3;
  const hy = -50 + look.y * 4 + Math.sin(time * 1.8) * 1.5 + headDown * 26;
  const hump = (x: number, r: number, i: number): Round[] => {
    const y = -r * 0.62 + Math.sin(roll - i * 1.1) * 4 * (0.5 + walk * 0.5);
    return [
      [x - 3, y, r * 0.86],
      [x + 3, y, r * 0.86],
      [x, y - 3, r * 0.86],
    ];
  };
  const rounds: Round[] = [
    [17, -1, 10],
    [19, -11, 8.6],
    [21, -21, 7.8],
    [23, -31, 7.3],
    [27, -41, 7.4],
    [hx, hy, 10],
    [hx + 10, hy + 3, 7.2],
    [hx - 4, hy - 11, 2.8],
    [hx + 4, hy - 11, 2.8],
    ...hump(-12, 17, 0),
    ...hump(-48, 14.5, 1),
    ...hump(-78, 11, 2),
    [-99, -4 + Math.sin(roll - 3.6) * 3, 5],
    [-105, -13 + Math.sin(roll - 4) * 4, 3.6],
  ];
  return {
    // The ground hides whatever is below it.
    rounds: rounds.map(([x, y, r]): Round => [x, y + dive * 92, r]),
    eyes:
      dive > 0.2
        ? []
        : [
            [hx - 1, hy - 2],
            [hx + 8, hy - 2],
          ],
    mouth: [hx + 15, hy + 5],
  };
}

// gait: how it gets about. size: against the cat's.
export const CREATURES = {
  cat: { pose: cat, gait: 'walk', size: 1, speed: 120, run: 250 },
  bunny: { pose: bunny, gait: 'hop', size: 1, speed: 0, run: 0 },
  frog: { pose: frog, gait: 'hop', size: 1, speed: 0, run: 0 },
  snail: { pose: snail, gait: 'slide', size: 1, speed: 46, run: 74 },
  dragon: { pose: dragon, gait: 'walk', size: 0.98, speed: 90, run: 250 },
  unicorn: { pose: unicorn, gait: 'walk', size: 0.92, speed: 190, run: 330 },
  fox: { pose: fox, gait: 'walk', size: 1, speed: 120, run: 250 },
  nessie: { pose: nessie, gait: 'slide', size: 1.12, speed: 85, run: 170 },
} as const;
export type Kind = keyof typeof CREATURES;
export const KINDS = Object.keys(CREATURES) as Kind[];
