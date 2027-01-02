import * as THREE from 'three';
import { createSeededRandom, fbm, smoothstep } from '../core/noise.js';

export class Grass {
  constructor(scene, terrain, settings, props = null) {
    this.terrain = terrain;
    this.settings = settings;
    this.props = props;
    this._windTime = 0;
    this._lastTime = 0;
    this._campfirePos = new THREE.Vector3(0, this.terrain.getHeight(0, -15) + 0.65, -15);
    this.mesh = this._buildGrass();
    scene.add(this.mesh);
  }

  _clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  _sampleTerrainGrid(x, z, callback) {
    const t = this.terrain;
    const gx = this._clamp((x + t.halfSize) / t.cellSize, 0, t.segments - 1e-4);
    const gz = this._clamp((z + t.halfSize) / t.cellSize, 0, t.segments - 1e-4);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const u = gx - ix;
    const v = gz - iz;
    const s = t.stride;
    const ia = iz * s + ix;
    const ib = (iz + 1) * s + ix;
    const ic = (iz + 1) * s + (ix + 1);
    const id = iz * s + (ix + 1);
    if (u + v <= 1) {
      callback(ia, 1 - u - v, ib, v, id, u);
    } else {
      callback(ic, u + v - 1, ib, 1 - u, id, 1 - v);
    }
  }

  _sampleTerrainColor(x, z, target) {
    const colors = this.terrain?.colors;
    if (!colors) return target.set(0x47a432);
    this._sampleTerrainGrid(x, z, (i0, w0, i1, w1, i2, w2) => {
      const o0 = i0 * 3;
      const o1 = i1 * 3;
      const o2 = i2 * 3;
      target.setRGB(
        colors[o0] * w0 + colors[o1] * w1 + colors[o2] * w2,
        colors[o0 + 1] * w0 + colors[o1 + 1] * w1 + colors[o2 + 1] * w2,
        colors[o0 + 2] * w0 + colors[o1 + 2] * w1 + colors[o2 + 2] * w2
      );
    });
    return target;
  }

  _sampleTerrainSurface(x, z) {
    const surf = this.terrain?.surface;
    if (!surf) return { dirt: 0, rock: 0 };
    let dirt = 0;
    let rock = 0;
    this._sampleTerrainGrid(x, z, (i0, w0, i1, w1, i2, w2) => {
      dirt = surf[i0 * 2] * w0 + surf[i1 * 2] * w1 + surf[i2 * 2] * w2;
      rock = surf[i0 * 2 + 1] * w0 + surf[i1 * 2 + 1] * w1 + surf[i2 * 2 + 1] * w2;
    });
    return { dirt, rock };
  }

  _buildBladeGeometry() {
    const blades = [
      { ox:  0.00,  oz:  0.00,  yaw:  0.00, hMul: 1.00, wMul: 1.00, lean: 0.14 },
      { ox: -0.095, oz:  0.055, yaw:  2.15, hMul: 0.84, wMul: 0.90, lean: 0.18 },
      { ox:  0.095, oz: -0.045, yaw: -2.05, hMul: 0.90, wMul: 0.94, lean: 0.16 },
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
      const w0 = 0.056 * b.wMul;
      const w1 = 0.045 * b.wMul;
      const w2 = 0.027 * b.wMul;
      const h1 = 0.36 * b.hMul;
      const h2 = 0.70 * b.hMul;
      const h3 = 1.00 * b.hMul;
      const z1 = b.lean * 0.14;
      const z2 = b.lean * 0.50;
      const z3 = b.lean;

      // Base -> terço inferior
      pushVert(-w0, 0,  0,  0.0,  b);
      pushVert( w0, 0,  0,  0.0,  b);
      pushVert(-w1, h1, z1, 0.36, b);

      pushVert(-w1, h1, z1, 0.36, b);
      pushVert( w0, 0,  0,  0.0,  b);
      pushVert( w1, h1, z1, 0.36, b);

      // Terço inferior -> terço superior
      pushVert(-w1, h1, z1, 0.36, b);
      pushVert( w1, h1, z1, 0.36, b);
      pushVert(-w2, h2, z2, 0.70, b);

      pushVert(-w2, h2, z2, 0.70, b);
      pushVert( w1, h1, z1, 0.36, b);
      pushVert( w2, h2, z2, 0.70, b);

      // Terço superior -> ponta
      pushVert(-w2, h2, z2, 0.70, b);
      pushVert( w2, h2, z2, 0.70, b);
      pushVert(  0, h3, z3, 1.0,  b);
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
    const hasTrail = typeof this.terrain.getTrailFactor === 'function';

    const rockCircles = [];
    if (this.props?.rocks) {
      for (const rock of this.props.rocks) {
        const rr = (rock.approxRadius ?? 0) * 0.72;
        if (rr > 0.35) rockCircles.push(rock.x, rock.z, rr * rr);
      }
    }

    const offsets = [];
    const scales = [];
    const rotations = [];
    const phases = [];
    const baseColors = [];
    const tipColors = [];

    const normal = new THREE.Vector3();
    const terrainCol = new THREE.Color();
    const baseCol = new THREE.Color();
    const tipCol = new THREE.Color();
    const lushTint = new THREE.Color(0x4c8f31);
    const dryTint = new THREE.Color(0x8c963e);

    let attempts = 0;
    const maxAttempts = count * 5;
    let placed = 0;

    while (placed < count && attempts < maxAttempts) {
      attempts++;
      const angle = rng() * Math.PI * 2;
      // Distribuição mais densa no campo central e mais esparsa nas encostas altas
      const r = Math.pow(rng(), 0.78) * radius;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;

      const y = this.terrain.getHeight(x, z);
      if (y > snowLimit || y < -1.0) continue;

      // Zero grama em trilhas, clareiras de fogueira e área da cabana
      const trail = hasTrail ? this.terrain.getTrailFactor(x, z) : 0;
      if (trail > 0.045) continue;
      if (Math.hypot(x, z + 15) < 3.6) continue;
      if (this.props?.isInsideCabinClearZone(x, z, 0.45)) continue;

      this.terrain.getNormal(x, z, normal);
      if (normal.y < 0.77) continue;

      const { dirt, rock } = this._sampleTerrainSurface(x, z);
      if (rock > 0.35 || dirt > 0.46) continue;

      let blockedByRock = false;
      for (let i = 0; i < rockCircles.length; i += 3) {
        const dx = x - rockCircles[i];
        const dz = z - rockCircles[i + 1];
        if (dx * dx + dz * dz < rockCircles[i + 2]) {
          blockedByRock = true;
          break;
        }
      }
      if (blockedByRock) continue;

      const densityMask = fbm(x * 0.04, z * 0.04, 2, 2.0, 0.5, this.settings.seed + 88) * 0.5 + 0.5;
      const microPatch = fbm(x * 0.13, z * 0.13, 2, 2.0, 0.5, this.settings.seed + 149) * 0.5 + 0.5;
      if (dirt > 0.18 && rng() < smoothstep(0.18, 0.46, dirt)) continue;
      if (densityMask < 0.12 && rng() > 0.48) continue;

      const edgeTaper = 1.0 - smoothstep(0.0, 0.045, trail) * 0.42;
      const dirtTaper = 1.0 - smoothstep(0.12, 0.46, dirt) * 0.38;
      const heightBoost = 0.72 + smoothstep(0.22, 0.85, densityMask) * 0.48;
      const hRand = 0.18 + Math.pow(rng(), 0.88) * 0.82;
      const bladeHeight = (minHeight + (maxHeight - minHeight) * hRand) * heightBoost * edgeTaper * dirtTaper;
      const bladeWidth = 0.78 + rng() * 0.76;

      offsets.push(x, y - 0.028, z);
      scales.push(bladeWidth, bladeHeight);
      rotations.push(rng() * Math.PI * 2);
      phases.push(rng() * Math.PI * 2);

      // Deriva as cores diretamente do terreno para fundir cada bioma sem pontas neon
      this._sampleTerrainColor(x, z, terrainCol);
      const patchTone = smoothstep(0.22, 0.82, microPatch * 0.6 + densityMask * 0.4);
      const hueShift = (rng() - 0.5) * 0.032 + (patchTone - 0.5) * 0.018;
      const satShift = (rng() - 0.5) * 0.07;
      const lumShift = (rng() - 0.5) * 0.04;

      baseCol.copy(terrainCol).lerp(lushTint, 0.1).multiplyScalar(0.76);
      tipCol.copy(terrainCol).lerp(dryTint, 0.14 * patchTone).multiplyScalar(1.18);
      baseCol.offsetHSL(hueShift * 0.6, satShift * 0.6, lumShift * 0.5);
      tipCol.offsetHSL(hueShift, satShift, lumShift);

      baseCol.r = this._clamp(baseCol.r, 0.02, 0.85);
      baseCol.g = this._clamp(baseCol.g, 0.02, 0.85);
      baseCol.b = this._clamp(baseCol.b, 0.01, 0.85);
      tipCol.r = this._clamp(tipCol.r, 0.04, 0.92);
      tipCol.g = this._clamp(tipCol.g, 0.04, 0.92);
      tipCol.b = this._clamp(tipCol.b, 0.02, 0.88);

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

    this._daySunColor = new THREE.Color(0xfff4d6);
    this._horizonSunColor = new THREE.Color(0xffb46e);

    this.material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uWindTime: { value: 0 },
        uWindStrength: { value: 0 },
        uPlayerPos: { value: new THREE.Vector3() },
        uPlayerVel: { value: new THREE.Vector2() },
        uClearRadius: { value: playerClearRadius },
        uSunDir: { value: new THREE.Vector3(...this.settings.sky.sunDirection).normalize() },
        uSunColor: { value: this._daySunColor.clone() },
        uSunIntensity: { value: 1.31 },
        uHemiSkyColor: { value: new THREE.Color(0xaad9ff) },
        uHemiGroundColor: { value: new THREE.Color(0x4b7d39) },
        uHemiIntensity: { value: 0.88 },
        uGoldenFactor: { value: 0 },
        uNightFactor: { value: 0 },
        uCampfirePos: { value: this._campfirePos.clone() },
        uCampfireIntensity: { value: 0.8 },
        uLanternPos: { value: new THREE.Vector3() },
        uLanternIntensity: { value: 0 },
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

        uniform float uWindTime;
        uniform float uWindStrength;
        uniform vec3 uPlayerPos;
        uniform vec2 uPlayerVel;
        uniform float uClearRadius;

        varying vec3 vColor;
        varying float vHeightT;
        varying vec3 vWorldPos;
        varying float vFogDepth;
        varying float vWaveCrest;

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
          float hScale = 0.55 + aScale.y * 0.9;

          // Vento em 3 camadas: ondas largas no vale, rajadas médias e tremor nas pontas
          float macroWave = sin(uWindTime * 0.72 + aOffset.x * 0.045 - aOffset.z * 0.038);
          float gustWave = sin(uWindTime * 1.55 + aOffset.x * 0.14 + aOffset.z * 0.11 + aPhase * 0.35);
          float tipFlutter = sin(uWindTime * 4.1 + aPhase * 2.1 + aOffset.x * 0.31) * 0.25;
          float stormBoost = 1.0 + uWindStrength * 2.15;
          float leanBias = uWindStrength * 0.16;

          float swayX = (macroWave * 0.065 + gustWave * 0.075 + tipFlutter * 0.045 + leanBias) * bend * hScale * stormBoost;
          float swayZ = (cos(uWindTime * 0.88 + aOffset.x * 0.05 + aOffset.z * 0.07) * 0.055 + gustWave * 0.032 + leanBias * 0.45) * bend * hScale * stormBoost;

          vec3 worldPos = aOffset + rotated;
          worldPos.x += swayX;
          worldPos.z += swayZ;
          float dispLen = length(vec2(swayX, swayZ));
          worldPos.y -= min(dispLen * 0.34, rotated.y * 0.45);

          // Abre a grama suavemente ao redor do jogador e acompanha o movimento dos pés
          vec2 toBlade = aOffset.xz - uPlayerPos.xz;
          float horizDist = length(toBlade);
          float vertDist = abs(aOffset.y - uPlayerPos.y);
          float verticalMask = 1.0 - smoothstep(0.55, 1.45, vertDist);
          float pSpeed = length(uPlayerVel);
          float effRadius = uClearRadius + clamp(pSpeed * 0.03, 0.0, 0.28);
          float clearFactor = (1.0 - smoothstep(0.14, effRadius, horizDist)) * verticalMask;

          if (clearFactor > 0.001) {
            vec2 pushDir = horizDist > 0.001 ? toBlade / horizDist : vec2(1.0, 0.0);
            vec2 velDir = pSpeed > 0.35 ? normalize(uPlayerVel) : vec2(0.0);
            vec2 finalPush = normalize(pushDir + velDir * 0.28 * clamp(pSpeed / 8.0, 0.0, 1.0));
            worldPos.xz += finalPush * clearFactor * bend * 0.46;
            worldPos.y -= clearFactor * rotated.y * 0.64;
          }

          vec4 mvPosition = modelViewMatrix * vec4(worldPos, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          vFogDepth = -mvPosition.z;
          vWorldPos = worldPos;
          vHeightT = aHeightT;
          vWaveCrest = clamp(macroWave * 0.5 + gustWave * 0.5, 0.0, 1.0);
          vColor = mix(aBaseColor, aTipColor, smoothstep(0.0, 0.94, aHeightT));
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uWindStrength;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunIntensity;
        uniform vec3 uHemiSkyColor;
        uniform vec3 uHemiGroundColor;
        uniform float uHemiIntensity;
        uniform float uGoldenFactor;
        uniform float uNightFactor;
        uniform vec3 uCampfirePos;
        uniform float uCampfireIntensity;
        uniform vec3 uLanternPos;
        uniform float uLanternIntensity;
        uniform vec3 uFogColor;
        uniform float uFogDensity;

        varying vec3 vColor;
        varying float vHeightT;
        varying vec3 vWorldPos;
        varying float vFogDepth;
        varying float vWaveCrest;

        const float INV_PI = 0.31830988618;

        void main() {
          // Irradiância alinhada ao MeshStandardMaterial do terreno (dia, golden hour e noite)
          vec3 hemiIrr = mix(uHemiGroundColor, uHemiSkyColor, mix(0.6, 1.0, vHeightT)) * (uHemiIntensity * INV_PI);
          float envApprox = mix(0.46, 0.09, uNightFactor) * 0.50;
          vec3 envTint = mix(mix(vec3(1.0), vec3(1.08, 0.90, 0.74), uGoldenFactor), vec3(0.66, 0.76, 0.95), uNightFactor);
          vec3 ambient = (hemiIrr + vec3(envApprox) * envTint) * mix(0.68, 1.08, vHeightT);

          vec3 sunN = normalize(uSunDir);
          vec3 rayDir = vWorldPos - cameraPosition;
          float rayLen = length(rayDir);
          vec3 rayFromCam = rayLen > 0.0001 ? rayDir / rayLen : vec3(0.0, 0.0, -1.0);

          float sunUp = clamp(sunN.y, 0.0, 1.0);
          float sunMask = smoothstep(-0.02, 0.12, sunN.y);
          float sunTerm = mix(sunUp, max(sunUp * 0.85 + 0.22, 0.0), vHeightT * 0.6);
          sunTerm = mix(sunTerm, max(sunTerm, 0.28 + vHeightT * 0.32), uGoldenFactor * sunMask);
          vec3 sunIrr = uSunColor * (uSunIntensity * INV_PI) * sunTerm;
          sunIrr += uSunColor * (vWaveCrest * vHeightT * clamp(uSunIntensity * 0.14, 0.0, 0.20));

          // Translucidez (fake SSS): brilho quente atravessando as lâminas contra o sol
          float backLit = pow(max(dot(rayFromCam, sunN), 0.0), 3.0);
          float tipThin = smoothstep(0.18, 1.0, vHeightT);
          float sssClear = 1.0 - uWindStrength * 0.75;
          float sssStrength = (0.36 + uGoldenFactor * 0.82) * clamp(uSunIntensity * 0.55, 0.0, 1.0) * sunMask * sssClear;
          vec3 sssTint = mix(vec3(0.95, 1.05, 0.55), vec3(1.12, 0.88, 0.42), uGoldenFactor);
          vec3 sss = uSunColor * sssTint * (backLit * 0.85 + 0.14 * uGoldenFactor) * tipThin * sssStrength * (INV_PI * 1.8);

          vec3 totalLight = ambient + sunIrr + sss;

          // Luz quente da fogueira do spawn
          if (uCampfireIntensity > 0.01) {
            float cd = length(vWorldPos - uCampfirePos);
            float cRange = 16.0;
            if (cd < cRange) {
              float cAtt = pow(clamp(1.0 - pow(cd / cRange, 4.0), 0.0, 1.0), 2.0) / (cd * cd + 1.2);
              totalLight += vec3(1.0, 0.56, 0.22) * (uCampfireIntensity * 0.85 * cAtt);
            }
          }

          // Luz quente da lanterna do jogador à noite
          if (uLanternIntensity > 0.01) {
            float ld = length(vWorldPos - uLanternPos);
            float lRange = 14.0;
            if (ld < lRange) {
              float lAtt = pow(clamp(1.0 - pow(ld / lRange, 4.0), 0.0, 1.0), 2.0) / (ld * ld + 0.85);
              totalLight += vec3(1.0, 0.72, 0.36) * (uLanternIntensity * 0.95 * lAtt);
            }
          }

          vec3 litColor = vColor * totalLight;
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
          vec3 finalColor = mix(litColor, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(finalColor, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.frustumCulled = false;
    mesh.name = 'grass';
    return mesh;
  }

  update(time, playerPosition, env = null) {
    const u = this.material.uniforms;
    const dt = this._lastTime > 0 ? Math.min(Math.max(time - this._lastTime, 0), 0.1) : 0.016;
    this._lastTime = time;

    const storm = env?.stormIntensity ?? 0;
    this._windTime += dt * (1.0 + storm * 1.45);
    u.uWindTime.value = this._windTime;
    u.uWindStrength.value = storm;
    u.uPlayerPos.value.copy(playerPosition);

    if (!env) return;

    if (env.playerVelocity) {
      u.uPlayerVel.value.set(env.playerVelocity.x, env.playerVelocity.z);
    }
    if (env.sunDir) {
      u.uSunDir.value.copy(env.sunDir);
      if (!env.sunColor) {
        const warmMix = 1.0 - THREE.MathUtils.clamp((env.sunDir.y - 0.05) / 0.32, 0.0, 1.0);
        u.uSunColor.value.copy(this._daySunColor).lerp(this._horizonSunColor, warmMix * 0.72);
      }
    }
    if (env.sunColor) {
      u.uSunColor.value.copy(env.sunColor);
    }
    if (typeof env.sunIntensity === 'number') {
      u.uSunIntensity.value = env.sunIntensity;
    }
    if (env.hemiSkyColor) {
      u.uHemiSkyColor.value.copy(env.hemiSkyColor);
    }
    if (env.hemiGroundColor) {
      u.uHemiGroundColor.value.copy(env.hemiGroundColor);
    }
    if (typeof env.hemiIntensity === 'number') {
      u.uHemiIntensity.value = env.hemiIntensity;
    }
    if (typeof env.goldenFactor === 'number') {
      u.uGoldenFactor.value = env.goldenFactor;
    }
    if (typeof env.nightFactor === 'number') {
      u.uNightFactor.value = env.nightFactor;
      const flicker = 1.0 + Math.sin(time * 7.8) * 0.09 + Math.sin(time * 13.4) * 0.05;
      u.uCampfireIntensity.value = THREE.MathUtils.lerp(1.5, 9.5, env.nightFactor) * flicker;
    }
    if (env.fogColor) {
      u.uFogColor.value.copy(env.fogColor);
    }
    if (typeof env.fogDensity === 'number') {
      u.uFogDensity.value = env.fogDensity;
    }
    if (env.lantern) {
      u.uLanternIntensity.value = env.lantern.intensity;
      env.lantern.getWorldPosition(u.uLanternPos.value);
    }
  }
}