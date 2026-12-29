import type { World } from "../gfx/world.ts";
import type { Hud } from "../hud.ts";
import type { Input } from "../input.ts";
import { loadQuestions } from "../questions/index.ts";
import { FixedLoop } from "../sim/loop.ts";
import { Sim, type SimEvent } from "../sim/sim.ts";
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

export interface Effects {
  whoosh(dir: -1 | 1): void;
}

/**
 * 把局流程（Flow）、模拟（Sim）、画面（World）和界面（Hud / Ui）连起来。
 * 规则都在 Sim 里，这里只负责“什么时候推进”和“把结果显示出来”。
 */
export class Game {
  readonly flow = new Flow();
  private sim: Sim | null = null;
  private loop = new FixedLoop();
  private mode: Mode = MODES.g4;
  private subject: Subject = "mixed";
  /** 不在跑局时背景继续滚动的额外里程。 */
  private idle = 0;
  private starting = false;

  constructor(
    private readonly world: World,
    private readonly hud: Hud,
    private readonly ui: Ui,
    private readonly input: Input,
    private readonly fx: () => Effects | null,
    private readonly onRunStart: () => void,
  ) {}

  get currentMode(): Mode {
    return this.mode;
  }

  showMenu(): void {
    this.flow.toMenu();
    this.input.enabled = false;
    this.world.setLanes(this.mode.run.lanes); // 清掉上一局残留的门
    this.ui.setHud(false, false);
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
      const questions = await loadQuestions(mode.id, subject);
      this.mode = mode;
      this.subject = subject;
      this.world.setLanes(mode.run.lanes);
      this.sim = new Sim({
        seed: (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0,
        run: mode.run,
        questions,
      });
      this.loop = new FixedLoop();
      this.idle = 0;
      this.input.clear();
      this.input.enabled = true;
      this.hud.clearHint();
      this.hud.setScore(0, mode.run.rows, 0, 0);
      this.drain(0);
      this.ui.show(null);
      this.ui.setHud(true, mode.arrows);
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
    this.input.enabled = true;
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

    const sim = this.sim;
    if (sim && this.flow.simulating) {
      const steps = this.loop.advance(dt);
      for (let i = 0; i < steps; i++)
        sim.step({ move: this.input.takeMove(), boost: this.input.boost });
    } else if (this.flow.phase === "menu" || this.flow.phase === "results") {
      this.idle += IDLE_SPEED * dt;
    }

    let distance = this.idle;
    let x = 0;
    let speed = IDLE_SPEED;
    if (sim) {
      const a = this.loop.alpha;
      distance += sim.prevDistance + (sim.distance - sim.prevDistance) * a;
      x = sim.player.prevX + (sim.player.x - sim.player.prevX) * a;
      speed = this.flow.simulating ? sim.speed : IDLE_SPEED;
      this.drain(distance);
    }

    this.hud.update(dt);
    this.world.render({ dt, time, distance, x, speed, baseSpeed: this.mode.run.baseSpeed });
  }

  private drain(distance: number): void {
    const sim = this.sim;
    if (!sim) return;
    for (const e of sim.events.splice(0)) this.handle(e, sim, distance);
  }

  private handle(e: SimEvent, sim: Sim, distance: number): void {
    switch (e.type) {
      case "rowSpawn":
        this.world.assign(e.row);
        break;
      case "rowDespawn":
        this.world.release(e.id);
        break;
      case "rowActive":
        this.hud.setQuestion(e.row.q.prompt);
        break;
      case "laneChange":
        this.fx()?.whoosh(e.dir);
        break;
      case "gatePass":
        this.world.pass(e.row, e.lane, distance);
        this.hud.setScore(sim.answers.length, sim.run.rows, sim.score, sim.streak);
        break;
      case "gateWrong":
        this.world.wrong(e.row, e.lane);
        this.hud.showHint(`正确答案：${e.row.q.options[e.row.q.correct] ?? ""}`);
        this.hud.setScore(sim.answers.length, sim.run.rows, sim.score, sim.streak);
        break;
      case "runEnd":
        this.input.enabled = false;
        this.flow.runEnded();
        this.hud.setQuestion("到终点啦！");
        break;
    }
  }

  private finish(): void {
    const sim = this.sim;
    if (!sim) return;
    this.ui.setHud(false, false);
    const total = sim.run.rows;
    const record = recordBest(bestKey(this.mode.id, this.subject), {
      score: sim.score,
      correct: sim.correct,
      total,
    });
    const title =
      this.mode.id === "kid" ? "跑完啦！" : `${this.mode.name} · ${SUBJECT_NAMES[this.subject]}`;
    this.ui.showResults({
      title,
      stars: this.mode.id === "kid" ? stars(sim.correct, total) : null,
      score: sim.score,
      correct: sim.correct,
      total,
      maxStreak: sim.maxStreak,
      seconds: sim.time,
      record,
      wrong: sim.answers
        .filter((a) => !a.ok)
        .map((a) => ({
          prompt: a.q.prompt,
          chosen: a.q.options[a.chosen] ?? "",
          correct: a.q.options[a.q.correct] ?? "",
        })),
    });
  }
}
