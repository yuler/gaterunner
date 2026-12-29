import type { ModeId, Subject } from "../game/modes.ts";
import type { Content } from "../sim/content.ts";

/**
 * 按模式和科目动态加载题目。题库是独立的代码块，进游戏前才下载。
 * 原型阶段用占位题目，第 3 步换成仓库根目录 questions/ 下的 JSON 题库。
 */
export async function loadContent(mode: ModeId, subject: Subject): Promise<Content> {
  const { contentFor } = await import("./placeholder.ts");
  return contentFor(mode, subject);
}
