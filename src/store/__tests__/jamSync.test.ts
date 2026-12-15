import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDefaultRoomSynthSnapshot } from "@/lib/jamProtocol";
import {
  ACTIVITY_TOAST_DURATION_MS,
  computeActivityToastAlpha,
} from "@/scene/oledRenderer";
import { useJamStore } from "@/store/jamStore";
import {
  type LocalSynthAction,
  registerJamOutboundSink,
  useSynthStore,
} from "@/store/useSynthStore";

describe("multiplayer anti-echo sync and remote presence", () => {
  beforeEach(() => {
    registerJamOutboundSink(null);
    useJamStore.getState().resetRoomState();
    useJamStore.getState().clearHudToast();
    useSynthStore.getState().releaseAllNotes();
    useSynthStore.getState().loadFactoryGroove("night-drive");
    useSynthStore.getState().stopTransport();
  });

  afterEach(() => {
    registerJamOutboundSink(null);
  });

  it("emits local mutations to outbound sink while remote mutations never re-emit", () => {
    const emitted: LocalSynthAction[] = [];
    registerJamOutboundSink((action) => emitted.push(action));

    // Local user actions emit cleanly
    useSynthStore.getState().setKnobValue("cutoff", 0.88);
    useSynthStore.getState().pressNote(60, 0.9);
    useSynthStore.getState().releaseNote(60);
    useSynthStore.getState().setSelectedLane("kick");
    useSynthStore.getState().toggleLaneStep(1);
    useSynthStore.getState().playTransport();

    expect(emitted.map((a) => a.type)).toEqual([
      "KNOB_UPDATE",
      "NOTE_ON",
      "NOTE_OFF",
      "STEP_TOGGLE",
      "TRANSPORT_SYNC",
    ]);

    emitted.length = 0;

    // Remote mutations update state without emitting a single outbound message
    useSynthStore.getState().applyRemoteKnob("resonance", 0.77);
    expect(useSynthStore.getState().knobs.resonance).toBe(0.77);

    useSynthStore
      .getState()
      .applyRemoteStepToggle("snare", 2, { active: true, velocity: 0.9, accent: true });
    expect(useSynthStore.getState().drumLanes.snare[2]?.active).toBe(true);

    useSynthStore.getState().applyRemoteParamUpdate({ bpm: 134, swing: 22 });
    expect(useSynthStore.getState().bpm).toBe(134);
    expect(useSynthStore.getState().swing).toBe(22);

    useSynthStore.getState().applyRemoteTransport(false, 12, 134);
    expect(useSynthStore.getState().tapeStep).toBe(12);

    const snapshot = createDefaultRoomSynthSnapshot();
    snapshot.bpm = 111;
    snapshot.knobs.resonance = 0.77;
    useSynthStore.getState().applyRemoteSnapshot(snapshot);

    expect(emitted).toHaveLength(0);
    expect(useSynthStore.getState().knobs.resonance).toBe(0.77);
    expect(useSynthStore.getState().bpm).toBe(111);
    expect(useSynthStore.getState().isPlaying).toBe(false);
  });

  it("tracks remote notes per playerId:midi so releasing one player preserves another", () => {
    const jam = useJamStore.getState();
    jam.setRemoteNoteOn("p1", 60, "#FF5500", "OP-01");
    jam.setRemoteNoteOn("p2", 60, "#2563EB", "OP-02");
    jam.setRemoteNoteOn("p2", 64, "#2563EB", "OP-02");

    expect(useJamStore.getState().remoteNotesByMidi[60]).toBeDefined();
    expect(useJamStore.getState().remoteNotesByMidi[64]?.playerId).toBe("p2");

    // Player 2 releases C4 -> Player 1 is still holding C4!
    useJamStore.getState().setRemoteNoteOff("p2", 60);
    expect(useJamStore.getState().remoteNotesByMidi[60]?.playerId).toBe("p1");
    expect(useJamStore.getState().remoteNotesByMidi[64]?.playerId).toBe("p2");

    // Player 2 disconnects -> remaining notes from Player 2 clear cleanly
    useJamStore.getState().clearRemoteNotesForPlayer("p2");
    expect(useJamStore.getState().remoteNotesByMidi[64]).toBeUndefined();
    expect(useJamStore.getState().remoteNotesByMidi[60]?.playerId).toBe("p1");

    useJamStore.getState().clearRemoteNotesForPlayer("p1");
    expect(useJamStore.getState().remoteNotesByMidi[60]).toBeUndefined();
  });

  it("computes OLED activity toast alpha decay accurately over 1.5s", () => {
    expect(computeActivityToastAlpha(-1)).toBe(0);
    expect(computeActivityToastAlpha(0)).toBe(1);
    expect(computeActivityToastAlpha(1150)).toBe(1);
    expect(computeActivityToastAlpha(1325)).toBeCloseTo(0.5, 4);
    expect(computeActivityToastAlpha(ACTIVITY_TOAST_DURATION_MS)).toBe(0);
  });
});
