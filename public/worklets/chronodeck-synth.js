// Self-contained AudioWorklet ES module for ChronoDeck MK-I 8-voice Poly-Synth.
// Served directly from /worklets/chronodeck-synth.js so Next.js bundlers never alter it.

const VOICE_COUNT = 8;
const STAGE_IDLE = 0;
const STAGE_ATTACK = 1;
const STAGE_DECAY = 2;
const STAGE_SUSTAIN = 3;
const STAGE_RELEASE = 4;

const STATE_IDLE = 0;
const STATE_ACTIVE = 1;
const STATE_RELEASE = 2;

const PATCHES = [
  // 01 FIELD LEAD
  {
    sawMix: 0.72,
    pulseMix: 0.34,
    triMix: 0.0,
    sineMix: 0.15,
    pulseWidth: 0.36,
    detuneCents: 11,
    subMix: 0.32,
    noiseMix: 0.08,
    ampA: 0.008,
    ampD: 0.24,
    ampS: 0.76,
    ampR: 0.22,
    fltA: 0.012,
    fltD: 0.32,
    fltS: 0.35,
    fltR: 0.24,
    fltEnvHz: 4600,
    slopCents: 4.5,
    gainTrim: 0.92,
  },
  // 02 TAPE PAD
  {
    sawMix: 0.48,
    pulseMix: 0.22,
    triMix: 0.45,
    sineMix: 0.25,
    pulseWidth: 0.48,
    detuneCents: 18,
    subMix: 0.24,
    noiseMix: 0.03,
    ampA: 0.24,
    ampD: 0.55,
    ampS: 0.85,
    ampR: 0.85,
    fltA: 0.32,
    fltD: 0.75,
    fltS: 0.42,
    fltR: 0.78,
    fltEnvHz: 2600,
    slopCents: 7.5,
    gainTrim: 0.82,
  },
  // 03 SUB PLUCK
  {
    sawMix: 0.3,
    pulseMix: 0.52,
    triMix: 0.2,
    sineMix: 0.28,
    pulseWidth: 0.24,
    detuneCents: 6,
    subMix: 0.55,
    noiseMix: 0.14,
    ampA: 0.003,
    ampD: 0.26,
    ampS: 0.16,
    ampR: 0.14,
    fltA: 0.003,
    fltD: 0.19,
    fltS: 0.08,
    fltR: 0.14,
    fltEnvHz: 6200,
    slopCents: 3.0,
    gainTrim: 1.0,
  },
  // 04 BRASS KEYS
  {
    sawMix: 0.82,
    pulseMix: 0.18,
    triMix: 0.15,
    sineMix: 0.0,
    pulseWidth: 0.5,
    detuneCents: 14,
    subMix: 0.22,
    noiseMix: 0.05,
    ampA: 0.045,
    ampD: 0.34,
    ampS: 0.72,
    ampR: 0.32,
    fltA: 0.068,
    fltD: 0.42,
    fltS: 0.44,
    fltR: 0.3,
    fltEnvHz: 5100,
    slopCents: 5.5,
    gainTrim: 0.88,
  },
];

function polyBlep(t, dt) {
  if (dt <= 0) return 0;
  if (t < dt) {
    const n = t / dt;
    return n + n - n * n - 1.0;
  }
  if (t > 1.0 - dt) {
    const n = (t - 1.0) / dt;
    return n * n + n + n + 1.0;
  }
  return 0.0;
}

function advanceEnvelope(val, stage, aSec, dSec, sLevel, rSec, sr) {
  if (stage === STAGE_IDLE) {
    return 0;
  }
  if (stage === STAGE_ATTACK) {
    const step = 1.0 / Math.max(1, aSec * sr);
    const next = val + step;
    if (next >= 1.0) {
      return 1.0;
    }
    return next;
  }
  if (stage === STAGE_DECAY) {
    const coeff = 1.0 - Math.exp(-4.5 / Math.max(1, dSec * sr));
    const next = val + (sLevel - val) * coeff;
    if (Math.abs(next - sLevel) < 1e-4) {
      return sLevel;
    }
    return next;
  }
  if (stage === STAGE_SUSTAIN) {
    return sLevel;
  }
  // STAGE_RELEASE
  const coeff = 1.0 - Math.exp(-4.8 / Math.max(1, rSec * sr));
  const next = val * (1.0 - coeff);
  if (next < 1e-4) {
    return 0.0;
  }
  return next;
}

class ChronoDeckSynthProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: "cutoffHz",
        defaultValue: 2130,
        minValue: 80,
        maxValue: 16000,
        automationRate: "a-rate",
      },
      {
        name: "resonance",
        defaultValue: 0.28,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
      {
        name: "warmth",
        defaultValue: 0.45,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
      {
        name: "masterGain",
        defaultValue: 0.58,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
    ];
  }

  constructor() {
    super();
    this.patchIndex = 0;
    this.ageCounter = 0;
    this.smoothedCutoff = 2130;
    this.smoothedRes = 0.28;
    this.smoothedWarmth = 0.45;
    this.smoothedMaster = 0.58;
    this.paramSmoothCoeff = 1.0 - Math.exp((-2.0 * Math.PI * 35.0) / sampleRate);

    // Pre-allocate all 8 voices once — zero allocations inside process()
    this.voices = [];
    for (let i = 0; i < VOICE_COUNT; i++) {
      const pan = ((i % 2 === 0 ? -1 : 1) * (0.08 + Math.floor(i / 2) * 0.05));
      const panAngle = (pan + 1.0) * 0.25 * Math.PI;
      this.voices.push({
        state: STATE_IDLE,
        midi: -1,
        velocity: 0.85,
        ageId: 0,
        phaseA: 0,
        phaseB: 0,
        phaseSub: 0,
        slopPhase: i * 1.13,
        slopRate: 0.21 + (i % 5) * 0.07,
        staticDetuneCents: ((i % 4) - 1.5) * 1.15,
        rngState: (0x12345678 + i * 0x9e3779b9) >>> 0,
        noiseEnv: 0,
        ampEnv: 0,
        ampStage: STAGE_IDLE,
        fltEnv: 0,
        fltStage: STAGE_IDLE,
        ic1: 0,
        ic2: 0,
        ic3: 0,
        ic4: 0,
        panL: Math.cos(panAngle),
        panR: Math.sin(panAngle),
      });
    }

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg.type !== "string") return;
      if (msg.type === "noteOn") {
        this.handleNoteOn(msg.midi | 0, typeof msg.velocity === "number" ? msg.velocity : 0.85);
      } else if (msg.type === "noteOff") {
        this.handleNoteOff(msg.midi | 0);
      } else if (msg.type === "allNotesOff") {
        this.handleAllNotesOff();
      } else if (msg.type === "setPatch") {
        const idx = msg.patchIndex | 0;
        if (idx >= 0 && idx < PATCHES.length) {
          this.patchIndex = idx;
        }
      }
    };
  }

  handleNoteOn(midi, velocity) {
    if (midi < 0 || midi > 127) return;
    const safeVel = Math.min(1.0, Math.max(0.05, velocity));

    let chosen = null;
    // 1) Re-trigger matching MIDI slot
    for (let i = 0; i < VOICE_COUNT; i++) {
      const v = this.voices[i];
      if (v.state !== STATE_IDLE && v.midi === midi) {
        chosen = v;
        break;
      }
    }
    // 2) First idle slot
    if (!chosen) {
      for (let i = 0; i < VOICE_COUNT; i++) {
        const v = this.voices[i];
        if (v.state === STATE_IDLE) {
          chosen = v;
          break;
        }
      }
    }
    // 3) Oldest releasing slot
    if (!chosen) {
      for (let i = 0; i < VOICE_COUNT; i++) {
        const v = this.voices[i];
        if (v.state === STATE_RELEASE && (!chosen || v.ageId < chosen.ageId)) {
          chosen = v;
        }
      }
    }
    // 4) Oldest active slot
    if (!chosen) {
      for (let i = 0; i < VOICE_COUNT; i++) {
        const v = this.voices[i];
        if (!chosen || v.ageId < chosen.ageId) {
          chosen = v;
        }
      }
    }

    const wasIdle = chosen.state === STATE_IDLE;
    chosen.state = STATE_ACTIVE;
    chosen.midi = midi;
    chosen.velocity = safeVel;
    chosen.ageId = ++this.ageCounter;
    chosen.ampStage = STAGE_ATTACK;
    chosen.fltStage = STAGE_ATTACK;
    chosen.noiseEnv = 1.0;

    if (wasIdle) {
      chosen.phaseA = 0.0;
      chosen.phaseB = 0.17;
      chosen.phaseSub = 0.0;
      chosen.ampEnv = 0.0;
      chosen.fltEnv = 0.0;
      chosen.ic1 = 0.0;
      chosen.ic2 = 0.0;
      chosen.ic3 = 0.0;
      chosen.ic4 = 0.0;
    }
  }

  handleNoteOff(midi) {
    for (let i = 0; i < VOICE_COUNT; i++) {
      const v = this.voices[i];
      if (v.state === STATE_ACTIVE && v.midi === midi) {
        v.state = STATE_RELEASE;
        v.ampStage = STAGE_RELEASE;
        v.fltStage = STAGE_RELEASE;
      }
    }
  }

  handleAllNotesOff() {
    for (let i = 0; i < VOICE_COUNT; i++) {
      const v = this.voices[i];
      if (v.state === STATE_ACTIVE) {
        v.state = STATE_RELEASE;
        v.ampStage = STAGE_RELEASE;
        v.fltStage = STAGE_RELEASE;
      }
    }
  }

  process(_inputs, outputs, parameters) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outL = output[0];
    const outR = output[1] || outL;
    const blockSize = outL.length;

    outL.fill(0);
    if (outR !== outL) {
      outR.fill(0);
    }

    const cutoffArr = parameters.cutoffHz;
    const resTarget = parameters.resonance[0];
    const warmthTarget = parameters.warmth[0];
    const masterTarget = parameters.masterGain[0];
    const patch = PATCHES[this.patchIndex];
    const sr = sampleRate;
    const maxFc = sr * 0.43;
    const smooth = this.paramSmoothCoeff;
    const twoPi = 2.0 * Math.PI;
    const noiseDecay = Math.exp(-1.0 / Math.max(1, 0.016 * sr));
    const pw = patch.pulseWidth;
    const pwBias = 1.0 - 2.0 * pw;

    for (let i = 0; i < blockSize; i++) {
      const cutoffTarget = cutoffArr.length > 1 ? cutoffArr[i] : cutoffArr[0];
      this.smoothedCutoff += (cutoffTarget - this.smoothedCutoff) * smooth;
      this.smoothedRes += (resTarget - this.smoothedRes) * smooth;
      this.smoothedWarmth += (warmthTarget - this.smoothedWarmth) * smooth;
      this.smoothedMaster += (masterTarget - this.smoothedMaster) * smooth;

      const baseCutoff = this.smoothedCutoff;
      // Virtual analog SVF damping k in [2.0 -> 0.16] (safe self-oscillation ceiling)
      const resNorm = this.smoothedRes;
      const k = 2.0 - resNorm * 1.84;
      const warmth = this.smoothedWarmth;

      let mixL = 0.0;
      let mixR = 0.0;

      for (let vIdx = 0; vIdx < VOICE_COUNT; vIdx++) {
        const v = this.voices[vIdx];
        if (v.state === STATE_IDLE) continue;

        // Advance Amp ADSR
        v.ampEnv = advanceEnvelope(
          v.ampEnv,
          v.ampStage,
          patch.ampA,
          patch.ampD,
          patch.ampS,
          patch.ampR,
          sr
        );
        if (v.ampStage === STAGE_ATTACK && v.ampEnv >= 1.0) {
          v.ampStage = STAGE_DECAY;
        } else if (
          v.ampStage === STAGE_DECAY &&
          Math.abs(v.ampEnv - patch.ampS) < 2e-4
        ) {
          v.ampStage = STAGE_SUSTAIN;
        } else if (v.ampStage === STAGE_RELEASE && v.ampEnv <= 1e-4) {
          v.ampStage = STAGE_IDLE;
          v.state = STATE_IDLE;
          v.midi = -1;
          continue;
        }

        // Advance Filter ADSR
        v.fltEnv = advanceEnvelope(
          v.fltEnv,
          v.fltStage,
          patch.fltA,
          patch.fltD,
          patch.fltS,
          patch.fltR,
          sr
        );
        if (v.fltStage === STAGE_ATTACK && v.fltEnv >= 1.0) {
          v.fltStage = STAGE_DECAY;
        } else if (
          v.fltStage === STAGE_DECAY &&
          Math.abs(v.fltEnv - patch.fltS) < 2e-4
        ) {
          v.fltStage = STAGE_SUSTAIN;
        } else if (v.fltStage === STAGE_RELEASE && v.fltEnv <= 1e-4) {
          v.fltStage = STAGE_IDLE;
        }

        // Per-voice analog pitch drift (slop)
        v.slopPhase += (twoPi * v.slopRate) / sr;
        if (v.slopPhase >= twoPi) v.slopPhase -= twoPi;
        const slopCents =
          v.staticDetuneCents +
          Math.sin(v.slopPhase) * patch.slopCents * (0.6 + warmth * 0.9);

        const baseFreq = 440.0 * Math.pow(2.0, (v.midi - 69.0) / 12.0);
        const freqA = baseFreq * Math.pow(2.0, (slopCents - patch.detuneCents * 0.5) / 1200.0);
        const freqB = baseFreq * Math.pow(2.0, (slopCents + patch.detuneCents * 0.5) / 1200.0);
        const freqSub = freqA * 0.5;

        const dtA = freqA / sr;
        const dtB = freqB / sr;
        const dtSub = freqSub / sr;

        // Osc A: PolyBLEP Saw + Sine blend
        let sawA = 2.0 * v.phaseA - 1.0 - polyBlep(v.phaseA, dtA);
        let triA = 1.0 - 4.0 * Math.abs(v.phaseA - 0.5);
        let sinA = Math.sin(twoPi * v.phaseA);

        // Osc B: Dual-PolyBLEP Pulse + Saw blend
        let sawB1 = 2.0 * v.phaseB - 1.0 - polyBlep(v.phaseB, dtB);
        let phaseBShift = v.phaseB + pw;
        if (phaseBShift >= 1.0) phaseBShift -= 1.0;
        let sawB2 = 2.0 * phaseBShift - 1.0 - polyBlep(phaseBShift, dtB);
        let pulseB = (sawB1 - sawB2) * 0.5 - pwBias;

        // Sub-oscillator (-1 octave warm square/sine hybrid)
        let sub = Math.sin(twoPi * v.phaseSub) * 0.65 + (v.phaseSub < 0.5 ? 0.35 : -0.35);

        // Fast white-noise transient layer via xorshift32 (zero alloc)
        let rng = v.rngState;
        rng ^= rng << 13;
        rng ^= rng >>> 17;
        rng ^= rng << 5;
        v.rngState = rng >>> 0;
        const white = (v.rngState / 0xffffffff) * 2.0 - 1.0;
        v.noiseEnv *= noiseDecay;

        const rawOsc =
          patch.sawMix * (sawA * 0.6 + sawB1 * 0.4) +
          patch.pulseMix * pulseB +
          patch.triMix * triA +
          patch.sineMix * sinA +
          patch.subMix * sub +
          patch.noiseMix * v.noiseEnv * white;

        // Advance oscillator phases
        v.phaseA += dtA;
        if (v.phaseA >= 1.0) v.phaseA -= 1.0;
        v.phaseB += dtB;
        if (v.phaseB >= 1.0) v.phaseB -= 1.0;
        v.phaseSub += dtSub;
        if (v.phaseSub >= 1.0) v.phaseSub -= 1.0;

        // 24 dB/oct Resonant ZDF SVF Cascade (2x 2-pole Cytomic TPT SVF)
        const fc = Math.min(
          maxFc,
          Math.max(40.0, baseCutoff + v.fltEnv * patch.fltEnvHz * (0.45 + 0.55 * v.velocity))
        );
        const g = Math.tan((Math.PI * fc) / sr);
        const a1 = 1.0 / (1.0 + g * (g + k));
        const a2 = g * a1;
        const a3 = g * a2;

        // Stage 1 (12 dB/oct)
        const v3_1 = rawOsc * 0.42 - v.ic2;
        const v1_1 = a1 * v.ic1 + a2 * v3_1;
        const v2_1 = v.ic2 + a2 * v.ic1 + a3 * v3_1;
        v.ic1 = 2.0 * v1_1 - v.ic1;
        v.ic2 = 2.0 * v2_1 - v.ic2;

        // Gentle analog inter-stage saturation before Stage 2
        const driveIn = Math.tanh(v2_1 * (1.05 + warmth * 0.75));

        // Stage 2 (24 dB/oct)
        const v3_2 = driveIn - v.ic4;
        const v1_2 = a1 * v.ic3 + a2 * v3_2;
        const v2_2 = v.ic4 + a2 * v.ic3 + a3 * v3_2;
        v.ic3 = 2.0 * v1_2 - v.ic3;
        v.ic4 = 2.0 * v2_2 - v.ic4;

        const voiceOut =
          v2_2 * v.ampEnv * (0.35 + 0.65 * v.velocity) * patch.gainTrim;

        mixL += voiceOut * v.panL;
        mixR += voiceOut * v.panR;
      }

      const gain = this.smoothedMaster * 0.48;
      outL[i] = Math.tanh(mixL * gain);
      if (outR !== outL) {
        outR[i] = Math.tanh(mixR * gain);
      }
    }

    return true;
  }
}

registerProcessor("chronodeck-synth-processor", ChronoDeckSynthProcessor);
