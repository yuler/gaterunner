import {
  Color,
  DynamicDrawUsage,
  type Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  OctahedronGeometry,
  Quaternion,
  Vector3,
} from "three";

const MAX = 384;
const GRAVITY = -9;

const m = new Matrix4();
const q = new Quaternion();
const axis = new Vector3();
const pos = new Vector3();
const scl = new Vector3();
const col = new Color();

/**
 * 光幕碎片：一个 InstancedMesh，CPU 端用定长数组做粒子池。
 * 活跃粒子压紧在数组前部，mesh.count 只画活跃的那部分。
 */
export class Particles {
  private readonly mesh: InstancedMesh;
  private readonly p = new Float32Array(MAX * 3);
  private readonly v = new Float32Array(MAX * 3);
  private readonly life = new Float32Array(MAX);
  private readonly maxLife = new Float32Array(MAX);
  private readonly spin = new Float32Array(MAX);
  private readonly rgb = new Float32Array(MAX * 3);
  private active = 0;
  private cap = MAX;

  constructor(parent: Group) {
    const mat = new MeshBasicMaterial({ color: 0xffffff });
    this.mesh = new InstancedMesh(new OctahedronGeometry(0.09, 0), mat, MAX);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, col.setRGB(1, 1, 1));
    this.mesh.instanceColor?.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }

  /** 随档位调整上限。 */
  setCap(n: number): void {
    this.cap = Math.min(MAX, n);
    if (this.active > this.cap) this.active = this.cap;
  }

  burst(x: number, y: number, z: number, color: Color, n: number): void {
    for (let k = 0; k < n && this.active < this.cap; k++) {
      const i = this.active++;
      const a = Math.random() * Math.PI * 2;
      const r = 0.3 + Math.random() * 1.2;
      this.p[i * 3] = x + (Math.random() - 0.5) * 1.6;
      this.p[i * 3 + 1] = y + (Math.random() - 0.5) * 1.6;
      this.p[i * 3 + 2] = z;
      this.v[i * 3] = Math.cos(a) * r * 3;
      this.v[i * 3 + 1] = Math.sin(a) * r * 3 + 2;
      this.v[i * 3 + 2] = (Math.random() - 0.2) * 4;
      this.maxLife[i] = this.life[i] = 0.5 + Math.random() * 0.5;
      this.spin[i] = Math.random() * 10;
      // 亮度大于 1，交给 Bloom 出光晕。
      const b = 2 + Math.random() * 2;
      this.rgb[i * 3] = color.r * b;
      this.rgb[i * 3 + 1] = color.g * b;
      this.rgb[i * 3 + 2] = color.b * b;
    }
  }

  /** worldSpeed：世界朝相机滚动的速度，碎片跟着地面一起往后飘。 */
  update(dt: number, worldSpeed: number, time: number): void {
    let i = 0;
    while (i < this.active) {
      this.life[i] = (this.life[i] as number) - dt;
      if ((this.life[i] as number) <= 0) {
        this.swapRemove(i);
        continue;
      }
      const i3 = i * 3;
      this.v[i3 + 1] = (this.v[i3 + 1] as number) + GRAVITY * dt;
      this.p[i3] = (this.p[i3] as number) + (this.v[i3] as number) * dt;
      this.p[i3 + 1] = (this.p[i3 + 1] as number) + (this.v[i3 + 1] as number) * dt;
      this.p[i3 + 2] = (this.p[i3 + 2] as number) + ((this.v[i3 + 2] as number) + worldSpeed) * dt;

      const t = (this.life[i] as number) / (this.maxLife[i] as number);
      pos.set(this.p[i3] as number, this.p[i3 + 1] as number, this.p[i3 + 2] as number);
      axis.set(1, 1, 0).normalize();
      q.setFromAxisAngle(axis, time * 6 + (this.spin[i] as number));
      scl.setScalar(0.4 + t);
      m.compose(pos, q, scl);
      this.mesh.setMatrixAt(i, m);
      col.setRGB(
        (this.rgb[i3] as number) * t,
        (this.rgb[i3 + 1] as number) * t,
        (this.rgb[i3 + 2] as number) * t,
      );
      this.mesh.setColorAt(i, col);
      i++;
    }
    this.mesh.count = this.active;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  private swapRemove(i: number): void {
    const last = --this.active;
    if (i === last) return;
    const copy = (a: Float32Array, stride: number) => {
      for (let k = 0; k < stride; k++) a[i * stride + k] = a[last * stride + k] as number;
    };
    copy(this.p, 3);
    copy(this.v, 3);
    copy(this.rgb, 3);
    copy(this.life, 1);
    copy(this.maxLife, 1);
    copy(this.spin, 1);
  }
}
