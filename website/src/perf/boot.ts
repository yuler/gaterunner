import { isTierName, type TierName } from "./tiers.ts";

const ALIVE_KEY = "gr.alive";
const CRASH_KEY = "gr.crashes";

/**
 * 崩溃兜底：页面运行期间 sessionStorage 里标记 alive=1，正常离开（pagehide）时清掉。
 * 如果启动时发现 alive 仍是 1，说明上次是异常退出（常见于移动端内存不足被杀后重载）。
 */
export function bootGuard(storage: Storage, target: Window): { crashes: number } {
  let crashes = Number(storage.getItem(CRASH_KEY) ?? 0) || 0;
  if (storage.getItem(ALIVE_KEY) === "1") {
    crashes++;
    storage.setItem(CRASH_KEY, String(crashes));
  }
  storage.setItem(ALIVE_KEY, "1");
  target.addEventListener("pagehide", () => storage.setItem(ALIVE_KEY, "0"));
  target.addEventListener("pageshow", () => storage.setItem(ALIVE_KEY, "1"));
  return { crashes };
}

export interface TierHints {
  /** URL 上的 ?tier= 覆盖值。 */
  override: string | null;
  crashes: number;
  coarsePointer: boolean;
  cores: number;
  /** navigator.deviceMemory，部分浏览器不支持。 */
  memoryGb: number | undefined;
}

export function pickTier(h: TierHints): TierName {
  if (isTierName(h.override)) return h.override;
  if (h.crashes > 0) return "lite";
  if (h.memoryGb !== undefined && h.memoryGb <= 2) return "lite";
  if (h.coarsePointer || h.cores <= 4) return "mid";
  return "high";
}
