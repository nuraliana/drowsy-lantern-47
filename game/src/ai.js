// Rival drivers. Each AI aims at a point ahead on the centreline, shifted
// toward the inside of the coming bend and by a personal lane preference, so
// the field spreads across the road instead of queueing on one rail. They
// brake for curvature they can see coming, drift the hairpin, hunt item
// boxes when empty-handed, and spend what they pick up. Rubber-banding is a
// gentle pace factor based on the gap to the player — enough to keep the
// pack honest, never enough to teleport a rival back into contention.

import { ROAD_HALF, pointAt } from './track.js';
import { forwardSpeed } from './karts.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Per-kart driving personality, derived from the roster slot so a rematch
// with the same seed races the same way.
export function makeDriver(kart, rng) {
  return {
    lane: (rng() * 2 - 1) * 34,
    aggression: 0.85 + rng() * 0.3,
    itemDelay: 0,
    wobblePhase: rng() * Math.PI * 2,
    driftHold: 0,
  };
}

export function aiInput(kart, driver, race, dt) {
  const speed = Math.max(0, forwardSpeed(kart));
  const lookAhead = 105 + speed * 0.62;
  const ahead = pointAt(kart.total + lookAhead, 0);
  const farAhead = pointAt(kart.total + lookAhead + 190, 0);

  // Racing line: lean inside the bend (curve sign points at the apex side),
  // keep a personal lane, and drift toward a live item box when unarmed.
  let targetLateral = driver.lane - clamp(ahead.curve * 150, -52, 52);
  if (!kart.item) {
    let bestBox = null;
    let bestGap = 340;
    for (const box of race.boxes) {
      if (!box.active) continue;
      let gap = box.s - (((kart.total % race.trackLength) + race.trackLength) % race.trackLength);
      if (gap < -race.trackLength / 2) gap += race.trackLength;
      if (gap > 30 && gap < bestGap) {
        bestGap = gap;
        bestBox = box;
      }
    }
    if (bestBox) targetLateral = bestBox.lateral;
  }
  targetLateral = clamp(targetLateral, -ROAD_HALF + 26, ROAD_HALF - 26);

  const target = pointAt(kart.total + lookAhead, targetLateral);
  const desired = Math.atan2(target.y - kart.y, target.x - kart.x);
  const diff = angleDiff(desired, kart.angle);
  const steer = clamp(diff * 2.1, -1, 1);

  // Corner speed from the sharpest curvature in the braking zone.
  const bend = Math.max(Math.abs(ahead.curve), Math.abs(farAhead.curve) * 0.85);
  const cornerSpeed = 372 - clamp(bend * 300, 0, 205) * (2 - driver.aggression);
  let throttle = 1;
  if (speed > cornerSpeed + 26) throttle = -0.55;
  else if (speed > cornerSpeed) throttle = 0.15;
  if (Math.abs(diff) > 1.15 && speed > 130) throttle = -0.4; // badly sideways: gather it up
  if (kart.offroad) throttle = Math.max(throttle, 0.85); // power back to the asphalt

  // Drift the tight stuff: commit when the bend is sharp and the kart is
  // already turning, hold through the apex, release for the boost.
  let drift = false;
  if (driver.driftHold > 0) {
    driver.driftHold -= dt;
    drift = true;
    if (Math.abs(diff) < 0.12 && driver.driftHold < 0.5) drift = false;
  } else if (bend > 0.38 && speed > 200 && Math.abs(steer) > 0.55 && kart.boostTimer <= 0) {
    driver.driftHold = 0.85 + driver.aggression * 0.5;
    drift = true;
  }

  return { throttle, steer, drift };
}

// Pace multiplier: roster skill plus a soft rubber band around the player.
export function aiPace(kart, player) {
  const gap = player.total - kart.total; // positive: rival is behind
  const band = clamp(gap / 3200, -0.035, 0.04);
  return kart.skill + band;
}

// When to spend a held item. Boosts want a straight, oil wants a pursuer,
// shields go up early, fireflies fly as soon as the target is in range.
export function aiWantsItem(kart, driver, race, dt) {
  if (!kart.item) return false;
  driver.itemDelay -= dt;
  if (driver.itemDelay > 0) return false;
  const ahead = pointAt(kart.total + 240, 0);
  const straight = Math.abs(ahead.curve) < 0.22;
  switch (kart.item) {
    case 'boost':
      return straight && !kart.offroad;
    case 'shield':
      return kart.itemAge > 0.8;
    case 'oil': {
      const behind = race.standings[kart.position]; // position is 1-based; this is the kart behind
      return kart.itemAge > 1.2 && (!behind || kart.total - behind.total < 420);
    }
    case 'firefly': {
      const target = race.standings[kart.position - 2] || race.standings[1];
      return !!target && Math.abs(target.total - kart.total) < 950 && kart.itemAge > 0.6;
    }
    default:
      return false;
  }
}

export function armItemDelay(driver, rng) {
  driver.itemDelay = 1.1 + rng() * 3.2;
}
