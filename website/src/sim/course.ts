import { CHUNKS, type Chunk, type Item } from "./chunks.ts";
import type { Content, Rule } from "./content.ts";
import { type Entity, type Kind, SIZE } from "./entities.ts";
import { type Rand, randInt } from "./rng.ts";
import { GATE_SAFE_AFTER, GATE_SAFE_BEFORE, LANES, laneX, TRACK_HALF } from "./tuning.ts";

export interface CourseOptions {
  length: number;
  /** 幼儿模式：吸附车道、不放跳跃障碍和风。 */
  kid: boolean;
  /** 用于把“秒”换算成“米”。 */
  speedAt: (s: number) => number;
  content: Content;
}

/** 保留类型定义兼容旧引用，统一为大门弹窗答题后赛道不再生成泡泡题目段。 */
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
const END_CLEAR = 60;

const between = (rand: Rand, a: number, b: number) => a + rand() * (b - a);

/**
 * 用种子生成整条赛道：先均匀排好 5~6 扇云端问答大门（前后留安全无障碍区），再用片段库填满其余部分。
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

  // ---------- 1. 云端问答大门位置（每局 5~6 扇，约每 350~400m 一扇） ----------
  const segments: Segment[] = [];
  const gates: number[] = [];
  const usableStart = START_CLEAR + 120;
  const usableEnd = o.length - END_CLEAR - 100;
  const span = usableEnd - usableStart;
  if (span > 0) {
    const count = o.kid ? 5 : 5 + randInt(rand, 2); // 幼儿 5 扇，四年级 5~6 扇
    const step = span / count;
    for (let i = 0; i < count; i++) {
      const base = usableStart + step * (i + 0.5);
      const jitter = between(rand, -step * 0.14, step * 0.14);
      gates.push(Math.max(usableStart, Math.min(usableEnd, base + jitter)));
    }
  } else if (o.length >= 160) {
    gates.push(o.length * 0.55);
  }

  // ---------- 2. 片段填充（大门前后留安全无障碍区） ----------
  const blocked = (a: number, b: number) =>
    gates.some((g) => a < g + GATE_SAFE_AFTER && b > g - GATE_SAFE_BEFORE);

  let s = START_CLEAR;
  while (s < o.length - END_CLEAR) {
    const progress = s / o.length;
    const maxLevel = progress < 0.3 ? 0 : progress < 0.65 ? 1 : 2;
    const pool = CHUNKS.filter((c) => c.level <= maxLevel && (!o.kid || c.kid));
    const chunk = pool[randInt(rand, pool.length)] as Chunk;
    if (s + chunk.len > o.length - END_CLEAR || blocked(s, s + chunk.len)) {
      // 安全区内不放障碍，可在非门前紧邻处放一颗引导星星。
      if (!blocked(s, s + 2)) sized("star", snap(0), s, 0.1);
      s += 8;
      continue;
    }
    const mirror = rand() < 0.5 ? -1 : 1;
    for (const it of chunk.items) placeItem(it, s, mirror);
    s += chunk.len + between(rand, 6, 14);
  }

  // ---------- 3. 云端问答大门与终点 ----------
  const choices = o.kid ? 3 : 4;
  for (const gs of gates) {
    const e = add("gate", 0, gs, 0, TRACK_HALF, 0.2, 4.8);
    e.q = o.content.gate(rand, choices);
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
