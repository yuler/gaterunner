import type { Question } from "./content.ts";
import {
  LIGHTNING_CYCLE,
  LIGHTNING_STRIKE_START,
  LIGHTNING_WARN_START,
  TRACK_HALF,
} from "./tuning.ts";

export type Kind =
  | "star"
  | "bigstar" // 关卡大金星（每关 3 颗）
  | "chest" // 神秘云宝箱：撞开爆星 + 概率送道具
  | "block" // 乌云墩：矮，跳过去
  | "storm" // 雷雨云：高，只能绕
  | "patrol" // 巡逻乌云：左右往复飘动
  | "lightning" // 间歇落雷：黄圈预警后周期落雷
  | "rainbow" // 彩虹桥：踩上去加速
  | "ring" // 加速光环：穿过加速并加分
  | "platform" // 高空云平台：单向站立，走高空天路
  | "bouncer" // 弹弹云：踩上去弹高
  | "wind" // 风团：横向推
  | "power" // 道具泡泡
  | "bubble" // 题目段的答案泡泡
  | "gate" // 关底大门
  | "finish";

export type Power = "magnet" | "shield" | "double" | "rocket" | "feather";

export const POWER_NAMES: Record<Power, string> = {
  magnet: "磁铁",
  shield: "护盾",
  double: "双倍星光",
  rocket: "火箭冲刺",
  feather: "羽毛滑翔",
};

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
  /** 巡逻乌云的中心、振幅、角频率与初相位。 */
  baseX?: number;
  amp?: number;
  freq?: number;
  phase?: number;
  /** 关卡大金星序号（0..2）。 */
  bigIndex?: number;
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

/** 巡逻乌云在时刻 time 的确定性横坐标（sim 与渲染共用）。 */
export function patrolX(e: Entity, time: number): number {
  const base = e.baseX ?? e.x;
  const amp = e.amp ?? 3;
  const freq = e.freq ?? 1.8;
  const phase = e.phase ?? 0;
  const raw = base + Math.sin(time * freq + phase) * amp;
  const lim = TRACK_HALF - e.hx;
  return Math.max(-lim, Math.min(lim, raw));
}

export type LightningState = "safe" | "warn" | "strike";

/** 间歇落雷在时刻 time 的周期状态（sim 与渲染共用）。 */
export function lightningState(e: Entity, time: number): { state: LightningState; t: number } {
  const phase = e.phase ?? 0;
  const raw = (time + phase) % LIGHTNING_CYCLE;
  const t = raw < 0 ? raw + LIGHTNING_CYCLE : raw;
  if (t >= LIGHTNING_STRIKE_START) return { state: "strike", t };
  if (t >= LIGHTNING_WARN_START) return { state: "warn", t };
  return { state: "safe", t };
}

/** 各类物体的尺寸：半宽、半深、高。 */
export const SIZE: Record<
  Exclude<Kind, "rainbow" | "wind" | "platform" | "gate" | "finish">,
  [number, number, number]
> = {
  star: [0.45, 0.45, 0.9],
  bigstar: [0.85, 0.85, 1.6],
  chest: [0.85, 0.7, 1.15],
  block: [1.0, 0.6, 0.8],
  storm: [1.2, 0.9, 3.6],
  patrol: [1.05, 0.8, 2.4],
  lightning: [1.15, 1.15, 4.4],
  ring: [1.45, 0.55, 2.6],
  bouncer: [1.0, 1.0, 0.45],
  power: [0.6, 0.6, 1.2],
  bubble: [0.75, 0.6, 1.5],
};
