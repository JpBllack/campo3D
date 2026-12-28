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

    this._buildTrees();
    this._buildRocks();
    this._buildFlowers();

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

  _buildPineTree(scale, rng) {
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

    // Camadas de pinheiro com inclinação, rotação e tons variados para silhueta mais natural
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

      const tierColor = new THREE.Color(0x1b5e31).lerp(new THREE.Color(0x3a8d41), progress);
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

  _buildOakTree(scale, rng) {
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

      const leafColor = new THREE.Color(0x3a9432).lerp(new THREE.Color(0x6dc245), isMain ? 0.75 : rng() * 0.8);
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

        // Agrupa árvores de forma orgânica mantendo clareiras verdes abertas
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
        const built = isPine ? this._buildPineTree(scale, rng) : this._buildOakTree(scale, rng);
        built.group.position.set(x, y, z);
        built.group.rotation.y = rng() * Math.PI * 2;
        this.group.add(built.group);

        this.trees.push({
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

      // Deforma suavemente achatando o topo para criar degraus e plataformas legais de subir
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

    // 1) Caule + duas folhinhas fincados no solo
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

    // 2) Anel com 5 pétalas inclinadas no topo do caule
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

    // 3) Miolo arredondado central
    const centerGeometry = new THREE.SphereGeometry(0.064, 6, 5);
    centerGeometry.scale(1.0, 0.68, 1.0);
    centerGeometry.translate(0, 0.41, 0);
    const centerMaterial = new THREE.MeshStandardMaterial({
      color: 0xffd24a,
      roughness: 0.55,
    });

    const transforms = [];
    const flowerColors = [];
    const palette = [
      0xf25c5c, // vermelho
      0x58a7f5, // azul
      0xfaf2e3, // creme
      0xc780e8, // lilás
      0xffd84d, // amarelo
      0xff8fa3, // rosa
    ];

    const normal = new THREE.Vector3();
    const dummy = new THREE.Object3D();
    const alignQuat = new THREE.Quaternion();
    const tiltQuat = new THREE.Quaternion();

    for (let i = 0; i < flowerCount; i++) {
      let guard = 0;
    while (transforms.length < flowerCount && guard < flowerCount * 2) {
      guard++;
      const angle = rng() * Math.PI * 2;
      const r = 3.5 + Math.pow(rng(), 0.78) * 108;
      const cx = Math.cos(angle) * r;
      const cz = Math.sin(angle) * r;
      const cy = this.terrain.getHeight(cx, cz);

      if (cy > snowLimit) continue;
      this.terrain.getNormal(cx, cz, normal);
      if (normal.y < 0.82) continue;

      let patchInRock = false;
      for (const rock of this.rocks) {
        if (Math.hypot(cx - rock.x, cz - rock.z) < rock.approxRadius + 0.35) {
          patchInRock = true;
          break;
        }
      }
      if (patchInRock) continue;

      const baseColor = new THREE.Color(palette[Math.floor(rng() * palette.length)]);
      const patchSize = 3 + Math.floor(rng() * 3); // 3 a 5 flores por canteiro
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

        let insideRock = false;
        for (const rock of this.rocks) {
          if (Math.hypot(x - rock.x, z - rock.z) < rock.approxRadius * 0.88) {
            insideRock = true;
            break;
          }
        }
        if (insideRock) continue;

        const scale = 0.9 + rng() * 0.46;
        dummy.position.set(x, y - 0.035, z);
        alignQuat.setFromUnitVectors(UP, normal);
        tiltQuat.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.22, rng() * Math.PI * 2, (rng() - 0.5) * 0.22));
        dummy.quaternion.copy(alignQuat).multiply(tiltQuat);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();

        transforms.push(dummy.matrix.clone());
        flowerColors.push(
          baseColor.clone().offsetHSL(
            (rng() - 0.5) * 0.025,
            (rng() - 0.5) * 0.06,
            (rng() - 0.5) * 0.06
          )
        );
      }
    }
    }

    const total = transforms.length;
    const stems = new THREE.InstancedMesh(stemGeometry, stemMaterial, total);
    const petals = new THREE.InstancedMesh(petalGeometry, petalMaterial, total);
    const centers = new THREE.InstancedMesh(centerGeometry, centerMaterial, total);

    for (let i = 0; i < total; i++) {
      stems.setMatrixAt(i, transforms[i]);
      petals.setMatrixAt(i, transforms[i]);
      petals.setColorAt(i, flowerColors[i]);
      centers.setMatrixAt(i, transforms[i]);
    }

    stems.instanceMatrix.needsUpdate = true;
    petals.instanceMatrix.needsUpdate = true;
    if (petals.instanceColor) petals.instanceColor.needsUpdate = true;
    centers.instanceMatrix.needsUpdate = true;

    stems.receiveShadow = true;
    petals.receiveShadow = true;
    this.group.add(stems, petals, centers);
  }

  // Retorna a superfície mais alta pisável (terreno ou topo de pedra) sob os pés
  getSupportAt(x, z, footY, stepHeight, terrainHeight, terrainNormal) {
    let bestY = terrainHeight;
    let bestNormal = terrainNormal.clone();
    let onRock = false;

    const sampleOffsets = [
      [0, 0],
      [0.2, 0],
      [-0.2, 0],
      [0, 0.2],
      [0, -0.2],
    ];

    for (const rock of this.rocks) {
      const dist = Math.hypot(x - rock.x, z - rock.z);
      if (dist > rock.approxRadius + 0.45) continue;
      if (rock.topY < terrainHeight - 0.1) continue;

      const maxReachY = footY + stepHeight;
      this._raycaster.far = stepHeight + 3.2;

      for (const [ox, oz] of sampleOffsets) {
        this._tempOrigin.set(x + ox, maxReachY, z + oz);
        this._raycaster.set(this._tempOrigin, DOWN);
        const hits = this._raycaster.intersectObject(rock.mesh, false);
        if (hits.length === 0) continue;

        const hit = hits[0];
        if (!hit.face) continue;

        this._tempNormal.copy(hit.face.normal).transformDirection(rock.mesh.matrixWorld).normalize();
        if (this._tempNormal.y < 0.3 && hit.point.y > footY + 0.15) continue;

        if (hit.point.y > bestY && hit.point.y <= maxReachY + 0.02) {
          bestY = hit.point.y;
          bestNormal.copy(this._tempNormal);
          onRock = true;
        }
      }
    }

    return { y: bestY, normal: bestNormal, onRock };
  }

  // Colisão justa nos troncos das árvores e no contorno real dos lados altos das pedras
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

    const waistY = position.y + stepHeight + 0.28;
    for (const rock of this.rocks) {
      if (rock.topY <= position.y + stepHeight) continue;

      const dx = position.x - rock.x;
      const dz = position.z - rock.z;
      const dist = Math.hypot(dx, dz);
      if (dist > rock.approxRadius + playerRadius + 0.25) continue;

      const dirX = dist > 0.0001 ? dx / dist : 1;
      const dirZ = dist > 0.0001 ? dz / dist : 0;

      const startDist = rock.approxRadius + 1.2;
      this._tempOrigin.set(rock.x + dirX * startDist, waistY, rock.z + dirZ * startDist);
      this._tempDir.set(-dirX, 0, -dirZ);
      this._raycaster.set(this._tempOrigin, this._tempDir);
      this._raycaster.far = startDist + 0.1;

      const hits = this._raycaster.intersectObject(rock.mesh, false);
      if (hits.length === 0) continue;

      const surfaceRadius = startDist - hits[0].distance;
      const minDist = surfaceRadius + playerRadius;
      if (dist < minDist) {
        position.x = rock.x + dirX * minDist;
        position.z = rock.z + dirZ * minDist;
      }
    }
  }
}