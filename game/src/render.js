// render.js: the whole picture. A small WebGL2 renderer: one shader paints the valley's chunk
// meshes with distance fog, another paints the sky as a gradient with a low sun, and a third
// outlines the block you are aiming at. No textures: every surface's colour comes from its block.

import { CHUNK, FOG_FAR, FOG_NEAR, SKY_DAY, SKY_DUSK, WORLD_X, WORLD_Z } from './config.js';
import { mat4Invert, mat4LookAt, mat4Multiply, mat4Perspective } from './mat4.js';
import { buildChunk } from './mesh.js';

const CHUNK_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aCol;
uniform mat4 uViewProj;
uniform vec3 uCamPos;
out vec3 vColor;
out float vDist;
void main() {
  // The light byte is doubled so a bloom's glow can run past white and bloom in the eye.
  vColor = aCol.rgb * (aCol.a * 2.0);
  vDist = length(aPos - uCamPos);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const CHUNK_FRAG = `#version 300 es
precision highp float;
in vec3 vColor;
in float vDist;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
out vec4 outColor;
void main() {
  float f = clamp((vDist - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  f = f * f * (3.0 - 2.0 * f);
  vec3 c = mix(vColor, uFogColor, f);
  outColor = vec4(c, 1.0);
}`;

const SKY_VERT = `#version 300 es
out vec3 vDir;
uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vec4 clip = vec4(p * 2.0 - 1.0, 0.999, 1.0);
  vec4 world = uInvViewProj * clip;
  vDir = world.xyz / world.w - uCamPos;
  gl_Position = clip;
}`;

const SKY_FRAG = `#version 300 es
precision highp float;
in vec3 vDir;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
out vec4 outColor;
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -1.0, 1.0);
  vec3 col = mix(uHorizon, uTop, smoothstep(-0.02, 0.62, h));
  // Below the horizon, settle into a soft haze so the world edge reads as distance, not void.
  col = mix(col, uHorizon * 0.82, smoothstep(0.0, -0.35, h));
  float sun = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * pow(sun, 320.0) * 1.6;
  col += uSunColor * pow(sun, 12.0) * 0.16;
  col += uSunColor * pow(sun, 2.0) * 0.05;
  outColor = vec4(col, 1.0);
}`;

const LINE_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uViewProj;
uniform vec3 uOffset;
uniform float uScale;
void main() {
  gl_Position = uViewProj * vec4(aPos * uScale + uOffset, 1.0);
}`;

const LINE_FRAG = `#version 300 es
precision highp float;
uniform vec3 uColor;
out vec4 outColor;
void main() {
  outColor = vec4(uColor, 1.0);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`shader: ${log}`);
  }
  return shader;
}

function program(gl, vertSource, fragSource) {
  const prog = gl.createProgram();
  const vert = compile(gl, gl.VERTEX_SHADER, vertSource);
  const frag = compile(gl, gl.FRAGMENT_SHADER, fragSource);
  gl.attachShader(prog, vert);
  gl.attachShader(prog, frag);
  gl.linkProgram(prog);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`program: ${gl.getProgramInfoLog(prog)}`);
  return prog;
}

const mix = (a, b, t) => a + (b - a) * t;
const smoother = (t) => t * t * (3 - 2 * t);

/** The sky, fog and sun for a point in the day: 0 is bright morning, 1 is the last of the light. */
export function paletteFor(dusk) {
  const t = Math.max(0, Math.min(1, dusk));
  const ease = smoother(t);
  const lerp = (a, b) => [mix(a[0], b[0], ease) / 255, mix(a[1], b[1], ease) / 255, mix(a[2], b[2], ease) / 255];
  const elevation = 0.72 - 0.62 * ease;
  const sunLen = Math.hypot(0.52, elevation, 0.74);
  return {
    top: lerp(SKY_DAY.top, SKY_DUSK.top),
    horizon: lerp(SKY_DAY.horizon, SKY_DUSK.horizon),
    sunColor: lerp(SKY_DAY.sun, SKY_DUSK.sun),
    sunDir: [-0.52 / sunLen, elevation / sunLen, -0.74 / sunLen],
    fogColor: lerp(SKY_DAY.horizon, SKY_DUSK.horizon),
    dusk: ease,
  };
}

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('This browser has no WebGL2, which Seedfall needs.');

  const chunkProgram = program(gl, CHUNK_VERT, CHUNK_FRAG);
  const chunkUniforms = {
    viewProj: gl.getUniformLocation(chunkProgram, 'uViewProj'),
    camPos: gl.getUniformLocation(chunkProgram, 'uCamPos'),
    fogColor: gl.getUniformLocation(chunkProgram, 'uFogColor'),
    fogNear: gl.getUniformLocation(chunkProgram, 'uFogNear'),
    fogFar: gl.getUniformLocation(chunkProgram, 'uFogFar'),
  };
  const skyProgram = program(gl, SKY_VERT, SKY_FRAG);
  const skyUniforms = {
    invViewProj: gl.getUniformLocation(skyProgram, 'uInvViewProj'),
    camPos: gl.getUniformLocation(skyProgram, 'uCamPos'),
    top: gl.getUniformLocation(skyProgram, 'uTop'),
    horizon: gl.getUniformLocation(skyProgram, 'uHorizon'),
    sunColor: gl.getUniformLocation(skyProgram, 'uSunColor'),
    sunDir: gl.getUniformLocation(skyProgram, 'uSunDir'),
  };
  const lineProgram = program(gl, LINE_VERT, LINE_FRAG);
  const lineUniforms = {
    viewProj: gl.getUniformLocation(lineProgram, 'uViewProj'),
    offset: gl.getUniformLocation(lineProgram, 'uOffset'),
    scale: gl.getUniformLocation(lineProgram, 'uScale'),
    color: gl.getUniformLocation(lineProgram, 'uColor'),
  };

  const skyVao = gl.createVertexArray();

  // The targeting outline: one unit cube of edges, drawn as lines at the aimed block.
  const outlineVao = gl.createVertexArray();
  const outlineBuffer = gl.createBuffer();
  {
    const c = [
      [0, 0, 0], [1, 0, 0], [1, 0, 0], [1, 0, 1], [1, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 0],
      [0, 1, 0], [1, 1, 0], [1, 1, 0], [1, 1, 1], [1, 1, 1], [0, 1, 1], [0, 1, 1], [0, 1, 0],
      [0, 0, 0], [0, 1, 0], [1, 0, 0], [1, 1, 0], [1, 0, 1], [1, 1, 1], [0, 0, 1], [0, 1, 1],
    ];
    const data = new Float32Array(c.flat());
    gl.bindVertexArray(outlineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, outlineBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  const chunks = new Map();
  const view = new Float32Array(16);
  const proj = new Float32Array(16);
  const viewProj = new Float32Array(16);
  const invViewProj = new Float32Array(16);
  let width = 1;
  let height = 1;

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, Math.floor(window.innerWidth * ratio));
    height = Math.max(1, Math.floor(window.innerHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
  }

  function upload(key, mesh) {
    let entry = chunks.get(key);
    if (!entry) {
      entry = { vao: gl.createVertexArray(), pos: gl.createBuffer(), col: gl.createBuffer(), idx: gl.createBuffer(), count: 0 };
      gl.bindVertexArray(entry.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, entry.pos);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, entry.col);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, entry.idx);
      gl.bindVertexArray(null);
      chunks.set(key, entry);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, entry.pos);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, entry.col);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.colours, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, entry.idx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    entry.count = mesh.indices.length;
  }

  /** Builds every chunk that the world has marked dirty since the last call. */
  function sync(world) {
    const keys = world.consumeDirty();
    if (keys.length === 0) return 0;
    let built = 0;
    for (const key of keys) {
      const [cx, cz] = key.split(',').map(Number);
      const mesh = buildChunk(world, cx, cz);
      upload(key, mesh);
      built++;
    }
    return built;
  }

  /** Builds the whole valley, chunk by chunk: the long first step of a new world. */
  function buildAll(world) {
    for (let cz = 0; cz * CHUNK < WORLD_Z; cz++) {
      for (let cx = 0; cx * CHUNK < WORLD_X; cx++) upload(`${cx},${cz}`, buildChunk(world, cx, cz));
    }
  }

  function draw(camera, world, palette, target) {
    resize();
    const aspect = width / height;
    mat4Perspective(proj, (camera.fov * Math.PI) / 180, aspect, 0.08, 320);
    const eye = [camera.x, camera.y, camera.z];
    const dir = camera.forward;
    mat4LookAt(view, eye, [eye[0] + dir[0], eye[1] + dir[1], eye[2] + dir[2]], [0, 1, 0]);
    mat4Multiply(viewProj, proj, view);
    mat4Invert(invViewProj, viewProj);

    gl.clearColor(palette.fogColor[0], palette.fogColor[1], palette.fogColor[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Sky first, filling every pixel the world does not cover.
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(skyProgram);
    gl.uniformMatrix4fv(skyUniforms.invViewProj, false, invViewProj);
    gl.uniform3fv(skyUniforms.camPos, eye);
    gl.uniform3fv(skyUniforms.top, palette.top);
    gl.uniform3fv(skyUniforms.horizon, palette.horizon);
    gl.uniform3fv(skyUniforms.sunColor, palette.sunColor);
    gl.uniform3fv(skyUniforms.sunDir, palette.sunDir);
    gl.bindVertexArray(skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Then the valley.
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.useProgram(chunkProgram);
    gl.uniformMatrix4fv(chunkUniforms.viewProj, false, viewProj);
    gl.uniform3fv(chunkUniforms.camPos, eye);
    gl.uniform3fv(chunkUniforms.fogColor, palette.fogColor);
    gl.uniform1f(chunkUniforms.fogNear, FOG_NEAR);
    gl.uniform1f(chunkUniforms.fogFar, FOG_FAR);
    for (const entry of chunks.values()) {
      if (entry.count === 0) continue;
      gl.bindVertexArray(entry.vao);
      gl.drawElements(gl.TRIANGLES, entry.count, gl.UNSIGNED_INT, 0);
    }

    // And the thin bright outline of whatever the crosshair rests on.
    if (target) {
      gl.useProgram(lineProgram);
      gl.uniformMatrix4fv(lineUniforms.viewProj, false, viewProj);
      gl.uniform3f(lineUniforms.offset, target.x - 0.004, target.y - 0.004, target.z - 0.004);
      gl.uniform1f(lineUniforms.scale, 1.008);
      gl.uniform3f(lineUniforms.color, 0.98, 0.95, 0.78);
      gl.bindVertexArray(outlineVao);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.LINES, 0, 24);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }

  return { gl, draw, sync, buildAll, resize, chunkCount: () => chunks.size };
}
