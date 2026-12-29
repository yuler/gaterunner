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
/** 拖动灵敏度：手指划过整个屏幕宽度 = 角色横移多少米。 */
const DRAG_METERS = 16;

export type InputMode = "steer" | "lanes";

/**
 * 键盘与触屏输入，每个 sim 步调用一次 sample() 取输入。
 *
 * - 连续模式（四年级）：A/D、←/→ 按住转向；手指按住左右拖动，角色跟着手指平移；
 *   空格 / W / ↑ 或上滑、跳跃按钮起跳（按住跳得更高）。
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
  /** 拖动开始时读取角色当前的横坐标。 */
  getX: () => number = () => 0;

  private readonly laneMoves: (-1 | 1)[] = [];
  private left = false;
  private right = false;
  private jumpKey = false;
  private jumpButton = false;
  private jumpPulseUntil = 0;
  private gestured = false;
  private touch: {
    id: number;
    x0: number;
    y0: number;
    t0: number;
    playerX0: number;
    targetX: number | null;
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
    const steer = (this.right ? 1 : 0) - (this.left ? 1 : 0);
    return {
      steer,
      targetX: this.touch?.targetX ?? null,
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

  private releaseAll(): void {
    this.left = this.right = this.jumpKey = this.jumpButton = false;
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
      case "KeyC":
        if (!e.repeat) this.onView();
        break;
      case "Escape":
      case "KeyP":
        if (!e.repeat) this.onPause();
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
    this.touch = {
      id: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      t0: e.timeStamp,
      playerX0: this.getX(),
      targetX: null,
      jumped: false,
    };
  }

  private pointermove(e: PointerEvent): void {
    const t = this.touch;
    if (!t || t.id !== e.pointerId || !this.enabled) return;
    const dx = e.clientX - t.x0;
    const dy = e.clientY - t.y0;
    if (this.mode === "steer") {
      // 相对拖动：手指移动多少，角色就从按下时的位置平移多少。
      if (Math.abs(dx) > 6 || t.targetX !== null) {
        t.targetX = t.playerX0 + (dx / window.innerWidth) * DRAG_METERS;
      }
      if (!t.jumped && -dy > SWIPE_UP_PX && -dy > Math.abs(dx)) {
        t.jumped = true;
        this.jumpPulseUntil = performance.now() + SWIPE_JUMP_MS;
        // 起跳后从当前位置重新开始计算拖动，避免上滑带出的横向偏移。
        t.x0 = e.clientX;
        t.y0 = e.clientY;
        t.playerX0 = this.getX();
      }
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
