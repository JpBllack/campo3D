import * as THREE from 'three';

const DAY = Math.PI * 0.35, NIGHT = Math.PI * 1.5;
const WAVES = [
  { name: 'Primeira noite: o Chamado', time: 60, max: 3, every: 6 },
  { name: 'Segunda noite: o Cansaço', time: 75, max: 5, every: 4 },
  { name: 'Terceira noite: a Hora', time: 90, max: 7, every: 3 },
];
const REWARD = ['iron', 'iron', 'legend'];

export class Vigil {
  constructor(game) {
    this.game = game;
    this.night = 0; // noites vencidas
    this.state = 'dia';
    this.flame = 100;
    this.hold = 0;
    this.timer = 0;
    const g = (this.altar = new THREE.Group());
    const y = game.terrain.getHeight(6, 8);
    g.position.set(6, y, 8);
    const stone = new THREE.MeshStandardMaterial({ color: 0x8d8a82, flatShading: true });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.95, 0.9, 7), stone);
    base.position.y = 0.45;
    base.castShadow = true;
    this.fire = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1, 6), new THREE.MeshBasicMaterial({ color: 0xffa62b }));
    this.fire.position.y = 1.4;
    this.light = new THREE.PointLight(0xff9a33, 0, 18);
    this.light.position.y = 1.8;
    g.add(base, this.fire, this.light);
    game.scene.add(g);
    this.el = document.createElement('div');
    this.el.style.cssText = 'position:fixed;top:60px;width:100%;text-align:center;color:#fff;font:18px serif;text-shadow:0 2px 6px #000;white-space:pre-line;pointer-events:none;z-index:6';
    document.body.appendChild(this.el);
    // painel antigo (5 fogueiras e frio) fica fora da Vigília
    const old = game.worldObjectives?._countEl?.parentElement?.parentElement;
    if (old) old.style.display = 'none';
    game.sky.time = DAY;
  }

  update(dt) {
    const { game } = this, sk = game.skeletons, pl = game.player;
    game._cycleEnabled = false;
    const near = Math.hypot(pl.position.x - 6, pl.position.z - 8) < 2.6;
    const lit = this.state === 'noite';
    this.fire.visible = lit;
    this.fire.scale.setScalar(0.4 + (this.flame / 100) * (0.9 + Math.sin(game.elapsed * 11) * 0.1));
    this.light.intensity = lit ? 10 + this.flame * 0.25 : 0;
    let text = '';

    if (this.state === 'dia') {
      this.hold = near ? this.hold + dt : 0;
      text = near ? `Acendendo... ${Math.min(100, Math.round(this.hold * 50))}%` : `Noite ${this.night + 1} de 3. Vá até o altar para acender a chama.`;
      if (this.night === 3) text = 'O Guardião despertou. Derrube-o.';
      else if (this.hold >= 2) {
        this.state = 'noite';
        this.flame = 100;
        this.timer = WAVES[this.night].time;
        Object.assign(sk, { wave: WAVES[this.night], altar: this, spawnTimer: 3 });
        game._targetSkyTime = NIGHT;
      }
    } else if (this.state === 'noite') {
      this.timer -= dt;
      text = `${WAVES[this.night].name}\nChama ${Math.ceil(this.flame)}%   Amanhece em ${Math.ceil(this.timer)}s`;
      if (this.flame <= 0 || pl.hp <= 0) this._end(false);
      else if (this.timer <= 0) this._end(true);
    } else if (this.state === 'boss') {
      text = 'Guardião do Limiar';
      if (pl.hp <= 0) this._end(false);
      else if (!sk.list.some((s) => s.boss && !s.dying)) {
        this.state = 'fim';
        game._targetSkyTime = DAY;
      }
    } else text = 'O Limiar cedeu. O vale agora é teu.';
    this.el.textContent = text;
  }

  _end(won) {
    const { game } = this, sk = game.skeletons;
    sk.wave = null;
    sk.clear();
    if (won) this.night++;
    this.state = 'dia';
    this.hold = 0;
    if (won) {
      game.player.hp = 100;
      game.player.loadWeaponTier('right', REWARD[this.night - 1]);
    }
    if (this.night === 3) {
      this.state = 'boss';
      sk.spawnBoss(this.altar.position);
      game._targetSkyTime = Math.PI * 1.05;
    } else game._targetSkyTime = DAY;
  }
}
