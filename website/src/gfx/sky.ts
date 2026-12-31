import {
  BackSide,
  Color,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  Vector3,
  type WebGLRenderer,
} from "three";
import type { LevelTheme } from "../sim/levels.ts";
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
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uBelow;
uniform vec3 uSun;
uniform vec3 uCloudTint;
varying vec3 vDir;
${NOISE}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.55));
  col = mix(col, uBelow, smoothstep(0.0, -0.25, h));

  // 投影到上方平面的 FBM 云层。
  vec2 uv = d.xz / max(h + 0.12, 0.04);
  float c = gr_fbm(uv * 0.55 + vec2(uTime * 0.01, uTime * 0.025));
  float clouds = smoothstep(0.48, 0.78, c) * smoothstep(-0.05, 0.25, h);
  col = mix(col, uCloudTint, clouds * 0.85);

  // 下方的云海。
  vec2 uv2 = d.xz / max(-h + 0.12, 0.04);
  float sea = smoothstep(0.35, 0.7, gr_fbm(uv2 * 0.4 + 3.0));
  col = mix(col, uCloudTint * vec3(0.96, 0.94, 0.98), sea * smoothstep(0.02, -0.2, h));

  // 太阳：盘面亮度大于 1，交给 Bloom。
  float s = max(dot(d, uSunDir), 0.0);
  col += uSun * (pow(s, 900.0) * 8.0 + pow(s, 12.0) * 0.35);
  gl_FragColor = vec4(col, 1.0);
}
`;

export const SUN_DIR = new Vector3(-0.35, 0.28, -1).normalize();

export function createSky(): Mesh<SphereGeometry, ShaderMaterial> {
  const mat = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: SUN_DIR },
      uZenith: { value: new Color(0.16, 0.34, 0.82) },
      uHorizon: { value: new Color(0.98, 0.72, 0.64) },
      uBelow: { value: new Color(0.58, 0.56, 0.84) },
      uSun: { value: new Color(1.0, 0.84, 0.62) },
      uCloudTint: { value: new Color(1.05, 0.99, 1.0) },
    },
    side: BackSide,
    depthWrite: false,
  });
  const sky = new Mesh(new SphereGeometry(1, 32, 16), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  sky.name = "sky";
  return sky;
}

export function applySkyTheme(sky: Mesh<SphereGeometry, ShaderMaterial>, theme: LevelTheme): void {
  const u = sky.material.uniforms;
  (u.uZenith as { value: Color }).value.setRGB(...theme.zenith);
  (u.uHorizon as { value: Color }).value.setRGB(...theme.horizon);
  (u.uBelow as { value: Color }).value.setRGB(...theme.below);
  (u.uSun as { value: Color }).value.setRGB(...theme.sun);
  (u.uCloudTint as { value: Color }).value.setRGB(...theme.cloudTint);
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
