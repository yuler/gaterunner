import {
  AdditiveBlending,
  BoxGeometry,
  type BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  ExtrudeGeometry,
  type Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  ShaderMaterial,
  Shape,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { type Entity, endOf, lightningState, patrolX, startOf } from "../sim/entities.ts";
import { FONT_STACK } from "./gates.ts";

/** 画面里显示前方多远、身后多远的物体。 */
const VIEW_AHEAD = 230;
const VIEW_BEHIND = 14;

const m = new Matrix4();
const q = new Quaternion();
const p = new Vector3();
const sc = new Vector3();
const up = new Vector3(0, 1, 0);
const col = new Color();

function puffs(spec: [number, number, number, number][], detail = 1): BufferGeometry {
  return mergeGeometries(
    spec.map(([r, x, y, z]) => new IcosahedronGeometry(r, detail).translate(x, y, z)),
  );
}

function starGeometry(): BufferGeometry {
  const s = new Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? 0.42 : 0.18;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  const g = new ExtrudeGeometry(s, {
    depth: 0.1,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 1,
  });
  g.center();
  return g;
}

function chestGeometry(): BufferGeometry {
  const body = new BoxGeometry(1.3, 0.72, 0.96).translate(0, 0.36, 0);
  const lid = new CylinderGeometry(0.48, 0.48, 1.32, 10, 1, false, 0, Math.PI)
    .rotateZ(Math.PI / 2)
    .translate(0, 0.72, 0);
  const clasp = new BoxGeometry(0.24, 0.28, 1.04).translate(0, 0.68, 0);
  return mergeGeometries([body, lid, clasp]);
}

function platformGeometry(): BufferGeometry {
  // 单位尺寸云平台（缩放为 e.hx*2, e.h, e.hs*2）。
  const deck = new BoxGeometry(0.92, 0.85, 0.96).translate(0, 0.5, 0);
  const lipL = new BoxGeometry(0.12, 0.6, 0.98).translate(-0.46, 0.48, 0);
  const lipR = new BoxGeometry(0.12, 0.6, 0.98).translate(0.46, 0.48, 0);
  return mergeGeometries([deck, lipL, lipR]);
}

const RAINBOW = /* glsl */ `
vec3 rainbow(float t) {
  vec3 c = 0.5 + 0.5 * cos(6.28318 * (vec3(1.0, 0.66, 0.33) * -1.0 + t * 0.85));
  return c * c;
}
`;

const STRIP_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;
const STRIP_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
${RAINBOW}
void main() {
  vec3 c = rainbow(vUv.x);
  float flow = 0.75 + 0.25 * sin(vUv.y * 60.0 - uTime * 14.0);
  float edge = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
  gl_FragColor = vec4(c * 2.2 * flow, 0.85 * edge);
}
`;

const ARCH_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
${RAINBOW}
void main() {
  vec3 c = rainbow(fract(vUv.y + 0.25));
  gl_FragColor = vec4(c * (2.4 + 0.4 * sin(uTime * 3.0 + vUv.x * 20.0)), 1.0);
}
`;

const STREAK_VERT = /* glsl */ `
attribute float aAlpha;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vUv = uv;
  vAlpha = aAlpha;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;
const STREAK_FRAG = /* glsl */ `
varying vec2 vUv;
varying float vAlpha;
void main() {
  float a = smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.6, vUv.x);
  a *= 1.0 - abs(vUv.y - 0.5) * 2.0;
  gl_FragColor = vec4(vec3(0.9, 0.95, 1.2) * 1.4, a * vAlpha);
}
`;

const BUBBLE_CELL = 128;
const BUBBLE_COLS = 8;

const BUBBLE_VERT = /* glsl */ `
attribute vec2 aCell;
varying vec2 vUv;
varying vec2 vAtlas;
void main() {
  vUv = uv;
  vAtlas = vec2((aCell.x + uv.x) / ${BUBBLE_COLS}.0, 1.0 - (aCell.y + 1.0 - uv.y) / ${BUBBLE_COLS}.0);
  // 面向镜头的公告板：中心取实例位置，大小取实例缩放。
  vec3 center = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float size = length(instanceMatrix[0].xyz);
  vec4 mv = modelViewMatrix * vec4(center, 1.0);
  mv.xy += position.xy * size;
  gl_Position = projectionMatrix * mv;
}
`;
const BUBBLE_FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform float uTime;
varying vec2 vUv;
varying vec2 vAtlas;
void main() {
  vec2 c = vUv - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;
  // 泡泡：半透明内部、亮边、左上角高光。所有泡泡同色，不泄露对错。
  float rim = smoothstep(0.78, 0.98, r);
  float hl = smoothstep(0.22, 0.0, length(c - vec2(-0.2, 0.22)));
  vec3 col = vec3(0.55, 0.75, 1.3) * (0.35 + rim * 1.6) + vec3(1.4) * hl;
  float alpha = 0.35 + rim * 0.55 + hl * 0.5;
  vec4 t = texture2D(uAtlas, vAtlas);
  col = mix(col, t.rgb * 2.2, t.a);
  alpha = max(alpha, t.a);
  gl_FragColor = vec4(col, alpha);
}
`;

/**
 * 赛道上所有道具的画面：每类一个 InstancedMesh，每帧只摆放视野内的物体。
 */
export class Props {
  private readonly stars: InstancedMesh;
  private readonly bigStars: InstancedMesh;
  private readonly chests: InstancedMesh;
  private readonly blocks: InstancedMesh;
  private readonly storms: InstancedMesh;
  private readonly patrols: InstancedMesh;
  private readonly stormMat: MeshStandardMaterial;
  private readonly bouncers: InstancedMesh;
  private readonly rings: InstancedMesh;
  private readonly platforms: InstancedMesh;
  private readonly lightningZones: InstancedMesh;
  private readonly lightningBolts: InstancedMesh;
  private readonly rainbows: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private readonly streaks: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private readonly streakAlpha: InstancedBufferAttribute;
  private readonly powers: InstancedMesh;
  private readonly bubbles: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private readonly bubbleCell: InstancedBufferAttribute;
  private readonly arch;
  private readonly atlasCanvas: HTMLCanvasElement;
  private readonly atlasCtx: CanvasRenderingContext2D;
  private readonly atlas: CanvasTexture;
  private readonly labelCells = new Map<string, number>();
  private readonly bounceAt = new Map<number, number>();
  private flicker = 0;

  constructor(parent: Group) {
    const add = <T extends InstancedMesh>(mesh: T): T => {
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      parent.add(mesh);
      return mesh;
    };

    const starGeo = starGeometry();
    this.stars = add(
      new InstancedMesh(
        starGeo,
        new MeshStandardMaterial({
          color: new Color(1.0, 0.55, 0.02),
          emissive: new Color(1.3, 0.55, 0.0),
          roughness: 0.3,
          metalness: 0.5,
        }),
        512,
      ),
    );

    this.bigStars = add(
      new InstancedMesh(
        starGeo,
        new MeshStandardMaterial({
          color: new Color(1.0, 0.82, 0.12),
          emissive: new Color(2.4, 1.45, 0.15),
          roughness: 0.2,
          metalness: 0.65,
        }),
        8,
      ),
    );

    this.chests = add(
      new InstancedMesh(
        chestGeometry(),
        new MeshStandardMaterial({
          color: new Color(0.95, 0.36, 0.48),
          emissive: new Color(1.1, 0.45, 0.18),
          roughness: 0.35,
          metalness: 0.4,
        }),
        16,
      ),
    );

    this.blocks = add(
      new InstancedMesh(
        puffs([
          [0.55, -0.55, 0.45, 0],
          [0.6, 0.45, 0.42, 0.05],
          [0.5, 0, 0.62, -0.1],
          [0.42, 0.95, 0.3, 0],
          [0.42, -0.95, 0.3, 0],
        ]),
        new MeshStandardMaterial({ color: new Color(0.42, 0.38, 0.56), roughness: 0.95 }),
        64,
      ),
    );

    this.stormMat = new MeshStandardMaterial({
      color: new Color(0.2, 0.18, 0.3),
      roughness: 1,
      emissive: new Color(0.6, 0.65, 1.4),
      emissiveIntensity: 0,
    });
    this.storms = add(
      new InstancedMesh(
        puffs([
          [0.9, 0, 2.7, 0],
          [0.8, -0.8, 2.5, 0.1],
          [0.8, 0.8, 2.55, -0.1],
          [0.7, 0, 3.2, 0],
          [0.55, -0.5, 1.6, 0],
          [0.55, 0.5, 1.2, 0],
          [0.5, 0, 0.5, 0],
        ]),
        this.stormMat,
        48,
      ),
    );

    // 巡逻乌云：带紫红微光的活跃云团，视觉上与静态雷雨云明显区分。
    this.patrols = add(
      new InstancedMesh(
        puffs([
          [0.78, 0, 1.5, 0],
          [0.68, -0.7, 1.35, 0.1],
          [0.68, 0.7, 1.35, -0.1],
          [0.55, 0, 2.05, 0],
          [0.48, 0, 0.75, 0],
        ]),
        new MeshStandardMaterial({
          color: new Color(0.32, 0.16, 0.44),
          emissive: new Color(0.85, 0.25, 0.65),
          emissiveIntensity: 0.65,
          roughness: 0.85,
        }),
        24,
      ),
    );

    const pad = new IcosahedronGeometry(1, 2).scale(1.05, 0.32, 1.05).translate(0, 0.28, 0);
    this.bouncers = add(
      new InstancedMesh(
        pad,
        new MeshStandardMaterial({
          color: new Color(1.0, 0.55, 0.8),
          emissive: new Color(0.55, 0.15, 0.35),
          roughness: 0.4,
        }),
        32,
      ),
    );

    // 加速光环：青金高亮圆环。
    this.rings = add(
      new InstancedMesh(
        new TorusGeometry(1.35, 0.15, 12, 32),
        new MeshStandardMaterial({
          color: new Color(0.3, 0.95, 1.0),
          emissive: new Color(0.55, 1.8, 2.2),
          roughness: 0.25,
          metalness: 0.3,
        }),
        24,
      ),
    );

    // 高空云平台：柔和发光的悬浮云道。
    this.platforms = add(
      new InstancedMesh(
        platformGeometry(),
        new MeshStandardMaterial({
          color: new Color(0.95, 0.94, 1.0),
          emissive: new Color(0.42, 0.48, 0.78),
          roughness: 0.45,
        }),
        24,
      ),
    );

    // 间歇落雷：地面预警环 + 落雷光柱。
    const zoneGeo = new RingGeometry(0.75, 1.2, 24).rotateX(-Math.PI / 2);
    this.lightningZones = add(
      new InstancedMesh(
        zoneGeo,
        new MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.85,
          side: DoubleSide,
          depthWrite: false,
        }),
        24,
      ),
    );
    this.lightningZones.setColorAt(0, col.setRGB(1, 1, 1));
    this.lightningZones.renderOrder = 2;

    const boltGeo = new CylinderGeometry(0.22, 0.42, 6.2, 8).translate(0, 3.1, 0);
    this.lightningBolts = add(
      new InstancedMesh(
        boltGeo,
        new MeshBasicMaterial({
          color: new Color(1.8, 1.9, 3.2),
          transparent: true,
          opacity: 0.9,
          blending: AdditiveBlending,
          depthWrite: false,
        }),
        24,
      ),
    );
    this.lightningBolts.renderOrder = 3;

    const strip = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.rainbows = add(
      new InstancedMesh(
        strip,
        new ShaderMaterial({
          vertexShader: STRIP_VERT,
          fragmentShader: STRIP_FRAG,
          uniforms: { uTime: { value: 0 } },
          transparent: true,
          depthWrite: false,
        }),
        16,
      ),
    );
    this.rainbows.renderOrder = 1;

    const streakGeo = new PlaneGeometry(1, 1);
    this.streakAlpha = new InstancedBufferAttribute(new Float32Array(128), 1);
    this.streakAlpha.setUsage(DynamicDrawUsage);
    streakGeo.setAttribute("aAlpha", this.streakAlpha);
    this.streaks = add(
      new InstancedMesh(
        streakGeo,
        new ShaderMaterial({
          vertexShader: STREAK_VERT,
          fragmentShader: STREAK_FRAG,
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
          side: DoubleSide,
        }),
        128,
      ),
    );

    this.powers = add(
      new InstancedMesh(
        new IcosahedronGeometry(0.6, 3),
        new MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        }),
        24,
      ),
    );
    this.powers.setColorAt(0, col.setRGB(1, 1, 1));

    this.atlasCanvas = document.createElement("canvas");
    this.atlasCanvas.width = this.atlasCanvas.height = BUBBLE_CELL * BUBBLE_COLS;
    const ctx = this.atlasCanvas.getContext("2d");
    if (!ctx) throw new Error("2d canvas unavailable");
    this.atlasCtx = ctx;
    this.atlas = new CanvasTexture(this.atlasCanvas);
    this.atlas.colorSpace = SRGBColorSpace;
    const bubbleGeo = new PlaneGeometry(1, 1);
    this.bubbleCell = new InstancedBufferAttribute(new Float32Array(64 * 2), 2);
    this.bubbleCell.setUsage(DynamicDrawUsage);
    bubbleGeo.setAttribute("aCell", this.bubbleCell);
    this.bubbles = add(
      new InstancedMesh(
        bubbleGeo,
        new ShaderMaterial({
          vertexShader: BUBBLE_VERT,
          fragmentShader: BUBBLE_FRAG,
          uniforms: { uAtlas: { value: this.atlas }, uTime: { value: 0 } },
          transparent: true,
          depthWrite: false,
        }),
        64,
      ),
    );
    this.bubbles.renderOrder = 3;

    this.arch = new InstancedMesh(
      new TorusGeometry(7.2, 0.55, 16, 72, Math.PI),
      new ShaderMaterial({
        vertexShader: STRIP_VERT,
        fragmentShader: ARCH_FRAG,
        uniforms: { uTime: { value: 0 } },
      }),
      1,
    );
    add(this.arch);
  }

  /** 新的一局：清空文字图集。 */
  reset(): void {
    this.labelCells.clear();
    this.atlasCtx.clearRect(0, 0, this.atlasCanvas.width, this.atlasCanvas.height);
    this.atlas.needsUpdate = true;
    this.bounceAt.clear();
  }

  bounced(e: Entity, time: number): void {
    this.bounceAt.set(e.id, time);
  }

  update(
    entities: readonly Entity[],
    distance: number,
    time: number,
    simTime: number,
    dt: number,
  ): void {
    let ns = 0;
    let nbs = 0;
    let nch = 0;
    let nb = 0;
    let nst = 0;
    let npa = 0;
    let nbo = 0;
    let nri = 0;
    let npl = 0;
    let nlz = 0;
    let nlb = 0;
    let nr = 0;
    let nw = 0;
    let np = 0;
    let nbu = 0;
    let arch = 0;
    let atlasDirty = false;

    // 二分找到第一个可能可见的物体。
    let lo = 0;
    let hi = entities.length;
    const from = distance - VIEW_BEHIND - 80;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (startOf(entities[mid] as Entity) < from) lo = mid + 1;
      else hi = mid;
    }

    for (let i = lo; i < entities.length; i++) {
      const e = entities[i] as Entity;
      if (startOf(e) > distance + VIEW_AHEAD) break;
      if (endOf(e) < distance - VIEW_BEHIND) continue;
      const z = -(e.s - distance);
      switch (e.kind) {
        case "star": {
          if (!e.live || ns >= 512) break;
          p.set(e.x, e.y + 0.45 + Math.sin(time * 3 + e.id) * 0.08, z);
          q.setFromAxisAngle(up, time * 3 + e.id * 0.7);
          sc.setScalar(1);
          m.compose(p, q, sc);
          this.stars.setMatrixAt(ns++, m);
          break;
        }
        case "bigstar": {
          if (!e.live || nbs >= 8) break;
          const pulse = 1.9 + Math.sin(time * 4 + e.id) * 0.14;
          p.set(e.x, e.y + 0.85 + Math.sin(time * 2.5 + e.id) * 0.16, z);
          q.setFromAxisAngle(up, time * 2.2 + e.id);
          sc.setScalar(pulse);
          m.compose(p, q, sc);
          this.bigStars.setMatrixAt(nbs++, m);
          break;
        }
        case "chest": {
          if (!e.live || nch >= 16) break;
          const bob = Math.sin(time * 3.5 + e.id) * 0.08;
          p.set(e.x, e.y + bob, z);
          q.setFromAxisAngle(up, Math.sin(time * 2 + e.id) * 0.18);
          sc.setScalar(1);
          m.compose(p, q, sc);
          this.chests.setMatrixAt(nch++, m);
          break;
        }
        case "block":
          if (!e.live || nb >= 64) break;
          this.place(this.blocks, nb++, e.x, 0, z, 1, 1, 1, e.id);
          break;
        case "storm":
          if (!e.live || nst >= 48) break;
          this.place(this.storms, nst++, e.x, 0, z, 1.25, 1, 1.1, e.id);
          break;
        case "patrol": {
          if (!e.live || npa >= 24) break;
          const px = patrolX(e, simTime);
          const hover = Math.sin(time * 4 + e.id) * 0.12;
          this.place(this.patrols, npa++, px, hover, z, 1.15, 1.05, 1.05, e.id * 0.3);
          break;
        }
        case "lightning": {
          if (!e.live || nlz >= 24) break;
          const ls = lightningState(e, simTime);
          p.set(e.x, 0.04, z);
          q.identity();
          const pulse = ls.state === "warn" ? 1 + Math.sin(time * 28) * 0.12 : 1;
          sc.set(pulse, 1, pulse);
          m.compose(p, q, sc);
          this.lightningZones.setMatrixAt(nlz, m);
          if (ls.state === "strike") col.setRGB(2.2, 1.8, 3.0);
          else if (ls.state === "warn") col.setRGB(2.6, 1.8, 0.25);
          else col.setRGB(0.45, 0.55, 0.9);
          this.lightningZones.setColorAt(nlz++, col);

          if (ls.state === "strike" && nlb < 24) {
            p.set(e.x, 0, z);
            q.setFromAxisAngle(up, time * 18 + e.id);
            sc.set(1 + Math.sin(time * 40) * 0.2, 1, 1 + Math.cos(time * 40) * 0.2);
            m.compose(p, q, sc);
            this.lightningBolts.setMatrixAt(nlb++, m);
          }
          break;
        }
        case "bouncer": {
          if (nbo >= 32) break;
          const t = time - (this.bounceAt.get(e.id) ?? -10);
          const squash = t < 0.6 ? Math.exp(-t * 7) * Math.cos(t * 28) * 0.45 : 0;
          this.place(
            this.bouncers,
            nbo++,
            e.x,
            0,
            z,
            1 + squash * 0.4,
            1 - squash,
            1 + squash * 0.4,
            0,
          );
          break;
        }
        case "ring": {
          if (!e.live || nri >= 24) break;
          p.set(e.x, e.y + 1.35 + Math.sin(time * 3 + e.id) * 0.08, z);
          q.setFromAxisAngle(up, Math.sin(time * 1.5 + e.id) * 0.14);
          sc.setScalar(1);
          m.compose(p, q, sc);
          this.rings.setMatrixAt(nri++, m);
          break;
        }
        case "platform": {
          if (!e.live || npl >= 24) break;
          p.set(e.x, e.y, z);
          q.identity();
          sc.set(e.hx * 2, e.h, e.hs * 2);
          m.compose(p, q, sc);
          this.platforms.setMatrixAt(npl++, m);
          break;
        }
        case "rainbow":
          if (nr >= 16) break;
          p.set(e.x, 0.03, z);
          q.identity();
          sc.set(e.hx * 2, 1, e.hs * 2);
          m.compose(p, q, sc);
          this.rainbows.setMatrixAt(nr++, m);
          break;
        case "wind":
          nw = this.windStreaks(e, z, time, nw);
          break;
        case "power":
          if (!e.live || np >= 24) break;
          this.place(
            this.powers,
            np,
            e.x,
            e.y + 0.6 + Math.sin(time * 4 + e.id) * 0.1,
            z,
            1,
            1,
            1,
            0,
          );
          switch (e.power) {
            case "magnet":
              col.setRGB(2.2, 0.45, 0.6);
              break;
            case "double":
              col.setRGB(2.4, 1.85, 0.25);
              break;
            case "rocket":
              col.setRGB(2.6, 0.72, 0.2);
              break;
            case "feather":
              col.setRGB(0.55, 2.2, 1.25);
              break;
            default:
              col.setRGB(0.45, 1.6, 2.4);
              break;
          }
          this.powers.setColorAt(np++, col);
          break;
        case "bubble": {
          if (!e.live || nbu >= 64) break;
          const cell = this.cellFor(e.label ?? "");
          if (cell.fresh) atlasDirty = true;
          p.set(e.x, e.y + 0.8 + Math.sin(time * 2.5 + e.id) * 0.12, z);
          sc.setScalar(1.5);
          q.identity();
          m.compose(p, q, sc);
          this.bubbles.setMatrixAt(nbu, m);
          this.bubbleCell.setXY(
            nbu,
            cell.index % BUBBLE_COLS,
            Math.floor(cell.index / BUBBLE_COLS),
          );
          nbu++;
          break;
        }
        case "finish":
          p.set(0, -0.2, z);
          q.identity();
          sc.setScalar(1);
          m.compose(p, q, sc);
          this.arch.setMatrixAt(0, m);
          arch = 1;
          break;
      }
    }

    // 雷雨云偶尔闪电。
    this.flicker = Math.max(0, this.flicker - dt * 6);
    if (Math.random() < dt * 0.8) this.flicker = 1;
    this.stormMat.emissiveIntensity = this.flicker * this.flicker * 1.5;
    (this.rainbows.material.uniforms.uTime as { value: number }).value = time;
    (this.arch.material.uniforms.uTime as { value: number }).value = time;

    const counts: [InstancedMesh, number][] = [
      [this.stars, ns],
      [this.bigStars, nbs],
      [this.chests, nch],
      [this.blocks, nb],
      [this.storms, nst],
      [this.patrols, npa],
      [this.bouncers, nbo],
      [this.rings, nri],
      [this.platforms, npl],
      [this.lightningZones, nlz],
      [this.lightningBolts, nlb],
      [this.rainbows, nr],
      [this.streaks, nw],
      [this.powers, np],
      [this.bubbles, nbu],
      [this.arch, arch],
    ];
    for (const [mesh, n] of counts) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.powers.instanceColor) this.powers.instanceColor.needsUpdate = true;
    if (this.lightningZones.instanceColor) this.lightningZones.instanceColor.needsUpdate = true;
    this.streakAlpha.needsUpdate = true;
    this.bubbleCell.needsUpdate = true;
    if (atlasDirty) this.atlas.needsUpdate = true;
  }

  private place(
    mesh: InstancedMesh,
    i: number,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    seed: number,
  ): void {
    p.set(x, y, z);
    q.setFromAxisAngle(up, seed * 1.7);
    sc.set(sx, sy, sz);
    m.compose(p, q, sc);
    mesh.setMatrixAt(i, m);
  }

  /** 风团：一组横向飘动的白色细线，方向表示风往哪边吹。 */
  private windStreaks(e: Entity, z: number, time: number, n: number): number {
    const dir = e.dir ?? 1;
    for (let k = 0; k < 40 && n < 128; k++) {
      const h1 = hash(e.id * 31 + k);
      const h2 = hash(e.id * 17 + k * 7);
      const h3 = hash(e.id * 7 + k * 13);
      const t = (time * (0.7 + h1 * 0.6) + h2) % 1;
      const x = (t * 2 - 1) * 8 * dir;
      p.set(x, 0.4 + h3 * 2.6, z + (h1 - 0.5) * e.hs * 2);
      q.identity();
      sc.set(2.2 + h2 * 2, 0.06, 1);
      m.compose(p, q, sc);
      this.streaks.setMatrixAt(n, m);
      this.streakAlpha.setX(n, Math.sin(t * Math.PI) * 0.8);
      n++;
    }
    return n;
  }

  private cellFor(label: string): { index: number; fresh: boolean } {
    const hit = this.labelCells.get(label);
    if (hit !== undefined) return { index: hit, fresh: false };
    if (this.labelCells.size >= BUBBLE_COLS * BUBBLE_COLS) this.reset();
    const index = this.labelCells.size;
    this.labelCells.set(label, index);
    const ctx = this.atlasCtx;
    const x = (index % BUBBLE_COLS) * BUBBLE_CELL;
    const y = Math.floor(index / BUBBLE_COLS) * BUBBLE_CELL;
    ctx.clearRect(x, y, BUBBLE_CELL, BUBBLE_CELL);
    let size = 58;
    ctx.font = `bold ${size}px ${FONT_STACK}`;
    while (size > 22 && ctx.measureText(label).width > BUBBLE_CELL * 0.8) {
      size -= 4;
      ctx.font = `bold ${size}px ${FONT_STACK}`;
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = size * 0.16;
    ctx.strokeStyle = "rgba(20, 24, 70, 0.9)";
    ctx.strokeText(label, x + BUBBLE_CELL / 2, y + BUBBLE_CELL / 2);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, x + BUBBLE_CELL / 2, y + BUBBLE_CELL / 2);
    return { index, fresh: true };
  }
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}
