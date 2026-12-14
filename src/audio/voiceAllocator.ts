export type VoiceLifecycleState = "idle" | "active" | "release";

export interface VoiceSlot {
  readonly index: number;
  state: VoiceLifecycleState;
  midi: number;
  velocity: number;
  ageId: number;
}

export interface VoiceAllocationResult {
  slotIndex: number;
  stolenMidi: number | null;
}

/**
 * 8-voice polyphonic allocator matching AudioWorklet voice-stealing priority:
 * 1) Re-trigger matching active/releasing MIDI note
 * 2) First idle slot
 * 3) Oldest releasing slot
 * 4) Oldest active slot
 */
export class VoiceAllocator {
  public readonly voiceCount: number;
  private readonly slots: VoiceSlot[];
  private ageCounter = 0;

  constructor(voiceCount = 8) {
    this.voiceCount = Math.max(1, voiceCount);
    this.slots = Array.from({ length: this.voiceCount }, (_, index) => ({
      index,
      state: "idle",
      midi: -1,
      velocity: 0,
      ageId: 0,
    }));
  }

  public noteOn(midi: number, velocity = 0.85): VoiceAllocationResult {
    const safeVel = Math.min(1, Math.max(0.05, velocity));

    // 1) Re-trigger matching MIDI slot if already playing or releasing
    for (const slot of this.slots) {
      if (slot.state !== "idle" && slot.midi === midi) {
        slot.state = "active";
        slot.velocity = safeVel;
        slot.ageId = ++this.ageCounter;
        return { slotIndex: slot.index, stolenMidi: null };
      }
    }

    // 2) First idle slot
    for (const slot of this.slots) {
      if (slot.state === "idle") {
        slot.state = "active";
        slot.midi = midi;
        slot.velocity = safeVel;
        slot.ageId = ++this.ageCounter;
        return { slotIndex: slot.index, stolenMidi: null };
      }
    }

    // 3) Oldest releasing slot
    let candidate: VoiceSlot | null = null;
    for (const slot of this.slots) {
      if (slot.state === "release") {
        if (!candidate || slot.ageId < candidate.ageId) {
          candidate = slot;
        }
      }
    }

    // 4) Otherwise oldest active slot
    if (!candidate) {
      for (const slot of this.slots) {
        if (!candidate || slot.ageId < candidate.ageId) {
          candidate = slot;
        }
      }
    }

    const chosen = candidate ?? this.slots[0]!;
    const stolenMidi = chosen.midi >= 0 ? chosen.midi : null;
    chosen.state = "active";
    chosen.midi = midi;
    chosen.velocity = safeVel;
    chosen.ageId = ++this.ageCounter;

    return { slotIndex: chosen.index, stolenMidi };
  }

  public noteOff(midi: number): number[] {
    const releasedIndices: number[] = [];
    for (const slot of this.slots) {
      if (slot.state === "active" && slot.midi === midi) {
        slot.state = "release";
        releasedIndices.push(slot.index);
      }
    }
    return releasedIndices;
  }

  public finishRelease(slotIndex: number): void {
    const slot = this.slots[slotIndex];
    if (!slot) return;
    slot.state = "idle";
    slot.midi = -1;
    slot.velocity = 0;
  }

  public allNotesOff(): void {
    for (const slot of this.slots) {
      if (slot.state === "active") {
        slot.state = "release";
      }
    }
  }

  public getSlots(): readonly VoiceSlot[] {
    return this.slots;
  }
}
