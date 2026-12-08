// Modes & screens: main menu, team select, Liga Nusantara (round-robin
// season with a live table and top scorers), Piala Nusantara (knockout
// bracket), standalone penalties, training, pause, full-time and the
// champion ceremony. The match engine plays; this file owns the flow around it.
import { CLUBS, DIFFICULTY_LABEL } from './config.js';
import { clubById, simulateMatch, buildSquad } from './teams.js';
import { mulberry32, shuffle, pick } from './rng.js';

export class ModeManager {
  constructor(root, opts) {
    this.root = root;
    this.audio = opts.audio;
    this.onStartMatch = opts.onStartMatch; // (matchOpts, context) => void
    this.onQuitToMenu = opts.onQuitToMenu;
    this.homeClub = 'GRD';
    this.difficulty = 'semipro';
    this.league = null;
    this.cup = null;
    this.context = null; // {kind: 'kickoff'|'league'|'cup'|'penalties'|'training', ...}
    this._buildScreens();
  }

  _el(tag, cls, parent, html = '') {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.innerHTML = html;
    if (parent) parent.appendChild(e);
    return e;
  }

  _buildScreens() {
    // ---- main menu ----
    this.menu = this._el('div', 'screen screen-menu', this.root);
    this._el('div', 'menu-kicker', this.menu, 'MAKE.FUN · BEST SOCCER GAME');
    this._el('h1', 'menu-title', this.menu, 'NUSANTARA<br>CUP');
    this._el('div', 'menu-sub', this.menu,
      'Sepak bola 11 lawan 11 di bawah lampu stadion — hukum permainan penuh: offside, kartu, pergantian pemain, perpanjangan waktu, dan adu penalti.');
    const modeBtns = this._el('div', 'menu-modes', this.menu);
    this.btnKickoff = this._el('button', 'menu-btn', modeBtns, '⚽ Kick-Off — satu laga 11v11');
    this.btnLeague = this._el('button', 'menu-btn', modeBtns, '🏆 Liga Nusantara — musim 7 pekan');
    this.btnCup = this._el('button', 'menu-btn', modeBtns, '🏅 Piala Nusantara — gugur QF → Final');
    this.btnPens = this._el('button', 'menu-btn', modeBtns, '🎯 Adu Penalti — 5 ronde');
    this.btnTrain = this._el('button', 'menu-btn', modeBtns, '🥅 Latihan — bebas tanpa jam');
    // Team + difficulty pickers.
    const pick = this._el('div', 'menu-pick', this.menu);
    this._el('div', 'menu-pick-label', pick, 'TIM KAMU');
    this.clubRow = this._el('div', 'club-row', pick);
    this._renderClubRow();
    const dif = this._el('div', 'menu-pick', this.menu);
    this._el('div', 'menu-pick-label', dif, 'KESULITAN');
    this.difRow = this._el('div', 'dif-row', dif);
    this._renderDifRow();
    this._el('div', 'menu-controls', this.menu,
      'Kontrol — WASD gerak · X operan · C terobosan · V lob · tahan Z tembak · Shift sprint · Q skill · E ganti pemain · T taktik · P jeda · klik mouse = operan ke arah itu');
    this.btnKickoff.addEventListener('click', () => this.startKickoff());
    this.btnLeague.addEventListener('click', () => this.startLeague());
    this.btnCup.addEventListener('click', () => this.startCup());
    this.btnPens.addEventListener('click', () => this.startPenalties());
    this.btnTrain.addEventListener('click', () => this.startTraining());

    // ---- league table ----
    this.leagueScreen = this._el('div', 'screen hidden', this.root);
    this._el('h2', 'screen-title', this.leagueScreen, 'LIGA NUSANTARA');
    this.leagueBody = this._el('div', 'screen-body', this.leagueScreen);
    const lb = this._el('div', 'screen-actions', this.leagueScreen);
    this.btnLeaguePlay = this._el('button', 'menu-btn', lb, 'Mainkan Laga Berikutnya');
    this.btnLeagueMenu = this._el('button', 'menu-btn ghost', lb, 'Kembali ke Menu');
    this.btnLeaguePlay.addEventListener('click', () => this.playNextLeagueMatch());
    this.btnLeagueMenu.addEventListener('click', () => this.showMenu());

    // ---- cup bracket ----
    this.cupScreen = this._el('div', 'screen hidden', this.root);
    this._el('h2', 'screen-title', this.cupScreen, 'PIALA NUSANTARA');
    this.cupBody = this._el('div', 'screen-body', this.cupScreen);
    const cb = this._el('div', 'screen-actions', this.cupScreen);
    this.btnCupPlay = this._el('button', 'menu-btn', cb, 'Mainkan Laga Berikutnya');
    this.btnCupMenu = this._el('button', 'menu-btn ghost', cb, 'Kembali ke Menu');
    this.btnCupPlay.addEventListener('click', () => this.playNextCupMatch());
    this.btnCupMenu.addEventListener('click', () => this.showMenu());

    // ---- full-time ----
    this.ftScreen = this._el('div', 'screen hidden', this.root);
    this.ftTitle = this._el('h2', 'screen-title', this.ftScreen, 'FULL TIME');
    this.ftBody = this._el('div', 'screen-body', this.ftScreen);
    const fb = this._el('div', 'screen-actions', this.ftScreen);
    this.btnFtNext = this._el('button', 'menu-btn', fb, 'Lanjut');
    this.btnFtRematch = this._el('button', 'menu-btn ghost', fb, 'Rematch');
    this.btnFtMenu = this._el('button', 'menu-btn ghost', fb, 'Menu Utama');
    this.btnFtNext.addEventListener('click', () => this._ftNext());
    this.btnFtRematch.addEventListener('click', () => this._ftRematch());
    this.btnFtMenu.addEventListener('click', () => this.showMenu());

    // ---- ceremony ----
    this.cerScreen = this._el('div', 'screen hidden', this.root);
    this.cerTitle = this._el('h2', 'screen-title', this.cerScreen, 'JUARA!');
    this.cerBody = this._el('div', 'screen-body', this.cerScreen);
    const cerB = this._el('div', 'screen-actions', this.cerScreen);
    this.btnCerMenu = this._el('button', 'menu-btn', cerB, 'Kembali ke Menu');
    this.btnCerMenu.addEventListener('click', () => this.showMenu());

    // ---- pause ----
    this.pauseScreen = this._el('div', 'screen screen-pause hidden', this.root);
    this._el('h2', 'screen-title', this.pauseScreen, 'JEDA');
    const pb = this._el('div', 'screen-actions', this.pauseScreen);
    this.btnResume = this._el('button', 'menu-btn', pb, 'Lanjutkan (P)');
    this.btnPauseTactics = this._el('button', 'menu-btn', pb, 'Taktik & Pergantian');
    this.btnPauseQuit = this._el('button', 'menu-btn ghost', pb, 'Keluar ke Menu');
    this.btnResume.addEventListener('click', () => this.onQuitToMenu('resume'));
    this.btnPauseTactics.addEventListener('click', () => this.onQuitToMenu('tactics'));
    this.btnPauseQuit.addEventListener('click', () => this.onQuitToMenu('quit'));
  }

  _renderClubRow() {
    this.clubRow.innerHTML = CLUBS.map((c) =>
      `<button class="club-chip ${c.id === this.homeClub ? 'on' : ''}" data-club="${c.id}" style="--c:${c.color}">
        <span class="club-dot"></span>${c.short} · ${c.name}</button>`).join('');
    this.clubRow.querySelectorAll('button').forEach((b) =>
      b.addEventListener('click', () => {
        this.homeClub = b.dataset.club;
        this.audio.click();
        this._renderClubRow();
      }));
  }

  _renderDifRow() {
    this.difRow.innerHTML = ['amateur', 'semipro', 'pro'].map((d) =>
      `<button class="${d === this.difficulty ? 'on' : ''}" data-d="${d}">${DIFFICULTY_LABEL[d]}</button>`).join('');
    this.difRow.querySelectorAll('button').forEach((b) =>
      b.addEventListener('click', () => {
        this.difficulty = b.dataset.d;
        this.audio.click();
        this._renderDifRow();
      }));
  }

  hideAll() {
    for (const s of [this.menu, this.leagueScreen, this.cupScreen, this.ftScreen, this.cerScreen, this.pauseScreen]) {
      s.classList.add('hidden');
    }
  }
  showMenu() {
    this.hideAll();
    this.menu.classList.remove('hidden');
    this.context = null;
  }
  showPause() {
    this.pauseScreen.classList.remove('hidden');
  }
  hidePause() {
    this.pauseScreen.classList.add('hidden');
  }

  _randomOpponent(except) {
    const pool = CLUBS.filter((c) => c.id !== except);
    return pick(Math.random, pool).id;
  }

  // ---- mode starts ------------------------------------------------------------
  startKickoff() {
    const away = this._randomOpponent(this.homeClub);
    this.context = { kind: 'kickoff', home: this.homeClub, away };
    this.onStartMatch({
      homeClub: this.homeClub, awayClub: away,
      difficulty: this.difficulty, mode: 'kickoff',
      seed: (Date.now() % 100000) + 11,
    }, this.context);
  }

  startPenalties() {
    const away = this._randomOpponent(this.homeClub);
    this.context = { kind: 'penalties', home: this.homeClub, away };
    this.onStartMatch({
      homeClub: this.homeClub, awayClub: away,
      difficulty: this.difficulty, mode: 'penalties',
      seed: (Date.now() % 100000) + 23,
    }, this.context);
  }

  startTraining() {
    const away = this._randomOpponent(this.homeClub);
    this.context = { kind: 'training', home: this.homeClub, away };
    this.onStartMatch({
      homeClub: this.homeClub, awayClub: away,
      difficulty: this.difficulty, mode: 'training',
      seed: (Date.now() % 100000) + 37,
    }, this.context);
  }

  // ---- league -------------------------------------------------------------------
  startLeague() {
    const rng = mulberry32((Date.now() % 100000) + 5);
    const ids = shuffle(rng, CLUBS.map((c) => c.id));
    // Round-robin circle method: 7 rounds, 4 matches each.
    const rounds = [];
    const teams = ids.slice();
    for (let r = 0; r < 7; r++) {
      const matches = [];
      for (let i = 0; i < 4; i++) {
        matches.push({ home: teams[i], away: teams[7 - i], homeGoals: null, awayGoals: null, played: false });
      }
      rounds.push(matches);
      teams.splice(1, 0, teams.pop());
    }
    this.league = {
      rounds, round: 0, table: {}, scorers: {},
      userClub: this.homeClub,
    };
    for (const c of CLUBS) {
      this.league.table[c.id] = { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 };
    }
    this.showLeagueTable();
  }

  _applyLeagueResult(home, away, hg, ag, scorers = []) {
    const t = this.league.table;
    t[home].p += 1; t[away].p += 1;
    t[home].gf += hg; t[home].ga += ag;
    t[away].gf += ag; t[away].ga += hg;
    if (hg > ag) { t[home].w += 1; t[away].l += 1; t[home].pts += 3; }
    else if (ag > hg) { t[away].w += 1; t[home].l += 1; t[away].pts += 3; }
    else { t[home].d += 1; t[away].d += 1; t[home].pts += 1; t[away].pts += 1; }
    for (const s of scorers) {
      this.league.scorers[s] = (this.league.scorers[s] || 0) + 1;
    }
  }

  showLeagueTable() {
    this.hideAll();
    this.leagueScreen.classList.remove('hidden');
    const t = this.league.table;
    const rows = Object.keys(t).map((id) => ({ id, ...t[id] }))
      .sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
    const tableHtml = `<table class="league-table">
      <tr><th>#</th><th>Tim</th><th>M</th><th>W</th><th>D</th><th>L</th><th>GF</th><th>GA</th><th>Pts</th></tr>
      ${rows.map((r, i) => `<tr class="${r.id === this.league.userClub ? 'me' : ''}">
        <td>${i + 1}</td><td>${clubById(r.id).name}</td><td>${r.p}</td><td>${r.w}</td>
        <td>${r.d}</td><td>${r.l}</td><td>${r.gf}</td><td>${r.ga}</td><td><b>${r.pts}</b></td></tr>`).join('')}
    </table>`;
    const scorers = Object.entries(this.league.scorers)
      .sort((a, b) => b[1] - a[1]).slice(0, 5);
    const scorerHtml = scorers.length
      ? `<h3>TOP SKOR</h3><div class="scorers">${scorers.map(([n, g]) => `<div>${n} — <b>${g}</b> gol</div>`).join('')}</div>`
      : '';
    const round = this.league.rounds[this.league.round];
    const fixHtml = round ? `<h3>PEKAN ${this.league.round + 1} / 7</h3><div class="fixtures">` +
      round.map((m) => `<div>${clubById(m.home).short} vs ${clubById(m.away).short} ${m.played ? `<b>${m.homeGoals}–${m.awayGoals}</b>` : ''}</div>`).join('') + '</div>' : '';
    this.leagueBody.innerHTML = tableHtml + scorerHtml + fixHtml;
    const done = this.league.round >= 7;
    this.btnLeaguePlay.style.display = done ? 'none' : '';
    this.btnLeaguePlay.textContent = done ? '' : 'Mainkan Laga Berikutnya';
  }

  playNextLeagueMatch() {
    const round = this.league.rounds[this.league.round];
    if (!round) return;
    // Simulate the matches that do not involve the user.
    const rng = mulberry32((Date.now() % 100000) + this.league.round * 31);
    for (const m of round) {
      if (m.home === this.league.userClub || m.away === this.league.userClub) continue;
      const r = simulateMatch(clubById(m.home), clubById(m.away), rng);
      m.homeGoals = r.homeGoals; m.awayGoals = r.awayGoals; m.played = true;
      this._applyLeagueResult(m.home, m.away, r.homeGoals, r.awayGoals);
    }
    const mine = round.find((m) => m.home === this.league.userClub || m.away === this.league.userClub);
    this.context = { kind: 'league', leagueMatch: mine, round: this.league.round };
    const homeFirst = mine.home === this.league.userClub;
    this.onStartMatch({
      homeClub: homeFirst ? mine.home : mine.away,
      awayClub: homeFirst ? mine.away : mine.home,
      difficulty: this.difficulty, mode: 'league',
      seed: (Date.now() % 100000) + this.league.round * 17 + 3,
    }, this.context);
  }

  // ---- cup ------------------------------------------------------------------------
  startCup() {
    const rng = mulberry32((Date.now() % 100000) + 9);
    const seeded = CLUBS.slice().sort((a, b) => b.rating - a.rating).map((c) => c.id);
    const qf = [
      { home: seeded[0], away: seeded[7], homeGoals: null, awayGoals: null, played: false },
      { home: seeded[3], away: seeded[4], homeGoals: null, awayGoals: null, played: false },
      { home: seeded[1], away: seeded[6], homeGoals: null, awayGoals: null, played: false },
      { home: seeded[2], away: seeded[5], homeGoals: null, awayGoals: null, played: false },
    ];
    this.cup = { stage: 'QF', qf, sf: [], f: null, userClub: this.homeClub, champion: null };
    this.showCupBracket();
  }

  _cupPairLabel(stage) {
    return stage === 'QF' ? 'Perempat Final' : stage === 'SF' ? 'Semifinal' : 'Final';
  }

  showCupBracket() {
    this.hideAll();
    this.cupScreen.classList.remove('hidden');
    const c = this.cup;
    const fmt = (m) => m ? `${clubById(m.home).short} vs ${clubById(m.away).short} ${m.played ? `<b>${m.homeGoals}–${m.awayGoals}</b>` : ''}` : '—';
    const html = `
      <h3>PEREMPAT FINAL</h3><div class="fixtures">${c.qf.map(fmt).map((s) => `<div>${s}</div>`).join('')}</div>
      <h3>SEMIFINAL</h3><div class="fixtures">${c.sf.length ? c.sf.map(fmt).map((s) => `<div>${s}</div>`).join('') : '<div>Menunggu QF…</div>'}</div>
      <h3>FINAL</h3><div class="fixtures">${c.f ? `<div>${fmt(c.f)}</div>` : '<div>Menunggu SF…</div>'}</div>
      ${c.champion ? `<h3>🏆 JUARA: ${clubById(c.champion).name}</h3>` : ''}`;
    this.cupBody.innerHTML = html;
    this.btnCupPlay.style.display = c.champion ? 'none' : '';
  }

  _simCupMatch(m, rng) {
    const r = simulateMatch(clubById(m.home), clubById(m.away), rng);
    let hg = r.homeGoals, ag = r.awayGoals;
    if (hg === ag) {
      // Draw in a knockout: the higher-rated side wins on penalties.
      if (clubById(m.home).rating >= clubById(m.away).rating) hg += 1; else ag += 1;
    }
    m.homeGoals = hg; m.awayGoals = ag; m.played = true;
    return hg > ag ? m.home : m.away;
  }

  playNextCupMatch() {
    const c = this.cup;
    const rng = mulberry32((Date.now() % 100000) + 13);
    let mine = null;
    if (c.stage === 'QF') {
      for (const m of c.qf) {
        if (m.home === c.userClub || m.away === c.userClub) { mine = m; continue; }
        this._simCupMatch(m, rng);
      }
      if (!mine) { // user already out — should not happen while champion is null
        this.showCupBracket();
        return;
      }
    } else if (c.stage === 'SF') {
      for (const m of c.sf) {
        if (m.home === c.userClub || m.away === c.userClub) { mine = m; continue; }
        this._simCupMatch(m, rng);
      }
    } else if (c.stage === 'F' && c.f) {
      mine = c.f;
    }
    if (!mine) return;
    this.context = { kind: 'cup', cupMatch: mine, stage: c.stage };
    const homeFirst = mine.home === c.userClub;
    this.onStartMatch({
      homeClub: homeFirst ? mine.home : mine.away,
      awayClub: homeFirst ? mine.away : mine.home,
      difficulty: this.difficulty, mode: 'cup',
      seed: (Date.now() % 100000) + 41,
    }, this.context);
  }

  _advanceCup(winnerId, match) {
    const c = this.cup;
    if (c.stage === 'QF') {
      const winners = c.qf.map((m) => (m.homeGoals > m.awayGoals ? m.home : m.away));
      c.sf = [
        { home: winners[0], away: winners[1], homeGoals: null, awayGoals: null, played: false },
        { home: winners[2], away: winners[3], homeGoals: null, awayGoals: null, played: false },
      ];
      c.stage = 'SF';
    } else if (c.stage === 'SF') {
      const winners = c.sf.map((m) => (m.homeGoals > m.awayGoals ? m.home : m.away));
      c.f = { home: winners[0], away: winners[1], homeGoals: null, awayGoals: null, played: false };
      c.stage = 'F';
    } else if (c.stage === 'F') {
      c.champion = winnerId;
    }
  }

  // ---- match end ---------------------------------------------------------------------
  onMatchEnd(match) {
    const ctx = this.context || { kind: 'kickoff' };
    const home = match.homeTeam, away = match.awayTeam;
    // Record the result into the tournament state.
    if (ctx.kind === 'league' && ctx.leagueMatch) {
      const m = ctx.leagueMatch;
      const homeFirst = m.home === this.league.userClub;
      const hg = homeFirst ? home.score : away.score;
      const ag = homeFirst ? away.score : home.score;
      m.homeGoals = hg; m.awayGoals = ag; m.played = true;
      const scorers = [];
      for (const p of [...home.players, ...away.players]) {
        for (let i = 0; i < p.goals; i++) scorers.push(p.name);
      }
      this._applyLeagueResult(m.home, m.away, hg, ag, scorers);
      this.league.round += 1;
    } else if (ctx.kind === 'cup' && ctx.cupMatch) {
      const m = ctx.cupMatch;
      const homeFirst = m.home === this.cup.userClub;
      const hg = homeFirst ? home.score : away.score;
      const ag = homeFirst ? away.score : home.score;
      // Cup draws are already settled by extra time / shootout inside the match.
      m.homeGoals = hg; m.awayGoals = ag; m.played = true;
      const winnerId = hg > ag ? m.home : m.away;
      this._advanceCup(winnerId, m);
    }
    // Full-time screen.
    this.hideAll();
    this.ftScreen.classList.remove('hidden');
    const winner = match.winner;
    this.ftTitle.textContent = winner
      ? `${winner.club.name} MENANG ${home.score}–${away.score}`
      : `IMBANG ${home.score}–${away.score}`;
    const motm = match.motm;
    const scorers = [...home.players, ...away.players].filter((p) => p.goals > 0)
      .sort((a, b) => b.goals - a.goals);
    this.ftBody.innerHTML = `
      <div class="ft-score">${home.club.name} <b>${home.score} – ${away.score}</b> ${away.club.name}</div>
      <div class="ft-stats">
        <div>Penguasaan bola: ${match.possessionPct(home)}% – ${match.possessionPct(away)}%</div>
        <div>Tembakan: ${home.shots} – ${away.shots} (tepat sasaran ${home.shotsOnTarget} – ${away.shotsOnTarget})</div>
        <div>Operan: ${home.passesDone}/${home.passes} – ${away.passesDone}/${away.passes}</div>
        <div>Tekel: ${home.tackles} – ${away.tackles} · Pelanggaran: ${home.fouls} – ${away.fouls}</div>
        <div>Sudut: ${home.corners} – ${away.corners} · Offside: ${home.offsides} – ${away.offsides}</div>
      </div>
      <div class="ft-scorers">${scorers.length ? '<h3>PENCETAK GOL</h3>' + scorers.map((p) => `<div>${p.name} — ${p.goals} gol</div>`).join('') : '<div>Tidak ada gol.</div>'}</div>
      ${motm ? `<div class="ft-motm">⭐ Man of the Match: <b>${motm.name}</b> (${motm.goals} gol)</div>` : ''}`;
    // Next button behaviour.
    if (ctx.kind === 'league') {
      if (this.league.round >= 7) {
        const rows = Object.keys(this.league.table).map((id) => ({ id, ...this.league.table[id] }))
          .sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga));
        const champ = rows[0].id;
        this.btnFtNext.textContent = champ === this.league.userClub ? '🏆 Rayakan Juara!' : 'Lihat Klasemen Akhir';
        this._ftNextAction = () => {
          if (champ === this.league.userClub) this.showCeremony(champ, 'JUARA LIGA NUSANTARA');
          else this.showLeagueTable();
        };
      } else {
        this.btnFtNext.textContent = `Lanjut ke Pekan ${this.league.round + 1}`;
        this._ftNextAction = () => this.showLeagueTable();
      }
    } else if (ctx.kind === 'cup') {
      if (this.cup.champion) {
        this.btnFtNext.textContent = this.cup.champion === this.cup.userClub ? '🏆 Rayakan Juara!' : 'Lihat Bracket';
        this._ftNextAction = () => {
          if (this.cup.champion === this.cup.userClub) this.showCeremony(this.cup.champion, 'JUARA PIALA NUSANTARA');
          else this.showCupBracket();
        };
      } else {
        this.btnFtNext.textContent = `Lanjut ke ${this._cupPairLabel(this.cup.stage)}`;
        this._ftNextAction = () => this.showCupBracket();
      }
    } else {
      this.btnFtNext.textContent = 'Menu Utama';
      this._ftNextAction = () => this.showMenu();
    }
    this.btnFtRematch.style.display = (ctx.kind === 'kickoff' || ctx.kind === 'penalties') ? '' : 'none';
  }

  _ftNext() { if (this._ftNextAction) this._ftNextAction(); }
  _ftRematch() {
    const ctx = this.context;
    if (!ctx) return;
    if (ctx.kind === 'kickoff') this.startKickoff();
    else if (ctx.kind === 'penalties') this.startPenalties();
  }

  showCeremony(clubId, title) {
    this.hideAll();
    this.cerScreen.classList.remove('hidden');
    this.cerTitle.textContent = `🏆 ${title} 🏆`;
    this.cerBody.innerHTML = `
      <div class="cer-club">${clubById(clubId).name}</div>
      <div class="cer-text">Para pemain mengangkat trofi di bawah hujan confetti. Stadion Senja bergemuruh — malam ini milik ${clubById(clubId).name}!</div>
      <div class="cer-trophy">🏆</div>`;
    if (this.onCeremony) this.onCeremony();
  }
}
