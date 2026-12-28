import * as THREE from 'three';

// Mar ao redor da ilha, com ondulação feita no shader
export class Ocean {
  constructor(scene) {
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]);
    const geo = new THREE.RingGeometry(225, 720, 96, 24);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      fog: true,
      uniforms: this.uniforms,
      vertexShader: `
        #include <fog_pars_vertex>
        varying vec3 vPos;
        void main() {
          vPos = position;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <fog_pars_fragment>
        uniform float uTime;
        varying vec3 vPos;
        void main() {
          float w = sin(vPos.x * 0.09 + uTime) * sin(vPos.z * 0.11 - uTime * 0.8);
          float r = length(vPos.xz);
          vec3 c = mix(vec3(0.03, 0.20, 0.36), vec3(0.06, 0.34, 0.50), w * 0.5 + 0.5);
          float foam = (1.0 - smoothstep(240.0, 256.0, r)) * (0.6 + 0.4 * sin(r * 0.9 - uTime * 2.0));
          gl_FragColor = vec4(mix(c, vec3(0.85), foam), 1.0);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = -4;
    scene.add(mesh);
  }

  update(time) {
    this.uniforms.uTime.value = time;
  }
}
