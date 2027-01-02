import * as THREE from 'three';
import { clamp, createSeededRandom, fbm, ridgedFbm, smoothstep } from '../core/noise.js';

function createSeamlessDirtDetailTexture(seed = 101) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = createSeededRandom(seed);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  const drawWrapped = (fn) => {
    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        fn(ox, oy);
      }
    }
  };

  for (let i = 0; i < 160; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rx = 8 + rng() * 20;
    const ry = 5 + rng() * 14;
    const rot = rng() * Math.PI;
    const v = Math.floor(96 + rng() * 68);
    const a = 0.08 + rng() * 0.14;
    ctx.fillStyle = `rgba(${v},${v},${v},${a.toFixed(3)})`;
    drawWrapped((ox, oy) => {
      ctx.save();
      ctx.translate(x + ox, y + oy);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  for (let i = 0; i < 320; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 1.0 + rng() * 2.8;
    const v = rng() > 0.45 ? Math.floor(165 + rng() * 55) : Math.floor(55 + rng() * 45);
    const a = 0.14 + rng() * 0.2;
    ctx.fillStyle = `rgba(${v},${v},${v},${a.toFixed(3)})`;
    drawWrapped((ox, oy) => {
      ctx.beginPath();
      ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function createSeamlessRockTexture(seed = 202, { albedo = false } = {}) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = createSeededRandom(seed);

  ctx.fillStyle = albedo ? '#e6eaee' : '#808080';
  ctx.fillRect(0, 0, size, size);

  const drawWrapped = (fn) => {
    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        fn(ox, oy);
      }
    }
  };

  for (let i = 0; i < 38; i++) {
    const y = rng() * size;
    const h = 4 + rng() * 14;
    const v = albedo ? Math.floor(204 + rng() * 42) : Math.floor(94 + rng() * 72);
    const a = albedo ? 0.12 + rng() * 0.14 : 0.1 + rng() * 0.15;
    ctx.fillStyle = `rgba(${v},${v},${v},${a.toFixed(3)})`;
    drawWrapped((ox, oy) => {
      ctx.fillRect(ox, y + oy, size, h);
    });
  }

  for (let i = 0; i < 110; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 10 + rng() * 24;
    const h = 7 + rng() * 16;
    const rot = (rng() - 0.5) * 0.9;
    const v = albedo
      ? (rng() > 0.5 ? Math.floor(236 + rng() * 18) : Math.floor(176 + rng() * 34))
      : (rng() > 0.5 ? Math.floor(155 + rng() * 50) : Math.floor(58 + rng() * 44));
    const a = albedo ? 0.14 + rng() * 0.16 : 0.12 + rng() * 0.16;
    ctx.fillStyle = `rgba(${v},${v},${v},${a.toFixed(3)})`;
    drawWrapped((ox, oy) => {
      ctx.save();
      ctx.translate(x + ox, y + oy);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(-w * 0.5, -h * 0.3);
      ctx.lineTo(w * 0.35, -h * 0.5);
      ctx.lineTo(w * 0.5, h * 0.25);
      ctx.lineTo(-w * 0.25, h * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });
  }

  ctx.lineWidth = 1.4;
  for (let i = 0; i < 24; i++) {
    const x0 = rng() * size;
    const y0 = rng() * size;
    const dx = (rng() - 0.5) * 44;
    const dy = (rng() - 0.5) * 28;
    const mx = x0 + dx * 0.5 + (rng() - 0.5) * 10;
    const my = y0 + dy * 0.5 + (rng() - 0.5) * 10;
    const v = albedo ? 148 : 48;
    ctx.strokeStyle = `rgba(${v},${v},${v},${albedo ? '0.22' : '0.25'})`;
    drawWrapped((ox, oy) => {
      ctx.beginPath();
      ctx.moveTo(x0 + ox, y0 + oy);
      ctx.lineTo(mx + ox, my + oy);
      ctx.lineTo(x0 + dx + ox, y0 + dy + oy);
      ctx.stroke();
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (albedo) tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function distToSegmentSq(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-6) {
    const dx = px - ax;
    const dz = pz - az;
    return dx * dx + dz * dz;
  }
  const t = clamp(((px - ax) * abx + (pz - az) * abz) / lenSq, 0, 1);
  const cx = ax + abx * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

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
    this.normals = new Float32Array(this.stride * this.stride * 3);
    this.trailWeights = new Float32Array(this.stride * this.stride);
    this.colors = new Float32Array(this.stride * this.stride * 3);
    this.surface = new Float32Array(this.stride * this.stride * 2);

    this.dirtDetailTexture = createSeamlessDirtDetailTexture(this.seed + 409);
    this.rockDetailTexture = createSeamlessRockTexture(this.seed + 521, { albedo: false });
    this.rockTexture = createSeamlessRockTexture(this.seed + 613, { albedo: true });

    this._sampleHeightsAndNormals();
    this._computeColorsAndSurface();

    this.material = this._createMaterial();
    this._chunkRecords = [];
    this.mesh = this._buildChunkedMesh();
    scene.add(this.mesh);
  }

  _sampleProceduralHeight(x, z) {
    const { meadowRadius, foothillsRadius, mountainPeakHeight } = this.settings.terrain;
    const dist = Math.hypot(x, z);

    const spawnClear = smoothstep(8, 32, dist);
    const rolling = (fbm(x * 0.015, z * 0.015, 4, 2.0, 0.5, this.seed) * 3.8 + 0.8) * spawnClear;
    const micro = fbm(x * 0.055, z * 0.055, 2, 2.0, 0.45, this.seed + 31) * 0.45 * spawnClear;

    const foothills = smoothstep(meadowRadius, foothillsRadius, dist);
    const ridgeMask = smoothstep(meadowRadius + 18, this.halfSize - 26, dist);

    const angle = Math.atan2(z, x);
    const directionalBias =
      0.72 +
      0.28 * Math.sin(angle * 3.0 + this._biasPhase1) +
      0.18 * Math.cos(angle * 2.0 + this._biasPhase2);

    const ridge = ridgedFbm(x * 0.0115, z * 0.0115, 4, 2.05, 0.54, this.seed + 77);
    const shoulder = fbm(x * 0.008, z * 0.008, 3, 2.0, 0.5, this.seed + 19) * 0.5 + 0.5;
    const rimFalloff = 1 - smoothstep(this.halfSize - 18, this.halfSize + 6, dist) * 0.16;

    const mountainHeight =
      (foothills * shoulder * 16 + ridgeMask * ridge * mountainPeakHeight * directionalBias) *
      rimFalloff;

    return THREE.MathUtils.lerp(rolling + micro + mountainHeight, -16, smoothstep(236, 254, dist));
  }

  _sampleHeightsAndNormals() {
    for (let iz = 0; iz <= this.segments; iz++) {
      const z = -this.halfSize + iz * this.cellSize;
      for (let ix = 0; ix <= this.segments; ix++) {
        const x = -this.halfSize + ix * this.cellSize;
        this.heights[iz * this.stride + ix] = this._sampleProceduralHeight(x, z);
      }
    }

    const s = this.stride;
    const inv2Step = 1 / (2 * this.cellSize);
    for (let iz = 0; iz <= this.segments; iz++) {
      const izD = Math.max(0, iz - 1);
      const izU = Math.min(this.segments, iz + 1);
      const dzSpan = (izU - izD) * this.cellSize;
      for (let ix = 0; ix <= this.segments; ix++) {
        const ixL = Math.max(0, ix - 1);
        const ixR = Math.min(this.segments, ix + 1);
        const dxSpan = (ixR - ixL) * this.cellSize;

        const hL = this.heights[iz * s + ixL];
        const hR = this.heights[iz * s + ixR];
        const hD = this.heights[izD * s + ix];
        const hU = this.heights[izU * s + ix];

        const nx = (hL - hR) / (dxSpan || 1 / inv2Step);
        const ny = 1.0;
        const nz = (hD - hU) / (dzSpan || 1 / inv2Step);
        const invLen = 1 / Math.hypot(nx, ny, nz);

        const o = (iz * s + ix) * 3;
        this.normals[o] = nx * invLen;
        this.normals[o + 1] = ny * invLen;
        this.normals[o + 2] = nz * invLen;
      }
    }
  }

  _computeColorsAndSurface() {
    const rng = createSeededRandom(this.seed + 202);
    const grassRich = new THREE.Color(0x47a432);
    const grassSun = new THREE.Color(0x74c642);
    const forestRich = new THREE.Color(0x2d6e30);
    const forestMoss = new THREE.Color(0x478a3a);
    const autumnGold = new THREE.Color(0xa89232);
    const autumnRust = new THREE.Color(0xc97b2c);
    const grassHigh = new THREE.Color(0x528f3d);
    const tundraSage = new THREE.Color(0x627d62);
    const dirtRich = new THREE.Color(0x8d6944);
    const dirtWarm = new THREE.Color(0xb18859);
    const dirtEdge = new THREE.Color(0x8c8743);
    const rockDark = new THREE.Color(0x6d747a);
    const rockLight = new THREE.Color(0x93989e);
    const snowColor = new THREE.Color(0xedf3f8);

    const temp = new THREE.Color();
    const biomeColor = new THREE.Color();
    const dirtMix = new THREE.Color();
    const rockMix = new THREE.Color();

    const snowBase = this.settings.terrain.snowHeight;

    for (let iz = 0; iz <= this.segments; iz++) {
      const z = -this.halfSize + iz * this.cellSize;
      for (let ix = 0; ix <= this.segments; ix++) {
        const x = -this.halfSize + ix * this.cellSize;
        const idx = iz * this.stride + ix;
        const y = this.heights[idx];
        const slopeY = this.normals[idx * 3 + 1];

        const patchNoise = fbm(x * 0.032, z * 0.032, 3, 2.0, 0.5, this.seed + 55) * 0.5 + 0.5;
        const dirtNoise = fbm(x * 0.085, z * 0.085, 2, 2.0, 0.5, this.seed + 91) * 0.5 + 0.5;
        const moisture = this.getMoisture(x, z);
        const bioTemp = this.getTemperature(x, z, y);
        const microTone = (rng() - 0.5) * 0.03;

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

        const steepMask = 1 - smoothstep(0.7, 0.9, slopeY);
        const collarDirt = smoothstep(0.08, 0.38, steepMask) * (1 - smoothstep(0.58, 0.9, steepMask));
        const dryPatch =
          smoothstep(5, 16, y) *
          (1 - smoothstep(18, 30, y)) *
          (1 - smoothstep(0.36, 0.52, moisture)) *
          smoothstep(0.5, 0.82, patchNoise) *
          0.65;
        const naturalDirt = clamp(Math.max(collarDirt * (0.45 + dirtNoise * 0.55), dryPatch), 0, 0.9);

        const trailW = this.trailWeights[idx];
        const trailOrganic = clamp(trailW + (dirtNoise - 0.5) * 0.24 * smoothstep(0.04, 0.3, trailW), 0, 1);
        const trailBorder = smoothstep(0.05, 0.38, trailOrganic) * (1 - smoothstep(0.45, 0.82, trailOrganic));
        const trailCore = smoothstep(0.22, 0.72, trailOrganic);

        dirtMix.copy(dirtRich).lerp(dirtWarm, smoothstep(0.28, 0.78, dirtNoise));
        temp.lerp(dirtMix, naturalDirt * 0.76);
        temp.lerp(dirtEdge, trailBorder * 0.48);
        temp.lerp(dirtMix, trailCore * 0.96);

        const altitudeRock = smoothstep(18, 34, y) * smoothstep(0.25, 0.75, 1 - slopeY + 0.28);
        const rockWeight = clamp(Math.max(steepMask, altitudeRock) * (1 - trailCore * 0.85), 0, 1);

        rockMix.copy(rockDark).lerp(rockLight, smoothstep(0.3, 0.78, patchNoise));
        temp.lerp(rockMix, rockWeight);

        const snowMask =
          smoothstep(snowBase - 6, snowBase + 10, y + (patchNoise - 0.5) * 7) *
          smoothstep(0.46, 0.8, slopeY);
        temp.lerp(snowColor, snowMask);

        temp.offsetHSL(0, 0, microTone);

        const co = idx * 3;
        this.colors[co] = temp.r;
        this.colors[co + 1] = temp.g;
        this.colors[co + 2] = temp.b;

        const so = idx * 2;
        const surfDirt = clamp(Math.max(trailCore, naturalDirt * 0.85) * (1 - rockWeight * 0.7) * (1 - snowMask), 0, 1);
        const surfRock = clamp(rockWeight * (1 - snowMask * 0.85), 0, 1);
        this.surface[so] = surfDirt;
        this.surface[so + 1] = surfRock;
      }
    }
  }

  _createMaterial() {
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.0,
    });

    const dirtTex = this.dirtDetailTexture;
    const rockTex = this.rockDetailTexture;

    material.customProgramCacheKey = () => 'terrain-procedural-surface-v2';
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uDirtTex = { value: dirtTex };
      shader.uniforms.uRockTex = { value: rockTex };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec2 aSurface;
          varying vec2 vSurface;
          varying vec3 vTerrainWorldPos;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vSurface = aSurface;
          vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uDirtTex;
          uniform sampler2D uRockTex;
          varying vec2 vSurface;
          varying vec3 vTerrainWorldPos;`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float dSample = texture2D(uDirtTex, vTerrainWorldPos.xz * 0.24).r;
          vec2 rockUv = vTerrainWorldPos.xz * 0.14 + vec2(vTerrainWorldPos.y * 0.09, -vTerrainWorldPos.y * 0.06);
          float rSample = texture2D(uRockTex, rockUv).r;
          float dirtMod = mix(0.84, 1.16, dSample);
          float rockMod = mix(0.78, 1.18, rSample);
          diffuseColor.rgb *= mix(1.0, dirtMod, clamp(vSurface.x, 0.0, 1.0));
          diffuseColor.rgb *= mix(1.0, rockMod, clamp(vSurface.y, 0.0, 1.0));
          float snowBlend = smoothstep(30.0, 41.0, vTerrainWorldPos.y) * (1.0 - clamp(vSurface.y * 1.4, 0.0, 1.0)) * (1.0 - clamp(vSurface.x, 0.0, 1.0));
          float sDrift = texture2D(uDirtTex, vTerrainWorldPos.xz * 0.085 + vec2(vTerrainWorldPos.y * 0.04, -vTerrainWorldPos.y * 0.025)).r;
          float sGrain = texture2D(uRockTex, vTerrainWorldPos.xz * 0.28).r;
          float sWind = 0.5 + 0.5 * sin(vTerrainWorldPos.x * 0.26 + vTerrainWorldPos.z * 0.14 + sDrift * 4.2);
          float snowTone = clamp(sDrift * 0.45 + sGrain * 0.3 + sWind * 0.25, 0.0, 1.0);
          vec3 snowTint = mix(vec3(0.78, 0.85, 0.95), vec3(1.04, 1.05, 1.06), smoothstep(0.18, 0.86, snowTone));
          diffuseColor.rgb *= mix(vec3(1.0), snowTint, snowBlend * 0.78);`
        );
    };

    return material;
  }

  _buildChunkGeometry(gx0, gx1, gz0, gz1, step, centerX, centerZ) {
    const nx = Math.floor((gx1 - gx0) / step);
    const nz = Math.floor((gz1 - gz0) / step);
    const vw = nx + 1;
    const vh = nz + 1;
    const skirtVerts = vw * 2 + vh * 2;
    const totalVerts = vw * vh + skirtVerts;

    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const colors = new Float32Array(totalVerts * 3);
    const surface = new Float32Array(totalVerts * 2);
    const globalIndices = new Uint32Array(totalVerts);

    const pushVert = (vi, ix, iz, yOffset = 0) => {
      const gIdx = iz * this.stride + ix;
      globalIndices[vi] = gIdx;

      const x = -this.halfSize + ix * this.cellSize - centerX;
      const y = this.heights[gIdx] + yOffset;
      const z = -this.halfSize + iz * this.cellSize - centerZ;

      const o3 = vi * 3;
      const g3 = gIdx * 3;
      positions[o3] = x;
      positions[o3 + 1] = y;
      positions[o3 + 2] = z;

      normals[o3] = this.normals[g3];
      normals[o3 + 1] = this.normals[g3 + 1];
      normals[o3 + 2] = this.normals[g3 + 2];

      colors[o3] = this.colors[g3];
      colors[o3 + 1] = this.colors[g3 + 1];
      colors[o3 + 2] = this.colors[g3 + 2];

      const o2 = vi * 2;
      const g2 = gIdx * 2;
      surface[o2] = this.surface[g2];
      surface[o2 + 1] = this.surface[g2 + 1];
    };

    for (let j = 0; j < vh; j++) {
      const iz = gz0 + j * step;
      for (let i = 0; i < vw; i++) {
        const ix = gx0 + i * step;
        pushVert(j * vw + i, ix, iz, 0);
      }
    }

    const indices = [];
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * vw + i;
        const b = (j + 1) * vw + i;
        const c = (j + 1) * vw + (i + 1);
        const d = j * vw + (i + 1);
        indices.push(a, b, d, b, c, d);
      }
    }

    const skirtDrop = -2.6;
    let cursor = vw * vh;

    const addSkirtEdge = (count, topIndexFn, ixFn, izFn, flip) => {
      const start = cursor;
      for (let k = 0; k < count; k++) {
        pushVert(cursor++, ixFn(k), izFn(k), skirtDrop);
      }
      for (let k = 0; k < count - 1; k++) {
        const t0 = topIndexFn(k);
        const t1 = topIndexFn(k + 1);
        const b0 = start + k;
        const b1 = start + k + 1;
        if (flip) {
          indices.push(t0, t1, b0, t1, b1, b0);
        } else {
          indices.push(t0, b0, t1, t1, b0, b1);
        }
      }
    };

    addSkirtEdge(vw, (i) => i, (i) => gx0 + i * step, () => gz0, false);
    addSkirtEdge(vw, (i) => (vh - 1) * vw + i, (i) => gx0 + i * step, () => gz1, true);
    addSkirtEdge(vh, (j) => j * vw, () => gx0, (j) => gz0 + j * step, true);
    addSkirtEdge(vh, (j) => j * vw + (vw - 1), () => gx1, (j) => gz0 + j * step, false);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.setAttribute('aSurface', new THREE.BufferAttribute(surface, 2));
    geom.setIndex(indices);
    geom.computeBoundingSphere();
    return { geom, globalIndices };
  }

  _buildChunkedMesh() {
    const root = new THREE.Group();
    root.name = 'terrain';

    const gridCount = this.segments % 4 === 0 ? 4 : 2;
    const cellsPerChunk = Math.floor(this.segments / gridCount);
    const steps =
      cellsPerChunk % 5 === 0 && cellsPerChunk % 2 === 0
        ? [
            { step: 1, dist: 0 },
            { step: 2, dist: 165 },
            { step: 5, dist: 290 },
          ]
        : cellsPerChunk % 2 === 0
          ? [
              { step: 1, dist: 0 },
              { step: 2, dist: 175 },
            ]
          : [{ step: 1, dist: 0 }];

    for (let cz = 0; cz < gridCount; cz++) {
      const gz0 = cz * cellsPerChunk;
      const gz1 = cz === gridCount - 1 ? this.segments : gz0 + cellsPerChunk;
      const centerZ = -this.halfSize + ((gz0 + gz1) * 0.5) * this.cellSize;

      for (let cx = 0; cx < gridCount; cx++) {
        const gx0 = cx * cellsPerChunk;
        const gx1 = cx === gridCount - 1 ? this.segments : gx0 + cellsPerChunk;
        const centerX = -this.halfSize + ((gx0 + gx1) * 0.5) * this.cellSize;

        const lod = new THREE.LOD();
        lod.position.set(centerX, 0, centerZ);
        lod.name = `terrain-chunk-${cx}-${cz}`;

        for (const lvl of steps) {
          const { geom, globalIndices } = this._buildChunkGeometry(
            gx0,
            gx1,
            gz0,
            gz1,
            lvl.step,
            centerX,
            centerZ
          );
          const mesh = new THREE.Mesh(geom, this.material);
          mesh.receiveShadow = true;
          mesh.castShadow = false;
          lod.addLevel(mesh, lvl.dist);
          this._chunkRecords.push({ geom, globalIndices });
        }

        root.add(lod);
      }
    }

    return root;
  }

  _syncChunkColorAndSurface() {
    for (const rec of this._chunkRecords) {
      const colorAttr = rec.geom.attributes.color;
      const surfAttr = rec.geom.attributes.aSurface;
      const gIdxArr = rec.globalIndices;
      const cArr = colorAttr.array;
      const sArr = surfAttr.array;

      for (let i = 0; i < gIdxArr.length; i++) {
        const g = gIdxArr[i];
        const o3 = i * 3;
        const g3 = g * 3;
        cArr[o3] = this.colors[g3];
        cArr[o3 + 1] = this.colors[g3 + 1];
        cArr[o3 + 2] = this.colors[g3 + 2];

        const o2 = i * 2;
        const g2 = g * 2;
        sArr[o2] = this.surface[g2];
        sArr[o2 + 1] = this.surface[g2 + 1];
      }

      colorAttr.needsUpdate = true;
      surfAttr.needsUpdate = true;
    }
  }

  applyTrailData(segments = [], clearings = []) {
    this.trailWeights.fill(0);

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const seg of segments) {
      const pad = seg.halfWidth + seg.fadeWidth;
      minX = Math.min(minX, seg.ax - pad, seg.bx - pad);
      maxX = Math.max(maxX, seg.ax + pad, seg.bx + pad);
      minZ = Math.min(minZ, seg.az - pad, seg.bz - pad);
      maxZ = Math.max(maxZ, seg.az + pad, seg.bz + pad);
    }
    for (const cl of clearings) {
      const pad = cl.radius + cl.fadeWidth;
      minX = Math.min(minX, cl.x - pad);
      maxX = Math.max(maxX, cl.x + pad);
      minZ = Math.min(minZ, cl.z - pad);
      maxZ = Math.max(maxZ, cl.z + pad);
    }

    if (!Number.isFinite(minX)) return;

    const ix0 = clamp(Math.floor((minX + this.halfSize) / this.cellSize), 0, this.segments);
    const ix1 = clamp(Math.ceil((maxX + this.halfSize) / this.cellSize), 0, this.segments);
    const iz0 = clamp(Math.floor((minZ + this.halfSize) / this.cellSize), 0, this.segments);
    const iz1 = clamp(Math.ceil((maxZ + this.halfSize) / this.cellSize), 0, this.segments);

    for (let iz = iz0; iz <= iz1; iz++) {
      const z = -this.halfSize + iz * this.cellSize;
      for (let ix = ix0; ix <= ix1; ix++) {
        const x = -this.halfSize + ix * this.cellSize;
        let w = 0;

        for (let s = 0; s < segments.length; s++) {
          const seg = segments[s];
          const d = Math.sqrt(distToSegmentSq(x, z, seg.ax, seg.az, seg.bx, seg.bz));
          const sw = 1 - smoothstep(seg.halfWidth, seg.halfWidth + seg.fadeWidth, d);
          if (sw > w) w = sw;
        }
        for (let c = 0; c < clearings.length; c++) {
          const cl = clearings[c];
          const d = Math.hypot(x - cl.x, z - cl.z);
          const cw = 1 - smoothstep(cl.radius, cl.radius + cl.fadeWidth, d);
          if (cw > w) w = cw;
        }

        if (w > 0) {
          this.trailWeights[iz * this.stride + ix] = w;
        }
      }
    }

    this._computeColorsAndSurface();
    this._syncChunkColorAndSurface();
  }

  getTrailFactor(x, z) {
    const gx = clamp((x + this.halfSize) / this.cellSize, 0, this.segments - 1e-4);
    const gz = clamp((z + this.halfSize) / this.cellSize, 0, this.segments - 1e-4);

    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const u = gx - ix;
    const v = gz - iz;

    const a = this.trailWeights[iz * this.stride + ix];
    const b = this.trailWeights[(iz + 1) * this.stride + ix];
    const c = this.trailWeights[(iz + 1) * this.stride + (ix + 1)];
    const d = this.trailWeights[iz * this.stride + (ix + 1)];

    if (u + v <= 1) {
      return a * (1 - u - v) + b * v + d * u;
    }
    return c * (u + v - 1) + b * (1 - u) + d * (1 - v);
  }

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