import type { DrumVoiceId, SynthPatchId } from "@/audio/types";
import {
  DRUM_LANE_ORDER,
  type DrumLanesState,
  type DrumStepCell,
  type FactoryGrooveId,
  SEQUENCER_STEPS,
  type SequencerLaneId,
  type SynthStepCell,
  type TapeTracksTuple,
} from "@/store/sequencerTypes";

export interface FactoryGrooveDefinition {
  readonly id: FactoryGrooveId;
  readonly code: string;
  readonly name: string;
  readonly displayLabel: string;
  readonly shortLabel: string;
  readonly bpm: number;
  readonly swing: number;
  readonly patchIndex: SynthPatchId;
  readonly patternLength: number;
  readonly drumLanes: DrumLanesState;
  readonly synthSteps: SynthStepCell[];
}

function makeDrumRow(velocities: readonly number[]): DrumStepCell[] {
  return Array.from({ length: SEQUENCER_STEPS }, (_, idx) => {
    const v = velocities[idx] ?? 0;
    return {
      active: v > 0,
      velocity: v > 0 ? v : 0.85,
      accent: v >= 0.9,
    };
  });
}

function makeDrumLanes(
  patterns: Record<DrumVoiceId, readonly number[]>
): DrumLanesState {
  return {
    kick: makeDrumRow(patterns.kick),
    snare: makeDrumRow(patterns.snare),
    clap: makeDrumRow(patterns.clap),
    ch: makeDrumRow(patterns.ch),
    oh: makeDrumRow(patterns.oh),
    perc: makeDrumRow(patterns.perc),
  };
}

interface SynthStepSeed {
  notes: readonly number[];
  gateSteps: number;
  velocity: number;
}

function makeSynthRow(
  seeds: Readonly<Record<number, SynthStepSeed>>
): SynthStepCell[] {
  return Array.from({ length: SEQUENCER_STEPS }, (_, idx) => {
    const seed = seeds[idx];
    if (!seed) {
      return {
        active: false,
        notes: [],
        velocity: 0.78,
        gateSteps: 1.4,
      };
    }
    return {
      active: true,
      notes: [...seed.notes],
      velocity: seed.velocity,
      gateSteps: seed.gateSteps,
    };
  });
}

export const FACTORY_GROOVES: Readonly<
  Record<FactoryGrooveId, FactoryGrooveDefinition>
> = {
  "night-drive": {
    id: "night-drive",
    code: "01",
    name: "NIGHT DRIVE",
    displayLabel: "01 NIGHT DRIVE",
    shortLabel: "G1 DRIVE",
    bpm: 120.0,
    swing: 10,
    patchIndex: 0,
    patternLength: 16,
    drumLanes: makeDrumLanes({
      kick:  [0.95, 0,    0,    0,    0.78, 0,    0.65, 0,    0.92, 0,    0.62, 0,    0,    0,    0.74, 0],
      snare: [0,    0,    0,    0,    0.88, 0,    0,    0,    0,    0,    0,    0,    0.90, 0,    0,    0.34],
      clap:  [0,    0,    0,    0,    0.58, 0,    0,    0,    0,    0,    0,    0,    0.64, 0,    0,    0],
      ch:    [0.72, 0.42, 0.65, 0.44, 0.72, 0.46, 0,    0.76, 0.72, 0.44, 0.65, 0.46, 0.72, 0.46, 0,    0.78],
      oh:    [0,    0,    0,    0,    0,    0,    0.66, 0,    0,    0,    0,    0,    0,    0,    0.68, 0],
      perc:  [0,    0,    0.52, 0,    0,    0,    0,    0.42, 0,    0.56, 0,    0,    0,    0.44, 0,    0],
    }),
    synthSteps: makeSynthRow({
      0:  { notes: [60, 63, 67, 74], gateSteps: 2.2, velocity: 0.78 },
      2:  { notes: [67], gateSteps: 0.85, velocity: 0.62 },
      3:  { notes: [70, 74], gateSteps: 1.4, velocity: 0.7 },
      5:  { notes: [72], gateSteps: 0.9, velocity: 0.65 },
      6:  { notes: [65, 68, 72], gateSteps: 1.8, velocity: 0.74 },
      8:  { notes: [63, 67, 70, 74], gateSteps: 2.1, velocity: 0.76 },
      10: { notes: [67], gateSteps: 0.9, velocity: 0.6 },
      11: { notes: [74], gateSteps: 1.1, velocity: 0.72 },
      13: { notes: [58, 65, 70, 74], gateSteps: 1.7, velocity: 0.72 },
      14: { notes: [67], gateSteps: 0.85, velocity: 0.62 },
    }),
  },
  "tokyo-tape": {
    id: "tokyo-tape",
    code: "02",
    name: "TOKYO TAPE",
    displayLabel: "02 TOKYO TAPE",
    shortLabel: "G2 TOKYO",
    bpm: 98.0,
    swing: 36,
    patchIndex: 1,
    patternLength: 16,
    drumLanes: makeDrumLanes({
      kick:  [0.94, 0,    0,    0.66, 0,    0,    0,    0.58, 0.86, 0,    0.72, 0,    0,    0,    0,    0],
      snare: [0,    0,    0,    0,    0.90, 0,    0,    0.28, 0,    0,    0,    0,    0.92, 0,    0,    0.36],
      clap:  [0,    0,    0,    0,    0.42, 0,    0,    0,    0,    0,    0,    0,    0.48, 0,    0,    0],
      ch:    [0.64, 0.34, 0.56, 0.32, 0.62, 0.38, 0.55, 0.34, 0.64, 0.36, 0.52, 0.34, 0.66, 0.38, 0,    0.6],
      oh:    [0,    0,    0,    0,    0,    0,    0,    0,    0,    0,    0,    0,    0,    0,    0.58, 0],
      perc:  [0,    0,    0.48, 0,    0,    0.42, 0,    0,    0,    0.52, 0,    0.38, 0,    0.45, 0,    0],
    }),
    synthSteps: makeSynthRow({
      0:  { notes: [53, 60, 64, 67, 69], gateSteps: 3.6, velocity: 0.72 },
      4:  { notes: [60, 64, 69], gateSteps: 1.5, velocity: 0.54 },
      7:  { notes: [55, 62, 65, 70], gateSteps: 2.8, velocity: 0.7 },
      11: { notes: [62, 65, 72], gateSteps: 1.4, velocity: 0.58 },
      12: { notes: [48, 60, 64, 67, 71], gateSteps: 3.4, velocity: 0.74 },
    }),
  },
  "acid-field": {
    id: "acid-field",
    code: "03",
    name: "ACID FIELD",
    displayLabel: "03 ACID FIELD",
    shortLabel: "G3 ACID",
    bpm: 128.0,
    swing: 6,
    patchIndex: 2,
    patternLength: 16,
    drumLanes: makeDrumLanes({
      kick:  [0.98, 0,    0,    0,    0.94, 0,    0,    0,    0.96, 0,    0,    0,    0.94, 0,    0,    0],
      snare: [0,    0,    0,    0,    0.72, 0,    0,    0,    0,    0,    0,    0,    0.78, 0,    0,    0],
      clap:  [0,    0,    0,    0,    0.84, 0,    0,    0,    0,    0,    0,    0,    0.86, 0,    0,    0.44],
      ch:    [0.54, 0.42, 0,    0.66, 0.54, 0.44, 0,    0.68, 0.54, 0.42, 0,    0.66, 0.54, 0.46, 0,    0.7],
      oh:    [0,    0,    0.76, 0,    0,    0,    0.78, 0,    0,    0,    0.76, 0,    0,    0,    0.78, 0],
      perc:  [0,    0.48, 0,    0.58, 0,    0,    0.46, 0,    0,    0.54, 0,    0,    0,    0.62, 0,    0.5],
    }),
    synthSteps: makeSynthRow({
      0:  { notes: [48], gateSteps: 0.9, velocity: 0.92 },
      1:  { notes: [48], gateSteps: 0.75, velocity: 0.66 },
      3:  { notes: [51], gateSteps: 0.85, velocity: 0.86 },
      4:  { notes: [55], gateSteps: 0.8, velocity: 0.78 },
      6:  { notes: [60], gateSteps: 1.1, velocity: 0.94 },
      7:  { notes: [58], gateSteps: 0.75, velocity: 0.72 },
      8:  { notes: [48], gateSteps: 0.9, velocity: 0.88 },
      10: { notes: [55], gateSteps: 0.85, velocity: 0.82 },
      11: { notes: [51], gateSteps: 0.75, velocity: 0.76 },
      12: { notes: [60, 67], gateSteps: 1.25, velocity: 0.9 },
      14: { notes: [58], gateSteps: 0.8, velocity: 0.8 },
      15: { notes: [55], gateSteps: 0.75, velocity: 0.74 },
    }),
  },
};

export const FACTORY_GROOVE_ORDER: readonly FactoryGrooveId[] = [
  "night-drive",
  "tokyo-tape",
  "acid-field",
];

export function getFactoryGroove(id: FactoryGrooveId): FactoryGrooveDefinition {
  return FACTORY_GROOVES[id];
}

export function cloneDrumLanes(lanes: DrumLanesState): DrumLanesState {
  const result = {} as DrumLanesState;
  for (const voice of DRUM_LANE_ORDER) {
    result[voice] = lanes[voice].map((cell) => ({
      active: cell.active,
      velocity: cell.velocity,
      accent: cell.accent,
    }));
  }
  return result;
}

export function cloneSynthSteps(steps: readonly SynthStepCell[]): SynthStepCell[] {
  return steps.map((cell) => ({
    active: cell.active,
    notes: [...cell.notes],
    velocity: cell.velocity,
    gateSteps: cell.gateSteps,
  }));
}

export function cloneTapeTracks(tracks: TapeTracksTuple): TapeTracksTuple {
  return [
    {
      ...tracks[0],
      events: tracks[0].events.map((ev) => ({ ...ev })),
    },
    {
      ...tracks[1],
      events: tracks[1].events.map((ev) => ({ ...ev })),
    },
    {
      ...tracks[2],
      events: tracks[2].events.map((ev) => ({ ...ev })),
    },
    {
      ...tracks[3],
      events: tracks[3].events.map((ev) => ({ ...ev })),
    },
  ];
}

export function createEmptyDrumLanes(): DrumLanesState {
  const zeroRow = Array.from({ length: SEQUENCER_STEPS }, () => 0);
  return makeDrumLanes({
    kick: zeroRow,
    snare: zeroRow,
    clap: zeroRow,
    ch: zeroRow,
    oh: zeroRow,
    perc: zeroRow,
  });
}

export function createEmptySynthSteps(): SynthStepCell[] {
  return makeSynthRow({});
}

export function createInitialTapeTracks(): TapeTracksTuple {
  return [
    {
      id: 0,
      name: "TRK 01",
      colorHex: "#FF5500",
      muted: false,
      solo: false,
      events: [],
    },
    {
      id: 1,
      name: "TRK 02",
      colorHex: "#3B82F6",
      muted: false,
      solo: false,
      events: [],
    },
    {
      id: 2,
      name: "TRK 03",
      colorHex: "#10B981",
      muted: false,
      solo: false,
      events: [],
    },
    {
      id: 3,
      name: "TRK 04",
      colorHex: "#EAB308",
      muted: false,
      solo: false,
      events: [],
    },
  ];
}

export function extractLaneBooleanMask(
  lane: SequencerLaneId,
  drumLanes: DrumLanesState,
  synthSteps: readonly SynthStepCell[]
): boolean[] {
  if (lane === "synth") {
    return synthSteps.map((s) => s.active);
  }
  return drumLanes[lane].map((c) => c.active);
}
