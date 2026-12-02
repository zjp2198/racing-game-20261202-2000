// Synthesized sound only — WebAudio oscillators and filtered noise, no
// audio files and no network. Engine hum follows speed, skid noise
// follows drift, plus countdown beeps, checkpoint chime, finish fanfare.
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.skidGain = null;
    this.started = false;
  }

  // Must be called from a user gesture at least once.
  ensure() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.started = true;

      // Engine: two detuned saws through a lowpass.
      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'square';
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 700;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc1.connect(this.engineFilter);
      this.engineOsc2.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);
      this.engineOsc1.start();
      this.engineOsc2.start();

      // Skid: looped white noise through a bandpass.
      const len = this.ctx.sampleRate * 1;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const noise = this.ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 950;
      bp.Q.value = 0.8;
      this.skidGain = this.ctx.createGain();
      this.skidGain.gain.value = 0;
      noise.connect(bp);
      bp.connect(this.skidGain);
      this.skidGain.connect(this.ctx.destination);
      noise.start();
    } catch (err) {
      // Audio is decoration; never break the game.
      this.ctx = null;
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.ctx) this.ctx.resume();
  }

  // Called every frame while racing: speedRatio 0..1, drifting bool.
  updateEngine(speedRatio, drifting, racing) {
    if (!this.ctx || !this.started) return;
    const t = this.ctx.currentTime;
    const target = this.muted || !racing ? 0 : 0.035 + speedRatio * 0.05;
    this.engineGain.gain.setTargetAtTime(target, t, 0.08);
    const freq = 55 + speedRatio * 175 + (drifting ? 22 : 0);
    this.engineOsc1.frequency.setTargetAtTime(freq, t, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(freq * 1.494, t, 0.06);
    this.engineFilter.frequency.setTargetAtTime(500 + speedRatio * 1400, t, 0.1);
    this.skidGain.gain.setTargetAtTime(
      this.muted || !drifting ? 0 : 0.055,
      t,
      0.05,
    );
  }

  beep(freq, duration, type = 'sine', volume = 0.16, when = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
  }

  countdownBeep(final) {
    this.beep(final ? 1318 : 880, final ? 0.5 : 0.16, 'square', 0.14);
  }

  checkpoint() {
    this.beep(1046, 0.1, 'sine', 0.12);
    this.beep(1568, 0.16, 'sine', 0.1, 0.09);
  }

  scrape() {
    this.beep(220, 0.08, 'sawtooth', 0.06);
  }

  fanfare() {
    const notes = [523, 659, 784, 1046, 1318];
    notes.forEach((n, i) => this.beep(n, 0.34, 'triangle', 0.16, i * 0.13));
  }
}
