import * as THREE from 'three';
import { SETTINGS } from '../config/settings.js';
import { InputManager } from './InputManager.js';
import { Terrain } from '../world/Terrain.js';
import { Sky } from '../world/Sky.js';
import { Props } from '../world/Props.js';
import { Grass } from '../world/Grass.js';
import { Pollen } from '../world/Pollen.js';
import { Player } from '../entities/Player.js';
import { PlayerCamera } from '../entities/PlayerCamera.js';

export class Game {
  constructor() {
    this.settings = SETTINGS;
    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this._running = false;
    this._lastFirstPerson = null;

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
    this.grass = new Grass(this.scene, this.terrain, this.settings);
    this.pollen = new Pollen(this.scene, this.settings);
    this.player = new Player(this.scene, this.terrain, this.settings);
    this.playerCamera = new PlayerCamera(this.camera, this.settings);

    this.cameraHudEl = this._findCameraHudElement();
    this._updateCameraHud();

    this._onResize = this._onResize.bind(this);
    this._loop = this._loop.bind(this);
    window.addEventListener('resize', this._onResize);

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
    this.playerCamera.update(dt, this.player, this.input, this.terrain);
    this._updateCameraHud();
    this._updateSunFollow();

    this.grass.update(this.elapsed, this.player.position);
    this.sky.update(dt, this.player.position);
    this.pollen.update(this.elapsed, this.player.position);

    this.renderer.render(this.scene, this.camera);
  }
}