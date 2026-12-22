// Item boxes and the four things that can come out of them. The draw is
// weighted by race position: leaders mostly find shields and oil to defend
// with, while a kart at the back is far likelier to pull a firefly or a
// boost — the classic comeback economy that keeps all eight karts in play.

import { ITEM_LATERALS, ITEM_ROWS, TRACK_LENGTH, pointAt } from './track.js';
import { spinOut } from './karts.js';

export const ITEMS = {
  boost: { label: 'Turbo Lantern', icon: '»', color: '#ffb02e' },
  shield: { label: 'Glass Shield', icon: '◍', color: '#57d7ff' },
  oil: { label: 'Oil Slick', icon: '●', color: '#b8a6ff' },
  firefly: { label: 'Homing Firefly', icon: '✦', color: '#ffe95e' },
};

const WEIGHTS = {
  // [boost, shield, oil, firefly] by position band: front, mid, back.
  front: [0.32, 0.36, 0.28, 0.04],
  mid: [0.42, 0.24, 0.18, 0.16],
  back: [0.48, 0.14, 0.1, 0.28],
};
const ORDER = ['boost', 'shield', 'oil', 'firefly'];

export function rollItem(position, rng) {
  const band = position <= 2 ? WEIGHTS.front : position <= 5 ? WEIGHTS.mid : WEIGHTS.back;
  let r = rng();
  for (let i = 0; i < ORDER.length; i++) {
    r -= band[i];
    if (r <= 0) return ORDER[i];
  }
  return 'boost';
}

export function makeItemBoxes() {
  const boxes = [];
  for (const frac of ITEM_ROWS) {
    for (const lateral of ITEM_LATERALS) {
      const spot = pointAt(frac * TRACK_LENGTH, lateral);
      boxes.push({
        x: spot.x,
        y: spot.y,
        s: frac * TRACK_LENGTH,
        lateral,
        active: true,
        respawn: 0,
        phase: boxes.length * 0.7,
      });
    }
  }
  return boxes;
}

export function stepBoxes(boxes, dt) {
  for (const box of boxes) {
    if (!box.active) {
      box.respawn -= dt;
      if (box.respawn <= 0) box.active = true;
    }
  }
}

// Fireflies in flight and oil on the asphalt. Both are plain state stepped
// by the race; the renderer only reads them.
export function makeHazards() {
  return { fireflies: [], oils: [] };
}

// Use the kart's held item. Returns a short event string for sound/particles,
// or null when the kart holds nothing.
export function useItem(kart, race) {
  const item = kart.item;
  if (!item) return null;
  kart.item = null;
  kart.itemAge = 0;
  if (item === 'boost') {
    kart.boostTimer = Math.max(kart.boostTimer, 1.7);
    return 'boost';
  }
  if (item === 'shield') {
    kart.shieldTimer = 9;
    return 'shield';
  }
  if (item === 'oil') {
    const back = 34;
    race.hazards.oils.push({
      x: kart.x - Math.cos(kart.angle) * back,
      y: kart.y - Math.sin(kart.angle) * back,
      owner: kart.id,
      age: 0,
      life: 22,
      r: 18,
    });
    return 'oil';
  }
  // Firefly: hunts the kart directly ahead in the standings; a leader's
  // firefly instead circles back for second place, so it is never wasted.
  const sorted = race.standings;
  const myPlace = sorted.indexOf(kart);
  const target = myPlace > 0 ? sorted[myPlace - 1] : sorted[1];
  race.hazards.fireflies.push({
    x: kart.x + Math.cos(kart.angle) * 30,
    y: kart.y + Math.sin(kart.angle) * 30,
    vx: Math.cos(kart.angle) * 380,
    vy: Math.sin(kart.angle) * 380,
    owner: kart.id,
    targetId: target ? target.id : -1,
    age: 0,
    life: 5.5,
  });
  return 'firefly';
}

export function stepHazards(race, dt, events) {
  const { fireflies, oils } = race.hazards;
  for (let i = fireflies.length - 1; i >= 0; i--) {
    const f = fireflies[i];
    f.age += dt;
    const target = race.karts[f.targetId];
    if (target && !target.finished) {
      const dx = target.x - f.x;
      const dy = target.y - f.y;
      const d = Math.hypot(dx, dy) || 1;
      const steer = 3.4 * dt;
      f.vx += (dx / d) * 620 * steer;
      f.vy += (dy / d) * 620 * steer;
      const sp = Math.hypot(f.vx, f.vy) || 1;
      const want = 515;
      f.vx = (f.vx / sp) * want;
      f.vy = (f.vy / sp) * want;
      if (d < 30) {
        const result = spinOut(target, race.rng);
        events.push({ type: 'fireflyHit', kart: target, result, x: f.x, y: f.y });
        fireflies.splice(i, 1);
        continue;
      }
    }
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    if (f.age > f.life) fireflies.splice(i, 1);
  }

  for (let i = oils.length - 1; i >= 0; i--) {
    const oil = oils[i];
    oil.age += dt;
    if (oil.age > oil.life) {
      oils.splice(i, 1);
      continue;
    }
    if (oil.age < 0.6) continue; // the dropper gets a moment to clear it
    for (const kart of race.karts) {
      if (kart.finished || kart.spinTimer > 0) continue;
      const dx = kart.x - oil.x;
      const dy = kart.y - oil.y;
      if (dx * dx + dy * dy < (oil.r + 14) * (oil.r + 14)) {
        const result = spinOut(kart, race.rng);
        events.push({ type: 'oilHit', kart, result, x: oil.x, y: oil.y });
        if (result !== 'already') oils.splice(i, 1);
        break;
      }
    }
  }
}

// Box pickup: a kart with empty hands that touches a live box takes it.
export function checkPickups(race, events) {
  for (const box of race.boxes) {
    if (!box.active) continue;
    for (const kart of race.karts) {
      if (kart.item || kart.finished) continue;
      const dx = kart.x - box.x;
      const dy = kart.y - box.y;
      if (dx * dx + dy * dy < 36 * 36) {
        box.active = false;
        box.respawn = 6;
        kart.item = rollItem(kart.position, race.rng);
        kart.itemAge = 0;
        events.push({ type: 'pickup', kart, item: kart.item, x: box.x, y: box.y });
        break;
      }
    }
  }
}
