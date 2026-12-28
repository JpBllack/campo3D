import * as THREE from 'three';
import { createSeededRandom } from '../core/noise.js';

export class Sky {
  constructor(scene, settings) {
    this.settings = settings;
    this.sunDirection = new THREE.Vector3(...settings.sky.sunDirection).normalize();
    this.group = new THREE.Group();
    this.clouds = [];

    this._buildDome();
    this._buildSun();
    this._buildClouds();

    scene.add(this.group);
  }

  _buildDome() {
    const geometry = new THREE.SphereGeometry(this.settings.sky.radius, 32, 20);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(0x2d82d6) },
        uMidColor: { value: new THREE.Color(0x7ac3f2) },
        uHorizonColor: { value: new THREE.Color(0xd2eefc) },
        uSunDir: { value: this.sunDirection.clone() },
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
        varying vec3 vWorldDir;

        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 sky = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.34, h));
          sky = mix(sky, uTopColor, smoothstep(0.28, 0.9, h));

          float sunDot = max(dot(normalize(vWorldDir), normalize(uSunDir)), 0.0);
          float halo = pow(sunDot, 12.0) * 0.25;
          float core = pow(sunDot, 220.0) * 0.95;
          sky += vec3(1.0, 0.96, 0.82) * (halo + core);

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    this.dome = new THREE.Mesh(geometry, material);
    this.group.add(this.dome);
  }

  _buildSun() {
    const sunGeom = new THREE.SphereGeometry(18, 16, 12);
    const sunMat = new THREE.MeshBasicMaterial({
      color: 0xfff8d6,
      fog: false,
      depthWrite: false,
    });
    const sun = new THREE.Mesh(sunGeom, sunMat);
    sun.position.copy(this.sunDirection).multiplyScalar(this.settings.sky.radius * 0.84);
    this.group.add(sun);
  }

  _buildClouds() {
    const rng = createSeededRandom(this.settings.seed + 505);
    const puffGeom = new THREE.IcosahedronGeometry(1, 2);
    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      fog: false,
      depthWrite: false,
    });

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