import * as THREE from 'three';
import { createSeededRandom } from '../core/noise.js';

function createSoftCircleTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.55)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');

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
    const maxY = Math.min(spreadY, 3.8);
    this.spread = new THREE.Vector3(spreadX, maxY, spreadZ);

    const rng = createSeededRandom(settings.seed + 888);
    this.offsets = new Float32Array(count * 3);
    this.phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      this.offsets[i * 3] = (rng() - 0.5) * spreadX;
      this.offsets[i * 3 + 1] = 0.45 + Math.pow(rng(), 1.6) * Math.max(maxY - 0.9, 0.5);
      this.offsets[i * 3 + 2] = (rng() - 0.5) * spreadZ;
      this.phases[i] = rng() * Math.PI * 2;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.offsets.slice(), 3));

    this._baseColor = new THREE.Color(0xffea9a);
    this._nightColor = new THREE.Color(0xbef264);
    this._stormColor = new THREE.Color(0xa9cdf0);
    this._tmpColor = new THREE.Color();

    const material = new THREE.PointsMaterial({
      map: createSoftCircleTexture(),
      color: this._baseColor.clone(),
      size: 0.15,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    scene.add(this.points);

    this.flowOffset = new THREE.Vector3(0, 0, 0);
  }

  update(time, focusPos, dt = 0.016, stormIntensity = 0, nightFactor = 0) {
    const s = Math.max(0, Math.min(1, stormIntensity));
    const n = Math.max(0, Math.min(1, nightFactor));

    // Deslocamento acumulado baseado na velocidade atual (evita saltos bruscos)
    const driftSpeedX = THREE.MathUtils.lerp(0.30, 9.5, s);
    const driftSpeedY = THREE.MathUtils.lerp(0.0, -2.2, s);
    const driftSpeedZ = THREE.MathUtils.lerp(0.0, 3.8, s);

    this.flowOffset.x += driftSpeedX * dt;
    this.flowOffset.y += driftSpeedY * dt;
    this.flowOffset.z += driftSpeedZ * dt;

    // À noite vira vaga-lumes verde-amarelados pulsando suavemente
    const fireflyPulse = 0.65 + 0.35 * Math.sin(time * 3.1);
    const baseSize = THREE.MathUtils.lerp(0.15, 0.24, n);
    this.points.material.size = THREE.MathUtils.lerp(baseSize, 0.32, s);
    this._tmpColor.copy(this._baseColor).lerp(this._nightColor, n);
    this.points.material.color.lerpColors(this._tmpColor, this._stormColor, s);
    const baseOpacity = THREE.MathUtils.lerp(0.92, 0.55 + fireflyPulse * 0.45, n);
    this.points.material.opacity = THREE.MathUtils.lerp(baseOpacity, 0.98, s);
    this.points.material.blending = n > 0.35 && s < 0.4 ? THREE.AdditiveBlending : THREE.NormalBlending;

    const pos = this.points.geometry.attributes.position;
    const { x: sx, y: sy, z: sz } = this.spread;
    const halfX = sx * 0.5;
    const halfZ = sz * 0.5;

    for (let i = 0; i < pos.count; i++) {
      const i3 = i * 3;
      const ph = this.phases[i];

      // Ondulação suave que atenua sob vento forte
      const waveDamp = 1.0 - s * 0.65;
      const wobbleX = Math.sin(time * 0.7 + ph) * (0.65 * waveDamp);
      const wobbleY = Math.sin(time * 0.8 + ph * 1.3) * (0.38 * waveDamp);
      const wobbleZ = Math.cos(time * 0.55 + ph) * (0.65 * waveDamp);

      let ox = this.offsets[i3] + this.flowOffset.x + wobbleX;
      let oy = this.offsets[i3 + 1] + this.flowOffset.y + wobbleY;
      let oz = this.offsets[i3 + 2] + this.flowOffset.z + wobbleZ;

      ox = ((((ox - focusPos.x) % sx) + sx) % sx) - halfX + focusPos.x;
      oy = ((oy % sy) + sy) % sy + Math.max(focusPos.y - 0.9, 0.2);
      oz = ((((oz - focusPos.z) % sz) + sz) % sz) - halfZ + focusPos.z;

      pos.setXYZ(i, ox, oy, oz);
    }

    pos.needsUpdate = true;
  }
}