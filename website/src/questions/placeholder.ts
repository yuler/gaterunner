import { type Rand, randInt, shuffle } from "../sim/rng.ts";
import type { Question, QuestionSource } from "../sim/sim.ts";

/**
 * 骨架阶段的占位题库：口算和识词交替出现，用来验证中文门面绘制和判题链路。
 * 正式题库在玩法阶段按模式拆分并动态加载。
 */
const WORDS = ["苹果", "香蕉", "西瓜", "葡萄", "草莓", "小猫", "小狗", "白云", "太阳", "月亮"];

function pick(rand: Rand, lanes: number, answer: string, pool: string[]): Question {
  const options = [answer];
  const rest = shuffle(
    rand,
    pool.filter((w) => w !== answer),
  );
  for (const w of rest) {
    if (options.length >= lanes) break;
    options.push(w);
  }
  shuffle(rand, options);
  return { prompt: "", options, correct: options.indexOf(answer) };
}

function arithmetic(rand: Rand, lanes: number): Question {
  const a = 2 + randInt(rand, 18);
  const b = 1 + randInt(rand, 9);
  const plus = rand() < 0.6 || a <= b;
  const answer = plus ? a + b : a - b;
  const pool = new Set<string>();
  for (const d of [1, -1, 2, -2, 10, -10]) {
    const v = answer + d;
    if (v >= 0) pool.add(String(v));
  }
  const q = pick(rand, lanes, String(answer), [...pool]);
  q.prompt = `${a} ${plus ? "+" : "−"} ${b} = ?`;
  return q;
}

function word(rand: Rand, lanes: number): Question {
  const answer = WORDS[randInt(rand, WORDS.length)] as string;
  const q = pick(rand, lanes, answer, WORDS);
  q.prompt = `哪扇门是「${answer}」？`;
  return q;
}

export const placeholder: QuestionSource = {
  next(rand, lanes) {
    return rand() < 0.5 ? arithmetic(rand, lanes) : word(rand, lanes);
  },
};
