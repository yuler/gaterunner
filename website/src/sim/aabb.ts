/**
 * 跑道平面上的轴对齐包围盒。x 是横向，s 是沿跑道的里程坐标（向前为正）。
 * 车道离散、门是平面，碰撞只需要这一种形状。
 */
export interface Box {
  minX: number;
  maxX: number;
  minS: number;
  maxS: number;
}

export function box(cx: number, cs: number, hx: number, hs: number): Box {
  return { minX: cx - hx, maxX: cx + hx, minS: cs - hs, maxS: cs + hs };
}

/** 从 s0 移动到 s1 的过程中扫过的包围盒，避免高速时穿透薄门。 */
export function swept(cx: number, hx: number, s0: number, s1: number, hs: number): Box {
  return {
    minX: cx - hx,
    maxX: cx + hx,
    minS: Math.min(s0, s1) - hs,
    maxS: Math.max(s0, s1) + hs,
  };
}

/** 两盒是否相交。只接触边界不算相交。 */
export function overlaps(a: Box, b: Box): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minS < b.maxS && a.maxS > b.minS;
}

/** X 方向的重叠宽度，不相交时为 0。用于判断主角“更多地”穿过了哪扇门。 */
export function overlapX(a: Box, b: Box): number {
  return Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
}
