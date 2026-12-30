import { MODES, type ModeId, SUBJECT_NAMES, type Subject } from "./game/modes.ts";
import { Stick } from "./stick.ts";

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

export type Screen = "menu" | "subjects" | "pause" | "results" | null;

export interface ResultView {
  title: string;
  /** 幼儿模式的评价星（1~3），四年级为 null。 */
  rating: number | null;
  score: number;
  stars: number;
  bubblesOk: number;
  bubblesBad: number;
  gatesOk: number;
  gatesTotal: number;
  maxCombo: number;
  seconds: number;
  record: boolean;
  /** 错题回顾：大门答错 + 吃错的泡泡。 */
  review: { prompt: string; chosen: string; correct: string }[];
}

export interface UiHandlers {
  pickMode(mode: ModeId): void;
  pickSubject(subject: Subject): void;
  back(): void;
  resume(): void;
  restart(): void;
  menu(): void;
  again(): void;
  modes(): void;
  toggleVoice(): void;
  pause(): void;
  /** 触屏摇杆的横向输出（-1..1）。 */
  stick(x: number): void;
}

/** DOM 叠加层：菜单、科目、暂停、结算、倒计时、幼儿模式箭头。 */
export class Ui {
  private readonly screens = {
    menu: el("menu"),
    subjects: el("subjects"),
    pause: el("pause"),
    results: el("results"),
  };
  private readonly hud = el("hud");
  private readonly countdown = el("countdown");
  private readonly arrows = el("arrows");
  private readonly voiceBtn = el<HTMLButtonElement>("voiceBtn");
  private readonly stickZone = el("stickZone");
  private readonly stick: Stick;
  current: Screen = null;

  constructor(h: UiHandlers) {
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
      b.addEventListener("click", () => h.pickMode(b.dataset.mode as ModeId));
    }
    const actions: Record<string, () => void> = {
      back: h.back,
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
    const first = screen ? this.screens[screen].querySelector<HTMLButtonElement>("button") : null;
    first?.focus({ preventScroll: true });
  }

  /**
   * arrows：幼儿模式的大箭头；touchSteer：四年级触屏的左摇杆 + 右跳跃按钮。
   */
  setHud(visible: boolean, arrows = false, touchSteer = false): void {
    this.hud.hidden = !visible;
    this.arrows.hidden = !(visible && arrows);
    const steer = visible && touchSteer;
    el("jumpBtn").hidden = !steer;
    this.stickZone.hidden = !steer;
    this.stick.release();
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
    el("resultScore").replaceChildren(`${r.score} 分 · `, icon("star"), ` ${r.stars}`);
    const parts = [`答对泡泡 ${r.bubblesOk}`, `吃错 ${r.bubblesBad}`];
    if (r.gatesTotal > 0) parts.push(`大门 ${r.gatesOk} / ${r.gatesTotal}`);
    parts.push(`最高连击 ${r.maxCombo}`, `用时 ${Math.round(r.seconds)} 秒`);
    el("resultStats").textContent = parts.join(" · ");
    el("record").hidden = !r.record;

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

  arrowButtons(): [HTMLElement, HTMLElement] {
    return [el("leftBtn"), el("rightBtn")];
  }

  jumpButton(): HTMLElement {
    return el("jumpBtn");
  }
}
