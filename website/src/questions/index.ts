import type { ModeId, Subject } from "../game/modes.ts";
import type { QuestionSource } from "../sim/sim.ts";

/**
 * 按模式和科目动态加载题库。每个题库是独立的代码块，选了才下载。
 * 第 3 步之前所有科目都先用占位题库。
 */
export async function loadQuestions(_mode: ModeId, _subject: Subject): Promise<QuestionSource> {
  const { placeholder } = await import("./placeholder.ts");
  return placeholder;
}
