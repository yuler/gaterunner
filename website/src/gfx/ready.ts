import type { Camera, Scene, WebGLRenderer } from "three";
import type { Post } from "./post.ts";

/**
 * 着色器预热：进入画面前把场景和后处理的所有程序编译好。
 * compileAsync 在支持 KHR_parallel_shader_compile 的设备上不阻塞主线程。
 *
 * 场景材质必须在 sceneRT 下编译：渲染到 RT 时 three 关闭色调映射、输出线性颜色，
 * 程序变体和直接画到屏幕时不同，编错了首帧还会再编一次。
 */
export async function prewarm(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  post: Post,
): Promise<number> {
  const t0 = performance.now();
  renderer.setRenderTarget(post.sceneRT);
  await renderer.compileAsync(scene, camera);
  await post.compile(renderer);
  renderer.setRenderTarget(null);
  return performance.now() - t0;
}
