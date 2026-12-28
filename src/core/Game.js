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
    this._debugMenuToggle = false;
    this._debugMenuActive = false;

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

    this._createDebugMenu();

    this._setupLighting();

    this.input = new InputManager(this.renderer.domElement);
    this.terrain = new Terrain(this.scene, this.settings);
    this.sky = new Sky(this.scene, this.settings);
    this.props = new Props(this.scene, this.terrain, this.settings);
    this.grass = new Grass(this.scene, this.terrain, this.settings);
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
    this._setupFpsCounter();
    this._setupWindEffects();

    this.start();
  }

  _setupLighting() {
    const hemi = new THREE.HemisphereLight(0xaad9ff, 0x4b7d39, 0.92);
    this.scene.add(hemi);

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

  _createDebugMenu() {
    if (this._debugMenu) return;

    this._debugMenu = document.createElement('div');
    this._debugMenu.style.display = 'none';
    this._debugMenu.style.opacity = '0';
    Object.assign(this._debugMenu.style, {
      position: 'fixed',
      bottom: '14px',
      left: '14px',
      padding: '12px 18px',
      borderRadius: '8px',
      background: 'rgba(15, 22, 18, 0.9)',
      color: '#7dff9b',
      fontFamily: 'monospace',
      fontSize: '13px',
      fontWeight: 'bold',
      letterSpacing: '0.5px',
      pointerEvents: 'auto',
      userSelect: 'none',
      zIndex: '30',
      border: '1px solid #4a90e2',
    });
    this._debugMenu.innerHTML = `
      <div style="margin-bottom: 8px;">
        <span style="color: #ff6b35;">[DEBUG]</span> Modo: <span id="debug-mode-display">Ativo</span>
      </div>
      <div style="margin-bottom: 8px;">
        <span style="color: #7dff9b;">Tempo:</span> <span id="debug-time">--</span>s
      </div>
      <div style="margin-bottom: 8px;">
        <span style="color: #7dff9b;">Posição sol:</span> <span id="debug-sun-y">--</span>
      </div>
      <div style="margin-bottom: 8px;">
        <span style="color: #7dff9b;">Intensidade:</span> <span id="debug-intensity">--</span>
      </div>
    `;
    document.body.appendChild(this._debugMenu);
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

  _updateDebugMenu(dt) {
    if (!this._debugMenu) this._createDebugMenu();

    // Toggle menu visibility with Shift+D
    if (this.input.consumeDebugToggle()) {
      this._debugMenuActive = !this._debugMenuActive;
      this._debugMenuToggle = this._debugMenuActive;
    }

    if (this._debugMenuToggle) {
      this._debugMenu.style.display = 'block';
      this._debugMenu.style.opacity = '1';
    } else {
      this._debugMenu.style.display = 'none';
      this._debugMenu.style.opacity = '0';
    }

    // Update debug info when visible
    if (this._debugMenuActive) {
      const time = this.sky.time || 0;
      const sunY = this.sky.sun?.position?.y || 0;
      const intensity = this.sky.domeUniforms?.uSunIntensity?.value || 0;

      document.getElementById('debug-time').textContent = time.toFixed(2);
      document.getElementById('debug-sun-y').textContent = sunY.toFixed(1);
      document.getElementById('debug-intensity').textContent = intensity.toFixed(2);

      // Cycle time rapidly when debug mode is active
      this.sky.time = (this.sky.time || 0) + dt * 2; // Fast forward for testing
      if (this.sky.time >= 2 * Math.PI) {
        this.sky.time -= 2 * Math.PI;
      }
    }
  }

  // Passos, pouso, poeira e sons de ambiente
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

    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;

    this.player.update(dt, this.input, this.playerCamera.yaw, this.props);
    this.landmark.resolve(this.player.position, this.settings.player.radius);
    this.player.group.position.copy(this.player.position);
    this._updateFeedback(dt);
    this.playerCamera.update(dt, this.player, this.input, this.terrain);
    this._updateCameraHud();
    this._updateSunFollow();
    this._updateFps();
    this._updateWindEffects(dt);

    this.grass.update(this.elapsed, this.player.position);
    this.sky.update(dt, this.player.position);
    this.pollen.update(this.elapsed, this.player.position, dt, this._windVisual);

    this._updateDebugMenu(dt);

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
}