// Sons sintetizados com Web Audio (sem arquivos externos). Tecla M liga/desliga.
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.nextBird = 2;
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

  update(dt, time, storm) {
    if (!this.ctx) return;
    const gust = 1 + Math.sin(time * 0.6) * 0.35;
    this.windGain.gain.value = (0.05 + storm * 0.45) * gust;
    this.windFilter.frequency.value = 420 + storm * 900 + gust * 60;
    this.nextBird -= dt;
    if (this.nextBird <= 0) {
      this.nextBird = 3 + Math.random() * 7;
      if (storm < 0.2) this._bird();
    }
  }
}
