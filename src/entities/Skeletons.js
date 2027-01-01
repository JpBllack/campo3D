import * as THREE from 'three';

const MAX = 5, HP = 50, SPEED = 2.1, REACH = 1.7, DMG = 12;

export class Skeletons {
  constructor(scene, terrain, player) {
    Object.assign(this, { scene, terrain, player, list: [], spawnTimer: 2, sinceHit: 99, deadTimer: 0 });
    this.bone = new THREE.MeshStandardMaterial({ color: 0xd9d4c0, roughness: 0.8, emissive: 0x222018 });
    this.eye = new THREE.MeshBasicMaterial({ color: 0xff3020 });
    this.blade = new THREE.MeshStandardMaterial({ color: 0x77716a, metalness: 0.7, roughness: 0.5 });
    this._hud();
  }

  _box(parent, w, h, d, x, y, z, mat = this.bone) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  clear() {
    this.list.forEach((s) => this.scene.remove(s.g));
    this.list = [];
  }

  spawnBoss(at) {
    this._spawn(at);
    const s = this.list[this.list.length - 1];
    s.g.scale.setScalar(2.4);
    Object.assign(s, { boss: true, hp: 600 });
  }

  _spawn(center) {
    const g = new THREE.Group(), p = center || this.player.position;
    this._box(g, 0.32, 0.3, 0.3, 0, 1.62, 0);
    for (const s of [-0.07, 0.07]) this._box(g, 0.06, 0.05, 0.02, s, 1.64, 0.155, this.eye);
    this._box(g, 0.07, 0.62, 0.07, 0, 1.15, -0.03);
    for (let i = 0; i < 4; i++) this._box(g, 0.38 - i * 0.03, 0.045, 0.2, 0, 1.38 - i * 0.11, 0);
    this._box(g, 0.28, 0.12, 0.14, 0, 0.86, 0);
    const limb = (x, y, len) => {
      const j = new THREE.Group();
      j.position.set(x, y, 0);
      this._box(j, 0.08, len, 0.08, 0, -len / 2, 0);
      g.add(j);
      return j;
    };
    const legs = [limb(-0.11, 0.86, 0.86), limb(0.11, 0.86, 0.86)];
    const arms = [limb(-0.25, 1.4, 0.65), limb(0.25, 1.4, 0.65)];
    this._box(arms[0], 0.05, 0.05, 0.85, 0, -0.64, 0.4, this.blade);
    const a = Math.random() * Math.PI * 2, r = 13 + Math.random() * 8;
    g.position.set(p.x + Math.cos(a) * r, 0, p.z + Math.sin(a) * r);
    this.scene.add(g);
    this.list.push({ g, legs, arms, hp: HP, t: 0, attack: 0, cool: 1, rise: 0, dying: 0, stun: 0 });
  }

  hit(h) {
    let any = false;
    const minDot = Math.cos((h.arcDeg * Math.PI) / 360);
    for (const s of this.list) {
      const dx = s.g.position.x - h.origin.x, dz = s.g.position.z - h.origin.z;
      const d = Math.hypot(dx, dz) || 1;
      if (s.dying || d > h.range + (s.boss ? 1.2 : 0) || (dx * h.forwardX + dz * h.forwardZ) / d < minDot) continue;
      s.hp -= h.damage;
      if (!s.boss) { s.stun = 0.35; s.attack = 0; }
      if (!s.boss) {
        s.g.position.x += (dx / d) * 0.5;
        s.g.position.z += (dz / d) * 0.5;
      }
      if (s.hp <= 0) s.dying = 0.001;
      any = true;
    }
    return any;
  }

  update(dt, night, audio) {
    const pl = this.player, p = pl.position;
    this.sinceHit += dt;

    if (pl.hp <= 0) {
      this.deadTimer += dt;
      this.msg.textContent = 'Você caiu...';
      if (this.deadTimer > 2.5) {
        this.deadTimer = 0;
        this.msg.textContent = '';
        pl.hp = 100;
        p.set(0, this.terrain.getHeight(0, 0), 0);
        pl.velocity.set(0, 0, 0);
        this.clear();
        this.spawnTimer = 5;
      }
    } else {
      if (this.sinceHit > 6) pl.hp = Math.min(100, pl.hp + 4 * dt);
      this.spawnTimer -= dt;
      if (this.wave && this.spawnTimer <= 0 && this.list.length < this.wave.max) {
        this._spawn(this.altar.altar.position);
        this.spawnTimer = this.wave.every;
      }
    }

    for (const s of this.list) {
      const g = s.g;
      const ground = this.terrain.getHeight(g.position.x, g.position.z);
      if (s.dying) {
        s.dying += dt;
        g.rotation.x = -Math.min(1.5, s.dying * 3);
        g.position.y = ground - Math.max(0, s.dying - 0.8);
        continue;
      }
      s.rise = Math.min(1, s.rise + dt / 1.2);
      g.position.y = ground - (1 - s.rise) * 1.7;
      s.cool -= dt;
      s.stun = Math.max(0, s.stun - dt);
      // longe do jogador, o esqueleto vai apagar a chama
      const toAltar = !s.boss && this.wave && Math.hypot(p.x - g.position.x, p.z - g.position.z) > 5;
      const target = toAltar ? this.altar.altar.position : p;
      const dx = target.x - g.position.x, dz = target.z - g.position.z, d = Math.hypot(dx, dz) || 1;
      const reach = s.boss ? 3.4 : REACH;
      const windup = s.boss ? 1.3 : 0.65;
      if (s.rise < 1 || s.stun || pl.hp <= 0) continue;
      g.rotation.y = Math.atan2(dx, dz);
      let swing = 0, arm = -0.5;
      if (s.attack > 0) {
        const before = s.attack;
        s.attack += dt;
        arm = s.attack < windup ? -2.7 * (s.attack / windup) : -0.4;
        if (before < windup && s.attack >= windup && d < reach + 0.2) {
          if (toAltar) this.altar.flame = Math.max(0, this.altar.flame - 4);
          const res = toAltar ? 'dodge' : pl.takeDamage(s.boss ? 30 : DMG, g.position);
          if (res === 'hit') { this.sinceHit = 0; this.flash.style.opacity = '0.45'; }
          if (res !== 'dodge') audio?.woodHit?.(res === 'block' ? 1.5 : 0.8);
        }
        if (s.attack > windup + 0.35) { s.attack = 0; s.cool = 1.1; }
      } else if (d > reach - 0.3) {
        let mx = dx / d, mz = dz / d;
        for (const o of this.list) {
          const ox = g.position.x - o.g.position.x, oz = g.position.z - o.g.position.z, od = Math.hypot(ox, oz);
          if (o !== s && od > 0 && od < 0.9) { mx += ox / od; mz += oz / od; }
        }
        g.position.x += mx * SPEED * dt;
        g.position.z += mz * SPEED * dt;
        s.t += dt * 6;
        swing = Math.sin(s.t) * 0.6;
      } else if (s.cool <= 0) s.attack = 0.001;
      s.legs[0].rotation.x = swing;
      s.legs[1].rotation.x = -swing;
      s.arms[0].rotation.x = arm;
      s.arms[1].rotation.x = swing - 0.2;
    }

    this.list = this.list.filter((s) => {
      if (s.dying < 2) return true;
      this.scene.remove(s.g);
      return false;
    });
    this.bar.style.width = `${Math.max(0, pl.hp)}%`;
    this.flash.style.opacity = String(Math.max(0, Number(this.flash.style.opacity) - dt * 1.6));
  }

  _hud() {
    const el = (css, parent = document.body) => {
      const e = document.createElement('div');
      e.style.cssText = css;
      parent.appendChild(e);
      return e;
    };
    const frame = el('position:fixed;left:20px;bottom:90px;width:220px;height:14px;background:#0009;border:2px solid #fff8;border-radius:8px;overflow:hidden;z-index:5;pointer-events:none');
    this.bar = el('height:100%;width:100%;background:#d93a3a', frame);
    el('position:fixed;left:22px;bottom:112px;color:#fff;font:12px sans-serif;text-shadow:0 1px 3px #000;z-index:5;pointer-events:none').textContent = 'Vida · botão direito ou R: defender';
    this.flash = el('position:fixed;inset:0;background:#b00;opacity:0;pointer-events:none;z-index:4');
    this.msg = el('position:fixed;top:40%;width:100%;text-align:center;color:#fff;font:bold 40px serif;text-shadow:0 2px 8px #000;pointer-events:none;z-index:6');
  }
}
