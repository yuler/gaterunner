import { CHUNKS, type Chunk, type Item } from "./chunks.ts";
import type { Content, Rule } from "./content.ts";
import { type Entity, type Kind, type Power, SIZE } from "./entities.ts";
import { type Rand, randInt } from "./rng.ts";
import { GATE_SAFE_AFTER, GATE_SAFE_BEFORE, LANES, laneX, TRACK_HALF } from "./tuning.ts";

export interface CourseOptions {
  length: number;
  /** 幼儿模式：吸附车道、不放跳跃障碍和风。 */
  kid: boolean;
  /** 用于把“秒”换算成“米”。 */
  speedAt: (s: number) => number;
  content: Content;
  /** 指定大门数量（未指定时默认幼儿 5 扇、四年级 5~6 扇）。 */
  gates?: number;
  /** 片段最高难度上限（0..2）。 */
  maxChunkLevel?: 0 | 1 | 2;
  /** 允许的片段标签（未指定时仅使用 "base"）。 */
  tags?: readonly string[];
  /** 主打标签（生成时提升出现权重）。 */
  featuredTags?: readonly string[];
  /** 允许刷出的增益道具。 */
  powers?: readonly Power[];
  /** 每关大金星数量（0 表示不生成）。 */
  bigStars?: number;
  /** 独立抽题随机源（保证同一关地形固定但题目常新）。 */
  quizRand?: Rand;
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
 * 用种子生成整条赛道：先均匀排好云端问答大门（前后留安全无障碍区），再用片段库填满其余部分。
 * 地形完全由 rand 决定，大门题目由 quizRand（默认同 rand）决定。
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

  const allowedTags = new Set(o.tags ?? ["base"]);
  const featured = new Set(o.featuredTags ?? []);
  const allowedPowers = o.powers ?? ["magnet", "shield"];
  const quizRand = o.quizRand ?? rand;

  // ---------- 1. 云端问答大门位置 ----------
  const segments: Segment[] = [];
  const gates: number[] = [];
  const usableStart = START_CLEAR + 110;
  const usableEnd = o.length - END_CLEAR - 90;
  const span = usableEnd - usableStart;
  if (span > 0) {
    const count = o.gates ?? (o.kid ? 5 : 5 + randInt(rand, 2));
    const step = span / count;
    for (let i = 0; i < count; i++) {
      const base = usableStart + step * (i + 0.5);
      const jitter = between(rand, -step * 0.12, step * 0.12);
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
    const cap = o.maxChunkLevel ?? 2;
    const maxLevel = Math.min(cap, progress < 0.3 ? 0 : progress < 0.65 ? 1 : 2);
    const basePool = CHUNKS.filter(
      (c) => c.level <= maxLevel && (!o.kid || c.kid) && allowedTags.has(c.tag ?? "base"),
    );
    const pool: Chunk[] = [];
    for (const c of basePool) {
      pool.push(c);
      if (c.tag && featured.has(c.tag)) pool.push(c, c);
    }
    const chunk = pool[randInt(rand, pool.length)] as Chunk;
    if (s + chunk.len > o.length - END_CLEAR || blocked(s, s + chunk.len)) {
      if (!blocked(s, s + 2)) sized("star", snap(0), s, 0.1);
      s += 8;
      continue;
    }
    const mirror = rand() < 0.5 ? -1 : 1;
    for (const it of chunk.items) placeItem(it, s, mirror);
    s += chunk.len + between(rand, 6, 14);
  }

  // ---------- 3. 关卡大金星（每关 3 颗，避开大门安全区） ----------
  const bigCount = o.bigStars ?? 0;
  if (bigCount > 0) {
    const spots = [0.22, 0.54, 0.84];
    const xs = [-3.6, 0, 3.6];
    for (let i = 0; i < bigCount; i++) {
      const ratio = spots[i] ?? (i + 1) / (bigCount + 1);
      let bs = Math.max(START_CLEAR + 35, Math.min(o.length - END_CLEAR - 25, o.length * ratio));
      // 避开大门安全区，避免和弹窗冲突。
      for (const g of gates) {
        if (bs > g - GATE_SAFE_BEFORE - 4 && bs < g + GATE_SAFE_AFTER + 4) {
          bs = g + GATE_SAFE_AFTER + 10;
        }
      }
      bs = Math.min(o.length - END_CLEAR - 12, bs);
      const bx = clampX(snap((xs[i % xs.length] ?? 0) * (rand() < 0.5 ? -1 : 1)), SIZE.bigstar[0]);
      const by = o.kid ? 0.25 : i === 1 ? 1.35 : 0.35;
      const e = sized("bigstar", bx, bs, by);
      e.bigIndex = i;
    }
  }

  // ---------- 4. 云端问答大门与终点 ----------
  const choices = o.kid ? 3 : 4;
  for (const gs of gates) {
    const e = add("gate", 0, gs, 0, TRACK_HALF, 0.2, 4.8);
    e.q = o.content.gate(quizRand, choices);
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
      case "patrol": {
        const cx = clampX(mx(it.x), SIZE.patrol[0]);
        const e = sized("patrol", cx, base + it.s);
        e.baseX = cx;
        e.amp = it.amp ?? 3.4;
        e.freq = (it.freq ?? 1.8) * (o.kid ? 0.65 : 1);
        e.phase = rand() * Math.PI * 2;
        break;
      }
      case "lightning": {
        if (o.kid) break;
        const e = sized("lightning", clampX(mx(it.x), SIZE.lightning[0]), base + it.s);
        e.phase = it.phase ?? rand() * 3.2;
        break;
      }
      case "ring": {
        const y = o.kid && (it.y ?? 0) > 1 ? 0.3 : (it.y ?? 0.3);
        sized("ring", clampX(snap(mx(it.x)), SIZE.ring[0]), base + it.s, y);
        break;
      }
      case "platform": {
        if (o.kid) break;
        const hx = (it.w ?? 3.6) / 2;
        const px = clampX(mx(it.x), hx);
        add("platform", px, base + it.s + it.len / 2, it.y, hx, it.len / 2, 0.35);
        break;
      }
      case "chest": {
        const y = o.kid ? 0.1 : (it.y ?? 0.1);
        sized("chest", clampX(snap(mx(it.x)), SIZE.chest[0]), base + it.s, y);
        break;
      }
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
        let p = it.p;
        if (o.kid && p === "feather") p = allowedPowers.includes("double") ? "double" : "magnet";
        if (!allowedPowers.includes(p))
          p = allowedPowers[randInt(rand, allowedPowers.length)] ?? "magnet";
        const e = sized("power", snap(mx(it.x)), base + it.s, it.y ?? 0.3);
        e.power = p;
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
