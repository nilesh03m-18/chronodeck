import type { SynthPatchDefinition, SynthPatchId } from "@/audio/types";

export const MIN_CUTOFF_HZ = 80;
export const MAX_CUTOFF_HZ = 16000;
export const DETENT_STEP_SIZE = 0.025;

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Logarithmic filter cutoff mapping: 80 Hz -> 16,000 Hz.
 */
export function cutoffNormToHz(normalizedValue: number): number {
  const v = clamp01(normalizedValue);
  return MIN_CUTOFF_HZ * Math.pow(MAX_CUTOFF_HZ / MIN_CUTOFF_HZ, v);
}

/**
 * Safe virtual-analog resonance feedback factor [0.55 .. 0.94]
 * providing expressive squelch without runaway blow-up.
 */
export function resonanceNormToQ(normalizedValue: number): number {
  const v = clamp01(normalizedValue);
  return 0.55 + v * 0.39;
}

/**
 * Generates an asymmetric tanh saturation curve strictly normalized to [-1, 1]
 * with zero DC offset at input x = 0.
 */
export function createTapeSaturationCurve(
  warmthNorm: number,
  samples = 4096
): Float32Array<ArrayBuffer> {
  const size = Math.max(3, samples | 1);
  const curve = new Float32Array(size);
  const w = clamp01(warmthNorm);
  const drive = 1.15 + w * 4.2;
  const bias = 0.04 + w * 0.14;
  const centerBias = Math.tanh(drive * bias);

  const posMax = Math.abs(Math.tanh(drive * (1 + bias)) - centerBias);
  const negMax = Math.abs(Math.tanh(drive * (-1 + bias)) - centerBias);
  const norm = Math.max(posMax, negMax, 1e-6);

  const denom = size - 1;
  for (let i = 0; i < size; i++) {
    const x = (i * 2) / denom - 1;
    if (Math.abs(x) < 1e-12) {
      curve[i] = 0;
    } else {
      const shaped = (Math.tanh(drive * (x + bias)) - centerBias) / norm;
      curve[i] = Math.min(1, Math.max(-1, shaped));
    }
  }
  return curve;
}

function nextXorshift32(seed: number): number {
  let x = seed >>> 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0;
}

/**
 * Generates a deterministic, decorrelated stereo algorithmic reverb impulse
 * response with early reflection taps and damped exponential decay (zero external files).
 */
export function generateReverbImpulseResponse(
  sampleRate: number,
  durationSeconds = 2.35,
  decay = 2.8
): { left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> } {
  const safeRate = Math.max(8000, Math.round(sampleRate));
  const length = Math.max(128, Math.round(safeRate * durationSeconds));
  const left = new Float32Array(length);
  const right = new Float32Array(length);

  let seedL = 0x517cc1b7;
  let seedR = 0x9e3779b9;
  let lpL = 0;
  let lpR = 0;

  const earlyTapsMs = [5.4, 9.8, 14.1, 19.7, 26.3, 33.8, 41.5];

  for (let i = 0; i < length; i++) {
    const tNorm = i / length;
    const env = Math.pow(1 - tNorm, decay);
    const dampCoeff = 0.42 * (1 - tNorm * 0.72) + 0.08;

    seedL = nextXorshift32(seedL);
    seedR = nextXorshift32(seedR);
    const whiteL = (seedL / 0xffffffff) * 2 - 1;
    const whiteR = (seedR / 0xffffffff) * 2 - 1;

    lpL += dampCoeff * (whiteL - lpL);
    lpR += dampCoeff * (whiteR - lpR);

    left[i] = lpL * env * 0.65;
    right[i] = lpR * env * 0.65;
  }

  for (let idx = 0; idx < earlyTapsMs.length; idx++) {
    const ms = earlyTapsMs[idx] ?? 10;
    const sampleIdxL = Math.min(length - 1, Math.round((ms / 1000) * safeRate));
    const sampleIdxR = Math.min(
      length - 1,
      Math.round(((ms + 1.9) / 1000) * safeRate)
    );
    const amp = 0.55 * Math.pow(0.76, idx);
    const sign = idx % 2 === 0 ? 1 : -1;
    left[sampleIdxL] = (left[sampleIdxL] ?? 0) + sign * amp;
    right[sampleIdxR] = (right[sampleIdxR] ?? 0) - sign * amp * 0.92;
  }

  let peak = 0;
  for (let i = 0; i < length; i++) {
    peak = Math.max(peak, Math.abs(left[i] ?? 0), Math.abs(right[i] ?? 0));
  }
  if (peak > 0.85) {
    const scale = 0.85 / peak;
    for (let i = 0; i < length; i++) {
      left[i] = (left[i] ?? 0) * scale;
      right[i] = (right[i] ?? 0) * scale;
    }
  }

  return { left, right };
}

export function stepDurationSeconds(bpm: number): number {
  const clampedBpm = Math.min(240, Math.max(40, bpm));
  return 60 / clampedBpm / 4;
}

export interface LookaheadStepPlan {
  times: number[];
  nextStepTime: number;
}

export function computeLookaheadSteps(
  nextStepTime: number,
  currentTime: number,
  lookaheadSeconds: number,
  bpm: number
): LookaheadStepPlan {
  const stepDur = stepDurationSeconds(bpm);
  const horizon = currentTime + Math.max(0, lookaheadSeconds);
  const times: number[] = [];
  let cursor = nextStepTime;

  while (cursor <= horizon && times.length < 16) {
    times.push(cursor);
    cursor += stepDur;
  }

  return { times, nextStepTime: cursor };
}

/**
 * Discrete 2.5% detent bucket index for rotary encoder haptic click gating.
 */
export function quantizeDetentIndex(
  normalizedValue: number,
  stepSize = DETENT_STEP_SIZE
): number {
  const v = clamp01(normalizedValue);
  return Math.floor(v / stepSize + 1e-9);
}

export const SYNTH_PATCHES: readonly SynthPatchDefinition[] = [
  {
    id: 0,
    code: "01",
    name: "FIELD LEAD",
    displayLabel: "01 FIELD LEAD",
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
  {
    id: 1,
    code: "02",
    name: "TAPE PAD",
    displayLabel: "02 TAPE PAD",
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
  {
    id: 2,
    code: "03",
    name: "SUB PLUCK",
    displayLabel: "03 SUB PLUCK",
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
  {
    id: 3,
    code: "04",
    name: "BRASS KEYS",
    displayLabel: "04 BRASS KEYS",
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

export function getPatchDefinition(id: SynthPatchId): SynthPatchDefinition {
  return SYNTH_PATCHES[id] ?? SYNTH_PATCHES[0]!;
}
