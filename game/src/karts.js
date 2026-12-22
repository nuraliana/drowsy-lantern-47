// Kart roster and the driving model. A kart carries a velocity vector that
// is deliberately not glued to its heading: lateral grip bleeds the sideways
// component away, and holding drift relaxes that grip so the kart slides,
// charges a boost, and fires it on release. The same step() drives the
// player, the seven AI rivals, and the headless simulation tests.

import { ROAD_HALF, RUNOFF, nearestOnTrack, pointAt } from './track.js';

export const ROSTER = [
  { name: 'YOU', body: '#17c8e8', trim: '#0b2e3d', helmet: '#ffffff', skill: 1 },
  { name: 'Miko', body: '#ff5a76', trim: '#fff3f6', helmet: '#7a1f3d', skill: 0.982 },
  { name: 'Sable', body: '#3c4bff', trim: '#dfe6ff', helmet: '#141a4d', skill: 0.972 },
  { name: 'Pico', body: '#2fd67c', trim: '#0d3b24', helmet: '#ffe9a8', skill: 0.964 },
  { name: 'Juno', body: '#ff8a2a', trim: '#40200a', helmet: '#fff6ea', skill: 0.955 },
  { name: 'Rafi', body: '#9b5cff', trim: '#f1e9ff', helmet: '#2c1454', skill: 0.946 },
  { name: 'Tila', body: '#ffcf3f', trim: '#4a3405', helmet: '#ff5a76', skill: 0.937 },
  { name: 'Bruno', body: '#e8e4da', trim: '#8a2f2f', helmet: '#8a2f2f', skill: 0.928 },
];

export const BASE_TOP_SPEED = 338;
export const BOOST_TOP_SPEED = 452;
export const OFFROAD_TOP_SPEED = 196;

export function makeKart(rosterIndex, gridSlot) {
  const spec = ROSTER[rosterIndex];
  // Two columns behind the start line, staggered like a real grid: pole on
  // the inside, each row a kart-length further back.
  const row = Math.floor(gridSlot / 2);
  const col = gridSlot % 2;
  const s = -52 - row * 76 - col * 22;
  const lateral = col === 0 ? -46 : 46;
  const spot = pointAt(s, lateral);
  return {
    id: rosterIndex,
    name: spec.name,
    body: spec.body,
    trim: spec.trim,
    helmet: spec.helmet,
    skill: spec.skill,
    isPlayer: rosterIndex === 0,
    x: spot.x,
    y: spot.y,
    angle: spot.angle,
    vx: 0,
    vy: 0,
    steerVis: 0,
    driftCharge: 0,
    drifting: false,
    boostTimer: 0,
    boostPower: 0,
    spinTimer: 0,
    spinDir: 1,
    shieldTimer: 0,
    item: null,
    itemAge: 0,
    trackIndex: spot.index,
    s: ((s % 1) + 1) % 1, // placeholder, replaced by race placement
    lateral,
    offroad: false,
    total: s, // unwrapped progress in px; negative until the line is crossed
    lap: 1,
    lapStart: 0,
    lapTimes: [],
    bestLap: null,
    finished: false,
    finishTime: null,
    position: gridSlot + 1,
    wheelSpin: 0,
    hitFlash: 0,
  };
}

export function forwardSpeed(kart) {
  return kart.vx * Math.cos(kart.angle) + kart.vy * Math.sin(kart.angle);
}

export function speedOf(kart) {
  return Math.hypot(kart.vx, kart.vy);
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// One physics tick. `input` = { throttle: -1..1, steer: -1..1, drift: bool }.
// `pace` scales top speed (AI skill and rubber-banding live there).
// Returns event flags the caller turns into particles and sound.
export function stepKart(kart, input, dt, pace = 1) {
  const events = { driftReleased: 0, hitWall: false, sparking: false };
  const near = nearestOnTrack(kart.x, kart.y, kart.trackIndex);
  kart.trackIndex = near.index;
  kart.lateral = near.lateral;
  kart.offroad = Math.abs(near.lateral) > ROAD_HALF;

  if (kart.boostTimer > 0) kart.boostTimer -= dt;
  if (kart.shieldTimer > 0) kart.shieldTimer -= dt;
  if (kart.hitFlash > 0) kart.hitFlash -= dt;
  if (kart.item) kart.itemAge += dt;

  const fx = Math.cos(kart.angle);
  const fy = Math.sin(kart.angle);
  let fwd = kart.vx * fx + kart.vy * fy;
  let lat = -kart.vx * fy + kart.vy * fx;

  if (kart.spinTimer > 0) {
    // Spun out: no drive, heading whirls, speed scrubs off fast.
    kart.spinTimer -= dt;
    kart.angle += kart.spinDir * 9.5 * dt * Math.min(1, kart.spinTimer + 0.25);
    fwd *= Math.exp(-2.6 * dt);
    lat *= Math.exp(-2.6 * dt);
    kart.drifting = false;
    kart.driftCharge = 0;
  } else {
    const boosting = kart.boostTimer > 0;
    let top = (boosting ? BOOST_TOP_SPEED : BASE_TOP_SPEED) * pace;
    if (kart.offroad && !boosting) top = Math.min(top, OFFROAD_TOP_SPEED);

    if (input.throttle > 0) {
      const pull = boosting ? 430 : 285;
      fwd += pull * input.throttle * dt * clamp(1 - fwd / (top * 1.12), 0.12, 1);
    } else if (input.throttle < 0) {
      if (fwd > 12) fwd += 420 * input.throttle * dt; // brake
      else fwd = Math.max(fwd + 150 * input.throttle * dt, -95); // reverse
    }
    // Rolling drag, stronger off the asphalt.
    const drag = kart.offroad ? 0.85 : 0.22;
    fwd -= fwd * drag * dt * (Math.abs(fwd) > top ? 2.4 : 1);
    if (fwd > top) fwd = Math.max(top, fwd - 260 * dt);

    // Steering authority grows with speed, then eases at the top end so the
    // kart stays catchable on the fast sweepers.
    const speedFactor = clamp(Math.abs(fwd) / 150, 0, 1) * (1 - 0.28 * clamp(Math.abs(fwd) / 460, 0, 1));
    const wantsDrift = input.drift && Math.abs(input.steer) > 0.25 && fwd > 165;
    if (wantsDrift && !kart.drifting) {
      kart.drifting = true;
      kart.driftCharge = 0;
      kart.driftDir = Math.sign(input.steer);
    }
    if (kart.drifting) {
      if (!input.drift || fwd < 120) {
        // Release: bank the charge as a boost. A long slide pays double.
        if (kart.driftCharge > 1.55) events.driftReleased = 2;
        else if (kart.driftCharge > 0.65) events.driftReleased = 1;
        if (events.driftReleased > 0) {
          kart.boostTimer = Math.max(kart.boostTimer, events.driftReleased === 2 ? 1.15 : 0.65);
        }
        kart.drifting = false;
        kart.driftCharge = 0;
      } else {
        kart.driftCharge += dt;
        events.sparking = kart.driftCharge > 0.65;
      }
    }
    const steerRate = (kart.drifting ? 3.05 : 2.25) * speedFactor;
    const steerInput = kart.drifting
      ? clamp(input.steer * 1.15, -1, 1)
      : input.steer;
    kart.angle += steerInput * steerRate * dt * Math.sign(fwd || 1);
    kart.steerVis += (input.steer - kart.steerVis) * Math.min(1, dt * 10);

    // Grip: kill lateral velocity. Drift keeps a third of it, which is what
    // makes the kart point into the corner while travelling across it.
    const grip = kart.drifting ? 2.1 : kart.offroad ? 5.2 : 8.5;
    lat *= Math.exp(-grip * dt);
    if (kart.drifting) fwd -= fwd * 0.1 * dt;
  }

  const nfx = Math.cos(kart.angle);
  const nfy = Math.sin(kart.angle);
  kart.vx = nfx * fwd - nfy * lat;
  kart.vy = nfy * fwd + nfx * lat;
  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;
  kart.wheelSpin += fwd * dt * 0.09;

  // Barrier: the shoulder ends at ROAD_HALF + RUNOFF. Push the kart back
  // inside and scrub the outward velocity instead of stopping it dead.
  const after = nearestOnTrack(kart.x, kart.y, kart.trackIndex);
  kart.trackIndex = after.index;
  kart.lateral = after.lateral;
  const limit = ROAD_HALF + RUNOFF;
  if (Math.abs(after.lateral) > limit) {
    const over = Math.abs(after.lateral) - limit;
    const side = Math.sign(after.lateral);
    const sm = pointAt(after.s, side * limit);
    kart.x = sm.x;
    kart.y = sm.y;
    const outward = (kart.vx * sm.nx + kart.vy * sm.ny) * side;
    if (outward > 0) {
      kart.vx -= sm.nx * side * outward * 1.35;
      kart.vy -= sm.ny * side * outward * 1.35;
      kart.vx *= 0.82;
      kart.vy *= 0.82;
      events.hitWall = outward > 60;
    }
    kart.lateral = side * limit;
    void over;
  }
  return events;
}

// Soft body contact: overlapping karts shove each other apart and trade a
// little momentum, so side-by-side racing is physical but never explosive.
export function collideKarts(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const min = 38;
  const d2 = dx * dx + dy * dy;
  if (d2 >= min * min || d2 === 0) return false;
  const d = Math.sqrt(d2);
  const nx = dx / d;
  const ny = dy / d;
  const push = (min - d) / 2;
  a.x -= nx * push;
  a.y -= ny * push;
  b.x += nx * push;
  b.y += ny * push;
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel < 0) {
    const impulse = -rel * 0.42;
    a.vx -= nx * impulse;
    a.vy -= ny * impulse;
    b.vx += nx * impulse;
    b.vy += ny * impulse;
  }
  return true;
}

export function spinOut(kart, rng) {
  if (kart.shieldTimer > 0) {
    kart.shieldTimer = 0;
    kart.hitFlash = 0.35;
    return 'blocked';
  }
  if (kart.spinTimer > 0) return 'already';
  kart.spinTimer = 1.05;
  kart.spinDir = rng() < 0.5 ? -1 : 1;
  kart.boostTimer = 0;
  kart.hitFlash = 0.4;
  return 'spun';
}
