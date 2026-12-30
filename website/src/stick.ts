/** 摇杆半径（像素）：拨到这么远就是满舵。 */
const RADIUS = 52;
/** 死区：中心附近这一圈不转向，避免手指轻微抖动带出横移。 */
const DEAD = 0.12;
/** 拨到半径的这个比例就算满舵，不必顶到边。 */
const FULL = 0.9;

/**
 * 浮动摇杆：在左侧区域任意位置按下，摇杆底座就出现在手指下面，
 * 左右拨动输出 -1..1 的转向量；松手回到左下角的默认位置。
 * 只管 DOM 和手势，输出通过 onChange 交给 Input。
 */
export class Stick {
  private pointer: number | null = null;
  private cx = 0;
  private cy = 0;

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
    // 底座跟到手指下面，但不要露出屏幕边缘。
    const half = this.base.offsetWidth / 2;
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
    const d = Math.hypot(dx, dy);
    if (d > RADIUS) {
      dx *= RADIUS / d;
      dy *= RADIUS / d;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const n = dx / RADIUS;
    const mag = Math.min(1, Math.max(0, (Math.abs(n) - DEAD) / (FULL - DEAD)));
    this.onChange(Math.sign(n) * mag);
  }
}
