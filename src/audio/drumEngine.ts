import type { DrumVoiceId } from "@/audio/types";
import { clamp01, createTapeSaturationCurve } from "@/audio/dspMath";

const HAT_FREQS = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0] as const;

interface ActiveOpenHat {
  gain: GainNode;
  stopTime: number;
}

/**
 * 6-track 100% procedural Web Audio analog drum synthesizer:
 * KICK, SNARE, CLAP, CH (with OH choke), OH, PERC.
 */
export class AnalogDrumEngine {
  private readonly ctx: AudioContext;
  private readonly bus: GainNode;
  private readonly noiseBuffer: AudioBuffer;
  private readonly kickDriveCurve: Float32Array<ArrayBuffer>;
  private activeOpenHat: ActiveOpenHat | null = null;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.72;
    this.bus.connect(destination);

    // Pre-generate 1.2s deterministic white noise buffer once
    const len = Math.max(4096, Math.floor(ctx.sampleRate * 1.2));
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let seed = 0x6c078965;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      data[i] = (seed / 0xffffffff) * 2 - 1;
    }

    this.kickDriveCurve = createTapeSaturationCurve(0.42, 1024);
  }

  public trigger(voice: DrumVoiceId, time: number, velocity = 0.85): void {
    const vel = clamp01(velocity);
    if (vel <= 0.01) return;
    const t = Math.max(time, this.ctx.currentTime);

    switch (voice) {
      case "kick":
        this.triggerKick(t, vel);
        break;
      case "snare":
        this.triggerSnare(t, vel);
        break;
      case "clap":
        this.triggerClap(t, vel);
        break;
      case "ch":
        this.triggerClosedHat(t, vel);
        break;
      case "oh":
        this.triggerOpenHat(t, vel);
        break;
      case "perc":
        this.triggerPerc(t, vel);
        break;
    }
  }

  private triggerKick(t: number, vel: number): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(46, t + 0.048);
    osc.frequency.exponentialRampToValueAtTime(36, t + 0.28);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(0.95 * vel, t + 0.003);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.31);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.kickDriveCurve;

    // Subtle analog beater click transient
    const clickOsc = ctx.createOscillator();
    clickOsc.type = "triangle";
    clickOsc.frequency.setValueAtTime(1350, t);
    clickOsc.frequency.exponentialRampToValueAtTime(180, t + 0.012);

    const clickAmp = ctx.createGain();
    clickAmp.gain.setValueAtTime(0.28 * vel, t);
    clickAmp.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);

    osc.connect(shaper);
    shaper.connect(amp);
    amp.connect(this.bus);

    clickOsc.connect(clickAmp);
    clickAmp.connect(this.bus);

    osc.start(t);
    osc.stop(t + 0.33);
    clickOsc.start(t);
    clickOsc.stop(t + 0.02);
  }

  private triggerSnare(t: number, vel: number): void {
    const ctx = this.ctx;

    // Dual tuned shell body oscillators
    const body1 = ctx.createOscillator();
    body1.type = "triangle";
    body1.frequency.setValueAtTime(196, t);
    body1.frequency.exponentialRampToValueAtTime(118, t + 0.065);

    const body2 = ctx.createOscillator();
    body2.type = "sine";
    body2.frequency.setValueAtTime(332, t);
    body2.frequency.exponentialRampToValueAtTime(215, t + 0.055);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.36 * vel, t);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);

    body1.connect(bodyGain);
    body2.connect(bodyGain);
    bodyGain.connect(this.bus);

    // Snappy snare wire noise burst
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const hpf = ctx.createBiquadFilter();
    hpf.type = "highpass";
    hpf.frequency.setValueAtTime(950, t);

    const bpf = ctx.createBiquadFilter();
    bpf.type = "bandpass";
    bpf.frequency.setValueAtTime(2200, t);
    bpf.Q.value = 0.85;

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.55 * vel, t);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);

    noise.connect(hpf);
    hpf.connect(bpf);
    bpf.connect(noiseGain);
    noiseGain.connect(this.bus);

    body1.start(t);
    body1.stop(t + 0.12);
    body2.start(t);
    body2.stop(t + 0.12);
    noise.start(t);
    noise.stop(t + 0.19);
  }

  private triggerClap(t: number, vel: number): void {
    const ctx = this.ctx;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const bpf = ctx.createBiquadFilter();
    bpf.type = "bandpass";
    bpf.frequency.setValueAtTime(1320, t);
    bpf.Q.value = 1.45;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);

    // 3 staggered micro-bursts + warm clap tail
    const burstOffsets = [0, 0.011, 0.023];
    for (const offset of burstOffsets) {
      const start = t + offset;
      gain.gain.setValueAtTime(0.56 * vel, start);
      gain.gain.exponentialRampToValueAtTime(0.06 * vel, start + 0.009);
    }
    const tailStart = t + 0.033;
    gain.gain.setValueAtTime(0.48 * vel, tailStart);
    gain.gain.exponentialRampToValueAtTime(0.0001, tailStart + 0.21);

    noise.connect(bpf);
    bpf.connect(gain);
    gain.connect(this.bus);

    noise.start(t);
    noise.stop(t + 0.26);
  }

  private triggerClosedHat(t: number, vel: number): void {
    // True analog hi-hat choke: immediately choke ringing Open Hat
    if (this.activeOpenHat && t < this.activeOpenHat.stopTime) {
      const chokeGain = this.activeOpenHat.gain;
      try {
        chokeGain.gain.cancelScheduledValues(t);
        chokeGain.gain.setTargetAtTime(0.0001, t, 0.0025);
      } catch {
        // Ignore if already ended
      }
      this.activeOpenHat = null;
    }

    this.triggerMetallicHat(t, vel, 0.048, 7400, false);
  }

  private triggerOpenHat(t: number, vel: number): void {
    this.triggerMetallicHat(t, vel, 0.34, 6500, true);
  }

  private triggerMetallicHat(
    t: number,
    vel: number,
    decaySec: number,
    hpfHz: number,
    trackForChoke: boolean
  ): void {
    const ctx = this.ctx;
    const sum = ctx.createGain();
    sum.gain.value = 0.16;

    const hpf = ctx.createBiquadFilter();
    hpf.type = "highpass";
    hpf.frequency.setValueAtTime(hpfHz, t);

    const bpf = ctx.createBiquadFilter();
    bpf.type = "bandpass";
    bpf.frequency.setValueAtTime(9800, t);
    bpf.Q.value = 0.7;

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(0.45 * vel, t + 0.002);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + decaySec);

    sum.connect(hpf);
    hpf.connect(bpf);
    bpf.connect(amp);
    amp.connect(this.bus);

    const stopAt = t + decaySec + 0.03;
    for (const freq of HAT_FREQS) {
      const osc = ctx.createOscillator();
      osc.type = "square";
      osc.frequency.setValueAtTime(freq, t);
      osc.connect(sum);
      osc.start(t);
      osc.stop(stopAt);
    }

    if (trackForChoke) {
      this.activeOpenHat = { gain: amp, stopTime: stopAt };
    }
  }

  private triggerPerc(t: number, vel: number): void {
    const ctx = this.ctx;

    const carrier = ctx.createOscillator();
    carrier.type = "triangle";
    carrier.frequency.setValueAtTime(780, t);
    carrier.frequency.exponentialRampToValueAtTime(510, t + 0.028);

    const mod = ctx.createOscillator();
    mod.type = "sine";
    mod.frequency.setValueAtTime(1480, t);

    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(640, t);
    modGain.gain.exponentialRampToValueAtTime(10, t + 0.022);

    const bpf = ctx.createBiquadFilter();
    bpf.type = "bandpass";
    bpf.frequency.setValueAtTime(1450, t);
    bpf.Q.value = 1.6;

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(0.38 * vel, t + 0.0015);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.058);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(bpf);
    bpf.connect(amp);
    amp.connect(this.bus);

    mod.start(t);
    mod.stop(t + 0.065);
    carrier.start(t);
    carrier.stop(t + 0.065);
  }

  public dispose(): void {
    this.bus.disconnect();
  }
}
