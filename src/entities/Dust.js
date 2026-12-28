import * as THREE from 'three';

// Poeirinha das botas: conjunto fixo de sprites reaproveitados
export class Dust {
  constructor(scene) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 31);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const map = new THREE.CanvasTexture(c);
    this.next = 0;
    this.items = Array.from({ length: 48 }, () => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
      sprite.visible = false;
      scene.add(sprite);
      return { sprite, life: 0, vel: new THREE.Vector3() };
    });
  }

  emit(pos, stone, amount, spread) {
    for (let i = 0; i < amount; i++) {
      const p = this.items[this.next++ % this.items.length];
      p.life = 1;
      p.sprite.material.color.set(stone ? 0xc9c9c4 : 0xcdb98a);
      p.sprite.position.set(pos.x + (Math.random() - 0.5) * 0.3, pos.y + 0.08, pos.z + (Math.random() - 0.5) * 0.3);
      p.vel.set((Math.random() - 0.5) * spread, 0.25 + Math.random() * 0.5, (Math.random() - 0.5) * spread);
    }
  }

  update(dt) {
    for (const p of this.items) {
      p.life = Math.max(0, p.life - dt * 1.8);
      p.sprite.visible = p.life > 0;
      if (!p.life) continue;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.sprite.scale.setScalar(0.18 + (1 - p.life) * 0.5);
      p.sprite.material.opacity = p.life * 0.65;
    }
  }
}
