import { describe, expect, test } from "bun:test";
import { COUNTDOWN, ENDING, Flow, type FlowSignal } from "../src/game/flow.ts";
import { stars } from "../src/game/modes.ts";
import { FixedLoop } from "../src/sim/loop.ts";
import { NO_INPUT } from "../src/sim/runner.ts";
import { runner } from "./helpers.ts";

function tickFor(flow: Flow, seconds: number, dt = 1 / 60): FlowSignal[] {
  const out: FlowSignal[] = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) out.push(...flow.update(dt));
  return out;
}

describe("Flow", () => {
  test("倒计时 3、2、1 后开跑；倒计时期间不推进 sim", () => {
    const f = new Flow();
    expect(f.start()).toEqual({ type: "count", n: 3 });
    expect(f.simulating).toBe(false);
    const sig = tickFor(f, COUNTDOWN + 0.05);
    expect(sig).toEqual([{ type: "count", n: 2 }, { type: "count", n: 1 }, { type: "go" }]);
    expect(f.phase).toBe("running");
    expect(f.simulating).toBe(true);
  });

  test("暂停回到暂停前的阶段（包括倒计时和答题弹窗）", () => {
    const f = new Flow();
    f.start();
    tickFor(f, 1);
    expect(f.pause()).toBe(true);
    expect(f.phase).toBe("paused");
    expect(tickFor(f, 10)).toEqual([]);
    expect(f.resume()).toBe(true);
    expect(f.phase).toBe("countdown");

    tickFor(f, COUNTDOWN);
    expect(f.phase).toBe("running");
    expect(f.enterQuiz()).toBe(true);
    expect(f.phase).toBe("quiz");
    expect(f.simulating).toBe(false);
    expect(f.pause()).toBe(true);
    expect(f.phase).toBe("paused");
    expect(f.resume()).toBe(true);
    expect(f.phase).toBe("quiz");
    expect(f.exitQuiz()).toBe(true);
    expect(f.phase).toBe("running");
    expect(f.simulating).toBe(true);
  });

  test("菜单和结算页不能暂停", () => {
    const f = new Flow();
    expect(f.pause()).toBe(false);
    expect(f.resume()).toBe(false);
  });

  test("跑完后继续跑一小段再出结算页", () => {
    const f = new Flow();
    f.start();
    tickFor(f, COUNTDOWN + 0.05);
    f.runEnded();
    expect(f.phase).toBe("ending");
    expect(f.simulating).toBe(true);
    expect(tickFor(f, ENDING + 0.05)).toEqual([{ type: "results" }]);
    expect(f.phase).toBe("results");
    expect(f.simulating).toBe(false);
  });

  test("暂停期间 sim 不推进（按 Game 的推进规则）", () => {
    const f = new Flow();
    const sim = runner([]);
    const loop = new FixedLoop();
    const frame = (dt: number) => {
      f.update(dt);
      if (!f.simulating) return;
      const n = loop.advance(dt);
      for (let i = 0; i < n; i++) sim.step(NO_INPUT);
    };
    f.start();
    for (let i = 0; i < 60 * 4; i++) frame(1 / 60);
    const before = sim.snapshot();
    f.pause();
    for (let i = 0; i < 60 * 5; i++) frame(1 / 60);
    expect(sim.snapshot()).toEqual(before);
    f.resume();
    frame(1 / 30);
    expect(sim.tick).toBeGreaterThan(before.tick);
  });
});

describe("stars", () => {
  test("≥80% 三颗，≥50% 两颗，其余一颗", () => {
    expect(stars(10, 10)).toBe(3);
    expect(stars(8, 10)).toBe(3);
    expect(stars(5, 10)).toBe(2);
    expect(stars(4, 10)).toBe(1);
    expect(stars(0, 0)).toBe(3);
  });
});
