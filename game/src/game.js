// game.js: Seedfall's rules, with no drawing in it. What a swing breaks, what a seed becomes,
// what the Stoneheart drinks, the clock running down to dusk, and the two ways the day ends.

import {
  AIR,
  BLOCKS,
  DUSK_SECONDS,
  GOAL_PER_FAMILY,
  GROWTH,
  HARVEST_BLOCKS,
  HARVEST_SEEDS,
  MATERIALS,
  SEEDS,
  SHRINE_RADIUS,
  START_SEEDS,
  growthOf,
  rubbingYield,
} from './config.js';
import { PLAYER_HEIGHT, PLAYER_WIDTH } from './player.js';

export const MODE = { TITLE: 'title', PLAY: 'play', PAUSED: 'paused', WON: 'won', LOST: 'lost' };

export const SLOT_SEEDS = 3;
export const SLOT_COUNT = SLOT_SEEDS + MATERIALS.length;

export function createGame(world) {
  const carried = [0, 0, 0];
  const delivered = [0, 0, 0];
  const state = {
    mode: MODE.TITLE,
    clock: DUSK_SECONDS,
    seeds: START_SEEDS.slice(),
    blocks: MATERIALS.map(() => 0),
    carried,
    delivered,
    slot: 0,
    planted: 0,
    harvested: 0,
    placed: 0,
    broken: 0,
    wildPicked: 0,
    depositGlow: 0,
    nearShrine: false,
    elapsed: 0,
  };
  const events = [];
  const emit = (event) => events.push(event);

  const totalDelivered = () => delivered[0] + delivered[1] + delivered[2];

  function announce(text) {
    emit({ type: 'toast', text });
  }

  /** Whether a cube-shaped cell would swallow the player's body. */
  function overlapsPlayer(cell, player) {
    const half = PLAYER_WIDTH / 2;
    return (
      cell[0] + 1 > player.x - half &&
      cell[0] < player.x + half &&
      cell[1] + 1 > player.y &&
      cell[1] < player.y + PLAYER_HEIGHT &&
      cell[2] + 1 > player.z - half &&
      cell[2] < player.z + half
    );
  }

  function breakBlock(target, player) {
    const { x, y, z, id } = target;
    const block = BLOCKS[id];
    if (block.unbreakable) {
      emit({ type: 'sound', name: 'refuse' });
      announce('Hearthstone holds. The Stoneheart is not for breaking.');
      return false;
    }
    const growth = growthOf(id);
    if (growth) {
      world.takePlant(x, y, z);
      world.set(x, y, z, AIR);
      if (growth.stage === 2) {
        const family = growth.family;
        carried[family] += 1;
        state.blocks[family + 1] += HARVEST_BLOCKS[family];
        state.seeds[family] += HARVEST_SEEDS[family];
        state.harvested += 1;
        emit({ type: 'sound', name: 'harvest', family });
        emit({ type: 'burst', x, y, z, family });
        announce(`${SEEDS[family].name} bloom gathered. Carry it to the Stoneheart.`);
      } else {
        state.seeds[growth.family] += 1;
        world.takePlant(x, y, z);
        emit({ type: 'sound', name: 'dig' });
        announce(`Seedling lifted: one ${SEEDS[growth.family].name} seed back.`);
      }
      return true;
    }

    world.set(x, y, z, AIR);
    state.broken += 1;
    const material = MATERIALS.findIndex((m) => m.block === id);
    if (material >= 0) {
      state.blocks[material] += 1;
    } else if (rubbingYield(id)) {
      state.blocks[0] += 1;
    }
    // A bloom standing on what you just dug out comes down with it.
    const above = world.get(x, y + 1, z);
    if (growthOf(above)) {
      const aboveGrowth = growthOf(above);
      world.takePlant(x, y + 1, z);
      world.set(x, y + 1, z, AIR);
      state.seeds[aboveGrowth.family] += 1;
    }
    emit({ type: 'sound', name: 'dig' });
    emit({ type: 'burst', x, y, z, family: -1 });
    if (player) player.nudgeUp();
    return true;
  }

  function useAt(target, player) {
    if (!target) return false;
    const cell = target.place;
    if (cell[0] < 0 || cell[2] < 0 || cell[1] < 0 || cell[1] >= 64 || cell[0] >= 128 || cell[2] >= 128) return false;
    if (state.slot < SLOT_SEEDS) {
      const family = state.slot;
      if (state.seeds[family] <= 0) {
        announce(`No ${SEEDS[family].name} seeds left. Find wild blooms in the ${SEEDS[family].zoneHint}.`);
        emit({ type: 'sound', name: 'refuse' });
        return false;
      }
      if (target.normal[1] !== 1) {
        announce('Seeds want the top of the ground, open to the sky.');
        emit({ type: 'sound', name: 'refuse' });
        return false;
      }
      if (overlapsPlayer(cell, player)) return false;
      if (!world.plantSeed(cell[0], cell[1], cell[2], family)) return false;
      state.seeds[family] -= 1;
      state.planted += 1;
      emit({ type: 'sound', name: 'plant' });
      emit({ type: 'burst', x: cell[0], y: cell[1], z: cell[2], family });
      return true;
    }

    const material = state.slot - SLOT_SEEDS;
    if (state.blocks[material] <= 0) {
      emit({ type: 'sound', name: 'refuse' });
      return false;
    }
    if (world.get(cell[0], cell[1], cell[2]) !== AIR) return false;
    if (overlapsPlayer(cell, player)) return false;
    world.set(cell[0], cell[1], cell[2], MATERIALS[material].block);
    state.blocks[material] -= 1;
    state.placed += 1;
    emit({ type: 'sound', name: 'place' });
    return true;
  }

  function deposit(player) {
    const shrine = world.center;
    const distance = Math.hypot(player.x - shrine.x, player.z - shrine.z);
    state.nearShrine = distance < SHRINE_RADIUS + 1.4;
    if (!state.nearShrine) return;
    let any = false;
    for (let f = 0; f < 3; f++) {
      if (carried[f] > 0) {
        delivered[f] += carried[f];
        carried[f] = 0;
        any = true;
      }
    }
    if (!any) return;
    state.depositGlow = 1;
    emit({ type: 'sound', name: 'deposit' });
    emit({ type: 'deposit' });
    if (delivered.every((count) => count >= GOAL_PER_FAMILY) && state.mode === MODE.PLAY) {
      state.mode = MODE.WON;
      emit({ type: 'sound', name: 'win' });
    }
  }

  return {
    world,
    state,
    MODE,
    get totalDelivered() {
      return totalDelivered();
    },
    begin() {
      state.mode = MODE.PLAY;
      announce('Plant a seed on open ground. Watch it climb. Harvest it when it glows.');
    },
    takeEvents() {
      return events.splice(0, events.length);
    },
    selectSlot(slot) {
      if (slot >= 0 && slot < SLOT_COUNT) state.slot = slot;
    },
    cycleSlot(direction) {
      state.slot = (state.slot + direction + SLOT_COUNT) % SLOT_COUNT;
      emit({ type: 'sound', name: 'ui' });
    },
    selectedSeedFamily() {
      return state.slot < SLOT_SEEDS ? state.slot : -1;
    },
    breakBlock,
    useAt,
    /** One fixed step of the world: grows seeds, drinks blooms, runs the light down to dusk. */
    update(dt, player) {
      if (state.mode !== MODE.PLAY) {
        state.depositGlow = Math.max(0, state.depositGlow - dt * 0.8);
        return;
      }
      state.elapsed += dt;
      state.clock = Math.max(0, state.clock - dt);
      state.depositGlow = Math.max(0, state.depositGlow - dt * 0.8);
      world.tick(state.elapsed, (record) => {
        emit({ type: 'sound', name: 'sprout', family: record.family, stage: record.stage });
        emit({ type: 'grow', x: record.x, y: record.y, z: record.z, stage: record.stage });
      });
      deposit(player);
      if (state.clock <= 0) {
        state.mode = MODE.LOST;
        emit({ type: 'sound', name: 'lose' });
      }
    },
    pause() {
      if (state.mode === MODE.PLAY) state.mode = MODE.PAUSED;
    },
    resume() {
      if (state.mode === MODE.PAUSED) state.mode = MODE.PLAY;
    },
    goalPerFamily: GOAL_PER_FAMILY,
    // Exposed for the HUD's labels.
    seeds: state.seeds,
    blocks: state.blocks,
    carried,
    delivered,
    growthOf,
    GROWTH,
  };
}
