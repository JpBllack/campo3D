import * as THREE from 'three';

const urlSeed = (() => {
  try {
    const raw = new URLSearchParams(window.location.search).get('seed');
    const parsed = raw ? parseInt(raw, 10) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 4207;
  } catch {
    return 4207;
  }
})();

export const SETTINGS = {
  seed: urlSeed,

  world: {
    size: 520,
    segments: 200,
    edgeMargin: 5,
  },

  terrain: {
    meadowRadius: 68,
    foothillsRadius: 128,
    mountainPeakHeight: 62,
    snowHeight: 37,
  },

  sky: {
    radius: 460,
    sunDirection: [0.48, 0.56, -0.67],
    cloudCount: 16,
    time: {
      // Ciclo dia/noite em radianos: 0 = amanhecer, π/2 = meio-dia, π = pôr do sol, 3π/2 = meia-noite
      // Duração do dia completo = 2π / speed. 0.022 ≈ 4.7 minutos por ciclo.
      speed: 0.022, // radianos por segundo (base)
    },
  },

  fog: {
    color: 0xaed9f0,
    density: 0.0029,
  },

  grass: {
    count: 55000,
    radius: 132,
    minHeight: 0.24,
    maxHeight: 0.5,
    playerClearRadius: 0.95,
  },

  props: {
    pineCount: 112,
    oakCount: 46,
    rockCount: 92,
    flowerCount: 520,
    mushroomCount: 220,
  },

  pollen: {
    count: 240,
    spreadX: 46,
    spreadY: 16,
    spreadZ: 46,
  },

  player: {
    radius: 0.34,
    walkSpeed: 4.1,
    runSpeed: 8.9,
    sprintSpeed: 11.4,
    crouchSpeed: 2.5,
    coverSpeed: 2.2,
    jumpSpeed: 8.4,
    gravity: 24.0,
    stepHeight: 0.35,
    eyeHeight: 1.48,
    coyoteTime: 0.12,
    jumpBuffer: 0.12,
  },

  combat: {
    enabled: true,
    damage: 25,
    range: 2.8,
    arcDeg: 115,
    cooldown: 0.5,
    swingDuration: 0.4,
    hitTime: 0.22,
    showHitbox: false,
    dummyMaxHp: 100,
    dummyAutoReset: true,
  },

  camera: {
    thirdMinDist: 3.0,
    thirdMaxDist: 16.0,
    thirdDefaultDist: 6.6,
    thirdMinPitch: 0.06,
    thirdMaxPitch: 1.18,
    thirdDefaultPitch: 0.3,
    firstMaxPitch: 1.32,
    sensitivity: 0.0044,
  },

  windBoundary: {
    startRadius: 175,
    maxRadius: 214,
    pushSpeed: 18.0,
    gustStrength: 4.5,
    fogColor: 0xe4f1f8,
    maxFogDensity: 0.022,
    cameraShake: 0.055,
  },
};