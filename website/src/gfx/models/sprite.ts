import {
  type BufferGeometry,
  CircleGeometry,
  Color,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshStandardMaterial,
  ShaderMaterial,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** 一个球，先缩放再平移。返回新几何体。 */
function blob(r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, detail = 3) {
  const g: BufferGeometry = new IcosahedronGeometry(r, detail);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g;
}

const SHADOW_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uStrength;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  gl_FragColor = vec4(0.05, 0.04, 0.12, (1.0 - smoothstep(0.2, 1.0, d)) * uStrength);
}
`;
const SHADOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

/**
 * 云朵小精灵：全部由球体程序化拼成，同材质的部件合并成一个几何体。
 * 3 个网格（身体、眼睛、脸颊）+ 1 个假阴影，总计 4 次 draw call。
 * 动画全靠代码：弹跳、压扁拉伸、切道倾斜。
 */
export class Sprite {
  readonly root = new Group();
  private readonly body = new Group();
  private readonly shadow: Mesh<CircleGeometry, ShaderMaterial>;
  private prevX = 0;
  private lean = 0;

  constructor() {
    const puff = mergeGeometries([
      blob(0.42, 0, 0, 0, 1.1, 0.92, 1),
      blob(0.26, -0.36, 0.12, 0.02),
      blob(0.26, 0.36, 0.12, 0.02),
      blob(0.24, -0.14, 0.34, -0.04),
      blob(0.28, 0.12, 0.38, 0.0),
      blob(0.2, 0, 0.12, 0.3, 1.2, 0.8, 0.8),
    ]);
    const white = new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.55,
      emissive: new Color(0.5, 0.52, 0.66),
    });
    this.body.add(new Mesh(puff, white));

    const eyes = mergeGeometries([
      blob(0.06, -0.15, 0.08, 0.4, 1, 1.3, 0.6, 2),
      blob(0.06, 0.15, 0.08, 0.4, 1, 1.3, 0.6, 2),
    ]);
    this.body.add(
      new Mesh(eyes, new MeshStandardMaterial({ color: 0x1a1830, roughness: 0.2, metalness: 0 })),
    );

    const cheeks = mergeGeometries([
      blob(0.07, -0.27, -0.03, 0.36, 1.2, 0.7, 0.4, 2),
      blob(0.07, 0.27, -0.03, 0.36, 1.2, 0.7, 0.4, 2),
    ]);
    this.body.add(
      new Mesh(
        cheeks,
        new MeshStandardMaterial({ color: 0xff7aa8, emissive: new Color(0.6, 0.15, 0.3) }),
      ),
    );

    // 主角面朝 -Z（跑步方向），模型脸部建在 +Z，转 180°。
    this.body.rotation.y = Math.PI;
    this.root.add(this.body);

    const shadowGeo = new CircleGeometry(0.6, 24);
    shadowGeo.rotateX(-Math.PI / 2);
    this.shadow = new Mesh(
      shadowGeo,
      new ShaderMaterial({
        vertexShader: SHADOW_VERT,
        fragmentShader: SHADOW_FRAG,
        uniforms: { uStrength: { value: 0.55 } },
        transparent: true,
        depthWrite: false,
      }),
    );
    this.shadow.position.y = 0.02;
    this.root.add(this.shadow);
  }

  /** x：插值后的横向位置；speed：当前速度；dt：真实帧时长。 */
  update(time: number, dt: number, x: number, speed: number): void {
    const vx = dt > 0 ? (x - this.prevX) / dt : 0;
    this.prevX = x;
    this.lean += (-vx * 0.05 - this.lean) * Math.min(1, dt * 12);

    const hop = Math.abs(Math.sin(time * (7 + speed * 0.12)));
    const y = 0.5 + hop * 0.22;
    // 落地压扁、腾空拉长，体积大致守恒。
    const sy = 0.88 + hop * 0.2;
    const sxz = 1 / Math.sqrt(sy);

    this.root.position.x = x;
    this.body.position.y = y;
    this.body.scale.set(sxz, sy, sxz);
    this.body.rotation.z = this.lean;
    this.body.rotation.x = -0.12 - speed * 0.004;

    const k = 1 - hop * 0.45;
    this.shadow.scale.set(k, 1, k);
    (this.shadow.material.uniforms.uStrength as { value: number }).value = 0.55 * k;
  }

  set visible(v: boolean) {
    this.body.visible = v;
  }
}
