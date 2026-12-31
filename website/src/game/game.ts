import type { Sound } from "../audio/sound.ts";
import type { World } from "../gfx/world.ts";
import type { Hud } from "../hud.ts";
import type { Input } from "../input.ts";
import { loadContent } from "../questions/index.ts";
import { type Entity, POWER_NAMES } from "../sim/entities.ts";
import {
  getLevel,
  LEVELS,
  type LevelDef,
  type LevelId,
  levelTuning,
  rateLevel,
} from "../sim/levels.ts";
import { FixedLoop } from "../sim/loop.ts";
import { NO_INPUT, type RunEvent, Runner } from "../sim/runner.ts";
import { GATE_FAST_BONUS, GATE_FAST_LIMIT, GATE_FAST_STARS, GATE_POINTS } from "../sim/tuning.ts";
import {
  levelProgress,
  recordBest,
  recordLevelResult,
  saved,
  totalStarsForMode,
  unlockedLevel,
} from "../store.ts";
import type { Ui } from "../ui.ts";
import { Flow } from "./flow.ts";
import { bestKey, MODES, type Mode, type ModeId, SUBJECT_NAMES, type Subject } from "./modes.ts";

/** 菜单和结算页背景的缓慢滚动速度（米/秒）。 */
const IDLE_SPEED = 5;
/** 大门在身后多远时回收它的门面槽位。 */
const GATE_RELEASE = 25;
/** 答题结果展示时长（秒）：答对轻快，答错多留一点时间看清正解。 */
const QUIZ_CLOSE_OK = 0.9;
const QUIZ_CLOSE_BAD = 1.4;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function speakText(text: string, lang: string): void {
  if (!saved.voice || typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = 0.95;
    synth.speak(u);
  } catch {
    // 浏览器不支持或语音包缺失时静默跳过。
  }
}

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
  private level: LevelDef = LEVELS[0] as LevelDef;
  /** 不在跑局时背景继续滚动的额外里程。 */
  private idle = 0;
  private starting = false;
  private readonly gatesShown: Entity[] = [];
  /** 当前顶部横幅显示的是哪种内容。 */
  private banner: "none" | "rule" | "gate" | "info" = "none";
  /** 弹窗答题状态：快答剩余时间、结果展示倒计时、本局总门数。 */
  private quizFastLeft = 0;
  private quizCloseLeft = 0;
  private quizTotal = 0;

  constructor(
    private readonly world: World,
    private readonly hud: Hud,
    private readonly ui: Ui,
    private readonly input: Input,
    private readonly sfx: () => Sound | null,
    private readonly onRunStart: () => void,
    private readonly touch: boolean,
  ) {}

  /** 预热用：生成全道具赛道，保证每类道具的着色器都编译到。 */
  async demoEntities(): Promise<readonly Entity[]> {
    const content = await loadContent("g4", "mixed");
    const lvl = LEVELS[LEVELS.length - 1] as LevelDef;
    const demo = new Runner({ seed: lvl.seed, tuning: levelTuning(lvl, false), content });
    const kinds = new Set<string>();
    const pick: Entity[] = [];
    for (const e of demo.entities) {
      if (kinds.has(e.kind)) continue;
      kinds.add(e.kind);
      pick.push({ ...e, s: 20 + pick.length * 6 });
    }
    return pick;
  }

  showMenu(): void {
    this.flow.toMenu();
    this.world.setQuizFocus(false);
    this.world.setTheme((LEVELS[0] as LevelDef).theme);
    this.quizFastLeft = 0;
    this.quizCloseLeft = 0;
    this.input.enabled = false;
    this.ui.setHud(false);
    this.ui.setCountdown(null);
    this.ui.show("menu");
  }

  pickMode(id: ModeId): void {
    const mode = MODES[id];
    this.mode = mode;
    if (mode.subjects.length === 1) {
      this.subject = mode.subjects[0] as Subject;
      this.showLevels();
    } else {
      this.ui.show("subjects");
    }
  }

  pickSubject(subject: Subject): void {
    this.subject = subject;
    this.showLevels();
  }

  showLevels(): void {
    this.flow.toMenu();
    this.world.setQuizFocus(false);
    this.input.enabled = false;
    this.ui.setHud(false);
    this.ui.setCountdown(null);
    const maxUnlocked = unlockedLevel(this.mode.id);
    const cards = LEVELS.map((level) => {
      const prog = levelProgress(this.mode.id, level.id);
      return {
        level,
        unlocked: level.id <= maxUnlocked,
        stars: prog?.stars ?? 0,
        bestScore: prog?.bestScore ?? 0,
      };
    });
    const title =
      this.mode.id === "kid"
        ? "幼儿启蒙 · 选关"
        : `${this.mode.name} · ${SUBJECT_NAMES[this.subject]}`;
    this.ui.showLevels(
      title,
      totalStarsForMode(this.mode.id, LEVELS.length),
      LEVELS.length * 3,
      cards,
    );
  }

  levelsBack(): void {
    if (this.mode.subjects.length === 1) this.showMenu();
    else this.ui.show("subjects");
  }

  pickLevel(id: LevelId): void {
    const level = getLevel(id);
    void this.start(this.mode, this.subject, level);
  }

  nextLevel(): void {
    if (this.level.id >= LEVELS.length) {
      this.showLevels();
      return;
    }
    void this.start(this.mode, this.subject, getLevel(this.level.id + 1));
  }

  async start(mode: Mode, subject: Subject, level: LevelDef = this.level): Promise<void> {
    if (this.starting) return;
    this.starting = true;
    try {
      const content = await loadContent(mode.id, subject);
      this.mode = mode;
      this.subject = subject;
      this.level = level;
      this.world.newRun();
      this.world.setTheme(level.theme);
      this.world.setQuizFocus(false);
      this.gatesShown.length = 0;
      this.quizFastLeft = 0;
      this.quizCloseLeft = 0;
      const params = new URLSearchParams(location.search);
      // 地形默认用关卡固定种子（?seed=123 可覆盖），题目每次用随机种子抽新题。
      const fixed = Number(params.get("seed"));
      const seed = fixed > 0 ? fixed >>> 0 : level.seed;
      const quizSeed = fixed > 0 ? seed : (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0;
      console.info(`[gaterunner] level=${level.id} seed=${seed} quizSeed=${quizSeed}`);
      const tuning = levelTuning(level, mode.id === "kid");
      this.run = new Runner({ seed, quizSeed, tuning, content });
      this.quizTotal = this.run.entities.filter((e) => e.kind === "gate").length;
      this.loop = new FixedLoop();
      this.idle = 0;
      this.input.clear();
      this.input.enabled = true;
      this.hud.clearHint();
      this.hud.setScore(0, 0, 0);
      this.hud.setBigStars(0, this.run.bigStarsTotal);
      this.hud.setProgress(0);
      this.hud.setSegment(null);
      this.hud.setPowers({ magnet: 0, shield: false, double: 0, rocket: 0, feather: 0 });
      this.setBanner("info", `第 ${level.id} 关 · ${level.name}`);
      const firstTip = level.newFeatures[0];
      if (firstTip) this.hud.showHint(`${firstTip.name}：${firstTip.tip}`, 3.4);
      this.drain(0);
      // ?skip=800 开局直接快进到 800 米处，用来检查后面的道具和调手感。
      const skip = Number(params.get("skip"));
      if (skip > 0) {
        while (this.run.distance < Math.min(skip, tuning.length - 30)) {
          if (this.run.activeGate) this.run.answerGate(this.run.activeGate.q?.correct ?? 0, false);
          this.run.step(NO_INPUT);
        }
        this.drain(this.run.distance);
      }
      this.ui.show(null);
      this.ui.setHud(true, this.touch);
      const sig = this.flow.start();
      if (sig.type === "count") this.ui.setCountdown(sig.n);
      this.onRunStart();
    } finally {
      this.starting = false;
    }
  }

  restart(): void {
    void this.start(this.mode, this.subject, this.level);
  }

  pause(): void {
    if (!this.flow.pause()) return;
    this.input.enabled = false;
    this.input.clear();
    this.ui.show("pause");
  }

  resume(): void {
    if (!this.flow.resume()) return;
    if (this.flow.phase === "quiz") {
      this.input.enabled = false;
      this.ui.show("quiz");
      return;
    }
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
        if (this.banner === "info") this.setBanner("none");
        setTimeout(() => {
          if (this.flow.phase !== "countdown") this.ui.setCountdown(null);
        }, 500);
      } else if (s.type === "results") this.finish();
    }

    const run = this.run;
    if (run && this.flow.simulating) {
      const steps = this.loop.advance(dt);
      for (let i = 0; i < steps; i++) {
        run.step(this.input.sample());
        if (run.activeGate) break;
      }
    } else if (this.flow.phase === "quiz") {
      this.updateQuiz(dt);
    } else if (this.flow.phase === "menu" || this.flow.phase === "results") {
      this.idle += IDLE_SPEED * dt;
    }

    const a = this.loop.alpha;
    const distance = this.idle + (run ? lerp(run.prevDistance, run.distance, a) : 0);
    if (run) {
      this.drain(distance);
      this.hud.setScore(run.stars, run.score, run.combo);
      this.hud.setBigStars(run.bigStars, run.bigStarsTotal);
      this.hud.setProgress(run.distance / run.tuning.length);
      this.hud.setPowers({
        magnet: run.magnetT,
        shield: run.shield,
        double: run.doubleT,
        rocket: run.rocketT,
        feather: run.featherT,
      });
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
      simTime: run ? run.time : 0,
      distance,
      x: run ? lerp(run.prevX, run.x, a) : 0,
      y: run ? lerp(run.prevY, run.y, a) : 0,
      vy: run?.vy ?? 0,
      grounded: run?.grounded ?? true,
      speed: run && this.flow.simulating ? run.speed : moving ? IDLE_SPEED : 0,
      baseSpeed: run?.tuning.speedStart ?? this.mode.tuning.speedStart,
      shield: run?.shield ?? false,
      boosting: (run?.boostT ?? 0) > 0,
      rocket: (run?.rocketT ?? 0) > 0,
      feather: (run?.featherT ?? 0) > 0,
      gliding: run?.gliding ?? false,
      progress: run ? run.distance / run.tuning.length : 0,
      combo: run?.combo ?? 0,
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
      case "bigStar":
        w.bigStar(e.e, distance);
        sfx?.bigStar();
        this.hud.showHint(`收集大金星 ${e.count} / ${this.run?.bigStarsTotal ?? 3} ★`, 1.4);
        break;
      case "chest":
        w.chest(e.e, distance);
        sfx?.chest();
        this.hud.showHint(
          e.reward ? `神秘宝箱！+10★ · 获得${POWER_NAMES[e.reward]}` : "神秘宝箱！+10★",
          1.5,
        );
        break;
      case "ring":
        w.ring(e.e, distance);
        sfx?.ring();
        break;
      case "smash":
        w.smash(e.e, distance);
        sfx?.smash();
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
        this.hud.showHint(`获得${POWER_NAMES[e.power]}！`, 1.2);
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
        break;
      case "gateQuiz":
        this.openQuiz(e.e);
        break;
      case "gatePass":
        w.gatePass(e.e, distance);
        sfx?.good();
        this.setBanner("none");
        break;
      case "gateWrong":
        w.gateWrong(e.e, distance);
        sfx?.bad();
        this.setBanner("none");
        break;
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

  private openQuiz(gate: Entity): void {
    const q = gate.q;
    const run = this.run;
    if (!q || !run || !this.flow.enterQuiz()) return;
    this.input.enabled = false;
    this.input.clear();
    this.ui.setTouchControls(false);
    this.world.setQuizFocus(true);
    this.setBanner("none");
    this.quizFastLeft = GATE_FAST_LIMIT;
    this.quizCloseLeft = 0;

    const lang = this.subject === "english" ? "en-US" : "zh-CN";
    const canSpeak = this.mode.id === "kid" || this.subject === "english";
    const speak = () => speakText(q.prompt, lang);

    this.ui.showQuiz({
      q,
      index: run.gateAnswers.length + 1,
      total: this.quizTotal,
      kid: this.mode.id === "kid",
      canSpeak,
      onSpeak: speak,
      onAnswer: (choice) => this.submitQuiz(choice),
    });
    if (canSpeak) speak();
  }

  private submitQuiz(choice: number): void {
    const run = this.run;
    const q = run?.activeGate?.q;
    if (!run || !q) return;
    const fast = this.quizFastLeft > 0;
    const res = run.answerGate(choice, fast);
    if (!res) return;
    this.drain(run.distance);
    this.ui.showQuizResult({
      chosen: choice,
      correct: q.correct,
      ok: res.ok,
      fast,
      points: GATE_POINTS + (fast ? GATE_FAST_BONUS : 0),
      fastStars: GATE_FAST_STARS,
      reward: res.reward,
      correctText: q.options[q.correct] ?? "",
    });
    this.quizCloseLeft = res.ok ? QUIZ_CLOSE_OK : QUIZ_CLOSE_BAD;
  }

  private updateQuiz(dt: number): void {
    if (this.quizCloseLeft > 0) {
      this.quizCloseLeft -= dt;
      if (this.quizCloseLeft <= 0) this.closeQuiz();
      return;
    }
    this.quizFastLeft = Math.max(0, this.quizFastLeft - dt);
    this.ui.updateQuizFast(this.quizFastLeft / GATE_FAST_LIMIT);
  }

  private closeQuiz(): void {
    this.quizCloseLeft = 0;
    this.world.setQuizFocus(false);
    if (!this.flow.exitQuiz()) return;
    this.ui.show(null);
    this.ui.setTouchControls(this.touch);
    this.input.enabled = !this.run?.ended;
  }

  private finish(): void {
    const run = this.run;
    if (!run) return;
    this.ui.setHud(false);
    const gatesOk = run.gateAnswers.filter((g) => g.ok).length;
    const gatesTotal = run.gateAnswers.length;
    const rating = rateLevel({
      cleared: true,
      gatesOk,
      gatesTotal,
      bigStars: run.bigStars,
      bigStarsTotal: run.bigStarsTotal,
    });
    recordBest(bestKey(this.mode.id, this.subject), {
      score: run.score,
      correct: gatesOk,
      total: gatesTotal,
    });
    const { record, newlyUnlocked } = recordLevelResult(
      this.mode.id,
      this.level.id,
      LEVELS.length,
      {
        score: run.score,
        stars: rating.stars,
        cleared: rating.cleared,
        quizOk: rating.quizOk,
        allBigStars: rating.allBigStars,
      },
    );
    const title = `第 ${this.level.id} 关 · ${this.level.name}`;
    this.ui.showResults({
      title,
      rating: rating.stars,
      score: run.score,
      stars: run.stars,
      gatesOk,
      gatesTotal,
      fastAnswers: run.fastAnswers,
      maxCombo: run.maxCombo,
      seconds: run.time,
      record,
      newlyUnlocked,
      hasNextLevel: this.level.id < LEVELS.length,
      criteria: [
        { label: "跑过终点拱门", ok: rating.cleared },
        {
          label: `答题达标（${gatesOk} / ${gatesTotal}，需 ≥ ${rating.quizRequired}）`,
          ok: rating.quizOk,
        },
        { label: `收集大金星（${run.bigStars} / ${run.bigStarsTotal}）`, ok: rating.allBigStars },
      ],
      review: run.gateAnswers
        .filter((g) => !g.ok)
        .map((g) => ({
          prompt: g.q.prompt,
          chosen: g.q.options[g.chosen] ?? "",
          correct: g.q.options[g.q.correct] ?? "",
        })),
    });
  }
}
