// random.js: deterministic randomness for the valley. One seed in, the same valley out,
// on every machine: a small xorshift generator and smooth value noise built on it.

/** A small, fast, well-mixed 32-bit generator (xorshift32), seeded with any integer. */
export function createRandom(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  const next = () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state;
  };
  return {
    /** A float in [0, 1). */
    float: () => next() / 4294967296,
    /** An integer in [0, n). */
    int: (n) => Math.floor((next() / 4294967296) * n),
    /** A float in [-1, 1). */
    signed: () => (next() / 4294967296) * 2 - 1,
    pick: (list) => list[Math.floor((next() / 4294967296) * list.length)],
    /** A fresh integer, for handing to another generator. */
    nextSeed: () => next(),
  };
}

/** A hash of an integer cell to [0, 1): stable, no table, no allocation. */
export function hash2(x, z, seed) {
  let h = (x * 374761393 + z * 668265263 + seed * 2246822519) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

/** Smooth value noise in [0, 1) over a grid of `period`-wide cells. */
export function valueNoise(x, z, period, seed) {
  const gx = x / period;
  const gz = z / period;
  const x0 = Math.floor(gx);
  const z0 = Math.floor(gz);
  const fx = smooth(gx - x0);
  const fz = smooth(gz - z0);
  const a = hash2(x0, z0, seed);
  const b = hash2(x0 + 1, z0, seed);
  const c = hash2(x0, z0 + 1, seed);
  const d = hash2(x0 + 1, z0 + 1, seed);
  const top = a + (b - a) * fx;
  const bottom = c + (d - c) * fx;
  return top + (bottom - top) * fz;
}

/** Layered noise: `octaves` passes, each twice as fine and half as strong, in [0, 1). */
export function fbm(x, z, period, seed, octaves = 4) {
  let sum = 0;
  let weight = 0;
  let amp = 0.5;
  let p = period;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x, z, p, seed + i * 7919) * amp;
    weight += amp;
    amp *= 0.5;
    p *= 0.5;
  }
  return sum / weight;
}
