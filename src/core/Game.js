
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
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
import { Player, WEAPON_TIERS, WEAPON_DEFS, SHIELD_DEFS } from '../entities/Player.js';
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
    this.skeletons = null;
    this.landmark = new Landmark(this.scene, this.terrain, this.props, this.settings);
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
    this._setupEquipToast();
    this._setupModMenu();
    this._setupNightLantern();
    this._cameraHintEl = this._findCameraHintElement();
    this.worldObjectives = null;
    this.player.onEquipChange = () => this._syncModEquipUi();
    this._syncModEquipUi();

    this.start();
  }

  _setupLighting() {
    const hemi = new THREE.HemisphereLight(0xaad9ff, 0x4b7d39, 0.92);
    this.scene.add(hemi);
    this.hemiLight = hemi;

    this.sunDir = new THREE.Vector3(...this.settings.sky.sunDirection).normalize();
    this._shadowLightDir = this.sunDir.clone();
    this._moonLightColor = new THREE.Color(0x88b0eb);
    this.sunLight = new THREE.DirectionalLight(0xfff4d6, 1.85);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;

    const d = 72;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.038;
    this.sunLight.shadow.radius = 2.6;

    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this._envRT = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this._envRT.texture;
    if ('environmentIntensity' in this.scene) {
      this.scene.environmentIntensity = 0.48;
    }
    roomEnv.dispose?.();
    pmrem.dispose();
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
    this._fpsLineEl = document.createElement('div');
    this._fpsLineEl.textContent = '-- FPS';
    this._fpsEl.appendChild(this._fpsLineEl);

    this._statsLineEl = document.createElement('div');
    Object.assign(this._statsLineEl.style, {
      fontSize: '10px',
      fontWeight: 'normal',
      color: '#cbd5e1',
      marginTop: '2px',
      letterSpacing: '0.2px',
    });
    this._statsLineEl.textContent = 'DC: -- · Tri: -- · Geo: -- · Tex: --';
    this._fpsEl.appendChild(this._statsLineEl);

    document.body.appendChild(this._fpsEl);

    this._fpsFrames = 0;
    this._fpsLastTime = performance.now();
    this._lastPerf = { fps: 0, ms: 0, calls: 0, tris: 0, geos: 0, texs: 0, progs: 0 };

    this._perfHistory = [];
    window.__perf = {
      history: this._perfHistory,
      snap: (label = `step-${this._perfHistory.length}`) => {
        const p = { label, ...this._lastPerf };
        this._perfHistory.push(p);
        console.table(this._perfHistory);
        return p;
      },
      clear: () => {
        this._perfHistory.length = 0;
      },
    };
  }

  _updateFps() {
    if (!this._fpsEl || !this._fpsLineEl) return;

    this._fpsFrames++;
    const now = performance.now();
    const diff = now - this._fpsLastTime;

    if (diff >= 250) {
      const fps = Math.round((this._fpsFrames * 1000) / diff);
      const ms = Number((diff / this._fpsFrames).toFixed(1));
      const info = this.renderer.info;
      const calls = info.render.calls;
      const tris = info.render.triangles;
      const geos = info.memory.geometries;
      const texs = info.memory.textures;
      const progs = info.programs ? info.programs.length : 0;

      this._lastPerf = { fps, ms, calls, tris, geos, texs, progs };

      this._fpsLineEl.textContent = `${fps} FPS · ${ms.toFixed(1)} ms`;
      this._fpsLineEl.style.color =
        fps >= 50 ? '#7dff9b' : fps >= 30 ? '#ffe066' : '#ff7b7b';

      const triTxt = tris >= 1000000
        ? `${(tris / 1000000).toFixed(2)}M`
        : tris >= 1000
          ? `${(tris / 1000).toFixed(1)}k`
          : `${tris}`;
      this._statsLineEl.textContent = `DC: ${calls} · Tri: ${triTxt} · Geo: ${geos} · Tex: ${texs} · Shd: ${progs}`;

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
    const blend = 1 - Math.exp(-5.0 * dt);
    this._windVisual += (this.player.windStrength - this._windVisual) * blend;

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
      left: '50%',
      transform: 'translateX(-50%)',
      width: 'min(92vw, 860px)',
      height: '420px',
      maxWidth: 'calc(100vw - 16px)',
      maxHeight: 'calc(100vh - 16px)',
      boxSizing: 'border-box',
      overflow: 'hidden',
      flexDirection: 'column',
      padding: '0',
      borderRadius: '12px',
      background: 'rgba(12, 18, 14, 0.95)',
      color: '#e2f5e8',
      fontFamily: 'monospace',
      fontSize: '12px',
      userSelect: 'none',
      zIndex: '50',
      border: '1px solid #4a90e2',
      boxShadow: '0 10px 28px rgba(0,0,0,0.65)',
      backdropFilter: 'blur(8px)',
    });
    const stopAll = (e) => e.stopPropagation();
    this._modMenuEl.addEventListener('pointerdown', stopAll);
    this._modMenuEl.addEventListener('mousedown', stopAll);
    this._modMenuEl.addEventListener('click', stopAll);
    this._modMenuEl.addEventListener('wheel', stopAll);

    const ctrlBtnStyle = 'width:20px;height:20px;padding:0;display:inline-flex;align-items:center;justify-content:center;border-radius:4px;border:1px solid #334155;background:#16202a;color:#cbd5e1;cursor:pointer;font-size:11px;line-height:1;font-family:monospace;';
    this._modMenuEl.innerHTML = `
      <div id="mm-header" title="Arraste para mover · Duplo clique para minimizar" style="display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border-bottom: 1px solid #2b3840; background: rgba(16, 26, 21, 0.96); cursor: grab; touch-action: none; flex: 0 0 auto; box-sizing: border-box;">
        <span style="font-weight: bold; color: #ff9d00; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">⠿ MODMENU (Shift+G)</span>
        <div style="display: flex; align-items: center; gap: 3px; flex: 0 0 auto;">
          <button data-mm-corner="tl" title="Canto superior esquerdo" style="${ctrlBtnStyle}">↖</button>
          <button data-mm-corner="tr" title="Canto superior direito" style="${ctrlBtnStyle}">↗</button>
          <button data-mm-corner="bl" title="Canto inferior esquerdo" style="${ctrlBtnStyle}">↙</button>
          <button data-mm-corner="br" title="Canto inferior direito" style="${ctrlBtnStyle}">↘</button>
          <button id="mm-btn-expand" title="Maximizar menu" style="${ctrlBtnStyle}">⤢</button>
          <button id="mm-btn-collapse" title="Minimizar conteúdo" style="${ctrlBtnStyle}">−</button>
          <button id="mm-btn-close" title="Fechar (Shift+G)" style="${ctrlBtnStyle}border-color:#5b2626;background:#2f1616;color:#fca5a5;">×</button>
        </div>
      </div>
      <div id="mm-body" style="flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 12px 14px; box-sizing: border-box;">
        <div id="mm-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 195px), 1fr)); gap: 10px; align-items: stretch;">
          <div style="background: rgba(20, 28, 24, 0.85); border: 1px solid #2b3840; border-radius: 8px; padding: 10px; box-sizing: border-box;">
            <div style="font-weight: bold; color: #7dff9b; margin-bottom: 8px; font-size: 12px;">Ciclo Dia/Noite</div>
            <button id="mm-toggle-cycle" style="width: 100%; padding: 6px; border-radius: 6px; border: 1px solid #7dff9b; background: #1b3a24; color: #7dff9b; font-weight: bold; cursor: pointer; font-family: monospace; margin-bottom: 8px;">
              🟢 Ligado
            </button>
            <div style="margin-bottom: 4px; color: #aaa; display: flex; justify-content: space-between; font-size: 11px;">
              <span>Velocidade:</span>
              <span id="mm-speed-val" style="color: #7dff9b;">1.0x</span>
            </div>
            <input type="range" id="mm-speed-slider" min="0.1" max="10.0" step="0.1" value="1.0" style="width: 100%; cursor: pointer; accent-color: #7dff9b; margin-bottom: 8px;">
            <div style="display: flex; gap: 6px;">
              <button id="mm-btn-day" style="flex: 1; padding: 6px 4px; border-radius: 6px; border: 1px solid #7ac3f2; background: #1a2f4a; color: #7ac3f2; cursor: pointer; font-family: monospace; font-size: 11px;">☀️ Dia</button>
              <button id="mm-btn-sunset" style="flex: 1; padding: 6px 4px; border-radius: 6px; border: 1px solid #ff7a50; background: #4a221a; color: #ff7a50; cursor: pointer; font-family: monospace; font-size: 11px;">🌅 Tarde</button>
              <button id="mm-btn-night" style="flex: 1; padding: 6px 4px; border-radius: 6px; border: 1px solid #b57afe; background: #2f1a4a; color: #b57afe; cursor: pointer; font-family: monospace; font-size: 11px;">🌙 Noite</button>
            </div>
          </div>
        </div>
      </div>
      <div id="mm-resize-handle" title="Arraste para redimensionar" style="position: absolute; right: 2px; bottom: 2px; width: 16px; height: 16px; cursor: nwse-resize; touch-action: none; background: linear-gradient(135deg, transparent 42%, #4a90e2 42%, #4a90e2 56%, transparent 56%, transparent 70%, #7dff9b 70%, #7dff9b 84%, transparent 84%); border-bottom-right-radius: 8px; opacity: 0.9;"></div>
    `;

    document.body.appendChild(this._modMenuEl);
    this._appendModMenuSections();
    this._initModMenuWindowControls();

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

      this._timePresetBtns = { day: btnDay, sunset: btnSunset, night: btnNight };
      const highlightTimeBtn = (active) => {
        Object.entries(this._timePresetBtns).forEach(([key, btn]) => {
          if (!btn) return;
          btn.style.boxShadow = key === active ? '0 0 0 2px #f8fafc' : 'none';
          btn.style.fontWeight = key === active ? 'bold' : 'normal';
        });
      };

      if (btnDay) {
        btnDay.addEventListener('click', (e) => {
          e.stopPropagation();
          this._targetSkyTime = Math.PI * 0.5; // Meio-dia (sol no topo)
          highlightTimeBtn('day');
        });
      }

      if (btnSunset) {
        btnSunset.addEventListener('click', (e) => {
          e.stopPropagation();
          this._targetSkyTime = Math.PI * 0.95; // Pôr do sol
          highlightTimeBtn('sunset');
        });
      }

      if (btnNight) {
        btnNight.addEventListener('click', (e) => {
          e.stopPropagation();
          this._targetSkyTime = Math.PI * 1.5; // Meia-noite (nadir)
          highlightTimeBtn('night');
        });
      }
    }, 100);
  }

  _initModMenuWindowControls() {
    const el = this._modMenuEl;
    const headerEl = el.querySelector('#mm-header');
    const bodyEl = el.querySelector('#mm-body');
    const resizeEl = el.querySelector('#mm-resize-handle');
    const btnExpand = el.querySelector('#mm-btn-expand');
    const btnCollapse = el.querySelector('#mm-btn-collapse');
    const btnClose = el.querySelector('#mm-btn-close');
    const cornerBtns = Array.from(el.querySelectorAll('[data-mm-corner]'));
    if (!headerEl || !bodyEl || !resizeEl) return;

    const STORAGE_KEY = 'campo3d_modmenu_state_v1';
    const margin = 8;
    const minW = 240;
    const minH = 140;

    const defaultState = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const w = Math.max(minW, Math.min(vw - margin * 2, 860));
      const h = Math.max(minH, Math.min(vh - 90, 420));
      return {
        left: Math.max(margin, Math.round((vw - w) / 2)),
        top: Math.max(margin, Math.min(50, vh - h - margin)),
        width: w,
        height: h,
        collapsed: false,
        expanded: false,
        corner: null,
      };
    };

    const loadState = () => {
      const base = defaultState();
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return base;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return base;
        return {
          left: Number.isFinite(parsed.left) ? parsed.left : base.left,
          top: Number.isFinite(parsed.top) ? parsed.top : base.top,
          width: Number.isFinite(parsed.width) ? parsed.width : base.width,
          height: Number.isFinite(parsed.height) ? parsed.height : base.height,
          collapsed: Boolean(parsed.collapsed),
          expanded: Boolean(parsed.expanded),
          corner: ['tl', 'tr', 'bl', 'br'].includes(parsed.corner) ? parsed.corner : null,
        };
      } catch {
        return base;
      }
    };

    const state = loadState();
    const saveState = () => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {}
    };

    const syncButtons = () => {
      if (btnCollapse) {
        btnCollapse.textContent = state.collapsed ? '+' : '−';
        btnCollapse.title = state.collapsed ? 'Expandir conteúdo' : 'Minimizar conteúdo';
      }
      if (btnExpand) {
        btnExpand.textContent = state.expanded ? '⤡' : '⤢';
        btnExpand.title = state.expanded ? 'Restaurar tamanho' : 'Maximizar menu';
      }
      for (const b of cornerBtns) {
        const active = !state.expanded && state.corner === b.dataset.mmCorner;
        b.style.borderColor = active ? '#7dff9b' : '#334155';
        b.style.color = active ? '#7dff9b' : '#cbd5e1';
        b.style.background = active ? '#1b3a24' : '#16202a';
      }
    };

    const applyLayout = (repositionForCorner = false) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const maxAllowW = Math.max(minW, vw - margin * 2);
      const maxAllowH = Math.max(minH, vh - margin * 2);

      if (state.collapsed) {
        bodyEl.style.display = 'none';
        resizeEl.style.display = 'none';
        headerEl.style.borderBottomColor = 'transparent';
        el.style.width = 'auto';
        el.style.minWidth = Math.min(268, maxAllowW) + 'px';
        el.style.maxWidth = maxAllowW + 'px';
        el.style.height = 'auto';
        el.style.minHeight = '0';
      } else if (state.expanded) {
        bodyEl.style.display = 'block';
        resizeEl.style.display = 'block';
        headerEl.style.borderBottomColor = '#2b3840';
        el.style.width = maxAllowW + 'px';
        el.style.minWidth = minW + 'px';
        el.style.maxWidth = maxAllowW + 'px';
        el.style.height = maxAllowH + 'px';
        el.style.minHeight = minH + 'px';
        state.left = margin;
        state.top = margin;
      } else {
        const w = Math.max(minW, Math.min(maxAllowW, Math.round(state.width)));
        const h = Math.max(minH, Math.min(maxAllowH, Math.round(state.height)));
        bodyEl.style.display = 'block';
        resizeEl.style.display = 'block';
        headerEl.style.borderBottomColor = '#2b3840';
        el.style.width = w + 'px';
        el.style.minWidth = minW + 'px';
        el.style.maxWidth = maxAllowW + 'px';
        el.style.height = h + 'px';
        el.style.minHeight = minH + 'px';
      }

      const rect = el.getBoundingClientRect();
      const curW = rect.width || (state.collapsed ? 268 : Math.min(maxAllowW, state.width));
      const curH = rect.height || (state.collapsed ? 38 : Math.min(maxAllowH, state.height));

      if (repositionForCorner && state.corner && !state.expanded) {
        state.left = state.corner.includes('r') ? vw - curW - margin : margin;
        state.top = state.corner.includes('b') ? vh - curH - margin : margin;
      }

      const maxLeft = Math.max(margin, vw - curW - margin);
      const maxTop = Math.max(margin, vh - curH - margin);
      state.left = Math.max(margin, Math.min(maxLeft, Math.round(state.left)));
      state.top = Math.max(margin, Math.min(maxTop, Math.round(state.top)));

      el.style.transform = 'none';
      el.style.left = state.left + 'px';
      el.style.top = state.top + 'px';
      syncButtons();
    };

    this._applyModMenuLayout = applyLayout;

    let dragging = false;
    let dragOffX = 0;
    let dragOffY = 0;
    headerEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      e.stopPropagation();
      dragging = true;
      const rect = el.getBoundingClientRect();
      dragOffX = e.clientX - rect.left;
      dragOffY = e.clientY - rect.top;
      headerEl.style.cursor = 'grabbing';
      headerEl.setPointerCapture?.(e.pointerId);
    });
    headerEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      e.stopPropagation();
      state.left = e.clientX - dragOffX;
      state.top = e.clientY - dragOffY;
      state.corner = null;
      state.expanded = false;
      applyLayout(false);
    });
    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      headerEl.style.cursor = 'grab';
      try { headerEl.releasePointerCapture?.(e.pointerId); } catch {}
      saveState();
    };
    headerEl.addEventListener('pointerup', endDrag);
    headerEl.addEventListener('pointercancel', endDrag);

    headerEl.addEventListener('dblclick', (e) => {
      if (e.target.closest('button')) return;
      e.stopPropagation();
      state.collapsed = !state.collapsed;
      if (state.collapsed) state.expanded = false;
      applyLayout(true);
      saveState();
    });

    let resizing = false;
    let rsStartX = 0;
    let rsStartY = 0;
    let rsStartW = 0;
    let rsStartH = 0;
    resizeEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || state.collapsed) return;
      e.stopPropagation();
      resizing = true;
      const rect = el.getBoundingClientRect();
      rsStartX = e.clientX;
      rsStartY = e.clientY;
      rsStartW = rect.width;
      rsStartH = rect.height;
      resizeEl.setPointerCapture?.(e.pointerId);
    });
    resizeEl.addEventListener('pointermove', (e) => {
      if (!resizing) return;
      e.stopPropagation();
      const maxW = Math.max(minW, window.innerWidth - state.left - margin);
      const maxH = Math.max(minH, window.innerHeight - state.top - margin);
      state.width = Math.max(minW, Math.min(maxW, Math.round(rsStartW + (e.clientX - rsStartX))));
      state.height = Math.max(minH, Math.min(maxH, Math.round(rsStartH + (e.clientY - rsStartY))));
      state.expanded = false;
      state.corner = null;
      applyLayout(false);
    });
    const endResize = (e) => {
      if (!resizing) return;
      resizing = false;
      try { resizeEl.releasePointerCapture?.(e.pointerId); } catch {}
      saveState();
    };
    resizeEl.addEventListener('pointerup', endResize);
    resizeEl.addEventListener('pointercancel', endResize);

    for (const b of cornerBtns) {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        state.corner = b.dataset.mmCorner;
        state.expanded = false;
        applyLayout(true);
        saveState();
      });
    }

    btnExpand?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.collapsed) {
        state.collapsed = false;
        state.expanded = true;
      } else {
        state.expanded = !state.expanded;
      }
      applyLayout(true);
      saveState();
    });

    btnCollapse?.addEventListener('click', (e) => {
      e.stopPropagation();
      state.collapsed = !state.collapsed;
      if (state.collapsed) state.expanded = false;
      applyLayout(true);
      saveState();
    });

    btnClose?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._modMenuOpen = false;
      el.style.display = 'none';
    });

    el.addEventListener('dblclick', (e) => e.stopPropagation());
    el.addEventListener('pointerup', (e) => e.stopPropagation());
    window.addEventListener('resize', () => applyLayout(true));

    applyLayout(true);
  }

  _appendModMenuSections() {
    const baseWalk = this.settings.player.walkSpeed;
    const baseRun = this.settings.player.runSpeed;
    const baseJump = this.settings.player.jumpSpeed;
    const combat = this.settings.combat;

    const gridEl = this._modMenuEl.querySelector('#mm-grid') || this._modMenuEl;
    const makeSection = (title, accent) => {
      const sec = document.createElement('div');
      Object.assign(sec.style, {
        background: 'rgba(20, 28, 24, 0.85)',
        border: '1px solid #2b3840',
        borderRadius: '8px',
        padding: '10px',
      });
      const hdr = document.createElement('div');
      hdr.textContent = title;
      Object.assign(hdr.style, {
        fontWeight: 'bold',
        color: accent,
        marginBottom: '8px',
        fontSize: '12px',
      });
      sec.appendChild(hdr);
      gridEl.appendChild(sec);
      return sec;
    };

    const makeBtn = (label, bg, border, color, onClick) => {
      const b = document.createElement('button');
      b.textContent = label;
      Object.assign(b.style, {
        flex: '1',
        padding: '5px 6px',
        borderRadius: '6px',
        border: '1px solid ' + border,
        background: bg,
        color,
        cursor: 'pointer',
        fontFamily: 'monospace',
        fontSize: '11px',
        fontWeight: 'bold',
      });
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick(b);
      });
      return b;
    };

    const makeRow = (gap = '6px', marginBottom = '6px') => {
      const r = document.createElement('div');
      Object.assign(r.style, { display: 'flex', gap, marginBottom });
      return r;
    };

    const makeToggle = (parent, label, initial, onToggle) => {
      let state = Boolean(initial);
      const b = document.createElement('button');
      const sync = () => {
        b.textContent = label + ': ' + (state ? 'ON' : 'OFF');
        b.style.background = state ? '#1b3a24' : '#3a1b1b';
        b.style.borderColor = state ? '#7dff9b' : '#ff7b7b';
        b.style.color = state ? '#7dff9b' : '#ff7b7b';
      };
      Object.assign(b.style, {
        width: '100%',
        padding: '5px 8px',
        marginBottom: '6px',
        borderRadius: '6px',
        border: '1px solid #7dff9b',
        cursor: 'pointer',
        fontFamily: 'monospace',
        fontSize: '11px',
        fontWeight: 'bold',
      });
      sync();
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        state = !state;
        sync();
        onToggle(state);
      });
      parent.appendChild(b);
      return b;
    };

    const makeSlider = (parent, label, min, max, step, val, unit, onInput) => {
      const wrap = document.createElement('div');
      wrap.style.marginBottom = '7px';
      const top = document.createElement('div');
      Object.assign(top.style, { display: 'flex', justifyContent: 'space-between', color: '#bbb', fontSize: '11px', marginBottom: '2px' });
      const nameEl = document.createElement('span');
      nameEl.textContent = label;
      const valEl = document.createElement('span');
      valEl.style.color = '#7dff9b';
      valEl.textContent = val + unit;
      top.append(nameEl, valEl);

      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(val);
      Object.assign(input.style, { width: '100%', cursor: 'pointer', accentColor: '#7dff9b' });
      input.addEventListener('input', (e) => {
        const num = parseFloat(e.target.value);
        valEl.textContent = (step < 1 ? num.toFixed(step < 0.1 ? 2 : 1) : Math.round(num)) + unit;
        onInput(num);
      });
      input._valEl = valEl;
      input._step = step;
      input._unit = unit;
      wrap.append(top, input);
      parent.appendChild(wrap);
      return input;
    };

    const teleportTo = (x, z, faceTarget = null) => {
      const y = this.terrain.getHeight(x, z) + 0.08;
      this.player.position.set(x, y, z);
      this.player.velocity.set(0, 0, 0);
      this.player.group.position.copy(this.player.position);
      if (faceTarget) {
        const yaw = Math.atan2(faceTarget.x - x, faceTarget.z - z);
        this.player.facingYaw = yaw;
        this.playerCamera.yaw = yaw - Math.PI;
      }
      if (this.isPaused) this.setPaused(false, { lockPointer: false });
    };

    this._modDummyStatsEl = null;
    this._modDamageSlider = null;

    // Secao: Mundo e Testes
    const worldSec = makeSection('Mundo & Seed', '#38bdf8');
    const seedRow = makeRow();
    const seedInput = document.createElement('input');
    seedInput.type = 'number';
    seedInput.min = '1';
    seedInput.value = String(this.settings.seed);
    Object.assign(seedInput.style, {
      width: '92px',
      padding: '4px 6px',
      borderRadius: '6px',
      border: '1px solid #475569',
      background: '#0f172a',
      color: '#f8fafc',
      fontFamily: 'monospace',
      fontSize: '11px',
    });
    seedRow.append(
      seedInput,
      makeBtn('Aplicar', '#1e3a5f', '#60a5fa', '#dbeafe', () => {
        const val = parseInt(seedInput.value, 10);
        if (!Number.isFinite(val) || val <= 0) return;
        const url = new URL(window.location.href);
        url.searchParams.set('seed', String(val));
        window.location.href = url.toString();
      })
    );
    worldSec.appendChild(seedRow);

    const seedActions = makeRow();
    seedActions.append(
      makeBtn('Nova Seed', '#14532d', '#4ade80', '#dcfce7', () => {
        const url = new URL(window.location.href);
        url.searchParams.set('seed', String(Math.floor(1000 + Math.random() * 8999)));
        window.location.href = url.toString();
      }),
      makeBtn('Copiar Link', '#1f2937', '#94a3b8', '#e5e7eb', (btn) => {
        const url = new URL(window.location.href);
        url.searchParams.set('seed', String(this.settings.seed));
        navigator.clipboard?.writeText?.(url.toString());
        const prev = btn.textContent;
        btn.textContent = 'Copiado!';
        setTimeout(() => { btn.textContent = prev; }, 1200);
      })
    );
    worldSec.appendChild(seedActions);

    const tpRow = makeRow('6px', '0px');
    tpRow.append(
      makeBtn('Spawn', '#1e293b', '#64748b', '#e2e8f0', () => {
        teleportTo(0, 0, { x: 0, z: -15 });
      }),
      makeBtn('Cabana', '#1e293b', '#64748b', '#e2e8f0', () => {
        const cx = Number.isFinite(this.props?.cabinSpot?.x) ? this.props.cabinSpot.x : 34;
        const cz = Number.isFinite(this.props?.cabinSpot?.z) ? this.props.cabinSpot.z : -34;
        const len = Math.hypot(cx, cz) || 1;
        teleportTo(cx - (cx / len) * 5.8, cz - (cz / len) * 5.8, { x: cx, z: cz });
      })
    );
    worldSec.appendChild(tpRow);

    this._modEquipLabelEl = null;
    this._modSwordBtns = null;
    this._modShieldBtns = null;

    // Secao: Preview de Animações reais do GLB
    const animSec = makeSection('Animações (GLB atual)', '#c084fc');
    animSec.style.gridColumn = '1 / -1';
    this._modAnimGrid = document.createElement('div');
    Object.assign(this._modAnimGrid.style, {
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 104px), 1fr))',
      gap: '5px',
    });
    animSec.appendChild(this._modAnimGrid);
    this._makeModBtn = makeBtn;
    this._rebuildAnimPreviewGrid();

    // Secao: Jogador
    const playerSec = makeSection('Jogador (Teste)', '#a3e635');
    makeSlider(playerSec, 'Velocidade', 0.5, 3.0, 0.1, 1.0, 'x', (v) => {
      this.settings.player.walkSpeed = baseWalk * v;
      this.settings.player.runSpeed = baseRun * v;
    });
    makeSlider(playerSec, 'Pulo', 0.5, 2.5, 0.1, 1.0, 'x', (v) => {
      this.settings.player.jumpSpeed = baseJump * v;
    });
  }

  _rebuildAnimPreviewGrid() {
    if (!this._modAnimGrid || !this._makeModBtn) return;
    this._modAnimGrid.innerHTML = '';
    const actions = this.player?.actions || {};
    const keys = Object.keys(actions);
    if (keys.length === 0) {
      const empty = document.createElement('div');
      empty.textContent = 'Carregando clipes do GLB...';
      empty.style.color = '#94a3b8';
      empty.style.fontSize = '11px';
      this._modAnimGrid.appendChild(empty);
      return;
    }
    for (const slot of keys) {
      const label = actions[slot]?.name || slot;
      const btn = this._makeModBtn(label, '#231b30', '#6d28d9', '#e9d5ff', () => {
        const ok = this.player.previewAnimation?.(slot);
        if (!ok) this._showEquipToast(`Clipe não encontrado: ${label}`);
      });
      btn.style.padding = '5px 4px';
      btn.style.fontSize = '10px';
      btn.title = `${slot} -> ${label}`;
      this._modAnimGrid.appendChild(btn);
    }
  }

  _updateModMenuStats() {
    if (!this._modMenuOpen || !this._modDummyStatsEl) return;
    const stats = this.landmark?.getDummyStats?.();
    if (!stats) return;
    this._modDummyStatsEl.textContent =
      'HP: ' + stats.hp + '/' + stats.maxHp +
      ' | Quebras: ' + stats.breaks +
      ' | Golpes: ' + stats.hits +
      ' | Dano: ' + stats.totalDamage +
      ' | DPS: ' + stats.dps;
  }

  _setupEquipToast() {
    this._equipToastTimer = 0;
    this._equipToastEl = document.createElement('div');
    Object.assign(this._equipToastEl.style, {
      position: 'fixed',
      bottom: '132px',
      left: '50%',
      transform: 'translateX(-50%)',
      padding: '6px 14px',
      borderRadius: '8px',
      background: 'rgba(12, 18, 14, 0.88)',
      border: '1px solid rgba(251, 191, 36, 0.55)',
      color: '#fef3c7',
      fontFamily: 'monospace',
      fontSize: '12px',
      fontWeight: 'bold',
      letterSpacing: '0.4px',
      pointerEvents: 'none',
      userSelect: 'none',
      opacity: '0',
      transition: 'opacity 0.2s ease',
      zIndex: '25',
    });
    document.body.appendChild(this._equipToastEl);
  }

  _showEquipToast(text, duration = 2.1) {
    if (!this._equipToastEl) return;
    this._equipToastEl.textContent = text;
    this._equipToastEl.style.opacity = '1';
    this._equipToastTimer = duration;
  }

  _syncModEquipUi() {
    const tiers = this.player?.equippedTiers || {};
    const highlight = (btnMap, activeTier, accentBorder, accentBg) => {
      if (!btnMap) return;
      for (const [tier, btn] of Object.entries(btnMap)) {
        const on = tier === activeTier;
        btn.style.background = on ? accentBg : '#1e293b';
        btn.style.borderColor = on ? accentBorder : '#475569';
        btn.style.color = on ? '#f8fafc' : '#cbd5e1';
      }
    };
    highlight(this._modSwordBtns, tiers.right, '#4ade80', '#166534');
    highlight(this._modShieldBtns, tiers.left, '#38bdf8', '#075985');

    if (this._modEquipLabelEl) {
      const sName = tiers.right ? WEAPON_DEFS[tiers.right]?.name : 'Nenhuma';
      const shName = tiers.left ? SHIELD_DEFS[tiers.left]?.name : 'Nenhum';
      this._modEquipLabelEl.textContent = `Espada: ${sName} | Escudo: ${shName}`;
    }
    if (this._modDamageSlider && this.settings?.combat) {
      const dmg = this.settings.combat.damage;
      this._modDamageSlider.value = String(dmg);
      if (this._modDamageSlider._valEl) {
        this._modDamageSlider._valEl.textContent = String(Math.round(dmg)) + (this._modDamageSlider._unit || '');
      }
    }
  }

  _updateEquipmentInput(dt) {
    if (this._equipToastTimer > 0) {
      this._equipToastTimer -= dt;
      if (this._equipToastTimer <= 0 && this._equipToastEl) {
        this._equipToastEl.style.opacity = '0';
      }
    }
    if (this.input.consumeCycleRight()) {
      this.player.cycleWeaponTier('right').then((def) => {
        if (!def) return;
        this.audio?.equip?.();
        this._showEquipToast(`[Q] ${def.name} (${def.damage} dano)`);
      });
    }
    if (this.input.consumeCycleLeft()) {
      this.player.cycleWeaponTier('left').then((def) => {
        if (!def) return;
        this.audio?.equip?.();
        this._showEquipToast(`[E] ${def.name}`);
      });
    }
  }

  _updateModMenu() {
    // Abrir/Fechar MODMENU com Shift + G
    if (this.input.consumeModMenuToggle()) {
      this._modMenuOpen = !this._modMenuOpen;
      this._modMenuEl.style.display = this._modMenuOpen ? 'flex' : 'none';
      if (this._modMenuOpen && document.pointerLockElement) {
        this._ignoreNextUnlockPause = true;
        document.exitPointerLock();
      }
      if (this._modMenuOpen) {
        this._rebuildAnimPreviewGrid();
        this._applyModMenuLayout?.(true);
      }
    }
  }

  _findCameraHintElement() {
    const candidates = document.querySelectorAll('div, span, p');
    for (const el of candidates) {
      if (el.children.length === 0 && el.textContent.trim().startsWith('Clique na tela')) {
        return el;
      }
    }
    return null;
  }

  _setupNightLantern() {
    this._playerLantern = new THREE.PointLight(0xffb464, 0, 15, 2.0);
    this._playerLantern.position.set(0, 1.45, 0.25);
    this.player.group.add(this._playerLantern);
  }

  _setupCompassHud() {
    this._compassEl = document.createElement('div');
    Object.assign(this._compassEl.style, {
      position: 'fixed',
      top: '14px',
      left: '50%',
      transform: 'translateX(-50%)',
      padding: '4px 14px',
      borderRadius: '999px',
      background: 'rgba(13, 21, 18, 0.72)',
      color: '#e2e8f0',
      fontFamily: 'monospace',
      fontSize: '12px',
      fontWeight: 'bold',
      letterSpacing: '2px',
      border: '1px solid rgba(148, 163, 184, 0.3)',
      backdropFilter: 'blur(4px)',
      pointerEvents: 'none',
      userSelect: 'none',
      zIndex: '20',
      minWidth: '170px',
      textAlign: 'center',
    });
    this._compassEl.textContent = 'N';
    document.body.appendChild(this._compassEl);
  }

  _updateCompassHud() {
    if (!this._compassEl) return;
    const deg = (((-this.playerCamera.yaw * 180) / Math.PI) % 360 + 360) % 360;
    const dirs = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
    const cardinal = dirs[Math.round(deg / 45) % 8];
    this._compassEl.textContent = `${cardinal} ·${Math.round(deg)}°`;
  }

  _getFireAudioState() {
    const px = this.player.position.x;
    const pz = this.player.position.z;
    let bestX = 0;
    let bestZ = -15;
    let minDist = Math.hypot(px - bestX, pz - bestZ); // Fogueira do spawn
    if (this.worldObjectives?.pois) {
      for (const p of this.worldObjectives.pois) {
        if (!p.lit) continue;
        const d = Math.hypot(px - p.pos.x, pz - p.pos.z);
        if (d < minDist) {
          minDist = d;
          bestX = p.pos.x;
          bestZ = p.pos.z;
        }
      }
    }
    const proximity = Math.pow(THREE.MathUtils.clamp(1 - minDist / 24, 0, 1), 0.85);
    let pan = 0;
    if (minDist > 0.2 && this.camera) {
      const dx = (bestX - px) / minDist;
      const dz = (bestZ - pz) / minDist;
      const yaw = this.camera.rotation.y || 0;
      // Vetor "direita" da câmera no plano XZ
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      pan = THREE.MathUtils.clamp(dx * rx + dz * rz, -1, 1);
    }
    return { proximity, pan };
  }

  _getWaterAudioState() {
    const px = this.player.position.x;
    const pz = this.player.position.z;
    const distFromCenter = Math.hypot(px, pz);
    const shoreRadius = 236;
    const distToShore = Math.max(0, shoreRadius - distFromCenter);
    const proximity = THREE.MathUtils.clamp(1 - distToShore / 58, 0, 1);
    let pan = 0;
    if (distFromCenter > 1 && this.camera) {
      const dx = px / distFromCenter;
      const dz = pz / distFromCenter;
      const yaw = this.camera.rotation.y || 0;
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      pan = THREE.MathUtils.clamp(dx * rx + dz * rz, -1, 1);
    }
    return { proximity, pan };
  }

  _getSurfaceType(x, y, z, ground) {
    // Água rasa na borda da ilha
    if (Math.hypot(x, z) > 232 || y < -1.5) return 'water';
    // Superfície elevada: diferencia pedra de madeira (cabana/escada/estruturas)
    if (y > ground + 0.08) {
      return this.props?.isOnRockSurface?.(x, y, z) ? 'stone' : 'wood';
    }
    const slopeY = this.terrain.getNormal(x, z).y;
    // Neve nas partes altas (exceto paredões íngremes de rocha)
    const snowHeight = this.settings.terrain?.snowHeight ?? 37;
    if (y >= snowHeight - 4 && slopeY >= 0.65) return 'snow';
    // Pedra em encostas íngremes ou montanhas
    if (y > 24 || slopeY < 0.82) return 'stone';
    // Trilha de terra
    if (this.terrain.getTrailFactor && this.terrain.getTrailFactor(x, z) > 0.35) return 'dirt';
    return 'grass';
  }

  _updateCycle(dt = 0.016) {
    // Transição suave (lerp) quando o jogador clica em Dia / Tarde / Noite no MODMENU
    if (typeof this._targetSkyTime === 'number') {
      const diff = Math.atan2(
        Math.sin(this._targetSkyTime - this.sky.time),
        Math.cos(this._targetSkyTime - this.sky.time)
      );
      if (Math.abs(diff) < 0.01) {
        this.sky.time = this._targetSkyTime;
        this._targetSkyTime = null;
      } else {
        this.sky.time = (this.sky.time + diff * (1 - Math.exp(-5.0 * dt)) + Math.PI * 2) % (Math.PI * 2);
      }
    }

    // Aplica a velocidade configurada no MODMENU
    const baseSpeed = this.settings.sky.time?.speed ?? 0.05;
    const effectiveSpeed = this._cycleEnabled ? baseSpeed * this._cycleSpeedMultiplier : 0;
    this.sky.setSpeed(effectiveSpeed);

    // Áudio: muda para modo noturno quando sol se põe
    const sunY = this.sky.currentSunDir?.y ?? Math.sin(this.sky.time);
    this.audio.setNightMode(sunY < -0.06);
  }

  _syncLightingAndFog() {
    const nightFactor = this.sky._nightFactor ?? 0;
    const goldenFactor = this.sky._goldenFactor ?? 0;
    const storm = this._windVisual ?? 0;

    this.sunDir.copy(this.sky.currentSunDir);

    // Alterna suavemente entre luz quente do sol e luar frio à noite (sem salto de sombra)
    if (this.sunLight) {
      if (this.sky.currentSunIntensity > 0.015) {
        this._shadowLightDir.copy(this.sky.currentSunDir);
        this.sunLight.color.copy(this.sky.currentSunColor);
        this.sunLight.intensity = this.sky.currentSunIntensity;
      } else {
        const moonY = this.sky.currentMoonDir.y;
        const moonArc = THREE.MathUtils.smoothstep(moonY, 0.04, 0.24) * (1.0 - storm * 0.65);
        this._shadowLightDir.copy(this.sky.currentMoonDir);
        this.sunLight.color.copy(this._moonLightColor);
        this.sunLight.intensity = moonArc * 0.34;
      }
    }

    // HemisphereLight céu/chão acompanhando cada fase do ciclo
    if (this.hemiLight) {
      this.hemiLight.color.copy(this.sky.currentHemiSkyColor);
      this.hemiLight.groundColor.copy(this.sky.currentHemiGroundColor);
      this.hemiLight.intensity =
        THREE.MathUtils.lerp(0.88, 0.32, nightFactor) * (1.0 - goldenFactor * 0.08);
    }

    // Reflexo ambiente PBR acompanha dia/noite
    if ('environmentIntensity' in this.scene) {
      this.scene.environmentIntensity = THREE.MathUtils.lerp(0.46, 0.09, nightFactor);
    }

    // Neblina atmosférica azul-esverdeada alinhada ao horizonte para dar profundidade às montanhas
    if (this.scene.fog) {
      this.scene.fog.color.copy(this.sky.currentFogColor);
      this.scene.background.copy(this.sky.currentFogColor);
      const dayFog = THREE.MathUtils.lerp(0.0033, 0.0039, goldenFactor);
      const baseDensity = THREE.MathUtils.lerp(dayFog, 0.0041, nightFactor);
      this.scene.fog.density = THREE.MathUtils.lerp(
        baseDensity,
        this.settings.windBoundary.maxFogDensity,
        storm
      );
    }

    // Exposição sutilmente mais quente/aberta na golden hour e contida à noite
    if (this.renderer) {
      const dayExp = THREE.MathUtils.lerp(1.02, 1.07, goldenFactor);
      this.renderer.toneMappingExposure = THREE.MathUtils.lerp(dayExp, 0.98, nightFactor);
    }

    // Lanterna do personagem equilibrada (não estoura o chão)
    if (this._playerLantern) {
      const lanternVis = THREE.MathUtils.smoothstep(nightFactor, 0.16, 0.85);
      const flicker = Math.sin(this.elapsed * 7.2) * 0.12 + Math.sin(this.elapsed * 12.6) * 0.06;
      this._playerLantern.intensity = lanternVis * (2.35 + flicker);
    }
  }

  _updateFeedback(dt) {
    const p = this.player;
    const { x, y, z } = p.position;
    const ground = this.terrain.getHeight(x, z);
    const surface = this._getSurfaceType(x, y, z, ground);
    const stone = surface === 'stone' || surface === 'wood';
    const speed = Math.hypot(p.velocity.x, p.velocity.z);
    const side = Math.sign(Math.sin(p.walkCycle));

    if (p.grounded && !this._wasGrounded) {
      this.audio.step(surface, 1.5);
      this.dust.emit(p.position, stone, 10, 2.2);
    } else if (p.grounded && speed > 0.8 && side !== this._lastStep) {
      this.audio.step(surface);
      if (speed > this.settings.player.walkSpeed * 1.2) this.dust.emit(p.position, stone, 3, 0.9);
    }
    this._lastStep = side;
    this._wasGrounded = p.grounded;

    const fireAudio = this._getFireAudioState();
    const waterAudio = this._getWaterAudioState();
    const altitude = THREE.MathUtils.clamp((y - 6) / 36, 0, 1);

    this.dust.update(dt);
    this.audio.update(dt, this.elapsed, p.windStrength, fireAudio.proximity, {
      firePan: fireAudio.pan,
      waterProximity: waterAudio.proximity,
      waterPan: waterAudio.pan,
      altitude,
    });
    this.ocean.update(this.elapsed, this.sky.currentSunDir, this.sky._nightFactor ?? 0);
    this.landmark.update(this.elapsed, dt, this.camera);
    this.props.update(this.elapsed, dt, this.sky.currentSunDir?.y ?? Math.sin(this.sky.time));
  }

  _updateSunFollow() {
    const p = this.player.position;
    this.sunLight.target.position.set(p.x, p.y, p.z);
    this.sunLight.position.copy(this.sunLight.target.position).addScaledVector(this._shadowLightDir, 95);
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
    this._updateEquipmentInput(dt);
    this._updateCycle(dt);
    if (this._cameraHintEl) {
      this._cameraHintEl.style.opacity =
        document.pointerLockElement || this.isPaused || this._modMenuOpen ? '0' : '1';
    }

    this.player.update(dt, this.input, this.playerCamera.yaw, this.props);
    this.landmark.resolve(this.player.position, this.settings.player.radius);
    const maxSafeR = (this.settings.windBoundary?.maxRadius ?? 214) + 12;
    if (
      this._spawnPosition &&
      (!Number.isFinite(this.player.position.y) ||
        this.player.position.y < -12 ||
        Math.hypot(this.player.position.x, this.player.position.z) > maxSafeR)
    ) {
      this.respawnPlayer();
      this.player.windStrength = 0;
      this._showPickupToast?.('Você foi levado de volta ao ponto inicial.');
    }
    this.player.group.position.copy(this.player.position);
    if (this.player.consumeAttackStart?.()) {
      this.audio?.swordSwing?.();
    }
    const atkHit = this.player.consumeAttackHit?.();
    if (atkHit) {
      const res = this.landmark.hitDummy(
        atkHit.origin,
        atkHit.forwardX,
        atkHit.forwardZ,
        atkHit.range,
        atkHit.arcDeg,
        atkHit.damage
      );
      if (res?.hit) {
        this.audio?.woodHit?.(res.broken ? 1.35 : 1.0);
        if (res.broken) this.audio?.dummyBreak?.();
        this.dust?.emit?.(res.pos, false, res.broken ? 14 : 6, 1.5);
      }
    }
    this._updateModMenuStats();
    this._updateFeedback(dt);
    this.playerCamera.update(dt, this.player, this.input, this.terrain, this.props);
    this._updateCameraHud();
    this._updateWindEffects(dt);
    this.sky.update(dt, this.player.position);
    this._syncLightingAndFog();
    this._updateSunFollow();

    this.grass.update(this.elapsed, this.player.position, {
      playerVelocity: this.player.velocity,
      stormIntensity: this._windVisual,
      sunDir: this.sky.currentSunDir,
      sunColor: this.sky.currentSunColor,
      sunIntensity: this.sky.currentSunIntensity,
      hemiSkyColor: this.sky.currentHemiSkyColor,
      hemiGroundColor: this.sky.currentHemiGroundColor,
      hemiIntensity: this.hemiLight?.intensity ?? 0.88,
      goldenFactor: this.sky._goldenFactor ?? 0,
      nightFactor: this.sky._nightFactor ?? 0,
      fogColor: this.scene.fog.color,
      fogDensity: this.scene.fog.density,
      lantern: this._playerLantern,
    });
    this.pollen.update(this.elapsed, this.player.position, dt, this._windVisual, this.sky._nightFactor ?? 0);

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
    this._updateFps();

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