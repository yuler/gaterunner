/** 手指移动不超过这个距离（像素）、时间不超过 TAP_MS 视为“点按”。 */
const TAP_PX = 14;
const TAP_MS = 350;
/** 横向移动超过这个距离视为滑动。 */
const SWIPE_PX = 30;

/**
 * 键盘与触屏输入。切道指令放进队列，sim 每步取一条，
 * 这样一帧里连按两次也会在两步里各移动一条车道，不会丢输入。
 *
 * 触屏：左右滑动，或点按屏幕左半边 / 右半边。
 */
export class Input {
  private readonly moves: (-1 | 1)[] = [];
  private keysBoost = 0;
  boost = false;
  /** 只有一局进行中才接收切道指令。 */
  enabled = false;
  onView: () => void = () => {};
  onPause: () => void = () => {};
  /** 第一次用户手势（用于解锁音频）。 */
  onFirstGesture: () => void = () => {};
  private gestured = false;
  private touchStart: { x: number; y: number; id: number; t: number } | null = null;

  constructor(target: HTMLElement) {
    window.addEventListener("keydown", (e) => this.keydown(e));
    window.addEventListener("keyup", (e) => this.keyup(e));
    // 任何地方的第一次点按都能解锁音频（包括菜单按钮）。
    window.addEventListener("pointerdown", () => this.gesture(), { capture: true });
    target.addEventListener("pointerdown", (e) => this.pointerdown(e));
    target.addEventListener("pointerup", (e) => this.pointerup(e));
    target.addEventListener("pointercancel", () => {
      this.touchStart = null;
    });
    window.addEventListener("blur", () => {
      this.keysBoost = 0;
      this.boost = false;
    });
  }

  /** 取出一条切道指令；没有则返回 0。 */
  takeMove(): -1 | 0 | 1 {
    return this.moves.shift() ?? 0;
  }

  clear(): void {
    this.moves.length = 0;
  }

  push(dir: -1 | 1): void {
    if (!this.enabled) return;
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
      case "Escape":
      case "KeyP":
        this.onPause();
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
    if (e.pointerType === "mouse") return;
    this.touchStart = { x: e.clientX, y: e.clientY, id: e.pointerId, t: e.timeStamp };
  }

  private pointerup(e: PointerEvent): void {
    const s = this.touchStart;
    if (!s || s.id !== e.pointerId) return;
    this.touchStart = null;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
      this.push(dx < 0 ? -1 : 1);
    } else if (Math.hypot(dx, dy) < TAP_PX && e.timeStamp - s.t < TAP_MS) {
      this.push(e.clientX < window.innerWidth / 2 ? -1 : 1);
    }
  }
}
