/** 共享 GLSL 片段：哈希、值噪声、FBM。所有程序化纹理都基于它们。 */
export const NOISE = /* glsl */ `
float gr_hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float gr_hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
float gr_noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = gr_hash12(i);
  float b = gr_hash12(i + vec2(1.0, 0.0));
  float c = gr_hash12(i + vec2(0.0, 1.0));
  float d = gr_hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float gr_fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * gr_noise(p);
    p = r * p * 2.02 + 17.1;
    a *= 0.5;
  }
  return v;
}
`;

/** 全屏三角形的顶点着色器（后处理共用）。 */
export const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;
