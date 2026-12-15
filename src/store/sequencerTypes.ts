import type { DrumVoiceId, SynthPatchId } from "@/audio/types";

export const SEQUENCER_STEPS = 16;
export const MIN_PATTERN_LENGTH = 4;
export const MAX_PATTERN_LENGTH = 16;
export const MIN_BPM = 60;
export const MAX_BPM = 180;
export const MIN_SWING = 0;
export const MAX_SWING = 65;
export const TAPE_BARS = 4;
export const TAPE_TOTAL_STEPS = 64;
export const MAX_UNDO_DEPTH = 20;

export type SequencerLaneId = "synth" | DrumVoiceId;

export const DRUM_LANE_ORDER: readonly DrumVoiceId[] = [
  "kick",
  "snare",
  "clap",
  "ch",
  "oh",
  "perc",
];

export const SEQUENCER_LANE_ORDER: readonly SequencerLaneId[] = [
  "synth",
  "kick",
  "snare",
  "clap",
  "ch",
  "oh",
  "perc",
];

export interface LaneDisplayMeta {
  readonly id: SequencerLaneId;
  readonly label: string;
  readonly short: string;
  readonly colorHex: string;
}

export const LANE_LABELS: Readonly<Record<SequencerLaneId, LaneDisplayMeta>> = {
  synth: { id: "synth", label: "SYNTH", short: "SYN", colorHex: "#FF5500" },
  kick: { id: "kick", label: "KICK", short: "KCK", colorHex: "#F59E0B" },
  snare: { id: "snare", label: "SNARE", short: "SNR", colorHex: "#3B82F6" },
  clap: { id: "clap", label: "CLAP", short: "CLP", colorHex: "#EC4899" },
  ch: { id: "ch", label: "CL HAT", short: "CH", colorHex: "#10B981" },
  oh: { id: "oh", label: "OP HAT", short: "OH", colorHex: "#22D3EE" },
  perc: { id: "perc", label: "PERC", short: "PRC", colorHex: "#EAB308" },
};

export interface DrumStepCell {
  active: boolean;
  velocity: number;
  accent: boolean;
}

export type DrumLanesState = Record<DrumVoiceId, DrumStepCell[]>;

export interface SynthStepCell {
  active: boolean;
  notes: number[];
  velocity: number;
  gateSteps: number;
}

export type FactoryGrooveId = "night-drive" | "tokyo-tape" | "acid-field";

export type OledMode = "TAPE" | "SCOPE" | "SEQ" | "SYNTH";

export type TapeTrackId = 0 | 1 | 2 | 3;

export interface TapeNoteEvent {
  id: string;
  takeId: number;
  midi: number;
  velocity: number;
  patchIndex: SynthPatchId;
  startStep: number;
  durationSteps: number;
}

export interface TapeTrackState {
  id: TapeTrackId;
  name: string;
  colorHex: string;
  muted: boolean;
  solo: boolean;
  events: TapeNoteEvent[];
}

export type TapeTracksTuple = [
  TapeTrackState,
  TapeTrackState,
  TapeTrackState,
  TapeTrackState,
];

export interface UndoSnapshot {
  drumLanes: DrumLanesState;
  synthSteps: SynthStepCell[];
  tapeTracks: TapeTracksTuple;
  patternLength: number;
  bpm: number;
  swing: number;
}

export interface TapeScrubImpulse {
  dir: -1 | 1;
  version: number;
}
