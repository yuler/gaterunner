/**
 * 键盘与触屏输入。切道指令放进队列，sim 每步取一条，
 * 这样一帧里连按两次也会在两步里各移动一条车道，不会丢输入。
 */
export class Input {
  private readonly moves: (-1 | 1)[] = [];
  private keysBoost = 0;
  boost = false;
  onView: () => void = () => {};
  /** 第一次用户手势（用于解锁音频）。 */
  onFirstGesture: () => void = () => {};
  private gestured = false;
  private touchStart: { x: number; y: number; id: number } | null = null;

  constructor(target: HTMLElement) {
    window.addEventListener("keydown", (e) => this.keydown(e));
    window.addEventListener("keyup", (e) => this.keyup(e));
    target.addEventListener("pointerdown", (e) => this.pointerdown(e));
    target.addEventListener("pointerup", (e) => this.pointerup(e));
    target.addEventListener("pointercancel", () => {
      this.touchStart = null;
    });
  }

  /** 取出一条切道指令；没有则返回 0。 */
  takeMove(): -1 | 0 | 1 {
    return this.moves.shift() ?? 0;
  }

  push(dir: -1 | 1): void {
    // 队列太长说明在疯狂连按，只保留最近几条。
    if (this.moves.length < 4) this.moves.push(dir);
  }

  private gesture(): void {
    if (this.gestured) return;
    this.gestured = true;
    this.onFirstGesture();
  }

  private keydown(e: KeyboardEvent): void {
    this.gesture();
    if (e.repeat) return;
    switch (e.code) {
      case "KeyA":
      case "ArrowLeft":
        this.push(-1);
        break;
      case "KeyD":
      case "ArrowRight":
        this.push(1);
        break;
      case "KeyW":
      case "ArrowUp":
        this.keysBoost++;
        this.boost = true;
        break;
      case "KeyC":
        this.onView();
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  private keyup(e: KeyboardEvent): void {
    if (e.code === "KeyW" || e.code === "ArrowUp") {
      this.keysBoost = Math.max(0, this.keysBoost - 1);
      this.boost = this.keysBoost > 0;
    }
  }

  private pointerdown(e: PointerEvent): void {
    this.gesture();
    if (e.pointerType === "mouse") return;
    this.touchStart = { x: e.clientX, y: e.clientY, id: e.pointerId };
  }

  private pointerup(e: PointerEvent): void {
    const s = this.touchStart;
    if (!s || s.id !== e.pointerId) return;
    this.touchStart = null;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy)) this.push(dx < 0 ? -1 : 1);
  }
}
