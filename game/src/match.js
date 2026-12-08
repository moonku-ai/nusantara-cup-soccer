// Match engine: the full laws of football in miniature — 11v11, offside,
// throw-ins, corners, free kicks, fouls and cards, substitutions, halftime,
// extra time and penalty shootouts — plus live stats, an events feed, a
// commentator and a crowd meter. The renderer only draws what this file owns.
import { CONFIG, MENTALITIES } from './config.js';
import { Team, clubById } from './teams.js';
import { Ball, PitchPlayer } from './physics.js';
import { TeamAI } from './ai.js';
import { mulberry32, clamp, dist, angleTo, pick } from './rng.js';

const COMMENTARY = {
  kickoff: ['Peluit dibunyikan! Pertandingan dimulai.', 'Bola bergulir di Stadion Senja.', 'Dua tim saling menjajaki di menit awal.'],
  goal: ['GOOOL! Stadion meledak!', 'Gol yang luar biasa! Penonton berdiri!', 'Tendangan keras tak mampu dibendung kiper!'],
  save: ['Penyelamatan gemilang dari kiper!', 'Kiper terbang menyelamatkan gawangnya!', 'Tepisan krusial di saat genting!'],
  shot: ['Tembakan keras mengarah ke gawang!', 'Peluang emas! Tembakan dilepaskan!', 'Bola meluncur deras ke arah gawang!'],
  foul: ['Pelanggaran! Wasit meniup peluit.', 'Tekel keras, wasit menghentikan permainan.', 'Wasit memberi isyarat pelanggaran.'],
  card: ['Kartu kuning dikeluarkan wasit!', 'Kartu merah! Pemain harus meninggalkan lapangan!', 'Wasit merogoh saku — kartu kuning!'],
  offside: ['Offside! Bendera hakim garis terangkat.', 'Terjebak offside, serangan terhenti.'],
  corner: ['Tendangan sudut! Peluang dari bola mati.', 'Bola mati di depan gawang.'],
  sub: ['Pergantian pemain dilakukan.', 'Pemain segar masuk ke lapangan.'],
  nearMiss: ['Hampir saja! Bola tipis di samping gawang!', 'Membentur tiang! Sangat dekat!', 'Tembakan meleset beberapa senti saja!'],
  halftime: ['Babak pertama usai. Istirahat sejenak.', 'Peluit babak pertama dibunyikan.'],
  fulltime: ['Peluit panjang! Pertandingan berakhir!', 'Laga usai! Hasil akhir sudah pasti.'],
  skill: ['Skill move memukau! Bek dilewati!', 'Step-over indah mengelabui lawan!'],
};

export class Match {
  constructor(opts) {
    this.audio = opts.audio;
    this.rng = mulberry32(opts.seed || (Date.now() % 2147483647));
    this.pitch = { x: CONFIG.pitch.x, y: CONFIG.pitch.y, w: CONFIG.pitch.w, h: CONFIG.pitch.h };
    this.difficultyKey = opts.difficulty || 'semipro';
    this.difficulty = CONFIG.difficulty[this.difficultyKey];
    this.mode = opts.mode || 'kickoff'; // kickoff | league | cup | penalties | training
    this.isCup = this.mode === 'cup';
    this.isLeague = this.mode === 'league';
    this.isTraining = this.mode === 'training';
    this.homeTeam = new Team(opts.homeClub, opts.seed || 12345, { isUser: true });
    this.awayTeam = new Team(opts.awayClub, (opts.seed || 12345) + 777, {});
    this.ai = new TeamAI(this);
    this.ball = new Ball(this.pitch);
    this.pitchPlayers = [];
    this._buildPlayers();
    this.state = 'menu'; // menu | kickoff | play | goal | halftime | fulltime | paused | setpiece | shootout | penaltykick | ceremony
    this.prevState = 'play';
    this.half = 1;
    this.clockSec = 0; // seconds elapsed in the current half
    this.displayMinute = 0;
    this.stateT = 0; // timer inside the current state
    this.ballCarrier = null;
    this.controlled = null;
    this.kickoffTeam = this.homeTeam;
    this.events = [];
    this.commentary = 'Selamat datang di Nusantara Cup!';
    this.commentaryT = 0;
    this.crowd = 42;
    this.crowdTarget = 42;
    this.shotPower = 0;
    this.shotCharging = false;
    this.shotAimY = 0;
    this.setPiece = null; // {type, team, x, y, tx, ty}
    this.pendingOffside = null; // {player, wasOffside}
    this.shootout = null;
    this.penaltyKick = null;
    this.lastEventId = 0;
    this.winner = null;
    this.motm = null;
    this.goalFlash = 0;
    this.shake = 0;
    this.hitStop = 0;
    this.decisionT = 0;
    this.attract = !!opts.attract; // AI controls both sides (demo/screenshots)
    this.onEvent = opts.onEvent || null;
    this.shotMap = []; // {x, y, scored, team}
    this.formationChanges = 0;
  }

  // ---- setup ---------------------------------------------------------------
  _buildPlayers() {
    this.pitchPlayers = [];
    const mk = (team, dir) => {
      const starters = team.starters();
      for (let i = 0; i < starters.length; i++) {
        const pp = new PitchPlayer(starters[i], team, i);
        const home = team.homePos(i, this.pitch, dir);
        pp.homeX = home.x; pp.homeY = home.y;
        pp.x = home.x; pp.y = home.y;
        this.pitchPlayers.push(pp);
      }
    };
    mk(this.homeTeam, +1);
    mk(this.awayTeam, -1);
  }

  _repositionForKickoff(kickingTeam) {
    for (const pp of this.pitchPlayers) {
      const dir = this.attackDir(pp.team);
      const home = pp.team.homePos(pp.slot, this.pitch, dir);
      pp.homeX = home.x; pp.homeY = home.y;
      pp.x = home.x; pp.y = home.y;
      pp.vx = 0; pp.vy = 0;
      pp.diveT = 0; pp.tackleT = 0; pp.slideT = 0; pp.skillT = 0;
    }
    this.ball.reset(this.pitch.x + this.pitch.w / 2, this.pitch.y + this.pitch.h / 2);
    const kickers = this.pitchPlayers.filter((p) => p.team === kickingTeam && p.pos === 'MF');
    const kicker = kickers[1] || kickers[0];
    this.ballCarrier = kicker;
    if (kicker) {
      kicker.x = this.pitch.x + this.pitch.w / 2 - this.attackDir(kickingTeam) * 26;
      kicker.y = this.pitch.y + this.pitch.h / 2;
      this.ball.x = kicker.x + this.attackDir(kickingTeam) * 18;
      this.ball.y = kicker.y;
    }
    this.pendingOffside = null;
    this.setPiece = null;
    this._pickControlled();
  }

  attackDir(team) {
    const homeAttacksRight = this.half === 1;
    if (team === this.homeTeam) return homeAttacksRight ? +1 : -1;
    return homeAttacksRight ? -1 : +1;
  }
  otherTeam(team) { return team === this.homeTeam ? this.awayTeam : this.homeTeam; }
  teamPlayers(team) { return this.pitchPlayers.filter((p) => p.team === team && !p.data.red); }

  startMatch() {
    this.homeTeam.resetMatch();
    this.awayTeam.resetMatch();
    this._buildPlayers();
    this.half = 1;
    this.clockSec = 0;
    this.events = [];
    this.shotMap = [];
    this.crowd = 42;
    this.winner = null;
    this.state = 'kickoff';
    this.stateT = 0;
    this.kickoffTeam = this.homeTeam;
    this._repositionForKickoff(this.homeTeam);
    this.addEvent(0, `Kick-off! ${this.homeTeam.club.name} vs ${this.awayTeam.club.name}`, 'info');
    this.say(pick(this.rng, COMMENTARY.kickoff));
    this.audio.ensure();
    this.audio.whistle(1);
  }

  // ---- events / commentary ---------------------------------------------------
  addEvent(minute, text, kind = 'info') {
    this.events.push({ id: ++this.lastEventId, minute, text, kind });
    if (this.events.length > 40) this.events.shift();
    if (this.onEvent) this.onEvent(this.events[this.events.length - 1]);
  }
  say(line) { this.commentary = line; this.commentaryT = 6; }

  minuteNow() {
    const base = (this.half - 1) * 45;
    const extra = this.half > 2 ? 90 + (this.half - 3) * 15 : 0;
    if (this.half > 2) return 90 + Math.floor((this.clockSec / CONFIG.extraTimeHalfSec) * 15) + (this.half - 3) * 15;
    return base + Math.floor((this.clockSec / CONFIG.halfLengthSec) * 45);
  }

  // ---- human control ---------------------------------------------------------
  _pickControlled() {
    // Control the user player nearest the ball (or the carrier when we own it).
    const mine = this.teamPlayers(this.homeTeam);
    if (this.ballCarrier && this.ballCarrier.team === this.homeTeam) {
      this.controlled = this.ballCarrier;
      return;
    }
    let best = null, bd = 1e9;
    for (const p of mine) {
      if (p.pos === 'GK') continue;
      const d = dist(p.x, p.y, this.ball.x, this.ball.y);
      if (d < bd) { bd = d; best = p; }
    }
    this.controlled = best || mine[0];
  }

  _humanControl(dt, input) {
    const c = this.controlled;
    if (!c || this.attract) return;
    const sprint = input.down('shift') && c.stamina > 1;
    const speed = c.speedNow(sprint);
    c.moveInput(input.moveX, input.moveY, dt, speed);
    if (sprint && (input.moveX || input.moveY)) c.drainStamina(CONFIG.staminaDrainSprint * dt);
    else c.regenStamina(dt);

    // Skill move: step-over burst.
    if (input.wasPressed('q') && c.stamina > 15 && c.skillT <= 0) {
      c.skillT = 0.55;
      c.drainStamina(CONFIG.staminaDrainSkill);
      this.say(pick(this.rng, COMMENTARY.skill));
    }

    const hasBall = this.ballCarrier === c;
    // Pass / through / lob / tackle share X: context decides.
    if (input.wasPressed('x') || input.wasPressed(' ')) {
      if (hasBall) this._humanPass(c, 'ground');
      else this._humanTackle(c, false);
    }
    if (input.wasPressed('c') && hasBall) this._humanPass(c, 'through');
    if (input.wasPressed('v') && hasBall) this._humanPass(c, 'lob');
    if ((input.wasPressed('x') || input.wasPressed(' ')) && !hasBall && input.down('shift')) {
      this._humanTackle(c, true);
    }
    // Shoot: hold Z to charge, release to shoot.
    if (input.down('z') && hasBall) {
      if (!this.shotCharging) { this.shotCharging = true; this.shotPower = 0.12; }
      this.shotPower = clamp(this.shotPower + dt / 0.7, 0.12, 1);
      this.shotAimY = input.moveY;
    } else if (this.shotCharging) {
      this.shotCharging = false;
      this.shoot(c, this.shotPower, this.shotAimY);
      this.shotPower = 0;
    }
    // Switch controlled player.
    if (input.wasPressed('e')) this._pickControlled();
    // Click on the pitch: pass toward that point (or toward the best teammate there).
    const click = input.consumeClick();
    if (click && hasBall) this._humanPassToward(c, click.x, click.y);
  }

  _humanPass(c, kind) {
    const teammates = this.teamPlayers(c.team);
    const target = this.ai.bestPassTarget(c, teammates);
    if (!target) {
      // No good lane: hoof it upfield.
      const dir = this.attackDir(c.team);
      this._kickBall(c, dir * CONFIG.passSpeed, (this.rng() - 0.5) * 200, 0);
      c.team.passes += 1;
      return;
    }
    this.passBall(c, target, kind);
  }

  _humanPassToward(c, x, y) {
    const teammates = this.teamPlayers(c.team).filter((p) => p !== c && p.pos !== 'GK');
    let best = null, bd = 1e9;
    for (const t of teammates) {
      const d = dist(t.x, t.y, x, y);
      if (d < bd) { bd = d; best = t; }
    }
    if (best && bd < 320) this.passBall(c, best, 'ground');
    else {
      const ang = angleTo(c.x, c.y, x, y);
      this._kickBall(c, Math.cos(ang) * CONFIG.passSpeed, Math.sin(ang) * CONFIG.passSpeed, 0);
      c.team.passes += 1;
    }
  }

  _humanTackle(c, slide) {
    if (c.tackleT > 0 || !this.ballCarrier || this.ballCarrier.team === c.team) return;
    c.tackleT = 0.7;
    if (slide) c.slideT = 0.45;
    this.tryTackle(c, this.ballCarrier, slide);
  }

  // ---- ball actions ------------------------------------------------------------
  _kickBall(from, vx, vy, vz = 0) {
    this.ball.kick(vx, vy, vz);
    this.ball.lastTouch = from.team === this.homeTeam ? 'home' : 'away';
    this.ball.lastTouchPlayer = from;
    this.ballCarrier = null;
    // The kicker cannot trap their own kick for a moment, or every pass
    // would bounce straight back to the passer.
    this._noTrapPlayer = from;
    this._noTrapT = 0.45;
    this.audio.kick(Math.min(1, Math.hypot(vx, vy) / 700));
  }

  carryBall(carrier, dt) {
    // Ball rides just ahead of the carrier's facing.
    const bx = carrier.x + Math.cos(carrier.face) * 20;
    const by = carrier.y + Math.sin(carrier.face) * 20;
    this.ball.x = bx; this.ball.y = by;
    this.ball.vx = carrier.vx; this.ball.vy = carrier.vy;
    this.ball.z = 0;
  }

  passBall(from, target, kind) {
    const team = from.team;
    team.passes += 1;
    const dir = this.attackDir(team);
    // Lead the target: pass to where they will be.
    const lead = kind === 'through' ? 0.45 : 0.2;
    const tx = target.x + target.vx * lead;
    const ty = target.y + target.vy * lead;
    const d = dist(from.x, from.y, tx, ty);
    const speed = kind === 'through' ? CONFIG.throughSpeed : kind === 'lob' ? CONFIG.lobSpeed : CONFIG.passSpeed;
    // Accuracy: better passers, shorter passes and calm situations are truer.
    const pressure = this.ai._nearestOppDist(from);
    const errBase = (100 - from.data.pas) * 0.6 + d * 0.04 + (pressure < 50 ? 10 : 0);
    const err = (this.rng() - 0.5) * 2 * errBase;
    const ang = angleTo(from.x, from.y, tx, ty) + (err / Math.max(d, 1));
    const vz = kind === 'lob' ? 150 : 0;
    this._kickBall(from, Math.cos(ang) * speed, Math.sin(ang) * speed, vz);
    // Offside is judged at the moment the ball is played.
    const wasOff = this.ai.isOffside(target, team);
    this.pendingOffside = { player: target, wasOffside: wasOff };
    this._pendingReceiver = target;
    this.crowdTarget = clamp(this.crowdTarget + 1, 0, 100);
  }

  shoot(from, power, aimY = 0) {
    const team = from.team;
    team.shots += 1;
    this.lastShotAt = this.lastShotAt || {};
    this.lastShotAt[team === this.homeTeam ? 'home' : 'away'] = this.playSec || 0;
    const dir = this.attackDir(team);
    const goalX = dir > 0 ? this.pitch.x + this.pitch.w : this.pitch.x;
    const goalY = this.pitch.y + this.pitch.h / 2;
    const d = dist(from.x, from.y, goalX, goalY);
    // Aim: pick a corner, biased by the player's aim input.
    const corner = aimY < -0.2 ? -1 : aimY > 0.2 ? 1 : (this.rng() < 0.5 ? -1 : 1);
    const aimOffset = corner * (CONFIG.goalMouth / 2 - 14) * (0.55 + this.rng() * 0.45);
    const ty = goalY + aimOffset;
    const ang = angleTo(from.x, from.y, goalX, ty);
    // Accuracy falls with distance and low shooting attribute.
    const acc = clamp(0.38 + from.data.sho / 260 - d / 900, 0.2, 0.85);
    const onTarget = this.rng() < acc;
    const speed = CONFIG.shotSpeedMin + (CONFIG.shotSpeedMax - CONFIG.shotSpeedMin) * power;
    const vz = CONFIG.shotLift * power * (0.5 + this.rng() * 0.5);
    // A miss must actually miss: wide of the post, or over the bar.
    let finalAng = ang;
    let finalVz = vz;
    if (!onTarget) {
      if (this.rng() < 0.55) {
        const wideY = goalY + corner * (CONFIG.goalMouth / 2 + 18 + this.rng() * 45);
        finalAng = angleTo(from.x, from.y, goalX, wideY);
      } else {
        finalVz = 300 + this.rng() * 60; // still rising over the bar at the line
      }
    }
    this._kickBall(from, Math.cos(finalAng) * speed, Math.sin(finalAng) * speed, finalVz);
    // One decision per shot, made now — never re-rolled every frame, or the
    // keeper would save everything by cumulative probability.
    const { willSave, willBlock } = this._rollShotOutcome(team, from, power, d, onTarget);
    this._pendingShot = { shooter: from, onTarget, power, dist: d, willSave, willBlock };
    this.say(pick(this.rng, COMMENTARY.shot));
    this.crowdTarget = clamp(this.crowdTarget + 12, 0, 100);
    this.hitStop = 0.05;
    this.shake = Math.max(this.shake, 0.25);
  }

  // One save/block decision per shot, made at the moment it is struck.
  _rollShotOutcome(team, shooter, power, d, onTarget) {
    if (!onTarget) return { willSave: false, willBlock: false };
    const defTeam = this.otherTeam(team);
    const dir = this.attackDir(team);
    const goalX = dir > 0 ? this.pitch.x + this.pitch.w : this.pitch.x;
    const goalY = this.pitch.y + this.pitch.h / 2;
    const gk = this.pitchPlayers.find((p) => p.team === defTeam && p.pos === 'GK');
    const saveChance = gk ? clamp(
      CONFIG.keeperSaveBase * this.difficulty.keeperSave
      + (gk.data.def - 78) / 200
      - power * 0.12
      + (CONFIG.aiShootRange - d) / 1400,
      0.08, 0.8,
    ) : 0;
    const willSave = this.rng() < saveChance;
    // A defender standing on the shot's path can block it (the main way
    // corners happen). Checked once, at the moment of the shot.
    let willBlock = false;
    if (!willSave) {
      const defenders = this.pitchPlayers.filter((p) => p.team === defTeam && p.pos !== 'GK' && !p.data.red);
      const segLen = Math.hypot(goalX - shooter.x, goalY - shooter.y) || 1;
      for (const df of defenders) {
        const along = ((df.x - shooter.x) * (goalX - shooter.x) + (df.y - shooter.y) * (goalY - shooter.y)) / (segLen * segLen);
        if (along < 0.25 || along > 0.95) continue;
        const px = shooter.x + (goalX - shooter.x) * along;
        const py = shooter.y + (goalY - shooter.y) * along;
        if (dist(df.x, df.y, px, py) < 42) { willBlock = this.rng() < 0.5; break; }
      }
    }
    return { willSave, willBlock };
  }

  tryTackle(defender, carrier, slide = false) {
    const team = defender.team;
    team.tackles += 1;
    defender.tackleT = 0.9; // cooldown: one lunge per ~second, no spam
    const d = dist(defender.x, defender.y, carrier.x, carrier.y);
    if (d > 40) return; // whiffed the lunge
    // Success: defender's DEF vs carrier's PAC, slide helps but fouls more.
    const skill = defender.data.def + (slide ? 12 : 0);
    const evade = carrier.data.pac * 0.7 + (carrier.skillT > 0 ? 25 : 0);
    const chance = clamp(0.42 + (skill - evade) / 220, 0.2, 0.8);
    if (this.rng() < chance) {
      // Won the ball: it pops loose toward the defender's goal-side.
      const dir = this.attackDir(team);
      const ang = angleTo(carrier.x, carrier.y, defender.x, defender.y) + (this.rng() - 0.5);
      this._kickBall(defender, Math.cos(ang) * 180, Math.sin(ang) * 180, 0);
      this.ball.lastTouch = team === this.homeTeam ? 'home' : 'away';
      this.ballCarrier = null;
      this.audio.kick(0.4);
      return;
    }
    // Failed tackle: stumble, and maybe a foul.
    defender.vx *= 0.2; defender.vy *= 0.2;
    const fromBehind = (() => {
      const moveAng = Math.atan2(carrier.vy, carrier.vx);
      const tackAng = angleTo(carrier.x, carrier.y, defender.x, defender.y);
      let diff = Math.abs(moveAng - tackAng);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      return diff > 1.9;
    })();
    const foulChance = slide ? CONFIG.foulBaseChance * 1.8 : fromBehind ? CONFIG.foulBaseChance : CONFIG.foulStandingChance;
    if (this.rng() < foulChance) {
      this._awardFoul(defender, carrier, slide || fromBehind);
    }
  }

  _awardFoul(defender, victim, bad) {
    const team = defender.team;
    team.fouls += 1;
    const spot = { x: victim.x, y: victim.y };
    const inBox = this._inPenaltyArea(spot.x, spot.y, this.attackDir(this.otherTeam(team)));
    this.say(pick(this.rng, COMMENTARY.foul));
    this.audio.whistle(1);
    // Card decision.
    const roll = this.rng();
    let card = null;
    if (bad && roll < CONFIG.redOnBadFoul) card = 'red';
    else if (roll < CONFIG.yellowOnFoul || defender.data.yellows > 0) card = 'yellow';
    if (card === 'yellow') {
      defender.data.yellows += 1;
      if (defender.data.yellows >= 2) card = 'red';
    }
    if (card === 'red') {
      defender.data.red = true;
      this.addEvent(this.minuteNow(), `KARTU MERAH — ${defender.name} (${team.club.short}) diusir!`, 'card');
      this.say(pick(this.rng, COMMENTARY.card));
      this.audio.card();
      // Remove from the pitch.
      this.pitchPlayers = this.pitchPlayers.filter((p) => p !== defender);
      if (this.controlled === defender) this._pickControlled();
    } else if (card === 'yellow') {
      this.addEvent(this.minuteNow(), `Kartu kuning — ${defender.name} (${team.club.short})`, 'card');
      this.say(pick(this.rng, COMMENTARY.card));
      this.audio.card();
    } else {
      this.addEvent(this.minuteNow(), `Pelanggaran — ${defender.name} (${team.club.short})`, 'foul');
    }
    if (inBox) {
      this._startPenaltyKick(this.otherTeam(team), spot);
    } else {
      this._startSetPiece('freekick', this.otherTeam(team), spot.x, spot.y);
    }
  }

  _inPenaltyArea(x, y, attackingDir) {
    // Penalty area: 150px deep, 300px tall, at the end the team attacks.
    const p = this.pitch;
    const boxX = attackingDir > 0 ? p.x + p.w - 150 : p.x;
    const boxY = p.y + p.h / 2 - 150;
    return x >= boxX && x <= boxX + 150 && y >= boxY && y <= boxY + 300;
  }

  // ---- set pieces ------------------------------------------------------------
  _startSetPiece(type, team, x, y) {
    this.state = 'setpiece';
    this.stateT = 0;
    this.ball.reset(x, y);
    this.ball.lastTouch = team === this.homeTeam ? 'home' : 'away';
    const taker = this._nearestTo(team, x, y);
    this.setPiece = { type, team, x, y, tx: x, ty: y, taker, phase: 'aim' };
    // Default aim: a throw-in goes to the nearest teammate, infield.
    if (type === 'throwin') {
      const mate = this._nearestTo(team, x, y);
      if (mate) {
        this.setPiece.tx = clamp(mate.x, this.pitch.x + 40, this.pitch.x + this.pitch.w - 40);
        this.setPiece.ty = clamp(mate.y, this.pitch.y + 60, this.pitch.y + this.pitch.h - 60);
      } else {
        this.setPiece.tx = clamp(x + this.attackDir(team) * 160, this.pitch.x + 40, this.pitch.x + this.pitch.w - 40);
        this.setPiece.ty = clamp(y, this.pitch.y + 80, this.pitch.y + this.pitch.h - 80);
      }
    }
    // Line the teams up: taker on the ball, others hold shape.
    for (const pp of this.pitchPlayers) {
      if (pp === taker) { pp.x = x; pp.y = y; }
      else { pp.x = pp.homeX; pp.y = pp.homeY; }
    }
    if (type === 'corner') {
      team.corners += 1;
      this.say(pick(this.rng, COMMENTARY.corner));
      this.addEvent(this.minuteNow(), `Tendangan sudut — ${team.club.short}`, 'info');
    } else if (type === 'freekick') {
      this.addEvent(this.minuteNow(), `Tendangan bebas — ${team.club.short}`, 'info');
    }
    this._pickControlled();
  }

  _nearestTo(team, x, y) {
    let best = null, bd = 1e9;
    for (const p of this.teamPlayers(team)) {
      if (p.pos === 'GK') continue;
      const d = dist(p.x, p.y, x, y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  _executeSetPiece(kind) {
    const sp = this.setPiece;
    if (!sp) return;
    const taker = sp.taker;
    const d = dist(sp.x, sp.y, sp.tx, sp.ty);
    if (kind === 'shoot' && (sp.type === 'freekick' || sp.type === 'penalty')) {
      // Direct shot at goal from the set piece.
      const dir = this.attackDir(sp.team);
      const goalX = dir > 0 ? this.pitch.x + this.pitch.w : this.pitch.x;
      const goalY = this.pitch.y + this.pitch.h / 2;
      const ang = angleTo(sp.x, sp.y, goalX, goalY + (this.rng() - 0.5) * 60);
      const speed = 620 + this.rng() * 160;
      this._kickBall(taker, Math.cos(ang) * speed, Math.sin(ang) * speed, 130);
      const oc = this._rollShotOutcome(sp.team, taker, 0.8, d, true);
      this._pendingShot = { shooter: taker, onTarget: true, power: 0.8, dist: d, willSave: oc.willSave, willBlock: oc.willBlock };
      sp.team.shots += 1;
    } else {
      // Chip / cross to the target point. Throw-ins must stay infield.
      if (sp.type === 'throwin') {
        sp.tx = clamp(sp.tx, this.pitch.x + 40, this.pitch.x + this.pitch.w - 40);
        sp.ty = clamp(sp.ty, this.pitch.y + 60, this.pitch.y + this.pitch.h - 60);
      }
      const speed = clamp(300 + d * 0.55, 320, 640);
      const ang = angleTo(sp.x, sp.y, sp.tx, sp.ty);
      const err = (this.rng() - 0.5) * 46;
      this._kickBall(taker, Math.cos(ang + err / 200) * speed, Math.sin(ang + err / 200) * speed, 170);
      this._pendingReceiver = null;
      this.pendingOffside = null;
    }
    this.setPiece = null;
    this.state = 'play';
    this.stateT = 0;
  }

  _updateSetPiece(dt, input) {
    const sp = this.setPiece;
    if (!sp) { this.state = 'play'; return; }
    this.stateT += dt;
    // Move the target cursor with the movement keys / mouse.
    const range = sp.type === 'corner' ? 320 : 420;
    if (input) {
      sp.tx = clamp(sp.tx + input.moveX * 420 * dt, sp.x - range, sp.x + range);
      sp.ty = clamp(sp.ty + input.moveY * 420 * dt, sp.y - range, sp.y + range);
      const click = input.consumeClick();
      if (click) { sp.tx = clamp(click.x, this.pitch.x, this.pitch.x + this.pitch.w); sp.ty = clamp(click.y, this.pitch.y, this.pitch.y + this.pitch.h); }
      if (input.wasPressed('x') || input.wasPressed(' ') || input.wasPressed('c')) this._executeSetPiece('pass');
      if (input.wasPressed('z')) this._executeSetPiece('shoot');
    }
    // AI takes its own set pieces after a short aim.
    if (this.attract || (sp.team !== this.homeTeam && !this.attract)) {
      if (this.stateT > 1.1) {
        const dir = this.attackDir(sp.team);
        if (sp.type === 'throwin') {
          // Throw to the nearest teammate, always infield.
          const mate = this._nearestTo(sp.team, sp.x, sp.y);
          if (mate) {
            sp.tx = clamp(mate.x, this.pitch.x + 40, this.pitch.x + this.pitch.w - 40);
            sp.ty = clamp(mate.y, this.pitch.y + 60, this.pitch.y + this.pitch.h - 60);
          }
          this._executeSetPiece('pass');
        } else if (sp.type === 'corner') {
          const goalX = dir > 0 ? this.pitch.x + this.pitch.w : this.pitch.x;
          sp.tx = goalX - dir * 120;
          sp.ty = this.pitch.y + this.pitch.h / 2 + (this.rng() - 0.5) * 200;
          this._executeSetPiece('pass');
        } else if (sp.type === 'freekick' && dist(sp.x, sp.y, dir > 0 ? this.pitch.x + this.pitch.w : this.pitch.x, this.pitch.y + this.pitch.h / 2) < 300 && this.rng() < 0.5) {
          this._executeSetPiece('shoot');
        } else {
          sp.tx = sp.x + dir * (140 + this.rng() * 120);
          sp.ty = clamp(sp.y + (this.rng() - 0.5) * 260, this.pitch.y + 30, this.pitch.y + this.pitch.h - 30);
          this._executeSetPiece('pass');
        }
      }
    }
    // Keep the taker glued to the ball.
    if (sp.taker) { sp.taker.x = sp.x; sp.taker.y = sp.y; }
  }

  // ---- penalty kick (foul in the box) ------------------------------------------
  _startPenaltyKick(team, spot) {
    this.state = 'penaltykick';
    this.stateT = 0;
    const dir = this.attackDir(team);
    const goalX = dir > 0 ? this.pitch.x + this.pitch.w : this.pitch.x;
    const goalY = this.pitch.y + this.pitch.h / 2;
    const px = goalX - dir * 190;
    this.ball.reset(px, goalY);
    const taker = this._nearestTo(team, px, goalY);
    this.penaltyKick = { team, taker, px, goalY, aimX: goalX, aimY: goalY, power: 0.5, phase: 'aim', after: 'resume' };
    if (taker) { taker.x = px; taker.y = goalY; }
    this.addEvent(this.minuteNow(), `PENALTI! ${team.club.name} mendapat hadiah penalti!`, 'penalty');
    this.say('Penalti! Semua mata tertuju pada titik putih.');
    this.audio.whistle(1);
  }

  // ---- shootout ----------------------------------------------------------------
  startShootout(homeFirst = true) {
    this.state = 'shootout';
    this.stateT = 0;
    this.shootout = {
      round: 1, turn: homeFirst ? 'home' : 'away',
      homeTaken: 0, awayTaken: 0, homeScored: 0, awayScored: 0,
      phase: 'aim', aimX: 0, aimY: 0, power: 0.55, taker: null, keeper: null,
      log: [],
    };
    this._setupShootoutKick();
  }

  _setupShootoutKick() {
    const so = this.shootout;
    const team = so.turn === 'home' ? this.homeTeam : this.awayTeam;
    const dir = this.attackDir(team);
    const goalX = dir > 0 ? this.pitch.x + this.pitch.w : this.pitch.x;
    const goalY = this.pitch.y + this.pitch.h / 2;
    const px = goalX - dir * 190;
    this.ball.reset(px, goalY);
    so.taker = this._nearestTo(team, px, goalY);
    so.keeper = this.pitchPlayers.find((p) => p.team === this.otherTeam(team) && p.pos === 'GK');
    if (so.taker) { so.taker.x = px; so.taker.y = goalY; }
    if (so.keeper) { so.keeper.x = goalX - dir * 20; so.keeper.y = goalY; so.keeper.diveT = 0; }
    so.aimX = goalX; so.aimY = goalY + (this.rng() - 0.5) * 80;
    so.power = 0.55;
    so.phase = 'aim';
    this.stateT = 0;
  }

  _resolveShootoutKick() {
    const so = this.shootout;
    const team = so.turn === 'home' ? this.homeTeam : this.awayTeam;
    const dir = this.attackDir(team);
    const goalX = dir > 0 ? this.pitch.x + this.pitch.w : this.pitch.x;
    const goalY = this.pitch.y + this.pitch.h / 2;
    // Keeper picks a dive side; user keeper dives by input, AI keeper guesses.
    let dive = 0;
    if (this.attract || team !== this.homeTeam) {
      dive = this.rng() < 0.5 ? -1 : 1;
      if (this.rng() < 0.2) dive = 0;
    } else {
      dive = so.aimY < goalY ? -1 : 1;
      if (this.rng() < 0.45) dive = -dive; // keepers guess wrong often
    }
    const aimOff = so.aimY - goalY;
    const missed = Math.abs(aimOff) > CONFIG.goalMouth / 2 + 12 || this.rng() < 0.06;
    const saved = !missed && Math.sign(aimOff) === dive && this.rng() < 0.72;
    const scored = !missed && !saved;
    if (so.turn === 'home') { so.homeTaken += 1; if (scored) so.homeScored += 1; }
    else { so.awayTaken += 1; if (scored) so.awayScored += 1; }
    so.log.push(`${so.turn === 'home' ? team.club.short : team.club.short} ${scored ? 'GOL' : missed ? 'MELESET' : 'GAGAL'}`);
    if (scored) {
      team.score += 1;
      this.audio.cheer(true); this.audio.goalHorn();
      this.say('GOOOL dari titik penalti!');
      this.crowdTarget = 100;
    } else if (missed) {
      this.say('Penalti meleset! Stadion menahan napas.');
    } else {
      this.audio.save();
      this.say('Kiper menebak arah dengan benar — penalti digagalkan!');
    }
    // Ball flies toward the aim point for the visual.
    const ang = angleTo(this.ball.x, this.ball.y, goalX, so.aimY);
    this.ball.kick(Math.cos(ang) * 640, Math.sin(ang) * 640, 90);
    so.phase = 'result';
    this.stateT = 0;
    this._checkShootoutEnd();
  }

  _checkShootoutEnd() {
    const so = this.shootout;
    const hLeft = 5 - so.homeTaken, aLeft = 5 - so.awayTaken;
    const sudden = so.homeTaken >= 5 && so.awayTaken >= 5;
    let winner = null;
    if (!sudden) {
      if (so.homeScored > so.awayScored + aLeft) winner = this.homeTeam;
      if (so.awayScored > so.homeScored + hLeft) winner = this.awayTeam;
    } else if (so.homeTaken === so.awayTaken && so.homeScored !== so.awayScored) {
      winner = so.homeScored > so.awayScored ? this.homeTeam : this.awayTeam;
    }
    if (winner) {
      so.winner = winner;
      so.phase = 'done';
    }
  }

  _updateShootout(dt, input) {
    const so = this.shootout;
    if (!so) return;
    this.stateT += dt;
    this.ball.update(dt);
    if (so.phase === 'aim') {
      const team = so.turn === 'home' ? this.homeTeam : this.awayTeam;
      const isUserTurn = team === this.homeTeam && !this.attract;
      if (isUserTurn && input) {
        so.aimY = clamp(so.aimY + input.moveY * 320 * dt, this.pitch.y + this.pitch.h / 2 - 110, this.pitch.y + this.pitch.h / 2 + 110);
        if (input.down('z')) so.power = clamp(so.power + dt / 0.7, 0.2, 1);
        if (input.wasPressed('x') || input.wasPressed(' ') || input.wasPressed('c')) {
          so.phase = 'kick';
          this._resolveShootoutKick();
        }
      } else if (this.stateT > 1.4) {
        // AI picks a corner.
        const goalY = this.pitch.y + this.pitch.h / 2;
        so.aimY = goalY + (this.rng() < 0.5 ? -1 : 1) * (30 + this.rng() * 50);
        so.power = 0.55 + this.rng() * 0.35;
        so.phase = 'kick';
        this._resolveShootoutKick();
      }
    } else if (so.phase === 'result' && this.stateT > 2.2) {
      if (so.phase === 'done' || so.winner) {
        this.winner = so.winner;
        this.state = 'fulltime';
        this.stateT = 0;
        this._finishMatch();
        return;
      }
      so.turn = so.turn === 'home' ? 'away' : 'home';
      if (so.turn === 'home') so.round += 1;
      this._setupShootoutKick();
    }
  }

  // ---- goals, restarts, clock -----------------------------------------------------
  _onGoal(scoringTeam, shooter) {
    scoringTeam.score += 1;
    this._lastScorer = scoringTeam;
    if (shooter) {
      // shooter is a PitchPlayer; goals live on its squad record.
      const rec = shooter.data || shooter;
      rec.goals = (rec.goals || 0) + 1;
    }
    const min = this.minuteNow();
    this.addEvent(min, `GOOOL ${min}' — ${shooter ? shooter.name : 'Gol'} (${scoringTeam.club.short})`, 'goal');
    this.say(pick(this.rng, COMMENTARY.goal));
    this.audio.cheer(true);
    this.audio.goalHorn();
    this.crowd = 100; this.crowdTarget = 96;
    this.goalFlash = 1;
    this.shake = 0.8;
    this.hitStop = 0.12;
    // Confetti burst is drawn by the renderer from this flag.
    this.state = 'goal';
    this.stateT = 0;
    this._pendingShot = null;
    // MotM tracking: most goals + assists.
    this._updateMotm();
  }

  _updateMotm() {
    const all = [...this.homeTeam.players, ...this.awayTeam.players];
    this.motm = all.slice().sort((a, b) => (b.goals * 2 + b.assists) - (a.goals * 2 + a.assists))[0];
  }

  _handleBallOut(out) {
    const last = this.ball.lastTouch; // 'home' | 'away'
    const other = last === 'home' ? this.awayTeam : this.homeTeam;
    const toucher = last === 'home' ? this.homeTeam : this.awayTeam;
    if (out.type === 'goal') {
      // Which team attacked that end?
      const scoring = out.side === 'right'
        ? (this.attackDir(this.homeTeam) > 0 ? this.homeTeam : this.awayTeam)
        : (this.attackDir(this.homeTeam) < 0 ? this.homeTeam : this.awayTeam);
      const shooter = this._pendingShot ? this._pendingShot.shooter : this.ball.lastTouchPlayer;
      // Record the shot.
      if (this._pendingShot) {
        this.shotMap.push({ x: this._pendingShot.shooter.x, y: this._pendingShot.shooter.y, scored: true, team: scoring });
        this._pendingShot.shooter.team.shotsOnTarget += 1;
      }
      this._onGoal(scoring, shooter);
      return;
    }
    if (out.type === 'goal-line') {
      // A shot that went out: record the miss on the shot map.
      if (this._pendingShot) {
        const s = this._pendingShot;
        this.shotMap.push({ x: s.shooter.x, y: s.shooter.y, scored: false, team: s.shooter.team });
        if (s.onTarget) s.shooter.team.shotsOnTarget += 1;
        else this.say(pick(this.rng, COMMENTARY.nearMiss));
        this._pendingShot = null;
      }
      // Corner if the defending team touched it last, else goal kick.
      const defending = out.side === 'right'
        ? (this.attackDir(this.homeTeam) > 0 ? this.awayTeam : this.homeTeam)
        : (this.attackDir(this.homeTeam) < 0 ? this.awayTeam : this.homeTeam);
      const cornerSide = last === (defending === this.homeTeam ? 'home' : 'away');
      // If the last touch was by the defending team -> corner for attackers.
      if (cornerSide) {
        const attackers = this.otherTeam(defending);
        const y = out.side === 'right' ? this.ball.y : this.ball.y;
        const cx = out.side === 'left' ? this.pitch.x + 4 : this.pitch.x + this.pitch.w - 4;
        const cy = this.ball.y < this.pitch.y + this.pitch.h / 2 ? this.pitch.y + 4 : this.pitch.y + this.pitch.h - 4;
        this._startSetPiece('corner', attackers, cx, cy);
      } else {
        const gk = this.teamPlayers(defending).find((p) => p.pos === 'GK');
        const dir = this.attackDir(defending);
        const gx = dir > 0 ? this.pitch.x + 60 : this.pitch.x + this.pitch.w - 60;
        this._startSetPiece('goalkick', defending, gx, this.pitch.y + this.pitch.h / 2);
        if (gk) { gk.x = gx; gk.y = this.pitch.y + this.pitch.h / 2; }
      }
      return;
    }
    if (out.type === 'touchline') {
      // Throw-in for the team that did NOT touch it last, at the exit point.
      const takers = this.otherTeam(toucher);
      const tx = clamp(this.ball.x, this.pitch.x + 10, this.pitch.x + this.pitch.w - 10);
      const ty = out.side === 'top' ? this.pitch.y + 4 : this.pitch.y + this.pitch.h - 4;
      this._startSetPiece('throwin', takers, tx, ty);
    }
  }

  _finishMatch() {
    this._updateMotm();
    this.audio.longWhistle();
    this.say(pick(this.rng, COMMENTARY.fulltime));
    if (this.homeTeam.score === this.awayTeam.score) {
      if (this.isCup && this.half <= 2) {
        // Cup draw at 90': extra time.
        this.half = 3;
        this.clockSec = 0;
        this.state = 'kickoff';
        this.stateT = 0;
        this.kickoffTeam = this.homeTeam;
        this._repositionForKickoff(this.homeTeam);
        this.addEvent(90, 'Perpanjangan waktu dimulai — 2x15 menit.', 'info');
        this.say('Imbang di waktu normal! Lanjut ke perpanjangan waktu.');
        return;
      }
      if (this.isCup && this.half >= 4) {
        this.startShootout(true);
        return;
      }
    }
    this.winner = this.homeTeam.score > this.awayTeam.score ? this.homeTeam
      : this.awayTeam.score > this.homeTeam.score ? this.awayTeam : null;
    this.state = 'fulltime';
    this.stateT = 0;
  }

  _toHalftime() {
    this.audio.whistle(2);
    this.say(pick(this.rng, COMMENTARY.halftime));
    this.addEvent(45, 'Babak pertama selesai.', 'info');
    this.state = 'halftime';
    this.stateT = 0;
    // Small stamina recovery at the break.
    for (const pp of this.pitchPlayers) pp.data.stamina = clamp(pp.data.stamina + 18, 0, 100);
  }

  // ---- main update ------------------------------------------------------------------
  update(dt, input) {
    // Hit-stop freezes the world briefly on big moments.
    if (this.hitStop > 0) { this.hitStop -= dt; return; }
    if (this.goalFlash > 0) this.goalFlash = Math.max(0, this.goalFlash - dt * 0.6);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 1.8);
    if (this.commentaryT > 0) this.commentaryT -= dt;
    this.crowd += (this.crowdTarget - this.crowd) * dt * 0.5;
    if (this.crowdTarget > 40) this.crowdTarget = Math.max(40, this.crowdTarget - dt * 1.2);
    this.audio.setCrowdLevel(this.crowd / 100);

    switch (this.state) {
      case 'kickoff': {
        this.stateT += dt;
        if (this.stateT > 1.2) { this.state = 'play'; this.stateT = 0; }
        return;
      }
      case 'goal': {
        this.stateT += dt;
        this.ball.update(dt);
        if (this.stateT > CONFIG.goalCelebrationSec) {
          this.kickoffTeam = this.otherTeam(this._lastScorerTeam());
          this._repositionForKickoff(this.kickoffTeam);
          this.state = 'kickoff';
          this.stateT = 0;
        }
        return;
      }
      case 'halftime': {
        this.stateT += dt;
        if (this.stateT > CONFIG.halftimeSec) {
          this.half = 2;
          this.clockSec = 0;
          this.kickoffTeam = this.awayTeam;
          this._repositionForKickoff(this.awayTeam);
          this.state = 'kickoff';
          this.stateT = 0;
          this.say('Babak kedua dimulai!');
          this.audio.whistle(1);
        }
        return;
      }
      case 'setpiece': this._updateSetPiece(dt, input); return;
      case 'shootout': this._updateShootout(dt, input); return;
      case 'penaltykick': this._updatePenaltyKick(dt, input); return;
      case 'fulltime': this.stateT += dt; return;
      case 'paused': return;
      case 'play': break;
      default: return;
    }

    // ---- live play ----
    this.clockSec += dt;
    this.playSec = (this.playSec || 0) + dt;
    // Cooldown timers tick for every player, not just the controlled one.
    for (const pp of this.pitchPlayers) {
      if (pp.tackleT > 0) pp.tackleT -= dt;
      if (pp.slideT > 0) pp.slideT -= dt;
      if (pp.skillT > 0) pp.skillT -= dt;
      if (pp.diveT > 0) pp.diveT -= dt;
    }
    const halfLen = this.half > 2 ? CONFIG.extraTimeHalfSec : CONFIG.halfLengthSec;
    if (this.clockSec >= halfLen && !this.isTraining) {
      if (this.half === 1) { this._toHalftime(); return; }
      if (this.half === 2) { this._finishMatch(); return; }
      if (this.half === 3) {
        this.half = 4; this.clockSec = 0;
        this.kickoffTeam = this.awayTeam;
        this._repositionForKickoff(this.awayTeam);
        this.state = 'kickoff'; this.stateT = 0;
        return;
      }
      if (this.half === 4) { this._finishMatch(); return; }
    }

    // Possession time.
    if (this.ballCarrier) {
      const t = this.ballCarrier.team;
      t.possessionSec += dt;
    }
    if (this._noTrapT > 0) this._noTrapT -= dt;

    // Human control + AI steering every frame; pass/shoot decisions on a tick.
    if (this.state === 'play') {
      if (!this.attract) this._humanControl(dt, input);
      this._aiTick(dt);
      this._updateCarrier(dt);
    }

    // Ball physics + loose-ball pickups.
    this.ball.update(dt);
    this._resolveLooseBall();
    this._separatePlayers();

    // Out of bounds?
    const out = this.ball.outOfBounds();
    if (out && this.state === 'play') {
      // A shot that hit the post stays in play; goals are handled here.
      if (out.type === 'goal' && this._pendingShot && this.ball.z > 46) {
        // Over the bar: treat as goal-line, not a goal.
        this.ball.x = clamp(this.ball.x, this.pitch.x, this.pitch.x + this.pitch.w);
        this.ball.z = 0;
      } else {
        this._handleBallOut(out);
        return;
      }
    }

    // Keeper dives at live shots.
    this._keeperSaveCheck();

    // Keep everyone inside the pitch.
    for (const pp of this.pitchPlayers) pp.keepInPitch(this.pitch);
    this.ball.clampToPitch();
  }

  _lastScorerTeam() {
    return this._lastScorer || this.homeTeam;
  }

  _aiTick(dt) {
    const home = this.homeTeam, away = this.awayTeam;
    const carrier = this.ballCarrier;
    // Carrier pass/shoot decisions happen on a slower tick so play reads deliberate.
    this.decisionT -= dt;
    const decide = this.decisionT <= 0;
    if (decide) this.decisionT = CONFIG.aiReactionSec;
    const homeHas = carrier && carrier.team === home;
    // Attacking team: carrier decides, others make runs.
    if (carrier) {
      const atkTeam = carrier.team;
      const defTeam = this.otherTeam(atkTeam);
      if (decide && (this.attract || carrier.team !== home)) {
        this.ai.carrierDecision(carrier, dt);
      }
      this.ai.updateAttacking(atkTeam, this.teamPlayers(atkTeam), dt);
      this.ai.updateDefending(defTeam, this.teamPlayers(defTeam), dt);
    } else {
      // Loose ball: the intended receiver runs to meet the pass; everyone
      // else chases only if they are the closest.
      for (const team of [home, away]) {
        const players = this.teamPlayers(team);
        const closest = this.ai.closestToBall(team, players);
        for (const p of players) {
          if (p === this.controlled) continue;
          if (p.pos === 'GK') { this.ai._updateKeeper(p, dt); continue; }
          if (this._pendingReceiver === p) {
            // Meet the pass: run to the ball's path, slightly ahead of it.
            const ix = this.ball.x + this.ball.vx * 0.18;
            const iy = this.ball.y + this.ball.vy * 0.18;
            p.steer(ix, iy, dt, p.speedNow(false) * 1.2);
          } else if (p === closest) {
            p.steer(this.ball.x, this.ball.y, dt, p.speedNow(false) * 1.05);
          } else {
            p.steer(p.homeX, p.homeY, dt, p.speedNow(false) * 0.85);
          }
          p.regenStamina(dt);
        }
      }
    }
  }

  _updateCarrier(dt) {
    const c = this.ballCarrier;
    if (!c) return;
    // If the human controls the carrier, the ball follows their movement.
    if (!this.attract && c === this.controlled) {
      this.carryBall(c, dt);
      return;
    }
    // AI carrier keeps dribbling toward its stored target between decision ticks.
    if (c.pos !== 'GK') {
      if (this.attract || c.team !== this.homeTeam) {
        const sprint = c.stamina > 40;
        c.steer(c.targetX || c.x, c.targetY || c.y, dt, c.speedNow(sprint) * this.difficulty.aiSpeed);
      }
      this.carryBall(c, dt);
    }
  }

  _resolveLooseBall() {
    if (this.ballCarrier) return;
    const b = this.ball;
    if (b.z > 26) return; // airborne: nobody traps it yet
    for (const p of this.pitchPlayers) {
      if (p.data.red) continue;
      if (this._noTrapT > 0 && p === this._noTrapPlayer) continue; // own kick
      const d = dist(p.x, p.y, b.x, b.y);
      if (d < 20 && b.speed() < 520) {
        // Offside check on reception.
        if (this.pendingOffside && this.pendingOffside.player === p && this.pendingOffside.wasOffside) {
          this.pendingOffside = null;
          this._pendingReceiver = null;
          this._awardOffside(p);
          return;
        }
        this.pendingOffside = null;
        this.ballCarrier = p;
        // A completed pass: the intended receiver took it cleanly.
        if (this._pendingReceiver === p) p.team.passesDone += 1;
        this._pendingReceiver = null;
        this.ball.vx = 0; this.ball.vy = 0; this.ball.vz = 0;
        b.lastTouch = p.team === this.homeTeam ? 'home' : 'away';
        b.lastTouchPlayer = p;
        if (this._pendingShot) {
          // A shot was blocked / caught: record it.
          if (p.pos === 'GK' && p.team !== this._pendingShot.shooter.team) {
            this._pendingShot.shooter.team.shotsOnTarget += 1;
            this.say(pick(this.rng, COMMENTARY.save));
            this.audio.save();
            this.crowdTarget = clamp(this.crowdTarget + 8, 0, 100);
          }
          this._pendingShot = null;
        }
        if (!this.attract && p.team === this.homeTeam) this.controlled = p;
        return;
      }
    }
  }

  _awardOffside(player) {
    const team = this.otherTeam(player.team);
    player.team.offsides += 1;
    this.say(pick(this.rng, COMMENTARY.offside));
    this.addEvent(this.minuteNow(), `Offside — ${player.name} (${player.team.club.short})`, 'offside');
    this.audio.whistle(1);
    this._startSetPiece('freekick', team, player.x, player.y);
  }

  _separatePlayers() {
    const ps = this.pitchPlayers;
    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        ps[i].separate(ps[j]);
      }
    }
  }

  // Keeper save / block: executes the single decision made when the shot was
  // struck, once the ball gets close to the goal. Never re-rolls per frame.
  _keeperSaveCheck() {
    if (!this._pendingShot || !this._pendingShot.onTarget) return;
    const shot = this._pendingShot;
    const shooterTeam = shot.shooter.team;
    const defTeam = this.otherTeam(shooterTeam);
    const dir = this.attackDir(shooterTeam);
    const goalX = dir > 0 ? this.pitch.x + this.pitch.w : this.pitch.x;
    const goalY = this.pitch.y + this.pitch.h / 2;
    const gk = this.pitchPlayers.find((p) => p.team === defTeam && p.pos === 'GK');
    if (!gk) return;
    const distToGoal = Math.abs(this.ball.x - goalX);
    if (distToGoal > 240 || this.ball.speed() < 240) return;
    // Block first: a defender deflects it (often out for a corner).
    if (shot.willBlock && !shot.blockDone) {
      shot.blockDone = true;
      const side = this.rng() < 0.5 ? -1 : 1;
      const deflectAng = angleTo(this.ball.x, this.ball.y, goalX, goalY + side * (80 + this.rng() * 80));
      this.ball.vx = Math.cos(deflectAng) * 380;
      this.ball.vy = Math.sin(deflectAng) * 380;
      this.ball.vz = 50;
      // The blocker touched it last: out over the goal line is a corner.
      this.ball.lastTouch = defTeam === this.homeTeam ? 'home' : 'away';
      this.ball.lastTouchPlayer = this.pitchPlayers.find((p) => p.team === defTeam && p.pos === 'DF') || null;
      this.shotMap.push({ x: shot.shooter.x, y: shot.shooter.y, scored: false, team: shooterTeam });
      this.addEvent(this.minuteNow(), `Blok! Tembakan dihadang bek.`, 'info');
      this.audio.kick(0.35);
      this._pendingShot = null;
      return;
    }
    // Parry: the keeper dives and pushes it away.
    if (shot.willSave && !shot.saveDone) {
      shot.saveDone = true;
      gk.diveT = 0.7;
      gk.diveDir = this.ball.y > gk.y ? 1 : -1;
      const deflect = (this.rng() - 0.5) * 2;
      this.ball.vx = -this.ball.vx * 0.25 + deflect * 120;
      this.ball.vy = (this.rng() - 0.5) * 420;
      this.ball.vz = 60;
      // The keeper touched it last: out over the goal line is a corner.
      this.ball.lastTouch = defTeam === this.homeTeam ? 'home' : 'away';
      this.ball.lastTouchPlayer = gk;
      shooterTeam.shotsOnTarget += 1;
      this.shotMap.push({ x: shot.shooter.x, y: shot.shooter.y, scored: false, team: shooterTeam });
      this.say(pick(this.rng, COMMENTARY.save));
      this.audio.save();
      this.crowdTarget = clamp(this.crowdTarget + 10, 0, 100);
      this._pendingShot = null;
      this.hitStop = 0.06;
      this.shake = Math.max(this.shake, 0.3);
    }
  }

  _updatePenaltyKick(dt, input) {
    const pk = this.penaltyKick;
    if (!pk) { this.state = 'play'; return; }
    this.stateT += dt;
    const dir = this.attackDir(pk.team);
    const goalX = dir > 0 ? this.pitch.x + this.pitch.w : this.pitch.x;
    const goalY = this.pitch.y + this.pitch.h / 2;
    if (pk.phase === 'aim') {
      const isUser = pk.team === this.homeTeam && !this.attract;
      if (isUser && input) {
        pk.aimY = clamp(pk.aimY + input.moveY * 300 * dt, goalY - 90, goalY + 90);
        if (input.down('z')) pk.power = clamp(pk.power + dt / 0.7, 0.2, 1);
        if (input.wasPressed('x') || input.wasPressed(' ') || input.wasPressed('c')) {
          pk.phase = 'done';
          this._resolvePenaltyKick();
        }
      } else if (this.stateT > 1.3) {
        pk.aimY = goalY + (this.rng() < 0.5 ? -1 : 1) * (26 + this.rng() * 46);
        pk.power = 0.6 + this.rng() * 0.3;
        pk.phase = 'done';
        this._resolvePenaltyKick();
      }
    } else if (this.stateT > 2.4) {
      this.penaltyKick = null;
      this.state = 'play';
      this.stateT = 0;
    }
    this.ball.update(dt);
  }

  _resolvePenaltyKick() {
    const pk = this.penaltyKick;
    const dir = this.attackDir(pk.team);
    const goalX = dir > 0 ? this.pitch.x + this.pitch.w : this.pitch.x;
    const goalY = this.pitch.y + this.pitch.h / 2;
    const gk = this.pitchPlayers.find((p) => p.team === this.otherTeam(pk.team) && p.pos === 'GK');
    const dive = this.rng() < 0.5 ? -1 : 1;
    if (gk) { gk.diveT = 0.7; gk.diveDir = dive; }
    const aimOff = pk.aimY - goalY;
    const missed = Math.abs(aimOff) > CONFIG.goalMouth / 2 + 10 || this.rng() < 0.05;
    const saved = !missed && Math.sign(aimOff) === dive && this.rng() < 0.7;
    const ang = angleTo(this.ball.x, this.ball.y, goalX, pk.aimY);
    this.ball.kick(Math.cos(ang) * 660, Math.sin(ang) * 660, 70);
    if (!missed && !saved) {
      pk.team.score += 1;
      if (pk.taker) { const rec = pk.taker.data || pk.taker; rec.goals = (rec.goals || 0) + 1; }
      this.addEvent(this.minuteNow(), `GOOOL ${this.minuteNow()}' — Penalti! ${pk.taker ? pk.taker.name : ''} (${pk.team.club.short})`, 'goal');
      this.say(pick(this.rng, COMMENTARY.goal));
      this.audio.cheer(true); this.audio.goalHorn();
      this.crowd = 100;
      this._lastScorer = pk.team;
      this._lastScorerTeam();
      this.state = 'goal';
      this.stateT = 0;
    } else {
      this.say(missed ? 'Penalti meleset!' : 'Kiper menggagalkan penalti!');
      this.audio.save();
      this.stateT = 0;
      // Resume with a goal kick for the defending team.
      setTimeout(() => {}, 0);
    }
  }

  // ---- stats for the HUD ---------------------------------------------------------
  possessionPct(team) {
    const total = this.homeTeam.possessionSec + this.awayTeam.possessionSec;
    if (total < 1) return team === this.homeTeam ? 50 : 50;
    const mine = team.possessionSec / total;
    return Math.round(mine * 100);
  }

  // Substitute a player (from the pause menu). Returns a message.
  doSubstitute(team, outPlayer, inPlayer) {
    if (team.substitute(outPlayer, inPlayer)) {
      // Swap the pitch player object to the new squad member.
      const idx = this.pitchPlayers.findIndex((p) => p.data === outPlayer);
      if (idx >= 0) {
        const slot = this.pitchPlayers[idx].slot;
        const np = new PitchPlayer(inPlayer, team, slot);
        np.x = this.pitchPlayers[idx].x; np.y = this.pitchPlayers[idx].y;
        np.homeX = this.pitchPlayers[idx].homeX; np.homeY = this.pitchPlayers[idx].homeY;
        this.pitchPlayers[idx] = np;
        if (this.controlled && this.controlled.data === outPlayer) this.controlled = np;
      }
      this.addEvent(this.minuteNow(), `Pergantian — ${inPlayer.name} masuk, ${outPlayer.name} keluar (${team.club.short})`, 'sub');
      this.say(pick(this.rng, COMMENTARY.sub));
      return true;
    }
    return false;
  }

  setMentality(key) {
    if (!MENTALITIES[key]) return;
    this.homeTeam.mentality = key;
    this.formationChanges += 1;
  }
  setFormation(key) {
    if (!['4-4-2', '4-3-3', '3-5-2'].includes(key)) return;
    this.homeTeam.formation = key;
    // Re-home the outfield players.
    for (const pp of this.pitchPlayers) {
      if (pp.team !== this.homeTeam || pp.pos === 'GK') continue;
      const home = pp.team.homePos(pp.slot, this.pitch, this.attackDir(pp.team));
      pp.homeX = home.x; pp.homeY = home.y;
    }
  }

  // Pause / resume (kept in the match so the HUD and main loop share one flag).
  pause() { if (this.state === 'play' || this.state === 'setpiece') { this.prevState = this.state; this.state = 'paused'; } }
  resume() { if (this.state === 'paused') this.state = this.prevState || 'play'; }
}
