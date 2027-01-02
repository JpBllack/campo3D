import * as THREE from 'three';

// Mar ao redor da ilha, com ondulação feita no shader
export class Ocean {
  constructor(scene) {
    this.waterLevel = -4;
    this.uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uNight: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.48, 0.56, -0.67).normalize() },
      },
    ]);
    const geo = new THREE.RingGeometry(205, 1100, 128, 32);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      fog: true,
      side: THREE.DoubleSide,
      uniforms: this.uniforms,
      vertexShader: `
        #include <fog_pars_vertex>
        uniform float uTime;
        varying vec3 vWorldPos;
        void main() {
          vec3 pos = position;
          float r = length(pos.xz);
          float edgeMask = smoothstep(218.0, 260.0, r);
          float swell = sin(dot(pos.xz, vec2(0.042, 0.031)) + uTime * 0.9)
                      + sin(dot(pos.xz, vec2(-0.027, 0.054)) + uTime * 0.72) * 0.7;
          pos.y += swell * 0.18 * edgeMask;
          vec4 worldPos = modelMatrix * vec4(pos, 1.0);
          vWorldPos = worldPos.xyz;
          vec4 mvPosition = viewMatrix * worldPos;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <fog_pars_fragment>
        uniform float uTime;
        uniform float uNight;
        uniform vec3 uSunDir;
        varying vec3 vWorldPos;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 3; i++) {
            v += a * vnoise(p);
            p = rot * p * 2.03 + vec2(17.1, 31.7);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 p = vWorldPos.xz;
          float r = length(p);
          float night = clamp(uNight, 0.0, 1.0);

          // Camadas orgânicas de ondulação (elimina o padrão quadriculado)
          float n1 = fbm(p * 0.042 + vec2(uTime * 0.055, -uTime * 0.042));
          float n2 = fbm(p * 0.088 + vec2(-uTime * 0.072, uTime * 0.048) + vec2(n1 * 1.35));
          float waveVal = n1 * 0.58 + n2 * 0.42;

          vec3 deepCol = vec3(0.025, 0.17, 0.34);
          vec3 midCol = vec3(0.05, 0.31, 0.48);
          vec3 shallowCol = vec3(0.11, 0.47, 0.55);
          float shallowMask = 1.0 - smoothstep(222.0, 290.0, r);

          vec3 c = mix(deepCol, midCol, smoothstep(0.28, 0.78, waveVal));
          c = mix(c, shallowCol, shallowMask * 0.62);
          c = mix(c, c * vec3(0.32, 0.42, 0.58), night);

          // Cristas e brilho especular suave do sol/lua
          float crest = smoothstep(0.68, 0.92, waveVal) * (1.0 - night * 0.65);
          c += vec3(0.09, 0.16, 0.21) * crest;
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec3 waterN = normalize(vec3((n2 - 0.5) * 0.28, 1.0, (n1 - 0.5) * 0.28));
          vec3 halfV = normalize(normalize(uSunDir) + viewDir);
          float spec = pow(max(dot(waterN, halfV), 0.0), 48.0);
          c += mix(vec3(0.92, 0.90, 0.78), vec3(0.45, 0.58, 0.75), night) * spec * 0.42;

          // Espuma orgânica na arrebentação ao redor da ilha
          float shoreDist = r + (n1 - 0.5) * 14.0;
          float shoreBand = 1.0 - smoothstep(224.0, 256.0, shoreDist);
          float waveRing = sin(shoreDist * 0.38 - uTime * 1.5 + n2 * 4.2);
          float foamMask = shoreBand * smoothstep(0.18, 0.84, waveRing * 0.55 + n2 * 0.65);
          vec3 foamCol = mix(vec3(0.84, 0.92, 0.95), vec3(0.44, 0.55, 0.66), night * 0.75);
          c = mix(c, foamCol, clamp(foamMask * 0.82, 0.0, 0.88));

          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = this.waterLevel;
    this.mesh = mesh;
    scene.add(mesh);
  }

  update(time, sunDir = null, nightFactor = 0) {
    this.uniforms.uTime.value = time;
    this.uniforms.uNight.value = nightFactor;
    if (sunDir) this.uniforms.uSunDir.value.copy(sunDir).normalize();
  }
}
