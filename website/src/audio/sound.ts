/**
 * 程序化音效（Web Audio API），由 main 在首次手势后动态加载。
 * AudioContext 本身在手势回调里同步创建并传进来，满足 iOS Safari 的解锁要求。
 */
export class Sound {
  private readonly master: GainNode;
  private readonly noise: AudioBuffer;

  constructor(private readonly ctx: AudioContext) {
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    const len = Math.floor(ctx.sampleRate * 0.5);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  /** 切道呼啸：白噪声过带通滤波，频率上扫，左右声像跟随方向。 */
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
    g.gain.exponentialRampToValueAtTime(0.6, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);

    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(-dir * 0.4, t);
    pan.pan.linearRampToValueAtTime(dir * 0.6, t + 0.22);

    src.connect(bp).connect(g).connect(pan).connect(this.master);
    src.start(t);
    src.stop(t + 0.3);
  }
}
