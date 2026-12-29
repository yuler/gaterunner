import { box, overlaps, overlapX, swept } from "./aabb.ts";
import {
  BASE_SPEED,
  BOOST_MULT,
  DESPAWN_BEHIND,
  FIRST_ROW_AT,
  GATE_HALF_DEPTH,
  LANE_SWITCH_SPEED,
  LANE_WIDTH,
  laneX,
  PLAYER_HALF_X,
  PLAYER_HALF_Z,
  ROW_SPACING,
  SPAWN_AHEAD,
  SPEED_RESPONSE,
  STEP,
  WRONG_SLOW_FACTOR,
  WRONG_SLOW_TIME,
} from "./config.ts";
import { mulberry32, type Rand } from "./rng.ts";

export interface Question {
  /** 显示在 HUD 上的题目。 */
  prompt: string;
  /** 每条车道一个选项，长度等于车道数。 */
  options: string[];
  /** 正确选项的车道下标。 */
  correct: number;
}

/** 题库接口。sim 只通过它取题，并传入自己的随机数保证确定性。 */
export interface QuestionSource {
  next(rand: Rand, lanes: number): Question;
}

export interface GateRow {
  id: number;
  /** 门所在的里程（米）。 */
  at: number;
  q: Question;
  /** 主角穿过的车道；未穿过为 -1。 */
  hit: number;
}

export type SimEvent =
  | { type: "laneChange"; lane: number; dir: -1 | 1 }
  | { type: "rowSpawn"; row: GateRow }
  | { type: "rowActive"; row: GateRow }
  | { type: "gatePass"; row: GateRow; lane: number; streak: number }
  | { type: "gateWrong"; row: GateRow; lane: number }
  | { type: "rowDespawn"; id: number };

export interface StepInput {
  /** 本步的切道指令：-1 左，1 右，0 不动。 */
  move: -1 | 0 | 1;
  boost: boolean;
}

export const IDLE: StepInput = { move: 0, boost: false };

export interface SimOptions {
  seed: number;
  lanes: number;
  questions: QuestionSource;
}

export interface Player {
  lane: number;
  x: number;
  prevX: number;
}

/**
 * 纯逻辑模拟：不依赖 three、DOM 或真实时间。
 * 主角在里程 distance 处，画面层负责把里程换算成世界坐标。
 */
export class Sim {
  readonly lanes: number;
  readonly rand: Rand;
  private readonly questions: QuestionSource;

  tick = 0;
  distance = 0;
  prevDistance = 0;
  speed = BASE_SPEED;
  score = 0;
  streak = 0;
  boosting = false;
  /** 穿错门后剩余的减速时间。 */
  slowT = 0;

  readonly player: Player;
  readonly rows: GateRow[] = [];
  /** 本步及之前未被消费的事件；画面层每帧读取后清空。 */
  readonly events: SimEvent[] = [];

  private nextRowId = 1;
  private nextRowAt = FIRST_ROW_AT;
  private activeRowId = 0;

  constructor(opts: SimOptions) {
    this.lanes = opts.lanes;
    this.rand = mulberry32(opts.seed);
    this.questions = opts.questions;
    const lane = Math.floor((this.lanes - 1) / 2);
    const x = laneX(lane, this.lanes);
    this.player = { lane, x, prevX: x };
    this.spawnRows();
    this.updateActive();
  }

  get time(): number {
    return this.tick * STEP;
  }

  step(input: StepInput): void {
    const p = this.player;
    p.prevX = p.x;
    this.prevDistance = this.distance;

    if (input.move !== 0) {
      const lane = Math.min(this.lanes - 1, Math.max(0, p.lane + input.move));
      if (lane !== p.lane) {
        p.lane = lane;
        this.events.push({ type: "laneChange", lane, dir: input.move });
      }
    }

    const tx = laneX(p.lane, this.lanes);
    const dx = tx - p.x;
    const maxMove = LANE_SWITCH_SPEED * STEP;
    p.x = Math.abs(dx) <= maxMove ? tx : p.x + Math.sign(dx) * maxMove;

    this.boosting = input.boost;
    let target = BASE_SPEED * (input.boost ? BOOST_MULT : 1);
    if (this.slowT > 0) {
      target *= WRONG_SLOW_FACTOR;
      this.slowT = Math.max(0, this.slowT - STEP);
    }
    this.speed += (target - this.speed) * Math.min(1, SPEED_RESPONSE * STEP);
    this.distance += this.speed * STEP;

    this.collide();
    this.spawnRows();
    this.despawnRows();
    this.updateActive();
    this.tick++;
  }

  private collide(): void {
    const p = this.player;
    const me = swept(p.x, PLAYER_HALF_X, this.prevDistance, this.distance, PLAYER_HALF_Z);
    for (const row of this.rows) {
      if (row.hit >= 0) continue;
      let best = -1;
      let bestOverlap = 0;
      for (let lane = 0; lane < this.lanes; lane++) {
        const gate = box(laneX(lane, this.lanes), row.at, LANE_WIDTH / 2, GATE_HALF_DEPTH);
        if (!overlaps(me, gate)) continue;
        const o = overlapX(me, gate);
        if (o > bestOverlap) {
          bestOverlap = o;
          best = lane;
        }
      }
      if (best < 0) continue;
      row.hit = best;
      if (best === row.q.correct) {
        this.streak++;
        const mult = 1 + Math.floor(this.streak / 3) * 0.5;
        this.score += Math.round(10 * mult * (this.boosting ? 2 : 1));
        this.events.push({ type: "gatePass", row, lane: best, streak: this.streak });
      } else {
        this.streak = 0;
        this.slowT = WRONG_SLOW_TIME;
        this.events.push({ type: "gateWrong", row, lane: best });
      }
    }
  }

  private spawnRows(): void {
    while (this.nextRowAt < this.distance + SPAWN_AHEAD) {
      const row: GateRow = {
        id: this.nextRowId++,
        at: this.nextRowAt,
        q: this.questions.next(this.rand, this.lanes),
        hit: -1,
      };
      this.rows.push(row);
      this.events.push({ type: "rowSpawn", row });
      this.nextRowAt += ROW_SPACING;
    }
  }

  private despawnRows(): void {
    while (this.rows.length > 0) {
      const first = this.rows[0] as GateRow;
      if (first.at > this.distance - DESPAWN_BEHIND) break;
      this.rows.shift();
      this.events.push({ type: "rowDespawn", id: first.id });
    }
  }

  private updateActive(): void {
    const next = this.rows.find((r) => r.hit < 0);
    if (next && next.id !== this.activeRowId) {
      this.activeRowId = next.id;
      this.events.push({ type: "rowActive", row: next });
    }
  }

  /** 用于测试和调试的可比较快照。 */
  snapshot() {
    return {
      tick: this.tick,
      distance: this.distance,
      speed: this.speed,
      lane: this.player.lane,
      x: this.player.x,
      score: this.score,
      streak: this.streak,
      rows: this.rows.map((r) => ({ id: r.id, at: r.at, hit: r.hit, q: r.q })),
    };
  }
}
