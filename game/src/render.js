// Presentation: a pre-rendered dusk-harbour circuit (grass, water, pier,
// grandstand, lighthouse, market stalls, lanterns) with dynamic karts,
// items, particles and HUD drawn over it each frame. The static layer is
// painted once into an offscreen canvas the size of the world; skid marks
// accumulate on a second one, so a frame is mostly two drawImage calls.

import { ROAD_HALF, SAMPLES, TRACK_LENGTH, WORLD, cornerNameAt, pointAt } from './track.js';
import { ITEMS } from './items.js';
import { TOTAL_LAPS, countdownLabel, formatTime, mulberry32 } from './race.js';
import { forwardSpeed } from './karts.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';
const INK = '#141824';
const PAPER = '#fff8ea';
const AMBER = '#ffb02e';

function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function centrelinePath(ctx) {
  ctx.beginPath();
  SAMPLES.forEach((s, i) => (i === 0 ? ctx.moveTo(s.x, s.y) : ctx.lineTo(s.x, s.y)));
  ctx.closePath();
}

function distToTrack(x, y) {
  let best = Infinity;
  for (let i = 0; i < SAMPLES.length; i += 6) {
    const dx = x - SAMPLES[i].x;
    const dy = y - SAMPLES[i].y;
    const d = dx * dx + dy * dy;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

// ---------------------------------------------------------------- scenery

function paintWater(ctx, rng) {
  const blobs = [
    { x: 2430, y: 720, rx: 470, ry: 700, rot: 0.12 },
    { x: 2240, y: 1560, rx: 620, ry: 330, rot: -0.2 },
    { x: 130, y: 1560, rx: 420, ry: 300, rot: 0.3 },
    { x: 1290, y: 90, rx: 900, ry: 210, rot: 0 },
  ];
  for (const b of blobs) {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.rot);
    const grad = ctx.createRadialGradient(0, 0, 40, 0, 0, Math.max(b.rx, b.ry));
    grad.addColorStop(0, '#3d8ab5');
    grad.addColorStop(0.75, '#2a6d94');
    grad.addColorStop(1, '#21597c');
    ctx.fillStyle = '#eccf92'; // sand rim
    ctx.beginPath();
    ctx.ellipse(0, 0, b.rx + 26, b.ry + 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, b.rx, b.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    // Sunset sparkle: short warm dashes scattered on the surface.
    ctx.strokeStyle = 'rgba(255,190,110,0.5)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * 0.92;
      const x = Math.cos(a) * b.rx * r;
      const y = Math.sin(a) * b.ry * r;
      const len = 12 + rng() * 30;
      ctx.beginPath();
      ctx.moveTo(x - len / 2, y);
      ctx.lineTo(x + len / 2, y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function paintGround(ctx, rng) {
  const grad = ctx.createLinearGradient(0, 0, WORLD.w, WORLD.h);
  grad.addColorStop(0, '#55a86e');
  grad.addColorStop(0.55, '#47925f');
  grad.addColorStop(1, '#3c8154');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, WORLD.w, WORLD.h);
  // Mown patches and dusk-warm variation.
  for (let i = 0; i < 260; i++) {
    const x = rng() * WORLD.w;
    const y = rng() * WORLD.h;
    const r = 40 + rng() * 150;
    ctx.fillStyle = rng() < 0.5 ? 'rgba(255,220,150,0.05)' : 'rgba(10,40,25,0.08)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.6, rng() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  paintWater(ctx, rng);
  // Infield market plaza.
  ctx.fillStyle = '#dec08e';
  rounded(ctx, 760, 640, 880, 470, 90);
  ctx.fill();
  ctx.fillStyle = 'rgba(120,85,45,0.18)';
  for (let x = 800; x < 1620; x += 56) ctx.fillRect(x, 660, 3, 430);
  for (let y = 680; y < 1090; y += 56) ctx.fillRect(780, y, 840, 3);
}

function paintRoad(ctx) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Gravel apron, then kerbs, then asphalt with a worn racing line.
  centrelinePath(ctx);
  ctx.strokeStyle = '#c9b183';
  ctx.lineWidth = ROAD_HALF * 2 + 64;
  ctx.stroke();
  centrelinePath(ctx);
  ctx.strokeStyle = '#a8905f';
  ctx.lineWidth = ROAD_HALF * 2 + 64;
  ctx.setLineDash([4, 26]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Kerbs: alternating red/white blocks along both edges of every bend.
  for (let i = 0; i < SAMPLES.length; i += 3) {
    const s = SAMPLES[i];
    if (Math.abs(s.curve) < 0.24) continue;
    for (const side of [-1, 1]) {
      const x = s.x + s.nx * side * (ROAD_HALF + 7);
      const y = s.y + s.ny * side * (ROAD_HALF + 7);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(s.angle);
      ctx.fillStyle = (Math.floor(i / 3) % 2 === 0) ? '#e8452f' : '#fff6e8';
      ctx.fillRect(-11, -8, 22, 16);
      ctx.restore();
    }
  }

  centrelinePath(ctx);
  const asphalt = ctx.createLinearGradient(0, 0, WORLD.w, WORLD.h);
  asphalt.addColorStop(0, '#5a6274');
  asphalt.addColorStop(0.5, '#4d5468');
  asphalt.addColorStop(1, '#454d61');
  ctx.strokeStyle = asphalt;
  ctx.lineWidth = ROAD_HALF * 2;
  ctx.stroke();
  centrelinePath(ctx);
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = ROAD_HALF * 1.25;
  ctx.stroke();
  // Edge lines.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    SAMPLES.forEach((s, i) => {
      const x = s.x + s.nx * side * (ROAD_HALF - 7);
      const y = s.y + s.ny * side * (ROAD_HALF - 7);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255,248,234,0.85)';
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  // Centre dashes.
  ctx.beginPath();
  SAMPLES.forEach((s, i) => (i === 0 ? ctx.moveTo(s.x, s.y) : ctx.lineTo(s.x, s.y)));
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255,214,120,0.55)';
  ctx.lineWidth = 5;
  ctx.setLineDash([34, 30]);
  ctx.stroke();
  ctx.setLineDash([]);

  paintStartLine(ctx);
  paintGridSlots(ctx);
}

function paintStartLine(ctx) {
  const at = pointAt(0, 0);
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate(at.angle);
  const rows = 4;
  const cols = 12;
  const cellW = 13;
  const cellH = (ROAD_HALF * 2) / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#141824' : '#fff8ea';
      ctx.fillRect(-rows * cellW / 2 + r * cellW, -ROAD_HALF + c * cellH, cellW, cellH);
    }
  }
  ctx.restore();
  // Gantry over the line: two posts, a banner, bunting.
  const left = pointAt(0, -ROAD_HALF - 34);
  const right = pointAt(0, ROAD_HALF + 34);
  ctx.strokeStyle = '#232838';
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(left.x, left.y);
  ctx.lineTo(right.x, right.y);
  ctx.stroke();
  for (const post of [left, right]) {
    ctx.fillStyle = '#232838';
    ctx.beginPath();
    ctx.arc(post.x, post.y, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = AMBER;
    ctx.beginPath();
    ctx.arc(post.x, post.y, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  const mid = pointAt(0, 0);
  ctx.save();
  ctx.translate(mid.x, mid.y);
  ctx.rotate(mid.angle + Math.PI / 2);
  ctx.fillStyle = '#1d2334';
  rounded(ctx, -168, -30, 336, 60, 14);
  ctx.fill();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 3;
  rounded(ctx, -168, -30, 336, 60, 14);
  ctx.stroke();
  ctx.fillStyle = PAPER;
  ctx.font = `900 30px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('LANTERN LOOP', 0, -8);
  ctx.fillStyle = AMBER;
  ctx.font = `800 15px ${FONT}`;
  ctx.fillText('G R A N D   P R I X', 0, 17);
  ctx.restore();
}

function paintGridSlots(ctx) {
  ctx.strokeStyle = 'rgba(255,248,234,0.75)';
  ctx.lineWidth = 4;
  for (let slot = 0; slot < 8; slot++) {
    const row = Math.floor(slot / 2);
    const col = slot % 2;
    const s = -52 - row * 76 - col * 22;
    const spot = pointAt(s, col === 0 ? -46 : 46);
    ctx.save();
    ctx.translate(spot.x, spot.y);
    ctx.rotate(spot.angle);
    ctx.strokeRect(-30, -23, 60, 46);
    ctx.restore();
  }
}

function paintTree(ctx, x, y, r, rng) {
  ctx.fillStyle = 'rgba(8,30,20,0.35)';
  ctx.beginPath();
  ctx.ellipse(x + r * 0.35, y + r * 0.4, r, r * 0.8, 0, 0, Math.PI * 2);
  ctx.fill();
  const greens = ['#2c7a4b', '#358a56', '#3f9c62', '#4cae6e'];
  for (let i = 0; i < 5; i++) {
    const a = rng() * Math.PI * 2;
    const d = rng() * r * 0.45;
    ctx.fillStyle = greens[Math.floor(rng() * greens.length)];
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.55 + rng() * 0.3), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,205,130,0.35)';
  ctx.beginPath();
  ctx.arc(x - r * 0.3, y - r * 0.35, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
}

function paintGrandstand(ctx, rng) {
  // North of the home straight, facing the grid.
  const x = 560;
  const y = 1055;
  ctx.fillStyle = 'rgba(8,20,30,0.35)';
  rounded(ctx, x + 14, y + 18, 620, 150, 18);
  ctx.fill();
  ctx.fillStyle = '#2a3049';
  rounded(ctx, x, y, 620, 150, 18);
  ctx.fill();
  const crowd = ['#ffb02e', '#ff5a76', '#57d7ff', '#fff3d6', '#2fd67c', '#ff8a2a', '#e8e4da'];
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i < 52; i++) {
      ctx.fillStyle = crowd[Math.floor(rng() * crowd.length)];
      ctx.beginPath();
      ctx.arc(x + 26 + i * 11.4 + (row % 2) * 5, y + 78 + row * 15, 4.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#1d2334';
  rounded(ctx, x - 8, y - 6, 636, 52, 14);
  ctx.fill();
  ctx.fillStyle = AMBER;
  ctx.font = `900 30px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★ LANTERN LOOP GRAND PRIX ★', x + 310, y + 21);
  // Flag poles on the roof.
  for (let i = 0; i < 7; i++) {
    const fx = x + 40 + i * 90;
    ctx.strokeStyle = '#e8e4da';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx, y - 4);
    ctx.lineTo(fx, y - 44);
    ctx.stroke();
    ctx.fillStyle = crowd[i % crowd.length];
    ctx.beginPath();
    ctx.moveTo(fx, y - 44);
    ctx.lineTo(fx + 30, y - 36);
    ctx.lineTo(fx, y - 27);
    ctx.closePath();
    ctx.fill();
  }
}

function paintStall(ctx, x, y, w, h, color, rng) {
  ctx.fillStyle = 'rgba(8,20,30,0.3)';
  rounded(ctx, x + 8, y + 10, w, h, 8);
  ctx.fill();
  ctx.fillStyle = '#6b4a2c';
  rounded(ctx, x, y, w, h, 8);
  ctx.fill();
  // Striped awning.
  ctx.save();
  rounded(ctx, x - 6, y - 8, w + 12, h * 0.62, 10);
  ctx.clip();
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? color : '#fff6e8';
    ctx.fillRect(x - 6 + (i * (w + 12)) / 8, y - 8, (w + 12) / 8, h * 0.62);
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(255,190,90,0.9)';
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.arc(x + 14 + i * (w - 28) / 4, y + h - 12, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  void rng;
}

function paintBoat(ctx, x, y, angle, hull, sail) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = 'rgba(10,35,55,0.4)';
  ctx.beginPath();
  ctx.ellipse(6, 8, 58, 20, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = hull;
  ctx.beginPath();
  ctx.moveTo(-56, -15);
  ctx.quadraticCurveTo(30, -22, 62, 0);
  ctx.quadraticCurveTo(30, 22, -56, 15);
  ctx.quadraticCurveTo(-66, 0, -56, -15);
  ctx.fill();
  ctx.fillStyle = '#f3e2c2';
  ctx.beginPath();
  ctx.moveTo(-44, -9);
  ctx.quadraticCurveTo(26, -14, 48, 0);
  ctx.quadraticCurveTo(26, 14, -44, 9);
  ctx.quadraticCurveTo(-52, 0, -44, -9);
  ctx.fill();
  ctx.fillStyle = sail;
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(-6, -52);
  ctx.lineTo(30, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#5a4028';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-6, 4);
  ctx.lineTo(-6, -54);
  ctx.stroke();
  ctx.restore();
}

function paintPier(ctx) {
  // Wooden jetty reaching into the south-east harbour.
  ctx.save();
  ctx.translate(1960, 1490);
  ctx.rotate(0.5);
  ctx.fillStyle = '#7a5a38';
  ctx.fillRect(0, -26, 430, 52);
  ctx.strokeStyle = 'rgba(60,38,18,0.7)';
  ctx.lineWidth = 3;
  for (let x = 8; x < 430; x += 34) {
    ctx.beginPath();
    ctx.moveTo(x, -26);
    ctx.lineTo(x, 26);
    ctx.stroke();
  }
  ctx.fillStyle = '#5a4028';
  for (let x = 20; x < 430; x += 68) {
    ctx.beginPath();
    ctx.arc(x, -32, 7, 0, Math.PI * 2);
    ctx.arc(x, 32, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function paintLighthouse(ctx) {
  const x = 865;
  const y = 168;
  ctx.fillStyle = 'rgba(8,20,30,0.35)';
  ctx.beginPath();
  ctx.ellipse(x + 16, y + 20, 52, 40, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#e8452f' : '#fff6e8';
    ctx.beginPath();
    ctx.ellipse(x, y + 34 - i * 17, 40 - i * 5, 15, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#232838';
  ctx.beginPath();
  ctx.arc(x, y - 42, 19, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffe95e';
  ctx.beginPath();
  ctx.arc(x, y - 42, 11, 0, Math.PI * 2);
  ctx.fill();
}

function paintLanterns(ctx) {
  // Paper lanterns on poles all the way round, alternating sides; their
  // glow is baked in, the flicker is drawn live over the brightest few.
  for (let s = 120; s < TRACK_LENGTH; s += 235) {
    const side = Math.floor(s / 235) % 2 === 0 ? -1 : 1;
    const spot = pointAt(s, side * (ROAD_HALF + 44));
    const glow = ctx.createRadialGradient(spot.x, spot.y, 2, spot.x, spot.y, 58);
    glow.addColorStop(0, 'rgba(255,190,90,0.55)');
    glow.addColorStop(1, 'rgba(255,190,90,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2c2118';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(spot.x, spot.y + 16);
    ctx.lineTo(spot.x, spot.y - 6);
    ctx.stroke();
    ctx.fillStyle = '#ff9d3c';
    ctx.beginPath();
    ctx.ellipse(spot.x, spot.y - 14, 11, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath();
    ctx.ellipse(spot.x - 3, spot.y - 18, 4.5, 7, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function paintTyres(ctx) {
  // Tyre stacks guarding the hairpin and the esses exits.
  for (const frac of [0.78, 0.815, 0.47, 0.53]) {
    for (let k = 0; k < 5; k++) {
      const spot = pointAt(frac * TRACK_LENGTH + k * 34, -(ROAD_HALF + 40));
      for (let ring = 0; ring < 3; ring++) {
        ctx.fillStyle = ring % 2 === 0 ? '#22262f' : '#e8452f';
        ctx.beginPath();
        ctx.arc(spot.x, spot.y - ring * 4, 15 - ring * 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#11141c';
      ctx.beginPath();
      ctx.arc(spot.x, spot.y - 8, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function paintScenery(ctx) {
  const rng = mulberry32(987654);
  paintGround(ctx, rng);
  paintPier(ctx);
  paintBoat(ctx, 2380, 430, 0.7, '#8a2f2f', '#fff6e8');
  paintBoat(ctx, 2470, 980, -0.4, '#1d5273', '#ffd98a');
  paintBoat(ctx, 2300, 1420, 0.25, '#276b43', '#fff6e8');
  paintBoat(ctx, 420, 1540, -0.9, '#6b4a2c', '#ffb3c2');
  paintRoad(ctx);
  paintGrandstand(ctx, rng);
  paintLighthouse(ctx);
  paintStall(ctx, 880, 760, 150, 92, '#e8452f', rng);
  paintStall(ctx, 1120, 720, 150, 92, '#21c8d7', rng);
  paintStall(ctx, 1330, 800, 150, 92, '#ff8a2a', rng);
  paintStall(ctx, 980, 940, 150, 92, '#9b5cff', rng);
  paintStall(ctx, 1240, 960, 150, 92, '#2fd67c', rng);
  paintTyres(ctx);
  // Trees wherever they clear the road and the plaza.
  let planted = 0;
  for (let tries = 0; tries < 900 && planted < 150; tries++) {
    const x = 50 + rng() * (WORLD.w - 100);
    const y = 50 + rng() * (WORLD.h - 100);
    if (distToTrack(x, y) < ROAD_HALF + 95) continue;
    if (x > 720 && x < 1700 && y > 600 && y < 1150) continue; // plaza
    if (x > 520 && x < 1220 && y > 1000 && y < 1250) continue; // grandstand
    paintTree(ctx, x, y, 26 + rng() * 30, rng);
    planted++;
  }
  paintLanterns(ctx);
  // Dusk wash: warm from the west, deep blue creeping from the east.
  const wash = ctx.createLinearGradient(0, 0, WORLD.w, 0);
  wash.addColorStop(0, 'rgba(255,150,70,0.13)');
  wash.addColorStop(0.55, 'rgba(255,150,70,0.02)');
  wash.addColorStop(1, 'rgba(25,35,90,0.16)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, WORLD.w, WORLD.h);
}

// ---------------------------------------------------------------- dynamic

export class Effects {
  constructor() {
    this.particles = [];
    this.skids = document.createElement('canvas');
    this.skids.width = WORLD.w;
    this.skids.height = WORLD.h;
    this.skidCtx = this.skids.getContext('2d');
  }

  reset() {
    this.particles.length = 0;
    this.skidCtx.clearRect(0, 0, WORLD.w, WORLD.h);
  }

  burst(x, y, color, count, speed, life, size, gravity = 0) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.7);
      this.particles.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        age: 0,
        life: life * (0.6 + Math.random() * 0.7),
        size: size * (0.6 + Math.random() * 0.8),
        color,
        gravity,
      });
    }
  }

  trail(x, y, color, size) {
    this.particles.push({
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 8,
      vx: (Math.random() - 0.5) * 30,
      vy: (Math.random() - 0.5) * 30,
      age: 0,
      life: 0.4 + Math.random() * 0.25,
      size,
      color,
      gravity: 0,
    });
  }

  skid(kart) {
    const ctx = this.skidCtx;
    ctx.fillStyle = 'rgba(18,20,28,0.5)';
    for (const side of [-1, 1]) {
      const bx = kart.x - Math.cos(kart.angle) * 16 - Math.sin(kart.angle) * side * 15;
      const by = kart.y - Math.sin(kart.angle) * 16 + Math.cos(kart.angle) * side * 15;
      ctx.beginPath();
      ctx.arc(bx, by, 4.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  update(dt) {
    const list = this.particles;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.age += dt;
      if (p.age >= p.life) {
        list.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    if (list.length > 900) list.splice(0, list.length - 900);
  }

  draw(ctx) {
    for (const p of this.particles) {
      const f = 1 - p.age / p.life;
      ctx.globalAlpha = Math.min(1, f * 1.6);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.5 + f * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

function drawKart(ctx, kart, clock) {
  // Player beacon: a pulsing white/cyan ring so YOU is never lost in the pack.
  if (kart.isPlayer) {
    const pulse = 46 + Math.sin(clock * 5) * 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(kart.x, kart.y + 4, pulse, pulse * 0.72, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(23,200,232,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(kart.x, kart.y + 4, pulse + 7, (pulse + 7) * 0.72, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(kart.x, kart.y);
  ctx.scale(1.2, 1.2);
  // Ground shadow first, unrotated offset for a low sun.
  ctx.fillStyle = 'rgba(10,18,28,0.38)';
  ctx.beginPath();
  ctx.ellipse(7, 10, 30, 19, kart.angle, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(kart.angle);

  const boosting = kart.boostTimer > 0;
  if (boosting) {
    const flame = 26 + Math.sin(clock * 40 + kart.id) * 7;
    for (const side of [-1, 1]) {
      const grad = ctx.createLinearGradient(-24, side * 10, -24 - flame, side * 10);
      grad.addColorStop(0, 'rgba(255,240,180,0.95)');
      grad.addColorStop(0.4, 'rgba(255,150,50,0.85)');
      grad.addColorStop(1, 'rgba(255,70,30,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-23, side * 10 - 5);
      ctx.lineTo(-24 - flame, side * 10);
      ctx.lineTo(-23, side * 10 + 5);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Wheels; the fronts visibly steer.
  ctx.fillStyle = '#161a24';
  for (const [wx, wy, front] of [[17, -17, 1], [17, 17, 1], [-17, -18, 0], [-17, 18, 0]]) {
    ctx.save();
    ctx.translate(wx, wy);
    if (front) ctx.rotate(kart.steerVis * 0.45);
    rounded(ctx, -8, -5.5, 16, 11, 4);
    ctx.fill();
    ctx.fillStyle = '#3c4356';
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#161a24';
    ctx.restore();
  }

  // Body: nose cone, side pods, seat, rear wing.
  ctx.fillStyle = kart.body;
  ctx.beginPath();
  ctx.moveTo(30, 0);
  ctx.quadraticCurveTo(24, -13, 6, -14);
  ctx.lineTo(-14, -15);
  ctx.quadraticCurveTo(-24, -14, -24, 0);
  ctx.quadraticCurveTo(-24, 14, -14, 15);
  ctx.lineTo(6, 14);
  ctx.quadraticCurveTo(24, 13, 30, 0);
  ctx.fill();
  ctx.strokeStyle = 'rgba(10,14,24,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = kart.trim;
  ctx.beginPath();
  ctx.moveTo(30, 0);
  ctx.quadraticCurveTo(20, -7, 8, -7);
  ctx.lineTo(8, 7);
  ctx.quadraticCurveTo(20, 7, 30, 0);
  ctx.fill();
  // Racing stripe.
  ctx.fillStyle = 'rgba(255,248,234,0.85)';
  ctx.fillRect(-16, -3, 26, 6);
  // Side pods.
  ctx.fillStyle = kart.body;
  rounded(ctx, -12, -21, 24, 9, 4);
  ctx.fill();
  rounded(ctx, -12, 12, 24, 9, 4);
  ctx.fill();
  // Seat and driver.
  ctx.fillStyle = '#232838';
  rounded(ctx, -18, -11, 20, 22, 7);
  ctx.fill();
  ctx.fillStyle = kart.trim;
  ctx.beginPath();
  ctx.ellipse(-4, 0, 10, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  // Arms to the wheel.
  ctx.strokeStyle = kart.trim;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-2, -9);
  ctx.lineTo(9, -6);
  ctx.moveTo(-2, 9);
  ctx.lineTo(9, 6);
  ctx.stroke();
  ctx.strokeStyle = '#161a24';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(11, 0, 7, -1.2, 1.2);
  ctx.stroke();
  // Helmet with visor.
  ctx.fillStyle = kart.helmet;
  ctx.beginPath();
  ctx.arc(-5, 0, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,248,234,0.9)';
  ctx.beginPath();
  ctx.ellipse(-7, -3, 4, 5.5, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1a2233';
  ctx.beginPath();
  ctx.ellipse(1, 0, 4.5, 7, 0, -Math.PI / 2, Math.PI / 2);
  ctx.fill();
  // Rear wing.
  ctx.fillStyle = kart.trim;
  rounded(ctx, -30, -20, 9, 40, 4);
  ctx.fill();
  ctx.fillStyle = kart.body;
  ctx.fillRect(-30, -20, 9, 7);
  ctx.fillRect(-30, 13, 9, 7);

  if (kart.hitFlash > 0) {
    ctx.globalAlpha = Math.min(0.75, kart.hitFlash * 1.8);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(0, 0, 32, 23, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  if (kart.shieldTimer > 0) {
    const pulse = 40 + Math.sin(clock * 6 + kart.id) * 3;
    const grad = ctx.createRadialGradient(kart.x, kart.y, 8, kart.x, kart.y, pulse);
    grad.addColorStop(0, 'rgba(120,225,255,0.05)');
    grad.addColorStop(0.85, 'rgba(120,225,255,0.16)');
    grad.addColorStop(1, 'rgba(160,240,255,0.55)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(kart.x, kart.y, pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(190,245,255,0.8)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(kart.x, kart.y, pulse, clock * 2, clock * 2 + Math.PI * 1.4);
    ctx.stroke();
  }

  // Name plate; the player's is cyan with a bouncing marker arrow.
  ctx.font = `800 15px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = kart.isPlayer ? 'YOU' : kart.name;
  const w = ctx.measureText(label).width + 16;
  ctx.fillStyle = kart.isPlayer ? 'rgba(23,200,232,0.97)' : 'rgba(16,20,32,0.72)';
  rounded(ctx, kart.x - w / 2, kart.y - 68, w, 22, 11);
  ctx.fill();
  ctx.fillStyle = kart.isPlayer ? INK : PAPER;
  ctx.fillText(label, kart.x, kart.y - 57);
  if (kart.isPlayer) {
    const bob = Math.sin(clock * 5) * 3;
    ctx.fillStyle = '#17c8e8';
    ctx.beginPath();
    ctx.moveTo(kart.x - 9, kart.y - 45 + bob);
    ctx.lineTo(kart.x + 9, kart.y - 45 + bob);
    ctx.lineTo(kart.x, kart.y - 34 + bob);
    ctx.closePath();
    ctx.fill();
  }
}

function drawItemBox(ctx, box, clock) {
  if (!box.active) return;
  const bob = Math.sin(clock * 3.2 + box.phase) * 4;
  const spin = Math.sin(clock * 2.4 + box.phase) * 0.35;
  ctx.save();
  ctx.translate(box.x, box.y + bob);
  ctx.fillStyle = 'rgba(10,18,28,0.3)';
  ctx.beginPath();
  ctx.ellipse(0, 22 - bob, 20, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 46);
  glow.addColorStop(0, 'rgba(255,220,120,0.55)');
  glow.addColorStop(1, 'rgba(255,220,120,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(spin);
  const grad = ctx.createLinearGradient(-19, -19, 19, 19);
  grad.addColorStop(0, '#ffe9a8');
  grad.addColorStop(0.5, '#ffb02e');
  grad.addColorStop(1, '#ff7a2a');
  ctx.fillStyle = grad;
  rounded(ctx, -19, -19, 38, 38, 9);
  ctx.fill();
  ctx.strokeStyle = '#fff6e8';
  ctx.lineWidth = 3;
  rounded(ctx, -19, -19, 38, 38, 9);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(122,63,10,0.65)';
  ctx.lineWidth = 2.5;
  rounded(ctx, -12, -12, 24, 24, 6);
  ctx.stroke();
  ctx.fillStyle = '#5c2e06';
  ctx.font = `900 26px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?', 0, 1);
  ctx.restore();
}

function drawHazards(ctx, race, clock) {
  for (const oil of race.hazards.oils) {
    const fade = Math.min(1, oil.age * 3) * Math.min(1, (oil.life - oil.age) / 2);
    ctx.save();
    ctx.translate(oil.x, oil.y);
    ctx.globalAlpha = 0.82 * fade;
    ctx.fillStyle = '#14101f';
    ctx.beginPath();
    ctx.ellipse(0, 0, oil.r + 5, oil.r * 0.78, oil.x % 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.5 * fade;
    ctx.fillStyle = '#7a5cff';
    ctx.beginPath();
    ctx.ellipse(-5, -4, oil.r * 0.45, oil.r * 0.28, 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2fd6c8';
    ctx.beginPath();
    ctx.ellipse(7, 5, oil.r * 0.3, oil.r * 0.18, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (const f of race.hazards.fireflies) {
    const glow = ctx.createRadialGradient(f.x, f.y, 2, f.x, f.y, 42);
    glow.addColorStop(0, 'rgba(255,245,160,0.95)');
    glow.addColorStop(0.35, 'rgba(255,210,80,0.55)');
    glow.addColorStop(1, 'rgba(255,210,80,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(f.x, f.y, 42, 0, Math.PI * 2);
    ctx.fill();
    const flap = Math.sin(clock * 34 + f.age * 20) * 0.7;
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(Math.atan2(f.vy, f.vx));
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.rotate(side * (0.7 + flap * 0.4));
      ctx.beginPath();
      ctx.ellipse(-4, side * 9, 11, 4.5, side * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#5c4306';
    ctx.beginPath();
    ctx.ellipse(0, 0, 10, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe95e';
    ctx.beginPath();
    ctx.arc(-5, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ------------------------------------------------------------------- HUD

function panel(ctx, x, y, w, h, alpha = 0.88) {
  ctx.fillStyle = `rgba(34,42,70,${alpha})`;
  rounded(ctx, x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,200,110,0.35)';
  ctx.lineWidth = 1.5;
  rounded(ctx, x, y, w, h, 14);
  ctx.stroke();
}

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

function drawHud(ctx, race, ui) {
  const player = race.player;
  ctx.textBaseline = 'middle';

  // Lap counter, top-left, impossible to miss.
  panel(ctx, 18, 16, 196, 84);
  ctx.fillStyle = AMBER;
  ctx.font = `800 15px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('LAP', 36, 38);
  ctx.fillStyle = PAPER;
  ctx.font = `900 46px ${FONT}`;
  ctx.fillText(`${Math.min(player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 34, 72);
  ctx.fillStyle = 'rgba(255,248,234,0.75)';
  ctx.font = `700 14px ${FONT}`;
  ctx.fillText(cornerNameAt(player.s), 118, 74);

  // Race clock and best lap, top-centre.
  panel(ctx, VIEW_W / 2 - 118, 16, 236, 64);
  ctx.textAlign = 'center';
  ctx.fillStyle = PAPER;
  ctx.font = `900 30px ${FONT}`;
  ctx.fillText(formatTime(race.time), VIEW_W / 2, 40);
  ctx.fillStyle = 'rgba(255,248,234,0.75)';
  ctx.font = `700 14px ${FONT}`;
  ctx.fillText(player.bestLap ? `BEST LAP  ${formatTime(player.bestLap)}` : 'BEST LAP  --:--.-', VIEW_W / 2, 66);

  // Position, top-right.
  panel(ctx, VIEW_W - 214, 16, 196, 84);
  ctx.textAlign = 'right';
  ctx.fillStyle = AMBER;
  ctx.font = `800 15px ${FONT}`;
  ctx.fillText('POSITION', VIEW_W - 36, 38);
  ctx.fillStyle = player.position === 1 ? '#ffe95e' : PAPER;
  ctx.font = `900 46px ${FONT}`;
  ctx.fillText(`${ORDINALS[player.position - 1]}`, VIEW_W - 92, 72);
  ctx.fillStyle = 'rgba(255,248,234,0.75)';
  ctx.font = `800 22px ${FONT}`;
  ctx.fillText('/ 8', VIEW_W - 34, 74);

  // Live standings tower, left edge.
  panel(ctx, 18, 118, 158, 8 * 27 + 16, 0.8);
  race.standings.forEach((kart, i) => {
    const y = 118 + 21 + i * 27;
    if (kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,176,46,0.28)';
      rounded(ctx, 24, y - 12, 146, 24, 7);
      ctx.fill();
    }
    ctx.fillStyle = kart.body;
    rounded(ctx, 32, y - 8, 16, 16, 4);
    ctx.fill();
    ctx.fillStyle = PAPER;
    ctx.font = `800 15px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`${i + 1}`, 56, y + 1);
    ctx.font = kart.isPlayer ? `900 15px ${FONT}` : `700 15px ${FONT}`;
    ctx.fillText(kart.name, 76, y + 1);
    if (kart.finished) {
      ctx.fillStyle = '#ffe95e';
      ctx.textAlign = 'right';
      ctx.fillText('🏁', 168, y + 1);
    }
  });

  // Item slot, bottom-left.
  panel(ctx, 18, VIEW_H - 118, 210, 100);
  ctx.textAlign = 'left';
  ctx.fillStyle = AMBER;
  ctx.font = `800 14px ${FONT}`;
  ctx.fillText('ITEM', 36, VIEW_H - 96);
  if (player.item) {
    const item = ITEMS[player.item];
    ctx.fillStyle = item.color;
    rounded(ctx, 36, VIEW_H - 84, 52, 52, 12);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.font = `900 32px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(item.icon, 62, VIEW_H - 57);
    ctx.textAlign = 'left';
    ctx.fillStyle = PAPER;
    ctx.font = `800 16px ${FONT}`;
    const words = item.label.split(' ');
    ctx.fillText(words[0], 100, VIEW_H - 68);
    ctx.fillText(words.slice(1).join(' '), 100, VIEW_H - 46);
    ctx.fillStyle = 'rgba(255,248,234,0.75)';
    ctx.font = `700 13px ${FONT}`;
    ctx.fillText('press E', 100, VIEW_H - 28);
  } else {
    ctx.strokeStyle = 'rgba(255,248,234,0.35)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    rounded(ctx, 36, VIEW_H - 84, 52, 52, 12);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,248,234,0.7)';
    ctx.font = `700 15px ${FONT}`;
    ctx.fillText('grab a ?', 100, VIEW_H - 66);
    ctx.fillText('box!', 100, VIEW_H - 44);
  }

  drawMinimap(ctx, race);
  drawSpeedo(ctx, race);

  // Controls strip, bottom-centre.
  ctx.fillStyle = 'rgba(15,19,32,0.55)';
  rounded(ctx, VIEW_W / 2 - 330, VIEW_H - 42, 660, 30, 15);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,248,234,0.92)';
  ctx.font = `700 14.5px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('W A S D / ←↑↓→  drive      SPACE  drift      E  item      P  pause      R  restart      M  mute', VIEW_W / 2, VIEW_H - 26);

  if (ui.muted) {
    ctx.fillStyle = 'rgba(15,19,32,0.7)';
    rounded(ctx, VIEW_W - 92, 112, 74, 30, 15);
    ctx.fill();
    ctx.fillStyle = PAPER;
    ctx.font = `800 14px ${FONT}`;
    ctx.fillText('MUTED', VIEW_W - 55, 128);
  }
}

function drawMinimap(ctx, race) {
  const w = 252;
  const h = 166;
  const x = VIEW_W - w - 18;
  const y = VIEW_H - h - 18;
  panel(ctx, x, y, w, h, 0.84);
  const scale = Math.min((w - 28) / WORLD.w, (h - 28) / WORLD.h);
  const ox = x + (w - WORLD.w * scale) / 2;
  const oy = y + (h - WORLD.h * scale) / 2;
  ctx.beginPath();
  SAMPLES.forEach((s, i) => {
    const px = ox + s.x * scale;
    const py = oy + s.y * scale;
    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255,248,234,0.9)';
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.strokeStyle = '#454b59';
  ctx.lineWidth = 4;
  ctx.stroke();
  // Start line tick.
  const start = pointAt(0, 0);
  ctx.fillStyle = '#ffe95e';
  ctx.fillRect(ox + start.x * scale - 2, oy + start.y * scale - 6, 4, 12);
  for (const kart of race.standings) {
    ctx.fillStyle = kart.body;
    ctx.strokeStyle = kart.isPlayer ? '#fff8ea' : 'rgba(10,14,24,0.6)';
    ctx.lineWidth = kart.isPlayer ? 2.5 : 1.2;
    ctx.beginPath();
    ctx.arc(ox + kart.x * scale, oy + kart.y * scale, kart.isPlayer ? 6 : 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

function drawSpeedo(ctx, race) {
  const kmh = Math.round(Math.abs(forwardSpeed(race.player)) * 0.42);
  const x = VIEW_W - 270;
  const y = VIEW_H - 236;
  panel(ctx, x, y, 118, 56, 0.8);
  ctx.textAlign = 'center';
  ctx.fillStyle = race.player.boostTimer > 0 ? '#ffe95e' : PAPER;
  ctx.font = `900 30px ${FONT}`;
  ctx.fillText(`${kmh}`, x + 44, y + 29);
  ctx.fillStyle = 'rgba(255,248,234,0.75)';
  ctx.font = `800 13px ${FONT}`;
  ctx.fillText('km/h', x + 90, y + 33);
}

function drawCountdown(ctx, race, clock) {
  const label = countdownLabel(race);
  if (!label) return;
  const frac = race.countdown % 1;
  const scale = label === 'GO!' ? 1.15 : 1 + (1 - frac) * 0.25;
  ctx.save();
  ctx.translate(VIEW_W / 2, VIEW_H / 2 - 70);
  ctx.scale(scale, scale);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${label === 'GO!' ? 120 : 150}px ${FONT}`;
  ctx.lineWidth = 16;
  ctx.strokeStyle = 'rgba(15,19,32,0.85)';
  ctx.strokeText(label, 0, 0);
  ctx.fillStyle = label === 'GO!' ? '#2fd67c' : AMBER;
  ctx.fillText(label, 0, 0);
  ctx.restore();
  // Starting lights.
  const lit = label === '3' ? 1 : label === '2' ? 2 : label === '1' ? 3 : 0;
  panel(ctx, VIEW_W / 2 - 92, 118, 184, 54, 0.85);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = label === 'GO!' ? '#2fd67c' : i < lit ? '#ff4632' : 'rgba(255,248,234,0.18)';
    ctx.beginPath();
    ctx.arc(VIEW_W / 2 - 52 + i * 52, 145, 17, 0, Math.PI * 2);
    ctx.fill();
  }
  void clock;
}

function drawBanner(ctx, ui) {
  if (!ui.banner || ui.bannerAge > 2.4) return;
  const a = ui.bannerAge < 0.25 ? ui.bannerAge / 0.25 : ui.bannerAge > 1.9 ? (2.4 - ui.bannerAge) / 0.5 : 1;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, a));
  ctx.translate(VIEW_W / 2, 196);
  ctx.fillStyle = 'rgba(15,19,32,0.82)';
  rounded(ctx, -230, -34, 460, 68, 16);
  ctx.fill();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 2.5;
  rounded(ctx, -230, -34, 460, 68, 16);
  ctx.stroke();
  ctx.fillStyle = PAPER;
  ctx.font = `900 36px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ui.banner, 0, 2);
  ctx.restore();
}

function drawMenu(ctx, race, clock) {
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  grad.addColorStop(0, 'rgba(16,18,38,0.44)');
  grad.addColorStop(0.5, 'rgba(16,18,38,0.16)');
  grad.addColorStop(1, 'rgba(16,18,38,0.48)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 88px ${FONT}`;
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(15,19,32,0.9)';
  ctx.strokeText('LANTERN LOOP', VIEW_W / 2, 138);
  const titleGrad = ctx.createLinearGradient(0, 90, 0, 190);
  titleGrad.addColorStop(0, '#ffe9a8');
  titleGrad.addColorStop(1, '#ff8a2a');
  ctx.fillStyle = titleGrad;
  ctx.fillText('LANTERN LOOP', VIEW_W / 2, 138);
  ctx.font = `900 34px ${FONT}`;
  ctx.fillStyle = PAPER;
  ctx.fillText('G R A N D   P R I X', VIEW_W / 2, 206);
  ctx.font = `700 20px ${FONT}`;
  ctx.fillStyle = 'rgba(255,248,234,0.92)';
  ctx.fillText('Eight karts. Three laps of the dusk harbour. One chequered flag.', VIEW_W / 2, 248);

  panel(ctx, VIEW_W / 2 - 300, 452, 600, 168, 0.82);
  ctx.font = `800 19px ${FONT}`;
  ctx.fillStyle = PAPER;
  const lines = [
    'W A S D  or  arrow keys — drive',
    'SPACE — drift (release for a boost)     E — use item',
    'Grab ? boxes: turbo, shield, oil, homing firefly',
  ];
  lines.forEach((line, i) => ctx.fillText(line, VIEW_W / 2, 492 + i * 36));
  const pulse = 1 + Math.sin(clock * 4) * 0.04;
  ctx.save();
  ctx.translate(VIEW_W / 2, 662);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = AMBER;
  rounded(ctx, -190, -27, 380, 54, 27);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.font = `900 24px ${FONT}`;
  ctx.fillText('▶  PRESS ENTER TO RACE', 0, 1);
  ctx.restore();
  void race;
}

function drawFinish(ctx, race) {
  ctx.fillStyle = 'rgba(12,14,28,0.05)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // Confetti over the home straight (deterministic, so staged shots match).
  const confetti = mulberry32(20261223);
  const confettiColors = ['#ffb02e', '#ff5a76', '#57d7ff', '#2fd67c', '#ffe95e', '#fff3d6'];
  for (let i = 0; i < 340; i++) {
    ctx.save();
    ctx.translate(confetti() * VIEW_W, confetti() * VIEW_H * 0.96);
    ctx.rotate(confetti() * Math.PI);
    ctx.fillStyle = confettiColors[(confetti() * confettiColors.length) | 0];
    ctx.globalAlpha = 0.75 + confetti() * 0.25;
    ctx.fillRect(-5, -2.5, 10, 5);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  const table = race.finalStandings || [];
  const playerPlace = race.player.position;
  panel(ctx, VIEW_W / 2 - 330, 64, 660, 592, 0.80);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 52px ${FONT}`;
  ctx.fillStyle = playerPlace === 1 ? '#ffe95e' : PAPER;
  ctx.fillText(playerPlace === 1 ? '🏆 YOU WIN!' : `FINISHED ${ORDINALS[playerPlace - 1].toUpperCase()}`, VIEW_W / 2, 118);
  ctx.font = `700 19px ${FONT}`;
  ctx.fillStyle = 'rgba(255,248,234,0.85)';
  ctx.fillText(
    playerPlace === 1
      ? 'First across the line at the Lantern Loop Grand Prix!'
      : 'The harbour crowd roars — run it back and take the flag.',
    VIEW_W / 2,
    158,
  );
  table.forEach((row, i) => {
    const y = 206 + i * 47;
    const kart = row.kart;
    if (kart.isPlayer) {
      ctx.fillStyle = 'rgba(23,200,232,0.34)';
      rounded(ctx, VIEW_W / 2 - 300, y - 20, 600, 42, 10);
      ctx.fill();
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = i === 0 ? '#ffe95e' : PAPER;
    ctx.font = `900 24px ${FONT}`;
    ctx.fillText(`${row.position}`, VIEW_W / 2 - 272, y);
    ctx.fillStyle = kart.body;
    rounded(ctx, VIEW_W / 2 - 232, y - 13, 30, 26, 7);
    ctx.fill();
    ctx.fillStyle = PAPER;
    ctx.font = kart.isPlayer ? `900 23px ${FONT}` : `700 23px ${FONT}`;
    ctx.fillText(kart.name, VIEW_W / 2 - 188, y);
    ctx.textAlign = 'right';
    ctx.font = `700 21px ${FONT}`;
    ctx.fillStyle = 'rgba(255,248,234,0.9)';
    ctx.fillText(
      row.time !== null ? formatTime(row.time) : `+${row.gap.toFixed(1)}s`,
      VIEW_W / 2 + 272,
      y,
    );
    if (kart.bestLap) {
      ctx.font = `600 15px ${FONT}`;
      ctx.fillStyle = 'rgba(255,248,234,0.55)';
      ctx.fillText(`best ${formatTime(kart.bestLap)}`, VIEW_W / 2 + 150, y);
    }
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = AMBER;
  rounded(ctx, VIEW_W / 2 - 170, 592, 340, 50, 25);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.font = `900 22px ${FONT}`;
  ctx.fillText('RACE AGAIN  (R)', VIEW_W / 2, 618);
}

function drawPause(ctx) {
  ctx.fillStyle = 'rgba(12,14,28,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = PAPER;
  ctx.font = `900 64px ${FONT}`;
  ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2 - 30);
  ctx.font = `700 20px ${FONT}`;
  ctx.fillText('Press P to keep racing', VIEW_W / 2, VIEW_H / 2 + 26);
}

// ----------------------------------------------------------------- frame

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const scenery = document.createElement('canvas');
  scenery.width = WORLD.w;
  scenery.height = WORLD.h;
  paintScenery(scenery.getContext('2d'));
  const effects = new Effects();

  function draw(race, view, ui) {
    ctx.fillStyle = '#1c2b3a';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.save();
    ctx.translate(VIEW_W / 2, VIEW_H / 2);
    ctx.scale(view.zoom, view.zoom);
    ctx.translate(-view.x, -view.y);
    ctx.drawImage(scenery, 0, 0);
    ctx.drawImage(effects.skids, 0, 0);
    // Lighthouse beam sweeping the north straight.
    const beamA = ui.clock * 0.55;
    const beam = ctx.createRadialGradient(865, 126, 10, 865, 126, 460);
    beam.addColorStop(0, 'rgba(255,240,170,0.35)');
    beam.addColorStop(1, 'rgba(255,240,170,0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(865, 126);
    ctx.arc(865, 126, 460, beamA - 0.16, beamA + 0.16);
    ctx.closePath();
    ctx.fill();

    drawHazards(ctx, race, ui.clock);
    for (const box of race.boxes) drawItemBox(ctx, box, ui.clock);
    const sorted = [...race.karts].sort((a, b) => a.y - b.y);
    for (const kart of sorted) drawKart(ctx, kart, ui.clock);
    effects.draw(ctx);
    ctx.restore();

    // Golden-hour exposure wash, then a whisper of vignette.
    ctx.fillStyle = 'rgba(255,222,170,0.10)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const vig = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.58, VIEW_W / 2, VIEW_H / 2, VIEW_H * 1.02);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(20,16,44,0.13)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    if (ui.mode === 'menu') {
      drawMenu(ctx, race, ui.clock);
      return;
    }
    drawHud(ctx, race, ui);
    drawCountdown(ctx, race, ui.clock);
    drawBanner(ctx, ui);
    if (ui.mode === 'paused') drawPause(ctx);
    if (ui.mode === 'finished') drawFinish(ctx, race);
  }

  return { draw, effects };
}
