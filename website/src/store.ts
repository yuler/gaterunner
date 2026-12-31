import type { View } from "./gfx/camera.ts";

/** localStorage 读写。隐私模式或存储被禁用时静默降级为内存。 */
const KEY = "gr.v1";

export interface Best {
  score: number;
  correct: number;
  total: number;
}

export interface LevelProgress {
  stars: 0 | 1 | 2 | 3;
  bestScore: number;
  cleared: boolean;
  quizOk: boolean;
  allBigStars: boolean;
}

export interface Saved {
  view: View;
  voice: boolean;
  best: Record<string, Best>;
  unlocked: Record<string, number>;
  levels: Record<string, LevelProgress>;
}

const DEFAULTS: Saved = {
  view: "bird",
  voice: true,
  best: {},
  unlocked: { kid: 1, g4: 1 },
  levels: {},
};

function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const v = JSON.parse(raw) as Partial<Saved>;
    return {
      view: v.view === "fpv" ? "fpv" : "bird",
      voice: v.voice !== false,
      best: v.best && typeof v.best === "object" ? v.best : {},
      unlocked:
        v.unlocked && typeof v.unlocked === "object"
          ? { kid: 1, g4: 1, ...v.unlocked }
          : { kid: 1, g4: 1 },
      levels: v.levels && typeof v.levels === "object" ? v.levels : {},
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

export function levelKey(mode: string, levelId: number): string {
  return `${mode}:${levelId}`;
}

export function unlockedLevel(mode: string): number {
  return Math.max(1, saved.unlocked[mode] ?? 1);
}

export function levelProgress(mode: string, levelId: number): LevelProgress | undefined {
  return saved.levels[levelKey(mode, levelId)];
}

export function totalStarsForMode(mode: string, maxLevels = 6): number {
  let sum = 0;
  for (let i = 1; i <= maxLevels; i++) {
    sum += saved.levels[levelKey(mode, i)]?.stars ?? 0;
  }
  return sum;
}

/** 记录单关通关成绩并解锁下一关。 */
export function recordLevelResult(
  mode: string,
  levelId: number,
  maxLevels: number,
  res: {
    score: number;
    stars: 0 | 1 | 2 | 3;
    cleared: boolean;
    quizOk: boolean;
    allBigStars: boolean;
  },
): { record: boolean; newlyUnlocked: boolean } {
  const k = levelKey(mode, levelId);
  const prev = saved.levels[k];
  const record = !prev || res.score > prev.bestScore;
  saved.levels[k] = {
    stars: Math.max(prev?.stars ?? 0, res.stars) as 0 | 1 | 2 | 3,
    bestScore: Math.max(prev?.bestScore ?? 0, res.score),
    cleared: Boolean(prev?.cleared || res.cleared),
    quizOk: Boolean(prev?.quizOk || res.quizOk),
    allBigStars: Boolean(prev?.allBigStars || res.allBigStars),
  };
  let newlyUnlocked = false;
  if (res.cleared && levelId < maxLevels) {
    const cur = unlockedLevel(mode);
    if (levelId + 1 > cur) {
      saved.unlocked[mode] = levelId + 1;
      newlyUnlocked = true;
    }
  }
  persist();
  return { record, newlyUnlocked };
}
