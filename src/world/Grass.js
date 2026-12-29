import * as THREE from 'three';
import { createSeededRandom, fbm, smoothstep } from '../core/noise.js';

export class Grass {
  constructor(scene, terrain, settings, props = null) {
    this.terrain = terrain;
    this.settings = settings;
    this.props = props;
    this.mesh = this._buildGrass();
    scene.add(this.mesh);
  }

  _buildBladeGeometry() {
    const blades = [
      { ox:  0.00, oz:  0.00, yaw: 0.0,  hMul: 1.00, wMul: 1.00, lean: 0.12 },
      { ox: -0.09, oz:  0.04, yaw: 2.1,  hMul: 0.82, wMul: 0.90, lean: 0.16 },
      { ox:  0.09, oz: -0.03, yaw: -2.0, hMul: 0.88, wMul: 0.92, lean: 0.15 },
    ];

    const positions = [];
    const tValues = [];

    const pushVert = (x, y, z, t, b) => {
      const c = Math.cos(b.yaw);
      const s = Math.sin(b.yaw);
      positions.push(
        x * c - z * s + b.ox,
        y,
        x * s + z * c + b.oz
      );
      tValues.push(t);
    };

    for (const b of blades) {
      const w0 = 0.055 * b.wMul;
      const w1 = 0.036 * b.wMul;
      const h1 = 0.52 * b.hMul;
      const h2 = 1.00 * b.hMul;
      const z1 = b.lean * 0.35;
      const z2 = b.lean;

      // Base -> meio
      pushVert(-w0, 0,  0,  0.0,  b);
      pushVert( w0, 0,  0,  0.0,  b);
      pushVert(-w1, h1, z1, 0.52, b);

      pushVert(-w1, h1, z1, 0.52, b);
      pushVert( w0, 0,  0,  0.0,  b);
      pushVert( w1, h1, z1, 0.52, b);

      // Meio -> ponta
      pushVert(-w1, h1, z1, 0.52, b);
      pushVert( w1, h1, z1, 0.52, b);
      pushVert(  0, h2, z2, 1.0,  b);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geometry.setAttribute('aHeightT', new THREE.BufferAttribute(new Float32Array(tValues), 1));
    return geometry;
  }

  _buildGrass() {
    const { count, radius, minHeight, maxHeight, playerClearRadius } = this.settings.grass;
    const rng = createSeededRandom(this.settings.seed + 303);
    const snowLimit = this.settings.terrain.snowHeight - 5.5;

    const offsets = [];
    const scales = [];
    const rotations = [];
    const phases = [];
    const baseColors = [];
    const tipColors = [];

    const normal = new THREE.Vector3();
    const baseCol = new THREE.Color();
    const tipCol = new THREE.Color();
    const baseA = new THREE.Color(0x2f7d24);
    const baseB = new THREE.Color(0x47962b);
    const tipA = new THREE.Color(0x9ee04c);
    const tipB = new THREE.Color(0xd2eb6b);

    let attempts = 0;
    const maxAttempts = count * 3;
    let placed = 0;

    while (placed < count && attempts < maxAttempts) {
      attempts++;
      const angle = rng() * Math.PI * 2;
      // Distribuição mais densa no campo central e mais esparsa nas encostas altas
      const r = Math.pow(rng(), 0.78) * radius;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;

      const y = this.terrain.getHeight(x, z);
      if (y > snowLimit) continue;

      if (this.props?.isInsideCabinClearZone(x, z, 0.15)) continue;

      this.terrain.getNormal(x, z, normal);
      if (normal.y < 0.77) continue;

      const densityMask = fbm(x * 0.04, z * 0.04, 2, 2.0, 0.5, this.settings.seed + 88) * 0.5 + 0.5;
      if (densityMask < 0.16 && rng() > 0.35) continue;

      const heightBoost = smoothstep(0.25, 0.85, densityMask);
      const bladeHeight = minHeight + (maxHeight - minHeight) * (0.28 + rng() * 0.72 * (0.75 + heightBoost * 0.35));
      const bladeWidth = 1.05 + rng() * 0.75;

      offsets.push(x, y - 0.025, z);
      scales.push(bladeWidth, bladeHeight);
      rotations.push(rng() * Math.PI * 2);
      phases.push(rng() * Math.PI * 2);

      const tone = smoothstep(0.2, 0.85, densityMask) * 0.65 + rng() * 0.35;
      baseCol.copy(baseA).lerp(baseB, tone);
      tipCol.copy(tipA).lerp(tipB, tone);

      baseColors.push(baseCol.r, baseCol.g, baseCol.b);
      tipColors.push(tipCol.r, tipCol.g, tipCol.b);
      placed++;
    }

    const baseGeo = this._buildBladeGeometry();
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = baseGeo.index;
    geometry.attributes.position = baseGeo.attributes.position;
    geometry.attributes.aHeightT = baseGeo.attributes.aHeightT;
    geometry.instanceCount = placed;

    geometry.setAttribute('aOffset', new THREE.InstancedBufferAttribute(new Float32Array(offsets), 3));
    geometry.setAttribute('aScale', new THREE.InstancedBufferAttribute(new Float32Array(scales), 2));
    geometry.setAttribute('aRot', new THREE.InstancedBufferAttribute(new Float32Array(rotations), 1));
    geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(phases), 1));
    geometry.setAttribute('aBaseColor', new THREE.InstancedBufferAttribute(new Float32Array(baseColors), 3));
    geometry.setAttribute('aTipColor', new THREE.InstancedBufferAttribute(new Float32Array(tipColors), 3));

    this.material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uPlayerPos: { value: new THREE.Vector3() },
        uClearRadius: { value: playerClearRadius },
        uFogColor: { value: new THREE.Color(this.settings.fog.color) },
        uFogDensity: { value: this.settings.fog.density },
      },
      vertexShader: /* glsl */ `
        attribute float aHeightT;
        attribute vec3 aOffset;
        attribute vec2 aScale;
        attribute float aRot;
        attribute float aPhase;
        attribute vec3 aBaseColor;
        attribute vec3 aTipColor;

        uniform float uTime;
        uniform vec3 uPlayerPos;
        uniform float uClearRadius;

        varying vec3 vColor;
        varying float vFogDepth;

        void main() {
          vec3 local = position;
          local.x *= aScale.x;
          local.y *= aScale.y;
          local.z *= aScale.x;

          float c = cos(aRot);
          float s = sin(aRot);
          vec3 rotated = vec3(
            local.x * c - local.z * s,
            local.y,
            local.x * s + local.z * c
          );

          float bend = aHeightT * aHeightT;
          float gust = sin(uTime * 1.65 + aOffset.x * 0.14 + aOffset.z * 0.12 + aPhase);
          float breeze = cos(uTime * 0.9 + aOffset.x * 0.05 - aOffset.z * 0.08);

          vec3 worldPos = aOffset + rotated;
          worldPos.x += (gust * 0.11 + breeze * 0.06) * bend * (0.6 + aScale.y);
          worldPos.z += (breeze * 0.08 + gust * 0.04) * bend * (0.6 + aScale.y);

          // Abre a grama suavemente sob os pés para melhorar leitura do personagem e botas
          vec2 toBlade = aOffset.xz - uPlayerPos.xz;
          float horizDist = length(toBlade);
          float vertDist = abs(aOffset.y - uPlayerPos.y);
          float verticalMask = 1.0 - smoothstep(0.6, 1.5, vertDist);
          float clearFactor = (1.0 - smoothstep(0.18, uClearRadius, horizDist)) * verticalMask;

          if (clearFactor > 0.001) {
            vec2 pushDir = horizDist > 0.001 ? toBlade / horizDist : vec2(1.0, 0.0);
            worldPos.xz += pushDir * clearFactor * bend * 0.42;
            worldPos.y -= clearFactor * rotated.y * 0.62;
          }

          vec4 mvPosition = modelViewMatrix * vec4(worldPos, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          vFogDepth = -mvPosition.z;

          vec3 grad = mix(aBaseColor, aTipColor, smoothstep(0.0, 0.92, aHeightT));
          float ao = mix(0.76, 1.06, aHeightT);
          vColor = grad * ao;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying vec3 vColor;
        varying float vFogDepth;

        void main() {
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
          vec3 finalColor = mix(vColor, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(finalColor, 1.0);
        }
      `,
    });

    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.frustumCulled = false;
    mesh.name = 'grass';
    return mesh;
  }

  update(time, playerPosition) {
    this.material.uniforms.uTime.value = time;
    this.material.uniforms.uPlayerPos.value.copy(playerPosition);
  }
}