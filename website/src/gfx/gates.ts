import {
  BoxGeometry,
  CanvasTexture,
  Color,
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
  SRGBColorSpace,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Question } from "../sim/content.ts";

/** 一排门：直接用 sim 里的关底大门实体（id、里程 s、题目 q、穿过的门 hit）。 */
export interface GateRow {
  id: number;
  s: number;
  q?: Question;
  hit?: number;
}

const NO_Q: Question = { prompt: "", options: [], correct: -1 };
const qOf = (r: GateRow) => r.q ?? NO_Q;
const hitOf = (r: GateRow) => r.hit ?? -1;

export const FONT_STACK = '"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif';

const CELL = 256;
const COLS = 4;
/** 同时存在的门排数上限（前方约 3 排 + 身后 1 排 + 余量）。 */
const ROW_SLOTS = 5;
const PANEL_H = 2.0;
const PANEL_Y = 1.35;
const FRAME_H = 2.6;

/** 每条车道的底色（线性空间）。 */
const LANE_TINTS = [
  new Color(1.0, 0.42, 0.72),
  new Color(0.3, 1.0, 0.68),
  new Color(0.38, 0.68, 1.0),
];
const GOOD = new Color(0.4, 1.6, 0.6);
const BAD = new Color(1.8, 0.25, 0.2);

const PANEL_VERT = /* glsl */ `
attribute vec2 aCell;
attribute vec3 aTint;
attribute float aFlash;
varying vec2 vUv;
varying vec2 vAtlas;
varying vec3 vTint;
varying float vFlash;
void main() {
  vUv = uv;
  // CanvasTexture 默认 flipY：画布左上角的格子对应纹理坐标的上方。
  vAtlas = vec2((aCell.x + uv.x) / ${COLS}.0, 1.0 - (aCell.y + 1.0 - uv.y) / ${COLS}.0);
  vTint = aTint;
  vFlash = aFlash;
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
void main() {
  vec4 t = texture2D(uAtlas, vAtlas);
  vec2 c = abs(vUv - 0.5);
  float border = smoothstep(0.40, 0.48, max(c.x, c.y * 1.1));
  float scan = smoothstep(0.46, 0.5, abs(fract(vUv.y * 2.0 - uTime * 0.5) - 0.5)) * 0.25;
  vec3 col = vTint * (0.28 + 0.22 * vUv.y + scan) + vTint * border * 1.8;
  float alpha = 0.42 + border * 0.45;
  col = mix(col, t.rgb * 2.4, t.a);
  alpha = max(alpha, t.a);
  col += vec3(vFlash * 3.0);
  gl_FragColor = vec4(col, alpha);
}
`;

interface Slot {
  row: GateRow | null;
  /** 每条车道的闪光强度，随时间衰减。 */
  flash: number[];
  /** 穿过后的消失进度 0 → 1。 */
  vanish: number;
}

const m = new Matrix4();
const q = new Quaternion();
const p = new Vector3();
const sc = new Vector3();
const tmp = new Color();

/**
 * 答案之门：所有门面文字画在一张 1024² 的离屏画布图集里（每扇门一格），
 * 门面是一个 InstancedMesh + 自定义 shader，门框是另一个 InstancedMesh，共 2 次 draw call。
 */
export class Gates {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlas: CanvasTexture;
  private readonly panels: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private readonly frames: InstancedMesh;
  private readonly aTint: InstancedBufferAttribute;
  private readonly aFlash: InstancedBufferAttribute;
  private readonly slots: Slot[] = [];
  private readonly panelW: number;

  constructor(
    private readonly parent: Group,
    private readonly lanes: number,
    private readonly laneW: number,
  ) {
    this.panelW = laneW * 0.86;
    const count = ROW_SLOTS * lanes;

    this.canvas = document.createElement("canvas");
    this.canvas.width = this.canvas.height = CELL * COLS;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("2d canvas unavailable");
    this.ctx = ctx;
    this.atlas = new CanvasTexture(this.canvas);
    this.atlas.colorSpace = SRGBColorSpace;
    this.atlas.minFilter = LinearMipmapLinearFilter;
    this.atlas.anisotropy = 4;

    const panelGeo = new PlaneGeometry(this.panelW, PANEL_H);
    const aCell = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      aCell[i * 2] = i % COLS;
      aCell[i * 2 + 1] = Math.floor(i / COLS);
    }
    panelGeo.setAttribute("aCell", new InstancedBufferAttribute(aCell, 2));
    this.aTint = new InstancedBufferAttribute(new Float32Array(count * 3), 3);
    this.aFlash = new InstancedBufferAttribute(new Float32Array(count), 1);
    panelGeo.setAttribute("aTint", this.aTint);
    panelGeo.setAttribute("aFlash", this.aFlash);

    const panelMat = new ShaderMaterial({
      vertexShader: PANEL_VERT,
      fragmentShader: PANEL_FRAG,
      uniforms: { uAtlas: { value: this.atlas }, uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });
    this.panels = new InstancedMesh(panelGeo, panelMat, count);

    const w = this.panelW / 2 + 0.08;
    const post = new BoxGeometry(0.14, FRAME_H, 0.14);
    const left = post.clone().translate(-w, FRAME_H / 2, 0);
    const right = post.clone().translate(w, FRAME_H / 2, 0);
    const top = new BoxGeometry(w * 2 + 0.14, 0.16, 0.16).translate(0, FRAME_H, 0);
    const frameGeo = mergeGeometries([left, right, top]);
    this.frames = new InstancedMesh(frameGeo, new MeshBasicMaterial({ color: 0xffffff }), count);
    this.frames.setColorAt(0, tmp.setRGB(1, 1, 1));

    for (const mesh of [this.frames, this.panels]) {
      mesh.frustumCulled = false;
      parent.add(mesh);
    }
    this.panels.renderOrder = 2;

    for (let i = 0; i < ROW_SLOTS; i++) {
      this.slots.push({ row: null, flash: new Array(lanes).fill(0), vanish: 0 });
    }
    this.hideAll();
  }

  /** 新的一排门：分配槽位并重画门面文字。 */
  assign(row: GateRow): void {
    const idx = this.slots.findIndex((s) => s.row === null);
    if (idx < 0) return;
    const slot = this.slots[idx] as Slot;
    slot.row = row;
    slot.vanish = 0;
    slot.flash.fill(0);
    for (let lane = 0; lane < this.lanes; lane++) {
      this.drawCell(idx * this.lanes + lane, qOf(row).options[lane] ?? "");
    }
    this.atlas.needsUpdate = true;
  }

  release(id: number): void {
    const slot = this.slots.find((s) => s.row?.id === id);
    if (slot) slot.row = null;
  }

  /**
   * 穿门结果：选中的门闪光；正确的门画 ✓，选错的门画 ✗。
   * 对错不只靠红绿区分，照顾色弱的孩子。
   */
  mark(row: GateRow, lane: number): void {
    const idx = this.slots.findIndex((s) => s.row?.id === row.id);
    const slot = this.slots[idx];
    if (!slot) return;
    slot.flash[lane] = 1;
    const correct = qOf(row).correct;
    this.drawCell(idx * this.lanes + correct, qOf(row).options[correct] ?? "", "ok");
    if (lane !== correct)
      this.drawCell(idx * this.lanes + lane, qOf(row).options[lane] ?? "", "bad");
    this.atlas.needsUpdate = true;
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

  /** 门排在世界中的 z 坐标。 */
  worldZ(row: GateRow, distance: number): number {
    return -(row.s - distance);
  }

  update(distance: number, dt: number, time: number): void {
    (this.panels.material.uniforms.uTime as { value: number }).value = time;
    for (let si = 0; si < ROW_SLOTS; si++) {
      const slot = this.slots[si] as Slot;
      const row = slot.row;
      for (let lane = 0; lane < this.lanes; lane++) {
        const i = si * this.lanes + lane;
        if (!row) {
          this.hide(i);
          continue;
        }
        const resolved = hitOf(row) >= 0;
        if (resolved) slot.vanish = Math.min(1, slot.vanish + dt * 1.6);
        const f = (slot.flash[lane] ?? 0) * Math.exp(-dt * 5);
        slot.flash[lane] = f;

        const tint = this.tint(row, lane, tmp);
        const fade = 1 - slot.vanish;
        this.aTint.setXYZ(i, tint.r * fade, tint.g * fade, tint.b * fade);
        this.aFlash.setX(i, f);

        const z = this.worldZ(row, distance);
        const grow = resolved && lane === hitOf(row) ? 1 + slot.vanish * 0.6 : 1;
        const scale = slot.vanish >= 1 ? 0 : grow * (1 - slot.vanish * 0.4);
        p.set((lane - (this.lanes - 1) / 2) * this.laneW, PANEL_Y, z);
        sc.set(scale, scale, scale);
        m.compose(p, q, sc);
        this.panels.setMatrixAt(i, m);
        p.y = 0;
        m.compose(p, q, sc);
        this.frames.setMatrixAt(i, m);
        this.frames.setColorAt(i, tint.multiplyScalar(1.6 + f * 2));
      }
    }
    this.panels.instanceMatrix.needsUpdate = true;
    this.frames.instanceMatrix.needsUpdate = true;
    if (this.frames.instanceColor) this.frames.instanceColor.needsUpdate = true;
    this.aTint.needsUpdate = true;
    this.aFlash.needsUpdate = true;
  }

  private tint(row: GateRow, lane: number, out: Color): Color {
    out.copy(LANE_TINTS[lane % LANE_TINTS.length] as Color);
    if (hitOf(row) < 0) return out;
    if (lane === qOf(row).correct) return out.copy(GOOD);
    if (lane === hitOf(row)) return out.copy(BAD);
    return out.multiplyScalar(0.4);
  }

  private hide(i: number): void {
    m.makeScale(0, 0, 0);
    this.panels.setMatrixAt(i, m);
    this.frames.setMatrixAt(i, m);
  }

  private hideAll(): void {
    for (let i = 0; i < ROW_SLOTS * this.lanes; i++) this.hide(i);
  }

  private drawCell(cell: number, text: string, mark?: "ok" | "bad"): void {
    const ctx = this.ctx;
    const x = (cell % COLS) * CELL;
    const y = Math.floor(cell / COLS) * CELL;
    ctx.clearRect(x, y, CELL, CELL);
    let size = 120;
    ctx.font = `bold ${size}px ${FONT_STACK}`;
    while (size > 40 && ctx.measureText(text).width > CELL * 0.82) {
      size -= 8;
      ctx.font = `bold ${size}px ${FONT_STACK}`;
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = size * 0.14;
    ctx.strokeStyle = "rgba(20, 24, 60, 0.85)";
    ctx.strokeText(text, x + CELL / 2, y + CELL / 2);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, x + CELL / 2, y + CELL / 2);
    if (mark) drawMark(ctx, x + CELL - 46, y + 46, mark);
  }
}

/** 右上角的 ✓ / ✗ 标记，用路径绘制，不依赖字体里有没有这两个字符。 */
function drawMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, mark: "ok" | "bad"): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.fillStyle = mark === "ok" ? "#1f9d55" : "#c0392b";
  ctx.fill();
  ctx.lineWidth = 9;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#ffffff";
  ctx.beginPath();
  if (mark === "ok") {
    ctx.moveTo(cx - 16, cy + 1);
    ctx.lineTo(cx - 4, cy + 13);
    ctx.lineTo(cx + 17, cy - 12);
  } else {
    ctx.moveTo(cx - 13, cy - 13);
    ctx.lineTo(cx + 13, cy + 13);
    ctx.moveTo(cx + 13, cy - 13);
    ctx.lineTo(cx - 13, cy + 13);
  }
  ctx.stroke();
  ctx.restore();
}
