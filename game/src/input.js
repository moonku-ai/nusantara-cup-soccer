// Input is state, not events: handlers write into one object, the update step
// reads it. Keyboard, mouse and touch all feed the same fields, so the game
// plays the same on desktop and on a phone.
export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.pressed = new Set(); // keys pressed since the last consume
    this.moveX = 0; this.moveY = 0; // -1..1 movement vector
    this.mouseX = 0; this.mouseY = 0;
    this.mouseDown = false;
    this.mouseClicked = false; // consumed by the game each frame
    this.clickX = 0; this.clickY = 0;
    // Virtual joystick (touch)
    this.joyActive = false;
    this.joyId = -1;
    this.joyBaseX = 0; this.joyBaseY = 0;
    this.joyX = 0; this.joyY = 0;
    this.canvas = canvas;
    this._bind(canvas);
  }

  _bind(canvas) {
    const isTouchZone = (x) => x < canvas.width * 0.32;
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.key.toLowerCase());
      this.keys.add(e.key.toLowerCase());
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => { this.keys.clear(); this.pressed.clear(); });

    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouseX = (e.clientX - r.left) * (canvas.width / r.width);
      this.mouseY = (e.clientY - r.top) * (canvas.height / r.height);
    });
    canvas.addEventListener('mousedown', (e) => {
      this.mouseDown = true;
      const r = canvas.getBoundingClientRect();
      this.clickX = (e.clientX - r.left) * (canvas.width / r.width);
      this.clickY = (e.clientY - r.top) * (canvas.height / r.height);
      this.mouseClicked = true;
    });
    window.addEventListener('mouseup', () => { this.mouseDown = false; });

    // Touch: left third of the screen is the joystick, the rest taps to pass.
    canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      for (const t of e.changedTouches) {
        const x = (t.clientX - r.left) * (canvas.width / r.width);
        const y = (t.clientY - r.top) * (canvas.height / r.height);
        if (isTouchZone(x) && !this.joyActive) {
          this.joyActive = true; this.joyId = t.identifier;
          this.joyBaseX = x; this.joyBaseY = y; this.joyX = 0; this.joyY = 0;
        } else {
          this.clickX = x; this.clickY = y; this.mouseClicked = true;
          this.mouseX = x; this.mouseY = y;
        }
      }
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      for (const t of e.changedTouches) {
        if (t.identifier === this.joyId) {
          const x = (t.clientX - r.left) * (canvas.width / r.width);
          const y = (t.clientY - r.top) * (canvas.height / r.height);
          let dx = (x - this.joyBaseX) / 52, dy = (y - this.joyBaseY) / 52;
          const m = Math.hypot(dx, dy);
          if (m > 1) { dx /= m; dy /= m; }
          this.joyX = dx; this.joyY = dy;
        }
      }
    }, { passive: false });
    const endTouch = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.joyId) {
          this.joyActive = false; this.joyId = -1; this.joyX = 0; this.joyY = 0;
        }
      }
    };
    canvas.addEventListener('touchend', endTouch);
    canvas.addEventListener('touchcancel', endTouch);
  }

  // Recompute the movement vector from the current key / joystick state.
  update() {
    let x = 0, y = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) y -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) y += 1;
    if (this.joyActive) { x = this.joyX; y = this.joyY; }
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    this.moveX = x; this.moveY = y;
  }

  down(key) { return this.keys.has(key); }
  // True once per physical press; the game consumes it by calling this.
  wasPressed(key) {
    if (this.pressed.has(key)) { this.pressed.delete(key); return true; }
    return false;
  }
  // Any of these keys pressed this frame (consumes all of them).
  anyPressed(keys) {
    let hit = false;
    for (const k of keys) if (this.pressed.has(k)) { this.pressed.delete(k); hit = true; }
    return hit;
  }
  consumeClick() {
    if (!this.mouseClicked) return null;
    this.mouseClicked = false;
    return { x: this.clickX, y: this.clickY };
  }
  endFrame() { this.pressed.clear(); this.mouseClicked = false; }
}
