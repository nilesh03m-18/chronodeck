import { clamp01 } from "@/audio/dspMath";

/**
 * Dry mechanical hardware foley engine (routed straight to AudioContext.destination,
 * bypassing tape saturation, delay, and reverb) with clean mute toggle.
 */
export class MechanicalFoleyEngine {
  private readonly ctx: AudioContext;
  private readonly dryOut: GainNode;
  private readonly noiseBuffer: AudioBuffer;
  private muted = false;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.dryOut = ctx.createGain();
    this.dryOut.gain.value = 1.0;
    this.dryOut.connect(ctx.destination);

    // Tiny 80ms noise buffer generated once
    const len = Math.max(512, Math.floor(ctx.sampleRate * 0.08));
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let seed = 0x3c6ef35f;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      data[i] = (seed / 0xffffffff) * 2 - 1;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.dryOut.gain.setTargetAtTime(
      muted ? 0 : 1,
      this.ctx.currentTime,
      0.005
    );
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Soft 12ms filtered-noise + damped resonant body keycap thock.
   */
  public playKeyDown(velocity = 0.85): void {
    if (this.muted || this.ctx.state !== "running") return;
    const t = this.ctx.currentTime;
    const vel = clamp01(velocity);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const bpf = this.ctx.createBiquadFilter();
    bpf.type = "bandpass";
    bpf.frequency.setValueAtTime(2400, t);
    bpf.Q.value = 1.3;

    const noiseAmp = this.ctx.createGain();
    noiseAmp.gain.setValueAtTime(0.08 * vel, t);
    noiseAmp.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);

    noise.connect(bpf);
    bpf.connect(noiseAmp);
    noiseAmp.connect(this.dryOut);

    const body = this.ctx.createOscillator();
    body.type = "sine";
    body.frequency.setValueAtTime(220, t);
    body.frequency.exponentialRampToValueAtTime(92, t + 0.013);

    const bodyAmp = this.ctx.createGain();
    bodyAmp.gain.setValueAtTime(0.075 * vel, t);
    bodyAmp.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);

    body.connect(bodyAmp);
    bodyAmp.connect(this.dryOut);

    noise.start(t);
    noise.stop(t + 0.016);
    body.start(t);
    body.stop(t + 0.016);
  }

  /**
   * Lighter 8ms mechanical keycap spring-return release tick.
   */
  public playKeyUp(): void {
    if (this.muted || this.ctx.state !== "running") return;
    const t = this.ctx.currentTime;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const hpf = this.ctx.createBiquadFilter();
    hpf.type = "highpass";
    hpf.frequency.setValueAtTime(3600, t);

    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0.032, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.008);

    noise.connect(hpf);
    hpf.connect(amp);
    amp.connect(this.dryOut);

    noise.start(t);
    noise.stop(t + 0.01);
  }

  /**
   * Crisp 4ms micro-click emitted when encoder rotation crosses a 2.5% detent.
   */
  public playEncoderDetent(): void {
    if (this.muted || this.ctx.state !== "running") return;
    const t = this.ctx.currentTime;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const bpf = this.ctx.createBiquadFilter();
    bpf.type = "bandpass";
    bpf.frequency.setValueAtTime(4200, t);
    bpf.Q.value = 3.0;

    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0.048, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.004);

    noise.connect(bpf);
    bpf.connect(amp);
    amp.connect(this.dryOut);

    noise.start(t);
    noise.stop(t + 0.006);
  }

  /**
   * Tactile 10ms switch snap for transport, sequencer steps, finish & patch switches.
   */
  public playSwitchSnap(): void {
    if (this.muted || this.ctx.state !== "running") return;
    const t = this.ctx.currentTime;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const bpf = this.ctx.createBiquadFilter();
    bpf.type = "bandpass";
    bpf.frequency.setValueAtTime(2900, t);
    bpf.Q.value = 1.8;

    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0.078, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.01);

    noise.connect(bpf);
    bpf.connect(amp);
    amp.connect(this.dryOut);

    noise.start(t);
    noise.stop(t + 0.012);
  }

  /**
   * Dry 85ms magnetic tape scrub / fast reel shuttle sound for REW and FF.
   */
  public playTapeScrub(direction: -1 | 1): void {
    if (this.muted || this.ctx.state !== "running") return;
    const t = this.ctx.currentTime;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const bpf = this.ctx.createBiquadFilter();
    bpf.type = "bandpass";
    bpf.frequency.setValueAtTime(direction > 0 ? 1100 : 1900, t);
    bpf.frequency.exponentialRampToValueAtTime(
      direction > 0 ? 2800 : 880,
      t + 0.075
    );
    bpf.Q.value = 1.6;

    const noiseAmp = this.ctx.createGain();
    noiseAmp.gain.setValueAtTime(0.055, t);
    noiseAmp.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);

    noise.connect(bpf);
    bpf.connect(noiseAmp);
    noiseAmp.connect(this.dryOut);

    const motor = this.ctx.createOscillator();
    motor.type = "triangle";
    motor.frequency.setValueAtTime(direction > 0 ? 440 : 860, t);
    motor.frequency.exponentialRampToValueAtTime(
      direction > 0 ? 920 : 390,
      t + 0.08
    );

    const motorAmp = this.ctx.createGain();
    motorAmp.gain.setValueAtTime(0.032, t);
    motorAmp.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);

    motor.connect(motorAmp);
    motorAmp.connect(this.dryOut);

    noise.start(t);
    noise.stop(t + 0.086);
    motor.start(t);
    motor.stop(t + 0.09);
  }

  /**
   * Crisp two-stage mechanical leaf-shutter click for studio snapshot cards.
   */
  public playCameraShutter(): void {
    if (this.muted || this.ctx.state !== "running") return;
    const t = this.ctx.currentTime;

    const click1 = this.ctx.createBufferSource();
    click1.buffer = this.noiseBuffer;
    const bpf1 = this.ctx.createBiquadFilter();
    bpf1.type = "bandpass";
    bpf1.frequency.setValueAtTime(3400, t);
    bpf1.Q.value = 1.6;
    const amp1 = this.ctx.createGain();
    amp1.gain.setValueAtTime(0.095, t);
    amp1.gain.exponentialRampToValueAtTime(0.0001, t + 0.011);
    click1.connect(bpf1);
    bpf1.connect(amp1);
    amp1.connect(this.dryOut);
    click1.start(t);
    click1.stop(t + 0.014);

    const t2 = t + 0.028;
    const click2 = this.ctx.createBufferSource();
    click2.buffer = this.noiseBuffer;
    const bpf2 = this.ctx.createBiquadFilter();
    bpf2.type = "bandpass";
    bpf2.frequency.setValueAtTime(2600, t2);
    bpf2.Q.value = 2.0;
    const amp2 = this.ctx.createGain();
    amp2.gain.setValueAtTime(0.06, t2);
    amp2.gain.exponentialRampToValueAtTime(0.0001, t2 + 0.009);
    click2.connect(bpf2);
    bpf2.connect(amp2);
    amp2.connect(this.dryOut);
    click2.start(t2);
    click2.stop(t2 + 0.012);
  }

  public dispose(): void {
    this.dryOut.disconnect();
  }
}
