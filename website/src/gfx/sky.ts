import {
  BackSide,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  Vector3,
  type WebGLRenderer,
} from "three";
import { NOISE } from "./glsl.ts";

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // 固定在远裁剪面上：天空永远在最后面，不受球半径影响。
  gl_Position = p.xyww;
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
varying vec3 vDir;
${NOISE}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // 线性空间颜色：粉蓝色的“云上”天空。
  vec3 zenith = vec3(0.16, 0.30, 0.78);
  vec3 horizon = vec3(0.95, 0.66, 0.62);
  vec3 below = vec3(0.55, 0.52, 0.80);
  vec3 col = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.55));
  col = mix(col, below, smoothstep(0.0, -0.25, h));

  // 投影到上方平面的 FBM 云层。
  vec2 uv = d.xz / max(h + 0.12, 0.04);
  float c = gr_fbm(uv * 0.55 + vec2(uTime * 0.01, uTime * 0.025));
  float clouds = smoothstep(0.48, 0.78, c) * smoothstep(-0.05, 0.25, h);
  col = mix(col, vec3(1.05, 0.98, 1.0), clouds * 0.85);

  // 下方的云海。
  vec2 uv2 = d.xz / max(-h + 0.12, 0.04);
  float sea = smoothstep(0.35, 0.7, gr_fbm(uv2 * 0.4 + 3.0));
  col = mix(col, vec3(1.0, 0.92, 0.96), sea * smoothstep(0.02, -0.2, h));

  // 太阳：盘面亮度大于 1，交给 Bloom。
  float s = max(dot(d, uSunDir), 0.0);
  col += vec3(1.0, 0.8, 0.6) * (pow(s, 900.0) * 8.0 + pow(s, 12.0) * 0.35);
  gl_FragColor = vec4(col, 1.0);
}
`;

export const SUN_DIR = new Vector3(-0.35, 0.28, -1).normalize();

export function createSky(): Mesh<SphereGeometry, ShaderMaterial> {
  const mat = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uTime: { value: 0 }, uSunDir: { value: SUN_DIR } },
    side: BackSide,
    depthWrite: false,
  });
  const sky = new Mesh(new SphereGeometry(1, 32, 16), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  sky.name = "sky";
  return sky;
}

/** 用天空 shader 烘一张 PMREM 环境图，给 PBR 材质做反射（水洼、主角高光）。 */
export function bakeEnvironment(renderer: WebGLRenderer): Texture {
  const pmrem = new PMREMGenerator(renderer);
  const s = new Scene();
  const sky = createSky();
  sky.scale.setScalar(50);
  s.add(sky);
  const rt = pmrem.fromScene(s, 0.02, 0.1, 100);
  sky.geometry.dispose();
  sky.material.dispose();
  pmrem.dispose();
  return rt.texture;
}
