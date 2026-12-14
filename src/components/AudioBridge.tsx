"use client";

import { useEffect } from "react";
import { quantizeDetentIndex } from "@/audio/dspMath";
import { getAudioEngine } from "@/audio/engine";
import { initWebMidi } from "@/audio/midi";
import type { KnobId } from "@/audio/types";
import { KNOB_ORDER } from "@/store/keyboardMap";
import { useSynthStore } from "@/store/useSynthStore";

/**
 * Headless bridge connecting Zustand hardware/synth state, safe autoplay unlock,
 * dry mechanical foley, and Web MIDI into ChronoDeckAudioEngine.
 */
export function AudioBridge() {
  useEffect(() => {
    const engine = getAudioEngine();
    const initial = useSynthStore.getState();

    // Sync initial parameters & sequencer pattern
    for (const id of KNOB_ORDER) {
      engine.setParameter(id, initial.knobs[id]);
    }
    engine.setPatch(initial.patchIndex);
    engine.setFoleyMuted(initial.foleyMuted);
    engine.setSequencerPattern(
      initial.sequencerSteps,
      initial.isDemoGroove,
      initial.octave
    );

    const unsubscribeStatus = engine.onStatusChange((status) => {
      useSynthStore.getState().setAudioStatus(status);
    });

    // Safe gesture-gated AudioContext unlock (zero browser autoplay warnings)
    const handleFirstGesture = () => {
      void engine.unlock();
      if (engine.getStatus() === "ready") {
        window.removeEventListener("pointerdown", handleFirstGesture, true);
        window.removeEventListener("keydown", handleFirstGesture, true);
      }
    };
    window.addEventListener("pointerdown", handleFirstGesture, {
      capture: true,
      passive: true,
    });
    window.addEventListener("keydown", handleFirstGesture, {
      capture: true,
      passive: true,
    });

    // Track discrete 2.5% encoder detents so continuous drags emit clean clicks
    const lastDetents: Record<KnobId, number> = {
      cutoff: quantizeDetentIndex(initial.knobs.cutoff),
      resonance: quantizeDetentIndex(initial.knobs.resonance),
      warmth: quantizeDetentIndex(initial.knobs.warmth),
      space: quantizeDetentIndex(initial.knobs.space),
    };

    const unsubscribeStore = useSynthStore.subscribe((state, prev) => {
      // 1. Polyphonic note triggers + keycap foley
      for (const midiKey of Object.keys(state.pressedNotes)) {
        const midi = Number(midiKey);
        if (!prev.pressedNotes[midi]) {
          const velocity = state.noteVelocities[midi] ?? 0.85;
          engine.noteOn(midi, velocity);
          engine.triggerFoleyKeyDown(velocity);
        }
      }
      for (const midiKey of Object.keys(prev.pressedNotes)) {
        const midi = Number(midiKey);
        if (!state.pressedNotes[midi]) {
          engine.noteOff(midi);
          engine.triggerFoleyKeyUp();
        }
      }

      // 2. Rotary encoder parameters + 2.5% detent ticks
      for (const id of KNOB_ORDER) {
        const nextVal = state.knobs[id];
        if (nextVal !== prev.knobs[id]) {
          engine.setParameter(id, nextVal);
          const nextBucket = quantizeDetentIndex(nextVal);
          if (nextBucket !== lastDetents[id]) {
            lastDetents[id] = nextBucket;
            engine.triggerFoleyDetent();
          }
        }
      }

      // 3. Patch & foley mute sync
      if (state.patchIndex !== prev.patchIndex) {
        engine.setPatch(state.patchIndex);
        engine.triggerFoleySwitch();
      }
      if (state.foleyMuted !== prev.foleyMuted) {
        engine.setFoleyMuted(state.foleyMuted);
      }

      // 4. Sequencer steps, demo layer & transport
      if (
        state.sequencerSteps !== prev.sequencerSteps ||
        state.isDemoGroove !== prev.isDemoGroove ||
        state.octave !== prev.octave
      ) {
        engine.setSequencerPattern(
          state.sequencerSteps,
          state.isDemoGroove,
          state.octave
        );
      }
      if (state.isPlaying !== prev.isPlaying || state.bpm !== prev.bpm) {
        engine.setTransport(state.isPlaying, state.bpm);
      }

      // 5. Mechanical switch foley on transport / sequencer / finish toggles
      if (
        state.isPlaying !== prev.isPlaying ||
        state.isRecording !== prev.isRecording ||
        state.isDemoGroove !== prev.isDemoGroove ||
        state.finish !== prev.finish ||
        state.sequencerSteps !== prev.sequencerSteps
      ) {
        engine.triggerFoleySwitch();
      }
    });

    // Optional non-blocking Web MIDI input
    const disposeMidi = initWebMidi({
      onNoteOn: (midi, velocity) => {
        void engine.unlock();
        useSynthStore.getState().pressNote(midi, velocity);
      },
      onNoteOff: (midi) => {
        useSynthStore.getState().releaseNote(midi);
      },
      onCC: (knobId, value) => {
        useSynthStore.getState().setKnobValue(knobId, value);
      },
      onDeviceCountChange: (count) => {
        useSynthStore.getState().setMidiDeviceCount(count);
      },
    });

    return () => {
      window.removeEventListener("pointerdown", handleFirstGesture, true);
      window.removeEventListener("keydown", handleFirstGesture, true);
      unsubscribeStatus();
      unsubscribeStore();
      disposeMidi();
    };
  }, []);

  return null;
}
