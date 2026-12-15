import { describe, expect, it } from "vitest";
import {
  generateRoomCode,
  normalizeRoomCode,
  parseClientMessage,
  ROOM_CODE_ALPHABET,
  sanitizeCallsign,
  sanitizeRoomSynthSnapshot,
} from "@/lib/jamProtocol";

describe("jamProtocol", () => {
  it("generates unambiguous 4-character alphanumeric room codes", () => {
    const allowed = new Set(ROOM_CODE_ALPHABET.split(""));
    for (let i = 0; i < 60; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(4);
      for (const ch of code) {
        expect(allowed.has(ch)).toBe(true);
        expect(["O", "0", "I", "1"]).not.toContain(ch);
      }
    }
  });

  it("normalizes valid codes and rejects ambiguous or malformed codes", () => {
    expect(normalizeRoomCode(" xk92 ")).toBe("XK92");
    expect(normalizeRoomCode("abcd")).toBe("ABCD");
    expect(normalizeRoomCode("O123")).toBeNull();
    expect(normalizeRoomCode("X092")).toBeNull();
    expect(normalizeRoomCode("XI92")).toBeNull();
    expect(normalizeRoomCode("X192")).toBeNull();
    expect(normalizeRoomCode("XK9")).toBeNull();
    expect(normalizeRoomCode("XK92A")).toBeNull();
  });

  it("sanitizes callsigns safely", () => {
    expect(sanitizeCallsign("  op-zero!@# ", "OP-01")).toBe("OP-ZERO");
    expect(sanitizeCallsign("   ", "OP-02")).toBe("OP-02");
    expect(sanitizeCallsign("SYNTH_MASTER_999", "OP-03")).toBe("SYNTH_MASTER");
  });

  it("rejects malformed JSON, invalid BPM, invalid MIDI, and invalid step indices", () => {
    expect(parseClientMessage("{bad-json").ok).toBe(false);
    expect(parseClientMessage(JSON.stringify({ type: "UNKNOWN_OP" })).ok).toBe(
      false
    );

    // Out-of-bounds BPM
    expect(
      parseClientMessage(
        JSON.stringify({ type: "PARAM_UPDATE", bpm: 59 })
      ).ok
    ).toBe(false);
    expect(
      parseClientMessage(
        JSON.stringify({ type: "PARAM_UPDATE", bpm: 181 })
      ).ok
    ).toBe(false);
    expect(
      parseClientMessage(
        JSON.stringify({ type: "TRANSPORT_SYNC", isPlaying: true, bpm: 220 })
      ).ok
    ).toBe(false);

    // Invalid MIDI
    expect(
      parseClientMessage(
        JSON.stringify({
          type: "NOTE_ON",
          midi: 23,
          velocity: 0.8,
          patchIndex: 0,
        })
      ).ok
    ).toBe(false);
    expect(
      parseClientMessage(
        JSON.stringify({
          type: "NOTE_ON",
          midi: 109,
          velocity: 0.8,
          patchIndex: 0,
        })
      ).ok
    ).toBe(false);
    expect(
      parseClientMessage(
        JSON.stringify({
          type: "NOTE_ON",
          midi: 60.5,
          velocity: 0.8,
          patchIndex: 0,
        })
      ).ok
    ).toBe(false);

    // Invalid step indices
    expect(
      parseClientMessage(
        JSON.stringify({ type: "STEP_TOGGLE", lane: "kick", stepIndex: -1 })
      ).ok
    ).toBe(false);
    expect(
      parseClientMessage(
        JSON.stringify({ type: "STEP_TOGGLE", lane: "kick", stepIndex: 16 })
      ).ok
    ).toBe(false);
  });

  it("clamps continuous knob, velocity, swing, and pattern length values", () => {
    const knobRes = parseClientMessage(
      JSON.stringify({ type: "KNOB_UPDATE", knob: "cutoff", value: 1.75 })
    );
    expect(knobRes.ok).toBe(true);
    if (knobRes.ok && knobRes.message.type === "KNOB_UPDATE") {
      expect(knobRes.message.value).toBe(1);
    }

    const negKnobRes = parseClientMessage(
      JSON.stringify({ type: "KNOB_UPDATE", knob: "space", value: -0.4 })
    );
    expect(negKnobRes.ok).toBe(true);
    if (negKnobRes.ok && negKnobRes.message.type === "KNOB_UPDATE") {
      expect(negKnobRes.message.value).toBe(0);
    }

    const noteRes = parseClientMessage(
      JSON.stringify({
        type: "NOTE_ON",
        midi: 60,
        velocity: 1.4,
        patchIndex: 1,
      })
    );
    expect(noteRes.ok).toBe(true);
    if (noteRes.ok && noteRes.message.type === "NOTE_ON") {
      expect(noteRes.message.velocity).toBe(1);
    }

    const snapshot = sanitizeRoomSynthSnapshot({
      bpm: 999,
      swing: -20,
      patternLength: 2,
      knobs: { cutoff: 2, resonance: -1, warmth: 0.5, space: 0.25 },
    });
    expect(snapshot.bpm).toBe(180);
    expect(snapshot.swing).toBe(0);
    expect(snapshot.patternLength).toBe(4);
    expect(snapshot.knobs.cutoff).toBe(1);
    expect(snapshot.knobs.resonance).toBe(0);
    expect(snapshot.knobs.warmth).toBe(0.5);
  });
});
