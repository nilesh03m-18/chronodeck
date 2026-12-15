import { describe, expect, it } from "vitest";
import {
  buildPatchShareUrl,
  decodePatchToken,
  encodePatchState,
  PATCH_TOKEN_PREFIX,
  type PatchCodecPayload,
  readPatchTokenFromSearch,
} from "@/lib/patchCodec";
import {
  cloneDrumLanes,
  cloneSynthSteps,
  createInitialTapeTracks,
  getFactoryGroove,
} from "@/store/factoryGrooves";
import { DRUM_LANE_ORDER } from "@/store/sequencerTypes";

function createSamplePayload(): PatchCodecPayload {
  const groove = getFactoryGroove("tokyo-tape");
  const tapeTracks = createInitialTapeTracks();
  tapeTracks[0].events.push(
    {
      id: "ev-1",
      takeId: 1,
      midi: 60,
      velocity: 0.85,
      patchIndex: 1,
      startStep: 4,
      durationSteps: 3.5,
    },
    {
      id: "ev-2",
      takeId: 1,
      midi: 67,
      velocity: 0.62,
      patchIndex: 2,
      startStep: 19.25,
      durationSteps: 6,
    }
  );
  tapeTracks[1].muted = true;
  tapeTracks[2].solo = true;

  return {
    finish: "STEALTH_GRAPHITE",
    patchIndex: 2,
    bpm: 128.5,
    swing: 34,
    patternLength: 12,
    tapeQuantize: false,
    knobs: {
      cutoff: 0.7123,
      resonance: 0.4489,
      warmth: 0.8801,
      space: 0.1955,
    },
    drumLanes: cloneDrumLanes(groove.drumLanes),
    synthSteps: cloneSynthSteps(groove.synthSteps),
    tapeTracks,
  };
}

describe("patchCodec (URL-encoded binary patch format)", () => {
  it("preserves full musical state fidelity across encode/decode round-trip", () => {
    const original = createSamplePayload();
    const token = encodePatchState(original);
    expect(token.startsWith(PATCH_TOKEN_PREFIX)).toBe(true);

    const decoded = decodePatchToken(token);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    const p = decoded.data;
    expect(p.finish).toBe("STEALTH_GRAPHITE");
    expect(p.patchIndex).toBe(2);
    expect(p.bpm).toBe(128.5);
    expect(p.swing).toBe(34);
    expect(p.patternLength).toBe(12);
    expect(p.tapeQuantize).toBe(false);

    expect(Math.abs(p.knobs.cutoff - original.knobs.cutoff)).toBeLessThan(0.0002);
    expect(Math.abs(p.knobs.resonance - original.knobs.resonance)).toBeLessThan(0.0002);
    expect(Math.abs(p.knobs.warmth - original.knobs.warmth)).toBeLessThan(0.0002);
    expect(Math.abs(p.knobs.space - original.knobs.space)).toBeLessThan(0.0002);

    for (const laneId of DRUM_LANE_ORDER) {
      for (let s = 0; s < 16; s++) {
        const src = original.drumLanes[laneId][s];
        const dst = p.drumLanes[laneId][s];
        expect(dst?.active).toBe(src?.active);
        if (src?.active) {
          expect(dst?.accent).toBe(src.accent);
          expect(Math.abs((dst?.velocity ?? 0) - src.velocity)).toBeLessThan(0.01);
        }
      }
    }

    for (let s = 0; s < 16; s++) {
      const src = original.synthSteps[s];
      const dst = p.synthSteps[s];
      expect(dst?.active).toBe(src?.active);
      if (src?.active) {
        expect(dst?.notes).toEqual(src.notes);
        expect(Math.abs((dst?.gateSteps ?? 0) - src.gateSteps)).toBeLessThan(0.15);
      }
    }

    expect(p.tapeTracks[1].muted).toBe(true);
    expect(p.tapeTracks[2].solo).toBe(true);
    expect(p.tapeTracks[0].events.length).toBe(2);
    expect(p.tapeTracks[0].events[0]?.midi).toBe(60);
    expect(p.tapeTracks[0].events[1]?.midi).toBe(67);
    expect(p.tapeTracks[0].events[1]?.patchIndex).toBe(2);
    expect(Math.abs((p.tapeTracks[0].events[1]?.startStep ?? 0) - 19.25)).toBeLessThan(0.02);
  });

  it("keeps encoded token sizes well under the 1,500-character URL budget", () => {
    const sample = createSamplePayload();
    const compactToken = encodePatchState(sample);
    expect(compactToken.length).toBeLessThan(500);

    // Stress test: dense pattern + 64 tape events across tracks
    const dense = createSamplePayload();
    for (let t = 0; t < 4; t++) {
      for (let i = 0; i < 20; i++) {
        dense.tapeTracks[t]?.events.push({
          id: `dense-${t}-${i}`,
          takeId: 1,
          midi: 48 + (i % 24),
          velocity: 0.75,
          patchIndex: 0,
          startStep: i * 3,
          durationSteps: 2,
        });
      }
    }
    const denseToken = encodePatchState(dense);
    expect(denseToken.length).toBeLessThan(1500);
  });

  it("rejects corrupted CRC, truncated, invalid prefix, and oversized tokens cleanly", () => {
    const token = encodePatchState(createSamplePayload());

    // Tamper with payload character
    const midIdx = Math.floor(token.length / 2);
    const flippedChar = token[midIdx] === "A" ? "B" : "A";
    const tampered =
      token.slice(0, midIdx) + flippedChar + token.slice(midIdx + 1);
    expect(decodePatchToken(tampered).ok).toBe(false);

    // Truncated
    expect(decodePatchToken(token.slice(0, 12)).ok).toBe(false);
    // Wrong version prefix
    expect(decodePatchToken(`v2_${token.slice(3)}`).ok).toBe(false);
    // Empty & invalid chars
    expect(decodePatchToken("").ok).toBe(false);
    expect(decodePatchToken("v1_!@#$%^&*").ok).toBe(false);
    // Oversized
    expect(decodePatchToken(`v1_${"A".repeat(4200)}`).ok).toBe(false);
  });

  it("clamps out-of-range inputs cleanly and parses share URLs", () => {
    const dirty = createSamplePayload();
    dirty.bpm = 999;
    dirty.swing = -50;
    dirty.patternLength = 99;
    dirty.knobs.cutoff = 5;
    dirty.knobs.space = -2;

    const token = encodePatchState(dirty);
    const decoded = decodePatchToken(token);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.data.bpm).toBe(180);
    expect(decoded.data.swing).toBe(0);
    expect(decoded.data.patternLength).toBe(16);
    expect(decoded.data.knobs.cutoff).toBe(1);
    expect(decoded.data.knobs.space).toBe(0);

    const url = buildPatchShareUrl("https://chronodeck.app", "/", token);
    const query = new URL(url).search;
    expect(readPatchTokenFromSearch(query)).toBe(token);
    expect(readPatchTokenFromSearch("?foo=bar")).toBeNull();
  });
});
