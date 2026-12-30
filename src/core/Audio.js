// Sons sintetizados com Web Audio (sem arquivos externos). Tecla M liga/desliga.
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.nextBird = 2;
    this.nextCricket = 1.5;
    this.nextCrackle = 0.2;
    this._nightMode = false;
    const start = () => {
      if (!this.ctx) this._init();
      else this.ctx.resume();
    };
    window.addEventListener('pointerdown', start);
    window.addEventListener('keydown', (e) => {
      start();
      if (e.code === 'KeyM' && !e.repeat) {
        this.muted = !this.muted;
        this.master.gain.value = this.muted ? 0 : 0.7;
      }
    });
  }

  // Alterna entre trilha diurna (pássaros) e noturna (grilos/vento suave)
  setNightMode(isNight) {
    if (this._nightMode === isNight) return;
    this._nightMode = isNight;
    this.nextCricket = 1.5;
  }

  _cricket() {
    const chirps = 2 + Math.floor(Math.random() * 3);
    const base = 3900 + Math.random() * 700;
    for (let i = 0; i < chirps; i++) {
      const t = this.ctx.currentTime + i * 0.075;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 1.06, t + 0.04);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.014, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
      osc.connect(gain).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.06);
    }
  }

  _fireCrackle(intensity = 1) {
    if (!this.ctx || this.muted) return;
    const vol = Math.min(0.22, 0.055 + intensity * 0.14);
    this._burst('highpass', 2400 + Math.random() * 1400, vol, 0.025 + Math.random() * 0.025);
  }

  _init() {
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.frequency.value = 420;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.05;
    src.connect(this.windFilter).connect(this.windGain).connect(this.master);
    src.start();
  }

  _burst(type, freq, volume, length) {
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq * (0.85 + Math.random() * 0.3);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t, Math.random() * 2, length);
  }

  step(stone, strength = 1) {
    if (!this.ctx) return;
    if (stone) this._burst('bandpass', 1900, 0.3 * strength, 0.07);
    else this._burst('lowpass', 750, 0.28 * strength, 0.14);
  }

  pickup() {
    if (!this.ctx || this.muted) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const t = this.ctx.currentTime + i * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.11, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.connect(gain).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.22);
    });
  }

  equip() {
    if (!this.ctx || this.muted) return;
    this._burst('bandpass', 1400, 0.14, 0.06);
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.07);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.06, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  swordSwing() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(1450, t);
    filter.frequency.exponentialRampToValueAtTime(300, t + 0.16);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.24, t + 0.032);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t, Math.random() * 1.5, 0.2);
  }

  woodHit(strength = 1) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const base = 185 + Math.random() * 45;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(72, t + 0.09);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.min(0.4, 0.28 * strength), t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.12);
    this._burst('bandpass', 920 + Math.random() * 240, Math.min(0.35, 0.24 * strength), 0.065);
  }

  dummyBreak() {
    if (!this.ctx || this.muted) return;
    this._burst('bandpass', 620, 0.34, 0.18);
    this._burst('highpass', 1800, 0.18, 0.11);
  }

  _bird() {
    const base = 2200 + Math.random() * 1400;
    const notes = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < notes; i++) {
      const t = this.ctx.currentTime + i * 0.16;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 1.35, t + 0.09);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.035, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      osc.connect(gain).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.13);
    }
  }

  update(dt, time, storm, fireProximity = 0) {
    if (!this.ctx) return;
    const gust = 1 + Math.sin(time * 0.6) * 0.35;
    this.windGain.gain.value = (0.05 + storm * 0.45) * gust;
    this.windFilter.frequency.value = 420 + storm * 900 + gust * 60;
    this.nextBird -= dt;
    this.nextCricket -= dt;
    this.nextCrackle -= dt;

    // Grilos à noite
    if (this._nightMode && this.nextCricket <= 0) {
      this._cricket();
      this.nextCricket = 0.9 + Math.random() * 1.9;
    }

    // Pássaros só cantam de dia (e com pouco vento)
    if (this.nextBird <= 0) {
      this.nextBird = 3 + Math.random() * 7;
      if (!this._nightMode && storm < 0.2) this._bird();
    }

    // Estalar da fogueira conforme a proximidade (0..1)
    if (fireProximity > 0.05 && this.nextCrackle <= 0) {
      this._fireCrackle(fireProximity);
      this.nextCrackle = (0.08 + Math.random() * 0.22) / Math.max(0.35, fireProximity);
    }
  }
}
