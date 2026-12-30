import * as THREE from 'three';
import { createSeededRandom, clamp } from '../core/noise.js';

export class WorldObjectives {
  constructor(scene, terrain, props, settings) {
    this.scene = scene;
    this.terrain = terrain;
    this.props = props;
    this.settings = settings;
    this.seed = settings.seed;

    this.group = new THREE.Group();
    this.group.name = 'world-objectives';
    this.scene.add(this.group);

    this.pois = [];
    this.warmth = 100;
    this.litCount = 0;
    this._toastTimer = 0;
    this._hudAccum = 1;
    this._freezeWarn = 0;
    this._tmpNormal = new THREE.Vector3();

    this.cabinX = Number.isFinite(this.props?.cabinSpot?.x) ? this.props.cabinSpot.x : 34;
    this.cabinZ = Number.isFinite(this.props?.cabinSpot?.z) ? this.props.cabinSpot.z : -34;

    this._generatePOIs();
    this._buildTrails();
    this._buildHud();
  }

  _findSpot(rng, baseAngle, minR, maxR) {
    const limit = (this.terrain.getHalfLimit ? this.terrain.getHalfLimit() : 200) - 12;

    for (let i = 0; i < 28; i++) {
      const a = baseAngle + (rng() - 0.5) * 0.78;
      const r = minR + rng() * (maxR - minR);
      const x = clamp(Math.cos(a) * r, -limit, limit);
      const z = clamp(Math.sin(a) * r, -limit, limit);

      if (Math.hypot(x - this.cabinX, z - this.cabinZ) < 16) continue;
      if (this.pois.some((p) => Math.hypot(x - p.pos.x, z - p.pos.z) < 24)) continue;

      const y = this.terrain.getHeight(x, z);
      if (y < 0.2) continue;

      this.terrain.getNormal(x, z, this._tmpNormal);
      if (this._tmpNormal.y < 0.78) continue;

      return new THREE.Vector3(x, y, z);
    }

    const r = (minR + maxR) * 0.5;
    const pos = new THREE.Vector3(
      clamp(Math.cos(baseAngle) * r, -limit, limit),
      0,
      clamp(Math.sin(baseAngle) * r, -limit, limit)
    );
    if (this.props?.resolveCollisions) this.props.resolveCollisions(pos, 2.2, 0);
    pos.y = this.terrain.getHeight(pos.x, pos.z);
    return pos;
  }

  _buildStructure(root, tpl, rng, pos, mats) {
    const ly = (ox, oz) => this.terrain.getHeight(pos.x + ox, pos.z + oz) - pos.y;
    const addBox = (w, h, d, mat, x, y, z, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.rotation.set(0, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      root.add(m);
      return m;
    };

    if (tpl.type === 'camp') {
      const tent = new THREE.Mesh(new THREE.ConeGeometry(1.5, 1.9, 4), mats.cloth);
      tent.position.set(3.2, ly(3.2, -1.6) + 0.85, -1.6);
      tent.rotation.y = Math.PI * 0.25 + rng() * 0.4;
      tent.scale.set(1.15, 1, 1.65);
      tent.castShadow = true;
      tent.receiveShadow = true;
      root.add(tent);
      addBox(0.75, 0.65, 0.75, mats.wood, -2.4, ly(-2.4, 1.8) + 0.3, 1.8, rng() * Math.PI);
      addBox(0.75, 0.65, 0.75, mats.wood, -3.3, ly(-3.3, 2.3) + 0.3, 2.3, rng() * Math.PI);
    } else if (tpl.type === 'ruins') {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + (rng() - 0.5) * 0.28;
        const rad = 3.9 + rng() * 0.7;
        const ox = Math.cos(a) * rad;
        const oz = Math.sin(a) * rad;
        const h = 1.6 + rng() * 2.5;
        const w = 0.56 + rng() * 0.34;
        const d = 0.52 + rng() * 0.28;
        const tilt = i === 2 ? 0.26 : i === 4 ? -0.19 : (rng() - 0.5) * 0.14;
        addBox(w, h, d, i % 2 === 0 ? mats.stone : mats.dark, ox, ly(ox, oz) + h * 0.42, oz, a + (rng() - 0.5) * 0.4, tilt);
      }
      // Pedras quebradas caídas no chão da ruína
      addBox(0.62, 0.48, 1.55, mats.stone, 1.9, ly(1.9, 2.7) + 0.22, 2.7, 0.7, 0.08);
      addBox(0.54, 0.42, 1.25, mats.dark, -2.4, ly(-2.4, 2.1) + 0.2, 2.1, -0.5, -0.06);
    } else if (tpl.type === 'lookout') {
      const ox = 3.0;
      const oz = 2.0;
      const by = ly(ox, oz);
      const deck = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.65, 0.35, 6), mats.wood);
      deck.position.set(ox, by + 0.16, oz);
      deck.castShadow = true;
      deck.receiveShadow = true;
      root.add(deck);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 4.8, 6), mats.wood);
      pole.position.set(ox, by + 2.4, oz);
      pole.castShadow = true;
      root.add(pole);

      const fm = mats.banner.clone();
      fm.color.setHex(tpl.color);
      addBox(1.25, 0.68, 0.06, fm, ox + 0.65, by + 4.35, oz);
    } else if (tpl.type === 'monolith') {
      const ox = -2.8;
      const oz = -2.2;
      const by = ly(ox, oz);
      const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.72, 4.6, 4), mats.dark);
      ob.position.set(ox, by + 2.1, oz);
      ob.rotation.y = Math.PI * 0.25;
      ob.castShadow = true;
      ob.receiveShadow = true;
      root.add(ob);
    } else {
      addBox(0.7, 3.3, 0.7, mats.dark, -2.2, ly(-2.2, -2.8) + 1.55, -2.8);
      addBox(0.7, 3.3, 0.7, mats.dark, 2.2, ly(2.2, -2.8) + 1.55, -2.8);
      addBox(5.4, 0.65, 0.85, mats.stone, 0, ly(0, -2.8) + 3.25, -2.8);
    }
  }

  _generatePOIs() {
    const rng = createSeededRandom(this.seed + 505);
    const list = [
      { name: 'Acampamento do Norte', type: 'camp', color: 0xf97316, minR: 46, maxR: 82, a: -Math.PI * 0.5 },
      { name: 'Círculo de Ruínas', type: 'ruins', color: 0x38bdf8, minR: 50, maxR: 88, a: 0 },
      { name: 'Mirante do Sul', type: 'lookout', color: 0xeab308, minR: 48, maxR: 84, a: Math.PI * 0.5 },
      { name: 'Marco do Oeste', type: 'monolith', color: 0x4ade80, minR: 46, maxR: 84, a: Math.PI },
      { name: 'Altar da Encosta', type: 'altar', color: 0xc084fc, minR: 64, maxR: 108, a: Math.PI * 0.25 },
    ];

    const mats = {
      stone: new THREE.MeshStandardMaterial({ color: 0x737b84, roughness: 0.92, flatShading: true }),
      dark: new THREE.MeshStandardMaterial({ color: 0x4f5660, roughness: 0.9, flatShading: true }),
      wood: new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.9 }),
      cloth: new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.85, flatShading: true }),
      banner: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide }),
    };

    const rockGeo = new THREE.DodecahedronGeometry(0.45, 0);
    const logGeo = new THREE.CylinderGeometry(0.08, 0.1, 1.2, 6);
    logGeo.rotateZ(Math.PI / 2);
    const beamGeo = new THREE.CylinderGeometry(0.28, 0.68, 32, 12, 1, true);
    beamGeo.translate(0, 16, 0);
    const flameGeo = new THREE.ConeGeometry(0.44, 1.35, 7);
    const coreGeo = new THREE.ConeGeometry(0.24, 0.85, 6);

    list.forEach((tpl, id) => {
      const pos = this._findSpot(rng, tpl.a, tpl.minR, tpl.maxR);
      const root = new THREE.Group();
      root.position.copy(pos);

      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const s = new THREE.Mesh(rockGeo, mats.stone);
        s.position.set(Math.cos(ang) * 1.18, 0.12, Math.sin(ang) * 1.18);
        s.scale.set(0.9 + rng() * 0.35, 0.55 + rng() * 0.25, 0.9 + rng() * 0.35);
        s.castShadow = true;
        s.receiveShadow = true;
        root.add(s);
      }

      for (let i = 0; i < 2; i++) {
        const l = new THREE.Mesh(logGeo, mats.wood);
        l.position.y = 0.2;
        l.rotation.y = (i * Math.PI) / 2 + 0.3;
        l.castShadow = true;
        root.add(l);
      }

      this._buildStructure(root, tpl, rng, pos, mats);

      const flame = new THREE.Group();
      const f1 = new THREE.Mesh(
        flameGeo,
        new THREE.MeshBasicMaterial({ color: 0xff8811, transparent: true, opacity: 0.9 })
      );
      f1.position.y = 0.82;
      const f2 = new THREE.Mesh(
        coreGeo,
        new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.95 })
      );
      f2.position.y = 0.65;
      flame.add(f1, f2);
      flame.visible = false;
      root.add(flame);

      const light = new THREE.PointLight(0xff922b, 0, 26, 1.45);
      light.position.y = 2.1;
      root.add(light);

      const beam = new THREE.Mesh(
        beamGeo,
        new THREE.MeshBasicMaterial({
          color: tpl.color,
          transparent: true,
          opacity: 0.14,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      root.add(beam);

      // Fumaça que sobe quando o sinalizador é aceso (substitui o feixe gigante)
      const smokeGroup = new THREE.Group();
      const smokeMat = new THREE.MeshBasicMaterial({
        color: 0xd8dee6,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      });
      const smokePuffs = [];
      for (let s = 0; s < 5; s++) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.45 + s * 0.16, 7, 6), smokeMat);
        puff.position.set(0, 1.4 + s * 1.15, 0);
        smokeGroup.add(puff);
        smokePuffs.push(puff);
      }
      smokeGroup.visible = false;
      root.add(smokeGroup);

      this.props?.clearArea?.(pos.x, pos.z, 7.2);
      this.group.add(root);
      this.pois.push({
        id,
        name: tpl.name,
        pos,
        flame,
        light,
        beam,
        smokeGroup,
        smokePuffs,
        lit: false,
        charge: 0,
        baseColor: tpl.color,
      });
    });
  }

  _buildTrails() {
    const geo = new THREE.CylinderGeometry(0.28, 0.38, 0.08, 6);
    const mat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.95, flatShading: true });
    const rng = createSeededRandom(this.seed + 888);
    const origin = new THREE.Vector3(0, 0, -2);

    const place = (from, to) => {
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 4) return;
      const count = Math.max(8, Math.floor(dist / 3.0));
      const nx = -dz / dist;
      const nz = dx / dist;
      const amp = (rng() - 0.5) * Math.min(12, dist * 0.16);

      for (let i = 1; i < count; i++) {
        const t = i / count;
        const bend = Math.sin(t * Math.PI) * amp;
        const x = THREE.MathUtils.lerp(from.x, to.x, t) + nx * bend + (rng() - 0.5) * 0.85;
        const z = THREE.MathUtils.lerp(from.z, to.z, t) + nz * bend + (rng() - 0.5) * 0.85;
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, this.terrain.getHeight(x, z) + 0.03, z);
        m.rotation.y = rng() * Math.PI * 2;
        m.scale.set(0.75 + rng() * 0.65, 1, 0.75 + rng() * 0.65);
        this.props?.clearArea?.(x, z, 2.0);
        m.receiveShadow = true;
        this.group.add(m);
      }
    };

    place(origin, new THREE.Vector3(this.cabinX, 0, this.cabinZ));
    this.pois.forEach((p) => place(origin, p.pos));
  }

  _dir(dx, dz) {
    const a = Math.atan2(dx, -dz) * (180 / Math.PI);
    const dirs = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
    return dirs[Math.round((((a % 360) + 360) % 360) / 45) % 8];
  }

  _buildHud() {
    this._coldEl = document.createElement('div');
    Object.assign(this._coldEl.style, {
      position: 'fixed',
      inset: '0',
      pointerEvents: 'none',
      opacity: '0',
      zIndex: '12',
      background: 'radial-gradient(circle, rgba(125,211,252,0) 56%, rgba(56,189,248,0.42) 100%)',
      transition: 'opacity 0.25s ease',
    });
    document.body.appendChild(this._coldEl);

    const hud = document.createElement('div');
    Object.assign(hud.style, {
      position: 'fixed',
      top: '14px',
      right: '64px',
      padding: '10px 13px',
      borderRadius: '11px',
      background: 'rgba(13,21,18,0.82)',
      color: '#f1f5f9',
      fontFamily: 'sans-serif',
      fontSize: '12px',
      lineHeight: '1.4',
      border: '1px solid rgba(148,163,184,0.35)',
      backdropFilter: 'blur(5px)',
      userSelect: 'none',
      zIndex: '25',
      minWidth: '205px',
    });

    const row = document.createElement('div');
    Object.assign(row.style, {
      display: 'flex',
      justifyContent: 'space-between',
      gap: '12px',
      fontWeight: '700',
    });
    const seedEl = document.createElement('span');
    seedEl.textContent = 'Seed: ' + this.seed;
    this._countEl = document.createElement('span');
    this._countEl.style.color = '#fde047';
    row.append(seedEl, this._countEl);

    this._statusEl = document.createElement('div');
    Object.assign(this._statusEl.style, { marginTop: '4px', fontSize: '11px', fontWeight: '600' });

    this._biomeEl = document.createElement('div');
    Object.assign(this._biomeEl.style, { marginTop: '2px', fontSize: '11px', color: '#94a3b8' });

    const bg = document.createElement('div');
    Object.assign(bg.style, {
      marginTop: '4px',
      width: '100%',
      height: '6px',
      borderRadius: '999px',
      background: 'rgba(148,163,184,0.25)',
      overflow: 'hidden',
    });
    this._barEl = document.createElement('div');
    Object.assign(this._barEl.style, {
      height: '100%',
      width: '100%',
      borderRadius: '999px',
      background: '#4ade80',
    });
    bg.appendChild(this._barEl);

    this._targetEl = document.createElement('div');
    Object.assign(this._targetEl.style, { marginTop: '5px', fontSize: '11px', color: '#cbd5e1' });

    hud.append(row, this._statusEl, this._biomeEl, bg, this._targetEl);
    document.body.appendChild(hud);

    this._toastEl = document.createElement('div');
    Object.assign(this._toastEl.style, {
      position: 'fixed',
      top: '68px',
      left: '50%',
      transform: 'translateX(-50%)',
      padding: '9px 18px',
      borderRadius: '10px',
      background: 'rgba(15,23,20,0.92)',
      color: '#fde68a',
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontWeight: '700',
      border: '1px solid rgba(251,191,36,0.65)',
      pointerEvents: 'none',
      opacity: '0',
      transition: 'opacity 0.25s ease',
      zIndex: '35',
    });
    document.body.appendChild(this._toastEl);
  }

  _toast(msg, color = '#fde68a') {
    this._toastEl.textContent = msg;
    this._toastEl.style.color = color;
    this._toastEl.style.borderColor = color;
    this._toastEl.style.opacity = '1';
    this._toastTimer = 3.2;
  }

  setAllPoisLit(lit) {
    let count = 0;
    for (const p of this.pois) {
      p.lit = Boolean(lit);
      p.charge = 0;
      p.flame.visible = Boolean(lit);
      if (lit) {
        p.beam.visible = false;
        if (p.smokeGroup) p.smokeGroup.visible = true;
        count++;
      } else {
        p.light.intensity = 0;
        p.beam.visible = true;
        p.beam.material.color.setHex(p.baseColor ?? 0xf97316);
        if (p.smokeGroup) p.smokeGroup.visible = false;
      }
    }
    this.litCount = count;
    this._hudAccum = 1;
    this._toast(lit ? 'Todos os POIs acesos (MODMENU).' : 'Todos os POIs apagados (MODMENU).', lit ? '#4ade80' : '#94a3b8');
  }

  setWarmth(value) {
    this.warmth = clamp(value, 0, 100);
    this._freezeWarn = 0;
    this._hudAccum = 1;
  }

  getNextUnlitPoi(playerPos) {
    let best = null;
    let bestDist = Infinity;
    for (const p of this.pois) {
      if (p.lit) continue;
      const d = Math.hypot(playerPos.x - p.pos.x, playerPos.z - p.pos.z);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  update(dt, playerPos, elapsed, timeAngle, audio) {
    if (this._toastTimer > 0) {
      this._toastTimer -= dt;
      if (this._toastTimer <= 0) this._toastEl.style.opacity = '0';
    }

    const isNight = Math.sin(timeAngle) < 0.08;
    let warm = Math.hypot(playerPos.x - this.cabinX, playerPos.z - this.cabinZ) < 8.8;
    let nextPoi = null;
    let nextDist = Infinity;

    for (const p of this.pois) {
      const d = Math.hypot(playerPos.x - p.pos.x, playerPos.z - p.pos.z);
      if (p.lit) {
        const sx = 1 + Math.sin(elapsed * 9.5 + p.id) * 0.16;
        const sy = 1 + Math.cos(elapsed * 12.5 + p.id) * 0.25;
        p.flame.scale.set(sx, sy, sx);
        p.light.intensity = (isNight ? 18 : 6.5) + Math.sin(elapsed * 11 + p.id) * 2.2 + Math.sin(elapsed * 23) * 1.1;
        p.beam.visible = false;
        if (p.smokeGroup) {
          p.smokeGroup.visible = true;
          p.smokePuffs.forEach((puff, si) => {
            const cycle = (elapsed * 0.45 + si * 0.2 + p.id * 0.17) % 1;
            puff.position.y = 1.4 + cycle * 9.5;
            puff.position.x = Math.sin(elapsed * 0.8 + si + p.id) * (0.25 + cycle * 1.4);
            puff.position.z = Math.cos(elapsed * 0.6 + si * 1.3) * (0.2 + cycle * 1.1);
            const sc = 0.6 + cycle * 1.6;
            puff.scale.setScalar(sc);
          });
        }
        if (d < 8.5) warm = true;
      } else {
        p.beam.visible = true;
        if (p.smokeGroup) p.smokeGroup.visible = false;
        p.beam.material.opacity = (isNight ? 0.2 : 0.09) + Math.sin(elapsed * 2.4 + p.id) * 0.04;
        if (d < nextDist) {
          nextDist = d;
          nextPoi = p;
        }
        if (d < 3.8) {
          p.charge += dt;
          if (p.charge >= 0.45) {
            p.lit = true;
            p.flame.visible = true;
            p.beam.visible = false;
            if (p.smokeGroup) p.smokeGroup.visible = true;
            this.litCount++;
            audio?.pickup?.();
            const allLit = this.litCount === this.pois.length;
            this._toast(
              allLit
                ? 'Todos os 5 sinalizadores foram acesos!'
                : `Sinalizador aceso: ${p.name} (${this.litCount}/${this.pois.length})`,
              allLit ? '#4ade80' : '#fde68a'
            );
          }
        } else {
          p.charge = 0;
        }
      }
    }

    const biome = this.terrain.getBiome
      ? this.terrain.getBiome(playerPos.x, playerPos.z, playerPos.y)
      : { id: 'meadow', name: 'Vale Verde', tempOffset: 0 };
    const altitudeChill = Math.max(0, (playerPos.y - 20) * 0.08);
    const envRate = isNight
      ? -2.4 + biome.tempOffset - altitudeChill
      : 4.5 + biome.tempOffset * 1.4 - altitudeChill;

    this.warmth = clamp(this.warmth + dt * (warm ? 22 : envRate), 0, 100);
    if (this.warmth > 5) {
      this._freezeWarn = 0;
    } else {
      this._freezeWarn -= dt;
      if (this._freezeWarn <= 0) {
        this._toast('Você está congelando! Procure a cabana ou uma fogueira.', '#f87171');
        this._freezeWarn = 6;
      }
    }

    this._coldEl.style.opacity = clamp((45 - this.warmth) / 45, 0, 1).toFixed(2);

    this._hudAccum += dt;
    if (this._hudAccum < 0.1) return;
    this._hudAccum = 0;

    const c = this.warmth > 60 ? '#4ade80' : this.warmth > 30 ? '#facc15' : '#f87171';
    this._countEl.textContent = `🔥 ${this.litCount}/${this.pois.length}`;
    this._statusEl.textContent = `${warm ? '🔥 Aquecendo' : isNight ? '❄️ Noite Fria' : '☀️ Dia'} · Calor: ${Math.round(this.warmth)}%`;
    this._statusEl.style.color = c;
    this._biomeEl.textContent = 'Região: ' + biome.name;
    this._barEl.style.width = `${Math.round(this.warmth)}\%`; this._barEl.style.background = c; this._targetEl.textContent = nextPoi ? `Próx.: ${nextPoi.name} (${Math.round(nextDist)}m${this._dir(nextPoi.pos.x - playerPos.x, nextPoi.pos.z - playerPos.z)})`
      : 'Exploração completa!';
  }
}