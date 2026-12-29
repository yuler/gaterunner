import { PerspectiveCamera, Vector3 } from "three";

interface Pose {
  pos: Vector3;
  look: Vector3;
  fov: number;
  /** 相机跟随主角横移的比例。 */
  follow: number;
}

const BIRD: Pose = {
  pos: new Vector3(0, 6.2, 7.6),
  look: new Vector3(0, 0.6, -10),
  fov: 55,
  follow: 0.55,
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
  private shakeAmp = 0;
  private fovKick = 0;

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

  update(dt: number, time: number, playerX: number, speedFov: number): void {
    const target = this.view === "fpv" ? 1 : 0;
    const step = dt / BLEND_TIME;
    this.blend =
      target > this.blend
        ? Math.min(target, this.blend + step)
        : Math.max(target, this.blend - step);
    const e = smoothstep(this.blend);

    const follow = BIRD.follow + (FPV.follow - BIRD.follow) * e;
    pos.lerpVectors(BIRD.pos, FPV.pos, e);
    look.lerpVectors(BIRD.look, FPV.look, e);
    pos.x += playerX * follow;
    look.x += playerX * follow * 0.8;

    this.shakeAmp *= Math.exp(-dt * 9);
    this.fovKick *= Math.exp(-dt * 4);
    if (this.shakeAmp > 1e-3) {
      pos.x += Math.sin(time * 53.1) * this.shakeAmp;
      pos.y += Math.cos(time * 61.7) * this.shakeAmp * 0.6;
    }

    const cam = this.camera;
    cam.position.copy(pos);
    cam.lookAt(look);
    const fov = BIRD.fov + (FPV.fov - BIRD.fov) * e + speedFov + this.fovKick;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }
}
