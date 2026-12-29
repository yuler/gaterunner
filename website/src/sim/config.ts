/** 固定步长：60Hz。sim 内所有时间都以 STEP 为单位推进。 */
export const STEP = 1 / 60;
/** 单帧最多追赶的步数，防止卡顿后“死亡螺旋”。 */
export const MAX_STEPS = 5;

export const LANE_WIDTH = 2.4;
/** 切道横移速度（米/秒）。 */
export const LANE_SWITCH_SPEED = 16;

export const BASE_SPEED = 14;
export const BOOST_MULT = 1.6;
/** 速度向目标值收敛的速率（1/秒）。 */
export const SPEED_RESPONSE = 4;

export const ROW_SPACING = 60;
export const FIRST_ROW_AT = 60;
/** 在主角前方多远处生成门。 */
export const SPAWN_AHEAD = 180;
/** 门在主角身后多远时回收。 */
export const DESPAWN_BEHIND = 20;

export const PLAYER_HALF_X = 0.45;
export const PLAYER_HALF_Z = 0.35;
export const GATE_HALF_DEPTH = 0.1;

/** 穿错门：减速倍率与持续时间。 */
export const WRONG_SLOW_FACTOR = 0.55;
export const WRONG_SLOW_TIME = 0.8;

/** 车道中心的 X 坐标，车道 0 在最左边。 */
export function laneX(lane: number, lanes: number): number {
  return (lane - (lanes - 1) / 2) * LANE_WIDTH;
}
