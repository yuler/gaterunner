import { describe, expect, test } from "bun:test";
import { pickTier } from "../src/perf/boot.ts";
import { Governor, percentile } from "../src/perf/governor.ts";

/** 以固定帧耗时喂 ms 毫秒，返回期间所有画质变化。 */
function feed(g: Governor, frameMs: number, ms: number, start: number) {
  const changes = [];
  let t = start;
  while (t < start + ms) {
    t += frameMs;
    const q = g.sample(frameMs, t);
    if (q) changes.push({ ...q });
  }
  return { changes, end: t };
}

describe("percentile", () => {
  test("p90", () => {
    const v = Array.from({ length: 10 }, (_, i) => i + 1);
    expect(percentile(v, 0.9)).toBe(9);
    expect(percentile([], 0.9)).toBe(0);
  });
});

describe("Governor", () => {
  test("初始 DPR 受设备 DPR 和档位上限约束", () => {
    expect(new Governor("high", { deviceDpr: 3 }).quality.dpr).toBe(2);
    expect(new Governor("high", { deviceDpr: 1 }).quality.dpr).toBe(1);
    expect(new Governor("mid", { deviceDpr: 3 }).quality.dpr).toBe(1.5);
  });

  test("稳定达标时不变", () => {
    const g = new Governor("high", { deviceDpr: 2 });
    expect(feed(g, 16.7, 8000, 0).changes).toEqual([]);
  });

  test("持续掉帧：先降 DPR，到下限后降档，一路到 lite 下限为止", () => {
    const g = new Governor("high", { deviceDpr: 2 });
    const { changes } = feed(g, 33, 60000, 0);
    expect(changes).toEqual([
      { tier: "high", dpr: 1.75 },
      { tier: "high", dpr: 1.5 },
      { tier: "mid", dpr: 1.5 },
      { tier: "mid", dpr: 1.25 },
      { tier: "mid", dpr: 1 },
      { tier: "lite", dpr: 1 },
      { tier: "lite", dpr: 0.75 },
    ]);
    expect(g.quality).toEqual({ tier: "lite", dpr: 0.75 });
  });

  test("偶发尖刺不触发降级（看 p90 不看最大值）", () => {
    const g = new Governor("high", { deviceDpr: 2 });
    let t = 0;
    for (let i = 0; i < 600; i++) {
      const ms = i % 20 === 0 ? 50 : 16.7;
      t += ms;
      expect(g.sample(ms, t)).toBeNull();
    }
  });

  test("切后台的超长帧被忽略", () => {
    const g = new Governor("high", { deviceDpr: 2 });
    expect(g.sample(5000, 5000)).toBeNull();
    expect(feed(g, 16.7, 4000, 5000).changes).toEqual([]);
  });

  test("降级后稳定 10 秒才升一级，每局最多一次；newRun 后可再升", () => {
    const g = new Governor("high", { deviceDpr: 2 });
    let r = feed(g, 33, 2100, 0);
    expect(r.changes).toEqual([{ tier: "high", dpr: 1.75 }]);
    r = feed(g, 33, 2100, r.end);
    expect(g.quality).toEqual({ tier: "high", dpr: 1.5 });

    r = feed(g, 16.7, 9000, r.end);
    expect(r.changes).toEqual([]);
    r = feed(g, 16.7, 3000, r.end);
    expect(r.changes).toEqual([{ tier: "high", dpr: 1.75 }]);

    r = feed(g, 16.7, 30000, r.end);
    expect(r.changes).toEqual([]);

    g.newRun();
    r = feed(g, 16.7, 13000, r.end);
    expect(r.changes).toEqual([{ tier: "high", dpr: 2 }]);
  });

  test("跨档升级", () => {
    const g = new Governor("mid", { deviceDpr: 1.5 });
    const r = feed(g, 16.7, 13000, 0);
    expect(r.changes).toEqual([{ tier: "high", dpr: 1.5 }]);
  });
});

describe("pickTier", () => {
  const base = { override: null, crashes: 0, coarsePointer: false, cores: 8, memoryGb: 8 };
  test("规则优先级：URL 覆盖 > 崩溃 > 内存 > 触屏/核数", () => {
    expect(pickTier(base)).toBe("high");
    expect(pickTier({ ...base, coarsePointer: true })).toBe("mid");
    expect(pickTier({ ...base, cores: 4 })).toBe("mid");
    expect(pickTier({ ...base, memoryGb: 2 })).toBe("lite");
    expect(pickTier({ ...base, crashes: 1 })).toBe("lite");
    expect(pickTier({ ...base, crashes: 1, override: "high" })).toBe("high");
    expect(pickTier({ ...base, override: "bogus" })).toBe("high");
  });
});
