import type { DrumVoiceId } from "@/audio/types";

export interface DrumStepPattern {
  readonly kick: readonly number[];
  readonly snare: readonly number[];
  readonly clap: readonly number[];
  readonly ch: readonly number[];
  readonly oh: readonly number[];
  readonly perc: readonly number[];
}

/**
 * 16-step 120.0 BPM analog drum groove with hi-hat choke interaction
 * (open hat on steps 6 & 14 choked cleanly by closed hats on steps 7 & 15).
 */
export const DEMO_DRUM_PATTERN: DrumStepPattern = {
  kick:  [0.95, 0,    0,    0,    0.78, 0,    0.65, 0,    0.92, 0,    0.62, 0,    0,    0,    0.74, 0],
  snare: [0,    0,    0,    0,    0.88, 0,    0,    0,    0,    0,    0,    0,    0.90, 0,    0,    0.34],
  clap:  [0,    0,    0,    0,    0.58, 0,    0,    0,    0,    0,    0,    0,    0.64, 0,    0,    0],
  ch:    [0.72, 0.42, 0.65, 0.44, 0.72, 0.46, 0,    0.76, 0.72, 0.44, 0.65, 0.46, 0.72, 0.46, 0,    0.78],
  oh:    [0,    0,    0,    0,    0,    0,    0.66, 0,    0,    0,    0,    0,    0,    0,    0.68, 0],
  perc:  [0,    0,    0.52, 0,    0,    0,    0,    0.42, 0,    0.56, 0,    0,    0,    0.44, 0,    0],
};

export const DRUM_VOICE_ORDER: readonly DrumVoiceId[] = [
  "kick",
  "snare",
  "clap",
  "ch",
  "oh",
  "perc",
];

export interface SynthGrooveStep {
  /** Semitone offsets relative to current octave root */
  readonly offsets: readonly number[];
  /** Gate length in 16th-note steps */
  readonly gateSteps: number;
  readonly velocity: number;
}

/**
 * Braun / OP-1 inspired C-minor9 poly-synth chord & arp groove synced to sequencer steps.
 * Step enablement reads the user's live 16-step sequencer switches.
 */
export const SYNTH_GROOVE_STEPS: readonly (SynthGrooveStep | null)[] = [
  { offsets: [0, 3, 7, 14], gateSteps: 2.2, velocity: 0.78 },
  null,
  { offsets: [7], gateSteps: 0.85, velocity: 0.62 },
  { offsets: [10, 14], gateSteps: 1.4, velocity: 0.7 },
  null,
  { offsets: [12], gateSteps: 0.9, velocity: 0.65 },
  { offsets: [5, 8, 12], gateSteps: 1.8, velocity: 0.74 },
  null,
  { offsets: [3, 7, 10, 14], gateSteps: 2.1, velocity: 0.76 },
  null,
  { offsets: [7], gateSteps: 0.9, velocity: 0.6 },
  { offsets: [14], gateSteps: 1.1, velocity: 0.72 },
  null,
  { offsets: [-2, 5, 10, 14], gateSteps: 1.7, velocity: 0.72 },
  { offsets: [7], gateSteps: 0.85, velocity: 0.62 },
  null,
];
