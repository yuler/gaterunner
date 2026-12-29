import type { ModeId, Subject } from "../game/modes.ts";
import type { Content, Question, Rule } from "../sim/content.ts";
import { type Rand, randInt, shuffle } from "../sim/rng.ts";

/**
 * 原型阶段的占位题目。第 3 步会换成仓库根目录 questions/ 下的 JSON 题库。
 */

const pickN = <T>(rand: Rand, list: readonly T[], n: number): T[] =>
  shuffle(rand, [...list]).slice(0, n);

// ---------- 题目段规则 ----------

const KID_RULES: Rule[] = [
  {
    prompt: "吃小动物！",
    good: ["小猫", "小狗", "小鸟", "小兔", "小鱼"],
    bad: ["苹果", "汽车", "太阳", "雨伞", "书包"],
  },
  {
    prompt: "吃水果！",
    good: ["苹果", "香蕉", "西瓜", "葡萄", "草莓"],
    bad: ["小猫", "椅子", "白云", "鞋子", "火车"],
  },
  {
    prompt: "吃会飞的！",
    good: ["小鸟", "飞机", "蝴蝶", "风筝", "蜜蜂"],
    bad: ["小猪", "汽车", "大树", "小鱼", "桌子"],
  },
  { prompt: "吃“大”字！", good: ["大"], bad: ["太", "犬", "天", "夫"] },
  { prompt: "吃“山”字！", good: ["山"], bad: ["出", "川", "凶", "仙"] },
];

const EN_RULES: Rule[] = [
  {
    prompt: "吃会飞的！",
    good: ["bird", "kite", "plane", "bee"],
    bad: ["desk", "fish", "cat", "book", "pig"],
  },
  {
    prompt: "吃颜色单词！",
    good: ["red", "blue", "green", "yellow", "pink"],
    bad: ["dog", "pen", "milk", "bag", "tree"],
  },
  {
    prompt: "吃食物单词！",
    good: ["rice", "bread", "egg", "milk", "apple"],
    bad: ["chair", "ruler", "bus", "door", "hat"],
  },
];

const CN_RULES: Rule[] = [
  {
    prompt: "吃写对的词！",
    good: ["游泳", "跳绳", "晴朗", "清楚", "认真"],
    bad: ["游永", "跳蝇", "睛朗", "请楚", "认直"],
  },
  {
    prompt: "吃描写天气的词！",
    good: ["晴朗", "阴沉", "暴雨", "微风", "雪花"],
    bad: ["奔跑", "书桌", "高兴", "铅笔", "唱歌"],
  },
];

function mathRule(rand: Rand): Rule {
  if (rand() < 0.5) {
    const even = rand() < 0.5;
    const nums = Array.from({ length: 30 }, (_, i) => 10 + i * 3 + randInt(rand, 3));
    return {
      prompt: even ? "吃双数！" : "吃单数！",
      good: nums.filter((n) => n % 2 === (even ? 0 : 1)).map(String),
      bad: nums.filter((n) => n % 2 !== (even ? 0 : 1)).map(String),
    };
  }
  const target = [12, 18, 24, 36][randInt(rand, 4)] as number;
  const good: string[] = [];
  for (let a = 2; a <= 12; a++)
    if (target % a === 0 && target / a <= 12) good.push(`${a}×${target / a}`);
  good.push(`${target - 5}+5`, `${target + 4}−4`);
  const bad = [`${target - 1}+2`, `${target + 3}−4`];
  for (let a = 2; a <= 9; a++) {
    const b = Math.round(target / a);
    if (a * b !== target) bad.push(`${a}×${b}`);
  }
  return { prompt: `吃得数是 ${target} 的！`, good, bad };
}

// ---------- 关底大门 ----------

function gateFrom(
  rand: Rand,
  doors: number,
  prompt: string,
  answer: string,
  pool: string[],
): Question {
  const options = [
    answer,
    ...pickN(
      rand,
      pool.filter((p) => p !== answer),
      doors - 1,
    ),
  ];
  shuffle(rand, options);
  return { prompt, options, correct: options.indexOf(answer) };
}

function mathGate(rand: Rand, doors: number): Question {
  const a = 2 + randInt(rand, 8);
  const b = 2 + randInt(rand, 8);
  const ans = a * b;
  const pool = [ans + a, ans - b, ans + 10, ans - 1, (a + 1) * b]
    .filter((v) => v !== ans)
    .map(String);
  return gateFrom(rand, doors, `${a} × ${b} = ?`, String(ans), [...new Set(pool)]);
}

function ruleGate(rand: Rand, doors: number, rules: Rule[]): Question {
  const r = rules[randInt(rand, rules.length)] as Rule;
  const answer = r.good[randInt(rand, r.good.length)] as string;
  return gateFrom(rand, doors, `哪个符合「${r.prompt.replace(/^吃|！$/g, "")}」？`, answer, r.bad);
}

export function contentFor(mode: ModeId, subject: Subject): Content {
  if (mode === "kid") {
    return {
      rule: (rand) => KID_RULES[randInt(rand, KID_RULES.length)] as Rule,
      gate: (rand, doors) => ruleGate(rand, doors, KID_RULES),
    };
  }
  const bySubject: Record<string, Content> = {
    math: { rule: mathRule, gate: mathGate },
    chinese: {
      rule: (rand) => CN_RULES[randInt(rand, CN_RULES.length)] as Rule,
      gate: (rand, doors) => ruleGate(rand, doors, CN_RULES),
    },
    english: {
      rule: (rand) => EN_RULES[randInt(rand, EN_RULES.length)] as Rule,
      gate: (rand, doors) => ruleGate(rand, doors, EN_RULES),
    },
  };
  if (subject !== "mixed" && bySubject[subject]) return bySubject[subject] as Content;
  // 混合：按 口算 → 语文 → 英语 轮流。
  const order = [bySubject.math, bySubject.chinese, bySubject.english] as Content[];
  let ri = 0;
  let gi = 0;
  return {
    rule: (rand) => (order[ri++ % 3] as Content).rule(rand),
    gate: (rand, doors) => (order[gi++ % 3] as Content).gate(rand, doors),
  };
}
