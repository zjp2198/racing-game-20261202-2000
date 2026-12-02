// EMBERLINE GP — configuration: tracks, cars, physics tuning, palette.
// All numbers are in world pixels unless noted. Speeds are px/s.
export const CANVAS_W = 1280;
export const CANVAS_H = 800;

export const WORLD_W = 2800;
export const WORLD_H = 2000;

export const TRACK_HALF_WIDTH = 48;
export const TOTAL_LAPS = 3;
export const CHECKPOINTS_PER_LAP = 12;

// World-space palette: a sunset coast — amber sand, terracotta rock,
// teal sea on the north-east side, dark asphalt.
export const PALETTE = {
  sand: '#e8b06a',
  sandDark: '#d99a52',
  grass: '#c98f4e',
  sea: '#1e7f8c',
  seaDeep: '#14606e',
  seaFoam: '#bfe8e2',
  rock: '#8a5a3b',
  asphalt: '#33333d',
  asphaltLight: '#3b3b46',
  edgeLine: '#efe8d2',
  kerbRed: '#d23b2e',
  kerbWhite: '#f2ede0',
  startWhite: '#f5f2e8',
  startBlack: '#191920',
  hudPanel: 'rgba(12, 12, 22, 0.62)',
  hudText: '#fff3d6',
  hudAccent: '#ffb03a',
};

// Sunset Coast Circuit — a flowing coastal loop, run counter-clockwise:
// long main straight along the south, left side north, a tight hairpin
// at the top-left, an S-curve across the middle, right side back down.
export const TRACKS = [
  {
    id: 'sunset',
    name: 'SUNSET COAST',
    tagline: 'Long straight · tight hairpin · S-curve',
    lengthLabel: '6.4 km',
    difficulty: 2,
    points: [
      [2200, 1660], [1500, 1670], [700, 1660],
      [520, 1520], [470, 1200], [540, 950],
      [640, 780], [700, 680], [790, 790],
      [800, 950], [950, 1020], [1300, 950],
      [1620, 880], [1900, 1040], [2180, 960],
      [2380, 1180], [2440, 1450], [2320, 1620],
    ],
  },
  {
    id: 'cinder',
    name: 'CINDER LOOP',
    tagline: 'Short · twisty · technical',
    lengthLabel: '3.9 km',
    difficulty: 3,
    points: [
      [1900, 1400], [1200, 1420], [800, 1380],
      [650, 1150], [800, 1000], [700, 850],
      [950, 740], [1150, 900], [1350, 720],
      [1650, 700], [1900, 850], [2050, 1050],
      [1950, 1250],
    ],
  },
];

// Player car choices. Each plays differently: top speed vs acceleration
// vs grip/drift. AI cars use the same tuning table with a skill factor.
export const CARS = [
  {
    id: 'falcon',
    name: 'FALCON',
    maker: 'Emberline GT',
    desc: 'Top speed monster. Slow off the line, unstoppable on the straight.',
    color: '#ff5a1f',
    colorDark: '#c23a08',
    accent: '#ffd23a',
    topSpeed: 480,
    accel: 300,
    grip: 3.1,
    steer: 2.55,
    driftGrip: 1.05,
    shape: 'sleek',
  },
  {
    id: 'badger',
    name: 'BADGER',
    maker: 'Emberline GT',
    desc: 'Launches like a rocket. Lower top speed, huge punch out of corners.',
    color: '#14b8a6',
    colorDark: '#0a7a6e',
    accent: '#e8fff8',
    topSpeed: 430,
    accel: 390,
    grip: 3.0,
    steer: 2.7,
    driftGrip: 1.0,
    shape: 'boxy',
  },
  {
    id: 'viper',
    name: 'VIPER',
    maker: 'Emberline GT',
    desc: 'Best grip and drift. Holds the hairpin flat, middle top speed.',
    color: '#8b5cf6',
    colorDark: '#5b21b6',
    accent: '#f5d0fe',
    topSpeed: 455,
    accel: 330,
    grip: 4.4,
    steer: 2.9,
    driftGrip: 1.6,
    shape: 'wide',
  },
];

export const AI_DEFS = [
  { name: 'ROOK', color: '#e11d48', colorDark: '#9f1239', shape: 'sleek', skill: 0.965, topSpeed: 470, accel: 330, grip: 3.4, steer: 2.7, driftGrip: 1.2 },
  { name: 'MIRA', color: '#facc15', colorDark: '#a16207', shape: 'boxy', skill: 0.94, topSpeed: 458, accel: 350, grip: 3.2, steer: 2.75, driftGrip: 1.1 },
  { name: 'JUNO', color: '#2563eb', colorDark: '#1e40af', shape: 'wide', skill: 0.915, topSpeed: 448, accel: 335, grip: 3.3, steer: 2.7, driftGrip: 1.15 },
  { name: 'PIKE', color: '#16a34a', colorDark: '#166534', shape: 'sleek', skill: 0.885, topSpeed: 436, accel: 320, grip: 3.1, steer: 2.65, driftGrip: 1.05 },
];

// km/h shown on the HUD for a given px/s speed.
export const KMH_PER_PXS = 0.58;

export function kmh(speedPxs) {
  return Math.round(speedPxs * KMH_PER_PXS);
}

export function formatTime(seconds) {
  if (!isFinite(seconds) || seconds <= 0) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}
