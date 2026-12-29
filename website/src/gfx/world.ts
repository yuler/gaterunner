import {
  AgXToneMapping,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  type Mesh,
  Scene,
  type ShaderMaterial,
  type SphereGeometry,
  SRGBColorSpace,
  WebGLRenderer,
} from "three";
import type { Tier } from "../perf/tiers.ts";
import { LANE_WIDTH, laneX } from "../sim/config.ts";
import type { GateRow } from "../sim/sim.ts";
import { CameraRig } from "./camera.ts";
import { Gates } from "./gates.ts";
import { Sprite } from "./models/sprite.ts";
import { Particles } from "./particles.ts";
import { Post } from "./post.ts";
import { prewarm } from "./ready.ts";
import { bakeEnvironment, createSky, SUN_DIR } from "./sky.ts";
import { Track } from "./track.ts";

const GOOD = new Color(0.5, 1.0, 0.7);
const BAD = new Color(1.0, 0.15, 0.1);
const WHITE = new Color(1, 1, 1);

export interface FrameState {
  dt: number;
  time: number;
  /** 插值后的里程和横向位置。 */
  distance: number;
  x: number;
  speed: number;
  /** 本模式的初速度，用来换算“速度感”。 */
  baseSpeed: number;
}

/**
 * 画面层：场景、相机、后处理。只接收 sim 的结果，不包含任何游戏规则。
 */
export class World {
  readonly renderer: WebGLRenderer;
  readonly rig = new CameraRig();
  readonly gpu: string;
  private readonly scene = new Scene();
  private readonly root = new Group();
  private readonly sky: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly sprite = new Sprite();
  private readonly particles: Particles;
  private readonly post: Post;
  private track: Track;
  private gates: Gates;
  private lanes: number;
  private flash = 0;
  private readonly flashColor = new Color();
  prewarmMs = 0;

  constructor(canvas: HTMLCanvasElement, tier: Tier, lanes: number) {
    const renderer = new WebGLRenderer({
      canvas,
      antialias: false, // MSAA 在场景渲染目标上做
      alpha: false,
      stencil: false,
      powerPreference: "high-performance",
    });
    renderer.toneMapping = AgXToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.autoClear = false; // Bloom 升采样要叠加，手动控制清屏
    renderer.info.autoReset = false;
    renderer.setClearColor(0x000000, 1);
    this.renderer = renderer;

    const gl = renderer.getContext();
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    this.gpu = String(
      dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    );

    const scene = this.scene;
    scene.environment = bakeEnvironment(renderer);
    scene.fog = new Fog(new Color(0.9, 0.7, 0.75), 140, 420);
    this.sky = createSky();
    scene.add(this.sky);
    scene.add(new HemisphereLight(new Color(0.75, 0.8, 1.0), new Color(0.5, 0.4, 0.6), 0.6));
    const sun = new DirectionalLight(new Color(1.0, 0.9, 0.8), 1.6);
    sun.position.copy(SUN_DIR).multiplyScalar(-50).setY(40);
    scene.add(sun);

    scene.add(this.root);
    this.lanes = lanes;
    this.track = new Track(this.root, lanes, LANE_WIDTH);
    this.gates = new Gates(this.root, lanes, LANE_WIDTH);
    this.particles = new Particles(this.root);
    this.particles.setCap(tier.particles);
    scene.add(this.sprite.root);
    this.post = new Post(tier);
  }

  get drawingBuffer(): string {
    const gl = this.renderer.getContext();
    return `${gl.drawingBufferWidth}×${gl.drawingBufferHeight}`;
  }

  /** 换模式时车道数变化，重建跑道和门。材质的着色器程序会被缓存复用，不会重新编译。 */
  setLanes(lanes: number): void {
    if (lanes === this.lanes) {
      this.gates.dispose();
      this.gates = new Gates(this.root, lanes, LANE_WIDTH);
      return;
    }
    this.lanes = lanes;
    this.track.dispose();
    this.gates.dispose();
    this.track = new Track(this.root, lanes, LANE_WIDTH);
    this.gates = new Gates(this.root, lanes, LANE_WIDTH);
  }

  setTier(tier: Tier): void {
    this.post.setTier(tier);
    this.particles.setCap(tier.particles);
  }

  resize(width: number, height: number, dpr: number): void {
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.post.resize(width * dpr, height * dpr);
    this.rig.setAspect(width / height);
  }

  async prewarm(): Promise<void> {
    this.track.update(0);
    this.gates.update(0, 0, 0);
    this.rig.update(0, 0, 0, 0);
    this.prewarmMs = await prewarm(this.renderer, this.scene, this.rig.camera, this.post);
  }

  // ---------- sim 事件 ----------

  assign(row: GateRow): void {
    this.gates.assign(row);
  }

  release(id: number): void {
    this.gates.release(id);
  }

  pass(row: GateRow, lane: number, distance: number): void {
    this.gates.mark(row, lane);
    const z = this.gates.worldZ(row, distance);
    this.particles.burst(laneX(lane, this.lanes), 1.35, z, GOOD, 48);
    this.rig.kick(6);
    this.flash = Math.max(this.flash, 0.25);
    this.flashColor.copy(WHITE);
  }

  wrong(row: GateRow, lane: number): void {
    this.gates.mark(row, lane);
    this.rig.shake(0.12);
    this.flash = 0.55;
    this.flashColor.copy(BAD);
  }

  // ---------- 每帧 ----------

  render(s: FrameState): void {
    const speedN = Math.max(0, (s.speed - s.baseSpeed) / s.baseSpeed);
    this.track.uniforms.uDist.value = s.distance % 1024;
    this.track.uniforms.uSpeed.value = s.speed;
    this.track.update(s.distance);
    this.gates.update(s.distance, s.dt, s.time);
    this.particles.update(s.dt, s.speed, s.time);
    this.sprite.update(s.time, s.dt, s.x, s.speed);
    this.rig.update(s.dt, s.time, s.x, speedN * 14);
    this.sprite.visible = !this.rig.firstPerson;
    this.sky.position.copy(this.rig.camera.position);
    (this.sky.material.uniforms.uTime as { value: number }).value = s.time;

    this.flash *= Math.exp(-s.dt * 5);
    this.renderer.info.reset();
    this.post.render(this.renderer, this.scene, this.rig.camera, {
      speed: Math.min(1, speedN * 1.6),
      time: s.time,
      flashColor: this.flashColor,
      flash: this.flash,
    });
  }
}
