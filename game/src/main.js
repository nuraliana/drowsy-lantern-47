// Browser glue: keyboard and mouse input, the fixed-step loop, camera,
// event-to-effects wiring, and the staged states used for screenshots
// (#grid, #race, #final, #finish). Each staged state is reached by running
// the real simulation with an autopilot driver, so every screenshot shows a
// moment that genuinely happens in a race.

import { createRace, stepRace, TOTAL_LAPS } from './race.js';
import { createRenderer, VIEW_W, VIEW_H } from './render.js';
import { SoundBank } from './audio.js';
import { forwardSpeed } from './karts.js';
import { pointAt } from './track.js';

const canvas = document.getElementById('game');
canvas.width = VIEW_W;
canvas.height = VIEW_H;
const renderer = createRenderer(canvas);
const sound = new SoundBank();

const STEP = 1 / 60;
let race = createRace();
let mode = 'menu'; // menu | racing | paused | finished
let frozen = false; // staged screenshot states hold still
let clock = 0;
let banner = null;
let bannerAge = 99;
let lastCountdownLabel = null;
let accumulator = 0;
let lastFrame = performance.now();

const camera = { x: 720, y: 1330, zoom: 1.08 };

const keys = new Set();
let itemQueued = false;

function playerInput() {
  const up = keys.has('KeyW') || keys.has('ArrowUp');
  const down = keys.has('KeyS') || keys.has('ArrowDown');
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  return {
    throttle: up ? 1 : down ? -1 : 0,
    steer: (right ? 1 : 0) - (left ? 1 : 0),
    drift: keys.has('Space'),
    useItem: itemQueued,
  };
}

function showBanner(text) {
  banner = text;
  bannerAge = 0;
}

function startRace(seed = (Math.random() * 1e9) | 0) {
  race = createRace(seed);
  renderer.effects.reset();
  mode = 'racing';
  frozen = false;
  banner = null;
  bannerAge = 99;
  lastCountdownLabel = null;
  snapCameraToGrid();
  if (sound.ensure()) sound.startEngine();
}

function snapCameraToGrid() {
  const focus = pointAt(-120, 0);
  camera.x = focus.x;
  camera.y = focus.y - 30;
  camera.zoom = 1.08;
}

function handleEvents() {
  const fx = renderer.effects;
  for (const e of race.events.splice(0)) {
    switch (e.type) {
      case 'go':
        showBanner('GO!');
        sound.countdownBeep(true);
        break;
      case 'pickup':
        fx.burst(e.x, e.y, '#ffd98a', 16, 150, 0.55, 5);
        if (e.kart.isPlayer) sound.pickup();
        break;
      case 'useItem':
        if (e.item === 'boost') {
          fx.burst(e.x, e.y, '#ff9d3c', 18, 190, 0.5, 6);
          if (e.kart.isPlayer) sound.boost();
        } else if (e.item === 'shield' && e.kart.isPlayer) sound.shield();
        else if (e.item === 'oil' && e.kart.isPlayer) sound.oil();
        else if (e.item === 'firefly') {
          fx.burst(e.x, e.y, '#ffe95e', 12, 120, 0.5, 4);
          if (e.kart.isPlayer) sound.firefly();
        }
        break;
      case 'driftBoost':
        fx.burst(e.x, e.y, e.tier === 2 ? '#57d7ff' : '#ffb02e', 14, 160, 0.45, 5);
        if (e.kart.isPlayer) sound.driftBoost(e.tier);
        break;
      case 'fireflyHit':
      case 'oilHit':
        fx.burst(e.x, e.y, e.result === 'blocked' ? '#a8ecff' : '#ffe95e', 22, 210, 0.6, 6);
        if (e.kart.isPlayer) {
          if (e.result === 'blocked') sound.blocked();
          else {
            sound.hit();
            showBanner(e.type === 'oilHit' ? 'OIL SLICK!' : 'FIREFLY HIT!');
          }
        }
        break;
      case 'wall':
        fx.burst(e.x, e.y, '#cfd6e4', 8, 120, 0.35, 4);
        if (e.kart.isPlayer) sound.bump();
        break;
      case 'bump':
        if (e.kart.isPlayer || e.other.isPlayer) sound.bump();
        break;
      case 'lap':
        if (e.lap === TOTAL_LAPS) {
          showBanner('🏁 FINAL LAP!');
          sound.lap(true);
        } else if (e.lap > 1 && e.lap <= TOTAL_LAPS) {
          showBanner(`LAP ${e.lap}`);
          sound.lap(false);
        }
        break;
      case 'finish':
        mode = 'finished';
        sound.fanfare(race.player.position === 1);
        if (race.player.position === 1) {
          for (let i = 0; i < 5; i++) {
            fx.burst(
              race.player.x + (Math.random() - 0.5) * 260,
              race.player.y - 60 - Math.random() * 120,
              ['#ffb02e', '#ff5a76', '#57d7ff', '#2fd67c', '#ffe95e'][i],
              42, 260, 1.1, 5, 260,
            );
          }
        }
        break;
      default:
        break;
    }
  }
}

function stepSimulation(dt) {
  const input = playerInput();
  itemQueued = false;
  stepRace(race, input, dt, false);
  handleEvents();

  // Countdown beeps on label change.
  if (race.state === 'countdown') {
    const label = race.countdown > 2.6 ? '3' : race.countdown > 1.6 ? '2' : race.countdown > 0.6 ? '1' : 'GO';
    if (label !== lastCountdownLabel) {
      lastCountdownLabel = label;
      if (label !== 'GO') sound.countdownBeep(false);
    }
  }

  // Continuous effects: boost flames, drift smoke and sparks, skid marks,
  // off-road dust, firefly trails.
  const fx = renderer.effects;
  for (const kart of race.karts) {
    const speed = forwardSpeed(kart);
    if (kart.boostTimer > 0 && speed > 60) {
      fx.trail(kart.x - Math.cos(kart.angle) * 30, kart.y - Math.sin(kart.angle) * 30, '#ff9d3c', 7);
    }
    if (kart.drifting && speed > 120) {
      fx.skid(kart);
      fx.trail(kart.x - Math.cos(kart.angle) * 18, kart.y - Math.sin(kart.angle) * 18, 'rgba(230,230,240,0.8)', 6);
      if (kart.sparking) {
        fx.burst(kart.x, kart.y, kart.driftCharge > 1.55 ? '#57d7ff' : '#ffb02e', 2, 130, 0.3, 3.5);
      }
    }
    if (kart.offroad && speed > 130) {
      fx.trail(kart.x, kart.y, 'rgba(150,190,120,0.75)', 7);
    }
  }
  for (const f of race.hazards.fireflies) fx.trail(f.x, f.y, '#ffe95e', 4.5);
}

function updateCamera(dt) {
  const player = race.player;
  if (mode === 'menu') {
    // Slow orbit over the grid for the title backdrop.
    const focus = pointAt(-140, 0);
    camera.x = focus.x + Math.sin(clock * 0.12) * 90;
    camera.y = focus.y - 60 + Math.cos(clock * 0.09) * 40;
    camera.zoom += (1.04 - camera.zoom) * Math.min(1, dt * 2);
    return;
  }
  if (frozen) return;
  const lookX = player.x + player.vx * 0.42;
  const lookY = player.y + player.vy * 0.42;
  const blend = Math.min(1, dt * 4.2);
  camera.x += (lookX - camera.x) * blend;
  camera.y += (lookY - camera.y) * blend;
  const targetZoom = race.state === 'countdown' ? 1.12 : 1.18 - Math.min(0.1, Math.abs(forwardSpeed(player)) / 4200);
  camera.zoom += (targetZoom - camera.zoom) * Math.min(1, dt * 1.6);
}

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - lastFrame) / 1000;
  lastFrame = now;
  if (dt > 0.1) dt = 0.1;
  clock += dt;
  if (!frozen) bannerAge += dt;

  if ((mode === 'racing' || mode === 'finished') && !frozen) {
    accumulator += dt;
    while (accumulator >= STEP) {
      stepSimulation(STEP);
      accumulator -= STEP;
    }
    if (sound.engine) {
      sound.updateEngine(
        Math.min(1.25, Math.abs(forwardSpeed(race.player)) / 360),
        playerInput().throttle > 0,
        race.player.boostTimer > 0,
      );
    }
  }
  renderer.effects.update(dt);
  updateCamera(dt);
  renderer.draw(race, camera, {
    mode,
    clock,
    banner,
    bannerAge,
    muted: sound.muted,
  });
}

// ------------------------------------------------------------------ input

window.addEventListener('keydown', (event) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) {
    event.preventDefault();
  }
  if (event.repeat) return;
  keys.add(event.code);
  sound.ensure();
  if (event.code === 'KeyE' || event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
    itemQueued = true;
  }
  if (event.code === 'Enter' && mode === 'menu') startRace();
  else if (event.code === 'KeyR' && mode !== 'menu') startRace();
  else if (event.code === 'KeyP' && (mode === 'racing' || mode === 'paused')) {
    mode = mode === 'paused' ? 'racing' : 'paused';
  } else if (event.code === 'KeyM') {
    sound.ensure();
    sound.toggleMute();
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('pointerdown', () => {
  sound.ensure();
  if (mode === 'menu') startRace();
  else if (mode === 'finished') startRace();
  else itemQueued = true;
});

// ------------------------------------------------------- staged screenshots
// Each hash fast-forwards the genuine simulation under autopilot, then
// freezes on a frame that shows the moment clearly.

function fastForward(until, maxSeconds = 200) {
  let t = 0;
  while (t < maxSeconds) {
    stepRace(race, { throttle: 1, steer: 0, drift: false }, STEP, true);
    race.events.splice(0);
    t += STEP;
    if (until(race)) return true;
  }
  return false;
}

function stageGrid() {
  race = createRace(20261223);
  mode = 'racing';
  // Advance into the countdown so the "2" and two lit lamps show.
  for (let i = 0; i < 66; i++) stepRace(race, { throttle: 0, steer: 0 }, STEP, false);
  race.events.splice(0);
  camera.x = 645;
  camera.y = 1305;
  camera.zoom = 1.12;
  frozen = true;
}

function stageRace() {
  race = createRace(20261223);
  mode = 'racing';
  // Run until the player is on lap 2, mid-pack, freshly armed from a box
  // with rivals and the next row of boxes in frame.
  fastForward(
    (r) =>
      r.state === 'racing' &&
      r.player.lap === 2 &&
      r.player.item &&
      r.player.itemAge < 0.5 &&
      r.player.position >= 2 &&
      r.player.position <= 5,
    90,
  );
  race.events.splice(0);
  frameOnPlayer(1.16);
  frozen = true;
}

function stageFinal() {
  race = createRace(16);
  mode = 'racing';
  // Final lap, top-two duel, boost lit.
  const found = fastForward(
    (r) =>
      r.state === 'racing' &&
      r.player.lap === TOTAL_LAPS &&
      r.player.position <= 2 &&
      r.player.boostTimer > 0.25 &&
      Math.abs(r.standings[0].total - r.standings[1].total) < 300,
    160,
  );
  if (!found) {
    // Fall back to the closest final-lap duel the seed produced.
    race = createRace(16);
    fastForward((r) => r.player.lap === TOTAL_LAPS && r.player.position <= 3, 160);
  }
  race.events.splice(0);
  showBanner('🏁 FINAL LAP!');
  bannerAge = 0.6;
  frameOnPlayer(1.18);
  frozen = true;
}

function stageFinish() {
  // Try seeds until the autopilot genuinely wins, then freeze on the
  // results table over the home straight.
  for (const seed of [1, 2, 7, 11, 20261223, 42, 99, 1234]) {
    race = createRace(seed);
    fastForward((r) => r.state === 'finished', 200);
    if (race.player.position === 1) break;
  }
  mode = 'finished';
  race.events.splice(0);
  frameOnPlayer(1.06);
  frozen = true;
}

function frameOnPlayer(zoom) {
  const player = race.player;
  camera.x = player.x + player.vx * 0.35;
  camera.y = player.y + player.vy * 0.35;
  camera.zoom = zoom;
}

const stage = window.location.hash.replace('#', '');
if (stage === 'grid') stageGrid();
else if (stage === 'race') stageRace();
else if (stage === 'final') stageFinal();
else if (stage === 'finish') stageFinish();
else snapCameraToGrid();

requestAnimationFrame(frame);
