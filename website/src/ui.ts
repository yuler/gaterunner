import { MODES, type ModeId, SUBJECT_NAMES, type Subject } from "./game/modes.ts";
import type { Question } from "./sim/content.ts";
import { POWER_NAMES, type Power } from "./sim/entities.ts";
import type { LevelDef, LevelId } from "./sim/levels.ts";
import { JumpPad, Stick } from "./stick.ts";

/** Banana3 素材槽位目录：图片放到 website/public/assets/quiz/ 后自动生效，缺失时无缝回退到内置 SVG。 */
const QUIZ_ASSET_DIR = "/assets/quiz";
const MASCOT_MOUTHS = {
  think: "M28 41q4 2 8 0",
  happy: "M25 39q7 8 14 0",
  oops: "M27 43q5-5 10 0",
} as const;

function tryLoadImg(img: HTMLImageElement, fallback: Element | null, src: string): void {
  img.hidden = true;
  fallback?.toggleAttribute("hidden", false);
  img.onload = () => {
    img.hidden = false;
    fallback?.toggleAttribute("hidden", true);
  };
  img.onerror = () => {
    img.hidden = true;
    fallback?.toggleAttribute("hidden", false);
  };
  img.src = src;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** 引用 index.html 里的 SVG 图标（<symbol id="i-name">）。 */
function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ic");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

/** 科目按钮的颜色和徽章字。 */
const SUBJECT_STYLE: Record<Subject, { cls: string; glyph: string }> = {
  math: { cls: "orange", glyph: "+" },
  chinese: { cls: "kid", glyph: "文" },
  english: { cls: "", glyph: "A" },
  mixed: { cls: "purple", glyph: "★" },
  all: { cls: "green", glyph: "★" },
};

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`#${id} missing`);
  return e as T;
}

export type Screen = "menu" | "subjects" | "levels" | "quiz" | "pause" | "results" | null;

export interface LevelCardView {
  level: LevelDef;
  unlocked: boolean;
  stars: number;
  bestScore: number;
}

export interface QuizView {
  q: Question;
  index: number;
  total: number;
  kid: boolean;
  canSpeak: boolean;
  onAnswer: (choice: number) => void;
  onSpeak?: () => void;
}

export interface QuizResultView {
  chosen: number;
  correct: number;
  ok: boolean;
  fast: boolean;
  points: number;
  fastStars: number;
  reward?: Power;
  correctText: string;
}

export interface ResultView {
  title: string;
  /** 关卡星级（0~3）。 */
  rating: number | null;
  score: number;
  stars: number;
  gatesOk: number;
  gatesTotal: number;
  fastAnswers: number;
  maxCombo: number;
  seconds: number;
  record: boolean;
  newlyUnlocked?: boolean;
  hasNextLevel?: boolean;
  criteria?: { label: string; ok: boolean }[];
  /** 错题回顾。 */
  review: { prompt: string; chosen: string; correct: string }[];
}

export interface UiHandlers {
  pickMode(mode: ModeId): void;
  pickSubject(subject: Subject): void;
  pickLevel(levelId: LevelId): void;
  back(): void;
  levelsBack(): void;
  openLevels(): void;
  nextLevel(): void;
  resume(): void;
  restart(): void;
  menu(): void;
  again(): void;
  modes(): void;
  toggleVoice(): void;
  pause(): void;
  /** 触屏摇杆的横向输出（-1..1）。 */
  stick(x: number): void;
  /** 触屏跳跃热区的按住/松开状态。 */
  jump(down: boolean): void;
}

/** DOM 叠加层：菜单、科目、选关、暂停、结算、倒计时、触屏摇杆与跳跃区。 */
export class Ui {
  private readonly screens = {
    menu: el("menu"),
    subjects: el("subjects"),
    levels: el("levels"),
    quiz: el("quiz"),
    pause: el("pause"),
    results: el("results"),
  };
  private readonly hud = el("hud");
  private readonly countdown = el("countdown");
  private readonly voiceBtn = el<HTMLButtonElement>("voiceBtn");
  private readonly stickZone = el("stickZone");
  private readonly jumpZone = el("jumpZone");
  private readonly stick: Stick;
  private readonly jumpPad: JumpPad;
  private readonly levelGrid = el("levelGrid");
  private readonly levelsTitle = el("levelsTitle");
  private readonly levelsTotal = el("levelsTotal");
  private readonly nextLevelBtn = el<HTMLButtonElement>("nextLevelBtn");
  private readonly unlockNotice = el("unlockNotice");
  private readonly starCriteria = el("starCriteria");
  private readonly quizCard = el("quizCard");
  private readonly quizMascot = el("quizMascot");
  private readonly quizMascotImg = el<HTMLImageElement>("quizMascotImg");
  private readonly quizMascotSvg = el("quizMascotSvg");
  private readonly quizMascotMouth = el("quizMascotMouth");
  private readonly quizIndex = el("quizIndex");
  private readonly quizFast = el("quizFast");
  private readonly quizFastImg = el<HTMLImageElement>("quizFastImg");
  private readonly quizFastSvg = el("quizFastSvg");
  private readonly quizFastLabel = el("quizFastLabel");
  private readonly quizFastFill = el("quizFastFill");
  private readonly quizPrompt = el("quizPrompt");
  private readonly quizSpeak = el<HTMLButtonElement>("quizSpeak");
  private readonly quizOptions = el("quizOptions");
  private readonly quizFeedback = el("quizFeedback");
  private readonly quizTip = el("quizTip");
  private quizButtons: HTMLButtonElement[] = [];
  private quizOnAnswer: ((choice: number) => void) | null = null;
  private quizOnSpeak: (() => void) | null = null;
  private quizLocked = false;
  private readonly onPickLevel: (id: LevelId) => void;
  current: Screen = null;

  constructor(h: UiHandlers) {
    this.onPickLevel = h.pickLevel;
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
      b.addEventListener("click", () => h.pickMode(b.dataset.mode as ModeId));
    }
    const actions: Record<string, () => void> = {
      back: h.back,
      levelsBack: h.levelsBack,
      levels: h.openLevels,
      nextLevel: h.nextLevel,
      resume: h.resume,
      restart: h.restart,
      menu: h.menu,
      again: h.again,
      modes: h.modes,
    };
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-action]")) {
      const fn = actions[b.dataset.action ?? ""];
      if (fn) b.addEventListener("click", () => fn());
    }
    this.voiceBtn.addEventListener("click", h.toggleVoice);
    el("pauseBtn").addEventListener("click", (e) => {
      (e.currentTarget as HTMLElement).blur();
      h.pause();
    });

    this.stick = new Stick(this.stickZone, el("stickBase"), el("stickKnob"), h.stick);
    this.jumpPad = new JumpPad(this.jumpZone, el("jumpBtn"), h.jump);
    tryLoadImg(this.quizFastImg, this.quizFastSvg, `${QUIZ_ASSET_DIR}/badge-fast.png`);
    this.quizSpeak.addEventListener("click", () => this.quizOnSpeak?.());
    window.addEventListener("keydown", (e) => this.onQuizKey(e));

    const list = el("subjectList");
    for (const s of MODES.g4.subjects) {
      const b = document.createElement("button");
      const st = SUBJECT_STYLE[s];
      b.className = `big ${st.cls}`.trim();
      b.type = "button";
      const glyph = document.createElement("span");
      glyph.className = "glyph";
      glyph.textContent = st.glyph;
      b.append(glyph, SUBJECT_NAMES[s]);
      b.addEventListener("click", () => h.pickSubject(s));
      list.append(b);
    }
  }

  show(screen: Screen): void {
    this.current = screen;
    for (const [name, node] of Object.entries(this.screens)) node.hidden = name !== screen;
    const first = screen
      ? this.screens[screen].querySelector<HTMLButtonElement>("button:not(:disabled)")
      : null;
    first?.focus({ preventScroll: true });
  }

  showLevels(title: string, totalStars: number, maxStars: number, cards: LevelCardView[]): void {
    this.levelsTitle.textContent = title;
    (this.levelsTotal.lastElementChild as HTMLElement).textContent = `${totalStars} / ${maxStars}`;
    this.levelGrid.replaceChildren();
    for (const c of cards) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lvl-btn";
      btn.disabled = !c.unlocked;
      btn.style.setProperty("--c1", c.level.theme.cardFrom);
      btn.style.setProperty("--c2", c.level.theme.cardTo);
      btn.style.setProperty("--c3", c.level.theme.cardShadow);

      const top = document.createElement("div");
      top.className = "lvl-top";
      const num = document.createElement("span");
      num.className = "lvl-num";
      if (!c.unlocked) num.append(icon("lock"), `第 ${c.level.id} 关`);
      else num.textContent = `第 ${c.level.id} 关`;
      const st = document.createElement("span");
      st.className = "lvl-stars";
      st.textContent = c.unlocked ? "★".repeat(c.stars) + "☆".repeat(3 - c.stars) : "未解锁";
      top.append(num, st);

      const name = document.createElement("div");
      name.className = "lvl-name";
      name.textContent = c.level.name;

      const sub = document.createElement("div");
      sub.className = "lvl-sub";
      sub.textContent = c.level.subtitle;

      const tags = document.createElement("div");
      tags.className = "lvl-tags";
      for (const f of c.level.newFeatures) {
        const tag = document.createElement("span");
        tag.className = "lvl-tag";
        tag.title = f.tip;
        tag.append(icon(f.icon), f.name);
        tags.append(tag);
      }

      btn.append(top, name, sub, tags);
      btn.addEventListener("click", () => this.onPickLevel(c.level.id));
      this.levelGrid.append(btn);
    }
    this.show("levels");
  }

  /**
   * touchControls：触屏设备（iPad / 手机）的左摇杆 + 右跳跃热区。
   */
  setHud(visible: boolean, touchControls = false): void {
    this.hud.hidden = !visible;
    this.setTouchControls(visible && touchControls);
  }

  /** 答题弹窗期间临时隐藏摇杆和跳跃区，避免误触。 */
  setTouchControls(visible: boolean): void {
    this.stickZone.hidden = !visible;
    this.jumpZone.hidden = !visible;
    this.stick.release();
    this.jumpPad.release();
  }

  showQuiz(v: QuizView): void {
    this.quizLocked = false;
    this.quizOnAnswer = v.onAnswer;
    this.quizOnSpeak = v.onSpeak ?? null;
    this.quizCard.dataset.kid = v.kid ? "1" : "0";
    this.setQuizMascot("think");
    this.quizIndex.textContent = v.total > 0 ? `第 ${v.index} / ${v.total} 题` : `第 ${v.index} 题`;
    this.quizPrompt.textContent = v.q.prompt;
    this.quizSpeak.hidden = !v.canSpeak;
    this.quizFeedback.textContent = "";
    this.quizFeedback.className = "";
    this.updateQuizFast(1);

    const n = v.q.options.length;
    this.quizOptions.className = n === 3 ? "cols-3" : "";
    this.quizOptions.replaceChildren();
    this.quizButtons = v.q.options.map((text, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quiz-opt";
      const key = document.createElement("span");
      key.className = "key";
      key.textContent = String(idx + 1);
      const label = document.createElement("span");
      label.textContent = text;
      const mark = document.createElement("span");
      mark.className = "mark";
      btn.append(key, label, mark);
      btn.addEventListener("click", () => this.pickQuiz(idx));
      this.quizOptions.append(btn);
      return btn;
    });

    const keys = v.q.options.map((_, i) => `<kbd>${i + 1}</kbd>`).join(" ");
    this.quizTip.innerHTML = `点击选项，或按键盘 ${keys} 作答`;
    this.show("quiz");
  }

  updateQuizFast(ratio: number): void {
    const k = Math.max(0, Math.min(1, ratio));
    this.quizFastFill.style.transform = `scaleX(${k.toFixed(3)})`;
    const expired = k <= 0;
    this.quizFast.classList.toggle("expired", expired);
    this.quizFastLabel.textContent = expired ? "慢慢想，不限时" : "快答奖励";
  }

  showQuizResult(r: QuizResultView): void {
    this.quizLocked = true;
    this.setQuizMascot(r.ok ? "happy" : "oops");
    this.quizButtons.forEach((btn, idx) => {
      btn.disabled = true;
      const mark = btn.querySelector(".mark");
      if (idx === r.correct) {
        btn.classList.add("is-correct");
        if (mark) mark.textContent = "✓";
      } else if (idx === r.chosen && !r.ok) {
        btn.classList.add("is-wrong");
        if (mark) mark.textContent = "✗";
      } else {
        btn.classList.add("is-dim");
      }
    });

    this.quizFeedback.className = r.ok ? "ok" : "bad";
    this.quizFeedback.replaceChildren();
    if (r.ok) {
      const parts = [`答对啦！+${r.points} 分`];
      if (r.fast) parts.push(`快答 +${r.fastStars}★`);
      parts.push("彩虹冲刺！");
      this.quizFeedback.append(document.createTextNode(parts.join(" · ")));
      if (r.reward) {
        const rewardName = POWER_NAMES[r.reward];
        const ic = icon(r.reward);
        ic.classList.add(r.reward);
        if (r.reward === "magnet" || r.reward === "shield") {
          const img = document.createElement("img");
          img.alt = rewardName;
          tryLoadImg(img, ic as unknown as HTMLElement, `${QUIZ_ASSET_DIR}/reward-${r.reward}.png`);
          this.quizFeedback.append(document.createTextNode(" · 获得"), img, ic, rewardName);
        } else {
          this.quizFeedback.append(document.createTextNode(" · 获得"), ic, rewardName);
        }
      }
    } else {
      this.quizFeedback.textContent = `正确答案：${r.correctText} · 小心乌云减速，继续加油！`;
    }
  }

  private setQuizMascot(mood: "think" | "happy" | "oops"): void {
    this.quizMascot.dataset.mood = mood;
    this.quizMascotMouth.setAttribute("d", MASCOT_MOUTHS[mood]);
    tryLoadImg(this.quizMascotImg, this.quizMascotSvg, `${QUIZ_ASSET_DIR}/yunbao-${mood}.png`);
  }

  private pickQuiz(idx: number): void {
    if (this.quizLocked || this.current !== "quiz") return;
    this.quizLocked = true;
    this.quizOnAnswer?.(idx);
  }

  private onQuizKey(e: KeyboardEvent): void {
    if (this.current !== "quiz" || this.quizLocked || e.repeat) return;
    const n = this.quizButtons.length;
    if (n === 0) return;

    const digit = e.code.startsWith("Digit")
      ? Number(e.code.slice(5))
      : e.code.startsWith("Numpad")
        ? Number(e.code.slice(6))
        : 0;
    if (digit >= 1 && digit <= n) {
      e.preventDefault();
      this.pickQuiz(digit - 1);
      return;
    }
    const active = this.quizButtons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.code === "ArrowRight" || e.code === "ArrowDown" || e.code === "KeyD") {
      e.preventDefault();
      this.quizButtons[(active + 1 + n) % n]?.focus();
    } else if (e.code === "ArrowLeft" || e.code === "ArrowUp" || e.code === "KeyA") {
      e.preventDefault();
      this.quizButtons[(active - 1 + n) % n]?.focus();
    } else if ((e.code === "Space" || e.code === "Enter") && active >= 0) {
      e.preventDefault();
      this.pickQuiz(active);
    }
  }

  setVoice(on: boolean): void {
    this.voiceBtn.replaceChildren(
      icon(on ? "sound-on" : "sound-off"),
      on ? "语音：开" : "语音：关",
    );
  }

  setCountdown(n: number | null): void {
    if (n === null) {
      this.countdown.hidden = true;
      return;
    }
    this.countdown.hidden = false;
    this.countdown.textContent = n > 0 ? String(n) : "冲！";
    this.countdown.classList.remove("pop");
    void this.countdown.offsetWidth;
    this.countdown.classList.add("pop");
  }

  showResults(r: ResultView): void {
    el("resultTitle").textContent = r.title;
    const stars = el("stars");
    stars.hidden = r.rating === null;
    if (r.rating !== null) stars.textContent = "★".repeat(r.rating) + "☆".repeat(3 - r.rating);
    this.unlockNotice.hidden = !r.newlyUnlocked;
    this.nextLevelBtn.hidden = !r.hasNextLevel;
    el("resultScore").replaceChildren(`${r.score} 分 · `, icon("star"), ` ${r.stars}`);
    const parts = [`答对 ${r.gatesOk} / ${r.gatesTotal} 题`];
    if (r.fastAnswers > 0) parts.push(`快答 ${r.fastAnswers} 次`);
    parts.push(`最高连击 ${r.maxCombo}`, `用时 ${Math.round(r.seconds)} 秒`);
    el("resultStats").textContent = parts.join(" · ");
    el("record").hidden = !r.record;

    this.starCriteria.replaceChildren();
    if (r.criteria && r.criteria.length > 0) {
      this.starCriteria.hidden = false;
      for (const c of r.criteria) {
        const li = document.createElement("li");
        if (c.ok) li.className = "ok";
        const label = document.createElement("span");
        label.textContent = c.label;
        const mark = document.createElement("span");
        mark.textContent = c.ok ? "★ 已达成" : "☆ 未达成";
        li.append(label, mark);
        this.starCriteria.append(li);
      }
    } else {
      this.starCriteria.hidden = true;
    }

    const review = el("review");
    review.replaceChildren();
    if (r.review.length === 0) {
      const li = document.createElement("li");
      li.textContent = "一个都没错，太棒了！";
      review.append(li);
    }
    for (const w of r.review) {
      const li = document.createElement("li");
      const q = document.createElement("div");
      q.textContent = w.prompt;
      const a = document.createElement("div");
      const bad = document.createElement("s");
      bad.textContent = w.chosen;
      const good = document.createElement("b");
      good.textContent = w.correct;
      if (w.correct) a.append("你选了 ", bad, "，正确答案是 ", good);
      else a.append("吃了 ", bad, "，它不符合规则");
      li.append(q, a);
      review.append(li);
    }
    this.show("results");
  }
}
