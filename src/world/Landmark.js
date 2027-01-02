import * as THREE from 'three';

// Ruínas em arco e fogueira à frente do spawn
export class Landmark {
  constructor(scene, terrain, props = null, settings = null) {
    this.scene = scene;
    this.terrain = terrain;
    this.props = props;
    this.settings = settings;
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
      const cornerMin = Math.min(
        base,
        terrain.getHeight(x - 0.65, z - 0.65),
        terrain.getHeight(x + 0.65, z - 0.65),
        terrain.getHeight(x - 0.65, z + 0.65),
        terrain.getHeight(x + 0.65, z + 0.65)
      );
      if (cornerMin < base - 0.08) {
        const plinthBot = cornerMin - 0.25;
        const plinthH = base - plinthBot;
        add(new THREE.BoxGeometry(1.42, plinthH, 1.42), stone, x, plinthBot + plinthH * 0.5, z);
      }
      for (let i = 0; i < 5; i++) {
        add(new THREE.BoxGeometry(1.3, 1.12, 1.3), stone, x, base + 0.45 + i * 1.08, z).rotation.y = (i % 2) * 0.12;
      }
      this.colliders.push({ x, z, r: 0.85, maxY: base + 7.5 });
    }
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI;
      add(new THREE.BoxGeometry(1.0, 1.35, 1.2), stone, Math.cos(a) * 3, base + 5.3 + Math.sin(a) * 2.4, z)
        .rotation.z = a - Math.PI / 2;
    }

    const fz = -15;
    const fy = terrain.getHeight(0, fz);
    const ashMat = new THREE.MeshStandardMaterial({ color: 0x26211e, roughness: 1.0 });
    add(new THREE.CylinderGeometry(0.76, 0.82, 0.45, 10), ashMat, 0, fy - 0.19, fz);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const sx = Math.cos(a) * 0.8;
      const sz = fz + Math.sin(a) * 0.8;
      const sy = terrain.getHeight(sx, sz);
      add(new THREE.DodecahedronGeometry(0.24), stone, sx, sy + 0.08, sz);
    }
    for (let i = 0; i < 3; i++) {
      const log = add(new THREE.CylinderGeometry(0.11, 0.11, 1.1, 7), wood, 0, fy + 0.11 + i * 0.035, fz);
      log.rotation.set(0.04 * (i - 1), (i * Math.PI) / 3, Math.PI / 2);
    }
    this.colliders.push({ x: 0, z: fz, r: 0.8, maxY: fy + 1.2 });

    this.flames = [0xff5a1f, 0xff9a22, 0xffe066].map((color, i) => {
      const height = 1.3 - i * 0.25;
      const halfH = height * 0.5;
      const baseY = fy + 0.12 + i * 0.03;
      const m = new THREE.Mesh(
        new THREE.ConeGeometry(0.42 - i * 0.11, height, 7),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false })
      );
      m.position.set(0, baseY + halfH, fz);
      m.userData.baseY = baseY;
      m.userData.halfH = halfH;
      scene.add(m);
      return m;
    });
    this.light = new THREE.PointLight(0xff8a30, 18, 14, 2);
    this.light.position.set(0, fy + 1.3, fz);
    scene.add(this.light);

    this._buildTrainingDummy();
  }

  resolve(pos, radius) {
    for (const c of this.colliders) {
      if (typeof c.maxY === 'number' && pos.y > c.maxY) continue;
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const d = Math.hypot(dx, dz);
      const min = c.r + radius;
      if (d < min) {
        const nx = d > 0.001 ? dx / d : 1;
        const nz = d > 0.001 ? dz / d : 0;
        pos.x = c.x + nx * min;
        pos.z = c.z + nz * min;
      }
    }
  }

  _buildTrainingDummy() {
    const dx = 4.0;
    const dz = -6.8;
    const dy = this.terrain.getHeight(dx, dz);

    this.props?.clearArea?.(dx, dz, 3.2);
    this.dummyPos = new THREE.Vector3(dx, dy, dz);
    this.dummyRadius = 0.62;
    this.colliders.push({ x: dx, z: dz, r: this.dummyRadius, maxY: dy + 2.35 });

    this._dummyRoot = new THREE.Group();
    this._dummyRoot.position.set(dx, dy, dz);
    const dummyRy = Math.atan2(0 - dx, 0 - dz);
    this._dummyRoot.rotation.y = dummyRy;
    this._dummyRy = dummyRy;
    this.scene.add(this._dummyRoot);

    this._dummyPivot = new THREE.Group();
    this._dummyRoot.add(this._dummyPivot);

    const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c4d25, roughness: 0.9, flatShading: true });
    const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x4e2e16, roughness: 0.94, flatShading: true });
    const strawMat = new THREE.MeshStandardMaterial({ color: 0xd4a957, roughness: 0.92, flatShading: true });
    const targetRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.72 });
    const targetWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.75 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.55, metalness: 0.6 });

    this._dummyBodyMat = strawMat;
    this._dummyWoodMat = woodMat;

    const addPart = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, target = this._dummyPivot) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      target.add(m);
      return m;
    };

    // Base em cruz adaptada à inclinação do terreno (não inclina quando apanha)
    const cosY = Math.cos(this._dummyRy);
    const sinY = Math.sin(this._dummyRy);
    const tipMinY = Math.min(
      dy,
      this.terrain.getHeight(dx + 0.67 * cosY, dz - 0.67 * sinY),
      this.terrain.getHeight(dx - 0.67 * cosY, dz + 0.67 * sinY),
      this.terrain.getHeight(dx + 0.67 * sinY, dz + 0.67 * cosY),
      this.terrain.getHeight(dx - 0.67 * sinY, dz - 0.67 * cosY)
    );
    const baseDepth = Math.max(0.14, dy - tipMinY + 0.2);
    const baseCenterY = 0.14 - baseDepth * 0.5;
    addPart(new THREE.BoxGeometry(1.35, baseDepth, 0.24), darkWoodMat, 0, baseCenterY, 0, 0, 0, 0, this._dummyRoot);
    addPart(new THREE.BoxGeometry(0.24, baseDepth, 1.35), darkWoodMat, 0, baseCenterY, 0, 0, 0, 0, this._dummyRoot);
    addPart(new THREE.CylinderGeometry(0.32, 0.36, 0.16, 8), ironMat, 0, 0.16, 0, 0, 0, 0, this._dummyRoot);

    // Poste central
    addPart(new THREE.CylinderGeometry(0.095, 0.115, 1.85, 8), darkWoodMat, 0, 0.98, 0);

    // Tronco de madeira / palha amarrada
    addPart(new THREE.CylinderGeometry(0.34, 0.28, 0.86, 8), strawMat, 0, 1.18, 0);
    addPart(new THREE.TorusGeometry(0.32, 0.032, 6, 12), ironMat, 0, 1.48, 0, Math.PI / 2, 0, 0);
    addPart(new THREE.TorusGeometry(0.3, 0.032, 6, 12), ironMat, 0, 0.88, 0, Math.PI / 2, 0, 0);

    // Braços horizontais em T
    addPart(new THREE.CylinderGeometry(0.068, 0.068, 1.56, 7), woodMat, 0, 1.38, 0, 0, 0, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.14, 0.2, 0.16), darkWoodMat, -0.78, 1.38, 0);
    addPart(new THREE.BoxGeometry(0.14, 0.2, 0.16), darkWoodMat, 0.78, 1.38, 0);

    // Cabeça e aro de mira frontal (+Z local apontando para o spawn)
    addPart(new THREE.CylinderGeometry(0.19, 0.21, 0.36, 8), woodMat, 0, 1.88, 0);
    addPart(new THREE.ConeGeometry(0.24, 0.18, 8), strawMat, 0, 2.13, 0);
    addPart(new THREE.CircleGeometry(0.21, 16), targetWhiteMat, 0, 1.18, 0.335);
    addPart(new THREE.CircleGeometry(0.14, 16), targetRedMat, 0, 1.18, 0.34);
    addPart(new THREE.CircleGeometry(0.065, 16), targetWhiteMat, 0, 1.18, 0.345);

    this._dummyTiltX = 0;
    this._dummyTiltZ = 0;
    this._dummyVelX = 0;
    this._dummyVelZ = 0;
    this._dummyFlash = 0;
    this._dummyResetTimer = 0;
    this._dummyBroken = false;
    this._dummyAutoReset = true;
    this._dummyHideDelay = 0;

    this.dummyMaxHp = this.settings?.combat?.dummyMaxHp ?? 100;
    this.dummyHp = this.dummyMaxHp;
    this.dummyHits = 0;
    this.dummyTotalDamage = 0;
    this.dummyBreaks = 0;
    this._hitHistory = [];

    this._splinters = [];
    this._splinterGeo = new THREE.BoxGeometry(0.08, 0.05, 0.18);
    this._splinterMat = new THREE.MeshStandardMaterial({ color: 0xb98047, roughness: 0.9 });

    this._popups = [];
    this._popupProj = new THREE.Vector3();
  }

  getDummySpot() {
    return this.dummyPos.clone();
  }

  getDummyStats() {
    const now = performance.now();
    this._hitHistory = this._hitHistory.filter((h) => now - h.time <= 4000);
    const dmgWindow = this._hitHistory.reduce((sum, h) => sum + h.dmg, 0);
    const dps = this._hitHistory.length > 0 ? Math.round((dmgWindow / 4) * 10) / 10 : 0;
    return {
      hp: Math.max(0, Math.round(this.dummyHp)),
      maxHp: Math.round(this.dummyMaxHp),
      hits: this.dummyHits,
      totalDamage: Math.round(this.dummyTotalDamage),
      breaks: this.dummyBreaks,
      dps,
    };
  }

  resetDummy(fullResetStats = false) {
    this.dummyMaxHp = this.settings?.combat?.dummyMaxHp ?? 100;
    this.dummyHp = this.dummyMaxHp;
    this._dummyResetTimer = 0;
    this._dummyBroken = false;
    this._dummyHideDelay = 0;
    this._dummyTiltX = 0;
    this._dummyTiltZ = 0;
    this._dummyVelX = 0;
    this._dummyVelZ = 0;
    this._dummyPivot.rotation.set(0, 0, 0);
    this._dummyPivot.visible = true;
    this._dummyFlash = 0;
    this._dummyBodyMat.emissive.setHex(0x000000);
    this._dummyWoodMat.emissive.setHex(0x000000);
    if (fullResetStats) {
      this.resetDummyStats();
    }
  }

  resetDummyStats() {
    this.dummyHits = 0;
    this.dummyTotalDamage = 0;
    this.dummyBreaks = 0;
    this._hitHistory = [];
  }

  _spawnWoodSplinters(count = 7) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this._splinterGeo, this._splinterMat);
      m.position.set(
        this.dummyPos.x + (Math.random() - 0.5) * 0.45,
        this.dummyPos.y + 1.05 + Math.random() * 0.55,
        this.dummyPos.z + (Math.random() - 0.5) * 0.45
      );
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      m.castShadow = true;
      this.scene.add(m);
      this._splinters.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 5.2,
        vy: 2.2 + Math.random() * 3.4,
        vz: (Math.random() - 0.5) * 5.2,
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 14,
        life: 0.45 + Math.random() * 0.35,
      });
    }
  }

  _spawnDamagePopup(text, color = '#fde047') {
    const el = document.createElement('div');
    el.textContent = text;
    Object.assign(el.style, {
      position: 'fixed',
      left: '0px',
      top: '0px',
      transform: 'translate(-50%, -50%)',
      fontFamily: 'monospace',
      fontSize: '18px',
      fontWeight: '900',
      color,
      textShadow: '0 2px 6px rgba(0,0,0,0.9)',
      pointerEvents: 'none',
      userSelect: 'none',
      zIndex: '40',
    });
    document.body.appendChild(el);
    this._popups.push({
      el,
      worldPos: new THREE.Vector3(
        this.dummyPos.x + (Math.random() - 0.5) * 0.45,
        this.dummyPos.y + 2.15,
        this.dummyPos.z + (Math.random() - 0.5) * 0.45
      ),
      age: 0,
      maxAge: 0.78,
    });
  }

  hitDummy(origin, forwardX, forwardZ, range, arcDeg, damage) {
    if (!this._dummyPivot || this._dummyBroken || this._dummyResetTimer > 0) return { hit: false };

    const vx = this.dummyPos.x - origin.x;
    const vz = this.dummyPos.z - origin.z;
    const dist = Math.hypot(vx, vz);
    if (dist > range + this.dummyRadius) return { hit: false };

    const dy = Math.abs(origin.y - this.dummyPos.y);
    if (dy > 2.4) return { hit: false };

    if (dist > 1.05) {
      const inv = 1 / dist;
      const dot = (vx * inv) * forwardX + (vz * inv) * forwardZ;
      const cosHalf = Math.cos(((arcDeg * 0.5) * Math.PI) / 180);
      if (dot < cosHalf) return { hit: false };
    }

    const dmg = Math.max(1, Math.round(damage));
    this.dummyHp = Math.max(0, this.dummyHp - dmg);
    this.dummyHits += 1;
    this.dummyTotalDamage += dmg;
    this._hitHistory.push({ time: performance.now(), dmg });

    const ry = this._dummyRoot.rotation.y;
    const localX = forwardX * Math.cos(ry) - forwardZ * Math.sin(ry);
    const localZ = forwardX * Math.sin(ry) + forwardZ * Math.cos(ry);
    this._dummyVelX += localZ * 6.8;
    this._dummyVelZ -= localX * 6.8;
    this._dummyFlash = 0.095;

    const broken = this.dummyHp <= 0;
    this._spawnWoodSplinters(broken ? 18 : 7);

    if (broken) {
      this.dummyBreaks += 1;
      this._spawnDamagePopup('QUEBROU! -' + dmg, '#f87171');
      this._dummyBroken = true;
      this._dummyAutoReset = this.settings?.combat?.dummyAutoReset !== false;
      this._dummyHideDelay = 0.42;
      this._dummyResetTimer = this._dummyAutoReset ? 1.2 : 0;
      this._dummyTiltX = Math.max(-1.15, Math.min(1.15, this._dummyTiltX + localZ * 0.95));
      this._dummyTiltZ = Math.max(-1.15, Math.min(1.15, this._dummyTiltZ - localX * 0.95));
    } else {
      this._spawnDamagePopup('-' + dmg, '#fde047');
    }

    return {
      hit: true,
      broken,
      damage: dmg,
      pos: new THREE.Vector3(this.dummyPos.x, this.dummyPos.y + 1.15, this.dummyPos.z),
    };
  }

  _updateDummy(dt, camera) {
    if (!this._dummyPivot) return;

    if (this._dummyBroken) {
      if (this._dummyHideDelay > 0) {
        this._dummyHideDelay -= dt;
        const mag = Math.hypot(this._dummyTiltX, this._dummyTiltZ);
        const dirX = mag > 0.001 ? this._dummyTiltX / mag : 1;
        const dirZ = mag > 0.001 ? this._dummyTiltZ / mag : 0;
        this._dummyTiltX = Math.max(-1.35, Math.min(1.35, this._dummyTiltX + dirX * dt * 2.2));
        this._dummyTiltZ = Math.max(-1.35, Math.min(1.35, this._dummyTiltZ + dirZ * dt * 2.2));
        this._dummyPivot.rotation.x = this._dummyTiltX;
        this._dummyPivot.rotation.z = this._dummyTiltZ;
        if (this._dummyHideDelay <= 0) {
          this._dummyPivot.visible = false;
        }
      }
      if (this._dummyAutoReset && this._dummyResetTimer > 0) {
        this._dummyResetTimer -= dt;
        if (this._dummyResetTimer <= 0) {
          this.resetDummy(false);
          this._spawnDamagePopup('RENOVADO', '#4ade80');
        }
      }
    } else {
      const k = 95;
      const damp = 9.5;
      this._dummyVelX += (-k * this._dummyTiltX - damp * this._dummyVelX) * dt;
      this._dummyVelZ += (-k * this._dummyTiltZ - damp * this._dummyVelZ) * dt;
      this._dummyTiltX += this._dummyVelX * dt;
      this._dummyTiltZ += this._dummyVelZ * dt;
      this._dummyPivot.rotation.x = this._dummyTiltX;
      this._dummyPivot.rotation.z = this._dummyTiltZ;
    }

    if (this._dummyFlash > 0) {
      this._dummyFlash -= dt;
      const glow = this._dummyFlash > 0 ? 0xffbb55 : 0x000000;
      const intensity = this._dummyFlash > 0 ? 0.55 : 0;
      this._dummyBodyMat.emissive.setHex(glow);
      this._dummyBodyMat.emissiveIntensity = intensity;
      this._dummyWoodMat.emissive.setHex(glow);
      this._dummyWoodMat.emissiveIntensity = intensity;
    }

    for (let i = this._splinters.length - 1; i >= 0; i--) {
      const s = this._splinters[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        this._splinters.splice(i, 1);
        continue;
      }
      s.vy -= 14 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.y += s.ry * dt;
      s.mesh.scale.setScalar(Math.min(1, s.life * 3));
    }

    for (let i = this._popups.length - 1; i >= 0; i--) {
      const p = this._popups[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.el.remove();
        this._popups.splice(i, 1);
        continue;
      }
      p.worldPos.y += dt * 1.45;
      if (camera) {
        this._popupProj.copy(p.worldPos).project(camera);
        if (this._popupProj.z < 1) {
          const sx = (this._popupProj.x * 0.5 + 0.5) * window.innerWidth;
          const sy = (-this._popupProj.y * 0.5 + 0.5) * window.innerHeight;
          p.el.style.left = sx + 'px';
          p.el.style.top = sy + 'px';
          p.el.style.opacity = String(Math.max(0, 1 - p.age / p.maxAge));
          p.el.style.display = 'block';
        } else {
          p.el.style.display = 'none';
        }
      }
    }
  }

  update(t, dt = 0.016, camera = null) {
    this.flames.forEach((f, i) => {
      const sy = 1 + Math.sin(t * (9 + i * 3) + i) * 0.18;
      f.scale.y = sy;
      if (typeof f.userData.baseY === 'number' && typeof f.userData.halfH === 'number') {
        f.position.y = f.userData.baseY + f.userData.halfH * sy;
      }
      f.rotation.y = t * (1 + i);
    });
    this.light.intensity = 18 + Math.sin(t * 13) * 3 + Math.sin(t * 23) * 2;
    this._updateDummy(dt, camera);
  }
}
