import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const damp = (k, dt) => 1 - Math.exp(-k * dt);
const MODEL_URL = './assets/models/finalmodeltravaler.glb';
const TARGET_HEIGHT = 1.72;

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

    this.model = null;
    this.mixer = null;
    this.actions = {};
    this._idleVariants = [];
    this._activeAction = null;
    this._activeName = null;

    this._oneShotKind = null;
    this._oneShotLeft = 0;
    this._oneShotElapsed = 0;

    this._wasRunning = false;
    this._movingIntent = false;
    this._airTime = 0;
    this._minFallVelY = 0;
    this._idleTimer = 0;
    this._nextIdleDelay = 9 + Math.random() * 5;

    this._hips = null;
    this._hipsAnchor = new THREE.Vector3();
    this._baseModelPos = new THREE.Vector3();
    this._tmpVec = new THREE.Vector3();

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
            if (!this._hips && normalizeClipKey(obj.name).endsWith('hips')) {
              this._hips = obj;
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
          clipsTotal: clips.length,
          clipsRaw: clips.map((c) => `${c.name} (${c.duration.toFixed(2)}s)`),
          mapped: Object.keys(this.actions),
          idleVariants: this._idleVariants,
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

    // Fallback caso algum clipe tenha vindo com nome inesperado
    if (!this.actions.idle && entries.length > 0) {
      const fallback = entries.find((e) => !e.key.includes('stillpose')) || entries[0];
      this.actions.idle = { clip: fallback.clip, action: fallback.action, name: fallback.name };
    }

    if (this.actions.idle) {
      this._playAction('idle', { fade: 0.0, loop: true, timeScale: 1, force: true });
    }
  }

  _clearOneShot() {
    this._oneShotKind = null;
    this._oneShotLeft = 0;
    this._oneShotElapsed = 0;
  }

  _playAction(name, { fade = 0.16, loop = true, timeScale = 1, force = false } = {}) {
    const entry = this.actions[name];
    if (!entry) return false;
    const next = entry.action;

    if (next === this._activeAction && !force) {
      next.timeScale = timeScale;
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

  setVisible(v) {
    this.group.visible = v;
  }

  update(dt, input, cameraYaw, props, landmark) {
    const cfg = this.settings.player;
    const pos = this.position;
    this.time += dt;
    this.stepped = false;

    const { x, z } = input.getMoveAxes();
    const len = Math.hypot(x, z);
    const wantsRun = input.isRunning();
    const speed = wantsRun ? cfg.runSpeed : cfg.walkSpeed;
    this._movingIntent = len > 0;

    let tx = 0;
    let tz = 0;
    if (len > 0) {
      const sin = Math.sin(cameraYaw);
      const cos = Math.cos(cameraYaw);
      tx = ((x * cos - z * sin) / len) * speed;
      tz = ((-x * sin - z * cos) / len) * speed;
    }
    const a = damp(this.grounded ? 12 : 4, dt);
    this.velocity.x += (tx - this.velocity.x) * a;
    this.velocity.z += (tz - this.velocity.z) * a;

    const horizSpeedBeforeJump = Math.hypot(this.velocity.x, this.velocity.z);
    if (input.consumeJump() && this.grounded) {
      this.velocity.y = cfg.jumpSpeed;
      this.grounded = false;
      this._airTime = 0;
      this._minFallVelY = 0;
      this._wasRunning = false;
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

    const wasGrounded = this.grounded;
    this.velocity.y -= cfg.gravity * dt;
    pos.addScaledVector(this.velocity, dt);

    const step = cfg.stepHeight ?? 0.45;
    props.resolveCollisions(pos, cfg.radius, step);
    landmark.resolve(pos, cfg.radius);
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
      // Acabou de tocar o chao: escolhe rolamento, pouso firme ou retorno suave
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

    this._animate(dt, horizSpeed, wantsRun);
  }

  _animate(dt, v, wantsRun) {
    const cfg = this.settings.player;
    const moving = v > 0.35;
    const running = wantsRun && v > cfg.walkSpeed * 0.9;

    if (moving) {
      const target = Math.atan2(this.velocity.x, this.velocity.z);
      this.yaw += Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw)) * damp(13, dt);
      const before = Math.sin(this.phase);
      this.phase += dt * (4 + v * 1.25);
      const silentOneShot = this._oneShotKind === 'roll' || this._oneShotKind === 'land' || this._oneShotKind === 'runStop';
      if (this.grounded && !silentOneShot && before * Math.sin(this.phase) < 0) {
        this.stepped = true;
      }
    }

    if (this._oneShotKind) {
      this._oneShotElapsed += dt;
      this._oneShotLeft -= dt;
      if (this._oneShotLeft <= 0) this._clearOneShot();
    }

    // Detecta parada brusca de corrida para tocar RunStop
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
          this._playAction('fall', { fade: 0.2, loop: true, timeScale: 1 });
        }
      } else {
        // Permite interromper runStop / land / idleVar imediatamente ao andar/correr
        const canInterrupt =
          this._oneShotKind === 'runStop' ||
          this._oneShotKind === 'idleVar' ||
          (this._oneShotKind === 'land' && this._oneShotElapsed > 0.22) ||
          (this._oneShotKind === 'roll' && this._oneShotElapsed > 0.55);

        if (this._movingIntent && moving) {
          this._idleTimer = 0;
          if (!this._oneShotKind || canInterrupt) {
            this._clearOneShot();
            if (running && this.actions.run) {
              const rate = THREE.MathUtils.clamp(v / Math.max(cfg.runSpeed, 0.1), 0.78, 1.35);
              this._playAction('run', { fade: 0.18, loop: true, timeScale: rate });
            } else if (running && this.actions.runFast) {
              const rate = THREE.MathUtils.clamp(v / Math.max(cfg.runSpeed, 0.1), 0.78, 1.3);
              this._playAction('runFast', { fade: 0.18, loop: true, timeScale: rate });
            } else if (this.actions.walk) {
              const rate = THREE.MathUtils.clamp(v / Math.max(cfg.walkSpeed, 0.1), 0.72, 1.45);
              this._playAction('walk', { fade: 0.18, loop: true, timeScale: rate });
            } else if (this.actions.run) {
              this._playAction('run', { fade: 0.18, loop: true, timeScale: 0.8 });
            }
          }
        } else if (!this._oneShotKind) {
          if (this._activeName !== 'idle') {
            this._playAction('idle', { fade: 0.22, loop: true, timeScale: 1 });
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

      this.mixer.update(dt);
      this._lockHipsHorizontal();
    }

    this.body.rotation.x = 0;
    this.body.position.y = 0;
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;
  }
}