import { NO_INPUT, type RunInput } from "./sim/runner.ts";

/** 手指移动不超过这个距离（像素）、时间不超过 TAP_MS 视为“点按”。 */
const TAP_PX = 14;
const TAP_MS = 350;
/** 横向滑动超过这个距离视为“换道”（幼儿模式）。 */
const SWIPE_PX = 30;
/** 向上滑超过这个距离视为“跳”。 */
const SWIPE_UP_PX = 40;
/** 上滑起跳时模拟按住跳跃键的时长（毫秒），相当于一次中等高度的跳。 */
const SWIPE_JUMP_MS = 180;

export type InputMode = "steer" | "lanes";

/**
 * 键盘与触屏输入，每个 sim 步调用一次 sample() 取输入。
 *
 * - 连续模式（四年级）：A/D、←/→ 按住转向；触屏用左下角的摇杆（模拟量 -1..1）；
 *   空格 / W / ↑、右下角跳跃按钮或在画面上上滑起跳（按住跳得更高）。
 * - 车道模式（幼儿）：按一下换一条道，点屏幕左右两边或大箭头按钮。
 */
export class Input {
  mode: InputMode = "steer";
  /** 只有一局进行中才接收操作。 */
  enabled = false;
  onView: () => void = () => {};
  onPause: () => void = () => {};
  /** 第一次用户手势（用于解锁音频）。 */
  onFirstGesture: () => void = () => {};

  private readonly laneMoves: (-1 | 1)[] = [];
  private left = false;
  private right = false;
  /** 摇杆横向输出，-1..1。 */
  private stick = 0;
  private jumpKey = false;
  private jumpButton = false;
  private jumpPulseUntil = 0;
  private gestured = false;
  private touch: {
    id: number;
    x0: number;
    y0: number;
    t0: number;
    jumped: boolean;
  } | null = null;

  constructor(target: HTMLElement) {
    window.addEventListener("keydown", (e) => this.keydown(e));
    window.addEventListener("keyup", (e) => this.keyup(e));
    // 任何地方的第一次点按都能解锁音频（包括菜单按钮）。
    window.addEventListener("pointerdown", () => this.gesture(), { capture: true });
    target.addEventListener("pointerdown", (e) => this.pointerdown(e));
    target.addEventListener("pointermove", (e) => this.pointermove(e));
    target.addEventListener("pointerup", (e) => this.pointerup(e));
    target.addEventListener("pointercancel", () => {
      this.touch = null;
    });
    window.addEventListener("blur", () => this.releaseAll());
  }

  /** 每个 sim 步调用一次。 */
  sample(): RunInput {
    if (!this.enabled) return NO_INPUT;
    const keys = (this.right ? 1 : 0) - (this.left ? 1 : 0);
    return {
      steer: Math.max(-1, Math.min(1, keys + this.stick)),
      targetX: null,
      jump: this.jumpKey || this.jumpButton || performance.now() < this.jumpPulseUntil,
      lane: this.laneMoves.shift() ?? 0,
    };
  }

  clear(): void {
    this.laneMoves.length = 0;
    this.releaseAll();
  }

  /** 幼儿模式换道（大箭头按钮也调用这个）。 */
  pushLane(dir: -1 | 1): void {
    if (!this.enabled || this.mode !== "lanes") return;
    if (this.laneMoves.length < 3) this.laneMoves.push(dir);
  }

  /** 屏幕上的跳跃按钮。 */
  setJumpButton(down: boolean): void {
    this.jumpButton = down && this.enabled;
  }

  /** 屏幕摇杆的横向输出（-1..1），松手时传 0。 */
  setStick(v: number): void {
    this.stick = this.enabled ? Math.max(-1, Math.min(1, v)) : 0;
  }

  private releaseAll(): void {
    this.left = this.right = this.jumpKey = this.jumpButton = false;
    this.stick = 0;
    this.jumpPulseUntil = 0;
    this.touch = null;
  }

  private gesture(): void {
    if (this.gestured) return;
    this.gestured = true;
    this.onFirstGesture();
  }

  private keydown(e: KeyboardEvent): void {
    this.gesture();
    switch (e.code) {
      case "KeyC":
        if (!e.repeat) this.onView();
        e.preventDefault();
        return;
      case "Escape":
      case "KeyP":
        if (!e.repeat) this.onPause();
        e.preventDefault();
        return;
    }
    if (!this.enabled) return;
    switch (e.code) {
      case "KeyA":
      case "ArrowLeft":
        this.left = true;
        if (!e.repeat) this.pushLane(-1);
        break;
      case "KeyD":
      case "ArrowRight":
        this.right = true;
        if (!e.repeat) this.pushLane(1);
        break;
      case "Space":
      case "KeyW":
      case "ArrowUp":
        this.jumpKey = true;
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  private keyup(e: KeyboardEvent): void {
    switch (e.code) {
      case "KeyA":
      case "ArrowLeft":
        this.left = false;
        break;
      case "KeyD":
      case "ArrowRight":
        this.right = false;
        break;
      case "Space":
      case "KeyW":
      case "ArrowUp":
        this.jumpKey = false;
        break;
    }
  }

  private pointerdown(e: PointerEvent): void {
    if (e.pointerType === "mouse" || this.touch) return;
    this.touch = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, jumped: false };
  }

  private pointermove(e: PointerEvent): void {
    const t = this.touch;
    if (!t || t.id !== e.pointerId || !this.enabled || this.mode !== "steer") return;
    // 摇杆之外的画面区域：上滑也能起跳。
    const dx = e.clientX - t.x0;
    const dy = e.clientY - t.y0;
    if (!t.jumped && -dy > SWIPE_UP_PX && -dy > Math.abs(dx)) {
      t.jumped = true;
      this.jumpPulseUntil = performance.now() + SWIPE_JUMP_MS;
    }
  }

  private pointerup(e: PointerEvent): void {
    const t = this.touch;
    if (!t || t.id !== e.pointerId) return;
    this.touch = null;
    if (this.mode !== "lanes") return;
    const dx = e.clientX - t.x0;
    const dy = e.clientY - t.y0;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
      this.pushLane(dx < 0 ? -1 : 1);
    } else if (Math.hypot(dx, dy) < TAP_PX && e.timeStamp - t.t0 < TAP_MS) {
      this.pushLane(e.clientX < window.innerWidth / 2 ? -1 : 1);
    }
  }
}
