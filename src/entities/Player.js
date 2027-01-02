import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const damp = (k, dt) => 1 - Math.exp(-k * dt);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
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
    this._crouchIdleVariants = [];
    this._idleHipsY = 0;
    this._activeAction = null;
    this._activeName = null;
    this._targetTimeScale = 1;
    this._previewAnim = null;

    this._oneShotKind = null;
    this._oneShotLeft = 0;
    this._oneShotElapsed = 0;

    this._wasRunning = false;
    this._wasMoving = false;
    this._movingIntent = false;
    this._runStraightTimer = 0;
    this._isSprinting = false;
    this._crouching = false;
    this._inCover = false;
    this._coverVariant = 0;
    this._lastSneakSide = 'left';
    this._lastCoverSide = 'left';
    this._jumpUpToggle = false;
    this._nearObstacle = false;
    this._turnMetrics = {};
    this._turnSlot = null;
    this._turnStartYaw = this.yaw;
    this._turnTargetYaw = this.yaw;
    this._turnDeltaYaw = 0;
    this._turnTotalDur = 0.34;
    this._turnElapsed = 0;
    this._turnExitFadeActive = false;
    this._turnExitFadeTime = 0;
    this._turnExitFadeDur = 0.09;
    this._turnExitBakedYaw = 0;
    this._turnExitTargetYaw = this.yaw;
    this._smoothGroundSpeed = 0;
    this._tmpProbeVec = new THREE.Vector3();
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
      if (e.action === this._activeAction && this._oneShotKind && this._oneShotKind !== 'turn' && this._oneShotKind !== 'standToCover') {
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
      next.paused = false;
      return true;
    }

    const prev = this._activeAction;
    for (const item of Object.values(this.actions)) {
      const act = item?.action;
      if (act && act !== next && act !== prev) {
        act.stop();
      }
    }
    if (prev && prev !== next) {
      if (fade > 0) prev.fadeOut(fade);
      else prev.stop();
    }

    next.reset();
    next.paused = false;
    next.enabled = true;
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    if (timeScale < 0 && entry.clip?.duration) {
      next.time = entry.clip.duration;
    }
    next.timeScale = timeScale;
    next.setEffectiveTimeScale(timeScale);
    next.setEffectiveWeight(1);
    if (fade > 0) next.fadeIn(fade);
    next.play();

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
      this._idleHipsY = this._hips ? this._hips.getWorldPosition(this._tmpVec).y : 0;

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

      // Separa variacoes de idle agachadas para nao entrarem aleatoriamente em pe
      this._crouchIdleVariants = [];
      if (this._hips && this._idleHipsY > 0.2 && this._idleVariants.length > 0) {
        const standing = [];
        for (const key of this._idleVariants) {
          const item = this.actions[key];
          if (!item) continue;
          const dur = Math.max(item.clip.duration, 0.1);
          this.mixer.stopAllAction();
          const a = item.action;
          a.reset();
          a.paused = false;
          a.enabled = true;
          a.setEffectiveWeight(1);
          a.setEffectiveTimeScale(1);
          a.setLoop(THREE.LoopRepeat, Infinity);
          a.play();
          this.mixer.setTime(dur * 0.35);
          this.group.updateMatrixWorld(true);
          const y1 = this._hips.getWorldPosition(this._tmpVec).y;
          this.mixer.setTime(dur * 0.65);
          this.group.updateMatrixWorld(true);
          const y2 = this._hips.getWorldPosition(this._tmpVec).y;
          const avgY = (y1 + y2) * 0.5;
          if (avgY < this._idleHipsY * 0.86) {
            this._crouchIdleVariants.push(key);
          } else {
            standing.push(key);
          }
        }
        this._idleVariants = standing;
      }

      for (const slot of ['walk', 'run', 'runFast', 'roll', 'strafeLeft', 'strafeRight', 'strafeWalkLeft', 'strafeWalkRight', 'crouchSneakLeft', 'crouchSneakRight', 'coverSneakLeft', 'coverSneakRight']) {
        if (this.actions[slot]) {
          this._clipMetrics[slot] = this._measureClipMotion(slot);
        }
      }

      this._turnMetrics = {};
      for (const slot of ['turnLeft', 'turnLeft90', 'turnRight', 'turnRight90']) {
        if (this.actions[slot]) {
          this._turnMetrics[slot] = this._measureTurnYaw(slot);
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
    const fallbacks = {
      walk: 1.9, run: 4.4, runFast: 5.8, roll: 5.5,
      strafeLeft: 4.2, strafeRight: 4.2, strafeWalkLeft: 2.0, strafeWalkRight: 2.0,
      crouchSneakLeft: 1.5, crouchSneakRight: 1.5, coverSneakLeft: 1.4, coverSneakRight: 1.4,
    };
    const boundsMap = {
      walk: [1.1, 3.8], run: [2.6, 7.6], runFast: [3.6, 9.6], roll: [2.0, 12.0],
      strafeLeft: [2.2, 7.2], strafeRight: [2.2, 7.2], strafeWalkLeft: [1.1, 3.8], strafeWalkRight: [1.1, 3.8],
      crouchSneakLeft: [0.85, 3.2], crouchSneakRight: [0.85, 3.2], coverSneakLeft: [0.75, 3.0], coverSneakRight: [0.75, 3.0],
    };
    const fallback = fallbacks[slot] || 3.8;
    const bounds = boundsMap[slot] || [0.8, 9.6];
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

    const N = 48;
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
      const lt = lToe ? lToe.getWorldPosition(this._ikV2) : null;
      const ltx = lt ? lt.x : lfx; const lty = lt ? lt.y : lfy; const ltz = lt ? lt.z : lfz;
      const lContactY = lt ? Math.min(lfy, lty) : lfy;

      const rf = rFoot.getWorldPosition(this._ikV1);
      const rfx = rf.x; const rfy = rf.y; const rfz = rf.z;
      const rt = rToe ? rToe.getWorldPosition(this._ikV2) : null;
      const rtx = rt ? rt.x : rfx; const rty = rt ? rt.y : rfy; const rtz = rt ? rt.z : rfz;
      const rContactY = rt ? Math.min(rfy, rty) : rfy;

      samples.push({ t, hx, hz, lfx, lfy, lfz, ltx, lty, ltz, lContactY, rfx, rfy, rfz, rtx, rty, rtz, rContactY });
    }

    const rootDist = Math.hypot(samples[N].hx - samples[0].hx, samples[N].hz - samples[0].hz);
    const rootSpeed = rootDist / dur;
    const hasRootMotion = slot === 'roll' ? rootDist > 0.45 : rootSpeed > 0.35;

    let minL = Infinity; let maxL = -Infinity;
    let minR = Infinity; let maxR = -Infinity;
    for (let i = 0; i <= N; i++) {
      const s = samples[i];
      if (s.lContactY < minL) minL = s.lContactY;
      if (s.lContactY > maxL) maxL = s.lContactY;
      if (s.rContactY < minR) minR = s.rContactY;
      if (s.rContactY > maxR) maxR = s.rContactY;
    }
    const threshL = minL + Math.max(0.025, (maxL - minL) * 0.2);
    const threshR = minR + Math.max(0.025, (maxR - minR) * 0.2);

    // Detecta o eixo real de deslocamento do pe apoiado relativo ao quadril
    const segs = [];
    let sumVx = 0; let sumVz = 0;
    const addSeg = (s0, s1, useToe, isLeft) => {
      const segDt = s1.t - s0.t;
      if (segDt < 0.001) return;
      const x0 = useToe ? (isLeft ? s0.ltx : s0.rtx) : (isLeft ? s0.lfx : s0.rfx);
      const z0 = useToe ? (isLeft ? s0.ltz : s0.rtz) : (isLeft ? s0.lfz : s0.rfz);
      const x1 = useToe ? (isLeft ? s1.ltx : s1.rtx) : (isLeft ? s1.lfx : s1.rfx);
      const z1 = useToe ? (isLeft ? s1.ltz : s1.rtz) : (isLeft ? s1.lfz : s1.rfz);
      const vx = ((x1 - s1.hx) - (x0 - s0.hx)) / segDt;
      const vz = ((z1 - s1.hz) - (z0 - s0.hz)) / segDt;
      const mag = Math.hypot(vx, vz);
      if (mag > 0.2) {
        segs.push({ vx, vz, mag });
        sumVx += vx;
        sumVz += vz;
      }
    };
    for (let i = 0; i < N; i++) {
      const s0 = samples[i];
      const s1 = samples[i + 1];
      if (s0.lContactY <= threshL && s1.lContactY <= threshL) {
        const useToeL = Boolean(lToe) && s0.lty <= s0.lfy + 0.02 && s1.lty <= s1.lfy + 0.02;
        addSeg(s0, s1, useToeL, true);
      }
      if (s0.rContactY <= threshR && s1.rContactY <= threshR) {
        const useToeR = Boolean(rToe) && s0.rty <= s0.rfy + 0.02 && s1.rty <= s1.rfy + 0.02;
        addSeg(s0, s1, useToeR, false);
      }
    }
    const dirLen = Math.hypot(sumVx, sumVz);
    const dirX = dirLen > 1e-4 ? sumVx / dirLen : 0;
    const dirZ = dirLen > 1e-4 ? sumVz / dirLen : 0;
    const speeds = [];
    for (const seg of segs) {
      const sp = dirLen > 1e-4 ? (seg.vx * dirX + seg.vz * dirZ) : seg.mag;
      if (sp > 0.2) speeds.push(sp);
    }
    speeds.sort((a, b) => a - b);
    const stanceSpeed = speeds.length >= 2 ? speeds[Math.floor(speeds.length * 0.5)] : fallback;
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

  _measureTurnYaw(slot) {
    const entry = this.actions[slot];
    if (!entry || !this._hips) {
      return { yawDelta: 0, samples: [0, 0], duration: entry?.clip?.duration || 0.4 };
    }
    const dur = Math.max(entry.clip.duration, 0.05);
    this.mixer.stopAllAction();
    const act = entry.action;
    act.reset();
    act.paused = false;
    act.enabled = true;
    act.setEffectiveWeight(1);
    act.setEffectiveTimeScale(1);
    act.setLoop(THREE.LoopOnce, 1);
    act.clampWhenFinished = true;
    act.play();

    const N = 16;
    const samples = [];
    const qStartInv = new THREE.Quaternion();
    const qCurr = new THREE.Quaternion();
    const dq = new THREE.Quaternion();
    const fwd = new THREE.Vector3();

    for (let i = 0; i <= N; i++) {
      const t = i === N ? Math.max(0, dur - 0.001) : (i / N) * dur;
      this.mixer.setTime(t);
      this.group.updateMatrixWorld(true);
      this._hips.getWorldQuaternion(qCurr);
      if (i === 0) {
        qStartInv.copy(qCurr).invert();
        samples.push(0);
      } else {
        dq.copy(qCurr).multiply(qStartInv);
        fwd.set(0, 0, 1).applyQuaternion(dq);
        const raw = Math.atan2(fwd.x, fwd.z);
        const prev = samples[samples.length - 1];
        samples.push(prev + wrapAngle(raw - prev));
      }
    }
    return { yawDelta: samples[N], samples, duration: dur };
  }

  _sampleTurnClipYaw(slot, normProgress) {
    const tm = this._turnMetrics[slot];
    if (!tm || !tm.samples || tm.samples.length < 2) return 0;
    const p = THREE.MathUtils.clamp(normProgress, 0, 1);
    const scaled = p * (tm.samples.length - 1);
    const idx = Math.min(tm.samples.length - 2, Math.floor(scaled));
    const frac = scaled - idx;
    return THREE.MathUtils.lerp(tm.samples[idx], tm.samples[idx + 1], frac);
  }

  _detectNearObstacle(props, landmark, step) {
    if (!props?.resolveCollisions && !landmark?.resolve) {
      return { near: false, normalX: 0, normalZ: 0 };
    }
    const probeR = (this.settings?.player?.radius ?? 0.34) * 1.15;
    const dist = 0.58;
    const dirs = [
      [Math.sin(this.yaw), Math.cos(this.yaw)],
      [-Math.sin(this.yaw), -Math.cos(this.yaw)],
      [Math.cos(this.yaw), -Math.sin(this.yaw)],
      [-Math.cos(this.yaw), Math.sin(this.yaw)],
    ];
    const p = this._tmpProbeVec;
    for (const [dx, dz] of dirs) {
      const ox = this.position.x + dx * dist;
      const oz = this.position.z + dz * dist;
      p.set(ox, this.position.y, oz);
      props?.resolveCollisions?.(p, probeR, step);
      landmark?.resolve?.(p, probeR);
      const pushX = p.x - ox;
      const pushZ = p.z - oz;
      const pushLen = Math.hypot(pushX, pushZ);
      if (pushLen > 0.035) {
        return { near: true, normalX: pushX / pushLen, normalZ: pushZ / pushLen };
      }
    }
    return { near: false, normalX: 0, normalZ: 0 };
  }

  _startTurn(targetYaw, delta, { sharp = false } = {}) {
    const isBig = Math.abs(delta) >= 1.15;
    const wantLeft = delta > 0;
    const primaryList = isBig
      ? (wantLeft ? ['turnLeft90', 'turnLeft'] : ['turnRight90', 'turnRight'])
      : (wantLeft ? ['turnLeft', 'turnLeft90'] : ['turnRight', 'turnRight90']);
    const oppositeList = isBig
      ? (wantLeft ? ['turnRight90', 'turnRight'] : ['turnLeft90', 'turnLeft'])
      : (wantLeft ? ['turnRight', 'turnRight90'] : ['turnLeft', 'turnLeft90']);

    let slot = primaryList.find((s) => Boolean(this.actions[s])) || oppositeList.find((s) => Boolean(this.actions[s])) || null;
    if (slot) {
      const tmCheck = this._turnMetrics[slot];
      if (tmCheck && Math.abs(tmCheck.yawDelta) > 0.25 && tmCheck.yawDelta * delta < 0) {
        const matchAlt = oppositeList.find((s) => {
          const alt = this._turnMetrics[s];
          return this.actions[s] && alt && alt.yawDelta * delta > 0;
        });
        if (matchAlt) slot = matchAlt;
      }
    }
    const entry = slot ? this.actions[slot] : null;
    if (!entry) return false;

    const tm = this._turnMetrics[slot] || { yawDelta: 0, duration: entry.clip.duration || 0.6 };
    const clipDur = Math.max(tm.duration || entry.clip.duration || 0.6, 0.16);
    // Velocidade natural (1.0x) para deixar o turn/turn90 rolar inteiro sem cortar
    const turnRate = sharp ? (clipDur > 0.9 ? 1.25 : 1.05) : (clipDur > 1.15 ? 1.18 : 1.0);

    this._turnExitFadeActive = false;
    this._turnSlot = slot;
    this._turnStartYaw = this.yaw;
    this._turnTargetYaw = targetYaw;
    this._turnDeltaYaw = delta;
    this._turnTotalDur = clipDur / turnRate;
    this._turnElapsed = 0;
    this._runStraightTimer = 0;
    this._wasRunning = false;
    const ok = this._playOneShot('turn', slot, { fade: 0.06, timeScale: turnRate });
    if (ok) {
      this._oneShotLeft = this._turnTotalDur + 0.5;
    }
    return ok;
  }

  _playEnterCover() {
    const useAlt = this._coverVariant % 2 === 1 && Boolean(this.actions.standToCover2);
    this._coverVariant = (this._coverVariant + 1) % 2;
    const slot = useAlt ? 'standToCover2' : (this.actions.standToCover ? 'standToCover' : 'standToCover2');
    this._inCover = true;
    this._crouching = true;
    this._runStraightTimer = 0;
    this._isSprinting = false;
    this._turnExitFadeActive = false;
    if (slot && this.actions[slot]) {
      this._playOneShot('standToCover', slot, { fade: 0.14, timeScale: 1.15 });
    }
  }

  _playExitCover() {
    const wasAlt = this._coverVariant === 0 && Boolean(this.actions.coverToStand2);
    const slot = wasAlt ? 'coverToStand2' : (this.actions.coverToStand ? 'coverToStand' : 'coverToStand2');
    this._inCover = false;
    this._crouching = false;
    if (slot && this.actions[slot]) {
      this._playOneShot('coverToStand', slot, { fade: 0.12, timeScale: 1.25 });
    }
  }

  _getSlotCadenceBounds(slot) {
    if (slot === 'runFast') return [0.3, 1.78];
    if (slot === 'run') return [0.3, 1.66];
    if (slot === 'walk') return [0.3, 1.56];
    if (slot === 'strafeLeft' || slot === 'strafeRight') return [0.3, 1.55];
    return [0.3, 1.5];
  }

  _getSlotFallbackSpeed(slot) {
    if (slot === 'walk') return 1.9;
    if (slot === 'runFast') return 5.8;
    if (slot === 'strafeWalkLeft' || slot === 'strafeWalkRight') return 2.0;
    if (slot === 'strafeLeft' || slot === 'strafeRight') return 4.2;
    if (slot === 'crouchSneakLeft' || slot === 'crouchSneakRight') return 1.5;
    if (slot === 'coverSneakLeft' || slot === 'coverSneakRight') return 1.4;
    return 4.4;
  }

  _getSyncedMaxSpeed(slot, cfgSpeed) {
    const m = this._clipMetrics[slot];
    if (!m?.measured) return cfgSpeed;
    const [, maxCadence] = this._getSlotCadenceBounds(slot);
    return Math.min(cfgSpeed, m.naturalSpeed * maxCadence);
  }

  _computeLocomotionRate(slot, v) {
    const m = this._clipMetrics[slot];
    const nat = Math.max(m?.naturalSpeed || this._getSlotFallbackSpeed(slot), 0.3);
    const [minCadence, maxCadence] = this._getSlotCadenceBounds(slot);
    const rawRate = Math.max(v, 0.05) / nat;
    const cadence = THREE.MathUtils.clamp(rawRate, minCadence, maxCadence);
    const stride = THREE.MathUtils.clamp(rawRate / cadence, 0.85, 1.15);
    return { rawRate, cadence, stride, naturalSpeed: nat };
  }

  getLocomotionStats() {
    return {
      clipMetrics: this._clipMetrics,
      turnMetrics: this._turnMetrics,
      idleVariants: this._idleVariants,
      crouchIdleVariants: this._crouchIdleVariants,
      active: this._activeName,
      crouching: this._crouching,
      inCover: this._inCover,
      sprinting: this._isSprinting,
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
    this._clearOneShot();
    this._crouching = false;
    this._inCover = false;
    this._isSprinting = false;
    this._runStraightTimer = 0;
    this._turnExitFadeActive = false;
    this._previewAnim = state;
    this._idleTimer = 0;
    return this._playAction(state, { fade: 0.14, loop: true, timeScale: 1, force: true });
  }

  stopPreview() {
    this._previewAnim = null;
    this._clearOneShot();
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
    const isStrafeLocked = Boolean(input.isStrafing?.() || input.isBlocking?.());
    const isDiagonalInput = Math.abs(x) > 0 && Math.abs(z) > 0;
    const step = cfg.stepHeight ?? 0.45;
    this._movingIntent = len > 0;

    const obsCheck = this._detectNearObstacle(props, landmark, step);
    this._nearObstacle = obsCheck.near;

    if (input.consumeCrouchToggle?.() && this.grounded && this._dodgeTimer <= 0) {
      this._previewAnim = null;
      if (this._inCover) {
        this._playExitCover();
      } else if (this._crouching) {
        this._crouching = false;
      } else if (this._nearObstacle) {
        this._playEnterCover();
      } else {
        this._crouching = true;
        this._runStraightTimer = 0;
        this._isSprinting = false;
      }
    }
    if (input.consumeCoverToggle?.() && this.grounded && this._dodgeTimer <= 0) {
      this._previewAnim = null;
      if (this._inCover) {
        this._playExitCover();
      } else {
        this._playEnterCover();
      }
    }

    // Escalada natural para RunFast apos corrida continua (incluindo diagonais) ou duplo toque em W
    const canSprint = this.grounded && wantsRun && len > 0 && !this._crouching && !this._inCover && !isStrafeLocked && this._oneShotKind !== 'turn';
    if (canSprint) {
      this._runStraightTimer += dt;
    } else {
      this._runStraightTimer = 0;
    }
    this._isSprinting = canSprint && (Boolean(input.isSprintBoost?.()) || this._runStraightTimer >= 0.38);

    const rawBaseSpeed = this._inCover
      ? (cfg.coverSpeed ?? 1.9)
      : this._crouching
        ? (cfg.crouchSpeed ?? 2.1)
        : this._isSprinting
          ? (cfg.sprintSpeed ?? 9.2)
          : wantsRun
            ? cfg.runSpeed
            : cfg.walkSpeed;
    let moveSlot = wantsRun ? 'run' : 'walk';
    if (this._inCover) {
      moveSlot = x > 0 ? 'coverSneakRight' : 'coverSneakLeft';
    } else if (this._crouching) {
      moveSlot = x > 0 ? 'crouchSneakRight' : 'crouchSneakLeft';
    } else if (isStrafeLocked && x !== 0) {
      moveSlot = wantsRun
        ? (x < 0 ? 'strafeLeft' : 'strafeRight')
        : (x < 0 ? 'strafeWalkLeft' : 'strafeWalkRight');
    } else if (this._isSprinting && this.actions.runFast) {
      moveSlot = 'runFast';
    } else if (wantsRun && !this.actions.run && this.actions.runFast) {
      moveSlot = 'runFast';
    }
    const syncedCap = this._getSyncedMaxSpeed(moveSlot, rawBaseSpeed);
    const speed = isStrafeLocked && !this._crouching && !this._inCover ? Math.min(rawBaseSpeed * 0.92, syncedCap) : syncedCap;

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
      this._previewAnim = null;
      this._crouching = false;
      this._inCover = false;
      this._isSprinting = false;
      this._runStraightTimer = 0;
      this._turnExitFadeActive = false;
      if (this._oneShotKind === 'turn') {
        this.yaw = this._turnTargetYaw;
      }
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
    } else if (this._oneShotKind === 'turn' && this.grounded) {
      // Mantem os pes plantados no chao enquanto executa o giro completo no lugar
      const a = damp(22, dt);
      this.velocity.x += (0 - this.velocity.x) * a;
      this.velocity.z += (0 - this.velocity.z) * a;
      if (Math.hypot(this.velocity.x, this.velocity.z) < 0.05) {
        this.velocity.x = 0;
        this.velocity.z = 0;
      }
    } else if (len > 0) {
      const curH = Math.hypot(this.velocity.x, this.velocity.z);
      const dot = curH > 0.4 ? (this.velocity.x * dirX + this.velocity.z * dirZ) / curH : 1;
      const turnBoost = dot < 0.35 ? 1.35 : 1.0;
      const accelRate = (this.grounded ? 21 : 6.2) * turnBoost;
      const a = damp(accelRate, dt);
      this.velocity.x += (tx - this.velocity.x) * a;
      this.velocity.z += (tz - this.velocity.z) * a;
    } else {
      const decelRate = !this.grounded ? 2.8 : (this._oneShotKind === 'runStop' ? 10.5 : 22);
      const a = damp(decelRate, dt);
      this.velocity.x += (0 - this.velocity.x) * a;
      this.velocity.z += (0 - this.velocity.z) * a;
      if (this.grounded && Math.hypot(this.velocity.x, this.velocity.z) < 0.06) {
        this.velocity.x = 0;
        this.velocity.z = 0;
      }
    }

    // Anticipation: breve agachamento antes de decolar mantendo o input imediato
    const horizSpeedBeforeJump = Math.hypot(this.velocity.x, this.velocity.z);
    const canJump = (this.grounded || this._coyoteTimer > 0) && this._jumpWindup <= 0 && this._dodgeTimer <= 0;
    if (this._jumpBufferTimer > 0 && canJump) {
      const wasCrouched = this._crouching || this._inCover;
      this._previewAnim = null;
      this._crouching = false;
      this._inCover = false;
      this._turnExitFadeActive = false;
      if (this._oneShotKind === 'turn') {
        this.yaw = this._turnTargetYaw;
      }
      this._jumpBufferTimer = 0;
      this._coyoteTimer = 0;
      this._jumpWindup = horizSpeedBeforeJump > cfg.walkSpeed * 0.9 ? 0.032 : 0.045;
      this._squashVel = -1.2;
      if (horizSpeedBeforeJump > cfg.walkSpeed * 0.85 && this.actions.jumpRun) {
        this._playOneShot('jump', 'jumpRun', { fade: 0.1, timeScale: 1.05 });
      } else if (horizSpeedBeforeJump > 0.7 && this.actions.jump) {
        this._playOneShot('jump', 'jump', { fade: 0.1, timeScale: 1.0 });
      } else if ((wasCrouched || this._nearObstacle || (z > 0 && this._jumpUpToggle)) && this.actions.jumpUp) {
        this._jumpUpToggle = !this._jumpUpToggle;
        this._playOneShot('jump', 'jumpUp', { fade: 0.1, timeScale: 1.05 });
      } else if (this.actions.jumpIdle) {
        if (z > 0) this._jumpUpToggle = !this._jumpUpToggle;
        this._playOneShot('jump', 'jumpIdle', { fade: 0.1, timeScale: 1.0 });
      } else if (this.actions.jumpUp) {
        this._playOneShot('jump', 'jumpUp', { fade: 0.1, timeScale: 1.0 });
      } else if (this.actions.jump) {
        this._playOneShot('jump', 'jump', { fade: 0.1, timeScale: 1.0 });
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

    const prevPosX = pos.x;
    const prevPosZ = pos.z;
    this.velocity.y -= cfg.gravity * gravMult * dt;
    pos.addScaledVector(this.velocity, dt);

    props.resolveCollisions(pos, cfg.radius, step);
    landmark?.resolve?.(pos, cfg.radius);
    const wb = this.settings.windBoundary;
    const startR = wb?.startRadius ?? 175;
    const maxR = Math.min(wb?.maxRadius ?? 214, this.terrain.getHalfLimit() - 4);
    const distFromCenter = Math.hypot(pos.x, pos.z);
    if (distFromCenter > startR) {
      const span = Math.max(1, maxR - startR);
      const rawT = (distFromCenter - startR) / span;
      const windT = THREE.MathUtils.clamp(rawT, 0, 1);
      this.windStrength = windT * windT;
      const nx = pos.x / distFromCenter;
      const nz = pos.z / distFromCenter;
      const nowSec = performance.now() * 0.001;
      const gust = (Math.sin(nowSec * 2.4) * 0.65 + Math.sin(nowSec * 5.9 + 1.2) * 0.35) * 0.5 + 0.5;
      const overT = Math.max(0, rawT - 1);
      const basePush = wb?.pushSpeed ?? 18.0;
      const gustPush = wb?.gustStrength ?? 4.5;
      const pushMag = basePush * rawT * rawT + gustPush * windT * gust + overT * 36.0;
      const pushStep = Math.min(pushMag * dt, Math.max(0, distFromCenter - startR));
      pos.x -= nx * pushStep;
      pos.z -= nz * pushStep;

      const outwardVel = this.velocity.x * nx + this.velocity.z * nz;
      if (outwardVel > 0) {
        const headwindDrag = 1.4 * rawT + overT * 6.0;
        const cut = outwardVel * (1 - Math.exp(-headwindDrag * dt));
        this.velocity.x -= nx * cut;
        this.velocity.z -= nz * cut;
      }
      const windAccel = basePush * 0.25 * rawT * rawT + overT * 20.0;
      this.velocity.x -= nx * windAccel * dt;
      this.velocity.z -= nz * windAccel * dt;
    } else {
      this.windStrength = 0;
    }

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
    const actualGroundSpeed = Math.hypot(pos.x - prevPosX, pos.z - prevPosZ) / safeDt;
    this._smoothGroundSpeed += (actualGroundSpeed - this._smoothGroundSpeed) * damp(22, dt);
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
      const medDrop = this._airTime > 0.42 || this._minFallVelY < -8.0;
      if (hardDrop && this._movingIntent && horizSpeed > cfg.walkSpeed * 0.6 && this.actions.roll) {
        this._playOneShot('roll', 'roll', { fade: 0.1, timeScale: 1.15 });
      } else if ((hardDrop || medDrop) && this.actions.land) {
        this._playOneShot('land', 'land', { fade: 0.08, timeScale: hardDrop ? 1.05 : 1.35 });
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

    this._animate(
      dt, safeDt, horizSpeed, wantsRun, accelForward, props, step, floor - ground,
      { cameraYaw, x, z, dirX, dirZ, isStrafeLocked, isDiagonalInput, obsCheck, groundSpeed: this._smoothGroundSpeed }
    );
  }

  _animate(dt, safeDt, v, wantsRun, accelForward, props, step, floorOffset, ctx = {}) {
    const cfg = this.settings.player;
    const cameraYaw = ctx.cameraYaw ?? 0;
    const moveX = ctx.x ?? 0;
    const moveZ = ctx.z ?? 0;
    const dirX = ctx.dirX ?? 0;
    const dirZ = ctx.dirZ ?? 0;
    const isStrafeLocked = Boolean(ctx.isStrafeLocked);
    const obsCheck = ctx.obsCheck || { near: false, normalX: 0, normalZ: 0 };
    const groundSpeed = ctx.groundSpeed ?? v;
    const camFwdYaw = wrapAngle(cameraYaw + Math.PI);
    const hasMoveDir = Math.hypot(dirX, dirZ) > 0.1;
    const targetMoveYaw = hasMoveDir ? Math.atan2(dirX, dirZ) : this.yaw;

    const walkNatural = this._clipMetrics.walk?.naturalSpeed || 1.9;
    const moving = v > 0.28 || groundSpeed > 0.25;
    const running = wantsRun && !this._crouching && !this._inCover && v > Math.min(cfg.walkSpeed * 0.85, walkNatural * 1.15);
    // Strafe travado na camera apenas ao segurar Botao Direito ou R; diagonais livres correm na propria direcao
    const useStrafeOrient = this.grounded && !this._crouching && !this._inCover && this._dodgeTimer <= 0 && isStrafeLocked && (this._movingIntent || moving);

    if (this._movingIntent) {
      this._previewAnim = null;
    }

    // Detecta disparo de turn / turn90 a partir do parado ou inversao brusca
    const turnable =
      this.grounded &&
      !this._previewAnim &&
      !this._crouching &&
      !this._inCover &&
      !this._turnExitFadeActive &&
      this._dodgeTimer <= 0 &&
      this._oneShotKind !== 'turn' &&
      this._oneShotKind !== 'roll' &&
      this._oneShotKind !== 'jump' &&
      this._oneShotKind !== 'standToCover' &&
      this._oneShotKind !== 'coverToStand';

    if (turnable && this._movingIntent && hasMoveDir && !useStrafeOrient) {
      const delta = wrapAngle(targetMoveYaw - this.yaw);
      const absDelta = Math.abs(delta);
      const startingFromRest = !this._wasMoving && v < 2.2;
      const sharpReverse = this._wasMoving && v > 2.0 && absDelta >= 2.25;
      if ((startingFromRest && absDelta >= 0.48) || sharpReverse) {
        this._startTurn(targetMoveYaw, delta, { sharp: sharpReverse });
      }
    } else if (turnable && !this._movingIntent && isStrafeLocked) {
      const delta = wrapAngle(camFwdYaw - this.yaw);
      if (Math.abs(delta) >= 0.52) {
        this._startTurn(camFwdYaw, delta, { sharp: false });
      }
    }

    // Atualiza curva de giro completa (100%) e mantem o personagem virado para _turnTargetYaw ao sair
    this._prevYaw = this.yaw;
    let turnCompletedThisFrame = false;
    let turnExitFade = 0.16;
    if (this._oneShotKind === 'turn') {
      this._turnElapsed += dt;
      const p = THREE.MathUtils.clamp(this._turnElapsed / Math.max(this._turnTotalDur, 0.01), 0, 1);
      const clipYaw = this._sampleTurnClipYaw(this._turnSlot, p);
      this.yaw = wrapAngle(this._turnStartYaw + this._turnDeltaYaw * p - clipYaw);
      if (this._turnElapsed >= this._turnTotalDur) {
        turnCompletedThisFrame = true;
        turnExitFade = this._movingIntent ? 0.14 : 0.18;
        this._turnExitFadeActive = true;
        this._turnExitFadeTime = 0;
        this._turnExitFadeDur = turnExitFade;
        this._turnExitBakedYaw = this._sampleTurnClipYaw(this._turnSlot, 1.0);
        this._turnExitTargetYaw = this._turnTargetYaw;
        this._clearOneShot();
      }
    }
    if (this._turnExitFadeActive) {
      this._turnExitFadeTime += dt;
      const w = Math.min(1, this._turnExitFadeTime / Math.max(this._turnExitFadeDur, 0.01));
      this.yaw = wrapAngle(this._turnExitTargetYaw - (1 - w) * this._turnExitBakedYaw);
      if (w >= 1) {
        this.yaw = this._turnExitTargetYaw;
        this._turnExitFadeActive = false;
      }
    } else if (this._oneShotKind !== 'turn') {
      if (this._inCover && obsCheck.near && (this._movingIntent || moving)) {
        const wallYaw = Math.atan2(-obsCheck.normalX, -obsCheck.normalZ);
        this.yaw += wrapAngle(wallYaw - this.yaw) * damp(10, dt);
      } else if (useStrafeOrient) {
        this.yaw += wrapAngle(camFwdYaw - this.yaw) * damp(14, dt);
      } else if (moving && v > 0.3) {
        const target = Math.atan2(this.velocity.x, this.velocity.z);
        const turnSpeed = this._dodgeTimer > 0 ? 22 : (this._crouching ? 12 : 16);
        this.yaw += wrapAngle(target - this.yaw) * damp(turnSpeed, dt);
      }
    }

    if (moving) {
      const before = Math.sin(this.phase);
      this.phase += dt * (4 + v * 1.25);
      const silentOneShot = this._oneShotKind === 'roll' || this._oneShotKind === 'land' || this._oneShotKind === 'runStop' || this._oneShotKind === 'turn';
      if (this.grounded && !silentOneShot && before * Math.sin(this.phase) < 0) {
        this.stepped = true;
      }
    }

    const rawYawRate = wrapAngle(this.yaw - this._prevYaw) / safeDt;
    this._yawRate += (THREE.MathUtils.clamp(rawYawRate, -6, 6) - this._yawRate) * damp(14, dt);

    if (this._oneShotKind) {
      this._oneShotElapsed += dt;
      this._oneShotLeft -= dt;
      if (this._oneShotLeft <= 0) {
        const endedKind = this._oneShotKind;
        this._clearOneShot();
        if (endedKind === 'standToCover' && this._inCover && this._crouchIdleVariants.length > 0) {
          this._playAction(this._crouchIdleVariants[0], { fade: 0.18, loop: true, timeScale: 1 });
        }
      }
    }

    // Parada brusca de corrida -> RunStop
    if (this.grounded && this._movingIntent && running && !this._crouching && !this._inCover) {
      this._wasRunning = true;
    } else if (
      this.grounded &&
      !this._movingIntent &&
      this._wasRunning &&
      !this._crouching &&
      !this._inCover &&
      !this._oneShotKind &&
      !this._previewAnim &&
      this.actions.runStop
    ) {
      this._wasRunning = false;
      this._playOneShot('runStop', 'runStop', { fade: 0.1, timeScale: 1.18 });
    } else if (!this.grounded || (!this._movingIntent && v < 0.25)) {
      this._wasRunning = false;
    }

    if (this.mixer) {
      if (!this.grounded) {
        this._previewAnim = null;
        this._turnExitFadeActive = false;
        this._idleTimer = 0;
        const canSwitchToFall =
          this._oneShotKind !== 'jump' ||
          (this._airTime > 0.32 && this.velocity.y < -2.2);
        if (canSwitchToFall && this.actions.fall) {
          this._clearOneShot();
          this._playAction('fall', { fade: 0.24, loop: true, timeScale: 1 });
        }
      } else {
        const canInterrupt =
          this._oneShotKind === 'runStop' ||
          this._oneShotKind === 'idleVar' ||
          (this._oneShotKind === 'land' && this._oneShotElapsed > 0.16) ||
          (this._oneShotKind === 'coverToStand' && this._oneShotElapsed > 0.18) ||
          (this._oneShotKind === 'standToCover' && this._oneShotElapsed > 0.2) ||
          (this._oneShotKind === 'roll' && this._dodgeTimer <= 0 && this._oneShotElapsed > 0.38);

        const wantsMoveAnim = (this._movingIntent && (moving || turnCompletedThisFrame || this._turnExitFadeActive));
        if (wantsMoveAnim) {
          this._idleTimer = 0;
          if (!this._oneShotKind || canInterrupt) {
            this._clearOneShot();
            const fadeIn = turnCompletedThisFrame ? turnExitFade : 0.16;
            const syncSpeed = Math.max(groundSpeed, turnCompletedThisFrame ? 0.6 : 0.05);
            if (this._inCover) {
              if (moveX < 0) this._lastCoverSide = 'left';
              else if (moveX > 0) this._lastCoverSide = 'right';
              const slot = this._lastCoverSide === 'left'
                ? (this.actions.coverSneakLeft ? 'coverSneakLeft' : 'coverSneakRight')
                : (this.actions.coverSneakRight ? 'coverSneakRight' : 'coverSneakLeft');
              if (slot && this.actions[slot]) {
                const sync = this._computeLocomotionRate(slot, syncSpeed);
                this._targetStrideScale = 1;
                this._playAction(slot, { fade: 0.18, loop: true, timeScale: sync.cadence });
              }
            } else if (this._crouching) {
              if (moveX < 0) this._lastSneakSide = 'left';
              else if (moveX > 0) this._lastSneakSide = 'right';
              const slot = this._lastSneakSide === 'left'
                ? (this.actions.crouchSneakLeft ? 'crouchSneakLeft' : 'crouchSneakRight')
                : (this.actions.crouchSneakRight ? 'crouchSneakRight' : 'crouchSneakLeft');
              if (slot && this.actions[slot]) {
                const sync = this._computeLocomotionRate(slot, syncSpeed);
                this._targetStrideScale = 1;
                this._playAction(slot, { fade: 0.18, loop: true, timeScale: sync.cadence });
              }
            } else if (useStrafeOrient && moveX !== 0) {
              const strafeSlot = running
                ? (moveX < 0 ? 'strafeLeft' : 'strafeRight')
                : (moveX < 0 ? 'strafeWalkLeft' : 'strafeWalkRight');
              const fallbackSlot = running ? 'run' : 'walk';
              const slot = this.actions[strafeSlot] ? strafeSlot : fallbackSlot;
              const sync = this._computeLocomotionRate(slot, syncSpeed);
              this._targetStrideScale = sync.stride;
              this._playAction(slot, { fade: fadeIn, loop: true, timeScale: sync.cadence });
            } else if (useStrafeOrient && moveZ < 0 && moveX === 0) {
              const slot = running && this.actions.run ? 'run' : 'walk';
              const sync = this._computeLocomotionRate(slot, syncSpeed);
              this._targetStrideScale = 1;
              this._playAction(slot, { fade: fadeIn, loop: true, timeScale: -sync.cadence });
            } else if (this._isSprinting && this.actions.runFast) {
              const sync = this._computeLocomotionRate('runFast', syncSpeed);
              this._targetStrideScale = sync.stride;
              this._playAction('runFast', { fade: 0.2, loop: true, timeScale: sync.cadence });
            } else if (running && this.actions.run) {
              const sync = this._computeLocomotionRate('run', syncSpeed);
              this._targetStrideScale = sync.stride;
              this._playAction('run', { fade: fadeIn, loop: true, timeScale: sync.cadence });
            } else if (running && this.actions.runFast) {
              const sync = this._computeLocomotionRate('runFast', syncSpeed);
              this._targetStrideScale = sync.stride;
              this._playAction('runFast', { fade: fadeIn, loop: true, timeScale: sync.cadence });
            } else if (this.actions.walk) {
              const sync = this._computeLocomotionRate('walk', syncSpeed);
              this._targetStrideScale = sync.stride;
              this._playAction('walk', { fade: fadeIn, loop: true, timeScale: sync.cadence });
            } else if (this.actions.run) {
              const sync = this._computeLocomotionRate('run', syncSpeed);
              this._targetStrideScale = sync.stride;
              this._playAction('run', { fade: fadeIn, loop: true, timeScale: sync.cadence });
            }
          }
        } else if (this._previewAnim && this.actions[this._previewAnim]) {
          this._targetStrideScale = 1;
          if (this._activeName !== this._previewAnim) {
            this._playAction(this._previewAnim, { fade: 0.14, loop: true, timeScale: 1, force: true });
          }
        } else if (!this._oneShotKind) {
          this._targetStrideScale = 1;
          if (this._inCover || this._crouching) {
            if (this._crouchIdleVariants.length > 0) {
              const idleKey = this._crouchIdleVariants[0];
              if (this._activeName !== idleKey) {
                this._playAction(idleKey, { fade: 0.22, loop: true, timeScale: 1 });
              }
            } else {
              const poseKey = this._inCover
                ? (this.actions.standToCover ? 'standToCover' : 'coverSneakLeft')
                : (this.actions.crouchSneakLeft ? 'crouchSneakLeft' : 'standToCover');
              if (poseKey && this.actions[poseKey] && this._activeName !== poseKey) {
                this._playAction(poseKey, { fade: 0.2, loop: false, timeScale: 1 });
                const act = this.actions[poseKey].action;
                act.time = this._inCover ? Math.max(0, this.actions[poseKey].clip.duration - 0.02) : 0.05;
                act.paused = true;
              } else if (this._activeAction && this._activeName === poseKey) {
                this._activeAction.paused = true;
              }
            }
          } else if (this._activeName !== 'idle') {
            this._playAction('idle', { fade: turnCompletedThisFrame ? turnExitFade : 0.22, loop: true, timeScale: 1 });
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

      this._wasMoving = this._movingIntent;

      if (!this.grounded || this._oneShotKind) {
        this._targetStrideScale = 1;
      }

      // Acompanha de perto a velocidade real pos-colisao para eliminar deslize no chao
      if (this._activeAction && !this._oneShotKind) {
        const curRate = this._activeAction.getEffectiveTimeScale();
        const signFlip = curRate * this._targetTimeScale < 0;
        const nextRate = signFlip
          ? this._targetTimeScale
          : curRate + (this._targetTimeScale - curRate) * damp(28, dt);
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