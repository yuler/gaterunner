import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  type Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearMipmapLinearFilter,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Question } from "../sim/content.ts";

/** 云端问答大门：直接用 sim 里的大门实体。 */
export interface GateRow {
  id: number;
  s: number;
  q?: Question;
  hit?: number;
  gateResult?: "pass" | "wrong";
}

export const FONT_STACK = '"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif';

const CELL = 256;
/** 图集固定 3 个徽章格：0 = ?（待作答），1 = ✓（答对），2 = ⚡（答错）。 */
const CELLS = 3;
/** 同时存在的大门槽位上限。 */
const ROW_SLOTS = 6;
const PORTAL_W = 8.6;
const PANEL_H = 3.8;
const PANEL_Y = 2.15;
const FRAME_H = 4.35;

/** 门面主色调（线性空间，HDR > 1 触发 Bloom）。 */
const WAIT_TINT = new Color(0.75, 0.55, 1.55);
const GOOD_TINT = new Color(1.55, 1.25, 0.35);
const BAD_TINT = new Color(1.45, 0.28, 0.55);

const PANEL_VERT = /* glsl */ `
attribute float aCell;
attribute vec3 aTint;
attribute float aFlash;
attribute float aState;
varying vec2 vUv;
varying vec2 vAtlas;
varying vec3 vTint;
varying float vFlash;
varying float vState;
void main() {
  vUv = uv;
  // 居中放置正方形徽章，保持宽高比不变形。
  vec2 centered = (uv - 0.5) * vec2(${(PORTAL_W / PANEL_H).toFixed(3)}, 1.0) + 0.5;
  vAtlas = vec2((aCell + clamp(centered.x, 0.0, 1.0)) / ${CELLS}.0, clamp(centered.y, 0.0, 1.0));
  vTint = aTint;
  vFlash = aFlash;
  vState = aState;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

const PANEL_FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform float uTime;
varying vec2 vUv;
varying vec2 vAtlas;
varying vec3 vTint;
varying float vFlash;
varying float vState;
void main() {
  vec2 centered = (vUv - 0.5) * vec2(${(PORTAL_W / PANEL_H).toFixed(3)}, 1.0) + 0.5;
  float inBadge = step(0.0, centered.x) * step(centered.x, 1.0) * step(0.0, centered.y) * step(centered.y, 1.0);
  vec4 t = texture2D(uAtlas, vAtlas) * inBadge;

  vec2 c = abs(vUv - 0.5);
  float border = smoothstep(0.42, 0.49, max(c.x, c.y));
  float wave = 0.5 + 0.5 * sin(vUv.y * 14.0 - uTime * 3.6 + sin(vUv.x * 8.0 + uTime * 2.0));
  float ring = smoothstep(0.46, 0.42, length((vUv - 0.5) * vec2(${(PORTAL_W / PANEL_H).toFixed(3)}, 1.0)));

  vec3 col = vTint * (0.22 + 0.18 * vUv.y + 0.14 * wave) + vTint * border * 1.65;
  // 答对时叠加彩虹流光。
  if (vState > 0.5) {
    vec3 rb = 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + vUv.x * 0.9 - uTime * 1.4));
    col += rb * rb * 1.2;
  }
  float alpha = 0.34 + border * 0.48 + ring * 0.14;
  col = mix(col, t.rgb * 2.2, t.a);
  alpha = max(alpha, t.a);
  col += vec3(vFlash * 2.8);
  gl_FragColor = vec4(col, alpha);
}
`;

interface Slot {
  row: GateRow | null;
  flash: number;
  vanish: number;
  state: "wait" | "pass" | "wrong";
}

const m = new Matrix4();
const q = new Quaternion();
const p = new Vector3();
const sc = new Vector3();
const tmp = new Color();

/**
 * 云端问答大门：单扇跨越跑道的宏伟传送门（带光幕与中央 ? / ✓ / ⚡ 徽章），
 * 门框与光幕各一个 InstancedMesh，共 2 次 draw call。
 */
export class Gates {
  private readonly atlas: CanvasTexture;
  private readonly panels: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private readonly frames: InstancedMesh;
  private readonly aCell: InstancedBufferAttribute;
  private readonly aTint: InstancedBufferAttribute;
  private readonly aFlash: InstancedBufferAttribute;
  private readonly aState: InstancedBufferAttribute;
  private readonly slots: Slot[] = [];

  constructor(
    private readonly parent: Group,
    _lanes?: number,
    _laneW?: number,
  ) {
    const canvas = document.createElement("canvas");
    canvas.width = CELL * CELLS;
    canvas.height = CELL;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2d canvas unavailable");
    drawEmblem(ctx, 0, "wait");
    drawEmblem(ctx, 1, "pass");
    drawEmblem(ctx, 2, "wrong");

    this.atlas = new CanvasTexture(canvas);
    this.atlas.colorSpace = SRGBColorSpace;
    this.atlas.minFilter = LinearMipmapLinearFilter;
    this.atlas.anisotropy = 4;

    const panelGeo = new PlaneGeometry(PORTAL_W, PANEL_H);
    this.aCell = new InstancedBufferAttribute(new Float32Array(ROW_SLOTS), 1);
    this.aTint = new InstancedBufferAttribute(new Float32Array(ROW_SLOTS * 3), 3);
    this.aFlash = new InstancedBufferAttribute(new Float32Array(ROW_SLOTS), 1);
    this.aState = new InstancedBufferAttribute(new Float32Array(ROW_SLOTS), 1);
    panelGeo.setAttribute("aCell", this.aCell);
    panelGeo.setAttribute("aTint", this.aTint);
    panelGeo.setAttribute("aFlash", this.aFlash);
    panelGeo.setAttribute("aState", this.aState);

    const panelMat = new ShaderMaterial({
      vertexShader: PANEL_VERT,
      fragmentShader: PANEL_FRAG,
      uniforms: { uAtlas: { value: this.atlas }, uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });
    this.panels = new InstancedMesh(panelGeo, panelMat, ROW_SLOTS);

    // 门框：两根圆柱门柱 + 顶部横梁 + 三朵门柱云顶（全部使用带索引几何体以兼容 mergeGeometries）。
    const hw = PORTAL_W / 2 + 0.28;
    const postGeo = new CylinderGeometry(0.24, 0.3, FRAME_H, 10);
    const left = postGeo.clone().translate(-hw, FRAME_H / 2, 0);
    const right = postGeo.clone().translate(hw, FRAME_H / 2, 0);
    const top = new BoxGeometry(hw * 2 + 0.5, 0.36, 0.42).translate(0, FRAME_H, 0);
    const capL = new SphereGeometry(0.55, 10, 8).translate(-hw, FRAME_H + 0.22, 0);
    const capR = new SphereGeometry(0.55, 10, 8).translate(hw, FRAME_H + 0.22, 0);
    const crown = new SphereGeometry(0.62, 10, 8).translate(0, FRAME_H + 0.42, 0);
    const frameGeo = mergeGeometries([left, right, top, capL, capR, crown]);
    if (!frameGeo) throw new Error("failed to merge gate frame geometry");
    this.frames = new InstancedMesh(
      frameGeo,
      new MeshBasicMaterial({ color: 0xffffff }),
      ROW_SLOTS,
    );
    this.frames.setColorAt(0, tmp.setRGB(1, 1, 1));

    for (const mesh of [this.frames, this.panels]) {
      mesh.frustumCulled = false;
      parent.add(mesh);
    }
    this.panels.renderOrder = 2;

    for (let i = 0; i < ROW_SLOTS; i++) {
      this.slots.push({ row: null, flash: 0, vanish: 0, state: "wait" });
    }
    this.hideAll();
  }

  assign(row: GateRow): void {
    if (this.slots.some((s) => s.row?.id === row.id)) return;
    const slot = this.slots.find((s) => s.row === null);
    if (!slot) return;
    slot.row = row;
    slot.flash = 0;
    slot.vanish = 0;
    slot.state = row.gateResult ?? "wait";
  }

  release(id: number): void {
    const slot = this.slots.find((s) => s.row?.id === id);
    if (slot) slot.row = null;
  }

  /** 作答结果：答对变金/彩虹开启，答错乌云闪电震碎。 */
  mark(row: GateRow, ok: boolean): void {
    const slot = this.slots.find((s) => s.row?.id === row.id);
    if (!slot) return;
    slot.state = ok ? "pass" : "wrong";
    slot.flash = 1.2;
  }

  dispose(): void {
    for (const mesh of [this.frames, this.panels]) {
      this.parent.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as ShaderMaterial | MeshBasicMaterial).dispose();
      mesh.dispose();
    }
    this.atlas.dispose();
  }

  worldZ(row: GateRow, distance: number): number {
    return -(row.s - distance);
  }

  update(distance: number, dt: number, time: number): void {
    (this.panels.material.uniforms.uTime as { value: number }).value = time;
    for (let i = 0; i < ROW_SLOTS; i++) {
      const slot = this.slots[i] as Slot;
      const row = slot.row;
      if (!row) {
        this.hide(i);
        continue;
      }
      const resolved = slot.state !== "wait";
      if (resolved)
        slot.vanish = Math.min(1, slot.vanish + dt * (slot.state === "pass" ? 1.45 : 1.15));
      slot.flash *= Math.exp(-dt * 4.5);

      const baseTint =
        slot.state === "pass" ? GOOD_TINT : slot.state === "wrong" ? BAD_TINT : WAIT_TINT;
      const fade = 1 - slot.vanish;
      this.aCell.setX(i, slot.state === "pass" ? 1 : slot.state === "wrong" ? 2 : 0);
      this.aState.setX(i, slot.state === "pass" ? 1 : 0);
      this.aTint.setXYZ(i, baseTint.r * fade, baseTint.g * fade, baseTint.b * fade);
      this.aFlash.setX(i, slot.flash);

      const z = this.worldZ(row, distance);
      const bob = resolved ? 0 : Math.sin(time * 2.6 + i) * 0.08;
      const shakeX =
        slot.state === "wrong" && slot.vanish < 0.7 ? Math.sin(time * 55) * 0.22 * fade : 0;

      // 光幕：答对向外扩张消散，答错向下塌缩消散。
      const panelSx =
        slot.vanish >= 1
          ? 0
          : slot.state === "pass"
            ? 1 + slot.vanish * 0.45
            : 1 - slot.vanish * 0.3;
      const panelSy =
        slot.vanish >= 1
          ? 0
          : slot.state === "pass"
            ? 1 + slot.vanish * 0.35
            : Math.max(0, 1 - slot.vanish * 1.1);
      p.set(shakeX, PANEL_Y + bob - (slot.state === "wrong" ? slot.vanish * 0.9 : 0), z);
      sc.set(panelSx, panelSy, 1);
      m.compose(p, q, sc);
      this.panels.setMatrixAt(i, m);

      // 门框：答对保持挺立微亮让玩家穿过，答错震碎下沉。
      const frameScale = slot.state === "wrong" ? Math.max(0, 1 - slot.vanish * 0.85) : 1;
      p.set(shakeX * 0.6, slot.state === "wrong" ? -slot.vanish * 1.4 : 0, z);
      sc.set(frameScale, frameScale, frameScale);
      m.compose(p, q, sc);
      this.frames.setMatrixAt(i, m);
      tmp.copy(baseTint).multiplyScalar(1.35 + slot.flash * 1.8);
      this.frames.setColorAt(i, tmp);
    }
    this.panels.instanceMatrix.needsUpdate = true;
    this.frames.instanceMatrix.needsUpdate = true;
    if (this.frames.instanceColor) this.frames.instanceColor.needsUpdate = true;
    this.aCell.needsUpdate = true;
    this.aState.needsUpdate = true;
    this.aTint.needsUpdate = true;
    this.aFlash.needsUpdate = true;
  }

  private hide(i: number): void {
    m.makeScale(0, 0, 0);
    this.panels.setMatrixAt(i, m);
    this.frames.setMatrixAt(i, m);
  }

  private hideAll(): void {
    for (let i = 0; i < ROW_SLOTS; i++) this.hide(i);
  }
}

/** 在图集里绘制中央圆形徽章（? / ✓ / ⚡）。 */
function drawEmblem(
  ctx: CanvasRenderingContext2D,
  cell: number,
  kind: "wait" | "pass" | "wrong",
): void {
  const ox = cell * CELL;
  const cx = ox + CELL / 2;
  const cy = CELL / 2;
  ctx.save();
  ctx.clearRect(ox, 0, CELL, CELL);

  // 外发光圆环
  ctx.beginPath();
  ctx.arc(cx, cy, 88, 0, Math.PI * 2);
  ctx.fillStyle =
    kind === "pass"
      ? "rgba(255, 205, 65, 0.92)"
      : kind === "wrong"
        ? "rgba(220, 62, 108, 0.92)"
        : "rgba(128, 96, 255, 0.88)";
  ctx.fill();
  ctx.lineWidth = 14;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();

  ctx.strokeStyle = "#ffffff";
  ctx.fillStyle = "#ffffff";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (kind === "wait") {
    ctx.font = `900 132px ${FONT_STACK}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("?", cx, cy + 6);
  } else if (kind === "pass") {
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(cx - 42, cy + 4);
    ctx.lineTo(cx - 10, cy + 36);
    ctx.lineTo(cx + 46, cy - 32);
    ctx.stroke();
  } else {
    // 闪电符号（色弱友好，不只是红色）
    ctx.beginPath();
    ctx.moveTo(cx + 12, cy - 52);
    ctx.lineTo(cx - 30, cy + 6);
    ctx.lineTo(cx + 4, cy + 6);
    ctx.lineTo(cx - 14, cy + 54);
    ctx.lineTo(cx + 34, cy - 10);
    ctx.lineTo(cx - 2, cy - 10);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}
