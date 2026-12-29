import type { Material, WebGLProgramParametersWithUniforms } from "three";

export interface Patch {
  /** 程序缓存键，同一种注入必须唯一且稳定。 */
  key: string;
  uniforms?: Record<string, { value: unknown }>;
  /** 替换规则：把 `#include <chunk>` 替换成 `#include <chunk>\n` + 代码（追加在 chunk 之后）。 */
  vertex?: Record<string, string>;
  fragment?: Record<string, string>;
  /** 插在 `#include <common>` 之后的声明。 */
  vertexHead?: string;
  fragmentHead?: string;
}

function inject(src: string, head: string | undefined, after: Record<string, string> | undefined) {
  let out = src;
  if (head) out = out.replace("#include <common>", `#include <common>\n${head}`);
  if (after) {
    for (const [chunk, code] of Object.entries(after)) {
      const tag = `#include <${chunk}>`;
      if (!out.includes(tag)) throw new Error(`patch: missing chunk ${tag}`);
      out = out.replace(tag, `${tag}\n${code}`);
    }
  }
  return out;
}

/**
 * 通过 onBeforeCompile 往内置材质里注入 GLSL，保留 three 的 PBR 光照和环境反射。
 * 在内置 chunk 之后追加代码，不整段替换，升级 three 时更不容易出问题。
 */
export function patchMaterial<M extends Material>(mat: M, p: Patch): M {
  mat.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    if (p.uniforms) Object.assign(shader.uniforms, p.uniforms);
    shader.vertexShader = inject(shader.vertexShader, p.vertexHead, p.vertex);
    shader.fragmentShader = inject(shader.fragmentShader, p.fragmentHead, p.fragment);
  };
  mat.customProgramCacheKey = () => p.key;
  return mat;
}
