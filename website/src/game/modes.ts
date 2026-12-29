import type { RunTuning } from "../sim/runner.ts";

export type ModeId = "kid" | "g4";
/** 四年级科目；幼儿模式固定为 "all"（识物、识字混出）。 */
export type Subject = "math" | "chinese" | "english" | "mixed" | "all";

export interface Mode {
  id: ModeId;
  name: string;
  tuning: RunTuning;
  subjects: readonly Subject[];
  /** 是否上排行榜。 */
  board: boolean;
  /** 幼儿模式：吸附车道，显示大号左右箭头。 */
  lanes: boolean;
}

export const MODES: Record<ModeId, Mode> = {
  kid: {
    id: "kid",
    name: "幼儿启蒙",
    // 8 m/s 跑 1400 米约 3 分钟。
    tuning: { length: 1400, kid: true, speedStart: 8, speedEnd: 8 },
    subjects: ["all"],
    board: false,
    lanes: true,
  },
  g4: {
    id: "g4",
    name: "四年级闯关",
    // 12 → 22 m/s 跑 2400 米约 2 分 50 秒。
    tuning: { length: 2400, kid: false, speedStart: 12, speedEnd: 22 },
    subjects: ["math", "chinese", "english", "mixed"],
    board: true,
    lanes: false,
  },
};

export const SUBJECT_NAMES: Record<Subject, string> = {
  math: "口算",
  chinese: "语文",
  english: "英语",
  mixed: "混合",
  all: "启蒙",
};

/** 幼儿模式的星星：按“答对的泡泡 + 大门”占比，≥80% 三颗，≥50% 两颗，其余一颗。 */
export function stars(correct: number, total: number): 1 | 2 | 3 {
  const r = total > 0 ? correct / total : 1;
  if (r >= 0.8) return 3;
  if (r >= 0.5) return 2;
  return 1;
}

export function bestKey(mode: ModeId, subject: Subject): string {
  return `${mode}:${subject}`;
}
