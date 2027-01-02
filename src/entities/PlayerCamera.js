import * as THREE from 'three';
import { clamp } from '../core/noise.js';

export class PlayerCamera {
  constructor(camera, settings) {
    this.camera = camera;
    this.settings = settings;
    this.isFirstPerson = false;

    this.yaw = 0;
    this.pitch = settings.camera.thirdDefaultPitch;
    this.distance = settings.camera.thirdDefaultDist;

    this._lookTarget = new THREE.Vector3();
    this._desiredPos = new THREE.Vector3();
    this._baseFov = camera.fov || 62;
    this._currentFov = this._baseFov;
    this._distBonus = 0;
  }

  _getSpeedFactor(player, hSpeed) {
    const pCfg = this.settings.player;
    const walkCfg = pCfg.walkSpeed || 4.1;
    const runCfg = pCfg.runSpeed || 8.9;
    const sprintCfg = pCfg.sprintSpeed || 11.4;
    const getCap = (slot, fallback) => (
      typeof player._getSyncedMaxSpeed === 'function' ? player._getSyncedMaxSpeed(slot, fallback) : fallback
    );
    const walkRef = getCap('walk', walkCfg);
    const runRef = getCap('run', runCfg);
    const sprintRef = getCap('runFast', sprintCfg);
    const runRatio = clamp((hSpeed - walkRef * 0.85) / Math.max(runRef - walkRef * 0.85, 0.5), 0, 1);
    const rawSprintRatio = clamp((hSpeed - runRef * 0.9) / Math.max(sprintRef - runRef * 0.9, 0.5), 0, 1);
    const isFastState = Boolean(player._isSprinting || player._activeName === 'runFast');
    const sprintRatio = isFastState && hSpeed > walkRef ? Math.max(rawSprintRatio, 0.75 * runRatio) : rawSprintRatio;
    return { runRatio, sprintRatio };
  }

  _updateFov(dt, player, hSpeed) {
    const isDodging = Boolean(player.isDodging);
    const { runRatio, sprintRatio } = this._getSpeedFactor(player, hSpeed);
    const fovBoost = isDodging ? 8.5 : (runRatio * 5.8 + sprintRatio * 5.2);
    const targetFov = this._baseFov + clamp(fovBoost, 0, this.isFirstPerson ? 7.5 : 11.5);
    const rate = targetFov > this._currentFov ? (isDodging ? 15 : 11.5) : 7.5;
    this._currentFov += (targetFov - this._currentFov) * (1 - Math.exp(-rate * dt));
    if (Math.abs(targetFov - this._currentFov) < 0.01) {
      this._currentFov = targetFov;
    }
    if (Math.abs(this._currentFov - this.camera.fov) > 0.02) {
      this.camera.fov = this._currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  update(dt, player, input, terrain) {
    const cfg = this.settings.camera;

    if (input.consumeToggleCamera()) {
      this.isFirstPerson = !this.isFirstPerson;
      this.pitch = this.isFirstPerson ? 0.04 : cfg.thirdDefaultPitch;
      player.setVisible(!this.isFirstPerson);
    }

    const { dx, dy } = input.consumeLookDelta();
    this.yaw -= dx * cfg.sensitivity;

    const hSpeed = player._smoothGroundSpeed ?? Math.hypot(player.velocity.x, player.velocity.z);
    this._updateFov(dt, player, hSpeed);

    if (this.isFirstPerson) {
      this.pitch = clamp(this.pitch - dy * cfg.sensitivity, -cfg.firstMaxPitch, cfg.firstMaxPitch);

      const eyeY = player.position.y + this.settings.player.eyeHeight;
      this.camera.position.set(player.position.x, eyeY, player.position.z);

      const cosPitch = Math.cos(this.pitch);
      this._lookTarget.set(
        player.position.x - Math.sin(this.yaw) * cosPitch * 10,
        eyeY + Math.sin(this.pitch) * 10,
        player.position.z - Math.cos(this.yaw) * cosPitch * 10
      );
      this.camera.lookAt(this._lookTarget);
      return false;
    }

    this.pitch = clamp(this.pitch + dy * cfg.sensitivity, cfg.thirdMinPitch, cfg.thirdMaxPitch);
    const wheel = input.consumeWheelDelta();
    if (wheel !== 0) {
      this.distance = clamp(this.distance + wheel, cfg.thirdMinDist, cfg.thirdMaxDist);
    }

    const isDodging = Boolean(player.isDodging);
    const { runRatio, sprintRatio } = this._getSpeedFactor(player, hSpeed);
    const targetDistBonus = isDodging ? 0.58 : (runRatio * 0.42 + sprintRatio * 0.48);
    this._distBonus += (targetDistBonus - this._distBonus) * (1 - Math.exp(-(isDodging ? 13 : 8.5) * dt));
    const effectiveDist = clamp(this.distance + this._distBonus, cfg.thirdMinDist, cfg.thirdMaxDist + 1.1);

    const focusY = player.position.y + 1.25;
    const horizDist = Math.cos(this.pitch) * effectiveDist;
    const offsetY = Math.sin(this.pitch) * effectiveDist;

    this._desiredPos.set(
      player.position.x + Math.sin(this.yaw) * horizDist,
      focusY + offsetY,
      player.position.z + Math.cos(this.yaw) * horizDist
    );

    // Mantém a câmera sempre acima da encosta ao subir montanhas
    const minCamY = terrain.getHeight(this._desiredPos.x, this._desiredPos.z) + 0.65;
    if (this._desiredPos.y < minCamY) {
      this._desiredPos.y = minCamY;
    }

    const smooth = 1 - Math.exp(-14 * dt);
    this.camera.position.lerp(this._desiredPos, smooth);
    this._lookTarget.set(player.position.x, focusY, player.position.z);
    this.camera.lookAt(this._lookTarget);

    return true;
  }
}