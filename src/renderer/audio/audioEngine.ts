export type SoundKind =
  | 'tick'
  | 'confirm'
  | 'back'
  | 'error'
  | 'lock'
  | 'trade'
  | 'blocked'
  | 'walkout_88plus'
  | 'champion';

/**
 * Dry, crisp, console-tactile Web Audio API synthesizer.
 * Zero pitch-sweeping blops — static harmonic transients & damped noise clicks only.
 */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted = false;
  private unavailable = false;

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.28, this.ctx.currentTime, 0.012);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.unavailable) return null;
    if (this.ctx) return this.ctx;
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) {
        this.unavailable = true;
        return null;
      }
      const ctx = new Ctor();
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -12;
      limiter.knee.value = 10;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.1;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.28;
      master.connect(limiter);
      limiter.connect(ctx.destination);

      this.ctx = ctx;
      this.master = master;
      return ctx;
    } catch {
      this.unavailable = true;
      return null;
    }
  }

  public resume(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
  }

  public suspend(): void {
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => undefined);
    }
  }

  public play(kind: SoundKind): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    switch (kind) {
      case 'tick':
        // Soft, dry damped console click (14ms)
        this.noiseTap(ctx, this.master, now, 1050, 2.4, 0.014, 0.09);
        break;
      case 'confirm':
        // Crisp mechanical shutter click + clean static glass ping (zero pitch slide!)
        this.noiseTap(ctx, this.master, now, 2400, 3.0, 0.02, 0.12);
        this.staticTone(ctx, this.master, 'sine', 1318.5, now, 0.055, 0.11);
        this.staticTone(ctx, this.master, 'sine', 1975.5, now + 0.004, 0.048, 0.05);
        break;
      case 'back':
        // Dry muted low tap (20ms, zero pitch slide)
        this.noiseTap(ctx, this.master, now, 420, 1.4, 0.02, 0.1);
        this.staticTone(ctx, this.master, 'sine', 240, now, 0.024, 0.08);
        break;
      case 'error':
        // Double muted low thud
        this.staticTone(ctx, this.master, 'triangle', 155, now, 0.055, 0.14, 420);
        this.staticTone(ctx, this.master, 'triangle', 155, now + 0.075, 0.06, 0.14, 420);
        break;
      case 'lock':
        // Tight metallic latch transient
        this.noiseTap(ctx, this.master, now, 1800, 3.6, 0.018, 0.14);
        this.staticTone(ctx, this.master, 'sine', 740, now, 0.038, 0.1);
        break;
      case 'blocked':
        // Muted heavy shield thud
        this.noiseTap(ctx, this.master, now, 850, 1.6, 0.045, 0.16);
        this.staticTone(ctx, this.master, 'sine', 130, now, 0.16, 0.24);
        break;
      case 'trade':
        // Warm cinema sub hit + static harmonic shimmer
        this.staticTone(ctx, this.master, 'sine', 82.41, now, 0.26, 0.26);
        this.staticTone(ctx, this.master, 'triangle', 329.63, now + 0.01, 0.36, 0.09, 1800);
        this.staticTone(ctx, this.master, 'triangle', 493.88, now + 0.02, 0.4, 0.08, 2000);
        this.staticTone(ctx, this.master, 'sine', 659.25, now + 0.035, 0.45, 0.07);
        break;
      case 'walkout_88plus':
        // Deep stadium sub impact + subtle airy chord (static pitches)
        this.staticTone(ctx, this.master, 'sine', 73.42, now, 0.42, 0.3);
        this.noiseTap(ctx, this.master, now, 320, 0.9, 0.08, 0.08);
        this.staticTone(ctx, this.master, 'triangle', 293.66, now + 0.02, 0.65, 0.1, 1700);
        this.staticTone(ctx, this.master, 'triangle', 440.0, now + 0.04, 0.7, 0.09, 1900);
        this.staticTone(ctx, this.master, 'sine', 587.33, now + 0.06, 0.72, 0.07);
        break;
      case 'champion':
        // Celebratory static triad swell
        this.staticTone(ctx, this.master, 'sine', 65.41, now, 0.62, 0.26);
        [261.63, 329.63, 392.0, 523.25].forEach((freq, i) => {
          this.staticTone(ctx, this.master!, 'triangle', freq, now + i * 0.04, 0.85, 0.1, 2200);
        });
        break;
    }
  }

  private noiseTap(
    ctx: AudioContext,
    dest: AudioNode,
    start: number,
    centerHz: number,
    q: number,
    duration: number,
    gainAmt: number,
  ): void {
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.26));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = centerHz;
    filter.Q.value = q;

    const g = ctx.createGain();
    g.gain.setValueAtTime(gainAmt, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(start);
  }

  private staticTone(
    ctx: AudioContext,
    dest: AudioNode,
    type: OscillatorType,
    freq: number,
    start: number,
    duration: number,
    peak: number,
    cutoffHz?: number,
  ): void {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(peak, start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    if (cutoffHz) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoffHz;
      osc.connect(f);
      f.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(dest);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }
}

export const audioEngine = new AudioEngine();
