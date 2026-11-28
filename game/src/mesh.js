// mesh.js: turns one chunk of blocks into triangles. Cube faces are emitted only where a
// neighbour lets them show, each corner darkened by its own ambient occlusion, and each cell
// given a little grain so the flat colours read as material rather than plastic. Growth blocks
// are drawn as crossed blades instead of cubes, so a field of blooms looks like a field.

import { AIR, BLOCKS, CHUNK, WORLD_Y, growthOf } from './config.js';

/** The six cube faces: which axis they face, and their four corners counter-clockwise from outside. */
const FACES = [
  { axis: 0, dir: 1, shade: 0.86, corners: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { axis: 0, dir: -1, shade: 0.86, corners: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]] },
  { axis: 1, dir: 1, shade: 1.0, corners: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
  { axis: 1, dir: -1, shade: 0.55, corners: [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]] },
  { axis: 2, dir: 1, shade: 0.74, corners: [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]] },
  { axis: 2, dir: -1, shade: 0.74, corners: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
];

/** AO brightness by how many of the three neighbouring cells are filled: 0, 1, 2, or both sides. */
const AO_LEVEL = [1.0, 0.86, 0.7, 0.52];

/** A cheap stable jitter in [0.93, 1.07) from a cell and a face, so neighbouring blocks differ a little. */
function grain(x, y, z) {
  let h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return 0.93 + (((h ^ (h >>> 16)) >>> 0) / 4294967296) * 0.14;
}

const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

/**
 * The geometry of one chunk: `positions` (3 floats per vertex), `colours` (rgb + light, 4 bytes per
 * vertex; the shader doubles the light byte so a bloom can glow past white) and `indices`.
 */
export function buildChunk(world, cx, cz) {
  const positions = [];
  const colours = [];
  const indices = [];
  const ox = cx * CHUNK;
  const oz = cz * CHUNK;
  const get = world.get;
  const opaque = (id) => id !== AIR && BLOCKS[id].shape === 'cube';

  const vertex = (px, py, pz, r, g, b, light) => {
    positions.push(px, py, pz);
    colours.push(clampByte(r), clampByte(g), clampByte(b), clampByte(light));
    return positions.length / 3 - 1;
  };

  const quad = (a, b, c, d) => {
    indices.push(a, b, c, a, c, d);
  };

  for (let y = 0; y < WORLD_Y; y++) {
    for (let z = oz; z < oz + CHUNK; z++) {
      for (let x = ox; x < ox + CHUNK; x++) {
        const id = get(x, y, z);
        if (id === AIR) continue;
        const block = BLOCKS[id];

        if (block.shape === 'cross') {
          const growth = growthOf(id);
          const stage = growth ? growth.stage : 2;
          const tall = stage === 0 ? 0.5 : stage === 1 ? 0.82 : 1.0;
          const inset = stage === 0 ? 0.28 : stage === 1 ? 0.18 : 0.1;
          const light = block.light;
          const shade = 0.98;
          const jitter = grain(x, y, z);
          const brightness = light * shade * jitter * 255;
          const [r, g, b] = block.color;
          const bladeTop = stage === 2 ? 0.06 : 0.0;
          const w = inset;
          const quads = [
            [[x + w, y + bladeTop, z + w], [x + 1 - w, y + bladeTop, z + 1 - w]],
            [[x + 1 - w, y + bladeTop, z + w], [x + w, y + bladeTop, z + 1 - w]],
          ];
          for (const [[ax, ay, az], [bx, by, bz]] of quads) {
            const p0 = vertex(ax, ay, az, r, g, b, brightness);
            const p1 = vertex(ax, ay + tall, az, r, g, b, brightness);
            const p2 = vertex(bx, by + tall, bz, r, g, b, brightness);
            const p3 = vertex(bx, by, bz, r, g, b, brightness);
            indices.push(p0, p1, p2, p0, p2, p3, p0, p2, p1, p0, p3, p2);
          }
          continue;
        }

        const [cr, cg, cb] = block.color;
        const jitter = grain(x, y, z) * (block.light / 0.5);

        for (let f = 0; f < 6; f++) {
          const face = FACES[f];
          const nx = x + (face.axis === 0 ? face.dir : 0);
          const ny = y + (face.axis === 1 ? face.dir : 0);
          const nz = z + (face.axis === 2 ? face.dir : 0);
          if (opaque(get(nx, ny, nz))) continue;

          const base = positions.length / 3;
          const cornerA = [0, 0, 0, 0];
          const t1 = (face.axis + 1) % 3;
          const t2 = (face.axis + 2) % 3;
          for (let c = 0; c < 4; c++) {
            const corner = face.corners[c];
            const s1 = corner[t1] === 0 ? -1 : 1;
            const s2 = corner[t2] === 0 ? -1 : 1;
            const side1 = [nx, ny, nz];
            const side2 = [nx, ny, nz];
            const corner3 = [nx, ny, nz];
            side1[t1] += s1;
            side2[t2] += s2;
            corner3[t1] += s1;
            corner3[t2] += s2;
            const o1 = opaque(get(side1[0], side1[1], side1[2]));
            const o2 = opaque(get(side2[0], side2[1], side2[2]));
            const o3 = opaque(get(corner3[0], corner3[1], corner3[2]));
            const ao = AO_LEVEL[o1 && o2 ? 3 : o1 + o2 + o3];
            cornerA[c] = ao;
            const light = face.shade * ao * jitter * 255;
            vertex(x + corner[0], y + corner[1], z + corner[2], cr, cg, cb, light);
          }
          // Split the quad along its brighter diagonal so the shading follows the occlusion.
          if (cornerA[0] + cornerA[2] > cornerA[1] + cornerA[3]) {
            indices.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
          } else {
            quad(base, base + 1, base + 2, base + 3);
          }
        }
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    colours: new Uint8Array(colours),
    indices: new Uint32Array(indices),
    vertexCount: positions.length / 3,
    faceCount: indices.length / 6,
  };
}
