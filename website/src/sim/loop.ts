import { MAX_STEPS, STEP } from "./tuning.ts";

/**
 * 固定步长累加器。每帧把真实耗时喂进来，返回本帧该走几步 sim；
 * 剩余不足一步的时间留到下一帧，alpha 用于在上一步和当前步之间插值渲染。
 */
export class FixedLoop {
  private acc = 0;

  constructor(
    readonly step = STEP,
    readonly maxSteps = MAX_STEPS,
  ) {}

  advance(dtSeconds: number): number {
    this.acc += Math.max(0, dtSeconds);
    let n = 0;
    while (this.acc >= this.step && n < this.maxSteps) {
      this.acc -= this.step;
      n++;
    }
    // 追不上时丢弃积压时间，宁可慢放也不卡死。
    if (n === this.maxSteps && this.acc >= this.step) this.acc %= this.step;
    return n;
  }

  /** [0, 1)：当前渲染时刻在两步之间的位置。 */
  get alpha(): number {
    return this.acc / this.step;
  }
}
