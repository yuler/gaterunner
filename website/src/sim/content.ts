import type { Rand } from "./rng.ts";

/** 关底大门的选择题。 */
export interface Question {
  prompt: string;
  /** 每扇门一个选项。 */
  options: string[];
  correct: number;
}

/** 题目段的规则：吃符合规则的泡泡（good），躲开不符合的（bad）。 */
export interface Rule {
  prompt: string;
  good: string[];
  bad: string[];
}

/** 一个模式 + 科目的全部题目来源。都使用 sim 的种子随机数，保证确定性。 */
export interface Content {
  rule(rand: Rand): Rule;
  gate(rand: Rand, doors: number): Question;
}
