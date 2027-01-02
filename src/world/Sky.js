import * as THREE from 'three';
import { createSeededRandom } from '../core/noise.js';

const TAU = Math.PI * 2;

function smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export class Sky {
  constructor(scene, settings) {
    this.settings = settings;
    this.sunDirection = new THREE.Vector3(...settings.sky.sunDirection).normalize();

    // Eixo horizontal normalizado para sol e lua percorrerem a mesma abóbada esférica
    const horizLen = Math.hypot(this.sunDirection.x, this.sunDirection.z) || 1;
    this._sunAxisX = this.sunDirection.x / horizLen;
    this._sunAxisZ = this.sunDirection.z / horizLen;
    this._sunPerpX = -this._sunAxisZ;
    this._sunPerpZ = this._sunAxisX;
    this._orbitTilt = 0.52; // ~30°: mantém sombras direcionais bonitas mesmo ao meio-dia

    this.time = Math.PI * 0.25; // Começa de manhã
    this.speed = settings.sky.time?.speed ?? 0.05; // radianos/segundo (base). Game controla o multiplicador.
    this.group = new THREE.Group();
    this.clouds = [];
    this._elapsed = 0;
    this._stormIntensity = 0;
    this._nightFactor = 0; // 0 = dia, 1 = noite
    this._goldenFactor = 0; // pico no fim da tarde e suave no amanhecer
    this._eveningGolden = 0; // só fim da tarde (god rays)

    this.currentSunDir = this.sunDirection.clone();
    this.currentMoonDir = this.sunDirection.clone().negate();
    this.currentSunIntensity = 1.65;

    this._baseSunColor = new THREE.Color(0xfff4d6);
    this._stormSunColor = new THREE.Color(0xdce8f0);
    this._stormFogColor = new THREE.Color(settings.windBoundary?.fogColor ?? 0xe4f1f8);

    this._initPalettes();
    this._buildDome();
    this._buildSun();
    this._buildStars();
    this._buildMoon();
    this._buildClouds();

    this._updateSkyColors();
    this._updateMoon();

    scene.add(this.group);
  }

  _initPalettes() {
    const mk = (t, top, mid, horizon, sun, cloud, cloudShadow, hemiSky, hemiGround, fog) => ({
      t,
      top: new THREE.Color(top),
      mid: new THREE.Color(mid),
      horizon: new THREE.Color(horizon),
      sun: new THREE.Color(sun),
      cloud: new THREE.Color(cloud),
      cloudShadow: new THREE.Color(cloudShadow),
      hemiSky: new THREE.Color(hemiSky),
      hemiGround: new THREE.Color(hemiGround),
      fog: new THREE.Color(fog),
    });

    // Keyframes em radianos ao longo do ciclo [0, 2π):
    // 0 = amanhecer | π/2 = meio-dia | π = pôr do sol | 3π/2 = meia-noite
    this._keys = [
      mk(0.0, 0x26487f, 0x996b8c, 0xffad73, 0xffaa63, 0xffd0ad, 0x5c4f6b, 0xf2bf99, 0x3a4834, 0xbd9f99),
      mk(0.3, 0x2d69b8, 0x7da4d4, 0xf5caa2, 0xffd79e, 0xfff0dc, 0x7f96b5, 0xcadbf0, 0x46613a, 0xa8c2c7),
      mk(0.68, 0x2674c9, 0x6cb7eb, 0xc4e2e6, 0xfff1cf, 0xfcfaf6, 0x8ea9c4, 0xa8d9f8, 0x4d703b, 0x90c4cc),
      mk(Math.PI * 0.5, 0x1f64c2, 0x64b0e8, 0xc0e1e6, 0xfff6e0, 0xffffff, 0x96b3cc, 0xa6dcff, 0x4f763d, 0x8cc2cb),
      mk(2.38, 0x2962ad, 0x7d9cc7, 0xdfcfb6, 0xffdc9e, 0xffe8cc, 0x7c8ca3, 0xd8d8df, 0x525d35, 0xa3bebd),
      mk(2.8, 0x294b8c, 0xc98055, 0xffb366, 0xff9f45, 0xffc48f, 0x59516b, 0xffbe80, 0x4d3f26, 0xc29e88),
      mk(Math.PI, 0x192552, 0x734669, 0xe87643, 0xff652e, 0xdc7a62, 0x352c4a, 0x8f6b8e, 0x28292b, 0x69677d),
      mk(3.4, 0x0b1636, 0x223059, 0x3c486e, 0xff7040, 0x364463, 0x131d36, 0x3e5482, 0x182120, 0x223149),
      mk(3.76, 0x050b1c, 0x0b1630, 0x172845, 0xff7040, 0x1b2944, 0x0c1324, 0x304a7d, 0x131c1b, 0x111f34),
      mk(Math.PI * 1.5, 0x040917, 0x091329, 0x14243e, 0xff7040, 0x18253d, 0x0a101e, 0x2d4678, 0x111a1a, 0x0e1c30),
      mk(5.74, 0x060c1f, 0x101d3b, 0x233352, 0xff8b55, 0x273552, 0x10182b, 0x354d7c, 0x151e1e, 0x16243a),
      mk(6.02, 0x142a59, 0x4f486e, 0xb8766a, 0xff9452, 0x9c7273, 0x2e2e4a, 0x8a758c, 0x262d27, 0x626273),
    ];

    this.currentTopColor = new THREE.Color();
    this.currentMidColor = new THREE.Color();
    this.currentHorizonColor = new THREE.Color();
    this.currentSunColor = new THREE.Color();
    this.currentCloudColor = new THREE.Color();
    this.currentCloudShadowColor = new THREE.Color();
    this.currentHemiSkyColor = new THREE.Color();
    this.currentHemiGroundColor = new THREE.Color();
    this.currentFogColor = new THREE.Color();
  }

  _buildDome() {
    this._stormTopColor = new THREE.Color(0x9ab0bf);
    this._stormMidColor = new THREE.Color(0xc8d9e3);
    this._stormHorizonColor = new THREE.Color(0xe4f1f8);

    const geometry = new THREE.SphereGeometry(this.settings.sky.radius, 36, 24);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(0x1f64c2) },
        uMidColor: { value: new THREE.Color(0x64b0e8) },
        uHorizonColor: { value: new THREE.Color(0xc0e1e6) },
        uSunDir: { value: this.currentSunDir.clone() },
        uMoonDir: { value: this.currentMoonDir.clone() },
        uSunColor: { value: new THREE.Color(0xfff4d6) },
        uSunVis: { value: 1.0 },
        uGolden: { value: 0.0 },
        uNight: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uMoonDir;
        uniform vec3 uSunColor;
        uniform float uSunVis;
        uniform float uGolden;
        uniform float uNight;
        varying vec3 vWorldDir;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);

          // Degradê mais rico do horizonte até o zênite
          vec3 skyColor = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
          skyColor = mix(skyColor, uTopColor, smoothstep(0.22, 0.88, h));

          // Brilho quente concentrado no horizonte do lado do sol (scattering Mie no fim de tarde)
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float horizonBand = pow(1.0 - h, 3.2);
          float mieWide = pow(sunDot, 2.6) * (0.28 + uGolden * 0.65) * (0.35 + horizonBand * 0.65);
          float halo = pow(sunDot, 16.0) * (0.22 + uGolden * 0.35);
          float core = pow(sunDot, 360.0) * 1.45;

          skyColor += uSunColor * (mieWide + halo + core) * uSunVis;

          // Leve brilho frio ao redor da lua durante a noite
          float moonDot = max(dot(dir, normalize(uMoonDir)), 0.0);
          float moonHalo = pow(moonDot, 18.0) * 0.16 + pow(moonDot, 3.0) * 0.04;
          skyColor += vec3(0.45, 0.62, 0.92) * moonHalo * uNight * smoothstep(-0.08, 0.08, uMoonDir.y);

          // Abaixo do horizonte acompanha suavemente a cor da névoa
          float below = smoothstep(-0.02, -0.25, dir.y);
          skyColor = mix(skyColor, uHorizonColor * 0.72, below);

          gl_FragColor = vec4(skyColor, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.domeMaterial = material;
    this.domeUniforms = material.uniforms;
    this.dome = new THREE.Mesh(geometry, material);
    this.dome.renderOrder = -10;
    this.group.add(this.dome);
  }

  _buildSun() {
    const sunGeom = new THREE.SphereGeometry(12.5, 20, 14);
    const sunMat = new THREE.MeshBasicMaterial({
      color: this._baseSunColor.clone(),
      transparent: true,
      opacity: 1.0,
      fog: false,
      depthWrite: false,
    });
    const sun = new THREE.Mesh(sunGeom, sunMat);
    sun.position.copy(this.currentSunDir).multiplyScalar(this.settings.sky.radius * 0.84);

    this.sunMaterial = sunMat;
    this.sun = sun;
    this.group.add(sun);
  }

  _buildStars() {
    const starCount = 1500;
    const starGeometry = new THREE.BufferGeometry();
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    const sizes = new Float32Array(starCount);
    const phases = new Float32Array(starCount);
    const starRadius = this.settings.sky.radius * 0.92;

    const rng = createSeededRandom(this.settings.seed + 777);
    const cTemp = new THREE.Color();

    for (let i = 0; i < starCount; i++) {
      const theta = rng() * TAU;
      const phi = Math.acos(rng() * 0.98 + 0.02); // hemisfério superior limpo
      positions[i * 3] = starRadius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = starRadius * Math.cos(phi);
      positions[i * 3 + 2] = starRadius * Math.sin(phi) * Math.sin(theta);

      const tint = rng();
      if (tint < 0.25) {
        cTemp.setHex(0xb8d4ff); // azuladas
      } else if (tint < 0.78) {
        cTemp.setHex(0xf7f6f0); // branco-neutro
      } else {
        cTemp.setHex(0xffdfba); // levemente quentes
      }
      const bright = 0.65 + rng() * 0.35;
      colors[i * 3] = cTemp.r * bright;
      colors[i * 3 + 1] = cTemp.g * bright;
      colors[i * 3 + 2] = cTemp.b * bright;

      sizes[i] = 0.7 + Math.pow(rng(), 2.2) * 2.2;
      phases[i] = rng() * TAU;
    }

    starGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    starGeometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    starGeometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const pr = Math.min(window.devicePixelRatio || 1, 2);

    this._starMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 0 },
        uTime: { value: 0 },
        uPixelRatio: { value: pr },
      },
      vertexShader: /* glsl */ `
        attribute float size;
        attribute vec3 aColor;
        attribute float aPhase;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec3 dir = normalize(position);
          float horizonFade = smoothstep(0.02, 0.28, dir.y);
          float twinkle = 0.74 + 0.26 * sin(uTime * (1.2 + fract(aPhase) * 2.2) + aPhase);
          vColor = aColor;
          vAlpha = horizonFade * twinkle;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(size * uPixelRatio * (460.0 / max(-mvPosition.z, 1.0)), 1.0, 5.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float dist = length(gl_PointCoord - vec2(0.5));
          if (dist > 0.5) discard;
          float core = 1.0 - smoothstep(0.0, 0.42, dist);
          float alpha = core * core * vAlpha * uOpacity;
          gl_FragColor = vec4(vColor, alpha);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.stars = new THREE.Points(starGeometry, this._starMaterial);
    this.stars.renderOrder = -8;
    this.group.add(this.stars);
  }

  _buildMoon() {
    const moonGeom = new THREE.SphereGeometry(11.5, 24, 16);
    const moonMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xf2f4ff),
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    const moon = new THREE.Mesh(moonGeom, moonMat);

    const craterMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x9ca7bd),
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    const crater = new THREE.Mesh(new THREE.SphereGeometry(11.5, 24, 16), craterMat);
    crater.scale.set(0.92, 0.92, 0.98);
    crater.position.x = 2.4;
    moon.add(crater);

    this.group.add(moon);
    this.moon = moon;
    this.moonMaterial = moonMat;
    this._moonCraterMat = craterMat;
  }

  _buildClouds() {
    const rng = createSeededRandom(this.settings.seed + 505);
    const puffGeom = new THREE.IcosahedronGeometry(1, 2);

    this._stormCloudColor = new THREE.Color(0xc5d4df);
    this._stormCloudShadow = new THREE.Color(0x889cab);
    this._baseCloudOpacity = 0.88;
    this._nightCloudOpacity = 0.42;
    this._stormCloudOpacity = 0.56;

    const cloudMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uLitColor: { value: new THREE.Color(0xffffff) },
        uShadowColor: { value: new THREE.Color(0x96b3cc) },
        uSunColor: { value: new THREE.Color(0xfff4d6) },
        uSunDir: { value: this.currentSunDir.clone() },
        uGolden: { value: 0.0 },
        uOpacity: { value: this._baseCloudOpacity },
      },
      vertexShader: /* glsl */ `
        uniform vec3 uSunDir;
        varying vec3 vViewNormal;
        varying vec3 vViewDir;
        varying vec3 vUpView;
        varying vec3 vSunView;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          vViewNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPosition.xyz);
          vUpView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          vSunView = normalize((viewMatrix * vec4(normalize(uSunDir), 0.0)).xyz);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uLitColor;
        uniform vec3 uShadowColor;
        uniform vec3 uSunColor;
        uniform float uGolden;
        uniform float uOpacity;
        varying vec3 vViewNormal;
        varying vec3 vViewDir;
        varying vec3 vUpView;
        varying vec3 vSunView;

        void main() {
          vec3 n = normalize(vViewNormal);
          vec3 upView = normalize(vUpView);
          vec3 sunView = normalize(vSunView);
          vec3 viewDir = normalize(vViewDir);

          float topShade = smoothstep(-0.55, 0.72, dot(n, upView));
          float sunLight = smoothstep(-0.25, 0.85, dot(n, sunView));
          vec3 col = mix(uShadowColor, uLitColor, clamp(topShade * 0.65 + sunLight * 0.45, 0.0, 1.0));

          // Borda quente quando o sol está baixo (golden hour / amanhecer)
          float rim = pow(clamp(1.0 - max(dot(n, viewDir), 0.0), 0.0, 1.0), 2.4);
          float backLight = pow(max(dot(-viewDir, sunView), 0.0), 3.0);
          col += uSunColor * (rim * backLight * (0.28 + uGolden * 0.75) + backLight * uGolden * 0.16);

          gl_FragColor = vec4(col, uOpacity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.cloudMaterial = cloudMat;

    const count = this.settings.sky.cloudCount;
    for (let i = 0; i < count; i++) {
      const cloud = new THREE.Group();
      const puffs = 4 + Math.floor(rng() * 4);
      const baseScale = 8 + rng() * 11;

      for (let p = 0; p < puffs; p++) {
        const puff = new THREE.Mesh(puffGeom, cloudMat);
        const s = (0.7 + rng() * 0.75) * baseScale;
        puff.scale.set(s * 1.45, s * 0.68, s * 1.05);
        puff.position.set(
          (p - (puffs - 1) * 0.5) * baseScale * 0.95 + (rng() - 0.5) * 4,
          (rng() - 0.35) * baseScale * 0.38,
          (rng() - 0.5) * baseScale * 0.65
        );
        cloud.add(puff);
      }

      const angle = (i / count) * TAU + (rng() - 0.5) * 0.3;
      const dist = 140 + rng() * 185;
      const altitude = 92 + rng() * 58;

      cloud.position.set(Math.cos(angle) * dist, altitude, Math.sin(angle) * dist);
      cloud.rotation.y = rng() * TAU;
      cloud.userData = {
        angle,
        dist,
        altitude,
        speed: 0.0045 + rng() * 0.004,
      };

      this.group.add(cloud);
      this.clouds.push(cloud);
    }
  }

  setStormIntensity(intensity) {
    this._stormIntensity = THREE.MathUtils.clamp(intensity, 0, 1);
    this._updateSkyColors();
    this._updateMoon();
  }

  // Velocidade do ciclo em radianos/segundo (Game chama a cada frame)
  setSpeed(speed) {
    this.speed = Math.max(0, speed);
  }

  update(dt, focusPos) {
    this.group.position.set(focusPos.x, 0, focusPos.z);
    this._elapsed += dt;

    // Único lugar onde o tempo avança (Game controla this.speed)
    this.time = (this.time + dt * this.speed) % TAU;
    if (this.time < 0) this.time += TAU;

    this._updateSkyColors();
    this._updateMoon();

    for (const cloud of this.clouds) {
      cloud.userData.angle += cloud.userData.speed * dt;
      cloud.position.set(
        Math.cos(cloud.userData.angle) * cloud.userData.dist,
        cloud.userData.altitude,
        Math.sin(cloud.userData.angle) * cloud.userData.dist
      );
      cloud.lookAt(focusPos.x, cloud.userData.altitude, focusPos.z);
    }
  }

  _updateMoon() {
    const r = this.settings.sky.radius * 0.84;
    this.currentMoonDir.copy(this.currentSunDir).negate();
    this.moon.position.copy(this.currentMoonDir).multiplyScalar(r);
    this.moon.lookAt(this.group.position);

    const moonY = this.currentMoonDir.y;
    const visible = smoothstep(0.02, 0.18, moonY);
    const moonOpacity = visible * (1.0 - this._stormIntensity * 0.72);
    this.moonMaterial.opacity = moonOpacity * 0.94;
    if (this._moonCraterMat) this._moonCraterMat.opacity = moonOpacity * 0.5;
  }

  _sampleKeyframes(t) {
    const keys = this._keys;
    const n = keys.length;
    let idxA = n - 1;
    let idxB = 0;
    let u = 0;

    for (let i = 0; i < n; i++) {
      const a = keys[i];
      const b = keys[(i + 1) % n];
      if (i < n - 1) {
        if (t >= a.t && t < b.t) {
          idxA = i;
          idxB = i + 1;
          u = (t - a.t) / (b.t - a.t);
          break;
        }
      } else {
        const span = TAU - a.t + b.t;
        const dist = t >= a.t ? t - a.t : TAU - a.t + t;
        idxA = i;
        idxB = 0;
        u = THREE.MathUtils.clamp(dist / span, 0, 1);
      }
    }

    const ka = keys[idxA];
    const kb = keys[idxB];
    const s = u * u * (3 - 2 * u);
    const w = u * 0.3 + s * 0.7;

    this.currentTopColor.lerpColors(ka.top, kb.top, w);
    this.currentMidColor.lerpColors(ka.mid, kb.mid, w);
    this.currentHorizonColor.lerpColors(ka.horizon, kb.horizon, w);
    this.currentSunColor.lerpColors(ka.sun, kb.sun, w);
    this.currentCloudColor.lerpColors(ka.cloud, kb.cloud, w);
    this.currentCloudShadowColor.lerpColors(ka.cloudShadow, kb.cloudShadow, w);
    this.currentHemiSkyColor.lerpColors(ka.hemiSky, kb.hemiSky, w);
    this.currentHemiGroundColor.lerpColors(ka.hemiGround, kb.hemiGround, w);
    this.currentFogColor.lerpColors(ka.fog, kb.fog, w);
  }

  _updateSkyColors() {
    const t = ((this.time % TAU) + TAU) % TAU;
    this._sampleKeyframes(t);

    // Sol percorre arco esférico unitário inclinado (nasce t=0, auge t=π/2, põe t=π)
    const rawY = Math.sin(t);
    const rawH = Math.cos(t);
    const cosT = Math.cos(this._orbitTilt);
    const sinT = Math.sin(this._orbitTilt);
    this.currentSunDir
      .set(
        this._sunAxisX * rawH + this._sunPerpX * (rawY * sinT),
        rawY * cosT,
        this._sunAxisZ * rawH + this._sunPerpZ * (rawY * sinT)
      )
      .normalize();
    this.currentMoonDir.copy(this.currentSunDir).negate();

    const sunY = this.currentSunDir.y;
    const s = this._stormIntensity;

    // Fatores contínuos usados por céu, neblina, luzes, grama e god rays
    this._nightFactor = THREE.MathUtils.clamp((0.08 - sunY) / 0.28, 0, 1);
    const lowSunBand = smoothstep(-0.04, 0.14, sunY) * (1.0 - smoothstep(0.24, 0.48, sunY));
    const isAfternoon = smoothstep(0.2, -0.35, rawH);
    this._eveningGolden = lowSunBand * isAfternoon;
    this._goldenFactor = lowSunBand * THREE.MathUtils.lerp(0.62, 1.0, isAfternoon);

    // Intensidade física do sol (baixa e quente no fim de tarde, forte ao meio-dia, 0 à noite)
    const dayArc = smoothstep(-0.03, 0.22, sunY);
    const goldenBoost = 1.0 + this._goldenFactor * 0.18;
    this.currentSunIntensity = Math.pow(dayArc, 0.85) * 1.9 * goldenBoost * (1.0 - s * 0.65);

    // Mistura de tempestade / nevasca nas bordas
    if (s > 0) {
      this.currentTopColor.lerp(this._stormTopColor, s);
      this.currentMidColor.lerp(this._stormMidColor, s);
      this.currentHorizonColor.lerp(this._stormHorizonColor, s);
      this.currentSunColor.lerp(this._stormSunColor, s * 0.8);
      this.currentCloudColor.lerp(this._stormCloudColor, s);
      this.currentCloudShadowColor.lerp(this._stormCloudShadow, s);
      this.currentFogColor.lerp(this._stormFogColor, s);
      this.currentHemiSkyColor.lerp(this._stormMidColor, s * 0.7);
    }

    const sunVis = smoothstep(-0.04, 0.09, sunY) * (1.0 - s * 0.86);

    if (this.domeUniforms) {
      this.domeUniforms.uTopColor.value.copy(this.currentTopColor);
      this.domeUniforms.uMidColor.value.copy(this.currentMidColor);
      this.domeUniforms.uHorizonColor.value.copy(this.currentHorizonColor);
      this.domeUniforms.uSunDir.value.copy(this.currentSunDir);
      this.domeUniforms.uMoonDir.value.copy(this.currentMoonDir);
      this.domeUniforms.uSunColor.value.copy(this.currentSunColor);
      this.domeUniforms.uSunVis.value = sunVis;
      this.domeUniforms.uGolden.value = this._goldenFactor * (1.0 - s);
      this.domeUniforms.uNight.value = this._nightFactor * (1.0 - s * 0.8);
    }

    if (this.sun) {
      this.sun.position.copy(this.currentSunDir).multiplyScalar(this.settings.sky.radius * 0.84);
      if (this.sunMaterial) {
        this.sunMaterial.color.copy(this.currentSunColor);
        this.sunMaterial.opacity = smoothstep(0.0, 0.08, sunY) * (1.0 - s * 0.85);
      }
    }

    if (this._starMaterial) {
      const starNight = smoothstep(0.2, 0.88, this._nightFactor);
      this._starMaterial.uniforms.uOpacity.value = starNight * (1.0 - s * 0.9);
      this._starMaterial.uniforms.uTime.value = this._elapsed;
    }

    if (this.cloudMaterial) {
      const cu = this.cloudMaterial.uniforms;
      cu.uLitColor.value.copy(this.currentCloudColor);
      cu.uShadowColor.value.copy(this.currentCloudShadowColor);
      cu.uSunColor.value.copy(this.currentSunColor);
      cu.uSunDir.value.copy(this.currentSunDir);
      cu.uGolden.value = this._goldenFactor * (1.0 - s);
      const dayNightOp = THREE.MathUtils.lerp(this._baseCloudOpacity, this._nightCloudOpacity, this._nightFactor);
      cu.uOpacity.value = THREE.MathUtils.lerp(dayNightOp, this._stormCloudOpacity, s);
    }
  }
}