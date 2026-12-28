import * as THREE from 'three';

// Ruínas em arco e fogueira à frente do spawn
export class Landmark {
  constructor(scene, terrain) {
    const stone = new THREE.MeshStandardMaterial({ color: 0x9a9a8e, roughness: 0.95, flatShading: true });
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a3a20, roughness: 0.9 });
    const add = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      scene.add(m);
      return m;
    };

    const z = -26;
    const base = terrain.getHeight(0, z);
    this.colliders = [];
    for (const x of [-3, 3]) {
      for (let i = 0; i < 5; i++) {
        add(new THREE.BoxGeometry(1.3, 1.12, 1.3), stone, x, base + 0.45 + i * 1.08, z).rotation.y = (i % 2) * 0.12;
      }
      this.colliders.push({ x, z, r: 0.85 });
    }
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI;
      add(new THREE.BoxGeometry(1.0, 1.35, 1.2), stone, Math.cos(a) * 3, base + 5.3 + Math.sin(a) * 2.4, z)
        .rotation.z = a - Math.PI / 2;
    }

    const fz = -15;
    const fy = terrain.getHeight(0, fz);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      add(new THREE.DodecahedronGeometry(0.24), stone, Math.cos(a) * 0.8, fy + 0.15, fz + Math.sin(a) * 0.8);
    }
    for (let i = 0; i < 3; i++) {
      const log = add(new THREE.CylinderGeometry(0.11, 0.11, 1.1, 7), wood, 0, fy + 0.2, fz);
      log.rotation.set(0, (i * Math.PI) / 3, Math.PI / 2);
    }
    this.colliders.push({ x: 0, z: fz, r: 0.8 });

    this.flames = [0xff5a1f, 0xff9a22, 0xffe066].map((color, i) => {
      const m = new THREE.Mesh(
        new THREE.ConeGeometry(0.42 - i * 0.11, 1.3 - i * 0.25, 7),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false })
      );
      m.position.set(0, fy + 0.8 - i * 0.1, fz);
      scene.add(m);
      return m;
    });
    this.light = new THREE.PointLight(0xff8a30, 18, 14, 2);
    this.light.position.set(0, fy + 1.3, fz);
    scene.add(this.light);
  }

  resolve(pos, radius) {
    for (const c of this.colliders) {
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const d = Math.hypot(dx, dz);
      const min = c.r + radius;
      if (d > 0.001 && d < min) {
        pos.x = c.x + (dx / d) * min;
        pos.z = c.z + (dz / d) * min;
      }
    }
  }

  update(t) {
    this.flames.forEach((f, i) => {
      f.scale.y = 1 + Math.sin(t * (9 + i * 3) + i) * 0.18;
      f.rotation.y = t * (1 + i);
    });
    this.light.intensity = 18 + Math.sin(t * 13) * 3 + Math.sin(t * 23) * 2;
  }
}
