/**
 * 赛道空间的轴对齐包围盒：x 横向，s 沿跑道里程（向前为正），y 高度（向上为正）。
 */
export interface Box {
  minX: number;
  maxX: number;
  minS: number;
  maxS: number;
  minY: number;
  maxY: number;
}

/** 中心 (x, s)、底部高度 y、半宽 hx、半深 hs、高 h。 */
export function box(x: number, s: number, y: number, hx: number, hs: number, h: number): Box {
  return { minX: x - hx, maxX: x + hx, minS: s - hs, maxS: s + hs, minY: y, maxY: y + h };
}

/** 一步内从 s0 移动到 s1 扫过的盒子，避免高速穿透薄物体。 */
export function swept(
  x: number,
  s0: number,
  s1: number,
  y: number,
  hx: number,
  hs: number,
  h: number,
): Box {
  return {
    minX: x - hx,
    maxX: x + hx,
    minS: Math.min(s0, s1) - hs,
    maxS: Math.max(s0, s1) + hs,
    minY: y,
    maxY: y + h,
  };
}

/** 是否相交。只接触边界不算。 */
export function overlaps(a: Box, b: Box): boolean {
  return (
    a.minX < b.maxX &&
    a.maxX > b.minX &&
    a.minS < b.maxS &&
    a.maxS > b.minS &&
    a.minY < b.maxY &&
    a.maxY > b.minY
  );
}
