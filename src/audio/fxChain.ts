import {
  clamp01,
  createTapeSaturationCurve,
  generateReverbImpulseResponse,
  stepDurationSeconds,
} from "@/audio/dspMath";

const RAMP_TAU = 0.025;

/**
 * Master Tape Saturation, Wow/Flutter, Ping-Pong Stereo Delay,
 * Procedural Algorithmic Reverb, DC Blocker, Safety Limiter & AnalyserNode.
 */
export class MasterFxChain {
  private readonly ctx: AudioContext;
  public readonly input: GainNode;
  public readonly analyser: AnalyserNode;
  public readonly outputTap: GainNode;

  private readonly tapePreGain: GainNode;
  private readonly tapeShaper: WaveShaperNode;
  private readonly tapePostGain: GainNode;
  private readonly tapeToneFilter: BiquadFilterNode;
  private readonly flutterDelay: DelayNode;
  private readonly wowLfo: OscillatorNode;
  private readonly wowDepth: GainNode;
  private readonly flutterLfo: OscillatorNode;
  private readonly flutterDepth: GainNode;
  private readonly tapeHissSource: AudioBufferSourceNode;
  private readonly tapeHissGain: GainNode;

  private readonly dryGain: GainNode;
  private readonly delaySendGain: GainNode;
  private readonly delayL: DelayNode;
  private readonly delayR: DelayNode;
  private readonly delayFbFilterL: BiquadFilterNode;
  private readonly delayFbFilterR: BiquadFilterNode;
  private readonly delayFbGain: GainNode;
  private readonly delayWetGain: GainNode;

  private readonly reverbSendGain: GainNode;
  private readonly convolver: ConvolverNode;
  private readonly reverbWetGain: GainNode;

  private readonly dcBlocker: BiquadFilterNode;
  private readonly limiter: DynamicsCompressorNode;
  private readonly masterOut: GainNode;

  private currentWarmth = 0.45;
  private currentSpace = 0.32;
  private currentBpm = 120;
  private disposed = false;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;

    // 1. Pre-tape sum & saturation stage
    this.input = ctx.createGain();
    this.input.gain.value = 1.0;

    this.tapePreGain = ctx.createGain();
    this.tapeShaper = ctx.createWaveShaper();
    this.tapeShaper.oversample = "2x";
    this.tapePostGain = ctx.createGain();

    this.tapeToneFilter = ctx.createBiquadFilter();
    this.tapeToneFilter.type = "lowpass";
    this.tapeToneFilter.Q.value = 0.5;

    // Modulated wow/flutter delay
    this.flutterDelay = ctx.createDelay(0.05);
    this.flutterDelay.delayTime.value = 0.007;

    this.wowLfo = ctx.createOscillator();
    this.wowLfo.type = "sine";
    this.wowLfo.frequency.value = 0.52;
    this.wowDepth = ctx.createGain();

    this.flutterLfo = ctx.createOscillator();
    this.flutterLfo.type = "sine";
    this.flutterLfo.frequency.value = 5.6;
    this.flutterDepth = ctx.createGain();

    this.wowLfo.connect(this.wowDepth);
    this.wowDepth.connect(this.flutterDelay.delayTime);
    this.flutterLfo.connect(this.flutterDepth);
    this.flutterDepth.connect(this.flutterDelay.delayTime);
    this.wowLfo.start();
    this.flutterLfo.start();

    // Whisper-quiet warm tape floor (band-limited noise)
    const hissLen = Math.max(1024, Math.floor(ctx.sampleRate * 2));
    const hissBuffer = ctx.createBuffer(1, hissLen, ctx.sampleRate);
    const hissData = hissBuffer.getChannelData(0);
    let seed = 0x2f6e2b1;
    for (let i = 0; i < hissLen; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      hissData[i] = (seed / 0xffffffff) * 2 - 1;
    }
    this.tapeHissSource = ctx.createBufferSource();
    this.tapeHissSource.buffer = hissBuffer;
    this.tapeHissSource.loop = true;

    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = "bandpass";
    hissFilter.frequency.value = 2600;
    hissFilter.Q.value = 0.7;

    this.tapeHissGain = ctx.createGain();
    this.tapeHissSource.connect(hissFilter);
    hissFilter.connect(this.tapeHissGain);
    this.tapeHissSource.start();

    this.input.connect(this.tapePreGain);
    this.tapePreGain.connect(this.tapeShaper);
    this.tapeShaper.connect(this.tapePostGain);
    this.tapePostGain.connect(this.tapeToneFilter);
    this.tapeToneFilter.connect(this.flutterDelay);

    // 2. Dry + Space FX Bus (Ping-Pong Stereo Delay + Algorithmic Convolver Reverb)
    this.dryGain = ctx.createGain();
    this.flutterDelay.connect(this.dryGain);
    this.tapeHissGain.connect(this.dryGain);

    // Tempo-synced stereo ping-pong delay
    this.delaySendGain = ctx.createGain();
    this.delayL = ctx.createDelay(2.0);
    this.delayR = ctx.createDelay(2.0);

    this.delayFbFilterL = ctx.createBiquadFilter();
    this.delayFbFilterL.type = "lowpass";
    this.delayFbFilterL.frequency.value = 3400;

    this.delayFbFilterR = ctx.createBiquadFilter();
    this.delayFbFilterR.type = "lowpass";
    this.delayFbFilterR.frequency.value = 2800;

    this.delayFbGain = ctx.createGain();
    this.delayFbGain.gain.value = 0.42;

    const delayMerger = ctx.createChannelMerger(2);
    this.delayWetGain = ctx.createGain();

    this.flutterDelay.connect(this.delaySendGain);
    this.delaySendGain.connect(this.delayL);
    this.delayL.connect(this.delayFbFilterL);
    this.delayFbFilterL.connect(this.delayR);
    this.delayR.connect(this.delayFbFilterR);
    this.delayFbFilterR.connect(this.delayFbGain);
    this.delayFbGain.connect(this.delayL);

    this.delayFbFilterL.connect(delayMerger, 0, 0);
    this.delayFbFilterR.connect(delayMerger, 0, 1);
    delayMerger.connect(this.delayWetGain);

    // Procedural algorithmic stereo reverb
    this.reverbSendGain = ctx.createGain();
    this.convolver = ctx.createConvolver();
    const ir = generateReverbImpulseResponse(ctx.sampleRate, 2.35, 2.8);
    const irBuffer = ctx.createBuffer(2, ir.left.length, ctx.sampleRate);
    irBuffer.copyToChannel(ir.left, 0);
    irBuffer.copyToChannel(ir.right, 1);
    this.convolver.buffer = irBuffer;

    this.reverbWetGain = ctx.createGain();
    this.flutterDelay.connect(this.reverbSendGain);
    this.reverbSendGain.connect(this.convolver);
    this.convolver.connect(this.reverbWetGain);

    // 3. Master DC Blocker -> Safety Soft Limiter -> AnalyserNode -> Output
    this.dcBlocker = ctx.createBiquadFilter();
    this.dcBlocker.type = "highpass";
    this.dcBlocker.frequency.value = 25;
    this.dcBlocker.Q.value = 0.707;

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -6;
    this.limiter.knee.value = 12;
    this.limiter.ratio.value = 8;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.12;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.78;

    this.masterOut = ctx.createGain();
    this.masterOut.gain.value = 0.9;
    this.outputTap = this.masterOut;

    this.dryGain.connect(this.dcBlocker);
    this.delayWetGain.connect(this.dcBlocker);
    this.reverbWetGain.connect(this.dcBlocker);
    this.dcBlocker.connect(this.limiter);
    this.limiter.connect(this.analyser);
    this.analyser.connect(this.masterOut);
    this.masterOut.connect(ctx.destination);

    this.setWarmth(this.currentWarmth);
    this.setSpace(this.currentSpace);
    this.setBpm(this.currentBpm);
  }

  public setWarmth(normalizedValue: number): void {
    if (this.disposed) return;
    const w = clamp01(normalizedValue);
    this.currentWarmth = w;
    const now = this.ctx.currentTime;

    this.tapeShaper.curve = createTapeSaturationCurve(w);
    this.tapePreGain.gain.setTargetAtTime(0.85 + w * 0.7, now, RAMP_TAU);
    this.tapePostGain.gain.setTargetAtTime(1.0 / (0.9 + w * 0.45), now, RAMP_TAU);
    this.tapeToneFilter.frequency.setTargetAtTime(17500 - w * 6500, now, RAMP_TAU);
    this.wowDepth.gain.setTargetAtTime(w * 0.0011, now, RAMP_TAU);
    this.flutterDepth.gain.setTargetAtTime(w * 0.00024, now, RAMP_TAU);
    this.tapeHissGain.gain.setTargetAtTime(0.00005 + w * 0.0016, now, RAMP_TAU);
  }

  public setSpace(normalizedValue: number): void {
    if (this.disposed) return;
    const s = clamp01(normalizedValue);
    this.currentSpace = s;
    const now = this.ctx.currentTime;

    this.dryGain.gain.setTargetAtTime(1.0 - s * 0.22, now, RAMP_TAU);
    this.delaySendGain.gain.setTargetAtTime(s * 0.44, now, RAMP_TAU);
    this.delayWetGain.gain.setTargetAtTime(s * 0.65, now, RAMP_TAU);
    this.delayFbGain.gain.setTargetAtTime(0.24 + s * 0.3, now, RAMP_TAU);
    this.reverbSendGain.gain.setTargetAtTime(s * 0.62, now, RAMP_TAU);
    this.reverbWetGain.gain.setTargetAtTime(s * 0.72, now, RAMP_TAU);
  }

  public setBpm(bpm: number): void {
    if (this.disposed) return;
    this.currentBpm = bpm;
    const now = this.ctx.currentTime;
    const stepDur = stepDurationSeconds(bpm);
    const dottedEighth = Math.min(1.6, stepDur * 3);
    const eighth = Math.min(1.2, stepDur * 2);

    this.delayL.delayTime.setTargetAtTime(dottedEighth, now, 0.05);
    this.delayR.delayTime.setTargetAtTime(eighth, now, 0.05);
  }

  /**
   * Copies live AnalyserNode waveform samples into a caller-owned buffer
   * (zero allocations inside R3F useFrame) and returns RMS energy.
   */
  public copyTimeDomainData(target: Float32Array<ArrayBuffer>): number {
    if (this.disposed || target.length === 0) return 0;
    this.analyser.getFloatTimeDomainData(target);
    let sumSq = 0;
    for (let i = 0; i < target.length; i++) {
      const sample = target[i] ?? 0;
      sumSq += sample * sample;
    }
    return Math.sqrt(sumSq / target.length);
  }

  /**
   * Copies live AnalyserNode FFT byte magnitude bins into a caller-owned buffer
   * (zero allocations inside R3F useFrame).
   */
  public copyFrequencyData(target: Uint8Array<ArrayBuffer>): void {
    if (this.disposed || target.length === 0) {
      target.fill(0);
      return;
    }
    this.analyser.getByteFrequencyData(target);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      this.wowLfo.stop();
      this.flutterLfo.stop();
      this.tapeHissSource.stop();
    } catch {
      // Ignore already stopped sources during teardown
    }
    this.input.disconnect();
    this.masterOut.disconnect();
  }
}
