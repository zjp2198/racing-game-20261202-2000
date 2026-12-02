// Deterministic screenshot scenes. Each ?shot= scene sets the world up
// in a fixed, seeded state so a headless render shows the game at its
// best: title, mid-race pack, hairpin drift, results. Used only for
// screenshots — the playable game never calls this.
import { STATES } from './world.js';
import { TOTAL_LAPS, formatTime } from './config.js';
import { clamp } from './random.js';

function placeOnTrack(world, car, distAlong, lateral, speed, angleOffset = 0) {
  const s = world.track.sampleAt(distAlong);
  car.x = s.x + -Math.sin(s.angle) * lateral;
  car.y = s.y + Math.cos(s.angle) * lateral;
  car.angle = s.angle + angleOffset;
  car.vx = Math.cos(car.angle) * speed;
  car.vy = Math.sin(car.angle) * speed;
  car.speed = speed;
  car.distAlong = s.dist;
  car.prevDist = s.dist;
  car.uDist = s.dist;
  car.lap = 1;
  car.nextCp = 0;
}

export function applyShot(world, name, seed) {
  const track = world.track;
  const len = track.length;
  if (name === 'start') {
    // Title screen over the track, Falcon selected, Sunset Coast.
    world.selectCar(0);
    world.selectTrack(0);
    world.state = STATES.TITLE;
    world.time = 6;
    world.camera.x = 1400;
    world.camera.y = 1050;
    world.camera.zoom = 0.42;
    return;
  }

  if (name === 'play') {
    // Mid-race on the main straight, lap 2, player 3rd in the pack.
    world.selectCar(0);
    world.selectTrack(0);
    world.startRace();
    world.state = STATES.RACING;
    world.raceTime = 23.412;
    const straight = len * 0.02; // just past the start line, on the straight
    const order = [world.cars[1], world.cars[2], world.player, world.cars[3], world.cars[0]];
    order.forEach((car, i) => {
      const d = straight + (4 - i) * 58;
      placeOnTrack(world, car, d, i % 2 === 0 ? -16 : 16, 440 + (4 - i) * 8);
      car.lap = 2;
      car.uDist = len + d;
      car.lapStart = 0;
      car.lapTimes = [11.902];
      car.nextCp = 11;
    });
    // Pre-set positions in rank order so updatePositions does not fire a
    // spurious position-change popup for the staged scene.
    order.forEach((car, i) => {
      car.position = i + 1;
    });
    world.updatePositions();
    world.camera.x = world.player.x + world.player.vx * 0.22;
    world.camera.y = world.player.y + world.player.vy * 0.22;
    world.camera.zoom = 0.85;
    // A little tyre smoke behind the pack for life.
    for (let i = 0; i < 14; i++) {
      world.spawnSmoke(world.cars[3]);
    }
    return;
  }

  if (name === 'drift') {
    // Player drifting the hairpin, smoke + sparks, two rivals close.
    world.selectCar(2); // Viper — the drift car
    world.selectTrack(0);
    world.startRace();
    world.state = STATES.RACING;
    world.raceTime = 33.876;
    // Hairpin apex is just under halfway around the loop on Sunset Coast.
    const apex = len * 0.49;
    const p = world.player;
    placeOnTrack(world, p, apex, 6, 340, 0.55);
    p.drifting = true;
    p.lap = 2;
    p.uDist = len + apex;
    p.lapStart = 0;
    p.lapTimes = [11.681];
    p.nextCp = 4;
    const rival1 = world.cars[0];
    placeOnTrack(world, rival1, apex - 95, -20, 330, 0.2);
    rival1.lap = 2;
    rival1.uDist = len + apex - 95;
    rival1.lapTimes = [11.9];
    const rival2 = world.cars[1];
    placeOnTrack(world, rival2, apex - 170, 18, 325, 0.1);
    rival2.lap = 2;
    rival2.uDist = len + apex - 170;
    rival2.lapTimes = [12.2];
    const others = world.cars.filter((c) => c !== p && c !== rival1 && c !== rival2);
    others.forEach((car, i) => {
      placeOnTrack(world, car, apex + 260 + i * 120, -14, 380);
      car.lap = 2;
      car.uDist = len + apex + 260 + i * 120;
      car.lapTimes = [11.4];
    });
    // Rank order for the staged scene: the two cars ahead, the player,
    // then the two rivals behind.
    others[0].position = 1;
    others[1].position = 2;
    p.position = 3;
    rival1.position = 4;
    rival2.position = 5;
    world.updatePositions();
    // Pre-bake a big smoke cloud + sparks + skid marks at the hairpin.
    for (let i = 0; i < 26; i++) {
      const t = i / 26;
      const bx = p.x - Math.cos(p.angle) * (10 + t * 90);
      const by = p.y - Math.sin(p.angle) * (10 + t * 90);
      world.particles.push({
        kind: 'smoke',
        x: bx + (seed % 7) - 3,
        y: by + (seed % 5) - 2,
        vx: -20 - t * 30,
        vy: 10,
        life: 0.9 - t * 0.4,
        max: 0.9,
        size: 12 + t * 14,
      });
      world.skids.push({ x: bx, y: by, angle: p.angle - t * 0.5, life: 4.5 });
    }
    for (let i = 0; i < 8; i++) world.spawnSparks(p);
    world.camera.x = p.x + p.vx * 0.22;
    world.camera.y = p.y + p.vy * 0.22;
    world.camera.zoom = 0.9;
    return;
  }

  if (name === 'finish') {
    // Results screen: player won, full times on the board.
    world.selectCar(0);
    world.selectTrack(0);
    world.startRace();
    world.state = STATES.RACING;
    world.raceTime = 35.826;
    const finishDist = len * 0.995;
    // Rank order: player first, then the four rivals by finish time.
    const ranked = [world.player, world.cars[0], world.cars[1], world.cars[2], world.cars[3]];
    ranked.forEach((car, i) => {
      placeOnTrack(world, car, finishDist - i * 70, (i % 2 === 0 ? -16 : 16), 120);
      car.lap = TOTAL_LAPS;
      car.uDist = (TOTAL_LAPS - 1) * len + finishDist - i * 70;
      car.lapStart = 0;
      car.lapTimes = [11.912 + i * 0.35, 12.103 + i * 0.25, 11.811 + i * 0.2];
      car.nextCp = 11;
      car.finished = true;
      car.finishTime = 35.826 + i * 1.14;
      car.position = i + 1;
    });
    world.player.lap = TOTAL_LAPS + 1;
    world.player.lapTimes = [11.912, 12.103, 11.811];
    world.finishOrder = [...ranked];
    world.state = STATES.FINISHED;
    world.camera.x = world.player.x + world.player.vx * 0.22;
    world.camera.y = world.player.y + world.player.vy * 0.22;
    world.camera.zoom = 0.9;
    return;
  }
}
