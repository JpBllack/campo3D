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

    const focusY = player.position.y + 1.25;
    const horizDist = Math.cos(this.pitch) * this.distance;
    const offsetY = Math.sin(this.pitch) * this.distance;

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