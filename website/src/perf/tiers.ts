export type TierName = "high" | "mid" | "lite";

export interface Tier {
  name: TierName;
  /** 本档允许的 DPR 区间。实际 DPR 还会被设备 DPR 限制。 */
  dprMax: number;
  dprMin: number;
  /** 场景渲染目标的 MSAA 采样数。 */
  msaa: number;
  /** Bloom 降采样层数。 */
  bloomLevels: number;
  /** 粒子上限。 */
  particles: number;
  /** 是否画速度线。 */
  speedLines: boolean;
}

export const TIERS: Record<TierName, Tier> = {
  high: {
    name: "high",
    dprMax: 2,
    dprMin: 1.5,
    msaa: 4,
    bloomLevels: 5,
    particles: 384,
    speedLines: true,
  },
  mid: {
    name: "mid",
    dprMax: 1.5,
    dprMin: 1,
    msaa: 2,
    bloomLevels: 4,
    particles: 192,
    speedLines: true,
  },
  lite: {
    name: "lite",
    dprMax: 1,
    dprMin: 0.75,
    msaa: 0,
    bloomLevels: 3,
    particles: 64,
    speedLines: false,
  },
};

/** 从高到低。 */
export const TIER_ORDER: readonly TierName[] = ["high", "mid", "lite"];

export function isTierName(v: unknown): v is TierName {
  return v === "high" || v === "mid" || v === "lite";
}
