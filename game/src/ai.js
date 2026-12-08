// Team AI: readable, predictable behaviour the player can outplay — formation
// shape, pressing, marking, passing lanes, shooting decisions and goalkeeper
// dives. The human side's non-controlled players run the same code.
import { CONFIG } from './config.js';
import { clamp, dist, angleTo } from './rng.js';

export class TeamAI {
  constructor(match) {
    this.match = match;
    this.decisionT = 0;
  }

  // Attacking direction for a team this half: +1 attacks right, -1 left.
  dirOf(team) {
    return this.match.attackDir(team);
  }

  // The player on `team` closest to the ball (used for auto-switch + pressing).
  closestToBall(team, players) {
    const b = this.match.ball;
    let best = null, bd = 1e9;
    for (const p of players) {
      if (p.data.red) continue;
      const d = dist(p.x, p.y, b.x, b.y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // Is `player` offside right now? (Attacking phase, ball played forward.)
  isOffside(player, team) {
    const m = this.match;
    const dir = this.dirOf(team);
    const opp = m.otherTeam(team);
    const oppPlayers = m.pitchPlayers.filter((p) => p.team === opp && !p.data.red);
    // Second-last opponent (usually the last outfield defender + GK).
    const sorted = oppPlayers.slice().sort((a, b) => dir * (b.x - a.x));
    const secondLast = sorted[1] || sorted[0];
    if (!secondLast) return false;
    const lineX = secondLast.x;
    const ballX = m.ball.x;
    const px = player.x;
    const beyondLine = dir > 0 ? px > lineX : px < lineX;
    const beyondBall = dir > 0 ? px > ballX : px < ballX;
    const ownHalf = dir > 0 ? px > m.pitch.x + m.pitch.w / 2 : px < m.pitch.x + m.pitch.w / 2;
    return beyondLine && beyondBall && ownHalf && player.pos !== 'GK';
  }

  // Best pass target for the carrier: open teammate ahead, weighted by
  // forward progress, openness and the receiver's passing lane.
  bestPassTarget(carrier, teammates) {
    const m = this.match;
    const dir = this.dirOf(carrier.team);
    const opps = m.pitchPlayers.filter((p) => p.team !== carrier.team && !p.data.red);
    let best = null, bestScore = -1e9;
    for (const t of teammates) {
      if (t === carrier || t.data.red || t.pos === 'GK') continue;
      const d = dist(carrier.x, carrier.y, t.x, t.y);
      if (d < 40 || d > 520) continue;
      const forward = dir * (t.x - carrier.x);
      // Openness: distance to the nearest opponent.
      let nearestOpp = 1e9;
      for (const o of opps) nearestOpp = Math.min(nearestOpp, dist(t.x, t.y, o.x, o.y));
      // Lane: is an opponent standing between carrier and target?
      let blocked = 0;
      for (const o of opps) {
        const along = ((o.x - carrier.x) * (t.x - carrier.x) + (o.y - carrier.y) * (t.y - carrier.y)) / (d * d);
        if (along > 0.1 && along < 0.9) {
          const px = carrier.x + (t.x - carrier.x) * along;
          const py = carrier.y + (t.y - carrier.y) * along;
          if (dist(o.x, o.y, px, py) < 26) blocked += 1;
        }
      }
      const score = forward * 1.4 + nearestOpp * 1.1 - blocked * 90 - d * 0.12;
      if (score > bestScore) { bestScore = score; best = t; }
    }
    return best;
  }

  // Should the carrier shoot? Range + angle + pressure, with difficulty.
  // A team-level cooldown stops shot spam after saves and rebounds.
  shouldShoot(carrier) {
    const m = this.match;
    const key = carrier.team === m.homeTeam ? 'home' : 'away';
    const last = (m.lastShotAt && m.lastShotAt[key]) || -99;
    if ((m.playSec || 0) - last < 2.5) return false;
    const dir = this.dirOf(carrier.team);
    const goalX = dir > 0 ? m.pitch.x + m.pitch.w : m.pitch.x;
    const goalY = m.pitch.y + m.pitch.h / 2;
    const d = dist(carrier.x, carrier.y, goalX, goalY);
    if (d > CONFIG.aiShootRange) return false;
    const angle = Math.abs(Math.atan2(Math.abs(carrier.y - goalY), Math.abs(goalX - carrier.x)));
    if (angle > 0.9 && d > 190) return false;
    const pressure = this._nearestOppDist(carrier);
    const base = 0.12 + (1 - d / CONFIG.aiShootRange) * 0.45;
    const chance = base * (pressure < 60 ? 1.15 : pressure > 140 ? 0.8 : 1);
    return m.rng() < chance * m.difficulty.aiAccuracy;
  }

  _nearestOppDist(p) {
    const m = this.match;
    let best = 1e9;
    for (const o of m.pitchPlayers) {
      if (o.team === p.team || o.data.red) continue;
      best = Math.min(best, dist(p.x, p.y, o.x, o.y));
    }
    return best;
  }

  // One AI tick for a team that does NOT have the ball.
  updateDefending(team, players, dt) {
    const m = this.match;
    const ball = m.ball;
    const dir = this.dirOf(team);
    const pressR = CONFIG.aiPressRadius * m.difficulty.aiAggression;
    const carrier = m.ballCarrier;
    // Sort defenders by distance to the ball: nearest two press, rest hold shape.
    const sorted = players.filter((p) => !p.data.red).slice()
      .sort((a, b) => dist(a.x, a.y, ball.x, ball.y) - dist(b.x, b.y, ball.x, ball.y));
    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      if (p === m.controlled) continue; // human-controlled, skip
      if (p.pos === 'GK') { this._updateKeeper(p, dt); continue; }
      const dBall = dist(p.x, p.y, ball.x, ball.y);
      if ((i < 2 && dBall < pressR * 1.6) || (carrier && i === 0)) {
        // Press the carrier, aiming slightly goal-side to cut the lane.
        const gx = dir > 0 ? m.pitch.x : m.pitch.x + m.pitch.w;
        const px = carrier ? carrier.x + (gx - carrier.x) * 0.06 : ball.x;
        const py = carrier ? carrier.y + (m.pitch.y + m.pitch.h / 2 - carrier.y) * 0.06 : ball.y;
        p.steer(px, py, dt, p.speedNow(false) * m.difficulty.aiSpeed);
        // Tackle when close and roughly facing the ball.
        if (carrier && dBall < 30 && p.tackleT <= 0) {
          m.tryTackle(p, carrier);
        }
      } else {
        // Hold formation shape, shifted toward the ball a little.
        const hx = p.homeX + (ball.x - (m.pitch.x + m.pitch.w / 2)) * 0.22;
        const hy = p.homeY + (ball.y - (m.pitch.y + m.pitch.h / 2)) * 0.3;
        p.steer(hx, hy, dt, p.speedNow(false) * 0.9);
      }
      p.regenStamina(dt);
    }
  }

  // One AI tick for the team IN possession (non-controlled players).
  updateAttacking(team, players, dt) {
    const m = this.match;
    const ball = m.ball;
    const dir = this.dirOf(team);
    const carrier = m.ballCarrier;
    for (const p of players) {
      if (p.data.red) continue;
      if (p === m.controlled) continue;
      if (p.pos === 'GK') { this._updateKeeper(p, dt); continue; }
      if (carrier && p === carrier) continue; // carrier handled by its controller
      // Make runs: attackers push beyond the ball, midfielders offer angles.
      // Forwards run hard in behind when the ball is in the final third.
      const isForward = p.pos === 'FW' || (p.pos === 'MF' && p.slot >= 5);
      const ballDeep = dir * (ball.x - (m.pitch.x + m.pitch.w / 2)) > m.pitch.w * 0.18;
      const push = isForward ? (ballDeep ? 130 : 70) : 20;
      const runX = p.homeX + dir * push + (ball.x - p.homeX) * 0.12;
      let runY = p.homeY + (ball.y - p.homeY) * 0.18;
      // Wide players stay wide; central players drift into the channel.
      if (p.slot === 1 || p.slot === 4) runY = p.homeY;
      p.steer(runX, runY, dt, p.speedNow(false) * 0.85);
      p.regenStamina(dt);
    }
  }

  // Goalkeeper: hold the line, track the ball, dive at shots.
  _updateKeeper(p, dt) {
    const m = this.match;
    const ball = m.ball;
    const dir = this.dirOf(p.team);
    const lineX = dir > 0 ? m.pitch.x + 26 : m.pitch.x + m.pitch.w - 26;
    const cy = m.pitch.y + m.pitch.h / 2;
    // Stay on the line, shuffling with the ball's y.
    const targetY = clamp(cy + (ball.y - cy) * 0.42, cy - 58, cy + 58);
    const targetX = lineX + dir * -8;
    if (p.diveT > 0) {
      p.diveT -= dt;
      p.x += p.diveDir * 260 * dt;
      p.y += Math.sin(p.diveT * 6) * 12 * dt;
      return;
    }
    p.steer(targetX, targetY, dt, p.speedNow(false) * 1.1);
    p.regenStamina(dt);
  }

  // The carrier's brain (AI-controlled carrier only). Called on a decision
  // tick, not every frame, so play reads as deliberate.
  carrierDecision(carrier, dt) {
    const m = this.match;
    const dir = this.dirOf(carrier.team);
    const goalX = dir > 0 ? m.pitch.x + m.pitch.w : m.pitch.x;
    const goalY = m.pitch.y + m.pitch.h / 2;
    const teammates = m.pitchPlayers.filter((p) => p.team === carrier.team && !p.data.red);
    const pressure = this._nearestOppDist(carrier);
    // Shoot if the chance is there.
    if (this.shouldShoot(carrier)) {
      m.shoot(carrier, 0.55 + m.rng() * 0.45);
      return;
    }
    // Pass if pressured, or sometimes to build the move.
    const target = this.bestPassTarget(carrier, teammates);
    if (target && (pressure < 55 || m.rng() < CONFIG.aiPassChance * 0.5)) {
      // Through ball if the target is making a run behind the line.
      const ahead = dir * (target.x - carrier.x) > 120 && m.rng() < 0.4;
      m.passBall(carrier, target, ahead ? 'through' : 'ground');
      return;
    }
    // Otherwise dribble toward goal, veering away from the nearest opponent.
    let tx = goalX, ty = goalY;
    const opps = m.pitchPlayers.filter((p) => p.team !== carrier.team && !p.data.red);
    let nearest = null, nd = 1e9;
    for (const o of opps) {
      const d = dist(carrier.x, carrier.y, o.x, o.y);
      if (d < nd) { nd = d; nearest = o; }
    }
    if (nearest && nd < 70) {
      // Veer sideways away from the presser.
      const away = angleTo(nearest.x, nearest.y, carrier.x, carrier.y);
      tx = carrier.x + Math.cos(away) * 120 + dir * 60;
      ty = carrier.y + Math.sin(away) * 120;
    }
    const sprint = nd > 120 && dist(carrier.x, carrier.y, goalX, goalY) > 200;
    carrier.targetX = tx; carrier.targetY = ty;
    carrier.steer(tx, ty, dt, carrier.speedNow(sprint) * m.difficulty.aiSpeed);
    if (sprint) carrier.drainStamina(CONFIG.staminaDrainSprint * dt);
    else carrier.regenStamina(dt);
    // Dribble the ball with the carrier.
    m.carryBall(carrier, dt);
  }
}
