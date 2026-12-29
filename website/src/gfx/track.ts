import {
  BoxGeometry,
  Color,
  type Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from "three";
import { createTrackMaterial } from "./mats.ts";

const SEG_LEN = 40;
const SEGMENTS = 9;
/** 每段两侧各一团“云柱”，提供速度参照。 */
const PUFFS_PER_SIDE = 2;

const m = new Matrix4();
const q = new Quaternion();
const v = new Vector3();
const s = new Vector3();

/**
 * 无限跑道：路面、护栏、路边云团各是一个 InstancedMesh（共 3 次 draw call），
 * 实例按里程循环复用，相当于对象池。世界坐标始终在原点附近。
 */
export class Track {
  private readonly road: InstancedMesh;
  private readonly rails: InstancedMesh;
  private readonly puffs: InstancedMesh;
  readonly uniforms;
  private readonly halfW: number;

  constructor(
    private readonly parent: Group,
    lanes: number,
    laneW: number,
  ) {
    this.halfW = (lanes * laneW) / 2 + 0.3;
    const { mat, uniforms } = createTrackMaterial(lanes, laneW);
    this.uniforms = uniforms;

    const roadGeo = new PlaneGeometry(this.halfW * 2, SEG_LEN);
    roadGeo.rotateX(-Math.PI / 2);
    this.road = new InstancedMesh(roadGeo, mat, SEGMENTS);

    const railGeo = new BoxGeometry(0.12, 0.12, SEG_LEN);
    const railMat = new MeshBasicMaterial({ color: new Color(1.4, 1.9, 3.2) });
    this.rails = new InstancedMesh(railGeo, railMat, SEGMENTS * 2);

    const puffGeo = new IcosahedronGeometry(1, 2);
    const puffMat = new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      emissive: new Color(0.08, 0.07, 0.12),
    });
    this.puffs = new InstancedMesh(puffGeo, puffMat, SEGMENTS * PUFFS_PER_SIDE * 2);

    for (const mesh of [this.road, this.rails, this.puffs]) {
      mesh.frustumCulled = false;
      parent.add(mesh);
    }
    this.update(0);
  }

  dispose(): void {
    for (const mesh of [this.road, this.rails, this.puffs]) {
      this.parent.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial | MeshBasicMaterial).dispose();
      mesh.dispose();
    }
  }

  /** distance：插值后的里程。 */
  update(distance: number): void {
    const base = Math.floor(distance / SEG_LEN) - 1;
    for (let i = 0; i < SEGMENTS; i++) {
      const seg = base + i;
      // 段中心的里程 → 世界 z（前方为负）。
      const z = -(seg * SEG_LEN + SEG_LEN / 2 - distance);

      m.makeTranslation(0, 0, z);
      this.road.setMatrixAt(i, m);

      m.makeTranslation(-this.halfW, 0.06, z);
      this.rails.setMatrixAt(i * 2, m);
      m.makeTranslation(this.halfW, 0.06, z);
      this.rails.setMatrixAt(i * 2 + 1, m);

      for (let k = 0; k < PUFFS_PER_SIDE * 2; k++) {
        const side = k % 2 === 0 ? -1 : 1;
        const h = hash(seg * 7 + k);
        const size = 1.2 + h * 1.6;
        v.set(
          side * (this.halfW + 2.2 + h * 3.5),
          -0.6 + h * 0.8,
          z + (Math.floor(k / 2) - 0.5) * (SEG_LEN / PUFFS_PER_SIDE) + h * 6,
        );
        s.set(size * 1.4, size, size);
        m.compose(v, q, s);
        this.puffs.setMatrixAt(i * PUFFS_PER_SIDE * 2 + k, m);
      }
    }
    this.road.instanceMatrix.needsUpdate = true;
    this.rails.instanceMatrix.needsUpdate = true;
    this.puffs.instanceMatrix.needsUpdate = true;
  }
}

/** 段号 → [0,1) 的稳定伪随机，让同一段的云团位置每次都一样。 */
function hash(n: number): number {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}
