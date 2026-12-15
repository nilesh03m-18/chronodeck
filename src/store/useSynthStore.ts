import { create } from "zustand";
import { SYNTH_PATCHES } from "@/audio/dspMath";
import type {
  AudioStatus,
  KnobId,
  SynthPatchId,
  SynthPatchParams,
} from "@/audio/types";
import type { RoomSynthSnapshot } from "@/lib/jamProtocol";
import type { PatchCodecPayload } from "@/lib/patchCodec";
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
  DRUM_LANE_ORDER,
  type DrumLanesState,
  type DrumStepCell,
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

export type LocalSynthAction =
  | {
      type: "NOTE_ON";
      midi: number;
      velocity: number;
      patchIndex: SynthPatchId;
    }
  | { type: "NOTE_OFF"; midi: number }
  | { type: "RELEASE_ALL_NOTES"; released: number[] }
  | { type: "KNOB_UPDATE"; knob: KnobId; value: number }
  | {
      type: "STEP_TOGGLE";
      lane: SequencerLaneId;
      stepIndex: number;
      drumCell?: DrumStepCell;
      synthCell?: SynthStepCell;
    }
  | { type: "GROOVE_LOAD"; grooveId: FactoryGrooveId }
  | { type: "PATTERN_CLEAR"; scope: "lane" | "all"; lane?: SequencerLaneId }
  | {
      type: "PARAM_UPDATE";
      bpm?: number;
      swing?: number;
      patchIndex?: SynthPatchId;
      patternLength?: number;
      tapeQuantize?: boolean;
    }
  | { type: "TAPE_EVENT_ADD"; trackId: TapeTrackId; event: TapeNoteEvent }
  | {
      type: "TAPE_TRACK_UPDATE";
      action: "mute" | "solo" | "clear" | "undo";
      trackId?: TapeTrackId;
      value?: boolean;
    }
  | {
      type: "TRANSPORT_SYNC";
      isPlaying: boolean;
      startStep: number;
      bpm: number;
      scrubDir?: -1 | 1;
    };

let jamOutboundSink: ((action: LocalSynthAction) => void) | null = null;

export function registerJamOutboundSink(
  sink: ((action: LocalSynthAction) => void) | null
): void {
  jamOutboundSink = sink;
}

function emitLocalAction(action: LocalSynthAction): void {
  if (jamOutboundSink) {
    jamOutboundSink(action);
  }
}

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

  // Remote multiplayer synchronization actions (never re-emit outbound WS actions)
  applyRemoteSnapshot: (snapshot: RoomSynthSnapshot) => void;
  applyRemoteKnob: (id: KnobId, value: number) => void;
  applyRemoteStepToggle: (
    lane: SequencerLaneId,
    stepIndex: number,
    drumCell?: DrumStepCell,
    synthCell?: SynthStepCell
  ) => void;
  applyRemotePatternClear: (
    scope: "lane" | "all",
    lane?: SequencerLaneId
  ) => void;
  applyRemoteParamUpdate: (params: {
    bpm?: number;
    swing?: number;
    patchIndex?: SynthPatchId;
    patternLength?: number;
    tapeQuantize?: boolean;
  }) => void;
  applyRemoteTapeEvent: (trackId: TapeTrackId, event: TapeNoteEvent) => void;
  applyRemoteTapeTrackUpdate: (
    action: "mute" | "solo" | "clear" | "undo",
    trackId?: TapeTrackId,
    value?: boolean,
    restoredState?: RoomSynthSnapshot
  ) => void;
  applyRemoteTransport: (
    isPlaying: boolean,
    tapeStep: number,
    bpm: number,
    scrubDir?: -1 | 1
  ) => void;
  hydrateFromPatchPayload: (payload: PatchCodecPayload) => void;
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

  setKnobValue: (id, value) => {
    const clamped = clamp01(value);
    set((state) => ({
      knobs: {
        ...state.knobs,
        [id]: clamped,
      },
      lastTouchedKnob: id,
      lastKnobChangeAt: Date.now(),
    }));
    emitLocalAction({ type: "KNOB_UPDATE", knob: id, value: clamped });
  },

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

  shiftOctave: (delta) => {
    const prevPressed = Object.keys(get().pressedNotes)
      .map(Number)
      .filter(Number.isFinite);
    let shifted = false;
    set((state) => {
      const next = Math.min(
        MAX_OCTAVE,
        Math.max(MIN_OCTAVE, state.octave + delta)
      );
      if (next === state.octave) return state;
      shifted = true;
      return {
        octave: next,
        pressedNotes: {},
        noteVelocities: {},
      };
    });
    if (shifted && prevPressed.length > 0) {
      emitLocalAction({ type: "RELEASE_ALL_NOTES", released: prevPressed });
    }
  },

  pressNote: (midi, velocity = 0.85) => {
    const safeVel = clamp01(velocity);
    const wasPressed = Boolean(get().pressedNotes[midi]);
    set((state) => {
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
    });
    if (!wasPressed) {
      emitLocalAction({
        type: "NOTE_ON",
        midi,
        velocity: safeVel,
        patchIndex: get().patchIndex,
      });
    }
  },

  releaseNote: (midi) => {
    if (!get().pressedNotes[midi]) return;
    set((state) => {
      if (!state.pressedNotes[midi]) return state;
      const next = { ...state.pressedNotes };
      const nextVel = { ...state.noteVelocities };
      delete next[midi];
      delete nextVel[midi];
      return { pressedNotes: next, noteVelocities: nextVel };
    });
    emitLocalAction({ type: "NOTE_OFF", midi });
  },

  releaseAllNotes: () => {
    const prevPressed = Object.keys(get().pressedNotes)
      .map(Number)
      .filter(Number.isFinite);
    set({ pressedNotes: {}, noteVelocities: {} });
    if (prevPressed.length > 0) {
      emitLocalAction({ type: "RELEASE_ALL_NOTES", released: prevPressed });
    }
  },

  setDemoActiveNote: (midi) => set({ demoActiveNote: midi }),

  playTransport: () => {
    const state = get();
    set({
      isPlaying: true,
      isDemoGroove: true,
    });
    emitLocalAction({
      type: "TRANSPORT_SYNC",
      isPlaying: true,
      startStep: state.tapeStep,
      bpm: state.bpm,
    });
  },

  stopTransport: () => {
    const prev = get();
    const nextTapeStep = !prev.isPlaying && !prev.isDemoGroove ? 0 : prev.tapeStep;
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
    });
    emitLocalAction({
      type: "TRANSPORT_SYNC",
      isPlaying: false,
      startStep: nextTapeStep,
      bpm: prev.bpm,
    });
  },

  togglePlay: () => {
    const prev = get();
    const nextPlaying = !prev.isPlaying;
    set((state) => {
      const next = !state.isPlaying;
      if (!next) {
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
    });
    emitLocalAction({
      type: "TRANSPORT_SYNC",
      isPlaying: nextPlaying,
      startStep: get().tapeStep,
      bpm: prev.bpm,
    });
  },

  toggleRecord: () =>
    set((state) => ({
      isRecording: !state.isRecording,
    })),

  toggleDemoGroove: () => {
    const wasPlaying = get().isPlaying;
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
    });
    const after = get();
    if (!wasPlaying && after.isPlaying) {
      emitLocalAction({
        type: "TRANSPORT_SYNC",
        isPlaying: true,
        startStep: after.tapeStep,
        bpm: after.bpm,
      });
    }
  },

  scrubTape: (barDelta) => {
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
    });
    const after = get();
    emitLocalAction({
      type: "TRANSPORT_SYNC",
      isPlaying: after.isPlaying,
      startStep: after.tapeStep,
      bpm: after.bpm,
      scrubDir: barDelta,
    });
  },

  setSelectedLane: (lane) =>
    set((state) => ({
      selectedLane: lane,
      sequencerSteps: extractLaneBooleanMask(
        lane,
        state.drumLanes,
        state.synthSteps
      ),
    })),

  toggleLaneStep: (index) => {
    if (index < 0 || index >= SEQUENCER_STEPS) return;
    const lane = get().selectedLane;
    let updatedDrumCell: DrumStepCell | undefined;
    let updatedSynthCell: SynthStepCell | undefined;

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

        let nextCell: SynthStepCell;
        if (heldNotes.length > 0) {
          nextCell = {
            active: true,
            notes: heldNotes,
            velocity: 0.82,
            gateSteps: currentCell.gateSteps > 0 ? currentCell.gateSteps : 1.5,
          };
        } else if (currentCell.active) {
          nextCell = {
            ...currentCell,
            active: false,
          };
        } else {
          const fallbackNote = state.lastNote ?? octaveToBaseMidi(state.octave);
          nextCell = {
            active: true,
            notes:
              currentCell.notes.length > 0
                ? [...currentCell.notes]
                : [fallbackNote],
            velocity: currentCell.velocity > 0 ? currentCell.velocity : 0.78,
            gateSteps: currentCell.gateSteps > 0 ? currentCell.gateSteps : 1.4,
          };
        }
        nextSynth[index] = nextCell;
        updatedSynthCell = nextCell;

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

      const nextDrumCell: DrumStepCell = {
        active: !cell.active,
        velocity: cell.velocity > 0 ? cell.velocity : 0.85,
        accent: cell.accent,
      };
      laneRow[index] = nextDrumCell;
      updatedDrumCell = nextDrumCell;

      return {
        drumLanes: nextDrums,
        sequencerSteps: extractLaneBooleanMask(
          state.selectedLane,
          nextDrums,
          state.synthSteps
        ),
        undoStack: nextUndo,
      };
    });

    if (updatedDrumCell || updatedSynthCell) {
      emitLocalAction({
        type: "STEP_TOGGLE",
        lane,
        stepIndex: index,
        ...(updatedDrumCell ? { drumCell: updatedDrumCell } : {}),
        ...(updatedSynthCell ? { synthCell: updatedSynthCell } : {}),
      });
    }
  },

  toggleSequencerStep: (index) => {
    get().toggleLaneStep(index);
  },

  clearActiveLane: () => {
    const lane = get().selectedLane;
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
    });
    emitLocalAction({ type: "PATTERN_CLEAR", scope: "lane", lane });
  },

  clearAllPatterns: () => {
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
    });
    emitLocalAction({ type: "PATTERN_CLEAR", scope: "all" });
  },

  loadFactoryGroove: (id) => {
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
    });
    emitLocalAction({ type: "GROOVE_LOAD", grooveId: id });
  },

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

  setBpm: (bpm) => {
    const clamped = Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm * 10) / 10));
    set({ bpm: clamped });
    emitLocalAction({ type: "PARAM_UPDATE", bpm: clamped });
  },

  setSwing: (swing) => {
    const clamped = Math.min(MAX_SWING, Math.max(MIN_SWING, Math.round(swing)));
    set({ swing: clamped });
    emitLocalAction({ type: "PARAM_UPDATE", swing: clamped });
  },

  setPatternLength: (length) => {
    const clamped = Math.min(
      MAX_PATTERN_LENGTH,
      Math.max(MIN_PATTERN_LENGTH, Math.round(length))
    );
    set((state) => ({
      patternLength: clamped,
      currentStep: state.currentStep % clamped,
    }));
    emitLocalAction({ type: "PARAM_UPDATE", patternLength: clamped });
  },

  setActiveTapeTrack: (trackId) => set({ activeTapeTrack: trackId }),

  toggleTapeTrackMute: (trackId) => {
    set((state) => {
      const nextTracks = cloneTapeTracks(state.tapeTracks);
      nextTracks[trackId].muted = !nextTracks[trackId].muted;
      return { tapeTracks: nextTracks };
    });
    const nextVal = get().tapeTracks[trackId].muted;
    emitLocalAction({
      type: "TAPE_TRACK_UPDATE",
      action: "mute",
      trackId,
      value: nextVal,
    });
  },

  toggleTapeTrackSolo: (trackId) => {
    set((state) => {
      const nextTracks = cloneTapeTracks(state.tapeTracks);
      nextTracks[trackId].solo = !nextTracks[trackId].solo;
      return { tapeTracks: nextTracks };
    });
    const nextVal = get().tapeTracks[trackId].solo;
    emitLocalAction({
      type: "TAPE_TRACK_UPDATE",
      action: "solo",
      trackId,
      value: nextVal,
    });
  },

  clearTapeTrack: (trackId) => {
    set((state) => {
      const snapshot = createSnapshotFromState(state);
      const nextUndo = appendUndoSnapshot(state.undoStack, snapshot);
      const nextTracks = cloneTapeTracks(state.tapeTracks);
      nextTracks[trackId].events = [];
      return {
        tapeTracks: nextTracks,
        undoStack: nextUndo,
      };
    });
    emitLocalAction({
      type: "TAPE_TRACK_UPDATE",
      action: "clear",
      trackId,
    });
  },

  toggleTapeQuantize: () => {
    set((state) => ({ tapeQuantize: !state.tapeQuantize }));
    emitLocalAction({
      type: "PARAM_UPDATE",
      tapeQuantize: get().tapeQuantize,
    });
  },

  commitTapeNoteEvent: (trackId, event, captureUndo = true) => {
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
    });
    emitLocalAction({ type: "TAPE_EVENT_ADD", trackId, event });
  },

  pushUndoSnapshot: () =>
    set((state) => ({
      undoStack: appendUndoSnapshot(
        state.undoStack,
        createSnapshotFromState(state)
      ),
    })),

  undo: () => {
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
    });
    emitLocalAction({ type: "TAPE_TRACK_UPDATE", action: "undo" });
  },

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

  setPatchIndex: (patchIndex) => {
    set({ patchIndex });
    emitLocalAction({ type: "PARAM_UPDATE", patchIndex });
  },

  cyclePatch: (delta) => {
    set((state) => {
      const count = SYNTH_PATCHES.length;
      const next = (((state.patchIndex + delta) % count) + count) % count;
      return { patchIndex: next as SynthPatchId };
    });
    emitLocalAction({ type: "PARAM_UPDATE", patchIndex: get().patchIndex });
  },

  toggleFoleyMuted: () =>
    set((state) => ({ foleyMuted: !state.foleyMuted })),

  setMidiDeviceCount: (midiDeviceCount) => set({ midiDeviceCount }),

  applyRemoteSnapshot: (snapshot) =>
    set((state) => {
      const drums = cloneDrumLanes(snapshot.drumLanes);
      const synth = cloneSynthSteps(snapshot.synthSteps);
      const tracks = cloneTapeTracks(snapshot.tapeTracks);
      return {
        knobs: { ...snapshot.knobs },
        patchIndex: snapshot.patchIndex,
        bpm: snapshot.bpm,
        swing: snapshot.swing,
        patternLength: snapshot.patternLength,
        activeGrooveId: snapshot.activeGrooveId,
        drumLanes: drums,
        synthSteps: synth,
        tapeTracks: tracks,
        tapeQuantize: snapshot.tapeQuantize,
        isPlaying: snapshot.transport.isPlaying,
        isDemoGroove: snapshot.transport.isPlaying,
        tapeStep: snapshot.transport.startStep % TAPE_TOTAL_STEPS,
        currentStep:
          (snapshot.transport.startStep % snapshot.patternLength +
            snapshot.patternLength) %
          snapshot.patternLength,
        sequencerSteps: extractLaneBooleanMask(state.selectedLane, drums, synth),
        undoStack: [],
      };
    }),

  applyRemoteKnob: (id, value) =>
    set((state) => ({
      knobs: {
        ...state.knobs,
        [id]: clamp01(value),
      },
      lastTouchedKnob: id,
      lastKnobChangeAt: Date.now(),
    })),

  applyRemoteStepToggle: (lane, stepIndex, drumCell, synthCell) =>
    set((state) => {
      if (stepIndex < 0 || stepIndex >= SEQUENCER_STEPS) return state;
      if (lane === "synth") {
        const nextSynth = cloneSynthSteps(state.synthSteps);
        const current = nextSynth[stepIndex];
        if (!current) return state;
        nextSynth[stepIndex] = synthCell
          ? {
              active: synthCell.active,
              notes: [...synthCell.notes],
              velocity: synthCell.velocity,
              gateSteps: synthCell.gateSteps,
            }
          : {
              ...current,
              active: !current.active,
            };
        return {
          synthSteps: nextSynth,
          sequencerSteps: extractLaneBooleanMask(
            state.selectedLane,
            state.drumLanes,
            nextSynth
          ),
        };
      }

      const nextDrums = cloneDrumLanes(state.drumLanes);
      const row = nextDrums[lane];
      const current = row[stepIndex];
      if (!current) return state;
      row[stepIndex] = drumCell
        ? { ...drumCell }
        : {
            active: !current.active,
            velocity: current.velocity,
            accent: current.accent,
          };
      return {
        drumLanes: nextDrums,
        sequencerSteps: extractLaneBooleanMask(
          state.selectedLane,
          nextDrums,
          state.synthSteps
        ),
      };
    }),

  applyRemotePatternClear: (scope, lane) =>
    set((state) => {
      if (scope === "all") {
        const emptyDrums = createEmptyDrumLanes();
        const emptySynth = createEmptySynthSteps();
        return {
          drumLanes: emptyDrums,
          synthSteps: emptySynth,
          activeGrooveId: null,
          sequencerSteps: extractLaneBooleanMask(
            state.selectedLane,
            emptyDrums,
            emptySynth
          ),
        };
      }

      if (lane === "synth") {
        const emptySynth = createEmptySynthSteps();
        return {
          synthSteps: emptySynth,
          activeGrooveId: null,
          sequencerSteps: extractLaneBooleanMask(
            state.selectedLane,
            state.drumLanes,
            emptySynth
          ),
        };
      }

      if (lane && DRUM_LANE_ORDER.includes(lane)) {
        const nextDrums = cloneDrumLanes(state.drumLanes);
        nextDrums[lane] = nextDrums[lane].map((cell) => ({
          ...cell,
          active: false,
        }));
        return {
          drumLanes: nextDrums,
          activeGrooveId: null,
          sequencerSteps: extractLaneBooleanMask(
            state.selectedLane,
            nextDrums,
            state.synthSteps
          ),
        };
      }

      return state;
    }),

  applyRemoteParamUpdate: (params) =>
    set((state) => {
      const nextPatternLen =
        params.patternLength !== undefined
          ? Math.min(
              MAX_PATTERN_LENGTH,
              Math.max(MIN_PATTERN_LENGTH, Math.round(params.patternLength))
            )
          : state.patternLength;
      return {
        ...(params.bpm !== undefined
          ? {
              bpm: Math.min(
                MAX_BPM,
                Math.max(MIN_BPM, Math.round(params.bpm * 10) / 10)
              ),
            }
          : {}),
        ...(params.swing !== undefined
          ? {
              swing: Math.min(
                MAX_SWING,
                Math.max(MIN_SWING, Math.round(params.swing))
              ),
            }
          : {}),
        ...(params.patchIndex !== undefined
          ? { patchIndex: params.patchIndex }
          : {}),
        ...(params.patternLength !== undefined
          ? {
              patternLength: nextPatternLen,
              currentStep: state.currentStep % nextPatternLen,
            }
          : {}),
        ...(params.tapeQuantize !== undefined
          ? { tapeQuantize: params.tapeQuantize }
          : {}),
      };
    }),

  applyRemoteTapeEvent: (trackId, event) =>
    set((state) => {
      const nextTracks = cloneTapeTracks(state.tapeTracks);
      nextTracks[trackId].events.push({ ...event });
      return { tapeTracks: nextTracks };
    }),

  applyRemoteTapeTrackUpdate: (action, trackId, value, restoredState) =>
    set((state) => {
      if (action === "undo" && restoredState) {
        const restoredDrums = cloneDrumLanes(restoredState.drumLanes);
        const restoredSynth = cloneSynthSteps(restoredState.synthSteps);
        const restoredTracks = cloneTapeTracks(restoredState.tapeTracks);
        return {
          drumLanes: restoredDrums,
          synthSteps: restoredSynth,
          tapeTracks: restoredTracks,
          patternLength: restoredState.patternLength,
          bpm: restoredState.bpm,
          swing: restoredState.swing,
          currentStep: state.currentStep % restoredState.patternLength,
          sequencerSteps: extractLaneBooleanMask(
            state.selectedLane,
            restoredDrums,
            restoredSynth
          ),
        };
      }
      if (trackId === undefined) return state;
      const nextTracks = cloneTapeTracks(state.tapeTracks);
      if (action === "mute" && value !== undefined) {
        nextTracks[trackId].muted = value;
      } else if (action === "solo" && value !== undefined) {
        nextTracks[trackId].solo = value;
      } else if (action === "clear") {
        nextTracks[trackId].events = [];
      }
      return { tapeTracks: nextTracks };
    }),

  applyRemoteTransport: (isPlaying, tapeStep, bpm, scrubDir) =>
    set((state) => {
      const clampedBpm = Math.min(
        MAX_BPM,
        Math.max(MIN_BPM, Math.round(bpm * 10) / 10)
      );
      const wrappedTapeStep =
        ((Math.trunc(tapeStep) % TAPE_TOTAL_STEPS) + TAPE_TOTAL_STEPS) %
        TAPE_TOTAL_STEPS;
      const wrappedPatternStep = wrappedTapeStep % state.patternLength;
      return {
        isPlaying,
        isDemoGroove: isPlaying,
        bpm: clampedBpm,
        tapeStep: wrappedTapeStep,
        currentStep: wrappedPatternStep,
        ...(!isPlaying ? { demoActiveNote: null, loopActiveNotes: {} } : {}),
        ...(scrubDir !== undefined
          ? {
              tapeScrubImpulse: {
                dir: scrubDir,
                version: state.tapeScrubImpulse.version + 1,
              },
            }
          : {}),
      };
    }),

  hydrateFromPatchPayload: (payload) =>
    set((state) => {
      const drums = cloneDrumLanes(payload.drumLanes);
      const synth = cloneSynthSteps(payload.synthSteps);
      const tracks = cloneTapeTracks(payload.tapeTracks);
      return {
        finish: payload.finish,
        patchIndex: payload.patchIndex,
        bpm: payload.bpm,
        swing: payload.swing,
        patternLength: payload.patternLength,
        tapeQuantize: payload.tapeQuantize,
        knobs: { ...payload.knobs },
        drumLanes: drums,
        synthSteps: synth,
        tapeTracks: tracks,
        activeGrooveId: null,
        currentStep: state.currentStep % payload.patternLength,
        sequencerSteps: extractLaneBooleanMask(state.selectedLane, drums, synth),
        undoStack: [],
      };
    }),
}));

export function extractPatchCodecPayload(): PatchCodecPayload {
  const s = useSynthStore.getState();
  return {
    finish: s.finish,
    patchIndex: s.patchIndex,
    bpm: s.bpm,
    swing: s.swing,
    patternLength: s.patternLength,
    tapeQuantize: s.tapeQuantize,
    knobs: { ...s.knobs },
    drumLanes: cloneDrumLanes(s.drumLanes),
    synthSteps: cloneSynthSteps(s.synthSteps),
    tapeTracks: cloneTapeTracks(s.tapeTracks),
  };
}

export function extractRoomSynthSnapshot(): RoomSynthSnapshot {
  const s = useSynthStore.getState();
  return {
    knobs: { ...s.knobs },
    patchIndex: s.patchIndex,
    bpm: s.bpm,
    swing: s.swing,
    patternLength: s.patternLength,
    activeGrooveId: s.activeGrooveId,
    drumLanes: cloneDrumLanes(s.drumLanes),
    synthSteps: cloneSynthSteps(s.synthSteps),
    tapeTracks: cloneTapeTracks(s.tapeTracks),
    tapeQuantize: s.tapeQuantize,
    transport: {
      isPlaying: s.isPlaying,
      startedAtServerMs: null,
      startStep: s.tapeStep,
      bpm: s.bpm,
    },
  };
}
