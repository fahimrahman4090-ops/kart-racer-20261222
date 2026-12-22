// Apex Kart Grand Prix — a pseudo-3D kart racer.
// 3 themed tracks, 8 racers, drift-boost, item boxes (turbo / banana / shield /
// missile / star), AI rivals with rubber-banding, laps + best-lap timing,
// championship points across all three circuits, WebAudio engine + jingles.
// Static and offline: canvas 2D only, no assets, no network.
import { RACERS, TRACKS, ITEMS, ITEM_KEYS, DIFFICULTIES, POINTS, ORDINALS } from './data.js';
import { KartAudio } from './audio.js';

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const audio = new KartAudio();

// ---- deterministic RNG (seeded for screenshot states, random otherwise) ----
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
let rngState = (parseInt(params.get('seed') || '0', 10) || (Math.random() * 1e9)) >>> 0;
function rng() {
  rngState |= 0; rngState = (rngState + 0x6D2B79F5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const overlap = (x1, w1, x2, w2, pct = 1) => {
  const h1 = (w1 * pct) / 2, h2 = (w2 * pct) / 2;
  return !(x1 + h1 < x2 - h2 || x1 - h1 > x2 + h2);
};
function fmtTime(s) {
  if (!isFinite(s) || s == null) return '--:--.--';
  const m = Math.floor(s / 60), sec = s - m * 60;
  return `${m}:${sec.toFixed(2).padStart(5, '0')}`;
}

// ---- road constants ----
const SEG_LEN = 200;            // length of one road segment (world units)
const RUMBLE = 3;               // segments per rumble-strip colour band
const ROAD_W = 2100;            // half-width of the road
const LANES = 3;
const CAM_H = 1150;
const CAM_DEPTH = 0.84;         // 1 / tan(fov/2), fov ~100 degrees
const PLAYER_Z = CAM_H * CAM_DEPTH;
const DRAW_DIST = 210;          // segments drawn ahead
const FOG_DENSITY = 4.2;
const MAX_SPEED = SEG_LEN * 62; // world units per second at full throttle
const CENTRIFUGAL = 0.26;
const OFFROAD_LIMIT = MAX_SPEED * 0.42;
const KART_W = 0.34;            // kart width as a fraction of road half-width x2

// ---- global state ----
const G = {
  state: 'title',           // title | select | countdown | race | pause | results | champ
  t: 0,
  kartIdx: 0,
  trackIdx: 0,
  diffIdx: 1,
  mode: 'championship',     // championship | single
  showHelp: false,
  muted: false,
  champPoints: {},          // racerId -> points across the cup
  champRace: 0,             // index into TRACKS during a championship
  bestLaps: loadJSON('apexkart.bestLaps', {}),
  cupsWon: loadJSON('apexkart.cups', 0),
  clickRegions: [],
  hover: null,
  message: '', messageT: 0,
  feed: [],                 // race event ticker lines {text, t}
  shotFreeze: false,
};
function loadJSON(k, dflt) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : dflt; } catch (e) { return dflt; } }
function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }

// ---- race state (rebuilt per race) ----
let R = null;
function buildRoad(track) {
  const segments = [];
  const addSegment = (curve, y) => {
    const n = segments.length;
    segments.push({
      index: n, curve,
      p1: { world: { x: 0, y: lastY(segments), z: n * SEG_LEN }, camera: {}, screen: {} },
      p2: { world: { x: 0, y, z: (n + 1) * SEG_LEN }, camera: {}, screen: {} },
      sprites: [], fog: 0, clip: 0, looped: false,
      color: Math.floor(n / RUMBLE) % 2,
    });
  };
  const lastY = (segs) => (segs.length === 0 ? 0 : segs[segs.length - 1].p2.world.y);
  const addRoad = (enter, hold, leave, curve, hill) => {
    const startY = lastY(segments);
    const endY = startY + hill * SEG_LEN;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) addSegment(curve * (n / enter), lerp(startY, endY, n / total));
    for (let n = 0; n < hold; n++) addSegment(curve, lerp(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++) addSegment(curve * (1 - n / leave), lerp(startY, endY, (enter + hold + n) / total));
  };
  for (const s of track.sections) addRoad(s[0], s[1], s[2], s[3], s[4]);
  // flatten the join back to the start line
  const total = segments.length;
  const endY = segments[total - 1].p2.world.y;
  for (let n = 0; n < 40; n++) {
    const seg = segments[total - 40 + n];
    seg.p2.world.y = lerp(seg.p2.world.y, 0, (n + 1) / 40) + endY * 0;
    if (n + 1 < 40) segments[total - 39 + n].p1.world.y = seg.p2.world.y;
  }
  segments[0].p1.world.y = 0;
  decorateRoad(track, segments);
  return { segments, trackLength: total * SEG_LEN };
}

function decorateRoad(track, segments) {
  const N = segments.length;
  const put = (i, type, offset, scale = 1) => segments[((i % N) + N) % N].sprites.push({ type, offset, scale });
  for (let i = 8; i < N; i += 2) {
    const side = i % 4 === 0 ? 1 : -1;
    if (rng() < 0.82) {
      const type = track.scenery[Math.floor(rng() * track.scenery.length)];
      put(i, type, side * (1.7 + rng() * 2.6), 0.8 + rng() * 0.7);
    }
    if (rng() < 0.3) put(i + 1, track.scenery[Math.floor(rng() * track.scenery.length)], -side * (2.0 + rng() * 3.2), 0.7 + rng() * 0.6);
  }
  // grandstands + start gantry + sponsor banners over the road
  for (let i = -6; i < 26; i += 4) { put(i, 'stand', -3.7, 1.15); put(i + 2, 'stand', 3.7, 1.15); }
  put(4, 'gantry', 0, 1);
  for (let i = 150; i < N; i += 170) put(i, 'banner', 0, 1);
  for (let i = 60; i < N; i += 130) { put(i, 'stand', rng() < 0.5 ? -3.8 : 3.8, 1.0); }
  // start/finish chequer band
  for (let i = 0; i < 3; i++) segments[i].startLine = true;
}

function setupRace(trackIdx) {
  const track = TRACKS[trackIdx];
  const { segments, trackLength } = buildRoad(track);
  const me = RACERS[G.kartIdx];
  const diff = DIFFICULTIES[G.diffIdx];
  const rivals = RACERS.filter(r => r.id !== me.id).map((r, i) => ({
    racer: r, isPlayer: false,
    dist: (7 - i) * 950 + 600,                 // grid: player starts 8th, chase the pack
    offset: (i % 2 === 0 ? -0.45 : 0.45),
    laneTarget: (i % 2 === 0 ? -0.45 : 0.45),
    speed: 0, spinT: 0, boostT: 0, shieldT: 0,
    skill: 0.9 + rng() * 0.16,
    itemCd: 6 + rng() * 10,
    finished: false, finishTime: null, wobble: rng() * 10,
  }));
  // item-box rows
  const itemRows = [];
  for (let z = 90 * SEG_LEN; z < trackLength; z += 135 * SEG_LEN) {
    itemRows.push({ z, taken: [0, 0, 0], offsets: [-0.58, 0, 0.58] });
  }
  R = {
    track, trackIdx, segments, trackLength, diff,
    position: 0, playerX: 0.45, speed: 0, steerVis: 0,
    totalDist: 0, lap: 1, lapsTotal: track.laps,
    raceTime: 0, lapStart: 0, lapTimes: [], bestLap: null,
    countdown: 3.6, countBeep: 4,
    item: null, roulette: 0, shieldT: 0, starT: 0, boostT: 0,
    driftDir: 0, driftCharge: 0, spinT: 0, spinAngle: 0, offroad: false,
    rivals, itemRows, bananas: [], missiles: [], particles: [],
    skyOffset: 0, hillOffset: 0, finished: false, finishTime: null,
    results: null, wrongWay: false, lastLapMsg: '',
  };
  G.feed = [];
  return R;
}

const findSegment = (z) => R.segments[Math.floor(z / SEG_LEN) % R.segments.length];
function increase(start, inc, max) {
  let r = start + inc;
  while (r >= max) r -= max;
  while (r < 0) r += max;
  return r;
}
function standings() {
  const rows = R.rivals.map(r => ({ racer: r.racer, dist: r.dist, isPlayer: false, finished: r.finished, finishTime: r.finishTime }));
  rows.push({ racer: RACERS[G.kartIdx], dist: R.totalDist, isPlayer: true, finished: R.finished, finishTime: R.finishTime });
  rows.sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.dist - a.dist;
  });
  rows.forEach((r, i) => { r.place = i + 1; });
  return rows;
}
const playerPlace = () => standings().find(r => r.isPlayer).place;

function feed(text) { G.feed.unshift({ text, t: G.t }); G.feed = G.feed.slice(0, 4); }
function message(text, dur = 2.2) { G.message = text; G.messageT = dur; }

// ---- input ----
const keys = {};
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  audio.ensure();
  handleKey(e.code);
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
const down = (...codes) => codes.some(c => keys[c]);

function handleKey(code) {
  if (code === 'KeyM') { G.muted = audio.toggleMute(); message(G.muted ? 'SOUND OFF' : 'SOUND ON', 1.2); return; }
  if (G.state === 'title') {
    if (code === 'Enter' || code === 'Space') { audio.click(); G.state = 'select'; }
    if (code === 'KeyH') G.showHelp = !G.showHelp;
  } else if (G.state === 'select') {
    if (code === 'ArrowLeft' || code === 'KeyA') G.kartIdx = (G.kartIdx + RACERS.length - 1) % RACERS.length;
    if (code === 'ArrowRight' || code === 'KeyD') G.kartIdx = (G.kartIdx + 1) % RACERS.length;
    if (code === 'ArrowUp' || code === 'KeyW') G.trackIdx = (G.trackIdx + TRACKS.length - 1) % TRACKS.length;
    if (code === 'ArrowDown' || code === 'KeyS') G.trackIdx = (G.trackIdx + 1) % TRACKS.length;
    if (code === 'KeyF') G.diffIdx = (G.diffIdx + 1) % DIFFICULTIES.length;
    if (code === 'KeyC') G.mode = G.mode === 'championship' ? 'single' : 'championship';
    if (code === 'Enter') startFromSelect();
    if (code === 'Escape') G.state = 'title';
  } else if (G.state === 'race' || G.state === 'countdown') {
    if (code === 'KeyP' || code === 'Escape') { G.state = 'pause'; audio.setEngine(0, false, false); }
    if ((code === 'KeyE' || code === 'Enter') && G.state === 'race') useItem();
  } else if (G.state === 'pause') {
    if (code === 'KeyP' || code === 'Escape' || code === 'Enter') G.state = R.countdown > 0 ? 'countdown' : 'race';
    if (code === 'KeyQ') { audio.stopEngine(); G.state = 'title'; }
    if (code === 'KeyR') { setupRace(R.trackIdx); G.state = 'countdown'; }
  } else if (G.state === 'results' || G.state === 'champ') {
    if (code === 'Enter' || code === 'Space') advanceAfterResults();
  }
}

canvas.addEventListener('mousemove', (e) => {
  const p = canvasPos(e);
  G.hover = G.clickRegions.find(r => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) || null;
  canvas.style.cursor = G.hover ? 'pointer' : 'default';
});
canvas.addEventListener('click', (e) => {
  audio.ensure();
  const p = canvasPos(e);
  const r = G.clickRegions.find(r => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
  if (r) { audio.click(); r.action(); }
});
function canvasPos(e) {
  const rect = canvas.getBoundingClientRect();
  return { x: (e.clientX - rect.left) / rect.width * W, y: (e.clientY - rect.top) / rect.height * H };
}

function startFromSelect() {
  G.champPoints = {};
  RACERS.forEach(r => { G.champPoints[r.id] = 0; });
  G.champRace = G.mode === 'championship' ? 0 : G.trackIdx;
  setupRace(G.mode === 'championship' ? 0 : G.trackIdx);
  audio.startEngine();
  G.state = 'countdown';
}
function advanceAfterResults() {
  if (G.state === 'champ') { G.state = 'title'; return; }
  if (G.mode === 'championship' && G.champRace < TRACKS.length - 1) {
    G.champRace++;
    setupRace(G.champRace);
    audio.startEngine();
    G.state = 'countdown';
  } else if (G.mode === 'championship') {
    G.state = 'champ';
    const table = champTable();
    if (table[0].racer.id === RACERS[G.kartIdx].id) { G.cupsWon++; saveJSON('apexkart.cups', G.cupsWon); }
    audio.fanfare();
    spawnConfetti(160);
  } else {
    G.state = 'select';
  }
}
function champTable() {
  return RACERS.map(r => ({ racer: r, points: G.champPoints[r.id] || 0 }))
    .sort((a, b) => b.points - a.points);
}

// ---- items ----
function rollItem(place) {
  // trailing racers get stronger items, leaders mostly bananas and shields
  const table = place <= 2
    ? [['banana', 34], ['shield', 26], ['boost', 26], ['missile', 10], ['star', 4]]
    : place <= 5
      ? [['boost', 30], ['missile', 26], ['banana', 18], ['shield', 16], ['star', 10]]
      : [['star', 24], ['missile', 28], ['boost', 32], ['shield', 10], ['banana', 6]];
  let roll = rng() * 100;
  for (const [k, w] of table) { if ((roll -= w) <= 0) return k; }
  return 'boost';
}
function useItem() {
  if (!R || !R.item || R.roulette > 0 || R.finished) return;
  const item = R.item; R.item = null;
  if (item === 'boost') { R.boostT = Math.max(R.boostT, 1.6); audio.boost(); feed('You fired a TURBO!'); }
  if (item === 'banana') {
    R.bananas.push({ dist: R.totalDist - 500, offset: R.playerX, owner: 'you', born: G.t });
    feed('Banana dropped behind you'); audio.pickup();
  }
  if (item === 'shield') { R.shieldT = 12; audio.shieldUp(); feed('Shield up!'); }
  if (item === 'star') { R.starT = 6; R.boostT = Math.max(R.boostT, 6); audio.fanfare(); feed('STAR POWER! Invincible!'); }
  if (item === 'missile') {
    const ahead = R.rivals.filter(r => r.dist > R.totalDist + 300).sort((a, b) => a.dist - b.dist)[0];
    R.missiles.push({ dist: R.totalDist + 700, offset: R.playerX, target: ahead || null, speed: MAX_SPEED * 1.9 });
    audio.missile(); feed(ahead ? `Missile away — locked on ${ahead.racer.name}!` : 'Missile away!');
  }
}
function hitPlayer(kind) {
  if (R.starT > 0) { feed('Star power shrugged it off!'); return; }
  if (R.shieldT > 0) { R.shieldT = 0; audio.shieldUp(); feed('Shield blocked the hit!'); message('SHIELD SAVED YOU!', 1.6); return; }
  R.spinT = 1.4; R.spinAngle = 0; R.driftCharge = 0; R.driftDir = 0;
  audio.spin(); audio.crash();
  message(kind === 'banana' ? 'BANANA! YOU SPUN OUT!' : 'YOU SPUN OUT!', 1.8);
  feed(kind === 'banana' ? 'You slipped on a banana!' : 'You spun out!');
}

// ---- particles ----
function spawnParticles(x, y, n, colors, spread = 3, up = -2, life = 0.7, size = 4) {
  for (let i = 0; i < n; i++) {
    R.particles.push({
      x, y, vx: (rng() - 0.5) * spread * 60, vy: (up + rng() * 1.6) * 60,
      life: life * (0.6 + rng() * 0.8), maxLife: life,
      color: colors[Math.floor(rng() * colors.length)], size: size * (0.6 + rng()),
      grav: 320,
    });
  }
}
function spawnConfetti(n) {
  if (!R) setupRace(0);
  const colors = ['#e8342e', '#ffd23f', '#1e7fe0', '#57c914', '#ff7ad9', '#19d3da'];
  for (let i = 0; i < n; i++) {
    R.particles.push({
      x: rng() * W, y: -20 - rng() * 260, vx: (rng() - 0.5) * 90, vy: 60 + rng() * 130,
      life: 3.5 + rng() * 2, maxLife: 5, color: colors[i % colors.length],
      size: 5 + rng() * 6, grav: 26, confetti: true, rot: rng() * 6.28,
    });
  }
}
function updateParticles(dt) {
  if (!R) return;
  for (const p of R.particles) {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.grav * dt;
    if (p.confetti) { p.x += Math.sin(G.t * 3 + p.rot) * 40 * dt; p.rot += dt * 4; }
  }
  R.particles = R.particles.filter(p => p.life > 0 && p.y < H + 40);
}

// ---- race simulation ----
function updateRace(dt) {
  const me = RACERS[G.kartIdx];
  const speedPct = R.speed / MAX_SPEED;
  const playerSegment = findSegment(R.position + PLAYER_Z);
  const startPosition = R.position;

  // steering + drift
  const steerLeft = down('ArrowLeft', 'KeyA'), steerRight = down('ArrowRight', 'KeyD');
  const throttle = down('ArrowUp', 'KeyW'), brake = down('ArrowDown', 'KeyS');
  const wantDrift = down('Space', 'ShiftLeft', 'ShiftRight');
  let steer = (steerRight ? 1 : 0) - (steerLeft ? 1 : 0);
  if (R.spinT > 0) { steer = 0; R.spinAngle += dt * 11; }
  const handling = 0.75 + me.stats.handling * 0.055;
  let dx = dt * 1.72 * handling * Math.min(1, speedPct * 1.6 + 0.12);

  if (wantDrift && steer !== 0 && speedPct > 0.38 && R.spinT <= 0) {
    if (R.driftDir === 0) R.driftDir = steer;
    if (R.driftDir === steer) R.driftCharge = Math.min(2.4, R.driftCharge + dt * (0.7 + me.stats.drift * 0.07));
  } else if (R.driftDir !== 0 && !wantDrift) {
    if (R.driftCharge > 0.55) {
      R.boostT = Math.max(R.boostT, 0.55 + R.driftCharge * 0.75);
      audio.boost(); feed(R.driftCharge > 1.7 ? 'ULTRA drift boost!' : 'Drift boost!');
      spawnParticles(W / 2, H - 120, 26, ['#19d3da', '#ffd23f', '#ff7ad9'], 5, -1, 0.6, 5);
    }
    R.driftDir = 0; R.driftCharge = 0;
  }
  const drifting = R.driftDir !== 0 && wantDrift;
  if (drifting) dx *= 1.55;
  R.playerX += dx * steer;
  R.steerVis = lerp(R.steerVis, drifting ? R.driftDir * 1.6 : steer, Math.min(1, dt * 9));
  // centrifugal push out of corners
  R.playerX -= dx * speedPct * playerSegment.curve * CENTRIFUGAL * (drifting ? 0.35 : 1);
  R.playerX = clamp(R.playerX, -2.3, 2.3);
  R.offroad = Math.abs(R.playerX) > 1.02;

  // speed
  const topSpeed = MAX_SPEED * (0.9 + me.stats.speed * 0.016) * (R.boostT > 0 || R.starT > 0 ? 1.34 : 1);
  const accel = MAX_SPEED * (0.16 + me.stats.accel * 0.016);
  if (R.spinT > 0) R.speed = Math.max(0, R.speed - MAX_SPEED * 1.15 * dt);
  else if (throttle || R.boostT > 0) R.speed += accel * (R.boostT > 0 ? 1.9 : 1) * dt;
  else R.speed -= MAX_SPEED * 0.14 * dt;
  if (brake) R.speed -= MAX_SPEED * 0.85 * dt;
  // grass drag only bites above the off-road limit, so throttle can always
  // pull you back onto the road instead of grinding to a halt
  if (R.offroad && R.starT <= 0 && R.speed > OFFROAD_LIMIT) R.speed -= MAX_SPEED * 0.55 * dt;
  R.speed = clamp(R.speed, 0, Math.max(topSpeed, R.speed - MAX_SPEED * 0.5 * dt));
  if (R.offroad && speedPct > 0.25) {
    R.speed = Math.max(R.speed, Math.min(R.speed, OFFROAD_LIMIT + (R.speed - OFFROAD_LIMIT) * Math.exp(-dt * 2.2)));
    if (rng() < 0.65) spawnParticles(W / 2 + (rng() - 0.5) * 190, H - 92, 2, ['#c9a86a', '#a8843f', '#e8d5a8'], 2.4, -2.4, 0.55, 5);
  }
  if (drifting && speedPct > 0.35) {
    const cols = R.driftCharge > 1.7 ? ['#ff7ad9', '#ff2e88'] : R.driftCharge > 0.9 ? ['#ffd23f', '#ff9f1c'] : ['#19d3da', '#bffcff'];
    spawnParticles(W / 2 - R.driftDir * 120, H - 86, 3, cols, 2, -1.4, 0.4, 4);
  }
  if (R.boostT > 0) spawnParticles(W / 2 + (rng() - 0.5) * 90, H - 108, 3, ['#ff9f1c', '#ffd23f', '#e8342e'], 1.2, 2.2, 0.32, 7);

  // move along the track, count laps
  R.position = increase(R.position, dt * R.speed, R.trackLength);
  R.totalDist += dt * R.speed;
  if (R.position < startPosition && R.speed > 0) {
    const lapTime = R.raceTime - R.lapStart;
    R.lapTimes.push(lapTime);
    if (!R.bestLap || lapTime < R.bestLap) R.bestLap = lapTime;
    R.lapStart = R.raceTime;
    if (R.lap >= R.lapsTotal && !R.finished) finishRace();
    else {
      R.lap++;
      audio.lap();
      message(R.lap === R.lapsTotal ? 'FINAL LAP!' : `LAP ${R.lap}`, 2.0);
      feed(`Lap ${R.lap - 1}: ${fmtTime(lapTime)}`);
    }
  }
  R.skyOffset = increase(R.skyOffset, 0.0016 * playerSegment.curve * (R.position - startPosition) / SEG_LEN, 1);
  R.hillOffset = increase(R.hillOffset, 0.004 * playerSegment.curve * (R.position - startPosition) / SEG_LEN, 1);

  updateRivals(dt);
  updateItems(dt);
  updateCollisions(dt);

  for (const k of ['boostT', 'shieldT', 'starT', 'spinT', 'roulette']) R[k] = Math.max(0, R[k] - dt);
  if (R.roulette > 0 && R.roulette - dt <= 0 && !R.item) { /* item set when roulette ends below */ }
  if (R.rouletteWas > 0 && R.roulette === 0 && !R.item) {
    R.item = rollItem(playerPlace());
    audio.pickup();
    feed(`Got ${ITEMS[R.item].name}! Press E`);
  }
  R.rouletteWas = R.roulette;
  R.raceTime += dt;
  audio.setEngine(clamp(R.speed / MAX_SPEED, 0, 1.3), drifting, R.boostT > 0);
}

function updateRivals(dt) {
  const diff = R.diff;
  for (const r of R.rivals) {
    if (r.finished) { r.speed = Math.max(0, r.speed - MAX_SPEED * 0.2 * dt); r.dist += r.speed * dt; continue; }
    const seg = findSegment(r.dist % R.trackLength);
    let target = MAX_SPEED * diff.aiSpeed * r.skill * (0.9 + r.racer.stats.speed * 0.016);
    target *= 1 - Math.min(0.34, Math.abs(seg.curve) * 0.045 * (1.15 - diff.aiSkill));
    // rubber-banding keeps the pack honest but beatable
    const gap = r.dist - R.totalDist;
    if (gap > 9000) target *= 0.93;
    else if (gap < -9000) target *= 1.06;
    else if (gap < -2600) target *= 1.03;
    if (r.boostT > 0) { target *= 1.3; r.boostT -= dt; }
    if (r.spinT > 0) { target = 0; r.spinT -= dt; }
    r.speed += clamp(target - r.speed, -MAX_SPEED * 1.4 * dt, MAX_SPEED * 0.34 * dt);
    r.dist += r.speed * dt;
    // wander between lanes, dodge bananas when skilled
    r.wobble += dt;
    if (rng() < dt * 0.14) r.laneTarget = clamp((rng() * 2 - 1) * 0.72, -0.8, 0.8);
    for (const b of R.bananas) {
      const ahead = b.dist - r.dist;
      if (ahead > 0 && ahead < 1600 && Math.abs(b.offset - r.offset) < 0.4 && rng() < diff.aiSkill) {
        r.laneTarget = clamp(b.offset + (b.offset > 0 ? -0.75 : 0.75), -0.85, 0.85);
      }
    }
    r.offset = lerp(r.offset, r.laneTarget + Math.sin(r.wobble * 0.7) * 0.05, Math.min(1, dt * 0.9));
    // AI item use
    r.itemCd -= dt;
    if (r.itemCd <= 0) {
      r.itemCd = 14 + rng() * 18;
      const roll = rng();
      if (roll < 0.42) { r.boostT = 1.4; if (Math.abs(gap) < 6000) feed(`${r.racer.name} fired a turbo!`); }
      else if (roll < 0.66) {
        R.bananas.push({ dist: r.dist - 500, offset: r.offset, owner: r.racer.name, born: G.t });
        if (gap > 0 && gap < 7000) feed(`${r.racer.name} dropped a banana!`);
      } else if (roll < 0.88) { r.shieldT = 10; }
      else if (gap < 0 && gap > -8000 && R.spinT <= 0) {
        feed(`${r.racer.name} launched a missile at you!`);
        setTimeout(() => { if (G.state === 'race' && R && !R.finished) hitPlayer('missile'); }, 1400);
      }
    }
    if (r.shieldT > 0) r.shieldT -= dt;
    if (r.dist >= R.lapsTotal * R.trackLength && !r.finished) {
      r.finished = true; r.finishTime = R.raceTime;
      feed(`${r.racer.name} finished!`);
    }
  }
}

function updateItems(dt) {
  // item boxes: respawn + pickup
  const pz = R.totalDist;
  for (const row of R.itemRows) {
    for (let lapBase = 0; lapBase <= R.lap; lapBase++) {
      const rowDist = row.z + lapBase * R.trackLength;
      for (let i = 0; i < 3; i++) {
        if (row.taken[i] > 0) row.taken[i] = Math.max(0, row.taken[i] - dt);
        if (row.taken[i] === 0 && Math.abs(rowDist - pz) < SEG_LEN * 1.15 &&
            Math.abs(R.playerX - row.offsets[i]) < 0.42 && !R.item && R.roulette <= 0 && !R.finished) {
          row.taken[i] = 9;
          R.roulette = 0.85; R.rouletteWas = 0.85;
          audio.pickup();
        }
      }
    }
  }
  // bananas
  for (const b of R.bananas) {
    if (b.dead) continue;
    if (Math.abs(b.dist - pz) < SEG_LEN * 0.8 && Math.abs(b.offset - R.playerX) < 0.34 && R.speed > MAX_SPEED * 0.12) {
      b.dead = true; hitPlayer('banana');
    }
    for (const r of R.rivals) {
      if (!b.dead && Math.abs(b.dist - r.dist) < SEG_LEN * 0.8 && Math.abs(b.offset - r.offset) < 0.34 && r.spinT <= 0) {
        b.dead = true;
        if (r.shieldT > 0) { r.shieldT = 0; feed(`${r.racer.name}'s shield ate a banana`); }
        else { r.spinT = 2.2; feed(`${r.racer.name} slipped on a banana!`); }
      }
    }
  }
  R.bananas = R.bananas.filter(b => !b.dead && b.dist > pz - R.trackLength * 0.6);
  // missiles
  for (const m of R.missiles) {
    m.dist += m.speed * dt;
    if (m.target) {
      m.offset = lerp(m.offset, m.target.offset, Math.min(1, dt * 3.2));
      if (m.dist >= m.target.dist - 200) {
        m.dead = true;
        if (m.target.shieldT > 0) { m.target.shieldT = 0; feed(`${m.target.racer.name}'s shield blocked your missile!`); }
        else { m.target.spinT = 2.6; feed(`Direct hit on ${m.target.racer.name}!`); message('DIRECT HIT!', 1.6); audio.crash(); }
      }
    }
    if (m.dist > pz + R.trackLength * 0.5) m.dead = true;
  }
  R.missiles = R.missiles.filter(m => !m.dead);
}

function updateCollisions(dt) {
  // bump rivals: shove sideways, scrub speed (star power bulldozes through)
  for (const r of R.rivals) {
    const dz = r.dist - R.totalDist;
    if (Math.abs(dz) < SEG_LEN * 1.5 && overlap(R.playerX, KART_W, r.offset, KART_W, 0.85)) {
      if (R.starT > 0 && r.spinT <= 0) {
        r.spinT = 2.4; feed(`You flattened ${r.racer.name}!`); audio.crash(); continue;
      }
      const push = R.playerX < r.offset ? -1 : 1;
      R.playerX += push * dt * 2.6;
      r.offset -= push * dt * 1.4;
      if (dz > 0 && R.speed > r.speed) R.speed = Math.max(r.speed * 0.94, R.speed - MAX_SPEED * 0.5 * dt);
      if (rng() < 0.4) spawnParticles(W / 2 + push * 130, H - 130, 4, ['#ffd23f', '#ffffff'], 3, -2, 0.35, 4);
    }
  }
  // scenery collision when deep offroad
  const seg = findSegment(R.position + PLAYER_Z);
  for (const s of seg.sprites) {
    if (s.type === 'gantry' || s.type === 'banner') continue;
    if (!s.hit && overlap(R.playerX, KART_W, s.offset, 0.5, 0.7) && R.speed > MAX_SPEED * 0.1) {
      s.hit = true;
      R.speed = Math.min(R.speed, MAX_SPEED * 0.34);
      R.playerX += (R.playerX < s.offset ? -1 : 1) * dt * 3.2;
      if (rng() < 0.5) { audio.crash(); spawnParticles(W / 2, H - 140, 6, ['#ffffff', '#ffd23f'], 4, -3, 0.4, 4); }
    }
  }
}

function finishRace() {
  R.finished = true;
  R.finishTime = R.raceTime;
  // project unfinished rivals' times so the table is complete
  for (const r of R.rivals) {
    if (!r.finished) {
      const remaining = R.lapsTotal * R.trackLength - r.dist;
      r.finishTime = R.raceTime + remaining / Math.max(1, r.speed || MAX_SPEED * 0.7);
      r.projected = true;
    }
  }
  R.results = standings();
  for (const row of R.results) {
    row.points = POINTS[row.place - 1] || 0;
    if (G.mode === 'championship') G.champPoints[row.racer.id] = (G.champPoints[row.racer.id] || 0) + row.points;
  }
  const place = R.results.find(r => r.isPlayer).place;
  const prevBest = G.bestLaps[R.track.id];
  if (R.bestLap && (!prevBest || R.bestLap < prevBest)) { G.bestLaps[R.track.id] = R.bestLap; saveJSON('apexkart.bestLaps', G.bestLaps); }
  audio.stopEngine();
  audio.fanfare();
  spawnConfetti(place <= 3 ? 170 : 60);
  message(place === 1 ? 'VICTORY!' : `FINISHED ${ORDINALS[place - 1]}`, 3);
  setTimeout(() => { if (R && R.finished) G.state = 'results'; }, 2600);
}

// ============================== RENDERING ==============================
const FONT = '"Arial Black", "Trebuchet MS", Verdana, sans-serif';
function text(str, x, y, size, color = '#fff', align = 'center', weight = 900) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function outlinedText(str, x, y, size, fill, stroke = '#14213d', lw = 8, align = 'center') {
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke; ctx.lineWidth = lw;
  ctx.strokeText(str, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(str, x, y);
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function panel(x, y, w, h, fill = 'rgba(10,16,38,0.72)', stroke = 'rgba(255,255,255,0.25)') {
  roundRect(x, y, w, h, 14);
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke();
}
function checker(x, y, w, h, cols = 16, rows = 2) {
  const cw = w / cols, ch = h / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    ctx.fillStyle = (i + j) % 2 ? '#14161c' : '#f7f7f2';
    ctx.fillRect(x + i * cw, y + j * ch, cw + 1, ch + 1);
  }
}
function button(x, y, w, h, label, action, opts = {}) {
  const hovered = G.hover && G.hover.x === x && G.hover.y === y;
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, hovered ? (opts.hi || '#ff6b5e') : (opts.top || '#e8342e'));
  grad.addColorStop(1, opts.bottom || '#a31612');
  roundRect(x, y, w, h, h / 2.6);
  ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3; ctx.stroke();
  outlinedText(label, x + w / 2, y + h / 2 + 1, opts.size || 26, '#fff', 'rgba(60,0,0,0.55)', 5);
  G.clickRegions.push({ x, y, w, h, action });
}

// ---- scenery sprites (drawn, no image assets) ----
function drawScenery(type, x, y, w, theme) {
  const h = w; // sprites are roughly square; y is the ground line
  ctx.save();
  ctx.translate(x, y);
  if (type === 'palm') {
    ctx.strokeStyle = '#8a5a33'; ctx.lineWidth = w * 0.07; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(w * 0.08, -h * 0.55, w * 0.2, -h * 0.92); ctx.stroke();
    ctx.strokeStyle = '#2e9e4f'; ctx.lineWidth = w * 0.055;
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.08 + i * 0.15);
      ctx.beginPath(); ctx.moveTo(w * 0.2, -h * 0.92);
      ctx.quadraticCurveTo(w * 0.2 + Math.cos(a) * w * 0.34, -h * 0.92 - Math.sin(a) * h * 0.3,
        w * 0.2 + Math.cos(a) * w * 0.52, -h * 0.92 - Math.sin(a) * h * 0.3 + h * 0.22);
      ctx.stroke();
    }
    ctx.fillStyle = '#6e4525';
    ctx.beginPath(); ctx.arc(w * 0.16, -h * 0.88, w * 0.05, 0, 7); ctx.arc(w * 0.25, -h * 0.86, w * 0.045, 0, 7); ctx.fill();
  } else if (type === 'cactus') {
    ctx.fillStyle = '#2e7d4f';
    const bw = w * 0.16;
    roundRect(-bw / 2, -h * 0.95, bw, h * 0.95, bw / 2); ctx.fill();
    roundRect(-w * 0.34, -h * 0.72, w * 0.13, h * 0.34, w * 0.06); ctx.fill();
    roundRect(-w * 0.34, -h * 0.72, w * 0.26, w * 0.13, w * 0.06); ctx.fill();
    roundRect(w * 0.2, -h * 0.6, w * 0.13, h * 0.3, w * 0.06); ctx.fill();
    roundRect(w * 0.08, -h * 0.42, w * 0.25, w * 0.13, w * 0.06); ctx.fill();
    ctx.fillStyle = '#ff5d73';
    ctx.beginPath(); ctx.arc(0, -h * 0.97, w * 0.055, 0, 7); ctx.fill();
  } else if (type === 'rock' || type === 'mesa') {
    ctx.fillStyle = theme.night ? '#2a3468' : '#a85f3d';
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, 0); ctx.lineTo(-w * 0.34, -h * (type === 'mesa' ? 0.72 : 0.5));
    ctx.lineTo(w * 0.3, -h * (type === 'mesa' ? 0.78 : 0.58)); ctx.lineTo(w * 0.5, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath(); ctx.moveTo(-w * 0.34, -h * 0.5); ctx.lineTo(w * 0.05, -h * 0.58); ctx.lineTo(-w * 0.05, 0); ctx.lineTo(-w * 0.5, 0); ctx.closePath(); ctx.fill();
    if (type === 'mesa') { ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(-w * 0.36, -h * 0.46, w * 0.72, h * 0.07); }
  } else if (type === 'umbrella') {
    ctx.strokeStyle = '#f7f7f2'; ctx.lineWidth = w * 0.035;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w * 0.06, -h * 0.72); ctx.stroke();
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#f7f7f2' : '#e8342e';
      ctx.beginPath(); ctx.moveTo(w * 0.06, -h * 0.78);
      ctx.arc(w * 0.06, -h * 0.72, w * 0.46, Math.PI + i * Math.PI / 6, Math.PI + (i + 1) * Math.PI / 6);
      ctx.closePath(); ctx.fill();
    }
  } else if (type === 'sign') {
    ctx.fillStyle = '#5b4632'; ctx.fillRect(-w * 0.035, -h * 0.62, w * 0.07, h * 0.62);
    ctx.fillStyle = theme.night ? '#19d3da' : '#ffd23f';
    roundRect(-w * 0.42, -h * 0.98, w * 0.84, h * 0.4, w * 0.06); ctx.fill();
    ctx.strokeStyle = '#14213d'; ctx.lineWidth = Math.max(1, w * 0.025); ctx.stroke();
    ctx.fillStyle = '#14213d';
    ctx.beginPath();
    ctx.moveTo(-w * 0.24, -h * 0.78); ctx.lineTo(w * 0.1, -h * 0.78); ctx.lineTo(w * 0.1, -h * 0.88);
    ctx.lineTo(w * 0.3, -h * 0.72); ctx.lineTo(w * 0.1, -h * 0.56); ctx.lineTo(w * 0.1, -h * 0.66);
    ctx.lineTo(-w * 0.24, -h * 0.66); ctx.closePath(); ctx.fill();
  } else if (type === 'lamp') {
    ctx.strokeStyle = '#39406e'; ctx.lineWidth = w * 0.045;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -h * 0.95); ctx.lineTo(w * 0.3, -h * 0.95); ctx.stroke();
    const glow = ctx.createRadialGradient(w * 0.34, -h * 0.92, 0, w * 0.34, -h * 0.92, w * 0.42);
    glow.addColorStop(0, 'rgba(255,240,180,0.85)'); glow.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(w * 0.34, -h * 0.92, w * 0.42, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff3b0'; ctx.beginPath(); ctx.arc(w * 0.34, -h * 0.92, w * 0.06, 0, 7); ctx.fill();
  } else if (type === 'billboard') {
    ctx.fillStyle = '#232a52'; ctx.fillRect(-w * 0.05, -h * 0.55, w * 0.1, h * 0.55);
    const cols = ['#ff2e88', '#19d3da', '#ffd23f', '#8b3fd9'];
    const c = cols[Math.floor(Math.abs(x)) % cols.length];
    roundRect(-w * 0.52, -h * 1.02, w * 1.04, h * 0.52, w * 0.05);
    ctx.fillStyle = '#101736'; ctx.fill();
    ctx.strokeStyle = c; ctx.lineWidth = Math.max(1.5, w * 0.03); ctx.stroke();
    text('APEX', 0, -h * 0.85, Math.max(6, w * 0.24), c);
    text('KART GP', 0, -h * 0.64, Math.max(5, w * 0.15), '#ffffff');
  } else if (type === 'stand') {
    // grandstand: tiered crowd under a striped roof
    const sw = w * 1.5, sh = h * 0.95;
    ctx.fillStyle = theme.night ? '#1c2450' : '#dfe6f2';
    ctx.fillRect(-sw / 2, -sh * 0.72, sw, sh * 0.72);
    const crowd = ['#e8342e', '#ffd23f', '#1e7fe0', '#f7f7f2', '#57c914', '#ff7ad9', '#ff9f1c'];
    for (let row = 0; row < 5; row++) {
      for (let i = 0; i < 16; i++) {
        ctx.fillStyle = crowd[(i * 7 + row * 3 + Math.floor(Math.abs(x))) % crowd.length];
        ctx.beginPath();
        ctx.arc(-sw / 2 + (i + 0.5) * sw / 16, -sh * 0.66 + row * sh * 0.13, Math.max(1, w * 0.028), 0, 7);
        ctx.fill();
      }
    }
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? '#f7f7f2' : (theme.night ? '#ff2e88' : '#e8342e');
      ctx.beginPath();
      ctx.moveTo(-sw / 2 - w * 0.08 + i * (sw + w * 0.16) / 8, -sh * 0.72);
      ctx.lineTo(-sw / 2 - w * 0.08 + (i + 1) * (sw + w * 0.16) / 8, -sh * 0.72);
      ctx.lineTo(-sw / 2 + (i + 1) * sw / 8, -sh * 1.02);
      ctx.lineTo(-sw / 2 + i * sw / 8, -sh * 1.02);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(20,33,61,0.85)';
    ctx.fillRect(-sw / 2, -sh * 0.16, sw, sh * 0.16);
    text('APEX KART GP', 0, -sh * 0.075, Math.max(6, w * 0.13), '#ffd23f');
  }
  ctx.restore();
}

// ---- the kart (rear three-quarter view, drawn from shapes) ----
function drawKart(x, y, w, racer, opts = {}) {
  const h = w * 0.72;
  const lean = opts.lean || 0;
  const bounce = opts.bounce || 0;
  ctx.save();
  ctx.translate(x, y + bounce);
  ctx.rotate(lean * 0.06 + (opts.spin || 0));
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath(); ctx.ellipse(0, h * 0.02, w * 0.52, h * 0.1, 0, 0, 7); ctx.fill();
  const wheel = (wx, wy, ww, wh) => {
    ctx.fillStyle = '#15171d';
    roundRect(wx - ww / 2, wy - wh, ww, wh, ww * 0.32); ctx.fill();
    ctx.fillStyle = '#3a3f4d';
    roundRect(wx - ww * 0.3, wy - wh * 0.92, ww * 0.6, wh * 0.84, ww * 0.2); ctx.fill();
    ctx.fillStyle = racer.accent;
    ctx.beginPath(); ctx.arc(wx, wy - wh * 0.5, ww * 0.17, 0, 7); ctx.fill();
  };
  // exhaust flames
  if (opts.flame) {
    for (const fx of [-w * 0.16, w * 0.16]) {
      const fl = h * (0.34 + 0.22 * Math.sin(G.t * 40 + fx));
      const g = ctx.createLinearGradient(0, -h * 0.18, 0, -h * 0.18 + fl);
      g.addColorStop(0, '#fff3b0'); g.addColorStop(0.4, '#ff9f1c'); g.addColorStop(1, 'rgba(232,52,46,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(fx - w * 0.055, -h * 0.2); ctx.lineTo(fx + w * 0.055, -h * 0.2); ctx.lineTo(fx, -h * 0.2 + fl);
      ctx.closePath(); ctx.fill();
    }
  }
  wheel(-w * 0.42, 0, w * 0.21, h * 0.52);
  wheel(w * 0.42, 0, w * 0.21, h * 0.52);
  wheel(-w * 0.3, -h * 0.34, w * 0.13, h * 0.3);
  wheel(w * 0.3, -h * 0.34, w * 0.13, h * 0.3);
  // rear body + engine block
  const bodyGrad = ctx.createLinearGradient(0, -h * 0.72, 0, -h * 0.1);
  bodyGrad.addColorStop(0, racer.color); bodyGrad.addColorStop(1, racer.dark);
  ctx.fillStyle = bodyGrad;
  roundRect(-w * 0.4, -h * 0.58, w * 0.8, h * 0.46, w * 0.09); ctx.fill();
  ctx.fillStyle = racer.dark;
  roundRect(-w * 0.2, -h * 0.5, w * 0.4, h * 0.3, w * 0.05); ctx.fill();
  // number plate
  ctx.fillStyle = '#f7f7f2';
  roundRect(-w * 0.13, -h * 0.47, w * 0.26, h * 0.24, w * 0.03); ctx.fill();
  text(String(opts.number || ''), 0, -h * 0.345, Math.max(7, w * 0.17), '#14213d');
  // side pods + stripe
  ctx.fillStyle = racer.accent;
  roundRect(-w * 0.4, -h * 0.3, w * 0.8, h * 0.07, w * 0.03); ctx.fill();
  // exhausts
  ctx.fillStyle = '#c8d2e8';
  for (const fx of [-w * 0.16, w * 0.16]) {
    ctx.beginPath(); ctx.ellipse(fx, -h * 0.17, w * 0.045, h * 0.045, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#39406e';
    ctx.beginPath(); ctx.ellipse(fx, -h * 0.17, w * 0.028, h * 0.028, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#c8d2e8';
  }
  // spoiler (low, behind the seat so it never crosses the helmet)
  ctx.fillStyle = racer.dark;
  ctx.fillRect(-w * 0.3, -h * 0.72, w * 0.06, h * 0.2);
  ctx.fillRect(w * 0.24, -h * 0.72, w * 0.06, h * 0.2);
  const spGrad = ctx.createLinearGradient(0, -h * 0.86, 0, -h * 0.7);
  spGrad.addColorStop(0, racer.color); spGrad.addColorStop(1, racer.dark);
  ctx.fillStyle = spGrad;
  roundRect(-w * 0.47, -h * 0.86, w * 0.94, h * 0.16, w * 0.04); ctx.fill();
  ctx.fillStyle = racer.accent;
  ctx.fillRect(-w * 0.47, -h * 0.76, w * 0.94, h * 0.032);
  if (w > 150) text(racer.name, 0, -h * 0.8, Math.max(6, w * 0.085), '#ffffff');
  // driver: suit, arms to the wheel, helmet with stripe + visor
  ctx.fillStyle = racer.suit;
  roundRect(-w * 0.19, -h * 0.94, w * 0.38, h * 0.42, w * 0.12); ctx.fill();
  ctx.strokeStyle = racer.suit; ctx.lineCap = 'round'; ctx.lineWidth = w * 0.085;
  ctx.beginPath(); ctx.moveTo(-w * 0.17, -h * 0.86); ctx.quadraticCurveTo(-w * 0.34, -h * 0.78, -w * 0.27, -h * 0.62); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(w * 0.17, -h * 0.86); ctx.quadraticCurveTo(w * 0.34, -h * 0.78, w * 0.27, -h * 0.62); ctx.stroke();
  ctx.fillStyle = racer.accent;
  ctx.beginPath(); ctx.arc(-w * 0.27, -h * 0.62, w * 0.05, 0, 7); ctx.arc(w * 0.27, -h * 0.62, w * 0.05, 0, 7); ctx.fill();
  // seat back
  ctx.fillStyle = '#20242f';
  roundRect(-w * 0.13, -h * 0.68, w * 0.26, h * 0.15, w * 0.05); ctx.fill();
  // helmet
  const hy = -h * 1.13, hr = w * 0.185;
  const helmGrad = ctx.createRadialGradient(-hr * 0.4, hy - hr * 0.4, hr * 0.2, 0, hy, hr * 1.25);
  helmGrad.addColorStop(0, '#ffffff'); helmGrad.addColorStop(0.25, racer.helmet); helmGrad.addColorStop(1, racer.dark);
  ctx.fillStyle = helmGrad;
  ctx.beginPath(); ctx.arc(0, hy, hr, 0, 7); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.arc(0, hy, hr, 0, 7); ctx.clip();
  ctx.fillStyle = racer.accent;
  ctx.fillRect(-hr * 0.24, hy - hr, hr * 0.48, hr * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.ellipse(-hr * 0.45, hy - hr * 0.5, hr * 0.34, hr * 0.18, -0.6, 0, 7); ctx.fill();
  ctx.restore();
  if (opts.star) {
    ctx.strokeStyle = `hsl(${(G.t * 240) % 360}, 95%, 65%)`;
    ctx.lineWidth = Math.max(2, w * 0.03);
    ctx.beginPath(); ctx.ellipse(0, -h * 0.62, w * 0.58, h * 0.78, 0, 0, 7); ctx.stroke();
  }
  if (opts.shield) {
    ctx.fillStyle = 'rgba(25,211,218,0.16)';
    ctx.strokeStyle = 'rgba(25,211,218,0.8)';
    ctx.lineWidth = Math.max(2, w * 0.022);
    ctx.beginPath(); ctx.ellipse(0, -h * 0.62, w * 0.6, h * 0.82, 0, 0, 7); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.ellipse(0, -h * 0.62, w * 0.52, h * 0.72, 0, Math.PI * 1.15, Math.PI * 1.55); ctx.stroke();
  }
  ctx.restore();
}

// ---- sky + backdrop ----
function drawSky(theme, skyOffset, hillOffset) {
  const grad = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  grad.addColorStop(0, theme.skyTop); grad.addColorStop(0.55, theme.skyMid); grad.addColorStop(1, theme.skyBot);
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  if (theme.night) {
    for (let i = 0; i < 130; i++) {
      const sx = ((i * 173.3) % W + W - skyOffset * W * 0.4) % W;
      const sy = (i * 97.7) % (H * 0.42);
      ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.6 * Math.abs(Math.sin(i * 3.7 + G.t * 0.8))})`;
      ctx.fillRect(sx, sy, i % 7 === 0 ? 3 : 2, i % 7 === 0 ? 3 : 2);
    }
  }
  // sun / moon
  const sunX = theme.sunX * W - skyOffset * W * 0.25, sunY = theme.sunY * H;
  const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, 190);
  glow.addColorStop(0, theme.night ? 'rgba(244,241,222,0.5)' : 'rgba(255,243,160,0.75)');
  glow.addColorStop(1, 'rgba(255,243,160,0)');
  ctx.fillStyle = glow; ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
  ctx.fillStyle = theme.sun;
  ctx.beginPath(); ctx.arc(sunX, sunY, theme.night ? 34 : 46, 0, 7); ctx.fill();
  if (theme.night) {
    ctx.fillStyle = 'rgba(180,175,160,0.55)';
    ctx.beginPath(); ctx.arc(sunX - 12, sunY - 6, 7, 0, 7); ctx.arc(sunX + 10, sunY + 12, 5, 0, 7); ctx.arc(sunX + 14, sunY - 14, 4, 0, 7); ctx.fill();
  }
  if (!theme.night) {
    // clouds
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    for (let i = 0; i < 7; i++) {
      const cx = (((i * 331 + 90) - skyOffset * W * 0.7 - G.t * 4) % (W + 320) + W + 320) % (W + 320) - 160;
      const cy = 46 + (i * 53) % 150, s = 0.7 + (i % 3) * 0.35;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 62 * s, 20 * s, 0, 0, 7);
      ctx.ellipse(cx - 38 * s, cy + 6 * s, 40 * s, 15 * s, 0, 0, 7);
      ctx.ellipse(cx + 42 * s, cy + 5 * s, 44 * s, 16 * s, 0, 0, 7);
      ctx.fill();
    }
  }
  // far mountains / skyline, then nearer hills (parallax)
  drawRidge(theme.far, H * 0.52, 120, hillOffset * 0.5, 7, theme.night);
  drawRidge(theme.mid, H * 0.58, 82, hillOffset, 11, theme.night);
  ctx.fillStyle = theme.near;
  ctx.fillRect(0, H * 0.585, W, H * 0.05);
}
function drawRidge(color, baseY, amp, offset, seed, city) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, baseY + 60);
  const step = 64;
  for (let x = -step; x <= W + step; x += step) {
    const i = Math.floor((x + offset * W * 2) / step);
    const hgt = amp * (0.35 + 0.65 * Math.abs(Math.sin(i * 2.39 + seed) * Math.cos(i * 0.83 + seed)));
    if (city) {
      const bx = x - ((offset * W * 2) % step);
      ctx.lineTo(bx, baseY - hgt); ctx.lineTo(bx + step * 0.82, baseY - hgt); ctx.lineTo(bx + step * 0.82, baseY + 60);
    } else {
      ctx.lineTo(x - ((offset * W * 2) % step), baseY - hgt);
    }
  }
  ctx.lineTo(W, baseY + 60); ctx.closePath(); ctx.fill();
  if (city) {
    ctx.fillStyle = 'rgba(255,220,130,0.85)';
    for (let i = 0; i < 90; i++) {
      const wx = ((i * 137.5 - offset * W * 2) % W + W) % W;
      const wy = baseY - 14 - ((i * 61.3) % (amp * 0.75));
      if ((i * 7) % 5 !== 0) ctx.fillRect(wx, wy, 4, 6);
    }
  }
}

// ---- road rendering ----
function project(p, cameraX, cameraY, cameraZ) {
  p.camera.x = (p.world.x || 0) - cameraX;
  p.camera.y = (p.world.y || 0) - cameraY;
  p.camera.z = (p.world.z || 0) - cameraZ;
  p.screen.scale = CAM_DEPTH / Math.max(1, p.camera.z);
  p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
  p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}
function polygon(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}
function renderSegment(seg, theme) {
  const p1 = seg.p1.screen, p2 = seg.p2.screen;
  const c = seg.color;
  ctx.fillStyle = c ? theme.grassB : theme.grassA;
  ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  const r1 = p1.w / 7.5, r2 = p2.w / 7.5;
  const l1 = p1.w / 34, l2 = p2.w / 34;
  polygon(p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, c ? theme.rumbleB : theme.rumbleA);
  polygon(p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, c ? theme.rumbleB : theme.rumbleA);
  polygon(p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, c ? theme.roadB : theme.roadA);
  if (seg.startLine) {
    const cols = 12;
    for (let i = 0; i < cols; i++) {
      const fx1 = -1 + (2 * i) / cols, fx2 = -1 + (2 * (i + 1)) / cols;
      polygon(p1.x + p1.w * fx1, p1.y, p1.x + p1.w * fx2, p1.y, p2.x + p2.w * fx2, p2.y, p2.x + p2.w * fx1, p2.y,
        (i + seg.index) % 2 ? '#14161c' : '#f7f7f2');
    }
  } else if (c === 0) {
    for (let lane = 1; lane < LANES; lane++) {
      const lx1 = p1.x - p1.w + (2 * p1.w * lane) / LANES;
      const lx2 = p2.x - p2.w + (2 * p2.w * lane) / LANES;
      polygon(lx1 - l1 / 2, p1.y, lx1 + l1 / 2, p1.y, lx2 + l2 / 2, p2.y, lx2 - l2 / 2, p2.y, theme.lane);
    }
  }
  if (seg.fog > 0.02) {
    ctx.globalAlpha = seg.fog;
    ctx.fillStyle = theme.fog;
    ctx.fillRect(0, p2.y, W, p1.y - p2.y);
    ctx.globalAlpha = 1;
  }
}
function spriteScreen(seg, offset) {
  const scale = seg.p1.screen.scale;
  return {
    x: seg.p1.screen.x + scale * offset * ROAD_W * W / 2,
    y: seg.p1.screen.y,
    scale,
  };
}
function drawItemBox(x, y, w) {
  const bob = Math.sin(G.t * 4 + x * 0.01) * w * 0.08;
  ctx.save(); ctx.translate(x, y - w * 0.75 + bob);
  ctx.rotate(Math.sin(G.t * 2.4) * 0.12);
  const g = ctx.createLinearGradient(-w / 2, -w / 2, w / 2, w / 2);
  g.addColorStop(0, '#7fe7ff'); g.addColorStop(0.5, '#1e7fe0'); g.addColorStop(1, '#8b3fd9');
  ctx.shadowColor = 'rgba(127,231,255,0.9)'; ctx.shadowBlur = w * 0.35;
  roundRect(-w / 2, -w / 2, w, w, w * 0.16);
  ctx.fillStyle = g; ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.5, w * 0.06); ctx.stroke();
  text('?', 0, w * 0.03, w * 0.72, '#ffffff');
  ctx.restore();
}
function drawBanana(x, y, w) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(0, 0, w * 0.5, w * 0.14, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = '#ffd23f'; ctx.lineCap = 'round'; ctx.lineWidth = w * 0.2;
  for (const a of [-0.7, 0, 0.7]) {
    ctx.beginPath(); ctx.moveTo(0, -w * 0.1);
    ctx.quadraticCurveTo(Math.sin(a) * w * 0.5, -w * 0.55, Math.sin(a) * w * 0.72, -w * 0.28);
    ctx.stroke();
  }
  ctx.fillStyle = '#6e4525'; ctx.fillRect(-w * 0.07, -w * 0.3, w * 0.14, w * 0.22);
  ctx.restore();
}
function drawMissile(x, y, w) {
  ctx.save(); ctx.translate(x, y);
  const fl = w * (0.7 + 0.3 * Math.sin(G.t * 46));
  const g = ctx.createLinearGradient(0, 0, 0, fl);
  g.addColorStop(0, '#fff3b0'); g.addColorStop(0.5, '#ff9f1c'); g.addColorStop(1, 'rgba(232,52,46,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(-w * 0.16, 0); ctx.lineTo(w * 0.16, 0); ctx.lineTo(0, fl); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e8ecf4';
  roundRect(-w * 0.17, -w * 1.05, w * 0.34, w * 1.05, w * 0.16); ctx.fill();
  ctx.fillStyle = '#e8342e';
  ctx.beginPath(); ctx.moveTo(-w * 0.17, -w * 0.82); ctx.quadraticCurveTo(0, -w * 1.35, w * 0.17, -w * 0.82); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-w * 0.17, -w * 0.1); ctx.lineTo(-w * 0.42, w * 0.16); ctx.lineTo(-w * 0.17, w * 0.05); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(w * 0.17, -w * 0.1); ctx.lineTo(w * 0.42, w * 0.16); ctx.lineTo(w * 0.17, w * 0.05); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#14213d';
  ctx.beginPath(); ctx.arc(0, -w * 0.62, w * 0.085, 0, 7); ctx.fill();
  ctx.restore();
}
function drawGantry(seg, theme, label) {
  const p = seg.p1.screen;
  const halfW = p.w * 1.12;
  const topY = p.y - p.w * 0.92;
  const postW = Math.max(3, p.w * 0.05);
  ctx.fillStyle = '#2b2f3a';
  ctx.fillRect(p.x - halfW - postW, topY, postW, p.y - topY);
  ctx.fillRect(p.x + halfW, topY, postW, p.y - topY);
  const bh = Math.max(10, p.w * 0.3);
  checker(p.x - halfW - postW, topY - bh * 0.32, (halfW + postW) * 2, bh * 0.32, 24, 2);
  const grad = ctx.createLinearGradient(0, topY, 0, topY + bh);
  grad.addColorStop(0, '#e8342e'); grad.addColorStop(1, '#a31612');
  ctx.fillStyle = grad;
  ctx.fillRect(p.x - halfW - postW, topY, (halfW + postW) * 2, bh);
  if (bh > 16) outlinedText(label, p.x, topY + bh / 2, bh * 0.58, '#fff', 'rgba(60,0,0,0.6)', 4);
  // flags on top
  for (let i = 0; i < 9; i++) {
    const fx = p.x - halfW + (i / 8) * halfW * 2;
    ctx.fillStyle = ['#ffd23f', '#19d3da', '#ff7ad9', '#57c914'][i % 4];
    ctx.beginPath();
    ctx.moveTo(fx, topY - bh * 0.32);
    ctx.lineTo(fx + p.w * 0.14, topY - bh * 0.32 - bh * 0.22 + Math.sin(G.t * 6 + i) * 2);
    ctx.lineTo(fx, topY - bh * 0.32 - bh * 0.44);
    ctx.closePath(); ctx.fill();
  }
}

function renderRace() {
  const theme = R.track.theme;
  drawSky(theme, R.skyOffset, R.hillOffset);
  const baseSegment = findSegment(R.position);
  const basePercent = (R.position % SEG_LEN) / SEG_LEN;
  const playerSegment = findSegment(R.position + PLAYER_Z);
  const playerPercent = ((R.position + PLAYER_Z) % SEG_LEN) / SEG_LEN;
  const playerY = lerp(playerSegment.p1.world.y, playerSegment.p2.world.y, playerPercent);
  let maxy = H;
  let x = 0, dx = -(baseSegment.curve * basePercent);
  const drawn = [];
  for (let n = 0; n < DRAW_DIST; n++) {
    const seg = R.segments[(baseSegment.index + n) % R.segments.length];
    seg.looped = seg.index < baseSegment.index;
    seg.fog = (1 - Math.exp(-Math.pow(n / DRAW_DIST, 2.2) * FOG_DENSITY)) * 0.92;
    seg.clip = maxy;
    const camZ = R.position - (seg.looped ? R.trackLength : 0);
    project(seg.p1, R.playerX * ROAD_W - x, playerY + CAM_H, camZ);
    project(seg.p2, R.playerX * ROAD_W - x - dx, playerY + CAM_H, camZ);
    x += dx; dx += seg.curve;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxy) continue;
    // clip to the strip not yet covered by nearer segments, so a far
    // segment's grass/fog rectangle cannot wash over the near road
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, maxy); ctx.clip();
    renderSegment(seg, theme);
    ctx.restore();
    drawn.push(seg);
    maxy = seg.p1.screen.y;
  }
  // map world objects onto segments for the sprite pass
  const bySegment = new Map();
  const addObj = (dist, obj) => {
    const idx = Math.floor(((dist % R.trackLength) + R.trackLength) % R.trackLength / SEG_LEN);
    if (!bySegment.has(idx)) bySegment.set(idx, []);
    bySegment.get(idx).push(obj);
  };
  for (const r of R.rivals) addObj(r.dist, { kind: 'rival', r });
  for (const b of R.bananas) addObj(b.dist, { kind: 'banana', b });
  for (const m of R.missiles) addObj(m.dist, { kind: 'missile', m });
  for (const row of R.itemRows) {
    for (let i = 0; i < 3; i++) if (row.taken[i] <= 0) addObj(row.z, { kind: 'box', offset: row.offsets[i] });
  }
  // sprites far -> near
  for (let n = drawn.length - 1; n >= 0; n--) {
    const seg = drawn[n];
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, seg.clip); ctx.clip();
    for (const s of seg.sprites) {
      if (s.type === 'gantry') { drawGantry(seg, theme, R.track.name.toUpperCase()); continue; }
      if (s.type === 'banner') { drawGantry(seg, theme, 'APEX KART GP'); continue; }
      const pos = spriteScreen(seg, s.offset);
      const w = pos.scale * (s.type === 'stand' ? 2500 : 1150) * s.scale * W / 2;
      // skip scenery so close it would fill the screen as it passes
      if (w > 4 && w < (s.type === 'stand' ? 600 : 470)) drawScenery(s.type, pos.x, pos.y, w, theme);
    }
    const objs = bySegment.get(seg.index) || [];
    for (const o of objs) {
      if (o.kind === 'rival') {
        const pos = spriteScreen(seg, o.r.offset);
        const w = pos.scale * 700 * W / 2;
        if (w > 6) drawKart(pos.x, pos.y, w, o.r.racer, {
          number: RACERS.indexOf(o.r.racer) + 1,
          lean: clamp((o.r.laneTarget - o.r.offset) * 2, -1, 1),
          bounce: Math.sin(G.t * 18 + o.r.wobble * 9) * Math.min(3, w * 0.012),
          flame: o.r.boostT > 0, shield: o.r.shieldT > 0,
          spin: o.r.spinT > 0 ? Math.sin(G.t * 14) * 0.5 : 0,
        });
      } else if (o.kind === 'box') {
        const pos = spriteScreen(seg, o.offset);
        const w = pos.scale * 460 * W / 2;
        if (w > 5) drawItemBox(pos.x, pos.y, w);
      } else if (o.kind === 'banana') {
        const pos = spriteScreen(seg, o.b.offset);
        const w = pos.scale * 320 * W / 2;
        if (w > 4) drawBanana(pos.x, pos.y, w);
      } else if (o.kind === 'missile') {
        const pos = spriteScreen(seg, o.m.offset);
        const w = pos.scale * 380 * W / 2;
        if (w > 5) drawMissile(pos.x, pos.y - w * 0.5, w);
      }
    }
    ctx.restore();
  }
  // player kart
  const speedPct = R.speed / MAX_SPEED;
  const kartW = 330;
  const kartX = W / 2 + R.steerVis * 26;
  const kartY = H - 26 + Math.sin(G.t * 22) * speedPct * 2.2;
  if (R.boostT > 0 || R.starT > 0) {
    ctx.fillStyle = 'rgba(255,159,28,0.14)';
    ctx.fillRect(0, 0, W, H);
  }
  drawKart(kartX, kartY, kartW, RACERS[G.kartIdx], {
    number: G.kartIdx + 1, lean: R.steerVis,
    flame: R.boostT > 0 || R.starT > 0, shield: R.shieldT > 0, star: R.starT > 0,
    spin: R.spinT > 0 ? Math.sin(R.spinAngle) * 0.55 : 0,
  });
  drawParticles();
  drawHUD();
}
function drawParticles() {
  if (!R) return;
  for (const p of R.particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = p.color;
    if (p.confetti) {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    } else {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// ---- HUD ----
function drawHUD() {
  const rows = standings();
  const place = rows.find(r => r.isPlayer).place;
  // standings tower (left)
  panel(16, 16, 196, 34 + rows.length * 30);
  text(R.track.name.toUpperCase(), 114, 36, 15, '#ffd23f');
  rows.forEach((r, i) => {
    const y = 66 + i * 30;
    if (r.isPlayer) { roundRect(24, y - 13, 180, 26, 8); ctx.fillStyle = 'rgba(255,210,63,0.28)'; ctx.fill(); }
    text(String(r.place), 40, y, 17, r.isPlayer ? '#ffd23f' : '#c8d2e8');
    ctx.fillStyle = r.racer.color;
    roundRect(56, y - 9, 26, 18, 5); ctx.fill();
    text(r.racer.name, 92, y, 16, '#fff', 'left');
    const gap = r.isPlayer ? 'YOU' : `${((r.dist - R.totalDist) / Math.max(R.speed, MAX_SPEED * 0.62)).toFixed(1)}s`;
    text(r.finished ? 'FIN' : gap, 200, y, 13, '#9fb4d8', 'right');
  });
  // event feed under the tower
  G.feed.forEach((f, i) => {
    const age = G.t - f.t;
    if (age > 6) return;
    ctx.globalAlpha = clamp(1 - (age - 4.5) / 1.5, 0, 1);
    panel(16, 292 + i * 34, 300, 28, 'rgba(10,16,38,0.55)');
    text(f.text, 28, 306 + i * 34, 14, '#eaf2ff', 'left', 700);
    ctx.globalAlpha = 1;
  });
  // lap + timing (top centre)
  panel(W / 2 - 190, 14, 380, 66);
  text(`LAP ${Math.min(R.lap, R.lapsTotal)}/${R.lapsTotal}`, W / 2 - 118, 38, 24, '#fff');
  text(fmtTime(R.raceTime), W / 2 + 30, 38, 26, '#ffd23f');
  const curLap = R.raceTime - R.lapStart;
  text(`LAP ${fmtTime(curLap)}   BEST ${fmtTime(R.bestLap)}`, W / 2, 64, 15, '#9fb4d8');
  // position (top right) + minimap
  panel(W - 196, 14, 180, 100, 'rgba(10,16,38,0.62)');
  outlinedText(ORDINALS[place - 1], W - 106, 56, 60, place === 1 ? '#ffd23f' : '#ffffff', '#14213d', 10);
  text('POSITION', W - 106, 96, 14, '#dbe7ff');
  drawMinimap(W - 196, 122, 180, 150);
  // item slot (bottom left)
  panel(20, H - 128, 112, 112);
  if (R.roulette > 0) {
    const keysCycle = ITEM_KEYS;
    const k = keysCycle[Math.floor(G.t * 14) % keysCycle.length];
    text(ITEMS[k].icon, 76, H - 82, 54, ITEMS[k].color);
    text('...', 76, H - 40, 16, '#9fb4d8');
  } else if (R.item) {
    const it = ITEMS[R.item];
    ctx.save();
    ctx.shadowColor = it.color; ctx.shadowBlur = 18 + Math.sin(G.t * 6) * 7;
    text(it.icon, 76, H - 84, 56, it.color);
    ctx.restore();
    text(it.name, 76, H - 42, 16, '#fff');
    text('E', 118, H - 116, 15, '#ffd23f');
  } else {
    text('?', 76, H - 84, 48, 'rgba(255,255,255,0.28)');
    text('NO ITEM', 76, H - 42, 14, 'rgba(255,255,255,0.45)');
  }
  if (R.shieldT > 0) text(`SHIELD ${Math.ceil(R.shieldT)}s`, 76, H - 142, 15, '#19d3da');
  if (R.starT > 0) text(`STAR ${R.starT.toFixed(1)}s`, 76, H - 142, 15, '#ffe74c');
  // drift charge bar
  if (R.driftDir !== 0 || R.driftCharge > 0) {
    panel(W / 2 - 170, 90, 340, 34, 'rgba(10,16,38,0.72)');
    const frac = clamp(R.driftCharge / 2.4, 0, 1);
    const col = R.driftCharge > 1.7 ? '#ff2e88' : R.driftCharge > 0.9 ? '#ffd23f' : '#19d3da';
    roundRect(W / 2 - 160, 111, 320 * frac, 9, 5);
    ctx.fillStyle = col; ctx.fill();
    text(R.driftCharge > 1.7 ? 'ULTRA BOOST READY!' : R.driftCharge > 0.55 ? 'BOOST READY — RELEASE SPACE' : 'DRIFTING...', W / 2, 102, 15, col);
  }
  drawSpeedometer();
  // centre message
  if (G.messageT > 0) {
    ctx.globalAlpha = clamp(G.messageT, 0, 1);
    outlinedText(G.message, W / 2, 196, 54, '#ffd23f', '#14213d', 10);
    ctx.globalAlpha = 1;
  }
  if (R.offroad && R.speed > MAX_SPEED * 0.2 && G.state === 'race') {
    text('OFF ROAD!', W / 2, 248, 22, '#ff9f1c');
  }
}
function drawMinimap(x, y, w, h) {
  panel(x, y, w, h, 'rgba(10,16,38,0.84)');
  const pts = R.track.minimap;
  const px = (p) => x + 14 + p[0] * (w - 28);
  const py = (p) => y + 14 + p[1] * (h - 28);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach((p, i) => i === 0 ? ctx.moveTo(px(p), py(p)) : ctx.lineTo(px(p), py(p)));
  ctx.closePath(); ctx.stroke();
  ctx.strokeStyle = '#39406e'; ctx.lineWidth = 3; ctx.stroke();
  const posOnMap = (frac) => {
    // walk the polyline by fractional distance
    const segs = [];
    let total = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      segs.push({ a, b, len }); total += len;
    }
    let d = ((frac % 1) + 1) % 1 * total;
    for (const s of segs) {
      if (d <= s.len) {
        const t = s.len ? d / s.len : 0;
        return [px([lerp(s.a[0], s.b[0], t), lerp(s.a[1], s.b[1], t)]),
                py([lerp(s.a[0], s.b[0], t), lerp(s.a[1], s.b[1], t)])];
      }
      d -= s.len;
    }
    return [px(pts[0]), py(pts[0])];
  };
  for (const r of R.rivals) {
    const [mx, my] = posOnMap(r.dist / R.trackLength);
    ctx.fillStyle = r.racer.color;
    ctx.beginPath(); ctx.arc(mx, my, 5, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  const [mx, my] = posOnMap(R.totalDist / R.trackLength);
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath(); ctx.arc(mx, my, 7.5, 0, 7); ctx.fill();
  ctx.strokeStyle = '#14213d'; ctx.lineWidth = 2.5; ctx.stroke();
}
function drawSpeedometer() {
  const cx = W - 118, cy = H - 104, rad = 84;
  panel(cx - 98, cy - 98, 196, 188, 'rgba(10,16,38,0.55)');
  const frac = clamp(R.speed / (MAX_SPEED * 1.18), 0, 1);
  const a0 = Math.PI * 0.78, a1 = Math.PI * 2.22;
  ctx.lineWidth = 15; ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.arc(cx, cy, rad, a0, a1); ctx.stroke();
  const grad = ctx.createLinearGradient(cx - rad, cy, cx + rad, cy);
  grad.addColorStop(0, '#57c914'); grad.addColorStop(0.55, '#ffd23f'); grad.addColorStop(1, '#e8342e');
  ctx.strokeStyle = grad;
  ctx.beginPath(); ctx.arc(cx, cy, rad, a0, a0 + (a1 - a0) * frac); ctx.stroke();
  for (let i = 0; i <= 8; i++) {
    const a = a0 + (a1 - a0) * i / 8;
    text(String(i * 20), cx + Math.cos(a) * (rad - 26), cy + Math.sin(a) * (rad - 26), 13, '#c8d2e8');
  }
  const kmh = Math.round(R.speed / MAX_SPEED * 152);
  outlinedText(String(kmh), cx, cy + 8, 46, '#fff', '#14213d', 7);
  text('km/h', cx, cy + 42, 15, '#9fb4d8');
  if (R.boostT > 0) text('BOOST!', cx, cy + 70, 19, '#ff9f1c');
}
function drawCountdown() {
  const n = Math.ceil(R.countdown - 0.6);
  // start lights
  panel(W / 2 - 150, 120, 300, 84);
  for (let i = 0; i < 3; i++) {
    const lit = R.countdown <= 3.6 - i * 1.0;
    ctx.fillStyle = lit ? (R.countdown <= 0.6 ? '#57c914' : '#e8342e') : '#39406e';
    ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = lit ? 26 : 0;
    ctx.beginPath(); ctx.arc(W / 2 - 84 + i * 84, 162, 30, 0, 7); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 3; ctx.stroke();
  }
  if (R.countdown > 0.6) outlinedText(String(clamp(n, 1, 3)), W / 2, 300, 130, '#fff', '#14213d', 14);
  else outlinedText('GO!', W / 2, 300, 130, '#57c914', '#14213d', 14);
  text(`${R.track.name} · ${R.track.place} · ${R.lapsTotal} laps`, W / 2, 396, 24, '#fff');
  text('Hold ↑ to launch — drift with SPACE, items with E', W / 2, 430, 18, '#dbe7ff');
}

// ---- title screen ----
function drawTitleBackdrop() {
  const theme = TRACKS[0].theme;
  drawSky(theme, 0.12, 0.3);
  // perspective road sweeping to the horizon
  const horizon = H * 0.585;
  ctx.fillStyle = theme.grassA; ctx.fillRect(0, horizon, W, H - horizon);
  ctx.fillStyle = theme.grassB;
  for (let i = 0; i < 5; i++) ctx.fillRect(0, horizon + (i * i + i) * 9, W, 10 + i * 7);
  const vx = W * 0.56;
  polygon(vx - 26, horizon, vx + 26, horizon, W * 0.94, H, W * 0.16, H, theme.roadA);
  // rumble edges + lane dashes
  for (let i = 0; i < 9; i++) {
    const t0 = i / 9, t1 = (i + 1) / 9;
    const y0 = lerp(horizon, H, Math.pow(t0, 1.7)), y1 = lerp(horizon, H, Math.pow(t1, 1.7));
    const lx0 = lerp(vx - 26, W * 0.16, Math.pow(t0, 1.7)), lx1 = lerp(vx - 26, W * 0.16, Math.pow(t1, 1.7));
    const rx0 = lerp(vx + 26, W * 0.94, Math.pow(t0, 1.7)), rx1 = lerp(vx + 26, W * 0.94, Math.pow(t1, 1.7));
    const rw0 = 3 + t0 * 34, rw1 = 3 + t1 * 34;
    const col = i % 2 ? '#f7f7f2' : '#e8342e';
    polygon(lx0 - rw0, y0, lx0, y0, lx1, y1, lx0 - rw1, y1, col);
    polygon(rx0, y0, rx0 + rw0, y0, rx1 + rw1, y1, rx1, y1, col);
    if (i % 2 === 0) {
      const cx0 = lerp(vx, W * 0.55, Math.pow(t0, 1.7)), cx1 = lerp(vx, W * 0.55, Math.pow(t1, 1.7));
      polygon(cx0 - rw0 * 0.16, y0, cx0 + rw0 * 0.16, y0, cx1 + rw1 * 0.16, y1, cx1 - rw1 * 0.16, y1, '#f7f7f2');
    }
  }
  drawScenery('palm', 105, 545, 235, theme);
  drawScenery('palm', 1165, 530, 270, theme);
  drawScenery('palm', 990, 470, 170, theme);
  drawScenery('stand', 215, 448, 150, theme);
  drawScenery('umbrella', 1085, 620, 150, theme);
  // chequer banner across the top
  checker(0, 0, W, 26, 40, 2);
}
function drawTitle() {
  drawTitleBackdrop();
  // title block
  outlinedText('APEX KART', W / 2, 118, 108, '#ffd23f', '#7a1c10', 16);
  outlinedText('GRAND PRIX', W / 2, 202, 84, '#ffffff', '#14213d', 14);
  text('3 TRACKS · 8 RACERS · DRIFT BOOSTS · ITEM MAYHEM · ONE CUP', W / 2, 262, 21, '#14213d');
  // hero karts
  const bob = Math.sin(G.t * 3) * 3;
  drawKart(360, 668 + bob, 300, RACERS[1], { number: 2, lean: -0.35 });
  drawKart(928, 668 - bob, 300, RACERS[3], { number: 4, lean: 0.35 });
  drawKart(W / 2, 700, 392, RACERS[G.kartIdx], { number: G.kartIdx + 1, flame: true });
  button(W / 2 - 170, 300, 340, 68, '▶  RACE!', () => { G.state = 'select'; }, { size: 34 });
  button(W / 2 - 170, 382, 340, 52, 'HOW TO PLAY', () => { G.showHelp = !G.showHelp; },
    { top: '#1e7fe0', bottom: '#0d4a86', hi: '#35a0f5', size: 22 });
  if (G.cupsWon > 0) text(`🏆 Cups won: ${G.cupsWon}`, W / 2, 462, 19, '#14213d');
  if (G.showHelp) {
    panel(W / 2 - 400, 120, 800, 470, 'rgba(8,12,30,0.94)');
    outlinedText('HOW TO PLAY', W / 2, 168, 42, '#ffd23f', '#14213d', 8);
    const lines = [
      ['↑ ↓ ← → / WASD', 'Accelerate, brake and steer'],
      ['SPACE (hold)', 'Drift through corners — release for a boost'],
      ['E', 'Use your item (turbo, banana, shield, missile, star)'],
      ['Item boxes', 'Drive through the glowing ? boxes to roll an item'],
      ['P / Esc', 'Pause      M — mute'],
      ['', ''],
      ['', 'Win races to score championship points (15 for 1st).'],
      ['', 'Three circuits: Palm Coast GP, Sunset Canyon and the'],
      ['', 'Neon Night Circuit. Beat GOLDIE, take the cup!'],
    ];
    lines.forEach((l, i) => {
      if (l[0]) text(l[0], W / 2 - 360, 222 + i * 38, 20, '#ffd23f', 'left');
      text(l[1], W / 2 - 90, 222 + i * 38, 20, '#eaf2ff', 'left', 700);
    });
    button(W / 2 - 110, 508, 220, 52, 'CLOSE', () => { G.showHelp = false; }, { size: 22 });
  }
}

// ---- select screen ----
function statBar(x, y, w, label, value, color) {
  text(label, x, y, 13, '#9fb4d8', 'left');
  roundRect(x + 86, y - 6, w, 12, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fill();
  roundRect(x + 86, y - 6, w * value / 10, 12, 6);
  ctx.fillStyle = color; ctx.fill();
}
function drawSelect() {
  const theme = TRACKS[G.trackIdx].theme;
  drawSky(theme, 0.3, 0.45);
  ctx.fillStyle = 'rgba(7,10,28,0.55)'; ctx.fillRect(0, 0, W, H);
  checker(0, 0, W, 22, 40, 2);
  outlinedText('CHOOSE YOUR RACER', 356, 58, 40, '#ffd23f', '#14213d', 9);
  // kart grid 4 x 2
  RACERS.forEach((r, i) => {
    const cx = 36 + (i % 4) * 168, cy = 92 + Math.floor(i / 4) * 196;
    const selected = i === G.kartIdx;
    roundRect(cx, cy, 156, 184, 16);
    ctx.fillStyle = selected ? 'rgba(255,210,63,0.92)' : 'rgba(16,24,54,0.88)';
    ctx.fill();
    ctx.strokeStyle = selected ? '#fff' : 'rgba(255,255,255,0.3)';
    ctx.lineWidth = selected ? 4 : 2; ctx.stroke();
    drawKart(cx + 78, cy + 118, 128, r, { number: i + 1, flame: selected });
    text(r.name, cx + 78, cy + 140, 21, selected ? '#14213d' : '#fff');
    text(r.title, cx + 78, cy + 164, 13, selected ? '#5c4a00' : '#9fb4d8');
    G.clickRegions.push({ x: cx, y: cy, w: 156, h: 184, action: () => { G.kartIdx = i; } });
  });
  // selected kart detail
  const me = RACERS[G.kartIdx];
  panel(36, 496, 640, 150);
  text(`${me.name} — ${me.title}`, 60, 526, 26, '#ffd23f', 'left');
  text(me.blurb, 60, 556, 16, '#eaf2ff', 'left', 700);
  statBar(60, 590, 150, 'SPEED', me.stats.speed, '#e8342e');
  statBar(360, 590, 150, 'ACCEL', me.stats.accel, '#ff9f1c');
  statBar(60, 620, 150, 'HANDLING', me.stats.handling, '#19d3da');
  statBar(360, 620, 150, 'DRIFT', me.stats.drift, '#ff7ad9');
  // right column: mode, tracks, difficulty, start
  outlinedText(G.mode === 'championship' ? 'CHAMPIONSHIP CUP' : 'SINGLE RACE', 968, 58, 34, '#fff', '#14213d', 8);
  button(740, 84, 216, 46, '🏆 CUP (3 RACES)', () => { G.mode = 'championship'; },
    G.mode === 'championship' ? { size: 17 } : { top: '#39406e', bottom: '#232a52', hi: '#4a548c', size: 17 });
  button(968, 84, 216, 46, 'SINGLE RACE', () => { G.mode = 'single'; },
    G.mode === 'single' ? { size: 17 } : { top: '#39406e', bottom: '#232a52', hi: '#4a548c', size: 17 });
  TRACKS.forEach((t, i) => {
    const cy = 146 + i * 118;
    const active = G.mode === 'championship' || i === G.trackIdx;
    roundRect(740, cy, 444, 106, 16);
    ctx.fillStyle = active ? 'rgba(16,24,54,0.94)' : 'rgba(16,24,54,0.6)';
    ctx.fill();
    ctx.strokeStyle = i === G.trackIdx && G.mode === 'single' ? '#ffd23f' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = i === G.trackIdx && G.mode === 'single' ? 4 : 2; ctx.stroke();
    // mini sky strip
    const g = ctx.createLinearGradient(756, cy + 14, 756, cy + 92);
    g.addColorStop(0, t.theme.skyTop); g.addColorStop(1, t.theme.skyBot);
    roundRect(756, cy + 14, 120, 78, 10); ctx.fillStyle = g; ctx.fill();
    ctx.fillStyle = t.theme.sun;
    ctx.beginPath(); ctx.arc(756 + t.theme.sunX * 110, cy + 14 + t.theme.sunY * 90, 11, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.lineJoin = 'round';
    ctx.beginPath();
    t.minimap.forEach((p, j) => {
      const mx = 766 + p[0] * 100, my = cy + 22 + p[1] * 62;
      j === 0 ? ctx.moveTo(mx, my) : ctx.lineTo(mx, my);
    });
    ctx.closePath(); ctx.stroke();
    text(`${i + 1}. ${t.name}`, 896, cy + 34, 23, '#fff', 'left');
    text(`${t.place} · ${t.laps} laps`, 896, cy + 62, 15, '#ffd23f', 'left');
    text(t.tagline, 896, cy + 86, 12.5, '#c8d2e8', 'left', 700);
    const best = G.bestLaps[t.id];
    if (best) text(`Best lap ${fmtTime(best)}`, 1168, cy + 34, 14, '#57c914', 'right');
    G.clickRegions.push({ x: 740, y: cy, w: 444, h: 106, action: () => { G.trackIdx = i; G.mode = 'single'; } });
  });
  text('DIFFICULTY', 740, 516, 16, '#9fb4d8', 'left');
  DIFFICULTIES.forEach((d, i) => {
    button(740 + i * 152, 534, 140, 44, d.name, () => { G.diffIdx = i; },
      i === G.diffIdx ? { size: 18 } : { top: '#39406e', bottom: '#232a52', hi: '#4a548c', size: 18 });
  });
  text(DIFFICULTIES[G.diffIdx].blurb, 740, 598, 15, '#c8d2e8', 'left', 700);
  button(740, 616, 444, 62, G.mode === 'championship' ? 'START CUP ▶' : 'START RACE ▶', startFromSelect, { size: 28 });
  text('←→ racer · ↑↓ track · C mode · F difficulty · Enter start', 356, 676, 15, 'rgba(255,255,255,0.75)');
}

// ---- results / championship ----
function drawResultsTable(x, y, w, rows, showPoints) {
  rows.forEach((r, i) => {
    const ry = y + i * 44;
    roundRect(x, ry, w, 38, 10);
    ctx.fillStyle = r.isPlayer ? 'rgba(255,210,63,0.9)' : i % 2 ? 'rgba(16,24,54,0.85)' : 'rgba(24,34,72,0.85)';
    ctx.fill();
    const fg = r.isPlayer ? '#14213d' : '#fff';
    text(ORDINALS[i], x + 44, ry + 20, 21, fg);
    ctx.fillStyle = r.racer.color;
    roundRect(x + 84, ry + 7, 34, 24, 6); ctx.fill();
    text(r.racer.name, x + 132, ry + 20, 20, fg, 'left');
    if (r.isPlayer) text('YOU', x + 250, ry + 20, 14, '#a31612', 'left');
    if (showPoints) {
      text(r.finishTime != null ? fmtTime(r.finishTime) + (r.projected ? ' ~' : '') : '', x + w - 110, ry + 20, 17, fg, 'right');
      text(`+${r.points} pts`, x + w - 18, ry + 20, 19, r.isPlayer ? '#a31612' : '#ffd23f', 'right');
    } else {
      text(`${r.points} pts`, x + w - 18, ry + 20, 20, r.isPlayer ? '#a31612' : '#ffd23f', 'right');
    }
  });
}
function drawPodium(rows) {
  const baseY = 600;
  const spots = [
    { row: rows[1], x: 250, h: 120, label: '2' },
    { row: rows[0], x: 430, h: 175, label: '1' },
    { row: rows[2], x: 610, h: 86, label: '3' },
  ];
  for (const s of spots) {
    if (!s.row) continue;
    const grad = ctx.createLinearGradient(0, baseY - s.h, 0, baseY);
    grad.addColorStop(0, s.label === '1' ? '#ffd23f' : s.label === '2' ? '#c8d2e8' : '#e09a5a');
    grad.addColorStop(1, s.label === '1' ? '#c99600' : s.label === '2' ? '#7d8aa8' : '#9c5f2c');
    ctx.fillStyle = grad;
    ctx.fillRect(s.x - 82, baseY - s.h, 164, s.h);
    ctx.strokeStyle = 'rgba(20,33,61,0.5)'; ctx.lineWidth = 3;
    ctx.strokeRect(s.x - 82, baseY - s.h, 164, s.h);
    outlinedText(s.label, s.x, baseY - s.h / 2, 58, '#fff', 'rgba(20,33,61,0.65)', 8);
    drawKart(s.x, baseY - s.h - 6, s.label === '1' ? 215 : 185, s.row.racer,
      { number: RACERS.indexOf(s.row.racer) + 1, flame: s.label === '1' });
    outlinedText(s.row.racer.name, s.x, baseY - s.h - 218, 27, '#fff', '#14213d', 7);
  }
  if (rows[0]) text('🏆', 430, baseY - 175 - 268, 52, '#ffd23f');
}
function drawResults() {
  drawSky(R.track.theme, 0.2, 0.35);
  ctx.fillStyle = 'rgba(7,10,28,0.45)'; ctx.fillRect(0, 0, W, H);
  checker(0, 0, W, 22, 40, 2);
  const place = R.results.find(r => r.isPlayer).place;
  outlinedText(place === 1 ? 'VICTORY!' : `${R.track.name} — ${ORDINALS[place - 1]}`, W / 2, 64, 52,
    place === 1 ? '#ffd23f' : '#fff', '#14213d', 11);
  text(`Your time ${fmtTime(R.finishTime)} · Best lap ${fmtTime(R.bestLap)} · ${DIFFICULTIES[G.diffIdx].name}`, W / 2, 108, 19, '#dbe7ff');
  drawPodium(R.results);
  drawResultsTable(748, 150, 496, R.results, true);
  const last = G.mode === 'championship' && G.champRace >= TRACKS.length - 1;
  const label = G.mode === 'single' ? 'BACK TO MENU' : last ? 'SEE CUP RESULT ▶' : `NEXT: ${TRACKS[G.champRace + 1].name.toUpperCase()} ▶`;
  button(748, 522, 496, 60, label, advanceAfterResults, { size: 24 });
  if (G.mode === 'championship') {
    const table = champTable();
    const mine = table.findIndex(r => r.racer.id === RACERS[G.kartIdx].id) + 1;
    text(`Cup standings: you are ${ORDINALS[mine - 1]} with ${G.champPoints[RACERS[G.kartIdx].id]} pts`, 996, 612, 17, '#ffd23f');
  }
  drawParticles();
}
function drawChamp() {
  drawSky(TRACKS[2].theme, 0.2, 0.35);
  ctx.fillStyle = 'rgba(7,10,28,0.45)'; ctx.fillRect(0, 0, W, H);
  checker(0, 0, W, 22, 40, 2);
  const table = champTable().map((r, i) => ({ ...r, place: i + 1, isPlayer: r.racer.id === RACERS[G.kartIdx].id }));
  const won = table[0].isPlayer;
  outlinedText(won ? '🏆 CUP CHAMPION!' : 'CUP RESULT', W / 2, 64, 56, '#ffd23f', '#14213d', 11);
  text(won ? `${RACERS[G.kartIdx].name} takes the Apex Kart Grand Prix cup!` : `${table[0].racer.name} wins the cup — run it back, racer!`, W / 2, 110, 20, '#dbe7ff');
  drawPodium(table);
  drawResultsTable(748, 150, 496, table, false);
  button(748, 522, 496, 60, 'BACK TO TITLE', advanceAfterResults, { size: 24 });
  drawParticles();
}
function drawPause() {
  renderRace();
  ctx.fillStyle = 'rgba(7,10,28,0.62)'; ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 240, 170, 480, 380, 'rgba(8,12,30,0.95)');
  outlinedText('PAUSED', W / 2, 226, 48, '#ffd23f', '#14213d', 9);
  button(W / 2 - 160, 272, 320, 54, 'RESUME (P)', () => { G.state = R.countdown > 0 ? 'countdown' : 'race'; }, { size: 22 });
  button(W / 2 - 160, 340, 320, 54, 'RESTART RACE (R)', () => { setupRace(R.trackIdx); G.state = 'countdown'; },
    { top: '#1e7fe0', bottom: '#0d4a86', hi: '#35a0f5', size: 22 });
  button(W / 2 - 160, 408, 320, 54, 'QUIT TO TITLE (Q)', () => { audio.stopEngine(); G.state = 'title'; },
    { top: '#39406e', bottom: '#232a52', hi: '#4a548c', size: 22 });
  text('SPACE drift-boost · E item · M mute', W / 2, 512, 16, '#9fb4d8');
}

// ---- deterministic screenshot states (?shot=title|race|items|results&seed=7) ----
function setupShot(name) {
  G.shotFreeze = true;
  G.t = 12.4;
  if (name === 'title') { G.state = 'title'; G.kartIdx = 0; return; }
  if (name === 'select') { G.state = 'select'; G.kartIdx = 3; G.trackIdx = 2; return; }
  if (name === 'race' || name === 'items') {
    G.kartIdx = 0; G.diffIdx = 1; G.mode = 'championship';
    setupRace(name === 'race' ? 0 : 1);
    // place the player mid-pack on lap 2, just behind a glowing item row
    const row = R.itemRows[2];
    R.totalDist = R.trackLength + row.z - 3400;
    R.position = ((R.totalDist % R.trackLength) + R.trackLength) % R.trackLength;
    R.lap = 2; R.raceTime = 74.36; R.lapStart = 38.1; R.bestLap = 35.82;
    R.speed = MAX_SPEED * 0.94;
    R.playerX = name === 'race' ? -0.18 : 0.22;
    R.steerVis = name === 'race' ? 0.5 : -0.6;
    const gaps = [2400, 4600, 7200, 11200, -2200, -4800, -8200];
    const offs = [-0.5, 0.42, -0.12, 0.6, 0.55, -0.6, 0.1];
    R.rivals.forEach((r, i) => {
      r.dist = R.totalDist + gaps[i];
      r.offset = offs[i]; r.laneTarget = offs[i];
      r.speed = MAX_SPEED * 0.92;
    });
    if (name === 'race') {
      R.item = 'boost';
      R.driftDir = 1; R.driftCharge = 1.95;
      feed('VIOLET fired a turbo!');
      feed('Lap 1: 0:35.82 — new best!');
      message('FINAL LAP PACE!', 2);
    } else {
      R.item = 'missile';
      R.shieldT = 9; R.boostT = 1.2;
      R.bananas.push({ dist: R.totalDist + 4300, offset: 0.58, owner: 'AZURE', born: G.t });
      R.missiles.push({ dist: R.totalDist + 2000, offset: -0.52, target: R.rivals[2], speed: 0 });
      feed('Missile away — locked on MANGO!');
      feed('AZURE dropped a banana!');
      message('SHIELD UP!', 2);
    }
    G.state = 'race';
    // a few frames of particles so sparks/flames show in the still
    for (let i = 0; i < 26; i++) {
      spawnParticles(W / 2 + (rng() - 0.5) * 260, H - 90 - rng() * 30, 2,
        ['#ff2e88', '#ffd23f', '#19d3da'], 3, -1.6, 0.8, 4.5);
    }
    updateParticles(0.12);
    return;
  }
  if (name === 'results') {
    G.kartIdx = 0; G.mode = 'championship'; G.champRace = 2;
    RACERS.forEach(r => { G.champPoints[r.id] = 0; });
    setupRace(2);
    R.lap = 3; R.finished = true; R.finishTime = 108.42; R.bestLap = 34.97; R.raceTime = 108.42;
    const order = [0, 3, 1, 7, 2, 4, 6, 5]; // indices into RACERS, player wins
    R.results = order.map((ri, i) => ({
      racer: RACERS[ri], place: i + 1, isPlayer: ri === G.kartIdx,
      points: POINTS[i], finishTime: 108.42 + i * 2.37, projected: i > 4,
    }));
    for (const row of R.results) G.champPoints[row.racer.id] = row.points + [22, 18, 20, 14, 12, 9, 7, 5][row.place - 1];
    G.state = 'results';
    spawnConfetti(150);
    updateParticles(1.15);
    return;
  }
  G.state = 'title';
}

// ---- main loop ----
let lastTs = performance.now();
function frame(ts) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  if (!G.shotFreeze) {
    G.t += dt;
    if (G.messageT > 0) G.messageT -= dt;
    if (G.state === 'countdown') {
      const before = Math.ceil(R.countdown - 0.6);
      R.countdown -= dt;
      const after = Math.ceil(R.countdown - 0.6);
      if (after !== before && after >= 0) audio.beep(after === 0);
      // rev the engine on the grid
      audio.setEngine(down('ArrowUp', 'KeyW') ? 0.55 : 0.12, false, false);
      if (R.countdown <= 0) {
        G.state = 'race';
        message('GO!', 1.1);
        if (down('ArrowUp', 'KeyW')) { R.boostT = 0.9; feed('Rocket start!'); }
      }
    } else if (G.state === 'race') {
      // fixed substeps keep the physics stable at any refresh rate
      let remaining = dt;
      while (remaining > 0) {
        const step = Math.min(remaining, 1 / 120);
        updateRace(step);
        remaining -= step;
        if (G.state !== 'race') break;
      }
    }
    updateParticles(dt);
  }
  G.clickRegions = [];
  if (G.state === 'title') drawTitle();
  else if (G.state === 'select') drawSelect();
  else if (G.state === 'countdown') { renderRace(); drawCountdown(); }
  else if (G.state === 'race') renderRace();
  else if (G.state === 'pause') drawPause();
  else if (G.state === 'results') drawResults();
  else if (G.state === 'champ') drawChamp();
}
if (SHOT) setupShot(SHOT);
requestAnimationFrame(frame);
