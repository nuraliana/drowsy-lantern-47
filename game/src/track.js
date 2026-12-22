// Lantern Loop circuit geometry: a closed Catmull-Rom centreline sampled into
// an arc-length table. Everything else (physics, AI, minimap, scenery) reads
// positions from this table, so the road the player sees is exactly the road
// the simulation measures progress on.

export const WORLD = { w: 2600, h: 1700 };
export const ROAD_HALF = 96; // half the drivable asphalt width, in world px
export const RUNOFF = 58; // grass shoulder before the barrier pushes back

// Control points of the harbour circuit, in driving order. The start/finish
// line sits on the southern straight; from there the loop sweeps east past
// the pier, climbs the bridge on the east shore, flicks through an S-bend
// under the lighthouse hill, runs the northern straight, then folds back
// through a tight western hairpin before rejoining the home straight.
const CONTROL = [
  [720, 1390],
  [1180, 1390],
  [1620, 1345],
  [1990, 1195],
  [2215, 930],
  [2155, 645],
  [1895, 465],
  [1575, 565],
  [1290, 430],
  [1030, 295],
  [705, 295],
  [445, 405],
  [295, 640],
  [300, 940],
  [455, 1205],
  [585, 1340],
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 *
      (2 * p1[0] +
        (-p0[0] + p2[0]) * t +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 *
      (2 * p1[1] +
        (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

const SAMPLES_PER_SEGMENT = 48;

function buildSamples() {
  const pts = [];
  const n = CONTROL.length;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n];
    const p3 = CONTROL[(i + 2) % n];
    for (let j = 0; j < SAMPLES_PER_SEGMENT; j++) {
      pts.push(catmull(p0, p1, p2, p3, j / SAMPLES_PER_SEGMENT));
    }
  }
  const samples = [];
  let length = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    const [nx, ny] = pts[(i + 1) % pts.length];
    const seg = Math.hypot(nx - x, ny - y);
    samples.push({ x, y, s: length, seg });
    length += seg;
  }
  for (let i = 0; i < samples.length; i++) {
    const prev = samples[(i - 1 + samples.length) % samples.length];
    const next = samples[(i + 1) % samples.length];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const m = Math.hypot(dx, dy) || 1;
    samples[i].tx = dx / m;
    samples[i].ty = dy / m;
    samples[i].nx = -samples[i].ty;
    samples[i].ny = samples[i].tx;
    samples[i].angle = Math.atan2(samples[i].ty, samples[i].tx);
  }
  // Signed curvature from heading change over a short window; the AI uses it
  // to brake for the hairpin and to lean toward the inside of a bend.
  const total = samples.length;
  for (let i = 0; i < total; i++) {
    const a = samples[(i - 10 + total) % total].angle;
    const b = samples[(i + 10) % total].angle;
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    samples[i].curve = d;
  }
  return { samples, length };
}

const built = buildSamples();
export const SAMPLES = built.samples;
export const TRACK_LENGTH = built.length;
export const SAMPLE_COUNT = SAMPLES.length;

export function wrapS(s) {
  const r = s % TRACK_LENGTH;
  return r < 0 ? r + TRACK_LENGTH : r;
}

// Point on the centreline at arc length s, shifted sideways by `lateral`
// (positive = left of travel direction... in screen space, toward the
// inside of a right-hand bend). Returns position plus heading frame.
export function pointAt(s, lateral = 0) {
  const target = wrapS(s);
  let lo = 0;
  let hi = SAMPLE_COUNT - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (SAMPLES[mid].s <= target) lo = mid;
    else hi = mid - 1;
  }
  const a = SAMPLES[lo];
  const b = SAMPLES[(lo + 1) % SAMPLE_COUNT];
  const f = a.seg > 0 ? (target - a.s) / a.seg : 0;
  const x = a.x + (b.x - a.x) * f;
  const y = a.y + (b.y - a.y) * f;
  return {
    x: x + a.nx * lateral,
    y: y + a.ny * lateral,
    tx: a.tx,
    ty: a.ty,
    nx: a.nx,
    ny: a.ny,
    angle: a.angle,
    curve: a.curve,
    index: lo,
  };
}

// Nearest centreline sample to (x, y), searching a window around a hint index
// so a kart can never snap across the infield to a parallel straight.
export function nearestOnTrack(x, y, hintIndex) {
  const window = 90;
  let best = hintIndex;
  let bestD2 = Infinity;
  for (let k = -window; k <= window; k++) {
    const i = (((hintIndex + k) % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT;
    const dx = x - SAMPLES[i].x;
    const dy = y - SAMPLES[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  const sm = SAMPLES[best];
  const lateral = (x - sm.x) * sm.nx + (y - sm.y) * sm.ny;
  const along = (x - sm.x) * sm.tx + (y - sm.y) * sm.ty;
  return {
    index: best,
    s: wrapS(sm.s + along),
    lateral,
    distance: Math.sqrt(bestD2),
    angle: sm.angle,
    curve: sm.curve,
  };
}

// Global nearest sample, used once when a kart is placed on the grid.
export function nearestIndexGlobal(x, y) {
  let best = 0;
  let bestD2 = Infinity;
  for (let i = 0; i < SAMPLE_COUNT; i += 4) {
    const dx = x - SAMPLES[i].x;
    const dy = y - SAMPLES[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  return nearestOnTrack(x, y, best).index;
}

// Item-box rows sit at these fractions of a lap, four boxes abreast.
export const ITEM_ROWS = [0.16, 0.42, 0.68, 0.9];
export const ITEM_LATERALS = [-57, -19, 19, 57];

// Named corners, for the HUD ticker and the trackside boards.
export const CORNERS = [
  { at: 0.02, name: 'Lantern Straight' },
  { at: 0.2, name: 'Pier Sweep' },
  { at: 0.34, name: 'Bridge Climb' },
  { at: 0.5, name: 'Firefly Esses' },
  { at: 0.66, name: 'Lighthouse Run' },
  { at: 0.8, name: 'Harbour Hairpin' },
  { at: 0.94, name: 'Market Bend' },
];

export function cornerNameAt(s) {
  const f = wrapS(s) / TRACK_LENGTH;
  let name = CORNERS[0].name;
  for (const c of CORNERS) if (f >= c.at) name = c.name;
  return name;
}
