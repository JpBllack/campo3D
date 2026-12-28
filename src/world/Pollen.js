import * as THREE from 'three';
import { createSeededRandom } from '../core/noise.js';

function createSoftCircleTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0.0, 'rgba(255, 255, 224, 1.0)');
  grad.addColorStop(0.45, 'rgba(255, 250, 195, 0.7)');
  grad.addColorStop(1.0, 'rgba(255, 250, 195, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class Pollen {
  constructor(scene, settings) {
    this.settings = settings;
    const { count, spreadX, spreadY, spreadZ } = settings.pollen;
    this.spread = new THREE.Vector3(spreadX, spreadY, spreadZ);

    const rng = createSeededRandom(settings.seed + 888);
    this.offsets = new Float32Array(count * 3);
    this.phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      this.offsets[i * 3] = (rng() - 0.5) * spreadX;
      this.offsets[i * 3 + 1] = rng() * spreadY;
      this.offsets[i * 3 + 2] = (rng() - 0.5) * spreadZ;
      this.phases[i] = rng() * Math.PI * 2;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.offsets.slice(), 3));

    const material = new THREE.PointsMaterial({
      map: createSoftCircleTexture(),
      size: 0.24,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  update(time, focusPos) {
    const pos = this.points.geometry.attributes.position;
    const { x: sx, y: sy, z: sz } = this.spread;
    const halfX = sx * 0.5;
    const halfZ = sz * 0.5;

    for (let i = 0; i < pos.count; i++) {
      const i3 = i * 3;
      const ph = this.phases[i];

      let ox = this.offsets[i3] + time * 0.48 + Math.sin(time * 0.7 + ph) * 0.65;
      let oy = this.offsets[i3 + 1] + Math.sin(time * 0.9 + ph * 1.3) * 0.55;
      let oz = this.offsets[i3 + 2] + Math.cos(time * 0.55 + ph) * 0.65;

      ox = ((((ox - focusPos.x) % sx) + sx) % sx) - halfX + focusPos.x;
      oy = ((oy % sy) + sy) % sy + Math.max(focusPos.y - 1.5, 0);
      oz = ((((oz - focusPos.z) % sz) + sz) % sz) - halfZ + focusPos.z;

      pos.setXYZ(i, ox, oy, oz);
    }

    pos.needsUpdate = true;
  }
}