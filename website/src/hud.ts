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
  private readonly debug = el("debug");
  private lastDebug = 0;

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

  setScore(score: number, streak: number): void {
    this.score.textContent = streak >= 2 ? `${score}  ×${streak}` : String(score);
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
