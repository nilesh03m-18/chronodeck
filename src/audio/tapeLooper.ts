import type { SynthPatchId } from "@/audio/types";
import {
  type TapeNoteEvent,
  type TapeTrackId,
  type TapeTrackState,
  TAPE_TOTAL_STEPS,
} from "@/store/sequencerTypes";

export interface ActiveTapeRecording {
  midi: number;
  velocity: number;
  patchIndex: SynthPatchId;
  startRawStep: number;
  takeId: number;
}

export interface ScheduledTapePlaybackEvent {
  trackId: TapeTrackId;
  event: TapeNoteEvent;
  offsetSteps: number;
}

export function wrapTapeStep(
  step: number,
  totalSteps = TAPE_TOTAL_STEPS
): number {
  if (!Number.isFinite(step) || totalSteps <= 0) return 0;
  const wrapped = ((step % totalSteps) + totalSteps) % totalSteps;
  return wrapped >= totalSteps ? 0 : wrapped;
}

export function quantizeTapeStep(
  rawStep: number,
  quantizeEnabled: boolean,
  totalSteps = TAPE_TOTAL_STEPS
): number {
  if (!quantizeEnabled) {
    return Math.round(wrapTapeStep(rawStep, totalSteps) * 1000) / 1000;
  }
  return wrapTapeStep(Math.round(rawStep), totalSteps);
}

/**
 * Converts a live note-on / note-off pair into a JSON-serializable 4-bar tape event.
 */
export function buildRecordedTapeEvent(
  recording: ActiveTapeRecording,
  releaseRawStep: number,
  quantizeEnabled: boolean,
  eventId: string,
  totalSteps = TAPE_TOTAL_STEPS
): TapeNoteEvent {
  const startStep = quantizeTapeStep(
    recording.startRawStep,
    quantizeEnabled,
    totalSteps
  );
  const rawDelta =
    (((releaseRawStep - recording.startRawStep) % totalSteps) + totalSteps) %
    totalSteps;

  const durationSteps = quantizeEnabled
    ? Math.max(1, Math.min(32, Math.round(rawDelta) || 1))
    : Math.max(0.25, Math.min(32, Math.round(rawDelta * 1000) / 1000));

  return {
    id: eventId,
    takeId: recording.takeId,
    midi: recording.midi,
    velocity: recording.velocity,
    patchIndex: recording.patchIndex,
    startStep,
    durationSteps,
  };
}

/**
 * Applies standard studio Solo/Mute priority across the 4 tape tracks.
 */
export function getAudibleTapeTracks(
  tracks: readonly TapeTrackState[]
): TapeTrackState[] {
  const hasSolo = tracks.some((t) => t.solo);
  if (hasSolo) {
    return tracks.filter((t) => t.solo);
  }
  return tracks.filter((t) => !t.muted);
}

/**
 * Finds all audible tape loop events whose quantized/fractional startStep falls inside stepIndex.
 */
export function getTapeEventsForStep(
  tracks: readonly TapeTrackState[],
  tapeStep: number,
  totalSteps = TAPE_TOTAL_STEPS
): ScheduledTapePlaybackEvent[] {
  const targetStep = wrapTapeStep(Math.floor(tapeStep), totalSteps);
  const audible = getAudibleTapeTracks(tracks);
  const out: ScheduledTapePlaybackEvent[] = [];

  for (const track of audible) {
    for (const ev of track.events) {
      const wrappedStart = wrapTapeStep(ev.startStep, totalSteps);
      const bucket = Math.floor(wrappedStart) % totalSteps;
      if (bucket === targetStep) {
        out.push({
          trackId: track.id,
          event: ev,
          offsetSteps: Math.max(0, wrappedStart - bucket),
        });
      }
    }
  }

  return out;
}
