function el(id: string): HTMLElement {
  const e = document.getElementById(id);
  if (!e) throw new Error(`#${id} missing`);
  return e;
}

export interface DebugInfo {
  fps: number;
  frameMs: number;
  p90: number;
  tier: string;
  dpr: number;
  calls: number;
  triangles: number;
  view: string;
  prewarmMs: number;
  gpu: string;
  /** 实际渲染分辨率（物理像素）。 */
  res: string;
}

export interface PowerHud {
  magnet: number;
  shield: boolean;
  double: number;
  rocket: number;
  feather: number;
}

/** DOM HUD：题目固定在屏幕上方，不受镜头影响；调试面板按 ` 键开关。 */
export class Hud {
  private readonly question = el("question");
  private readonly stars = el("sStars");
  private readonly bigStars = el("sBigStars");
  private readonly score = el("sScore");
  private readonly combo = el("sCombo");
  private readonly hint = el("hint");
  private readonly debug = el("debug");
  private readonly progress = el("progressFill");
  private readonly magnet = el("pMagnet");
  private readonly shield = el("pShield");
  private readonly double = el("pDouble");
  private readonly rocket = el("pRocket");
  private readonly feather = el("pFeather");
  private readonly segBar = el("segFill");
  private lastDebug = 0;
  private hintT = 0;
  private lastScore = "";
  private lastBigStars = "";
  private lastPowers = "";

  constructor() {
    window.addEventListener("keydown", (e) => {
      if (e.code === "Backquote") this.debug.hidden = !this.debug.hidden;
    });
  }

  /** 顶部横幅：题目段的规则、关底大门的题目；空字符串时隐藏。 */
  setQuestion(text: string, kind: "rule" | "gate" | "info" = "info"): void {
    this.question.textContent = text;
    this.question.dataset.kind = kind;
    this.question.classList.remove("pop");
    void this.question.offsetWidth;
    if (text) this.question.classList.add("pop");
  }

  /** 题目段剩余时间条（0..1），null 隐藏。 */
  setSegment(left: number | null): void {
    const bar = this.segBar.parentElement as HTMLElement;
    bar.hidden = left === null;
    if (left !== null) this.segBar.style.transform = `scaleX(${left.toFixed(3)})`;
  }

  /** 星星数、分数、连击（≥5 才显示）。只在变化时写 DOM。 */
  setScore(stars: number, score: number, combo: number): void {
    const key = `${stars}|${score}|${combo >= 5 ? combo : 0}`;
    if (key === this.lastScore) return;
    this.lastScore = key;
    this.stars.textContent = String(stars);
    this.score.textContent = String(score);
    this.combo.hidden = combo < 5;
    (this.combo.lastElementChild as HTMLElement).textContent = String(combo);
  }

  /** 关卡大金星进度（如 2/3）。 */
  setBigStars(got: number, total: number): void {
    const key = `${got}/${total}`;
    if (key === this.lastBigStars) return;
    this.lastBigStars = key;
    this.bigStars.hidden = total <= 0;
    (this.bigStars.lastElementChild as HTMLElement).textContent = key;
  }

  /** 到终点的进度（0..1）。 */
  setProgress(k: number): void {
    this.progress.style.transform = `scaleX(${Math.min(1, k).toFixed(3)})`;
  }

  setPowers(p: PowerHud): void {
    const m = Math.ceil(p.magnet);
    const d = Math.ceil(p.double);
    const r = Math.ceil(p.rocket);
    const f = Math.ceil(p.feather);
    const key = `${m}|${p.shield}|${d}|${r}|${f}`;
    if (key === this.lastPowers) return;
    this.lastPowers = key;

    this.magnet.hidden = m <= 0;
    (this.magnet.lastElementChild as HTMLElement).textContent = `${m}s`;
    this.shield.hidden = !p.shield;
    this.double.hidden = d <= 0;
    (this.double.lastElementChild as HTMLElement).textContent = `${d}s`;
    this.rocket.hidden = r <= 0;
    (this.rocket.lastElementChild as HTMLElement).textContent = `${r}s`;
    this.feather.hidden = f <= 0;
    (this.feather.lastElementChild as HTMLElement).textContent = `${f}s`;
  }

  /** 答错后或道具提示在题目下方短时显示。 */
  showHint(text: string, seconds = 1.5): void {
    this.hint.textContent = text;
    this.hint.style.opacity = "1";
    this.hintT = seconds;
  }

  clearHint(): void {
    this.hintT = 0;
    this.hint.style.opacity = "0";
  }

  update(dt: number): void {
    if (this.hintT <= 0) return;
    this.hintT -= dt;
    if (this.hintT <= 0) this.hint.style.opacity = "0";
  }

  /** 每秒刷新约 4 次，避免 DOM 写入本身影响帧率。 */
  showDebug(now: number, info: DebugInfo): void {
    if (this.debug.hidden || now - this.lastDebug < 250) return;
    this.lastDebug = now;
    this.debug.textContent = [
      `fps ${info.fps.toFixed(0)}  frame ${info.frameMs.toFixed(1)}ms  p90 ${info.p90.toFixed(1)}ms`,
      `tier ${info.tier}  dpr ${info.dpr}  view ${info.view}`,
      `calls ${info.calls}  tris ${info.triangles}  res ${info.res}`,
      `prewarm ${info.prewarmMs.toFixed(0)}ms`,
      info.gpu,
    ].join("\n");
  }
}
