import { type Box, overlaps, swept } from "./aabb.ts";
import type { Content, Question } from "./content.ts";
import { buildCourse, type Course, type Segment } from "./course.ts";
import { type Entity, endOf, lightningState, type Power, patrolX, startOf } from "./entities.ts";
import { mulberry32, type Rand, randInt } from "./rng.ts";
import {
  AIR_CONTROL,
  BIGSTAR_POINTS,
  BIGSTAR_STARS,
  BOOST_MULT,
  BOUNCE_V,
  BUBBLE_POINTS,
  CHEST_POINTS,
  CHEST_STARS,
  COYOTE,
  CUT_MULT,
  comboMult,
  DOUBLE_T,
  FALL_MULT,
  FEATHER_MAX_FALL,
  FEATHER_T,
  FOLLOW_GAIN,
  FOLLOW_MAX,
  GATE_BOOST_T,
  GATE_BRAKE_DIST,
  GATE_FAST_BONUS,
  GATE_FAST_STARS,
  GATE_POINTS,
  GATE_TRIGGER_DIST,
  GATE_WRONG_STUMBLE_T,
  GRAVITY,
  JUMP_BUFFER,
  JUMP_V,
  LANES,
  laneX,
  MAGNET_R,
  MAGNET_T,
  PLAYER_H,
  PLAYER_HS,
  PLAYER_HX,
  RAINBOW_LINGER,
  RING_BOOST_T,
  RING_POINTS,
  ROCKET_GRACE_T,
  ROCKET_MULT,
  ROCKET_SMASH_POINTS,
  ROCKET_SMASH_STARS,
  ROCKET_T,
  SIDE_ACC,
  SIDE_BRAKE,
  SIDE_SPEED,
  SPEED_DOWN,
  SPEED_UP,
  STAR_POINTS,
  STEP,
  STUMBLE_MULT,
  STUMBLE_T,
  TRACK_HALF,
  WIND_PUSH,
} from "./tuning.ts";

/** 一局的参数，由模式或关卡给出。 */
export interface RunTuning {
  length: number;
  kid: boolean;
  speedStart: number;
  speedEnd: number;
  gates?: number;
  maxChunkLevel?: 0 | 1 | 2;
  tags?: readonly string[];
  featuredTags?: readonly string[];
  powers?: readonly Power[];
  bigStars?: number;
}

export interface RunInput {
  /** 键盘方向：-1..1。 */
  steer: number;
  /** 触屏拖动给出的目标横坐标；没有拖动时为 null。 */
  targetX: number | null;
  /** 跳跃键是否按住（起跳看按下沿，小跳看松开，羽毛滑翔看持续按住）。 */
  jump: boolean;
  /** 幼儿模式的换道指令。 */
  lane: -1 | 0 | 1;
}

export const NO_INPUT: RunInput = { steer: 0, targetX: null, jump: false, lane: 0 };

export type HitKind = "block" | "storm" | "patrol" | "lightning";

export type RunEvent =
  | { type: "star"; e: Entity; combo: number }
  | { type: "bigStar"; e: Entity; count: number }
  | { type: "chest"; e: Entity; reward?: Power }
  | { type: "ring"; e: Entity }
  | { type: "smash"; e: Entity }
  | { type: "jump" }
  | { type: "land"; impact: number }
  | { type: "bounce"; e: Entity }
  | { type: "hit"; e: Entity; kind: HitKind }
  | { type: "shieldBreak"; e: Entity }
  | { type: "rainbow" }
  | { type: "power"; e: Entity; power: Power }
  | { type: "bubbleGood"; e: Entity }
  | { type: "bubbleBad"; e: Entity }
  | { type: "segmentStart"; seg: Segment }
  | { type: "segmentEnd"; seg: Segment }
  | { type: "gateAhead"; e: Entity }
  | { type: "gateQuiz"; e: Entity }
  | { type: "gatePass"; e: Entity; chosen: number; fast: boolean; reward: Power }
  | { type: "gateWrong"; e: Entity; chosen: number }
  | { type: "laneChange"; lane: number; dir: -1 | 1 }
  | { type: "finish" };

export interface GateAnswer {
  q: Question;
  chosen: number;
  ok: boolean;
  fast: boolean;
  reward?: Power;
}

export interface BubbleMiss {
  rule: string;
  label: string;
}

/** 提前多远通知画面“前面有关底大门”，好让它准备门面文字。 */
const GATE_NOTICE = 220;
/** 碰撞检测只看主角前后这么远的物体。 */
const NEAR_BEHIND = 3;

/**
 * 云上跑酷的纯逻辑模拟：120Hz 固定步长，不依赖 three、DOM 和真实时间。
 * 同一种子 + 同一输入序列 → 完全相同的结果（局域网竞赛依赖这一点）。
 */
export class Runner {
  readonly tuning: RunTuning;
  readonly rand: Rand;
  readonly course: Course;

  tick = 0;
  distance = 0;
  prevDistance = 0;
  speed: number;
  x = 0;
  prevX = 0;
  vx = 0;
  y = 0;
  prevY = 0;
  vy = 0;
  grounded = true;
  gliding = false;
  lane = 1;

  score = 0;
  stars = 0;
  bigStars = 0;
  readonly bigStarsTotal: number;
  chests = 0;
  rings = 0;
  combo = 0;
  maxCombo = 0;
  bubblesOk = 0;
  bubblesBad = 0;
  fastAnswers = 0;
  hits = 0;
  readonly gateAnswers: GateAnswer[] = [];
  readonly misses: BubbleMiss[] = [];

  stumbleT = 0;
  boostT = 0;
  magnetT = 0;
  doubleT = 0;
  rocketT = 0;
  graceT = 0;
  featherT = 0;
  shield = false;
  /** 当前所在的题目段，不在题目段时为 null。 */
  segment: Segment | null = null;
  /** 当前停在门前等待弹窗答题的大门。 */
  activeGate: Entity | null = null;
  ended = false;

  readonly events: RunEvent[] = [];

  private coyote = 0;
  private jumpBuf = 0;
  private jumpHeld = false;
  /** 弹弹云弹起的上升段不受“松开跳跃键提前下落”影响。 */
  private bouncing = false;
  private wind = 0;
  private onRainbow = false;
  private cursor = 0;
  private noticeCursor = 0;
  private segCursor = 0;

  /** course：测试时可以直接给一条手工赛道，否则按种子生成。 */
  constructor(opts: {
    seed: number;
    quizSeed?: number;
    tuning: RunTuning;
    content: Content;
    course?: Course;
  }) {
    this.tuning = opts.tuning;
    this.rand = mulberry32(opts.seed);
    const quizRand = opts.quizSeed !== undefined ? mulberry32(opts.quizSeed) : this.rand;
    this.speed = opts.tuning.speedStart;
    const t = opts.tuning;
    this.course =
      opts.course ??
      buildCourse(this.rand, {
        length: t.length,
        kid: t.kid,
        speedAt: (s) => this.cruiseAt(s),
        content: opts.content,
        gates: t.gates,
        maxChunkLevel: t.maxChunkLevel,
        tags: t.tags,
        featuredTags: t.featuredTags,
        powers: t.powers,
        bigStars: t.bigStars,
        quizRand,
      });
    this.bigStarsTotal = this.course.entities.filter((e) => e.kind === "bigstar").length;
    this.lane = Math.floor(LANES / 2);
    this.x = this.prevX = laneX(this.lane);
  }

  get time(): number {
    return this.tick * STEP;
  }

  get entities(): readonly Entity[] {
    return this.course.entities;
  }

  private get scoreMult(): number {
    return this.doubleT > 0 ? 2 : 1;
  }

  private get rewardPool(): readonly Power[] {
    const base = this.tuning.powers ?? ["magnet", "shield"];
    const pool = this.tuning.kid ? base.filter((p) => p !== "feather") : base;
    return pool.length > 0 ? pool : ["magnet", "shield"];
  }

  /** 里程 s 处的巡航速度：从起始速度线性升到终点速度。 */
  cruiseAt(s: number): number {
    const t = this.tuning;
    const k = Math.min(1, Math.max(0, s / t.length));
    return t.speedStart + (t.speedEnd - t.speedStart) * k;
  }

  step(input: RunInput): void {
    if (this.ended) {
      this.coast();
      return;
    }
    if (this.activeGate) {
      this.prevDistance = this.distance;
      this.prevX = this.x;
      this.prevY = this.y;
      return;
    }
    this.prevDistance = this.distance;
    this.prevX = this.x;
    this.prevY = this.y;

    this.forward();
    this.lateral(input);
    this.vertical(input);
    this.collide();
    this.notices();

    const wasRocket = this.rocketT > 0;
    this.stumbleT = Math.max(0, this.stumbleT - STEP);
    this.boostT = Math.max(0, this.boostT - STEP);
    this.magnetT = Math.max(0, this.magnetT - STEP);
    this.doubleT = Math.max(0, this.doubleT - STEP);
    this.rocketT = Math.max(0, this.rocketT - STEP);
    this.graceT = Math.max(0, this.graceT - STEP);
    this.featherT = Math.max(0, this.featherT - STEP);
    if (wasRocket && this.rocketT === 0) {
      this.graceT = Math.max(this.graceT, ROCKET_GRACE_T);
    }
    this.tick++;
  }

  /** 冲过终点后慢慢减速，画面继续跑一小段。 */
  private coast(): void {
    this.prevDistance = this.distance;
    this.prevX = this.x;
    this.prevY = this.y;
    this.gliding = false;
    this.speed += (4 - this.speed) * Math.min(1, 2 * STEP);
    this.distance += this.speed * STEP;
    this.vx *= 0.9;
    this.x += this.vx * STEP;
    if (!this.grounded) {
      this.vy -= GRAVITY * FALL_MULT * STEP;
      this.y = Math.max(0, this.y + this.vy * STEP);
      if (this.y === 0) {
        this.vy = 0;
        this.grounded = true;
      }
    }
    this.tick++;
  }

  private forward(): void {
    let target = this.cruiseAt(this.distance);
    if (this.rocketT > 0) {
      target *= ROCKET_MULT;
    } else {
      if (this.boostT > 0) target *= BOOST_MULT;
      if (this.stumbleT > 0) target *= STUMBLE_MULT;
    }
    // 接近未作答的大门时平滑减速，营造“跑到门前停住答题”的节奏感。
    const ahead = this.nextLiveGate();
    if (ahead) {
      const dist = ahead.s - this.distance;
      if (dist < GATE_BRAKE_DIST) {
        const k = Math.max(0, (dist - GATE_TRIGGER_DIST) / (GATE_BRAKE_DIST - GATE_TRIGGER_DIST));
        target = Math.min(target, Math.max(2.5, target * (0.25 + 0.75 * k)));
      }
    }
    const rate = target > this.speed ? SPEED_UP : SPEED_DOWN;
    this.speed += (target - this.speed) * Math.min(1, rate * STEP);
    this.distance += this.speed * STEP;
  }

  private nextLiveGate(): Entity | null {
    const list = this.course.entities;
    for (let i = this.cursor; i < list.length; i++) {
      const e = list[i] as Entity;
      if (e.s > this.distance + GATE_BRAKE_DIST + 2) break;
      if (e.kind === "gate" && e.live) return e;
    }
    return null;
  }

  private lateral(input: RunInput): void {
    const targetX = input.targetX;

    let want: number;
    if (targetX !== null) {
      const cap = SIDE_SPEED * FOLLOW_MAX;
      want = Math.max(-cap, Math.min(cap, (targetX - this.x) * FOLLOW_GAIN));
    } else {
      want = Math.max(-1, Math.min(1, input.steer)) * SIDE_SPEED;
    }
    if (this.rocketT <= 0) want += this.wind * WIND_PUSH;

    // 同向加速用 ACC，减速或反向用 BRAKE；空中只有一部分控制力。
    const speeding = Math.sign(want) === Math.sign(this.vx) && Math.abs(want) > Math.abs(this.vx);
    let a = speeding ? SIDE_ACC : SIDE_BRAKE;
    if (!this.grounded) a *= AIR_CONTROL;
    const dv = want - this.vx;
    const maxDv = a * STEP;
    this.vx += Math.abs(dv) <= maxDv ? dv : Math.sign(dv) * maxDv;

    this.x += this.vx * STEP;
    const lim = TRACK_HALF - PLAYER_HX;
    if (this.x > lim || this.x < -lim) {
      this.x = Math.max(-lim, Math.min(lim, this.x));
      this.vx = 0;
    }
  }

  /** 当前脚下可站立的最高支撑面高度（地面为 0，单向云平台顶面为 e.y + e.h）。 */
  private supportFloor(refY: number): number {
    let floor = 0;
    const list = this.course.entities;
    for (let i = this.cursor; i < list.length; i++) {
      const e = list[i] as Entity;
      if (startOf(e) > this.distance + PLAYER_HS + 1) break;
      if (e.kind !== "platform" || !e.live) continue;
      if (endOf(e) < this.distance - PLAYER_HS) continue;
      if (Math.abs(this.x - e.x) > e.hx + PLAYER_HX * 0.7) continue;
      const top = e.y + e.h;
      if (refY >= top - 0.18 && top > floor) floor = top;
    }
    return floor;
  }

  private vertical(input: RunInput): void {
    const floor = this.supportFloor(this.prevY);
    // 走出高空云平台边缘时进入下落状态（保留土狼时间）。
    if (this.grounded && this.y > floor + 0.01) {
      this.grounded = false;
    }

    const pressed = input.jump && !this.jumpHeld;
    this.jumpHeld = input.jump;
    if (pressed) this.jumpBuf = JUMP_BUFFER;

    this.coyote = this.grounded ? COYOTE : this.coyote - STEP;
    if (this.jumpBuf > 0 && this.coyote > 0) {
      this.vy = JUMP_V;
      this.grounded = false;
      this.bouncing = false;
      this.coyote = 0;
      this.jumpBuf = 0;
      this.events.push({ type: "jump" });
    }
    this.jumpBuf = Math.max(0, this.jumpBuf - STEP);

    if (this.grounded) {
      this.gliding = false;
      return;
    }
    let g = GRAVITY;
    if (this.vy < 0) g *= FALL_MULT;
    else if (!input.jump && !this.bouncing) g *= CUT_MULT;
    this.vy -= g * STEP;

    // 羽毛滑翔：下落时按住跳跃键缓降。
    if (this.featherT > 0 && input.jump && this.vy < FEATHER_MAX_FALL) {
      this.vy = FEATHER_MAX_FALL;
      this.gliding = true;
    } else {
      this.gliding = false;
    }

    this.y += this.vy * STEP;
    const landFloor = this.vy <= 0 ? this.supportFloor(this.prevY) : 0;
    if (this.y <= landFloor) {
      const impact = -this.vy;
      this.y = landFloor;
      this.vy = 0;
      this.grounded = true;
      this.bouncing = false;
      this.gliding = false;
      this.events.push({ type: "land", impact });
    }
  }

  private collide(): void {
    const list = this.course.entities;
    // 游标跳过已经完全落在身后的物体。
    while (
      this.cursor < list.length &&
      endOf(list[this.cursor] as Entity) < this.distance - NEAR_BEHIND
    ) {
      this.cursor++;
    }
    const me = swept(
      this.x,
      this.prevDistance,
      this.distance,
      this.y,
      PLAYER_HX,
      PLAYER_HS,
      PLAYER_H,
    );
    const pullRadius = this.rocketT > 0 ? MAGNET_R * 1.4 : MAGNET_R;
    const magnet: Box | null =
      this.magnetT > 0 || this.rocketT > 0
        ? {
            minX: this.x - pullRadius,
            maxX: this.x + pullRadius,
            minS: this.distance - 1,
            maxS: this.distance + 5.5,
            minY: this.y - pullRadius,
            maxY: this.y + pullRadius,
          }
        : null;

    let wind = 0;
    let rainbow = false;
    for (let i = this.cursor; i < list.length; i++) {
      const e = list[i] as Entity;
      if (startOf(e) > this.distance + GATE_TRIGGER_DIST + 2) break;
      if (!e.live) continue;
      if (e.kind === "gate") {
        if (this.distance >= e.s - GATE_TRIGGER_DIST) {
          this.triggerGate(e);
          break;
        }
        continue;
      }
      if (e.kind === "platform") continue;
      if (startOf(e) > this.distance + 6) continue;
      const ex = e.kind === "patrol" ? patrolX(e, this.time) : e.x;
      const box: Box = {
        minX: ex - e.hx,
        maxX: ex + e.hx,
        minS: startOf(e),
        maxS: endOf(e),
        minY: e.y,
        maxY: e.y + e.h,
      };
      const touching = overlaps(me, box);
      switch (e.kind) {
        case "star":
          if (touching || (magnet && overlaps(magnet, box))) this.collectStar(e);
          break;
        case "bigstar":
          if (touching || (magnet && overlaps(magnet, box))) this.collectBigStar(e);
          break;
        case "chest":
          if (touching) this.openChest(e);
          break;
        case "ring":
          if (touching) this.passRing(e);
          break;
        case "block":
        case "storm":
        case "patrol":
          if (touching) this.hitObstacle(e, e.kind);
          break;
        case "lightning":
          if (touching && lightningState(e, this.time).state === "strike") {
            this.hitObstacle(e, "lightning");
          }
          break;
        case "bouncer":
          if (touching && this.vy <= 0 && this.y <= e.h + 0.05) {
            this.vy = BOUNCE_V;
            this.y = Math.max(this.y, e.h * 0.5);
            this.grounded = false;
            this.bouncing = true;
            this.coyote = 0;
            this.events.push({ type: "bounce", e });
          }
          break;
        case "rainbow":
          if (touching && this.grounded) rainbow = true;
          break;
        case "wind":
          if (this.distance >= startOf(e) && this.distance <= endOf(e)) wind = e.dir ?? 0;
          break;
        case "power":
          if (touching) {
            e.live = false;
            const p = e.power ?? "shield";
            this.grantPower(p);
            this.events.push({ type: "power", e, power: p });
          }
          break;
        case "bubble":
          if (touching) this.eatBubble(e);
          break;
        case "finish":
          if (this.distance >= e.s) {
            e.live = false;
            this.ended = true;
            this.events.push({ type: "finish" });
          }
          break;
      }
    }
    this.wind = wind;
    if (rainbow) {
      if (!this.onRainbow) this.events.push({ type: "rainbow" });
      this.boostT = Math.max(this.boostT, RAINBOW_LINGER);
    }
    this.onRainbow = rainbow;
  }

  private grantPower(p: Power): void {
    switch (p) {
      case "magnet":
        this.magnetT = Math.max(this.magnetT, MAGNET_T);
        break;
      case "shield":
        this.shield = true;
        break;
      case "double":
        this.doubleT = Math.max(this.doubleT, DOUBLE_T);
        break;
      case "rocket":
        this.rocketT = Math.max(this.rocketT, ROCKET_T);
        this.stumbleT = 0;
        break;
      case "feather":
        this.featherT = Math.max(this.featherT, FEATHER_T);
        break;
    }
  }

  private collectStar(e: Entity): void {
    e.live = false;
    this.stars++;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.score += Math.round(STAR_POINTS * comboMult(this.combo) * this.scoreMult);
    this.events.push({ type: "star", e, combo: this.combo });
  }

  private collectBigStar(e: Entity): void {
    e.live = false;
    this.bigStars++;
    this.stars += BIGSTAR_STARS;
    this.combo += 3;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.score += BIGSTAR_POINTS * this.scoreMult;
    this.events.push({ type: "bigStar", e, count: this.bigStars });
  }

  private openChest(e: Entity): void {
    e.live = false;
    this.chests++;
    this.stars += CHEST_STARS;
    this.combo += 5;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.score += CHEST_POINTS * this.scoreMult;
    let reward: Power | undefined;
    if (this.rand() < 0.5) {
      const pool = this.rewardPool;
      reward = pool[randInt(this.rand, pool.length)];
      if (reward) this.grantPower(reward);
    }
    this.events.push({ type: "chest", e, reward });
  }

  private passRing(e: Entity): void {
    e.live = false;
    this.rings++;
    this.combo += 2;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.score += RING_POINTS * this.scoreMult;
    this.boostT = Math.max(this.boostT, RING_BOOST_T);
    this.events.push({ type: "ring", e });
  }

  private hitObstacle(e: Entity, kind: HitKind): void {
    if (this.rocketT > 0) {
      e.live = false;
      this.stars += ROCKET_SMASH_STARS;
      this.score += ROCKET_SMASH_POINTS * this.scoreMult;
      this.events.push({ type: "smash", e });
      return;
    }
    if (this.graceT > 0) return;
    e.live = false;
    if (this.shield) {
      this.shield = false;
      this.events.push({ type: "shieldBreak", e });
      return;
    }
    this.hits++;
    this.combo = 0;
    this.stumbleT = STUMBLE_T;
    this.vx *= 0.3;
    this.events.push({ type: "hit", e, kind });
  }

  private eatBubble(e: Entity): void {
    e.live = false;
    if (e.ok) {
      this.bubblesOk++;
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.score += BUBBLE_POINTS;
      this.events.push({ type: "bubbleGood", e });
    } else {
      this.bubblesBad++;
      this.combo = 0;
      const rule = this.course.segments[e.segment ?? 0]?.rule.prompt ?? "";
      this.misses.push({ rule, label: e.label ?? "" });
      this.events.push({ type: "bubbleBad", e });
    }
  }

  private triggerGate(e: Entity): void {
    if (!e.q) {
      e.live = false;
      return;
    }
    this.distance = Math.min(this.distance, e.s - GATE_TRIGGER_DIST);
    this.speed = 0;
    this.vx = 0;
    this.y = 0;
    this.vy = 0;
    this.grounded = true;
    this.gliding = false;
    this.activeGate = e;
    this.events.push({ type: "gateQuiz", e });
  }

  /**
   * 弹窗作答结算：
   * - 答对：+100 分（5 秒内快答额外 +50 分 & +5 颗星）+ 3 秒彩虹冲刺 + 本关随机增益道具。
   * - 答错：连击清零 + 1.5 秒乌云绊倒减速，不扣已得分数和星星。
   */
  answerGate(chosen: number, fast = false): { ok: boolean; reward?: Power } | null {
    const e = this.activeGate;
    const q = e?.q;
    if (!e || !q) return null;
    this.activeGate = null;
    e.live = false;
    e.hit = chosen;
    const ok = chosen === q.correct;
    e.gateResult = ok ? "pass" : "wrong";
    if (ok) {
      const pool = this.rewardPool;
      const reward = pool[randInt(this.rand, pool.length)] ?? "magnet";
      this.score += GATE_POINTS + (fast ? GATE_FAST_BONUS : 0);
      if (fast) {
        this.fastAnswers++;
        this.stars += GATE_FAST_STARS;
      }
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.boostT = Math.max(this.boostT, GATE_BOOST_T);
      this.grantPower(reward);
      this.gateAnswers.push({ q, chosen, ok: true, fast, reward });
      this.events.push({ type: "gatePass", e, chosen, fast, reward });
      return { ok: true, reward };
    }
    this.combo = 0;
    this.stumbleT = Math.max(this.stumbleT, GATE_WRONG_STUMBLE_T);
    this.gateAnswers.push({ q, chosen, ok: false, fast: false });
    this.events.push({ type: "gateWrong", e, chosen });
    return { ok: false };
  }

  /** 题目段的进出、关底大门的提前通知。 */
  private notices(): void {
    const segs = this.course.segments;
    if (this.segment && this.distance >= this.segment.end) {
      this.events.push({ type: "segmentEnd", seg: this.segment });
      this.segment = null;
    }
    const next = segs[this.segCursor];
    if (!this.segment && next && this.distance >= next.start) {
      this.segment = next;
      this.segCursor++;
      this.events.push({ type: "segmentStart", seg: next });
    }
    const list = this.course.entities;
    while (this.noticeCursor < list.length) {
      const e = list[this.noticeCursor] as Entity;
      if (e.s > this.distance + GATE_NOTICE) break;
      if (e.kind === "gate") this.events.push({ type: "gateAhead", e });
      this.noticeCursor++;
    }
  }

  /** 可比较的快照，用于确定性测试。 */
  snapshot() {
    return {
      tick: this.tick,
      distance: this.distance,
      x: this.x,
      y: this.y,
      vx: this.vx,
      vy: this.vy,
      speed: this.speed,
      score: this.score,
      stars: this.stars,
      bigStars: this.bigStars,
      chests: this.chests,
      rings: this.rings,
      combo: this.combo,
      hits: this.hits,
      bubbles: [this.bubblesOk, this.bubblesBad],
      gates: this.gateAnswers.map((a) => [a.chosen, a.ok]),
      ended: this.ended,
    };
  }
}
