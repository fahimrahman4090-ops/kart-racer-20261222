// Apex Kart Grand Prix — static data: racers, tracks, items, difficulty.
// Everything is plain data; main.js builds the pseudo-3D roads from the
// section lists below (enter / hold / leave segment counts, curve, hill).

export const RACERS = [
  { id: 'ruby',  name: 'RUBY',  title: 'The Comet',     color: '#e8342e', dark: '#8f1410', accent: '#ffd23f', suit: '#20306e', helmet: '#e8342e',
    stats: { speed: 8, accel: 7, handling: 6, drift: 7 }, blurb: 'Fearless on the straights, first into every corner.' },
  { id: 'azure', name: 'AZURE', title: 'Wave Rider',    color: '#1e7fe0', dark: '#0d4a86', accent: '#7fe7ff', suit: '#0e2a4a', helmet: '#1e7fe0',
    stats: { speed: 7, accel: 8, handling: 8, drift: 6 }, blurb: 'Smooth lines, late braking, never rattled.' },
  { id: 'mango', name: 'MANGO', title: 'Turbo Tropic',  color: '#ff9f1c', dark: '#a85e00', accent: '#fff3b0', suit: '#5c2e0e', helmet: '#ff9f1c',
    stats: { speed: 7, accel: 9, handling: 6, drift: 8 }, blurb: 'Launches off the grid like a firework.' },
  { id: 'violet',name: 'VIOLET',title: 'Night Owl',     color: '#8b3fd9', dark: '#4c1d7d', accent: '#ff7ad9', suit: '#241040', helmet: '#8b3fd9',
    stats: { speed: 8, accel: 6, handling: 9, drift: 9 }, blurb: 'Drifts sideways through corners others brake for.' },
  { id: 'lime',  name: 'LIME',  title: 'Pocket Rocket', color: '#57c914', dark: '#2f6e08', accent: '#eaffb0', suit: '#173d10', helmet: '#57c914',
    stats: { speed: 6, accel: 9, handling: 9, drift: 7 }, blurb: 'Small kart, huge heart, impossible to shake off.' },
  { id: 'onyx',  name: 'ONYX',  title: 'The Phantom',   color: '#2b2f3a', dark: '#101218', accent: '#c8d2e8', suit: '#101218', helmet: '#2b2f3a',
    stats: { speed: 9, accel: 6, handling: 5, drift: 6 }, blurb: 'Top speed king. Corners are a rumour to him.' },
  { id: 'coral', name: 'CORAL', title: 'Reef Runner',   color: '#ff5d73', dark: '#a11f36', accent: '#ffe5ec', suit: '#4a1030', helmet: '#ff5d73',
    stats: { speed: 7, accel: 7, handling: 8, drift: 8 }, blurb: 'Balanced, brave, and brilliant with items.' },
  { id: 'gold',  name: 'GOLDIE',title: 'Champion',      color: '#f2b705', dark: '#966e00', accent: '#3a2a00', suit: '#3a2a00', helmet: '#f2b705',
    stats: { speed: 9, accel: 7, handling: 7, drift: 7 }, blurb: 'Three-time cup holder. The kart to beat.' },
];

// Road sections: [enter, hold, leave, curve, hill] in segment counts.
// curve: -6..6 (sign = direction), hill: height change over the section.
export const TRACKS = [
  {
    id: 'palm', name: 'Palm Coast GP', place: 'Sunny Bay · Day', laps: 3,
    tagline: 'Beach straights, palm slaloms and a lighthouse hairpin.',
    theme: {
      skyTop: '#2f9df4', skyMid: '#79c7f2', skyBot: '#d8f3ff', sun: '#fff3a0', sunX: 0.78, sunY: 0.16,
      far: '#5aa7d6', mid: '#3e8e5a', near: '#2c6e43',
      grassA: '#58b368', grassB: '#4da65c', roadA: '#5b5f6b', roadB: '#545863',
      rumbleA: '#e8342e', rumbleB: '#f7f7f2', lane: '#f7f7f2', fog: '#bfe6fb', night: false,
    },
    scenery: ['palm', 'palm', 'sign', 'umbrella', 'palm', 'rock'],
    sections: [
      [25, 25, 25, 0, 0], [30, 30, 30, 2, 8], [30, 30, 30, -3, -6], [25, 25, 25, 0, 14],
      [35, 35, 35, 4, -10], [25, 25, 25, -2, 4], [30, 30, 30, 0, -16], [30, 30, 30, -4, 10],
      [25, 25, 25, 3, 0], [35, 35, 35, -5, -8], [25, 25, 25, 0, 6], [30, 30, 30, 2, -4],
    ],
    minimap: [[.18,.78],[.10,.55],[.22,.34],[.42,.42],[.55,.20],[.78,.26],[.88,.48],[.72,.62],[.80,.84],[.55,.90],[.34,.86]],
  },
  {
    id: 'canyon', name: 'Sunset Canyon', place: 'Red Mesa · Golden Hour', laps: 3,
    tagline: 'Cliff-edge sweepers and dust devils at golden hour.',
    theme: {
      skyTop: '#5b2a86', skyMid: '#e05a7a', skyBot: '#ffb347', sun: '#ffd23f', sunX: 0.5, sunY: 0.34,
      far: '#8a3b5e', mid: '#b5522f', near: '#7d3a20',
      grassA: '#d98a4b', grassB: '#cd7d40', roadA: '#6b5548', roadB: '#635045',
      rumbleA: '#f2b705', rumbleB: '#3a2a3a', lane: '#ffe5b0', fog: '#f2a56b', night: false,
    },
    scenery: ['cactus', 'rock', 'cactus', 'sign', 'mesa', 'rock'],
    sections: [
      [25, 25, 25, 0, 6], [35, 35, 35, -4, 16], [25, 25, 25, 3, -12], [30, 30, 30, 5, 8],
      [30, 30, 30, -2, -18], [40, 40, 40, -6, 12], [25, 25, 25, 0, 20], [30, 30, 30, 4, -14],
      [35, 35, 35, -3, 0], [25, 25, 25, 6, -6], [30, 30, 30, -5, 10], [25, 25, 25, 0, -8],
    ],
    minimap: [[.16,.82],[.08,.50],[.30,.30],[.26,.14],[.52,.22],[.66,.08],[.86,.30],[.74,.52],[.90,.74],[.62,.88],[.36,.78]],
  },
  {
    id: 'neon', name: 'Neon Night Circuit', place: 'Downtown · Midnight', laps: 3,
    tagline: 'Floodlit city circuit under a skyline of neon.',
    theme: {
      skyTop: '#070b2a', skyMid: '#1b2456', skyBot: '#3d2a6e', sun: '#f4f1de', sunX: 0.16, sunY: 0.14,
      far: '#141c44', mid: '#1e2a5e', near: '#0d1330',
      grassA: '#23305e', grassB: '#1e2a54', roadA: '#3c4157', roadB: '#363b4f',
      rumbleA: '#ff2e88', rumbleB: '#19d3da', lane: '#c8f4ff', fog: '#232c5c', night: true,
    },
    scenery: ['lamp', 'billboard', 'lamp', 'sign', 'billboard', 'lamp'],
    sections: [
      [25, 25, 25, 0, 0], [30, 30, 30, 3, 4], [25, 25, 25, -5, 0], [35, 35, 35, 0, 10],
      [30, 30, 30, -3, -8], [30, 30, 30, 6, 6], [25, 25, 25, -2, -4], [35, 35, 35, 4, 0],
      [25, 25, 25, -6, 8], [30, 30, 30, 2, -10], [30, 30, 30, -4, 4], [25, 25, 25, 0, -2],
    ],
    minimap: [[.14,.74],[.30,.86],[.52,.70],[.44,.46],[.66,.34],[.84,.48],[.78,.20],[.50,.12],[.24,.26],[.34,.50],[.14,.74]],
  },
];

export const ITEMS = {
  boost:   { name: 'TURBO',   icon: '▲', color: '#ff9f1c', desc: 'Instant rocket boost' },
  banana:  { name: 'BANANA',  icon: '◐', color: '#ffd23f', desc: 'Drop a slippery peel' },
  shield:  { name: 'SHIELD',  icon: '⬡', color: '#19d3da', desc: 'Blocks one hit' },
  missile: { name: 'MISSILE', icon: '➤', color: '#e8342e', desc: 'Homes on the kart ahead' },
  star:    { name: 'STAR',    icon: '★', color: '#ffe74c', desc: 'Invincible + fast, 6s' },
};
export const ITEM_KEYS = Object.keys(ITEMS);

export const DIFFICULTIES = [
  { id: 'rookie', name: 'ROOKIE', aiSpeed: 0.82, aiSkill: 0.55, blurb: 'Friendly rivals, gentle rubber-banding.' },
  { id: 'pro',    name: 'PRO',    aiSpeed: 0.93, aiSkill: 0.78, blurb: 'A real race. Items decide it.' },
  { id: 'apex',   name: 'APEX',   aiSpeed: 1.0,  aiSkill: 0.95, blurb: 'Championship pace. Drift or go home.' },
];

export const POINTS = [15, 12, 10, 8, 6, 4, 2, 1];
export const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
