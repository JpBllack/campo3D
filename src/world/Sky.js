import * as THREE from 'three';
import { createSeededRandom } from '../core/noise.js';

export class Sky {
  constructor(scene, settings) {
    this.settings = settings;
    this.sunDirection = new THREE.Vector3(...settings.sky.sunDirection).normalize();
    this.group = new THREE.Group();
    this.clouds = [];
    this._stormIntensity = 0;

    this._baseSunColor = new THREE.Color(0xfff8d6);
    this._stormSunColor = new THREE.Color(0xdce8f0);

    this._buildDome();
    this._buildSun();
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

  update(dt, focusPos) {
    this.group.position.set(focusPos.x, 0, focusPos.z);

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
}