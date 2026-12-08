// Ball and player physics: ground friction, shot lift (z height with its own
// gravity), goal-line crossing, and the pitch bounds. No engine, just vectors.
import { CONFIG } from './config.js';
import { clamp, dist } from './rng.js';

export class Ball {
  constructor(pitch) {
    this.pitch = pitch;
    this.trail = [];
    this.reset(pitch.x + pitch.w / 2, pitch.y + pitch.h / 2);
    this.lastTouch = null; // 'home' | 'away'
    this.lastTouchPlayer = null;
  }

  reset(x, y) {
    this.x = x; this.y = y;
    this.vx = 0; this.vy = 0;
    this.z = 0; this.vz = 0;
    this.spin = 0;
    this.trail.length = 0;
  }

  kick(vx, vy, vz = 0) {
    const speed = Math.hypot(vx, vy);
    const max = CONFIG.ballMaxSpeed;
    if (speed > max) { vx = (vx / speed) * max; vy = (vy / speed) * max; }
    this.vx = vx; this.vy = vy; this.vz = vz;
  }

  update(dt) {
    // Ground friction, lighter while airborne.
    const fr = this.z > 1 ? CONFIG.ballAirFriction : CONFIG.ballFriction;
    const sp = Math.hypot(this.vx, this.vy);
    if (sp > 0) {
      const ns = Math.max(0, sp - fr * dt);
      this.vx = (this.vx / sp) * ns;
      this.vy = (this.vy / sp) * ns;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    // Vertical arc.
    if (this.z > 0 || this.vz > 0) {
      this.z += this.vz * dt;
      this.vz -= CONFIG.gravityZ * dt;
      if (this.z <= 0) { this.z = 0; this.vz = 0; }
    }
    // Trail for fast balls (drawn as a motion streak).
    if (sp > 380) {
      this.trail.push({ x: this.x, y: this.y, z: this.z, life: 0.18 });
    }
    for (let i = this.trail.length - 1; i >= 0; i--) {
      this.trail[i].life -= dt;
      if (this.trail[i].life <= 0) this.trail.splice(i, 1);
    }
  }

  speed() { return Math.hypot(this.vx, this.vy); }
  isMoving() { return this.speed() > 12; }

  // Which line, if any, the ball has crossed. Returns null or an object the
  // match engine turns into a throw-in / corner / goal kick / goal.
  outOfBounds() {
    const p = this.pitch;
    const goalTop = p.y + p.h / 2 - CONFIG.goalMouth / 2;
    const goalBot = p.y + p.h / 2 + CONFIG.goalMouth / 2;
    const inMouth = this.y > goalTop && this.y < goalBot;
    if (this.x < p.x - CONFIG.goalDepth) {
      if (inMouth && this.z < 46) return { type: 'goal', side: 'left' };
      return { type: 'goal-line', side: 'left' };
    }
    if (this.x > p.x + p.w + CONFIG.goalDepth) {
      if (inMouth && this.z < 46) return { type: 'goal', side: 'right' };
      return { type: 'goal-line', side: 'right' };
    }
    if (this.y < p.y) return { type: 'touchline', side: 'top' };
    if (this.y > p.y + p.h) return { type: 'touchline', side: 'bottom' };
    return null;
  }

  clampToPitch() {
    const p = this.pitch;
    this.x = clamp(this.x, p.x - CONFIG.goalDepth - 4, p.x + p.w + CONFIG.goalDepth + 4);
    this.y = clamp(this.y, p.y - 30, p.y + p.h + 30);
  }
}

// A player on the pitch: position, velocity, facing, stamina, and the
// per-frame movement helpers the AI and the human controller share.
export class PitchPlayer {
  constructor(player, team, slotIndex) {
    this.data = player; // squad record (name, attributes, stamina)
    this.team = team;
    this.slot = slotIndex;
    this.x = 0; this.y = 0;
    this.vx = 0; this.vy = 0;
    this.face = team.isUser ? 0 : Math.PI;
    this.hasBall = false;
    this.diveT = 0; // goalkeeper dive animation timer
    this.diveDir = 0;
    this.skillT = 0; // step-over burst timer
    this.tackleT = 0; // lunge cooldown
    this.slideT = 0;
    this.stuckT = 0;
    this.targetX = 0; this.targetY = 0; // AI steering target
    this.homeX = 0; this.homeY = 0;
  }

  get pos() { return this.data.pos; }
  get name() { return this.data.name; }
  get num() { return this.data.num; }
  get stamina() { return this.data.stamina; }

  // Speed now, with stamina and sprint factored in.
  speedNow(sprinting) {
    const tired = this.data.stamina < CONFIG.staminaLowAt
      ? 0.82 + 0.18 * (this.data.stamina / CONFIG.staminaLowAt)
      : 1;
    let s = CONFIG.walkSpeed * (this.data.pac / 82) * tired;
    if (sprinting) s *= CONFIG.sprintMultiplier;
    if (this.skillT > 0) s *= 1.3;
    if (this.slideT > 0) s *= 1.55;
    return s;
  }

  // Steer toward a point at up to `speed`, with acceleration smoothing.
  steer(tx, ty, dt, speed) {
    const dx = tx - this.x, dy = ty - this.y;
    const d = Math.hypot(dx, dy);
    if (d < 4) { this._decay(dt); return; }
    const want = Math.min(speed, d * 6);
    const ax = (dx / d) * CONFIG.acceleration;
    const ay = (dy / d) * CONFIG.acceleration;
    this.vx += ax * dt; this.vy += ay * dt;
    const sp = Math.hypot(this.vx, this.vy);
    if (sp > want) { this.vx = (this.vx / sp) * want; this.vy = (this.vy / sp) * want; }
    if (sp > 8) this.face = Math.atan2(this.vy, this.vx);
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }

  // Free movement from an input vector (human control).
  moveInput(mx, my, dt, speed) {
    if (mx === 0 && my === 0) { this._decay(dt); return; }
    const m = Math.hypot(mx, my) || 1;
    const ax = (mx / m) * CONFIG.acceleration;
    const ay = (my / m) * CONFIG.acceleration;
    this.vx += ax * dt; this.vy += ay * dt;
    const sp = Math.hypot(this.vx, this.vy);
    if (sp > speed) { this.vx = (this.vx / sp) * speed; this.vy = (this.vy / sp) * speed; }
    this.face = Math.atan2(this.vy, this.vx);
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }

  _decay(dt) {
    const sp = Math.hypot(this.vx, this.vy);
    if (sp <= 0) return;
    const ns = Math.max(0, sp - CONFIG.friction * dt);
    this.vx = (this.vx / sp) * ns;
    this.vy = (this.vy / sp) * ns;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }

  keepInPitch(pitch, margin = 6) {
    this.x = clamp(this.x, pitch.x - margin, pitch.x + pitch.w + margin);
    this.y = clamp(this.y, pitch.y - margin, pitch.y + pitch.h + margin);
  }

  // Soft separation from another player so bodies never stack.
  separate(other) {
    const dx = this.x - other.x, dy = this.y - other.y;
    const d = Math.hypot(dx, dy);
    const min = CONFIG.playerRadius * 2 - 2;
    if (d > 0.01 && d < min) {
      const push = (min - d) / 2;
      const nx = dx / d, ny = dy / d;
      this.x += nx * push; this.y += ny * push;
      other.x -= nx * push; other.y -= ny * push;
    }
  }

  drainStamina(amount) {
    this.data.stamina = clamp(this.data.stamina - amount, 0, 100);
  }
  regenStamina(dt) {
    this.data.stamina = clamp(this.data.stamina + CONFIG.staminaRegen * dt, 0, 100);
  }
}
