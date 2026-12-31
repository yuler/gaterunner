import { describe, expect, test } from "bun:test";
import { MODES } from "../src/game/modes.ts";
import { contentFor } from "../src/questions/placeholder.ts";
import { box, overlaps, swept } from "../src/sim/aabb.ts";
import { FixedLoop } from "../src/sim/loop.ts";
import { mulberry32 } from "../src/sim/rng.ts";
import { NO_INPUT, type RunInput, Runner } from "../src/sim/runner.ts";
import {
  BOUNCE_V,
  FALL_MULT,
  GATE_FAST_BONUS,
  GATE_FAST_STARS,
  GATE_POINTS,
  GATE_SAFE_AFTER,
  GATE_SAFE_BEFORE,
  GATE_TRIGGER_DIST,
  GATE_WRONG_STUMBLE_T,
  GRAVITY,
  JUMP_V,
  LANES,
  laneX,
  PLAYER_HX,
  SIDE_SPEED,
  TRACK_HALF,
} from "../src/sim/tuning.ts";
import { ent, FLAT, play, runner, runTo, types } from "./helpers.ts";

const hold = (over: Partial<RunInput>): RunInput => ({ ...NO_INPUT, ...over });
/** 跳跃：按住 holdSec 秒后松开。 */
const jumpFor = (startTick: number, holdSec: number) => (tick: number) =>
  hold({ jump: tick >= startTick && tick < startTick + holdSec * 120 });

function apex(r: Runner, input: (tick: number) => RunInput, seconds = 2): number {
  let top = 0;
  for (let i = 0; i < seconds * 120; i++) {
    r.step(input(r.tick));
    r.events.length = 0;
    top = Math.max(top, r.y);
  }
  return top;
}

describe("基础", () => {
  test("rng 与 aabb", () => {
    expect(Array.from({ length: 3 }, mulberry32(42))).toEqual(
      Array.from({ length: 3 }, mulberry32(42)),
    );
    const a = box(0, 0, 0, 1, 1, 1);
    expect(overlaps(a, box(0, 0, 0.5, 1, 1, 1))).toBe(true);
    expect(overlaps(a, box(0, 0, 1, 1, 1, 1))).toBe(false); // 仅接触
    // 一步跨过薄物体：两端都不相交，扫掠盒相交。
    const thin = box(0, 10, 0, 1, 0.1, 1);
    expect(overlaps(box(0, 9, 0, 0.4, 0.3, 1), thin)).toBe(false);
    expect(overlaps(swept(0, 9, 11, 0, 0.4, 0.3, 1), thin)).toBe(true);
  });

  test("FixedLoop 卡顿后最多追 maxSteps 步", () => {
    const loop = new FixedLoop(0.1, 5);
    expect(loop.advance(0.05)).toBe(0);
    expect(loop.alpha).toBeCloseTo(0.5);
    expect(loop.advance(2)).toBe(5);
    expect(loop.alpha).toBeLessThan(1);
  });
});

describe("跳跃物理", () => {
  test("按住跳：最高点 ≈ v²/2g ≈ 1.56 米", () => {
    const r = runner([]);
    expect(apex(r, jumpFor(0, 1))).toBeCloseTo((JUMP_V * JUMP_V) / (2 * GRAVITY), 1);
  });

  test("轻点跳明显更低（松开提前下落）", () => {
    const full = apex(runner([]), jumpFor(0, 1));
    const short = apex(runner([]), jumpFor(0, 0.05));
    expect(short).toBeLessThan(full * 0.6);
    expect(short).toBeGreaterThan(0.3);
  });

  test("下落比上升快（下落重力 ×1.6）", () => {
    const r = runner([]);
    let up = 0;
    let down = 0;
    for (let i = 0; i < 240; i++) {
      r.step(hold({ jump: true }));
      r.events.length = 0;
      if (!r.grounded) r.vy > 0 ? up++ : down++;
    }
    expect(FALL_MULT).toBeGreaterThan(1);
    expect(down).toBeLessThan(up);
  });

  test("按住不放不会连跳；落地前 0.1 秒内按跳会在落地时起跳（跳跃缓冲）", () => {
    const r = runner([]);
    const ev = play(r, 2, hold({ jump: true }));
    expect(types(ev).filter((t) => t === "jump")).toHaveLength(1);

    const b = runner([]);
    play(b, 0.02, hold({ jump: true }));
    // 松开，等到快落地时再按。
    while (!(b.vy < 0 && b.y < 0.25)) {
      b.step(NO_INPUT);
      b.events.length = 0;
    }
    const after = play(b, 0.3, hold({ jump: true }));
    expect(types(after)).toContain("land");
    expect(types(after)).toContain("jump");
  });

  test("幼儿模式不能跳", () => {
    const r = runner([], { ...FLAT, kid: true });
    expect(types(play(r, 1, hold({ jump: true })))).not.toContain("jump");
    expect(r.y).toBe(0);
  });
});

describe("横向移动", () => {
  test("满舵速度 SIDE_SPEED，撞墙停住", () => {
    const r = runner([]);
    play(r, 0.5, hold({ steer: 1 }));
    expect(r.vx).toBeCloseTo(SIDE_SPEED, 5);
    play(r, 2, hold({ steer: 1 }));
    expect(r.x).toBeCloseTo(TRACK_HALF - PLAYER_HX, 5);
    expect(r.vx).toBe(0);
  });

  test("有惯性：松手后不是瞬间停下", () => {
    const r = runner([]);
    play(r, 0.4, hold({ steer: 1 }));
    r.step(NO_INPUT);
    expect(r.vx).toBeGreaterThan(0);
    play(r, 0.5);
    expect(r.vx).toBe(0);
  });

  test("空中横向控制更弱", () => {
    const ground = runner([]);
    play(ground, 0.05, hold({ steer: 1 }));
    const air = runner([]);
    play(air, 0.01, hold({ jump: true }));
    const v0 = air.vx;
    play(air, 0.05, hold({ steer: 1, jump: true }));
    expect(air.vx - v0).toBeLessThan(ground.vx);
  });

  test("触屏目标位置：平滑靠近并停在目标", () => {
    const r = runner([]);
    play(r, 1.5, hold({ targetX: 3 }));
    expect(r.x).toBeCloseTo(3, 1);
  });

  test("幼儿模式按一下换一条车道", () => {
    const r = runner([], { ...FLAT, kid: true });
    let first = true;
    const ev = play(r, 1, () => {
      const lane = first ? 1 : 0;
      first = false;
      return hold({ lane });
    });
    expect(types(ev)).toContain("laneChange");
    expect(r.x).toBeCloseTo(laneX(LANES - 1), 2);
  });
});

describe("道具与障碍", () => {
  test("星星：吃到加分、连击；同一颗只吃一次", () => {
    const r = runner([ent("star", 20), ent("star", 22), ent("star", 24, 4)]);
    const ev = runTo(r, 30);
    expect(types(ev).filter((t) => t === "star")).toHaveLength(2);
    expect(r.stars).toBe(2);
    expect(r.combo).toBe(2);
  });

  test("乌云墩：不跳会绊倒并减速，跳过去没事", () => {
    const r = runner([ent("block", 30)]);
    const ev = runTo(r, 40);
    expect(types(ev)).toContain("hit");
    expect(r.speed).toBeLessThan(FLAT.speedStart);

    const j = runner([ent("block", 30)]);
    runTo(j, 27);
    const ev2 = runTo(j, 40, hold({ jump: true }));
    expect(types(ev2)).toContain("jump");
    expect(types(ev2)).not.toContain("hit");
  });

  test("雷雨云：跳也跳不过，只能绕开", () => {
    const r = runner([ent("storm", 30)]);
    runTo(r, 27);
    expect(types(runTo(r, 40, hold({ jump: true })))).toContain("hit");

    const side = runner([ent("storm", 30)]);
    expect(types(runTo(side, 40, hold({ targetX: 4 })))).not.toContain("hit");
  });

  test("弹弹云：弹到约 v²/2g ≈ 4.3 米", () => {
    const r = runner([ent("bouncer", 20)]);
    runTo(r, 18);
    const top = apex(r, () => NO_INPUT, 2);
    expect(top).toBeGreaterThan(((BOUNCE_V * BOUNCE_V) / (2 * GRAVITY)) * 0.9);
  });

  test("护盾挡一次撞击", () => {
    const r = runner([
      ent("power", 10, 0, { power: "shield" }),
      ent("block", 30),
      ent("block", 60),
    ]);
    const ev = types(runTo(r, 70));
    expect(ev).toContain("shieldBreak");
    expect(ev.filter((t) => t === "hit")).toHaveLength(1);
  });

  test("磁铁吸到旁边车道的星星", () => {
    const stars = [ent("star", 30, 2.5), ent("star", 32, -2.5)];
    const plain = runner(stars.map((s) => ({ ...s })));
    runTo(plain, 40);
    expect(plain.stars).toBe(0);

    const m = runner([ent("power", 10, 0, { power: "magnet" }), ...stars]);
    runTo(m, 40);
    expect(m.stars).toBe(2);
  });

  test("彩虹桥加速；风团把人推向一侧", () => {
    const r = runner([ent("rainbow", 40, 0, { hx: 1.4, hs: 20, h: 0.3 })]);
    const ev = runTo(r, 55);
    expect(types(ev)).toContain("rainbow");
    expect(r.speed).toBeGreaterThan(FLAT.speedStart * 1.2);

    const w = runner([ent("wind", 40, 0, { hx: 6, hs: 30, h: 4, dir: 1 })]);
    runTo(w, 60);
    expect(w.x).toBeGreaterThan(1);
  });
});

describe("题目", () => {
  test("答案泡泡：对的加 20 分，错的清连击并记入错题", () => {
    const r = runner([
      ent("star", 10),
      ent("bubble", 20, 0, { label: "A", ok: true, segment: 0 }),
      ent("bubble", 40, 0, { label: "B", ok: false, segment: 0 }),
    ]);
    const ev = types(runTo(r, 50));
    expect(ev).toContain("bubbleGood");
    expect(ev).toContain("bubbleBad");
    expect(r.bubblesOk).toBe(1);
    expect(r.combo).toBe(0);
    expect(r.misses.map((m) => m.label)).toEqual(["B"]);
  });

  test("云端问答大门：跑到门前停住弹题，答对加分+冲刺+道具，答错清连击+减速不扣分", () => {
    const q = { prompt: "?", options: ["0", "1", "2", "3"], correct: 2 };
    const r = runner([ent("gate", 40, 0, { q, hit: -1, h: 4.8 })]);
    const ev = types(play(r, 4));
    expect(ev).toContain("gateAhead");
    expect(ev).toContain("gateQuiz");
    expect(r.activeGate?.q).toEqual(q);
    expect(r.distance).toBeCloseTo(40 - GATE_TRIGGER_DIST, 3);
    // 未作答前不再前进。
    const stoppedAt = r.distance;
    play(r, 1);
    expect(r.distance).toBe(stoppedAt);

    // 快答答对：+100 + 快答奖励 + 冲刺 + 随机道具（磁铁或护盾）。
    const res = r.answerGate(2, true);
    expect(res?.ok).toBe(true);
    expect(r.activeGate).toBeNull();
    expect(r.score).toBe(GATE_POINTS + GATE_FAST_BONUS);
    expect(r.stars).toBe(GATE_FAST_STARS);
    expect(r.fastAnswers).toBe(1);
    expect(r.boostT).toBeGreaterThan(0);
    expect(r.shield || r.magnetT > 0).toBe(true);
    expect(types(r.events.splice(0))).toContain("gatePass");

    // 答错：连击清零 + 减速，但不扣已得分数和星星。
    const w = runner([ent("star", 10), ent("gate", 40, 0, { q, hit: -1, h: 4.8 })]);
    play(w, 4);
    const scoreBefore = w.score;
    const starsBefore = w.stars;
    const wrong = w.answerGate(0, false);
    expect(wrong?.ok).toBe(false);
    expect(w.combo).toBe(0);
    expect(w.score).toBe(scoreBefore);
    expect(w.stars).toBe(starsBefore);
    expect(w.stumbleT).toBeGreaterThanOrEqual(GATE_WRONG_STUMBLE_T);
    expect(types(w.events.splice(0))).toContain("gateWrong");
    expect(w.gateAnswers).toEqual([{ q, chosen: 0, ok: false, fast: false }]);
  });

  test("冲过终点结束", () => {
    const r = runner([]);
    const ev = types(runTo(r, 500));
    expect(ev.filter((t) => t === "finish")).toHaveLength(1);
    expect(r.ended).toBe(true);
  });
});

describe("赛道生成与确定性", () => {
  for (const mode of Object.values(MODES)) {
    test(`${mode.name}：完整跑一局，结果由种子和输入完全决定`, () => {
      const make = () =>
        new Runner({
          seed: 77,
          tuning: mode.tuning,
          content: contentFor(mode.id, mode.subjects[0] ?? "all"),
        });
      const script = (tick: number): RunInput => ({
        steer: Math.sin(tick / 90),
        targetX: null,
        jump: tick % 150 < 30,
        lane: tick % 200 === 0 ? 1 : tick % 200 === 100 ? -1 : 0,
      });
      const runFull = (r: Runner) => {
        const out: string[] = [];
        for (let i = 0; i < 400 * 120 && !r.ended; i++) {
          if (r.activeGate?.q) {
            const pick = r.gateAnswers.length % 2 === 0 ? r.activeGate.q.correct : 0;
            r.answerGate(pick, r.gateAnswers.length % 3 === 0);
          }
          r.step(script(r.tick));
          for (const e of r.events.splice(0)) out.push(e.type);
        }
        return out;
      };
      const a = make();
      const b = make();
      expect(b.course).toEqual(a.course);
      const ea = runFull(a);
      const eb = runFull(b);
      expect(b.snapshot()).toEqual(a.snapshot());
      expect(eb).toEqual(ea);
      expect(a.ended).toBe(true);
      expect(ea).toContain("gateQuiz");
    });
  }

  test("赛道结构：排序、5~6 扇问答大门、门前后无障碍安全区、终点", () => {
    const r = new Runner({ seed: 5, tuning: MODES.g4.tuning, content: contentFor("g4", "math") });
    const { entities, segments } = r.course;
    for (let i = 1; i < entities.length; i++) {
      const a = entities[i - 1];
      const b = entities[i];
      if (a && b) expect(b.s - b.hs).toBeGreaterThanOrEqual(a.s - a.hs);
    }
    expect(segments).toHaveLength(0);
    expect(entities.filter((e) => e.kind === "bubble")).toHaveLength(0);
    const gates = entities.filter((e) => e.kind === "gate");
    expect(gates.length).toBeGreaterThanOrEqual(5);
    expect(gates.length).toBeLessThanOrEqual(6);
    for (const g of gates) {
      expect(g.q?.options.length).toBe(4);
      // 大门前后安全区内不能有障碍物。
      for (const e of entities) {
        if (e.kind !== "block" && e.kind !== "storm" && e.kind !== "wind") continue;
        const overlapsSafe =
          e.s + e.hs > g.s - GATE_SAFE_BEFORE && e.s - e.hs < g.s + GATE_SAFE_AFTER;
        expect(overlapsSafe).toBe(false);
      }
    }
    expect(entities.filter((e) => e.kind === "star").length).toBeGreaterThan(150);
    expect(entities.at(-1)?.kind).toBe("finish");
  });

  test("幼儿赛道：没有要跳的乌云墩和风，所有物体都在车道中心", () => {
    const r = new Runner({ seed: 9, tuning: MODES.kid.tuning, content: contentFor("kid", "all") });
    const lanes = [0, 1, 2].map(laneX);
    for (const e of r.course.entities) {
      expect(e.kind === "block" || e.kind === "wind").toBe(false);
      if (e.kind === "star" || e.kind === "storm" || e.kind === "bubble" || e.kind === "power") {
        expect(lanes.some((x) => Math.abs(x - e.x) < 1e-9)).toBe(true);
      }
    }
  });
});
