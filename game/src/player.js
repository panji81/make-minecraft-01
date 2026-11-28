// player.js: the body you walk around in. A box against the voxels, moved one axis at a time,
// with mouse look, gravity, a jump and a sprint. Also the raycast that finds the block under the
// crosshair: the same walk of the grid in both directions the game asks about (break and plant).

import { BLOCKS, REACH, WORLD_X, WORLD_Y, WORLD_Z } from './config.js';

export const PLAYER_WIDTH = 0.6;
export const PLAYER_HEIGHT = 1.78;
export const EYE_HEIGHT = 1.66;

const GRAVITY = 27;
const JUMP = 8.7;
const WALK = 4.5;
const SPRINT = 7.2;
const ACCEL_GROUND = 14;
const ACCEL_AIR = 4;

/** Whether the player's box at this position overlaps a solid block. */
function collides(world, x, y, z) {
  const half = PLAYER_WIDTH / 2;
  const minX = Math.floor(x - half);
  const maxX = Math.floor(x + half - 1e-6);
  const minY = Math.floor(y);
  const maxY = Math.floor(y + PLAYER_HEIGHT - 1e-6);
  const minZ = Math.floor(z - half);
  const maxZ = Math.floor(z + half - 1e-6);
  for (let by = minY; by <= maxY; by++) {
    for (let bz = minZ; bz <= maxZ; bz++) {
      for (let bx = minX; bx <= maxX; bx++) {
        if (world.isSolid(bx, by, bz)) return true;
      }
    }
  }
  return false;
}

/**
 * A grid walk from the eye along `dir`, stopping at the first block that is not air. Returns the
 * hit block, the face it was entered through, and the empty cell in front of that face.
 */
export function raycast(world, origin, dir, maxDistance = REACH) {
  let x = Math.floor(origin[0]);
  let y = Math.floor(origin[1]);
  let z = Math.floor(origin[2]);
  const stepX = dir[0] > 0 ? 1 : dir[0] < 0 ? -1 : 0;
  const stepY = dir[1] > 0 ? 1 : dir[1] < 0 ? -1 : 0;
  const stepZ = dir[2] > 0 ? 1 : dir[2] < 0 ? -1 : 0;
  const invX = stepX !== 0 ? Math.abs(1 / dir[0]) : Infinity;
  const invY = stepY !== 0 ? Math.abs(1 / dir[1]) : Infinity;
  const invZ = stepZ !== 0 ? Math.abs(1 / dir[2]) : Infinity;

  const boundX = stepX > 0 ? x + 1 - origin[0] : origin[0] - x;
  const boundY = stepY > 0 ? y + 1 - origin[1] : origin[1] - y;
  const boundZ = stepZ > 0 ? z + 1 - origin[2] : origin[2] - z;
  let tMaxX = stepX !== 0 ? boundX * invX : Infinity;
  let tMaxY = stepY !== 0 ? boundY * invY : Infinity;
  let tMaxZ = stepZ !== 0 ? boundZ * invZ : Infinity;

  let normal = [0, 0, 0];
  let distance = 0;
  let entered = null;
  for (let guard = 0; guard < 256; guard++) {
    const id = world.get(x, y, z);
    if (id !== 0) {
      if (x < 0 || y < 0 || z < 0 || x >= WORLD_X || y >= WORLD_Y || z >= WORLD_Z) return null;
      return {
        x,
        y,
        z,
        id,
        normal,
        /** The empty cell just in front of the hit face: where a block would go. */
        place: [x + normal[0], y + normal[1], z + normal[2]],
        distance: entered ?? 0,
      };
    }
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX;
      distance = tMaxX;
      tMaxX += invX;
      normal = [-stepX, 0, 0];
    } else if (tMaxY < tMaxZ) {
      y += stepY;
      distance = tMaxY;
      tMaxY += invY;
      normal = [0, -stepY, 0];
    } else {
      z += stepZ;
      distance = tMaxZ;
      tMaxZ += invZ;
      normal = [0, 0, -stepZ];
    }
    entered = distance;
    if (distance > maxDistance) return null;
  }
  return null;
}

export function createPlayer(world, spawn) {
  const player = {
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: spawn.yaw,
    pitch: spawn.pitch,
    onGround: false,
    bob: 0,
    eye() {
      return [this.x, this.y + EYE_HEIGHT, this.z];
    },
    forward() {
      const cp = Math.cos(this.pitch);
      return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
    },
    camera(fov) {
      const eye = this.eye();
      return { x: eye[0], y: eye[1], z: eye[2], forward: this.forward(), fov };
    },
    applyLook(dx, dy, sensitivity) {
      this.yaw -= dx * sensitivity;
      this.pitch -= dy * sensitivity;
      const limit = Math.PI / 2 - 0.01;
      if (this.pitch > limit) this.pitch = limit;
      if (this.pitch < -limit) this.pitch = -limit;
      if (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
      if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;
    },
    /** Moves the body; returns true when a step landed (for footstep sound). */
    update(dt, input, speedScale = 1) {
      const forwardInput = (input.held('KeyW', 'ArrowUp') ? 1 : 0) - (input.held('KeyS', 'ArrowDown') ? 1 : 0);
      const strafe = (input.held('KeyD', 'ArrowRight') ? 1 : 0) - (input.held('KeyA', 'ArrowLeft') ? 1 : 0);
      const sprint = input.held('ShiftLeft', 'ShiftRight');
      const speed = (sprint ? SPRINT : WALK) * speedScale;

      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      // Forward is (-sin yaw, 0, -cos yaw); right is (cos yaw, 0, -sin yaw).
      let wishX = -sin * forwardInput + cos * strafe;
      let wishZ = -cos * forwardInput - sin * strafe;
      const wishLen = Math.hypot(wishX, wishZ);
      if (wishLen > 0) {
        wishX = (wishX / wishLen) * speed;
        wishZ = (wishZ / wishLen) * speed;
      }
      const accel = (this.onGround ? ACCEL_GROUND : ACCEL_AIR) * dt;
      this.vx += (wishX - this.vx) * Math.min(1, accel);
      this.vz += (wishZ - this.vz) * Math.min(1, accel);
      if (this.onGround && wishLen === 0) {
        const damping = Math.max(0, 1 - 12 * dt);
        this.vx *= damping;
        this.vz *= damping;
      }

      if (this.onGround && input.held('Space')) {
        this.vy = JUMP;
        this.onGround = false;
      }
      this.vy -= GRAVITY * dt;
      if (this.vy < -42) this.vy = -42;

      const wasOnGround = this.onGround;
      this.onGround = false;
      this.moveAxis(0, this.vx * dt);
      this.moveAxis(2, this.vz * dt);
      this.moveAxis(1, this.vy * dt);

      const horizontal = Math.hypot(this.vx, this.vz);
      if (this.onGround && horizontal > 0.6) this.bob += dt * horizontal * 1.9;
      const landed = !wasOnGround && this.onGround;
      return { landed, stride: this.onGround && horizontal > 0.6 ? this.bob : null };
    },
    moveAxis(axis, delta) {
      if (delta === 0) return;
      const steps = Math.ceil(Math.abs(delta) / 0.2);
      const step = delta / steps;
      for (let i = 0; i < steps; i++) {
        const nx = this.x + (axis === 0 ? step : 0);
        const ny = this.y + (axis === 1 ? step : 0);
        const nz = this.z + (axis === 2 ? step : 0);
        if (collides(world, nx, ny, nz)) {
          if (axis === 1) {
            if (step < 0) this.onGround = true;
            this.vy = 0;
          } else if (axis === 0) {
            this.vx = 0;
          } else {
            this.vz = 0;
          }
          return;
        }
        this.x = nx;
        this.y = ny;
        this.z = nz;
      }
    },
    /** Is the body standing in a block? Used when the world changes under the player. */
    stuck() {
      return collides(world, this.x, this.y, this.z);
    },
    nudgeUp() {
      if (this.stuck()) this.y = Math.floor(this.y) + 1.05;
    },
  };
  return player;
}

/** Whether a block id can be aimed at (anything but air). */
export const isTargetable = (id) => BLOCKS[id].shape !== 'none';
