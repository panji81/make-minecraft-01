// main.js: the door. It builds the valley, owns the loop (input, fixed 1/60 s steps, one frame
// of drawing), switches between the title, the day, the pause card and the two endings, and
// keeps the HUD, the sound and the sky in step with the rules in game.js.
//
// ?seed=N grows the same valley twice. ?shot=title|valley|grow|shrine stages a scene, stops the
// clock and sets window.__shotReady once a frame has been drawn.

import { DUSK_SECONDS, PLAZA_Y } from './config.js';
import { createAudio } from './audio.js';
import { MODE, createGame } from './game.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';
import { createPlayer, raycast } from './player.js';
import { createRenderer, paletteFor } from './render.js';
import { stageShot } from './shots.js';
import { createWorld } from './world.js';

const STEP = 1 / 60;
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const initialSeed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('view');
const renderer = createRenderer(canvas);
const audio = createAudio();
const input = createInput(canvas);

let world;
let game;
let player;
let accumulator = 0;
let lastTime = performance.now();
let breakCooldown = 0;
let placeCooldown = 0;
let stepDistance = 0;
let titleAngle = 0;
let framesDrawn = 0;
let shotCamera = null;

const hud = createHud({
  onStart: () => startDay(),
  onRestart: () => restart(true),
  onOverlayMain: (kind) => {
    if (kind === 'paused') {
      game.resume();
      hud.showOverlay(null);
      input.requestLock();
    } else {
      restart(false);
    }
  },
});

function spawnPoint(w) {
  return {
    x: w.center.x + 0.5,
    y: PLAZA_Y + 1.001,
    z: w.center.z + 8.5,
    yaw: 0,
    pitch: -0.12,
  };
}

function build(seed) {
  world = createWorld(seed);
  game = createGame(world);
  player = createPlayer(world, spawnPoint(world));
  renderer.buildAll(world);
  accumulator = 0;
  breakCooldown = 0;
  placeCooldown = 0;
  stepDistance = 0;
}

function stats() {
  return {
    delivered: game.state.delivered.reduce((a, b) => a + b, 0),
    planted: game.state.planted,
    placed: game.state.placed,
    clock: game.state.clock,
  };
}

function startDay() {
  audio.resume();
  audio.ui();
  game.begin();
  hud.showTitle(false);
  hud.showHud(true);
  hud.showLoading(false);
  input.requestLock();
}

function restart(freshValley) {
  audio.ui();
  hud.showOverlay(null);
  const seed = freshValley ? Math.floor(Math.random() * 4294967296) : initialSeed;
  build(seed);
  game.begin();
  game.selectSlot(0);
  hud.showTitle(false);
  hud.showHud(true);
  hud.showLoading(false);
  input.requestLock();
}

document.addEventListener('pointerlockchange', () => {
  if (!input.locked && game && game.state.mode === MODE.PLAY && !shot) {
    game.pause();
    hud.showOverlay('paused', stats());
  }
});

canvas.addEventListener('mousedown', () => {
  if (!shot && game && game.state.mode === MODE.PAUSED) {
    game.resume();
    hud.showOverlay(null);
    input.requestLock();
  }
});

function currentTarget() {
  const eye = player.eye();
  return raycast(world, eye, player.forward());
}

function handleKey(code) {
  if (shot) return;
  if (game.state.mode === MODE.PLAY) {
    if (code.startsWith('Digit')) {
      const n = Number.parseInt(code.slice(5), 10);
      if (n >= 1 && n <= 7) game.selectSlot(n - 1);
    }
    if (code === 'KeyM') audio.toggleMute();
  }
  if (code === 'KeyM') audio.toggleMute();
}

function handleActions(dt) {
  if (game.state.mode !== MODE.PLAY || shot) return;
  breakCooldown = Math.max(0, breakCooldown - dt);
  placeCooldown = Math.max(0, placeCooldown - dt);
  const target = currentTarget();
  if (target && input.buttons.left && breakCooldown === 0) {
    game.breakBlock(target, player);
    breakCooldown = 0.26;
  }
  if (target && input.buttons.right && placeCooldown === 0) {
    game.useAt(target, player);
    placeCooldown = 0.24;
  }
}

function step(dt) {
  if (game.state.mode === MODE.PLAY && !shot) {
    const result = player.update(dt, input);
    if (result.landed) audio.land();
    const speed = Math.hypot(player.vx, player.vz);
    if (player.onGround && speed > 0.8) {
      stepDistance += speed * dt;
      if (stepDistance > 2.1) {
        stepDistance = 0;
        audio.step();
      }
    }
  }
  game.update(dt, player);
  for (const event of game.takeEvents()) {
    if (event.type === 'sound') {
      const play = audio[event.name];
      if (typeof play === 'function') play(event.family ?? event.stage ?? 0);
    } else if (event.type === 'toast') {
      hud.toast(event.text);
    }
  }
  handleActions(dt);
}

function cameraForFrame() {
  if (shotCamera) return shotCamera;
  if (game.state.mode === MODE.TITLE) {
    titleAngle += 0.0011;
    const cx = world.center.x + 0.5;
    const cz = world.center.z + 0.5;
    const radius = 26;
    const x = cx + Math.sin(titleAngle) * radius;
    const z = cz + Math.cos(titleAngle) * radius;
    const y = PLAZA_Y + 11 + Math.sin(titleAngle * 0.7) * 1.6;
    const forward = normalize([cx - x, PLAZA_Y + 1.4 - y, cz - z]);
    return { x, y, z, forward, fov: 62 };
  }
  const camera = player.camera(74);
  if (game.state.mode === MODE.PLAY) {
    const bob = Math.sin(player.bob) * 0.045;
    camera.y += bob;
  }
  return camera;
}

function normalize(v) {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

function render() {
  const dusk = Math.pow(1 - game.state.clock / DUSK_SECONDS, 2.1);
  const palette = paletteFor(dusk);
  const target = game.state.mode === MODE.PLAY && !shot ? currentTarget() : null;
  renderer.draw(cameraForFrame(), world, palette, target);
  hud.update(game, player, performance.now());
  hud.showHud(game.state.mode === MODE.PLAY || game.state.mode === MODE.PAUSED || Boolean(shot && shot !== 'title'));
  if (shot) hud.showHud(shot !== 'title' ? true : false);
}

function frame(now) {
  const raw = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;
  if (shot) {
    framesDrawn += 1;
    if (framesDrawn === 3) window.__shotReady = true;
    render();
    requestAnimationFrame(frame);
    return;
  }
  if (input.locked) {
    const look = input.takeLook();
    if (game.state.mode === MODE.PLAY) player.applyLook(look.x, look.y, 0.0022);
  } else {
    input.takeLook();
  }
  for (const code of input.takePressed()) handleKey(code);
  accumulator += raw;
  let guard = 0;
  while (accumulator >= STEP && guard < 8) {
    step(STEP);
    accumulator -= STEP;
    guard += 1;
  }
  if (guard === 8) accumulator = 0;
  if (game.state.mode === MODE.WON) hud.showOverlay('won', stats(), { mainLabel: 'A new valley' });
  if (game.state.mode === MODE.LOST) hud.showOverlay('lost', stats(), { mainLabel: 'Try another day' });
  render();
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- boot

function boot() {
  hud.showLoading(true);
  hud.showTitle(false);
  hud.showHud(false);
  // One frame of "sowing the valley…" before the (synchronous) generation and meshing.
  requestAnimationFrame(() => {
    setTimeout(() => {
      build(initialSeed);
      if (shot) {
        stageShot(shot, { world, game, player, hud, audio, seed: initialSeed });
        if (game.state.mode === MODE.TITLE) {
          hud.showTitle(true);
          hud.showHud(false);
        }
      } else {
        hud.showTitle(true);
        hud.showHud(false);
      }
      hud.showLoading(false);
      lastTime = performance.now();
      requestAnimationFrame(frame);
    }, 30);
  });
}

boot();
