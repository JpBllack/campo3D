import * as THREE from 'three';
import { clamp, createSeededRandom, fbm, ridgedFbm, smoothstep } from '../core/noise.js';

export class Terrain {
  constructor(scene, settings) {
    this.settings = settings;
    this.size = settings.world.size;
    this.halfSize = this.size * 0.5;
    this.segments = settings.world.segments;
    this.stride = this.segments + 1;
    this.cellSize = this.size / this.segments;
    this.seed = settings.seed;

    const biasRng = createSeededRandom(this.seed + 13);
    this._biasPhase1 = biasRng() * Math.PI * 2;
    this._biasPhase2 = biasRng() * Math.PI * 2;

    this.heights = new Float32Array(this.stride * this.stride);
    this.mesh = this._buildMesh();
    scene.add(this.mesh);
  }

  _sampleProceduralHeight(x, z) {
    const { meadowRadius, foothillsRadius, mountainPeakHeight } = this.settings.terrain;
    const dist = Math.hypot(x, z);

    // Mantém o centro levemente plano para o spawn ter vista limpa das montanhas
    const spawnClear = smoothstep(8, 32, dist);
    const rolling = (fbm(x * 0.015, z * 0.015, 4, 2.0, 0.5, this.seed) * 3.8 + 0.8) * spawnClear;
    const micro = fbm(x * 0.055, z * 0.055, 2, 2.0, 0.45, this.seed + 31) * 0.45 * spawnClear;

    // Transição suave do campo para colinas e anel de montanhas escaláveis
    const foothills = smoothstep(meadowRadius, foothillsRadius, dist);
    const ridgeMask = smoothstep(meadowRadius + 18, this.halfSize - 26, dist);

    const angle = Math.atan2(z, x);
    const directionalBias =
      0.72 +
      0.28 * Math.sin(angle * 3.0 + this._biasPhase1) +
      0.18 * Math.cos(angle * 2.0 + this._biasPhase2);

    const ridge = ridgedFbm(x * 0.0115, z * 0.0115, 4, 2.05, 0.54, this.seed + 77);
    const shoulder = fbm(x * 0.008, z * 0.008, 3, 2.0, 0.5, this.seed + 19) * 0.5 + 0.5;

    // Mantém o topo próximo à borda com inclinação explorável em vez de parede vertical
    const rimFalloff = 1 - smoothstep(this.halfSize - 18, this.halfSize + 6, dist) * 0.16;

    const mountainHeight =
      (foothills * shoulder * 16 + ridgeMask * ridge * mountainPeakHeight * directionalBias) *
      rimFalloff;

    // Falésia: a borda externa despenca até o mar
    return THREE.MathUtils.lerp(rolling + micro + mountainHeight, -16, smoothstep(236, 254, dist));
  }

  _buildMesh() {
    const geometry = new THREE.PlaneGeometry(this.size, this.size, this.segments, this.segments);
    geometry.rotateX(-Math.PI / 2);

    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = this._sampleProceduralHeight(x, z);
      pos.setY(i, y);
      this.heights[i] = y;
    }

    geometry.computeVertexNormals();
    const norm = geometry.attributes.normal;
    const colors = new Float32Array(pos.count * 3);

    const rng = createSeededRandom(this.seed + 202);
    const grassRich = new THREE.Color(0x47a432);
    const grassSun = new THREE.Color(0x74c642);
    const forestRich = new THREE.Color(0x2d6e30);
    const forestMoss = new THREE.Color(0x478a3a);
    const autumnGold = new THREE.Color(0xa89232);
    const autumnRust = new THREE.Color(0xc97b2c);
    const grassHigh = new THREE.Color(0x528f3d);
    const tundraSage = new THREE.Color(0x627d62);
    const rockDark = new THREE.Color(0x6d747a);
    const rockLight = new THREE.Color(0x93989e);
    const snowColor = new THREE.Color(0xedf3f8);
    const temp = new THREE.Color();
    const biomeColor = new THREE.Color();
    const rockMix = new THREE.Color();

    const snowBase = this.settings.terrain.snowHeight;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const slopeY = norm.getY(i);

      const patchNoise = fbm(x * 0.032, z * 0.032, 3, 2.0, 0.5, this.seed + 55) * 0.5 + 0.5;
      const moisture = this.getMoisture(x, z);
      const bioTemp = this.getTemperature(x, z, y);
      const microTone = (rng() - 0.5) * 0.035;

      temp.copy(grassRich).lerp(grassSun, smoothstep(0.28, 0.78, patchNoise));

      const forestMask = smoothstep(0.5, 0.7, moisture);
      biomeColor.copy(forestRich).lerp(forestMoss, smoothstep(0.3, 0.8, patchNoise));
      temp.lerp(biomeColor, forestMask * 0.78);

      const autumnMask = (1 - smoothstep(0.32, 0.48, moisture)) * smoothstep(0.34, 0.52, bioTemp);
      biomeColor.copy(autumnGold).lerp(autumnRust, smoothstep(0.35, 0.82, patchNoise));
      temp.lerp(biomeColor, autumnMask * 0.82);

      const highMask = smoothstep(10, 28, y);
      const coldMask = 1 - smoothstep(0.2, 0.4, bioTemp);
      temp.lerp(grassHigh, highMask * 0.45);
      temp.lerp(tundraSage, Math.max(highMask * 0.35, coldMask * 0.6));

      // Rocha aparece onde a encosta é mais inclinada ou em altitude maior
      const steepMask = 1 - smoothstep(0.7, 0.9, slopeY);
      const altitudeRock = smoothstep(18, 34, y) * smoothstep(0.25, 0.75, 1 - slopeY + 0.28);
      const rockWeight = clamp(Math.max(steepMask, altitudeRock), 0, 1);

      rockMix.copy(rockDark).lerp(rockLight, smoothstep(0.3, 0.78, patchNoise));
      temp.lerp(rockMix, rockWeight);

      // Neve nos picos altos
      const snowMask =
        smoothstep(snowBase - 6, snowBase + 10, y + (patchNoise - 0.5) * 7) *
        smoothstep(0.46, 0.8, slopeY);
      temp.lerp(snowColor, snowMask);

      temp.offsetHSL(0, 0, microTone);
      colors[i * 3] = temp.r;
      colors[i * 3 + 1] = temp.g;
      colors[i * 3 + 2] = temp.b;
    }

    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.0,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    return mesh;
  }

  // Interpolação exata nos triângulos da malha para evitar pés flutuando ou afundando
  getHeight(x, z) {
    const gx = clamp((x + this.halfSize) / this.cellSize, 0, this.segments - 1e-4);
    const gz = clamp((z + this.halfSize) / this.cellSize, 0, this.segments - 1e-4);

    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const u = gx - ix;
    const v = gz - iz;

    const a = this.heights[iz * this.stride + ix];
    const b = this.heights[(iz + 1) * this.stride + ix];
    const c = this.heights[(iz + 1) * this.stride + (ix + 1)];
    const d = this.heights[iz * this.stride + (ix + 1)];

    if (u + v <= 1) {
      return a * (1 - u - v) + b * v + d * u;
    }
    return c * (u + v - 1) + b * (1 - u) + d * (1 - v);
  }

  getNormal(x, z, target = new THREE.Vector3()) {
    const eps = 0.6;
    const hL = this.getHeight(x - eps, z);
    const hR = this.getHeight(x + eps, z);
    const hD = this.getHeight(x, z - eps);
    const hU = this.getHeight(x, z + eps);
    return target.set(hL - hR, 2 * eps, hD - hU).normalize();
  }

  getMoisture(x, z) {
    return clamp(fbm(x * 0.009, z * 0.009, 3, 2.0, 0.5, this.seed + 313) * 0.5 + 0.5, 0, 1);
  }

  getTemperature(x, z, height = this.getHeight(x, z)) {
    const base = fbm(x * 0.0075, z * 0.0075, 2, 2.0, 0.5, this.seed + 617) * 0.5 + 0.5;
    const altCool = smoothstep(8, this.settings.terrain.snowHeight + 4, height) * 0.72;
    return clamp(base - altCool + 0.14, 0, 1);
  }

  getBiome(x, z, height = this.getHeight(x, z)) {
    const moisture = this.getMoisture(x, z);
    const temp = this.getTemperature(x, z, height);
    const snowBase = this.settings.terrain.snowHeight;

    if (height > snowBase - 8 || temp < 0.28) {
      return { id: 'alpine', name: 'Encosta Alpina', moisture, temp, tempOffset: -1.1 };
    }
    if (moisture < 0.42 && temp > 0.44) {
      return { id: 'autumn', name: 'Bosque Dourado', moisture, temp, tempOffset: 0.55 };
    }
    if (moisture > 0.58) {
      return { id: 'forest', name: 'Floresta Musgosa', moisture, temp, tempOffset: -0.35 };
    }
    return { id: 'meadow', name: 'Vale Verde', moisture, temp, tempOffset: 0.0 };
  }

  getHalfLimit() {
    return this.halfSize - this.settings.world.edgeMargin;
  }
}