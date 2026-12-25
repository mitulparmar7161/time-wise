/**
 * The sand in a moving sand picture: thousands of grains between two round sheets of glass, with
 * gravity, friction and collisions. A row of air bubbles across the glass holds up the sand that
 * hasn't fallen yet. Grains only get past it when time passes, so however much the picture is
 * turned or shaken, it still tells the right time.
 *
 * Units: the glass has a radius of 1 and its middle is 0, 0.
 */

/** Height of the bubbles, and how far they reach above and below that. */
export const BUBBLES = { y: 0.12, reach: 0.035 };

/** Surface of the settled sand if it were flat, at the end of the day. */
const FULL_LEVEL = -0.29;
const RIDGES = 4;
const PEAKS = 3;

const STEP = 1 / 120;
const MAX_STEPS = 4;
const ITERATIONS = 4;
const GRAVITY = 5;
const DRAG = 0.9;
const FRICTION = 0.24;
const MAX_SPEED = 5;
/** Grains pressed together move apart, but no faster than this, so piles don't bubble. */
const MAX_REBOUND = 0.12;
/** Seconds after the last touch by which everything has come to rest. */
const CALM = 4;
/** Supported grains that move less than this in a step stay put, so slopes hold. */
const REST = GRAVITY * STEP * STEP * 0.2;
/** The ring comes back upright like a weighted wheel. A good push takes it round a few times. */
const RIGHTING = 12;
const RING_DRAG = { fast: 0.9, slow: 3.8 };
const FAST = 4;
/** Seconds that half a turn takes when it's turned over, and the wait upside down. */
const HALF_TURN = 0.62;
const PAUSE = 0.5;
/** The fingertip that moves sand, and how fast it can follow. */
export const FINGER = 0.14;
const FINGER_SPEED = 9;
/** Seconds after a touch when the sand starts and ends falling into new layers. */
const LAYERS = { from: 1, to: 2.4 };
const COLUMNS = 72;
/** How many grains fall together. A day has a few thousand, so this is about once a minute. */
const BATCH = 8;
/** A larger change in time than this rearranges the sand instead of letting grains fall. */
const JUMP = 0.02;

const UPPER = 1;
const LOWER = 0;
const FALLING = 2;

const areaBelow = (y: number) => Math.PI / 2 + y * Math.sqrt(1 - y * y) + Math.asin(y);

/** The same text always gives the same picture. */
export function seedFrom(text: string) {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) % 100000;
}

function createRandom(seed: number) {
  let state = (seed % 2147483646) + 1;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

const fract = (value: number) => value - Math.floor(value);
const hash = (x: number, y: number) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);

function noise(x: number, y: number) {
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [x - ix, y - iy].map((t) => t * t * (3 - 2 * t));
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(
    mix(hash(ix, iy), hash(ix + 1, iy), u),
    mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), u),
    v
  );
}

const cloud = (x: number, y: number) =>
  noise(x, y) * 0.55 + noise(x * 2.1 + 7.3, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3 + 1.7) * 0.17;

/** Light and dark lines that follow the slope of the sand above them. */
function layerShade(x: number, y: number, depth: number, own: number) {
  const along = depth + 0.07 * (cloud(x * 2.6 + own, y * 2.6) - 0.5);
  return (
    noise(along * 21, x * 1.5 + own) * 0.75 +
    cloud(x * 1.7 + own, y * 2.6) * 0.3 -
    0.06 +
    0.35 * Math.exp(-Math.max(0, depth) * 24)
  );
}

/** Heights of a few mountain ridges, one behind the other. */
function createRidges(random: () => number) {
  const ridges = Array.from({ length: RIDGES }, (_, ridge) => {
    const shift = random() * 0.7;
    return Array.from({ length: PEAKS }, (_, i) => ({
      x: -1.1 + shift + i * 0.75 + (random() - 0.5) * 0.5,
      top: 0.34 - ridge * 0.16 + (random() - 0.5) * 0.36,
      left: 0.32 + random() * 0.36,
      right: 0.32 + random() * 0.36,
    }));
  });
  return ridges.map((peaks) => (x: number) => {
    const heights = peaks.map(({ x: middle, top, left, right }) => {
      const away = Math.hypot(x - middle, 0.03) - 0.03;
      return top - (x < middle ? left : right) * away * (1.25 - 0.35 * away);
    });
    return Math.max(...heights);
  });
}

/**
 * Two places for every grain: where it waits above the bubbles, and where it ends up below them.
 * They're in the order they fall, so any time of day is a cut through the same list.
 */
function arrange(seed: number, grain: number) {
  const random = createRandom(seed);
  random();
  const ridges = createRidges(random);
  const skyline = (x: number) => Math.max(...ridges.map((ridge) => ridge(x)));
  const hills = (x: number) => 0.7 * (cloud(x * 1.5 + (seed % 97), 3) - 0.5);

  const spacing = grain * 2.04;
  const rowHeight = spacing * Math.sqrt(3 / 4);
  const upper: { x: number; y: number; key: number }[] = [];
  const lower: typeof upper = [];
  for (let row = 0; row * rowHeight < 2; row++) {
    const y = -1 + grain + row * rowHeight;
    const [region, surface] = y > BUBBLES.y ? [upper, hills] : [lower, skyline];
    if (Math.abs(y - BUBBLES.y) < BUBBLES.reach + grain) continue;
    for (let x = -1 + (row % 2 ? spacing / 2 : 0); x < 1; x += spacing) {
      if (Math.hypot(x, y) < 1 - grain) region.push({ x, y, key: y - surface(x) });
    }
  }
  const count = Math.min(
    upper.length,
    lower.length,
    Math.round(areaBelow(FULL_LEVEL) / (spacing * rowHeight))
  );
  upper.sort((a, b) => a.key - b.key);
  lower.sort((a, b) => a.key - b.key);

  const full = lower[count - 1].key;
  const homes = {
    lowerX: new Float32Array(count),
    lowerY: new Float32Array(count),
    lowerShade: new Float32Array(count),
    upperX: new Float32Array(count),
    upperY: new Float32Array(count),
    upperShade: new Float32Array(count),
  };
  for (let i = 0; i < count; i++) {
    const below = lower[i];
    const above = upper[count - 1 - i];
    homes.lowerX[i] = below.x;
    homes.lowerY[i] = below.y;
    homes.upperX[i] = above.x;
    homes.upperY[i] = above.y;

    // Below: lines along the slope of the nearest ridge that's in front
    let front = RIDGES - 1;
    while (front > 0 && full + ridges[front](below.x) < below.y) front--;
    const own = (seed % 89) + front * 19;
    const depth = full + ridges[front](below.x) - below.y;
    const next = front < RIDGES - 1 ? below.y - full - ridges[front + 1](below.x) : 9;
    homes.lowerShade[i] =
      layerShade(below.x, below.y, depth, own) - 0.24 * Math.exp(-Math.max(0, next) * 14);

    // Above: marbled
    const swirl = cloud(above.x * 1.9 + (seed % 53), above.y * 2.3);
    homes.upperShade[i] =
      cloud(above.x * 2.6 + swirl * 3, above.y * 6 + swirl * 4 + (seed % 71)) * 0.9 + 0.06;
  }
  return { count, homes };
}

export type SandWorld = ReturnType<typeof createSandWorld>;

export function createSandWorld({
  seed,
  grain,
  progress,
}: {
  seed: number;
  /** Average radius of a grain. */
  grain: number;
  /** 0 to 1 */
  progress: number;
}) {
  const { count, homes } = arrange(seed, grain);
  const random = createRandom(seed + 7);
  const fallenAt = (share: number) => Math.round(Math.min(1, Math.max(0, share)) * count);

  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const shade = new Float32Array(count);
  const radius = Float32Array.from({ length: count }, () => grain * (0.9 + random() * 0.18));
  const startX = new Float32Array(count);
  const startY = new Float32Array(count);
  const speedX = new Float32Array(count);
  const speedY = new Float32Array(count);
  const contacts = new Uint8Array(count);
  const side = new Uint8Array(count);
  /** Sand falls through a few gaps between the bubbles, which is what builds the peaks. */
  const gaps = [0.2, 0.5, 0.8].map((at) => (at - 0.5) * 1.5 + (random() - 0.5) * 0.3);

  let fallen = 0;
  let angle = 0;
  let spin = 0;
  let heldAt: number | null = null;
  /** Set while the ring is turning itself over. */
  let flip: { from: number; to: number; time: number } | null = null;
  /** Where the finger is and where it's going. It grows, so it never lands inside the sand. */
  let finger: { x: number; y: number; toX: number; toY: number; size: number } | null = null;
  let fingerSpeed = 0;
  const isTouched = new Uint8Array(count);
  /** Sand that was played with falls into new layers once it settles. */
  let isStirred = false;
  let isLayering = false;
  let stirs = 0;
  let quiet = 0;
  /** Seconds since the picture was last touched. Sand gets harder to move, so it comes to rest. */
  let calm = 0;
  let isAsleep = true;
  let spare = 0;
  let due = 1;

  // ---- Neighbours, from a grid that's rebuilt every step
  const cell = grain * 2.4;
  const width = Math.ceil(2.1 / cell) + 2;
  const cellStart = new Int32Array(width * width + 1);
  const cellOf = new Int32Array(count);
  const inCells = new Int32Array(count);
  const pairs = new Int32Array(count * 12);
  let pairCount = 0;

  const findPairs = () => {
    cellStart.fill(0);
    for (let i = 0; i < count; i++) {
      const column = Math.min(width - 2, Math.max(1, ((x[i] + 1.05) / cell + 1) | 0));
      const row = Math.min(width - 2, Math.max(1, ((y[i] + 1.05) / cell + 1) | 0));
      cellOf[i] = row * width + column;
      cellStart[cellOf[i]]++;
    }
    for (let i = 1; i < cellStart.length; i++) cellStart[i] += cellStart[i - 1];
    for (let i = count - 1; i >= 0; i--) inCells[--cellStart[cellOf[i]]] = i;

    pairCount = 0;
    const reach = grain * 2.3;
    const add = (i: number, j: number) => {
      const dx = x[i] - x[j];
      const dy = y[i] - y[j];
      if (dx * dx + dy * dy < reach * reach && pairCount < pairs.length) {
        pairs[pairCount++] = i;
        pairs[pairCount++] = j;
      }
    };
    for (let a = 0; a < count; a++) {
      const i = inCells[a];
      const home = cellOf[i];
      // The rest of this cell and the next one, then the three cells above
      for (let b = a + 1; b < cellStart[home + 2]; b++) add(i, inCells[b]);
      for (let b = cellStart[home + width - 1]; b < cellStart[home + width + 2]; b++) {
        add(i, inCells[b]);
      }
    }
  };

  const separate = () => {
    for (let p = 0; p < pairCount; p += 2) {
      const i = pairs[p];
      const j = pairs[p + 1];
      const dx = x[i] - x[j] || 1e-6;
      const dy = y[i] - y[j];
      const reach = radius[i] + radius[j];
      const squared = dx * dx + dy * dy;
      if (squared >= reach * reach) continue;
      const distance = Math.sqrt(squared);
      const overlap = reach - distance;
      const nx = dx / distance;
      const ny = dy / distance;
      contacts[i]++;
      contacts[j]++;

      // The lower one gives way less, which keeps deep piles from squashing
      const share = 0.5 + 0.22 * ny;
      let slide =
        (x[i] - startX[i] - x[j] + startX[j]) * -ny + (y[i] - startY[i] - y[j] + startY[j]) * nx;
      const grip = FRICTION * overlap;
      slide = Math.max(-grip, Math.min(grip, slide));
      const moveX = nx * overlap + ny * slide;
      const moveY = ny * overlap - nx * slide;
      x[i] += moveX * share;
      y[i] += moveY * share;
      x[j] -= moveX * (1 - share);
      y[j] -= moveY * (1 - share);
    }
  };

  const contain = () => {
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const margin = BUBBLES.reach + 0.02 + grain * 1.2;
    for (let i = 0; i < count; i++) {
      // The row of bubbles, which turns with the ring
      if (side[i] !== FALLING) {
        const across = cos * x[i] + sin * y[i];
        const up = cos * y[i] - sin * x[i];
        const isNear = side[i] === UPPER ? up < BUBBLES.y + margin : up > BUBBLES.y - margin;
        const bump = isNear
          ? 0.012 * Math.sin(across * 41 + seed) + 0.008 * Math.sin(across * 97)
          : 0;
        const limit =
          side[i] === UPPER
            ? BUBBLES.y + BUBBLES.reach + bump + radius[i] - up
            : BUBBLES.y - BUBBLES.reach + bump - radius[i] - up;
        if (side[i] === UPPER ? limit > 0 : limit < 0) {
          const grip = FRICTION * Math.abs(limit);
          const slide = cos * (x[i] - startX[i]) + sin * (y[i] - startY[i]);
          const back = Math.max(-grip, Math.min(grip, slide));
          x[i] += -sin * limit - cos * back;
          y[i] += cos * limit - sin * back;
          contacts[i] += 2;
        }
      }
      // The ring
      const squared = x[i] * x[i] + y[i] * y[i];
      const reach = 1 - radius[i];
      if (squared > reach * reach) {
        const distance = Math.sqrt(squared);
        const nx = x[i] / distance;
        const ny = y[i] / distance;
        const overlap = distance - reach;
        const slide = (x[i] - startX[i]) * -ny + (y[i] - startY[i]) * nx;
        const grip = FRICTION * overlap;
        const back = Math.max(-grip, Math.min(grip, slide));
        x[i] -= nx * overlap - ny * back;
        y[i] -= ny * overlap + nx * back;
        contacts[i] += 2;
      }
    }
  };

  const moveFinger = () => {
    if (!finger) return;
    const dx = finger.toX - finger.x;
    const dy = finger.toY - finger.y;
    const share = Math.min(1, (FINGER_SPEED * STEP) / (Math.hypot(dx, dy) || 1));
    finger.x += dx * share;
    finger.y += dy * share;
    finger.size = Math.min(FINGER, finger.size + STEP * 1.4);
    fingerSpeed = (Math.hypot(dx, dy) * share) / STEP;
  };

  /** Pushes sand out of the finger's way. Sand with nowhere to go slips under the fingertip. */
  const dig = () => {
    if (!finger) return;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    for (let i = 0; i < count; i++) {
      const dx = x[i] - finger.x;
      const dy = y[i] - finger.y;
      const reach = finger.size + radius[i];
      const squared = dx * dx + dy * dy;
      if (squared >= reach * reach || squared === 0) continue;
      const distance = Math.sqrt(squared);
      const push = ((reach - distance) / distance) * 0.7;
      const toX = x[i] + dx * push;
      const toY = y[i] + dy * push;
      const clearance = side[i] === FALLING ? 1 : Math.abs(cos * toY - sin * toX - BUBBLES.y);
      const room = Math.min(1 - Math.hypot(toX, toY), clearance - BUBBLES.reach);
      if (room < grain * 5) {
        // Less and less of a push towards the edge
        const share = Math.max(0, room / (grain * 5));
        x[i] += dx * push * share * share;
        y[i] += dy * push * share * share;
        continue;
      }
      x[i] = toX;
      y[i] = toY;
      isTouched[i] = 1;
    }
  };

  const turnRing = () => {
    if (flip) {
      flip.time += STEP;
      const { from, to, time } = flip;
      const ease = (t: number) => t * t * (3 - 2 * t);
      const first = ease(Math.min(1, time / HALF_TURN));
      const second = ease(Math.min(1, Math.max(0, time - HALF_TURN - PAUSE) / HALF_TURN));
      heldAt = from + ((to - from) * (first + second)) / 2;
      if (second === 1) {
        flip = null;
        heldAt = null;
      }
    }
    if (heldAt !== null) {
      const wanted = Math.max(-20, Math.min(20, (heldAt - angle) * 40));
      spin += (wanted - spin) * 0.45;
    } else {
      // A nudge at the top, where it could balance upside down
      const lean = Math.sin(angle) || (Math.cos(angle) < 0 ? 0.01 : 0);
      const drag = Math.abs(spin) > FAST ? RING_DRAG.fast : RING_DRAG.slow;
      spin += (-RIGHTING * lean - drag * spin) * STEP;
    }
    angle += spin * STEP;
    const upright = Math.round(angle / (2 * Math.PI)) * 2 * Math.PI;
    if (heldAt === null && Math.abs(angle - upright) < 0.005 && Math.abs(spin) < 0.03) {
      angle = 0;
      spin = 0;
    }
  };

  /** Works out the new layers from how the sand lies now. */
  const planLayers = () => {
    const own = (seed % 89) + ++stirs * 17;
    const columnOf = (at: number) =>
      Math.min(COLUMNS - 1, Math.max(0, Math.floor(((at + 1) / 2) * COLUMNS)));
    for (const at of [LOWER, UPPER]) {
      let tops = new Float32Array(COLUMNS).fill(NaN);
      for (let i = 0; i < count; i++) {
        if ((side[i] === UPPER) !== (at === UPPER)) continue;
        const column = columnOf(x[i]);
        if (!(tops[column] >= y[i])) tops[column] = y[i];
      }
      for (let round = 0; round < 2; round++) {
        tops = tops.map((top, n) => {
          const near = [tops[n - 1], top, tops[n + 1]].filter((value) => value > -2);
          return near.reduce((sum, value) => sum + value, 0) / near.length;
        });
      }
      for (let i = 0; i < count; i++) {
        if ((side[i] === UPPER) !== (at === UPPER)) continue;
        goalShade[i] = layerShade(x[i], y[i], tops[columnOf(x[i])] - y[i], own + at * 31);
      }
    }
  };

  const settleIntoLayers = () => {
    if (!isStirred) return;
    if (calm < LAYERS.from) isLayering = false;
    else if (!isLayering) {
      planLayers();
      isLayering = true;
    }
    if (!isLayering) return;
    for (let i = 0; i < count; i++) shade[i] += (goalShade[i] - shade[i]) * STEP * 4;
    if (calm > LAYERS.to) isStirred = isLayering = false;
  };

  /**
   * The liquid behind the glass takes the sand round with it, and gravity does the rest. If the
   * ring moved on its own, it would run into the sand faster than grains can make way.
   */
  const carry = () => {
    const sin = Math.sin(spin * STEP);
    const cos = Math.cos(spin * STEP);
    for (let i = 0; i < count; i++) {
      const [px, py, vx, vy] = [x[i], y[i], speedX[i], speedY[i]];
      x[i] = cos * px - sin * py;
      y[i] = sin * px + cos * py;
      speedX[i] = cos * vx - sin * vy;
      speedY[i] = sin * vx + cos * vy;
    }
  };

  const advance = () => {
    turnRing();
    if (spin !== 0) carry();
    moveFinger();
    isTouched.fill(0);
    const slowing = 1 - DRAG * STEP;
    for (let i = 0; i < count; i++) {
      startX[i] = x[i];
      startY[i] = y[i];
      speedY[i] -= GRAVITY * STEP;
      x[i] += speedX[i] * slowing * STEP;
      y[i] += speedY[i] * slowing * STEP;
    }
    findPairs();
    contacts.fill(0);
    for (let i = 0; i < ITERATIONS; i++) {
      dig();
      separate();
      contain();
    }

    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    let moving = 0;
    let isPouring = false;
    const isPlaying = spin !== 0 || heldAt !== null || finger !== null;
    calm = isPlaying ? 0 : calm + STEP;
    settleIntoLayers();
    const rest = REST * (1 + Math.max(0, calm - 1.5));
    for (let i = 0; i < count; i++) {
      let dx = x[i] - startX[i];
      let dy = y[i] - startY[i];
      if (contacts[i] > 1 && dx * dx + dy * dy < rest * rest) {
        x[i] = startX[i];
        y[i] = startY[i];
        speedX[i] = 0;
        speedY[i] = 0;
        continue;
      }
      moving++;
      const before = Math.max(
        Math.hypot(speedX[i], speedY[i]),
        isTouched[i] ? fingerSpeed * 0.55 : 0
      );
      const most =
        STEP * Math.min(MAX_SPEED, contacts[i] ? Math.max(before, MAX_REBOUND) : MAX_SPEED);
      const limit = most / Math.max(most, Math.hypot(dx, dy));
      dx *= limit;
      dy *= limit;
      speedX[i] = dx / STEP;
      speedY[i] = dy / STEP;
      if (side[i] === FALLING) {
        const up = cos * y[i] - sin * x[i];
        if (up < BUBBLES.y - BUBBLES.reach - 0.02 - radius[i]) side[i] = LOWER;
        else isPouring = true;
      }
    }
    quiet = moving > 2 || isPlaying || isStirred ? 0 : quiet + 1;
    if (quiet > 30 || (calm > CALM && !isPouring)) isAsleep = true;
  };

  /** Lets the next few grains through the gaps between the bubbles. */
  const release = (amount: number) => {
    for (let n = 0; n < amount; n++) {
      const gap = gaps[Math.floor(random() * gaps.length)];
      let next = -1;
      let best = Infinity;
      for (let i = 0; i < count; i++) {
        if (side[i] !== UPPER) continue;
        const distance = Math.abs(x[i] - gap) * 0.6 + (y[i] - BUBBLES.y);
        if (distance < best) [next, best] = [i, distance];
      }
      if (next < 0) return;
      side[next] = FALLING;
      fallen++;
    }
    isAsleep = false;
    quiet = 0;
    calm = Math.min(calm, CALM - 1.5);
  };

  // ---- Moving straight to another time, without waiting for the sand to fall
  const goalX = new Float32Array(count);
  const goalY = new Float32Array(count);
  const goalShade = new Float32Array(count);
  let isGliding = false;
  let isWaking = false;
  /** How the sand lay before looking at another time, to put it back afterwards. */
  let kept: { x: Float32Array; y: Float32Array; shade: Float32Array; side: Uint8Array } | null =
    null;

  const aimAt = (amount: number) => {
    for (let i = 0; i < count; i++) {
      const isLower = i < amount;
      goalX[i] = isLower ? homes.lowerX[i] : homes.upperX[i];
      goalY[i] = isLower ? homes.lowerY[i] : homes.upperY[i];
      goalShade[i] = isLower ? homes.lowerShade[i] : homes.upperShade[i];
      side[i] = isLower ? LOWER : UPPER;
    }
    fallen = amount;
    isGliding = true;
    isAsleep = false;
    speedX.fill(0);
    speedY.fill(0);
  };

  /** Gives every grain the nearest place in the new order, so they don't all cross over. */
  const relabel = () => {
    const place = (py: number, px: number) => Math.floor((py + 1) / 0.05) * 4 + px;
    for (const at of [LOWER, UPPER]) {
      const slots = Array.from({ length: count }, (_, i) => i).filter((i) =>
        at === LOWER ? i < fallen : i >= fallen
      );
      const grains = Array.from({ length: count }, (_, i) => i).filter(
        (i) => (side[i] === UPPER) === (at === UPPER)
      );
      const [homeX, homeY] =
        at === LOWER ? [homes.lowerX, homes.lowerY] : [homes.upperX, homes.upperY];
      slots.sort((a, b) => place(homeY[a], homeX[a]) - place(homeY[b], homeX[b]));
      grains.sort((a, b) => place(y[a], x[a]) - place(y[b], x[b]));
      slots.forEach((slot, n) => (order[slot] = grains[n]));
    }
    for (const values of [x, y, shade, radius]) {
      const old = values.slice();
      for (let i = 0; i < count; i++) values[i] = old[order[i]];
    }
    const old = side.slice();
    for (let i = 0; i < count; i++) side[i] = old[order[i]];
  };
  const order = new Int32Array(count);

  const glide = (seconds: number) => {
    const share = 1 - Math.exp(-seconds * 9);
    let farthest = 0;
    for (let i = 0; i < count; i++) {
      const dx = goalX[i] - x[i];
      const dy = goalY[i] - y[i];
      farthest = Math.max(farthest, (Math.abs(dx) + Math.abs(dy)) * (1 - share));
      x[i] += dx * share;
      y[i] += dy * share;
      shade[i] += (goalShade[i] - shade[i]) * share;
    }
    if (farthest > 0.002) return;
    x.set(goalX);
    y.set(goalY);
    shade.set(goalShade);
    isGliding = false;
    isAsleep = !isWaking;
    isWaking = false;
    quiet = 0;
  };

  const straighten = () => {
    angle = 0;
    spin = 0;
    heldAt = null;
    flip = null;
    finger = null;
  };

  /** Wakes the sand for playing, unless it's showing another time. */
  const startPlaying = () => {
    if (isGliding || kept) return false;
    isStirred = true;
    isAsleep = false;
    quiet = 0;
    return true;
  };

  aimAt(fallenAt(progress));
  x.set(goalX);
  y.set(goalY);
  shade.set(goalShade);
  isGliding = false;
  isAsleep = true;

  return {
    count,
    x,
    y,
    shade,
    radius,
    gaps,
    get angle() {
      return angle;
    },
    /** Nothing moves until it's woken by time or by someone playing with it. */
    get isAsleep() {
      return isAsleep;
    },
    /** Grains below the bubbles, or on their way there. */
    get fallen() {
      return fallen;
    },
    /** Counts what's really above the bubbles, for checks. */
    countAbove: () => side.reduce((sum, at) => sum + (at === UPPER ? 1 : 0), 0),

    step: (seconds: number) => {
      if (isAsleep) return;
      if (isGliding) return glide(seconds);
      spare = Math.min(MAX_STEPS * STEP, spare + seconds);
      for (; spare >= STEP && !isAsleep; spare -= STEP) advance();
    },

    /** Sets how much of the day is done. A preview is put back when it ends. */
    setProgress: (share: number, isPreview: boolean, isInstant = false) => {
      let amount = fallenAt(share);
      // A few grains at a time, so the picture can rest in between
      if (!isPreview && amount < count && amount > fallen && amount < fallen + due) amount = fallen;
      due = amount > fallen ? 1 : BATCH;
      if (isPreview) {
        if (!kept) {
          straighten();
          relabel();
          kept = { x: x.slice(), y: y.slice(), shade: shade.slice(), side: side.slice() };
        }
        if (amount !== fallen || !isGliding) aimAt(amount);
      } else if (kept) {
        fallen = kept.side.reduce((sum, at) => sum + (at === UPPER ? 0 : 1), 0);
        goalX.set(kept.x);
        goalY.set(kept.y);
        goalShade.set(kept.shade);
        side.set(kept.side);
        kept = null;
        isGliding = true;
        isWaking = true;
        isAsleep = false;
      } else if (amount < fallen || amount - fallen > count * JUMP) {
        straighten();
        relabel();
        aimAt(amount);
        isStirred = false;
      } else if (amount > fallen && !isGliding && spin === 0 && heldAt === null && !finger) {
        release(Math.min(3, amount - fallen));
      }
      if (isInstant && isGliding) glide(99);
    },

    /** Holds the ring at an angle, or lets go of it. It keeps the speed it had. */
    hold: (at: number | null) => {
      if (at === null) heldAt = flip ? heldAt : null;
      else if (startPlaying()) {
        flip = null;
        heldAt = at;
      }
    },

    /** Turns the ring right over and back up: 1 to the left, -1 to the right. */
    turnOver: (way: 1 | -1) => {
      if (flip || !startPlaying()) return;
      const upright = Math.round(angle / (2 * Math.PI)) * 2 * Math.PI;
      flip = { from: angle, to: upright + way * 2 * Math.PI, time: 0 };
    },

    /** Moves a finger through the sand, or lifts it. */
    touch: (at: { x: number; y: number } | null) => {
      if (!at) {
        finger = null;
        return;
      }
      if (!startPlaying()) return;
      // Not right up to the edge, where the sand would have nowhere to go
      const inside = Math.min(1, (1 - FINGER * 0.8) / (Math.hypot(at.x, at.y) || 1));
      const [toX, toY] = [at.x * inside, at.y * inside];
      if (finger) Object.assign(finger, { toX, toY });
      else finger = { x: toX, y: toY, toX, toY, size: 0 };
    },

    /** Height of the settled sand under a point, while the ring is upright. */
    surfaceAt: (at: number) => {
      let top = -Math.sqrt(Math.max(0, 1 - at * at));
      for (let i = 0; i < count; i++) {
        if (side[i] === LOWER && Math.abs(x[i] - at) < grain * 1.5) top = Math.max(top, y[i]);
      }
      return top;
    },
  };
}
