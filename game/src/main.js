// EMBERLINE GP — boot, game loop, screen wiring, self-test mode.
// Loads as an ES module from index.html; every module it imports is a
// relative file under game/src/, so the game runs offline from any
// static server.
import { CANVAS_W, CANVAS_H, TOTAL_LAPS } from './config.js';
import { World, STATES } from './world.js';
import { Renderer } from './render.js';
import { Input } from './input.js';
import { SoundEngine } from './audio.js';
import { applyShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const seed = Number(params.get('seed') || '1') || 1;
const shotName = params.get('shot');
const selftest = params.get('selftest') === '1';

const canvas = document.getElementById('game');
canvas.width = CANVAS_W;
canvas.height = CANVAS_H;

const world = new World(seed);
const renderer = new Renderer(canvas);
const input = new Input(canvas);
const sound = new SoundEngine();

// Collect page errors into the DOM so headless checks can read them.
const errorNode = document.getElementById('page-errors');
const errors = [];
window.addEventListener('error', (e) => {
  errors.push(String(e.message || e.error || 'unknown error'));
  if (errorNode) errorNode.textContent = errors.join(' | ');
});
window.addEventListener('unhandledrejection', (e) => {
  errors.push(String((e.reason && e.reason.message) || e.reason || 'unhandled rejection'));
  if (errorNode) errorNode.textContent = errors.join(' | ');
});

// Title-screen click zones (must match the layout in render.js).
const TITLE_ZONES = {
  cars: { y: 210, h: 150, w: 250, gap: 26, total: 250 * 3 + 26 * 2 },
  tracks: { y: 414, h: 64, w: 300 },
  start: { y: 520, w: 340, h: 64 },
};

function handleTitleClicks() {
  if (world.state !== STATES.TITLE) return;
  const zx = (CANVAS_W - TITLE_ZONES.cars.total) / 2;
  for (let i = 0; i < 3; i++) {
    const x = zx + i * (TITLE_ZONES.cars.w + TITLE_ZONES.cars.gap);
    if (input.clickedIn(x, TITLE_ZONES.cars.y, TITLE_ZONES.cars.w, TITLE_ZONES.cars.h)) {
      world.selectCar(i);
      sound.ensure();
      sound.beep(880, 0.08, 'sine', 0.08);
      return;
    }
  }
  for (let i = 0; i < 2; i++) {
    const x = CANVAS_W / 2 - TITLE_ZONES.tracks.w - 14 + i * (TITLE_ZONES.tracks.w + 28);
    if (input.clickedIn(x, TITLE_ZONES.tracks.y, TITLE_ZONES.tracks.w, TITLE_ZONES.tracks.h)) {
      world.selectTrack(i);
      sound.ensure();
      sound.beep(880, 0.08, 'sine', 0.08);
      return;
    }
  }
  if (input.clickedIn(CANVAS_W / 2 - TITLE_ZONES.start.w / 2, TITLE_ZONES.start.y, TITLE_ZONES.start.w, TITLE_ZONES.start.h)) {
    sound.ensure();
    world.startRace();
  }
}

function handleKeys() {
  if (input.anyGesture) sound.ensure();
  if (input.wasPressed('KeyM')) {
    sound.setMuted(!sound.muted);
  }
  if (input.wasPressed('KeyP')) {
    if (world.state === STATES.RACING) {
      world.prevState = STATES.RACING;
      world.state = STATES.PAUSED;
      sound.updateEngine(0, false, false);
    } else if (world.state === STATES.PAUSED) {
      world.state = STATES.RACING;
    }
  }
  if (input.wasPressed('KeyR')) {
    if (world.state !== STATES.TITLE) world.startRace();
  }
  if (input.wasPressed('Enter')) {
    if (world.state === STATES.TITLE) world.startRace();
    else if (world.state === STATES.FINISHED) world.startRace();
  }
  if (world.state === STATES.TITLE) {
    if (input.wasPressed('Digit1')) world.selectCar(0);
    if (input.wasPressed('Digit2')) world.selectCar(1);
    if (input.wasPressed('Digit3')) world.selectCar(2);
    if (input.wasPressed('KeyT')) world.selectTrack((world.trackIndex + 1) % 2);
  }
    if (world.state === STATES.FINISHED) {
    // Restart button: tableY 200 + 5 rows * 52 + 26 + 64 (see render.js).
    const btnX = CANVAS_W / 2 - 160;
    const btnY = 200 + 5 * 52 + 26 + 64;
    if (input.clickedIn(btnX, btnY, 320, 60)) world.startRace();
  }
}

// ---- deterministic screenshot scenes (?shot=start|play|drift|finish) ----
if (shotName) {
  applyShot(world, shotName, seed);
}

// ---- headless self-test (?selftest=1): tick the world with scripted
// driving and report PASS/FAIL + any page errors into #selftest. ----
function runSelfTest() {
  const node = document.getElementById('selftest');
  const fail = (why) => {
    if (node) node.textContent = `SELFTEST FAIL: ${why} | errors: ${errors.join('; ') || 'none'}`;
    return false;
  };
  try {
    // Title -> countdown -> racing.
    world.startRace();
    if (world.state !== STATES.COUNTDOWN) return fail('no countdown after startRace');
    let steps = 0;
    while (world.state === STATES.COUNTDOWN && steps++ < 600) {
      world.update(1 / 60, input, sound);
    }
    if (world.state !== STATES.RACING) return fail('countdown never reached GO');
    // Drive: full throttle, auto-steer toward the racing line, brake for
    // tight bends, reverse briefly if ever pinned against a wall.
    let lapsSeen = 0;
    let finished = false;
    let stuckTimer = 0;
    let reverseTimer = 0;
    let lastU = -1e9;
    const driveInput = {
      drive() {
        const p = world.player;
        if (reverseTimer > 0) {
          reverseTimer -= 1 / 60;
          return { throttle: false, brake: true, steer: 0.5, drift: false };
        }
        if (Math.abs(p.uDist - lastU) < 2) {
          stuckTimer += 1 / 60;
          if (stuckTimer > 1.2) {
            stuckTimer = 0;
            reverseTimer = 0.9;
          }
        } else stuckTimer = 0;
        lastU = p.uDist;
        const ahead = world.track.sampleAt(p.distAlong + 130 + p.speed * 0.3);
        const dx = ahead.x - p.x;
        const dy = ahead.y - p.y;
        const want = Math.atan2(dy, dx);
        let diff = want - p.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff <= -Math.PI) diff += Math.PI * 2;
        const hardTurn = Math.abs(diff) > 0.55;
        return {
          throttle: !hardTurn,
          brake: hardTurn && p.speed > 140,
          steer: Math.max(-1, Math.min(1, diff * 2.5)),
          drift: false,
        };
      },
    };
    for (let i = 0; i < 60 * 240 && !finished; i++) {
      world.update(1 / 60, driveInput, sound);
      lapsSeen = Math.max(lapsSeen, world.player.lap);
      if (world.state === STATES.FINISHED) finished = true;
      if (errors.length) return fail(`page error during race: ${errors[0]}`);
    }
    if (!finished) return fail(`race did not finish (lap ${lapsSeen}, state ${world.state})`);
    if (world.player.lapTimes.length !== TOTAL_LAPS) {
      return fail(`expected ${TOTAL_LAPS} lap times, got ${world.player.lapTimes.length}`);
    }
    if (world.player.finishTime <= 0) return fail('no finish time recorded');
    if (world.results().length !== 5) return fail('results should list 5 cars');
    // Capture the result before the restart below wipes it.
    const finishTime = world.player.finishTime;
    const position = world.player.position;
    const lapTimes = world.player.lapTimes.map((t) => t.toFixed(2)).join(', ');
    const bestLap = Math.min(...world.player.lapTimes).toFixed(2);
    // Restart works.
    world.startRace();
    if (world.state !== STATES.COUNTDOWN) return fail('restart did not return to countdown');
    if (node) {
      node.textContent = `SELFTEST PASS: countdown ok, ${TOTAL_LAPS} laps finished in ${finishTime.toFixed(1)}s, ` +
        `position P${position}, laps [${lapTimes}], best lap ${bestLap}s | errors: none`;
    }
    return true;
  } catch (err) {
    return fail(`exception: ${err && err.message}`);
  }
}

if (selftest) {
  // Run after the first paint so the canvas exists in the DOM dump.
  requestAnimationFrame(() => {
    runSelfTest();
    renderer.render(world, input, 0);
  });
} else if (shotName) {
  // Screenshot scene: render one frozen frame. The world is pre-staged
  // by applyShot and must not evolve before the screenshot is taken.
  renderer.render(world, input, 0);
  requestAnimationFrame(() => renderer.render(world, input, 0));
} else {
  // ---- main loop ----
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    handleKeys();
    handleTitleClicks();
    world.update(dt, input, sound);
    renderer.render(world, input, dt);
    input.endFrame();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
