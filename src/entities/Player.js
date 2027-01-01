import * as THREE from 'three';

const damp = (k, dt) => 1 - Math.exp(-k * dt);

// Viajante low-poly: capuz, cachecol, capa curta e mochila
export class Player {
  constructor(scene, terrain, settings) {
    this.terrain = terrain;
    this.settings = settings;
    this.position = new THREE.Vector3(0, terrain.getHeight(0, 0), 0);
    this.velocity = new THREE.Vector3();
    this.grounded = true;
    this.yaw = Math.PI;
    this.phase = 0;
    this.time = 0;
    this.windStrength = 0;
    this.stepped = false;
    this._build(scene);
  }

  _build(scene) {
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);
    scene.add(this.group);
    const mats = {};
    const mat = (c) => (mats[c] ??= new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, flatShading: true }));
    const add = (parent, geo, color, x, y, z) => {
      const m = new THREE.Mesh(geo, mat(color));
      m.position.set(x, y, z);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const cyl = (a, b, h, n = 7) => new THREE.CylinderGeometry(a, b, h, n);
    const ball = (r) => new THREE.IcosahedronGeometry(r, 1);
    const CREAM = 0xf0dfb4, RED = 0xc8452f, TEAL = 0x2f6f73, SKIN = 0xf2bd8e, BROWN = 0x6b4226, DARK = 0x33251c;

    add(this.body, cyl(0.2, 0.31, 0.56), CREAM, 0, 0.88, 0); // túnica
    add(this.body, cyl(0.275, 0.285, 0.09), BROWN, 0, 0.74, 0); // cinto
    add(this.body, cyl(0.2, 0.24, 0.13), RED, 0, 1.18, 0); // cachecol
    const head = new THREE.Group();
    head.position.y = 1.44;
    this.body.add(head);
    this.head = head;
    add(head, ball(0.25), SKIN, 0, 0, 0);
    add(head, ball(0.29), TEAL, 0, 0.06, -0.06); // capuz
    add(head, new THREE.ConeGeometry(0.17, 0.32, 6), TEAL, 0, 0.2, -0.25).rotation.x = -1.1;
    for (const s of [-0.085, 0.085]) add(head, box(0.045, 0.07, 0.03), DARK, s, -0.02, 0.245);
    add(this.body, box(0.34, 0.36, 0.18), BROWN, 0, 0.94, -0.33); // mochila
    add(this.body, cyl(0.09, 0.09, 0.44), 0x8a9a4b, 0, 1.17, -0.32).rotation.z = Math.PI / 2;
    this.cape = new THREE.Group();
    this.cape.position.set(0, 1.16, -0.2);
    this.body.add(this.cape);
    add(this.cape, box(0.5, 0.62, 0.035), RED, 0, -0.31, -0.02);

    const limb = (x, y, upper, color, len, endColor, end) => {
      const j = new THREE.Group();
      j.position.set(x, y, 0);
      this.body.add(j);
      add(j, cyl(upper, upper * 0.85, len, 6), color, 0, -len / 2, 0);
      add(j, end, endColor, 0, -len, end.type === 'BoxGeometry' ? 0.05 : 0);
      return j;
    };
    this.arms = [-1, 1].map((s) => limb(s * 0.29, 1.08, 0.08, TEAL, 0.42, SKIN, ball(0.085)));
    this.legs = [-1, 1].map((s) => limb(s * 0.13, 0.62, 0.095, DARK, 0.52, BROWN, box(0.18, 0.16, 0.27)));
    this.group.position.copy(this.position);
  }

  setVisible(v) {
    this.group.visible = v;
  }

  update(dt, input, cameraYaw, props, landmark) {
    const cfg = this.settings.player;
    const pos = this.position;
    this.time += dt;
    this.stepped = false;

    const { x, z } = input.getMoveAxes();
    const len = Math.hypot(x, z);
    const speed = input.isRunning() ? cfg.runSpeed : cfg.walkSpeed;
    let tx = 0, tz = 0;
    if (len > 0) {
      const sin = Math.sin(cameraYaw), cos = Math.cos(cameraYaw);
      tx = ((x * cos - z * sin) / len) * speed;
      tz = ((-x * sin - z * cos) / len) * speed;
    }
    const a = damp(this.grounded ? 12 : 4, dt);
    this.velocity.x += (tx - this.velocity.x) * a;
    this.velocity.z += (tz - this.velocity.z) * a;

    if (input.consumeJump() && this.grounded) {
      this.velocity.y = cfg.jumpSpeed;
      this.grounded = false;
    }
    this.velocity.y -= cfg.gravity * dt;
    pos.addScaledVector(this.velocity, dt);

    const step = cfg.stepHeight ?? 0.45;
    props.resolveCollisions(pos, cfg.radius, step);
    landmark.resolve(pos, cfg.radius);
    const limit = this.terrain.getHalfLimit();
    pos.x = THREE.MathUtils.clamp(pos.x, -limit, limit);
    pos.z = THREE.MathUtils.clamp(pos.z, -limit, limit);
    this.windStrength = THREE.MathUtils.clamp((Math.max(Math.abs(pos.x), Math.abs(pos.z)) - limit + 20) / 20, 0, 1);

    const ground = this.terrain.getHeight(pos.x, pos.z);
    const support = props.getSupportAt(pos.x, pos.z, pos.y, step, ground, this.terrain.getNormal(pos.x, pos.z));
    const floor = Math.max(ground, support?.y ?? ground);
    if (this.velocity.y <= 0 && (pos.y <= floor || (this.grounded && pos.y - floor < step))) {
      pos.y = floor;
      this.velocity.y = 0;
      this.grounded = true;
    } else this.grounded = false;

    this._animate(dt, Math.hypot(this.velocity.x, this.velocity.z));
  }

  _animate(dt, v) {
    const moving = v > 0.3;
    if (moving) {
      const target = Math.atan2(this.velocity.x, this.velocity.z);
      this.yaw += Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw)) * damp(14, dt);
      const before = Math.sin(this.phase);
      this.phase += dt * (4 + v * 1.25); // passada acompanha a velocidade
      if (this.grounded && before * Math.sin(this.phase) < 0) this.stepped = true;
    }
    const amp = Math.min(1, v / this.settings.player.runSpeed);
    const swing = moving ? Math.sin(this.phase) * (0.35 + amp * 0.65) : 0;
    const air = !this.grounded;
    const k = damp(18, dt);
    const ease = (obj, value) => { obj.rotation.x += (value - obj.rotation.x) * k; };
    ease(this.legs[0], air ? -0.7 : swing);
    ease(this.legs[1], air ? 0.35 : -swing);
    ease(this.arms[0], air ? -0.9 : -swing * 0.85);
    ease(this.arms[1], air ? -0.9 : swing * 0.85);
    ease(this.body, amp * 0.18);
    ease(this.cape, 0.08 + amp * 0.8 + Math.sin(this.time * 9) * 0.08 * amp);
    const bob = air ? 0 : moving ? Math.abs(Math.cos(this.phase)) * 0.07 * amp : Math.sin(this.time * 2) * 0.012;
    this.body.position.y = bob;
    this.head.rotation.y = moving ? 0 : Math.sin(this.time * 0.6) * 0.25;
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;
  }
}
