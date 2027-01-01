import * as THREE from 'three';
import { SETTINGS } from './config/settings.js';
import { InputManager } from './core/InputManager.js';
import { GameAudio } from './core/Audio.js';
import { Terrain } from './world/Terrain.js';
import { Sky } from './world/Sky.js';
import { Props } from './world/Props.js';
import { Grass } from './world/Grass.js';
import { Pollen } from './world/Pollen.js';
import { Ocean } from './world/Ocean.js';
import { Landmark } from './world/Landmark.js';
import { WorldObjectives } from './world/WorldObjectives.js';
import { Player } from './entities/Player.js';
import { PlayerCamera } from './entities/PlayerCamera.js';
import { Dust } from './entities/Dust.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color(SETTINGS.fog.color);
scene.fog = new THREE.FogExp2(SETTINGS.fog.color, SETTINGS.fog.density);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.12, 950);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);

const hemi = new THREE.HemisphereLight(0xaad9ff, 0x4b7d39, 0.92);
const sun = new THREE.DirectionalLight(0xfff4d6, 1.85);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { near: 10, far: 220, left: -58, right: 58, top: 58, bottom: -58 });
sun.shadow.bias = -0.0005;
scene.add(hemi, sun, sun.target);

const input = new InputManager(renderer.domElement);
const terrain = new Terrain(scene, SETTINGS);
const sky = new Sky(scene, SETTINGS);
const props = new Props(scene, terrain, SETTINGS);
const grass = new Grass(scene, terrain, SETTINGS, props);
const pollen = new Pollen(scene, SETTINGS);
const ocean = new Ocean(scene);
const player = new Player(scene, terrain, SETTINGS);
const dust = new Dust(scene);
const audio = new GameAudio();
const view = new PlayerCamera(camera, SETTINGS);

// Cabana e ruínas ficam como cenário: sem boneco de treino, painéis nem marcadores de missão
const uiBefore = new Set(document.body.children);
const landmark = new Landmark(scene, terrain, props, SETTINGS);
new WorldObjectives(scene, terrain, props, SETTINGS);
if (landmark._dummyRoot) {
  scene.remove(landmark._dummyRoot);
  landmark.colliders = landmark.colliders.filter((c) => c.r !== landmark.dummyRadius);
}
for (const el of [...document.body.children]) if (!uiBefore.has(el)) el.remove();
scene.traverse((o) => {
  const g = o.geometry;
  if (o.isMesh && g?.type === 'CylinderGeometry' && g.parameters.height > 10 && o.material.transparent) o.visible = false;
});

const lantern = new THREE.PointLight(0xffb866, 0, 12);
scene.add(lantern);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const clock = new THREE.Clock();
const hint = document.getElementById('lock-hint');
const sunDir = new THREE.Vector3();
let elapsed = 0;

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;
  player.update(dt, input, view.yaw, props, landmark);
  view.update(dt, player, input, terrain);

  sky.setSpeed(SETTINGS.sky.time?.speed ?? 0.05);
  sky.update(dt, player.position);
  const night = sky._nightFactor ?? 0;
  const height = Math.sin(sky.time);
  sun.intensity = Math.max(0, height) * 1.85;
  sunDir.set(Math.cos(sky.time) * 0.48, height, -0.67).normalize();
  sun.target.position.copy(player.position);
  sun.position.copy(player.position).addScaledVector(sunDir, 95);
  hemi.intensity = THREE.MathUtils.lerp(0.92, 0.38, night);
  lantern.position.copy(player.position).y += 1.6;
  lantern.intensity = night * 5;
  audio.setNightMode(height < -0.1);

  if (player.stepped) {
    const stone = player.position.y > terrain.getHeight(player.position.x, player.position.z) + 0.08;
    audio.step(stone);
    dust.emit(player.position, stone, 3, 0.9);
  }
  dust.update(dt);
  audio.update(dt, elapsed, player.windStrength, 0);
  ocean.update(elapsed);
  landmark.update(elapsed, dt, camera);
  props.update(elapsed, dt, height);
  grass.update(elapsed, player.position);
  pollen.update(elapsed, player.position, dt, player.windStrength, night);
  hint.style.opacity = document.pointerLockElement ? '0' : '1';
  renderer.render(scene, camera);
});
