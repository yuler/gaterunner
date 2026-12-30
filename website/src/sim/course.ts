import { CHUNKS, type Chunk, type Item } from "./chunks.ts";
import type { Content, Rule } from "./content.ts";
import { type Entity, type Kind, SIZE } from "./entities.ts";
import { type Rand, randInt } from "./rng.ts";
import { LANES, laneX, TRACK_HALF } from "./tuning.ts";

export interface CourseOptions {
  length: number;
  /** 幼儿模式：吸附车道、不放跳跃障碍和风。 */
  kid: boolean;
  /** 用于把“秒”换算成“米”。 */
  speedAt: (s: number) => number;
  content: Content;
}

/** 一段题目：在 [start, end) 里程内出现答案泡泡。 */
export interface Segment {
  index: number;
  start: number;
  end: number;
  rule: Rule;
}

export interface Course {
  length: number;
  entities: Entity[];
  segments: Segment[];
}

/** 起点前的空白区。 */
const START_CLEAR = 40;
/** 终点前的空白区。 */
const END_CLEAR = 50;
/** 题目段的间隔（秒）和时长（秒）。 */
const SEG_GAP: [number, number] = [30, 60];
const SEG_TIME = 15;
/** 第一段题目最早出现的时间（秒）。 */
const FIRST_SEG = 20;
/** 每 2~3 段题目后出现一次关底大门，放在题目段结束后多远。 */
const GATE_AFTER = 70;
/**
 * 题目段里泡泡的节奏（秒，按巡航速度换算成米，跑得越快间距越长）：
 * 规则出现后先留 BUBBLE_LEAD 秒读题，之后每 BUBBLE_GAP 秒一排，
 * 让孩子有时间看清三个答案、想一想、再横移过去。
 */
const BUBBLE_LEAD = 3.5;
const BUBBLE_GAP = 2.8;
/** 最后一排离题目段结束至少多远（米）。 */
const BUBBLE_TAIL = 4;

const between = (rand: Rand, a: number, b: number) => a + rand() * (b - a);

/**
 * 用种子生成整条赛道：先排好题目段和关底大门的位置，再用片段库填满其余部分。
 * 结果完全由种子和选项决定，局域网竞赛里所有人拿到同一条赛道。
 */
export function buildCourse(rand: Rand, o: CourseOptions): Course {
  const entities: Entity[] = [];
  let nextId = 1;
  const add = (kind: Kind, x: number, s: number, y: number, hx: number, hs: number, h: number) => {
    const e: Entity = { id: nextId++, kind, x, s, y, hx, hs, h, live: true };
    entities.push(e);
    return e;
  };
  const sized = (kind: keyof typeof SIZE, x: number, s: number, y = 0) => {
    const [hx, hs, h] = SIZE[kind];
    return add(kind, x, s, y, hx, hs, h);
  };
  const snap = (x: number) => (o.kid ? laneX(nearestLane(x)) : x);
  const clampX = (x: number, hx: number) =>
    Math.max(-TRACK_HALF + hx, Math.min(TRACK_HALF - hx, x));

  // ---------- 1. 题目段与关底大门的位置（按时间换算成里程） ----------
  const segments: Segment[] = [];
  const gates: number[] = [];
  let s = distanceAfter(o, 0, FIRST_SEG + rand() * 10);
  // 第一扇大门在第 2 段题目之后，之后每 2~3 段一扇。
  let untilGate = 2;
  while (true) {
    const end = distanceAfter(o, s, SEG_TIME);
    if (end > o.length - END_CLEAR - 40) break;
    segments.push({ index: segments.length, start: s, end, rule: o.content.rule(rand) });
    let next = end;
    if (--untilGate === 0 && end + GATE_AFTER < o.length - END_CLEAR) {
      gates.push(end + GATE_AFTER);
      next = end + GATE_AFTER;
      untilGate = 2 + randInt(rand, 2);
    }
    s = distanceAfter(o, next, between(rand, SEG_GAP[0], SEG_GAP[1]));
  }
  // 赛道太短没排上大门时，在终点前补一扇，保证每局至少有一次“停下来想一想”。
  if (gates.length === 0) {
    const lastEnd = segments.at(-1)?.end ?? 0;
    const gs = Math.max(lastEnd + GATE_AFTER * 0.5, o.length - END_CLEAR - 60);
    if (gs < o.length - END_CLEAR) gates.push(gs);
  }

  // ---------- 2. 片段填充 ----------
  const blocked = (a: number, b: number) =>
    segments.some((g) => a < g.end && b > g.start) || gates.some((g) => a < g + 12 && b > g - 12);

  s = START_CLEAR;
  while (s < o.length - END_CLEAR) {
    const progress = s / o.length;
    const maxLevel = progress < 0.3 ? 0 : progress < 0.65 ? 1 : 2;
    const pool = CHUNKS.filter((c) => c.level <= maxLevel && (!o.kid || c.kid));
    const chunk = pool[randInt(rand, pool.length)] as Chunk;
    if (s + chunk.len > o.length - END_CLEAR || blocked(s, s + chunk.len)) {
      // 放不下整个片段：用一颗星星占位，往前挪。
      if (!blocked(s, s + 2)) sized("star", snap(0), s, 0.1);
      s += 8;
      continue;
    }
    const mirror = rand() < 0.5 ? -1 : 1;
    for (const it of chunk.items) placeItem(it, s, mirror);
    s += chunk.len + between(rand, 6, 14);
  }

  // ---------- 3. 题目段的答案泡泡 ----------
  for (const seg of segments) {
    const count = LANES;
    for (
      let rs = distanceAfter(o, seg.start, BUBBLE_LEAD);
      rs < seg.end - BUBBLE_TAIL;
      rs = distanceAfter(o, rs, BUBBLE_GAP)
    ) {
      // 每排至少一个对的，一般一对两错或两对一错。
      const goodCount = 1 + (rand() < 0.4 ? 1 : 0);
      const slots = Array.from({ length: count }, (_, i) => i < goodCount);
      for (let i = slots.length - 1; i > 0; i--) {
        const j = randInt(rand, i + 1);
        [slots[i], slots[j]] = [slots[j] as boolean, slots[i] as boolean];
      }
      slots.forEach((good, lane) => {
        const list = good ? seg.rule.good : seg.rule.bad;
        const label = list[randInt(rand, list.length)] ?? "";
        const jitter = o.kid ? 0 : between(rand, -0.6, 0.6);
        const e = sized("bubble", laneX(lane) + jitter, rs, 0.15);
        e.label = label;
        e.ok = good;
        e.segment = seg.index;
      });
    }
  }

  // ---------- 4. 关底大门与终点 ----------
  for (const gs of gates) {
    const e = add("gate", 0, gs, 0, TRACK_HALF, 0.15, 2.6);
    e.q = o.content.gate(rand, LANES);
    e.hit = -1;
  }
  add("finish", 0, o.length, 0, TRACK_HALF, 0.2, 6);

  entities.sort((a, b) => a.s - a.hs - (b.s - b.hs) || a.id - b.id);
  return { length: o.length, entities, segments };

  function placeItem(it: Item, base: number, mirror: number): void {
    const mx = (x: number) => x * mirror;
    switch (it.k) {
      case "star":
        sized("star", clampX(snap(mx(it.x)), 0.45), base + it.s, it.y ?? 0.1);
        break;
      case "line":
        for (let i = 0; i < it.n; i++) {
          const t = it.n === 1 ? 0 : i / (it.n - 1);
          const x = snap(mx(it.x0 + (it.x1 - it.x0) * t));
          sized("star", clampX(x, 0.45), base + it.s0 + (it.s1 - it.s0) * t, it.y ?? 0.1);
        }
        break;
      case "arc":
        for (let i = 0; i < it.n; i++) {
          const t = it.n === 1 ? 0.5 : i / (it.n - 1);
          // 抛物线：两端 0.2 米，中间最高 h。
          const y = 0.2 + (it.h - 0.2) * 4 * t * (1 - t);
          sized("star", clampX(snap(mx(it.x)), 0.45), base + it.s + it.len * t, y);
        }
        break;
      case "block":
      case "storm":
      case "bouncer":
        if (o.kid && it.k === "block") break;
        sized(it.k, clampX(snap(mx(it.x)), SIZE[it.k][0]), base + it.s);
        break;
      case "rainbow": {
        const e = add("rainbow", snap(mx(it.x)), base + it.s + it.len / 2, 0, 1.4, it.len / 2, 0.3);
        e.x = clampX(e.x, e.hx);
        break;
      }
      case "wind": {
        if (o.kid) break;
        const e = add("wind", 0, base + it.s + it.len / 2, 0, TRACK_HALF, it.len / 2, 4);
        e.dir = (it.dir * mirror) as -1 | 1;
        break;
      }
      case "power": {
        const e = sized("power", snap(mx(it.x)), base + it.s, 0.3);
        e.power = it.p;
        break;
      }
    }
  }
}

function nearestLane(x: number): number {
  let best = 0;
  let bestD = Number.POSITIVE_INFINITY;
  for (let l = 0; l < LANES; l++) {
    const d = Math.abs(laneX(l) - x);
    if (d < bestD) {
      bestD = d;
      best = l;
    }
  }
  return best;
}

/** 从里程 s 开始跑 seconds 秒后的里程（按无加减速的巡航速度估算）。 */
function distanceAfter(o: CourseOptions, s: number, seconds: number): number {
  let d = s;
  const dt = 0.25;
  for (let t = 0; t < seconds; t += dt) d += o.speedAt(d) * dt;
  return d;
}
