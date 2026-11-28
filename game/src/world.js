// world.js: the valley itself. A flat typed array of block ids, a generator that carves the
// bowl of hills, mistpines, wild blooms and the Stoneheart shrine, chunk dirty flags for the
// renderer, and the growth clock that turns planted seeds into blooms over time.

import {
  AIR,
  B,
  BLOCKS,
  CHUNK,
  GROWTH,
  GROW_STEP_SECONDS,
  SEEDS,
  SHRINE_RADIUS,
  WORLD_X,
  WORLD_Y,
  WORLD_Z,
  growthOf,
} from './config.js';
import { createRandom, fbm } from './random.js';

export const CHUNKS_X = Math.ceil(WORLD_X / CHUNK);
export const CHUNKS_Z = Math.ceil(WORLD_Z / CHUNK);

/** The flat index of a cell. Hot: the mesher and physics call it a great many times. */
export const indexOf = (x, y, z) => (y * WORLD_Z + z) * WORLD_X + x;

export const chunkKey = (cx, cz) => `${cx},${cz}`;

/** The ground height the generator aims for at a column, walls included: a bowl you cannot fall out of. */
function columnHeight(x, z, seed) {
  const wide = fbm(x, z, 54, seed, 4);
  const fine = fbm(x, z, 15, seed + 101, 3);
  let h = 18 + wide * 12 + fine * 5;
  const dx = Math.abs(x - WORLD_X / 2 + 0.5);
  const dz = Math.abs(z - WORLD_Z / 2 + 0.5);
  const r = Math.sqrt(dx * dx + dz * dz) / (WORLD_X / 2);
  if (r > 0.7) {
    const t = (r - 0.7) / 0.3;
    h += t * t * 44;
  }
  // The shrine sits on a levelled shelf at the heart of the valley.
  const plaza = Math.hypot(x - WORLD_X / 2, z - WORLD_Z / 2);
  const target = PLAZA_Y;
  if (plaza < 11) {
    const k = Math.min(1, Math.max(0, (11 - plaza) / 5));
    const smooth = k * k * (3 - 2 * k);
    h = h * (1 - smooth) + target * smooth;
  }
  return Math.max(3, Math.min(WORLD_Y - 4, Math.round(h)));
}

export const PLAZA_Y = 27;

/** The open ground (air) above a column, for scattering things. */
function surfaceY(blocks, x, z) {
  for (let y = WORLD_Y - 2; y > 0; y--) {
    if (blocks[indexOf(x, y, z)] !== AIR) return y;
  }
  return 0;
}

/** Which seed family a spot belongs to, or -1 for none: meadow, sand flat, or high ridge. */
export function familyAt(groundId, y) {
  if (groundId === B.SAND) return 1;
  if (y >= 30) return 2;
  if (groundId === B.TURF || groundId === B.SOIL) return 0;
  return -1;
}

export function createWorld(seed) {
  const blocks = new Uint8Array(WORLD_X * WORLD_Y * WORLD_Z);
  const dirty = new Set();
  /** Planted growth: { x, y, z, family, stage, nextAt }. */
  const plants = new Map();
  const random = createRandom(seed);
  const plantKey = (x, y, z) => `${x},${y},${z}`;

  const get = (x, y, z) => {
    if (x < 0 || z < 0 || y < 0 || x >= WORLD_X || z >= WORLD_Z || y >= WORLD_Y) return AIR;
    return blocks[indexOf(x, y, z)];
  };

  const isSolid = (x, y, z) => BLOCKS[get(x, y, z)].solid;

  const markChunk = (x, z) => {
    dirty.add(chunkKey(Math.floor(x / CHUNK), Math.floor(z / CHUNK)));
  };

  /** Writes a block and dirties every chunk whose mesh can see it. */
  const set = (x, y, z, id) => {
    if (x < 0 || z < 0 || y < 0 || x >= WORLD_X || z >= WORLD_Z || y >= WORLD_Y) return;
    const i = indexOf(x, y, z);
    if (blocks[i] === id) return;
    blocks[i] = id;
    markChunk(x, z);
    // A cell on a chunk border shows in the neighbouring mesh too.
    const lx = x % CHUNK;
    const lz = z % CHUNK;
    if (lx === 0) markChunk(x - 1, z);
    if (lx === CHUNK - 1) markChunk(x + 1, z);
    if (lz === 0) markChunk(x, z - 1);
    if (lz === CHUNK - 1) markChunk(x, z + 1);
    if (lx === 0 && lz === 0) markChunk(x - 1, z - 1);
    if (lx === 0 && lz === CHUNK - 1) markChunk(x - 1, z + 1);
    if (lx === CHUNK - 1 && lz === 0) markChunk(x + 1, z - 1);
    if (lx === CHUNK - 1 && lz === CHUNK - 1) markChunk(x + 1, z + 1);
  };

  // -------------------------------------------------------------- generation

  const heights = new Int16Array(WORLD_X * WORLD_Z);

  for (let z = 0; z < WORLD_Z; z++) {
    for (let x = 0; x < WORLD_X; x++) {
      const h = columnHeight(x, z, seed);
      heights[z * WORLD_X + x] = h;
      const top = h >= 21 ? B.TURF : B.SAND;
      for (let y = 0; y <= h; y++) {
        let id;
        if (y === h) id = top;
        else if (y > h - 4) id = h >= 21 ? B.SOIL : B.SAND;
        else if (y > h - 13) id = B.STONE;
        else id = B.DEEPSTONE;
        blocks[indexOf(x, y, z)] = id;
      }
    }
  }

  const cleared = new Set();

  /** Leaves and trunks: a mistpine is a bare stem with three shrinking plates of needles. */
  function plantMistpine(x, z) {
    const groundY = heights[z * WORLD_X + x];
    const trunk = 4 + random.int(3);
    for (let i = 1; i <= trunk; i++) {
      if (groundY + i < WORLD_Y) blocks[indexOf(x, groundY + i, z)] = B.TRUNK;
    }
    const crownY = groundY + trunk;
    for (let layer = 0; layer < 3; layer++) {
      const radius = layer === 0 ? 2 : 1;
      const y = crownY - layer;
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.abs(dx) === radius && Math.abs(dz) === radius && radius > 1) continue;
          const bx = x + dx;
          const bz = z + dz;
          if (bx < 0 || bz < 0 || bx >= WORLD_X || bz >= WORLD_Z || y >= WORLD_Y) continue;
          if (blocks[indexOf(bx, y, bz)] === AIR) blocks[indexOf(bx, y, bz)] = B.CANOPY;
        }
      }
    }
    if (crownY + 1 < WORLD_Y) blocks[indexOf(x, crownY + 1, z)] = B.CANOPY;
  }

  // Mistpines favour the middle slopes.
  for (let attempt = 0; attempt < 900; attempt++) {
    const x = 3 + random.int(WORLD_X - 6);
    const z = 3 + random.int(WORLD_Z - 6);
    const h = heights[z * WORLD_X + x];
    const plaza = Math.hypot(x - WORLD_X / 2, z - WORLD_Z / 2);
    if (h <= 20 || h >= 31 || plaza < 13) continue;
    const key = `${x},${z}`;
    if (cleared.has(key)) continue;
    let crowded = false;
    for (let dz = -3; dz <= 3 && !crowded; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        if (cleared.has(`${x + dx},${z + dz}`)) {
          crowded = true;
          break;
        }
      }
    }
    if (crowded) continue;
    cleared.add(key);
    plantMistpine(x, z);
  }

  // Skyshards: clusters of pale crystal on and above the high rock.
  for (let attempt = 0; attempt < 420; attempt++) {
    const x = 2 + random.int(WORLD_X - 4);
    const z = 2 + random.int(WORLD_Z - 4);
    const h = heights[z * WORLD_X + x];
    if (h < 27) continue;
    const n = 1 + random.int(3);
    for (let i = 0; i < n; i++) {
      const y = h + 1 + i;
      if (y >= WORLD_Y) break;
      blocks[indexOf(x, y, z)] = B.SHARD;
      if (random.float() < 0.5) {
        const nx = Math.max(0, Math.min(WORLD_X - 1, x + (random.int(3) - 1)));
        const nz = Math.max(0, Math.min(WORLD_Z - 1, z + (random.int(3) - 1)));
        if (blocks[indexOf(nx, h + 1, nz)] === AIR) blocks[indexOf(nx, h + 1, nz)] = B.SHARD;
      }
    }
  }

  // Wild blooms, a scarce handful per family: enough to start, never enough to finish.
  const wildPlaced = [0, 0, 0];
  const wildQuota = [7, 7, 7];
  for (let attempt = 0; attempt < 4000; attempt++) {
    if (wildPlaced[0] >= wildQuota[0] && wildPlaced[1] >= wildQuota[1] && wildPlaced[2] >= wildQuota[2]) break;
    const x = 4 + random.int(WORLD_X - 8);
    const z = 4 + random.int(WORLD_Z - 8);
    if (Math.hypot(x - WORLD_X / 2, z - WORLD_Z / 2) < 13) continue;
    const h = heights[z * WORLD_X + x];
    const ground = blocks[indexOf(x, h, z)];
    const family = familyAt(ground, h);
    if (family < 0 || wildPlaced[family] >= wildQuota[family]) continue;
    const y = h + 1;
    if (blocks[indexOf(x, y, z)] !== AIR) continue;
    blocks[indexOf(x, y, z)] = GROWTH[family].stages[2];
    wildPlaced[family]++;
  }

  // -------------------------------------------------------------- the Stoneheart
  const cx = Math.floor(WORLD_X / 2);
  const cz = Math.floor(WORLD_Z / 2);

  function buildShrine() {
    for (let dz = -6; dz <= 6; dz++) {
      for (let dx = -6; dx <= 6; dx++) {
        const d = Math.hypot(dx, dz);
        if (d > 6.4) continue;
        const x = cx + dx;
        const z = cz + dz;
        for (let y = PLAZA_Y + 1; y < WORLD_Y; y++) blocks[indexOf(x, y, z)] = AIR;
        blocks[indexOf(x, PLAZA_Y, z)] = d <= 4.2 ? B.SHRINE_STONE : B.STONE;
      }
    }
    // Four lantern pillars around a glowing heart.
    const pillars = [
      [-4, -4],
      [4, -4],
      [-4, 4],
      [4, 4],
    ];
    for (const [dx, dz] of pillars) {
      const x = cx + dx;
      const z = cz + dz;
      blocks[indexOf(x, PLAZA_Y + 1, z)] = B.SHRINE_STONE;
      blocks[indexOf(x, PLAZA_Y + 2, z)] = B.SHRINE_STONE;
      blocks[indexOf(x, PLAZA_Y + 3, z)] = B.SHARD;
    }
    for (let y = 1; y <= 3; y++) blocks[indexOf(cx, PLAZA_Y + y, cz)] = B.SHRINE_CORE;
    // A stepping ring of hearthstone, and a rim of turf so the shelf blends in.
    for (let dz = -7; dz <= 7; dz++) {
      for (let dx = -7; dx <= 7; dx++) {
        const d = Math.hypot(dx, dz);
        if (d < 6.4 || d > 7.2) continue;
        const x = cx + dx;
        const z = cz + dz;
        blocks[indexOf(x, PLAZA_Y, z)] = B.SHRINE_STONE;
        for (let y = PLAZA_Y + 1; y < PLAZA_Y + 4; y++) blocks[indexOf(x, y, z)] = AIR;
      }
    }
  }
  buildShrine();

  // -------------------------------------------------------------- growth clock

  /** Plants a seed family at a cell, if the cell is free and the ground under it is solid. */
  function plantSeed(x, y, z, family) {
    if (get(x, y, z) !== AIR) return false;
    if (!isSolid(x, y - 1, z)) return false;
    set(x, y, z, GROWTH[family].stages[0]);
    plants.set(plantKey(x, y, z), { x, y, z, family, stage: 0, nextAt: now + GROW_STEP_SECONDS });
    return true;
  }

  /** Removes the growth record at a cell, if any, and returns it. */
  function takePlant(x, y, z) {
    const key = plantKey(x, y, z);
    const record = plants.get(key);
    if (record) plants.delete(key);
    return record ?? null;
  }

  /** Advances every planted seed whose next stage is due. Returns how many advanced. */
  function grow(now, onGrow) {
    let advanced = 0;
    for (const record of plants.values()) {
      if (record.stage >= 2 || now < record.nextAt) continue;
      record.stage += 1;
      record.nextAt = now + GROW_STEP_SECONDS;
      const stageBlock = GROWTH[record.family].stages[record.stage];
      if (get(record.x, record.y, record.z) === GROWTH[record.family].stages[record.stage - 1]) {
        set(record.x, record.y, record.z, stageBlock);
        advanced++;
        if (onGrow) onGrow(record);
      } else {
        // Something replaced the plant (or it was broken without us noticing): forget it.
        plants.delete(plantKey(record.x, record.y, record.z));
      }
    }
    return advanced;
  }

  /** How close a stage is to its next growth, 0..1, for the HUD and for shimmer. */
  function growthProgress(x, y, z, now) {
    const record = plants.get(plantKey(x, y, z));
    if (!record || record.stage >= 2) return 1;
    const span = GROW_STEP_SECONDS;
    return Math.max(0, Math.min(1, 1 - (record.nextAt - now) / span));
  }

  let now = 0;

  return {
    seed,
    blocks,
    heights,
    plants,
    center: { x: cx, y: PLAZA_Y, z: cz },
    get,
    set,
    isSolid,
    markChunk,
    surfaceY: (x, z) => surfaceY(blocks, x, z),
    consumeDirty() {
      const list = [...dirty];
      dirty.clear();
      return list;
    },
    get dirtyCount() {
      return dirty.size;
    },
    /** Called once a frame by the game loop with the running clock, in seconds. */
    tick(clock, onGrow) {
      now = clock;
      grow(clock, onGrow);
    },
    plantSeed,
    takePlant,
    growthProgress,
    familyAt,
    isGrowth(id) {
      return growthOf(id) !== null;
    },
    seedNames: SEEDS.map((s) => s.name),
    shrineRadius: SHRINE_RADIUS,
  };
}
