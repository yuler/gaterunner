/**
 * 手感参数，全部集中在这里，方便调。单位：米、秒。
 * 对照 docs/REFERENCE.md：参考站 STEP=1/120，横向 acc 30 / brake 20，跳跃 6.4 / 重力 10.24。
 * 我们的跑道更宽、速度更快，横向和重力都更“快”，并加了土狼时间和跳跃缓冲。
 */

/** 固定步长：120Hz。 */
export const STEP = 1 / 120;
/** 单帧最多追赶的步数。 */
export const MAX_STEPS = 10;

// ---------- 跑道 ----------
/** 跑道半宽（总宽 12 米）。 */
export const TRACK_HALF = 6;
/** 关底大门和幼儿模式的车道：3 条，每条 4 米。 */
export const LANES = 3;
export const LANE_W = 4;

export function laneX(lane: number): number {
  return (lane - (LANES - 1) / 2) * LANE_W;
}

/** 横坐标 → 所在车道。 */
export function laneOf(x: number): number {
  return Math.min(LANES - 1, Math.max(0, Math.round(x / LANE_W + (LANES - 1) / 2)));
}

// ---------- 横向 ----------
/** 键盘满舵时的横向速度。 */
export const SIDE_SPEED = 9;
/** 横向加速度（同向加速）与刹车（减速或反向）。 */
export const SIDE_ACC = 70;
export const SIDE_BRAKE = 55;
/** 空中横向控制比例。 */
export const AIR_CONTROL = 0.6;
/** 跟随目标位置（触屏拖动、幼儿车道）时的比例增益和速度上限倍数。 */
export const FOLLOW_GAIN = 10;
export const FOLLOW_MAX = 1.4;
/** 风团对横向目标速度的推力。 */
export const WIND_PUSH = 5;

// ---------- 纵向 ----------
export const GRAVITY = 26;
export const JUMP_V = 9;
/** 下落时重力倍数：落地更干脆。 */
export const FALL_MULT = 1.6;
/** 上升途中松开跳跃键时的重力倍数：小跳。 */
export const CUT_MULT = 2.6;
/** 土狼时间：离地后仍可起跳的时长。 */
export const COYOTE = 0.1;
/** 跳跃缓冲：落地前提前按跳也算数。 */
export const JUMP_BUFFER = 0.12;
/** 弹弹云的弹起速度（最高约 4.3 米）。 */
export const BOUNCE_V = 15;

// ---------- 向前 ----------
/** 速度向目标收敛的速率：加速慢、减速快。 */
export const SPEED_UP = 2.5;
export const SPEED_DOWN = 9;
/** 彩虹加速倍率、绊倒减速倍率与时长。 */
export const BOOST_MULT = 1.45;
export const STUMBLE_MULT = 0.45;
export const STUMBLE_T = 0.6;
/** 彩虹桥离开后加速还能持续的时间。 */
export const RAINBOW_LINGER = 0.6;

// ---------- 角色碰撞体 ----------
export const PLAYER_HX = 0.4;
export const PLAYER_HS = 0.35;
export const PLAYER_H = 1.0;

// ---------- 计分 ----------
export const STAR_POINTS = 1;
/** 星星连击：每 10 连击倍率 +0.5，最高 3 倍。 */
export const COMBO_STEP = 10;
export const MAX_COMBO_MULT = 3;
export const BUBBLE_POINTS = 20;
export const GATE_POINTS = 100;
/** 快答奖励：5 秒内答对额外加分和星星。 */
export const GATE_FAST_LIMIT = 5;
export const GATE_FAST_BONUS = 50;
export const GATE_FAST_STARS = 5;
export const GATE_BOOST_T = 3;
/** 答错后的“乌云绊倒”减速时长（秒）。 */
export const GATE_WRONG_STUMBLE_T = 1.5;
/** 距大门多远时开始平滑减速、距大门多远时停住弹题。 */
export const GATE_BRAKE_DIST = 18;
export const GATE_TRIGGER_DIST = 5.5;
/** 大门前后的无障碍安全区长度（米）。 */
export const GATE_SAFE_BEFORE = 26;
export const GATE_SAFE_AFTER = 28;

// ---------- 道具与新机关 ----------
export const MAGNET_T = 8;
/** 磁铁吸附范围（横向和纵向半径）。 */
export const MAGNET_R = 3.2;
export const DOUBLE_T = 10;
export const ROCKET_T = 3.5;
export const ROCKET_MULT = 1.7;
export const ROCKET_GRACE_T = 0.6;
export const ROCKET_SMASH_POINTS = 15;
export const ROCKET_SMASH_STARS = 2;
export const FEATHER_T = 10;
/** 羽毛滑翔时的最大下落速度（m/s，向下为负）。 */
export const FEATHER_MAX_FALL = -2.6;
export const BIGSTAR_POINTS = 50;
export const BIGSTAR_STARS = 5;
export const CHEST_POINTS = 30;
export const CHEST_STARS = 10;
export const RING_POINTS = 25;
export const RING_BOOST_T = 1.8;

/** 间歇落雷周期（秒）：0..2.0 安全，2.0..2.7 预警，2.7..3.2 落雷。 */
export const LIGHTNING_CYCLE = 3.2;
export const LIGHTNING_WARN_START = 2.0;
export const LIGHTNING_STRIKE_START = 2.7;

export function comboMult(combo: number): number {
  return Math.min(MAX_COMBO_MULT, 1 + Math.floor(combo / COMBO_STEP) * 0.5);
}

/** 答题星门槛：约 75%（3 题对≥2，4 题对≥3，5 题对≥4，6 题对≥5）。 */
export function quizStarRequired(total: number): number {
  if (total <= 0) return 0;
  return Math.max(1, Math.round(total * 0.75));
}
