import { describe, expect, test } from "bun:test";
import { contentFor } from "../src/questions/placeholder.ts";
import { lightningState, patrolX } from "../src/sim/entities.ts";
import { LEVELS, levelTuning, rateLevel } from "../src/sim/levels.ts";
import { NO_INPUT, type RunInput, Runner } from "../src/sim/runner.ts";
import {
  BIGSTAR_POINTS,
  BIGSTAR_STARS,
  CHEST_POINTS,
  CHEST_STARS,
  FEATHER_MAX_FALL,
  LIGHTNING_STRIKE_START,
  LIGHTNING_WARN_START,
  RING_POINTS,
  ROCKET_MULT,
  ROCKET_SMASH_POINTS,
  ROCKET_SMASH_STARS,
} from "../src/sim/tuning.ts";
import { ent, FLAT, play, runner, runTo, types } from "./helpers.ts";

const hold = (over: Partial<RunInput>): RunInput => ({ ...NO_INPUT, ...over });

describe("新增道具与机关", () => {
  test("双倍星光：有效期内吃星星得分翻倍", () => {
    const plain = runner([ent("star", 20), ent("star", 22)]);
    runTo(plain, 30);

    const dbl = runner([
      ent("power", 10, 0, { power: "double" }),
      ent("star", 20),
      ent("star", 22),
    ]);
    runTo(dbl, 30);
    expect(dbl.score).toBe(plain.score * 2);
    expect(dbl.doubleT).toBeGreaterThan(0);
  });

  test("火箭冲刺：高速无敌撞碎障碍并爆星加分", () => {
    const r = runner([
      ent("power", 10, 0, { power: "rocket" }),
      ent("storm", 25),
      ent("block", 35),
    ]);
    const ev = types(runTo(r, 45));
    expect(ev.filter((t) => t === "smash")).toHaveLength(2);
    expect(ev).not.toContain("hit");
    expect(r.hits).toBe(0);
    expect(r.stars).toBe(ROCKET_SMASH_STARS * 2);
    expect(r.score).toBe(ROCKET_SMASH_POINTS * 2);
    expect(r.speed).toBeGreaterThan(FLAT.speedStart * (ROCKET_MULT - 0.2));
  });

  test("羽毛滑翔：空中按住跳跃键下落速度受限且开启滑翔态", () => {
    const r = runner([ent("power", 8, 0, { power: "feather" })]);
    runTo(r, 12);
    expect(r.featherT).toBeGreaterThan(0);
    // 先起跳，再一直按住跳跃键直到落地。
    let sawGlide = false;
    let minVy = 0;
    for (let i = 0; i < 3 * 120; i++) {
      r.step(hold({ jump: true }));
      if (r.gliding) {
        sawGlide = true;
        minVy = Math.min(minVy, r.vy);
      }
      if (sawGlide && r.grounded) break;
    }
    expect(sawGlide).toBe(true);
    expect(minVy).toBeGreaterThanOrEqual(FEATHER_MAX_FALL - 0.01);
  });

  test("关卡大金星、神秘宝箱与加速光环", () => {
    const r = runner([
      ent("bigstar", 18, 0, { bigIndex: 0 }),
      ent("chest", 32, 0),
      ent("ring", 46, 0, { y: 0.2 }),
    ]);
    const ev = types(runTo(r, 60));
    expect(ev).toContain("bigStar");
    expect(ev).toContain("chest");
    expect(ev).toContain("ring");
    expect(r.bigStars).toBe(1);
    expect(r.chests).toBe(1);
    expect(r.rings).toBe(1);
    expect(r.stars).toBe(BIGSTAR_STARS + CHEST_STARS);
    expect(r.score).toBeGreaterThanOrEqual(BIGSTAR_POINTS + CHEST_POINTS + RING_POINTS);
    expect(r.boostT).toBeGreaterThan(0);
  });

  test("高空云平台：跳上去可站稳，走离边缘后下落", () => {
    const plat = ent("platform", 35, 0, { y: 1.1, hx: 2, hs: 15, h: 0.35 });
    const r = runner([plat]);
    runTo(r, 16);
    // 起跳落到平台顶面（y = 1.45）。
    runTo(r, 32, hold({ jump: true }));
    expect(r.grounded).toBe(true);
    expect(r.y).toBeCloseTo(1.45, 2);
    // 继续往前跑离开平台后回到地面。
    runTo(r, 60);
    expect(r.y).toBe(0);
    expect(r.grounded).toBe(true);
  });

  test("巡逻乌云按时间往复移动，间歇落雷仅在落雷期触发碰撞", () => {
    const p = ent("patrol", 30, 0, { baseX: 0, amp: 3, freq: 2, phase: 0 });
    expect(patrolX(p, 0)).toBeCloseTo(0, 5);
    expect(patrolX(p, Math.PI / 4)).toBeCloseTo(3, 5);

    const l = ent("lightning", 30, 0, { phase: 0 });
    expect(lightningState(l, 0.5).state).toBe("safe");
    expect(lightningState(l, LIGHTNING_WARN_START + 0.1).state).toBe("warn");
    expect(lightningState(l, LIGHTNING_STRIKE_START + 0.1).state).toBe("strike");

    // 安全期通过落雷区不绊倒。
    const safeRun = runner([ent("lightning", 15, 0, { phase: 0 })]);
    const evSafe = types(runTo(safeRun, 20));
    expect(evSafe).not.toContain("hit");

    // 落雷期通过落雷区会绊倒。
    const strikeRun = runner([ent("lightning", 15, 0, { phase: LIGHTNING_STRIKE_START - 1.1 })]);
    const evStrike = types(runTo(strikeRun, 20));
    expect(evStrike).toContain("hit");
  });
});

describe("6 关关卡系统", () => {
  test("全部 6 关均可完整生成且包含 3 颗大金星与指定数量大门", () => {
    for (const lvl of LEVELS) {
      for (const kid of [false, true]) {
        const r = new Runner({
          seed: lvl.seed,
          quizSeed: 999,
          tuning: levelTuning(lvl, kid),
          content: contentFor(kid ? "kid" : "g4", kid ? "all" : "math"),
        });
        const gates = r.entities.filter((e) => e.kind === "gate");
        const bigStars = r.entities.filter((e) => e.kind === "bigstar");
        expect(gates).toHaveLength(lvl.gates);
        expect(bigStars).toHaveLength(3);
        expect(r.bigStarsTotal).toBe(3);
        if (kid) {
          expect(r.entities.some((e) => e.kind === "platform" || e.kind === "lightning")).toBe(
            false,
          );
          expect(r.entities.some((e) => e.kind === "power" && e.power === "feather")).toBe(false);
        }
      }
    }
  });

  test("同一关固定地形种子 + 不同抽题种子：地形一致，题目刷新", () => {
    const lvl = LEVELS[2];
    if (!lvl) throw new Error("level 3 missing");
    const tuning = levelTuning(lvl, false);
    const a = new Runner({
      seed: lvl.seed,
      quizSeed: 1001,
      tuning,
      content: contentFor("g4", "math"),
    });
    const b = new Runner({
      seed: lvl.seed,
      quizSeed: 2002,
      tuning,
      content: contentFor("g4", "math"),
    });
    const layout = (r: Runner) =>
      r.entities.map((e) => [e.kind, Math.round(e.s * 10), Math.round(e.x * 10), e.power ?? ""]);
    expect(layout(b)).toEqual(layout(a));
    const promptsA = a.entities.filter((e) => e.kind === "gate").map((e) => e.q?.prompt);
    const promptsB = b.entities.filter((e) => e.kind === "gate").map((e) => e.q?.prompt);
    expect(promptsB).not.toEqual(promptsA);
  });

  test("3 星评定规则：通关 + 答题≥75% + 收齐 3 颗大金星", () => {
    expect(rateLevel({ cleared: true, gatesOk: 2, gatesTotal: 3, bigStars: 3 }).stars).toBe(3);
    expect(rateLevel({ cleared: true, gatesOk: 1, gatesTotal: 3, bigStars: 3 }).stars).toBe(2);
    expect(rateLevel({ cleared: true, gatesOk: 3, gatesTotal: 4, bigStars: 2 }).stars).toBe(2);
    expect(rateLevel({ cleared: true, gatesOk: 2, gatesTotal: 4, bigStars: 1 }).stars).toBe(1);
    expect(rateLevel({ cleared: true, gatesOk: 4, gatesTotal: 5, bigStars: 3 }).stars).toBe(3);
    expect(rateLevel({ cleared: true, gatesOk: 5, gatesTotal: 6, bigStars: 3 }).stars).toBe(3);
    expect(rateLevel({ cleared: true, gatesOk: 4, gatesTotal: 6, bigStars: 3 }).stars).toBe(2);
  });

  test("大门答对随机奖励包含本关已解锁的新增益道具", () => {
    const lvl = LEVELS[5];
    if (!lvl) throw new Error("level 6 missing");
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const q = { prompt: "?", options: ["0", "1", "2", "3"], correct: 1 };
      const r = new Runner({
        seed,
        tuning: levelTuning(lvl, false),
        content: contentFor("g4", "math"),
        course: {
          length: 200,
          entities: [ent("gate", 30, 0, { q, hit: -1, h: 4.8 }), ent("finish", 200)],
          segments: [],
        },
      });
      play(r, 3);
      const res = r.answerGate(1, false);
      if (res?.reward) seen.add(res.reward);
    }
    expect(seen.has("rocket")).toBe(true);
    expect(seen.has("double")).toBe(true);
    expect(seen.has("feather")).toBe(true);
  });
});
