// Cars: creation, arcade physics (velocity-vector model with a grip
// that drops when drifting) and the AI drivers that chase the racing
// line with per-driver skill and rubber-banding.
import { TRACK_HALF_WIDTH } from './config.js';
import { clamp, angleDiff } from './random.js';

export function makeCar(def, opts) {
  return {
    def,
    name: def.name,
    isPlayer: !!opts.isPlayer,
    x: opts.x,
    y: opts.y,
    angle: opts.angle,
    vx: 0,
    vy: 0,
    speed: 0,
    steerVis: 0, // smoothed steering for the sprite
    drifting: false,
    offTrack: false,
    scraping: false,
    // Race progress.
    distAlong: 0,
    uDist: 0, // unwrapped distance along the track (monotonic-ish)
    prevDist: 0,
    lap: 1,
    nextCp: 0,
    lapStart: 0,
    lapTimes: [],
    finished: false,
    finishTime: 0,
    position: 1,
    skill: def.skill ?? 1,
    laneOffset: opts.laneOffset ?? 0,
    wrongWayTimer: 0,
    wrongWay: false,
    lastScrapeSound: 0,
  };
}

// One physics step shared by player and AI. input: {throttle, brake,
// steer (-1..1), drift}. dt in seconds. Emits events into `fx` (a
// callback the world passes in: fx(type, car, data)).
export function stepCar(car, input, track, dt, fx) {
  const def = car.def;
  const fxDir = Math.cos(car.angle);
  const fyDir = Math.sin(car.angle);
  // Decompose velocity into forward / lateral.
  let vf = car.vx * fxDir + car.vy * fyDir;
  let vl = -car.vx * fyDir + car.vy * fxDir;

  const near = track.nearest(car.x, car.y);
  car.offTrack = near.lateral > TRACK_HALF_WIDTH;
  const wasDrifting = car.drifting;

  // Drift: handbrake, or hard steering at speed.
  const speedAbs = Math.abs(vf);
  car.drifting =
    (input.drift && speedAbs > 200) ||
    (Math.abs(input.steer) > 0.85 && speedAbs > 330 && input.throttle);
  if (car.drifting && !wasDrifting && fx) fx('driftStart', car);
  if (car.drifting && fx) fx('drift', car);

  // Engine / brake.
  if (input.throttle) {
    vf += def.accel * (car.offTrack ? 0.5 : 1) * dt;
  }
  if (input.brake) {
    if (vf > 30) vf -= 760 * dt;
    else vf -= 320 * dt; // reverse
  }
  if (vf < -190) vf = -190;

  // Drag + rolling resistance; grass/sand drags much harder.
  const drag = car.offTrack ? 1.15 : 0.22;
  vf *= Math.exp(-drag * dt);
  if (car.drifting) vf *= Math.exp(-0.28 * dt);

  // Steering: authority grows with speed, then falls off near top speed.
  const speedRatio = clamp(speedAbs / def.topSpeed, 0, 1);
  const authority = clamp(speedAbs / 130, 0, 1) * (1 - speedRatio * 0.42);
  let yaw = input.steer * def.steer * authority * (vf >= 0 ? 1 : -1);
  if (car.drifting) yaw *= 1.65;
  car.angle += yaw * dt;
  car.steerVis += (input.steer - car.steerVis) * Math.min(1, dt * 10);

  // Lateral grip: high grip kills slide, drifting lets the tail hang out.
  const grip = car.drifting ? def.driftGrip : def.grip;
  vl *= Math.exp(-grip * dt);

  // Top speed cap (hard: the engine cannot push past it).
  if (vf > def.topSpeed) vf = def.topSpeed;

  // Recompose velocity from the new heading.
  const nx = Math.cos(car.angle);
  const ny = Math.sin(car.angle);
  car.vx = nx * vf - ny * vl;
  car.vy = ny * vf + nx * vl;
  car.speed = Math.hypot(car.vx, car.vy);

  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Walls: the track edge is a soft wall — clamp, scrape, lose speed.
  const after = track.nearest(car.x, car.y);
  const maxLat = TRACK_HALF_WIDTH + 16;
  if (after.lateral > maxLat) {
    const s = after.sample;
    const ox = car.x - s.x;
    const oy = car.y - s.y;
    const len = Math.hypot(ox, oy) || 1;
    car.x = s.x + (ox / len) * maxLat;
    car.y = s.y + (oy / len) * maxLat;
    // Kill the outward velocity component.
    const outX = ox / len;
    const outY = oy / len;
    const outV = car.vx * outX + car.vy * outY;
    if (outV > 0) {
      car.vx -= outX * outV * 1.4;
      car.vy -= outY * outV * 1.4;
    }
    car.speed = Math.hypot(car.vx, car.vy);
    car.scraping = true;
    if (fx) fx('scrape', car);
  } else {
    car.scraping = false;
  }

  // Smoke + skid marks while the tail is out.
  const slip = Math.abs(vl) / Math.max(60, Math.abs(vf));
  if ((car.drifting || slip > 0.45) && speedAbs > 150 && fx) {
    fx('smoke', car, { rear: true });
  }
  return { vf, vl, slip };
}

// AI driver: chase a lookahead point on the racing line, brake for
// corners, rubber-band to the player so the field stays close.
export function aiInput(car, track, dt, playerProgress, rngT) {
  const def = car.def;
  const lookAhead = 110 + car.speed * 0.28;
  const targetDist = car.distAlong + lookAhead;
  const target = track.sampleAt(targetDist);
  // Each AI holds its own lane offset so they don't stack up.
  const lat = car.laneOffset;
  const tx = target.x + -Math.sin(target.angle) * lat;
  const ty = target.y + Math.cos(target.angle) * lat;
  const desired = Math.atan2(ty - car.y, tx - car.x);
  const diff = angleDiff(desired, car.angle);
  const steer = clamp(diff * 2.4, -1, 1);

  // Corner speed: slow for the bend ahead, faster on the straight.
  const curve = track.curvatureAhead(car.distAlong, 260);
  let cornerSpeed = def.topSpeed;
  if (curve > 0.004) cornerSpeed = def.topSpeed * 0.62;
  else if (curve > 0.002) cornerSpeed = def.topSpeed * 0.8;
  else if (curve > 0.001) cornerSpeed = def.topSpeed * 0.92;

  // Rubber-banding: chase the player when behind, ease off when ahead.
  const gap = playerProgress - ((car.lap - 1) * track.length + car.uDist);
  const band = clamp(gap / 1500, -0.07, 0.07);
  cornerSpeed *= def.skill * (1 + band);

  // Small per-driver wobble so the pack doesn't look robotic.
  const wobble = Math.sin(rngT * 0.7 + car.laneOffset) * 0.04;
  const targetSpeed = Math.max(180, cornerSpeed);

  return {
    throttle: car.speed < targetSpeed,
    brake: car.speed > targetSpeed * 1.06,
    steer: clamp(steer + wobble, -1, 1),
    drift: false,
  };
}

// Simple circle push-apart so cars don't ghost through each other.
export function resolveCarCollisions(cars) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = 44;
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2;
        const ux = dx / d;
        const uy = dy / d;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
        // Exchange a little speed along the impact normal.
        const av = a.vx * ux + a.vy * uy;
        const bv = b.vx * ux + b.vy * uy;
        const swap = (bv - av) * 0.35;
        a.vx += ux * swap;
        a.vy += uy * swap;
        b.vx -= ux * swap;
        b.vy -= uy * swap;
      }
    }
  }
}
