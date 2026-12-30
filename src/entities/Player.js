import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clamp } from '../core/noise.js';

const UP = new THREE.Vector3(0, 1, 0);

const MODEL_PATH = './assets/models/KayKit_Adventurers_2.0_FREE/Characters/gltf/Rogue.glb';
const ANIM_PATHS = [
  './assets/models/KayKit_Adventurers_2.0_FREE/Animations/gltf/Rig_Medium/Rig_Medium_General.glb',
  './assets/models/KayKit_Adventurers_2.0_FREE/Animations/gltf/Rig_Medium/Rig_Medium_MovementBasic.glb',
];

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
    this.bones = {};
    this.equipped = { right: null, left: null, back: null };
    this._equippedMeshes = { right: null, left: null, back: null };
    this._pendingEquip = {};
    this._loadModelAndAnimations();

    this._buildContactShadow(scene);
    this._initCombat(scene);

    this.group.position.copy(this.position);
    scene.add(this.group);
  }

  async _loadModelAndAnimations() {
    const loader = new GLTFLoader();

    try {
      const [charGltf, ...animGltfs] = await Promise.all([
        loader.loadAsync(MODEL_PATH),
        ...ANIM_PATHS.map((path) => loader.loadAsync(path)),
      ]);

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

      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      box.getSize(size);

      const targetHeight = 1.72;
      if (size.y > 0.001) {
        const scale = targetHeight / size.y;
        model.scale.setScalar(scale);
        model.updateMatrixWorld(true);
      }

      const scaledBox = new THREE.Box3().setFromObject(model);
      model.position.y -= scaledBox.min.y;

      this.model = model;
      this.bodyPivot.add(model);
      this.fallbackGroup.visible = false;
      this._detectEquipmentBones(model);
      this._attachSwordToRig();
      for (const slot of ['right', 'left', 'back']) {
        if (this._pendingEquip[slot]) {
          const { itemDef, templateScene } = this._pendingEquip[slot];
          delete this._pendingEquip[slot];
          this.equipItem(slot, itemDef, templateScene);
        }
      }

      const allClips = [
        ...(charGltf.animations || []),
        ...animGltfs.flatMap((g) => g.animations || []),
      ];

      console.log('[Player] Clipes carregados:', allClips.map((c) => c.name));

      if (allClips.length > 0) {
        this.mixer = new THREE.AnimationMixer(model);

        const pickClip = (candidates, keyword) => {
          for (const name of candidates) {
            const exact = allClips.find((c) => c.name.toLowerCase() === name);
            if (exact) return exact;
          }
          return allClips.find((c) => c.name.toLowerCase().includes(keyword)) || null;
        };

        const clipMap = {
          idle: pickClip(['idle_a', 'idle', 'idle_b'], 'idle'),
          walk: pickClip(['walking_a', 'walking_b', 'walk_a', 'walk'], 'walk'),
          run: pickClip(['running_a', 'running_b', 'run_a', 'run'], 'run'),
          jump: pickClip(['jump_start', 'jump_full_short', 'jump_idle', 'jump'], 'jump'),
          fall: pickClip(['jump_idle', 'falling', 'fall'], 'fall'),
        };

        for (const [state, clip] of Object.entries(clipMap)) {
          if (!clip) continue;
          const action = this.mixer.clipAction(clip);
          if (state === 'jump') {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = true;
          } else {
            action.setLoop(THREE.LoopRepeat, Infinity);
          }
          this.actions[state] = action;
        }

        if (!this.actions.fall && this.actions.jump) {
          this.actions.fall = this.actions.jump;
        }

        console.log('[Player] Estados mapeados:', Object.keys(this.actions));
        this._playAction('idle', 0.0, 1.0);
      }
    } catch (err) {
      console.error('[Player] Erro ao carregar Rogue.glb / animações:', err);
    }
  }

  _playAction(name, fadeDuration = 0.18, timeScale = 1.0) {
    if (!this.mixer) return;
    const nextAction = this.actions[name];
    if (!nextAction) return;

    if (this.currentActionName === name) {
      nextAction.setEffectiveTimeScale(timeScale);
      return;
    }

    const prevAction = this.currentActionName ? this.actions[this.currentActionName] : null;
    nextAction.reset();
    nextAction.setEffectiveTimeScale(timeScale);
    nextAction.setEffectiveWeight(1);

    if (prevAction && prevAction !== nextAction) {
      prevAction.fadeOut(fadeDuration);
      nextAction.fadeIn(fadeDuration);
    }

    nextAction.play();
    this.currentActionName = name;
  }

  _detectEquipmentBones(model) {
    this.bones = {};
    model.traverse((obj) => {
      const lower = (obj.name || '').toLowerCase();
      if (!this.bones.right && (lower === 'handslot.r' || lower === 'handslotr' || lower === 'handslot_r')) {
        this.bones.right = obj;
      }
      if (!this.bones.left && (lower === 'handslot.l' || lower === 'handslotl' || lower === 'handslot_l')) {
        this.bones.left = obj;
      }
      if (!this.bones.back && (lower === 'chest' || lower === 'spine2' || lower === 'spine_02' || lower === 'torso')) {
        this.bones.back = obj;
      }
    });
    if (!this.bones.right || !this.bones.left || !this.bones.back) {
      model.traverse((obj) => {
        const lower = (obj.name || '').toLowerCase();
        if (!this.bones.right && ((lower.includes('hand') && lower.endsWith('.r')) || lower.includes('hand_r') || lower.includes('righthand'))) {
          this.bones.right = obj;
        }
        if (!this.bones.left && ((lower.includes('hand') && lower.endsWith('.l')) || lower.includes('hand_l') || lower.includes('lefthand'))) {
          this.bones.left = obj;
        }
        if (!this.bones.back && lower.includes('spine')) {
          this.bones.back = obj;
        }
      });
    }
    console.log('[Player] Slots de equipamento:', {
      right: this.bones.right?.name || 'fallback',
      left: this.bones.left?.name || 'fallback',
      back: this.bones.back?.name || 'fallback',
    });
  }

  unequipSlot(slot) {
    const prev = this._equippedMeshes[slot];
    if (prev && prev.parent) {
      prev.parent.remove(prev);
    }
    this._equippedMeshes[slot] = null;
    this.equipped[slot] = null;
    delete this._pendingEquip[slot];
  }

  equipItem(slot, itemDef, templateScene) {
    if (!slot || !itemDef || !templateScene) return;
    if (!this.model) {
      this._pendingEquip[slot] = { itemDef, templateScene };
      this.equipped[slot] = itemDef.id;
      return;
    }
    this.unequipSlot(slot);

    const holder = new THREE.Group();
    const clone = templateScene.clone(true);
    clone.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    holder.add(clone);

    const bone = this.bones[slot];
    const isBoneAttach = Boolean(bone);
    const baseScale = itemDef.equipScale ?? 1.0;

    if (isBoneAttach) {
      holder.scale.setScalar(baseScale);
      if (slot === 'back') {
        holder.position.set(...(itemDef.equipPos ?? [0, 0.14, -0.34]));
        holder.rotation.set(...(itemDef.equipRot ?? [0, Math.PI, 0.35]));
      } else {
        holder.position.set(...(itemDef.equipPos ?? [0, 0, 0]));
        holder.rotation.set(...(itemDef.equipRot ?? [0, 0, 0]));
      }
      bone.add(holder);
    } else {
      const modelScale = this.model.scale?.x || 0.78;
      holder.scale.setScalar(baseScale * modelScale);
      if (slot === 'right') {
        holder.position.set(0.36, 0.86, 0.2);
        holder.rotation.set(...(itemDef.equipRot ?? [Math.PI * 0.1, 0, 0]));
      } else if (slot === 'left') {
        holder.position.set(-0.36, 0.86, 0.2);
        holder.rotation.set(...(itemDef.equipRot ?? [0, 0, 0]));
      } else {
        holder.position.set(0, 1.02, -0.24);
        holder.rotation.set(...(itemDef.equipRot ?? [0, Math.PI, 0.35]));
      }
      this.bodyPivot.add(holder);
    }

    this._equippedMeshes[slot] = holder;
    this.equipped[slot] = itemDef.id;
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

    const isRunning = input.isRunning();
    const maxSpeed = isRunning ? cfg.runSpeed : cfg.walkSpeed;
    const targetVx = moveX * maxSpeed;
    const targetVz = moveZ * maxSpeed;
    const accel = this.grounded ? 14 : 6.5;
    const blend = 1 - Math.exp(-accel * dt);

    this.velocity.x += (targetVx - this.velocity.x) * blend;
    this.velocity.z += (targetVz - this.velocity.z) * blend;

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
    if (isMoving && horizSpeed > 0.25) {
      const targetYaw = Math.atan2(this.velocity.x, this.velocity.z);
      const diff = Math.atan2(Math.sin(targetYaw - this.facingYaw), Math.cos(targetYaw - this.facingYaw));
      this.facingYaw += diff * (1 - Math.exp(-12 * dt));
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
        if (this.velocity.y > 0.5 && this.actions.jump) {
          this._playAction('jump', 0.12, 1.0);
        } else if (this.actions.fall) {
          this._playAction('fall', 0.18, 1.0);
        }
      } else if (horizSpeed > 0.35) {
        if ((isRunning || horizSpeed > cfg.walkSpeed * 1.15) && this.actions.run) {
          const ts = clamp(horizSpeed / cfg.runSpeed, 0.75, 1.45);
          this._playAction('run', 0.16, ts);
        } else if (this.actions.walk) {
          const ts = clamp(horizSpeed / cfg.walkSpeed, 0.65, 1.4);
          this._playAction('walk', 0.16, ts);
        }
      } else if (this.actions.idle) {
        this._playAction('idle', 0.22, 1.0);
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
      const invScale = 1 / (this.model.scale?.x || 1);
      this.swordGroup.scale.setScalar(invScale);
      this.swordGroup.position.set(0, 0, 0);
      this.swordGroup.rotation.set(0.22, 0, 0);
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
      return;
    }
    if (this.swordGroup) this.swordGroup.visible = true;

    if (wantsAttack && this._attackCooldown <= 0) {
      this._attackDuration = Math.max(0.12, cfg.swingDuration ?? 0.28);
      this._attackTimer = this._attackDuration;
      this._attackCooldown = Math.max(this._attackDuration * 0.7, cfg.cooldown ?? 0.42);
      this._attackSwingDir = -this._attackSwingDir;
      this._attackStartPending = true;
      this._attackHitDone = false;
      this._attackHitPending = false;
      this.facingYaw = cameraYaw + Math.PI;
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

      this.bodyPivot.rotation.y = twist;
      this.bodyPivot.position.z = lunge;
      if (this.swordGroup) {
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