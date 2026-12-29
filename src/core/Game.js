import * as THREE from 'three';
import { SETTINGS } from '../config/settings.js';
import { InputManager } from './InputManager.js';
import { Terrain } from '../world/Terrain.js';
import { Sky } from '../world/Sky.js';
import { Props } from '../world/Props.js';
import { Grass } from '../world/Grass.js';
import { Pollen } from '../world/Pollen.js';
import { Ocean } from '../world/Ocean.js';
import { Landmark } from '../world/Landmark.js';
import { WorldObjectives } from '../world/WorldObjectives.js';
import { GameAudio } from './Audio.js';
import { Dust } from '../entities/Dust.js';
import { Player } from '../entities/Player.js';
import { PlayerCamera } from '../entities/PlayerCamera.js';

export class Game {
  constructor() {
    this.settings = SETTINGS;
    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this._running = false;
    this._lastFirstPerson = null;

    // Estado do ciclo controlado pelo MODMENU (Shift + G)
    this._cycleEnabled = true;
    this._cycleSpeedMultiplier = 1.0; // 0.1 a 10.0
    this._modMenuOpen = false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.settings.fog.color);
    this.scene.fog = new THREE.FogExp2(this.settings.fog.color, this.settings.fog.density);

    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.12, 950);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    document.body.appendChild(this.renderer.domElement);

    this._setupLighting();

    this.input = new InputManager(this.renderer.domElement);
    this.terrain = new Terrain(this.scene, this.settings);
    this.sky = new Sky(this.scene, this.settings);
    this.props = new Props(this.scene, this.terrain, this.settings);
    this.grass = new Grass(this.scene, this.terrain, this.settings, this.props);
    this.pollen = new Pollen(this.scene, this.settings);
    this.player = new Player(this.scene, this.terrain, this.settings);
    this.ocean = new Ocean(this.scene);
    this.landmark = new Landmark(this.scene, this.terrain);
    this.dust = new Dust(this.scene);
    this.audio = new GameAudio();
    this._lastStep = 0;
    this._wasGrounded = true;
    this.playerCamera = new PlayerCamera(this.camera, this.settings);

    this.cameraHudEl = this._findCameraHudElement();
    this._updateCameraHud();

    this._onResize = this._onResize.bind(this);
    this._loop = this._loop.bind(this);
    window.addEventListener('resize', this._onResize);

    this._initPauseMenu();
    this._setupFpsCounter();
    this._setupWindEffects();
    this._setupModMenu();
    this.worldObjectives = new WorldObjectives(this.scene, this.terrain, this.props, this.settings);

    this.start();
  }

  _setupLighting() {
    const hemi = new THREE.HemisphereLight(0xaad9ff, 0x4b7d39, 0.92);
    this.scene.add(hemi);
    this.hemiLight = hemi;

    this.sunDir = new THREE.Vector3(...this.settings.sky.sunDirection).normalize();
    this.sunLight = new THREE.DirectionalLight(0xfff4d6, 1.85);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 220;

    const d = 58;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;

    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
  }

  _findCameraHudElement() {
    const explicit = document.querySelector(
      '[data-hud="camera"], #camera-mode, #cameraMode, #camera-label, .camera-mode'
    );
    if (explicit) return explicit;

    const candidates = document.querySelectorAll('div, span, p');
    for (const el of candidates) {
      if (el.children.length === 0 && el.textContent.trim().startsWith('Câmera:')) {
        return el;
      }
    }
    return null;
  }

  _updateCameraHud() {
    if (!this.cameraHudEl) return;
    if (this._lastFirstPerson === this.playerCamera.isFirstPerson) return;
    this._lastFirstPerson = this.playerCamera.isFirstPerson;
    this.cameraHudEl.textContent = this.playerCamera.isFirstPerson
      ? 'Câmera: 1ª Pessoa'
      : 'Câmera: 3ª Pessoa';
  }

  _setupFpsCounter() {
    this._fpsEl = document.createElement('div');
    Object.assign(this._fpsEl.style, {
      position: 'fixed',
      top: '14px',
      left: '14px',
      padding: '5px 10px',
      borderRadius: '8px',
      background: 'rgba(15, 22, 18, 0.72)',
      color: '#7dff9b',
      fontFamily: 'monospace',
      fontSize: '13px',
      fontWeight: 'bold',
      letterSpacing: '0.5px',
      pointerEvents: 'none',
      userSelect: 'none',
      zIndex: '20',
    });
    this._fpsEl.textContent = '-- FPS';
    document.body.appendChild(this._fpsEl);

    this._fpsFrames = 0;
    this._fpsLastTime = performance.now();
  }

  _updateFps() {
    if (!this._fpsEl) return;

    this._fpsFrames++;
    const now = performance.now();
    const diff = now - this._fpsLastTime;

    if (diff >= 250) {
      const fps = Math.round((this._fpsFrames * 1000) / diff);
      const ms = (diff / this._fpsFrames).toFixed(1);

      this._fpsEl.textContent = `${fps} FPS · ${ms} ms`;
      this._fpsEl.style.color =
        fps >= 50 ? '#7dff9b' : fps >= 30 ? '#ffe066' : '#ff7b7b';

      this._fpsFrames = 0;
      this._fpsLastTime = now;
    }
  }

  _setupWindEffects() {
    this._baseFogColor = new THREE.Color(this.settings.fog.color);
    this._windFogColor = new THREE.Color(this.settings.windBoundary.fogColor);
    this._windVisual = 0;
    this._camBasePos = new THREE.Vector3();

    this._windHudEl = document.createElement('div');
    Object.assign(this._windHudEl.style, {
      position: 'fixed',
      bottom: '92px',
      left: '50%',
      transform: 'translateX(-50%)',
      padding: '8px 18px',
      borderRadius: '10px',
      background: 'rgba(18, 30, 40, 0.72)',
      color: '#e8f5ff',
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontWeight: '600',
      letterSpacing: '0.3px',
      pointerEvents: 'none',
      userSelect: 'none',
      opacity: '0',
      transition: 'opacity 0.25s ease',
      zIndex: '20',
    });
    this._windHudEl.textContent = 'Os ventos estão fortes demais para seguir...';
    document.body.appendChild(this._windHudEl);
  }

  _updateWindEffects(dt) {
    const cfg = this.settings.windBoundary;
    const blend = 1 - Math.exp(-5.0 * dt);
    this._windVisual += (this.player.windStrength - this._windVisual) * blend;

    this.scene.fog.color.lerpColors(this._baseFogColor, this._windFogColor, this._windVisual);
    this.scene.background.copy(this.scene.fog.color);
    this.scene.fog.density = THREE.MathUtils.lerp(
      this.settings.fog.density,
      cfg.maxFogDensity,
      this._windVisual
    );

    this.sky.setStormIntensity(this._windVisual);

    if (this._windHudEl) {
      this._windHudEl.style.opacity = this._windVisual > 0.22 ? '1' : '0';
    }
  }

  _setupModMenu() {
    this._modMenuEl = document.createElement('div');
    this._modMenuEl.style.display = 'none';
    Object.assign(this._modMenuEl.style, {
      position: 'fixed',
      top: '50px',
      left: '14px',
      width: '240px',
      padding: '14px 16px',
      borderRadius: '10px',
      background: 'rgba(12, 18, 14, 0.94)',
      color: '#e2f5e8',
      fontFamily: 'monospace',
      fontSize: '13px',
      userSelect: 'none',
      zIndex: '50',
      border: '1px solid #4a90e2',
      boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
      backdropFilter: 'blur(6px)',
    });

    this._modMenuEl.innerHTML = `
      <div style="font-weight: bold; color: #ff9d00; margin-bottom: 12px; border-bottom: 1px solid #334; padding-bottom: 6px; display: flex; justify-content: space-between;">
        <span>⚙️ MODMENU (Shift+G)</span>
      </div>

      <div style="margin-bottom: 12px;">
        <div style="margin-bottom: 4px; color: #aaa;">Ciclo Dia/Noite:</div>
        <button id="mm-toggle-cycle" style="width: 100%; padding: 6px; border-radius: 6px; border: 1px solid #7dff9b; background: #1b3a24; color: #7dff9b; font-weight: bold; cursor: pointer; font-family: monospace;">
          🟢 Ligado
        </button>
      </div>

      <div style="margin-bottom: 12px;">
        <div style="margin-bottom: 4px; color: #aaa; display: flex; justify-content: space-between;">
          <span>Velocidade:</span>
          <span id="mm-speed-val" style="color: #7dff9b;">1.0x</span>
        </div>
        <input type="range" id="mm-speed-slider" min="0.1" max="10.0" step="0.1" value="1.0" style="width: 100%; cursor: pointer; accent-color: #7dff9b;">
        <div style="display: flex; justify-content: space-between; font-size: 10px; color: #666; margin-top: 2px;">
          <span>0.1x (Lento)</span>
          <span>10.0x (Rápido)</span>
        </div>
      </div>

      <div style="margin-bottom: 8px;">
        <div style="margin-bottom: 4px; color: #aaa;">Forçar Horário:</div>
        <div style="display: flex; gap: 6px;">
          <button id="mm-btn-day" style="flex: 1; padding: 6px 4px; border-radius: 6px; border: 1px solid #7ac3f2; background: #1a2f4a; color: #7ac3f2; cursor: pointer; font-family: monospace; font-size: 11px;">☀️ Dia</button>
          <button id="mm-btn-sunset" style="flex: 1; padding: 6px 4px; border-radius: 6px; border: 1px solid #ff7a50; background: #4a221a; color: #ff7a50; cursor: pointer; font-family: monospace; font-size: 11px;">🌅 Tarde</button>
          <button id="mm-btn-night" style="flex: 1; padding: 6px 4px; border-radius: 6px; border: 1px solid #b57afe; background: #2f1a4a; color: #b57afe; cursor: pointer; font-family: monospace; font-size: 11px;">🌙 Noite</button>
        </div>
      </div>
    `;

    document.body.appendChild(this._modMenuEl);

    // Eventos dos controles do MODMENU
    setTimeout(() => {
      const toggleBtn = document.getElementById('mm-toggle-cycle');
      const speedSlider = document.getElementById('mm-speed-slider');
      const speedVal = document.getElementById('mm-speed-val');
      const btnDay = document.getElementById('mm-btn-day');
      const btnSunset = document.getElementById('mm-btn-sunset');
      const btnNight = document.getElementById('mm-btn-night');

      if (toggleBtn) {
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this._cycleEnabled = !this._cycleEnabled;
          toggleBtn.textContent = this._cycleEnabled ? '🟢 Ligado' : '🔴 Desligado (Pausado)';
          toggleBtn.style.background = this._cycleEnabled ? '#1b3a24' : '#3a1b1b';
          toggleBtn.style.borderColor = this._cycleEnabled ? '#7dff9b' : '#ff7b7b';
          toggleBtn.style.color = this._cycleEnabled ? '#7dff9b' : '#ff7b7b';
        });
      }

      if (speedSlider) {
        speedSlider.addEventListener('input', (e) => {
          this._cycleSpeedMultiplier = parseFloat(e.target.value);
          if (speedVal) speedVal.textContent = `${this._cycleSpeedMultiplier.toFixed(1)}x`;
        });
      }

      if (btnDay) {
        btnDay.addEventListener('click', (e) => {
          e.stopPropagation();
          this.sky.time = Math.PI * 0.5; // Meio-dia (sol no topo)
        });
      }

      if (btnSunset) {
        btnSunset.addEventListener('click', (e) => {
          e.stopPropagation();
          this.sky.time = Math.PI * 0.95; // Pôr do sol
        });
      }

      if (btnNight) {
        btnNight.addEventListener('click', (e) => {
          e.stopPropagation();
          this.sky.time = Math.PI * 1.5; // Meia-noite (nadir)
        });
      }
    }, 100);
  }

  _updateModMenu() {
    // Abrir/Fechar MODMENU com Shift + G
    if (this.input.consumeModMenuToggle()) {
      this._modMenuOpen = !this._modMenuOpen;
      this._modMenuEl.style.display = this._modMenuOpen ? 'block' : 'none';
    }
  }

  _updateCycle() {
    // Aplica a velocidade configurada no MODMENU
    // Se o ciclo estiver pausado, define velocidade 0
    const baseSpeed = this.settings.sky.time?.speed ?? 0.05;
    const effectiveSpeed = this._cycleEnabled ? baseSpeed * this._cycleSpeedMultiplier : 0;
    this.sky.setSpeed(effectiveSpeed);

    // Ajusta a iluminação global baseada na posição do sol
    const t = this.sky.time;
    const sunHeight = Math.sin(t);

    // Cor e intensidade da iluminação direcional (Sol)
    if (this.sunLight) {
      const sunIntensity = Math.max(0, sunHeight) * 1.85;
      this.sunLight.intensity = sunIntensity;
      // Atualiza direção da luz do Sol
      const radius = 95;
      this.sunDir.set(
        Math.cos(t) * 0.48,
        sunHeight,
        -0.67
      ).normalize();
    }

    // Áudio: muda para modo noturno quando sol se põe (t > π)
    this.audio.setNightMode(sunHeight < -0.1);
  }

  _updateFeedback(dt) {
    const p = this.player;
    const { x, y, z } = p.position;
    const ground = this.terrain.getHeight(x, z);
    const stone = y > ground + 0.08 || y > 24 || this.terrain.getNormal(x, z).y < 0.82;
    const speed = Math.hypot(p.velocity.x, p.velocity.z);
    const side = Math.sign(Math.sin(p.walkCycle));

    if (p.grounded && !this._wasGrounded) {
      this.audio.step(stone, 1.5);
      this.dust.emit(p.position, stone, 10, 2.2);
    } else if (p.grounded && speed > 0.8 && side !== this._lastStep) {
      this.audio.step(stone);
      if (speed > this.settings.player.walkSpeed * 1.2) this.dust.emit(p.position, stone, 3, 0.9);
    }
    this._lastStep = side;
    this._wasGrounded = p.grounded;

    this.dust.update(dt);
    this.audio.update(dt, this.elapsed, p.windStrength);
    this.ocean.update(this.elapsed);
    this.landmark.update(this.elapsed);
    this.props.update(this.elapsed, dt, Math.sin(this.sky.time));
  }

  _updateSunFollow() {
    const p = this.player.position;
    this.sunLight.target.position.set(p.x, p.y, p.z);
    this.sunLight.position.copy(this.sunLight.target.position).addScaledVector(this.sunDir, 95);
    this.sunLight.target.updateMatrixWorld();
  }

  _onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  start() {
    if (this._running) return;
    this._running = true;
    this.clock.start();
    requestAnimationFrame(this._loop);
  }

  _loop() {
    if (!this._running) return;
    requestAnimationFrame(this._loop);

    if (this.isPaused) {
  // Re-desenha o frame congelado (evita tela limpa se redimensionar a janela)
  // e garante que o dt não acumule enquanto estiver pausado.
  this.renderer.render(this.scene, this.camera);
  return;
}

    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;

    this._updateModMenu();
    this._updateCycle();

    this.player.update(dt, this.input, this.playerCamera.yaw, this.props);
    this.landmark.resolve(this.player.position, this.settings.player.radius);
    this.player.group.position.copy(this.player.position);
    this.worldObjectives?.update(dt, this.player.position, this.elapsed, this.sky?.time ?? 1.2, this.audio);
    this._updateFeedback(dt);
    this.playerCamera.update(dt, this.player, this.input, this.terrain);
    this._updateCameraHud();
    this._updateSunFollow();
    this._updateFps();
    this._updateWindEffects(dt);

    this.grass.update(this.elapsed, this.player.position);
    this.sky.update(dt, this.player.position);
    this.pollen.update(this.elapsed, this.player.position, dt, this._windVisual);

    const hasShake = this._windVisual > 0.01;
    if (hasShake) {
      this._camBasePos.copy(this.camera.position);
      const shake = this._windVisual * this.settings.windBoundary.cameraShake;
      this.camera.position.x +=
        (Math.sin(this.elapsed * 29.0) * 0.6 + Math.sin(this.elapsed * 43.0) * 0.4) * shake;
      this.camera.position.y +=
        (Math.cos(this.elapsed * 33.0) * 0.6 + Math.sin(this.elapsed * 51.0) * 0.4) * shake * 0.7;
      this.camera.position.z +=
        (Math.cos(this.elapsed * 25.0) * 0.6 + Math.sin(this.elapsed * 39.0) * 0.4) * shake;
    }

    this.renderer.render(this.scene, this.camera);

    if (hasShake) {
      this.camera.position.copy(this._camBasePos);
    }
  }

  _initPauseMenu() {
  this.isPaused = false;
  this.isMuted = false;
  this._wasPointerLocked = Boolean(document.pointerLockElement);
  this._ignoreNextUnlockPause = false;

  // Salva o ponto inicial real no terreno
  this._spawnPosition = this.player?.position?.clone() ?? null;

  // Guarda a sensibilidade base (ajuste o nome do campo se for diferente em PlayerCamera.js / settings.js)
  this._baseSensitivity =
    this.playerCamera?.sensitivity ??
    this.settings?.camera?.sensitivity ??
    1.0;

  this._pauseBtn = document.getElementById('pause-btn');
  this._pauseBtnIcon = document.getElementById('pause-btn-icon');
  this._pauseOverlay = document.getElementById('pause-overlay');
  this._resumeBtn = document.getElementById('pause-resume-btn');
  this._respawnBtn = document.getElementById('pause-respawn-btn');
  this._muteBtn = document.getElementById('pause-mute-btn');
  this._sensSlider = document.getElementById('pause-sens-slider');
  this._sensValue = document.getElementById('pause-sens-value');

  if (!this._pauseBtn || !this._pauseOverlay) return;

  // stopPropagation impede o clique do menu de ativar o Pointer Lock do canvas
  this._pauseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    this.togglePause({ lockPointer: !this.isPaused ? false : true });
  });

  this._pauseOverlay.addEventListener('click', (e) => {
    e.stopPropagation();
    // Clicar fora do card fecha o pause
    if (e.target === this._pauseOverlay) {
      this.setPaused(false, { lockPointer: true });
    }
  });

  this._resumeBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    this.setPaused(false, { lockPointer: true });
  });

  this._respawnBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    this.respawnPlayer();
  });

  this._muteBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    this.toggleMute();
  });

  this._sensSlider?.addEventListener('input', (e) => {
    const mult = parseFloat(e.target.value);
    this._applySensitivity(mult);
  });

  this._onPauseKeyDown = (e) => {
    if (e.repeat) return;

    if (e.code === 'KeyP') {
      e.preventDefault();
      this.togglePause({ lockPointer: false });
      return;
    }

    if (e.code === 'Escape') {
      if (this.isPaused) {
        e.preventDefault();
        this.setPaused(false, { lockPointer: false });
      } else if (!document.pointerLockElement) {
        // Quando o pointer lock está ativo, o próprio navegador consome o ESC
        // e o pause abre no evento pointerlockchange logo abaixo.
        this.setPaused(true);
      }
    }
  };

  this._onPointerLockChange = () => {
    const locked = Boolean(document.pointerLockElement);
    if (this._wasPointerLocked && !locked) {
      if (this._ignoreNextUnlockPause) {
        this._ignoreNextUnlockPause = false;
      } else if (!this.isPaused) {
        this.setPaused(true);
      }
    }
    this._wasPointerLocked = locked;
  };

  window.addEventListener('keydown', this._onPauseKeyDown);
  document.addEventListener('pointerlockchange', this._onPointerLockChange);
}

togglePause(options = {}) {
  this.setPaused(!this.isPaused, options);
}

setPaused(paused, { lockPointer = false } = {}) {
  if (this.isPaused === paused) return;
  this.isPaused = paused;

  if (this._pauseOverlay) this._pauseOverlay.hidden = !paused;
  if (this._pauseBtn) this._pauseBtn.setAttribute('aria-pressed', String(paused));
  if (this._pauseBtnIcon) this._pauseBtnIcon.textContent = paused ? '▶' : '❚❚';

  if (paused) {
    this._clearInputState();

    if (document.pointerLockElement) {
      this._ignoreNextUnlockPause = true;
      document.exitPointerLock();
    }
    this._pauseBtn?.blur();
    return;
  }

  // Zera delta de tempo ao despausar
  if (typeof this._lastTime === 'number') this._lastTime = performance.now();
  if (typeof this.lastTime === 'number') this.lastTime = performance.now();
  this.clock?.getDelta?.();

  if (lockPointer && this.renderer?.domElement?.requestPointerLock) {
    try {
      const res = this.renderer.domElement.requestPointerLock();
      res?.catch?.(() => {});
    } catch {
      // Alguns navegadores ignoram se o unlock acabou de acontecer
    }
  }
}

toggleMute() {
  this.isMuted = !this.isMuted;

  if (this._muteBtn) {
    this._muteBtn.textContent = this.isMuted ? 'Som: Desligado' : 'Som: Ligado';
    this._muteBtn.setAttribute('aria-pressed', String(this.isMuted));
  }

  // Ajuste aqui caso seu Audio.js use outro nome de método ou propriedade
  if (this.audio) {
    if (typeof this.audio.setMuted === 'function') {
      this.audio.setMuted(this.isMuted);
    } else if (typeof this.audio.muted === 'boolean') {
      this.audio.muted = this.isMuted;
    } else if (this.audio.masterGain?.gain) {
      this.audio.masterGain.gain.value = this.isMuted ? 0 : 1;
    }
  }
}

_applySensitivity(multiplier) {
  if (this._sensValue) {
    this._sensValue.textContent = `${multiplier.toFixed(1)}×`;
  }

  const nextSens = this._baseSensitivity * multiplier;

  // Ajuste aqui caso PlayerCamera.js leia outra propriedade
  if (this.playerCamera && 'sensitivity' in this.playerCamera) {
    this.playerCamera.sensitivity = nextSens;
  }
  if (this.settings?.camera && 'sensitivity' in this.settings.camera) {
    this.settings.camera.sensitivity = nextSens;
  }
}

respawnPlayer() {
  if (this._spawnPosition && this.player?.position) {
    this.player.position.copy(this._spawnPosition);
    this.player.group?.position?.copy(this._spawnPosition);
  }
  if (this.player?.velocity?.set) {
    this.player.velocity.set(0, 0, 0);
  } else if (typeof this.player?.vy === 'number') {
    this.player.vy = 0;
  }

  if (typeof this._windVisual === 'number') this._windVisual = 0;
  this.sky?.setStormIntensity?.(0);

  this.setPaused(false, { lockPointer: true });
}

_clearInputState() {
  // Evita que o personagem continue andando após despausar se soltou a tecla no menu
  if (!this.input) return;
  if (typeof this.input.reset === 'function') {
    this.input.reset();
  } else if (this.input.keys instanceof Set) {
    this.input.keys.clear();
  } else if (this.input.keys && typeof this.input.keys === 'object') {
    for (const k of Object.keys(this.input.keys)) {
      this.input.keys[k] = false;
    }
  }
}




  _updatePickupHud() {
    if (!this._pickupBadgeEl) return;
    const total = this._pickupCatalog.length;
    const found = this._collectedIds.size;
    const nameOf = (id) => this._pickupCatalog.find((c) => c.id === id)?.name || '—';
    const eq = this.player?.equipped || {};
    this._pickupBadgeEl.innerHTML = `
      <div>Itens: <strong style="color:#4ade80">${found}/${total}</strong> · <span style="color:#cbd5e1">[I] Mochila</span></div>
      <div style="font-size:11px;color:#cbd5e1;font-weight:500">[Q] ${nameOf(eq.right)} · [E] ${nameOf(eq.left)} · [B] ${nameOf(eq.back)}</div>
    `;
  }



  _renderInventory() {
    if (!this._inventoryEl) return;
    const eq = this.player?.equipped || {};
    const px = this.player.position.x;
    const pz = this.player.position.z;
    const slotLabel = { right: 'Mão Dir [Q]', left: 'Mão Esq [E]', back: 'Costas [B]' };

    const cards = this._pickups.map((entry) => {
      const { def, collected, pos } = entry;
      const isEquipped = eq[def.slot] === def.id;
      if (collected) {
        return `
          <button data-item-id="${def.id}" style="text-align:left;padding:8px 10px;border-radius:8px;cursor:pointer;border:1px solid ${isEquipped ? '#4ade80' : '#334155'};background:${isEquipped ? 'rgba(34,197,94,0.22)' : 'rgba(30,41,59,0.75)'};color:#f8fafc;">
            <div style="font-weight:700;font-size:12px;">${isEquipped ? '✓ ' : ''}${def.name}</div>
            <div style="font-size:11px;color:#94a3b8;">${slotLabel[def.slot]} · ${isEquipped ? 'Equipado' : 'Clique p/ equipar'}</div>
          </button>
        `;
      }
      const dist = Math.round(Math.hypot(pos.x - px, pos.z - pz));
      const dir = this._getCompassDirection(pos.x - px, pos.z - pz);
      return `
        <div style="padding:8px 10px;border-radius:8px;border:1px dashed #334155;background:rgba(15,23,42,0.55);color:#94a3b8;">
          <div style="font-weight:600;font-size:12px;">? ${def.name}</div>
          <div style="font-size:11px;">${def.zone} · ${dist}m ${dir}</div>
        </div>
      `;
    }).join('');

    this._inventoryEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;border-bottom:1px solid #26352c;padding-bottom:8px;">
        <div>
          <strong style="font-size:16px;color:#4ade80;">Mochila (${this._collectedIds.size}/${this._pickupCatalog.length})</strong>
          <div style="font-size:12px;color:#94a3b8;">Clique num item coletado para equipar ou guardar</div>
        </div>
        <button id="inv-close-btn" style="padding:6px 12px;border-radius:8px;border:1px solid #475569;background:#1e293b;color:#f8fafc;cursor:pointer;">Fechar (I)</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:8px;">${cards}</div>
    `;

    this._inventoryEl.querySelector('#inv-close-btn')?.addEventListener('click', () => this._setInventoryOpen(false));
    this._inventoryEl.querySelectorAll('[data-item-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-item-id');
        const def = this._pickupCatalog.find((c) => c.id === id);
        const tpl = this._pickupTemplates.get(id);
        if (!def || !tpl) return;
        if (this.player.equipped[def.slot] === def.id) {
          this.player.unequipSlot(def.slot);
        } else {
          this.player.equipItem(def.slot, def, tpl);
        }
        this.audio?.equip?.();
        this._updatePickupHud();
        this._renderInventory();
      });
    });
  }

  _cycleSlot(slot) {
    const owned = this._pickupCatalog.filter((c) => c.slot === slot && this._collectedIds.has(c.id));
    if (owned.length === 0) {
      this._showPickupToast('Nenhum item coletado para este slot ainda.');
      return;
    }
    const currentId = this.player.equipped[slot];
    const curIdx = currentId ? owned.findIndex((c) => c.id === currentId) : -1;
    const nextIdx = curIdx + 1;
    if (nextIdx >= owned.length) {
      this.player.unequipSlot(slot);
      this._showPickupToast('Slot guardado.');
    } else {
      const next = owned[nextIdx];
      const tpl = this._pickupTemplates.get(next.id);
      if (tpl) {
        this.player.equipItem(slot, next, tpl);
        this._showPickupToast(`Equipado: ${next.name}`);
      }
    }
    this.audio?.equip?.();
    this._updatePickupHud();
    if (this._inventoryOpen) this._renderInventory();
  }

  _updatePickups(dt) {
    if (!this._pickups) return;

    if (this._toastTimer > 0) {
      this._toastTimer -= dt;
      if (this._toastTimer <= 0 && this._pickupToastEl) {
        this._pickupToastEl.style.opacity = '0';
      }
    }

    if (this.input.consumeInventoryToggle()) {
      this._setInventoryOpen(!this._inventoryOpen);
    }
    if (this.input.consumeCycleRight()) this._cycleSlot('right');
    if (this.input.consumeCycleLeft()) this._cycleSlot('left');
    if (this.input.consumeCycleBack()) this._cycleSlot('back');

    const px = this.player.position.x;
    const py = this.player.position.y;
    const pz = this.player.position.z;

    for (const entry of this._pickups) {
      if (entry.collected) continue;

      entry.itemPivot.rotation.y += dt * 1.45;
      entry.itemPivot.position.y = 0.92 + Math.sin(this.elapsed * 2.6 + entry.phase) * 0.16;
      const pulse = 0.92 + Math.sin(this.elapsed * 3.0 + entry.phase) * 0.12;
      entry.ring.scale.setScalar(pulse);
      entry.beam.material.opacity = 0.1 + Math.sin(this.elapsed * 2.2 + entry.phase) * 0.04;

      const dx = px - entry.pos.x;
      const dz = pz - entry.pos.z;
      const dy = Math.abs(py - entry.pos.y);
      if (dx * dx + dz * dz < 1.95 * 1.95 && dy < 2.2) {
        entry.collected = true;
        entry.root.visible = false;
        this._collectedIds.add(entry.def.id);
        if (entry.templateScene) {
          this.player.equipItem(entry.def.slot, entry.def, entry.templateScene);
        }
        this.audio?.pickup?.();
        this.dust?.emit?.(entry.pos, false, 12, 2.0);
        this._updatePickupHud();
        this._showPickupToast(`Coletou: ${entry.def.name} (${this._collectedIds.size}/${this._pickupCatalog.length})`);
        if (this._inventoryOpen) this._renderInventory();
      }
    }
  }
}