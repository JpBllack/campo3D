import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const damp = (k, dt) => 1 - Math.exp(-k * dt);
const MODEL_URL = './assets/models/finalmodeltravaler.glb';
const TARGET_HEIGHT = 1.72;

export const WEAPON_TIERS = ['wood', 'iron', 'steel', 'legend'];

export const WEAPON_DEFS = {
  wood: { tier: 'wood', name: 'Espada de Madeira', damage: 15, file: './assets/weapons/sword_wood.glb' },
  iron: { tier: 'iron', name: 'Espada de Ferro', damage: 25, file: './assets/weapons/sword_iron.glb' },
  steel: { tier: 'steel', name: 'Espada de Aço', damage: 38, file: './assets/weapons/sword.glb' },
  legend: { tier: 'legend', name: 'Espada Lendária', damage: 55, file: './assets/weapons/sword_legend.glb' },
};

export const SHIELD_DEFS = {
  wood: { tier: 'wood', name: 'Escudo de Madeira', file: './assets/weapons/shield_wood.glb' },
  iron: { tier: 'iron', name: 'Escudo de Ferro', file: './assets/weapons/shield_iron.glb' },
  steel: { tier: 'steel', name: 'Escudo de Aço', file: './assets/weapons/shield_steel.glb' },
  legend: { tier: 'legend', name: 'Escudo Lendário', file: './assets/weapons/shield_legend.glb' },
};

const normalizeClipKey = (name) => {
  const tail = String(name || '').split(/[|/]/).pop().replace(/\.\d+$/, '');
  return tail.toLowerCase().replace(/[^a-z0-9]/g, '');
};

const findClip = (entries, candidates, exclude = []) => {
  for (const cand of candidates) {
    const key = normalizeClipKey(cand);
    const exact = entries.find((e) => e.key === key && e.clip.duration > 0.05);
    if (exact) return exact;
  }
  const exKeys = exclude.map(normalizeClipKey);
  for (const cand of candidates) {
    const key = normalizeClipKey(cand);
    const partial = entries.find(
      (e) =>
        e.clip.duration > 0.05 &&
        e.key.includes(key) &&
        !exKeys.some((ex) => e.key.includes(ex))
    );
    if (partial) return partial;
  }
  return null;
};

const CLIP_DEFS = {
  idle: [['Idle', 'IdleAlt', 'Idle2', 'Idle3', 'Idle4', 'Idle5', 'Breath', 'Stand'], ['jump', 'fall', 'combat']],
  walk: [['Walk', 'Walking', 'Stride', 'Andar'], ['strafe', 'left', 'right', 'jump', 'crouch', 'cover']],
  run: [['Run', 'StandardRun', 'Jog'], ['fast', 'stop', 'jump', 'strafe', 'roll', 'combat']],
  runFast: [['RunFast', 'Running', 'Sprint'], ['stop', 'jump']],
  runStop: [['RunStop', 'RunToStop'], []],

  strafeWalkLeft: [['StrafeWalkLeft', 'LeftStrafeWalking'], []],
  strafeWalkRight: [['StrafeWalkRight', 'RightStrafeWalking'], []],
  strafeLeft: [['StrafeLeft', 'LeftStrafe'], ['walk']],
  strafeRight: [['StrafeRight', 'RightStrafe'], ['walk']],

  turnLeft: [['TurnLeft', 'LeftTurn'], ['90']],
  turnLeft90: [['TurnLeft90', 'LeftTurn90'], []],
  turnRight: [['TurnRight', 'RightTurn'], ['90']],
  turnRight90: [['TurnRight90', 'RightTurn90'], []],

  jump: [['Jump'], ['idle', 'run', 'up', 'roll']],
  jumpIdle: [['JumpIdle', 'JumpParado'], []],
  jumpUp: [['JumpUp', 'JumpingUp'], []],
  jumpRun: [['JumpRun', 'JumpCorrendo'], []],
  fall: [['Fall', 'FallingIdle', 'Falling'], ['roll']],
  land: [['Land', 'HardLanding', 'Landing'], []],
  roll: [['Roll', 'FallingToRoll'], []],

  crouchSneakLeft: [['CrouchSneakLeft', 'CrouchedSneakingLeft'], []],
  crouchSneakRight: [['CrouchSneakRight', 'CrouchedSneakingRight'], []],
  coverSneakLeft: [['CoverSneakLeft', 'LeftCoverSneak'], []],
  coverSneakRight: [['CoverSneakRight', 'RightCoverSneak'], []],
  standToCover: [['StandToCover'], ['2']],
  standToCover2: [['StandToCover2'], []],
  coverToStand: [['CoverToStand'], ['2']],
  coverToStand2: [['CoverToStand2'], []],
};

function showErrorToast(message) {
  if (typeof document === 'undefined' || !document.body) return;
  let el = document.getElementById('player-error-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'player-error-toast';
    Object.assign(el.style, {
      position: 'fixed',
      top: '12px',
      left: '12px',
      zIndex: '9999',
      maxWidth: '420px',
      padding: '10px 12px',
      borderRadius: '8px',
      background: 'rgba(38, 14, 16, 0.92)',
      color: '#ffdce0',
      border: '1px solid rgba(255, 110, 110, 0.45)',
      fontFamily: 'Consolas, Menlo, monospace',
      fontSize: '12px',
      lineHeight: '1.4',
    });
    document.body.appendChild(el);
  }
  el.textContent = message;
}

// Viajante principal carregado de assets/models/finalmodeltravaler.glb
export class Player {
  constructor(scene, terrain, settings) {
    this.terrain = terrain;
    this.settings = settings;
    this.position = new THREE.Vector3(0, terrain.getHeight(0, 0), 0);
    this.velocity = new THREE.Vector3();
    this.grounded = true;
    this.yaw = Math.PI;
    this.phase = 0;
    this.time = 0;
    this.windStrength = 0;
    this.stepped = false;
    this.equippedTiers = { right: null, left: null };
    this.onEquipChange = null;

    this.model = null;
    this.mixer = null;
    this.actions = {};
    this._idleVariants = [];
    this._activeAction = null;
    this._activeName = null;
    this._targetTimeScale = 1;

    this._oneShotKind = null;
    this._oneShotLeft = 0;
    this._oneShotElapsed = 0;

    this._wasRunning = false;
    this._movingIntent = false;
    this._isJumping = false;
    this._jumpWindup = 0;
    this._airTime = 0;
    this._minFallVelY = 0;
    this._idleTimer = 0;
    this._nextIdleDelay = 9 + Math.random() * 5;
    this._coyoteTimer = 0;
    this._jumpBufferTimer = 0;
    this._dodgeTimer = 0;
    this._dodgeDuration = 0.44;
    this._dodgeCooldown = 0;
    this._dodgeDirX = 0;
    this._dodgeDirZ = 0;
    this._dodgeSpeed = 0;

    // Estado de movimento procedural (lean, squash/stretch e mola secundaria)
    this._prevVel = new THREE.Vector3();
    this._prevYaw = this.yaw;
    this._yawRate = 0;
    this._leanRoll = 0;
    this._leanPitch = 0;
    this._squash = 0;
    this._squashVel = 0;
    this._headSpringPitch = 0;
    this._headSpringPitchVel = 0;
    this._headSpringRoll = 0;
    this._headSpringRollVel = 0;
    this._spineTwist = 0;

    this._hips = null;
    this._spine = null;
    this._head = null;
    this._spineSavedQuat = new THREE.Quaternion();
    this._spineSavedValid = false;
    this._headSavedQuat = new THREE.Quaternion();
    this._headSavedValid = false;

    const makeLegState = () => ({
      upLeg: null,
      leg: null,
      foot: null,
      toe: null,
      thighLen: 0,
      shinLen: 0,
      soleOffset: 0.08,
      groundThreshold: 0.08,
      savedUpLeg: new THREE.Quaternion(),
      savedLeg: new THREE.Quaternion(),
      savedFoot: new THREE.Quaternion(),
      savedValid: false,
      locked: false,
      lockWeight: 0,
      lockWorldPos: new THREE.Vector3(),
    });
    this._legStates = { left: makeLegState(), right: makeLegState() };
    this._extraMotionBones = [];
    this._clipMetrics = {};
    this._strideScale = 1;
    this._targetStrideScale = 1;
    this._lastCadence = 1;
    this._ikV1 = new THREE.Vector3();
    this._ikV2 = new THREE.Vector3();
    this._ikAxis = new THREE.Vector3();
    this._ikQuat1 = new THREE.Quaternion();
    this._ikBoneQ = new THREE.Quaternion();
    this._ikParentQ = new THREE.Quaternion();
    this._ikQuat2 = new THREE.Quaternion();
    this._ikFootQ = new THREE.Quaternion();
    this._ikV3 = new THREE.Vector3();
    this._ikV4 = new THREE.Vector3();
    this._ikV5 = new THREE.Vector3();
    this._ikV6 = new THREE.Vector3();
    this._ikTarget = new THREE.Vector3();
    this._ikTmpAt = new THREE.Vector3();
    this._footLockEnabled = false;
    this._pelvisOffsetY = 0;
    this._lastLockPlayerX = this.position.x;
    this._lastLockPlayerZ = this.position.z;

    this._hipsAnchor = new THREE.Vector3();
    this._baseModelPos = new THREE.Vector3();
    this._tmpVec = new THREE.Vector3();
    this._tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._tmpQuatDelta = new THREE.Quaternion();
    this._tmpQuatGroup = new THREE.Quaternion();
    this._tmpQuatGroupInv = new THREE.Quaternion();
    this._tmpQuatBoneWorld = new THREE.Quaternion();
    this._tmpQuatParentWorld = new THREE.Quaternion();

    const oldDiag = typeof document !== 'undefined' ? document.getElementById('player-diag') : null;
    if (oldDiag) oldDiag.remove();

    this._build(scene);
  }

  _build(scene) {
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;
    scene.add(this.group);

    const loader = new GLTFLoader();
    loader.load(
      MODEL_URL,
      (gltf) => {
        const model = gltf.scene;
        const bones = [];
        let skinnedCount = 0;

        model.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            obj.frustumCulled = false;
            if (obj.isSkinnedMesh) skinnedCount++;
          }
          if (obj.isBone) {
            bones.push(obj);
            const rawLower = String(obj.name || '').toLowerCase();
            if (rawLower.includes('scalecompensation')) return;
            const bKey = normalizeClipKey(obj.name);
            const L = this._legStates.left;
            const R = this._legStates.right;
            if (!this._hips && bKey.endsWith('hips')) {
              this._hips = obj;
            } else if (!this._spine && (bKey.endsWith('spine1') || bKey.endsWith('spine2') || bKey.endsWith('spine'))) {
              this._spine = obj;
            } else if (!this._head && bKey.endsWith('head')) {
              this._head = obj;
            } else if (!L.upLeg && (bKey.endsWith('leftupleg') || bKey.endsWith('leftthigh') || bKey.endsWith('thighl') || bKey.endsWith('upperlegl'))) {
              L.upLeg = obj;
            } else if (!R.upLeg && (bKey.endsWith('rightupleg') || bKey.endsWith('rightthigh') || bKey.endsWith('thighr') || bKey.endsWith('upperlegr'))) {
              R.upLeg = obj;
            } else if (!L.leg && (bKey.endsWith('leftleg') || bKey.endsWith('leftshin') || bKey.endsWith('leftcalf') || bKey.endsWith('legl') || bKey.endsWith('shinl') || bKey.endsWith('calfl'))) {
              L.leg = obj;
            } else if (!R.leg && (bKey.endsWith('rightleg') || bKey.endsWith('rightshin') || bKey.endsWith('rightcalf') || bKey.endsWith('legr') || bKey.endsWith('shinr') || bKey.endsWith('calfr'))) {
              R.leg = obj;
            } else if (!L.foot && (bKey.endsWith('leftfoot') || bKey.endsWith('footl'))) {
              L.foot = obj;
            } else if (!R.foot && (bKey.endsWith('rightfoot') || bKey.endsWith('footr'))) {
              R.foot = obj;
            } else if (!L.toe && (bKey.endsWith('lefttoebase') || bKey.endsWith('lefttoe') || bKey.endsWith('toebasel') || bKey.endsWith('toel'))) {
              L.toe = obj;
            } else if (!R.toe && (bKey.endsWith('righttoebase') || bKey.endsWith('righttoe') || bKey.endsWith('toebaser') || bKey.endsWith('toer'))) {
              R.toe = obj;
            }
            if (/(scarf|cape|hood|bag|pack|cloth|cachecol|capuz|mochila)/.test(rawLower)) {
              this._extraMotionBones.push(obj.name);
            }
          }
        });

        model.updateMatrixWorld(true);
        const rawBox = new THREE.Box3().setFromObject(model);
        const rawSize = rawBox.isEmpty() ? new THREE.Vector3(1, 1, 1) : rawBox.getSize(new THREE.Vector3());
        const scale = Number.isFinite(rawSize.y) && rawSize.y > 0.0001 ? TARGET_HEIGHT / rawSize.y : 1;
        model.scale.setScalar(scale);

        model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(model);
        if (!box.isEmpty()) {
          const center = box.getCenter(new THREE.Vector3());
          model.position.x -= center.x;
          model.position.z -= center.z;
          model.position.y -= box.min.y;
        }

        this.model = model;
        this._baseModelPos.copy(model.position);
        this.body.add(model);

        if (this._hips) {
          this.group.updateMatrixWorld(true);
          this._hips.getWorldPosition(this._tmpVec);
          this.body.worldToLocal(this._tmpVec);
          this._hipsAnchor.copy(this._tmpVec);
        }

        const clips = gltf.animations || [];
        this._setupAnimations(model, clips);

        console.info('[Player] finalmodeltravaler.glb carregado:', {
          rawSize: rawSize.toArray().map((n) => Number(n.toFixed(4))),
          scale: Number(scale.toFixed(4)),
          skinnedCount,
          boneCount: bones.length,
          hips: this._hips?.name || null,
          spine: this._spine?.name || null,
          head: this._head?.name || null,
          clipsTotal: clips.length,
          clipsRaw: clips.map((c) => `${c.name} (${c.duration.toFixed(2)}s)`),
          mapped: Object.keys(this.actions),
          idleVariants: this._idleVariants,
          legs: {
            left: [this._legStates.left.upLeg?.name || null, this._legStates.left.leg?.name || null, this._legStates.left.foot?.name || null],
            right: [this._legStates.right.upLeg?.name || null, this._legStates.right.leg?.name || null, this._legStates.right.foot?.name || null],
          },
          extraMotionBones: this._extraMotionBones,
          clipMetrics: this._clipMetrics,
        });

        if (clips.length === 0) {
          showErrorToast('finalmodeltravaler.glb carregou sem clipes de animacao. Confira a opcao Animation na exportacao do Blender.');
        }
      },
      undefined,
      (err) => {
        showErrorToast(`Erro ao carregar ${MODEL_URL}: ${err?.message || err}`);
        console.error('[Player] Falha ao carregar finalmodeltravaler.glb:', err);
      }
    );
  }

  _setupAnimations(model, clips) {
    if (!clips || clips.length === 0) return;

    this.mixer = new THREE.AnimationMixer(model);
    this.mixer.addEventListener('finished', (e) => {
      if (e.action === this._activeAction && this._oneShotKind) {
        this._clearOneShot();
      }
    });

    const entries = clips.map((clip) => ({
      name: clip.name,
      key: normalizeClipKey(clip.name),
      clip,
      action: this.mixer.clipAction(clip),
    }));

    this.actions = {};
    for (const [slot, [candidates, exclude]] of Object.entries(CLIP_DEFS)) {
      const match = findClip(entries, candidates, exclude);
      if (match) {
        this.actions[slot] = { clip: match.clip, action: match.action, name: match.name };
      }
    }

    // Coleta variacoes de idle extras (Idle2, Idle3, Idle4, Idle5, IdleAlt...)
    this._idleVariants = [];
    const mainIdleClip = this.actions.idle?.clip || null;
    for (const e of entries) {
      if (e.clip.duration < 0.5) continue;
      if (!/^idle(alt|[0-9]+)?$/.test(e.key)) continue;
      if (e.clip === mainIdleClip) continue;
      const key = `idleVar_${e.key}`;
      this.actions[key] = { clip: e.clip, action: e.action, name: e.name };
      this._idleVariants.push(key);
    }

    if (!this.actions.idle && entries.length > 0) {
      const fallback = entries.find((e) => !e.key.includes('stillpose')) || entries[0];
      this.actions.idle = { clip: fallback.clip, action: fallback.action, name: fallback.name };
    }

    this._calibrateLocomotionMetrics();

    if (this.actions.idle) {
      this._playAction('idle', { fade: 0.0, loop: true, timeScale: 1, force: true });
    }
  }

  _clearOneShot() {
    this._oneShotKind = null;
    this._oneShotLeft = 0;
    this._oneShotElapsed = 0;
  }

  _playAction(name, { fade = 0.18, loop = true, timeScale = 1, force = false } = {}) {
    const entry = this.actions[name];
    if (!entry) return false;
    const next = entry.action;
    this._targetTimeScale = timeScale;

    if (next === this._activeAction && !force) {
      return true;
    }

    if (this._activeAction && this._activeAction !== next) {
      this._activeAction.fadeOut(fade);
    }

    next.reset();
    next.enabled = true;
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.timeScale = timeScale;
    next.setEffectiveWeight(1);
    next.fadeIn(fade).play();

    this._activeAction = next;
    this._activeName = name;
    return true;
  }

  _playOneShot(kind, name, { fade = 0.12, timeScale = 1 } = {}) {
    const entry = this.actions[name];
    if (!entry) return false;
    this._oneShotKind = kind;
    this._oneShotElapsed = 0;
    this._oneShotLeft = entry.clip.duration / Math.max(timeScale, 0.25) + 0.04;
    return this._playAction(name, { fade, loop: false, timeScale, force: true });
  }

  _lockHipsHorizontal() {
    if (!this.model || !this._hips) return;
    this.model.position.x = this._baseModelPos.x;
    this.model.position.z = this._baseModelPos.z;
    this.group.updateMatrixWorld(true);
    this._hips.getWorldPosition(this._tmpVec);
    this.body.worldToLocal(this._tmpVec);
    this.model.position.x = this._baseModelPos.x - (this._tmpVec.x - this._hipsAnchor.x);
    this.model.position.z = this._baseModelPos.z - (this._tmpVec.z - this._hipsAnchor.z);
  }

  _calibrateLocomotionMetrics() {
    if (!this.mixer || !this.model) return;
    const savedGroupPos = this.group.position.clone();
    const savedGroupRotY = this.group.rotation.y;
    const savedBodyPos = this.body.position.clone();
    const savedBodyRotX = this.body.rotation.x;
    const savedBodyRotZ = this.body.rotation.z;
    const savedBodyScale = this.body.scale.clone();
    const savedModelPos = this.model.position.clone();

    this._clipMetrics = {};
    try {
      this.group.position.set(0, 0, 0);
      this.group.rotation.y = 0;
      this.body.position.set(0, 0, 0);
      this.body.rotation.set(0, 0, 0);
      this.body.scale.set(1, 1, 1);
      this.model.position.copy(this._baseModelPos);

      if (this.actions.idle) {
        this.mixer.stopAllAction();
        const ia = this.actions.idle.action;
        ia.reset();
        ia.enabled = true;
        ia.setEffectiveWeight(1);
        ia.setEffectiveTimeScale(1);
        ia.play();
        this.mixer.setTime(0);
      }
      this.group.updateMatrixWorld(true);

      for (const ls of [this._legStates.left, this._legStates.right]) {
        if (ls.upLeg && ls.leg && ls.foot) {
          const pH = ls.upLeg.getWorldPosition(this._tmpVec).clone();
          const pK = ls.leg.getWorldPosition(this._ikV1).clone();
          const pF = ls.foot.getWorldPosition(this._ikV2).clone();
          ls.thighLen = pH.distanceTo(pK);
          ls.shinLen = pK.distanceTo(pF);
          ls.soleOffset = THREE.MathUtils.clamp(pF.y, 0.04, 0.22);
        }
      }

      for (const slot of ['walk', 'run', 'runFast', 'roll']) {
        if (this.actions[slot]) {
          this._clipMetrics[slot] = this._measureClipMotion(slot);
        }
      }
    } finally {
      this.mixer.stopAllAction();
      this.mixer.setTime(0);
      this.group.position.copy(savedGroupPos);
      this.group.rotation.y = savedGroupRotY;
      this.body.position.copy(savedBodyPos);
      this.body.rotation.x = savedBodyRotX;
      this.body.rotation.z = savedBodyRotZ;
      this.body.scale.copy(savedBodyScale);
      this.model.position.copy(savedModelPos);
      this.group.updateMatrixWorld(true);
    }
  }

  _measureClipMotion(slot) {
    const entry = this.actions[slot];
    const fallbacks = { walk: 2.2, run: 4.8, runFast: 6.5, roll: 5.5 };
    const boundsMap = { walk: [1.0, 5.5], run: [2.2, 10.5], runFast: [3.0, 13.0], roll: [2.0, 12.0] };
    const fallback = fallbacks[slot] || 4.0;
    const bounds = boundsMap[slot] || [1.0, 12.0];
    const dur = Math.max(entry.clip.duration, 0.05);
    const lFoot = this._legStates.left.foot;
    const rFoot = this._legStates.right.foot;
    const lToe = this._legStates.left.toe;
    const rToe = this._legStates.right.toe;
    if (!lFoot || !rFoot) {
      return { naturalSpeed: fallback, hasRootMotion: false, duration: dur, rootDist: 0, measured: false };
    }

    this.mixer.stopAllAction();
    const act = entry.action;
    act.reset();
    act.enabled = true;
    act.setEffectiveWeight(1);
    act.setEffectiveTimeScale(1);
    act.setLoop(THREE.LoopRepeat, Infinity);
    act.play();

    const N = 28;
    const samples = [];
    for (let i = 0; i <= N; i++) {
      const t = i === N ? Math.max(0, dur - 0.0005) : (i / N) * dur;
      this.mixer.setTime(t);
      this.group.updateMatrixWorld(true);
      let hx = 0;
      let hz = 0;
      if (this._hips) {
        const hp = this._hips.getWorldPosition(this._tmpVec);
        hx = hp.x;
        hz = hp.z;
      }
      const lf = lFoot.getWorldPosition(this._ikV1);
      const lfx = lf.x; const lfy = lf.y; const lfz = lf.z;
      const lContactY = lToe ? Math.min(lfy, lToe.getWorldPosition(this._ikV2).y) : lfy;
      const rf = rFoot.getWorldPosition(this._ikV1);
      const rfx = rf.x; const rfy = rf.y; const rfz = rf.z;
      const rContactY = rToe ? Math.min(rfy, rToe.getWorldPosition(this._ikV2).y) : rfy;
      samples.push({ t, hx, hz, lfx, lfy, lfz, lContactY, rfx, rfy, rfz, rContactY });
    }

    const rootDist = Math.hypot(samples[N].hx - samples[0].hx, samples[N].hz - samples[0].hz);
    const rootSpeed = rootDist / dur;
    const hasRootMotion = slot === 'roll' ? rootDist > 0.45 : rootSpeed > 0.35;

    let minL = Infinity; let maxL = -Infinity;
    let minR = Infinity; let maxR = -Infinity;
    let sumAbsX = 0; let sumAbsZ = 0;
    for (let i = 0; i < N; i++) {
      const s = samples[i];
      if (s.lContactY < minL) minL = s.lContactY;
      if (s.lContactY > maxL) maxL = s.lContactY;
      if (s.rContactY < minR) minR = s.rContactY;
      if (s.rContactY > maxR) maxR = s.rContactY;
      if (i > 0) {
        const p = samples[i - 1];
        sumAbsX += Math.abs((s.lfx - s.hx) - (p.lfx - p.hx)) + Math.abs((s.rfx - s.hx) - (p.rfx - p.hx));
        sumAbsZ += Math.abs((s.lfz - s.hz) - (p.lfz - p.hz)) + Math.abs((s.rfz - s.hz) - (p.rfz - p.hz));
      }
    }
    const threshL = minL + Math.max(0.035, (maxL - minL) * 0.22);
    const threshR = minR + Math.max(0.035, (maxR - minR) * 0.22);
    const useZ = sumAbsZ >= sumAbsX;
    const speeds = [];
    for (let i = 0; i < N; i++) {
      const s0 = samples[i];
      const s1 = samples[i + 1];
      const segDt = s1.t - s0.t;
      if (segDt < 0.001) continue;
      if (s0.lContactY <= threshL && s1.lContactY <= threshL) {
        const rel = useZ
          ? ((s1.lfz - s1.hz) - (s0.lfz - s0.hz)) / segDt
          : ((s1.lfx - s1.hx) - (s0.lfx - s0.hx)) / segDt;
        if (Math.abs(rel) > 0.25) speeds.push(Math.abs(rel));
      }
      if (s0.rContactY <= threshR && s1.rContactY <= threshR) {
        const rel = useZ
          ? ((s1.rfz - s1.hz) - (s0.rfz - s0.hz)) / segDt
          : ((s1.rfx - s1.hx) - (s0.rfx - s0.hx)) / segDt;
        if (Math.abs(rel) > 0.25) speeds.push(Math.abs(rel));
      }
    }
    speeds.sort((a, b) => a - b);
    const stanceSpeed = speeds.length >= 2 ? speeds[Math.floor(speeds.length * 0.6)] : fallback;
    const rawSpeed = hasRootMotion ? rootSpeed : stanceSpeed;
    const naturalSpeed = THREE.MathUtils.clamp(rawSpeed, bounds[0], bounds[1]);
    const stanceLift = Math.max(threshL - minL, threshR - minR);
    if (slot === 'walk' || slot === 'run') {
      const gThresh = THREE.MathUtils.clamp(stanceLift + 0.025, 0.055, 0.14);
      this._legStates.left.groundThreshold = Math.max(this._legStates.left.groundThreshold, gThresh);
      this._legStates.right.groundThreshold = Math.max(this._legStates.right.groundThreshold, gThresh);
    }
    return {
      naturalSpeed: Number(naturalSpeed.toFixed(3)),
      hasRootMotion,
      duration: Number(dur.toFixed(3)),
      rootDist: Number(rootDist.toFixed(3)),
      samplesUsed: speeds.length,
      measured: hasRootMotion || speeds.length >= 2,
    };
  }

  _computeLocomotionRate(slot, v) {
    const m = this._clipMetrics[slot];
    const fallback = slot === 'walk' ? 2.2 : slot === 'runFast' ? 6.5 : 4.8;
    const nat = Math.max(m?.naturalSpeed || fallback, 0.3);
    const rawRate = Math.max(v, 0.05) / nat;
    const cadence = THREE.MathUtils.clamp(rawRate, 0.68, 1.48);
    const stride = THREE.MathUtils.clamp(rawRate / cadence, 0.68, 1.35);
    return { rawRate, cadence, stride, naturalSpeed: nat };
  }

  getLocomotionStats() {
    return {
      clipMetrics: this._clipMetrics,
      active: this._activeName,
      cadence: Number(this._lastCadence.toFixed(2)),
      stride: Number(this._strideScale.toFixed(2)),
    };
  }

  _saveLegState(ls) {
    if (!ls || ls.savedValid) return;
    if (ls.upLeg) ls.savedUpLeg.copy(ls.upLeg.quaternion);
    if (ls.leg) ls.savedLeg.copy(ls.leg.quaternion);
    if (ls.foot) ls.savedFoot.copy(ls.foot.quaternion);
    ls.savedValid = true;
  }

  _applyStrideWarp() {
    return;
    if (!this.model || Math.abs(this._strideScale - 1) < 0.015) return;
    const isLoco = this._activeName === 'walk' || this._activeName === 'run' || this._activeName === 'runFast';
    if (!isLoco || this._oneShotKind) return;

    this.group.updateMatrixWorld(true);
    this.group.getWorldQuaternion(this._tmpQuatGroup);
    this._tmpQuatGroupInv.copy(this._tmpQuatGroup).invert();
    const worldRight = this._ikAxis.set(1, 0, 0).applyQuaternion(this._tmpQuatGroup);

    for (const ls of [this._legStates.left, this._legStates.right]) {
      if (!ls.upLeg || !ls.leg || !ls.upLeg.parent) continue;
      ls.upLeg.getWorldPosition(this._ikV1);
      ls.leg.getWorldPosition(this._ikV2);
      this._ikV2.sub(this._ikV1).applyQuaternion(this._tmpQuatGroupInv);
      const theta = Math.atan2(this._ikV2.z, -this._ikV2.y);
      const extra = THREE.MathUtils.clamp((this._strideScale - 1) * theta, -0.26, 0.26);
      if (Math.abs(extra) < 0.002) continue;

      this._saveLegState(ls);
      this._ikQuat1.setFromAxisAngle(worldRight, -extra);
      ls.upLeg.getWorldQuaternion(this._ikBoneQ);
      this._ikBoneQ.premultiply(this._ikQuat1);
      ls.upLeg.parent.getWorldQuaternion(this._ikParentQ);
      ls.upLeg.quaternion.copy(this._ikParentQ.invert().multiply(this._ikBoneQ));
      ls.upLeg.updateMatrixWorld(true);
    }
  }

  _getFootSurfaceY(x, z, props, step, floorOffset) {
    const ground = this.terrain.getHeight(x, z);
    if (floorOffset > 0.03 && props?.getSupportAt) {
      const sup = props.getSupportAt(x, z, this.position.y, step, ground, this.terrain.getNormal(x, z));
      return Math.max(ground, sup?.y ?? ground);
    }
    return ground;
  }

  _solveTwoBoneIK(ls, goalWorld, weight) {
    if (!ls.upLeg || !ls.leg || !ls.foot || !ls.upLeg.parent || !ls.leg.parent) return;
    if (weight <= 0.005) return;

    const pH = this._ikV1;
    const pK = this._ikV2;
    const pF = this._ikV3;
    const target = this._ikTarget;
    const ab = this._ikV4;
    const bc = this._ikV5;
    const ac = this._ikV6;
    const at = this._ikTmpAt;

    ls.upLeg.getWorldPosition(pH);
    ls.leg.getWorldPosition(pK);
    ls.foot.getWorldPosition(pF);
    ls.foot.getWorldQuaternion(this._ikFootQ);

    target.copy(pF).lerp(goalWorld, weight);
    ab.subVectors(pK, pH);
    bc.subVectors(pF, pK);
    ac.subVectors(pF, pH);

    const lenAB = ab.length();
    const lenBC = bc.length();
    const lenAC = ac.length();
    if (lenAB < 0.04 || lenBC < 0.04 || lenAC < 0.04) return;

    at.subVectors(target, pH);
    const rawAT = at.length();
    if (rawAT < 0.001) return;
    const minLen = Math.abs(lenAB - lenBC) + 0.025;
    const maxLen = (lenAB + lenBC) * 0.996;
    const lenAT = THREE.MathUtils.clamp(rawAT, minLen, maxLen);
    at.multiplyScalar(1 / rawAT);

    const bendAxis = this._ikAxis.crossVectors(ab, bc);
    if (bendAxis.lengthSq() < 1e-5) {
      this.group.getWorldQuaternion(this._tmpQuatGroup);
      bendAxis.set(1, 0, 0).applyQuaternion(this._tmpQuatGroup);
    }
    bendAxis.normalize();

    const currHipAng = Math.acos(THREE.MathUtils.clamp(ab.dot(ac) / (lenAB * lenAC), -1, 1));
    const currKneeAng = Math.acos(THREE.MathUtils.clamp((-ab.dot(bc)) / (lenAB * lenBC), -1, 1));
    const tarHipAng = Math.acos(THREE.MathUtils.clamp((lenAB * lenAB + lenAT * lenAT - lenBC * lenBC) / (2 * lenAB * lenAT), -1, 1));
    const tarKneeAng = Math.acos(THREE.MathUtils.clamp((lenAB * lenAB + lenBC * lenBC - lenAT * lenAT) / (2 * lenAB * lenBC), -1, 1));
    const deltaHip = currHipAng - tarHipAng;
    const deltaKnee = currKneeAng - tarKneeAng;
    if (!Number.isFinite(deltaHip) || !Number.isFinite(deltaKnee)) return;

    this._saveLegState(ls);

    ac.multiplyScalar(1 / lenAC);
    this._ikQuat1.setFromUnitVectors(ac, at);
    this._ikQuat2.setFromAxisAngle(bendAxis, deltaHip);

    ls.upLeg.getWorldQuaternion(this._ikBoneQ);
    this._ikBoneQ.premultiply(this._ikQuat2).premultiply(this._ikQuat1);
    ls.upLeg.parent.getWorldQuaternion(this._ikParentQ);
    ls.upLeg.quaternion.copy(this._ikParentQ.invert().multiply(this._ikBoneQ));
    ls.upLeg.updateMatrixWorld(true);

    bendAxis.applyQuaternion(this._ikQuat1).normalize();
    this._ikQuat2.setFromAxisAngle(bendAxis, deltaKnee);
    ls.leg.getWorldQuaternion(this._ikBoneQ);
    this._ikBoneQ.premultiply(this._ikQuat2);
    ls.leg.parent.getWorldQuaternion(this._ikParentQ);
    ls.leg.quaternion.copy(this._ikParentQ.invert().multiply(this._ikBoneQ));
    ls.leg.updateMatrixWorld(true);

    ls.foot.parent.getWorldQuaternion(this._ikParentQ);
    ls.foot.quaternion.copy(this._ikParentQ.invert().multiply(this._ikFootQ));
    ls.foot.updateMatrixWorld(true);
  }

  _applyFootLocking(dt, props, step, floorOffset) {
    if (!this.model) return;

    const teleported = Math.hypot(this.position.x - this._lastLockPlayerX, this.position.z - this._lastLockPlayerZ) > 1.5;
    this._lastLockPlayerX = this.position.x;
    this._lastLockPlayerZ = this.position.z;

    const allowedAnim =
      this._activeName === 'idle' ||
      this._activeName === 'walk' ||
      this._activeName === 'run' ||
      this._activeName === 'runFast' ||
      this._activeName === 'runStop';
    const canLock = this._footLockEnabled && this.grounded && !this._oneShotKind && allowedAnim && !teleported;
    const legs = [this._legStates.left, this._legStates.right];

    if (teleported || !canLock) {
      for (const ls of legs) {
        ls.locked = false;
        if (teleported) ls.lockWeight = 0;
        else ls.lockWeight += (0 - ls.lockWeight) * damp(16, dt);
      }
      this._pelvisOffsetY += (0 - this._pelvisOffsetY) * damp(12, dt);
      this.model.position.y = this._baseModelPos.y + this._pelvisOffsetY;
      this.model.updateMatrixWorld(true);
      return;
    }

    this.model.position.y = this._baseModelPos.y;
    this.group.updateMatrixWorld(true);

    let needDrop = 0;
    for (const ls of legs) {
      if (!ls.upLeg || !ls.leg || !ls.foot) continue;
      const fPos = ls.foot.getWorldPosition(this._ikV1);
      const hPos = ls.upLeg.getWorldPosition(this._ikV2);
      const ankleClearance = fPos.y - this.position.y - ls.soleOffset;
      const contactClearance = ls.toe
        ? Math.min(ankleClearance, ls.toe.getWorldPosition(this._ikV3).y - this.position.y - 0.035)
        : ankleClearance;
      const isIdle = this._activeName === 'idle';
      const enterThresh = isIdle ? 0.22 : ls.groundThreshold;
      const exitThresh = enterThresh + 0.04;

      if (!ls.locked) {
        if (contactClearance <= enterThresh) {
          const surfY = this._getFootSurfaceY(fPos.x, fPos.z, props, step, floorOffset);
          ls.lockWorldPos.set(fPos.x, surfY + ls.soleOffset, fPos.z);
          ls.locked = true;
        }
      } else {
        const drift = Math.hypot(ls.lockWorldPos.x - fPos.x, ls.lockWorldPos.z - fPos.z);
        const maxDrift = this._activeName === 'run' || this._activeName === 'runFast' ? 0.42 : 0.34;
        const reach = ls.thighLen + ls.shinLen;
        const maxReach = reach > 0.2 ? reach * 1.04 : 0.95;
        const targetDist = hPos.distanceTo(ls.lockWorldPos);
        if ((!isIdle && contactClearance > exitThresh) || drift > maxDrift || targetDist > maxReach) {
          ls.locked = false;
        } else {
          const surfY = this._getFootSurfaceY(ls.lockWorldPos.x, ls.lockWorldPos.z, props, step, floorOffset);
          ls.lockWorldPos.y = surfY + ls.soleOffset;
        }
      }

      if (ls.locked) {
        ls.lockWeight += (1 - ls.lockWeight) * damp(24, dt);
        if (ls.thighLen > 0 && ls.shinLen > 0) {
          const d = hPos.distanceTo(ls.lockWorldPos);
          const over = d - (ls.thighLen + ls.shinLen) * 0.96;
          if (over > needDrop) needDrop = over;
        }
      } else {
        ls.lockWeight += (0 - ls.lockWeight) * damp(16, dt);
      }
    }

    const targetPelvis = THREE.MathUtils.clamp(-needDrop, -0.18, 0);
    this._pelvisOffsetY += (targetPelvis - this._pelvisOffsetY) * damp(14, dt);
    this.model.position.y = this._baseModelPos.y + this._pelvisOffsetY;
    this.group.updateMatrixWorld(true);

    for (const ls of legs) {
      if (ls.lockWeight > 0.01) {
        this._solveTwoBoneIK(ls, ls.lockWorldPos, ls.lockWeight);
      }
    }
  }

  _restoreProceduralBones() {
    if (this._spine && this._spineSavedValid) {
      this._spine.quaternion.copy(this._spineSavedQuat);
      this._spineSavedValid = false;
    }
    if (this._head && this._headSavedValid) {
      this._head.quaternion.copy(this._headSavedQuat);
      this._headSavedValid = false;
    }
    for (const ls of [this._legStates.left, this._legStates.right]) {
      if (!ls.savedValid) continue;
      if (ls.upLeg) ls.upLeg.quaternion.copy(ls.savedUpLeg);
      if (ls.leg) ls.leg.quaternion.copy(ls.savedLeg);
      if (ls.foot) ls.foot.quaternion.copy(ls.savedFoot);
      ls.savedValid = false;
    }
  }

  _applyWorldDeltaToBone(bone, pitch, yaw, roll) {
    if (!bone || !bone.parent) return;
    this.group.getWorldQuaternion(this._tmpQuatGroup);
    this._tmpQuatGroupInv.copy(this._tmpQuatGroup).invert();
    this._tmpEuler.set(pitch, yaw, roll, 'YXZ');
    this._tmpQuatDelta.setFromEuler(this._tmpEuler);

    bone.parent.getWorldQuaternion(this._tmpQuatParentWorld);
    bone.getWorldQuaternion(this._tmpQuatBoneWorld);

    // Converte o delta dos eixos do personagem para o espaco local do osso
    this._tmpQuatDelta.premultiply(this._tmpQuatGroup).multiply(this._tmpQuatGroupInv);
    this._tmpQuatBoneWorld.premultiply(this._tmpQuatDelta);
    bone.quaternion.copy(this._tmpQuatParentWorld.invert().multiply(this._tmpQuatBoneWorld));
  }

  _updateSecondaryMotion(dt, safeDt, horizSpeed, accelForward) {
    const isActionLocked = this._oneShotKind === 'roll' || this._oneShotKind === 'land';
    const actionFactor = isActionLocked ? 0.15 : 1.0;

    // Additive lean (inclina na curva + leve pitch ao acelerar/frear)
    const speedRatio = THREE.MathUtils.clamp(horizSpeed / Math.max(this.settings.player.runSpeed, 0.1), 0, 1.2);
    const targetRoll = this.grounded
      ? THREE.MathUtils.clamp(-this._yawRate * 0.018 * speedRatio, -0.06, 0.06) * actionFactor
      : THREE.MathUtils.clamp(-this._yawRate * 0.01 * speedRatio, -0.04, 0.04);
    const targetPitch = this.grounded
      ? THREE.MathUtils.clamp(accelForward * 0.003 + speedRatio * 0.018, -0.03, 0.04) * actionFactor
      : THREE.MathUtils.clamp(this.velocity.y * -0.005, -0.04, 0.04);

    this._leanRoll += (targetRoll - this._leanRoll) * damp(10, dt);
    this._leanPitch += (targetPitch - this._leanPitch) * damp(9, dt);

    // Counter-rotation sutil no Spine durante curvas/locomocao
    const targetTwist = this.grounded && horizSpeed > 0.5
      ? THREE.MathUtils.clamp(this._yawRate * 0.022 * speedRatio, -0.075, 0.075) * actionFactor
      : 0;
    this._spineTwist += (targetTwist - this._spineTwist) * damp(11, dt);

    // Spring-damper secundario na cabeca (simula atraso fofo de capuz/cabeca sem ossos de pano)
    const targetHeadPitch = THREE.MathUtils.clamp(-accelForward * 0.009 + (this.grounded ? 0 : this.velocity.y * 0.01), -0.09, 0.09) * actionFactor;
    const targetHeadRoll = THREE.MathUtils.clamp(this._yawRate * 0.02 * speedRatio, -0.08, 0.08) * actionFactor;

    const stiffnessH = 110;
    const dampingH = 13;
    this._headSpringPitchVel += ((targetHeadPitch - this._headSpringPitch) * stiffnessH - this._headSpringPitchVel * dampingH) * safeDt;
    this._headSpringPitch = THREE.MathUtils.clamp(this._headSpringPitch + this._headSpringPitchVel * safeDt, -0.11, 0.11);

    this._headSpringRollVel += ((targetHeadRoll - this._headSpringRoll) * stiffnessH - this._headSpringRollVel * dampingH) * safeDt;
    this._headSpringRoll = THREE.MathUtils.clamp(this._headSpringRoll + this._headSpringRollVel * safeDt, -0.1, 0.1);

    // Spring-damper de squash-and-stretch (anticipation + landing recovery)
    if (this._jumpWindup > 0) {
      const targetSquash = -0.14;
      this._squash += (targetSquash - this._squash) * damp(26, dt);
      this._squashVel = 0;
    } else {
      const stiffnessS = 195;
      const dampingS = 17;
      this._squashVel += (-this._squash * stiffnessS - this._squashVel * dampingS) * safeDt;
      this._squash = THREE.MathUtils.clamp(this._squash + this._squashVel * safeDt, -0.22, 0.18);
    }
  }

  _applyProceduralOverlays() {
    // Aplica counter-rotation e mola secundaria apos o mixer atualizar as poses base
    this.group.updateMatrixWorld(true);
    if (this._spine && Math.abs(this._spineTwist) > 0.001) {
      this._spineSavedQuat.copy(this._spine.quaternion);
      this._spineSavedValid = true;
      this._applyWorldDeltaToBone(this._spine, 0, this._spineTwist, 0);
    }
    if (this._head && (Math.abs(this._headSpringPitch) > 0.001 || Math.abs(this._headSpringRoll) > 0.001)) {
      this._headSavedQuat.copy(this._head.quaternion);
      this._headSavedValid = true;
      this._applyWorldDeltaToBone(this._head, this._headSpringPitch, 0, this._headSpringRoll);
    }

    const sy = THREE.MathUtils.clamp(1 + this._squash, 0.78, 1.18);
    const sxz = 1 / Math.sqrt(sy);
    this.body.scale.set(sxz, sy, sxz);
    this.body.rotation.x = this._leanPitch;
    this.body.rotation.z = this._leanRoll;
    this.body.position.y = 0;
  }

  _startJump() {
    const cfg = this.settings.player;
    this._jumpWindup = 0;
    this._coyoteTimer = 0;
    this._jumpBufferTimer = 0;
    this.velocity.y = cfg.jumpSpeed;
    this.grounded = false;
    this._isJumping = true;
    this._airTime = 0;
    this._minFallVelY = 0;
    this._wasRunning = false;
    this._squash = 0.05;
    this._squashVel = 2.6;
    this._headSpringPitchVel -= 0.7;
  }

  get walkCycle() {
    return this.phase;
  }

  get isDodging() {
    return this._dodgeTimer > 0;
  }

  get facingYaw() {
    return this.yaw;
  }

  set facingYaw(value) {
    this.yaw = value;
  }

  previewAnimation(state) {
    if (!this.mixer || !this.actions[state]) return false;
    const oneShots = ['runStop', 'jump', 'roll', 'land'];
    if (oneShots.includes(state)) {
      return this._playOneShot(state, state, { fade: 0.1, timeScale: 1 });
    }
    return this._playAction(state, { fade: 0.14, loop: true, timeScale: 1, force: true });
  }

  async loadWeaponTier(slot, tier) {
    const map = slot === 'right' ? WEAPON_DEFS : SHIELD_DEFS;
    const def = map?.[tier] || null;
    if (!def) return null;
    this.equippedTiers[slot] = tier;
    if (slot === 'right' && this.settings?.combat) {
      this.settings.combat.damage = def.damage;
    }
    this.onEquipChange?.();
    return def;
  }

  async cycleWeaponTier(slot) {
    const current = this.equippedTiers[slot];
    const idx = current ? WEAPON_TIERS.indexOf(current) : -1;
    const nextTier = WEAPON_TIERS[(idx + 1) % WEAPON_TIERS.length];
    return this.loadWeaponTier(slot, nextTier);
  }

  unequipSlot(slot) {
    this.equippedTiers[slot] = null;
    this.onEquipChange?.();
  }

  setVisible(v) {
    this.group.visible = v;
  }

  update(dt, input, cameraYaw, props, landmark) {
    const cfg = this.settings.player;
    const pos = this.position;
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);
    this.time += dt;
    this.stepped = false;

    const { x, z } = input.getMoveAxes();
    const len = Math.hypot(x, z);
    const wantsRun = input.isRunning();
    const speed = wantsRun ? cfg.runSpeed : cfg.walkSpeed;
    this._movingIntent = len > 0;

    let dirX = 0;
    let dirZ = 0;
    let tx = 0;
    let tz = 0;
    if (len > 0) {
      const sin = Math.sin(cameraYaw);
      const cos = Math.cos(cameraYaw);
      dirX = (x * cos - z * sin) / len;
      dirZ = (-x * sin - z * cos) / len;
      tx = dirX * speed;
      tz = dirZ * speed;
    }

    if (this.grounded) {
      this._coyoteTimer = cfg.coyoteTime ?? 0.12;
    } else {
      this._coyoteTimer = Math.max(0, this._coyoteTimer - dt);
    }
    if (input.consumeJump()) {
      this._jumpBufferTimer = cfg.jumpBuffer ?? 0.12;
    } else {
      this._jumpBufferTimer = Math.max(0, this._jumpBufferTimer - dt);
    }

    this._dodgeCooldown = Math.max(0, this._dodgeCooldown - dt);
    const wantsDodge = Boolean(input.consumeRoll?.());
    if (wantsDodge && this.grounded && this._dodgeTimer <= 0 && this._dodgeCooldown <= 0 && this._jumpWindup <= 0) {
      this._dodgeDirX = len > 0 ? dirX : Math.sin(this.yaw);
      this._dodgeDirZ = len > 0 ? dirZ : Math.cos(this.yaw);
      this.yaw = Math.atan2(this._dodgeDirX, this._dodgeDirZ);
      this._dodgeDuration = 0.44;
      this._dodgeTimer = this._dodgeDuration;
      this._dodgeCooldown = this._dodgeDuration + 0.24;
      this._dodgeSpeed = Math.max(cfg.runSpeed * 1.42, 9.8);
      this._wasRunning = false;
      this._squash = -0.1;
      this._squashVel = -1.4;
      this._headSpringPitchVel += 1.2;
      if (this.actions.roll) {
        const rollDur = this.actions.roll.clip.duration || 0.55;
        const rollRate = THREE.MathUtils.clamp(rollDur / 0.5, 1.1, 2.1);
        this._playOneShot('roll', 'roll', { fade: 0.08, timeScale: rollRate });
      }
    }

    if (this._dodgeTimer > 0) {
      this._dodgeTimer = Math.max(0, this._dodgeTimer - dt);
      const progress = 1 - this._dodgeTimer / Math.max(this._dodgeDuration, 0.1);
      const endSpeed = len > 0 ? speed * 0.85 : 0.8;
      const ease = progress < 0.2 ? 1 : Math.pow(1 - (progress - 0.2) / 0.8, 1.35);
      const curDodgeSpeed = THREE.MathUtils.lerp(endSpeed, this._dodgeSpeed, ease);
      this.velocity.x = this._dodgeDirX * curDodgeSpeed;
      this.velocity.z = this._dodgeDirZ * curDodgeSpeed;
    } else if (len > 0) {
      const curH = Math.hypot(this.velocity.x, this.velocity.z);
      const dot = curH > 0.4 ? (this.velocity.x * dirX + this.velocity.z * dirZ) / curH : 1;
      const turnBoost = dot < 0.35 ? 1.55 : 1.0;
      const accelRate = (this.grounded ? 19 : 6.2) * turnBoost;
      const a = damp(accelRate, dt);
      this.velocity.x += (tx - this.velocity.x) * a;
      this.velocity.z += (tz - this.velocity.z) * a;
    } else {
      const decelRate = this.grounded ? 24 : 2.8;
      const a = damp(decelRate, dt);
      this.velocity.x += (0 - this.velocity.x) * a;
      this.velocity.z += (0 - this.velocity.z) * a;
      if (this.grounded && Math.hypot(this.velocity.x, this.velocity.z) < 0.08) {
        this.velocity.x = 0;
        this.velocity.z = 0;
      }
    }

    // Anticipation: breve agachamento antes de decolar mantendo o input imediato
    const horizSpeedBeforeJump = Math.hypot(this.velocity.x, this.velocity.z);
    const canJump = (this.grounded || this._coyoteTimer > 0) && this._jumpWindup <= 0 && this._dodgeTimer <= 0;
    if (this._jumpBufferTimer > 0 && canJump) {
      this._jumpBufferTimer = 0;
      this._coyoteTimer = 0;
      this._jumpWindup = horizSpeedBeforeJump > cfg.walkSpeed * 0.9 ? 0.032 : 0.045;
      this._squashVel = -1.2;
      if (horizSpeedBeforeJump > cfg.walkSpeed * 0.9 && this.actions.jumpRun) {
        this._playOneShot('jump', 'jumpRun', { fade: 0.1, timeScale: 1.05 });
      } else if (this.actions.jumpIdle) {
        this._playOneShot('jump', 'jumpIdle', { fade: 0.1, timeScale: 1.0 });
      } else if (this.actions.jump) {
        this._playOneShot('jump', 'jump', { fade: 0.1, timeScale: 1.0 });
      } else if (this.actions.jumpUp) {
        this._playOneShot('jump', 'jumpUp', { fade: 0.1, timeScale: 1.0 });
      }
    }

    if (this._jumpWindup > 0) {
      this._jumpWindup -= dt;
      if (this._jumpWindup <= 0) {
        this._startJump();
      }
    }

    // Hang time suave perto do apice do pulo + queda um pouco mais firme
    const wasGrounded = this.grounded;
    let gravMult = 1.0;
    if (!this.grounded) {
      if (this._isJumping && Math.abs(this.velocity.y) < 2.2) {
        const apexT = 1 - Math.abs(this.velocity.y) / 2.2;
        gravMult = THREE.MathUtils.lerp(1.0, 0.48, apexT * apexT);
      } else if (this.velocity.y < -0.5) {
        gravMult = 1.14;
      }
    }

    this.velocity.y -= cfg.gravity * gravMult * dt;
    pos.addScaledVector(this.velocity, dt);

    const step = cfg.stepHeight ?? 0.45;
    props.resolveCollisions(pos, cfg.radius, step);
    landmark?.resolve?.(pos, cfg.radius);
    const limit = this.terrain.getHalfLimit();
    pos.x = THREE.MathUtils.clamp(pos.x, -limit, limit);
    pos.z = THREE.MathUtils.clamp(pos.z, -limit, limit);
    this.windStrength = THREE.MathUtils.clamp((Math.max(Math.abs(pos.x), Math.abs(pos.z)) - limit + 20) / 20, 0, 1);

    const ground = this.terrain.getHeight(pos.x, pos.z);
    const support = props.getSupportAt(pos.x, pos.z, pos.y, step, ground, this.terrain.getNormal(pos.x, pos.z));
    const floor = Math.max(ground, support?.y ?? ground);
    if (this.velocity.y <= 0 && (pos.y <= floor || (this.grounded && pos.y - floor < step))) {
      pos.y = floor;
      this.velocity.y = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (!this.grounded) {
      this._airTime += dt;
      this._minFallVelY = Math.min(this._minFallVelY, this.velocity.y);
    } else if (!wasGrounded) {
      // Landing recovery: mola elastica no corpo + rolamento/pouso firme se queda alta
      const impact = THREE.MathUtils.clamp(-this._minFallVelY / 14, 0.25, 1.0);
      this._squashVel -= 2.4 * impact;
      this._headSpringPitchVel += 1.0 * impact;
      this._isJumping = false;

      const hardDrop = this._airTime > 0.68 || this._minFallVelY < -11.5;
      if (hardDrop && this._movingIntent && horizSpeed > cfg.walkSpeed * 0.6 && this.actions.roll) {
        this._playOneShot('roll', 'roll', { fade: 0.1, timeScale: 1.15 });
      } else if (hardDrop && this.actions.land) {
        this._playOneShot('land', 'land', { fade: 0.08, timeScale: 1.1 });
      } else if (this._oneShotKind === 'jump') {
        this._clearOneShot();
      }
      this._airTime = 0;
      this._minFallVelY = 0;
    }

    // Aceleracao na direcao atual do personagem para lean/spring
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const dvx = (this.velocity.x - this._prevVel.x) / safeDt;
    const dvz = (this.velocity.z - this._prevVel.z) / safeDt;
    const accelForward = dvx * fwdX + dvz * fwdZ;
    this._prevVel.copy(this.velocity);

    this._animate(dt, safeDt, horizSpeed, wantsRun, accelForward, props, step, floor - ground);
  }

  _animate(dt, safeDt, v, wantsRun, accelForward, props, step, floorOffset) {
    const cfg = this.settings.player;
    const moving = v > 0.35;
    const running = wantsRun && v > cfg.walkSpeed * 0.9;

    this._prevYaw = this.yaw;
    if (moving) {
      const target = Math.atan2(this.velocity.x, this.velocity.z);
      const turnSpeed = this._dodgeTimer > 0 ? 22 : 17;
      this.yaw += Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw)) * damp(turnSpeed, dt);
      const before = Math.sin(this.phase);
      this.phase += dt * (4 + v * 1.25);
      const silentOneShot = this._oneShotKind === 'roll' || this._oneShotKind === 'land' || this._oneShotKind === 'runStop';
      if (this.grounded && !silentOneShot && before * Math.sin(this.phase) < 0) {
        this.stepped = true;
      }
    }

    const rawYawRate = Math.atan2(Math.sin(this.yaw - this._prevYaw), Math.cos(this.yaw - this._prevYaw)) / safeDt;
    this._yawRate += (THREE.MathUtils.clamp(rawYawRate, -6, 6) - this._yawRate) * damp(14, dt);

    if (this._oneShotKind) {
      this._oneShotElapsed += dt;
      this._oneShotLeft -= dt;
      if (this._oneShotLeft <= 0) this._clearOneShot();
    }

    // Parada brusca de corrida -> RunStop
    if (this.grounded && this._movingIntent && running) {
      this._wasRunning = true;
    } else if (
      this.grounded &&
      !this._movingIntent &&
      this._wasRunning &&
      !this._oneShotKind &&
      this.actions.runStop
    ) {
      this._wasRunning = false;
      this._playOneShot('runStop', 'runStop', { fade: 0.12, timeScale: 1.15 });
    } else if (!this.grounded || (!this._movingIntent && v < 0.25)) {
      this._wasRunning = false;
    }

    if (this.mixer) {
      if (!this.grounded) {
        this._idleTimer = 0;
        const canSwitchToFall =
          this._oneShotKind !== 'jump' ||
          (this._airTime > 0.32 && this.velocity.y < -2.2);
        if (canSwitchToFall && this.actions.fall) {
          this._clearOneShot();
          this._playAction('fall', { fade: 0.24, loop: true, timeScale: 1 });
        }
      } else {
        // Permite sair de landing/runStop/idleVar na hora ao apertar movimento
        const canInterrupt =
          this._oneShotKind === 'runStop' ||
          this._oneShotKind === 'idleVar' ||
          (this._oneShotKind === 'land' && this._oneShotElapsed > 0.16) ||
          (this._oneShotKind === 'roll' && this._dodgeTimer <= 0 && this._oneShotElapsed > 0.38);

        if (this._movingIntent && moving) {
          this._idleTimer = 0;
          if (!this._oneShotKind || canInterrupt) {
            this._clearOneShot();
            if (running && this.actions.run) {
              const sync = this._computeLocomotionRate('run', v);
              this._targetStrideScale = sync.stride;
              this._playAction('run', { fade: 0.2, loop: true, timeScale: sync.cadence });
            } else if (running && this.actions.runFast) {
              const sync = this._computeLocomotionRate('runFast', v);
              this._targetStrideScale = sync.stride;
              this._playAction('runFast', { fade: 0.2, loop: true, timeScale: sync.cadence });
            } else if (this.actions.walk) {
              const sync = this._computeLocomotionRate('walk', v);
              this._targetStrideScale = sync.stride;
              this._playAction('walk', { fade: 0.18, loop: true, timeScale: sync.cadence });
            } else if (this.actions.run) {
              const sync = this._computeLocomotionRate('run', v);
              this._targetStrideScale = sync.stride;
              this._playAction('run', { fade: 0.18, loop: true, timeScale: sync.cadence });
            }
          }
        } else if (!this._oneShotKind) {
          this._targetStrideScale = 1;
          if (this._activeName !== 'idle') {
            this._playAction('idle', { fade: 0.28, loop: true, timeScale: 1 });
            this._idleTimer = 0;
          } else if (this._idleVariants.length > 0) {
            this._idleTimer += dt;
            if (this._idleTimer >= this._nextIdleDelay) {
              this._idleTimer = 0;
              this._nextIdleDelay = 9 + Math.random() * 6;
              const variant = this._idleVariants[Math.floor(Math.random() * this._idleVariants.length)];
              this._playOneShot('idleVar', variant, { fade: 0.35, timeScale: 1 });
            }
          }
        }
      }

      if (!this.grounded || this._oneShotKind) {
        this._targetStrideScale = 1;
      }

      // Inertialization firme no ritmo da passada (acompanha velocidade real sem patinar)
      if (this._activeAction && !this._oneShotKind) {
        const curRate = this._activeAction.getEffectiveTimeScale();
        const nextRate = curRate + (this._targetTimeScale - curRate) * damp(14, dt);
        this._activeAction.setEffectiveTimeScale(nextRate);
        this._lastCadence = nextRate;
      }
      this._strideScale += (this._targetStrideScale - this._strideScale) * damp(12, dt);

      // Restaura pose base dos ossos modificados antes do mixer calcular o frame
      this._restoreProceduralBones();
      this.mixer.update(dt);
      this._lockHipsHorizontal();
    }

    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;

    this._updateSecondaryMotion(dt, safeDt, v, accelForward);
    this._applyProceduralOverlays();

    if (this.mixer) {
      this._applyStrideWarp();
      this._applyFootLocking(dt, props, step, floorOffset);
    }
  }
}