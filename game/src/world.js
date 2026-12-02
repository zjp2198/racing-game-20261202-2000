// Race world: state machine (title → countdown → racing → finished),
// lap + checkpoint tracking, positions, particles, popups, camera.
import { TRACKS, CARS, AI_DEFS, TOTAL_LAPS, CHECKPOINTS_PER_LAP, kmh, formatTime } from './config.js';
import { Track } from './track.js';
import { makeCar, stepCar, aiInput, resolveCarCollisions } from './cars.js';
import { makeRng, clamp, lerp } from './random.js';

export const STATES = {
  TITLE: 'title',
  COUNTDOWN: 'countdown',
  RACING: 'racing',
  PAUSED: 'paused',
  FINISHED: 'finished',
};

export class World {
  constructor(seed = 1) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.trackIndex = 0;
    this.carIndex = 0;
    this.track = new Track(TRACKS[0]);
    this.state = STATES.TITLE;
    this.prevState = STATES.TITLE;
    this.time = 0; // wall-clock time inside the world (title animation etc.)
    this.raceTime = 0;
    this.countdown = 0;
    this.countdownStep = -1;
    this.cars = [];
    this.player = null;
    this.particles = [];
    this.skids = [];
    this.popups = [];
    this.camera = { x: 1400, y: 1000, zoom: 0.45, shake: 0 };
    this.message = null;
    this.messageTimer = 0;
    this.finishOrder = [];
    this.events = [];
    this.buildGrid();
    this.resetRace();
  }

  buildGrid() {
    // Decorative scatter (palms, rocks, grandstands) placed by seed.
    // Kept off the road: rejection-sampled against the centerline.
    const rng = makeRng(this.seed * 7919 + 13);
    this.decor = [];
    let guard = 0;
    while (this.decor.length < 90 && guard++ < 3000) {
      const x = rng.range(120, 2680);
      const y = rng.range(120, 1880);
      const near = this.track.nearest(x, y);
      if (near.lateral < 130) continue;
      const kind = rng.pick(['palm', 'palm', 'palm', 'rock', 'bush']);
      this.decor.push({ x, y, kind, s: rng.range(0.7, 1.4), rot: rng.range(0, Math.PI * 2) });
    }
    // Grandstands near the start/finish straight.
    this.stands = [
      { x: 1450, y: 1560, w: 420, h: 34 },
      { x: 1500, y: 1790, w: 380, h: 34 },
    ];
  }

  resetRace() {
    const grid = [0, 1, 2, 3, 4];
    const defs = [];
    const playerDef = CARS[this.carIndex];
    defs.push({ def: playerDef, isPlayer: true, lane: 0 });
    AI_DEFS.forEach((d, i) => defs.push({ def: d, isPlayer: false, lane: (i % 2 === 0 ? -1 : 1) * 22 }));
    // Slot 0 is the front of the grid; player starts 5th. Grid slots sit
    // on the racing line itself (sampleAt handles the curve behind the
    // line) so nobody starts off the road.
    const order = [defs[1], defs[2], defs[3], defs[4], defs[0]];
    this.cars = order.map((entry, slot) => {
      const back = slot * 62;
      const anchor = this.track.sampleAt(-back);
      const px = anchor.x + -Math.sin(anchor.angle) * entry.lane;
      const py = anchor.y + Math.cos(anchor.angle) * entry.lane;
      const car = makeCar(entry.def, {
        isPlayer: entry.isPlayer,
        x: px,
        y: py,
        angle: anchor.angle,
        laneOffset: entry.isPlayer ? 0 : (slot % 2 === 0 ? -18 : 18) + (slot - 2) * 4,
      });
      const near = this.track.nearest(px, py);
      car.distAlong = near.dist;
      car.prevDist = near.dist;
      // Grid slots sit behind the start line: unwrapped distance starts
      // negative so the first lap counts only after crossing the line.
      car.uDist = -back;
      return car;
    });
    this.player = this.cars.find((c) => c.isPlayer);
    this.particles = [];
    this.skids = [];
    this.popups = [];
    this.raceTime = 0;
    this.countdown = 3.6;
    this.countdownStep = -1;
    this.finishOrder = [];
    this.events = [];
    this.message = null;
    this.messageTimer = 0;
    this.state = this.state === STATES.TITLE ? STATES.TITLE : STATES.COUNTDOWN;
    if (this.state === STATES.COUNTDOWN) this.beginCountdown();
  }

  selectTrack(index) {
    this.trackIndex = index;
    this.track = new Track(TRACKS[index]);
    this.buildGrid();
    this.resetRace();
    this.state = STATES.TITLE;
  }

  selectCar(index) {
    this.carIndex = index;
    this.resetRace();
    this.state = STATES.TITLE;
  }

  beginCountdown() {
    this.state = STATES.COUNTDOWN;
    this.countdown = 3.6;
    this.countdownStep = -1;
  }

  startRace() {
    this.resetRace();
    this.beginCountdown();
  }

  showMessage(text, seconds = 2.2) {
    this.message = text;
    this.messageTimer = seconds;
  }

  addPopup(text, color = '#ffd23a') {
    this.popups.push({ text, color, life: 1.6, max: 1.6 });
  }

  spawnSmoke(car, big = false) {
    const bx = car.x - Math.cos(car.angle) * 16;
    const by = car.y - Math.sin(car.angle) * 16;
    const side = this.rng.next() > 0.5 ? 1 : -1;
    const px = bx + -Math.sin(car.angle) * side * 10;
    const py = by + Math.cos(car.angle) * side * 10;
    this.particles.push({
      kind: 'smoke',
      x: px,
      y: py,
      vx: -car.vx * 0.08 + this.rng.range(-14, 14),
      vy: -car.vy * 0.08 + this.rng.range(-14, 14),
      life: this.rng.range(0.5, 0.9),
      max: 0.9,
      size: big ? this.rng.range(16, 24) : this.rng.range(9, 15),
    });
    if (this.particles.length > 420) this.particles.splice(0, this.particles.length - 420);
  }

  spawnSparks(car) {
    for (let i = 0; i < 3; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const sp = this.rng.range(60, 220);
      this.particles.push({
        kind: 'spark',
        x: car.x + this.rng.range(-14, 14),
        y: car.y + this.rng.range(-14, 14),
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: this.rng.range(0.2, 0.45),
        max: 0.45,
        size: this.rng.range(2, 4),
      });
    }
  }

  spawnDust(car) {
    this.particles.push({
      kind: 'dust',
      x: car.x + this.rng.range(-12, 12),
      y: car.y + this.rng.range(-12, 12),
      vx: this.rng.range(-20, 20),
      vy: this.rng.range(-20, 20),
      life: 0.5,
      max: 0.5,
      size: this.rng.range(8, 14),
    });
  }

  // Event sink from the physics step.
  onCarEvent(type, car, data) {
    if (type === 'smoke') this.spawnSmoke(car);
    if (type === 'scrape') {
      this.spawnSparks(car);
      if (this.time - car.lastScrapeSound > 0.25) {
        car.lastScrapeSound = this.time;
        this.events.push({ type: 'scrape' });
      }
    }
    if (type === 'drift' && car.isPlayer && this.rng.next() < 0.6) this.spawnSmoke(car, true);
  }

  playerProgress() {
    const p = this.player;
    return (p.lap - 1) * this.track.length + p.uDist;
  }

  update(dt, input, sound) {
    this.time += dt;
    if (this.messageTimer > 0) {
      this.messageTimer -= dt;
      if (this.messageTimer <= 0) this.message = null;
    }
    for (const p of this.popups) p.life -= dt;
    this.popups = this.popups.filter((p) => p.life > 0);

    if (this.state === STATES.TITLE) {
      // Slow cinematic pan over the track behind the title.
      const t = this.time * 0.05;
      this.camera.x = 1400 + Math.sin(t) * 500;
      this.camera.y = 1050 + Math.cos(t * 0.8) * 260;
      this.camera.zoom = lerp(this.camera.zoom, 0.42, dt * 2);
      return;
    }

    if (this.state === STATES.COUNTDOWN) {
      const step = Math.floor(3.6 - this.countdown);
      if (step !== this.countdownStep) {
        this.countdownStep = step;
        if (sound) sound.countdownBeep(step >= 3);
      }
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.state = STATES.RACING;
        this.raceTime = 0;
        this.cars.forEach((c) => {
          c.lapStart = 0;
        });
        this.showMessage('GO!', 1.1);
      }
      this.updateCamera(dt);
      return;
    }

    if (this.state === STATES.PAUSED) return;

    if (this.state === STATES.FINISHED) {
      // Let the cars roll on behind the results screen.
      this.updateCars(dt, input, sound, true);
      this.updateParticles(dt);
      this.updateCamera(dt);
      return;
    }

    // RACING
    this.raceTime += dt;
    this.updateCars(dt, input, sound, false);
    this.updateParticles(dt);
    this.updatePositions();
    this.updateCamera(dt);

    // Engine + skid audio from the player.
    if (sound) {
      sound.updateEngine(
        clamp(this.player.speed / this.player.def.topSpeed, 0, 1),
        this.player.drifting,
        true,
      );
    }

    // Race cap: 5 minutes, then call it on positions.
    if (this.raceTime > 300 && !this.player.finished) {
      this.finishRace();
    }
  }

  updateCars(dt, input, sound, coasting) {
    const playerInput = coasting
      ? { throttle: false, brake: true, steer: 0, drift: false }
      : input.drive();
    const pp = this.playerProgress();
    for (const car of this.cars) {
      if (car.finished && !coasting) continue;
      const inp = car.isPlayer
        ? playerInput
        : coasting
          ? { throttle: false, brake: car.speed > 60, steer: 0, drift: false }
          : aiInput(car, this.track, dt, pp, this.time);
      const fx = (type, c, data) => this.onCarEvent(type, c, data);
      stepCar(car, inp, this.track, dt, fx);
      if (car.offTrack && this.rng.next() < dt * 8) this.spawnDust(car);

      // Progress along the track (unwrapped, clamped per-frame jumps so
      // cutting a corner cannot skip checkpoints).
      const near = this.track.nearest(car.x, car.y);
      let delta = near.dist - car.prevDist;
      const len = this.track.length;
      if (delta > len / 2) delta -= len;
      if (delta < -len / 2) delta += len;
      delta = clamp(delta, -420, 420);
      car.uDist += delta;
      car.prevDist = near.dist;
      car.distAlong = near.dist;

      // Wrong-way detection.
      if (delta < -0.5) car.wrongWayTimer += dt;
      else car.wrongWayTimer = Math.max(0, car.wrongWayTimer - dt * 2);
      car.wrongWay = car.wrongWayTimer > 1.2;

      // Checkpoints + lap counting.
      if (!car.finished && this.state === STATES.RACING) {
        const lapBase = (car.lap - 1) * len;
        const cpDist = this.track.checkpoints[car.nextCp];
        if (car.uDist >= lapBase + cpDist) {
          car.nextCp++;
          if (car.isPlayer && car.nextCp < CHECKPOINTS_PER_LAP) {
            // Small chime on the final checkpoint of the lap.
            if (car.nextCp === CHECKPOINTS_PER_LAP && sound) sound.checkpoint();
          }
        }
        // Crossed the start/finish line.
        if (car.uDist >= car.lap * len) {
          if (car.nextCp >= CHECKPOINTS_PER_LAP) {
            const lapTime = this.raceTime - car.lapStart;
            car.lapTimes.push(lapTime);
            car.lapStart = this.raceTime;
            car.nextCp = 0;
            car.lap++;
            if (car.isPlayer) {
              if (car.lap > TOTAL_LAPS) {
                car.finished = true;
                car.finishTime = this.raceTime;
                this.finishOrder.push(car);
                if (sound) sound.fanfare();
                this.finishRace();
              } else {
                if (car.lap === TOTAL_LAPS) this.showMessage('FINAL LAP', 2.4);
                else this.showMessage(`LAP ${car.lap}`, 1.6);
                if (sound) sound.checkpoint();
              }
            } else if (car.lap > TOTAL_LAPS) {
              car.finished = true;
              car.finishTime = this.raceTime;
              this.finishOrder.push(car);
            }
          } else {
            // Cut the course: lap doesn't count.
            car.nextCp = 0;
            if (car.isPlayer) this.showMessage('LAP NOT COUNTED — MISSED CHECKPOINT', 2.6);
          }
        }
      }
    }
    resolveCarCollisions(this.cars);
  }

  updatePositions() {
    const len = this.track.length;
    const key = (c) => {
      // Finished cars rank by finish time (earlier = further ahead);
      // everyone else by distance covered.
      if (c.finished) return TOTAL_LAPS * len + Math.max(0, 1000 - (c.finishTime || 0));
      return (c.lap - 1) * len + c.uDist;
    };
    const sorted = [...this.cars].sort((a, b) => key(b) - key(a));
    sorted.forEach((c, i) => {
      const old = c.position;
      c.position = i + 1;
      if (c.isPlayer && old !== c.position && this.state === STATES.RACING && this.raceTime > 2) {
        const up = c.position < old;
        this.addPopup(up ? `P${c.position} ▲` : `P${c.position} ▼`, up ? '#7CFC9A' : '#ff7a6b');
      }
    });
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.exp(-1.6 * dt);
      p.vy *= Math.exp(-1.6 * dt);
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    // Skid marks: record the rear axle while drifting.
    for (const car of this.cars) {
      if (car.drifting && car.speed > 150) {
        const bx = car.x - Math.cos(car.angle) * 15;
        const by = car.y - Math.sin(car.angle) * 15;
        this.skids.push({ x: bx, y: by, angle: car.angle, life: 5 });
      }
    }
    for (const s of this.skids) s.life -= dt;
    this.skids = this.skids.filter((s) => s.life > 0);
    if (this.skids.length > 500) this.skids.splice(0, this.skids.length - 500);
  }

  updateCamera(dt) {
    const p = this.player;
    const look = 0.22;
    const tx = p.x + p.vx * look;
    const ty = p.y + p.vy * look;
    const zoomTarget = 0.92 - clamp(p.speed / p.def.topSpeed, 0, 1) * 0.14;
    this.camera.x = lerp(this.camera.x, tx, Math.min(1, dt * 5));
    this.camera.y = lerp(this.camera.y, ty, Math.min(1, dt * 5));
    this.camera.zoom = lerp(this.camera.zoom, zoomTarget, Math.min(1, dt * 2.5));
    // Screen shake grows with speed and spikes on wall scrapes.
    const target = clamp(p.speed / p.def.topSpeed, 0, 1) * 2.2 + (p.scraping ? 3.5 : 0);
    this.camera.shake = lerp(this.camera.shake, target, Math.min(1, dt * 8));
  }

  finishRace() {
    this.state = STATES.FINISHED;
    // Any AI that hasn't finished gets a projected finish by position.
    for (const car of this.cars) {
      if (!car.finished) {
        car.finished = true;
        car.finishTime = this.raceTime + 0.001;
        this.finishOrder.push(car);
      }
    }
    // Order by position at the moment the race ended.
    this.finishOrder.sort((a, b) => a.position - b.position);
    this.showMessage('', 0);
  }

  bestLap(car) {
    if (!car.lapTimes.length) return 0;
    return Math.min(...car.lapTimes);
  }

  results() {
    const sorted = [...this.cars].sort((a, b) => {
      if (a.finishTime && b.finishTime) return a.finishTime - b.finishTime;
      return a.position - b.position;
    });
    return sorted.map((c) => ({
      name: c.name,
      isPlayer: c.isPlayer,
      color: c.def.color,
      total: c.finishTime || this.raceTime,
      best: this.bestLap(c),
      laps: c.lapTimes,
    }));
  }
}

export { kmh, formatTime };
