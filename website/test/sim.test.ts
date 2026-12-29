import { describe, expect, test } from "bun:test";
import { placeholder } from "../src/questions/placeholder.ts";
import { box, overlaps, overlapX, swept } from "../src/sim/aabb.ts";
import { FIRST_ROW_AT, laneX, STEP } from "../src/sim/config.ts";
import { FixedLoop } from "../src/sim/loop.ts";
import { mulberry32 } from "../src/sim/rng.ts";
import type { QuestionSource, SimEvent, StepInput } from "../src/sim/sim.ts";
import { Sim } from "../src/sim/sim.ts";

/** 固定答案的题库：正确答案永远在 correct 车道。 */
function fixed(correct: number): QuestionSource {
  return {
    next: (_rand, lanes) => ({
      prompt: "q",
      options: Array.from({ length: lanes }, (_, i) => String(i)),
      correct,
    }),
  };
}

function run(sim: Sim, inputs: (i: number) => StepInput, steps: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < steps; i++) {
    sim.step(inputs(i));
    events.push(...sim.events.splice(0));
  }
  return events;
}

describe("rng", () => {
  test("同一种子序列一致，不同种子不同", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const c = mulberry32(43);
    const sa = Array.from({ length: 5 }, a);
    expect(Array.from({ length: 5 }, b)).toEqual(sa);
    expect(Array.from({ length: 5 }, c)).not.toEqual(sa);
    for (const v of sa) expect(v >= 0 && v < 1).toBe(true);
  });
});

describe("aabb", () => {
  test("相交、仅接触、分离", () => {
    const a = box(0, 0, 1, 1);
    expect(overlaps(a, box(1.5, 0, 1, 1))).toBe(true);
    expect(overlaps(a, box(2, 0, 1, 1))).toBe(false);
    expect(overlaps(a, box(0, 3, 1, 1))).toBe(false);
  });

  test("扫掠盒能捕获一步内穿过的薄门", () => {
    const gate = box(0, 10, 1, 0.1);
    // 一步从 9 跳到 11：两端单独看都不相交，扫掠盒相交。
    expect(overlaps(box(0, 9, 0.4, 0.3), gate)).toBe(false);
    expect(overlaps(box(0, 11, 0.4, 0.3), gate)).toBe(false);
    expect(overlaps(swept(0, 0.4, 9, 11, 0.3), gate)).toBe(true);
  });

  test("overlapX 取重叠宽度", () => {
    expect(overlapX(box(0, 0, 1, 1), box(1.5, 0, 1, 1))).toBeCloseTo(0.5);
    expect(overlapX(box(0, 0, 1, 1), box(5, 0, 1, 1))).toBe(0);
  });
});

describe("FixedLoop", () => {
  test("累积不足一步时不推进，alpha 反映剩余比例", () => {
    const loop = new FixedLoop(0.1, 5);
    expect(loop.advance(0.05)).toBe(0);
    expect(loop.alpha).toBeCloseTo(0.5);
    expect(loop.advance(0.06)).toBe(1);
    expect(loop.alpha).toBeCloseTo(0.1);
  });

  test("卡顿后最多追 maxSteps 步，并丢弃积压", () => {
    const loop = new FixedLoop(0.1, 5);
    expect(loop.advance(2)).toBe(5);
    expect(loop.alpha).toBeLessThan(1);
    expect(loop.advance(0)).toBe(0);
  });
});

describe("Sim", () => {
  const script = (i: number): StepInput => ({
    move: i % 97 === 0 ? 1 : i % 61 === 0 ? -1 : 0,
    boost: i % 300 < 120,
  });

  test("确定性：同一种子 + 同一输入序列 → 完全相同的状态和事件", () => {
    const a = new Sim({ seed: 7, lanes: 3, questions: placeholder });
    const b = new Sim({ seed: 7, lanes: 3, questions: placeholder });
    const ea = run(a, script, 3000);
    const eb = run(b, script, 3000);
    expect(b.snapshot()).toEqual(a.snapshot());
    expect(eb.map((e) => e.type)).toEqual(ea.map((e) => e.type));
    expect(a.tick).toBe(3000);
    expect(a.time).toBeCloseTo(3000 * STEP);
  });

  test("不同种子出不同的题", () => {
    const a = new Sim({ seed: 1, lanes: 3, questions: placeholder });
    const b = new Sim({ seed: 2, lanes: 3, questions: placeholder });
    expect(b.rows.map((r) => r.q)).not.toEqual(a.rows.map((r) => r.q));
  });

  test("切道受车道数限制，并发出 laneChange", () => {
    const sim = new Sim({ seed: 1, lanes: 3, questions: fixed(1) });
    sim.events.length = 0;
    const events = run(sim, () => ({ move: 1, boost: false }), 5);
    expect(sim.player.lane).toBe(2);
    expect(events.filter((e) => e.type === "laneChange")).toHaveLength(1);
  });

  test("横移逐步逼近车道中心，不瞬移", () => {
    const sim = new Sim({ seed: 1, lanes: 3, questions: fixed(1) });
    sim.step({ move: -1, boost: false });
    expect(sim.player.x).toBeGreaterThan(laneX(0, 3));
    run(sim, () => ({ move: 0, boost: false }), 60);
    expect(sim.player.x).toBe(laneX(0, 3));
  });

  test("穿对门：加连击、加分", () => {
    const sim = new Sim({ seed: 1, lanes: 3, questions: fixed(1) });
    const events = run(sim, () => ({ move: 0, boost: false }), 60 * 6);
    const pass = events.filter((e) => e.type === "gatePass");
    expect(sim.distance).toBeGreaterThan(FIRST_ROW_AT);
    expect(pass.length).toBeGreaterThan(0);
    expect(events.some((e) => e.type === "gateWrong")).toBe(false);
    expect(sim.streak).toBe(pass.length);
    expect(sim.score).toBeGreaterThan(0);
  });

  test("穿错门：清空连击并减速", () => {
    const sim = new Sim({ seed: 1, lanes: 3, questions: fixed(0) });
    let wrongAt = -1;
    for (let i = 0; i < 60 * 6 && wrongAt < 0; i++) {
      sim.step({ move: 0, boost: false });
      if (sim.events.splice(0).some((e) => e.type === "gateWrong")) wrongAt = i;
    }
    expect(wrongAt).toBeGreaterThan(0);
    expect(sim.streak).toBe(0);
    const before = sim.speed;
    run(sim, () => ({ move: 0, boost: false }), 20);
    expect(sim.speed).toBeLessThan(before);
  });

  test("每排门只判定一次，身后的门会回收", () => {
    const sim = new Sim({ seed: 3, lanes: 2, questions: placeholder });
    const events = run(sim, () => ({ move: 0, boost: true }), 60 * 20);
    const hits = events.filter((e) => e.type === "gatePass" || e.type === "gateWrong");
    const ids = hits.map((e) => ("row" in e ? e.row.id : 0));
    expect(new Set(ids).size).toBe(ids.length);
    expect(events.some((e) => e.type === "rowDespawn")).toBe(true);
    for (const r of sim.rows) expect(r.at).toBeGreaterThan(sim.distance - 20);
  });
});
