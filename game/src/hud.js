// hud.js: the page's furniture. It builds the hotbar and the bloom tallies from the block
// registry, then keeps them in step with the game each frame, and shows the three overlays
// (paused, bloomed, dark) with a way back in.

import { GOAL_PER_FAMILY, GROW_STEP_SECONDS, MATERIALS, SEEDS } from './config.js';

const rgb = (c, alpha = 1) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;

export function createHud(handlers) {
  const dom = {
    title: document.getElementById('title'),
    hud: document.getElementById('hud'),
    overlay: document.getElementById('overlay'),
    hotbar: document.getElementById('hotbar'),
    bloomRows: document.getElementById('bloom-rows'),
    carried: document.getElementById('carried-label'),
    seedline: document.getElementById('seedline'),
    clock: document.getElementById('clock'),
    clockPanel: document.getElementById('clock-panel'),
    clockBar: document.getElementById('clock-bar'),
    toast: document.getElementById('toast'),
    hint: document.getElementById('hintline'),
    wash: document.getElementById('duskwash'),
    loading: document.getElementById('loading'),
  };

  document.getElementById('start').addEventListener('click', () => handlers.onStart());

  const slots = [];
  const counts = [];
  const bloomCounts = [];

  for (let family = 0; family < SEEDS.length; family++) {
    const seed = SEEDS[family];
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.innerHTML = `
      <span class="num">${family + 1}</span>
      <span class="sprout" style="color: ${rgb(seed.colour)}"><i></i></span>
      <span class="count">0</span>
      <span class="label">${seed.name}</span>`;
    dom.hotbar.appendChild(slot);
    slots.push(slot);
    counts.push(slot.querySelector('.count'));
  }
  for (let i = 0; i < MATERIALS.length; i++) {
    const material = MATERIALS[i];
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.innerHTML = `
      <span class="num">${i + SEEDS.length + 1}</span>
      <span class="swatch" style="background: ${rgb(material.icon)}"></span>
      <span class="count">0</span>
      <span class="label">${material.name}</span>`;
    dom.hotbar.appendChild(slot);
    slots.push(slot);
    counts.push(slot.querySelector('.count'));
  }
  for (const slot of slots) slot.classList.add('empty');

  for (let family = 0; family < SEEDS.length; family++) {
    const row = document.createElement('div');
    row.className = 'bloom-row';
    row.innerHTML = `
      <span class="dot" style="background: ${rgb(SEEDS[family].colour)}; color: ${rgb(SEEDS[family].colour)}"></span>
      <span class="name">${SEEDS[family].name}</span>
      <span class="count"><b>0</b> / ${GOAL_PER_FAMILY}</span>`;
    dom.bloomRows.appendChild(row);
    bloomCounts.push({ row, value: row.querySelector('b') });
  }

  let toastUntil = 0;

  const clockText = (seconds) => {
    const total = Math.ceil(seconds);
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
  };

  const selectedDescription = (game) => {
    if (game.state.slot < SEEDS.length) {
      const seed = SEEDS[game.state.slot];
      return `${seed.name} seeds — right click open ground to plant · blooms in ${GROW_STEP_SECONDS * 2}s`;
    }
    const material = MATERIALS[game.state.slot - SEEDS.length];
    return `${material.name} — right click to place · from ${material.from}`;
  };

  return {
    showLoading(show) {
      dom.loading.classList.toggle('hidden', !show);
    },
    showTitle(show) {
      dom.title.classList.toggle('hidden', !show);
    },
    showHud(show) {
      dom.hud.classList.toggle('hidden', !show);
    },
    toast(text) {
      dom.toast.textContent = text;
      dom.toast.classList.add('show');
      toastUntil = performance.now() + 3600;
    },
    showOverlay(kind, stats, opts = {}) {
      if (!kind) {
        dom.overlay.classList.add('hidden');
        dom.overlay.innerHTML = '';
        return;
      }
      const titles = {
        paused: ['The valley waits', 'You stepped out of the light for a moment.'],
        won: ['The Stoneheart blooms', 'All three blooms are home. The valley will keep its light.'],
        lost: ['Dusk took the valley', 'The Stoneheart never filled. Its glow goes out with the day.'],
      };
      const [heading, line] = titles[kind];
      const statLine =
        kind === 'paused'
          ? ''
          : `<div class="stats">
               <div>Blooms home<b>${stats.delivered}</b></div>
               <div>Grown<b>${stats.planted}</b></div>
               <div>Blocks placed<b>${stats.placed}</b></div>
               <div>Light left<b>${clockText(stats.clock)}</b></div>
             </div>`;
      dom.overlay.innerHTML = `
        <div>
          <h2>${heading}</h2>
          <p>${line}</p>
          ${statLine}
          <button id="overlay-main">${opts.mainLabel ?? 'Back to the valley'}</button>
          <button class="ghost" id="overlay-new">New valley</button>
        </div>`;
      dom.overlay.classList.remove('hidden');
      const main = document.getElementById('overlay-main');
      const fresh = document.getElementById('overlay-new');
      if (main) main.addEventListener('click', () => handlers.onOverlayMain(kind));
      if (fresh) fresh.addEventListener('click', () => handlers.onRestart());
    },
    update(game, player, now) {
      const state = game.state;
      for (let i = 0; i < slots.length; i++) {
        const amount = i < SEEDS.length ? state.seeds[i] : state.blocks[i - SEEDS.length];
        counts[i].textContent = String(amount);
        slots[i].classList.toggle('active', state.slot === i);
        slots[i].classList.toggle('empty', amount <= 0);
      }
      let carriedTotal = 0;
      for (let family = 0; family < SEEDS.length; family++) {
        const delivered = state.delivered[family];
        carriedTotal += state.carried[family];
        bloomCounts[family].value.textContent = String(delivered);
        bloomCounts[family].row.classList.toggle('done', delivered >= GOAL_PER_FAMILY);
        bloomCounts[family].row.title = `${state.carried[family]} carried`;
      }
      dom.carried.textContent = carriedTotal > 0 ? `${carriedTotal} carried` : 'empty-handed';

      const fraction = Math.max(0, Math.min(1, state.clock / 480));
      dom.clock.textContent = clockText(state.clock);
      dom.clockBar.style.width = `${fraction * 100}%`;
      dom.clockPanel.classList.toggle('late', state.clock < 90);
      dom.wash.style.opacity = String(Math.min(1, Math.max(0, 1 - state.clock / 120) * 0.85));

      dom.seedline.textContent = selectedDescription(game);

      let hint = 'WASD to walk · left click breaks · right click plants';
      if (state.nearShrine && carriedTotal > 0) hint = 'The Stoneheart is drinking your blooms';
      else if (carriedTotal > 0) hint = 'Carry your blooms back to the Stoneheart';
      else if (state.slot < SEEDS.length) hint = 'Plant seeds on open ground, then wait for the bloom';
      else hint = 'Left click a ripe bloom to harvest it';
      dom.hint.textContent = hint;

      if (toastUntil > 0 && now > toastUntil) {
        dom.toast.classList.remove('show');
        toastUntil = 0;
      }
    },
  };
}
