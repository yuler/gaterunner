import {
  type BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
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
 * 动画全靠代码：弹跳、压扁拉伸、切道倾斜、羽毛展翅滑翔、火箭冲刺光锥。
 */
export class Sprite {
  readonly root = new Group();
  private readonly body = new Group();
  private readonly shadow: Mesh<CircleGeometry, ShaderMaterial>;
  private readonly shieldMesh: Mesh<IcosahedronGeometry, MeshBasicMaterial>;
  private readonly rocketAura: Mesh<ConeGeometry, MeshBasicMaterial>;
  private readonly wings = new Group();
  private readonly wingL: Mesh;
  private readonly wingR: Mesh;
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

    // 羽毛滑翔小翅膀。
    const wingGeo = new IcosahedronGeometry(0.32, 2);
    wingGeo.scale(1.6, 0.22, 0.8);
    const wingMat = new MeshStandardMaterial({
      color: new Color(0.75, 1.0, 0.88),
      emissive: new Color(0.35, 1.1, 0.7),
      roughness: 0.3,
    });
    this.wingL = new Mesh(wingGeo, wingMat);
    this.wingL.position.set(-0.62, 0.12, -0.05);
    this.wingR = new Mesh(wingGeo, wingMat);
    this.wingR.position.set(0.62, 0.12, -0.05);
    this.wings.add(this.wingL, this.wingR);
    this.wings.visible = false;
    this.body.add(this.wings);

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

    this.shieldMesh = new Mesh(
      new IcosahedronGeometry(0.85, 3),
      new MeshBasicMaterial({
        color: new Color(0.5, 1.4, 2.2),
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    this.shieldMesh.visible = false;
    this.root.add(this.shieldMesh);

    const auraGeo = new ConeGeometry(0.95, 2.2, 16, 1, true);
    auraGeo.rotateX(-Math.PI / 2);
    this.rocketAura = new Mesh(
      auraGeo,
      new MeshBasicMaterial({
        color: new Color(2.4, 0.9, 0.25),
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
    );
    this.rocketAura.visible = false;
    this.root.add(this.rocketAura);
  }

  /** 落地冲击带来的压扁量，指数衰减。 */
  private landSquash = 0;
  private spin = 0;
  private spinV = 0;

  /** 落地：impact 是落地瞬间的下落速度。 */
  land(impact: number): void {
    this.landSquash = Math.min(0.45, impact * 0.035);
  }

  /** 撞到障碍：翻一个跟头。 */
  stumble(): void {
    this.spinV = 14;
  }

  update(s: {
    time: number;
    dt: number;
    x: number;
    y: number;
    vy: number;
    grounded: boolean;
    speed: number;
    shield: boolean;
    rocket?: boolean;
    gliding?: boolean;
    feather?: boolean;
  }): void {
    const { time, dt } = s;
    const vx = dt > 0 ? (s.x - this.prevX) / dt : 0;
    this.prevX = s.x;
    this.lean += (-vx * 0.035 - this.lean) * Math.min(1, dt * 12);
    this.landSquash *= Math.exp(-dt * 10);

    let bodyY: number;
    let sy: number;
    if (s.grounded) {
      const hop = Math.abs(Math.sin(time * (7 + s.speed * 0.12)));
      bodyY = 0.5 + hop * 0.18;
      sy = 0.9 + hop * 0.16 - this.landSquash;
    } else {
      bodyY = 0.5;
      sy = 1 + Math.max(-0.15, Math.min(0.25, s.vy * 0.025));
    }
    const sxz = 1 / Math.sqrt(sy);

    // 绊倒：向前翻滚一圈，用阻尼收住。
    this.spin += this.spinV * dt;
    this.spinV *= Math.exp(-dt * 3);
    if (this.spinV < 0.5) this.spin *= Math.exp(-dt * 10);

    this.root.position.x = s.x;
    this.body.position.y = s.y + bodyY;
    this.body.scale.set(sxz, sy, s.rocket ? sxz * 1.25 : sxz);
    this.body.rotation.z = this.lean;
    this.body.rotation.x = -0.12 - s.speed * 0.004 - this.spin - (s.rocket ? 0.25 : 0);

    this.wings.visible = Boolean(s.feather || s.gliding);
    if (this.wings.visible) {
      const flap = s.gliding ? Math.sin(time * 16) * 0.35 + 0.15 : Math.sin(time * 5) * 0.12 - 0.15;
      this.wingL.rotation.z = flap;
      this.wingR.rotation.z = -flap;
    }

    this.shieldMesh.visible = s.shield;
    this.shieldMesh.position.y = s.y + 0.55;
    this.shieldMesh.rotation.y = time * 1.5;
    this.shieldMesh.scale.setScalar(1 + Math.sin(time * 6) * 0.04);

    this.rocketAura.visible = Boolean(s.rocket);
    if (this.rocketAura.visible) {
      this.rocketAura.position.set(0, s.y + 0.55, -0.35);
      this.rocketAura.rotation.z = time * 10;
      const pulse = 0.95 + Math.sin(time * 24) * 0.08;
      this.rocketAura.scale.set(pulse, pulse, 1 + Math.sin(time * 18) * 0.12);
    }

    // 阴影留在地面，离地越高越小越淡。
    const k = Math.max(0.25, 1 - s.y * 0.25);
    this.shadow.scale.set(k, 1, k);
    (this.shadow.material.uniforms.uStrength as { value: number }).value = 0.55 * k;
  }

  set visible(v: boolean) {
    this.body.visible = v;
  }
}
