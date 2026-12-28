import * as THREE from 'three';

export const SETTINGS = {
  seed: 4207,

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
      // Time of day in radians (0 = sunrise, π/2 = noon, π = sunset, 3π/2 = midnight)
      // Animation runs continuously based on elapsed time
      speed: 0.5, // radians per second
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
    pineCount: 92,
    oakCount: 38,
    rockCount: 82,
    flowerCount: 460,
  },

  pollen: {
    count: 240,
    spreadX: 46,
    spreadY: 16,
    spreadZ: 46,
  },

  player: {
    radius: 0.34,
    walkSpeed: 6.4,
    runSpeed: 11.4,
    jumpSpeed: 9.4,
    gravity: 24.0,
    stepHeight: 0.65,
    eyeHeight: 1.48,
    coyoteTime: 0.12,
    jumpBuffer: 0.12,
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
    startRadius: 192,
    maxRadius: 238,
    pushSpeed: 14.5,
    gustStrength: 3.8,
    fogColor: 0xe4f1f8,
    maxFogDensity: 0.024,
    cameraShake: 0.055,
  },
};