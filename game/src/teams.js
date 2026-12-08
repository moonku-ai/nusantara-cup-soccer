// Squads: every club fields 11 starters + 5 substitutes, each with attributes
// (PAC pace, SHO shooting, PAS passing, DEF defending, STA stamina) derived
// from the club rating plus a seeded spread, so no two squads are identical.
import { CLUBS, FORMATIONS, POSITIONS, POSITIONS_433, POSITIONS_352, FIRST_NAMES, LAST_NAMES, MENTALITIES } from './config.js';
import { mulberry32, pick, shuffle, clamp } from './rng.js';

export function clubById(id) {
  return CLUBS.find((c) => c.id === id) || CLUBS[0];
}

function makePlayer(rng, club, pos, num, baseRating) {
  const spread = () => Math.round((rng() - 0.5) * 14);
  const rating = clamp(baseRating + spread(), 55, 96);
  const isGk = pos === 'GK';
  const attr = {
    pac: clamp(rating + (pos === 'FW' ? 4 : pos === 'DF' ? -3 : 0) + spread(), 50, 97),
    sho: clamp(rating + (pos === 'FW' ? 5 : isGk ? -25 : -4) + spread(), 40, 97),
    pas: clamp(rating + (pos === 'MF' ? 5 : isGk ? -8 : 0) + spread(), 50, 97),
    def: clamp(rating + (pos === 'DF' ? 5 : isGk ? 8 : pos === 'FW' ? -8 : 0) + spread(), 45, 97),
    sta: clamp(72 + Math.round(rng() * 24), 60, 97),
  };
  const name = `${pick(rng, FIRST_NAMES)} ${pick(rng, LAST_NAMES)}`;
  return {
    name, num, pos, rating, ...attr,
    stamina: 100,
    goals: 0, assists: 0, yellows: 0, red: false,
    onPitch: true,
  };
}

// Build a full squad (16 players) for a club from a seed.
export function buildSquad(clubId, seed) {
  const club = clubById(clubId);
  const rng = mulberry32(seed);
  const players = [];
  const usedNames = new Set();
  const uniqueName = () => {
    for (let tries = 0; tries < 40; tries++) {
      const n = `${pick(rng, FIRST_NAMES)} ${pick(rng, LAST_NAMES)}`;
      if (!usedNames.has(n)) { usedNames.add(n); return n; }
    }
    return `${pick(rng, FIRST_NAMES)} ${pick(rng, LAST_NAMES)}`;
  };
  const numbers = shuffle(rng, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 19, 21, 23]);
  const positions = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'MF', 'FW', 'FW',
    'GK', 'DF', 'MF', 'MF', 'FW'];
  for (let i = 0; i < 16; i++) {
    const p = makePlayer(rng, club, positions[i], numbers[i], club.rating);
    p.name = uniqueName();
    p.onPitch = i < 11;
    players.push(p);
  }
  return { club, players };
}

export function positionsFor(formation) {
  if (formation === '4-3-3') return POSITIONS_433;
  if (formation === '3-5-2') return POSITIONS_352;
  return POSITIONS;
}

// A Team owns its squad, formation, mentality and match state.
export class Team {
  constructor(clubId, seed, opts = {}) {
    const { club, players } = buildSquad(clubId, seed);
    this.club = club;
    this.players = players;
    this.formation = opts.formation || '4-4-2';
    this.mentality = opts.mentality || 'seimbang';
    this.isUser = !!opts.isUser;
    // Runtime state, reset per match:
    this.score = 0;
    this.subsUsed = 0;
    this.subsLeft = 3;
    this.shots = 0; this.shotsOnTarget = 0;
    this.passes = 0; this.passesDone = 0;
    this.tackles = 0; this.fouls = 0; this.corners = 0; this.offsides = 0;
    this.possessionSec = 0;
    this.captain = players[10];
  }

  starters() { return this.players.filter((p) => p.onPitch); }
  bench() { return this.players.filter((p) => !p.onPitch && !p.red); }
  resetMatch() {
    this.score = 0; this.subsUsed = 0; this.subsLeft = 3;
    this.shots = 0; this.shotsOnTarget = 0;
    this.passes = 0; this.passesDone = 0;
    this.tackles = 0; this.fouls = 0; this.corners = 0; this.offsides = 0;
    this.possessionSec = 0;
    for (const p of this.players) {
      p.stamina = 100; p.goals = 0; p.assists = 0; p.yellows = 0; p.red = false;
      p.onPitch = this.players.indexOf(p) < 11;
    }
  }

  // Substitute a benched player in for a player on the pitch. Returns true.
  substitute(outPlayer, inPlayer) {
    if (this.subsLeft <= 0) return false;
    if (!outPlayer.onPitch || inPlayer.onPitch || inPlayer.red) return false;
    outPlayer.onPitch = false;
    inPlayer.onPitch = true;
    inPlayer.stamina = Math.max(inPlayer.stamina, 92);
    this.subsUsed += 1;
    this.subsLeft -= 1;
    return true;
  }

  // Home position of a starter slot, in pitch coordinates, for the team's
  // attacking direction (dir = +1 attacks right, -1 attacks left).
  homePos(slotIndex, pitch, dir) {
    const formation = FORMATIONS[this.formation] || FORMATIONS['4-4-2'];
    const [fx, fy] = formation[slotIndex] || [0.5, 0.5];
    const m = MENTALITIES[this.mentality] || MENTALITIES.seimbang;
    const x = dir > 0
      ? pitch.x + (fx + m.push) * pitch.w
      : pitch.x + (1 - fx - m.push) * pitch.w;
    const y = pitch.y + fy * pitch.h;
    return { x, y };
  }

  topScorer() {
    return this.players.slice().sort((a, b) => b.goals - a.goals)[0];
  }
}

// Simulate a match between two clubs without playing it (league/cup other
// fixtures). Returns { homeGoals, awayGoals, scorers }.
export function simulateMatch(homeClub, awayClub, rng) {
  const diff = (homeClub.rating - awayClub.rating) / 12;
  const homeXg = Math.max(0.3, 1.45 + diff + rng() * 0.9);
  const awayXg = Math.max(0.2, 1.15 - diff + rng() * 0.9);
  const poisson = (lambda) => {
    let l = Math.exp(-lambda), k = 0, p = 1;
    do { k++; p *= rng(); } while (p > l);
    return k - 1;
  };
  return {
    homeGoals: poisson(homeXg),
    awayGoals: poisson(awayXg),
  };
}
