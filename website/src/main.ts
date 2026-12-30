import type { Sound } from "./audio/sound.ts";
import { Game } from "./game/game.ts";
import { World } from "./gfx/world.ts";
import { Hud } from "./hud.ts";
import { Input } from "./input.ts";
import { bootGuard, pickTier } from "./perf/boot.ts";
import { Governor } from "./perf/governor.ts";
import { TIERS } from "./perf/tiers.ts";
import { persist, saved } from "./store.ts";
import { Ui } from "./ui.ts";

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

  // ---------- 画质档位 ----------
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

  // ---------- 画面 ----------
  const canvas = document.getElementById("game") as HTMLCanvasElement;
  const world = new World(canvas, tier);
  if (saved.view !== world.rig.view) world.rig.toggle();
  const applySize = () => world.resize(window.innerWidth, window.innerHeight, governor.quality.dpr);
  applySize();
  window.addEventListener("resize", applySize);

  // ---------- 输入、界面、音频 ----------
  const hud = new Hud();
  const input = new Input(canvas);

  // 首次手势里同步创建 AudioContext（iOS 要求），再动态加载音效模块。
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

  const toggleView = () => {
    saved.view = world.rig.toggle();
    persist();
  };
  input.onView = toggleView;
  const viewBtn = document.getElementById("view");
  viewBtn?.addEventListener("click", () => {
    toggleView();
    viewBtn.blur();
  });

  let game: Game;
  const ui = new Ui({
    pickMode: (m) => game.pickMode(m),
    pickSubject: (s) => game.pickSubject(s),
    back: () => game.showMenu(),
    resume: () => game.resume(),
    restart: () => game.restart(),
    menu: () => game.showMenu(),
    again: () => game.restart(),
    modes: () => game.showMenu(),
    pause: () => game.pause(),
    stick: (x) => input.setStick(x),
    toggleVoice: () => {
      saved.voice = !saved.voice;
      persist();
      ui.setVoice(saved.voice);
    },
  });
  ui.setVoice(saved.voice);

  // ?touch=1 在电脑上也显示触屏摇杆和跳跃按钮，方便调试。
  const touch = params.get("touch") === "1" || matchMedia("(pointer: coarse)").matches;
  game = new Game(
    world,
    hud,
    ui,
    input,
    () => sound,
    () => governor.newRun(),
    touch,
  );
  input.onPause = () => game.togglePause();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) game.pause();
  });
  const [leftBtn, rightBtn] = ui.arrowButtons();
  // pointerdown 比 click 少 100ms 左右的延迟，小朋友按下去就有反应。
  leftBtn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    input.pushLane(-1);
  });
  rightBtn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    input.pushLane(1);
  });
  const jumpBtn = ui.jumpButton();
  jumpBtn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    jumpBtn.setPointerCapture(e.pointerId);
    input.setJumpButton(true);
  });
  for (const ev of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    jumpBtn.addEventListener(ev, () => input.setJumpButton(false));
  }

  // ---------- 预热后进入主菜单 ----------
  await world.prewarm(await game.demoEntities());
  document.getElementById("loader")?.setAttribute("hidden", "");
  game.showMenu();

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
      const next = TIERS[q.tier];
      if (next !== tier) {
        tier = next;
        world.setTier(tier);
      }
      applySize();
    }

    game.frame(dt, time);

    const info = world.renderer.info.render;
    hud.showDebug(now, {
      fps,
      frameMs,
      p90: governor.lastP90,
      tier: governor.quality.tier,
      dpr: governor.quality.dpr,
      calls: info.calls,
      triangles: info.triangles,
      view: world.rig.view,
      prewarmMs: world.prewarmMs,
      gpu: world.gpu,
      res: world.drawingBuffer,
    });
  };
  requestAnimationFrame(frame);
}

start().catch((err) => {
  console.error(err);
  showFatal("fatal");
});
