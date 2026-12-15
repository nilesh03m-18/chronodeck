import { create } from "zustand";
import { SYNTH_PATCHES } from "@/audio/dspMath";
import type {
  AudioStatus,
  KnobId,
  SynthPatchId,
  SynthPatchParams,
} from "@/audio/types";
import {
  cloneDrumLanes,
  cloneSynthSteps,
  cloneTapeTracks,
  createEmptyDrumLanes,
  createEmptySynthSteps,
  createInitialTapeTracks,
  extractLaneBooleanMask,
  FACTORY_GROOVE_ORDER,
  getFactoryGroove,
} from "@/store/factoryGrooves";
import {
  clamp01,
  DEFAULT_OCTAVE,
  KNOB_META,
  MAX_OCTAVE,
  MIN_OCTAVE,
  octaveToBaseMidi,
} from "@/store/keyboardMap";
import {
  type DrumLanesState,
  type FactoryGrooveId,
  MAX_BPM,
  MAX_PATTERN_LENGTH,
  MAX_SWING,
  MAX_UNDO_DEPTH,
  MIN_BPM,
  MIN_PATTERN_LENGTH,
  MIN_SWING,
  type OledMode,
  SEQUENCER_STEPS,
  type SequencerLaneId,
  type SynthStepCell,
  type TapeNoteEvent,
  type TapeScrubImpulse,
  type TapeTrackId,
  type TapeTracksTuple,
  TAPE_TOTAL_STEPS,
  type UndoSnapshot,
} from "@/store/sequencerTypes";

export { SEQUENCER_STEPS };

export type ChassisFinish = "FIELD_SILVER" | "STEALTH_GRAPHITE";
export type CameraPreset = "studio" | "play" | "oled";

export const DEFAULT_BPM = 120.0;
export const DEFAULT_SWING = 10;

export const DEFAULT_SEQUENCER_PATTERN: readonly boolean[] = [
  true,
  false,
  false,
  true,
  false,
  false,
  true,
  false,
  true,
  false,
  true,
  false,
  false,
  true,
  false,
  false,
];

// Musical Braun/OP-1 demo sequence offsets relative to current octave root
export const DEMO_PATTERN_SEMITONES: readonly (number | null)[] = [
  0,
  null,
  7,
  10,
  null,
  12,
  7,
  null,
  3,
  null,
  7,
  14,
  null,
  10,
  7,
  null,
];

export const OLED_MODE_ORDER: readonly OledMode[] = [
  "TAPE",
  "SCOPE",
  "SEQ",
  "SYNTH",
];

const INITIAL_GROOVE = getFactoryGroove("night-drive");

export interface SynthState {
  finish: ChassisFinish;
  cameraPreset: CameraPreset;
  cameraRequestVersion: number;
  knobs: SynthPatchParams;
  activeKnob: KnobId | null;
  lastTouchedKnob: KnobId;
  lastKnobChangeAt: number;
  isDraggingKnob: boolean;
  isInteractingHardware: boolean;
  octave: number;
  pressedNotes: Record<number, boolean>;
  noteVelocities: Record<number, number>;
  loopActiveNotes: Record<number, boolean>;
  demoActiveNote: number | null;
  lastNote: number | null;
  isPlaying: boolean;
  isRecording: boolean;
  isDemoGroove: boolean;
  bpm: number;
  swing: number;
  patternLength: number;
  currentStep: number;
  tapeStep: number;
  selectedLane: SequencerLaneId;
  activeGrooveId: FactoryGrooveId | null;
  drumLanes: DrumLanesState;
  synthSteps: SynthStepCell[];
  sequencerSteps: boolean[];
  tapeTracks: TapeTracksTuple;
  activeTapeTrack: TapeTrackId;
  tapeQuantize: boolean;
  tapeScrubImpulse: TapeScrubImpulse;
  undoStack: UndoSnapshot[];
  oledMode: OledMode;
  showShortcuts: boolean;
  audioStatus: AudioStatus;
  patchIndex: SynthPatchId;
  foleyMuted: boolean;
  midiDeviceCount: number;

  setFinish: (finish: ChassisFinish) => void;
  toggleFinish: () => void;
  setCameraPreset: (preset: CameraPreset) => void;
  setKnobValue: (id: KnobId, value: number) => void;
  nudgeKnob: (id: KnobId, delta: number) => void;
  resetKnob: (id: KnobId) => void;
  setActiveKnob: (id: KnobId | null) => void;
  setDraggingKnob: (dragging: boolean) => void;
  setInteractingHardware: (interacting: boolean) => void;
  shiftOctave: (delta: number) => void;
  pressNote: (midi: number, velocity?: number) => void;
  releaseNote: (midi: number) => void;
  releaseAllNotes: () => void;
  setDemoActiveNote: (midi: number | null) => void;
  playTransport: () => void;
  stopTransport: () => void;
  togglePlay: () => void;
  toggleRecord: () => void;
  toggleDemoGroove: () => void;
  scrubTape: (barDelta: -1 | 1) => void;
  setSelectedLane: (lane: SequencerLaneId) => void;
  toggleLaneStep: (index: number) => void;
  toggleSequencerStep: (index: number) => void;
  clearActiveLane: () => void;
  clearAllPatterns: () => void;
  loadFactoryGroove: (id: FactoryGrooveId) => void;
  cycleFactoryGroove: (delta?: number) => void;
  advanceStep: () => void;
  syncStepFromAudio: (
    step: number,
    demoNote: number | null,
    tapeStep?: number,
    loopNotes?: readonly number[]
  ) => void;
  setBpm: (bpm: number) => void;
  setSwing: (swing: number) => void;
  setPatternLength: (length: number) => void;
  setActiveTapeTrack: (trackId: TapeTrackId) => void;
  toggleTapeTrackMute: (trackId: TapeTrackId) => void;
  toggleTapeTrackSolo: (trackId: TapeTrackId) => void;
  clearTapeTrack: (trackId: TapeTrackId) => void;
  toggleTapeQuantize: () => void;
  commitTapeNoteEvent: (
    trackId: TapeTrackId,
    event: TapeNoteEvent,
    captureUndo?: boolean
  ) => void;
  pushUndoSnapshot: () => void;
  undo: () => void;
  setOledMode: (mode: OledMode) => void;
  cycleOledMode: (delta?: number) => void;
  toggleShortcuts: () => void;
  setShowShortcuts: (show: boolean) => void;
  setAudioStatus: (status: AudioStatus) => void;
  setPatchIndex: (id: SynthPatchId) => void;
  cyclePatch: (delta: number) => void;
  toggleFoleyMuted: () => void;
  setMidiDeviceCount: (count: number) => void;
}

export const INITIAL_KNOBS: SynthPatchParams = {
  cutoff: KNOB_META.cutoff.defaultValue,
  resonance: KNOB_META.resonance.defaultValue,
  warmth: KNOB_META.warmth.defaultValue,
  space: KNOB_META.space.defaultValue,
};

function createSnapshotFromState(state: SynthState): UndoSnapshot {
  return {
    drumLanes: cloneDrumLanes(state.drumLanes),
    synthSteps: cloneSynthSteps(state.synthSteps),
    tapeTracks: cloneTapeTracks(state.tapeTracks),
    patternLength: state.patternLength,
    bpm: state.bpm,
    swing: state.swing,
  };
}

function appendUndoSnapshot(
  stack: readonly UndoSnapshot[],
  snapshot: UndoSnapshot
): UndoSnapshot[] {
  const next = [...stack, snapshot];
  if (next.length > MAX_UNDO_DEPTH) {
    return next.slice(next.length - MAX_UNDO_DEPTH);
  }
  return next;
}

export const useSynthStore = create<SynthState>((set, get) => ({
  finish: "FIELD_SILVER",
  cameraPreset: "studio",
  cameraRequestVersion: 0,
  knobs: { ...INITIAL_KNOBS },
  activeKnob: null,
  lastTouchedKnob: "cutoff",
  lastKnobChangeAt: 0,
  isDraggingKnob: false,
  isInteractingHardware: false,
  octave: DEFAULT_OCTAVE,
  pressedNotes: {},
  noteVelocities: {},
  loopActiveNotes: {},
  demoActiveNote: null,
  lastNote: null,
  isPlaying: false,
  isRecording: false,
  isDemoGroove: false,
  bpm: INITIAL_GROOVE.bpm,
  swing: INITIAL_GROOVE.swing,
  patternLength: INITIAL_GROOVE.patternLength,
  currentStep: 0,
  tapeStep: 0,
  selectedLane: "kick",
  activeGrooveId: INITIAL_GROOVE.id,
  drumLanes: cloneDrumLanes(INITIAL_GROOVE.drumLanes),
  synthSteps: cloneSynthSteps(INITIAL_GROOVE.synthSteps),
  sequencerSteps: extractLaneBooleanMask(
    "kick",
    INITIAL_GROOVE.drumLanes,
    INITIAL_GROOVE.synthSteps
  ),
  tapeTracks: createInitialTapeTracks(),
  activeTapeTrack: 0,
  tapeQuantize: true,
  tapeScrubImpulse: { dir: 1, version: 0 },
  undoStack: [],
  oledMode: "TAPE",
  showShortcuts: false,
  audioStatus: "standby",
  patchIndex: INITIAL_GROOVE.patchIndex,
  foleyMuted: false,
  midiDeviceCount: 0,

  setFinish: (finish) => set({ finish }),

  toggleFinish: () =>
    set((state) => ({
      finish:
        state.finish === "FIELD_SILVER" ? "STEALTH_GRAPHITE" : "FIELD_SILVER",
    })),

  setCameraPreset: (preset) =>
    set((state) => ({
      cameraPreset: preset,
      cameraRequestVersion: state.cameraRequestVersion + 1,
    })),

  setKnobValue: (id, value) =>
    set((state) => ({
      knobs: {
        ...state.knobs,
        [id]: clamp01(value),
      },
      lastTouchedKnob: id,
      lastKnobChangeAt: Date.now(),
    })),

  nudgeKnob: (id, delta) => {
    const current = get().knobs[id];
    get().setKnobValue(id, current + delta);
  },

  resetKnob: (id) => {
    get().setKnobValue(id, KNOB_META[id].defaultValue);
  },

  setActiveKnob: (id) => set({ activeKnob: id }),

  setDraggingKnob: (dragging) => set({ isDraggingKnob: dragging }),

  setInteractingHardware: (interacting) =>
    set({ isInteractingHardware: interacting }),

  shiftOctave: (delta) =>
    set((state) => {
      const next = Math.min(
        MAX_OCTAVE,
        Math.max(MIN_OCTAVE, state.octave + delta)
      );
      if (next === state.octave) return state;
      return {
        octave: next,
        pressedNotes: {},
        noteVelocities: {},
      };
    }),

  pressNote: (midi, velocity = 0.85) =>
    set((state) => {
      const safeVel = clamp01(velocity);
      if (state.pressedNotes[midi]) {
        return {
          lastNote: midi,
          noteVelocities: { ...state.noteVelocities, [midi]: safeVel },
        };
      }
      return {
        pressedNotes: { ...state.pressedNotes, [midi]: true },
        noteVelocities: { ...state.noteVelocities, [midi]: safeVel },
        lastNote: midi,
      };
    }),

  releaseNote: (midi) =>
    set((state) => {
      if (!state.pressedNotes[midi]) return state;
      const next = { ...state.pressedNotes };
      const nextVel = { ...state.noteVelocities };
      delete next[midi];
      delete nextVel[midi];
      return { pressedNotes: next, noteVelocities: nextVel };
    }),

  releaseAllNotes: () => set({ pressedNotes: {}, noteVelocities: {} }),

  setDemoActiveNote: (midi) => set({ demoActiveNote: midi }),

  playTransport: () =>
    set({
      isPlaying: true,
      isDemoGroove: true,
    }),

  stopTransport: () =>
    set((state) => {
      if (!state.isPlaying && !state.isDemoGroove) {
        return {
          tapeStep: 0,
          currentStep: 0,
          demoActiveNote: null,
          loopActiveNotes: {},
        };
      }
      return {
        isPlaying: false,
        isDemoGroove: false,
        demoActiveNote: null,
        loopActiveNotes: {},
      };
    }),

  togglePlay: () =>
    set((state) => {
      const nextPlaying = !state.isPlaying;
      if (!nextPlaying) {
        return {
          isPlaying: false,
          isDemoGroove: false,
          demoActiveNote: null,
          loopActiveNotes: {},
        };
      }
      return {
        isPlaying: true,
        isDemoGroove: true,
      };
    }),

  toggleRecord: () =>
    set((state) => ({
      isRecording: !state.isRecording,
    })),

  toggleDemoGroove: () =>
    set((state) => {
      const nextDemo = !state.isDemoGroove;
      if (nextDemo) {
        const stepCell = state.synthSteps[state.currentStep];
        const note =
          stepCell && stepCell.active && stepCell.notes.length > 0
            ? (stepCell.notes[stepCell.notes.length - 1] ?? null)
            : null;
        return {
          isDemoGroove: true,
          isPlaying: true,
          demoActiveNote: note,
          lastNote: note ?? state.lastNote,
        };
      }
      return {
        isDemoGroove: false,
        demoActiveNote: null,
        loopActiveNotes: {},
      };
    }),

  scrubTape: (barDelta) =>
    set((state) => {
      const nextTapeStep =
        (((state.tapeStep + barDelta * SEQUENCER_STEPS) % TAPE_TOTAL_STEPS) +
          TAPE_TOTAL_STEPS) %
        TAPE_TOTAL_STEPS;
      const nextPatternStep = nextTapeStep % state.patternLength;
      return {
        tapeStep: nextTapeStep,
        currentStep: nextPatternStep,
        tapeScrubImpulse: {
          dir: barDelta,
          version: state.tapeScrubImpulse.version + 1,
        },
      };
    }),

  setSelectedLane: (lane) =>
    set((state) => ({
      selectedLane: lane,
      sequencerSteps: extractLaneBooleanMask(
        lane,
        state.drumLanes,
        state.synthSteps
      ),
    })),

  toggleLaneStep: (index) =>
    set((state) => {
      if (index < 0 || index >= SEQUENCER_STEPS) return state;

      const snapshot = createSnapshotFromState(state);
      const nextUndo = appendUndoSnapshot(state.undoStack, snapshot);

      if (state.selectedLane === "synth") {
        const nextSynth = cloneSynthSteps(state.synthSteps);
        const currentCell = nextSynth[index];
        if (!currentCell) return state;

        const heldNotes = Object.keys(state.pressedNotes)
          .map((n) => Number(n))
          .filter((n) => Number.isFinite(n))
          .sort((a, b) => a - b);

        if (heldNotes.length > 0) {
          nextSynth[index] = {
            active: true,
            notes: heldNotes,
            velocity: 0.82,
            gateSteps: currentCell.gateSteps > 0 ? currentCell.gateSteps : 1.5,
          };
        } else if (currentCell.active) {
          nextSynth[index] = {
            ...currentCell,
            active: false,
          };
        } else {
          const fallbackNote = state.lastNote ?? octaveToBaseMidi(state.octave);
          nextSynth[index] = {
            active: true,
            notes:
              currentCell.notes.length > 0
                ? [...currentCell.notes]
                : [fallbackNote],
            velocity: currentCell.velocity > 0 ? currentCell.velocity : 0.78,
            gateSteps: currentCell.gateSteps > 0 ? currentCell.gateSteps : 1.4,
          };
        }

        return {
          synthSteps: nextSynth,
          sequencerSteps: extractLaneBooleanMask(
            "synth",
            state.drumLanes,
            nextSynth
          ),
          undoStack: nextUndo,
        };
      }

      const nextDrums = cloneDrumLanes(state.drumLanes);
      const laneRow = nextDrums[state.selectedLane];
      const cell = laneRow[index];
      if (!cell) return state;

      laneRow[index] = {
        active: !cell.active,
        velocity: cell.velocity > 0 ? cell.velocity : 0.85,
        accent: cell.accent,
      };

      return {
        drumLanes: nextDrums,
        sequencerSteps: extractLaneBooleanMask(
          state.selectedLane,
          nextDrums,
          state.synthSteps
        ),
        undoStack: nextUndo,
      };
    }),

  toggleSequencerStep: (index) => {
    get().toggleLaneStep(index);
  },

  clearActiveLane: () =>
    set((state) => {
      const snapshot = createSnapshotFromState(state);
      const nextUndo = appendUndoSnapshot(state.undoStack, snapshot);

      if (state.selectedLane === "synth") {
        const emptySynth = createEmptySynthSteps();
        return {
          synthSteps: emptySynth,
          sequencerSteps: extractLaneBooleanMask(
            "synth",
            state.drumLanes,
            emptySynth
          ),
          activeGrooveId: null,
          undoStack: nextUndo,
        };
      }

      const nextDrums = cloneDrumLanes(state.drumLanes);
      nextDrums[state.selectedLane] = nextDrums[state.selectedLane].map(
        (cell) => ({
          ...cell,
          active: false,
        })
      );

      return {
        drumLanes: nextDrums,
        sequencerSteps: extractLaneBooleanMask(
          state.selectedLane,
          nextDrums,
          state.synthSteps
        ),
        activeGrooveId: null,
        undoStack: nextUndo,
      };
    }),

  clearAllPatterns: () =>
    set((state) => {
      const snapshot = createSnapshotFromState(state);
      const nextUndo = appendUndoSnapshot(state.undoStack, snapshot);
      const emptyDrums = createEmptyDrumLanes();
      const emptySynth = createEmptySynthSteps();
      return {
        drumLanes: emptyDrums,
        synthSteps: emptySynth,
        sequencerSteps: extractLaneBooleanMask(
          state.selectedLane,
          emptyDrums,
          emptySynth
        ),
        activeGrooveId: null,
        undoStack: nextUndo,
      };
    }),

  loadFactoryGroove: (id) =>
    set((state) => {
      const groove = getFactoryGroove(id);
      const snapshot = createSnapshotFromState(state);
      const nextUndo = appendUndoSnapshot(state.undoStack, snapshot);
      const nextDrums = cloneDrumLanes(groove.drumLanes);
      const nextSynth = cloneSynthSteps(groove.synthSteps);
      return {
        activeGrooveId: id,
        drumLanes: nextDrums,
        synthSteps: nextSynth,
        bpm: groove.bpm,
        swing: groove.swing,
        patternLength: groove.patternLength,
        patchIndex: groove.patchIndex,
        currentStep: state.currentStep % groove.patternLength,
        sequencerSteps: extractLaneBooleanMask(
          state.selectedLane,
          nextDrums,
          nextSynth
        ),
        undoStack: nextUndo,
      };
    }),

  cycleFactoryGroove: (delta = 1) => {
    const state = get();
    const currentIdx = state.activeGrooveId
      ? FACTORY_GROOVE_ORDER.indexOf(state.activeGrooveId)
      : -1;
    const count = FACTORY_GROOVE_ORDER.length;
    const nextIdx =
      currentIdx < 0
        ? 0
        : (((currentIdx + delta) % count) + count) % count;
    const nextId = FACTORY_GROOVE_ORDER[nextIdx] ?? "night-drive";
    state.loadFactoryGroove(nextId);
  },

  advanceStep: () =>
    set((state) => {
      const len = Math.max(
        MIN_PATTERN_LENGTH,
        Math.min(MAX_PATTERN_LENGTH, state.patternLength)
      );
      const nextStep = (state.currentStep + 1) % len;
      const nextTapeStep = (state.tapeStep + 1) % TAPE_TOTAL_STEPS;
      if (!state.isDemoGroove) {
        return { currentStep: nextStep, tapeStep: nextTapeStep };
      }
      const stepCell = state.synthSteps[nextStep];
      const nextNotes =
        stepCell && stepCell.active && stepCell.notes.length > 0
          ? stepCell.notes
          : [];
      const nextDemoNote = nextNotes[nextNotes.length - 1] ?? null;
      const nextLoopMap: Record<number, boolean> = {};
      for (const midi of nextNotes) {
        nextLoopMap[midi] = true;
      }
      return {
        currentStep: nextStep,
        tapeStep: nextTapeStep,
        demoActiveNote: nextDemoNote,
        loopActiveNotes: nextLoopMap,
        lastNote: nextDemoNote ?? state.lastNote,
      };
    }),

  syncStepFromAudio: (step, demoNote, tapeStep, loopNotes) =>
    set((state) => {
      const len = Math.max(
        MIN_PATTERN_LENGTH,
        Math.min(MAX_PATTERN_LENGTH, state.patternLength)
      );
      const safeStep = ((step % len) + len) % len;
      const safeTape =
        tapeStep !== undefined
          ? ((tapeStep % TAPE_TOTAL_STEPS) + TAPE_TOTAL_STEPS) %
            TAPE_TOTAL_STEPS
          : state.tapeStep;

      const nextLoopMap: Record<number, boolean> = {};
      if (loopNotes) {
        for (const midi of loopNotes) {
          nextLoopMap[midi] = true;
        }
      } else if (demoNote !== null) {
        nextLoopMap[demoNote] = true;
      }

      return {
        currentStep: safeStep,
        tapeStep: safeTape,
        demoActiveNote: demoNote,
        loopActiveNotes: nextLoopMap,
        lastNote: demoNote ?? state.lastNote,
      };
    }),

  setBpm: (bpm) =>
    set({
      bpm: Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm * 10) / 10)),
    }),

  setSwing: (swing) =>
    set({
      swing: Math.min(MAX_SWING, Math.max(MIN_SWING, Math.round(swing))),
    }),

  setPatternLength: (length) =>
    set((state) => {
      const clamped = Math.min(
        MAX_PATTERN_LENGTH,
        Math.max(MIN_PATTERN_LENGTH, Math.round(length))
      );
      return {
        patternLength: clamped,
        currentStep: state.currentStep % clamped,
      };
    }),

  setActiveTapeTrack: (trackId) => set({ activeTapeTrack: trackId }),

  toggleTapeTrackMute: (trackId) =>
    set((state) => {
      const nextTracks = cloneTapeTracks(state.tapeTracks);
      nextTracks[trackId].muted = !nextTracks[trackId].muted;
      return { tapeTracks: nextTracks };
    }),

  toggleTapeTrackSolo: (trackId) =>
    set((state) => {
      const nextTracks = cloneTapeTracks(state.tapeTracks);
      nextTracks[trackId].solo = !nextTracks[trackId].solo;
      return { tapeTracks: nextTracks };
    }),

  clearTapeTrack: (trackId) =>
    set((state) => {
      const snapshot = createSnapshotFromState(state);
      const nextUndo = appendUndoSnapshot(state.undoStack, snapshot);
      const nextTracks = cloneTapeTracks(state.tapeTracks);
      nextTracks[trackId].events = [];
      return {
        tapeTracks: nextTracks,
        undoStack: nextUndo,
      };
    }),

  toggleTapeQuantize: () =>
    set((state) => ({ tapeQuantize: !state.tapeQuantize })),

  commitTapeNoteEvent: (trackId, event, captureUndo = true) =>
    set((state) => {
      const nextUndo = captureUndo
        ? appendUndoSnapshot(state.undoStack, createSnapshotFromState(state))
        : state.undoStack;
      const nextTracks = cloneTapeTracks(state.tapeTracks);
      nextTracks[trackId].events.push({ ...event });
      return {
        tapeTracks: nextTracks,
        undoStack: nextUndo,
      };
    }),

  pushUndoSnapshot: () =>
    set((state) => ({
      undoStack: appendUndoSnapshot(
        state.undoStack,
        createSnapshotFromState(state)
      ),
    })),

  undo: () =>
    set((state) => {
      if (state.undoStack.length === 0) return state;
      const nextStack = state.undoStack.slice(0, -1);
      const prev = state.undoStack[state.undoStack.length - 1];
      if (!prev) return state;

      const restoredDrums = cloneDrumLanes(prev.drumLanes);
      const restoredSynth = cloneSynthSteps(prev.synthSteps);
      const restoredTracks = cloneTapeTracks(prev.tapeTracks);

      return {
        drumLanes: restoredDrums,
        synthSteps: restoredSynth,
        tapeTracks: restoredTracks,
        patternLength: prev.patternLength,
        bpm: prev.bpm,
        swing: prev.swing,
        currentStep: state.currentStep % prev.patternLength,
        sequencerSteps: extractLaneBooleanMask(
          state.selectedLane,
          restoredDrums,
          restoredSynth
        ),
        undoStack: nextStack,
      };
    }),

  setOledMode: (mode) => set({ oledMode: mode }),

  cycleOledMode: (delta = 1) =>
    set((state) => {
      const idx = OLED_MODE_ORDER.indexOf(state.oledMode);
      const count = OLED_MODE_ORDER.length;
      const nextIdx = (((idx + delta) % count) + count) % count;
      return { oledMode: OLED_MODE_ORDER[nextIdx] ?? "TAPE" };
    }),

  toggleShortcuts: () =>
    set((state) => ({ showShortcuts: !state.showShortcuts })),

  setShowShortcuts: (show) => set({ showShortcuts: show }),

  setAudioStatus: (audioStatus) => set({ audioStatus }),

  setPatchIndex: (patchIndex) => set({ patchIndex }),

  cyclePatch: (delta) =>
    set((state) => {
      const count = SYNTH_PATCHES.length;
      const next = (((state.patchIndex + delta) % count) + count) % count;
      return { patchIndex: next as SynthPatchId };
    }),

  toggleFoleyMuted: () =>
    set((state) => ({ foleyMuted: !state.foleyMuted })),

  setMidiDeviceCount: (midiDeviceCount) => set({ midiDeviceCount }),
}));
