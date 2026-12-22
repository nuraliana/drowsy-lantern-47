// Synthesised sound: a little two-stroke engine whose pitch follows the
// player's speed, plus one-shot blips for the countdown, pickups, boosts,
// hits and the finish fanfare. No audio files, nothing fetched — the
// AudioContext is created on the first user gesture, as browsers require.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
    this.engineGain = null;
    this.engineFilter = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(this.ctx.destination);
    return true;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }

  tone(freq, dur, type = 'sine', gain = 0.16, slideTo = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noise(dur, gain = 0.12, freq = 900, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
  }

  startEngine() {
    if (!this.ctx || this.engine) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 62;
    const sub = this.ctx.createOscillator();
    sub.type = 'square';
    sub.frequency.value = 31;
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 520;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    osc.connect(this.engineFilter);
    sub.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain).connect(this.master);
    osc.start();
    sub.start();
    this.engine = { osc, sub };
  }

  // speedFrac 0..1.2, throttle bool. Called every frame while racing.
  updateEngine(speedFrac, throttle, boosting) {
    if (!this.engine) return;
    const t = this.ctx.currentTime;
    const rpm = 58 + speedFrac * 190 + (throttle ? 14 : 0) + (boosting ? 36 : 0);
    this.engine.osc.frequency.setTargetAtTime(rpm, t, 0.06);
    this.engine.sub.frequency.setTargetAtTime(rpm / 2, t, 0.06);
    this.engineFilter.frequency.setTargetAtTime(420 + speedFrac * 1500, t, 0.08);
    this.engineGain.gain.setTargetAtTime(this.muted ? 0 : 0.045 + speedFrac * 0.05, t, 0.09);
  }

  stopEngine() {
    if (!this.engine) return;
    const { osc, sub } = this.engine;
    this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    const stopAt = this.ctx.currentTime + 0.4;
    osc.stop(stopAt);
    sub.stop(stopAt);
    this.engine = null;
  }

  countdownBeep(final) {
    if (final) {
      this.tone(880, 0.55, 'square', 0.14);
      this.tone(1320, 0.55, 'sine', 0.1);
    } else {
      this.tone(440, 0.22, 'square', 0.12);
    }
  }

  pickup() {
    this.tone(740, 0.12, 'triangle', 0.16);
    this.tone(1108, 0.16, 'triangle', 0.16, null, 0.07);
    this.tone(1479, 0.22, 'triangle', 0.14, null, 0.14);
  }

  boost() {
    this.noise(0.5, 0.16, 1400);
    this.tone(320, 0.45, 'sawtooth', 0.07, 940);
  }

  driftBoost(tier) {
    this.noise(0.35, 0.12, 1800);
    this.tone(tier === 2 ? 520 : 420, 0.35, 'triangle', 0.13, tier === 2 ? 1240 : 880);
  }

  shield() {
    this.tone(520, 0.3, 'sine', 0.14, 780);
    this.tone(1040, 0.35, 'sine', 0.08, 1560, 0.05);
  }

  oil() {
    this.tone(300, 0.25, 'sine', 0.12, 110);
  }

  firefly() {
    this.tone(1560, 0.3, 'sine', 0.1, 2090);
    this.tone(2090, 0.3, 'sine', 0.07, 2630, 0.08);
  }

  hit() {
    this.noise(0.28, 0.2, 420);
    this.tone(190, 0.35, 'square', 0.13, 70);
  }

  blocked() {
    this.tone(980, 0.18, 'triangle', 0.14, 660);
    this.noise(0.12, 0.08, 2400);
  }

  bump() {
    this.noise(0.09, 0.07, 300);
  }

  lap(finalLap) {
    this.tone(659, 0.16, 'triangle', 0.15);
    this.tone(880, 0.16, 'triangle', 0.15, null, 0.12);
    if (finalLap) this.tone(1174, 0.3, 'triangle', 0.16, null, 0.24);
  }

  fanfare(won) {
    const notes = won ? [523, 659, 784, 1046, 784, 1046] : [392, 523, 659, 784];
    notes.forEach((freq, i) => {
      this.tone(freq, 0.34, 'triangle', 0.17, null, i * 0.16);
      this.tone(freq / 2, 0.34, 'sine', 0.09, null, i * 0.16);
    });
    if (won) this.noise(0.7, 0.05, 3200, 0.5);
  }
}
