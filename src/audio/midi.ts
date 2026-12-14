import type { KnobId } from "@/audio/types";

interface MIDIMessageEventLike {
  readonly data: Uint8Array | null;
}

interface MIDIInputLike {
  readonly id: string;
  readonly state: string;
  onmidimessage: ((event: MIDIMessageEventLike) => void) | null;
}

interface MIDIAccessLike {
  readonly inputs: ReadonlyMap<string, MIDIInputLike>;
  onstatechange: (() => void) | null;
}

interface NavigatorWithMidi {
  requestMIDIAccess?: (options?: { sysex?: boolean }) => Promise<MIDIAccessLike>;
}

export interface WebMidiCallbacks {
  onNoteOn: (midi: number, velocity: number) => void;
  onNoteOff: (midi: number) => void;
  onCC: (knobId: KnobId, normalizedValue: number) => void;
  onDeviceCountChange: (count: number) => void;
}

const CC_TO_KNOB: Readonly<Record<number, KnobId>> = {
  74: "cutoff",
  71: "resonance",
  73: "warmth",
  91: "space",
};

/**
 * Non-blocking Web MIDI listener supporting external note input + CC 74/71/73/91.
 * Fails silently when the browser lacks Web MIDI or permission is declined.
 */
export function initWebMidi(callbacks: WebMidiCallbacks): () => void {
  if (typeof navigator === "undefined") {
    return () => undefined;
  }

  const nav = navigator as NavigatorWithMidi;
  if (typeof nav.requestMIDIAccess !== "function") {
    return () => undefined;
  }

  let disposed = false;
  let accessRef: MIDIAccessLike | null = null;
  const boundInputs = new Set<MIDIInputLike>();

  const handleMessage = (event: MIDIMessageEventLike) => {
    const data = event.data;
    if (!data || data.length < 2) return;
    const status = data[0] ?? 0;
    const msgType = status & 0xf0;
    const d1 = data[1] ?? 0;
    const d2 = data[2] ?? 0;

    if (msgType === 0x90) {
      if (d2 > 0) {
        callbacks.onNoteOn(d1, d2 / 127);
      } else {
        callbacks.onNoteOff(d1);
      }
      return;
    }

    if (msgType === 0x80) {
      callbacks.onNoteOff(d1);
      return;
    }

    if (msgType === 0xb0) {
      const knobId = CC_TO_KNOB[d1];
      if (knobId) {
        callbacks.onCC(knobId, d2 / 127);
      }
    }
  };

  const syncInputs = () => {
    if (disposed || !accessRef) return;
    let connected = 0;
    accessRef.inputs.forEach((input) => {
      if (input.state === "connected") {
        connected += 1;
      }
      if (!boundInputs.has(input)) {
        input.onmidimessage = handleMessage;
        boundInputs.add(input);
      }
    });
    callbacks.onDeviceCountChange(connected);
  };

  nav
    .requestMIDIAccess({ sysex: false })
    .then((access) => {
      if (disposed) return;
      accessRef = access;
      syncInputs();
      access.onstatechange = () => {
        syncInputs();
      };
    })
    .catch(() => {
      // Fail silently when unsupported or user declines permission
    });

  return () => {
    disposed = true;
    boundInputs.forEach((input) => {
      input.onmidimessage = null;
    });
    boundInputs.clear();
    if (accessRef) {
      accessRef.onstatechange = null;
      accessRef = null;
    }
  };
}
