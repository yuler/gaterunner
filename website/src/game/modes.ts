import type { RunConfig } from "../sim/sim.ts";

export type ModeId = "kid" | "g4";
/** 四年级科目；幼儿模式固定为 "all"（识物、识词、认颜色混出）。 */
export type Subject = "math" | "chinese" | "english" | "mixed" | "all";

export interface Mode {
  id: ModeId;
  name: string;
  run: RunConfig;
  subjects: readonly Subject[];
  /** 是否上排行榜。 */
  board: boolean;
  /** 是否显示大号左右箭头按钮。 */
  arrows: boolean;
}

export const MODES: Record<ModeId, Mode> = {
  kid: {
    id: "kid",
    name: "幼儿启蒙",
    run: {
      lanes: 2,
      rows: 10,
      baseSpeed: 9,
      speedPerCorrect: 0,
      maxSpeed: 9,
      rowSpacing: 70,
      firstRowAt: 70,
      boost: false,
    },
    subjects: ["all"],
    board: false,
    arrows: true,
  },
  g4: {
    id: "g4",
    name: "四年级闯关",
    run: {
      lanes: 3,
      rows: 20,
      baseSpeed: 14,
      speedPerCorrect: 0.4,
      maxSpeed: 24,
      rowSpacing: 60,
      firstRowAt: 60,
      boost: true,
    },
    subjects: ["math", "chinese", "english", "mixed"],
    board: true,
    arrows: false,
  },
};

export const SUBJECT_NAMES: Record<Subject, string> = {
  math: "口算",
  chinese: "语文",
  english: "英语",
  mixed: "混合",
  all: "启蒙",
};

/** 幼儿模式的星星：答对 ≥90% 三颗，≥60% 两颗，其余一颗。 */
export function stars(correct: number, total: number): 1 | 2 | 3 {
  const r = total > 0 ? correct / total : 0;
  if (r >= 0.9) return 3;
  if (r >= 0.6) return 2;
  return 1;
}

export function bestKey(mode: ModeId, subject: Subject): string {
  return `${mode}:${subject}`;
}
