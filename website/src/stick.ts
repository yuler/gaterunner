/** 兜底摇杆半径（像素）：未完成布局时使用。 */
const FALLBACK_RADIUS = 52;
/** 摇杆行程占底座直径的比例（136px 底座约 52px，iPad 168px 底座约 64px）。 */
const RADIUS_RATIO = 0.38;
/** 死区：中心附近这一圈不转向，避免手指轻微抖动带出横移。 */
const DEAD = 0.12;
/** 拨到半径的这个比例就算满舵，不必顶到边。 */
const FULL = 0.9;

/**
 * 浮动摇杆（王者荣耀风格）：在左半屏大区域任意位置按下，摇杆底座吸附到手指下面并固定，
 * 左右拨动输出 -1..1 的转向量；松手回到左下角的默认位置。
 * 只管 DOM 和手势，输出通过 onChange 交给 Input。
 */
export class Stick {
  private pointer: number | null = null;
  private cx = 0;
  private cy = 0;
  private radius = FALLBACK_RADIUS;

  constructor(
    private readonly zone: HTMLElement,
    private readonly base: HTMLElement,
    private readonly knob: HTMLElement,
    private readonly onChange: (x: number) => void,
  ) {
    zone.addEventListener("pointerdown", (e) => this.down(e));
    zone.addEventListener("pointermove", (e) => this.move(e));
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      zone.addEventListener(ev, (e) => {
        if (e.pointerId === this.pointer) this.release();
      });
    }
  }

  /** 隐藏或重新开局时调用，回到默认位置并输出 0。 */
  release(): void {
    this.pointer = null;
    this.base.classList.remove("active");
    const s = this.base.style;
    s.left = s.top = s.bottom = "";
    this.knob.style.transform = "";
    this.onChange(0);
  }

  private down(e: PointerEvent): void {
    if (this.pointer !== null) return;
    e.preventDefault();
    this.pointer = e.pointerId;
    try {
      this.zone.setPointerCapture(e.pointerId);
    } catch {
      // 指针已经抬起时会抛错，忽略即可。
    }
    // 底座吸附到手指下面，并按当前底座尺寸自适应行程半径，不露出屏幕边缘。
    const width = this.base.offsetWidth;
    const half = width / 2;
    this.radius = width > 0 ? Math.max(40, width * RADIUS_RATIO) : FALLBACK_RADIUS;
    this.cx = Math.max(half + 8, Math.min(window.innerWidth - half - 8, e.clientX));
    this.cy = Math.max(half + 8, Math.min(window.innerHeight - half - 8, e.clientY));
    const s = this.base.style;
    s.left = `${this.cx - half}px`;
    s.top = `${this.cy - half}px`;
    s.bottom = "auto";
    this.base.classList.add("active");
    this.move(e);
  }

  private move(e: PointerEvent): void {
    if (e.pointerId !== this.pointer) return;
    let dx = e.clientX - this.cx;
    let dy = e.clientY - this.cy;
    const r = this.radius;
    const d = Math.hypot(dx, dy);
    if (d > r) {
      dx *= r / d;
      dy *= r / d;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const n = dx / r;
    const mag = Math.min(1, Math.max(0, (Math.abs(n) - DEAD) / (FULL - DEAD)));
    this.onChange(Math.sign(n) * mag);
  }
}

/**
 * 右下角跳跃大热区：视觉上按钮固定在右下角，按下周围大块隐形区域即可触发起跳，
 * 用独立 pointerId 追踪，避免与左手摇杆冲突。
 */
export class JumpPad {
  private pointer: number | null = null;

  constructor(
    private readonly zone: HTMLElement,
    private readonly button: HTMLElement,
    private readonly onChange: (down: boolean) => void,
  ) {
    zone.addEventListener("pointerdown", (e) => this.down(e));
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      zone.addEventListener(ev, (e) => {
        if (e.pointerId === this.pointer) this.release();
      });
    }
  }

  release(): void {
    this.pointer = null;
    this.button.classList.remove("active");
    this.onChange(false);
  }

  private down(e: PointerEvent): void {
    if (this.pointer !== null) return;
    e.preventDefault();
    this.pointer = e.pointerId;
    try {
      this.zone.setPointerCapture(e.pointerId);
    } catch {
      // 指针已经抬起时会抛错，忽略即可。
    }
    this.button.classList.add("active");
    this.onChange(true);
  }
}
