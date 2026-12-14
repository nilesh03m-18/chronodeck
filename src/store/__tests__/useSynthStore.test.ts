import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_OCTAVE,
  KNOB_META,
  MAX_OCTAVE,
  MIN_OCTAVE,
} from "@/store/keyboardMap";
import {
  DEFAULT_BPM,
  DEFAULT_SEQUENCER_PATTERN,
  INITIAL_KNOBS,
  SEQUENCER_STEPS,
  useSynthStore,
} from "@/store/useSynthStore";

function resetStoreForTest() {
  useSynthStore.setState({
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
  });
}

describe("useSynthStore", () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it("clamps knob values strictly between 0 and 1, supports nudging and reset", () => {
    const store = useSynthStore.getState();

    store.setKnobValue("cutoff", 1.75);
    expect(useSynthStore.getState().knobs.cutoff).toBe(1);

    store.setKnobValue("cutoff", -0.3);
    expect(useSynthStore.getState().knobs.cutoff).toBe(0);

    store.nudgeKnob("resonance", 0.12);
    expect(useSynthStore.getState().knobs.resonance).toBeCloseTo(0.4, 5);

    store.resetKnob("resonance");
    expect(useSynthStore.getState().knobs.resonance).toBe(
      KNOB_META.resonance.defaultValue
    );
  });

  it("shifts octave within [MIN_OCTAVE, MAX_OCTAVE] bounds and clears held notes", () => {
    const store = useSynthStore.getState();
    store.pressNote(60);
    expect(useSynthStore.getState().pressedNotes[60]).toBe(true);

    store.shiftOctave(10);
    expect(useSynthStore.getState().octave).toBe(MAX_OCTAVE);
    expect(useSynthStore.getState().pressedNotes).toEqual({});

    store.shiftOctave(-10);
    expect(useSynthStore.getState().octave).toBe(MIN_OCTAVE);
  });

  it("tracks polyphonic note presses, releases, and releaseAllNotes", () => {
    const store = useSynthStore.getState();
    store.pressNote(60);
    store.pressNote(64);
    store.pressNote(67);

    expect(useSynthStore.getState().pressedNotes).toEqual({
      60: true,
      64: true,
      67: true,
    });
    expect(useSynthStore.getState().lastNote).toBe(67);

    store.releaseNote(64);
    expect(useSynthStore.getState().pressedNotes).toEqual({
      60: true,
      67: true,
    });

    store.releaseAllNotes();
    expect(useSynthStore.getState().pressedNotes).toEqual({});
  });

  it("switches chassis finish between FIELD_SILVER and STEALTH_GRAPHITE", () => {
    const store = useSynthStore.getState();
    expect(useSynthStore.getState().finish).toBe("FIELD_SILVER");

    store.toggleFinish();
    expect(useSynthStore.getState().finish).toBe("STEALTH_GRAPHITE");

    store.toggleFinish();
    expect(useSynthStore.getState().finish).toBe("FIELD_SILVER");

    store.setFinish("STEALTH_GRAPHITE");
    expect(useSynthStore.getState().finish).toBe("STEALTH_GRAPHITE");
  });

  it("toggles sequencer steps, wraps currentStep 15 -> 0, and drives demo groove notes", () => {
    const store = useSynthStore.getState();
    const initialStep2 = useSynthStore.getState().sequencerSteps[2];
    store.toggleSequencerStep(2);
    expect(useSynthStore.getState().sequencerSteps[2]).toBe(!initialStep2);

    store.toggleDemoGroove();
    expect(useSynthStore.getState().isDemoGroove).toBe(true);
    expect(useSynthStore.getState().isPlaying).toBe(true);

    for (let i = 0; i < SEQUENCER_STEPS; i++) {
      useSynthStore.getState().advanceStep();
    }
    expect(useSynthStore.getState().currentStep).toBe(0);

    useSynthStore.getState().togglePlay();
    expect(useSynthStore.getState().isPlaying).toBe(false);
    expect(useSynthStore.getState().isDemoGroove).toBe(false);
    expect(useSynthStore.getState().demoActiveNote).toBeNull();
  });

  it("increments cameraRequestVersion on every camera preset request", () => {
    const store = useSynthStore.getState();
    store.setCameraPreset("oled");
    expect(useSynthStore.getState().cameraPreset).toBe("oled");
    expect(useSynthStore.getState().cameraRequestVersion).toBe(1);

    store.setCameraPreset("oled");
    expect(useSynthStore.getState().cameraRequestVersion).toBe(2);
  });

  it("cycles studio patches cleanly with wrap-around and toggles audio/foley status", () => {
    const store = useSynthStore.getState();
    expect(store.patchIndex).toBe(0);
    expect(store.audioStatus).toBe("standby");
    expect(store.foleyMuted).toBe(false);

    store.cyclePatch(-1);
    expect(useSynthStore.getState().patchIndex).toBe(3);

    store.cyclePatch(1);
    expect(useSynthStore.getState().patchIndex).toBe(0);

    store.setAudioStatus("ready");
    store.toggleFoleyMuted();
    expect(useSynthStore.getState().audioStatus).toBe("ready");
    expect(useSynthStore.getState().foleyMuted).toBe(true);

    store.togglePlay();
    expect(useSynthStore.getState().isPlaying).toBe(true);
    expect(useSynthStore.getState().isDemoGroove).toBe(true);
  });
});
