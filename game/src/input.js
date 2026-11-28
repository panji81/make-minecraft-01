// input.js: keyboard, mouse buttons, mouse look and pointer lock. It only collects state; the
// game asks it what is held and what was pressed this frame, and decides what that means.

export function createInput(canvas) {
  const keys = new Set();
  const look = { x: 0, y: 0 };
  const buttons = { left: false, right: false };
  const pressed = [];
  const wheelListeners = [];
  let locked = false;

  const onKeyDown = (event) => {
    if (event.repeat) return;
    const code = event.code;
    keys.add(code);
    pressed.push(code);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(code)) event.preventDefault();
  };
  const onKeyUp = (event) => {
    keys.delete(event.code);
  };
  const onMouseMove = (event) => {
    if (!locked) return;
    look.x += event.movementX;
    look.y += event.movementY;
  };
  const onMouseDown = (event) => {
    if (!locked) return;
    if (event.button === 0) buttons.left = true;
    if (event.button === 2) buttons.right = true;
  };
  const onMouseUp = (event) => {
    if (event.button === 0) buttons.left = false;
    if (event.button === 2) buttons.right = false;
  };
  const onWheel = (event) => {
    if (!locked) return;
    for (const fn of wheelListeners) fn(Math.sign(event.deltaY));
  };
  const onLockChange = () => {
    locked = document.pointerLockElement === canvas;
    if (!locked) {
      keys.clear();
      buttons.left = false;
      buttons.right = false;
    }
  };
  const onBlur = () => {
    keys.clear();
    buttons.left = false;
    buttons.right = false;
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('wheel', onWheel, { passive: true });
  window.addEventListener('blur', onBlur);
  document.addEventListener('pointerlockchange', onLockChange);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    keys,
    buttons,
    get locked() {
      return locked;
    },
    requestLock() {
      if (!locked) canvas.requestPointerLock();
    },
    exitLock() {
      if (locked) document.exitPointerLock();
    },
    /** Mouse movement since the last call, then zeroed. */
    takeLook() {
      const out = { x: look.x, y: look.y };
      look.x = 0;
      look.y = 0;
      return out;
    },
    /** The key codes that went down since the last call, then cleared. */
    takePressed() {
      const out = pressed.slice();
      pressed.length = 0;
      return out;
    },
    held(...codes) {
      return codes.some((code) => keys.has(code));
    },
    onWheel(fn) {
      wheelListeners.push(fn);
    },
  };
}
