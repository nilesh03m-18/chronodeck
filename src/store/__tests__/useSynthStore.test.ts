import { beforeEach, describe, expect, it } from "vitest";
import {
  cloneDrumLanes,
  cloneSynthSteps,
  createInitialTapeTracks,
  extractLaneBooleanMask,
  getFactoryGroove,
} from "@/store/factoryGrooves";
import {
  DEFAULT_OCTAVE,
  KNOB_META,
  MAX_OCTAVE,
  MIN_OCTAVE,
} from "@/store/keyboardMap";
import {
  MAX_BPM,
  MAX_SWING,
  MAX_UNDO_DEPTH,
  MIN_BPM,
  MIN_SWING,
} from "@/store/sequencerTypes";
import {
  DEFAULT_BPM,
  INITIAL_KNOBS,
  SEQUENCER_STEPS,
  useSynthStore,
} from "@/store/useSynthStore";

function resetStoreForTest() {
  const initialGroove = getFactoryGroove("night-drive");
  const drumLanes = cloneDrumLanes(initialGroove.drumLanes);
  const synthSteps = cloneSynthSteps(initialGroove.synthSteps);

  useSynthStore.setState({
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
    bpm: DEFAULT_BPM,
    swing: initialGroove.swing,
    patternLength: initialGroove.patternLength,
    currentStep: 0,
    tapeStep: 0,
    selectedLane: "kick",
    activeGrooveId: initialGroove.id,
    drumLanes,
    synthSteps,
    sequencerSteps: extractLaneBooleanMask("kick", drumLanes, synthSteps),
    tapeTracks: createInitialTapeTracks(),
    activeTapeTrack: 0,
    tapeQuantize: true,
    tapeScrubImpulse: { dir: 1, version: 0 },
    undoStack: [],
    oledMode: "TAPE",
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

  it("supports 7-lane selection, BPM/Swing bounds, factory grooves, and lane clearing", () => {
    const store = useSynthStore.getState();

    store.setBpm(200);
    expect(useSynthStore.getState().bpm).toBe(MAX_BPM);
    store.setBpm(20);
    expect(useSynthStore.getState().bpm).toBe(MIN_BPM);

    store.setSwing(85);
    expect(useSynthStore.getState().swing).toBe(MAX_SWING);
    store.setSwing(-5);
    expect(useSynthStore.getState().swing).toBe(MIN_SWING);

    store.setSelectedLane("snare");
    store.toggleLaneStep(1);
    expect(useSynthStore.getState().drumLanes.snare[1]?.active).toBe(true);

    store.clearActiveLane();
    expect(
      useSynthStore.getState().drumLanes.snare.some((cell) => cell.active)
    ).toBe(false);

    store.loadFactoryGroove("tokyo-tape");
    expect(useSynthStore.getState().activeGrooveId).toBe("tokyo-tape");
    expect(useSynthStore.getState().bpm).toBe(98);
    expect(useSynthStore.getState().swing).toBe(36);
  });

  it("commits 4-track tape overdub events and reverts up to 20 Undo steps", () => {
    const store = useSynthStore.getState();

    store.commitTapeNoteEvent(
      0,
      {
        id: "t1",
        takeId: 1,
        midi: 60,
        velocity: 0.85,
        patchIndex: 0,
        startStep: 4,
        durationSteps: 2,
      },
      true
    );
    expect(useSynthStore.getState().tapeTracks[0].events).toHaveLength(1);
    expect(useSynthStore.getState().undoStack).toHaveLength(1);

    store.undo();
    expect(useSynthStore.getState().tapeTracks[0].events).toHaveLength(0);
    expect(useSynthStore.getState().undoStack).toHaveLength(0);

    // Push 25 edits -> stack caps at MAX_UNDO_DEPTH (20)
    for (let i = 0; i < 25; i++) {
      useSynthStore.getState().toggleLaneStep(i % 16);
    }
    expect(useSynthStore.getState().undoStack.length).toBe(MAX_UNDO_DEPTH);
  });

  it("scrubs tape bars with REW/FF and cycles 4 OLED screen modes", () => {
    const store = useSynthStore.getState();
    store.scrubTape(1);
    expect(useSynthStore.getState().tapeStep).toBe(16);
    expect(useSynthStore.getState().tapeScrubImpulse.dir).toBe(1);

    store.scrubTape(-1);
    expect(useSynthStore.getState().tapeStep).toBe(0);

    store.scrubTape(-1);
    expect(useSynthStore.getState().tapeStep).toBe(48);

    expect(useSynthStore.getState().oledMode).toBe("TAPE");
    store.cycleOledMode(1);
    expect(useSynthStore.getState().oledMode).toBe("SCOPE");
    store.cycleOledMode(1);
    expect(useSynthStore.getState().oledMode).toBe("SEQ");
    store.cycleOledMode(1);
    expect(useSynthStore.getState().oledMode).toBe("SYNTH");
    store.cycleOledMode(1);
    expect(useSynthStore.getState().oledMode).toBe("TAPE");
  });
});
