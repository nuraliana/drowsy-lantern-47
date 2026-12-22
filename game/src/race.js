// The race itself: grid, countdown, three laps, live standings, finish.
// This module is pure simulation — no DOM, no canvas — so the identical code
// runs in the browser and in the Node test harness that fast-forwards whole
// races to prove every kart finishes and the player can win.

import { TRACK_LENGTH, nearestOnTrack, wrapS } from './track.js';
import { ROSTER, collideKarts, makeKart, stepKart } from './karts.js';
import { checkPickups, makeHazards, makeItemBoxes, stepBoxes, stepHazards, useItem } from './items.js';
import { aiInput, aiPace, aiWantsItem, armItemDelay, makeDriver } from './ai.js';

export const TOTAL_LAPS = 3;
export const COUNTDOWN_SECONDS = 3.6;

// Small deterministic RNG so a staged screenshot and a test race replay
// identically on every machine.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Grid order: the player starts sixth of eight, close enough to see the
// leaders, far enough back that the first lap is a genuine climb.
const GRID_ORDER = [1, 2, 3, 4, 5, 0, 6, 7];

export function createRace(seed = 20261223) {
  const rng = mulberry32(seed);
  const karts = GRID_ORDER.map((rosterIndex, slot) => makeKart(rosterIndex, slot));
  // karts[] is indexed by grid slot for placement; id is the roster index.
  // Re-sort into roster order so karts[0] is always the player, keeping each
  // kart's grid position in its fields.
  const byRoster = [...karts].sort((a, b) => a.id - b.id);
  for (const kart of byRoster) {
    const near = nearestOnTrack(kart.x, kart.y, kart.trackIndex);
    kart.trackIndex = near.index;
    // total already holds the (negative) grid offset from the line.
    kart.s = wrapS(kart.total);
    kart.lap = 1;
    kart.position = GRID_ORDER.indexOf(kart.id) + 1;
  }
  const race = {
    seed,
    rng,
    karts: byRoster,
    player: byRoster[0],
    drivers: byRoster.map((kart) => (kart.isPlayer ? null : makeDriver(kart, rng))),
    boxes: makeItemBoxes(),
    hazards: makeHazards(),
    standings: [...byRoster].sort((a, b) => a.position - b.position),
    trackLength: TRACK_LENGTH,
    state: 'countdown', // countdown -> racing -> finished
    countdown: COUNTDOWN_SECONDS,
    time: 0,
    events: [],
    playerThrottleAt: null,
    finalStandings: null,
  };
  return race;
}

export function countdownLabel(race) {
  if (race.state !== 'countdown') return null;
  if (race.countdown > 2.6) return '3';
  if (race.countdown > 1.6) return '2';
  if (race.countdown > 0.6) return '1';
  return 'GO!';
}

// Advance one tick. `playerInput` drives kart 0 unless `autopilot` is set,
// in which case the player kart is driven by the AI at full skill (used by
// tests and screenshot staging). Events accumulate in race.events for the
// presentation layer to consume; the simulation never reads them back.
export function stepRace(race, playerInput, dt, autopilot = false) {
  const events = race.events;

  if (race.state === 'countdown') {
    race.countdown -= dt;
    if (playerInput.throttle > 0 && race.playerThrottleAt === null) {
      race.playerThrottleAt = race.countdown;
    }
    if (playerInput.throttle <= 0) race.playerThrottleAt = null;
    if (race.countdown <= 0) {
      race.state = 'racing';
      race.time = 0;
      // A launch timed inside the final beat earns a starting boost; holding
      // the throttle through the whole count just revs.
      const timed = race.playerThrottleAt !== null && race.playerThrottleAt < 0.75;
      if (timed || autopilot) race.player.boostTimer = 0.9;
      for (const kart of race.karts) kart.lapStart = 0;
      events.push({ type: 'go', kart: race.player });
    }
    return;
  }

  race.time += dt;
  stepBoxes(race.boxes, dt);

  for (const kart of race.karts) {
    let input;
    let pace = 1;
    if (kart.isPlayer && !autopilot) {
      input = playerInput;
      if (input.useItem) {
        const used = useItem(kart, race);
        if (used) events.push({ type: 'useItem', kart, item: used, x: kart.x, y: kart.y });
      }
    } else {
      const driver = kart.isPlayer ? race.autopilotDriver || (race.autopilotDriver = makeDriver(kart, race.rng)) : race.drivers[kart.id];
      driver.aggression = kart.isPlayer ? 1.12 : driver.aggression;
      input = aiInput(kart, driver, race, dt);
      pace = kart.isPlayer ? 1.005 : aiPace(kart, race.player);
      if (aiWantsItem(kart, driver, race, dt)) {
        const used = useItem(kart, race);
        if (used) events.push({ type: 'useItem', kart, item: used, x: kart.x, y: kart.y });
        armItemDelay(driver, race.rng);
      }
    }
    if (kart.finished) {
      // Finished karts coast home under AI control for the backdrop.
      const driver = race.drivers[kart.id] || (race.drivers[kart.id] = makeDriver(kart, race.rng));
      input = aiInput(kart, driver, race, dt);
      pace = 0.8;
    }
    const fx = stepKart(kart, input, dt, pace);
    if (fx.driftReleased) events.push({ type: 'driftBoost', kart, tier: fx.driftReleased, x: kart.x, y: kart.y });
    if (fx.hitWall) events.push({ type: 'wall', kart, x: kart.x, y: kart.y });
    kart.sparking = fx.sparking;
    kart.inputSteer = input.steer;
    kart.inputThrottle = input.throttle;
  }

  for (let i = 0; i < race.karts.length; i++) {
    for (let j = i + 1; j < race.karts.length; j++) {
      if (collideKarts(race.karts[i], race.karts[j])) {
        events.push({ type: 'bump', kart: race.karts[i], other: race.karts[j] });
      }
    }
  }

  checkPickups(race, events);
  stepHazards(race, dt, events);
  updateProgress(race, events);
  updateStandings(race);

  if (race.player.finished && race.state === 'racing') {
    race.state = 'finished';
    race.finalStandings = finalOrder(race);
    events.push({ type: 'finish', kart: race.player });
  }
}

function updateProgress(race, events) {
  for (const kart of race.karts) {
    const near = nearestOnTrack(kart.x, kart.y, kart.trackIndex);
    kart.trackIndex = near.index;
    let delta = near.s - kart.s;
    if (delta > TRACK_LENGTH / 2) delta -= TRACK_LENGTH;
    if (delta < -TRACK_LENGTH / 2) delta += TRACK_LENGTH;
    // Guard against a teleport-sized jump ever corrupting the lap count.
    delta = Math.max(-60, Math.min(60, delta));
    kart.total += delta;
    kart.s = near.s;
    kart.lateral = near.lateral;

    const lapNow = Math.floor(kart.total / TRACK_LENGTH) + 1;
    if (lapNow > kart.lap && !kart.finished) {
      const lapTime = race.time - kart.lapStart;
      if (kart.lap >= 1 && lapTime > 5) {
        kart.lapTimes.push(lapTime);
        if (kart.bestLap === null || lapTime < kart.bestLap) kart.bestLap = lapTime;
      }
      kart.lapStart = race.time;
      kart.lap = lapNow;
      if (kart.isPlayer) events.push({ type: 'lap', kart, lap: lapNow });
    }
    if (!kart.finished && kart.total >= TOTAL_LAPS * TRACK_LENGTH) {
      kart.finished = true;
      kart.finishTime = race.time;
      const lapTime = race.time - kart.lapStart;
      if (lapTime > 5) {
        kart.lapTimes.push(lapTime);
        if (kart.bestLap === null || lapTime < kart.bestLap) kart.bestLap = lapTime;
      }
      events.push({ type: 'kartFinished', kart });
    }
  }
}

function updateStandings(race) {
  const order = [...race.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.total - a.total;
  });
  order.forEach((kart, i) => {
    kart.position = i + 1;
  });
  race.standings = order;
}

// Final table: finishers by time, the rest by progress with an estimated
// gap, exactly as the results screen shows it.
export function finalOrder(race) {
  updateStandings(race);
  return race.standings.map((kart, i) => ({
    position: i + 1,
    kart,
    time: kart.finished ? kart.finishTime : null,
    gap: kart.finished
      ? kart.finishTime - race.standings[0].finishTime
      : (TOTAL_LAPS * TRACK_LENGTH - kart.total) / 300,
  }));
}

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export { ROSTER };
