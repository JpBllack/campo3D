// Sons sintetizados com Web Audio API (zero arquivos externos). Tecla M liga/desliga.
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.paused = false;
    this.masterVolume = 0.7;
    this.onMuteChange = null;

    this.nextBird = 2.0;
    this.nextCricket = 1.5;
    this.nextCrackle = 0.2;
    this._nightMode = false;
    this._wavePhase = Math.random() * Math.PI * 2;
    this._ready = false;

    this._unlock = () => {
      if (!this.ctx) {
        this._init();
      } else if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.ctx && this.ctx.state === 'running' && !this._ready) {
        this._ready = true;
      }
    };

    this._onKeyDown = (e) => {
      this._unlock();
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'KeyM' && !e.repeat) {
        this.setMuted(!this.muted);
      }
    };

    window.addEventListener('pointerdown', this._unlock, { passive: true });
    window.addEventListener('touchstart', this._unlock, { passive: true });
    window.addEventListener('keydown', this._onKeyDown);
  }

  setMuted(muted) {
    const next = Boolean(muted);
    if (this.muted === next && this.master) return;
    this.muted = next;
    if (this.ctx && this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, t, 0.03);
    }
    if (typeof this.onMuteChange === 'function') {
      this.onMuteChange(this.muted);
    }
  }

  setPaused(paused) {
    const next = Boolean(paused);
    if (this.paused === next) return;
    this.paused = next;
    if (this.ctx && this.ambientGain) {
      const t = this.ctx.currentTime;
      this.ambientGain.gain.setTargetAtTime(this.paused ? 0 : 1, t, 0.08);
    }
  }

  // Alterna entre trilha diurna (pássaros) e noturna (grilos/vento suave)
  setNightMode(isNight) {
    const next = Boolean(isNight);
    if (this._nightMode === next) return;
    this._nightMode = next;
    if (next) this.nextCricket = 1.1 + Math.random() * 1.2;
    else this.nextBird = 1.5 + Math.random() * 2.0;
  }

  _createPanNode(pan = 0) {
    if (typeof this.ctx?.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      return p;
    }
    return null;
  }

  _connectOut(node, target, pan = 0) {
    const panner = this._createPanNode(pan);
    if (panner) {
      node.connect(panner).connect(target);
    } else {
      node.connect(target);
    }
  }

  _init() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = (this.ctx = new AudioCtx());

    // Compressor master evita distorção quando vários sons se somam
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 5;
    this.compressor.attack.value = 0.008;
    this.compressor.release.value = 0.16;
    this.compressor.connect(ctx.destination);

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.masterVolume;
    this.master.connect(this.compressor);

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = this.paused ? 0 : 1;
    this.ambientGain.connect(this.master);

    // Buffer de ruído branco (transientes, estalos, neve, impactos)
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const white = this.noise.getChannelData(0);
    for (let i = 0; i < white.length; i++) white[i] = Math.random() * 2 - 1;

    // Buffer de ruído rosa (vento natural, ondas do mar, brasa)
    this.pinkNoise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const pink = this.pinkNoise.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < pink.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      pink[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }

    // Camada contínua 1: Vento
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.pinkNoise;
    windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 360;
    this.windFilter.Q.value = 0.65;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.08;
    windSrc.connect(this.windFilter).connect(this.windGain).connect(this.ambientGain);
    windSrc.start();

    // Camada contínua 2: Mar posicional ao redor da ilha
    const oceanSrc = ctx.createBufferSource();
    oceanSrc.buffer = this.pinkNoise;
    oceanSrc.loop = true;
    this.oceanFilter = ctx.createBiquadFilter();
    this.oceanFilter.type = 'lowpass';
    this.oceanFilter.frequency.value = 420;
    this.oceanFilter.Q.value = 0.45;
    this.oceanGain = ctx.createGain();
    this.oceanGain.gain.value = 0;
    this.oceanPan = this._createPanNode(0);
    oceanSrc.connect(this.oceanFilter).connect(this.oceanGain);
    if (this.oceanPan) {
      this.oceanGain.connect(this.oceanPan).connect(this.ambientGain);
    } else {
      this.oceanGain.connect(this.ambientGain);
    }
    oceanSrc.start(0, Math.random() * 2);

    // Camada contínua 3: Brasa da fogueira (low-mid quente)
    const emberSrc = ctx.createBufferSource();
    emberSrc.buffer = this.pinkNoise;
    emberSrc.loop = true;
    this.emberFilter = ctx.createBiquadFilter();
    this.emberFilter.type = 'lowpass';
    this.emberFilter.frequency.value = 340;
    this.emberFilter.Q.value = 0.55;
    this.emberGain = ctx.createGain();
    this.emberGain.gain.value = 0;
    this.emberPan = this._createPanNode(0);
    emberSrc.connect(this.emberFilter).connect(this.emberGain);
    if (this.emberPan) {
      this.emberGain.connect(this.emberPan).connect(this.ambientGain);
    } else {
      this.emberGain.connect(this.ambientGain);
    }
    emberSrc.start(0, Math.random() * 2);

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  _cricket(pan = (Math.random() * 2 - 1) * 0.82, volumeScale = 1) {
    if (!this.ctx || this.muted || this.paused || !this._nightMode) return;
    const chirps = 3 + Math.floor(Math.random() * 3);
    const base = 3450 + Math.random() * 580;
    const peak = Math.max(0.002, 0.02 * volumeScale);
    const panner = this._createPanNode(pan);
    const dest = panner || this.ambientGain;
    if (panner) panner.connect(this.ambientGain);
    for (let i = 0; i < chirps; i++) {
      const t = this.ctx.currentTime + i * 0.068;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 1.045, t + 0.04);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(peak, t + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.054);
      osc.connect(gain).connect(dest);
      osc.start(t);
      osc.stop(t + 0.06);
    }
  }

  _fireCrackle(intensity = 1, pan = 0) {
    if (!this.ctx || this.muted || this.paused) return;
    const r = Math.random();
    if (r < 0.42) {
      // Sopro quente/chiado de labareda e madeira secando na brasa
      const vol = Math.min(0.32, 0.075 + intensity * 0.22);
      this._burst('bandpass', 560 + Math.random() * 480, vol, 0.1 + Math.random() * 0.09, {
        attack: 0.015,
        q: 0.95,
        pink: true,
        pan,
        target: this.ambientGain,
      });
    } else if (r < 0.8) {
      // Estalo/fagulha nítida de madeira queimando
      const sparkVol = Math.min(0.18, 0.04 + intensity * 0.125);
      this._burst('bandpass', 1950 + Math.random() * 1450, sparkVol, 0.02 + Math.random() * 0.022, {
        attack: 0.003,
        q: 1.8,
        pan,
        target: this.ambientGain,
      });
      if (intensity > 0.4 && Math.random() < 0.42) {
        setTimeout(() => {
          if (!this.ctx || this.muted || this.paused) return;
          this._burst('bandpass', 2200 + Math.random() * 1300, sparkVol * 0.72, 0.018 + Math.random() * 0.016, {
            attack: 0.003,
            q: 2.0,
            pan,
            target: this.ambientGain,
          });
        }, 45 + Math.random() * 75);
      }
    } else {
      // Estalo grave encorpado de lenha cedendo
      const popVol = Math.min(0.36, 0.09 + intensity * 0.24);
      this._burst('bandpass', 420 + Math.random() * 340, popVol, 0.045 + Math.random() * 0.032, {
        attack: 0.005,
        q: 1.5,
        pink: true,
        pan,
        target: this.ambientGain,
      });
    }
  }

  _burst(type, freq, volume, length, opts = {}) {
    if (!this.ctx || !this.noise) return;
    const t = this.ctx.currentTime;
    const attack = Math.max(0.002, opts.attack ?? 0.01);
    const total = attack + length;
    const src = this.ctx.createBufferSource();
    src.buffer = opts.pink && this.pinkNoise ? this.pinkNoise : this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq * (0.88 + Math.random() * 0.24);
    if (opts.q) filter.Q.value = opts.q;
    if (opts.endFreq) {
      filter.frequency.setValueAtTime(filter.frequency.value, t);
      filter.frequency.exponentialRampToValueAtTime(opts.endFreq, t + total);
    }
    const gain = this.ctx.createGain();
    const v = Math.max(0.001, volume);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(v, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0006, t + total);
    src.connect(filter).connect(gain);
    const target = opts.target || this.master;
    this._connectOut(gain, target, opts.pan || 0);
    const maxOffset = Math.max(0, src.buffer.duration - total - 0.06);
    src.start(t, Math.random() * maxOffset, total + 0.02);
  }

  // surface: 'grass' | 'dirt' | 'stone' | 'snow' | 'wood' | 'water' (ou boolean legado: true = stone)
  step(surface = 'grass', strength = 1) {
    if (!this.ctx || this.muted) return;
    const s = typeof surface === 'boolean' ? (surface ? 'stone' : 'grass') : surface;
    const k = Math.max(0.25, Math.min(1.4, strength));

    switch (s) {
      case 'stone':
        this._burst('bandpass', 1800, 0.22 * k, 0.052, { attack: 0.003, q: 2.4 });
        this._burst('highpass', 2600, 0.08 * k, 0.032, { attack: 0.003 });
        this._burst('lowpass', 260, 0.11 * k, 0.045, { attack: 0.004, pink: true });
        break;
      case 'dirt':
        this._burst('lowpass', 360, 0.22 * k, 0.095, { attack: 0.012, pink: true });
        this._burst('bandpass', 1020, 0.075 * k, 0.085, { attack: 0.014, q: 1.2, pink: true });
        break;
      case 'snow':
        this._burst('bandpass', 1380, 0.18 * k, 0.16, { attack: 0.024, q: 0.9, endFreq: 980 });
        this._burst('highpass', 2900, 0.065 * k, 0.12, { attack: 0.028 });
        break;
      case 'wood': {
        const t = this.ctx.currentTime;
        const base = 118 + Math.random() * 24;
        [base, base * 2.12].forEach((freq, idx) => {
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = idx === 0 ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(freq, t);
          osc.frequency.exponentialRampToValueAtTime(freq * 0.56, t + 0.085);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.exponentialRampToValueAtTime((idx === 0 ? 0.2 : 0.085) * k, t + 0.005);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.105);
          osc.connect(gain).connect(this.master);
          osc.start(t);
          osc.stop(t + 0.115);
        });
        this._burst('bandpass', 760, 0.09 * k, 0.048, { attack: 0.005, q: 2.2 });
        break;
      }
      case 'water':
        this._burst('bandpass', 420, 0.22 * k, 0.22, { attack: 0.018, q: 0.85, pink: true, endFreq: 960 });
        this._burst('highpass', 2100, 0.065 * k, 0.14, { attack: 0.022 });
        break;
      case 'grass':
      default:
        this._burst('lowpass', 480, 0.15 * k, 0.15, { attack: 0.022, pink: true });
        this._burst('bandpass', 2600, 0.028 * k, 0.12, { attack: 0.026, q: 0.9, pink: true });
        break;
    }
  }

  splash(strength = 1) {
    if (!this.ctx || this.muted) return;
    const k = Math.max(0.3, Math.min(1.6, strength));
    this._burst('bandpass', 340, 0.34 * k, 0.42, { attack: 0.015, q: 0.7, pink: true, endFreq: 980 });
    this._burst('highpass', 1800, 0.14 * k, 0.28, { attack: 0.022 });
  }

  uiClick() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, t);
    osc.frequency.exponentialRampToValueAtTime(440, t + 0.04);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.045, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.048);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.052);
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
      gain.gain.exponentialRampToValueAtTime(0.11, t + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(gain).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  // Som de criação / fabricação (batida de montagem + acorde brilhante)
  craft() {
    if (!this.ctx || this.muted) return;
    this._burst('bandpass', 1100, 0.18, 0.075, { q: 1.8 });
    const t0 = this.ctx.currentTime;
    const impact = this.ctx.createOscillator();
    const impGain = this.ctx.createGain();
    impact.type = 'triangle';
    impact.frequency.setValueAtTime(210, t0);
    impact.frequency.exponentialRampToValueAtTime(92, t0 + 0.085);
    impGain.gain.setValueAtTime(0.0001, t0);
    impGain.gain.exponentialRampToValueAtTime(0.2, t0 + 0.008);
    impGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.1);
    impact.connect(impGain).connect(this.master);
    impact.start(t0);
    impact.stop(t0 + 0.11);

    const chord = [440, 554.37, 659.25, 880];
    chord.forEach((freq, i) => {
      const t = t0 + 0.06 + i * 0.045;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.08, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
      osc.connect(gain).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.28);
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

  _bird(pan = (Math.random() * 2 - 1) * 0.85) {
    if (!this.ctx || this.muted || this.paused) return;
    const panner = this._createPanNode(pan);
    const dest = panner || this.ambientGain;
    if (panner) panner.connect(this.ambientGain);

    const style = Math.floor(Math.random() * 3);
    const base = (style === 2 ? 1750 : 2200) + Math.random() * 1200;
    const notes = style === 1 ? 3 + Math.floor(Math.random() * 2) : 2 + Math.floor(Math.random() * 2);

    for (let i = 0; i < notes; i++) {
      const t = this.ctx.currentTime + i * (style === 1 ? 0.11 : 0.16);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const startFreq = style === 2 ? base * (1.18 - i * 0.09) : base * (1 + i * 0.04);
      const endFreq = style === 2 ? startFreq * 0.82 : startFreq * 1.32;
      osc.frequency.setValueAtTime(startFreq, t);
      osc.frequency.exponentialRampToValueAtTime(endFreq, t + 0.09);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.085, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.115);
      osc.connect(gain).connect(dest);
      osc.start(t);
      osc.stop(t + 0.13);
    }
  }

  // info opcional: { firePan, waterProximity, waterPan, altitude }
  update(dt, time, storm, fireProximity = 0, info = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const clampedStorm = Math.max(0, Math.min(1, storm || 0));
    const fireProx = Math.max(0, Math.min(1, fireProximity || 0));
    const waterProx = Math.max(0, Math.min(1, info?.waterProximity || 0));
    const altitude = Math.max(0, Math.min(1, info?.altitude || 0));
    const firePan = Math.max(-1, Math.min(1, info?.firePan || 0));
    const waterPan = Math.max(-1, Math.min(1, info?.waterPan || 0));

    // Vento contínuo suave em tempo calmo, forte em tempestade/altitude
    const gust = 1 + Math.sin(time * 0.52) * 0.26 + Math.sin(time * 1.31) * 0.11;
    const windLevel = (0.045 + clampedStorm * 0.44 + altitude * 0.07) * gust;
    this.windGain.gain.setTargetAtTime(windLevel, t, 0.09);
    this.windFilter.frequency.setTargetAtTime(300 + clampedStorm * 880 + altitude * 180 + gust * 60, t, 0.1);

    // Ondas do mar posicionais com mais corpo
    if (this.oceanGain && this.oceanFilter) {
      this._wavePhase += dt * (0.52 + clampedStorm * 0.32);
      const wave = 0.5 + 0.5 * Math.sin(this._wavePhase);
      const crest = wave * wave;
      this.oceanGain.gain.setTargetAtTime(waterProx * (0.24 + crest * 0.36 + clampedStorm * 0.14), t, 0.12);
      this.oceanFilter.frequency.setTargetAtTime(220 + crest * 640 + clampedStorm * 260, t, 0.12);
      if (this.oceanPan) this.oceanPan.pan.setTargetAtTime(waterPan, t, 0.12);
    }

    // Brasa contínua quente da fogueira com oscilação orgânica
    if (this.emberGain) {
      const flicker = 0.85 + Math.sin(time * 3.1) * 0.1 + Math.sin(time * 7.4) * 0.05;
      const emberLevel = Math.pow(fireProx, 0.85) * 0.88 * flicker;
      this.emberGain.gain.setTargetAtTime(emberLevel, t, 0.08);
      if (this.emberFilter) {
        this.emberFilter.frequency.setTargetAtTime(340 + flicker * 260, t, 0.1);
      }
      if (this.emberPan) this.emberPan.pan.setTargetAtTime(firePan, t, 0.1);
    }

    if (this.paused || this.muted) return;

    this.nextBird -= dt;
    this.nextCricket -= dt;
    this.nextCrackle -= dt;

    // Grilos à noite (com redução automática perto do fogo para não abafar a fogueira)
    if (this._nightMode && this.nextCricket <= 0) {
      const cricketScale = Math.max(0.18, 1 - fireProx * 0.82);
      const pan = (Math.random() * 2 - 1) * 0.82;
      this._cricket(pan, cricketScale);
      if (Math.random() < 0.25) {
        setTimeout(() => this._cricket(-pan * 0.7, cricketScale * 0.85), 320 + Math.random() * 380);
      }
      this.nextCricket = 1.35 + Math.random() * 1.85;
    }

    // Pássaros cantam de dia com mais presença (até vento moderado)
    if (this.nextBird <= 0) {
      this.nextBird = 1.9 + Math.random() * 3.8;
      if (!this._nightMode && clampedStorm < 0.35) this._bird();
    }

    // Estalar vivo da fogueira (mais frequente ao se aproximar, mantendo ritmo orgânico)
    if (fireProx > 0.05 && this.nextCrackle <= 0) {
      this._fireCrackle(fireProx, firePan);
      const pause = 0.16 + Math.pow(Math.random(), 1.65) * 0.58;
      this.nextCrackle = pause / Math.max(0.55, fireProx);
    }
  }
}
