// Boot + game loop + screen wiring. One requestAnimationFrame loop, fixed
// 60 Hz simulation steps, interpolated rendering. URL hooks for screenshots:
//   ?shot=play    — kick-off straight into live play (AI vs AI)
//   ?shot=goal    — fast-forward an AI match until a goal celebration
//   ?shot=setpiece— corner set-piece with the aim cursor showing
//   ?shot=pens    — penalty shootout, first kick aiming
//   ?shot=league  — league table screen   ?shot=cup — cup bracket screen
//   ?auto=1       — the AI plays the user's team too (demo / attract mode)
import { CONFIG } from './config.js';
import { Input } from './input.js';
import { AudioEngine } from './audio.js';
import { Match } from './match.js';
import { Renderer } from './render.js';
import { HUD } from './hud.js';
import { ModeManager } from './modes.js';

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const AUTO = params.get('auto') === '1';

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.hudRoot = document.getElementById('hud');
    this.screensRoot = document.getElementById('screens');
    this.audio = new AudioEngine();
    this.input = new Input(this.canvas);
    this.renderer = new Renderer(this.canvas);
    this.match = null;
    this.modes = null;
    this.hud = null;
    this.last = performance.now();
    this.acc = 0;
    this.ftShown = false;
    this._btnQueue = [];
    this._wire();
  }

  _wire() {
    this.renderer.resize();
    window.addEventListener('resize', () => this.renderer.resize());
    this.modes = new ModeManager(this.screensRoot, {
      audio: this.audio,
      onStartMatch: (opts, ctx) => this.startMatch(opts, ctx),
      onQuitToMenu: (action) => this._fromPause(action),
    });
    this.modes.onCeremony = () => {
      this.renderer.spawnConfetti();
      this.audio.cheer(true);
      this.audio.goalHorn();
    };
    // First gesture unlocks audio.
    const unlock = () => this.audio.ensure();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  startMatch(opts, ctx) {
    this.audio.ensure();
    this.modes.hideAll();
    this.modes.context = ctx;
    const match = new Match({ ...opts, audio: this.audio, attract: AUTO });
    this.match = match;
    this.ftShown = false;
    this.hud = new HUD(this.hudRoot, match, {
      onPause: () => this.togglePause(),
      onMute: () => this.toggleMute(),
      onTactics: () => { if (this.hud) this.hud.renderTactics(); },
      onButton: (name) => this.uiAction(name),
    });
    this.hud.show(true);
    this.hud.modeLabel.textContent = ctx.kind === 'league' ? 'LIGA NUSANTARA'
      : ctx.kind === 'cup' ? 'PIALA NUSANTARA'
      : ctx.kind === 'penalties' ? 'ADU PENALTI'
      : ctx.kind === 'training' ? 'LATIHAN'
      : 'KICK-OFF · NUSANTARA CUP';
    if (opts.mode === 'penalties') {
      match.homeTeam.resetMatch();
      match.awayTeam.resetMatch();
      match._buildPlayers();
      match.half = 1;
      match.clockSec = 0;
      match._repositionForKickoff(match.homeTeam);
      match.state = 'shootout';
      match.startShootout(true);
    } else {
      match.startMatch();
    }
  }

  _fromPause(action) {
    if (action === 'resume') this.togglePause();
    else if (action === 'tactics') {
      this.modes.hidePause();
      if (this.hud) this.hud.renderTactics();
      if (this.match) this.match.resume();
    } else if (action === 'quit') {
      this.modes.hidePause();
      this.match = null;
      if (this.hud) this.hud.show(false);
      this.modes.showMenu();
    }
  }

  togglePause() {
    if (!this.match) return;
    if (this.match.state === 'paused') {
      this.match.resume();
      this.modes.hidePause();
    } else if (this.match.state === 'play' || this.match.state === 'setpiece') {
      this.match.pause();
      this.modes.showPause();
    }
  }

  toggleMute() {
    this.audio.ensure();
    this.audio.setMuted(!this.audio.muted);
    if (this.hud) this.hud.btnMute.textContent = this.audio.muted ? 'Suara: OFF' : 'Suara: ON';
  }

  // Touch / mouse buttons inject synthetic key presses into the input state.
  uiAction(name) {
    this.audio.ensure();
    if (!this.match) return;
    if (name === 'pass') this.input.pressed.add('x');
    else if (name === 'through') this.input.pressed.add('c');
    else if (name === 'skill') this.input.pressed.add('q');
    else if (name === 'shoot') {
      const m = this.match;
      if (m.ballCarrier === m.controlled && m.state === 'play') {
        m.shoot(m.controlled, 0.62, 0);
      } else if (m.state === 'setpiece') {
        m._executeSetPiece('shoot');
      }
    }
  }

  // ---- screenshot hooks -------------------------------------------------------
  _applyShotHook() {
    if (!SHOT) return;
    if (SHOT === 'league') {
      this.modes.startLeague();
      return;
    }
    if (SHOT === 'cup') {
      this.modes.startCup();
      return;
    }
    if (SHOT === 'play' || SHOT === 'goal' || SHOT === 'setpiece' || SHOT === 'pens') {
      const mode = SHOT === 'pens' ? 'penalties' : 'kickoff';
      const away = this.modes._randomOpponent(this.modes.homeClub);
      const ctx = { kind: mode === 'penalties' ? 'penalties' : 'kickoff', home: this.modes.homeClub, away };
      this.startMatch({
        homeClub: this.modes.homeClub, awayClub: away,
        difficulty: 'semipro', mode, seed: 20261208,
      }, ctx);
      this.match.attract = true;
      if (SHOT === 'goal') this._fastForwardToGoal();
      if (SHOT === 'setpiece') this._fastForwardToSetPiece();
    }
  }

  // Step the simulation headlessly until a goal celebration (or a budget).
  _fastForwardToGoal() {
    const m = this.match;
    const stub = { moveX: 0, moveY: 0, down: () => false, wasPressed: () => false, anyPressed: () => false, consumeClick: () => null };
    for (let i = 0; i < 60 * 240 && m.state !== 'goal'; i++) {
      m.update(1 / 60, stub);
      if (m.state === 'fulltime' || m.state === 'halftime') break;
    }
    if (m.state === 'goal') {
      // Freeze the celebration for the screenshot.
      m.stateT = 1.2;
    }
  }

  _fastForwardToSetPiece() {
    const m = this.match;
    const stub = { moveX: 0, moveY: 0, down: () => false, wasPressed: () => false, anyPressed: () => false, consumeClick: () => null };
    for (let i = 0; i < 60 * 240 && m.state !== 'setpiece'; i++) {
      m.update(1 / 60, stub);
      if (m.state === 'fulltime') break;
    }
    if (m.state === 'setpiece' && m.setPiece) {
      m.setPiece.tx = m.setPiece.x + 220;
      m.setPiece.ty = m.pitch.y + m.pitch.h / 2;
    }
  }

  // ---- frame ---------------------------------------------------------------------
  frame(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    // Global keys.
    if (this.input.wasPressed('p') || this.input.wasPressed('escape')) this.togglePause();
    if (this.input.wasPressed('m')) this.toggleMute();
    if (this.input.wasPressed('t') && this.match && this.hud) this.hud.renderTactics();
    if (this.input.wasPressed('r') && this.match && this.match.isTraining) {
      this.match.ball.reset(this.match.pitch.x + this.match.pitch.w / 2, this.match.pitch.y + this.match.pitch.h / 2);
    }

    if (this.match) {
      this.input.update();
      this.acc += dt;
      const step = 1 / 60;
      let n = 0;
      while (this.acc >= step && n < 5) {
        this.match.update(step, this.input);
        this.acc -= step;
        n++;
      }
      if (n === 5) this.acc = 0;
      this.input.endFrame();
      this.renderer.draw(this.match, dt);
      if (this.hud) this.hud.update();
      // Match over -> full-time screen (once).
      if (this.match.state === 'fulltime' && this.match.stateT > 1.2 && !this.ftShown) {
        this.ftShown = true;
        if (this.hud) this.hud.show(false);
        this.modes.onMatchEnd(this.match);
        if (this.match.state === 'fulltime') {
          // Confetti if the user won a final.
          const ctx = this.modes.context;
          if (ctx && (ctx.kind === 'league' || ctx.kind === 'cup')) {
            // Ceremony is shown from the full-time screen's next button.
          }
        }
      }
    } else {
      // Menu backdrop: a slow attract match behind the menu.
      this.renderer.draw(this._menuBackdrop(), dt);
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  // A lightweight attract match rendered behind the main menu.
  _menuBackdrop() {
    if (!this._backdrop) {
      const away = 'PSJ';
      this._backdrop = new Match({
        homeClub: 'GRD', awayClub: away, difficulty: 'semipro',
        mode: 'kickoff', seed: 777, audio: this.audio, attract: true,
      });
      this._backdrop.startMatch();
    }
    const m = this._backdrop;
    const stub = { moveX: 0, moveY: 0, down: () => false, wasPressed: () => false, anyPressed: () => false, consumeClick: () => null };
    m.update(1 / 60, stub);
    if (m.state === 'fulltime') {
      this._backdrop = null;
      return this._menuBackdrop();
    }
    return m;
  }

  boot() {
    this.renderer.resize();
    this.modes.showMenu();
    this._applyShotHook();
    requestAnimationFrame((t) => {
      this.last = t;
      this.frame(t);
    });
  }
}

const game = new Game();
window.__game = game;
game.boot();
