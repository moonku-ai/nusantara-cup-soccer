// In-match HUD (DOM over the canvas): scoreboard + clock, live stats,
// commentary ticker + events feed, crowd meter, shot map, controlled-player
// bar with the shot-power meter, and touch buttons. Updated only when a
// value changes, never rebuilt every frame.
import { clamp } from './rng.js';
export class HUD {
  constructor(root, match, callbacks) {
    this.root = root;
    this.match = match;
    this.cb = callbacks; // {onPause, onMute, onTactics, onSub, onQuit}
    this.cache = {};
    this._build();
  }

  _el(tag, cls, parent, html = '') {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.innerHTML = html;
    if (parent) parent.appendChild(e);
    return e;
  }

  _set(key, el, value) {
    if (this.cache[key] !== value) {
      this.cache[key] = value;
      el.textContent = value;
    }
  }

  _build() {
    const r = this.root;
    // Scoreboard (top centre).
    this.scoreboard = this._el('div', 'hud-scoreboard', r);
    this.sbTeams = this._el('div', 'sb-teams', this.scoreboard);
    this.sbClock = this._el('div', 'sb-clock', this.scoreboard, "0'");
    this.sbHalf = this._el('div', 'sb-half', this.scoreboard, 'Babak 1');
    // Mode label (top left).
    this.modeLabel = this._el('div', 'hud-mode', r, 'NUSANTARA CUP');
    // Top-right buttons.
    const tr = this._el('div', 'hud-topright', r);
    this.btnTactics = this._el('button', 'hud-btn', tr, 'Taktik');
    this.btnPause = this._el('button', 'hud-btn', tr, 'Jeda (P)');
    this.btnMute = this._el('button', 'hud-btn', tr, 'Suara: ON');
    this.btnTactics.addEventListener('click', () => this.cb.onTactics());
    this.btnPause.addEventListener('click', () => this.cb.onPause());
    this.btnMute.addEventListener('click', () => this.cb.onMute());
    // Stats panel (bottom left).
    this.stats = this._el('div', 'hud-stats', r);
    this._el('div', 'hud-stats-title', this.stats, 'STATISTIK LIVE');
    this.possBar = this._el('div', 'poss-bar', this.stats);
    this.possFill = this._el('div', 'poss-fill', this.possBar);
    this.possLabel = this._el('div', 'poss-label', this.stats, '50% — 50%');
    this.statRows = this._el('div', 'stat-rows', this.stats);
    // Shot map canvas.
    this.shotCanvas = this._el('canvas', 'shotmap', this.stats);
    this.shotCanvas.width = 200; this.shotCanvas.height = 96;
    this._el('div', 'shotmap-label', this.stats, 'PETA TEMBAKAN (hijau = gol)');
    // Commentary + events (right side).
    this.feed = this._el('div', 'hud-feed', r);
    this.commentary = this._el('div', 'hud-commentary', this.feed);
    this.eventsList = this._el('div', 'hud-events', this.feed);
    // Crowd meter (left edge).
    this.crowd = this._el('div', 'hud-crowd', r);
    this._el('div', 'crowd-label', this.crowd, 'SUPPORTER');
    this.crowdTrack = this._el('div', 'crowd-track', this.crowd);
    this.crowdFill = this._el('div', 'crowd-fill', this.crowdTrack);
    this.crowdVal = this._el('div', 'crowd-val', this.crowd, '42');
    // Controlled-player bar (bottom centre) + touch buttons.
    this.playerBar = this._el('div', 'hud-playerbar', r);
    this.playerName = this._el('div', 'pb-name', this.playerBar, '—');
    this.playerPos = this._el('div', 'pb-pos', this.playerBar, '');
    this.staminaWrap = this._el('div', 'pb-stamina', this.playerBar);
    this.staminaFill = this._el('div', 'pb-stamina-fill', this.staminaWrap);
    this.powerWrap = this._el('div', 'pb-power', this.playerBar);
    this.powerFill = this._el('div', 'pb-power-fill', this.powerWrap);
    this.powerLabel = this._el('div', 'pb-power-label', this.playerBar, 'Power');
    const btns = this._el('div', 'pb-buttons', this.playerBar);
    this.btnPass = this._el('button', 'pb-btn', btns, 'Operan');
    this.btnThrough = this._el('button', 'pb-btn', btns, 'Terobosan');
    this.btnShoot = this._el('button', 'pb-btn pb-btn-shoot', btns, 'Tembak');
    this.btnSkill = this._el('button', 'pb-btn', btns, 'Skill');
    this.btnPass.addEventListener('click', () => this.cb.onButton('pass'));
    this.btnThrough.addEventListener('click', () => this.cb.onButton('through'));
    this.btnShoot.addEventListener('click', () => this.cb.onButton('shoot'));
    this.btnSkill.addEventListener('click', () => this.cb.onButton('skill'));
    // Tactics popup (hidden by default).
    this.tactics = this._el('div', 'hud-tactics hidden', r);
    this._el('div', 'hud-tactics-title', this.tactics, 'TAKTIK — bisa diubah saat main');
    this.tacForm = this._el('div', 'tac-row', this.tactics);
    this.tacMent = this._el('div', 'tac-row', this.tactics);
    this.tacSubs = this._el('div', 'tac-row tac-subs', this.tactics);
    this.btnCloseTac = this._el('button', 'hud-btn', this.tactics, 'Tutup');
    this.btnCloseTac.addEventListener('click', () => this.tactics.classList.add('hidden'));
    // Hint line.
    this.hint = this._el('div', 'hud-hint', r,
      'WASD gerak · X operan · C terobosan · V lob · tahan Z tembak · Shift sprint · Q skill · E ganti pemain · T taktik · P jeda');
  }

  show(inMatch) {
    this.root.style.display = inMatch ? 'block' : 'none';
  }

  update() {
    const m = this.match;
    const home = m.homeTeam, away = m.awayTeam;
    this._set('sb', this.sbTeams,
      `${home.club.short}  ${home.score} — ${away.score}  ${away.club.short}`);
    const min = m.minuteNow();
    const clockTxt = m.state === 'fulltime' ? 'FT'
      : m.state === 'halftime' ? 'HT'
      : m.half > 2 ? `${min}' ET` : `${min}'`;
    this._set('clock', this.sbClock, clockTxt);
    this._set('half', this.sbHalf,
      m.half === 1 ? 'Babak 1' : m.half === 2 ? 'Babak 2' : m.half === 3 ? 'ET 1' : 'ET 2');
    // Possession.
    const hp = m.possessionPct(home);
    this.possFill.style.width = `${hp}%`;
    this._set('poss', this.possLabel, `${home.club.short} ${hp}% — ${100 - hp}% ${away.club.short}`);
    // Stat rows.
    const rows = [
      ['Tembakan', home.shots, away.shots],
      ['Tepat sasaran', home.shotsOnTarget, away.shotsOnTarget],
      ['Operan', `${home.passesDone}/${home.passes}`, `${away.passesDone}/${away.passes}`],
      ['Tekel', home.tackles, away.tackles],
      ['Pelanggaran', home.fouls, away.fouls],
      ['Sudut', home.corners, away.corners],
      ['Offside', home.offsides, away.offsides],
    ];
    const html = rows.map(([k, a, b]) =>
      `<div class="stat-row"><span>${a}</span><span class="stat-key">${k}</span><span>${b}</span></div>`).join('');
    if (this.cache.rows !== html) { this.cache.rows = html; this.statRows.innerHTML = html; }
    // Commentary + events.
    this._set('comm', this.commentary, `🎙 ${m.commentary}`);
    const evHtml = m.events.slice(-4).reverse().map((e) =>
      `<div class="ev ev-${e.kind}"><b>${e.minute}'</b> ${e.text}</div>`).join('');
    if (this.cache.ev !== evHtml) { this.cache.ev = evHtml; this.eventsList.innerHTML = evHtml; }
    // Crowd.
    const cv = Math.round(m.crowd);
    this.crowdFill.style.height = `${cv}%`;
    this._set('crowd', this.crowdVal, String(cv));
    // Controlled player.
    const c = m.controlled;
    if (c) {
      this._set('pname', this.playerName, `${c.num}. ${c.name}`);
      this._set('ppos', this.playerPos, `${c.pos} · ${c.team.club.short} · rating ${c.data.rating}`);
      this.staminaFill.style.width = `${clamp(c.stamina, 0, 100)}%`;
      this.staminaFill.style.background = c.stamina > 30 ? '#7ed957' : '#ff5252';
    }
    // Shot power meter.
    this.powerFill.style.width = `${Math.round(m.shotPower * 100)}%`;
    this.powerWrap.style.opacity = m.shotCharging ? '1' : '0.35';
    // Shot map.
    this._drawShotMap();
  }

  _drawShotMap() {
    const m = this.match;
    const c = this.shotCanvas.getContext('2d');
    const W = 200, H = 96;
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#1d7a3d';
    c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(255,255,255,0.8)';
    c.lineWidth = 1;
    c.strokeRect(4, 4, W - 8, H - 8);
    c.beginPath(); c.moveTo(W / 2, 4); c.lineTo(W / 2, H - 4); c.stroke();
    c.beginPath(); c.arc(W / 2, H / 2, 16, 0, Math.PI * 2); c.stroke();
    // Goals at both ends.
    c.fillStyle = '#fff';
    c.fillRect(0, H / 2 - 10, 4, 20);
    c.fillRect(W - 4, H / 2 - 10, 4, 20);
    const p = { x: 60, y: 92, w: 1160, h: 640 };
    for (const s of m.shotMap) {
      const x = 4 + ((s.x - p.x) / p.w) * (W - 8);
      const y = 4 + ((s.y - p.y) / p.h) * (H - 8);
      c.fillStyle = s.scored ? '#7ed957' : (s.team === m.homeTeam ? '#ffd23f' : '#ff8a80');
      c.beginPath();
      c.arc(x, y, s.scored ? 5 : 3.5, 0, Math.PI * 2);
      c.fill();
    }
  }

  // Tactics popup content (formation / mentality / subs).
  renderTactics() {
    const m = this.match;
    const forms = ['4-4-2', '4-3-3', '3-5-2'];
    this.tacForm.innerHTML = `<span>Formasi:</span>` + forms.map((f) =>
      `<button data-f="${f}" class="${m.homeTeam.formation === f ? 'on' : ''}">${f}</button>`).join('');
    const ments = [['bertahan', 'Bertahan'], ['seimbang', 'Seimbang'], ['menyerang', 'Menyerang']];
    this.tacMent.innerHTML = `<span>Mentalitas:</span>` + ments.map(([k, l]) =>
      `<button data-m="${k}" class="${m.homeTeam.mentality === k ? 'on' : ''}">${l}</button>`).join('');
    const bench = m.homeTeam.bench();
    const onPitch = m.homeTeam.starters();
    this.tacSubs.innerHTML = `<span>Pergantian (${m.homeTeam.subsLeft} tersisa):</span>` +
      (bench.length === 0 ? '<span>—</span>' : bench.map((b, i) =>
        `<button data-sub="${i}">${b.pos} ${b.name} (${b.rating})</button>`).join(''));
    this.tacForm.querySelectorAll('button').forEach((b) =>
      b.addEventListener('click', () => { m.setFormation(b.dataset.f); this.renderTactics(); }));
    this.tacMent.querySelectorAll('button').forEach((b) =>
      b.addEventListener('click', () => { m.setMentality(b.dataset.m); this.renderTactics(); }));
    this.tacSubs.querySelectorAll('button').forEach((b) =>
      b.addEventListener('click', () => {
        const inP = bench[Number(b.dataset.sub)];
        // Substitute for the most tired outfield player.
        const tired = onPitch.filter((p) => p.pos !== 'GK')
          .slice().sort((a, b) => a.stamina - b.stamina)[0];
        if (tired && m.doSubstitute(m.homeTeam, tired, inP)) this.renderTactics();
      }));
    this.tactics.classList.remove('hidden');
  }
}
