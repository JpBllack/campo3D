import * as THREE from 'three';
import { createSeededRandom, fbm } from '../core/noise.js';

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

const CAMPFIRE_POS = { x: 0, z: -15 };
const ARCH_POS = { x: 0, z: -26 };
const DUMMY_POS = { x: 4.0, z: -6.8 };

function mergeColoredGeometries(parts) {
  let totalVerts = 0;
  let totalIndices = 0;
  const prepared = [];

  for (const part of parts) {
    const geom = part.geometry.clone();
    if (part.matrix) geom.applyMatrix4(part.matrix);
    if (!geom.attributes.normal) geom.computeVertexNormals();

    const vertCount = geom.attributes.position.count;
    const idxCount = geom.index ? geom.index.count : vertCount;
    totalVerts += vertCount;
    totalIndices += idxCount;
    prepared.push({ geom, color: part.color, vertCount, idxCount });
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOffset = 0;
  let fOffset = 0;
  let iOffset = 0;
  for (const { geom, color, vertCount, idxCount } of prepared) {
    const pos = geom.attributes.position.array;
    const norm = geom.attributes.normal.array;
    positions.set(pos, fOffset);
    normals.set(norm, fOffset);

    for (let i = 0; i < pos.length; i += 3) {
      colors[fOffset + i] = color.r;
      colors[fOffset + i + 1] = color.g;
      colors[fOffset + i + 2] = color.b;
    }

    if (geom.index) {
      const srcIdx = geom.index.array;
      for (let i = 0; i < idxCount; i++) {
        indices[iOffset + i] = srcIdx[i] + vOffset;
      }
    } else {
      for (let i = 0; i < idxCount; i++) {
        indices[iOffset + i] = vOffset + i;
      }
    }

    vOffset += vertCount;
    fOffset += pos.length;
    iOffset += idxCount;
    geom.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

const _lodCamPos = new THREE.Vector3();

function attachBoxLOD(lod, bounds, levels, hyst = 10) {
  let currentLevel = 0;
  for (let i = 0; i < levels.length; i++) {
    levels[i].obj.visible = i === 0;
    lod.add(levels[i].obj);
  }
  const minX = bounds.minX;
  const maxX = bounds.maxX;
  const minZ = bounds.minZ;
  const maxZ = bounds.maxZ;
  lod.autoUpdate = true;
  lod.update = (camera) => {
    _lodCamPos.setFromMatrixPosition(camera.matrixWorld);
    const cx = Math.max(minX, Math.min(_lodCamPos.x, maxX));
    const cz = Math.max(minZ, Math.min(_lodCamPos.z, maxZ));
    const dist = Math.hypot(_lodCamPos.x - cx, _lodCamPos.z - cz);
    let next = currentLevel;
    while (next > 0 && dist < levels[next].dist - hyst) next--;
    while (next < levels.length - 1 && dist >= levels[next + 1].dist + hyst) next++;
    if (next !== currentLevel) {
      levels[currentLevel].obj.visible = false;
      levels[next].obj.visible = true;
      currentLevel = next;
    }
  };
}

function createCrossedImpostorGeo(width, height, centerY, uMin, uMax) {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const y0 = centerY - hh;
  const y1 = centerY + hh;
  // 4 outward-facing FrontSide quads (no DoubleSide backface normal inversion)
  const positions = new Float32Array([
    -hw, y0, 0,   hw, y0, 0,   hw, y1, 0,  -hw, y1, 0,
     hw, y0, 0,  -hw, y0, 0,  -hw, y1, 0,   hw, y1, 0,
     0, y0, hw,   0, y0, -hw,  0, y1, -hw,  0, y1, hw,
     0, y0, -hw,  0, y0, hw,   0, y1, hw,   0, y1, -hw,
  ]);
  const normals = new Float32Array([
     0, 0.55,  0.835,   0, 0.55,  0.835,   0, 0.55,  0.835,   0, 0.55,  0.835,
     0, 0.55, -0.835,   0, 0.55, -0.835,   0, 0.55, -0.835,   0, 0.55, -0.835,
     0.835, 0.55, 0,    0.835, 0.55, 0,    0.835, 0.55, 0,    0.835, 0.55, 0,
    -0.835, 0.55, 0,   -0.835, 0.55, 0,   -0.835, 0.55, 0,   -0.835, 0.55, 0,
  ]);
  const uvs = new Float32Array([
    uMin, 0,  uMax, 0,  uMax, 1,  uMin, 1,
    uMax, 0,  uMin, 0,  uMin, 1,  uMax, 1,
    uMin, 0,  uMax, 0,  uMax, 1,  uMin, 1,
    uMax, 0,  uMin, 0,  uMin, 1,  uMax, 1,
  ]);
  const indices = new Uint16Array([
     0,  1,  2,   0,  2,  3,
     4,  5,  6,   4,  6,  7,
     8,  9, 10,   8, 10, 11,
    12, 13, 14,  12, 14, 15,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

function buildTreeImpostorAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 128);

  // Left half (0..128): layered pine crown silhouette (neutral tones for instanceColor tint)
  const pineTiers = [
    { yTop: 4, yBot: 42, hw: 24, shade: '#ffffff' },
    { yTop: 26, yBot: 68, hw: 36, shade: '#ececec' },
    { yTop: 50, yBot: 94, hw: 47, shade: '#d4d4d4' },
    { yTop: 74, yBot: 122, hw: 56, shade: '#bdbdbd' },
  ];
  for (const t of pineTiers) {
    ctx.fillStyle = t.shade;
    ctx.beginPath();
    ctx.moveTo(64, t.yTop);
    ctx.lineTo(64 + t.hw, t.yBot);
    ctx.lineTo(64 + t.hw * 0.45, t.yBot - 5);
    ctx.lineTo(64, t.yBot + 2);
    ctx.lineTo(64 - t.hw * 0.45, t.yBot - 5);
    ctx.lineTo(64 - t.hw, t.yBot);
    ctx.closePath();
    ctx.fill();
  }

  // Right half (128..256): clustered oak crown silhouette (neutral tones for instanceColor tint)
  const oakLobes = [
    [192, 46, 36, '#f4f4f4'],
    [164, 62, 28, '#dcdcdc'],
    [220, 62, 28, '#e6e6e6'],
    [176, 84, 27, '#c7c7c7'],
    [208, 84, 27, '#d2d2d2'],
    [192, 74, 30, '#e2e2e2'],
  ];
  for (const [cx, cy, r, shade] of oakLobes) {
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 1;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function sampleCatmullRom2D(points, samplesPerSpan = 8) {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(p.x, 0, p.z)),
    false,
    'catmullrom',
    0.55
  );
  const total = Math.max(4, (points.length - 1) * samplesPerSpan);
  const pts = curve.getPoints(total);
  return pts.map((v) => ({ x: v.x, z: v.z }));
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

    this._flowerEntries = [];
    this._mushroomEntries = [];

    this.cabinSpot = this._findCabinSpot();
    this._buildProceduralTrail();

    this._buildRockProxyAndTemplates();
    this._buildTrees();
    this._buildRocks();
    this._buildFlowers();
    this._buildMushrooms();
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

  _buildProceduralTrail() {
    const c = this.cabinSpot;
    const probeW = this._cabinLocalToWorld(0, 0, 5.4);
    const frontTerrainY = this.terrain.getHeight(probeW.x, probeW.z);
    const stairDrop = Math.max(0.32, c.floorY - frontTerrainY);
    const stairCount = Math.max(2, Math.ceil(stairDrop / 0.21));
    const stairEndZ = 4.44 + stairCount * 0.42;

    const cabinExit = this._cabinLocalToWorld(0, 0, stairEndZ + 0.55);
    const cabinMid = this._cabinLocalToWorld(0.45, 0, stairEndZ + 7.2);
    const cabinTurn = {
      x: THREE.MathUtils.lerp(cabinMid.x, CAMPFIRE_POS.x, 0.48) - 2.5,
      z: THREE.MathUtils.lerp(cabinMid.z, CAMPFIRE_POS.z, 0.52) + 4.2,
    };

    const routes = [
      {
        halfWidth: 1.15,
        fadeWidth: 1.45,
        pts: sampleCatmullRom2D(
          [
            { x: cabinExit.x, z: cabinExit.z },
            { x: cabinMid.x, z: cabinMid.z },
            cabinTurn,
            { x: 10.5, z: -15.6 },
            { x: CAMPFIRE_POS.x, z: CAMPFIRE_POS.z },
          ],
          10
        ),
      },
      {
        halfWidth: 1.25,
        fadeWidth: 1.5,
        pts: sampleCatmullRom2D(
          [
            { x: CAMPFIRE_POS.x, z: CAMPFIRE_POS.z },
            { x: 0.45, z: -20.2 },
            { x: ARCH_POS.x, z: ARCH_POS.z },
            { x: -0.6, z: -31.8 },
          ],
          8
        ),
      },
      {
        halfWidth: 1.0,
        fadeWidth: 1.35,
        pts: sampleCatmullRom2D(
          [
            { x: 0, z: 0.8 },
            { x: -0.9, z: -5.2 },
            { x: -0.5, z: -10.5 },
            { x: CAMPFIRE_POS.x, z: CAMPFIRE_POS.z },
          ],
          8
        ),
      },
    ];

    const segments = [];
    for (const r of routes) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        segments.push({
          ax: r.pts[i].x,
          az: r.pts[i].z,
          bx: r.pts[i + 1].x,
          bz: r.pts[i + 1].z,
          halfWidth: r.halfWidth,
          fadeWidth: r.fadeWidth,
        });
      }
    }

    const clearings = [
      { x: CAMPFIRE_POS.x, z: CAMPFIRE_POS.z, radius: 2.35, fadeWidth: 1.8 },
      { x: ARCH_POS.x, z: ARCH_POS.z, radius: 2.3, fadeWidth: 1.6 },
      { x: cabinExit.x, z: cabinExit.z, radius: 1.6, fadeWidth: 1.4 },
    ];

    this.terrain.applyTrailData?.(segments, clearings);
  }

  _buildPineTemplate(variantSeed) {
    const rng = createSeededRandom(variantSeed);
    const trunkParts = [];
    const crownParts = [];
    const lowParts = [];
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3(1, 1, 1);

    const trunkH = 2.6;
    const trunkGeom = new THREE.CylinderGeometry(0.16, 0.34, trunkH + 0.9, 7);
    pos.set(0, trunkH * 0.5 - 0.45, 0);
    quat.identity();
    matrix.compose(pos, quat, scl);
    trunkParts.push({ geometry: trunkGeom, matrix: matrix.clone(), color: new THREE.Color(0x61412a) });
    trunkGeom.dispose();

    const tiers = 4 + (rng() > 0.45 ? 1 : 0);
    let currentY = trunkH * 0.72;
    for (let t = 0; t < tiers; t++) {
      const progress = t / (tiers - 1);
      const r = (2.25 - progress * 1.38) * (0.94 + rng() * 0.14);
      const h = (2.5 - progress * 0.45) * (0.9 + rng() * 0.2);

      const coneGeom = this._buildFlutedCone(r, h, 8 + (t % 2), rng);
      euler.set((rng() - 0.5) * 0.11, rng() * Math.PI * 2, (rng() - 0.5) * 0.11);
      quat.setFromEuler(euler);
      pos.set((rng() - 0.5) * 0.18, currentY + h * 0.36, (rng() - 0.5) * 0.18);
      matrix.compose(pos, quat, scl);

      const shade = 0.58 + progress * 0.42;
      crownParts.push({
        geometry: coneGeom,
        matrix: matrix.clone(),
        color: new THREE.Color(shade, shade, shade),
      });
      coneGeom.dispose();
      currentY += h * 0.44;
    }

    const lowTrunk = new THREE.CylinderGeometry(0.16, 0.32, 3.0, 4);
    const lowTrunkGeo = mergeColoredGeometries([{
      geometry: lowTrunk,
      matrix: new THREE.Matrix4().makeTranslation(0, 1.0, 0),
      color: new THREE.Color(0x5c3e27),
    }]);
    lowTrunk.dispose();

    const lowCone1 = new THREE.ConeGeometry(2.1, 4.2, 6, 1);
    lowParts.push({
      geometry: lowCone1,
      matrix: new THREE.Matrix4().makeTranslation(0, 3.7, 0),
      color: new THREE.Color(0.72, 0.72, 0.72),
    });
    lowCone1.dispose();

    const lowCone2 = new THREE.ConeGeometry(1.38, 3.8, 6, 1);
    lowParts.push({
      geometry: lowCone2,
      matrix: new THREE.Matrix4().makeTranslation(0, 5.9, 0),
      color: new THREE.Color(0.98, 0.98, 0.98),
    });
    lowCone2.dispose();

    return {
      trunkGeo: mergeColoredGeometries(trunkParts),
      crownGeo: mergeColoredGeometries(crownParts),
      lowTrunkGeo,
      lowCrownGeo: mergeColoredGeometries(lowParts),
      height: currentY + 1.4,
    };
  }

  _buildOakTemplate(variantSeed) {
    const rng = createSeededRandom(variantSeed);
    const trunkParts = [];
    const crownParts = [];
    const lowParts = [];
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();

    const trunkH = 2.9;
    const trunkGeom = new THREE.CylinderGeometry(0.24, 0.44, trunkH + 1.0, 8);
    pos.set(0, trunkH * 0.5 - 0.5, 0);
    quat.identity();
    scl.set(1, 1, 1);
    matrix.compose(pos, quat, scl);
    trunkParts.push({ geometry: trunkGeom, matrix: matrix.clone(), color: new THREE.Color(0x6b472d) });
    trunkGeom.dispose();

    const crownCenterY = trunkH + 0.55;
    const lobeCount = 5;
    const lobeGeom = new THREE.IcosahedronGeometry(1, 1);

    for (let i = 0; i < lobeCount; i++) {
      const isMain = i === 0;
      const angle = (i / (lobeCount - 1)) * Math.PI * 2 + rng() * 0.5;
      const spread = isMain ? 0 : 1.15 + rng() * 0.55;
      const r = isMain ? 1.95 : 1.15 + rng() * 0.48;

      pos.set(
        Math.cos(angle) * spread,
        crownCenterY + (isMain ? 0.55 : (rng() - 0.35) * 0.75),
        Math.sin(angle) * spread
      );
      quat.setFromEuler(new THREE.Euler(rng() * 0.4, rng() * Math.PI * 2, rng() * 0.4));
      scl.set(r * 1.12, r * 0.86, r * 1.08);
      matrix.compose(pos, quat, scl);

      const shade = isMain ? 0.98 : 0.66 + rng() * 0.28;
      crownParts.push({
        geometry: lobeGeom,
        matrix: matrix.clone(),
        color: new THREE.Color(shade, shade, shade),
      });
    }
    lobeGeom.dispose();

    const lowTrunk = new THREE.CylinderGeometry(0.24, 0.42, 3.2, 4);
    const lowTrunkGeo = mergeColoredGeometries([{
      geometry: lowTrunk,
      matrix: new THREE.Matrix4().makeTranslation(0, 1.1, 0),
      color: new THREE.Color(0x64422a),
    }]);
    lowTrunk.dispose();

    const lowCrown = new THREE.IcosahedronGeometry(2.35, 0);
    lowParts.push({
      geometry: lowCrown,
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3(0, crownCenterY + 0.35, 0),
        new THREE.Quaternion(),
        new THREE.Vector3(1.12, 0.84, 1.08)
      ),
      color: new THREE.Color(0.95, 0.95, 0.95),
    });
    lowCrown.dispose();

    return {
      trunkGeo: mergeColoredGeometries(trunkParts),
      crownGeo: mergeColoredGeometries(crownParts),
      lowTrunkGeo,
      lowCrownGeo: mergeColoredGeometries(lowParts),
      height: crownCenterY + 2.2,
    };
  }

  _buildRockProxyAndTemplates() {
    this._rockVariants = [];
    for (let v = 0; v < 3; v++) {
      const geom = new THREE.DodecahedronGeometry(1, 1);
      const pos = geom.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const n = fbm(vx * 1.9 + v * 4.3, vz * 1.9 - v * 2.7, 2, 2.0, 0.5, this.settings.seed + 41 + v * 17);
        const factor = 0.84 + n * 0.24;
        const flatTop = vy > 0.45 ? 0.45 + (vy - 0.45) * 0.52 : vy;
        pos.setXYZ(i, vx * factor, flatTop * factor, vz * factor);
      }
      geom.computeVertexNormals();
      this._rockVariants.push(geom);
    }

    this._rockLowGeo = new THREE.DodecahedronGeometry(1, 0);
    this._rockLowGeo.scale(1.0, 0.78, 1.0);
    this._rockLowGeo.computeVertexNormals();

    this._rockProxy = new THREE.Mesh(this._rockVariants[0], new THREE.MeshBasicMaterial());
  }

  _chunkKey(x, z) {
    const size = 116;
    const cx = Math.max(-1, Math.min(1, Math.round(x / size)));
    const cz = Math.max(-1, Math.min(1, Math.round(z / size)));
    return `${cx},${cz}`;
  }

  _getOrCreateChunk(chunkMap, key) {
    let ch = chunkMap.get(key);
    if (!ch) {
      const [cx, cz] = key.split(',').map(Number);
      ch = {
        key,
        centerX: cx * 116,
        centerZ: cz * 116,
        minX: Infinity,
        maxX: -Infinity,
        minZ: Infinity,
        maxZ: -Infinity,
        pines: [[], []],
        oaks: [],
        rocks: [[], [], []],
      };
      chunkMap.set(key, ch);
    }
    return ch;
  }

  _isInLandmarkQuietZone(x, z, extra = 0) {
    if (Math.hypot(x, z) < 6.0 + extra) return true;
    if (Math.hypot(x - CAMPFIRE_POS.x, z - CAMPFIRE_POS.z) < 5.6 + extra) return true;
    if (Math.hypot(x - ARCH_POS.x, z - ARCH_POS.z) < 6.2 + extra) return true;
    if (Math.hypot(x - DUMMY_POS.x, z - DUMMY_POS.z) < 3.0 + extra) return true;
    if (this._isNearCabinArea(x, z, 10.6 + extra, 4.6 + extra * 0.5)) return true;
    const trailW = this.terrain.getTrailFactor ? this.terrain.getTrailFactor(x, z) : 0;
    if (trailW > 0.08) return true;
    return false;
  }

  _buildTrees() {
    const { pineCount, oakCount } = this.settings.props;
    const rng = createSeededRandom(this.settings.seed + 701);
    const snowLimit = this.settings.terrain.snowHeight - 7;
    const normal = new THREE.Vector3();

    const pineTemplates = [
      this._buildPineTemplate(this.settings.seed + 1103),
      this._buildPineTemplate(this.settings.seed + 2207),
    ];
    const oakTemplate = this._buildOakTemplate(this.settings.seed + 3313);

    const chunkMap = new Map();
    const dummy = new THREE.Object3D();

    const tryPlaceTree = (isPine) => {
      for (let attempt = 0; attempt < 32; attempt++) {
        const angle = rng() * Math.PI * 2;
        const r = 13 + Math.pow(rng(), 0.74) * 146;
        const x = Math.cos(angle) * r;
        const z = Math.sin(angle) * r;
        const y = this.terrain.getHeight(x, z);

        if (y > snowLimit) continue;
        this.terrain.getNormal(x, z, normal);
        if (normal.y < 0.76) continue;

        if (this._isInLandmarkQuietZone(x, z, isPine ? 1.8 : 2.1)) continue;

        const biome = this.terrain.getBiome ? this.terrain.getBiome(x, z, y) : null;
        if (!isPine && biome?.id === 'alpine' && rng() < 0.8) continue;
        if (isPine && biome?.id === 'autumn' && rng() < 0.55) continue;

        const clump = fbm(x * 0.025, z * 0.025, 2, 2.0, 0.5, this.settings.seed + 111);
        if (r < 42 && clump < 0.02 && rng() > 0.3) continue;

        let tooClose = false;
        for (const t of this.trees) {
          if (Math.hypot(x - t.x, z - t.z) < (isPine ? 5.1 : 6.3)) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        const scale = isPine ? 0.9 + rng() * 0.7 : 0.85 + rng() * 0.55;
        const rotY = rng() * Math.PI * 2;
        const variantIdx = isPine ? Math.floor(rng() * pineTemplates.length) : 0;
        const tpl = isPine ? pineTemplates[variantIdx] : oakTemplate;

        const ch = this._getOrCreateChunk(chunkMap, this._chunkKey(x, z));
        if (x < ch.minX) ch.minX = x;
        if (x > ch.maxX) ch.maxX = x;
        if (z < ch.minZ) ch.minZ = z;
        if (z > ch.maxZ) ch.maxZ = z;
        dummy.position.set(x - ch.centerX, y, z - ch.centerZ);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();

        const crownColor = new THREE.Color();
        if (isPine) {
          const base = biome?.id === 'alpine' ? 0x3b7667 : biome?.id === 'autumn' ? 0x627c32 : 0x2f873d;
          crownColor.setHex(base).offsetHSL((rng() - 0.5) * 0.03, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.06);
        } else {
          if (biome?.id === 'autumn') {
            const pals = [0xd97706, 0xc2410c, 0xca8a04];
            crownColor.setHex(pals[Math.floor(rng() * pals.length)]);
          } else if (biome?.id === 'forest') {
            crownColor.setHex(0x3a8436);
          } else {
            crownColor.setHex(0x5bb83f);
          }
          crownColor.offsetHSL((rng() - 0.5) * 0.03, (rng() - 0.5) * 0.05, (rng() - 0.5) * 0.05);
        }
        const trunkTint = new THREE.Color(0xffffff).offsetHSL((rng() - 0.5) * 0.02, 0, (rng() - 0.5) * 0.12);

        const rec = {
          x,
          z,
          baseY: y,
          topY: y + tpl.height * scale,
          trunkRadius: (isPine ? 0.32 : 0.42) * scale,
          slots: [],
        };

        const item = { matrix: dummy.matrix.clone(), crownColor, trunkTint, rec };
        if (isPine) ch.pines[variantIdx].push(item);
        else ch.oaks.push(item);

        this.trees.push(rec);
        break;
      }
    };

    for (let i = 0; i < pineCount; i++) tryPlaceTree(true);
    for (let i = 0; i < oakCount; i++) tryPlaceTree(false);

    const trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true });
    const pineCrownMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, flatShading: true });
    const oakCrownMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, flatShading: false });
    const lowTrunkMat = trunkMat;
    const lowCrownMat = pineCrownMat;

    const impostorAtlas = buildTreeImpostorAtlas();
    const impostorCrownMat = new THREE.MeshStandardMaterial({
      map: impostorAtlas,
      alphaTest: 0.45,
      roughness: 0.9,
      side: THREE.FrontSide,
    });
    const pineImpostorGeo = createCrossedImpostorGeo(4.6, 6.4, 4.9, 0.0, 0.5);
    const oakImpostorGeo = createCrossedImpostorGeo(5.4, 4.8, 3.85, 0.5, 1.0);

    const buildTreeSet = (items, tpl, crownMat, impostorGeo, nearGroup, midGroup, farGroup) => {
      const trunks = new THREE.InstancedMesh(tpl.trunkGeo, trunkMat, items.length);
      const crowns = new THREE.InstancedMesh(tpl.crownGeo, crownMat, items.length);
      const lowTrunks = new THREE.InstancedMesh(tpl.lowTrunkGeo, lowTrunkMat, items.length);
      const lowCrowns = new THREE.InstancedMesh(tpl.lowCrownGeo, lowCrownMat, items.length);
      const impTrunks = new THREE.InstancedMesh(tpl.lowTrunkGeo, lowTrunkMat, items.length);
      const impCrowns = new THREE.InstancedMesh(impostorGeo, impostorCrownMat, items.length);

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        trunks.setMatrixAt(i, it.matrix);
        trunks.setColorAt(i, it.trunkTint);
        crowns.setMatrixAt(i, it.matrix);
        crowns.setColorAt(i, it.crownColor);

        lowTrunks.setMatrixAt(i, it.matrix);
        lowTrunks.setColorAt(i, it.trunkTint);
        lowCrowns.setMatrixAt(i, it.matrix);
        lowCrowns.setColorAt(i, it.crownColor);

        impTrunks.setMatrixAt(i, it.matrix);
        impTrunks.setColorAt(i, it.trunkTint);
        impCrowns.setMatrixAt(i, it.matrix);
        impCrowns.setColorAt(i, it.crownColor);

        it.rec.slots.push(
          { mesh: trunks, index: i },
          { mesh: crowns, index: i },
          { mesh: lowTrunks, index: i },
          { mesh: lowCrowns, index: i },
          { mesh: impTrunks, index: i },
          { mesh: impCrowns, index: i }
        );
      }
      trunks.castShadow = trunks.receiveShadow = true;
      crowns.castShadow = crowns.receiveShadow = true;
      lowTrunks.castShadow = false;
      lowTrunks.receiveShadow = true;
      lowCrowns.castShadow = false;
      lowCrowns.receiveShadow = true;
      impTrunks.castShadow = false;
      impTrunks.receiveShadow = false;
      impCrowns.castShadow = false;
      impCrowns.receiveShadow = false;

      trunks.computeBoundingSphere();
      crowns.computeBoundingSphere();
      lowTrunks.computeBoundingSphere();
      lowCrowns.computeBoundingSphere();
      impTrunks.computeBoundingSphere();
      impCrowns.computeBoundingSphere();

      nearGroup.add(trunks, crowns);
      midGroup.add(lowTrunks, lowCrowns);
      farGroup.add(impTrunks, impCrowns);
    };

    for (const ch of chunkMap.values()) {
      const lod = new THREE.LOD();
      lod.position.set(ch.centerX, 0, ch.centerZ);
      const nearGroup = new THREE.Group();
      const midGroup = new THREE.Group();
      const farGroup = new THREE.Group();

      pineTemplates.forEach((tpl, vi) => {
        const items = ch.pines[vi];
        if (items.length === 0) return;
        buildTreeSet(items, tpl, pineCrownMat, pineImpostorGeo, nearGroup, midGroup, farGroup);
      });

      if (ch.oaks.length > 0) {
        buildTreeSet(ch.oaks, oakTemplate, oakCrownMat, oakImpostorGeo, nearGroup, midGroup, farGroup);
      }

      attachBoxLOD(lod, ch, [
        { obj: nearGroup, dist: 0 },
        { obj: midGroup, dist: 120 },
        { obj: farGroup, dist: 185 },
      ], 10);
      this.group.add(lod);
    }
  }

  _buildRocks() {
    const { rockCount } = this.settings.props;
    const rng = createSeededRandom(this.settings.seed + 909);
    const chunkMap = new Map();
    const dummy = new THREE.Object3D();

    for (let i = 0; i < rockCount; i++) {
      let x = 0;
      let z = 0;
      let y = 0;
      let found = false;

      for (let attempt = 0; attempt < 28; attempt++) {
        const angle = rng() * Math.PI * 2;
        const r = 8 + Math.pow(rng(), 0.7) * 155;
        x = Math.cos(angle) * r;
        z = Math.sin(angle) * r;
        y = this.terrain.getHeight(x, z);

        if (this._isNearCabinArea(x, z, 9.6, 3.6)) continue;
        if (Math.hypot(x - CAMPFIRE_POS.x, z - CAMPFIRE_POS.z) < 5.0) continue;
        if (Math.hypot(x - ARCH_POS.x, z - ARCH_POS.z) < 6.4) continue;
        if (Math.hypot(x - DUMMY_POS.x, z - DUMMY_POS.z) < 2.6) continue;
        if ((this.terrain.getTrailFactor?.(x, z) ?? 0) > 0.12) continue;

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

      const variantIdx = Math.floor(rng() * this._rockVariants.length);
      const isBig = rng() > 0.72;
      const sx = isBig ? 1.85 + rng() * 1.5 : 0.75 + rng() * 1.05;
      const sy = isBig ? 1.05 + rng() * 0.95 : 0.45 + rng() * 0.65;
      const sz = isBig ? 1.65 + rng() * 1.45 : 0.7 + rng() * 1.0;

      const rot = new THREE.Euler((rng() - 0.5) * 0.22, rng() * Math.PI * 2, (rng() - 0.5) * 0.22);
      const pos = new THREE.Vector3(x, y + sy * 0.18, z);
      const scale = new THREE.Vector3(sx, sy, sz);

      this._rockProxy.geometry = this._rockVariants[variantIdx];
      this._rockProxy.position.copy(pos);
      this._rockProxy.rotation.copy(rot);
      this._rockProxy.scale.copy(scale);
      this._rockProxy.updateMatrixWorld(true);
      this._tempBox.setFromObject(this._rockProxy);
      this._tempBox.getSize(this._tempSize);

      const ch = this._getOrCreateChunk(chunkMap, this._chunkKey(x, z));
      if (x < ch.minX) ch.minX = x;
      if (x > ch.maxX) ch.maxX = x;
      if (z < ch.minZ) ch.minZ = z;
      if (z > ch.maxZ) ch.maxZ = z;
      dummy.position.set(pos.x - ch.centerX, pos.y, pos.z - ch.centerZ);
      dummy.rotation.copy(rot);
      dummy.scale.copy(scale);
      dummy.updateMatrix();

      const rockColor = new THREE.Color(0x6e7880).offsetHSL(
        (rng() - 0.5) * 0.02,
        (rng() - 0.5) * 0.04,
        (rng() - 0.5) * 0.1
      );

      const rec = {
        id: i,
        variantIdx,
        pos,
        rot,
        scale,
        x,
        z,
        topY: this._tempBox.max.y,
        approxRadius: Math.hypot(this._tempSize.x * 0.5, this._tempSize.z * 0.5),
        slots: [],
      };
      ch.rocks[variantIdx].push({ matrix: dummy.matrix.clone(), color: rockColor, rec });
      this.rocks.push(rec);
    }

    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.terrain.rockTexture || null,
      roughness: 0.92,
      flatShading: true,
    });
    const rockFarMat = rockMat;

    for (const ch of chunkMap.values()) {
      const lod = new THREE.LOD();
      lod.position.set(ch.centerX, 0, ch.centerZ);
      const nearGroup = new THREE.Group();
      const farGroup = new THREE.Group();

      const allFar = [];
      ch.rocks.forEach((items, vi) => {
        if (items.length === 0) return;
        const inst = new THREE.InstancedMesh(this._rockVariants[vi], rockMat, items.length);
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          inst.setMatrixAt(i, it.matrix);
          inst.setColorAt(i, it.color);
          it.rec.slots.push({ mesh: inst, index: i });
          allFar.push(it);
        }
        inst.castShadow = true;
        inst.receiveShadow = true;
        inst.computeBoundingSphere();
        nearGroup.add(inst);
      });

      if (allFar.length > 0) {
        const lowInst = new THREE.InstancedMesh(this._rockLowGeo, rockFarMat, allFar.length);
        for (let i = 0; i < allFar.length; i++) {
          const it = allFar[i];
          lowInst.setMatrixAt(i, it.matrix);
          lowInst.setColorAt(i, it.color);
          it.rec.slots.push({ mesh: lowInst, index: i });
        }
        lowInst.castShadow = false;
        lowInst.receiveShadow = false;
        lowInst.computeBoundingSphere();
        farGroup.add(lowInst);
      }

      attachBoxLOD(lod, ch, [
        { obj: nearGroup, dist: 0 },
        { obj: farGroup, dist: 125 },
      ], 10);
      this.group.add(lod);
    }
  }

  _smallChunkKey(x, z) {
    const size = 76;
    const cx = Math.max(-1, Math.min(1, Math.round(x / size)));
    const cz = Math.max(-1, Math.min(1, Math.round(z / size)));
    return `${cx},${cz}`;
  }

  _buildFlowers() {
    const { flowerCount } = this.settings.props;
    const rng = createSeededRandom(this.settings.seed + 1234);
    const snowLimit = this.settings.terrain.snowHeight - 11;

    // Merge stem + leaves + fixed yellow center into a single vertex-colored mesh (saves 1 draw call per chunk)
    const baseParts = [];
    const stemGeo = new THREE.CylinderGeometry(0.017, 0.025, 0.48, 4, 1, true);
    baseParts.push({
      geometry: stemGeo,
      matrix: new THREE.Matrix4().makeTranslation(0, 0.16, 0),
      color: new THREE.Color(0x3a8c32),
    });
    stemGeo.dispose();

    const leafGeo = new THREE.OctahedronGeometry(0.062, 0);
    for (const side of [-1, 1]) {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(side * 0.058, 0.14, 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0, side * -0.75)),
        new THREE.Vector3(1.4, 0.32, 0.65)
      );
      baseParts.push({ geometry: leafGeo, matrix: m, color: new THREE.Color(0x4ea638) });
    }
    leafGeo.dispose();

    const centerGeo = new THREE.SphereGeometry(0.064, 5, 3);
    baseParts.push({
      geometry: centerGeo,
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3(0, 0.41, 0),
        new THREE.Quaternion(),
        new THREE.Vector3(1.0, 0.68, 1.0)
      ),
      color: new THREE.Color(0xffd24a),
    });
    centerGeo.dispose();
    const baseGeometry = mergeColoredGeometries(baseParts);
    const baseMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });

    const petalParts = [];
    const singlePetal = new THREE.SphereGeometry(0.11, 4, 3);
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
    const petalMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65 });

    // Far LOD blossom: matches petalMaterial lighting to eliminate brightness pop
    const farGeometry = new THREE.IcosahedronGeometry(0.195, 0);
    farGeometry.scale(1.0, 0.38, 1.0);
    farGeometry.translate(0, 0.38, 0);
    const farMaterial = petalMaterial;

    const palette = [0xf25c5c, 0x58a7f5, 0xfaf2e3, 0xc780e8, 0xffd84d, 0xff8fa3];
    const chunkMap = new Map();
    let totalCount = 0;

    const normal = new THREE.Vector3();
    const dummy = new THREE.Object3D();
    const alignQuat = new THREE.Quaternion();
    const tiltQuat = new THREE.Quaternion();

    let attempts = 0;
    while (totalCount < flowerCount && attempts < flowerCount * 8) {
      attempts++;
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

      for (let f = 0; f < patchSize && totalCount < flowerCount; f++) {
        const fAngle = baseAngle + (f / patchSize) * Math.PI * 2 + (rng() - 0.5) * 0.55;
        const fDist = f === 0 ? rng() * 0.12 : 0.58 + rng() * 0.72;
        const x = cx + Math.cos(fAngle) * fDist;
        const z = cz + Math.sin(fAngle) * fDist;
        const y = this.terrain.getHeight(x, z);

        if (y > snowLimit) continue;
        this.terrain.getNormal(x, z, normal);
        if (normal.y < 0.82) continue;
        if (this.isInsideCabinClearZone(x, z, 0.45)) continue;
        if (Math.hypot(x - CAMPFIRE_POS.x, z - CAMPFIRE_POS.z) < 3.8 && rng() < 0.78) continue;
        if (Math.hypot(x - ARCH_POS.x, z - ARCH_POS.z) < 4.5 && rng() < 0.72) continue;

        const key = this._smallChunkKey(x, z);
        let ch = chunkMap.get(key);
        if (!ch) {
          const [kx, kz] = key.split(',').map(Number);
          ch = { centerX: kx * 76, centerZ: kz * 76, minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, items: [] };
          chunkMap.set(key, ch);
        }
        if (x < ch.minX) ch.minX = x;
        if (x > ch.maxX) ch.maxX = x;
        if (z < ch.minZ) ch.minZ = z;
        if (z > ch.maxZ) ch.maxZ = z;

        const scale = 0.9 + rng() * 0.46;
        dummy.position.set(x - ch.centerX, y - 0.035, z - ch.centerZ);
        alignQuat.setFromUnitVectors(UP, normal);
        tiltQuat.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.22, rng() * Math.PI * 2, (rng() - 0.5) * 0.22));
        dummy.quaternion.copy(alignQuat).multiply(tiltQuat);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();

        const entry = { x, z, slots: [] };
        this._flowerEntries.push(entry);
        ch.items.push({
          matrix: dummy.matrix.clone(),
          color: baseColor.clone().offsetHSL((rng() - 0.5) * 0.025, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.06),
          entry,
        });
        totalCount++;
      }
    }

    for (const ch of chunkMap.values()) {
      const n = ch.items.length;
      if (n === 0) continue;

      const lod = new THREE.LOD();
      lod.position.set(ch.centerX, 0, ch.centerZ);
      const nearGroup = new THREE.Group();
      const farGroup = new THREE.Group();

      const bases = new THREE.InstancedMesh(baseGeometry, baseMaterial, n);
      const petals = new THREE.InstancedMesh(petalGeometry, petalMaterial, n);
      const farHeads = new THREE.InstancedMesh(farGeometry, farMaterial, n);

      for (let i = 0; i < n; i++) {
        const it = ch.items[i];
        bases.setMatrixAt(i, it.matrix);
        petals.setMatrixAt(i, it.matrix);
        petals.setColorAt(i, it.color);
        farHeads.setMatrixAt(i, it.matrix);
        farHeads.setColorAt(i, it.color);
        it.entry.slots.push(
          { mesh: bases, index: i },
          { mesh: petals, index: i },
          { mesh: farHeads, index: i }
        );
      }

      bases.receiveShadow = true;
      petals.receiveShadow = true;
      farHeads.receiveShadow = false;
      bases.computeBoundingSphere();
      petals.computeBoundingSphere();
      farHeads.computeBoundingSphere();

      nearGroup.add(bases, petals);
      farGroup.add(farHeads);
      attachBoxLOD(lod, ch, [
        { obj: nearGroup, dist: 0 },
        { obj: farGroup, dist: 88 },
      ], 8);
      this.group.add(lod);
    }
  }

  _buildMushrooms() {
    const mushroomCount = this.settings.props.mushroomCount ?? 220;
    if (mushroomCount <= 0) return;

    const rng = createSeededRandom(this.settings.seed + 4447);
    const snowLimit = this.settings.terrain.snowHeight - 10;

    const stemGeo = new THREE.CylinderGeometry(0.05, 0.075, 0.26, 5, 1, true);
    stemGeo.translate(0, 0.12, 0);
    const stemMat = new THREE.MeshStandardMaterial({ color: 0xf2e7cf, roughness: 0.88, flatShading: true });

    const capGeo = new THREE.SphereGeometry(0.18, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.56);
    capGeo.scale(1.0, 0.72, 1.0);
    capGeo.translate(0, 0.21, 0);
    const capMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, flatShading: true });

    const dotParts = [];
    const dotGeo = new THREE.OctahedronGeometry(0.028, 0);
    const dotPositions = [
      [0.0, 0.30, 0.0],
      [0.095, 0.275, 0.04],
      [-0.085, 0.27, 0.06],
      [-0.04, 0.268, -0.095],
      [0.07, 0.258, -0.075],
    ];
    for (const [dx, dy, dz] of dotPositions) {
      dotParts.push({
        geometry: dotGeo,
        matrix: new THREE.Matrix4().makeTranslation(dx, dy, dz),
        color: new THREE.Color(0xfbf6e8),
      });
    }
    dotGeo.dispose();
    const spotsGeo = mergeColoredGeometries(dotParts);
    const spotsMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });

    // Far LOD mushroom: low dome matching near cap silhouette and material
    const farCapGeo = new THREE.SphereGeometry(0.18, 5, 3, 0, Math.PI * 2, 0, Math.PI * 0.56);
    farCapGeo.scale(1.0, 0.72, 1.0);
    farCapGeo.translate(0, 0.21, 0);
    const farCapMat = capMat;

    const palette = [
      { hex: 0xd94336, spotted: true },
      { hex: 0xde6e35, spotted: true },
      { hex: 0xdca53c, spotted: false },
      { hex: 0xb98d62, spotted: false },
    ];

    const chunkMap = new Map();
    let totalCount = 0;

    const normal = new THREE.Vector3();
    const dummy = new THREE.Object3D();
    const alignQuat = new THREE.Quaternion();
    const tiltQuat = new THREE.Quaternion();

    const anchorCount = Math.max(1, this.trees.length + this.rocks.length);
    let attempts = 0;

    while (totalCount < mushroomCount && attempts < mushroomCount * 8) {
      attempts++;

      let cx = 0;
      let cz = 0;
      if (rng() < 0.72 && anchorCount > 1) {
        const useTree = rng() < 0.75 && this.trees.length > 0;
        const anchor = useTree
          ? this.trees[Math.floor(rng() * this.trees.length)]
          : this.rocks[Math.floor(rng() * this.rocks.length)];
        const a = rng() * Math.PI * 2;
        const dist = (useTree ? 1.4 : 1.8) + rng() * 2.8;
        cx = anchor.x + Math.cos(a) * dist;
        cz = anchor.z + Math.sin(a) * dist;
      } else {
        const a = rng() * Math.PI * 2;
        const r = 10 + Math.pow(rng(), 0.76) * 110;
        cx = Math.cos(a) * r;
        cz = Math.sin(a) * r;
      }

      const pal = palette[Math.floor(rng() * palette.length)];
      const cluster = 2 + Math.floor(rng() * 3);

      for (let m = 0; m < cluster && totalCount < mushroomCount; m++) {
        const a = rng() * Math.PI * 2;
        const d = m === 0 ? 0 : 0.24 + rng() * 0.65;
        const x = cx + Math.cos(a) * d;
        const z = cz + Math.sin(a) * d;
        const y = this.terrain.getHeight(x, z);

        if (y > snowLimit) continue;
        this.terrain.getNormal(x, z, normal);
        if (normal.y < 0.8) continue;
        if (this.isInsideCabinClearZone(x, z, 0.5)) continue;
        if (Math.hypot(x - CAMPFIRE_POS.x, z - CAMPFIRE_POS.z) < 4.4) continue;
        if (Math.hypot(x - ARCH_POS.x, z - ARCH_POS.z) < 4.8) continue;

        const key = this._smallChunkKey(x, z);
        let ch = chunkMap.get(key);
        if (!ch) {
          const [kx, kz] = key.split(',').map(Number);
          ch = { centerX: kx * 76, centerZ: kz * 76, minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, items: [], spotItems: [] };
          chunkMap.set(key, ch);
        }
        if (x < ch.minX) ch.minX = x;
        if (x > ch.maxX) ch.maxX = x;
        if (z < ch.minZ) ch.minZ = z;
        if (z > ch.maxZ) ch.maxZ = z;

        const baseScale = m === 0 ? 0.92 + rng() * 0.48 : 0.55 + rng() * 0.36;
        dummy.position.set(x - ch.centerX, y - 0.025, z - ch.centerZ);
        alignQuat.setFromUnitVectors(UP, normal);
        tiltQuat.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.26, rng() * Math.PI * 2, (rng() - 0.5) * 0.26));
        dummy.quaternion.copy(alignQuat).multiply(tiltQuat);
        dummy.scale.set(baseScale, baseScale * (0.88 + rng() * 0.34), baseScale);
        dummy.updateMatrix();

        const matClone = dummy.matrix.clone();
        const entry = { x, z, slots: [] };
        this._mushroomEntries.push(entry);
        ch.items.push({
          matrix: matClone,
          color: new THREE.Color(pal.hex).offsetHSL((rng() - 0.5) * 0.02, 0, (rng() - 0.5) * 0.06),
          entry,
        });
        if (pal.spotted) {
          ch.spotItems.push({ matrix: matClone, entry });
        }
        totalCount++;
      }
    }

    for (const ch of chunkMap.values()) {
      const n = ch.items.length;
      if (n === 0) continue;

      const lod = new THREE.LOD();
      lod.position.set(ch.centerX, 0, ch.centerZ);
      const nearGroup = new THREE.Group();
      const farGroup = new THREE.Group();

      const stems = new THREE.InstancedMesh(stemGeo, stemMat, n);
      const caps = new THREE.InstancedMesh(capGeo, capMat, n);
      const farCaps = new THREE.InstancedMesh(farCapGeo, farCapMat, n);
      for (let i = 0; i < n; i++) {
        const it = ch.items[i];
        stems.setMatrixAt(i, it.matrix);
        caps.setMatrixAt(i, it.matrix);
        caps.setColorAt(i, it.color);
        farCaps.setMatrixAt(i, it.matrix);
        farCaps.setColorAt(i, it.color);
        it.entry.slots.push(
          { mesh: stems, index: i },
          { mesh: caps, index: i },
          { mesh: farCaps, index: i }
        );
      }
      stems.receiveShadow = true;
      caps.receiveShadow = true;
      farCaps.receiveShadow = false;
      stems.computeBoundingSphere();
      caps.computeBoundingSphere();
      farCaps.computeBoundingSphere();
      nearGroup.add(stems, caps);
      farGroup.add(farCaps);

      if (ch.spotItems.length > 0) {
        const spots = new THREE.InstancedMesh(spotsGeo, spotsMat, ch.spotItems.length);
        for (let i = 0; i < ch.spotItems.length; i++) {
          const si = ch.spotItems[i];
          spots.setMatrixAt(i, si.matrix);
          si.entry.slots.push({ mesh: spots, index: i });
        }
        spots.receiveShadow = false;
        spots.computeBoundingSphere();
        nearGroup.add(spots);
      }

      attachBoxLOD(lod, ch, [
        { obj: nearGroup, dist: 0 },
        { obj: farGroup, dist: 82 },
      ], 8);
      this.group.add(lod);
    }
  }

  clearArea(x, z, radius) {
    const r2 = radius * radius;

    for (let i = this.trees.length - 1; i >= 0; i--) {
      const t = this.trees[i];
      const dx = t.x - x;
      const dz = t.z - z;
      if (dx * dx + dz * dz < r2) {
        if (t.slots) {
          for (const sl of t.slots) {
            sl.mesh.setMatrixAt(sl.index, ZERO_MATRIX);
            sl.mesh.instanceMatrix.needsUpdate = true;
          }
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
        if (rk.slots) {
          for (const sl of rk.slots) {
            sl.mesh.setMatrixAt(sl.index, ZERO_MATRIX);
            sl.mesh.instanceMatrix.needsUpdate = true;
          }
        }
        this.rocks.splice(i, 1);
      }
    }

    const clearEntryList = (entries) => {
      const dirtyMeshes = new Set();
      for (let i = entries.length - 1; i >= 0; i--) {
        const item = entries[i];
        const dx = item.x - x;
        const dz = item.z - z;
        if (dx * dx + dz * dz < r2) {
          for (const sl of item.slots) {
            sl.mesh.setMatrixAt(sl.index, ZERO_MATRIX);
            dirtyMeshes.add(sl.mesh);
          }
          entries.splice(i, 1);
        }
      }
      for (const m of dirtyMeshes) m.instanceMatrix.needsUpdate = true;
    };

    if (this._flowerEntries.length > 0) clearEntryList(this._flowerEntries);
    if (this._mushroomEntries.length > 0) clearEntryList(this._mushroomEntries);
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
    const trailW = this.terrain.getTrailFactor ? this.terrain.getTrailFactor(x, z) : 0;
    if (trailW > 0.34) return true;
    if (Math.hypot(x - CAMPFIRE_POS.x, z - CAMPFIRE_POS.z) < 2.25 + pad * 0.5) return true;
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

    addBox(stoneParts, 5.56, foundationH, 4.78, 0x6f7378, 0, foundationCenterY - 0.06, 0);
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
    addBox(woodParts, 5.82, 0.16, 2.22, 0x4b2f1c, 0, -0.14, 3.36);
    for (const px of [-2.68, -1.06, 1.06, 2.68]) {
      addBox(stoneParts, 0.44, foundationH + 0.08, 0.44, addTone(0x7c8085, 0.07), px, foundationCenterY - 0.04, 4.24);
      addBox(stoneParts, 0.52, 0.16, 0.52, 0x90959a, px, -0.1, 4.24);
    }

    const plankCount = 13;
    for (let i = 0; i < plankCount; i++) {
      const pz = 2.34 + i * (2.06 / (plankCount - 1));
      addBox(woodParts, 5.86, 0.075, 0.145, addTone(0x855534, 0.07), 0, -0.038, pz);
    }
    addBox(woodParts, 0.12, 0.18, 2.22, 0x5c381f, -2.92, -0.1, 3.36);
    addBox(woodParts, 0.12, 0.18, 2.22, 0x5c381f, 2.92, -0.1, 3.36);
    addBox(woodParts, 5.92, 0.14, 0.1, 0x5c381f, 0, -0.1, 4.45);

    addBox(woodParts, 5.06, 2.86, 4.26, 0x2f1e13, 0, 1.43, 0);

    const logRadius = 0.142;
    const logCourses = 10;
    const logSpacing = 0.27;
    for (let i = 0; i < logCourses; i++) {
      const ly = 0.14 + i * logSpacing;
      const cFB = addTone(i % 2 === 0 ? 0x7b4a28 : 0x714223, 0.06);
      const cLR = addTone(i % 2 === 0 ? 0x744425 : 0x804d2b, 0.06);
      addCyl(woodParts, logRadius, logRadius, 6.18, 8, cFB, 0, ly, 2.22, 0, 0, Math.PI / 2);
      addCyl(woodParts, logRadius, logRadius, 6.18, 8, cFB, 0, ly, -2.22, 0, 0, Math.PI / 2);
      const sideY = ly + logSpacing * 0.5;
      if (sideY < 2.88) {
        addCyl(woodParts, logRadius, logRadius, 5.38, 8, cLR, -2.62, sideY, 0, Math.PI / 2, 0, 0);
        addCyl(woodParts, logRadius, logRadius, 5.38, 8, cLR, 2.62, sideY, 0, Math.PI / 2, 0, 0);
      }
    }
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
    addCyl(roofParts, 0.18, 0.18, roofDepth + 0.45, 7, 0x3b221a, 0, peakY + 0.1, 0, Math.PI / 2, 0, 0);
    addBox(roofParts, 0.46, 0.16, roofDepth + 0.1, 0x45281f, 0, peakY + 0.12, 0);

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
    addBox(woodParts, 5.92, 0.18, 0.22, 0x52321d, 0, 2.17, 4.24);
    for (const sx of [-1, 1]) {
      addBox(woodParts, 0.18, 0.18, 2.02, 0x52321d, sx * 2.68, 2.17, 3.28);
    }
    for (const px of [-2.68, -1.06, 1.06, 2.68]) {
      addBox(woodParts, 0.19, 2.12, 0.19, 0x6a4024, px, 1.06, 4.24);
      addBox(woodParts, 0.27, 0.12, 0.27, 0x4b2d18, px, 0.06, 4.24);
    }
    addBox(woodParts, 0.09, 0.58, 0.09, 0x5a351e, -1.27, 1.94, 4.24, 0, 0, -0.78);
    addBox(woodParts, 0.09, 0.58, 0.09, 0x5a351e, 1.27, 1.94, 4.24, 0, 0, 0.78);
    addBox(woodParts, 0.09, 0.58, 0.09, 0x5a351e, -2.47, 1.94, 4.24, 0, 0, 0.78);
    addBox(woodParts, 0.09, 0.58, 0.09, 0x5a351e, 2.47, 1.94, 4.24, 0, 0, -0.78);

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
      addBox(woodParts, 0.12, 0.09, 1.88, 0x5e3820, side * 2.68, 0.92, 3.24);
      addBox(woodParts, 0.09, 0.07, 1.88, 0x5e3820, side * 2.68, 0.18, 3.24);
      for (let b = 0; b < 6; b++) {
        const bz = 2.46 + b * 0.31;
        addBox(woodParts, 0.07, 0.72, 0.07, 0x744729, side * 2.68, 0.55, bz);
      }
    }

    const glowMat = new THREE.MeshStandardMaterial({
      color: 0xffdf99,
      emissive: new THREE.Color(0xff9b38),
      emissiveIntensity: 1.15,
      roughness: 0.2,
      metalness: 0.05,
    });
    this._glowMaterials.push(glowMat);

    const glowParts = [];
    const addGlowingPane = (w, h, px, py, pz, ry = 0) => {
      pushPart(glowParts, new THREE.PlaneGeometry(w, h), 0xffffff, px, py, pz, 0, ry, 0);
    };

    addBox(woodParts, 1.24, 2.18, 0.16, 0x452816, 0, 1.09, 2.34);
    addBox(woodParts, 1.04, 2.04, 0.07, 0x5c361e, 0, 1.02, 2.36);
    for (let d = 0; d < 4; d++) {
      const dx = -0.36 + d * 0.24;
      addBox(woodParts, 0.21, 2.0, 0.03, addTone(0x693e22, 0.05), dx, 1.02, 2.40);
    }
    addBox(woodParts, 1.02, 0.14, 0.05, 0x452816, 0, 0.36, 2.42);
    addBox(woodParts, 1.02, 0.14, 0.05, 0x452816, 0, 1.12, 2.42);
    addGlowingPane(0.42, 0.42, 0, 1.62, 2.43);
    addBox(woodParts, 0.48, 0.05, 0.04, 0x3b2213, 0, 1.62, 2.44);
    addBox(woodParts, 0.05, 0.48, 0.04, 0x3b2213, 0, 1.62, 2.44);
    addBox(metalParts, 0.32, 0.06, 0.03, 0x26292d, -0.32, 1.68, 2.43);
    addBox(metalParts, 0.32, 0.06, 0.03, 0x26292d, -0.32, 0.48, 2.43);
    pushPart(metalParts, new THREE.SphereGeometry(0.055, 8, 6), 0xd4a64a, 0.36, 0.98, 2.46);
    addBox(woodParts, 1.12, 0.025, 0.58, 0x8f5d38, 0, 0.015, 2.74);
    addBox(woodParts, 0.96, 0.03, 0.44, 0xa8764b, 0, 0.016, 2.74);

    const flowerPalette = [0xf25c5c, 0xffd84d, 0xfaf2e3, 0xff8fa3];
    const buildWindow = (px, py, pz, ry, width = 0.92, height = 0.96, withFlowerBox = true) => {
      const nx = Math.sin(ry);
      const nz = Math.cos(ry);
      const tx = Math.cos(ry);
      const tz = -Math.sin(ry);
      const toWorld = (lx, ly, lz) => [px + lx * tx + lz * nx, py + ly, pz + lx * tz + lz * nz];

      const [fx, fy, fz] = toWorld(0, 0, 0.02);
      addBox(woodParts, width + 0.2, height + 0.2, 0.14, 0x452816, fx, fy, fz, 0, ry, 0);
      const [gx, gy, gz] = toWorld(0, 0, 0.095);
      addGlowingPane(width - 0.04, height - 0.04, gx, gy, gz, ry);
      const [mx, my, mz] = toWorld(0, 0, 0.11);
      addBox(woodParts, width + 0.02, 0.055, 0.04, 0x3b2213, mx, my, mz, 0, ry, 0);
      addBox(woodParts, 0.055, height + 0.02, 0.04, 0x3b2213, mx, my, mz, 0, ry, 0);
      const [sx, sy, sz] = toWorld(0, -height * 0.5 - 0.1, 0.1);
      addBox(woodParts, width + 0.34, 0.09, 0.26, 0x5c371f, sx, sy, sz, 0, ry, 0);
      for (const side of [-1, 1]) {
        const [shx, shy, shz] = toWorld(side * (width * 0.5 + 0.25), 0, 0.09);
        const shutterRy = ry - side * 0.18;
        addBox(foliageParts, 0.34, height + 0.04, 0.055, 0x2b5736, shx, shy, shz, 0, shutterRy, 0);
        addBox(foliageParts, 0.24, 0.06, 0.07, 0x21442a, shx, shy + height * 0.26, shz, 0, shutterRy, 0);
        addBox(foliageParts, 0.24, 0.06, 0.07, 0x21442a, shx, shy - height * 0.26, shz, 0, shutterRy, 0);
      }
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

    buildWindow(-1.68, 1.5, 2.34, 0, 0.88, 0.92, true);
    buildWindow(1.68, 1.5, 2.34, 0, 0.88, 0.92, true);
    buildWindow(-2.74, 1.5, 1.15, -Math.PI / 2, 0.92, 0.94, true);
    buildWindow(2.74, 1.5, 0.95, Math.PI / 2, 0.92, 0.94, true);
    buildWindow(0, 1.5, -2.34, Math.PI, 1.24, 0.94, true);

    pushPart(woodParts, new THREE.TorusGeometry(0.42, 0.075, 7, 12), 0x452816, 0, 3.82, 2.39);
    pushPart(glowParts, new THREE.CircleGeometry(0.38, 12), 0xffffff, 0, 3.82, 2.395);
    const mergedGlowGeo = mergeColoredGeometries(glowParts);
    mergedGlowGeo.deleteAttribute('color');
    cabinGroup.add(new THREE.Mesh(mergedGlowGeo, glowMat));
    addBox(woodParts, 0.78, 0.055, 0.04, 0x3b2213, 0, 3.82, 2.41);
    addBox(woodParts, 0.055, 0.78, 0.04, 0x3b2213, 0, 3.82, 2.41);

    const chX = -3.02;
    const chZ = -0.55;
    const chBaseH = foundationH + 2.75;
    addBox(stoneParts, 1.16, chBaseH, 1.32, 0x767a80, chX, baseBottom + chBaseH * 0.5, chZ);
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
    const stGroundY = this.terrain.getHeight(this._cabinLocalToWorld(3.98, 0, 1.4).x, this._cabinLocalToWorld(3.98, 0, 1.4).z) - c.floorY;
    addCyl(woodParts, 0.3, 0.36, 0.78, 9, 0x5c3820, 3.98, stGroundY + 0.28, 1.4);
    addCyl(woodParts, 0.27, 0.27, 0.04, 9, 0xc9a06a, 3.98, stGroundY + 0.67, 1.4);
    addBox(metalParts, 0.045, 0.24, 0.18, 0x7b8288, 3.98, stGroundY + 0.76, 1.42, 0.35, 0.2, 0.15);
    addBox(woodParts, 0.055, 0.72, 0.075, 0x8a5b32, 3.95, stGroundY + 0.98, 1.56, -0.58, 0.18, 0.15);

    addBox(woodParts, 1.38, 0.09, 0.48, 0x7e4f2c, -1.78, 0.44, 2.74);
    addBox(woodParts, 1.38, 0.42, 0.07, 0x6f4324, -1.78, 0.74, 2.54, -0.14, 0, 0);
    addBox(woodParts, 0.1, 0.44, 0.42, 0x50301a, -2.32, 0.22, 2.74);
    addBox(woodParts, 0.1, 0.44, 0.42, 0x50301a, -1.24, 0.22, 2.74);
    addBox(foliageParts, 0.46, 0.08, 0.42, 0xa83834, -1.48, 0.51, 2.74);
    const brX = 2.04;
    const brZ = 2.76;
    addCyl(woodParts, 0.29, 0.26, 0.78, 10, 0x764726, brX, 0.39, brZ);
    addCyl(metalParts, 0.285, 0.285, 0.045, 10, 0x2a2d32, brX, 0.18, brZ);
    addCyl(metalParts, 0.296, 0.296, 0.045, 10, 0x2a2d32, brX, 0.62, brZ);
    addBox(woodParts, 0.46, 0.42, 0.46, 0x8f5f35, 1.54, 0.21, 2.74, 0, 0.22, 0);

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

    const lanternPivot = new THREE.Group();
    lanternPivot.position.set(1.06, 2.08, 4.44);
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.45, metalness: 0.75 });
    const lanternIronParts = [];
    pushPart(lanternIronParts, new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6), 0xffffff, 0, -0.11, 0);
    pushPart(lanternIronParts, new THREE.ConeGeometry(0.14, 0.12, 6), 0xffffff, 0, -0.24, 0);
    pushPart(lanternIronParts, new THREE.CylinderGeometry(0.095, 0.11, 0.05, 6), 0xffffff, 0, -0.47, 0);
    const lanternIronGeo = mergeColoredGeometries(lanternIronParts);
    lanternIronGeo.deleteAttribute('color');
    const lanternIronMesh = new THREE.Mesh(lanternIronGeo, ironMat);
    const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.2, 6), glowMat);
    bulb.position.y = -0.36;
    lanternPivot.add(lanternIronMesh, bulb);
    cabinGroup.add(lanternPivot);
    this._lanternPivot = lanternPivot;

    // Combined porch + left-window light (3 -> 2 PointLights scene-wide)
    const porchLight = new THREE.PointLight(0xffa142, 18, 18, 2);
    porchLight.position.set(0.1, 1.75, 3.85);
    cabinGroup.add(porchLight);
    this._cabinLights.push({ light: porchLight, day: 2.0, night: 26, phase: 0 });

    this.group.add(cabinGroup);

    const pathStoneMat = new THREE.MeshStandardMaterial({ color: 0x868b90, roughness: 0.94, flatShading: true });
    const pathStoneGeo = new THREE.CylinderGeometry(0.9, 1.0, 0.14, 7);
    const pathCount = 7;
    const pathInst = new THREE.InstancedMesh(pathStoneGeo, pathStoneMat, pathCount);
    const pathDummy = new THREE.Object3D();
    for (let i = 0; i < pathCount; i++) {
      const lz = stairEndZ + 0.65 + i * 1.15;
      const lx = Math.sin(i * 0.72) * 0.65;
      const wp = this._cabinLocalToWorld(lx, 0, lz);
      const gy = this.terrain.getHeight(wp.x, wp.z);
      const sr = 0.42 + (i % 2) * 0.14 + rng() * 0.08;
      pathDummy.position.set(wp.x, gy - 0.015, wp.z);
      const n = this.terrain.getNormal(wp.x, wp.z);
      pathDummy.quaternion.setFromUnitVectors(UP, n);
      pathDummy.rotateY(rng() * Math.PI * 2);
      pathDummy.scale.set(sr * (1.0 + rng() * 0.25), 1, sr * (0.8 + rng() * 0.2));
      pathDummy.updateMatrix();
      pathInst.setMatrixAt(i, pathDummy.matrix);
      this._pathPoints.push({ x: wp.x, z: wp.z, r: sr + 0.35 });
    }
    pathInst.receiveShadow = true;
    pathInst.computeBoundingSphere();
    this.group.add(pathInst);

    const postW = this._cabinLocalToWorld(1.55, 0, stairEndZ + 4.9);
    const postY = this.terrain.getHeight(postW.x, postW.z);
    const postGroup = new THREE.Group();
    postGroup.position.set(postW.x, postY, postW.z);
    postGroup.rotation.y = c.yaw;
    const postWood = new THREE.MeshStandardMaterial({ color: 0x5c3820, roughness: 0.9, flatShading: true });
    const postWoodParts = [];
    pushPart(postWoodParts, new THREE.BoxGeometry(0.14, 2.35, 0.14), 0xffffff, 0, 1.12, 0);
    pushPart(postWoodParts, new THREE.BoxGeometry(0.68, 0.1, 0.1), 0xffffff, -0.28, 2.18, 0);
    const postWoodGeo = mergeColoredGeometries(postWoodParts);
    postWoodGeo.deleteAttribute('color');
    const postWoodMesh = new THREE.Mesh(postWoodGeo, postWood);
    postWoodMesh.castShadow = true;
    const postBulb = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.22, 6), glowMat);
    postBulb.position.set(-0.56, 1.98, 0);
    const postCap = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.12, 6), ironMat);
    postCap.position.set(-0.56, 2.12, 0);
    const postLight = new THREE.PointLight(0xffa43c, 10, 12, 2);
    postLight.position.set(-0.56, 1.95, 0);
    postGroup.add(postWoodMesh, postBulb, postCap, postLight);
    this.group.add(postGroup);
    this._cabinLights.push({ light: postLight, day: 1.0, night: 14, phase: 3.1 });
    this._postColliders.push({ x: postW.x, z: postW.z, r: 0.25 });

    // Batched chimney smoke: 12 PBR meshes/materials -> 1 InstancedMesh + 1 lightweight ShaderMaterial
    const smokeCount = 12;
    const puffGeo = new THREE.IcosahedronGeometry(0.32, 1);
    this._smokeOpacities = new Float32Array(smokeCount);
    puffGeo.setAttribute('aOpacity', new THREE.InstancedBufferAttribute(this._smokeOpacities, 1));
    this._smokeMat4 = new THREE.Matrix4();
    this._smokePos = new THREE.Vector3();
    this._smokeQuat = new THREE.Quaternion();
    this._smokeScale = new THREE.Vector3();
    this._smokeEuler = new THREE.Euler();
    const smokeVert = [
      'attribute float aOpacity;',
      'varying float vOpacity;',
      'varying vec3 vNormalW;',
      '#include <fog_pars_vertex>',
      'void main() {',
      '  vOpacity = aOpacity;',
      '  vec4 mvPosition = vec4(position, 1.0);',
      '  #ifdef USE_INSTANCING',
      '    mvPosition = instanceMatrix * mvPosition;',
      '    vNormalW = normalize(mat3(modelMatrix) * (instanceMatrix * vec4(normal, 0.0)).xyz);',
      '  #else',
      '    vNormalW = normalize(mat3(modelMatrix) * normal);',
      '  #endif',
      '  mvPosition = modelViewMatrix * mvPosition;',
      '  gl_Position = projectionMatrix * mvPosition;',
      '  #include <fog_vertex>',
      '}',
    ].join('\n');
    const smokeFrag = [
      'uniform vec3 uColor;',
      'uniform float uBright;',
      'varying float vOpacity;',
      'varying vec3 vNormalW;',
      '#include <fog_pars_fragment>',
      'void main() {',
      '  float hemi = 0.62 + 0.38 * clamp(vNormalW.y * 0.5 + 0.5, 0.0, 1.0);',
      '  gl_FragColor = vec4(uColor * hemi * uBright, vOpacity);',
      '  #include <fog_fragment>',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n');
    this._smokeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uColor: { value: new THREE.Color(0xe6ebef) },
          uBright: { value: 1.0 },
        },
      ]),
      vertexShader: smokeVert,
      fragmentShader: smokeFrag,
    });
    const smokeInst = new THREE.InstancedMesh(puffGeo, this._smokeMat, smokeCount);
    smokeInst.position.copy(this._smokeOrigin);
    smokeInst.boundingSphere = new THREE.Sphere(new THREE.Vector3(1.5, 3.8, 0.8), 9.0);
    this.group.add(smokeInst);
    this._smokeInst = smokeInst;

    for (let i = 0; i < smokeCount; i++) {
      const life = 4.6 + rng() * 1.4;
      this._smokePuffs.push({
        age: (i / smokeCount) * life,
        life,
        speedY: 0.85 + rng() * 0.35,
        driftX: 0.26 + rng() * 0.18,
        driftZ: 0.14 + rng() * 0.14,
        phase: rng() * Math.PI * 2,
      });
    }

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
    this._cabinRoof = {
      peakY,
      slope: roofRise / roofRun,
      halfSpan: roofHalfSpan + 0.08,
      halfDepth: roofDepth * 0.5 + 0.08,
      mainHalfT: 0.16,
      awStartZ,
      awEndZ,
      awStartY,
      awSlope: (awStartY - awEndY) / (awEndZ - awStartZ),
      awHalfW: 3.12,
      awBotT: 0.22,
      awTopT: 0.14,
    };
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

    if (this._smokeInst) {
      for (let i = 0; i < this._smokePuffs.length; i++) {
        const p = this._smokePuffs[i];
        p.age = (p.age + dt) % p.life;
        const t = p.age / p.life;
        const curl = Math.sin(elapsed * 0.9 + p.phase + t * 3.0) * (0.18 + t * 0.45);
        this._smokePos.set(
          t * p.driftX * p.life + curl,
          t * p.speedY * p.life,
          t * p.driftZ * p.life + curl * 0.5
        );
        const s = 0.55 + t * 2.5;
        this._smokeScale.setScalar(s);
        this._smokeEuler.set(elapsed * 0.2, elapsed * 0.35 + p.phase, 0);
        this._smokeQuat.setFromEuler(this._smokeEuler);
        this._smokeMat4.compose(this._smokePos, this._smokeQuat, this._smokeScale);
        this._smokeInst.setMatrixAt(i, this._smokeMat4);
        const fadeIn = Math.min(1, t * 5.5);
        const fadeOut = Math.pow(Math.max(0, 1 - t), 1.35);
        this._smokeOpacities[i] = 0.56 * fadeIn * fadeOut;
      }
      this._smokeInst.instanceMatrix.needsUpdate = true;
      this._smokeInst.geometry.attributes.aOpacity.needsUpdate = true;
      this._smokeMat.uniforms.uBright.value = 1.0 - nightFactor * 0.62;
    }
  }

  _positionRockProxy(rock) {
    this._rockProxy.geometry = this._rockVariants[rock.variantIdx];
    this._rockProxy.position.copy(rock.pos);
    this._rockProxy.rotation.copy(rock.rot);
    this._rockProxy.scale.copy(rock.scale);
    this._rockProxy.updateMatrixWorld(true);
    return this._rockProxy;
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

      const proxy = this._positionRockProxy(rock);
      const maxReachY = footY + stepHeight;
      this._raycaster.near = 0;
      this._raycaster.far = Math.max(stepHeight + 0.5, maxReachY - terrainHeight + 0.25);

      for (const [ox, oz, isCenter] of sampleOffsets) {
        this._tempOrigin.set(x + ox, maxReachY, z + oz);
        this._raycaster.set(this._tempOrigin, DOWN);
        const hits = this._raycaster.intersectObject(proxy, false);
        if (hits.length === 0) continue;

        const hit = hits[0];
        if (!hit.face) continue;

        this._tempNormal.copy(hit.face.normal).transformDirection(proxy.matrixWorld).normalize();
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

      const proxy = this._positionRockProxy(rock);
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

        const hits = this._raycaster.intersectObject(proxy, false);
        if (hits.length === 0 || !hits[0].face) continue;

        this._tempNormal.copy(hits[0].face.normal).transformDirection(proxy.matrixWorld).normalize();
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

  isOnRockSurface(x, y, z) {
    for (const rock of this.rocks) {
      const dist = Math.hypot(x - rock.x, z - rock.z);
      if (dist > rock.approxRadius + 0.35) continue;
      if (rock.topY >= y - 0.35 && rock.pos.y - 1.5 <= y) return true;
    }
    return false;
  }

  _intersectRayAABB(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ) {
    let tmin = 0;
    let tmax = 1;

    if (Math.abs(dx) < 1e-8) {
      if (ox < minX || ox > maxX) return -1;
    } else {
      const inv = 1 / dx;
      let t1 = (minX - ox) * inv;
      let t2 = (maxX - ox) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return -1;
    }

    if (Math.abs(dy) < 1e-8) {
      if (oy < minY || oy > maxY) return -1;
    } else {
      const inv = 1 / dy;
      let t1 = (minY - oy) * inv;
      let t2 = (maxY - oy) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return -1;
    }

    if (Math.abs(dz) < 1e-8) {
      if (oz < minZ || oz > maxZ) return -1;
    } else {
      const inv = 1 / dz;
      let t1 = (minZ - oz) * inv;
      let t2 = (maxZ - oz) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return -1;
    }

    return tmin >= 0 && tmin <= 1 ? tmin : -1;
  }

  _intersectRaySlopedSlab(ox, oy, oz, dx, dy, dz, minX, maxX, minZ, maxZ, yAtZero, slopeX, slopeZ, botT, topT) {
    let tmin = 0;
    let tmax = 1;

    if (Math.abs(dx) < 1e-8) {
      if (ox < minX || ox > maxX) return -1;
    } else {
      const inv = 1 / dx;
      let t1 = (minX - ox) * inv;
      let t2 = (maxX - ox) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return -1;
    }

    if (Math.abs(dz) < 1e-8) {
      if (oz < minZ || oz > maxZ) return -1;
    } else {
      const inv = 1 / dz;
      let t1 = (minZ - oz) * inv;
      let t2 = (maxZ - oz) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return -1;
    }

    const f0 = oy - (yAtZero + slopeX * ox + slopeZ * oz);
    const df = dy - (slopeX * dx + slopeZ * dz);
    if (Math.abs(df) < 1e-8) {
      if (f0 < -botT || f0 > topT) return -1;
    } else {
      const inv = 1 / df;
      let t1 = (-botT - f0) * inv;
      let t2 = (topT - f0) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return -1;
    }

    return tmin >= 0 && tmin <= 1 ? tmin : -1;
  }

  clipCameraRay(origin, target, padding = 0.32) {
    const segX = target.x - origin.x;
    const segY = target.y - origin.y;
    const segZ = target.z - origin.z;
    const totalLen = Math.hypot(segX, segY, segZ);
    if (totalLen < 0.05) return totalLen;

    let bestDist = totalLen;

    // 1. Cabana (paredes, chaminé, beirais do telhado e toldo da varanda em espaço local)
    if (this.cabinSpot && this._cabinColliders.length > 0) {
      const c = this.cabinSpot;
      const oLoc = this._worldToCabinLocal(origin.x, origin.z);
      const tLoc = this._worldToCabinLocal(target.x, target.z);
      const ox = oLoc.lx;
      const oy = origin.y - c.floorY;
      const oz = oLoc.lz;
      const dx = tLoc.lx - ox;
      const dy = target.y - origin.y;
      const dz = tLoc.lz - oz;

      for (const box of this._cabinColliders) {
        if (box.maxY < 1.35) continue;
        const tPad = this._intersectRayAABB(
          ox, oy, oz, dx, dy, dz,
          box.minX - padding, -0.5, box.minZ - padding,
          box.maxX + padding, box.maxY + padding * 0.6, box.maxZ + padding
        );
        if (tPad > 0.001) {
          const hitD = tPad * totalLen - 0.1;
          if (hitD < bestDist) bestDist = hitD;
        } else {
          const tTight = this._intersectRayAABB(
            ox, oy, oz, dx, dy, dz,
            box.minX - 0.04, -0.5, box.minZ - 0.04,
            box.maxX + 0.04, box.maxY + 0.04, box.maxZ + 0.04
          );
          if (tTight >= 0) {
            const hitD = tTight * totalLen - padding * 0.75;
            if (hitD < bestDist) bestDist = hitD;
          }
        }
      }

      const roof = this._cabinRoof;
      if (roof) {
        const padXZ = padding;
        const padY = padding * 0.52;
        const slabs = [
          [0, roof.halfSpan, -roof.halfDepth, roof.halfDepth, roof.peakY, -roof.slope, 0, roof.mainHalfT, roof.mainHalfT],
          [-roof.halfSpan, 0, -roof.halfDepth, roof.halfDepth, roof.peakY, roof.slope, 0, roof.mainHalfT, roof.mainHalfT],
          [-roof.awHalfW, roof.awHalfW, roof.awStartZ, roof.awEndZ, roof.awStartY + roof.awSlope * roof.awStartZ, 0, -roof.awSlope, roof.awBotT, roof.awTopT],
        ];
        for (const [minX, maxX, minZ, maxZ, y0, sx, sz, botT, topT] of slabs) {
          const tPad = this._intersectRaySlopedSlab(
            ox, oy, oz, dx, dy, dz,
            minX - padXZ, maxX + padXZ, minZ - padXZ, maxZ + padXZ,
            y0, sx, sz, botT + padY, topT + padY
          );
          if (tPad > 0.001) {
            const hitD = tPad * totalLen - 0.08;
            if (hitD < bestDist) bestDist = hitD;
          } else {
            const tTight = this._intersectRaySlopedSlab(
              ox, oy, oz, dx, dy, dz,
              minX - 0.03, maxX + 0.03, minZ - 0.03, maxZ + 0.03,
              y0, sx, sz, botT, topT
            );
            if (tTight >= 0) {
              const hitD = tTight * totalLen - padding * 0.65;
              if (hitD < bestDist) bestDist = hitD;
            }
          }
        }
      }
    }

    // 2. Troncos de árvores
    const segLenSq = segX * segX + segZ * segZ;
    const segXZLen = Math.sqrt(segLenSq);
    for (const tree of this.trees) {
      if (origin.y > tree.topY && target.y > tree.topY) continue;
      if (segLenSq < 1e-6) continue;
      const rawT = ((tree.x - origin.x) * segX + (tree.z - origin.z) * segZ) / segLenSq;
      if (rawT <= 0.08) continue;
      const projT = Math.min(1, rawT);
      const px = origin.x + segX * projT;
      const pz = origin.z + segZ * projT;
      const py = origin.y + segY * projT;
      if (py > tree.topY) continue;
      const r = tree.trunkRadius + 0.18;
      const dSq = (px - tree.x) ** 2 + (pz - tree.z) ** 2;
      if (dSq < r * r) {
        const hitT = Math.max(0.05, projT - Math.sqrt(Math.max(0, r * r - dSq)) / segXZLen);
        const hitD = hitT * totalLen - 0.12;
        if (hitD < bestDist) bestDist = hitD;
      }
    }

    // 3. Rochas grandes (proxy exato apenas quando o segmento passa perto)
    this._tempDir.set(segX / totalLen, segY / totalLen, segZ / totalLen);
    this._tempOrigin.copy(origin);
    this._raycaster.near = 0.08;
    this._raycaster.far = bestDist + padding;
    this._raycaster.set(this._tempOrigin, this._tempDir);

    for (const rock of this.rocks) {
      if (rock.approxRadius < 0.75) continue;
      if (origin.y > rock.topY + padding && target.y > rock.topY + padding) continue;
      if (segLenSq < 1e-6) continue;
      const rawT = ((rock.x - origin.x) * segX + (rock.z - origin.z) * segZ) / segLenSq;
      const projT = Math.max(0, Math.min(1, rawT));
      const cx = origin.x + segX * projT;
      const cz = origin.z + segZ * projT;
      const boundR = rock.approxRadius + padding + 0.35;
      if ((cx - rock.x) ** 2 + (cz - rock.z) ** 2 > boundR * boundR) continue;

      const proxy = this._positionRockProxy(rock);
      const hits = this._raycaster.intersectObject(proxy, false);
      if (hits.length > 0 && hits[0].distance < bestDist + padding) {
        const hitD = hits[0].distance - padding * 0.7;
        if (hitD < bestDist) {
          bestDist = hitD;
          this._raycaster.far = Math.max(0.1, bestDist + padding);
        }
      }
    }

    return Math.max(0, bestDist);
  }
}