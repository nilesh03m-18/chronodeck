import { stepDurationSeconds } from "@/audio/dspMath";
import {
  MAX_PATTERN_LENGTH,
  MAX_SWING,
  MIN_PATTERN_LENGTH,
  MIN_SWING,
  TAPE_TOTAL_STEPS,
} from "@/store/sequencerTypes";

export const SCHEDULER_INTERVAL_MS = 25;
export const LOOKAHEAD_SECONDS = 0.1;

export interface ScheduledStepEvent {
  gridTime: number;
  playTime: number;
  tapeStep: number;
  patternStep: number;
}

export interface LookaheadWindowInput {
  nextGridStepTime: number;
  currentTime: number;
  lookaheadSeconds: number;
  bpm: number;
  swingPercent: number;
  startTapeStep: number;
  patternLength: number;
}

export interface LookaheadWindowOutput {
  events: ScheduledStepEvent[];
  nextGridStepTime: number;
  nextTapeStep: number;
}

/**
 * Computes Web Audio swing offset for odd 16th-note steps (0% -> 65%).
 * Even steps remain locked to the exact master clock grid so tempo never drifts.
 */
export function computeSwingOffsetSeconds(
  stepIndex: number,
  bpm: number,
  swingPercent: number
): number {
  const safeIdx = ((Math.trunc(stepIndex) % 2) + 2) % 2;
  if (safeIdx === 0) return 0;
  const clampedSwing = Math.min(MAX_SWING, Math.max(MIN_SWING, swingPercent));
  const stepDur = stepDurationSeconds(bpm);
  return (clampedSwing / 100) * 0.5 * stepDur;
}

/**
 * Generates sample-accurate lookahead steps within [currentTime, currentTime + lookaheadSeconds].
 * Caps bursts at 16 steps to recover cleanly after tab hibernation.
 */
export function computeLookaheadWindow(
  input: LookaheadWindowInput
): LookaheadWindowOutput {
  const stepDur = stepDurationSeconds(input.bpm);
  const horizon = input.currentTime + Math.max(0, input.lookaheadSeconds);
  const clampedLen = Math.min(
    MAX_PATTERN_LENGTH,
    Math.max(MIN_PATTERN_LENGTH, Math.round(input.patternLength))
  );

  const events: ScheduledStepEvent[] = [];
  let cursor = input.nextGridStepTime;
  let tapeStep =
    ((Math.trunc(input.startTapeStep) % TAPE_TOTAL_STEPS) + TAPE_TOTAL_STEPS) %
    TAPE_TOTAL_STEPS;

  while (cursor <= horizon && events.length < 16) {
    const patternStep = tapeStep % clampedLen;
    const playTime =
      cursor + computeSwingOffsetSeconds(patternStep, input.bpm, input.swingPercent);
    events.push({
      gridTime: cursor,
      playTime,
      tapeStep,
      patternStep,
    });
    cursor += stepDur;
    tapeStep = (tapeStep + 1) % TAPE_TOTAL_STEPS;
  }

  return {
    events,
    nextGridStepTime: cursor,
    nextTapeStep: tapeStep,
  };
}
