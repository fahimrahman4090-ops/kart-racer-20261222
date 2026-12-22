// WebAudio sound: engine hum tied to speed, countdown beeps, item jingles,
// crash thuds and a little podium fanfare. No audio files, all oscillators.

export class KartAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.engineFilter = null;
  }

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  tone(freq, dur = 0.15, type = 'square', vol = 0.16, slideTo = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  noise(dur = 0.25, vol = 0.2, freq = 800) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = freq;
    const gain = this.ctx.createGain(); gain.gain.value = vol;
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t);
  }

  startEngine() {
    this.ensure();
    if (!this.ctx || this.engineOsc) return;
    const ctx = this.ctx;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 55;
    const sub = ctx.createOscillator();
    sub.type = 'square'; sub.frequency.value = 28;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 500;
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0.0;
    this.engineOsc.connect(this.engineFilter);
    sub.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.engineOsc.start(); sub.start();
    this.engineSub = sub;
  }

  setEngine(speedFrac, drifting, boosting) {
    if (!this.ctx || !this.engineOsc) return;
    const t = this.ctx.currentTime;
    const rpm = 55 + speedFrac * 165 + (boosting ? 40 : 0);
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.06);
    if (this.engineSub) this.engineSub.frequency.setTargetAtTime(rpm / 2, t, 0.06);
    this.engineFilter.frequency.setTargetAtTime(420 + speedFrac * 1400, t, 0.08);
    this.engineGain.gain.setTargetAtTime(this.muted ? 0 : 0.045 + speedFrac * 0.05, t, 0.1);
    if (drifting && speedFrac > 0.35 && Math.random() < 0.3) this.noise(0.08, 0.03, 2600);
  }

  stopEngine() {
    if (!this.ctx || !this.engineOsc) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0, t, 0.08);
    const osc = this.engineOsc, sub = this.engineSub;
    setTimeout(() => { try { osc.stop(); sub.stop(); } catch (e) { /* already stopped */ } }, 350);
    this.engineOsc = null; this.engineSub = null;
  }

  beep(final) { this.tone(final ? 880 : 440, final ? 0.55 : 0.22, 'square', 0.2); }
  pickup() { this.tone(740, 0.09, 'square', 0.14); this.tone(1108, 0.14, 'square', 0.14, null, 0.08); }
  boost() { this.noise(0.5, 0.16, 1800); this.tone(220, 0.45, 'sawtooth', 0.1, 880); }
  crash() { this.noise(0.3, 0.28, 500); this.tone(120, 0.3, 'triangle', 0.22, 45); }
  spin() { this.tone(900, 0.5, 'square', 0.13, 180); }
  missile() { this.noise(0.7, 0.12, 2400); this.tone(1400, 0.6, 'sawtooth', 0.05, 500); }
  shieldUp() { this.tone(520, 0.2, 'sine', 0.18, 1040); }
  lap() { this.tone(659, 0.12, 'square', 0.15); this.tone(988, 0.2, 'square', 0.15, null, 0.11); }
  click() { this.tone(660, 0.06, 'square', 0.1); }
  fanfare() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, 0.32, 'square', 0.15, null, i * 0.16));
    this.tone(1319, 0.7, 'square', 0.16, null, 0.98);
  }
}
