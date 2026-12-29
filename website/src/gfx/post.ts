import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  type Camera,
  Color,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  OrthographicCamera,
  type Scene,
  ShaderMaterial,
  type Texture,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import type { Tier } from "../perf/tiers.ts";
import { FULLSCREEN_VERT, NOISE } from "./glsl.ts";

const PREFILTER = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;
vec3 sampleSoft(vec2 uv) {
  vec3 c = texture2D(tSrc, uv).rgb;
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float w = max(soft, br - uThreshold) / max(br, 1e-4);
  return c * w;
}
void main() {
  // 4 点平均，同时完成半分辨率降采样。
  vec3 c = sampleSoft(vUv + uTexel * vec2(-0.5, -0.5));
  c += sampleSoft(vUv + uTexel * vec2(0.5, -0.5));
  c += sampleSoft(vUv + uTexel * vec2(-0.5, 0.5));
  c += sampleSoft(vUv + uTexel * vec2(0.5, 0.5));
  // 压住极亮像素（太阳），避免 Bloom 闪烁。
  c *= 0.25;
  c = min(c, vec3(24.0));
  gl_FragColor = vec4(c, 1.0);
}
`;

/** Dual Kawase 降采样。 */
const DOWN = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec2 o = uTexel * 0.5;
  vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
  c += texture2D(tSrc, vUv - o).rgb;
  c += texture2D(tSrc, vUv + o).rgb;
  c += texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb;
  c += texture2D(tSrc, vUv - vec2(o.x, -o.y)).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}
`;

/** Dual Kawase 升采样，加法混合叠回上一层。 */
const UP = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uWeight;
varying vec2 vUv;
void main() {
  vec2 o = uTexel * 0.5;
  vec3 c = texture2D(tSrc, vUv + vec2(-o.x * 2.0, 0.0)).rgb;
  c += texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb * 2.0;
  c += texture2D(tSrc, vUv + vec2(0.0, o.y * 2.0)).rgb;
  c += texture2D(tSrc, vUv + vec2(o.x, o.y)).rgb * 2.0;
  c += texture2D(tSrc, vUv + vec2(o.x * 2.0, 0.0)).rgb;
  c += texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb * 2.0;
  c += texture2D(tSrc, vUv + vec2(0.0, -o.y * 2.0)).rgb;
  c += texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb * 2.0;
  gl_FragColor = vec4(c / 12.0 * uWeight, 1.0);
}
`;

/** 合成：场景 + Bloom + 速度线 + 闪色 + 暗角，最后 AgX 色调映射并转 sRGB。 */
const COMPOSITE = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloom;
uniform float uSpeed;
uniform float uTime;
uniform float uAspect;
uniform vec3 uFlashColor;
uniform float uFlash;
uniform float uVignette;
varying vec2 vUv;
${NOISE}
void main() {
  vec3 col = texture2D(tScene, vUv).rgb;
  col += texture2D(tBloom, vUv).rgb * uBloom;

  vec2 pc = (vUv - 0.5) * vec2(uAspect, 1.0);
  float r = length(pc);
  float rn = length(vUv - 0.5) * 1.414;

  #ifdef SPEED_LINES
  if (uSpeed > 0.001) {
    float a = atan(pc.y, pc.x) / 6.28318 + 0.5;
    float seg = floor(a * 420.0);
    float h = gr_hash11(seg * 1.37 + floor(uTime * 14.0) * 7.1);
    float lineMask = step(0.94, h) * smoothstep(0.35, 1.0, r);
    float along = fract(r * 2.0 - uTime * 3.0 + h * 5.0);
    col += vec3(0.9, 0.95, 1.2) * lineMask * smoothstep(0.0, 0.5, along) * uSpeed * 0.18;
  }
  #endif

  col = mix(col, uFlashColor, uFlash * smoothstep(0.15, 1.0, rn));
  col *= mix(1.0, 1.0 - uVignette, smoothstep(0.55, 1.2, rn));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function rt(w: number, h: number, samples = 0, depth = false): WebGLRenderTarget {
  return new WebGLRenderTarget(w, h, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: depth,
    stencilBuffer: false,
    samples,
  });
}

function pass(frag: string, uniforms: Record<string, { value: unknown }>, defines = {}) {
  return new ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: frag,
    uniforms,
    defines,
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
  });
}

export interface PostParams {
  /** 0..1，速度线强度。 */
  speed: number;
  time: number;
  flashColor: Color;
  /** 0..1，屏幕边缘闪色。 */
  flash: number;
}

/**
 * 自写的轻量后处理管线：
 *   场景 → HalfFloat RT（带 MSAA）
 *   → 预滤波 + 半分辨率 → Dual Kawase 降采样 N 层 → 逐层升采样（加法）
 *   → 合成 pass（Bloom、速度线、闪色、暗角、AgX、sRGB）→ 屏幕
 * 每帧共 2N + 2 次全屏 pass，层数随档位变化。
 */
export class Post {
  sceneRT: WebGLRenderTarget;
  private mips: WebGLRenderTarget[] = [];
  private readonly quad: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly prefilter: ShaderMaterial;
  private readonly down: ShaderMaterial;
  private readonly up: ShaderMaterial;
  private composite: ShaderMaterial;
  private width = 1;
  private height = 1;
  private tier: Tier;

  constructor(tier: Tier) {
    this.tier = tier;
    const geo = new BufferGeometry();
    geo.setAttribute(
      "position",
      new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
    );
    geo.setAttribute("uv", new BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.prefilter = pass(PREFILTER, {
      tSrc: { value: null },
      uTexel: { value: new Vector2() },
      uThreshold: { value: 1.0 },
      uKnee: { value: 0.5 },
    });
    this.down = pass(DOWN, { tSrc: { value: null }, uTexel: { value: new Vector2() } });
    this.up = pass(UP, {
      tSrc: { value: null },
      uTexel: { value: new Vector2() },
      uWeight: { value: 1 },
    });
    this.up.blending = AdditiveBlending;
    this.composite = this.makeComposite(tier);
    this.quad = new Mesh(geo, this.prefilter);
    this.quad.frustumCulled = false;
    this.sceneRT = rt(1, 1, tier.msaa, true);
    this.buildMips();
  }

  private makeComposite(tier: Tier): ShaderMaterial {
    const defines: Record<string, string> = {};
    if (tier.speedLines) defines.SPEED_LINES = "";
    return pass(
      COMPOSITE,
      {
        tScene: { value: null },
        tBloom: { value: null },
        uBloom: { value: 0.9 },
        uSpeed: { value: 0 },
        uTime: { value: 0 },
        uAspect: { value: 1 },
        uFlashColor: { value: new Color() },
        uFlash: { value: 0 },
        uVignette: { value: 0.35 },
      },
      defines,
    );
  }

  setTier(tier: Tier): void {
    const prev = this.tier;
    this.tier = tier;
    if (prev.msaa !== tier.msaa) {
      this.sceneRT.dispose();
      this.sceneRT = rt(this.width, this.height, tier.msaa, true);
    }
    if (prev.bloomLevels !== tier.bloomLevels) this.buildMips();
    if (prev.speedLines !== tier.speedLines) {
      this.composite.dispose();
      this.composite = this.makeComposite(tier);
    }
  }

  /** 以物理像素为单位。 */
  resize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.sceneRT.setSize(this.width, this.height);
    this.buildMips();
    (this.composite.uniforms.uAspect as { value: number }).value = this.width / this.height;
  }

  private buildMips(): void {
    for (const m of this.mips) m.dispose();
    this.mips = [];
    let w = this.width;
    let h = this.height;
    for (let i = 0; i < this.tier.bloomLevels; i++) {
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
      this.mips.push(rt(w, h));
    }
  }

  render(renderer: WebGLRenderer, scene: Scene, camera: Camera, p: PostParams): void {
    renderer.setRenderTarget(this.sceneRT);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    const mips = this.mips;
    const first = mips[0] as WebGLRenderTarget;
    this.blit(renderer, this.prefilter, this.sceneRT.texture, this.sceneRT, first);
    for (let i = 1; i < mips.length; i++) {
      this.blit(
        renderer,
        this.down,
        (mips[i - 1] as WebGLRenderTarget).texture,
        mips[i - 1] as WebGLRenderTarget,
        mips[i] as WebGLRenderTarget,
      );
    }
    for (let i = mips.length - 1; i > 0; i--) {
      this.blit(
        renderer,
        this.up,
        (mips[i] as WebGLRenderTarget).texture,
        mips[i] as WebGLRenderTarget,
        mips[i - 1] as WebGLRenderTarget,
      );
    }

    const u = this.composite.uniforms;
    (u.tScene as { value: Texture }).value = this.sceneRT.texture;
    (u.tBloom as { value: Texture }).value = first.texture;
    (u.uBloom as { value: number }).value = 0.5 / mips.length;
    (u.uSpeed as { value: number }).value = p.speed;
    (u.uTime as { value: number }).value = p.time;
    (u.uFlashColor as { value: Color }).value.copy(p.flashColor);
    (u.uFlash as { value: number }).value = p.flash;
    this.quad.material = this.composite;
    renderer.setRenderTarget(null);
    renderer.render(this.quad, this.cam);
  }

  private blit(
    renderer: WebGLRenderer,
    mat: ShaderMaterial,
    src: Texture,
    srcRT: WebGLRenderTarget,
    dst: WebGLRenderTarget,
  ): void {
    (mat.uniforms.tSrc as { value: Texture }).value = src;
    (mat.uniforms.uTexel as { value: Vector2 }).value.set(1 / srcRT.width, 1 / srcRT.height);
    this.quad.material = mat;
    renderer.setRenderTarget(dst);
    renderer.render(this.quad, this.cam);
  }

  /** 预编译所有后处理着色器（各自在真正使用的目标类型下编译，避免首帧再编译）。 */
  async compile(renderer: WebGLRenderer): Promise<void> {
    const first = this.mips[0] as WebGLRenderTarget;
    for (const mat of [this.prefilter, this.down, this.up]) {
      this.quad.material = mat;
      renderer.setRenderTarget(first);
      await renderer.compileAsync(this.quad, this.cam);
    }
    this.quad.material = this.composite;
    renderer.setRenderTarget(null);
    await renderer.compileAsync(this.quad, this.cam);
  }
}
