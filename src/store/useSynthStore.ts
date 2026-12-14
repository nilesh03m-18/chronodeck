import { create } from "zustand";
import { SYNTH_PATCHES } from "@/audio/dspMath";
import type {
  AudioStatus,
  KnobId,
  SynthPatchId,
  SynthPatchParams,
} from "@/audio/types";
import {
  clamp01,
  DEFAULT_OCTAVE,
  KNOB_META,
  MAX_OCTAVE,
  MIN_OCTAVE,
  octaveToBaseMidi,
} from "@/store/keyboardMap";

export type ChassisFinish = "FIELD_SILVER" | "STEALTH_GRAPHITE";
export type CameraPreset = "studio" | "play" | "oled";

export const SEQUENCER_STEPS = 16;
export const DEFAULT_BPM = 120.0;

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

export interface SynthState {
  finish: ChassisFinish;
  cameraPreset: CameraPreset;
  cameraRequestVersion: number;
  knobs: SynthPatchParams;
  activeKnob: KnobId | null;
  lastTouchedKnob: KnobId;
  isDraggingKnob: boolean;
  octave: number;
  pressedNotes: Record<number, boolean>;
  noteVelocities: Record<number, number>;
  demoActiveNote: number | null;
  lastNote: number | null;
  isPlaying: boolean;
  isRecording: boolean;
  isDemoGroove: boolean;
  bpm: number;
  currentStep: number;
  sequencerSteps: boolean[];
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
  shiftOctave: (delta: number) => void;
  pressNote: (midi: number, velocity?: number) => void;
  releaseNote: (midi: number) => void;
  releaseAllNotes: () => void;
  setDemoActiveNote: (midi: number | null) => void;
  togglePlay: () => void;
  toggleRecord: () => void;
  toggleDemoGroove: () => void;
  toggleSequencerStep: (index: number) => void;
  advanceStep: () => void;
  syncStepFromAudio: (step: number, demoNote: number | null) => void;
  setBpm: (bpm: number) => void;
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

export const useSynthStore = create<SynthState>((set, get) => ({
  finish: "FIELD_SILVER",
  cameraPreset: "studio",
  cameraRequestVersion: 0,
  knobs: { ...INITIAL_KNOBS },
  activeKnob: null,
  lastTouchedKnob: "cutoff",
  isDraggingKnob: false,
  octave: DEFAULT_OCTAVE,
  pressedNotes: {},
  noteVelocities: {},
  demoActiveNote: null,
  lastNote: null,
  isPlaying: false,
  isRecording: false,
  isDemoGroove: false,
  bpm: DEFAULT_BPM,
  currentStep: 0,
  sequencerSteps: [...DEFAULT_SEQUENCER_PATTERN],
  showShortcuts: false,
  audioStatus: "standby",
  patchIndex: 0,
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

  shiftOctave: (delta) =>
    set((state) => {
      const next = Math.min(MAX_OCTAVE, Math.max(MIN_OCTAVE, state.octave + delta));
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

  togglePlay: () =>
    set((state) => {
      const nextPlaying = !state.isPlaying;
      if (!nextPlaying) {
        return {
          isPlaying: false,
          isDemoGroove: false,
          demoActiveNote: null,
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
        const semitone = DEMO_PATTERN_SEMITONES[state.currentStep] ?? null;
        const stepActive = state.sequencerSteps[state.currentStep] ?? false;
        const note =
          stepActive && semitone !== null
            ? octaveToBaseMidi(state.octave) + semitone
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
      };
    }),

  toggleSequencerStep: (index) =>
    set((state) => {
      if (index < 0 || index >= SEQUENCER_STEPS) return state;
      const next = [...state.sequencerSteps];
      next[index] = !next[index];
      return { sequencerSteps: next };
    }),

  advanceStep: () =>
    set((state) => {
      const nextStep = (state.currentStep + 1) % SEQUENCER_STEPS;
      if (!state.isDemoGroove) {
        return { currentStep: nextStep };
      }
      const stepActive = state.sequencerSteps[nextStep] ?? false;
      const semitone = DEMO_PATTERN_SEMITONES[nextStep] ?? null;
      const nextDemoNote =
        stepActive && semitone !== null
          ? octaveToBaseMidi(state.octave) + semitone
          : null;
      return {
        currentStep: nextStep,
        demoActiveNote: nextDemoNote,
        lastNote: nextDemoNote ?? state.lastNote,
      };
    }),

  syncStepFromAudio: (step, demoNote) =>
    set((state) => ({
      currentStep: ((step % SEQUENCER_STEPS) + SEQUENCER_STEPS) % SEQUENCER_STEPS,
      demoActiveNote: demoNote,
      lastNote: demoNote ?? state.lastNote,
    })),

  setBpm: (bpm) =>
    set({
      bpm: Math.min(240, Math.max(40, Math.round(bpm * 10) / 10)),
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
