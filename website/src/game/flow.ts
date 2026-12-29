/**
 * 一局的生命周期状态机（纯逻辑，便于测试）：
 *
 *   menu ──start──▶ countdown ──3 秒──▶ running ──runEnded──▶ ending ──1.2 秒──▶ results
 *                       │                  │
 *                       └──pause──▶ paused ◀┘   （resume 回到暂停前的阶段）
 *
 * 只有 running 和 ending 阶段推进 sim；ending 期间门已答完，主角继续跑一小段再出结算页。
 */
export type Phase = "menu" | "countdown" | "running" | "paused" | "ending" | "results";

export type FlowSignal = { type: "count"; n: number } | { type: "go" } | { type: "results" };

export const COUNTDOWN = 3;
export const ENDING = 1.2;

export class Flow {
  phase: Phase = "menu";
  private countdown = 0;
  private endingT = 0;
  private resumeTo: "countdown" | "running" | "ending" = "running";

  /** sim 是否应该推进。 */
  get simulating(): boolean {
    return this.phase === "running" || this.phase === "ending";
  }

  /** 是否处在一局之中（可暂停）。 */
  get inRun(): boolean {
    return this.phase === "countdown" || this.phase === "running" || this.phase === "ending";
  }

  start(): FlowSignal {
    this.phase = "countdown";
    this.countdown = COUNTDOWN;
    return { type: "count", n: COUNTDOWN };
  }

  pause(): boolean {
    if (!this.inRun) return false;
    this.resumeTo = this.phase as "countdown" | "running" | "ending";
    this.phase = "paused";
    return true;
  }

  resume(): boolean {
    if (this.phase !== "paused") return false;
    this.phase = this.resumeTo;
    return true;
  }

  runEnded(): void {
    if (this.phase === "running") {
      this.phase = "ending";
      this.endingT = ENDING;
    }
  }

  toMenu(): void {
    this.phase = "menu";
  }

  /** 推进计时；返回本帧发生的阶段信号。 */
  update(dt: number): FlowSignal[] {
    const out: FlowSignal[] = [];
    if (this.phase === "countdown") {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown);
      if (this.countdown <= 0) {
        this.phase = "running";
        out.push({ type: "go" });
      } else if (after !== before) {
        out.push({ type: "count", n: after });
      }
    } else if (this.phase === "ending") {
      this.endingT -= dt;
      if (this.endingT <= 0) {
        this.phase = "results";
        out.push({ type: "results" });
      }
    }
    return out;
  }
}
