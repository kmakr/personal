// The goo: a wet drop written in characters that lives on the page. It springs
// after the pointer like jelly, anywhere in the window, and wanders off to an
// empty part of the page when left alone. Pressing on it pokes it, dragging
// throws it about, pressing elsewhere makes it lunge there, and scrolling
// sloshes it. It takes the colour of the link it is shown, and following a
// link floods the window with it; the next page opens out of the flood.
//
// In the homepage's garden it becomes a creature (see garden.ts).
//
// It slides under the text, which turns light where the goo is behind it (see
// "the goo and the text" in global.css). With reduced motion it sits still.
import type { Garden } from './garden';
import { FRAGMENT, LINES, RAMP, ROUNDS, VERTEX } from './goo-shader';

type Point = { x: number; y: number };
type Body = Point & { vx: number; vy: number };
type Round = Body & { r: number };
type Drop = Round & { born: number };
type Flood = Point & { time: number; opening: boolean; href?: string };

// How many rounds make the body, and the most loose drops. A creature in the
// garden takes up to ROUNDS.
const PARTS = 18;
const MAX_DROPS = 8;
// How long the goo stays by a still pointer before it wanders, in seconds.
const PATIENCE = 5;
// The flood fills the window, then opens, in seconds.
const FILL = 0.6;
const OPEN = 0.7;
// A next page that hasn't come after this long gets the old one back.
const GIVE_UP = 6;
const HANDOVER = 'goo-flood';

const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x));
const between = (a: number, b: number) => a + Math.random() * (b - a);
const ease = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);
// Where each round sits in the resting body, and its radius, for a 96px goo.
const seat = (i: number) => {
  const reach = i ? 6 + Math.sqrt(i) * 6.2 : 0;
  return { x: Math.cos(i * 2.4) * reach, y: Math.sin(i * 2.4) * reach };
};
const girth = (i: number) => (i ? 15 - i * 0.44 : 24);

// A heartbeat's shape: a strong beat, then a softer one a fifth of a second later.
function heartbeat(seconds: number, bpm: number) {
  const phase = seconds % (60 / bpm);
  return Math.exp(-((phase / 0.07) ** 2)) + 0.5 * Math.exp(-(((phase - 0.22) / 0.06) ** 2));
}

function createRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { antialias: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  // The characters, in a row.
  const sheet = document.createElement('canvas');
  sheet.width = RAMP.length * 40;
  sheet.height = 64;
  const ctx = sheet.getContext('2d');
  if (!ctx) return null;
  ctx.font = '600 58px ui-monospace, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  [...RAMP].forEach((character, i) => ctx.fillText(character, i * 40 + 20, 34));
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const places = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
    return places.get(name) ?? null;
  };
  return { gl, at };
}

function start(mark: HTMLElement) {
  const root = document.documentElement;
  const canvas = document.createElement('canvas');
  canvas.className = 'goo';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  const renderer = createRenderer(canvas);
  if (!renderer) {
    canvas.remove();
    return;
  }
  const { gl, at } = renderer;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const darkPaper = matchMedia('(prefers-color-scheme: dark)');
  root.dataset.goo = '';

  let time = 0;
  let previous = 0;
  let scale = 1;
  let scrolled = scrollY;
  let pointer: Point | null = null;
  let pointerAt = -Infinity;
  let speed = { x: 0, y: 0, at: 0 };
  let held: { moved: number } | null = null;
  // The link the goo is shown, and whether the keyboard is on it.
  let link: HTMLElement | null = null;
  let keyed = false;
  let tint = [1, 1, 1];
  let tinted = 0;
  let flood: Flood | null = null;
  let drops: Drop[] = [];
  let garden: Garden = null;
  const core: Body = { x: 0, y: 0, vx: 0, vy: 0 };
  const parts: Round[] = Array.from({ length: PARTS }, (_, i) => ({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    r: girth(i),
  }));
  // Where it wanders to when left alone, and when it next moves on.
  const rest = { x: 0, y: 0, until: PATIENCE, home: true, count: 0 };

  // --- The page ---------------------------------------------------------------

  const home = () => {
    const box = mark.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2, scale: box.width / 96 };
  };

  // Every line of text the goo slides under, as left, top, right and bottom on
  // the page. Measured again only when the page's layout changes.
  let lines: number[][] | null = null;
  const textLines = () => {
    if (lines) return lines;
    lines = [];
    const range = document.createRange();
    for (const element of document.body.querySelectorAll('*')) {
      if (getComputedStyle(element).mixBlendMode !== 'difference') continue;
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        range.selectNodeContents(walker.currentNode);
        for (const box of range.getClientRects()) {
          if (box.width < 2) continue;
          lines.push([box.left, box.top + scrollY, box.right, box.bottom + scrollY]);
        }
      }
    }
    return lines;
  };
  const remeasure = () => (lines = null);
  new ResizeObserver(remeasure).observe(document.body);
  addEventListener('resize', remeasure);

  const overText = (x: number, y: number, reach = 0) =>
    textLines().some(
      ([left, top, right, bottom]) =>
        x > left - reach &&
        x < right + reach &&
        y + scrollY > top - reach &&
        y + scrollY < bottom + reach,
    );

  // --- Movement ---------------------------------------------------------------

  const roaming = () => (innerWidth < 600 ? 0.5 : 0.78);

  function wander() {
    rest.count++;
    rest.until = time + between(2.6, 5);
    const place = home();
    const homeInView = place.y > 0 && place.y < innerHeight;
    rest.home = homeInView;
    if (homeInView && rest.count % 4 === 0) return;
    for (let i = 0; i < 40; i++) {
      const x = between(50, innerWidth - 50);
      const y = between(60, innerHeight - 60);
      if (overText(x, y, 48) || Math.hypot(x - core.x, y - core.y) < 140) continue;
      Object.assign(rest, { x, y, home: false });
      return;
    }
  }

  function goal() {
    if (still) return home();
    const creature = garden?.place();
    if (creature) {
      rest.until = time + between(0.4, 1.5);
      return { ...creature, scale: roaming() };
    }
    if (link && keyed) {
      const box = (link.querySelector('.item-title') ?? link).getBoundingClientRect();
      return { x: box.right + 50, y: box.top + box.height / 2, scale: roaming() };
    }
    if (pointer && (link || held || time - pointerAt < PATIENCE)) {
      rest.until = time + between(0.4, 1.5);
      return { ...pointer, scale: roaming() };
    }
    if (time > rest.until && !flood) wander();
    return rest.home ? home() : { x: rest.x, y: rest.y, scale: roaming() };
  }

  function spring(o: Body, x: number, y: number, pull: number, drag: number, delta: number) {
    o.vx += ((x - o.x) * pull - o.vx * drag) * delta;
    o.vy += ((y - o.y) * pull - o.vy * drag) * delta;
    o.x += o.vx * delta;
    o.y += o.vy * delta;
  }

  function settle() {
    const place = home();
    scale = place.scale;
    Object.assign(core, { x: place.x, y: place.y, vx: 0, vy: 0 });
    parts.forEach((part, i) => {
      const { x, y } = seat(i);
      Object.assign(part, { x: core.x + x * scale, y: core.y + y * scale, vx: 0, vy: 0 });
    });
    drops = [];
  }

  function splash(count: number, vx = 0, vy = 0, force = 420) {
    for (let i = 0; i < count; i++) {
      const angle = between(0, Math.PI * 2);
      const v = between(0.4, 1) * force;
      drops.push({
        x: core.x,
        y: core.y,
        vx: Math.cos(angle) * v + vx,
        vy: Math.sin(angle) * v + vy - 120,
        r: between(4, 9) * Math.max(0.5, scale),
        born: time,
      });
    }
    drops = drops.slice(-MAX_DROPS);
  }

  // Bursts outward, then pulls itself back together.
  function poke() {
    splash(MAX_DROPS);
    for (const part of parts) {
      const angle = Math.atan2(part.y - core.y, part.x - core.x) + between(-0.4, 0.4);
      const v = between(400, 1100) * Math.max(0.5, scale);
      part.vx += Math.cos(angle) * v;
      part.vy += Math.sin(angle) * v;
    }
  }

  function lunge(x: number, y: number) {
    const distance = Math.hypot(x - core.x, y - core.y) || 1;
    const dx = (x - core.x) / distance;
    const dy = (y - core.y) / distance;
    splash(4, dx * 420, dy * 420, 120);
    core.vx += dx * 700;
    core.vy += dy * 700;
    for (const part of parts) {
      part.vx += dx * between(100, 500);
      part.vy += dy * between(100, 500);
    }
  }

  function step(delta: number) {
    time += delta;
    const by = scrollY - scrolled;
    scrolled = scrollY;
    if (by) {
      for (const o of [core, ...drops]) o.y -= by;
      rest.y -= by;
      if (!rest.home && (rest.y < 40 || rest.y > innerHeight - 40)) rest.until = 0;
      parts.forEach((part, i) => {
        part.y -= by * (1 - i * 0.012);
        part.vy += clamp(by * 5, -160, 160) * (i / PARTS);
      });
    }

    const near = pointer && (link || held || time - pointerAt < PATIENCE) ? pointer : null;
    garden?.step(delta, near, core);
    const to = goal();
    scale += (to.scale - scale) * (1 - Math.exp(-delta * 5));
    // Small steps keep the springs steady when frames are slow.
    const small = delta / 3;
    for (let n = 0; n < 3; n++) {
      if (held) spring(core, to.x, to.y, 420, 30, small);
      else spring(core, to.x, to.y, 95, 7.5, small);
      const turn = time * 0.5;
      parts.forEach((part, i) => {
        const { x, y } = seat(i);
        const sx = x * Math.cos(turn) - y * Math.sin(turn);
        const sy = x * Math.sin(turn) + y * Math.cos(turn);
        const pull = Math.max(40, 150 - i * 7);
        spring(part, core.x + sx * scale, core.y + sy * scale, pull, 8.5, small);
        part.r = girth(i) * (1 + 0.1 * Math.sin(time * 2 + i * 1.9));
      });
    }
    for (const drop of drops) {
      drop.vy += 950 * delta;
      drop.x += drop.vx * delta;
      drop.y += drop.vy * delta;
    }
    drops = drops.filter((drop) => time - drop.born < 1);

    // The colour of what it is shown, or of the page it is on.
    const source = link?.dataset.tint ?? document.querySelector('main')?.dataset.tint;
    if (source) {
      const next = source.split(',').map(Number);
      const rate = tinted < 0.05 ? 1 : 1 - Math.exp(-delta * 7);
      tint = tint.map((value, i) => value + (next[i] - value) * rate);
    }
    tinted += ((source ? 1 : 0) - tinted) * (1 - Math.exp(-delta * 5));

    if (!flood) return;
    flood.time += delta;
    if (flood.opening && flood.time > OPEN) endFlood();
    else if (!flood.opening && flood.time > GIVE_UP) openFlood();
    else if (flood.href && flood.time > FILL) {
      const { href, x, y } = flood;
      flood.href = undefined;
      try {
        sessionStorage.setItem(HANDOVER, JSON.stringify({ x, y, time: Date.now() }));
      } catch {
        // Without storage the next page simply appears.
      }
      location.href = href;
    }
  }

  // --- Drawing ----------------------------------------------------------------

  function draw(delta = 0) {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const w = Math.round(width * ratio);
    const h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const bpm = Number(mark.dataset.bpm);
    const beat = !still && bpm >= 25 && bpm <= 200 ? heartbeat(time, bpm) : 0;

    const rounds = new Float32Array(ROUNDS * 3);
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    parts.forEach((part, i) =>
      rounds.set([part.x, part.y, (part.r + (i ? 0 : beat * 2.5)) * scale], i * 3),
    );
    drops.forEach((drop, i) => {
      const r = drop.r * Math.max(0, 1 - (time - drop.born));
      rounds.set([drop.x, drop.y, r], (PARTS + i) * 3);
    });
    const { form, soil } = garden?.pour(rounds, PARTS + drops.length) ?? { form: 0, soil: 1e5 };
    garden?.draw(delta);
    for (let i = 0; i < rounds.length; i += 3) {
      const [x, y, r] = rounds.subarray(i, i + 3);
      if (r <= 0.5) continue;
      left = Math.min(left, x - r);
      top = Math.min(top, y - r);
      right = Math.max(right, x + r);
      bottom = Math.max(bottom, y + r);
    }

    // Only the part of the window the goo is in gets drawn.
    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!flood) {
      const room = 48;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(
        Math.floor((left - room) * ratio),
        Math.floor((height - bottom - room) * ratio),
        Math.max(0, Math.ceil((right - left + room * 2) * ratio)),
        Math.max(0, Math.ceil((bottom - top + room * 2) * ratio)),
      );
    }

    let filled = 0;
    let hole = 0;
    if (flood) {
      const far =
        Math.hypot(Math.max(flood.x, width - flood.x), Math.max(flood.y, height - flood.y)) + 60;
      filled = flood.opening ? far : ease(Math.min(1, flood.time / FILL)) * far + 1;
      hole = flood.opening ? ease(Math.min(1, flood.time / OPEN)) * (far + 40) + 1 : 0;
    }
    const near = flood
      ? []
      : textLines()
          .filter(
            (line) =>
              line[3] - scrollY > top - 30 &&
              line[1] - scrollY < bottom + 30 &&
              line[2] > left - 30 &&
              line[0] < right + 30,
          )
          .slice(0, LINES);
    gl.uniform1i(at('lineCount'), near.length);
    if (near.length) {
      const boxes = near.flatMap(([x, y, x2, y2]) => [x, y - scrollY + 3, x2, y2 - scrollY - 3]);
      gl.uniform4fv(at('lines'), boxes);
    }

    const dark = darkPaper.matches;
    gl.uniform3fv(at('rounds'), rounds);
    gl.uniform3fv(at('ink'), dark ? [0.925, 0.925, 0.918] : [0.078, 0.078, 0.078]);
    gl.uniform3fv(at('paper'), dark ? [0.925, 0.925, 0.918] : [1, 1, 1]);
    // A creature is a little lighter than the goo in the dark, to stand out.
    const lift = dark ? 0.15 + form * 0.07 : 0.078;
    gl.uniform3f(at('body'), lift, lift, lift);
    gl.uniform1i(at('roundCount'), form || garden ? ROUNDS : PARTS + MAX_DROPS);
    gl.uniform1f(at('form'), form);
    gl.uniform1f(at('soil'), soil);
    gl.uniform3fv(at('tint'), tint);
    gl.uniform3f(at('flood'), flood?.x ?? 0, flood?.y ?? 0, filled);
    gl.uniform1f(at('hole'), hole);
    gl.uniform1f(at('tinted'), tinted);
    gl.uniform1f(at('height'), height);
    gl.uniform1f(at('ratio'), ratio);
    gl.uniform1f(at('time'), time);
    gl.uniform1f(at('beat'), beat);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  let frame = 0;
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    const delta = Math.min((now - previous) / 1000, 0.04);
    step(delta);
    previous = now;
    draw(delta);
  };

  // --- Between pages ----------------------------------------------------------

  // Over the flood the text goes back to its own colours, so the goo covers it.
  function startFlood(next: Flood) {
    flood = next;
    root.dataset.gooFlood = '';
  }
  function openFlood() {
    if (flood) Object.assign(flood, { time: 0, opening: true, href: undefined });
  }
  function endFlood() {
    flood = null;
    delete root.dataset.gooFlood;
  }

  function arrive() {
    // Set in BaseLayout's head, which covers the page until this draws.
    if (!('gooCover' in root.dataset)) return;
    try {
      const from = JSON.parse(sessionStorage.getItem(HANDOVER) || 'null');
      sessionStorage.removeItem(HANDOVER);
      if (from && !still) {
        startFlood({ x: Number(from.x), y: Number(from.y), time: 0, opening: true });
        tinted = document.querySelector('main')?.dataset.tint ? 1 : 0;
      }
    } catch {
      // The page simply appears.
    }
  }

  // --- The hand ---------------------------------------------------------------

  const onGoo = (x: number, y: number) => Math.hypot(x - core.x, y - core.y) < 50 * scale + 8;
  const isControl = (target: EventTarget | null) =>
    target instanceof Element && !!target.closest('a, button, input, textarea, select, summary');

  function listen() {
    addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch') return;
      pointer = { x: event.clientX, y: event.clientY };
      pointerAt = time;
      keyed = false;
      if (held) {
        const now = performance.now();
        const gap = Math.max(4, now - speed.at);
        held.moved += Math.hypot(event.movementX, event.movementY);
        speed = {
          x: speed.x * 0.6 + (event.movementX / gap) * 400,
          y: speed.y * 0.6 + (event.movementY / gap) * 400,
          at: now,
        };
      }
    });
    root.addEventListener('pointerleave', () => (pointer = null));

    addEventListener('pointerdown', (event) => {
      if (event.button || event.pointerType === 'touch' || isControl(event.target)) return;
      const { clientX: x, clientY: y } = event;
      // A press on words is left alone, so they can still be selected.
      if (overText(x, y)) return;
      if (garden?.press(x, y)) {
        pointer = { x, y };
        pointerAt = time;
        return;
      }
      if (!onGoo(x, y)) return lunge(x, y);
      pointer = { x, y };
      pointerAt = time;
      held = { moved: 0 };
      speed = { x: 0, y: 0, at: performance.now() };
      root.dataset.gooHeld = '';
    });
    const release = () => {
      if (!held) return;
      const { moved } = held;
      held = null;
      delete root.dataset.gooHeld;
      if (moved < 6) return poke();
      const stopped = performance.now() - speed.at > 90;
      core.vx = stopped ? 0 : clamp(speed.x, -1700, 1700);
      core.vy = stopped ? 0 : clamp(speed.y, -1700, 1700);
    };
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
    addEventListener('selectstart', (event) => held && event.preventDefault());

    // A finger's tap pokes the goo or calls it over; dragging still scrolls.
    let press: Point | null = null;
    addEventListener('pointerdown', (event) => {
      if (event.pointerType !== 'touch' || !event.isPrimary) return;
      press = { x: event.clientX, y: event.clientY };
    });
    addEventListener('pointercancel', () => (press = null));
    addEventListener('pointerup', (event) => {
      if (event.pointerType !== 'touch' || !press) return;
      const { clientX: x, clientY: y } = event;
      const moved = Math.hypot(x - press.x, y - press.y);
      press = null;
      if (moved > 12 || isControl(event.target)) return;
      const tended = garden?.press(x, y);
      if (!tended && onGoo(x, y)) return poke();
      pointer = { x, y };
      pointerAt = time;
      if (tended) return;
      lunge(x, y);
    });

    for (const item of document.querySelectorAll<HTMLElement>('a[data-tint]')) {
      item.addEventListener('pointerenter', (event) => {
        if (event.pointerType !== 'touch') link = item;
      });
      item.addEventListener('focus', () => {
        if (!item.matches(':focus-visible')) return;
        link = item;
        keyed = true;
      });
      const leave = () => {
        if (link !== item) return;
        link = null;
        keyed = false;
      };
      item.addEventListener('pointerleave', leave);
      item.addEventListener('blur', leave);
    }

    document.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.button) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target =
        event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href]');
      if (!target || target.target || target.hasAttribute('download')) return;
      const url = new URL(target.href);
      const inside = url.origin === location.origin;
      // The sites it knows: this one's pages, and the projects on the homepage.
      if (!(inside || target.dataset.tint) || !url.protocol.startsWith('http')) return;
      if (inside && (/\.\w+$/.test(url.pathname) || url.pathname === location.pathname)) return;
      event.preventDefault();
      if (flood && !flood.opening) return;
      const box = target.getBoundingClientRect();
      const pressed = event.detail > 0;
      if (target.dataset.tint) link = target;
      startFlood({
        x: pressed ? event.clientX : box.left + 20,
        y: pressed ? event.clientY : box.top + box.height / 2,
        time: 0,
        opening: false,
        href: target.href,
      });
    });
    // Back to this page as it was left, full of goo: let it drain.
    addEventListener('pageshow', (event) => {
      if (!event.persisted || !flood) return;
      link = null;
      openFlood();
    });
  }

  // Without the graphics card, the page goes back to plain text and a still mark.
  canvas.addEventListener('webglcontextlost', () => {
    cancelAnimationFrame(frame);
    canvas.remove();
    garden?.remove();
    for (const name of ['goo', 'gooFlood', 'gooHeld', 'gooCover']) delete root.dataset[name];
  });

  settle();
  arrive();
  const bed = document.querySelector<HTMLElement>('.garden');
  if (bed) {
    void import('./garden').then(({ createGarden }) => {
      garden = createGarden(bed, still, darkPaper);
      if (still) dispatchEvent(new Event('resize'));
    });
  }
  if (still) {
    const redraw = () => {
      settle();
      time = 2;
      step(0);
      draw();
    };
    redraw();
    addEventListener('scroll', redraw, { passive: true });
    addEventListener('resize', redraw);
    darkPaper.addEventListener('change', redraw);
  } else {
    listen();
    step(0);
    draw();
    previous = performance.now();
    frame = requestAnimationFrame(tick);
  }
  delete root.dataset.gooCover;
}

const mark = document.querySelector<HTMLElement>('.goo-home');
if (mark) start(mark);
