import {
  BoxGeometry,
  Color,
  type Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  PlaneGeometry,
} from "three";
import { createTrackMaterial } from "./mats.ts";

const SEG_LEN = 40;
const SEGMENTS = 9;

const m = new Matrix4();

/**
 * 无限跑道：路面、护栏各是一个 InstancedMesh（共 2 次 draw call），
 * 实例按里程循环复用，相当于对象池。世界坐标始终在原点附近。
 * 两侧云朵和空中景物由 Scenery 统一管理。
 */
export class Track {
  private readonly road: InstancedMesh;
  private readonly rails: InstancedMesh;
  private readonly railMat: MeshBasicMaterial;
  readonly uniforms;
  readonly halfW: number;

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
    this.railMat = new MeshBasicMaterial({ color: new Color(1.4, 1.9, 3.2) });
    this.rails = new InstancedMesh(railGeo, this.railMat, SEGMENTS * 2);

    for (const mesh of [this.road, this.rails]) {
      mesh.frustumCulled = false;
      parent.add(mesh);
    }
    this.update(0);
  }

  setRailColor(rgb: readonly [number, number, number]): void {
    this.railMat.color.setRGB(rgb[0], rgb[1], rgb[2]);
  }

  dispose(): void {
    for (const mesh of [this.road, this.rails]) {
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
    }
    this.road.instanceMatrix.needsUpdate = true;
    this.rails.instanceMatrix.needsUpdate = true;
  }
}
