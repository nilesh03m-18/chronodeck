import { clampBpm } from "@/lib/jamProtocol";
import {
  MAX_PATTERN_LENGTH,
  MIN_PATTERN_LENGTH,
  TAPE_TOTAL_STEPS,
} from "@/store/sequencerTypes";

export const CLOCK_PING_INTERVAL_MS = 5000;

export interface ClockSyncSample {
  rttMs: number;
  offsetMs: number;
}

export interface SmoothedClockState {
  pingMs: number | null;
  serverTimeOffsetMs: number;
}

export interface AlignedTransportPhaseInput {
  startedAtServerMs: number;
  startStep: number;
  bpm: number;
  estimatedServerNowMs: number;
  patternLength: number;
}

export interface AlignedTransportPhase {
  currentTapeStep: number;
  currentPatternStep: number;
  nextTapeStep: number;
  delaySeconds: number;
}

function wrapMod(value: number, mod: number): number {
  return ((value % mod) + mod) % mod;
}

/**
 * Computes round-trip time and clock offset (serverTime - localTime) using
 * symmetric NTP midpoint assumption.
 */
export function computeClockSyncSample(
  clientSentAt: number,
  clientReceivedAt: number,
  serverNow: number
): ClockSyncSample {
  const rttMs = Math.max(0, clientReceivedAt - clientSentAt);
  const midpoint = clientSentAt + rttMs * 0.5;
  return {
    rttMs,
    offsetMs: serverNow - midpoint,
  };
}

/**
 * Applies exponential moving average smoothing to ping RTT and clock offset.
 * Adopts the first sample immediately so initial join sync is instant.
 */
export function smoothClockSync(
  prev: SmoothedClockState,
  sample: ClockSyncSample,
  alpha = 0.25
): { pingMs: number; serverTimeOffsetMs: number } {
  const safeAlpha = Math.min(1, Math.max(0.05, alpha));
  if (prev.pingMs === null) {
    return {
      pingMs: Math.round(sample.rttMs),
      serverTimeOffsetMs: sample.offsetMs,
    };
  }
  return {
    pingMs: Math.round(prev.pingMs + (sample.rttMs - prev.pingMs) * safeAlpha),
    serverTimeOffsetMs:
      prev.serverTimeOffsetMs +
      (sample.offsetMs - prev.serverTimeOffsetMs) * safeAlpha,
  };
}

/**
 * Computes the exact 16th-note step boundary and delay (in seconds) relative to
 * an authoritative server transport anchor so multiple browsers lock to the same beat phase.
 */
export function computeAlignedTransportPhase(
  input: AlignedTransportPhaseInput
): AlignedTransportPhase {
  const safeBpm = clampBpm(input.bpm);
  const safeLen = Math.min(
    MAX_PATTERN_LENGTH,
    Math.max(MIN_PATTERN_LENGTH, Math.round(input.patternLength))
  );
  const safeStartStep = wrapMod(Math.trunc(input.startStep), TAPE_TOTAL_STEPS);
  const stepMs = 60_000 / safeBpm / 4;
  const elapsedMs = input.estimatedServerNowMs - input.startedAtServerMs;

  if (elapsedMs < 0) {
    return {
      currentTapeStep: safeStartStep,
      currentPatternStep: safeStartStep % safeLen,
      nextTapeStep: safeStartStep,
      delaySeconds: Math.min(2, Math.abs(elapsedMs) / 1000),
    };
  }

  const totalStepsElapsed = elapsedMs / stepMs;
  const completedSteps = Math.floor(totalStepsElapsed);
  const currentTapeStep = wrapMod(
    safeStartStep + completedSteps,
    TAPE_TOTAL_STEPS
  );
  const nextTapeStep = wrapMod(currentTapeStep + 1, TAPE_TOTAL_STEPS);

  const fracSteps = totalStepsElapsed - completedSteps;
  let remainingMs = (1 - fracSteps) * stepMs;
  // Guard against ultra-tight boundary scheduling (< 5ms)
  if (remainingMs < 5) {
    remainingMs += stepMs;
    return {
      currentTapeStep,
      currentPatternStep: currentTapeStep % safeLen,
      nextTapeStep: wrapMod(nextTapeStep + 1, TAPE_TOTAL_STEPS),
      delaySeconds: remainingMs / 1000,
    };
  }

  return {
    currentTapeStep,
    currentPatternStep: currentTapeStep % safeLen,
    nextTapeStep,
    delaySeconds: remainingMs / 1000,
  };
}
