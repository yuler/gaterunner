import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  Float32BufferAttribute,
  type Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { TierName } from "../perf/tiers.ts";

/** 近景蓬松云的分段长度和可见段数。 */
const CLOUD_SEG = 40;
const CLOUD_SEGS = 9;
const MAX_CLOUDS_PER_SIDE = 4;

/** 浮空云岛的分段长度和可见段数。 */
const ISLAND_SEG = 65;
const ISLAND_SEGS = 6;

/** 马卡龙热气球的分段长度和可见段数。 */
const BALLOON_SEG = 52;
const BALLOON_SEGS = 7;

/** 远景彩虹弧的分段长度和可见段数（后段 75%–100% 出现）。 */
const RAINBOW_SEG = 110;
const RAINBOW_SEGS = 4;

/** 空中动态小飞机（折纸飞机 + 螺旋桨小飞机）池上限。 */
const PAPER_PLANES = 4;
const PROP_PLANES = 4;
const TRAIL_PER_PLANE = 7;

/** 拍翅小鸟群：常驻 4 群 + 冲刺/高连击伴飞 2 群，每群最多 4 只。 */
const BASE_FLOCKS = 4;
const ESCORT_FLOCKS = 2;
const BIRDS_PER_FLOCK = 4;
const MAX_BIRDS = (BASE_FLOCKS + ESCORT_FLOCKS) * BIRDS_PER_FLOCK;

/** 马卡龙低饱和色板（压低亮度避免抢星星和光门的 Bloom 高光）。 */
const BALLOON_PALETTE = [
  new Color(0xf6c1cc), // 浅粉
  new Color(0xf7df9c), // 奶油黄
  new Color(0xa7dec9), // 薄荷绿
  new Color(0xc7bef2), // 淡薰衣草
  new Color(0xa8d4f0), // 浅天蓝
];
const PLANE_PALETTE = [
  new Color(0xf4b6b0), // 柔和珊瑚
  new Color(0x9ecdf0), // 淡蓝
  new Color(0xf3dc9b), // 柔和鹅黄
  new Color(0xb5dfc6), // 薄荷
];
const PAPER_PALETTE = [
  new Color(0xfff8f2),
  new Color(0xfce7ee),
  new Color(0xe7f4fc),
  new Color(0xfdf5dc),
];
const BIRD_PALETTE = [
  new Color(0xfaf4f7),
  new Color(0xffe3cc),
  new Color(0xd8ecfa),
  new Color(0xfce2ec),
];

const m = new Matrix4();
const q = new Quaternion();
const q2 = new Quaternion();
const eul = new Euler();
const pos = new Vector3();
const sc = new Vector3();
const up = new Vector3(0, 1, 0);
const zAxis = new Vector3(0, 0, 1);
const tmpV = new Vector3();
const tmpCol = new Color();

export interface SceneryState {
  dt: number;
  distance: number;
  /** 0..1 的赛道进度比例；菜单待机为 0。 */
  progress: number;
  speed: number;
  boosting: boolean;
  combo: number;
  quizFocus: boolean;
}

/** 给 BufferGeometry 填统一顶点色，方便 mergeGeometries 合批。 */
function paint(geo: BufferGeometry, hex: number): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const posAttr = g.getAttribute("position");
  const count = posAttr.count;
  tmpCol.setHex(hex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  return g;
}

/** 规范化并合并多个带顶点色的几何体。 */
function mergePainted(parts: BufferGeometry[]): BufferGeometry {
  for (const p of parts) {
    if (!p.attributes.normal) p.computeVertexNormals();
    if (p.attributes.uv) p.deleteAttribute("uv");
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/** 蓬松多球云团（5 球错落拼接，扁平饱满）。 */
function cloudGeometry(): BufferGeometry {
  const specs: [number, number, number, number, number, number][] = [
    [1.0, 0, 0.12, 0, 1.35, 0.82],
    [0.78, -0.95, -0.05, 0.15, 1.15, 0.78],
    [0.82, 0.92, -0.02, -0.1, 1.18, 0.8],
    [0.68, -0.35, 0.35, -0.35, 1.05, 0.75],
    [0.65, 0.42, 0.32, 0.38, 1.05, 0.75],
  ];
  const parts = specs.map(([r, x, y, z, sx, sy]) => {
    const g = new IcosahedronGeometry(r, 1);
    g.scale(sx, sy, 1.05);
    g.translate(x, y, z);
    return g;
  });
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/** 浮空云岛：蓬松云底 + 马卡龙草坪顶 + 2 棵低多边形小树 + 小风车塔身。 */
function islandGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  // 云底
  const cloudParts: [number, number, number, number, number][] = [
    [2.5, 0, -1.0, 0, 0.72],
    [1.9, -1.8, -1.2, 0.5, 0.68],
    [2.0, 1.7, -1.1, -0.4, 0.68],
    [1.6, 0.2, -1.7, 0.3, 0.65],
    [1.5, -0.6, -1.4, -1.2, 0.65],
  ];
  for (const [r, x, y, z, sy] of cloudParts) {
    const g = new IcosahedronGeometry(r, 1);
    g.scale(1.15, sy, 1.05);
    g.translate(x, y, z);
    parts.push(paint(g, 0xfaf3f7));
  }
  // 顶部柔绿草地
  const cap = new CylinderGeometry(2.55, 2.85, 0.55, 9);
  cap.translate(0, 0.15, 0);
  parts.push(paint(cap, 0xa8d8b9));

  // 小树 1
  const trunk1 = new CylinderGeometry(0.14, 0.2, 0.9, 6);
  trunk1.translate(-1.35, 0.8, 0.45);
  parts.push(paint(trunk1, 0xc49c7c));
  const crown1 = new ConeGeometry(0.75, 1.75, 7);
  crown1.translate(-1.35, 1.95, 0.45);
  parts.push(paint(crown1, 0x8cc7a3));

  // 小树 2（矮胖）
  const trunk2 = new CylinderGeometry(0.11, 0.16, 0.65, 6);
  trunk2.translate(-0.55, 0.68, -1.05);
  parts.push(paint(trunk2, 0xc49c7c));
  const crown2 = new IcosahedronGeometry(0.62, 1);
  crown2.translate(-0.55, 1.38, -1.05);
  parts.push(paint(crown2, 0x9ed3aa));

  // 小风车塔身（风车叶片独立实例化以旋转，枢纽位于 (1.05, 2.45, 0.6)）
  const tower = new CylinderGeometry(0.32, 0.58, 2.3, 7);
  tower.translate(1.05, 1.5, 0.0);
  parts.push(paint(tower, 0xf8e7d8));
  const roof = new ConeGeometry(0.46, 0.65, 7);
  roof.translate(1.05, 2.9, 0.0);
  parts.push(paint(roof, 0xe8a8a8));

  return mergePainted(parts);
}

/** 4 叶风车叶片（绕自身 Z 轴旋转）。 */
function windmillBladesGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const blade = new BoxGeometry(0.24, 1.25, 0.05);
    blade.translate(0, 0.72, 0);
    blade.rotateZ((i * Math.PI) / 2);
    parts.push(blade);
  }
  const hub = new CylinderGeometry(0.12, 0.12, 0.14, 6);
  hub.rotateX(Math.PI / 2);
  parts.push(hub);
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/** 热气球气囊（水滴状低多边形球体）。 */
function balloonEnvelopeGeometry(): BufferGeometry {
  const g = new SphereGeometry(1.0, 10, 8);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    // 下半部收窄形成经典热气球轮廓
    const taper = y < 0 ? 1 + y * 0.48 : 1 + (1 - y) * 0.06;
    p.setXYZ(i, x * taper, y * 1.22, z * taper);
  }
  g.computeVertexNormals();
  return g;
}

/** 热气球吊篮 + 细绳。 */
function balloonBasketGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const basket = new BoxGeometry(0.48, 0.36, 0.48);
  basket.translate(0, -1.78, 0);
  parts.push(basket);
  const ropes: [number, number][] = [
    [-0.18, -0.18],
    [0.18, -0.18],
    [-0.18, 0.18],
    [0.18, 0.18],
  ];
  for (const [rx, rz] of ropes) {
    const rope = new CylinderGeometry(0.018, 0.018, 0.56, 4);
    rope.translate(rx, -1.35, rz);
    parts.push(rope);
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/** 折纸飞机（机头朝 +Z，翼展沿 X）。 */
function paperPlaneGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  // 左右主翼 + 中央折痕龙骨
  const verts = new Float32Array([
    // 左翼
    0, 0.05, 1.35, -1.05, 0.18, -0.85, -0.14, 0.02, -0.75,
    // 右翼
    0, 0.05, 1.35, 0.14, 0.02, -0.75, 1.05, 0.18, -0.85,
    // 左龙骨
    0, 0.05, 1.35, -0.14, 0.02, -0.75, 0, -0.34, -0.68,
    // 右龙骨
    0, 0.05, 1.35, 0, -0.34, -0.68, 0.14, 0.02, -0.75,
  ]);
  g.setAttribute("position", new Float32BufferAttribute(verts, 3));
  g.computeVertexNormals();
  return g;
}

/** 胖嘟嘟螺旋桨小飞机（机头朝 +Z，螺旋桨单独旋转）。 */
function propPlaneGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  // 机身（略胖的纺锤体）
  const body = new SphereGeometry(0.55, 9, 7);
  body.scale(0.85, 0.82, 2.25);
  parts.push(paint(body, 0xffffff));
  // 驾驶舱盖
  const canopy = new SphereGeometry(0.38, 8, 6);
  canopy.scale(0.82, 0.72, 1.25);
  canopy.translate(0, 0.36, 0.15);
  parts.push(paint(canopy, 0xd8eefc));
  // 主机翼
  const wing = new BoxGeometry(3.1, 0.12, 0.72);
  wing.translate(0, 0.04, 0.18);
  parts.push(paint(wing, 0xffffff));
  // 水平尾翼
  const hTail = new BoxGeometry(1.15, 0.09, 0.42);
  hTail.translate(0, 0.12, -1.05);
  parts.push(paint(hTail, 0xffffff));
  // 垂直尾翼
  const vTail = new BoxGeometry(0.1, 0.62, 0.45);
  vTail.translate(0, 0.42, -1.05);
  parts.push(paint(vTail, 0xffffff));
  // 机鼻整流罩
  const nose = new ConeGeometry(0.24, 0.32, 7);
  nose.rotateX(Math.PI / 2);
  nose.translate(0, 0, 1.3);
  parts.push(paint(nose, 0xf7e6b7));
  return mergePainted(parts);
}

/** 小飞机旋转螺旋桨。 */
function propellerGeometry(): BufferGeometry {
  const b1 = new BoxGeometry(0.95, 0.11, 0.04);
  const b2 = new BoxGeometry(0.11, 0.95, 0.04);
  const merged = mergeGeometries([b1, b2], false);
  b1.dispose();
  b2.dispose();
  return merged;
}

/** 小鸟身体（机头朝 +Z）。 */
function birdBodyGeometry(): BufferGeometry {
  const body = new SphereGeometry(0.18, 7, 5);
  body.scale(0.8, 0.75, 1.65);
  const tail = new ConeGeometry(0.12, 0.32, 4);
  tail.rotateX(-Math.PI / 2);
  tail.translate(0, 0.02, -0.35);
  const merged = mergeGeometries([body, tail], false);
  body.dispose();
  tail.dispose();
  return merged;
}

/** 单侧鸟翼（枢轴在原点，绕 Z 轴拍打）。 */
function birdWingGeometry(side: -1 | 1): BufferGeometry {
  const g = new BufferGeometry();
  const s = side;
  const verts =
    s < 0
      ? new Float32Array([
          0, 0, 0.16, -0.58, 0.06, -0.02, 0, 0, -0.14, -0.58, 0.06, -0.02, -0.95, -0.04, -0.22,
          -0.22, 0.02, -0.14,
        ])
      : new Float32Array([
          0, 0, 0.16, 0, 0, -0.14, 0.58, 0.06, -0.02, 0.58, 0.06, -0.02, 0.22, 0.02, -0.14, 0.95,
          -0.04, -0.22,
        ]);
  g.setAttribute("position", new Float32BufferAttribute(verts, 3));
  g.computeVertexNormals();
  return g;
}

const RAINBOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

const RAINBOW_FRAG = /* glsl */ `
uniform float uOpacity;
varying vec2 vUv;
void main() {
  // 低饱和马卡龙彩虹：亮度刻意压在 0.85 以下，不触发刺眼 Bloom。
  vec3 c = 0.52 + 0.32 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + vUv.y * 0.85));
  float ends = smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
  float edge = smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.8, vUv.y);
  gl_FragColor = vec4(c * 0.9, uOpacity * ends * edge);
}
`;

/** 确定性伪随机 [0, 1)。 */
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * 跑道两侧及空中景物系统：
 * - 近景：蓬松多球云团（护栏外 >= 2.5m，低位不遮挡鸟瞰与第一人称视角）
 * - 中远景：浮空云岛（带小树与旋转风车）、马卡龙热气球、后段远景彩虹弧
 * - 动态空中：折纸飞机 & 胖嘟嘟螺旋桨小飞机（带淡白尾迹）、拍翅小鸟群（冲刺/高连击伴飞）
 * 100% 程序化几何体 + InstancedMesh 合批，按进度分三段空域、按画质档位自动裁剪。
 */
export class Scenery {
  private readonly clouds: InstancedMesh;
  private readonly islands: InstancedMesh;
  private readonly millBlades: InstancedMesh;
  private readonly balloonEnvelopes: InstancedMesh;
  private readonly balloonBaskets: InstancedMesh;
  private readonly paperPlanes: InstancedMesh;
  private readonly propPlanes: InstancedMesh;
  private readonly propellers: InstancedMesh;
  private readonly trails: InstancedMesh;
  private readonly birdBodies: InstancedMesh;
  private readonly birdWingsL: InstancedMesh;
  private readonly birdWingsR: InstancedMesh;
  private readonly rainbows: InstancedMesh<TorusGeometry, ShaderMaterial>;
  private readonly allMeshes: InstancedMesh[];

  private tier: TierName;
  private animTime = 0;
  private timeScale = 1;
  private escortMix = 0;
  private readonly halfW: number;

  constructor(
    private readonly parent: Group,
    halfW: number,
    tier: TierName,
  ) {
    this.halfW = halfW;
    this.tier = tier;

    const add = <T extends InstancedMesh>(mesh: T): T => {
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      parent.add(mesh);
      return mesh;
    };

    // 1. 蓬松云团
    this.clouds = add(
      new InstancedMesh(
        cloudGeometry(),
        new MeshStandardMaterial({
          color: 0xfff8fc,
          roughness: 0.92,
          emissive: new Color(0.06, 0.05, 0.09),
        }),
        CLOUD_SEGS * MAX_CLOUDS_PER_SIDE * 2,
      ),
    );

    // 2. 浮空云岛 + 旋转风车叶
    this.islands = add(
      new InstancedMesh(
        islandGeometry(),
        new MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.88,
          emissive: new Color(0.04, 0.04, 0.06),
        }),
        ISLAND_SEGS * 2,
      ),
    );
    this.millBlades = add(
      new InstancedMesh(
        windmillBladesGeometry(),
        new MeshStandardMaterial({
          color: 0xfff4e8,
          roughness: 0.78,
          emissive: new Color(0.04, 0.04, 0.05),
        }),
        ISLAND_SEGS * 2,
      ),
    );

    // 3. 马卡龙热气球
    this.balloonEnvelopes = add(
      new InstancedMesh(
        balloonEnvelopeGeometry(),
        new MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.72,
          emissive: new Color(0.05, 0.05, 0.06),
        }),
        BALLOON_SEGS * 2,
      ),
    );
    this.balloonBaskets = add(
      new InstancedMesh(
        balloonBasketGeometry(),
        new MeshStandardMaterial({
          color: 0xc29b76,
          roughness: 0.9,
        }),
        BALLOON_SEGS * 2,
      ),
    );

    // 4. 折纸飞机 & 螺旋桨小飞机 + 尾迹
    this.paperPlanes = add(
      new InstancedMesh(
        paperPlaneGeometry(),
        new MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.65,
          side: DoubleSide,
          emissive: new Color(0.05, 0.05, 0.07),
        }),
        PAPER_PLANES,
      ),
    );
    this.propPlanes = add(
      new InstancedMesh(
        propPlaneGeometry(),
        new MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.55,
          emissive: new Color(0.04, 0.04, 0.06),
        }),
        PROP_PLANES,
      ),
    );
    this.propellers = add(
      new InstancedMesh(
        propellerGeometry(),
        new MeshStandardMaterial({
          color: 0x6c6578,
          roughness: 0.5,
        }),
        PROP_PLANES,
      ),
    );
    this.trails = add(
      new InstancedMesh(
        new IcosahedronGeometry(0.26, 0),
        new MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        }),
        (PAPER_PLANES + PROP_PLANES) * TRAIL_PER_PLANE,
      ),
    );

    // 5. 拍翅小鸟群
    const birdMat = new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.7,
      side: DoubleSide,
      emissive: new Color(0.05, 0.05, 0.07),
    });
    this.birdBodies = add(new InstancedMesh(birdBodyGeometry(), birdMat, MAX_BIRDS));
    this.birdWingsL = add(new InstancedMesh(birdWingGeometry(-1), birdMat, MAX_BIRDS));
    this.birdWingsR = add(new InstancedMesh(birdWingGeometry(1), birdMat, MAX_BIRDS));

    // 6. 后段远景大彩虹弧
    const rainbowMat = new ShaderMaterial({
      vertexShader: RAINBOW_VERT,
      fragmentShader: RAINBOW_FRAG,
      uniforms: { uOpacity: { value: 0.32 } },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });
    this.rainbows = add(
      new InstancedMesh(new TorusGeometry(24, 1.45, 6, 28, Math.PI), rainbowMat, RAINBOW_SEGS * 2),
    );

    this.allMeshes = [
      this.clouds,
      this.islands,
      this.millBlades,
      this.balloonEnvelopes,
      this.balloonBaskets,
      this.paperPlanes,
      this.propPlanes,
      this.propellers,
      this.trails,
      this.birdBodies,
      this.birdWingsL,
      this.birdWingsR,
      this.rainbows,
    ];
  }

  setTier(tier: TierName): void {
    this.tier = tier;
  }

  dispose(): void {
    const mats = new Set<unknown>();
    for (const mesh of this.allMeshes) {
      this.parent.remove(mesh);
      mesh.geometry.dispose();
      if (!mats.has(mesh.material)) {
        mats.add(mesh.material);
        (mesh.material as MeshStandardMaterial | MeshBasicMaterial | ShaderMaterial).dispose();
      }
      mesh.dispose();
    }
  }

  /** 预热：让所有景物和着色器都至少画一个实例，避免跑酷途中编译卡顿。 */
  prewarm(): void {
    this.update({
      dt: 0.016,
      distance: 100,
      progress: 0.85,
      speed: 12,
      boosting: true,
      combo: 20,
      quizFocus: false,
    });
  }

  update(s: SceneryState): void {
    // 答题聚焦时周边慢动作悬停（15%），冲刺/高连击时略微提速。
    const energetic = s.boosting || s.combo >= 15;
    const targetScale = s.quizFocus ? 0.15 : energetic ? 1.42 : 1.0;
    this.timeScale += (targetScale - this.timeScale) * Math.min(1, s.dt * 6);
    this.animTime += s.dt * this.timeScale;

    const targetEscort = energetic && !s.quizFocus ? 1 : 0;
    this.escortMix += (targetEscort - this.escortMix) * Math.min(1, s.dt * 3.5);

    const t = this.animTime;
    const dist = s.distance;
    const prog = Math.max(0, Math.min(1, s.progress));

    // 三段空域权重：0–35% 云岛晨风，35–75% 天空嘉年华，75–100% 彩虹冲刺
    const z2 = smoothstep(0.28, 0.42, prog);
    const z3 = smoothstep(0.7, 0.82, prog);

    this.updateClouds(dist, t);
    this.updateIslands(dist, t, z2);
    this.updateBalloons(dist, t, z2, z3);

    if (this.tier === "lite") {
      this.paperPlanes.count = 0;
      this.propPlanes.count = 0;
      this.propellers.count = 0;
      this.trails.count = 0;
      this.birdBodies.count = 0;
      this.birdWingsL.count = 0;
      this.birdWingsR.count = 0;
      this.rainbows.count = 0;
      return;
    }

    this.updatePlanes(t, z2, energetic);
    this.updateBirds(t, z3, energetic);
    this.updateRainbows(dist, z3);
  }

  private updateClouds(dist: number, t: number): void {
    const perSide = this.tier === "high" ? 4 : this.tier === "mid" ? 3 : 2;
    const base = Math.floor(dist / CLOUD_SEG) - 1;
    let n = 0;
    for (let i = 0; i < CLOUD_SEGS; i++) {
      const seg = base + i;
      const segZ = -(seg * CLOUD_SEG + CLOUD_SEG / 2 - dist);
      for (let k = 0; k < perSide * 2; k++) {
        const side = k % 2 === 0 ? -1 : 1;
        const slot = Math.floor(k / 2);
        const h1 = hash(seg * 17 + k * 3 + 1);
        const h2 = hash(seg * 29 + k * 5 + 7);
        const h3 = hash(seg * 41 + k * 11 + 13);
        const size = 1.05 + h1 * 1.35;
        // 保证云团内缘距离护栏至少 2.5m，低位摆放兼顾鸟瞰和第一人称。
        const x = side * (this.halfW + 3.2 + size * 1.2 + h2 * 7.5);
        const bob = Math.sin(t * 0.65 + h3 * 6.28) * 0.25;
        const y = -1.6 + h3 * 1.8 + bob;
        const z = segZ + (slot / perSide - 0.5) * CLOUD_SEG + (h2 - 0.5) * 6;
        pos.set(x, y, z);
        q.setFromAxisAngle(up, (h1 - 0.5) * 0.8);
        sc.set(size * 1.15, size * 0.9, size);
        m.compose(pos, q, sc);
        this.clouds.setMatrixAt(n++, m);
      }
    }
    this.clouds.count = n;
    this.clouds.instanceMatrix.needsUpdate = true;
  }

  private updateIslands(dist: number, t: number, z2: number): void {
    const base = Math.floor(dist / ISLAND_SEG) - 1;
    // 前段密集，中后段略稀疏；lite/mid 按概率裁剪。
    const chance =
      this.tier === "lite" ? 0.35 : this.tier === "mid" ? 0.62 - z2 * 0.15 : 0.88 - z2 * 0.2;
    let n = 0;
    for (let i = 0; i < ISLAND_SEGS; i++) {
      const seg = base + i;
      const segZ = -(seg * ISLAND_SEG + ISLAND_SEG / 2 - dist);
      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const side = sideIdx === 0 ? -1 : 1;
        const h1 = hash(seg * 23 + sideIdx * 13 + 3);
        if (h1 > chance) continue;
        const h2 = hash(seg * 37 + sideIdx * 19 + 11);
        const h3 = hash(seg * 53 + sideIdx * 7 + 29);
        const scale = 1.15 + h2 * 1.05;
        const x = side * (this.halfW + 15 + h2 * 24);
        const bob = Math.sin(t * 0.55 + h3 * 6.28) * 0.55;
        const y = -1.5 + h3 * 8.5 + bob;
        const z = segZ + (h1 - 0.5) * 28;
        const yaw = side > 0 ? -0.55 + (h2 - 0.5) * 0.6 : 0.55 + (h2 - 0.5) * 0.6;

        pos.set(x, y, z);
        q.setFromAxisAngle(up, yaw);
        sc.setScalar(scale);
        m.compose(pos, q, sc);
        this.islands.setMatrixAt(n, m);

        // 风车叶片挂在岛上风车塔正前方 (1.05, 2.38, 0.48) 局部坐标处并持续旋转。
        tmpV.set(1.05, 2.38, 0.48).multiplyScalar(scale).applyQuaternion(q);
        pos.set(x + tmpV.x, y + tmpV.y, z + tmpV.z);
        q2.setFromAxisAngle(zAxis, t * (1.2 + h3 * 0.8) + h1 * 6.28);
        q2.premultiply(q);
        m.compose(pos, q2, sc);
        this.millBlades.setMatrixAt(n, m);
        n++;
      }
    }
    this.islands.count = n;
    this.millBlades.count = n;
    this.islands.instanceMatrix.needsUpdate = true;
    this.millBlades.instanceMatrix.needsUpdate = true;
  }

  private updateBalloons(dist: number, t: number, z2: number, z3: number): void {
    const base = Math.floor(dist / BALLOON_SEG) - 1;
    // 前段偶发，中后段（天空嘉年华 & 彩虹冲刺）明显增多。
    const baseChance = 0.25 + z2 * 0.45 + z3 * 0.2;
    const tierMul = this.tier === "high" ? 1 : this.tier === "mid" ? 0.72 : 0.35;
    const chance = Math.min(0.95, baseChance * tierMul);
    let n = 0;
    for (let i = 0; i < BALLOON_SEGS; i++) {
      const seg = base + i;
      const segZ = -(seg * BALLOON_SEG + BALLOON_SEG / 2 - dist);
      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const side = sideIdx === 0 ? -1 : 1;
        const h1 = hash(seg * 31 + sideIdx * 17 + 5);
        if (h1 > chance) continue;
        const h2 = hash(seg * 43 + sideIdx * 23 + 19);
        const h3 = hash(seg * 59 + sideIdx * 29 + 37);
        const scale = 1.45 + h2 * 1.15;
        const x = side * (this.halfW + 13 + h2 * 26);
        const bob = Math.sin(t * 0.85 + h3 * 6.28) * 1.35;
        const y = 5.5 + h3 * 13 + bob;
        const z = segZ + (h1 - 0.5) * 26;
        const sway = Math.sin(t * 0.6 + h2 * 6.28) * 0.08;

        pos.set(x, y, z);
        eul.set(0, h1 * 6.28, sway);
        q.setFromEuler(eul);
        sc.setScalar(scale);
        m.compose(pos, q, sc);
        this.balloonEnvelopes.setMatrixAt(n, m);
        this.balloonBaskets.setMatrixAt(n, m);
        const col = BALLOON_PALETTE[Math.floor(h3 * BALLOON_PALETTE.length)] as Color;
        this.balloonEnvelopes.setColorAt(n, col);
        n++;
      }
    }
    this.balloonEnvelopes.count = n;
    this.balloonBaskets.count = n;
    this.balloonEnvelopes.instanceMatrix.needsUpdate = true;
    this.balloonBaskets.instanceMatrix.needsUpdate = true;
    if (this.balloonEnvelopes.instanceColor) this.balloonEnvelopes.instanceColor.needsUpdate = true;
  }

  private updatePlanes(t: number, z2: number, energetic: boolean): void {
    // 前段先放 1 架折纸 + 1 架螺旋桨，进入中后段全部放开。
    const activePaper =
      this.tier === "mid" ? Math.max(1, Math.round(1 + z2 * 2)) : Math.round(1 + z2 * 3);
    const activeProp =
      this.tier === "mid" ? Math.max(1, Math.round(1 + z2 * 2)) : Math.round(1 + z2 * 3);
    const trailCount = this.tier === "mid" ? 3 : TRAIL_PER_PLANE;
    const trailStretch = energetic ? 1.55 : 1.0;

    let tn = 0;
    const placePlane = (
      idx: number,
      isProp: boolean,
      mesh: InstancedMesh,
      slot: number,
      palette: Color[],
    ) => {
      const seed = idx * 17 + (isProp ? 101 : 37);
      const h1 = hash(seed);
      const h2 = hash(seed + 1);
      const h3 = hash(seed + 2);
      // 每隔 3 架有 1 架在高空斜掠过跑道上方（y=15..20，绝不挡视线和门面），其余在两侧巡航。
      const crossSky = idx % 3 === 2;
      const side = idx % 2 === 0 ? -1 : 1;
      const period = 14 + h1 * 8;
      const phase = ((t + h2 * period) % period) / period; // 0..1

      let x: number;
      let y: number;
      let z: number;
      let vx: number;
      let vy: number;
      let vz: number;

      if (crossSky) {
        x = side * (-42 + phase * 84);
        y = 15.5 + h3 * 5 + Math.sin(phase * Math.PI) * 2.2;
        z = -55 - h1 * 70 + (phase - 0.5) * 30;
        vx = side * (84 / period);
        vy = (Math.cos(phase * Math.PI) * Math.PI * 2.2) / period;
        vz = 30 / period;
      } else {
        // 两侧巡航：从远处飞向相机方向或略斜向前方
        const dir = h3 > 0.4 ? 1 : -1;
        x = side * (this.halfW + 13 + h2 * 18) + Math.sin(phase * Math.PI * 2 + h1 * 6) * 2.4;
        y = 7.5 + h3 * 9.5 + Math.sin(phase * Math.PI * 2) * 1.1;
        z = dir > 0 ? -190 + phase * 220 : 25 - phase * 215;
        vx = (Math.cos(phase * Math.PI * 2 + h1 * 6) * Math.PI * 2 * 2.4) / period;
        vy = (Math.cos(phase * Math.PI * 2) * Math.PI * 2 * 1.1) / period;
        vz = (dir * 220) / period;
      }

      const yaw = Math.atan2(vx, vz);
      const horiz = Math.hypot(vx, vz) || 1;
      const pitch = -Math.atan2(vy, horiz);
      const bank = Math.max(-0.45, Math.min(0.45, -vx * 0.04));
      eul.set(pitch, yaw, bank, "YXZ");
      q.setFromEuler(eul);

      const scale = isProp ? 1.1 + h1 * 0.35 : 1.05 + h1 * 0.4;
      pos.set(x, y, z);
      sc.setScalar(scale);
      m.compose(pos, q, sc);
      mesh.setMatrixAt(slot, m);
      mesh.setColorAt(slot, palette[idx % palette.length] as Color);

      if (isProp) {
        tmpV.set(0, 0, 1.48 * scale).applyQuaternion(q);
        pos.set(x + tmpV.x, y + tmpV.y, z + tmpV.z);
        q2.setFromAxisAngle(zAxis, t * 28 + idx);
        q2.premultiply(q);
        m.compose(pos, q2, sc);
        this.propellers.setMatrixAt(slot, m);
      }

      // 淡白尾迹点沿飞行反方向渐隐缩小
      const invLen = 1 / (Math.hypot(vx, vy, vz) || 1);
      const dx = vx * invLen;
      const dy = vy * invLen;
      const dz = vz * invLen;
      for (let k = 1; k <= trailCount; k++) {
        const lag = k * 1.45 * trailStretch;
        const ts = (1 - k / (trailCount + 1)) * (0.85 + 0.25 * trailStretch);
        pos.set(x - dx * lag, y - dy * lag, z - dz * lag);
        q2.identity();
        sc.setScalar(ts);
        m.compose(pos, q2, sc);
        this.trails.setMatrixAt(tn++, m);
      }
    };

    for (let i = 0; i < activePaper; i++) {
      placePlane(i, false, this.paperPlanes, i, PAPER_PALETTE);
    }
    for (let i = 0; i < activeProp; i++) {
      placePlane(i, true, this.propPlanes, i, PLANE_PALETTE);
    }

    this.paperPlanes.count = activePaper;
    this.propPlanes.count = activeProp;
    this.propellers.count = activeProp;
    this.trails.count = tn;
    this.paperPlanes.instanceMatrix.needsUpdate = true;
    this.propPlanes.instanceMatrix.needsUpdate = true;
    this.propellers.instanceMatrix.needsUpdate = true;
    this.trails.instanceMatrix.needsUpdate = true;
    if (this.paperPlanes.instanceColor) this.paperPlanes.instanceColor.needsUpdate = true;
    if (this.propPlanes.instanceColor) this.propPlanes.instanceColor.needsUpdate = true;
  }

  private updateBirds(t: number, z3: number, energetic: boolean): void {
    const baseFlocks = this.tier === "mid" ? 2 : z3 > 0.3 ? BASE_FLOCKS : 3;
    const flapSpeed = energetic ? 12.5 : 8.5;
    let n = 0;

    const placeBird = (
      bx: number,
      by: number,
      bz: number,
      yaw: number,
      scale: number,
      flapPhase: number,
      colorIdx: number,
    ) => {
      if (n >= MAX_BIRDS) return;
      const flap = Math.sin(t * flapSpeed + flapPhase) * 0.65;
      pos.set(bx, by, bz);
      q.setFromAxisAngle(up, yaw);
      sc.setScalar(scale);
      m.compose(pos, q, sc);
      this.birdBodies.setMatrixAt(n, m);

      q2.setFromAxisAngle(zAxis, flap);
      q2.premultiply(q);
      m.compose(pos, q2, sc);
      this.birdWingsL.setMatrixAt(n, m);

      q2.setFromAxisAngle(zAxis, -flap);
      q2.premultiply(q);
      m.compose(pos, q2, sc);
      this.birdWingsR.setMatrixAt(n, m);

      const c = BIRD_PALETTE[colorIdx % BIRD_PALETTE.length] as Color;
      this.birdBodies.setColorAt(n, c);
      this.birdWingsL.setColorAt(n, c);
      this.birdWingsR.setColorAt(n, c);
      n++;
    };

    // 常驻小鸟群：在跑道两侧或高空盘旋掠过
    for (let f = 0; f < baseFlocks; f++) {
      const side = f % 2 === 0 ? -1 : 1;
      const h1 = hash(f * 31 + 7);
      const h2 = hash(f * 47 + 19);
      const period = 11 + h1 * 6;
      const phase = ((t + h2 * period) % period) / period;
      const cx = side * (this.halfW + 10 + h1 * 16) + Math.sin(phase * Math.PI * 2 + f) * 3.2;
      const cy = 6.5 + h2 * 8 + Math.sin(phase * Math.PI * 2) * 1.4;
      const cz = -155 + phase * 180;
      const yaw = Math.atan2(
        (Math.cos(phase * Math.PI * 2 + f) * Math.PI * 2 * 3.2) / period,
        180 / period,
      );
      const count = 3 + (f % 2);
      for (let b = 0; b < count; b++) {
        const rank = Math.ceil(b / 2);
        const wingSide = b % 2 === 0 ? 1 : -1;
        const ox = b === 0 ? 0 : wingSide * rank * 1.15;
        const oy = Math.sin(t * 2.5 + b * 1.3) * 0.25;
        const oz = -rank * 1.05;
        placeBird(cx + ox, cy + oy, cz + oz, yaw, 0.85 + (b === 0 ? 0.12 : 0), b * 0.7 + f, f + b);
      }
    }

    // 冲刺 / 高连击伴飞小鸟群：在跑道左右外侧偏上方欢快伴飞
    if (this.escortMix > 0.04) {
      for (let e = 0; e < ESCORT_FLOCKS; e++) {
        const side = e === 0 ? -1 : 1;
        const cx = side * (this.halfW + 3.2 + (1 - this.escortMix) * 8);
        const cy = 4.6 + Math.sin(t * 2.2 + e * 3.1) * 0.65;
        const cz = -12 - e * 4 + Math.sin(t * 1.4 + e) * 3.5;
        for (let b = 0; b < 3; b++) {
          const rank = Math.ceil(b / 2);
          const ox = side * rank * 0.95;
          const oy = rank * 0.35 + Math.sin(t * 4 + b) * 0.18;
          const oz = -rank * 1.2;
          placeBird(cx + ox, cy + oy, cz + oz, Math.PI, 0.85 * this.escortMix, b * 0.9 + e, b + 1);
        }
      }
    }

    this.birdBodies.count = n;
    this.birdWingsL.count = n;
    this.birdWingsR.count = n;
    this.birdBodies.instanceMatrix.needsUpdate = true;
    this.birdWingsL.instanceMatrix.needsUpdate = true;
    this.birdWingsR.instanceMatrix.needsUpdate = true;
    if (this.birdBodies.instanceColor) this.birdBodies.instanceColor.needsUpdate = true;
    if (this.birdWingsL.instanceColor) this.birdWingsL.instanceColor.needsUpdate = true;
    if (this.birdWingsR.instanceColor) this.birdWingsR.instanceColor.needsUpdate = true;
  }

  private updateRainbows(dist: number, z3: number): void {
    if (z3 <= 0.01) {
      this.rainbows.count = 0;
      return;
    }
    (this.rainbows.material.uniforms.uOpacity as { value: number }).value = 0.32 * z3;
    const base = Math.floor(dist / RAINBOW_SEG) - 1;
    let n = 0;
    for (let i = 0; i < RAINBOW_SEGS; i++) {
      const seg = base + i;
      const segZ = -(seg * RAINBOW_SEG + RAINBOW_SEG / 2 - dist);
      // 交替出现在左右远景侧上方，不挡跑道
      const side = seg % 2 === 0 ? -1 : 1;
      const h = hash(seg * 19 + 5);
      pos.set(side * (this.halfW + 30 + h * 10), -2 + h * 4, segZ);
      eul.set(0, side * -0.45, side * -0.12);
      q.setFromEuler(eul);
      sc.setScalar(0.85 + h * 0.35);
      m.compose(pos, q, sc);
      this.rainbows.setMatrixAt(n++, m);
    }
    this.rainbows.count = n;
    this.rainbows.instanceMatrix.needsUpdate = true;
  }
}
