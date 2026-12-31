import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clamp } from '../core/noise.js';

const UP = new THREE.Vector3(0, 1, 0);

const MODEL_PATH = './assets/models/player.glb';
const MODEL_TARGET_HEIGHT = 1.72;
const MODEL_YAW_OFFSET = 0;

export const WEAPON_TIERS = ['wood', 'iron', 'steel', 'legend'];

export const WEAPON_DEFS = {
  wood: { id: 'sword_wood', name: 'Espada de Madeira', path: './assets/weapons/sword_wood.glb', slot: 'right', damage: 20, targetLength: 1.02, gripFrac: 0.16 },
  iron: { id: 'sword_iron', name: 'Espada de Ferro', path: './assets/weapons/sword_iron.glb', slot: 'right', damage: 32, targetLength: 1.08, gripFrac: 0.16 },
  steel: { id: 'sword_steel', name: 'Espada de Aço', path: './assets/weapons/sword.glb', slot: 'right', damage: 45, targetLength: 1.12, gripFrac: 0.16 },
  legend: { id: 'sword_legend', name: 'Espada Lendária', path: './assets/weapons/sword_legend.glb', slot: 'right', damage: 70, targetLength: 1.18, gripFrac: 0.16 },
};

export const SHIELD_DEFS = {
  wood: { id: 'shield_wood', name: 'Escudo de Madeira', path: './assets/weapons/shield_wood.glb', slot: 'left', targetLength: 0.68 },
  iron: { id: 'shield_iron', name: 'Escudo de Ferro', path: './assets/weapons/shield_iron.glb', slot: 'left', targetLength: 0.72 },
  steel: { id: 'shield_steel', name: 'Escudo de Aço', path: './assets/weapons/shield_steel.glb', slot: 'left', targetLength: 0.76 },
  legend: { id: 'shield_legend', name: 'Escudo Lendário', path: './assets/weapons/shield_legend.glb', slot: 'left', targetLength: 0.80 },
};

const ONE_SHOT_STATES = new Set(['jump', 'runStop', 'roll', 'rollRun', 'slash', 'slash2', 'attack', 'slash3', 'impact', 'impact2']);
const DEFAULT_EQUIP_OFFSETS = {
  right: { pos: [0, 0.04, 0.02], rot: [Math.PI * 0.5, 0, 0], scale: 1.0 },
  left: { pos: [0, 0.05, 0.06], rot: [0, Math.PI * 0.5, 0], scale: 1.0 },
  back: { pos: [0, 0.14, -0.22], rot: [0, Math.PI, 0.35], scale: 1.0 },
};

function createContactShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 58);
  grad.addColorStop(0.0, 'rgba(12, 26, 14, 0.72)');
  grad.addColorStop(0.45, 'rgba(16, 32, 16, 0.42)');
  grad.addColorStop(0.78, 'rgba(16, 32, 16, 0.14)');
  grad.addColorStop(1.0, 'rgba(16, 32, 16, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class Player {
  constructor(scene, terrain, settings) {
    this.terrain = terrain;
    this.settings = settings;

    this.position = new THREE.Vector3(0, terrain.getHeight(0, 0), 0);
    this.velocity = new THREE.Vector3();
    this.facingYaw = Math.PI;
    this.grounded = true;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.walkCycle = 0;
    this.supportY = this.position.y;
    this.supportNormal = new THREE.Vector3(0, 1, 0);
    this.windStrength = 0;
    this._windTime = 0;
    this._stepVisualOffset = 0;

    this.group = new THREE.Group();
    this.bodyPivot = new THREE.Group();
    this.group.add(this.bodyPivot);

    this.fallbackGroup = new THREE.Group();
    this.bodyPivot.add(this.fallbackGroup);
    this._buildCharacter();

    this.model = null;
    this.mixer = null;
    this.actions = {};
    this.currentActionName = null;
    this._activeOneShot = null;
    this._combatStanceTimer = 0;
    this._combatIdleVariant = 'combatIdle';
    this._slashComboIndex = 0;
    this._slashComboResetTimer = 0;
    this._rollTimer = 0;
    this._rollDir = new THREE.Vector2(0, 1);
    this._rollCooldown = 0;
    this._wasSprintingTime = 0;
    this._lastLocomotion = 'idle';
    this.bones = {};
    this.equipped = { right: null, left: null, back: null };
    this.equippedTiers = { right: null, left: null };
    this._equippedMeshes = { right: null, left: null, back: null };
    this._pendingEquip = {};
    this._equipOffsets = {
      right: { pos: [...DEFAULT_EQUIP_OFFSETS.right.pos], rot: [...DEFAULT_EQUIP_OFFSETS.right.rot], scale: DEFAULT_EQUIP_OFFSETS.right.scale },
      left: { pos: [...DEFAULT_EQUIP_OFFSETS.left.pos], rot: [...DEFAULT_EQUIP_OFFSETS.left.rot], scale: DEFAULT_EQUIP_OFFSETS.left.scale },
      back: { pos: [...DEFAULT_EQUIP_OFFSETS.back.pos], rot: [...DEFAULT_EQUIP_OFFSETS.back.rot], scale: DEFAULT_EQUIP_OFFSETS.back.scale },
    };
    this._gltfLoader = new GLTFLoader();
    this._weaponCache = new Map();
    this._weaponLoadToken = { right: 0, left: 0 };
    this._loadModelAndAnimations();

    this._buildContactShadow(scene);
    this._initCombat(scene);

    this.group.position.copy(this.position);
    scene.add(this.group);
  }

  async _loadModelAndAnimations() {
    try {
      const charGltf = await this._gltfLoader.loadAsync(MODEL_PATH);
      const model = charGltf.scene;

      model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.isSkinnedMesh) {
            child.frustumCulled = false;
          }
        }
      });

      model.rotation.y = MODEL_YAW_OFFSET;
      model.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      box.getSize(size);

      if (Number.isFinite(size.y) && size.y > 0.001) {
        const scale = MODEL_TARGET_HEIGHT / size.y;
        model.scale.setScalar(scale);
        model.updateMatrixWorld(true);
      }

      const scaledBox = new THREE.Box3().setFromObject(model);
      if (Number.isFinite(scaledBox.min.y)) {
        model.position.y -= scaledBox.min.y;
      }
      model.updateMatrixWorld(true);

      this.model = model;
      this.bodyPivot.add(model);
      this.fallbackGroup.visible = false;
      this._detectEquipmentBones(model);
      this._attachSwordToRig();

      let hasPendingRight = false;
      let hasPendingLeft = false;
      for (const slot of ['right', 'left', 'back']) {
        if (this._pendingEquip[slot]) {
          if (slot === 'right') hasPendingRight = true;
          if (slot === 'left') hasPendingLeft = true;
          const { itemDef, templateScene } = this._pendingEquip[slot];
          delete this._pendingEquip[slot];
          this.equipItem(slot, itemDef, templateScene);
        }
      }

      if (!hasPendingRight) this.loadWeaponTier('right', 'wood');
      if (!hasPendingLeft) this.loadWeaponTier('left', 'wood');

      const allClips = charGltf.animations || [];
      this.allClipNames = allClips.map((c) => c.name);
      console.log('[Player] Clipes encontrados em player.glb:', this.allClipNames);

      if (allClips.length > 0) {
        this._stripHorizontalRootMotion(allClips);
        this.mixer = new THREE.AnimationMixer(model);
        this.mixer.addEventListener('finished', (e) => this._onActionFinished(e));

        const norm = (s) => (s || '')
          .replace(/^.*\|/, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '');

        const specs = [
          { state: 'idle', exact: ['idle', 'neutral_idle', 'breathing_idle', 'standing_idle', 'idle_a'], inc: ['idle'], exc: ['combat', 'sword', 'shield', 'jump', 'fall', 'long', '2', 'b'] },
          { state: 'combatIdle', exact: ['combatidle', 'combat_idle', 'idle_combat', 'sword_and_shield_idle', 'sword_idle'], inc: ['combat_idle', 'combatidle', 'sword_and_shield_idle'], exc: ['long', '2', 'b'] },
          { state: 'combatIdleLong', exact: ['combatidlelong', 'combat_idle_long', 'combatidle2', 'combat_idle_2', 'sword_and_shield_idle_2', 'idle_2', 'idle2'], inc: ['combatidlelong', 'idle_long', 'combat_idle_2'], exc: ['jump', 'fall'] },
          { state: 'walk', exact: ['walk', 'walking', 'sword_and_shield_walk', 'walking_a'], inc: ['walk'], exc: ['back', 'left', 'right', 'strafe', 'stop'] },
          { state: 'walkBack', exact: ['walkback', 'walk_back', 'walking_backwards', 'walk_backward', 'sword_and_shield_walk_backwards'], inc: ['back', 'backward'], exc: ['run', 'roll'] },
          { state: 'strafeLeft', exact: ['strafeleft', 'strafe_left', 'left_strafe', 'walk_left'], inc: ['strafe_left', 'left_strafe', 'walk_left'], exc: ['right'] },
          { state: 'strafeRight', exact: ['straferight', 'strafe_right', 'right_strafe', 'walk_right'], inc: ['strafe_right', 'right_strafe', 'walk_right'], exc: ['left'] },
          { state: 'run', exact: ['run', 'running', 'sword_and_shield_run', 'sprint', 'fast_run', 'running_a'], inc: ['run', 'sprint'], exc: ['stop', 'roll', 'jump', 'back'] },
          { state: 'runStop', exact: ['runstop', 'run_stop', 'run_to_stop', 'stop_running', 'sword_and_shield_run_to_stop'], inc: ['run_stop', 'runstop', 'to_stop', 'stop'], exc: ['roll'] },
          { state: 'jump', exact: ['jump', 'jumping', 'jump_start', 'sword_and_shield_jump'], inc: ['jump'], exc: ['idle', 'fall', 'land'] },
          { state: 'fall', exact: ['fall', 'falling', 'falling_idle', 'jump_idle', 'in_air'], inc: ['fall', 'in_air', 'jump_idle'], exc: [] },
          { state: 'rollRun', exact: ['rollrun', 'roll_run', 'run_roll', 'running_roll', 'sprint_to_roll', 'dive_roll', 'sprinting_forward_roll'], inc: ['rollrun', 'roll_run', 'run_roll', 'running_roll', 'sprint_to_roll', 'dive_roll'], exc: [] },
          { state: 'roll', exact: ['roll', 'dodge_roll', 'dodge', 'sword_and_shield_roll'], inc: ['roll', 'dodge'], exc: ['run'] },
          { state: 'slash', exact: ['slash', 'slash_1', 'slash1', 'sword_and_shield_slash'], inc: ['slash'], exc: ['2', '3'] },
          { state: 'slash2', exact: ['slash2', 'slash_2', 'sword_and_shield_slash_2'], inc: ['slash_2', 'slash2'], exc: ['3'] },
          { state: 'attack', exact: ['attack', 'attack_1', 'attack1', 'sword_and_shield_attack', 'slash3', 'slash_3'], inc: ['attack', 'slash3', 'slash_3'], exc: [] },
          { state: 'impact', exact: ['impact', 'impact_1', 'impact1', 'hit', 'sword_and_shield_impact'], inc: ['impact', 'hit'], exc: ['2'] },
          { state: 'impact2', exact: ['impact2', 'impact_2', 'hit_2', 'hit2', 'sword_and_shield_impact_2'], inc: ['impact2', 'impact_2', 'hit2', 'hit_2'], exc: [] },
        ];

        const used = new Set();
        const clipMap = {};

        // Passada 1: match exato normalizado (evita colisoes como Idle vs CombatIdle)
        for (const spec of specs) {
          const found = allClips.find((c) => !used.has(c) && spec.exact.includes(norm(c.name)));
          if (found) {
            used.add(found);
            clipMap[spec.state] = found;
          }
        }

        // Passada 2: fallback por substring apenas para estados ainda nao preenchidos
        for (const spec of specs) {
          if (clipMap[spec.state]) continue;
          const found = allClips.find((c) => {
            if (used.has(c)) return false;
            const n = norm(c.name);
            return spec.inc.some((inc) => n.includes(inc)) && !spec.exc.some((ex) => n.includes(ex));
          });
          if (found) {
            used.add(found);
            clipMap[spec.state] = found;
          }
        }

        const mappedLog = {};
        for (const [state, clip] of Object.entries(clipMap)) {
          const action = this.mixer.clipAction(clip);
          if (ONE_SHOT_STATES.has(state)) {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = state === 'jump';
          } else {
            action.setLoop(THREE.LoopRepeat, Infinity);
          }
          this.actions[state] = action;
          mappedLog[state] = clip.name;
        }

        if (!this.actions.idle && this.actions.combatIdle) this.actions.idle = this.actions.combatIdle;
        if (!this.actions.combatIdle && this.actions.idle) this.actions.combatIdle = this.actions.idle;
        if (!this.actions.fall && this.actions.jump) this.actions.fall = this.actions.jump;
        if (!this.actions.roll && this.actions.rollRun) this.actions.roll = this.actions.rollRun;
        if (!this.actions.rollRun && this.actions.roll) this.actions.rollRun = this.actions.roll;

        const unmapped = allClips.filter((c) => !used.has(c)).map((c) => c.name);
        console.log('[Player] Estados mapeados:', mappedLog);
        if (unmapped.length > 0) console.log('[Player] Clipes não mapeados:', unmapped);
        this._playAction('idle', 0.0, 1.0);
      }
    } catch (err) {
      console.error('[Player] Erro ao carregar player.glb / animações:', err);
    }
  }

  _stripHorizontalRootMotion(clips) {
    const hips = this.bones.hips;
    if (!hips || !hips.parent) return;

    const parentQuat = new THREE.Quaternion();
    const parentScale = new THREE.Vector3(1, 1, 1);
    hips.parent.getWorldQuaternion(parentQuat);
    hips.parent.getWorldScale(parentScale);

    // Detecta qual eixo local do Hips corresponde ao eixo vertical do mundo (Y)
    const axes = [
      new THREE.Vector3(1, 0, 0).applyQuaternion(parentQuat),
      new THREE.Vector3(0, 1, 0).applyQuaternion(parentQuat),
      new THREE.Vector3(0, 0, 1).applyQuaternion(parentQuat),
    ];
    let upIdx = 1;
    let bestDot = -1;
    for (let i = 0; i < 3; i++) {
      const d = Math.abs(axes[i].y);
      if (d > bestDot) {
        bestDot = d;
        upIdx = i;
      }
    }
    const horizAxes = [0, 1, 2].filter((i) => i !== upIdx);
    const scaleArr = [Math.abs(parentScale.x) || 1, Math.abs(parentScale.y) || 1, Math.abs(parentScale.z) || 1];
    const stripped = [];

    for (const clip of clips) {
      for (const track of clip.tracks) {
        if (!track.name.endsWith('.position')) continue;
        const lower = track.name.toLowerCase();
        if (!/(^|[\/:|_])(mixamorig\d*:?)?(hips|pelvis)\.position$/.test(lower)) continue;
        const vals = track.values;
        if (!vals || vals.length < 6) continue;
        let modified = false;
        for (const ax of horizAxes) {
          let minV = vals[ax];
          let maxV = vals[ax];
          for (let i = ax; i < vals.length; i += 3) {
            if (vals[i] < minV) minV = vals[i];
            if (vals[i] > maxV) maxV = vals[i];
          }
          const worldRange = (maxV - minV) * scaleArr[ax];
          if (worldRange > 0.25) {
            const anchor = vals[ax];
            for (let i = ax; i < vals.length; i += 3) {
              vals[i] = anchor;
            }
            modified = true;
          }
        }
        if (modified) stripped.push(clip.name);
      }
    }
    if (stripped.length > 0) {
      console.log('[Player] Root motion horizontal travado em:', [...new Set(stripped)]);
    }
  }

  _onActionFinished(e) {
    const finishedAction = e.action;
    if (!this._activeOneShot) return;
    if (this.actions[this._activeOneShot] === finishedAction) {
      const prev = this._activeOneShot;
      this._activeOneShot = null;
      if (prev === 'roll' || prev === 'rollRun') {
        this._rollTimer = 0;
      }
    }
  }

  _playAction(name, fadeDuration = 0.18, timeScale = 1.0, forceRestart = false) {
    if (!this.mixer) return;
    const nextAction = this.actions[name];
    if (!nextAction) return;

    const prevAction = this.currentActionName ? this.actions[this.currentActionName] : null;
    if (!forceRestart && (this.currentActionName === name || (prevAction && prevAction === nextAction && nextAction.isRunning()))) {
      nextAction.setEffectiveTimeScale(timeScale);
      return;
    }

    nextAction.reset();
    nextAction.enabled = true;
    nextAction.setEffectiveTimeScale(timeScale);
    nextAction.setEffectiveWeight(1);
    nextAction.play();

    if (prevAction && prevAction !== nextAction) {
      if (fadeDuration > 0) {
        prevAction.crossFadeTo(nextAction, fadeDuration, false);
      } else {
        prevAction.stop();
      }
      for (const act of Object.values(this.actions)) {
        if (act !== nextAction && act !== prevAction && act.isRunning()) {
          act.fadeOut(Math.max(0.05, fadeDuration));
        }
      }
    }

    this.currentActionName = name;
  }

  _playOneShot(name, fadeDuration = 0.1, timeScale = 1.0) {
    if (!this.mixer || !this.actions[name]) return false;
    this._activeOneShot = name;
    this._playAction(name, fadeDuration, timeScale, true);
    return true;
  }

  playImpact() {
    const candidates = ['impact', 'impact2'].filter((k) => Boolean(this.actions[k]));
    if (candidates.length === 0) return false;
    this._impactToggle = !this._impactToggle;
    const chosen = candidates[this._impactToggle ? 0 : Math.min(1, candidates.length - 1)];
    this._combatStanceTimer = 8.0;
    this._attackTimer = 0;
    this._attackHitPending = false;
    return this._playOneShot(chosen, 0.08, 1.0);
  }

  triggerRoll(dirX, dirZ, isRunning = false) {
    if (!this.grounded || this._rollTimer > 0 || this._rollCooldown > 0) return false;
    let dx = dirX;
    let dz = dirZ;
    const len = Math.hypot(dx, dz);
    if (len > 0.001) {
      dx /= len;
      dz /= len;
    } else {
      dx = Math.sin(this.facingYaw);
      dz = Math.cos(this.facingYaw);
    }

    this._rollDir.set(dx, dz);
    this._rollIsRun = Boolean(isRunning && len > 0.001 && this.actions.rollRun);
    const state = this._rollIsRun ? 'rollRun' : (this.actions.roll ? 'roll' : 'rollRun');
    const clipDur = this.actions[state]?.getClip?.()?.duration || 0.68;
    this._rollTimer = clamp(clipDur * 0.85, 0.44, 0.98);
    this._rollCooldown = this._rollTimer + 0.16;
    this._attackTimer = 0;
    this._attackHitPending = false;
    this.facingYaw = Math.atan2(dx, dz);
    this._playOneShot(state, 0.09, 1.08);
    return true;
  }

  previewAnimation(state) {
    if (!this.mixer || !this.actions[state]) return false;
    if (ONE_SHOT_STATES.has(state)) {
      if (state === 'roll' || state === 'rollRun') {
        this._rollCooldown = 0;
        this._rollTimer = 0;
        return this.triggerRoll(Math.sin(this.facingYaw), Math.cos(this.facingYaw), state === 'rollRun');
      }
      return this._playOneShot(state, 0.1, 1.0);
    }
    this._activeOneShot = null;
    if (state === 'combatIdle' || state === 'combatIdleLong') {
      this._combatStanceTimer = 10.0;
      this._combatIdleVariant = state;
    } else if (state === 'idle') {
      this._combatStanceTimer = 0;
    }
    this._playAction(state, 0.16, 1.0, true);
    return true;
  }

  _detectEquipmentBones(model) {
    this.bones = {};
    const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const isFinger = (n) => n.includes('index') || n.includes('middle') || n.includes('ring') || n.includes('pinky') || n.includes('thumb');
    const matchExact = (n, list) => list.includes(n);

    model.traverse((obj) => {
      const n = norm(obj.name);
      if (!n) return;
      if (!this.bones.right && matchExact(n, ['mixamorigrighthand', 'righthand', 'handslotr', 'handr'])) {
        this.bones.right = obj;
      }
      if (!this.bones.left && matchExact(n, ['mixamoriglefthand', 'lefthand', 'handslotl', 'handl'])) {
        this.bones.left = obj;
      }
      if (!this.bones.leftForeArm && matchExact(n, ['mixamorigleftforearm', 'leftforearm'])) {
        this.bones.leftForeArm = obj;
      }
      if (!this.bones.back && matchExact(n, ['mixamorigspine2', 'spine2', 'mixamorigspine1', 'chest', 'upperchest', 'torso'])) {
        this.bones.back = obj;
      }
      if (!this.bones.hips && matchExact(n, ['mixamorighips', 'hips', 'pelvis'])) {
        this.bones.hips = obj;
      }
    });

    if (!this.bones.right || !this.bones.left || !this.bones.back || !this.bones.hips) {
      model.traverse((obj) => {
        const n = norm(obj.name);
        if (!n) return;
        if (!this.bones.right && !isFinger(n) && (n.includes('righthand') || n.includes('handr'))) {
          this.bones.right = obj;
        }
        if (!this.bones.left && !isFinger(n) && (n.includes('lefthand') || n.includes('handl'))) {
          this.bones.left = obj;
        }
        if (!this.bones.back && n.includes('spine')) {
          this.bones.back = obj;
        }
        if (!this.bones.hips && (n.includes('hips') || n.includes('pelvis'))) {
          this.bones.hips = obj;
        }
      });
    }

    console.log('[Player] Ossos detectados:', {
      right: this.bones.right?.name || 'fallback',
      left: this.bones.left?.name || 'fallback',
      back: this.bones.back?.name || 'fallback',
      hips: this.bones.hips?.name || 'não encontrado',
    });
  }

  _getBoneInvScale(bone) {
    if (!bone || !this.model) return 1;
    bone.updateWorldMatrix(true, false);
    const ws = new THREE.Vector3(1, 1, 1);
    bone.getWorldScale(ws);
    const avg = (Math.abs(ws.x) + Math.abs(ws.y) + Math.abs(ws.z)) / 3;
    return avg > 0.0001 ? 1 / avg : 1;
  }

  _normalizeWeaponTemplate(rawScene, itemDef) {
    const root = new THREE.Group();
    const inner = rawScene.clone(true);
    inner.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    root.add(inner);
    root.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(inner);
    const size = new THREE.Vector3();
    box.getSize(size);

    const maxDim = Math.max(size.x, size.y, size.z);
    const targetLength = itemDef.targetLength ?? (itemDef.slot === 'left' ? 0.72 : 1.08);
    if (Number.isFinite(maxDim) && maxDim > 0.0001) {
      inner.scale.multiplyScalar(targetLength / maxDim);
      inner.updateMatrixWorld(true);
    }

    if (itemDef.slot === 'right') {
      if (size.x > size.y && size.x >= size.z) {
        inner.rotation.z += Math.PI * 0.5;
      } else if (size.z > size.y && size.z >= size.x) {
        inner.rotation.x -= Math.PI * 0.5;
      }
      inner.updateMatrixWorld(true);
    }

    const alignedBox = new THREE.Box3().setFromObject(inner);
    const alignedCenter = new THREE.Vector3();
    alignedBox.getCenter(alignedCenter);
    inner.position.x -= alignedCenter.x;
    inner.position.z -= alignedCenter.z;

    if (itemDef.slot === 'right') {
      const gripFrac = itemDef.gripFrac ?? 0.16;
      inner.position.y -= alignedBox.min.y + targetLength * gripFrac;
    } else {
      inner.position.y -= alignedCenter.y;
    }
    return root;
  }

  async loadWeaponTier(slot, tier) {
    const defs = slot === 'left' ? SHIELD_DEFS : WEAPON_DEFS;
    const def = defs[tier];
    if (!def) return null;

    const token = (this._weaponLoadToken[slot] || 0) + 1;
    this._weaponLoadToken[slot] = token;

    try {
      let template = this._weaponCache.get(def.id);
      if (!template) {
        const gltf = await this._gltfLoader.loadAsync(def.path);
        template = this._normalizeWeaponTemplate(gltf.scene, def);
        this._weaponCache.set(def.id, template);
      }
      if (this._weaponLoadToken[slot] !== token) return def;

      this.equipItem(slot, def, template, { preNormalized: true });
      this.equippedTiers[slot] = tier;
      if (slot === 'right' && this.settings?.combat && Number.isFinite(def.damage)) {
        this.settings.combat.damage = def.damage;
      }
      this.onEquipChange?.(slot, def, tier);
      return def;
    } catch (err) {
      console.error(`[Player] Erro ao carregar ${def.path}:`, err);
      return null;
    }
  }

  async cycleWeaponTier(slot) {
    const current = this.equippedTiers[slot];
    const idx = current ? WEAPON_TIERS.indexOf(current) : -1;
    const nextTier = WEAPON_TIERS[(idx + 1) % WEAPON_TIERS.length];
    return this.loadWeaponTier(slot, nextTier);
  }

  setEquipOffset(slot, { pos, rot, scale } = {}) {
    const off = this._equipOffsets[slot];
    if (!off) return;
    if (pos) off.pos = [...pos];
    if (rot) off.rot = [...rot];
    if (typeof scale === 'number') off.scale = scale;

    const holder = this._equippedMeshes[slot];
    if (!holder) return;
    const bone = this.bones[slot];
    if (bone) {
      const invScale = this._getBoneInvScale(bone);
      holder.scale.setScalar(off.scale * invScale);
      holder.position.set(off.pos[0] * invScale, off.pos[1] * invScale, off.pos[2] * invScale);
      holder.rotation.set(off.rot[0], off.rot[1], off.rot[2]);
    }
  }

  unequipSlot(slot) {
    const prev = this._equippedMeshes[slot];
    if (prev && prev.parent) {
      prev.parent.remove(prev);
    }
    this._equippedMeshes[slot] = null;
    this.equipped[slot] = null;
    if (slot === 'right' || slot === 'left') this.equippedTiers[slot] = null;
    delete this._pendingEquip[slot];
    if (slot === 'right' && this.swordGroup) {
      this.swordGroup.visible = Boolean(this.settings?.combat?.enabled);
    }
    this.onEquipChange?.(slot, null, null);
  }

  equipItem(slot, itemDef, templateScene, options = {}) {
    if (!slot || !itemDef || !templateScene) return;
    if (!this.model) {
      this._pendingEquip[slot] = { itemDef, templateScene };
      this.equipped[slot] = itemDef.id;
      return;
    }
    this.unequipSlot(slot);

    const holder = new THREE.Group();
    const clone = options.preNormalized
      ? templateScene.clone(true)
      : this._normalizeWeaponTemplate(templateScene, { ...itemDef, slot });
    holder.add(clone);

    const bone = this.bones[slot];
    const off = this._equipOffsets[slot] || DEFAULT_EQUIP_OFFSETS[slot] || { pos: [0, 0, 0], rot: [0, 0, 0], scale: 1 };
    const baseScale = itemDef.equipScale ?? off.scale ?? 1.0;
    const pos = itemDef.equipPos ?? off.pos;
    const rot = itemDef.equipRot ?? off.rot;

    if (bone) {
      const invScale = this._getBoneInvScale(bone);
      holder.scale.setScalar(baseScale * invScale);
      holder.position.set(pos[0] * invScale, pos[1] * invScale, pos[2] * invScale);
      holder.rotation.set(rot[0], rot[1], rot[2]);
      bone.add(holder);
    } else {
      holder.scale.setScalar(baseScale);
      if (slot === 'right') {
        holder.position.set(0.36, 0.86, 0.2);
        holder.rotation.set(rot[0], rot[1], rot[2]);
      } else if (slot === 'left') {
        holder.position.set(-0.36, 0.86, 0.2);
        holder.rotation.set(rot[0], rot[1], rot[2]);
      } else {
        holder.position.set(0, 1.02, -0.24);
        holder.rotation.set(rot[0], rot[1], rot[2]);
      }
      this.bodyPivot.add(holder);
    }

    this._equippedMeshes[slot] = holder;
    this.equipped[slot] = itemDef.id;
    if (slot === 'right' && this.swordGroup) {
      this.swordGroup.visible = false;
    }
  }

  _buildCharacter() {
    const tunicMat = new THREE.MeshStandardMaterial({ color: 0xadd8e6, roughness: 0.78 });
    const tunicDarkMat = new THREE.MeshStandardMaterial({ color: 0x14692b, roughness: 0.85 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c7a5, roughness: 0.68 });
    const leatherMat = new THREE.MeshStandardMaterial({ color: 0x6f4324, roughness: 0.82 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x4b2c17, roughness: 0.88 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x3b4d3e, roughness: 0.88 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf2c94c, roughness: 0.35, metalness: 0.65 });
    const bedrollMat = new THREE.MeshStandardMaterial({ color: 0xb99d73, roughness: 0.92 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x5d3d20, roughness: 0.86 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1e1a18 });

    const cast = (mesh) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    };

    // Pernas e botas articuladas (frente do personagem em +Z)
    this.leftLeg = this._buildLeg(pantsMat, bootMat, leatherMat, cast);
    this.leftLeg.position.set(-0.125, 0.56, 0);
    this.rightLeg = this._buildLeg(pantsMat, bootMat, leatherMat, cast);
    this.rightLeg.position.set(0.125, 0.56, 0);
    this.fallbackGroup.add(this.leftLeg, this.rightLeg);

    // Tronco mais suave com saia da túnica e cinto
    const torso = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.25, 0.52, 12), tunicMat));
    torso.scale.set(1.06, 1.0, 0.82);
    torso.position.set(0, 0.86, 0);
    this.fallbackGroup.add(torso);

    const skirt = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.31, 0.26, 12), tunicDarkMat));
    skirt.scale.set(1.05, 1.0, 0.84);
    skirt.position.set(0, 0.57, 0);
    this.fallbackGroup.add(skirt);

    const collar = cast(new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.042, 8, 16), tunicDarkMat));
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 1.11, 0);
    this.fallbackGroup.add(collar);

    const belt = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.255, 0.075, 12), leatherMat));
    belt.scale.set(1.06, 1.0, 0.84);
    belt.position.set(0, 0.71, 0);
    this.fallbackGroup.add(belt);

    const buckle = cast(new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.078, 0.045), goldMat));
    buckle.position.set(0, 0.71, 0.215);
    this.fallbackGroup.add(buckle);

    // Alça transversal da mochila
    const strap = cast(new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.025, 6, 18), leatherMat));
    strap.rotation.set(0.18, 0.2, 0.62);
    strap.scale.set(1.0, 1.18, 0.92);
    strap.position.set(0, 0.92, 0.0);
    this.fallbackGroup.add(strap);

    // Mochila arredondada nas costas (-Z) com colchonete enrolado em cima
    const packGroup = new THREE.Group();
    packGroup.position.set(0, 0.9, -0.22);

    const packBody = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.135, 0.2, 6, 10), leatherMat));
    packBody.scale.set(1.38, 1.0, 0.72);
    packGroup.add(packBody);

    const bedroll = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.36, 10), bedrollMat));
    bedroll.rotation.z = Math.PI / 2;
    bedroll.position.set(0, 0.21, -0.01);
    packGroup.add(bedroll);

    const clasp = cast(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.065, 0.04), goldMat));
    clasp.position.set(0, 0.04, -0.1);
    packGroup.add(clasp);

    this.fallbackGroup.add(packGroup);
    this.packGroup = packGroup;

    // Ombros arredondados + braços articulados fora do tronco
    this.leftArm = this._buildArm(tunicMat, skinMat, leatherMat, cast, -1);
    this.leftArm.position.set(-0.275, 1.07, 0);
    this.rightArm = this._buildArm(tunicMat, skinMat, leatherMat, cast, 1);
    this.rightArm.position.set(0.275, 1.07, 0);
    this.fallbackGroup.add(this.leftArm, this.rightArm);

    // Cabeça e chapéu pontudo estilizado
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 1.32, 0);

    const neck = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.12, 8), skinMat));
    neck.position.set(0, -0.18, 0);
    this.headGroup.add(neck);

    const head = cast(new THREE.Mesh(new THREE.SphereGeometry(0.225, 16, 14), skinMat));
    head.scale.set(1.0, 1.03, 0.98);
    this.headGroup.add(head);

    // Olhos frontais (+Z) e orelhas sutis
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), eyeMat);
      eye.position.set(side * 0.078, 0.018, 0.205);
      this.headGroup.add(eye);

      const ear = cast(new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), skinMat));
      ear.scale.set(0.55, 0.9, 0.7);
      ear.position.set(side * 0.225, 0.0, -0.01);
      this.headGroup.add(ear);
    }

    // Franja sob o chapéu
    const hair = cast(new THREE.Mesh(new THREE.SphereGeometry(0.215, 14, 10), hairMat));
    hair.scale.set(1.04, 0.62, 1.02);
    hair.position.set(0, 0.11, -0.02);
    this.headGroup.add(hair);

    // Chapéu pontudo caído levemente para trás
    const brim = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.305, 0.055, 14), tunicDarkMat));
    brim.position.set(0, 0.145, -0.01);
    brim.rotation.x = -0.12;
    this.headGroup.add(brim);

    const hatCone = cast(new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.44, 12), tunicMat));
    hatCone.position.set(0, 0.34, -0.09);
    hatCone.rotation.x = -0.34;
    this.headGroup.add(hatCone);

    this.fallbackGroup.add(this.headGroup);
  }

  _buildArm(tunicMat, skinMat, cuffMat, cast, side) {
    const pivot = new THREE.Group();

    const shoulder = cast(new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), tunicMat));
    pivot.add(shoulder);

    const upperArm = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.16, 5, 8), tunicMat));
    upperArm.position.set(side * 0.025, -0.14, 0);
    pivot.add(upperArm);

    const cuff = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.06, 0.06, 8), cuffMat));
    cuff.position.set(side * 0.032, -0.27, 0);
    pivot.add(cuff);

    const forearm = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.14, 5, 8), skinMat));
    forearm.position.set(side * 0.035, -0.37, 0.018);
    forearm.rotation.x = -0.12;
    pivot.add(forearm);

    const hand = cast(new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 8), skinMat));
    hand.position.set(side * 0.038, -0.47, 0.036);
    pivot.add(hand);

    pivot.rotation.z = side * -0.16;
    return pivot;
  }

  _buildLeg(pantsMat, bootMat, cuffMat, cast) {
    const pivot = new THREE.Group();

    const thigh = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.18, 5, 8), pantsMat));
    thigh.position.set(0, -0.16, 0);
    pivot.add(thigh);

    const bootCuff = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.082, 0.08, 10), cuffMat));
    bootCuff.position.set(0, -0.31, 0);
    pivot.add(bootCuff);

    const bootShaft = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.084, 0.17, 10), bootMat));
    bootShaft.position.set(0, -0.42, 0);
    pivot.add(bootShaft);

    const foot = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.12, 5, 8), bootMat));
    foot.rotation.x = Math.PI / 2;
    foot.scale.set(1.05, 1.0, 0.72);
    foot.position.set(0, -0.51, 0.055);
    pivot.add(foot);

    return pivot;
  }

  _buildContactShadow(scene) {
    const geometry = new THREE.PlaneGeometry(1.18, 1.18);
    geometry.rotateX(-Math.PI / 2);

    const material = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    this.contactShadow = new THREE.Mesh(geometry, material);
    this.contactShadow.renderOrder = 2;
    scene.add(this.contactShadow);
  }

  setVisible(visible) {
    this.group.visible = visible;
    this.contactShadow.visible = visible;
  }

  update(dt, input, cameraYaw, props) {
    const cfg = this.settings.player;
    const axes = input.getMoveAxes();
    const isMoving = axes.x !== 0 || axes.z !== 0;

    // Direção baseada no yaw atual da câmera
    const forwardX = -Math.sin(cameraYaw);
    const forwardZ = -Math.cos(cameraYaw);
    const rightX = Math.cos(cameraYaw);
    const rightZ = -Math.sin(cameraYaw);

    let moveX = forwardX * axes.z + rightX * axes.x;
    let moveZ = forwardZ * axes.z + rightZ * axes.x;
    const moveLen = Math.hypot(moveX, moveZ);
    if (moveLen > 0.0001) {
      moveX /= moveLen;
      moveZ /= moveLen;
    }

    this._rollCooldown = Math.max(0, this._rollCooldown - dt);
    this._combatStanceTimer = Math.max(0, this._combatStanceTimer - dt);
    if (this._slashComboResetTimer > 0) {
      this._slashComboResetTimer = Math.max(0, this._slashComboResetTimer - dt);
      if (this._slashComboResetTimer === 0) this._slashComboIndex = 0;
    }

    const isRunning = input.isRunning();
    const wantsRoll = input.consumeRoll ? input.consumeRoll() : false;
    if (wantsRoll && this.grounded) {
      this.triggerRoll(moveX, moveZ, isRunning);
    }

    if (this._rollTimer > 0) {
      this._rollTimer = Math.max(0, this._rollTimer - dt);
      const rollSpeed = this._rollIsRun ? cfg.runSpeed * 1.15 : cfg.runSpeed * 0.92;
      this.velocity.x = this._rollDir.x * rollSpeed;
      this.velocity.z = this._rollDir.y * rollSpeed;
      if (this._rollTimer === 0 && (this._activeOneShot === 'roll' || this._activeOneShot === 'rollRun')) {
        this._activeOneShot = null;
      }
    } else {
      const maxSpeed = isRunning ? cfg.runSpeed : cfg.walkSpeed;
      const targetVx = moveX * maxSpeed;
      const targetVz = moveZ * maxSpeed;
      const accel = this.grounded ? 14 : 6.5;
      const blend = 1 - Math.exp(-accel * dt);

      this.velocity.x += (targetVx - this.velocity.x) * blend;
      this.velocity.z += (targetVz - this.velocity.z) * blend;
    }

    // Buffer de pulo e coyote time deixam a subida nas pedras e montanhas bem gostosa
    if (input.consumeJump()) this.jumpBufferTimer = cfg.jumpBuffer;
    else this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);

    if (this.grounded) this.coyoteTimer = cfg.coyoteTime;
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);

    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.velocity.y = cfg.jumpSpeed;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this._rollTimer = 0;
      if (this._activeOneShot === 'roll' || this._activeOneShot === 'rollRun') {
        this._activeOneShot = null;
      }
    }

    const wasGrounded = this.grounded;
    this.velocity.y -= cfg.gravity * dt;

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.position.y += this.velocity.y * dt;

    // Vento forte progressivo perto das bordas externas do mapa
    const windCfg = this.settings.windBoundary;
    const distFromCenter = Math.hypot(this.position.x, this.position.z);
    let windFactor = 0;

    if (windCfg && distFromCenter > windCfg.startRadius) {
      const t = clamp(
        (distFromCenter - windCfg.startRadius) / (windCfg.maxRadius - windCfg.startRadius),
        0,
        1
      );
      windFactor = t * t * (3 - 2 * t);

      this._windTime += dt;
      const gustWave = 0.5 + 0.5 * Math.sin(this._windTime * 2.9 + Math.sin(this._windTime * 1.1) * 1.4);
      const push = windFactor * (windCfg.pushSpeed + gustWave * windCfg.gustStrength);

      const invDist = 1 / distFromCenter;
      this.position.x += -this.position.x * invDist * push * dt;
      this.position.z += -this.position.z * invDist * push * dt;
    }

    this.windStrength = windFactor;

    // Apenas a margem extrema da malha do mapa trava — montanhas estão liberadas
    const halfLimit = this.terrain.getHalfLimit();
    this.position.x = clamp(this.position.x, -halfLimit, halfLimit);
    this.position.z = clamp(this.position.z, -halfLimit, halfLimit);

    const wallStepHeight = wasGrounded ? cfg.stepHeight : 0.08;
    const supportStepHeight = wasGrounded
      ? cfg.stepHeight
      : this.velocity.y <= 0
        ? Math.min(cfg.stepHeight, Math.max(0.08, -this.velocity.y * dt + 0.04))
        : 0.08;

    // Colisão com troncos e laterais altas das pedras
    props.resolveCollisions(this.position, cfg.radius, wallStepHeight);

    const prevY = this.position.y;
    const terrainY = this.terrain.getHeight(this.position.x, this.position.z);
    const terrainNormal = this.terrain.getNormal(this.position.x, this.position.z);
    const support = props.getSupportAt(
      this.position.x,
      this.position.z,
      this.position.y,
      supportStepHeight,
      terrainY,
      terrainNormal
    );

    this.supportY = support.y;
    this.supportNormal.copy(support.normal);

    const groundDiff = support.y - this.position.y;
    if (this.position.y <= support.y) {
      this.position.y = support.y;
      this.velocity.y = Math.max(0, this.velocity.y);
      this.grounded = true;
      if (wasGrounded && support.onRock && support.y - prevY > 0.04) {
        this._stepVisualOffset = clamp(this._stepVisualOffset - (support.y - prevY), -cfg.stepHeight, 0);
      }
    } else if (wasGrounded && this.velocity.y <= 0 && groundDiff > -0.58) {
      // Cola suavemente no declive ao descer morros
      this.position.y = support.y;
      this.velocity.y = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    // Rotação suave do personagem para a direção de movimento
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this._rollTimer <= 0 && isMoving && horizSpeed > 0.25) {
      const targetYaw = Math.atan2(this.velocity.x, this.velocity.z);
      const diff = Math.atan2(Math.sin(targetYaw - this.facingYaw), Math.cos(targetYaw - this.facingYaw));
      this.facingYaw += diff * (1 - Math.exp(-12 * dt));
    }
    if (this.mixer && this.grounded && horizSpeed > 0.35 && this._rollTimer <= 0) {
      const speedRatio = clamp(horizSpeed / cfg.walkSpeed, 0, 1.8);
      this.walkCycle += dt * (7.2 + speedRatio * 3.8);
    }

    this._checkAttackInput(dt, input, cameraYaw);

    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;

    this._animate(dt, horizSpeed, isRunning);
    if (this.grounded) {
      this._stepVisualOffset *= Math.exp(-18 * dt);
      if (Math.abs(this._stepVisualOffset) < 0.002) this._stepVisualOffset = 0;
    } else {
      this._stepVisualOffset *= Math.exp(-24 * dt);
    }
    this.bodyPivot.position.y = (this.mixer ? 0 : this.bodyPivot.position.y) + this._stepVisualOffset;

    if (!this.mixer) {
      // Balanço da mochila e da cabeça/chapéu na corrida
      const sway = this.grounded ? clamp((horizSpeed - 1) / cfg.runSpeed, 0, 1) : 0;
      this.packGroup.position.y = 0.9 + Math.abs(Math.sin(this.walkCycle)) * 0.045 * sway;
      this.packGroup.rotation.z = Math.sin(this.walkCycle) * 0.12 * sway;
      this.headGroup.rotation.z = Math.sin(this.walkCycle - 0.6) * 0.07 * sway;
    }
    this._updateCombatVisuals(dt);
    this._updateContactShadow();
  }

  _animate(dt, horizSpeed, isRunning) {
    const cfg = this.settings.player;

    if (this.mixer) {
      this.mixer.update(dt);

      if (!this.grounded) {
        if (this._activeOneShot && this._activeOneShot !== 'jump') {
          this._activeOneShot = null;
        }
        if (this.velocity.y > 0.5 && this.actions.jump) {
          this._playAction('jump', 0.12, 1.0);
        } else if (this.actions.fall && this.actions.fall !== this.actions.jump) {
          this._playAction('fall', 0.18, 1.0);
        } else if (this.actions.jump && this.currentActionName !== 'jump') {
          this._playAction('jump', 0.12, 1.0);
        }
        this._lastLocomotion = 'air';
        return;
      }

      if (this._activeOneShot === 'jump') {
        this._activeOneShot = null;
      }

      if (this._activeOneShot) {
        return;
      }

      if (horizSpeed > 0.35) {
        this._idleStandTime = 0;
        if ((isRunning || horizSpeed > cfg.walkSpeed * 1.15) && this.actions.run) {
          this._wasSprintingTime = (this._wasSprintingTime || 0) + dt;
          const ts = clamp(horizSpeed / cfg.runSpeed, 0.78, 1.4);
          this._playAction('run', 0.16, ts);
          this._lastLocomotion = 'run';
        } else if (this.actions.walk) {
          this._wasSprintingTime = Math.max(0, (this._wasSprintingTime || 0) - dt * 2);
          const ts = clamp(horizSpeed / cfg.walkSpeed, 0.7, 1.35);
          this._playAction('walk', 0.16, ts);
          this._lastLocomotion = 'walk';
        }
      } else {
        if (this._lastLocomotion === 'run' && (this._wasSprintingTime || 0) > 0.45 && this.actions.runStop) {
          this._wasSprintingTime = 0;
          this._lastLocomotion = 'idle';
          this._playOneShot('runStop', 0.12, 1.1);
          return;
        }
        this._wasSprintingTime = 0;
        this._lastLocomotion = 'idle';
        this._idleStandTime = (this._idleStandTime || 0) + dt;

        if (this._combatStanceTimer > 0 && (this.actions.combatIdle || this.actions.combatIdleLong)) {
          const targetIdle = (this._idleStandTime > 4.0 && this.actions.combatIdleLong)
            ? 'combatIdleLong'
            : (this.actions.combatIdle ? 'combatIdle' : 'combatIdleLong');
          this._playAction(targetIdle, 0.24, 1.0);
        } else if (this.actions.idle) {
          this._playAction('idle', 0.22, 1.0);
        }
      }
      return;
    }

    const speedRatio = clamp(horizSpeed / cfg.walkSpeed, 0, 1.8);

    if (this.grounded && horizSpeed > 0.3) {
      this.walkCycle += dt * (7.2 + speedRatio * 3.8);
      const swing = Math.sin(this.walkCycle) * 0.56 * Math.min(speedRatio, 1.35);

      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.85;
      this.rightArm.rotation.x = swing * 0.85;
      this.bodyPivot.position.y = Math.abs(Math.cos(this.walkCycle)) * 0.05 * Math.min(speedRatio, 1.2);
      this.bodyPivot.rotation.x = 0.06 * Math.min(speedRatio, 1.3);
      this.headGroup.rotation.x = -0.04 * Math.min(speedRatio, 1.2);
    } else if (!this.grounded) {
      this.leftLeg.rotation.x = THREE.MathUtils.lerp(this.leftLeg.rotation.x, 0.38, dt * 8);
      this.rightLeg.rotation.x = THREE.MathUtils.lerp(this.rightLeg.rotation.x, -0.32, dt * 8);
      this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, -0.55, dt * 8);
      this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, -0.55, dt * 8);
      this.bodyPivot.position.y = THREE.MathUtils.lerp(this.bodyPivot.position.y, 0, dt * 8);
      this.bodyPivot.rotation.x = THREE.MathUtils.lerp(this.bodyPivot.rotation.x, 0.08, dt * 8);
    } else {
      // Respiração leve em repouso
      this.walkCycle += dt * 2.1;
      const idle = Math.sin(this.walkCycle) * 0.02;
      this.leftLeg.rotation.x = THREE.MathUtils.lerp(this.leftLeg.rotation.x, 0, dt * 10);
      this.rightLeg.rotation.x = THREE.MathUtils.lerp(this.rightLeg.rotation.x, 0, dt * 10);
      this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, idle, dt * 10);
      this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, -idle, dt * 10);
      this.bodyPivot.position.y = idle * 0.45;
      this.bodyPivot.rotation.x = THREE.MathUtils.lerp(this.bodyPivot.rotation.x, 0, dt * 10);
      this.headGroup.rotation.x = THREE.MathUtils.lerp(this.headGroup.rotation.x, 0, dt * 10);
    }
  }

  _initCombat(scene) {
    this._attackCooldown = 0;
    this._attackTimer = 0;
    this._attackDuration = 0.28;
    this._attackSwingDir = 1;
    this._attackStartPending = false;
    this._attackHitDone = false;
    this._attackHitPending = false;
    this._lastHitboxRange = -1;
    this._lastHitboxArc = -1;

    this.swordGroup = this._buildSword();
    this._attachSwordToRig();

    this.combatVfxGroup = new THREE.Group();
    this.combatVfxGroup.name = 'player-combat-vfx';
    scene.add(this.combatVfxGroup);

    this._slashPivot = new THREE.Group();
    this._slashPivot.position.y = 1.05;
    this.combatVfxGroup.add(this._slashPivot);

    this._slashMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._slashMesh = new THREE.Mesh(new THREE.BufferGeometry(), this._slashMat);
    this._slashMesh.visible = false;
    this._slashPivot.add(this._slashMesh);

    this._hitboxMat = new THREE.MeshBasicMaterial({
      color: 0xf87171,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this._hitboxLineMat = new THREE.LineBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.78,
    });
    this._hitboxMesh = new THREE.Mesh(new THREE.BufferGeometry(), this._hitboxMat);
    this._hitboxMesh.position.y = 0.08;
    this._hitboxMesh.visible = false;
    this._hitboxLine = new THREE.LineLoop(new THREE.BufferGeometry(), this._hitboxLineMat);
    this._hitboxLine.position.y = 0.09;
    this._hitboxLine.visible = false;
    this.combatVfxGroup.add(this._hitboxMesh, this._hitboxLine);

    this._rebuildCombatMeshes();
  }

  _buildSword() {
    const sword = new THREE.Group();
    sword.name = 'player-sword';

    const steelMat = new THREE.MeshStandardMaterial({ color: 0xcfd8e3, roughness: 0.28, metalness: 0.85 });
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.18, metalness: 0.92 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.32, metalness: 0.78 });
    const gripMat = new THREE.MeshStandardMaterial({ color: 0x5b361a, roughness: 0.88 });

    const pommel = new THREE.Mesh(new THREE.DodecahedronGeometry(0.055, 0), goldMat);
    pommel.position.y = -0.17;
    sword.add(pommel);

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.26, 8), gripMat);
    grip.position.y = -0.02;
    sword.add(grip);

    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.055, 0.075), goldMat);
    guard.position.y = 0.125;
    sword.add(guard);

    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.88, 0.026), steelMat);
    blade.position.y = 0.59;
    sword.add(blade);

    const fuller = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.72, 0.034), edgeMat);
    fuller.position.y = 0.56;
    sword.add(fuller);

    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.078, 0.22, 4), edgeMat);
    tip.position.y = 1.14;
    tip.rotation.y = Math.PI * 0.25;
    tip.scale.set(1.0, 1.0, 0.26);
    sword.add(tip);

    sword.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = false;
      }
    });

    return sword;
  }

  _attachSwordToRig() {
    if (!this.swordGroup) return;
    if (this.swordGroup.parent) {
      this.swordGroup.parent.remove(this.swordGroup);
    }

    if (this.model && this.bones.right) {
      const invScale = this._getBoneInvScale(this.bones.right);
      this.swordGroup.scale.setScalar(invScale);
      this.swordGroup.position.set(0, 0, 0);
      this.swordGroup.rotation.set(0.22, 0, 0);
      this.swordGroup.visible = Boolean(this.settings?.combat?.enabled && !this._equippedMeshes.right);
      this.bones.right.add(this.swordGroup);
    } else if (this.model) {
      this.swordGroup.scale.setScalar(1.0);
      this.swordGroup.position.set(0.36, 0.92, 0.22);
      this.swordGroup.rotation.set(0.35, 0, -0.08);
      this.bodyPivot.add(this.swordGroup);
    } else if (this.rightArm) {
      this.swordGroup.scale.setScalar(1.0);
      this.swordGroup.position.set(0.038, -0.47, 0.05);
      this.swordGroup.rotation.set(Math.PI * 0.36, 0, 0);
      this.rightArm.add(this.swordGroup);
    }
  }

  _rebuildCombatMeshes() {
    const cfg = this.settings.combat || { range: 2.8, arcDeg: 115 };
    const range = Math.max(0.8, cfg.range ?? 2.8);
    const arcDeg = clamp(cfg.arcDeg ?? 115, 20, 300);

    if (Math.abs(range - this._lastHitboxRange) < 0.01 && Math.abs(arcDeg - this._lastHitboxArc) < 0.1) {
      return;
    }
    this._lastHitboxRange = range;
    this._lastHitboxArc = arcDeg;

    const arcRad = (arcDeg * Math.PI) / 180;
    const startAngle = Math.PI * 0.5 - arcRad * 0.5;

    const slashGeo = new THREE.RingGeometry(range * 0.36, range, 24, 1, startAngle, arcRad);
    slashGeo.rotateX(Math.PI * 0.5);
    this._slashMesh.geometry.dispose();
    this._slashMesh.geometry = slashGeo;

    const hitGeo = new THREE.RingGeometry(0.15, range, 26, 1, startAngle, arcRad);
    hitGeo.rotateX(Math.PI * 0.5);
    this._hitboxMesh.geometry.dispose();
    this._hitboxMesh.geometry = hitGeo;

    const pts = [new THREE.Vector3(0, 0, 0)];
    const segs = 24;
    for (let i = 0; i <= segs; i++) {
      const a = startAngle + (i / segs) * arcRad;
      pts.push(new THREE.Vector3(Math.cos(a) * range, 0, Math.sin(a) * range));
    }
    this._hitboxLine.geometry.dispose();
    this._hitboxLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  }

  _checkAttackInput(dt, input, cameraYaw) {
    const cfg = this.settings.combat;
    this._attackCooldown = Math.max(0, this._attackCooldown - dt);

    const wantsAttack = input.consumeAttack ? input.consumeAttack() : false;
    if (!cfg || !cfg.enabled) {
      if (this.swordGroup) this.swordGroup.visible = false;
      if (this._equippedMeshes.right) this._equippedMeshes.right.visible = false;
      return;
    }
    if (this.swordGroup) this.swordGroup.visible = !this._equippedMeshes.right;
    if (this._equippedMeshes.right) this._equippedMeshes.right.visible = true;

    if (wantsAttack && this._attackCooldown <= 0 && this._rollTimer <= 0) {
      this._attackDuration = Math.max(0.12, cfg.swingDuration ?? 0.28);
      this._attackTimer = this._attackDuration;
      this._attackCooldown = Math.max(this._attackDuration * 0.7, cfg.cooldown ?? 0.42);
      this._attackSwingDir = -this._attackSwingDir;
      this._attackStartPending = true;
      this._attackHitDone = false;
      this._attackHitPending = false;
      this.facingYaw = cameraYaw + Math.PI;
      this._combatStanceTimer = 8.0;
      this._idleStandTime = 0;

      const attackClips = ['slash', 'slash2', 'attack'].filter((k) => Boolean(this.actions[k]));
      if (this.mixer && attackClips.length > 0) {
        const clipState = attackClips[this._slashComboIndex % attackClips.length];
        this._slashComboIndex = (this._slashComboIndex + 1) % attackClips.length;
        this._slashComboResetTimer = 1.6;
        const rawDur = this.actions[clipState]?.getClip?.()?.duration || 0.7;
        const ts = clamp(rawDur / Math.max(0.45, this._attackCooldown * 1.45), 0.9, 1.85);
        this._playOneShot(clipState, 0.08, ts);
      }
    }

    if (this._attackTimer > 0) {
      this._attackTimer = Math.max(0, this._attackTimer - dt);
      const p = 1 - this._attackTimer / this._attackDuration;
      const hitFrac = clamp((cfg.hitTime ?? 0.11) / this._attackDuration, 0.2, 0.65);
      if (!this._attackHitDone && p >= hitFrac) {
        this._attackHitDone = true;
        this._attackHitPending = true;
      }
    }
  }

  _updateCombatVisuals() {
    const cfg = this.settings.combat;
    this._rebuildCombatMeshes();

    this.combatVfxGroup.position.copy(this.position);
    this.combatVfxGroup.rotation.y = this.facingYaw;

    const showHitbox = Boolean(cfg?.enabled && cfg?.showHitbox);
    this._hitboxMesh.visible = showHitbox;
    this._hitboxLine.visible = showHitbox;

    const isBoneRig = Boolean(this.model && this.bones.right);
    const idlePitch = isBoneRig ? 0.22 : this.model ? 0.35 : Math.PI * 0.36;

    if (this._attackTimer > 0 && cfg?.enabled) {
      const p = 1 - this._attackTimer / this._attackDuration;
      const dir = this._attackSwingDir;
      let twist = 0;
      let lunge = 0;
      let swordPitch = idlePitch;
      let swordRoll = 0;

      if (p < 0.26) {
        const t = p / 0.26;
        twist = -0.45 * dir * t;
        swordPitch = idlePitch - 0.55 * t;
        swordRoll = -0.35 * dir * t;
        this._slashMesh.visible = false;
      } else if (p < 0.68) {
        const t = (p - 0.26) / 0.42;
        const ease = 1 - Math.pow(1 - t, 3);
        twist = THREE.MathUtils.lerp(-0.45 * dir, 0.85 * dir, ease);
        lunge = Math.sin(t * Math.PI) * 0.18;
        swordPitch = idlePitch + 1.05 * Math.sin(t * Math.PI * 0.85);
        swordRoll = THREE.MathUtils.lerp(-0.85 * dir, 0.9 * dir, ease);

        this._slashMesh.visible = true;
        this._slashPivot.rotation.y = THREE.MathUtils.lerp(-0.45 * dir, 0.48 * dir, ease);
        this._slashMat.opacity = (1 - t) * 0.78;
        this._slashMesh.scale.setScalar(0.92 + ease * 0.12);
      } else {
        const t = (p - 0.68) / 0.32;
        twist = THREE.MathUtils.lerp(0.85 * dir, 0, t);
        swordPitch = THREE.MathUtils.lerp(idlePitch + 0.5, idlePitch, t);
        swordRoll = THREE.MathUtils.lerp(0.9 * dir, 0, t);
        this._slashMesh.visible = false;
      }

      const hasMixamoAttack = Boolean(this.mixer && (this.actions.slash || this.actions.slash2 || this.actions.attack));
      if (hasMixamoAttack) {
        this.bodyPivot.rotation.y = 0;
        this.bodyPivot.position.z = 0;
      } else {
        this.bodyPivot.rotation.y = twist;
        this.bodyPivot.position.z = lunge;
      }
      if (this.swordGroup && this.swordGroup.visible) {
        this.swordGroup.rotation.set(swordPitch, 0, swordRoll);
      }
    } else {
      this.bodyPivot.rotation.y = 0;
      this.bodyPivot.position.z = 0;
      this._slashMesh.visible = false;
      if (this.swordGroup) {
        this.swordGroup.rotation.set(idlePitch, 0, 0);
      }
    }
  }

  consumeAttackStart() {
    const fired = this._attackStartPending;
    this._attackStartPending = false;
    return fired;
  }

  consumeAttackHit() {
    if (!this._attackHitPending) return null;
    this._attackHitPending = false;
    const cfg = this.settings.combat || { damage: 25, range: 2.8, arcDeg: 115 };
    return {
      origin: this.position,
      forwardX: Math.sin(this.facingYaw),
      forwardZ: Math.cos(this.facingYaw),
      range: cfg.range ?? 2.8,
      arcDeg: cfg.arcDeg ?? 115,
      damage: cfg.damage ?? 25,
    };
  }

  _updateContactShadow() {
    const airHeight = Math.max(0, this.position.y - this.supportY);
    const scale = 1.0 + clamp(airHeight * 0.24, 0, 0.9);
    const opacity = clamp(0.92 - airHeight * 0.16, 0.18, 0.92);

    this.contactShadow.position.set(this.position.x, this.supportY + 0.04, this.position.z);
    this.contactShadow.quaternion.setFromUnitVectors(UP, this.supportNormal);
    this.contactShadow.scale.set(scale, 1, scale);
    this.contactShadow.material.opacity = opacity;
  }
}