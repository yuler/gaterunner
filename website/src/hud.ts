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
  private lastDebug = 0;
  private hintT = 0;

  constructor() {
    window.addEventListener("keydown", (e) => {
      if (e.code === "Backquote") this.debug.hidden = !this.debug.hidden;
    });
  }

  setQuestion(text: string): void {
    this.question.textContent = text;
    this.question.classList.remove("pop");
    // 重新触发入场动画。
    void this.question.offsetWidth;
    this.question.classList.add("pop");
  }

  /** 进度 + 分数 + 连击，例如“3 / 20 · 120 分 · 连击 4”。 */
  setScore(done: number, total: number, score: number, streak: number): void {
    const parts = [`${done} / ${total}`, `${score} 分`];
    if (streak >= 2) parts.push(`连击 ${streak}`);
    this.score.textContent = parts.join(" · ");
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
