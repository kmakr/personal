// The plants in the garden: ferns, flowers and seed heads written in
// characters, on the same grid of cells as the goo. They grow where something
// is sown, sway, lean away from whoever walks past, and wilt in the end.
export const CELL = { width: 5, height: 8 };
export const ROWS = 33;
// The ground, in rows from the garden's top.
export const GROUND = ROWS - 1;
// Coral, blue, amber and green: the colours of the links above.
export const TINTS = [
  [255, 133, 107],
  [122, 190, 255],
  [255, 178, 82],
  [122, 214, 128],
];

export type Plant = {
  // In cells.
  column: number;
  height: number;
  age: number;
  life: number;
  kind: 'daisy' | 'fern' | 'tulip' | 'seeds';
  tint: number[];
  seed: number;
  bend: number;
  bending: number;
  burnt: boolean;
};

export const clamp = (x: number, low = 0, high = 1) => Math.max(low, Math.min(high, x));
export const between = (a: number, b: number) => a + Math.random() * (b - a);
// The same number every time for the same place.
export const hash = (i: number, j = 0) => {
  const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const WILT = 2.5;
const SHAPES = ['daisy', 'fern', 'tulip', 'seeds'] as const;

export function createPlants() {
  let plants: Plant[] = [];
  let columns = 0;

  const make = (column: number, age = 0): Plant => ({
    column,
    age,
    height: between(6, 14),
    life: between(13, 22),
    kind: SHAPES[Math.floor(Math.random() * SHAPES.length)],
    tint: TINTS[Math.floor(Math.random() * TINTS.length)],
    seed: between(0, 9),
    bend: 0,
    bending: 0,
    burnt: false,
  });
  const fade = (i: number) => clamp(Math.min(i, columns - 1 - i) / (columns * 0.13));

  return {
    // A garden of a new width starts over, already partly grown.
    resize(next: number) {
      if (next === columns) return;
      columns = next;
      plants = Array.from({ length: Math.max(4, Math.floor(columns / 11)) }, () =>
        make(between(0.12, 0.88) * columns, between(1, 9)),
      );
    },
    // Something new grows here, or what already does lives longer.
    sow(x: number) {
      const column = x / CELL.width;
      if (column < 6 || column > columns - 6) return;
      const close = plants.find((p) => Math.abs(p.column - column) < 3.6 && p.age < p.life);
      if (close) close.life = Math.max(close.life, close.age + 9);
      else if (plants.length < columns / 3.6) plants.push(make(column));
    },
    remove(plant: Plant) {
      plants = plants.filter((p) => p !== plant);
    },
    has: (plant: Plant) => plants.includes(plant) && plant.age < plant.life,
    all: () => plants,
    // One in full bloom, away from x.
    pick(x: number) {
      const ready = plants.filter(
        (p) => p.age > 1.5 && p.age < p.life - 3 && Math.abs(p.column * CELL.width - x) > 55,
      );
      return ready[Math.floor(Math.random() * ready.length)] as Plant | undefined;
    },
    step(
      delta: number,
      time: number,
      visitor: { x: number; height: number } | null,
      wanted: Plant | null,
    ) {
      for (const p of plants) {
        p.age += delta;
        let to = 0.12 * Math.sin(time * 1.1 + p.seed) + clamp((p.age - p.life) / WILT) * 1.2;
        const away = visitor ? p.column * CELL.width - visitor.x : 0;
        if (visitor && p === wanted) to -= (Math.sign(away) || 1) * 0.35;
        else if (visitor && Math.abs(away) < 55 && visitor.height < (p.height + 5) * CELL.height) {
          to += (Math.sign(away) || 1) * (1 - Math.abs(away) / 55) * 1.1;
        }
        p.bending += ((to - p.bend) * 40 - p.bending * 6) * delta;
        p.bend += p.bending * delta;
      }
      plants = plants.filter((p) => p.age < p.life + WILT);
      // A thin garden seeds itself.
      if (plants.length < columns / 11 && Math.random() < delta * 1.5) {
        this.sow(between(0.1, 0.9) * columns * CELL.width);
      }
    },
    draw(ctx: CanvasRenderingContext2D, ink: number[], dark: boolean) {
      const put = (i: number, j: number, character: string, alpha: number, color = ink) => {
        const column = Math.round(i);
        if (column < 0 || column >= columns) return;
        ctx.fillStyle = `rgba(${color.join()}, ${alpha})`;
        ctx.fillText(character, (column + 0.5) * CELL.width, (Math.round(j) + 0.5) * CELL.height);
      };
      for (let i = 0; i < columns; i++) {
        if (hash(i, 1) >= fade(i) * 0.8) continue;
        put(i, GROUND, '.,-:'[Math.floor(hash(i, 2) * 4)], 0.25 + 0.25 * hash(i, 3));
      }

      const base = GROUND - 1;
      for (const p of plants) {
        const grown = 1 - Math.exp(-p.age * 1.5) * (1 + p.age * 0.6);
        const wilted = clamp((p.age - p.life) / WILT);
        const height = p.height * grown * (1 - wilted * 0.75);
        const alpha = 1 - wilted;
        let i = p.column;
        for (let k = 0; k < height; k++) {
          const up = k / Math.max(6, height);
          const before = i;
          i = p.column + Math.sin(p.bend * up * 1.2 + Math.sin(p.seed) * up * 0.35) * k * 1.3;
          const lean = i - before;
          put(i, base - k, lean > 0.5 ? '/' : lean < -0.5 ? '\\' : '|', 0.68 * alpha);
          if (k < 2 || k >= height - 2) continue;
          if (p.kind === 'fern') {
            for (let q = 1; q <= (1 - k / height) * 3.4; q++) {
              const rise = q > 1 ? 1 : 0;
              put(i + q, base - k - rise, '/', 0.5 * alpha);
              put(i - q, base - k - rise, '\\', 0.5 * alpha);
            }
          } else if ((k + Math.floor(p.seed)) % 4 === 0) {
            const side = (k >> 2) % 2 ? 1 : -1;
            put(i + side, base - k, side > 0 ? '/' : '\\', 0.6 * alpha);
            put(i + side * 2, base - k - 1, '0', 0.6 * alpha);
          }
        }

        const bloom = clamp((p.age - 1.2) * 1.1) * alpha;
        if (p.kind === 'fern' || bloom <= 0) continue;
        const top = base - height;
        const tint = dark ? p.tint : p.tint.map((c) => Math.round(c * 0.86));
        if (p.kind === 'daisy') {
          for (let a = -3; a <= 3; a++) {
            for (let b = -2; b <= 2; b++) {
              const far = Math.hypot(a * CELL.width, b * CELL.height);
              const angle = Math.atan2(b * CELL.height, a * CELL.width);
              if (far < 4 * bloom) put(i + a, top - 1 + b, '@', 0.95);
              else if (far < (13 + 3.5 * Math.cos(angle * 5)) * bloom) {
                put(i + a, top - 1 + b, far < 10 ? '8' : '0', 1, tint);
              }
            }
          }
        } else if (p.kind === 'tulip') {
          const wide = Math.round(2 * bloom);
          for (let a = -wide; a <= wide; a++) {
            if (Math.abs(a) < 2) put(i + a, top, a ? '0' : '8', 1, tint);
            put(i + a, top - 1, '8', 1, tint);
            if (a % 2 === 0) put(i + a, top - 2, a ? '0' : '8', 1, tint);
          }
        } else {
          for (let a = 0; a < 14 * bloom; a++) {
            const far = Math.sqrt(a) * 4.2;
            put(
              i + (Math.cos(a * 2.4) * far) / CELL.width,
              top - 1 + (Math.sin(a * 2.4) * far) / CELL.height,
              a < 3 ? '#' : a % 3 ? ':' : '+',
              0.75,
            );
          }
        }
      }
    },
  };
}
