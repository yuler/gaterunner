import { TIER_ORDER, TIERS, type TierName } from "./tiers.ts";

export interface Quality {
  tier: TierName;
  dpr: number;
}

export interface GovernorOptions {
  /** 设备 DPR（window.devicePixelRatio）。 */
  deviceDpr: number;
  /** 每帧预算（毫秒），默认 60fps。 */
  budgetMs?: number;
  /** 统计窗口长度（毫秒）。 */
  windowMs?: number;
  /** p90 超过 budget × downRatio 时降级。 */
  downRatio?: number;
  /** p90 不超过 budget × upRatio 视为“稳定达标”。 */
  upRatio?: number;
  /** 连续稳定多久才尝试升级（毫秒）。 */
  upHoldMs?: number;
  /** 每局最多升级几次。 */
  maxUpgrades?: number;
  /** 每次调整 DPR 的步长。 */
  dprStep?: number;
}

/** 超过这个间隔的帧视为切后台或断点，不计入统计。 */
const GAP_MS = 250;

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx] as number;
}

/**
 * 动态降级状态机：只依赖传入的帧耗时和时间戳，便于测试。
 *
 * - 每个窗口结束时算一次 p90。超预算 20% 就下调 DPR 一步；
 *   DPR 到了本档下限后，再降一档。
 * - rAF 帧间隔受垂直同步限制，无法直接看出“余量”，所以升级条件是：
 *   连续 upHoldMs 稳定达标后试升一步，每局最多 maxUpgrades 次，避免来回跳。
 */
export class Governor {
  quality: Quality;
  readonly budgetMs: number;
  private readonly o: Required<Omit<GovernorOptions, "budgetMs">>;
  private samples: number[] = [];
  private windowStart = -1;
  private calmSince = -1;
  private upgrades = 0;
  lastP90 = 0;

  constructor(initial: TierName, opts: GovernorOptions) {
    this.budgetMs = opts.budgetMs ?? 1000 / 60;
    this.o = {
      deviceDpr: opts.deviceDpr,
      windowMs: opts.windowMs ?? 2000,
      downRatio: opts.downRatio ?? 1.2,
      upRatio: opts.upRatio ?? 1.05,
      upHoldMs: opts.upHoldMs ?? 10000,
      maxUpgrades: opts.maxUpgrades ?? 1,
      dprStep: opts.dprStep ?? 0.25,
    };
    this.quality = { tier: initial, dpr: Math.min(opts.deviceDpr, TIERS[initial].dprMax) };
  }

  /** 新开一局：重置升级次数和统计。 */
  newRun(): void {
    this.upgrades = 0;
    this.reset();
  }

  /** 喂一帧的耗时。画质需要变化时返回新值，否则返回 null。 */
  sample(frameMs: number, nowMs: number): Quality | null {
    if (frameMs > GAP_MS) {
      this.reset();
      return null;
    }
    if (this.windowStart < 0) this.windowStart = nowMs;
    this.samples.push(frameMs);
    if (nowMs - this.windowStart < this.o.windowMs) return null;

    const windowStart = this.windowStart;
    const p90 = percentile(this.samples, 0.9);
    this.lastP90 = p90;
    this.samples = [];
    this.windowStart = nowMs;

    if (p90 > this.budgetMs * this.o.downRatio) {
      this.calmSince = -1;
      return this.downgrade();
    }
    if (p90 <= this.budgetMs * this.o.upRatio) {
      if (this.calmSince < 0) this.calmSince = windowStart;
      if (nowMs - this.calmSince >= this.o.upHoldMs && this.upgrades < this.o.maxUpgrades) {
        this.calmSince = -1;
        const q = this.upgrade();
        if (q) this.upgrades++;
        return q;
      }
      return null;
    }
    this.calmSince = -1;
    return null;
  }

  private reset(): void {
    this.samples = [];
    this.windowStart = -1;
    this.calmSince = -1;
  }

  private downgrade(): Quality | null {
    const { tier, dpr } = this.quality;
    const t = TIERS[tier];
    const next = round(dpr - this.o.dprStep);
    if (next >= t.dprMin) return this.set(tier, next);
    const idx = TIER_ORDER.indexOf(tier);
    const lower = TIER_ORDER[idx + 1];
    if (!lower) {
      // 已是最低档：降到本档下限为止。
      return dpr > t.dprMin ? this.set(tier, t.dprMin) : null;
    }
    return this.set(lower, Math.min(dpr, TIERS[lower].dprMax));
  }

  private upgrade(): Quality | null {
    const { tier, dpr } = this.quality;
    const cap = Math.min(TIERS[tier].dprMax, this.o.deviceDpr);
    const next = round(dpr + this.o.dprStep);
    if (next <= cap) return this.set(tier, next);
    const idx = TIER_ORDER.indexOf(tier);
    const higher = idx > 0 ? TIER_ORDER[idx - 1] : undefined;
    if (!higher) return null;
    const h = TIERS[higher];
    return this.set(higher, Math.min(this.o.deviceDpr, h.dprMax, Math.max(dpr, h.dprMin)));
  }

  private set(tier: TierName, dpr: number): Quality | null {
    if (tier === this.quality.tier && dpr === this.quality.dpr) return null;
    this.quality = { tier, dpr };
    return this.quality;
  }
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}
