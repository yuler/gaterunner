import type { Content } from "../src/sim/content.ts";
import type { Course } from "../src/sim/course.ts";
import { type Entity, type Kind, SIZE } from "../src/sim/entities.ts";
import {
  NO_INPUT,
  type RunEvent,
  type RunInput,
  Runner,
  type RunTuning,
} from "../src/sim/runner.ts";

/** 固定内容：规则“吃 A”，大门正确答案在中间那扇。 */
export const fixedContent: Content = {
  rule: () => ({ prompt: "吃 A", good: ["A"], bad: ["B"] }),
  gate: () => ({ prompt: "选 1", options: ["0", "1", "2"], correct: 1 }),
};

export const FLAT: RunTuning = { length: 400, kid: false, speedStart: 12, speedEnd: 12 };

let id = 1000;
/** 手工放一个物体。 */
export function ent(kind: Kind, s: number, x = 0, extra: Partial<Entity> = {}): Entity {
  const [hx, hs, h] =
    kind in SIZE
      ? SIZE[kind as keyof typeof SIZE]
      : ([6, kind === "gate" ? 0.15 : 0.2, 3] as const);
  return { id: id++, kind, x, s, y: kind === "star" ? 0.1 : 0, hx, hs, h, live: true, ...extra };
}

/** 用手工物体列表造一条赛道（自动补终点并排序）。 */
export function course(entities: Entity[], length = FLAT.length): Course {
  const all = [...entities, ent("finish", length)];
  all.sort((a, b) => a.s - a.hs - (b.s - b.hs));
  return { length, entities: all, segments: [] };
}

export function runner(entities: Entity[], tuning: RunTuning = FLAT): Runner {
  return new Runner({
    seed: 1,
    tuning,
    content: fixedContent,
    course: course(entities, tuning.length),
  });
}

/** 跑 seconds 秒，输入可以随步数变化；返回期间的所有事件。 */
export function play(
  r: Runner,
  seconds: number,
  input: RunInput | ((tick: number) => RunInput) = NO_INPUT,
): RunEvent[] {
  const out: RunEvent[] = [];
  const steps = Math.round(seconds * 120);
  for (let i = 0; i < steps; i++) {
    r.step(typeof input === "function" ? input(r.tick) : input);
    out.push(...r.events.splice(0));
  }
  return out;
}

/** 一直跑到里程 s 为止。 */
export function runTo(r: Runner, s: number, input: RunInput = NO_INPUT): RunEvent[] {
  const out: RunEvent[] = [];
  while (r.distance < s && !r.ended) {
    r.step(input);
    out.push(...r.events.splice(0));
  }
  return out;
}

export const types = (ev: RunEvent[]) => ev.map((e) => e.type);
