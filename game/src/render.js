// All canvas drawing: sunset coast backdrop, track, kerbs, checkered
// start line, cars as distinct silhouettes, particles, skid marks, HUD
// (lap / speed / position / time / minimap), title and results screens.
import { CANVAS_W, CANVAS_H, TRACKS, CARS, TOTAL_LAPS, PALETTE, kmh, formatTime } from './config.js';
import { clamp, lerp } from './random.js';

const TAU = Math.PI * 2;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.trackCache = null; // offscreen canvas of the static track art
    this.trackCacheKey = '';
  }

  // ---- static track art (drawn once per track/seed into an offscreen) ----
  buildTrackCache(world) {
    const key = `${world.trackIndex}:${world.seed}`;
    if (this.trackCacheKey === key && this.trackCache) return this.trackCache;
    const { WORLD_W, WORLD_H } = { WORLD_W: 2800, WORLD_H: 2000 };
    const c = document.createElement('canvas');
    c.width = WORLD_W;
    c.height = WORLD_H;
    const g = c.getContext('2d');

    // Ground: warm amber sand with a subtle radial sunset glow.
    const ground = g.createRadialGradient(1400, 1000, 200, 1400, 1000, 1900);
    ground.addColorStop(0, '#f0bd76');
    ground.addColorStop(0.55, '#e8b06a');
    ground.addColorStop(1, '#cf8f4c');
    g.fillStyle = ground;
    g.fillRect(0, 0, WORLD_W, WORLD_H);

    // Teal sea along the north-east: a big bay with foam edge.
    g.fillStyle = PALETTE.seaDeep;
    g.beginPath();
    g.moveTo(1500, 0);
    g.lineTo(2800, 0);
    g.lineTo(2800, 900);
    g.bezierCurveTo(2500, 820, 2250, 640, 2050, 420);
    g.bezierCurveTo(1900, 240, 1700, 90, 1500, 0);
    g.closePath();
    g.fill();
    g.fillStyle = PALETTE.sea;
    g.beginPath();
    g.moveTo(1620, 0);
    g.lineTo(2800, 0);
    g.lineTo(2800, 820);
    g.bezierCurveTo(2500, 760, 2300, 600, 2120, 400);
    g.bezierCurveTo(1980, 240, 1800, 80, 1620, 0);
    g.closePath();
    g.fill();
    // Foam + wave lines.
    g.strokeStyle = PALETTE.seaFoam;
    g.globalAlpha = 0.55;
    g.lineWidth = 4;
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      const y0 = 120 + i * 150;
      g.moveTo(1750 + i * 60, y0);
      g.bezierCurveTo(2100, y0 - 60, 2400, y0 + 40, 2800, y0 - 30);
      g.stroke();
    }
    g.globalAlpha = 1;

    // Sandy beach strip where the sea meets the land.
    g.strokeStyle = '#f6d9a0';
    g.lineWidth = 26;
    g.beginPath();
    g.moveTo(1500, 0);
    g.bezierCurveTo(1700, 90, 1900, 240, 2050, 420);
    g.bezierCurveTo(2250, 640, 2500, 820, 2800, 900);
    g.stroke();

    // Decor: palms, rocks, bushes.
    for (const d of world.decor) {
      if (d.kind === 'palm') {
        g.save();
        g.translate(d.x, d.y);
        g.rotate(d.rot);
        g.strokeStyle = '#7a4a26';
        g.lineWidth = 5 * d.s;
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(0, -16 * d.s);
        g.stroke();
        g.fillStyle = '#3f7d3a';
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          g.beginPath();
          g.ellipse(Math.cos(a) * 12 * d.s, -16 * d.s + Math.sin(a) * 7 * d.s, 13 * d.s, 5 * d.s, a, 0, TAU);
          g.fill();
        }
        g.restore();
      } else if (d.kind === 'rock') {
        g.fillStyle = PALETTE.rock;
        g.beginPath();
        g.ellipse(d.x, d.y, 14 * d.s, 10 * d.s, d.rot, 0, TAU);
        g.fill();
      } else {
        g.fillStyle = '#a86f3e';
        g.beginPath();
        g.arc(d.x, d.y, 11 * d.s, 0, TAU);
        g.fill();
      }
    }

    // Grandstands beside the main straight.
    for (const st of world.stands) {
      g.fillStyle = '#5a3a56';
      roundRect(g, st.x, st.y, st.w, st.h, 8);
      g.fill();
      g.fillStyle = '#ffd23a';
      for (let i = 0; i < 12; i++) {
        g.fillRect(st.x + 14 + i * 33, st.y + 8, 16, 8);
      }
      g.fillStyle = '#2c1f2e';
      g.font = 'bold 15px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText('EMBERLINE', st.x + st.w / 2, st.y + 28);
    }

    this.drawRoad(g, world);
    this.trackCache = c;
    this.trackCacheKey = key;
    return c;
  }

  drawRoad(g, world) {
    const track = world.track;
    const samples = track.samples;
    const path = () => {
      g.beginPath();
      g.moveTo(samples[0].x, samples[0].y);
      for (let i = 1; i < samples.length; i++) g.lineTo(samples[i].x, samples[i].y);
      g.closePath();
    };

    // Asphalt bed + lighter inner band.
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.strokeStyle = PALETTE.asphalt;
    g.lineWidth = 100;
    path();
    g.stroke();
    g.strokeStyle = PALETTE.asphaltLight;
    g.lineWidth = 92;
    path();
    g.stroke();

    // Edge lines.
    g.strokeStyle = PALETTE.edgeLine;
    g.lineWidth = 3;
    for (const side of [-1, 1]) {
      g.beginPath();
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const nx = -Math.sin(s.angle) * 44 * side;
        const ny = Math.cos(s.angle) * 44 * side;
        if (i === 0) g.moveTo(s.x + nx, s.y + ny);
        else g.lineTo(s.x + nx, s.y + ny);
      }
      g.closePath();
      g.stroke();
    }

    // Centre dashes.
    g.strokeStyle = 'rgba(232, 228, 210, 0.5)';
    g.lineWidth = 3;
    g.setLineDash([20, 30]);
    path();
    g.stroke();
    g.setLineDash([]);

    // Red/white kerbs on the outside of corners.
    for (let i = 0; i < samples.length; i += 2) {
      const s = samples[i];
      if (Math.abs(s.curve) < 0.0016) continue;
      const side = s.curve > 0 ? 1 : -1; // outside of the bend
      const nx = -Math.sin(s.angle) * side;
      const ny = Math.cos(s.angle) * side;
      const cx = s.x + nx * 51;
      const cy = s.y + ny * 51;
      g.fillStyle = Math.floor(i / 2) % 2 === 0 ? PALETTE.kerbRed : PALETTE.kerbWhite;
      g.save();
      g.translate(cx, cy);
      g.rotate(s.angle);
      g.fillRect(-7, -5, 14, 10);
      g.restore();
    }

    // Checkered start/finish line across the road at sample 0.
    const s0 = samples[0];
    const cols = 8;
    const rows = 2;
    const cellW = 96 / cols;
    const cellH = 12;
    g.save();
    g.translate(s0.x, s0.y);
    g.rotate(s0.angle);
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        g.fillStyle = (r + col) % 2 === 0 ? PALETTE.startWhite : PALETTE.startBlack;
        g.fillRect(-48 + col * cellW, -cellH + r * cellH, cellW, cellH);
      }
    }
    g.restore();
  }

  // ---- frame ----
  render(world, input, dt) {
    const ctx = this.ctx;
    const cam = world.camera;
    ctx.save();
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    // Base fill so any area outside the world reads as desert, never void.
    ctx.fillStyle = '#e8b06a';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Camera shake.
    const shake = cam.shake;
    const shX = shake > 0.2 ? (Math.random() - 0.5) * shake : 0;
    const shY = shake > 0.2 ? (Math.random() - 0.5) * shake : 0;

    ctx.translate(CANVAS_W / 2, CANVAS_H / 2);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x + shX, -cam.y + shY);

    // Static world art.
    const cache = this.buildTrackCache(world);
    ctx.drawImage(cache, 0, 0);

    // Skid marks.
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#14141c';
    for (const s of world.skids) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.globalAlpha = 0.5 * clamp(s.life / 5, 0, 1);
      ctx.fillRect(-12, -8, 24, 3);
      ctx.fillRect(-12, 5, 24, 3);
      ctx.restore();
    }
    ctx.restore();

    // Cars (sorted so the player draws last, on top).
    const cars = [...world.cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
    for (const car of cars) this.drawCar(ctx, car, world.time);

    // Particles.
    for (const p of world.particles) {
      const a = clamp(p.life / p.max, 0, 1);
      if (p.kind === 'smoke') {
        ctx.fillStyle = `rgba(210, 205, 195, ${a * 0.55})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.6 - a * 0.6), 0, TAU);
        ctx.fill();
      } else if (p.kind === 'dust') {
        ctx.fillStyle = `rgba(214, 178, 120, ${a * 0.6})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.4 - a * 0.4), 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(255, 190, 60, ${a})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * a + 0.5, 0, TAU);
        ctx.fill();
      }
    }

    ctx.restore();

    // Speed lines at high speed (screen space).
    const player = world.player;
    if (player && world.state !== 'title') {
      const ratio = clamp(player.speed / player.def.topSpeed, 0, 1);
      if (ratio > 0.72) {
        const n = Math.floor((ratio - 0.72) * 40);
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.25 * ratio})`;
        ctx.lineWidth = 2;
        for (let i = 0; i < n; i++) {
          const edge = i % 4;
          const t = (world.time * 900 + i * 137) % 900;
          let x, y, dx, dy;
          if (edge === 0) { x = t * 1.4; y = 30 + ((i * 97) % 740); dx = 60; dy = 0; }
          else if (edge === 1) { x = CANVAS_W - t * 1.4; y = 30 + ((i * 89) % 740); dx = -60; dy = 0; }
          else if (edge === 2) { y = t; x = 30 + ((i * 113) % 1220); dx = 0; dy = 60; }
          else { y = CANVAS_H - t; x = 30 + ((i * 101) % 1220); dx = 0; dy = -60; }
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + dx, y + dy);
          ctx.stroke();
        }
      }
    }

    // HUD + screens (screen space).
    if (world.state === 'title') this.drawTitle(ctx, world, input);
    else if (world.state === 'finished') {
      this.drawHUD(ctx, world);
      this.drawResults(ctx, world, input);
    } else {
      this.drawHUD(ctx, world);
      if (world.state === 'countdown') this.drawCountdown(ctx, world);
      if (world.state === 'paused') this.drawPaused(ctx, world);
      if (world.message) this.drawMessage(ctx, world);
    }
  }

  drawCar(ctx, car, time) {
    const def = car.def;
    ctx.save();
    ctx.translate(car.x, car.y);
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(3, 5, 24, 14, car.angle, 0, TAU);
    ctx.fill();
    ctx.rotate(car.angle);

    const shape = def.shape;
    const len = shape === 'sleek' ? 48 : shape === 'boxy' ? 42 : 44;
    const wid = shape === 'wide' ? 27 : shape === 'boxy' ? 25 : 22;
    const halfL = len / 2;
    const halfW = wid / 2;

    // Wheels (turn with steering for the front pair).
    ctx.fillStyle = '#101014';
    const steerA = car.steerVis * 0.4;
    const wheel = (wx, wy, steer) => {
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(steer);
      ctx.fillRect(-6, -3.5, 12, 7);
      ctx.restore();
    };
    wheel(halfL - 10, -halfW - 1, steerA);
    wheel(halfL - 10, halfW + 1, steerA);
    wheel(-halfL + 10, -halfW - 1, 0);
    wheel(-halfL + 10, halfW + 1, 0);

    // Body silhouette — distinct per shape.
    ctx.beginPath();
    if (shape === 'sleek') {
      ctx.moveTo(halfL, 0);
      ctx.quadraticCurveTo(halfL - 4, -halfW + 2, halfL - 14, -halfW);
      ctx.lineTo(-halfL + 8, -halfW + 1);
      ctx.quadraticCurveTo(-halfL, -halfW + 3, -halfL, 0);
      ctx.quadraticCurveTo(-halfL, halfW - 3, -halfL + 8, halfW - 1);
      ctx.lineTo(halfL - 14, halfW);
      ctx.quadraticCurveTo(halfL - 4, halfW - 2, halfL, 0);
    } else if (shape === 'boxy') {
      ctx.moveTo(halfL - 2, -halfW + 4);
      ctx.lineTo(halfL - 2, halfW - 4);
      ctx.quadraticCurveTo(halfL - 2, halfW, halfL - 6, halfW);
      ctx.lineTo(-halfL + 6, halfW);
      ctx.quadraticCurveTo(-halfL, halfW, -halfL, halfW - 5);
      ctx.lineTo(-halfL, -halfW + 5);
      ctx.quadraticCurveTo(-halfL, -halfW, -halfL + 6, -halfW);
      ctx.lineTo(halfL - 6, -halfW);
      ctx.quadraticCurveTo(halfL - 2, -halfW, halfL - 2, -halfW + 4);
    } else {
      // wide: flared sides + big spoiler
      ctx.moveTo(halfL - 2, -halfW + 3);
      ctx.quadraticCurveTo(halfL - 12, -halfW - 2, halfL - 20, -halfW);
      ctx.lineTo(-halfL + 10, -halfW);
      ctx.lineTo(-halfL + 2, -halfW + 4);
      ctx.lineTo(-halfL + 2, halfW - 4);
      ctx.lineTo(-halfL + 10, halfW);
      ctx.lineTo(halfL - 20, halfW);
      ctx.quadraticCurveTo(halfL - 12, halfW + 2, halfL - 2, halfW - 3);
      ctx.closePath();
    }
    ctx.closePath();
    ctx.fillStyle = def.color;
    ctx.fill();
    ctx.lineWidth = car.isPlayer ? 2.5 : 1;
    ctx.strokeStyle = car.isPlayer ? '#ffffff' : def.colorDark;
    ctx.stroke();

    // Nose stripe.
    ctx.fillStyle = def.accent;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(halfL - 16, -3, 14, 6);
    ctx.globalAlpha = 1;

    // Cabin / windshield.
    ctx.fillStyle = 'rgba(20, 24, 34, 0.92)';
    if (shape === 'sleek') {
      ctx.beginPath();
      ctx.ellipse(-2, 0, 11, halfW - 6, 0, 0, TAU);
      ctx.fill();
    } else {
      roundRect(ctx, -10, -halfW + 6, 18, wid - 12, 4);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(160, 210, 235, 0.75)';
    ctx.beginPath();
    ctx.ellipse(6, 0, 4, halfW - 9, 0, 0, TAU);
    ctx.fill();

    // Spoiler for the wide shape, roof fin for sleek.
    if (shape === 'wide') {
      ctx.fillStyle = def.colorDark;
      ctx.fillRect(-halfL - 2, -halfW - 2, 5, wid + 4);
    } else if (shape === 'sleek') {
      ctx.fillStyle = def.colorDark;
      ctx.fillRect(-halfL + 2, -2, 6, 4);
    }

    // Headlights.
    ctx.fillStyle = '#fff8c8';
    ctx.fillRect(halfL - 3, -halfW + 3, 3, 4);
    ctx.fillRect(halfL - 3, halfW - 7, 3, 4);

    ctx.restore();

    // Player marker: small white chevron above the car.
    if (car.isPlayer) {
      ctx.save();
      ctx.translate(car.x, car.y - 34 - Math.sin(time * 5) * 2);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, 6);
      ctx.lineTo(-7, -4);
      ctx.lineTo(7, -4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // ---- HUD ----
  panel(ctx, x, y, w, h) {
    ctx.fillStyle = PALETTE.hudPanel;
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
  }

  drawHUD(ctx, world) {
    const p = world.player;
    const track = world.track;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';

    // LAP — top center.
    this.panel(ctx, CANVAS_W / 2 - 110, 14, 220, 62);
    ctx.fillStyle = PALETTE.hudAccent;
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText(`LAP ${Math.min(p.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, CANVAS_W / 2, 44);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText(formatTime(world.raceTime), CANVAS_W / 2, 66);

    // POSITION — top left.
    this.panel(ctx, 16, 14, 150, 62);
    ctx.fillStyle = p.position <= 2 ? '#7CFC9A' : PALETTE.hudText;
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText(`P${p.position}/5`, 91, 44);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('POSITION', 91, 66);

    // BEST LAP — top right.
    this.panel(ctx, CANVAS_W - 196, 14, 180, 62);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('BEST LAP', CANVAS_W - 106, 34);
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(formatTime(world.bestLap(p)), CANVAS_W - 106, 62);

    // SPEED — bottom right, big.
    this.panel(ctx, CANVAS_W - 236, CANVAS_H - 92, 220, 78);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 52px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${kmh(p.speed)}`, CANVAS_W - 66, CANVAS_H - 34);
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillStyle = PALETTE.hudAccent;
    ctx.fillText('km/h', CANVAS_W - 30, CANVAS_H - 34);
    // Speed bar.
    const ratio = clamp(p.speed / p.def.topSpeed, 0, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(CANVAS_W - 220, CANVAS_H - 24, 188, 8);
    ctx.fillStyle = ratio > 0.85 ? '#ff5a1f' : '#ffd23a';
    ctx.fillRect(CANVAS_W - 220, CANVAS_H - 24, 188 * ratio, 8);
    ctx.textAlign = 'center';

    // Position-change popups.
    let py = 96;
    for (const pop of world.popups) {
      ctx.globalAlpha = clamp(pop.life / pop.max, 0, 1);
      ctx.fillStyle = pop.color;
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(pop.text, 24, py);
      py += 32;
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';

    // Wrong way warning.
    if (p.wrongWay && world.state === 'racing') {
      ctx.fillStyle = '#ff4d3d';
      ctx.font = 'bold 34px system-ui, sans-serif';
      ctx.fillText('⚠ WRONG WAY', CANVAS_W / 2, 130);
    }

    this.drawMinimap(ctx, world);
  }

  drawMinimap(ctx, world) {
    const track = world.track;
    const boxX = 16;
    const boxY = CANVAS_H - 158;
    const boxW = 210;
    const boxH = 142;
    this.panel(ctx, boxX, boxY, boxW, boxH);
    // Fit the track bounds into the box.
    const xs = track.samples.map((s) => s.x);
    const ys = track.samples.map((s) => s.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const scale = Math.min((boxW - 24) / (maxX - minX), (boxH - 24) / (maxY - minY));
    const ox = boxX + 12 + ((boxW - 24) - (maxX - minX) * scale) / 2;
    const oy = boxY + 12 + ((boxH - 24) - (maxY - minY) * scale) / 2;
    const toMap = (x, y) => [ox + (x - minX) * scale, oy + (y - minY) * scale];
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    track.samples.forEach((s, i) => {
      const [mx, my] = toMap(s.x, s.y);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.stroke();
    // Start line tick.
    const [sx, sy] = toMap(track.samples[0].x, track.samples[0].y);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sx - 3, sy - 3, 6, 6);
    // Car dots.
    for (const car of world.cars) {
      const [mx, my] = toMap(car.x, car.y);
      ctx.fillStyle = car.isPlayer ? '#ffffff' : car.def.color;
      ctx.beginPath();
      ctx.arc(mx, my, car.isPlayer ? 5 : 3.5, 0, TAU);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#ff5a1f';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(track.name, boxX + 8, boxY + boxH - 6);
    ctx.textAlign = 'center';
  }

  drawCountdown(ctx, world) {
    const step = world.countdownStep;
    const cx = CANVAS_W / 2;
    const cy = 250;
    // Three lights.
    for (let i = 0; i < 3; i++) {
      const lit = step === i;
      ctx.beginPath();
      ctx.arc(cx - 70 + i * 70, cy, 30, 0, TAU);
      ctx.fillStyle = lit ? '#ff3b30' : 'rgba(20,20,30,0.75)';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = lit ? '#ff8a80' : 'rgba(255,255,255,0.35)';
      ctx.stroke();
      if (lit) {
        ctx.fillStyle = 'rgba(255,59,48,0.35)';
        ctx.beginPath();
        ctx.arc(cx - 70 + i * 70, cy, 40, 0, TAU);
        ctx.fill();
      }
    }
    const label = step < 0 ? 'READY' : step < 3 ? `${3 - step}` : 'GO!';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 12;
    ctx.fillText(label, cx, cy + 110);
    ctx.shadowBlur = 0;
  }

  drawMessage(ctx, world) {
    const a = clamp(world.messageTimer / 0.5, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 14;
    ctx.fillText(world.message, CANVAS_W / 2, 190);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }

  drawPaused(ctx) {
    ctx.fillStyle = 'rgba(8,8,16,0.55)';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 56px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED', CANVAS_W / 2, CANVAS_H / 2 - 10);
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText('P to resume · R to restart · M to mute', CANVAS_W / 2, CANVAS_H / 2 + 34);
  }

  // ---- title screen ----
  drawTitle(ctx, world, input) {
    // Warm dusk veil so text reads over the track art.
    const veil = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    veil.addColorStop(0, 'rgba(30, 12, 40, 0.42)');
    veil.addColorStop(0.55, 'rgba(30, 12, 40, 0.18)');
    veil.addColorStop(1, 'rgba(30, 12, 40, 0.55)');
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#ffd23a';
    ctx.font = 'bold 84px system-ui, sans-serif';
    ctx.fillText('EMBERLINE GP', CANVAS_W / 2, 128);
    ctx.fillStyle = '#fff3d6';
    ctx.font = '22px system-ui, sans-serif';
    ctx.fillText('Sunset Coast Circuit — three laps, four rivals, one checkered line.', CANVAS_W / 2, 166);
    ctx.shadowBlur = 0;

    // Car select cards.
    const cardW = 250;
    const cardH = 150;
    const gap = 26;
    const totalW = cardW * 3 + gap * 2;
    const startX = (CANVAS_W - totalW) / 2;
    const cardY = 210;
    CARS.forEach((car, i) => {
      const x = startX + i * (cardW + gap);
      const selected = world.carIndex === i;
      const hover = input.hoverIn(x, cardY, cardW, cardH);
      ctx.fillStyle = selected ? 'rgba(255, 90, 31, 0.92)' : hover ? 'rgba(30, 30, 46, 0.9)' : 'rgba(14, 14, 26, 0.82)';
      roundRect(ctx, x, cardY, cardW, cardH, 12);
      ctx.fill();
      ctx.lineWidth = selected ? 3 : 1;
      ctx.strokeStyle = selected ? '#ffd23a' : 'rgba(255,255,255,0.25)';
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.fillText(car.name, x + cardW / 2, cardY + 38);
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillStyle = '#ffe9c4';
      ctx.fillText(car.desc, x + cardW / 2, cardY + 60, cardW - 24);
      // Mini car silhouette.
      ctx.save();
      ctx.translate(x + cardW / 2, cardY + 96);
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, 52, 15, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(20,24,34,0.9)';
      ctx.beginPath();
      ctx.ellipse(-4, 0, 22, 9, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      // Stat bars: speed / accel / grip.
      const stats = [
        ['SPD', car.topSpeed / 640],
        ['ACC', car.accel / 540],
        ['GRP', car.grip / 4.4],
      ];
      const barY = cardY + 126;
      stats.forEach((s, si) => {
        const bx = x + 20 + si * 78;
        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.fillRect(bx, barY, 66, 6);
        ctx.fillStyle = car.color;
        ctx.fillRect(bx, barY, 66 * s[1], 6);
        ctx.fillStyle = '#fff3d6';
        ctx.font = '10px system-ui, sans-serif';
        ctx.fillText(s[0], bx + 33, barY + 18);
      });
    });

    // Track select.
    const trackY = 400;
    ctx.fillStyle = '#fff3d6';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText('TRACK', CANVAS_W / 2, trackY);
    const tw = 300;
    TRACKS.forEach((t, i) => {
      const x = CANVAS_W / 2 - tw - 14 + i * (tw + 28);
      const selected = world.trackIndex === i;
      const hover = input.hoverIn(x, trackY + 14, tw, 64);
      ctx.fillStyle = selected ? 'rgba(20, 127, 140, 0.92)' : hover ? 'rgba(30,30,46,0.9)' : 'rgba(14,14,26,0.82)';
      roundRect(ctx, x, trackY + 14, tw, 64, 12);
      ctx.fill();
      ctx.lineWidth = selected ? 3 : 1;
      ctx.strokeStyle = selected ? '#7ce8e2' : 'rgba(255,255,255,0.25)';
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillText(t.name, x + tw / 2, trackY + 42);
      ctx.fillStyle = '#cfe8e2';
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillText(`${t.tagline} · ${t.lengthLabel}`, x + tw / 2, trackY + 62);
    });

    // Start button.
    const btnW = 340;
    const btnH = 64;
    const btnX = CANVAS_W / 2 - btnW / 2;
    const btnY = 520;
    const hover = input.hoverIn(btnX, btnY, btnW, btnH);
    const pulse = 1 + Math.sin(world.time * 4) * 0.03;
    ctx.save();
    ctx.translate(CANVAS_W / 2, btnY + btnH / 2);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = hover ? '#ff7a2f' : '#ff5a1f';
    roundRect(ctx, -btnW / 2, -btnH / 2, btnW, btnH, 14);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffd23a';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText('▶  START RACE', 0, 11);
    ctx.restore();

    ctx.fillStyle = 'rgba(255, 243, 214, 0.95)';
    ctx.font = '16px system-ui, sans-serif';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 6;
    ctx.fillText('Drive: ↑ / W accelerate · ↓ / S brake · ← → steer · SPACE drift', CANVAS_W / 2, 624);
    ctx.fillText('P pause · M mute · R restart · Click a car or track to change it', CANVAS_W / 2, 650);
    ctx.fillStyle = 'rgba(255, 243, 214, 0.7)';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('EMBERLINE GP — an original game. No real cars, tracks or brands.', CANVAS_W / 2, 700);
    ctx.shadowBlur = 0;
  }

  // ---- results screen ----
  drawResults(ctx, world, input) {
    ctx.fillStyle = 'rgba(8, 8, 18, 0.72)';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    const p = world.player;
    const rows = world.results();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23a';
    ctx.font = 'bold 52px system-ui, sans-serif';
    ctx.fillText(p.position === 1 ? '🏆  YOU WIN!' : 'RACE COMPLETE', CANVAS_W / 2, 120);
    ctx.fillStyle = '#fff3d6';
    ctx.font = '24px system-ui, sans-serif';
    ctx.fillText(
      `You finished P${p.position} of 5 · ${world.track.name} · ${formatTime(world.raceTime)}`,
      CANVAS_W / 2,
      160,
    );

    // Results table.
    const tableX = CANVAS_W / 2 - 330;
    const tableY = 200;
    const rowH = 52;
    ctx.textAlign = 'left';
    rows.forEach((r, i) => {
      const y = tableY + i * rowH;
      const isPlayer = r.isPlayer;
      ctx.fillStyle = isPlayer ? 'rgba(255, 90, 31, 0.9)' : 'rgba(20, 20, 34, 0.85)';
      roundRect(ctx, tableX, y, 660, 44, 10);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillText(`P${i + 1}`, tableX + 18, y + 30);
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc(tableX + 96, y + 22, 10, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(r.name + (isPlayer ? '  (YOU)' : ''), tableX + 120, y + 30);
      ctx.textAlign = 'right';
      ctx.fillText(formatTime(r.total), tableX + 640, y + 30);
      ctx.textAlign = 'left';
    });

    // Lap times.
    const ly = tableY + rows.length * rowH + 26;
    ctx.fillStyle = '#fff3d6';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const lapStr = p.lapTimes.map((t, i) => `Lap ${i + 1}: ${formatTime(t)}`).join('   ·   ');
    ctx.fillText(lapStr || 'No lap times recorded', CANVAS_W / 2, ly);
    ctx.fillText(`Best lap: ${formatTime(world.bestLap(p))}`, CANVAS_W / 2, ly + 30);

    // Restart button.
    const btnW = 320;
    const btnH = 60;
    const btnX = CANVAS_W / 2 - btnW / 2;
    const btnY = ly + 64;
    const hover = input.hoverIn(btnX, btnY, btnW, btnH);
    ctx.fillStyle = hover ? '#ff7a2f' : '#ff5a1f';
    roundRect(ctx, btnX, btnY, btnW, btnH, 14);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffd23a';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText('↻  RACE AGAIN  (R)', CANVAS_W / 2, btnY + 39);
    ctx.fillStyle = 'rgba(255, 243, 214, 0.8)';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText('Press R or click the button to restart', CANVAS_W / 2, btnY + 88);
  }
}
