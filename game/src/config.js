// Nusantara Cup — every tunable number lives here. Balance changes happen in
// this file only, so the match engine, AI and renderer never hard-code a value.
export const CONFIG = {
  // Canvas (fixed logical size; CSS scales it to the window).
  canvasW: 1280,
  canvasH: 800,
  // Pitch rectangle inside the canvas (top strip is the DOM scoreboard).
  pitch: { x: 60, y: 92, w: 1160, h: 640 },
  goalDepth: 30,
  goalMouth: 132, // goal mouth height in px
  // Players
  playerRadius: 13,
  walkSpeed: 168,
  sprintMultiplier: 1.38,
  dribbleSpeed: 150,
  acceleration: 900,
  friction: 620,
  staminaMax: 100,
  staminaDrainSprint: 9, // per second while sprinting
  staminaDrainSkill: 12, // per skill move
  staminaRegen: 3.2, // per second when not sprinting
  staminaLowAt: 30, // below this, speed scales down
  // Ball
  ballRadius: 7,
  ballFriction: 260, // px/s^2 on the ground
  ballAirFriction: 60,
  ballMaxSpeed: 780,
  passSpeed: 420,
  throughSpeed: 560,
  lobSpeed: 480,
  shotSpeedMin: 520,
  shotSpeedMax: 860,
  shotLift: 260, // vertical (z) speed on a full-power shot
  gravityZ: 620,
  // Match timing (real seconds per half; displayed clock maps to 45')
  halfLengthSec: 150,
  extraTimeHalfSec: 60,
  goalCelebrationSec: 3.2,
  halftimeSec: 8,
  // AI
  aiReactionSec: 0.22,
  aiPassChance: 0.55,
  aiShootRange: 280,
  aiPressRadius: 190,
  // Fouls / cards
  foulBaseChance: 0.16, // sliding tackle from behind
  foulStandingChance: 0.05,
  yellowOnFoul: 0.35,
  redOnBadFoul: 0.12,
  // Shooting
  shotOnTargetBase: 0.62,
  keeperSaveBase: 0.62,
  // Crowd / feel
  crowdMax: 100,
  particleCap: 420,
  // Difficulty multipliers applied to the AI side (and GK)
  difficulty: {
    amateur: { aiSpeed: 0.88, aiAccuracy: 0.82, keeperSave: 0.78, aiAggression: 0.7 },
    semipro: { aiSpeed: 0.97, aiAccuracy: 0.95, keeperSave: 0.95, aiAggression: 0.9 },
    pro: { aiSpeed: 1.06, aiAccuracy: 1.08, keeperSave: 1.12, aiAggression: 1.1 },
  },
};

// Eight original Indonesian clubs. No real club names, no licensed kits.
export const CLUBS = [
  {
    id: 'GRD', name: 'Garuda Senja', short: 'GRD', city: 'Jakarta',
    color: '#e63b2e', color2: '#ffffff', rating: 84,
    style: 'Menyerang cepat dari sayap, pressing tinggi.',
  },
  {
    id: 'PSJ', name: 'Pelita Samudra', short: 'PSJ', city: 'Surabaya',
    color: '#1d6fd1', color2: '#ffd23f', rating: 82,
    style: 'Penguasaan bola sabar, umpan pendek berlapis.',
  },
  {
    id: 'BGL', name: 'Bengawan Lestari', short: 'BGL', city: 'Solo',
    color: '#0d8a4d', color2: '#ffffff', rating: 81,
    style: 'Counter-attack kilat lewat striker cepat.',
  },
  {
    id: 'KRA', name: 'Krakatau Api', short: 'KRA', city: 'Cilegon',
    color: '#e07b00', color2: '#1c1c22', rating: 80,
    style: 'Fisik kuat, duel udara, bola mati mematikan.',
  },
  {
    id: 'LNT', name: 'Lampion Terang', short: 'LNT', city: 'Yogyakarta',
    color: '#f2c200', color2: '#7a1f2b', rating: 79,
    style: 'Kreativitas lini tengah, through ball tajam.',
  },
  {
    id: 'BRM', name: 'Barito Mentari', short: 'BRM', city: 'Banjarmasin',
    color: '#8e44ad', color2: '#ffffff', rating: 78,
    style: 'Disiplin bertahan, serangan balik terukur.',
  },
  {
    id: 'TMB', name: 'Tambora Biru', short: 'TMB', city: 'Mataram',
    color: '#0aa5c2', color2: '#ffffff', rating: 77,
    style: 'Tempo tinggi, sayap naik turun tanpa henti.',
  },
  {
    id: 'SRG', name: 'Srigala Rimba', short: 'SRG', city: 'Medan',
    color: '#263238', color2: '#ff5252', rating: 76,
    style: 'Pressing brutal, tekel keras, mental baja.',
  },
];

// Indonesian first-name / last-name pools for generated squads.
export const FIRST_NAMES = [
  'Budi', 'Agus', 'Rizky', 'Fajar', 'Dedi', 'Andi', 'Putra', 'Made', 'Irfan',
  'Eko', 'Yoga', 'Dimas', 'Rian', 'Hendra', 'Ilham', 'Bagas', 'Rangga',
  'Satria', 'Wahyu', 'Taufik', 'Arif', 'Galih', 'Bayu', 'Dian', 'Raka',
  'Aji', 'Farhan', 'Kevin', 'Rizal', 'Sandi', 'Yusuf', 'Fikri', 'Nanda',
];
export const LAST_NAMES = [
  'Santoso', 'Pratama', 'Wijaya', 'Saputra', 'Gunawan', 'Setiawan', 'Hidayat',
  'Kusuma', 'Ramadhan', 'Nugroho', 'Firmansyah', 'Maulana', 'Siregar',
  'Pangestu', 'Anggara', 'Laksmana', 'Utama', 'Purnama', 'Halim', 'Sihombing',
  'Maharani', 'Febrianto', 'Rahman', 'Prabowo', 'Sutrisno', 'Handoko',
];

// Formations: 11 slots, each [x, y] as fractions of the pitch (x: 0 = own goal,
// 1 = opponent goal; y: 0 = top touchline, 1 = bottom). Slot 0 is always the GK.
export const FORMATIONS = {
  '4-4-2': [
    [0.04, 0.5], [0.22, 0.16], [0.2, 0.38], [0.2, 0.62], [0.22, 0.84],
    [0.45, 0.12], [0.42, 0.38], [0.42, 0.62], [0.45, 0.88],
    [0.68, 0.35], [0.68, 0.65],
  ],
  '4-3-3': [
    [0.04, 0.5], [0.22, 0.16], [0.2, 0.38], [0.2, 0.62], [0.22, 0.84],
    [0.42, 0.25], [0.38, 0.5], [0.42, 0.75],
    [0.66, 0.14], [0.7, 0.5], [0.66, 0.86],
  ],
  '3-5-2': [
    [0.04, 0.5], [0.2, 0.26], [0.18, 0.5], [0.2, 0.74],
    [0.44, 0.08], [0.42, 0.32], [0.38, 0.5], [0.42, 0.68], [0.44, 0.92],
    [0.68, 0.35], [0.68, 0.65],
  ],
};

export const POSITIONS = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'MF', 'FW', 'FW'];
export const POSITIONS_433 = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW'];
export const POSITIONS_352 = ['GK', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'MF', 'MF', 'FW', 'FW'];

// Mentalities shift the whole team's shape up/down the pitch.
export const MENTALITIES = {
  bertahan: { push: -0.07, press: 0.75, risk: 0.25, label: 'Bertahan' },
  seimbang: { push: 0, press: 1.0, risk: 0.5, label: 'Seimbang' },
  menyerang: { push: 0.07, press: 1.25, risk: 0.8, label: 'Menyerang' },
};

export const DIFFICULTIES = ['amateur', 'semipro', 'pro'];
export const DIFFICULTY_LABEL = {
  amateur: 'Amatir',
  semipro: 'Semi-Pro',
  pro: 'Pro',
};
