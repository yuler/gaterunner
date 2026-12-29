import type { Sound } from "../audio/sound.ts";
import type { World } from "../gfx/world.ts";
import type { Hud } from "../hud.ts";
import type { Input } from "../input.ts";
import { loadContent } from "../questions/index.ts";
import type { Entity } from "../sim/entities.ts";
import { FixedLoop } from "../sim/loop.ts";
import { NO_INPUT, type RunEvent, Runner } from "../sim/runner.ts";
import { recordBest } from "../store.ts";
import type { Ui } from "../ui.ts";
import { Flow } from "./flow.ts";
import {
  bestKey,
  MODES,
  type Mode,
  type ModeId,
  SUBJECT_NAMES,
  type Subject,
  stars,
} from "./modes.ts";

/** 菜单和结算页背景的缓慢滚动速度（米/秒）。 */
const IDLE_SPEED = 5;
/** 大门在身后多远时回收它的门面槽位。 */
const GATE_RELEASE = 25;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * 把局流程（Flow）、模拟（Runner）、画面（World）和界面（Hud / Ui）连起来。
 * 规则都在 Runner 里，这里只负责“什么时候推进”和“把结果显示出来”。
 */
export class Game {
  readonly flow = new Flow();
  private run: Runner | null = null;
  private loop = new FixedLoop();
  private mode: Mode = MODES.g4;
  private subject: Subject = "mixed";
  /** 不在跑局时背景继续滚动的额外里程。 */
  private idle = 0;
  private starting = false;
  private readonly gatesShown: Entity[] = [];
  /** 当前顶部横幅显示的是哪种内容。 */
  private banner: "none" | "rule" | "gate" | "info" = "none";

  constructor(
    private readonly world: World,
    private readonly hud: Hud,
    private readonly ui: Ui,
    private readonly input: Input,
    private readonly sfx: () => Sound | null,
    private readonly onRunStart: () => void,
    private readonly touch: boolean,
  ) {}

  /** 预热用：生成一条赛道，保证每类道具的着色器都编译到。 */
  async demoEntities(): Promise<readonly Entity[]> {
    const content = await loadContent("g4", "mixed");
    const demo = new Runner({ seed: 1, tuning: MODES.g4.tuning, content });
    const kinds = new Set<string>();
    const pick: Entity[] = [];
    for (const e of demo.entities) {
      if (kinds.has(e.kind)) continue;
      kinds.add(e.kind);
      pick.push({ ...e, s: 20 + pick.length * 6 });
    }
    return pick;
  }

  get playerX(): number {
    return this.run?.x ?? 0;
  }

  showMenu(): void {
    this.flow.toMenu();
    this.input.enabled = false;
    this.ui.setHud(false);
    this.ui.setCountdown(null);
    this.ui.show("menu");
  }

  pickMode(id: ModeId): void {
    const mode = MODES[id];
    if (mode.subjects.length === 1) void this.start(mode, mode.subjects[0] as Subject);
    else {
      this.mode = mode;
      this.ui.show("subjects");
    }
  }

  pickSubject(subject: Subject): void {
    void this.start(this.mode, subject);
  }

  async start(mode: Mode, subject: Subject): Promise<void> {
    if (this.starting) return;
    this.starting = true;
    try {
      const content = await loadContent(mode.id, subject);
      this.mode = mode;
      this.subject = subject;
      this.world.newRun();
      this.gatesShown.length = 0;
      // ?seed=123 可以复现同一条赛道，方便反馈问题和调手感。
      const fixed = Number(new URLSearchParams(location.search).get("seed"));
      const seed = fixed > 0 ? fixed >>> 0 : (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0;
      console.info(`[gaterunner] seed=${seed}`);
      this.run = new Runner({ seed, tuning: mode.tuning, content });
      this.loop = new FixedLoop();
      this.idle = 0;
      this.input.mode = mode.lanes ? "lanes" : "steer";
      this.input.clear();
      this.input.enabled = true;
      this.hud.clearHint();
      this.hud.setScore(0, 0, 0);
      this.hud.setProgress(0);
      this.hud.setSegment(null);
      this.setBanner("none");
      this.drain(0);
      // ?skip=800 开局直接快进到 800 米处，用来检查后面的道具和调手感。
      const skip = Number(new URLSearchParams(location.search).get("skip"));
      if (skip > 0) {
        while (this.run.distance < Math.min(skip, mode.tuning.length - 30)) this.run.step(NO_INPUT);
        this.drain(this.run.distance);
      }
      this.ui.show(null);
      this.ui.setHud(true, mode.lanes, !mode.lanes && this.touch);
      const sig = this.flow.start();
      if (sig.type === "count") this.ui.setCountdown(sig.n);
      this.onRunStart();
    } finally {
      this.starting = false;
    }
  }

  restart(): void {
    void this.start(this.mode, this.subject);
  }

  pause(): void {
    if (!this.flow.pause()) return;
    this.input.enabled = false;
    this.input.clear();
    this.ui.show("pause");
  }

  resume(): void {
    if (!this.flow.resume()) return;
    this.input.enabled = !this.run?.ended;
    this.ui.show(null);
  }

  togglePause(): void {
    if (this.flow.phase === "paused") this.resume();
    else this.pause();
  }

  frame(dt: number, time: number): void {
    for (const s of this.flow.update(dt)) {
      if (s.type === "count") this.ui.setCountdown(s.n);
      else if (s.type === "go") {
        this.ui.setCountdown(0);
        setTimeout(() => {
          if (this.flow.phase !== "countdown") this.ui.setCountdown(null);
        }, 500);
      } else if (s.type === "results") this.finish();
    }

    const run = this.run;
    if (run && this.flow.simulating) {
      const steps = this.loop.advance(dt);
      for (let i = 0; i < steps; i++) run.step(this.input.sample());
    } else if (this.flow.phase === "menu" || this.flow.phase === "results") {
      this.idle += IDLE_SPEED * dt;
    }

    const a = this.loop.alpha;
    const distance = this.idle + (run ? lerp(run.prevDistance, run.distance, a) : 0);
    if (run) {
      this.drain(distance);
      this.hud.setScore(run.stars, run.score, run.combo);
      this.hud.setProgress(run.distance / run.tuning.length);
      this.hud.setPowers(run.magnetT, run.shield);
      const seg = run.segment;
      this.hud.setSegment(seg ? 1 - (run.distance - seg.start) / (seg.end - seg.start) : null);
      // 回收身后的大门槽位。
      while (
        this.gatesShown.length &&
        (this.gatesShown[0] as Entity).s < run.distance - GATE_RELEASE
      ) {
        this.world.gateGone(this.gatesShown.shift() as Entity);
      }
    }

    this.hud.update(dt);
    const moving = this.flow.simulating || !run;
    this.world.render({
      dt,
      time,
      distance,
      x: run ? lerp(run.prevX, run.x, a) : 0,
      y: run ? lerp(run.prevY, run.y, a) : 0,
      vy: run?.vy ?? 0,
      grounded: run?.grounded ?? true,
      speed: run && this.flow.simulating ? run.speed : moving ? IDLE_SPEED : 0,
      baseSpeed: this.mode.tuning.speedStart,
      shield: run?.shield ?? false,
      boosting: (run?.boostT ?? 0) > 0,
      entities: run?.entities ?? [],
    });
  }

  private setBanner(kind: "none" | "rule" | "gate" | "info", text = ""): void {
    this.banner = kind;
    this.hud.setQuestion(text, kind === "none" ? "info" : kind);
  }

  private drain(distance: number): void {
    const run = this.run;
    if (!run) return;
    for (const e of run.events.splice(0)) this.handle(e, distance);
  }

  private handle(e: RunEvent, distance: number): void {
    const sfx = this.sfx();
    const w = this.world;
    switch (e.type) {
      case "star":
        w.star(e.e, distance, e.combo);
        sfx?.star(e.combo);
        break;
      case "jump":
        sfx?.jump();
        break;
      case "land":
        w.land(e.impact);
        sfx?.land(e.impact);
        break;
      case "bounce":
        w.bounce(e.e);
        sfx?.bounce();
        break;
      case "hit":
        w.hit(e.e, distance);
        sfx?.hit();
        break;
      case "shieldBreak":
        w.shieldBreak(e.e, distance);
        sfx?.hit();
        break;
      case "rainbow":
        w.boost();
        sfx?.power();
        break;
      case "power":
        w.power(e.e, distance);
        sfx?.power();
        break;
      case "bubbleGood":
        w.bubbleGood(e.e, distance);
        sfx?.good();
        break;
      case "bubbleBad":
        w.bubbleBad(e.e, distance);
        sfx?.bad();
        this.hud.showHint(`「${e.e.label ?? ""}」不对哦`, 1.2);
        break;
      case "segmentStart":
        this.setBanner("rule", e.seg.rule.prompt);
        break;
      case "segmentEnd":
        if (this.banner === "rule") this.setBanner("none");
        this.hud.setSegment(null);
        break;
      case "gateAhead":
        w.gateAhead(e.e);
        this.gatesShown.push(e.e);
        if (e.e.q) this.setBanner("gate", e.e.q.prompt);
        break;
      case "gatePass":
        w.gatePass(e.e, e.lane, distance);
        sfx?.good();
        this.setBanner("none");
        break;
      case "gateWrong": {
        w.gateWrong(e.e, e.lane);
        sfx?.bad();
        const q = e.e.q;
        if (q) this.hud.showHint(`正确答案：${q.options[q.correct] ?? ""}`);
        this.setBanner("none");
        break;
      }
      case "laneChange":
        sfx?.whoosh(e.dir);
        break;
      case "finish":
        this.input.enabled = false;
        this.flow.runEnded();
        this.setBanner("info", "到终点啦！");
        break;
    }
  }

  private finish(): void {
    const run = this.run;
    if (!run) return;
    this.ui.setHud(false);
    const gatesOk = run.gateAnswers.filter((g) => g.ok).length;
    const record = recordBest(bestKey(this.mode.id, this.subject), {
      score: run.score,
      correct: run.bubblesOk + gatesOk,
      total: run.bubblesOk + run.bubblesBad + run.gateAnswers.length,
    });
    const answered = run.bubblesOk + run.bubblesBad + run.gateAnswers.length;
    const title =
      this.mode.id === "kid" ? "跑完啦！" : `${this.mode.name} · ${SUBJECT_NAMES[this.subject]}`;
    this.ui.showResults({
      title,
      rating: this.mode.id === "kid" ? stars(run.bubblesOk + gatesOk, answered) : null,
      score: run.score,
      stars: run.stars,
      bubblesOk: run.bubblesOk,
      bubblesBad: run.bubblesBad,
      gatesOk,
      gatesTotal: run.gateAnswers.length,
      maxCombo: run.maxCombo,
      seconds: run.time,
      record,
      review: [
        ...run.gateAnswers
          .filter((g) => !g.ok)
          .map((g) => ({
            prompt: g.q.prompt,
            chosen: g.q.options[g.chosen] ?? "",
            correct: g.q.options[g.q.correct] ?? "",
          })),
        ...run.misses.map((m) => ({ prompt: m.rule, chosen: m.label, correct: "" })),
      ],
    });
  }
}
