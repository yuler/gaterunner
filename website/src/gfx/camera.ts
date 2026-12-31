import { PerspectiveCamera, Vector3 } from "three";

interface Pose {
  pos: Vector3;
  look: Vector3;
  fov: number;
  /** 相机跟随主角横移的比例。 */
  follow: number;
}

// 跑道放宽到 12 米后，鸟瞰再拉高拉远一点，左右两边都看得到。
const BIRD: Pose = {
  pos: new Vector3(0, 6.8, 8.6),
  look: new Vector3(0, 0.8, -12),
  fov: 58,
  follow: 0.6,
};
const FPV: Pose = {
  pos: new Vector3(0, 1.05, 0.05),
  look: new Vector3(0, 0.95, -12),
  fov: 76,
  follow: 1,
};

export type View = "bird" | "fpv";

/** 两种视角之间切换的时长（秒）。 */
const BLEND_TIME = 0.4;

const pos = new Vector3();
const look = new Vector3();

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * 单个 PerspectiveCamera + 两组视角预设，用 smoothstep 在两组参数间过渡。
 * FOV 拉宽和微震作为额外偏移叠加在当前姿态上。
 */
export class CameraRig {
  readonly camera = new PerspectiveCamera(BIRD.fov, 1, 0.1, 600);
  view: View = "bird";
  /** 0 = 鸟瞰，1 = 第一人称。 */
  private blend = 0;
  /** 0 = 正常跑酷，1 = 答题弹窗聚焦大门。 */
  private focus = 0;
  private focusTarget = 0;
  private shakeAmp = 0;
  private fovKick = 0;

  setFocus(on: boolean): void {
    this.focusTarget = on ? 1 : 0;
  }

  toggle(): View {
    this.view = this.view === "bird" ? "fpv" : "bird";
    return this.view;
  }

  /** 第一人称时主角模型挡视线，过渡过半就隐藏。 */
  get firstPerson(): boolean {
    return this.blend > 0.6;
  }

  shake(amount: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
  }

  kick(amount: number): void {
    this.fovKick = Math.max(this.fovKick, amount);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, time: number, playerX: number, playerY: number, speedFov: number): void {
    const target = this.view === "fpv" ? 1 : 0;
    const step = dt / BLEND_TIME;
    this.blend =
      target > this.blend
        ? Math.min(target, this.blend + step)
        : Math.max(target, this.blend - step);
    const e = smoothstep(this.blend);
    const fStep = dt / 0.35;
    this.focus =
      this.focusTarget > this.focus
        ? Math.min(this.focusTarget, this.focus + fStep)
        : Math.max(this.focusTarget, this.focus - fStep);
    const fe = smoothstep(this.focus);

    const follow = BIRD.follow + (FPV.follow - BIRD.follow) * e;
    pos.lerpVectors(BIRD.pos, FPV.pos, e);
    look.lerpVectors(BIRD.look, FPV.look, e);
    // 答题聚焦：镜头稍微拉近压低并看向大门中央，给弹窗留出干净的 3D 舞台背景。
    pos.z -= 2.2 * fe * (1 - e);
    pos.y -= 1.2 * fe * (1 - e);
    look.y += 1.4 * fe;
    pos.x += playerX * follow * (1 - 0.55 * fe);
    look.x += playerX * follow * 0.8 * (1 - 0.75 * fe);
    // 跳起来时：第一人称完全跟随，鸟瞰只跟一部分，保持地面在画面里。
    const lift = 0.35 + 0.65 * e;
    pos.y += playerY * lift;
    look.y += playerY * lift * 0.7;

    this.shakeAmp *= Math.exp(-dt * 9);
    this.fovKick *= Math.exp(-dt * 4);
    if (this.shakeAmp > 1e-3) {
      pos.x += Math.sin(time * 53.1) * this.shakeAmp;
      pos.y += Math.cos(time * 61.7) * this.shakeAmp * 0.6;
    }

    const cam = this.camera;
    cam.position.copy(pos);
    cam.lookAt(look);
    const fov = BIRD.fov + (FPV.fov - BIRD.fov) * e - 8 * fe + speedFov + this.fovKick;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }
}
