import type { View } from "./gfx/camera.ts";

/** localStorage 读写。隐私模式或存储被禁用时静默降级为内存。 */
const KEY = "gr.v1";

export interface Best {
  score: number;
  correct: number;
  total: number;
}

export interface Saved {
  view: View;
  voice: boolean;
  best: Record<string, Best>;
}

const DEFAULTS: Saved = { view: "bird", voice: true, best: {} };

function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const v = JSON.parse(raw) as Partial<Saved>;
    return {
      view: v.view === "fpv" ? "fpv" : "bird",
      voice: v.voice !== false,
      best: v.best && typeof v.best === "object" ? v.best : {},
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export const saved: Saved = load();

export function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // 存不下也不影响游戏。
  }
}

/** 记录成绩；刷新纪录时返回 true。 */
export function recordBest(key: string, b: Best): boolean {
  const prev = saved.best[key];
  const better =
    !prev || b.score > prev.score || (b.score === prev.score && b.correct > prev.correct);
  if (better) {
    saved.best[key] = b;
    persist();
  }
  return better;
}
