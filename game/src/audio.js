// All sound is synthesised with the Web Audio API — no audio files, no network.
// One AudioContext, created lazily on the first user gesture; SFX bus + crowd
// ambience bus with their own gains, persisted volumes in localStorage.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfx = null;
    this.crowd = null;
    this.crowdSrc = null;
    this.muted = false;
    this.musicOn = true;
    try {
      this.muted = localStorage.getItem('nusantara-cup-muted') === '1';
    } catch (e) { /* private mode: stay unmuted, never crash */ }
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      this.sfx = this.ctx.createGain();
      this.sfx.gain.value = 0.9;
      this.sfx.connect(this.master);
      this.crowd = this.ctx.createGain();
      this.crowd.gain.value = 0.0;
      this.crowd.connect(this.master);
      this._startCrowdBed();
      return true;
    } catch (e) { return false; }
  }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem('nusantara-cup-muted', m ? '1' : '0'); } catch (e) {}
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  // Looping filtered-noise crowd bed; its gain follows the crowd meter.
  _startCrowdBed() {
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.5;
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass'; filt.frequency.value = 480; filt.Q.value = 0.6;
    const g = this.ctx.createGain(); g.gain.value = 0.5;
    src.connect(filt); filt.connect(g); g.connect(this.crowd);
    src.start();
    this.crowdSrc = src;
  }

  setCrowdLevel(level01) {
    if (!this.ctx || !this.crowd) return;
    const target = 0.05 + level01 * 0.35;
    this.crowd.gain.setTargetAtTime(target, this.ctx.currentTime, 0.4);
  }

  _tone({ type = 'sine', freq = 440, freqEnd = null, dur = 0.15, vol = 0.3, when = 0 }) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.sfx);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  _noise({ dur = 0.2, vol = 0.3, freq = 1200, q = 0.8, when = 0, type = 'bandpass' }) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + when;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type; filt.frequency.value = freq; filt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt); filt.connect(g); g.connect(this.sfx);
    src.start(t0);
  }

  click() { this._tone({ type: 'square', freq: 660, dur: 0.06, vol: 0.12 }); }
  kick(power = 0.5) {
    this._tone({ type: 'sine', freq: 170 + power * 60, freqEnd: 55, dur: 0.12, vol: 0.35 + power * 0.3 });
    this._noise({ dur: 0.08, vol: 0.18, freq: 900 });
  }
  bounce() { this._tone({ type: 'sine', freq: 220, freqEnd: 90, dur: 0.08, vol: 0.14 }); }
  whistle(times = 1) {
    for (let i = 0; i < times; i++) {
      this._tone({ type: 'square', freq: 2350, dur: 0.22, vol: 0.16, when: i * 0.3 });
      this._tone({ type: 'square', freq: 2480, dur: 0.22, vol: 0.1, when: i * 0.3 });
    }
  }
  longWhistle() {
    this._tone({ type: 'square', freq: 2350, dur: 0.7, vol: 0.18 });
    this._tone({ type: 'square', freq: 2480, dur: 0.7, vol: 0.11 });
  }
  cheer(big = false) {
    this._noise({ dur: big ? 1.6 : 0.8, vol: big ? 0.5 : 0.3, freq: 900, q: 0.4 });
    this._noise({ dur: big ? 1.2 : 0.6, vol: 0.22, freq: 2400, q: 0.5, when: 0.05 });
  }
  goalHorn() {
    this._tone({ type: 'sawtooth', freq: 196, dur: 0.5, vol: 0.22 });
    this._tone({ type: 'sawtooth', freq: 262, dur: 0.5, vol: 0.18, when: 0.02 });
    this._tone({ type: 'sawtooth', freq: 330, dur: 0.6, vol: 0.16, when: 0.05 });
  }
  card() { this._tone({ type: 'triangle', freq: 880, dur: 0.12, vol: 0.2 }); this._tone({ type: 'triangle', freq: 660, dur: 0.14, vol: 0.18, when: 0.14 }); }
  save() { this._noise({ dur: 0.25, vol: 0.3, freq: 500 }); this._tone({ type: 'sine', freq: 140, freqEnd: 60, dur: 0.18, vol: 0.25 }); }
  post() { this._tone({ type: 'square', freq: 320, freqEnd: 180, dur: 0.3, vol: 0.3 }); }
}
