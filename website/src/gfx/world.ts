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
import type { Entity } from "../sim/entities.ts";
import type { LevelTheme } from "../sim/levels.ts";
import { LANE_W, LANES } from "../sim/tuning.ts";
import { CameraRig } from "./camera.ts";
import { Gates } from "./gates.ts";
import { Sprite } from "./models/sprite.ts";
import { Particles } from "./particles.ts";
import { Post } from "./post.ts";
import { Props } from "./props.ts";
import { prewarm } from "./ready.ts";
import { Scenery } from "./scenery.ts";
import { applySkyTheme, bakeEnvironment, createSky, SUN_DIR } from "./sky.ts";
import { Track } from "./track.ts";

const GOLD = new Color(1.0, 0.8, 0.25);
const GOOD = new Color(0.5, 1.0, 0.7);
const BAD = new Color(1.0, 0.15, 0.1);
const GREY = new Color(0.5, 0.5, 0.6);
const CYAN = new Color(0.4, 1.0, 1.4);
const ORANGE = new Color(1.4, 0.55, 0.15);
const MINT = new Color(0.4, 1.25, 0.8);
const PINK = new Color(1.4, 0.4, 0.55);
const WHITE = new Color(1, 1, 1);

export interface FrameState {
  dt: number;
  time: number;
  simTime: number;
  /** 插值后的里程、横向位置、高度。 */
  distance: number;
  x: number;
  y: number;
  vy: number;
  grounded: boolean;
  speed: number;
  /** 本模式的起始速度，用来换算“速度感”。 */
  baseSpeed: number;
  shield: boolean;
  boosting: boolean;
  rocket: boolean;
  feather: boolean;
  gliding: boolean;
  /** 0..1 赛道进度比例（用于三段空域景物切换）。 */
  progress: number;
  combo: number;
  entities: readonly Entity[];
}

/**
 * 画面层：场景、相机、后处理。只接收 sim 的结果和事件，不包含任何游戏规则。
 */
export class World {
  readonly renderer: WebGLRenderer;
  readonly rig = new CameraRig();
  readonly gpu: string;
  private readonly scene = new Scene();
  private readonly root = new Group();
  private readonly sky: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly fog: Fog;
  private readonly sprite = new Sprite();
  private readonly particles: Particles;
  private readonly props: Props;
  private readonly post: Post;
  private readonly track: Track;
  private readonly scenery: Scenery;
  private gates: Gates;
  private quizFocus = false;
  private flash = 0;
  private readonly flashColor = new Color();
  private time = 0;
  prewarmMs = 0;

  constructor(canvas: HTMLCanvasElement, tier: Tier) {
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
    this.fog = new Fog(new Color(0.9, 0.7, 0.75), 140, 420);
    scene.fog = this.fog;
    this.sky = createSky();
    scene.add(this.sky);
    scene.add(new HemisphereLight(new Color(0.75, 0.8, 1.0), new Color(0.5, 0.4, 0.6), 0.6));
    const sun = new DirectionalLight(new Color(1.0, 0.9, 0.8), 1.6);
    sun.position.copy(SUN_DIR).multiplyScalar(-50).setY(40);
    scene.add(sun);

    scene.add(this.root);
    this.track = new Track(this.root, LANES, LANE_W);
    this.scenery = new Scenery(this.root, this.track.halfW, tier.name);
    this.gates = new Gates(this.root, LANES, LANE_W);
    this.props = new Props(this.root);
    this.particles = new Particles(this.root);
    this.particles.setCap(tier.particles);
    scene.add(this.sprite.root);
    this.post = new Post(tier);
  }

  get drawingBuffer(): string {
    const gl = this.renderer.getContext();
    return `${gl.drawingBufferWidth}×${gl.drawingBufferHeight}`;
  }

  /** 应用关卡视觉主题（天空、雾色、护栏霓虹）。 */
  setTheme(theme: LevelTheme): void {
    applySkyTheme(this.sky, theme);
    this.fog.color.setRGB(...theme.fog);
    this.track.setRailColor(theme.rail);
  }

  /** 新的一局：清掉上一局的门和文字图集。 */
  newRun(): void {
    this.gates.dispose();
    this.gates = new Gates(this.root, LANES, LANE_W);
    this.props.reset();
  }

  setTier(tier: Tier): void {
    this.post.setTier(tier);
    this.particles.setCap(tier.particles);
    this.scenery.setTier(tier.name);
  }

  resize(width: number, height: number, dpr: number): void {
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.post.resize(width * dpr, height * dpr);
    this.rig.setAspect(width / height);
  }

  async prewarm(entities: readonly Entity[]): Promise<void> {
    this.track.update(0);
    this.scenery.prewarm();
    this.props.update(entities, 0, 0, 0, 0);
    this.gates.update(0, 0, 0);
    this.rig.update(0, 0, 0, 0, 0);
    this.prewarmMs = await prewarm(this.renderer, this.scene, this.rig.camera, this.post);
  }

  // ---------- sim 事件 → 画面反馈 ----------

  star(e: Entity, distance: number, combo: number): void {
    const n = combo > 20 ? 10 : 6;
    this.particles.burst(e.x, e.y + 0.45, -(e.s - distance), GOLD, n);
  }

  bigStar(e: Entity, distance: number): void {
    const z = -(e.s - distance);
    this.particles.burst(e.x, e.y + 0.85, z, GOLD, 48);
    this.particles.burst(e.x, e.y + 1.1, z, WHITE, 18);
    this.rig.kick(7);
    this.pulse(GOLD, 0.35);
  }

  chest(e: Entity, distance: number): void {
    const z = -(e.s - distance);
    this.particles.burst(e.x, e.y + 0.8, z, GOLD, 42);
    this.particles.burst(e.x, e.y + 0.9, z, PINK, 24);
    this.rig.kick(6);
    this.pulse(GOLD, 0.28);
  }

  ring(e: Entity, distance: number): void {
    const z = -(e.s - distance);
    this.particles.burst(e.x, e.y + 1.35, z, CYAN, 36);
    this.rig.kick(8);
    this.pulse(CYAN, 0.22);
  }

  smash(e: Entity, distance: number): void {
    const z = -(e.s - distance);
    this.particles.burst(e.x, 1.0, z, ORANGE, 36);
    this.particles.burst(e.x, 1.2, z, GOLD, 16);
    this.rig.shake(0.08);
    this.pulse(ORANGE, 0.2);
  }

  bubbleGood(e: Entity, distance: number): void {
    this.particles.burst(e.x, e.y + 0.8, -(e.s - distance), GOOD, 36);
    this.particles.burst(e.x, e.y + 1.6, -(e.s - distance), GOLD, 24);
    this.rig.kick(4);
    this.pulse(WHITE, 0.2);
  }

  bubbleBad(e: Entity, distance: number): void {
    this.particles.burst(e.x, e.y + 0.8, -(e.s - distance), GREY, 20);
    this.rig.shake(0.05);
  }

  hit(e: Entity, distance: number): void {
    this.particles.burst(e.x, 0.8, -(e.s - distance), GREY, 30);
    this.sprite.stumble();
    this.rig.shake(0.16);
    this.pulse(BAD, 0.5);
  }

  shieldBreak(e: Entity, distance: number): void {
    this.particles.burst(e.x, 0.8, -(e.s - distance), CYAN, 40);
    this.rig.shake(0.06);
    this.pulse(CYAN, 0.3);
  }

  bounce(e: Entity): void {
    this.props.bounced(e, this.time);
    this.rig.kick(5);
  }

  land(impact: number): void {
    this.sprite.land(impact);
    if (impact > 12) this.rig.shake(0.05);
  }

  power(e: Entity, distance: number): void {
    let c = CYAN;
    if (e.power === "magnet") c = PINK;
    else if (e.power === "double") c = GOLD;
    else if (e.power === "rocket") c = ORANGE;
    else if (e.power === "feather") c = MINT;
    this.particles.burst(e.x, e.y + 0.6, -(e.s - distance), c, 32);
    this.pulse(c, 0.25);
  }

  boost(): void {
    this.rig.kick(7);
  }

  setQuizFocus(on: boolean): void {
    this.quizFocus = on;
    this.rig.setFocus(on);
  }

  gateAhead(e: Entity): void {
    this.gates.assign(e);
  }

  gatePass(e: Entity, distance: number): void {
    this.gates.mark(e, true);
    const z = -(e.s - distance);
    this.particles.burst(0, 2.2, z, GOLD, 52);
    this.particles.burst(-2.4, 2.0, z, GOOD, 24);
    this.particles.burst(2.4, 2.0, z, CYAN, 24);
    this.rig.kick(10);
    this.pulse(GOLD, 0.35);
  }

  gateWrong(e: Entity, distance: number): void {
    this.gates.mark(e, false);
    const z = -(e.s - distance);
    this.particles.burst(0, 2.4, z, GREY, 40);
    this.particles.burst(0, 2.6, z, BAD, 24);
    this.sprite.stumble();
    this.rig.shake(0.2);
    this.pulse(BAD, 0.55);
  }

  gateGone(e: Entity): void {
    this.gates.release(e.id);
  }

  private pulse(c: Color, amount: number): void {
    this.flash = Math.max(this.flash, amount);
    this.flashColor.copy(c);
  }

  // ---------- 每帧 ----------

  render(s: FrameState): void {
    this.time = s.time;
    const speedN = Math.max(0, (s.speed - s.baseSpeed) / Math.max(1, s.baseSpeed));
    this.track.uniforms.uDist.value = s.distance % 1024;
    this.track.uniforms.uSpeed.value = s.speed;
    this.track.update(s.distance);
    this.scenery.update({
      dt: s.dt,
      distance: s.distance,
      progress: s.progress,
      speed: s.speed,
      boosting: s.boosting || s.rocket,
      combo: s.combo,
      quizFocus: this.quizFocus,
    });
    this.props.update(s.entities, s.distance, s.time, s.simTime, s.dt);
    this.gates.update(s.distance, s.dt, s.time);
    this.particles.update(s.dt, s.speed, s.time);
    this.sprite.update(s);
    this.rig.update(
      s.dt,
      s.time,
      s.x,
      s.y,
      speedN * 10 + (s.boosting ? 6 : 0) + (s.rocket ? 10 : 0),
    );
    this.sprite.visible = !this.rig.firstPerson;
    this.sky.position.copy(this.rig.camera.position);
    (this.sky.material.uniforms.uTime as { value: number }).value = s.time;

    this.flash *= Math.exp(-s.dt * 5);
    this.renderer.info.reset();
    this.post.render(this.renderer, this.scene, this.rig.camera, {
      speed: Math.min(1, speedN * 1.2 + (s.boosting ? 0.6 : 0) + (s.rocket ? 0.9 : 0)),
      time: s.time,
      flashColor: this.flashColor,
      flash: this.flash,
    });
  }
}
