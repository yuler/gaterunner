import type { Question } from "./content.ts";

export type Kind =
  | "star"
  | "block" // 乌云墩：矮，跳过去
  | "storm" // 雷雨云：高，只能绕
  | "rainbow" // 彩虹桥：踩上去加速
  | "bouncer" // 弹弹云：踩上去弹高
  | "wind" // 风团：横向推
  | "power" // 道具泡泡
  | "bubble" // 题目段的答案泡泡
  | "gate" // 关底大门
  | "finish";

export type Power = "magnet" | "shield";

/** 赛道上的一个物体。位置用赛道坐标：x 横向中心，s 里程中心，y 底部高度。 */
export interface Entity {
  id: number;
  kind: Kind;
  x: number;
  s: number;
  y: number;
  /** 半宽、半深、高度。 */
  hx: number;
  hs: number;
  h: number;
  /** 被吃掉 / 撞碎 / 已结算后为 false。 */
  live: boolean;
  /** 风向。 */
  dir?: -1 | 1;
  power?: Power;
  /** 答案泡泡的文字和对错，以及所属的题目段。 */
  label?: string;
  ok?: boolean;
  segment?: number;
  /** 关底大门的题目、选择的选项（-1 未作答）与结果。 */
  q?: Question;
  hit?: number;
  gateResult?: "pass" | "wrong";
}

/** 实体在 s 方向上的起止范围。 */
export function startOf(e: Entity): number {
  return e.s - e.hs;
}
export function endOf(e: Entity): number {
  return e.s + e.hs;
}

/** 各类物体的尺寸：半宽、半深、高。 */
export const SIZE: Record<
  Exclude<Kind, "rainbow" | "wind" | "gate" | "finish">,
  [number, number, number]
> = {
  star: [0.45, 0.45, 0.9],
  block: [1.0, 0.6, 0.8],
  storm: [1.2, 0.9, 3.6],
  bouncer: [1.0, 1.0, 0.45],
  power: [0.6, 0.6, 1.2],
  bubble: [0.75, 0.6, 1.5],
};
