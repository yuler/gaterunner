import type { Power } from "./entities.ts";
import type { RunTuning } from "./runner.ts";
import { quizStarRequired } from "./tuning.ts";

export type LevelId = 1 | 2 | 3 | 4 | 5 | 6;

export type Rgb = readonly [number, number, number];

export interface LevelTheme {
  /** 天空 shader 配色（线性空间 RGB）。 */
  zenith: Rgb;
  horizon: Rgb;
  below: Rgb;
  sun: Rgb;
  cloudTint: Rgb;
  /** 雾色与护栏霓虹色（线性空间 RGB）。 */
  fog: Rgb;
  rail: Rgb;
  /** UI 选关卡片的渐变主题色（CSS 十六进制）。 */
  cardFrom: string;
  cardTo: string;
  cardShadow: string;
}

export interface LevelFeature {
  icon: string;
  name: string;
  tip: string;
}

export interface LevelDef {
  id: LevelId;
  name: string;
  subtitle: string;
  /** 固定地形种子，让每关地形与大金星位置可背板重玩。 */
  seed: number;
  gates: number;
  length: { g4: number; kid: number };
  speed: { g4: readonly [number, number]; kid: readonly [number, number] };
  maxChunkLevel: 0 | 1 | 2;
  /** 本关允许生成的片段标签。 */
  tags: readonly string[];
  /** 本关主打片段标签（生成时权重更高）。 */
  featuredTags: readonly string[];
  /** 本关允许出现的增益道具（道具泡泡 / 宝箱 / 大门奖励）。 */
  powers: readonly Power[];
  /** 本关新引入的道具或机关说明。 */
  newFeatures: readonly LevelFeature[];
  theme: LevelTheme;
}

export const LEVELS: readonly LevelDef[] = [
  {
    id: 1,
    name: "晨曦云原",
    subtitle: "清晨暖阳 · 收集 3 颗大金星",
    seed: 101,
    gates: 3,
    length: { g4: 950, kid: 700 },
    speed: { g4: [11, 15], kid: [8, 8] },
    maxChunkLevel: 0,
    tags: ["base"],
    featuredTags: ["base"],
    powers: ["magnet", "shield"],
    newFeatures: [{ icon: "star", name: "大金星", tip: "每关藏着 3 颗大金星，集齐拿满星！" }],
    theme: {
      zenith: [0.16, 0.34, 0.82],
      horizon: [0.98, 0.72, 0.64],
      below: [0.58, 0.56, 0.84],
      sun: [1.0, 0.84, 0.62],
      cloudTint: [1.05, 0.99, 1.0],
      fog: [0.92, 0.74, 0.76],
      rail: [1.4, 1.9, 3.2],
      cardFrom: "#9ad6ff",
      cardTo: "#5b9dff",
      cardShadow: "#3568c4",
    },
  },
  {
    id: 2,
    name: "彩虹晴空",
    subtitle: "穿越加速光环 · 双倍星光爆发",
    seed: 202,
    gates: 4,
    length: { g4: 1150, kid: 850 },
    speed: { g4: [12, 17], kid: [8, 8.5] },
    maxChunkLevel: 1,
    tags: ["base", "ring", "double"],
    featuredTags: ["ring", "double"],
    powers: ["magnet", "shield", "double"],
    newFeatures: [
      { icon: "ring", name: "加速光环", tip: "穿过光环瞬间冲刺加分" },
      { icon: "double", name: "双倍星光", tip: "10 秒内吃星得分翻倍" },
    ],
    theme: {
      zenith: [0.1, 0.44, 0.92],
      horizon: [0.68, 0.92, 1.0],
      below: [0.46, 0.76, 0.96],
      sun: [1.05, 0.95, 0.75],
      cloudTint: [1.08, 1.06, 1.08],
      fog: [0.74, 0.88, 0.98],
      rail: [0.8, 2.4, 2.8],
      cardFrom: "#7be8d0",
      cardTo: "#34b89c",
      cardShadow: "#1e7c69",
    },
  },
  {
    id: 3,
    name: "糖果云海",
    subtitle: "跳上高空云平台 · 撞开神秘宝箱",
    seed: 303,
    gates: 4,
    length: { g4: 1350, kid: 950 },
    speed: { g4: [13, 18.5], kid: [8.5, 9] },
    maxChunkLevel: 1,
    tags: ["base", "ring", "double", "chest", "platform"],
    featuredTags: ["chest", "platform"],
    powers: ["magnet", "shield", "double"],
    newFeatures: [
      { icon: "chest", name: "神秘宝箱", tip: "撞开爆出一大波星星与道具" },
      { icon: "cloud", name: "高空云平台", tip: "跳上悬空云道安全吃大星" },
    ],
    theme: {
      zenith: [0.46, 0.28, 0.78],
      horizon: [1.0, 0.64, 0.84],
      below: [0.78, 0.56, 0.9],
      sun: [1.05, 0.84, 0.92],
      cloudTint: [1.08, 0.94, 1.05],
      fog: [0.95, 0.7, 0.86],
      rail: [2.8, 1.1, 2.2],
      cardFrom: "#ffb3da",
      cardTo: "#f265ad",
      cardShadow: "#b53678",
    },
  },
  {
    id: 4,
    name: "疾风峡谷",
    subtitle: "躲避巡逻乌云 · 火箭无敌破障",
    seed: 404,
    gates: 5,
    length: { g4: 1500, kid: 1050 },
    speed: { g4: [14, 20], kid: [8.5, 9.5] },
    maxChunkLevel: 2,
    tags: ["base", "ring", "double", "chest", "platform", "patrol", "rocket"],
    featuredTags: ["patrol", "rocket"],
    powers: ["magnet", "shield", "double", "rocket"],
    newFeatures: [
      { icon: "rocket", name: "火箭冲刺", tip: "无敌高速撞碎前方所有障碍" },
      { icon: "cloud", name: "巡逻乌云", tip: "左右飘动，预判走位绕开它" },
    ],
    theme: {
      zenith: [0.1, 0.34, 0.62],
      horizon: [0.58, 0.86, 0.88],
      below: [0.34, 0.56, 0.72],
      sun: [0.92, 0.98, 1.0],
      cloudTint: [0.96, 1.04, 1.08],
      fog: [0.64, 0.82, 0.88],
      rail: [0.9, 2.6, 2.2],
      cardFrom: "#7ad6ff",
      cardTo: "#2d8fd8",
      cardShadow: "#1b5e96",
    },
  },
  {
    id: 5,
    name: "落日雷原",
    subtitle: "看准落雷预警 · 羽毛轻盈滑翔",
    seed: 505,
    gates: 5,
    length: { g4: 1650, kid: 1150 },
    speed: { g4: [15, 21.5], kid: [9, 10] },
    maxChunkLevel: 2,
    tags: [
      "base",
      "ring",
      "double",
      "chest",
      "platform",
      "patrol",
      "rocket",
      "lightning",
      "feather",
    ],
    featuredTags: ["lightning", "feather"],
    powers: ["magnet", "shield", "double", "rocket", "feather"],
    newFeatures: [
      { icon: "bolt", name: "间歇落雷", tip: "地面亮黄圈后落雷，看时机通过" },
      { icon: "feather", name: "羽毛滑翔", tip: "空中按住跳跃键缓降滑翔" },
    ],
    theme: {
      zenith: [0.24, 0.14, 0.42],
      horizon: [1.02, 0.48, 0.28],
      below: [0.58, 0.28, 0.44],
      sun: [1.15, 0.62, 0.28],
      cloudTint: [1.05, 0.8, 0.72],
      fog: [0.88, 0.48, 0.4],
      rail: [3.0, 1.5, 0.6],
      cardFrom: "#ffbe73",
      cardTo: "#eb6f38",
      cardShadow: "#a84418",
    },
  },
  {
    id: 6,
    name: "极光星海",
    subtitle: "终极云端考验 · 全道具综合冲刺",
    seed: 606,
    gates: 6,
    length: { g4: 1800, kid: 1250 },
    speed: { g4: [16, 23], kid: [9, 10.5] },
    maxChunkLevel: 2,
    tags: [
      "base",
      "ring",
      "double",
      "chest",
      "platform",
      "patrol",
      "rocket",
      "lightning",
      "feather",
    ],
    featuredTags: ["ring", "platform", "rocket", "lightning", "chest"],
    powers: ["magnet", "shield", "double", "rocket", "feather"],
    newFeatures: [{ icon: "trophy", name: "全道具综合", tip: "善用火箭、光环与云平台冲刺满分！" }],
    theme: {
      zenith: [0.06, 0.08, 0.28],
      horizon: [0.24, 0.72, 0.74],
      below: [0.22, 0.16, 0.48],
      sun: [0.7, 0.95, 1.15],
      cloudTint: [0.78, 0.96, 1.08],
      fog: [0.24, 0.44, 0.62],
      rail: [1.2, 2.8, 2.6],
      cardFrom: "#a68cff",
      cardTo: "#5b3fc8",
      cardShadow: "#37218c",
    },
  },
];

export function getLevel(id: number): LevelDef {
  return LEVELS.find((l) => l.id === id) ?? (LEVELS[0] as LevelDef);
}

/** 构造关卡对应的 RunTuning。 */
export function levelTuning(level: LevelDef, kid: boolean): RunTuning {
  const [speedStart, speedEnd] = kid ? level.speed.kid : level.speed.g4;
  const powers = kid ? level.powers.filter((p) => p !== "feather") : level.powers;
  return {
    length: kid ? level.length.kid : level.length.g4,
    kid,
    speedStart,
    speedEnd,
    gates: level.gates,
    maxChunkLevel: level.maxChunkLevel,
    tags: level.tags,
    featuredTags: level.featuredTags,
    powers,
    bigStars: 3,
  };
}

export interface LevelRating {
  stars: 0 | 1 | 2 | 3;
  cleared: boolean;
  quizOk: boolean;
  allBigStars: boolean;
  quizRequired: number;
}

/** 3 星评定：通关(1★) + 答题≥75%(1★) + 收齐 3 颗大金星(1★)。 */
export function rateLevel(opts: {
  cleared: boolean;
  gatesOk: number;
  gatesTotal: number;
  bigStars: number;
  bigStarsTotal?: number;
}): LevelRating {
  const quizRequired = quizStarRequired(opts.gatesTotal);
  const quizOk = opts.gatesOk >= quizRequired;
  const allBigStars = opts.bigStars >= (opts.bigStarsTotal ?? 3);
  const count = (opts.cleared ? 1 : 0) + (quizOk ? 1 : 0) + (allBigStars ? 1 : 0);
  return {
    stars: count as 0 | 1 | 2 | 3,
    cleared: opts.cleared,
    quizOk,
    allBigStars,
    quizRequired,
  };
}
