import * as THREE from 'three';
import { createSeededRandom } from '../core/noise.js';

export class Sky {
  constructor(scene, settings) {
    this.settings = settings;
    this.sunDirection = new THREE.Vector3(...settings.sky.sunDirection).normalize();
    this.time = Math.PI * 0.25; // Começa de manhã
    this.speed = settings.sky.time?.speed ?? 0.05; // radianos/segundo (base). Game controla o multiplicador.
    this.group = new THREE.Group();
    this.clouds = [];
    this._stormIntensity = 0;
    this._nightFactor = 0; // 0 = dia, 1 = noite

    this._baseSunColor = new THREE.Color(0xfff8d6);
    this._stormSunColor = new THREE.Color(0xdce8f0);

    this._buildDome();
    this._buildSun();
    this._buildStars();
    this._buildMoon();
    this._buildClouds();

    scene.add(this.group);
  }

  _buildDome() {
    this._baseTopColor = new THREE.Color(0x2d82d6);
    this._baseMidColor = new THREE.Color(0x7ac3f2);
    this._baseHorizonColor = new THREE.Color(0xd2eefc);

    this._stormTopColor = new THREE.Color(0x9ab0bf);
    this._stormMidColor = new THREE.Color(0xc8d9e3);
    this._stormHorizonColor = new THREE.Color(0xe4f1f8);

    const geometry = new THREE.SphereGeometry(this.settings.sky.radius, 32, 20);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: this._baseTopColor.clone() },
        uMidColor: { value: this._baseMidColor.clone() },
        uHorizonColor: { value: this._baseHorizonColor.clone() },
        uSunDir: { value: this.sunDirection.clone() },
        uSunIntensity: { value: 1.0 },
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
        uniform float uSunIntensity;
        varying vec3 vWorldDir;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);

          vec3 skyColor = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.34, h));
          skyColor = mix(skyColor, uTopColor, smoothstep(0.28, 0.9, h));

          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0001);
          float halo = pow(sunDot, 12.0) * 0.25;
          float core = pow(sunDot, 220.0) * 0.95;
          skyColor += vec3(1.0, 0.96, 0.82) * (halo + core) * uSunIntensity;

          gl_FragColor = vec4(skyColor, 1.0);
        }
      `,
    });

    this.domeMaterial = material;
    this.domeUniforms = material.uniforms;
    this.dome = new THREE.Mesh(geometry, material);
    this.group.add(this.dome);
  }

  _buildSun() {
    const sunGeom = new THREE.SphereGeometry(18, 16, 12);
    const sunMat = new THREE.MeshBasicMaterial({
      color: this._baseSunColor.clone(),
      transparent: true,
      opacity: 1.0,
      fog: false,
      depthWrite: false,
    });
    const sun = new THREE.Mesh(sunGeom, sunMat);
    sun.position.copy(this.sunDirection).multiplyScalar(this.settings.sky.radius * 0.84);

    this.sunMaterial = sunMat;
    this.sun = sun;
    this.group.add(sun);
  }

  _buildStars() {
    // Campo de estrelas fixo na abóbada, um pouco abaixo do raio do domo
    const starCount = 1200;
    const starGeometry = new THREE.BufferGeometry();
    const positions = new Float32Array(starCount * 3);
    const sizes = new Float32Array(starCount);
    const starRadius = this.settings.sky.radius * 0.92;

    const rng = createSeededRandom(this.settings.seed + 777);

    for (let i = 0; i < starCount; i++) {
      // Distribuição apenas no hemisfério superior (e um pouco abaixo do horizonte)
      const theta = rng() * Math.PI * 2; // azimute
      const phi = Math.acos(rng() * 1.15 - 0.05); // evita estrelas muito abaixo do horizonte
      positions[i * 3] = starRadius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = starRadius * Math.cos(phi);
      positions[i * 3 + 2] = starRadius * Math.sin(phi) * Math.sin(theta);

      // Brilho variado
      sizes[i] = 0.6 + rng() * 1.8;
    }

    starGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

    this._starMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 0 }, // 0 = invisível (dia), 1 = pleno (noite)
      },
      vertexShader: /* glsl */ `
        attribute float size;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * (500.0 / -mvPosition.z);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        void main() {
          float dist = length(gl_PointCoord - vec2(0.5));
          if (dist > 0.5) discard;
          float alpha = (1.0 - smoothstep(0.0, 0.35, dist)) * uOpacity;
          gl_FragColor = vec4(1.0, 1.0, 0.95, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.stars = new THREE.Points(starGeometry, this._starMaterial);
    this.group.add(this.stars);
  }

  _buildMoon() {
    // Lua: esfera branca que percorre o arco oposto ao sol
    const moonGeom = new THREE.SphereGeometry(12, 24, 16);
    const moonMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xf5f3e7),
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    const moon = new THREE.Mesh(moonGeom, moonMat);

    // "Crateras" simples: esfera menor mais escura deslocada, dá leitura de fase
    const craterMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xb9b6a6),
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    const crater = new THREE.Mesh(new THREE.SphereGeometry(12, 24, 16), craterMat);
    crater.scale.set(0.92, 0.92, 0.98);
    crater.position.x = 2.4; // sombra deslocada => aparência de lua crescente/minguante
    moon.add(crater);

    this.group.add(moon);
    this.moon = moon;
    this.moonMaterial = moonMat;
    this._moonCraterMat = craterMat;
  }

  _buildClouds() {
    const rng = createSeededRandom(this.settings.seed + 505);
    const puffGeom = new THREE.IcosahedronGeometry(1, 2);

    this._baseCloudColor = new THREE.Color(0xffffff);
    this._stormCloudColor = new THREE.Color(0xc5d4df);
    this._baseCloudOpacity = 0.9;
    this._stormCloudOpacity = 0.52;

    const cloudMat = new THREE.MeshBasicMaterial({
      color: this._baseCloudColor.clone(),
      transparent: true,
      opacity: this._baseCloudOpacity,
      fog: false,
      depthWrite: false,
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

      const angle = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.3;
      const dist = 140 + rng() * 185;
      const altitude = 92 + rng() * 58;

      cloud.position.set(Math.cos(angle) * dist, altitude, Math.sin(angle) * dist);
      cloud.rotation.y = rng() * Math.PI * 2;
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
    if (!this.domeUniforms) return;
    const i = THREE.MathUtils.clamp(intensity, 0, 1);
    this._stormIntensity = i;

    this.domeUniforms.uTopColor.value.lerpColors(this._baseTopColor, this._stormTopColor, i);
    this.domeUniforms.uMidColor.value.lerpColors(this._baseMidColor, this._stormMidColor, i);
    this.domeUniforms.uHorizonColor.value.lerpColors(
      this._baseHorizonColor,
      this._stormHorizonColor,
      i
    );
    this.domeUniforms.uSunIntensity.value = 1.0 - i * 0.85;

    if (this.sunMaterial) {
      this.sunMaterial.opacity = 1.0 - i * 0.8;
      this.sunMaterial.color.lerpColors(this._baseSunColor, this._stormSunColor, i);
    }

    if (this.cloudMaterial) {
      this.cloudMaterial.color.lerpColors(this._baseCloudColor, this._stormCloudColor, i);
      this.cloudMaterial.opacity = THREE.MathUtils.lerp(
        this._baseCloudOpacity,
        this._stormCloudOpacity,
        i
      );
    }
  }

  // Velocidade do ciclo em radianos/segundo (Game chama a cada frame)
  setSpeed(speed) {
    this.speed = Math.max(0, speed);
  }

  update(dt, focusPos) {
    this.group.position.set(focusPos.x, 0, focusPos.z);

    // Único lugar onde o tempo avança (Game controla this.speed)
    this.time += dt * this.speed;
    if (this.time >= 2 * Math.PI) {
      this.time -= 2 * Math.PI;
    }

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
    // Lua percorre o mesmo arco do sol, mas em oposição (nasce quando o sol se põe)
    const moonHeight = -Math.sin(this.time); // oposto à altura do sol
    const moonY = moonHeight * this.settings.sky.radius * 0.84;

    // Direção horizontal oposta à do sol
    const dirX = -this.sunDirection.x;
    const dirZ = -this.sunDirection.z;
    const horizonScale = Math.cos(this.time); // 1 no nascer, 0 no auge

    this.moon.position.set(
      dirX * this.settings.sky.radius * 0.84 * horizonScale,
      moonY,
      dirZ * this.settings.sky.radius * 0.84 * horizonScale
    );

    // Visível quando está acima do horizonte; some suavemente perto dele
    const visible = THREE.MathUtils.clamp((moonHeight - 0.05) / 0.15, 0, 1);
    const moonOpacity = visible * (1.0 - this._stormIntensity * 0.7);
    this.moonMaterial.opacity = moonOpacity * 0.95;
    if (this._moonCraterMat) this._moonCraterMat.opacity = moonOpacity * 0.55;
  }

  _updateSkyColors() {
    const t = this.time;

    // Fator noite: 0 de dia, 1 de noite (usado pelas estrelas)
    const sunHeight = Math.sin(t);
    this._nightFactor = THREE.MathUtils.clamp((0.12 - sunHeight) / 0.35, 0, 1);

    // Estrelas aparecem à noite e somem na tempestade
    if (this._starMaterial) {
      this._starMaterial.uniforms.uOpacity.value =
        this._nightFactor * (1.0 - this._stormIntensity * 0.85);
    }

    if (this.domeUniforms) {
      let topColor, midColor, horizonColor;

      if (t < Math.PI / 4) { // Amanhecer (0 a π/4)
        const ratio = t / (Math.PI / 4);
        topColor = this._baseTopColor.clone();
        midColor = this._baseMidColor.clone();
        horizonColor = this._baseHorizonColor.clone();
        // Cores quentes do amanhecer
        topColor.lerpColors(new THREE.Color(0xff6b35), topColor, ratio);
        midColor.lerpColors(new THREE.Color(0xffa07a), midColor, ratio);
        horizonColor.lerpColors(new THREE.Color(0xffd1a1), horizonColor, ratio);
      } else if (t < 3 * Math.PI / 4) { // Dia (π/4 a 3π/4)
        topColor = this._baseTopColor.clone();
        midColor = this._baseMidColor.clone();
        horizonColor = this._baseHorizonColor.clone();
      } else if (t < 5 * Math.PI / 4) { // Entardecer (3π/4 a 5π/4)
        const ratio = (t - 3 * Math.PI / 4) / (Math.PI / 2);
        topColor = this._baseTopColor.clone();
        midColor = this._baseMidColor.clone();
        horizonColor = this._baseHorizonColor.clone();
        // Cores roxas/azuis do entardecer
        topColor.lerpColors(new THREE.Color(0x4f2e84), topColor, ratio);
        midColor.lerpColors(new THREE.Color(0x8b5aeb), midColor, ratio);
        horizonColor.lerpColors(new THREE.Color(0x7c88aa), horizonColor, ratio);
      } else { // Noite (5π/4 a 2π)
        topColor = new THREE.Color(0x0a0a2e);
        midColor = new THREE.Color(0x0f0f35);
        horizonColor = new THREE.Color(0x1a1a3a);
      }

      this.domeUniforms.uTopColor.value.copy(topColor);
      this.domeUniforms.uMidColor.value.copy(midColor);
      this.domeUniforms.uHorizonColor.value.copy(horizonColor);

      // Mistura as cores de tempestade (vento nas bordas) por cima das cores do ciclo
      const s = this._stormIntensity;
      if (s > 0) {
        this.domeUniforms.uTopColor.value.lerp(this._stormTopColor, s);
        this.domeUniforms.uMidColor.value.lerp(this._stormMidColor, s);
        this.domeUniforms.uHorizonColor.value.lerp(this._stormHorizonColor, s);
      }
    }

    // Atualiza o sol (posição e intensidade)
    if (this.sun) {
      // Sol nasce no horizonte (t=0), auge (t=π/2), se põe (t=π), nadir (t=3π/2)
      const sunY = sunHeight * this.settings.sky.radius * 0.84;
      this.sun.position.y = sunY;

      // Direção do sol atualizada para o halo do shader acompanhar a posição
      const dirX = this.sunDirection.x;
      const dirZ = this.sunDirection.z;
      const len = Math.hypot(dirX, sunHeight, dirZ) || 1;
      if (this.domeUniforms) {
        this.domeUniforms.uSunDir.value.set(dirX / len, sunHeight / len, dirZ / len);
      }

      // Sol invisível quando está abaixo do horizonte (noite)
      if (this.sunMaterial) {
        this.sunMaterial.opacity = sunHeight > 0.05 ? 1.0 - this._stormIntensity * 0.8 : 0;
      }

      // Intensidade do sol: mais forte no meio-dia, mais fraca à noite
      const sunIntensity = sunHeight > 0 ? 1.0 - this._stormIntensity * 0.85 : 0.15;
      if (this.domeUniforms) {
        this.domeUniforms.uSunIntensity.value = sunIntensity;
      }
    }
  }
}