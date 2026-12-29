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

/** DOM HUD：题目固定在屏幕上方，不受镜头影响；调试面板按 ` 键开关。 */
export class Hud {
  private readonly question = el("question");
  private readonly score = el("score");
  private readonly hint = el("hint");
  private readonly debug = el("debug");
  private readonly progress = el("progressFill");
  private readonly powers = el("powers");
  private readonly segBar = el("segFill");
  private lastDebug = 0;
  private hintT = 0;
  private lastScore = "";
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
    // 重新触发入场动画。
    void this.question.offsetWidth;
    if (text) this.question.classList.add("pop");
  }

  /** 题目段剩余时间条（0..1），null 隐藏。 */
  setSegment(left: number | null): void {
    const bar = this.segBar.parentElement as HTMLElement;
    bar.hidden = left === null;
    if (left !== null) this.segBar.style.transform = `scaleX(${left.toFixed(3)})`;
  }

  /** ⭐ 星星数 · 分数 · 连击。只在变化时写 DOM。 */
  setScore(stars: number, score: number, combo: number): void {
    const parts = [`⭐ ${stars}`, `${score} 分`];
    if (combo >= 5) parts.push(`连击 ${combo}`);
    const text = parts.join(" · ");
    if (text === this.lastScore) return;
    this.lastScore = text;
    this.score.textContent = text;
  }

  /** 到终点的进度（0..1）。 */
  setProgress(k: number): void {
    this.progress.style.transform = `scaleX(${Math.min(1, k).toFixed(3)})`;
  }

  setPowers(magnetLeft: number, shield: boolean): void {
    const parts: string[] = [];
    if (magnetLeft > 0) parts.push(`🧲 ${Math.ceil(magnetLeft)}`);
    if (shield) parts.push("🛡️");
    const text = parts.join("  ");
    if (text === this.lastPowers) return;
    this.lastPowers = text;
    this.powers.textContent = text;
  }

  /** 答错后在题目下方提示正确答案，持续 seconds 秒。 */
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
