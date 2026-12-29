import {
  AgXToneMapping,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from "three";
import type { Sound } from "./audio/sound.ts";
import { CameraRig } from "./gfx/camera.ts";
import { Gates } from "./gfx/gates.ts";
import { Sprite } from "./gfx/models/sprite.ts";
import { Particles } from "./gfx/particles.ts";
import { Post } from "./gfx/post.ts";
import { prewarm } from "./gfx/ready.ts";
import { bakeEnvironment, createSky, SUN_DIR } from "./gfx/sky.ts";
import { Track } from "./gfx/track.ts";
import { Hud } from "./hud.ts";
import { Input } from "./input.ts";
import { bootGuard, pickTier } from "./perf/boot.ts";
import { Governor } from "./perf/governor.ts";
import { TIERS } from "./perf/tiers.ts";
import { BASE_SPEED, LANE_WIDTH, laneX } from "./sim/config.ts";
import { FixedLoop } from "./sim/loop.ts";
import { Sim, type SimEvent } from "./sim/sim.ts";

const LANES = 3;
const GOOD = new Color(0.5, 1.0, 0.7);
const BAD = new Color(1.0, 0.15, 0.1);
const WHITE = new Color(1, 1, 1);

function showFatal(id: string): void {
  document.getElementById("loader")?.setAttribute("hidden", "");
  document.getElementById(id)?.removeAttribute("hidden");
}

function hasWebGL2(): boolean {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

async function start(): Promise<void> {
  if (!hasWebGL2()) {
    showFatal("nogl");
    return;
  }

  const params = new URLSearchParams(location.search);
  const { crashes } = bootGuard(sessionStorage, window);
  const nav = navigator as Navigator & { deviceMemory?: number };
  const initialTier = pickTier({
    override: params.get("tier"),
    crashes,
    coarsePointer: matchMedia("(pointer: coarse)").matches,
    cores: navigator.hardwareConcurrency ?? 4,
    memoryGb: nav.deviceMemory,
  });
  const governor = new Governor(initialTier, { deviceDpr: window.devicePixelRatio || 1 });
  let tier = TIERS[governor.quality.tier];

  const canvas = document.getElementById("game") as HTMLCanvasElement;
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
  renderer.autoClear = false; // 后处理里 Bloom 升采样要叠加，手动控制清屏
  renderer.info.autoReset = false;
  renderer.setClearColor(0x000000, 1);

  const gl = renderer.getContext();
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = String(
    dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
  );

  // ---------- 场景 ----------
  const scene = new Scene();
  scene.environment = bakeEnvironment(renderer);
  scene.fog = new Fog(new Color(0.9, 0.7, 0.75), 140, 420);
  const sky = createSky();
  scene.add(sky);
  scene.add(new HemisphereLight(new Color(0.75, 0.8, 1.0), new Color(0.5, 0.4, 0.6), 0.6));
  const sun = new DirectionalLight(new Color(1.0, 0.9, 0.8), 1.6);
  sun.position.copy(SUN_DIR).multiplyScalar(-50).setY(40);
  scene.add(sun);

  const world = new Group();
  scene.add(world);
  const track = new Track(world, LANES, LANE_WIDTH);
  const gates = new Gates(world, LANES, LANE_WIDTH);
  const particles = new Particles(world);
  particles.setCap(tier.particles);
  const sprite = new Sprite();
  scene.add(sprite.root);
  const rig = new CameraRig();
  const post = new Post(tier);

  const hud = new Hud();
  const input = new Input(canvas);

  // ---------- 尺寸与画质 ----------
  const applySize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = governor.quality.dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    post.resize(w * dpr, h * dpr);
    rig.setAspect(w / h);
  };
  applySize();
  window.addEventListener("resize", applySize);

  // ---------- 题库与 sim ----------
  // 题库按需加载，正式版按模式拆成多个块。
  const { placeholder } = await import("./questions/placeholder.ts");
  const sim = new Sim({
    seed: (Date.now() & 0x7fffffff) >>> 0,
    lanes: LANES,
    questions: placeholder,
  });
  const loop = new FixedLoop();

  // ---------- 音频：首次手势后同步创建 AudioContext，再动态加载音效模块 ----------
  let sound: Sound | null = null;
  input.onFirstGesture = () => {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    void ctx.resume();
    import("./audio/sound.ts").then((m) => {
      sound = new m.Sound(ctx);
    });
  };
  input.onView = () => rig.toggle();
  const viewBtn = document.getElementById("view");
  viewBtn?.addEventListener("click", () => {
    rig.toggle();
    viewBtn.blur();
  });

  // ---------- 事件：sim → 画面 / 音频 ----------
  let flash = 0;
  const flashColor = new Color();
  const handle = (e: SimEvent, distance: number) => {
    switch (e.type) {
      case "rowSpawn":
        gates.assign(e.row);
        break;
      case "rowDespawn":
        gates.release(e.id);
        break;
      case "rowActive":
        hud.setQuestion(e.row.q.prompt);
        break;
      case "laneChange":
        sound?.whoosh(e.dir);
        break;
      case "gatePass": {
        gates.mark(e.row, e.lane);
        const z = gates.worldZ(e.row, distance);
        particles.burst(laneX(e.lane, LANES), 1.35, z, GOOD, 48);
        rig.kick(6);
        flash = 0.25;
        flashColor.copy(WHITE);
        hud.setScore(sim.score, sim.streak);
        break;
      }
      case "gateWrong":
        gates.mark(e.row, e.lane);
        rig.shake(0.12);
        flash = 0.55;
        flashColor.copy(BAD);
        hud.setScore(sim.score, sim.streak);
        break;
    }
  };

  // ---------- 预热 ----------
  track.update(0);
  for (const e of sim.events.splice(0)) handle(e, 0);
  gates.update(0, 0, 0);
  rig.update(0, 0, sim.player.x, 0);
  const prewarmMs = await prewarm(renderer, scene, rig.camera, post);
  document.getElementById("loader")?.setAttribute("hidden", "");

  // ---------- 主循环 ----------
  let last = performance.now();
  let time = 0;
  let fps = 60;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const frameMs = now - last;
    last = now;
    const dt = Math.min(frameMs / 1000, 0.25);
    time += dt;
    fps += (1000 / Math.max(frameMs, 1) - fps) * 0.05;

    const q = governor.sample(frameMs, now);
    if (q) {
      const nextTier = TIERS[q.tier];
      if (nextTier !== tier) {
        tier = nextTier;
        post.setTier(tier);
        particles.setCap(tier.particles);
      }
      applySize();
    }

    const steps = loop.advance(dt);
    for (let i = 0; i < steps; i++) sim.step({ move: input.takeMove(), boost: input.boost });

    const a = loop.alpha;
    const distance = sim.prevDistance + (sim.distance - sim.prevDistance) * a;
    const x = sim.player.prevX + (sim.player.x - sim.player.prevX) * a;
    for (const e of sim.events.splice(0)) handle(e, distance);

    const speedN = Math.max(0, (sim.speed - BASE_SPEED) / BASE_SPEED);
    track.uniforms.uDist.value = distance % 1024;
    track.uniforms.uSpeed.value = sim.speed;
    track.update(distance);
    gates.update(distance, dt, time);
    particles.update(dt, sim.speed, time);
    sprite.update(time, dt, x, sim.speed);
    rig.update(dt, time, x, speedN * 14);
    sprite.visible = !rig.firstPerson;
    sky.position.copy(rig.camera.position);
    (sky.material.uniforms.uTime as { value: number }).value = time;

    flash *= Math.exp(-dt * 5);
    renderer.info.reset();
    post.render(renderer, scene, rig.camera, {
      speed: Math.min(1, speedN * 1.6),
      time,
      flashColor,
      flash,
    });

    hud.showDebug(now, {
      fps,
      frameMs,
      p90: governor.lastP90,
      tier: governor.quality.tier,
      dpr: governor.quality.dpr,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      view: rig.view,
      prewarmMs,
      gpu,
      res: `${gl.drawingBufferWidth}×${gl.drawingBufferHeight}`,
    });
  };
  requestAnimationFrame(frame);
}

start().catch((err) => {
  console.error(err);
  showFatal("fatal");
});
