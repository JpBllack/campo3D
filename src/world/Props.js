import * as THREE from 'three';
import { createSeededRandom, fbm } from '../core/noise.js';

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

function mergeColoredGeometries(parts) {
  let totalVerts = 0;
  const prepared = [];

  for (const part of parts) {
    const geom = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    if (part.matrix) geom.applyMatrix4(part.matrix);
    geom.computeVertexNormals();

    const pos = geom.attributes.position;
    totalVerts += pos.count;
    prepared.push({ geom, color: part.color });
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (const { geom, color } of prepared) {
    const pos = geom.attributes.position.array;
    const norm = geom.attributes.normal.array;
    positions.set(pos, offset);
    normals.set(norm, offset);

    for (let i = 0; i < pos.length; i += 3) {
      colors[offset + i] = color.r;
      colors[offset + i + 1] = color.g;
      colors[offset + i + 2] = color.b;
    }

    offset += pos.length;
    geom.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

export class Props {
  constructor(scene, terrain, settings) {
    this.scene = scene;
    this.terrain = terrain;
    this.settings = settings;
    this.group = new THREE.Group();
    this.trees = [];
    this.rocks = [];

    this._raycaster = new THREE.Raycaster();
    this._tempOrigin = new THREE.Vector3();
    this._tempDir = new THREE.Vector3();
    this._tempNormal = new THREE.Vector3();
    this._tempBox = new THREE.Box3();
    this._tempSize = new THREE.Vector3();

    this._smokePuffs = [];
    this._smokeOrigin = new THREE.Vector3();
    this._glowMaterials = [];
    this._cabinLights = [];
    this._lanternPivot = null;
    this._cabinColliders = [];
    this._pathPoints = [];
    this._cabinStairs = null;
    this._porchBounds = null;
    this._postColliders = [];

    this.cabinSpot = this._findCabinSpot();

    this._buildTrees();
    this._buildRocks();
    this._buildFlowers();
    this._buildCabin();

    scene.add(this.group);
  }

  _buildFlutedCone(radius, height, radialSegments, rng) {
    const geom = new THREE.ConeGeometry(radius, height, radialSegments, 1);
    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < height * 0.4) {
        const angle = Math.atan2(pos.getZ(i), pos.getX(i));
        const scallop = 0.88 + Math.sin(angle * 4.0) * 0.08 + (rng() - 0.5) * 0.14;
        pos.setX(i, pos.getX(i) * scallop);
        pos.setZ(i, pos.getZ(i) * scallop);
        pos.setY(i, y + (rng() - 0.5) * 0.16);
      }
    }
    geom.computeVertexNormals();
    return geom;
  }

  _buildPineTree(scale, rng, biome = null) {
    const treeGroup = new THREE.Group();
    const matParts = [];
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3(1, 1, 1);

    const trunkH = 2.6 * scale;
    const trunkGeom = new THREE.CylinderGeometry(0.16 * scale, 0.34 * scale, trunkH + 0.9, 7);
    pos.set(0, trunkH * 0.5 - 0.45, 0);
    quat.identity();
    matrix.compose(pos, quat, scl);
    const trunkTone = new THREE.Color(0x61412a).offsetHSL((rng() - 0.5) * 0.02, 0, (rng() - 0.5) * 0.05);
    matParts.push({ geometry: trunkGeom, matrix: matrix.clone(), color: trunkTone });
    trunkGeom.dispose();

    const tiers = 4 + (rng() > 0.45 ? 1 : 0);
    const baseHueShift = (rng() - 0.5) * 0.035;
    let currentY = trunkH * 0.72;

    for (let t = 0; t < tiers; t++) {
      const progress = t / (tiers - 1);
      const r = (2.25 - progress * 1.38) * scale * (0.94 + rng() * 0.14);
      const h = (2.5 - progress * 0.45) * scale * (0.9 + rng() * 0.2);

      const coneGeom = this._buildFlutedCone(r, h, 8 + (t % 2), rng);
      euler.set((rng() - 0.5) * 0.11, rng() * Math.PI * 2, (rng() - 0.5) * 0.11);
      quat.setFromEuler(euler);
      pos.set(
        (rng() - 0.5) * 0.18 * scale,
        currentY + h * 0.36,
        (rng() - 0.5) * 0.18 * scale
      );
      matrix.compose(pos, quat, scl);

      let pLow = 0x1b5e31;
      let pHigh = 0x3a8d41;
      if (biome?.id === 'alpine') {
        pLow = 0x1d4d42;
        pHigh = 0x46796d;
      } else if (biome?.id === 'autumn') {
        pLow = 0x3d5c2b;
        pHigh = 0x6f8636;
      }
      const tierColor = new THREE.Color(pLow).lerp(new THREE.Color(pHigh), progress);
      tierColor.offsetHSL(baseHueShift + (rng() - 0.5) * 0.015, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.05);

      matParts.push({ geometry: coneGeom, matrix: matrix.clone(), color: tierColor });
      coneGeom.dispose();

      currentY += h * 0.44;
    }

    const merged = mergeColoredGeometries(matParts);
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      flatShading: true,
    });
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    treeGroup.add(mesh);

    return { group: treeGroup, trunkRadius: 0.32 * scale, height: currentY + 1.4 * scale };
  }

  _buildOakTree(scale, rng, biome = null) {
    const treeGroup = new THREE.Group();
    const parts = [];
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();

    const trunkH = 2.9 * scale;
    const trunkGeom = new THREE.CylinderGeometry(0.24 * scale, 0.44 * scale, trunkH + 1.0, 8);
    pos.set(0, trunkH * 0.5 - 0.5, 0);
    quat.identity();
    scl.set(1, 1, 1);
    matrix.compose(pos, quat, scl);
    const bark = new THREE.Color(0x6b472d).offsetHSL((rng() - 0.5) * 0.02, 0, (rng() - 0.5) * 0.05);
    parts.push({ geometry: trunkGeom, matrix: matrix.clone(), color: bark });
    trunkGeom.dispose();

    const crownCenterY = trunkH + 0.55 * scale;
    const lobeCount = 5;
    const lobeGeom = new THREE.IcosahedronGeometry(1, 2);
    const baseHueShift = (rng() - 0.5) * 0.03;

    let oakLow = 0x3a9432;
    let oakHigh = 0x6dc245;
    if (biome?.id === 'autumn') {
      const autumnPalettes = [
        [0xb45309, 0xf59e0b],
        [0x9a3412, 0xea580c],
        [0x854d0e, 0xeab308],
      ];
      [oakLow, oakHigh] = autumnPalettes[Math.floor(rng() * autumnPalettes.length)];
    } else if (biome?.id === 'forest') {
      oakLow = 0x22622a;
      oakHigh = 0x45943c;
    }

    for (let i = 0; i < lobeCount; i++) {
      const isMain = i === 0;
      const angle = (i / (lobeCount - 1)) * Math.PI * 2 + rng() * 0.5;
      const spread = isMain ? 0 : (1.15 + rng() * 0.55) * scale;
      const r = (isMain ? 1.95 : 1.15 + rng() * 0.48) * scale;

      pos.set(
        Math.cos(angle) * spread,
        crownCenterY + (isMain ? 0.55 : (rng() - 0.35) * 0.75) * scale,
        Math.sin(angle) * spread
      );
      quat.setFromEuler(new THREE.Euler(rng() * 0.4, rng() * Math.PI * 2, rng() * 0.4));
      scl.set(r * 1.12, r * 0.86, r * 1.08);
      matrix.compose(pos, quat, scl);

      const leafColor = new THREE.Color(oakLow).lerp(new THREE.Color(oakHigh), isMain ? 0.75 : rng() * 0.8);
      leafColor.offsetHSL(baseHueShift, 0, (rng() - 0.5) * 0.04);
      parts.push({ geometry: lobeGeom, matrix: matrix.clone(), color: leafColor });
    }
    lobeGeom.dispose();

    const merged = mergeColoredGeometries(parts);
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      flatShading: false,
    });
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    treeGroup.add(mesh);

    return { group: treeGroup, trunkRadius: 0.42 * scale, height: crownCenterY + 2.2 * scale };
  }

  _buildTrees() {
    const { pineCount, oakCount } = this.settings.props;
    const rng = createSeededRandom(this.settings.seed + 701);
    const snowLimit = this.settings.terrain.snowHeight - 7;
    const normal = new THREE.Vector3();

    const tryPlaceTree = (isPine) => {
      for (let attempt = 0; attempt < 30; attempt++) {
        const angle = rng() * Math.PI * 2;
        const r = 14 + Math.pow(rng(), 0.75) * 142;
        const x = Math.cos(angle) * r;
        const z = Math.sin(angle) * r;
        const y = this.terrain.getHeight(x, z);

        if (y > snowLimit) continue;
        this.terrain.getNormal(x, z, normal);
        if (normal.y < 0.76) continue;

        if (this._isNearCabinArea(x, z, 10.6, 4.6)) continue;

        const biome = this.terrain.getBiome ? this.terrain.getBiome(x, z, y) : null;
        if (!isPine && biome?.id === 'alpine' && rng() < 0.8) continue;
        if (isPine && biome?.id === 'autumn' && rng() < 0.55) continue;

        const clump = fbm(x * 0.025, z * 0.025, 2, 2.0, 0.5, this.settings.seed + 111);
        if (r < 42 && clump < 0.02 && rng() > 0.3) continue;

        let tooClose = false;
        for (const t of this.trees) {
          if (Math.hypot(x - t.x, z - t.z) < (isPine ? 5.2 : 6.4)) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        const scale = isPine ? 0.9 + rng() * 0.7 : 0.85 + rng() * 0.55;
        const built = isPine
          ? this._buildPineTree(scale, rng, biome)
          : this._buildOakTree(scale, rng, biome);
        built.group.position.set(x, y, z);
        built.group.rotation.y = rng() * Math.PI * 2;
        this.group.add(built.group);

        this.trees.push({
          group: built.group,
          x,
          z,
          baseY: y,
          topY: y + built.height,
          trunkRadius: built.trunkRadius,
        });
        break;
      }
    };

    for (let i = 0; i < pineCount; i++) tryPlaceTree(true);
    for (let i = 0; i < oakCount; i++) tryPlaceTree(false);
  }

  clearArea(x, z, radius) {
    const r2 = radius * radius;
    const disposeObj = (obj) => {
      if (!obj) return;
      obj.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
          else child.material.dispose();
        }
      });
    };

    for (let i = this.trees.length - 1; i >= 0; i--) {
      const t = this.trees[i];
      const dx = t.x - x;
      const dz = t.z - z;
      if (dx * dx + dz * dz < r2) {
        if (t.group) {
          this.group.remove(t.group);
          disposeObj(t.group);
        }
        this.trees.splice(i, 1);
      }
    }

    for (let i = this.rocks.length - 1; i >= 0; i--) {
      const rk = this.rocks[i];
      const dx = rk.x - x;
      const dz = rk.z - z;
      const limit = radius + (rk.approxRadius ?? 0) * 0.5;
      if (dx * dx + dz * dz < limit * limit) {
        if (rk.mesh) {
          this.group.remove(rk.mesh);
          disposeObj(rk.mesh);
        }
        this.rocks.splice(i, 1);
      }
    }
  }

  _buildRocks() {
    const { rockCount } = this.settings.props;
    const rng = createSeededRandom(this.settings.seed + 909);
    const normal = new THREE.Vector3();

    for (let i = 0; i < rockCount; i++) {
      let x = 0;
      let z = 0;
      let y = 0;
      let found = false;

      for (let attempt = 0; attempt < 25; attempt++) {
        const angle = rng() * Math.PI * 2;
        const r = 8 + Math.pow(rng(), 0.7) * 155;
        x = Math.cos(angle) * r;
        z = Math.sin(angle) * r;
        y = this.terrain.getHeight(x, z);
        if (this._isNearCabinArea(x, z, 9.2, 3.1)) continue;

        let tooClose = false;
        for (const t of this.trees) {
          if (Math.hypot(x - t.x, z - t.z) < 2.6) {
            tooClose = true;
            break;
          }
        }
        if (!tooClose) {
          found = true;
          break;
        }
      }
      if (!found) continue;

      this.terrain.getNormal(x, z, normal);
      const geom = new THREE.DodecahedronGeometry(1, 1);
      const pos = geom.attributes.position;

      for (let v = 0; v < pos.count; v++) {
        const vx = pos.getX(v);
        const vy = pos.getY(v);
        const vz = pos.getZ(v);
        const n = fbm(vx * 1.9 + i * 3.1, vz * 1.9 - i * 1.7, 2, 2.0, 0.5, this.settings.seed + 41);
        const factor = 0.84 + n * 0.24;
        const flatTop = vy > 0.45 ? 0.45 + (vy - 0.45) * 0.52 : vy;
        pos.setXYZ(v, vx * factor, flatTop * factor, vz * factor);
      }
      geom.computeVertexNormals();

      const rockColor = new THREE.Color(0x6e7880).offsetHSL(
        (rng() - 0.5) * 0.02,
        (rng() - 0.5) * 0.04,
        (rng() - 0.5) * 0.1
      );
      const mat = new THREE.MeshStandardMaterial({
        color: rockColor,
        roughness: 0.92,
        flatShading: true,
      });

      const isBig = rng() > 0.72;
      const sx = (isBig ? 1.85 + rng() * 1.5 : 0.75 + rng() * 1.05);
      const sy = (isBig ? 1.05 + rng() * 0.95 : 0.45 + rng() * 0.65);
      const sz = (isBig ? 1.65 + rng() * 1.45 : 0.7 + rng() * 1.0);

      const mesh = new THREE.Mesh(geom, mat);
      mesh.scale.set(sx, sy, sz);
      mesh.rotation.set((rng() - 0.5) * 0.22, rng() * Math.PI * 2, (rng() - 0.5) * 0.22);
      mesh.position.set(x, y + sy * 0.18, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.updateMatrixWorld(true);

      this._tempBox.setFromObject(mesh);
      this._tempBox.getSize(this._tempSize);

      this.group.add(mesh);
      this.rocks.push({
        id: i,
        mesh,
        x,
        z,
        topY: this._tempBox.max.y,
        approxRadius: Math.hypot(this._tempSize.x * 0.5, this._tempSize.z * 0.5),
      });
    }
  }

  _buildFlowers() {
    const { flowerCount } = this.settings.props;
    const rng = createSeededRandom(this.settings.seed + 1234);
    const snowLimit = this.settings.terrain.snowHeight - 11;

    const greenParts = [];
    const stemMat = new THREE.Matrix4().makeTranslation(0, 0.16, 0);
    const stemGeo = new THREE.CylinderGeometry(0.017, 0.025, 0.48, 5);
    greenParts.push({ geometry: stemGeo, matrix: stemMat, color: new THREE.Color(0x3a8c32) });
    stemGeo.dispose();

    const leafGeo = new THREE.SphereGeometry(0.062, 5, 4);
    for (const side of [-1, 1]) {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(side * 0.058, 0.14, 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0, side * -0.75)),
        new THREE.Vector3(1.4, 0.32, 0.65)
      );
      greenParts.push({ geometry: leafGeo, matrix: m, color: new THREE.Color(0x4ea638) });
    }
    leafGeo.dispose();
    const stemGeometry = mergeColoredGeometries(greenParts);
    const stemMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.85,
    });

    const petalParts = [];
    const singlePetal = new THREE.SphereGeometry(0.11, 6, 5);
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2;
      const pos = new THREE.Vector3(Math.cos(a) * 0.115, 0.39, Math.sin(a) * 0.115);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a, -0.24));
      const scl = new THREE.Vector3(1.28, 0.28, 0.86);
      petalParts.push({
        geometry: singlePetal,
        matrix: new THREE.Matrix4().compose(pos, q, scl),
        color: new THREE.Color(0xffffff),
      });
    }
    singlePetal.dispose();
    const petalGeometry = mergeColoredGeometries(petalParts);
    const petalMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      side: THREE.DoubleSide,
    });

    const centerGeometry = new THREE.SphereGeometry(0.064, 6, 5);
    centerGeometry.scale(1.0, 0.68, 1.0);
    centerGeometry.translate(0, 0.41, 0);
    const centerMaterial = new THREE.MeshStandardMaterial({
      color: 0xffd24a,
      roughness: 0.55,
    });

    const transforms = [];
    const flowerColors = [];
    const palette = [0xf25c5c, 0x58a7f5, 0xfaf2e3, 0xc780e8, 0xffd84d, 0xff8fa3];

    const normal = new THREE.Vector3();
    const dummy = new THREE.Object3D();
    const alignQuat = new THREE.Quaternion();
    const tiltQuat = new THREE.Quaternion();

    while (transforms.length < flowerCount) {
      const angle = rng() * Math.PI * 2;
      const r = 3.5 + Math.pow(rng(), 0.78) * 108;
      const cx = Math.cos(angle) * r;
      const cz = Math.sin(angle) * r;
      const cy = this.terrain.getHeight(cx, cz);

      if (cy > snowLimit) continue;
      this.terrain.getNormal(cx, cz, normal);
      if (normal.y < 0.82) continue;

      const baseColor = new THREE.Color(palette[Math.floor(rng() * palette.length)]);
      const patchSize = 3 + Math.floor(rng() * 3);
      const baseAngle = rng() * Math.PI * 2;

      for (let f = 0; f < patchSize && transforms.length < flowerCount; f++) {
        const fAngle = baseAngle + (f / patchSize) * Math.PI * 2 + (rng() - 0.5) * 0.55;
        const fDist = f === 0 ? rng() * 0.12 : 0.58 + rng() * 0.72;
        const x = cx + Math.cos(fAngle) * fDist;
        const z = cz + Math.sin(fAngle) * fDist;
        const y = this.terrain.getHeight(x, z);

        if (y > snowLimit) continue;
        this.terrain.getNormal(x, z, normal);
        if (normal.y < 0.82) continue;
        if (this.isInsideCabinClearZone(x, z, 0.45)) continue;

        const scale = 0.9 + rng() * 0.46;
        dummy.position.set(x, y - 0.035, z);
        alignQuat.setFromUnitVectors(UP, normal);
        tiltQuat.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.22, rng() * Math.PI * 2, (rng() - 0.5) * 0.22));
        dummy.quaternion.copy(alignQuat).multiply(tiltQuat);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();

        transforms.push(dummy.matrix.clone());
        flowerColors.push(baseColor.clone().offsetHSL((rng() - 0.5) * 0.025, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.06));
      }
    }

    const stems = new THREE.InstancedMesh(stemGeometry, stemMaterial, transforms.length);
    const petals = new THREE.InstancedMesh(petalGeometry, petalMaterial, transforms.length);
    const centers = new THREE.InstancedMesh(centerGeometry, centerMaterial, transforms.length);

    for (let i = 0; i < transforms.length; i++) {
      stems.setMatrixAt(i, transforms[i]);
      petals.setMatrixAt(i, transforms[i]);
      petals.setColorAt(i, flowerColors[i]);
      centers.setMatrixAt(i, transforms[i]);
    }

    stems.receiveShadow = true;
    petals.receiveShadow = true;
    this.group.add(stems, petals, centers);
  }

  _worldToCabinLocal(x, z) {
    const c = this.cabinSpot;
    const dx = x - c.x;
    const dz = z - c.z;
    return {
      lx: dx * c.cos - dz * c.sin,
      lz: dx * c.sin + dz * c.cos,
    };
  }

  _cabinLocalToWorld(lx, ly, lz) {
    const c = this.cabinSpot;
    return new THREE.Vector3(
      c.x + lx * c.cos + lz * c.sin,
      c.floorY + ly,
      c.z - lx * c.sin + lz * c.cos
    );
  }

  _findCabinSpot() {
    const snowLimit = this.settings.terrain.snowHeight - 16;
    const normal = new THREE.Vector3();
    const samplePts = [
      [0, 0], [-2.9, -2.5], [2.9, -2.5], [-2.9, 2.5], [2.9, 2.5],
      [-2.9, 4.4], [2.9, 4.4], [-1.2, 5.4], [1.2, 5.4], [-3.5, -0.55], [3.5, -0.8],
    ];

    let best = null;
    let bestScore = Infinity;

    for (let x = 42; x <= 76; x += 4) {
      for (let z = -76; z <= -40; z += 4) {
        const cy = this.terrain.getHeight(x, z);
        if (cy > snowLimit || cy < -2) continue;
        this.terrain.getNormal(x, z, normal);
        if (normal.y < 0.85) continue;

        const yaw = Math.atan2(-x, -10 - z);
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);

        let minY = Infinity;
        let maxY = -Infinity;
        for (const [lx, lz] of samplePts) {
          const wx = x + lx * cos + lz * sin;
          const wz = z - lx * sin + lz * cos;
          const hy = this.terrain.getHeight(wx, wz);
          if (hy < minY) minY = hy;
          if (hy > maxY) maxY = hy;
        }

        const spread = maxY - minY;
        const dist = Math.hypot(x, z);
        const score = spread * 6.5 + Math.abs(dist - 74) * 0.04 + (1 - normal.y) * 8;
        if (score < bestScore) {
          bestScore = score;
          best = { x, z, yaw, cos, sin, minY, maxY, floorY: maxY + 0.42 };
        }
      }
    }

    if (!best) {
      const x = 58;
      const z = -56;
      const yaw = Math.atan2(-x, -10 - z);
      const y = this.terrain.getHeight(x, z);
      best = {
        x,
        z,
        yaw,
        cos: Math.cos(yaw),
        sin: Math.sin(yaw),
        minY: y - 0.5,
        maxY: y + 0.5,
        floorY: y + 0.92,
      };
    }
    return best;
  }

  _isNearCabinArea(x, z, radius, pathRadius) {
    if (!this.cabinSpot) return false;
    const c = this.cabinSpot;
    if (Math.hypot(x - c.x, z - c.z) < radius) return true;

    // Mantém livre o caminho de entrada voltado para o centro do campo
    const { lx, lz } = this._worldToCabinLocal(x, z);
    if (Math.abs(lx) < pathRadius && lz >= 0 && lz <= 16.5) return true;
    return false;
  }

  isInsideCabinClearZone(x, z, pad = 0) {
    if (!this.cabinSpot) return false;
    const { lx, lz } = this._worldToCabinLocal(x, z);
    const stairEndZ = this._cabinStairs ? this._cabinStairs.endZ : 5.6;
    if (lx >= -4.1 - pad && lx <= 4.55 + pad && lz >= -3.1 - pad && lz <= stairEndZ + 0.55 + pad) {
      return true;
    }
    for (const p of this._pathPoints) {
      if (Math.hypot(x - p.x, z - p.z) < p.r + pad) return true;
    }
    for (const p of this._postColliders) {
      if (Math.hypot(x - p.x, z - p.z) < p.r + 0.65 + pad) return true;
    }
    return false;
  }

  _buildCabin() {
    const c = this.cabinSpot;
    const rng = createSeededRandom(this.settings.seed + 5511);
    const cabinGroup = new THREE.Group();
    cabinGroup.name = 'cabin';
    cabinGroup.position.set(c.x, c.floorY, c.z);
    cabinGroup.rotation.y = c.yaw;

    const woodParts = [];
    const roofParts = [];
    const stoneParts = [];
    const metalParts = [];
    const foliageParts = [];

    const mat4 = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3(1, 1, 1);

    const pushPart = (target, geometry, colorHex, px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      euler.set(rx, ry, rz);
      quat.setFromEuler(euler);
      pos.set(px, py, pz);
      scl.set(sx, sy, sz);
      mat4.compose(pos, quat, scl);
      target.push({
        geometry,
        matrix: mat4.clone(),
        color: colorHex instanceof THREE.Color ? colorHex.clone() : new THREE.Color(colorHex),
      });
      geometry.dispose();
    };

    const addBox = (target, w, h, d, color, px, py, pz, rx = 0, ry = 0, rz = 0) => {
      pushPart(target, new THREE.BoxGeometry(w, h, d), color, px, py, pz, rx, ry, rz);
    };

    const addCyl = (target, rt, rb, h, segs, color, px, py, pz, rx = 0, ry = 0, rz = 0) => {
      pushPart(target, new THREE.CylinderGeometry(rt, rb, h, segs), color, px, py, pz, rx, ry, rz);
    };

    const addTone = (hex, amt = 0.04) =>
      new THREE.Color(hex).offsetHSL((rng() - 0.5) * 0.015, (rng() - 0.5) * 0.04, (rng() - 0.5) * amt);

    const baseBottom = c.minY - c.floorY - 1.25;
    const foundationH = Math.abs(baseBottom);
    const foundationCenterY = baseBottom * 0.5;

    // 1. Fundação de pedra profunda (evita qualquer canto flutuando no declive)
    addBox(stoneParts, 5.56, foundationH, 4.78, 0x6f7378, 0, foundationCenterY - 0.06, 0);
    // Rodapé de pedras salientes nos cantos e borda superior da fundação
    addBox(stoneParts, 5.72, 0.22, 4.94, 0x82878c, 0, -0.14, 0);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        for (let row = 0; row < Math.max(3, Math.floor(foundationH / 0.36)); row++) {
          const py = -0.28 - row * 0.35;
          if (py < baseBottom + 0.15) continue;
          const qw = row % 2 === 0 ? 0.56 : 0.44;
          const qd = row % 2 === 0 ? 0.44 : 0.56;
          addBox(stoneParts, qw, 0.3, qd, addTone(0x888d91, 0.09), sx * 2.68, py, sz * 2.28);
        }
      }
    }
    // Base de madeira sob o deck da varanda e pilares de pedra
    addBox(woodParts, 5.82, 0.16, 2.22, 0x4b2f1c, 0, -0.14, 3.36);
    for (const px of [-2.68, -1.06, 1.06, 2.68]) {
      addBox(stoneParts, 0.44, foundationH + 0.08, 0.44, addTone(0x7c8085, 0.07), px, foundationCenterY - 0.04, 4.24);
      addBox(stoneParts, 0.52, 0.16, 0.52, 0x90959a, px, -0.1, 4.24);
    }

    // 2. Deck de tábuas da varanda frontal (z = 2.26 a 4.44)
    const plankCount = 13;
    for (let i = 0; i < plankCount; i++) {
      const pz = 2.34 + i * (2.06 / (plankCount - 1));
      addBox(woodParts, 5.86, 0.075, 0.145, addTone(0x855534, 0.07), 0, -0.038, pz);
    }
    // Vigas laterais de acabamento do deck
    addBox(woodParts, 0.12, 0.18, 2.22, 0x5c381f, -2.92, -0.1, 3.36);
    addBox(woodParts, 0.12, 0.18, 2.22, 0x5c381f, 2.92, -0.1, 3.36);
    addBox(woodParts, 5.92, 0.14, 0.1, 0x5c381f, 0, -0.1, 4.45);

    // 3. Núcleo interno escuro (calafetação entre troncos)
    addBox(woodParts, 5.06, 2.86, 4.26, 0x2f1e13, 0, 1.43, 0);

    // 4. Paredes de troncos empilhados com pontas encaixadas nos cantos
    const logRadius = 0.142;
    const logCourses = 10;
    const logSpacing = 0.27;
    for (let i = 0; i < logCourses; i++) {
      const ly = 0.14 + i * logSpacing;
      const cFB = addTone(i % 2 === 0 ? 0x7b4a28 : 0x714223, 0.06);
      const cLR = addTone(i % 2 === 0 ? 0x744425 : 0x804d2b, 0.06);
      // Frente e trás (eixo X)
      addCyl(woodParts, logRadius, logRadius, 6.18, 8, cFB, 0, ly, 2.22, 0, 0, Math.PI / 2);
      addCyl(woodParts, logRadius, logRadius, 6.18, 8, cFB, 0, ly, -2.22, 0, 0, Math.PI / 2);
      // Laterais (eixo Z, meio curso acima para encaixe real)
      const sideY = ly + logSpacing * 0.5;
      if (sideY < 2.88) {
        addCyl(woodParts, logRadius, logRadius, 5.38, 8, cLR, -2.62, sideY, 0, Math.PI / 2, 0, 0);
        addCyl(woodParts, logRadius, logRadius, 5.38, 8, cLR, 2.62, sideY, 0, Math.PI / 2, 0, 0);
      }
    }
    // Acabamento claro nos cortes das pontas dos troncos nos 4 cantos
    for (let i = 0; i < logCourses; i++) {
      const ly = 0.14 + i * logSpacing;
      for (const sx of [-1, 1]) {
        addCyl(woodParts, 0.115, 0.115, 0.04, 8, 0xb88b5a, sx * 3.09, ly, 2.22, 0, 0, Math.PI / 2);
        addCyl(woodParts, 0.115, 0.115, 0.04, 8, 0xb88b5a, sx * 3.09, ly, -2.22, 0, 0, Math.PI / 2);
      }
      const sideY = ly + logSpacing * 0.5;
      if (sideY < 2.88) {
        for (const sz of [-1, 1]) {
          addCyl(woodParts, 0.115, 0.115, 0.04, 8, 0xb88b5a, -2.62, sideY, sz * 2.69, Math.PI / 2, 0, 0);
          addCyl(woodParts, 0.115, 0.115, 0.04, 8, 0xb88b5a, 2.62, sideY, sz * 2.69, Math.PI / 2, 0, 0);
        }
      }
    }

    // 5. Oitões triangulares (frente e trás) fechados + troncos horizontais graduais
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-2.72, 2.82);
    gableShape.lineTo(2.72, 2.82);
    gableShape.lineTo(0, 5.14);
    gableShape.closePath();
    const frontGableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.24, bevelEnabled: false });
    pushPart(woodParts, frontGableGeo, 0x4b2c18, 0, 0, 2.08);
    const backGableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.24, bevelEnabled: false });
    pushPart(woodParts, backGableGeo, 0x4b2c18, 0, 0, -2.32);

    for (let g = 0; g < 8; g++) {
      const gy = 2.95 + g * 0.26;
      const halfW = Math.max(0.28, (5.14 - gy) * (2.68 / 2.32));
      const col = addTone(g % 2 === 0 ? 0x764526 : 0x6b3e22, 0.05);
      addCyl(woodParts, 0.132, 0.132, halfW * 2, 7, col, 0, gy, 2.24, 0, 0, Math.PI / 2);
      addCyl(woodParts, 0.132, 0.132, halfW * 2, 7, col, 0, gy, -2.24, 0, 0, Math.PI / 2);
    }

    // 6. Telhado duas águas com beirais generosos, cumeeira e telhas em camadas
    const roofRise = 2.32;
    const roofRun = 2.76;
    const roofTheta = Math.atan2(roofRise, roofRun);
    const roofHalfSpan = 3.55;
    const roofDrop = roofHalfSpan * (roofRise / roofRun);
    const slopeLen = Math.hypot(roofHalfSpan, roofDrop);
    const roofDepth = 6.08;
    const peakY = 5.18;
    const roofCenterY = peakY - roofDrop * 0.5;
    const roofCenterX = roofHalfSpan * 0.5;

    for (const side of [-1, 1]) {
      // Base estrutural do telhado
      addBox(
        woodParts,
        slopeLen + 0.08,
        0.14,
        roofDepth,
        0x3b2316,
        side * roofCenterX,
        roofCenterY - 0.05,
        0.0,
        0,
        0,
        -side * roofTheta
      );
      // Fileiras de telhas sobrepostas em 3D
      const rows = 9;
      const tabsPerRow = 10;
      const tabDepth = roofDepth / tabsPerRow;
      for (let r = 0; r < rows; r++) {
        const t = (r + 0.5) / rows;
        const distFromPeak = t * slopeLen;
        const rx = side * distFromPeak * Math.cos(roofTheta);
        const ry = peakY - distFromPeak * Math.sin(roofTheta) + 0.055;
        const rowBase = r % 2 === 0 ? 0x523026 : 0x5f382b;
        for (let k = 0; k < tabsPerRow; k++) {
          const tz = -roofDepth * 0.5 + (k + 0.5) * tabDepth;
          const shade = addTone(rowBase, 0.08);
          const lift = ((r + k) % 2) * 0.015;
          addBox(
            roofParts,
            slopeLen / rows + 0.14,
            0.095,
            tabDepth - 0.025,
            shade,
            rx,
            ry + lift,
            tz,
            0,
            0,
            -side * (roofTheta - 0.05)
          );
        }
      }
      // Tábuas de testa frontais e traseiras (beirais)
      for (const ez of [-roofDepth * 0.5 + 0.04, roofDepth * 0.5 - 0.04]) {
        addBox(
          woodParts,
          slopeLen + 0.14,
          0.22,
          0.11,
          0x4d2e1b,
          side * roofCenterX,
          roofCenterY - 0.03,
          ez,
          0,
          0,
          -side * roofTheta
        );
      }
    }
    // Viga da cumeeira (ridge beam) passando da frente e de trás
    addCyl(roofParts, 0.18, 0.18, roofDepth + 0.45, 7, 0x3b221a, 0, peakY + 0.1, 0, Math.PI / 2, 0, 0);
    addBox(roofParts, 0.46, 0.16, roofDepth + 0.1, 0x45281f, 0, peakY + 0.12, 0);

    // 7. Cobertura da varanda frontal (awning)
    const awStartZ = 2.26;
    const awEndZ = 4.66;
    const awStartY = 2.82;
    const awEndY = 2.16;
    const awLen = Math.hypot(awEndZ - awStartZ, awStartY - awEndY);
    const awAngle = Math.atan2(awStartY - awEndY, awEndZ - awStartZ);
    const awMidZ = (awStartZ + awEndZ) * 0.5;
    const awMidY = (awStartY + awEndY) * 0.5;
    addBox(woodParts, 6.18, 0.12, awLen, 0x3d2517, 0, awMidY - 0.04, awMidZ, awAngle, 0, 0);
    const awRows = 5;
    const awTabs = 11;
    for (let r = 0; r < awRows; r++) {
      const t = (r + 0.5) / awRows;
      const pz = awStartZ + t * (awEndZ - awStartZ);
      const py = awStartY - t * (awStartY - awEndY) + 0.055;
      for (let k = 0; k < awTabs; k++) {
        const tx = -3.08 + (k + 0.5) * (6.16 / awTabs);
        addBox(
          roofParts,
          6.16 / awTabs - 0.03,
          0.085,
          awLen / awRows + 0.12,
          addTone(r % 2 === 0 ? 0x523026 : 0x62392c, 0.07),
          tx,
          py,
          pz,
          awAngle - 0.05,
          0,
          0
        );
      }
    }
    // Viga frontal da varanda + 4 pilares + mãos-francesas
    addBox(woodParts, 5.92, 0.18, 0.22, 0x52321d, 0, 2.17, 4.24);
    for (const sx of [-1, 1]) {
      addBox(woodParts, 0.18, 0.18, 2.02, 0x52321d, sx * 2.68, 2.17, 3.28);
    }
    for (const px of [-2.68, -1.06, 1.06, 2.68]) {
      addBox(woodParts, 0.19, 2.12, 0.19, 0x6a4024, px, 1.06, 4.24);
      addBox(woodParts, 0.27, 0.12, 0.27, 0x4b2d18, px, 0.06, 4.24);
    }
    // Mãos-francesas diagonais no arco de entrada e cantos
    addBox(woodParts, 0.09, 0.58, 0.09, 0x5a351e, -1.27, 1.94, 4.24, 0, 0, -0.78);
    addBox(woodParts, 0.09, 0.58, 0.09, 0x5a351e, 1.27, 1.94, 4.24, 0, 0, 0.78);
    addBox(woodParts, 0.09, 0.58, 0.09, 0x5a351e, -2.47, 1.94, 4.24, 0, 0, 0.78);
    addBox(woodParts, 0.09, 0.58, 0.09, 0x5a351e, 2.47, 1.94, 4.24, 0, 0, -0.78);

    // 8. Guarda-corpo (corrimãos e balaústres da varanda)
    for (const side of [-1, 1]) {
      const rx0 = side * 1.15;
      const rx1 = side * 2.62;
      const cx = (rx0 + rx1) * 0.5;
      const len = Math.abs(rx1 - rx0);
      addBox(woodParts, len, 0.09, 0.12, 0x5e3820, cx, 0.92, 4.24);
      addBox(woodParts, len, 0.07, 0.09, 0x5e3820, cx, 0.18, 4.24);
      for (let b = 0; b < 5; b++) {
        const bx = rx0 + ((b + 0.5) / 5) * (rx1 - rx0);
        addBox(woodParts, 0.07, 0.72, 0.07, 0x744729, bx, 0.55, 4.24);
      }
      // Lateral da varanda
      addBox(woodParts, 0.12, 0.09, 1.88, 0x5e3820, side * 2.68, 0.92, 3.24);
      addBox(woodParts, 0.09, 0.07, 1.88, 0x5e3820, side * 2.68, 0.18, 3.24);
      for (let b = 0; b < 6; b++) {
        const bz = 2.46 + b * 0.31;
        addBox(woodParts, 0.07, 0.72, 0.07, 0x744729, side * 2.68, 0.55, bz);
      }
    }

    // 9. Material de vidro quente (emissivo ajustado pelo ciclo dia/noite)
    const glowMat = new THREE.MeshStandardMaterial({
      color: 0xffdf99,
      emissive: new THREE.Color(0xff9b38),
      emissiveIntensity: 1.15,
      roughness: 0.2,
      metalness: 0.05,
    });
    this._glowMaterials.push(glowMat);

    const addGlowingPane = (w, h, px, py, pz, ry = 0) => {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glowMat);
      pane.position.set(px, py, pz);
      pane.rotation.y = ry;
      cabinGroup.add(pane);
    };

    // Porta frontal de tábuas com ferragens e janelinha
    addBox(woodParts, 1.24, 2.18, 0.16, 0x452816, 0, 1.09, 2.34);
    addBox(woodParts, 1.04, 2.04, 0.07, 0x5c361e, 0, 1.02, 2.36);
    for (let d = 0; d < 4; d++) {
      const dx = -0.36 + d * 0.24;
      addBox(woodParts, 0.21, 2.0, 0.03, addTone(0x693e22, 0.05), dx, 1.02, 2.40);
    }
    addBox(woodParts, 1.02, 0.14, 0.05, 0x452816, 0, 0.36, 2.42);
    addBox(woodParts, 1.02, 0.14, 0.05, 0x452816, 0, 1.12, 2.42);
    // Pequena janela iluminada no topo da porta
    addGlowingPane(0.42, 0.42, 0, 1.62, 2.43);
    addBox(woodParts, 0.48, 0.05, 0.04, 0x3b2213, 0, 1.62, 2.44);
    addBox(woodParts, 0.05, 0.48, 0.04, 0x3b2213, 0, 1.62, 2.44);
    // Dobradiças e maçaneta de latão
    addBox(metalParts, 0.32, 0.06, 0.03, 0x26292d, -0.32, 1.68, 2.43);
    addBox(metalParts, 0.32, 0.06, 0.03, 0x26292d, -0.32, 0.48, 2.43);
    pushPart(metalParts, new THREE.SphereGeometry(0.055, 8, 6), 0xd4a64a, 0.36, 0.98, 2.46);
    // Tapete de entrada rústico
    addBox(woodParts, 1.12, 0.025, 0.58, 0x8f5d38, 0, 0.015, 2.74);
    addBox(woodParts, 0.96, 0.03, 0.44, 0xa8764b, 0, 0.016, 2.74);

    // 10. Helper de janelas completas (moldura, esquadrias, peitoril, venezianas verdes e floreira)
    const flowerPalette = [0xf25c5c, 0xffd84d, 0xfaf2e3, 0xff8fa3];
    const buildWindow = (px, py, pz, ry, width = 0.92, height = 0.96, withFlowerBox = true) => {
      const nx = Math.sin(ry);
      const nz = Math.cos(ry);
      const tx = Math.cos(ry);
      const tz = -Math.sin(ry);
      const toWorld = (lx, ly, lz) => [px + lx * tx + lz * nx, py + ly, pz + lx * tz + lz * nz];

      // Moldura
      const [fx, fy, fz] = toWorld(0, 0, 0.02);
      addBox(woodParts, width + 0.2, height + 0.2, 0.14, 0x452816, fx, fy, fz, 0, ry, 0);
      // Vidro brilhante
      const [gx, gy, gz] = toWorld(0, 0, 0.095);
      addGlowingPane(width - 0.04, height - 0.04, gx, gy, gz, ry);
      // Esquadrias em cruz
      const [mx, my, mz] = toWorld(0, 0, 0.11);
      addBox(woodParts, width + 0.02, 0.055, 0.04, 0x3b2213, mx, my, mz, 0, ry, 0);
      addBox(woodParts, 0.055, height + 0.02, 0.04, 0x3b2213, mx, my, mz, 0, ry, 0);
      // Peitoril saliente
      const [sx, sy, sz] = toWorld(0, -height * 0.5 - 0.1, 0.1); 
      addBox(woodParts, width + 0.34, 0.09, 0.26, 0x5c371f, sx, sy, sz, 0, ry, 0);
      // Venezianas verde-floresta levemente abertas
      for (const side of [-1, 1]) {
        const [shx, shy, shz] = toWorld(side * (width * 0.5 + 0.25), 0, 0.09);
        const shutterRy = ry - side * 0.18;
        addBox(foliageParts, 0.34, height + 0.04, 0.055, 0x2b5736, shx, shy, shz, 0, shutterRy, 0);
        addBox(foliageParts, 0.24, 0.06, 0.07, 0x21442a, shx, shy + height * 0.26, shz, 0, shutterRy, 0);
        addBox(foliageParts, 0.24, 0.06, 0.07, 0x21442a, shx, shy - height * 0.26, shz, 0, shutterRy, 0);
      }
      // Floreira cheia de florzinhas
      if (withFlowerBox) {
        const [bx, by, bz] = toWorld(0, -height * 0.5 - 0.26, 0.16);
        addBox(woodParts, width + 0.14, 0.22, 0.24, 0x59341d, bx, by, bz, 0, ry, 0);
        addBox(woodParts, width + 0.04, 0.08, 0.16, 0x3b2618, bx, by + 0.11, bz, 0, ry, 0);
        for (let f = 0; f < 5; f++) {
          const flx = -width * 0.36 + (f / 4) * width * 0.72;
          const [flwx, flwy, flwz] = toWorld(flx, -height * 0.5 - 0.11, 0.16 + (rng() - 0.5) * 0.05);
          pushPart(foliageParts, new THREE.DodecahedronGeometry(0.085, 0), 0x387d32, flwx, flwy, flwz);
          const fc = flowerPalette[(f + Math.floor(rng() * 4)) % flowerPalette.length];
          pushPart(foliageParts, new THREE.SphereGeometry(0.055, 6, 5), fc, flwx, flwy + 0.065, flwz);
        }
      }
    };

    // Janelas frontais, laterais e traseira
    buildWindow(-1.68, 1.5, 2.34, 0, 0.88, 0.92, true);
    buildWindow(1.68, 1.5, 2.34, 0, 0.88, 0.92, true);
    buildWindow(-2.74, 1.5, 1.15, -Math.PI / 2, 0.92, 0.94, true);
    buildWindow(2.74, 1.5, 0.95, Math.PI / 2, 0.92, 0.94, true);
    buildWindow(0, 1.5, -2.34, Math.PI, 1.24, 0.94, true);

    // Janela circular do sótão no oitão frontal
    pushPart(woodParts, new THREE.TorusGeometry(0.42, 0.075, 7, 12), 0x452816, 0, 3.82, 2.39);
    const atticGlass = new THREE.Mesh(new THREE.CircleGeometry(0.38, 12), glowMat);
    atticGlass.position.set(0, 3.82, 2.395);
    cabinGroup.add(atticGlass);
    addBox(woodParts, 0.78, 0.055, 0.04, 0x3b2213, 0, 3.82, 2.41);
    addBox(woodParts, 0.055, 0.78, 0.04, 0x3b2213, 0, 3.82, 2.41);

    // 11. Chaminé alta de pedra na lateral esquerda (-X)
    const chX = -3.02;
    const chZ = -0.55;
    const chBaseH = foundationH + 2.75;
    addBox(stoneParts, 1.16, chBaseH, 1.32, 0x767a80, chX, baseBottom + chBaseH * 0.5, chZ);
    // Detalhes de alvenaria salientes na chaminé
    for (let s = 0; s < 14; s++) {
      const sy = -0.15 + s * 0.42;
      if (sy > 5.45) break;
      const spreadZ = sy < 2.65 ? 0.58 : sy < 4.2 ? 0.44 : 0.34;
      const spreadX = sy < 2.65 ? 0.58 : sy < 4.2 ? 0.46 : 0.38;
      addBox(
        stoneParts,
        0.18,
        0.24,
        0.34,
        addTone(0x888d94, 0.1),
        chX - spreadX,
        sy,
        chZ + (rng() - 0.5) * spreadZ * 1.4
      );
    }
    addBox(stoneParts, 1.3, 0.16, 1.44, 0x898e93, chX, 2.68, chZ);
    addBox(stoneParts, 0.94, 1.54, 1.06, 0x70747a, chX + 0.04, 3.5, chZ);
    addBox(stoneParts, 1.06, 0.15, 1.18, 0x8c9196, chX + 0.04, 4.3, chZ);
    addBox(stoneParts, 0.78, 1.32, 0.88, 0x787c82, chX + 0.06, 5.0, chZ);
    addBox(stoneParts, 0.98, 0.18, 1.08, 0x8d9297, chX + 0.06, 5.66, chZ);
    addBox(metalParts, 0.52, 0.08, 0.62, 0x202225, chX + 0.06, 5.74, chZ);
    for (const px of [-0.34, 0.34]) {
      for (const pz of [-0.38, 0.38]) {
        addBox(stoneParts, 0.14, 0.36, 0.14, 0x7e8388, chX + 0.06 + px, 5.9, chZ + pz);
      }
    }
    addBox(stoneParts, 1.08, 0.12, 1.18, 0x8a8f94, chX + 0.06, 6.12, chZ);
    this._smokeOrigin.copy(this._cabinLocalToWorld(chX + 0.06, 5.95, chZ));

    // 12. Abrigo de lenha + lenha empilhada na lateral direita (+X)
    const fwX = 3.12;
    const fwZ = -1.12;
    addBox(woodParts, 0.68, 0.1, 1.62, 0x4d301d, fwX, 0.05, fwZ);
    addBox(woodParts, 0.08, 1.25, 0.08, 0x5c3820, fwX + 0.28, 0.62, fwZ - 0.74);
    addBox(woodParts, 0.08, 1.25, 0.08, 0x5c3820, fwX + 0.28, 0.62, fwZ + 0.74);
    addBox(roofParts, 0.88, 0.09, 1.78, 0x4a2c22, fwX + 0.02, 1.28, fwZ, 0, 0, -0.22);
    for (let row = 0; row < 4; row++) {
      const cols = 6 - (row % 2);
      for (let col = 0; col < cols; col++) {
        const lz = fwZ - 0.58 + col * 0.24 + (row % 2) * 0.11;
        const ly = 0.2 + row * 0.21;
        addCyl(woodParts, 0.1, 0.1, 0.54, 7, addTone(0x633c22, 0.08), fwX, ly, lz, 0, 0, Math.PI / 2);
        addCyl(woodParts, 0.082, 0.082, 0.03, 7, addTone(0xc29864, 0.06), fwX + 0.275, ly, lz, 0, 0, Math.PI / 2);
      }
    }
    // Toco de corte com machadinha cravada
    const stGroundY = this.terrain.getHeight(this._cabinLocalToWorld(3.98, 0, 1.4).x, this._cabinLocalToWorld(3.98, 0, 1.4).z) - c.floorY;
    addCyl(woodParts, 0.3, 0.36, 0.78, 9, 0x5c3820, 3.98, stGroundY + 0.28, 1.4);
    addCyl(woodParts, 0.27, 0.27, 0.04, 9, 0xc9a06a, 3.98, stGroundY + 0.67, 1.4);
    // Machadinha fincada
    addBox(metalParts, 0.045, 0.24, 0.18, 0x7b8288, 3.98, stGroundY + 0.76, 1.42, 0.35, 0.2, 0.15);
    addBox(woodParts, 0.055, 0.72, 0.075, 0x8a5b32, 3.95, stGroundY + 0.98, 1.56, -0.58, 0.18, 0.15);

    // 13. Banco rústico e barril com aros de ferro na varanda
    addBox(woodParts, 1.38, 0.09, 0.48, 0x7e4f2c, -1.78, 0.44, 2.74);
    addBox(woodParts, 1.38, 0.42, 0.07, 0x6f4324, -1.78, 0.74, 2.54, -0.14, 0, 0);
    addBox(woodParts, 0.1, 0.44, 0.42, 0x50301a, -2.32, 0.22, 2.74);
    addBox(woodParts, 0.1, 0.44, 0.42, 0x50301a, -1.24, 0.22, 2.74);
    // Mantinha xadrez dobrada no banco
    addBox(foliageParts, 0.46, 0.08, 0.42, 0xa83834, -1.48, 0.51, 2.74);
    // Barril rústico com aros metálicos na direita da varanda
    const brX = 2.04;
    const brZ = 2.76;
    addCyl(woodParts, 0.29, 0.26, 0.78, 10, 0x764726, brX, 0.39, brZ);
    addCyl(metalParts, 0.285, 0.285, 0.045, 10, 0x2a2d32, brX, 0.18, brZ);
    addCyl(metalParts, 0.296, 0.296, 0.045, 10, 0x2a2d32, brX, 0.62, brZ);
    // Caixote pequeno perto do barril
    addBox(woodParts, 0.46, 0.42, 0.46, 0x8f5f35, 1.54, 0.21, 2.74, 0, 0.22, 0);

    // 14. Arbustos fofinhos low-poly abraçando a fundação de pedra
    const bushSpots = [
      [-2.85, 2.58, 0.48], [-3.25, 2.1, 0.4], [2.85, 2.55, 0.44],
      [-3.32, -1.85, 0.52], [-2.55, -2.85, 0.55], [2.5, -2.85, 0.56],
      [3.35, -2.35, 0.44], [0.95, -2.82, 0.46], [-1.35, -2.85, 0.48],
    ];
    for (const [bx, bz, br] of bushSpots) {
      const bw = this._cabinLocalToWorld(bx, 0, bz);
      const bgy = this.terrain.getHeight(bw.x, bw.z) - c.floorY;
      const bc = addTone(0x2f7531, 0.08);
      pushPart(foliageParts, new THREE.DodecahedronGeometry(br, 1), bc, bx, bgy + br * 0.55, bz);
      pushPart(foliageParts, new THREE.DodecahedronGeometry(br * 0.72, 1), addTone(0x459437, 0.08), bx + br * 0.45, bgy + br * 0.42, bz + br * 0.2);
    }

    // 15. Escada frontal de madeira/pedra (cada degrau <= 0.21m para subir andando suave)
    const stairProbeZ = 5.4;
    const probeW = this._cabinLocalToWorld(0, 0, stairProbeZ);
    const frontTerrainY = this.terrain.getHeight(probeW.x, probeW.z);
    const stairDrop = Math.max(0.32, c.floorY - frontTerrainY);
    const stairCount = Math.max(2, Math.ceil(stairDrop / 0.21));
    const stepRise = stairDrop / stairCount;
    const stepDepth = 0.42;
    const stairStartZ = 4.44;
    const stairEndZ = stairStartZ + stairCount * stepDepth;

    for (let s = 0; s < stairCount; s++) {
      const topY = -(s + 1) * stepRise;
      const cz = stairStartZ + (s + 0.5) * stepDepth;
      const blockH = Math.max(0.65, (topY - (frontTerrainY - c.floorY)) + 0.65);
      addBox(woodParts, 2.08, 0.1, stepDepth + 0.04, addTone(0x7c4e2e, 0.05), 0, topY - 0.05, cz);
      addBox(stoneParts, 1.98, blockH, stepDepth - 0.02, addTone(0x7b8085, 0.06), 0, topY - 0.08 - blockH * 0.5, cz);
    }
    // Pequenos corrimãos laterais baixos acompanhando a escada
    for (const side of [-1, 1]) {
      addBox(woodParts, 0.13, 0.85, 0.13, 0x623b20, side * 1.06, -stairDrop + 0.42, stairEndZ - 0.12);
      const railLen = Math.hypot(stairEndZ - 4.24, stairDrop);
      const railAng = Math.atan2(stairDrop, stairEndZ - 4.24);
      addBox(woodParts, 0.1, 0.08, railLen, 0x5c361e, side * 1.06, 0.92 - stairDrop * 0.5, (4.24 + stairEndZ) * 0.5, railAng, 0, 0);
    }
    this._porchBounds = { minX: -2.92, maxX: 2.92, minZ: 2.26, maxZ: stairStartZ };
    this._cabinStairs = {
      halfW: 1.08,
      startZ: stairStartZ,
      endZ: stairEndZ,
      count: stairCount,
      stepDepth,
      stepRise,
    };

    // Finaliza malhas mescladas da cabana (pouquíssimos draw calls)
    const makeMesh = (parts, roughness, metalness = 0, flatShading = true) => {
      const geo = mergeColoredGeometries(parts);
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness, flatShading });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      cabinGroup.add(mesh);
    };
    makeMesh(woodParts, 0.88, 0.0, true);
    makeMesh(roofParts, 0.82, 0.05, true);
    makeMesh(stoneParts, 0.94, 0.0, true);
    makeMesh(metalParts, 0.42, 0.72, true);
    makeMesh(foliageParts, 0.84, 0.0, true);

    // 16. Lanterna de ferro pendurada na entrada (balança suave ao vento + luz quente)
    const lanternPivot = new THREE.Group();
    lanternPivot.position.set(1.06, 2.08, 4.44);
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.45, metalness: 0.75 });
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6), ironMat);
    chain.position.y = -0.11;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.12, 6), ironMat);
    cap.position.y = -0.24;
    const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.2, 6), glowMat);
    bulb.position.y = -0.36;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.11, 0.05, 6), ironMat);
    base.position.y = -0.47;
    lanternPivot.add(chain, cap, bulb, base);
    cabinGroup.add(lanternPivot);
    this._lanternPivot = lanternPivot;

    const porchLight = new THREE.PointLight(0xff9f3e, 14, 15, 2);
    porchLight.position.set(0.85, 1.85, 4.15);
    cabinGroup.add(porchLight);
    this._cabinLights.push({ light: porchLight, day: 1.5, night: 18, phase: 0 });

    const windowGlowLight = new THREE.PointLight(0xffa94d, 9, 12, 2);
    windowGlowLight.position.set(-1.35, 1.55, 2.9);
    cabinGroup.add(windowGlowLight);
    this._cabinLights.push({ light: windowGlowLight, day: 0.5, night: 11, phase: 1.7 });

    this.group.add(cabinGroup);

    // 17. Caminho sinuoso de pedras do pé da escada até o campo aberto
    const pathStoneMat = new THREE.MeshStandardMaterial({ color: 0x868b90, roughness: 0.94, flatShading: true });
    const pathCount = 7;
    for (let i = 0; i < pathCount; i++) {
      const lz = stairEndZ + 0.65 + i * 1.15;
      const lx = Math.sin(i * 0.72) * 0.65;
      const wp = this._cabinLocalToWorld(lx, 0, lz);
      const gy = this.terrain.getHeight(wp.x, wp.z);
      const sr = 0.42 + (i % 2) * 0.14 + rng() * 0.08;
      const stone = new THREE.Mesh(new THREE.CylinderGeometry(sr * 0.9, sr, 0.14, 7), pathStoneMat);
      stone.scale.set(1.0 + rng() * 0.25, 1, 0.8 + rng() * 0.2);
      stone.position.set(wp.x, gy - 0.015, wp.z);
      const n = this.terrain.getNormal(wp.x, wp.z);
      stone.quaternion.setFromUnitVectors(UP, n);
      stone.rotateY(rng() * Math.PI * 2);
      stone.receiveShadow = true;
      this.group.add(stone);
      this._pathPoints.push({ x: wp.x, z: wp.z, r: sr + 0.35 });
    }

    // Poste de lanterna rústico na entrada do caminho (guia visual à noite)
    const postW = this._cabinLocalToWorld(1.55, 0, stairEndZ + 4.9);
    const postY = this.terrain.getHeight(postW.x, postW.z);
    const postGroup = new THREE.Group();
    postGroup.position.set(postW.x, postY, postW.z);
    postGroup.rotation.y = c.yaw;
    const postWood = new THREE.MeshStandardMaterial({ color: 0x5c3820, roughness: 0.9, flatShading: true });
    const postShaft = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.35, 0.14), postWood);
    postShaft.position.y = 1.12;
    postShaft.castShadow = true;
    const postArm = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.1, 0.1), postWood);
    postArm.position.set(-0.28, 2.18, 0);
    const postBulb = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.22, 6), glowMat);
    postBulb.position.set(-0.56, 1.98, 0);
    const postCap = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.12, 6), ironMat);
    postCap.position.set(-0.56, 2.12, 0);
    const postLight = new THREE.PointLight(0xffa43c, 10, 12, 2);
    postLight.position.set(-0.56, 1.95, 0);
    postGroup.add(postShaft, postArm, postBulb, postCap, postLight);
    this.group.add(postGroup);
    this._cabinLights.push({ light: postLight, day: 1.0, night: 14, phase: 3.1 });
    this._postColliders.push({ x: postW.x, z: postW.z, r: 0.25 });

    // 18. Fumaça animada subindo da chaminé
    const puffGeo = new THREE.IcosahedronGeometry(0.32, 1);
    for (let i = 0; i < 12; i++) {
      const puffMat = new THREE.MeshStandardMaterial({
        color: 0xe6ebef,
        roughness: 1.0,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const puff = new THREE.Mesh(puffGeo, puffMat);
      this.group.add(puff);
      const life = 4.6 + rng() * 1.4;
      this._smokePuffs.push({
        mesh: puff,
        mat: puffMat,
        age: (i / 12) * life,
        life,
        speedY: 0.85 + rng() * 0.35,
        driftX: 0.26 + rng() * 0.18,
        driftZ: 0.14 + rng() * 0.14,
        phase: rng() * Math.PI * 2,
      });
    }

    // 19. Colisores locais da cabana (paredes, chaminé, lenha, toco, pilares, guarda-corpo, banco, barril)
    this._cabinColliders = [
      { minX: -2.8, maxX: 2.8, minZ: -2.42, maxZ: 2.38, maxY: 5.5 },
      { minX: -3.64, maxX: -2.62, minZ: -1.24, maxZ: 0.14, maxY: 6.5 },
      { minX: 2.72, maxX: 3.5, minZ: -1.96, maxZ: -0.28, maxY: 1.45 },
      { minX: 3.6, maxX: 4.34, minZ: 1.02, maxZ: 1.76, maxY: 1.1 },
      { minX: -2.82, maxX: -1.04, minZ: 4.12, maxZ: 4.38, maxY: 1.15 },
      { minX: 1.04, maxX: 2.82, minZ: 4.12, maxZ: 4.38, maxY: 1.15 },
      { minX: -2.8, maxX: -2.56, minZ: 2.32, maxZ: 4.38, maxY: 1.15 },
      { minX: 2.56, maxX: 2.8, minZ: 2.32, maxZ: 4.38, maxY: 1.15 },
      { minX: -2.48, maxX: -1.08, minZ: 2.42, maxZ: 3.0, maxY: 0.85 },
      { minX: 1.28, maxX: 2.36, minZ: 2.42, maxZ: 3.08, maxY: 0.95 },
    ];
  }

  _resolveCabinCollisions(position, playerRadius) {
    if (!this.cabinSpot) return;
    const c = this.cabinSpot;

    for (const p of this._postColliders) {
      const dx = position.x - p.x;
      const dz = position.z - p.z;
      const dist = Math.hypot(dx, dz);
      const minDist = p.r + playerRadius;
      if (dist < minDist) {
        const nx = dist > 0.0001 ? dx / dist : 1;
        const nz = dist > 0.0001 ? dz / dist : 0;
        position.x = p.x + nx * minDist;
        position.z = p.z + nz * minDist;
      }
    }

    if (position.y > c.floorY + 6.8) return;
    let { lx, lz } = this._worldToCabinLocal(position.x, position.z);
    if (Math.abs(lx) > 7.0 || Math.abs(lz) > 9.0) return;

    let changed = false;
    for (const box of this._cabinColliders) {
      if (position.y >= c.floorY + box.maxY - 0.05) continue;
      const cx = Math.max(box.minX, Math.min(lx, box.maxX));
      const cz = Math.max(box.minZ, Math.min(lz, box.maxZ));
      const dx = lx - cx;
      const dz = lz - cz;
      const distSq = dx * dx + dz * dz;

      if (distSq < playerRadius * playerRadius) {
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          lx = cx + (dx / dist) * playerRadius;
          lz = cz + (dz / dist) * playerRadius;
        } else {
          const dl = Math.abs(lx - box.minX);
          const dr = Math.abs(box.maxX - lx);
          const db = Math.abs(lz - box.minZ);
          const df = Math.abs(box.maxZ - lz);
          const m = Math.min(dl, dr, db, df);
          if (m === dl) lx = box.minX - playerRadius;
          else if (m === dr) lx = box.maxX + playerRadius;
          else if (m === db) lz = box.minZ - playerRadius;
          else lz = box.maxZ + playerRadius;
        }
        changed = true;
      }
    }

    if (changed) {
      position.x = c.x + lx * c.cos + lz * c.sin;
      position.z = c.z - lx * c.sin + lz * c.cos;
    }
  }

  update(elapsed, dt, sunHeight = 0.5) {
    // 0 = dia claro, 1 = pôr do sol / noite
    const nightFactor = Math.max(0, Math.min(1, (0.28 - sunHeight) / 0.45));
    const pulse = Math.sin(elapsed * 5.2) * 0.08 + Math.sin(elapsed * 11.7) * 0.04;

    for (const mat of this._glowMaterials) {
      mat.emissiveIntensity = 0.65 + nightFactor * 2.15 + pulse;
    }

    for (const item of this._cabinLights) {
      const flicker = 1 + Math.sin(elapsed * 7.5 + item.phase) * 0.09 + Math.sin(elapsed * 13.1 + item.phase) * 0.05;
      const base = item.day + (item.night - item.day) * nightFactor;
      item.light.intensity = base * flicker;
    }

    if (this._lanternPivot) {
      this._lanternPivot.rotation.z = Math.sin(elapsed * 1.45) * 0.075;
      this._lanternPivot.rotation.x = Math.cos(elapsed * 1.1) * 0.04;
    }

    for (const p of this._smokePuffs) {
      p.age = (p.age + dt) % p.life;
      const t = p.age / p.life;
      const curl = Math.sin(elapsed * 0.9 + p.phase + t * 3.0) * (0.18 + t * 0.45);
      p.mesh.position.set(
        this._smokeOrigin.x + t * p.driftX * p.life + curl,
        this._smokeOrigin.y + t * p.speedY * p.life,
        this._smokeOrigin.z + t * p.driftZ * p.life + curl * 0.5
      );
      const s = 0.55 + t * 2.5;
      p.mesh.scale.setScalar(s);
      p.mesh.rotation.y = elapsed * 0.35 + p.phase;
      p.mesh.rotation.x = elapsed * 0.2;
      const fadeIn = Math.min(1, t * 5.5);
      const fadeOut = Math.pow(Math.max(0, 1 - t), 1.35);
      p.mat.opacity = 0.56 * fadeIn * fadeOut;
    }
  }

  getSupportAt(x, z, footY, stepHeight, terrainHeight, terrainNormal) {
    let bestY = terrainHeight;
    let bestNormal = terrainNormal.clone();
    let onRock = false;

    const sampleOffsets = [
      [0, 0, true],
      [0.18, 0, false],
      [-0.18, 0, false],
      [0, 0.18, false],
      [0, -0.18, false],
    ];

    for (const rock of this.rocks) {
      const dist = Math.hypot(x - rock.x, z - rock.z);
      if (dist > rock.approxRadius + 0.45) continue;
      if (rock.topY < terrainHeight - 0.1) continue;

      const maxReachY = footY + stepHeight;
      this._raycaster.near = 0;
      this._raycaster.far = Math.max(stepHeight + 0.5, maxReachY - terrainHeight + 0.25);

      for (const [ox, oz, isCenter] of sampleOffsets) {
        this._tempOrigin.set(x + ox, maxReachY, z + oz);
        this._raycaster.set(this._tempOrigin, DOWN);
        const hits = this._raycaster.intersectObject(rock.mesh, false);
        if (hits.length === 0) continue;

        const hit = hits[0];
        if (!hit.face) continue;

        this._tempNormal.copy(hit.face.normal).transformDirection(rock.mesh.matrixWorld).normalize();
        const minNormalY = hit.point.y > footY + 0.04 ? 0.62 : 0.5;
        if (this._tempNormal.y < minNormalY) continue;

        const maxHitY = isCenter ? maxReachY + 0.02 : Math.min(maxReachY + 0.02, footY + 0.08);
        if (hit.point.y > bestY && hit.point.y <= maxHitY) {
          bestY = hit.point.y;
          bestNormal.copy(this._tempNormal);
          onRock = true;
        }
      }
    }

    if (this.cabinSpot && this._porchBounds) {
      const c = this.cabinSpot;
      const { lx, lz } = this._worldToCabinLocal(x, z);
      const maxReach = footY + stepHeight + 0.04;
      const pb = this._porchBounds;
      if (lx >= pb.minX && lx <= pb.maxX && lz >= pb.minZ && lz <= pb.maxZ) {
        if (c.floorY > bestY && c.floorY <= maxReach) {
          bestY = c.floorY;
          bestNormal.copy(UP);
          onRock = true;
        }
      } else if (this._cabinStairs) {
        const st = this._cabinStairs;
        if (Math.abs(lx) <= st.halfW && lz > st.startZ && lz <= st.endZ) {
          const idx = Math.min(st.count - 1, Math.floor((lz - st.startZ) / st.stepDepth));
          const stepY = c.floorY - (idx + 1) * st.stepRise;
          if (stepY > bestY && stepY <= maxReach) {
            bestY = stepY;
            bestNormal.copy(UP);
            onRock = true;
          }
        }
      }
    }

    return { y: bestY, normal: bestNormal, onRock };
  }

  resolveCollisions(position, playerRadius, stepHeight) {
    for (const tree of this.trees) {
      if (position.y > tree.topY) continue;
      const dx = position.x - tree.x;
      const dz = position.z - tree.z;
      const dist = Math.hypot(dx, dz);
      const minDist = tree.trunkRadius + playerRadius;

      if (dist < minDist) {
        const nx = dist > 0.0001 ? dx / dist : 1;
        const nz = dist > 0.0001 ? dz / dist : 0;
        position.x = tree.x + nx * minDist;
        position.z = tree.z + nz * minDist;
      }
    }

    const wallHeights = [];
    for (const rock of this.rocks) {
      if (rock.topY <= position.y + stepHeight) continue;

      const dx = position.x - rock.x;
      const dz = position.z - rock.z;
      const dist = Math.hypot(dx, dz);
      if (dist > rock.approxRadius + playerRadius + 0.25) continue;

      const dirX = dist > 0.0001 ? dx / dist : 1;
      const dirZ = dist > 0.0001 ? dz / dist : 0;

      const topLimitY = rock.topY - 0.02;
      const baseCheckY = Math.min(position.y + stepHeight + 0.04, topLimitY);
      wallHeights.length = 0;
      wallHeights.push(baseCheckY);

      const midY = position.y + 0.82;
      if (midY > baseCheckY + 0.12 && midY <= topLimitY) {
        wallHeights.push(midY);
      }
      const highY = position.y + 1.25;
      if (highY > wallHeights[wallHeights.length - 1] + 0.12 && highY <= topLimitY) {
        wallHeights.push(highY);
      }

      const startDist = rock.approxRadius + 1.2;
      this._tempDir.set(-dirX, 0, -dirZ);
      this._raycaster.near = 0;
      this._raycaster.far = startDist + 0.1;

      let bestMinDist = -1;
      for (const checkY of wallHeights) {
        this._tempOrigin.set(rock.x + dirX * startDist, checkY, rock.z + dirZ * startDist);
        this._raycaster.set(this._tempOrigin, this._tempDir);

        const hits = this._raycaster.intersectObject(rock.mesh, false);
        if (hits.length === 0 || !hits[0].face) continue;

        this._tempNormal.copy(hits[0].face.normal).transformDirection(rock.mesh.matrixWorld).normalize();
        if (this._tempNormal.y >= 0.62) continue;

        const surfaceRadius = startDist - hits[0].distance;
        const minDist = surfaceRadius + playerRadius;
        if (minDist > bestMinDist) bestMinDist = minDist;
      }

      if (bestMinDist > 0 && dist < bestMinDist) {
        position.x = rock.x + dirX * bestMinDist;
        position.z = rock.z + dirZ * bestMinDist;
      }
    }

    this._resolveCabinCollisions(position, playerRadius);
  }
}
