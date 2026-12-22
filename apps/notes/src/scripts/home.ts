// The homepage's live touches: the goo beats at my resting heart rate, a link's
// title ripples when pointed at, and each project shows a small preview of
// itself.
type Day = {
  date: string;
  restingHeartRate?: number | null;
};

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const mark = document.querySelector<HTMLElement>('.home .goo-home');

// The public health feed, read for the pulse.
const feed: Promise<Day[] | null> = fetch('/health/api/dashboard')
  .then((response) => (response.ok ? response.json() : null))
  .then((body: { days?: Day[] } | null) => body?.days ?? null)
  .catch(() => null);

// --- The pulse ---------------------------------------------------------------

async function pulse() {
  const line = document.querySelector<HTMLElement>('.pulse-line');
  if (!mark || !line || reduced.matches) return;
  const days = await feed;
  const day = days?.findLast((row) => row.restingHeartRate != null);
  // Without the feed the goo simply doesn't beat.
  if (!day?.restingHeartRate) return;
  mark.dataset.bpm = String(day.restingHeartRate);
  const date = new Date(`${day.date}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  line.querySelector('.bpm')!.textContent = String(day.restingHeartRate);
  line.querySelector('.bpm-date')!.textContent = date;
  line.hidden = false;
}

// --- Project previews ----------------------------------------------------------

const canHover = matchMedia('(hover: hover) and (pointer: fine)');
// Matches the stylesheet: previews sit in the right margin of wide screens.
const showsPreviews = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 56rem)');

// One print from the Gallery, a different one each visit.
async function galleryPreview() {
  const peek = document.querySelector<HTMLElement>('.peek-gallery');
  const image = peek?.querySelector('img');
  if (!peek || !image || !showsPreviews.matches) return;
  try {
    const origin = 'https://gallery.theoazriel.com';
    const response = await fetch(`${origin}/preview.json`);
    if (!response.ok) return;
    const { frames } = (await response.json()) as { frames: { src: string; roll: string }[] };
    if (!frames?.length) return;
    const frame = frames[Math.floor(Math.random() * frames.length)];
    image.addEventListener('load', () => (peek.dataset.ready = ''), { once: true });
    image.src = `${origin}/${frame.src}`;
  } catch {
    // The row simply stays without a print.
  }
}

// --- Ripples ------------------------------------------------------------------

// Pointing at a link sends a wave of the goo's characters through its title.
const WAVE = '.:-;=+x?X0S8#';

function ripple(title: HTMLElement) {
  if (reduced.matches || title.dataset.rippling !== undefined) return;
  title.dataset.rippling = '';
  const text = title.textContent ?? '';
  // Screen readers keep the plain title while the letters change.
  const plain = document.createElement('span');
  plain.className = 'sr-only';
  plain.textContent = text;
  const shown = document.createElement('span');
  shown.setAttribute('aria-hidden', 'true');
  const letters: { box: HTMLElement; letter: string }[] = [];
  text.split(' ').forEach((word, i) => {
    if (i) shown.append(' ');
    const group = document.createElement('span');
    group.style.whiteSpace = 'nowrap';
    for (const letter of word) {
      const box = document.createElement('span');
      box.className = 'ripple-letter';
      box.textContent = letter;
      group.append(box);
      letters.push({ box, letter });
    }
    shown.append(group);
  });
  title.replaceChildren(plain, shown);
  // Each letter keeps its width, so nothing beside it moves.
  const widths = letters.map(({ box }) => box.getBoundingClientRect().width);
  letters.forEach(({ box }, i) => (box.style.width = `${widths[i]}px`));

  const reach = 7;
  const pace = Math.max(26, letters.length / 0.6);
  const began = performance.now();
  const tick = (now: number) => {
    const front = ((now - began) / 1000) * pace;
    letters.forEach(({ box, letter }, i) => {
      const past = front - i;
      const height = 1 - Math.abs(past - reach / 2) / (reach / 2);
      box.textContent =
        past > 0 && past < reach ? WAVE[Math.floor(height * (WAVE.length - 0.1))] : letter;
    });
    if (front < letters.length + reach) return void requestAnimationFrame(tick);
    title.textContent = text;
    delete title.dataset.rippling;
  };
  requestAnimationFrame(tick);
}

function ripples() {
  for (const item of document.querySelectorAll<HTMLElement>('.home .item')) {
    const title = item.querySelector<HTMLElement>('.item-title');
    if (!title) continue;
    item.addEventListener('pointerenter', () => canHover.matches && ripple(title));
    item.addEventListener('focus', () => item.matches(':focus-visible') && ripple(title));
  }
}

pulse();
ripples();
galleryPreview();
