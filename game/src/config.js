// config.js: Seedfall's fixed numbers, its block registry and its three seed families.
// Everything the rest of the game agrees on lives here: world size, block ids, colours,
// growth timings, the goal and the dusk clock.

export const WORLD_X = 128;
export const WORLD_Z = 128;
export const WORLD_Y = 64;
export const CHUNK = 16;

/** Player reach in blocks, and the radius that lets the Stoneheart drink your blooms. */
export const REACH = 6.5;
export const SHRINE_RADIUS = 3.4;

/** Growth clock: a planted seed becomes a bud, then a harvestable bloom. */
export const GROW_STEP_SECONDS = 7;
/** How long the valley holds its light before dusk falls (real seconds). */
export const DUSK_SECONDS = 480;
/** Blooms the Stoneheart wants of each family. */
export const GOAL_PER_FAMILY = 15;
/** Blocks a harvest yields, and seeds it returns, per family (index matches SEEDS). */
export const HARVEST_BLOCKS = [5, 5, 5];
export const HARVEST_SEEDS = [2, 2, 2];
/** Seeds the player starts the day with, per family. */
export const START_SEEDS = [3, 3, 3];

// ---------------------------------------------------------------- blocks

export const AIR = 0;

/** The registry: index is the block id, and every entry describes how the mesher paints it. */
export const BLOCKS = [];

function defineBlock(spec) {
  BLOCKS.push({
    name: 'block',
    color: [255, 255, 255],
    /** Per-face brightness multipliers for a cube: [top, +x/-x, +z/-z, bottom]. */
    shade: [1, 0.83, 0.72, 0.58],
    solid: true,
    shape: 'cube',
    light: 0.5,
    placeable: false,
    unbreakable: false,
    ...spec,
  });
  return BLOCKS.length - 1;
}

export const B = {};

B.AIR = defineBlock({ name: 'air', solid: false, shape: 'none', placeable: false });

B.TURF = defineBlock({ name: 'Turf', color: [122, 162, 92], shade: [1, 0.8, 0.7, 0.55] });
B.SOIL = defineBlock({ name: 'Soil', color: [124, 94, 66] });
B.STONE = defineBlock({ name: 'Greyrock', color: [126, 127, 134] });
B.DEEPSTONE = defineBlock({ name: 'Deeprock', color: [88, 88, 106] });
B.SAND = defineBlock({ name: 'Pale Sand', color: [214, 197, 148] });
B.TRUNK = defineBlock({ name: 'Mistpine Trunk', color: [104, 78, 58] });
B.CANOPY = defineBlock({ name: 'Mistneedles', color: [128, 176, 158], shade: [1, 0.86, 0.76, 0.6] });
B.SHARD = defineBlock({ name: 'Skyshard', color: [150, 224, 248], light: 0.85 });
B.SHRINE_STONE = defineBlock({ name: 'Hearthstone', color: [208, 200, 180], unbreakable: true });
B.SHRINE_CORE = defineBlock({ name: 'Stoneheart', color: [255, 210, 132], light: 1.75, unbreakable: true });
B.RUBBLE = defineBlock({ name: 'Rubble Block', color: [152, 143, 130], placeable: true });

/** The three seed families. Order is the hotbar's order. */
export const SEEDS = [
  {
    key: 'moss',
    name: 'Mossheart',
    colour: [186, 248, 128],
    stem: [104, 154, 92],
    zone: 'meadow',
    zoneHint: 'meadows and low hills',
  },
  {
    key: 'glass',
    name: 'Glasswing',
    colour: [126, 224, 255],
    stem: [96, 148, 158],
    zone: 'pools',
    zoneHint: 'pale sand flats',
  },
  {
    key: 'cinder',
    name: 'Cindercap',
    colour: [255, 128, 76],
    stem: [156, 104, 74],
    zone: 'ridges',
    zoneHint: 'high ridges',
  },
];

/**
 * Growth blocks, one per family and stage:
 *   stage 0  a seedling   (a cross of stem)
 *   stage 1  a bud        (a cross, taller and tipped with colour)
 *   stage 2  a bloom      (a glowing cross, harvestable)
 * Each family also owns one placeable building block.
 */
export const GROWTH = SEEDS.map((seed) => {
  const stages = [
    defineBlock({ name: `${seed.name} Seedling`, color: seed.stem, shape: 'cross', solid: false, light: 0.55 }),
    defineBlock({ name: `${seed.name} Bud`, color: seed.colour, shade: [1, 0.85, 0.75, 0.6], shape: 'cross', solid: false, light: 0.7 }),
    defineBlock({ name: `${seed.name} Bloom`, color: seed.colour, shade: [1, 0.9, 0.8, 0.7], shape: 'cross', solid: false, light: 1.55 }),
  ];
  return { ...seed, stages, growthBase: stages[0] };
});

export const SEED_BLOCK = GROWTH.map((g) => g.stages[0]);

/** The family each growth block belongs to, or -1: { family, stage } for a growth block id. */
export function growthOf(id) {
  for (let f = 0; f < GROWTH.length; f++) {
    const s = GROWTH[f].stages.indexOf(id);
    if (s >= 0) return { family: f, stage: s };
  }
  return null;
}

/** The placeable blocks the hotbar offers, in slot order after the three seed packets. */
export const MATERIALS = [
  { key: 'rubble', name: 'Rubble', block: B.RUBBLE, icon: [152, 143, 130], from: 'mined ground' },
  { key: 'moss', name: 'Moss Brick', block: defineBlock({ name: 'Moss Brick', color: [138, 190, 104], placeable: true }), icon: [138, 190, 104], from: 'Mossheart blooms' },
  { key: 'glass', name: 'Glass Tile', block: defineBlock({ name: 'Glass Tile', color: [132, 202, 218], placeable: true }), icon: [132, 202, 218], from: 'Glasswing blooms' },
  { key: 'cinder', name: 'Cinder Brick', block: defineBlock({ name: 'Cinder Brick', color: [214, 112, 74], placeable: true }), icon: [214, 112, 74], from: 'Cindercap blooms' },
];

/** How broken ground turns into Rubble: every natural block yields one. */
export function rubbingYield(id) {
  return id === B.TURF || id === B.SOIL || id === B.STONE || id === B.DEEPSTONE || id === B.SAND || id === B.TRUNK || id === B.CANOPY || id === B.SHARD;
}

// ---------------------------------------------------------------- sky

/** Day palette (noon) and dusk palette, blended as the clock runs down. */
export const SKY_DAY = { top: [96, 148, 214], horizon: [196, 214, 228], sun: [255, 248, 224] };
export const SKY_DUSK = { top: [64, 58, 110], horizon: [246, 150, 108], sun: [255, 196, 140] };

/** Per-frame fog: how far you can see before the sky takes over. */
export const FOG_NEAR = 34;
export const FOG_FAR = 112;
