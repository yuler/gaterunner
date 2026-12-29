import type { QuestionSource } from "../src/sim/sim.ts";

/** 每次出不同题、正确答案固定在 correct 车道的题库。 */
export function counting(correct: number): QuestionSource {
  let n = 0;
  return {
    next: (_rand, lanes) => ({
      prompt: `q${n++}`,
      options: Array.from({ length: lanes }, (_, i) => String(i)),
      correct,
    }),
  };
}
