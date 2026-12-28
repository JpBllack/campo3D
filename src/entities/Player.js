import * as THREE from 'three';
import { clamp } from '../core/noise.js';

const UP = new THREE.Vector3(0, 1, 0);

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

    this.group = new THREE.Group();
    this.bodyPivot = new THREE.Group();
    this.group.add(this.bodyPivot);

    this._buildCharacter();
    this._buildContactShadow(scene);

    this.group.position.copy(this.position);
    scene.add(this.group);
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
    this.bodyPivot.add(this.leftLeg, this.rightLeg);

    // Tronco mais suave com saia da túnica e cinto
    const torso = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.25, 0.52, 12), tunicMat));
    torso.scale.set(1.06, 1.0, 0.82);
    torso.position.set(0, 0.86, 0);
    this.bodyPivot.add(torso);

    const skirt = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.31, 0.26, 12), tunicDarkMat));
    skirt.scale.set(1.05, 1.0, 0.84);
    skirt.position.set(0, 0.57, 0);
    this.bodyPivot.add(skirt);

    const collar = cast(new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.042, 8, 16), tunicDarkMat));
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 1.11, 0);
    this.bodyPivot.add(collar);

    const belt = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.255, 0.075, 12), leatherMat));
    belt.scale.set(1.06, 1.0, 0.84);
    belt.position.set(0, 0.71, 0);
    this.bodyPivot.add(belt);

    const buckle = cast(new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.078, 0.045), goldMat));
    buckle.position.set(0, 0.71, 0.215);
    this.bodyPivot.add(buckle);

    // Alça transversal da mochila
    const strap = cast(new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.025, 6, 18), leatherMat));
    strap.rotation.set(0.18, 0.2, 0.62);
    strap.scale.set(1.0, 1.18, 0.92);
    strap.position.set(0, 0.92, 0.0);
    this.bodyPivot.add(strap);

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

    this.bodyPivot.add(packGroup);
    this.packGroup = packGroup;

    // Ombros arredondados + braços articulados fora do tronco
    this.leftArm = this._buildArm(tunicMat, skinMat, leatherMat, cast, -1);
    this.leftArm.position.set(-0.275, 1.07, 0);
    this.rightArm = this._buildArm(tunicMat, skinMat, leatherMat, cast, 1);
    this.rightArm.position.set(0.275, 1.07, 0);
    this.bodyPivot.add(this.leftArm, this.rightArm);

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

    this.bodyPivot.add(this.headGroup);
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

    const maxSpeed = input.isRunning() ? cfg.runSpeed : cfg.walkSpeed;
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

    // Colisão com troncos e laterais altas das pedras
    props.resolveCollisions(this.position, cfg.radius, cfg.stepHeight);

    const terrainY = this.terrain.getHeight(this.position.x, this.position.z);
    const terrainNormal = this.terrain.getNormal(this.position.x, this.position.z);
    const support = props.getSupportAt(
      this.position.x,
      this.position.z,
      this.position.y,
      cfg.stepHeight,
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

    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;

    this._animate(dt, horizSpeed);

    // Balanço da mochila e da cabeça/chapéu na corrida
    const sway = this.grounded ? clamp((horizSpeed - 1) / cfg.runSpeed, 0, 1) : 0;
    this.packGroup.position.y = 0.9 + Math.abs(Math.sin(this.walkCycle)) * 0.045 * sway;
    this.packGroup.rotation.z = Math.sin(this.walkCycle) * 0.12 * sway;
    this.headGroup.rotation.z = Math.sin(this.walkCycle - 0.6) * 0.07 * sway;
    this._updateContactShadow();
  }

  _animate(dt, horizSpeed) {
    const speedRatio = clamp(horizSpeed / this.settings.player.walkSpeed, 0, 1.8);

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