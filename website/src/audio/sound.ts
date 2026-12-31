/**
 * 程序化音效（Web Audio API），由 main 在首次手势后动态加载。
 * AudioContext 在手势回调里同步创建后传进来，满足 iOS Safari 的解锁要求。
 */

/** 五声音阶（C D E G A）的半音偏移。 */
const PENTA = [0, 2, 4, 7, 9];

export class Sound {
  private readonly master: GainNode;
  private readonly noise: AudioBuffer;
  private lastStar = 0;

  constructor(private readonly ctx: AudioContext) {
    this.master = ctx.createGain();
    this.master.gain.value = 0.45;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    const len = Math.floor(ctx.sampleRate * 0.5);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  /** 一个带包络的音：频率从 f0 滑到 f1。 */
  private tone(
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    gain: number,
    delay = 0,
  ): void {
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** 吃星星：五声音阶，连击越高音越高（每 5 连击升一个八度内的音级）。 */
  star(combo: number): void {
    const now = this.ctx.currentTime;
    if (now - this.lastStar < 0.03) return; // 磁铁一次吸很多颗时不要糊成一团
    this.lastStar = now;
    const step = Math.min(14, Math.floor(combo / 3));
    const semi = (PENTA[step % 5] as number) + 12 * Math.floor(step / 5);
    const f = 880 * 2 ** (semi / 12);
    this.tone("sine", f, f, 0.18, 0.22);
    this.tone("triangle", f * 2, f * 2, 0.09, 0.06);
  }

  jump(): void {
    this.tone("triangle", 300, 620, 0.16, 0.18);
  }

  bounce(): void {
    this.tone("sine", 180, 720, 0.32, 0.3);
    this.tone("triangle", 360, 1100, 0.2, 0.08, 0.02);
  }

  land(impact: number): void {
    if (impact < 6) return;
    this.thump(120, 0.12, Math.min(0.3, impact * 0.015));
  }

  /** 撞障碍：低沉的“咚”加一点噪声。 */
  hit(): void {
    this.thump(90, 0.35, 0.5);
    this.tone("sawtooth", 220, 90, 0.25, 0.08);
  }

  /** 吃对泡泡：上行琶音。 */
  good(): void {
    [0, 4, 7, 12].forEach((s, i) => {
      const f = 660 * 2 ** (s / 12);
      this.tone("sine", f, f, 0.22, 0.18, i * 0.05);
    });
  }

  /** 吃错泡泡：下行两音，不刺耳。 */
  bad(): void {
    this.tone("triangle", 330, 300, 0.16, 0.16);
    this.tone("triangle", 250, 220, 0.22, 0.16, 0.12);
  }

  power(): void {
    [0, 7, 12, 19].forEach((s, i) => {
      const f = 520 * 2 ** (s / 12);
      this.tone("square", f, f, 0.1, 0.05, i * 0.04);
    });
  }

  /** 关卡大金星：明亮的上行大七和弦。 */
  bigStar(): void {
    [0, 4, 7, 11, 12].forEach((s, i) => {
      const f = 784 * 2 ** (s / 12);
      this.tone("sine", f, f * 1.02, 0.26, 0.22, i * 0.045);
      this.tone("triangle", f * 2, f * 2, 0.12, 0.07, i * 0.045);
    });
  }

  /** 神秘宝箱：叮咚爆星音效。 */
  chest(): void {
    [0, 4, 7, 12, 16].forEach((s, i) => {
      const f = 587 * 2 ** (s / 12);
      this.tone("triangle", f, f, 0.18, 0.18, i * 0.035);
    });
  }

  /** 加速光环：轻快上扫。 */
  ring(): void {
    this.tone("sine", 440, 1320, 0.24, 0.22);
    this.tone("triangle", 880, 1760, 0.18, 0.09, 0.03);
  }

  /** 火箭撞碎障碍。 */
  smash(): void {
    this.thump(130, 0.2, 0.35);
    this.tone("triangle", 480, 960, 0.14, 0.14, 0.02);
  }

  /** 切道呼啸：白噪声过带通滤波，频率上扫，声像跟随方向。 */
  whoosh(dir: -1 | 1): void {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(500, t);
    bp.frequency.exponentialRampToValueAtTime(2600, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(-dir * 0.4, t);
    pan.pan.linearRampToValueAtTime(dir * 0.6, t + 0.22);
    src.connect(bp).connect(g).connect(pan).connect(this.master);
    src.start(t);
    src.stop(t + 0.3);
  }

  private thump(freq: number, dur: number, gain: number): void {
    this.tone("sine", freq * 1.6, freq * 0.6, dur, gain);
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain * 0.5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.6);
    src.connect(lp).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur);
  }
}
