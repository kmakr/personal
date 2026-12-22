// The garden at the foot of the homepage. When the goo comes near, or is left
// alone with the garden in view, it pours itself into one of eight creatures, at
// random. The creature follows the pointer, can be
// petted, and otherwise keeps busy: things grow where it walks. Every few
// seconds it melts into another. When the pointer leaves the garden it goes back
// to being goo.
//
// The body is the goo's own (pour() moves its rounds into a pose), so this only
// draws the plants, behind it, and small details such as eyes, over it.
import { CREATURES, KINDS, type Kind, type Pose, type Round, type Spot } from './creature-poses';
import {
  CELL,
  GROUND,
  ROWS,
  TINTS,
  between,
  clamp,
  createPlants,
  hash,
  type Plant,
} from './garden-plants';

type Point = { x: number; y: number };
type Bit = Point & {
  vx: number;
  vy: number;
  age: number;
  life: number;
  kind: 'heart' | 'sleep' | 'crumb' | 'fire' | 'puff' | 'slime' | 'rainbow';
};
type Act =
  'idle' | 'follow' | 'stalk' | 'sniff' | 'nibble' | 'toast' | 'soar' | 'go' | 'sit' | 'sleep';

export type Garden = ReturnType<typeof createGarden>;

const LIGHT = [245, 245, 243];
const EMBER = [230, 85, 55];
// How long it keeps one form, and how long it takes to melt into the next, in
// seconds.
const KEEP = 5;
const MELT = 0.8;
const ease = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const toward = (delta: number, rate: number) => Math.min(1, delta * rate);

// Deals the creatures in a shuffled order, all eight before any comes again.
function createDeck() {
  let deck: Kind[] = [];
  return (now?: Kind) => {
    if (!deck.length) {
      deck = [...KINDS];
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
      // Not the same one twice running, across two deals.
      if (deck[deck.length - 1] === now) deck.reverse();
    }
    return deck.pop() ?? KINDS[0];
  };
}

export function createGarden(bed: HTMLElement, still: boolean, darkPaper: MediaQueryList) {
  // ?creature=dragon keeps to one.
  const asked = new URLSearchParams(location.search).get('creature');
  const only = KINDS.find((name) => name === asked);
  const deal = createDeck();
  let kind = only ?? deal();
  let { pose: strike, gait, size, speed, run } = CREATURES[kind];
  const back = document.createElement('canvas');
  const front = document.createElement('canvas');
  back.className = 'garden-plants';
  front.className = 'garden-details';
  const contexts = [back.getContext('2d'), front.getContext('2d')];
  if (!contexts[0] || !contexts[1]) return null;
  const behind: CanvasRenderingContext2D = contexts[0];
  const over: CanvasRenderingContext2D = contexts[1];
  bed.append(back);
  document.body.append(front);

  const plants = createPlants();
  let time = 3;
  // The garden in the window: its left, top and width, and the ground.
  let left = 0;
  let top = 0;
  let width = 0;
  let ground = 0;
  let seen = false;
  let grow = 1;

  // --- The creature ------------------------------------------------------------
  const it = {
    x: 0,
    // Up is negative, and 0 is on the ground.
    y: 0,
    vx: 0,
    vy: 0,
    facing: 1,
    // facing, eased, so it turns around rather than flipping.
    turn: 1,
    formed: 0,
    here: false,
    act: 'idle' as Act,
    left: 1,
    goal: 0,
    plant: null as Plant | null,
    airborne: false,
    walking: false,
    rest: 0,
    step: 0,
    squash: 0,
    happy: 0,
    blink: 2,
    leaps: 0,
    hiding: 0,
    fire: 0,
    aim: null as Point | null,
    tongue: 0,
    catching: { x: 0, y: 0 },
    // Vanishing or diving, and where it comes back.
    vanish: 0,
    under: 0,
    next: 0,
    soarFrom: 0,
    // How long it has had this form, and what it is melting from.
    kept: 0,
    melting: 0,
    was: [] as Round[],
  };
  const mood = {
    time,
    stride: 0,
    walk: 0,
    sit: 0,
    sleep: 0,
    headDown: 0,
    hide: 0,
    crouch: 0,
    leap: 0,
    wing: 0,
    dive: 0,
    fall: 0,
    stalking: false,
    look: { x: 0, y: 0 },
  };
  let pose: Pose = strike(mood);
  let bits: Bit[] = [];
  let sowing: { x: number; wait: number }[] = [];
  const butterfly = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    to: { x: 0, y: 0 },
    wait: 0,
    gone: 0,
    tint: TINTS[0],
  };

  // How far from the ends it stays. Nessie is long.
  const margin = () => Math.min(kind === 'nessie' ? 170 : 55, width * 0.3);
  const inside = (x: number) => clamp(x, left + margin(), left + width - margin());
  const somewhere = () => left + between(0.12, 0.88) * width;
  const at = ([x, y]: Spot): Point => ({
    x: it.x + x * it.turn * grow,
    y: ground + it.y + y * grow,
  });
  const plantX = (plant: Plant) => left + plant.column * CELL.width;
  const sow = (x: number) => plants.sow(x - left);
  const add = (name: Bit['kind'], x: number, y: number, vx = 0, vy = 0, life = 1.8, age = 0) =>
    bits.push({ kind: name, x, y, vx, vy, life, age });

  function measure() {
    const box = bed.getBoundingClientRect();
    const columns = Math.floor(
      (Math.min(innerWidth, box.right + 70) - Math.max(0, box.left - 70)) / CELL.width,
    );
    width = columns * CELL.width;
    left = Math.round(box.left + box.width / 2 - width / 2);
    top = box.top;
    ground = top + GROUND * CELL.height - 2;
    grow = (innerWidth < 600 ? 1.05 : 1.38) * size;
    seen = top < innerHeight && box.bottom > 0;
    plants.resize(columns);
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const fit = (
      canvas: HTMLCanvasElement,
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
    ) => {
      if (canvas.width === Math.round(w * ratio) && canvas.height === Math.round(h * ratio)) return;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.scale(ratio, ratio);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${canvas === back ? 8 : 9}px ui-monospace, Menlo, monospace`;
    };
    fit(back, behind, width, ROWS * CELL.height);
    back.style.left = `${left - box.left}px`;
    if (seen) fit(front, over, innerWidth, innerHeight);
  }

  function jump(vx: number, up: number) {
    if (it.airborne) return;
    Object.assign(it, { airborne: true, vx, vy: -up, y: -0.1 });
    mood.sit = 0;
    mood.sleep = 0;
  }

  function puff() {
    for (let i = 0; i < 15; i++) {
      const x = it.x + between(-40, 40);
      add(
        'puff',
        x,
        ground - between(5, 90),
        between(-50, 50),
        between(-70, -5),
        0.9,
        between(-0.1, 0.1),
      );
    }
  }

  function vanishTo(x: number) {
    if (it.vanish > 0) return;
    it.vanish = 0.7;
    it.next = inside(x);
    puff();
  }

  function diveTo(x: number, seconds: number) {
    it.under = seconds;
    it.next = inside(x);
  }

  // The rounds as they stand, around the creature's own place, in pixels.
  const stance = () =>
    pose.rounds.map(([x, y, r]): Round => [x * it.turn * grow, y * grow, r * grow]);

  function change() {
    it.was = stance();
    kind = deal(kind);
    ({ pose: strike, gait, size, speed, run } = CREATURES[kind]);
    Object.assign(mood, { wing: 0, dive: 0, hide: 0, crouch: 0, headDown: 0 });
    Object.assign(it, {
      act: 'idle',
      left: MELT + 0.2,
      plant: null,
      leaps: 0,
      hiding: 0,
      rest: 0.5,
    });
    // Caught in the air, it falls as whatever it has become.
    Object.assign(it, { kept: 0, melting: MELT, happy: 0, airborne: it.y < 0 });
  }

  // What it does next, when nobody is playing with it.
  function decide() {
    const r = Math.random();
    const visit = (act: Act, seconds = 8) => {
      const plant = plants.pick(it.x - left);
      if (plant) Object.assign(it, { plant, act, left: seconds });
    };
    const cross = (seconds: number) => {
      const far = it.x > left + width / 2 ? 0.13 : 0.87;
      Object.assign(it, { act: 'go', goal: left + width * far, left: seconds });
    };
    Object.assign(it, { plant: null, act: 'sit', left: 2.5 });
    switch (kind) {
      case 'cat':
        if (r < 0.36 && !butterfly.gone) Object.assign(it, { act: 'stalk', left: 6 });
        else if (r < 0.76) visit('sniff');
        else if (r > 0.88) Object.assign(it, { act: 'sleep', left: 6 });
        break;
      case 'bunny':
        if (r < 0.65) visit('nibble', 7);
        else if (r < 0.85) Object.assign(it, { act: 'go', goal: somewhere(), left: 5 });
        break;
      case 'frog': {
        const goal = butterfly.gone || r > 0.85 ? somewhere() : butterfly.x;
        if (r > 0.5) Object.assign(it, { act: 'go', goal, left: 3 });
        break;
      }
      case 'snail':
        cross(9);
        break;
      case 'dragon':
        if (r < 0.4) visit('toast');
        else if (r < 0.78) Object.assign(it, { act: 'soar', soarFrom: time, left: 6 });
        else if (r > 0.88) Object.assign(it, { act: 'sleep', left: 5 });
        break;
      case 'unicorn':
        if (r < 0.55) visit('sniff');
        else if (r < 0.92) {
          cross(5);
          it.leaps = 1;
        }
        break;
      case 'fox':
        if (r < 0.4) visit('sniff');
        else if (r < 0.7) vanishTo(somewhere());
        else if (r > 0.82) Object.assign(it, { act: 'sleep', left: 5 });
        break;
      case 'nessie':
        if (r < 0.55) Object.assign(it, { act: 'go', goal: somewhere(), left: 6 });
        else diveTo(somewhere(), 1.5);
        break;
    }
  }

  // Beside a plant: smelling it, eating it, or setting it alight. Returns where
  // to stand and how far to lower the head.
  function tend(delta: number) {
    const { plant } = it;
    if (!plant || !plants.has(plant) || plant.burnt) {
      it.left = Math.min(it.left, 0.5);
      return { goal: it.x, headDown: 0 };
    }
    const x = plantX(plant);
    const side = it.x < x ? -1 : 1;
    const apart = it.act === 'toast' ? 108 : kind === 'unicorn' ? 64 : gait === 'walk' ? 52 : 44;
    const goal = inside(x + side * apart);
    const close = it.act === 'toast' ? 38 : 16;
    if (Math.abs(goal - it.x) >= close || it.airborne) return { goal, headDown: 0 };
    it.facing = -side;
    const tall = plant.height * CELL.height;
    if (it.act === 'toast') {
      it.aim = { x, y: ground - tall * 0.8 };
      if (it.fire <= 0) it.fire = 0.9;
      it.left = Math.min(it.left, 1.8);
      return { goal: it.x, headDown: 0 };
    }
    if (it.act === 'nibble') {
      plant.height -= delta * 3.1;
      it.left = Math.max(it.left, 0.4);
      if (Math.random() < delta * 12) {
        const mouth = it.x + it.facing * 32;
        add('crumb', mouth, ground - between(10, 26), between(-40, 40), between(-90, -20), 0.5);
      }
      if (plant.height < 2.2) {
        plants.remove(plant);
        Object.assign(it, { left: 0.5, happy: 1.3 });
      }
      return { goal: it.x, headDown: 0.75 };
    }
    // A flower that is smelled grows, and the fox's turn blue.
    plant.life = Math.max(plant.life, plant.age + 6);
    plant.height = Math.min(18, plant.height + delta * (kind === 'unicorn' ? 2 : 0.9));
    if (kind === 'fox') plant.tint = TINTS[1];
    it.left = Math.min(it.left, 3);
    if (Math.random() < delta * 1.1) add('heart', x + between(-8, 8), ground - tall - 14);
    return { goal: it.x, headDown: clamp(1 - (tall - 20) / 70) };
  }

  // The dragon's wings. Returns whether it is flying.
  function fly(delta: number, pointer: Point | null) {
    if (kind !== 'dragon') return false;
    let to: Point | null = null;
    if (pointer && pointer.y < ground - 120) {
      to = { x: pointer.x - it.facing * 30, y: pointer.y - ground + 75 };
    } else if (!pointer && it.act === 'soar') {
      const t = time - it.soarFrom;
      to = {
        x: left + width * (0.5 + 0.36 * Math.sin(t * 1.15)),
        y: -95 - 45 * Math.sin(t * 2.1),
      };
      if (Math.random() < delta * 0.25) it.fire = 0.5;
    }
    if (to) {
      it.airborne = false;
      it.vx += ((inside(to.x) - it.x) * 7 - it.vx * 3.6) * delta;
      it.vy += ((Math.min(-30, to.y) - it.y) * 9 - it.vy * 4) * delta;
      if (Math.abs(it.vx) > 25) it.facing = Math.sign(it.vx);
    } else if (it.y < 0) {
      it.vy = 95;
      it.vx *= Math.exp(-delta * 2);
    }
    const flying = !!to || it.y < 0;
    if (flying) {
      it.x += it.vx * delta;
      it.y = Math.min(0, it.y + it.vy * delta);
      if (it.y === 0 && !to) {
        it.airborne = false;
        it.vy = 0;
        it.squash = 0.7;
        sow(it.x);
      }
    }
    mood.wing = clamp(mood.wing + (flying ? 6 : -5) * delta);
    return flying;
  }

  // Fire, vanishing and diving. Returns whether it is busy with them.
  function magic(delta: number) {
    if (it.fire > 0) {
      it.fire -= delta;
      const mouth = at(pose.mouth);
      const aim = it.aim ?? { x: mouth.x + it.facing * 60, y: mouth.y + 16 };
      const angle = Math.atan2(aim.y - mouth.y, aim.x - mouth.x);
      for (let i = 0; i < 2; i++) {
        const a = angle + between(-0.2, 0.2);
        const v = between(230, 330);
        add('fire', mouth.x, mouth.y, Math.cos(a) * v, Math.sin(a) * v, between(0.35, 0.62));
      }
    } else it.aim = null;

    if (it.vanish > 0) {
      const before = it.vanish;
      it.vanish -= delta;
      if (before > 0.35 && it.vanish <= 0.35) {
        sow(it.x);
        Object.assign(it, { x: it.next, act: 'sit', left: 1.5 });
        it.facing = Math.random() < 0.5 ? -1 : 1;
        sow(it.x);
        puff();
      }
    }
    if (kind === 'nessie') {
      it.under -= delta;
      const before = mood.dive;
      if (it.under > 0 && before > 0.93) it.x += (it.next - it.x) * toward(delta, 5);
      mood.dive = clamp(before + (it.under > 0 ? 2.6 : -2.6) * delta);
      if (before < 0.6 !== mood.dive < 0.6) {
        for (let i = 0; i < 14; i++) {
          add(
            'crumb',
            it.x + between(-60, 50),
            ground - 2,
            between(-90, 90),
            between(-260, -90),
            0.9,
          );
        }
      }
    }
    if (kind === 'unicorn' && it.airborne) {
      add('rainbow', it.x - it.facing * 24, ground + it.y - 42, 0, 0, 1.6);
    }
    // Whatever burns falls, and the ash makes things grow.
    const flames = bits.filter((bit) => bit.kind === 'fire');
    for (const plant of flames.length ? plants.all() : []) {
      const x = plantX(plant);
      const head = ground - plant.height * CELL.height - 22;
      if (plant.burnt || !flames.some((f) => Math.abs(f.x - x) < 13 && f.y > head)) continue;
      plant.burnt = true;
      plant.life = Math.min(plant.life, plant.age + 0.25);
      sowing.push({ x, wait: 1.6 }, { x: x + between(-26, 26), wait: 2.2 });
    }
    return it.vanish > 0 || mood.dive > 0.05;
  }

  function move(delta: number, goal: number, pointer: Point | null, lowered: boolean) {
    const away = goal - it.x;
    const distance = Math.abs(away);
    const hurry = !!pointer && distance > 230;
    if (it.airborne) {
      it.vy += (kind === 'bunny' ? 1500 : 1250) * delta;
      it.y += it.vy * delta;
      it.x += it.vx * delta;
      if (it.y >= 0) {
        Object.assign(it, { y: 0, vx: 0, airborne: false, squash: 1 });
        it.rest = gait === 'walk' ? 0.25 : kind === 'bunny' ? 0.09 : between(0.35, 0.8);
        sow(it.x - it.facing * 18);
      }
      return false;
    }
    if (gait === 'walk') {
      if (it.leaps && distance > 200 && Math.abs(it.vx) > 120 && Math.random() < delta * 2.2) {
        jump(it.facing * 300, 470);
        it.leaps = 0;
      }
      it.walking = distance > (it.walking ? 10 : 34);
      if (it.walking) {
        const pace = hurry ? run : it.act === 'stalk' ? 95 : speed;
        it.vx += (clamp(away * 2.4, -1, 1) * pace - it.vx) * toward(delta, 7);
        it.facing = Math.sign(away);
      } else it.vx *= Math.exp(-delta * 10);
      it.x += it.vx * delta;
      mood.stride += (Math.abs(it.vx) * delta * 0.13) / grow;
      it.step += Math.abs(it.vx) * delta;
      if (it.step > 62) {
        it.step = 0;
        sow(it.x - it.facing * 20);
      }
      const above = pointer && pointer.y < ground - 105 && pointer.y > ground - 230;
      if (
        above &&
        distance < 34 &&
        (kind === 'cat' || kind === 'fox') &&
        Math.random() < delta * 0.8
      ) {
        jump((pointer.x - it.x) * 1.4, 430);
      }
      return !it.walking && !lowered;
    }
    if (gait === 'slide') {
      it.hiding -= delta;
      if (it.hiding > 0) it.vx = 0;
      else if (distance > 12) {
        it.facing = Math.sign(away);
        it.vx += (it.facing * (hurry ? run : speed) - it.vx) * toward(delta, 3);
      } else it.vx *= Math.exp(-delta * 5);
      it.x += it.vx * delta;
      it.step += Math.abs(it.vx) * delta;
      if (it.step > 5) {
        it.step = 0;
        if (kind === 'snail') add('slime', it.x - it.facing * 34, ground, 0, 0, 7);
        if (Math.random() < (kind === 'nessie' ? 0.05 : 0.13)) sow(it.x - it.facing * 44);
      }
      return true;
    }
    it.rest -= delta;
    mood.crouch = kind === 'frog' && distance > 30 ? clamp(1 - it.rest * 4) : 0;
    if (distance > 30 && it.rest < 0) {
      it.facing = Math.sign(away);
      const hop = Math.min(kind === 'bunny' ? 105 : 180, distance);
      const up = kind === 'bunny' ? 265 + hop * 0.7 : 340 + hop * 0.8;
      const seconds = (2 * up) / (kind === 'bunny' ? 1500 : 1250);
      jump((it.facing * hop) / seconds, up);
    }
    return true;
  }

  function hunt(delta: number) {
    if (it.tongue > 0) {
      it.tongue -= delta;
      if (it.tongue < 0.21 && !butterfly.gone) {
        butterfly.gone = 5;
        Object.assign(it, { happy: 1.6, act: 'sit', left: Math.max(it.left, 1.5) });
      }
    } else if (kind === 'frog' && !it.airborne && !butterfly.gone) {
      const mouth = { x: it.x + it.facing * 24, y: ground - 34 };
      const far = Math.hypot(butterfly.x - mouth.x, butterfly.y - mouth.y);
      if (far < 165 && butterfly.y < mouth.y + 10 && Math.random() < delta * 1.6) {
        it.facing = Math.sign(butterfly.x - it.x) || 1;
        it.tongue = 0.42;
        it.catching = { x: butterfly.x, y: butterfly.y };
      }
    }
  }

  function flutter(delta: number) {
    if (butterfly.gone > 0) {
      butterfly.gone = Math.max(0, butterfly.gone - delta);
      if (butterfly.gone) return;
      Object.assign(butterfly, { x: left + (Math.random() < 0.5 ? 0 : width), y: top + 30 });
      butterfly.tint = TINTS[Math.floor(Math.random() * TINTS.length)];
    }
    butterfly.wait -= delta;
    if (butterfly.wait < 0) {
      butterfly.wait = between(1, 3);
      const plant = Math.random() < 0.5 ? plants.pick(-999) : undefined;
      // Kept from the garden's corner, so it scrolls along.
      butterfly.to = plant
        ? { x: plantX(plant) - left, y: ground - plant.height * CELL.height - 20 - top }
        : { x: somewhere() - left, y: ground - between(80, 175) - top };
    }
    const { to } = butterfly;
    butterfly.vx += ((left + to.x - butterfly.x) * 2.2 - butterfly.vx * 2.4) * delta;
    butterfly.vy += ((top + to.y - butterfly.y) * 3 - butterfly.vy * 2.6) * delta;
    butterfly.vx += Math.sin(time * 7) * 180 * delta;
    butterfly.vy += Math.cos(time * 9) * 300 * delta;
    butterfly.x += butterfly.vx * delta;
    butterfly.y += butterfly.vy * delta;
  }

  function live(delta: number, pointer: Point | null) {
    let goal = it.x;
    let look: Point | null = null;
    let headDown = 0;
    let sit = true;
    it.left -= delta;
    it.happy -= delta;
    if (pointer) {
      Object.assign(it, { act: 'follow', left: 0.6 });
      goal = inside(pointer.x);
      look = pointer;
    } else {
      if (it.left < 0) decide();
      if (it.act === 'stalk') {
        if (butterfly.gone) it.left = 0;
        goal = inside(butterfly.x);
        const away = butterfly.x - it.x;
        if (Math.abs(away) < 62 && it.left < 5 && butterfly.y > ground - 190) {
          jump(away * 1.5, 330 + Math.min(190, ground - butterfly.y));
          Object.assign(butterfly, { vx: between(-320, 320), vy: -260 });
          Object.assign(it, { act: 'idle', left: 1.6 });
        }
      } else if (it.act === 'sniff' || it.act === 'nibble' || it.act === 'toast') {
        ({ goal, headDown } = tend(delta));
      } else if (it.act === 'go') goal = inside(it.goal);
    }
    if (!butterfly.gone && kind !== 'snail') look ??= butterfly;

    const flying = fly(delta, pointer);
    const busy = magic(delta);
    if (flying) sit = false;
    else if (busy) it.vx = 0;
    else sit = move(delta, goal, pointer, headDown > 0);
    hunt(delta);

    const going = gait === 'slide' ? Math.abs(it.vx) > 6 : !it.airborne && Math.abs(it.vx) > 14;
    const asleep = it.act === 'sleep';
    mood.walk += (Number(going) - mood.walk) * toward(delta, 8);
    mood.sit += (Number(sit) - mood.sit) * toward(delta, 7);
    mood.hide += (Number(it.hiding > 0) - mood.hide) * toward(delta, 7);
    mood.sleep += (Number(asleep) - mood.sleep) * toward(delta, 4);
    mood.headDown += (headDown - mood.headDown) * toward(delta, 4);
    let [lookX, lookY] = [0, 0];
    if (look && !asleep) {
      const far = Math.hypot(look.x - it.x, look.y - ground + 60) || 1;
      lookX = ((look.x - it.x) / far) * it.facing;
      lookY = (look.y - ground + 60) / far;
    }
    mood.look.x += (lookX - mood.look.x) * toward(delta, 5);
    mood.look.y += (lookY - mood.look.y) * toward(delta, 5);
  }

  function step(delta: number, pointer: Point | null, core: Point) {
    measure();
    if (still) return;
    time += delta;
    const visited = pointer && pointer.y > top - 24 ? pointer : null;
    const wanted = top < innerHeight - 170 && ground > 60 && (!pointer || !!visited);
    if (wanted && !it.here) {
      Object.assign(it, {
        x: inside(core.x),
        y: 0,
        vx: 0,
        vy: 0,
        airborne: false,
        act: 'idle',
        left: 1.2,
      });
    }
    it.here = wanted;
    it.formed = clamp(it.formed + (wanted ? 1 : -1.5) * delta * 1.25);
    if (!seen && !it.formed) return;

    flutter(delta);
    if (it.formed > 0.9 && wanted) live(delta, visited);
    it.melting = Math.max(0, it.melting - delta);
    if (it.formed === 1) it.kept += delta;
    const busy = it.vanish > 0 || mood.dive > 0 || it.fire > 0 || it.tongue > 0;
    if (!only && it.kept > KEEP && !busy) {
      change();
      grow = (innerWidth < 600 ? 1.05 : 1.38) * size;
    }
    it.turn += (it.facing - it.turn) * toward(delta, 11);
    Object.assign(mood, {
      time,
      leap: Number(it.airborne),
      fall: it.vy,
      stalking: it.act === 'stalk',
    });
    pose = strike(mood);
    if (it.squash > 0.02) {
      it.squash *= Math.exp(-delta * 9);
      const flat = it.squash;
      pose.rounds = pose.rounds.map(([x, y, r]) => [
        x * (1 + 0.13 * flat),
        y * (1 - 0.2 * flat),
        r,
      ]);
    }
    if (it.vanish > 0) {
      const q = Math.abs(it.vanish - 0.35) / 0.35;
      pose.rounds = pose.rounds.map(([x, y, r]) => [
        x * q,
        -6 + (y + 6) * q,
        q > 0.12 ? r * (0.35 + 0.65 * q) : 0,
      ]);
    }

    for (const seed of sowing) {
      seed.wait -= delta;
      if (seed.wait < 0) sow(seed.x);
    }
    sowing = sowing.filter((seed) => seed.wait >= 0);
    for (const bit of bits) {
      bit.age += delta;
      if (bit.kind === 'crumb') bit.vy += 500 * delta;
      if (bit.kind === 'fire') {
        bit.vx *= Math.exp(-delta * 1.5);
        bit.vy = bit.vy * Math.exp(-delta * 1.5) - 30 * delta;
      }
      bit.x += bit.vx * delta;
      bit.y += bit.vy * delta;
    }
    bits = bits.filter((bit) => bit.age < bit.life && (bit.kind !== 'crumb' || bit.y < ground + 4));
    const visitor = it.formed > 0.6 ? { x: it.x - left, height: 50 - it.y } : null;
    plants.step(delta, time, visitor, it.plant);
  }

  // --- Drawing -------------------------------------------------------------------

  const cell = (x: number, y: number) => ({
    x: Math.floor(x / CELL.width) * CELL.width,
    y: Math.floor(y / CELL.height) * CELL.height,
  });
  const write = (character: string, x: number, y: number, color: number[], alpha = 1) => {
    const place = cell(x, y);
    over.fillStyle = `rgba(${color.join()}, ${alpha})`;
    over.fillText(character, place.x + CELL.width / 2, place.y + CELL.height / 2);
  };
  const fill = (x: number, y: number, color: number[], wide = 1, tall = 1) => {
    const place = cell(x, y);
    over.fillStyle = `rgb(${color.join()})`;
    over.fillRect(
      place.x,
      place.y + ((1 - tall) * CELL.height) / 2,
      CELL.width * wide,
      CELL.height * tall,
    );
  };

  function drawBit(bit: Bit, ink: number[], dark: boolean) {
    const { x, y, age, life } = bit;
    const tint = (i: number) => (dark ? TINTS[i] : TINTS[i].map((c) => Math.round(c * 0.86)));
    const left = 1 - Math.max(0, age) / life;
    switch (bit.kind) {
      case 'heart':
      case 'sleep': {
        if (age < 0) return;
        const sway = Math.sin(age * 4) * 5;
        const asleep = bit.kind === 'sleep';
        const character = asleep ? 'zZ'[Math.floor(hash(x) * 2)] : '*+'[Math.floor(hash(x) * 2)];
        write(character, x + sway, y - age * 32, asleep ? ink : dark ? TINTS[0] : EMBER, left);
        break;
      }
      case 'crumb':
        write('.', x, y, ink, 0.8);
        break;
      case 'slime':
        write(hash(Math.round(x)) > 0.5 ? '~' : '-', x, y, ink, 0.5 * left);
        break;
      case 'rainbow':
        [0, 2, 3, 1].forEach((i, row) => write('=', x, y + row * CELL.height, tint(i), left * 0.9));
        break;
      case 'puff':
        write(
          age < 0.25 ? '0' : age < 0.5 ? 'o' : '.',
          x,
          y,
          hash(bit.vx) > 0.5 ? tint(1) : ink,
          left,
        );
        break;
      case 'fire': {
        const burnt = age / life;
        const character = '@#x:'[burnt < 0.3 ? 0 : burnt < 0.6 ? 1 : burnt < 0.85 ? 2 : 3];
        const color = burnt < 0.35 ? tint(2) : burnt < 0.8 ? (dark ? TINTS[0] : EMBER) : ink;
        write(character, x, y, color, 1 - burnt * 0.5);
        break;
      }
    }
  }

  function drawFace(delta: number, ink: number[], dark: boolean) {
    const frog = kind === 'frog';
    const asleep = mood.sleep > 0.6;
    it.blink -= delta;
    if (it.blink < -0.13) it.blink = between(1.5, 5);
    const shut = asleep || it.blink < 0;
    for (const eye of pose.eyes) {
      const { x, y } = at(eye);
      if (it.happy > 0) {
        write('^', x, y, LIGHT);
        continue;
      }
      fill(frog ? x - 2.5 : x, y, [255, 255, 255], frog ? 2 : 1, shut ? 0.25 : 1);
      if (!frog || shut) continue;
      const place = cell(x - 2.5, y);
      over.fillStyle = '#141414';
      over.fillRect(
        place.x + 3.2 + mood.look.x * it.facing * 2.6,
        place.y + 2.2 + mood.look.y * 1.8,
        3.6,
        4,
      );
    }
    if (pose.nose) {
      const { x, y } = at(pose.nose);
      write(kind === 'cat' ? 'v' : 'Y', x, y, TINTS[0]);
      if (kind === 'cat' && !asleep) {
        for (const side of [-1, 1]) {
          write('=', x + side * 19.8 * grow, y, ink, 0.55);
          write('-', x + side * 24 * grow, y, ink, 0.55);
        }
      }
    }
    if (asleep && Math.random() < delta * 0.9) add('sleep', it.x + it.facing * 36, ground - 44);
    if (frog) {
      const mouth = at(pose.mouth);
      if (it.tongue > 0) {
        const { x, y } = it.catching;
        const out = Math.sin((1 - it.tongue / 0.42) * Math.PI);
        const cells = Math.ceil(Math.hypot(x - mouth.x, y - mouth.y) / 4);
        for (let i = 0; i < cells * out; i++) {
          const t = i / cells;
          fill(lerp(mouth.x, x, t), lerp(mouth.y, y, t), TINTS[0], 1, 0.6);
        }
      } else {
        for (let i = -3; i <= 3; i++) {
          const corner = Math.abs(i) === 3;
          write(corner ? "'" : '_', mouth.x + i * 5, mouth.y + (corner ? 2 : -1), LIGHT, 0.95);
        }
      }
    }
    if (pose.shell) {
      const { x, y } = at(pose.shell);
      for (let i = 0; i < 20; i++) {
        const angle = i * 0.42 * it.facing + Math.sin(time * 0.5) * 0.2;
        const far = (2 + i * 0.82) * grow * 0.9;
        write(i % 3 ? '0' : '@', x + Math.cos(angle) * far, y + Math.sin(angle) * far, LIGHT, 0.95);
      }
    }
    const tint = (i: number) => (dark ? TINTS[i] : TINTS[i].map((c) => Math.round(c * 0.88)));
    pose.mane?.forEach(([mx, my], i) => {
      const { x, y } = at([mx, my]);
      write('S', x, y, TINTS[i % 4]);
      write('~', x - 5 * it.facing, y, TINTS[(i + 1) % 4]);
    });
    pose.tail?.forEach(([tx, ty], i) => {
      const { x, y } = at([tx, ty]);
      write(i === 5 ? '~' : 'S', x, y, tint(i % 4));
      write(i === 5 ? '~' : 'S', x - 4 * it.facing, y + 4, tint((i + 1) % 4));
    });
    pose.horn?.forEach((spot, i, { length }) => {
      const { x, y } = at(spot);
      if (i < length - 1) return fill(x, y, tint(2));
      write(it.facing > 0 ? '/' : '\\', x, y, tint(2));
      if (Math.random() < delta * 3) add('heart', x, y + 19, 0, 0, 1.8, 0.6);
    });
    pose.tips?.forEach((spot, i) => {
      const { x, y } = at(spot);
      write(i % 2 ? '*' : '8', x, y, LIGHT);
    });
    if (pose.muzzle) {
      const { x, y } = at(pose.muzzle);
      write('0', x, y, LIGHT);
      // Three small blue flames keep the fox company.
      for (let i = 0; i < 3; i++) {
        const angle = time * 0.9 + i * 2.09;
        const fx = it.x + Math.cos(angle) * 88;
        const fy = ground - 62 + Math.sin(angle * 1.7 + i) * 26;
        const flick = Math.sin(time * 11 + i * 3);
        write('@', fx, fy, tint(1));
        write(flick > 0 ? '0' : 'o', fx - 5, fy, tint(1), 0.8);
        write(flick > 0 ? 'o' : '0', fx + 5, fy, tint(1), 0.8);
        write(flick > 0.3 ? '^' : "'", fx + (flick > 0 ? 2 : -2), fy - 8, tint(1), 0.85);
      }
    }
    if (kind === 'nessie') {
      for (let i = -9; i <= 9; i++) {
        const x = it.x + i * 12 + Math.sin(time * 2 + i) * 3;
        write(i % 2 ? '~' : '-', x, ground + 5, ink, 0.55 * (1 - Math.abs(i) / 11));
      }
    }
  }

  let drawn = false;
  function draw(delta: number) {
    if (drawn) over.clearRect(0, 0, innerWidth, innerHeight);
    drawn = seen || it.formed > 0;
    if (!seen) return;
    const dark = darkPaper.matches;
    const ink = dark ? [235, 235, 234] : [20, 20, 20];
    behind.clearRect(0, 0, width, ROWS * CELL.height);
    plants.draw(behind, ink, dark);
    if (still) return;
    if (!butterfly.gone && it.formed > 0.3) {
      const { x, y } = butterfly;
      const open = Math.sin(time * 22) > 0;
      const tint = dark ? butterfly.tint : butterfly.tint.map((c) => Math.round(c * 0.86));
      write(open ? '8' : '\\', x - 5, y, tint);
      write('|', x, y, ink, 0.8);
      write(open ? '8' : '/', x + 5, y, tint);
    }
    for (const bit of bits) drawBit(bit, ink, dark);
    if (it.formed > 0.97 && it.vanish <= 0 && it.melting < MELT * 0.15) drawFace(delta, ink, dark);
  }

  return {
    step,
    draw,
    // Where the goo is while it is a creature.
    place: () => (it.here ? { x: it.x, y: ground + it.y - 40 } : null),
    // Moves the goo's rounds into the creature. Returns how far it has come, 0
    // to 1, and where the ground is.
    pour(rounds: Float32Array, own: number) {
      if (it.formed < 0.004) return { form: 0, soil: 1e5 };
      const from = rounds.slice();
      const total = rounds.length / 3;
      const parts = Math.max(1, own);
      const body = stance();
      const melted = 1 - it.melting / MELT;
      for (let i = 0; i < total; i++) {
        let [x, y] = body[i % body.length];
        let r = i < body.length ? body[i][2] : 0;
        if (melted < 1) {
          // The last form's rounds run into this one's.
          const m = ease(clamp(melted * 1.4 - ((i % 11) / 11) * 0.4));
          const [wasX, wasY, wasR] = it.was[i % it.was.length];
          x = lerp(wasX, x, m) + Math.sin(m * Math.PI) * 9 * Math.sin(i * 2.4);
          y = lerp(wasY, y, m) + Math.sin(m * Math.PI) * 9 * Math.cos(i * 2.4);
          r = lerp(i < it.was.length ? wasR : 0, r, m);
        }
        const spot = { x: it.x + x, y: ground + it.y + y };
        const source = (i < own ? i : i % parts) * 3;
        // One after another, wobbling on the way.
        const t = ease(clamp(it.formed * 1.5 - ((i % 13) / 13) * 0.5));
        const wobble = Math.sin(t * Math.PI) * 26;
        rounds[i * 3] = lerp(from[source], spot.x, t) + wobble * Math.sin(i * 2.4);
        rounds[i * 3 + 1] = lerp(from[source + 1], spot.y, t) + wobble * Math.cos(i * 2.4) * 0.6;
        rounds[i * 3 + 2] = lerp(i < own ? from[i * 3 + 2] : 0, r, t);
      }
      const form = ease(clamp(it.formed * 2 - 1));
      const soil = form ? ground + 4 + (1 - form) * 400 : 1e5;
      // Gooier while it melts from one form to the next.
      return { form: form * (1 - 0.75 * Math.sin(melted * Math.PI)), soil };
    },
    // A press on the creature pets it; one beside it calls it over in its own
    // way. Returns whether the garden took it.
    press(x: number, y: number) {
      if (it.formed < 0.9 || y < top || y > ground + 30) return false;
      const feet = ground + it.y;
      const on = Math.abs(x - it.x) < 62 && y > feet - 115 && y < feet + 12;
      if (on && kind === 'snail') it.hiding = 1.8;
      else if (on) {
        Object.assign(it, { happy: 1.8, squash: 0.8 });
        for (let i = 0; i < 6; i++) {
          add('heart', it.x + between(-34, 34), feet - between(70, 105), 0, 0, 1.8, -i * 0.09);
        }
      } else if (kind === 'dragon') {
        it.facing = Math.sign(x - it.x) || 1;
        Object.assign(it, { aim: { x, y }, fire: 0.8 });
      } else if (kind === 'fox') vanishTo(x);
      else if (kind === 'nessie') diveTo(x, 0.9);
      else if (kind === 'unicorn') {
        it.facing = Math.sign(x - it.x) || 1;
        jump(clamp((inside(x) - it.x) * 1.25, -420, 420), 500);
      } else if (kind !== 'snail') jump(clamp((inside(x) - it.x) * 1.3, -300, 300), 430);
      return true;
    },
    remove() {
      back.remove();
      front.remove();
    },
  };
}
