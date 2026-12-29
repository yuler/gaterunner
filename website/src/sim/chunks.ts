import type { Power } from "./entities.ts";

/**
 * 片段库：手工设计的道具摆放，赛道由种子从这里挑选拼接。
 * 坐标相对片段起点：s 是片段内里程（米），x 是横向位置（-6..6）。
 * 生成时会随机左右镜像；幼儿模式会把 x 吸附到最近的车道中心。
 */
export type Item =
  | { k: "star"; s: number; x: number; y?: number }
  /** 一串直线星星：从 (s0, x0) 到 (s1, x1)，共 n 颗。 */
  | { k: "line"; s0: number; s1: number; x0: number; x1: number; n: number; y?: number }
  /** 一串弧线星星：以 s 为起点、长 len、最高 h，适合跳跃轨迹。 */
  | { k: "arc"; s: number; x: number; len: number; h: number; n: number }
  | { k: "block"; s: number; x: number }
  | { k: "storm"; s: number; x: number }
  | { k: "rainbow"; s: number; x: number; len: number }
  | { k: "bouncer"; s: number; x: number }
  | { k: "wind"; s: number; len: number; dir: -1 | 1 }
  | { k: "power"; s: number; x: number; p: Power };

export interface Chunk {
  name: string;
  len: number;
  /** 难度 0 / 1 / 2，越往后出现越难的片段。 */
  level: 0 | 1 | 2;
  /** 幼儿模式能否使用（不含必须跳过的障碍和风）。 */
  kid: boolean;
  items: Item[];
}

export const CHUNKS: readonly Chunk[] = [
  {
    name: "中线星河",
    len: 50,
    level: 0,
    kid: true,
    items: [{ k: "line", s0: 0, s1: 45, x0: 0, x1: 0, n: 10 }],
  },
  {
    name: "蛇形星星",
    len: 60,
    level: 0,
    kid: true,
    items: [
      { k: "line", s0: 0, s1: 20, x0: -4, x1: 0, n: 5 },
      { k: "line", s0: 24, s1: 44, x0: 0, x1: 4, n: 5 },
      { k: "line", s0: 48, s1: 58, x0: 4, x1: 4, n: 3 },
    ],
  },
  {
    name: "三选一",
    len: 45,
    level: 0,
    kid: true,
    items: [
      { k: "storm", s: 30, x: -4 },
      { k: "storm", s: 30, x: 4 },
      { k: "line", s0: 5, s1: 40, x0: 0, x1: 0, n: 8 },
    ],
  },
  {
    name: "跳过乌云",
    len: 50,
    level: 0,
    kid: false,
    items: [
      { k: "line", s0: 0, s1: 14, x0: 0, x1: 0, n: 4 },
      { k: "block", s: 25, x: 0 },
      { k: "arc", s: 19, x: 0, len: 12, h: 1.3, n: 5 },
      { k: "line", s0: 34, s1: 48, x0: 0, x1: 0, n: 4 },
    ],
  },
  {
    name: "彩虹大道",
    len: 70,
    level: 0,
    kid: true,
    items: [
      { k: "rainbow", s: 5, x: 0, len: 50 },
      { k: "line", s0: 8, s1: 52, x0: 0, x1: 0, n: 14 },
    ],
  },
  {
    name: "弹上天",
    len: 60,
    level: 1,
    kid: true,
    items: [
      { k: "line", s0: 0, s1: 10, x0: 4, x1: 4, n: 3 },
      { k: "bouncer", s: 16, x: 4 },
      { k: "arc", s: 16, x: 4, len: 20, h: 3.8, n: 9 },
      { k: "storm", s: 30, x: 0 },
    ],
  },
  {
    name: "左右乌云",
    len: 55,
    level: 1,
    kid: false,
    items: [
      { k: "block", s: 12, x: -4 },
      { k: "block", s: 12, x: 0 },
      { k: "line", s0: 2, s1: 22, x0: 4, x1: 4, n: 5 },
      { k: "block", s: 36, x: 4 },
      { k: "block", s: 36, x: 0 },
      { k: "line", s0: 28, s1: 50, x0: -4, x1: -4, n: 5 },
    ],
  },
  {
    name: "雷雨走廊",
    len: 70,
    level: 1,
    kid: true,
    items: [
      { k: "storm", s: 10, x: -4 },
      { k: "storm", s: 10, x: 0 },
      { k: "storm", s: 35, x: 0 },
      { k: "storm", s: 35, x: 4 },
      { k: "storm", s: 60, x: -4 },
      { k: "storm", s: 60, x: 0 },
      { k: "line", s0: 0, s1: 18, x0: 4, x1: 4, n: 4 },
      { k: "line", s0: 22, s1: 44, x0: -4, x1: -4, n: 5 },
      { k: "line", s0: 48, s1: 68, x0: 4, x1: 4, n: 5 },
    ],
  },
  {
    name: "侧风",
    len: 60,
    level: 1,
    kid: false,
    items: [
      { k: "wind", s: 5, len: 40, dir: 1 },
      { k: "line", s0: 5, s1: 45, x0: -3, x1: -3, n: 10 },
      { k: "storm", s: 50, x: 4 },
    ],
  },
  {
    name: "磁铁大礼",
    len: 60,
    level: 1,
    kid: true,
    items: [
      { k: "power", s: 5, x: 0, p: "magnet" },
      { k: "line", s0: 15, s1: 55, x0: -4, x1: -4, n: 8 },
      { k: "line", s0: 15, s1: 55, x0: 4, x1: 4, n: 8 },
      { k: "line", s0: 15, s1: 55, x0: 0, x1: 0, n: 8 },
    ],
  },
  {
    name: "护盾冲刺",
    len: 65,
    level: 2,
    kid: false,
    items: [
      { k: "power", s: 4, x: 0, p: "shield" },
      { k: "block", s: 22, x: -4 },
      { k: "block", s: 22, x: 0 },
      { k: "block", s: 22, x: 4 },
      { k: "arc", s: 16, x: 0, len: 12, h: 1.3, n: 5 },
      { k: "storm", s: 50, x: -4 },
      { k: "storm", s: 50, x: 4 },
      { k: "line", s0: 40, s1: 62, x0: 0, x1: 0, n: 6 },
    ],
  },
  {
    name: "连跳",
    len: 70,
    level: 2,
    kid: false,
    items: [
      { k: "block", s: 15, x: 0 },
      { k: "block", s: 33, x: 0 },
      { k: "block", s: 51, x: 0 },
      { k: "arc", s: 9, x: 0, len: 12, h: 1.3, n: 4 },
      { k: "arc", s: 27, x: 0, len: 12, h: 1.3, n: 4 },
      { k: "arc", s: 45, x: 0, len: 12, h: 1.3, n: 4 },
      { k: "storm", s: 33, x: -4 },
      { k: "storm", s: 33, x: 4 },
    ],
  },
  {
    name: "风中弹跳",
    len: 75,
    level: 2,
    kid: false,
    items: [
      { k: "wind", s: 0, len: 70, dir: -1 },
      { k: "bouncer", s: 12, x: 2 },
      { k: "arc", s: 12, x: 0, len: 20, h: 3.8, n: 8 },
      { k: "block", s: 50, x: -4 },
      { k: "line", s0: 44, s1: 70, x0: 3, x1: 3, n: 6 },
    ],
  },
  {
    name: "彩虹弹跳",
    len: 80,
    level: 2,
    kid: true,
    items: [
      { k: "rainbow", s: 0, x: -4, len: 35 },
      { k: "line", s0: 2, s1: 33, x0: -4, x1: -4, n: 8 },
      { k: "bouncer", s: 42, x: -4 },
      { k: "arc", s: 42, x: -4, len: 20, h: 3.8, n: 8 },
      { k: "storm", s: 60, x: 0 },
      { k: "storm", s: 60, x: 4 },
    ],
  },
];
